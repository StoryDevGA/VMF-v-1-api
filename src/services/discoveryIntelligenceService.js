import { normalizeDiscoveryWebsiteUrl, normalizeWebsiteHostForNetworkCheck, isBlockedWebsiteHost } from './publicWebsiteUrl.js'
import { isInboundEmailEvidence, isInboundEmailSourceId } from './inboundEmailMaterial.js'
import { documentUploadPolicy, documentUploadFileLimit } from '../config/documentUploadPolicy.js'
import { readStagedDocument, stagedDocumentDigest } from './documentUploadStagingService.js'
export { normalizeDiscoveryWebsiteUrl } from './publicWebsiteUrl.js'
import { industryCaptureSchema } from './publicResearchIndustryContract.js'
import { githubCaptureSchema, githubCaptureRequestUrl, githubCaptureHeaders } from './publicResearchGithubContract.js'
import crypto from 'node:crypto'
import { buildCustomerSuppliedResearch, projectCustomerSuppliedResearch, customerReportCitationsSchema } from './customerSuppliedResearchContract.js'
import { researchSourceInputSchema, buildPublicResearchSource, buildNativeGithubSource, buildNativeIndustrySource, buildNativeNewsSource, projectPublicResearchSource,
  assertPublicResearchSourcePairs } from './publicResearchSourceContract.js'
import { originalSourceLocator, projectOriginalContentReference, originalHash, requireOriginal, decodeOriginalInput } from './evidenceOriginalContentContract.js'
import { projectPostLockOrigin, assertPostLockOriginPairs } from './postLockSuccessorAdmissionContract.js'
import { lookup } from 'node:dns/promises'
import { createRequire } from 'node:module'
import { isIP } from 'node:net'
import path from 'node:path'
import { promisify } from 'node:util'
import zlib from 'node:zlib'
import * as pdfjs from 'pdfjs-dist/build/pdf.mjs'
import { DISCOVERY_ACQUISITION_PROFILES } from '../constants/discoveryAcquisitionProfiles.js'
import { buildSectionEvidenceProjection } from './sectionEvidenceProjectionService.js'
import { getDiscoveryContradictionReview } from './discoveryContradictionReviewService.js'
import { assertSourceEvidenceMetadataPairs, buildEvidenceSupport, buildSourceCapture,
  sourceEvidenceHash, validateEvidenceSupport, validateSourceCapture } from './sourceEvidenceContract.js'

const moduleRequire = createRequire(import.meta.url)
const { createCanvas } = moduleRequire('@napi-rs/canvas')
const { createWorker: createOcrWorker, PSM: OCR_PAGE_SEGMENTATION_MODES } = moduleRequire('tesseract.js')
const inflateRaw = promisify(zlib.inflateRaw)

const DISCOVERY_EVIDENCE_CATEGORIES = Object.freeze({
  COMPANY: 'Company',
  PRODUCTS: 'Products',
  SERVICES: 'Services',
  INDUSTRIES: 'Industries',
  TECHNOLOGY: 'Technology',
  DIFFERENTIATORS: 'Differentiators',
  VALUE_DRIVERS: 'Value Drivers',
  PROOF: 'Proof',
  ECONOMICS: 'Economics',
  CONSTRAINTS: 'Constraints',
  RISKS: 'Risks',
})

export const DISCOVERY_EVIDENCE_REVIEW_STATUSES = Object.freeze({
  PENDING: 'PENDING',
  ACCEPTED: 'ACCEPTED',
  REJECTED: 'REJECTED',
})

const DISCOVERY_COVERAGE_AREAS = Object.freeze([
  'Company',
  'Products',
  'Services',
  'Markets',
  'Industries',
  'Proof',
  'Economics',
  'Differentiation',
  'Decision Context',
  'Constraints',
])

const DISCOVERY_GRAPH_DOMAIN_BY_COVERAGE_AREA = Object.freeze({
  Company: 'Company',
  Products: 'Products',
  Services: 'Services',
  Markets: 'Market',
  Industries: 'Market',
  Technology: 'Products',
  Proof: 'Proof',
  Economics: 'Economics',
  Differentiation: 'Differentiation',
  'Decision Context': 'Stakeholders',
  Constraints: 'Consequences',
  Risks: 'Consequences',
})

const DISCOVERY_TRUTH_DOMAIN_BY_GRAPH_DOMAIN = Object.freeze({
  Company: 'commercial',
  Products: 'commercial',
  Services: 'commercial',
  Market: 'commercial',
  Problems: 'operational',
  Consequences: 'operational',
  Proof: 'commercial',
  Economics: 'financial',
  Differentiation: 'commercial',
  Stakeholders: 'stakeholder',
})

const DISCOVERY_MATERIALITY_BY_GRAPH_DOMAIN = Object.freeze({
  Company: 'HIGH',
  Products: 'HIGH',
  Services: 'HIGH',
  Market: 'MEDIUM',
  Problems: 'HIGH',
  Consequences: 'HIGH',
  Proof: 'HIGH',
  Economics: 'CRITICAL',
  Differentiation: 'HIGH',
  Stakeholders: 'MEDIUM',
})

const DISCOVERY_MATERIALITY_SCORES = Object.freeze({
  UNKNOWN: null,
  LOW: 0.25,
  MEDIUM: 0.5,
  HIGH: 0.75,
  CRITICAL: 1,
})

const DISCOVERY_DECISION_IMPACT_BY_GRAPH_DOMAIN = Object.freeze({
  Company: 'TACTICAL',
  Products: 'STRATEGIC',
  Services: 'TACTICAL',
  Market: 'TACTICAL',
  Problems: 'STRATEGIC',
  Consequences: 'STRATEGIC',
  Proof: 'STRATEGIC',
  Economics: 'CRITICAL',
  Differentiation: 'STRATEGIC',
  Stakeholders: 'OPERATIONAL',
})

const DISCOVERY_DECISION_IMPACT_SCORES = Object.freeze({
  UNKNOWN: null,
  INFORMATIONAL: 0.2,
  OPERATIONAL: 0.4,
  TACTICAL: 0.6,
  STRATEGIC: 0.8,
  CRITICAL: 1,
})

const DISCOVERY_SIGNAL_STRENGTHS = Object.freeze({
  MISSING: 'MISSING',
  WEAK: 'WEAK',
  MODERATE: 'MODERATE',
  STRONG: 'STRONG',
})

const DISCOVERY_READINESS_STATES = Object.freeze({
  NOT_READY: 'NOT_READY',
  PARTIALLY_READY: 'PARTIALLY_READY',
  READY: 'READY',
})

const DISCOVERY_READINESS_CONTRIBUTIONS = Object.freeze({
  NONE: 'NONE',
  BLOCKER: 'BLOCKER',
  SUPPORTING: 'SUPPORTING',
  STRONG: 'STRONG',
})

const DISCOVERY_PROFILE_GUIDANCE = Object.freeze({
  [DISCOVERY_ACQUISITION_PROFILES.STANDARD]: {
    label: 'Standard Acquisition',
    summary: 'Good for quick discovery.',
    targetCoverageRange: { min: 40, max: 70 },
    targetEvidenceObjectRange: { min: 5, max: 20 },
    minimumRecommendedInputs: [
      'Website URL',
      'Company name',
      'Product / offer',
      'Notes or document',
    ],
    additionalUsefulInputs: [
      'Market / region',
      'Uploaded document',
    ],
  },
  [DISCOVERY_ACQUISITION_PROFILES.ENHANCED]: {
    label: 'Enhanced Acquisition',
    summary: 'Best for customer-ready VMF work.',
    targetCoverageRange: { min: 60, max: 85 },
    targetEvidenceObjectRange: { min: 20, max: 100 },
    minimumRecommendedInputs: [
      'Website URL',
      'Company name',
      'Product / offer',
      'Notes or document',
    ],
    additionalUsefulInputs: [
      'Product pages',
      'Sales deck',
      'Customer proof',
      'Case studies',
      'Discovery notes',
    ],
  },
  [DISCOVERY_ACQUISITION_PROFILES.STRATEGIC]: {
    label: 'Strategic Acquisition',
    summary: 'Best for board-level or strategic outputs.',
    targetCoverageRange: { min: 80, max: 95 },
    targetEvidenceObjectRange: { min: 100, max: 500 },
    minimumRecommendedInputs: [
      'Website URL',
      'Company name',
      'Product / offer',
      'Notes or document',
    ],
    additionalUsefulInputs: [
      'Market evidence',
      'Competitor information',
      'Economic or ROI evidence',
      'Investor material',
      'Customer proof',
      'Strategic notes',
    ],
  },
})

const ACTIVE_DISCOVERY_ACQUISITION_PROFILES = new Set([
  DISCOVERY_ACQUISITION_PROFILES.STANDARD,
  DISCOVERY_ACQUISITION_PROFILES.ENHANCED,
])

const INPUT_EVIDENCE_MAP = Object.freeze({
  companyWebsite: {
    category: DISCOVERY_EVIDENCE_CATEGORIES.COMPANY,
    coverageArea: 'Company',
    label: 'Company Website',
    sourceType: 'WEBSITE',
    factPrefix: 'Company website',
  },
  companyName: {
    category: DISCOVERY_EVIDENCE_CATEGORIES.COMPANY,
    coverageArea: 'Company',
    label: 'Company Name',
    sourceType: 'DISCOVERY_NOTES',
    factPrefix: 'Company name',
  },
  marketRegion: {
    category: DISCOVERY_EVIDENCE_CATEGORIES.INDUSTRIES,
    coverageArea: 'Markets',
    label: 'Market / Region',
    sourceType: 'DISCOVERY_NOTES',
    factPrefix: 'Market or region',
  },
  targetOffer: {
    category: DISCOVERY_EVIDENCE_CATEGORIES.PRODUCTS,
    coverageArea: 'Products',
    label: 'Target Product or Offer',
    sourceType: 'DISCOVERY_NOTES',
    factPrefix: 'Target offer',
  },
  notes: {
    category: DISCOVERY_EVIDENCE_CATEGORIES.VALUE_DRIVERS,
    coverageArea: 'Decision Context',
    label: 'Intelligence Hub Notes',
    sourceType: 'DISCOVERY_NOTES',
    factPrefix: 'Intelligence Hub note',
  },
})

const WEBSITE_ACQUISITION_LIMITS = Object.freeze({
  timeoutMs: 6000,
  maxContentCharacters: 320000,
  maxEvidenceObjects: 20,
  maxCandidateSegments: 80,
  maxRedirects: 3,
})

const WEBSITE_ACQUISITION_PROFILE_LIMITS = Object.freeze({
  [DISCOVERY_ACQUISITION_PROFILES.STANDARD]: {
    maxCandidateSegments: 12,
    maxEvidenceObjects: 4,
  },
  [DISCOVERY_ACQUISITION_PROFILES.ENHANCED]: {
    maxCandidateSegments: WEBSITE_ACQUISITION_LIMITS.maxCandidateSegments,
    maxEvidenceObjects: WEBSITE_ACQUISITION_LIMITS.maxEvidenceObjects,
  },
  [DISCOVERY_ACQUISITION_PROFILES.STRATEGIC]: {
    maxCandidateSegments: WEBSITE_ACQUISITION_LIMITS.maxCandidateSegments,
    maxEvidenceObjects: WEBSITE_ACQUISITION_LIMITS.maxEvidenceObjects,
  },
})

const DOCUMENT_ACQUISITION_LIMITS = Object.freeze({
  maxTextCharacters: 80000,
  maxEvidenceObjectsPerDocument: 30,
  maxCandidateSegments: 120,
  maxPdfTextPages: 10,
  pdfTextTimeoutMs: 15000,
  maxPdfOcrPages: 10,
  pdfOcrRenderScale: 2,
  pdfOcrTimeoutMs: 90000,
  maxPptxSlides: 60,
  pptxTimeoutMs: 15000,
  maxPptxZipEntries: 800,
  maxPptxXmlEntries: 240,
  maxPptxCompressedEntryBytes: 2_000_000,
  maxPptxUncompressedEntryBytes: 2_000_000,
  maxOfficeXmlBytes: 12_000_000,
})
const PDF_CMAP_URL = `${path.dirname(moduleRequire.resolve('pdfjs-dist/cmaps/78-EUC-H.bcmap'))}${path.sep}`
const PDF_STANDARD_FONT_DATA_URL = `${path.dirname(moduleRequire.resolve('pdfjs-dist/standard_fonts/LiberationSans-Regular.ttf'))}${path.sep}`
const PDF_OCR_LANGUAGE_DATA_URL = path.dirname(moduleRequire.resolve('@tesseract.js-data/eng/4.0.0/eng.traineddata.gz'))
const PDF_OCR_WORKER_PATH = moduleRequire.resolve('tesseract.js/src/worker-script/node/index.js')
const PDF_OCR_CORE_PATH = path.dirname(moduleRequire.resolve('tesseract.js-core/tesseract-core-simd-lstm.wasm.js'))
const PDF_NO_READABLE_TEXT_ERROR = 'PDF document did not contain readable extractable text.'
const PDF_TEXT_TIMEOUT_ERROR = 'PDF text extraction timed out before this PDF could be processed.'
const PDF_OCR_NO_READABLE_TEXT_ERROR = 'OCR could not extract reliable text from this PDF.'
const PDF_OCR_TIMEOUT_ERROR = 'OCR timed out before this PDF could be processed.'
const PPTX_NO_READABLE_TEXT_ERROR = 'PowerPoint document did not contain readable extractable slide text or speaker notes.'
const PPTX_EXTRACTION_TIMEOUT_ERROR = 'PowerPoint extraction timed out before this presentation could be processed.'
const PPTX_MALFORMED_ERROR = 'PowerPoint file is not a valid PPTX package.'
const PPTX_ZIP_LIMIT_ERROR = 'PowerPoint file exceeds extraction safety limits.'

const DOCUMENT_ASSET_TYPES = Object.freeze({
  CUSTOMER_DOCUMENT: 'CUSTOMER_DOCUMENT',
  CUSTOMER_NOTES: 'CUSTOMER_NOTES',
  PROPOSAL: 'PROPOSAL',
  ANNUAL_REPORT: 'ANNUAL_REPORT',
  STRATEGY_DECK: 'STRATEGY_DECK',
  COMPETITOR_ANALYSIS: 'COMPETITOR_ANALYSIS',
  PRODUCT_BROCHURE: 'PRODUCT_BROCHURE',
  IMPLEMENTATION_DOCUMENTATION: 'IMPLEMENTATION_DOCUMENTATION',
  REFERENCE_MATERIAL: 'REFERENCE_MATERIAL',
})

const DOCUMENT_TYPE_BY_MIME = Object.freeze({
  'application/pdf': 'PDF',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': 'PPTX',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'DOCX',
  'text/csv': 'TXT',
  'text/markdown': 'TXT',
  'text/plain': 'TXT',
})

const DOCUMENT_TYPE_BY_EXTENSION = Object.freeze({
  '.csv': 'TXT',
  '.docx': 'DOCX',
  '.md': 'TXT',
  '.pdf': 'PDF',
  '.pptx': 'PPTX',
  '.txt': 'TXT',
})

const WEBSITE_EXTRACTION_RULES = Object.freeze([
  {
    category: DISCOVERY_EVIDENCE_CATEGORIES.CONSTRAINTS,
    coverageArea: 'Constraints',
    pattern: /\b(constraint|constraints|limitation|limitations|boundary|boundaries|air[- ]?gapped|hipaa|regulatory|rack space|network access|deployment restriction|operating restriction)\b/i,
  },
  {
    category: DISCOVERY_EVIDENCE_CATEGORIES.PRODUCTS,
    coverageArea: 'Products',
    pattern: /\b(product|products|platform|offer|solution|solutions|capability|capabilities|feature|features|software|tool|tools)\b/i,
  },
  {
    category: DISCOVERY_EVIDENCE_CATEGORIES.SERVICES,
    coverageArea: 'Services',
    pattern: /\b(service|services|consulting|implementation|support|managed|delivery|advisory)\b/i,
  },
  {
    category: DISCOVERY_EVIDENCE_CATEGORIES.INDUSTRIES,
    coverageArea: 'Industries',
    pattern: /\b(industry|industries|sector|sectors|market|markets|enterprise|retail|finance|healthcare|public sector)\b/i,
  },
  {
    category: DISCOVERY_EVIDENCE_CATEGORIES.TECHNOLOGY,
    coverageArea: 'Technology',
    pattern: /\b(ai|artificial intelligence|automation|data|integration|api|cloud|security|workflow|technology|machine learning)\b/i,
  },
  {
    category: DISCOVERY_EVIDENCE_CATEGORIES.PROOF,
    coverageArea: 'Proof',
    pattern: /\b(customer|customers|case study|testimonial|trusted|clients|used by|outcome|outcomes|results)\b/i,
  },
  {
    category: DISCOVERY_EVIDENCE_CATEGORIES.ECONOMICS,
    coverageArea: 'Economics',
    pattern: /\b(revenue|cost|roi|saving|savings|efficiency|growth|productivity|margin|conversion)\b/i,
  },
  {
    category: DISCOVERY_EVIDENCE_CATEGORIES.DIFFERENTIATORS,
    coverageArea: 'Differentiation',
    pattern: /\b(unique|different|differentiated|differentiator|native|governed|certified|trusted|leading)\b/i,
  },
  {
    category: DISCOVERY_EVIDENCE_CATEGORIES.VALUE_DRIVERS,
    coverageArea: 'Decision Context',
    pattern: /\b(value|benefit|benefits|improve|reduce|accelerate|faster|risk|governance|control)\b/i,
  },
])

const isPlainObject = (value) =>
  Boolean(value && typeof value === 'object' && !Array.isArray(value))

const toIdString = (value) => {
  if (value === null || value === undefined) return ''
  if (typeof value === 'object' && value._id) return String(value._id)
  return String(value)
}

const hashValue = (value) =>
  crypto.createHash('sha256').update(JSON.stringify(value ?? '')).digest('hex').slice(0, 12)

const hashBuffer = (value) =>
  crypto.createHash('sha256').update(value).digest('hex')

const normalizeReviewStatus = (value) => {
  const normalized = String(value || '').trim().toUpperCase()
  return Object.values(DISCOVERY_EVIDENCE_REVIEW_STATUSES).includes(normalized)
    ? normalized
    : DISCOVERY_EVIDENCE_REVIEW_STATUSES.PENDING
}

const normalizeGraphReadyConfidenceScore = (value) => {
  const score = Number(value)
  if (!Number.isFinite(score)) return null
  if (score > 1) return Math.max(0, Math.min(1, score / 100))
  return Math.max(0, Math.min(1, score))
}

const sanitizeFact = (value) => String(value ?? '').trim().replace(/\s+/g, ' ')

const uniqueStrings = (values = []) =>
  Array.from(new Set(values.map((value) => String(value || '').trim()).filter(Boolean)))

const normalizeAcquisitionProfile = (value) => {
  const profile = String(value || '').trim().toUpperCase()
  return ACTIVE_DISCOVERY_ACQUISITION_PROFILES.has(profile)
    ? profile
    : DISCOVERY_ACQUISITION_PROFILES.STANDARD
}

const getWebsiteAcquisitionProfileLimits = (acquisitionProfile) => {
  const profile = normalizeAcquisitionProfile(acquisitionProfile)
  return WEBSITE_ACQUISITION_PROFILE_LIMITS[profile]
    || WEBSITE_ACQUISITION_PROFILE_LIMITS[DISCOVERY_ACQUISITION_PROFILES.STANDARD]
}

const getDiscoveryGraphDomain = (coverageArea = '') => {
  const normalizedArea = String(coverageArea || '').trim()
  return DISCOVERY_GRAPH_DOMAIN_BY_COVERAGE_AREA[normalizedArea] || normalizedArea || 'Unknown'
}

const getEvidenceConfidenceInputs = (evidenceObject = {}) => {
  const confidence = isPlainObject(evidenceObject.confidence) ? evidenceObject.confidence : {}
  const basis = Array.isArray(confidence.basis)
    ? confidence.basis
    : Array.isArray(evidenceObject.confidenceFactors)
      ? evidenceObject.confidenceFactors
      : []
  return {
    level: String(confidence.level || evidenceObject.confidenceLevel || 'UNKNOWN').trim().toUpperCase(),
    score: normalizeGraphReadyConfidenceScore(confidence.score ?? evidenceObject.confidenceScore),
    factors: basis.map((item) => String(item || '').trim()).filter(Boolean),
    warnings: Array.isArray(confidence.warnings)
      ? confidence.warnings.map((item) => String(item || '').trim()).filter(Boolean)
      : [],
  }
}

const deriveGraphReadyEvidenceMetadata = (evidenceObject = {}) => {
  const reviewStatus = normalizeReviewStatus(evidenceObject.reviewStatus)
  const graphDomain = getDiscoveryGraphDomain(evidenceObject.coverageArea || evidenceObject.category)
  const confidence = getEvidenceConfidenceInputs(evidenceObject)
  const rejected = reviewStatus === DISCOVERY_EVIDENCE_REVIEW_STATUSES.REJECTED
  const pending = reviewStatus === DISCOVERY_EVIDENCE_REVIEW_STATUSES.PENDING
  const sourceBacked = [
    'WEBSITE_ACQUISITION',
    'DOCUMENT_INGESTION',
  ].includes(String(evidenceObject.acquisitionMethod || '').trim().toUpperCase())
  const materiality = rejected
    ? 'UNKNOWN'
    : DISCOVERY_MATERIALITY_BY_GRAPH_DOMAIN[graphDomain] || 'MEDIUM'
  const decisionImpact = rejected
    ? 'UNKNOWN'
    : DISCOVERY_DECISION_IMPACT_BY_GRAPH_DOMAIN[graphDomain] || 'OPERATIONAL'
  const signalStrength = rejected
    ? DISCOVERY_SIGNAL_STRENGTHS.MISSING
    : confidence.score !== null && confidence.score >= 0.75 && sourceBacked
      ? DISCOVERY_SIGNAL_STRENGTHS.STRONG
      : confidence.score !== null && confidence.score >= 0.65
        ? DISCOVERY_SIGNAL_STRENGTHS.MODERATE
        : DISCOVERY_SIGNAL_STRENGTHS.WEAK
  const readinessContribution = rejected || (isInboundEmailEvidence(evidenceObject) && (pending || graphDomain === 'Unknown'))
    ? DISCOVERY_READINESS_CONTRIBUTIONS.NONE
    : pending
      ? DISCOVERY_READINESS_CONTRIBUTIONS.SUPPORTING
      : signalStrength === DISCOVERY_SIGNAL_STRENGTHS.STRONG
        ? DISCOVERY_READINESS_CONTRIBUTIONS.STRONG
        : DISCOVERY_READINESS_CONTRIBUTIONS.SUPPORTING

  return {
    evidenceId: String(evidenceObject.evidenceObjectId || '').trim(),
    sourceId: String(evidenceObject.sourceId || '').trim(),
    domain: graphDomain,
    classification: String(evidenceObject.category || graphDomain).trim(),
    confidence: confidence.level,
    confidenceScore: confidence.score,
    confidenceFactors: confidence.factors,
    confidenceWarnings: [
      ...confidence.warnings,
      ...(pending ? ['EVIDENCE_REVIEW_PENDING'] : []),
      ...(rejected ? ['EVIDENCE_REJECTED'] : []),
    ],
    materiality,
    materialityScore: DISCOVERY_MATERIALITY_SCORES[materiality],
    decisionImpact,
    decisionImpactScore: DISCOVERY_DECISION_IMPACT_SCORES[decisionImpact],
    signalStrength,
    readinessContribution,
    readinessDomain: graphDomain,
    truthDomain: DISCOVERY_TRUTH_DOMAIN_BY_GRAPH_DOMAIN[graphDomain] || 'unknown',
    validationStatus: rejected
      ? 'REJECTED'
      : pending
        ? 'UNVALIDATED'
        : 'VALIDATED',
  }
}

