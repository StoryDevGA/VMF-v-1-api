import { createHash } from 'node:crypto'
import { z } from 'zod'
import { captureAuthorizationSchema } from './publicResearchSourceAccessContract.js'
import { validateSourceCapture } from './sourceEvidenceContract.js'
import { customerSuppliedResearchSchema, projectCustomerSuppliedResearch } from './customerSuppliedResearchContract.js'

export const ORIGINAL_REFERENCE_VERSION = 'evidence-original-reference.v1'
export const ORIGINAL_CHUNK_BYTES = 256 * 1024
export const ORIGINAL_MAX_BYTES = 40_000_000
// eslint-disable-next-line no-control-regex -- Intentionally reject C0 controls and DEL in evidence metadata.
const text = max => z.string().min(1).max(max).refine(value => value === value.trim() && !/[\u0000-\u001f\u007f]/.test(value))
const id = z.string().regex(/^[a-f0-9]{24}$/)
const hash = z.string().regex(/^sha256:[a-f0-9]{64}$/)
const originalId = z.string().regex(/^original_[a-f0-9]{64}$/)
const date = z.string().datetime({ precision: 3 }).refine(value => Number.isFinite(Date.parse(value)) && new Date(value).toISOString() === value)
export const originalInputKindSchema = z.enum(['PUBLIC_URL', 'UPLOADED_FILE', 'EMAIL_TEXT', 'EMAIL_ATTACHMENT'])
export const originalPolicyReferenceSchema = z.object({ policyId: z.literal('FS-006'), policyVersion: z.literal('0.2'),
  effectiveEnvironment: z.literal('DEVELOPMENT_TEST'), effectiveDate: z.literal('2026-11-19'), policyHash: hash,
  retentionDays: z.literal(30), nativeResearch: z.object({ grant: captureAuthorizationSchema,
    capture: z.unknown().transform((value, context) => {
      try { return validateSourceCapture(value) }
      catch { context.addIssue({ code: 'custom', message: 'Invalid recorded source capture' }); return z.NEVER }
    }) }).strict().optional(),
  customerSuppliedResearch: z.object({ amendment: z.literal('SS-058-AM02'),
    provenance: customerSuppliedResearchSchema }).strict().optional(),
  webResearch: z.object({ runId: z.string().uuid(), attemptId: z.string().uuid(), captureAuditId: id,
    capture: z.unknown().transform((value, context) => {
      try { return validateSourceCapture(value) }
      catch { context.addIssue({ code: 'custom', message: 'Invalid recorded source capture' }); return z.NEVER }
    }),
    access: z.object({ observed: z.literal('PUBLIC_ACCESS'), licence: z.enum(['OGL_3_0', 'UNKNOWN']),
      reference: text(2000).nullable(), attribution: text(1000).nullable() }).strict(),
  }).strict().optional(),
}).strict().refine(value => [value.nativeResearch, value.customerSuppliedResearch, value.webResearch].filter(Boolean).length <= 1)
export const originalBindingSchema = z.object({ customerId: id, tenantId: id, runtimeInstanceId: id,
  runtimeInstanceKey: text(160), revisionNumber: z.number().int().positive().safe(), sourceId: text(240),
  sourceContentHash: hash.nullable(), sourceLocator: text(2000) }).strict()
export const originalParentSchema = z.object({ sourceId: text(240), originalId, byteHash: hash }).strict()
export const originalReferenceSchema = z.object({ contractVersion: z.literal(ORIGINAL_REFERENCE_VERSION), originalId,
  binding: originalBindingSchema, inputKind: originalInputKindSchema, byteHash: hash,
  byteLength: z.number().int().positive().max(ORIGINAL_MAX_BYTES), acquiredAt: date,
  policy: originalPolicyReferenceSchema, parent: originalParentSchema.nullable() }).strict()

