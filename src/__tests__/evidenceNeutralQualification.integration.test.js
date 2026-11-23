import { beforeAll, afterAll, test, expect, jest } from '@jest/globals'
import { createHash, randomUUID } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import mongoose from 'mongoose'
import express from 'express'
import request from 'supertest'
import { MongoMemoryReplSet } from 'mongodb-memory-server'
import { Customer, Tenant, LicenseLevel, Role, User, FrameworkPackage } from '../models/index.js'
import Runtime from '../models/RuntimeInstance.js'
import Source from '../models/RuntimeEvidenceSource.js'
import Evidence from '../models/RuntimeEvidenceObject.js'
import Section from '../models/RuntimeStateSection.js'
import Migration from '../models/RuntimeStateMigrationReceipt.js'
import Graph from '../models/RuntimeGraphSnapshot.js'
import GraphElement from '../models/RuntimeGraphElement.js'
import Registry from '../models/RuntimePathRegistry.js'
import Receipt from '../models/RuntimeEvidenceQualificationReceipt.js'
import Audit from '../models/AuditLog.js'
import router from '../routes/runtimeInstances.routes.js'
import tokenService from '../services/tokenService.js'
import { stageRuntimeStateNativeInitialization, normalizeRuntimeStateNativeSections } from '../services/runtimeStateNativeInitializationService.js'
import { stageRuntimeStateSourceRollover } from '../services/runtimeStateSourceRolloverService.js'
import { buildSourceCapture, buildEvidenceSupport, sourceEvidenceHash } from '../services/sourceEvidenceContract.js'
import { neutralHash } from '../services/evidenceNeutralQualificationContract.js'
import { compileReviewPopulation } from '../services/reviewCompletionService.js'
import { buildDiscoverySourceRegistry } from '../services/discoveryIntelligenceService.js'

// Four source kinds are synthetic recorded candidate preconditions, not adapter,
// authenticity, retained-original, review acceptance or placement evidence.
// Actual JWT/permission, native migration, CAS, receipts and audits are exercised.
const fixturePath = new URL('./fixtures/evidenceOriginalContentFixture.json', import.meta.url)
const fixture = JSON.parse(fs.readFileSync(fixturePath, 'utf8'))
const namespace = randomUUID(), database = `neutral_qualification_${namespace.replaceAll('-', '')}`
const oid = value => new mongoose.Types.ObjectId(createHash('sha256').update(`${namespace}:${value}`).digest('hex').slice(0, 24))
const ids = Object.fromEntries(['customer', 'otherCustomer', 'tenant', 'otherTenant', 'foreignTenant', 'actor', 'viewer', 'noView', 'license', 'package'].map(key => [key, oid(key)]))
const models = [Customer, Tenant, LicenseLevel, Role, User, FrameworkPackage, Runtime, Source, Evidence, Section,
  Migration, Graph, GraphElement, Registry, Receipt, Audit]
const facts = { scope: 'Self-authored synthetic fixture only.', currentness: 'Unknown', time: null,
  historicalContext: 'Historical example; no operating-truth inference.', attribution: null,
  permittedStatement: null, permittedInterpretation: 'Reference to the recorded assertion only.',
  prohibitedInterpretation: 'Do not infer authenticity, acceptance or VMF placement.', limitations: null }
const scopeQuery = { customerId: String(ids.customer), tenantId: String(ids.tenant) }
const fixtureScopes = [], positive = []
const indexQueryProofs = [], budgetProofs = []
let replica, dbPath, uri, replicaSetName, ownedIdentity, app, token, viewerToken, noViewToken
const sha = file => createHash('sha256').update(fs.readFileSync(file)).digest('hex')
const keyFor = label => `neutral-${label}-${namespace}`
const evidenceId = item => `claim-${item.key}`
const sourceId = item => `source-${item.key}`
let diagnosticSequence = 0, diagnosticBytes = 0
// Operator diagnostics contain identities and hashes only, never raw responses,
// authored facts, locators, authentication headers or signing material.
const diagnosticToken = value => typeof value === 'string' && /^[A-Z][A-Z0-9_]{0,95}$/.test(value) ? value : null
const diagnosticHash = value => typeof value === 'string' && /^sha256:[a-f0-9]{64}$/.test(value) ? value : null
const diagnosticState = value => typeof value === 'string' && /^rsv2:[a-f0-9-]{36}$/.test(value) ? value : null
const diagnosticRequest = value => typeof value === 'string' && /^[a-f0-9-]{36}$/.test(value) ? value : null
const diagnosticId = value => typeof value === 'string' && /^[a-f0-9]{24}$/.test(value) ? value : null
const recordDiagnostic = value => {
  const line = JSON.stringify({ sequence: diagnosticSequence + 1, ...value }) + '\n'
  const bytes = Buffer.byteLength(line)
  if (bytes > 32768 || diagnosticBytes + bytes > 1024 * 1024) throw new Error('Neutral diagnostic size limit exceeded.')
  const file = path.join(path.resolve(process.env.VMF_NEUTRAL_EVIDENCE_DIR), 'qualification-diagnostics.jsonl')
  if (diagnosticSequence === 0) fs.writeFileSync(file, line, { flag: 'wx' })
  else fs.appendFileSync(file, line)
  diagnosticSequence++; diagnosticBytes += bytes
}
const diagnosticScope = (label, item) => ({ ...scopeQuery, runtimeInstanceId: String(oid(label)),
  runtimeInstanceKey: keyFor(label), evidenceObjectId: evidenceId(item), sourceId: sourceId(item) })
const sourceWitness = row => row ? { storageId: String(row._id), sourceId: row.sourceId,
  stateVersion: diagnosticState(row.stateVersion), current: row.current === true,
  sourceVersionRecorded: Object.hasOwn(row, 'sourceStateVersion'), sourceStateVersion: diagnosticState(row.sourceStateVersion),
  sourceHash: diagnosticHash(row.sourceHash) } : null
