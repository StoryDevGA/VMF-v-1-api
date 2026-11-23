import { z } from 'zod'
import { originalParentSchema } from '../services/evidenceOriginalContentContract.js'
const uuid = z.string().regex(/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/)
const id = z.string().regex(/^[a-f0-9]{24}$/)
// eslint-disable-next-line no-control-regex -- Intentionally reject C0 controls and DEL in evidence metadata.
const text = z.string().min(1).max(240).refine(value => value === value.trim() && !/[\u0000-\u001f\u007f]/.test(value))
const originalId = z.string().regex(/^original_[a-f0-9]{64}$/)
const bytes = z.string().min(1).max(53333336)
const input = z.discriminatedUnion('kind', [z.object({ kind: z.literal('PUBLIC_URL'), contentBase64: bytes }).strict(),
  z.object({ kind: z.literal('UPLOADED_FILE'), contentBase64: bytes }).strict(),
  z.object({ kind: z.literal('EMAIL_TEXT'), text: z.string().min(1).max(2500000) }).strict(),
  z.object({ kind: z.literal('EMAIL_ATTACHMENT'), contentBase64: bytes, parent: originalParentSchema }).strict()])
// eslint-disable-next-line no-control-regex -- Intentionally reject C0 controls and DEL in evidence metadata.
const purpose = z.string().min(1).max(1000).refine(value => value === value.trim() && !/[\u0000-\u001f\u007f]/.test(value))
const validate = (schema, target) => (req, res, next) => {
  const result = schema.safeParse(req[target])
  if (!result.success) return res.status(422).json({ error: { code: 'VALIDATION_FAILED', message: 'Original content request is invalid.', requestId: req.requestId } })
  next()
}
export const validateOriginalSourceParams = validate(z.object({ runtimeInstanceId: text, sourceId: text }).strict(), 'params')
export const validateOriginalReadParams = validate(z.object({ runtimeInstanceId: text, sourceId: text, originalId }).strict(), 'params')
export const validateOriginalRequestParams = validate(z.object({ runtimeInstanceId: text, sourceId: text, requestKey: uuid }).strict(), 'params')
export const validateOriginalCaptureScope = validate(z.object({ customerId: id, tenantId: id }).strict(), 'query')
export const validateOriginalReadScope = validate(z.object({ customerId: id, tenantId: id, purpose }).strict(), 'query')
export const validateOriginalCapture = validate(z.object({ requestKey: uuid, expectedUpdatedAt: z.string().datetime({ precision: 3 }),
  expectedStateVersion: z.string().regex(/^rsv2:[a-f0-9-]{36}$/), input, previousOriginalId: originalId.optional() }).strict(), 'body')
