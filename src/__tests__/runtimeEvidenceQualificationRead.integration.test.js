import { afterAll, beforeAll, beforeEach, expect, jest, test } from '@jest/globals'
import { createHash, randomUUID } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import mongoose from 'mongoose'
import express from 'express'
import request from 'supertest'
import { MongoMemoryReplSet } from 'mongodb-memory-server'
import { Customer, Tenant, LicenseLevel, Role, User } from '../models/index.js'
import RuntimeInstance from '../models/RuntimeInstance.js'
import Evidence from '../models/RuntimeEvidenceObject.js'
import Source from '../models/RuntimeEvidenceSource.js'
import authJwt from '../middleware/authJwt.js'
import loadScopes from '../middleware/loadScopes.js'
import tokenService from '../services/tokenService.js'
import { getRuntimeStateEvidencePage, getRuntimeStateSourceRegistry } from '../controllers/runtimeInstance.controller.js'
import { validateRuntimeInstanceId } from '../validators/runtimeInstance.validator.js'
import { recordEvidenceDraftQualification } from '../services/evidenceDraftQualification.js'
import { makeSs041Fixture } from './fixtures/outcomeEvidenceToDraftFixtures.js'
import { ingestUploadedDocumentDiscoveryEvidence, buildDiscoverySourceRegistry,
  normalizeDiscoveryEvidenceObjects } from '../services/discoveryIntelligenceService.js'
import { bindAcquisitionSourceProcessing } from '../services/acquisitionRunService.js'
import { createRuntimeStateLegacySourceRowSet } from '../services/runtimeStateLegacyMapper.js'
import { recordSourceReview, resolveSourceRecordedReview } from '../services/sourceVerificationContext.js'

// Real JWT/scope owners, controller, native reads and isolated persistence.
// The selected target and recorded qualification are synthetic setup preconditions;
// this suite does not exercise the author endpoint or a live target registry.
const models = [Customer, Tenant, LicenseLevel, Role, User, RuntimeInstance, Evidence, Source]
const database = `qualification_read_${randomUUID().replaceAll('-', '')}`
const evidenceDirectory = process.env.VMF_QUALIFICATION_READ_EVIDENCE_DIR
const ids = Object.fromEntries(['customer', 'tenant', 'runtime', 'otherCustomer', 'otherTenant', 'sameCustomerTenant',
  'otherRuntime', 'sameCustomerRuntime', 'actor', 'noViewActor', 'license'].map(key => [key, new mongoose.Types.ObjectId()]))
const runtimeKey = 'qualification-scoped-read'
const version = `rsv2:${randomUUID()}`
const scope = { customerId: ids.customer, tenantId: ids.tenant, runtimeInstanceId: ids.runtime,
  runtimeInstanceKey: runtimeKey, stateVersion: version, sourceStateVersion: version,
  sourceHash: `sha256:${'a'.repeat(64)}`, migrationReceiptId: new mongoose.Types.ObjectId(), current: true }
const source = { sourceId: 'qualification-source', sourceType: 'CUSTOMER_DOCUMENT', title: 'Synthetic recorded source',
  sourceRef: 'fixture://qualification-source', lineageRef: 'lineage:qualification-source' }
let replica, ownedDirectory, selectedTarget, token, noViewToken, app

const fixtureFacts = row => ({ claimStatus: 'SOURCE_PRESENTED', classification: 'CUSTOMER_EVIDENCE', currentness: 'CURRENT',
  sourceLocation: 'fixture://qualification-source#paragraph-1', scope: 'Disposable synthetic proposal only.',
  time: 'Recorded synthetic statement, not a new currentness assessment.', attribution: source.title,
  permittedStatement: row.extractedFact, permittedInterpretation: 'EXACT_STATEMENT_ONLY',
  confidenceWarnings: ['Source-presented; independent validation is absent.'], blockedStrongerClaim: ['Execution is authorised.'],
  proofDependency: [], proofOrderDisposition: 'NOT_ESTABLISHED', proofOrder: [], proofRequirementCodes: [],
  evidenceRequiredToSubstantiate: ['Actual access review and an independent outcome measurement.'] })