const withGraphReadyEvidenceMetadata = (evidenceObject) => {
  const graphReadyMetadata = deriveGraphReadyEvidenceMetadata(evidenceObject)
  const { evidenceId, sourceId, confidence, ...mirroredMetadata } = graphReadyMetadata
  return { ...evidenceObject, ...mirroredMetadata, graphReadyMetadata }
}

const normalizeDocumentExtractionText = (value) => String(value ?? '')
  .slice(0, DOCUMENT_ACQUISITION_LIMITS.maxTextCharacters)
  .replace(/\r\n?/g, '\n')
  .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\uFFFD]/g, ' ')
  .replace(/[^\S\n]+/g, ' ')
  .replace(/\n{3,}/g, '\n\n')
  .trim()

const countReadableDocumentWords = (value) =>
  (String(value || '').match(/\b[A-Za-z][A-Za-z'-]{2,}\b/g) || []).length

const isReadableExtractedDocumentText = (value) => {
  const text = normalizeDocumentExtractionText(value)
  if (!text) return false
  const sample = text.slice(0, 4000)
  const nonWhitespaceLength = sample.replace(/\s/g, '').length
  if (nonWhitespaceLength < 18) return false

  const asciiLetterCount = (sample.match(/[A-Za-z]/g) || []).length
  const nonAsciiCount = (sample.match(/[^\x00-\x7F]/g) || []).length
  const supportedCharacterCount = (sample.match(/[\p{L}\p{N}\s.,;:!?'"()[\]{}\/%&+@#*=<>_|~-]/gu) || []).length
  const asciiLetterRatio = asciiLetterCount / nonWhitespaceLength
  const nonAsciiRatio = nonAsciiCount / sample.length
  const unsupportedRatio = Math.max(0, sample.length - supportedCharacterCount) / sample.length

  return countReadableDocumentWords(sample) >= 4
    && asciiLetterRatio >= 0.25
    && nonAsciiRatio <= 0.12
    && unsupportedRatio <= 0.18
}

const getReadableDocumentExtractionText = (value) => {
  const text = normalizeDocumentExtractionText(value)
  return isReadableExtractedDocumentText(text) ? text : ''
}

class PdfOcrCanvasFactory {
  create(width, height) {
    const canvas = createCanvas(width, height)
    return {
      canvas,
      context: canvas.getContext('2d'),
    }
  }

  reset(canvasAndContext, width, height) {
    canvasAndContext.canvas.width = width
    canvasAndContext.canvas.height = height
  }

  destroy(canvasAndContext) {
    canvasAndContext.canvas.width = 0
    canvasAndContext.canvas.height = 0
    canvasAndContext.canvas = null
    canvasAndContext.context = null
  }
}

const isPdfOcrEnabled = () =>
  String(process.env.STORYLINEOS_PDF_OCR_ENABLED || 'true').trim().toLowerCase() !== 'false'

const createPdfLoadingTask = (buffer, options = {}) => pdfjs.getDocument({
  data: new Uint8Array(buffer),
  cMapPacked: true,
  cMapUrl: PDF_CMAP_URL,
  disableFontFace: true,
  disableWorker: true,
  isEvalSupported: false,
  standardFontDataUrl: PDF_STANDARD_FONT_DATA_URL,
  useWorkerFetch: false,
  verbosity: pdfjs.VerbosityLevel.ERRORS,
  ...options,
})
const loadPdfDocument = (buffer, options = {}) => createPdfLoadingTask(buffer, options).promise

const withTimeout = async ({ promise, timeoutMs, timeoutMessage, onTimeout }) => {
  let timeoutId
  let timedOut = false

  const timeoutPromise = new Promise((_resolve, reject) => {
    timeoutId = setTimeout(() => {
      timedOut = true
      reject(new Error(timeoutMessage))
    }, timeoutMs)
  })

  try {
    return await Promise.race([promise, timeoutPromise])
  } finally {
    clearTimeout(timeoutId)
    if (timedOut && typeof onTimeout === 'function') {
      await onTimeout()
    }
  }
}

const STYLE_OR_CODE_FRAGMENT_PATTERNS = Object.freeze([
  /stylablebutton/i,
  /\b(?:width|height|min-width|min-height|padding|margin|display|cursor|border|box-sizing|background-color|box-shadow|pointer-events|touch-action|transition|transform|animation|opacity|z-index|font-size|line-height|position|overflow)\s*:/i,
  /:[a-z-]+(?:\([^)]*\))?(?::[a-z-]+(?:\([^)]*\))?)*\{/i,
  /\bcubic-bezier\s*\(/i,
  /\bvar\(--/i,
  /--[a-z0-9-]+/i,
  /__[a-z0-9-]+/i,
  /[{}][^.!?]*;/,
])

const countNaturalLanguageTokens = (value) =>
  (String(value || '').match(/\b[A-Za-z][A-Za-z'-]{1,}\b/g) || []).length

const countWhitespaceSeparatedWords = (value) =>
  String(value || '').split(/\s+/).filter((token) => /[A-Za-z]{2,}/.test(token)).length

const COMMON_SHORT_DOCUMENT_WORDS = new Set([
  'a',
  'ai',
  'am',
  'an',
  'as',
  'at',
  'be',
  'by',
  'do',
  'eu',
  'go',
  'he',
  'if',
  'in',
  'is',
  'it',
  'me',
  'my',
  'no',
  'of',
  'on',
  'or',
  'os',
  'so',
  'to',
  'uk',
  'up',
  'us',
  'ux',
  'ui',
  'we',
])

const normalizeDocumentEvidenceSegment = (value) => sanitizeFact(value)
  .replace(/^[^\p{L}\p{N}]+/u, '')
  .replace(/^[A-Z][A-Z\s]{8,}\s+(?=[A-Z][a-z])/u, '')
  .trim()

const hasLikelyOcrSplitWordRun = (value) => {
  const tokens = String(value || '').match(/\b[A-Za-z][A-Za-z']*\b/g) || []
  let suspiciousRun = 0

  for (const token of tokens) {
    const normalizedToken = token.toLowerCase().replace(/'/g, '')
    const isShortToken = normalizedToken.length <= 2
    const isCommonShortWord = COMMON_SHORT_DOCUMENT_WORDS.has(normalizedToken)
    const isUppercaseAcronym = token.length >= 2 && token === token.toUpperCase()

    if (isShortToken && !isCommonShortWord && !isUppercaseAcronym) {
      suspiciousRun += 1
      if (suspiciousRun >= 2) return true
    } else {
      suspiciousRun = 0
    }
  }

  return false
}

const stripPresentationSegmentPrefix = (value) => String(value || '')
  .replace(/^Slide\s+\d+(?:\s+speaker notes)?:\s*/i, '')
  .trim()

const isWeakPresentationEvidenceSegment = (value) => {
  const text = normalizeDocumentEvidenceSegment(value)
  const withoutSlidePrefix = stripPresentationSegmentPrefix(text)
  if (!withoutSlidePrefix) return true

  const readableWordCount = countReadableDocumentWords(withoutSlidePrefix)
  const normalized = withoutSlidePrefix.toLowerCase()

  if (/^(?:what|why|how|when|where|who|which)\b.*\?$/.test(normalized) && readableWordCount <= 9) {
    return true
  }

  if (/!$/.test(withoutSlidePrefix) && readableWordCount <= 7) {
    return true
  }

  if (/\bc\.$/i.test(withoutSlidePrefix)) {
    return true
  }

  return false
}

const getDocumentEvidenceSegmentQuality = (value) => {
  const originalText = sanitizeFact(value)
  const text = normalizeDocumentEvidenceSegment(originalText)
  if (!text || !isGovernedDiscoveryEvidenceFact(text)) {
    return { reviewable: false, score: 0, text }
  }

  const characters = Array.from(text)
  const characterCount = Math.max(characters.length, 1)
  const naturalLanguageTokens = countNaturalLanguageTokens(text)
  const readableWordCount = countReadableDocumentWords(text)
  if (text.length > 260) {
    return { reviewable: false, score: 0, text }
  }
  if (naturalLanguageTokens < 4 || readableWordCount < 4) {
    return { reviewable: false, score: 0, text }
  }
  if (/^(?:and|or|but|that|which|where|while|because|from|to|with|for|of|in|on|by|than)\b/.test(text)) {
    return { reviewable: false, score: 0, text }
  }
  if (hasLikelyOcrSplitWordRun(text)) {
    return { reviewable: false, score: 0, text }
  }

  const letters = text.match(/[A-Za-z]/g) || []
  const uppercaseLetters = text.match(/[A-Z]/g) || []
  const uppercaseRatio = letters.length > 0 ? uppercaseLetters.length / letters.length : 0
  const endsLikeSentence = /[.!?]$/.test(text)
  const hasSentencePunctuation = /[,;:]/.test(text)
  const looksLikeShortTitle = naturalLanguageTokens <= 7
    && uppercaseRatio >= 0.55
    && !endsLikeSentence
    && !hasSentencePunctuation
  if (looksLikeShortTitle) {
    return { reviewable: false, score: 0, text }
  }

  const hardNoiseCount = (text.match(/[<>\uFFFD\u25A1]/g) || []).length
  if (hardNoiseCount > 0 && hardNoiseCount / characterCount > 0.005) {
    return { reviewable: false, score: 0, text }
  }

  const unsupportedCharacterCount = characters.filter((character) =>
    !/[\p{L}\p{N}\s.,;:!?'"()/%&+@#-]/u.test(character)).length
  if (unsupportedCharacterCount >= 2 || unsupportedCharacterCount / characterCount > 0.03) {
    return { reviewable: false, score: 0, text }
  }

  const digitCount = (text.match(/[0-9]/g) || []).length
  if (digitCount > 0 && digitCount / characterCount > 0.25) {
    return { reviewable: false, score: 0, text }
  }

  const hasUnmatchedTrailingBracket = /[\])}]$/.test(text)
    && !(/[([{]/.test(text) && /[\])}]/.test(text))
  if (hasUnmatchedTrailingBracket) {
    return { reviewable: false, score: 0, text }
  }

  if (/(?:\/|\\)\s*\d+\s*$/.test(text)) {
    return { reviewable: false, score: 0, text }
  }

  if (/(^|\s)[\\/](\s|$)/.test(text)) {
    return { reviewable: false, score: 0, text }
  }

  const sentenceTerminatorCount = (text.match(/[.!?]/g) || []).length
  if (sentenceTerminatorCount > 3) {
    return { reviewable: false, score: 0, text }
  }

  const hasTrailingUppercaseHeading = /\b[A-Z]{2,}(?:\s+[A-Z]{2,})+\s*$/.test(text)
    && uppercaseRatio < 0.7
  if (hasTrailingUppercaseHeading) {
    return { reviewable: false, score: 0, text }
  }

  if (/\b(?:and|or)\s+[A-Z][a-z][.!?]?$/.test(text)) {
    return { reviewable: false, score: 0, text }
  }

  if (/\b[a-z]{2,}\s+,\s+[a-z]{2,}\b/.test(text)) {
    return { reviewable: false, score: 0, text }
  }

  if (/[,;:]?\s+[a-z]\s*$/.test(text)) {
    return { reviewable: false, score: 0, text }
  }

  if (/\b\d\)|\s[.,]\s|,\s[.,]\s/.test(text)) {
    return { reviewable: false, score: 0, text }
  }

  let score = readableWordCount * 4
  if (endsLikeSentence) score += 18
  if (hasSentencePunctuation) score += 4
  if (text.length >= 45 && text.length <= 220) score += 8
  if (originalText !== text) score -= 3
  score -= unsupportedCharacterCount * 10
  score -= hardNoiseCount * 20
  score -= Math.round(uppercaseRatio * 8)

  return {
    reviewable: score >= 24,
    score,
    text,
  }
}

const isUsefulDocumentEvidenceSegment = (value) =>
  getDocumentEvidenceSegmentQuality(value).reviewable

export const isGovernedDiscoveryEvidenceFact = (value) => {
  const fact = sanitizeFact(value)
  if (!fact) return false

  const text = fact
    .replace(/^(?:Website|Document)\s+(?:title|description|heading|body|Customer Document|Customer Notes|Proposal|Annual Report|Strategy Deck|Competitor Analysis|Product Brochure|Implementation Documentation|Reference Material):\s*/i, '')
    .trim()
  if (!text) return false

  if (STYLE_OR_CODE_FRAGMENT_PATTERNS.some((pattern) => pattern.test(text))) return false

  const symbolCount = (text.match(/[{}[\];=<>]/g) || []).length
  if (symbolCount >= 3 && symbolCount / Math.max(text.length, 1) > 0.04) return false

  const naturalLanguageTokens = countNaturalLanguageTokens(text)
  const whitespaceWords = countWhitespaceSeparatedWords(text)
  return naturalLanguageTokens >= 3 && whitespaceWords >= 3
}

const normalizeDocumentAssetType = (value) => {
  const normalized = String(value || '').trim().toUpperCase().replace(/[\s-]+/g, '_')
  return Object.values(DOCUMENT_ASSET_TYPES).includes(normalized)
    ? normalized
    : DOCUMENT_ASSET_TYPES.CUSTOMER_DOCUMENT
}

const formatDocumentAssetLabel = (value) => String(value || DOCUMENT_ASSET_TYPES.CUSTOMER_DOCUMENT)
  .trim()
  .toLowerCase()
  .split('_')
  .filter(Boolean)
  .map((part) => `${part.charAt(0).toUpperCase()}${part.slice(1)}`)
  .join(' ')

export const normalizeDocumentFileName = (value) => {
  const trimmed = String(value || '').trim()
  const fileName = trimmed.split(/[\\/]+/).filter(Boolean).pop() || ''
  return fileName.slice(0, 255)
}

const getDocumentExtension = (fileName = '') => {
  const normalized = String(fileName || '').trim().toLowerCase()
  const dotIndex = normalized.lastIndexOf('.')
  return dotIndex >= 0 ? normalized.slice(dotIndex) : ''
}

const getDocumentType = ({ fileName, mimeType }) => {
  const normalizedMimeType = String(mimeType || '').trim().toLowerCase().split(';')[0]
  const extension = getDocumentExtension(fileName)
  return DOCUMENT_TYPE_BY_MIME[normalizedMimeType] || DOCUMENT_TYPE_BY_EXTENSION[extension] || ''
}

export const documentSourceFileLimit = source =>
  documentUploadFileLimit(getDocumentType(source) === 'PPTX')

export const uploadedDocumentSourceId = (fileName, documentHash, index, runId) =>
  `document_${hashValue({ fileName, documentHash, index, ...(runId ? { runId } : {}) })}`

const getUnsupportedPowerPointMessage = (fileName = '') => {
  const extension = getDocumentExtension(fileName)
  if (extension === '.ppt') {
    return 'Older PowerPoint files are not supported. Save the presentation as PPTX and extract again.'
  }
  if (extension === '.pptm') {
    return 'Macro-enabled PowerPoint files are not supported. Save the presentation as a non-macro PPTX and extract again.'
  }
  if (extension === '.pps' || extension === '.ppsx') {
    return 'PowerPoint show files are not supported. Save the presentation as PPTX and extract again.'
  }
  return ''
}

export const decodeDocumentBuffer = (documentSource = {}) => {
  const textContent = String(documentSource?.textContent || '').trim()
  if (textContent) {
    return Buffer.from(textContent, 'utf8')
  }

  const base64Content = String(documentSource?.contentBase64 || '').trim()
  if (!base64Content) return Buffer.alloc(0)

  const cleanedBase64 = base64Content.includes(',')
    ? base64Content.slice(base64Content.indexOf(',') + 1)
    : base64Content

  try {
    return Buffer.from(cleanedBase64, 'base64')
  } catch {
    return Buffer.alloc(0)
  }
}

const decodeHtmlEntities = (value, numeric = false) => numeric
  ? String(value ?? '').replace(/&(?:nbsp|amp|quot|apos|lt|gt|#\d+|#x[0-9a-f]+);/gi, entity => {
    const named = { nbsp: ' ', amp: '&', quot: '"', apos: "'", lt: '<', gt: '>' }
    const token = entity.slice(1, -1).toLowerCase()
    if (Object.hasOwn(named, token)) return named[token]
    const point = token.startsWith('#x') ? Number.parseInt(token.slice(2), 16) : Number(token.slice(1))
    return Number.isSafeInteger(point) && point >= 32 && point <= 0x10ffff
      && !(point >= 0x7f && point <= 0x9f) && !(point >= 0xd800 && point <= 0xdfff)
      ? String.fromCodePoint(point) : entity
  })
  : String(value ?? '')
  .replace(/&nbsp;/gi, ' ')
  .replace(/&amp;/gi, '&')
  .replace(/&quot;/gi, '"')
  .replace(/&#39;/gi, "'")
  .replace(/&apos;/gi, "'")
  .replace(/&lt;/gi, '<')
  .replace(/&gt;/gi, '>')

const stripHtmlToText = (value, numeric = false) => decodeHtmlEntities(String(value ?? '')
  .replace(/<script[\s\S]*?<\/script>/gi, ' ')
  .replace(/<style[\s\S]*?<\/style>/gi, ' ')
  .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
  .replace(/<[^>]+>/g, ' '), numeric)

const normalizeWebsiteHostname = (hostname) =>
  String(hostname || '').trim().toLowerCase().replace(/^\[(.*)\]$/, '$1').replace(/^www\./, '')

const getWebsiteDnsLookup = () =>
  (typeof globalThis.__STORYLINEOS_DISCOVERY_DNS_LOOKUP__ === 'function'
    ? globalThis.__STORYLINEOS_DISCOVERY_DNS_LOOKUP__
    : lookup)

const assertWebsiteResolvesPublicly = async (hostname) => {
  const normalizedHostname = normalizeWebsiteHostForNetworkCheck(hostname)
  if (isBlockedWebsiteHost(normalizedHostname)) {
    throw new Error('Website acquisition target must remain a publicly accessible domain.')
  }
  if (isIP(normalizedHostname)) return

  let records
  try {
    records = await getWebsiteDnsLookup()(normalizedHostname, { all: true, verbatim: true })
  } catch {
    throw new Error('Website acquisition could not verify public DNS resolution.')
  }

  const resolvedAddresses = Array.isArray(records) ? records.map((record) => record?.address).filter(Boolean) : []
  if (resolvedAddresses.length === 0) {
    throw new Error('Website acquisition could not verify public DNS resolution.')
  }
  if (resolvedAddresses.some((address) => isBlockedWebsiteHost(address))) {
    throw new Error('Website acquisition target must remain a publicly accessible domain.')
  }
}

const assertWebsiteDomainBoundary = ({ requestedUrl, finalUrl }) => {
  const requested = new URL(requestedUrl)
  const final = new URL(finalUrl || requestedUrl)
  if (normalizeWebsiteHostname(requested.hostname) !== normalizeWebsiteHostname(final.hostname)) {
    throw new Error('Website acquisition redirected outside the requested domain.')
  }
  if (isBlockedWebsiteHost(final.hostname)) {
    throw new Error('Website acquisition target must remain a publicly accessible domain.')
  }
}

const assertWebsiteAcquisitionActive = (signal) => {
  if (signal?.aborted) throw new Error('Website acquisition timed out.')
}

const researchWebsiteObservations = new WeakMap()
const acquiredWebsiteOriginals = new WeakMap()
const acquiredDocumentOriginals = new WeakMap()
const acquiredDocumentBatches = new WeakMap()
export const hasAcquiredDocumentOriginal = material => acquiredDocumentOriginals.has(material)
const verifiedDocumentOriginal = material => {
  const record = acquiredDocumentOriginals.get(material)
  requireOriginal(record && record.materialHash === originalHash(material), 'ACQUISITION_BINDING_INVALID')
  return record
}
export const readAcquiredDocumentOriginal = material => {
  const record = verifiedDocumentOriginal(material)
  return { bytes: Buffer.from(record.bytes), binding: JSON.parse(record.binding) }
}
export const readAcquiredDocumentMaterials = batch => {
  const record = acquiredDocumentBatches.get(batch)
  requireOriginal(record && record.materialHash === originalHash(batch), 'ACQUISITION_BINDING_INVALID')
  for (const material of record.materials) verifiedDocumentOriginal(material)
  return [...record.materials]
}

const websiteOriginalBinding = material => ({ sourceId: material.sourceRegistryEntry.sourceId,
  contentHash: material.sourceRegistryEntry.contentHash, locator: originalSourceLocator(material.sourceRegistryEntry),
  sourceCapture: material.sourceRegistryEntry.sourceCapture, ...projectCustomerSuppliedResearch(material.sourceRegistryEntry) })

// Exact Fetch Response.body bytes (after HTTP content decoding), never a DTO field.
export const readAcquiredWebsiteOriginal = material => {
  const record = acquiredWebsiteOriginals.get(material)
  requireOriginal(record && record.materialHash === originalHash(material), 'ACQUISITION_BINDING_INVALID')
  return { bytes: Buffer.from(record.bytes), binding: JSON.parse(record.binding) }
}

const readWebsiteResponseText = async (response, { signal, maxResponseBytes, onProgress, retainOriginalBytes = false } = {}) => {
  assertWebsiteAcquisitionActive(signal)
  const maxCharacters = WEBSITE_ACQUISITION_LIMITS.maxContentCharacters
  if (!response?.body?.getReader) {
    if (retainOriginalBytes) throw new Error('Original retention requires a streamed website byte response.')
    if (maxResponseBytes !== undefined) throw new Error('Bounded research requires a streamed website response.')
    const contentLength = Number(response?.headers?.get?.('content-length'))
    if (!Number.isFinite(contentLength) || contentLength > maxCharacters) {
      throw new Error('Website acquisition response exceeds the supported size limit.')
    }
    const text = String(await response.text())
    assertWebsiteAcquisitionActive(signal)
    return {
      text: text.slice(0, maxCharacters),
      truncated: text.length > maxCharacters,
      characterLimit: maxCharacters,
      charactersRead: Math.min(text.length, maxCharacters),
    }
  }

  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let text = ''
  let truncated = false
  let bytesRead = 0
  const originalChunks = []
  let originalByteLength = 0
  const cancelOnAbort = () => {
    try {
      Promise.resolve(reader.cancel?.()).catch(() => {})
    } catch { /* Cancellation must not extend the acquisition deadline. */ }
  }
  signal?.addEventListener('abort', cancelOnAbort, { once: true })

  try {
    while (true) {
      if (signal?.aborted) {
        throw new Error('Website acquisition timed out.')
      }
      const { done, value } = await reader.read()
      assertWebsiteAcquisitionActive(signal)
      if (done) break
      // Charge the received chunk before a retention ceiling can reject it.
      if (maxResponseBytes !== undefined) {
        if (!(value instanceof Uint8Array)) throw new Error('Website response is not a byte stream.')
        bytesRead += value.byteLength
        onProgress?.({ responseText: text, bytesRead })
        if (bytesRead > maxResponseBytes) {
          cancelOnAbort()
          throw new Error('Website response exceeded its research byte limit.')
        }
      }
      if (retainOriginalBytes) {
        if (!(value instanceof Uint8Array)) throw new Error('Website response is not a byte stream.')
        originalByteLength += value.byteLength
        if (originalByteLength > 320000) {
          cancelOnAbort()
          throw new Error('Website original exceeds its supported byte limit.')
        }
        originalChunks.push(Buffer.from(value))
      }
      const decodedChunk = decoder.decode(value, { stream: true })
      const remainingCharacters = maxCharacters - text.length
      if (decodedChunk.length > remainingCharacters) {
        text += decodedChunk.slice(0, Math.max(0, remainingCharacters))
        onProgress?.({ responseText: text, bytesRead })
        truncated = true
        await reader.cancel?.()
        break
      }
      text += decodedChunk
      onProgress?.({ responseText: text, bytesRead })
      if (text.length >= maxCharacters && !retainOriginalBytes) {
        truncated = true
        await reader.cancel?.()
        break
      }
    }
    if (!truncated) {
      const finalChunk = decoder.decode()
      const remainingCharacters = maxCharacters - text.length
      if (finalChunk.length > remainingCharacters) {
        text += finalChunk.slice(0, Math.max(0, remainingCharacters))
        truncated = true
      } else {
        text += finalChunk
      }
    }
    return {
      text,
      truncated,
      characterLimit: maxCharacters,
      charactersRead: text.length,
      ...(maxResponseBytes !== undefined ? { bytesRead } : {}),
      ...(retainOriginalBytes && !truncated ? { originalBytes: Buffer.concat(originalChunks) } : {}),
    }
  } catch (error) {
    if (maxResponseBytes === undefined) throw error
    const safe = new Error('Website research response could not be completely captured.')
    researchWebsiteObservations.set(safe, { responseText: text, bytesRead, limitExceeded: bytesRead > maxResponseBytes })
    throw safe
  } finally {
    signal?.removeEventListener('abort', cancelOnAbort)
    reader.releaseLock?.()
  }
}

const fetchWebsiteWithGovernedRedirects = async ({ normalizedUrl, signal, maxRedirects = WEBSITE_ACQUISITION_LIMITS.maxRedirects, nativeGithubCapture }) => {
  let currentUrl = normalizedUrl

  for (let redirectCount = 0; redirectCount <= maxRedirects; redirectCount += 1) {
    assertWebsiteAcquisitionActive(signal)
    const currentParsedUrl = new URL(currentUrl)
    await assertWebsiteResolvesPublicly(currentParsedUrl.hostname)
    assertWebsiteAcquisitionActive(signal)

    let response
    try {
      response = await globalThis.fetch(currentUrl, {
        redirect: 'manual',
        signal,
        headers: {
          ...(nativeGithubCapture ? githubCaptureHeaders : { accept: 'text/html,application/xhtml+xml,text/plain;q=0.8' }),
          'user-agent': 'StorylineOS-Discovery-Acquisition/1.0',
        },
      })
    } catch (err) {
      throw new Error(err?.name === 'AbortError'
        ? 'Website acquisition timed out.'
        : 'Website acquisition could not fetch the requested website.')
    }

    assertWebsiteAcquisitionActive(signal)
    const status = Number(response?.status)
    if (status >= 300 && status < 400) {
      if (maxRedirects === 0) throw new Error('Website acquisition exceeded its redirect limit.')
      const location = response.headers?.get?.('location')
      if (!location) {
        throw new Error('Website acquisition redirect was missing a target location.')
      }
      const nextUrl = new URL(location, currentUrl).toString()
      assertWebsiteDomainBoundary({ requestedUrl: normalizedUrl, finalUrl: nextUrl })
      await assertWebsiteResolvesPublicly(new URL(nextUrl).hostname)
      assertWebsiteAcquisitionActive(signal)
      currentUrl = nextUrl
      continue
    }

    return response
  }

  throw new Error('Website acquisition exceeded the supported redirect limit.')
}

const extractHtmlMatch = (html, pattern) => {
  const match = String(html || '').match(pattern)
  return sanitizeFact(stripHtmlToText(match?.[1] || ''))
}

const websiteMetaDescription = (tag) => {
  const name = tag.match(/\sname\s*=\s*(["'])([\s\S]*?)\1/i)
  const content = tag.match(/\scontent\s*=\s*(["'])([\s\S]*?)\1/i)
  return name?.[2].toLowerCase() === 'description' && content
    ? content[2] : undefined
}

// Retain source-authored metadata in future ordinary captures, at its tag position.
export const ordinaryWebsiteCaptureText = (html) => stripHtmlToText(html.replace(/<meta\b[^>]*>/gi, tag => {
  const description = websiteMetaDescription(tag)
  return description === undefined ? tag : ` ${description} `
}), true)

// Preserve adjacent paragraph context; include its heading only when no layout
// boundary separates it from the first paragraph.
const ordinaryWebsiteSectionContexts = html => {
  const groups = []
  let heading = null, group = null
  for (const match of html.matchAll(/<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1\s*>|<\/?h[1-6]\b[^>]*>|<p\b[^>]*>[\s\S]*?<\/p\s*>/gi)) {
    if (/^<\/?h/i.test(match[0])) {
      heading = match[1] && Number(match[1]) <= 3 && !/<\/?h[1-6]\b/i.test(match[2])
        ? { start: match.index, end: match.index + match[0].length } : null
      group = null
      continue
    }
    const paragraph = match[0].replace(/^<p\b[^>]*>|<\/p\s*>$/gi, '')
    if (!heading || !isGovernedDiscoveryEvidenceFact(stripHtmlToText(paragraph, true))) {
      group = null
      continue
    }
    const gap = html.slice(group?.end ?? heading.end, match.index)
    if ((group && gap.trim()) || (!group && (/<\/?(?:section|article|table|ul|ol|blockquote)\b/i.test(gap)
      || stripHtmlToText(gap, true).trim()))) {
      heading = null
      group = null
      continue
    }
    if (!group) {
      const start = /<\/?(?!span\b|b\b|strong\b|em\b|i\b|a\b|small\b|s\b|u\b|br\b)[a-z][^>]*>/i.test(gap)
        ? match.index : heading.start
      group = { start, end: match.index + match[0].length, paragraphs: 0, hasShortParagraph: false, unsupported: false }
      groups.push(group)
    }
    group.paragraphs += 1
    group.hasShortParagraph ||= sanitizeFact(stripHtmlToText(paragraph, true)).length <= 260
    group.end = match.index + match[0].length
    group.unsupported ||= /<\/?(?:p|div|section|article|table|thead|tbody|tr|td|th|ul|ol|li|blockquote|h[1-6])\b/i.test(paragraph)
  }
  return groups.filter(group => group.paragraphs >= 2 && group.hasShortParagraph).map(group => {
    const exactSegment = stripHtmlToText(html.slice(group.start, group.end), true).trim()
    return { kind: 'body', text: sanitizeFact(exactSegment), exactSegment, unsupported: group.unsupported,
      sourceStart: group.start, sourceEnd: group.end }
  }).filter(segment => segment.text.length > 260)
}

const extractLongWebsiteContexts = (html, captureText, profileLimits, ordinary = false) => {
  const visible = html.replace(/<(script|style|noscript)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
  const seen = new Set()
  const sections = ordinary ? ordinaryWebsiteSectionContexts(visible) : []
  const longParagraphs = Array.from(visible.matchAll(/<p\b[^>]*>([\s\S]*?)<\/p\s*>/gi))
    .filter(match => !sections.some(section => match.index >= section.sourceStart
      && match.index + match[0].length <= section.sourceEnd))
    .map(match => ({ kind: 'body', text: sanitizeFact(stripHtmlToText(match[1], ordinary)), exactSegment: stripHtmlToText(match[1], ordinary),
      unsupported: /<\/?(?:p|div|section|article|table|thead|tbody|tr|td|th|ul|ol|li|blockquote|h[1-6])\b/i.test(match[1]) }))
    .filter(segment => segment.text.length > 260 && isGovernedDiscoveryEvidenceFact(segment.text))
  const contexts = [...sections, ...longParagraphs]
    .filter(segment => {
      const key = segment.text.toLowerCase()
      if (seen.has(key)) return false
      seen.add(key); return true
    }).slice(0, profileLimits.maxCandidateSegments)
  const ranges = contexts.slice(0, profileLimits.maxEvidenceObjects).map(segment => {
    if (segment.unsupported) throw new Error('Website contextual extraction cannot select nested paragraph structure.')
    if (ordinary && segment.text.length + 'Website body: '.length > 8000)
      throw new Error('Website contextual extraction exceeds the supported fact size.')
    const start = captureText.indexOf(segment.exactSegment)
    if (start < 0 || captureText.indexOf(segment.exactSegment, start + 1) !== -1) {
      throw new Error('Website contextual extraction requires a unique exact capture paragraph.')
    }
    return { start, end: start + segment.exactSegment.length }
  })
  let bodyText = captureText
  for (const { start, end } of ranges.sort((a, b) => b.start - a.start)) {
    bodyText = bodyText.slice(0, start) + '\n'.repeat(end - start) + bodyText.slice(end)
  }
  return { contexts, bodyText }
}

const extractHtmlSegments = (html, { acquisitionProfile, recordSourceCapture = false, captureText: recordedCaptureText } = {}) => {
  const sourceHtml = String(html || '')
  const ordinary = recordedCaptureText !== undefined
  const textOf = value => stripHtmlToText(value, ordinary)
  const profileLimits = getWebsiteAcquisitionProfileLimits(acquisitionProfile)
  const title = ordinary ? sanitizeFact(textOf(sourceHtml.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] || ''))
    : extractHtmlMatch(sourceHtml, /<title[^>]*>([\s\S]*?)<\/title>/i)
  const rawDescription = recordedCaptureText === undefined ? undefined
    : Array.from(sourceHtml.matchAll(/<meta\b[^>]*>/gi)).map(match => websiteMetaDescription(match[0])).find(Boolean)
  const descriptionText = rawDescription === undefined ? undefined : textOf(rawDescription).trim()
  const description = recordedCaptureText !== undefined ? sanitizeFact(descriptionText) : extractHtmlMatch(
    sourceHtml,
    /<meta[^>]+name=["']description["'][^>]+content=["']([^"']+)["'][^>]*>/i,
  ) || extractHtmlMatch(
    sourceHtml,
    /<meta[^>]+content=["']([^"']+)["'][^>]+name=["']description["'][^>]*>/i,
  )
  const headingMatches = Array.from(sourceHtml.matchAll(/<h[1-3][^>]*>([\s\S]*?)<\/h[1-3]>/gi))
    .map((match) => ({ kind: 'heading', text: sanitizeFact(textOf(match[1])),
      ...(ordinary ? { supportText: textOf(match[1]).trim() } : {}) }))
  const captureText = recordedCaptureText ?? stripHtmlToText(sourceHtml)
  const { contexts, bodyText: remainingText } = recordSourceCapture
    ? extractLongWebsiteContexts(sourceHtml, captureText, profileLimits, ordinary) : { contexts: [], bodyText: captureText }
  // Body candidates must not bridge description text omitted from their input.
  const bodyHtml = ordinary ? sourceHtml.replace(/<meta\b[^>]*>/gi,
    tag => websiteMetaDescription(tag) === undefined ? tag : '\n') : sourceHtml
  const bodyText = recordedCaptureText === undefined ? remainingText
    : contexts.slice(0, profileLimits.maxEvidenceObjects).reduce((text, segment) =>
      text.replace(segment.exactSegment, '\n'.repeat(segment.exactSegment.length)), textOf(bodyHtml))
  const bodySegments = bodyText
    .split(/[.!?\n\r]+/)
    .map(raw => ({ text: sanitizeFact(raw), ...(ordinary ? { supportText: raw.trim() } : {}) }))
    .filter(segment => segment.text.length >= 24 && segment.text.length <= 260)
    .filter(segment => isGovernedDiscoveryEvidenceFact(segment.text))

  const segments = [
    ...contexts,
    title ? { kind: 'title', text: title, ...(recordedCaptureText !== undefined
      ? { supportText: textOf(sourceHtml.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] || '').trim() } : {}) } : null,
    description ? { kind: 'description', text: description,
      ...(recordedCaptureText !== undefined ? { supportText: descriptionText } : {}) } : null,
    ...headingMatches,
    ...bodySegments.slice(0, profileLimits.maxCandidateSegments).map(segment => ({ kind: 'body', ...segment })),
  ].filter(Boolean)
    .filter((segment) => isGovernedDiscoveryEvidenceFact(segment.text))

  const seen = new Set()
  const unique = segments.filter((segment) => {
    const key = segment.text.toLowerCase()
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
  return contexts.length ? unique.slice(0, profileLimits.maxCandidateSegments) : unique
}

const classifyWebsiteSegment = (segment) => {
  if (segment.kind === 'title' || segment.kind === 'description') {
    return {
      category: DISCOVERY_EVIDENCE_CATEGORIES.COMPANY,
      coverageArea: 'Company',
    }
  }

  const matchedRule = WEBSITE_EXTRACTION_RULES.find((rule) => rule.pattern.test(segment.text))
  return matchedRule || {
    category: DISCOVERY_EVIDENCE_CATEGORIES.VALUE_DRIVERS,
    coverageArea: 'Decision Context',
  }
}

const extractDocumentSegments = (text, { documentType = '', prioritizeQuality = false, retainCaptureSegment = false, completeSentences = false } = {}) => {
  const sourceText = normalizeDocumentExtractionText(text)
  if (!sourceText) return []
  const isPresentationText = String(documentType || '').trim().toUpperCase() === 'PPTX'

  const sentenceSegments = sourceText
    // Reports keep soft line breaks inside the literal supporting span.
    .split(completeSentences ? /(?<=[.!?]["'”’)\]]?)\s+|\n{2,}/ : /(?<=[.!?])\s+|[\n\r]+/)
    .map((raw) => ({ raw: raw.trim(), display: sanitizeFact(raw) }))
    .filter(({ display }) => display.length >= 18 && display.length <= 320)
    .filter(({ raw }) => !completeSentences || /[.!?]["'”’)\]]?$/.test(raw)
      && sourceText.indexOf(raw, sourceText.indexOf(raw) + 1) === -1)

  const fallbackSegments = completeSentences ? [] : sourceText
    .split(/\s{2,}|[;|•]+/)
    .map((raw) => ({ raw: raw.trim(), display: sanitizeFact(raw) }))
    .filter(({ display }) => display.length >= 18 && display.length <= 320)

  const segments = [...sentenceSegments, ...fallbackSegments]
  const seen = new Set()

  const candidates = segments
    .filter((segment) => {
      const key = segment.display.toLowerCase()
      if (seen.has(key)) return false
      seen.add(key)
      return true
    })
    .map((segment, index) => ({
      index,
      exactSegment: segment.raw,
      quality: getDocumentEvidenceSegmentQuality(segment.display),
    }))
    .filter((segment) => segment.quality.reviewable)
    .filter((segment) => !isPresentationText || !isWeakPresentationEvidenceSegment(segment.quality.text))

  if (prioritizeQuality) {
    candidates.sort((a, b) => b.quality.score - a.quality.score || a.index - b.index)
  }

  return candidates
    .slice(0, DOCUMENT_ACQUISITION_LIMITS.maxCandidateSegments)
    .map((segment, index) => ({
      kind: index === 0 ? 'summary' : 'body',
      text: segment.quality.text,
      ...(retainCaptureSegment ? { exactSegment: segment.exactSegment } : {}),
    }))
}

export const classifyDocumentSegment = (segment) => {
  const matchedRule = WEBSITE_EXTRACTION_RULES.find((rule) => rule.pattern.test(segment.text))
  return matchedRule || {
    category: DISCOVERY_EVIDENCE_CATEGORIES.VALUE_DRIVERS,
    coverageArea: 'Decision Context',
  }
}

const decodePdfLiteralString = (value) => String(value || '')
  .replace(/\\n/g, '\n')
  .replace(/\\r/g, '\r')
  .replace(/\\t/g, '\t')
  .replace(/\\b/g, '\b')
  .replace(/\\f/g, '\f')
  .replace(/\\([()\\])/g, '$1')
  .replace(/\\([0-7]{1,3})/g, (_match, octal) => String.fromCharCode(parseInt(octal, 8)))

const decodePdfHexString = (value) => {
  const normalizedHex = String(value || '').replace(/[^0-9a-f]/gi, '')
  if (!normalizedHex) return ''
  const paddedHex = normalizedHex.length % 2 === 0 ? normalizedHex : `${normalizedHex}0`
  const bytes = []
  for (let index = 0; index < paddedHex.length; index += 2) {
    bytes.push(parseInt(paddedHex.slice(index, index + 2), 16))
  }
  const buffer = Buffer.from(bytes.filter((byte) => Number.isFinite(byte)))
  const utf16Text = buffer.length >= 2 && buffer[0] === 0xfe && buffer[1] === 0xff
    ? buffer.toString('utf16le')
    : ''
  return sanitizeFact(utf16Text || buffer.toString('utf8') || buffer.toString('latin1'))
}

const extractPdfOperatorText = (value) => {
  const source = String(value || '')
  const literals = Array.from(source.matchAll(/\((?:\\.|[^\\)]){2,}\)\s*(?:Tj|'|"|TJ)/g))
    .map((match) => decodePdfLiteralString(match[0].replace(/\)\s*(?:Tj|'|"|TJ).*$/s, '').replace(/^\(/, '')))
  const arrayLiterals = Array.from(source.matchAll(/\[((?:.|\n|\r)*?)\]\s*TJ/g))
    .flatMap((match) => Array.from(String(match[1] || '').matchAll(/\((?:\\.|[^\\)]){2,}\)|<([0-9a-fA-F\s]+)>/g))
      .map((tokenMatch) => {
        const token = tokenMatch[0]
        return token.startsWith('<')
          ? decodePdfHexString(token)
          : decodePdfLiteralString(token.slice(1, -1))
      }))
  const hexStrings = Array.from(source.matchAll(/<([0-9a-fA-F\s]{8,})>\s*Tj/g))
    .map((match) => decodePdfHexString(match[1]))

  return sanitizeFact([...literals, ...arrayLiterals, ...hexStrings].filter(Boolean).join(' '))
}

const extractPdfOperatorFallbackText = (buffer) => {
  const rawText = buffer.toString('latin1')
  const extractedParts = [extractPdfOperatorText(rawText)]
  const streamPattern = /(<<[\s\S]{0,1200}?>>)\s*stream\r?\n?([\s\S]*?)\r?\n?endstream/g

  for (const match of rawText.matchAll(streamPattern)) {
    const descriptor = match[1] || ''
    const streamBytes = Buffer.from(match[2] || '', 'binary')
    let streamText = ''

    if (/\/FlateDecode\b/i.test(descriptor)) {
      try {
        streamText = zlib.inflateSync(streamBytes).toString('latin1')
      } catch {
        try {
          streamText = zlib.inflateRawSync(streamBytes).toString('latin1')
        } catch {
          streamText = ''
        }
      }
    } else {
      streamText = streamBytes.toString('latin1')
    }

    if (streamText) extractedParts.push(extractPdfOperatorText(streamText))
  }

  return sanitizeFact(extractedParts.filter(Boolean).join(' '))
}

const initiatePdfCleanup = (resource, method) => {
  try {
    Promise.resolve(resource?.[method]?.()).catch(() => {})
  } catch { /* Cleanup must not extend an expired extraction deadline. */ }
}

const assertPdfExtractionActive = (ref, message) => {
  if (ref.cancelled) throw new Error(message)
}

const extractPdfJsTextWithoutTimeout = async (buffer, documentRef = {}) => {
  const document = await loadPdfDocument(buffer)
  documentRef.current = document
  const pageTexts = []
  const pageCount = Number(document?.numPages || 0)
  const maxPages = Math.min(pageCount, DOCUMENT_ACQUISITION_LIMITS.maxPdfTextPages)

  try {
    assertPdfExtractionActive(documentRef, PDF_TEXT_TIMEOUT_ERROR)
    for (let pageNumber = 1; pageNumber <= maxPages; pageNumber += 1) {
      assertPdfExtractionActive(documentRef, PDF_TEXT_TIMEOUT_ERROR)
      const page = await document.getPage(pageNumber)
      assertPdfExtractionActive(documentRef, PDF_TEXT_TIMEOUT_ERROR)
      const textContent = await page.getTextContent({
        disableCombineTextItems: false,
        normalizeWhitespace: true,
      })
      assertPdfExtractionActive(documentRef, PDF_TEXT_TIMEOUT_ERROR)
      const lines = []
      let currentLine = ''
      let currentY = null

      for (const item of textContent.items || []) {
        const text = String(item?.str || '').trim()
        if (!text) continue

        const itemY = Array.isArray(item.transform)
          ? Math.round(Number(item.transform[5] || 0))
          : null
        const startsNewLine = currentY !== null
          && itemY !== null
          && Math.abs(itemY - currentY) > 2

        if (startsNewLine && currentLine) {
          lines.push(currentLine)
          currentLine = text
        } else {
          currentLine = currentLine ? `${currentLine} ${text}` : text
        }

        if (itemY !== null) currentY = itemY
      }

      if (currentLine) lines.push(currentLine)
      pageTexts.push(lines.join('\n'))
    }
  } finally {
    documentRef.current = null
    await document.destroy?.()
  }

  return normalizeDocumentExtractionText(pageTexts.filter(Boolean).join('\n'))
}

const extractPdfJsText = async (buffer) => {
  const documentRef = { current: null }
  return withTimeout({
    promise: extractPdfJsTextWithoutTimeout(buffer, documentRef),
    timeoutMs: DOCUMENT_ACQUISITION_LIMITS.pdfTextTimeoutMs,
    timeoutMessage: PDF_TEXT_TIMEOUT_ERROR,
    onTimeout: () => {
      documentRef.cancelled = true
      initiatePdfCleanup(documentRef.current, 'destroy')
    },
  })
}

const renderPdfPageToPngBuffer = async (page) => {
  const viewport = page.getViewport({ scale: DOCUMENT_ACQUISITION_LIMITS.pdfOcrRenderScale })
  const width = Math.ceil(viewport.width)
  const height = Math.ceil(viewport.height)
  const canvas = createCanvas(width, height)
  const canvasContext = canvas.getContext('2d')

  canvasContext.fillStyle = '#ffffff'
  canvasContext.fillRect(0, 0, width, height)

  await page.render({
    canvasContext,
    viewport,
    background: '#ffffff',
  }).promise

  return canvas.toBuffer('image/png')
}

const createPdfOcrWorker = async (workerRef) => {
  const worker = await createOcrWorker('eng', 1, {
    cacheMethod: 'none',
    corePath: PDF_OCR_CORE_PATH,
    langPath: PDF_OCR_LANGUAGE_DATA_URL,
    workerPath: PDF_OCR_WORKER_PATH,
  })

  workerRef.current = worker
  assertPdfExtractionActive(workerRef, PDF_OCR_TIMEOUT_ERROR)
  await worker.setParameters({
    preserve_interword_spaces: '1',
    tessedit_pageseg_mode: OCR_PAGE_SEGMENTATION_MODES.AUTO,
    user_defined_dpi: '300',
  })

  assertPdfExtractionActive(workerRef, PDF_OCR_TIMEOUT_ERROR)
  return worker
}

const extractPdfOcrTextWithoutTimeout = async (buffer, workerRef = {}) => {
  const document = await loadPdfDocument(buffer, {
    canvasFactory: new PdfOcrCanvasFactory(),
  })
  workerRef.document = document
  const pageCount = Number(document?.numPages || 0)
  const maxPages = Math.min(pageCount, DOCUMENT_ACQUISITION_LIMITS.maxPdfOcrPages)
  const pageTexts = []
  const pageConfidences = []

  let worker
  try {
    assertPdfExtractionActive(workerRef, PDF_OCR_TIMEOUT_ERROR)
    if (maxPages <= 0) throw new Error(PDF_OCR_NO_READABLE_TEXT_ERROR)
    worker = await createPdfOcrWorker(workerRef)
    assertPdfExtractionActive(workerRef, PDF_OCR_TIMEOUT_ERROR)

    for (let pageNumber = 1; pageNumber <= maxPages; pageNumber += 1) {
      const page = await document.getPage(pageNumber)
      assertPdfExtractionActive(workerRef, PDF_OCR_TIMEOUT_ERROR)
      const imageBuffer = await renderPdfPageToPngBuffer(page)
      assertPdfExtractionActive(workerRef, PDF_OCR_TIMEOUT_ERROR)
      const { data } = await worker.recognize(imageBuffer)
      assertPdfExtractionActive(workerRef, PDF_OCR_TIMEOUT_ERROR)
      const pageText = normalizeDocumentExtractionText(data?.text || '')

      if (pageText) pageTexts.push(pageText)
      if (Number.isFinite(Number(data?.confidence))) {
        pageConfidences.push(Number(data.confidence))
      }
    }
  } finally {
    const currentWorker = worker || workerRef.current
    workerRef.current = null
    try {
      await currentWorker?.terminate?.()
    } finally {
      workerRef.document = null
      await document.destroy?.()
    }
  }

  const text = getReadableDocumentExtractionText(pageTexts.join('\n'))
  if (!text) {
    throw new Error(PDF_OCR_NO_READABLE_TEXT_ERROR)
  }

  const averageConfidence = pageConfidences.length > 0
    ? Math.round(pageConfidences.reduce((sum, value) => sum + value, 0) / pageConfidences.length)
    : undefined

  return {
    adapter: 'document-pdf-ocr-tesseract-v1',
    confidenceScore: averageConfidence,
    extractionMethod: 'PDF_OCR',
    ingestionMode: 'OCR_FALLBACK',
    ocrPageCount: pageCount,
    ocrPageLimitReached: pageCount > maxPages,
    ocrPagesProcessed: maxPages,
    text,
  }
}

const extractPdfOcrText = async (buffer) => {
  if (!isPdfOcrEnabled()) {
    throw new Error(PDF_NO_READABLE_TEXT_ERROR)
  }

  const workerRef = { current: null }
  return withTimeout({
    promise: extractPdfOcrTextWithoutTimeout(buffer, workerRef),
    timeoutMs: DOCUMENT_ACQUISITION_LIMITS.pdfOcrTimeoutMs,
    timeoutMessage: PDF_OCR_TIMEOUT_ERROR,
    onTimeout: () => {
      workerRef.cancelled = true
      initiatePdfCleanup(workerRef.current, 'terminate')
      initiatePdfCleanup(workerRef.document, 'destroy')
    },
  })
}

const extractPdfText = async (buffer) => {
  try {
    const parsedText = await extractPdfJsText(buffer)
    const readableText = getReadableDocumentExtractionText(parsedText)
    if (readableText) {
      return {
        adapter: 'document-pdf-text-extraction-v1',
        extractionMethod: 'PDF_TEXT_LAYER',
        ingestionMode: 'TEXT_NATIVE',
        text: readableText,
      }
    }
  } catch {
    // Fall back to the deterministic operator extractor for simple legacy PDFs.
  }

  const fallbackText = getReadableDocumentExtractionText(extractPdfOperatorFallbackText(buffer))
  if (fallbackText) {
    return {
      adapter: 'document-pdf-text-extraction-v1',
      extractionMethod: 'PDF_OPERATOR_TEXT',
      ingestionMode: 'TEXT_NATIVE',
      text: fallbackText,
    }
  }

  try {
    return await extractPdfOcrText(buffer)
  } catch (err) {
    if (err?.message === PDF_OCR_NO_READABLE_TEXT_ERROR || err?.message === PDF_OCR_TIMEOUT_ERROR) {
      throw err
    }
  }

  throw new Error(PDF_NO_READABLE_TEXT_ERROR)
}

const inflateDocxDocument = ({ compressedData, compressionMethod }) => {
  if (compressionMethod === 0) return compressedData
  if (compressionMethod === 8) {
    try {
      return zlib.inflateRawSync(compressedData, { maxOutputLength: DOCUMENT_ACQUISITION_LIMITS.maxOfficeXmlBytes })
    } catch {
      return Buffer.alloc(0)
    }
  }
  return Buffer.alloc(0)
}

const readDocxDocumentFromCentralDirectory = (buffer) => {
  let foundEntry = false
  let offset = 0

  while (offset + 46 < buffer.length) {
    const signature = buffer.readUInt32LE(offset)
    if (signature !== 0x02014b50) {
      offset += 1
      continue
    }

    const compressionMethod = buffer.readUInt16LE(offset + 10)
    const compressedSize = buffer.readUInt32LE(offset + 20)
    const fileNameLength = buffer.readUInt16LE(offset + 28)
    const extraLength = buffer.readUInt16LE(offset + 30)
    const commentLength = buffer.readUInt16LE(offset + 32)
    const localHeaderOffset = buffer.readUInt32LE(offset + 42)
    const fileNameStart = offset + 46
    const fileNameEnd = fileNameStart + fileNameLength
    const nextOffset = fileNameEnd + extraLength + commentLength

    if (
      fileNameEnd > buffer.length
      || nextOffset > buffer.length
      || compressedSize === 0
      || localHeaderOffset + 30 > buffer.length
      || buffer.readUInt32LE(localHeaderOffset) !== 0x04034b50
    ) {
      offset = Math.max(offset + 4, nextOffset)
      continue
    }

    const localFileNameLength = buffer.readUInt16LE(localHeaderOffset + 26)
    const localExtraLength = buffer.readUInt16LE(localHeaderOffset + 28)
    const dataStart = localHeaderOffset + 30 + localFileNameLength + localExtraLength
    const dataEnd = dataStart + compressedSize
    if (dataEnd > buffer.length) {
      offset = Math.max(offset + 4, nextOffset)
      continue
    }

    foundEntry = true
    const fileName = buffer.slice(fileNameStart, fileNameEnd).toString('utf8')
    if (fileName === 'word/document.xml') {
      return inflateDocxDocument({ compressedData: buffer.subarray(dataStart, dataEnd), compressionMethod })
    }
    offset = nextOffset
  }

  return foundEntry ? null : undefined
}

const readDocxDocument = (buffer) => {
  const document = readDocxDocumentFromCentralDirectory(buffer)
  if (document !== undefined) return document

  let offset = 0

  while (offset + 30 < buffer.length) {
    const signature = buffer.readUInt32LE(offset)
    if (signature !== 0x04034b50) {
      offset += 1
      continue
    }

    const compressionMethod = buffer.readUInt16LE(offset + 8)
    const compressedSize = buffer.readUInt32LE(offset + 18)
    const fileNameLength = buffer.readUInt16LE(offset + 26)
    const extraLength = buffer.readUInt16LE(offset + 28)
    const fileNameStart = offset + 30
    const fileNameEnd = fileNameStart + fileNameLength
    const dataStart = fileNameEnd + extraLength
    const dataEnd = dataStart + compressedSize
    if (fileNameEnd > buffer.length || dataEnd > buffer.length || compressedSize === 0) {
      offset += 4
      continue
    }

    const fileName = buffer.slice(fileNameStart, fileNameEnd).toString('utf8')
    if (fileName === 'word/document.xml') {
      return inflateDocxDocument({ compressedData: buffer.subarray(dataStart, dataEnd), compressionMethod })
    }
    offset = dataEnd
  }

  return null
}

const normalizeZipEntryName = (fileName = '') =>
  String(fileName || '').replace(/\\/g, '/').replace(/^\/+/, '')

const isAllowedPptxXmlEntry = (fileName = '') => {
  const normalized = normalizeZipEntryName(fileName)
  return normalized === '[Content_Types].xml'
    || normalized === 'ppt/presentation.xml'
    || /^ppt\/slides\/slide\d+\.xml$/i.test(normalized)
    || /^ppt\/slides\/_rels\/slide\d+\.xml\.rels$/i.test(normalized)
    || /^ppt\/notesSlides\/notesSlide\d+\.xml$/i.test(normalized)
}

const readBoundedZipEntryDescriptorsFromCentralDirectory = (buffer, {
  allowEntry = () => true,
  assertActive = () => {},
  maxEntries = 1000,
  maxCompressedEntryBytes = 2_000_000,
  maxUncompressedEntryBytes = 2_000_000,
} = {}) => {
  const descriptors = []
  let totalEntries = 0
  let offset = 0
  let nextDeadlineCheck = 0

  while (offset + 46 < buffer.length) {
    if (offset >= nextDeadlineCheck) {
      assertActive()
      nextDeadlineCheck = offset + 65_536
    }
    const signature = buffer.readUInt32LE(offset)
    if (signature !== 0x02014b50) {
      offset += 1
      continue
    }

    totalEntries += 1
    if (totalEntries > maxEntries) {
      throw new Error(PPTX_ZIP_LIMIT_ERROR)
    }

    const compressionMethod = buffer.readUInt16LE(offset + 10)
    const compressedSize = buffer.readUInt32LE(offset + 20)
    const uncompressedSize = buffer.readUInt32LE(offset + 24)
    const fileNameLength = buffer.readUInt16LE(offset + 28)
    const extraLength = buffer.readUInt16LE(offset + 30)
    const commentLength = buffer.readUInt16LE(offset + 32)
    const localHeaderOffset = buffer.readUInt32LE(offset + 42)
    const fileNameStart = offset + 46
    const fileNameEnd = fileNameStart + fileNameLength
    const nextOffset = fileNameEnd + extraLength + commentLength

    if (fileNameEnd > buffer.length || nextOffset > buffer.length) {
      throw new Error(PPTX_MALFORMED_ERROR)
    }

    const fileName = normalizeZipEntryName(buffer.slice(fileNameStart, fileNameEnd).toString('utf8'))
    if (!allowEntry(fileName)) {
      offset = nextOffset
      continue
    }

    if (
      compressedSize === 0
      || compressedSize > maxCompressedEntryBytes
      || uncompressedSize > maxUncompressedEntryBytes
      || ![0, 8].includes(compressionMethod)
      || localHeaderOffset + 30 > buffer.length
      || buffer.readUInt32LE(localHeaderOffset) !== 0x04034b50
    ) {
      throw new Error(PPTX_ZIP_LIMIT_ERROR)
    }

    const localFileNameLength = buffer.readUInt16LE(localHeaderOffset + 26)
    const localExtraLength = buffer.readUInt16LE(localHeaderOffset + 28)
    const dataStart = localHeaderOffset + 30 + localFileNameLength + localExtraLength
    const dataEnd = dataStart + compressedSize
    if (dataEnd > buffer.length) {
      throw new Error(PPTX_MALFORMED_ERROR)
    }

    descriptors.push({
      fileName,
      compressedData: buffer.slice(dataStart, dataEnd),
      compressionMethod,
      uncompressedSize,
    })
    offset = nextOffset
  }

  return descriptors
}

const inflateZipEntryDataAsync = async ({ compressedData, compressionMethod, uncompressedSize }) => {
  if (compressionMethod === 0) return compressedData
  if (compressionMethod !== 8) throw new Error(PPTX_ZIP_LIMIT_ERROR)

  const data = await inflateRaw(compressedData, {
    maxOutputLength: Math.min(
      Number(uncompressedSize) || DOCUMENT_ACQUISITION_LIMITS.maxPptxUncompressedEntryBytes,
      DOCUMENT_ACQUISITION_LIMITS.maxPptxUncompressedEntryBytes,
    ),
  })
  if (data.length > DOCUMENT_ACQUISITION_LIMITS.maxPptxUncompressedEntryBytes) {
    throw new Error(PPTX_ZIP_LIMIT_ERROR)
  }
  return data
}

const readBoundedOfficeXmlEntries = async (buffer, allowEntry = isAllowedPptxXmlEntry, assertActive = () => {}) => {
  const descriptors = readBoundedZipEntryDescriptorsFromCentralDirectory(buffer, {
    allowEntry, assertActive,
    maxEntries: DOCUMENT_ACQUISITION_LIMITS.maxPptxZipEntries,
    maxCompressedEntryBytes: DOCUMENT_ACQUISITION_LIMITS.maxPptxCompressedEntryBytes,
    maxUncompressedEntryBytes: DOCUMENT_ACQUISITION_LIMITS.maxPptxUncompressedEntryBytes,
  })

  if (descriptors.length === 0) {
    throw new Error(PPTX_MALFORMED_ERROR)
  }
  if (descriptors.length > DOCUMENT_ACQUISITION_LIMITS.maxPptxXmlEntries) {
    throw new Error(PPTX_ZIP_LIMIT_ERROR)
  }

  const entries = []
  let totalUncompressedBytes = 0
  for (const descriptor of descriptors) {
    assertActive()
    const data = await inflateZipEntryDataAsync(descriptor)
    assertActive()
    totalUncompressedBytes += data.length
    if (totalUncompressedBytes > DOCUMENT_ACQUISITION_LIMITS.maxOfficeXmlBytes) {
      throw new Error(PPTX_ZIP_LIMIT_ERROR)
    }
    entries.push({ fileName: descriptor.fileName, data })
  }

  return entries
}

const stripXmlToText = (xml) => decodeHtmlEntities(String(xml || '')
  .replace(/<w:tab\s*\/>/gi, ' ')
  .replace(/<\/w:p>/gi, '\n')
  .replace(/<[^>]+>/g, ' '))

const getXmlAttribute = (value, attributeName) => {
  const match = String(value || '').match(new RegExp(`\\b${attributeName}\\s*=\\s*(["'])(.*?)\\1`, 'i'))
  return match ? decodeHtmlEntities(match[2]) : ''
}

const getPresentationXmlTextLines = (xml) => {
  const xmlText = String(xml || '')
    .replace(/<a:br\s*\/>/gi, '\n')
    .replace(/<\/a:p>/gi, '</a:p>\n')
  const paragraphMatches = xmlText.match(/<a:p\b[\s\S]*?<\/a:p>/gi) || [xmlText]

  return paragraphMatches
    .map((paragraph) => {
      const textRuns = [...paragraph.matchAll(/<a:t\b[^>]*>([\s\S]*?)<\/a:t>/gi)]
        .map((match) => decodeHtmlEntities(match[1]).replace(/\s+/g, ' ').trim())
        .filter(Boolean)
      return sanitizeFact(textRuns.join(' '))
    })
    .filter(Boolean)
}

const getPresentationRelationshipTargets = ({ baseFileName, relationshipXml, targetType }) => {
  const baseDirectory = path.posix.dirname(baseFileName)
  return [...String(relationshipXml || '').matchAll(/<Relationship\b([^>]*?)\/?>/gi)]
    .filter((match) => getXmlAttribute(match[1], 'Type').toLowerCase().endsWith(`/${targetType.toLowerCase()}`))
    .map((match) => getXmlAttribute(match[1], 'Target'))
    .filter(Boolean)
    .map((target) => path.posix.normalize(path.posix.join(baseDirectory, target)).replace(/^\/+/, ''))
}

const countPresentationRelationshipTargets = ({ relationshipXml, targetType }) =>
  getPresentationRelationshipTargets({
    baseFileName: 'ppt/slides/slide.xml',
    relationshipXml,
    targetType,
  }).length

const extractDocxText = (buffer) => {
  const document = readDocxDocument(buffer)
  if (!document?.length) return ''
  return normalizeDocumentExtractionText(stripXmlToText(document.toString('utf8')))
}

const getPptxSlideNumber = (fileName = '') => {
  const match = String(fileName || '').match(/\/slide(\d+)\.xml$/i)
  return match ? Number(match[1]) : 0
}

const extractPowerPointText = async (buffer) => {
  const deadline = performance.now() + DOCUMENT_ACQUISITION_LIMITS.pptxTimeoutMs
  const assertActive = () => {
    if (performance.now() >= deadline) throw new Error(PPTX_EXTRACTION_TIMEOUT_ERROR)
  }
  // Await each bounded inflate before reporting expiry, so another file cannot
  // start while a timed-out archive still owns decompression work.
  const entries = await readBoundedOfficeXmlEntries(buffer, isAllowedPptxXmlEntry, assertActive)
  const entryByName = new Map(entries.map((entry) => [entry.fileName, entry]))
  if (!entryByName.has('[Content_Types].xml') || !entryByName.has('ppt/presentation.xml')) {
    throw new Error(PPTX_MALFORMED_ERROR)
  }
  const slideEntries = entries
    .filter((entry) => /^ppt\/slides\/slide\d+\.xml$/i.test(entry.fileName))
    .sort((a, b) => getPptxSlideNumber(a.fileName) - getPptxSlideNumber(b.fileName))
  const slideCount = slideEntries.length
  const maxSlides = Math.min(slideCount, DOCUMENT_ACQUISITION_LIMITS.maxPptxSlides)
  const processedSlideEntries = slideEntries.slice(0, maxSlides)
  const extractedParts = []
  let slidesWithImages = 0
  let slidesWithCharts = 0
  let slidesPotentiallyMissingText = 0
  let speakerNotesIncluded = false

  if (slideCount === 0) {
    throw new Error(PPTX_MALFORMED_ERROR)
  }

  for (const slideEntry of processedSlideEntries) {
    assertActive()
    const slideNumber = getPptxSlideNumber(slideEntry.fileName)
    const slideXml = slideEntry.data.toString('utf8')
    const slideTextLines = getPresentationXmlTextLines(slideXml)
    const relationshipFileName = slideEntry.fileName.replace('ppt/slides/', 'ppt/slides/_rels/') + '.rels'
    const relationshipXml = entryByName.get(relationshipFileName)?.data?.toString('utf8') || ''
    const imageCount = countPresentationRelationshipTargets({ relationshipXml, targetType: 'image' })
    const chartCount = countPresentationRelationshipTargets({ relationshipXml, targetType: 'chart' })
    const notesTargets = getPresentationRelationshipTargets({
      baseFileName: slideEntry.fileName,
      relationshipXml,
      targetType: 'notesSlide',
    })
    const notesTextLines = notesTargets
      .flatMap((target) => getPresentationXmlTextLines(entryByName.get(target)?.data?.toString('utf8') || ''))
      .filter(Boolean)

    if (imageCount > 0) slidesWithImages += 1
    if (chartCount > 0) slidesWithCharts += 1
    if (notesTextLines.length > 0) speakerNotesIncluded = true
    if (slideTextLines.length === 0 && notesTextLines.length === 0 && (imageCount > 0 || chartCount > 0)) {
      slidesPotentiallyMissingText += 1
    }

    extractedParts.push(...slideTextLines.map((line) => `Slide ${slideNumber}: ${line}`))
    extractedParts.push(...notesTextLines.map((line) => `Slide ${slideNumber} speaker notes: ${line}`))
  }

  const text = getReadableDocumentExtractionText(extractedParts.join('\n'))
  assertActive()
  if (!text) {
    throw new Error(PPTX_NO_READABLE_TEXT_ERROR)
  }

  return {
    adapter: 'document-pptx-openxml-text-extraction-v1',
    extractionMethod: 'PPTX_OPENXML_TEXT',
    ingestionMode: 'PRESENTATION_NATIVE_TEXT',
    slideCount,
    slideLimitReached: slideCount > maxSlides,
    slidesProcessed: maxSlides,
    slidesPotentiallyMissingText,
    slidesWithCharts,
    slidesWithImages,
    speakerNotesIncluded,
    text,
  }
}

const buildAdditionalExtractionMetadata = (extraction = {}) => ({
  ...(Number.isFinite(Number(extraction.ocrPageCount)) ? { ocrPageCount: Number(extraction.ocrPageCount) } : {}),
  ...(Number.isFinite(Number(extraction.ocrPagesProcessed)) ? { ocrPagesProcessed: Number(extraction.ocrPagesProcessed) } : {}),
  ...(extraction.ocrPageLimitReached ? { ocrPageLimitReached: true } : {}),
  ...(Number.isFinite(Number(extraction.slideCount)) ? { slideCount: Number(extraction.slideCount) } : {}),
  ...(Number.isFinite(Number(extraction.slidesProcessed)) ? { slidesProcessed: Number(extraction.slidesProcessed) } : {}),
  ...(extraction.slideLimitReached ? { slideLimitReached: true } : {}),
  ...(Number.isFinite(Number(extraction.slidesWithImages)) ? { slidesWithImages: Number(extraction.slidesWithImages) } : {}),
  ...(Number.isFinite(Number(extraction.slidesWithCharts)) ? { slidesWithCharts: Number(extraction.slidesWithCharts) } : {}),
  ...(Number.isFinite(Number(extraction.slidesPotentiallyMissingText))
    ? { slidesPotentiallyMissingText: Number(extraction.slidesPotentiallyMissingText) }
    : {}),
  ...(extraction.speakerNotesIncluded ? { speakerNotesIncluded: true } : {}),
})

const extractDocumentText = async ({ buffer, documentType }) => {
  if (documentType === 'TXT') {
    return {
      adapter: 'document-txt-text-extraction-v1',
      extractionMethod: 'TEXT_NATIVE',
      ingestionMode: 'TEXT_NATIVE',
      text: normalizeDocumentExtractionText(buffer.toString('utf8')),
    }
  }
  if (documentType === 'PDF') return extractPdfText(buffer)
  if (documentType === 'PPTX') return extractPowerPointText(buffer)
  if (documentType === 'DOCX') {
    return {
      adapter: 'document-docx-text-extraction-v1',
      extractionMethod: 'DOCX_XML_TEXT',
      ingestionMode: 'TEXT_NATIVE',
      text: extractDocxText(buffer),
    }
  }
  return {
    adapter: '',
    extractionMethod: 'UNSUPPORTED',
    ingestionMode: 'UNSUPPORTED',
    text: '',
  }
}

// Read only citation metadata from already verified retained bytes. This never
// fetches a target, reruns OCR, modifies capture text or creates evidence.
export const readCustomerReportCitations = async ({ buffer, fileName }) => {
  const originalByteHash = `sha256:${hashBuffer(buffer)}`
  const entries = [], seen = new Set(), resource = { cancelled: false, document: null, loading: null }
  let method = 'UNAVAILABLE', locationsInspected = 0, limitReached = false
  const cancel = () => {
    resource.cancelled = true
    const loading = resource.loading; resource.loading = null
    initiatePdfCleanup(loading, 'destroy'); initiatePdfCleanup(resource.document, 'destroy')
  }
  const active = () => { if (resource.cancelled) throw new Error('Citation read expired.') }
  const add = (url, location, origin) => {
    active()
    if (typeof url !== 'string' || url.length > 500 || seen.has(url)) return
    try { const target = new URL(url); if (!['http:', 'https:'].includes(target.protocol) || target.username || target.password) return } catch { return }
    if (entries.length >= 20) { limitReached = true; return }
    seen.add(url); entries.push({ url, location, origin })
  }
  const textLinks = (text, location) => {
    if (text.length > 80000) limitReached = true
    let count = 0
    // Preserve literal tokens. Do not guess punctuation or resolve relative links.
    for (const match of text.slice(0, 80000).matchAll(/https?:\/\/[^\s<>"']+/gi)) {
      if (++count > 1000) { limitReached = true; break }
      add(match[0], location, 'TEXT_URL')
    }
  }
  const xmlLinks = (xml, relationships, location) => {
    const ids = new Set(); let count = 0
    for (const match of xml.matchAll(/<(?:w:hyperlink|a:hlinkClick|a:hlinkMouseOver)\b([^>]*)>/gi)) {
      if (++count > 1000) { limitReached = true; break }
      const id = getXmlAttribute(match[1], 'r:id'); if (id) ids.add(id)
    }
    count = 0
    for (const match of relationships.matchAll(/<Relationship\b([^>]*)\/?>/gi)) {
      if (++count > 1000) { limitReached = true; break }
      if (!ids.has(getXmlAttribute(match[1], 'Id')) || getXmlAttribute(match[1], 'TargetMode').toLowerCase() !== 'external'
        || !getXmlAttribute(match[1], 'Type').toLowerCase().endsWith('/hyperlink')) continue
      add(getXmlAttribute(match[1], 'Target'), location, 'HYPERLINK')
    }
  }
  const inspect = async () => {
    const type = getDocumentType({ fileName })
    if (type === 'TXT') {
      method = 'TXT_TEXT'; locationsInspected = 1
      textLinks(new TextDecoder('utf-8', { fatal: true }).decode(buffer), 'Report text')
    } else if (type === 'DOCX' || type === 'PPTX') {
      method = type === 'DOCX' ? 'DOCX_MAIN_DOCUMENT' : 'PPTX_SLIDES_AND_NOTES'
      const allowed = name => type === 'DOCX' ? ['word/document.xml', 'word/_rels/document.xml.rels'].includes(name)
        : /^ppt\/(?:slides|notesSlides)\/(?:_rels\/)?(?:slide|notesSlide)\d+\.xml(?:\.rels)?$/.test(name)
      const parts = await readBoundedOfficeXmlEntries(buffer, allowed, active); active()
      const byName = new Map(parts.map(part => [part.fileName, part.data.toString('utf8')]))
      let documents = parts.filter(part => part.fileName === 'word/document.xml')
      if (type === 'PPTX') {
        const slides = parts.filter(part => /^ppt\/slides\/slide\d+\.xml$/.test(part.fileName))
          .sort((a, b) => getPptxSlideNumber(a.fileName) - getPptxSlideNumber(b.fileName))
        if (slides.length > 60) limitReached = true
        const selected = slides.slice(0, 60), noteTargets = new Set()
        for (const slide of selected) {
          const rels = byName.get(slide.fileName.replace(/\/([^/]+)$/, '/_rels/$1.rels')) || ''
          for (const name of getPresentationRelationshipTargets({ baseFileName: slide.fileName, relationshipXml: rels, targetType: 'notesSlide' })) noteTargets.add(name)
        }
        const notes = parts.filter(part => noteTargets.has(part.fileName))
        if (notes.length > 60) limitReached = true
        documents = [...selected, ...notes.slice(0, 60)]
      }
      if (!documents.length) throw new Error('Report XML unavailable.')
      if (documents.length > 120) limitReached = true
      for (const part of documents.slice(0, 120)) {
        active(); locationsInspected++
        const xml = byName.get(part.fileName), location = type === 'DOCX' ? 'Main document' : part.fileName
        textLinks(stripXmlToText(xml), location)
        const relationshipName = part.fileName.replace(/\/([^/]+)$/, '/_rels/$1.rels')
        xmlLinks(xml, byName.get(relationshipName) || '', location)
      }
    } else if (type === 'PDF') {
      method = 'PDF_TEXT_AND_LINKS'
      resource.loading = createPdfLoadingTask(buffer)
      const document = await resource.loading.promise; resource.loading = null; resource.document = document
      try {
        active()
        if (document.numPages > 10) limitReached = true
        for (let number = 1; number <= Math.min(document.numPages, 10); number++) {
          active(); const page = await document.getPage(number); active()
          const text = await page.getTextContent(); active()
          textLinks((text.items || []).map(item => item.str || '').join(' '), `Page ${number}`)
          const annotations = await page.getAnnotations({ intent: 'display' }); active()
          if (annotations.length > 1000) limitReached = true
          for (const annotation of annotations.slice(0, 1000)) if (annotation.subtype === 'Link') add(annotation.url, `Page ${number}`, 'HYPERLINK')
          locationsInspected++
        }
      } finally { initiatePdfCleanup(document, 'destroy'); resource.document = null }
    } else throw new Error('Unsupported report.')
  }
  try {
    await withTimeout({ promise: inspect(), timeoutMs: 5000, timeoutMessage: 'Citation inspection timed out.',
      onTimeout: cancel })
    return customerReportCitationsSchema.parse({ contractVersion: 'customer-report-citations.v1', originalByteHash,
      status: 'PARTIAL', method, locationsInspected, limitReached, entries,
      limitations: ['Links are report metadata, not retrieved sources or independently verified support.',
        'Only supported text and referenced links are inspected; headers, footnotes, images, handwriting and other locations may be missing.',
        'Literal URL-like text can include punctuation. Relative, unsupported or credentialed links are not resolved or displayed.',
        'Repeated identical targets are shown once at their first found location. Inspect the original for the complete report.'] })
  } catch {
    return customerReportCitationsSchema.parse({ contractVersion: 'customer-report-citations.v1', originalByteHash,
      status: 'UNAVAILABLE', method: 'UNAVAILABLE', locationsInspected: 0, limitReached: false, entries: [],
      limitations: ['Citation extraction was unavailable. Inspect the retained original; no absence of citations is established.'] })
  } finally { cancel() }
}

const buildDocumentEvidenceObjects = ({
  acquisitionProfile,
  assetType,
  capturedAt,
  extraction,
  fileName,
  segments,
  sourceId,
  sourceCapture,
  captureText,
} = {}) => segments
  .map((segment) => ({
    ...segment,
    text: getDocumentEvidenceSegmentQuality(segment?.text).text,
  }))
  .filter((segment) => isUsefulDocumentEvidenceSegment(segment?.text))
  .slice(0, DOCUMENT_ACQUISITION_LIMITS.maxEvidenceObjectsPerDocument)
  .map((segment) => {
    const classification = classifyDocumentSegment(segment)
    const extractedFact = sanitizeFact(`Document ${formatDocumentAssetLabel(assetType)}: ${segment.text}`)
    const extractionMethod = String(extraction?.extractionMethod || 'TEXT_NATIVE').trim()
    const isOcrExtraction = extractionMethod === 'PDF_OCR'
    const evidenceHash = hashValue({
      sourceId,
      extractedFact,
      acquisitionProfile,
    })

    const evidenceSupport = sourceCapture ? buildEvidenceSupport({ sourceCapture, captureText,
      exactSegment: segment.exactSegment }) : undefined
    return {
      evidenceObjectId: `evidence_document_${evidenceHash}`,
      sourceId,
      category: classification.category,
      coverageArea: classification.coverageArea,
      extractedFact,
      confidence: {
        level: 'SOURCE_BACKED',
        score: Number.isFinite(Number(extraction?.confidenceScore))
          ? Math.max(50, Math.min(74, Number(extraction.confidenceScore)))
          : isOcrExtraction ? 68 : 74,
        basis: [
          'UPLOADED_DOCUMENT',
          isOcrExtraction ? 'PDF_OCR_TEXT_EXTRACTION' : 'DETERMINISTIC_TEXT_EXTRACTION',
        ],
      },
      createdAt: capturedAt,
      reviewStatus: DISCOVERY_EVIDENCE_REVIEW_STATUSES.PENDING,
      acquisitionMethod: 'DOCUMENT_INGESTION',
      extractionTimestamp: capturedAt,
      acceptedBy: '',
      acceptanceTimestamp: '',
      rejectedBy: '',
      rejectionTimestamp: '',
      auditRef: '',
      lineageRef: `lineage:${sourceId}:${evidenceHash}`,
      acquisitionProfile,
      sourceFileName: fileName,
      documentAssetType: assetType,
      extractionMethod,
      ingestionMode: extraction?.ingestionMode || 'TEXT_NATIVE',
      ...(evidenceSupport ? { evidenceSupport } : {}),
    }
  })

const buildWebsiteEvidenceObjects = ({
  acquisitionProfile,
  acquiredAt,
  finalUrl,
  sourceId,
  segments,
  sourceCapture,
  captureText,
} = {}) => {
  const profileLimits = getWebsiteAcquisitionProfileLimits(acquisitionProfile)
  return segments
    .slice(0, profileLimits.maxEvidenceObjects)
    .map((segment) => {
      const classification = classifyWebsiteSegment(segment)
      const extractedFact = sanitizeFact(`Website ${segment.kind}: ${segment.text}`)
      const evidenceHash = hashValue({
        sourceId,
        extractedFact,
        acquisitionProfile,
      })
      const evidenceSupport = sourceCapture ? buildEvidenceSupport({ sourceCapture, captureText,
        exactSegment: segment.exactSegment ?? segment.supportText ?? segment.text }) : undefined
      if (segment.exactSegment !== undefined && !evidenceSupport) {
        throw new Error('Website contextual extraction requires a unique exact capture paragraph.')
      }

      return {
        evidenceObjectId: `evidence_website_${evidenceHash}`,
        ...(evidenceSupport ? { evidenceSupport } : {}),
        sourceId,
        category: classification.category,
        coverageArea: classification.coverageArea,
        extractedFact,
        confidence: {
          level: 'SOURCE_BACKED',
          score: 72,
          basis: ['WEBSITE_PAGE_ACQUIRED', 'DETERMINISTIC_TEXT_EXTRACTION'],
        },
        createdAt: acquiredAt,
        reviewStatus: DISCOVERY_EVIDENCE_REVIEW_STATUSES.PENDING,
        acquisitionMethod: 'WEBSITE_ACQUISITION',
        extractionTimestamp: acquiredAt,
        acceptedBy: '',
        acceptanceTimestamp: '',
        rejectedBy: '',
        rejectionTimestamp: '',
        auditRef: '',
        lineageRef: `lineage:${sourceId}:${evidenceHash}`,
        acquisitionProfile,
        sourceUrl: finalUrl,
      }
    })
}

// Separate producer; only the private parser/classifier is shared with live website acquisition.
export const buildControlledReplayEvidenceFromDecodedHtml = ({ html, descriptor, acquisitionProfile,
  runId, attemptId, capturedAt } = {}) => {
  const controlledReplayProvenance = validateStoredControlledReplayProvenance(descriptor)
  if (typeof html !== 'string' || !html.isWellFormed()
    || sourceEvidenceHash(html) !== `sha256:${descriptor.binding.fixture.htmlSha256}`)
    throw new Error('Controlled HTML does not match its immutable fixture.')
  const segments = extractHtmlSegments(html, { acquisitionProfile, recordSourceCapture: true })
  const sourceId = `controlled_${hashValue({ bindingDigest: descriptor.provenance.bindingDigest,
    runId, attemptId })}`
  const captureText = stripHtmlToText(html)
  const sourceCapture = buildSourceCapture({ sourceId, originalContentHash: sourceEvidenceHash(html), captureText,
    adapter: 'controlled-html-replay-v1', extractionMethod: 'DECODED_HTML_STRIPPED_TEXT',
    operation: 'CONTROLLED_HTML_REPLAY_CAPTURE', runId, attemptId, inputIndex: 0, capturedAt })
  const evidenceObjects = segments.slice(0, getWebsiteAcquisitionProfileLimits(acquisitionProfile).maxEvidenceObjects).map(segment => {
    const classification = classifyWebsiteSegment(segment)
    const extractedFact = sanitizeFact(`Controlled synthetic ${segment.kind}: ${segment.text}`)
    const evidenceHash = hashValue({ sourceId, extractedFact, acquisitionProfile })
    const evidenceSupport = buildEvidenceSupport({ captureText, sourceCapture, exactSegment: segment.exactSegment ?? segment.text })
    if (segment.exactSegment !== undefined && !evidenceSupport) throw new Error('Controlled context has no unique capture span.')
    return { evidenceObjectId: `evidence_controlled_${evidenceHash}`, sourceId, ...classification,
      extractedFact, ...(evidenceSupport ? { evidenceSupport } : {}), controlledReplayProvenance,
      confidence: { level: 'SOURCE_BACKED', score: 72, basis: ['CONTROLLED_SYNTHETIC_FIXTURE', 'DETERMINISTIC_TEXT_EXTRACTION'] },
      createdAt: capturedAt, extractionTimestamp: capturedAt, reviewStatus: DISCOVERY_EVIDENCE_REVIEW_STATUSES.PENDING,
      acquisitionMethod: 'CONTROLLED_HTML_REPLAY', acceptedBy: '', acceptanceTimestamp: '', rejectedBy: '',
      rejectionTimestamp: '', auditRef: '', lineageRef: `lineage:${sourceId}:${evidenceHash}`,
      acquisitionProfile, sourceUrl: descriptor.binding.fixture.sourceUrl }
  })
  if (!evidenceObjects.length) throw new Error('Controlled fixture produced no reviewable evidence.')
  const source = { sourceId, type: 'CONTROLLED_HTML_REPLAY', sourceType: 'WEBSITE', label: 'Controlled synthetic HTML fixture',
    status: 'AVAILABLE', acquisitionStatus: 'CAPTURED', url: descriptor.binding.fixture.sourceUrl,
    contentHash: sourceCapture.originalContentHash, valueHash: sourceCapture.originalContentHash,
    sourceCapture, controlledReplayProvenance, capturedAt, acquisitionProfile,
    evidenceProduced: evidenceObjects.length, lineageRef: `lineage:${sourceId}`, adapter: 'controlled-html-replay-v1' }
  const sourceRegistryEntry = { ...source, dateAdded: capturedAt, lastAcquisitionAt: capturedAt }
  assertSourceEvidenceMetadataPairs({ sources: [source], evidenceObjects })
  assertControlledReplayProvenancePairs({ sources: [source], evidenceObjects })
  return { source, sourceRegistryEntry, evidenceObjects }
}

export const buildWebsiteDiscoveryEvidenceFromDecodedHtml = ({
  html, normalizedUrl, finalUrl, acquisitionProfile, acquiredAt,
  recordSourceCapture = false, contentTruncated, charactersRead, characterLimit, researchSource, nativeNewsCapture = false, nativeGithubCapture, nativeIndustryCapture, webResearchSourceId,
} = {}) => {
  if (typeof recordSourceCapture !== 'boolean') throw new Error('Website source capture mode must be a boolean.')
  if (typeof html !== 'string') throw new Error('Website decoded HTML must be a string.')
  const captureText = recordSourceCapture ? ordinaryWebsiteCaptureText(html) : undefined
  const segments = extractHtmlSegments(html, { acquisitionProfile, recordSourceCapture, captureText })
  if (segments.length === 0) {
    throw new Error('Website acquisition did not find extractable customer website text.')
  }

  const sourceId = webResearchSourceId || `website_${hashValue({ normalizedUrl })}`
  if (recordSourceCapture && (contentTruncated || !html.isWellFormed())) {
    throw new Error('Website source capture requires complete valid decoded response text.')
  }
  const sourceCapture = recordSourceCapture ? buildSourceCapture({ sourceId,
    originalContentHash: sourceEvidenceHash(html), captureText, adapter: 'website-html-fetch-v1',
    extractionMethod: 'DECODED_HTML_STRIPPED_TEXT', operation: 'WEBSITE_DECODED_TEXT_CAPTURE',
    capturedAt: acquiredAt, inputIndex: 0 }) : undefined
  const evidenceObjects = buildWebsiteEvidenceObjects({
    acquisitionProfile,
    acquiredAt,
    finalUrl,
    sourceId,
    segments,
    sourceCapture,
    captureText,
  })

  if (evidenceObjects.length === 0) {
    throw new Error('Website acquisition did not produce reviewable evidence.')
  }

  const source = {
    sourceId,
    type: 'WEBSITE_ACQUISITION',
    sourceType: 'WEBSITE',
    label: 'Website Source',
    url: normalizedUrl,
    finalUrl,
    valueHash: `sha256:${crypto.createHash('sha256').update(JSON.stringify({ html })).digest('hex')}`,
    status: 'ACQUIRED',
    capturedAt: acquiredAt,
    acquisitionProfile,
    evidenceProduced: evidenceObjects.length,
    lineageRef: `lineage:${sourceId}`,
    adapter: 'website-html-fetch-v1',
    ...(sourceCapture ? { sourceCapture, contentHash: sourceCapture.originalContentHash } : {}),
    pageCount: 1,
    contentTruncated,
    contentCharactersRead: charactersRead,
    contentCharacterLimit: characterLimit,
  }

  const sourceRegistryEntry = {
    sourceId,
    sourceType: 'WEBSITE',
    label: 'Website Source',
    status: 'AVAILABLE',
    dateAdded: acquiredAt,
    acquisitionStatus: 'ACQUIRED',
    evidenceProduced: evidenceObjects.length,
    lastAcquisitionAt: acquiredAt,
    lineageRef: `lineage:${sourceId}`,
    acquisitionProfile,
    url: normalizedUrl,
    finalUrl,
    contentTruncated,
    ...(sourceCapture ? { sourceCapture: validateSourceCapture(sourceCapture), contentHash: sourceCapture.originalContentHash } : {}),
    contentCharactersRead: charactersRead,
    contentCharacterLimit: characterLimit,
  }

  if ([nativeNewsCapture, nativeGithubCapture !== undefined, nativeIndustryCapture !== undefined, researchSource !== undefined].filter(Boolean).length > 1)
    throw new Error('Public-source capture modes cannot be combined.')
  if (researchSource !== undefined || nativeNewsCapture || nativeGithubCapture !== undefined || nativeIndustryCapture !== undefined) {
    if (evidenceObjects.some(row => !row.evidenceSupport)) {
      throw new Error('Public-source provenance requires exact support for every candidate.')
    }
    const provenance = nativeIndustryCapture !== undefined ? buildNativeIndustrySource(source, html, captureText, nativeIndustryCapture)
      : nativeGithubCapture !== undefined ? buildNativeGithubSource(source, nativeGithubCapture)
      : nativeNewsCapture ? buildNativeNewsSource(source, html) : buildPublicResearchSource(source, researchSource)
    if (nativeGithubCapture !== undefined) {
      source.label = sourceRegistryEntry.label = `GitHub README · ${provenance.owner}/${provenance.repository}`
    }
    if (nativeIndustryCapture !== undefined) source.label = sourceRegistryEntry.label = `Industry report · ${provenance.title}`
    source.publicResearchProvenance = provenance
    sourceRegistryEntry.publicResearchProvenance = structuredClone(provenance)
  }
  return { source, sourceRegistryEntry, evidenceObjects }
}

const fixtureWebsiteRequests = new WeakMap()
// Internal provider-free entry. A raw caller option cannot select this transport.
export const acquireWebsiteFixtureEvidence = ({ html, ...options }) => {
  if (typeof html !== 'string' || options.researchSource?.mode !== 'PROVIDER_FREE_FIXTURE'
    || options.recordSourceCapture !== true || options.retainOriginalBytes !== true)
    throw new Error('Provider-free website fixture is invalid.')
  fixtureWebsiteRequests.set(options, html)
  return acquireWebsiteDiscoveryEvidence(options)
}
const acquireWebsiteDiscoveryEvidenceWithinDeadline = async ({
  exactWebsiteUrl,
  acquisitionProfile,
  acquiredAt,
  websiteUrl,
  recordSourceCapture = false,
  retainOriginalBytes = false,
  acquisitionIdentity,
  webResearchSourceId,
  researchTransport,
  researchSource,
  nativeNewsCapture = false,
  nativeGithubCapture,
  nativeIndustryCapture,
  observeResearchTransport,
  signal,
  fixtureHtml,
} = {}) => {
  if (typeof recordSourceCapture !== 'boolean') throw new Error('Website source capture mode must be a boolean.')
  const normalizedUrl = normalizeDiscoveryWebsiteUrl(websiteUrl)
  if (exactWebsiteUrl !== undefined && (websiteUrl !== exactWebsiteUrl || normalizedUrl !== exactWebsiteUrl
    || !recordSourceCapture || !retainOriginalBytes || !acquisitionIdentity || fixtureHtml !== undefined)) {
    throw new Error('Single-use website capture requires the exact approved request.')
  }

  if (typeof globalThis.fetch !== 'function') {
    throw new Error('Website acquisition is not available in this runtime.')
  }

  let response
  try {
    response = fixtureHtml !== undefined ? new Response(fixtureHtml, { headers: { 'content-type': 'text/html' } }) : await fetchWebsiteWithGovernedRedirects({
      normalizedUrl,
      signal,
      nativeGithubCapture,
      ...(researchTransport || researchSource || exactWebsiteUrl !== undefined ? { maxRedirects: 0 } : {}),
    })
  } catch (err) {
    throw new Error(err?.message || 'Website acquisition could not fetch the requested website.')
  }

  const finalUrl = response?.url || normalizedUrl
  if (exactWebsiteUrl !== undefined && (response.redirected || finalUrl !== exactWebsiteUrl || response.status !== 200)) {
    throw new Error('Single-use website capture did not return the approved page.')
  }
  assertWebsiteDomainBoundary({ requestedUrl: normalizedUrl, finalUrl })
  if (researchSource !== undefined && finalUrl !== normalizedUrl) {
    throw new Error('Public-source fixtures must not redirect.')
  }
  observeResearchTransport?.({ httpStatus: response.status, requestedUrl: normalizedUrl, finalUrl, responseText: '', bytesRead: 0 })

  if (!response?.ok && !researchTransport) {
    throw new Error(`Website acquisition failed with HTTP ${response?.status || 'error'}.`)
  }

  if (!researchTransport && recordSourceCapture && (Number(response.status) === 206
    || String(response.headers?.get?.('content-range') || '').trim())) {
    throw new Error('Website source capture requires a complete response; partial responses are not supported.')
  }

  const contentType = String(response.headers?.get?.('content-type') || '').toLowerCase()
  const unsupportedContentType = nativeIndustryCapture !== undefined
    ? !/^(text\/html|application\/xhtml\+xml)(?:;|$)/i.test(contentType)
    : nativeGithubCapture !== undefined
    ? !/^(text\/html|application\/vnd\.github(?:\.v3)?\.html\+json)(?:;|$)/i.test(contentType)
    : contentType && !/(text\/html|application\/xhtml\+xml|text\/plain)/i.test(contentType)
  if (unsupportedContentType && !researchTransport) {
    throw new Error('Website acquisition only supports HTML or plain text pages in this sprint.')
  }

  let read
  try { read = await readWebsiteResponseText(response, { signal, retainOriginalBytes, ...(researchTransport
    ? { maxResponseBytes: researchTransport.maxResponseBytes, onProgress: observeResearchTransport } : {}) }) }
  catch (error) {
    if (!researchTransport) throw error
    const observation = researchWebsiteObservations.get(error)
    const text = observation?.responseText ?? null
    throw Object.assign(new Error(observation?.limitExceeded ? 'Website response exceeded its research byte limit.'
      : 'Website research response could not be completely captured.'), { transportReceipt: {
      httpStatus: response.status, responseText: text, responseTextHash: text === null ? null : sourceEvidenceHash(text),
      bytesRead: observation?.bytesRead || 0, requestedUrl: normalizedUrl, finalUrl,
      transportOutcome: observation?.limitExceeded ? 'LIMIT_EXCEEDED' : 'FAILED', bodyComplete: false,
    } })
  }
  const {
    characterLimit,
    charactersRead,
    text: html,
    truncated: contentTruncated,
    bytesRead,
  } = read
  assertWebsiteAcquisitionActive(signal)
  if (retainOriginalBytes && (contentTruncated || !read.originalBytes?.length)) {
    throw new Error('Original retention requires a complete nonempty website response.')
  }
  const transportReceipt = researchTransport ? { httpStatus: response.status, transportOutcome: 'COMPLETE',
    responseText: html, responseTextHash: sourceEvidenceHash(html), bytesRead, requestedUrl: normalizedUrl, finalUrl, bodyComplete: true } : undefined
  try {
    if (researchTransport && (!response.ok || unsupportedContentType || Number(response.status) === 206 || response.headers?.get?.('content-range')))
      throw new Error('Website research response was unsuccessful or partial.')
    const material = buildWebsiteDiscoveryEvidenceFromDecodedHtml({
      html, normalizedUrl, finalUrl, acquisitionProfile, acquiredAt, recordSourceCapture,
      contentTruncated, charactersRead, characterLimit, researchSource, nativeNewsCapture, nativeGithubCapture, nativeIndustryCapture, webResearchSourceId,
    })
    if (acquisitionIdentity) {
      for (const source of [material.source, material.sourceRegistryEntry]) {
        source.sourceCapture = validateSourceCapture({ ...source.sourceCapture,
          captureReceipt: { ...source.sourceCapture.captureReceipt, ...acquisitionIdentity } })
      }
    }
    const result = { ...material, ...(transportReceipt ? { transportReceipt } : {}) }
    if (retainOriginalBytes) acquiredWebsiteOriginals.set(result, { bytes: read.originalBytes,
      materialHash: originalHash(result), binding: JSON.stringify(websiteOriginalBinding(material)) })
    return result
  } catch (error) {
    if (!researchTransport) throw error
    throw Object.assign(new Error('Website research extraction could not produce complete evidence.'), { transportReceipt })
  }
}

export const acquireWebsiteDiscoveryEvidence = async (options = {}) => {
  if (options.webResearchSourceId !== undefined && (options.recordSourceCapture !== true
    || options.retainOriginalBytes !== true || !options.acquisitionIdentity
    || options.webResearchSourceId !== `website_${options.acquisitionIdentity.runId}_${options.acquisitionIdentity.inputIndex}`)) {
    throw new Error('Web research source identity must belong to this capture Run and Attempt.')
  }
  if (options.nativeIndustryCapture !== undefined) {
    const identity = industryCaptureSchema.parse(options.nativeIndustryCapture)
    if (options.websiteUrl !== identity.reportUrl || !options.researchTransport
      || options.recordSourceCapture !== true || options.retainOriginalBytes !== true
      || options.nativeNewsCapture || options.nativeGithubCapture !== undefined || options.researchSource !== undefined)
      throw new Error('Industry capture requires its exact approved native report request.')
  }
  if (options.nativeGithubCapture !== undefined) {
    githubCaptureSchema.parse(options.nativeGithubCapture)
    if (options.websiteUrl !== githubCaptureRequestUrl(options.nativeGithubCapture) || !options.researchTransport
      || options.recordSourceCapture !== true || options.retainOriginalBytes !== true
      || options.nativeNewsCapture || options.nativeIndustryCapture !== undefined || options.researchSource !== undefined)
      throw new Error('GitHub capture requires its exact approved native request.')
  }

  if (options.researchSource !== undefined) {
    researchSourceInputSchema.parse(options.researchSource)
    if (options.recordSourceCapture !== true) throw new Error('Public-source provenance requires recorded capture.')
  }
  if (options.acquisitionIdentity !== undefined) {
    const identity = options.acquisitionIdentity
    const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[1-5][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i
    if (!identity || Object.keys(identity).some(key => !['runId', 'attemptId', 'inputIndex'].includes(key))
      || !uuid.test(identity.runId) || !uuid.test(identity.attemptId)
      || !Number.isSafeInteger(identity.inputIndex) || identity.inputIndex < 0 || options.recordSourceCapture !== true) {
      throw new Error('Website acquisition identity is invalid.')
    }
  }
  if (options.retainOriginalBytes !== undefined && (typeof options.retainOriginalBytes !== 'boolean'
    || options.retainOriginalBytes && options.recordSourceCapture !== true)) {
    throw new Error('Website original capture options are invalid.')
  }
  const research = options.researchTransport
  if (research !== undefined && (!research || typeof research !== 'object'
    || Object.keys(research).some(key => !['maxResponseBytes', 'timeoutMs'].includes(key))
    || !Number.isSafeInteger(research.maxResponseBytes) || research.maxResponseBytes < 1 || research.maxResponseBytes > 320000
    || !Number.isSafeInteger(research.timeoutMs) || research.timeoutMs < 1 || research.timeoutMs > WEBSITE_ACQUISITION_LIMITS.timeoutMs
    || options.recordSourceCapture !== true)) throw new Error('Website research limits are invalid.')
  const controller = new AbortController()
  let observation = null, expired = false
  try {
    return await withTimeout({
      promise: acquireWebsiteDiscoveryEvidenceWithinDeadline({ ...options, signal: controller.signal,
        fixtureHtml: fixtureWebsiteRequests.get(options),
        observeResearchTransport: research ? patch => { if (!expired) observation = { ...observation, ...patch } } : undefined }),
      timeoutMs: research?.timeoutMs || WEBSITE_ACQUISITION_LIMITS.timeoutMs,
      timeoutMessage: 'Website acquisition timed out.',
      onTimeout: () => { expired = true; controller.abort() },
    })
  } catch (error) {
    if (research && expired && observation) Object.assign(error, { transportReceipt: {
      ...observation, responseTextHash: sourceEvidenceHash(observation.responseText), transportOutcome: 'TIMEOUT', bodyComplete: false,
    } })
    throw error
  }
}

// A Data URL is the existing FileReader transport envelope, not original file bytes.
const decodeRetainedDocumentBytes = documentSource => {
  let contentBase64 = documentSource?.contentBase64
  if (typeof contentBase64 === 'string' && contentBase64.startsWith('data:')) {
    const envelope = /^data:([^,]*);base64,([A-Za-z0-9+/]*={0,2})$/.exec(contentBase64)
    requireOriginal(envelope && envelope[0] === contentBase64 && Array.from(envelope[1]).every(c => c.charCodeAt(0) > 32 && c.charCodeAt(0) < 127)
      && !envelope[1].split(';').some(value => value.toLowerCase() === 'base64'), 'INPUT_INVALID', 422)
    contentBase64 = envelope[2]
  }
  return decodeOriginalInput({ kind: 'UPLOADED_FILE', contentBase64 }).bytes
}

export const ingestUploadedDocumentDiscoveryEvidence = async ({
  acquisitionProfile,
  capturedAt,
  documentSources = [],
  batchOutcomes = false,
  retainOriginalBytes = false,
  acquisitionIdentity,
  customerSuppliedResearch,
} = {}) => {
  const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i
  if (typeof retainOriginalBytes !== 'boolean' || retainOriginalBytes && (!batchOutcomes
    || !acquisitionIdentity || Object.keys(acquisitionIdentity).sort().join() !== 'attemptId,runId'
    || !uuid.test(acquisitionIdentity.runId) || !uuid.test(acquisitionIdentity.attemptId))
    || !retainOriginalBytes && acquisitionIdentity !== undefined) throw new Error('Document original capture options are invalid.')
  const originalMaterials = []
  if (customerSuppliedResearch !== undefined && (!retainOriginalBytes || documentSources.length !== 1))
    throw new Error('Customer-supplied research requires one retained document.')
  if (batchOutcomes && (!Array.isArray(documentSources)
    || documentSources.length > documentUploadPolicy.maxFiles)) {
    throw new Error('Document acquisition requires at most five inputs.')
  }
  const candidateDocuments = Array.isArray(documentSources)
    ? documentSources.slice(0, documentUploadPolicy.maxFiles)
    : []

  if (candidateDocuments.length === 0) {
    const empty = { sources: [], sourceRegistry: [], evidenceObjects: [] }
    if (retainOriginalBytes) acquiredDocumentBatches.set(empty, { materialHash: originalHash(empty), materials: [] })
    return empty
  }

  const result = {
    sources: [],
    sourceRegistry: [],
    evidenceObjects: [],
    ...(batchOutcomes ? { itemOutcomes: [] } : {}),
  }

  const processDocument = async (documentSource, index) => {
    const fileName = normalizeDocumentFileName(documentSource?.fileName)
    const mimeType = String(documentSource?.mimeType || '').trim().toLowerCase().split(';')[0]
    const assetType = normalizeDocumentAssetType(documentSource?.assetType)
    const documentType = getDocumentType({ fileName, mimeType })
    if (retainOriginalBytes && (!['TXT', 'DOCX', 'PDF', 'PPTX'].includes(documentType) || Object.hasOwn(documentSource, 'textContent'))) {
      throw new Error('Original retention requires a supported exact file byte input.')
    }
    const stagedDigest = stagedDocumentDigest(documentSource)
    const buffer = stagedDigest ? await readStagedDocument(documentSource)
      : retainOriginalBytes ? decodeRetainedDocumentBytes(documentSource) : decodeDocumentBuffer(documentSource)
    const reportedSizeBytes = Number(documentSource?.sizeBytes || buffer.length)

    if (!fileName) {
      throw new Error('Uploaded document fileName is required.')
    }

    const unsupportedPowerPointMessage = getUnsupportedPowerPointMessage(fileName)
    if (unsupportedPowerPointMessage) {
      throw new Error(unsupportedPowerPointMessage)
    }

    if (!documentType) {
      throw new Error('Uploaded document must be PDF, PPTX, DOCX, or TXT.')
    }

    if (!buffer.length) {
      throw new Error(`Uploaded document ${fileName} has no readable content.`)
    }

    const maxFileBytes = documentSourceFileLimit(documentSource)
    if (reportedSizeBytes > maxFileBytes || buffer.length > maxFileBytes) {
      throw new Error(`Uploaded document ${fileName} exceeds the supported file size.`)
    }

    const extraction = await extractDocumentText({ buffer, documentType })
    if (batchOutcomes && !String(extraction.text || '').trim()) {
      throw new Error('Document extraction did not return readable text.')
    }
    const recordsSourceCapture = batchOutcomes && (retainOriginalBytes || ['TXT', 'DOCX'].includes(documentType))
    const segments = extractDocumentSegments(extraction.text, {
      documentType,
      prioritizeQuality: Boolean(customerSuppliedResearch) || extraction.extractionMethod === 'PDF_OCR',
      retainCaptureSegment: recordsSourceCapture,
      completeSentences: Boolean(customerSuppliedResearch),
    })

    if (segments.length === 0 && !batchOutcomes) {
      throw new Error(`Uploaded document ${fileName} did not produce reviewable evidence.`)
    }

    const documentHash = `sha256:${stagedDigest ?? hashBuffer(buffer)}`
    const sourceId = uploadedDocumentSourceId(fileName, documentHash, index, customerSuppliedResearch ? acquisitionIdentity.runId : undefined)
    const captureText = normalizeDocumentExtractionText(extraction.text)
    const sourceCapture = recordsSourceCapture ? buildSourceCapture({ sourceId,
      originalContentHash: documentHash, captureText, adapter: extraction.adapter,
      extractionMethod: extraction.extractionMethod, capturedAt, inputIndex: index,
      ...(retainOriginalBytes ? { runId: acquisitionIdentity.runId, attemptId: acquisitionIdentity.attemptId } : {}) }) : undefined
    const report = customerSuppliedResearch ? { customerSuppliedResearch: buildCustomerSuppliedResearch({
      ...customerSuppliedResearch, sourceId, suppliedAt: capturedAt, originalByteHash: documentHash,
      runId: acquisitionIdentity.runId, attemptId: acquisitionIdentity.attemptId,
      ...(customerSuppliedResearch.delivery ? { delivery: customerSuppliedResearch.delivery } : {}),
    }) } : {}
    const evidenceObjects = buildDocumentEvidenceObjects({
      acquisitionProfile,
      assetType,
      capturedAt,
      extraction,
      fileName,
      segments,
      sourceId,
      sourceCapture,
      captureText,
    })

    if (evidenceObjects.length === 0 && !batchOutcomes) {
      throw new Error(`Uploaded document ${fileName} did not produce reviewable evidence.`)
    }

    const label = `${customerSuppliedResearch ? 'Customer-supplied research' : formatDocumentAssetLabel(assetType)}: ${fileName}`
    const source = {
      sourceId,
      documentId: sourceId,
      type: 'UPLOADED_DOCUMENT',
      sourceType: 'UPLOADED_DOCUMENT',
      label,
      fileName,
      mimeType,
      documentType,
      assetType,
      sizeBytes: buffer.length,
      valueHash: documentHash,
      documentHash,
      documentStatus: 'PROCESSED',
      ingestionMode: extraction.ingestionMode || 'TEXT_NATIVE',
      extractionMethod: extraction.extractionMethod || 'TEXT_NATIVE',
      uploadedAt: capturedAt,
      status: 'ACQUIRED',
      capturedAt,
      acquisitionStatus: 'ACQUIRED',
      acquisitionProfile,
      evidenceProduced: evidenceObjects.length,
      evidenceObjectsGenerated: evidenceObjects.length,
      acceptedEvidenceObjects: 0,
      rejectedEvidenceObjects: 0,
      pendingEvidenceObjects: evidenceObjects.length,
      lineageRef: `lineage:${sourceId}`,
      adapter: extraction.adapter || `document-${documentType.toLowerCase()}-text-extraction-v1`,
      ...(sourceCapture ? { sourceCapture, contentHash: documentHash } : {}),
      ...report,
      ...(report.customerSuppliedResearch?.delivery ? { sourceRef: report.customerSuppliedResearch.delivery.url } : {}),
      ...buildAdditionalExtractionMetadata(extraction),
    }
    const sourceRegistryEntry = {
      sourceId,
      documentId: sourceId,
      sourceType: 'UPLOADED_DOCUMENT',
      label,
      status: 'AVAILABLE',
      dateAdded: capturedAt,
      acquisitionStatus: 'ACQUIRED',
      evidenceProduced: evidenceObjects.length,
      evidenceObjectsGenerated: evidenceObjects.length,
      acceptedEvidenceObjects: 0,
      rejectedEvidenceObjects: 0,
      pendingEvidenceObjects: evidenceObjects.length,
      lastAcquisitionAt: capturedAt,
      lineageRef: `lineage:${sourceId}`,
      acquisitionProfile,
      fileName,
      mimeType,
      documentType,
      assetType,
      sizeBytes: buffer.length,
      documentHash,
      documentStatus: 'PROCESSED',
      ingestionMode: extraction.ingestionMode || 'TEXT_NATIVE',
      extractionMethod: extraction.extractionMethod || 'TEXT_NATIVE',
      uploadedAt: capturedAt,
      adapter: extraction.adapter || `document-${documentType.toLowerCase()}-text-extraction-v1`,
      ...(sourceCapture ? { sourceCapture: validateSourceCapture(sourceCapture), contentHash: documentHash } : {}),
      ...report,
      ...(report.customerSuppliedResearch?.delivery ? { sourceRef: report.customerSuppliedResearch.delivery.url } : {}),
      ...buildAdditionalExtractionMetadata(extraction),
    }

    if (retainOriginalBytes) {
      const material = { source, sourceRegistryEntry, evidenceObjects }
      acquiredDocumentOriginals.set(material, { bytes: buffer, materialHash: originalHash(material),
        binding: JSON.stringify(websiteOriginalBinding(material)) })
      originalMaterials.push(material)
    }
    result.sources.push(source)
    result.sourceRegistry.push(sourceRegistryEntry)
    result.evidenceObjects.push(...evidenceObjects)
    return { inputIndex: index, status: 'SUCCEEDED', sourceId, documentHash,
      evidenceObjectIds: evidenceObjects.map(item => item.evidenceObjectId),
      evidenceObjectCount: evidenceObjects.length, extractionMethod: source.extractionMethod }
  }
  for (const [index, documentSource] of candidateDocuments.entries()) {
    try {
      const outcome = await processDocument(documentSource, index)
      if (batchOutcomes) result.itemOutcomes.push(outcome)
    } catch (error) {
      if (!batchOutcomes) throw error
      result.itemOutcomes.push({ inputIndex: index, status: 'FAILED',
        reason: 'DOCUMENT_EXTRACTION_FAILED',
        message: 'Document extraction failed. Choose a supported readable file and retry.' })
    }
  }

  if (retainOriginalBytes) acquiredDocumentBatches.set(result, { materialHash: originalHash(result), materials: originalMaterials })
  return result
}

const buildSourceRegistryEntryFromLineage = ({
  evidenceObjects,
  capturedAt,
  source,
}) => {
  const sourceId = String(source?.sourceId || '').trim()
  if (!sourceId) return null

  const fieldKey = String(source?.fieldKey || '').trim()
  const inputConfig = INPUT_EVIDENCE_MAP[fieldKey] || {}
  const sourceEvidenceObjects = evidenceObjects.filter((evidenceObject) =>
    evidenceObject.sourceId === sourceId,
  )
  const firstEvidenceObject = sourceEvidenceObjects[0] || {}
  const postLock = projectPostLockOrigin(source, 'source')
  const original = projectOriginalContentReference(source)

  return {
    sourceId,
    sourceType: inputConfig.sourceType || source.sourceType || source.type || 'DISCOVERY_NOTES',
    ...original,
    ...projectPublicResearchSource(source),
    ...projectCustomerSuppliedResearch(source),
    ...(Object.hasOwn(original, 'originalContentRef') ? { sourceRef: originalSourceLocator(source),
      ...(source.contentHash != null ? { contentHash: source.contentHash } : {}) } : {}),
    ...projectControlledReplayProvenance(source),
    label: inputConfig.label || source.label || fieldKey || sourceId,
    status: 'AVAILABLE',
    dateAdded: source.capturedAt || capturedAt || '',
    acquisitionStatus: source.acquisitionStatus || (source.status === 'USER_PROVIDED' ? 'CAPTURED' : 'ACQUIRED'),
    evidenceProduced: Number(source.evidenceProduced || sourceEvidenceObjects.length),
    lastAcquisitionAt: source.capturedAt || capturedAt || '',
    lineageRef: firstEvidenceObject.lineageRef || `lineage:${sourceId}`,
    acquisitionProfile: source.acquisitionProfile || '',
    ...(fieldKey ? { fieldKey } : {}),
    ...(source.url ? { url: source.url } : {}),
    ...(source.finalUrl ? { finalUrl: source.finalUrl } : {}),
    ...(source.fileName ? { fileName: source.fileName } : {}),
    ...(source.mimeType ? { mimeType: source.mimeType } : {}),
    ...(source.documentType ? { documentType: source.documentType } : {}),
    ...(source.assetType ? { assetType: source.assetType } : {}),
    ...(Number.isFinite(Number(source.sizeBytes)) ? { sizeBytes: Number(source.sizeBytes) } : {}),
    ...(source.documentHash ? { documentHash: source.documentHash } : {}),
    ...(source.sourceCapture !== undefined ? { contentHash: source.contentHash,
      sourceCapture: validateSourceCapture(source.sourceCapture, { sourceId, contentHash: source.contentHash }) } : {}),
    ...(source.documentId ? { documentId: source.documentId } : {}),
    ...(source.documentStatus ? { documentStatus: source.documentStatus } : {}),
    ...(source.ingestionMode ? { ingestionMode: source.ingestionMode } : {}),
    ...(source.uploadedAt ? { uploadedAt: source.uploadedAt } : {}),
    ...(source.uploadedBy ? { uploadedBy: source.uploadedBy } : {}),
    ...(source.failureReason ? { failureReason: source.failureReason } : {}),
    ...(source.failureReasonCode ? { failureReasonCode: source.failureReasonCode } : {}),
    ...(Number.isFinite(Number(source.evidenceObjectsGenerated))
      ? { evidenceObjectsGenerated: Number(source.evidenceObjectsGenerated) }
      : {}),
    ...(Number.isFinite(Number(source.acceptedEvidenceObjects))
      ? { acceptedEvidenceObjects: Number(source.acceptedEvidenceObjects) }
      : {}),
    ...(Number.isFinite(Number(source.rejectedEvidenceObjects))
      ? { rejectedEvidenceObjects: Number(source.rejectedEvidenceObjects) }
      : {}),
    ...(Number.isFinite(Number(source.pendingEvidenceObjects))
      ? { pendingEvidenceObjects: Number(source.pendingEvidenceObjects) }
      : {}),
    ...postLock,
    ...(postLock.postLockOrigin ? { title: source.title ?? source.label, contentHash: source.contentHash,
      sourceRef: source.sourceRef ?? source.url ?? '', lineageRef: source.lineageRef } : {}),
  }
}

export const buildDiscoveryEvidenceObjectsFromSources = ({
  acquisitionProfile,
  createdAt,
  inputs = {},
  sources = [],
} = {}) => sources
  .map((source) => {
    const fieldKey = String(source?.fieldKey || '').trim()
    const inputConfig = INPUT_EVIDENCE_MAP[fieldKey]
    const factValue = sanitizeFact(inputs?.[fieldKey])
    const sourceId = String(source?.sourceId || '').trim()

    if (!inputConfig || !factValue || !sourceId) return null

    const lineageHash = hashValue({
      sourceId,
      fieldKey,
      factValue,
      acquisitionProfile,
    })

    return {
      evidenceObjectId: `evidence_${fieldKey}_${lineageHash}`,
      sourceId,
      category: inputConfig.category,
      coverageArea: inputConfig.coverageArea,
      extractedFact: `${inputConfig.factPrefix}: ${factValue}`,
      confidence: {
        level: 'USER_PROVIDED',
        score: 65,
        basis: ['DETERMINISTIC_DISCOVERY_INPUT'],
      },
      createdAt,
      reviewStatus: DISCOVERY_EVIDENCE_REVIEW_STATUSES.PENDING,
      acquisitionMethod: 'CUSTOMER_PROVIDED_INPUT',
      extractionTimestamp: createdAt,
      acceptedBy: '',
      acceptanceTimestamp: '',
      rejectedBy: '',
      rejectionTimestamp: '',
      auditRef: '',
      lineageRef: `lineage:${sourceId}:${lineageHash}`,
      acquisitionProfile,
    }
  })
  .filter(Boolean)

export const normalizeDiscoveryEvidenceObjects = ({
  acquisitionProfile,
  createdAt,
  evidenceObjects,
  inputs,
  sourceRegistry,
  sources,
} = {}) => {
  const candidateObjects = Array.isArray(evidenceObjects) && evidenceObjects.length > 0
    ? evidenceObjects
    : buildDiscoveryEvidenceObjectsFromSources({
        acquisitionProfile,
        createdAt,
        inputs,
        sources,
      })

  const normalizedObjects = candidateObjects
    .map((evidenceObject) => {
      const evidenceObjectId = String(evidenceObject?.evidenceObjectId || '').trim()
      const sourceId = String(evidenceObject?.sourceId || '').trim()
      const postLock = projectPostLockOrigin(evidenceObject, 'evidence')
      // Signed receipt and post-lock statements retain their exact material, including internal whitespace.
      const inbound = isInboundEmailEvidence(evidenceObject)
      const extractedFact = postLock.postLockOrigin || inbound ? evidenceObject.extractedFact : sanitizeFact(evidenceObject?.extractedFact)
      if (!evidenceObjectId || !sourceId || !extractedFact) return null

      const reviewStatus = normalizeReviewStatus(postLock.postLockOrigin && evidenceObject.reviewStatus === 'PENDING_REVIEW'
        ? 'PENDING' : evidenceObject.reviewStatus)
      const acquisitionMethod = evidenceObject.acquisitionMethod || 'CUSTOMER_PROVIDED_INPUT'
      const reviewRationale = evidenceObject.reviewRationale
      if (reviewRationale !== undefined && (typeof reviewRationale !== 'string'
        || reviewRationale.trim().length < 10 || reviewRationale.trim().length > 2000)) {
        throw new Error('Recorded evidence review rationale is invalid.')
      }
      if (
        acquisitionMethod === 'WEBSITE_ACQUISITION'
        && !isGovernedDiscoveryEvidenceFact(extractedFact)
      ) {
        return null
      }

      const normalizedEvidenceObject = {
        evidenceObjectId,
        sourceId,
        ...projectControlledReplayProvenance(evidenceObject),
        ...postLock,
        ...(postLock.postLockOrigin ? { title: evidenceObject.title, sourceType: evidenceObject.sourceType,
          sourceLocation: { ...evidenceObject.sourceLocation }, acceptanceState: evidenceObject.acceptanceState } : {}),
        ...(['INBOUND_EMAIL', 'INBOUND_EMAIL_ATTACHMENT'].includes(acquisitionMethod) && evidenceObject.sourceLocation
          ? { sourceLocation: structuredClone(evidenceObject.sourceLocation), sourceType: evidenceObject.sourceType } : {}),
        ...(inbound ? {
          ...(evidenceObject.category ? { category: evidenceObject.category } : {}),
          ...(evidenceObject.coverageArea ? { coverageArea: evidenceObject.coverageArea } : {}),
          ...(evidenceObject.title ? { title: evidenceObject.title } : {}),
        } : {
          category: evidenceObject.category || DISCOVERY_EVIDENCE_CATEGORIES.COMPANY,
          coverageArea: evidenceObject.coverageArea || evidenceObject.category || 'Company',
        }),
        extractedFact,
        confidence: isPlainObject(evidenceObject.confidence)
          ? evidenceObject.confidence
          : {
              level: String(evidenceObject.confidence || 'USER_PROVIDED'),
              score: 65,
              basis: ['DETERMINISTIC_DISCOVERY_INPUT'],
            },
        createdAt: evidenceObject.createdAt || createdAt || '',
        reviewStatus,
        acquisitionMethod,
        ...(reviewRationale !== undefined ? { reviewRationale: reviewRationale.trim() } : {}),
        extractionTimestamp: evidenceObject.extractionTimestamp || evidenceObject.createdAt || createdAt || '',
        acceptedBy: reviewStatus === DISCOVERY_EVIDENCE_REVIEW_STATUSES.ACCEPTED
          ? toIdString(evidenceObject.acceptedBy)
          : '',
        acceptanceTimestamp: reviewStatus === DISCOVERY_EVIDENCE_REVIEW_STATUSES.ACCEPTED
          ? String(evidenceObject.acceptanceTimestamp || '')
          : '',
        rejectedBy: reviewStatus === DISCOVERY_EVIDENCE_REVIEW_STATUSES.REJECTED
          ? toIdString(evidenceObject.rejectedBy)
          : '',
        rejectionTimestamp: reviewStatus === DISCOVERY_EVIDENCE_REVIEW_STATUSES.REJECTED
          ? String(evidenceObject.rejectionTimestamp || '')
          : '',
        auditRef: String(evidenceObject.auditRef || ''),
        auditRefs: [...new Set([
          ...(Array.isArray(evidenceObject.auditRefs) ? evidenceObject.auditRefs : []),
          evidenceObject.auditRef,
        ].map((value) => String(value || '').trim()).filter(Boolean))],
        lineageRef: String(evidenceObject.lineageRef || `lineage:${sourceId}`),
        acquisitionProfile: evidenceObject.acquisitionProfile || acquisitionProfile || '',
        ...(evidenceObject.sourceUrl ? { sourceUrl: String(evidenceObject.sourceUrl).trim() } : {}),
        ...(evidenceObject.sourceFileName ? { sourceFileName: String(evidenceObject.sourceFileName).trim() } : {}),
        ...(evidenceObject.documentAssetType ? { documentAssetType: String(evidenceObject.documentAssetType).trim() } : {}),
        ...(evidenceObject.evidenceSupport !== undefined ? { evidenceSupport: validateEvidenceSupport(
          evidenceObject.evidenceSupport, { sourceId }) } : {}),
      }
      const normalized = preserveNeutralQualification(evidenceObject,
        preserveEvidenceDraftQualification(evidenceObject, withGraphReadyEvidenceMetadata(normalizedEvidenceObject)))
      if (Object.hasOwn(evidenceObject, 'draftQualification')) {
        const matches = Array.isArray(sourceRegistry) ? sourceRegistry.filter(row => row.sourceId === normalized.sourceId) : []
        assertEvidenceDraftQualification({ evidence: normalized, source: matches.length === 1 ? matches[0] : null })
      }
      return normalized
    })
    .filter(Boolean)
  assertSourceEvidenceMetadataPairs({ sources: Array.isArray(sources) ? sources : [], evidenceObjects: normalizedObjects })
  assertControlledReplayProvenancePairs({ sources: Array.isArray(sourceRegistry) ? sourceRegistry : Array.isArray(sources) ? sources : [],
    evidenceObjects: normalizedObjects })
  assertPostLockOriginPairs({ sources: Array.isArray(sourceRegistry) ? sourceRegistry : Array.isArray(sources) ? sources : [],
    evidenceObjects: normalizedObjects })
  if (Array.isArray(sourceRegistry) && Array.isArray(sources)) {
    assertControlledReplayProvenancePairs({ sources, evidenceObjects: normalizedObjects })
    assertPostLockOriginPairs({ sources, evidenceObjects: normalizedObjects })
    assertControlledReplayProvenancePairs({ sources: sourceRegistry, evidenceObjects: sources })
  }
  return normalizedObjects
}

export const buildDiscoveryEvidenceReviewSummary = (evidenceObjects = []) => {
  const summary = {
    evidenceObjectCount: evidenceObjects.length,
    acceptedEvidenceCount: 0,
    pendingReviewCount: 0,
    rejectedEvidenceCount: 0,
  }

  evidenceObjects.forEach((evidenceObject) => {
    const reviewStatus = normalizeReviewStatus(evidenceObject?.reviewStatus)
    if (reviewStatus === DISCOVERY_EVIDENCE_REVIEW_STATUSES.ACCEPTED) {
      summary.acceptedEvidenceCount += 1
      return
    }
    if (reviewStatus === DISCOVERY_EVIDENCE_REVIEW_STATUSES.REJECTED) {
      summary.rejectedEvidenceCount += 1
      return
    }
    summary.pendingReviewCount += 1
  })

  return summary
}

export const buildDiscoverySourceRegistry = ({
  capturedAt,
  evidenceObjects = [],
  sourceRegistry,
  sources = [],
} = {}) => {
  const existingRegistry = Array.isArray(sourceRegistry) ? sourceRegistry : []
  if (existingRegistry.length && sources.length) assertPublicResearchSourcePairs(sources, existingRegistry)
  const registry = existingRegistry.length > 0
    ? existingRegistry
    : sources
        .map((source) => buildSourceRegistryEntryFromLineage({
          evidenceObjects,
          capturedAt,
          source,
        }))
        .filter(Boolean)
  assertControlledReplayProvenancePairs({ sources: registry, evidenceObjects })
  if (existingRegistry.length && sources.length) assertControlledReplayProvenancePairs({
    sources: registry, evidenceObjects: sources,
  })

  const normalizedRegistry = registry.map((source) => {
    const postLock = projectPostLockOrigin(source, 'source')
    const sourceId = String(source?.sourceId || '').trim()
    const sourceEvidenceObjects = evidenceObjects.filter((evidenceObject) =>
      evidenceObject?.sourceId === sourceId,
    )
    const reviewSummary = buildDiscoveryEvidenceReviewSummary(sourceEvidenceObjects)
    const evidenceProduced = Number(source?.evidenceProduced || sourceEvidenceObjects.length || 0)

    return {
      sourceId,
      sourceType: String(source?.sourceType || source?.type || 'DISCOVERY_NOTES').trim(),
      ...projectOriginalContentReference(source),
      ...projectPublicResearchSource(source),
      ...projectCustomerSuppliedResearch(source),
      ...projectControlledReplayProvenance(source),
      ...postLock,
      label: String(source?.label || sourceId || '').trim(),
      status: String(source?.status || 'AVAILABLE').trim().toUpperCase(),
      dateAdded: String(source?.dateAdded || source?.capturedAt || capturedAt || '').trim(),
      acquisitionStatus: String(source?.acquisitionStatus || 'CAPTURED').trim().toUpperCase(),
      evidenceProduced,
      ...(source?.auditRef ? { auditRef: String(source.auditRef).trim() } : {}),
      ...(Array.isArray(source?.auditRefs) && source.auditRefs.length > 0
        ? { auditRefs: [...new Set(source.auditRefs.map((value) => String(value || '').trim()).filter(Boolean))] }
        : source?.auditRef
          ? { auditRefs: [String(source.auditRef).trim()] }
          : {}),
      lastAcquisitionAt: String(source?.lastAcquisitionAt || source?.dateAdded || capturedAt || '').trim(),
      lineageRef: String(source?.lineageRef || `lineage:${sourceId}`).trim(),
      acquisitionProfile: String(source?.acquisitionProfile || '').trim(),
      ...(source?.contentHash !== undefined ? { contentHash: source.contentHash } : {}),
      ...(source?.processingReceipt !== undefined ? { processingReceipt: structuredClone(source.processingReceipt) } : {}),
      ...(source?.verificationContext !== undefined ? { verificationContext: structuredClone(source.verificationContext) } : {}),
      ...(source?.sourceCapture !== undefined ? { sourceCapture: validateSourceCapture(source.sourceCapture,
        { sourceId, contentHash: source.contentHash }) } : {}),
      ...(source?.title !== undefined ? { title: source.title } : {}),
      ...(source?.sourceRef !== undefined ? { sourceRef: source.sourceRef } : {}),
      ...(source?.fieldKey ? { fieldKey: String(source.fieldKey).trim() } : {}),
      ...(source?.url ? { url: String(source.url).trim() } : {}),
      ...(source?.finalUrl ? { finalUrl: String(source.finalUrl).trim() } : {}),
      ...(source?.fileName ? { fileName: String(source.fileName).trim() } : {}),
      ...(source?.mimeType ? { mimeType: String(source.mimeType).trim() } : {}),
      ...(source?.documentType ? { documentType: String(source.documentType).trim() } : {}),
      ...(source?.assetType ? { assetType: String(source.assetType).trim() } : {}),
      ...(Number.isFinite(Number(source?.sizeBytes)) ? { sizeBytes: Number(source.sizeBytes) } : {}),
      ...(source?.documentHash ? { documentHash: String(source.documentHash).trim() } : {}),
      ...(source?.documentId ? { documentId: String(source.documentId).trim() } : {}),
      ...(source?.documentStatus ? { documentStatus: String(source.documentStatus).trim().toUpperCase() } : {}),
      ...(source?.ingestionMode ? { ingestionMode: String(source.ingestionMode).trim().toUpperCase() } : {}),
      ...(source?.uploadedAt ? { uploadedAt: String(source.uploadedAt).trim() } : {}),
      ...(source?.uploadedBy ? { uploadedBy: String(source.uploadedBy).trim() } : {}),
      ...(source?.failureReason ? { failureReason: String(source.failureReason).trim() } : {}),
      ...(source?.failureReasonCode ? { failureReasonCode: String(source.failureReasonCode).trim() } : {}),
      ...(source?.contentTruncated !== undefined ? { contentTruncated: Boolean(source.contentTruncated) } : {}),
      ...(Number.isFinite(Number(source?.contentCharactersRead)) ? { contentCharactersRead: Number(source.contentCharactersRead) } : {}),
      ...(Number.isFinite(Number(source?.contentCharacterLimit)) ? { contentCharacterLimit: Number(source.contentCharacterLimit) } : {}),
      evidenceObjectsGenerated: Number(source?.evidenceObjectsGenerated || evidenceProduced || 0),
      acceptedEvidenceObjects: reviewSummary.acceptedEvidenceCount,
      rejectedEvidenceObjects: reviewSummary.rejectedEvidenceCount,
      pendingEvidenceObjects: reviewSummary.pendingReviewCount,
    }
  }).filter((source) => source.sourceId)
  assertSourceEvidenceMetadataPairs({ sources: normalizedRegistry, evidenceObjects })
  assertPostLockOriginPairs({ sources: normalizedRegistry, evidenceObjects })
  return normalizedRegistry
}

export const applyDiscoveryEvidenceReview = ({
  actorUserId,
  evidenceObjectId,
  evidenceObjects = [],
  reviewStatus,
  reviewedAt,
  rationale,
} = {}) => {
  const normalizedEvidenceObjectId = String(evidenceObjectId || '').trim()
  const normalizedReviewStatus = normalizeReviewStatus(reviewStatus)
  const reason = typeof rationale === 'string' ? rationale.trim() : undefined
  if (rationale !== undefined && (!reason || reason.length < 10 || reason.length > 2000)) {
    throw new Error('Evidence review rationale must contain 10 to 2000 characters.')
  }
  let found = false

  const nextEvidenceObjects = evidenceObjects.map((evidenceObject) => {
    if (evidenceObject.evidenceObjectId !== normalizedEvidenceObjectId) return evidenceObject
    found = true
    const { reviewRationale: _previousRationale, ...recordedEvidence } = evidenceObject
    return withGraphReadyEvidenceMetadata({
      ...recordedEvidence,
      reviewStatus: normalizedReviewStatus,
      ...(normalizedReviewStatus !== DISCOVERY_EVIDENCE_REVIEW_STATUSES.PENDING && reason ? { reviewRationale: reason } : {}),
      acceptedBy: normalizedReviewStatus === DISCOVERY_EVIDENCE_REVIEW_STATUSES.ACCEPTED
        ? toIdString(actorUserId)
        : '',
      acceptanceTimestamp: normalizedReviewStatus === DISCOVERY_EVIDENCE_REVIEW_STATUSES.ACCEPTED
        ? reviewedAt
        : '',
      rejectedBy: normalizedReviewStatus === DISCOVERY_EVIDENCE_REVIEW_STATUSES.REJECTED
        ? toIdString(actorUserId)
        : '',
      rejectionTimestamp: normalizedReviewStatus === DISCOVERY_EVIDENCE_REVIEW_STATUSES.REJECTED
        ? reviewedAt
        : '',
    })
  })

  return {
    found,
    evidenceObjects: nextEvidenceObjects,
  }
}

export const acceptPendingDiscoveryEvidenceObjects = ({
  acceptedAt,
  actorUserId,
  evidenceObjects = [],
} = {}) => evidenceObjects.map((evidenceObject) => {
  if (isInboundEmailEvidence(evidenceObject)
    || normalizeReviewStatus(evidenceObject?.reviewStatus) !== DISCOVERY_EVIDENCE_REVIEW_STATUSES.PENDING) {
    return evidenceObject
  }

  return withGraphReadyEvidenceMetadata({
    ...evidenceObject,
    reviewStatus: DISCOVERY_EVIDENCE_REVIEW_STATUSES.ACCEPTED,
    acceptedBy: toIdString(actorUserId),
    acceptanceTimestamp: acceptedAt,
    rejectedBy: '',
    rejectionTimestamp: '',
  })
})

// Received email stays visible in inventory while it awaits a human decision.
const earnsDiscoveryCredit = row => !isInboundEmailEvidence(row)
  || normalizeReviewStatus(row.reviewStatus) === DISCOVERY_EVIDENCE_REVIEW_STATUSES.ACCEPTED

export const buildDiscoveryCoverageAreas = (evidenceObjects = []) => {
  const activeEvidenceObjects = evidenceObjects.filter((evidenceObject) =>
    normalizeReviewStatus(evidenceObject.reviewStatus) !== DISCOVERY_EVIDENCE_REVIEW_STATUSES.REJECTED,
  )

  return DISCOVERY_COVERAGE_AREAS.map((area) => {
    const matchingObjects = activeEvidenceObjects.filter((evidenceObject) =>
      String(evidenceObject.coverageArea || '').trim() === area,
    )
    const acceptedCount = matchingObjects.filter((evidenceObject) =>
      normalizeReviewStatus(evidenceObject.reviewStatus) === DISCOVERY_EVIDENCE_REVIEW_STATUSES.ACCEPTED,
    ).length
    const pendingCount = matchingObjects.filter((evidenceObject) =>
      normalizeReviewStatus(evidenceObject.reviewStatus) === DISCOVERY_EVIDENCE_REVIEW_STATUSES.PENDING,
    ).length
    const evidenceCount = matchingObjects.length
    let state = 'MISSING'

    if (acceptedCount >= 2) {
      state = 'STRONG'
    } else if (acceptedCount >= 1) {
      state = 'ADEQUATE'
    } else if (matchingObjects.some(earnsDiscoveryCredit)) {
      state = 'WEAK'
    }

    return {
      area,
      state,
      evidenceCount,
      acceptedEvidenceCount: acceptedCount,
      pendingReviewCount: pendingCount,
    }
  })
}

const buildDiscoverySignalCandidates = ({
  evidenceObjects = [],
  sourceRegistry = [],
} = {}) => {
  const sourceTypeById = new Map(sourceRegistry.map((source) => [
    String(source?.sourceId || '').trim(),
    String(source?.sourceType || '').trim().toUpperCase(),
  ]))
  const activeEvidenceObjects = evidenceObjects.filter((evidenceObject) =>
    normalizeReviewStatus(evidenceObject?.reviewStatus) !== DISCOVERY_EVIDENCE_REVIEW_STATUSES.REJECTED
      && earnsDiscoveryCredit(evidenceObject),
  )
  const groupedEvidence = activeEvidenceObjects.reduce((groups, evidenceObject) => {
    const domain = evidenceObject.graphReadyMetadata?.domain
      || getDiscoveryGraphDomain(evidenceObject.coverageArea || evidenceObject.category)
    if (!domain || domain === 'Unknown') return groups
    if (!groups.has(domain)) groups.set(domain, [])
    groups.get(domain).push(evidenceObject)
    return groups
  }, new Map())

  return Array.from(groupedEvidence.entries()).map(([domain, domainEvidence]) => {
    const acceptedCount = domainEvidence.filter((evidenceObject) =>
      normalizeReviewStatus(evidenceObject.reviewStatus) === DISCOVERY_EVIDENCE_REVIEW_STATUSES.ACCEPTED,
    ).length
    const pendingCount = domainEvidence.filter((evidenceObject) =>
      normalizeReviewStatus(evidenceObject.reviewStatus) === DISCOVERY_EVIDENCE_REVIEW_STATUSES.PENDING,
    ).length
    const sourceTypes = Array.from(new Set(domainEvidence
      .map((evidenceObject) => sourceTypeById.get(String(evidenceObject.sourceId || '').trim()) || '')
      .filter(Boolean)))
    const sourceDiversity = sourceTypes.length
    const signalStrength = acceptedCount >= 2 && sourceDiversity >= 2
      ? DISCOVERY_SIGNAL_STRENGTHS.STRONG
      : acceptedCount >= 1 || domainEvidence.length >= 2
        ? DISCOVERY_SIGNAL_STRENGTHS.MODERATE
        : DISCOVERY_SIGNAL_STRENGTHS.WEAK

    return {
      signalId: `signal_${hashValue({ domain, evidenceObjectIds: domainEvidence.map((item) => item.evidenceObjectId) })}`,
      domain,
      signalStrength,
      evidenceObjectCount: domainEvidence.length,
      acceptedEvidenceCount: acceptedCount,
      pendingReviewCount: pendingCount,
      sourceCount: new Set(domainEvidence.map((item) => item.sourceId).filter(Boolean)).size,
      sourceTypes,
      summary: `${domain} evidence is ${signalStrength.toLowerCase()} based on ${acceptedCount} accepted and ${pendingCount} pending evidence object${domainEvidence.length === 1 ? '' : 's'}.`,
      evidenceObjectIds: domainEvidence
        .slice(0, 8)
        .map((evidenceObject) => evidenceObject.evidenceObjectId)
        .filter(Boolean),
    }
  }).sort((left, right) =>
    right.acceptedEvidenceCount - left.acceptedEvidenceCount
    || right.evidenceObjectCount - left.evidenceObjectCount
    || left.domain.localeCompare(right.domain))
}

const hasNegatingEvidenceLanguage = (value) =>
  /\b(no|not|never|without|lacks?|missing|limited|unable|cannot|can't|does not|do not|isn't|aren't)\b/i
    .test(String(value || ''))

const buildDiscoveryContradictionCandidates = (evidenceObjects = []) => {
  const activeEvidenceObjects = evidenceObjects.filter((evidenceObject) =>
    normalizeReviewStatus(evidenceObject?.reviewStatus) !== DISCOVERY_EVIDENCE_REVIEW_STATUSES.REJECTED,
  )
  const groupedEvidence = activeEvidenceObjects.reduce((groups, evidenceObject) => {
    const domain = evidenceObject.graphReadyMetadata?.domain
      || getDiscoveryGraphDomain(evidenceObject.coverageArea || evidenceObject.category)
    if (!domain || domain === 'Unknown') return groups
    if (!groups.has(domain)) groups.set(domain, [])
    groups.get(domain).push(evidenceObject)
    return groups
  }, new Map())
  const candidates = []

  groupedEvidence.forEach((domainEvidence, domain) => {
    const negatingEvidence = domainEvidence.filter((item) => hasNegatingEvidenceLanguage(item.extractedFact))
    if (negatingEvidence.length === 0) return
    const positiveEvidence = domainEvidence.filter((item) => !hasNegatingEvidenceLanguage(item.extractedFact))
    if (positiveEvidence.length === 0) return

    candidates.push({
      contradictionId: `contradiction_${hashValue({
        domain,
        negative: negatingEvidence[0].evidenceObjectId,
        positive: positiveEvidence[0].evidenceObjectId,
      })}`,
      domain,
      severity: negatingEvidence.length > 1 ? 'MEDIUM' : 'LOW',
      claimA: sanitizeFact(positiveEvidence[0].extractedFact).slice(0, 280),
      claimB: sanitizeFact(negatingEvidence[0].extractedFact).slice(0, 280),
      sourceRefs: Array.from(new Set([
        positiveEvidence[0].sourceId,
        negatingEvidence[0].sourceId,
      ].filter(Boolean))),
      evidenceObjectIds: [
        positiveEvidence[0].evidenceObjectId,
        negatingEvidence[0].evidenceObjectId,
      ].filter(Boolean),
      basis: 'Deterministic negation-language check across evidence in the same readiness domain.',
    })
  })

  return candidates.slice(0, 8)
}

const buildDiscoveryReadinessAssessment = ({
  contradictionCandidates = [],
  coverageAreas = [],
  evidenceObjects = [],
  evidenceReady = false,
  sourceRegistry = [],
} = {}) => {
  const reviewSummary = buildDiscoveryEvidenceReviewSummary(evidenceObjects)
  const coveredAreaCount = coverageAreas.filter((area) => area.state !== 'MISSING').length
  const coveragePercent = coverageAreas.length > 0
    ? Math.round((coveredAreaCount / coverageAreas.length) * 100)
    : 0
  const acceptedEmailSources = new Set(evidenceObjects.filter(row => isInboundEmailEvidence(row) && earnsDiscoveryCredit(row))
    .map(row => row.sourceId))
  const sourceCount = sourceRegistry.filter(source => !isInboundEmailSourceId(source.sourceId)
    || acceptedEmailSources.has(source.sourceId)).length
  const blockerReasons = []

  if (!evidenceReady) blockerReasons.push('DISCOVERY_EVIDENCE_NOT_READY')
  if (reviewSummary.acceptedEvidenceCount === 0) blockerReasons.push('NO_ACCEPTED_EVIDENCE')
  if (coveragePercent < 40) blockerReasons.push('COVERAGE_BELOW_READINESS_THRESHOLD')
  if (contradictionCandidates.some((candidate) => candidate.reviewStatus !== 'NOT_CONTRADICTORY')) {
    blockerReasons.push('CONTRADICTIONS_REQUIRE_REVIEW')
  }

  const warningReasons = []
  if (reviewSummary.pendingReviewCount > 0) warningReasons.push('EVIDENCE_REVIEW_PENDING')
  if (sourceCount < 2) warningReasons.push('LIMITED_SOURCE_DIVERSITY')
  if (coverageAreas.some((area) => area.state === 'MISSING')) warningReasons.push('MISSING_COVERAGE_AREAS')

  const state = blockerReasons.length > 0
    ? DISCOVERY_READINESS_STATES.NOT_READY
    : warningReasons.length > 0 || coveragePercent < 70
      ? DISCOVERY_READINESS_STATES.PARTIALLY_READY
      : DISCOVERY_READINESS_STATES.READY

  return {
    state,
    coveragePercent,
    sourceCount,
    evidenceObjectCount: reviewSummary.evidenceObjectCount,
    acceptedEvidenceCount: reviewSummary.acceptedEvidenceCount,
    pendingReviewCount: reviewSummary.pendingReviewCount,
    rejectedEvidenceCount: reviewSummary.rejectedEvidenceCount,
    contradictionCount: contradictionCandidates.length,
    unresolvedContradictionCount: contradictionCandidates.filter((candidate) => candidate.reviewStatus !== 'NOT_CONTRADICTORY').length,
    blockerReasons,
    warningReasons,
    assessedAt: '',
  }
}

export const buildDiscoveryHealth = ({
  acquisitionProfile,
  contradictionReviews = [],
  contradictionReviewEpoch = '',
  runtimeInstanceId = '',
  coverage,
  evidenceReady,
  evidenceObjects = [],
  lastAcquisitionDate,
  needsRefresh = false,
  sourceRegistry = [],
} = {}) => {
  const reviewSummary = buildDiscoveryEvidenceReviewSummary(evidenceObjects)
  const coverageAreas = buildDiscoveryCoverageAreas(evidenceObjects)
  const coveredAreaCount = coverageAreas.filter((area) => area.state !== 'MISSING').length
  const coveragePercent = coverageAreas.length > 0
    ? Math.round((coveredAreaCount / coverageAreas.length) * 100)
    : 0
  const missingAreas = coverageAreas
    .filter((area) => area.state === 'MISSING')
    .map((area) => area.area)
  const signalCandidates = buildDiscoverySignalCandidates({ evidenceObjects, sourceRegistry })
  const contradictionCandidates = buildDiscoveryContradictionCandidates(evidenceObjects).map((candidate) => ({
    ...candidate,
    reviewStatus: getDiscoveryContradictionReview(candidate, evidenceObjects, contradictionReviews, runtimeInstanceId, contradictionReviewEpoch).reviewStatus,
  }))
  const normalizedNeedsRefresh = needsRefresh === true
  const normalizedEvidenceReady = normalizedNeedsRefresh
    ? false
    : typeof evidenceReady === 'boolean'
      ? evidenceReady
      : coverage?.status !== 'INPUT_REQUIRED'
  const readiness = buildDiscoveryReadinessAssessment({
    contradictionCandidates,
    coverageAreas,
    evidenceObjects,
    evidenceReady: normalizedEvidenceReady,
    sourceRegistry,
  })

  return {
    coveragePercent,
    confidence: coverage?.confidence?.level || coverage?.confidenceLevel || 'USER_PROVIDED',
    evidenceObjectCount: reviewSummary.evidenceObjectCount,
    acceptedEvidenceCount: reviewSummary.acceptedEvidenceCount,
    pendingReviewCount: reviewSummary.pendingReviewCount,
    rejectedEvidenceCount: reviewSummary.rejectedEvidenceCount,
    sourceCount: sourceRegistry.length,
    missingAreas,
    acquisitionProfile: normalizeAcquisitionProfile(acquisitionProfile),
    lastAcquisitionDate: lastAcquisitionDate || '',
    coverageAreas,
    signalCandidates,
    contradictionCandidates,
    readiness: {
      ...readiness,
      assessedAt: lastAcquisitionDate || '',
    },
  }
}

const hasSourceType = (sourceRegistry = [], sourceType) =>
  sourceRegistry.some((source) =>
    String(source?.sourceType || '').trim().toUpperCase() === sourceType)

const hasEvidenceDomain = (coverageAreas = [], domain) =>
  coverageAreas.some((area) =>
    String(area?.area || '').trim().toLowerCase() === String(domain || '').trim().toLowerCase()
    && String(area?.state || '').trim().toUpperCase() !== 'MISSING')

const buildMissingRecommendedInputs = ({
  coverageAreas = [],
  inputs = {},
  profile,
  sourceRegistry = [],
} = {}) => {
  const missingInputs = []
  const hasWebsite = Boolean(String(inputs.companyWebsite || '').trim()) || hasSourceType(sourceRegistry, 'WEBSITE')
  const hasCompanyName = Boolean(String(inputs.companyName || '').trim())
  const hasProductOffer = Boolean(String(inputs.targetOffer || '').trim()) || hasEvidenceDomain(coverageAreas, 'Products')
  const hasNotesOrDocument = Boolean(String(inputs.notes || '').trim()) || hasSourceType(sourceRegistry, 'UPLOADED_DOCUMENT')

  if (!hasWebsite) missingInputs.push('Website URL')
  if (!hasCompanyName) missingInputs.push('Company name')
  if (!hasProductOffer) missingInputs.push('Product / offer')
  if (!hasNotesOrDocument) missingInputs.push('Notes or document')

  if (profile === DISCOVERY_ACQUISITION_PROFILES.ENHANCED) {
    if (!hasEvidenceDomain(coverageAreas, 'Proof')) missingInputs.push('Customer proof')
    if (!hasSourceType(sourceRegistry, 'UPLOADED_DOCUMENT')) missingInputs.push('Sales deck or product material')
  }

  if (profile === DISCOVERY_ACQUISITION_PROFILES.STRATEGIC) {
    if (!hasEvidenceDomain(coverageAreas, 'Market') && !hasEvidenceDomain(coverageAreas, 'Markets')) {
      missingInputs.push('Market evidence')
    }
    if (!hasEvidenceDomain(coverageAreas, 'Differentiation')) missingInputs.push('Competitor evidence')
    if (!hasEvidenceDomain(coverageAreas, 'Economics')) missingInputs.push('Economic or ROI evidence')
    if (!hasEvidenceDomain(coverageAreas, 'Proof')) missingInputs.push('Customer proof')
  }

  return uniqueStrings(missingInputs)
}

const getAcquisitionQualityLabel = ({
  blockerReasons = [],
  confidenceLevel,
  coveragePercent,
  evidenceObjectCount,
  readinessState,
} = {}) => {
  const normalizedReadiness = String(readinessState || '').trim().toUpperCase()
  const normalizedConfidence = String(confidenceLevel || '').trim().toUpperCase()
  if (evidenceObjectCount <= 0) return 'Not Started'
  if (
    normalizedReadiness === DISCOVERY_READINESS_STATES.NOT_READY
    && Array.isArray(blockerReasons)
    && blockerReasons.includes('DISCOVERY_EVIDENCE_NOT_READY')
  ) {
    return 'Needs Refresh'
  }
  if (normalizedReadiness === DISCOVERY_READINESS_STATES.READY && coveragePercent >= 80) return 'Strong'
  if (coveragePercent >= 60 && ['SOURCE_BACKED', 'HIGH', 'MEDIUM_HIGH'].includes(normalizedConfidence)) return 'Good'
  if (coveragePercent >= 40) return 'Developing'
  return 'Limited'
}

const getRecommendedNextInput = ({
  missingRecommendedInputs = [],
  missingAreas = [],
} = {}) => {
  const nextInput = missingRecommendedInputs[0] || missingAreas[0] || ''
  return nextInput ? `Add ${nextInput}.` : 'No immediate input gap is projected.'
}

export const buildDiscoveryAcquisitionEffectiveness = ({
  acquisitionProfile,
  discoveryHealth = {},
  evidenceObjects = [],
  inputs = {},
  sourceRegistry = [],
} = {}) => {
  const profile = normalizeAcquisitionProfile(acquisitionProfile)
  const guidance = DISCOVERY_PROFILE_GUIDANCE[profile] || DISCOVERY_PROFILE_GUIDANCE[DISCOVERY_ACQUISITION_PROFILES.STANDARD]
  const reviewSummary = buildDiscoveryEvidenceReviewSummary(evidenceObjects)
  const coverageAreas = Array.isArray(discoveryHealth.coverageAreas)
    ? discoveryHealth.coverageAreas
    : buildDiscoveryCoverageAreas(evidenceObjects)
  const coveragePercent = Number.isFinite(Number(discoveryHealth.coveragePercent))
    ? Number(discoveryHealth.coveragePercent)
    : 0
  const readiness = discoveryHealth.readiness && typeof discoveryHealth.readiness === 'object' && !Array.isArray(discoveryHealth.readiness)
    ? discoveryHealth.readiness
    : {}
  const signalCandidates = Array.isArray(discoveryHealth.signalCandidates)
    ? discoveryHealth.signalCandidates
    : []
  const contradictionCandidates = Array.isArray(discoveryHealth.contradictionCandidates)
    ? discoveryHealth.contradictionCandidates
    : []
  const missingDomains = Array.isArray(discoveryHealth.missingAreas)
    ? discoveryHealth.missingAreas.map((area) => String(area || '').trim()).filter(Boolean)
    : coverageAreas
        .filter((area) => String(area?.state || '').trim().toUpperCase() === 'MISSING')
        .map((area) => String(area?.area || '').trim())
        .filter(Boolean)
  const missingRecommendedInputs = buildMissingRecommendedInputs({
    coverageAreas,
    inputs,
    profile,
    sourceRegistry,
  })
  const confidenceLevel = String(discoveryHealth.confidence || 'UNKNOWN').trim().toUpperCase()
  const sourceTypes = uniqueStrings(sourceRegistry.map((source) => source?.sourceType))
  const readinessState = String(readiness.state || '').trim().toUpperCase()
  const qualityLabel = getAcquisitionQualityLabel({
    blockerReasons: readiness.blockerReasons,
    confidenceLevel,
    coveragePercent,
    evidenceObjectCount: reviewSummary.evidenceObjectCount,
    readinessState,
  })

  return {
    profile,
    label: guidance.label,
    summary: guidance.summary,
    qualityLabel,
    recommendedInputs: uniqueStrings([
      ...guidance.minimumRecommendedInputs,
      ...guidance.additionalUsefulInputs,
    ]),
    minimumRecommendedInputs: [...guidance.minimumRecommendedInputs],
    additionalUsefulInputs: [...guidance.additionalUsefulInputs],
    missingRecommendedInputs,
    recommendedNextInput: getRecommendedNextInput({
      missingAreas: missingDomains,
      missingRecommendedInputs,
    }),
    targetCoverageRange: { ...guidance.targetCoverageRange },
    targetEvidenceObjectRange: { ...guidance.targetEvidenceObjectRange },
    metrics: {
      sourceCount: sourceRegistry.length,
      sourceTypes,
      sourceDiversity: sourceTypes.length,
      evidenceObjectCount: reviewSummary.evidenceObjectCount,
      acceptedEvidenceCount: reviewSummary.acceptedEvidenceCount,
      pendingReviewCount: reviewSummary.pendingReviewCount,
      rejectedEvidenceCount: reviewSummary.rejectedEvidenceCount,
      coveragePercent,
      confidence: confidenceLevel,
      readinessState,
      missingDomainCount: missingDomains.length,
      signalCount: signalCandidates.length,
      strongSignalCount: signalCandidates.filter((signal) =>
        String(signal?.signalStrength || '').trim().toUpperCase() === DISCOVERY_SIGNAL_STRENGTHS.STRONG).length,
      contradictionCount: contradictionCandidates.length,
    },
    missingDomains,
  }
}

export const buildAcceptedDiscoveryScopedViews = ({
  acquisitionProfile,
  evidenceObjects = [],
  inputHash = '',
  previousScopedViews = {},
  refreshedAt = '',
} = {}) => {
  const acceptedEvidenceObjects = evidenceObjects.filter((evidenceObject) =>
    normalizeReviewStatus(evidenceObject?.reviewStatus) === DISCOVERY_EVIDENCE_REVIEW_STATUSES.ACCEPTED,
  )
  const sourceRefs = Array.from(new Set(acceptedEvidenceObjects
    .map((evidenceObject) => String(evidenceObject.sourceId || '').trim())
    .filter(Boolean)))
  const evidenceObjectIds = acceptedEvidenceObjects
    .map((evidenceObject) => String(evidenceObject.evidenceObjectId || '').trim())
    .filter(Boolean)
  const evidenceFacts = acceptedEvidenceObjects.map((evidenceObject) => ({
    evidenceObjectId: String(evidenceObject.evidenceObjectId || '').trim(),
    sourceId: String(evidenceObject.sourceId || '').trim(),
    category: String(evidenceObject.category || '').trim(),
    coverageArea: String(evidenceObject.coverageArea || '').trim(),
    extractedFact: sanitizeFact(evidenceObject.extractedFact),
  })).filter((fact) => fact.evidenceObjectId && fact.extractedFact)
  const summaryFacts = evidenceFacts.slice(0, 6).map((fact) => fact.extractedFact)
  const summary = summaryFacts.length > 0
    ? summaryFacts.join(' ')
    : 'Accepted Intelligence Hub evidence is available for this section.'
  const scopedViews = isPlainObject(previousScopedViews) ? previousScopedViews : {}

  return Object.keys(scopedViews).reduce((views, sectionKey) => {
    const previousScopedView = scopedViews[sectionKey]
    const projection = buildSectionEvidenceProjection({
      evidenceObjects: acceptedEvidenceObjects,
      maxItems: null,
      sectionKey,
    })
    const {
      selectedEvidenceObjects,
      ...projectionReceipt
    } = projection
    const scopedEvidenceObjects = projection.knownSection
      ? selectedEvidenceObjects
      : acceptedEvidenceObjects
    views[sectionKey] = {
      ...(isPlainObject(previousScopedView) ? previousScopedView : {}),
      source: 'DISCOVERY_EVIDENCE_OBJECTS',
      summary: scopedEvidenceObjects.length > 0
        ? scopedEvidenceObjects
          .slice(0, 6)
          .map((evidenceObject) => sanitizeFact(evidenceObject.extractedFact))
          .filter(Boolean)
          .join(' ')
        : projection.knownSection ? '' : summary,
      reviewStatus: 'ACCEPTED_ONLY',
      evidenceKeys: ['evidenceObjects.accepted'],
      sourceRefs: Array.from(new Set(scopedEvidenceObjects
        .map((evidenceObject) => String(evidenceObject.sourceId || '').trim())
        .filter(Boolean))),
      evidenceObjectIds: scopedEvidenceObjects
        .map((evidenceObject) => String(evidenceObject.evidenceObjectId || '').trim())
        .filter(Boolean),
      evidenceFacts: scopedEvidenceObjects.map((evidenceObject) => ({
        evidenceObjectId: String(evidenceObject.evidenceObjectId || '').trim(),
        sourceId: String(evidenceObject.sourceId || '').trim(),
        category: String(evidenceObject.category || '').trim(),
        coverageArea: String(evidenceObject.coverageArea || '').trim(),
        extractedFact: sanitizeFact(evidenceObject.extractedFact),
      })).filter((fact) => fact.evidenceObjectId && fact.extractedFact),
      refreshedAt,
      acquisitionProfile,
      evidenceHash: `sha256:${hashValue({
        sectionKey,
        inputHash,
        sourceRefs: scopedEvidenceObjects.map((evidenceObject) => evidenceObject.sourceId),
        evidenceObjectIds: scopedEvidenceObjects.map((evidenceObject) => evidenceObject.evidenceObjectId),
        acquisitionProfile,
      })}`,
      evidenceProjection: projectionReceipt,
    }
    return views
  }, {})
}

export const summarizeDiscoveryIntelligence = ({
  acquisitionProfile,
  coverage,
  evidenceObjects,
  lastAcquisitionDate,
  sourceRegistry,
} = {}) => ({
  reviewSummary: buildDiscoveryEvidenceReviewSummary(evidenceObjects),
  discoveryHealth: buildDiscoveryHealth({
    acquisitionProfile,
    coverage,
    evidenceObjects,
    lastAcquisitionDate,
    sourceRegistry,
  }),
})
import { preserveEvidenceDraftQualification, assertEvidenceDraftQualification } from './evidenceDraftQualification.js'
import { preserveNeutralQualification } from './evidenceNeutralQualificationContract.js'
import { projectControlledReplayProvenance, assertControlledReplayProvenancePairs,
  validateStoredControlledReplayProvenance } from './controlledReplayContract.js'
