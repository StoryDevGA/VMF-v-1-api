import mongoose from 'mongoose'
import { randomUUID } from 'node:crypto'
import Content from '../models/EvidenceOriginalContent.js'
import Chunk from '../models/EvidenceOriginalChunk.js'
import Receipt from '../models/EvidenceOriginalRequestReceipt.js'
import RuntimeInstance from '../models/RuntimeInstance.js'
import NativeSource from '../models/RuntimeEvidenceSource.js'
import NativeEvidence from '../models/RuntimeEvidenceObject.js'
import AuditLog from '../models/AuditLog.js'
import auditService from './auditService.js'
import { getRuntimeInstance, assertRuntimePermission } from './runtimeInstanceService.js'
import { resolveOriginalFixturePolicy, resolveCustomerOriginalPolicy } from '../config/evidenceOriginalContentPolicy.js'
import { projectCustomerSuppliedResearch } from './customerSuppliedResearchContract.js'
import { readAcquiredWebsiteOriginal, readAcquiredDocumentOriginal, ordinaryWebsiteCaptureText, readCustomerReportCitations } from './discoveryIntelligenceService.js'
import { assertOriginalContentReference, originalByteHash, originalHash, originalIdentity, originalSourceLocator,
  decodeOriginalInput, originalError, requireOriginal, ORIGINAL_CHUNK_BYTES, ORIGINAL_MAX_BYTES } from './evidenceOriginalContentContract.js'

const options = { readConcern: { level: 'snapshot' }, writeConcern: { w: 'majority' }, timeoutMS: 12000, maxCommitTimeMS: 2000 }
const oid = value => new mongoose.Types.ObjectId(value)
const scopeFor = runtime => ({ customerId: oid(runtime.customerId), tenantId: oid(runtime.tenantId), runtimeInstanceId: oid(runtime.id || runtime._id) })
const transaction = async work => {
  requireOriginal(mongoose.connection.readyState === 1, 'STORAGE_UNAVAILABLE', 503)
  const session = await mongoose.startSession()
  try { return await session.withTransaction(() => work(session), options) }
  catch (error) { if (error.status && error.code) throw error; throw originalError('UNCONFIRMED', 503) }
  finally { await session.endSession() }
}
export const requireOriginalContentIndexes = async () => {
  for (const [model, required] of [[Content, 'unique_evidence_original_identity'], [Content, 'unique_scoped_original_source'],
    [Chunk, 'unique_scoped_original_chunk'], [Receipt, 'unique_scoped_original_request'], [Receipt, 'unique_original_request_receipt']]) {
    let indexes
    try { indexes = await model.collection.listIndexes({ maxTimeMS: 2000 }).toArray() } catch { throw originalError('INDEX_REQUIRED', 503) }
    const expected = model.schema.indexes().find(([, spec]) => spec.name === required)
    requireOriginal(indexes.some(index => index.name === required && index.unique === true
      && JSON.stringify(index.key) === JSON.stringify(expected[0])), 'INDEX_REQUIRED', 503)
  }
}
const load = async (args, session, permission) => {
  const runtime = await getRuntimeInstance({ scopes: args.scopes, runtimeInstanceId: args.runtimeInstanceId,
    customerId: args.scopes?.customer?._id, tenantId: args.scopes?.tenant?._id,
    maxTimeMS: 2000, metadataMaxTimeMS: 2000, session })
  await assertRuntimePermission({ actorUserId: args.actorUserId, scopes: args.scopes,
    customerId: runtime.customerId, tenantId: runtime.tenantId, permission, session, maxTimeMS: 2000 })
  args.originalResolvedRuntime = runtime
  return runtime
}
const sourceFor = (runtime, sourceId) => {
  const rows = runtime.framework_state?.evidence_pack?.sourceRegistry?.filter(row => row.sourceId === sourceId)
  requireOriginal(rows?.length === 1, 'SOURCE_MISSING', 404)
  return rows[0]
}
const bindingFor = (runtime, source) => ({ ...Object.fromEntries(Object.entries(scopeFor(runtime)).map(([key, value]) => [key, String(value)])),
  runtimeInstanceKey: runtime.runtimeInstanceKey, revisionNumber: runtime.revision?.revisionNumber,
  sourceId: source.sourceId, sourceContentHash: source.contentHash ?? null, sourceLocator: originalSourceLocator(source) })