const qualifiedRow = (id = 'qualified-evidence', factsPatch = {}) => {
  const row = { evidenceObjectId: id, sourceId: source.sourceId, sourceType: source.sourceType,
    lineageRef: source.lineageRef, extractedFact: `The synthetic proposal ${id} remains subject to access review.`,
    reviewStatus: 'ACCEPTED', validationStatus: 'UNVALIDATED' }
  row.draftQualification = recordEvidenceDraftQualification({ evidence: row, source,
    sourceSectionKeys: ['recorded_context'], selectedTarget,
    targetSectionKeys: [selectedTarget.receipt.targetSections.required[0].targetSectionKey],
    actorUserId: String(ids.actor), authoredAt: '2026-11-18T10:00:00.000Z', facts: { ...fixtureFacts(row), ...factsPatch } })
  return row
}

const snapshot = async () => {
  expect(mongoose.connection.name).toBe(database)
  const names = (await mongoose.connection.db.listCollections({}, { nameOnly: true }).toArray()).map(row => row.name).sort()
  const result = {}
  for (const name of names) {
    const rows = await mongoose.connection.db.collection(name).find({}).sort({ _id: 1 }).toArray()
    result[name] = { count: rows.length, bsonSha256: createHash('sha256')
      .update(Buffer.concat(rows.map(row => mongoose.mongo.BSON.serialize(row)))).digest('hex') }
  }
  return result
}

const read = async ({ bearer = token, key = runtimeKey, query = {}, surface = 'evidence' } = {}) => {
  const before = await snapshot(), mutations = []
  const listener = event => {
    const command = event.command
    if (['insert', 'update', 'delete', 'findAndModify', 'create', 'createIndexes', 'drop', 'dropDatabase', 'renameCollection']
      .some(name => Object.hasOwn(command, name)) || command.pipeline?.some(stage => stage.$out || stage.$merge)) {
      mutations.push(event.commandName)
    }
  }
  const client = mongoose.connection.getClient()
  client.on('commandStarted', listener)
  let response
  try {
    const call = request(app).get(`/${key}/state/${surface}`).query({ customerId: String(ids.customer), tenantId: String(ids.tenant), ...query })
    if (bearer) call.set('Authorization', `Bearer ${bearer}`)
    response = await call
  } finally { client.off('commandStarted', listener) }
  expect(mutations).toEqual([])
  expect(await snapshot()).toEqual(before)
  return response
}

beforeAll(async () => {
  expect(mongoose.connection.readyState).toBe(0)
  const instance = { ip: '127.0.0.1' }
  if (evidenceDirectory) {
    const base = path.resolve(evidenceDirectory)
    fs.mkdirSync(base, { recursive: true })
    ownedDirectory = fs.mkdtempSync(path.join(base, 'qualification-read-mongo-'))
    instance.dbPath = ownedDirectory
  }
  replica = await MongoMemoryReplSet.create({ replSet: { count: 1, storageEngine: 'wiredTiger' }, instanceOpts: [instance] })
  const uri = replica.getUri(database)
  expect(uri.startsWith('mongodb://127.0.0.1:')).toBe(true)
  await mongoose.connect(uri, { autoCreate: false, autoIndex: false, monitorCommands: true, maxPoolSize: 4 })
  expect(mongoose.connection.name).toBe(database)
  expect(await mongoose.connection.db.listCollections({}, { nameOnly: true }).toArray()).toHaveLength(0)
  for (const model of models) { await model.createCollection(); await model.createIndexes() }
  selectedTarget = (await makeSs041Fixture()).selectedTarget
  app = express()
  app.use((req, _res, next) => { req.context = {}; req.requestId = 'qualification-scoped-native-read'; next() })
  app.use(authJwt, loadScopes)
  app.get('/:runtimeInstanceId/state/evidence', validateRuntimeInstanceId, getRuntimeStateEvidencePage)
  app.get('/:runtimeInstanceId/state/sources', validateRuntimeInstanceId, getRuntimeStateSourceRegistry)
  app.use((_error, _req, res, _next) => res.status(503).json({ error: { code: 'SERVICE_UNAVAILABLE' } }))
}, 120000)

