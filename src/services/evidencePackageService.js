import { randomUUID } from 'node:crypto'
import mongoose from 'mongoose'
import RuntimeInstance from '../models/RuntimeInstance.js'
import RuntimeEvidenceObject from '../models/RuntimeEvidenceObject.js'
import RuntimeEvidenceSource from '../models/RuntimeEvidenceSource.js'
import RuntimeStateSection from '../models/RuntimeStateSection.js'
import RuntimeReviewCompletion, { REVIEW_COMPLETION_VERSION, REVIEW_POPULATION_POLICY } from '../models/RuntimeReviewCompletion.js'
import RuntimeEvidencePackageReceipt from '../models/RuntimeEvidencePackageReceipt.js'
import AuditLog from '../models/AuditLog.js'
import auditService from './auditService.js'
import { getRuntimeInstance, assertRuntimePermission } from './runtimeInstanceService.js'
import { compileReviewPopulation } from './reviewCompletionService.js'
import { isRuntimeLocked, isRuntimeLifecycleTruthImmutable } from './runtimeActionPolicyService.js'
import { requireCanonicalRuntimeStateVersion } from './runtimeStateVersionService.js'
import { buildPublishedEvidenceMembershipManifest, assertPublishedEvidenceMembershipManifest, evidenceSnapshotScope } from './runtimeEvidenceSnapshotContract.js'
import { EVIDENCE_PACKAGE_VERSION, assembleEvidencePackage, evidencePackageOutput, boundedPackageJson, packageHash, requirePackage, packageError } from './evidencePackageContract.js'
import { readPackageNeutralQualification } from './evidenceNeutralQualificationService.js'
import { batchEvidenceReviewSchema, freezeEvidencePackageSchema, saveEvidencePackageSchema } from '../validators/evidencePackage.validator.js'

export const evidencePackageScope = runtime => ({ customerId: new mongoose.Types.ObjectId(runtime.customerId),
  tenantId: new mongoose.Types.ObjectId(runtime.tenantId), runtimeInstanceId: new mongoose.Types.ObjectId(runtime._id || runtime.id) })
const publicScope = runtime => evidenceSnapshotScope(runtime)
const options = deadline => ({ maxTimeMS: Math.max(1, Math.min(2000, deadline - Date.now())) })
const editable = runtime => runtime.runtimeType === 'VALUE_NARRATIVE' && runtime.status === 'ACTIVE'
  && !['RUNNING', 'VALIDATING', 'COMPLETE', 'ERROR'].includes(runtime.executionStatus)
  && !isRuntimeLocked({ runtimeInstance: runtime }) && !isRuntimeLifecycleTruthImmutable(runtime.framework_state)
