import { randomUUID } from 'node:crypto'
import mongoose from 'mongoose'
import { z } from 'zod'
import WebResearchRun from '../models/WebResearchRun.js'
import AuditLog from '../models/AuditLog.js'
import auditService from './auditService.js'
import logger from '../config/logger.js'
import { getRuntimeInstance } from './runtimeInstanceService.js'
import { assertFreshPublicResearchPermission } from './acquisitionRunService.js'
import { isRuntimeLocked, isRuntimeLifecycleTruthImmutable } from './runtimeActionPolicyService.js'
import { attachNativeControlledReplayIsolation, assertNoControlledReplayIsolation } from './controlledReplayIsolationService.js'
import { readWebResearchProvider } from '../config/webResearchProvider.js'
import { createOpenAiWebResearchProvider } from './openAiWebResearchProvider.js'
import { validateWebResearchInput, webResearchInputSchema, webResearchBinding, researchHash, webResearchError, WEB_RESEARCH_VERSION } from './webResearchProvider.js'
import { originalHash, requireOriginal } from './evidenceOriginalContentContract.js'

export const webResearchStartSchema = z.object({ requestKey: z.string().uuid().regex(/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/), input: webResearchInputSchema }).strict()
const work = new Map()
const scopeFor = runtime => ({ customerId: runtime.customerId, tenantId: runtime.tenantId,
  runtimeInstanceId: runtime.runtimeInstanceId || runtime.id || runtime._id })
const fail = (reason, status = 409) => { throw webResearchError(reason, {}, status) }
const transaction = async fn => {
  const session = await mongoose.startSession()
  try { let result; await session.withTransaction(async () => { result = await fn(session) }, {
    readConcern: { level: 'snapshot' }, writeConcern: { w: 'majority' }, timeoutMS: 12000, maxCommitTimeMS: 2000,
  }); return result } finally { await session.endSession() }
}
// Admission snapshots only identity/brief metadata. Original and candidate stores stay separate owners.

const loadRuntime = async (args, permission = 'VMF_VIEW', session = null) => {
  const runtime = await getRuntimeInstance({ scopes: args.scopes, runtimeInstanceId: args.runtimeInstanceId,
    session, maxTimeMS: 2000, metadataMaxTimeMS: 2000 })
  await assertFreshPublicResearchPermission({ actorUserId: args.actorUserId, scopes: args.scopes, runtime, permission, session })
  if (permission === 'VMF_UPDATE') {
    await attachNativeControlledReplayIsolation(runtime, { session })
    assertNoControlledReplayIsolation(runtime)
    if (runtime.status !== 'ACTIVE' || isRuntimeLocked({ runtimeInstance: runtime })
      || isRuntimeLifecycleTruthImmutable(runtime.framework_state)) fail('REVISION_NOT_EDITABLE')
  }
  return runtime
}
export const requireWebResearchStorage = async () => {
  let indexes
  try { indexes = await WebResearchRun.collection.indexes() } catch { fail('STORAGE_NOT_READY', 503) }
  for (const [key, options] of WebResearchRun.schema.indexes()) {
    const index = indexes.find(item => item.name === options.name)
    if (!index || JSON.stringify(index.key) !== JSON.stringify(key) || Boolean(index.unique) !== Boolean(options.unique)
      || JSON.stringify(index.partialFilterExpression) !== JSON.stringify(options.partialFilterExpression)) fail('STORAGE_NOT_READY', 503)
  }
}
const audit = async (args, row, phase, diff, session) => {
  const entry = await auditService.log({ actorUserId: args.actorUserId,
    action: auditService.AUDIT_ACTIONS.RUNTIME_ACQUISITION_RECORDED, resourceType: auditService.RESOURCE_TYPES.RuntimeInstance,
    resourceId: row.runtimeInstanceId, requestId: args.requestId,
    scope: { ...scopeFor(row), runtimeInstanceKey: row.runtimeInstanceKey },
    diff: { contractVersion: WEB_RESEARCH_VERSION, runId: row.runId, executionAttemptId: row.attemptId,
      phase, requestFingerprint: row.fingerprint, ...diff },
  }, { session, throwOnError: true })
  if (!entry?._id || !entry.verifySignature()) fail('AUDIT_UNAVAILABLE', 503)
  return entry._id
}
const project = row => ({ contractVersion: row.contractVersion, runId: row.runId, attemptId: row.attemptId,
  scope: { customerId: String(row.customerId), tenantId: String(row.tenantId), runtimeInstanceId: String(row.runtimeInstanceId), runtimeInstanceKey: row.runtimeInstanceKey },
  status: row.status, active: row.active, input: row.input, provider: row.provider, model: row.model,
  createdAt: row.createdAt, deadlineAt: row.deadlineAt, completedAt: row.completedAt || null,
  result: row.result || null, reason: row.reason || null, admissionAuditId: String(row.admissionAuditId),
  terminalAuditId: row.terminalAuditId ? String(row.terminalAuditId) : null })