beforeEach(async () => {
  jest.restoreAllMocks()
  expect(mongoose.connection.name).toBe(database)
  for (const model of models) await model.collection.deleteMany({})
  await LicenseLevel.create({ _id: ids.license, name: 'Synthetic qualification read licence', homeExperience: 'CORE',
    featureEntitlements: ['VMF'], isActive: true, createdBy: ids.actor, updatedBy: ids.actor })
  await Customer.collection.insertMany([
    { _id: ids.customer, name: 'Synthetic scoped customer', nameNormalized: 'synthetic scoped customer',
      status: 'ACTIVE', topology: 'MULTI_TENANT', licenseLevelId: ids.license, entitlements: [] },
    { _id: ids.otherCustomer, name: 'Synthetic other customer', nameNormalized: 'synthetic other customer',
      status: 'ACTIVE', topology: 'SINGLE_TENANT', licenseLevelId: ids.license, entitlements: [] },
  ])
  await Tenant.collection.insertMany([
    { _id: ids.tenant, customerId: ids.customer, name: 'Owned tenant', status: 'ENABLED' },
    { _id: ids.sameCustomerTenant, customerId: ids.customer, name: 'Other tenant', status: 'ENABLED' },
    { _id: ids.otherTenant, customerId: ids.otherCustomer, name: 'Other customer tenant', status: 'ENABLED' },
  ])
  await Role.create({ key: 'QUALIFICATION_READ_VIEWER', name: 'Synthetic tenant viewer', scope: 'TENANT', isActive: true,
    isSystem: false, permissions: ['VMF_VIEW'] })
  await Role.create({ key: 'QUALIFICATION_READ_NO_VIEW', name: 'Synthetic member without VMF grant', scope: 'TENANT',
    isActive: true, isSystem: false, permissions: [] })
  const memberships = role => [
    { customerId: ids.customer, tenantId: ids.tenant, roles: [role] },
    { customerId: ids.customer, tenantId: ids.sameCustomerTenant, roles: ['QUALIFICATION_READ_NO_VIEW'] },
    { customerId: ids.otherCustomer, tenantId: ids.otherTenant, roles: ['QUALIFICATION_READ_NO_VIEW'] },
  ]
  const users = [{ _id: ids.actor, email: 'qualification-viewer@fixture.invalid', name: 'Synthetic viewer',
    tenantMemberships: memberships('QUALIFICATION_READ_VIEWER') }, { _id: ids.noViewActor, email: 'qualification-no-view@fixture.invalid',
    name: 'Synthetic member', tenantMemberships: memberships('QUALIFICATION_READ_NO_VIEW') }]
  await User.collection.insertMany(users.map(user => ({ ...user, isActive: true, identityPlus: { trustStatus: 'TRUSTED' }, memberships: [], vmfGrants: [] })))
  token = (await tokenService.generateTokens({ ...users[0], isActive: true })).accessToken
  noViewToken = (await tokenService.generateTokens({ ...users[1], isActive: true })).accessToken
  await RuntimeInstance.collection.insertMany([
    { _id: ids.runtime, runtimeInstanceKey: runtimeKey, customerId: ids.customer, tenantId: ids.tenant },
    { _id: ids.sameCustomerRuntime, runtimeInstanceKey: 'qualification-other-tenant', customerId: ids.customer, tenantId: ids.sameCustomerTenant },
    { _id: ids.otherRuntime, runtimeInstanceKey: 'qualification-other-customer', customerId: ids.otherCustomer, tenantId: ids.otherTenant },
  ].map(root => ({ ...root, runtimeType: 'VALUE_NARRATIVE', status: 'ACTIVE', executionStatus: 'IDLE', stateVersion: version,
    updatedAt: new Date('2026-11-18T10:00:00.000Z'), revision: { revisionNumber: 1 }, framework_state: { sections: {} } })))
  await Source.create({ ...scope, ...source })
  await Evidence.create({ ...scope, ...qualifiedRow() })
}, 30000)

afterAll(async () => {
  jest.restoreAllMocks()
  await mongoose.disconnect()
  if (replica) await replica.stop(evidenceDirectory ? { doCleanup: false } : undefined)
})

test('preserves the exact stored qualification and recorded target metadata through real JWT scoped read', async () => {
  const stored = await Evidence.findOne({ evidenceObjectId: 'qualified-evidence' }).lean()
  const response = await read()
  expect(response.status).toBe(200)
  const returned = response.body.data.evidenceObjects[0]
  expect(returned.draftQualification).toEqual(stored.draftQualification)
  expect(JSON.stringify(returned.draftQualification)).toBe(JSON.stringify(stored.draftQualification))
  expect(returned.draftQualification.binding.sourceSectionKeys).toEqual(['recorded_context'])
  expect(returned.validationStatus).toBe('UNVALIDATED')
  expect(returned.confidence).toBeNull()
})

