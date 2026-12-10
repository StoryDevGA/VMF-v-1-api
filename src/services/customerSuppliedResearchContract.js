import { z } from 'zod'
import { captureAuthorizationSchema } from './publicResearchSourceAccessContract.js'
import { generateChecksum } from './governanceAudit/checksumService.js'

const text = max => z.string().trim().min(1).max(max).refine(value =>
  // eslint-disable-next-line no-control-regex -- Metadata is single-line, bounded text.
  value.isWellFormed() && !/[\u0000-\u001f\u007f]/.test(value))
const id = z.string().regex(/^[a-f0-9]{24}$/)
const uuid = z.string().uuid()
const hash = z.string().regex(/^sha256:[a-f0-9]{64}$/)
const nullableText = max => text(max).nullable().default(null)
const citationUrl = text(500).url().refine(value => {
  const url = new URL(value)
  return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password
})
export const customerReportUrlSchema = text(500).url().refine(value => {
  const url = new URL(value)
  return url.protocol === 'https:' && !url.username && !url.password && !url.search && !url.hash && !url.port
    && /\.(txt|docx|pdf|pptx)$/i.test(url.pathname)
}).transform(value => new URL(value).toString()).refine(value => value.length <= 500)
// Only bounded server-owned retrieval reasons may survive failed Run projection.
export const readCustomerReportFailureReason = value =>
  /^REPORT_URL_(SOURCE_ACCESS_REQUIRED|CURRENT_AUTHORITY_REQUIRED|FILE_NAME_INVALID|TIMEOUT|PUBLIC_DNS_REQUIRED|SOURCE_ACCESS_CHANGED|WORKSPACE_CHANGED|RESPONSE_NOT_SUPPORTED|RESPONSE_LIMIT|RESPONSE_INCOMPLETE|RETRIEVAL_UNAVAILABLE)$/.test(value || '')
    ? value : 'DOCUMENT_EXTRACTION_FAILED'

export const customerReportDeliverySchema = z.object({
  mode: z.literal('PUBLIC_URL'), url: customerReportUrlSchema, fileName: text(255),
  contentType: text(120), httpStatus: z.literal(200), retrievedAt: z.string().datetime({ precision: 3 }),
  authorization: captureAuthorizationSchema, authorizationHash: hash,
}).strict().refine(value => value.authorization.url === value.url
  && value.authorizationHash === `sha256:${generateChecksum(value.authorization)}`
  && value.authorization.decision === 'ALLOWED' && value.authorization.legalStatus === 'CONFIRMED'
  && value.authorization.retentionAllowed && Date.parse(value.authorization.recordedAt) <= Date.parse(value.retrievedAt)
  && Date.parse(value.authorization.reviewBy) > Date.parse(value.retrievedAt)
  && /\.(txt|docx|pdf|pptx)$/i.test(value.fileName) && !/[\\/]/.test(value.fileName))

export const customerReportCitationsSchema = z.object({
  contractVersion: z.literal('customer-report-citations.v1'), originalByteHash: hash,
  status: z.enum(['PARTIAL', 'UNAVAILABLE']),
  method: z.enum(['TXT_TEXT', 'DOCX_MAIN_DOCUMENT', 'PPTX_SLIDES_AND_NOTES', 'PDF_TEXT_AND_LINKS', 'UNAVAILABLE']),
  locationsInspected: z.number().int().min(0).max(120), limitReached: z.boolean(),
  entries: z.array(z.object({ url: citationUrl, location: text(80), origin: z.enum(['TEXT_URL', 'HYPERLINK']) }).strict()).max(20),
  limitations: z.array(text(500)).min(1).max(8),
}).strict().refine(value => value.status !== 'UNAVAILABLE'
  ? value.method !== 'UNAVAILABLE' && value.locationsInspected > 0
  : value.method === 'UNAVAILABLE' && value.entries.length === 0 && value.locationsInspected === 0)
const declarationFields = {
  // The customer declares authority to supply this report and permit 30-day
  // Dev/Test retention. No independent legal verification is implied.
  rightsConfirmed: z.literal(true),
  rightsReference: text(1000),
  tool: nullableText(120),
  model: nullableText(120),
  searchMethod: nullableText(1000),
  citationUrls: z.array(citationUrl).max(20).default([]),
}
const bounded = schema => schema.refine(value => Buffer.byteLength(JSON.stringify(value)) <= 4096,
  'Customer-supplied research metadata exceeds the supported size.')