const verify = async row => {
  if ((row.status === 'RUNNING') !== row.active || row.active && row.terminalAuditId) fail('RECEIPT_UNVERIFIED', 503)
  if (row.fingerprint !== researchHash(JSON.stringify({ input: row.input, binding: row.binding }))) fail('RECEIPT_UNVERIFIED', 503)
  for (const [id, phase] of [[row.admissionAuditId, 'ADMITTED'], ...(row.terminalAuditId ? [[row.terminalAuditId, 'TERMINAL']] : [])]) {
    const entry = await AuditLog.findOne({ _id: id, resourceId: row.runtimeInstanceId,
      'scope.customerId': row.customerId, 'scope.tenantId': row.tenantId }).maxTimeMS(2000)
    if (!entry?.verifySignature() || entry.action !== auditService.AUDIT_ACTIONS.RUNTIME_ACQUISITION_RECORDED
      || String(entry.actorUserId) !== String(row.actorUserId) || entry.diff?.contractVersion !== WEB_RESEARCH_VERSION
      || entry.diff.runId !== row.runId || entry.diff.executionAttemptId !== row.attemptId
      || entry.diff.requestFingerprint !== row.fingerprint || entry.diff.phase !== phase
      || phase === 'ADMITTED' && (entry.diff.inputHash !== researchHash(JSON.stringify(row.input))
        || entry.diff.provider !== row.provider || entry.diff.model !== row.model || entry.diff.briefHash !== row.briefHash)
      || phase === 'TERMINAL' && (entry.diff.status !== row.status || entry.diff.resultHash !== row.resultHash
        || (entry.diff.reason || null) !== (row.reason || null))) fail('RECEIPT_UNVERIFIED', 503)
  }
  if (!row.active && (!row.terminalAuditId || row.resultHash !== researchHash(JSON.stringify(row.result || null)))) fail('RECEIPT_UNVERIFIED', 503)
  return project(row)
}
const finish = async (args, row, status, result, reason, expired = false) => transaction(async session => {
  const filter = { ...scopeFor(row), runId: row.runId, attemptId: row.attemptId, active: true, status: 'RUNNING',
    ownerToken: row.ownerToken, deadlineAt: expired ? { $lte: new Date() } : { $gt: new Date() } }
  const current = await WebResearchRun.findOne(filter).session(session).lean()
  if (!current) return false
  if (expired) result = current.result || null
  const resultHash = researchHash(JSON.stringify(result || null))
  const terminalAuditId = await audit(args, row, 'TERMINAL', { status, reason: reason || null, resultHash }, session)
  const updated = await WebResearchRun.updateOne(filter, { $set: { active: false, status, result, reason,
    completedAt: new Date(), terminalAuditId, resultHash } }, { session, runValidators: true })
  if (updated.modifiedCount !== 1) fail('RUN_CHANGED')
  return true
})
const expire = async (args, row) => {
  if (row.active && new Date(row.deadlineAt).getTime() <= Date.now()) {
    work.get(row.runId)?.abort()
    await finish({ ...args, actorUserId: row.actorUserId }, row, 'INTERRUPTED', row.result || null, 'DEADLINE_EXPIRED_PROVIDER_OUTCOME_UNKNOWN', true)
    return WebResearchRun.findOne({ ...scopeFor(row), runId: row.runId }).select('+ownerToken').lean()
  }
  return row
}
const execute = async (args, row, config) => {
  const controller = new AbortController(); work.set(row.runId, controller)
  const timer = setTimeout(() => controller.abort(), Math.max(1, new Date(row.deadlineAt).getTime() - Date.now()))
  try {
    await assertWebResearchExecution(args, row)
    const provider = createOpenAiWebResearchProvider({ config })
    const research = await provider.research(row.input, { signal: controller.signal })
    const { completeWebResearch } = await import('./webResearchPipelineService.js')
    const { status, result, reason } = await completeWebResearch(args, row, research, controller.signal, provider)
    await finish(args, row, status, result, reason)
  } catch (error) {
    const reason = typeof error.code === 'string' && error.code.startsWith('WEB_RESEARCH_') ? error.code : 'EXECUTION_FAILED'
    // Only controlled provider errors expose safe metadata; never persist arbitrary error messages.
    const current = await WebResearchRun.findOne({ ...scopeFor(row), runId: row.runId }).select('+ownerToken').lean()
    const result = { ...(current?.result || {}), ...(reason.startsWith('WEB_RESEARCH_') ? { failure: error.details } : {}) }
    if (current && new Date(current.deadlineAt).getTime() <= Date.now()) await expire(args, current)
    else await finish(args, row, 'FAILED', result, reason)
  } finally { clearTimeout(timer); work.delete(row.runId) }
}

