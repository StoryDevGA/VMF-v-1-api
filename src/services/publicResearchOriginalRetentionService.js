import { originalHash, nativeOriginalPolicyReference, requireOriginal } from './evidenceOriginalContentContract.js'
import { assertPublicResearchCaptureAccess } from './publicResearchSourceAccessContract.js'
import { readPublicResearchOperatingPolicy } from '../config/publicResearchProvider.js'
import { publicResearchHash } from './publicResearchContract.js'

const captureSources = plan => plan?.mode === 'LIVE'
  ? plan.sourceAccess?.sources.filter(source => source.status === 'CAPTURE_ALLOWED') || [] : []
const requireSupportedBasis = sources => requireOriginal(
  sources.every(source => source.basis?.kind === 'PUBLISHER_TERMS'), 'RETENTION_BASIS_UNSUPPORTED')

export const assertNativeOriginalRetentionReady = async plan => {
  const sources = captureSources(plan)
  if (!sources.length) return
  requireSupportedBasis(sources)
  requireOriginal(sources.every(source => source.basis.attribution), 'ATTRIBUTION_REQUIRED')
  const { requireOriginalContentIndexes } = await import('./evidenceOriginalContentService.js')
  await requireOriginalContentIndexes()
}

export const resolveNativeOriginalPolicy = async ({ args, ref, action, session }) => {
  requireOriginal(process.env.APP_ENV === 'development' && process.env.NODE_ENV === 'development', 'ENVIRONMENT_DENIED', 403)
  let certificate = ref.policy?.nativeResearch
  if (action === 'retain') {
    requireOriginal(args.nativePublicResearch === true && args.acquiredWebsiteBinding, 'RETENTION_DENIED', 403)
    const capture = args.acquiredWebsiteBinding.sourceCapture
    const { readNativeOriginalCaptureRun } = await import('./acquisitionRunService.js')
    const row = await readNativeOriginalCaptureRun({ runtime: args.originalResolvedRuntime, actorUserId: args.actorUserId, scopes: args.scopes,
      capture, url: ref.binding.sourceLocator, session })
    const plan = row.publicResearch.plan, current = readPublicResearchOperatingPolicy()
    requireOriginal(current && publicResearchHash(current) === plan.policyHash
      && Date.parse(plan.expiresAt) > Date.now(), 'POLICY_CHANGED')
    assertPublicResearchCaptureAccess(plan.sourceAccess, [ref.binding.sourceLocator])
    certificate = { grant: plan.sourceAccess.sources.find(source => source.url === ref.binding.sourceLocator).basis, capture }
  }
  if (action === 'read') {
    const { assertFreshPublicResearchPermission } = await import('./acquisitionRunService.js')
    await assertFreshPublicResearchPermission({ runtime: args.originalResolvedRuntime, actorUserId: args.actorUserId,
      scopes: args.scopes, permission: 'VMF_VIEW', session })
  }
  requireOriginal(certificate, 'NATIVE_POLICY_INVALID')
  const reference = nativeOriginalPolicyReference({ ...ref, ...certificate })
  if (action === 'read') requireOriginal(originalHash(ref.policy) === originalHash(reference), 'NATIVE_POLICY_INVALID')
  return { reference, generation: reference.policyHash }
}

// Research is already committed and sealed here. Each original has its own
// existing FS-006 transaction; never recast a retention failure as failed research.
export const retainNativeResearchOriginals = async ({ context, response, runtimeInstanceId, scopes, actorUserId, auditRequest }) => {
  const sources = captureSources(context.publicResearchExecution?.plan)
  if (!sources.length) return
  const outcomes = []
  try {
    requireSupportedBasis(sources)
    const { getRuntimeInstance } = await import('./runtimeInstanceService.js')
    const { captureAcquiredWebsiteOriginalContent } = await import('./evidenceOriginalContentService.js')
    for (const [url, acquisition] of context.publicResearchCaptures || []) {
      if (!sources.some(source => source.url === url)) continue
      const current = await getRuntimeInstance({ runtimeInstanceId, scopes,
        customerId: scopes?.customer?._id, tenantId: scopes?.tenant?._id })
      const sourceId = acquisition.source.sourceId
      try {
        const receipt = await captureAcquiredWebsiteOriginalContent({ runtimeInstanceId, scopes, actorUserId, auditRequest,
          sourceId, acquisition, nativePublicResearch: true, payload: {
            requestKey: context.runId, expectedStateVersion: current.stateVersion,
            expectedUpdatedAt: new Date(current.updatedAt).toISOString() } })
        outcomes.push({ sourceId, url, status: 'RETAINED', receipt })
      } catch (error) {
        outcomes.push({ sourceId, url, status: 'UNCONFIRMED', code: error.code || 'UNAVAILABLE', details: error.details || null })
        throw error
      }
    }
    const current = await getRuntimeInstance({ runtimeInstanceId, scopes,
      customerId: scopes?.customer?._id, tenantId: scopes?.tenant?._id })
    response.nativeOriginalRetention = { status: 'RETAINED', outcomes, stateVersion: current.stateVersion,
      updatedAt: new Date(current.updatedAt).toISOString() }
  } catch (error) {
    throw Object.assign(new Error('Research was saved. Original retention needs inspection; it was not retried.'), {
      status: 503, code: 'EVIDENCE_ORIGINAL_RETENTION_UNCONFIRMED', details: { sourceMutationCommitted: true,
        runId: context.runId, attemptId: context.executionAttemptId, acquisitionRun: response.acquisitionRun,
        originalRetention: outcomes, reason: error.code || 'UNAVAILABLE' } })
  }
}