const snapshot = async () => {
  expect(mongoose.connection.name).toBe(database)
  const result = {}
  for (const name of (await mongoose.connection.db.listCollections({}, { nameOnly: true }).toArray()).map(row => row.name).sort()) {
    const rows = await mongoose.connection.db.collection(name).find({}).sort({ _id: 1 }).toArray()
    result[name] = { count: rows.length, hash: createHash('sha256')
      .update(Buffer.concat(rows.map(row => mongoose.mongo.BSON.serialize(row)))).digest('hex') }
  }
  return result
}
const rootFor = label => Runtime.findById(oid(label)).lean()
const seed = async label => {
  const state = `rsv2:${randomUUID()}`, next = `rsv2:${randomUUID()}`
  const runtime = new Runtime({ _id: oid(label), runtimeInstanceKey: keyFor(label), customerId: ids.customer,
    tenantId: ids.tenant, name: `Neutral qualification ${label}`, frameworkKey: 'NEUTRAL_FIXTURE', packageId: ids.package,
    packageKey: 'neutral-fixture', packageVersion: '1', dependencyLockId: 'synthetic-dependency',
    activationId: 'synthetic-activation', deploymentId: 'synthetic-deployment', createdBy: ids.actor, updatedBy: ids.actor,
    evidence: { activationId: 'synthetic-activation', deploymentId: 'synthetic-deployment', dependencySnapshotId: 'synthetic-dependency' },
    status: 'ACTIVE', executionStatus: 'IDLE', stateVersion: state, revision: { revisionNumber: 1 },
    framework_state: { lifecycle: { stage: 'DRAFT' }, sections: {}, evidence_pack: {}, intelligence_graph: {} } })
  const sources = [], evidence = []
  for (const [index, item] of fixture.inputs.entries()) {
    const statement = `Self-authored synthetic ${item.key} assertion for neutral qualification.`
    const capture = buildSourceCapture({ sourceId: sourceId(item), originalContentHash: sourceEvidenceHash(statement),
      captureText: statement, adapter: 'synthetic-neutral-fixture-v1', extractionMethod: 'SYNTHETIC_RECORDED_PRECONDITION',
      capturedAt: new Date().toISOString(), inputIndex: index })
    sources.push({ sourceId: sourceId(item), sourceType: item.sourceType, title: `Synthetic ${item.key}`,
      sourceRef: item.locator, lineageRef: `fixture:${item.key}`, sourceCapture: capture,
      contentHash: capture.originalContentHash, acquisitionStatus: 'CAPTURED', reviewStatus: 'PENDING_REVIEW' })
    evidence.push({ evidenceObjectId: evidenceId(item), sourceId: sourceId(item), sourceType: item.sourceType,
      lineageRef: `fixture:${item.key}`, extractedFact: statement, sourceLocation: item.locator,
      evidenceSupport: buildEvidenceSupport({ captureText: statement, exactSegment: statement, sourceCapture: capture }),
      reviewStatus: 'PENDING', validationStatus: 'UNVERIFIED' })
  }
  const framework = { lifecycle: { stage: 'DRAFT' }, sections: {}, evidence_pack: {
    sourceRegistry: sources, evidenceObjects: evidence, lineage: { sources },
    // These two scenarios use the review owner or its population compiler.
    // Readiness is a declared fixture precondition, not acceptance or mapping.
    evidenceReady: ['golden', 'review-preservation'].includes(label), needsRefresh: false,
    discoveryHealth: { contradictionCandidates: [] }, contradictionReviews: [] },
  intelligence_graph: { graphVersion: next, nodes: [], edges: [] } }
  // Model input crosses the same JSON boundary as a real request/canonical root.
  const wireFramework = JSON.parse(JSON.stringify(framework))
  expect(wireFramework).toEqual(framework)
  const session = await mongoose.startSession()
  try { await session.withTransaction(async () => {
    await runtime.save({ session })
    await stageRuntimeStateNativeInitialization({ actorUserId: ids.actor, runtimeInstance: runtime, session })
    await stageRuntimeStateSourceRollover({ runtimeInstance: runtime, expectedStateVersion: state, nextStateVersion: next,
      nextFrameworkState: wireFramework, mutationTimestamp: new Date().toISOString(), session })
    await Runtime.collection.updateOne({ _id: runtime._id }, { $set: { framework_state: wireFramework, stateVersion: next } }, { session })
  }) } finally { await session.endSession() }
  fixtureScopes.push({ label, runtimeId: String(runtime._id), runtimeInstanceKey: runtime.runtimeInstanceKey,
    customerId: String(ids.customer), tenantId: String(ids.tenant), revisionNumber: 1,
    declaredReviewReady: wireFramework.evidence_pack.evidenceReady,
    evidence: fixture.inputs.map(item => ({ evidenceObjectId: evidenceId(item), sourceId: sourceId(item), inputKind: item.kind,
      originalContentAvailability: 'NOT_RECORDED', placement: 'UNASSIGNED' })) })
  return rootFor(label)
}
const call = async (method, label, item, { body, suffix = '', bearer = token, query = {} } = {}) => {
  const selectedQuery = { ...scopeQuery, ...query }
  const result = request(app)[method](`/${keyFor(label)}/discovery-evidence/${evidenceId(item)}/neutral-qualification${suffix}`)
    .query(selectedQuery)
  if (body) result.send(body)
  let response
  try { response = await (bearer ? result.set('Authorization', `Bearer ${bearer}`) : result); return response }
  finally {
    recordDiagnostic({ kind: 'REQUEST', fixtureScope: diagnosticScope(label, item),
      selectedScope: { customerId: diagnosticId(selectedQuery.customerId), tenantId: diagnosticId(selectedQuery.tenantId) }, method,
      operation: suffix === '/history' ? 'HISTORY' : suffix.startsWith('/receipts/') ? 'RECEIPT'
        : suffix.startsWith('/requests/') ? 'RECOVERY' : method === 'patch' ? 'SAVE' : 'CURRENT',
      requestKey: diagnosticRequest(body?.requestKey), expectedStateVersion: diagnosticState(body?.expectedStateVersion),
      expectedEvidenceFingerprint: diagnosticHash(body?.expectedEvidenceFingerprint),
      expectedSourceFingerprint: diagnosticHash(body?.expectedSourceFingerprint),
      expectedQualificationHash: diagnosticHash(body?.expectedQualificationHash),
      responseReceived: Boolean(response), status: Number.isInteger(response?.status) ? response.status : null,
      errorCode: diagnosticToken(response?.body?.error?.code),
      errorReason: diagnosticToken(response?.body?.error?.details?.reason) })
  }
}
const inspect = async (label, item = fixture.inputs[0], extra = {}) => {
  const response = await call('get', label, item, extra)
  expect(response.status).toBe(200)
  return response.body.data
}
const command = basis => ({ requestKey: randomUUID(), expectedStateVersion: basis.control.stateVersion,
  expectedUpdatedAt: basis.control.updatedAt, expectedEvidenceFingerprint: basis.control.evidenceFingerprint,
  expectedSourceFingerprint: basis.control.sourceFingerprint, expectedQualificationHash: basis.qualificationHash,
  facts, rationale: null })
const save = async (label, item = fixture.inputs[0], extra = {}) => {
  const body = { ...command(await inspect(label, item)), ...extra }
  const response = await call('patch', label, item, { body })
  expect(response.status).toBe(200)
  return { body, data: response.body.data }
}
const noWrites = async operation => {
  const before = await snapshot(), commands = [], client = mongoose.connection.getClient()
  const listener = event => { if (['insert', 'update', 'delete', 'findAndModify'].includes(event.commandName)) commands.push(event.commandName) }
  client.on('commandStarted', listener)
  let result
  try { result = await operation() } finally { client.off('commandStarted', listener) }
  expect(commands).toEqual([])
  expect(await snapshot()).toEqual(before)
  return result
}