const assertAcquiredSource = (source, expected, sourceType = 'WEBSITE') => {
  if (!expected) return
  requireOriginal(source.sourceType === sourceType && originalHash({ sourceId: source.sourceId,
    contentHash: source.contentHash, locator: originalSourceLocator(source), sourceCapture: source.sourceCapture,
    ...projectCustomerSuppliedResearch(source) })
    === originalHash(expected), 'ACQUISITION_BINDING_INVALID')
}
const policyFor = async (args, ref, action, session = null) => {
  const source = sourceFor(args.originalResolvedRuntime, args.sourceId)
  if (ref.policy?.customerSuppliedResearch || Object.hasOwn(source, 'customerSuppliedResearch')) {
    const policy = resolveCustomerOriginalPolicy({ ref, source, action, actorUserId: args.actorUserId,
      acquiredDocumentBinding: args.acquiredDocumentBinding })
    const { readCustomerSuppliedCaptureRun } = await import('./acquisitionRunService.js')
    await readCustomerSuppliedCaptureRun({ runtime: args.originalResolvedRuntime, actorUserId: args.actorUserId,
      scopes: args.scopes, source, permission: action === 'read' ? 'VMF_VIEW' : 'VMF_UPDATE', session })
    return policy
  }
  if (ref.policy?.webResearch || args.webResearchOriginal) {
    const { resolveWebResearchOriginalPolicy } = await import('./webResearchOriginalService.js')
    return resolveWebResearchOriginalPolicy({ args, ref, action, session })
  }
  if (ref.policy?.nativeResearch || args.nativePublicResearch) {
    const { resolveNativeOriginalPolicy } = await import('./publicResearchOriginalRetentionService.js')
    return resolveNativeOriginalPolicy({ args, ref, action, session })
  }
  const policy = resolveOriginalFixturePolicy({ actorUserId: args.actorUserId, binding: ref.binding, inputKind: ref.inputKind, byteHash: ref.byteHash })
  requireOriginal(policy.profile[action] === true, action === 'retain' ? 'RETENTION_DENIED' : 'ACCESS_DENIED', 403)
  return policy
}
const signed = async (args, runtime, action, diff, session) => {
  const audit = await auditService.log({ actorUserId: args.actorUserId, action, resourceType: auditService.RESOURCE_TYPES.RuntimeInstance,
    resourceId: runtime.id || runtime._id, scope: { ...scopeFor(runtime), runtimeInstanceKey: runtime.runtimeInstanceKey },
    requestId: args.auditRequest?.requestId, diff }, { session, throwOnError: true })
  requireOriginal(audit?._id && audit.signature && audit.verifySignature(), 'AUDIT_UNAVAILABLE', 503)
  return audit
}
const guarded = async (args, work) => {
  try { return await work() }
  catch (error) {
    if (error.details?.sourceMutationCommitted || error.details?.originalOperationCommitted) throw error
    if (!mongoose.isValidObjectId(args.actorUserId)) throw error
    try {
      await transaction(async session => {
        const audit = await auditService.log({ actorUserId: args.actorUserId, action: auditService.AUDIT_ACTIONS.ACCESS_DENIED,
          resourceType: args.originalResolvedRuntime ? auditService.RESOURCE_TYPES.RuntimeInstance : auditService.RESOURCE_TYPES.User,
          resourceId: args.originalResolvedRuntime ? args.originalResolvedRuntime.id || args.originalResolvedRuntime._id : args.actorUserId,
          ...(args.originalResolvedRuntime ? { scope: { ...scopeFor(args.originalResolvedRuntime), runtimeInstanceKey: args.originalResolvedRuntime.runtimeInstanceKey } } : {}),
          diff: { operation: 'EVIDENCE_ORIGINAL_ACCESS_DENIED', sourceId: String(args.sourceId || '').slice(0, 240),
            scopeVerification: args.originalResolvedRuntime ? 'RESOLVED_AUTHORIZED_RUNTIME' : 'REQUESTED_UNVERIFIED',
            requestedRuntime: String(args.runtimeInstanceId || '').slice(0, 160),
            referenceHash: args.originalResolvedReference ? originalHash(args.originalResolvedReference) : null,
            policyHash: args.originalResolvedReference?.policy?.policyHash ?? null,
            declaredPurpose: typeof args.purpose === 'string' ? args.purpose.slice(0, 1000) : null,
            outcome: 'DENIED_OR_UNAVAILABLE', serverDate: new Date().toISOString(),
            reason: /^EVIDENCE_ORIGINAL_[A-Z_]+$/.test(error.code || '') ? error.code : 'OWNER_REFUSED' },
        }, { session, throwOnError: true })
        requireOriginal(audit?._id && audit.verifySignature(), 'AUDIT_UNAVAILABLE', 503)
      })
    } catch { throw originalError('DENIAL_UNCONFIRMED', 503) }
    throw error
  }
}
const verifyMetadata = (record, scope, { eligibility = true } = {}) => {
  requireOriginal(record, 'NOT_AVAILABLE', 404)
  const ref = assertOriginalContentReference(record.reference, { scope })
  requireOriginal(record.originalId === ref.originalId && record.referenceHash === originalHash(ref)
    && record.chunkCount === Math.ceil(ref.byteLength / ORIGINAL_CHUNK_BYTES)
    && new Date(record.retentionDeadline).getTime() === Date.parse(ref.acquiredAt) + 30 * 86400000
    && (!eligibility || (record.deletionState === 'RETAINED' && record.controlVersion === 0)), 'METADATA_INVALID', 503)
  return ref
}
const verifySourceBinding = async (runtime, sourceId, ref, session) => {
  const source = sourceFor(runtime, sourceId)
  assertOriginalContentReference(ref, { source, scope: bindingFor(runtime, source) })
  requireOriginal(originalHash(source.originalContentRef) === originalHash(ref), 'SOURCE_BINDING_INVALID', 503)
  const native = await NativeSource.find({ ...scopeFor(runtime), sourceId, current: true }).limit(2).session(session).lean()
  requireOriginal(native.length === 1, 'SOURCE_BINDING_INVALID', 503)
  requireOriginal(native[0].stateVersion === runtime.stateVersion && native[0].sourceStateVersion === runtime.stateVersion,
    'SOURCE_BINDING_INVALID', 503)
  assertOriginalContentReference(ref, { source: native[0], scope: bindingFor(runtime, source) })
  requireOriginal(originalHash(native[0].originalContentRef) === originalHash(ref), 'SOURCE_BINDING_INVALID', 503)
}
const verifyAudit = async (auditId, runtime, ref, session, action) => {
  const audit = await AuditLog.findOne({ _id: auditId, resourceId: runtime.id || runtime._id }).session(session).maxTimeMS(2000)
  requireOriginal(audit && audit.action === action && audit.verifySignature()
    && audit.diff?.originalId === ref.originalId && audit.diff?.referenceHash === originalHash(ref)
    && Object.entries(scopeFor(runtime)).every(([key, value]) => String(audit.scope?.[key]) === String(value)), 'RECEIPT_INVALID', 503)
  return audit
}
const verifyReceipt = async (receipt, runtime, args, session) => {
  const ref = assertOriginalContentReference(receipt.reference, { scope: { ...scopeFor(runtime), runtimeInstanceKey: runtime.runtimeInstanceKey,
    revisionNumber: runtime.revision?.revisionNumber } })
  requireOriginal(receipt.referenceHash === originalHash(ref) && receipt.sourceId === args.sourceId
    && String(receipt.actorUserId) === String(args.actorUserId), 'RECEIPT_INVALID', 503)
  await verifySourceBinding(runtime, args.sourceId, ref, session)
  const audit = await verifyAudit(receipt.auditId, runtime, ref, session, auditService.AUDIT_ACTIONS.EVIDENCE_ORIGINAL_CAPTURED)
  for (const key of ['receiptId', 'requestKey', 'payloadHash', 'observedStateVersion', 'outputStateVersion', 'disposition']) {
    requireOriginal(audit.diff?.[key] === receipt[key], 'RECEIPT_INVALID', 503)
  }
  requireOriginal(String(audit.actorUserId) === String(receipt.actorUserId), 'RECEIPT_INVALID', 503)
  const record = await Content.findOne({ ...scopeFor(runtime), sourceId: args.sourceId, originalId: ref.originalId }).session(session).lean()
  requireOriginal(originalHash(verifyMetadata(record, ref.binding)) === originalHash(ref), 'RECEIPT_INVALID', 503)
  const capture = await verifyAudit(record.captureAuditId, runtime, ref, session, auditService.AUDIT_ACTIONS.EVIDENCE_ORIGINAL_CAPTURED)
  requireOriginal(String(capture.actorUserId) === String(record.createdBy)
    && capture.diff?.disposition === 'ATTACHED_ORIGINAL' && capture.diff?.outputStateVersion === record.attachedStateVersion
    && String(capture.diff?.rootSaveAuditId) === String(record.rootSaveAuditId)
    && (capture.diff?.previousOriginalId ?? null) === (record.previousOriginalId ?? null), 'RECEIPT_INVALID', 503)
  const initial = await Receipt.findOne({ ...scopeFor(runtime), sourceId: args.sourceId,
    receiptId: capture.diff?.receiptId, auditId: record.captureAuditId }).session(session).lean()
  requireOriginal(initial && originalHash(initial.reference) === originalHash(ref)
    && String(initial.actorUserId) === String(record.createdBy)
    && String(initial.rootSaveAuditId) === String(record.rootSaveAuditId), 'RECEIPT_INVALID', 503)
  for (const key of ['receiptId', 'requestKey', 'payloadHash', 'observedStateVersion', 'outputStateVersion', 'disposition']) {
    requireOriginal(capture.diff?.[key] === initial[key], 'RECEIPT_INVALID', 503)
  }
  const rootAudit = await AuditLog.findOne({ _id: record.rootSaveAuditId, resourceId: runtime.id || runtime._id }).session(session)
  requireOriginal(rootAudit?.action === auditService.AUDIT_ACTIONS.RUNTIME_STATE_MUTATED && rootAudit.verifySignature()
    && rootAudit.diff?.originalContent?.originalId === ref.originalId
    && rootAudit.diff?.originalContent?.sourceId === ref.binding.sourceId
    && rootAudit.diff?.originalContent?.byteHash === ref.byteHash
    && String(rootAudit.actorUserId) === String(record.createdBy)
    && Object.entries(scopeFor(runtime)).every(([key, value]) => String(rootAudit.scope?.[key]) === String(value)), 'RECEIPT_INVALID', 503)
  await readBytes(record, session)
  return ref
}
const publicReceipt = (receipt, replay) => ({ receiptId: receipt.receiptId, requestKey: receipt.requestKey, replay,
  disposition: receipt.disposition, originalContentRef: receipt.reference, observedStateVersion: receipt.observedStateVersion,
  outputStateVersion: receipt.outputStateVersion, auditId: String(receipt.auditId), rootSaveAuditId: receipt.rootSaveAuditId ? String(receipt.rootSaveAuditId) : null })
