import { jest, beforeAll, afterAll, beforeEach, test, expect } from '@jest/globals'
import { randomUUID } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import mongoose from 'mongoose'
import express from 'express'
import request from 'supertest'
import { MongoMemoryReplSet } from 'mongodb-memory-server'
import RuntimeInstance from '../models/RuntimeInstance.js'
import RuntimeEvidenceObject from '../models/RuntimeEvidenceObject.js'
import RuntimeEvidenceSource from '../models/RuntimeEvidenceSource.js'
import RuntimeStateSection from '../models/RuntimeStateSection.js'
import RuntimePathRegistry from '../models/RuntimePathRegistry.js'
import RuntimeReviewCompletion from '../models/RuntimeReviewCompletion.js'
import RuntimeEvidencePackageReceipt from '../models/RuntimeEvidencePackageReceipt.js'
import AuditLog from '../models/AuditLog.js'
import RuntimeEvidenceQualificationReceipt from '../models/RuntimeEvidenceQualificationReceipt.js'
import RuntimeEvidenceSnapshot from '../models/RuntimeEvidenceSnapshot.js'
import Customer from '../models/Customer.js'
import Tenant from '../models/Tenant.js'
import LicenseLevel from '../models/LicenseLevel.js'
import FrameworkPackage from '../models/FrameworkPackage.js'
import { createRuntimeStateLegacySourceRowSet } from '../services/runtimeStateLegacyMapper.js'
import { prepareRuntimeEvidenceSnapshot, persistRuntimeEvidenceSnapshot } from '../services/runtimeEvidenceSnapshotService.js'
import { sealPublishedPackageCapsule } from '../services/publishedEvidencePackageHandoffContract.js'
import { neutralHash, neutralMaterial } from '../services/evidenceNeutralQualificationContract.js'
import auditService from '../services/auditService.js'
import { packageHash } from '../services/evidencePackageContract.js'
import { sourceEvidenceHash } from '../services/sourceEvidenceContract.js'

// Only authority lookup is simulated. Reads, signed audits, CAS, indexes and transactions use a fresh loopback replica.
let permitted = true
let finalizationStatus = 'CURRENT'
const actualRuntimeService = await import('../services/runtimeInstanceService.js')
await jest.unstable_mockModule('../services/runtimeInstanceService.js', () => ({ ...actualRuntimeService,
  assertRuntimePermission: async () => { if (!permitted) throw Object.assign(new Error('Forbidden'), { status: 403, code: 'FORBIDDEN' }) },
  assertCustomerTenantContext: async () => ({ customer: {} }),
  assertFeatureEntitlement: async () => {},
  getRuntimeInstance: async ({ runtimeInstanceId, scopes, projection, session }) => {
    const runtime = await RuntimeInstance.findOne({ runtimeInstanceKey: runtimeInstanceId,
      customerId: scopes.customer._id, tenantId: scopes.tenant._id }).select(projection).session(session).lean()
    if (!runtime) throw Object.assign(new Error('Not found'), { status: 404, code: 'NOT_FOUND' })
    return { ...runtime, id: String(runtime._id) }
  },
}))
// Source/graph projection seams below isolate batch root/receipt/audit atomicity. They do not prove the full projection owners.
await jest.unstable_mockModule('../services/runtimeStateSourceRolloverService.js', () => ({
  stageRuntimeStateSourceRollover: async ({ runtimeInstance, nextStateVersion, nextFrameworkState, session }) => {
    const scope = { customerId: runtimeInstance.customerId, tenantId: runtimeInstance.tenantId, runtimeInstanceId: runtimeInstance._id }
    for (const model of [RuntimeEvidenceObject, RuntimeEvidenceSource, RuntimeStateSection]) {
      const previous = await model.collection.find({ ...scope, current: true }, { session }).toArray()
      await model.collection.updateMany({ ...scope, current: true }, { $set: { current: false } }, { session })
      const rows = previous.map(row => {
        const { _id, ...copy } = row
        let material = {}
        if (model === RuntimeEvidenceObject) material = nextFrameworkState.evidence_pack.evidenceObjects.find(item => item.evidenceObjectId === row.evidenceObjectId)
        if (model === RuntimeEvidenceSource) material = nextFrameworkState.evidence_pack.sourceRegistry.find(item => item.sourceId === row.sourceId)
        if (model === RuntimeEvidenceObject && !Object.hasOwn(material, 'reviewRationale')) delete copy.reviewRationale
        const projected = { ...copy, ...material, current: true,
          stateVersion: nextStateVersion, sourceStateVersion: nextStateVersion }
        if (model !== RuntimeStateSection) {
          delete projected.status
          delete projected.stateStatus
          delete projected.isCurrent
        }
        return projected
      })
      if (rows.length) await model.collection.insertMany(rows, { session })
    }
    return { migrationReceiptId: 'fixture-rollover', counts: {}, sourceSetHash: 'a'.repeat(64) }
  },
}))
await jest.unstable_mockModule('../services/runtimeStateGraphSourceMutationService.js', () => ({
  stageRuntimeStateGraphSourceMutation: async () => ({ migrationReceiptId: 'fixture-rollover', status: 'STALE' }),
  finalizeRuntimeStateGraphSourceMutation: async ({ runtimeInstance }) => ({ runtimeInstance, status: finalizationStatus }),
}))
const { inspectEvidencePackage, batchReviewEvidence, freezeEvidencePackage, saveEvidencePackage, readSavedEvidencePackage } = await import('../services/evidencePackageService.js')
const { readPublishedEvidencePackageHandoff } = await import('../services/publishedEvidencePackageHandoffService.js')
const { resolveFrameworkOutcomeStudioHandoff, buildFrameworkOutcomeStudioHandoff, validateFrameworkOutcomeStudioHandoff } = await import('../services/outcomeFrameworkHandoffService.js')
let mountedHandoffFixture
await jest.unstable_mockModule('../services/publishedEvidencePackageHandoffService.js', () => ({
  readPublishedEvidencePackageHandoff: selected => readPublishedEvidencePackageHandoff(selected,
    { resolveHandoff: mountedHandoffFixture.resolveHandoff }),
}))
const { completeReview } = await import('../services/reviewCompletionService.js')
const exact = JSON.parse(readFileSync(new URL('./fixtures/evidencePackageFixture.json', import.meta.url), 'utf8'))
const models = [RuntimeInstance, RuntimeEvidenceObject, RuntimeEvidenceSource, RuntimeStateSection,
  RuntimeReviewCompletion, RuntimeEvidencePackageReceipt, RuntimeEvidenceQualificationReceipt, AuditLog, RuntimePathRegistry,
  RuntimeEvidenceSnapshot, Customer, Tenant, LicenseLevel, FrameworkPackage]
const ids = Object.fromEntries(['customerId', 'tenantId', 'runtimeInstanceId', 'actorUserId', 'packageId', 'migrationReceiptId']
  .map(key => [key, new mongoose.Types.ObjectId()]))
const key = 'evidence-package-isolated-fixture'
const scope = { customerId: ids.customerId, tenantId: ids.tenantId, runtimeInstanceId: ids.runtimeInstanceId }
const args = { runtimeInstanceId: key, actorUserId: String(ids.actorUserId),
  scopes: { customer: { _id: String(ids.customerId) }, tenant: { _id: String(ids.tenantId) } } }