export const startWebResearch = async args => {
  if (process.env.APP_ENV !== 'development') fail('ENVIRONMENT_UNAVAILABLE', 403)
  const parsed = webResearchStartSchema.safeParse(args.payload)
  if (!parsed.success) fail('INPUT_INVALID', 422)
  const input = validateWebResearchInput(parsed.data.input)
  const config = readWebResearchProvider()
  const runtime = await loadRuntime(args, 'VMF_UPDATE')
  await requireWebResearchStorage()
  const scope = { ...scopeFor(runtime), actorUserId: args.actorUserId }
  const binding = webResearchBinding(runtime)
  const fingerprint = researchHash(JSON.stringify({ input, binding }))
  const requestKey = parsed.data.requestKey
  const findExisting = async session => {
    const exact = await WebResearchRun.findOne({ ...scope, requestKeys: requestKey }).select('+ownerToken').session(session).lean()
    if (exact && exact.fingerprint !== fingerprint) fail('REQUEST_KEY_CONFLICT')
    return exact || WebResearchRun.findOne({ ...scope, fingerprint, active: true }).select('+ownerToken').session(session).lean()
  }
  let admitted = false, row
  const { saveWebResearchBrief, webResearchBriefHash } = await import('./runtimeStateMutationService.js')
  const briefInputs = { companyName: input.companyName, companyWebsite: input.websiteUrl,
    websiteSources: [input.websiteUrl], targetOffer: input.productService, marketRegion: input.marketRegion, notes: input.researchBrief }
  const briefHash = webResearchBriefHash(briefInputs)
  const before = async session => {
    admitted = false
    const found = await findExisting(session)
    if (!found) {
      if (!config.ready) fail(config.reason, 503)
      return null
    }
    if (!found.requestKeys.includes(requestKey)) {
      if (found.requestKeys.length >= 100) fail('REQUEST_ALIAS_LIMIT')
      const update = await WebResearchRun.updateOne({ ...scope, runId: found.runId, active: true },
        { $addToSet: { requestKeys: requestKey } }, { session, runValidators: true })
      if (update.modifiedCount !== 1) fail('ADMISSION_CHANGED')
      await audit(args, found, 'DEDUPLICATED', { requestKey }, session)
    }
    row = found
    return { runId: found.runId, attemptId: found.attemptId }
  }
  const admit = async (session, fresh) => {
    if (JSON.stringify(webResearchBinding(fresh)) !== JSON.stringify(binding)
      || webResearchBriefHash(fresh.framework_state?.evidence_pack?.inputs) !== briefHash) fail('REVISION_CHANGED')
    const candidate = { ...scope, runtimeInstanceKey: runtime.runtimeInstanceKey, contractVersion: WEB_RESEARCH_VERSION,
      runId: randomUUID(), attemptId: randomUUID(), requestKeys: [requestKey], fingerprint, input, binding, briefHash,
      provider: config.provider, model: config.model, ownerToken: randomUUID(), active: true, status: 'RUNNING',
      createdAt: new Date(), deadlineAt: new Date(Date.now() + 600000) }
    candidate.admissionAuditId = await audit(args, candidate, 'ADMITTED', { inputHash: researchHash(JSON.stringify(input)),
      provider: config.provider, model: config.model, briefHash }, session)
    const [saved] = await WebResearchRun.create([candidate], { session })
    admitted = true
    row = saved.toObject()
  }
  // Resolve replays before considering a brief mutation. The transactional hook
  // repeats this check so a losing unique-key request cannot change the brief.
  const existing = await findExisting(null)
  if (existing) await expire(args, existing)
  try {
    if (existing && (existing.requestKeys.includes(requestKey) || new Date(existing.deadlineAt).getTime() > Date.now())) {
      await transaction(before)
    } else {
      const saved = await saveWebResearchBrief({ actorUserId: args.actorUserId, scopes: args.scopes,
        runtimeInstanceId: args.runtimeInstanceId, auditRequest: { requestId: args.requestId }, expectedBinding: binding,
        inputs: briefInputs, receiptTransaction: { before, after: admit,
          failureCode: 'WEB_RESEARCH_ADMISSION_FINALIZATION_UNVERIFIED',
          failureMessage: 'The brief and admission may be saved. No research was dispatched; inspect this request.' } })
      if (saved.briefUnchanged) await transaction(async session => {
        if (await before(session)) return
        await admit(session, await loadRuntime(args, 'VMF_UPDATE', session))
      })
    }
  } catch (error) {
    // A uniqueness conflict rolls back both the changed brief and admission.
    // Resolving the winner never redispatches its provider request.
    if (error.code === 11000) return startWebResearchAfterRace(args, { scope, requestKey, fingerprint })
    if (error.details?.sourceMutationCommitted && admitted && row) {
      await finish(args, row, 'FAILED', null, 'ADMISSION_FINALIZATION_UNVERIFIED')
    }
    throw error
  }
  if (!row) fail('ADMISSION_UNVERIFIED', 503)
  const response = { run: await verify(row), replay: !admitted }
  if (admitted) void execute(args, row, config).catch(() => logger.error({ runId: row.runId }, 'Web research terminal receipt unavailable; inspect the recorded run.'))
  return response
}