const load = async (args, session, deadline) => {
  const runtime = await getRuntimeInstance({ scopes: args.scopes, runtimeInstanceId: args.runtimeInstanceId, session,
    maxTimeMS: options(deadline).maxTimeMS })
  requireCanonicalRuntimeStateVersion(runtime)
  return runtime
}
export const evidencePackagePayloadHash = (payload, actorUserId) => packageHash({ ...payload, actorUserId: String(actorUserId) })
const verifyCompletionRecord = async (runtime, completion, session, deadline) => {
  const scope = evidencePackageScope(runtime), binding = completion?.manifest?.binding
  requirePackage(completion && completion.contractVersion === REVIEW_COMPLETION_VERSION
    && completion.populationPolicy === REVIEW_POPULATION_POLICY && completion.manifest?.policy === REVIEW_POPULATION_POLICY
    && completion.populationHash === packageHash(boundedPackageJson(completion.manifest))
    && completion.authority === 'VMF_UPDATE'
    && Object.entries(scope).every(([name, value]) => String(completion[name]) === String(value) && binding?.[name] === String(value))
    && binding?.contractVersion === 'review-population-membership.v1'
    && completion.runtimeInstanceKey === runtime.runtimeInstanceKey && binding.runtimeInstanceKey === runtime.runtimeInstanceKey
    && binding.rootRuntimeInstanceKey === completion.rootRuntimeInstanceKey
    && binding.rootRuntimeInstanceKey === (runtime.revision?.rootRuntimeInstanceKey || runtime.runtimeInstanceKey)
    && binding.revisionNumber === (runtime.revision?.revisionNumber ?? null), 'COMPLETION_INVALID', 503)
  const audit = await AuditLog.findOne({ _id: completion.auditId, resourceId: scope.runtimeInstanceId })
    .session(session).setOptions(options(deadline)).lean()
  requirePackage(audit && AuditLog.hydrate(audit).verifySignature() && audit.signatureVersion === completion.auditSignatureVersion
    && audit.action === auditService.AUDIT_ACTIONS.RUNTIME_STATE_MUTATED && audit.resourceType === auditService.RESOURCE_TYPES.RuntimeInstance
    && String(audit.actorUserId) === String(completion.actorUserId)
    && Object.entries(scope).every(([name, value]) => String(audit.scope?.[name]) === String(value))
    && audit.scope?.runtimeInstanceKey === completion.runtimeInstanceKey
    && audit.diff?.action === 'REVIEW_COMPLETION' && audit.diff.receiptId === completion.receiptId
    && audit.diff.populationHash === completion.populationHash && audit.diff.populationPolicy === completion.populationPolicy
    && audit.diff.stateVersion === completion.observedStateVersion && audit.diff.rationale === completion.rationale,
  'COMPLETION_INVALID', 503)
  return completion
}
export const verifyEvidencePackageReceipt = async (runtime, record, session, deadline) => {
  const scope = evidencePackageScope(runtime)
  requirePackage(record && Object.entries(scope).every(([name, value]) => String(record[name]) === String(value))
    && record.runtimeInstanceKey === runtime.runtimeInstanceKey && record.contractVersion === EVIDENCE_PACKAGE_VERSION
    && record.bodyHash === packageHash(boundedPackageJson(record.body)), 'RECEIPT_INVALID', 503)
  const audit = await AuditLog.findOne({ _id: record.auditId, resourceId: scope.runtimeInstanceId })
    .session(session).setOptions(options(deadline)).lean()
  requirePackage(audit && AuditLog.hydrate(audit).verifySignature() && audit.signatureVersion === record.auditSignatureVersion
    && audit.action === auditService.AUDIT_ACTIONS.RUNTIME_STATE_MUTATED
    && audit.resourceType === auditService.RESOURCE_TYPES.RuntimeInstance
    && String(audit.actorUserId) === String(record.actorUserId)
    && Object.entries(scope).every(([name, value]) => String(audit.scope?.[name]) === String(value))
    && audit.diff?.action === `EVIDENCE_PACKAGE_${record.kind}` && audit.diff.receiptId === record.receiptId
    && audit.diff.bodyHash === record.bodyHash && audit.diff.payloadHash === record.payloadHash
    && audit.diff.basisStateVersion === record.basisStateVersion && audit.diff.requestKey === record.requestKey, 'AUDIT_INVALID', 503)
  if (record.kind === 'FREEZE') {
    const manifest = assertPublishedEvidenceMembershipManifest(record.body.membership)
    requirePackage(packageHash(manifest) === record.body.membershipHash && manifest.basisStateVersion === record.basisStateVersion,
      'RECEIPT_INVALID', 503)
    const completion = await RuntimeReviewCompletion.findOne({ ...scope, receiptId: record.body.completionReceiptId })
      .session(session).setOptions(options(deadline)).lean()
    await verifyCompletionRecord(runtime, completion, session, deadline)
    requirePackage(completion.populationHash === record.body.completionPopulationHash
      && completion.observedStateVersion === record.basisStateVersion, 'COMPLETION_INVALID', 503)
  }
  if (record.kind === 'PACKAGE') {
    const freeze = await RuntimeEvidencePackageReceipt.findOne({ ...scope, kind: 'FREEZE', receiptId: record.body.freezeReceiptId })
      .session(session).setOptions(options(deadline)).lean()
    await verifyEvidencePackageReceipt(runtime, freeze, session, deadline)
    const { qualificationLedger, evidenceRegister, baseline, analysis, warnings } = record.body
    requirePackage(freeze.body.membershipHash === record.body.membershipHash
      && freeze.body.completionReceiptId === record.body.completionReceiptId
      && freeze.basisStateVersion === record.basisStateVersion
      && packageHash(qualificationLedger) === record.body.ledgerHash
      && packageHash(evidencePackageOutput(record.body)) === record.body.outputHash,
    'RECEIPT_INVALID', 503)
  }
  return record
}
export const readEvidencePackageReplay = async ({ runtime, kind, payload, actorUserId, session, deadline }) => {
  const record = await RuntimeEvidencePackageReceipt.findOne({ ...evidencePackageScope(runtime), kind, requestKey: payload.requestKey })
    .session(session).setOptions(options(deadline)).lean()
  if (!record) return null
  requirePackage(record.payloadHash === evidencePackagePayloadHash(payload, actorUserId), 'REQUEST_CONFLICT')
  return verifyEvidencePackageReceipt(runtime, record, session, deadline)
}
export const persistEvidencePackageReceipt = async ({ runtime, kind, payload, body, actorUserId, session, deadline }) => {
  requirePackage(session?.inTransaction(), 'TRANSACTION_REQUIRED', 503)
  requirePackage(mongoose.isValidObjectId(actorUserId), 'ACTOR_INVALID', 422)
  const scope = evidencePackageScope(runtime), receiptId = randomUUID(), createdAt = new Date()
  const normalized = boundedPackageJson(body), bodyHash = packageHash(normalized)
  const payloadHash = evidencePackagePayloadHash(payload, actorUserId)
  const audit = await auditService.log({ actorUserId,
    action: auditService.AUDIT_ACTIONS.RUNTIME_STATE_MUTATED, resourceType: auditService.RESOURCE_TYPES.RuntimeInstance,
    resourceId: scope.runtimeInstanceId, scope: { ...scope, runtimeInstanceKey: runtime.runtimeInstanceKey },
    diff: { action: `EVIDENCE_PACKAGE_${kind}`, receiptId, bodyHash, payloadHash,
      basisStateVersion: runtime.stateVersion, requestKey: payload.requestKey } }, { session, throwOnError: true })
  requirePackage(audit?._id && audit.signature && audit.signatureVersion, 'AUDIT_FAILED', 503)
  const [record] = await RuntimeEvidencePackageReceipt.create([{ ...scope, runtimeInstanceKey: runtime.runtimeInstanceKey,
    receiptId, kind, contractVersion: EVIDENCE_PACKAGE_VERSION, requestKey: payload.requestKey, payloadHash,
    basisStateVersion: runtime.stateVersion, actorUserId, createdAt, body: normalized, bodyHash,
    auditId: audit._id, auditSignatureVersion: audit.signatureVersion }], { session })
  requirePackage(Date.now() < deadline, 'DEADLINE', 503)
  return record.toObject()
}
const receiptDto = (record, currency) => ({ receiptId: record.receiptId, kind: record.kind, requestKey: record.requestKey,
  payloadHash: record.payloadHash, contractVersion: record.contractVersion, basisStateVersion: record.basisStateVersion,
  bodyHash: record.bodyHash, auditId: String(record.auditId), auditSignatureVersion: record.auditSignatureVersion,
  actorUserId: String(record.actorUserId), createdAt: new Date(record.createdAt).toISOString(), auditVerified: true, currency, body: record.body })