let replica
let ownedMongo = []
let packageProofStopped = false, fixtureReady = false
const packageProofCases = []
beforeAll(async () => {
  const dbPath = process.env.QUALIFIED_PACKAGE_PROOF_DIRECTORY
  if (dbPath) mkdirSync(dbPath + '/mongo', { recursive: true })
  replica = await MongoMemoryReplSet.create({ replSet: { count: 1, storageEngine: 'wiredTiger' },
    ...(dbPath ? { instanceOpts: [{ dbPath: dbPath + '/mongo' }] } : {}) })
  const database = `evidence_package_${randomUUID().replaceAll('-', '')}`
  const uri = replica.getUri(database)
  if (!uri.startsWith('mongodb://127.0.0.1:')) throw new Error('Isolated loopback replica required')
  if (dbPath) {
    ownedMongo = replica.servers.map(server => ({ pid: server.instanceInfo?.instance.mongodProcess?.pid,
      port: server.instanceInfo?.port, dbPath: server.instanceInfo?.dbPath }))
    if (!ownedMongo.length || ownedMongo.some(row => !Number.isInteger(row.pid) || !Number.isInteger(row.port))) throw new Error('Owned Mongo identity unavailable')
    writeFileSync(dbPath + '/mongo-start.json', JSON.stringify({ database, uri, ownedMongo }, null, 2), { flag: 'wx' })
  }
  await mongoose.connect(uri, { autoCreate: false, autoIndex: false })
  for (const model of models) { await model.createCollection(); await model.createIndexes() }
  fixtureReady = true
}, 120000)
afterAll(async () => {
  let disconnectError, stopError
  try { await mongoose.disconnect() } catch (error) { disconnectError = error }
  finally {
    try { await replica?.stop(process.env.QUALIFIED_PACKAGE_PROOF_DIRECTORY ? { doCleanup: false, force: false } : undefined) }
    catch (error) { stopError = error }
  }
  if (process.env.QUALIFIED_PACKAGE_PROOF_DIRECTORY) {
    const processes = ownedMongo.map(row => {
      let running = true
      try { process.kill(row.pid, 0) } catch (error) { if (error.code === 'ESRCH') running = false }
      return { ...row, running }
    })
    writeFileSync(process.env.QUALIFIED_PACKAGE_PROOF_DIRECTORY + '/mongo-cleanup.json', JSON.stringify({
      state: replica?.state, mongooseState: mongoose.connection.readyState, processes, filesRetained: true,
      disconnectError: disconnectError?.name ?? null, stopError: stopError?.name ?? null,
      proofBoundary: 'Library-owned stop and PID existence probe; no independent process creation-time verification.' }, null, 2), { flag: 'wx' })
    if (replica?.state !== 'stopped' || processes.some(row => row.running)) throw new Error('Owned Mongo cleanup not confirmed')
  }
  if (disconnectError) throw disconnectError
  if (stopError) throw stopError
}, 120000)
beforeEach(async () => {
  if (packageProofStopped) return // Preserve the first failed fixture, including its database.
  if (!fixtureReady) { packageProofStopped = true; throw new Error('Fixture setup failed; no further database work.') }
  try {
    permitted = true; finalizationStatus = 'CURRENT'; jest.restoreAllMocks()
    for (const model of models) await model.collection.deleteMany({})
  } catch (error) { packageProofStopped = true; throw error }
})
const seed = async ({ unassigned = false } = {}) => {
  const version = `rsv2:${randomUUID()}`, at = new Date()
  const evidence = exact.evidence.map(row => ({ ...row, reviewStatus: 'ACCEPTED', acceptedBy: String(ids.actorUserId),
    acceptanceTimestamp: at.toISOString() }))
  const source = exact.source
  const section = { accepted: { evidenceRefs: evidence.map(row => row.evidenceObjectId) } }
  const runtime = { _id: ids.runtimeInstanceId, customerId: ids.customerId, tenantId: ids.tenantId,
    runtimeInstanceKey: key, runtimeType: 'VALUE_NARRATIVE', status: 'ACTIVE', executionStatus: 'IDLE',
    stateVersion: version, updatedAt: at, revision: { revisionNumber: 1 }, packageId: ids.packageId,
    packageKey: 'fixture-package', packageVersion: '1.0.0', frameworkKey: 'VALUE_NARRATIVE', dependencyLockId: 'fixture-dependency',
    activationId: 'fixture-activation', deploymentId: 'fixture-deployment',
    framework_state: { sections: unassigned ? {} : { evidence_register: section }, evidence_pack: {
      evidenceObjects: evidence, sourceRegistry: [source], lineage: { sources: [source] }, evidenceReady: true, needsRefresh: false,
      contradictionReviewEpoch: randomUUID(), contradictionReviews: [], discoveryHealth: { contradictionCandidates: [] },
    } } }
  await RuntimeInstance.collection.insertOne(runtime)
  await RuntimePathRegistry.collection.insertOne({ pathKey: 'framework_state.evidence_pack', status: 'ACTIVE',
    frameworkKeys: ['VALUE_NARRATIVE'], allowedOperations: ['READ', 'WRITE'], dataType: 'OBJECT', scope: 'FRAMEWORK_STATE' })
  const common = { ...scope, runtimeInstanceKey: key, current: true, stateVersion: version, sourceStateVersion: version,
    sourceHash: `sha256:${'b'.repeat(64)}`, migrationReceiptId: ids.migrationReceiptId }
  await RuntimeEvidenceObject.collection.insertMany(evidence.map(row => ({ ...common, ...row })))
  await RuntimeEvidenceSource.collection.insertOne({ ...common, ...source })
  if (!unassigned) await RuntimeStateSection.collection.insertOne({ ...common, sectionKey: 'evidence_register', sectionDetail: section })
  const preview = await inspectEvidencePackage(args)
  const completion = await completeReview({ ...args, payload: { requestKey: randomUUID(),
    expectedPopulationHash: preview.control.populationHash, rationale: 'Controlled isolated fixture review complete.', confirm: true } })
  return { runtime, version, completion }
}
const freezeInput = async () => {
  const preview = await inspectEvidencePackage(args)
  return { requestKey: randomUUID(), expectedUpdatedAt: preview.control.runtimeUpdatedAt,
    expectedStateVersion: preview.control.stateVersion, completionReceiptId: preview.completion.receiptId,
    expectedBasisHash: preview.freezePreview.basisHash, confirm: true }
}
const freeze = async () => freezeEvidencePackage({ ...args, payload: await freezeInput() })
const saveInput = frozen => ({ requestKey: randomUUID(), freezeReceiptId: frozen.receipt.receiptId,
  expectedMembershipHash: frozen.receipt.body.membershipHash, confirm: true })

test('exact retained four-item source fixture preserves normalized text and every UTF16 excerpt hash', () => {
  expect(exact.evidence).toHaveLength(4)
  expect(exact.captureText.length).toBe(7698)
  expect(sourceEvidenceHash(exact.captureText)).toBe(exact.source.sourceCapture.captureTextHash)
  for (const row of exact.evidence) {
    const support = row.evidenceSupport
    expect(exact.captureText.slice(support.start, support.end)).toBe(support.exactExcerpt)
    expect(sourceEvidenceHash(support.exactExcerpt)).toBe(support.excerptHash)
  }
})

// Item 3 reads predeclared accepted fixture data. No review/acceptance command is run.
// The signed qualification is a fixture precondition, not proof of its authoring workflow.
const seedPackageQualification = async ({ stale = false } = {}) => {
  await seed({ unassigned: true })
  const runtime = await RuntimeInstance.findById(ids.runtimeInstanceId).lean(), row = runtime.framework_state.evidence_pack.evidenceObjects[0]
  const qualification = { contractVersion: 'evidence-neutral-qualification.v1', receiptId: randomUUID(),
    authoredBy: String(ids.actorUserId), authoredAt: new Date().toISOString(),
    binding: { evidenceObjectId: row.evidenceObjectId, sourceId: row.sourceId, ...neutralMaterial(row, exact.source) },
    facts: { scope: 'Public source assertion only.', currentness: 'Historical; currentness not established.', time: null,
      historicalContext: 'Retained public passage.', attribution: null, permittedStatement: null,
      permittedInterpretation: 'Quote only with the stated limitations.', prohibitedInterpretation: 'No internal customer-truth inference.',
      limitations: 'No independent verification.' } }
  if (stale) qualification.binding.evidenceFingerprint = `sha256:${'0'.repeat(64)}`
  const body = { operation: 'RECORD_NEUTRAL_QUALIFICATION', scope: { customerId: String(ids.customerId), tenantId: String(ids.tenantId),
    runtimeInstanceId: String(ids.runtimeInstanceId), runtimeInstanceKey: key, revisionNumber: 1,
    evidenceObjectId: row.evidenceObjectId, sourceId: row.sourceId },
  inputStateVersion: `rsv2:${randomUUID()}`, outputStateVersion: runtime.stateVersion,
  qualificationHash: neutralHash(qualification), previousQualificationHash: null, previousReceiptId: null, qualification,
  rationale: 'Explicit synthetic package-reader qualification precondition; no acceptance operation.' }
  const receiptId = qualification.receiptId, requestKey = randomUUID(), payloadHash = neutralHash({ fixture: receiptId }), bodyHash = neutralHash(body)
  const session = await mongoose.startSession()
  try { await session.withTransaction(async () => {
    const audit = await auditService.log({ actorUserId: String(ids.actorUserId), action: auditService.AUDIT_ACTIONS.RUNTIME_STATE_MUTATED,
      resourceType: auditService.RESOURCE_TYPES.RuntimeInstance, resourceId: ids.runtimeInstanceId,
      scope: { ...scope, runtimeInstanceKey: key }, diff: { runtimePath: 'framework_state.evidence_pack.evidenceObjects',
        neutralQualification: { receiptId, requestKey, payloadHash, bodyHash, qualificationHash: body.qualificationHash,
          previousQualificationHash: null, inputStateVersion: body.inputStateVersion, outputStateVersion: body.outputStateVersion },
        previousValue: null, nextValue: qualification } }, { session, throwOnError: true })
    await RuntimeEvidenceQualificationReceipt.create([{ ...scope, runtimeInstanceKey: key, evidenceObjectId: row.evidenceObjectId,
      contractVersion: 'evidence-neutral-qualification-receipt.v1', receiptId, requestKey, payloadHash, bodyHash, body,
      actorUserId: ids.actorUserId, createdAt: new Date(qualification.authoredAt), auditId: audit._id,
      auditSignatureVersion: audit.signatureVersion }], { session })
    await RuntimeEvidenceObject.collection.updateOne({ ...scope, current: true, evidenceObjectId: row.evidenceObjectId },
      { $set: { neutralQualification: qualification } }, { session })
    await RuntimeInstance.collection.updateOne({ _id: ids.runtimeInstanceId },
      { $set: { 'framework_state.evidence_pack.evidenceObjects.0.neutralQualification': qualification } }, { session })
  }) } finally { await session.endSession() }
  return { qualification, body }
}
const inventory = async () => Object.fromEntries(await Promise.all(models.map(async model => [model.collection.name,
  packageHash(await model.collection.find({}).sort({ _id: 1 }).toArray())])))
const retainProof = (name, value) => {
  if (process.env.QUALIFIED_PACKAGE_PROOF_DIRECTORY) {
    // Dynamic import avoided so a proof write cannot be mistaken for a database action.
    writeFileSync(process.env.QUALIFIED_PACKAGE_PROOF_DIRECTORY + '/' + name + '.json', JSON.stringify(value, null, 2), { flag: 'wx' })
  }
}