test('keeps a genuinely absent qualification absent without inference or defaults', async () => {
  await Evidence.collection.updateOne({ evidenceObjectId: 'qualified-evidence' }, { $unset: { draftQualification: '' } })
  const response = await read()
  expect(response.status).toBe(200)
  expect(response.body.data.evidenceObjects[0]).not.toHaveProperty('draftQualification')
})

test.each(['null', 'unknown-key', 'oversized'])('rejects raw persisted %s qualification instead of silently omitting it', async mode => {
  const row = await Evidence.findOne({ evidenceObjectId: 'qualified-evidence' }).lean()
  const value = mode === 'null' ? null : mode === 'unknown-key' ? { ...row.draftQualification, unexpected: true }
    : { ...row.draftQualification, facts: { ...row.draftQualification.facts, scope: 'x'.repeat(17000) } }
  await Evidence.collection.updateOne({ _id: row._id }, { $set: { draftQualification: value } })
  const response = await read()
  expect(response.status).toBe(409)
  expect(response.body.error.code).toBe('EVIDENCE_DRAFT_QUALIFICATION_INVALID')
  expect(response.body).not.toHaveProperty('data')
})

test.each(['evidence', 'source', 'binding'])('rejects stale or mismatched %s qualification binding without read-time repair', async mode => {
  if (mode === 'source') await Source.collection.updateOne({ sourceId: source.sourceId }, { $set: { sourceRef: 'fixture://changed-source' } })
  else await Evidence.collection.updateOne({ evidenceObjectId: 'qualified-evidence' }, { $set: mode === 'evidence'
    ? { extractedFact: 'A materially different and unapproved stronger statement.' }
    : { 'draftQualification.binding.sourceId': 'foreign-source' } })
  const response = await read()
  expect(response.status).toBe(409)
  expect(response.body.error.code).toBe('EVIDENCE_DRAFT_QUALIFICATION_INVALID')
  expect(response.body).not.toHaveProperty('data')
})

test.each([
  ['other customer', 'qualification-other-customer', 'otherCustomer', 'otherTenant'],
  ['same customer other tenant', 'qualification-other-tenant', 'customer', 'sameCustomerTenant'],
])('refuses %s scope for a shared user without a VMF_VIEW grant', async (_label, key, customerKey, tenantKey) => {
  const response = await read({ key, query: { customerId: String(ids[customerKey]), tenantId: String(ids[tenantKey]) } })
  expect(response.status).toBe(403)
  expect(response.body.error.code).toBe('FORBIDDEN')
  expect(response.body).not.toHaveProperty('data')
})

test('does not return a runtime selected under mismatched customer and tenant query', async () => {
  const response = await read({ key: 'qualification-other-customer' })
  expect(response.status).toBe(404)
  expect(response.body).not.toHaveProperty('data')
})

test('requires actual authentication and a VMF_VIEW permission', async () => {
  const unauthenticated = await read({ bearer: null })
  expect(unauthenticated.status).toBe(401)
  expect(unauthenticated.body).not.toHaveProperty('data')
  const forbidden = await read({ bearer: noViewToken })
  expect(forbidden.status).toBe(403)
  expect(forbidden.body.error.code).toBe('FORBIDDEN')
  expect(forbidden.body).not.toHaveProperty('data')
})

test('a rejected native cursor promise returns unavailable without an empty success', async () => {
  const collection = mongoose.connection.collection('runtime_evidence_objects')
  const original = collection.find.bind(collection)
  jest.spyOn(collection, 'find').mockImplementationOnce((...args) => {
    const cursor = original(...args)
    jest.spyOn(cursor, 'toArray').mockRejectedValueOnce(new Error('Synthetic native read rejection'))
    return cursor
  })
  const response = await read()
  expect(response.status).toBe(503)
  expect(response.body).not.toHaveProperty('data')
})

