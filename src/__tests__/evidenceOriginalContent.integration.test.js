import { beforeAll, afterAll, test, expect, jest } from '@jest/globals'
import { spawnSync } from 'node:child_process'
import { coverageSources, researchSourceFor } from './fixtures/publicResearchCoverageFixture.js'
import { acquirePublicResearchFixturePages } from '../services/publicResearchTraversalService.js'
import { normalizeDiscoveryEvidenceObjects, buildDiscoverySourceRegistry } from '../services/discoveryIntelligenceService.js'
import { lookupAcquisitionRequest, startAcquisitionRun, bindAcquisitionSourceProcessing, withAcquisitionTransaction,
  recordAcquisitionTerminal, readCommittedAcquisition } from '../services/acquisitionRunService.js'
import { createRetainedPdfFixture, createRetainedPptxFixture, retainedDocumentText } from './fixtures/retainedDocumentFormats.js'
import { createHash, randomUUID } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import mongoose from 'mongoose'
import express from 'express'
import request from 'supertest'
import { MongoMemoryReplSet } from 'mongodb-memory-server'
import { Customer, Tenant, LicenseLevel, Role, User, FrameworkPackage } from '../models/index.js'
import Runtime from '../models/RuntimeInstance.js'
import AcquisitionRun from '../models/RuntimeAcquisitionRun.js'
import { acquireWebsiteDiscoveryEvidence, ingestUploadedDocumentDiscoveryEvidence } from '../services/discoveryIntelligenceService.js'
import Source from '../models/RuntimeEvidenceSource.js'
import Evidence from '../models/RuntimeEvidenceObject.js'
import Section from '../models/RuntimeStateSection.js'
import Migration from '../models/RuntimeStateMigrationReceipt.js'
import Graph from '../models/RuntimeGraphSnapshot.js'
import GraphElement from '../models/RuntimeGraphElement.js'
import Registry from '../models/RuntimePathRegistry.js'
import Content from '../models/EvidenceOriginalContent.js'
import Chunk from '../models/EvidenceOriginalChunk.js'
import Receipt from '../models/EvidenceOriginalRequestReceipt.js'
import Audit from '../models/AuditLog.js'
import router from '../routes/runtimeInstances.routes.js'
import tokenService from '../services/tokenService.js'
import auditService from '../services/auditService.js'
import { stageRuntimeStateNativeInitialization, normalizeRuntimeStateNativeSections } from '../services/runtimeStateNativeInitializationService.js'
import { stageRuntimeStateSourceRollover } from '../services/runtimeStateSourceRolloverService.js'
import { compileReviewPopulation } from '../services/reviewCompletionService.js'
import { originalByteHash, ORIGINAL_CHUNK_BYTES } from '../services/evidenceOriginalContentContract.js'

// This suite creates only self-authored synthetic candidate Sources. It does
// not accept evidence, invoke a provider, freeze a package or activate policy
// for customers. The retained rows support a separate-process signature proof.
const fixturePath = new URL('./fixtures/evidenceOriginalContentFixture.json', import.meta.url)
const testPath = new URL(import.meta.url)
const fixture = JSON.parse(fs.readFileSync(fixturePath, 'utf8'))
const namespace = randomUUID()
const database = `original_content_${namespace.replaceAll('-', '')}`
const rollbackStages = ['root-audit', 'capture-audit', 'chunk', 'receipt']
const mismatchedContexts = ['capture', 'metadata', 'bytes', 'recovery'].flatMap(surface => ['tenant', 'customer']
  .map(context => ({ surface, context, label: `selected-${surface}-${context}` })))
const labels = ['research-coverage', 'research-coverage-protected', 'golden', 'reuse', ...rollbackStages.map(stage => `rollback-${stage}`), 'read-audit', 'tamper', 'scope',
  'scope-foreign', ...mismatchedContexts.map(row => row.label), 'dependency-runtime', 'dependency-content',
  'policy', 'decided', 'concurrent', 'parent', 'expired', 'changed', 'reviewed', 'url-adapter', 'url-adapter-failure', 'url-adapter-policy', 'url-adapter-identity', 'url-scope', 'url-scope-other-tenant', 'url-scope-other-customer', 'url-scope-dependency', 'upload-txt', 'upload-docx', 'upload-pdf', 'upload-pptx', 'upload-failure', 'upload-policy', 'upload-identity', 'upload-scope', 'upload-scope-other-tenant', 'upload-scope-other-customer', 'upload-dependency', 'upload-mixed', 'upload-url-mixed']
const oid = label => new mongoose.Types.ObjectId(createHash('sha256').update(`${namespace}:${label}`).digest('hex').slice(0, 24))
const ids = Object.fromEntries(['customer', 'tenant', 'otherTenant', 'foreignCustomer', 'foreignTenant', 'actor', 'noView', 'shared', 'license', 'package'].map(key => [key, oid(key)]))
const models = [Customer, Tenant, LicenseLevel, Role, User, FrameworkPackage, Runtime, Source, Evidence, Section,
  Migration, Graph, GraphElement, Registry, Content, Chunk, Receipt, Audit, AcquisitionRun]
const policies = [], positive = [], fixtureScopes = []
const previousEnvironment = Object.fromEntries(['FS006_ORIGINAL_FIXTURE_ENABLED', 'FS006_ORIGINAL_FIXTURE_POLICY'].map(key => [key, process.env[key]]))
let replica, dbPath, uri, app, token, noViewToken, sharedToken, replicaSetName, ownedIdentity
const sha = file => createHash('sha256').update(fs.readFileSync(file)).digest('hex')
const bytesFor = item => item.text !== undefined ? Buffer.from(item.text.repeat(item.repeatCount ?? 1), 'utf8') : Buffer.from(item.contentBase64, 'base64')
const keyFor = label => `original-${label}-${namespace}`
const versionFor = (label, suffix) => {
  const hash = createHash('sha256').update(`${namespace}:${label}:${suffix}`).digest('hex')
  return `rsv2:${hash.slice(0, 8)}-${hash.slice(8, 12)}-4${hash.slice(13, 16)}-8${hash.slice(17, 20)}-${hash.slice(20, 32)}`
}
const scopeQuery = { customerId: String(ids.customer), tenantId: String(ids.tenant) }
const rootFor = label => Runtime.findById(oid(label)).lean()
const sourceId = item => `original-${item.key}`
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
const protectedSnapshot = async () => {
  const result = await snapshot()
  delete result.auditlogs
  return result
}
const activate = (label, patch = {}) => {
  const policy = { ...fixture.policy, profiles: fixture.inputs.map(item => ({ actorUserId: String(ids.actor),
    binding: { customerId: String(ids.customer), tenantId: String(ids.tenant), runtimeInstanceId: String(oid(label)),
      runtimeInstanceKey: keyFor(label), revisionNumber: 1, sourceId: sourceId(item), sourceContentHash: null, sourceLocator: item.locator },
    inputKind: item.kind, byteHash: originalByteHash(bytesFor(item)), retain: true, read: true,
    rightsEvidence: 'SELF_AUTHORED_SYNTHETIC_QA_FIXTURE', ...patch })) }
  policies.push(policy)
  process.env.FS006_ORIGINAL_FIXTURE_ENABLED = 'true'
  process.env.FS006_ORIGINAL_FIXTURE_POLICY = JSON.stringify(policy)
  return policy
}
const seed = async (label, owner = { customerId: ids.customer, tenantId: ids.tenant }, sourceInputs = fixture.inputs) => {
  expect(labels).toContain(label)
  const state = versionFor(label, 'initial'), next = versionFor(label, 'sources')
  const runtime = new Runtime({ _id: oid(label), runtimeInstanceKey: keyFor(label), customerId: owner.customerId,
    tenantId: owner.tenantId, name: `Self-authored ${label}`, frameworkKey: 'ORIGINAL_FIXTURE', packageId: ids.package,
    packageKey: 'original-fixture', packageVersion: '0.2', dependencyLockId: 'synthetic-dependency',
    activationId: 'synthetic-activation', deploymentId: 'synthetic-deployment', createdBy: ids.actor, updatedBy: ids.actor,
    evidence: { activationId: 'synthetic-activation', deploymentId: 'synthetic-deployment', dependencySnapshotId: 'synthetic-dependency' },
    status: 'ACTIVE', executionStatus: 'IDLE', stateVersion: state, revision: { revisionNumber: 1 },
    framework_state: { lifecycle: { stage: 'DRAFT' }, sections: {}, evidence_pack: {}, intelligence_graph: {} } })
  const sources = sourceInputs.map(item => ({ sourceId: sourceId(item), sourceType: item.sourceType,
    title: `Self-authored ${item.key}`, label: `Self-authored ${item.key}`, sourceRef: item.locator,
    lineageRef: `fixture:${item.key}`, acquisitionStatus: 'CAPTURED', reviewStatus: 'PENDING_REVIEW' }))
  const framework = { lifecycle: { stage: 'DRAFT' }, sections: {}, evidence_pack: {
    sourceRegistry: sources, evidenceObjects: [], lineage: { sources }, evidenceReady: false, needsRefresh: false,
    discoveryHealth: { contradictionCandidates: [] }, contradictionReviews: [] },
  intelligence_graph: { graphVersion: next, nodes: [], edges: [] } }
  const session = await mongoose.startSession()
  try { await session.withTransaction(async () => {
    await runtime.save({ session })
    await stageRuntimeStateNativeInitialization({ actorUserId: ids.actor, runtimeInstance: runtime, session })
    await stageRuntimeStateSourceRollover({ runtimeInstance: runtime, expectedStateVersion: state, nextStateVersion: next,
      nextFrameworkState: framework, mutationTimestamp: new Date().toISOString(), session })
    await Runtime.collection.updateOne({ _id: runtime._id }, { $set: { framework_state: framework, stateVersion: next } }, { session })
  }) } finally { await session.endSession() }
  fixtureScopes.push({ runtimeId: String(runtime._id), key: runtime.runtimeInstanceKey, populationStage: 'INITIAL', sources: sourceInputs.map(item => ({
    sourceId: sourceId(item), kind: item.kind, byteHash: originalByteHash(bytesFor(item)), byteLength: bytesFor(item).length, fixtureInputKey: item.key })) })
  if (String(owner.customerId) === String(ids.customer)) activate(label)
  return rootFor(label)
}
const payloadFor = async (label, item, extra = {}) => {
  const root = await rootFor(label)
  let parent
  if (item.parentKey) {
    const row = await Content.findOne({ runtimeInstanceId: root._id, sourceId: `original-${item.parentKey}` }).lean()
    parent = { sourceId: row.sourceId, originalId: row.originalId, byteHash: row.reference.byteHash }
  }
  return { requestKey: randomUUID(), expectedStateVersion: root.stateVersion, expectedUpdatedAt: root.updatedAt.toISOString(),
    input: item.kind === 'EMAIL_TEXT' ? { kind: item.kind, text: item.text }
      : { kind: item.kind, contentBase64: bytesFor(item).toString('base64'), ...(parent ? { parent } : {}) }, ...extra }
}
const capture = (label, item, payload, bearer = token, query = {}) => {
  const call = request(app).post(`/${keyFor(label)}/discovery-sources/${sourceId(item)}/originals`).query({ ...scopeQuery, ...query }).send(payload)
  return bearer ? call.set('Authorization', `Bearer ${bearer}`) : call
}
const read = (label, item, originalId, { bearer = token, query = {}, content = true } = {}) => {
  const call = request(app).get(`/${keyFor(label)}/discovery-sources/${sourceId(item)}/originals/${originalId}${content ? '/content' : ''}`)
    .query({ ...scopeQuery, purpose: 'Verify the self-authored synthetic original bytes.', ...query })
  return bearer ? call.set('Authorization', `Bearer ${bearer}`) : call
}
const attach = async (label, item) => {
  const payload = await payloadFor(label, item), response = await capture(label, item, payload)
  expect(response.status).toBe(200)
  return { payload, result: response.body.data }
}
const expectDenialOnly = async (before, beforeAudits) => {
  expect(await protectedSnapshot()).toEqual(before)
  expect(await Audit.countDocuments()).toBe(beforeAudits + 1)
  const latest = await Audit.findOne().sort({ _id: -1 })
  expect(latest.action).toBe('ACCESS_DENIED'); expect(latest.verifySignature()).toBe(true)
}