const packageProofTest = (name, operation) => test(name, async () => {
  if (packageProofStopped) {
    packageProofCases.push({ name, status: 'STOPPED_NOT_RUN' })
    if (process.env.QUALIFIED_PACKAGE_PROOF_DIRECTORY) writeFileSync(process.env.QUALIFIED_PACKAGE_PROOF_DIRECTORY + '/case-results.json', JSON.stringify(packageProofCases, null, 2))
    throw new Error('Stopped after the first package proof mismatch; no fixture reset or retry.')
  }
  const stopBeforeJestTimeout = setTimeout(() => { packageProofStopped = true }, 45000)
  let failure
  try { await operation(); if (packageProofStopped) throw new Error('Fixture deadline exceeded; preserve this run.') } catch (error) { failure = error }
  if (process.env.QUALIFIED_PACKAGE_PROOF_DIRECTORY) {
    try {
      const records = Object.fromEntries(await Promise.all(models.map(async model => [model.collection.name,
        await model.collection.find({}).sort({ _id: 1 }).toArray()])))
      writeFileSync(process.env.QUALIFIED_PACKAGE_PROOF_DIRECTORY + '/case-' + (packageProofCases.length + 1) + '.bson.json',
        mongoose.mongo.BSON.EJSON.stringify(records, { relaxed: false }), { flag: 'wx' })
    } catch (error) { failure ??= error }
  }
  const reason = failure?.details?.reason || failure?.details?.snapshotReceipt?.reason
  packageProofCases.push({ name, status: failure ? 'FAIL_STOPPED' : 'PASS', errorType: failure?.name ?? null,
    errorCode: typeof failure?.code === 'string' && /^[A-Z0-9_]{1,160}$/.test(failure.code) ? failure.code : null,
    errorStatus: Number.isInteger(failure?.status) ? failure.status : null,
    reason: typeof reason === 'string' && /^[A-Z0-9_]{1,160}$/.test(reason) ? reason : null })
  if (process.env.QUALIFIED_PACKAGE_PROOF_DIRECTORY) writeFileSync(process.env.QUALIFIED_PACKAGE_PROOF_DIRECTORY + '/case-results.json', JSON.stringify(packageProofCases, null, 2))
  clearTimeout(stopBeforeJestTimeout)
  if (failure) { packageProofStopped = true; throw failure }
}, 60000)

packageProofTest('item3 qualified preview uses verified receipts and exact unassigned frozen membership without accepting evidence', async () => {
  const { qualification, body } = await seedPackageQualification()
  let preview = await inspectEvidencePackage(args)
  const completion = await completeReview({ ...args, payload: { requestKey: randomUUID(), expectedPopulationHash: preview.control.populationHash,
    rationale: 'Complete isolated predeclared review population; no new evidence decisions.', confirm: true } })
  const frozen = await freeze(), before = await inventory()
  preview = await inspectEvidencePackage(args)
  const after = await inventory(), contents = preview.packagePreview
  retainProof('qualified-preview-proof', { classification: 'ISOLATED_PREDECLARED_ACCEPTED_FIXTURE_NO_ACCEPTANCE_COMMAND',
    completion, frozen, contents, before, after, signingProof: 'MODEL_OWNED_AUDIT_SIGNATURE_VERIFICATION', packageSaved: false })
  expect(after).toEqual(before)
  expect(contents.membershipReference.membershipHash).toBe(frozen.receipt.body.membershipHash)
  expect(contents.qualificationLedger).toHaveLength(4)
  const row = contents.qualificationLedger.find(item => item.recordedNeutralQualification)
  expect(row.recordedNeutralQualification).toEqual(qualification)
  expect(row.neutralQualificationReceipt.body.rationale).toBe(body.rationale)
  expect(contents.qualificationLedger.every(item => item.certainty === null && item.sectionKeys.length === 0)).toBe(true)
  expect(contents.analysis.patterns).toEqual([]); expect(contents.analysis.hypotheses).toEqual([])
  expect(await RuntimeEvidencePackageReceipt.countDocuments({ kind: 'PACKAGE' })).toBe(0)
  expect(await AuditLog.countDocuments({ 'diff.evidenceDecision': { $exists: true } })).toBe(0)
})

packageProofTest('item3 stale authored qualification remains historical and cannot populate current interpretation', async () => {
  const { qualification } = await seedPackageQualification({ stale: true }), before = await inventory()
  const value = await inspectEvidencePackage(args), row = value.packagePreview.qualificationLedger.find(item => item.recordedNeutralQualification)
  expect(row.recordedNeutralQualification).toEqual(qualification)
  expect(row).toMatchObject({ bindingCurrency: 'STALE_MATERIAL', currentness: null, scope: null, permittedInterpretation: null })
  expect(await inventory()).toEqual(before)
  retainProof('stale-preview-proof', { row, before, after: await inventory() })
})

packageProofTest('item3 bad qualification signature rejects the preview with no transaction writes', async () => {
  await seedPackageQualification()
  const record = await RuntimeEvidenceQualificationReceipt.findOne().lean()
  await AuditLog.collection.updateOne({ _id: record.auditId }, { $set: { signature: 'controlled-invalid-signature' } })
  const before = await inventory()
  await expect(inspectEvidencePackage(args)).rejects.toMatchObject({ code: 'NEUTRAL_QUALIFICATION_UNAVAILABLE', status: 503 })
  const after = await inventory(); expect(after).toEqual(before)
  retainProof('signature-failure-proof', { before, after, code: 'NEUTRAL_QUALIFICATION_UNAVAILABLE', writes: 0 })
})

packageProofTest('item3 absent qualifications stay absent without changing the isolated population', async () => {
  await seed({ unassigned: true })
  const before = await inventory(), value = await inspectEvidencePackage(args)
  expect(value.packagePreview.qualificationLedger.every(row => row.recordedNeutralQualification === null && row.certainty === null)).toBe(true)
  expect(await inventory()).toEqual(before)
})
test('complete four-item freeze and package save reopen with exact membership, nullable qualification and signed audit', async () => {
  const { runtime, version } = await seed()
  const frozen = await freeze(), saved = await saveEvidencePackage({ ...args, payload: saveInput(frozen) })
  const reopened = await readSavedEvidencePackage({ ...args, receiptId: saved.receipt.receiptId })
  expect(reopened.receipt).toMatchObject({ kind: 'PACKAGE', currency: 'CURRENT', auditVerified: true, basisStateVersion: version })
  expect(reopened.receipt.body).toEqual(saved.receipt.body)
  expect(reopened.receipt.body.qualificationLedger).toHaveLength(4)
  expect(reopened.receipt.body.qualificationLedger[0]).toMatchObject({ currentness: null, permittedInterpretation: null })
  expect(reopened.receipt.body.analysis.patterns).toEqual([])
  expect(frozen.receipt.body.membership.sections[0].resolvedEvidenceIds).toHaveLength(4)
  expect(saved.receipt.body.ledgerHash).toBe(packageHash(saved.receipt.body.qualificationLedger))
  const after = await RuntimeInstance.findById(ids.runtimeInstanceId).lean()
  expect(after.framework_state).toEqual(runtime.framework_state)
  expect(after.stateVersion).toBe(version)
  expect(after.status).toBe('ACTIVE')
})
packageProofTest('receipt history window cannot hide a current freeze after 27 package saves', async () => {
  await seed()
  const frozen = await freeze()
  let saved
  for (let index = 0; index < 27; index++) saved = await saveEvidencePackage({ ...args, payload: saveInput(frozen) })
  const before = await inventory(), inspected = await inspectEvidencePackage(args)
  expect(inspected.history.records).toHaveLength(25)
  expect(inspected.history.hasMore).toBe(true)
  expect(inspected.history.records.every(row => row.kind === 'PACKAGE')).toBe(true)
  expect(inspected.latestFreeze).toMatchObject({ receiptId: frozen.receipt.receiptId, currency: 'CURRENT', auditVerified: true })
  expect(inspected.latestPackage.receiptId).toBe(saved.receipt.receiptId)
  expect(inspected.availability.canSave).toBe(true)
  expect(await inventory()).toEqual(before)
  retainProof('latest-freeze-beyond-history', { frozen: frozen.receipt.receiptId, saved: saved.receipt.receiptId,
    before, after: await inventory(), historyCount: inspected.history.records.length })
})

packageProofTest('receipt history window cannot hide the latest package after 27 freezes', async () => {
  await seed()
  const initial = await freeze(), saved = await saveEvidencePackage({ ...args, payload: saveInput(initial) })
  let frozen
  for (let index = 0; index < 27; index++) frozen = await freeze()
  const before = await inventory(), inspected = await inspectEvidencePackage(args)
  expect(inspected.history.records).toHaveLength(25)
  expect(inspected.history.hasMore).toBe(true)
  expect(inspected.history.records.every(row => row.kind === 'FREEZE')).toBe(true)
  expect(inspected.latestFreeze.receiptId).toBe(frozen.receipt.receiptId)
  expect(inspected.latestPackage).toMatchObject({ receiptId: saved.receipt.receiptId, currency: 'CURRENT', auditVerified: true })
  expect(await inventory()).toEqual(before)
  retainProof('latest-package-beyond-history', { saved: saved.receipt.receiptId, frozen: frozen.receipt.receiptId,
    before, after: await inventory(), historyCount: inspected.history.records.length })
})

