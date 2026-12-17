import { resolveRuntimeUIContractKey } from './runtimeDisplayBindingService.js'
import { withMailgunCheck } from './mailgunReceiveDiagnostics.js'
import { documentUploadPolicy } from '../config/documentUploadPolicy.js'
import { documentUploadScope, sectionDocumentIdForUpload, stagedDocumentDigest, withStagedDocuments } from './documentUploadStagingService.js'
import { validateCustomerReportSubmission, readCustomerReportFailureReason } from './customerSuppliedResearchContract.js'
import { retrieveCustomerReportUrl } from './customerReportUrlService.js'
import { webResearchBinding, webResearchError } from './webResearchProvider.js'
import { assertSourceEvidenceMetadataPairs, validateSourceCapture, validateEvidenceSupport } from './sourceEvidenceContract.js'
import { readContradictionReviewBasis, reconcileContradictionReviewBasis } from './contradictionReviewBasis.js'
import { acceptanceContradictionReviewEpoch, acquisitionContradictionReviewEpoch, preserveDiscoveryEvidenceDecisions } from './discoveryEvidenceContinuityService.js'
import { assertRetainedWebsiteMaterial, reconcileWebsiteMaterial } from './discoveryWebsiteMaterialService.js'
import { assertWebsiteInputs } from './singleUseWebsiteGrant.js'
import { isInboundEmailEvidence, retainedInboundEmailMaterial } from './inboundEmailMaterial.js'
import { assertPostLockOriginPairs, postLockAdmissionError } from './postLockSuccessorAdmissionContract.js'
import { assertResolvedControlledReplay, buildResolvedControlledReplay } from './controlledReplayAcquisitionService.js'
import { lookupAcquisitionRequest, startAcquisitionRun, executeAcquisitionBuild, withAcquisitionTransaction, dispatchWebsiteGrant,
  recordAcquisitionTerminal, readCommittedAcquisition, handleAcquisitionFailure, bindAcquisitionSourceProcessing,
  assertFreshPublicResearchPermission } from './acquisitionRunService.js'
import crypto from 'node:crypto'
import { assertOriginalContentReference, originalError, requireOriginal, assertCustomerReportOriginalFits } from './evidenceOriginalContentContract.js'
import env from '../config/env.js'
import { PUBLISHED_DISPOSITION_POLICY } from '../constants/publishedDispositionRecoveryPolicy.js'
import { evidenceDraftQualificationRequestSchema, draftQualificationFactsSchema, evidenceDraftMaterialFingerprint,
  evidenceDraftQualificationFingerprint, recordEvidenceDraftQualification,
  revalidateEvidenceDraftQualification } from './evidenceDraftQualification.js'
import { buildRuntimeSectionEvidenceQualifications } from './runtimeSectionEvidenceQualificationService.js'
import { OUTCOME_SELECTED_TARGET_CONTRACT_VERSION } from '../constants/outcomeSelectedTarget.js'
import { assertCustomerSectionTarget, assertRuntimeManagedCustomerWrite, isRuntimeManagedSection } from './runtimeManagedSectionService.js'
import mongoose from 'mongoose'
import { recordSourceReview, sourceMaterialFingerprint, sourceVerificationFactsSchema, preserveSourceRecordedReviews } from './sourceVerificationContext.js'
import FrameworkPackage from '../models/FrameworkPackage.js'
import RuntimePathRegistry, {
  RUNTIME_PATH_REGISTRY_DATA_TYPES,
  RUNTIME_PATH_REGISTRY_OPERATIONS,
  RUNTIME_PATH_REGISTRY_STATUSES,
} from '../models/RuntimePathRegistry.js'
import RuntimeInstance, {
  RUNTIME_EXECUTION_STATUSES,
  RUNTIME_INSTANCE_STATUSES,
  RUNTIME_TYPES,
} from '../models/RuntimeInstance.js'
import RuntimeEvidenceObject from '../models/RuntimeEvidenceObject.js'
import RuntimeEvidenceSource from '../models/RuntimeEvidenceSource.js'
import RuntimeStateSection from '../models/RuntimeStateSection.js'
import {
  DISCOVERY_CONTRADICTION_REVIEW_CONTRACT,
  DISCOVERY_CONTRADICTION_DISPOSITIONS,
  getDiscoveryContradictionReview,
  isBoundedContradictionReviewHistory,
  DISCOVERY_CONTRADICTION_REQUEST_KEY_PATTERN,
  contradictionReviewRequestHash,
  readContradictionReviewReplay,
} from './discoveryContradictionReviewService.js'
import UIContract, { UI_CONTRACT_STATUSES } from '../models/UIContract.js'
import {
  DISCOVERY_ACQUISITION_PROFILE_ERROR_MESSAGE,
  DISCOVERY_ACQUISITION_PROFILES,
  ENABLED_DISCOVERY_ACQUISITION_PROFILES,
  RESERVED_DISCOVERY_ACQUISITION_PROFILES,
} from '../constants/discoveryAcquisitionProfiles.js'
import auditService from './auditService.js'
import {
  attachDiscoveryDecisionAuditRef,
  attachDiscoveryRegistrationAuditRef,
  attachRuntimeIntelligenceGraphAuditRef,
} from './discoveryAuditReferenceService.js'
import {
  RUNTIME_INSTANCE_ERROR_REASONS,
  assertCustomerTenantContext,
  assertFeatureEntitlement,
  assertRuntimePermission,
  createRuntimeInstanceError,
  getFeatureForRuntimeType,
  getRuntimeInstance,
  normalizeToken,
  toIdString,
} from './runtimeInstanceService.js'
import {
  buildRuntimeSectionRevision,
  compactSectionInsightDisplay,
  restoreSectionInsightDisplay,
  getRuntimeSectionAccepted,
  getRuntimeSectionGenerated,
  getRuntimeSectionInput,
  getRuntimeSectionRevisions,
  hashSectionInput,
  invalidateRuntimeSectionEvidence,
  isRuntimeSectionObject,
  normalizeRuntimeSectionObject,
  RUNTIME_SECTION_STATES,
} from './runtimeSectionModelService.js'
import { validateRuntimeMutation } from './runtimeValidation/runtimeMutationValidator.js'
import {
  isRuntimeLifecycleTruthImmutable,
  isRuntimeLocked,
  normalizeFrameworkStateForAction,
  normalizeRuntimeActionToken,
} from './runtimeActionPolicyService.js'
import {
  acceptPendingDiscoveryEvidenceObjects,
  acquireWebsiteDiscoveryEvidence,
  buildAcceptedDiscoveryScopedViews,
  applyDiscoveryEvidenceReview,
  buildDiscoveryAcquisitionEffectiveness,
  buildDiscoveryEvidenceObjectsFromSources,
  buildDiscoveryEvidenceReviewSummary,
  buildDiscoveryHealth,
  buildDiscoverySourceRegistry,
  DISCOVERY_EVIDENCE_REVIEW_STATUSES,
  decodeDocumentBuffer,
  documentSourceFileLimit,
  uploadedDocumentSourceId,
  ingestUploadedDocumentDiscoveryEvidence,
  readAcquiredDocumentMaterials,
  hasAcquiredDocumentOriginal,
  normalizeDiscoveryWebsiteUrl,
  normalizeDiscoveryEvidenceObjects,
} from './discoveryIntelligenceService.js'
import {
  buildRuntimeIntelligenceGraphAuditSummary,
  buildRuntimeIntelligenceGraphForFrameworkState,
  buildRuntimeIntelligenceGraphProjection,
  RUNTIME_INTELLIGENCE_GRAPH_BUILD_TRIGGERS,
} from './runtimeIntelligenceGraphService.js'
import {
  createNextRuntimeStateVersion,
  requireCanonicalRuntimeStateVersion,
} from './runtimeStateVersionService.js'
import {
  finalizeRuntimeStateGraphSourceMutation,
  stageRuntimeStateGraphSourceMutation,
} from './runtimeStateGraphSourceMutationService.js'
import { stageRuntimeStateSourceRollover } from './runtimeStateSourceRolloverService.js'
import {
  buildReasoningArtefactOutputs,
  resolvePackageReasoningArtefacts,
} from './reasoningArtefactContractService.js'

const SECTION_WRITE_SCOPE = 'framework_state.sections.*'
export const DISCOVERY_EVIDENCE_PACK_PATH = 'framework_state.evidence_pack'
export const RUNTIME_INTELLIGENCE_GRAPH_PATH = 'framework_state.intelligence_graph'
const FORBIDDEN_PATH_SEGMENTS = new Set(['__proto__', 'prototype', 'constructor'])
const DISCOVERY_INPUT_KEYS = ['companyWebsite', 'companyName', 'marketRegion', 'targetOffer', 'notes']
const DISCOVERY_WEBSITE_SOURCE_INPUT_KEY = 'websiteSources'
const REQUIRED_DISCOVERY_INPUT_KEYS = ['companyWebsite', 'companyName', 'marketRegion', 'targetOffer']
const DISCOVERY_RESET_REASON = 'USER_REQUESTED_DISCOVERY_RESET'
export { DISCOVERY_ACQUISITION_PROFILES }
const SUPPORTED_DISCOVERY_ACQUISITION_PROFILES = new Set(ENABLED_DISCOVERY_ACQUISITION_PROFILES)
const DISCOVERY_ACQUISITION_PROFILE_CONFIG = Object.freeze({
  [DISCOVERY_ACQUISITION_PROFILES.STANDARD]: {
    label: 'Standard Acquisition',
    purpose: 'PUBLISHABLE_FRAMEWORK',
    evidenceTarget: { min: 5, max: 20 },
    enabledSourceTypes: ['DISCOVERY_INPUTS', 'USER_PROVIDED_WEBSITE', 'UPLOADED_DOCUMENTS'],
    reservedSourceTypes: [],
  },
  [DISCOVERY_ACQUISITION_PROFILES.ENHANCED]: {
    label: 'Enhanced Acquisition',
    purpose: 'BROADER_SUPPORTING_EVIDENCE',
    evidenceTarget: { min: 20, max: 100 },
    enabledSourceTypes: ['DISCOVERY_INPUTS', 'WEBSITE', 'UPLOADED_DOCUMENTS'],
    reservedSourceTypes: ['ADDITIONAL_WEBSITE_PAGES'],
  },
  [DISCOVERY_ACQUISITION_PROFILES.STRATEGIC]: {
    label: 'Strategic Acquisition',
    purpose: 'STRATEGIC_INTELLIGENCE_BASE',
    evidenceTarget: { min: 100, max: 500 },
    enabledSourceTypes: [],
    reservedSourceTypes: ['PUBLIC_MARKET_CONTEXT', 'COMPETITOR_REFERENCES', 'INDUSTRY_THEMES'],
    disabled: true,
  },
})

const isPlainObject = (value) =>
  Boolean(value && typeof value === 'object' && !Array.isArray(value))

const cloneValue = (value) => {
  if (value === undefined) return undefined
  return JSON.parse(JSON.stringify(value))
}

const stableStringify = (value) => {
  if (value === null || value === undefined) return ''
  if (!isPlainObject(value) && !Array.isArray(value)) return String(value)
  const normalize = (candidate) => {
    if (Array.isArray(candidate)) return candidate.map(normalize)
    if (!isPlainObject(candidate)) return candidate
    return Object.keys(candidate)
      .sort()
      .reduce((acc, key) => ({
        ...acc,
        [key]: normalize(candidate[key]),
      }), {})
  }
  return JSON.stringify(normalize(value))
}

const hashDiscoveryValue = (value) =>
  `sha256:${crypto.createHash('sha256').update(stableStringify(value)).digest('hex')}`

const hashSectionTruthValue = (value) =>
  `sha256:${crypto.createHash('sha256').update(stableStringify(value)).digest('hex')}`

const normalizeRuntimePath = (value) => String(value || '').trim()
const normalizeSectionKey = (value) => String(value || '').trim()
const isStrictTrue = (value) => value === true

const getSectionKeyFromRuntimePath = (runtimePath) => {
  const pathParts = normalizeRuntimePath(runtimePath).split('.').filter(Boolean)
  return pathParts[0] === 'framework_state' && pathParts[1] === 'sections'
    ? normalizeSectionKey(pathParts[2])
    : ''
}

const getRuntimeSectionStateKey = ({ runtimePath, sectionKey }) => {
  const normalizedRuntimePath = normalizeRuntimePath(runtimePath)
  const sectionRootPrefix = 'framework_state.sections.'

  if (normalizedRuntimePath.startsWith(sectionRootPrefix)) {
    const statePath = normalizedRuntimePath.slice(sectionRootPrefix.length).trim()
    if (statePath && !statePath.includes('.')) return statePath
  }

  return normalizeSectionKey(sectionKey)
}

const buildMutationError = ({
  status,
  code,
  message,
  reason,
  details = {},
}) => createRuntimeInstanceError({
  status,
  code,
  message,
  reason,
  details,
})

const getEvidencePackStateFlag = (evidencePack, key) =>
  isStrictTrue(evidencePack?.[key]) || isStrictTrue(evidencePack?.state?.[key])

const getEvidencePackNeedsRefresh = (evidencePack) =>
  isStrictTrue(evidencePack?.needsRefresh) || isStrictTrue(evidencePack?.state?.needsRefresh)

const buildDiscoveryAcceptanceUnavailableError = (message) => buildMutationError({
  status: 409,
  code: 'CONFLICT',
  message,
  reason: RUNTIME_INSTANCE_ERROR_REASONS.RUNTIME_ACTION_NOT_AVAILABLE,
  details: { runtimePath: DISCOVERY_EVIDENCE_PACK_PATH },
})

const normalizeDiscoveryAcquisitionProfile = ({
  acquisitionProfile,
  previousEvidencePack = {},
} = {}) => {
  const normalizedProfile = normalizeToken(
    acquisitionProfile
      ?? previousEvidencePack?.acquisition?.profile
      ?? previousEvidencePack?.acquisitionProfile
      ?? DISCOVERY_ACQUISITION_PROFILES.STANDARD,
  )

  if (SUPPORTED_DISCOVERY_ACQUISITION_PROFILES.has(normalizedProfile)) {
    return normalizedProfile
  }

  throw buildMutationError({
    status: 422,
    code: 'VALIDATION_FAILED',
    message: DISCOVERY_ACQUISITION_PROFILE_ERROR_MESSAGE,
    reason: RUNTIME_INSTANCE_ERROR_REASONS.RUNTIME_ACTION_NOT_AVAILABLE,
    details: {
      acquisitionProfile: normalizedProfile,
      supportedAcquisitionProfiles: Array.from(SUPPORTED_DISCOVERY_ACQUISITION_PROFILES),
      disabledAcquisitionProfiles: RESERVED_DISCOVERY_ACQUISITION_PROFILES,
    },
  })
}

const buildDiscoveryCoverageSummary = ({
  accepted = false,
  evidenceObjectCount,
  evidenceReady,
  inputKeys,
  missingInputKeys,
  pendingReviewCount,
  rejectedEvidenceCount,
  sourceCount,
}) => {
  const requiredCompleteCount = REQUIRED_DISCOVERY_INPUT_KEYS.length - missingInputKeys.length
  const requiredCoverage = REQUIRED_DISCOVERY_INPUT_KEYS.length > 0
    ? Math.round((requiredCompleteCount / REQUIRED_DISCOVERY_INPUT_KEYS.length) * 100)
    : 0
  const normalizedEvidenceObjectCount = Number.isFinite(Number(evidenceObjectCount))
    ? Number(evidenceObjectCount)
    : (evidenceReady ? sourceCount : 0)
  const normalizedRejectedEvidenceCount = Number.isFinite(Number(rejectedEvidenceCount))
    ? Number(rejectedEvidenceCount)
    : 0
  const normalizedPendingReviewCount = Number.isFinite(Number(pendingReviewCount))
    ? Number(pendingReviewCount)
    : (evidenceReady && !accepted ? normalizedEvidenceObjectCount : 0)

  return {
    status: evidenceReady ? 'SUFFICIENT_FOR_FRAMEWORK' : 'INPUT_REQUIRED',
    requiredInputCount: REQUIRED_DISCOVERY_INPUT_KEYS.length,
    completedRequiredInputCount: requiredCompleteCount,
    inputCount: inputKeys.length,
    missingAreas: missingInputKeys,
    sourceCount,
    evidenceObjectCount: normalizedEvidenceObjectCount,
    acceptedEvidenceCount: accepted && evidenceReady
      ? Math.max(0, normalizedEvidenceObjectCount - normalizedRejectedEvidenceCount)
      : 0,
    pendingReviewCount: accepted ? 0 : normalizedPendingReviewCount,
    rejectedEvidenceCount: normalizedRejectedEvidenceCount,
    score: requiredCoverage,
  }
}

const buildAcceptedDiscoveryCoverage = (coverage = {}) => {
  const sourceCount = Number(coverage.sourceCount || 0)
  const evidenceObjectCount = Number(coverage.evidenceObjectCount || sourceCount)
  const rejectedEvidenceCount = Number(coverage.rejectedEvidenceCount || 0)

  return {
    ...coverage,
    evidenceObjectCount,
    acceptedEvidenceCount: Math.max(0, evidenceObjectCount - rejectedEvidenceCount),
    pendingReviewCount: 0,
    rejectedEvidenceCount,
  }
}

// A source-backed score measures domains. A manual-input score measures field completion.
// The caller owns this new or cloned summary. Derive its counts from the same review as Discovery Health.
const applyInboundReviewToCoverage = (coverage, health, evidenceObjects) => {
  if (!isPlainObject(coverage) || !evidenceObjects.some(isInboundEmailEvidence)) return
  coverage.acceptedEvidenceCount = health.acceptedEvidenceCount
  coverage.pendingReviewCount = health.pendingReviewCount
  coverage.rejectedEvidenceCount = health.rejectedEvidenceCount
  if (coverage.status === 'SOURCE_BACKED_EVIDENCE_READY' || health.acquisitionProfile === DISCOVERY_ACQUISITION_PROFILES.ENHANCED) {
    coverage.score = health.coveragePercent
  }
}

const buildDiscoveryConfidenceSummary = ({
  acquisitionProfile,
  coverage,
  evidenceReady,
  evidenceObjects = [],
}) => {
  if (!evidenceReady) {
    return {
      level: 'INSUFFICIENT',
      score: Math.min(coverage.score, 50),
      basis: ['REQUIRED_DISCOVERY_INPUTS_MISSING'],
    }
  }

  const websiteEvidenceCount = evidenceObjects.filter((evidenceObject) =>
    evidenceObject?.acquisitionMethod === 'WEBSITE_ACQUISITION',
  ).length
  const documentEvidenceCount = evidenceObjects.filter((evidenceObject) =>
    evidenceObject?.acquisitionMethod === 'DOCUMENT_INGESTION',
  ).length

  if (documentEvidenceCount > 0 || websiteEvidenceCount > 0) {
    const sourceBackedCount = documentEvidenceCount + websiteEvidenceCount
    return {
      level: 'SOURCE_BACKED',
      score: Math.min(82, Math.max(70, 62 + sourceBackedCount)),
      basis: [
        ...(websiteEvidenceCount > 0 ? ['CUSTOMER_WEBSITE_ACQUISITION'] : []),
        ...(documentEvidenceCount > 0 ? ['UPLOADED_DOCUMENT_INGESTION'] : []),
        'DETERMINISTIC_TEXT_EXTRACTION',
        'EVIDENCE_REVIEW_PENDING',
      ],
    }
  }

  if (acquisitionProfile === DISCOVERY_ACQUISITION_PROFILES.ENHANCED) {
    return {
      level: 'STANDARD',
      score: 65,
      basis: ['USER_PROVIDED_INPUTS', 'DETERMINISTIC_EVIDENCE_PACK'],
    }
  }

  return {
    level: 'STANDARD',
    score: 65,
    basis: ['USER_PROVIDED_INPUTS', 'DETERMINISTIC_EVIDENCE_PACK'],
  }
}

const hasRequiredDiscoveryInputs = (inputs) =>
  inputs
  && typeof inputs === 'object'
  && !Array.isArray(inputs)
  && REQUIRED_DISCOVERY_INPUT_KEYS.every((key) => String(inputs[key] ?? '').trim())

const hasDeterministicDiscoveryEvidence = (evidence, inputs) => {
  if (!evidence || typeof evidence !== 'object' || Array.isArray(evidence)) return false
  if (![
    'DISCOVERY_INPUTS',
    'DISCOVERY_INPUTS_AND_WEBSITE_ACQUISITION',
    'DISCOVERY_INPUTS_AND_DOCUMENT_INGESTION',
    'DISCOVERY_INPUTS_AND_WEBSITE_ACQUISITION_AND_DOCUMENT_INGESTION',
  ].includes(evidence.source)) return false
  if (!Array.isArray(evidence.inputKeys) || evidence.inputKeys.length === 0) return false
  if (!Array.isArray(evidence.requiredInputKeys)) return false
  if (!Array.isArray(evidence.missingInputKeys) || evidence.missingInputKeys.length > 0) return false
  if (!String(evidence.builtAt ?? '').trim()) return false

  const inputKeys = new Set(evidence.inputKeys.map((key) => String(key || '').trim()).filter(Boolean))
  const requiredKeys = new Set(evidence.requiredInputKeys.map((key) => String(key || '').trim()).filter(Boolean))

  return REQUIRED_DISCOVERY_INPUT_KEYS.every((key) =>
    inputKeys.has(key)
    && requiredKeys.has(key)
    && String(inputs?.[key] ?? '').trim())
}

const getCanonicalScopedViews = (evidencePack = {}) =>
  evidencePack.scoped_views || evidencePack.scopedViews || {}

const hasDiscoveryLineage = (evidencePack = {}) =>
  Array.isArray(evidencePack?.lineage?.sources)
  && evidencePack.lineage.sources.length > 0
  && isPlainObject(evidencePack?.lineage?.builder)
  && String(evidencePack.lineage.builder.mode || '').trim()

const hasReviewableDiscoveryEvidenceObjects = (evidencePack = {}) => {
  if (!Array.isArray(evidencePack.evidenceObjects) || evidencePack.evidenceObjects.length === 0) {
    return true
  }

  return evidencePack.evidenceObjects.some((evidenceObject) =>
    String(evidenceObject?.sourceId || '').trim()
    && String(evidenceObject?.lineageRef || '').trim()
    && String(evidenceObject?.extractedFact || '').trim()
    && evidenceObject.reviewStatus !== DISCOVERY_EVIDENCE_REVIEW_STATUSES.REJECTED,
  )
}

export const assertDiscoveryEvidenceAcceptable = (evidencePack) => {
  if (!evidencePack || Object.keys(evidencePack).length === 0) {
    throw buildDiscoveryAcceptanceUnavailableError('Intelligence Hub evidence must be refreshed before it can be accepted.')
  }

  const inputComplete = getEvidencePackStateFlag(evidencePack, 'inputComplete')
  const evidenceReady = getEvidencePackStateFlag(evidencePack, 'evidenceReady')
  const needsRefresh = getEvidencePackNeedsRefresh(evidencePack)
  const accepted = !needsRefresh && getEvidencePackStateFlag(evidencePack, 'accepted')

  if (!inputComplete || !evidenceReady) {
    throw buildDiscoveryAcceptanceUnavailableError('Intelligence Hub evidence is not ready for acceptance.')
  }

  if (needsRefresh) {
    throw buildDiscoveryAcceptanceUnavailableError('Intelligence Hub evidence must be refreshed before acceptance.')
  }

  if (accepted) {
    throw buildDiscoveryAcceptanceUnavailableError('Intelligence Hub evidence is already accepted.')
  }

  if (Array.isArray(evidencePack.evidenceObjects) && evidencePack.evidenceObjects.some(row =>
    isInboundEmailEvidence(row) && normalizeSectionEvidenceReviewStatus(row.reviewStatus) === DISCOVERY_EVIDENCE_REVIEW_STATUSES.PENDING)) {
    throw buildDiscoveryAcceptanceUnavailableError('Review each inbound email and attachment before accepting the evidence pack.')
  }

  if (
    !hasRequiredDiscoveryInputs(evidencePack.inputs)
    || !hasDeterministicDiscoveryEvidence(evidencePack.evidence, evidencePack.inputs)
    || !hasDiscoveryLineage(evidencePack)
    || !hasReviewableDiscoveryEvidenceObjects(evidencePack)
  ) {
    throw buildDiscoveryAcceptanceUnavailableError('Intelligence Hub evidence is incomplete and must be refreshed before acceptance.')
  }
}

const buildEvidenceSummaryProjection = (value = {}) => ({
  keys: value && typeof value === 'object' && !Array.isArray(value) ? Object.keys(value) : [],
  count: value && typeof value === 'object' && !Array.isArray(value) ? Object.keys(value).length : 0,
})

const buildDiscoveryMutationResponse = ({ runtimeInstance, evidencePack, previousEvidencePack }) => ({
  runtimeInstance: {
    id: toIdString(runtimeInstance._id),
    runtimeInstanceKey: runtimeInstance.runtimeInstanceKey,
    runtimeType: runtimeInstance.runtimeType,
    status: runtimeInstance.status,
    executionStatus: runtimeInstance.executionStatus,
    updatedAt: runtimeInstance.updatedAt instanceof Date
      ? runtimeInstance.updatedAt.toISOString()
      : runtimeInstance.updatedAt,
  },
  discovery: {
    state: evidencePack.state,
    inputComplete: evidencePack.inputComplete,
    evidenceReady: evidencePack.evidenceReady,
    accepted: evidencePack.accepted,
    needsRefresh: evidencePack.needsRefresh,
    refreshedAt: evidencePack.refreshedAt,
    acquisitionProfile: evidencePack.acquisition?.profile || evidencePack.acquisitionProfile || DISCOVERY_ACQUISITION_PROFILES.STANDARD,
    acquisition: cloneValue(evidencePack.acquisition || {}),
    ...(evidencePack.acceptedAt ? { acceptedAt: evidencePack.acceptedAt } : {}),
    ...(evidencePack.acceptedBy ? { acceptedBy: evidencePack.acceptedBy } : {}),
    inputSummary: {
      keys: Object.keys(evidencePack.inputs || {}),
      count: Object.keys(evidencePack.inputs || {}).length,
    },
    evidenceSummary: {
      keys: Object.keys(evidencePack.evidence || {}),
      count: Object.keys(evidencePack.evidence || {}).length,
    },
    summarySummary: {
      keys: Object.keys(evidencePack.summaries || {}),
      count: Object.keys(evidencePack.summaries || {}).length,
    },
    scopedViewSummary: {
      keys: Object.keys(getCanonicalScopedViews(evidencePack)),
      count: Object.keys(getCanonicalScopedViews(evidencePack)).length,
    },
    lineageSummary: {
      sourceCount: Array.isArray(evidencePack.lineage?.sources) ? evidencePack.lineage.sources.length : 0,
      builderMode: evidencePack.lineage?.builder?.mode || '',
    },
    sourceRegistrySummary: {
      count: Array.isArray(evidencePack.sourceRegistry) ? evidencePack.sourceRegistry.length : 0,
      sourceTypes: Array.isArray(evidencePack.sourceRegistry)
        ? Array.from(new Set(evidencePack.sourceRegistry.map((source) => source.sourceType).filter(Boolean)))
        : [],
    },
    evidenceObjectSummary: buildDiscoveryEvidenceReviewSummary(
      Array.isArray(evidencePack.evidenceObjects) ? evidencePack.evidenceObjects : [],
    ),
    discoveryHealth: cloneValue(evidencePack.discoveryHealth || evidencePack.acquisition?.discoveryHealth || {}),
    acquisitionEffectiveness: cloneValue(
      evidencePack.acquisitionEffectiveness || evidencePack.acquisition?.effectiveness || {},
    ),
    ...(evidencePack.resetSummary ? { resetSummary: cloneValue(evidencePack.resetSummary) } : {}),
  },
  mutation: {
    runtimePath: DISCOVERY_EVIDENCE_PACK_PATH,
    operation: RUNTIME_PATH_REGISTRY_OPERATIONS.WRITE,
    previousValue: previousEvidencePack,
    value: cloneValue(evidencePack),
  },
})

const SECTION_EVIDENCE_SOURCE_TYPE = 'SECTION_UPLOADED_DOCUMENT'
const SECTION_EVIDENCE_ACQUISITION_METHOD = 'SECTION_DOCUMENT_INGESTION'
const SECTION_EVIDENCE_ASSET_TYPE = 'SECTION_SUPPORTING_FILE'
const SECTION_EVIDENCE_SNIPPET_MAX_LENGTH = 120

const hashSectionEvidenceValue = (value) =>
  crypto.createHash('sha256').update(stableStringify(value)).digest('hex').slice(0, 16)

const normalizeSectionEvidenceReviewStatus = (value) => {
  const normalized = normalizeToken(value)
  return Object.values(DISCOVERY_EVIDENCE_REVIEW_STATUSES).includes(normalized)
    ? normalized
    : DISCOVERY_EVIDENCE_REVIEW_STATUSES.PENDING
}

const buildSectionEvidenceSnippet = (value) => {
  const normalized = String(value || '').replace(/\s+/g, ' ').trim()
  if (!normalized) return ''
  const withoutSourcePrefix = normalized
    .replace(/^Document\s+[^:]{1,80}:\s*/i, '')
    .replace(/^Website\s+[^:]{1,80}:\s*/i, '')
    .trim()
  const snippet = withoutSourcePrefix || normalized
  return snippet.length > SECTION_EVIDENCE_SNIPPET_MAX_LENGTH
    ? `${snippet.slice(0, SECTION_EVIDENCE_SNIPPET_MAX_LENGTH - 3).trim()}...`
    : snippet
}

const buildSectionEvidenceReviewSummary = (evidenceObjects = []) => {
  const summary = buildDiscoveryEvidenceReviewSummary(Array.isArray(evidenceObjects) ? evidenceObjects : [])
  return {
    evidenceObjectCount: summary.evidenceObjectCount,
    acceptedEvidenceObjectCount: summary.acceptedEvidenceCount,
    pendingEvidenceObjectCount: summary.pendingReviewCount,
    rejectedEvidenceObjectCount: summary.rejectedEvidenceCount,
  }
}

const buildSectionEvidenceStatus = (summary) => {
  if (!summary || summary.evidenceObjectCount === 0) return 'EMPTY'
  if (summary.pendingEvidenceObjectCount > 0) return 'PENDING_REVIEW'
  if (summary.acceptedEvidenceObjectCount > 0) return 'ACCEPTED'
  if (summary.rejectedEvidenceObjectCount > 0) return 'REJECTED'
  return 'PENDING_REVIEW'
}

const buildDocumentExtractionMetadataProjection = (document = {}) => ({
  ...(Number.isFinite(Number(document?.ocrPageCount)) ? { ocrPageCount: Number(document.ocrPageCount) } : {}),
  ...(Number.isFinite(Number(document?.ocrPagesProcessed)) ? { ocrPagesProcessed: Number(document.ocrPagesProcessed) } : {}),
  ...(document?.ocrPageLimitReached ? { ocrPageLimitReached: true } : {}),
  ...(Number.isFinite(Number(document?.slideCount)) ? { slideCount: Number(document.slideCount) } : {}),
  ...(Number.isFinite(Number(document?.slidesProcessed)) ? { slidesProcessed: Number(document.slidesProcessed) } : {}),
  ...(document?.slideLimitReached ? { slideLimitReached: true } : {}),
  ...(Number.isFinite(Number(document?.slidesWithImages)) ? { slidesWithImages: Number(document.slidesWithImages) } : {}),
  ...(Number.isFinite(Number(document?.slidesWithCharts)) ? { slidesWithCharts: Number(document.slidesWithCharts) } : {}),
  ...(Number.isFinite(Number(document?.slidesPotentiallyMissingText))
    ? { slidesPotentiallyMissingText: Number(document.slidesPotentiallyMissingText) }
    : {}),
  ...(document?.speakerNotesIncluded ? { speakerNotesIncluded: true } : {}),
})

const buildSectionEvidenceProjection = ({
  additionalEvidence = {},
  evidenceObjects = [],
} = {}) => {
  const documents = Array.isArray(additionalEvidence.documents) ? additionalEvidence.documents : []
  const summary = buildSectionEvidenceReviewSummary(evidenceObjects)

  return {
    status: additionalEvidence.status || buildSectionEvidenceStatus(summary),
    updatedAt: additionalEvidence.updatedAt || '',
    updatedBy: additionalEvidence.updatedBy || '',
    documentCount: Number.isFinite(Number(additionalEvidence.documentCount))
      ? Number(additionalEvidence.documentCount)
      : documents.length,
    evidenceObjectCount: summary.evidenceObjectCount,
    acceptedEvidenceObjectCount: summary.acceptedEvidenceObjectCount,
    pendingEvidenceObjectCount: summary.pendingEvidenceObjectCount,
    rejectedEvidenceObjectCount: summary.rejectedEvidenceObjectCount,
    documents: documents.map((document) => ({
      sectionDocumentId: String(document?.sectionDocumentId || document?.sourceId || '').trim(),
      sourceId: String(document?.sourceId || document?.sectionDocumentId || '').trim(),
      fileName: String(document?.fileName || '').trim(),
      fileType: String(document?.fileType || document?.documentType || '').trim(),
      mimeType: String(document?.mimeType || '').trim(),
      sizeBytes: Number.isFinite(Number(document?.sizeBytes)) ? Number(document.sizeBytes) : 0,
      uploadedAt: String(document?.uploadedAt || '').trim(),
      uploadedBy: String(document?.uploadedBy || '').trim(),
      status: String(document?.status || document?.documentStatus || 'PROCESSED').trim().toUpperCase(),
      ingestionMode: String(document?.ingestionMode || '').trim().toUpperCase(),
      extractionMethod: String(document?.extractionMethod || '').trim(),
      adapter: String(document?.adapter || '').trim(),
      ...buildDocumentExtractionMetadataProjection(document),
      evidenceObjectsGenerated: Number.isFinite(Number(document?.evidenceObjectsGenerated))
        ? Number(document.evidenceObjectsGenerated)
        : 0,
    })).filter((document) => document.sectionDocumentId || document.fileName),
    evidenceObjects: (Array.isArray(evidenceObjects) ? evidenceObjects : []).map((evidenceObject) => ({
      evidenceObjectId: String(evidenceObject?.evidenceObjectId || '').trim(),
      sectionKey: String(evidenceObject?.sectionKey || '').trim(),
      runtimePath: String(evidenceObject?.runtimePath || '').trim(),
      sourceId: String(evidenceObject?.sourceId || '').trim(),
      sourceType: String(evidenceObject?.sourceType || SECTION_EVIDENCE_SOURCE_TYPE).trim(),
      category: String(evidenceObject?.category || 'Section Evidence').trim(),
      coverageArea: String(evidenceObject?.coverageArea || evidenceObject?.category || 'Section Evidence').trim(),
      reviewStatus: normalizeSectionEvidenceReviewStatus(evidenceObject?.reviewStatus),
      sourceFileName: String(evidenceObject?.sourceFileName || '').trim(),
      snippet: buildSectionEvidenceSnippet(evidenceObject?.extractedFact),
      createdAt: String(evidenceObject?.createdAt || '').trim(),
      acceptedBy: String(evidenceObject?.acceptedBy || '').trim(),
      acceptanceTimestamp: String(evidenceObject?.acceptanceTimestamp || '').trim(),
      rejectedBy: String(evidenceObject?.rejectedBy || '').trim(),
      rejectionTimestamp: String(evidenceObject?.rejectionTimestamp || '').trim(),
    })).filter((evidenceObject) => evidenceObject.evidenceObjectId),
  }
}

const buildSectionAdditionalEvidence = ({
  actorUserId,
  documents = [],
  evidenceObjects = [],
  updatedAt,
} = {}) => {
  const summary = buildSectionEvidenceReviewSummary(evidenceObjects)
  return {
    status: buildSectionEvidenceStatus(summary),
    updatedAt,
    updatedBy: toIdString(actorUserId),
    documentCount: documents.length,
    ...summary,
    documents,
  }
}

const buildSectionGsilContext = ({
  evidenceObjects = [],
  reviewedAt,
} = {}) => {
  const acceptedEvidenceObjects = (Array.isArray(evidenceObjects) ? evidenceObjects : [])
    .filter((evidenceObject) =>
      normalizeSectionEvidenceReviewStatus(evidenceObject?.reviewStatus) === DISCOVERY_EVIDENCE_REVIEW_STATUSES.ACCEPTED,
    )
  const sourceRefs = acceptedEvidenceObjects
    .map((evidenceObject) => String(evidenceObject?.evidenceObjectId || evidenceObject?.lineageRef || evidenceObject?.sourceId || '').trim())
    .filter(Boolean)
  const sectionEvidenceSummary = acceptedEvidenceObjects
    .map((evidenceObject) => String(evidenceObject?.extractedFact || '').trim().replace(/\s+/g, ' '))
    .filter(Boolean)
    .join(' ')

  return {
    sectionEvidenceSummary,
    acceptedEvidenceObjectIds: acceptedEvidenceObjects
      .map((evidenceObject) => String(evidenceObject?.evidenceObjectId || '').trim())
      .filter(Boolean),
    sourceRefs,
    evidenceHash: hashSectionInput({
      acceptedEvidenceObjectIds: sourceRefs,
      sectionEvidenceSummary,
    }),
    updatedAt: reviewedAt || '',
  }
}

const sectionDocumentBindingMismatch = () => buildMutationError({ status: 409, code: 'CONFLICT',
  message: 'The extracted files could not be matched to this section upload.', reason: 'SECTION_DOCUMENT_BINDING_MISMATCH' })

const stagedSectionIds = (documentSources, rows, previousSection) => {
  if (!documentSources?.some(doc => doc.uploadId)) return null
  if (documentSources.length !== rows.length) throw sectionDocumentBindingMismatch()
  const ids = new Set()
  for (const [index, doc] of documentSources.entries()) {
    const row = rows[index]
    const digest = stagedDocumentDigest(doc)
    if (!digest) throw sectionDocumentBindingMismatch()
    const sectionId = sectionDocumentIdForUpload(doc.uploadId)
    const hash = `sha256:${digest}`
    if (!sectionId || ids.has(sectionId) || row?.fileName !== doc.fileName || row.sizeBytes !== doc.sizeBytes
      || row.mimeType !== doc.mimeType.trim().toLowerCase().split(';')[0] || row.documentHash !== hash
      || row.documentId !== row.sourceId || row.sourceId !== uploadedDocumentSourceId(doc.fileName, hash, index)) throw sectionDocumentBindingMismatch()
    ids.add(sectionId)
  }
  const previousDocuments = previousSection?.additionalEvidence?.documents
  if ((Array.isArray(previousDocuments) && previousDocuments.some(row => ids.has(row?.sectionDocumentId) || ids.has(row?.sourceId)))
    || (Array.isArray(previousSection?.evidenceObjects) && previousSection.evidenceObjects.some(row => ids.has(row?.sourceId)))) {
    throw sectionDocumentBindingMismatch()
  }
  return [...ids]
}

export const transformSectionDocumentAcquisition = ({
  acquisition,
  documentSources,
  previousSection,
  actorUserId,
  capturedAt,
  runtimePath,
  sectionKey,
  stateSectionKey,
} = {}) => {
  const sourceIdMap = new Map()
  const registry = Array.isArray(acquisition?.sourceRegistry) ? acquisition.sourceRegistry : []
  const sectionIds = stagedSectionIds(documentSources, registry, previousSection)
  const documents = registry
    .map((source, index) => {
      const previousSourceId = String(source?.sourceId || '').trim()
      if (sectionIds && sourceIdMap.has(previousSourceId)) throw sectionDocumentBindingMismatch()
      const sectionDocumentId = sectionIds?.[index] ?? `section_document_${hashSectionEvidenceValue({
        capturedAt,
        fileName: source?.fileName,
        index,
        previousSourceId,
        runtimePath,
        sectionKey,
        stateSectionKey,
      })}`
      sourceIdMap.set(previousSourceId, sectionDocumentId)

      return {
        sectionDocumentId,
        sourceId: sectionDocumentId,
        fileName: String(source?.fileName || '').trim(),
        fileType: String(source?.documentType || '').trim(),
        mimeType: String(source?.mimeType || '').trim(),
        sizeBytes: Number.isFinite(Number(source?.sizeBytes)) ? Number(source.sizeBytes) : 0,
        uploadedAt: capturedAt,
        uploadedBy: toIdString(actorUserId),
        status: 'PROCESSED',
        ingestionMode: String(source?.ingestionMode || 'TEXT_NATIVE').trim().toUpperCase(),
        extractionMethod: String(source?.extractionMethod || '').trim(),
        adapter: String(source?.adapter || '').trim(),
        ...buildDocumentExtractionMetadataProjection(source),
        evidenceObjectsGenerated: Number.isFinite(Number(source?.evidenceObjectsGenerated))
          ? Number(source.evidenceObjectsGenerated)
          : 0,
      }
    })

  const evidenceObjects = (Array.isArray(acquisition?.evidenceObjects) ? acquisition.evidenceObjects : [])
    .map((evidenceObject, index) => {
      const previousEvidenceObjectId = String(evidenceObject?.evidenceObjectId || '').trim()
      const previousSourceId = String(evidenceObject?.sourceId || '').trim()
      if (sectionIds && !sourceIdMap.has(previousSourceId)) throw sectionDocumentBindingMismatch()
      const sourceId = sourceIdMap.get(previousSourceId) || previousSourceId
      const evidenceObjectId = `section_evidence_${hashSectionEvidenceValue({
        capturedAt,
        index,
        previousEvidenceObjectId,
        runtimePath,
        sectionKey,
        sourceId,
      })}`

      return {
        ...evidenceObject,
        evidenceObjectId,
        sectionKey,
        runtimePath,
        sourceId,
        sourceType: SECTION_EVIDENCE_SOURCE_TYPE,
        acquisitionMethod: SECTION_EVIDENCE_ACQUISITION_METHOD,
        reviewStatus: DISCOVERY_EVIDENCE_REVIEW_STATUSES.PENDING,
        acceptedBy: '',
        acceptanceTimestamp: '',
        rejectedBy: '',
        rejectionTimestamp: '',
        auditRef: '',
        lineageRef: `lineage:${sourceId}:${evidenceObjectId}`,
        acquisitionProfile: '',
        documentAssetType: SECTION_EVIDENCE_ASSET_TYPE,
        sourceFileName: String(evidenceObject?.sourceFileName || '').trim(),
      }
    })

  return { documents, evidenceObjects }
}

const buildSectionEvidenceMutationResponse = ({
  runtimeInstance,
  target,
  previousSectionEvidence,
  sectionEvidence,
}) => ({
  runtimeInstance: {
    id: toIdString(runtimeInstance._id),
    runtimeInstanceKey: runtimeInstance.runtimeInstanceKey,
    runtimeType: runtimeInstance.runtimeType,
    status: runtimeInstance.status,
    executionStatus: runtimeInstance.executionStatus,
    updatedAt: runtimeInstance.updatedAt instanceof Date
      ? runtimeInstance.updatedAt.toISOString()
      : runtimeInstance.updatedAt,
  },
  section: {
    sectionKey: target.sectionKey,
    stateSectionKey: target.stateSectionKey,
    runtimePath: target.runtimePath,
    sectionEvidence,
    previousSectionEvidence,
  },
  mutation: {
    runtimePath: target.runtimePath,
    operation: RUNTIME_PATH_REGISTRY_OPERATIONS.WRITE,
    previousValue: previousSectionEvidence,
    value: sectionEvidence,
  },
})

const hasSectionGeneratedOrAcceptedTruth = (sectionObject) => Boolean(
  String(getRuntimeSectionGenerated(sectionObject)?.content ?? '').trim()
  || String(getRuntimeSectionAccepted(sectionObject)?.content ?? '').trim(),
)

const applyAcceptedSectionEvidenceInvalidation = ({
  actorUserId,
  invalidatedAt,
  nextSection,
  nextSectionEvidenceHash = '',
  previousSectionEvidenceHash = '',
  sectionObject,
} = {}) => {
  if (!hasSectionGeneratedOrAcceptedTruth(sectionObject)) return nextSection

  return {
    ...nextSection,
    review: {
      ...(nextSection.review || {}),
      invalidatedAt,
      invalidationReason: 'SECTION_EVIDENCE_CHANGED',
    },
    state: {
      ...(nextSection.state || {}),
      needsRegeneration: true,
      sectionEvidenceInvalidatedAt: invalidatedAt,
      sectionEvidenceInvalidatedBy: toIdString(actorUserId),
      acceptedInvalidatedAt: getRuntimeSectionAccepted(sectionObject) ? invalidatedAt : nextSection.state?.acceptedInvalidatedAt,
      acceptedInvalidationReason: getRuntimeSectionAccepted(sectionObject)
        ? 'SECTION_EVIDENCE_CHANGED'
        : nextSection.state?.acceptedInvalidationReason,
    },
    lineage: {
      ...(nextSection.lineage || {}),
      sectionEvidenceInvalidatedAt: invalidatedAt,
      sectionEvidenceInvalidatedBy: toIdString(actorUserId),
      sectionEvidenceInvalidationReason: 'SECTION_EVIDENCE_CHANGED',
    },
    intelligence: {
      ...(nextSection.intelligence || {}),
      invalidation: {
        reason: 'SECTION_EVIDENCE_CHANGED',
        invalidatedAt,
        invalidatedBy: toIdString(actorUserId),
        previousSectionEvidenceHash,
        nextSectionEvidenceHash,
      },
    },
  }
}

const getValueAtPath = (source, pathParts) => {
  let cursor = source
  for (const part of pathParts) {
    if (
      cursor === null
      || cursor === undefined
      || typeof cursor !== 'object'
      || !Object.prototype.hasOwnProperty.call(cursor, part)
    ) {
      return undefined
    }
    cursor = cursor[part]
  }
  return cursor
}

const assertSafeRuntimePathParts = (runtimePath) => {
  const pathParts = normalizeRuntimePath(runtimePath).split('.').filter(Boolean)

  if (
    pathParts.length < 3
    || pathParts[0] !== 'framework_state'
    || pathParts[1] !== 'sections'
  ) {
    throw buildMutationError({
      status: 422,
      code: 'VALIDATION_FAILED',
      message: 'Runtime mutation path is outside the Sprint 1 writable section scope.',
      reason: RUNTIME_INSTANCE_ERROR_REASONS.RUNTIME_MUTATION_FORBIDDEN_PATH,
      details: { runtimePath, allowedScope: SECTION_WRITE_SCOPE },
    })
  }

  const unsafeSegment = pathParts.find((part) => FORBIDDEN_PATH_SEGMENTS.has(part))
  if (unsafeSegment) {
    throw buildMutationError({
      status: 422,
      code: 'VALIDATION_FAILED',
      message: 'Runtime mutation path contains an unsafe segment.',
      reason: RUNTIME_INSTANCE_ERROR_REASONS.RUNTIME_MUTATION_INVALID_PATH,
      details: { runtimePath, unsafeSegment },
    })
  }

  return pathParts
}

const hasRuntimeSnapshotValue = (value) => {
  if (value === null || value === undefined) return false
  if (typeof value === 'string') return value.trim().length > 0
  if (Array.isArray(value)) return value.length > 0
  if (isPlainObject(value)) return Object.keys(value).length > 0
  return true
}

const getSectionRootWriteTarget = ({ frameworkState, leafKey, runtimePath }) => {
  const sections = isPlainObject(frameworkState?.sections) ? frameworkState.sections : {}
  if (Object.prototype.hasOwnProperty.call(sections, leafKey)) {
    return {
      previousRawValue: sections[leafKey],
      previousStateKey: leafKey,
    }
  }

  const normalizedRuntimePath = normalizeRuntimePath(runtimePath)
  const legacyEntry = Object.entries(sections).find(([candidateKey, candidateValue]) => {
    if (candidateKey === leafKey || !isRuntimeSectionObject(candidateValue)) return false
    const candidateRuntimePath = normalizeRuntimePath(candidateValue?.lineage?.runtimePath)
    return candidateRuntimePath && candidateRuntimePath === normalizedRuntimePath
  })

  if (legacyEntry) {
    return {
      previousRawValue: legacyEntry[1],
      previousStateKey: legacyEntry[0],
    }
  }

  return {
    previousRawValue: undefined,
    previousStateKey: leafKey,
  }
}

const buildSectionRootWriteValue = ({
  previousRawValue,
  runtimePath,
  sectionKey,
  value,
}) => {
  const sectionObject = normalizeRuntimeSectionObject({
    value: previousRawValue,
    sectionKey,
    runtimePath,
  })
  const nextInput = cloneValue(value)
  const previousInput = getRuntimeSectionInput(previousRawValue)
  const previousGenerated = getRuntimeSectionGenerated(sectionObject)
  const previousAccepted = getRuntimeSectionAccepted(sectionObject)
  const inputChanged = hashSectionInput(previousInput) !== hashSectionInput(nextInput)
  const hasGeneratedSnapshot = hasRuntimeSnapshotValue(previousGenerated)
  const hasAcceptedSnapshot = hasRuntimeSnapshotValue(previousAccepted)

  if (!inputChanged || (!hasGeneratedSnapshot && !hasAcceptedSnapshot)) {
    return {
      ...sectionObject,
      input: nextInput,
    }
  }

  const invalidatedAt = new Date().toISOString()
  const existingRevisions = getRuntimeSectionRevisions(sectionObject)
  const nextRevisions = [
    ...existingRevisions,
    buildRuntimeSectionRevision({
      ...(hasGeneratedSnapshot ? { generated: previousGenerated } : {}),
      ...(hasAcceptedSnapshot ? { accepted: previousAccepted } : {}),
      reason: 'SECTION_INPUT_CHANGED',
      revisionNumber: existingRevisions.length + 1,
      replacedAt: invalidatedAt,
    }),
  ]

  return {
    ...sectionObject,
    input: nextInput,
    generated: null,
    accepted: null,
    revisions: nextRevisions,
    review: {
      ...(sectionObject.review || {}),
      status: 'PENDING_REVIEW',
      invalidatedAt,
      invalidationReason: 'SECTION_INPUT_CHANGED',
    },
    state: {
      ...(sectionObject.state || {}),
      status: RUNTIME_SECTION_STATES.DRAFT,
      revisionCount: nextRevisions.length,
      inputHash: hashSectionInput(nextInput),
      invalidatedAt,
      invalidationReason: 'SECTION_INPUT_CHANGED',
      ...(hasGeneratedSnapshot ? { generatedInvalidatedAt: invalidatedAt } : {}),
      ...(hasAcceptedSnapshot ? { acceptedInvalidatedAt: invalidatedAt } : {}),
    },
    lineage: {
      ...(sectionObject.lineage || {}),
      sectionKey,
      runtimePath,
      inputHash: hashSectionInput(nextInput),
      invalidatedAt,
      invalidationReason: 'SECTION_INPUT_CHANGED',
    },
    intelligence: {
      ...restoreSectionInsightDisplay({ intelligence: sectionObject.intelligence || {}, generated: previousGenerated }),
      invalidation: {
        reason: 'SECTION_INPUT_CHANGED',
        invalidatedAt,
        archivedRevisionNumber: nextRevisions.length,
      },
    },
  }
}

const setValueAtPath = ({ frameworkState, runtimePath, value }) => {
  const pathParts = assertSafeRuntimePathParts(runtimePath)
  const mutableState = cloneValue(frameworkState || {})
  let cursor = mutableState

  pathParts.slice(1, -1).forEach((part) => {
    if (!cursor[part] || typeof cursor[part] !== 'object' || Array.isArray(cursor[part])) {
      cursor[part] = {}
    }
    cursor = cursor[part]
  })

  const leafKey = pathParts[pathParts.length - 1]
  const isSectionRootWrite = pathParts.length === 3
  const sectionRootTarget = isSectionRootWrite
    ? getSectionRootWriteTarget({
        frameworkState: frameworkState || {},
        leafKey,
        runtimePath,
      })
    : null
  const previousRawValue = isSectionRootWrite
    ? sectionRootTarget.previousRawValue
    : getValueAtPath({ framework_state: frameworkState || {} }, pathParts)
  const nextValue = isSectionRootWrite
    ? buildSectionRootWriteValue({
        previousRawValue,
        runtimePath,
        sectionKey: leafKey,
        value,
      })
    : value

  if (isSectionRootWrite && sectionRootTarget.previousStateKey && sectionRootTarget.previousStateKey !== leafKey) {
    delete cursor[sectionRootTarget.previousStateKey]
  }
  cursor[leafKey] = nextValue

  return {
    nextFrameworkState: mutableState,
    previousValue: cloneValue(isSectionRootWrite ? getRuntimeSectionInput(previousRawValue) : previousRawValue),
  }
}

const invalidateSectionMutationEvidence = ({ nextFrameworkState, runtimePath }) =>
  invalidateRuntimeSectionEvidence({ frameworkState: nextFrameworkState, runtimePath })

const normalizeDiscoveryWebsiteSources = (values = []) => {
  const candidateValues = Array.isArray(values) ? values : []
  const seenWebsiteSources = new Set()

  return candidateValues.reduce((websiteSources, value) => {
    const rawValue = String(value ?? '').trim()
    if (!rawValue) return websiteSources

    let normalizedUrl
    try {
      normalizedUrl = normalizeDiscoveryWebsiteUrl(rawValue, {
        fieldLabel: 'Website source',
        requireHttps: true,
      })
    } catch (err) {
      throw buildMutationError({
        status: 422,
        code: 'VALIDATION_FAILED',
        message: err?.message || 'Website source must be a valid https URL.',
        reason: RUNTIME_INSTANCE_ERROR_REASONS.WEBSITE_ACQUISITION_FAILED,
        details: {
          websiteSource: rawValue,
          acquisitionStatus: 'FAILED_VALIDATION',
        },
      })
    }

    if (seenWebsiteSources.has(normalizedUrl)) return websiteSources
    seenWebsiteSources.add(normalizedUrl)
    return [...websiteSources, normalizedUrl]
  }, [])
}

export const normalizeDiscoveryInputs = (inputs = {}) => {
  const normalizedInputs = DISCOVERY_INPUT_KEYS.reduce((normalized, key) => {
    const value = String(inputs?.[key] ?? '').trim()
    if (value) normalized[key] = value
    return normalized
  }, {})
  const explicitWebsiteSources = normalizeDiscoveryWebsiteSources(inputs?.[DISCOVERY_WEBSITE_SOURCE_INPUT_KEY])
  if (explicitWebsiteSources.length > 0) {
    normalizedInputs[DISCOVERY_WEBSITE_SOURCE_INPUT_KEY] = explicitWebsiteSources
    normalizedInputs.companyWebsite = explicitWebsiteSources[0]
  }

  return {
    explicitWebsiteSources,
    normalizedInputs,
  }
}

export const webResearchBriefHash = inputs => hashDiscoveryValue(normalizeDiscoveryInputs(inputs).normalizedInputs)
export const webResearchContributionHash = ({ phase, contribution }) => hashDiscoveryValue({ phase, contribution })

export const planDiscoveryAcquisition = ({ inputs, acquisitionProfile, previousEvidencePack, customerSuppliedResearch } = {}) => {
  const { explicitWebsiteSources, normalizedInputs } = normalizeDiscoveryInputs(
    customerSuppliedResearch !== undefined ? previousEvidencePack?.inputs || {} : inputs)
  const profile = normalizeDiscoveryAcquisitionProfile({ acquisitionProfile, previousEvidencePack })
  const missingInputKeys = REQUIRED_DISCOVERY_INPUT_KEYS.filter(key => !normalizedInputs[key])
  return { normalizedInputs, profile, missingInputKeys, inputComplete: missingInputKeys.length === 0,
    websiteSources: customerSuppliedResearch !== undefined ? []
      : profile === DISCOVERY_ACQUISITION_PROFILES.ENHANCED && explicitWebsiteSources.length === 0
      ? [normalizedInputs.companyWebsite].filter(Boolean) : explicitWebsiteSources }
}

const buildFailedWebsiteSource = ({
  acquisitionProfile,
  capturedAt,
  error,
  websiteUrl,
} = {}) => {
  const normalizedUrl = String(websiteUrl || '').trim()
  const sourceId = `website_failed_${hashDiscoveryValue({ normalizedUrl }).replace(/^sha256:/, '').slice(0, 12)}`
  const failureReason = String(error?.message || 'Website acquisition failed.').trim()
  const source = {
    sourceId,
    type: 'WEBSITE_ACQUISITION',
    sourceType: 'WEBSITE',
    label: 'Website Source',
    url: normalizedUrl,
    status: 'FAILED',
    capturedAt,
    acquisitionStatus: 'FAILED',
    acquisitionProfile,
    evidenceProduced: 0,
    lineageRef: `lineage:${sourceId}`,
    adapter: 'website-html-fetch-v1',
    pageCount: 1,
    failureReason,
    failureReasonCode: 'WEBSITE_ACQUISITION_FAILED',
  }

  return {
    source,
    sourceRegistryEntry: {
      sourceId,
      sourceType: 'WEBSITE',
      label: 'Website Source',
      status: 'FAILED',
      dateAdded: capturedAt,
      acquisitionStatus: 'FAILED',
      evidenceProduced: 0,
      evidenceObjectsGenerated: 0,
      acceptedEvidenceObjects: 0,
      rejectedEvidenceObjects: 0,
      pendingEvidenceObjects: 0,
      lastAcquisitionAt: capturedAt,
      lineageRef: `lineage:${sourceId}`,
      acquisitionProfile,
      url: normalizedUrl,
      failureReason,
      failureReasonCode: 'WEBSITE_ACQUISITION_FAILED',
    },
    evidenceObjects: [],
  }
}

const acquireSubmittedWebsiteSources = async ({
  acquisitionProfile,
  capturedAt,
  websiteSources = [],
  preAcquired,
  originalAcquisitions,
  acquisitionExecution,
} = {}) => {
  if (preAcquired !== undefined && !(preAcquired instanceof Map)) throw new Error('Recorded website material is invalid.')
  const acquisitionResults = {
    sources: [],
    sourceRegistry: [],
    evidenceObjects: [],
    acquiredSourceCount: 0,
    failedSourceCount: 0,
    itemOutcomes: [],
  }

  for (const websiteUrl of websiteSources) {
    let result
    const grant = acquisitionExecution?.websiteGrant
    if (grant) {
      if (!originalAcquisitions || preAcquired || websiteSources.length !== 1) throw new Error('Invalid single-use capture plan.')
      await dispatchWebsiteGrant(acquisitionExecution, websiteUrl)
    }
    try {
      const acquiredWebsite = preAcquired ? preAcquired.get(websiteUrl) : await acquireWebsiteDiscoveryEvidence({
        ...(grant ? { exactWebsiteUrl: grant.url } : {}),
        acquisitionProfile,
        acquiredAt: capturedAt,
        websiteUrl,
        recordSourceCapture: true,
        ...(originalAcquisitions ? { retainOriginalBytes: true } : {}),
        ...(originalAcquisitions ? { acquisitionIdentity: { runId: acquisitionExecution.runId,
          attemptId: acquisitionExecution.executionAttemptId, inputIndex: acquisitionResults.itemOutcomes.length } } : {}),
      })
      if (originalAcquisitions) originalAcquisitions.push(acquiredWebsite)
      result = {
        source: acquiredWebsite.source,
        sourceRegistryEntry: acquiredWebsite.sourceRegistryEntry,
        evidenceObjects: acquiredWebsite.evidenceObjects,
      }
      acquisitionResults.acquiredSourceCount += 1
    } catch (err) {
      if (grant) throw err
      result = buildFailedWebsiteSource({
        acquisitionProfile,
        capturedAt,
        error: err,
        websiteUrl,
      })
      acquisitionResults.failedSourceCount += 1
    }

    if (result.source) acquisitionResults.sources.push(result.source)
    if (result.sourceRegistryEntry) acquisitionResults.sourceRegistry.push(result.sourceRegistryEntry)
    if (Array.isArray(result.evidenceObjects)) {
      acquisitionResults.evidenceObjects.push(...result.evidenceObjects)
    }
    acquisitionResults.itemOutcomes.push({
      inputIndex: acquisitionResults.itemOutcomes.length,
      status: result.source.status === 'ACQUIRED' ? 'SUCCEEDED' : 'FAILED',
      sourceId: result.source.sourceId,
      evidenceObjectCount: result.evidenceObjects?.length || 0,
      ...(result.source.status === 'FAILED' ? { reason: 'WEBSITE_ACQUISITION_FAILED' } : {}),
    })
  }

  return acquisitionResults
}

const buildWebsiteAcquisitionFailureDetails = (sourceRegistry = []) =>
  sourceRegistry
    .filter((source) => String(source?.acquisitionStatus || source?.status || '').trim().toUpperCase() === 'FAILED')
    .map((source) => ({
      url: String(source?.url || '').trim(),
      failureReasonCode: String(source?.failureReasonCode || 'WEBSITE_ACQUISITION_FAILED').trim(),
      failureReason: String(source?.failureReason || 'Website acquisition failed.').trim(),
    }))

// Only builder rejection sites use this: extraction facts are not a saved result.
// Project safe fields rather than returning document hashes, object IDs or content.
const buildAcquisitionErrorOutcomes = (websiteItems = [], documentItems = [], briefComplete) => ({
  contractVersion: 'acquisition-error-outcomes.v1',
  canonicalSaved: false,
  briefComplete,
  websiteItems,
  documentItems: documentItems.map(item => ({
    inputIndex: item.inputIndex,
    status: item.status,
    ...(item.sourceId ? { sourceId: item.sourceId } : {}),
    evidenceObjectCount: item.status === 'FAILED' ? 0 : item.evidenceObjectCount,
    ...(item.status === 'FAILED' ? { reason: readCustomerReportFailureReason(item.reason) } : {}),
  })),
})

const mergeDiscoveryEntriesByKey = (keyName, ...entryGroups) => {
  const entriesByKey = new Map()

  entryGroups.flat().forEach((entry) => {
    const entryKey = String(entry?.[keyName] || '').trim()
    if (!entryKey) return
    entriesByKey.set(entryKey, entry)
  })

  return Array.from(entriesByKey.values())
}

export const buildDiscoveryEvidencePack = async ({
  acquisitionProfile,
  actorUserId,
  documentSources,
  inputs,
  previousEvidencePack = {},
  reason = 'BUILD_EVIDENCE_PACK',
  runtimeInstance,
  controlledContext,
  acquisitionExecution,
  originalAcquisitions,
  customerSuppliedResearch,
  customerReportUrl,
  scopes,
}) => {
  if (acquisitionExecution?.websiteGrant) {
    assertWebsiteInputs(acquisitionExecution, inputs)
    if (runtimeInstance !== acquisitionExecution.runtime || String(actorUserId) !== String(acquisitionExecution.actorUserId)
      || acquisitionProfile !== 'STANDARD' || controlledContext || customerSuppliedResearch || customerReportUrl
      || documentSources?.length || !Array.isArray(originalAcquisitions) || originalAcquisitions.length)
      throw new Error('Invalid single-use capture plan.')
  }
  if (controlledContext !== undefined) {
    if (retainedInboundEmailMaterial(previousEvidencePack).sources.length) {
      throw buildMutationError({ status: 409, code: 'CONFLICT', reason: 'ACQUISITION_CONTINUITY_BLOCKED',
        message: 'Controlled capture cannot replace registered inbound email.' })
    }
    const controlled = assertResolvedControlledReplay(controlledContext)
    if (!acquisitionExecution?.runId || !acquisitionExecution?.executionAttemptId)
      throw buildMutationError({ status: 409, code: 'CONFLICT', reason: 'CONTROLLED_REPLAY_RUN_REQUIRED', message: 'Controlled capture requires its maintained Run.' })
    const profile = acquisitionProfile || 'STANDARD'
    if (!['STANDARD', 'ENHANCED'].includes(profile)) throw new Error('Controlled acquisition profile is invalid.')
    const refreshedAt = new Date().toISOString()
    const cached = acquisitionExecution.publicResearchCaptures?.get(controlled.descriptor.binding.fixture.sourceUrl)
    if (acquisitionExecution.publicResearchExecution && !cached)
      throw new Error('Public Research has no recorded original capture to save.')
    const produced = cached || buildResolvedControlledReplay({ context: controlled, acquisitionProfile: profile,
      runId: acquisitionExecution.runId, attemptId: acquisitionExecution.executionAttemptId, capturedAt: refreshedAt })
    const sources = [produced.source]
    const evidenceObjects = normalizeDiscoveryEvidenceObjects({ acquisitionProfile: profile, createdAt: refreshedAt,
      sources, sourceRegistry: [produced.sourceRegistryEntry], evidenceObjects: produced.evidenceObjects })
    const sourceRegistry = buildDiscoverySourceRegistry({ capturedAt: refreshedAt, sources,
      sourceRegistry: [produced.sourceRegistryEntry], evidenceObjects })
    const reviewSummary = buildDiscoveryEvidenceReviewSummary(evidenceObjects)
    const coverage = buildDiscoveryCoverageSummary({ evidenceObjectCount: evidenceObjects.length, evidenceReady: true,
      inputKeys: [], missingInputKeys: [], pendingReviewCount: reviewSummary.pendingReviewCount,
      rejectedEvidenceCount: 0, sourceCount: 1 })
    const contradictionReviewEpoch = acquisitionContradictionReviewEpoch(previousEvidencePack.contradictionReviewEpoch)
    const discoveryHealth = buildDiscoveryHealth({ contradictionReviewEpoch, runtimeInstanceId: toIdString(runtimeInstance?._id),
      acquisitionProfile: profile, coverage, evidenceObjects, lastAcquisitionDate: refreshedAt, sourceRegistry })
    const compact = { summary: 'Controlled synthetic fixture assertions captured for review; independently unverified.',
      confidence: 'SOURCE_ASSERTION', sourceRefs: sources.map(source => source.sourceId), refreshedAt, acquisitionProfile: profile }
    return { acquisitionProfile: profile, contradictionReviewEpoch, inputs: {}, inputComplete: true, evidenceReady: true,
      accepted: false, needsRefresh: false, refreshedAt, evidenceObjects, sourceRegistry, discoveryHealth,
      state: { status: 'EVIDENCE_READY', inputComplete: true, evidenceReady: true, accepted: false, needsRefresh: false,
        buildCompletedAt: refreshedAt, lastError: null, acquisitionProfile: profile },
      acquisition: { profile, status: 'EVIDENCE_READY', sourceRegistry, coverage, discoveryHealth, requestedAt: refreshedAt,
        completedAt: refreshedAt, controlledReplay: { contractVersion: 'controlled-acquisition-run.v1',
          sourceId: produced.source.sourceId, evidenceObjectIds: evidenceObjects.map(row => row.evidenceObjectId) } },
      evidence: { source: 'CONTROLLED_HTML_REPLAY', sourceRefs: compact.sourceRefs, sourceCount: 1,
        acquisitionProfile: profile, builtAt: refreshedAt, reviewSummary, coverage },
      summaries: { compact }, scoped_views: {}, discovery: {}, lineage: { sources,
        builder: { mode: 'CONTROLLED_SYNTHETIC_REPLAY', version: 'controlled-acquisition-planner.v1', adapter: 'controlled-html-replay-v1', acquisitionProfile: profile } },
      revisions: [...(previousEvidencePack.revisions || []), { revisionId: `controlled-${acquisitionExecution.runId}`, createdAt: refreshedAt,
        createdBy: toIdString(actorUserId), reason, evidenceHash: hashDiscoveryValue({ sourceRegistry, evidenceObjects }), acquisitionProfile: profile }] }
  }
  // Admitted material belongs to the successor basis, independently of how new
  // evidence is acquired. Validate all peers before separating acquisition rows.
  const hasOrigin = row => row && Object.hasOwn(row, 'postLockOrigin')
  const previousSources = previousEvidencePack.lineage?.sources || []
  const previousRegistry = previousEvidencePack.sourceRegistry || []
  const previousEvidence = previousEvidencePack.evidenceObjects || []
  assertPostLockOriginPairs({ sources: previousRegistry, evidenceObjects: previousEvidence })
  assertPostLockOriginPairs({ sources: previousSources, evidenceObjects: previousEvidence })
  const admittedSources = previousSources.filter(hasOrigin)
  const admittedRegistry = previousRegistry.filter(hasOrigin)
  const admittedEvidence = previousEvidence.filter(hasOrigin)
  if (admittedEvidence.some(item => previousEvidence.filter(row => row.evidenceObjectId === item.evidenceObjectId).length !== 1)) {
    throw postLockAdmissionError('POST_LOCK_ADMISSION_MATERIAL_INVALID')
  }
  const acquisitionPreviousPack = { ...previousEvidencePack,
    lineage: { ...previousEvidencePack.lineage, sources: previousSources.filter(row => !hasOrigin(row)) },
    sourceRegistry: previousRegistry.filter(row => !hasOrigin(row)),
    evidenceObjects: previousEvidence.filter(row => !hasOrigin(row)) }
  const contradictionReviewEpoch = acquisitionContradictionReviewEpoch(previousEvidencePack.contradictionReviewEpoch)
  const { normalizedInputs, profile, websiteSources, missingInputKeys, inputComplete } = planDiscoveryAcquisition({ inputs,
    acquisitionProfile, previousEvidencePack: acquisitionPreviousPack, customerSuppliedResearch })
  const profileConfig = DISCOVERY_ACQUISITION_PROFILE_CONFIG[profile]
  const inputEvidenceKeys = DISCOVERY_INPUT_KEYS.filter((key) => Boolean(normalizedInputs[key]))
  const inputKeys = [
    ...inputEvidenceKeys,
    ...(Array.isArray(normalizedInputs[DISCOVERY_WEBSITE_SOURCE_INPUT_KEY])
      && normalizedInputs[DISCOVERY_WEBSITE_SOURCE_INPUT_KEY].length > 0
      ? [DISCOVERY_WEBSITE_SOURCE_INPUT_KEY]
      : []),
  ]
  const refreshedAt = new Date().toISOString()
  const inputHash = hashDiscoveryValue(normalizedInputs)
  const frameworkPackage = await resolvePackageForAdvance(runtimeInstance?.packageId)
  const [uiContract, runtimePathRecords] = frameworkPackage
    ? await Promise.all([
        resolveUIContractForAdvance({ frameworkPackage, runtimeInstance }),
        resolveRuntimePathRecordsForAdvance({ frameworkPackage }),
      ])
    : [null, new Map()]
  const projectableSections = frameworkPackage
    ? buildProjectableSectionsForAdvance({ frameworkPackage, runtimePathRecords, uiContract })
    : []
  // Research Context guides acquisition; it is not original public evidence.
  const inbound = retainedInboundEmailMaterial(acquisitionPreviousPack)
  const inboundSourceIds = new Set(inbound.sources.map(source => source.sourceId))
  const inputSources = customerSuppliedResearch ? acquisitionPreviousPack.lineage.sources.filter(source =>
    !inboundSourceIds.has(source.sourceId) && !['WEBSITE', 'UPLOADED_DOCUMENT'].includes(source.sourceType || source.type))
    : acquisitionExecution?.publicResearchExecution ? [] : inputEvidenceKeys.map((key) => ({
    sourceId: `input_${key}`,
    type: key === 'companyWebsite' ? 'USER_PROVIDED_WEBSITE' : 'USER_PROVIDED_INPUT',
    fieldKey: key,
    ...(key === 'companyWebsite' ? { url: normalizedInputs[key] } : {}),
    valueHash: hashDiscoveryValue(normalizedInputs[key]),
    status: 'USER_PROVIDED',
    capturedAt: refreshedAt,
    acquisitionProfile: profile,
  }))
  const retainedInputIds = new Set(inputSources.map(source => source.sourceId))
  let inputEvidenceObjects = customerSuppliedResearch
    ? acquisitionPreviousPack.evidenceObjects.filter(item => retainedInputIds.has(item.sourceId)) : normalizeDiscoveryEvidenceObjects({
    acquisitionProfile: profile,
    createdAt: refreshedAt,
    evidenceObjects: buildDiscoveryEvidenceObjectsFromSources({
      acquisitionProfile: profile,
      createdAt: refreshedAt,
      inputs: normalizedInputs,
      sources: inputSources,
    }),
  })
  let submittedWebsiteAcquisition = {
    sources: [],
    sourceRegistry: [],
    evidenceObjects: [],
    acquiredSourceCount: 0,
    failedSourceCount: 0,
  }
  if (inputComplete && websiteSources.length > 0) {
    submittedWebsiteAcquisition = await acquireSubmittedWebsiteSources({
      acquisitionProfile: profile,
      capturedAt: refreshedAt,
      websiteSources,
      originalAcquisitions,
      acquisitionExecution,
      ...(acquisitionExecution?.publicResearchExecution ? { preAcquired: acquisitionExecution.publicResearchCaptures } : {}),
    })
  }
  let documentAcquisition = {
    sources: [],
    sourceRegistry: [],
    evidenceObjects: [],
  }
  if (documentSources !== undefined || customerReportUrl !== undefined) {
    try {
      let delivery
      if (customerReportUrl !== undefined) {
        if (!customerSuppliedResearch || !originalAcquisitions || !acquisitionExecution?.runId) throw new Error('Report URL requires its governed report acquisition.')
        const retrieved = await retrieveCustomerReportUrl({ url: customerReportUrl, runtime: runtimeInstance, actorUserId,
          assertCurrent: async () => {
            const current = await getRuntimeInstance({ scopes, runtimeInstanceId: toIdString(runtimeInstance._id || runtimeInstance.id),
              customerId: runtimeInstance.customerId, tenantId: runtimeInstance.tenantId,
              projection: '_id runtimeInstanceKey customerId tenantId runtimeType stateVersion updatedAt status executionStatus lockedAt framework_state.lock framework_state.lifecycle',
              maxTimeMS: 2000, metadataMaxTimeMS: 2000 })
            assertNoControlledReplayIsolation(current)
            assertRuntimeEditable(current)
            await assertFreshPublicResearchPermission({ runtime: current, actorUserId, scopes, permission: 'VMF_UPDATE' })
            return current
          } })
        documentSources = [retrieved.document]
        delivery = retrieved.delivery
      }
      documentAcquisition = await ingestUploadedDocumentDiscoveryEvidence({
        acquisitionProfile: profile,
        capturedAt: refreshedAt,
        documentSources,
        batchOutcomes: true,
        ...(originalAcquisitions ? { retainOriginalBytes: true, acquisitionIdentity: {
          runId: acquisitionExecution.runId, attemptId: acquisitionExecution.executionAttemptId } } : {}),
        ...(customerSuppliedResearch ? { customerSuppliedResearch: {
          declaration: customerSuppliedResearch, suppliedBy: String(actorUserId),
          ...(delivery ? { delivery } : {}),
        } } : {}),
      })
      if (originalAcquisitions) originalAcquisitions.push(...readAcquiredDocumentMaterials(documentAcquisition))
    } catch (err) {
      const documentFailures = err?.itemOutcomes || (customerReportUrl !== undefined ? [{ inputIndex: 0,
        status: 'FAILED', reason: /^[A-Z_]{1,50}$/.test(err?.details?.reason || '') ? `REPORT_URL_${err.details.reason}` : 'CUSTOMER_REPORT_URL_UNAVAILABLE',
        message: 'The report URL did not produce a retained original. Inspect the recorded Run before retrying.' }] : undefined)
      throw buildMutationError({
        status: 422,
        code: 'VALIDATION_FAILED',
        message: 'Document ingestion could not produce governed evidence.',
        reason: RUNTIME_INSTANCE_ERROR_REASONS.DOCUMENT_INGESTION_FAILED,
        details: {
          acquisitionProfile: profile,
          acquisitionStatus: 'FAILED',
          acquisitionError: err?.message || 'Document ingestion failed.',
          ...(documentFailures ? { documentItemOutcomes: documentFailures } : {}),
          ...(customerReportUrl !== undefined ? { reportUrlReason: err?.details?.reason || 'REPORT_UNAVAILABLE' } : {}),
          acquisitionOutcomes: buildAcquisitionErrorOutcomes(submittedWebsiteAcquisition.itemOutcomes, documentFailures, inputComplete),
        },
      })
    }
  }
  const documentItems = documentAcquisition.itemOutcomes || []
  const freshDocumentSuccess = documentItems.some(item => item.status === 'SUCCEEDED')
  const freshWebsiteSuccess = submittedWebsiteAcquisition.acquiredSourceCount > 0
  const failureDetails = {
    acquisitionProfile: profile, acquisitionStatus: 'FAILED',
    websiteSourceFailures: buildWebsiteAcquisitionFailureDetails(submittedWebsiteAcquisition.sourceRegistry),
    ...(documentItems.length ? { documentItemOutcomes: documentItems } : {}),
    acquisitionOutcomes: buildAcquisitionErrorOutcomes(submittedWebsiteAcquisition.itemOutcomes, documentItems, inputComplete),
  }
  let websiteMaterial
  try {
    websiteMaterial = reconcileWebsiteMaterial({ previousEvidencePack: acquisitionPreviousPack, fresh: submittedWebsiteAcquisition })
  } catch (error) {
    if (error.details?.reason !== 'ACQUISITION_CONTINUITY_BLOCKED') throw error
    throw buildMutationError({ status: 409, code: 'CONFLICT', message: error.message,
      reason: 'ACQUISITION_CONTINUITY_BLOCKED', details: failureDetails })
  }
  if (profile === DISCOVERY_ACQUISITION_PROFILES.ENHANCED && inputComplete
    && !freshWebsiteSuccess && !freshDocumentSuccess) {
    throw buildMutationError({ status: 422, code: 'VALIDATION_FAILED',
      message: 'Enhanced Acquisition could not acquire website evidence.',
      reason: RUNTIME_INSTANCE_ERROR_REASONS.WEBSITE_ACQUISITION_FAILED,
      details: { ...failureDetails, companyWebsite: normalizedInputs.companyWebsite || '',
        acquisitionError: submittedWebsiteAcquisition.failedSourceCount > 0
          ? 'Website acquisition failed for all submitted website sources.'
          : 'Website acquisition did not produce reviewable evidence.' } })
  }
  if (documentItems.length && !freshDocumentSuccess && !freshWebsiteSuccess) {
    throw buildMutationError({ status: 422, code: 'VALIDATION_FAILED',
      message: 'Document ingestion could not produce governed evidence.',
      reason: RUNTIME_INSTANCE_ERROR_REASONS.DOCUMENT_INGESTION_FAILED,
      details: { ...failureDetails, acquisitionError: 'Document ingestion failed for every submitted document.' } })
  }
  const freshSources = [...inputSources, ...submittedWebsiteAcquisition.sources, ...documentAcquisition.sources]
  const reconciledEvidence = preserveDiscoveryEvidenceDecisions({
    previousEvidencePack,
    sources: freshSources,
    evidenceObjects: normalizeDiscoveryEvidenceObjects({
      acquisitionProfile: profile, createdAt: refreshedAt, sources: freshSources,
      evidenceObjects: [...inputEvidenceObjects, ...submittedWebsiteAcquisition.evidenceObjects, ...documentAcquisition.evidenceObjects],
    }),
  })
  inputEvidenceObjects = reconciledEvidence.filter(item => customerSuppliedResearch
    ? retainedInputIds.has(item.sourceId) : item.acquisitionMethod === 'CUSTOMER_PROVIDED_INPUT')
  submittedWebsiteAcquisition.evidenceObjects = reconciledEvidence.filter(item => item.acquisitionMethod === 'WEBSITE_ACQUISITION')
  websiteMaterial.evidenceObjects = [...websiteMaterial.evidenceObjects.filter(item =>
    !submittedWebsiteAcquisition.sources.some(source => source.status === 'ACQUIRED' && source.sourceId === item.sourceId)),
  ...submittedWebsiteAcquisition.evidenceObjects]
  documentAcquisition.evidenceObjects = reconciledEvidence.filter(item => item.acquisitionMethod === 'DOCUMENT_INGESTION')
  const previousDocumentSources = Array.isArray(acquisitionPreviousPack.lineage?.sources)
    ? acquisitionPreviousPack.lineage.sources.filter((source) =>
        source?.type === 'UPLOADED_DOCUMENT' || source?.sourceType === 'UPLOADED_DOCUMENT',
      )
    : []
  const previousDocumentEvidenceObjects = Array.isArray(acquisitionPreviousPack.evidenceObjects)
    ? acquisitionPreviousPack.evidenceObjects.filter((evidenceObject) =>
        evidenceObject?.acquisitionMethod === 'DOCUMENT_INGESTION',
      )
    : []
  const previousDocumentRegistry = Array.isArray(acquisitionPreviousPack.sourceRegistry)
    ? acquisitionPreviousPack.sourceRegistry.filter((source) => source?.sourceType === 'UPLOADED_DOCUMENT')
    : []
  const documentSourcesForPack = mergeDiscoveryEntriesByKey(
    'sourceId',
    previousDocumentSources,
    documentAcquisition.sources,
  )
  const documentEvidenceObjectsForPack = mergeDiscoveryEntriesByKey(
    'evidenceObjectId',
    previousDocumentEvidenceObjects,
    documentAcquisition.evidenceObjects,
  )
  const documentRegistryForPack = mergeDiscoveryEntriesByKey(
    'sourceId',
    previousDocumentRegistry,
    documentAcquisition.sourceRegistry,
  )
  const sources = [
    ...inputSources,
    ...websiteMaterial.sources,
    ...documentSourcesForPack,
    ...inbound.sources,
    ...admittedSources,
  ]
  const inputSourceRegistry = buildDiscoverySourceRegistry({
    capturedAt: refreshedAt,
    evidenceObjects: inputEvidenceObjects,
    sources: inputSources,
  })
  const registryForPack = [...inputSourceRegistry, ...websiteMaterial.sourceRegistry, ...documentRegistryForPack, ...inbound.registry, ...admittedRegistry]
  const evidenceForPack = [...inputEvidenceObjects, ...websiteMaterial.evidenceObjects, ...documentEvidenceObjectsForPack, ...inbound.evidence, ...admittedEvidence]
  for (const [rows, key, retained] of [[sources, 'sourceId', admittedSources],
    [registryForPack, 'sourceId', admittedRegistry], [evidenceForPack, 'evidenceObjectId', admittedEvidence]]) {
    if (retained.some(item => rows.filter(row => row[key] === item[key]).length !== 1)) {
      throw postLockAdmissionError('POST_LOCK_ADMISSION_MATERIAL_INVALID')
    }
  }
  const evidenceObjects = normalizeDiscoveryEvidenceObjects({
    acquisitionProfile: profile,
    createdAt: refreshedAt,
    evidenceObjects: evidenceForPack,
    inputs: normalizedInputs,
    sourceRegistry: registryForPack,
    sources,
  }).map(row => inbound.evidenceById.get(row.evidenceObjectId) || row)
  if (inbound.sources.length) retainedInboundEmailMaterial({ lineage: { sources }, sourceRegistry: registryForPack, evidenceObjects })
  try {
    assertRetainedWebsiteMaterial({ retainedEvidence: websiteMaterial.retainedEvidence, evidenceObjects })
  } catch (error) {
    if (error.details?.reason !== 'ACQUISITION_CONTINUITY_BLOCKED') throw error
    throw buildMutationError({ status: 409, code: 'CONFLICT', message: error.message,
      reason: 'ACQUISITION_CONTINUITY_BLOCKED', details: failureDetails })
  }
  const sourceRegistry = preserveSourceRecordedReviews(registryForPack, previousEvidencePack.sourceRegistry).map(source => {
    const summary = buildDiscoveryEvidenceReviewSummary(evidenceObjects.filter(item => item.sourceId === source.sourceId))
    return { ...source, acceptedEvidenceObjects: summary.acceptedEvidenceCount,
      rejectedEvidenceObjects: summary.rejectedEvidenceCount, pendingEvidenceObjects: summary.pendingReviewCount }
  })
  const websiteAcquisitionEvidenceObjects = submittedWebsiteAcquisition.evidenceObjects
  const evidenceReady = inputComplete
    && (
      profile !== DISCOVERY_ACQUISITION_PROFILES.ENHANCED
      || websiteAcquisitionEvidenceObjects.length > 0
    )
  const sourceRefs = sources.map((source) => source.sourceId).filter(Boolean)
  const reviewSummary = buildDiscoveryEvidenceReviewSummary(evidenceObjects)
  const hasWebsiteAcquisitionEvidence = websiteAcquisitionEvidenceObjects.length > 0
  const baseCoverage = buildDiscoveryCoverageSummary({
    evidenceObjectCount: reviewSummary.evidenceObjectCount,
    evidenceReady,
    inputKeys,
    missingInputKeys,
    pendingReviewCount: reviewSummary.pendingReviewCount,
    rejectedEvidenceCount: reviewSummary.rejectedEvidenceCount,
    sourceCount: sources.length,
  })
  const baseDiscoveryHealth = buildDiscoveryHealth({
    contradictionReviewEpoch,
    contradictionReviews: previousEvidencePack.contradictionReviews,
    runtimeInstanceId: toIdString(runtimeInstance?._id),
    acquisitionProfile: profile,
    coverage: baseCoverage,
    evidenceObjects,
    lastAcquisitionDate: refreshedAt,
    sourceRegistry,
  })
  const shouldUseEvidenceDomainCoverage = profile === DISCOVERY_ACQUISITION_PROFILES.ENHANCED
    || (
      profile === DISCOVERY_ACQUISITION_PROFILES.STANDARD
      && hasWebsiteAcquisitionEvidence
    )
  const coverage = shouldUseEvidenceDomainCoverage
    ? {
        ...baseCoverage,
        status: evidenceReady && hasWebsiteAcquisitionEvidence
          ? 'SOURCE_BACKED_EVIDENCE_READY'
          : baseCoverage.status,
        score: baseDiscoveryHealth.coveragePercent,
      }
    : baseCoverage
  applyInboundReviewToCoverage(coverage, baseDiscoveryHealth, evidenceObjects)
  const confidence = buildDiscoveryConfidenceSummary({
    acquisitionProfile: profile,
    coverage,
    evidenceObjects,
    evidenceReady,
  })
  const discoveryHealth = buildDiscoveryHealth({
    acquisitionProfile: profile,
    contradictionReviewEpoch,
    contradictionReviews: previousEvidencePack.contradictionReviews,
    runtimeInstanceId: toIdString(runtimeInstance?._id),
    coverage: { ...coverage, confidence },
    evidenceObjects,
    lastAcquisitionDate: refreshedAt,
    sourceRegistry,
  })
  const acquisitionEffectiveness = buildDiscoveryAcquisitionEffectiveness({
    acquisitionProfile: profile,
    discoveryHealth,
    evidenceObjects,
    inputs: normalizedInputs,
    sourceRegistry,
  })
  const websiteAcquisitionSourceCount = Number(submittedWebsiteAcquisition.sources.length)
  const websiteAcquisitionFailureCount = Number(submittedWebsiteAcquisition.failedSourceCount || 0)
  const websiteAcquisitionAcquiredCount = Number(submittedWebsiteAcquisition.acquiredSourceCount || 0)
  const primaryWebsiteAcquisitionSource = websiteMaterial.sources.find(source =>
    source.sourceId === websiteMaterial.items[0]?.sourceId) || null
  const acquisition = {
    profile,
    label: profileConfig.label,
    purpose: profileConfig.purpose,
    status: evidenceReady ? 'EVIDENCE_READY' : 'INPUT_REQUIRED',
    evidenceTarget: profileConfig.evidenceTarget,
    enabledSourceTypes: profileConfig.enabledSourceTypes,
    reservedSourceTypes: profileConfig.reservedSourceTypes,
    disabledProfiles: RESERVED_DISCOVERY_ACQUISITION_PROFILES.map((reservedProfile) => ({
      profile: reservedProfile,
      reason: `${DISCOVERY_ACQUISITION_PROFILE_CONFIG[reservedProfile].label} is reserved for a later Intelligence Hub architecture sprint.`,
    })),
    sourceRegistry,
    coverage,
    confidence,
    discoveryHealth,
    effectiveness: acquisitionEffectiveness,
    requestedAt: refreshedAt,
    completedAt: evidenceReady ? refreshedAt : null,
    ...(websiteAcquisitionSourceCount > 0
      ? {
          websiteAcquisition: {
            status: websiteAcquisitionFailureCount > 0
              ? (websiteAcquisitionAcquiredCount > 0 ? 'PARTIAL' : 'FAILED')
              : 'ACQUIRED',
            sourceCount: websiteAcquisitionSourceCount,
            acquiredSourceCount: websiteAcquisitionAcquiredCount,
            failedSourceCount: websiteAcquisitionFailureCount,
            evidenceProduced: websiteAcquisitionEvidenceObjects.length,
            latestAttempt: { contractVersion: 'website-acquisition-outcomes.v1', items: websiteMaterial.items },
            ...(primaryWebsiteAcquisitionSource
              ? {
                  sourceId: primaryWebsiteAcquisitionSource.sourceId,
                  url: primaryWebsiteAcquisitionSource.url,
                  finalUrl: primaryWebsiteAcquisitionSource.finalUrl,
                }
              : {}),
          },
        }
      : {}),
    ...(documentSourcesForPack.length > 0 || documentItems.length > 0
      ? {
          documentAcquisition: {
            status: documentItems.some(item => item.status === 'FAILED')
              ? (freshDocumentSuccess ? 'PARTIAL' : 'FAILED') : 'ACQUIRED',
            sourceCount: documentSourcesForPack.length,
            evidenceProduced: documentEvidenceObjectsForPack.length,
            ...(documentAcquisition.itemOutcomes?.length ? { latestAttempt: {
              contractVersion: 'document-extraction-outcomes.v1',
              inputCount: documentAcquisition.itemOutcomes.length,
              succeededCount: documentAcquisition.itemOutcomes.filter(item => item.status === 'SUCCEEDED').length,
              failedCount: documentAcquisition.itemOutcomes.filter(item => item.status === 'FAILED').length,
              items: documentAcquisition.itemOutcomes,
            } } : {}),
          },
        }
      : {}),
  }
  const compactSummary = {
    summary: `Customer-provided Intelligence Hub inputs captured for ${
      normalizedInputs.companyName || normalizedInputs.companyWebsite || 'this runtime'
    }${hasWebsiteAcquisitionEvidence ? ' with website acquisition evidence.' : '.'}`,
    confidence: hasWebsiteAcquisitionEvidence ? confidence.level : 'USER_PROVIDED',
    sourceRefs,
    inputHash,
    refreshedAt,
    acquisitionProfile: profile,
  }
  const scopedViews = evidenceReady
    ? projectableSections.reduce((views, section) => {
        const sectionKey = normalizeSectionKey(section?.sectionKey)
        if (!sectionKey) return views
        views[sectionKey] = {
          source: 'DISCOVERY_EVIDENCE_PACK',
          summary: 'Customer-provided Intelligence Hub inputs are available for this section.',
          inputKeys,
          evidenceKeys: ['summaries.compact', 'discovery.seedProfile'],
          sourceRefs,
          refreshedAt,
          acquisitionProfile: profile,
          evidenceHash: hashDiscoveryValue({
            sectionKey,
            inputHash,
            sourceRefs,
            acquisitionProfile: profile,
          }),
        }
        return views
      }, {})
    : {}
  const evidenceSources = [
    'DISCOVERY_INPUTS',
    hasWebsiteAcquisitionEvidence ? 'WEBSITE_ACQUISITION' : '',
    documentEvidenceObjectsForPack.length > 0 ? 'DOCUMENT_INGESTION' : '',
  ].filter(Boolean)
  const evidence = {
    source: evidenceSources.join('_AND_'),
    inputKeys,
    requiredInputKeys: REQUIRED_DISCOVERY_INPUT_KEYS,
    missingInputKeys,
    builtAt: refreshedAt,
    inputHash,
    sourceRefs,
    sourceCount: sources.length,
    acquisitionProfile: profile,
    coverage,
    confidence,
    reviewSummary,
  }
  const hasDocumentEvidence = documentEvidenceObjectsForPack.length > 0
  const evidenceHash = hashDiscoveryValue({
    acquisition,
    evidence,
    evidenceObjects,
    sourceRegistry,
    summaries: { compact: compactSummary },
    scopedViews,
  })
  const previousRevisions = Array.isArray(previousEvidencePack?.revisions)
    ? previousEvidencePack.revisions
    : []
  const revisions = [
    ...previousRevisions,
    {
      revisionId: `evidence-rev-${evidenceHash.replace(/^sha256:/, '').slice(0, 12)}`,
      createdAt: refreshedAt,
      createdBy: toIdString(actorUserId),
      reason,
      inputHash,
      evidenceHash,
      acquisitionProfile: profile,
    },
  ]

  return {
    acquisition,
    contradictionReviewEpoch,
    acquisitionProfile: profile,
    ...(previousEvidencePack.contradictionReviews ? { contradictionReviews: cloneValue(previousEvidencePack.contradictionReviews) } : {}),
    inputs: normalizedInputs,
    discovery: {
      seedProfile: {
        companyWebsite: normalizedInputs.companyWebsite || '',
        companyName: normalizedInputs.companyName || '',
        marketRegion: normalizedInputs.marketRegion || '',
        targetOffer: normalizedInputs.targetOffer || '',
        notes: normalizedInputs.notes || '',
        confidence: 'USER_PROVIDED',
        sourceRefs,
        acquisitionProfile: profile,
      },
    },
    summaries: {
      compact: compactSummary,
    },
    inputComplete,
    evidenceReady,
    accepted: false,
    needsRefresh: false,
    refreshedAt,
    state: {
      status: evidenceReady ? 'EVIDENCE_READY' : 'INPUT_REQUIRED',
      inputComplete,
      evidenceReady,
      accepted: false,
      needsRefresh: false,
      buildCompletedAt: refreshedAt,
      lastError: null,
      acquisitionProfile: profile,
    },
    evidence,
    sourceRegistry,
    evidenceObjects,
    discoveryHealth,
    acquisitionEffectiveness,
    scoped_views: scopedViews,
    lineage: {
      sources,
      builder: {
        mode: hasWebsiteAcquisitionEvidence && hasDocumentEvidence
          ? 'DETERMINISTIC_WEBSITE_AND_DOCUMENT_ACQUISITION'
          : hasWebsiteAcquisitionEvidence
            ? 'DETERMINISTIC_WEBSITE_ACQUISITION'
            : hasDocumentEvidence
              ? 'DETERMINISTIC_DOCUMENT_ACQUISITION'
              : 'DETERMINISTIC',
        version: 'discovery-evidence-pack-v1',
        adapter: [
          'customer-input',
          hasWebsiteAcquisitionEvidence ? 'website-html-fetch' : '',
          hasDocumentEvidence ? 'document-text-extraction' : '',
        ].filter(Boolean).join('+'),
        acquisitionProfile: profile,
      },
    },
    revisions,
  }
}

const normalizeDiscoveryResetReason = (reason) =>
  String(reason || DISCOVERY_RESET_REASON).trim() || DISCOVERY_RESET_REASON

const buildResetDiscoveryEvidencePack = ({
  actorUserId,
  clearedSectionTruthCount = 0,
  previousEvidencePack = {},
  previousEvidenceSummary = {},
  resetAt,
  resetReason,
} = {}) => {
  const profile = previousEvidencePack?.acquisition?.profile
    || previousEvidencePack?.acquisitionProfile
    || DISCOVERY_ACQUISITION_PROFILES.STANDARD
  const profileConfig = DISCOVERY_ACQUISITION_PROFILE_CONFIG[profile]
    || DISCOVERY_ACQUISITION_PROFILE_CONFIG[DISCOVERY_ACQUISITION_PROFILES.STANDARD]
  const previousRevisions = Array.isArray(previousEvidencePack?.revisions)
    ? previousEvidencePack.revisions
    : []
  const resetBy = toIdString(actorUserId)

  return {
    acquisitionProfile: profile,
    contradictionReviewEpoch: crypto.randomUUID(),
    ...(previousEvidencePack.contradictionReviews ? { contradictionReviews: cloneValue(previousEvidencePack.contradictionReviews) } : {}),
    inputs: {},
    discovery: {
      seedProfile: {
        companyWebsite: '',
        companyName: '',
        marketRegion: '',
        targetOffer: '',
        notes: '',
        confidence: '',
        sourceRefs: [],
        acquisitionProfile: profile,
      },
    },
    summaries: {},
    inputComplete: false,
    evidenceReady: false,
    accepted: false,
    needsRefresh: false,
    resetAt,
    resetBy,
    resetReason,
    resetSummary: {
      resetAt,
      resetBy,
      resetReason,
      previousEvidenceSummary,
      clearedSectionTruthCount: Number.isFinite(Number(clearedSectionTruthCount))
        ? Number(clearedSectionTruthCount)
        : 0,
    },
    state: {
      status: 'RESET',
      inputComplete: false,
      evidenceReady: false,
      accepted: false,
      needsRefresh: false,
      lastResetAt: resetAt,
      resetBy,
      resetReason,
      acquisitionProfile: profile,
    },
    evidence: {},
    acquisition: {
      profile,
      label: profileConfig.label,
      purpose: profileConfig.purpose,
      status: 'INPUT_REQUIRED',
      evidenceTarget: profileConfig.evidenceTarget,
      enabledSourceTypes: profileConfig.enabledSourceTypes,
      reservedSourceTypes: profileConfig.reservedSourceTypes,
      sourceRegistry: [],
      coverage: {
        status: 'INPUT_REQUIRED',
        requiredInputCount: REQUIRED_DISCOVERY_INPUT_KEYS.length,
        completedRequiredInputCount: 0,
        inputCount: 0,
        missingInputKeys: [...REQUIRED_DISCOVERY_INPUT_KEYS],
        missingAreas: [],
        sourceCount: 0,
        evidenceObjectCount: 0,
        acceptedEvidenceCount: 0,
        pendingReviewCount: 0,
        rejectedEvidenceCount: 0,
        score: 0,
      },
      confidence: {
        level: 'UNKNOWN',
        score: 0,
        basis: ['DISCOVERY_RESET'],
      },
      resetAt,
      resetBy,
    },
    sourceRegistry: [],
    evidenceObjects: [],
    discoveryHealth: {
      coveragePercent: 0,
      confidence: 'UNKNOWN',
      evidenceObjectCount: 0,
      acceptedEvidenceCount: 0,
      pendingReviewCount: 0,
      rejectedEvidenceCount: 0,
      sourceCount: 0,
      missingAreas: [],
      acquisitionProfile: profile,
      lastAcquisitionDate: '',
      resetAt,
    },
    scopedViews: {},
    scoped_views: {},
    lineage: {
      sources: [],
      builder: {
        mode: 'DISCOVERY_RESET',
        version: 'discovery-reset-v1',
        adapter: 'manual-reset',
        resetAt,
        resetBy,
      },
    },
    revisions: [
      ...previousRevisions,
      {
        revisionId: `evidence-reset-${crypto.randomUUID()}`,
        createdAt: resetAt,
        createdBy: resetBy,
        reason: resetReason,
        acquisitionProfile: profile,
      },
    ],
  }
}

const resetDiscoveryDependentSections = ({
  actorUserId,
  frameworkState,
  resetAt,
  resetReason,
} = {}) => {
  const previousSections = isPlainObject(frameworkState?.sections) ? frameworkState.sections : {}
  const nextSections = {}
  const clearedSections = []

  Object.entries(previousSections).forEach(([stateSectionKey, previousRawSection]) => {
    if (!isRuntimeSectionObject(previousRawSection)) {
      nextSections[stateSectionKey] = previousRawSection
      return
    }

    const sectionKey = normalizeSectionKey(previousRawSection?.lineage?.sectionKey || stateSectionKey)
    const runtimePath = normalizeRuntimePath(
      previousRawSection?.lineage?.runtimePath || `framework_state.sections.${stateSectionKey}`,
    )
    const sectionObject = normalizeRuntimeSectionObject({
      value: previousRawSection,
      sectionKey,
      runtimePath,
      initializedAt: resetAt,
    })
    const generated = getRuntimeSectionGenerated(sectionObject)
    const accepted = getRuntimeSectionAccepted(sectionObject)
    const hasGeneratedSnapshot = hasRuntimeSnapshotValue(generated)
    const hasAcceptedSnapshot = hasRuntimeSnapshotValue(accepted)

    if (!hasGeneratedSnapshot && !hasAcceptedSnapshot) {
      nextSections[stateSectionKey] = previousRawSection
      return
    }

    const existingRevisions = getRuntimeSectionRevisions(sectionObject)
    const nextRevisions = [
      ...existingRevisions,
      buildRuntimeSectionRevision({
        ...(hasGeneratedSnapshot ? { generated } : {}),
        ...(hasAcceptedSnapshot ? { accepted } : {}),
        reason: 'DISCOVERY_RESET',
        revisionNumber: existingRevisions.length + 1,
        replacedAt: resetAt,
      }),
    ]

    nextSections[stateSectionKey] = {
      ...sectionObject,
      generated: null,
      accepted: null,
      revisions: nextRevisions,
      review: {
        ...(sectionObject.review || {}),
        status: 'PENDING_REVIEW',
        invalidatedAt: resetAt,
        invalidationReason: 'DISCOVERY_RESET',
        invalidatedBy: toIdString(actorUserId),
      },
      state: {
        ...(sectionObject.state || {}),
        status: RUNTIME_SECTION_STATES.DRAFT,
        revisionCount: nextRevisions.length,
        inputHash: hashSectionInput(sectionObject.input),
        invalidatedAt: resetAt,
        invalidationReason: 'DISCOVERY_RESET',
        needsRegeneration: false,
        ...(hasGeneratedSnapshot ? { generatedInvalidatedAt: resetAt } : {}),
        ...(hasAcceptedSnapshot ? { acceptedInvalidatedAt: resetAt } : {}),
      },
      lineage: {
        ...(sectionObject.lineage || {}),
        sectionKey,
        stateSectionKey,
        runtimePath,
        inputHash: hashSectionInput(sectionObject.input),
        invalidatedAt: resetAt,
        invalidationReason: 'DISCOVERY_RESET',
      },
      dependencies: {
        ...(sectionObject.dependencies || {}),
        state: 'DISCOVERY_CONTEXT_RESET',
        reason: 'Intelligence Hub evidence was cleared. Regenerate this section before publish or lock.',
        invalidatedAt: resetAt,
        invalidatedByRuntimePath: DISCOVERY_EVIDENCE_PACK_PATH,
      },
      validation: {},
      confidence: {},
      intelligence: {
        ...restoreSectionInsightDisplay({ intelligence: sectionObject.intelligence || {}, generated }),
        invalidation: {
          reason: 'DISCOVERY_RESET',
          resetReason,
          invalidatedAt: resetAt,
          archivedRevisionNumber: nextRevisions.length,
        },
        acceptedTruth: null,
      },
      metrics: {
        ...(sectionObject.metrics || {}),
        lastDiscoveryResetAt: resetAt,
        discoveryResetReason: resetReason,
        archivedTruthRevisionCount: nextRevisions.length,
      },
    }

    clearedSections.push({
      sectionKey,
      stateSectionKey,
      runtimePath,
      hadGenerated: hasGeneratedSnapshot,
      hadAccepted: hasAcceptedSnapshot,
      archivedRevisionNumber: nextRevisions.length,
    })
  })

  return {
    clearedSections,
    sections: nextSections,
  }
}

const assertRuntimeEditable = (runtimeInstance) => {
  const runtimeStatus = normalizeToken(runtimeInstance?.status)
  const executionStatus = normalizeToken(runtimeInstance?.executionStatus)
  const frameworkState = normalizeFrameworkStateForAction(runtimeInstance?.framework_state)
  const lifecycleStage = normalizeRuntimeActionToken(frameworkState.lifecycle?.stage)

  if (isRuntimeLocked({ runtimeInstance })) {
    throw buildMutationError({
      status: 409,
      code: 'CONFLICT',
      message: 'Runtime instance is locked and cannot be mutated.',
      reason: RUNTIME_INSTANCE_ERROR_REASONS.RUNTIME_MUTATION_NOT_EDITABLE,
      details: {
        runtimeStatus,
        lockedAt: runtimeInstance?.lockedAt || runtimeInstance?.framework_state?.lock?.lockedAt || null,
      },
    })
  }

  if (isRuntimeLifecycleTruthImmutable(frameworkState)) {
    throw buildMutationError({
      status: 409,
      code: 'CONFLICT',
      message: 'Runtime lifecycle truth is approved or published and cannot be directly mutated.',
      reason: RUNTIME_INSTANCE_ERROR_REASONS.RUNTIME_MUTATION_NOT_EDITABLE,
      details: {
        lifecycleStage,
        immutableLifecycleStages: ['APPROVED', 'PUBLISHED', 'LOCKED'],
      },
    })
  }

  if (runtimeStatus !== RUNTIME_INSTANCE_STATUSES.ACTIVE) {
    throw buildMutationError({
      status: 409,
      code: 'CONFLICT',
      message: 'Runtime instance is not editable in its current status.',
      reason: RUNTIME_INSTANCE_ERROR_REASONS.RUNTIME_MUTATION_NOT_EDITABLE,
      details: {
        runtimeStatus,
        editableStatuses: [RUNTIME_INSTANCE_STATUSES.ACTIVE],
      },
    })
  }

  const blockedExecutionStatuses = [
    RUNTIME_EXECUTION_STATUSES.RUNNING,
    RUNTIME_EXECUTION_STATUSES.VALIDATING,
    RUNTIME_EXECUTION_STATUSES.COMPLETE,
    RUNTIME_EXECUTION_STATUSES.ERROR,
  ]

  if (blockedExecutionStatuses.includes(executionStatus)) {
    throw buildMutationError({
      status: 409,
      code: 'CONFLICT',
      message: 'Runtime instance is not editable while execution is in progress or terminal.',
      reason: RUNTIME_INSTANCE_ERROR_REASONS.RUNTIME_MUTATION_NOT_EDITABLE,
      details: {
        executionStatus,
        blockedExecutionStatuses,
      },
    })
  }
}

const buildStaleMutationError = ({ runtimeInstance, expectedUpdatedAt, currentUpdatedAt }) =>
  buildMutationError({
    status: 409,
    code: 'CONFLICT',
    message: 'Runtime instance has changed since the renderer projection was loaded.',
    reason: RUNTIME_INSTANCE_ERROR_REASONS.RUNTIME_MUTATION_STALE,
    details: {
      expectedUpdatedAt,
      currentUpdatedAt: currentUpdatedAt ?? (
        runtimeInstance?.updatedAt instanceof Date
          ? runtimeInstance.updatedAt.toISOString()
          : runtimeInstance?.updatedAt
      ),
    },
  })

const assertExpectedUpdatedAt = ({ runtimeInstance, expectedUpdatedAt }) => {
  const expectedTime = new Date(expectedUpdatedAt).getTime()
  const currentTime = new Date(runtimeInstance.updatedAt).getTime()

  if (!Number.isFinite(expectedTime) || !Number.isFinite(currentTime) || expectedTime !== currentTime) {
    throw buildStaleMutationError({ runtimeInstance, expectedUpdatedAt })
  }
}

const assertSupportedMutationRuntimeType = (runtimeType) => {
  const normalizedRuntimeType = normalizeToken(runtimeType)
  if (normalizedRuntimeType === RUNTIME_TYPES.VALUE_NARRATIVE) return

  throw buildMutationError({
    status: 422,
    code: 'VALIDATION_FAILED',
    message: 'Runtime state mutation is only available for Value Narrative runtimes in Sprint 1.',
    reason: RUNTIME_INSTANCE_ERROR_REASONS.RUNTIME_MUTATION_UNSUPPORTED_RUNTIME_TYPE,
    details: {
      runtimeType: normalizedRuntimeType,
      supportedRuntimeTypes: [RUNTIME_TYPES.VALUE_NARRATIVE],
    },
  })
}

const buildRuntimePathValueIssue = (message, runtimePath) => ({
  code: 'RUNTIME_PATH_VALUE_INVALID',
  severity: 'BLOCKING',
  message,
  path: 'value',
  runtimePath,
  source: 'runtime-state-mutation-service',
})

const validateRuntimePathValue = ({ runtimePathRecord, runtimePath, value }) => {
  const dataType = normalizeToken(runtimePathRecord?.dataType)
  const issues = []

  if (value === null) {
    if (runtimePathRecord?.isNullable === false) {
      issues.push(buildRuntimePathValueIssue(`Runtime path "${runtimePath}" does not allow null values.`, runtimePath))
    }
    return issues
  }

  if (dataType === RUNTIME_PATH_REGISTRY_DATA_TYPES.STRING || dataType === RUNTIME_PATH_REGISTRY_DATA_TYPES.ENUM) {
    if (typeof value !== 'string') {
      issues.push(buildRuntimePathValueIssue(`Runtime path "${runtimePath}" requires a string value.`, runtimePath))
      return issues
    }

    const minLength = Number(runtimePathRecord?.minLength)
    const maxLength = Number(runtimePathRecord?.maxLength)
    if (Number.isFinite(minLength) && value.length < minLength) {
      issues.push(buildRuntimePathValueIssue(`Runtime path "${runtimePath}" requires at least ${minLength} characters.`, runtimePath))
    }
    if (Number.isFinite(maxLength) && value.length > maxLength) {
      issues.push(buildRuntimePathValueIssue(`Runtime path "${runtimePath}" must be ${maxLength} characters or fewer.`, runtimePath))
    }

    const allowedValues = Array.isArray(runtimePathRecord?.allowedValues)
      ? runtimePathRecord.allowedValues
      : []
    if (allowedValues.length > 0 && !allowedValues.includes(value)) {
      issues.push(buildRuntimePathValueIssue(`Runtime path "${runtimePath}" requires one of its configured allowed values.`, runtimePath))
    }

    const regexPattern = String(runtimePathRecord?.regexPattern || '').trim()
    if (regexPattern) {
      try {
        if (!new RegExp(regexPattern).test(value)) {
          issues.push(buildRuntimePathValueIssue(`Runtime path "${runtimePath}" value does not match its configured pattern.`, runtimePath))
        }
      } catch {
        issues.push(buildRuntimePathValueIssue(`Runtime path "${runtimePath}" has an invalid configured value pattern.`, runtimePath))
      }
    }
  }

  if (dataType === RUNTIME_PATH_REGISTRY_DATA_TYPES.NUMBER) {
    if (typeof value !== 'number' || Number.isNaN(value)) {
      issues.push(buildRuntimePathValueIssue(`Runtime path "${runtimePath}" requires a numeric value.`, runtimePath))
      return issues
    }

    const minValue = Number(runtimePathRecord?.minValue)
    const maxValue = Number(runtimePathRecord?.maxValue)
    if (Number.isFinite(minValue) && value < minValue) {
      issues.push(buildRuntimePathValueIssue(`Runtime path "${runtimePath}" requires a value greater than or equal to ${minValue}.`, runtimePath))
    }
    if (Number.isFinite(maxValue) && value > maxValue) {
      issues.push(buildRuntimePathValueIssue(`Runtime path "${runtimePath}" requires a value less than or equal to ${maxValue}.`, runtimePath))
    }
  }

  if (dataType === RUNTIME_PATH_REGISTRY_DATA_TYPES.BOOLEAN && typeof value !== 'boolean') {
    issues.push(buildRuntimePathValueIssue(`Runtime path "${runtimePath}" requires a boolean value.`, runtimePath))
  }

  if (
    dataType === RUNTIME_PATH_REGISTRY_DATA_TYPES.OBJECT
    && (
      !value
      || typeof value !== 'object'
      || Array.isArray(value)
    )
  ) {
    issues.push(buildRuntimePathValueIssue(`Runtime path "${runtimePath}" requires an object value.`, runtimePath))
  }

  if (dataType === RUNTIME_PATH_REGISTRY_DATA_TYPES.ARRAY && !Array.isArray(value)) {
    issues.push(buildRuntimePathValueIssue(`Runtime path "${runtimePath}" requires an array value.`, runtimePath))
  }

  return issues
}

const resolveRuntimePathRecord = async (runtimePath) => {
  const query = RuntimePathRegistry.findOne({ pathKey: runtimePath })
  return typeof query.lean === 'function' ? query.lean() : query
}

const assertRuntimePathWritable = async ({
  frameworkKey,
  runtimePath,
  value,
  allowedWriteScopes = [SECTION_WRITE_SCOPE],
}) => {
  const issues = await validateRuntimeMutation({
    runtimePath,
    operation: RUNTIME_PATH_REGISTRY_OPERATIONS.WRITE,
    frameworkKey,
    allowedWriteScopes,
  })

  if (issues.length > 0) {
    throw buildMutationError({
      status: 422,
      code: 'VALIDATION_FAILED',
      message: 'Runtime state mutation path is not writable.',
      reason: RUNTIME_INSTANCE_ERROR_REASONS.RUNTIME_MUTATION_INVALID_PATH,
      details: { runtimePath, issues },
    })
  }

  const runtimePathRecord = await resolveRuntimePathRecord(runtimePath)
  const valueIssues = validateRuntimePathValue({ runtimePathRecord, runtimePath, value })

  if (valueIssues.length > 0) {
    throw buildMutationError({
      status: 422,
      code: 'VALIDATION_FAILED',
      message: 'Runtime state mutation value is invalid.',
      reason: RUNTIME_INSTANCE_ERROR_REASONS.RUNTIME_MUTATION_INVALID_PATH,
      details: { runtimePath, issues: valueIssues },
    })
  }

  return runtimePathRecord
}

export const assertRuntimeEvidencePackWritable = async ({
  frameworkKey,
  value,
}) => assertRuntimePathWritable({
  frameworkKey,
  runtimePath: DISCOVERY_EVIDENCE_PACK_PATH,
  value,
  allowedWriteScopes: [DISCOVERY_EVIDENCE_PACK_PATH],
})

const assertRuntimeSectionPathWritable = async ({
  frameworkKey,
  runtimePath,
}) => {
  const issues = await validateRuntimeMutation({
    runtimePath,
    operation: RUNTIME_PATH_REGISTRY_OPERATIONS.WRITE,
    frameworkKey,
    allowedWriteScopes: [SECTION_WRITE_SCOPE],
  })

  if (issues.length > 0) {
    throw buildMutationError({
      status: 422,
      code: 'VALIDATION_FAILED',
      message: 'Runtime section acceptance path is not writable.',
      reason: RUNTIME_INSTANCE_ERROR_REASONS.RUNTIME_MUTATION_INVALID_PATH,
      details: { runtimePath, issues },
    })
  }
}

const resolveSectionAcceptanceTarget = ({ frameworkPackage, payload }) => {
  const sectionKey = normalizeSectionKey(payload?.sectionKey)
  const runtimePath = normalizeRuntimePath(payload?.runtimePath)
  const sections = Array.isArray(frameworkPackage?.sections) ? frameworkPackage.sections : []
  const sectionByKey = sectionKey
    ? sections.find((candidate) => normalizeSectionKey(candidate?.sectionKey || candidate?.key) === sectionKey)
    : null
  const sectionByPath = runtimePath
    ? sections.find((candidate) => normalizeRuntimePath(candidate?.runtimePath) === runtimePath)
    : null

  if (sectionKey && runtimePath && sectionByKey !== sectionByPath) {
    throw buildMutationError({
      status: 422,
      code: 'VALIDATION_FAILED',
      message: 'Runtime section acceptance sectionKey and runtimePath must target the same package section.',
      reason: RUNTIME_INSTANCE_ERROR_REASONS.RUNTIME_ACTION_TARGET_MISMATCH,
      details: { sectionKey, runtimePath },
    })
  }

  const section = sectionByKey || sectionByPath
  if (!section) {
    throw buildMutationError({
      status: 422,
      code: 'VALIDATION_FAILED',
      message: 'Runtime section acceptance requires a package-bound section target.',
      reason: RUNTIME_INSTANCE_ERROR_REASONS.RUNTIME_ACTION_NOT_AVAILABLE,
      details: { sectionKey, runtimePath },
    })
  }

  const resolvedRuntimePath = normalizeRuntimePath(section.runtimePath)
  assertCustomerSectionTarget(section)
  const resolvedSectionKey = normalizeSectionKey(section.sectionKey || section.key)

  return {
    section,
    sectionKey: resolvedSectionKey,
    runtimePath: resolvedRuntimePath,
    stateSectionKey: getRuntimeSectionStateKey({
      runtimePath: resolvedRuntimePath,
      sectionKey: resolvedSectionKey,
    }),
  }
}

const resolveSectionEvidenceTarget = ({ frameworkPackage, payload }) => {
  const sectionKey = normalizeSectionKey(payload?.sectionKey)
  const runtimePath = normalizeRuntimePath(payload?.runtimePath)
  const sections = Array.isArray(frameworkPackage?.sections) ? frameworkPackage.sections : []
  const sectionByKey = sectionKey
    ? sections.find((candidate) => normalizeSectionKey(candidate?.sectionKey || candidate?.key) === sectionKey)
    : null
  const sectionByPath = runtimePath
    ? sections.find((candidate) => normalizeRuntimePath(candidate?.runtimePath) === runtimePath)
    : null

  if (sectionKey && runtimePath && sectionByKey !== sectionByPath) {
    throw buildMutationError({
      status: 422,
      code: 'VALIDATION_FAILED',
      message: 'Section evidence upload sectionKey and runtimePath must target the same package section.',
      reason: RUNTIME_INSTANCE_ERROR_REASONS.RUNTIME_ACTION_TARGET_MISMATCH,
      details: { sectionKey, runtimePath },
    })
  }

  const section = sectionByKey || sectionByPath
  if (!section) {
    throw buildMutationError({
      status: 422,
      code: 'VALIDATION_FAILED',
      message: 'Section evidence upload requires a package-bound section target.',
      reason: RUNTIME_INSTANCE_ERROR_REASONS.RUNTIME_ACTION_NOT_AVAILABLE,
      details: { sectionKey, runtimePath },
    })
  }

  const resolvedRuntimePath = normalizeRuntimePath(section.runtimePath)
  assertCustomerSectionTarget(section)
  const resolvedSectionKey = normalizeSectionKey(section.sectionKey || section.key)

  return {
    section,
    sectionKey: resolvedSectionKey,
    runtimePath: resolvedRuntimePath,
    stateSectionKey: getRuntimeSectionStateKey({
      runtimePath: resolvedRuntimePath,
      sectionKey: resolvedSectionKey,
    }),
  }
}

const assertSectionEvidenceTargetProjectable = async ({ frameworkPackage, runtimeInstance, target }) => {
  const [uiContract, runtimePathRecords] = await Promise.all([
    resolveUIContractForAdvance({ frameworkPackage, runtimeInstance }),
    resolveRuntimePathRecordsForAdvance({ frameworkPackage }),
  ])
  const projectableSections = buildProjectableSectionsForAdvance({
    frameworkPackage,
    runtimePathRecords,
    uiContract,
  })
  const isProjectable = projectableSections.some((section) =>
    normalizeRuntimePath(section.runtimePath) === target.runtimePath
      && normalizeSectionKey(section.sectionKey) === target.sectionKey,
  )

  if (!isProjectable) {
    throw buildMutationError({
      status: 422,
      code: 'VALIDATION_FAILED',
      message: 'Section evidence upload requires a projected runtime section target.',
      reason: RUNTIME_INSTANCE_ERROR_REASONS.RUNTIME_ACTION_NOT_AVAILABLE,
      details: {
        sectionKey: target.sectionKey,
        runtimePath: target.runtimePath,
      },
    })
  }
}

const buildSectionAcceptanceUnavailableError = ({ message, runtimePath, sectionKey }) => buildMutationError({
  status: 409,
  code: 'CONFLICT',
  message,
  reason: RUNTIME_INSTANCE_ERROR_REASONS.RUNTIME_ACTION_NOT_AVAILABLE,
  details: { runtimePath, sectionKey },
})

const getSectionAcceptanceRegenerationRequiredReason = (sectionObject = {}) => {
  const sectionState = sectionObject.state || {}
  const dependencyState = normalizeToken(sectionObject.dependencies?.state)

  if (sectionState.needsRegeneration === true) {
    const invalidationReason = normalizeToken(sectionState.acceptedInvalidationReason)
      || normalizeToken(sectionState.sectionEvidenceInvalidationReason)
      || normalizeToken(sectionObject.lineage?.sectionEvidenceInvalidationReason)
      || normalizeToken(sectionObject.intelligence?.invalidation?.reason)
    return invalidationReason === 'SECTION_EVIDENCE_CHANGED'
      ? 'Accepted section evidence changed. Regenerate this section before accepting truth.'
      : 'Section content is stale. Regenerate this section before accepting truth.'
  }

  if (dependencyState === 'DEPENDENCY_CONTEXT_INVALIDATED') {
    return 'Accepted upstream section truth changed. Regenerate this section before accepting truth.'
  }

  return ''
}

const normalizeComparableSectionContent = (value) => {
  if (value === null || value === undefined) return ''
  const candidate = value?.content ?? value
  if (typeof candidate === 'string') return candidate.trim()
  return JSON.stringify(cloneValue(candidate))
}

const isCurrentGeneratedAlreadyAccepted = ({ accepted, generated }) => {
  if (!accepted || !generated) return false

  const acceptedGeneratedAt = normalizeRuntimePath(accepted.sourceGeneratedAt)
  const generatedAt = normalizeRuntimePath(generated.generatedAt)
  const acceptedInputHash = normalizeRuntimePath(accepted.inputHash)
  const generatedInputHash = normalizeRuntimePath(generated.inputHash)

  if (acceptedGeneratedAt && generatedAt && acceptedGeneratedAt !== generatedAt) return false
  if (acceptedInputHash && generatedInputHash && acceptedInputHash !== generatedInputHash) return false

  if (acceptedGeneratedAt && generatedAt && acceptedInputHash && generatedInputHash) {
    return true
  }

  return normalizeComparableSectionContent(accepted) === normalizeComparableSectionContent(generated)
}

export const buildAcceptedSectionTruth = ({
  actorUserId,
  acceptedAt,
  generated,
  previousAccepted,
  sectionKey,
  runtimePath,
}) => {
  const content = cloneValue(generated.content ?? generated)
  const truthHash = hashSectionTruthValue({
    content,
    sectionIntelligence: generated.sectionIntelligence || null,
    reasoningArtefacts: generated.reasoningArtefacts || null,
    reasoningArtefactReceipts: generated.reasoningArtefactReceipts || null,
    evidenceHash: generated.evidenceHash || '',
    inputHash: generated.inputHash || '',
    runtimePath,
    sectionKey,
    sectionEvidenceHash: generated.sectionEvidenceHash || '',
    sourceGeneratedAt: generated.generatedAt || '',
  })
  const previousRevisions = Array.isArray(previousAccepted?.revisions)
    ? previousAccepted.revisions
    : []
  const acceptedRevisions = previousAccepted
    ? [
        ...previousRevisions,
        {
          revisionNumber: previousRevisions.length + 1,
          accepted: (() => {
            const snapshot = cloneValue(previousAccepted)
            if (snapshot && typeof snapshot === 'object') delete snapshot.revisions
            return snapshot
          })(),
          replacedAt: acceptedAt,
          reason: 'ACCEPTED_TRUTH_REPLACED',
        },
      ].slice(-10)
    : []

  return {
    format: generated.format || 'TEXT',
    content,
    summary: generated.summary || '',
    ...(Array.isArray(generated.sections) ? { sections: cloneValue(generated.sections) } : {}),
    ...(generated.sectionIntelligence && typeof generated.sectionIntelligence === 'object'
      ? { sectionIntelligence: cloneValue(generated.sectionIntelligence) }
      : {}),
    ...(generated.reasoningArtefacts && typeof generated.reasoningArtefacts === 'object'
      ? { reasoningArtefacts: cloneValue(generated.reasoningArtefacts) }
      : {}),
    ...(generated.reasoningArtefactReceipts && typeof generated.reasoningArtefactReceipts === 'object'
      ? { reasoningArtefactReceipts: cloneValue(generated.reasoningArtefactReceipts) }
      : {}),
    ...(Array.isArray(generated.supportingEvidenceRefs)
      ? { supportingEvidenceRefs: cloneValue(generated.supportingEvidenceRefs) }
      : {}),
    ...(Array.isArray(generated.generationBoundaries)
      ? { generationBoundaries: cloneValue(generated.generationBoundaries) }
      : {}),
    truthHash,
    acceptedAt,
    acceptedBy: toIdString(actorUserId),
    sourceActionKey: generated.actionKey || '',
    sourceGeneratedAt: generated.generatedAt || '',
    inputHash: generated.inputHash || '',
    evidenceHash: generated.evidenceHash || '',
    dependencyHash: generated.dependencyHash || '',
    sectionContractHash: generated.generator?.sectionContractHash || '',
    sectionEvidenceHash: generated.sectionEvidenceHash || '',
    sectionKey,
    runtimePath,
    revisions: acceptedRevisions,
  }
}

const getDependencySectionKeys = (section = {}) => {
  const candidates = [
    section.dependsOnSectionKeys,
    section.dependencySectionKeys,
    section.dependsOn,
  ]

  return candidates
    .flatMap((candidate) => (Array.isArray(candidate) ? candidate : [candidate]))
    .map((candidate) => {
      if (candidate && typeof candidate === 'object') {
        return normalizeSectionKey(candidate.sectionKey || candidate.key)
      }
      return normalizeSectionKey(candidate)
    })
    .filter(Boolean)
}

const appendUnique = (values, nextValue) => {
  const normalizedNextValue = normalizeSectionKey(nextValue)
  return [
    ...new Set([
      ...(Array.isArray(values) ? values.map(normalizeSectionKey) : []),
      normalizedNextValue,
    ].filter(Boolean)),
  ]
}

const hasGeneratedOrAcceptedSectionTruth = (sectionObject) => {
  const generated = getRuntimeSectionGenerated(sectionObject)
  const accepted = getRuntimeSectionAccepted(sectionObject)
  return Boolean(
    String(generated?.content ?? '').trim()
    || String(accepted?.content ?? '').trim(),
  )
}

const applyAcceptedTruthDependencyInvalidations = ({
  acceptedAt,
  actorUserId,
  frameworkPackage,
  frameworkState,
  upstreamRuntimePath,
  upstreamSectionKey,
} = {}) => {
  const packageSections = Array.isArray(frameworkPackage?.sections) ? frameworkPackage.sections : []
  const stateSections = frameworkState?.sections
  if (!stateSections || typeof stateSections !== 'object' || Array.isArray(stateSections)) return []

  const invalidationRecords = []
  packageSections.forEach((packageSection) => {
    const downstreamSectionKey = normalizeSectionKey(packageSection?.sectionKey || packageSection?.key)
    const downstreamRuntimePath = normalizeRuntimePath(packageSection?.runtimePath)
    if (!downstreamSectionKey || !downstreamRuntimePath) return
    if (downstreamSectionKey === upstreamSectionKey) return
    if (!getDependencySectionKeys(packageSection).includes(upstreamSectionKey)) return

    const stateSectionKey = getRuntimeSectionStateKey({
      runtimePath: downstreamRuntimePath,
      sectionKey: downstreamSectionKey,
    })
    const previousRawSection = stateSections[stateSectionKey]
    if (previousRawSection === undefined) return

    const downstreamSection = normalizeRuntimeSectionObject({
      value: previousRawSection,
      sectionKey: downstreamSectionKey,
      runtimePath: downstreamRuntimePath,
    })
    if (!isRuntimeSectionObject(downstreamSection) || !hasGeneratedOrAcceptedSectionTruth(downstreamSection)) return

    const previousDependencies = downstreamSection.dependencies || {}
    const invalidationRecord = {
      sectionKey: downstreamSectionKey,
      runtimePath: downstreamRuntimePath,
      invalidatedBySectionKey: upstreamSectionKey,
      invalidatedByRuntimePath: upstreamRuntimePath,
      upstreamAcceptedAt: acceptedAt,
      invalidatedAt: acceptedAt,
      invalidatedBy: toIdString(actorUserId),
      reason: 'UPSTREAM_ACCEPTED_TRUTH_CHANGED',
    }
    const previousInvalidations = Array.isArray(previousDependencies.invalidations)
      ? previousDependencies.invalidations
      : []

    stateSections[stateSectionKey] = {
      ...downstreamSection,
      dependencies: {
        ...previousDependencies,
        state: 'DEPENDENCY_CONTEXT_INVALIDATED',
        reason: 'Accepted upstream section truth changed. Regenerate this section before publish or lock.',
        invalidatedAt: acceptedAt,
        invalidatedBySectionKey: upstreamSectionKey,
        invalidatedByRuntimePath: upstreamRuntimePath,
        invalidatedSectionKeys: appendUnique(previousDependencies.invalidatedSectionKeys, upstreamSectionKey),
        invalidations: [
          ...previousInvalidations,
          invalidationRecord,
        ].slice(-10),
      },
      state: {
        ...(downstreamSection.state || {}),
        dependencyStatus: 'DEPENDENCY_CONTEXT_INVALIDATED',
        dependencyInvalidatedAt: acceptedAt,
        needsRegeneration: true,
      },
      lineage: {
        ...(downstreamSection.lineage || {}),
        dependencyInvalidatedAt: acceptedAt,
        dependencyInvalidatedBySectionKey: upstreamSectionKey,
        dependencyInvalidatedByRuntimePath: upstreamRuntimePath,
      },
    }
    invalidationRecords.push(invalidationRecord)
  })

  return invalidationRecords
}

const buildDependencyInvalidationAuditDiff = (dependencyInvalidations = []) => {
  if (!Array.isArray(dependencyInvalidations) || dependencyInvalidations.length === 0) return {}

  return {
    dependencyInvalidations: dependencyInvalidations.map((invalidation) => ({
      sectionKey: normalizeSectionKey(invalidation?.sectionKey),
      runtimePath: normalizeRuntimePath(invalidation?.runtimePath),
      invalidatedBySectionKey: normalizeSectionKey(invalidation?.invalidatedBySectionKey),
      invalidatedByRuntimePath: normalizeRuntimePath(invalidation?.invalidatedByRuntimePath),
      invalidatedAt: invalidation?.invalidatedAt || '',
      upstreamAcceptedAt: invalidation?.upstreamAcceptedAt || '',
      reason: normalizeToken(invalidation?.reason),
    })),
  }
}

const resolveRuntimeInstanceForMutation = async ({ actorUserId, runtimeInstanceId, scopes, projection }) => {
  const query = RuntimeInstance.findOne({
    am02PreviewBinding: { $exists: false },
    $or: [
      ...(mongoose.isValidObjectId(runtimeInstanceId) ? [{ _id: runtimeInstanceId }] : []),
      { runtimeInstanceKey: String(runtimeInstanceId || '').trim().toLowerCase() },
    ],
  })
  const runtimeInstance = await (projection ? query.select(projection).maxTimeMS(2000) : query)

  if (!runtimeInstance) {
    throw buildMutationError({
      status: 404,
      code: 'NOT_FOUND',
      message: 'Runtime instance not found.',
      reason: RUNTIME_INSTANCE_ERROR_REASONS.RUNTIME_INSTANCE_NOT_FOUND,
      details: { runtimeInstanceId },
    })
  }

  const customerId = toIdString(runtimeInstance.customerId)
  const tenantId = toIdString(runtimeInstance.tenantId)
  const runtimeType = normalizeToken(runtimeInstance.runtimeType)

  assertSupportedMutationRuntimeType(runtimeType)

  await assertRuntimePermission({
    actorUserId,
    scopes,
    customerId,
    tenantId,
    permission: 'VMF_UPDATE',
  })

  const { customer } = await assertCustomerTenantContext({ customerId, tenantId })
  await assertFeatureEntitlement({
    customerId,
    customer,
    feature: getFeatureForRuntimeType(runtimeType),
  })

  await attachNativeControlledReplayIsolation(runtimeInstance)
  assertNoControlledReplayIsolation(runtimeInstance)
  return runtimeInstance
}

const resolveRuntimeInstanceForEvidenceRead = async ({ actorUserId, runtimeInstanceId, scopes }) => {
  const runtimeInstance = await RuntimeInstance.findOne({
    am02PreviewBinding: { $exists: false },
    $or: [
      ...(mongoose.isValidObjectId(runtimeInstanceId) ? [{ _id: runtimeInstanceId }] : []),
      { runtimeInstanceKey: String(runtimeInstanceId || '').trim().toLowerCase() },
    ],
  })

  if (!runtimeInstance) {
    throw buildMutationError({
      status: 404,
      code: 'NOT_FOUND',
      message: 'Runtime instance not found.',
      reason: RUNTIME_INSTANCE_ERROR_REASONS.RUNTIME_INSTANCE_NOT_FOUND,
      details: { runtimeInstanceId },
    })
  }

  const customerId = toIdString(runtimeInstance.customerId)
  const tenantId = toIdString(runtimeInstance.tenantId)
  const runtimeType = normalizeToken(runtimeInstance.runtimeType)

  assertSupportedMutationRuntimeType(runtimeType)

  await assertRuntimePermission({
    actorUserId,
    scopes,
    customerId,
    tenantId,
    permission: 'VMF_VIEW',
  })

  const { customer } = await assertCustomerTenantContext({ customerId, tenantId })
  await assertFeatureEntitlement({
    customerId,
    customer,
    feature: getFeatureForRuntimeType(runtimeType),
  })

  let canViewRawEvidence = false
  try {
    await assertRuntimePermission({
      actorUserId,
      scopes,
      customerId,
      tenantId,
      permission: 'VMF_UPDATE',
    })
    canViewRawEvidence = true
  } catch {
    canViewRawEvidence = false
  }

  return { runtimeInstance, canViewRawEvidence }
}

const resolveRuntimeInstanceForGraphRebuild = async ({ actorUserId, runtimeInstanceId, scopes }) => {
  const runtimeInstance = await RuntimeInstance.findOne({
    am02PreviewBinding: { $exists: false },
    $or: [
      ...(mongoose.isValidObjectId(runtimeInstanceId) ? [{ _id: runtimeInstanceId }] : []),
      { runtimeInstanceKey: String(runtimeInstanceId || '').trim().toLowerCase() },
    ],
  })

  if (!runtimeInstance) {
    throw buildMutationError({
      status: 404,
      code: 'NOT_FOUND',
      message: 'Runtime instance not found.',
      reason: RUNTIME_INSTANCE_ERROR_REASONS.RUNTIME_INSTANCE_NOT_FOUND,
      details: { runtimeInstanceId },
    })
  }

  const customerId = toIdString(runtimeInstance.customerId)
  const tenantId = toIdString(runtimeInstance.tenantId)
  const runtimeType = normalizeToken(runtimeInstance.runtimeType)

  assertSupportedMutationRuntimeType(runtimeType)

  await assertRuntimePermission({
    actorUserId,
    scopes,
    customerId,
    tenantId,
    permission: 'VMF_UPDATE',
  })

  const { customer } = await assertCustomerTenantContext({ customerId, tenantId })
  await assertFeatureEntitlement({
    customerId,
    customer,
    feature: getFeatureForRuntimeType(runtimeType),
  })

  return runtimeInstance
}

const buildMutationAuditPayload = ({
  actorUserId,
  additionalDiff = {},
  runtimeInstance,
  runtimePath,
  previousValue,
  nextValue,
  expectedUpdatedAt,
  updatedAtBefore,
}) => ({
  action: auditService.AUDIT_ACTIONS.RUNTIME_STATE_MUTATED,
  resourceType: auditService.RESOURCE_TYPES.RuntimeInstance,
  resourceId: runtimeInstance._id,
  actorUserId,
  scope: {
    customerId: toIdString(runtimeInstance.customerId),
    tenantId: toIdString(runtimeInstance.tenantId),
    runtimeInstanceId: toIdString(runtimeInstance._id),
    runtimeInstanceKey: runtimeInstance.runtimeInstanceKey,
  },
  diff: {
    runtimePath,
    operation: RUNTIME_PATH_REGISTRY_OPERATIONS.WRITE,
    previousValue,
    nextValue,
    expectedUpdatedAt,
    updatedAtBefore,
    updatedAtAfter: runtimeInstance.updatedAt instanceof Date
      ? runtimeInstance.updatedAt.toISOString()
      : runtimeInstance.updatedAt,
    runtimeType: runtimeInstance.runtimeType,
    frameworkKey: runtimeInstance.frameworkKey,
    packageKey: runtimeInstance.packageKey,
    packageVersion: runtimeInstance.packageVersion,
    ...additionalDiff,
  },
})

const logRuntimeStateMutated = async ({
  actorUserId,
  auditServiceActor,
  additionalDiff = {},
  auditRequest,
  runtimeInstance,
  runtimePath,
  previousValue,
  nextValue,
  expectedUpdatedAt,
  updatedAtBefore,
  session = null,
}) => {
  const auditPayload = buildMutationAuditPayload({
    actorUserId,
    additionalDiff,
    runtimeInstance,
    runtimePath,
    previousValue,
    nextValue,
    expectedUpdatedAt,
    updatedAtBefore,
  })
  if (auditServiceActor) Object.assign(auditPayload, { actorType: 'SERVICE', systemActor: auditServiceActor })
  const auditOptions = {
    throwOnError: true,
    ...(session ? { session } : {}),
  }

  try {
    if (auditRequest) {
      return await auditService.logFromRequest(auditRequest, auditPayload, auditOptions)
    }

    return await auditService.log(auditPayload, auditOptions)
  } catch (err) {
    throw buildMutationError({
      status: 500,
      code: 'RUNTIME_STATE_MUTATION_AUDIT_FAILED',
      message: 'Runtime state mutation audit could not be persisted.',
      reason: RUNTIME_INSTANCE_ERROR_REASONS.RUNTIME_MUTATION_AUDIT_PERSISTENCE_FAILED,
      details: {
        auditError: serializeErrorDetails(err),
      },
    })
  }
}

const normalizeUpdatedAtDate = (updatedAt) => {
  const updatedAtDate = updatedAt instanceof Date ? updatedAt : new Date(updatedAt)
  return Number.isFinite(updatedAtDate.getTime()) ? updatedAtDate : null
}

const serializeErrorDetails = (err) => ({
  name: err?.name || 'Error',
  message: err?.message || 'Unknown error',
  ...(err?.code ? { code: err.code } : {}),
})

const logRuntimeStateRollbackFailure = async ({
  auditError,
  rollbackError = null,
  runtimeInstance,
  runtimePath,
  updatedRuntimeInstance,
}) => auditService.log({
  action: auditService.AUDIT_ACTIONS.RUNTIME_STATE_MUTATED,
  resourceType: auditService.RESOURCE_TYPES.RuntimeInstance,
  resourceId: runtimeInstance?._id,
  actorType: 'SYSTEM',
  systemActor: 'runtime-state-rollback',
  isSystemEvent: true,
  systemEventType: 'RUNTIME_STATE_ROLLBACK_FAILED',
  eventCategory: 'RUNTIME',
  eventSeverity: 'CRITICAL',
  scope: {
    customerId: toIdString(runtimeInstance?.customerId),
    tenantId: toIdString(runtimeInstance?.tenantId),
    runtimeInstanceId: toIdString(runtimeInstance?._id),
    runtimeInstanceKey: runtimeInstance?.runtimeInstanceKey,
  },
  diff: {
    runtimePath,
    reason: RUNTIME_INSTANCE_ERROR_REASONS.RUNTIME_MUTATION_AUDIT_PERSISTENCE_FAILED,
    auditError: serializeErrorDetails(auditError),
    ...(rollbackError ? { rollbackError: serializeErrorDetails(rollbackError) } : {}),
    attemptedRollbackUpdatedAt: updatedRuntimeInstance?.updatedAt instanceof Date
      ? updatedRuntimeInstance.updatedAt.toISOString()
      : updatedRuntimeInstance?.updatedAt,
  },
})

const atomicPersistRuntimeState = async ({
  actorUserId,
  expectedUpdatedAt,
  expectedStateVersion,
  nextFrameworkState,
  nextStateVersion,
  runtimeInstance,
  session = null,
}) => {
  const expectedUpdatedAtDate = normalizeUpdatedAtDate(expectedUpdatedAt)
  if (!expectedUpdatedAtDate) {
    throw buildStaleMutationError({ runtimeInstance, expectedUpdatedAt })
  }

  let canonicalStateVersion
  try {
    canonicalStateVersion = requireCanonicalRuntimeStateVersion(runtimeInstance)
  } catch (error) {
    throw buildMutationError({
      status: error.status || 409,
      code: 'CONFLICT',
      message: error.message,
      reason: RUNTIME_INSTANCE_ERROR_REASONS.RUNTIME_STATE_VERSION_REQUIRED,
      details: {
        ...(error.details || {}),
        expectedStateVersion: expectedStateVersion || null,
      },
    })
  }

  if (canonicalStateVersion !== expectedStateVersion || !nextStateVersion) {
    throw buildMutationError({
      status: 409,
      code: 'CONFLICT',
      message: 'Runtime instance has changed since the renderer projection was loaded.',
      reason: RUNTIME_INSTANCE_ERROR_REASONS.RUNTIME_MUTATION_STALE,
      details: {
        expectedStateVersion,
        currentStateVersion: canonicalStateVersion,
      },
    })
  }

  const updatedRuntimeInstance = await RuntimeInstance.findOneAndUpdate(
    {
      _id: runtimeInstance._id,
      updatedAt: expectedUpdatedAtDate,
      stateVersion: expectedStateVersion,
      am02PreviewBinding: { $exists: false },
      ...controlledReplayIsolationCas(runtimeInstance),
    },
    {
      $set: {
        framework_state: nextFrameworkState,
        ...controlledReplayIsolationWrite(runtimeInstance, nextFrameworkState, session),
        stateVersion: nextStateVersion,
        updatedBy: actorUserId || runtimeInstance.updatedBy || null,
      },
    },
    {
      new: true,
      runValidators: true,
      ...(session ? { session } : {}),
    },
  )

  if (!updatedRuntimeInstance) {
    throw buildStaleMutationError({ runtimeInstance, expectedUpdatedAt, currentUpdatedAt: null })
  }

  return updatedRuntimeInstance
}

const rollbackRuntimeStateMutation = async ({
  previousFrameworkState,
  previousStateVersion,
  previousUpdatedBy,
  runtimeInstance,
  nextStateVersion,
  updatedRuntimeInstance,
}) => {
  const rollbackUpdatedAt = normalizeUpdatedAtDate(updatedRuntimeInstance?.updatedAt)
  if (!rollbackUpdatedAt) return false

  const rolledBackRuntimeInstance = await RuntimeInstance.findOneAndUpdate(
    {
      _id: runtimeInstance._id,
      updatedAt: rollbackUpdatedAt,
      stateVersion: nextStateVersion || updatedRuntimeInstance?.stateVersion,
      ...controlledReplayIsolationCas(updatedRuntimeInstance),
    },
    {
      $set: {
        framework_state: previousFrameworkState,
        stateVersion: previousStateVersion,
        updatedBy: previousUpdatedBy || null,
        ...(controlledReplayIsolationRollback(runtimeInstance).$set || {}),
      },
      ...(controlledReplayIsolationRollback(runtimeInstance).$unset ? { $unset: controlledReplayIsolationRollback(runtimeInstance).$unset } : {}),
    },
    {
      new: true,
      runValidators: true,
    },
  )

  return Boolean(rolledBackRuntimeInstance)
}

const persistMutationWithAudit = async ({
  auditServiceActor,
  receiptTransaction = null,
  preparedStateVersion = null,
  acquisitionContext = null,
  actorUserId,
  additionalDiff = {},
  auditRequest,
  runtimeInstance,
  nextFrameworkState,
  previousFrameworkState,
  previousUpdatedBy,
  runtimePath,
  previousValue,
  nextValue,
  rebuiltIntelligenceGraph = null,
  expectedUpdatedAt,
  updatedAtBefore,
}) => {
  const auditRef = String(auditRequest?.requestId || '').trim()
  if (auditRef && rebuiltIntelligenceGraph && isPlainObject(rebuiltIntelligenceGraph.build)) {
    rebuiltIntelligenceGraph = attachRuntimeIntelligenceGraphAuditRef(
      rebuiltIntelligenceGraph,
      auditRef,
    )
    nextFrameworkState = {
      ...nextFrameworkState,
      intelligence_graph: rebuiltIntelligenceGraph,
    }
  }

  let previousStateVersion
  let nextStateVersion
  try {
    previousStateVersion = requireCanonicalRuntimeStateVersion(runtimeInstance)
    if (preparedStateVersion !== null && !/^rsv2:[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(preparedStateVersion)) {
      throw new Error('A server-generated state version is required.')
    }
    nextStateVersion = preparedStateVersion === null ? createNextRuntimeStateVersion(previousStateVersion)
      : requireCanonicalRuntimeStateVersion({ stateVersion: preparedStateVersion })
    if (nextStateVersion === previousStateVersion) throw new Error('A new state version is required.')
  } catch (error) {
    throw buildMutationError({
      status: error.status || 409,
      code: 'CONFLICT',
      message: error.message,
      reason: RUNTIME_INSTANCE_ERROR_REASONS.RUNTIME_STATE_VERSION_REQUIRED,
      details: error.details || {},
    })
  }
  const stateMutationTimestamp = updatedAtBefore || new Date()
  additionalDiff = { ...additionalDiff, ...controlledReplayIsolationAudit(runtimeInstance, nextFrameworkState) }

  if (mongoose.connection.readyState === 1) {
    let updatedRuntimeInstance = null
    let graphLifecycle = null
    let sourceRollover = null
    let replayedReceipt = null
    const persist = async (session) => {
        if (receiptTransaction) {
          replayedReceipt = await receiptTransaction.before(session)
          if (replayedReceipt) return
        }
        updatedRuntimeInstance = await atomicPersistRuntimeState({
          actorUserId,
          expectedUpdatedAt,
          expectedStateVersion: previousStateVersion,
          nextFrameworkState,
          nextStateVersion,
          runtimeInstance,
          session,
        })
        // Mongoose may minimize empty metadata while casting the root update.
        // Hash/project the exact saved representation, within the same transaction.
        const persisted = await RuntimeInstance.collection.findOne({
          _id: runtimeInstance._id,
          customerId: runtimeInstance.customerId,
          tenantId: runtimeInstance.tenantId,
          runtimeInstanceKey: runtimeInstance.runtimeInstanceKey,
          stateVersion: nextStateVersion,
          am02PreviewBinding: { $exists: false },
        }, { session, projection: { framework_state: 1 } })
        if (!persisted?.framework_state || typeof persisted.framework_state !== 'object'
          || Array.isArray(persisted.framework_state)) {
          throw buildMutationError({
            status: 409,
            code: 'CONFLICT',
            message: 'Saved runtime state could not be read for its V2 source projection.',
            reason: RUNTIME_INSTANCE_ERROR_REASONS.RUNTIME_STATE_VERSION_REQUIRED,
          })
        }
        sourceRollover = await stageRuntimeStateSourceRollover({
          runtimeInstance,
          expectedStateVersion: previousStateVersion,
          nextStateVersion,
          nextFrameworkState: persisted.framework_state,
          mutationTimestamp: stateMutationTimestamp,
          session,
        })
        graphLifecycle = await stageRuntimeStateGraphSourceMutation({
          runtimeInstance,
          expectedStateVersion: previousStateVersion,
          graphWillRebuild: Boolean(rebuiltIntelligenceGraph),
          session,
        })
        if (String(graphLifecycle.migrationReceiptId || '')
          !== String(sourceRollover.migrationReceiptId || '')) {
          throw buildMutationError({
            status: 409,
            code: 'CONFLICT',
            message: 'Runtime V2 source and graph receipt lineage do not match.',
            reason: RUNTIME_INSTANCE_ERROR_REASONS.RUNTIME_STATE_VERSION_REQUIRED,
          })
        }
        const saveAudit = await withMailgunCheck('audit_write', () => logRuntimeStateMutated({
          actorUserId,
          auditServiceActor,
          additionalDiff: {
            ...additionalDiff,
            runtimeStateGraph: {
              previousSnapshotId: graphLifecycle.previousSnapshotId,
              stateStatus: graphLifecycle.status,
            },
            runtimeStateSource: {
              counts: sourceRollover.counts,
              sourceSetHash: sourceRollover.sourceSetHash,
            },
          },
          auditRequest,
          runtimeInstance: updatedRuntimeInstance,
          runtimePath,
          previousValue,
          nextValue,
          expectedUpdatedAt,
          updatedAtBefore,
          session,
        }))
        if (acquisitionContext) await recordAcquisitionTerminal({ context: acquisitionContext,
          pack: nextValue, outputStateVersion: nextStateVersion, saveAudit, session })
        if (receiptTransaction) await receiptTransaction.after(session, updatedRuntimeInstance, saveAudit)
    }
    if (acquisitionContext) {
      acquisitionContext.rootPersistenceStarted = true
      await withAcquisitionTransaction(persist, acquisitionContext)
    } else {
      await withMailgunCheck('transaction', async () => {
        const session = await mongoose.startSession()
        try { await session.withTransaction(() => withMailgunCheck('governed_admission', () => persist(session)), receiptTransaction ? {
          readConcern: { level: 'snapshot' }, writeConcern: { w: 'majority' }, timeoutMS: 12000, maxCommitTimeMS: 2000,
        } : undefined) }
        finally { await session.endSession() }
      })
    }
    if (replayedReceipt) return { replayedReceipt }
    return withMailgunCheck('graph_finalization', async () => {
      const finalized = await finalizeRuntimeStateGraphSourceMutation({
        actorUserId,
        auditServiceActor,
        graph: rebuiltIntelligenceGraph,
        migrationReceiptId: graphLifecycle?.migrationReceiptId,
        runtimeInstance: updatedRuntimeInstance,
      })
      if (receiptTransaction && finalized.status === 'PROMOTION_FAILED') {
        throw buildMutationError({ status: 503, code: receiptTransaction.failureCode || 'EVIDENCE_PACKAGE_FINALIZATION_UNVERIFIED',
          message: receiptTransaction.failureMessage || 'Batch decisions were committed, but graph readback is unavailable. Inspect the original request result before continuing.',
          details: { sourceMutationCommitted: true, requestKey: receiptTransaction.requestKey,
            receiptId: receiptTransaction.receiptId?.() ?? null } })
      }
      return finalized.runtimeInstance
    })
  }

  if (acquisitionContext) throw buildMutationError({ status: 503, code: 'SERVICE_UNAVAILABLE',
    message: 'Acquisition transactional storage is unavailable.', reason: 'ACQUISITION_STORAGE_UNAVAILABLE' })
  if (receiptTransaction) throw buildMutationError({ status: 503, code: 'SERVICE_UNAVAILABLE',
    message: receiptTransaction.storageMessage || 'Batch review requires transactional storage.' })

  const updatedRuntimeInstance = await atomicPersistRuntimeState({
    actorUserId,
    expectedUpdatedAt,
    expectedStateVersion: previousStateVersion,
    nextFrameworkState,
    nextStateVersion,
    runtimeInstance,
  })

  try {
    await logRuntimeStateMutated({
      actorUserId,
      additionalDiff,
      auditRequest,
      runtimeInstance: updatedRuntimeInstance,
      runtimePath,
      previousValue,
      nextValue,
      expectedUpdatedAt,
      updatedAtBefore,
    })
  } catch (err) {
    try {
      const rollbackSucceeded = await rollbackRuntimeStateMutation({
        previousFrameworkState,
        previousStateVersion,
        previousUpdatedBy,
        runtimeInstance,
        nextStateVersion,
        updatedRuntimeInstance,
      })
      if (!rollbackSucceeded) {
        err.details = {
          ...(err.details || {}),
          rollbackFailed: true,
        }
        await logRuntimeStateRollbackFailure({
          auditError: err,
          runtimeInstance,
          runtimePath,
          updatedRuntimeInstance,
        })
      }
    } catch (rollbackErr) {
      err.details = {
        ...(err.details || {}),
        rollbackFailed: true,
        rollbackError: serializeErrorDetails(rollbackErr),
      }
      await logRuntimeStateRollbackFailure({
        auditError: err,
        rollbackError: rollbackErr,
        runtimeInstance,
        runtimePath,
        updatedRuntimeInstance,
      })
    }
    throw err
  }

  return updatedRuntimeInstance
}

const resolvePackageForAdvance = async (packageId) => {
  const packageRecord = await FrameworkPackage.findById(packageId)
  if (packageRecord && typeof packageRecord.toObject === 'function') {
    return packageRecord.toObject()
  }
  return packageRecord
}

const resolveUIContractForAdvance = async ({ frameworkPackage, runtimeInstance }) => {
  const uiContractKey = normalizeSectionKey(resolveRuntimeUIContractKey(frameworkPackage, runtimeInstance))
  if (!uiContractKey) return null

  return UIContract.findOne({
    uiContractKey,
    status: UI_CONTRACT_STATUSES.ACTIVE,
    frameworkKeys: normalizeToken(frameworkPackage?.frameworkKey),
  }).lean()
}

const resolveRuntimePathRecordsForAdvance = async ({ frameworkPackage }) => {
  const runtimePaths = (Array.isArray(frameworkPackage?.sections) ? frameworkPackage.sections : [])
    .map((section) => normalizeRuntimePath(section?.runtimePath))
    .filter(Boolean)

  if (runtimePaths.length === 0) return new Map()

  const rows = await RuntimePathRegistry.find({
    pathKey: { $in: [...new Set(runtimePaths)] },
    status: RUNTIME_PATH_REGISTRY_STATUSES.ACTIVE,
    frameworkKeys: normalizeToken(frameworkPackage?.frameworkKey),
  }).lean()

  return new Map(
    (Array.isArray(rows) ? rows : [])
      .map((row) => [normalizeRuntimePath(row?.pathKey), row]),
  )
}

const buildUISectionIndexForAdvance = (uiContract) => {
  const sections = Array.isArray(uiContract?.sections) ? uiContract.sections : []
  return new Map(
    sections
      .map((section) => {
        const sectionKey = normalizeSectionKey(section?.sectionKey)
        const runtimePath = normalizeRuntimePath(section?.runtimePath)
        return sectionKey && runtimePath ? [`${sectionKey}::${runtimePath}`, section] : null
      })
      .filter(Boolean),
  )
}

const buildProjectableSectionsForAdvance = ({ frameworkPackage, runtimePathRecords, uiContract }) => {
  const packageSections = Array.isArray(frameworkPackage?.sections) ? frameworkPackage.sections : []
  const uiSectionsByExactKey = buildUISectionIndexForAdvance(uiContract)

  return packageSections
    .filter((section) => !isRuntimeManagedSection(section))
    .map((packageSection, packageIndex) => {
      const sectionKey = normalizeSectionKey(packageSection?.sectionKey || packageSection?.key)
      const runtimePath = normalizeRuntimePath(packageSection?.runtimePath)
      if (!sectionKey || !runtimePath) return null

      const runtimePathRecord = runtimePathRecords.get(runtimePath)
      const allowedOperations = Array.isArray(runtimePathRecord?.allowedOperations)
        ? runtimePathRecord.allowedOperations.map(normalizeToken)
        : []
      if (!runtimePathRecord || !allowedOperations.includes(RUNTIME_PATH_REGISTRY_OPERATIONS.READ)) {
        return null
      }

      const uiSection = uiSectionsByExactKey.get(`${sectionKey}::${runtimePath}`) || null
      if (uiSection?.isVisible === false) return null

      return {
        sectionKey,
        runtimePath,
        displayOrder: Number.isFinite(Number(uiSection?.displayOrder))
          ? Number(uiSection.displayOrder)
          : Number.isFinite(Number(runtimePathRecord.displayOrder))
            ? Number(runtimePathRecord.displayOrder)
            : (packageIndex + 1) * 10,
      }
    })
    .filter(Boolean)
    .sort((left, right) => left.displayOrder - right.displayOrder || left.sectionKey.localeCompare(right.sectionKey))
}

const buildSaveAndNextAdvance = async ({ runtimeInstance, runtimePath, requested }) => {
  if (!requested) return undefined

  const currentRuntimePath = normalizeRuntimePath(runtimePath)
  const fallbackCurrentSectionKey = getSectionKeyFromRuntimePath(currentRuntimePath)
  const unavailableAdvance = {
    requested: true,
    hasNext: false,
    currentRuntimePath,
    currentSectionKey: fallbackCurrentSectionKey,
    nextRuntimePath: '',
    nextSectionKey: '',
    reason: 'END_OF_GUIDED_SECTIONS',
  }

  let projectableSections = []
  let packageHasCurrentSection = false
  try {
    const frameworkPackage = await resolvePackageForAdvance(runtimeInstance?.packageId)
    const [uiContract, runtimePathRecords] = await Promise.all([
      resolveUIContractForAdvance({ frameworkPackage, runtimeInstance }),
      resolveRuntimePathRecordsForAdvance({ frameworkPackage }),
    ])
    const packageSections = Array.isArray(frameworkPackage?.sections) ? frameworkPackage.sections : []
    packageHasCurrentSection = packageSections.some((section) =>
      normalizeRuntimePath(section?.runtimePath) === currentRuntimePath,
    )
    projectableSections = buildProjectableSectionsForAdvance({
      frameworkPackage,
      runtimePathRecords,
      uiContract,
    })
  } catch {
    return {
      ...unavailableAdvance,
      reason: 'ADVANCE_RESOLUTION_FAILED',
    }
  }

  if (projectableSections.length === 0) {
    return {
      ...unavailableAdvance,
      reason: packageHasCurrentSection
        ? 'CURRENT_SECTION_NOT_PROJECTABLE'
        : 'PACKAGE_SECTIONS_NOT_PROJECTED',
    }
  }

  const currentIndex = projectableSections.findIndex((section) =>
    section.runtimePath === currentRuntimePath,
  )

  if (currentIndex < 0) {
    return {
      ...unavailableAdvance,
      reason: 'CURRENT_SECTION_NOT_PROJECTABLE',
    }
  }

  const currentSection = projectableSections[currentIndex]
  const currentSectionKey = normalizeSectionKey(currentSection?.sectionKey)
    || fallbackCurrentSectionKey
  const nextSection = projectableSections[currentIndex + 1]

  if (!nextSection) {
    return {
      ...unavailableAdvance,
      currentSectionKey,
    }
  }

  const nextRuntimePath = normalizeRuntimePath(nextSection.runtimePath)
  return {
    requested: true,
    hasNext: true,
    currentRuntimePath,
    currentSectionKey,
    nextRuntimePath,
    nextSectionKey: normalizeSectionKey(nextSection.sectionKey)
      || getSectionKeyFromRuntimePath(nextRuntimePath),
    reason: '',
  }
}

export const mutateRuntimeState = async ({
  actorUserId,
  auditRequest,
  scopes,
  runtimeInstanceId,
  payload,
} = {}) => {
  const runtimePath = normalizeRuntimePath(payload?.runtimePath)
  const operation = normalizeToken(payload?.operation)
  const value = payload?.value
  const expectedUpdatedAt = payload?.expectedUpdatedAt
  const saveAndNextRequested = payload?.saveAndNext === true

  if (operation !== RUNTIME_PATH_REGISTRY_OPERATIONS.WRITE) {
    throw buildMutationError({
      status: 422,
      code: 'VALIDATION_FAILED',
      message: 'Runtime state mutation only supports WRITE in Sprint 1.',
      reason: RUNTIME_INSTANCE_ERROR_REASONS.RUNTIME_MUTATION_INVALID_PATH,
      details: { operation, supportedOperations: [RUNTIME_PATH_REGISTRY_OPERATIONS.WRITE] },
    })
  }

  assertSafeRuntimePathParts(runtimePath)

  const runtimeInstance = await resolveRuntimeInstanceForMutation({
    actorUserId,
    runtimeInstanceId,
    scopes,
  })

  assertRuntimeEditable(runtimeInstance)
  assertExpectedUpdatedAt({ runtimeInstance, expectedUpdatedAt })
  await assertRuntimePathWritable({
    frameworkKey: runtimeInstance.frameworkKey,
    runtimePath,
    value,
  })

  const writePackage = await resolvePackageForAdvance(runtimeInstance.packageId)
  if (!writePackage) throw buildMutationError({ status: 409, code: 'CONFLICT',
    message: 'The package must resolve before customer section input can be changed.',
    reason: 'RUNTIME_MANAGED_PACKAGE_PROOF_MISSING' })
  assertRuntimeManagedCustomerWrite({ frameworkPackage: writePackage, runtimePath })

  const previousFrameworkState = cloneValue(runtimeInstance.framework_state || {})
  const previousUpdatedBy = runtimeInstance.updatedBy
  const updatedAtBefore = runtimeInstance.updatedAt instanceof Date
    ? runtimeInstance.updatedAt.toISOString()
    : runtimeInstance.updatedAt
  const { nextFrameworkState: frameworkStateAfterWrite, previousValue } = setValueAtPath({
    frameworkState: runtimeInstance.framework_state || {},
    runtimePath,
    value,
  })
  const nextFrameworkState = invalidateSectionMutationEvidence({
    nextFrameworkState: frameworkStateAfterWrite,
    runtimePath,
  })

  const graphRebuild = /^framework_state\.sections\.[^.]+$/.test(runtimePath)
    ? await rebuildRuntimeIntelligenceGraphForMutation({
        actorUserId,
        buildTrigger: RUNTIME_INTELLIGENCE_GRAPH_BUILD_TRIGGERS.SECTION_INPUT_UPDATED,
        frameworkPackage: writePackage,
        nextFrameworkState,
        previousFrameworkState,
        runtimeInstance,
      })
    : null

  const updatedRuntimeInstance = await persistMutationWithAudit({
    actorUserId,
    additionalDiff: graphRebuild?.auditDiff,
    auditRequest,
    runtimeInstance,
    nextFrameworkState: graphRebuild?.nextFrameworkState || nextFrameworkState,
    rebuiltIntelligenceGraph: graphRebuild?.graph,
    previousFrameworkState,
    previousUpdatedBy,
    runtimePath,
    previousValue,
    nextValue: cloneValue(value),
    expectedUpdatedAt,
    updatedAtBefore,
  })

  const response = {
    runtimeInstance: {
      id: toIdString(updatedRuntimeInstance._id),
      runtimeInstanceKey: updatedRuntimeInstance.runtimeInstanceKey,
      runtimeType: updatedRuntimeInstance.runtimeType,
      status: updatedRuntimeInstance.status,
      executionStatus: updatedRuntimeInstance.executionStatus,
      updatedAt: updatedRuntimeInstance.updatedAt instanceof Date
        ? updatedRuntimeInstance.updatedAt.toISOString()
        : updatedRuntimeInstance.updatedAt,
    },
    mutation: {
      runtimePath,
      operation: RUNTIME_PATH_REGISTRY_OPERATIONS.WRITE,
      previousValue,
      value: cloneValue(value),
    },
  }

  const advance = await buildSaveAndNextAdvance({
    runtimeInstance: updatedRuntimeInstance,
    runtimePath,
    requested: saveAndNextRequested,
  })

  if (advance) {
    response.advance = advance
  }

  return response
}

const writableSectionUploadTarget = async (runtimeInstance, payload) => {
  const frameworkPackage = await resolvePackageForAdvance(runtimeInstance.packageId)
  const target = resolveSectionEvidenceTarget({ frameworkPackage, payload })
  await assertSectionEvidenceTargetProjectable({ frameworkPackage, runtimeInstance, target })
  await assertRuntimeSectionPathWritable({ frameworkKey: runtimeInstance.frameworkKey, runtimePath: target.runtimePath })
  return { frameworkPackage, target }
}

export const authorizeDocumentUpload = async ({ scopes, actorUserId, runtimeInstanceId, purpose, sectionKey, runtimePath, customerId, tenantId }) => {
  const runtimeInstance = await resolveRuntimeInstanceForMutation({ scopes, actorUserId, runtimeInstanceId })
  if ((customerId !== undefined && toIdString(customerId) !== toIdString(runtimeInstance.customerId))
    || (tenantId !== undefined && toIdString(tenantId) !== toIdString(runtimeInstance.tenantId))) {
    throw buildMutationError({ status: 404, code: 'NOT_FOUND', message: 'Runtime instance not found.',
      reason: RUNTIME_INSTANCE_ERROR_REASONS.RUNTIME_INSTANCE_NOT_FOUND })
  }
  assertRuntimeEditable(runtimeInstance)
  if (purpose === 'section') {
    const { target } = await writableSectionUploadTarget(runtimeInstance, { sectionKey, runtimePath })
    return documentUploadScope({ runtimeInstance, actorUserId, purpose, sectionKey: target.sectionKey })
  }
  if (purpose !== 'context' || sectionKey || runtimePath) throw buildMutationError({
    status: 422, code: 'VALIDATION_FAILED', message: 'Invalid document upload target.',
    reason: RUNTIME_INSTANCE_ERROR_REASONS.RUNTIME_ACTION_TARGET_MISMATCH,
  })
  return documentUploadScope({ runtimeInstance, actorUserId, purpose })
}

const assertInlineDocumentSizes = documents => {
  const limit = documentUploadPolicy.maxBatchBytes
  let totalUpperBound = 0
  const needsMeasurement = documents.some(doc => {
    // The entire encoded string, including any Data URL prefix, bounds its decoded bytes.
    const bound = Buffer.byteLength(doc?.textContent || '') + (doc?.contentBase64?.length || 0)
    totalUpperBound += bound
    const perFile = documentSourceFileLimit(doc)
    return bound > perFile || doc.sizeBytes > perFile || totalUpperBound > limit
  })
  if (!needsMeasurement) return
  let bytes = 0
  for (const document of documents) {
    const measured = decodeDocumentBuffer(document).length
    const perFile = documentSourceFileLimit(document)
    if (measured > perFile || document.sizeBytes > perFile) throw buildMutationError({ status: 413, code: 'PAYLOAD_TOO_LARGE',
      message: 'The document exceeds the current upload size limit.', reason: 'DOCUMENT_UPLOAD_FILE_TOO_LARGE' })
    bytes += measured
    if (bytes > limit) throw buildMutationError({ status: 413, code: 'PAYLOAD_TOO_LARGE',
      message: 'The selected documents exceed the current combined upload size limit.', reason: 'DOCUMENT_UPLOAD_BATCH_TOO_LARGE' })
  }
}

export const withRuntimeDocumentUploads = async (args, purpose, operation) => {
  const documents = args.payload?.documentSources
  if (!documents?.some(document => document?.uploadId)) {
    if (documents?.length) assertInlineDocumentSizes(documents)
    return operation(args)
  }
  const { actorUserId, scopes, runtimeInstanceId, payload } = args
  if (payload.customerSuppliedResearch !== undefined || payload.customerReportUrl !== undefined) validateCustomerReportSubmission(payload)
  const scope = await authorizeDocumentUpload({ actorUserId, scopes, runtimeInstanceId, purpose,
    sectionKey: payload.sectionKey, runtimePath: payload.runtimePath })
  return withStagedDocuments({ documents, scope, requestKey: purpose === 'context' ? payload.requestKey : undefined },
    resolved => operation({ ...args, payload: { ...payload, documentSources: resolved } }))
}

export const updateRuntimeDiscoveryInputs = (args = {}) => withRuntimeDocumentUploads(args, 'context', saveDiscoveryInputs)

const saveDiscoveryInputs = async ({
  actorUserId,
  auditRequest,
  scopes,
  runtimeInstanceId,
  payload,
} = {}) => {
  const expectedUpdatedAt = payload?.expectedUpdatedAt
  const customerReport = validateCustomerReportSubmission(payload)
  // Existing server-only synthetic policy switch. Request bodies cannot enable retention.
  const retainWebsiteOriginals = Boolean(customerReport) || process.env.FS006_ORIGINAL_FIXTURE_ENABLED === 'true'
  let selectedRuntime
  if (retainWebsiteOriginals) {
    requireOriginal(process.env.APP_ENV === 'development'
      && (customerReport ? process.env.NODE_ENV === 'development' : process.env.NODE_ENV !== 'production'),
    customerReport ? 'ENVIRONMENT_DENIED' : 'FIXTURE_DISABLED', 403)
    requireOriginal(typeof payload?.requestKey === 'string'
      && /^[a-f0-9]{8}-[a-f0-9]{4}-[1-5][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(payload.requestKey), 'ACQUISITION_IDENTITY_REQUIRED', 422)
    selectedRuntime = await getRuntimeInstance({ scopes, runtimeInstanceId,
      customerId: scopes?.customer?._id, tenantId: scopes?.tenant?._id,
      projection: '_id customerId tenantId', maxTimeMS: 2000, metadataMaxTimeMS: 2000 })
  }
  const runtimeInstance = await resolveRuntimeInstanceForMutation({ actorUserId, runtimeInstanceId, scopes })
  if (customerReport) await assertFreshPublicResearchPermission({ runtime: runtimeInstance, actorUserId, scopes, permission: 'VMF_UPDATE' })
  if (retainWebsiteOriginals) {
    requireOriginal(selectedRuntime && toIdString(selectedRuntime._id || selectedRuntime.id) === toIdString(runtimeInstance._id)
      && toIdString(selectedRuntime.customerId) === toIdString(runtimeInstance.customerId)
      && toIdString(selectedRuntime.tenantId) === toIdString(runtimeInstance.tenantId), 'SCOPE_INVALID', 403)
  }

  const acquisitionContext = await lookupAcquisitionRequest({ runtimeInstance, payload, actorUserId,
    actionKey: 'SAVE_DISCOVERY_INPUTS', auditRequest })
  if (acquisitionContext?.replay) return { acquisitionRun: acquisitionContext.replay }

  assertRuntimeEditable(runtimeInstance)
  assertExpectedUpdatedAt({ runtimeInstance, expectedUpdatedAt })

  if (customerReport) {
    const { requireOriginalContentIndexes } = await import('./evidenceOriginalContentService.js')
    await requireOriginalContentIndexes()
  }

  const previousFrameworkState = cloneValue(runtimeInstance.framework_state || {})
  const previousUpdatedBy = runtimeInstance.updatedBy
  const previousEvidencePack = cloneValue(previousFrameworkState.evidence_pack || {})
  const updatedAtBefore = runtimeInstance.updatedAt instanceof Date
    ? runtimeInstance.updatedAt.toISOString()
    : runtimeInstance.updatedAt
  let builtEvidencePack
  const originalAcquisitions = retainWebsiteOriginals ? [] : undefined
  try {
  if (acquisitionContext) await startAcquisitionRun(acquisitionContext, payload?.inputs || {})
  const build = () => buildDiscoveryEvidencePack({
    scopes,
    acquisitionProfile: payload?.acquisitionProfile,
    actorUserId,
    documentSources: payload?.documentSources,
    inputs: payload?.inputs || {},
    previousEvidencePack,
    reason: 'SAVE_DISCOVERY_INPUTS',
    runtimeInstance,
    originalAcquisitions,
    ...(customerReport ? { customerSuppliedResearch: customerReport, customerReportUrl: payload.customerReportUrl } : {}),
    acquisitionExecution: acquisitionContext,
  })
  builtEvidencePack = acquisitionContext ? await executeAcquisitionBuild(acquisitionContext, build) : await build()
  if (customerReport) for (const acquisition of originalAcquisitions) {
    assertCustomerReportOriginalFits(acquisition.sourceRegistryEntry, runtimeInstance)
  }
  if (acquisitionContext) {
    bindAcquisitionSourceProcessing(acquisitionContext, builtEvidencePack)
    builtEvidencePack.acquisition.runId = acquisitionContext.runId
  }
  const nextEvidencePack = attachDiscoveryRegistrationAuditRef(
    builtEvidencePack,
    auditRequest?.requestId,
    previousEvidencePack,
  )
  await assertRuntimeEvidencePackWritable({
    frameworkKey: runtimeInstance.frameworkKey,
    value: nextEvidencePack,
  })
  const nextFrameworkState = {
    ...previousFrameworkState,
    evidence_pack: nextEvidencePack,
  }
  const graphRebuild = await rebuildRuntimeIntelligenceGraphForMutation({
    actorUserId,
    buildTrigger: RUNTIME_INTELLIGENCE_GRAPH_BUILD_TRIGGERS.EVIDENCE_UPDATED,
    nextFrameworkState,
    previousFrameworkState,
    runtimeInstance,
  })

  const updatedRuntimeInstance = await persistMutationWithAudit({
    acquisitionContext,
    actorUserId,
    additionalDiff: graphRebuild.auditDiff,
    auditRequest,
    runtimeInstance,
    nextFrameworkState: graphRebuild.nextFrameworkState,
    rebuiltIntelligenceGraph: graphRebuild.graph,
    previousFrameworkState,
    previousUpdatedBy,
    runtimePath: DISCOVERY_EVIDENCE_PACK_PATH,
    previousValue: previousEvidencePack,
    nextValue: cloneValue(nextEvidencePack),
    expectedUpdatedAt,
    updatedAtBefore,
  })

  const acquisitionRun = acquisitionContext ? await readCommittedAcquisition(acquisitionContext) : undefined
  let currentRuntime = updatedRuntimeInstance
  const originalReceipts = []
  if (originalAcquisitions?.length) {
    // Acquisition already committed. A retention failure must never turn it into
    // an apparent rolled-back acquisition or trigger handleAcquisitionFailure.
    try {
      requireOriginal(acquisitionRun && ['SUCCEEDED', 'PARTIALLY_SUCCEEDED'].includes(acquisitionRun.status), 'ACQUISITION_UNCONFIRMED', 503)
      const { captureAcquiredWebsiteOriginalContent, captureAcquiredDocumentOriginalContent } = await import('./evidenceOriginalContentService.js')
      for (const acquisition of originalAcquisitions) {
        const sourceId = acquisition.sourceRegistryEntry.sourceId
        const digest = crypto.createHash('sha256').update(JSON.stringify({ runId: acquisitionContext.runId,
          requestKey: acquisitionContext.requestKey, sourceId })).digest('hex')
        const requestKey = `${digest.slice(0, 8)}-${digest.slice(8, 12)}-4${digest.slice(13, 16)}-8${digest.slice(17, 20)}-${digest.slice(20, 32)}`
        const captureOriginal = hasAcquiredDocumentOriginal(acquisition) ? captureAcquiredDocumentOriginalContent : captureAcquiredWebsiteOriginalContent
        const receipt = await captureOriginal({ actorUserId, auditRequest, scopes, runtimeInstanceId,
          sourceId, acquisition, payload: { requestKey, expectedStateVersion: currentRuntime.stateVersion,
            expectedUpdatedAt: new Date(currentRuntime.updatedAt).toISOString() } })
        originalReceipts.push({ sourceId, ...receipt })
        currentRuntime = await resolveRuntimeInstanceForMutation({ actorUserId, scopes, runtimeInstanceId })
      }
    } catch (error) {
      throw Object.assign(originalError('ADAPTER_UNCONFIRMED', 503), { details: { reason: 'ADAPTER_UNCONFIRMED',
        sourceMutationCommitted: true, runId: acquisitionContext?.runId,
        acquisitionOutputStateVersion: updatedRuntimeInstance.stateVersion,
        originalFailureCode: /^EVIDENCE_ORIGINAL_[A-Z_]+$/.test(error.code || '') ? error.code : 'OWNER_UNAVAILABLE',
        originalOperationCommitted: error.details?.originalOperationCommitted === true || error.details?.sourceMutationCommitted === true,
        completedOriginalReceipts: originalReceipts,
        unconfirmedSourceIds: originalAcquisitions.slice(originalReceipts.length).map(row => row.sourceRegistryEntry.sourceId) } })
    }
  }
  const response = buildDiscoveryMutationResponse({
    runtimeInstance: currentRuntime,
    evidencePack: originalAcquisitions ? currentRuntime.framework_state.evidence_pack : nextEvidencePack,
    previousEvidencePack,
  })
  if (acquisitionContext) response.acquisitionRun = acquisitionRun
  if (originalAcquisitions) response.originalRetention = { status: originalAcquisitions.length
    ? customerReport ? 'COMPLETE_DEV_TEST' : 'COMPLETE_DEV_TEST_FIXTURE'
    : (payload?.documentSources !== undefined ? 'NO_NEW_ORIGINALS' : 'NO_NEW_URL_ORIGINALS'),
    acquisitionOutputStateVersion: updatedRuntimeInstance.stateVersion, currentStateVersion: currentRuntime.stateVersion,
    receipts: originalReceipts }
  return response
  } catch (error) {
    if (error.details?.sourceMutationCommitted) throw error
    if (acquisitionContext) return handleAcquisitionFailure(acquisitionContext, error, builtEvidencePack)
    throw error
  }
}

export const acceptRuntimeDiscovery = async ({
  actorUserId,
  auditRequest,
  scopes,
  runtimeInstanceId,
  payload,
} = {}) => {
  const expectedUpdatedAt = payload?.expectedUpdatedAt
  const runtimeInstance = await resolveRuntimeInstanceForMutation({
    actorUserId,
    runtimeInstanceId,
    scopes,
  })

  assertRuntimeEditable(runtimeInstance)
  assertExpectedUpdatedAt({ runtimeInstance, expectedUpdatedAt })

  const previousFrameworkState = cloneValue(runtimeInstance.framework_state || {})
  const previousUpdatedBy = runtimeInstance.updatedBy
  const previousEvidencePack = cloneValue(previousFrameworkState.evidence_pack || {})
  const updatedAtBefore = runtimeInstance.updatedAt instanceof Date
    ? runtimeInstance.updatedAt.toISOString()
    : runtimeInstance.updatedAt

  assertDiscoveryEvidenceAcceptable(previousEvidencePack)

  const acceptedAt = new Date().toISOString()
  const previousEvidenceObjects = normalizeDiscoveryEvidenceObjects({
    acquisitionProfile: previousEvidencePack.acquisition?.profile || previousEvidencePack.acquisitionProfile,
    createdAt: previousEvidencePack.refreshedAt || acceptedAt,
    evidenceObjects: previousEvidencePack.evidenceObjects,
    inputs: previousEvidencePack.inputs,
    sourceRegistry: previousEvidencePack.sourceRegistry || previousEvidencePack.acquisition?.sourceRegistry,
    sources: previousEvidencePack.lineage?.sources || [],
  })
  const acceptedEvidenceObjects = acceptPendingDiscoveryEvidenceObjects({
    acceptedAt,
    actorUserId,
    evidenceObjects: previousEvidenceObjects,
  })
  const sourceRegistry = buildDiscoverySourceRegistry({
    capturedAt: previousEvidencePack.refreshedAt || acceptedAt,
    evidenceObjects: acceptedEvidenceObjects,
    sourceRegistry: previousEvidencePack.sourceRegistry,
    sources: previousEvidencePack.lineage?.sources || [],
  })
  const reviewSummary = buildDiscoveryEvidenceReviewSummary(acceptedEvidenceObjects)
  const acceptedScopedViews = buildAcceptedDiscoveryScopedViews({
    acquisitionProfile: previousEvidencePack.acquisition?.profile || previousEvidencePack.acquisitionProfile,
    evidenceObjects: acceptedEvidenceObjects,
    inputHash: previousEvidencePack.evidence?.inputHash || '',
    previousScopedViews: previousEvidencePack.scoped_views || previousEvidencePack.scopedViews || {},
    refreshedAt: previousEvidencePack.refreshedAt || acceptedAt,
  })
  const previousCoverage = previousEvidencePack.acquisition?.coverage || previousEvidencePack.evidence?.coverage || {}
  const hasCoverageSummary = isPlainObject(previousCoverage) && Object.keys(previousCoverage).length > 0
  const acceptedCoverage = hasCoverageSummary
    ? buildAcceptedDiscoveryCoverage({
        ...previousCoverage,
        sourceCount: sourceRegistry.length || previousCoverage.sourceCount,
        evidenceObjectCount: reviewSummary.evidenceObjectCount,
        rejectedEvidenceCount: reviewSummary.rejectedEvidenceCount,
      })
    : null
  const healthInput = {
    acquisitionProfile: previousEvidencePack.acquisition?.profile || previousEvidencePack.acquisitionProfile,
    contradictionReviews: previousEvidencePack.contradictionReviews,
    runtimeInstanceId: toIdString(runtimeInstance._id),
    coverage: {
      ...(acceptedCoverage || {}),
      confidence: previousEvidencePack.acquisition?.confidence || previousEvidencePack.evidence?.confidence,
    },
    evidenceObjects: acceptedEvidenceObjects,
    lastAcquisitionDate: previousEvidencePack.refreshedAt || acceptedAt,
    sourceRegistry,
  }
  const currentHealth = buildDiscoveryHealth({ ...healthInput,
    contradictionReviewEpoch: previousEvidencePack.contradictionReviewEpoch })
  const contradictionReviewEpoch = acceptanceContradictionReviewEpoch({ previousEvidencePack,
    evidenceObjects: acceptedEvidenceObjects, sourceRegistry,
    candidates: currentHealth.contradictionCandidates, runtimeInstanceId: toIdString(runtimeInstance._id) })
  const discoveryHealth = contradictionReviewEpoch === previousEvidencePack.contradictionReviewEpoch
    ? currentHealth : buildDiscoveryHealth({ ...healthInput, contradictionReviewEpoch })
  applyInboundReviewToCoverage(acceptedCoverage, discoveryHealth, acceptedEvidenceObjects)
  const acquisitionEffectiveness = buildDiscoveryAcquisitionEffectiveness({
    acquisitionProfile: previousEvidencePack.acquisition?.profile || previousEvidencePack.acquisitionProfile,
    discoveryHealth,
    evidenceObjects: acceptedEvidenceObjects,
    inputs: previousEvidencePack.inputs || {},
    sourceRegistry,
  })
  let nextEvidencePack = {
    ...previousEvidencePack,
    inputComplete: true,
    contradictionReviewEpoch,
    evidenceReady: true,
    accepted: true,
    needsRefresh: false,
    acceptedAt,
    acceptedBy: toIdString(actorUserId),
    sourceRegistry,
    evidenceObjects: acceptedEvidenceObjects,
    discoveryHealth,
    acquisitionEffectiveness,
    scopedViews: acceptedScopedViews,
    scoped_views: acceptedScopedViews,
    ...(acceptedCoverage && isPlainObject(previousEvidencePack.acquisition)
      ? {
          acquisition: {
            ...previousEvidencePack.acquisition,
            sourceRegistry,
            coverage: acceptedCoverage,
            discoveryHealth,
            effectiveness: acquisitionEffectiveness,
          },
        }
      : {}),
    evidence: isPlainObject(previousEvidencePack.evidence) && acceptedCoverage
      ? {
          ...previousEvidencePack.evidence,
          coverage: acceptedCoverage,
          reviewSummary,
        }
      : previousEvidencePack.evidence,
    state: {
      ...(previousEvidencePack.state || {}),
      status: 'ACCEPTED',
      inputComplete: true,
      evidenceReady: true,
      accepted: true,
      needsRefresh: false,
    },
  }

  nextEvidencePack = attachDiscoveryDecisionAuditRef(
    nextEvidencePack,
    auditRequest?.requestId,
    acceptedEvidenceObjects.filter((evidence) => {
      const evidenceId = String(evidence?.evidenceObjectId || '').trim()
      const previousEvidence = previousEvidenceObjects.find((item) =>
        String(item?.evidenceObjectId || '').trim() === evidenceId,
      )
      return normalizeToken(previousEvidence?.reviewStatus) === DISCOVERY_EVIDENCE_REVIEW_STATUSES.PENDING
        && normalizeToken(evidence?.reviewStatus) === DISCOVERY_EVIDENCE_REVIEW_STATUSES.ACCEPTED
    }),
  )

  await assertRuntimeEvidencePackWritable({
    frameworkKey: runtimeInstance.frameworkKey,
    value: nextEvidencePack,
  })

  const nextFrameworkState = {
    ...previousFrameworkState,
    evidence_pack: nextEvidencePack,
  }
  const graphRebuild = await rebuildRuntimeIntelligenceGraphForMutation({
    actorUserId,
    buildTrigger: RUNTIME_INTELLIGENCE_GRAPH_BUILD_TRIGGERS.EVIDENCE_ACCEPTED,
    nextFrameworkState,
    previousFrameworkState,
    runtimeInstance,
  })

  const updatedRuntimeInstance = await persistMutationWithAudit({
    actorUserId,
    additionalDiff: graphRebuild.auditDiff,
    auditRequest,
    runtimeInstance,
    nextFrameworkState: graphRebuild.nextFrameworkState,
    rebuiltIntelligenceGraph: graphRebuild.graph,
    previousFrameworkState,
    previousUpdatedBy,
    runtimePath: DISCOVERY_EVIDENCE_PACK_PATH,
    previousValue: previousEvidencePack,
    nextValue: cloneValue(nextEvidencePack),
    expectedUpdatedAt,
    updatedAtBefore,
  })

  return buildDiscoveryMutationResponse({
    runtimeInstance: updatedRuntimeInstance,
    evidencePack: nextEvidencePack,
    previousEvidencePack,
  })
}

const contradictionReviewError = (reason, message, status = 409) => buildMutationError({
  status, code: status === 422 ? 'VALIDATION_FAILED' : status === 404 ? 'NOT_FOUND' : 'CONFLICT',
  message, reason,
})

export const getRuntimeDiscoveryContradictions = async ({ actorUserId, runtimeInstanceId, scopes } = {}) => {
  const runtimeInstance = await resolveRuntimeInstanceForMutation({
    actorUserId, runtimeInstanceId, scopes,
    projection: '_id runtimeInstanceKey customerId tenantId runtimeType frameworkKey status executionStatus lockedAt stateVersion updatedAt framework_state.lock.locked framework_state.lock.lockedAt framework_state.lifecycle.stage framework_state.evidence_pack.discoveryHealth.contradictionCandidates framework_state.evidence_pack.contradictionReviews framework_state.evidence_pack.contradictionReviewEpoch framework_state.evidence_pack.state framework_state.evidence_pack.evidenceReady framework_state.evidence_pack.needsRefresh',
  })
  const stateVersion = requireCanonicalRuntimeStateVersion(runtimeInstance)
  const pack = runtimeInstance.framework_state?.evidence_pack || {}
  const candidates = pack.discoveryHealth?.contradictionCandidates || []
  if (!Array.isArray(candidates) || candidates.length > 8 || !isBoundedContradictionReviewHistory(pack.contradictionReviews || [])) {
    throw contradictionReviewError('CONTRADICTION_REVIEW_LIMIT', 'Contradiction review data exceeds its bounded read contract.')
  }
  const ids = [...new Set(candidates.flatMap((candidate) => candidate.evidenceObjectIds || []))]
  if (ids.length > 16) throw contradictionReviewError('CONTRADICTION_REVIEW_LIMIT', 'Too many evidence references to review.')
  const evidenceObjects = ids.length ? await RuntimeEvidenceObject.find({
    runtimeInstanceId: runtimeInstance._id, runtimeInstanceKey: runtimeInstance.runtimeInstanceKey,
    customerId: runtimeInstance.customerId, tenantId: runtimeInstance.tenantId,
    current: true, stateVersion, sourceStateVersion: stateVersion, evidenceObjectId: { $in: ids },
  }).select('customerId tenantId runtimeInstanceId runtimeInstanceKey current isCurrent status stateStatus stateVersion sourceStateVersion evidenceObjectId sourceId sourceType lineageRef extractedFact reviewStatus validationStatus')
    .limit(17).maxTimeMS(2000).lean() : []
  const basisArgs = { control: runtimeInstance, candidates, reviews: pack.contradictionReviews,
    reviewEpoch: pack.contradictionReviewEpoch, evidenceRows: evidenceObjects }
  const reviewBasis = ids.length ? await readContradictionReviewBasis(basisArgs) : null
  const reviewEvidence = reviewBasis ? reconcileContradictionReviewBasis({ ...basisArgs, basis: reviewBasis }) : evidenceObjects
  let canAcquire = true
  try { assertRuntimeEditable(runtimeInstance) } catch { canAcquire = false }
  const canReview = canAcquire && getEvidencePackStateFlag(pack, 'evidenceReady') && !getEvidencePackNeedsRefresh(pack)
  const result = {
    contractVersion: 'intelligence-review-actions.v1',
    control: {
      id: toIdString(runtimeInstance._id),
      runtimeInstanceKey: runtimeInstance.runtimeInstanceKey,
      customerId: toIdString(runtimeInstance.customerId),
      tenantId: toIdString(runtimeInstance.tenantId),
      stateVersion,
    },
    runtimeUpdatedAt: runtimeInstance.updatedAt,
    canReview,
    canReviewEvidence: canReview,
    canAcquire,
    candidates: candidates.map((candidate) => ({
      ...candidate,
      ...(() => {
        const review = getDiscoveryContradictionReview(candidate, reviewEvidence, pack.contradictionReviews, toIdString(runtimeInstance._id), pack.contradictionReviewEpoch)
        return { ...review, evidence: review.evidence.map(e => ({ ...e,
          sourceType: evidenceObjects.find(row => row.evidenceObjectId === e.evidenceObjectId).sourceType || '' })) }
      })(),
    })),
  }
  if (Buffer.byteLength(JSON.stringify(result), 'utf8') > 512 * 1024) {
    throw contradictionReviewError('CONTRADICTION_REVIEW_LIMIT', 'Contradiction review response exceeds the bounded read limit.')
  }
  return result
}

export const reviewRuntimeDiscoveryContradiction = async ({
  actorUserId, auditRequest, contradictionId, scopes, runtimeInstanceId, payload = {},
} = {}) => {
  const { expectedUpdatedAt, expectedEvidencePairHash, disposition, confirm, requestKey } = payload
  const rationale = typeof payload.rationale === 'string' ? payload.rationale.trim() : ''
  if (!toIdString(actorUserId) || confirm !== true || !DISCOVERY_CONTRADICTION_DISPOSITIONS.includes(disposition)
    || rationale.length < 10 || rationale.length > 2000 || !/^sha256:[a-f0-9]{64}$/.test(expectedEvidencePairHash || '')
    || requestKey !== undefined && (typeof requestKey !== 'string' || !DISCOVERY_CONTRADICTION_REQUEST_KEY_PATTERN.test(requestKey))) {
    throw contradictionReviewError('CONTRADICTION_REVIEW_INVALID', 'An explicit reviewer decision, rationale and evidence-pair hash are required.', 422)
  }
  const runtimeInstance = await resolveRuntimeInstanceForMutation({ actorUserId, runtimeInstanceId, scopes })
  assertRuntimeEditable(runtimeInstance)
  const requestPayloadHash = requestKey === undefined ? '' : contradictionReviewRequestHash({
    actorUserId: toIdString(actorUserId), runtimeInstanceId: toIdString(runtimeInstance._id), contradictionId,
    expectedUpdatedAt, expectedEvidencePairHash, disposition, rationale, confirm,
  })
  if (requestKey !== undefined) {
    if (!requestPayloadHash) throw contradictionReviewError('CONTRADICTION_REVIEW_INVALID', 'The original decision timestamp is required.', 422)
    const pack = runtimeInstance.framework_state?.evidence_pack || {}
    const replay = readContradictionReviewReplay(pack.contradictionReviews === undefined ? [] : pack.contradictionReviews, {
      requestKey, requestPayloadHash, actorUserId: toIdString(actorUserId),
      runtimeInstanceId: toIdString(runtimeInstance._id), contradictionId,
    })
    if (replay.error) throw contradictionReviewError(replay.error, 'This request identity cannot verify the original decision. Inspect the recorded history before retrying.')
    if (replay.review) {
      const candidates = pack.discoveryHealth?.contradictionCandidates
      const matching = Array.isArray(candidates) ? candidates.filter(candidate => candidate?.contradictionId === contradictionId) : []
      const current = matching.length === 1 ? getDiscoveryContradictionReview(matching[0], pack.evidenceObjects,
        pack.contradictionReviews, toIdString(runtimeInstance._id), pack.contradictionReviewEpoch) : null
      return { review: replay.review, runtimeUpdatedAt: runtimeInstance.updatedAt,
        replay: true, requiresRefresh: true,
        receiptCurrentness: current?.latestReview?.reviewId === replay.review.reviewId
          && current.reviewStatus === replay.review.disposition ? 'CURRENT' : 'HISTORICAL',
        currentReviewStatus: current?.reviewStatus || 'STALE' }
    }
  }
  assertExpectedUpdatedAt({ runtimeInstance, expectedUpdatedAt })
  const previousFrameworkState = cloneValue(runtimeInstance.framework_state || {})
  const pack = previousFrameworkState.evidence_pack || {}
  if (!getEvidencePackStateFlag(pack, 'evidenceReady') || getEvidencePackNeedsRefresh(pack)) {
    throw buildDiscoveryAcceptanceUnavailableError('Refresh Intelligence Hub evidence before reviewing a contradiction.')
  }
  const matches = (pack.discoveryHealth?.contradictionCandidates || []).filter((item) => item.contradictionId === contradictionId)
  if (matches.length !== 1) throw contradictionReviewError('CONTRADICTION_REVIEW_NOT_FOUND', 'A unique current contradiction candidate was not found.', 404)
  const reviews = pack.contradictionReviews === undefined ? [] : pack.contradictionReviews
  if (!isBoundedContradictionReviewHistory(reviews)) {
    throw contradictionReviewError('CONTRADICTION_REVIEW_LIMIT', 'Contradiction review history is invalid or full.')
  }
  const current = getDiscoveryContradictionReview(matches[0], pack.evidenceObjects, reviews, toIdString(runtimeInstance._id), pack.contradictionReviewEpoch)
  if (!current.evidencePairHash || current.evidencePairHash !== expectedEvidencePairHash) {
    throw contradictionReviewError('CONTRADICTION_REVIEW_STALE', 'The paired evidence has changed or is missing. Reload and review it again.')
  }
  const review = {
    contractVersion: DISCOVERY_CONTRADICTION_REVIEW_CONTRACT,
    reviewId: crypto.randomUUID(), runtimeInstanceId: toIdString(runtimeInstance._id),
    contradictionId, evidencePairHash: current.evidencePairHash, disposition, rationale,
    reviewEpoch: pack.contradictionReviewEpoch || '',
    reviewedBy: toIdString(actorUserId), reviewedAt: new Date().toISOString(),
    reviewedStateVersion: requireCanonicalRuntimeStateVersion(runtimeInstance),
    ...(requestKey === undefined ? {} : { requestKey, requestPayloadHash, requestExpectedUpdatedAt: expectedUpdatedAt }),
  }
  const contradictionReviews = [...reviews, review]
  if (!isBoundedContradictionReviewHistory(contradictionReviews)) {
    throw contradictionReviewError('CONTRADICTION_REVIEW_LIMIT', 'Contradiction review history is full; no decision was appended.')
  }
  // Metadata-only review: do not normalize, accept, reject or revalidate any evidence.
  const candidateProjection = pack.discoveryHealth.contradictionCandidates.map((candidate) => ({
    ...candidate,
    reviewStatus: getDiscoveryContradictionReview(candidate, pack.evidenceObjects, contradictionReviews, toIdString(runtimeInstance._id), pack.contradictionReviewEpoch).reviewStatus,
  }))
  const unresolvedCount = candidateProjection.filter((candidate) => candidate.reviewStatus !== 'NOT_CONTRADICTORY').length
  const readiness = pack.discoveryHealth.readiness || {}
  const blockerReasons = (readiness.blockerReasons || []).filter((reason) => reason !== 'CONTRADICTIONS_REQUIRE_REVIEW')
  if (unresolvedCount) blockerReasons.push('CONTRADICTIONS_REQUIRE_REVIEW')
  const discoveryHealth = {
    ...pack.discoveryHealth, contradictionCandidates: candidateProjection,
    readiness: {
      ...readiness, blockerReasons, unresolvedContradictionCount: unresolvedCount,
      state: blockerReasons.length ? 'NOT_READY'
        : readiness.warningReasons?.length || Number(readiness.coveragePercent || 0) < 70 ? 'PARTIALLY_READY' : 'READY',
    },
  }
  let nextEvidencePack = {
    ...pack, contradictionReviews, discoveryHealth,
    ...(isPlainObject(pack.acquisition) ? { acquisition: { ...pack.acquisition, discoveryHealth } } : {}),
  }
  await assertRuntimeEvidencePackWritable({ frameworkKey: runtimeInstance.frameworkKey, value: nextEvidencePack })
  const graphRebuild = await rebuildRuntimeIntelligenceGraphForMutation({
    actorUserId, buildTrigger: RUNTIME_INTELLIGENCE_GRAPH_BUILD_TRIGGERS.EVIDENCE_REVIEWED,
    nextFrameworkState: { ...previousFrameworkState, evidence_pack: nextEvidencePack },
    previousFrameworkState, runtimeInstance,
  })
  const updated = await persistMutationWithAudit({
    actorUserId, auditRequest, runtimeInstance, previousFrameworkState,
    previousUpdatedBy: runtimeInstance.updatedBy,
    nextFrameworkState: graphRebuild.nextFrameworkState, rebuiltIntelligenceGraph: graphRebuild.graph,
    additionalDiff: { ...graphRebuild.auditDiff, contradictionReview: review },
    runtimePath: DISCOVERY_EVIDENCE_PACK_PATH,
    previousValue: { reviewCount: reviews.length }, nextValue: { reviewCount: contradictionReviews.length, review },
    expectedUpdatedAt, updatedAtBefore: runtimeInstance.updatedAt,
  })
  return { review, runtimeUpdatedAt: updated.updatedAt, unresolvedContradictionCount: unresolvedCount }
}

const resolveEditableDraftTarget = async ({ runtime, scopes, requestedOutputTypeKey, requestedFormat }) => {
  const [{ resolveOutcomeStudioKnowledgePackBinding }, { resolveOutcomeStudioKnowledgeContext },
    { resolveOutcomeStudioCompositionInputs }, { projectOutcomeSelectedTargetBinding },
    { resolveFrameworkOutcomeStudioHandoff }] = await Promise.all([
    import('./outcomeKnowledgePackRegistryService.js'), import('./outcomeStudioKnowledgeContextService.js'),
    import('./outcomeStudioLiveCompositionBridgeService.js'), import('./outcomeSelectedTargetService.js'),
    import('./outcomeFrameworkHandoffService.js'),
  ])
  const query = { customerId: runtime.customerId, tenantId: runtime.tenantId,
    runtimeInstanceId: runtime._id, runtimeInstanceKey: runtime.runtimeInstanceKey,
    runtimeType: runtime.runtimeType, frameworkKey: runtime.frameworkKey,
    packageKey: runtime.packageKey, packageVersion: runtime.packageVersion,
    workspaceType: 'OUTCOME', requestedOutputTypeKey }
  const [{ binding }, contextResult] = await Promise.all([
    resolveOutcomeStudioKnowledgePackBinding({ query }), resolveOutcomeStudioKnowledgeContext({ query }),
  ])
  if (!contextResult?.context?.available || !['READY', 'READY_WITH_GAPS'].includes(binding?.status)) {
    throw buildMutationError({ status: 409, code: 'DRAFT_QUALIFICATION_TARGET_UNAVAILABLE',
      message: 'Resolve the governed output type and schema before placing evidence.' })
  }
  const handoffResolution = await resolveFrameworkOutcomeStudioHandoff({ runtimeInstance: runtime, scopes,
    packBinding: binding, knowledgeContext: contextResult.context, knowledgeContextResult: contextResult,
    requestedOutputTypeKey, outputContractState: 'CANDIDATE' })
  if (!handoffResolution?.frameworkPackage || !handoffResolution.handoff
    || handoffResolution.handoff.blockers?.some(blocker => blocker.code === 'HANDOFF_RESOLUTION_FAILED')) {
    throw buildMutationError({ status: 409, code: 'DRAFT_QUALIFICATION_TARGET_UNAVAILABLE',
      message: 'Resolve the governed output type and schema before placing evidence.' })
  }
  const resolved = await resolveOutcomeStudioCompositionInputs({ binding, knowledgeContext: contextResult.context,
    requestedOutputTypeKey, requestedFormat, frameworkHandoff: handoffResolution.handoff })
  const target = projectOutcomeSelectedTargetBinding({ contract: {
    outputType: { ...resolved.outputType, actualContentHash: resolved.outputType.contentHash },
    schema: { ...resolved.schema, actualContentHash: resolved.schema.contentHash }, schemaProjection: resolved.schemaProjection,
  } })
  return { contractVersion: OUTCOME_SELECTED_TARGET_CONTRACT_VERSION,
    receipt: target.receipt, receiptFingerprint: target.receiptFingerprint }
}

// Authoring records a source-presented interpretation, never acceptance or
// independent verification. The ordinary mutation transaction owns persistence.
const bindingRecoveryParent = Object.freeze({ id: '6ad4b3cab439648c0f316453',
  key: 'ss044-disposable-synthetic-20261013-r1-rev-2-0f316453',
  stateVersion: 'rsv2:98b09889-c96a-4a5a-81c8-1495cafc9047',
  lockHash: 'adc4fa6d05b5258a34bef5cd46d37ca8769d828e48d2e144197733ef402a562c' })
export const recordRuntimeEvidenceDraftQualification = async ({ actorUserId, auditRequest, scopes,
  runtimeInstanceId, evidenceObjectId, payload, deps = {} } = {}) => {
  const request = evidenceDraftQualificationRequestSchema.safeParse(payload)
  if (!request.success) throw buildMutationError({ status: 422, code: 'VALIDATION_FAILED', message: 'Draft qualification request is invalid.' })
  payload = request.data
  const bindingOnly = payload.mode === 'REVALIDATE_BINDING'
  const runtime = await (deps.resolveRuntimeInstanceForMutation || resolveRuntimeInstanceForMutation)({ actorUserId, runtimeInstanceId, scopes })
  assertRuntimeEditable(runtime)
  assertExpectedUpdatedAt({ runtimeInstance: runtime, expectedUpdatedAt: payload?.expectedUpdatedAt })
  const policy = PUBLISHED_DISPOSITION_POLICY
  const environment = deps.env || env, connection = deps.connection || mongoose.connection
  const denied = () => { throw buildMutationError({ status: 403, code: 'DRAFT_QUALIFICATION_SCOPE_DENIED',
    message: 'Draft qualification is restricted to the editable controlled synthetic successor.' }) }
  if (!['development', 'test'].includes(environment.nodeEnv) || environment.appEnv !== 'development'
    || !/^(test|ss044_[a-f0-9]{32})$/.test(connection.name || '')
    || toIdString(actorUserId) !== policy.originalUpdatedBy
    || runtime.revision?.revisionNumber !== (bindingOnly ? 3 : 2)
    || toIdString(runtime.revision?.parentRuntimeId) !== (bindingOnly ? bindingRecoveryParent.id : policy.scope.runtimeInstanceId)
    || toIdString(runtime.revision?.rootRuntimeId) !== policy.scope.runtimeInstanceId
    || toIdString(runtime._id) === policy.scope.runtimeInstanceId
    || ['customerId', 'tenantId'].some(key => toIdString(runtime[key]) !== policy.scope[key])) denied()
  if (connection.readyState !== 1) throw buildMutationError({ status: 503,
    code: 'SERVICE_UNAVAILABLE', message: 'Draft qualification requires transactional storage.' })
  const root = await (deps.readRoot || (id => RuntimeInstance.findById(id)
    .select('_id customerId tenantId frameworkKey packageId packageKey packageVersion dependencyLockId activationId deploymentId status').maxTimeMS(2000).lean()))(policy.scope.runtimeInstanceId)
  if (!root || root.status !== 'LOCKED' || ['customerId', 'tenantId', 'frameworkKey', 'packageId', 'packageKey',
    'packageVersion', 'dependencyLockId', 'activationId', 'deploymentId'].some(key => String(root[key] ?? '') !== String(runtime[key] ?? ''))) denied()
  if (bindingOnly) {
    const parent = await (deps.readBindingParent || (id => RuntimeInstance.findOne({ _id: id,
      customerId: runtime.customerId, tenantId: runtime.tenantId }).select('_id runtimeInstanceKey customerId tenantId workspaceId runtimeType frameworkKey packageId packageKey packageVersion dependencyLockId activationId deploymentId revision stateVersion status framework_state.lock framework_state.publish.snapshot').maxTimeMS(2000).lean()))(bindingRecoveryParent.id)
    const parentLock = parent?.framework_state?.lock || {}, parentPublish = parent?.framework_state?.publish?.snapshot || {}
    const replay = parentLock.replayAnchor || parentLock.anchor || {}
    const derived = { derivedFromPublishSnapshotId: parentPublish.snapshotId, derivedFromPublishSnapshotHash: parentPublish.snapshotHash,
      derivedFromLockSnapshotId: parentLock.snapshot?.snapshotId, derivedFromLockSnapshotHash: parentLock.snapshot?.snapshotHash,
      derivedFromReplayAnchorId: replay.replayAnchorId || replay.anchorId || replay.id,
      derivedFromReplayAnchorHash: replay.replayAnchorHash || replay.anchorHash || replay.hash }
    if (!parent || toIdString(parent._id) !== bindingRecoveryParent.id || parent.runtimeInstanceKey !== bindingRecoveryParent.key
      || parent.stateVersion !== bindingRecoveryParent.stateVersion || parent.status !== 'LOCKED' || parentLock.locked !== true
      || parentLock.snapshot?.snapshotHash !== bindingRecoveryParent.lockHash || parent.revision?.revisionNumber !== 2
      || toIdString(parent.revision?.rootRuntimeId) !== policy.scope.runtimeInstanceId
      || toIdString(parent.revision?.parentRuntimeId) !== policy.scope.runtimeInstanceId
      || runtime.revision.createdFromRevision !== 2 || runtime.revision.parentRuntimeInstanceKey !== parent.runtimeInstanceKey
      || runtime.runtimeType !== 'VALUE_NARRATIVE'
      || ['customerId', 'tenantId', 'runtimeType', 'frameworkKey', 'packageId', 'packageKey', 'packageVersion',
        'dependencyLockId', 'activationId', 'deploymentId', 'workspaceId'].some(key => String(parent[key] ?? '') !== String(runtime[key] ?? ''))
      || Object.entries(derived).some(([key, value]) => !value || runtime.revision[key] !== value)) denied()
  }
  const parsed = draftQualificationFactsSchema.safeParse(payload?.facts)
  if (!parsed.success) throw buildMutationError({ status: 422, code: 'VALIDATION_FAILED', message: 'Draft qualifications are invalid.' })
  const previousFrameworkState = cloneValue(runtime.framework_state || {})
  const pack = previousFrameworkState.evidence_pack || {}
  const matches = (pack.evidenceObjects || []).filter(row => row.evidenceObjectId === evidenceObjectId)
  if (matches.length !== 1) throw buildMutationError({ status: 404, code: 'NOT_FOUND', message: 'A unique evidence object is required.' })
  const evidence = matches[0]
  const sources = (pack.sourceRegistry || []).filter(row => row.sourceId === evidence.sourceId)
  if (sources.length !== 1) throw buildMutationError({ status: 409, code: 'DRAFT_QUALIFICATION_SOURCE_UNAVAILABLE',
    message: 'A unique registered source is required.' })
  const source = sources[0]
  if (evidenceDraftMaterialFingerprint(evidence) !== payload.expectedEvidenceFingerprint
    || sourceMaterialFingerprint(source) !== payload.expectedSourceFingerprint) throw buildMutationError({
    status: 409, code: 'DRAFT_QUALIFICATION_STALE', message: 'The evidence or source changed. Reload before qualifying it.' })
  const currentScope = { customerId: runtime.customerId, tenantId: runtime.tenantId, runtimeInstanceId: runtime._id,
    runtimeInstanceKey: runtime.runtimeInstanceKey, stateVersion: runtime.stateVersion, current: true }
  const [nativeEvidence, nativeSources, nativeSections] = await (deps.readNativeState || (async ({ currentScope, evidenceObjectId, sourceId }) => Promise.all([
    RuntimeEvidenceObject.find({ ...currentScope, evidenceObjectId }).limit(2).maxTimeMS(2000).lean(),
    RuntimeEvidenceSource.find({ ...currentScope, sourceId }).limit(2).maxTimeMS(2000).lean(),
    RuntimeStateSection.find(currentScope).limit(51).maxTimeMS(2000).lean(),
  ])))({ currentScope, evidenceObjectId, sourceId: evidence.sourceId })
  if (nativeEvidence.length !== 1 || nativeSources.length !== 1 || nativeSections.length > 50
    || evidenceDraftMaterialFingerprint(nativeEvidence[0]) !== payload.expectedEvidenceFingerprint
    || sourceMaterialFingerprint(nativeSources[0]) !== payload.expectedSourceFingerprint
    || (bindingOnly && (nativeEvidence[0].draftQualification === undefined
      || evidenceDraftQualificationFingerprint(nativeEvidence[0].draftQualification) !== payload.expectedQualificationFingerprint))
    || [...nativeEvidence, ...nativeSources, ...nativeSections].some(row => row.sourceStateVersion !== runtime.stateVersion)) {
    throw buildMutationError({ status: 409, code: 'DRAFT_QUALIFICATION_STALE', message: 'Native evidence membership no longer matches the editable source.' })
  }
  const sections = Object.entries(previousFrameworkState.sections || {}).map(([stateKey, value]) => {
    const sectionKey = value?.lineage?.sectionKey || stateKey
    const section = normalizeRuntimeSectionObject({ value, sectionKey, runtimePath: value?.lineage?.runtimePath || `framework_state.sections.${stateKey}` })
    const references = getRuntimeSectionAccepted(section)?.supportingEvidenceRefs || []
    return { stateKey, sectionKey, section, references: Array.isArray(references) ? references : Object.values(references) }
  })
  const affected = sections.filter(row => row.references.some(ref => [evidenceObjectId, evidence.sourceId].includes(ref)))
  // Provenance references invalidate truth conservatively, but never grant
  // placement membership: the native inventory only resolves evidence/source IDs.
  const invalidationAffected = sections.filter(row => row.references.some(ref =>
    [evidenceObjectId, evidence.sourceId, ...(evidence.lineageRef ? [evidence.lineageRef] : [])].includes(ref)))
  const sourceSectionKeys = [...new Set(affected.map(row => row.stateKey))].sort()
  if (nativeSections.some(row => row.sectionDetail?.accepted?.supportingEvidenceRefs !== undefined
    && !Array.isArray(row.sectionDetail.accepted.supportingEvidenceRefs))) throw buildMutationError({ status: 409,
    code: 'DRAFT_QUALIFICATION_SOURCE_UNMAPPED', message: 'Native section references are invalid.' })
  const nativeSectionKeys = [...new Set(nativeSections.filter(row =>
    (row.sectionDetail?.accepted?.supportingEvidenceRefs || []).some(ref =>
      [evidenceObjectId, evidence.sourceId].includes(ref))).map(row => row.sectionKey))].sort()
  if (!sourceSectionKeys.length || JSON.stringify(sourceSectionKeys) !== JSON.stringify(nativeSectionKeys)) throw buildMutationError({ status: 409, code: 'DRAFT_QUALIFICATION_SOURCE_UNMAPPED',
    message: 'Bind this evidence through its native section context before placing it.' })
  const visited = new Set(), visiting = new Set()
  const checkProof = id => {
    if (visiting.has(id)) throw buildMutationError({ status: 409, code: 'DRAFT_QUALIFICATION_PROOF_UNRESOLVED', message: 'Proof dependency cycles are blocking.' })
    if (visited.has(id)) return
    visiting.add(id)
    const rows = pack.evidenceObjects.filter(row => row.evidenceObjectId === id)
    const facts = id === evidenceObjectId ? parsed.data : rows.length === 1 ? rows[0].draftQualification?.facts : null
    if (!facts || !draftQualificationFactsSchema.safeParse(facts).success) throw buildMutationError({ status: 409,
      code: 'DRAFT_QUALIFICATION_PROOF_UNRESOLVED', message: 'Proof dependencies must be qualified native evidence.' })
    facts.proofDependency.forEach(checkProof)
    visiting.delete(id); visited.add(id)
  }
  checkProof(evidenceObjectId)
  const targetArgs = { runtime, scopes, requestedOutputTypeKey: payload.requestedOutputTypeKey, requestedFormat: payload.requestedFormat }
  const selectedTarget = await (deps.resolveTarget || resolveEditableDraftTarget)(targetArgs)
  if (selectedTarget.receiptFingerprint !== payload.expectedTargetFingerprint) throw buildMutationError({
    status: 409, code: 'DRAFT_QUALIFICATION_TARGET_CHANGED', message: 'The selected output contract changed.' })
  const authoredAt = new Date().toISOString()
  const draftQualification = (bindingOnly ? revalidateEvidenceDraftQualification : recordEvidenceDraftQualification)({
    evidence, source, sourceSectionKeys, selectedTarget, expectedQualificationFingerprint: payload.expectedQualificationFingerprint,
    targetSectionKeys: payload.targetSectionKeys, facts: parsed.data, actorUserId: toIdString(actorUserId), authoredAt })
  const nextPack = { ...pack, accepted: false, state: { ...pack.state, accepted: false },
    evidenceObjects: pack.evidenceObjects.map(row => row.evidenceObjectId === evidenceObjectId ? { ...row, draftQualification } : row) }
  const nextFrameworkState = { ...previousFrameworkState, evidence_pack: nextPack,
    sections: { ...previousFrameworkState.sections },
    validation: {}, readiness: { ...previousFrameworkState.readiness, state: 'DRAFT', ready: false, submittedForReview: false } }
  if (bindingOnly) {
    const admittedEvidenceIds = pack.evidenceObjects.filter(row => row.reviewStatus === 'ACCEPTED').map(row => row.evidenceObjectId)
    const qualificationContext = evidenceObjects => buildRuntimeSectionEvidenceQualifications({ evidenceObjects,
      sourceRegistry: pack.sourceRegistry, lineageSources: pack.lineage?.sources || [], admittedEvidenceIds })
    if (hashSectionInput(qualificationContext(pack.evidenceObjects)) !== hashSectionInput(qualificationContext(nextPack.evidenceObjects))) {
      throw buildMutationError({ status: 409, code: 'DRAFT_QUALIFICATION_CONTEXT_CHANGED',
        message: 'Binding revalidation cannot change section reasoning context.' })
    }
  }
  const frameworkPackage = await (deps.resolvePackage || resolvePackageForAdvance)(runtime.packageId)
  if (!frameworkPackage) throw buildMutationError({ status: 409, code: 'DRAFT_QUALIFICATION_PACKAGE_UNAVAILABLE', message: 'The governing package is unavailable.' })
  const dependencyInvalidations = []
  for (const row of bindingOnly ? [] : invalidationAffected) {
    nextFrameworkState.sections[row.stateKey] = applyAcceptedSectionEvidenceInvalidation({ actorUserId,
      invalidatedAt: authoredAt, nextSection: cloneValue(row.section), sectionObject: row.section })
    dependencyInvalidations.push(...applyAcceptedTruthDependencyInvalidations({ actorUserId, acceptedAt: authoredAt,
      frameworkPackage, frameworkState: nextFrameworkState, upstreamSectionKey: row.sectionKey,
      upstreamRuntimePath: row.section.lineage?.runtimePath || `framework_state.sections.${row.stateKey}` }))
  }
  await (deps.assertWritable || assertRuntimeEvidencePackWritable)({ frameworkKey: runtime.frameworkKey, value: nextPack })
  const rebuilt = await (deps.rebuildGraph || rebuildRuntimeIntelligenceGraphForMutation)({ actorUserId,
    buildTrigger: RUNTIME_INTELLIGENCE_GRAPH_BUILD_TRIGGERS.EVIDENCE_REVIEWED,
    frameworkPackage, runtimeInstance: runtime, nextFrameworkState, previousFrameworkState })
  if (bindingOnly && (hashSectionInput(rebuilt.nextFrameworkState.sections) !== hashSectionInput(previousFrameworkState.sections)
    || hashSectionInput(rebuilt.nextFrameworkState.evidence_pack.evidenceObjects) !== hashSectionInput(nextPack.evidenceObjects)
    || hashSectionInput(rebuilt.nextFrameworkState.evidence_pack.sourceRegistry) !== hashSectionInput(pack.sourceRegistry))) {
    throw buildMutationError({ status: 409, code: 'DRAFT_QUALIFICATION_CONTEXT_CHANGED',
      message: 'Binding revalidation must preserve section truth, evidence and sources.' })
  }
  const rechecked = await (deps.resolveTarget || resolveEditableDraftTarget)(targetArgs)
  if (rechecked.receiptFingerprint !== selectedTarget.receiptFingerprint) throw buildMutationError({ status: 409,
    code: 'DRAFT_QUALIFICATION_TARGET_CHANGED', message: 'The output contract changed during qualification.' })
  const updated = await (deps.persist || persistMutationWithAudit)({ actorUserId, auditRequest, runtimeInstance: runtime,
    previousFrameworkState, previousUpdatedBy: runtime.updatedBy,
    nextFrameworkState: rebuilt.nextFrameworkState, rebuiltIntelligenceGraph: rebuilt.graph,
    runtimePath: `${DISCOVERY_EVIDENCE_PACK_PATH}.evidenceObjects`, previousValue: evidence.draftQualification || null,
    nextValue: draftQualification, expectedUpdatedAt: payload.expectedUpdatedAt, updatedAtBefore: runtime.updatedAt,
    additionalDiff: { ...rebuilt.auditDiff, ...buildDependencyInvalidationAuditDiff(dependencyInvalidations),
      evidenceDraftQualification: { evidenceObjectId, rationale: payload.rationale, sourceSectionKeys,
        ...(bindingOnly ? { mode: payload.mode, previousFingerprint: payload.expectedQualificationFingerprint,
          nextFingerprint: evidenceDraftQualificationFingerprint(draftQualification),
          previousSourceSectionKeys: evidence.draftQualification.binding.sourceSectionKeys } : {}),
        invalidatedSectionKeys: bindingOnly ? [] : [...new Set(invalidationAffected.map(row => row.sectionKey))].sort(),
        classification: 'NON_AUTHORITATIVE_SYNTHETIC_DEV_TEST', independentValidation: false } } })
  return { evidenceObjectId, draftQualification, stateVersion: updated.stateVersion, updatedAt: updated.updatedAt,
    affectedSectionKeys: bindingOnly ? [] : [...new Set(invalidationAffected.map(row => row.sectionKey))].sort(),
    requiresRegeneration: !bindingOnly, authoritative: false }
}

export const recordRuntimeSourceVerification = async ({ actorUserId, auditRequest, scopes,
  runtimeInstanceId, sourceId, payload } = {}) => {
  const runtimeInstance = await resolveRuntimeInstanceForMutation({ actorUserId, runtimeInstanceId, scopes })
  assertRuntimeEditable(runtimeInstance)
  assertExpectedUpdatedAt({ runtimeInstance, expectedUpdatedAt: payload?.expectedUpdatedAt })
  if (mongoose.connection.readyState !== 1) throw buildMutationError({ status: 503,
    code: 'SERVICE_UNAVAILABLE', message: 'Source review requires transactional storage.' })
  const previousFrameworkState = cloneValue(runtimeInstance.framework_state || {})
  const previousPack = previousFrameworkState.evidence_pack || {}
  const sources = Array.isArray(previousPack.sourceRegistry) ? previousPack.sourceRegistry : []
  const matching = sources.filter((source) => source.sourceId === sourceId)
  if (matching.length !== 1) throw buildMutationError({ status: 404, code: 'NOT_FOUND',
    message: 'The source was not found in the current registry.' })
  const source = matching[0]
  if (sourceMaterialFingerprint(source) !== payload?.expectedSourceFingerprint) throw buildMutationError({
    status: 409, code: 'CONFLICT', message: 'The source changed. Reload it before recording a review.' })
  const parsed = sourceVerificationFactsSchema.safeParse(payload?.facts)
  if (!parsed.success) throw buildMutationError({ status: 422, code: 'VALIDATION_FAILED',
    message: 'Source review facts are invalid.' })
  const verificationContext = recordSourceReview({ source, facts: parsed.data, actorUserId: toIdString(actorUserId) })
  const sourceRegistry = sources.map((entry) => entry.sourceId === sourceId ? { ...entry, verificationContext } : entry)
  const nextPack = { ...previousPack, sourceRegistry,
    ...(isPlainObject(previousPack.acquisition) ? { acquisition: { ...previousPack.acquisition, sourceRegistry } } : {}) }
  await assertRuntimeEvidencePackWritable({ frameworkKey: runtimeInstance.frameworkKey, value: nextPack })
  const updated = await persistMutationWithAudit({ actorUserId, auditRequest, runtimeInstance,
    previousFrameworkState, previousUpdatedBy: runtimeInstance.updatedBy,
    nextFrameworkState: { ...previousFrameworkState, evidence_pack: nextPack },
    runtimePath: `${DISCOVERY_EVIDENCE_PACK_PATH}.sourceRegistry`,
    previousValue: source, nextValue: sourceRegistry.find((entry) => entry.sourceId === sourceId),
    additionalDiff: { sourceVerification: { sourceId, status: verificationContext.status } },
    expectedUpdatedAt: payload.expectedUpdatedAt,
    updatedAtBefore: runtimeInstance.updatedAt instanceof Date ? runtimeInstance.updatedAt.toISOString() : runtimeInstance.updatedAt })
  return { sourceId, verificationContext, stateVersion: updated.stateVersion, updatedAt: updated.updatedAt }
}

export const reviewRuntimeDiscoveryEvidence = async ({
  actorUserId,
  auditRequest,
  evidenceObjectId,
  scopes,
  runtimeInstanceId,
  payload,
  batchContext = null,
} = {}) => {
  const expectedUpdatedAt = payload?.expectedUpdatedAt
  const reviewStatus = normalizeToken(payload?.reviewStatus)
  if (reviewStatus === 'REJECTED' && (typeof payload?.rationale !== 'string' || payload.rationale.trim().length < 10))
    throw buildMutationError({ status: 422, code: 'VALIDATION_FAILED', message: 'Rejection requires a written rationale.' })
  const runtimeInstance = await resolveRuntimeInstanceForMutation({
    actorUserId,
    runtimeInstanceId,
    scopes,
  })

  if (!batchContext) {
    assertRuntimeEditable(runtimeInstance)
    assertExpectedUpdatedAt({ runtimeInstance, expectedUpdatedAt })
  }

  const previousFrameworkState = cloneValue(runtimeInstance.framework_state || {})
  const previousUpdatedBy = runtimeInstance.updatedBy
  const previousEvidencePack = cloneValue(previousFrameworkState.evidence_pack || {})
  const updatedAtBefore = runtimeInstance.updatedAt instanceof Date
    ? runtimeInstance.updatedAt.toISOString()
    : runtimeInstance.updatedAt

  if (!getEvidencePackStateFlag(previousEvidencePack, 'evidenceReady') || getEvidencePackNeedsRefresh(previousEvidencePack)) {
    throw buildDiscoveryAcceptanceUnavailableError('Intelligence Hub evidence must be refreshed before evidence review.')
  }

  const reviewedAt = new Date().toISOString()
  const contradictionReviewEpoch = batchContext ? previousEvidencePack.contradictionReviewEpoch : crypto.randomUUID()
  // Batch eligibility/provenance was reconciled against canonical rows. Preserve absent qualifications verbatim.
  let previousEvidenceObjects = batchContext ? cloneValue(previousEvidencePack.evidenceObjects) : normalizeDiscoveryEvidenceObjects({
    acquisitionProfile: previousEvidencePack.acquisition?.profile || previousEvidencePack.acquisitionProfile,
    createdAt: previousEvidencePack.refreshedAt || reviewedAt,
    evidenceObjects: previousEvidencePack.evidenceObjects,
    inputs: previousEvidencePack.inputs,
    sourceRegistry: previousEvidencePack.sourceRegistry || previousEvidencePack.acquisition?.sourceRegistry,
    sources: previousEvidencePack.lineage?.sources || [],
  })
  const inboundEvidence = batchContext ? null : retainedInboundEmailMaterial(previousEvidencePack).evidenceById
  if (!batchContext && Array.isArray(previousEvidencePack.evidenceObjects)
    && (inboundEvidence.size || previousEvidencePack.evidenceObjects.some(row => row.evidenceSupport !== undefined))) {
    const recorded = previousEvidencePack.evidenceObjects
    const identities = recorded.map(row => row.evidenceObjectId)
    if (new Set(identities).size !== identities.length || previousEvidenceObjects.length !== recorded.length
      || previousEvidenceObjects.some((row, index) => row.evidenceObjectId !== identities[index])) {
      throw buildMutationError({ status: 409, code: 'SOURCE_EVIDENCE_REVIEW_INVALID',
        message: 'Recorded source evidence identities cannot be preserved for this review.' })
    }
    // Full normalizer guards have passed. A review decision must not persist its legacy qualification defaults.
    previousEvidenceObjects = previousEvidenceObjects.map((row, index) =>
      (inboundEvidence.has(row.evidenceObjectId) || recorded[index].evidenceSupport !== undefined)
        ? cloneValue(recorded[index]) : row)
  }
  const selectedIds = batchContext?.eligibleIds || [evidenceObjectId]
  let reviewResult = { found: true, evidenceObjects: previousEvidenceObjects }
  for (const selectedId of selectedIds) {
    const result = applyDiscoveryEvidenceReview({ actorUserId, evidenceObjectId: selectedId,
      evidenceObjects: reviewResult.evidenceObjects, reviewStatus, reviewedAt, rationale: payload?.rationale })
    reviewResult = { ...result, found: reviewResult.found && result.found }
  }

  if (!reviewResult.found) {
    throw buildMutationError({
      status: 404,
      code: 'NOT_FOUND',
      message: 'Intelligence Hub evidence object was not found.',
      reason: RUNTIME_INSTANCE_ERROR_REASONS.RUNTIME_ACTION_NOT_AVAILABLE,
      details: {
        evidenceObjectId,
        runtimePath: DISCOVERY_EVIDENCE_PACK_PATH,
      },
    })
  }

  const reviewedEvidence = reviewResult.evidenceObjects.find(item => item.evidenceObjectId === String(evidenceObjectId || '').trim())
  const sourceRegistry = buildDiscoverySourceRegistry({
    capturedAt: previousEvidencePack.refreshedAt || reviewedAt,
    evidenceObjects: reviewResult.evidenceObjects,
    sourceRegistry: previousEvidencePack.sourceRegistry,
    sources: previousEvidencePack.lineage?.sources || [],
  })
  const reviewSummary = buildDiscoveryEvidenceReviewSummary(reviewResult.evidenceObjects)
  const previousCoverage = previousEvidencePack.acquisition?.coverage || previousEvidencePack.evidence?.coverage || {}
  const nextCoverage = isPlainObject(previousCoverage)
    ? {
        ...previousCoverage,
        sourceCount: sourceRegistry.length || previousCoverage.sourceCount,
        evidenceObjectCount: reviewSummary.evidenceObjectCount,
        acceptedEvidenceCount: reviewSummary.acceptedEvidenceCount,
        pendingReviewCount: reviewSummary.pendingReviewCount,
        rejectedEvidenceCount: reviewSummary.rejectedEvidenceCount,
      }
    : previousCoverage
  const discoveryHealth = buildDiscoveryHealth({
    acquisitionProfile: previousEvidencePack.acquisition?.profile || previousEvidencePack.acquisitionProfile,
    contradictionReviewEpoch,
    contradictionReviews: previousEvidencePack.contradictionReviews,
    runtimeInstanceId: toIdString(runtimeInstance._id),
    coverage: {
      ...nextCoverage,
      confidence: previousEvidencePack.acquisition?.confidence || previousEvidencePack.evidence?.confidence,
    },
    evidenceObjects: reviewResult.evidenceObjects,
    lastAcquisitionDate: previousEvidencePack.refreshedAt || reviewedAt,
    sourceRegistry,
  })
  applyInboundReviewToCoverage(nextCoverage, discoveryHealth, reviewResult.evidenceObjects)
  const acquisitionEffectiveness = buildDiscoveryAcquisitionEffectiveness({
    acquisitionProfile: previousEvidencePack.acquisition?.profile || previousEvidencePack.acquisitionProfile,
    discoveryHealth,
    evidenceObjects: reviewResult.evidenceObjects,
    inputs: previousEvidencePack.inputs || {},
    sourceRegistry,
  })
  let nextEvidencePack = {
    ...previousEvidencePack,
    accepted: false,
    contradictionReviewEpoch,
    needsRefresh: false,
    sourceRegistry,
    evidenceObjects: reviewResult.evidenceObjects,
    discoveryHealth,
    acquisitionEffectiveness,
    acquisition: isPlainObject(previousEvidencePack.acquisition)
      ? {
          ...previousEvidencePack.acquisition,
          sourceRegistry,
          coverage: nextCoverage,
          discoveryHealth,
          effectiveness: acquisitionEffectiveness,
        }
      : previousEvidencePack.acquisition,
    evidence: isPlainObject(previousEvidencePack.evidence)
      ? {
          ...previousEvidencePack.evidence,
          coverage: nextCoverage,
          reviewSummary,
        }
      : previousEvidencePack.evidence,
    state: {
      ...(previousEvidencePack.state || {}),
      status: 'EVIDENCE_READY',
      accepted: false,
      needsRefresh: false,
      lastReviewedAt: reviewedAt,
      lastReviewedEvidenceObjectId: String(evidenceObjectId || '').trim(),
      lastReviewStatus: reviewStatus,
    },
  }

  nextEvidencePack = attachDiscoveryDecisionAuditRef(
    nextEvidencePack,
    auditRequest?.requestId,
    reviewResult.evidenceObjects.filter((evidence) => selectedIds.includes(evidence.evidenceObjectId)),
  )

  await assertRuntimeEvidencePackWritable({
    frameworkKey: runtimeInstance.frameworkKey,
    value: nextEvidencePack,
  })

  const nextFrameworkState = {
    ...previousFrameworkState,
    evidence_pack: nextEvidencePack,
  }
  const graphRebuild = await rebuildRuntimeIntelligenceGraphForMutation({
    actorUserId,
    buildTrigger: RUNTIME_INTELLIGENCE_GRAPH_BUILD_TRIGGERS.EVIDENCE_REVIEWED,
    nextFrameworkState,
    previousFrameworkState,
    runtimeInstance,
  })

  const updatedRuntimeInstance = await persistMutationWithAudit({
    receiptTransaction: batchContext?.transaction || null,
    actorUserId,
    additionalDiff: { ...graphRebuild.auditDiff, ...(batchContext ? { evidenceBatch: { evidenceObjectIds: selectedIds } } : { evidenceDecision: {
      evidenceObjectId: reviewedEvidence.evidenceObjectId, sourceId: reviewedEvidence.sourceId,
      reviewStatus, rationale: reviewedEvidence.reviewRationale ?? null,
      reviewedBy: toIdString(actorUserId), reviewedAt,
    } }) },
    auditRequest,
    runtimeInstance,
    nextFrameworkState: graphRebuild.nextFrameworkState,
    rebuiltIntelligenceGraph: graphRebuild.graph,
    previousFrameworkState,
    previousUpdatedBy,
    runtimePath: DISCOVERY_EVIDENCE_PACK_PATH,
    previousValue: previousEvidencePack,
    nextValue: cloneValue(nextEvidencePack),
    expectedUpdatedAt,
    updatedAtBefore,
  })

  if (batchContext) return updatedRuntimeInstance.replayedReceipt || batchContext.receipt

  return buildDiscoveryMutationResponse({
    runtimeInstance: updatedRuntimeInstance,
    evidencePack: nextEvidencePack,
    previousEvidencePack,
  })
}

const buildDiscoveryResetAuditSummary = (evidencePack = {}) => {
  const scopedViews = getCanonicalScopedViews(evidencePack)
  return {
    accepted: getEvidencePackStateFlag(evidencePack, 'accepted'),
    stateStatus: evidencePack?.state?.status || '',
    inputCount: Object.keys(evidencePack?.inputs || {}).length,
    sourceCount: Array.isArray(evidencePack?.lineage?.sources) ? evidencePack.lineage.sources.length : 0,
    sourceRegistryCount: Array.isArray(evidencePack?.sourceRegistry) ? evidencePack.sourceRegistry.length : 0,
    evidenceObjectCount: Array.isArray(evidencePack?.evidenceObjects) ? evidencePack.evidenceObjects.length : 0,
    scopedViewCount: Object.keys(scopedViews).length,
    acceptedAt: evidencePack?.acceptedAt || '',
    acquisitionProfile: evidencePack?.acquisition?.profile || evidencePack?.acquisitionProfile || '',
  }
}

export const resetRuntimeDiscovery = async ({
  actorUserId,
  auditRequest,
  scopes,
  runtimeInstanceId,
  payload,
} = {}) => {
  const expectedUpdatedAt = payload?.expectedUpdatedAt
  if (payload?.confirmReset !== true) {
    throw buildMutationError({
      status: 422,
      code: 'VALIDATION_FAILED',
      message: 'Intelligence Hub reset requires explicit confirmation.',
      reason: RUNTIME_INSTANCE_ERROR_REASONS.RUNTIME_ACTION_NOT_AVAILABLE,
      details: {
        confirmReset: 'confirmReset must be true.',
        runtimePath: DISCOVERY_EVIDENCE_PACK_PATH,
      },
    })
  }

  const runtimeInstance = await resolveRuntimeInstanceForMutation({
    actorUserId,
    runtimeInstanceId,
    scopes,
  })

  assertRuntimeEditable(runtimeInstance)
  assertExpectedUpdatedAt({ runtimeInstance, expectedUpdatedAt })

  const previousFrameworkState = cloneValue(runtimeInstance.framework_state || {})
  const previousUpdatedBy = runtimeInstance.updatedBy
  const previousEvidencePack = cloneValue(previousFrameworkState.evidence_pack || {})
  const updatedAtBefore = runtimeInstance.updatedAt instanceof Date
    ? runtimeInstance.updatedAt.toISOString()
    : runtimeInstance.updatedAt
  const resetAt = new Date().toISOString()
  const resetReason = normalizeDiscoveryResetReason(payload?.reason)
  const previousEvidenceSummary = buildDiscoveryResetAuditSummary(previousEvidencePack)
  const { clearedSections, sections } = resetDiscoveryDependentSections({
    actorUserId,
    frameworkState: previousFrameworkState,
    resetAt,
    resetReason,
  })
  const nextEvidencePack = buildResetDiscoveryEvidencePack({
    actorUserId,
    clearedSectionTruthCount: clearedSections.length,
    previousEvidencePack,
    previousEvidenceSummary,
    resetAt,
    resetReason,
  })
  const nextEvidenceSummary = buildDiscoveryResetAuditSummary(nextEvidencePack)

  await assertRuntimeEvidencePackWritable({
    frameworkKey: runtimeInstance.frameworkKey,
    value: nextEvidencePack,
  })
  await Promise.all(clearedSections.map((section) =>
    assertRuntimeSectionPathWritable({
      frameworkKey: runtimeInstance.frameworkKey,
      runtimePath: section.runtimePath,
    })))

  const nextFrameworkState = {
    ...previousFrameworkState,
    lifecycle: {
      ...(previousFrameworkState.lifecycle || {}),
      stage: 'DRAFT',
      updatedAt: resetAt,
      updatedBy: toIdString(actorUserId),
      invalidatedAt: resetAt,
      invalidationReason: 'DISCOVERY_RESET',
    },
    evidence_pack: nextEvidencePack,
    sections,
    validation: {},
    readiness: {
      state: 'DRAFT',
      ready: false,
      submittedForReview: false,
      validationState: 'UNKNOWN',
      invalidatedByRuntimePath: DISCOVERY_EVIDENCE_PACK_PATH,
      invalidatedAt: resetAt,
      reason: 'Intelligence Hub evidence and section truth were reset.',
      sectionTruth: {
        state: 'DISCOVERY_RESET',
        publishEligible: false,
        lockEligible: false,
        requiredSectionCount: 0,
        readySectionCount: 0,
        blockingSectionCount: clearedSections.length,
        readySectionKeys: [],
        blockers: clearedSections.map((section) => ({
          sectionKey: section.sectionKey,
          runtimePath: section.runtimePath,
          state: 'DISCOVERY_RESET',
          reason: 'Intelligence Hub reset cleared generated or accepted truth.',
        })),
        reason: 'Intelligence Hub reset cleared generated or accepted truth. Rebuild Intelligence Hub and regenerate sections.',
      },
    },
  }
  const graphRebuild = await rebuildRuntimeIntelligenceGraphForMutation({
    actorUserId,
    buildTrigger: RUNTIME_INTELLIGENCE_GRAPH_BUILD_TRIGGERS.DISCOVERY_RESET,
    nextFrameworkState,
    previousFrameworkState,
    runtimeInstance,
  })

  const updatedRuntimeInstance = await persistMutationWithAudit({
    actorUserId,
    additionalDiff: {
      ...graphRebuild.auditDiff,
      reason: 'DISCOVERY_RESET',
      resetReason,
      resetAt,
      resetBy: toIdString(actorUserId),
      previousEvidenceSummary,
      nextEvidenceSummary,
      clearedSectionTruthCount: clearedSections.length,
      clearedSectionTruths: clearedSections,
    },
    auditRequest,
    runtimeInstance,
    nextFrameworkState: graphRebuild.nextFrameworkState,
    rebuiltIntelligenceGraph: graphRebuild.graph,
    previousFrameworkState,
    previousUpdatedBy,
    runtimePath: DISCOVERY_EVIDENCE_PACK_PATH,
    previousValue: previousEvidencePack,
    nextValue: cloneValue(nextEvidencePack),
    expectedUpdatedAt,
    updatedAtBefore,
  })

  return {
    ...buildDiscoveryMutationResponse({
      runtimeInstance: updatedRuntimeInstance,
      evidencePack: nextEvidencePack,
      previousEvidencePack,
    }),
    reset: {
      resetAt,
      resetBy: toIdString(actorUserId),
      resetReason,
      clearedSectionTruthCount: clearedSections.length,
      clearedSectionTruths: clearedSections,
    },
  }
}

const resolveFrameworkPackageForGraph = async (runtimeInstance) => {
  if (!runtimeInstance?.packageId) return null
  const query = FrameworkPackage.findById(runtimeInstance.packageId)
  return typeof query?.lean === 'function' ? query.lean() : query
}

const normalizeRuntimeIntelligenceGraphTrigger = (trigger) => {
  const normalizedTrigger = normalizeToken(trigger)
  if (Object.values(RUNTIME_INTELLIGENCE_GRAPH_BUILD_TRIGGERS).includes(normalizedTrigger)) {
    return normalizedTrigger
  }
  return RUNTIME_INTELLIGENCE_GRAPH_BUILD_TRIGGERS.EXPLICIT_REBUILD
}

const rebuildRuntimeIntelligenceGraphForMutation = async ({
  actorUserId,
  autoRebuilt = true,
  buildTrigger,
  frameworkPackage = null,
  nextFrameworkState,
  previousFrameworkState,
  runtimeInstance,
} = {}) => {
  const normalizedBuildTrigger = normalizeRuntimeIntelligenceGraphTrigger(buildTrigger)
  const resolvedFrameworkPackage = frameworkPackage || await resolveFrameworkPackageForGraph(runtimeInstance)
  const previousGraph = cloneValue(previousFrameworkState?.intelligence_graph || {})
  const nextGraph = buildRuntimeIntelligenceGraphForFrameworkState({
    actorUserId,
    buildTrigger: normalizedBuildTrigger,
    frameworkPackage: resolvedFrameworkPackage,
    frameworkState: nextFrameworkState,
    runtimeInstance,
  })

  if (nextGraph.validation?.status !== 'VALID') {
    throw buildMutationError({
      status: 422,
      code: 'VALIDATION_FAILED',
      message: 'Runtime intelligence graph validation failed.',
      reason: RUNTIME_INSTANCE_ERROR_REASONS.RUNTIME_INTELLIGENCE_GRAPH_INVALID,
      details: {
        validationIssues: nextGraph.validation?.issues || [],
      },
    })
  }

  return {
    auditDiff: buildRuntimeIntelligenceGraphAuditSummary({
      autoRebuilt,
      buildTrigger: normalizedBuildTrigger,
      nextGraph,
      previousGraph,
    }),
    buildTrigger: normalizedBuildTrigger,
    graph: nextGraph,
    nextFrameworkState: {
      ...nextFrameworkState,
      intelligence_graph: nextGraph,
    },
  }
}

export const rebuildRuntimeIntelligenceGraph = async ({
  actorUserId,
  auditRequest,
  scopes,
  runtimeInstanceId,
  payload,
} = {}) => {
  const expectedUpdatedAt = payload?.expectedUpdatedAt
  const runtimeInstance = await resolveRuntimeInstanceForGraphRebuild({
    actorUserId,
    runtimeInstanceId,
    scopes,
  })

  assertRuntimeEditable(runtimeInstance)
  assertExpectedUpdatedAt({ runtimeInstance, expectedUpdatedAt })

  const frameworkPackage = await resolveFrameworkPackageForGraph(runtimeInstance)
  const previousFrameworkState = cloneValue(runtimeInstance.framework_state || {})
  const previousUpdatedBy = runtimeInstance.updatedBy
  const previousGraph = cloneValue(previousFrameworkState.intelligence_graph || {})
  const updatedAtBefore = runtimeInstance.updatedAt instanceof Date
    ? runtimeInstance.updatedAt.toISOString()
    : runtimeInstance.updatedAt
  const graphRebuild = await rebuildRuntimeIntelligenceGraphForMutation({
    actorUserId,
    autoRebuilt: false,
    buildTrigger: payload?.trigger,
    frameworkPackage,
    runtimeInstance,
    nextFrameworkState: previousFrameworkState,
    previousFrameworkState,
  })
  const { buildTrigger, graph: nextGraph, nextFrameworkState } = graphRebuild

  const updatedRuntimeInstance = await persistMutationWithAudit({
    actorUserId,
    additionalDiff: graphRebuild.auditDiff,
    auditRequest,
    runtimeInstance,
    nextFrameworkState,
    rebuiltIntelligenceGraph: nextGraph,
    previousFrameworkState,
    previousUpdatedBy,
    runtimePath: RUNTIME_INTELLIGENCE_GRAPH_PATH,
    previousValue: buildRuntimeIntelligenceGraphProjection(previousGraph),
    nextValue: buildRuntimeIntelligenceGraphProjection(nextGraph),
    expectedUpdatedAt,
    updatedAtBefore,
  })

  return {
    runtimeInstance: {
      id: toIdString(updatedRuntimeInstance._id),
      runtimeInstanceKey: updatedRuntimeInstance.runtimeInstanceKey,
      runtimeType: updatedRuntimeInstance.runtimeType,
      status: updatedRuntimeInstance.status,
      executionStatus: updatedRuntimeInstance.executionStatus,
      updatedAt: updatedRuntimeInstance.updatedAt instanceof Date
        ? updatedRuntimeInstance.updatedAt.toISOString()
        : updatedRuntimeInstance.updatedAt,
    },
    intelligenceGraph: buildRuntimeIntelligenceGraphProjection(nextGraph, { includeGraphElements: true }),
  }
}

export const updateRuntimeSectionEvidence = (args = {}) => withRuntimeDocumentUploads(args, 'section', saveSectionEvidence)

const saveSectionEvidence = async ({
  actorUserId,
  auditRequest,
  scopes,
  runtimeInstanceId,
  payload,
} = {}) => {
  const expectedUpdatedAt = payload?.expectedUpdatedAt
  const runtimeInstance = await resolveRuntimeInstanceForMutation({
    actorUserId,
    runtimeInstanceId,
    scopes,
  })

  assertRuntimeEditable(runtimeInstance)
  assertExpectedUpdatedAt({ runtimeInstance, expectedUpdatedAt })

  const { frameworkPackage, target } = await writableSectionUploadTarget(runtimeInstance, payload)
  const previousFrameworkState = cloneValue(runtimeInstance.framework_state || {})
  const previousUpdatedBy = runtimeInstance.updatedBy
  const updatedAtBefore = runtimeInstance.updatedAt instanceof Date
    ? runtimeInstance.updatedAt.toISOString()
    : runtimeInstance.updatedAt
  const previousRawSection = previousFrameworkState.sections?.[target.stateSectionKey]
  const sectionObject = normalizeRuntimeSectionObject({
    value: previousRawSection,
    sectionKey: target.sectionKey,
    runtimePath: target.runtimePath,
  })
  const previousSectionEvidence = buildSectionEvidenceProjection({
    additionalEvidence: sectionObject.additionalEvidence,
    evidenceObjects: sectionObject.evidenceObjects,
  })
  const capturedAt = new Date().toISOString()

  let acquisition
  try {
    acquisition = await ingestUploadedDocumentDiscoveryEvidence({
      acquisitionProfile: DISCOVERY_ACQUISITION_PROFILES.STANDARD,
      capturedAt,
      documentSources: payload?.documentSources || [],
    })
  } catch (err) {
    throw buildMutationError({
      status: 422,
      code: 'VALIDATION_FAILED',
      message: 'Section supporting file ingestion failed.',
      reason: RUNTIME_INSTANCE_ERROR_REASONS.RUNTIME_ACTION_NOT_AVAILABLE,
      details: {
        runtimePath: target.runtimePath,
        sectionKey: target.sectionKey,
        ingestionError: serializeErrorDetails(err),
      },
    })
  }

  if (!Array.isArray(acquisition?.evidenceObjects) || acquisition.evidenceObjects.length === 0) {
    throw buildMutationError({
      status: 422,
      code: 'VALIDATION_FAILED',
      message: 'Section supporting files did not produce reviewable evidence.',
      reason: RUNTIME_INSTANCE_ERROR_REASONS.RUNTIME_ACTION_NOT_AVAILABLE,
      details: {
        runtimePath: target.runtimePath,
        sectionKey: target.sectionKey,
      },
    })
  }

  const transformed = transformSectionDocumentAcquisition({
    acquisition,
    documentSources: payload.documentSources,
    previousSection: sectionObject,
    actorUserId,
    capturedAt,
    runtimePath: target.runtimePath,
    sectionKey: target.sectionKey,
    stateSectionKey: target.stateSectionKey,
  })
  const documents = [
    ...(Array.isArray(sectionObject.additionalEvidence?.documents)
      ? cloneValue(sectionObject.additionalEvidence.documents)
      : []),
    ...transformed.documents,
  ]
  const evidenceObjects = [
    ...(Array.isArray(sectionObject.evidenceObjects) ? cloneValue(sectionObject.evidenceObjects) : []),
    ...transformed.evidenceObjects,
  ]
  const nextSection = {
    ...sectionObject,
    additionalEvidence: buildSectionAdditionalEvidence({
      actorUserId,
      documents,
      evidenceObjects,
      updatedAt: capturedAt,
    }),
    evidenceObjects,
    gsilContext: buildSectionGsilContext({
      evidenceObjects,
      reviewedAt: sectionObject.gsilContext?.updatedAt || '',
    }),
  }
  const sectionEvidence = buildSectionEvidenceProjection({
    additionalEvidence: nextSection.additionalEvidence,
    evidenceObjects: nextSection.evidenceObjects,
  })
  const nextFrameworkState = cloneValue(previousFrameworkState)
  nextFrameworkState.sections = nextFrameworkState.sections || {}
  nextFrameworkState.sections[target.stateSectionKey] = nextSection
  const graphRebuild = await rebuildRuntimeIntelligenceGraphForMutation({
    actorUserId,
    buildTrigger: RUNTIME_INTELLIGENCE_GRAPH_BUILD_TRIGGERS.SECTION_EVIDENCE_UPDATED,
    frameworkPackage,
    nextFrameworkState,
    previousFrameworkState,
    runtimeInstance,
  })

  const updatedRuntimeInstance = await persistMutationWithAudit({
    actorUserId,
    additionalDiff: {
      ...graphRebuild.auditDiff,
      reason: 'SECTION_EVIDENCE_UPLOAD',
      sectionKey: target.sectionKey,
      stateSectionKey: target.stateSectionKey,
      previousDocumentCount: previousSectionEvidence.documentCount,
      nextDocumentCount: sectionEvidence.documentCount,
      previousEvidenceObjectCount: previousSectionEvidence.evidenceObjectCount,
      nextEvidenceObjectCount: sectionEvidence.evidenceObjectCount,
      uploadedSectionDocumentIds: transformed.documents
        .map((document) => document.sectionDocumentId)
        .filter(Boolean),
      uploadedSectionEvidenceObjectIds: transformed.evidenceObjects
        .map((evidenceObject) => evidenceObject.evidenceObjectId)
        .filter(Boolean),
    },
    auditRequest,
    runtimeInstance,
    nextFrameworkState: graphRebuild.nextFrameworkState,
    rebuiltIntelligenceGraph: graphRebuild.graph,
    previousFrameworkState,
    previousUpdatedBy,
    runtimePath: target.runtimePath,
    previousValue: previousSectionEvidence,
    nextValue: sectionEvidence,
    expectedUpdatedAt,
    updatedAtBefore,
  })

  return buildSectionEvidenceMutationResponse({
    runtimeInstance: updatedRuntimeInstance,
    target,
    previousSectionEvidence,
    sectionEvidence,
  })
}

export const reviewRuntimeSectionEvidence = async ({
  actorUserId,
  auditRequest,
  evidenceObjectId,
  scopes,
  runtimeInstanceId,
  payload,
} = {}) => {
  const expectedUpdatedAt = payload?.expectedUpdatedAt
  const reviewStatus = normalizeSectionEvidenceReviewStatus(payload?.reviewStatus)
  const runtimeInstance = await resolveRuntimeInstanceForMutation({
    actorUserId,
    runtimeInstanceId,
    scopes,
  })

  assertRuntimeEditable(runtimeInstance)
  assertExpectedUpdatedAt({ runtimeInstance, expectedUpdatedAt })

  const frameworkPackage = await resolvePackageForAdvance(runtimeInstance?.packageId)
  const target = resolveSectionEvidenceTarget({ frameworkPackage, payload })

  await assertSectionEvidenceTargetProjectable({ frameworkPackage, runtimeInstance, target })
  await assertRuntimeSectionPathWritable({
    frameworkKey: runtimeInstance.frameworkKey,
    runtimePath: target.runtimePath,
  })

  const previousFrameworkState = cloneValue(runtimeInstance.framework_state || {})
  const previousUpdatedBy = runtimeInstance.updatedBy
  const updatedAtBefore = runtimeInstance.updatedAt instanceof Date
    ? runtimeInstance.updatedAt.toISOString()
    : runtimeInstance.updatedAt
  const previousRawSection = previousFrameworkState.sections?.[target.stateSectionKey]
  const sectionObject = normalizeRuntimeSectionObject({
    value: previousRawSection,
    sectionKey: target.sectionKey,
    runtimePath: target.runtimePath,
  })
  const previousSectionEvidence = buildSectionEvidenceProjection({
    additionalEvidence: sectionObject.additionalEvidence,
    evidenceObjects: sectionObject.evidenceObjects,
  })
  const previousEvidenceObjects = Array.isArray(sectionObject.evidenceObjects)
    ? cloneValue(sectionObject.evidenceObjects)
    : []
  const previousGsilContext = buildSectionGsilContext({
    evidenceObjects: previousEvidenceObjects,
    reviewedAt: sectionObject.gsilContext?.updatedAt || '',
  })
  const reviewedAt = new Date().toISOString()
  let found = false
  const evidenceObjects = previousEvidenceObjects.map((evidenceObject) => {
    if (String(evidenceObject?.evidenceObjectId || '').trim() !== String(evidenceObjectId || '').trim()) {
      return evidenceObject
    }

    found = true
    return {
      ...evidenceObject,
      reviewStatus,
      acceptedBy: reviewStatus === DISCOVERY_EVIDENCE_REVIEW_STATUSES.ACCEPTED
        ? toIdString(actorUserId)
        : '',
      acceptanceTimestamp: reviewStatus === DISCOVERY_EVIDENCE_REVIEW_STATUSES.ACCEPTED
        ? reviewedAt
        : '',
      rejectedBy: reviewStatus === DISCOVERY_EVIDENCE_REVIEW_STATUSES.REJECTED
        ? toIdString(actorUserId)
        : '',
      rejectionTimestamp: reviewStatus === DISCOVERY_EVIDENCE_REVIEW_STATUSES.REJECTED
        ? reviewedAt
        : '',
      lastReviewedAt: reviewedAt,
      lastReviewedBy: toIdString(actorUserId),
    }
  })

  if (!found) {
    throw buildMutationError({
      status: 404,
      code: 'NOT_FOUND',
      message: 'Section evidence object was not found.',
      reason: RUNTIME_INSTANCE_ERROR_REASONS.RUNTIME_ACTION_NOT_AVAILABLE,
      details: {
        evidenceObjectId,
        runtimePath: target.runtimePath,
        sectionKey: target.sectionKey,
      },
    })
  }

  const documents = Array.isArray(sectionObject.additionalEvidence?.documents)
    ? cloneValue(sectionObject.additionalEvidence.documents)
    : []
  const nextGsilContext = buildSectionGsilContext({
    evidenceObjects,
    reviewedAt,
  })
  const acceptedEvidenceChanged = previousGsilContext.evidenceHash !== nextGsilContext.evidenceHash
  let nextSection = {
    ...sectionObject,
    additionalEvidence: buildSectionAdditionalEvidence({
      actorUserId,
      documents,
      evidenceObjects,
      updatedAt: reviewedAt,
    }),
    evidenceObjects,
    gsilContext: nextGsilContext,
  }

  if (acceptedEvidenceChanged) {
    nextSection = applyAcceptedSectionEvidenceInvalidation({
      actorUserId,
      invalidatedAt: reviewedAt,
      nextSection,
      nextSectionEvidenceHash: nextGsilContext.evidenceHash,
      previousSectionEvidenceHash: previousGsilContext.evidenceHash,
      sectionObject,
    })
  }

  const sectionEvidence = buildSectionEvidenceProjection({
    additionalEvidence: nextSection.additionalEvidence,
    evidenceObjects: nextSection.evidenceObjects,
  })
  const nextFrameworkState = cloneValue(previousFrameworkState)
  nextFrameworkState.sections = nextFrameworkState.sections || {}
  nextFrameworkState.sections[target.stateSectionKey] = nextSection
  const graphRebuild = await rebuildRuntimeIntelligenceGraphForMutation({
    actorUserId,
    buildTrigger: RUNTIME_INTELLIGENCE_GRAPH_BUILD_TRIGGERS.SECTION_EVIDENCE_REVIEWED,
    frameworkPackage,
    nextFrameworkState,
    previousFrameworkState,
    runtimeInstance,
  })

  const updatedRuntimeInstance = await persistMutationWithAudit({
    actorUserId,
    additionalDiff: {
      ...graphRebuild.auditDiff,
      reason: 'SECTION_EVIDENCE_REVIEW',
      sectionKey: target.sectionKey,
      stateSectionKey: target.stateSectionKey,
      evidenceObjectId: String(evidenceObjectId || '').trim(),
      reviewStatus,
      acceptedEvidenceChanged,
      previousSectionEvidenceHash: previousGsilContext.evidenceHash,
      nextSectionEvidenceHash: nextGsilContext.evidenceHash,
    },
    auditRequest,
    runtimeInstance,
    nextFrameworkState: graphRebuild.nextFrameworkState,
    rebuiltIntelligenceGraph: graphRebuild.graph,
    previousFrameworkState,
    previousUpdatedBy,
    runtimePath: target.runtimePath,
    previousValue: previousSectionEvidence,
    nextValue: sectionEvidence,
    expectedUpdatedAt,
    updatedAtBefore,
  })

  return buildSectionEvidenceMutationResponse({
    runtimeInstance: updatedRuntimeInstance,
    target,
    previousSectionEvidence,
    sectionEvidence,
  })
}

export const reviewAllRuntimeSectionEvidence = async ({
  actorUserId,
  auditRequest,
  scopes,
  runtimeInstanceId,
  payload,
} = {}) => {
  const expectedUpdatedAt = payload?.expectedUpdatedAt
  const reviewStatus = normalizeSectionEvidenceReviewStatus(payload?.reviewStatus)
  const runtimeInstance = await resolveRuntimeInstanceForMutation({
    actorUserId,
    runtimeInstanceId,
    scopes,
  })

  assertRuntimeEditable(runtimeInstance)
  assertExpectedUpdatedAt({ runtimeInstance, expectedUpdatedAt })

  const frameworkPackage = await resolvePackageForAdvance(runtimeInstance?.packageId)
  const target = resolveSectionEvidenceTarget({ frameworkPackage, payload })

  await assertSectionEvidenceTargetProjectable({ frameworkPackage, runtimeInstance, target })
  await assertRuntimeSectionPathWritable({
    frameworkKey: runtimeInstance.frameworkKey,
    runtimePath: target.runtimePath,
  })

  if (reviewStatus !== DISCOVERY_EVIDENCE_REVIEW_STATUSES.ACCEPTED) {
    throw buildMutationError({
      status: 422,
      code: 'VALIDATION_FAILED',
      message: 'Section evidence bulk review only supports accepting pending evidence.',
      reason: RUNTIME_INSTANCE_ERROR_REASONS.RUNTIME_ACTION_NOT_AVAILABLE,
      details: {
        reviewStatus,
      },
    })
  }

  const previousFrameworkState = cloneValue(runtimeInstance.framework_state || {})
  const previousUpdatedBy = runtimeInstance.updatedBy
  const updatedAtBefore = runtimeInstance.updatedAt instanceof Date
    ? runtimeInstance.updatedAt.toISOString()
    : runtimeInstance.updatedAt
  const previousRawSection = previousFrameworkState.sections?.[target.stateSectionKey]
  const sectionObject = normalizeRuntimeSectionObject({
    value: previousRawSection,
    sectionKey: target.sectionKey,
    runtimePath: target.runtimePath,
  })
  const previousSectionEvidence = buildSectionEvidenceProjection({
    additionalEvidence: sectionObject.additionalEvidence,
    evidenceObjects: sectionObject.evidenceObjects,
  })
  const previousEvidenceObjects = Array.isArray(sectionObject.evidenceObjects)
    ? cloneValue(sectionObject.evidenceObjects)
    : []
  const previousGsilContext = buildSectionGsilContext({
    evidenceObjects: previousEvidenceObjects,
    reviewedAt: sectionObject.gsilContext?.updatedAt || '',
  })
  const reviewedAt = new Date().toISOString()
  const acceptedEvidenceObjectIds = []
  const evidenceObjects = previousEvidenceObjects.map((evidenceObject) => {
    const currentReviewStatus = normalizeSectionEvidenceReviewStatus(evidenceObject?.reviewStatus)
    if (currentReviewStatus !== DISCOVERY_EVIDENCE_REVIEW_STATUSES.PENDING) {
      return evidenceObject
    }

    const evidenceObjectId = String(evidenceObject?.evidenceObjectId || '').trim()
    if (evidenceObjectId) acceptedEvidenceObjectIds.push(evidenceObjectId)
    return {
      ...evidenceObject,
      reviewStatus,
      acceptedBy: toIdString(actorUserId),
      acceptanceTimestamp: reviewedAt,
      rejectedBy: '',
      rejectionTimestamp: '',
      lastReviewedAt: reviewedAt,
      lastReviewedBy: toIdString(actorUserId),
    }
  })

  if (acceptedEvidenceObjectIds.length === 0) {
    throw buildMutationError({
      status: 409,
      code: 'CONFLICT',
      message: 'No pending section evidence is available to accept.',
      reason: RUNTIME_INSTANCE_ERROR_REASONS.RUNTIME_ACTION_NOT_AVAILABLE,
      details: {
        runtimePath: target.runtimePath,
        sectionKey: target.sectionKey,
      },
    })
  }

  const documents = Array.isArray(sectionObject.additionalEvidence?.documents)
    ? cloneValue(sectionObject.additionalEvidence.documents)
    : []
  const nextGsilContext = buildSectionGsilContext({
    evidenceObjects,
    reviewedAt,
  })
  const acceptedEvidenceChanged = previousGsilContext.evidenceHash !== nextGsilContext.evidenceHash
  let nextSection = {
    ...sectionObject,
    additionalEvidence: buildSectionAdditionalEvidence({
      actorUserId,
      documents,
      evidenceObjects,
      updatedAt: reviewedAt,
    }),
    evidenceObjects,
    gsilContext: nextGsilContext,
  }

  if (acceptedEvidenceChanged) {
    nextSection = applyAcceptedSectionEvidenceInvalidation({
      actorUserId,
      invalidatedAt: reviewedAt,
      nextSection,
      nextSectionEvidenceHash: nextGsilContext.evidenceHash,
      previousSectionEvidenceHash: previousGsilContext.evidenceHash,
      sectionObject,
    })
  }

  const sectionEvidence = buildSectionEvidenceProjection({
    additionalEvidence: nextSection.additionalEvidence,
    evidenceObjects: nextSection.evidenceObjects,
  })
  const nextFrameworkState = cloneValue(previousFrameworkState)
  nextFrameworkState.sections = nextFrameworkState.sections || {}
  nextFrameworkState.sections[target.stateSectionKey] = nextSection
  const graphRebuild = await rebuildRuntimeIntelligenceGraphForMutation({
    actorUserId,
    buildTrigger: RUNTIME_INTELLIGENCE_GRAPH_BUILD_TRIGGERS.SECTION_EVIDENCE_REVIEWED,
    frameworkPackage,
    nextFrameworkState,
    previousFrameworkState,
    runtimeInstance,
  })

  const updatedRuntimeInstance = await persistMutationWithAudit({
    actorUserId,
    additionalDiff: {
      ...graphRebuild.auditDiff,
      reason: 'SECTION_EVIDENCE_REVIEW_ALL',
      sectionKey: target.sectionKey,
      stateSectionKey: target.stateSectionKey,
      reviewStatus,
      acceptedEvidenceObjectIds,
      acceptedEvidenceObjectCount: acceptedEvidenceObjectIds.length,
      acceptedEvidenceChanged,
      previousSectionEvidenceHash: previousGsilContext.evidenceHash,
      nextSectionEvidenceHash: nextGsilContext.evidenceHash,
    },
    auditRequest,
    runtimeInstance,
    nextFrameworkState: graphRebuild.nextFrameworkState,
    rebuiltIntelligenceGraph: graphRebuild.graph,
    previousFrameworkState,
    previousUpdatedBy,
    runtimePath: target.runtimePath,
    previousValue: previousSectionEvidence,
    nextValue: sectionEvidence,
    expectedUpdatedAt,
    updatedAtBefore,
  })

  return buildSectionEvidenceMutationResponse({
    runtimeInstance: updatedRuntimeInstance,
    target,
    previousSectionEvidence,
    sectionEvidence,
  })
}

export const clearRuntimeSectionEvidence = async ({
  actorUserId,
  auditRequest,
  scopes,
  runtimeInstanceId,
  payload,
} = {}) => {
  if (payload?.confirmClear !== true) {
    throw buildMutationError({
      status: 422,
      code: 'VALIDATION_FAILED',
      message: 'Section evidence clear requires confirmation.',
      reason: RUNTIME_INSTANCE_ERROR_REASONS.RUNTIME_ACTION_NOT_AVAILABLE,
      details: {
        confirmClear: 'confirmClear must be true',
      },
    })
  }

  const expectedUpdatedAt = payload?.expectedUpdatedAt
  const runtimeInstance = await resolveRuntimeInstanceForMutation({
    actorUserId,
    runtimeInstanceId,
    scopes,
  })

  assertRuntimeEditable(runtimeInstance)
  assertExpectedUpdatedAt({ runtimeInstance, expectedUpdatedAt })

  const frameworkPackage = await resolvePackageForAdvance(runtimeInstance?.packageId)
  const target = resolveSectionEvidenceTarget({ frameworkPackage, payload })

  await assertSectionEvidenceTargetProjectable({ frameworkPackage, runtimeInstance, target })
  await assertRuntimeSectionPathWritable({
    frameworkKey: runtimeInstance.frameworkKey,
    runtimePath: target.runtimePath,
  })

  const previousFrameworkState = cloneValue(runtimeInstance.framework_state || {})
  const previousUpdatedBy = runtimeInstance.updatedBy
  const updatedAtBefore = runtimeInstance.updatedAt instanceof Date
    ? runtimeInstance.updatedAt.toISOString()
    : runtimeInstance.updatedAt
  const previousRawSection = previousFrameworkState.sections?.[target.stateSectionKey]
  const sectionObject = normalizeRuntimeSectionObject({
    value: previousRawSection,
    sectionKey: target.sectionKey,
    runtimePath: target.runtimePath,
  })
  const previousEvidenceObjects = Array.isArray(sectionObject.evidenceObjects)
    ? cloneValue(sectionObject.evidenceObjects)
    : []
  const previousDocuments = Array.isArray(sectionObject.additionalEvidence?.documents)
    ? cloneValue(sectionObject.additionalEvidence.documents)
    : []
  const previousSectionEvidence = buildSectionEvidenceProjection({
    additionalEvidence: sectionObject.additionalEvidence,
    evidenceObjects: previousEvidenceObjects,
  })

  if (previousDocuments.length === 0 && previousEvidenceObjects.length === 0) {
    throw buildMutationError({
      status: 409,
      code: 'CONFLICT',
      message: 'There is no section evidence to clear.',
      reason: RUNTIME_INSTANCE_ERROR_REASONS.RUNTIME_ACTION_NOT_AVAILABLE,
      details: {
        runtimePath: target.runtimePath,
        sectionKey: target.sectionKey,
      },
    })
  }

  const clearedAt = new Date().toISOString()
  const previousGsilContext = buildSectionGsilContext({
    evidenceObjects: previousEvidenceObjects,
    reviewedAt: sectionObject.gsilContext?.updatedAt || '',
  })
  const nextGsilContext = buildSectionGsilContext({
    evidenceObjects: [],
    reviewedAt: clearedAt,
  })
  const acceptedEvidenceChanged = previousGsilContext.evidenceHash !== nextGsilContext.evidenceHash
  let nextSection = {
    ...sectionObject,
    additionalEvidence: buildSectionAdditionalEvidence({
      actorUserId,
      documents: [],
      evidenceObjects: [],
      updatedAt: clearedAt,
    }),
    evidenceObjects: [],
    gsilContext: nextGsilContext,
  }

  if (acceptedEvidenceChanged) {
    nextSection = applyAcceptedSectionEvidenceInvalidation({
      actorUserId,
      invalidatedAt: clearedAt,
      nextSection,
      nextSectionEvidenceHash: nextGsilContext.evidenceHash,
      previousSectionEvidenceHash: previousGsilContext.evidenceHash,
      sectionObject,
    })
  }

  const sectionEvidence = buildSectionEvidenceProjection({
    additionalEvidence: nextSection.additionalEvidence,
    evidenceObjects: nextSection.evidenceObjects,
  })
  const nextFrameworkState = cloneValue(previousFrameworkState)
  nextFrameworkState.sections = nextFrameworkState.sections || {}
  nextFrameworkState.sections[target.stateSectionKey] = nextSection
  const graphRebuild = await rebuildRuntimeIntelligenceGraphForMutation({
    actorUserId,
    buildTrigger: RUNTIME_INTELLIGENCE_GRAPH_BUILD_TRIGGERS.SECTION_EVIDENCE_UPDATED,
    frameworkPackage,
    nextFrameworkState,
    previousFrameworkState,
    runtimeInstance,
  })

  const updatedRuntimeInstance = await persistMutationWithAudit({
    actorUserId,
    additionalDiff: {
      ...graphRebuild.auditDiff,
      reason: 'SECTION_EVIDENCE_CLEAR',
      clearReason: payload?.reason || 'USER_REQUESTED_SECTION_EVIDENCE_CLEAR',
      sectionKey: target.sectionKey,
      stateSectionKey: target.stateSectionKey,
      previousDocumentCount: previousSectionEvidence.documentCount,
      nextDocumentCount: sectionEvidence.documentCount,
      previousEvidenceObjectCount: previousSectionEvidence.evidenceObjectCount,
      nextEvidenceObjectCount: sectionEvidence.evidenceObjectCount,
      acceptedEvidenceChanged,
      previousSectionEvidenceHash: previousGsilContext.evidenceHash,
      nextSectionEvidenceHash: nextGsilContext.evidenceHash,
      clearedSectionDocumentIds: previousDocuments
        .map((document) => document.sectionDocumentId || document.sourceId)
        .filter(Boolean),
      clearedSectionEvidenceObjectIds: previousEvidenceObjects
        .map((evidenceObject) => evidenceObject.evidenceObjectId)
        .filter(Boolean),
    },
    auditRequest,
    runtimeInstance,
    nextFrameworkState: graphRebuild.nextFrameworkState,
    rebuiltIntelligenceGraph: graphRebuild.graph,
    previousFrameworkState,
    previousUpdatedBy,
    runtimePath: target.runtimePath,
    previousValue: previousSectionEvidence,
    nextValue: sectionEvidence,
    expectedUpdatedAt,
    updatedAtBefore,
  })

  return buildSectionEvidenceMutationResponse({
    runtimeInstance: updatedRuntimeInstance,
    target,
    previousSectionEvidence,
    sectionEvidence,
  })
}

export const getRuntimeDiscoveryEvidence = async ({
  actorUserId,
  scopes,
  runtimeInstanceId,
} = {}) => {
  const { runtimeInstance, canViewRawEvidence } = await resolveRuntimeInstanceForEvidenceRead({
    actorUserId,
    runtimeInstanceId,
    scopes,
  })
  const frameworkState = runtimeInstance.framework_state || {}
  const evidencePack = cloneValue(frameworkState.evidence_pack || frameworkState.evidencePack || {})
  const summaries = evidencePack.summaries || {}
  const scopedViews = getCanonicalScopedViews(evidencePack)
  const lineage = evidencePack.lineage || { sources: [], builder: {} }
  const accepted = !getEvidencePackNeedsRefresh(evidencePack) && getEvidencePackStateFlag(evidencePack, 'accepted')
  const acquisition = cloneValue(evidencePack.acquisition || {})
  const evidence = cloneValue(evidencePack.evidence || {})
  const projectionCoverage = acquisition.coverage || evidence.coverage || {}
  const normalizedEvidenceObjects = normalizeDiscoveryEvidenceObjects({
    acquisitionProfile: acquisition.profile || evidencePack.acquisitionProfile,
    createdAt: evidencePack.refreshedAt,
    evidenceObjects: evidencePack.evidenceObjects,
    inputs: evidencePack.inputs,
    sourceRegistry: evidencePack.sourceRegistry || acquisition.sourceRegistry,
    sources: evidencePack.lineage?.sources || [],
  })
  const evidenceObjects = accepted
    ? acceptPendingDiscoveryEvidenceObjects({
        acceptedAt: evidencePack.acceptedAt || evidencePack.refreshedAt || '',
        actorUserId: evidencePack.acceptedBy || '',
        evidenceObjects: normalizedEvidenceObjects,
      })
    : normalizedEvidenceObjects
  const sourceRegistry = buildDiscoverySourceRegistry({
    capturedAt: evidencePack.refreshedAt,
    evidenceObjects,
    sourceRegistry: evidencePack.sourceRegistry || acquisition.sourceRegistry,
    sources: evidencePack.lineage?.sources || [],
  })
  const discoveryHealth = buildDiscoveryHealth({
    acquisitionProfile: acquisition.profile || evidencePack.acquisitionProfile || DISCOVERY_ACQUISITION_PROFILES.STANDARD,
    contradictionReviewEpoch: evidencePack.contradictionReviewEpoch,
    contradictionReviews: evidencePack.contradictionReviews,
    ...(evidenceObjects.some(isInboundEmailEvidence) ? {
      evidenceReady: getEvidencePackStateFlag(evidencePack, 'evidenceReady'),
      needsRefresh: getEvidencePackNeedsRefresh(evidencePack),
    } : {}),
    runtimeInstanceId: toIdString(runtimeInstance._id),
    coverage: {
      ...projectionCoverage,
      confidence: acquisition.confidence || evidence.confidence,
    },
    evidenceObjects,
    lastAcquisitionDate: evidencePack.refreshedAt || acquisition.completedAt,
    sourceRegistry,
  })
  const acquisitionEffectiveness = buildDiscoveryAcquisitionEffectiveness({
    acquisitionProfile: acquisition.profile || evidencePack.acquisitionProfile || DISCOVERY_ACQUISITION_PROFILES.STANDARD,
    discoveryHealth,
    evidenceObjects,
    inputs: evidencePack.inputs || {},
    sourceRegistry,
  })

  if (accepted && isPlainObject(projectionCoverage) && Object.keys(projectionCoverage).length > 0) {
    const acceptedCoverage = buildAcceptedDiscoveryCoverage(projectionCoverage)
    if (isPlainObject(acquisition)) acquisition.coverage = acceptedCoverage
    if (isPlainObject(evidence)) evidence.coverage = acceptedCoverage
  }
  applyInboundReviewToCoverage(acquisition.coverage, discoveryHealth, evidenceObjects)
  applyInboundReviewToCoverage(evidence.coverage, discoveryHealth, evidenceObjects)

  return {
    runtimeInstance: {
      id: toIdString(runtimeInstance._id),
      runtimeInstanceKey: runtimeInstance.runtimeInstanceKey,
      runtimeType: runtimeInstance.runtimeType,
      status: runtimeInstance.status,
      executionStatus: runtimeInstance.executionStatus,
      updatedAt: runtimeInstance.updatedAt instanceof Date
        ? runtimeInstance.updatedAt.toISOString()
        : runtimeInstance.updatedAt,
    },
    discovery: {
      state: evidencePack.state || { status: 'EVIDENCE_NOT_READY' },
      inputComplete: getEvidencePackStateFlag(evidencePack, 'inputComplete'),
      evidenceReady: getEvidencePackStateFlag(evidencePack, 'evidenceReady'),
      accepted,
      needsRefresh: getEvidencePackNeedsRefresh(evidencePack),
      acquisitionProfile: evidencePack.acquisition?.profile || evidencePack.acquisitionProfile || DISCOVERY_ACQUISITION_PROFILES.STANDARD,
      acquisition: {
        profile: acquisition.profile,
        label: acquisition.label,
        purpose: acquisition.purpose,
        status: acquisition.status,
        evidenceTarget: acquisition.evidenceTarget,
        coverage: acquisition.coverage,
        confidence: acquisition.confidence,
        documentAcquisition: acquisition.documentAcquisition
          ? {
              status: acquisition.documentAcquisition.status,
              sourceCount: acquisition.documentAcquisition.sourceCount,
              evidenceProduced: acquisition.documentAcquisition.evidenceProduced,
            }
          : undefined,
        websiteAcquisition: acquisition.websiteAcquisition
          ? {
              status: acquisition.websiteAcquisition.status,
              evidenceProduced: acquisition.websiteAcquisition.evidenceProduced,
            }
          : undefined,
      },
      evidenceObjectSummary: buildDiscoveryEvidenceReviewSummary(evidenceObjects),
      acquisitionEffectiveness,
      sourceRegistrySummary: {
        count: sourceRegistry.length,
        sourceTypes: Array.from(new Set(sourceRegistry.map((source) => source.sourceType).filter(Boolean))),
      },
      lineageSummary: {
        sourceCount: Array.isArray(lineage.sources) ? lineage.sources.length : 0,
        builderMode: lineage.builder?.mode || '',
      },
      inputSummary: buildEvidenceSummaryProjection(evidencePack.inputs),
      evidenceSummary: buildEvidenceSummaryProjection(evidencePack.evidence),
      summarySummary: buildEvidenceSummaryProjection(summaries),
      scopedViewSummary: buildEvidenceSummaryProjection(scopedViews),
      canViewRawEvidence,
      ...(canViewRawEvidence ? {
        inputs: evidencePack.inputs || {},
        discovery: evidencePack.discovery || {},
        summaries,
        evidence,
        sourceRegistry,
        evidenceObjects,
        discoveryHealth,
        acquisitionEffectiveness,
        lineage,
        scoped_views: scopedViews,
        revisions: Array.isArray(evidencePack.revisions) ? evidencePack.revisions : [],
      } : {}),
      ...(evidencePack.acceptedAt ? { acceptedAt: evidencePack.acceptedAt } : {}),
      ...(evidencePack.acceptedBy ? { acceptedBy: evidencePack.acceptedBy } : {}),
      ...(evidencePack.refreshedAt ? { refreshedAt: evidencePack.refreshedAt } : {}),
    },
  }
}

export const validateGeneratedReasoningArtefactsForAcceptance = ({
  frameworkPackage,
  generated,
  sectionKey,
  stateSectionKey,
} = {}) => {
  const declarations = resolvePackageReasoningArtefacts({
    frameworkPackage,
    sectionKey,
    // REGENERATE_SECTION reuses the same package-owned generated artefact
    // declarations as GENERATE_SECTION. Keep acceptance validation bound to
    // the generation contract rather than allowing the action label to skip it.
    actionKey: 'GENERATE_SECTION',
  })
  if (declarations.length === 0) return
  const candidate = {
    ...generated,
    sectionIntelligence: {
      ...(isPlainObject(generated?.sectionIntelligence) ? generated.sectionIntelligence : {}),
      ...(isPlainObject(generated?.reasoningArtefacts) ? generated.reasoningArtefacts : {}),
    },
    reasoningArtefacts: generated?.reasoningArtefacts || {},
  }
  const rebuilt = buildReasoningArtefactOutputs({
    candidate,
    declarations,
    packageKey: frameworkPackage?.packageKey,
    packageVersion: frameworkPackage?.version,
    sectionKey,
    stateSectionKey,
    inputHash: generated?.inputHash,
    evidenceHash: generated?.evidenceHash,
    dependencyHash: generated?.dependencyHash,
    sectionContractHash: generated?.generator?.sectionContractHash,
    generatedAt: generated?.generatedAt,
  })
  if (stableStringify(rebuilt.values) !== stableStringify(generated?.reasoningArtefacts || {})
    || stableStringify(rebuilt.receipts) !== stableStringify(generated?.reasoningArtefactReceipts || {})) {
    const error = new Error('Runtime section reasoning artefacts no longer match the active package contract.')
    error.status = 409
    error.code = 'CONFLICT'
    error.details = {
      reason: 'REASONING_ARTEFACT_ACCEPTANCE_INVALID',
      sectionKey,
    }
    throw error
  }
}

export const acceptRuntimeSection = async ({
  actorUserId,
  auditRequest,
  scopes,
  runtimeInstanceId,
  payload,
} = {}) => {
  const expectedUpdatedAt = payload?.expectedUpdatedAt
  const runtimeInstance = await resolveRuntimeInstanceForMutation({
    actorUserId,
    runtimeInstanceId,
    scopes,
  })

  assertRuntimeEditable(runtimeInstance)
  assertExpectedUpdatedAt({ runtimeInstance, expectedUpdatedAt })

  const frameworkPackage = await resolvePackageForAdvance(runtimeInstance?.packageId)
  const target = resolveSectionAcceptanceTarget({ frameworkPackage, payload })

  await assertRuntimeSectionPathWritable({
    frameworkKey: runtimeInstance.frameworkKey,
    runtimePath: target.runtimePath,
  })

  const previousFrameworkState = cloneValue(runtimeInstance.framework_state || {})
  const previousUpdatedBy = runtimeInstance.updatedBy
  const updatedAtBefore = runtimeInstance.updatedAt instanceof Date
    ? runtimeInstance.updatedAt.toISOString()
    : runtimeInstance.updatedAt
  const previousRawSection = previousFrameworkState.sections?.[target.stateSectionKey]
  const sectionObject = normalizeRuntimeSectionObject({
    value: previousRawSection,
    sectionKey: target.sectionKey,
    runtimePath: target.runtimePath,
  })
  const generated = getRuntimeSectionGenerated(sectionObject)
  const previousAccepted = getRuntimeSectionAccepted(sectionObject)

  if (!generated || !String(generated.content ?? '').trim()) {
    throw buildSectionAcceptanceUnavailableError({
      message: 'Runtime section cannot be accepted before generated content exists.',
      runtimePath: target.runtimePath,
      sectionKey: target.sectionKey,
    })
  }

  validateGeneratedReasoningArtefactsForAcceptance({
    frameworkPackage,
    generated,
    sectionKey: target.sectionKey,
    stateSectionKey: target.stateSectionKey,
  })

  const truthEligibility = generated.truthEligibility || sectionObject.intelligence?.truthEligibility || null
  if (truthEligibility && truthEligibility.eligible === false) {
    throw buildSectionAcceptanceUnavailableError({
      message: 'Runtime section cannot be accepted until generated content is truth eligible.',
      runtimePath: target.runtimePath,
      sectionKey: target.sectionKey,
    })
  }

  const regenerationRequiredReason = getSectionAcceptanceRegenerationRequiredReason(sectionObject)
  if (regenerationRequiredReason) {
    throw buildSectionAcceptanceUnavailableError({
      message: regenerationRequiredReason,
      runtimePath: target.runtimePath,
      sectionKey: target.sectionKey,
    })
  }

  if (isCurrentGeneratedAlreadyAccepted({ accepted: previousAccepted, generated })) {
    throw buildSectionAcceptanceUnavailableError({
      message: 'Runtime section generated content is already accepted.',
      runtimePath: target.runtimePath,
      sectionKey: target.sectionKey,
    })
  }

  const acceptedAt = new Date().toISOString()
  const accepted = buildAcceptedSectionTruth({
    actorUserId,
    acceptedAt,
    generated,
    previousAccepted,
    sectionKey: target.sectionKey,
    runtimePath: target.runtimePath,
  })
  const nextFrameworkState = cloneValue(previousFrameworkState)
  nextFrameworkState.sections = nextFrameworkState.sections || {}
  nextFrameworkState.sections[target.stateSectionKey] = {
    ...sectionObject,
    accepted,
    review: {
      ...(sectionObject.review || {}),
      status: 'ACCEPTED',
      acceptedAt,
      acceptedBy: toIdString(actorUserId),
      acceptedTruthHash: accepted.truthHash,
    },
    state: {
      ...(sectionObject.state || {}),
      status: RUNTIME_SECTION_STATES.ACCEPTED,
      acceptedAt,
      acceptedBy: toIdString(actorUserId),
      acceptedSourceGeneratedAt: generated.generatedAt || '',
      acceptedTruthHash: accepted.truthHash,
      acceptedRevisionCount: accepted.revisions.length,
      inputHash: generated.inputHash || '',
    },
    lineage: {
      ...(sectionObject.lineage || {}),
      sectionKey: target.sectionKey,
      stateSectionKey: target.stateSectionKey,
      runtimePath: target.runtimePath,
      acceptedAt,
      acceptedBy: toIdString(actorUserId),
      sourceGeneratedAt: generated.generatedAt || '',
      acceptedTruthHash: accepted.truthHash,
      inputHash: generated.inputHash || '',
    },
    intelligence: {
      ...(sectionObject.intelligence || {}),
      acceptedTruth: {
        state: 'CURRENT',
        truthHash: accepted.truthHash,
        acceptedAt,
        sourceGeneratedAt: generated.generatedAt || '',
        sourceActionKey: generated.actionKey || '',
      },
    },
    metrics: {
      ...(sectionObject.metrics || {}),
      acceptedTruthRevisionCount: accepted.revisions.length,
      acceptedTruthHash: accepted.truthHash,
      lastAcceptedAt: acceptedAt,
    },
  }
  const acceptedSection = nextFrameworkState.sections[target.stateSectionKey]
  acceptedSection.intelligence = compactSectionInsightDisplay({ intelligence: acceptedSection.intelligence, generated })
  const dependencyInvalidations = applyAcceptedTruthDependencyInvalidations({
    acceptedAt,
    actorUserId,
    frameworkPackage,
    frameworkState: nextFrameworkState,
    upstreamRuntimePath: target.runtimePath,
    upstreamSectionKey: target.sectionKey,
  })
  const graphRebuild = await rebuildRuntimeIntelligenceGraphForMutation({
    actorUserId,
    buildTrigger: RUNTIME_INTELLIGENCE_GRAPH_BUILD_TRIGGERS.SECTION_TRUTH_ACCEPTED,
    frameworkPackage,
    nextFrameworkState,
    previousFrameworkState,
    runtimeInstance,
  })

  const updatedRuntimeInstance = await persistMutationWithAudit({
    actorUserId,
    additionalDiff: {
      ...graphRebuild.auditDiff,
      ...buildDependencyInvalidationAuditDiff(dependencyInvalidations),
    },
    auditRequest,
    runtimeInstance,
    nextFrameworkState: graphRebuild.nextFrameworkState,
    rebuiltIntelligenceGraph: graphRebuild.graph,
    previousFrameworkState,
    previousUpdatedBy,
    runtimePath: target.runtimePath,
    previousValue: previousAccepted,
    nextValue: cloneValue(accepted),
    expectedUpdatedAt,
    updatedAtBefore,
  })

  return {
    runtimeInstance: {
      id: toIdString(updatedRuntimeInstance._id),
      runtimeInstanceKey: updatedRuntimeInstance.runtimeInstanceKey,
      runtimeType: updatedRuntimeInstance.runtimeType,
      status: updatedRuntimeInstance.status,
      executionStatus: updatedRuntimeInstance.executionStatus,
      updatedAt: updatedRuntimeInstance.updatedAt instanceof Date
        ? updatedRuntimeInstance.updatedAt.toISOString()
        : updatedRuntimeInstance.updatedAt,
    },
    section: {
      sectionKey: target.sectionKey,
      runtimePath: target.runtimePath,
      accepted,
      previousAccepted,
    },
    mutation: {
      runtimePath: target.runtimePath,
      operation: RUNTIME_PATH_REGISTRY_OPERATIONS.WRITE,
      previousValue: previousAccepted,
      value: cloneValue(accepted),
    },
    dependencyInvalidations,
  }
}

const runtimeStateMutationService = {
  acceptRuntimeSection,
  acceptRuntimeDiscovery,
  getRuntimeDiscoveryEvidence,
  mutateRuntimeState,
  rebuildRuntimeIntelligenceGraph,
  reviewAllRuntimeSectionEvidence,
  reviewRuntimeSectionEvidence,
  resetRuntimeDiscovery,
  updateRuntimeSectionEvidence,
  updateRuntimeDiscoveryInputs,
}

const webResearchPublicationFailure = reason => { throw webResearchError(reason, {}, 409) }
const assertWebResearchPublicationRevision = async (runtime, expectedBinding, expectedBriefHash, session = null) => {
  assertRuntimeEditable(runtime)
  assertNoControlledReplayIsolation(runtime)
  if (hashDiscoveryValue(webResearchBinding(runtime)) !== hashDiscoveryValue(expectedBinding)
    || webResearchBriefHash(runtime.framework_state?.evidence_pack?.inputs) !== expectedBriefHash) {
    webResearchPublicationFailure('PUBLICATION_BASIS_CHANGED')
  }
  const rootRuntimeId = runtime.revision?.rootRuntimeId || runtime._id
  const successor = await RuntimeInstance.findOne({ customerId: runtime.customerId, tenantId: runtime.tenantId,
    'revision.revisionNumber': { $gt: runtime.revision?.revisionNumber || 1 },
    $or: [{ 'revision.rootRuntimeId': rootRuntimeId }, { 'revision.parentRuntimeId': runtime._id }],
  }).select('_id').session(session).maxTimeMS(2000).lean()
  if (successor) webResearchPublicationFailure('PUBLICATION_REVISION_SUPERSEDED')
}

// Saving context is separate from acquisition. The admission owner resolves
// replay before this root write and admits its Run in the same transaction.
export const saveWebResearchBrief = async ({ actorUserId, scopes, runtimeInstanceId, auditRequest,
  expectedBinding, inputs, receiptTransaction } = {}) => {
  const { normalizedInputs, explicitWebsiteSources } = normalizeDiscoveryInputs(inputs)
  if (REQUIRED_DISCOVERY_INPUT_KEYS.some(key => !normalizedInputs[key]) || explicitWebsiteSources.length !== 1
    || normalizeDiscoveryWebsiteUrl(inputs.companyWebsite) !== explicitWebsiteSources[0]) {
    throw webResearchError('INPUT_INVALID', {}, 422)
  }
  const runtime = await resolveRuntimeInstanceForMutation({ actorUserId, scopes, runtimeInstanceId })
  await assertFreshPublicResearchPermission({ actorUserId, scopes, runtime, permission: 'VMF_UPDATE' })
  const previousFrameworkState = cloneValue(runtime.framework_state || {})
  const pack = previousFrameworkState.evidence_pack || {}
  const previousBriefHash = webResearchBriefHash(pack.inputs)
  await assertWebResearchPublicationRevision(runtime, expectedBinding, previousBriefHash)
  const inputHash = webResearchBriefHash(normalizedInputs)
  if (previousBriefHash === inputHash) return { briefUnchanged: true, runtime }
  if (typeof receiptTransaction?.before !== 'function' || typeof receiptTransaction.after !== 'function') {
    webResearchPublicationFailure('PUBLICATION_CONTEXT_INVALID')
  }
  const hasPriorMaterial = Boolean(pack.sourceRegistry?.length || pack.lineage?.sources?.length || pack.evidenceObjects?.length)
  const priorHold = getEvidencePackNeedsRefresh(pack)
  const ownsPriorHold = priorHold && pack.state?.webResearchBriefRefreshHash === previousBriefHash
  const state = { ...(pack.state || {}) }
  delete state.webResearchBriefRefreshHash
  if (hasPriorMaterial && (!priorHold || ownsPriorHold)) state.webResearchBriefRefreshHash = inputHash
  const needsRefresh = priorHold || hasPriorMaterial
  const sourceRefs = (pack.sourceRegistry || []).map(source => source.sourceId)
  const nextPack = { ...pack, inputs: normalizedInputs, inputComplete: true, evidenceReady: false,
    accepted: false, needsRefresh,
    state: { ...state, inputComplete: true, evidenceReady: false, accepted: false,
      needsRefresh, status: 'INPUT_REQUIRED' },
    discovery: { ...(pack.discovery || {}), seedProfile: { ...(pack.discovery?.seedProfile || {}),
      ...Object.fromEntries(DISCOVERY_INPUT_KEYS.map(key => [key, normalizedInputs[key] || ''])),
      confidence: 'USER_PROVIDED', sourceRefs } },
    summaries: { ...(pack.summaries || {}), compact: { ...(pack.summaries?.compact || {}),
      summary: `Customer research context saved for ${normalizedInputs.companyName}.`, confidence: 'USER_PROVIDED', inputHash,
      sourceRefs } },
    evidence: { ...(pack.evidence || {}), inputHash, inputKeys: Object.keys(normalizedInputs), missingInputKeys: [] },
  }
  await assertRuntimeEvidencePackWritable({ frameworkKey: runtime.frameworkKey, value: nextPack })
  const graph = await rebuildRuntimeIntelligenceGraphForMutation({ actorUserId,
    buildTrigger: RUNTIME_INTELLIGENCE_GRAPH_BUILD_TRIGGERS.EVIDENCE_UPDATED, runtimeInstance: runtime,
    previousFrameworkState, nextFrameworkState: { ...previousFrameworkState, evidence_pack: nextPack } })
  const before = receiptTransaction.before
  const transaction = { ...receiptTransaction, before: async session => {
    const replay = await before(session)
    if (replay) return replay
    await assertFreshPublicResearchPermission({ actorUserId, scopes, runtime, permission: 'VMF_UPDATE', session })
    await assertWebResearchPublicationRevision(runtime, expectedBinding, previousBriefHash, session)
    return null
  } }
  return persistMutationWithAudit({ receiptTransaction: transaction, actorUserId, auditRequest,
    runtimeInstance: runtime, nextFrameworkState: graph.nextFrameworkState, rebuiltIntelligenceGraph: graph.graph,
    previousFrameworkState, previousUpdatedBy: runtime.updatedBy,
    runtimePath: `${DISCOVERY_EVIDENCE_PACK_PATH}.inputs`, previousValue: pack.inputs || {}, nextValue: normalizedInputs,
    expectedUpdatedAt: runtime.updatedAt, updatedAtBefore: runtime.updatedAt,
    additionalDiff: { ...graph.auditDiff, webResearchBrief: { previousBriefHash, inputHash } },
  })
}

const buildWebResearchPublicationPack = ({ pack, contribution, phase, runId, runtime, actorUserId, auditRequest }) => {
  const fail = () => webResearchPublicationFailure('PUBLICATION_CONTRIBUTION_INVALID')
  if (!isPlainObject(contribution) || Object.keys(contribution).sort().join() !== 'evidenceObjects,lineageSources,sourceRegistry'
    || !['sourceRegistry', 'lineageSources', 'evidenceObjects'].every(key => Array.isArray(contribution[key]))) fail()
  const registered = attachDiscoveryRegistrationAuditRef({ sourceRegistry: contribution.sourceRegistry,
    evidenceObjects: contribution.evidenceObjects, lineage: { sources: contribution.lineageSources } }, auditRequest?.requestId)
  const addedRegistry = registered.sourceRegistry, addedSources = registered.lineage.sources, addedEvidence = registered.evidenceObjects
  const registry = cloneValue(pack.sourceRegistry || [])
  const sources = cloneValue(pack.lineage?.sources || [])
  const evidenceObjects = cloneValue(pack.evidenceObjects || [])
  const runSource = sourceId => typeof sourceId === 'string'
    && new RegExp(`^website_${runId}_[0-9]$`).test(sourceId)
  const captureFor = source => {
    if (!runSource(source?.sourceId)) fail()
    const capture = validateSourceCapture(source.sourceCapture, { sourceId: source.sourceId, contentHash: source.contentHash })
    if (capture.captureReceipt.runId !== runId || capture.captureReceipt.operation !== 'WEBSITE_DECODED_TEXT_CAPTURE'
      || capture.captureReceipt.inputIndex !== Number(source.sourceId.split('_').at(-1))) fail()
    return capture
  }
  if (phase === 'SOURCE') {
    if (!addedRegistry.length || addedRegistry.length > 10 || addedEvidence.length || addedSources.length !== addedRegistry.length) fail()
    const incomingIds = addedRegistry.map(source => source.sourceId)
    if (new Set(incomingIds).size !== incomingIds.length || new Set(addedSources.map(source => source.sourceId)).size !== incomingIds.length) fail()
    for (const source of addedRegistry) {
      const peer = addedSources.find(row => row.sourceId === source.sourceId)
      const capture = captureFor(source)
      if (!peer || registry.some(row => row.sourceId === source.sourceId) || sources.some(row => row.sourceId === source.sourceId)
        || hashDiscoveryValue(captureFor(peer)) !== hashDiscoveryValue(capture)
        || source.originalContentRef !== undefined || peer.originalContentRef !== undefined
        || source.sourceType !== 'WEBSITE' || (peer.sourceType || peer.type) !== 'WEBSITE') fail()
      registry.push({ ...cloneValue(source), evidenceProduced: 0, acceptedEvidenceObjects: 0,
        rejectedEvidenceObjects: 0, pendingEvidenceObjects: 0 })
      sources.push({ ...cloneValue(peer), evidenceProduced: 0 })
    }
  } else {
    if (addedRegistry.length || addedSources.length || !addedEvidence.length || addedEvidence.length > 100) fail()
    const incomingIds = new Set()
    for (const evidence of addedEvidence) {
      const source = registry.find(row => row.sourceId === evidence.sourceId)
      const peer = sources.find(row => row.sourceId === evidence.sourceId)
      const capture = source && captureFor(source)
      if (!source || !peer || !runSource(evidence.sourceId) || incomingIds.has(evidence.evidenceObjectId)
        || evidenceObjects.some(row => row.evidenceObjectId === evidence.evidenceObjectId)
        || evidence.reviewStatus !== 'PENDING' || ['acceptedBy', 'acceptanceTimestamp', 'rejectedBy', 'rejectionTimestamp'].some(key => evidence[key])
        || ['draftQualification', 'neutralQualification', 'postLockOrigin', 'postLockAssociation', 'controlledReplayProvenance'].some(key => Object.hasOwn(evidence, key))) fail()
      const expectedId = crypto.createHash('sha256').update(JSON.stringify({ sourceId: evidence.sourceId,
        extractedFact: evidence.extractedFact, acquisitionProfile: evidence.acquisitionProfile })).digest('hex').slice(0, 12)
      if (evidence.evidenceObjectId !== `evidence_website_${expectedId}`
        || hashDiscoveryValue(captureFor(peer)) !== hashDiscoveryValue(capture)
        || hashDiscoveryValue(source.originalContentRef) !== hashDiscoveryValue(peer.originalContentRef)
        || source.originalContentRef?.policy?.webResearch?.runId !== runId
        || source.originalContentRef.policy.webResearch.attemptId !== capture.captureReceipt.attemptId) fail()
      assertOriginalContentReference(source.originalContentRef, { source, scope: {
        customerId: runtime.customerId, tenantId: runtime.tenantId, runtimeInstanceId: runtime._id,
        runtimeInstanceKey: runtime.runtimeInstanceKey, revisionNumber: runtime.revision?.revisionNumber,
      } })
      const support = validateEvidenceSupport(evidence.evidenceSupport, { sourceId: evidence.sourceId, sourceCapture: capture })
      if (support.statementOrigin === 'MODEL_SELECTED_EXACT_SOURCE_PASSAGE'
        && (evidence.extractedFact !== support.exactExcerpt.trim().replace(/\s+/g, ' ')
          || evidence.confidence?.level !== 'UNASSESSED' || evidence.confidence.score !== 0
          || JSON.stringify(evidence.confidence.basis) !== JSON.stringify(['MODEL_SELECTED_EXACT_SOURCE_PASSAGE',
            'FACTUAL_CONFIDENCE_NOT_ASSESSED', 'SOURCE_ASSERTION_NOT_INDEPENDENTLY_VERIFIED']))) fail()
      incomingIds.add(evidence.evidenceObjectId)
      evidenceObjects.push(cloneValue(evidence))
    }
    const changedSources = new Set(addedEvidence.map(evidence => evidence.sourceId))
    for (let index = 0; index < registry.length; index++) if (changedSources.has(registry[index].sourceId)) {
      const summary = buildDiscoveryEvidenceReviewSummary(evidenceObjects.filter(row => row.sourceId === registry[index].sourceId))
      registry[index] = { ...registry[index], evidenceProduced: summary.evidenceObjectCount,
        acceptedEvidenceObjects: summary.acceptedEvidenceCount, rejectedEvidenceObjects: summary.rejectedEvidenceCount,
        pendingEvidenceObjects: summary.pendingReviewCount }
    }
  }
  assertSourceEvidenceMetadataPairs({ sources: registry, evidenceObjects })
  assertSourceEvidenceMetadataPairs({ sources, evidenceObjects })
  const now = new Date().toISOString()
  const profile = pack.acquisition?.profile || pack.acquisitionProfile || 'STANDARD'
  const { normalizedInputs } = normalizeDiscoveryInputs(pack.inputs)
  const missingInputKeys = REQUIRED_DISCOVERY_INPUT_KEYS.filter(key => !normalizedInputs[key])
  const inputComplete = !missingInputKeys.length
  const evidenceReady = inputComplete && evidenceObjects.length > 0
  const inputHash = webResearchBriefHash(pack.inputs)
  const clearsOwnedHold = phase === 'EVIDENCE' && pack.state?.webResearchBriefRefreshHash === inputHash
    && getEvidencePackNeedsRefresh(pack)
  const needsRefresh = getEvidencePackNeedsRefresh(pack) && !clearsOwnedHold
  const state = { ...(pack.state || {}) }
  if (clearsOwnedHold) delete state.webResearchBriefRefreshHash
  const hasDocuments = registry.some(source => source.sourceType === 'UPLOADED_DOCUMENT')
  const hasModelSelection = evidenceObjects.some(evidence => evidence.evidenceSupport?.statementOrigin === 'MODEL_SELECTED_EXACT_SOURCE_PASSAGE')
  const reviewSummary = buildDiscoveryEvidenceReviewSummary(evidenceObjects)
  const coverage = { ...(pack.acquisition?.coverage || pack.evidence?.coverage || {}),
    ...buildDiscoveryCoverageSummary({ evidenceObjectCount: evidenceObjects.length, evidenceReady,
      inputKeys: Object.keys(normalizedInputs), missingInputKeys, pendingReviewCount: reviewSummary.pendingReviewCount,
      rejectedEvidenceCount: reviewSummary.rejectedEvidenceCount, sourceCount: registry.length }),
    acceptedEvidenceCount: reviewSummary.acceptedEvidenceCount }
  const confidence = hasModelSelection ? { level: 'UNASSESSED', score: 0,
    basis: ['MODEL_SELECTED_EXACT_SOURCE_PASSAGE', 'FACTUAL_CONFIDENCE_NOT_ASSESSED', 'SOURCE_ASSERTION_NOT_INDEPENDENTLY_VERIFIED'] }
    : buildDiscoveryConfidenceSummary({ acquisitionProfile: profile, coverage, evidenceObjects, evidenceReady })
  const discoveryHealth = buildDiscoveryHealth({ acquisitionProfile: profile, contradictionReviewEpoch: pack.contradictionReviewEpoch,
    contradictionReviews: pack.contradictionReviews, runtimeInstanceId: toIdString(runtime._id),
    coverage: { ...coverage, confidence }, evidenceObjects, lastAcquisitionDate: now, sourceRegistry: registry })
  const acquisitionEffectiveness = buildDiscoveryAcquisitionEffectiveness({ acquisitionProfile: profile, discoveryHealth,
    evidenceObjects, inputs: normalizedInputs, sourceRegistry: registry })
  return { ...pack, inputComplete, evidenceReady, accepted: false, needsRefresh, refreshedAt: now,
    audit_refs: [...new Set([...(pack.audit_refs || []), ...(registered.audit_refs || [])])],
    sourceRegistry: registry, evidenceObjects, lineage: { ...(pack.lineage || {}), sources,
      builder: { ...(pack.lineage?.builder || {}), mode: hasModelSelection
        ? hasDocuments ? 'MODEL_ASSISTED_WEBSITE_AND_DOCUMENT_ACQUISITION' : 'MODEL_ASSISTED_WEBSITE_ACQUISITION'
        : hasDocuments ? 'DETERMINISTIC_WEBSITE_AND_DOCUMENT_ACQUISITION' : 'DETERMINISTIC_WEBSITE_ACQUISITION',
      version: 'discovery-evidence-pack-v1', adapter: hasDocuments
        ? `website-html-fetch+document-text-extraction${hasModelSelection ? '+openai-exact-passage-selection' : ''}`
        : `website-html-fetch${hasModelSelection ? '+openai-exact-passage-selection' : ''}`, acquisitionProfile: profile } },
    summaries: { ...(pack.summaries || {}), compact: { ...(pack.summaries?.compact || {}),
      sourceRefs: registry.map(source => source.sourceId), inputHash, refreshedAt: now } },
    discoveryHealth, acquisitionEffectiveness,
    state: { ...state, inputComplete, evidenceReady, accepted: false, needsRefresh,
      status: evidenceReady ? 'EVIDENCE_READY' : 'INPUT_REQUIRED', buildCompletedAt: now },
    acquisition: { ...(pack.acquisition || {}), profile, status: evidenceReady ? 'EVIDENCE_READY' : 'INPUT_REQUIRED', sourceRegistry: registry, coverage, confidence,
      discoveryHealth, effectiveness: acquisitionEffectiveness },
    evidence: { ...(pack.evidence || {}), source: hasDocuments
      ? 'DISCOVERY_INPUTS_AND_WEBSITE_ACQUISITION_AND_DOCUMENT_INGESTION' : 'DISCOVERY_INPUTS_AND_WEBSITE_ACQUISITION',
    inputKeys: Object.keys(normalizedInputs), requiredInputKeys: REQUIRED_DISCOVERY_INPUT_KEYS, missingInputKeys,
    builtAt: now, inputHash, acquisitionProfile: profile,
    sourceRefs: registry.map(source => source.sourceId), sourceCount: registry.length, coverage, confidence, reviewSummary },
    revisions: [...(pack.revisions || []), { revisionId: `web-research-${runId}-${phase.toLowerCase()}-${hashDiscoveryValue(contribution).slice(-12)}`,
      createdAt: now, createdBy: toIdString(actorUserId), reason: `WEB_RESEARCH_${phase}_PUBLISHED`,
      evidenceHash: hashDiscoveryValue({ sourceRegistry: registry, evidenceObjects }), acquisitionProfile: profile }],
  }
}

// Append through the existing audited root/typed/graph owner. The Run owner
// controls exact replay and phase admission; this owner controls the saved pack.
export const publishWebResearchEvidence = async ({ actorUserId, scopes, runtimeInstanceId, auditRequest, runId,
  expectedBinding, expectedBriefHash, contribution, receiptTransaction } = {}) => {
  const phase = receiptTransaction?.phase
  if (!/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(runId)
    || !['SOURCE', 'EVIDENCE'].includes(phase) || !receiptTransaction?.readReplay || !receiptTransaction.before || !receiptTransaction.after
    || receiptTransaction.contributionHash !== webResearchContributionHash({ phase, contribution })) {
    webResearchPublicationFailure('PUBLICATION_CONTEXT_INVALID')
  }
  for (let attempt = 0; attempt < 2; attempt++) {
    const runtime = await resolveRuntimeInstanceForMutation({ actorUserId, scopes, runtimeInstanceId })
    await assertFreshPublicResearchPermission({ actorUserId, scopes, runtime, permission: 'VMF_UPDATE' })
    const replay = await receiptTransaction.readReplay()
    if (replay) return { replayedReceipt: replay }
    await assertWebResearchPublicationRevision(runtime, expectedBinding, expectedBriefHash)
    const previousFrameworkState = cloneValue(runtime.framework_state || {})
    const pack = previousFrameworkState.evidence_pack || {}
    const nextPack = buildWebResearchPublicationPack({ pack, contribution, phase, runId, runtime, actorUserId, auditRequest })
    await assertRuntimeEvidencePackWritable({ frameworkKey: runtime.frameworkKey, value: nextPack })
    const graph = await rebuildRuntimeIntelligenceGraphForMutation({ actorUserId,
      buildTrigger: RUNTIME_INTELLIGENCE_GRAPH_BUILD_TRIGGERS.EVIDENCE_UPDATED, runtimeInstance: runtime,
      previousFrameworkState, nextFrameworkState: { ...previousFrameworkState, evidence_pack: nextPack } })
    const before = receiptTransaction.before
    const transaction = { ...receiptTransaction, before: async session => {
      const existing = await before(session)
      if (existing) return existing
      await assertFreshPublicResearchPermission({ actorUserId, scopes, runtime, permission: 'VMF_UPDATE', session })
      await assertWebResearchPublicationRevision(runtime, expectedBinding, expectedBriefHash, session)
      return null
    } }
    try {
      return await persistMutationWithAudit({ receiptTransaction: transaction, actorUserId, auditRequest,
        runtimeInstance: runtime, nextFrameworkState: graph.nextFrameworkState, rebuiltIntelligenceGraph: graph.graph,
        previousFrameworkState, previousUpdatedBy: runtime.updatedBy,
        runtimePath: DISCOVERY_EVIDENCE_PACK_PATH, previousValue: pack, nextValue: nextPack,
        expectedUpdatedAt: runtime.updatedAt, updatedAtBefore: runtime.updatedAt,
        additionalDiff: { ...graph.auditDiff, webResearchPublication: { runId, phase,
          contributionHash: transaction.contributionHash, sourceIds: [...new Set([
            ...contribution.sourceRegistry.map(row => row.sourceId), ...contribution.evidenceObjects.map(row => row.sourceId),
          ])],
          evidenceObjectIds: contribution.evidenceObjects.map(row => row.evidenceObjectId) } },
      })
    } catch (error) {
      if (attempt || error.details?.sourceMutationCommitted
        || error.details?.reason !== RUNTIME_INSTANCE_ERROR_REASONS.RUNTIME_MUTATION_STALE) throw error
    }
  }
}

// Qualification is recorded on the existing evidence owner. Keep every source,
// decision and authored envelope verbatim; rollover validates the native rows.
export const persistRuntimeEvidenceNeutralQualification = async ({ runtime, evidenceObjectId, qualification,
  actorUserId, auditRequest, payload, additionalDiff, receiptTransaction, outputStateVersion }) => {
  assertRuntimeEditable(runtime)
  const previousFrameworkState = cloneValue(runtime.framework_state || {})
  const pack = previousFrameworkState.evidence_pack || {}
  const rows = (pack.evidenceObjects || []).filter(row => row.evidenceObjectId === evidenceObjectId)
  if (rows.length !== 1) throw buildMutationError({ status: 404, code: 'NOT_FOUND', message: 'A unique evidence object is required.' })
  const nextFrameworkState = { ...previousFrameworkState, evidence_pack: { ...pack,
    evidenceObjects: pack.evidenceObjects.map(row => row.evidenceObjectId === evidenceObjectId
      ? { ...row, neutralQualification: qualification } : row) } }
  return persistMutationWithAudit({ runtimeInstance: runtime, actorUserId, auditRequest, previousFrameworkState,
    preparedStateVersion: outputStateVersion,
    nextFrameworkState, previousUpdatedBy: runtime.updatedBy, additionalDiff, receiptTransaction,
    runtimePath: `${DISCOVERY_EVIDENCE_PACK_PATH}.evidenceObjects`,
    previousValue: rows[0].neutralQualification ?? null, nextValue: qualification,
    expectedUpdatedAt: payload.expectedUpdatedAt, updatedAtBefore: runtime.updatedAt })
}

export const __testables = Object.freeze({ buildSectionRootWriteValue, resetDiscoveryDependentSections })

// A provider receipt, the normal editable evidence pack, its V2 projections
// and the required mutation audit commit together through the existing writer.
export async function appendInboundEmailEvidence({ runtime, operator, serviceActor, contribution, receiptId, receiptTransaction }) {
  assertRuntimeEditable(runtime)
  await attachNativeControlledReplayIsolation(runtime)
  assertNoControlledReplayIsolation(runtime)
  const previous = cloneValue(runtime.framework_state || {})
  const pack = previous.evidence_pack || {}
  const knownSources = pack.sourceRegistry || pack.acquisition?.sourceRegistry || []
  const knownEvidence = pack.evidenceObjects || []
  const priorLineage = pack.lineage?.sources || []
  const newSourceIds = new Set(contribution.sources.map(row => row.sourceId))
  const newEvidenceIds = new Set(contribution.evidenceObjects.map(row => row.evidenceObjectId))
  if ([...knownSources, ...priorLineage].some(row => newSourceIds.has(row.sourceId))
    || knownEvidence.some(row => newEvidenceIds.has(row.evidenceObjectId))) {
    throw new Error('Inbound evidence conflicts with the current evidence pack.')
  }
  const sourceRegistry = [...knownSources, ...contribution.sources]
  const evidenceObjects = [...knownEvidence, ...contribution.evidenceObjects]
  const reviewSummary = buildDiscoveryEvidenceReviewSummary(evidenceObjects)
  const coverage = { ...(pack.acquisition?.coverage || pack.evidence?.coverage || {}),
    sourceCount: sourceRegistry.length, evidenceObjectCount: evidenceObjects.length,
    acceptedEvidenceCount: reviewSummary.acceptedEvidenceCount, rejectedEvidenceCount: reviewSummary.rejectedEvidenceCount,
    pendingReviewCount: reviewSummary.pendingReviewCount }
  const discoveryHealth = buildDiscoveryHealth({ acquisitionProfile: pack.acquisition?.profile || 'STANDARD',
    contradictionReviewEpoch: pack.contradictionReviewEpoch, contradictionReviews: pack.contradictionReviews,
    evidenceReady: getEvidencePackStateFlag(pack, 'evidenceReady'), needsRefresh: getEvidencePackNeedsRefresh(pack),
    runtimeInstanceId: String(runtime._id), coverage, evidenceObjects, sourceRegistry,
    lastAcquisitionDate: contribution.sources[0].capturedAt })
  applyInboundReviewToCoverage(coverage, discoveryHealth, evidenceObjects)
  const acquisitionEffectiveness = buildDiscoveryAcquisitionEffectiveness({ acquisitionProfile: pack.acquisition?.profile || 'STANDARD',
    discoveryHealth, evidenceObjects, inputs: pack.inputs || {}, sourceRegistry })
  const nextPack = { ...pack, evidenceObjects, sourceRegistry, discoveryHealth, acquisitionEffectiveness,
    lineage: { ...pack.lineage, sources: [...priorLineage, ...contribution.sources] },
    acquisition: { ...pack.acquisition, sourceRegistry, coverage, discoveryHealth, effectiveness: acquisitionEffectiveness },
    evidence: { ...pack.evidence, sourceRefs: sourceRegistry.map(row => row.sourceId), sourceCount: sourceRegistry.length,
      reviewSummary, coverage } }
  // Acceptance covered the previous membership. Keep each recorded decision intact.
  if (getEvidencePackStateFlag(pack, 'accepted')) {
    nextPack.accepted = false
    const ready = getEvidencePackStateFlag(pack, 'evidenceReady') && !getEvidencePackNeedsRefresh(pack)
    nextPack.state = { ...pack.state, accepted: false, status: ready ? 'EVIDENCE_READY' : 'INPUT_REQUIRED' }
    delete nextPack.acceptedAt
    delete nextPack.acceptedBy
  }
  await assertRuntimeEvidencePackWritable({ frameworkKey: runtime.frameworkKey, value: nextPack })
  const graph = await rebuildRuntimeIntelligenceGraphForMutation({ actorUserId: operator,
    buildTrigger: RUNTIME_INTELLIGENCE_GRAPH_BUILD_TRIGGERS.EVIDENCE_UPDATED, runtimeInstance: runtime,
    previousFrameworkState: previous, nextFrameworkState: { ...previous, evidence_pack: nextPack } })
  return withMailgunCheck('transaction', () => persistMutationWithAudit({ receiptTransaction, actorUserId: operator, runtimeInstance: runtime,
    auditServiceActor: serviceActor, runtimePath: DISCOVERY_EVIDENCE_PACK_PATH,
    nextFrameworkState: graph.nextFrameworkState, rebuiltIntelligenceGraph: graph.graph,
    previousFrameworkState: previous, previousUpdatedBy: runtime.updatedBy,
    previousValue: { sourceCount: knownSources.length, evidenceCount: knownEvidence.length },
    nextValue: { receiptId, sourceIds: [...newSourceIds], evidenceObjectIds: [...newEvidenceIds] },
    expectedUpdatedAt: runtime.updatedAt, updatedAtBefore: runtime.updatedAt }))
}

// Only the private, server-fixture-gated original-content owner supplies this
// transaction context. It changes provenance, never evidence review decisions.
export const attachRuntimeEvidenceOriginalContent = async ({ actorUserId, auditRequest, scopes, runtimeInstanceId,
  sourceId, payload, originalContext } = {}) => {
  if (!originalContext?.transaction?.before || !originalContext.transaction.after) throw originalError('CONTEXT_REQUIRED', 403)
  const runtime = await resolveRuntimeInstanceForMutation({ actorUserId, scopes, runtimeInstanceId })
  const previousFrameworkState = cloneValue(runtime.framework_state || {})
  const pack = previousFrameworkState.evidence_pack || {}
  const sources = Array.isArray(pack.sourceRegistry) ? pack.sourceRegistry : []
  const matches = sources.filter(source => source.sourceId === sourceId)
  if (matches.length !== 1) throw originalError('SOURCE_MISSING', 404)
  const ref = assertOriginalContentReference(originalContext.reference, { source: matches[0], scope: {
    customerId: runtime.customerId, tenantId: runtime.tenantId, runtimeInstanceId: runtime._id,
    runtimeInstanceKey: runtime.runtimeInstanceKey, revisionNumber: runtime.revision?.revisionNumber } })
  const replace = rows => rows.map(source => source.sourceId === sourceId ? { ...source, originalContentRef: ref } : source)
  const nextPack = { ...pack, sourceRegistry: replace(sources),
    ...(Array.isArray(pack.acquisition?.sourceRegistry) ? { acquisition: { ...pack.acquisition, sourceRegistry: replace(pack.acquisition.sourceRegistry) } } : {}),
    ...(Array.isArray(pack.lineage?.sources) ? { lineage: { ...pack.lineage, sources: replace(pack.lineage.sources) } } : {}) }
  const originalBefore = originalContext.transaction.before
  originalContext.assertEditable = assertRuntimeEditable
  const receiptTransaction = { ...originalContext.transaction, storageMessage: 'Original content requires transactional storage.',
    before: async session => {
      const replay = await originalBefore(session)
      if (replay) return replay
      assertRuntimeEditable(runtime)
      if ((pack.evidenceObjects || []).some(row => row.sourceId === sourceId && Object.hasOwn(row, 'draftQualification'))) {
        throw originalError('QUALIFICATION_REVALIDATION_REQUIRED')
      }
      await assertRuntimeEvidencePackWritable({ frameworkKey: runtime.frameworkKey, value: nextPack })
      return null
    } }
  return persistMutationWithAudit({ receiptTransaction, actorUserId, auditRequest, runtimeInstance: runtime,
    previousFrameworkState, previousUpdatedBy: runtime.updatedBy,
    nextFrameworkState: { ...previousFrameworkState, evidence_pack: nextPack },
    runtimePath: `${DISCOVERY_EVIDENCE_PACK_PATH}.sourceRegistry`, previousValue: matches[0],
    nextValue: nextPack.sourceRegistry.find(source => source.sourceId === sourceId),
    additionalDiff: { originalContent: { originalId: ref.originalId, sourceId, byteHash: ref.byteHash } },
    expectedUpdatedAt: payload.expectedUpdatedAt, updatedAtBefore: runtime.updatedAt })
}

export default runtimeStateMutationService
import { attachNativeControlledReplayIsolation, assertNoControlledReplayIsolation, controlledReplayIsolationCas,
  controlledReplayIsolationWrite, controlledReplayIsolationAudit, controlledReplayIsolationRollback } from './controlledReplayIsolationService.js'