export const originalError = (reason, status = 409) => Object.assign(new Error('Original content is unavailable for this request.'), {
  status, code: `EVIDENCE_ORIGINAL_${reason}`, details: { reason },
})
export const requireOriginal = (value, reason, status) => { if (!value) throw originalError(reason, status) }
const canonical = value => Array.isArray(value) ? value.map(canonical) : value && typeof value === 'object'
  ? Object.fromEntries(Object.keys(value).sort().filter(key => value[key] !== undefined).map(key => [key, canonical(value[key])])) : value
export const originalHash = value => `sha256:${createHash('sha256').update(JSON.stringify(canonical(value))).digest('hex')}`
export const originalByteHash = bytes => `sha256:${createHash('sha256').update(bytes).digest('hex')}`
const plain = (value, seen = new Set(), depth = 0) => {
  if (depth > 12) return false
  if (value === null || ['string', 'boolean'].includes(typeof value)) return true
  if (typeof value === 'number') return Number.isFinite(value)
  if (!value || typeof value !== 'object' || seen.has(value) || Object.getOwnPropertySymbols(value).length) return false
  seen.add(value)
  if (Array.isArray(value)) return Object.getPrototypeOf(value) === Array.prototype && Object.keys(value).length === value.length
    && value.every(item => plain(item, seen, depth + 1))
  if (![Object.prototype, null].includes(Object.getPrototypeOf(value))) return false
  return Object.getOwnPropertyNames(value).every(key => {
    const descriptor = Object.getOwnPropertyDescriptor(value, key)
    return !['__proto__', 'constructor', 'prototype'].includes(key) && descriptor.enumerable
      && Object.hasOwn(descriptor, 'value') && plain(descriptor.value, seen, depth + 1)
  })
}
// Bind the recorded licence decision and capture to this exact original, without
// requiring a short-lived provider release when an authorised user reads it later.
export const nativeOriginalPolicyReference = ({ binding, inputKind, byteHash, grant, capture }) => {
  const baseline = { policyId: 'FS-006', policyVersion: '0.2', effectiveEnvironment: 'DEVELOPMENT_TEST',
    effectiveDate: '2026-11-19', retentionDays: 30, nativeResearch: { grant, capture } }
  requireOriginal(inputKind === 'PUBLIC_URL' && grant.kind === 'PUBLISHER_TERMS'
    && grant.decision === 'ALLOWED' && grant.legalStatus === 'CONFIRMED' && grant.retentionAllowed && grant.attribution
    && grant.scope.customerId === binding.customerId && grant.scope.tenantId === binding.tenantId
    && grant.url === binding.sourceLocator && capture.sourceId === binding.sourceId
    && capture.originalContentHash === binding.sourceContentHash
    && capture.captureReceipt.operation === 'WEBSITE_DECODED_TEXT_CAPTURE'
    && capture.captureReceipt.runId && capture.captureReceipt.attemptId
    && Date.parse(grant.recordedAt) <= Date.parse(capture.capturedAt)
    && Date.parse(capture.capturedAt) < Date.parse(grant.reviewBy), 'NATIVE_POLICY_INVALID')
  return originalPolicyReferenceSchema.parse({ ...baseline, policyHash: originalHash({ ...baseline, binding, inputKind, byteHash }) })
}
export const customerOriginalPolicyReference = ({ binding, inputKind, byteHash, provenance }) => {
  const recorded = customerSuppliedResearchSchema.parse(provenance)
  requireOriginal(inputKind === (recorded.delivery ? 'PUBLIC_URL' : 'UPLOADED_FILE') && binding.sourceId === recorded.sourceId
    && binding.sourceContentHash === byteHash && byteHash === recorded.originalByteHash, 'CUSTOMER_POLICY_INVALID')
  if (recorded.delivery) requireOriginal(binding.sourceLocator === recorded.delivery.url
    && binding.customerId === recorded.delivery.authorization.scope.customerId
    && binding.tenantId === recorded.delivery.authorization.scope.tenantId, 'CUSTOMER_POLICY_INVALID')
  const baseline = { policyId: 'FS-006', policyVersion: '0.2', effectiveEnvironment: 'DEVELOPMENT_TEST',
    effectiveDate: '2026-11-19', retentionDays: 30,
    customerSuppliedResearch: { amendment: 'SS-058-AM02', provenance: recorded } }
  return originalPolicyReferenceSchema.parse({ ...baseline, policyHash: originalHash({ ...baseline, binding, inputKind, byteHash }) })
}
export const originalIdentity = ({ binding, inputKind, byteHash }) => `original_${originalHash({
  contractVersion: 'evidence-original-identity.v1', binding: Object.fromEntries(
    ['customerId', 'tenantId', 'runtimeInstanceId', 'runtimeInstanceKey', 'revisionNumber', 'sourceId'].map(key => [key, binding[key]])),
  inputKind, byteHash,
}).slice(7)}`
export const webResearchOriginalPolicyReference = ({ binding, inputKind, byteHash, webResearch }) => {
  const capture = validateSourceCapture(webResearch?.capture)
  requireOriginal(inputKind === 'PUBLIC_URL' && capture.sourceId === binding.sourceId
    && capture.originalContentHash === binding.sourceContentHash
    && capture.captureReceipt.operation === 'WEBSITE_DECODED_TEXT_CAPTURE'
    && capture.captureReceipt.runId === webResearch.runId && capture.captureReceipt.attemptId === webResearch.attemptId,
  'WEB_RESEARCH_POLICY_INVALID')
  const baseline = { policyId: 'FS-006', policyVersion: '0.2', effectiveEnvironment: 'DEVELOPMENT_TEST',
    effectiveDate: '2026-11-19', retentionDays: 30, webResearch }
  return originalPolicyReferenceSchema.parse({ ...baseline, policyHash: originalHash({ ...baseline, binding, inputKind, byteHash }) })
}
export const originalSourceLocator = source => String(source.sourceRef ?? source.url ?? source.fileRef
  ?? (source.sourceType === 'UPLOADED_DOCUMENT' ? source.fileName : '') ?? '').trim()