test('exact request replay returns one committed result after later lock; changed payload is refused', async () => {
  await seed()
  const payload = await freezeInput(), result = await freezeEvidencePackage({ ...args, payload })
  await RuntimeInstance.collection.updateOne({ _id: ids.runtimeInstanceId }, { $set: { status: 'LOCKED', 'framework_state.lock': { locked: true } } })
  const replay = await freezeEvidencePackage({ ...args, payload })
  expect(replay.replay).toBe(true)
  expect(replay.receipt.receiptId).toBe(result.receipt.receiptId)
  await expect(freezeEvidencePackage({ ...args, payload: { ...payload, expectedBasisHash: 'a'.repeat(64) } }))
    .rejects.toMatchObject({ code: 'EVIDENCE_PACKAGE_REQUEST_CONFLICT' })
  expect(await RuntimeEvidencePackageReceipt.countDocuments()).toBe(1)
})
const seedSaveReadyPackage = async () => {
  await seedPackageQualification()
  const preview = await inspectEvidencePackage(args)
  await completeReview({ ...args, payload: { requestKey: randomUUID(),
    expectedPopulationHash: preview.control.populationHash,
    rationale: 'Complete declared fixture population after qualification precondition; no acceptance decision.', confirm: true } })
}
packageProofTest('item4 mandatory audit failure rolls back package and root fence', async () => {
  await seedSaveReadyPackage()
  const frozen = await freeze(), before = await inventory()
  jest.spyOn(auditService, 'log').mockRejectedValueOnce(new Error('Controlled package audit failure'))
  await expect(saveEvidencePackage({ ...args, payload: saveInput(frozen) }))
    .rejects.toMatchObject({ status: 503, code: 'EVIDENCE_PACKAGE_UNAVAILABLE' })
  const after = await inventory()
  expect(after).toEqual(before)
  retainProof('package-rollback', { before, after })
})

packageProofTest('item4 identical retry returns one package and changed request conflicts', async () => {
  await seedSaveReadyPackage()
  const frozen = await freeze(), payload = saveInput(frozen)
  const saved = await saveEvidencePackage({ ...args, payload }), before = await inventory()
  const replay = await saveEvidencePackage({ ...args, payload })
  expect(replay.replay).toBe(true)
  expect(replay.receipt).toEqual(saved.receipt)
  await expect(saveEvidencePackage({ ...args, payload: { ...payload, expectedMembershipHash: '0'.repeat(64) } }))
    .rejects.toMatchObject({ status: 409, code: 'EVIDENCE_PACKAGE_REQUEST_CONFLICT' })
  expect(await inventory()).toEqual(before)
  expect(await RuntimeEvidencePackageReceipt.countDocuments({ kind: 'PACKAGE' })).toBe(1)
})

packageProofTest('item4 competing identical saves both resolve to exactly one committed package', async () => {
  await seedSaveReadyPackage()
  const frozen = await freeze(), payload = saveInput(frozen)
  const results = await Promise.all([saveEvidencePackage({ ...args, payload }), saveEvidencePackage({ ...args, payload })])
  expect(results[0].receipt.receiptId).toBe(results[1].receipt.receiptId)
  expect(await RuntimeEvidencePackageReceipt.countDocuments({ kind: 'PACKAGE' })).toBe(1)
  expect(await AuditLog.countDocuments({ 'diff.action': 'EVIDENCE_PACKAGE_PACKAGE' })).toBe(1)
  retainProof('package-concurrency', { receipts: results.map(row => row.receipt.receiptId),
    replays: results.map(row => row.replay), packageCount: 1, packageAuditCount: 1 })
})

packageProofTest('item4 wrong membership hash refuses save without writes', async () => {
  await seedSaveReadyPackage()
  const frozen = await freeze(), before = await inventory()
  await expect(saveEvidencePackage({ ...args, payload: { ...saveInput(frozen), expectedMembershipHash: '0'.repeat(64) } }))
    .rejects.toMatchObject({ status: 409, code: 'EVIDENCE_PACKAGE_STALE' })
  expect(await inventory()).toEqual(before)
})

packageProofTest('item4 changed source after freeze refuses stale save without writes', async () => {
  // No qualification precondition here: this case isolates membership currentness.
  await seed({ unassigned: true })
  const frozen = await freeze()
  await RuntimeEvidenceSource.collection.updateOne(scope, { $set: { sourceRef: 'https://changed.invalid/' } })
  const before = await inventory()
  await expect(saveEvidencePackage({ ...args, payload: saveInput(frozen) }))
    .rejects.toMatchObject({ status: 409, code: 'EVIDENCE_PACKAGE_STALE' })
  expect(await inventory()).toEqual(before)
})

packageProofTest('item4 wrong customer and tenant cannot save or read the package', async () => {
  await seedSaveReadyPackage()
  const frozen = await freeze(), payload = saveInput(frozen)
  const saved = await saveEvidencePackage({ ...args, payload }), before = await inventory()
  for (const bound of ['customer', 'tenant']) {
    const wrong = { ...args, scopes: { ...args.scopes, [bound]: { _id: String(new mongoose.Types.ObjectId()) } } }
    await expect(saveEvidencePackage({ ...wrong, payload })).rejects.toMatchObject({ status: 404, code: 'NOT_FOUND' })
    await expect(readSavedEvidencePackage({ ...wrong, receiptId: saved.receipt.receiptId }))
      .rejects.toMatchObject({ status: 404, code: 'NOT_FOUND' })
  }
  expect(await inventory()).toEqual(before)
})

packageProofTest('item4 locked workspace refuses new save but preserves historical read and replay', async () => {
  await seedSaveReadyPackage()
  const frozen = await freeze(), payload = saveInput(frozen)
  const saved = await saveEvidencePackage({ ...args, payload })
  // Declared fixture state, not a workspace lock action or LOCK_RECORD mutation.
  await RuntimeInstance.collection.updateOne({ _id: ids.runtimeInstanceId }, { $set: { status: 'LOCKED' } })
  const before = await inventory()
  await expect(saveEvidencePackage({ ...args, payload: saveInput(frozen) }))
    .rejects.toMatchObject({ status: 409, code: 'EVIDENCE_PACKAGE_LOCKED' })
  expect((await readSavedEvidencePackage({ ...args, receiptId: saved.receipt.receiptId })).receipt).toEqual(saved.receipt)
  expect((await saveEvidencePackage({ ...args, payload })).receipt).toEqual(saved.receipt)
  expect(await inventory()).toEqual(before)
})

// Last named item4 case leaves a positive PACKAGE in the retained isolated database.
packageProofTest('item4 exact qualified package save reopen and separate live read preserve native records and locked canary', async () => {
  await seedSaveReadyPackage()
  const runtime = await RuntimeInstance.findById(ids.runtimeInstanceId).lean()
  const predecessor = { ...runtime, _id: new mongoose.Types.ObjectId(), runtimeInstanceKey: 'locked-predecessor-fixture',
    status: 'LOCKED', stateVersion: `rsv2:${randomUUID()}` }
  await RuntimeInstance.collection.insertOne(predecessor)
  const frozen = await freeze(), before = await inventory()
  const rootBefore = await RuntimeInstance.findById(ids.runtimeInstanceId).lean()
  const receiptsBefore = await RuntimeEvidencePackageReceipt.find({}).lean()
  const saved = await saveEvidencePackage({ ...args, payload: saveInput(frozen) })
  const reopened = await readSavedEvidencePackage({ ...args, receiptId: saved.receipt.receiptId })
  expect(reopened).toEqual(saved)
  expect(saved.receipt).toMatchObject({ kind: 'PACKAGE', currency: 'CURRENT', auditVerified: true,
    body: { contentVersion: 'qualified-evidence-package-content.v2', freezeReceiptId: frozen.receipt.receiptId,
      membershipHash: frozen.receipt.body.membershipHash, completionReceiptId: frozen.receipt.body.completionReceiptId } })
  expect(saved.receipt.body.qualificationLedger).toHaveLength(4)
  expect(saved.receipt.body.qualificationLedger.every(row => row.mappingStatus === 'UNASSIGNED / MAPPING_NOT_ESTABLISHED')).toBe(true)
  const rootAfter = await RuntimeInstance.findById(ids.runtimeInstanceId).lean()
  const unchangedRoot = ({ updatedAt, updatedBy, ...rest }) => rest
  expect(unchangedRoot(rootAfter)).toEqual(unchangedRoot(rootBefore))
  expect(await RuntimeInstance.findById(predecessor._id).lean()).toEqual(predecessor)
  for (const record of receiptsBefore) expect(await RuntimeEvidencePackageReceipt.findById(record._id).lean()).toEqual(record)
  const after = await inventory()
  for (const model of models) {
    if (![RuntimeInstance, RuntimeEvidencePackageReceipt, AuditLog].includes(model)) expect(after[model.collection.name]).toBe(before[model.collection.name])
  }
  retainProof('package-save-reopen', { saved, frozen, before, after, predecessorHash: packageHash(predecessor),
    fixture: 'PREDECLARED_ACCEPTED_NO_ACCEPTANCE_COMMAND', actualVmFHandoff: false })
  if (process.env.QUALIFIED_PACKAGE_LIVE_READER) {
    const directory = process.env.QUALIFIED_PACKAGE_PROOF_DIRECTORY
    if (!directory) throw new Error('Separate reader requires retained proof directory')
    const manifest = { uri: replica.getUri(mongoose.connection.name), uriHash: packageHash(replica.getUri(mongoose.connection.name)),
      database: mongoose.connection.name, scope: Object.fromEntries(Object.entries(scope).map(([name, value]) => [name, String(value)])),
      runtimeInstanceKey: key, receiptId: saved.receipt.receiptId, bodyHash: saved.receipt.bodyHash,
      membershipHash: saved.receipt.body.membershipHash, stateVersion: saved.receipt.basisStateVersion,
      signerKeyId: process.env.AUDIT_SIGNATURE_ACTIVE_KEY_ID, before: after }
    writeFileSync(directory + '/live-reader-input.json', JSON.stringify(manifest, null, 2), { flag: 'wx' })
    const child = spawnSync(process.execPath, [process.env.QUALIFIED_PACKAGE_LIVE_READER], {
      env: process.env, windowsHide: true, encoding: 'utf8', timeout: 25000, killSignal: 'SIGTERM' })
    writeFileSync(directory + '/live-reader-process.json', JSON.stringify({ pid: child.pid, status: child.status,
      signal: child.signal, errorCode: child.error?.code ?? null, stdout: child.stdout, stderr: child.stderr }, null, 2), { flag: 'wx' })
    expect(child.error).toBeUndefined()
    expect(child.signal).toBeNull()
    expect(child.status).toBe(0)
    const independent = JSON.parse(readFileSync(directory + '/live-reader-result.json', 'utf8'))
    expect(independent.status).toBe('PASS')
    expect(independent.receiptId).toBe(saved.receipt.receiptId)
    expect(await inventory()).toEqual(after)
  }
})