beforeAll(async () => {
  expect(mongoose.connection.readyState).toBe(0)
  expect(process.env.VMF_NEUTRAL_EVIDENCE_DIR).toBeTruthy()
  expect(process.env.AUDIT_SIGNATURE_ACTIVE_KEY_ID).toBeTruthy()
  const directory = path.resolve(process.env.VMF_NEUTRAL_EVIDENCE_DIR)
  fs.mkdirSync(directory, { recursive: true })
  fs.writeFileSync(path.join(directory, 'fixture-declaration.json'), JSON.stringify({ namespace, database,
    fixturePath: fileURLToPath(fixturePath), fixtureSha256: sha(fixturePath), kinds: fixture.inputs.map(item => item.kind),
    actorId: String(ids.actor), factFields: Object.keys(facts), historyPageMax: 20, verificationRecordMax: 40,
    readTransactionTimeoutMS: 4000, writeTransactionTimeoutMS: 12000, requestedQueryMaxTimeMS: 2000,
    originals: 'NOT_RECORDED', sectionMappings: 'UNASSIGNED', authority: 'SYNTHETIC_QA_ONLY' }, null, 2))
  dbPath = fs.mkdtempSync(path.join(directory, 'neutral-mongo-'))
  replica = await MongoMemoryReplSet.create({ binary: { version: '7.0.14' }, replSet: { count: 1, storageEngine: 'wiredTiger' },
    instanceOpts: [{ ip: '127.0.0.1', dbPath }] })
  const info = replica.servers[0].instanceInfo, child = info.instance.mongodProcess
  ownedIdentity = { contractVersion: 'fs006-owned-mongo.v1', writerPid: process.pid, pid: child.pid,
    dbPath: info.dbPath, port: info.port, binaryPath: child.spawnfile, binarySha256: sha(child.spawnfile) }
  fs.writeFileSync(path.join(directory, 'owned-mongo-identity.json'), JSON.stringify(ownedIdentity, null, 2))
  uri = replica.getUri(database)
  expect(uri.startsWith('mongodb://127.0.0.1:')).toBe(true)
  await mongoose.connect(uri, { autoCreate: false, autoIndex: false, maxPoolSize: 6, monitorCommands: true })
  expect(await mongoose.connection.db.listCollections().toArray()).toHaveLength(0)
  for (const model of models) { await model.createCollection(); await model.createIndexes() }
  replicaSetName = (await mongoose.connection.db.admin().command({ hello: 1 })).setName
  await LicenseLevel.create({ _id: ids.license, name: 'Neutral fixture licence', homeExperience: 'CORE',
    featureEntitlements: ['VMF'], isActive: true, createdBy: ids.actor, updatedBy: ids.actor })
  await Customer.collection.insertMany([ids.customer, ids.otherCustomer].map((id, index) => ({ _id: id,
    name: `Neutral fixture customer ${index}`, nameNormalized: `neutral fixture customer ${index}`,
    status: 'ACTIVE', topology: 'MULTI_TENANT', licenseLevelId: ids.license, entitlements: [] })))
  await Tenant.collection.insertMany([ids.tenant, ids.otherTenant].map((id, index) => ({ _id: id, customerId: ids.customer,
    name: `Neutral tenant ${index}`, status: 'ENABLED' })))
  await Tenant.collection.insertOne({ _id: ids.foreignTenant, customerId: ids.otherCustomer, name: 'Foreign neutral tenant', status: 'ENABLED' })
  for (const [key, permissions] of [['NEUTRAL_EDITOR', ['VMF_VIEW', 'VMF_UPDATE']], ['NEUTRAL_VIEWER', ['VMF_VIEW']], ['NEUTRAL_NONE', []]]) {
    await Role.create({ key, name: key, scope: 'TENANT', isActive: true, isSystem: false, permissions })
  }
  for (const [id, role] of [[ids.actor, 'NEUTRAL_EDITOR'], [ids.viewer, 'NEUTRAL_VIEWER'], [ids.noView, 'NEUTRAL_NONE']]) {
    const user = { _id: id, email: `${id}@fixture.invalid`, name: 'Synthetic neutral actor', isActive: true,
      identityPlus: { trustStatus: 'TRUSTED' }, memberships: [], vmfGrants: [], tenantMemberships: [
        { customerId: ids.customer, tenantId: ids.tenant, roles: [role] },
        { customerId: ids.customer, tenantId: ids.otherTenant, roles: ['NEUTRAL_NONE'] },
        { customerId: ids.otherCustomer, tenantId: ids.foreignTenant, roles: ['NEUTRAL_NONE'] }] }
    await User.collection.insertOne(user)
    const access = (await tokenService.generateTokens(user)).accessToken
    if (String(id) === String(ids.actor)) token = access
    else if (String(id) === String(ids.viewer)) viewerToken = access
    else noViewToken = access
  }
  await FrameworkPackage.collection.insertOne({ _id: ids.package, frameworkKey: 'NEUTRAL_FIXTURE', packageKey: 'neutral-fixture', version: '1', sections: [] })
  await Registry.collection.insertOne({ pathKey: 'framework_state.evidence_pack', status: 'ACTIVE', frameworkKeys: ['NEUTRAL_FIXTURE'],
    allowedOperations: ['READ', 'WRITE'], dataType: 'OBJECT', scope: 'FRAMEWORK_STATE' })
  app = express()
  app.use((req, _res, next) => { req.context = {}; req.requestId = 'neutral-qualification-integration'; next() })
  app.use(router)
  app.use((_error, _req, res, _next) => res.status(503).json({ error: { code: 'SERVICE_UNAVAILABLE' } }))
}, 120000)

afterAll(async () => {
  jest.restoreAllMocks()
  let failure
  try {
    if (mongoose.connection.readyState === 1) {
      const artifact = { namespace, database, dbPath, uri, replicaSetName, writerPid: process.pid, fixtureScopes, positive, indexQueryProofs, budgetProofs,
        fixturePath: fileURLToPath(fixturePath), fixtureSha256: sha(fixturePath),
        testPath: fileURLToPath(import.meta.url), testSha256: sha(fileURLToPath(import.meta.url)),
        actorId: String(ids.actor), signingKeyId: process.env.AUDIT_SIGNATURE_ACTIVE_KEY_ID,
        counts: { receipts: await Receipt.countDocuments(), audits: await Audit.countDocuments(),
          sources: await Source.countDocuments(), evidence: await Evidence.countDocuments() },
        allAuditIds: (await Audit.find().select('_id').lean()).map(row => String(row._id)),
        modelCollections: { receipts: Receipt.collection.name, audits: Audit.collection.name,
          sources: Source.collection.name, evidence: Evidence.collection.name, runtimes: Runtime.collection.name },
        retainedInventory: await snapshot() }
      fs.writeFileSync(path.join(process.env.VMF_NEUTRAL_EVIDENCE_DIR, 'neutral-proof-result.json'), JSON.stringify(artifact, null, 2))
      await mongoose.disconnect()
    }
  } catch (error) { failure = error }
  if (mongoose.connection.readyState !== 0) await mongoose.disconnect()
  if (replica) {
    const stop = { ...ownedIdentity, normalStopAttempted: true, normalStopCompleted: false }
    try { await replica.stop({ doCleanup: false }); stop.normalStopCompleted = true; stop.stoppedAt = new Date().toISOString() }
    catch (error) { stop.failure = { name: error.name, code: error.code ?? null }; failure ||= error }
    finally { fs.writeFileSync(path.join(process.env.VMF_NEUTRAL_EVIDENCE_DIR, 'owned-mongo-stop.json'), JSON.stringify(stop, null, 2)) }
  }
  if (failure) throw failure
})

