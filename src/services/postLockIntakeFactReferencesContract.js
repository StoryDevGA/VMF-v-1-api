import { z } from 'zod'

export const POST_LOCK_INTAKE_FACTS_VERSION = 'post-lock-intake-facts.v2'

export const postLockFactReceiptReference = z.object({
  recordId: z.string().min(1).max(240).refine(value => value.trim() === value),
  recordVersion: z.string().min(1).max(240).refine(value => value.trim() === value),
  recordHash: z.string().regex(/^[a-f0-9]{64}$/),
}).strict()

export const postLockIntakeFactReferencesSchema = z.object({
  contractVersion: z.literal(POST_LOCK_INTAKE_FACTS_VERSION),
  evidenceTypeKey: postLockFactReceiptReference.optional(), acquisitionModeKey: postLockFactReceiptReference.optional(),
  regionKey: postLockFactReceiptReference.optional(), disclosureKey: postLockFactReceiptReference.optional(),
  governedLicenceKey: postLockFactReceiptReference.optional(),
}).strict()