const seedPublishedPackage = async () => {
  await seedPackageQualification()
  let runtime = await RuntimeInstance.findById(ids.runtimeInstanceId).lean()
  // Authored control truth is a fixture precondition, independent of the four unassigned passages.
  const detail = { accepted: { content: 'Declared control truth; no support from the unassigned population.',
    truthHash: `sha256:${'c'.repeat(64)}`, acceptedAt: new Date().toISOString(), acceptedBy: String(ids.actorUserId),
    supportingEvidenceRefs: [] }, state: { status: 'ACCEPTED' }, review: { status: 'ACCEPTED' }, generated: { evidenceProjection: { algorithm: 'DECLARED_EMPTY_CONTROL_FIXTURE',
    version: 'fixture.v1', sectionKey: 'control_note', knownSection: true, candidateCount: 4, eligibleAcceptedCount: 4,
    includedCount: 0, included: [], excludedCount: 4, excludedReasonCounts: { UNASSIGNED: 4 }, gaps: [] } } }
  runtime.framework_state.sections = { control_note: detail }
  await RuntimeInstance.collection.updateOne({ _id: ids.runtimeInstanceId }, { $set: { 'framework_state.sections': runtime.framework_state.sections } })
  const rowSet = (record, at) => createRuntimeStateLegacySourceRowSet({ scope: { ...scope, runtimeInstanceKey: key },
    stateVersion: record.stateVersion, migrationReceiptId: ids.migrationReceiptId, migrationTimestamp: at,
    legacyInput: { rawBsonBytes: mongoose.mongo.BSON.serialize(record).length, sections: record.framework_state.sections,
      evidencePack: record.framework_state.evidence_pack, intelligenceGraph: { graphVersion: 'declared-empty-control.v1', nodes: [], edges: [] } } })
  const oldRows = rowSet(runtime, new Date().toISOString())
  const insertNative = async (model, rows, version) => {
    if (rows.length) await model.insertMany(rows.map(row => ({ ...row, current: true })))
    const persisted = await model.collection.find({ ...scope, runtimeInstanceKey: key, stateVersion: version, current: true }).toArray()
    expect(persisted).toHaveLength(rows.length)
    for (const row of persisted) for (const field of ['_id', 'customerId', 'tenantId', 'runtimeInstanceId', 'migrationReceiptId'])
      expect(row[field]).toBeInstanceOf(mongoose.Types.ObjectId)
  }
  for (const [model, name] of [[RuntimeEvidenceObject, 'evidenceObjects'], [RuntimeEvidenceSource, 'evidenceSources'], [RuntimeStateSection, 'sections']]) {
    await model.collection.deleteMany({})
    await insertNative(model, oldRows.rows[name], runtime.stateVersion)
  }
  const preview = await inspectEvidencePackage(args)
  await completeReview({ ...args, payload: { requestKey: randomUUID(), expectedPopulationHash: preview.control.populationHash,
    rationale: 'Declared isolated control truth and qualified population complete; no acceptance operation.', confirm: true } })
  const frozen = await freeze(), saved = await saveEvidencePackage({ ...args, payload: saveInput(frozen) })
  runtime = await RuntimeInstance.findById(ids.runtimeInstanceId).lean()
  const at = new Date(Date.now() + 1).toISOString()
  Object.assign(runtime, { status: 'LOCKED', executionStatus: 'COMPLETE', stateVersion: `rsv2:${randomUUID()}`,
    lockedAt: new Date(at), lockedBy: ids.actorUserId })
  runtime.framework_state.publish = { state: 'PUBLISHED', published: true,
    snapshot: { snapshotId: `fixture-publish-${randomUUID()}`, snapshotHash: 'd'.repeat(64) } }
  runtime.framework_state.lock = { state: 'LOCKED', locked: true, outputEligible: true,
    snapshot: { snapshotId: `fixture-lock-${randomUUID()}`, snapshotHash: 'e'.repeat(64), snapshotAt: at,
      contractVersion: 'runtime-truth-snapshot-v1', actionKey: 'LOCK_RECORD' },
    replayAnchor: { replayAnchorId: `fixture-anchor-${randomUUID()}`, replayAnchorHash: 'f'.repeat(64) },
    outputEligibility: { state: 'OUTPUT_ELIGIBLE', outputEligible: true, canonicalOutputEligible: true,
      anchorEligible: true, intelligenceEligible: true, sectionTruthReady: true } }
  const newRows = rowSet(runtime, at)
  for (const [model, name] of [[RuntimeEvidenceObject, 'evidenceObjects'], [RuntimeEvidenceSource, 'evidenceSources'], [RuntimeStateSection, 'sections']]) {
    await model.collection.updateMany({ current: true }, { $set: { current: false } })
    await insertNative(model, newRows.rows[name], runtime.stateVersion)
  }
  const session = await mongoose.startSession()
  try { await session.withTransaction(async () => {
    const prepared = await prepareRuntimeEvidenceSnapshot({ runtime, session })
    const audit = new AuditLog({ actorUserId: ids.actorUserId, action: 'RUNTIME_ACTION_EXECUTED', resourceType: 'RuntimeInstance',
      resourceId: ids.runtimeInstanceId, scope: { ...scope, runtimeInstanceKey: key }, diff: { actionKey: 'LOCK_RECORD',
        actionedAt: at, evidenceMembershipSnapshot: { ...prepared.pointer, counts: prepared.body.counts } } })
    audit.generateSignature(); await audit.save({ session })
    await persistRuntimeEvidenceSnapshot({ prepared, actorUserId: ids.actorUserId, audit, session })
    runtime.lockedEvidenceSnapshot = prepared.pointer
    await RuntimeInstance.collection.replaceOne({ _id: ids.runtimeInstanceId }, runtime, { session })
  }) } finally { await session.endSession() }
  const frameworkPackage = { _id: ids.packageId, frameworkKey: 'VALUE_NARRATIVE', packageKey: 'fixture-package', version: '1.0.0',
    sections: [{ sectionKey: 'control_note', runtimePath: 'framework_state.sections.control_note', required: true }] }
  const packBinding = { status: 'PROJECTED', mode: 'REGISTRY', requiredPacks: [], activePacks: [] }
  const licenseId = new mongoose.Types.ObjectId()
  await Customer.collection.insertOne({ _id: ids.customerId, name: key, nameNormalized: key,
    topology: 'SINGLE_TENANT', licenseLevelId: licenseId, entitlements: [] })
  await Tenant.collection.insertOne({ _id: ids.tenantId, customerId: ids.customerId, status: 'ENABLED' })
  await LicenseLevel.collection.insertOne({ _id: licenseId, name: key, nameNormalized: key, isActive: true, featureEntitlements: ['VMF'], homeExperience: 'CORE' })
  await FrameworkPackage.collection.insertOne(frameworkPackage)
  const selected = { ...args, scopes: { ...args.scopes, tenant: { ...args.scopes.tenant, customerId: String(ids.customerId) },
    resolvedPermissions: { tenants: [{ customerId: String(ids.customerId), tenantId: String(ids.tenantId), permissions: ['VMF_VIEW'] }] } },
  receiptId: saved.receipt.receiptId }
  const resolveHandoff = options => resolveFrameworkOutcomeStudioHandoff({ ...options, frameworkPackage, packBinding })
  const canonicalRuntime = { ...runtime, framework_state: { ...runtime.framework_state,
    sections: Object.fromEntries((await RuntimeStateSection.find({ ...scope, current: true }).lean()).map(row => [row.sectionKey, row.sectionDetail])),
    evidence_pack: { ...runtime.framework_state.evidence_pack,
      evidenceObjects: await RuntimeEvidenceObject.find({ ...scope, current: true }).lean(),
      sourceRegistry: await RuntimeEvidenceSource.find({ ...scope, current: true }).lean() } } }
  return { selected, runtime, canonicalRuntime, saved, frameworkPackage, packBinding, resolveHandoff }
}