test('saves and reopens all four unassigned candidate types with exact nullable facts and signed history', async () => {
  await seed('golden')
  for (const frame of [{}, { sections: undefined }, { sections: null }, { sections: {} }]) {
    expect(normalizeRuntimeStateNativeSections(frame).sections).toEqual({})
  }
  for (const sections of [{ unexpected: {} }, [], ['unexpected'], false, 0, '', 'unexpected']) {
    expect(normalizeRuntimeStateNativeSections({ sections }).sections).toBe(sections)
    expect(normalizeRuntimeStateNativeSections({ sections }).sections).not.toEqual({})
  }
  const assertUnassignedSections = async (runtime, phase) => {
    const sections = normalizeRuntimeStateNativeSections(runtime.framework_state).sections
    // Do not filter by stateVersion: a stale row still marked current must also
    // prevent an unassigned result. These are the existing reader's aliases.
    const nativeRows = await Section.collection.find({ customerId: ids.customer, tenantId: ids.tenant,
      runtimeInstanceId: oid('golden'), runtimeInstanceKey: keyFor('golden'), $or: [
        { current: true }, { isCurrent: true }, { stateStatus: 'CURRENT' }, { status: 'CURRENT' },
      ] }, { projection: { _id: 1 }, maxTimeMS: 2000 }).limit(1).toArray()
    recordDiagnostic({ kind: 'CANONICAL_EMPTY_SECTIONS', phase, scope: diagnosticScope('golden', fixture.inputs[0]),
      stateVersion: diagnosticState(runtime.stateVersion), rawFieldRecorded: Object.hasOwn(runtime.framework_state, 'sections'),
      canonicalEmpty: sections !== null && typeof sections === 'object' && !Array.isArray(sections)
        && Object.keys(sections).length === 0,
      currentNativeRowsObserved: nativeRows.length, observationLimit: 1 })
    expect(sections).toEqual({})
    expect(nativeRows).toHaveLength(0)
  }
  const population = async (runtime, phase) => {
    const pack = runtime.framework_state.evidence_pack
    // Persist the setup stage before checking it, so a compiler prerequisite
    // failure is visible even when the neutral request helper is never reached.
    recordDiagnostic({ kind: 'GOLDEN_POPULATION_SETUP', phase, scope: diagnosticScope('golden', fixture.inputs[0]),
      stateVersion: diagnosticState(runtime.stateVersion), evidenceReady: pack.evidenceReady === true,
      needsRefresh: pack.needsRefresh === true,
      sourceCount: Array.isArray(pack.sourceRegistry) ? pack.sourceRegistry.length : null,
      evidenceCount: Array.isArray(pack.evidenceObjects) ? pack.evidenceObjects.length : null })
    expect({ type: runtime.runtimeType, status: runtime.status, execution: runtime.executionStatus,
      lifecycle: runtime.framework_state.lifecycle.stage, revision: runtime.revision.revisionNumber })
      .toEqual({ type: 'VALUE_NARRATIVE', status: 'ACTIVE', execution: 'IDLE', lifecycle: 'DRAFT', revision: 1 })
    expect({ customerId: String(runtime.customerId), tenantId: String(runtime.tenantId),
      runtimeId: String(runtime._id), key: runtime.runtimeInstanceKey })
      .toEqual({ ...scopeQuery, runtimeId: String(oid('golden')), key: keyFor('golden') })
    expect(diagnosticState(runtime.stateVersion)).not.toBeNull()
    expect(Number.isFinite(new Date(runtime.updatedAt).getTime())).toBe(true)
    expect(pack.evidenceReady).toBe(true)
    expect(pack.needsRefresh).toBe(false)
    await assertUnassignedSections(runtime, phase)
    expect(pack.discoveryHealth.contradictionCandidates).toEqual([])
    expect(pack.contradictionReviews).toEqual([])
    expect(pack.sourceRegistry.map(row => row.sourceId).sort()).toEqual(fixture.inputs.map(sourceId).sort())
    expect(pack.evidenceObjects.map(row => ({ id: row.evidenceObjectId, sourceId: row.sourceId,
      status: row.reviewStatus })).sort((a, b) => a.id.localeCompare(b.id)))
      .toEqual(fixture.inputs.map(item => ({ id: evidenceId(item), sourceId: sourceId(item), status: 'PENDING' }))
        .sort((a, b) => a.id.localeCompare(b.id)))
    return compileReviewPopulation({ ...runtime, id: String(runtime._id) }, null, Date.now() + 4000)
  }
  const original = await rootFor('golden'), initialPopulation = await population(original, 'INITIAL')
  for (const item of fixture.inputs) {
    const absent = await noWrites(() => inspect('golden', item))
    expect(absent).toMatchObject({ qualification: null, qualificationHash: null, bindingCurrency: 'ABSENT', canWrite: true })
    // Observe the real post-CAS raw lookup without replacing its query/result.
    // Text scope IDs can pass Mongoose's casted update but miss this raw read.
    const lookupSpy = jest.spyOn(Runtime.collection, 'findOne')
    let recorded, rereads
    try {
      recorded = await save('golden', item, { facts: { ...facts, currentness: 'HISTORICAL', limitations: '<script>plain authored text</script>' } })
    } finally {
      rereads = lookupSpy.mock.calls.filter(([query, options]) => String(query?._id) === String(original._id)
        && query.runtimeInstanceKey === original.runtimeInstanceKey && query.stateVersion !== absent.control.stateVersion
        && options?.projection?.framework_state === 1)
      lookupSpy.mockRestore()
      recordDiagnostic({ kind: 'NATIVE_PERSISTENCE_IDENTITY', scope: diagnosticScope('golden', item),
        rereads: rereads.map(([query, options]) => ({ stateVersion: diagnosticState(query.stateVersion),
          nativeRuntimeId: query._id instanceof mongoose.Types.ObjectId,
          nativeCustomerId: query.customerId instanceof mongoose.Types.ObjectId,
          nativeTenantId: query.tenantId instanceof mongoose.Types.ObjectId,
          matchesRuntime: String(query._id) === String(original._id),
          matchesCustomer: String(query.customerId) === scopeQuery.customerId,
          matchesTenant: String(query.tenantId) === scopeQuery.tenantId,
          sessionPresent: Boolean(options.session) })) })
    }
    // Keep an earlier save error intact; identity assertions run only after save
    // returns. The session is recorded as supplied, not claimed live after exit.
    expect(rereads.length).toBeGreaterThan(0)
    for (const [query, options] of rereads) {
      expect(query._id).toBeInstanceOf(mongoose.Types.ObjectId)
      expect(query.customerId).toBeInstanceOf(mongoose.Types.ObjectId)
      expect(query.tenantId).toBeInstanceOf(mongoose.Types.ObjectId)
      expect(String(query.customerId)).toBe(scopeQuery.customerId)
      expect(String(query.tenantId)).toBe(scopeQuery.tenantId)
      expect(options.session).toBeTruthy()
      expect(query.stateVersion).toBe(recorded.data.receipt.body.outputStateVersion)
    }
    const { body, data } = recorded
    expect(data.replay).toBe(false)
    expect(data.receipt.auditVerified).toBe(true)
    expect(data.qualification.facts).toEqual(body.facts)
    expect(data.qualificationHash).toBe(neutralHash(data.qualification))
    const reopened = await noWrites(() => inspect('golden', item))
    expect(reopened.qualification).toEqual(data.qualification)
    expect(reopened.bindingCurrency).toBe('MATCHES_CURRENT_MATERIAL')
    const exact = await noWrites(() => call('get', 'golden', item, { suffix: `/receipts/${data.receipt.receiptId}` }))
    expect(exact.status).toBe(200)
    expect(exact.body.data.receipt).toEqual(data.receipt)
    positive.push({ inputKind: item.kind, runtimeId: String(original._id), evidenceObjectId: evidenceId(item),
      sourceId: sourceId(item), requestKey: body.requestKey, receiptId: data.receipt.receiptId, qualificationHash: data.qualificationHash })
  }
  const final = await rootFor('golden')
  await assertUnassignedSections(final, 'FINAL_STATE')
  expect(final.framework_state.evidence_pack.sourceRegistry).toEqual(original.framework_state.evidence_pack.sourceRegistry)
  for (const row of final.framework_state.evidence_pack.evidenceObjects) {
    expect(row.reviewStatus).toBe('PENDING')
    expect(row).not.toHaveProperty('confidence')
    expect(row).not.toHaveProperty('draftQualification')
    const { neutralQualification: _qualification, ...raw } = row
    expect(raw).toEqual(original.framework_state.evidence_pack.evidenceObjects.find(item => item.evidenceObjectId === row.evidenceObjectId))
  }
  const finalPopulation = await population(final, 'FINAL')
  expect(finalPopulation.populationHash).not.toBe(initialPopulation.populationHash)
  const audits = await Audit.find({ resourceId: original._id })
  expect(audits).toHaveLength(4)
  expect(audits.every(row => row.verifySignature())).toBe(true)
})

