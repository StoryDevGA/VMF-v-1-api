import { z } from 'zod'
import { postLockBindingSchema } from './postLockEvidenceIntakeContract.js'

export const POST_LOCK_SUBMISSION_AUDIT_V2 = 'post-lock-evidence-association.v2'
export const POST_LOCK_IMPACT_AUDIT_V2 = 'post-lock-impact-decision.v2'
export const POST_LOCK_HUMAN_RECEIPT_ACTIONS = Object.freeze({
  intake: 'POST_LOCK_EVIDENCE_SUBMITTED', impact: 'POST_LOCK_IMPACT_DECISION_RECORDED',
})
const object = shape => z.object(shape).strict()
const id = z.string().regex(/^[a-f0-9]{24}$/)
const hash = z.string().regex(/^[a-f0-9]{64}$/)
const text = z.string().min(1).max(240)
const item = object({
  evidenceId: text, contentHash: z.string().regex(/^sha256:[a-f0-9]{64}$/), binding: postLockBindingSchema,
})
const receiptRef = object({ recordId: id, recordVersion: text, recordHash: hash })
const common = {
  recordVersion: z.literal('v2'), item, factsHash: hash, itemLocatorHash: hash, submissionId: hash, evidenceRowId: id,
}
export const postLockHumanIntakeDiffV2 = object({
  ...common, contractVersion: z.literal(POST_LOCK_SUBMISSION_AUDIT_V2),
  requestDigest: hash, submittedBy: id, sourceRowId: id, licenceMappingReference: receiptRef,
  submittedAt: z.string().datetime().refine(value => new Date(value).toISOString() === value),
})
export const postLockHumanImpactDiffV2 = object({
  ...common, contractVersion: z.literal(POST_LOCK_IMPACT_AUDIT_V2), intakeRef: receiptRef,
  submissionRequestDigest: hash, decisionHash: hash, previousDecisionHash: hash.nullable(),
  disposition: text, rationale: z.string().trim().min(1).max(2000), reviewedBy: id,
  decidedAt: z.string().datetime().refine(value => new Date(value).toISOString() === value),
})

// The action transaction supplies verified facts and the actual human actor. This signs no producer claims.
export const buildPostLockHumanAuditEvent = ({ operation, actorUserId, material }) => {
  const diff = operation === 'intake' ? postLockHumanIntakeDiffV2.parse(material)
    : operation === 'impact' ? postLockHumanImpactDiffV2.parse(material) : null
  if (!diff || actorUserId !== (operation === 'intake' ? diff.submittedBy : diff.reviewedBy)) {
    throw new Error('The human action receipt does not match the submitting or reviewing actor.')
  }
  const { customerId, tenantId, runtimeInstanceId, runtimeInstanceKey } = diff.item.binding
  return {
    action: POST_LOCK_HUMAN_RECEIPT_ACTIONS[operation], actorUserId, actorType: 'USER',
    isSystemEvent: false, resourceType: 'RuntimeInstance', resourceId: runtimeInstanceId,
    scope: { customerId, tenantId, runtimeInstanceId, runtimeInstanceKey }, diff,
  }
}