packageProofTest('item4 published lock publish and membership gates refuse without writes', async () => {
  const f = await seedPublishedPackage()
  for (const mutation of [{ $set: { status: 'ACTIVE' } }, { $set: { 'framework_state.publish.published': false, 'framework_state.publish.state': 'DRAFT' } },
    { $unset: { lockedEvidenceSnapshot: '' } }]) {
    await RuntimeInstance.collection.replaceOne({ _id: ids.runtimeInstanceId }, f.runtime)
    await RuntimeInstance.collection.updateOne({ _id: ids.runtimeInstanceId }, mutation)
    const before = await inventory()
    await expect(readPublishedEvidencePackageHandoff(f.selected, { resolveHandoff: f.resolveHandoff })).rejects.toMatchObject({ status: 409 })
    expect(await inventory()).toEqual(before)
  }
})

packageProofTest('item4 published wrong customer and tenant cannot consume a package', async () => {
  const f = await seedPublishedPackage(), before = await inventory()
  for (const bound of ['customer', 'tenant']) await expect(readPublishedEvidencePackageHandoff({ ...f.selected,
    scopes: { ...f.selected.scopes, [bound]: { _id: String(new mongoose.Types.ObjectId()) } } }, { resolveHandoff: f.resolveHandoff }))
    .rejects.toMatchObject({ status: 404 })
  expect(await inventory()).toEqual(before)
})

packageProofTest('item4 published tampered package signature refuses consumption without writes', async () => {
  const f = await seedPublishedPackage()
  await AuditLog.collection.updateOne({ _id: new mongoose.Types.ObjectId(f.saved.receipt.auditId) }, { $set: { signature: 'controlled-invalid' } })
  const before = await inventory()
  await expect(readPublishedEvidencePackageHandoff(f.selected, { resolveHandoff: f.resolveHandoff }))
    .rejects.toMatchObject({ status: 503, code: 'EVIDENCE_PACKAGE_AUDIT_INVALID' })
  expect(await inventory()).toEqual(before)
})

packageProofTest('item4 published changed locked evidence refuses consumption without writes', async () => {
  const f = await seedPublishedPackage()
  await RuntimeEvidenceObject.collection.updateOne({ current: true }, { $set: { extractedFact: 'Controlled material mismatch.' } })
  const before = await inventory()
  await expect(readPublishedEvidencePackageHandoff(f.selected, { resolveHandoff: f.resolveHandoff }))
    .rejects.toMatchObject({ status: 409, code: 'RUNTIME_EVIDENCE_MEMBERSHIP_INVALID' })
  expect(await inventory()).toEqual(before)
})

packageProofTest('item4 published rehashed semantic capsule mismatch is rejected by actual handoff owner', async () => {
  const f = await seedPublishedPackage(), before = await inventory()
  const first = await readPublishedEvidencePackageHandoff(f.selected, { resolveHandoff: f.resolveHandoff })
  expect(validateFrameworkOutcomeStudioHandoff(first.handoff)).toEqual({ valid: true, failures: [] })
  for (const target of ['capsule-deleted', 'capsule-null', 'marker-deleted', 'marker-null']) {
    const changed = JSON.parse(JSON.stringify(first.handoff))
    if (target === 'capsule-deleted') delete changed.qualifiedEvidencePackage
    if (target === 'capsule-null') changed.qualifiedEvidencePackage = null
    if (target === 'marker-deleted') delete changed.currentness.qualifiedEvidencePackageHash
    if (target === 'marker-null') changed.currentness.qualifiedEvidencePackageHash = null
    expect(validateFrameworkOutcomeStudioHandoff(changed)).toMatchObject({ valid: false,
      failures: ['QUALIFIED_PACKAGE_INTEGRITY_INVALID'] })
  }
  const { capsuleHash, ...body } = JSON.parse(JSON.stringify(first.handoff.qualifiedEvidencePackage.capsule))
  body.crosswalk.evidence[0].lockedMaterialHash = '0'.repeat(64)
  const damaged = sealPublishedPackageCapsule(body)
  expect(damaged.capsuleHash).not.toBe(capsuleHash)
  const corruptedOutput = { ...first.handoff, qualifiedEvidencePackage: { ...first.handoff.qualifiedEvidencePackage, capsule: damaged } }
  expect(validateFrameworkOutcomeStudioHandoff(corruptedOutput)).toMatchObject({ valid: false,
    failures: ['QUALIFIED_PACKAGE_INTEGRITY_INVALID'] })
  expect(() => buildFrameworkOutcomeStudioHandoff({ runtimeInstance: f.canonicalRuntime, frameworkPackage: f.frameworkPackage,
    packBinding: f.packBinding, qualifiedEvidencePackage: damaged })).toThrow()
  expect(await inventory()).toEqual(before)
})

packageProofTest('item4 published historical material and wrong receipt refuse without writes', async () => {
  const f = await seedPublishedPackage(), before = await inventory()
  await expect(readPublishedEvidencePackageHandoff({ ...f.selected, receiptId: randomUUID() }, { resolveHandoff: f.resolveHandoff }))
    .rejects.toMatchObject({ status: 404, code: 'EVIDENCE_PACKAGE_NOT_FOUND' })
  expect(await inventory()).toEqual(before)
  const freeze = await RuntimeEvidencePackageReceipt.findOne({ kind: 'FREEZE' }).lean()
  const member = freeze.body.membership.evidence[0]
  await RuntimeEvidenceObject.collection.updateOne({ _id: new mongoose.Types.ObjectId(member.storageId) },
    { $set: { extractedFact: 'Controlled historical-only material mismatch.' } })
  const afterTamper = await inventory()
  await expect(readPublishedEvidencePackageHandoff(f.selected, { resolveHandoff: f.resolveHandoff }))
    .rejects.toMatchObject({ status: 409, code: 'EVIDENCE_PACKAGE_HANDOFF_HISTORICAL_MATERIAL_INVALID' })
  expect(await inventory()).toEqual(afterTamper)
})

packageProofTest('item4 published mounted GET forwards exact scope and refuses shared-user scope and dependency failures', async () => {
  const f = await seedPublishedPackage(), before = await inventory()
  mountedHandoffFixture = f
  const { readEvidencePackageHandoff } = await import('../controllers/evidencePackage.controller.js')
  const { validateEvidencePackageReceiptParams } = await import('../validators/evidencePackage.validator.js')
  const { validateReviewCompletionScope } = await import('../validators/reviewCompletion.validator.js')
  const otherCustomer = String(new mongoose.Types.ObjectId()), otherTenant = String(new mongoose.Types.ObjectId())
  const shared = { ...f.selected.scopes, resolvedPermissions: { tenants: [...f.selected.scopes.resolvedPermissions.tenants,
    { customerId: otherCustomer, tenantId: otherTenant, permissions: ['VMF_VIEW'] }] } }
  const app = express()
  app.use((req, _res, next) => { req.scopes = shared; req.context = { userId: String(ids.actorUserId) }; next() })
  app.get('/:runtimeInstanceId/evidence-package/:receiptId/handoff', validateEvidencePackageReceiptParams,
    validateReviewCompletionScope, readEvidencePackageHandoff)
  app.use((error, _req, res, _next) => res.status(error.status || 500).json({ error: { code: error.code || 'UNEXPECTED' } }))
  const endpoint = `/${key}/evidence-package/${f.saved.receipt.receiptId}/handoff`
  const selected = { customerId: String(ids.customerId), tenantId: String(ids.tenantId) }
  const good = await request(app).get(endpoint).query(selected)
  expect(good.status).toBe(200)
  expect(good.body.data.handoff.qualifiedEvidencePackage.capsule.packageReceipt.receiptId).toBe(f.saved.receipt.receiptId)
  for (const query of [{ ...selected, customerId: otherCustomer }, { ...selected, tenantId: otherTenant }]) {
    const refused = await request(app).get(endpoint).query(query)
    expect(refused.status).toBe(404); expect(refused.body.error.code).toBe('NOT_FOUND')
    expect(refused.body.data).toBeUndefined()
  }
  jest.spyOn(RuntimeInstance, 'findOne').mockImplementationOnce(() => { throw new Error('Controlled mounted dependency failure') })
  const failed = await request(app).get(endpoint).query(selected)
  expect(failed.status).toBe(503); expect(failed.body.error.code).toBe('EVIDENCE_PACKAGE_HANDOFF_UNAVAILABLE')
  expect(failed.body.data).toBeUndefined()
  expect(await inventory()).toEqual(before)
  retainProof('published-http', { success: good.status, wrongCustomer: 404, wrongTenant: 404, rejectedDependency: failed.status,
    boundary: 'Authenticated shared-user scope fixture; permission lookup and registry seams declared. Real controller, validators, service, database and handoff builder.' })
})

packageProofTest('item4 published rejected storage dependency cannot become an empty successful handoff', async () => {
  const f = await seedPublishedPackage(), before = await inventory()
  jest.spyOn(RuntimeEvidencePackageReceipt, 'findOne').mockImplementationOnce(() => { throw new Error('Controlled rejected storage dependency') })
  await expect(readPublishedEvidencePackageHandoff(f.selected, { resolveHandoff: f.resolveHandoff }))
    .rejects.toMatchObject({ status: 503, code: 'EVIDENCE_PACKAGE_HANDOFF_UNAVAILABLE' })
  expect(await inventory()).toEqual(before)
})