beforeAll(async () => {
  expect(mongoose.connection.readyState).toBe(0)
  expect(process.env.VMF_ORIGINAL_EVIDENCE_DIR).toBeTruthy()
  expect(process.env.AUDIT_SIGNATURE_ACTIVE_KEY_ID).toBeTruthy()
  const directory = path.resolve(process.env.VMF_ORIGINAL_EVIDENCE_DIR)
  fs.mkdirSync(directory, { recursive: true })
  const declaration = { namespace, database, fixturePath: fileURLToPath(fixturePath), fixtureSha256: sha(fixturePath),
    scopes: labels.map(label => ({ label, runtimeId: String(oid(label)), key: keyFor(label),
      initialState: versionFor(label, 'initial'), sourceState: versionFor(label, 'sources') })),
    sourceInputs: fixture.inputs.map(item => ({ fixtureInputKey: item.key, sourceId: sourceId(item), byteHash: originalByteHash(bytesFor(item)) })) }
  fs.writeFileSync(path.join(directory, 'fixture-declaration.json'), JSON.stringify(declaration, null, 2))
  dbPath = fs.mkdtempSync(path.join(directory, 'original-mongo-'))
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
  await LicenseLevel.create({ _id: ids.license, name: 'Original fixture licence', homeExperience: 'CORE',
    featureEntitlements: ['VMF'], isActive: true, createdBy: ids.actor, updatedBy: ids.actor })
  await Customer.collection.insertMany([ids.customer, ids.foreignCustomer].map((id, index) => ({ _id: id,
    name: `Original fixture customer ${index}`, nameNormalized: `original fixture customer ${index}`,
    status: 'ACTIVE', topology: 'MULTI_TENANT', licenseLevelId: ids.license, entitlements: [] })))
  await Tenant.collection.insertMany([ids.tenant, ids.otherTenant].map((id, index) => ({ _id: id, customerId: ids.customer,
    name: `Original tenant ${index}`, status: 'ENABLED' })))
  await Tenant.collection.insertOne({ _id: ids.foreignTenant, customerId: ids.foreignCustomer,
    name: 'Original foreign customer tenant', status: 'ENABLED' })
  await Role.create({ key: 'ORIGINAL_FIXTURE_EDITOR', name: 'Synthetic original editor', scope: 'TENANT', isActive: true,
    isSystem: false, permissions: ['VMF_VIEW', 'VMF_UPDATE'] })
  await Role.create({ key: 'ORIGINAL_FIXTURE_NONE', name: 'Synthetic no VMF grant', scope: 'TENANT', isActive: true,
    isSystem: false, permissions: [] })
  for (const [id, role] of [[ids.actor, 'ORIGINAL_FIXTURE_EDITOR'], [ids.noView, 'ORIGINAL_FIXTURE_NONE'], [ids.shared, 'ORIGINAL_FIXTURE_EDITOR']]) {
    const user = { _id: id, email: `${id}@fixture.invalid`, name: 'Self-authored fixture actor', isActive: true,
      identityPlus: { trustStatus: 'TRUSTED' }, memberships: [], vmfGrants: [], tenantMemberships: [
        { customerId: ids.customer, tenantId: ids.tenant, roles: [role] },
        { customerId: ids.customer, tenantId: ids.otherTenant, roles: [String(id) === String(ids.shared) ? 'ORIGINAL_FIXTURE_EDITOR' : 'ORIGINAL_FIXTURE_NONE'] },
        { customerId: ids.foreignCustomer, tenantId: ids.foreignTenant, roles: [String(id) === String(ids.shared) ? 'ORIGINAL_FIXTURE_EDITOR' : 'ORIGINAL_FIXTURE_NONE'] }] }
    await User.collection.insertOne(user)
    const access = (await tokenService.generateTokens(user)).accessToken
    if (String(id) === String(ids.actor)) token = access; else if (String(id) === String(ids.shared)) sharedToken = access; else noViewToken = access
  }
  await FrameworkPackage.collection.insertOne({ _id: ids.package, frameworkKey: 'ORIGINAL_FIXTURE', packageKey: 'original-fixture', version: '0.2', sections: [] })
  await Registry.collection.insertOne({ pathKey: 'framework_state.evidence_pack', status: 'ACTIVE', frameworkKeys: ['ORIGINAL_FIXTURE'],
    allowedOperations: ['READ', 'WRITE'], dataType: 'OBJECT', scope: 'FRAMEWORK_STATE' })
  app = express()
  app.use((req, _res, next) => { req.context = {}; req.requestId = 'original-content-synthetic-integration'; next() })
  app.use(router)
  app.use((_error, _req, res, _next) => res.status(503).json({ error: { code: 'SERVICE_UNAVAILABLE' } }))
}, 120000)

afterAll(async () => {
  jest.restoreAllMocks()
  const failures = []
  try {
  if (mongoose.connection.readyState === 1) {
    const artifact = { database, dbPath, uri, replicaSetName, writerPid: process.pid,
      fixturePath: fileURLToPath(fixturePath), fixtureSha256: sha(fixturePath),
      testPath: fileURLToPath(testPath), testSha256: sha(testPath), policies,
      fixtureScopes, positive, counts: { contents: await Content.countDocuments(), chunks: await Chunk.countDocuments(),
        receipts: await Receipt.countDocuments(), audits: await Audit.countDocuments() },
      allAuditIds: (await Audit.find().select('_id').lean()).map(row => String(row._id)),
      modelCollections: { contents: Content.collection.name, chunks: Chunk.collection.name, receipts: Receipt.collection.name,
        sources: Source.collection.name, audits: Audit.collection.name }, signingKeyId: process.env.AUDIT_SIGNATURE_ACTIVE_KEY_ID,
      retainedInventory: await snapshot() }
    fs.writeFileSync(path.join(process.env.VMF_ORIGINAL_EVIDENCE_DIR, 'original-proof-result.json'), JSON.stringify(artifact, null, 2))
    await mongoose.disconnect()
  }
  } catch (error) { failures.push(error) }
  // Preserve the primary failure while still attempting every owned cleanup step.
  try { if (mongoose.connection.readyState !== 0) await mongoose.disconnect() }
  catch (error) { failures.push(error) }
  if (replica) {
    const stop = { ...ownedIdentity, normalStopAttempted: true, normalStopCompleted: false }
    let protocol = null, ticket = null, stopError = null, stopEvidenceWritten = false
    try {
      if (process.env.VMF_PROOF_STOP_MODULE) {
        const modulePath = process.env.VMF_PROOF_STOP_MODULE
        if (!path.isAbsolute(modulePath)) throw new Error('STOP_MODULE_PATH_INVALID')
        protocol = await import(pathToFileURL(modulePath).href)
        ticket = await protocol.prepareWriterStop({ phaseDir: process.env.VMF_ORIGINAL_EVIDENCE_DIR,
          identity: ownedIdentity, rootPid: process.ppid })
      }
    } catch (error) { failures.push(error) }
    // A failed import, preparation or disconnect must never skip the owned stop.
    try { await replica.stop({ doCleanup: false }); stop.normalStopCompleted = true; stop.stoppedAt = new Date().toISOString() }
    catch (error) { stop.failure = { name: error.name, code: error.code ?? null }; stopError = error; failures.push(error) }
    try {
      fs.writeFileSync(path.join(process.env.VMF_ORIGINAL_EVIDENCE_DIR, 'owned-mongo-stop.json'), JSON.stringify(stop, null, 2))
      stopEvidenceWritten = true
    } catch (error) { failures.push(error) }
    if (ticket && !stopError && stopEvidenceWritten) {
      try { protocol.completeWriterStop(ticket) } catch (error) { failures.push(error) }
    }
  }
  for (const [key, value] of Object.entries(previousEnvironment)) {
    if (value === undefined) delete process.env[key]; else process.env[key] = value
  }
  if (failures.length === 1) throw failures[0]
  if (failures.length > 1) throw new AggregateError(failures, 'ORIGINAL_CONTENT_PROOF_FINALIZATION_FAILED')
}, 120000)

test('four exact originals persist through real JWT, native rollover and audited byte readback without evidence acceptance', async () => {
  await seed('golden')
  for (const item of fixture.inputs) {
    const before = await Audit.countDocuments(), { result } = await attach('golden', item)
    expect(await Audit.countDocuments()).toBe(before + 2)
    const response = await read('golden', item, result.originalContentRef.originalId)
    expect(response.status).toBe(200); expect(response.body).toEqual(bytesFor(item))
    expect(response.headers['x-evidence-original-audit']).toBeTruthy()
    expect(await Audit.countDocuments()).toBe(before + 3)
    expect(await Chunk.countDocuments({ originalId: result.originalContentRef.originalId })).toBe(Math.ceil(bytesFor(item).length / ORIGINAL_CHUNK_BYTES))
    if (item.key === 'upload') expect(bytesFor(item).length).toBeGreaterThan(ORIGINAL_CHUNK_BYTES)
    positive.push({ fixtureInputKey: item.key, sourceId: sourceId(item), runtimeId: String(oid('golden')),
      reference: result.originalContentRef, receiptId: result.receiptId, byteHash: originalByteHash(bytesFor(item)), byteLength: bytesFor(item).length })
  }
  const root = await rootFor('golden'), session = await mongoose.startSession()
  try {
    const population = await compileReviewPopulation({ ...root, id: String(root._id) }, session, Date.now() + 12000)
    expect(population.manifest.sources).toHaveLength(4)
    for (const item of positive) expect(population.manifest.sources.find(row => row.id === item.sourceId).originalContentRef).toEqual(item.reference)
  } finally { await session.endSession() }
  expect(await Evidence.countDocuments({ runtimeInstanceId: root._id })).toBe(0)
  for (const audit of await Audit.find({})) expect(audit.verifySignature()).toBe(true)
}, 60000)