test('retains the existing 512KB page bound when fifty valid qualifications exceed it', async () => {
  await Evidence.collection.deleteMany({ runtimeInstanceId: ids.runtime })
  const rows = Array.from({ length: 50 }, (_, index) => qualifiedRow(`large-${index}`, {
    confidenceWarnings: Array.from({ length: 12 }, (_value, warning) => `Recorded warning ${warning}: ${'x'.repeat(900)}`),
  }))
  for (const row of rows) {
    expect(Buffer.byteLength(JSON.stringify(row.draftQualification))).toBeLessThanOrEqual(16384)
    expect(Buffer.byteLength(JSON.stringify(row.draftQualification))).toBeGreaterThan(11000)
  }
  await Evidence.insertMany(rows.map(row => ({ ...scope, ...row })))
  const response = await read({ query: { pageSize: 50 } })
  expect(response.status).toBe(503)
  expect(response.body).not.toHaveProperty('data')
}, 30000)

// The Run pointer below is an explicitly synthetic recorded fixture precondition.
// It is not a persisted/authenticated acquisition Run or an author-endpoint proof.
const seedProducedSource = async () => {
  const textContent = 'The synthetic business supplies workflow monitoring services to test customers in the United Kingdom.'
  const product = await ingestUploadedDocumentDiscoveryEvidence({ batchOutcomes: true, acquisitionProfile: 'STANDARD',
    capturedAt: '2026-11-18T10:00:00.000Z', documentSources: [{ fileName: 'scoped-source.txt', mimeType: 'text/plain', textContent }] })
  const runId = randomUUID(), contentHash = createHash('sha256').update(textContent).digest('hex')
  const context = { runId, row: { acquisitionProfile: 'STANDARD', inputs: [
    { kind: 'BRIEF', inputIndex: 0, contentHash: 'b'.repeat(64) }, { kind: 'DOCUMENT', inputIndex: 0, contentHash },
  ] } }
  const pack = { inputComplete: true, evidenceObjects: product.evidenceObjects, sourceRegistry: product.sourceRegistry,
    lineage: { sources: product.sources }, acquisition: { documentAcquisition: { latestAttempt: { items: product.itemOutcomes } } } }
  bindAcquisitionSourceProcessing(context, pack)
  const evidenceObjects = normalizeDiscoveryEvidenceObjects({ evidenceObjects: pack.evidenceObjects,
    sources: product.sources, sourceRegistry: pack.sourceRegistry })
  const sourceRegistry = buildDiscoverySourceRegistry({ sourceRegistry: pack.sourceRegistry, evidenceObjects })
  expect(sourceRegistry).toHaveLength(1)
  expect(evidenceObjects.length).toBeGreaterThan(0)
  expect(evidenceObjects.every(row => row.evidenceSupport)).toBe(true)
  sourceRegistry[0].verificationContext = recordSourceReview({ source: sourceRegistry[0], actorUserId: String(ids.actor),
    reviewedAt: '2026-11-18T10:01:00.000Z', facts: { authenticity: 'UNVERIFIED',
      sourceOrigin: 'Synthetic TXT fixture supplied by a test caller.', organizationRelationship: 'Synthetic customer material.',
      independenceGroup: 'same-synthetic-material', supportingReference: 'fixture://scoped-source.txt',
      rationale: 'Record the synthetic review without authenticating the source or its acquisition.' } })
  // Model the actual JSON data boundary: Node structuredClone in Jest can return
  // a host-realm processing receipt rejected by the canonical plain-record guard.
  const material = JSON.parse(JSON.stringify({ sourceRegistry, evidenceObjects }))
  expect(material).toEqual({ sourceRegistry, evidenceObjects })
  expect(JSON.stringify(material)).toBe(JSON.stringify({ sourceRegistry, evidenceObjects }))
  const mapped = createRuntimeStateLegacySourceRowSet({ legacyInput: { rawBsonBytes: 4096, sections: {},
    evidencePack: material, intelligenceGraph: { graphVersion: version, nodes: [], edges: [] } },
  scope: { customerId: String(ids.customer), tenantId: String(ids.tenant), runtimeInstanceId: String(ids.runtime), runtimeInstanceKey: runtimeKey },
  stateVersion: version, migrationReceiptId: String(scope.migrationReceiptId), migrationTimestamp: '2026-11-18T10:02:00.000Z' })
  await Evidence.collection.deleteMany({ runtimeInstanceId: ids.runtime })
  await Source.collection.deleteMany({ runtimeInstanceId: ids.runtime })
  await Source.create({ ...mapped.rows.evidenceSources[0], current: true })
  await Evidence.insertMany(mapped.rows.evidenceObjects.map(row => ({ ...row, current: true })))
  const storedSource = await Source.findOne({ runtimeInstanceId: ids.runtime }).lean()
  const storedEvidence = await Evidence.find({ runtimeInstanceId: ids.runtime }).sort({ evidenceObjectId: 1 }).lean()
  expect(resolveSourceRecordedReview(storedSource)).toEqual(sourceRegistry[0].verificationContext)
  return { storedSource, storedEvidence, runId, textContent }
}