test('records a second version and pages verified history while exact old request stays historical', async () => {
  await seed('history')
  const first = await save('history')
  const second = await save('history', fixture.inputs[0], { facts: { ...facts, attribution: 'Recorded author' } })
  expect(second.data.receipt.body.previousReceiptId).toBe(first.data.receipt.receiptId)
  expect(second.data.receipt.body.previousQualificationHash).toBe(first.data.qualificationHash)
  const page = await noWrites(() => call('get', 'history', fixture.inputs[0], { suffix: '/history', query: { limit: 1 } }))
  expect(page.status).toBe(200); expect(page.body.data.items).toHaveLength(1)
  const next = await call('get', 'history', fixture.inputs[0], { suffix: '/history', query: { limit: 1, cursor: page.body.data.nextCursor } })
  expect(next.status).toBe(200)
  expect(new Set([...page.body.data.items, ...next.body.data.items].map(row => row.receiptId)).size).toBe(2)
  const historical = await noWrites(() => call('get', 'history', fixture.inputs[0], { suffix: `/receipts/${first.data.receipt.receiptId}`, bearer: viewerToken }))
  expect(historical.status).toBe(200)
  expect(historical.body.data.receiptCurrency).toBe('HISTORICAL')
  expect(historical.body.data.qualification).toEqual(first.data.qualification)
  expect((await noWrites(() => call('get', 'history', fixture.inputs[0], {
    suffix: `/requests/${first.body.requestKey}`, bearer: viewerToken }))).status).toBe(404)
})

test('exact PATCH replay adds no writes after another qualification and after locking', async () => {
  await seed('replay')
  const first = await save('replay')
  await save('replay', fixture.inputs[1])
  await Runtime.collection.updateOne({ _id: oid('replay') }, { $set: { status: 'LOCKED' } })
  const replay = await noWrites(() => call('patch', 'replay', fixture.inputs[0], { body: first.body }))
  expect(replay.status).toBe(200); expect(replay.body.data.replay).toBe(true)
  expect(replay.body.data.receipt.receiptId).toBe(first.data.receipt.receiptId)
  const fresh = await noWrites(() => call('patch', 'replay', fixture.inputs[0], { body: { ...first.body, requestKey: randomUUID() } }))
  expect(fresh.status).toBe(409)
})

test.each(['request', 'state', 'updatedAt', 'evidence', 'source', 'previous'])('refuses exact %s conflict without writes', async mode => {
  const label = `conflict-${mode}`
  await seed(label)
  const first = await save(label)
  const body = mode === 'request' ? { ...first.body, facts: { ...facts, time: 'Changed' } }
    : command(await inspect(label))
  if (mode === 'state') body.expectedStateVersion = `rsv2:${randomUUID()}`
  if (mode === 'updatedAt') body.expectedUpdatedAt = '2000-01-01T00:00:00.000Z'
  if (mode === 'evidence') body.expectedEvidenceFingerprint = `sha256:${'0'.repeat(64)}`
  if (mode === 'source') body.expectedSourceFingerprint = `sha256:${'0'.repeat(64)}`
  if (mode === 'previous') body.expectedQualificationHash = null
  const response = await noWrites(() => call('patch', label, fixture.inputs[0], { body }))
  expect(response.status).toBe(409); expect(response.body.error.code).toBe('NEUTRAL_QUALIFICATION_CONFLICT')
})

test('real concurrent CAS permits exactly one new qualification and required audit', async () => {
  await seed('concurrent')
  const body = command(await inspect('concurrent')), beforeAudit = await Audit.countDocuments(), beforeReceipt = await Receipt.countDocuments()
  const results = await Promise.all([body, { ...body, requestKey: randomUUID(), facts: { ...facts, time: 'Historical' } }]
    .map(commandBody => call('patch', 'concurrent', fixture.inputs[0], { body: commandBody })))
  expect(results.map(response => response.status).sort()).toEqual([200, 409])
  expect(await Audit.countDocuments()).toBe(beforeAudit + 1)
  expect(await Receipt.countDocuments()).toBe(beforeReceipt + 1)
})

test('concurrent identical request keys return one signed result without a second rollover', async () => {
  await seed('same-key-concurrent')
  const body = command(await inspect('same-key-concurrent')), beforeAudit = await Audit.countDocuments(), beforeReceipt = await Receipt.countDocuments()
  const responses = await Promise.all([0, 1].map(() => call('patch', 'same-key-concurrent', fixture.inputs[0], { body })))
  expect(responses.map(response => response.status)).toEqual([200, 200])
  expect(new Set(responses.map(response => response.body.data.receipt.receiptId)).size).toBe(1)
  expect(responses.map(response => response.body.data.replay).sort()).toEqual([false, true])
  expect(await Audit.countDocuments()).toBe(beforeAudit + 1)
  expect(await Receipt.countDocuments()).toBe(beforeReceipt + 1)
})