test('same-key replay is read-only and new-key identical bytes reuse first identity/time/policy without another rollover', async () => {
  await seed('reuse'); const item = fixture.inputs[0], { payload, result } = await attach('reuse', item)
  let before = await snapshot()
  const replay = await capture('reuse', item, payload)
  expect(replay.status).toBe(200); expect(replay.body.data).toMatchObject({ receiptId: result.receiptId, replay: true })
  expect(await snapshot()).toEqual(before)
  const root = await rootFor('reuse'), auditCount = await Audit.countDocuments()
  const reused = await attach('reuse', item)
  expect(reused.result.originalContentRef).toEqual(result.originalContentRef)
  expect(reused.result.disposition).toBe('REUSED_ORIGINAL')
  expect((await rootFor('reuse')).stateVersion).toBe(root.stateVersion)
  expect(await Content.countDocuments({ runtimeInstanceId: root._id })).toBe(1)
  expect(await Audit.countDocuments()).toBe(auditCount + 1)
  const changed = { ...payload, expectedUpdatedAt: new Date(0).toISOString() }
  before = await protectedSnapshot(); const audits = await Audit.countDocuments()
  expect((await capture('reuse', item, changed)).body.error.code).toBe('EVIDENCE_ORIGINAL_REQUEST_CONFLICT')
  await expectDenialOnly(before, audits)
}, 60000)

test.each(rollbackStages)('actual %s insertion failure rolls back all root/native/original/chunk/receipt writes', async stage => {
  const label = `rollback-${stage}`
  await seed(label); const item = fixture.inputs[0], payload = await payloadFor(label, item)
  const before = await protectedSnapshot(), audits = await Audit.countDocuments()
  let inserted = false, spy
  if (stage.endsWith('audit')) {
    const createLog = Audit.createLog.bind(Audit)
    const action = stage === 'root-audit' ? 'RUNTIME_STATE_MUTATED' : 'EVIDENCE_ORIGINAL_CAPTURED'
    // Both logFromRequest (root) and log (capture) use this actual model owner.
    spy = jest.spyOn(Audit, 'createLog').mockImplementation(async (entry, options) => {
      const saved = await createLog(entry, options)
      if (entry.action === action) {
        inserted = Boolean(saved?._id && saved.verifySignature())
        throw new Error('Synthetic nontransient failure after actual required audit insert')
      }
      return saved
    })
  } else {
    const model = stage === 'chunk' ? Chunk : Receipt, create = model.create.bind(model)
    spy = jest.spyOn(model, 'create').mockImplementation(async (...args) => {
      const saved = await create(...args); inserted = saved.length === 1
      throw new Error('Synthetic nontransient failure after actual private row insert')
    })
  }
  let response
  try { response = await capture(label, item, payload) } finally { spy.mockRestore() }
  expect(inserted).toBe(true); expect(response.status).toBe(stage === 'root-audit' ? 500 : 503)
  await expectDenialOnly(before, audits)
}, 60000)

test('required read audit failure returns no bytes and rolls back the private read fence', async () => {
  await seed('read-audit'); const item = fixture.inputs[0], { result } = await attach('read-audit', item)
  const before = await protectedSnapshot(), audits = await Audit.countDocuments(), log = auditService.log.bind(auditService)
  const spy = jest.spyOn(auditService, 'log').mockImplementation(async (entry, options) => {
    const saved = await log(entry, options)
    if (entry.action === 'EVIDENCE_ORIGINAL_READ') throw new Error('Synthetic failure after signed read audit insert')
    return saved
  })
  let response
  try { response = await read('read-audit', item, result.originalContentRef.originalId) } finally { spy.mockRestore() }
  expect(response.status).toBe(503); expect(response.headers['content-disposition']).toBeUndefined()
  await expectDenialOnly(before, audits)
}, 60000)

test('tampered canonical/native source, receipt meaning and private chunks fail closed on replay and read', async () => {
  await seed('tamper'); const item = fixture.inputs[0], { payload, result } = await attach('tamper', item)
  const root = await rootFor('tamper'), native = await Source.collection.findOne({ runtimeInstanceId: root._id, current: true, sourceId: sourceId(item) })
  const savedReceipt = await Receipt.collection.findOne({ receiptId: result.receiptId })
  const savedChunk = await Chunk.collection.findOne({ runtimeInstanceId: root._id })
  const modes = [
    { code: 'EVIDENCE_ORIGINAL_SOURCE_BINDING_INVALID', captureCode: 'EVIDENCE_ORIGINAL_FIXTURE_SCOPE_DENIED',
      set: () => Runtime.collection.updateOne({ _id: root._id }, { $set: { 'framework_state.evidence_pack.sourceRegistry.0.sourceRef': 'fixture://changed' } }),
      restore: () => Runtime.collection.replaceOne({ _id: root._id }, root) },
    { code: 'EVIDENCE_ORIGINAL_SOURCE_BINDING_INVALID', set: () => Source.collection.updateOne({ _id: native._id }, { $set: { sourceRef: 'fixture://changed' } }),
      restore: () => Source.collection.replaceOne({ _id: native._id }, native) },
    ...['stateVersion', 'sourceStateVersion'].flatMap(field => ['stale', 'missing'].map(mode => ({
      code: 'EVIDENCE_ORIGINAL_SOURCE_BINDING_INVALID',
      set: () => Source.collection.updateOne({ _id: native._id }, mode === 'missing' ? { $unset: { [field]: '' } }
        : { $set: { [field]: versionFor('tamper', 'initial') } }),
      restore: () => Source.collection.replaceOne({ _id: native._id }, native),
    }))),
    { code: 'EVIDENCE_ORIGINAL_RECEIPT_INVALID', set: () => Receipt.collection.updateOne({ _id: savedReceipt._id }, { $set: { disposition: 'REUSED_ORIGINAL' } }),
      restore: () => Receipt.collection.replaceOne({ _id: savedReceipt._id }, savedReceipt) },
    { code: 'EVIDENCE_ORIGINAL_CHUNKS_INVALID', set: () => Chunk.collection.updateOne({ _id: savedChunk._id }, { $set: { bytes: Buffer.from('changed') } }),
      restore: () => Chunk.collection.replaceOne({ _id: savedChunk._id }, savedChunk) },
  ]
  for (const mode of modes) {
    await mode.set()
    try {
      const before = await protectedSnapshot(), audits = await Audit.countDocuments()
      const replay = await capture('tamper', item, payload)
      expect(replay.body.error.code).toBe(mode.captureCode ?? mode.code)
      if (mode.captureCode) expect(replay.status).toBe(403)
      await expectDenialOnly(before, audits)
      const response = await read('tamper', item, result.originalContentRef.originalId)
      expect(response.body.error.code).toBe(mode.code)
      expect(response.headers['content-disposition']).toBeUndefined()
    } finally { await mode.restore() }
  }
}, 60000)

test('mounted JWT route distinguishes unauthenticated, no grant and mismatched selected tenant', async () => {
  await seed('scope'); const item = fixture.inputs[0], { result } = await attach('scope', item)
  expect((await read('scope', item, result.originalContentRef.originalId, { bearer: null })).status).toBe(401)
  expect((await read('scope', item, result.originalContentRef.originalId, { bearer: noViewToken })).status).toBe(403)
  expect((await read('scope', item, result.originalContentRef.originalId, { query: { tenantId: String(ids.otherTenant) } })).status).toBe(404)
}, 60000)

test.each(mismatchedContexts)('$surface refuses mismatched selected $context before private lookup or write', async ({ surface, context, label }) => {
  await seed(label)
  const item = fixture.inputs[0], { payload, result } = await attach(label, item)
  const query = context === 'tenant' ? { ...scopeQuery, tenantId: String(ids.otherTenant) }
    : { customerId: String(ids.foreignCustomer), tenantId: String(ids.foreignTenant) }
  const before = await protectedSnapshot(), audits = await Audit.countDocuments(), commands = []
  // The runtime owner requests 2 seconds. Inside withTransaction the installed
  // driver places the remaining 12-second CSOT transaction budget on the wire;
  // observe both layers without replacing the actual native read or its data.
  const nativeFind = jest.spyOn(Runtime.collection, 'findOne')
  let nativeCalls
  const client = mongoose.connection.getClient(), listener = event => {
    if (event.commandName === 'find' && event.command.find === Runtime.collection.name) commands.push(event.command)
  }
  client.on('commandStarted', listener)
  let response
  try {
    if (surface === 'capture') response = await capture(label, item, payload, token, query)
    else if (surface === 'recovery') response = await request(app)
      .get(`/${keyFor(label)}/discovery-sources/${sourceId(item)}/originals/requests/${payload.requestKey}`)
      .query({ ...query, purpose: 'Recover the self-authored fixture request.' }).set('Authorization', `Bearer ${token}`)
    else response = await read(label, item, result.originalContentRef.originalId, { query, content: surface === 'bytes' })
  } finally {
    try { nativeCalls = nativeFind.mock.calls.map(([filter, options]) => ({ filter,
      requestedMaxTimeMS: options?.maxTimeMS, sessionSupplied: Boolean(options?.session) })) }
    finally { nativeFind.mockRestore(); client.off('commandStarted', listener) }
  }
  expect(response.status).toBe(404); expect(response.body.error.code).toBe('NOT_FOUND')
  expect(response.body).not.toHaveProperty('data'); expect(response.headers['content-disposition']).toBeUndefined()
  expect(commands.length).toBeGreaterThan(0)
  expect(nativeCalls.length).toBeGreaterThan(0)
  const selectedFilter = expect.arrayContaining([
    { customerId: new mongoose.Types.ObjectId(query.customerId) }, { tenantId: new mongoose.Types.ObjectId(query.tenantId) },
  ])
  for (const call of nativeCalls) {
    expect(call.requestedMaxTimeMS).toBe(2000)
    expect(call.sessionSupplied).toBe(surface !== 'capture')
    expect(call.filter.$and).toEqual(selectedFilter)
  }
  for (const command of commands) {
    expect(command.filter.$and).toEqual(selectedFilter)
    if (surface === 'capture') {
      expect(command.maxTimeMS).toBe(2000)
      expect(command.autocommit).toBeUndefined(); expect(command.txnNumber).toBeUndefined()
    } else {
      expect(command.autocommit).toBe(false); expect(command.txnNumber).toBeDefined()
      expect(Number.isFinite(command.maxTimeMS)).toBe(true)
      expect(Number.isInteger(command.maxTimeMS)).toBe(true)
      expect(command.maxTimeMS).toBeGreaterThan(0); expect(command.maxTimeMS).toBeLessThanOrEqual(12000)
    }
  }
  await expectDenialOnly(before, audits)
}, 60000)

