import { originalHash, requireOriginal, webResearchOriginalPolicyReference } from './evidenceOriginalContentContract.js'
import { readWebResearchCaptureWitness } from './webResearchRunService.js'

// Retention policy is not a licence grant. The stored access observation keeps unknown rights explicit.
export const resolveWebResearchOriginalPolicy = async ({ args, ref, action, session }) => {
  requireOriginal(process.env.APP_ENV === 'development', 'ENVIRONMENT_DENIED', 403)
  const source = args.originalResolvedRuntime?.framework_state?.evidence_pack?.sourceRegistry
    ?.find(row => row.sourceId === ref.binding.sourceId)
  requireOriginal(source?.sourceCapture, 'WEB_RESEARCH_POLICY_INVALID')
  const identity = ref.policy?.webResearch || args.webResearchOriginal
  const witness = await readWebResearchCaptureWitness({ ...args, identity, source, ref, action, session })
  const webResearch = { runId: identity.runId, attemptId: identity.attemptId,
    captureAuditId: witness.auditId, capture: witness.capture, access: witness.access }
  const reference = webResearchOriginalPolicyReference({ ...ref, webResearch })
  if (action === 'read') requireOriginal(originalHash(ref.policy) === originalHash(reference), 'WEB_RESEARCH_POLICY_INVALID')
  return { reference, generation: reference.policyHash }
}