export const readEvidencePackageBasis = async (runtime, session, deadline) => {
  const population = await compileReviewPopulation(runtime, session, deadline)
  const scope = evidencePackageScope(runtime), version = runtime.stateVersion
  const filter = { ...scope, runtimeInstanceKey: runtime.runtimeInstanceKey, current: true, stateVersion: version }
  const evidence = await RuntimeEvidenceObject.find(filter).sort({ evidenceObjectId: 1 }).limit(5001)
    .session(session).setOptions(options(deadline)).lean()
  const sources = await RuntimeEvidenceSource.find(filter).sort({ sourceId: 1 }).limit(1001)
    .session(session).setOptions(options(deadline)).lean()
  const sections = await RuntimeStateSection.find(filter).sort({ sectionKey: 1 }).limit(101)
    .session(session).setOptions(options(deadline)).lean()
  requirePackage(evidence.length === population.summary.evidenceCount && sources.length === population.summary.sourceCount
    && evidence.length <= 5000 && sources.length <= 1000 && sections.length <= 100, 'INVENTORY_INVALID')
  const rootSections = runtime.framework_state?.sections
  requirePackage(rootSections && typeof rootSections === 'object' && !Array.isArray(rootSections)
    && Object.keys(rootSections).length === sections.length, 'SECTION_INVENTORY_INVALID')
  const accepted = evidence.filter(row => row.reviewStatus === 'ACCEPTED')
  const neutralQualifications = Object.create(null)
  for (const row of accepted) {
    const source = sources.find(item => item.sourceId === row.sourceId)
    requirePackage(source, 'MEMBER_INVALID')
    const verified = await readPackageNeutralQualification({ runtime, evidence: row, source, session, deadline })
    if (verified) neutralQualifications[row.evidenceObjectId] = verified
  }
  const selectedSources = sources.filter(row => accepted.some(item => item.sourceId === row.sourceId))
  const membership = buildPublishedEvidenceMembershipManifest({ runtime, sources: selectedSources, evidence: accepted, sections })
  const sectionMappings = membership.sections.map(row => ({ sectionKey: row.sectionKey,
    evidenceObjectIds: row.resolvedEvidenceIds, materialHash: row.materialHash }))
  const unassignedEvidenceIds = accepted.map(row => row.evidenceObjectId)
    .filter(id => !sectionMappings.some(row => row.evidenceObjectIds.includes(id)))
  const membershipHash = packageHash(membership)
  const completions = await RuntimeReviewCompletion.find({ ...scope }).sort({ completedAt: -1, _id: -1 })
    .limit(1).session(session).setOptions(options(deadline)).lean()
  const completion = completions[0] || null
  let completionVerified = false
  if (completion) {
    await verifyCompletionRecord(runtime, completion, session, deadline)
    completionVerified = completion.populationHash === population.populationHash && completion.observedStateVersion === version
  }
  const basisHash = packageHash({ completionReceiptId: completion?.receiptId ?? null,
    completionPopulationHash: population.populationHash, membershipHash })
  const acceptedIds = new Set(accepted.map(row => row.evidenceObjectId))
  const contradictions = population.manifest.contradictions.map(item => ({ ...item,
    evidenceIds: (runtime.framework_state.evidence_pack.discoveryHealth.contradictionCandidates
      .find(candidate => candidate.contradictionId === item.id)?.evidenceObjectIds || []) }))
    .filter(item => item.evidenceIds.length === 2 && item.evidenceIds.every(id => acceptedIds.has(id)))
  return { population, evidence, sources, accepted, membership, membershipHash, sectionMappings, contradictions, neutralQualifications,
    unassignedEvidenceIds, completion, completionVerified, basisHash }
}
const currency = (record, basis) => {
  if (record.kind === 'BATCH') return record.body.outputStateVersion === basis.membership.basisStateVersion ? 'CURRENT' : 'STALE'
  return basis.completionVerified && record.body.membershipHash === basis.membershipHash
    && record.body.completionReceiptId === basis.completion?.receiptId ? 'CURRENT' : 'STALE'
}
export const evidencePackageResult = async (runtime, record, session, deadline, replay = false) => {
  await verifyEvidencePackageReceipt(runtime, record, session, deadline)
  // Historical retrieval remains available even when the current basis is no longer packageable.
  let current = 'STALE'
  let currentBasisUnavailable = false
  try { current = currency(record, await readEvidencePackageBasis(runtime, session, deadline)) }
  catch (error) {
    const reason = String(error.code || '')
    const semantic = /^EVIDENCE_PACKAGE_(SECTION_INVENTORY_INVALID|INVENTORY_INVALID)$/.test(reason)
      || /^RUNTIME_EVIDENCE_MEMBERSHIP_INVALID$/.test(reason)
      || /^REVIEW_(POPULATION_UNKNOWN|INVENTORY_|DECISION_)/.test(reason)
      || /^OUTCOME_EVIDENCE_SNAPSHOT_REVIEW_(POPULATION_UNKNOWN|INVENTORY_|DECISION_)/.test(reason)
    if (error.status !== 409 || !semantic) throw error
    currentBasisUnavailable = true
  }
  return { contractVersion: EVIDENCE_PACKAGE_VERSION, scope: publicScope(runtime),
    receipt: { ...receiptDto(record, current), currentBasisUnavailable }, replay }
}
const transaction = async operation => {
  requirePackage(mongoose.connection.readyState === 1, 'STORAGE_UNAVAILABLE', 503)
  const deadline = Date.now() + 12000, session = await mongoose.connection.startSession()
  try { return await session.withTransaction(() => operation(session, deadline), {
    readConcern: { level: 'snapshot' }, writeConcern: { w: 'majority' }, timeoutMS: 12000, maxCommitTimeMS: 2000 }) }
  catch (error) {
    if (error.status && error.code) throw error
    throw packageError('UNAVAILABLE', 'The command could not be confirmed. Inspect its original request before continuing.', 503)
  } finally { await session.endSession() }
}
const writeAuthority = (args, runtime, session) => assertRuntimePermission({ actorUserId: args.actorUserId,
  scopes: args.scopes, customerId: runtime.customerId, tenantId: runtime.tenantId, permission: 'VMF_UPDATE', session })
