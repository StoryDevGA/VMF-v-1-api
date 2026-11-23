import { randomUUID } from 'node:crypto'
import mongoose from 'mongoose'
import RuntimeEvidenceObject from '../models/RuntimeEvidenceObject.js'
import RuntimeEvidenceSource from '../models/RuntimeEvidenceSource.js'
import RuntimeEvidenceQualificationReceipt from '../models/RuntimeEvidenceQualificationReceipt.js'
import AuditLog from '../models/AuditLog.js'
import auditService from './auditService.js'
import { getRuntimeInstance, assertRuntimePermission } from './runtimeInstanceService.js'
import { isRuntimeLocked, isRuntimeLifecycleTruthImmutable } from './runtimeActionPolicyService.js'
import { createNextRuntimeStateVersion, requireCanonicalRuntimeStateVersion } from './runtimeStateVersionService.js'
import { persistRuntimeEvidenceNeutralQualification } from './runtimeStateMutationService.js'
import { copyControlledReplayIsolationWitness } from './controlledReplayIsolationService.js'
import { assertNeutralQualification, neutralBindingCurrency, neutralMaterial, neutralHash, neutralRequestSchema,
  neutralReceiptBodySchema, neutralScopeSchema, requireNeutral, neutralError,
  NEUTRAL_QUALIFICATION_VERSION, NEUTRAL_RECEIPT_VERSION } from './evidenceNeutralQualificationContract.js'

const MAX_BYTES = 512 * 1024
const bound = value => requireNeutral(Buffer.byteLength(JSON.stringify(value)) <= MAX_BYTES,
  'NEUTRAL_QUALIFICATION_UNAVAILABLE', 503)
const options = deadline => {
  const remaining = deadline - Date.now()
  requireNeutral(remaining > 0, 'NEUTRAL_QUALIFICATION_UNAVAILABLE', 503)
  return { maxTimeMS: Math.min(2000, remaining) }
}
const scoped = runtime => ({ customerId: new mongoose.Types.ObjectId(runtime.customerId),
  tenantId: new mongoose.Types.ObjectId(runtime.tenantId), runtimeInstanceId: new mongoose.Types.ObjectId(runtime._id || runtime.id) })
const editable = runtime => runtime.runtimeType === 'VALUE_NARRATIVE' && runtime.status === 'ACTIVE'
  && !['RUNNING', 'VALIDATING', 'COMPLETE', 'ERROR'].includes(runtime.executionStatus)
  && !isRuntimeLocked({ runtimeInstance: runtime }) && !isRuntimeLifecycleTruthImmutable(runtime.framework_state)
const same = (a, b) => neutralHash(a) === neutralHash(b)
const unavailable = () => neutralError('NEUTRAL_QUALIFICATION_UNAVAILABLE', 503)
const currentQualification = basis => assertNeutralQualification(basis.evidence)
const qualificationHash = value => value ? neutralHash(value) : null
const load = async (args, session, deadline, permission = 'VMF_VIEW') => {
  requireNeutral(mongoose.isValidObjectId(args.scopes?.customer?._id)
    && mongoose.isValidObjectId(args.scopes?.tenant?._id), 'VALIDATION_FAILED', 422)
  const runtime = await getRuntimeInstance({ runtimeInstanceId: args.runtimeInstanceId, scopes: args.scopes,
    customerId: args.scopes.customer._id, tenantId: args.scopes.tenant._id, session,
    maxTimeMS: options(deadline).maxTimeMS, metadataMaxTimeMS: options(deadline).maxTimeMS })
  await assertRuntimePermission({ actorUserId: args.actorUserId, scopes: args.scopes,
    customerId: runtime.customerId, tenantId: runtime.tenantId, permission, session, maxTimeMS: options(deadline).maxTimeMS })
  requireCanonicalRuntimeStateVersion(runtime)
  const pack = runtime.framework_state?.evidence_pack
  const evidence = pack?.evidenceObjects?.filter(row => row.evidenceObjectId === args.evidenceObjectId)
  requireNeutral(evidence?.length === 1, 'NOT_FOUND', 404)
  const sources = pack?.sourceRegistry?.filter(row => row.sourceId === evidence[0].sourceId)
  requireNeutral(sources?.length === 1, 'NEUTRAL_QUALIFICATION_INVALID')
  const scope = neutralScopeSchema.parse({ ...Object.fromEntries(Object.entries(scoped(runtime)).map(([key, value]) => [key, String(value)])),
    runtimeInstanceKey: runtime.runtimeInstanceKey, revisionNumber: runtime.revision?.revisionNumber,
    evidenceObjectId: evidence[0].evidenceObjectId, sourceId: sources[0].sourceId })
  const basis = { runtime, evidence: evidence[0], source: sources[0], scope }
  currentQualification(basis)
  const filter = { ...scoped(runtime), runtimeInstanceKey: runtime.runtimeInstanceKey,
    stateVersion: runtime.stateVersion, current: true }
  // Queries sharing a transaction session are deliberately sequential.
  const nativeEvidence = await RuntimeEvidenceObject.find({ ...filter, evidenceObjectId: args.evidenceObjectId })
    .limit(2).session(session).setOptions(options(deadline)).lean()
  const nativeSources = await RuntimeEvidenceSource.find({ ...filter, sourceId: sources[0].sourceId })
    .limit(2).session(session).setOptions(options(deadline)).lean()
  requireNeutral(nativeEvidence.length === 1 && nativeSources.length === 1
    && [...nativeEvidence, ...nativeSources].every(row => row.sourceStateVersion === runtime.stateVersion
      && /^sha256:[a-f0-9]{64}$/.test(row.sourceHash || '') && mongoose.isValidObjectId(row.migrationReceiptId))
    && same(neutralMaterial(nativeEvidence[0], nativeSources[0]), neutralMaterial(basis.evidence, basis.source))
    && same(assertNeutralQualification(nativeEvidence[0]), currentQualification(basis)), 'NEUTRAL_QUALIFICATION_CONFLICT')
  return basis
}
const receiptFilter = basis => ({ ...scoped(basis.runtime), evidenceObjectId: basis.scope.evidenceObjectId })
const publicReceipt = record => ({ contractVersion: record.contractVersion, receiptId: record.receiptId,
  requestKey: record.requestKey, payloadHash: record.payloadHash, bodyHash: record.bodyHash,
  auditId: String(record.auditId), auditVerified: true, body: record.body })