packageProofTest('item4 published actual consumer seals unassigned qualified package and independent normal scoped reader reopens it', async () => {
  const f = await seedPublishedPackage(), before = await inventory()
  const first = await readPublishedEvidencePackageHandoff(f.selected, { resolveHandoff: f.resolveHandoff })
  const again = await readPublishedEvidencePackageHandoff(f.selected, { resolveHandoff: f.resolveHandoff })
  expect(again).toEqual(first)
  expect(first.handoff.status).toBe('READY')
  expect(first.handoff.qualifiedEvidencePackage.sectionSupport).toEqual([])
  expect(first.handoff.qualifiedEvidencePackage.capsule.packageReceipt.receiptId).toBe(f.saved.receipt.receiptId)
  expect(first.handoff.currentness.qualifiedEvidencePackageHash).toBe(packageHash(first.handoff.qualifiedEvidencePackage))
  expect(first.handoff.qualifiedEvidencePackage.capsule.packageReceipt.body.qualificationLedger
    .every(row => row.mappingStatus === 'UNASSIGNED / MAPPING_NOT_ESTABLISHED')).toBe(true)
  expect(first.handoff.qualifiedEvidencePackage.capsule.packageReceipt.basisStateVersion).not.toBe(f.runtime.stateVersion)
  const legacy = await f.resolveHandoff({ runtimeInstance: f.canonicalRuntime, scopes: f.selected.scopes })
  for (const field of ['evidenceHash', 'sectionTruthHash', 'eligibilityHash']) expect(first.handoff.currentness[field]).toBe(legacy.handoff.currentness[field])
  expect(first.handoff.currentness.handoffHash).not.toBe(legacy.handoff.currentness.handoffHash)
  expect(await inventory()).toEqual(before)
  retainProof('published-handoff', { packet: first, selected: f.selected, frameworkPackage: f.frameworkPackage,
    packBinding: f.packBinding, before, after: await inventory(), legacyHandoff: legacy.handoff,
    boundary: 'Declared independent published control truth; four passages remain unassigned; no acceptance/lock action command.' })
  if (process.env.PUBLISHED_PACKAGE_LIVE_READER) {
    const child = spawnSync(process.execPath, [process.env.PUBLISHED_PACKAGE_LIVE_READER], { env: process.env,
      windowsHide: true, encoding: 'utf8', timeout: 25000, killSignal: 'SIGTERM' })
    retainProof('published-reader-process', { pid: child.pid, status: child.status, signal: child.signal,
      errorCode: child.error?.code ?? null, stdout: child.stdout, stderr: child.stderr })
    expect(child.error).toBeUndefined(); expect(child.signal).toBeNull(); expect(child.status).toBe(0)
    expect(await inventory()).toEqual(before)
  }
})

test('audit persistence failure rolls back freeze root fence and receipt', async () => {
  await seed()
  const before = await RuntimeInstance.findById(ids.runtimeInstanceId).lean(), payload = await freezeInput()
  jest.spyOn(auditService, 'log').mockRejectedValueOnce(new Error('Synthetic mandatory audit failure'))
  await expect(freezeEvidencePackage({ ...args, payload })).rejects.toMatchObject({ code: 'EVIDENCE_PACKAGE_UNAVAILABLE' })
  expect(await RuntimeEvidencePackageReceipt.countDocuments()).toBe(0)
  expect((await RuntimeInstance.findById(ids.runtimeInstanceId).lean()).updatedAt).toEqual(before.updatedAt)
})
test.each(['section', 'source', 'state'])('stale %s basis refuses freeze without receipt', async kind => {
  await seed()
  const payload = await freezeInput()
  if (kind === 'section') await RuntimeStateSection.collection.updateOne(scope, { $set: { 'sectionDetail.accepted.evidenceRefs': [] } })
  if (kind === 'source') await RuntimeEvidenceSource.collection.updateOne(scope, { $set: { sourceRef: 'https://changed.invalid/' } })
  if (kind === 'state') await RuntimeInstance.collection.updateOne({ _id: ids.runtimeInstanceId }, { $set: { updatedAt: new Date(Date.now() + 100) } })
  await expect(freezeEvidencePackage({ ...args, payload })).rejects.toMatchObject({ code: 'EVIDENCE_PACKAGE_STALE' })
  expect(await RuntimeEvidencePackageReceipt.countDocuments()).toBe(0)
})
test('competing same-key freezes and saves produce one committed receipt per kind', async () => {
  await seed()
  const payload = await freezeInput()
  const outcomes = await Promise.allSettled([freezeEvidencePackage({ ...args, payload }), freezeEvidencePackage({ ...args, payload })])
  const winners = outcomes.filter(row => row.status === 'fulfilled').map(row => row.value)
  expect(winners.length).toBeGreaterThan(0)
  expect(new Set(winners.map(row => row.receipt.receiptId)).size).toBe(1)
  const save = saveInput(winners[0])
  const saved = await Promise.allSettled([saveEvidencePackage({ ...args, payload: save }), saveEvidencePackage({ ...args, payload: save })])
  expect(saved.some(row => row.status === 'fulfilled')).toBe(true)
  expect(await RuntimeEvidencePackageReceipt.countDocuments({ kind: 'FREEZE' })).toBe(1)
  expect(await RuntimeEvidencePackageReceipt.countDocuments({ kind: 'PACKAGE' })).toBe(1)
})
test('later decision/section override makes saved package historical without changing its original body', async () => {
  await seed()
  const frozen = await freeze(), saved = await saveEvidencePackage({ ...args, payload: saveInput(frozen) })
  await RuntimeStateSection.collection.updateOne(scope, { $set: { 'sectionDetail.accepted.evidenceRefs': [] } })
  const reopened = await readSavedEvidencePackage({ ...args, receiptId: saved.receipt.receiptId })
  expect(reopened.receipt.currency).toBe('STALE')
  expect(reopened.receipt.body).toEqual(saved.receipt.body)
  await expect(RuntimeEvidencePackageReceipt.updateOne({ receiptId: saved.receipt.receiptId }, { $set: { bodyHash: 'a'.repeat(64) } }))
    .rejects.toThrow('append-only')
})
test('wrong scope and rejected authority cannot create freeze receipts', async () => {
  await seed()
  const payload = await freezeInput()
  await expect(freezeEvidencePackage({ ...args, payload, scopes: { ...args.scopes, customer: { _id: String(new mongoose.Types.ObjectId()) } } }))
    .rejects.toMatchObject({ status: 404 })
  permitted = false
  await expect(freezeEvidencePackage({ ...args, payload })).rejects.toMatchObject({ status: 403 })
  expect(await RuntimeEvidencePackageReceipt.countDocuments()).toBe(0)
})

test('historical saved package remains inspectable when the current detector population becomes unknown', async () => {
  await seed()
  const frozen = await freeze(), saved = await saveEvidencePackage({ ...args, payload: saveInput(frozen) })
  await RuntimeInstance.collection.updateOne({ _id: ids.runtimeInstanceId }, {
    $unset: { 'framework_state.evidence_pack.discoveryHealth.contradictionCandidates': '' },
  })
  const reopened = await readSavedEvidencePackage({ ...args, receiptId: saved.receipt.receiptId })
  expect(reopened.receipt).toMatchObject({ currency: 'STALE', currentBasisUnavailable: true, auditVerified: true })
  expect(reopened.receipt.body).toEqual(saved.receipt.body)
})

test.each(['FREEZE', 'PACKAGE'])('concurrent section override prevents stale %s commit through the real root write fence', async kind => {
  await seed()
  const frozen = kind === 'PACKAGE' ? await freeze() : null
  const payload = frozen ? saveInput(frozen) : await freezeInput()
  const original = RuntimeInstance.updateOne.bind(RuntimeInstance)
  let overrideCommitted = false
  jest.spyOn(RuntimeInstance, 'updateOne').mockImplementation((filter, update, options) => {
    if (overrideCommitted) return original(filter, update, options)
    overrideCommitted = true
    return (async () => {
      // Synthetic governed-override equivalent: both canonical section and root fence commit together.
      const other = await mongoose.startSession()
      try { await other.withTransaction(async () => {
        await RuntimeStateSection.collection.updateOne(scope, { $set: { 'sectionDetail.accepted.evidenceRefs': [] } }, { session: other })
        await RuntimeInstance.collection.updateOne({ _id: ids.runtimeInstanceId }, {
          $set: { 'framework_state.sections.evidence_register.accepted.evidenceRefs': [], updatedAt: new Date(Date.now() + 100) },
        }, { session: other })
      }) } finally { await other.endSession() }
      return original(filter, update, options)
    })()
  })
  const operation = kind === 'FREEZE' ? freezeEvidencePackage : saveEvidencePackage
  await expect(operation({ ...args, payload })).rejects.toMatchObject({ code: 'EVIDENCE_PACKAGE_STALE' })
  expect(await RuntimeEvidencePackageReceipt.countDocuments({ kind })).toBe(0)
  expect(overrideCommitted).toBe(true)
})