const fence = async (runtime, actorUserId, session, deadline) => {
  const time = new Date(Math.max(Date.now(), new Date(runtime.updatedAt).getTime() + 1))
  const { customerId, tenantId, runtimeInstanceId } = evidencePackageScope(runtime)
  const result = await RuntimeInstance.updateOne({ customerId, tenantId,
    _id: runtimeInstanceId, stateVersion: runtime.stateVersion, updatedAt: new Date(runtime.updatedAt) },
  { $set: { updatedAt: time, updatedBy: actorUserId } }, { session, timestamps: false, ...options(deadline) })
  requirePackage(result.modifiedCount === 1, 'STALE')
}
const validate = (schema, payload) => { const result = schema.safeParse(payload); requirePackage(result.success, 'INVALID', 422); return result.data }

export const inspectEvidencePackage = args => transaction(async (session, deadline) => {
  const runtime = await load(args, session, deadline), basis = await readEvidencePackageBasis(runtime, session, deadline)
  let canWrite = false
  try { await writeAuthority(args, runtime, session); canWrite = editable(runtime) }
  catch (error) { if (error.status !== 403) throw error }
  const history = await RuntimeEvidencePackageReceipt.find(evidencePackageScope(runtime)).sort({ createdAt: -1, _id: -1 })
    .limit(26).session(session).setOptions(options(deadline)).lean()
  const latest = async kind => {
    // Display history is bounded independently from the latest receipt of each kind.
    const record = await RuntimeEvidencePackageReceipt.findOne({ ...evidencePackageScope(runtime), kind })
      .sort({ createdAt: -1, _id: -1 }).session(session).setOptions(options(deadline)).lean()
    if (!record) return null
    await verifyEvidencePackageReceipt(runtime, record, session, deadline)
    return receiptDto(record, currency(record, basis))
  }
  const latestFreeze = await latest('FREEZE'), latestPackage = await latest('PACKAGE')
  const eligibleIds = basis.evidence.filter(row => row.reviewStatus === 'PENDING').map(row => row.evidenceObjectId)
  const packagePreview = basis.accepted.length ? assembleEvidencePackage({ membership: basis.membership,
    evidence: basis.accepted, sources: basis.sources, contradictions: basis.contradictions, neutralQualifications: basis.neutralQualifications }) : null
  return { contractVersion: EVIDENCE_PACKAGE_VERSION, scope: publicScope(runtime),
    control: { stateVersion: runtime.stateVersion, runtimeUpdatedAt: new Date(runtime.updatedAt).toISOString(), populationHash: basis.population.populationHash },
    canWrite, batch: { eligibleIds, excluded: basis.evidence.filter(row => row.reviewStatus !== 'PENDING')
      .map(row => ({ id: row.evidenceObjectId, reason: row.reviewStatus })) },
    completion: basis.completion ? { receiptId: basis.completion.receiptId, currency: basis.completionVerified ? 'CURRENT' : 'STALE',
      populationComplete: basis.population.summary.complete } : null,
    availability: { canFreeze: canWrite && basis.completionVerified && basis.population.summary.complete && basis.accepted.length > 0,
      canSave: Boolean(canWrite && latestFreeze?.currency === 'CURRENT'),
      reason: !canWrite ? 'READ_ONLY' : !basis.completionVerified ? 'REVIEW_COMPLETION_REQUIRED' : !basis.accepted.length ? 'NO_ACCEPTED_EVIDENCE' : null },
    freezePreview: { basisHash: basis.basisHash, membershipHash: basis.membershipHash, acceptedIds: basis.accepted.map(row => row.evidenceObjectId),
      sectionMappings: basis.sectionMappings, unassignedEvidenceIds: basis.unassignedEvidenceIds },
    packagePreview, latestFreeze, latestPackage,
    history: { records: history.slice(0, 25).map(row => ({ receiptId: row.receiptId, kind: row.kind,
      createdAt: new Date(row.createdAt).toISOString() })), hasMore: history.length > 25 } }
})