test.each(['evidence', 'sources'])('preserves actual TXT capture, recorded processing pointer and source review through scoped %s reads', async surface => {
  const { storedSource, storedEvidence, runId, textContent } = await seedProducedSource()
  const response = await read({ surface })
  expect(response.status).toBe(200)
  const returned = response.body.data.sourceRegistry[0]
  expect(returned.sourceCapture).toEqual(storedSource.sourceCapture)
  expect(returned.processingReceipt).toEqual(storedSource.processingReceipt)
  expect(returned.processingReceipt.runId).toBe(runId)
  expect(returned.verificationContext).toEqual(storedSource.verificationContext)
  expect(returned.sourceCaptureAvailability).toBe('RECORDED')
  expect(returned.verificationContext.authenticity).toBe('UNVERIFIED')
  expect(returned.sourceCapture.captureReceipt).toMatchObject({ operation: 'DOCUMENT_TEXT_CAPTURE', runId: null, attemptId: null })
  expect(returned).not.toHaveProperty('documentsProcessed')
  if (surface === 'evidence') {
    const evidence = response.body.data.evidenceObjects[0]
    const original = storedEvidence.find(row => row.evidenceObjectId === evidence.evidenceObjectId)
    expect(evidence.evidenceSupport).toEqual(original.evidenceSupport)
    expect(evidence.evidenceSupportAvailability).toBe('RECORDED')
    expect(textContent.slice(evidence.evidenceSupport.start, evidence.evidenceSupport.end)).toBe(evidence.evidenceSupport.exactExcerpt)
    expect(evidence.reviewStatus).toBe('PENDING')
  }
})

test.each(['evidence', 'sources'])('retains absent source provenance fields without defaults through scoped %s reads', async surface => {
  const response = await read({ surface })
  expect(response.status).toBe(200)
  const returned = response.body.data.sourceRegistry[0]
  expect(returned.sourceCapture).toBeNull()
  expect(returned.sourceCaptureAvailability).toBe('NOT_RECORDED')
  expect(returned).not.toHaveProperty('processingReceipt')
  expect(returned).not.toHaveProperty('verificationContext')
})

test.each(['evidence', 'sources'].flatMap(surface => [
  [surface, 'sourceCapture', 409, 'SOURCE_EVIDENCE_CONTRACT_INVALID'],
  [surface, 'processingReceipt', 503, 'RUNTIME_STATE_V2_STORAGE_UNAVAILABLE'],
  [surface, 'verificationContext', 503, 'RUNTIME_STATE_V2_STORAGE_UNAVAILABLE'],
]))('refuses malformed native %s %s metadata', async (surface, field, status, code) => {
  const { storedSource } = await seedProducedSource()
  await Source.collection.updateOne({ _id: storedSource._id }, { $set: { [field]: null } })
  const response = await read({ surface })
  expect(response.status).toBe(status)
  expect(response.body.error.code).toBe(code)
  expect(response.body).not.toHaveProperty('data')
})

test('rejects a recorded source capture hash that disagrees with its paired evidence support', async () => {
  const { storedSource } = await seedProducedSource()
  await Source.collection.updateOne({ _id: storedSource._id }, { $set: { 'sourceCapture.captureTextHash': `sha256:${'f'.repeat(64)}` } })
  const response = await read()
  expect(response.status).toBe(409)
  expect(response.body.error.code).toBe('SOURCE_EVIDENCE_CONTRACT_INVALID')
  expect(response.body).not.toHaveProperty('data')
})

