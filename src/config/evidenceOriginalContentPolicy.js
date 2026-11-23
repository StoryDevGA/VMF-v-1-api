import { z } from 'zod'
import { originalBindingSchema, originalInputKindSchema, originalHash, originalPolicyReferenceSchema,
  requireOriginal } from '../services/evidenceOriginalContentContract.js'

const profile = z.object({ actorUserId: z.string().regex(/^[a-f0-9]{24}$/), binding: originalBindingSchema,
  inputKind: originalInputKindSchema, byteHash: z.string().regex(/^sha256:[a-f0-9]{64}$/),
  retain: z.boolean(), read: z.boolean(), rightsEvidence: z.literal('SELF_AUTHORED_SYNTHETIC_QA_FIXTURE') }).strict()
export const originalFixturePolicySchema = z.object({ contractVersion: z.literal('fs006-original-dev-test-policy.v1'),
  policyId: z.literal('FS-006'), policyVersion: z.literal('0.2'),
  effectiveEnvironment: z.literal('DEVELOPMENT_TEST'), effectiveDate: z.literal('2026-11-19'), retentionDays: z.literal(30),
  productPolicy: z.object({ licensing: z.literal('OPEN'), access: z.literal('OPEN'), audit: z.literal('OPEN'),
    deletion: z.literal('OPEN'), hold: z.literal('OPEN') }).strict(), profiles: z.array(profile).min(1).max(32) }).strict()

// Explicit server-owned synthetic fixture authority only; no customer default.
export const resolveOriginalFixturePolicy = (request, values = process.env) => {
  requireOriginal(values.APP_ENV === 'development' && values.NODE_ENV !== 'production'
    && values.FS006_ORIGINAL_FIXTURE_ENABLED === 'true', 'FIXTURE_DISABLED', 403)
  const raw = values.FS006_ORIGINAL_FIXTURE_POLICY
  requireOriginal(typeof raw === 'string' && Buffer.byteLength(raw) <= 65536, 'POLICY_UNAVAILABLE', 503)
  let parsed
  try { parsed = originalFixturePolicySchema.safeParse(JSON.parse(raw)) } catch { /* fail closed below */ }
  requireOriginal(parsed?.success, 'POLICY_UNAVAILABLE', 503)
  const policy = parsed.data
  requireOriginal(Date.now() >= Date.parse(policy.effectiveDate), 'POLICY_UNAVAILABLE', 503)
  const matches = policy.profiles.filter(item => item.actorUserId === String(request.actorUserId)
    && originalHash(item.binding) === originalHash(request.binding) && item.inputKind === request.inputKind && item.byteHash === request.byteHash)
  requireOriginal(matches.length === 1, 'FIXTURE_SCOPE_DENIED', 403)
  const reference = originalPolicyReferenceSchema.parse({ policyId: policy.policyId, policyVersion: policy.policyVersion,
    effectiveEnvironment: policy.effectiveEnvironment, effectiveDate: policy.effectiveDate, retentionDays: policy.retentionDays,
    policyHash: originalHash(policy) })
  return { reference, generation: reference.policyHash, profile: matches[0] }
}