const pendingBatch = async () => {
  await seed()
  await RuntimeReviewCompletion.collection.deleteMany({})
  await AuditLog.collection.deleteMany({})
  await RuntimeEvidenceObject.collection.updateMany(scope, { $set: { reviewStatus: 'PENDING', acceptedBy: '', acceptanceTimestamp: '' } })
  const objects = exact.evidence.map(row => ({ ...row, acceptedBy: '', acceptanceTimestamp: '' }))
  await RuntimeInstance.collection.updateOne({ _id: ids.runtimeInstanceId }, { $set: {
    'framework_state.evidence_pack.evidenceObjects': objects,
    'framework_state.sections.evidence_register.accepted.evidenceRefs': [],
  } })
  await RuntimeStateSection.collection.updateOne(scope, { $set: { 'sectionDetail.accepted.evidenceRefs': [] } })
  const preview = await inspectEvidencePackage(args)
  return { requestKey: randomUUID(), confirm: true, expectedUpdatedAt: preview.control.runtimeUpdatedAt,
    expectedStateVersion: preview.control.stateVersion, expectedPopulationHash: preview.control.populationHash }
}
test('atomic four-item batch persists signed per-item decisions and exact replay with one root rollover', async () => {
  const payload = await pendingBatch()
  const result = await batchReviewEvidence({ ...args, payload })
  expect(result.receipt.body.acceptedIds).toHaveLength(4)
  expect(result.receipt.body.decisionAuditIds).toHaveLength(4)
  const decisions = await AuditLog.find({ 'diff.evidenceDecision': { $exists: true } }).lean()
  expect(decisions).toHaveLength(4)
  expect(new Set(decisions.map(row => row.diff.evidenceDecision.evidenceObjectId)).size).toBe(4)
  expect(await AuditLog.countDocuments({ 'diff.evidenceBatch': { $exists: true } })).toBe(1)
  expect(await RuntimeEvidenceObject.countDocuments({ ...scope, current: true, reviewStatus: 'ACCEPTED' })).toBe(4)
  const root = await RuntimeInstance.findById(ids.runtimeInstanceId).lean()
  expect(root.stateVersion).not.toBe(payload.expectedStateVersion)
  const replay = await batchReviewEvidence({ ...args, payload })
  expect(replay.replay).toBe(true)
  expect(replay.receipt.receiptId).toBe(result.receipt.receiptId)
  expect((await RuntimeInstance.findById(ids.runtimeInstanceId).lean()).stateVersion).toBe(root.stateVersion)
})
test('mandatory per-item audit failure rolls back all batch decisions, root rollover and receipt', async () => {
  const payload = await pendingBatch(), original = auditService.log.bind(auditService)
  jest.spyOn(auditService, 'log').mockImplementation((event, options) => {
    if (event.diff?.evidenceDecision && !event.diff.runtimeStateSource) throw new Error('Synthetic per-item audit failure')
    return original(event, options)
  })
  await expect(batchReviewEvidence({ ...args, payload })).rejects.toThrow('Synthetic per-item audit failure')
  expect(await RuntimeEvidencePackageReceipt.countDocuments()).toBe(0)
  expect(await RuntimeEvidenceObject.countDocuments({ ...scope, current: true, reviewStatus: 'PENDING' })).toBe(4)
  expect((await RuntimeInstance.findById(ids.runtimeInstanceId).lean()).stateVersion).toBe(payload.expectedStateVersion)
  expect(await AuditLog.countDocuments()).toBe(0)
})

test('direct governed evidence mutation rejects absent rejection rationale before persistence', async () => {
  const { reviewRuntimeDiscoveryEvidence } = await import('../services/runtimeStateMutationService.js')
  await expect(reviewRuntimeDiscoveryEvidence({ ...args, evidenceObjectId: exact.evidence[0].evidenceObjectId,
    payload: { expectedUpdatedAt: new Date().toISOString(), reviewStatus: 'REJECTED' } }))
    .rejects.toMatchObject({ code: 'VALIDATION_FAILED', status: 422 })
})

test('postcommit graph finalization failure reports uncertainty and original-key recovery makes no second decision or rollover', async () => {
  const payload = await pendingBatch()
  finalizationStatus = 'PROMOTION_FAILED'
  await expect(batchReviewEvidence({ ...args, payload })).rejects.toMatchObject({ status: 503,
    code: 'EVIDENCE_PACKAGE_FINALIZATION_UNVERIFIED', details: { sourceMutationCommitted: true, requestKey: payload.requestKey } })
  expect(await RuntimeEvidencePackageReceipt.countDocuments({ kind: 'BATCH' })).toBe(1)
  expect(await RuntimeEvidenceObject.countDocuments({ ...scope, current: true, reviewStatus: 'ACCEPTED' })).toBe(4)
  const root = await RuntimeInstance.findById(ids.runtimeInstanceId).lean()
  const recovery = await batchReviewEvidence({ ...args, payload })
  expect(recovery.replay).toBe(true)
  expect((await RuntimeInstance.findById(ids.runtimeInstanceId).lean()).stateVersion).toBe(root.stateVersion)
  expect(await AuditLog.countDocuments({ 'diff.evidenceDecision': { $exists: true } })).toBe(4)
})

test.each(['missing-completion', 'manifest', 'missing-audit', 'audit-signature', 'completion-state'])('saved package refuses broken historical completion chain: %s', async damage => {
  await seed()
  const frozen = await freeze(), saved = await saveEvidencePackage({ ...args, payload: saveInput(frozen) })
  const completion = await RuntimeReviewCompletion.findOne(scope).lean()
  if (damage === 'missing-completion') await RuntimeReviewCompletion.collection.deleteOne({ _id: completion._id })
  if (damage === 'manifest') await RuntimeReviewCompletion.collection.updateOne({ _id: completion._id }, { $set: { 'manifest.policy': 'tampered' } })
  if (damage === 'missing-audit') await AuditLog.collection.deleteOne({ _id: completion.auditId })
  if (damage === 'audit-signature') await AuditLog.collection.updateOne({ _id: completion.auditId }, { $set: { signature: 'tampered' } })
  if (damage === 'completion-state') await RuntimeReviewCompletion.collection.updateOne({ _id: completion._id }, { $set: { observedStateVersion: `rsv2:${randomUUID()}` } })
  const before = await RuntimeEvidencePackageReceipt.countDocuments()
  await expect(readSavedEvidencePackage({ ...args, receiptId: saved.receipt.receiptId }))
    .rejects.toMatchObject({ status: 503, code: 'EVIDENCE_PACKAGE_COMPLETION_INVALID' })
  expect(await RuntimeEvidencePackageReceipt.countDocuments()).toBe(before)
})
test('rejected linked-completion database read cannot become a verified historical receipt', async () => {
  await seed()
  const frozen = await freeze(), saved = await saveEvidencePackage({ ...args, payload: saveInput(frozen) })
  jest.spyOn(RuntimeReviewCompletion, 'findOne').mockImplementationOnce(() => { throw new Error('Synthetic completion storage failure') })
  await expect(readSavedEvidencePackage({ ...args, receiptId: saved.receipt.receiptId }))
    .rejects.toMatchObject({ status: 503, code: 'EVIDENCE_PACKAGE_UNAVAILABLE' })
  expect(await RuntimeEvidencePackageReceipt.countDocuments()).toBe(2)
})

test('ordinary supported-item Reject then Accept preserves absent qualifications and exact support across all four items', async () => {
  const payload = await pendingBatch()
  await batchReviewEvidence({ ...args, payload })
  const { reviewRuntimeDiscoveryEvidence } = await import('../services/runtimeStateMutationService.js')
  const before = await RuntimeInstance.findById(ids.runtimeInstanceId).lean()
  const original = before.framework_state.evidence_pack.evidenceObjects
  const sourceBefore = (await RuntimeEvidenceSource.findOne({ ...scope, current: true }).lean())
  const id = exact.evidence[0].evidenceObjectId
  for (const status of ['REJECTED', 'ACCEPTED']) {
    const current = await RuntimeInstance.findById(ids.runtimeInstanceId).lean()
    await reviewRuntimeDiscoveryEvidence({ ...args, evidenceObjectId: id, payload: {
      expectedUpdatedAt: current.updatedAt.toISOString(), reviewStatus: status,
      ...(status === 'REJECTED' ? { rationale: 'Explicit controlled override to inspect the source qualification boundary.' } : {}),
    } })
  }
  const after = await RuntimeInstance.findById(ids.runtimeInstanceId).lean()
  const rows = after.framework_state.evidence_pack.evidenceObjects
  expect(rows).toHaveLength(4)
  for (const row of rows) {
    const old = original.find(item => item.evidenceObjectId === row.evidenceObjectId)
    expect(row.reviewStatus).toBe('ACCEPTED')
    for (const field of ['confidence', 'currentness', 'scope', 'draftQualification', 'contentHash', 'sourceType',
      'sourceId', 'extractedFact', 'sourceLocation', 'evidenceSupport']) {
      expect(Object.hasOwn(row, field)).toBe(Object.hasOwn(old, field))
      expect(row[field]).toEqual(old[field])
    }
    if (row.evidenceObjectId !== id) {
      expect(row.acceptedBy).toBe(old.acceptedBy)
      expect(row.acceptanceTimestamp).toBe(old.acceptanceTimestamp)
    }
  }
  const sourceAfter = await RuntimeEvidenceSource.findOne({ ...scope, current: true }).lean()
  expect(sourceAfter.contentHash).toBe(sourceBefore.contentHash)
  expect(sourceAfter.sourceCapture).toEqual(sourceBefore.sourceCapture)
  const preview = await inspectEvidencePackage(args).catch(error => {
    throw new Error(`Supported override readback: ${error.code}; ${JSON.stringify(error.details?.snapshotReceipt?.reason || error.details)}`, { cause: error })
  })
  expect(preview.packagePreview.qualificationLedger.every(row => row.certainty === null && row.currentness === null)).toBe(true)
})