test.each(['evidence', 'sources'].flatMap(surface => [
  [surface, 'mixed', 'RUNTIME_STATE_V2_STATE_VERSION_MIXED'],
  [surface, 'missing', 'RUNTIME_STATE_V2_STATE_VERSION_MISSING'],
]))('refuses %s source metadata with %s source state version', async (surface, mode, code) => {
  const { storedSource } = await seedProducedSource()
  await Source.collection.updateOne({ _id: storedSource._id }, mode === 'mixed'
    ? { $set: { sourceStateVersion: `rsv2:${randomUUID()}` } } : { $unset: { sourceStateVersion: '' } })
  const response = await read({ surface })
  expect(response.status).toBe(409)
  expect(response.body.error.code).toBe(code)
  expect(response.body).not.toHaveProperty('data')
})

test.each(['evidence', 'sources'])('preserves a stale recorded source review without reclassification or repair in %s reads', async surface => {
  const { storedSource } = await seedProducedSource()
  await Source.collection.updateOne({ _id: storedSource._id }, { $set: { title: 'Changed synthetic source material' } })
  const changed = await Source.findById(storedSource._id).lean()
  expect(resolveSourceRecordedReview(changed)).toBeNull()
  const response = await read({ surface })
  expect(response.status).toBe(200)
  const returned = response.body.data.sourceRegistry[0]
  expect(returned.verificationContext).toEqual(storedSource.verificationContext)
  expect(returned.materialFingerprint).not.toBe(returned.verificationContext.sourceFingerprint)
  expect(returned).not.toHaveProperty('sourceReview')
})

test.each(['evidence', 'sources'].flatMap(surface => [
  [surface, 'qualification-other-customer', 'otherCustomer', 'otherTenant'],
  [surface, 'qualification-other-tenant', 'customer', 'sameCustomerTenant'],
]))('does not expose retained source metadata through unauthorized %s runtime %s', async (surface, key, customerKey, tenantKey) => {
  await seedProducedSource()
  const response = await read({ surface, key, query: { customerId: String(ids[customerKey]), tenantId: String(ids[tenantKey]) } })
  expect(response.status).toBe(403)
  expect(response.body.error.code).toBe('FORBIDDEN')
  expect(response.body).not.toHaveProperty('data')
})

test('does not substitute a foreign-tenant source for selected evidence provenance', async () => {
  const { storedSource } = await seedProducedSource()
  await Source.collection.updateOne({ _id: storedSource._id }, { $set: { tenantId: ids.sameCustomerTenant } })
  const response = await read()
  expect(response.status).toBe(409)
  expect(response.body.error.code).toBe('RUNTIME_STATE_V2_EVIDENCE_SOURCE_MISSING')
  expect(response.body).not.toHaveProperty('data')
})

test('source registry requires actual authentication and a VMF_VIEW permission', async () => {
  const unauthenticated = await read({ surface: 'sources', bearer: null })
  expect(unauthenticated.status).toBe(401)
  expect(unauthenticated.body).not.toHaveProperty('data')
  const forbidden = await read({ surface: 'sources', bearer: noViewToken })
  expect(forbidden.status).toBe(403)
  expect(forbidden.body.error.code).toBe('FORBIDDEN')
  expect(forbidden.body).not.toHaveProperty('data')
})

test('source registry does not resolve a runtime under mismatched customer and tenant query', async () => {
  const response = await read({ surface: 'sources', key: 'qualification-other-customer' })
  expect(response.status).toBe(404)
  expect(response.body).not.toHaveProperty('data')
})

test('source registry refuses an exact selected source absent from the scoped revision', async () => {
  const response = await read({ surface: 'sources', query: { sourceId: 'missing-source' } })
  expect(response.status).toBe(404)
  expect(response.body.error.code).toBe('RUNTIME_STATE_V2_EVIDENCE_SOURCE_MISSING')
  expect(response.body).not.toHaveProperty('data')
})

test('a rejected source registry native cursor promise returns unavailable without an empty success', async () => {
  const collection = mongoose.connection.collection('runtime_evidence_sources')
  const original = collection.find.bind(collection)
  jest.spyOn(collection, 'find').mockImplementationOnce((...args) => {
    const cursor = original(...args)
    jest.spyOn(cursor, 'toArray').mockRejectedValueOnce(new Error('Synthetic native source read rejection'))
    return cursor
  })
  const response = await read({ surface: 'sources' })
  expect(response.status).toBe(503)
  expect(response.body).not.toHaveProperty('data')
})