const readBytes = async (record, session) => {
  const chunks = await Chunk.find({ customerId: record.customerId, tenantId: record.tenantId, runtimeInstanceId: record.runtimeInstanceId,
    sourceId: record.sourceId, originalId: record.originalId }).select('+bytes').sort({ chunkIndex: 1 }).limit(161).session(session).maxTimeMS(2000)
  requireOriginal(chunks.length === record.chunkCount, 'CHUNKS_INVALID', 503)
  const buffers = chunks.map((chunk, index) => {
    requireOriginal(chunk.chunkIndex === index && Buffer.isBuffer(chunk.bytes) && chunk.byteLength === chunk.bytes.length
      && chunk.byteLength <= ORIGINAL_CHUNK_BYTES && originalByteHash(chunk.bytes) === chunk.byteHash, 'CHUNKS_INVALID', 503)
    return Buffer.from(chunk.bytes)
  })
  const buffer = Buffer.concat(buffers)
  requireOriginal(buffer.length === record.reference.byteLength && originalByteHash(buffer) === record.reference.byteHash, 'BYTES_INVALID', 503)
  return buffer
}

export const captureAcquiredWebsiteOriginalContent = args => {
  const original = readAcquiredWebsiteOriginal(args.acquisition)
  requireOriginal(args.sourceId === original.binding.sourceId, 'ACQUISITION_BINDING_INVALID')
  return captureEvidenceOriginalContent({ ...args, acquiredWebsiteBinding: original.binding,
    payload: { ...args.payload, input: { kind: 'PUBLIC_URL', contentBase64: original.bytes.toString('base64') } } })
}