const startWebResearchAfterRace = async (args, { scope, requestKey, fingerprint }) => {
  const row = await transaction(async session => {
    const exact = await WebResearchRun.findOne({ ...scope, requestKeys: requestKey }).session(session).lean()
    if (exact && exact.fingerprint !== fingerprint) fail('REQUEST_KEY_CONFLICT')
    if (exact) return exact
    const active = await WebResearchRun.findOne({ ...scope, fingerprint, active: true }).session(session).lean()
    if (!active) fail('ADMISSION_CHANGED')
    if (active.requestKeys.length >= 100) fail('REQUEST_ALIAS_LIMIT')
    await WebResearchRun.updateOne({ ...scope, runId: active.runId, active: true }, { $addToSet: { requestKeys: requestKey } }, { session, runValidators: true })
    await audit(args, active, 'DEDUPLICATED', { requestKey }, session)
    return active
  })
  return { run: await verify(row), replay: true }
}
export const getWebResearchRuns = async args => {
  const runtime = await loadRuntime(args)
  await requireWebResearchStorage()
  const query = { ...scopeFor(runtime), ...(args.runId ? { runId: args.runId } : {}),
    ...(args.query?.requestKey ? { requestKeys: args.query.requestKey, actorUserId: args.actorUserId } : {}) }
  const rows = await WebResearchRun.find(query).select('+ownerToken').sort({ createdAt: -1, _id: -1 }).limit(args.runId ? 1 : 10).maxTimeMS(2000).lean()
  if (args.runId && !rows.length) fail('RUN_NOT_FOUND', 404)
  const runs = []
  for (const row of rows) runs.push(await verify(await expire(args, row)))
  return args.runId || args.query?.requestKey ? { run: runs[0] || null } : { runs, historyLimit: 10,
    readiness: readWebResearchProvider().ready ? 'READY' : 'PROVIDER_NOT_CONFIGURED' }
}

