import { z } from 'zod'
import { createBodyValidator, createParamsValidator } from './shared.js'

const uuid = z.string().uuid()
const hash = z.string().regex(/^[a-f0-9]{64}$/)
const common = { requestKey: uuid, confirm: z.literal(true) }
const expected = { expectedUpdatedAt: z.string().datetime(), expectedStateVersion: z.string().regex(/^rsv2:[a-f0-9-]{36}$/) }
export const batchEvidenceReviewSchema = z.object({ ...common, ...expected, expectedPopulationHash: hash,
  rationale: z.string().trim().min(10).max(2000).optional() }).strict()
export const freezeEvidencePackageSchema = z.object({ ...common, ...expected, completionReceiptId: uuid, expectedBasisHash: hash }).strict()
export const saveEvidencePackageSchema = z.object({ ...common, freezeReceiptId: uuid, expectedMembershipHash: hash }).strict()
export const validateBatchEvidenceReview = createBodyValidator(batchEvidenceReviewSchema)
export const validateFreezeEvidencePackage = createBodyValidator(freezeEvidencePackageSchema)
export const validateSaveEvidencePackage = createBodyValidator(saveEvidencePackageSchema)
export const validateEvidencePackageReceiptParams = createParamsValidator(z.object({
  runtimeInstanceId: z.string().trim().min(1).max(160), receiptId: uuid,
}).strict())