test.each(['audit', 'receipt'])('rolls back root/native/history when required %s insertion fails', async stage => {
  const label = `rollback-${stage}`
  await seed(label)
  const body = command(await inspect(label)), before = await snapshot()
  const target = stage === 'audit' ? Audit : Receipt, method = stage === 'audit' ? 'createLog' : 'create'
  const original = target[method].bind(target)
  let inserted = false
  const spy = jest.spyOn(target, method).mockImplementation(async (...args) => {
    const result = await original(...args)
    const saved = Array.isArray(result) ? result[0] : result
    expect(args[1].session.inTransaction()).toBe(true)
    expect(await target.findById(saved._id).session(args[1].session).lean()).toBeTruthy()
    inserted = true
    throw new Error('Synthetic failure after actual transaction insertion')
  })
  let response
  try { response = await call('patch', label, fixture.inputs[0], { body }) } finally { spy.mockRestore() }
  expect(inserted).toBe(true); expect(response.status).toBe(503)
  expect(response.body.error.code).toBe('NEUTRAL_QUALIFICATION_UNAVAILABLE')
  expect(await snapshot()).toEqual(before)
})

test('authentication and stored VIEW versus UPDATE grants remain distinct', async () => {
  await seed('permissions')
  expect((await noWrites(() => call('get', 'permissions', fixture.inputs[0], { bearer: null }))).status).toBe(401)
  expect((await noWrites(() => call('get', 'permissions', fixture.inputs[0], { bearer: noViewToken }))).status).toBe(403)
  const viewed = await inspect('permissions', fixture.inputs[0], { bearer: viewerToken })
  expect(viewed.canWrite).toBe(false)
  expect((await noWrites(() => call('patch', 'permissions', fixture.inputs[0], { bearer: viewerToken, body: command(viewed) }))).status).toBe(403)
})

test.each(['tenant', 'customer'])('shared user cannot substitute selected %s for the requested runtime', async mode => {
  const label = `scope-${mode}`
  await seed(label)
  const body = command(await inspect(label))
  const query = mode === 'tenant' ? { tenantId: String(ids.otherTenant) }
    : { customerId: String(ids.otherCustomer), tenantId: String(ids.foreignTenant) }
  for (const method of ['get', 'patch']) {
    const response = await noWrites(() => call(method, label, fixture.inputs[0], { query, ...(method === 'patch' ? { body } : {}) }))
    expect(response.status).toBe(404); expect(response.body).not.toHaveProperty('data')
  }
})

test.each(['runtime', 'native', 'receipt'])('mounted rejected %s dependency never becomes an empty success', async mode => {
  const label = `dependency-${mode}`
  await seed(label)
  if (mode === 'receipt') await save(label)
  const target = mode === 'runtime' ? Runtime.collection : mode === 'native' ? Evidence.collection : Receipt.collection
  const method = mode === 'native' ? 'find' : 'findOne'
  const spy = method === 'find' ? jest.spyOn(target, method).mockImplementation(() => ({ toArray: async () => { throw new Error('Synthetic rejected cursor') } }))
    : jest.spyOn(target, method).mockRejectedValue(new Error('Synthetic rejected dependency'))
  let response
  try { response = await call('get', label, fixture.inputs[0]) } finally { spy.mockRestore() }
  expect(response.status).toBe(503); expect(response.body.error.code).toBe('NEUTRAL_QUALIFICATION_UNAVAILABLE')
  expect(response.body).not.toHaveProperty('data')
})

test.each(['body', 'audit', 'missing-parent'])('corrupt %s refuses current, exact and history reads', async mode => {
  const label = `tamper-${mode}`
  await seed(label)
  const first = await save(label), second = await save(label, fixture.inputs[0], { facts: { ...facts, time: 'As of historical date' } })
  let restore
  if (mode === 'body') {
    const row = await Receipt.collection.findOne({ receiptId: second.data.receipt.receiptId })
    await Receipt.collection.updateOne({ _id: row._id }, { $set: { 'body.rationale': 'Tampered' } })
    restore = () => Receipt.collection.replaceOne({ _id: row._id }, row)
  } else if (mode === 'audit') {
    const row = await Audit.collection.findOne({ _id: new mongoose.Types.ObjectId(second.data.receipt.auditId) })
    await Audit.collection.updateOne({ _id: row._id }, { $set: { signature: 'tampered' } })
    restore = () => Audit.collection.replaceOne({ _id: row._id }, row)
  } else {
    const row = await Receipt.collection.findOne({ receiptId: first.data.receipt.receiptId })
    await Receipt.collection.deleteOne({ _id: row._id })
    restore = () => Receipt.collection.insertOne(row)
  }
  try {
    for (const suffix of ['', `/receipts/${second.data.receipt.receiptId}`, '/history']) {
      const response = await noWrites(() => call('get', label, fixture.inputs[0], { suffix }))
      expect(response.status).toBe(503); expect(response.body.error.code).toBe('NEUTRAL_QUALIFICATION_UNAVAILABLE')
      expect(response.body).not.toHaveProperty('data')
    }
  } finally { await restore() }
})

test.each(['absent', 'stale'])('refuses %s native source version without substituting root data', async mode => {
  const label = `native-${mode}`
  await seed(label)
  const item = fixture.inputs[0], root = await rootFor(label)
  const selected = root.framework_state.evidence_pack.evidenceObjects.filter(row => row.evidenceObjectId === evidenceId(item))
  expect(selected).toHaveLength(1)
  expect(selected[0].sourceId).toBe(sourceId(item))
  const filter = { customerId: ids.customer, tenantId: ids.tenant, runtimeInstanceId: root._id,
    runtimeInstanceKey: root.runtimeInstanceKey, stateVersion: root.stateVersion, current: true,
    sourceId: selected[0].sourceId }
  const rows = await Source.collection.find(filter).limit(2).toArray()
  expect(rows).toHaveLength(1)
  const row = rows[0], target = { ...filter, _id: row._id }, staleVersion = `rsv2:${randomUUID()}`
  expect(row.sourceStateVersion).toBe(root.stateVersion)
  try {
    const changed = await Source.collection.updateOne(target, mode === 'absent' ? { $unset: { sourceStateVersion: '' } }
      : { $set: { sourceStateVersion: staleVersion } })
    const corrupted = await Source.collection.findOne(target)
    recordDiagnostic({ kind: 'NATIVE_CORRUPTION', scope: diagnosticScope(label, item), mode,
      modifiedCount: changed.modifiedCount, before: sourceWitness(row), after: sourceWitness(corrupted) })
    expect(changed.modifiedCount).toBe(1)
    expect(corrupted).not.toBeNull()
    if (mode === 'absent') expect(corrupted).not.toHaveProperty('sourceStateVersion')
    else expect(corrupted.sourceStateVersion).toBe(staleVersion)
    const response = await noWrites(() => call('get', label, item))
    expect(response.status).toBe(409); expect(response.body.error.code).toBe('NEUTRAL_QUALIFICATION_CONFLICT')
  } finally {
    const restored = await Source.collection.replaceOne(target, row)
    const readback = await Source.collection.findOne(target)
    const exactRestoration = Boolean(readback) && mongoose.mongo.BSON.serialize(readback).equals(mongoose.mongo.BSON.serialize(row))
    recordDiagnostic({ kind: 'NATIVE_RESTORATION', scope: diagnosticScope(label, item), mode,
      matchedCount: restored.matchedCount, after: sourceWitness(readback), exactRestoration })
    expect(restored.matchedCount).toBe(1)
    expect(exactRestoration).toBe(true)
    expect(readback).toEqual(row)
  }
})