export const freezeEvidencePackage = args => transaction(async (session, deadline) => {
  const payload = validate(freezeEvidencePackageSchema, args.payload), runtime = await load(args, session, deadline)
  await writeAuthority(args, runtime, session)
  const replay = await readEvidencePackageReplay({ runtime, kind: 'FREEZE', payload, actorUserId: args.actorUserId, session, deadline })
  if (replay) return evidencePackageResult(runtime, replay, session, deadline, true)
  requirePackage(editable(runtime), 'LOCKED')
  const basis = await readEvidencePackageBasis(runtime, session, deadline)
  requirePackage(runtime.stateVersion === payload.expectedStateVersion && new Date(runtime.updatedAt).toISOString() === payload.expectedUpdatedAt
    && basis.basisHash === payload.expectedBasisHash, 'STALE')
  requirePackage(basis.completionVerified && basis.completion.receiptId === payload.completionReceiptId
    && basis.population.summary.complete && basis.accepted.length, 'COMPLETION_REQUIRED')
  // Also validate exact source support before any frozen package membership is committed.
  assembleEvidencePackage({ membership: basis.membership, evidence: basis.accepted, sources: basis.sources,
    neutralQualifications: basis.neutralQualifications })
  await fence(runtime, args.actorUserId, session, deadline)
  const record = await persistEvidencePackageReceipt({ runtime, kind: 'FREEZE', payload, actorUserId: args.actorUserId,
    body: { completionReceiptId: basis.completion.receiptId, completionPopulationHash: basis.population.populationHash,
      basisHash: basis.basisHash, membershipHash: basis.membershipHash, membership: basis.membership,
      sectionMappings: basis.sectionMappings, unassignedEvidenceIds: basis.unassignedEvidenceIds }, session, deadline })
  return evidencePackageResult(runtime, record, session, deadline)
})
export const saveEvidencePackage = args => transaction(async (session, deadline) => {
  const payload = validate(saveEvidencePackageSchema, args.payload), runtime = await load(args, session, deadline)
  await writeAuthority(args, runtime, session)
  const replay = await readEvidencePackageReplay({ runtime, kind: 'PACKAGE', payload, actorUserId: args.actorUserId, session, deadline })
  if (replay) return evidencePackageResult(runtime, replay, session, deadline, true)
  requirePackage(editable(runtime), 'LOCKED')
  const freeze = await RuntimeEvidencePackageReceipt.findOne({ ...evidencePackageScope(runtime), kind: 'FREEZE', receiptId: payload.freezeReceiptId })
    .session(session).setOptions(options(deadline)).lean()
  await verifyEvidencePackageReceipt(runtime, freeze, session, deadline)
  const basis = await readEvidencePackageBasis(runtime, session, deadline)
  requirePackage(currency(freeze, basis) === 'CURRENT' && payload.expectedMembershipHash === basis.membershipHash, 'STALE')
  const content = assembleEvidencePackage({ membership: basis.membership, evidence: basis.accepted, sources: basis.sources,
    contradictions: basis.contradictions, neutralQualifications: basis.neutralQualifications })
  await fence(runtime, args.actorUserId, session, deadline)
  const record = await persistEvidencePackageReceipt({ runtime, kind: 'PACKAGE', payload, actorUserId: args.actorUserId,
    body: { freezeReceiptId: freeze.receiptId, completionReceiptId: basis.completion.receiptId,
      membershipHash: basis.membershipHash, ...content }, session, deadline })
  return evidencePackageResult(runtime, record, session, deadline)
})
export const readSavedEvidencePackage = args => transaction(async (session, deadline) => {
  const runtime = await load(args, session, deadline)
  const record = await RuntimeEvidencePackageReceipt.findOne({ ...evidencePackageScope(runtime), receiptId: args.receiptId })
    .session(session).setOptions(options(deadline)).lean()
  requirePackage(record, 'NOT_FOUND', 404)
  return evidencePackageResult(runtime, record, session, deadline)
})