test.each(['runtime', 'content'])('mounted scoped read propagates rejected %s dependency independently as503 without byte output', async dependency => {
  const label = `dependency-${dependency}`
  await seed(label); const item = fixture.inputs[0], { result } = await attach(label, item)
  const before = await protectedSnapshot(), audits = await Audit.countDocuments()
  const model = dependency === 'runtime' ? Runtime : Content
  const spy = jest.spyOn(model.collection, 'findOne').mockRejectedValueOnce(new Error('Synthetic rejected scoped dependency'))
  let response
  try { response = await read(label, item, result.originalContentRef.originalId) } finally { spy.mockRestore() }
  expect(response.status).toBe(503); expect(response.body).not.toHaveProperty('data')
  expect(response.headers['content-disposition']).toBeUndefined()
  await expectDenialOnly(before, audits)
}, 60000)

test('a user shared across customers cannot read original bytes without the target customer VMF grant', async () => {
  await seed('scope-foreign', { customerId: ids.foreignCustomer, tenantId: ids.foreignTenant })
  const before = await protectedSnapshot(), audits = await Audit.countDocuments()
  // The actor genuinely belongs to both customers, with no grant in this one.
  // Authorization must fail before looking up this deliberately absent original.
  const response = await read('scope-foreign', fixture.inputs[0], `original_${'a'.repeat(64)}`, {
    query: { customerId: String(ids.foreignCustomer), tenantId: String(ids.foreignTenant) } })
  expect(response.status).toBe(403); expect(response.body.error.code).toBe('FORBIDDEN')
  expect(response.headers['content-disposition']).toBeUndefined()
  await expectDenialOnly(before, audits)
}, 60000)

test('trusted denied-retention profile and disabled fixture cannot attach originals or change candidate sources', async () => {
  await seed('policy'); const item = fixture.inputs[0], payload = await payloadFor('policy', item)
  for (const mode of ['rights', 'disabled', 'policy']) {
    activate('policy', mode === 'rights' ? { retain: false } : {})
    if (mode === 'disabled') process.env.FS006_ORIGINAL_FIXTURE_ENABLED = 'false'
    if (mode === 'policy') process.env.FS006_ORIGINAL_FIXTURE_POLICY = '{}'
    const before = await protectedSnapshot(), audits = await Audit.countDocuments()
    expect((await capture('policy', item, payload)).status).toBe(mode === 'policy' ? 503 : 403)
    await expectDenialOnly(before, audits)
  }
}, 60000)

test('new-key observation cannot write a locked runtime while exact historical replay stays read-only', async () => {
  await seed('decided'); const item = fixture.inputs[0], { payload } = await attach('decided', item)
  await Runtime.collection.updateOne({ _id: oid('decided') }, { $set: { status: 'LOCKED', lockedAt: new Date(), lockedBy: ids.actor } })
  const exactBefore = await snapshot()
  expect((await capture('decided', item, payload)).status).toBe(200)
  expect(await snapshot()).toEqual(exactBefore)
  const before = await protectedSnapshot(), audits = await Audit.countDocuments()
  expect((await capture('decided', item, await payloadFor('decided', item))).status).toBe(409)
  await expectDenialOnly(before, audits)
}, 60000)

test('concurrent identical commands commit one original, one request and one native source rollover', async () => {
  await seed('concurrent'); const item = fixture.inputs[0], payload = await payloadFor('concurrent', item)
  const before = await Audit.countDocuments()
  const responses = await Promise.all([capture('concurrent', item, payload), capture('concurrent', item, payload)])
  expect(responses.map(response => response.status)).toEqual([200, 200])
  expect(responses[0].body.data.receiptId).toBe(responses[1].body.data.receiptId)
  expect(await Content.countDocuments({ runtimeInstanceId: oid('concurrent') })).toBe(1)
  expect(await Receipt.countDocuments({ runtimeInstanceId: oid('concurrent') })).toBe(1)
  expect(await Audit.countDocuments()).toBe(before + 2)
  expect(await Source.countDocuments({ runtimeInstanceId: oid('concurrent'), current: true })).toBe(4)
}, 60000)

test('email attachment binds actual same-scope parent metadata without requiring parent bytes to remain available', async () => {
  await seed('parent'); const email = fixture.inputs[2], attachment = fixture.inputs[3]
  const { result } = await attach('parent', email)
  const record = await Content.collection.findOne({ originalId: result.originalContentRef.originalId })
  await Content.collection.updateOne({ _id: record._id }, { $set: { controlVersion: 1 } })
  try {
    const child = await attach('parent', attachment)
    expect(child.result.originalContentRef.parent.originalId).toBe(result.originalContentRef.originalId)
  } finally { await Content.collection.replaceOne({ _id: record._id }, record) }
}, 60000)

test('expired original is denied with no returned bytes or private read-fence mutation', async () => {
  await seed('expired'); const item = fixture.inputs[0], { result } = await attach('expired', item)
  const record = await Content.findOne({ originalId: result.originalContentRef.originalId }).lean()
  const before = await protectedSnapshot(), audits = await Audit.countDocuments()
  const clock = jest.spyOn(Date, 'now').mockReturnValue(new Date(record.retentionDeadline).getTime())
  try {
    // A fresh real JWT at the controlled clock distinguishes retention expiry
    // from an unrelated old access-token expiry. Stored identity/scopes are real.
    const user = await User.findById(ids.actor).lean(), access = (await tokenService.generateTokens(user)).accessToken
    const response = await read('expired', item, result.originalContentRef.originalId, { bearer: access })
    expect(response.status).toBe(403); expect(response.body.error.code).toBe('EVIDENCE_ORIGINAL_EXPIRED')
    expect(response.headers['content-disposition']).toBeUndefined()
  } finally { clock.mockRestore() }
  await expectDenialOnly(before, audits)
}, 60000)

test('a new request cannot silently bind changed bytes to the same established source version', async () => {
  await seed('changed'); const item = fixture.inputs[0]; await attach('changed', item)
  const changedBytes = Buffer.from('Different self-authored input requires an established new Source version.')
  const policy = activate('changed')
  policy.profiles.push({ ...policy.profiles[0], byteHash: originalByteHash(changedBytes) })
  process.env.FS006_ORIGINAL_FIXTURE_POLICY = JSON.stringify(policy)
  const payload = await payloadFor('changed', item, { input: { kind: item.kind, contentBase64: changedBytes.toString('base64') } })
  const before = await protectedSnapshot(), audits = await Audit.countDocuments(), response = await capture('changed', item, payload)
  expect(response.status).toBe(409); expect(response.body.error.code).toBe('EVIDENCE_ORIGINAL_SOURCE_VERSION_REQUIRED')
  await expectDenialOnly(before, audits)
}, 60000)

test('existing source review decisions refuse attachment without clearing recorded meaning', async () => {
  await seed('reviewed'); const item = fixture.inputs[0]
  const original = await rootFor('reviewed'), native = await Source.collection.findOne({ runtimeInstanceId: original._id, sourceId: sourceId(item), current: true })
  await Runtime.collection.updateOne({ _id: original._id }, { $set: { 'framework_state.evidence_pack.sourceRegistry.0.reviewStatus': 'ACCEPTED' } })
  await Source.collection.updateOne({ _id: native._id }, { $set: { reviewStatus: 'ACCEPTED' } })
  try {
    const before = await protectedSnapshot(), audits = await Audit.countDocuments()
    const response = await capture('reviewed', item, await payloadFor('reviewed', item))
    expect(response.status).toBe(409); expect(response.body.error.code).toBe('EVIDENCE_ORIGINAL_UNQUALIFIED_SOURCE_REQUIRED')
    await expectDenialOnly(before, audits)
  } finally {
    await Runtime.collection.replaceOne({ _id: original._id }, original)
    await Source.collection.replaceOne({ _id: native._id }, native)
  }
}, 60000)

// Exercise the actual mounted discovery-input owner. Fetch and DNS are supplied
// self-authored responses; permissions, acquisition/native persistence and audits are real.