test('strict malformed command and pagination inputs do not write or infer defaults', async () => {
  await seed('validation')
  const body = command(await inspect('validation'))
  for (const invalid of [{ ...body, facts: { ...facts, confidence: 'HIGH' } }, { ...body, facts: { ...facts, time: '' } }]) {
    expect((await noWrites(() => call('patch', 'validation', fixture.inputs[0], { body: invalid }))).status).toBe(422)
  }
  expect((await noWrites(() => call('get', 'validation', fixture.inputs[0], { suffix: '/history', query: { limit: 21 } }))).status).toBe(422)
  expect((await noWrites(() => call('get', 'validation', fixture.inputs[0], { suffix: '/history', query: { cursor: 'not-json' } }))).status).toBe(422)
  const invalidDateCursor = Buffer.from(JSON.stringify({ createdAt: 'not-a-date', receiptId: randomUUID() })).toString('base64url')
  expect((await noWrites(() => call('get', 'validation', fixture.inputs[0], { suffix: '/history', query: { cursor: invalidDateCursor } }))).status).toBe(422)
})

test('explicit rejection preserves the authored record and marks its changed material binding historical', async () => {
  await seed('review-preservation')
  const first = await save('review-preservation'), before = await rootFor('review-preservation')
  const selectedBefore = before.framework_state.evidence_pack.evidenceObjects.find(row => row.evidenceObjectId === evidenceId(fixture.inputs[0]))
  const rationale = 'Synthetic review rejection to verify preserved qualification history.'
  expect(selectedBefore.reviewStatus).toBe('PENDING')
  expect(before.framework_state.evidence_pack.evidenceReady).toBe(true)
  const response = await request(app).patch(`/${keyFor('review-preservation')}/discovery-evidence/${evidenceId(fixture.inputs[0])}/review`)
    .query(scopeQuery).set('Authorization', `Bearer ${token}`)
    .send({ expectedUpdatedAt: before.updatedAt.toISOString(), reviewStatus: 'REJECTED', rationale })
  expect(response.status).toBe(200)
  const reopened = await noWrites(() => inspect('review-preservation'))
  expect(reopened.qualification).toEqual(first.data.qualification)
  expect(reopened.bindingCurrency).toBe('STALE_MATERIAL')
  const after = await rootFor('review-preservation')
  const selectedAfter = after.framework_state.evidence_pack.evidenceObjects.find(row => row.evidenceObjectId === evidenceId(fixture.inputs[0]))
  expect(selectedAfter.reviewStatus).toBe('REJECTED')
  expect(selectedAfter.reviewRationale).toBe(rationale)
  const beforePack = before.framework_state.evidence_pack, afterPack = after.framework_state.evidence_pack
  const reviewedAt = afterPack.state.lastReviewedAt
  expect(typeof reviewedAt).toBe('string')
  expect(Number.isFinite(Date.parse(reviewedAt))).toBe(true)
  expect(new Date(reviewedAt).toISOString()).toBe(reviewedAt)
  expect(selectedAfter.rejectionTimestamp).toBe(reviewedAt)
  const expectedEvidence = beforePack.evidenceObjects.map(row => row.evidenceObjectId === selectedBefore.evidenceObjectId
    ? { ...row, reviewStatus: 'REJECTED', reviewRationale: rationale } : row)
  // Review rebuilds derived source metadata. Its protected inputs must still
  // come from the pre-review record, rather than from the value being checked.
  expect(afterPack.sourceRegistry).toEqual(buildDiscoverySourceRegistry({
    capturedAt: beforePack.refreshedAt || reviewedAt, evidenceObjects: expectedEvidence,
    sourceRegistry: beforePack.sourceRegistry, sources: beforePack.lineage?.sources || [],
  }))
  const sourceIds = fixture.inputs.map(sourceId).sort()
  expect(beforePack.sourceRegistry.map(row => row.sourceId).sort()).toEqual(sourceIds)
  expect(afterPack.sourceRegistry.map(row => row.sourceId).sort()).toEqual(sourceIds)
  expect(afterPack.evidenceObjects.map(row => [row.evidenceObjectId, row.sourceId])
    .sort((a, b) => a[0].localeCompare(b[0]))).toEqual(beforePack.evidenceObjects
    .map(row => [row.evidenceObjectId, row.sourceId]).sort((a, b) => a[0].localeCompare(b[0])))
  for (const source of afterPack.sourceRegistry) {
    const original = beforePack.sourceRegistry.find(row => row.sourceId === source.sourceId)
    for (const key of ['sourceId', 'sourceType', 'title', 'sourceRef', 'lineageRef', 'contentHash', 'sourceCapture']) {
      expect(source[key]).toEqual(original[key])
    }
    const rejected = source.sourceId === selectedBefore.sourceId ? 1 : 0
    expect({ generated: source.evidenceObjectsGenerated, produced: source.evidenceProduced,
      accepted: source.acceptedEvidenceObjects, rejected: source.rejectedEvidenceObjects,
      pending: source.pendingEvidenceObjects }).toEqual({ generated: 1, produced: 1, accepted: 0,
      rejected, pending: 1 - rejected })
  }
  for (const row of after.framework_state.evidence_pack.evidenceObjects) expect(row).not.toHaveProperty('confidence')
  const native = await Evidence.findOne({ runtimeInstanceId: oid('review-preservation'), evidenceObjectId: evidenceId(fixture.inputs[0]), current: true }).lean()
  expect(native.reviewStatus).toBe('REJECTED')
  expect(native.reviewRationale).toBe(rationale)
  expect(native.neutralQualification).toEqual(first.data.qualification)
  expect(native).not.toHaveProperty('confidence')
  const publicRead = await request(app).get(`/${keyFor('review-preservation')}/state/evidence`).query(scopeQuery)
    .set('Authorization', `Bearer ${token}`)
  expect(publicRead.status).toBe(200)
  expect(publicRead.body.data.evidenceObjects.find(row => row.evidenceObjectId === evidenceId(fixture.inputs[0])).neutralQualification)
    .toEqual(first.data.qualification)
})