const signedDiff = record => ({ receiptId: record.receiptId, requestKey: record.requestKey,
  payloadHash: record.payloadHash, bodyHash: record.bodyHash, qualificationHash: record.body.qualificationHash,
  previousQualificationHash: record.body.previousQualificationHash,
  inputStateVersion: record.body.inputStateVersion, outputStateVersion: record.body.outputStateVersion })

// Verify only this bounded window and each requested record's immediate parent.
// A page never claims recursive verification of all historical ancestors.
const verifyWindow = async (basis, records, session, deadline) => {
  requireNeutral(records.length <= 20, 'NEUTRAL_QUALIFICATION_UNAVAILABLE', 503)
  const ids = [...new Set(records.map(row => row.body?.previousReceiptId).filter(Boolean))]
  const missing = ids.filter(id => !records.some(row => row.receiptId === id))
  const parents = missing.length ? await RuntimeEvidenceQualificationReceipt.find({ ...receiptFilter(basis), receiptId: { $in: missing } })
    .limit(20).session(session).setOptions(options(deadline)).lean() : []
  const window = [...records, ...parents]
  requireNeutral(window.length <= 40, 'NEUTRAL_QUALIFICATION_UNAVAILABLE', 503)
  bound(window)
  const audits = window.length ? await AuditLog.find({ _id: { $in: window.map(row => row.auditId) },
    resourceId: scoped(basis.runtime).runtimeInstanceId }).limit(40).session(session).setOptions(options(deadline)).lean() : []
  bound({ records: window, audits })
  for (const row of window) {
    const parsed = neutralReceiptBodySchema.safeParse(row.body)
    const audit = audits.find(item => String(item._id) === String(row.auditId))
    requireNeutral(parsed.success && row.contractVersion === NEUTRAL_RECEIPT_VERSION
      && same(row.body.scope, basis.scope) && row.bodyHash === neutralHash(row.body)
      && row.body.qualificationHash === neutralHash(row.body.qualification)
      && row.receiptId === row.body.qualification.receiptId
      && row.body.qualification.binding.evidenceObjectId === basis.scope.evidenceObjectId
      && row.body.qualification.binding.sourceId === basis.scope.sourceId
      && row.body.inputStateVersion !== row.body.outputStateVersion
      && /^[a-f0-9-]{36}$/.test(row.requestKey) && /^sha256:[a-f0-9]{64}$/.test(row.payloadHash)
      && String(row.actorUserId) === row.body.qualification.authoredBy
      && new Date(row.createdAt).toISOString() === row.body.qualification.authoredAt
      && row.runtimeInstanceKey === basis.runtime.runtimeInstanceKey
      && Object.entries(receiptFilter(basis)).every(([key, value]) => String(row[key]) === String(value))
      && audit && AuditLog.hydrate(audit).verifySignature() && audit.signatureVersion === row.auditSignatureVersion
      && audit.action === auditService.AUDIT_ACTIONS.RUNTIME_STATE_MUTATED
      && audit.resourceType === auditService.RESOURCE_TYPES.RuntimeInstance
      && String(audit.actorUserId) === String(row.actorUserId)
      && Object.entries(scoped(basis.runtime)).every(([key, value]) => String(audit.scope?.[key]) === String(value))
      && audit.scope?.runtimeInstanceKey === basis.runtime.runtimeInstanceKey
      && audit.diff?.runtimePath === 'framework_state.evidence_pack.evidenceObjects'
      && same(audit.diff?.neutralQualification, signedDiff(row))
      && same(audit.diff?.nextValue, row.body.qualification), 'NEUTRAL_QUALIFICATION_UNAVAILABLE', 503)
  }
  for (const row of records) {
    const previousId = row.body.previousReceiptId
    const parent = window.find(item => item.receiptId === previousId)
    const audit = audits.find(item => String(item._id) === String(row.auditId))
    requireNeutral(previousId ? parent && parent.receiptId !== row.receiptId
      && row.body.previousQualificationHash === parent.body.qualificationHash
      && same(audit.diff.previousValue, parent.body.qualification)
      : row.body.previousQualificationHash === null && audit.diff.previousValue === null,
    'NEUTRAL_QUALIFICATION_UNAVAILABLE', 503)
  }
  return records
}
const readRecord = async (basis, query, session, deadline) => {
  const row = await RuntimeEvidenceQualificationReceipt.findOne({ ...receiptFilter(basis), ...query })
    .session(session).setOptions(options(deadline)).lean()
  if (row) await verifyWindow(basis, [row], session, deadline)
  return row
}
const control = basis => ({ stateVersion: basis.runtime.stateVersion,
  updatedAt: new Date(basis.runtime.updatedAt).toISOString(), ...neutralMaterial(basis.evidence, basis.source) })