export { webResearchBinding } from './webResearchProvider.js'

const activeOwner = row => ({ ...scopeFor(row), runId: row.runId, attemptId: row.attemptId,
  ownerToken: row.ownerToken, active: true, status: 'RUNNING', deadlineAt: { $gt: new Date() } })
export const assertWebResearchOwner = async (row, session = null) => {
  const current = await WebResearchRun.findOne(activeOwner(row)).session(session).maxTimeMS(2000).lean()
  if (!current) fail('RUN_OWNERSHIP_LOST')
  return current
}
export const assertWebResearchExecution = async (args, row) => {
  await assertWebResearchOwner(row)
  const runtime = await loadRuntime(args, 'VMF_UPDATE')
  const { webResearchBriefHash } = await import('./runtimeStateMutationService.js')
  if (JSON.stringify(webResearchBinding(runtime)) !== JSON.stringify(row.binding)
    || webResearchBriefHash(runtime.framework_state?.evidence_pack?.inputs) !== row.briefHash) fail('PUBLICATION_BASIS_CHANGED')
  return runtime
}
export const recordWebResearchProgress = async (args, row, phase, result) => transaction(async session => {
  await assertWebResearchOwner(row, session)
  await audit(args, row, phase, { resultHash: researchHash(JSON.stringify(result)) }, session)
  const changed = await WebResearchRun.updateOne(activeOwner(row), { $set: { phase, result } }, { session, runValidators: true })
  if (changed.modifiedCount !== 1) fail('RUN_OWNERSHIP_LOST')
})
export const recordWebResearchCapture = async (args, row, capture) => transaction(async session => {
  const current = await assertWebResearchOwner(row, session)
  if (current.captures.some(item => item.capture.sourceId === capture.capture.sourceId)) fail('CAPTURE_ALREADY_RECORDED')
  const auditId = await audit(args, row, 'CAPTURE', { captureHash: originalHash(capture) }, session)
  const witness = { ...capture, auditId: String(auditId) }
  const changed = await WebResearchRun.updateOne(activeOwner(row), { $push: { captures: witness } }, { session, runValidators: true })
  if (changed.modifiedCount !== 1) fail('RUN_OWNERSHIP_LOST')
  return witness
})
export const readWebResearchCaptureWitness = async ({ identity, source, ref, action, session, actorUserId, scopes, originalResolvedRuntime }) => {
  requireOriginal(identity?.runId && identity?.attemptId, 'WEB_RESEARCH_POLICY_INVALID')
  const row = await WebResearchRun.findOne({ customerId: ref.binding.customerId, tenantId: ref.binding.tenantId,
    runtimeInstanceId: ref.binding.runtimeInstanceId, runId: identity.runId, attemptId: identity.attemptId }).select('+ownerToken').session(session).lean()
  requireOriginal(row, 'WEB_RESEARCH_POLICY_INVALID')
  if (action === 'retain') requireOriginal(identity.ownerToken === row.ownerToken && row.active
    && new Date(row.deadlineAt).getTime() > Date.now() && String(actorUserId) === String(row.actorUserId), 'RETENTION_DENIED', 403)
  await assertFreshPublicResearchPermission({ actorUserId, scopes, runtime: originalResolvedRuntime,
    permission: action === 'read' ? 'VMF_VIEW' : 'VMF_UPDATE', session })
  const found = row.captures.filter(item => item.capture.sourceId === source.sourceId)
  requireOriginal(found.length === 1, 'WEB_RESEARCH_POLICY_INVALID')
  const witness = found[0], { auditId, ...capture } = witness
  requireOriginal(witness.byteHash === ref.byteHash && witness.url === ref.binding.sourceLocator
    && originalHash(witness.capture) === originalHash(source.sourceCapture), 'WEB_RESEARCH_POLICY_INVALID')
  const entry = await AuditLog.findOne({ _id: auditId, resourceId: row.runtimeInstanceId,
    'scope.customerId': row.customerId, 'scope.tenantId': row.tenantId }).session(session).maxTimeMS(2000)
  requireOriginal(entry?.verifySignature() && entry.action === auditService.AUDIT_ACTIONS.RUNTIME_ACQUISITION_RECORDED
    && String(entry.actorUserId) === String(row.actorUserId) && entry.diff?.runId === row.runId
    && entry.diff?.executionAttemptId === row.attemptId && entry.diff?.phase === 'CAPTURE'
    && entry.diff?.captureHash === originalHash(capture), 'RECEIPT_INVALID', 503)
  return witness
}
export const webResearchPublicationTransaction = (args, row, phase, contributionHash, sourceId) => {
  const phaseKey = `${phase}:${sourceId}`
  const read = async session => {
    const current = await WebResearchRun.findOne({ ...scopeFor(row), runId: row.runId, attemptId: row.attemptId }).session(session).lean()
    const receipt = current?.publications?.find(item => item.phaseKey === phaseKey)
    if (receipt && receipt.contributionHash !== contributionHash) fail('PUBLICATION_CONFLICT')
    if (receipt) {
      const { auditId, ...signedReceipt } = receipt
      const entry = await AuditLog.findOne({ _id: auditId, resourceId: row.runtimeInstanceId,
        'scope.customerId': row.customerId, 'scope.tenantId': row.tenantId }).session(session).maxTimeMS(2000)
      if (!entry?.verifySignature() || entry.action !== auditService.AUDIT_ACTIONS.RUNTIME_ACQUISITION_RECORDED
        || String(entry.actorUserId) !== String(row.actorUserId) || entry.diff?.runId !== row.runId
        || entry.diff.executionAttemptId !== row.attemptId || entry.diff.phase !== 'PUBLICATION'
        || entry.diff.receiptHash !== originalHash(signedReceipt)) fail('RECEIPT_UNVERIFIED', 503)
      const root = await AuditLog.findOne({ _id: receipt.saveAuditId, resourceId: row.runtimeInstanceId,
        'scope.customerId': row.customerId, 'scope.tenantId': row.tenantId }).session(session).maxTimeMS(2000)
      const publication = root?.diff?.webResearchPublication
      if (!root?.verifySignature() || root.action !== auditService.AUDIT_ACTIONS.RUNTIME_STATE_MUTATED
        || String(root.actorUserId) !== String(row.actorUserId) || publication?.runId !== row.runId
        || publication.phase !== phase || publication.contributionHash !== contributionHash
        || JSON.stringify(publication.sourceIds) !== JSON.stringify(receipt.sourceIds)
        || JSON.stringify(publication.evidenceObjectIds) !== JSON.stringify(receipt.evidenceObjectIds)) fail('RECEIPT_UNVERIFIED', 503)
    }
    return receipt || null
  }
  return { phase, contributionHash, requestKey: row.runId,
    failureCode: 'WEB_RESEARCH_PUBLICATION_UNVERIFIED',
    failureMessage: 'The source save committed, but graph readback is unverified. No publication was retried.',
    readReplay: () => read(null),
    before: async session => { const receipt = await read(session); if (receipt) return receipt; await assertWebResearchOwner(row, session); return null },
    after: async (session, runtime, saveAudit) => {
      const publication = saveAudit.diff?.webResearchPublication
      if (!saveAudit.verifySignature() || publication?.runId !== row.runId || publication.phase !== phase
        || publication.contributionHash !== contributionHash || !publication.sourceIds?.includes(sourceId)) fail('RECEIPT_UNVERIFIED', 503)
      const receipt = { phaseKey, contributionHash, sourceId, sourceIds: publication.sourceIds,
        evidenceObjectIds: publication.evidenceObjectIds, stateVersion: runtime.stateVersion,
        updatedAt: new Date(runtime.updatedAt).toISOString(), saveAuditId: String(saveAudit._id) }
      const auditId = await audit(args, row, 'PUBLICATION', { receiptHash: originalHash(receipt) }, session)
      const changed = await WebResearchRun.updateOne(activeOwner(row), { $push: { publications: { ...receipt, auditId: String(auditId) } } }, { session, runValidators: true })
      if (changed.modifiedCount !== 1) fail('RUN_OWNERSHIP_LOST')
    },
  }
}