test('research coverage source checkpoint persists four distinct originals with qualified category metadata', async () => {
  const label = 'research-coverage', initial = await seed(label, undefined, [])
  const beforeCanary = await seed('research-coverage-protected')
  const canaryHash = originalByteHash(mongoose.mongo.BSON.serialize(beforeCanary))
  const inputs = { companyName: 'Self-authored source checkpoint', marketRegion: 'Synthetic region',
    targetOffer: 'Synthetic monitoring', companyWebsite: coverageSources[0].url,
    websiteSources: coverageSources.map(row => row.url) }
  const payload = { requestKey: randomUUID(), expectedUpdatedAt: initial.updatedAt.toISOString(),
    acquisitionProfile: 'STANDARD', inputs }
  const context = await lookupAcquisitionRequest({ runtimeInstance: initial, actorUserId: String(ids.actor),
    actionKey: 'SAVE_DISCOVERY_INPUTS', payload })
  await startAcquisitionRun(context, inputs)
  const originalFetch = globalThis.fetch, originalDns = globalThis.__STORYLINEOS_DISCOVERY_DNS_LOOKUP__
  const fixtureByUrl = new Map(coverageSources.map(row => [row.url, row]))
  const fetch = jest.fn(async url => {
    const row = fixtureByUrl.get(String(url))
    if (!row) throw new Error('UNEXPECTED_FIXTURE_DESTINATION')
    return new Response(Buffer.from(row.html, 'utf8'), { headers: { 'content-type': 'text/html' } })
  })
  globalThis.fetch = fetch
  globalThis.__STORYLINEOS_DISCOVERY_DNS_LOOKUP__ = jest.fn(async host => {
    if (!coverageSources.some(row => new URL(row.url).hostname === host)) throw new Error('UNEXPECTED_FIXTURE_HOST')
    return [{ address: '93.184.216.34', family: 4 }]
  })
  try {
    const traversal = await acquirePublicResearchFixturePages({ mode: 'PROVIDER_FREE_FIXTURE',
      startingUrl: coverageSources[0].url, approvedUrls: coverageSources.slice(0, 2).map(row => row.url),
      acquisitionProfile: 'STANDARD', researchSource: researchSourceFor(coverageSources[0]),
      acquisitionIdentity: { runId: context.runId, attemptId: context.executionAttemptId, inputIndex: 0 },
      limits: { maxPages: 2, maxDepth: 1, maxLinks: 20, maxPageBytes: 320000,
        maxTotalBytes: 640000, maxRequestMs: 6000, maxElapsedMs: 18000 } })
    expect(traversal.outcome).toBe('COMPLETE')
    expect(traversal.pages.map(row => ({ url: row.url, depth: row.depth }))).toEqual([
      { url: coverageSources[0].url, depth: 0 }, { url: coverageSources[1].url, depth: 1 }])
    expect(traversal.links).toEqual([{ fromUrl: coverageSources[0].url, url: coverageSources[1].url,
      depth: 1, outcome: 'SUCCEEDED' }])
    const materials = [...traversal.materials]
    for (const [index, row] of coverageSources.slice(2).entries()) {
      const inputIndex = index + 2
      materials.push(await acquireWebsiteDiscoveryEvidence({ websiteUrl: row.url, acquiredAt: new Date().toISOString(),
        acquisitionProfile: 'STANDARD', recordSourceCapture: true, retainOriginalBytes: true,
        acquisitionIdentity: { runId: context.runId, attemptId: context.executionAttemptId, inputIndex },
        researchSource: researchSourceFor(row) }))
    }
    expect(fetch).toHaveBeenCalledTimes(4)
    const sources = materials.map(row => row.source)
    const evidenceObjects = normalizeDiscoveryEvidenceObjects({ sources, evidenceObjects: materials.flatMap(row => row.evidenceObjects) })
    const sourceRegistry = buildDiscoverySourceRegistry({ sources,
      sourceRegistry: materials.map(row => row.sourceRegistryEntry), evidenceObjects })
    const pack = { inputComplete: true, acquisitionProfile: 'STANDARD', sourceRegistry, evidenceObjects,
      lineage: { sources }, acquisition: { websiteAcquisition: { latestAttempt: { items: materials.map((row, inputIndex) => ({
        inputIndex, status: 'SUCCEEDED', sourceId: row.source.sourceId, evidenceObjectCount: row.evidenceObjects.length,
      })) } }, documentAcquisition: { latestAttempt: { items: [] } } } }
    bindAcquisitionSourceProcessing(context, pack)
    context.extractionSettled = true
    const next = versionFor(label, 'captured'), framework = { ...initial.framework_state,
      evidence_pack: pack, intelligence_graph: { graphVersion: next, nodes: [], edges: [] } }
    const save = async () => withAcquisitionTransaction(async session => {
      await stageRuntimeStateSourceRollover({ runtimeInstance: initial, expectedStateVersion: initial.stateVersion,
        nextStateVersion: next, nextFrameworkState: framework, mutationTimestamp: new Date().toISOString(), session })
      const changed = await Runtime.collection.updateOne({ _id: initial._id, stateVersion: initial.stateVersion },
        { $set: { framework_state: framework, stateVersion: next, updatedAt: new Date() } }, { session })
      expect(changed.modifiedCount).toBe(1)
      const audit = await auditService.log({ actorUserId: String(ids.actor), action: 'RUNTIME_STATE_MUTATED',
        resourceType: 'RuntimeInstance', resourceId: initial._id,
        scope: { ...scopeQuery, runtimeInstanceId: String(initial._id) },
        diff: { stateVersion: next, acquisitionRunId: context.runId } }, { session, throwOnError: true })
      await recordAcquisitionTerminal({ context, pack, outputStateVersion: next, saveAudit: audit, session })
    }, context)
    // Real rollback after native inserts and root CAS, not a callback-only session mock.
    const beforeSave = await snapshot(), originalLog = auditService.log.bind(auditService)
    const failure = jest.spyOn(auditService, 'log').mockImplementation(async (event, options) => {
      if (event.action === 'RUNTIME_STATE_MUTATED') throw new Error('SYNTHETIC_REQUIRED_AUDIT_FAILURE')
      return originalLog(event, options)
    })
    try { await expect(save()).rejects.toThrow() } finally { failure.mockRestore() }
    expect(await snapshot()).toEqual(beforeSave)
    await save()
    const run = await readCommittedAcquisition(context)
    expect(run.canonicalSaved).toBe(true)
    expect(run.outcomes.filter(row => row.kind === 'WEBSITE' && row.status === 'SUCCEEDED')).toHaveLength(4)
    const captured = await rootFor(label)
    const policy = { ...fixture.policy, profiles: materials.map((material, index) => ({
      actorUserId: String(ids.actor), binding: { customerId: String(ids.customer), tenantId: String(ids.tenant),
        runtimeInstanceId: String(initial._id), runtimeInstanceKey: initial.runtimeInstanceKey, revisionNumber: 1,
        sourceId: material.source.sourceId, sourceContentHash: material.source.contentHash,
        sourceLocator: coverageSources[index].url }, inputKind: 'PUBLIC_URL',
      byteHash: originalByteHash(Buffer.from(coverageSources[index].html)), retain: true, read: true,
      rightsEvidence: 'SELF_AUTHORED_SYNTHETIC_QA_FIXTURE',
    })) }
    policies.push(policy); process.env.FS006_ORIGINAL_FIXTURE_ENABLED = 'true'
    process.env.FS006_ORIGINAL_FIXTURE_POLICY = JSON.stringify(policy)
    for (const [index, material] of materials.entries()) {
      const root = await rootFor(label), source = root.framework_state.evidence_pack.sourceRegistry.find(row => row.sourceId === material.source.sourceId)
      const originalPayload = { requestKey: randomUUID(), expectedStateVersion: root.stateVersion,
        expectedUpdatedAt: root.updatedAt.toISOString(),
        input: { kind: 'PUBLIC_URL', contentBase64: Buffer.from(coverageSources[index].html).toString('base64') } }
      const sendOriginal = () => request(app).post('/' + root.runtimeInstanceKey + '/discovery-sources/' + source.sourceId + '/originals')
        .query(scopeQuery).set('Authorization', 'Bearer ' + token).send(originalPayload)
      const responses = index === 0 ? await Promise.all([sendOriginal(), sendOriginal()]) : [await sendOriginal()]
      const response = responses[0]
      expect(responses.map(row => row.status)).toEqual(responses.map(() => 200))
      expect(new Set(responses.map(row => row.body.data.receiptId)).size).toBe(1)
      expect(await Content.countDocuments({ runtimeInstanceId: root._id, sourceId: source.sourceId })).toBe(1)
      expect({ status: response.status, error: response.body.error }).toEqual({ status: 200, error: undefined })
      const receipt = response.body.data, bytes = Buffer.from(coverageSources[index].html)
      const opened = await request(app).get('/' + root.runtimeInstanceKey + '/discovery-sources/' + source.sourceId
        + '/originals/' + receipt.originalContentRef.originalId + '/content')
        .query({ ...scopeQuery, purpose: 'Verify self-authored coverage original.' }).set('Authorization', 'Bearer ' + token)
      expect(opened.status).toBe(200); expect(opened.body).toEqual(bytes)
      positive.push({ fixtureInputKey: 'research-coverage-' + index, runtimeId: String(root._id), sourceId: source.sourceId,
        reference: receipt.originalContentRef, receiptId: receipt.receiptId, byteHash: originalByteHash(bytes),
        byteLength: bytes.length, originalBytesBase64: bytes.toString('base64'), runId: run.runId,
        researchCategory: coverageSources[index].category })
    }
    const final = await rootFor(label)
    const read = await request(app).get('/' + initial.runtimeInstanceKey + '/state/sources')
      .query(scopeQuery).set('Authorization', 'Bearer ' + token)
    expect({ status: read.status, error: read.body.error }).toEqual({ status: 200, error: undefined })
    const publicSources = read.body.data.sourceRegistry
    expect(publicSources).toHaveLength(4)
    for (const source of publicSources) {
      const stored = final.framework_state.evidence_pack.sourceRegistry.find(row => row.sourceId === source.sourceId)
      expect(source.publicResearchProvenance).toEqual(stored.publicResearchProvenance)
      expect(source.publicResearchProvenance.publishedAt).toBeNull()
      expect(source.publicResearchProvenance.currentness).toBe('SYNTHETIC_FIXTURE_NOT_LIVE_CURRENTNESS')
    }
    expect(final.framework_state.evidence_pack.evidenceObjects.every(row => row.reviewStatus === 'PENDING'
      && !row.neutralQualification && !row.draftQualification && !row.acceptedBy)).toBe(true)
    const beforeReplay = await snapshot()
    const replay = await lookupAcquisitionRequest({ runtimeInstance: final, actorUserId: String(ids.actor),
      actionKey: 'SAVE_DISCOVERY_INPUTS', payload })
    expect(replay.replay.replay).toBe(true)
    expect(await snapshot()).toEqual(beforeReplay); expect(fetch).toHaveBeenCalledTimes(4)
    expect(originalByteHash(mongoose.mongo.BSON.serialize(await rootFor('research-coverage-protected')))).toBe(canaryHash)
    expect(captured.framework_state.evidence_pack.sourceRegistry).toHaveLength(4)
    for (const audit of await Audit.find({ 'scope.runtimeInstanceId': initial._id })) expect(audit.verifySignature()).toBe(true)
    const witness = { database, uri, runtimeId: String(initial._id), runId: run.runId, scopeQuery,
      sources: publicSources, originals: positive.filter(row => row.runId === run.runId), nodeEgress: 0,
      fixtureFetchCount: fetch.mock.calls.length, expectedEvidenceCount: final.framework_state.evidence_pack.evidenceObjects.length,
      traversal: { outcome: traversal.outcome, pages: traversal.pages, links: traversal.links,
        bytesRead: traversal.bytesRead, ledgerPersistence: 'IN_MEMORY_WITNESS_ONLY' } }
    fs.writeFileSync(path.join(process.env.VMF_ORIGINAL_EVIDENCE_DIR, 'research-coverage-witness.json'), JSON.stringify(witness, null, 2))
    if (process.env.VMF_COVERAGE_READER) {
      const child = spawnSync(process.execPath, [process.env.VMF_COVERAGE_READER], { encoding: 'utf8', timeout: 30000,
        env: { ...process.env, VMF_COVERAGE_WITNESS: path.join(process.env.VMF_ORIGINAL_EVIDENCE_DIR, 'research-coverage-witness.json') } })
      fs.writeFileSync(path.join(process.env.VMF_ORIGINAL_EVIDENCE_DIR, 'coverage-cold-reader.txt'), child.stdout + child.stderr)
      expect({ status: child.status, signal: child.signal, error: child.error?.code }).toEqual({ status: 0, signal: null, error: undefined })
    }
  } finally { globalThis.fetch = originalFetch; globalThis.__STORYLINEOS_DISCOVERY_DNS_LOOKUP__ = originalDns }
}, 120000)


const adapterUrl = 'https://original-adapter.example/'
const adapterBytes = Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(
  '<html><p>The synthetic café company provides workflow monitoring services to customers in the United Kingdom.</p></html>')])