// Validate the complete proposed reference against actual acquired material
// before a canonical source save. This creates no retention record or receipt.
export const assertCustomerReportOriginalFits = (source, runtime) => {
  const provenance = projectCustomerSuppliedResearch(source).customerSuppliedResearch
  requireOriginal(provenance, 'CUSTOMER_POLICY_INVALID')
  const binding = { customerId: String(runtime.customerId), tenantId: String(runtime.tenantId),
    runtimeInstanceId: String(runtime._id || runtime.id), runtimeInstanceKey: runtime.runtimeInstanceKey,
    revisionNumber: runtime.revision?.revisionNumber, sourceId: source.sourceId,
    sourceContentHash: source.contentHash, sourceLocator: originalSourceLocator(source) }
  const prepared = { binding, inputKind: provenance.delivery ? 'PUBLIC_URL' : 'UPLOADED_FILE', byteHash: source.contentHash }
  return assertOriginalContentReference({ contractVersion: ORIGINAL_REFERENCE_VERSION, ...prepared,
    originalId: originalIdentity(prepared), byteLength: source.sizeBytes, acquiredAt: source.capturedAt || source.lastAcquisitionAt,
    policy: customerOriginalPolicyReference({ ...prepared, provenance }), parent: null }, { source })
}

export const assertOriginalContentReference = (ref, { source, scope } = {}) => {
  requireOriginal(plain(ref) && Buffer.byteLength(JSON.stringify(ref)) <= 8192, 'REFERENCE_INVALID')
  const parsed = originalReferenceSchema.safeParse(ref)
  requireOriginal(parsed.success, 'REFERENCE_INVALID')
  const result = parsed.data
  requireOriginal(result.originalId === originalIdentity(result)
    && (result.inputKind === 'EMAIL_ATTACHMENT') === Boolean(result.parent), 'REFERENCE_INVALID')
  if (result.policy.nativeResearch) {
    const { grant, capture } = result.policy.nativeResearch
    requireOriginal(result.policy.policyHash === nativeOriginalPolicyReference({ ...result, grant, capture }).policyHash, 'NATIVE_POLICY_INVALID')
  }
  if (result.policy.customerSuppliedResearch) {
    requireOriginal(originalHash(result.policy) === originalHash(customerOriginalPolicyReference({ ...result,
      provenance: result.policy.customerSuppliedResearch.provenance })), 'CUSTOMER_POLICY_INVALID')
  }
  if (result.policy.webResearch) requireOriginal(originalHash(result.policy) === originalHash(webResearchOriginalPolicyReference({
    ...result, webResearch: result.policy.webResearch })), 'WEB_RESEARCH_POLICY_INVALID')
  if (source !== undefined) requireOriginal(source && result.binding.sourceId === source.sourceId
    && result.binding.sourceContentHash === (source.contentHash ?? null)
    && result.binding.sourceLocator === originalSourceLocator(source), 'SOURCE_BINDING_INVALID')
  if (source !== undefined && result.policy.nativeResearch) requireOriginal(
    originalHash(result.policy.nativeResearch.capture) === originalHash(source.sourceCapture), 'SOURCE_BINDING_INVALID')
  if (source !== undefined && result.policy.webResearch) requireOriginal(
    originalHash(result.policy.webResearch.capture) === originalHash(source.sourceCapture), 'SOURCE_BINDING_INVALID')
  if (source !== undefined && result.policy.customerSuppliedResearch) requireOriginal(
    originalHash(projectCustomerSuppliedResearch(source).customerSuppliedResearch)
      === originalHash(result.policy.customerSuppliedResearch.provenance), 'SOURCE_BINDING_INVALID')
  if (scope !== undefined) for (const field of ['customerId', 'tenantId', 'runtimeInstanceId', 'runtimeInstanceKey', 'revisionNumber']) {
    if (scope[field] !== undefined) requireOriginal(String(result.binding[field]) === String(scope[field]), 'SCOPE_INVALID')
  }
  return result
}
export const projectOriginalContentReference = (source, scope) => {
  if (!Object.hasOwn(source, 'originalContentRef')) return {}
  return { originalContentRef: assertOriginalContentReference(source.originalContentRef, { source, scope }) }
}

