import { z } from 'zod'
import { generateChecksum } from './governanceAudit/checksumService.js'
import { POST_LOCK_INTAKE_FACTS_VERSION } from './postLockIntakeFactsContract.js'
import { postLockBindingSchema } from './postLockEvidenceIntakeContract.js'
import { postLockHumanIntakeDiffV2, postLockHumanImpactDiffV2 } from './postLockHumanActionAuditContract.js'

export const POST_LOCK_INTAKE_CONTINUITY_VERSION = 'post-lock-intake-continuity-receipt.v2'
export const POST_LOCK_IMPACT_CONTINUITY_VERSION = 'post-lock-impact-continuity-receipt.v2'
const object = shape => z.object(shape).strict()
const id = z.string().regex(/^[a-f0-9]{24}$/)
const token = z.string().min(1).max(240).refine(value => value === value.trim())
const hash = z.string().regex(/^[a-f0-9]{64}$/)
const stateVersion = z.string().regex(/^rsv2:[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/)
const itemSchema = object({
  evidenceId: token, contentHash: z.string().regex(/^sha256:[a-f0-9]{64}$/), binding: postLockBindingSchema,
})
const refSchema = object({ recordId: id, recordVersion: token, recordHash: hash })
const common = { recordVersion: token, item: itemSchema, itemLocatorHash: hash, factsHash: hash }
const intakeReceipt = object({
  contractVersion: z.literal(POST_LOCK_INTAKE_CONTINUITY_VERSION), ...common, submittedBy: id,
})
const impactReceipt = object({
  contractVersion: z.literal(POST_LOCK_IMPACT_CONTINUITY_VERSION), ...common,
  intakeRef: refSchema, disposition: token, rationale: z.string().trim().min(1).max(2000), reviewedBy: id,
})
const successorTarget = object({
  customerId: id, tenantId: id, predecessorRuntimeId: id, runtimeInstanceId: id,
  revisionNumber: z.number().int().positive(), stateVersion,
})
const factKeys = ['evidenceTypeKey', 'acquisitionModeKey', 'regionKey', 'disclosureKey', 'governedLicenceKey']
const verifiedFactSet = facts => facts && Object.keys(facts).length === factKeys.length && factKeys.every((key, index) => {
  if (!Object.hasOwn(facts, key)) return false
  const fact = facts[key]
  return fact?.status === 'VERIFIED' && token.safeParse(fact.value).success && refSchema.safeParse(fact.reference).success
    || index >= 2 && fact?.status === 'NOT_APPLICABLE' && Object.keys(fact).length === 1
})
const same = (left, right) => generateChecksum(left) === generateChecksum(right)
const fail = reason => ({ status: 'BLOCKED', reason, proof: null })

const receiptWithSchema = async (reader, kind, reference, schema) => {
  if (!refSchema.safeParse(reference).success) return null
  const result = await reader(kind, reference)
  if (!result || !same(result.reference, reference)) return null
  const parsed = schema.safeParse(result.material)
  if (!parsed.success) return null
  const actor = kind === 'intake' ? parsed.data.submittedBy : parsed.data.reviewedBy
  return actor === result.actorUserId ? parsed.data : null
}

// The caller supplies the fresh server-resolved evidence and locator, not client assertions.
// An intact material proof is still separate from current action authority and the write.
export const verifyPostLockIntakeContinuity = async ({
  verifiedFacts, itemLocatorHash, intakeRef, admission, readVerifiedContinuityReceipt, readVerifiedHumanActionReceipt,
}) => {
  if (verifiedFacts?.status !== 'VERIFIED' || verifiedFacts.contractVersion !== POST_LOCK_INTAKE_FACTS_VERSION
    || !Array.isArray(verifiedFacts.blockers) || verifiedFacts.blockers.length !== 0
    || !hash.safeParse(itemLocatorHash).success || !hash.safeParse(verifiedFacts.factsHash).success
    || !itemSchema.safeParse(verifiedFacts.item).success
    || !verifiedFactSet(verifiedFacts.facts)) return fail('INTAKE_FACTS_UNVERIFIED')
  const material = { contractVersion: verifiedFacts.contractVersion, item: verifiedFacts.item, facts: verifiedFacts.facts }
  if (generateChecksum(material) !== verifiedFacts.factsHash) return fail('INTAKE_FACTS_CHANGED')

  const matchesItem = row => row && same(row.item, material.item)
    && row.factsHash === verifiedFacts.factsHash && row.itemLocatorHash === itemLocatorHash
  const human = typeof readVerifiedHumanActionReceipt === 'function'
  const reader = human ? readVerifiedHumanActionReceipt : readVerifiedContinuityReceipt
  const intake = await receiptWithSchema(reader, 'intake', intakeRef, human ? postLockHumanIntakeDiffV2 : intakeReceipt)
  if (!matchesItem(intake)) return fail('INTAKE_RECEIPT_MISMATCH')

  const proof = { intakeRef, factsHash: intake.factsHash, itemLocatorHash }
  if (admission === undefined) return { status: 'VERIFIED', reason: null, proof }

  const { impactRef, allowedDispositions, resolvedSuccessor, expectedSuccessor } = admission
  const impact = await receiptWithSchema(reader, 'impact', impactRef, human ? postLockHumanImpactDiffV2 : impactReceipt)
  if (!matchesItem(impact) || !same(impact.intakeRef, intakeRef)
    || human && (impact.submissionId !== intake.submissionId || impact.evidenceRowId !== intake.evidenceRowId
      || impact.submissionRequestDigest !== intake.requestDigest)) return fail('IMPACT_RECEIPT_MISMATCH')
  if (impact.disposition !== 'SUCCESSOR_REVISION_REQUIRED'
    || !Array.isArray(allowedDispositions) || !allowedDispositions.includes(impact.disposition)) {
    return fail('IMPACT_DISPOSITION_BLOCKED')
  }
  const target = successorTarget.safeParse(resolvedSuccessor)
  const expected = successorTarget.safeParse(expectedSuccessor)
  const predecessor = material.item.binding
  if (!target.success || !expected.success || !same(target.data, expected.data)
    || target.data.customerId !== predecessor.customerId || target.data.tenantId !== predecessor.tenantId
    || target.data.predecessorRuntimeId !== predecessor.runtimeInstanceId || target.data.runtimeInstanceId === predecessor.runtimeInstanceId
    || target.data.revisionNumber !== predecessor.revisionNumber + 1) return fail('SUCCESSOR_TARGET_STALE')

  return { status: 'VERIFIED', reason: null, proof: { ...proof, impactRef, target: target.data } }
}