const adapterSetup = async label => {
  const initial = await seed(label, undefined, [])
  expect(initial.framework_state.evidence_pack.sourceRegistry).toEqual([])
  expect(initial.framework_state.evidence_pack.lineage.sources).toEqual([])
  expect(initial.framework_state.evidence_pack.evidenceObjects).toEqual([])
  const initialScope = { customerId: ids.customer, tenantId: ids.tenant, runtimeInstanceId: initial._id,
    runtimeInstanceKey: initial.runtimeInstanceKey, current: true }
  expect(await Source.countDocuments(initialScope)).toBe(0)
  expect(await Evidence.countDocuments(initialScope)).toBe(0)
  const originalFetch = globalThis.fetch, originalDns = globalThis.__STORYLINEOS_DISCOVERY_DNS_LOOKUP__
  const fetch = jest.fn(async () => new Response(adapterBytes, { headers: { 'content-type': 'text/html' } }))
  globalThis.fetch = fetch
  globalThis.__STORYLINEOS_DISCOVERY_DNS_LOOKUP__ = jest.fn(async () => [{ address: '93.184.216.34', family: 4 }])
  const restore = () => { globalThis.fetch = originalFetch; globalThis.__STORYLINEOS_DISCOVERY_DNS_LOOKUP__ = originalDns }
  try {
    const material = await acquireWebsiteDiscoveryEvidence({ websiteUrl: adapterUrl, acquiredAt: new Date().toISOString(),
      acquisitionProfile: 'STANDARD', recordSourceCapture: true })
    fetch.mockClear()
    const root = await rootFor(label), sid = material.sourceRegistryEntry.sourceId
    const policy = { ...fixture.policy, profiles: [{ actorUserId: String(ids.actor),
      binding: { customerId: String(ids.customer), tenantId: String(ids.tenant), runtimeInstanceId: String(root._id),
        runtimeInstanceKey: root.runtimeInstanceKey, revisionNumber: 1, sourceId: sid,
        sourceContentHash: material.sourceRegistryEntry.contentHash, sourceLocator: adapterUrl },
      inputKind: 'PUBLIC_URL', byteHash: originalByteHash(adapterBytes), retain: true, read: true,
      rightsEvidence: 'SELF_AUTHORED_SYNTHETIC_QA_FIXTURE' }] }
    policies.push(policy); process.env.FS006_ORIGINAL_FIXTURE_POLICY = JSON.stringify(policy)
    const payload = { requestKey: randomUUID(), expectedUpdatedAt: root.updatedAt.toISOString(), acquisitionProfile: 'STANDARD',
      inputs: { companyName: 'Synthetic adapter company', companyWebsite: adapterUrl, marketRegion: 'United Kingdom',
        targetOffer: 'Synthetic workflow monitoring', websiteSources: [adapterUrl] } }
    const save = value => request(app).patch('/' + root.runtimeInstanceKey + '/discovery-inputs')
      .query(scopeQuery).set('Authorization', 'Bearer ' + token).send(value)
    return { root, sid, payload, save, fetch, restore, policy }
  } catch (error) { restore(); throw error }
}

test('URL adapter normal discovery save retains exact bytes and reopens without acceptance', async () => {
  const ctx = await adapterSetup('url-adapter')
  try {
    const response = await ctx.save(ctx.payload)
    expect({ status: response.status, error: response.body.error }).toEqual({ status: 200, error: undefined })
    const data = response.body.data, root = await rootFor('url-adapter')
    expect(data.originalRetention.status).toBe('COMPLETE_DEV_TEST_FIXTURE')
    expect(data.originalRetention.receipts).toHaveLength(1)
    expect(ctx.fetch).toHaveBeenCalledTimes(1)
    const receipt = data.originalRetention.receipts[0]
    expect(receipt.originalContentRef.byteHash).toBe(originalByteHash(adapterBytes))
    expect(receipt.originalContentRef.binding.sourceContentHash).not.toBe(receipt.originalContentRef.byteHash)
    expect(data.originalRetention.currentStateVersion).toBe(root.stateVersion)
    expect(data.acquisitionRun.outputStateVersion).toBe(data.originalRetention.acquisitionOutputStateVersion)
    expect(data.acquisitionRun.outputStateVersion).not.toBe(root.stateVersion)
    const item = { key: 'url-adapter' }
    const reopened = await request(app).get('/' + root.runtimeInstanceKey + '/discovery-sources/' + ctx.sid
      + '/originals/' + receipt.originalContentRef.originalId + '/content').query({ ...scopeQuery, purpose: 'Verify synthetic URL adapter bytes.' })
      .set('Authorization', 'Bearer ' + token)
    expect(reopened.status).toBe(200); expect(reopened.body).toEqual(adapterBytes)
    const objects = root.framework_state.evidence_pack.evidenceObjects.filter(row => row.sourceId === ctx.sid)
    expect(objects.length).toBeGreaterThan(0)
    expect(objects.every(row => row.reviewStatus === 'PENDING' && !row.neutralQualification && !row.draftQualification)).toBe(true)
    const native = await Source.findOne({ runtimeInstanceId: root._id, current: true, sourceId: ctx.sid }).lean()
    expect(native.originalContentRef).toEqual(receipt.originalContentRef)
    const before = await snapshot()
    const replay = await ctx.save(ctx.payload)
    expect(replay.status).toBe(200); expect(replay.body.data.acquisitionRun.replay).toBe(true)
    expect(ctx.fetch).toHaveBeenCalledTimes(1); expect(await snapshot()).toEqual(before)
    for (const audit of await Audit.find({ 'scope.runtimeInstanceId': root._id })) expect(audit.verifySignature()).toBe(true)
    positive.push({ fixtureInputKey: item.key, runtimeId: String(root._id), sourceId: ctx.sid,
      reference: receipt.originalContentRef, receiptId: receipt.receiptId, byteHash: originalByteHash(adapterBytes),
      byteLength: adapterBytes.length, originalBytesBase64: adapterBytes.toString('base64'), runId: data.acquisitionRun.runId })
  } finally { ctx.restore() }
}, 60000)

test('URL adapter retention failure preserves committed candidates, rolls back originals and never retries on replay', async () => {
  const ctx = await adapterSetup('url-adapter-failure')
  const spy = jest.spyOn(Chunk, 'create').mockRejectedValueOnce(new Error('Synthetic original chunk failure'))
  try {
    const response = await ctx.save(ctx.payload)
    expect(response.status).toBe(503)
    expect(response.body.error.code).toBe('EVIDENCE_ORIGINAL_ADAPTER_UNCONFIRMED')
    expect(response.body.error.details.sourceMutationCommitted).toBe(true)
    expect(response.body.error.details.completedOriginalReceipts).toEqual([])
    expect(response.body.error.details.unconfirmedSourceIds).toEqual([ctx.sid])
    const root = await rootFor('url-adapter-failure'), filter = { runtimeInstanceId: root._id }
    expect(root.framework_state.evidence_pack.sourceRegistry.find(row => row.sourceId === ctx.sid).originalContentRef).toBeUndefined()
    expect(await Content.countDocuments(filter)).toBe(0); expect(await Chunk.countDocuments(filter)).toBe(0)
    expect(await Receipt.countDocuments(filter)).toBe(0)
    expect((await AcquisitionRun.findOne(filter).lean()).status).toBe('SUCCEEDED')
    expect(await Evidence.countDocuments({ ...filter, sourceId: ctx.sid, current: true })).toBeGreaterThan(0)
    spy.mockRestore()
    const before = await snapshot(), replay = await ctx.save(ctx.payload)
    expect(replay.status).toBe(200); expect(replay.body.data.acquisitionRun.replay).toBe(true)
    expect(ctx.fetch).toHaveBeenCalledTimes(1); expect(await snapshot()).toEqual(before)
  } finally { spy.mockRestore(); ctx.restore() }
}, 60000)

test('URL adapter missing policy fails closed after source commit with explicit original unavailability', async () => {
  const ctx = await adapterSetup('url-adapter-policy')
  try {
    delete process.env.FS006_ORIGINAL_FIXTURE_POLICY
    const response = await ctx.save(ctx.payload)
    expect(response.status).toBe(503)
    expect(response.body.error.details.sourceMutationCommitted).toBe(true)
    expect(response.body.error.details.originalFailureCode).toBe('EVIDENCE_ORIGINAL_POLICY_UNAVAILABLE')
    expect(await Content.countDocuments({ runtimeInstanceId: ctx.root._id })).toBe(0)
    expect((await AcquisitionRun.findOne({ runtimeInstanceId: ctx.root._id }).lean()).status).toBe('SUCCEEDED')
  } finally { process.env.FS006_ORIGINAL_FIXTURE_POLICY = JSON.stringify(ctx.policy); ctx.restore() }
}, 60000)

test('URL adapter missing acquisition identity refuses before writes or network', async () => {
  const ctx = await adapterSetup('url-adapter-identity')
  try {
    const { requestKey, ...payload } = ctx.payload, before = await snapshot()
    const response = await ctx.save(payload)
    expect(response.status).toBe(422)
    expect(response.body.error.code).toBe('EVIDENCE_ORIGINAL_ACQUISITION_IDENTITY_REQUIRED')
    expect(ctx.fetch).not.toHaveBeenCalled(); expect(await snapshot()).toEqual(before)
  } finally { ctx.restore() }
})


test('URL adapter refuses wrong selected tenant/customer for a shared authorised user before any writes or fetch', async () => {
  const ctx = await adapterSetup('url-scope')
  try {
    await seed('url-scope-other-tenant', { customerId: ids.customer, tenantId: ids.otherTenant })
    await seed('url-scope-other-customer', { customerId: ids.foreignCustomer, tenantId: ids.foreignTenant })
    process.env.FS006_ORIGINAL_FIXTURE_POLICY = JSON.stringify(ctx.policy)
    const selections = [
      { customerId: String(ids.customer), tenantId: String(ids.otherTenant), label: 'url-scope-other-tenant' },
      { customerId: String(ids.foreignCustomer), tenantId: String(ids.foreignTenant), label: 'url-scope-other-customer' },
    ]
    // Prove this user has real view access in all contexts, not merely grants declared in a fixture.
    for (const selected of [{ ...scopeQuery, label: 'url-scope' }, ...selections]) {
      const detail = await request(app).get('/' + keyFor(selected.label)).query({ customerId: selected.customerId, tenantId: selected.tenantId })
        .set('Authorization', 'Bearer ' + sharedToken)
      expect(detail.status).toBe(200)
    }
    for (const selected of selections) {
      const before = await snapshot()
      const response = await request(app).patch('/' + ctx.root.runtimeInstanceKey + '/discovery-inputs')
        .query({ customerId: selected.customerId, tenantId: selected.tenantId })
        .set('Authorization', 'Bearer ' + sharedToken).send(ctx.payload)
      expect(response.status).toBe(404); expect(response.body.error.code).toBe('NOT_FOUND')
      expect(ctx.fetch).not.toHaveBeenCalled(); expect(await snapshot()).toEqual(before)
    }
  } finally { ctx.restore() }
}, 60000)

test('URL adapter propagates the rejected bounded runtime dependency without an empty success or acquisition', async () => {
  const ctx = await adapterSetup('url-scope-dependency')
  let spy
  try {
    const before = await snapshot()
    spy = jest.spyOn(Runtime.collection, 'findOne').mockRejectedValueOnce(new Error('Synthetic bounded runtime read rejection'))
    const response = await ctx.save(ctx.payload)
    spy.mockRestore()
    expect(response.status).toBe(503); expect(response.body.data).toBeUndefined()
    expect(ctx.fetch).not.toHaveBeenCalled(); expect(await snapshot()).toEqual(before)
  } finally { spy?.mockRestore(); ctx.restore() }
}, 60000)


// Self-authored synthetic file fixtures. The DOCX is an explicit container,
// not a reconstructed original customer file or an authenticated email.
const uploadAdapterText = Buffer.concat([Buffer.from([239,187,191]), Buffer.from(
  'The synthetic café company supplies workflow monitoring services in Ireland.\r\n  Recorded assertion only.\r\n')])