test('post-commit verification failure reports committed uncertainty and recovers only by the original request', async () => {
  await seed('post-commit')
  const body = command(await inspect('post-commit')), originalCreate = Receipt.create.bind(Receipt)
  const originalFind = Receipt.collection.findOne.bind(Receipt.collection)
  let inserted = false
  const createSpy = jest.spyOn(Receipt, 'create').mockImplementation(async (...args) => {
    const value = await originalCreate(...args); inserted = true; return value
  })
  const findSpy = jest.spyOn(Receipt.collection, 'findOne').mockImplementation((...args) => {
    if (inserted) return Promise.reject(new Error('Synthetic post-commit read failure'))
    return originalFind(...args)
  })
  let response
  try { response = await call('patch', 'post-commit', fixture.inputs[0], { body }) }
  finally { createSpy.mockRestore(); findSpy.mockRestore() }
  expect(response.status).toBe(503)
  expect(response.body.error.code).toBe('NEUTRAL_QUALIFICATION_FINALIZATION_UNVERIFIED')
  expect(response.body.error.details).toMatchObject({ sourceMutationCommitted: true, requestKey: body.requestKey })
  expect(await Receipt.countDocuments({ runtimeInstanceId: oid('post-commit') })).toBe(1)
  expect(await Audit.countDocuments({ resourceId: oid('post-commit') })).toBe(1)
  const recovered = await noWrites(() => call('get', 'post-commit', fixture.inputs[0], { suffix: `/requests/${body.requestKey}` }))
  expect(recovered.status).toBe(200)
  expect(recovered.body.data.receipt.receiptId).toBe(response.body.error.details.receiptId)
})

test('ordered compound indexes are required and the actual history query has an indexed bounded plan', async () => {
  await seed('indexes')
  await save('indexes')
  const filter = { customerId: ids.customer, tenantId: ids.tenant, runtimeInstanceId: oid('indexes'), evidenceObjectId: evidenceId(fixture.inputs[0]) }
  const plan = await Receipt.find(filter).sort({ createdAt: -1, receiptId: -1 }).limit(20).explain('executionStats')
  const winning = JSON.stringify(plan.queryPlanner.winningPlan)
  expect(winning).toContain('scoped_qualification_history')
  expect(winning).not.toContain('"stage":"SORT"')
  expect(plan.executionStats.nReturned).toBeLessThanOrEqual(20)
  indexQueryProofs.push({ filter: Object.fromEntries(Object.entries(filter).map(([key, value]) => [key, String(value)])), plan })
  const [keys, config] = Receipt.schema.indexes().find(([, options]) => options.name === 'unique_scoped_qualification_request')
  const reversed = Object.fromEntries(Object.entries(keys).reverse())
  await Receipt.collection.dropIndex(config.name)
  await Receipt.collection.createIndex(reversed, { name: config.name, unique: true })
  try {
    const body = command(await inspect('indexes'))
    const response = await noWrites(() => call('patch', 'indexes', fixture.inputs[0], { body }))
    expect(response.status).toBe(503); expect(response.body.error.code).toBe('NEUTRAL_QUALIFICATION_UNAVAILABLE')
  } finally {
    await Receipt.collection.dropIndex(config.name)
    await Receipt.collection.createIndex(keys, config)
  }
})

test('history byte bounds fail closed and a smaller verified page remains available', async () => {
  await seed('bounded-history')
  const large = { scope: 's'.repeat(2000), currentness: 'c'.repeat(2000), time: 't'.repeat(2000),
    historicalContext: 'h'.repeat(4000), attribution: 'a'.repeat(1000), permittedStatement: 'p'.repeat(8000),
    permittedInterpretation: 'i'.repeat(4000), prohibitedInterpretation: 'b'.repeat(4000), limitations: 'l'.repeat(4000) }
  for (let index = 0; index < 8; index++) await save('bounded-history', fixture.inputs[0], { facts: large })
  const blocked = await noWrites(() => call('get', 'bounded-history', fixture.inputs[0], { suffix: '/history', query: { limit: 20 } }))
  expect(blocked.status).toBe(503); expect(blocked.body).not.toHaveProperty('data')
  const smaller = await noWrites(() => call('get', 'bounded-history', fixture.inputs[0], { suffix: '/history', query: { limit: 1 } }))
  expect(smaller.status).toBe(200); expect(smaller.body.data.items).toHaveLength(1)
}, 120000)

// The owner requests at most 2 seconds per query. The driver applies remaining
// transaction CSOT on the wire: 4 seconds for reads, 12 seconds for mutations.
test('requested query bounds and actual read/write transaction CSOT wire bounds remain distinct', async () => {
  await seed('budgets')
  const body = command(await inspect('budgets')), events = [], client = mongoose.connection.getClient()
  const listener = event => {
    const command = event.command
    if (command.find === Runtime.collection.name || command.findAndModify === Runtime.collection.name || command.update === Runtime.collection.name) {
      events.push({ kind: event.commandName, txnNumber: command.txnNumber?.toString(),
        transactionId: `${command.lsid?.id?.toString('hex')}:${command.txnNumber?.toString()}`,
        autocommit: command.autocommit, maxTimeMS: command.maxTimeMS })
    }
  }
  const spy = jest.spyOn(Runtime.collection, 'findOne') // Default call-through; no replacement query or result.
  client.on('commandStarted', listener)
  let response, requested
  try {
    response = await call('patch', 'budgets', fixture.inputs[0], { body })
  } finally {
    requested = spy.mock.calls.filter(([, options]) => options?.maxTimeMS !== undefined)
      .map(([, options]) => ({ maxTimeMS: options.maxTimeMS, sessionPresent: Boolean(options.session) }))
    spy.mockRestore(); client.off('commandStarted', listener)
    const proof = { requested, wire: events }
    budgetProofs.push(proof)
    recordDiagnostic({ kind: 'BUDGETS', scope: diagnosticScope('budgets', fixture.inputs[0]),
      requestKey: body.requestKey, responseReceived: Boolean(response), status: response?.status ?? null,
      errorCode: diagnosticToken(response?.body?.error?.code),
      errorReason: diagnosticToken(response?.body?.error?.details?.reason), ...proof })
  }
  expect(response.status).toBe(200)
  expect(requested.length).toBeGreaterThan(0)
  expect(requested.every(row => row.maxTimeMS > 0 && row.maxTimeMS <= 2000 && row.sessionPresent)).toBe(true)
  const writes = new Set(events.filter(row => row.kind !== 'find').map(row => row.transactionId))
  const reads = events.filter(row => row.kind === 'find' && row.txnNumber !== undefined)
  expect(writes.size).toBeGreaterThan(0)
  expect(reads.some(row => writes.has(row.transactionId))).toBe(true)
  expect(reads.some(row => !writes.has(row.transactionId))).toBe(true)
  for (const row of reads) {
    expect(row.autocommit).toBe(false)
    expect(Number.isInteger(row.maxTimeMS)).toBe(true)
    expect(row.maxTimeMS).toBeGreaterThan(0)
    expect(row.maxTimeMS).toBeLessThanOrEqual(writes.has(row.transactionId) ? 12000 : 4000)
  }
})