export const customerResearchDeclarationSchema = bounded(z.object(declarationFields).strict())
export const customerSuppliedResearchInputSchema = bounded(z.object({
  contractVersion: z.literal('customer-supplied-research-input.v1'), ...declarationFields,
}).strict())
export const customerSuppliedResearchSchema = z.object({
  contractVersion: z.literal('customer-supplied-research.v1'),
  classification: z.literal('CUSTOMER_SUPPLIED_RESEARCH'),
  rightsStatus: z.literal('CUSTOMER_DECLARED_NOT_VERIFIED'),
  sourceId: text(240), suppliedBy: id, suppliedAt: z.string().datetime({ precision: 3 }),
  originalByteHash: hash, runId: uuid, attemptId: uuid,
  declaration: customerResearchDeclarationSchema,
  delivery: customerReportDeliverySchema.optional(),
}).strict()

export const customerSuppliedResearchError = () => Object.assign(
  new Error('Customer-supplied research requires one supported report and its declared provenance.'),
  { status: 422, code: 'CUSTOMER_SUPPLIED_RESEARCH_INVALID', details: { reason: 'CUSTOMER_SUPPLIED_RESEARCH_INVALID' } })

export const readCustomerResearchDeclaration = input => {
  const { contractVersion: _version, ...declaration } = customerSuppliedResearchInputSchema.parse(input)
  return customerResearchDeclarationSchema.parse(declaration)
}

const hasReportFileInput = file => {
  if (!file || Object.hasOwn(file, 'textContent')) return false
  if (Object.hasOwn(file, 'uploadId')) return /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(file.uploadId)
    && !Object.hasOwn(file, 'contentBase64') && file.assetType === 'CUSTOMER_DOCUMENT' && Number.isSafeInteger(file.sizeBytes) && file.sizeBytes > 0
  return typeof file.contentBase64 === 'string' && file.contentBase64.length > 0
}

// Explicit report intake, never a research/provider dispatch or citation crawl.
export const validateCustomerReportSubmission = payload => {
  if (payload?.customerSuppliedResearch === undefined) {
    if (payload?.customerReportUrl !== undefined) throw customerSuppliedResearchError()
    return null
  }
  try {
    const declaration = readCustomerResearchDeclaration(payload.customerSuppliedResearch)
    const file = payload.documentSources?.[0]
    const url = payload.customerReportUrl === undefined ? null : customerReportUrlSchema.parse(payload.customerReportUrl)
    if (!z.string().uuid().safeParse(payload.requestKey).success || payload.acquisitionProfile !== 'STANDARD'
      || (url ? payload.documentSources !== undefined : !Array.isArray(payload.documentSources) || payload.documentSources.length !== 1
      || !file || !/\.(txt|docx|pdf|pptx)$/i.test(file.fileName || '')
      || !hasReportFileInput(file))
      || ['publicResearch', 'controlledReplay', 'providerFreeSearch', 'researchConfiguration'].some(key => Object.hasOwn(payload, key))) {
      throw customerSuppliedResearchError()
    }
    return declaration
  } catch { throw customerSuppliedResearchError() }
}

export const buildCustomerSuppliedResearch = ({ declaration, sourceId, suppliedBy, suppliedAt,
  originalByteHash, runId, attemptId, delivery }) => customerSuppliedResearchSchema.parse({
  contractVersion: 'customer-supplied-research.v1', classification: 'CUSTOMER_SUPPLIED_RESEARCH',
  rightsStatus: 'CUSTOMER_DECLARED_NOT_VERIFIED', declaration, sourceId, suppliedBy: String(suppliedBy),
  suppliedAt, originalByteHash, runId, attemptId,
  ...(delivery ? { delivery } : {}),
})

export const projectCustomerSuppliedResearch = source => {
  if (!Object.hasOwn(source, 'customerSuppliedResearch')) return {}
  const parsed = customerSuppliedResearchSchema.safeParse(source.customerSuppliedResearch)
  const capture = source.sourceCapture
  if (!parsed.success || source.sourceType !== 'UPLOADED_DOCUMENT'
    || source.publicResearchProvenance !== undefined || source.controlledReplayProvenance !== undefined
    || parsed.data.sourceId !== source.sourceId || parsed.data.originalByteHash !== source.contentHash
    || capture?.originalContentHash !== parsed.data.originalByteHash || capture.capturedAt !== parsed.data.suppliedAt
    || capture.captureReceipt?.operation !== 'DOCUMENT_TEXT_CAPTURE'
    || capture.captureReceipt.runId !== parsed.data.runId || capture.captureReceipt.attemptId !== parsed.data.attemptId
    || capture.captureReceipt.inputIndex !== 0
    || parsed.data.delivery && source.sourceRef !== parsed.data.delivery.url) throw customerSuppliedResearchError()
  return { customerSuppliedResearch: parsed.data }
}