export const captureAcquiredDocumentOriginalContent = args => {
  const original = readAcquiredDocumentOriginal(args.acquisition)
  requireOriginal(args.sourceId === original.binding.sourceId, 'ACQUISITION_BINDING_INVALID')
  requireOriginal(original.bytes.length > 0 && original.bytes.length <= ORIGINAL_MAX_BYTES, 'SIZE_INVALID', 422)
  return persistEvidenceOriginal({ ...args, acquiredDocumentBinding: original.binding }, {
    inputKind: original.binding.customerSuppliedResearch?.delivery ? 'PUBLIC_URL' : 'UPLOADED_FILE',
    bytes: original.bytes, byteLength: original.bytes.length, byteHash: original.binding.contentHash, parent: null,
  })
}

export const captureEvidenceOriginalContent = args => persistEvidenceOriginal(args)

const persistEvidenceOriginal = (args, acquiredInput) => guarded(args, async () => {
  await requireOriginalContentIndexes()
  const input = acquiredInput ?? decodeOriginalInput(args.payload.input), runtime = await load(args, null, 'VMF_UPDATE')
  const source = sourceFor(runtime, args.sourceId), binding = bindingFor(runtime, source)
  assertAcquiredSource(source, args.acquiredDocumentBinding ?? args.acquiredWebsiteBinding, args.acquiredDocumentBinding ? 'UPLOADED_DOCUMENT' : 'WEBSITE')
  const requestHash = originalHash({ actorUserId: String(args.actorUserId), sourceId: args.sourceId, requestKey: args.payload.requestKey,
    expectedStateVersion: args.payload.expectedStateVersion, expectedUpdatedAt: args.payload.expectedUpdatedAt,
    inputKind: input.inputKind, byteHash: input.byteHash, parent: input.parent, previousOriginalId: args.payload.previousOriginalId ?? null })
  const prepared = { binding, ...input }, initialPolicy = await policyFor(args, prepared, 'retain')
  if (input.inputKind === 'PUBLIC_URL') {
    const report = projectCustomerSuppliedResearch(source).customerSuppliedResearch
    requireOriginal(report?.delivery ? source.sourceType === 'UPLOADED_DOCUMENT' && args.acquiredDocumentBinding
      && input.byteLength <= (/\.pptx$/i.test(report.delivery.fileName) ? 40000000 : 2500000)
      : input.byteLength <= 320000 && source.sourceType === 'WEBSITE', 'INPUT_INVALID', 422)
  }
  if (input.inputKind === 'UPLOADED_FILE') requireOriginal(source.sourceType === 'UPLOADED_DOCUMENT'
    && (input.byteLength <= 2_500_000 || /\.pptx$/i.test(binding.sourceLocator)), 'SIZE_INVALID', 422)
  if (input.inputKind === 'EMAIL_TEXT') requireOriginal(source.sourceType === 'EMAIL_TEXT' && input.byteLength <= 2_500_000, 'INPUT_INVALID', 422)
  if (input.inputKind === 'EMAIL_ATTACHMENT') requireOriginal(source.sourceType === 'EMAIL_ATTACHMENT', 'INPUT_INVALID', 422)
  const capturedAt = new Date().toISOString()
  const proposed = assertOriginalContentReference({ contractVersion: 'evidence-original-reference.v1', originalId: originalIdentity(prepared),
    binding, inputKind: input.inputKind, byteHash: input.byteHash, byteLength: input.byteLength, acquiredAt: capturedAt,
    policy: initialPolicy.reference, parent: input.parent })
  args.originalResolvedReference = proposed
  const context = { reference: proposed, receipt: null, replay: false, receiptId: randomUUID() }
  const receiptFilter = { ...scopeFor(runtime), sourceId: args.sourceId, requestKey: args.payload.requestKey }
  const createReceipt = async (session, current, audit, disposition, rootAudit = null) => {
    const [receipt] = await Receipt.create([{ ...receiptFilter, receiptId: context.receiptId, actorUserId: args.actorUserId,
      payloadHash: requestHash, reference: context.reference, referenceHash: originalHash(context.reference), disposition,
      observedStateVersion: runtime.stateVersion, outputStateVersion: current.stateVersion, auditId: audit._id,
      rootSaveAuditId: rootAudit?._id ?? null, recordedAt: new Date() }], { session })
    context.receipt = receipt.toObject()
  }
  const captureDiff = (current, disposition, rootAudit = null) => ({ originalId: context.reference.originalId,
    referenceHash: originalHash(context.reference), disposition, receiptId: context.receiptId, requestKey: args.payload.requestKey,
    payloadHash: requestHash, observedStateVersion: runtime.stateVersion, outputStateVersion: current.stateVersion,
    rootSaveAuditId: rootAudit ? String(rootAudit._id) : null,
    previousOriginalId: args.payload.previousOriginalId ?? null, serverDate: new Date().toISOString() })
  context.transaction = {
    requestKey: args.payload.requestKey, receiptId: () => context.receipt?.receiptId,
    failureCode: 'EVIDENCE_ORIGINAL_FINALIZATION_UNVERIFIED', failureMessage: 'Original content was committed but current readback is unavailable. Inspect the original request receipt.',
    before: async session => {
      const current = await load(args, session, 'VMF_UPDATE'), actualSource = sourceFor(current, args.sourceId)
      assertAcquiredSource(actualSource, args.acquiredDocumentBinding ?? args.acquiredWebsiteBinding, args.acquiredDocumentBinding ? 'UPLOADED_DOCUMENT' : 'WEBSITE')
      const requestPolicy = await policyFor(args, { ...prepared, binding: bindingFor(current, actualSource) }, 'retain', session)
      requireOriginal(requestPolicy.generation === initialPolicy.generation, 'POLICY_CHANGED')
      const existing = await Receipt.findOne(receiptFilter).session(session).lean()
      if (existing) {
        requireOriginal(existing.payloadHash === requestHash, 'REQUEST_CONFLICT')
        await verifyReceipt(existing, current, args, session)
        context.receipt = existing; context.reference = existing.reference; context.replay = true
        return existing
      }
      requireOriginal(typeof context.assertEditable === 'function', 'CONTEXT_REQUIRED', 503)
      context.assertEditable(current)
      const candidate = row => !Object.hasOwn(row, 'verificationContext')
        && !['ACCEPTED', 'REJECTED'].includes(String(row.status || '').toUpperCase())
        && ['', 'PENDING', 'PENDING_REVIEW'].includes(String(row.reviewStatus || '').toUpperCase())
      requireOriginal(candidate(actualSource) && (current.framework_state.evidence_pack.evidenceObjects || [])
        .filter(row => row.sourceId === args.sourceId).every(row => !Object.hasOwn(row, 'draftQualification')
          && ['PENDING', 'PENDING_REVIEW'].includes(row.reviewStatus)), 'UNQUALIFIED_SOURCE_REQUIRED')
      const nativeSources = await NativeSource.find({ ...scopeFor(current), sourceId: args.sourceId, current: true }).limit(2).session(session).lean()
      requireOriginal(nativeSources.length === 1 && candidate(nativeSources[0]), 'UNQUALIFIED_SOURCE_REQUIRED')
      assertAcquiredSource(nativeSources[0], args.acquiredDocumentBinding ?? args.acquiredWebsiteBinding, args.acquiredDocumentBinding ? 'UPLOADED_DOCUMENT' : 'WEBSITE')
      requireOriginal(nativeSources[0].stateVersion === current.stateVersion && nativeSources[0].sourceStateVersion === current.stateVersion,
        'SOURCE_BINDING_INVALID', 503)
      requireOriginal(originalHash(bindingFor(current, nativeSources[0])) === originalHash(bindingFor(current, actualSource)), 'SOURCE_BINDING_INVALID')
      const decided = await NativeEvidence.countDocuments({ ...scopeFor(current), sourceId: args.sourceId, current: true,
        $or: [{ draftQualification: { $exists: true } }, { reviewStatus: { $nin: ['PENDING', 'PENDING_REVIEW'] } }] }).session(session).maxTimeMS(2000)
      requireOriginal(decided === 0, 'UNQUALIFIED_SOURCE_REQUIRED')
      requireOriginal(current.stateVersion === args.payload.expectedStateVersion
        && new Date(current.updatedAt).toISOString() === args.payload.expectedUpdatedAt
        && originalHash(bindingFor(current, actualSource)) === originalHash(binding), 'STALE')
      const records = await Content.find({ ...scopeFor(current), sourceId: args.sourceId }).limit(2).session(session).lean()
      if (records.length) {
        requireOriginal(records.length === 1 && records[0].originalId === proposed.originalId, 'SOURCE_VERSION_REQUIRED')
        const ref = verifyMetadata(records[0], binding)
        assertOriginalContentReference(ref, { source: actualSource, scope: binding })
        requireOriginal(originalHash(actualSource.originalContentRef) === originalHash(ref), 'SOURCE_BINDING_INVALID')
        context.reference = ref
        const fence = new Date(Math.max(Date.now(), new Date(current.updatedAt).getTime() + 1))
        await readBytes(records[0], session)
        const changed = await RuntimeInstance.updateOne({ _id: current.id, customerId: current.customerId, tenantId: current.tenantId, stateVersion: current.stateVersion,
          updatedAt: new Date(current.updatedAt) }, { $set: { updatedAt: fence, updatedBy: args.actorUserId } }, { session, timestamps: false })
        requireOriginal(changed.modifiedCount === 1, 'STALE')
        const audit = await signed(args, current, auditService.AUDIT_ACTIONS.EVIDENCE_ORIGINAL_CAPTURED,
          captureDiff(current, 'REUSED_ORIGINAL'), session)
        await createReceipt(session, current, audit, 'REUSED_ORIGINAL')
        return context.receipt
      }
      requireOriginal(!actualSource.originalContentRef, 'SOURCE_BINDING_INVALID')
      if (args.payload.previousOriginalId) {
        const previous = await Content.findOne({ ...scopeFor(current), originalId: args.payload.previousOriginalId }).session(session).lean()
        requireOriginal(previous && previous.sourceId !== args.sourceId, 'SOURCE_VERSION_REQUIRED')
        verifyMetadata(previous, bindingFor(current, sourceFor(current, previous.sourceId)), { eligibility: false })
      }
      if (input.parent) {
        const parent = await Content.findOne({ ...scopeFor(current), sourceId: input.parent.sourceId, originalId: input.parent.originalId }).session(session).lean()
        const ref = verifyMetadata(parent, { ...scopeFor(current), runtimeInstanceKey: current.runtimeInstanceKey,
          revisionNumber: current.revision?.revisionNumber }, { eligibility: false })
        requireOriginal(ref.inputKind === 'EMAIL_TEXT' && ref.binding.sourceId !== args.sourceId
          && ref.byteHash === input.parent.byteHash, 'PARENT_INVALID')
        const parentAudit = await verifyAudit(parent.captureAuditId, current, ref, session,
          auditService.AUDIT_ACTIONS.EVIDENCE_ORIGINAL_CAPTURED)
        requireOriginal(String(parentAudit.actorUserId) === String(parent.createdBy), 'PARENT_INVALID', 503)
      }
      return null
    },
    after: async (session, updated, rootAudit) => {
      const currentPolicy = await policyFor(args, prepared, 'retain', session)
      requireOriginal(currentPolicy.generation === initialPolicy.generation, 'POLICY_CHANGED')
      const audit = await signed(args, updated, auditService.AUDIT_ACTIONS.EVIDENCE_ORIGINAL_CAPTURED,
        captureDiff(updated, 'ATTACHED_ORIGINAL', rootAudit), session)
      const chunkCount = Math.ceil(input.byteLength / ORIGINAL_CHUNK_BYTES)
      await Content.create([{ ...scopeFor(updated), runtimeInstanceKey: updated.runtimeInstanceKey, revisionNumber: binding.revisionNumber,
        sourceId: args.sourceId, originalId: proposed.originalId, reference: proposed, referenceHash: originalHash(proposed),
        chunkCount, retentionDeadline: new Date(Date.parse(proposed.acquiredAt) + 30 * 86400000), deletionState: 'RETAINED',
        previousOriginalId: args.payload.previousOriginalId ?? null, captureAuditId: audit._id, rootSaveAuditId: rootAudit._id,
        attachedStateVersion: updated.stateVersion, createdBy: args.actorUserId, controlVersion: 0, readVersion: 0 }], { session })
      for (let index = 0; index < chunkCount; index++) {
        const bytes = input.bytes.subarray(index * ORIGINAL_CHUNK_BYTES, (index + 1) * ORIGINAL_CHUNK_BYTES)
        await Chunk.create([{ ...scopeFor(updated), sourceId: args.sourceId, originalId: proposed.originalId,
          chunkIndex: index, byteHash: originalByteHash(bytes), byteLength: bytes.length, bytes }], { session })
      }
      await createReceipt(session, updated, audit, 'ATTACHED_ORIGINAL', rootAudit)
    },
  }
  let committed = false
  try {
    const { attachRuntimeEvidenceOriginalContent } = await import('./runtimeStateMutationService.js')
    await attachRuntimeEvidenceOriginalContent({ ...args, originalContext: context })
    committed = true
    return await transaction(async session => {
      const current = await load(args, session, 'VMF_UPDATE')
      const receipt = await Receipt.findOne(receiptFilter).session(session).lean()
      requireOriginal(receipt, 'RECEIPT_INVALID', 503)
      await verifyReceipt(receipt, current, args, session)
      return publicReceipt(receipt, context.replay)
    })
  } catch (error) {
    if (committed) throw Object.assign(originalError('UNCONFIRMED', 503), { details: { originalOperationCommitted: true,
      requestKey: args.payload.requestKey, receiptId: context.receipt?.receiptId ?? null } })
    throw error
  }
})