export const batchReviewEvidence = async args => {
  const payload = validate(batchEvidenceReviewSchema, args.payload)
  const prepared = await transaction(async (session, deadline) => {
    const runtime = await load(args, session, deadline)
    await writeAuthority(args, runtime, session)
    const replay = await readEvidencePackageReplay({ runtime, kind: 'BATCH', payload, actorUserId: args.actorUserId, session, deadline })
    if (replay) return { result: await evidencePackageResult(runtime, replay, session, deadline, true) }
    requirePackage(editable(runtime), 'LOCKED')
    const basis = await readEvidencePackageBasis(runtime, session, deadline)
    requirePackage(runtime.stateVersion === payload.expectedStateVersion && new Date(runtime.updatedAt).toISOString() === payload.expectedUpdatedAt
      && basis.population.populationHash === payload.expectedPopulationHash, 'STALE')
    const eligibleIds = basis.evidence.filter(row => row.reviewStatus === 'PENDING').map(row => row.evidenceObjectId)
    requirePackage(eligibleIds.length > 0, 'NO_ELIGIBLE_EVIDENCE')
    return { runtime, eligibleIds }
  })
  if (prepared.result) return prepared.result
  const deadline = Date.now() + 12000
  const context = { eligibleIds: prepared.eligibleIds, receipt: null }
  context.transaction = {
    requestKey: payload.requestKey,
    receiptId: () => context.receipt?.receiptId,
    before: async session => {
      const runtime = await load(args, session, deadline)
      await writeAuthority(args, runtime, session)
      const replay = await readEvidencePackageReplay({ runtime, kind: 'BATCH', payload, actorUserId: args.actorUserId, session, deadline })
      if (replay) return replay
      requirePackage(editable(runtime), 'LOCKED')
      const population = await compileReviewPopulation(runtime, session, deadline)
      requirePackage(runtime.stateVersion === payload.expectedStateVersion && new Date(runtime.updatedAt).toISOString() === payload.expectedUpdatedAt
        && population.populationHash === payload.expectedPopulationHash, 'STALE')
      return null
    },
    after: async (session, updatedRuntime) => {
      const decisionAuditIds = []
      for (const id of context.eligibleIds) {
        const evidence = updatedRuntime.framework_state.evidence_pack.evidenceObjects.find(row => row.evidenceObjectId === id)
        const scope = evidencePackageScope(prepared.runtime)
        const audit = await auditService.log({ actorUserId: args.actorUserId,
          action: auditService.AUDIT_ACTIONS.RUNTIME_STATE_MUTATED, resourceType: auditService.RESOURCE_TYPES.RuntimeInstance,
          resourceId: scope.runtimeInstanceId, scope: { ...scope, runtimeInstanceKey: prepared.runtime.runtimeInstanceKey },
          diff: { evidenceDecision: { evidenceObjectId: id, sourceId: evidence.sourceId, reviewStatus: 'ACCEPTED',
            rationale: evidence.reviewRationale ?? null, reviewedBy: String(args.actorUserId), reviewedAt: evidence.acceptanceTimestamp } },
        }, { session, throwOnError: true })
        requirePackage(audit?._id && audit.signature, 'AUDIT_FAILED', 503)
        decisionAuditIds.push(String(audit._id))
      }
      context.receipt = await persistEvidencePackageReceipt({ runtime: prepared.runtime, kind: 'BATCH', payload,
        actorUserId: args.actorUserId, session, deadline,
        body: { inputPopulationHash: payload.expectedPopulationHash, inputStateVersion: payload.expectedStateVersion,
          outputStateVersion: updatedRuntime.stateVersion, acceptedIds: context.eligibleIds, decisionAuditIds } })
    },
  }
  const { reviewRuntimeDiscoveryEvidence } = await import('./runtimeStateMutationService.js')
  const record = await reviewRuntimeDiscoveryEvidence({ ...args, evidenceObjectId: context.eligibleIds[0],
    payload: { expectedUpdatedAt: payload.expectedUpdatedAt, reviewStatus: 'ACCEPTED',
      ...(payload.rationale ? { rationale: payload.rationale } : {}) }, batchContext: context })
  return transaction(async (session, readDeadline) => {
    const runtime = await load(args, session, readDeadline)
    return evidencePackageResult(runtime, record, session, readDeadline, record !== context.receipt)
  })
}