// Package assembly shares the caller's scoped snapshot and the existing receipt verifier.
// This is a read, not qualification authorship or a second transaction.
export const readPackageNeutralQualification = async ({ runtime, evidence, source, session, deadline }) => {
  const qualification = assertNeutralQualification(evidence)
  if (!qualification) return null
  const scope = neutralScopeSchema.parse({
    ...Object.fromEntries(Object.entries(scoped(runtime)).map(([key, value]) => [key, String(value)])),
    runtimeInstanceKey: runtime.runtimeInstanceKey, revisionNumber: runtime.revision?.revisionNumber,
    evidenceObjectId: evidence.evidenceObjectId, sourceId: source.sourceId,
  })
  const basis = { runtime, evidence, source, scope }
  const record = await readRecord(basis, { receiptId: qualification.receiptId }, session, deadline)
  requireNeutral(record && same(record.body.qualification, qualification), 'NEUTRAL_QUALIFICATION_UNAVAILABLE', 503)
  return { qualification, bindingCurrency: neutralBindingCurrency(qualification, evidence, source), receipt: publicReceipt(record) }
}
const result = (basis, record, replay = false) => {
  const qualification = record.body.qualification
  const value = { scope: basis.scope, control: control(basis), qualification,
    qualificationHash: record.body.qualificationHash,
    bindingCurrency: neutralBindingCurrency(qualification, basis.evidence, basis.source),
    receipt: publicReceipt(record), receiptCurrency: currentQualification(basis)?.receiptId === record.receiptId ? 'CURRENT' : 'HISTORICAL', replay }
  bound(value)
  return value
}
const safe = async operation => {
  try { return await operation() } catch (error) {
    if (error.status >= 400 && error.status < 500) throw error
    if (error.code === 'NEUTRAL_QUALIFICATION_FINALIZATION_UNVERIFIED') throw error
    throw unavailable()
  }
}
const readTransaction = operation => safe(async () => {
  const session = await mongoose.startSession(), deadline = Date.now() + 4000
  let value
  try {
    await session.withTransaction(async () => { value = await operation(session, deadline); options(deadline) }, {
      readConcern: { level: 'snapshot' }, writeConcern: { w: 'majority' }, timeoutMS: 4000, maxCommitTimeMS: 2000,
    })
  } finally { await session.endSession() }
  return value
})
export const readNeutralQualification = args => readTransaction(async (session, deadline) => {
  const basis = await load(args, session, deadline)
  let canWrite = false
  try {
    await assertRuntimePermission({ actorUserId: args.actorUserId, scopes: args.scopes,
      customerId: basis.runtime.customerId, tenantId: basis.runtime.tenantId, permission: 'VMF_UPDATE', session,
      maxTimeMS: options(deadline).maxTimeMS })
    canWrite = editable(basis.runtime)
  } catch (error) { if (error.status !== 403) throw error }
  const qualification = currentQualification(basis)
  const record = qualification ? await readRecord(basis, { receiptId: qualification.receiptId }, session, deadline) : null
  requireNeutral(!qualification || record && same(record.body.qualification, qualification), 'NEUTRAL_QUALIFICATION_UNAVAILABLE', 503)
  const value = { scope: basis.scope, control: control(basis), canWrite, qualification,
    qualificationHash: qualificationHash(qualification),
    bindingCurrency: neutralBindingCurrency(qualification, basis.evidence, basis.source), latestReceipt: record ? publicReceipt(record) : null }
  bound(value)
  return value
})
export const readNeutralQualificationReceipt = args => readTransaction(async (session, deadline) => {
  const basis = await load(args, session, deadline)
  const record = await readRecord(basis, args.receiptId ? { receiptId: args.receiptId }
    : { requestKey: args.requestKey, actorUserId: args.actorUserId }, session, deadline)
  requireNeutral(record, 'NOT_FOUND', 404)
  return result(basis, record)
})
const ensureIndexes = async deadline => {
  const actual = await RuntimeEvidenceQualificationReceipt.collection.listIndexes(options(deadline)).toArray()
  for (const [keys, config] of RuntimeEvidenceQualificationReceipt.schema.indexes()) {
    requireNeutral(actual.some(index => index.name === config.name && JSON.stringify(index.key) === JSON.stringify(keys)
      && Boolean(index.unique) === Boolean(config.unique) && !index.partialFilterExpression && !index.sparse
      && !index.collation && !index.hidden && index.expireAfterSeconds === undefined), 'NEUTRAL_QUALIFICATION_UNAVAILABLE', 503)
  }
}
export const readNeutralQualificationHistory = args => readTransaction(async (session, deadline) => {
  const basis = await load(args, session, deadline)
  await ensureIndexes(deadline)
  const { limit = 20, cursor } = args.pagination || {}
  let last = null
  if (cursor) {
    try { last = JSON.parse(Buffer.from(cursor, 'base64url').toString()) } catch { throw neutralError('VALIDATION_FAILED', 422) }
    requireNeutral(last && Object.keys(last).length === 2 && typeof last.createdAt === 'string'
      && Number.isFinite(Date.parse(last.createdAt)) && new Date(last.createdAt).toISOString() === last.createdAt
      && /^[a-f0-9-]{36}$/.test(last.receiptId), 'VALIDATION_FAILED', 422)
  }
  const rows = await RuntimeEvidenceQualificationReceipt.find({ ...receiptFilter(basis), ...(last ? { $or: [
    { createdAt: { $lt: new Date(last.createdAt) } }, { createdAt: new Date(last.createdAt), receiptId: { $lt: last.receiptId } },
  ] } : {}) }).sort({ createdAt: -1, receiptId: -1 }).limit(limit).session(session).setOptions(options(deadline)).lean()
  await verifyWindow(basis, rows, session, deadline)
  const tail = rows.at(-1)
  const nextCursor = rows.length === limit ? Buffer.from(JSON.stringify({ createdAt: new Date(tail.createdAt).toISOString(), receiptId: tail.receiptId })).toString('base64url') : null
  const value = { scope: basis.scope, items: rows.map(publicReceipt), nextCursor }
  bound(value)
  return value
})
export const saveNeutralQualification = args => safe(async () => {
  const parsed = neutralRequestSchema.safeParse(args.payload)
  requireNeutral(parsed.success, 'VALIDATION_FAILED', 422)
  const payload = parsed.data, payloadHash = neutralHash({ actorUserId: String(args.actorUserId), payload })
  // This read-only authenticated replay also works when the runtime later locks.
  const preflight = await readTransaction(async (session, deadline) => {
    const basis = await load(args, session, deadline, 'VMF_UPDATE')
    const record = await readRecord(basis, { requestKey: payload.requestKey }, session, deadline)
    if (record) requireNeutral(record.payloadHash === payloadHash && String(record.actorUserId) === String(args.actorUserId))
    return { basis, record }
  })
  if (preflight.record) return result(preflight.basis, preflight.record, true)
  const basis = preflight.basis, previous = currentQualification(basis)
  requireNeutral(editable(basis.runtime), 'NEUTRAL_QUALIFICATION_CONFLICT')
  const expected = fresh => requireNeutral(fresh.runtime.stateVersion === payload.expectedStateVersion
    && new Date(fresh.runtime.updatedAt).toISOString() === payload.expectedUpdatedAt
    && same(neutralMaterial(fresh.evidence, fresh.source), {
      evidenceFingerprint: payload.expectedEvidenceFingerprint, sourceFingerprint: payload.expectedSourceFingerprint })
    && qualificationHash(currentQualification(fresh)) === payload.expectedQualificationHash)
  expected(basis)
  const receiptId = randomUUID(), authoredAt = new Date().toISOString()
  const qualification = { contractVersion: NEUTRAL_QUALIFICATION_VERSION, receiptId, authoredBy: String(args.actorUserId), authoredAt,
    binding: { evidenceObjectId: basis.scope.evidenceObjectId, sourceId: basis.scope.sourceId, ...neutralMaterial(basis.evidence, basis.source) }, facts: payload.facts }
  const body = { operation: 'RECORD_NEUTRAL_QUALIFICATION', scope: basis.scope,
    inputStateVersion: basis.runtime.stateVersion, outputStateVersion: createNextRuntimeStateVersion(basis.runtime.stateVersion),
    qualificationHash: neutralHash(qualification), previousQualificationHash: qualificationHash(previous),
    previousReceiptId: previous?.receiptId ?? null, qualification, rationale: payload.rationale }
  const record = { ...receiptFilter(basis), runtimeInstanceKey: basis.runtime.runtimeInstanceKey,
    contractVersion: NEUTRAL_RECEIPT_VERSION, receiptId, requestKey: payload.requestKey, payloadHash,
    bodyHash: neutralHash(body), body, actorUserId: args.actorUserId, createdAt: new Date(authoredAt) }
  let saved
  const deadline = Date.now() + 12000
  await ensureIndexes(deadline)
  // The public runtime has text IDs; internal persistence also uses raw Mongo
  // reads, which need native IDs. Scope was validated and authorised by load().
  // Keep the public receipt/hash representation and private isolation witness.
  const persistenceRuntime = copyControlledReplayIsolationWitness(basis.runtime, { ...basis.runtime,
    _id: new mongoose.Types.ObjectId(basis.scope.runtimeInstanceId),
    customerId: new mongoose.Types.ObjectId(basis.scope.customerId),
    tenantId: new mongoose.Types.ObjectId(basis.scope.tenantId) })
  const outcome = await persistRuntimeEvidenceNeutralQualification({ runtime: persistenceRuntime,
    outputStateVersion: body.outputStateVersion,
    evidenceObjectId: args.evidenceObjectId, qualification, actorUserId: args.actorUserId,
    auditRequest: args.auditRequest, payload, additionalDiff: { neutralQualification: signedDiff(record) },
    receiptTransaction: { requestKey: payload.requestKey, receiptId: () => receiptId,
      failureCode: 'NEUTRAL_QUALIFICATION_FINALIZATION_UNVERIFIED',
      before: async session => {
        const fresh = await load(args, session, deadline, 'VMF_UPDATE')
        const replay = await readRecord(fresh, { requestKey: payload.requestKey }, session, deadline)
        if (replay) {
          requireNeutral(replay.payloadHash === payloadHash && String(replay.actorUserId) === String(args.actorUserId))
          return result(fresh, replay, true)
        }
        requireNeutral(editable(fresh.runtime))
        expected(fresh)
        if (previous) {
          const prior = await readRecord(fresh, { receiptId: previous.receiptId }, session, deadline)
          requireNeutral(prior && same(prior.body.qualification, previous), 'NEUTRAL_QUALIFICATION_UNAVAILABLE', 503)
        }
        return null
      },
      after: async (session, updatedRuntime, audit) => {
        requireNeutral(updatedRuntime.stateVersion === body.outputStateVersion && audit?._id,
          'NEUTRAL_QUALIFICATION_UNAVAILABLE', 503)
        const [created] = await RuntimeEvidenceQualificationReceipt.create([{ ...record, auditId: audit._id,
          auditSignatureVersion: audit.signatureVersion }], { session })
        saved = created.toObject()
        await verifyWindow({ ...basis, runtime: updatedRuntime }, [saved], session, deadline)
      },
    } })
  if (outcome.replayedReceipt) return outcome.replayedReceipt
  // Reopen through the same authenticated, signature-verifying native reader.
  try { return await readNeutralQualificationReceipt({ ...args, receiptId: saved.receiptId }) }
  catch {
    const error = neutralError('NEUTRAL_QUALIFICATION_FINALIZATION_UNVERIFIED', 503)
    error.details = { sourceMutationCommitted: true, requestKey: payload.requestKey, receiptId: saved.receiptId }
    throw error
  }
})