const performOriginalRead = async args => {
  requireOriginal(typeof args.purpose === 'string' && args.purpose === args.purpose.trim()
// eslint-disable-next-line no-control-regex -- Intentionally reject C0 controls and DEL in evidence metadata.
    && args.purpose.length >= 1 && args.purpose.length <= 1000 && !/[\u0000-\u001f\u007f]/.test(args.purpose), 'PURPOSE_REQUIRED', 422)
  await requireOriginalContentIndexes()
  let generation, reference, citationBuffer, citationFileName, citationDeadline
  const result = await transaction(async session => {
    const runtime = await load(args, session, 'VMF_VIEW')
    const record = await Content.findOne({ ...scopeFor(runtime), sourceId: args.sourceId, originalId: args.originalId }).session(session).lean()
    const ref = verifyMetadata(record, { ...scopeFor(runtime), runtimeInstanceKey: runtime.runtimeInstanceKey, revisionNumber: runtime.revision?.revisionNumber })
    args.originalResolvedReference = ref
    const source = sourceFor(runtime, args.sourceId)
    assertOriginalContentReference(ref, { source, scope: bindingFor(runtime, source) })
    requireOriginal(originalHash(source.originalContentRef) === originalHash(ref), 'SOURCE_BINDING_INVALID', 503)
    const native = await NativeSource.find({ ...scopeFor(runtime), sourceId: args.sourceId, current: true }).limit(2).session(session).lean()
    requireOriginal(native.length === 1, 'SOURCE_BINDING_INVALID', 503)
    requireOriginal(native[0].stateVersion === runtime.stateVersion && native[0].sourceStateVersion === runtime.stateVersion,
      'SOURCE_BINDING_INVALID', 503)
    assertOriginalContentReference(ref, { source: native[0], scope: bindingFor(runtime, source) })
    requireOriginal(originalHash(native[0].originalContentRef) === originalHash(ref), 'SOURCE_BINDING_INVALID', 503)
    const policy = await policyFor(args, ref, 'read', session); generation = policy.generation; reference = ref
    requireOriginal(Date.now() < new Date(record.retentionDeadline).getTime(), 'EXPIRED', 403)
    const buffer = await readBytes(record, session)
    if (ref.policy.customerSuppliedResearch && !args.includeBytes) {
      citationBuffer = buffer
      citationFileName = ref.policy.customerSuppliedResearch.provenance.delivery?.fileName || source.fileName || ref.binding.sourceLocator
      citationDeadline = new Date(record.retentionDeadline).getTime()
    }
    const captured = await Receipt.findOne({ ...scopeFor(runtime), sourceId: args.sourceId,
      auditId: record.captureAuditId }).session(session).lean()
    requireOriginal(captured, 'RECEIPT_INVALID', 503)
    await verifyReceipt(captured, runtime, { ...args, actorUserId: record.createdBy }, session)
    const fenced = await Content.updateOne({ _id: record._id, controlVersion: record.controlVersion, readVersion: record.readVersion,
      deletionState: 'RETAINED' }, { $set: { readVersion: record.readVersion + 1, lastReadAt: new Date() } }, { session })
    requireOriginal(fenced.modifiedCount === 1, 'READ_STALE')
    requireOriginal((await policyFor(args, ref, 'read', session)).generation === generation && Date.now() < new Date(record.retentionDeadline).getTime(), 'POLICY_CHANGED')
    const audit = await signed(args, runtime, auditService.AUDIT_ACTIONS.EVIDENCE_ORIGINAL_READ,
      { originalId: ref.originalId, referenceHash: originalHash(ref), sourceId: args.sourceId, byteHash: ref.byteHash,
        declaredPurpose: args.purpose, serverDate: new Date().toISOString(), outcome: 'AUTHORIZED_BYTES_PREPARED',
        controlVersion: record.controlVersion, readFence: record.readVersion + 1, observedStateVersion: runtime.stateVersion }, session)
    requireOriginal((await policyFor(args, ref, 'read', session)).generation === generation, 'POLICY_CHANGED')
    let capturedText
    if ((ref.policy.nativeResearch || ref.policy.webResearch) && !args.includeBytes) {
      const capture = (ref.policy.nativeResearch || ref.policy.webResearch).capture, html = new TextDecoder().decode(buffer)
      requireOriginal(originalByteHash(Buffer.from(html)) === capture.originalContentHash, 'DECODED_CONTENT_INVALID', 503)
      capturedText = ordinaryWebsiteCaptureText(html)
      requireOriginal(capturedText.length === capture.textLength && capturedText.length <= 80000
        && originalByteHash(Buffer.from(capturedText)) === capture.captureTextHash, 'CAPTURE_TEXT_INVALID', 503)
    }
    return { originalContentRef: ref, availability: ref.policy.nativeResearch || ref.policy.customerSuppliedResearch || ref.policy.webResearch
      ? 'AVAILABLE_DEV_TEST' : 'AVAILABLE_DEV_TEST_FIXTURE',
      observedStateVersion: runtime.stateVersion, ...(capturedText === undefined ? {} : { capturedText }), auditId: String(audit._id),
      ...(args.includeBytes ? { buffer } : {}) }
  })
  if (citationBuffer) result.reportCitations = await readCustomerReportCitations({ buffer: citationBuffer, fileName: citationFileName })
  try { requireOriginal((await policyFor(args, reference, 'read')).generation === generation
    && (citationDeadline === undefined || Date.now() < citationDeadline), 'POLICY_CHANGED') }
  catch { throw Object.assign(originalError('READ_UNCONFIRMED', 503), { details: { originalOperationCommitted: true } }) }
  return result
}
export const readEvidenceOriginalContent = args => guarded(args, () => performOriginalRead(args))

export const readEvidenceOriginalRequest = args => guarded(args, async () => {
  await requireOriginalContentIndexes()
  const recovered = await transaction(async session => {
    const runtime = await load(args, session, 'VMF_VIEW')
    const receipt = await Receipt.findOne({ ...scopeFor(runtime), sourceId: args.sourceId, requestKey: args.requestKey }).session(session).lean()
    requireOriginal(receipt, 'REQUEST_MISSING', 404)
    await policyFor(args, receipt.reference, 'read', session)
    await verifyReceipt(receipt, runtime, args, session)
    return publicReceipt(receipt, true)
  })
  const readback = await performOriginalRead({ ...args, originalId: recovered.originalContentRef.originalId, includeBytes: false })
  return { ...recovered, readAuditId: readback.auditId }
})