export const decodeOriginalInput = input => {
  requireOriginal(plain(input), 'INPUT_INVALID', 422)
  const kind = originalInputKindSchema.safeParse(input.kind)
  requireOriginal(kind.success, 'INPUT_INVALID', 422)
  const expected = input.kind === 'EMAIL_TEXT' ? ['kind', 'text'] : ['kind', 'contentBase64']
  if (input.kind === 'EMAIL_ATTACHMENT') expected.push('parent')
  requireOriginal(Object.keys(input).sort().join() === expected.sort().join(), 'INPUT_INVALID', 422)
  let bytes
  if (input.kind === 'EMAIL_TEXT') {
    requireOriginal(typeof input.text === 'string' && input.text.isWellFormed(), 'INPUT_INVALID', 422)
    bytes = Buffer.from(input.text, 'utf8')
  } else {
    requireOriginal(typeof input.contentBase64 === 'string' && /^[A-Za-z0-9+/]*={0,2}$/.test(input.contentBase64), 'INPUT_INVALID', 422)
    bytes = Buffer.from(input.contentBase64, 'base64')
    requireOriginal(bytes.toString('base64') === input.contentBase64, 'INPUT_INVALID', 422)
  }
  requireOriginal(bytes.length > 0 && bytes.length <= ORIGINAL_MAX_BYTES, 'SIZE_INVALID', 422)
  const parent = input.kind === 'EMAIL_ATTACHMENT' ? originalParentSchema.safeParse(input.parent) : { success: true, data: null }
  requireOriginal(parent.success, 'PARENT_INVALID', 422)
  return { inputKind: input.kind, bytes, byteHash: originalByteHash(bytes), byteLength: bytes.length, parent: parent.data }
}