const uploadAdapterDocx = Buffer.from('UEsDBAoAAAAIAAAAISh/QE+snQAAANkAAAARAAAAd29yZC9kb2N1bWVudC54bWxFjzEOwjAMRa9icQCCGBii0p2dC4TUpRGJHdkpobcnKQPLs74sva8/VDuxXxNSgU+KpLZeD0sp2RqjfsHk9MgZqf1mluRKi/I0lWXKwh5VAz1TNOfT6WKSC3QYh2ofPG395g7pKON9QdCNyoIlePCcsqMNdM05BlRoxtccuUJiCoWlaUFR3qF1QCC4CUZH03EwXdYpO/POX6H5jxm/UEsBAhQACgAAAAgAAAAhKH9AT6ydAAAA2QAAABEAAAAAAAAAAAAAAAAAAAAAAHdvcmQvZG9jdW1lbnQueG1sUEsFBgAAAAABAAEAPwAAAMwAAAAAAA==', 'base64')
const uploadSetup = async (label, kind = 'TXT', submitted) => {
  const root = await seed(label, undefined, [])
  const formats = {
    TXT: { mimeType: 'text/plain', bytes: uploadAdapterText },
    DOCX: { mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', bytes: uploadAdapterDocx },
    PDF: { mimeType: 'application/pdf' },
    PPTX: { mimeType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation' }
  }
  const format = formats[kind]
  const bytes = format.bytes || (kind === 'PDF' ? await createRetainedPdfFixture() : await createRetainedPptxFixture())
  const documentSources = submitted || [{ fileName: 'synthetic.' + kind.toLowerCase(), mimeType: format.mimeType,
    contentBase64: 'data:' + format.mimeType + ';base64,' + bytes.toString('base64') }]
  // Save exactly what this attempt will submit before extraction can fail.
  const inputDirectory = path.join(process.env.VMF_ORIGINAL_EVIDENCE_DIR, 'submitted-files')
  fs.mkdirSync(inputDirectory, { recursive: true })
  const inputPath = path.join(inputDirectory, label + '.' + kind.toLowerCase())
  fs.writeFileSync(inputPath, bytes, { flag: 'wx' })
  fs.writeFileSync(inputPath + '.json', JSON.stringify({ label, kind, sourceTestSha256: sha(testPath),
    helper: { path: fileURLToPath(new URL('./fixtures/retainedDocumentFormats.js', import.meta.url)),
      sha256: sha(new URL('./fixtures/retainedDocumentFormats.js', import.meta.url)) },
    scope: { customerId: String(ids.customer), tenantId: String(ids.tenant), runtimeInstanceId: String(root._id),
      runtimeInstanceKey: root.runtimeInstanceKey, revisionNumber: root.revision.revisionNumber }, byteHash: originalByteHash(bytes),
    byteLength: bytes.length, documentSources }, null, 2), { flag: 'wx' })
  const preview = await ingestUploadedDocumentDiscoveryEvidence({ documentSources, batchOutcomes: true,
    capturedAt: new Date().toISOString(), acquisitionProfile: 'STANDARD', retainOriginalBytes: true,
    acquisitionIdentity: { runId: randomUUID(), attemptId: randomUUID() } })
  fs.writeFileSync(inputPath + '.preview.json', JSON.stringify(preview, null, 2), { flag: 'wx' })
  const source = preview.sourceRegistry.at(-1), sid = source.sourceId
  const policy = { ...fixture.policy, profiles: [{ actorUserId: String(ids.actor),
    binding: { customerId: String(ids.customer), tenantId: String(ids.tenant), runtimeInstanceId: String(root._id),
      runtimeInstanceKey: root.runtimeInstanceKey, revisionNumber: 1, sourceId: sid,
      sourceContentHash: source.contentHash, sourceLocator: source.fileName },
    inputKind: 'UPLOADED_FILE', byteHash: originalByteHash(bytes), retain: true, read: true,
    rightsEvidence: 'SELF_AUTHORED_SYNTHETIC_QA_FIXTURE' }] }
  policies.push(policy); process.env.FS006_ORIGINAL_FIXTURE_POLICY = JSON.stringify(policy)
  const payload = { requestKey: randomUUID(), expectedUpdatedAt: root.updatedAt.toISOString(), acquisitionProfile: 'STANDARD',
    inputs: { companyName: 'Synthetic upload company', marketRegion: 'Ireland', targetOffer: 'Workflow monitoring', websiteSources: [] }, documentSources }
  const save = value => request(app).patch('/'+root.runtimeInstanceKey+'/discovery-inputs').query(scopeQuery)
    .set('Authorization','Bearer '+token).send(value)
  return { root, bytes, sid, payload, save, policy, inputPath }
}

test.each([{ kind: 'TXT', label: 'upload-txt' }, { kind: 'DOCX', label: 'upload-docx' },
  { kind: 'PDF', label: 'upload-pdf' }, { kind: 'PPTX', label: 'upload-pptx' }])('Upload adapter $kind normal FileReader wire saves exact bytes and reopens without acceptance', async ({kind,label}) => {
  const ctx = await uploadSetup(label,kind), response = await ctx.save(ctx.payload)
  fs.writeFileSync(ctx.inputPath + '.save.json', JSON.stringify({ status: response.status, body: response.body }, null, 2), { flag: 'wx' })
  expect({status:response.status,error:response.body.error}).toEqual({status:200,error:undefined})
  const data=response.body.data, root=await rootFor(label), receipt=data.originalRetention.receipts[0]
  expect(data.originalRetention.status).toBe('COMPLETE_DEV_TEST_FIXTURE');expect(data.originalRetention.receipts).toHaveLength(1)
  expect(receipt.originalContentRef.inputKind).toBe('UPLOADED_FILE');expect(receipt.originalContentRef.byteHash).toBe(originalByteHash(ctx.bytes))
  const source=root.framework_state.evidence_pack.sourceRegistry.find(r=>r.sourceId===ctx.sid)
  expect(source.sourceCapture.captureReceipt).toMatchObject({runId:data.acquisitionRun.runId,
    attemptId:data.acquisitionRun.executionAttemptId,inputIndex:0})
  expect(source.processingReceipt).toMatchObject({runId:data.acquisitionRun.runId,inputIndex:0})
  expect(source.originalContentRef).toEqual(receipt.originalContentRef)
  expect(source.sourceCapture.originalContentHash).toBe(originalByteHash(ctx.bytes))
  expect(source.sourceCapture.captureTextHash).not.toBe(originalByteHash(ctx.bytes))
  const formatCapture = kind === 'PDF' ? retainedDocumentText
    : kind === 'PPTX' ? 'Slide 1: ' + retainedDocumentText + '\nSlide 1 speaker notes: 1' : null
  if (formatCapture !== null) expect(source.sourceCapture.captureTextHash).toBe(originalByteHash(Buffer.from(formatCapture)))
  const evidence=root.framework_state.evidence_pack.evidenceObjects.filter(r=>r.sourceId===ctx.sid)
  expect(evidence.length).toBeGreaterThan(0);expect(evidence.every(r=>r.reviewStatus==='PENDING'&&!r.neutralQualification&&!r.draftQualification&&r.evidenceSupport)).toBe(true)
  if (formatCapture !== null) for (const row of evidence) {
    const support = row.evidenceSupport
    expect(formatCapture.slice(support.start, support.end)).toBe(support.exactExcerpt)
    expect(originalByteHash(Buffer.from(support.exactExcerpt))).toBe(support.excerptHash)
  }
  const native=await Source.findOne({customerId:ids.customer,tenantId:ids.tenant,runtimeInstanceId:root._id,
    runtimeInstanceKey:root.runtimeInstanceKey,stateVersion:root.stateVersion,sourceStateVersion:root.stateVersion,current:true,sourceId:ctx.sid}).lean()
  expect(native.originalContentRef).toEqual(receipt.originalContentRef);expect(native.sourceCapture).toEqual(source.sourceCapture)
  const nativeEvidence = await Evidence.find({ customerId: ids.customer, tenantId: ids.tenant,
    runtimeInstanceId: root._id, runtimeInstanceKey: root.runtimeInstanceKey, current: true,
    stateVersion: root.stateVersion, sourceStateVersion: root.stateVersion, sourceId: ctx.sid }).lean()
  expect(nativeEvidence.map(row => row.evidenceObjectId).sort()).toEqual(evidence.map(row => row.evidenceObjectId).sort())
  for (const row of nativeEvidence) {
    const canonical = evidence.find(item => item.evidenceObjectId === row.evidenceObjectId)
    expect(row.evidenceSupport).toEqual(canonical.evidenceSupport)
    expect(row.evidenceSupport.sourceId).toBe(source.sourceId)
    expect(row.evidenceSupport.originalContentHash).toBe(source.sourceCapture.originalContentHash)
    expect(row.evidenceSupport.captureTextHash).toBe(source.sourceCapture.captureTextHash)
    expect(row.reviewStatus).toBe('PENDING'); expect(row.neutralQualification).toBeUndefined()
    expect(row.draftQualification).toBeUndefined()
  }

  const reopened=await request(app).get('/'+root.runtimeInstanceKey+'/discovery-sources/'+ctx.sid+'/originals/'+receipt.originalContentRef.originalId+'/content')
    .query({...scopeQuery,purpose:'Verify self-authored uploaded original.'}).set('Authorization','Bearer '+token)
  expect(reopened.status).toBe(200);expect(reopened.body).toEqual(ctx.bytes)
  const before=await snapshot(), replay=await ctx.save(ctx.payload)
  expect(replay.status).toBe(200);expect(replay.body.data.acquisitionRun.replay).toBe(true);expect(await snapshot()).toEqual(before)
  for(const audit of await Audit.find({'scope.runtimeInstanceId':root._id}))expect(audit.verifySignature()).toBe(true)
  positive.push({fixtureInputKey:label,runtimeId:String(root._id),sourceId:ctx.sid,reference:receipt.originalContentRef,
    receiptId:receipt.receiptId,byteHash:originalByteHash(ctx.bytes),byteLength:ctx.bytes.length,originalBytesBase64:ctx.bytes.toString('base64'),runId:data.acquisitionRun.runId})
},60000)

test('Upload adapter retention failure preserves committed candidates, rolls back originals and does not retry on replay', async()=>{
  const ctx=await uploadSetup('upload-failure'),spy=jest.spyOn(Chunk,'create').mockRejectedValueOnce(new Error('Synthetic uploaded chunk failure'))
  try{
    const response=await ctx.save(ctx.payload);expect(response.status).toBe(503);expect(response.body.error.code).toBe('EVIDENCE_ORIGINAL_ADAPTER_UNCONFIRMED')
    expect(response.body.error.details.sourceMutationCommitted).toBe(true);expect(response.body.error.details.unconfirmedSourceIds).toEqual([ctx.sid])
    const filter={runtimeInstanceId:ctx.root._id},root=await rootFor('upload-failure')
    expect(root.framework_state.evidence_pack.sourceRegistry.find(r=>r.sourceId===ctx.sid).originalContentRef).toBeUndefined()
    expect(await Content.countDocuments(filter)).toBe(0);expect(await Chunk.countDocuments(filter)).toBe(0);expect(await Receipt.countDocuments(filter)).toBe(0)
    expect(['SUCCEEDED','PARTIALLY_SUCCEEDED']).toContain((await AcquisitionRun.findOne(filter).lean()).status)
    expect(await Evidence.countDocuments({...filter,current:true,sourceId:ctx.sid})).toBeGreaterThan(0)
    spy.mockRestore();const before=await snapshot(),replay=await ctx.save(ctx.payload)
    expect(replay.status).toBe(200);expect(replay.body.data.acquisitionRun.replay).toBe(true);expect(await snapshot()).toEqual(before)
  }finally{spy.mockRestore()}
},60000)

test('Upload adapter missing policy preserves acquisition and explicitly refuses original retention',async()=>{
  const ctx=await uploadSetup('upload-policy');delete process.env.FS006_ORIGINAL_FIXTURE_POLICY
  try{const response=await ctx.save(ctx.payload);expect(response.status).toBe(503)
    expect(response.body.error.details.sourceMutationCommitted).toBe(true);expect(response.body.error.details.originalFailureCode).toBe('EVIDENCE_ORIGINAL_POLICY_UNAVAILABLE')
    expect(await Content.countDocuments({runtimeInstanceId:ctx.root._id})).toBe(0)
  }finally{process.env.FS006_ORIGINAL_FIXTURE_POLICY=JSON.stringify(ctx.policy)}
},60000)

test('Upload adapter missing identity refuses before acquisition writes',async()=>{
  const ctx=await uploadSetup('upload-identity'),{requestKey,...payload}=ctx.payload,before=await snapshot(),response=await ctx.save(payload)
  expect(response.status).toBe(422);expect(response.body.error.code).toBe('EVIDENCE_ORIGINAL_ACQUISITION_IDENTITY_REQUIRED');expect(await snapshot()).toEqual(before)
})

test('Upload adapter refuses wrong selected tenant/customer shared-user scope before acquisition',async()=>{
  const ctx=await uploadSetup('upload-scope')
  await seed('upload-scope-other-tenant',{customerId:ids.customer,tenantId:ids.otherTenant})
  await seed('upload-scope-other-customer',{customerId:ids.foreignCustomer,tenantId:ids.foreignTenant})
  process.env.FS006_ORIGINAL_FIXTURE_POLICY=JSON.stringify(ctx.policy)
  for(const [customerId,tenantId] of [[ids.customer,ids.otherTenant],[ids.foreignCustomer,ids.foreignTenant]]){
    const before=await snapshot(),response=await request(app).patch('/'+ctx.root.runtimeInstanceKey+'/discovery-inputs')
      .query({customerId:String(customerId),tenantId:String(tenantId)}).set('Authorization','Bearer '+sharedToken).send(ctx.payload)
    expect(response.status).toBe(404);expect(response.body.error.code).toBe('NOT_FOUND');expect(await snapshot()).toEqual(before)
  }
},60000)

test('Upload adapter propagates bounded runtime dependency rejection with no empty success',async()=>{
  const ctx=await uploadSetup('upload-dependency'),before=await snapshot(),spy=jest.spyOn(Runtime.collection,'findOne').mockRejectedValueOnce(new Error('Synthetic upload runtime read failure'))
  try{const response=await ctx.save(ctx.payload);spy.mockRestore();expect(response.status).toBe(503);expect(response.body.data).toBeUndefined();expect(await snapshot()).toEqual(before)}finally{spy.mockRestore()}
})

test('Upload adapter retains original input index after an unsupported first item',async()=>{
  const documents=[{fileName:'unsupported.pdf',contentBase64:Buffer.from('not a PDF').toString('base64')},
    {fileName:'synthetic.txt',mimeType:'text/plain',contentBase64:uploadAdapterText.toString('base64')}]
  const ctx=await uploadSetup('upload-mixed','TXT',documents),response=await ctx.save(ctx.payload)
  expect({status:response.status,error:response.body.error}).toEqual({status:200,error:undefined})
  expect(response.body.data.originalRetention.receipts).toHaveLength(1)
  const root=await rootFor('upload-mixed'),source=root.framework_state.evidence_pack.sourceRegistry.find(r=>r.sourceId===ctx.sid)
  expect(source.sourceCapture.captureReceipt.inputIndex).toBe(1);expect(source.processingReceipt.inputIndex).toBe(1)
  const receipt=response.body.data.originalRetention.receipts[0]
  positive.push({fixtureInputKey:'upload-mixed',runtimeId:String(root._id),sourceId:ctx.sid,reference:receipt.originalContentRef,
    receiptId:receipt.receiptId,byteHash:originalByteHash(ctx.bytes),byteLength:ctx.bytes.length,originalBytesBase64:ctx.bytes.toString('base64'),runId:response.body.data.acquisitionRun.runId})
},60000)


test('Upload adapter mixed WEBSITE0 and DOCUMENT0 preserve separate exact originals under one Run',async()=>{
  const ctx=await uploadSetup('upload-url-mixed'),originalFetch=globalThis.fetch,originalDns=globalThis.__STORYLINEOS_DISCOVERY_DNS_LOOKUP__
  const fetch=jest.fn(async()=>new Response(adapterBytes,{headers:{'content-type':'text/html'}}))
  globalThis.fetch=fetch;globalThis.__STORYLINEOS_DISCOVERY_DNS_LOOKUP__=jest.fn(async()=>[{address:'93.184.216.34',family:4}])
  try{
    expect(ctx.root.framework_state.evidence_pack.sourceRegistry).toEqual([])
    const initialScope={customerId:ids.customer,tenantId:ids.tenant,runtimeInstanceId:ctx.root._id,runtimeInstanceKey:ctx.root.runtimeInstanceKey}
    expect(await Source.countDocuments({...initialScope,current:true})).toBe(0)
    expect(await Evidence.countDocuments({...initialScope,current:true})).toBe(0)
    const website=await acquireWebsiteDiscoveryEvidence({websiteUrl:adapterUrl,acquiredAt:new Date().toISOString(),acquisitionProfile:'STANDARD',recordSourceCapture:true})
    const sid=website.sourceRegistryEntry.sourceId
    ctx.policy.profiles.push({actorUserId:String(ids.actor),binding:{customerId:String(ids.customer),tenantId:String(ids.tenant),
      runtimeInstanceId:String(ctx.root._id),runtimeInstanceKey:ctx.root.runtimeInstanceKey,revisionNumber:1,sourceId:sid,
      sourceContentHash:website.sourceRegistryEntry.contentHash,sourceLocator:adapterUrl},inputKind:'PUBLIC_URL',
      byteHash:originalByteHash(adapterBytes),retain:true,read:true,rightsEvidence:'SELF_AUTHORED_SYNTHETIC_QA_FIXTURE'})
    process.env.FS006_ORIGINAL_FIXTURE_POLICY=JSON.stringify(ctx.policy);fetch.mockClear()
    ctx.payload.inputs.companyWebsite=adapterUrl;ctx.payload.inputs.websiteSources=[adapterUrl]
    const response=await ctx.save(ctx.payload)
    expect({status:response.status,error:response.body.error}).toEqual({status:200,error:undefined})
    expect(fetch).toHaveBeenCalledTimes(1)
    const data=response.body.data,root=await rootFor('upload-url-mixed'),receipts=data.originalRetention.receipts
    expect(normalizeRuntimeStateNativeSections(root.framework_state).sections).toEqual({})
    expect(await Section.countDocuments(initialScope)).toBe(0)
    expect(receipts).toHaveLength(2);expect(new Set(receipts.map(r=>r.receiptId)).size).toBe(2)
    expect(new Set(receipts.map(r=>r.originalContentRef.originalId)).size).toBe(2)
    for(const input of [{sid,kind:'PUBLIC_URL',type:'WEBSITE',bytes:adapterBytes,locator:adapterUrl,key:'upload-url-mixed-url'},
      {sid:ctx.sid,kind:'UPLOADED_FILE',type:'UPLOADED_DOCUMENT',bytes:ctx.bytes,locator:'synthetic.txt',key:'upload-url-mixed-document'}]){
      const receipt=receipts.find(r=>r.sourceId===input.sid),source=root.framework_state.evidence_pack.sourceRegistry.find(r=>r.sourceId===input.sid)
      expect(receipt).toBeDefined();expect(source.sourceType).toBe(input.type)
      expect(source.sourceCapture.captureReceipt).toMatchObject({runId:data.acquisitionRun.runId,attemptId:data.acquisitionRun.executionAttemptId,inputIndex:0})
      expect(receipt.originalContentRef).toMatchObject({inputKind:input.kind,byteHash:originalByteHash(input.bytes),byteLength:input.bytes.length,
        binding:{sourceId:input.sid,sourceLocator:input.locator}})
      expect(source.originalContentRef).toEqual(receipt.originalContentRef)
      const native=await Source.findOne({runtimeInstanceId:root._id,current:true,sourceId:input.sid}).lean()
      expect(native.originalContentRef).toEqual(receipt.originalContentRef);expect(native.sourceCapture).toEqual(source.sourceCapture)
      const evidence=root.framework_state.evidence_pack.evidenceObjects.filter(r=>r.sourceId===input.sid)
      expect(evidence.length).toBeGreaterThan(0)
      expect(evidence.every(r=>r.reviewStatus==='PENDING'&&!r.neutralQualification&&!r.draftQualification&&r.evidenceSupport)).toBe(true)
      const reopened=await request(app).get('/'+root.runtimeInstanceKey+'/discovery-sources/'+input.sid+'/originals/'+receipt.originalContentRef.originalId+'/content')
        .query({...scopeQuery,purpose:'Verify synthetic mixed input original.'}).set('Authorization','Bearer '+token)
      expect(reopened.status).toBe(200);expect(reopened.body).toEqual(input.bytes)
      positive.push({fixtureInputKey:input.key,runtimeId:String(root._id),sourceId:input.sid,reference:receipt.originalContentRef,
        receiptId:receipt.receiptId,byteHash:originalByteHash(input.bytes),byteLength:input.bytes.length,originalBytesBase64:input.bytes.toString('base64'),runId:data.acquisitionRun.runId})
    }
    for(const audit of await Audit.find({'scope.runtimeInstanceId':root._id}))expect(audit.verifySignature()).toBe(true)
    const before=await snapshot(),replay=await ctx.save(ctx.payload)
    expect(replay.status).toBe(200);expect(replay.body.data.acquisitionRun.replay).toBe(true);expect(fetch).toHaveBeenCalledTimes(1);expect(await snapshot()).toEqual(before)
  }finally{globalThis.fetch=originalFetch;globalThis.__STORYLINEOS_DISCOVERY_DNS_LOOKUP__=originalDns}
},60000)
