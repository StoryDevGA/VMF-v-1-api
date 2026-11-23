import { z } from 'zod'
import { createBodyValidator } from './shared.js'
import { neutralRequestSchema } from '../services/evidenceNeutralQualificationContract.js'

const id = z.string().regex(/^[a-f0-9]{24}$/)
const text = z.string().min(1).max(240).refine(value => value === value.trim())
const scope = { customerId: id, tenantId: id }
const validate = (schema, target) => (req, res, next) => {
  const parsed = schema.safeParse(req[target])
  if (!parsed.success) return res.status(422).json({ error: { code: 'VALIDATION_FAILED',
    message: 'Neutral qualification request is invalid.', requestId: req.requestId } })
  req.neutralQualificationQuery = target === 'query' ? parsed.data : req.neutralQualificationQuery
  return next()
}
export const validateNeutralParams = validate(z.object({ runtimeInstanceId: text, evidenceObjectId: text }).strict(), 'params')
export const validateNeutralReceiptParams = validate(z.object({ runtimeInstanceId: text, evidenceObjectId: text, receiptId: z.string().uuid() }).strict(), 'params')
export const validateNeutralRequestParams = validate(z.object({ runtimeInstanceId: text, evidenceObjectId: text, requestKey: z.string().uuid() }).strict(), 'params')
export const validateNeutralScope = validate(z.object(scope).strict(), 'query')
export const validateNeutralHistoryScope = validate(z.object({ ...scope,
  limit: z.coerce.number().int().min(1).max(20).default(20), cursor: z.string().min(1).max(300).optional() }).strict(), 'query')
export const validateNeutralSave = createBodyValidator(neutralRequestSchema)
