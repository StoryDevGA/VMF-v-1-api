import { projectOutcomeRlReasoningInvocationProfile, hashOutcomeRlReasoningInvocationProfile, projectOutcomeRlReasoningProviderReceipt } from './outcomeRlReasoningInvocationProfile.js'
import { originalOutcomeQualityStageFilter } from '../utils/outcomeQualityStageSubjects.js'
import { runOutcomeDevelopmentTrace, observeOutcomeDevelopmentCheckpoint } from './outcomeDevelopmentTraceService.js'
import { assertNormalOutcomeRuntime } from './syntheticOutcomeIsolationService.js'
import { createHash, randomUUID } from 'node:crypto'
import mongoose from 'mongoose'
import { parse as parseYaml } from 'yaml'
import {
  OUTPUT_LAB_ASSET_STATUSES,
} from '../constants/runtimeOutputLab.js'
import {
  OUTCOME_STUDIO_BINDING_STATUSES,
  OUTCOME_STUDIO_BLOCKER_CODES,
  OUTCOME_STUDIO_ASSET_STATUSES,
  OUTCOME_STUDIO_ASSET_VERSION_STATUSES,
  OUTCOME_STUDIO_CONTRACT_VERSION,
  OUTCOME_STUDIO_DRAFT_ITERATION_STATUSES,
  OUTCOME_STUDIO_DRAFT_ITERATION_TYPES,
  OUTCOME_STUDIO_DRAFT_DISCARD_BLOCKER_REASONS,
  OUTCOME_STUDIO_DRAFT_STATUSES,
  OUTCOME_STUDIO_EXPORT_FORMATS,
  OUTCOME_STUDIO_GOVERNED_PHASE,
  OUTCOME_STUDIO_RENDER_FORMATS,
  OUTCOME_STUDIO_RENDER_OUTPUT_STATUSES,
  OUTCOME_STUDIO_MESSAGE_ROLES,
  OUTCOME_STUDIO_MESSAGE_STATUSES,
  OUTCOME_STUDIO_PHASE,
  OUTCOME_STUDIO_READINESS_STATES,
  OUTCOME_STUDIO_RESPONSE_STATUSES,
  OUTCOME_STUDIO_SAFETY_GATE_CODES,
  OUTCOME_STUDIO_SAFETY_GATE_STATUSES,
  OUTCOME_STUDIO_SESSION_STATUSES,
} from '../constants/runtimeOutcomeStudio.js'
import {
  DEFAULT_OUTCOME_ASSET_TYPE,
  DEFAULT_OUTCOME_WORKSPACE_TYPE,
  RUNTIME_GRAPH_NODE_TYPES,
  RUNTIME_GRAPH_RELATIONSHIP_TYPES,
  resolveKnowledgePackCategory,
} from '../constants/workspaceGovernance.js'
import {
  KNOWLEDGE_PACK_BOUNDARIES,
  KNOWLEDGE_PACK_RECEIPT_TYPES,
  resolveKnowledgePackBoundary,
  resolveKnowledgePackReceiptType,
} from '../constants/knowledgeRuntime.js'
import {
  OutcomeAsset,
  OutcomeAssetVersion,
  OutcomeRenderOutput,
  OutcomeDraft,
  OutcomeDraftIteration,
  OutcomeMessage,
  OutcomeKnowledgeCompositionPlan,
  OutcomeQualityStageExecution,
  GovernedRuntimeArtifact,
  GovernedReasoningExecution,
  OutcomeSession,
  TruthSignature,
} from '../models/index.js'
import {
  loadOutcomeKnowledgePackVersionContent,
  resolveOutcomeStudioKnowledgePackBinding,
} from './outcomeKnowledgePackRegistryService.js'
import {
  projectOutcomeStudioDeliverableDiscovery,
  resolveOutcomeStudioKnowledgeContext,
} from './outcomeStudioKnowledgeContextService.js'
import { governedApprovalScope, governedApprovalSourceFingerprint, governedFinalisationConflict, prepareGovernedOutcomeApprovalRender, readCommittedGovernedApproval, readGovernedApprovalState } from './outcomeGovernedFinalisationService.js'
import { assertOutcomeQualityStageTransactionSupport, hashOutcomeQualityStageValue } from './outcomeQualityStageExecutionService.js'
import { normalizeOutcomeArlProviderReview } from './outcomeArlReviewContract.js'
import { assertOutcomeArlTransportReceipt, NATIVE_CITATION_RECONCILIATION_TRANSPORT_VERSION } from './outcomeArlTransportRecoveryService.js'
import { assertOutcomeSelectedDocumentPrivacy } from './outcomeStudioProviderSafeContextService.js'
import { validateOutcomeGovernedQualityChain, loadOutcomeGovernedQualityChainStyleSource, projectOutcomeGovernedQualityStageReceipt } from './outcomeGovernedQualityChainValidationService.js'
import { requireOutcomeSuccessorSessionClaim, assertOutcomeSuccessorExecutionClaim, projectOutcomeSuccessorLineage,
  sanitizeOutcomeSuccessorLineage, assertOutcomeSuccessorApprovedDraftBinding } from './outcomeSuccessorOperationService.js'
import { assertOutcomeKnowledgeCompositionPlanIntegrity } from './outcomeKnowledgeCompositionPlanService.js'
import { readRuntimeEvidenceToMeaningContract, assertRuntimeEvidenceToMeaningReady } from './outcomeRuntimeEvidenceToMeaningService.js'
import { hashEvidenceToMeaningValue } from './outcomeEvidenceToMeaningContractService.js'
import { projectOutcomeSelectedTargetBinding } from './outcomeSelectedTargetService.js'
import {
  FRAMEWORK_OUTCOME_HANDOFF_BLOCKER_CODES,
  FRAMEWORK_OUTCOME_HANDOFF_STATUSES,
} from './outcomeFrameworkHandoffService.js'
import { getRuntimeStateOutcomeHandoffReadiness } from './runtimeStateRepository.js'
import {
  describeOutputDerivative,
  isOutputServiceError,
  OUTPUT_SERVICE_ERROR_CODES,
  renderOutputDerivative,
} from './outputService.js'
import {
  OUTCOME_STUDIO_ASSET_RENDERING_ERROR_CODES,
  renderOutcomeStudioAsset,
} from './outcomeStudioAssetRenderingService.js'
import { getRuntimeOutputLab } from './runtimeOutputLabService.js'
import {
  assertRuntimePermission,
  getRuntimeInstance,
  toIdString,
} from './runtimeInstanceService.js'
import {
  evaluateRuntimeTruthQuality,
  getRuntimeTruthQuality,
} from './runtimeTruthQualityService.js'
import {
  createRuntimeGraphRelationshipDocuments,
  deleteRuntimeGraphRelationshipDocuments,
  saveRuntimeGraphRelationshipDocuments,
} from './runtimeGraphRelationshipService.js'
import {
  buildOutcomeAssetPostValidationSnapshot,
  buildOutcomePostValidationAuditSummary,
  isOutcomePostValidationAllowed,
  sanitizeOutcomePostValidationSnapshot,
} from './outcomePostValidationService.js'
import {
  OUTCOME_BOUNDARY_RECEIPT_CONTRACT_VERSION,
  validateOutcomeBoundaryReceipt,
} from './outcomeBoundaryReceiptService.js'
import { validateOutcomeCustomerLanguage } from './outcomeCustomerLanguageService.js'
import { buildGovernedDraftCustomerContent } from './outcomeGovernedDraftContentService.js'
export { buildGovernedDraftCustomerContent } from './outcomeGovernedDraftContentService.js'
import {
  executeTruthCertificationPack,
  TRUTH_CERTIFICATION_EXECUTOR_KEY,
} from './truthCertificationExecutorService.js'
import {
  executeProhibitedOutputClaimsPack,
  PROHIBITED_OUTPUT_CLAIMS_EXECUTOR_KEY,
} from './prohibitedOutputClaimsExecutorService.js'
import {
  executeBlockingRulesPack,
  BLOCKING_RULES_EXECUTOR_KEY,
} from './blockingRulesExecutorService.js'
import {
  executeCertificationLevelsPack,
  CERTIFICATION_LEVELS_EXECUTOR_KEY,
} from './certificationLevelsExecutorService.js'
import {
  executeTruthQualityDimensionsPack,
  TRUTH_QUALITY_DIMENSIONS_EXECUTOR_KEY,
  TRUTH_QUALITY_DIMENSIONS_RECEIPT_KEY,
} from './truthQualityDimensionsExecutorService.js'
import {
  buildRuntimeWarningProofEvidence,
  executeRuntimeWarningRulesPack,
  RUNTIME_WARNING_RULES_EXECUTOR_KEY,
} from './runtimeWarningRulesExecutorService.js'
import {
  executeRenderingLayerPack,
  RENDERING_LAYER_EXECUTOR_KEY,
} from './renderingLayerExecutorService.js'
import {
  buildExportMetadataSnapshot,
  executeExportMetadataRulesPack,
  EXPORT_METADATA_RULES_EXECUTOR_KEY,
} from './exportMetadataRulesExecutorService.js'
import {
  executeTruthCertificationFramework,
  TRUTH_CERTIFICATION_FRAMEWORK_EXECUTOR_KEY,
  TRUTH_CERTIFICATION_FRAMEWORK_REQUIRED_VALIDATORS,
} from './truthCertificationFrameworkExecutorService.js'
import { sanitizeOutcomeEvidenceKind } from './outcomeEvidenceKindService.js'
import auditService from './auditService.js'
import {
  createGovernedReasoningExecution,
  resolveLiveTestConfiguration,
} from './governedReasoningRuntimeService.js'
import { authorizeOutcomeStudioLiveTestExecution } from './outcomeStudioReadinessService.js'
import {
  assertOutcomeStudioRequestResolution,
  buildResolvedOutcomeStudioExecutionIntent,
  classifyOutcomeStudioRequestIntent,
} from './outcomeStudioResolutionService.js'
import { buildOutcomeStudioLiveComposition, resolveOutcomeStudioCompositionInputs } from './outcomeStudioLiveCompositionBridgeService.js'
import { buildOutcomeStudioProviderRuntime } from '../config/outcomeStudioProvider.js'
import { executeOutcomeFrameworkGuidance } from './outcomeFrameworkGuidanceExecutionService.js'
import { executeOutcomeWorkingDraft } from './outcomeWorkingDraftExecutionService.js'
import { approveOutcomeWorkingDraftMeaning, buildOutcomeArlMeaningReviewOutput, developmentParagraphComparisonEnabled,
  buildDevelopmentDraftSuccessor, readDevelopmentParagraphComparison } from './outcomeArlMeaningReviewService.js'
import { removeRemitDuplicate, reviseBriefingDepartmentWording, reviseSeparateRemitSources, replaceExactBriefingHeading, replaceExactDepartmentInterpretation, applyExactBriefingRevision } from './openAiOutcomeArlMeaningReviewProviderAdapter.js'
import {
  createOutcomeNarrativePlan,
  createOutcomeShapedCandidate,
  createOutcomeShapedCandidateRevision,
} from './outcomePostArlQualityChainService.js'
import { projectOutcomeArlWorkingDraftCandidate } from './outcomeArlMeaningReviewProviderSafeContextService.js'
import { executeOutcomeRenderedExpressionRl } from './outcomeRenderedExpressionRlExecutionService.js'
import {
  OUTCOME_QUALITY_STAGE_SEQUENCE,
  OUTCOME_QUALITY_STAGE_STATUSES,
} from '../constants/outcomeGovernedQuality.js'
import {
  assertOutcomeStudioOutputContractResolution,
  completeOutcomeStudioOutputContractResolution,
  resolveOutcomeStudioConversationOutputContract,
} from './outcomeStudioOutputContractResolutionService.js'

const normalizeText = (value) => String(value ?? '').trim()
const normalizeToken = (value) => normalizeText(value).toUpperCase()
const normalizeCapabilityKey = (value) => normalizeText(value).toLowerCase()
const OUTCOME_GOVERNED_EXECUTION_SEQUENCE = Object.freeze(OUTCOME_QUALITY_STAGE_SEQUENCE.slice(0, 6))
const projectApprovedOutcomeTitle = ({ outputTypeLabel = '', title = '' } = {}) => {
  const normalizedLabel = normalizeText(outputTypeLabel)
  const normalizedTitle = normalizeText(title)
  if (normalizedLabel && normalizedTitle === `${normalizedLabel} Draft`) return normalizedLabel
  return normalizedTitle
}
const clampText = (value, maxLength = 120) => {
  const normalized = normalizeText(value)
  if (normalized.length <= maxLength) return normalized
  return `${normalized.slice(0, Math.max(0, maxLength - 3)).trim()}...`
}
const normalizePackCategory = (value, packType) =>
  resolveKnowledgePackCategory({ packCategory: value, packType })
const canUseMongoTransaction = () => mongoose.connection.readyState === 1

export const OUTCOME_STUDIO_ERROR_REASONS = Object.freeze({
  OUTCOME_ASSET_EXPORT_BLOCKED: 'OUTCOME_ASSET_EXPORT_BLOCKED',
  OUTCOME_ASSET_EXPORT_AUDIT_FAILED: 'OUTCOME_ASSET_EXPORT_AUDIT_FAILED',
  OUTCOME_ASSET_EXPORT_CONTENT_UNAVAILABLE: 'OUTCOME_ASSET_EXPORT_CONTENT_UNAVAILABLE',
  OUTCOME_ASSET_EXPORT_FORMAT_UNSUPPORTED: 'OUTCOME_ASSET_EXPORT_FORMAT_UNSUPPORTED',
  OUTCOME_ASSET_EXPORT_RENDER_FAILED: 'OUTCOME_ASSET_EXPORT_RENDER_FAILED',
  OUTCOME_ASSET_GENERATION_AUDIT_FAILED: 'OUTCOME_ASSET_GENERATION_AUDIT_FAILED',
  OUTCOME_ASSET_NOT_FOUND: 'OUTCOME_ASSET_NOT_FOUND',
  OUTCOME_ASSET_POST_VALIDATION_BLOCKED: 'OUTCOME_ASSET_POST_VALIDATION_BLOCKED',
  OUTCOME_ASSET_PREVIEW_BLOCKED: 'OUTCOME_ASSET_PREVIEW_BLOCKED',
  OUTCOME_ASSET_PREVIEW_CONTENT_UNAVAILABLE: 'OUTCOME_ASSET_PREVIEW_CONTENT_UNAVAILABLE',
  OUTCOME_ASSET_PUBLISH_AUDIT_FAILED: 'OUTCOME_ASSET_PUBLISH_AUDIT_FAILED',
  OUTCOME_ASSET_PUBLISH_BLOCKED: 'OUTCOME_ASSET_PUBLISH_BLOCKED',
  OUTCOME_ASSET_VERSION_NOT_FOUND: 'OUTCOME_ASSET_VERSION_NOT_FOUND',
  OUTCOME_DRAFT_APPROVAL_AUDIT_FAILED: 'OUTCOME_DRAFT_APPROVAL_AUDIT_FAILED',
  OUTCOME_DRAFT_APPROVAL_BLOCKED: 'OUTCOME_DRAFT_APPROVAL_BLOCKED',
  OUTCOME_DRAFT_DISCARD_AUDIT_FAILED: 'OUTCOME_DRAFT_DISCARD_AUDIT_FAILED',
  OUTCOME_DRAFT_DISCARD_BLOCKED: 'OUTCOME_DRAFT_DISCARD_BLOCKED',
  OUTCOME_DRAFT_GENERATION_AUDIT_FAILED: 'OUTCOME_DRAFT_GENERATION_AUDIT_FAILED',
  OUTCOME_DRAFT_NOT_FOUND: 'OUTCOME_DRAFT_NOT_FOUND',
  OUTCOME_DRAFT_PREVIEW_BLOCKED: 'OUTCOME_DRAFT_PREVIEW_BLOCKED',
  OUTCOME_DRAFT_PREVIEW_CONTENT_UNAVAILABLE: 'OUTCOME_DRAFT_PREVIEW_CONTENT_UNAVAILABLE',
  OUTCOME_DRAFT_REFINEMENT_AUDIT_FAILED: 'OUTCOME_DRAFT_REFINEMENT_AUDIT_FAILED',
  OUTCOME_DRAFT_REFINEMENT_BLOCKED: 'OUTCOME_DRAFT_REFINEMENT_BLOCKED',
  OUTCOME_DRAFT_REVISION_AUDIT_FAILED: 'OUTCOME_DRAFT_REVISION_AUDIT_FAILED',
  OUTCOME_DRAFT_REVISION_BLOCKED: 'OUTCOME_DRAFT_REVISION_BLOCKED',
  OUTCOME_CUSTOMER_CONTENT_BLOCKED: 'OUTCOME_CUSTOMER_CONTENT_BLOCKED',
  OUTCOME_DRAFTING_SERVICE_UNAVAILABLE: 'OUTCOME_DRAFTING_SERVICE_UNAVAILABLE',
  OUTCOME_GRAPH_RELATIONSHIP_FAILED: 'OUTCOME_GRAPH_RELATIONSHIP_FAILED',
  OUTCOME_MESSAGE_AUDIT_FAILED: 'OUTCOME_MESSAGE_AUDIT_FAILED',
  OUTCOME_MESSAGE_NOT_FOUND: 'OUTCOME_MESSAGE_NOT_FOUND',
  OUTCOME_RESPONSE_GENERATION_BLOCKED: 'OUTCOME_RESPONSE_GENERATION_BLOCKED',
  OUTCOME_SESSION_BLOCKED: 'OUTCOME_SESSION_BLOCKED',
  OUTCOME_SESSION_AUDIT_FAILED: 'OUTCOME_SESSION_AUDIT_FAILED',
  OUTCOME_SESSION_NOT_FOUND: 'OUTCOME_SESSION_NOT_FOUND',
  OUTCOME_TRUTH_DRIFT_AUDIT_FAILED: 'OUTCOME_TRUTH_DRIFT_AUDIT_FAILED',
  OUTCOME_TRUTH_UPDATE_AUDIT_FAILED: 'OUTCOME_TRUTH_UPDATE_AUDIT_FAILED',
  OUTCOME_TRUTH_UPDATE_BLOCKED: 'OUTCOME_TRUTH_UPDATE_BLOCKED',
})

const OUTCOME_STUDIO_ASSET_LIST_LIMIT = 20
const OUTCOME_STUDIO_ASSET_VERSION_LIST_LIMIT = 20
const OUTCOME_STUDIO_DRAFT_LIST_LIMIT = 20
const OUTCOME_STUDIO_MESSAGE_LIST_LIMIT = 20
const OUTCOME_STUDIO_SESSION_LIST_LIMIT = 10
const OUTCOME_CONTEXT_BINDING_LIST_LIMIT = 50
const FRAMEWORK_HANDOFF_SOURCE_TYPE = 'FRAMEWORK_HANDOFF'
const FRAMEWORK_HANDOFF_SOURCE_STATUS = 'HANDOFF_BOUND'
const TRUTH_SIGNATURE_CURRENTNESS_FIELDS = Object.freeze([
  'sourceOutputAssetId',
  'publishSnapshotId',
  'publishSnapshotHash',
  'lockSnapshotId',
  'lockSnapshotHash',
  'replayAnchorId',
  'replayAnchorHash',
  'graphVersion',
  'graphHash',
])
const TRUTH_SIGNATURE_REQUIRED_CURRENT_PROOF = Object.freeze([
  'lockSnapshotId',
  'replayAnchorId',
  'graphHash',
])
const TRUTH_SIGNATURE_DRIFT_CURRENTNESS = Object.freeze(new Set([
  'OUT_OF_DATE',
  'OBSOLETE',
]))

const createOutcomeStudioError = ({
  status,
  code,
  message,
  reason,
  details = {},
}) => {
  const err = new Error(message)
  err.status = status
  err.code = code
  err.details = {
    reason,
    ...details,
  }
  return err
}

const RL_REASONING_CLAIM_PATH = 'contextBindings.developmentRlReasoningReview'
const RL_EVIDENCE_LOCATION_CLAIM_PATH = 'contextBindings.developmentNativeEvidenceLocationRevision'
const assertRlReasoningClaimPath = claimPath => {
  if (![RL_REASONING_CLAIM_PATH, RL_EVIDENCE_LOCATION_CLAIM_PATH].includes(claimPath)) throw reasoningAckPersistenceError()
  return claimPath
}
const reasoningAckPersistenceError = () => createOutcomeStudioError({ status: 503, code: 'SERVICE_UNAVAILABLE',
  message: 'The provider acknowledgement could not be saved. The review remains locked; reload its saved status.',
  reason: 'RL_REASONING_ACK_PERSISTENCE_FAILED' })

export const recordOutcomeRlReasoningClaimReceipt = async ({ sessionRecordId, tenantId, customerId,
  runtimeInstanceId, planFingerprint, claim, receipt, claimPath = RL_REASONING_CLAIM_PATH, model = OutcomeSession }) => {
  assertRlReasoningClaimPath(claimPath)
  if (!sessionRecordId || !tenantId || !customerId || !runtimeInstanceId || !/^[a-f0-9]{64}$/.test(planFingerprint || '')
    || claim?.status !== 'CLAIMED' || !/^[a-f0-9-]{36}$/.test(claim.token || '')) throw reasoningAckPersistenceError()
  const invocationProfileHash = hashOutcomeRlReasoningInvocationProfile(projectOutcomeRlReasoningInvocationProfile())
  if (claim.invocationProfileHash !== invocationProfileHash
    || hashOutcomeRlReasoningInvocationProfile(claim.invocationProfile) !== invocationProfileHash
    || !/^[a-f0-9]{64}$/.test(claim.expectedFailedFingerprint || '')) throw reasoningAckPersistenceError()
  const incoming = projectOutcomeRlReasoningProviderReceipt(receipt)
  const previous = claim.providerReceipt && projectOutcomeRlReasoningProviderReceipt(claim.providerReceipt)
  if (previous && (previous.requestIdentity !== incoming.requestIdentity || previous.responseId !== incoming.responseId)) {
    throw reasoningAckPersistenceError()
  }
  if (previous && ['completed', 'failed', 'incomplete', 'cancelled'].includes(previous.status)
    && previous.status !== incoming.status) throw reasoningAckPersistenceError()
  const tokenUsage = incoming.tokenUsage || previous?.tokenUsage
  const providerReceipt = projectOutcomeRlReasoningProviderReceipt({ ...incoming, ...(tokenUsage ? { tokenUsage } : {}) })
  const providerUsageObservation = incoming.tokenUsage ? 'REPORTED_WITH_THIS_RESPONSE'
    : previous?.tokenUsage ? 'PRESERVED_PREVIOUS_OBSERVATION' : 'NOT_REPORTED'
  const filter = { _id: sessionRecordId, tenantId, customerId, runtimeInstanceId,
    'contextBindings.requestPlan.planFingerprint': planFingerprint,
    [claimPath + '.token']: claim.token, [claimPath + '.status']: 'CLAIMED',
    [claimPath + '.expectedFailedFingerprint']: claim.expectedFailedFingerprint,
    [claimPath + '.invocationProfileHash']: invocationProfileHash,
    ...(previous ? { [claimPath + '.providerReceipt.requestIdentity']: previous.requestIdentity,
      [claimPath + '.providerReceipt.responseId']: previous.responseId }
      : { [claimPath + '.providerReceipt']: { $exists: false } }) }
  let saved
  try {
    saved = await model.updateOne(filter, { $set: { [claimPath + '.providerReceipt']: providerReceipt,
      [claimPath + '.providerUsageObservation']: providerUsageObservation } }, { timestamps: false })
  } catch { throw reasoningAckPersistenceError() }
  if (saved?.matchedCount !== 1) throw reasoningAckPersistenceError()
  claim.providerReceipt = providerReceipt
  claim.providerUsageObservation = providerUsageObservation
  return providerReceipt
}

export const outcomeRlReasoningClaimTerminalFields = ({ completed, stageExecutionId, claimPath = RL_REASONING_CLAIM_PATH }) => {
  assertRlReasoningClaimPath(claimPath)
  return {
    [claimPath + '.status']: completed ? 'COMPLETE' : stageExecutionId ? 'REVIEW_SAVED' : 'SUBMISSION_UNCERTAIN',
    ...(stageExecutionId ? { [claimPath + '.stageExecutionId']: stageExecutionId } : {}),
  }
}

const OUTPUT_CONTRACT_CLARIFICATION_CODE = 'OUTCOME_OUTPUT_CONTRACT_CLARIFICATION_REQUIRED'
const OUTPUT_CONTRACT_STALE_CODE = 'OUTCOME_OUTPUT_CONTRACT_STALE'

const OUTPUT_CONTRACT_PACK_LIST_KEYS = Object.freeze([
  'activePacks',
  'requiredPacks',
  'optionalPacks',
  'validationPacks',
  'providerContextPacks',
  'preValidationPacks',
  'postValidationPacks',
  'lineageCertificationPacks',
  'systemOnlyPacks',
])

const outputContractBindingPacks = (binding = {}) => OUTPUT_CONTRACT_PACK_LIST_KEYS
  .flatMap((listKey) => (Array.isArray(binding[listKey]) ? binding[listKey] : []))

const outputContractRolePack = (binding = {}, packKey = '') => {
  const pack = outputContractBindingPacks(binding)
    .find((candidate) => normalizeText(candidate?.packKey).toLowerCase() === packKey)
  if (!pack) return null
  return {
    key: normalizeText(pack.packKey).toLowerCase(),
    label: normalizeText(pack.label || pack.packKey),
    version: normalizeText(pack.semanticVersion),
    selected: true,
    status: normalizeToken(pack.status || 'ACTIVE'),
    ...(normalizeToken(pack.packType) ? { packType: normalizeToken(pack.packType) } : {}),
    ...(normalizeText(pack.role) ? { role: normalizeText(pack.role) } : {}),
  }
}

const outputContractContextDescriptor = (value = {}) => {
  const descriptor = value && typeof value === 'object' ? value : {}
  const key = normalizeText(descriptor.key)
  return {
    key,
    label: normalizeText(descriptor.label) || key
      .split(/[-_\s]+/)
      .filter(Boolean)
      .map((part) => `${part.slice(0, 1).toUpperCase()}${part.slice(1)}`)
      .join(' '),
    version: normalizeText(descriptor.version),
  }
}

const buildOutputContractKnowledgeContext = ({
  binding = {},
  context = {},
  frameworkKey = '',
  frameworkVersion = '',
} = {}) => {
  const packs = []
  const seenPackKeys = new Set()
  for (const candidate of outputContractBindingPacks(binding)) {
    const packKey = normalizeText(candidate?.packKey).toLowerCase()
    if (!packKey || seenPackKeys.has(packKey)) continue
    const projected = outputContractRolePack(binding, packKey)
    if (projected) {
      packs.push(projected)
      seenPackKeys.add(packKey)
    }
  }

  return {
    outputType: outputContractContextDescriptor(context.outputType),
    outputSchema: outputContractContextDescriptor(context.outputSchema),
    style: context.style ? outputContractContextDescriptor(context.style) : null,
    framework: {
      key: normalizeToken(frameworkKey),
      label: normalizeToken(frameworkKey) === 'VMF' ? 'Value Management Framework' : normalizeText(frameworkKey),
      version: normalizeText(frameworkVersion),
    },
    knowledgePacks: packs,
  }
}

const buildOutputContractBindingSnapshot = (resolution = {}) => Object.fromEntries(
  [
    ['outputType', resolution.selectedOutputType],
    ['outputSchema', resolution.selectedOutputSchema],
    ['style', resolution.selectedStyle],
  ].filter(([, descriptor]) => normalizeText(descriptor?.version)),
)

const completeOutputContractResolution = ({
  binding = {},
  context = {},
  frameworkKey = '',
  frameworkVersion = '',
  resolution,
} = {}) => completeOutcomeStudioOutputContractResolution({
  resolution,
  knowledgeContext: buildOutputContractKnowledgeContext({
    binding,
    context,
    frameworkKey,
    frameworkVersion,
  }),
  binding: buildOutputContractBindingSnapshot(resolution),
  frameworkKey: normalizeToken(frameworkKey),
})

const throwOutputContractClarification = (resolution) => {
  throw createOutcomeStudioError({
    status: 409,
    code: OUTPUT_CONTRACT_CLARIFICATION_CODE,
    message: normalizeText(resolution?.clarificationPath?.question)
      || 'Which output would you like Outcome Studio to prepare?',
    reason: OUTPUT_CONTRACT_CLARIFICATION_CODE,
    details: {
      clarificationReason: normalizeToken(resolution?.clarificationPath?.reason),
    },
  })
}

const preservesUnavailableExplicitOutputConflict = ({
  explicitRequestedOutputTypeKey = '',
  resolution,
} = {}) => Boolean(explicitRequestedOutputTypeKey)
  && resolution?.status === 'CLARIFICATION_REQUIRED'
  && resolution?.inferenceReason === 'EXPLICIT_OUTPUT_TYPE_UNAVAILABLE'

const withOutputContractSource = (resolution, source) => assertOutcomeStudioOutputContractResolution({
  ...resolution,
  source,
})

const getPersistedOutputContractResolution = (contextBindings = {}) => {
  const resolution = contextBindings?.outputContractResolution
  if (!resolution) return null
  return assertOutcomeStudioOutputContractResolution(resolution)
}

const assertOutputContractMethodRolesCurrent = ({
  frameworkKey = '',
  methodGuidance = [],
  resolution,
} = {}) => {
  const roles = new Map((resolution?.knowledgePackRoles || []).map((entry) => [entry.role, entry]))
  for (const methodRole of ['ARL', 'RL']) {
    const expected = roles.get(methodRole)
    const actual = methodGuidance.find((entry) => normalizeToken(entry?.role) === methodRole)
    if (methodRole === 'RL' && !expected && !actual) continue
    if (!expected || !actual || normalizeText(expected.version) !== normalizeText(actual.version)) {
      throw createOutcomeStudioError({
        status: 409,
        code: 'CONFLICT',
        message: 'Outcome Studio must refresh the inferred output contract before generating this request.',
        reason: OUTPUT_CONTRACT_STALE_CODE,
        details: { staleRole: methodRole },
      })
    }
  }
  const expectedFramework = roles.get('VMF')
  if ((normalizeToken(frameworkKey) === 'VMF') !== Boolean(expectedFramework)) {
    throw createOutcomeStudioError({
      status: 409,
      code: 'CONFLICT',
      message: 'Outcome Studio must refresh the inferred output contract before generating this request.',
      reason: OUTPUT_CONTRACT_STALE_CODE,
      details: { staleRole: 'VMF' },
    })
  }
}

const assertPersistedOutputTypeCapabilityKey = ({
  actionLabel,
  availabilityKey,
  customerMessage,
  reason,
  records = [],
} = {}) => {
  const capabilityKey = records
    .map((record) => normalizeCapabilityKey(record?.outputTypeCapabilityKey))
    .find(Boolean) || ''
  if (capabilityKey) return capabilityKey

  throw createOutcomeStudioError({
    status: 409,
    code: 'CONFLICT',
    message: customerMessage || `Outcome Studio cannot ${actionLabel} until its output type is confirmed.`,
    reason,
    details: {
      [availabilityKey]: false,
      blockerReason: 'OUTPUT_TYPE_CAPABILITY_IDENTITY_MISSING',
    },
  })
}

const buildCustomerContentReviewError = ({ action = 'continue' } = {}) =>
  createOutcomeStudioError({
    status: 409,
    code: 'CUSTOMER_CONTENT_REQUIRES_REVIEW',
    message: `This content requires review before Outcome Studio can ${action}.`,
    reason: OUTCOME_STUDIO_ERROR_REASONS.OUTCOME_CUSTOMER_CONTENT_BLOCKED,
    details: {
      actionAvailable: false,
    },
  })

const buildDraftingServiceUnavailableError = () =>
  createOutcomeStudioError({
    status: 409,
    code: 'DRAFTING_SERVICE_UNAVAILABLE',
    message: 'Draft generation is temporarily unavailable. No response or draft was created.',
    reason: OUTCOME_STUDIO_ERROR_REASONS.OUTCOME_DRAFTING_SERVICE_UNAVAILABLE,
    details: {
      responseCreated: false,
      draftCreated: false,
    },
  })

export const projectOutcomeCustomerContent = (value = {}) => {
  const source = value && typeof value === 'object' ? value : {}
  const markdown = normalizeText(source.markdown)
  const sections = Array.isArray(source.sections)
    ? source.sections
        .map((section, index) => ({
          key: normalizeText(section?.key) || `section-${index + 1}`,
          label: normalizeText(section?.label || section?.heading) || `Section ${index + 1}`,
          body: normalizeText(section?.body || section?.markdown),
        }))
        .filter((section) => section.label || section.body)
    : []
  return {
    ...(markdown ? { markdown } : {}),
    ...(source.markdownHeadingOffset === 0 ? { markdownHeadingOffset: 0 } : {}), ...(source.sourceQuoteFormat === 'COMMONMARK_LITERAL_V1' ? { sourceQuoteFormat: 'COMMONMARK_LITERAL_V1' } : {}),
    ...(sections.length > 0 ? { sections } : {}),
  }
}

const getOutcomeGenerationMode = (record = {}) => normalizeToken(
  record?.lineageSummary?.grrProviderMode
  || record?.customerContent?.metadata?.grrProviderMode
  || record?.customerContent?.metadata?.generationMode,
)

const isNonCustomerReadyGeneration = (record = {}) => {
  const mode = getOutcomeGenerationMode(record)
  return mode === 'DETERMINISTIC_TEST'
    || mode === 'DETERMINISTIC'
    || mode === 'DETERMINISTIC_SCAFFOLD'
}

const assertCustomerReadyGeneration = (record = {}) => {
  if (isNonCustomerReadyGeneration(record)) throw buildDraftingServiceUnavailableError()
}

const assertOutcomeCustomerLanguage = ({
  action = 'continue',
  customerContent = {},
  filename = '',
  limitations = [],
  title = '',
  warnings = [],
} = {}) => {
  const validation = validateOutcomeCustomerLanguage({
    customerContent: projectOutcomeCustomerContent(customerContent),
    filename,
    limitations,
    title,
    warnings,
  })
  if (!validation.safe) throw buildCustomerContentReviewError({ action })
  return validation
}

const cloneValue = (value) => {
  if (value === undefined) return undefined
  return JSON.parse(JSON.stringify(value))
}

const toPlainObject = (value) => {
  if (!value) return {}
  if (typeof value.toJSON === 'function') return value.toJSON()
  if (typeof value.toObject === 'function') return value.toObject()
  return { ...value }
}

const hasOwnObjectValue = (source, key) =>
  Object.prototype.hasOwnProperty.call(source, key)

const isMongooseDocumentLike = (source) =>
  Boolean(source && typeof source.get === 'function' && typeof source.toObject === 'function')

const getObjectValue = (source, key) => {
  if (source === null || source === undefined || !key || typeof source !== 'object') return undefined
  if (source instanceof Map) return source.get(key)
  if (isMongooseDocumentLike(source)) {
    const value = source.get(key)
    if (value !== undefined) return value
  }
  if (hasOwnObjectValue(source, key)) return source[key]
  return undefined
}

const normalizeDateValue = (value) => {
  if (!value) return ''
  const date = value instanceof Date ? value : new Date(value)
  return Number.isFinite(date.getTime()) ? date.toISOString() : ''
}

const buildOutcomeMessageId = () => `out_msg_${randomUUID()}`
const buildConfirmedPlanMessageId = ({ planId, requestId }) => `out_msg_plan_${createHash('sha256')
  .update(`${normalizeText(requestId)}:${normalizeText(planId)}`)
  .digest('hex')}`
const buildConfirmedPlanMessageLookup = ({ planId, requestId, runtimeInstance, sessionId }) => ({
  messageId: buildConfirmedPlanMessageId({ planId, requestId }),
  tenantId: runtimeInstance.tenantId,
  customerId: runtimeInstance.customerId,
  runtimeInstanceId: runtimeInstance._id || runtimeInstance.id,
  sessionId,
  'contextBindings.requestPlan.requestId': requestId,
  'contextBindings.requestPlan.planId': planId,
})
const buildOutcomeAssetId = () => `outcome_asset_${randomUUID()}`
const buildOutcomeAssetVersionId = () => `outcome_asset_version_${randomUUID()}`
const buildOutcomeDraftId = () => `outcome_draft_${randomUUID()}`
const buildOutcomeDraftIterationId = () => `outcome_draft_iteration_${randomUUID()}`
const buildOutcomeSessionId = () => `out_sess_${randomUUID()}`
const buildTruthSignatureId = () => `truth_sig_${randomUUID()}`

const isEnvEnabled = (value) => ['1', 'TRUE', 'YES', 'ENABLED', 'ON'].includes(normalizeToken(value))
const isEnvDisabled = (value) => ['0', 'FALSE', 'NO', 'DISABLED', 'OFF'].includes(normalizeToken(value))

const isOutcomeStudioGrrEnabled = () => {
  const explicitFlag = process.env.STORYLINEOS_OUTCOME_STUDIO_GRR_ENABLED
  if (isEnvEnabled(explicitFlag)) return true
  if (isEnvDisabled(explicitFlag)) return false

  if (process.env.NODE_ENV === 'production') return false
  return true
}

const buildOutcomeAssetTitle = ({ session = {} } = {}) => {
  const outputTypeLabel = normalizeText(
    session.requestedOutputTypeLabel
    || session.sourceOutputTypeLabel
    || session.sourceOutput?.outputTypeLabel,
  )
  return outputTypeLabel ? `Governed ${outputTypeLabel}` : 'Governed Outcome Asset'
}

const buildOutcomeDraftTitle = ({ outputTypeLabel = '', session = {} } = {}) => {
  const resolvedOutputTypeLabel = normalizeText(
    outputTypeLabel
    || session.requestedOutputTypeLabel
    || session.sourceOutputTypeLabel
    || session.sourceOutput?.outputTypeLabel,
  )
  return resolvedOutputTypeLabel ? `${resolvedOutputTypeLabel} Draft` : 'Outcome Draft'
}

const buildGeneratedOutcomeDraftCustomerContent = ({
  responseText = '',
  session = {},
  title = '',
} = {}) => {
  const resolvedTitle = normalizeText(title) || buildOutcomeDraftTitle({ session })

  return {
    markdown: responseText,
    sections: [
      {
        key: 'draft-body',
        label: resolvedTitle,
        body: responseText,
      },
    ],
  }
}

const EXECUTION_EVIDENCE_STATUSES = new Set([
  'PASSED',
  'FAILED',
  'NOT_SUPPLIED',
  'SKIPPED',
  'NOT_RECORDED',
])
const EXECUTION_EVIDENCE_PROJECTION_DISPOSITIONS = new Set([
  'PROJECTED',
  'CATEGORY_LIMITED',
  'NO_SAFE_GUIDANCE',
  'NOT_RECORDED',
])
const EXECUTION_EVIDENCE_ADMISSION_DISPOSITIONS = new Set([
  'ADMITTED',
  'CONTEXT_LIMIT',
  'NOT_APPLICABLE',
  'NOT_ADMITTED',
  'NOT_RECORDED',
])
const OUTCOME_EXECUTION_EVIDENCE_CONTRACT_VERSION = 'outcome-studio.component-execution-evidence.v2'
const OUTCOME_EXECUTION_APPROVAL_READINESS_CONTRACT_VERSION = 'outcome-studio.execution-approval-readiness.v2'
const REQUIRED_OUTCOME_PACK_EXECUTION_CHECKS = Object.freeze([
  'RESOLUTION_VERIFIED',
  'VERSION_CONTENT_LOADED',
  'SAFE_GUIDANCE_PROJECTED',
  'PROVIDER_CONTEXT_SUPPLIED',
  'PROVIDER_COMPLETED',
])
const REQUIRED_OUTCOME_BOUNDARY_RECEIPT_CHECKS = Object.freeze({
  [KNOWLEDGE_PACK_BOUNDARIES.PRE_GENERATION_VALIDATION]: Object.freeze(['PRE_VALIDATION_PASSED']),
  [KNOWLEDGE_PACK_BOUNDARIES.POST_GENERATION_VALIDATION]: Object.freeze(['POST_VALIDATION_PASSED']),
  [KNOWLEDGE_PACK_BOUNDARIES.LINEAGE_CERTIFICATION]: Object.freeze(['LINEAGE_RETAINED']),
})
const REQUIRED_OUTCOME_RUNTIME_EXECUTION_CHECKS = Object.freeze([
  'PROVIDER_REQUEST',
  'PROVIDER_RESPONSE_SCHEMA',
  'OUTCOME_CONTENT_NORMALIZATION',
  'OUTCOME_POST_VALIDATION',
])

const sanitizeExecutionEvidenceStatus = (value) => {
  const normalized = normalizeToken(value)
  return EXECUTION_EVIDENCE_STATUSES.has(normalized) ? normalized : 'NOT_RECORDED'
}

const sanitizeExecutionEvidenceDisposition = (value, allowed) => {
  const normalized = normalizeToken(value)
  return allowed.has(normalized) ? normalized : 'NOT_RECORDED'
}

const sanitizeExecutionEvidenceBoundary = (value) => {
  const normalized = normalizeToken(value)
  return Object.values(KNOWLEDGE_PACK_BOUNDARIES).includes(normalized) ? normalized : 'NOT_RECORDED'
}

const sanitizeExecutionEvidenceReceiptType = (value) => {
  const normalized = normalizeToken(value)
  return Object.values(KNOWLEDGE_PACK_RECEIPT_TYPES).includes(normalized) ? normalized : 'NOT_RECORDED'
}

const sanitizeOutcomeExecutionCheck = (check = {}, { validatorKey = '' } = {}) => ({
  key: normalizeToken(check.key),
  status: sanitizeExecutionEvidenceStatus(check.status),
  message: normalizeText(check.message),
  providerKey: normalizeText(check.providerKey),
  model: normalizeText(check.model),
  configurationVersion: normalizeText(check.configurationVersion),
  requestId: normalizeText(check.requestId),
  responseId: normalizeText(check.responseId),
  latencyMs: Math.max(0, Number(check.latencyMs || 0)),
  schemaName: normalizeText(check.schemaName),
  schemaVersion: normalizeText(check.schemaVersion),
  strict: check.strict === true,
  evidenceKind: sanitizeOutcomeEvidenceKind(check.evidenceKind, check.key, { validatorKey }),
})

const sanitizeOutcomeExecutionEvidence = (evidence) => {
  if (!evidence || typeof evidence !== 'object') return null
  return {
    contractVersion: normalizeText(evidence.contractVersion),
    providerContextContractVersion: normalizeText(evidence.providerContextContractVersion),
    executionId: normalizeText(evidence.executionId),
    requestFingerprint: normalizeText(evidence.requestFingerprint),
    draftId: normalizeText(evidence.draftId),
    draftIterationId: normalizeText(evidence.draftIterationId),
    draftIterationNumber: Math.max(0, Number(evidence.draftIterationNumber || 0)),
    recordedAt: normalizeDateValue(evidence.recordedAt),
    packs: Array.isArray(evidence.packs)
      ? evidence.packs.map((pack) => ({
          packId: normalizeText(pack?.packId),
          versionId: normalizeText(pack?.versionId),
          contentHash: normalizeText(pack?.contentHash),
          knowledgeLayer: normalizeToken(pack?.knowledgeLayer),
          executionMode: normalizeToken(pack?.executionMode),
          packType: normalizeToken(pack?.packType),
          boundary: sanitizeExecutionEvidenceBoundary(
            pack?.boundary || resolveKnowledgePackBoundary(pack),
          ),
          receiptType: sanitizeExecutionEvidenceReceiptType(
            pack?.receiptType || resolveKnowledgePackReceiptType(pack),
          ),
          contractVersion: normalizeText(pack?.contractVersion),
          receiptKey: normalizeText(pack?.receiptKey),
          validatorKey: normalizeText(pack?.validatorKey).toLowerCase(),
          result: normalizeToken(pack?.result),
          evidenceReference: normalizeText(pack?.evidenceReference),
          projectedEntryCount: Math.max(0, Number(pack?.projectedEntryCount || 0)),
          safeCandidateEntryCount: Math.max(0, Number(pack?.safeCandidateEntryCount || 0)),
          suppliedEntryCount: Math.max(0, Number(pack?.suppliedEntryCount || 0)),
          suppliedCategories: Array.isArray(pack?.suppliedCategories)
            ? pack.suppliedCategories.map(normalizeText).filter(Boolean)
            : [],
          sharedContribution: pack?.sharedContribution === true,
          projectionDisposition: sanitizeExecutionEvidenceDisposition(
            pack?.projectionDisposition,
            EXECUTION_EVIDENCE_PROJECTION_DISPOSITIONS,
          ),
          admissionDisposition: sanitizeExecutionEvidenceDisposition(
            pack?.admissionDisposition,
            EXECUTION_EVIDENCE_ADMISSION_DISPOSITIONS,
          ),
          status: sanitizeExecutionEvidenceStatus(pack?.status),
          diagnosticOnly: pack?.diagnosticOnly === true,
          checks: Array.isArray(pack?.checks)
            ? pack.checks.map((check) => sanitizeOutcomeExecutionCheck(check, {
                validatorKey: pack?.validatorKey,
              }))
            : [],
        }))
      : [],
    runtimeChecks: Array.isArray(evidence.runtimeChecks)
      ? evidence.runtimeChecks.map((check) => sanitizeOutcomeExecutionCheck(check))
      : [],
  }
}

const completeOutcomeExecutionEvidence = ({
  boundaryReceipts = [],
  diagnosticBoundaryEvidence = [],
  draftId,
  draftIterationId,
  draftIterationNumber,
  evidence,
  knowledgePackBinding = {},
  postValidation,
} = {}) => {
  const safeEvidence = sanitizeOutcomeExecutionEvidence(evidence)
  if (!safeEvidence) return null
  const receiptByVersionId = new Map(
    [
      ...(Array.isArray(diagnosticBoundaryEvidence) ? diagnosticBoundaryEvidence : []),
      ...(Array.isArray(boundaryReceipts) ? boundaryReceipts : []),
    ]
      .map((receipt) => [normalizeText(receipt?.versionId), receipt])
      .filter(([versionId, receipt]) => versionId && receipt),
  )
  const mergeChecks = (existingChecks = [], receiptChecks = []) => {
    const checksByKey = new Map()
    for (const check of [...existingChecks, ...receiptChecks]) {
      const key = normalizeToken(check?.key)
      if (key) checksByKey.set(key, check)
    }
    return [...checksByKey.values()]
  }
  const evidenceWithBoundaryReceipts = {
    ...safeEvidence,
    packs: safeEvidence.packs.map((pack) => {
      const receipt = receiptByVersionId.get(normalizeText(pack.versionId))
      if (!receipt || normalizeText(receipt.contentHash) !== normalizeText(pack.contentHash)) {
        return pack
      }
      return {
        ...pack,
        ...receipt,
        checks: mergeChecks(
          pack.checks,
          Array.isArray(receipt.checks)
            ? receipt.checks.map((check) => sanitizeOutcomeExecutionCheck(check, {
                validatorKey: receipt.validatorKey,
              }))
            : [],
        ),
      }
    }),
  }
  const postValidationPassed = isOutcomePostValidationAllowed(postValidation)
  const boundPackLists = [
    'requiredPacks',
    'optionalPacks',
    'providerContextPacks',
    'preValidationPacks',
    'postValidationPacks',
    'lineageCertificationPacks',
    'systemOnlyPacks',
  ]
  const findBoundPack = (versionId) => boundPackLists
    .flatMap((listKey) => (Array.isArray(knowledgePackBinding[listKey])
      ? knowledgePackBinding[listKey]
      : []))
    .find((candidate) => candidate.versionId === versionId)
  const packs = evidenceWithBoundaryReceipts.packs.map((pack) => {
    const boundPack = findBoundPack(pack.versionId)
    const identifiedPack = pack.packId || !boundPack?.packId
      ? pack
      : { ...pack, packId: boundPack.packId }
    const boundary = resolveKnowledgePackBoundary({
      ...identifiedPack,
      ...(boundPack || {}),
    })
    if (boundary !== KNOWLEDGE_PACK_BOUNDARIES.POST_GENERATION_VALIDATION) return identifiedPack
    const checks = Array.isArray(identifiedPack.checks) ? [...identifiedPack.checks] : []
    const receiptType = resolveKnowledgePackReceiptType({ ...identifiedPack, boundary })
    const receiptValidation = validateOutcomeBoundaryReceipt({
      expectedPack: {
        ...(boundPack || { versionId: '', contentHash: '' }),
        boundary,
        receiptType,
      },
      receipt: identifiedPack,
    })
    const recordedPackReceipt = checks.some((check) => check.key === 'BOUNDARY_RECEIPT_RECORDED' && check.status === 'PASSED')
      && checks.some((check) => check.key === 'POST_VALIDATION_PASSED' && check.status === 'PASSED')
    if (recordedPackReceipt && receiptValidation.valid) {
      return {
        ...identifiedPack,
        boundary: KNOWLEDGE_PACK_BOUNDARIES.POST_GENERATION_VALIDATION,
        receiptType,
      }
    }
    if (identifiedPack.diagnosticOnly === true && identifiedPack.status === 'FAILED') {
      return {
        ...identifiedPack,
        boundary: KNOWLEDGE_PACK_BOUNDARIES.POST_GENERATION_VALIDATION,
        receiptType,
        status: 'FAILED',
        checks,
      }
    }
    // The asset-level validator proves the candidate was checked, but it does
    // not identify which individual pack version supplied each validation
    // rule. Do not promote a placeholder into a pack receipt here.
    const packReceiptStatus = postValidationPassed ? 'NOT_RECORDED' : 'FAILED'
    const packReceiptMessage = postValidationPassed
      ? 'Asset-level post-validation completed, but this pack version has no individual validation receipt.'
      : 'Post-generation validation did not allow this exact asset version.'
    const boundaryCheck = {
      key: 'POST_VALIDATION_PASSED',
      status: packReceiptStatus,
      message: packReceiptMessage,
    }
    const existingBoundaryCheckIndex = checks.findIndex((check) => check.key === boundaryCheck.key)
    if (existingBoundaryCheckIndex >= 0) checks[existingBoundaryCheckIndex] = boundaryCheck
    else checks.push(boundaryCheck)
    const receiptRecorded = {
      key: 'BOUNDARY_RECEIPT_RECORDED',
      status: packReceiptStatus,
      message: receiptValidation.valid
        ? packReceiptMessage
        : `${packReceiptMessage} Receipt contract: ${receiptValidation.failures.join(', ')}.`,
    }
    const existingReceiptIndex = checks.findIndex((check) => check.key === receiptRecorded.key)
    if (existingReceiptIndex >= 0) checks[existingReceiptIndex] = receiptRecorded
    else checks.push(receiptRecorded)
    return {
      ...identifiedPack,
      boundary: KNOWLEDGE_PACK_BOUNDARIES.POST_GENERATION_VALIDATION,
      receiptType,
      status: packReceiptStatus,
      checks,
    }
  })
  const runtimeChecks = evidenceWithBoundaryReceipts.runtimeChecks.map((check) => {
    if (check.key === 'OUTCOME_CONTENT_NORMALIZATION') {
      return { ...check, status: 'PASSED', message: 'Provider output was normalized into the persisted customer draft structure.' }
    }
    if (check.key === 'OUTCOME_POST_VALIDATION') {
      const validationStatus = normalizeToken(postValidation?.status)
      const validationResult = normalizeToken(postValidation?.result)
      const passed = ['PASS', 'PASSED', 'COMPLETED'].includes(validationStatus)
        && ['ALLOW', 'PASS', 'PASSED'].includes(validationResult)
      return {
        ...check,
        status: passed ? 'PASSED' : 'FAILED',
        message: passed
          ? 'Outcome post-validation completed and allowed this draft.'
          : 'Outcome post-validation did not allow this draft.',
      }
    }
    return check
  })
  return {
    ...safeEvidence,
    draftId: normalizeText(draftId),
    draftIterationId: normalizeText(draftIterationId),
    draftIterationNumber: Math.max(0, Number(draftIterationNumber || 0)),
    packs,
    runtimeChecks,
  }
}

const buildGeneratedOutcomeAssetLineageSummary = ({
  generatedAt = '',
  grrExecution = null,
  parentVersionId = '',
  runtimeInstance = {},
  session = {},
} = {}) => {
  const frameworkState = getFrameworkState(runtimeInstance)
  const revision = getObjectValue(frameworkState, 'revision') || {}
  const grrArtifact = grrExecution?.artifact && typeof grrExecution.artifact === 'object'
    ? grrExecution.artifact
    : null
  const grrCertification = grrArtifact?.certification && typeof grrArtifact.certification === 'object'
    ? grrArtifact.certification
    : {}
  return {
    sourceOutputAssetId: normalizeText(session.sourceOutputAssetId || session.sourceOutput?.outputAssetId),
    sourceOutputTypeKey: normalizeToken(session.sourceOutputTypeKey || session.sourceOutput?.outputTypeKey),
    sourceOutputTypeLabel: normalizeText(session.sourceOutputTypeLabel || session.sourceOutput?.outputTypeLabel),
    truthSignatureStatus: normalizeToken(session.truthSignature?.status),
    truthSignatureCurrentness: normalizeToken(session.truthSignature?.currentness),
    runtimeRevisionId: normalizeText(
      getObjectValue(revision, 'revisionId')
      || getObjectValue(frameworkState, 'revisionId')
      || getObjectValue(runtimeInstance, 'currentRevisionId'),
    ),
    runtimeRevisionNumber: Number(
      getObjectValue(revision, 'revisionNumber')
      || getObjectValue(frameworkState, 'revisionNumber')
      || getObjectValue(runtimeInstance, 'currentRevisionNumber')
      || 0,
    ),
    parentVersionId: normalizeText(parentVersionId),
    generatedAt,
    grrExecutionId: normalizeText(grrExecution?.executionId),
    grrRuntimeArtifactId: normalizeText(grrArtifact?.runtimeArtifactId),
    grrProviderMode: normalizeToken(grrExecution?.providerMode),
    grrRuntimeStateWrites: {
      status: normalizeToken(grrExecution?.runtimeStateWrites?.status),
      reason: normalizeText(grrExecution?.runtimeStateWrites?.reason),
    },
    grrKnowledgeBinding: {
      manifestId: normalizeText(grrExecution?.knowledgeManifest?.manifestId),
      manifestKey: normalizeText(grrExecution?.knowledgeManifest?.manifestKey),
      manifestVersion: normalizeText(grrExecution?.knowledgeManifest?.semanticVersion),
      status: normalizeToken(grrExecution?.knowledgeBinding?.status),
      contentVisible: grrExecution?.knowledgeBinding?.contentVisible === true,
      packContentLoaded: grrExecution?.knowledgeBinding?.packContentLoaded === true,
    },
    grrCertification: {
      certifiedTruthOnly: grrCertification.certifiedTruthOnly === true,
      runtimeArtifactIsCertifiedTruth: grrCertification.runtimeArtifactIsCertifiedTruth === true,
      requiresSeparateCertificationBeforeTruthReuse:
        grrCertification.requiresSeparateCertificationBeforeTruthReuse === true,
    },
    componentExecutionEvidence: sanitizeOutcomeExecutionEvidence(grrExecution?.executionEvidence),
  }
}

const buildGrrOutcomeResponseText = ({
  grrExecution = null,
  outputTypeLabel = '',
  session = {},
} = {}) => {
  const artifact = grrExecution?.artifact && typeof grrExecution.artifact === 'object'
    ? grrExecution.artifact
    : {}
  const generatedOutput = artifact.generatedOutput && typeof artifact.generatedOutput === 'object'
    ? artifact.generatedOutput
    : {}
  const markdown = normalizeText(artifact.markdown)
  if (markdown && normalizeToken(grrExecution?.providerMode) !== 'DETERMINISTIC_TEST') return markdown

  const title = buildOutcomeDraftTitle({ outputTypeLabel, session })
  const summary = normalizeText(generatedOutput.summary)
  const sections = Array.isArray(generatedOutput.sections) ? generatedOutput.sections : []
  const sectionMarkdown = sections
    .map((section, index) => {
      const heading = normalizeText(section?.heading) || `Section ${index + 1}`
      const narrative = normalizeText(section?.narrative || section?.body || section?.summary)
      return [`## ${heading}`, narrative].filter(Boolean).join('\n\n')
    })
    .filter(Boolean)

  return [
    `# ${title}`,
    summary,
    ...sectionMarkdown,
  ].filter(Boolean).join('\n\n')
}

const getDraftIterationMarkdown = (iteration = {}) => {
  const customerContent = iteration?.customerContent && typeof iteration.customerContent === 'object'
    ? iteration.customerContent
    : {}
  const markdown = normalizeText(customerContent.markdown)
  if (markdown) return markdown

  const sectionBody = Array.isArray(customerContent.sections)
    ? customerContent.sections
      .map((section) => normalizeText(section?.body || section?.summary || section?.narrative))
      .filter(Boolean)
      .join('\n\n')
    : ''
  return sectionBody || ''
}

const getDraftRefinementOperationMode = () => 'FULL_DRAFT'

const buildDraftRefinementMetadata = ({
  currentIteration = {},
  requestResolution = {},
} = {}) => ({
  operation: 'DRAFT_REFINEMENT',
  mode: getDraftRefinementOperationMode({ requestResolution }),
  intentType: normalizeToken(requestResolution?.intent?.type),
  sourceIterationId: normalizeText(currentIteration.draftIterationId),
  sourceIterationNumber: Number(currentIteration.iterationNumber || 0),
  compare: {
    available: true,
    fromIterationId: normalizeText(currentIteration.draftIterationId),
    toIterationId: '',
  },
  revert: {
    available: true,
    targetIterationId: normalizeText(currentIteration.draftIterationId),
  },
  preservedPreviousContent: true,
})

const buildRefinedOutcomeDraftResponseText = ({
  currentIteration = {},
  generatedResponseText = '',
  grrExecution = null,
  message = {},
  outputTypeLabel = '',
  requestResolution = {},
  session = {},
} = {}) => {
  const providerMode = normalizeToken(grrExecution?.providerMode)
  const generatedText = normalizeText(generatedResponseText)
  if (generatedText && providerMode && providerMode !== 'DETERMINISTIC_TEST') return generatedText

  const title = buildOutcomeDraftTitle({ outputTypeLabel, session })
  const previousMarkdown = getDraftIterationMarkdown(currentIteration) || `# ${title}`
  const refinementRequest = clampText(normalizeText(message.prompt), 500)
  const intentType = normalizeToken(requestResolution?.intent?.type) || 'REFINEMENT_REQUEST'
  return [
    previousMarkdown,
    '',
    '## Draft Refinement Update',
    '',
    `Intent: ${intentType}.`,
    refinementRequest ? `Requested change: ${refinementRequest}` : '',
    'Unchanged draft sections are preserved from the previous iteration unless the requested refinement explicitly changes them.',
  ].filter(Boolean).join('\n\n')
}

const buildGrrExecutionIntent = ({
  currentDraftIteration = null,
  message = {},
  requestResolution = null,
  session = {},
} = {}) => {
  const prompt = normalizeText(message.prompt)
  const currentDraftContext = requestResolution?.intent?.refinement
    ? clampText(getDraftIterationMarkdown(currentDraftIteration), 2500)
    : ''
  if (requestResolution?.canProceed) {
    return [
      buildResolvedOutcomeStudioExecutionIntent({
        prompt,
        resolution: requestResolution,
      }),
      currentDraftContext
        ? `Current conversation draft content for refinement:\n${currentDraftContext}`
        : '',
    ].filter(Boolean).join('\n\n').slice(0, 5000)
  }

  const outputTypeLabel = normalizeText(session.sourceOutputTypeLabel || session.sourceOutput?.outputTypeLabel)
  return [
    outputTypeLabel ? `Outcome Studio ${outputTypeLabel} request.` : 'Outcome Studio governed response request.',
    prompt,
  ].filter(Boolean).join('\n\n').slice(0, 2000)
}

const buildOutcomeWarningsFromGrr = ({ grrExecution = null } = {}) => {
  const warnings = Array.isArray(grrExecution?.artifact?.warnings)
    ? grrExecution.artifact.warnings
    : Array.isArray(grrExecution?.warnings)
      ? grrExecution.warnings
      : []
  return warnings
    .map(normalizeText)
    .filter((warning) => warning && validateOutcomeCustomerLanguage(warning, {
      path: 'warnings',
    }).safe)
}

const buildOutcomeLimitationsFromGrr = ({ grrExecution = null } = {}) => {
  if (!grrExecution) return []

  const limitations = Array.isArray(grrExecution?.artifact?.limitations)
    ? grrExecution.artifact.limitations
    : Array.isArray(grrExecution?.limitations)
      ? grrExecution.limitations
      : []
  return [
    ...limitations.map(normalizeText).filter(Boolean),
    'Generated drafts must be reviewed before their information is reused as an approved business source.',
  ]
    .filter((value, index, values) => value && values.indexOf(value) === index)
    .filter((limitation) => validateOutcomeCustomerLanguage(limitation, {
      path: 'limitations',
    }).safe)
}

const getRuntimeScope = (runtimeInstance = {}) => ({
  tenantId: runtimeInstance.tenantId,
  customerId: runtimeInstance.customerId,
  runtimeInstanceId: runtimeInstance._id || runtimeInstance.id,
  runtimeInstanceKey: runtimeInstance.runtimeInstanceKey || '',
  runtimeType: runtimeInstance.runtimeType || '',
  frameworkKey: runtimeInstance.frameworkKey || '',
  packageKey: runtimeInstance.packageKey || '',
  packageVersion: runtimeInstance.packageVersion || '',
  projectId: runtimeInstance.projectId || null,
  outcomeId: runtimeInstance.outcomeId || null,
})

const getFrameworkState = (runtimeInstance = {}) =>
  getObjectValue(runtimeInstance, 'framework_state')
  || getObjectValue(runtimeInstance, 'frameworkState')
  || {}

const buildRuntimeTruthEvidence = (runtimeInstance = {}) => {
  const frameworkState = getFrameworkState(runtimeInstance)
  const revision = getObjectValue(runtimeInstance, 'revision') || {}
  const publish = getObjectValue(frameworkState, 'publish') || {}
  const lock = getObjectValue(frameworkState, 'lock') || {}
  const publishSnapshot = getObjectValue(publish, 'snapshot') || getObjectValue(lock, 'publish') || {}
  const lockSnapshot = getObjectValue(lock, 'snapshot') || {}
  const replayAnchor = getObjectValue(lock, 'replayAnchor') || getObjectValue(lock, 'anchor') || {}
  const graph = getObjectValue(frameworkState, 'intelligence_graph') || {}

  return {
    publishSnapshotId: normalizeText(getObjectValue(publishSnapshot, 'snapshotId')),
    publishSnapshotHash: normalizeText(getObjectValue(publishSnapshot, 'snapshotHash')),
    lockSnapshotId: normalizeText(getObjectValue(lockSnapshot, 'snapshotId')),
    lockSnapshotHash: normalizeText(getObjectValue(lockSnapshot, 'snapshotHash')),
    replayAnchorId: normalizeText(
      getObjectValue(replayAnchor, 'replayAnchorId')
      || getObjectValue(replayAnchor, 'anchorId'),
    ),
    replayAnchorHash: normalizeText(
      getObjectValue(replayAnchor, 'replayAnchorHash')
      || getObjectValue(replayAnchor, 'anchorHash'),
    ),
    runtimeRevision: normalizeText(
      getObjectValue(revision, 'revisionNumber')
      ?? getObjectValue(runtimeInstance, 'currentRevisionNumber'),
    ),
    graphVersion: normalizeText(getObjectValue(graph, 'graphVersion')),
    graphHash: normalizeText(getObjectValue(graph, 'graphHash')),
  }
}

const deriveTruthQualityBandFromScore = (value) => {
  const score = Number(value)
  if (!Number.isFinite(score) || score < 0 || score > 100) return ''
  if (score < 40) return 'LOW'
  if (score < 70) return 'MEDIUM'
  if (score < 90) return 'HIGH'
  return 'VERY_HIGH'
}

const resolveTruthQualityBand = ({ explicitBand, score } = {}) => (
  deriveTruthQualityBandFromScore(score) || normalizeToken(explicitBand)
)

export const buildTruthCertificationCandidate = ({
  grrExecution = null,
  runtimeInstance = {},
  truthSignature = {},
  customerContent = {},
} = {}) => {
  const artifact = grrExecution?.artifact && typeof grrExecution.artifact === 'object'
    ? grrExecution.artifact
    : {}
  const artifactEvidence = artifact.truthEvidence && typeof artifact.truthEvidence === 'object'
    ? artifact.truthEvidence
    : {}
  const artifactQuality = artifact.truthQuality && typeof artifact.truthQuality === 'object'
    ? artifact.truthQuality
    : {}
  const quality = artifactQuality.quality && typeof artifactQuality.quality === 'object'
    ? artifactQuality.quality
    : artifactQuality
  const certifiedTruth = grrExecution?.certifiedTruth && typeof grrExecution.certifiedTruth === 'object'
    ? grrExecution.certifiedTruth
    : {}
  const signatureEvidence = truthSignature?.evidence && typeof truthSignature.evidence === 'object'
    ? truthSignature.evidence
    : {}
  const runtimeEvidence = buildRuntimeTruthEvidence(runtimeInstance)
  const customerLanguageSafe = validateOutcomeCustomerLanguage(customerContent).safe
  const candidate = {
    ...signatureEvidence,
    ...runtimeEvidence,
    ...certifiedTruth,
    ...artifactEvidence,
    ...quality,
    acceptedTruthCount: certifiedTruth.acceptedTruthCount
      ?? signatureEvidence.acceptedTruthCount
      ?? quality.confidence?.acceptedTruthCount,
    requiredTruthCount: certifiedTruth.requiredTruthCount
      ?? signatureEvidence.requiredTruthCount,
    evidenceCount: signatureEvidence.evidenceCount
      ?? quality.confidence?.acceptedEvidenceCount,
    sourceCount: signatureEvidence.sourceCount
      ?? quality.sourceDiversity?.sourceRecordCount,
    coverageScore: artifactEvidence.coverageScore
      ?? quality.coverageScore
      ?? quality.coverage?.score
      ?? signatureEvidence.coverageScore,
    confidenceScore: artifactEvidence.confidenceScore
      ?? quality.confidenceScore
      ?? quality.confidence?.score
      ?? signatureEvidence.confidenceScore,
    sourceDiversityScore: artifactEvidence.sourceDiversityScore
      ?? quality.sourceDiversityScore
      ?? quality.sourceDiversity?.score
      ?? signatureEvidence.sourceDiversityScore,
    confidenceBand: resolveTruthQualityBand({
      explicitBand: artifactEvidence.confidenceBand
        ?? quality.confidenceBand
        ?? quality.confidence?.band
        ?? signatureEvidence.confidenceBand,
      score: artifactEvidence.confidenceScore
        ?? quality.confidenceScore
        ?? quality.confidence?.score
        ?? signatureEvidence.confidenceScore,
    }),
    sourceDiversityBand: normalizeToken(
      artifactEvidence.sourceDiversityBand
        ?? quality.sourceDiversityBand
        ?? quality.sourceDiversity?.band
        ?? signatureEvidence.sourceDiversityBand,
    ),
    contradictionCount: artifactEvidence.contradictionCount
      ?? quality.contradictionCount
      ?? quality.contradictions?.count
      ?? signatureEvidence.contradictionCount,
    unresolvedContradictionCount: artifactEvidence.unresolvedContradictionCount
      ?? quality.unresolvedContradictionCount
      ?? quality.contradictions?.unresolvedCount
      ?? signatureEvidence.unresolvedContradictionCount,
    contradictionRisk: artifactEvidence.contradictionRisk
      ?? quality.contradictionRisk
      ?? quality.contradictionRisk?.level
      ?? signatureEvidence.contradictionRisk,
    limitations: Array.isArray(grrExecution?.limitations)
      ? grrExecution.limitations.map(normalizeText).filter(Boolean)
      : [],
    rawGraphLeakageDetected: artifactEvidence.rawGraphLeakageDetected
      ?? artifact.rawGraphLeakageDetected
      ?? signatureEvidence.rawGraphLeakageDetected
      ?? !customerLanguageSafe,
  }
  const proofEvidence = buildRuntimeWarningProofEvidence({
    runtimeInstance,
    explicitSources: [artifactEvidence, certifiedTruth, signatureEvidence],
  })
  delete candidate.customerProofPresent
  delete candidate.economicProofPresent
  return {
    ...candidate,
    ...proofEvidence,
  }
}

export const buildOutcomeStudioTruthCertificationCandidate = ({
  baseCandidate = {},
  runtimeQuality = {},
} = {}) => ({
  ...baseCandidate,
  acceptedTruthCount: runtimeQuality.confidence?.acceptedTruthCount
    ?? baseCandidate.acceptedTruthCount,
  evidenceCount: runtimeQuality.confidence?.acceptedEvidenceCount
    ?? baseCandidate.evidenceCount,
  coverageScore: runtimeQuality.coverage?.score
    ?? baseCandidate.coverageScore,
  confidenceScore: runtimeQuality.confidence?.score
    ?? baseCandidate.confidenceScore,
  sourceDiversityScore: runtimeQuality.sourceDiversity?.score
    ?? baseCandidate.sourceDiversityScore,
  confidenceBand: resolveTruthQualityBand({
    explicitBand: runtimeQuality.confidence?.band
      ?? baseCandidate.confidenceBand,
    score: runtimeQuality.confidence?.score
      ?? baseCandidate.confidenceScore,
  }),
  sourceDiversityBand: normalizeToken(
    runtimeQuality.sourceDiversity?.band
      ?? baseCandidate.sourceDiversityBand,
  ),
  contradictionCount: runtimeQuality.contradictionRisk?.count
    ?? baseCandidate.contradictionCount,
  unresolvedContradictionCount: runtimeQuality.contradictionRisk?.unresolvedCount
    ?? baseCandidate.unresolvedContradictionCount,
  contradictionRisk: runtimeQuality.contradictionRisk?.level
    ?? baseCandidate.contradictionRisk,
})

const findPostValidationPack = (knowledgePackBinding = {}, packKey) => [
  ...(Array.isArray(knowledgePackBinding.postValidationPacks)
    ? knowledgePackBinding.postValidationPacks
    : []),
  ...(Array.isArray(knowledgePackBinding.validationPacks)
    ? knowledgePackBinding.validationPacks
    : []),
].find((pack) => (
  normalizeText(pack?.packKey).toLowerCase() === normalizeText(packKey).toLowerCase()
    && resolveKnowledgePackBoundary(pack) === KNOWLEDGE_PACK_BOUNDARIES.POST_GENERATION_VALIDATION
))

const executeTruthCertificationBoundary = async ({
  asset = {},
  candidate = {},
  customerContent = {},
  knowledgePackBinding = {},
  version = {},
} = {}) => {
  const pack = findPostValidationPack(knowledgePackBinding, TRUTH_CERTIFICATION_EXECUTOR_KEY)
  if (!pack?.versionId) return null

  try {
    const loaded = await loadOutcomeKnowledgePackVersionContent({
      packId: pack.packId,
      versionId: pack.versionId,
    })
    if (!loaded?.available || loaded.packKey !== TRUTH_CERTIFICATION_EXECUTOR_KEY) return null
    const result = executeTruthCertificationPack({
      pack,
      packContent: loaded.content,
      candidate,
      customerContent,
      asset,
      version,
    })
    return result.status === 'PASSED' ? result.receipt : null
  } catch (_error) {
    // The existing Outcome Studio asset-level validator remains authoritative
    // for candidate content. A loader or executor failure must leave the exact
    // pack receipt absent so approval stays fail-closed.
    return null
  }
}

const executeProhibitedOutputClaimsBoundary = async ({
  asset = {},
  customerContent = {},
  knowledgePackBinding = {},
  version = {},
} = {}) => {
  const pack = findPostValidationPack(knowledgePackBinding, PROHIBITED_OUTPUT_CLAIMS_EXECUTOR_KEY)
  if (!pack?.versionId) return null

  try {
    const loaded = await loadOutcomeKnowledgePackVersionContent({
      packId: pack.packId,
      versionId: pack.versionId,
    })
    if (!loaded?.available || loaded.packKey !== PROHIBITED_OUTPUT_CLAIMS_EXECUTOR_KEY) return null
    const result = executeProhibitedOutputClaimsPack({
      pack,
      packContent: loaded.content,
      customerContent,
      asset,
      version,
    })
    return result.status === 'PASSED' ? result.receipt : null
  } catch (_error) {
    // A loader or executor failure must leave the exact pack receipt absent so
    // the approval gate remains fail-closed.
    return null
  }
}

const executeBlockingRulesBoundary = async ({
  asset = {},
  candidate = {},
  knowledgePackBinding = {},
  version = {},
} = {}) => {
  const pack = findPostValidationPack(knowledgePackBinding, BLOCKING_RULES_EXECUTOR_KEY)
  if (!pack?.versionId) return null

  try {
    const loaded = await loadOutcomeKnowledgePackVersionContent({
      packId: pack.packId,
      versionId: pack.versionId,
    })
    if (!loaded?.available || loaded.packKey !== BLOCKING_RULES_EXECUTOR_KEY) return null
    const result = executeBlockingRulesPack({
      pack,
      packContent: loaded.content,
      candidate,
      asset,
      version,
    })
    return result.status === 'PASSED' ? result.receipt : null
  } catch (_error) {
    // A loader or executor failure leaves the exact pack receipt absent so the
    // approval gate remains fail-closed.
    return null
  }
}

const executeCertificationLevelsBoundary = async ({
  asset = {},
  candidate = {},
  knowledgePackBinding = {},
  version = {},
} = {}) => {
  const pack = findPostValidationPack(knowledgePackBinding, CERTIFICATION_LEVELS_EXECUTOR_KEY)
  if (!pack?.versionId) return null

  try {
    const loaded = await loadOutcomeKnowledgePackVersionContent({
      packId: pack.packId,
      versionId: pack.versionId,
    })
    if (!loaded?.available || loaded.packKey !== CERTIFICATION_LEVELS_EXECUTOR_KEY) return null
    const result = executeCertificationLevelsPack({
      pack,
      packContent: loaded.content,
      candidate,
      asset,
      version,
    })
    return result.status === 'PASSED' ? result : null
  } catch (_error) {
    // A loader or executor failure leaves the exact pack receipt absent so the
    // approval gate remains fail-closed.
    return null
  }
}

const buildTruthQualityDimensionsDiagnosticEvidence = ({
  pack = {},
  result = {},
  asset = {},
  version = {},
} = {}) => {
  const assetId = normalizeText(asset.outcomeAssetId || asset.assetId)
  const assetVersionId = normalizeText(version.outcomeAssetVersionId || version.versionId)
  return {
    contractVersion: OUTCOME_BOUNDARY_RECEIPT_CONTRACT_VERSION,
    versionId: normalizeText(pack.versionId),
    contentHash: normalizeText(pack.contentHash),
    boundary: KNOWLEDGE_PACK_BOUNDARIES.POST_GENERATION_VALIDATION,
    receiptType: KNOWLEDGE_PACK_RECEIPT_TYPES.POST_VALIDATION,
    receiptKey: TRUTH_QUALITY_DIMENSIONS_RECEIPT_KEY,
    validatorKey: TRUTH_QUALITY_DIMENSIONS_EXECUTOR_KEY,
    result: 'BLOCK',
    evidenceReference: `outcome:${assetId}:${assetVersionId}:${TRUTH_QUALITY_DIMENSIONS_EXECUTOR_KEY}:${result.executionId}`,
    status: result.status,
    checks: Array.isArray(result.checks) ? result.checks : [],
    diagnosticOnly: true,
  }
}

const executeTruthQualityDimensionsBoundary = async ({
  asset = {},
  candidate = {},
  knowledgePackBinding = {},
  version = {},
} = {}) => {
  const pack = findPostValidationPack(knowledgePackBinding, TRUTH_QUALITY_DIMENSIONS_EXECUTOR_KEY)
  if (!pack?.versionId) return null
  try {
    const loaded = await loadOutcomeKnowledgePackVersionContent({ packId: pack.packId, versionId: pack.versionId })
    if (!loaded?.available || loaded.packKey !== TRUTH_QUALITY_DIMENSIONS_EXECUTOR_KEY) return null
    const result = executeTruthQualityDimensionsPack({ pack, packContent: loaded.content, candidate, asset, version })
    if (result.status === 'PASSED') return result
    if (result.status !== 'FAILED') return result
    return {
      ...result,
      diagnosticEvidence: buildTruthQualityDimensionsDiagnosticEvidence({ pack, result, asset, version }),
    }
  } catch (_error) {
    return null
  }
}

const executeRuntimeWarningRulesBoundary = async ({
  asset = {},
  candidate = {},
  knowledgePackBinding = {},
  version = {},
} = {}) => {
  const pack = findPostValidationPack(knowledgePackBinding, RUNTIME_WARNING_RULES_EXECUTOR_KEY)
  if (!pack?.versionId) return null
  try {
    const loaded = await loadOutcomeKnowledgePackVersionContent({ packId: pack.packId, versionId: pack.versionId })
    if (!loaded?.available || loaded.packKey !== RUNTIME_WARNING_RULES_EXECUTOR_KEY) return null
    const result = executeRuntimeWarningRulesPack({ pack, packContent: loaded.content, candidate, asset, version })
    return result.status === 'PASSED' ? result : null
  } catch (_error) {
    return null
  }
}

const executeRenderingLayerBoundary = async ({
  asset = {},
  customerContent = {},
  evidenceBoundaries = [],
  knowledgePackBinding = {},
  limitations = [],
  lineageSummary = {},
  outputFormat = OUTCOME_STUDIO_EXPORT_FORMATS.MARKDOWN,
  runtimeRevisionReference = '',
  truthSignature = {},
  truthSignatureReference = '',
  version = {},
} = {}) => {
  const pack = findPostValidationPack(knowledgePackBinding, RENDERING_LAYER_EXECUTOR_KEY)
  if (!pack?.versionId) return null
  try {
    const loaded = await loadOutcomeKnowledgePackVersionContent({ packId: pack.packId, versionId: pack.versionId })
    if (!loaded?.available || loaded.packKey !== RENDERING_LAYER_EXECUTOR_KEY) return null
    const result = executeRenderingLayerPack({
      pack,
      packContent: loaded.content,
      customerContent,
      evidenceBoundaries,
      limitations,
      lineageSummary,
      truthSignatureReference,
      truthSignature,
      runtimeRevisionReference,
      outputFormat,
      asset,
      version,
    })
    return result.status === 'PASSED' ? result.receipt : null
  } catch (_error) {
    return null
  }
}

const executeExportMetadataRulesBoundary = async ({
  asset = {},
  customerContent = {},
  expected = {},
  knowledgePackBinding = {},
  metadataSnapshot = {},
  version = {},
} = {}) => {
  const pack = findPostValidationPack(knowledgePackBinding, EXPORT_METADATA_RULES_EXECUTOR_KEY)
  if (!pack?.versionId) return null
  try {
    const loaded = await loadOutcomeKnowledgePackVersionContent({
      packId: pack.packId,
      versionId: pack.versionId,
    })
    if (!loaded?.available || loaded.packKey !== EXPORT_METADATA_RULES_EXECUTOR_KEY) return null
    const effectivePack = {
      ...pack,
      packId: loaded.packId,
    }
    const result = executeExportMetadataRulesPack({
      pack: effectivePack,
      packContent: loaded.content,
      metadataSnapshot: {
        ...metadataSnapshot,
        packId: loaded.packId,
      },
      customerContent,
      expected,
      asset,
      version,
    })
    return result.status === 'PASSED' ? result : null
  } catch (_error) {
    return null
  }
}

const buildExpectedFrameworkDependencyPacks = (knowledgePackBinding = {}) => Object.freeze(
  Object.fromEntries(TRUTH_CERTIFICATION_FRAMEWORK_REQUIRED_VALIDATORS.map((validatorKey) => [
    validatorKey,
    findPostValidationPack(knowledgePackBinding, validatorKey) || null,
  ])),
)

const executeTruthCertificationFrameworkBoundary = async ({
  asset = {},
  certificationLevelsExecution = null,
  dependencyReceipts = [],
  knowledgePackBinding = {},
  lineageEvidence = {},
  postValidation = {},
  runtimeWarningExecution = null,
  version = {},
} = {}) => {
  const pack = findPostValidationPack(
    knowledgePackBinding,
    TRUTH_CERTIFICATION_FRAMEWORK_EXECUTOR_KEY,
  )
  if (!pack?.versionId) return null
  try {
    const loaded = await loadOutcomeKnowledgePackVersionContent({
      packId: pack.packId,
      versionId: pack.versionId,
    })
    if (!loaded?.available || loaded.packKey !== TRUTH_CERTIFICATION_FRAMEWORK_EXECUTOR_KEY) {
      return executeTruthCertificationFramework({
        pack,
        packContent: '',
        asset,
        version,
      })
    }
    return executeTruthCertificationFramework({
      pack,
      packContent: loaded.content,
      expectedPacksByValidatorKey: buildExpectedFrameworkDependencyPacks(knowledgePackBinding),
      dependencyReceipts,
      certificationLevelsExecution,
      runtimeWarningExecution,
      lineageEvidence,
      postValidation,
      asset,
      version,
    })
  } catch (_error) {
    return executeTruthCertificationFramework({
      pack,
      packContent: '',
      asset,
      version,
    })
  }
}

const buildProjectionTruthEvidence = ({
  readiness = {},
  sourceOutput = null,
} = {}) => {
  const outputEligibility = readiness?.outputEligibility && typeof readiness.outputEligibility === 'object'
    ? readiness.outputEligibility
    : {}
  const graph = readiness?.graph && typeof readiness.graph === 'object'
    ? readiness.graph
    : {}
  const sourceSnapshot = sourceOutput?.sourceSnapshot && typeof sourceOutput.sourceSnapshot === 'object'
    ? sourceOutput.sourceSnapshot
    : {}

  return {
    sourceOutputAssetId: normalizeText(sourceOutput?.outputAssetId),
    publishSnapshotId: normalizeText(sourceSnapshot.publishSnapshotId || outputEligibility.publishSnapshotId),
    publishSnapshotHash: normalizeText(sourceSnapshot.publishSnapshotHash || outputEligibility.publishSnapshotHash),
    lockSnapshotId: normalizeText(sourceSnapshot.lockSnapshotId || outputEligibility.lockSnapshotId),
    lockSnapshotHash: normalizeText(sourceSnapshot.lockSnapshotHash || outputEligibility.lockSnapshotHash),
    replayAnchorId: normalizeText(sourceSnapshot.replayAnchorId || outputEligibility.replayAnchorId),
    replayAnchorHash: normalizeText(sourceSnapshot.replayAnchorHash || outputEligibility.replayAnchorHash),
    graphVersion: normalizeText(sourceSnapshot.graphVersion || graph.graphVersion),
    graphHash: normalizeText(sourceSnapshot.graphHash || graph.graphHash),
  }
}

const hasTruthEvidence = (evidence = {}) =>
  TRUTH_SIGNATURE_CURRENTNESS_FIELDS.some((key) => normalizeText(evidence?.[key]))

const resolveTruthSignatureCurrentness = ({
  currentEvidence = null,
  truthSignature = {},
} = {}) => {
  const persistedCurrentness = normalizeToken(truthSignature.currentness)
  const status = normalizeToken(truthSignature.status)
  const persistedEvidence = truthSignature.evidence && typeof truthSignature.evidence === 'object'
    ? truthSignature.evidence
    : {}

  if (status && status !== OUTCOME_STUDIO_BINDING_STATUSES.PROJECTED) {
    return persistedCurrentness || 'BLOCKED'
  }

  if (!currentEvidence || !hasTruthEvidence(currentEvidence) || !hasTruthEvidence(persistedEvidence)) {
    return persistedCurrentness
  }

  const currentProofMissing = TRUTH_SIGNATURE_REQUIRED_CURRENT_PROOF
    .some((key) => !normalizeText(currentEvidence[key]))
  if (currentProofMissing) return 'OBSOLETE'

  const drifted = TRUTH_SIGNATURE_CURRENTNESS_FIELDS.some((key) => {
    const persistedValue = normalizeText(persistedEvidence[key])
    const currentValue = normalizeText(currentEvidence[key])
    return persistedValue && currentValue && persistedValue !== currentValue
  })

  return drifted ? 'OUT_OF_DATE' : 'CURRENT'
}

const sanitizeKnowledgePackDependencyReference = (reference = {}) => ({
  relationshipType: normalizeToken(reference.relationshipType),
  targetPackType: normalizeToken(reference.targetPackType),
  targetPackKey: normalizeText(reference.targetPackKey).toLowerCase(),
  targetCapabilityKey: normalizeText(reference.targetCapabilityKey).toLowerCase(),
  targetKnowledgeAssetId: normalizeToken(reference.targetKnowledgeAssetId),
  targetKnowledgeLayer: normalizeToken(reference.targetKnowledgeLayer),
  requiredAt: normalizeToken(reference.requiredAt),
  cardinality: normalizeToken(reference.cardinality),
  ...(reference.versionConstraint && typeof reference.versionConstraint === 'object'
    ? { versionConstraint: cloneValue(reference.versionConstraint) }
    : {}),
})

const sanitizeKnowledgePackActivation = (pack = {}) => ({
  packId: normalizeText(pack.packId),
  packCategory: normalizePackCategory(pack.packCategory, pack.packType),
  purposeCategory: normalizeToken(pack.purposeCategory),
  knowledgeLayer: normalizeToken(pack.knowledgeLayer),
  capabilityKey: normalizeText(pack.capabilityKey).toLowerCase(),
  knowledgeAssetId: normalizeToken(pack.knowledgeAssetId),
  workspaceCompatibility: Array.isArray(pack.workspaceCompatibility)
    ? pack.workspaceCompatibility.map(normalizeToken).filter(Boolean)
    : [],
  dependencyReferences: Array.isArray(pack.dependencyReferences)
    ? pack.dependencyReferences.map(sanitizeKnowledgePackDependencyReference)
    : [],
  relationshipContractVersion: normalizeToken(pack.relationshipContractVersion),
  relationshipChecksum: normalizeText(pack.relationshipChecksum),
  packType: normalizeToken(pack.packType),
  packKey: normalizeText(pack.packKey),
  label: normalizeText(pack.label),
  executionMode: normalizeToken(pack.executionMode),
  boundary: sanitizeExecutionEvidenceBoundary(
    pack.boundary || resolveKnowledgePackBoundary(pack),
  ),
  visibility: normalizeToken(pack.visibility),
  status: normalizeToken(pack.status || 'ACTIVE'),
  activationId: normalizeText(pack.activationId),
  versionId: normalizeText(pack.versionId),
  semanticVersion: normalizeText(pack.semanticVersion),
  schemaVersion: normalizeText(pack.schemaVersion),
  scopeType: normalizeToken(pack.scopeType),
  scopeKey: normalizeToken(pack.scopeKey),
  contentHash: normalizeText(pack.contentHash),
  activatedAt: normalizeText(pack.activatedAt),
})

const resolutionReceiptPack = (pack = {}) => ({
  packId: normalizeText(pack.packId),
  knowledgeAssetId: normalizeToken(pack.knowledgeAssetId),
  packType: normalizeToken(pack.packType),
  packKey: normalizeText(pack.packKey).toLowerCase(),
  capabilityKey: normalizeText(pack.capabilityKey).toLowerCase(),
  activationId: normalizeText(pack.activationId),
  versionId: normalizeText(pack.versionId),
  semanticVersion: normalizeText(pack.semanticVersion),
  contentHash: normalizeText(pack.contentHash),
})

const sanitizeKnowledgePackResolutionReceipt = (receipt = null) => {
  if (!receipt || typeof receipt !== 'object') return null
  const sanitizeCount = (value) => Math.max(Number(value) || 0, 0)
  const sanitizePack = (pack) => (pack && typeof pack === 'object'
    ? resolutionReceiptPack(pack)
    : null)
  return {
    contractVersion: normalizeText(receipt.contractVersion),
    status: normalizeToken(receipt.status),
    source: normalizeToken(receipt.source),
    manifest: {
      id: normalizeText(receipt.manifest?.id),
      key: normalizeText(receipt.manifest?.key),
      version: normalizeText(receipt.manifest?.version),
    },
    policy: {
      key: normalizeText(receipt.policy?.key),
      version: normalizeText(receipt.policy?.version),
    },
    selectedContract: {
      outputType: sanitizePack(receipt.selectedContract?.outputType),
      outputSchema: sanitizePack(receipt.selectedContract?.outputSchema),
      style: sanitizePack(receipt.selectedContract?.style),
    },
    counts: {
      active: sanitizeCount(receipt.counts?.active),
      resolved: sanitizeCount(receipt.counts?.resolved),
      required: sanitizeCount(receipt.counts?.required),
      optional: sanitizeCount(receipt.counts?.optional),
      validation: sanitizeCount(receipt.counts?.validation),
      blocked: sanitizeCount(receipt.counts?.blocked),
    },
    blockers: {
      missingDependencies: sanitizeCount(receipt.blockers?.missingDependencies),
      relationshipFailures: sanitizeCount(receipt.blockers?.relationshipFailures),
      ambiguousCandidates: sanitizeCount(receipt.blockers?.ambiguousCandidates),
    },
    lineage: {
      activationIds: Array.isArray(receipt.lineage?.activationIds)
        ? receipt.lineage.activationIds.map(normalizeText).filter(Boolean)
        : [],
      versionIds: Array.isArray(receipt.lineage?.versionIds)
        ? receipt.lineage.versionIds.map(normalizeText).filter(Boolean)
        : [],
      contentHashes: Array.isArray(receipt.lineage?.contentHashes)
        ? receipt.lineage.contentHashes.map(normalizeText).filter(Boolean)
        : [],
    },
  }
}

const buildKnowledgePackResolutionReceipt = (packBinding = {}) => {
  const resolution = packBinding.resolution || {}
  const selectedByLayer = packBinding.selectedByLayer || resolution.selectedByLayer || {}
  const allPacks = [
    ...(Array.isArray(packBinding.activePacks) ? packBinding.activePacks : []),
    ...(Array.isArray(packBinding.requiredPacks) ? packBinding.requiredPacks : []),
    ...(Array.isArray(packBinding.providerContextPacks) ? packBinding.providerContextPacks : []),
    ...(Array.isArray(packBinding.validationPacks) ? packBinding.validationPacks : []),
  ]
  const firstPackForLayer = (layer) => (
    Array.isArray(selectedByLayer[layer]) && selectedByLayer[layer].length === 1
      ? selectedByLayer[layer][0]
      : allPacks.find((pack) => normalizeToken(pack?.knowledgeLayer) === layer) || null
  )
  const hasEvidence = Boolean(
    packBinding.manifestId
    || packBinding.policyKey
    || packBinding.resolution
    || packBinding.lineage
    || packBinding.selectedByLayer,
  )
  if (!hasEvidence) return null
  return sanitizeKnowledgePackResolutionReceipt({
    contractVersion: 'outcome-studio.knowledge-pack-resolution-receipt.v1',
    status: packBinding.status || resolution.status,
    source: packBinding.resolutionSource || 'KNOWLEDGE_PACK_REGISTRY',
    manifest: {
      id: packBinding.manifestId,
      key: packBinding.manifestKey,
      version: packBinding.manifestVersion,
    },
    policy: {
      key: packBinding.policyKey,
      version: packBinding.policyVersion || resolution.policyVersion,
    },
    selectedContract: {
      outputType: firstPackForLayer('OUTPUT_TYPE'),
      outputSchema: firstPackForLayer('OUTPUT_SCHEMA'),
      style: firstPackForLayer('STYLE'),
    },
    counts: {
      active: resolution.activeCount ?? packBinding.activeCount,
      resolved: resolution.resolvedCount ?? packBinding.resolvedCount,
      required: resolution.requiredCount ?? packBinding.requiredCount,
      optional: resolution.optionalCount,
      validation: resolution.validationCount,
      blocked: resolution.blockedCount,
    },
    blockers: {
      missingDependencies: packBinding.missingDependencies?.length,
      relationshipFailures: packBinding.relationshipFailures?.length,
      ambiguousCandidates: packBinding.ambiguousCandidates?.length,
    },
    lineage: packBinding.lineage || resolution.lineage,
  })
}

const buildRequiredKnowledgePack = (pack = {}, activePacks = []) => {
  const matchingActivePack = activePacks.find((candidate) => (
    normalizeText(candidate?.packKey) === normalizeText(pack?.packKey)
      && (!pack?.packType || normalizeToken(candidate?.packType) === normalizeToken(pack.packType))
  ))
  const source = {
    ...(matchingActivePack || {}),
    ...pack,
  }
  return {
    packId: normalizeText(source.packId),
    packCategory: normalizePackCategory(source.packCategory, source.packType),
    packType: normalizeToken(source.packType),
    packKey: normalizeText(source.packKey),
    label: normalizeText(source.label),
    status: normalizeToken(source.status),
    runtimeBindable: source.runtimeBindable === true,
    knowledgeLayer: normalizeToken(source.knowledgeLayer),
    executionMode: normalizeToken(source.executionMode),
    boundary: sanitizeExecutionEvidenceBoundary(
      source.boundary || resolveKnowledgePackBoundary(source),
    ),
    activationId: normalizeText(source.activationId),
    versionId: normalizeText(source.versionId),
    semanticVersion: normalizeText(source.semanticVersion),
    schemaVersion: normalizeText(source.schemaVersion),
    contentHash: normalizeText(source.contentHash),
    activatedAt: normalizeText(source.activatedAt),
  }
}

const buildSessionKnowledgePackBinding = (packBinding = {}, boundAt) => {
  const activePacks = Array.isArray(packBinding.activePacks)
    ? packBinding.activePacks.map(sanitizeKnowledgePackActivation)
    : []
  const requiredPacks = Array.isArray(packBinding.requiredPacks)
    ? packBinding.requiredPacks.map((pack) => buildRequiredKnowledgePack(pack, activePacks))
    : []
  const sanitizePackList = (packs) => Array.isArray(packs)
    ? packs.map(sanitizeKnowledgePackActivation)
    : []
  const sanitizeLineage = (lineage = {}) => ({
    resolvedAt: normalizeText(lineage.resolvedAt),
    activationIds: Array.isArray(lineage.activationIds)
      ? lineage.activationIds.map(normalizeText).filter(Boolean)
      : [],
    versionIds: Array.isArray(lineage.versionIds)
      ? lineage.versionIds.map(normalizeText).filter(Boolean)
      : [],
    contentHashes: Array.isArray(lineage.contentHashes)
      ? lineage.contentHashes.map(normalizeText).filter(Boolean)
      : [],
  })

  return {
    status: normalizeToken(packBinding.status),
    mode: normalizeText(packBinding.mode),
    summary: normalizeText(packBinding.summary),
    resolutionSource: normalizeToken(packBinding.resolutionSource),
    policyKey: normalizeText(packBinding.policyKey),
    policyVersion: normalizeText(packBinding.policyVersion),
    manifestId: normalizeText(packBinding.manifestId),
    manifestKey: normalizeText(packBinding.manifestKey),
    manifestVersion: normalizeText(packBinding.manifestVersion),
    boundAt,
    activeCount: Number(packBinding.resolution?.activeCount ?? activePacks.length),
    resolvedCount: Number(packBinding.resolution?.resolvedCount ?? activePacks.length),
    requiredCount: requiredPacks.length,
    activePacks,
    requiredPacks,
    optionalPacks: sanitizePackList(packBinding.optionalPacks),
    validationPacks: sanitizePackList(packBinding.validationPacks),
    providerContextPacks: sanitizePackList(packBinding.providerContextPacks),
    preValidationPacks: sanitizePackList(packBinding.preValidationPacks),
    postValidationPacks: sanitizePackList(packBinding.postValidationPacks),
    lineageCertificationPacks: sanitizePackList(packBinding.lineageCertificationPacks),
    systemOnlyPacks: sanitizePackList(packBinding.systemOnlyPacks),
    sourceDocumentPacks: sanitizePackList(packBinding.sourceDocumentPacks),
    resolutionReceipt: buildKnowledgePackResolutionReceipt(packBinding),
    lineage: sanitizeLineage(packBinding.lineage || packBinding.resolution?.lineage),
    resolution: {
      status: normalizeToken(packBinding.resolution?.status || packBinding.status),
      activeCount: Number(packBinding.resolution?.activeCount ?? activePacks.length),
      resolvedCount: Number(packBinding.resolution?.resolvedCount ?? activePacks.length),
      requiredCount: Number(packBinding.resolution?.requiredCount ?? requiredPacks.length),
      optionalCount: Number(packBinding.resolution?.optionalCount ?? 0),
      validationCount: Number(packBinding.resolution?.validationCount ?? 0),
      blockedCount: Number(packBinding.resolution?.blockedCount ?? 0),
      policyVersion: normalizeText(packBinding.resolution?.policyVersion),
      scopeCandidates: Array.isArray(packBinding.resolution?.scopeCandidates)
        ? packBinding.resolution.scopeCandidates.map((candidate) => ({
            scopeType: normalizeToken(candidate.scopeType),
            scopeKey: normalizeToken(candidate.scopeKey),
            precedence: Number(candidate.precedence ?? 0),
          }))
        : [],
    },
  }
}

const assertRequestKnowledgePackBindingReady = ({ binding, requestResolution } = {}) => {
  const status = normalizeToken(binding?.status)
  if (status === 'READY' || status === 'READY_WITH_GAPS') return

  throw createOutcomeStudioError({
    status: 409,
    code: 'CONFLICT',
    message: status === 'AMBIGUOUS'
      ? 'Outcome Studio found conflicting business guidance for this request.'
      : 'Outcome Studio could not obtain all required business guidance for this request.',
    reason: OUTCOME_STUDIO_ERROR_REASONS.OUTCOME_RESPONSE_GENERATION_BLOCKED,
    details: {
      responseGenerationAvailable: false,
      blockerReason: status === 'AMBIGUOUS'
        ? 'KNOWLEDGE_PACK_RESOLUTION_AMBIGUOUS'
        : 'KNOWLEDGE_PACK_RESOLUTION_BLOCKED',
      resolutionStatus: status || 'BLOCKED',
      requestedOutputTypeKey: normalizeText(requestResolution?.outputType?.key),
      requestedStyleKey: normalizeText(requestResolution?.style?.styleKey),
      missingDependencies: Array.isArray(binding?.missingDependencies)
        ? binding.missingDependencies.map((missing) => ({
            reason: normalizeToken(missing?.reason),
            requirement: normalizeToken(missing?.requirement),
            knowledgeLayer: normalizeToken(missing?.selector?.knowledgeLayer),
            packType: normalizeToken(missing?.selector?.packType),
            packKey: normalizeText(missing?.selector?.packKey),
            capabilityKey: normalizeText(missing?.selector?.capabilityKey),
          }))
        : [],
      ambiguousSelectors: Array.isArray(binding?.ambiguousCandidates)
        ? binding.ambiguousCandidates.map((entry) => ({
            knowledgeLayer: normalizeToken(entry?.selector?.knowledgeLayer),
            packType: normalizeToken(entry?.selector?.packType),
            packKey: normalizeText(entry?.selector?.packKey),
            capabilityKey: normalizeText(entry?.selector?.capabilityKey),
          }))
        : [],
      safetyGate: {
        code: OUTCOME_STUDIO_SAFETY_GATE_CODES.RESPONSE_GENERATION_ENGINE,
        status: OUTCOME_STUDIO_SAFETY_GATE_STATUSES.BLOCKED,
      },
    },
  })
}

const assertOutcomeStudioKnowledgeContextReady = ({
  availabilityKey = 'responseGenerationAvailable',
  result,
  reason = OUTCOME_STUDIO_ERROR_REASONS.OUTCOME_RESPONSE_GENERATION_BLOCKED,
} = {}) => {
  const context = result?.context || {}
  const status = normalizeToken(context.status)
  if (
    context.available === true
    && ['READY', 'READY_WITH_GAPS'].includes(status)
    && result?.reasoningBinding
  ) {
    return context
  }

  throw createOutcomeStudioError({
    status: 409,
    code: 'CONFLICT',
    message: status === 'AMBIGUOUS'
      ? 'Outcome Studio found conflicting business guidance for the selected deliverable.'
      : 'The selected deliverable is not currently available.',
    reason,
    details: {
      [availabilityKey]: false,
      blockerReason: normalizeToken(context.blockerReason || 'DELIVERABLE_UNAVAILABLE'),
      resolutionStatus: status || 'BLOCKED',
      requestedOutputTypeKey: normalizeCapabilityKey(context.requestedOutputTypeKey),
      ...(context.resolutionEvidence && typeof context.resolutionEvidence === 'object'
        ? { resolutionEvidence: cloneValue(context.resolutionEvidence) }
        : {}),
    },
  })
}

const buildSessionTruthSignature = (truthSignature = {}, boundAt, truthSignatureId = '') => ({
  ...cloneValue(truthSignature || {}),
  truthSignatureId: normalizeText(truthSignatureId),
  persistence: 'SESSION_BOUND',
  boundAt,
})

const sanitizePersistedSourceOutput = (sourceOutput = {}) => ({
  outputAssetId: normalizeText(sourceOutput.outputAssetId),
  outputTypeKey: normalizeToken(sourceOutput.outputTypeKey),
  outputTypeLabel: normalizeText(sourceOutput.outputTypeLabel),
  status: normalizeToken(sourceOutput.status || 'UNKNOWN'),
  sourceType: normalizeToken(sourceOutput.sourceType || 'OUTPUT_LAB'),
  stale: sourceOutput.stale === true,
  exportable: sourceOutput.exportable === true,
  generatedAt: normalizeText(sourceOutput.generatedAt),
  publishedAt: normalizeText(sourceOutput.publishedAt),
  supportedFormats: Array.isArray(sourceOutput.supportedFormats)
    ? sourceOutput.supportedFormats.map(normalizeToken).filter(Boolean)
    : [],
  sourceHandoff: sourceOutput.sourceHandoff && typeof sourceOutput.sourceHandoff === 'object'
    ? {
        handoffId: normalizeText(sourceOutput.sourceHandoff.handoffId),
        contractVersion: normalizeText(sourceOutput.sourceHandoff.contractVersion),
        policyVersion: normalizeText(sourceOutput.sourceHandoff.policyVersion),
        status: normalizeToken(sourceOutput.sourceHandoff.status),
        handoffHash: normalizeText(sourceOutput.sourceHandoff.handoffHash),
      }
    : null,
  sourceSnapshot: getSourceSnapshot(sourceOutput, {}),
})

const sanitizePersistedTruthSignature = (truthSignature = {}, {
  currentEvidence = null,
} = {}) => ({
  truthSignatureId: normalizeText(truthSignature.truthSignatureId),
  status: normalizeToken(truthSignature.status),
  mode: normalizeText(truthSignature.mode),
  persistence: normalizeText(truthSignature.persistence),
  currentness: resolveTruthSignatureCurrentness({ currentEvidence, truthSignature }),
  boundAt: normalizeText(truthSignature.boundAt),
  evidence: truthSignature.evidence && typeof truthSignature.evidence === 'object'
    ? cloneValue(truthSignature.evidence)
    : {},
  missingEvidence: Array.isArray(truthSignature.missingEvidence)
    ? truthSignature.missingEvidence.map((item) => ({
        key: normalizeText(item?.key),
        label: normalizeText(item?.label),
      })).filter((item) => item.key || item.label)
    : [],
})

const sanitizePersistedKnowledgePackBinding = (binding = {}) => {
  const activePacks = Array.isArray(binding.activePacks)
    ? binding.activePacks.slice(0, OUTCOME_CONTEXT_BINDING_LIST_LIMIT).map(sanitizeKnowledgePackActivation)
    : []
  const requiredPacks = Array.isArray(binding.requiredPacks)
    ? binding.requiredPacks
      .slice(0, OUTCOME_CONTEXT_BINDING_LIST_LIMIT)
      .map((pack) => buildRequiredKnowledgePack(pack, activePacks))
      .filter((pack) => pack.packType || pack.packKey)
    : []
  const sanitizePackList = (packs) => Array.isArray(packs)
    ? packs.slice(0, OUTCOME_CONTEXT_BINDING_LIST_LIMIT).map(sanitizeKnowledgePackActivation)
    : []
  return {
    status: normalizeToken(binding.status),
    mode: normalizeText(binding.mode),
    summary: normalizeText(binding.summary),
    resolutionSource: normalizeToken(binding.resolutionSource),
    policyKey: normalizeText(binding.policyKey),
    policyVersion: normalizeText(binding.policyVersion),
    manifestId: normalizeText(binding.manifestId),
    manifestKey: normalizeText(binding.manifestKey),
    manifestVersion: normalizeText(binding.manifestVersion),
    boundAt: normalizeText(binding.boundAt),
    activeCount: Number(binding.activeCount ?? activePacks.length),
    resolvedCount: Number(binding.resolvedCount ?? activePacks.length),
    requiredCount: Number(binding.requiredCount ?? requiredPacks.length),
    activePacks,
    requiredPacks,
    optionalPacks: sanitizePackList(binding.optionalPacks),
    validationPacks: sanitizePackList(binding.validationPacks),
    providerContextPacks: sanitizePackList(binding.providerContextPacks),
    preValidationPacks: sanitizePackList(binding.preValidationPacks),
    postValidationPacks: sanitizePackList(binding.postValidationPacks),
    lineageCertificationPacks: sanitizePackList(binding.lineageCertificationPacks),
    systemOnlyPacks: sanitizePackList(binding.systemOnlyPacks),
    sourceDocumentPacks: sanitizePackList(binding.sourceDocumentPacks),
    resolutionReceipt: sanitizeKnowledgePackResolutionReceipt(binding.resolutionReceipt)
      || buildKnowledgePackResolutionReceipt(binding),
    lineage: {
      resolvedAt: normalizeText(binding.lineage?.resolvedAt),
      activationIds: Array.isArray(binding.lineage?.activationIds)
        ? binding.lineage.activationIds.map(normalizeText).filter(Boolean)
        : [],
      versionIds: Array.isArray(binding.lineage?.versionIds)
        ? binding.lineage.versionIds.map(normalizeText).filter(Boolean)
        : [],
      contentHashes: Array.isArray(binding.lineage?.contentHashes)
        ? binding.lineage.contentHashes.map(normalizeText).filter(Boolean)
        : [],
    },
    resolution: {
      status: normalizeToken(binding.resolution?.status || binding.status),
      activeCount: Number(binding.resolution?.activeCount ?? activePacks.length),
      resolvedCount: Number(binding.resolution?.resolvedCount ?? activePacks.length),
      requiredCount: Number(binding.resolution?.requiredCount ?? requiredPacks.length),
      optionalCount: Number(binding.resolution?.optionalCount ?? 0),
      validationCount: Number(binding.resolution?.validationCount ?? 0),
      blockedCount: Number(binding.resolution?.blockedCount ?? 0),
      policyVersion: normalizeText(binding.resolution?.policyVersion),
      scopeCandidates: Array.isArray(binding.resolution?.scopeCandidates)
        ? binding.resolution.scopeCandidates.slice(0, OUTCOME_CONTEXT_BINDING_LIST_LIMIT).map((candidate) => ({
            scopeType: normalizeToken(candidate.scopeType),
            scopeKey: normalizeToken(candidate.scopeKey),
            precedence: Number(candidate.precedence ?? 0),
          }))
        : [],
    },
  }
}

const getOutcomeExecutionPacks = (knowledgePackBinding = {}) => [
  ...(Array.isArray(knowledgePackBinding.providerContextPacks)
    ? knowledgePackBinding.providerContextPacks
    : []),
  ...(Array.isArray(knowledgePackBinding.preValidationPacks)
    ? knowledgePackBinding.preValidationPacks
    : []),
  ...(Array.isArray(knowledgePackBinding.postValidationPacks)
    ? knowledgePackBinding.postValidationPacks
    : []),
  ...(Array.isArray(knowledgePackBinding.lineageCertificationPacks)
    ? knowledgePackBinding.lineageCertificationPacks
    : []),
  ...(Array.isArray(knowledgePackBinding.systemOnlyPacks)
    ? knowledgePackBinding.systemOnlyPacks
    : []),
]

const indexUniqueExecutionChecks = (checks = []) => {
  const indexed = new Map()
  let malformed = !Array.isArray(checks)
  for (const check of Array.isArray(checks) ? checks : []) {
    const key = normalizeToken(check?.key)
    if (!key || indexed.has(key)) {
      malformed = true
      continue
    }
    indexed.set(key, sanitizeExecutionEvidenceStatus(check?.status))
  }
  return { indexed, malformed }
}

export const buildGovernedQualityChainApprovalReadiness = ({
  draft = {},
  iteration = null,
  requestPlan = null,
} = {}) => {
  const safeDraft = toPlainObject(draft)
  const safeIteration = iteration ? toPlainObject(iteration) : null
  const chain = safeIteration?.lineageSummary?.governedQualityChain
    || safeDraft.lineageSummary?.governedQualityChain
  const requestPlanIdentityMatches = !requestPlan
    ? true
    : Boolean(
      normalizeText(chain?.requestId)
      && normalizeText(chain?.planId)
      && normalizeText(chain?.planFingerprint)
      && normalizeText(requestPlan.requestId)
      && normalizeText(requestPlan.planId)
      && normalizeText(requestPlan.planFingerprint)
      && normalizeText(chain.requestId) === normalizeText(requestPlan.requestId)
      && normalizeText(chain.planId) === normalizeText(requestPlan.planId)
      && normalizeText(chain.planFingerprint).toLowerCase()
        === normalizeText(requestPlan.planFingerprint).toLowerCase(),
    )
  const stages = Array.isArray(chain?.stages) ? chain.stages : []
  const valid = requestPlanIdentityMatches
    && chain?.contractVersion === 'outcome-studio.governed-quality-chain.v1'
    && chain?.status === 'PASSED'
    && Boolean(normalizeText(chain?.requestId))
    && Boolean(normalizeText(chain?.planId))
    && Boolean(normalizeText(chain?.planFingerprint))
    && normalizeText(chain?.draftId) === normalizeText(safeDraft.draftId)
    && normalizeText(chain?.draftIterationId) === normalizeText(safeDraft.currentIterationId)
    && (!safeIteration || normalizeText(chain?.draftIterationId) === normalizeText(safeIteration.draftIterationId))
    && stages.length === OUTCOME_GOVERNED_EXECUTION_SEQUENCE.length
    && stages.every((stage, index) => (
      stage?.stageKey === OUTCOME_GOVERNED_EXECUTION_SEQUENCE[index]
      && Number(stage?.stageOrder) === index + 1
      && stage?.status === OUTCOME_QUALITY_STAGE_STATUSES.SUCCEEDED
      && Boolean(normalizeText(stage?.stageExecutionId))
      && Boolean(normalizeText(stage?.attemptFingerprint))
      && Boolean(normalizeText(stage?.outputFingerprint))
      && (index === 0 || normalizeText(stage?.sourceStageExecutionId || stage?.predecessorStageExecutionId)
        === normalizeText(stages[index - 1]?.stageExecutionId))
      && (index === 0 || normalizeText(stage?.sourceAttemptFingerprint || stage?.predecessorAttemptFingerprint).toLowerCase()
        === normalizeText(stages[index - 1]?.attemptFingerprint).toLowerCase())
      && (![0, 1, 2, 5].includes(index)
        || (Boolean(normalizeText(stage?.grrExecutionId))
          && Boolean(normalizeText(stage?.grrRuntimeArtifactId))))
    ))
  return {
    contractVersion: OUTCOME_EXECUTION_APPROVAL_READINESS_CONTRACT_VERSION,
    status: valid ? 'PASSED' : 'BLOCKED',
    approvalAvailable: valid,
    blockerReason: valid
      ? ''
      : requestPlan && !requestPlanIdentityMatches
        ? 'OUTCOME_GOVERNED_QUALITY_CHAIN_NOT_CURRENT'
        : 'OUTCOME_GOVERNED_QUALITY_CHAIN_INCOMPLETE',
    message: valid
      ? 'All six governed quality stages passed for this exact draft version.'
      : 'Approval is blocked until all six governed quality stages pass for this exact draft version.',
    expectedPackCount: 0,
    passedPackCount: 0,
    requiredRuntimeCheckCount: OUTCOME_GOVERNED_EXECUTION_SEQUENCE.length,
    passedRuntimeCheckCount: valid ? OUTCOME_GOVERNED_EXECUTION_SEQUENCE.length : 0,
  }
}

const buildOutcomeExecutionApprovalReadiness = ({
  draft = {},
  iteration = null,
  knowledgePackBinding = null,
  requestPlan = null,
} = {}) => {
  const safeDraft = toPlainObject(draft)
  const safeIteration = iteration ? toPlainObject(iteration) : null
  if (normalizeText(safeIteration?.phase || safeDraft.phase) === OUTCOME_STUDIO_GOVERNED_PHASE) {
    return buildGovernedQualityChainApprovalReadiness({
      draft: safeDraft,
      iteration: safeIteration,
      requestPlan,
    })
  }
  const draftId = normalizeText(safeDraft.draftId)
  const currentIterationId = normalizeText(safeDraft.currentIterationId)
  const currentIterationNumber = Number(safeDraft.currentIterationNumber || 0)
  const draftEvidence = sanitizeOutcomeExecutionEvidence(
    safeDraft.lineageSummary?.componentExecutionEvidence,
  )
  const iterationEvidence = safeIteration
    ? sanitizeOutcomeExecutionEvidence(safeIteration.lineageSummary?.componentExecutionEvidence)
    : null
  const evidence = safeIteration ? iterationEvidence : draftEvidence
  const binding = sanitizePersistedKnowledgePackBinding(
    knowledgePackBinding || safeDraft.knowledgePackBinding || {},
  )
  const blockerReasons = []
  const block = (reason) => {
    if (!blockerReasons.includes(reason)) blockerReasons.push(reason)
  }

  const compositionReadiness = safeIteration?.lineageSummary?.outcomeStudioReadiness
    || safeDraft.lineageSummary?.outcomeStudioReadiness
  if (compositionReadiness !== undefined) {
    const readinessStatus = normalizeToken(compositionReadiness?.status)
    const draftOnly = compositionReadiness?.draftOnly
    const sources = compositionReadiness?.sources
    const sourcesAreObject = Boolean(
      sources
      && typeof sources === 'object'
      && !Array.isArray(sources),
    )
    if (!['READY', 'READY_WITH_GAPS'].includes(readinessStatus)
      || typeof draftOnly !== 'boolean'
      || !Number.isInteger(compositionReadiness?.gapCount)
      || compositionReadiness.gapCount < 0
      || typeof compositionReadiness?.notice !== 'string'
      || !sourcesAreObject) {
      block('OUTCOME_DRAFT_READINESS_MALFORMED')
    } else if (readinessStatus === 'READY_WITH_GAPS' || draftOnly === true) {
      block('OUTCOME_DRAFT_READINESS_NOT_APPROVAL_READY')
    }
  }

  if (!evidence) {
    block('EXECUTION_EVIDENCE_NOT_RECORDED')
  } else {
    if (evidence.contractVersion !== OUTCOME_EXECUTION_EVIDENCE_CONTRACT_VERSION) {
      block('EXECUTION_EVIDENCE_CONTRACT_UNSUPPORTED')
    }
    if (
      !draftId
      || !currentIterationId
      || currentIterationNumber < 1
      || evidence.draftId !== draftId
      || evidence.draftIterationId !== currentIterationId
      || evidence.draftIterationNumber !== currentIterationNumber
    ) {
      block('EXECUTION_EVIDENCE_DRAFT_POINTER_MISMATCH')
    }
  }

  if (safeIteration) {
    if (
      normalizeText(safeIteration.draftId) !== draftId
      || normalizeText(safeIteration.draftIterationId) !== currentIterationId
      || Number(safeIteration.iterationNumber || 0) !== currentIterationNumber
    ) {
      block('EXECUTION_EVIDENCE_CURRENT_ITERATION_MISMATCH')
    }
    if (draftEvidence && iterationEvidence && JSON.stringify(draftEvidence) !== JSON.stringify(iterationEvidence)) {
      block('EXECUTION_EVIDENCE_SNAPSHOT_CONFLICT')
    }
  }

  const expectedByVersionId = new Map()
  for (const pack of getOutcomeExecutionPacks(binding)) {
    const versionId = normalizeText(pack?.versionId)
    const contentHash = normalizeText(pack?.contentHash)
    if (!versionId || !contentHash) {
      block('EXECUTION_PACK_BINDING_MALFORMED')
      continue
    }
    const existing = expectedByVersionId.get(versionId)
    if (existing && existing.contentHash !== contentHash) {
      block('EXECUTION_PACK_BINDING_CONFLICT')
      continue
    }
    const boundary = resolveKnowledgePackBoundary(pack)
    if (!boundary) block('EXECUTION_PACK_BOUNDARY_NOT_DECLARED')
    expectedByVersionId.set(versionId, {
      versionId,
      contentHash,
      boundary,
      receiptType: resolveKnowledgePackReceiptType(pack),
    })
  }
  if (expectedByVersionId.size === 0) block('EXECUTION_PACK_BINDING_NOT_RECORDED')

  const receiptByVersionId = new Map()
  let receiptPacksMalformed = false
  for (const pack of Array.isArray(evidence?.packs) ? evidence.packs : []) {
    const versionId = normalizeText(pack?.versionId)
    const contentHash = normalizeText(pack?.contentHash)
    if (!versionId || !contentHash || receiptByVersionId.has(versionId)) {
      receiptPacksMalformed = true
      continue
    }
    receiptByVersionId.set(versionId, pack)
  }
  if (receiptPacksMalformed) block('EXECUTION_PACK_RECEIPTS_MALFORMED')

  let passedPackCount = 0
  for (const expectedPack of expectedByVersionId.values()) {
    const receipt = receiptByVersionId.get(expectedPack.versionId)
    if (!receipt) {
      block('EXECUTION_PACK_RECEIPT_MISSING')
      continue
    }
    if (normalizeText(receipt.contentHash) !== expectedPack.contentHash) {
      block('EXECUTION_PACK_IDENTITY_MISMATCH')
      continue
    }
    const receiptBoundary = sanitizeExecutionEvidenceBoundary(
      receipt.boundary || resolveKnowledgePackBoundary(receipt),
    )
    const receiptType = sanitizeExecutionEvidenceReceiptType(
      receipt.receiptType || resolveKnowledgePackReceiptType(receipt),
    )
    if (receiptBoundary !== expectedPack.boundary || receiptType !== expectedPack.receiptType) {
      block('EXECUTION_PACK_BOUNDARY_RECEIPT_MISMATCH')
      continue
    }
    if (expectedPack.boundary !== KNOWLEDGE_PACK_BOUNDARIES.GENERATION_CONTEXT) {
      const receiptValidation = validateOutcomeBoundaryReceipt({
        expectedPack,
        receipt,
      })
      if (!receiptValidation.valid) {
        block('EXECUTION_PACK_RECEIPT_CONTRACT_INVALID')
        continue
      }
    }
    const { indexed: checks, malformed } = indexUniqueExecutionChecks(receipt.checks)
    if (malformed) block('EXECUTION_PACK_CHECKS_MALFORMED')
    const requiredChecks = expectedPack.boundary === KNOWLEDGE_PACK_BOUNDARIES.GENERATION_CONTEXT
      ? REQUIRED_OUTCOME_PACK_EXECUTION_CHECKS
      : REQUIRED_OUTCOME_BOUNDARY_RECEIPT_CHECKS[expectedPack.boundary] || []
    const requiredChecksPassed = requiredChecks.every(
      (key) => checks.get(key) === 'PASSED',
    )
    if (sanitizeExecutionEvidenceStatus(receipt.status) !== 'PASSED') {
      block('EXECUTION_PACK_NOT_PASSED')
    }
    if (!requiredChecksPassed) block('EXECUTION_PACK_CHECK_NOT_PASSED')
    if (!malformed && requiredChecksPassed && sanitizeExecutionEvidenceStatus(receipt.status) === 'PASSED') {
      passedPackCount += 1
    }
  }

  const { indexed: runtimeChecks, malformed: runtimeChecksMalformed } = indexUniqueExecutionChecks(
    evidence?.runtimeChecks,
  )
  if (runtimeChecksMalformed) block('EXECUTION_RUNTIME_CHECKS_MALFORMED')
  const passedRuntimeCheckCount = REQUIRED_OUTCOME_RUNTIME_EXECUTION_CHECKS.filter(
    (key) => runtimeChecks.get(key) === 'PASSED',
  ).length
  if (passedRuntimeCheckCount !== REQUIRED_OUTCOME_RUNTIME_EXECUTION_CHECKS.length) {
    block('EXECUTION_RUNTIME_CHECK_NOT_PASSED')
  }

  const approvalAvailable = blockerReasons.length === 0
  return {
    contractVersion: OUTCOME_EXECUTION_APPROVAL_READINESS_CONTRACT_VERSION,
    status: approvalAvailable ? 'PASSED' : 'BLOCKED',
    approvalAvailable,
    blockerReason: blockerReasons[0] || '',
    message: approvalAvailable
      ? 'All required execution evidence passed for this exact draft version.'
      : 'Approval is blocked until all required execution evidence passes for this exact draft version.',
    expectedPackCount: expectedByVersionId.size,
    passedPackCount,
    requiredRuntimeCheckCount: REQUIRED_OUTCOME_RUNTIME_EXECUTION_CHECKS.length,
    passedRuntimeCheckCount,
  }
}

const buildOutcomeContextBindings = ({
  assetType = '',
  contextType = '',
  grrExecution = null,
  knowledgePackBinding = {},
  messageId = '',
  outcomeAssetId = '',
  outcomeAssetVersionId = '',
  runtimeScope = {},
  sessionId = '',
  sourceOutput = {},
  truthSignature = {},
} = {}) => {
  const safeSourceOutput = sanitizePersistedSourceOutput(sourceOutput || {})
  const safeTruthBinding = sanitizePersistedTruthSignature(truthSignature || {})
  const safeKnowledgeBinding = sanitizePersistedKnowledgePackBinding(knowledgePackBinding || {})
  const normalizedAssetType = normalizeToken(assetType)
  const evidence = safeTruthBinding.evidence && typeof safeTruthBinding.evidence === 'object'
    ? safeTruthBinding.evidence
    : {}
  const grrArtifact = grrExecution?.artifact && typeof grrExecution.artifact === 'object'
    ? grrExecution.artifact
    : null

  return {
    projectContext: {
      projectId: normalizeText(runtimeScope.projectId),
      outcomeId: normalizeText(runtimeScope.outcomeId),
    },
    workspaceContext: {
      workspaceType: DEFAULT_OUTCOME_WORKSPACE_TYPE,
      workspaceSessionId: normalizeText(sessionId),
      workspaceMessageId: normalizeText(messageId),
      workspaceAssetId: normalizeText(outcomeAssetId),
      workspaceAssetVersionId: normalizeText(outcomeAssetVersionId),
      contextType: normalizeToken(contextType),
      ...(normalizedAssetType ? { assetType: normalizedAssetType } : {}),
    },
    runtimeContext: {
      runtimeInstanceId: toIdString(runtimeScope.runtimeInstanceId),
      runtimeInstanceKey: normalizeText(runtimeScope.runtimeInstanceKey),
      runtimeType: normalizeToken(runtimeScope.runtimeType),
      frameworkKey: normalizeToken(runtimeScope.frameworkKey),
      packageKey: normalizeText(runtimeScope.packageKey),
      packageVersion: normalizeText(runtimeScope.packageVersion),
    },
    sourceOutputBinding: {
      outputAssetId: safeSourceOutput.outputAssetId,
      outputTypeKey: safeSourceOutput.outputTypeKey,
      outputTypeLabel: safeSourceOutput.outputTypeLabel,
      status: safeSourceOutput.status,
      sourceType: safeSourceOutput.sourceType,
      stale: safeSourceOutput.stale,
      exportable: safeSourceOutput.exportable,
      generatedAt: safeSourceOutput.generatedAt,
      publishedAt: safeSourceOutput.publishedAt,
      supportedFormats: safeSourceOutput.supportedFormats,
      sourceHandoff: safeSourceOutput.sourceHandoff,
      sourceSnapshot: safeSourceOutput.sourceSnapshot,
    },
    truthBinding: {
      truthSignatureId: safeTruthBinding.truthSignatureId,
      status: safeTruthBinding.status,
      mode: safeTruthBinding.mode,
      persistence: safeTruthBinding.persistence,
      currentness: safeTruthBinding.currentness,
      boundAt: safeTruthBinding.boundAt,
      evidence: safeTruthBinding.evidence,
      missingEvidence: safeTruthBinding.missingEvidence,
    },
    knowledgeBindings: {
      status: safeKnowledgeBinding.status,
      mode: safeKnowledgeBinding.mode,
      resolutionSource: safeKnowledgeBinding.resolutionSource,
      policyKey: safeKnowledgeBinding.policyKey,
      policyVersion: safeKnowledgeBinding.policyVersion,
      manifestId: safeKnowledgeBinding.manifestId,
      manifestKey: safeKnowledgeBinding.manifestKey,
      manifestVersion: safeKnowledgeBinding.manifestVersion,
      boundAt: safeKnowledgeBinding.boundAt,
      activeCount: safeKnowledgeBinding.activeCount,
      resolvedCount: safeKnowledgeBinding.resolvedCount,
      requiredCount: safeKnowledgeBinding.requiredCount,
      activePacks: safeKnowledgeBinding.activePacks,
      requiredPacks: safeKnowledgeBinding.requiredPacks,
      resolutionReceipt: safeKnowledgeBinding.resolutionReceipt,
      resolution: safeKnowledgeBinding.resolution,
    },
    // Intentionally duplicated as a compact evidence access path for audit/support review.
    // The canonical full evidence snapshot remains under truthBinding.evidence.
    evidenceBindings: {
      sourceOutputAssetId: normalizeText(evidence.sourceOutputAssetId),
      publishSnapshotId: normalizeText(evidence.publishSnapshotId),
      publishSnapshotHash: normalizeText(evidence.publishSnapshotHash),
      lockSnapshotId: normalizeText(evidence.lockSnapshotId),
      lockSnapshotHash: normalizeText(evidence.lockSnapshotHash),
      replayAnchorId: normalizeText(evidence.replayAnchorId),
      replayAnchorHash: normalizeText(evidence.replayAnchorHash),
      graphVersion: normalizeText(evidence.graphVersion),
      graphHash: normalizeText(evidence.graphHash),
    },
    governedReasoning: {
      executionId: normalizeText(grrExecution?.executionId),
      runtimeArtifactId: normalizeText(grrArtifact?.runtimeArtifactId),
      status: normalizeToken(grrExecution?.status),
      providerMode: normalizeToken(grrExecution?.providerMode),
      runtimeStateWriteStatus: normalizeToken(grrExecution?.runtimeStateWrites?.status),
      runtimeStateWriteReason: normalizeText(grrExecution?.runtimeStateWrites?.reason),
      runtimeArtifactIsCertifiedTruth: grrArtifact?.certification?.runtimeArtifactIsCertifiedTruth === true,
    },
    // Reserved for future ARL/RL interpretation and decision-pack bindings.
    interpretationBindings: [],
    decisionBindings: [],
  }
}

const buildRuntimeGraphScope = (runtimeScope = {}) => ({
  tenantId: runtimeScope.tenantId,
  customerId: runtimeScope.customerId,
  runtimeInstanceId: runtimeScope.runtimeInstanceId,
  workspaceType: DEFAULT_OUTCOME_WORKSPACE_TYPE,
})

const buildRuntimeGraphNode = ({
  label = '',
  nodeId = '',
  nodeType = '',
  recordId = '',
  recordModel = '',
} = {}) => ({
  nodeType,
  nodeId: normalizeText(nodeId),
  recordId: normalizeText(recordId),
  recordModel: normalizeText(recordModel),
  label: normalizeText(label),
})

const buildWorkspaceSessionNode = (session = {}) => buildRuntimeGraphNode({
  nodeType: RUNTIME_GRAPH_NODE_TYPES.WORKSPACE_SESSION,
  nodeId: session.sessionId,
  recordId: toIdString(session._id || session.id),
  recordModel: 'OutcomeSession',
  label: 'Outcome Studio Session',
})

const buildTruthSignatureNode = (truthSignature = {}) => buildRuntimeGraphNode({
  nodeType: RUNTIME_GRAPH_NODE_TYPES.TRUTH_SIGNATURE,
  nodeId: truthSignature.truthSignatureId,
  recordId: truthSignature.truthSignatureId,
  recordModel: 'TruthSignature',
  label: 'Certified Runtime Truth Signature',
})

const buildKnowledgePackNode = (pack = {}) => buildRuntimeGraphNode({
  nodeType: RUNTIME_GRAPH_NODE_TYPES.KNOWLEDGE_PACK,
  nodeId: pack.packKey,
  recordId: pack.packKey,
  recordModel: 'KnowledgePack',
  label: pack.label || pack.packType || 'Knowledge Pack',
})

const buildWorkspaceAssetNode = (asset = {}) => buildRuntimeGraphNode({
  nodeType: RUNTIME_GRAPH_NODE_TYPES.WORKSPACE_ASSET,
  nodeId: asset.outcomeAssetId,
  recordId: toIdString(asset._id || asset.id),
  recordModel: 'OutcomeAsset',
  label: asset.title || asset.outputTypeLabel || 'Outcome Asset',
})

const buildWorkspaceAssetVersionNode = (version = {}) => buildRuntimeGraphNode({
  nodeType: RUNTIME_GRAPH_NODE_TYPES.WORKSPACE_ASSET_VERSION,
  nodeId: version.outcomeAssetVersionId,
  recordId: toIdString(version._id || version.id),
  recordModel: 'OutcomeAssetVersion',
  label: version.title || version.outputTypeLabel || 'Outcome Asset Version',
})

const buildSessionRuntimeGraphRelationships = ({
  actorUserId,
  knowledgePackBinding = {},
  runtimeScope = {},
  session = {},
  truthSignature = {},
} = {}) => {
  const graphScope = buildRuntimeGraphScope(runtimeScope)
  const sessionNode = buildWorkspaceSessionNode(session)
  const safeTruthSignature = sanitizePersistedTruthSignature(truthSignature)
  const activePacks = Array.isArray(knowledgePackBinding.activePacks)
    ? knowledgePackBinding.activePacks
    : []

  return [
    {
      ...graphScope,
      createdBy: actorUserId,
      relationshipType: RUNTIME_GRAPH_RELATIONSHIP_TYPES.SESSION_BOUND_TO_TRUTH,
      sourceNode: sessionNode,
      targetNode: buildTruthSignatureNode(safeTruthSignature),
      evidence: {
        sessionId: session.sessionId,
        truthSignatureId: safeTruthSignature.truthSignatureId,
        truthSignatureStatus: safeTruthSignature.status,
        truthSignatureCurrentness: safeTruthSignature.currentness,
        evidence: safeTruthSignature.evidence,
      },
    },
    ...activePacks.map((pack) => ({
      ...graphScope,
      createdBy: actorUserId,
      relationshipType: RUNTIME_GRAPH_RELATIONSHIP_TYPES.SESSION_BOUND_TO_PACK,
      sourceNode: sessionNode,
      targetNode: buildKnowledgePackNode(pack),
      evidence: {
        sessionId: session.sessionId,
        packCategory: pack.packCategory,
        packType: pack.packType,
        packKey: pack.packKey,
        semanticVersion: pack.semanticVersion,
        contentHash: pack.contentHash,
        bindingStatus: knowledgePackBinding.status,
        boundAt: knowledgePackBinding.boundAt,
      },
    })),
  ]
}

const buildGeneratedAssetRuntimeGraphRelationships = ({
  actorUserId,
  asset = {},
  runtimeScope = {},
  session = {},
  version = {},
} = {}) => {
  const graphScope = buildRuntimeGraphScope(runtimeScope)
  const assetNode = buildWorkspaceAssetNode(asset)
  const safeTruthSignature = sanitizePersistedTruthSignature(asset.truthSignature || {})

  return [
    {
      ...graphScope,
      createdBy: actorUserId,
      relationshipType: RUNTIME_GRAPH_RELATIONSHIP_TYPES.ASSET_DERIVED_FROM_TRUTH,
      sourceNode: buildTruthSignatureNode(safeTruthSignature),
      targetNode: assetNode,
      evidence: {
        sessionId: asset.sessionId,
        outcomeAssetId: asset.outcomeAssetId,
        outcomeAssetVersionId: version.outcomeAssetVersionId,
        truthSignatureId: safeTruthSignature.truthSignatureId,
        truthSignatureStatus: safeTruthSignature.status,
        truthSignatureCurrentness: safeTruthSignature.currentness,
        evidence: safeTruthSignature.evidence,
      },
    },
    {
      ...graphScope,
      createdBy: actorUserId,
      relationshipType: RUNTIME_GRAPH_RELATIONSHIP_TYPES.ASSET_DERIVED_FROM_SESSION,
      sourceNode: buildWorkspaceSessionNode(session),
      targetNode: assetNode,
      evidence: {
        sessionId: asset.sessionId,
        outcomeAssetId: asset.outcomeAssetId,
        outcomeAssetVersionId: version.outcomeAssetVersionId,
        sourceOutputAssetId: asset.sourceOutputAssetId,
        outputTypeKey: asset.outputTypeKey,
        versionNumber: version.versionNumber,
      },
    },
  ]
}

const buildPublishedAssetRuntimeGraphRelationships = ({
  actorUserId,
  asset = {},
  runtimeScope = {},
  version = {},
} = {}) => ([
  {
    ...buildRuntimeGraphScope(runtimeScope),
    createdBy: actorUserId,
    relationshipType: RUNTIME_GRAPH_RELATIONSHIP_TYPES.ASSET_PUBLISHED_FROM_VERSION,
    sourceNode: buildWorkspaceAssetVersionNode(version),
    targetNode: buildWorkspaceAssetNode(asset),
    evidence: {
      outcomeAssetId: asset.outcomeAssetId,
      outcomeAssetVersionId: version.outcomeAssetVersionId,
      previousStatus: asset.previousStatus || asset.status,
      publishedAt: asset.publishedAt,
      truthSignatureId: version.truthSignature?.truthSignatureId || asset.truthSignature?.truthSignatureId,
      truthSignatureCurrentness: version.truthSignature?.currentness || asset.truthSignature?.currentness,
    },
  },
])

const sanitizePersistedRequestPlan = (contextBindings = {}) => {
  const requestPlan = contextBindings?.requestPlan
  if (!requestPlan || typeof requestPlan !== 'object') return null
  const projected = {
    requestId: normalizeText(requestPlan.requestId),
    planId: normalizeText(requestPlan.planId),
    planFingerprint: normalizeText(requestPlan.planFingerprint),
    clarificationReceiptId: normalizeText(requestPlan.clarificationReceiptId),
  }
  return Object.values(projected).some(Boolean) ? projected : null
}

const sanitizePersistedClarificationReceipt = (contextBindings = {}) => {
  const receipt = contextBindings?.clarificationReceipt
  if (!receipt || typeof receipt !== 'object') return null
  const projected = {
    contractVersion: normalizeText(receipt.contractVersion),
    receiptId: normalizeText(receipt.receiptId),
    stageKey: normalizeToken(receipt.stageKey),
    status: normalizeToken(receipt.status),
    requestId: normalizeText(receipt.requestId),
    requestHash: normalizeText(receipt.requestHash),
    intentFingerprint: normalizeText(receipt.intentFingerprint),
    handoffFingerprint: normalizeText(receipt.handoffFingerprint),
    confirmedBy: toIdString(receipt.confirmedBy),
    executedAt: normalizeDateValue(receipt.executedAt),
  }
  return projected.contractVersion && projected.receiptId && projected.requestId ? projected : null
}

const serializeOutcomeSession = (session, options = {}) => {
  const plain = toPlainObject(session)
  const sourceOutput = sanitizePersistedSourceOutput(plain.sourceOutputSnapshot || {})
  const truthSignature = sanitizePersistedTruthSignature(plain.truthSignature || {}, options)
  const knowledgePackBinding = sanitizePersistedKnowledgePackBinding(plain.knowledgePackBinding || {})
  const requestPlan = sanitizePersistedRequestPlan(plain.contextBindings || {})
  const clarificationReceipt = sanitizePersistedClarificationReceipt(plain.contextBindings || {})
  const successor = sanitizeOutcomeSuccessorLineage(plain.contextBindings?.successor)
  return {
    sessionId: normalizeText(plain.sessionId),
    contractVersion: normalizeText(plain.contractVersion || OUTCOME_STUDIO_CONTRACT_VERSION),
    phase: normalizeText(plain.phase || OUTCOME_STUDIO_PHASE),
    status: normalizeToken(plain.status || OUTCOME_STUDIO_SESSION_STATUSES.ACTIVE),
    runtimeInstanceId: toIdString(plain.runtimeInstanceId),
    runtimeInstanceKey: normalizeText(plain.runtimeInstanceKey),
    runtimeType: normalizeToken(plain.runtimeType),
    frameworkKey: normalizeToken(plain.frameworkKey),
    packageKey: normalizeText(plain.packageKey),
    packageVersion: normalizeText(plain.packageVersion),
    projectId: normalizeText(plain.projectId),
    outcomeId: normalizeText(plain.outcomeId),
    sourceOutputAssetId: normalizeText(plain.sourceOutputAssetId),
    truthSignatureId: normalizeText(plain.truthSignatureId || truthSignature.truthSignatureId),
    sourceOutputTypeKey: normalizeToken(plain.sourceOutputTypeKey),
    sourceOutputTypeLabel: normalizeText(plain.sourceOutputTypeLabel),
    requestedOutputTypeKey: normalizeCapabilityKey(plain.requestedOutputTypeKey),
    requestedOutputTypeLabel: normalizeText(plain.requestedOutputTypeLabel),
    sourceOutput,
    truthSignature,
    knowledgePackBinding,
    outputContractResolution: getPersistedOutputContractResolution(plain.contextBindings || {}),
    ...(requestPlan ? { requestId: requestPlan.requestId, requestPlan } : {}),
    ...(clarificationReceipt ? { clarificationReceipt } : {}),
    ...(successor ? { successor } : {}),
    prompt: normalizeText(plain.prompt),
    startedBy: toIdString(plain.startedBy),
    startedAt: normalizeDateValue(plain.startedAt),
    lastActivityAt: normalizeDateValue(plain.lastActivityAt),
    createdAt: normalizeDateValue(plain.createdAt),
    updatedAt: normalizeDateValue(plain.updatedAt),
  }
}

const buildCustomerInformationStatus = (value = {}) => ({
  status: normalizeToken(value.status || 'UNKNOWN'),
  currentness: normalizeToken(value.currentness || value.status || 'UNKNOWN'),
  updatedAt: normalizeDateValue(value.boundAt || value.updatedAt),
})

const buildCustomerBusinessGuidance = (value = {}) => {
  const status = normalizeToken(value.resolution?.status || value.status || 'UNKNOWN')
  return {
    status,
    ready: ['BOUND', 'PROJECTED', 'READY', 'READY_WITH_GAPS'].includes(status),
    optionalGaps: status === 'READY_WITH_GAPS',
  }
}

const buildCustomerContentReview = (value = {}) => {
  const snapshot = sanitizeOutcomePostValidationSnapshot(value)
  return {
    status: snapshot?.status || 'NOT_RUN',
    result: snapshot?.result || 'BLOCK',
    checkedAt: snapshot?.validatedAt || '',
  }
}

const serializeOutcomeSessionSummary = (session, options = {}) => {
  const serialized = serializeOutcomeSession(session, options)
  return {
    sessionId: serialized.sessionId,
    status: serialized.status,
    sourceOutputAssetId: serialized.sourceOutputAssetId,
    sourceOutputTypeKey: serialized.sourceOutputTypeKey,
    sourceOutputTypeLabel: serialized.sourceOutputTypeLabel,
    requestedOutputTypeKey: serialized.requestedOutputTypeKey,
    requestedOutputTypeLabel: serialized.requestedOutputTypeLabel,
    outputContract: serialized.outputContractResolution,
    ...(serialized.requestPlan ? { requestId: serialized.requestId, requestPlan: serialized.requestPlan } : {}),
    ...(serialized.clarificationReceipt ? { clarificationReceipt: serialized.clarificationReceipt } : {}),
    ...(serialized.successor ? { successor: serialized.successor } : {}),
    informationStatus: buildCustomerInformationStatus(serialized.truthSignature),
    businessGuidance: buildCustomerBusinessGuidance(serialized.knowledgePackBinding),
    governanceEvidence: buildCustomerGovernanceEvidence({
      knowledgePackBinding: serialized.knowledgePackBinding,
      recordId: serialized.sessionId,
      recordType: 'SESSION',
      runtimeContext: serialized,
      sourceOutput: serialized.sourceOutput,
      truthSignature: serialized.truthSignature,
    }),
    requestText: serialized.prompt,
    startedAt: serialized.startedAt,
    lastActivityAt: serialized.lastActivityAt,
    createdAt: serialized.createdAt,
    updatedAt: serialized.updatedAt,
  }
}

const serializeOutcomeMessage = (message, options = {}) => {
  const plain = toPlainObject(message)
  return {
    messageId: normalizeText(plain.messageId),
    sessionId: normalizeText(plain.sessionId),
    contractVersion: normalizeText(plain.contractVersion || OUTCOME_STUDIO_CONTRACT_VERSION),
    phase: normalizeText(plain.phase || OUTCOME_STUDIO_PHASE),
    role: normalizeToken(plain.role || OUTCOME_STUDIO_MESSAGE_ROLES.USER),
    status: normalizeToken(plain.status || OUTCOME_STUDIO_MESSAGE_STATUSES.SUBMITTED),
    responseStatus: normalizeToken(plain.responseStatus || OUTCOME_STUDIO_RESPONSE_STATUSES.PENDING_RESPONSE),
    runtimeInstanceId: toIdString(plain.runtimeInstanceId),
    runtimeInstanceKey: normalizeText(plain.runtimeInstanceKey),
    runtimeType: normalizeToken(plain.runtimeType),
    frameworkKey: normalizeToken(plain.frameworkKey),
    packageKey: normalizeText(plain.packageKey),
    packageVersion: normalizeText(plain.packageVersion),
    projectId: normalizeText(plain.projectId),
    outcomeId: normalizeText(plain.outcomeId),
    prompt: normalizeText(plain.prompt),
    requestedOutputTypeKey: normalizeCapabilityKey(plain.requestedOutputTypeKey),
    requestedOutputTypeLabel: normalizeText(plain.requestedOutputTypeLabel),
    sourceOutput: sanitizePersistedSourceOutput(plain.sourceOutputSnapshot || {}),
    truthSignature: sanitizePersistedTruthSignature(plain.truthSignature || {}, options),
    knowledgePackBinding: sanitizePersistedKnowledgePackBinding(plain.knowledgePackBinding || {}),
    outputContractResolution: getPersistedOutputContractResolution(plain.contextBindings || {}),
    submittedBy: toIdString(plain.submittedBy),
    submittedAt: normalizeDateValue(plain.submittedAt),
    createdAt: normalizeDateValue(plain.createdAt),
    updatedAt: normalizeDateValue(plain.updatedAt),
  }
}

const sanitizeDraftRefinementLineage = (lineage = {}) => {
  const refinement = lineage.draftRefinement && typeof lineage.draftRefinement === 'object'
    ? lineage.draftRefinement
    : null
  if (!refinement) return null

  return {
    operation: normalizeToken(refinement.operation),
    mode: normalizeToken(refinement.mode),
    intentType: normalizeToken(refinement.intentType),
    sourceIterationId: normalizeText(refinement.sourceIterationId),
    sourceIterationNumber: Number(refinement.sourceIterationNumber || 0),
    compare: {
      available: refinement.compare?.available === true,
      fromIterationId: normalizeText(refinement.compare?.fromIterationId),
      toIterationId: normalizeText(refinement.compare?.toIterationId),
    },
    revert: {
      available: refinement.revert?.available === true,
      targetIterationId: normalizeText(refinement.revert?.targetIterationId),
    },
    preservedPreviousContent: refinement.preservedPreviousContent === true,
  }
}

const sanitizeDraftApprovalLineage = (lineage = {}) => {
  const approval = lineage.draftApproval && typeof lineage.draftApproval === 'object'
    ? lineage.draftApproval
    : null
  if (!approval) return null

  return {
    operation: normalizeToken(approval.operation),
    draftId: normalizeText(approval.draftId),
    draftIterationId: normalizeText(approval.draftIterationId),
    draftIterationNumber: Number(approval.draftIterationNumber || 0),
    approvedAt: normalizeDateValue(approval.approvedAt),
    approvedBy: normalizeText(approval.approvedBy),
    outcomeAssetId: normalizeText(approval.outcomeAssetId),
    outcomeAssetVersionId: normalizeText(approval.outcomeAssetVersionId),
    versionNumber: Number(approval.versionNumber || 0),
  }
}

const sanitizeApprovedBaselineLineage = (lineage = {}) => {
  const baseline = lineage.approvedBaseline && typeof lineage.approvedBaseline === 'object'
    ? lineage.approvedBaseline
    : null
  if (!baseline) return null

  return {
    sourceDraftId: normalizeText(baseline.sourceDraftId),
    sourceDraftIterationId: normalizeText(baseline.sourceDraftIterationId),
    outcomeAssetId: normalizeText(baseline.outcomeAssetId),
    outcomeAssetVersionId: normalizeText(baseline.outcomeAssetVersionId),
    versionNumber: Number(baseline.versionNumber || 0),
    approvedAt: normalizeDateValue(baseline.approvedAt),
    approvedBy: normalizeText(baseline.approvedBy),
  }
}

const sanitizeGovernedQualityChainLineage = (lineage = {}) => {
  const chain = lineage.governedQualityChain
  if (!chain || typeof chain !== 'object' || !Array.isArray(chain.stages)) return null
  return {
    contractVersion: normalizeText(chain.contractVersion),
    status: normalizeToken(chain.status),
    requestId: normalizeText(chain.requestId),
    planId: normalizeText(chain.planId),
    planFingerprint: normalizeText(chain.planFingerprint),
    draftId: normalizeText(chain.draftId),
    draftIterationId: normalizeText(chain.draftIterationId),
    stages: chain.stages.map((stage) => ({
      stageKey: normalizeToken(stage?.stageKey),
      stageOrder: Number(stage?.stageOrder || 0),
      status: normalizeToken(stage?.status),
      stageExecutionId: normalizeText(stage?.stageExecutionId),
      attemptFingerprint: normalizeText(stage?.attemptFingerprint),
      outputFingerprint: normalizeText(stage?.outputFingerprint),
      predecessorStageExecutionId: normalizeText(stage?.predecessorStageExecutionId),
      sourceStageExecutionId: normalizeText(stage?.sourceStageExecutionId),
      sourceAttemptFingerprint: normalizeText(stage?.sourceAttemptFingerprint),
      predecessorAttemptFingerprint: normalizeText(stage?.predecessorAttemptFingerprint),
      grrExecutionId: normalizeText(stage?.grrExecutionId),
      grrRuntimeArtifactId: normalizeText(stage?.grrRuntimeArtifactId),
    })),
  }
}

const buildOutcomeAssetLineageSummary = (lineage = {}) => {
  const summary = {
    ...(lineage.successor ? { successor: sanitizeOutcomeSuccessorLineage(lineage.successor) } : {}),
    sourceOutputAssetId: normalizeText(lineage.sourceOutputAssetId),
    sourceOutputTypeKey: normalizeToken(lineage.sourceOutputTypeKey),
    sourceOutputTypeLabel: normalizeText(lineage.sourceOutputTypeLabel),
    truthSignatureStatus: normalizeToken(lineage.truthSignatureStatus),
    truthSignatureCurrentness: normalizeToken(lineage.truthSignatureCurrentness),
    runtimeRevisionId: normalizeText(lineage.runtimeRevisionId),
    runtimeRevisionNumber: Number(lineage.runtimeRevisionNumber || 0),
    parentVersionId: normalizeText(lineage.parentVersionId),
    generatedAt: normalizeDateValue(lineage.generatedAt),
    grrExecutionId: normalizeText(lineage.grrExecutionId),
    grrRuntimeArtifactId: normalizeText(lineage.grrRuntimeArtifactId),
    grrProviderMode: normalizeToken(lineage.grrProviderMode),
    grrRuntimeStateWrites: {
      status: normalizeToken(lineage.grrRuntimeStateWrites?.status),
      reason: normalizeText(lineage.grrRuntimeStateWrites?.reason),
    },
    grrKnowledgeBinding: {
      manifestId: normalizeText(lineage.grrKnowledgeBinding?.manifestId),
      manifestKey: normalizeText(lineage.grrKnowledgeBinding?.manifestKey),
      manifestVersion: normalizeText(lineage.grrKnowledgeBinding?.manifestVersion),
      status: normalizeToken(lineage.grrKnowledgeBinding?.status),
      contentVisible: lineage.grrKnowledgeBinding?.contentVisible === true,
      packContentLoaded: lineage.grrKnowledgeBinding?.packContentLoaded === true,
    },
    grrCertification: {
      certifiedTruthOnly: lineage.grrCertification?.certifiedTruthOnly === true,
      runtimeArtifactIsCertifiedTruth: lineage.grrCertification?.runtimeArtifactIsCertifiedTruth === true,
      requiresSeparateCertificationBeforeTruthReuse:
        lineage.grrCertification?.requiresSeparateCertificationBeforeTruthReuse === true,
    },
    componentExecutionEvidence: sanitizeOutcomeExecutionEvidence(lineage.componentExecutionEvidence),
    knowledgeResolution: {
      status: normalizeToken(lineage.knowledgeResolution?.status),
      policyVersion: normalizeText(lineage.knowledgeResolution?.policyVersion),
      resolvedAt: normalizeDateValue(lineage.knowledgeResolution?.resolvedAt),
      activationIds: Array.isArray(lineage.knowledgeResolution?.activationIds)
        ? lineage.knowledgeResolution.activationIds.map(normalizeText).filter(Boolean)
        : [],
      versionIds: Array.isArray(lineage.knowledgeResolution?.versionIds)
        ? lineage.knowledgeResolution.versionIds.map(normalizeText).filter(Boolean)
        : [],
      contentHashes: Array.isArray(lineage.knowledgeResolution?.contentHashes)
        ? lineage.knowledgeResolution.contentHashes.map(normalizeText).filter(Boolean)
        : [],
    },
  }
  const draftRefinement = sanitizeDraftRefinementLineage(lineage)
  if (draftRefinement) summary.draftRefinement = draftRefinement
  const draftApproval = sanitizeDraftApprovalLineage(lineage)
  if (draftApproval) summary.draftApproval = draftApproval
  const approvedBaseline = sanitizeApprovedBaselineLineage(lineage)
  if (approvedBaseline) summary.approvedBaseline = approvedBaseline
  const governedQualityChain = sanitizeGovernedQualityChainLineage(lineage)
  if (governedQualityChain) summary.governedQualityChain = governedQualityChain
  return summary
}

const serializeOutcomeAssetVersion = (version, options = {}) => {
  const plain = toPlainObject(version)
  const customerContent = plain.customerContent && typeof plain.customerContent === 'object'
    ? plain.customerContent
    : {}
  const truthSignature = sanitizePersistedTruthSignature(plain.truthSignature || {}, options)
  const postValidation = sanitizeOutcomePostValidationSnapshot(plain.postValidation)
  const lineageSummary = {
    ...buildOutcomeAssetLineageSummary(plain.lineageSummary || {}),
    truthSignatureCurrentness: truthSignature.currentness,
  }
  return {
    outcomeAssetVersionId: normalizeText(plain.outcomeAssetVersionId),
    outcomeAssetId: normalizeText(plain.outcomeAssetId),
    parentVersionId: normalizeText(plain.parentVersionId),
    sessionId: normalizeText(plain.sessionId),
    contractVersion: normalizeText(plain.contractVersion || OUTCOME_STUDIO_CONTRACT_VERSION),
    phase: normalizeText(plain.phase || OUTCOME_STUDIO_PHASE),
    versionNumber: Number(plain.versionNumber || 0),
    status: normalizeToken(plain.status || 'UNKNOWN'),
    runtimeInstanceId: toIdString(plain.runtimeInstanceId),
    runtimeInstanceKey: normalizeText(plain.runtimeInstanceKey),
    runtimeType: normalizeToken(plain.runtimeType),
    frameworkKey: normalizeToken(plain.frameworkKey),
    packageKey: normalizeText(plain.packageKey),
    packageVersion: normalizeText(plain.packageVersion),
    projectId: normalizeText(plain.projectId),
    outcomeId: normalizeText(plain.outcomeId),
    outputTypeKey: normalizeToken(plain.outputTypeKey),
    outputTypeCapabilityKey: normalizeCapabilityKey(plain.outputTypeCapabilityKey),
    outputTypeLabel: normalizeText(plain.outputTypeLabel),
    title: projectApprovedOutcomeTitle({
      outputTypeLabel: plain.outputTypeLabel,
      title: plain.title,
    }),
    sourceOutputAssetId: normalizeText(plain.sourceOutputAssetId),
    sourceOutput: sanitizePersistedSourceOutput(plain.sourceOutputSnapshot || {}),
    truthSignature,
    knowledgePackBinding: sanitizePersistedKnowledgePackBinding(plain.knowledgePackBinding || {}),
    postValidation,
    lineageSummary,
    contentAvailable: Object.keys(customerContent).length > 0,
    warnings: Array.isArray(plain.warnings) ? plain.warnings.map(normalizeText).filter(Boolean) : [],
    limitations: Array.isArray(plain.limitations) ? plain.limitations.map(normalizeText).filter(Boolean) : [],
    generatedBy: toIdString(plain.generatedBy),
    generatedAt: normalizeDateValue(plain.generatedAt),
    createdAt: normalizeDateValue(plain.createdAt),
    updatedAt: normalizeDateValue(plain.updatedAt),
  }
}

const serializeOutcomeDraft = (draft, options = {}) => {
  const plain = toPlainObject(draft)
  const truthSignature = sanitizePersistedTruthSignature(plain.truthSignature || {}, options)
  const validationSummary = sanitizeOutcomePostValidationSnapshot(plain.validationSummary)
  const lineageSummary = {
    ...buildOutcomeAssetLineageSummary(plain.lineageSummary || {}),
    truthSignatureCurrentness: truthSignature.currentness,
  }
  return {
    draftId: normalizeText(plain.draftId),
    sessionId: normalizeText(plain.sessionId),
    contractVersion: normalizeText(plain.contractVersion || OUTCOME_STUDIO_CONTRACT_VERSION),
    phase: normalizeText(plain.phase || OUTCOME_STUDIO_PHASE),
    status: normalizeToken(plain.status || 'UNKNOWN'),
    runtimeInstanceId: toIdString(plain.runtimeInstanceId),
    runtimeInstanceKey: normalizeText(plain.runtimeInstanceKey),
    runtimeType: normalizeToken(plain.runtimeType),
    frameworkKey: normalizeToken(plain.frameworkKey),
    packageKey: normalizeText(plain.packageKey),
    packageVersion: normalizeText(plain.packageVersion),
    projectId: normalizeText(plain.projectId),
    outcomeId: normalizeText(plain.outcomeId),
    workspaceType: normalizeToken(plain.workspaceType || DEFAULT_OUTCOME_WORKSPACE_TYPE),
    assetType: normalizeToken(plain.assetType || DEFAULT_OUTCOME_ASSET_TYPE),
    outputTypeKey: normalizeToken(plain.outputTypeKey),
    outputTypeCapabilityKey: normalizeCapabilityKey(plain.outputTypeCapabilityKey),
    outputTypeLabel: normalizeText(plain.outputTypeLabel),
    title: normalizeText(plain.title),
    sourceOutputAssetId: normalizeText(plain.sourceOutputAssetId),
    truthSignature,
    knowledgePackBinding: sanitizePersistedKnowledgePackBinding(plain.knowledgePackBinding || {}),
    currentIterationId: normalizeText(plain.currentIterationId),
    currentIterationNumber: Number(plain.currentIterationNumber || 0),
    approvedIterationId: normalizeText(plain.approvedIterationId),
    approvedAssetVersionId: normalizeText(plain.approvedAssetVersionId),
    validationSummary,
    lineageSummary,
    warnings: Array.isArray(plain.warnings) ? plain.warnings.map(normalizeText).filter(Boolean) : [],
    limitations: Array.isArray(plain.limitations) ? plain.limitations.map(normalizeText).filter(Boolean) : [],
    createdBy: toIdString(plain.createdBy),
    approvedBy: toIdString(plain.approvedBy),
    approvedAt: normalizeDateValue(plain.approvedAt),
    discardedBy: toIdString(plain.discardedBy),
    discardedAt: normalizeDateValue(plain.discardedAt),
    createdAt: normalizeDateValue(plain.createdAt),
    updatedAt: normalizeDateValue(plain.updatedAt),
  }
}

const serializeOutcomeDraftIteration = (iteration) => {
  const plain = toPlainObject(iteration)
  const customerContent = plain.customerContent && typeof plain.customerContent === 'object'
    ? plain.customerContent
    : {}
  const validationSummary = sanitizeOutcomePostValidationSnapshot(plain.validationSummary)
  return {
    draftIterationId: normalizeText(plain.draftIterationId),
    draftId: normalizeText(plain.draftId),
    previousIterationId: normalizeText(plain.previousIterationId),
    iterationNumber: Number(plain.iterationNumber || 0),
    sessionId: normalizeText(plain.sessionId),
    contractVersion: normalizeText(plain.contractVersion || OUTCOME_STUDIO_CONTRACT_VERSION),
    phase: normalizeText(plain.phase || OUTCOME_STUDIO_PHASE),
    iterationType: normalizeToken(plain.iterationType || 'UNKNOWN'),
    status: normalizeToken(plain.status || 'UNKNOWN'),
    runtimeInstanceId: toIdString(plain.runtimeInstanceId),
    runtimeInstanceKey: normalizeText(plain.runtimeInstanceKey),
    runtimeType: normalizeToken(plain.runtimeType),
    frameworkKey: normalizeToken(plain.frameworkKey),
    packageKey: normalizeText(plain.packageKey),
    packageVersion: normalizeText(plain.packageVersion),
    projectId: normalizeText(plain.projectId),
    outcomeId: normalizeText(plain.outcomeId),
    workspaceType: normalizeToken(plain.workspaceType || DEFAULT_OUTCOME_WORKSPACE_TYPE),
    assetType: normalizeToken(plain.assetType || DEFAULT_OUTCOME_ASSET_TYPE),
    outputTypeKey: normalizeToken(plain.outputTypeKey),
    outputTypeCapabilityKey: normalizeCapabilityKey(plain.outputTypeCapabilityKey),
    outputTypeLabel: normalizeText(plain.outputTypeLabel),
    title: normalizeText(plain.title),
    sourceMessageId: normalizeText(plain.sourceMessageId),
    responseMessageId: normalizeText(plain.responseMessageId),
    truthSignatureId: normalizeText(plain.truthSignatureId),
    grrExecutionId: normalizeText(plain.grrExecutionId),
    grrRuntimeArtifactId: normalizeText(plain.grrRuntimeArtifactId),
    customerContent,
    contentAvailable: Object.keys(customerContent).length > 0,
    validationSummary,
    warnings: Array.isArray(plain.warnings) ? plain.warnings.map(normalizeText).filter(Boolean) : [],
    limitations: Array.isArray(plain.limitations) ? plain.limitations.map(normalizeText).filter(Boolean) : [],
    generatedBy: toIdString(plain.generatedBy),
    generatedAt: normalizeDateValue(plain.generatedAt),
    createdAt: normalizeDateValue(plain.createdAt),
    updatedAt: normalizeDateValue(plain.updatedAt),
  }
}

const serializeOutcomeAsset = (asset, options = {}) => {
  const plain = toPlainObject(asset)
  const truthSignature = sanitizePersistedTruthSignature(plain.truthSignature || {}, options)
  const postValidation = sanitizeOutcomePostValidationSnapshot(plain.postValidation)
  const lineageSummary = {
    ...buildOutcomeAssetLineageSummary(plain.lineageSummary || {}),
    truthSignatureCurrentness: truthSignature.currentness,
  }
  return {
    outcomeAssetId: normalizeText(plain.outcomeAssetId),
    sessionId: normalizeText(plain.sessionId),
    contractVersion: normalizeText(plain.contractVersion || OUTCOME_STUDIO_CONTRACT_VERSION),
    phase: normalizeText(plain.phase || OUTCOME_STUDIO_PHASE),
    status: normalizeToken(plain.status || 'UNKNOWN'),
    runtimeInstanceId: toIdString(plain.runtimeInstanceId),
    runtimeInstanceKey: normalizeText(plain.runtimeInstanceKey),
    runtimeType: normalizeToken(plain.runtimeType),
    frameworkKey: normalizeToken(plain.frameworkKey),
    packageKey: normalizeText(plain.packageKey),
    packageVersion: normalizeText(plain.packageVersion),
    projectId: normalizeText(plain.projectId),
    outcomeId: normalizeText(plain.outcomeId),
    outputTypeKey: normalizeToken(plain.outputTypeKey),
    outputTypeCapabilityKey: normalizeCapabilityKey(plain.outputTypeCapabilityKey),
    outputTypeLabel: normalizeText(plain.outputTypeLabel),
    title: projectApprovedOutcomeTitle({
      outputTypeLabel: plain.outputTypeLabel,
      title: plain.title,
    }),
    sourceOutputAssetId: normalizeText(plain.sourceOutputAssetId),
    currentVersionId: normalizeText(plain.currentVersionId),
    currentVersionNumber: Number(plain.currentVersionNumber || 0),
    sourceOutput: sanitizePersistedSourceOutput(plain.sourceOutputSnapshot || {}),
    truthSignature,
    knowledgePackBinding: sanitizePersistedKnowledgePackBinding(plain.knowledgePackBinding || {}),
    postValidation,
    lineageSummary,
    warnings: Array.isArray(plain.warnings) ? plain.warnings.map(normalizeText).filter(Boolean) : [],
    limitations: Array.isArray(plain.limitations) ? plain.limitations.map(normalizeText).filter(Boolean) : [],
    generatedBy: toIdString(plain.generatedBy),
    generatedAt: normalizeDateValue(plain.generatedAt),
    publishedBy: toIdString(plain.publishedBy),
    publishedAt: normalizeDateValue(plain.publishedAt),
    createdAt: normalizeDateValue(plain.createdAt),
    updatedAt: normalizeDateValue(plain.updatedAt),
  }
}

const serializeOutcomeAssetSummary = (asset, options = {}) => {
  const serialized = serializeOutcomeAsset(asset, options)
  const contentReview = buildCustomerContentReview(serialized.postValidation)
  const customerReady = !isNonCustomerReadyGeneration(toPlainObject(asset))
  return {
    outcomeAssetId: serialized.outcomeAssetId,
    sessionId: serialized.sessionId,
    status: serialized.status,
    outputTypeKey: serialized.outputTypeKey,
    outputTypeCapabilityKey: serialized.outputTypeCapabilityKey,
    outputTypeLabel: serialized.outputTypeLabel,
    title: serialized.title,
    sourceOutputAssetId: serialized.sourceOutputAssetId,
    currentVersionId: serialized.currentVersionId,
    currentVersionNumber: serialized.currentVersionNumber,
    informationStatus: buildCustomerInformationStatus(serialized.truthSignature),
    businessGuidance: buildCustomerBusinessGuidance(serialized.knowledgePackBinding),
    governanceEvidence: buildCustomerGovernanceEvidence({
      knowledgePackBinding: serialized.knowledgePackBinding,
      lineageSummary: serialized.lineageSummary,
      recordId: serialized.outcomeAssetId,
      recordType: 'ASSET',
      runtimeContext: { ...serialized, versionNumber: serialized.currentVersionNumber },
      sourceOutput: serialized.sourceOutput,
      truthSignature: serialized.truthSignature,
      validationSummary: serialized.postValidation,
    }),
    contentReview,
    previewAvailable: customerReady && contentReview.result === 'ALLOW',
    distributionAvailable: customerReady && contentReview.result === 'ALLOW',
    warnings: serialized.warnings,
    limitations: serialized.limitations,
    generatedAt: serialized.generatedAt,
    publishedAt: serialized.publishedAt,
    createdAt: serialized.createdAt,
    updatedAt: serialized.updatedAt,
  }
}

const UNSAFE_HISTORICAL_ASSISTANT_MESSAGE =
  'This earlier response is unavailable because it does not meet the current customer content standard.'

const projectCustomerOutcomeMessageContent = (message) => {
  const content = normalizeText(message.prompt)
  if (message.role !== OUTCOME_STUDIO_MESSAGE_ROLES.ASSISTANT) return content

  const languageReview = validateOutcomeCustomerLanguage(content, { path: 'message.content' })
  return languageReview.safe ? content : UNSAFE_HISTORICAL_ASSISTANT_MESSAGE
}

const serializeCustomerOutcomeMessage = (message, options = {}) => {
  const serialized = serializeOutcomeMessage(message, options)
  return {
    messageId: serialized.messageId,
    sessionId: serialized.sessionId,
    role: serialized.role,
    status: serialized.status,
    responseStatus: serialized.responseStatus,
    requestedOutputTypeKey: serialized.requestedOutputTypeKey,
    requestedOutputTypeLabel: serialized.requestedOutputTypeLabel,
    outputContract: serialized.outputContractResolution,
    governanceEvidence: buildCustomerGovernanceEvidence({
      knowledgePackBinding: serialized.knowledgePackBinding,
      recordId: serialized.messageId,
      recordType: 'MESSAGE',
      runtimeContext: serialized,
      sourceOutput: serialized.sourceOutput,
      truthSignature: serialized.truthSignature,
    }),
    content: projectCustomerOutcomeMessageContent(serialized),
    submittedAt: serialized.submittedAt,
    createdAt: serialized.createdAt,
    updatedAt: serialized.updatedAt,
  }
}

const serializeCustomerOutcomeDraft = (draft, options = {}) => {
  const serialized = serializeOutcomeDraft(draft, options)
  const contentReview = buildCustomerContentReview(serialized.validationSummary)
  const customerReady = !isNonCustomerReadyGeneration(toPlainObject(draft))
  const approvalReadiness = buildOutcomeExecutionApprovalReadiness({
    draft,
    iteration: options.currentIteration || null,
    knowledgePackBinding: serialized.knowledgePackBinding,
  })
  return {
    draftId: serialized.draftId,
    ...(serialized.lineageSummary?.successor ? { successor: serialized.lineageSummary.successor } : {}),
    sessionId: serialized.sessionId,
    status: serialized.status,
    outputTypeKey: serialized.outputTypeKey,
    outputTypeCapabilityKey: serialized.outputTypeCapabilityKey,
    outputTypeLabel: serialized.outputTypeLabel,
    title: serialized.title,
    currentIterationId: serialized.currentIterationId,
    currentIterationNumber: serialized.currentIterationNumber,
    approvedIterationId: serialized.approvedIterationId,
    approvedAssetVersionId: serialized.approvedAssetVersionId,
    informationStatus: buildCustomerInformationStatus(serialized.truthSignature),
    businessGuidance: buildCustomerBusinessGuidance(serialized.knowledgePackBinding),
    governanceEvidence: buildCustomerGovernanceEvidence({
      knowledgePackBinding: serialized.knowledgePackBinding,
      lineageSummary: serialized.lineageSummary,
      recordId: serialized.draftId,
      recordType: 'DRAFT',
      runtimeContext: { ...serialized, versionNumber: serialized.currentIterationNumber },
      sourceOutput: {
        outputAssetId: serialized.sourceOutputAssetId,
        outputTypeKey: serialized.outputTypeKey,
        outputTypeLabel: serialized.outputTypeLabel,
      },
      truthSignature: serialized.truthSignature,
      validationSummary: serialized.validationSummary,
    }),
    contentReview,
    approvalReadiness,
    approvalAvailable: serialized.status === OUTCOME_STUDIO_DRAFT_STATUSES.ACTIVE
      && customerReady
      && contentReview.result === 'ALLOW'
      && approvalReadiness.approvalAvailable,
    warnings: serialized.warnings,
    limitations: serialized.limitations,
    approvedAt: serialized.approvedAt,
    discardedAt: serialized.discardedAt,
    createdAt: serialized.createdAt,
    updatedAt: serialized.updatedAt,
  }
}

const serializeCustomerOutcomeDraftIteration = (iteration, options = {}) => {
  const serialized = serializeOutcomeDraftIteration(iteration)
  const contentReview = buildCustomerContentReview(serialized.validationSummary)
  const customerReady = !isNonCustomerReadyGeneration(toPlainObject(iteration))
  const approvalReadiness = buildOutcomeExecutionApprovalReadiness({
    draft: options.draft || {
      draftId: serialized.draftId,
      currentIterationId: serialized.draftIterationId,
      currentIterationNumber: serialized.iterationNumber,
      knowledgePackBinding: options.knowledgePackBinding || {},
    },
    iteration,
    knowledgePackBinding: options.knowledgePackBinding || options.draft?.knowledgePackBinding || {},
  })
  return {
    draftIterationId: serialized.draftIterationId,
    ...(serialized.lineageSummary?.successor ? { successor: serialized.lineageSummary.successor } : {}),
    draftId: serialized.draftId,
    previousIterationId: serialized.previousIterationId,
    iterationNumber: serialized.iterationNumber,
    sessionId: serialized.sessionId,
    iterationType: serialized.iterationType,
    status: serialized.status,
    outputTypeKey: serialized.outputTypeKey,
    outputTypeCapabilityKey: serialized.outputTypeCapabilityKey,
    outputTypeLabel: serialized.outputTypeLabel,
    title: serialized.title,
    customerContent: projectOutcomeCustomerContent(serialized.customerContent),
    contentAvailable: serialized.contentAvailable,
    contentReview,
    approvalReadiness,
    approvalAvailable: serialized.status === OUTCOME_STUDIO_DRAFT_ITERATION_STATUSES.CURRENT
      && customerReady
      && contentReview.result === 'ALLOW'
      && approvalReadiness.approvalAvailable,
    warnings: serialized.warnings,
    limitations: serialized.limitations,
    generatedAt: serialized.generatedAt,
    createdAt: serialized.createdAt,
    updatedAt: serialized.updatedAt,
  }
}

const serializeCustomerOutcomeAssetVersion = (version, options = {}) => {
  const serialized = serializeOutcomeAssetVersion(version, options)
  const contentReview = buildCustomerContentReview(serialized.postValidation)
  const customerReady = !isNonCustomerReadyGeneration(toPlainObject(version))
  return {
    outcomeAssetVersionId: serialized.outcomeAssetVersionId,
    ...(serialized.lineageSummary?.successor ? { successor: serialized.lineageSummary.successor } : {}),
    outcomeAssetId: serialized.outcomeAssetId,
    sessionId: serialized.sessionId,
    versionNumber: serialized.versionNumber,
    status: serialized.status,
    outputTypeKey: serialized.outputTypeKey,
    outputTypeCapabilityKey: serialized.outputTypeCapabilityKey,
    outputTypeLabel: serialized.outputTypeLabel,
    title: serialized.title,
    informationStatus: buildCustomerInformationStatus(serialized.truthSignature),
    businessGuidance: buildCustomerBusinessGuidance(serialized.knowledgePackBinding),
    governanceEvidence: buildCustomerGovernanceEvidence({
      knowledgePackBinding: serialized.knowledgePackBinding,
      lineageSummary: serialized.lineageSummary,
      recordId: serialized.outcomeAssetVersionId,
      recordType: 'ASSET_VERSION',
      runtimeContext: { ...serialized, versionNumber: serialized.versionNumber },
      sourceOutput: serialized.sourceOutput,
      truthSignature: serialized.truthSignature,
      validationSummary: serialized.postValidation,
    }),
    contentReview,
    distributionAvailable: customerReady && contentReview.result === 'ALLOW',
    contentAvailable: serialized.contentAvailable,
    warnings: serialized.warnings,
    limitations: serialized.limitations,
    generatedAt: serialized.generatedAt,
    createdAt: serialized.createdAt,
    updatedAt: serialized.updatedAt,
  }
}

const serializeCustomerOutcomeSession = (session, options = {}) => {
  const serialized = serializeOutcomeSession(session, options)
  return {
    ...serializeOutcomeSessionSummary(session, options),
    governanceEvidence: buildCustomerGovernanceEvidence({
      knowledgePackBinding: serialized.knowledgePackBinding,
      recordId: serialized.sessionId,
      recordType: 'SESSION',
      runtimeContext: serialized,
      sourceOutput: serialized.sourceOutput,
      truthSignature: serialized.truthSignature,
    }),
    sourceOutput: {
      outputAssetId: serialized.sourceOutput.outputAssetId,
      outputTypeKey: serialized.sourceOutput.outputTypeKey,
      outputTypeLabel: serialized.sourceOutput.outputTypeLabel,
      formats: serialized.sourceOutput.supportedFormats,
      status: serialized.sourceOutput.status,
      sourceType: serialized.sourceOutput.sourceType,
      sourceHandoff: serialized.sourceOutput.sourceHandoff,
    },
  }
}

const listOutcomeMessagesForSession = async ({
  currentEvidence = null,
  runtimeInstanceId,
  sessionId,
}) => {
  const messages = await OutcomeMessage.find({
    runtimeInstanceId,
    sessionId: normalizeText(sessionId),
  })
    .sort({ createdAt: -1 })
    .limit(OUTCOME_STUDIO_MESSAGE_LIST_LIMIT)
    .lean()
  return messages
    .reverse()
    .map((message) => serializeCustomerOutcomeMessage(message, { currentEvidence }))
}

const listOutcomeDraftsForSession = async ({
  currentEvidence = null,
  runtimeInstanceId,
  sessionId,
}) => {
  const drafts = await OutcomeDraft.find({
    runtimeInstanceId,
    sessionId: normalizeText(sessionId),
  })
    .sort({ updatedAt: -1, createdAt: -1 })
    .limit(OUTCOME_STUDIO_DRAFT_LIST_LIMIT)
    .lean()
  return drafts.map((draft) => serializeCustomerOutcomeDraft(draft, { currentEvidence }))
}

const findOutcomeMessageForRuntime = async ({
  detailsRuntimeInstanceId,
  messageId,
  runtimeInstanceId,
  sessionId,
}) => {
  const query = OutcomeMessage.findOne({
    runtimeInstanceId,
    sessionId: normalizeText(sessionId),
    messageId: normalizeText(messageId),
  })
  const message = typeof query?.lean === 'function' ? await query.lean() : await query

  if (!message) {
    throw createOutcomeStudioError({
      status: 404,
      code: 'NOT_FOUND',
      message: 'Outcome Studio message not found.',
      reason: OUTCOME_STUDIO_ERROR_REASONS.OUTCOME_MESSAGE_NOT_FOUND,
      details: {
        runtimeInstanceId: detailsRuntimeInstanceId || runtimeInstanceId,
        sessionId: normalizeText(sessionId),
        messageId: normalizeText(messageId),
      },
    })
  }

  return message
}

const findActiveOutcomeDraftForSession = async ({
  runtimeInstanceId,
  sessionId,
} = {}) => {
  const query = OutcomeDraft.findOne({
    runtimeInstanceId,
    sessionId: normalizeText(sessionId),
    status: OUTCOME_STUDIO_DRAFT_STATUSES.ACTIVE,
  })
  const draft = typeof query?.lean === 'function' ? await query.lean() : await query
  return draft || null
}

const buildOutcomeDraftRefinementBlockedError = ({
  blockerReason = 'OUTCOME_DRAFT_REFINEMENT_BLOCKED',
  currentIterationId = '',
  draftId = '',
  messageId = '',
  sessionId = '',
} = {}) =>
  createOutcomeStudioError({
    status: 409,
    code: 'CONFLICT',
    message: 'Outcome Studio draft refinement requires an active current draft iteration.',
    reason: OUTCOME_STUDIO_ERROR_REASONS.OUTCOME_DRAFT_REFINEMENT_BLOCKED,
    details: {
      sessionId: normalizeText(sessionId),
      messageId: normalizeText(messageId),
      draftId: normalizeText(draftId),
      currentIterationId: normalizeText(currentIterationId),
      responseGenerationAvailable: false,
      blockerReason,
      safetyGate: {
        code: OUTCOME_STUDIO_SAFETY_GATE_CODES.RESPONSE_GENERATION_ENGINE,
        status: OUTCOME_STUDIO_SAFETY_GATE_STATUSES.BLOCKED,
      },
    },
  })

const findCurrentOutcomeDraftIterationForRefinement = async ({
  activeDraft = {},
  messageId = '',
  runtimeInstanceId,
  sessionId = '',
} = {}) => {
  const draftId = normalizeText(activeDraft.draftId)
  const currentIterationId = normalizeText(activeDraft.currentIterationId)
  if (!draftId || !currentIterationId) {
    throw buildOutcomeDraftRefinementBlockedError({
      blockerReason: 'OUTCOME_DRAFT_CURRENT_POINTER_MISSING',
      currentIterationId,
      draftId,
      messageId,
      sessionId,
    })
  }

  const query = OutcomeDraftIteration.findOne({
    runtimeInstanceId,
    sessionId: normalizeText(sessionId),
    draftId,
    draftIterationId: currentIterationId,
    status: OUTCOME_STUDIO_DRAFT_ITERATION_STATUSES.CURRENT,
  })
  const iteration = typeof query?.lean === 'function' ? await query.lean() : await query
  if (iteration) return iteration

  throw buildOutcomeDraftRefinementBlockedError({
    blockerReason: 'OUTCOME_DRAFT_CURRENT_ITERATION_NOT_FOUND',
    currentIterationId,
    draftId,
    messageId,
    sessionId,
  })
}

const buildOutcomeDraftApprovalBlockedError = ({
  blockerReason = 'OUTCOME_DRAFT_APPROVAL_BLOCKED',
  currentIterationId = '',
  draftId = '',
  sessionId = '',
} = {}) =>
  createOutcomeStudioError({
    status: 409,
    code: 'CONFLICT',
    message: 'Outcome Studio draft approval requires an active draft with a current iteration.',
    reason: OUTCOME_STUDIO_ERROR_REASONS.OUTCOME_DRAFT_APPROVAL_BLOCKED,
    details: {
      sessionId: normalizeText(sessionId),
      draftId: normalizeText(draftId),
      currentIterationId: normalizeText(currentIterationId),
      approvalAvailable: false,
      blockerReason,
      safetyGate: {
        code: OUTCOME_STUDIO_SAFETY_GATE_CODES.ASSET_APPROVAL,
        status: OUTCOME_STUDIO_SAFETY_GATE_STATUSES.BLOCKED,
      },
    },
  })

const buildOutcomeDraftRevisionBlockedError = ({
  blockerReason = 'OUTCOME_DRAFT_REVISION_BLOCKED',
  outcomeAssetId = '',
  sessionId = '',
} = {}) =>
  createOutcomeStudioError({
    status: 409,
    code: 'CONFLICT',
    message: 'Outcome Studio revision requires an immutable approved asset version and no active working draft.',
    reason: OUTCOME_STUDIO_ERROR_REASONS.OUTCOME_DRAFT_REVISION_BLOCKED,
    details: {
      sessionId: normalizeText(sessionId),
      outcomeAssetId: normalizeText(outcomeAssetId),
      draftCreated: false,
      actionAvailable: false,
      blockerReason,
      safetyGate: {
        code: OUTCOME_STUDIO_SAFETY_GATE_CODES.ASSET_APPROVAL,
        status: OUTCOME_STUDIO_SAFETY_GATE_STATUSES.BLOCKED,
      },
    },
  })

const buildOutcomeDraftPreviewBlockedError = ({
  blockerReason = 'OUTCOME_DRAFT_PREVIEW_BLOCKED',
  compareAvailable,
  currentIterationId = '',
  draftId = '',
  message = 'Outcome Studio draft preview requires an active draft with a current validated iteration.',
  sessionId = '',
} = {}) =>
  createOutcomeStudioError({
    status: 409,
    code: 'CONFLICT',
    message,
    reason: OUTCOME_STUDIO_ERROR_REASONS.OUTCOME_DRAFT_PREVIEW_BLOCKED,
    details: {
      sessionId: normalizeText(sessionId),
      draftId: normalizeText(draftId),
      currentIterationId: normalizeText(currentIterationId),
      previewAvailable: false,
      ...(typeof compareAvailable === 'boolean' ? { compareAvailable } : {}),
      blockerReason,
    },
  })

const buildOutcomeDraftDiscardBlockedError = ({
  blockerReason = 'OUTCOME_DRAFT_DISCARD_BLOCKED',
  currentIterationId = '',
  draftId = '',
  sessionId = '',
  status = '',
} = {}) =>
  createOutcomeStudioError({
    status: 409,
    code: 'CONFLICT',
    message: 'Outcome Studio can only discard an unchanged active draft.',
    reason: OUTCOME_STUDIO_ERROR_REASONS.OUTCOME_DRAFT_DISCARD_BLOCKED,
    details: {
      sessionId: normalizeText(sessionId),
      draftId: normalizeText(draftId),
      currentIterationId: normalizeText(currentIterationId),
      status: normalizeToken(status),
      discardAvailable: false,
      blockerReason,
    },
  })

const findActiveOutcomeDraftForApproval = async ({
  draftId = '',
  runtimeInstanceId,
  sessionId = '',
  allowGovernedApproved = false,
} = {}) => {
  const query = OutcomeDraft.findOne({
    runtimeInstanceId,
    sessionId: normalizeText(sessionId),
    draftId: normalizeText(draftId),
  })
  const draft = typeof query?.lean === 'function' ? await query.lean() : await query

  if (!draft) {
    throw createOutcomeStudioError({
      status: 404,
      code: 'NOT_FOUND',
      message: 'Outcome Studio draft not found.',
      reason: OUTCOME_STUDIO_ERROR_REASONS.OUTCOME_DRAFT_NOT_FOUND,
      details: {
        runtimeInstanceId,
        sessionId: normalizeText(sessionId),
        draftId: normalizeText(draftId),
      },
    })
  }

  const draftStatus = normalizeToken(draft.status)
  if (draftStatus !== OUTCOME_STUDIO_DRAFT_STATUSES.ACTIVE
    && !(allowGovernedApproved && draftStatus === OUTCOME_STUDIO_DRAFT_STATUSES.APPROVED && draft.phase === OUTCOME_STUDIO_GOVERNED_PHASE)) {
    throw buildOutcomeDraftApprovalBlockedError({
      blockerReason: draftStatus === OUTCOME_STUDIO_DRAFT_STATUSES.APPROVED
        ? 'OUTCOME_DRAFT_ALREADY_APPROVED'
        : 'OUTCOME_DRAFT_NOT_ACTIVE',
      currentIterationId: draft.currentIterationId,
      draftId: draft.draftId,
      sessionId,
    })
  }

  return draft
}

const findCurrentOutcomeDraftIterationForApproval = async ({
  activeDraft = {},
  runtimeInstanceId,
  sessionId = '',
} = {}) => {
  const draftId = normalizeText(activeDraft.draftId)
  const currentIterationId = normalizeText(activeDraft.currentIterationId)
  if (!draftId || !currentIterationId) {
    throw buildOutcomeDraftApprovalBlockedError({
      blockerReason: 'OUTCOME_DRAFT_CURRENT_POINTER_MISSING',
      currentIterationId,
      draftId,
      sessionId,
    })
  }

  const query = OutcomeDraftIteration.findOne({
    runtimeInstanceId,
    sessionId: normalizeText(sessionId),
    draftId,
    draftIterationId: currentIterationId,
    status: OUTCOME_STUDIO_DRAFT_ITERATION_STATUSES.CURRENT,
  })
  const iteration = typeof query?.lean === 'function' ? await query.lean() : await query
  if (iteration) return iteration

  throw buildOutcomeDraftApprovalBlockedError({
    blockerReason: 'OUTCOME_DRAFT_CURRENT_ITERATION_NOT_FOUND',
    currentIterationId,
    draftId,
    sessionId,
  })
}

const findActiveOutcomeDraftForPreview = async ({
  draftId = '',
  runtimeInstanceId,
  sessionId = '',
} = {}) => {
  const query = OutcomeDraft.findOne({
    runtimeInstanceId,
    sessionId: normalizeText(sessionId),
    draftId: normalizeText(draftId),
  })
  const draft = typeof query?.lean === 'function' ? await query.lean() : await query

  if (!draft) {
    throw createOutcomeStudioError({
      status: 404,
      code: 'NOT_FOUND',
      message: 'Outcome Studio draft not found.',
      reason: OUTCOME_STUDIO_ERROR_REASONS.OUTCOME_DRAFT_NOT_FOUND,
      details: {
        sessionId: normalizeText(sessionId),
        draftId: normalizeText(draftId),
      },
    })
  }

  if (normalizeToken(draft.status) !== OUTCOME_STUDIO_DRAFT_STATUSES.ACTIVE) {
    throw buildOutcomeDraftPreviewBlockedError({
      blockerReason: 'OUTCOME_DRAFT_NOT_ACTIVE',
      currentIterationId: draft.currentIterationId,
      draftId: draft.draftId,
      sessionId,
    })
  }

  return draft
}

const findCurrentOutcomeDraftIterationForPreview = async ({
  activeDraft = {},
  runtimeInstanceId,
  sessionId = '',
} = {}) => {
  const draftId = normalizeText(activeDraft.draftId)
  const currentIterationId = normalizeText(activeDraft.currentIterationId)
  if (!draftId || !currentIterationId) {
    throw buildOutcomeDraftPreviewBlockedError({
      blockerReason: 'OUTCOME_DRAFT_CURRENT_POINTER_MISSING',
      currentIterationId,
      draftId,
      sessionId,
    })
  }

  const query = OutcomeDraftIteration.findOne({
    runtimeInstanceId,
    sessionId: normalizeText(sessionId),
    draftId,
    draftIterationId: currentIterationId,
    status: OUTCOME_STUDIO_DRAFT_ITERATION_STATUSES.CURRENT,
  })
  const iteration = typeof query?.lean === 'function' ? await query.lean() : await query
  if (iteration) return iteration

  throw buildOutcomeDraftPreviewBlockedError({
    blockerReason: 'OUTCOME_DRAFT_CURRENT_ITERATION_NOT_FOUND',
    currentIterationId,
    draftId,
    sessionId,
  })
}

const assertOutcomeDraftPreviewCurrentTruth = ({
  draft = {},
  iteration = {},
  session = {},
} = {}) => {
  const sessionCurrentness = normalizeToken(session.truthSignature?.currentness)
  const draftCurrentness = normalizeToken(draft.truthSignature?.currentness)
  const sessionTruthSignatureId = normalizeText(
    session.truthSignatureId || session.truthSignature?.truthSignatureId,
  )
  const draftTruthSignatureId = normalizeText(
    draft.truthSignatureId || draft.truthSignature?.truthSignatureId,
  )
  const iterationTruthSignatureId = normalizeText(iteration.truthSignatureId)

  if (
    sessionCurrentness === 'CURRENT'
    && draftCurrentness === 'CURRENT'
    && sessionTruthSignatureId
    && sessionTruthSignatureId === draftTruthSignatureId
    && sessionTruthSignatureId === iterationTruthSignatureId
  ) {
    return
  }

  throw buildOutcomeDraftPreviewBlockedError({
    blockerReason: 'OUTCOME_DRAFT_TRUTH_NOT_CURRENT',
    currentIterationId: iteration.draftIterationId,
    draftId: draft.draftId,
    message: 'Draft preview is blocked until the draft uses current verified business information.',
    sessionId: session.sessionId,
  })
}

const assertOutcomeDraftPreviewValidation = ({
  draft = {},
  iteration = {},
  sessionId = '',
  requestPlan = null,
} = {}) => {
  const validationSummary = iteration?.validationSummary
    && typeof iteration.validationSummary === 'object'
    ? toPlainObject(iteration.validationSummary)
    : null
  const validationMatchesDraft = normalizeText(validationSummary?.draftId) === normalizeText(draft.draftId)
  const validationMatchesIteration = normalizeText(validationSummary?.draftIterationId)
    === normalizeText(iteration.draftIterationId)

  // Historical governed writes used asset field names for these same draft identities.
  // Admit only that exact unmixed form, backed by the iteration's current passed chain.
  const legacyGovernedIdentityMatches = validationSummary?.validationScope === 'OUTCOME_DRAFT_ITERATION'
    && !normalizeText(validationSummary.draftId) && !normalizeText(validationSummary.draftIterationId)
    && Boolean(normalizeText(draft.draftId)) && Boolean(normalizeText(iteration.draftIterationId))
    && normalizeText(validationSummary.outcomeAssetId) === normalizeText(draft.draftId)
    && normalizeText(validationSummary.outcomeAssetVersionId) === normalizeText(iteration.draftIterationId)
    && Boolean(iteration.lineageSummary?.governedQualityChain)
    && Boolean(requestPlan)
    && buildGovernedQualityChainApprovalReadiness({ draft, iteration, requestPlan }).status === 'PASSED'

  if (
    isOutcomePostValidationAllowed(validationSummary)
    && ((validationMatchesDraft && validationMatchesIteration) || legacyGovernedIdentityMatches)
  ) {
    return
  }

  throw buildOutcomeDraftPreviewBlockedError({
    blockerReason: !validationSummary
      ? 'OUTCOME_DRAFT_VALIDATION_MISSING'
      : (!validationMatchesDraft || !validationMatchesIteration)
          ? 'OUTCOME_DRAFT_VALIDATION_STALE'
          : 'OUTCOME_DRAFT_VALIDATION_FAILED',
    currentIterationId: iteration.draftIterationId,
    draftId: draft.draftId,
    message: 'Draft preview is unavailable until the current draft passes content review.',
    sessionId,
  })
}

const getOutcomeDraftIterationPreviewContent = ({
  draftId = '',
  iteration = {},
  sessionId = '',
} = {}) => {
  const customerContent = projectOutcomeCustomerContent(iteration.customerContent)
  const markdown = normalizeText(customerContent.markdown)
  const sections = Array.isArray(customerContent.sections) ? customerContent.sections : []

  if (markdown || sections.length > 0) {
    return { markdown, sections, ...(customerContent.markdownHeadingOffset === 0 ? { markdownHeadingOffset: 0 } : {}), ...(customerContent.sourceQuoteFormat === 'COMMONMARK_LITERAL_V1' ? { sourceQuoteFormat: 'COMMONMARK_LITERAL_V1' } : {}) }
  }

  throw createOutcomeStudioError({
    status: 409,
    code: 'CONFLICT',
    message: 'Outcome Studio draft preview requires available customer content.',
    reason: OUTCOME_STUDIO_ERROR_REASONS.OUTCOME_DRAFT_PREVIEW_CONTENT_UNAVAILABLE,
    details: {
      sessionId: normalizeText(sessionId),
      draftId: normalizeText(draftId),
      currentIterationId: normalizeText(iteration.draftIterationId),
      previewAvailable: false,
      blockerReason: 'OUTCOME_DRAFT_CUSTOMER_CONTENT_NOT_AVAILABLE',
    },
  })
}

const serializeDraftCompareVersion = ({
  draftId = '',
  iteration = {},
  sessionId = '',
} = {}) => {
  const serializedIteration = serializeOutcomeDraftIteration(iteration)
  const content = getOutcomeDraftIterationPreviewContent({
    draftId,
    iteration,
    sessionId,
  })
  return {
    draftIterationId: serializedIteration.draftIterationId,
    iterationNumber: serializedIteration.iterationNumber,
    title: normalizeText(serializedIteration.title) || 'Working draft',
    contentFormat: content.markdown ? 'MARKDOWN' : 'SECTIONS',
    markdown: content.markdown,
    ...(content.markdownHeadingOffset === 0 ? { markdownHeadingOffset: 0 } : {}), ...(content.sourceQuoteFormat === 'COMMONMARK_LITERAL_V1' ? { sourceQuoteFormat: 'COMMONMARK_LITERAL_V1' } : {}),
    sections: content.sections,
    generatedAt: serializedIteration.generatedAt,
  }
}

const buildApprovedOutcomeAssetVersionCustomerContent = ({
  customerContent = {},
} = {}) => {
  const sourceContent = projectOutcomeCustomerContent(customerContent)
  const markdown = getDraftIterationMarkdown({ customerContent: sourceContent })
  return {
    ...sourceContent,
    ...(markdown ? { markdown } : {}),
  }
}

const listOutcomeAssetsForRuntime = async ({
  currentEvidence = null,
  runtimeInstanceId,
  sessionId = '',
} = {}) => {
  const filter = { runtimeInstanceId }
  const normalizedSessionId = normalizeText(sessionId)
  if (normalizedSessionId) filter.sessionId = normalizedSessionId

  const assets = await OutcomeAsset.find(filter)
    .sort({ createdAt: -1 })
    .limit(OUTCOME_STUDIO_ASSET_LIST_LIMIT)
    .lean()
  return assets.map((asset) => serializeOutcomeAssetSummary(asset, { currentEvidence }))
}

const listOutcomeAssetVersionsForAsset = async ({
  currentEvidence = null,
  outcomeAssetId,
  runtimeInstanceId,
} = {}) => {
  const versions = await OutcomeAssetVersion.find({
    runtimeInstanceId,
    outcomeAssetId: normalizeText(outcomeAssetId),
  })
    .sort({ versionNumber: -1 })
    .limit(OUTCOME_STUDIO_ASSET_VERSION_LIST_LIMIT)
    .lean()
  return versions.map((version) => serializeCustomerOutcomeAssetVersion(version, { currentEvidence }))
}

const findCurrentOutcomeAssetVersion = async ({
  actionLabel = 'preview',
  asset = {},
  availabilityKey = 'previewAvailable',
  missingReason = OUTCOME_STUDIO_ERROR_REASONS.OUTCOME_ASSET_PREVIEW_CONTENT_UNAVAILABLE,
  runtimeInstanceId,
  safetyGateCode = OUTCOME_STUDIO_SAFETY_GATE_CODES.EXPORT_RENDERER,
} = {}) => {
  const filter = {
    runtimeInstanceId,
    outcomeAssetId: normalizeText(asset.outcomeAssetId),
  }
  const currentVersionId = normalizeText(asset.currentVersionId)
  if (currentVersionId) {
    filter.outcomeAssetVersionId = currentVersionId
  }

  const query = OutcomeAssetVersion.findOne(filter)
  const version = typeof query?.lean === 'function' ? await query.lean() : await query
  if (version) return version

  throw createOutcomeStudioError({
    status: 409,
    code: 'CONFLICT',
    message: `Outcome Studio asset ${actionLabel} requires a persisted current asset version.`,
    reason: missingReason,
    details: {
      outcomeAssetId: normalizeText(asset.outcomeAssetId),
      currentVersionId,
      [availabilityKey]: false,
      blockerReason: 'OUTCOME_ASSET_CURRENT_VERSION_NOT_FOUND',
      safetyGate: {
        code: safetyGateCode,
        status: OUTCOME_STUDIO_SAFETY_GATE_STATUSES.BLOCKED,
      },
    },
  })
}

const getOutcomeAssetVersionCustomerContent = ({
  format,
  outcomeAssetId,
  version = {},
} = {}) => {
  const customerContent = version.customerContent && typeof version.customerContent === 'object'
    ? cloneValue(version.customerContent)
    : {}

  if (format === OUTCOME_STUDIO_EXPORT_FORMATS.MARKDOWN) {
    const markdown = normalizeText(customerContent.markdown)
    if (markdown) return { customerContent, markdown, ...(customerContent.markdownHeadingOffset === 0 ? { markdownHeadingOffset: 0 } : {}), ...(customerContent.sourceQuoteFormat === 'COMMONMARK_LITERAL_V1' ? { sourceQuoteFormat: 'COMMONMARK_LITERAL_V1' } : {}) }
  } else if (Object.keys(customerContent).length > 0) {
    return { customerContent, markdown: normalizeText(customerContent.markdown), ...(customerContent.markdownHeadingOffset === 0 ? { markdownHeadingOffset: 0 } : {}), ...(customerContent.sourceQuoteFormat === 'COMMONMARK_LITERAL_V1' ? { sourceQuoteFormat: 'COMMONMARK_LITERAL_V1' } : {}) }
  }

  throw createOutcomeStudioError({
    status: 409,
    code: 'CONFLICT',
    message: 'Outcome Studio asset export requires persisted customer content for the requested format.',
    reason: OUTCOME_STUDIO_ERROR_REASONS.OUTCOME_ASSET_EXPORT_CONTENT_UNAVAILABLE,
    details: {
      outcomeAssetId: normalizeText(outcomeAssetId),
      outcomeAssetVersionId: normalizeText(version.outcomeAssetVersionId),
      format,
      exportAvailable: false,
      blockerReason: format === OUTCOME_STUDIO_EXPORT_FORMATS.MARKDOWN
        ? 'OUTCOME_ASSET_MARKDOWN_CONTENT_NOT_AVAILABLE'
        : 'OUTCOME_ASSET_CUSTOMER_CONTENT_NOT_AVAILABLE',
      safetyGate: {
        code: OUTCOME_STUDIO_SAFETY_GATE_CODES.EXPORT_RENDERER,
        status: OUTCOME_STUDIO_SAFETY_GATE_STATUSES.BLOCKED,
      },
    },
  })
}

const getOutcomeAssetVersionPreviewContent = ({
  outcomeAssetId,
  version = {},
} = {}) => {
  const customerContent = version.customerContent && typeof version.customerContent === 'object'
    ? cloneValue(version.customerContent)
    : {}
  const markdown = normalizeText(customerContent.markdown)
  const sections = Array.isArray(customerContent.sections)
    ? customerContent.sections
        .map((section, index) => ({
          key: normalizeText(section?.key) || `section-${index + 1}`,
          label: normalizeText(section?.label || section?.heading) || `Section ${index + 1}`,
          body: normalizeText(section?.body),
        }))
        .filter((section) => section.label || section.body)
    : []

  if (markdown || sections.length > 0) {
    return {
      markdown,
      sections,
      ...(customerContent.markdownHeadingOffset === 0 ? { markdownHeadingOffset: 0 } : {}), ...(customerContent.sourceQuoteFormat === 'COMMONMARK_LITERAL_V1' ? { sourceQuoteFormat: 'COMMONMARK_LITERAL_V1' } : {}),
    }
  }

  throw createOutcomeStudioError({
    status: 409,
    code: 'CONFLICT',
    message: 'Outcome Studio asset preview requires persisted customer content.',
    reason: OUTCOME_STUDIO_ERROR_REASONS.OUTCOME_ASSET_PREVIEW_CONTENT_UNAVAILABLE,
    details: {
      outcomeAssetId: normalizeText(outcomeAssetId),
      outcomeAssetVersionId: normalizeText(version.outcomeAssetVersionId),
      previewAvailable: false,
      blockerReason: 'OUTCOME_ASSET_CUSTOMER_CONTENT_NOT_AVAILABLE',
      safetyGate: {
        code: OUTCOME_STUDIO_SAFETY_GATE_CODES.EXPORT_RENDERER,
        status: OUTCOME_STUDIO_SAFETY_GATE_STATUSES.BLOCKED,
      },
    },
  })
}

const assertOutcomeAssetCurrentTruth = ({
  actionLabel = 'preview',
  asset = {},
  availabilityKey = 'previewAvailable',
  reason = OUTCOME_STUDIO_ERROR_REASONS.OUTCOME_ASSET_PREVIEW_BLOCKED,
  safetyGateCode = OUTCOME_STUDIO_SAFETY_GATE_CODES.EXPORT_RENDERER,
  version = {},
} = {}) => {
  const assetCurrentness = normalizeToken(asset.truthSignature?.currentness)
  const versionCurrentness = normalizeToken(version.truthSignature?.currentness)
  if (assetCurrentness === 'CURRENT' && versionCurrentness === 'CURRENT') return

  throw createOutcomeStudioError({
    status: 409,
    code: 'CONFLICT',
    message: `Outcome Studio can only ${actionLabel} when the asset uses current verified business information.`,
    reason,
    details: {
      outcomeAssetId: normalizeText(asset.outcomeAssetId),
      outcomeAssetVersionId: normalizeText(version.outcomeAssetVersionId),
      [availabilityKey]: false,
      blockerReason: 'OUTCOME_ASSET_TRUTH_NOT_CURRENT',
      truthSignatureCurrentness: assetCurrentness || 'UNKNOWN',
      versionTruthSignatureCurrentness: versionCurrentness || 'UNKNOWN',
      safetyGate: {
        code: safetyGateCode,
        status: OUTCOME_STUDIO_SAFETY_GATE_STATUSES.BLOCKED,
      },
    },
  })
}

const assertOutcomeAssetPostValidation = ({
  actionLabel = 'asset action',
  asset = {},
  availabilityKey = 'actionAvailable',
  reason = OUTCOME_STUDIO_ERROR_REASONS.OUTCOME_ASSET_POST_VALIDATION_BLOCKED,
  safetyGateCode = OUTCOME_STUDIO_SAFETY_GATE_CODES.EXPORT_RENDERER,
  version = {},
} = {}) => {
  const postValidation = sanitizeOutcomePostValidationSnapshot(version.postValidation)
  const validationMatchesAsset = !postValidation?.outcomeAssetId
    || postValidation.outcomeAssetId === normalizeText(asset.outcomeAssetId)
  const validationMatchesVersion = !postValidation?.outcomeAssetVersionId
    || postValidation.outcomeAssetVersionId === normalizeText(version.outcomeAssetVersionId)

  if (
    isOutcomePostValidationAllowed(postValidation)
    && validationMatchesAsset
    && validationMatchesVersion
  ) {
    return postValidation
  }

  const blockerReason = !postValidation
    ? 'OUTCOME_ASSET_POST_VALIDATION_MISSING'
    : (!validationMatchesAsset || !validationMatchesVersion)
        ? 'OUTCOME_ASSET_POST_VALIDATION_STALE'
        : 'OUTCOME_ASSET_POST_VALIDATION_FAILED'

  throw createOutcomeStudioError({
    status: 409,
    code: 'CONFLICT',
    message: `Outcome Studio can only ${actionLabel} after the content review has passed.`,
    reason,
    details: {
      outcomeAssetId: normalizeText(asset.outcomeAssetId),
      outcomeAssetVersionId: normalizeText(version.outcomeAssetVersionId),
      [availabilityKey]: false,
      blockerReason,
      postValidation: buildOutcomePostValidationAuditSummary(postValidation),
      safetyGate: {
        code: safetyGateCode,
        status: OUTCOME_STUDIO_SAFETY_GATE_STATUSES.BLOCKED,
      },
    },
  })
}

const assertOutcomeSessionTruthCurrent = ({
  actionLabel = 'session action',
  availabilityKey = 'sessionActionAvailable',
  session = {},
} = {}) => {
  const truthCurrentness = normalizeToken(session.truthSignature?.currentness)
  if (truthCurrentness === 'CURRENT') return

  throw createOutcomeStudioError({
    status: 409,
    code: 'CONFLICT',
    message: `Outcome Studio ${actionLabel} is blocked until the session uses current verified business information.`,
    reason: OUTCOME_STUDIO_ERROR_REASONS.OUTCOME_SESSION_BLOCKED,
    details: {
      sessionId: normalizeText(session.sessionId),
      truthSignatureId: normalizeText(session.truthSignatureId || session.truthSignature?.truthSignatureId),
      truthSignatureCurrentness: truthCurrentness || 'UNKNOWN',
      [availabilityKey]: false,
      blockerReason: 'OUTCOME_SESSION_TRUTH_NOT_CURRENT',
      safetyGate: {
        code: OUTCOME_STUDIO_SAFETY_GATE_CODES.TRUTH_SIGNATURE_BOUND,
        status: OUTCOME_STUDIO_SAFETY_GATE_STATUSES.BLOCKED,
      },
    },
  })
}

const findOutcomeAssetForRuntime = async ({
  detailsRuntimeInstanceId,
  outcomeAssetId,
  runtimeInstanceId,
}) => {
  const query = OutcomeAsset.findOne({
    runtimeInstanceId,
    outcomeAssetId: normalizeText(outcomeAssetId),
  })
  const asset = typeof query?.lean === 'function' ? await query.lean() : await query

  if (!asset) {
    throw createOutcomeStudioError({
      status: 404,
      code: 'NOT_FOUND',
      message: 'Outcome Studio asset not found.',
      reason: OUTCOME_STUDIO_ERROR_REASONS.OUTCOME_ASSET_NOT_FOUND,
      details: {
        runtimeInstanceId: detailsRuntimeInstanceId || runtimeInstanceId,
        outcomeAssetId: normalizeText(outcomeAssetId),
      },
    })
  }

  return asset
}

const findOutcomeAssetVersionForRuntime = async ({
  detailsRuntimeInstanceId,
  outcomeAssetId,
  outcomeAssetVersionId,
  runtimeInstanceId,
}) => {
  const query = OutcomeAssetVersion.findOne({
    runtimeInstanceId,
    outcomeAssetId: normalizeText(outcomeAssetId),
    outcomeAssetVersionId: normalizeText(outcomeAssetVersionId),
  })
  const version = typeof query?.lean === 'function' ? await query.lean() : await query

  if (!version) {
    throw createOutcomeStudioError({
      status: 404,
      code: 'NOT_FOUND',
      message: 'Outcome Studio asset version not found.',
      reason: OUTCOME_STUDIO_ERROR_REASONS.OUTCOME_ASSET_VERSION_NOT_FOUND,
      details: {
        runtimeInstanceId: detailsRuntimeInstanceId || runtimeInstanceId,
        outcomeAssetId: normalizeText(outcomeAssetId),
        outcomeAssetVersionId: normalizeText(outcomeAssetVersionId),
      },
    })
  }

  return version
}

const logOutcomeSessionAudit = async ({
  action,
  auditRequest,
  dbSession = null,
  diff,
  runtimeInstance,
  session,
  summary,
}) => {
  const runtimeInstanceId = runtimeInstance._id || runtimeInstance.id
  const auditPayload = {
    action,
    actorUserId: diff?.actorUserId,
    resourceType: auditService.RESOURCE_TYPES.OutcomeSession,
    resourceId: session._id || session.id,
    scope: {
      customerId: runtimeInstance.customerId,
      tenantId: runtimeInstance.tenantId,
      runtimeInstanceId,
      runtimeInstanceKey: runtimeInstance.runtimeInstanceKey || '',
      outcomeSessionId: session.sessionId,
    },
    summary,
    diff,
  }
  const options = {
    throwOnError: true,
    ...(dbSession ? { session: dbSession } : {}),
  }
  if (auditRequest) {
    await auditService.logFromRequest(auditRequest, auditPayload, options)
    return
  }
  await auditService.log(auditPayload, options)
}

const logOutcomeMessageAudit = async ({
  action = auditService.AUDIT_ACTIONS.PROMPT_SUBMITTED,
  auditRequest,
  dbSession = null,
  diff,
  message,
  runtimeInstance,
  summary,
}) => {
  const runtimeInstanceId = runtimeInstance._id || runtimeInstance.id
  const auditPayload = {
    action,
    actorUserId: diff?.actorUserId,
    resourceType: auditService.RESOURCE_TYPES.OutcomeMessage,
    resourceId: message._id || message.id,
    scope: {
      customerId: runtimeInstance.customerId,
      tenantId: runtimeInstance.tenantId,
      runtimeInstanceId,
      runtimeInstanceKey: runtimeInstance.runtimeInstanceKey || '',
      outcomeSessionId: message.sessionId,
      outcomeMessageId: message.messageId,
    },
    summary,
    diff,
  }
  const options = {
    throwOnError: true,
    ...(dbSession ? { session: dbSession } : {}),
  }
  if (auditRequest) {
    await auditService.logFromRequest(auditRequest, auditPayload, options)
    return
  }
  await auditService.log(auditPayload, options)
}

const logOutcomeAssetExportAudit = async ({
  auditRequest,
  asset,
  dbSession = null,
  diff,
  runtimeInstance,
  summary,
}) => {
  const runtimeInstanceId = runtimeInstance._id || runtimeInstance.id
  const auditPayload = {
    action: auditService.AUDIT_ACTIONS.ASSET_EXPORTED,
    actorUserId: diff?.actorUserId,
    resourceType: auditService.RESOURCE_TYPES.OutcomeAsset,
    resourceId: asset._id || asset.id,
    scope: {
      customerId: runtimeInstance.customerId,
      tenantId: runtimeInstance.tenantId,
      runtimeInstanceId,
      runtimeInstanceKey: runtimeInstance.runtimeInstanceKey || '',
      outcomeAssetId: asset.outcomeAssetId,
      outcomeAssetVersionId: diff?.outcomeAssetVersionId,
    },
    summary,
    diff,
  }
  const options = {
    throwOnError: true,
    ...(dbSession ? { session: dbSession } : {}),
  }
  if (auditRequest) {
    await auditService.logFromRequest(auditRequest, auditPayload, options)
    return
  }
  await auditService.log(auditPayload, options)
}

const logOutcomeAssetPublishedAudit = async ({
  auditRequest,
  asset,
  dbSession = null,
  diff,
  runtimeInstance,
  summary,
}) => {
  const runtimeInstanceId = runtimeInstance._id || runtimeInstance.id
  const auditPayload = {
    action: auditService.AUDIT_ACTIONS.ASSET_PUBLISHED,
    actorUserId: diff?.actorUserId,
    resourceType: auditService.RESOURCE_TYPES.OutcomeAsset,
    resourceId: asset._id || asset.id,
    scope: {
      customerId: runtimeInstance.customerId,
      tenantId: runtimeInstance.tenantId,
      runtimeInstanceId,
      runtimeInstanceKey: runtimeInstance.runtimeInstanceKey || '',
      outcomeSessionId: asset.sessionId,
      outcomeAssetId: asset.outcomeAssetId,
      outcomeAssetVersionId: diff?.outcomeAssetVersionId,
    },
    summary,
    diff,
  }
  const options = {
    throwOnError: true,
    ...(dbSession ? { session: dbSession } : {}),
  }
  if (auditRequest) {
    await auditService.logFromRequest(auditRequest, auditPayload, options)
    return
  }
  await auditService.log(auditPayload, options)
}

const logOutcomeAssetGeneratedAudit = async ({
  auditRequest,
  asset,
  dbSession = null,
  diff,
  runtimeInstance,
  summary,
}) => {
  const runtimeInstanceId = runtimeInstance._id || runtimeInstance.id
  const auditPayload = {
    action: auditService.AUDIT_ACTIONS.ASSET_GENERATED,
    actorUserId: diff?.actorUserId,
    resourceType: auditService.RESOURCE_TYPES.OutcomeAsset,
    resourceId: asset._id || asset.id,
    scope: {
      customerId: runtimeInstance.customerId,
      tenantId: runtimeInstance.tenantId,
      runtimeInstanceId,
      runtimeInstanceKey: runtimeInstance.runtimeInstanceKey || '',
      outcomeSessionId: asset.sessionId,
      outcomeAssetId: asset.outcomeAssetId,
      outcomeAssetVersionId: diff?.outcomeAssetVersionId,
    },
    summary,
    diff,
  }
  const options = {
    throwOnError: true,
    ...(dbSession ? { session: dbSession } : {}),
  }
  if (auditRequest) {
    await auditService.logFromRequest(auditRequest, auditPayload, options)
    return
  }
  await auditService.log(auditPayload, options)
}

const logOutcomeDraftGeneratedAudit = async ({
  action = auditService.AUDIT_ACTIONS.OUTCOME_DRAFT_GENERATED,
  auditRequest,
  dbSession = null,
  diff,
  draft,
  runtimeInstance,
  summary,
}) => {
  const runtimeInstanceId = runtimeInstance._id || runtimeInstance.id
  const auditPayload = {
    action,
    actorUserId: diff?.actorUserId,
    resourceType: auditService.RESOURCE_TYPES.OutcomeDraft,
    resourceId: draft._id || draft.id,
    scope: {
      customerId: runtimeInstance.customerId,
      tenantId: runtimeInstance.tenantId,
      runtimeInstanceId,
      runtimeInstanceKey: runtimeInstance.runtimeInstanceKey || '',
      outcomeSessionId: draft.sessionId,
      outcomeDraftId: draft.draftId,
      outcomeDraftIterationId: diff?.draftIterationId,
    },
    summary,
    diff,
  }
  const options = {
    throwOnError: true,
    ...(dbSession ? { session: dbSession } : {}),
  }
  if (auditRequest) {
    await auditService.logFromRequest(auditRequest, auditPayload, options)
    return
  }
  await auditService.log(auditPayload, options)
}

const failAuditClosed = (err, details = {}) =>
  createOutcomeStudioError({
    status: 500,
    code: 'OUTCOME_SESSION_AUDIT_FAILED',
    message: 'Outcome Studio session audit could not be persisted.',
    reason: OUTCOME_STUDIO_ERROR_REASONS.OUTCOME_SESSION_AUDIT_FAILED,
    details: {
      auditError: {
        message: err?.message || 'Audit persistence failed.',
      },
      ...details,
    },
  })

const failMessageAuditClosed = (err, details = {}) =>
  createOutcomeStudioError({
    status: 500,
    code: 'OUTCOME_MESSAGE_AUDIT_FAILED',
    message: 'Outcome Studio message audit could not be persisted.',
    reason: OUTCOME_STUDIO_ERROR_REASONS.OUTCOME_MESSAGE_AUDIT_FAILED,
    details: {
      auditError: {
        message: err?.message || 'Audit persistence failed.',
      },
      ...details,
    },
  })

const failExportAuditClosed = (err, details = {}) =>
  createOutcomeStudioError({
    status: 500,
    code: 'OUTCOME_ASSET_EXPORT_AUDIT_FAILED',
    message: 'Outcome Studio asset export audit could not be persisted.',
    reason: OUTCOME_STUDIO_ERROR_REASONS.OUTCOME_ASSET_EXPORT_AUDIT_FAILED,
    details: {
      auditError: {
        message: err?.message || 'Audit persistence failed.',
      },
      ...details,
    },
  })

const failAssetGenerationAuditClosed = (err, details = {}) =>
  createOutcomeStudioError({
    status: 500,
    code: 'OUTCOME_ASSET_GENERATION_AUDIT_FAILED',
    message: 'Outcome Studio asset generation audit could not be persisted.',
    reason: OUTCOME_STUDIO_ERROR_REASONS.OUTCOME_ASSET_GENERATION_AUDIT_FAILED,
    details: {
      auditError: {
        message: err?.message || 'Audit persistence failed.',
      },
      ...details,
    },
  })

const failDraftGenerationAuditClosed = (err, details = {}) =>
  createOutcomeStudioError({
    status: 500,
    code: 'OUTCOME_DRAFT_GENERATION_AUDIT_FAILED',
    message: 'Outcome Studio draft generation audit could not be persisted.',
    reason: OUTCOME_STUDIO_ERROR_REASONS.OUTCOME_DRAFT_GENERATION_AUDIT_FAILED,
    details: {
      auditError: {
        message: err?.message || 'Audit persistence failed.',
      },
      ...details,
    },
  })

const failDraftRefinementAuditClosed = (err, details = {}) =>
  createOutcomeStudioError({
    status: 500,
    code: 'OUTCOME_DRAFT_REFINEMENT_AUDIT_FAILED',
    message: 'Outcome Studio draft refinement audit could not be persisted.',
    reason: OUTCOME_STUDIO_ERROR_REASONS.OUTCOME_DRAFT_REFINEMENT_AUDIT_FAILED,
    details: {
      auditError: {
        message: err?.message || 'Audit persistence failed.',
      },
      ...details,
    },
  })

const failDraftRevisionAuditClosed = (err, details = {}) =>
  createOutcomeStudioError({
    status: 500,
    code: 'OUTCOME_DRAFT_REVISION_AUDIT_FAILED',
    message: 'Outcome Studio approved-output revision audit could not be persisted.',
    reason: OUTCOME_STUDIO_ERROR_REASONS.OUTCOME_DRAFT_REVISION_AUDIT_FAILED,
    details: {
      auditError: {
        message: err?.message || 'Audit persistence failed.',
      },
      ...details,
    },
  })

const failDraftApprovalAuditClosed = (err, details = {}) =>
  createOutcomeStudioError({
    status: 500,
    code: 'OUTCOME_DRAFT_APPROVAL_AUDIT_FAILED',
    message: 'Outcome Studio draft approval audit could not be persisted.',
    reason: OUTCOME_STUDIO_ERROR_REASONS.OUTCOME_DRAFT_APPROVAL_AUDIT_FAILED,
    details: {
      auditError: {
        message: err?.message || 'Audit persistence failed.',
      },
      ...details,
    },
  })

const failDraftDiscardAuditClosed = (err, details = {}) =>
  createOutcomeStudioError({
    status: 500,
    code: 'OUTCOME_DRAFT_DISCARD_AUDIT_FAILED',
    message: 'Outcome Studio draft discard audit could not be persisted.',
    reason: OUTCOME_STUDIO_ERROR_REASONS.OUTCOME_DRAFT_DISCARD_AUDIT_FAILED,
    details: {
      auditError: {
        message: err?.message || 'Audit persistence failed.',
      },
      ...details,
    },
  })

const failAssetPublishAuditClosed = (err, details = {}) =>
  createOutcomeStudioError({
    status: 500,
    code: 'OUTCOME_ASSET_PUBLISH_AUDIT_FAILED',
    message: 'Outcome Studio asset publish audit could not be persisted.',
    reason: OUTCOME_STUDIO_ERROR_REASONS.OUTCOME_ASSET_PUBLISH_AUDIT_FAILED,
    details: {
      auditError: {
        message: err?.message || 'Audit persistence failed.',
      },
      ...details,
    },
  })

const failGraphRelationshipClosed = (err, details = {}) =>
  createOutcomeStudioError({
    status: 500,
    code: 'OUTCOME_GRAPH_RELATIONSHIP_FAILED',
    message: 'Outcome Studio could not save the requested change.',
    reason: OUTCOME_STUDIO_ERROR_REASONS.OUTCOME_GRAPH_RELATIONSHIP_FAILED,
    details: {
      ...details,
    },
  })

const failTruthDriftAuditClosed = (err, details = {}) =>
  createOutcomeStudioError({
    status: 500,
    code: 'OUTCOME_TRUTH_DRIFT_AUDIT_FAILED',
    message: 'Outcome Studio truth drift audit could not be persisted.',
    reason: OUTCOME_STUDIO_ERROR_REASONS.OUTCOME_TRUTH_DRIFT_AUDIT_FAILED,
    details: {
      auditError: {
        message: err?.message || 'Audit persistence failed.',
      },
      ...details,
    },
  })

const failTruthUpdateAuditClosed = (err, details = {}) =>
  createOutcomeStudioError({
    status: 500,
    code: 'OUTCOME_TRUTH_UPDATE_AUDIT_FAILED',
    message: 'Outcome Studio truth update audit could not be persisted.',
    reason: OUTCOME_STUDIO_ERROR_REASONS.OUTCOME_TRUTH_UPDATE_AUDIT_FAILED,
    details: {
      auditError: {
        message: err?.message || 'Audit persistence failed.',
      },
      ...details,
    },
  })

const getSourceSnapshot = (asset = {}, readiness = {}) => {
  const sourceSnapshot = asset?.sourceSnapshot && typeof asset.sourceSnapshot === 'object'
    ? asset.sourceSnapshot
    : {}
  const outputEligibility = readiness?.outputEligibility && typeof readiness.outputEligibility === 'object'
    ? readiness.outputEligibility
    : {}
  const graph = readiness?.graph && typeof readiness.graph === 'object'
    ? readiness.graph
    : {}

  return {
    publishSnapshotId: normalizeText(sourceSnapshot.publishSnapshotId || outputEligibility.publishSnapshotId),
    publishSnapshotHash: normalizeText(sourceSnapshot.publishSnapshotHash || outputEligibility.publishSnapshotHash),
    lockSnapshotId: normalizeText(sourceSnapshot.lockSnapshotId || outputEligibility.lockSnapshotId),
    lockSnapshotHash: normalizeText(sourceSnapshot.lockSnapshotHash || outputEligibility.lockSnapshotHash),
    replayAnchorId: normalizeText(sourceSnapshot.replayAnchorId || outputEligibility.replayAnchorId),
    replayAnchorHash: normalizeText(sourceSnapshot.replayAnchorHash || outputEligibility.replayAnchorHash),
    graphVersion: normalizeText(sourceSnapshot.graphVersion || graph.graphVersion),
    graphHash: normalizeText(sourceSnapshot.graphHash || graph.graphHash),
  }
}

const buildFrameworkHandoffSourceOutput = ({
  handoff = null,
  outputTypeKey = '',
  outputTypeLabel = '',
} = {}) => {
  const handoffStatus = normalizeToken(handoff?.status)
  const handoffHash = normalizeText(handoff?.currentness?.handoffHash)
  const handoffIdentity = handoffHash.replace(/^sha256:/i, '')
  if (!handoffHash || ![
    FRAMEWORK_OUTCOME_HANDOFF_STATUSES.READY,
    FRAMEWORK_OUTCOME_HANDOFF_STATUSES.READY_WITH_GAPS,
  ].includes(handoffStatus)) return null

  const eligibility = handoff?.canonicalEligibility || {}
  return {
    outputAssetId: `framework_handoff_${handoffIdentity}`,
    outputTypeKey: normalizeToken(outputTypeKey).replace(/-/g, '_'),
    outputTypeLabel: normalizeText(outputTypeLabel) || normalizeText(
      handoff?.knowledgeResolution?.context?.outputTypeKey,
    ),
    status: FRAMEWORK_HANDOFF_SOURCE_STATUS,
    sourceType: FRAMEWORK_HANDOFF_SOURCE_TYPE,
    stale: false,
    exportable: false,
    generatedAt: '',
    publishedAt: '',
    supportedFormats: [],
    sourceHandoff: {
      handoffId: normalizeText(handoff?.handoffId),
      contractVersion: normalizeText(handoff?.contractVersion),
      policyVersion: normalizeText(handoff?.policyVersion),
      status: handoffStatus,
      handoffHash,
    },
    sourceSnapshot: {
      publishSnapshotId: normalizeText(eligibility.publishSnapshotId),
      publishSnapshotHash: normalizeText(eligibility.publishSnapshotHash),
      lockSnapshotId: normalizeText(eligibility.lockSnapshotId),
      lockSnapshotHash: normalizeText(eligibility.lockSnapshotHash),
      replayAnchorId: normalizeText(eligibility.replayAnchorId),
      replayAnchorHash: normalizeText(eligibility.replayAnchorHash),
    },
  }
}

const sanitizeSourceOutputAsset = ({ asset, readiness }) => {
  if (!asset) return null
  return {
    outputAssetId: normalizeText(asset.outputAssetId || asset.id || asset._id),
    outputTypeKey: normalizeToken(asset.outputTypeKey),
    outputTypeLabel: normalizeText(asset.outputTypeLabel),
    status: normalizeToken(asset.status || 'UNKNOWN'),
    sourceType: normalizeToken(asset.sourceType || 'OUTPUT_LAB'),
    stale: asset.stale === true,
    exportable: asset.exportable === true,
    generatedAt: normalizeText(asset.generatedAt),
    publishedAt: normalizeText(asset.publishedAt),
    supportedFormats: Array.isArray(asset.supportedFormats)
      ? asset.supportedFormats.map(normalizeToken).filter(Boolean)
      : [],
    sourceHandoff: asset.sourceHandoff && typeof asset.sourceHandoff === 'object'
      ? {
          handoffId: normalizeText(asset.sourceHandoff.handoffId),
          contractVersion: normalizeText(asset.sourceHandoff.contractVersion),
          policyVersion: normalizeText(asset.sourceHandoff.policyVersion),
          status: normalizeToken(asset.sourceHandoff.status),
          handoffHash: normalizeText(asset.sourceHandoff.handoffHash),
        }
      : null,
    sourceSnapshot: getSourceSnapshot(asset, readiness),
  }
}

const selectSourceOutputAsset = (assets = [], requestedOutputAssetId = '') => {
  const eligibleAssets = assets
    .filter((asset) => {
      const status = normalizeToken(asset?.status)
      return asset?.exportable === true
        && asset?.stale !== true
        && [
          OUTPUT_LAB_ASSET_STATUSES.PUBLISHED,
          OUTPUT_LAB_ASSET_STATUSES.GENERATED,
        ].includes(status)
    })
    .sort((left, right) => {
      const leftStatus = normalizeToken(left?.status)
      const rightStatus = normalizeToken(right?.status)
      if (leftStatus === rightStatus) return 0
      if (leftStatus === OUTPUT_LAB_ASSET_STATUSES.PUBLISHED) return -1
      if (rightStatus === OUTPUT_LAB_ASSET_STATUSES.PUBLISHED) return 1
      return 0
    })

  const requestedId = normalizeText(requestedOutputAssetId)
  return (requestedId
    ? eligibleAssets.find((asset) => normalizeText(asset?.outputAssetId || asset?.id || asset?._id) === requestedId)
    : null) || eligibleAssets[0] || null
}

const buildPackBlockers = (packBinding = {}) =>
  (Array.isArray(packBinding.requiredPacks) ? packBinding.requiredPacks : [])
    .filter((pack) => pack.runtimeBindable !== true)
    .map((pack) => {
      const codeByPackType = {
        ARL: OUTCOME_STUDIO_BLOCKER_CODES.ARL_PACK_MISSING,
        RL: OUTCOME_STUDIO_BLOCKER_CODES.RL_PACK_MISSING,
        OUTPUT_SCHEMA: OUTCOME_STUDIO_BLOCKER_CODES.OUTPUT_SCHEMA_PACK_MISSING,
        TRUTH_CERTIFICATION: OUTCOME_STUDIO_BLOCKER_CODES.TRUTH_CERTIFICATION_PACK_MISSING,
        OUTPUT_TYPE_DEFINITION: OUTCOME_STUDIO_BLOCKER_CODES.OUTPUT_TYPE_PACK_MISSING,
      }
      return {
        code: codeByPackType[pack.packType] || OUTCOME_STUDIO_BLOCKER_CODES.KNOWLEDGE_PACK_BINDING_MISSING,
        source: 'KNOWLEDGE_PACK_REGISTRY',
        message: `${pack.label} must be active before Outcome Studio sessions can start.`,
      }
    })

const mapOutputLabBlocker = (blocker) => ({
  code: normalizeToken(blocker?.code || 'OUTPUT_LAB_BLOCKED'),
  source: 'LEGACY_OUTPUT_LAB_COMPATIBILITY',
  message: normalizeText(blocker?.message) || 'Output Lab readiness is blocking Outcome Studio.',
})

const buildReasoningBoundarySummary = (intermediateReasoning = null) => {
  if (!intermediateReasoning
    || typeof intermediateReasoning !== 'object'
    || !Array.isArray(intermediateReasoning.artefacts)) return null
  const artefacts = intermediateReasoning.artefacts.map((artefact) => ({
    key: normalizeText(artefact?.key),
    classification: normalizeToken(artefact?.classification),
    required: artefact?.required === true,
    present: artefact?.present === true,
  }))
  return {
    contractVersion: normalizeText(intermediateReasoning.contractVersion),
    requiredFor: normalizeText(intermediateReasoning.requiredFor),
    status: normalizeToken(intermediateReasoning.status),
    artefacts,
    missingArtefacts: artefacts
      .filter((artefact) => artefact.required && !artefact.present)
      .map((artefact) => artefact.key),
  }
}

const buildReadiness = ({
  outputLab,
  packBinding,
  sourceOutput,
  frameworkHandoff = null,
}) => {
  const outputLabReadiness = outputLab?.readiness || {}
  const outputLabBlockers = Array.isArray(outputLabReadiness.blockers)
    ? outputLabReadiness.blockers.map(mapOutputLabBlocker)
    : []
  const outputLabWarnings = Array.isArray(outputLabReadiness.warnings)
    ? outputLabReadiness.warnings.map((warning) => ({
        code: normalizeToken(warning?.code || 'OUTPUT_LAB_WARNING'),
        source: 'LEGACY_OUTPUT_LAB_COMPATIBILITY',
        message: normalizeText(warning?.message) || 'Output Lab reported a warning.',
      }))
    : []
  const sourceOutputBlocker = sourceOutput
    ? null
    : {
        code: OUTCOME_STUDIO_BLOCKER_CODES.SOURCE_OUTPUT_MISSING,
        source: 'FRAMEWORK_OUTCOME_HANDOFF',
        message: 'A current governed Framework Runtime handoff is required before Outcome Studio sessions can start.',
      }
  const packBlockers = buildPackBlockers(packBinding)
  const handoffBlockers = (Array.isArray(frameworkHandoff?.blockers)
    ? frameworkHandoff.blockers
    : [])
    .filter((blocker) => {
      const code = normalizeToken(blocker?.code)
      const knowledgeBoundaryCodes = [
        FRAMEWORK_OUTCOME_HANDOFF_BLOCKER_CODES.KNOWLEDGE_RESOLUTION_MISSING,
        FRAMEWORK_OUTCOME_HANDOFF_BLOCKER_CODES.KNOWLEDGE_BINDING_BLOCKED,
        FRAMEWORK_OUTCOME_HANDOFF_BLOCKER_CODES.KNOWLEDGE_CONTEXT_MISSING,
        FRAMEWORK_OUTCOME_HANDOFF_BLOCKER_CODES.KNOWLEDGE_CONTEXT_BLOCKED,
      ]
      if (knowledgeBoundaryCodes.includes(code)) return packBlockers.length === 0
      return true
    })
    .map((blocker) => ({
      code: normalizeToken(blocker?.code || 'FRAMEWORK_OUTCOME_HANDOFF_BLOCKED'),
      source: 'FRAMEWORK_OUTCOME_HANDOFF',
      message: normalizeText(blocker?.message) || 'The governed Framework-to-Outcome handoff is blocking Outcome Studio.',
    }))
  const blockers = [
    ...(sourceOutputBlocker ? [sourceOutputBlocker] : []),
    ...packBlockers,
    ...handoffBlockers,
  ]
  const hasPackBlockers = packBlockers.length > 0
  const hasHandoffBlockers = handoffBlockers.length > 0
  const summary = !sourceOutput
    ? 'Outcome Studio requires a current governed Framework Runtime handoff before sessions can start.'
    : hasHandoffBlockers
        ? 'Outcome Studio requires a current governed Framework-to-Outcome handoff before sessions can start.'
      : hasPackBlockers
        ? 'Outcome Studio requires active Outcome Studio knowledge pack bindings before sessions can start.'
        : 'Outcome Studio is ready to start a governed reasoning session.'
  const handoffSafe = frameworkHandoff?.customerSafe || {
    status: FRAMEWORK_OUTCOME_HANDOFF_STATUSES.BLOCKED,
    contractVersion: '',
    currentness: 'BLOCKED',
    gapCount: 0,
    contradictionWarningCount: 0,
    blockerCount: 1,
    blockedBoundary: 'FRAMEWORK_OUTCOME_HANDOFF_BLOCKED',
    nextAction: 'Resolve the governed Framework-to-Outcome handoff boundary before starting Outcome Studio.',
  }
  const reasoningBoundary = buildReasoningBoundarySummary(frameworkHandoff?.intermediateReasoning)

  return {
    state: blockers.length > 0
      ? OUTCOME_STUDIO_READINESS_STATES.BLOCKED
      : OUTCOME_STUDIO_READINESS_STATES.READY,
    canStartSession: blockers.length === 0,
    canReason: blockers.length === 0,
    summary,
    customerSummary: hasHandoffBlockers
      ? 'Outcome Studio is blocked by a governed Framework-to-Outcome handoff boundary.'
      : '',
    nextAction: blockers.length > 0
      ? handoffSafe.nextAction || 'Resolve the Outcome Studio readiness blockers before starting a session.'
      : '',
    blockers,
    warnings: [],
    frameworkHandoff: {
      ...handoffSafe,
      ...(reasoningBoundary ? { reasoningBoundary } : {}),
    },
    outputLab: {
      state: normalizeToken(outputLabReadiness.state || 'UNKNOWN'),
      canGenerate: outputLabReadiness.canGenerate === true,
      summary: normalizeText(outputLabReadiness.summary),
      compatibilityBlockers: outputLabBlockers,
      compatibilityWarnings: outputLabWarnings,
    },
    knowledgePacks: {
      status: packBinding.status,
      mode: packBinding.mode,
      resolutionSource: normalizeToken(packBinding.resolutionSource),
      policyKey: normalizeText(packBinding.policyKey),
      policyVersion: normalizeText(packBinding.policyVersion),
      activeCount: Number(packBinding.resolution?.activeCount ?? 0),
      resolvedCount: Number(
        packBinding.resolution?.resolvedCount
          ?? (Array.isArray(packBinding.activePacks) ? packBinding.activePacks.length : 0),
      ),
      requiredCount: Number(
        packBinding.resolution?.requiredCount
          ?? (Array.isArray(packBinding.requiredPacks) ? packBinding.requiredPacks.length : 0),
      ),
      optionalCount: Number(packBinding.resolution?.optionalCount ?? 0),
      validationCount: Number(packBinding.resolution?.validationCount ?? 0),
      blockedCount: Number(packBinding.resolution?.blockedCount ?? 0),
      sourceOnlyCount: 0,
    },
  }
}

const buildTruthBinding = ({
  readiness,
  sourceOutput,
  truthQuality,
  frameworkHandoff = null,
}) => {
  const sourceSnapshot = sourceOutput?.sourceSnapshot || {}
  const quality = truthQuality?.quality || {}
  const confidence = quality.confidence || {}
  const sourceDiversity = quality.sourceDiversity || {}
  const coverage = quality.coverage || {}
  const contradictionRisk = quality.contradictionRisk || {}
  const graph = truthQuality?.graph
    ? {
        graphVersion: normalizeText(truthQuality.graph.graphVersion),
        graphHash: normalizeText(truthQuality.graph.graphHash),
        evaluatedAt: normalizeText(truthQuality.graph.evaluatedAt),
      }
    : {
        graphVersion: normalizeText(readiness?.graph?.graphVersion),
        graphHash: normalizeText(readiness?.graph?.graphHash),
        evaluatedAt: '',
      }
  const certification = truthQuality?.certification ? cloneValue(truthQuality.certification) : null
  const handoffReady = [
    FRAMEWORK_OUTCOME_HANDOFF_STATUSES.READY,
    FRAMEWORK_OUTCOME_HANDOFF_STATUSES.READY_WITH_GAPS,
  ].includes(normalizeToken(frameworkHandoff?.status))
  const evidence = {
    runtimeInstanceId: normalizeText(truthQuality?.runtimeInstanceId),
    runtimeInstanceKey: normalizeText(truthQuality?.runtimeInstanceKey),
    certificationLevel: normalizeToken(certification?.level),
    certificationLabel: normalizeText(certification?.label),
    qualityBand: normalizeToken(truthQuality?.quality?.qualityBand),
    acceptedTruthCount: Number(confidence.acceptedTruthCount || 0),
    evidenceCount: Number(confidence.acceptedEvidenceCount || 0),
    sourceCount: Number(sourceDiversity.sourceRecordCount || 0),
    coverageScore: Number(coverage.score || 0),
    confidenceScore: Number(confidence.score || 0),
    sourceDiversityScore: Number(sourceDiversity.score || 0),
    confidenceBand: normalizeToken(confidence.band),
    sourceDiversityBand: normalizeToken(sourceDiversity.band),
    contradictionCount: Number(contradictionRisk.count || 0),
    unresolvedContradictionCount: Number(contradictionRisk.unresolvedCount || 0),
    contradictionRisk: normalizeToken(contradictionRisk.level),
    sourceOutputAssetId: normalizeText(sourceOutput?.outputAssetId),
    sourceOutputTypeKey: normalizeToken(sourceOutput?.outputTypeKey),
    sourceType: normalizeToken(sourceOutput?.sourceType),
    handoffHash: normalizeText(sourceOutput?.sourceHandoff?.handoffHash),
    publishSnapshotId: normalizeText(sourceSnapshot.publishSnapshotId),
    publishSnapshotHash: normalizeText(sourceSnapshot.publishSnapshotHash),
    lockSnapshotId: normalizeText(sourceSnapshot.lockSnapshotId),
    lockSnapshotHash: normalizeText(sourceSnapshot.lockSnapshotHash),
    replayAnchorId: normalizeText(sourceSnapshot.replayAnchorId),
    replayAnchorHash: normalizeText(sourceSnapshot.replayAnchorHash),
    graphVersion: normalizeText(graph.graphVersion || sourceSnapshot.graphVersion),
    graphHash: normalizeText(graph.graphHash || sourceSnapshot.graphHash),
    evaluatedAt: normalizeText(graph.evaluatedAt),
    frameworkHandoff: {
      contractVersion: normalizeText(frameworkHandoff?.contractVersion),
      status: normalizeToken(frameworkHandoff?.status),
      currentness: normalizeToken(frameworkHandoff?.currentness?.status || frameworkHandoff?.customerSafe?.currentness),
      handoffHash: normalizeText(frameworkHandoff?.currentness?.handoffHash),
    },
  }
  const missingEvidence = [
    ['sourceOutputAssetId', 'Source output asset'],
    ['certificationLevel', 'Truth certification'],
    ['publishSnapshotId', 'Publish snapshot'],
    ['lockSnapshotId', 'Lock snapshot'],
    ['replayAnchorId', 'Replay anchor'],
    ['graphHash', 'Intelligence graph hash'],
    ...(!handoffReady ? [['frameworkHandoff', 'Framework-to-Outcome handoff']] : []),
  ]
    .filter(([key]) => !evidence[key])
    .map(([key, label]) => ({
      key,
      label,
    }))
  const status = missingEvidence.length === 0
    ? OUTCOME_STUDIO_BINDING_STATUSES.PROJECTED
    : OUTCOME_STUDIO_BINDING_STATUSES.BLOCKED

  return {
    status,
    mode: 'CERTIFIED_RUNTIME_TRUTH',
    runtimeInstanceId: evidence.runtimeInstanceId,
    runtimeInstanceKey: evidence.runtimeInstanceKey,
    certification,
    qualityBand: evidence.qualityBand,
    graph,
    truthSignature: {
      status,
      mode: 'PROJECTED_FROM_RUNTIME_EVIDENCE',
      persistence: 'NOT_PERSISTED',
      currentness: sourceOutput?.stale === true ? 'OUT_OF_DATE' : status === OUTCOME_STUDIO_BINDING_STATUSES.PROJECTED ? 'CURRENT' : 'BLOCKED',
      evidence,
      missingEvidence,
    },
    sourceOutput,
  }
}

const buildSafetyGate = ({
  code,
  label,
  passed,
  message,
  blockerReason = '',
}) => ({
  code,
  label,
  status: passed
    ? OUTCOME_STUDIO_SAFETY_GATE_STATUSES.PASSED
    : OUTCOME_STUDIO_SAFETY_GATE_STATUSES.BLOCKED,
  message,
  ...(passed || !blockerReason ? {} : { blockerReason }),
})

const buildSafetyGates = ({
  packBinding,
  readiness,
  sourceOutput,
  truthBinding,
  knowledgeContext,
  deliverableCount = 0,
  compositionCheck = null,
}) => {
  const activeCount = Array.isArray(packBinding?.activePacks) ? packBinding.activePacks.length : 0
  const requiredCount = Array.isArray(packBinding?.requiredPacks) ? packBinding.requiredPacks.length : 0
  const sourceOutputBound = Boolean(sourceOutput?.outputAssetId)
  const sourceIsFrameworkHandoff = sourceOutput?.sourceType === FRAMEWORK_HANDOFF_SOURCE_TYPE
  const truthSignatureBound =
    truthBinding?.truthSignature?.status === OUTCOME_STUDIO_BINDING_STATUSES.PROJECTED
  const knowledgePacksBound =
    packBinding?.status === OUTCOME_STUDIO_BINDING_STATUSES.PROJECTED
    && requiredCount > 0
    && activeCount >= requiredCount
  const promptPersistenceReady = readiness?.canStartSession === true
  // A resolved metadata contract does not prove executable composition content.
  const compositionReady = compositionCheck?.passed === true
    && knowledgeContext?.available === true
    && deliverableCount > 0
  const responseGenerationAvailable =
    sourceOutputBound
    && truthSignatureBound
    && knowledgePacksBound
    && promptPersistenceReady
    && compositionReady

  const gates = [
    buildSafetyGate({
      code: OUTCOME_STUDIO_SAFETY_GATE_CODES.SOURCE_OUTPUT_BOUND,
      label: 'Source Output Binding',
      passed: sourceOutputBound,
      message: sourceOutputBound
        ? sourceIsFrameworkHandoff
          ? 'The locked Framework Runtime handoff is bound as the governed source context.'
          : 'A retained governed source asset is bound for compatibility.'
        : 'A current governed Framework Runtime handoff is required before Outcome Studio can start.',
      blockerReason: OUTCOME_STUDIO_BLOCKER_CODES.SOURCE_OUTPUT_MISSING,
    }),
    buildSafetyGate({
      code: OUTCOME_STUDIO_SAFETY_GATE_CODES.TRUTH_SIGNATURE_BOUND,
      label: 'Truth Signature Binding',
      passed: truthSignatureBound,
      message: truthSignatureBound
        ? 'Certified Runtime Truth can be bound to the session.'
        : 'Certified Runtime Truth evidence is incomplete and must be bound before generation.',
      blockerReason: 'TRUTH_SIGNATURE_BINDING_MISSING',
    }),
    buildSafetyGate({
      code: OUTCOME_STUDIO_SAFETY_GATE_CODES.KNOWLEDGE_PACKS_BOUND,
      label: 'Knowledge Pack Binding',
      passed: knowledgePacksBound,
      message: knowledgePacksBound
        ? 'All required Outcome Studio knowledge packs are active for runtime binding.'
        : 'All required Outcome Studio knowledge packs must be active before runtime reasoning.',
      blockerReason: OUTCOME_STUDIO_BLOCKER_CODES.KNOWLEDGE_PACK_BINDING_MISSING,
    }),
    buildSafetyGate({
      code: OUTCOME_STUDIO_SAFETY_GATE_CODES.PROMPT_PERSISTENCE_READY,
      label: 'Prompt Persistence',
      passed: promptPersistenceReady,
      message: promptPersistenceReady
        ? 'Customer prompts can be persisted against an active governed session.'
        : 'Prompt persistence remains blocked until the session readiness gate passes.',
      blockerReason: OUTCOME_STUDIO_ERROR_REASONS.OUTCOME_SESSION_BLOCKED,
    }),
    buildSafetyGate({
      code: OUTCOME_STUDIO_SAFETY_GATE_CODES.RESPONSE_GENERATION_ENGINE,
      label: 'Response Generation Engine',
      passed: responseGenerationAvailable,
      message: responseGenerationAvailable
        ? 'Governed response generation can run for active current sessions.'
        : compositionCheck?.message || (!compositionReady
          ? 'Knowledge Pack metadata does not yet establish executable composition readiness.'
          : 'Assistant response generation is blocked until source, truth, knowledge-pack, and session gates pass.'),
      blockerReason: compositionCheck?.reason || (!compositionReady ? 'COMPOSITION_READINESS_PENDING' : 'PRE_GENERATION_GATES_BLOCKED'),
    }),
  ]
  const passedCount = gates.filter((gate) => gate.status === OUTCOME_STUDIO_SAFETY_GATE_STATUSES.PASSED).length

  return {
    status: passedCount === gates.length
      ? OUTCOME_STUDIO_SAFETY_GATE_STATUSES.PASSED
      : OUTCOME_STUDIO_SAFETY_GATE_STATUSES.BLOCKED,
    mode: 'PRE_GENERATION_READINESS',
    responseGenerationAvailable,
    passedCount,
    blockedCount: gates.length - passedCount,
    totalCount: gates.length,
    summary: responseGenerationAvailable
      ? 'All Outcome Studio safety gates are passed.'
      : 'Outcome Studio can preserve governed prompts when session readiness passes, but response generation remains blocked until all pre-generation gates pass.',
    gates,
  }
}

const buildConversationState = (readiness) => ({
  enabled: readiness.canStartSession === true,
  disabledReason: readiness.canStartSession
    ? ''
    : readiness.summary || 'Outcome Studio sessions are not available.',
  promptMaxLength: 2000,
  allowedActions: [],
})

const resolveRequestPlanEvidenceCompositionCheck = async ({ activeSession, runtimeScope, selectedTarget, scopes, deps = {} }) => {
  const binding = activeSession?.requestPlan
  if (!binding) return null
  const blocked = (reason, clarification = null) => ({ passed: false, reason,
    message: clarification?.questions?.[0]?.question || 'Re-resolve the confirmed request against current governed evidence before drafting.',
    ...(clarification ? { clarification } : {}) })
  try {
    if (!binding.requestId || !binding.planId || !binding.planFingerprint
      || ['tenantId', 'customerId', 'runtimeInstanceId'].some((key) => !runtimeScope?.[key])) return blocked('EVIDENCE_TO_MEANING_PLAN_SCOPE_INVALID')
    const filter = { ...Object.fromEntries(['tenantId', 'customerId', 'runtimeInstanceId'].map((key) => [key, runtimeScope[key]])),
      requestId: binding.requestId, planId: binding.planId, planFingerprint: binding.planFingerprint }
    const plan = await (deps.findPlan || ((query) => OutcomeKnowledgeCompositionPlan.findOne(query).lean()))(filter)
    if (!plan) return blocked('EVIDENCE_TO_MEANING_PLAN_NOT_CURRENT')
    const contract = readRuntimeEvidenceToMeaningContract(plan, { required: false })
    if (contract?.contractVersion !== 'evidence-to-draft.v2') return null
    if (['tenantId', 'customerId', 'runtimeInstanceId'].some((key) => toIdString(plan[key]) !== toIdString(runtimeScope[key]))
      || plan.requestId !== binding.requestId || plan.planId !== binding.planId || plan.planFingerprint !== binding.planFingerprint) return blocked('EVIDENCE_TO_MEANING_PLAN_SCOPE_INVALID')
    ;(deps.assertPlan || assertOutcomeKnowledgeCompositionPlanIntegrity)(plan)
    const latestFilter = { ...filter }; delete latestFilter.planId; delete latestFilter.planFingerprint
    const latest = await (deps.findLatestPlan || ((query) => OutcomeKnowledgeCompositionPlan.findOne(query).sort({ planVersion: -1, createdAt: -1 }).lean()))(latestFilter)
    if (!latest || latest.planId !== plan.planId || latest.planFingerprint !== plan.planFingerprint) return blocked('EVIDENCE_TO_MEANING_PLAN_NOT_CURRENT')
    if (hashEvidenceToMeaningValue(contract.inputs.selectedTarget?.receipt) !== hashEvidenceToMeaningValue(selectedTarget)) return blocked('EVIDENCE_TO_MEANING_OUTPUT_CONTRACT_CHANGED')
    await assertRuntimeEvidenceToMeaningReady({ plan, scopes, deps })
    return { passed: true, reason: 'EVIDENCE_TO_DRAFT_READY', contractHash: contract.contractHash }
  } catch (failure) {
    return blocked('EVIDENCE_TO_MEANING_CLARIFICATION_REQUIRED', failure.details?.clarification)
  }
}

const buildDraftProviderCompositionCheck = ({ engineEnabled, provider }) => !engineEnabled
  ? { passed: false, reason: 'DRAFTING_ENGINE_DISABLED', message: 'Draft generation is blocked because the governed drafting engine is disabled.' }
  : provider.configured
    ? { passed: true }
    : { passed: false, reason: provider.reason, message: provider.reason === 'PRODUCTION_NOT_AUTHORIZED'
      ? 'Draft generation is blocked because live drafting is not authorized in this environment.'
      : provider.reason === 'PROVIDER_DISABLED'
        ? 'Draft generation is blocked because the drafting provider is disabled.'
        : 'Draft generation is blocked because the drafting provider configuration is incomplete.' }

const buildOutcomeStudioProjection = async ({
  assets = [],
  outputLab,
  packBinding: packBindingOverride = null,
  sessions = [],
  truthQuality = null,
  sourceOutputAssetId = '',
  requestedOutputTypeKey: requestedOutputTypeKeyOverride = '',
  scopes,
}) => {
  const sourceOutputAsset = sanitizeSourceOutputAsset({
    asset: selectSourceOutputAsset(
      Array.isArray(outputLab?.assets) ? outputLab.assets : [],
      sourceOutputAssetId,
    ),
    readiness: outputLab?.readiness || {},
  })
  const packBinding = packBindingOverride || (await resolveOutcomeStudioKnowledgePackBinding({
    query: outputLab?.runtimeScope || {},
  })).binding
  const deliverables = projectOutcomeStudioDeliverableDiscovery(packBinding)
  const activeSession = sessions.find((session) => session.status === 'ACTIVE')
  const requestedOutputTypeKey = normalizeCapabilityKey(
    requestedOutputTypeKeyOverride
      || activeSession?.requestedOutputTypeKey
      || '',
  )
  // Framework knowledge may still expose a candidate context before a
  // customer request is confirmed. Keep that context available for handoff
  // diagnostics, but do not use it as the session/output contract.
  const handoffOutputTypeKey = requestedOutputTypeKey || normalizeCapabilityKey(deliverables.available?.[0]?.key)
  const sourceDeliverable = deliverables.available?.find((deliverable) =>
    normalizeCapabilityKey(deliverable.key) === handoffOutputTypeKey,
  )
  const handoffResolution = await getRuntimeStateOutcomeHandoffReadiness({
    runtimeInstanceId: outputLab?.runtimeScope?.runtimeInstanceId,
    scopes,
    packBinding,
    requestedOutputTypeKey: handoffOutputTypeKey,
    outputContractState: activeSession ? 'CONFIRMED' : 'UNSELECTED_CONTEXT',
  })
  const frameworkHandoff = handoffResolution.handoff
  const frameworkHandoffSourceOutput = buildFrameworkHandoffSourceOutput({
    handoff: frameworkHandoff,
    outputTypeKey: requestedOutputTypeKey,
    outputTypeLabel: sourceDeliverable?.label,
  })
  const sourceOutput = sourceOutputAssetId
    ? sourceOutputAsset || frameworkHandoffSourceOutput
    : frameworkHandoffSourceOutput || sourceOutputAsset
  const readiness = buildReadiness({
    outputLab,
    packBinding,
    sourceOutput,
    frameworkHandoff,
  })
  const truthBinding = buildTruthBinding({
    readiness: outputLab?.readiness || {},
    sourceOutput,
    truthQuality,
    frameworkHandoff,
  })
  let compositionCheck = null
  const receipt = activeSession?.clarificationReceipt
  if (readiness.canStartSession && receipt?.status === 'PASSED'
    && receipt.requestId === activeSession.requestId
    && activeSession.informationStatus?.currentness === 'CURRENT') {
    try {
      const resolved = await resolveOutcomeStudioKnowledgeContext({
        query: { ...outputLab.runtimeScope, requestedOutputTypeKey },
      })
      const handoffContext = frameworkHandoff?.knowledgeResolution?.context || {}
      // contextId includes resolvedAt; compare the governed identities, not read timestamps.
      if (resolved.context?.available !== true
        || resolved.context.outputType?.key !== handoffContext.outputTypeKey
        || resolved.context.outputSchema?.key !== handoffContext.outputSchemaKey
        || (resolved.context.style?.key || '') !== handoffContext.styleKey
        || JSON.stringify([...(resolved.context.lineage?.contentHashes || [])].sort())
          !== JSON.stringify([...(handoffContext.contentHashes || [])].sort())) {
        throw Object.assign(new Error('Knowledge context changed.'), { reason: 'LIVE_COMPOSITION_KNOWLEDGE_CONTEXT_BLOCKED' })
      }
      completeOutputContractResolution({
        binding: resolved.reasoningBinding,
        context: resolved.context,
        frameworkKey: outputLab.runtimeScope.frameworkKey,
        frameworkVersion: outputLab.runtimeScope.packageVersion,
        resolution: activeSession.outputContract,
      })
      const compositionInputs = await resolveOutcomeStudioCompositionInputs({
        binding: resolved.reasoningBinding,
        knowledgeContext: resolved.context,
        requestedOutputTypeKey,
        requestedFormat: normalizeToken(activeSession.outputContract?.format?.format
          || activeSession.outputContract?.formatKey || activeSession.outputContract?.outputFormat),
        frameworkHandoff,
      })
      const evidenceReadiness = frameworkHandoff?.evidenceReadiness
        || frameworkHandoff?.customerSafe?.evidenceReadiness
        || {}
      const selectedTarget = activeSession.requestPlan ? projectOutcomeSelectedTargetBinding({ contract: {
        outputType: { ...compositionInputs.outputType, actualContentHash: compositionInputs.outputType.contentHash },
        schema: { ...compositionInputs.schema, actualContentHash: compositionInputs.schema.contentHash },
        schemaProjection: compositionInputs.schemaProjection } }).receipt : null
      const requestCompositionCheck = await resolveRequestPlanEvidenceCompositionCheck({
        activeSession, runtimeScope: outputLab.runtimeScope, selectedTarget, scopes })
      if (requestCompositionCheck?.passed === false) {
        compositionCheck = requestCompositionCheck
      } else if (!requestCompositionCheck && Number(evidenceReadiness.unresolvedContradictionCount || 0) > 0) {
        compositionCheck = {
          passed: false,
          reason: 'COMPOSITION_CONTRADICTION_UNRESOLVED',
          message: `Draft generation is blocked because ${Number(evidenceReadiness.unresolvedContradictionCount)} governed evidence contradiction candidates require review.`,
        }
      } else {
        const provider = buildOutcomeStudioProviderRuntime().status
        compositionCheck = buildDraftProviderCompositionCheck({ engineEnabled: isOutcomeStudioGrrEnabled(), provider })
      }
    } catch (error) {
      const reason = normalizeToken(error.reason || error.code)
      compositionCheck = {
        passed: false,
        reason: reason.startsWith('LIVE_COMPOSITION_') || reason.startsWith('COMPOSITION_')
          ? reason
          : 'COMPOSITION_READINESS_CHECK_FAILED',
        message: reason.startsWith('LIVE_COMPOSITION_') || reason.startsWith('COMPOSITION_')
          ? `Draft generation is blocked: ${reason.replace(/^LIVE_COMPOSITION_/, '').toLowerCase().replaceAll('_', ' ')}${normalizeText(error.details?.packKey) ? ` (${normalizeText(error.details.packKey)})` : ''}.`
          : 'Draft generation is blocked because executable Knowledge Pack content could not be checked.',
      }
    }
  }
  const safetyGates = buildSafetyGates({
    packBinding,
    readiness,
    sourceOutput,
    truthBinding,
    knowledgeContext: frameworkHandoff?.knowledgeResolution?.context,
    deliverableCount: deliverables.availableCount,
    compositionCheck,
  })
  const readinessWithSafetyGates = {
    ...readiness,
    canStartSession: readiness.canStartSession === true && deliverables.availableCount > 0,
    canReason: readiness.canStartSession === true
      && deliverables.availableCount > 0
      && safetyGates.responseGenerationAvailable === true,
    summary: deliverables.availableCount === 0
      ? 'Outcome Studio requires an available deliverable before a session can start.'
      : readiness.canStartSession === true && safetyGates.responseGenerationAvailable !== true
        ? 'Outcome Studio can start governed sessions; response generation remains blocked until all pre-generation gates pass.'
        : readiness.summary,
    safetyGates: {
      status: safetyGates.status,
      mode: safetyGates.mode,
      responseGenerationAvailable: safetyGates.responseGenerationAvailable,
      passedCount: safetyGates.passedCount,
      blockedCount: safetyGates.blockedCount,
      totalCount: safetyGates.totalCount,
    },
  }

  return {
    contractVersion: OUTCOME_STUDIO_CONTRACT_VERSION,
    phase: OUTCOME_STUDIO_PHASE,
    runtimeContext: {
      runtimeInstanceKey: normalizeText(outputLab?.runtimeScope?.runtimeInstanceKey),
      runtimeType: normalizeToken(outputLab?.runtimeScope?.runtimeType),
      frameworkKey: normalizeToken(outputLab?.runtimeScope?.frameworkKey),
      packageKey: normalizeText(outputLab?.runtimeScope?.packageKey),
      packageVersion: normalizeText(outputLab?.runtimeScope?.packageVersion),
      projectId: normalizeText(outputLab?.runtimeScope?.projectId),
      outcomeId: normalizeText(outputLab?.runtimeScope?.outcomeId),
    },
    readiness: readinessWithSafetyGates,
    frameworkHandoff,
    truthBinding,
    packBinding,
    deliverables,
    safetyGates,
    conversation: buildConversationState(readinessWithSafetyGates),
    sourceOutputs: sourceOutput ? [sourceOutput] : [],
    sessions,
    assets,
  }
}

const CUSTOMER_SAFETY_GATE_PRESENTATION = Object.freeze({
  [OUTCOME_STUDIO_SAFETY_GATE_CODES.SOURCE_OUTPUT_BOUND]: {
    label: 'Source information',
    passed: 'A source deliverable is available for this session.',
    blocked: 'A source deliverable is required before a session can start.',
  },
  [OUTCOME_STUDIO_SAFETY_GATE_CODES.TRUTH_SIGNATURE_BOUND]: {
    label: 'Verified information',
    passed: 'Current verified business information is available.',
    blocked: 'Current verified business information is required before drafting can start.',
  },
  [OUTCOME_STUDIO_SAFETY_GATE_CODES.KNOWLEDGE_PACKS_BOUND]: {
    label: 'Business guidance',
    passed: 'The relevant business guidance is available.',
    blocked: 'Required business guidance is not yet available.',
  },
  [OUTCOME_STUDIO_SAFETY_GATE_CODES.PROMPT_PERSISTENCE_READY]: {
    label: 'Request history',
    passed: 'Your requests can be retained in this session.',
    blocked: 'Request history is unavailable until the session is ready.',
  },
  [OUTCOME_STUDIO_SAFETY_GATE_CODES.RESPONSE_GENERATION_ENGINE]: {
    label: 'Drafting service',
    passed: 'Draft generation is available.',
    blocked: 'Draft generation is not currently available.',
  },
})

const buildCustomerSafetyGates = (safetyGates = {}) => ({
  status: normalizeToken(safetyGates.status || 'UNKNOWN'),
  responseGenerationAvailable: safetyGates.responseGenerationAvailable === true,
  passedCount: Number(safetyGates.passedCount || 0),
  blockedCount: Number(safetyGates.blockedCount || 0),
  totalCount: Number(safetyGates.totalCount || 0),
  gates: Array.isArray(safetyGates.gates)
    ? safetyGates.gates.map((gate, index) => {
        const presentation = CUSTOMER_SAFETY_GATE_PRESENTATION[normalizeToken(gate.code)] || {
          label: 'Readiness check',
          passed: 'This readiness check passed.',
          blocked: 'This readiness check requires attention.',
        }
        const passed = normalizeToken(gate.status) === OUTCOME_STUDIO_SAFETY_GATE_STATUSES.PASSED
        return {
          key: `check-${index + 1}`,
          label: presentation.label,
          status: passed ? OUTCOME_STUDIO_SAFETY_GATE_STATUSES.PASSED : OUTCOME_STUDIO_SAFETY_GATE_STATUSES.BLOCKED,
          message: passed
            ? presentation.passed
            : normalizeToken(gate.blockerReason) === 'COMPOSITION_READINESS_PENDING'
              ? 'Draft generation is blocked because executable Knowledge Pack composition has not been established; resolved metadata alone is insufficient.'
              : normalizeToken(gate.blockerReason) === 'PRE_GENERATION_GATES_BLOCKED'
                ? 'Draft generation is blocked until the source information, verified information, business guidance and session checks pass.'
                : normalizeToken(gate.code) === OUTCOME_STUDIO_SAFETY_GATE_CODES.RESPONSE_GENERATION_ENGINE
                  ? gate.message
                  : presentation.blocked,
        }
      })
    : [],
})

const CUSTOMER_GOVERNANCE_EVIDENCE_VERSION = 'outcome-studio.governance-evidence.v1'
const CUSTOMER_GOVERNANCE_EVIDENCE_NOTICE =
  'A tick means the named runtime boundary passed for this exact asset version. Resolved or recorded bindings alone do not count as execution; missing historical receipts remain not recorded.'

const CUSTOMER_GOVERNANCE_STAGE_PACK_SOURCES = Object.freeze({
  CLARIFICATION: [
    ['preValidationPacks', 'Pre-validation'],
    ['providerContextPacks', 'Provider context'],
    ['sourceDocumentPacks', 'Source document context'],
  ],
  GUARDRAILS: [
    ['requiredPacks', 'Required business guidance'],
    ['systemOnlyPacks', 'System guardrails'],
  ],
  VALIDATION: [
    ['validationPacks', 'Validation'],
    ['postValidationPacks', 'Post-validation'],
  ],
  OUTCOME_READINESS: [
    ['activePacks', 'Active Outcome Studio binding'],
    ['lineageCertificationPacks', 'Lineage & certification'],
    ['postValidationPacks', 'Post-validation'],
  ],
})

const buildCustomerGovernancePack = ({
  assignmentStatus = 'STAGE_ASSIGNED',
  evidenceLabel = 'Resolved for this stage',
  evidenceStatus = 'RESOLVED',
  pack = {},
  role = '',
  roles = [],
  executionEvidence = null,
} = {}) => {
  const safePack = sanitizeKnowledgePackActivation(pack)
  const receipt = executionEvidence?.packs?.find((candidate) =>
    candidate.versionId === safePack.versionId
      && candidate.contentHash === safePack.contentHash)
  const boundary = sanitizeExecutionEvidenceBoundary(
    receipt?.boundary || resolveKnowledgePackBoundary(safePack),
  )
  const receiptType = sanitizeExecutionEvidenceReceiptType(
    receipt?.receiptType || resolveKnowledgePackReceiptType(safePack),
  )
  return {
    packKey: safePack.packKey,
    label: safePack.label || safePack.packKey,
    packType: safePack.packType,
    packCategory: safePack.packCategory,
    knowledgeLayer: safePack.knowledgeLayer,
    capabilityKey: safePack.capabilityKey,
    semanticVersion: safePack.semanticVersion,
    schemaVersion: safePack.schemaVersion,
    versionId: safePack.versionId,
    status: safePack.status,
    contentHash: safePack.contentHash,
    activatedAt: safePack.activatedAt,
    role: role || roles[0] || '',
    roles: Array.from(new Set([role, ...roles].filter(Boolean))),
    assignmentStatus,
    evidenceStatus,
    evidenceLabel,
    executionStatus: receipt?.status || 'NOT_RECORDED',
    boundary,
    receiptType,
    receiptContractVersion: normalizeText(receipt?.contractVersion),
    receiptKey: normalizeText(receipt?.receiptKey),
    validatorKey: normalizeText(receipt?.validatorKey).toLowerCase(),
    result: normalizeToken(receipt?.result),
    evidenceReference: normalizeText(receipt?.evidenceReference),
    receiptStatus: receipt?.status || 'NOT_RECORDED',
    executionChecks: Array.isArray(receipt?.checks) ? receipt.checks : [],
    projectedEntryCount: Number(receipt?.projectedEntryCount || 0),
    safeCandidateEntryCount: Number(receipt?.safeCandidateEntryCount || 0),
    suppliedEntryCount: Number(receipt?.suppliedEntryCount || 0),
    suppliedCategories: Array.isArray(receipt?.suppliedCategories) ? receipt.suppliedCategories : [],
    sharedContribution: receipt?.sharedContribution === true,
    projectionDisposition: receipt?.projectionDisposition || 'NOT_RECORDED',
    admissionDisposition: receipt?.admissionDisposition || 'NOT_RECORDED',
  }
}

const buildCustomerGovernanceStagePacks = ({
  evidenceLabel,
  evidenceStatus,
  knowledgePackBinding = {},
  stageKey,
  executionEvidence = null,
} = {}) => {
  const packsByIdentity = new Map()
  const addPacks = (packs, role) => {
    if (!Array.isArray(packs)) return
    packs.forEach((pack) => {
      const safePack = sanitizeKnowledgePackActivation(pack)
      if (!safePack.packKey && !safePack.versionId && !safePack.activationId) return
      const identity = [safePack.packKey, safePack.versionId, safePack.activationId].filter(Boolean).join(':')
      const existing = packsByIdentity.get(identity)
      if (existing) {
        existing.roles = Array.from(new Set([...existing.roles, role].filter(Boolean)))
        return
      }
      packsByIdentity.set(identity, {
        pack: safePack,
        roles: role ? [role] : [],
        assignmentStatus: 'STAGE_ASSIGNED',
      })
    })
  }

  ;(CUSTOMER_GOVERNANCE_STAGE_PACK_SOURCES[stageKey] || []).forEach(([sourceKey, role]) => {
    addPacks(knowledgePackBinding[sourceKey], role)
  })

  const activePacks = Array.isArray(knowledgePackBinding.activePacks)
    ? knowledgePackBinding.activePacks
    : []
  const stageBoundaryMap = {
    CLARIFICATION: new Set([
      KNOWLEDGE_PACK_BOUNDARIES.GENERATION_CONTEXT,
      KNOWLEDGE_PACK_BOUNDARIES.PRE_GENERATION_VALIDATION,
    ]),
    GUARDRAILS: new Set([KNOWLEDGE_PACK_BOUNDARIES.PRE_GENERATION_VALIDATION]),
    VALIDATION: new Set([KNOWLEDGE_PACK_BOUNDARIES.POST_GENERATION_VALIDATION]),
    OUTCOME_READINESS: new Set(Object.values(KNOWLEDGE_PACK_BOUNDARIES)),
  }
  const boundaryLabels = {
    [KNOWLEDGE_PACK_BOUNDARIES.GENERATION_CONTEXT]: 'Generation context',
    [KNOWLEDGE_PACK_BOUNDARIES.PRE_GENERATION_VALIDATION]: 'Pre-generation validation',
    [KNOWLEDGE_PACK_BOUNDARIES.POST_GENERATION_VALIDATION]: 'Post-generation validation',
    [KNOWLEDGE_PACK_BOUNDARIES.LINEAGE_CERTIFICATION]: 'Lineage and certification',
  }
  const allowedBoundaries = stageBoundaryMap[stageKey] || new Set()
  activePacks.forEach((pack) => {
    const boundary = resolveKnowledgePackBoundary(pack)
    if (allowedBoundaries.has(boundary)) addPacks([pack], boundaryLabels[boundary])
  })

  const stageAssigned = packsByIdentity.size > 0
  if (!stageAssigned && Array.isArray(knowledgePackBinding.activePacks)) {
    addPacks(knowledgePackBinding.activePacks, 'Active binding; stage assignment not recorded')
    packsByIdentity.forEach((entry) => {
      entry.assignmentStatus = 'NOT_STAGE_TAGGED'
    })
  }

  return Array.from(packsByIdentity.values()).map((entry) => buildCustomerGovernancePack({
    assignmentStatus: entry.assignmentStatus,
    evidenceLabel,
    evidenceStatus,
    pack: entry.pack,
    roles: entry.roles,
    executionEvidence,
  }))
}

const buildCustomerGovernanceInput = ({ key, label, status = 'NOT_RECORDED', value = '' } = {}) => ({
  key,
  label,
  status: normalizeToken(status || 'NOT_RECORDED'),
  value: normalizeText(value),
})

const buildCustomerGovernanceEvidence = ({
  contextBindings = {},
  knowledgePackBinding = {},
  lineageSummary = {},
  recordId = '',
  recordType = 'READINESS',
  runtimeContext = {},
  safetyGates = {},
  sourceOutput = {},
  truthSignature = {},
  validationSummary = null,
} = {}) => {
  const normalizedRecordType = normalizeToken(recordType || 'READINESS')
  const persistedRecord = !['READINESS', ''].includes(normalizedRecordType)
  const bindingStatus = normalizeToken(knowledgePackBinding.status)
  const bindingAvailable = ['ACTIVE', 'BOUND', 'PROJECTED', 'READY', 'READY_WITH_GAPS'].includes(bindingStatus)
  const evidenceStatus = persistedRecord
    ? bindingAvailable ? 'RECORDED' : 'PARTIAL'
    : bindingAvailable ? 'RESOLVED' : 'UNAVAILABLE'
  const evidenceLabel = persistedRecord
    ? `Binding recorded on this ${normalizedRecordType.toLowerCase().replaceAll('_', ' ')}`
    : 'Resolved for this stage'
  const safeTruthSignature = sanitizePersistedTruthSignature(truthSignature || {})
  const safeSourceOutput = sanitizePersistedSourceOutput(sourceOutput || {})
  const safeSafetyGates = buildCustomerSafetyGates(safetyGates)
  const safeValidation = sanitizeOutcomePostValidationSnapshot(validationSummary)
  const safeLineage = buildOutcomeAssetLineageSummary(lineageSummary || {})
  const governedReasoning = contextBindings?.governedReasoning || {}
  const grrExecutionId = normalizeText(governedReasoning.executionId || safeLineage.grrExecutionId)
  const grrRuntimeArtifactId = normalizeText(governedReasoning.runtimeArtifactId || safeLineage.grrRuntimeArtifactId)
  const grrProviderMode = normalizeToken(governedReasoning.providerMode || safeLineage.grrProviderMode)
  const runtimeStateWriteStatus = normalizeToken(
    governedReasoning.runtimeStateWriteStatus || safeLineage.grrRuntimeStateWrites?.status,
  )
  const safeRuntimeContext = {
    runtimeInstanceKey: normalizeText(runtimeContext.runtimeInstanceKey),
    runtimeType: normalizeToken(runtimeContext.runtimeType),
    frameworkKey: normalizeToken(runtimeContext.frameworkKey),
    packageKey: normalizeText(runtimeContext.packageKey),
    packageVersion: normalizeText(runtimeContext.packageVersion),
    projectId: normalizeText(runtimeContext.projectId),
    outcomeId: normalizeText(runtimeContext.outcomeId),
  }
  const safeRecord = {
    type: normalizedRecordType,
    id: normalizeText(recordId),
    iterationId: normalizeText(runtimeContext.currentIterationId || runtimeContext.draftIterationId),
    versionNumber: Number(runtimeContext.versionNumber || 0),
  }
  const candidateExecutionEvidence = safeLineage.componentExecutionEvidence
  const approvalLineage = safeLineage.draftApproval || {}
  const evidenceVersionMatches = candidateExecutionEvidence
    && candidateExecutionEvidence.contractVersion === OUTCOME_EXECUTION_EVIDENCE_CONTRACT_VERSION
    && (
      (normalizedRecordType === 'DRAFT'
        && candidateExecutionEvidence.draftId === safeRecord.id
        && candidateExecutionEvidence.draftIterationId === safeRecord.iterationId
        && candidateExecutionEvidence.draftIterationNumber === safeRecord.versionNumber)
      || (normalizedRecordType === 'DRAFT_ITERATION'
        && candidateExecutionEvidence.draftIterationId === safeRecord.id
        && candidateExecutionEvidence.draftIterationNumber === safeRecord.versionNumber)
      || (normalizedRecordType === 'ASSET_VERSION'
        && approvalLineage.outcomeAssetVersionId === safeRecord.id
        && approvalLineage.draftId === candidateExecutionEvidence.draftId
        && approvalLineage.draftIterationId === candidateExecutionEvidence.draftIterationId
        && approvalLineage.draftIterationNumber === candidateExecutionEvidence.draftIterationNumber)
    )
  const executionEvidence = evidenceVersionMatches ? candidateExecutionEvidence : null
  const knowledgeResolution = {
    status: normalizeToken(knowledgePackBinding.status || knowledgePackBinding.resolution?.status),
    mode: normalizeText(knowledgePackBinding.mode),
    resolutionSource: normalizeToken(knowledgePackBinding.resolutionSource),
    policyKey: normalizeText(knowledgePackBinding.policyKey),
    policyVersion: normalizeText(
      knowledgePackBinding.policyVersion || knowledgePackBinding.resolution?.policyVersion,
    ),
    manifestId: normalizeText(knowledgePackBinding.manifestId),
    manifestKey: normalizeText(knowledgePackBinding.manifestKey),
    manifestVersion: normalizeText(knowledgePackBinding.manifestVersion),
    boundAt: normalizeDateValue(knowledgePackBinding.boundAt),
    activeCount: Number(knowledgePackBinding.activeCount || 0),
    requiredCount: Number(knowledgePackBinding.requiredCount || 0),
    resolvedCount: Number(knowledgePackBinding.resolvedCount || 0),
    lineage: {
      resolvedAt: normalizeDateValue(knowledgePackBinding.lineage?.resolvedAt),
      versionIds: Array.isArray(knowledgePackBinding.lineage?.versionIds)
        ? knowledgePackBinding.lineage.versionIds.map(normalizeText).filter(Boolean)
        : [],
      contentHashes: Array.isArray(knowledgePackBinding.lineage?.contentHashes)
        ? knowledgePackBinding.lineage.contentHashes.map(normalizeText).filter(Boolean)
        : [],
    },
  }
  const sourceValue = [safeSourceOutput.outputTypeLabel || safeSourceOutput.outputTypeKey, safeSourceOutput.outputAssetId]
    .filter(Boolean)
    .join(' · ')
  const truthValue = [safeTruthSignature.status, safeTruthSignature.currentness, safeTruthSignature.truthSignatureId]
    .filter(Boolean)
    .join(' · ')
  const runtimeValue = [safeRuntimeContext.runtimeType, safeRuntimeContext.frameworkKey, safeRuntimeContext.packageKey, safeRuntimeContext.packageVersion]
    .filter(Boolean)
    .join(' · ')
  const knowledgeValue = [knowledgeResolution.manifestKey, knowledgeResolution.manifestVersion]
    .filter(Boolean)
    .join(' · ')
  const knowledgeDisplayValue = knowledgeValue
    || (knowledgeResolution.status ? `Binding status ${knowledgeResolution.status}; manifest and policy not recorded.` : '')
  const commonInputs = [
    buildCustomerGovernanceInput({
      key: 'source-output',
      label: 'Source deliverable',
      status: safeSourceOutput.outputAssetId ? 'BOUND' : 'NOT_RECORDED',
      value: sourceValue || 'No governed source deliverable recorded.',
    }),
    buildCustomerGovernanceInput({
      key: 'truth-binding',
      label: 'Verified information',
      status: safeTruthSignature.currentness || safeTruthSignature.status || 'NOT_RECORDED',
      value: truthValue || 'No verified-information binding recorded.',
    }),
    buildCustomerGovernanceInput({
      key: 'runtime-context',
      label: 'Runtime context',
      status: runtimeValue ? 'RECORDED' : 'NOT_RECORDED',
      value: runtimeValue || 'Runtime context not recorded.',
    }),
    buildCustomerGovernanceInput({
      key: 'knowledge-resolution',
      label: 'Knowledge resolution',
      status: knowledgeResolution.status || 'NOT_RECORDED',
      value: knowledgeDisplayValue || 'Knowledge manifest and policy not recorded.',
    }),
  ]
  const validationInputs = safeValidation
    ? [
        buildCustomerGovernanceInput({
          key: 'validation-result',
          label: 'Content validation',
          status: safeValidation.result || safeValidation.status || 'NOT_RECORDED',
          value: [safeValidation.validationId, safeValidation.status, safeValidation.result]
            .filter(Boolean)
            .join(' · ') || 'Validation result recorded without an identifier.',
        }),
        buildCustomerGovernanceInput({
          key: 'validation-manifest',
          label: 'Validation manifest',
          status: safeValidation.manifestId || safeValidation.manifestKey ? 'RECORDED' : 'NOT_RECORDED',
          value: [safeValidation.manifestKey || safeValidation.manifestId, safeValidation.manifestVersion]
            .filter(Boolean)
            .join(' · ') || 'Validation manifest not recorded.',
        }),
        buildCustomerGovernanceInput({
          key: 'pack-content-boundary',
          label: 'Raw Knowledge Pack content',
          status: safeValidation.rawPackContentIncluded ? 'BLOCKED' : 'PASSED',
          value: safeValidation.rawPackContentIncluded
            ? 'Raw pack content was included in validation.'
            : 'Raw pack content was not included in validation.',
        }),
      ]
    : [buildCustomerGovernanceInput({
        key: 'validation-result',
        label: 'Content validation',
        value: 'Validation evidence has not been persisted for this record.',
      })]
  const reasoningInputs = [
    buildCustomerGovernanceInput({
      key: 'governed-reasoning-chain',
      label: 'Governed reasoning chain',
      status: grrExecutionId || grrRuntimeArtifactId ? 'RECORDED' : 'NOT_RECORDED',
      value: [grrExecutionId, grrRuntimeArtifactId, grrProviderMode]
        .filter(Boolean)
        .join(' · ') || 'No governed reasoning-chain execution is recorded for this item.',
    }),
    buildCustomerGovernanceInput({
      key: 'runtime-state-write',
      label: 'Runtime state write',
      status: runtimeStateWriteStatus || 'NOT_RECORDED',
      value: runtimeStateWriteStatus || 'Runtime state write status not recorded.',
    }),
  ]
  const stages = [
    ['CLARIFICATION', 'Clarification', [...commonInputs]],
    ['GUARDRAILS', 'Guardrails', [
      ...commonInputs,
      buildCustomerGovernanceInput({
        key: 'safety-gates',
        label: 'Safety gates',
        status: safeSafetyGates.status,
        value: `${safeSafetyGates.passedCount}/${safeSafetyGates.totalCount} checks passed`,
      }),
    ]],
    ['VALIDATION', 'Validation', [...commonInputs, ...validationInputs, ...reasoningInputs]],
    ['OUTCOME_READINESS', 'Outcome readiness', [
      ...commonInputs,
      ...reasoningInputs,
      buildCustomerGovernanceInput({
        key: 'record-identity',
        label: normalizedRecordType === 'READINESS' ? 'Asset identity' : `${normalizedRecordType.toLowerCase().replaceAll('_', ' ')} identity`,
        status: safeRecord.id ? 'RECORDED' : 'NOT_RECORDED',
        value: safeRecord.id || 'No versioned asset identity is recorded yet.',
      }),
    ]],
  ].map(([key, label, inputs]) => ({
    key,
    label,
    evidenceStatus,
    evidenceLabel,
    knowledgePacks: buildCustomerGovernanceStagePacks({
      evidenceLabel,
      evidenceStatus,
      knowledgePackBinding,
      stageKey: key,
      executionEvidence,
    }),
    inputs,
    checks: key === 'GUARDRAILS'
      ? safeSafetyGates.gates.map((gate) => ({
          key: gate.key,
          label: gate.label,
          status: gate.status,
          message: gate.message,
        }))
      : key === 'VALIDATION'
        ? [
            ...(executionEvidence?.runtimeChecks || []),
            ...(safeValidation?.validators || []).map((validator) => ({
              key: validator.validatorKey,
              label: validator.validatorKey,
              status: validator.status,
              message: validator.message,
            })),
            ...(safeValidation?.issues || []).map((issue) => ({
              key: issue.code,
              label: issue.code,
              status: issue.severity,
              message: issue.message,
            })),
          ]
        : key === 'OUTCOME_READINESS'
          ? (executionEvidence?.runtimeChecks || [])
          : [],
  }))

  return {
    version: CUSTOMER_GOVERNANCE_EVIDENCE_VERSION,
    status: evidenceStatus,
    notice: CUSTOMER_GOVERNANCE_EVIDENCE_NOTICE,
    record: safeRecord,
    runtimeContext: safeRuntimeContext,
    knowledgeResolution,
    governedReasoning: {
      executionId: grrExecutionId,
      runtimeArtifactId: grrRuntimeArtifactId,
      providerMode: grrProviderMode,
      runtimeStateWriteStatus,
      runtimeArtifactIsCertifiedTruth:
        governedReasoning.runtimeArtifactIsCertifiedTruth === true
        || safeLineage.grrCertification.runtimeArtifactIsCertifiedTruth === true,
      executionEvidenceRecorded: Boolean(executionEvidence),
      executionEvidenceContractVersion: executionEvidence?.contractVersion || '',
    },
    truthBinding: {
      truthSignatureId: safeTruthSignature.truthSignatureId,
      status: safeTruthSignature.status,
      currentness: safeTruthSignature.currentness,
      boundAt: safeTruthSignature.boundAt,
    },
    sourceOutput: {
      outputAssetId: safeSourceOutput.outputAssetId,
      outputTypeKey: safeSourceOutput.outputTypeKey,
      outputTypeLabel: safeSourceOutput.outputTypeLabel,
      status: safeSourceOutput.status,
      generatedAt: safeSourceOutput.generatedAt,
      publishedAt: safeSourceOutput.publishedAt,
    },
    stages,
  }
}

const buildOutcomeStudioCustomerProjection = (projection = {}) => {
  const readiness = projection.readiness || {}
  const safetyGates = buildCustomerSafetyGates(projection.safetyGates || readiness.safetyGates)
  const frameworkHandoff = readiness.frameworkHandoff || {}
  const canStartSession = readiness.canStartSession === true
  const canReason = readiness.canReason === true && safetyGates.responseGenerationAvailable === true
  const truthSignature = projection.truthBinding?.truthSignature || {}
  const sourceOutputs = Array.isArray(projection.sourceOutputs)
    ? projection.sourceOutputs.map((source) => ({
        outputAssetId: normalizeText(source.outputAssetId),
        outputTypeKey: normalizeToken(source.outputTypeKey),
        outputTypeLabel: normalizeText(source.outputTypeLabel),
        sourceType: normalizeToken(source.sourceType || 'OUTPUT_LAB'),
        sourceHandoff: source.sourceHandoff && typeof source.sourceHandoff === 'object'
          ? {
              handoffId: normalizeText(source.sourceHandoff.handoffId),
              contractVersion: normalizeText(source.sourceHandoff.contractVersion),
              status: normalizeToken(source.sourceHandoff.status),
              handoffHash: normalizeText(source.sourceHandoff.handoffHash),
            }
          : null,
        formats: Array.isArray(source.supportedFormats)
          ? source.supportedFormats.map(normalizeToken).filter(Boolean)
          : [],
        status: normalizeToken(source.status || 'UNKNOWN'),
      }))
    : []

  return {
    readiness: {
      state: normalizeToken(readiness.state || 'UNKNOWN'),
      canStartSession,
      canReason,
      summary: canReason
        ? 'Outcome Studio is ready to prepare drafts.'
        : canStartSession
          ? safetyGates.gates.find((gate) => gate.status !== OUTCOME_STUDIO_SAFETY_GATE_STATUSES.PASSED)?.message
            || 'A session can start, but draft generation readiness has not been established.'
          : readiness.customerSummary
            || 'Outcome Studio requires additional business information before a session can start.',
      blockerCount: Array.isArray(readiness.blockers) ? readiness.blockers.length : 0,
      nextAction: normalizeText(readiness.nextAction),
      frameworkHandoff: {
        status: normalizeToken(frameworkHandoff.status || 'BLOCKED'),
        contractVersion: normalizeText(frameworkHandoff.contractVersion),
        currentness: normalizeToken(frameworkHandoff.currentness || 'BLOCKED'),
        handoffId: normalizeText(frameworkHandoff.handoffId),
        handoffHash: normalizeText(frameworkHandoff.currentness?.handoffHash),
        gapCount: Number(frameworkHandoff.gapCount || 0),
        contradictionWarningCount: Number(frameworkHandoff.contradictionWarningCount || 0),
        blockerCount: Number(frameworkHandoff.blockerCount || 0),
        blockedBoundary: normalizeToken(frameworkHandoff.blockedBoundary),
        nextAction: normalizeText(frameworkHandoff.nextAction),
        evidenceReadiness: frameworkHandoff.evidenceReadiness && typeof frameworkHandoff.evidenceReadiness === 'object'
          ? {
              status: normalizeToken(frameworkHandoff.evidenceReadiness.status),
              unresolvedContradictionCount: Number(frameworkHandoff.evidenceReadiness.unresolvedContradictionCount || 0),
              missingDomains: Array.isArray(frameworkHandoff.evidenceReadiness.missingDomains)
                ? frameworkHandoff.evidenceReadiness.missingDomains.map(normalizeText).filter(Boolean)
                : [],
            }
          : null,
        runtimeIntegrity: frameworkHandoff.runtimeIntegrity && typeof frameworkHandoff.runtimeIntegrity === 'object'
          ? {
              runtimeRevision: normalizeText(frameworkHandoff.runtimeIntegrity.runtimeRevision),
              workspaceScope: frameworkHandoff.runtimeIntegrity.workspaceScope && typeof frameworkHandoff.runtimeIntegrity.workspaceScope === 'object'
                ? {
                    workspaceId: normalizeText(frameworkHandoff.runtimeIntegrity.workspaceScope.workspaceId),
                    status: normalizeToken(frameworkHandoff.runtimeIntegrity.workspaceScope.status),
                  }
                : null,
              outputRequirements: frameworkHandoff.runtimeIntegrity.outputRequirements && typeof frameworkHandoff.runtimeIntegrity.outputRequirements === 'object'
                ? {
                    status: normalizeToken(frameworkHandoff.runtimeIntegrity.outputRequirements.status),
                    inputPresent: frameworkHandoff.runtimeIntegrity.outputRequirements.inputPresent === true,
                    generatedPresent: frameworkHandoff.runtimeIntegrity.outputRequirements.generatedPresent === true,
                    acceptedPresent: frameworkHandoff.runtimeIntegrity.outputRequirements.acceptedPresent === true,
                  }
                : null,
              outputContract: frameworkHandoff.runtimeIntegrity.outputContract && typeof frameworkHandoff.runtimeIntegrity.outputContract === 'object'
                ? {
                    state: normalizeToken(frameworkHandoff.runtimeIntegrity.outputContract.state),
                    candidateOutputTypeKey: normalizeCapabilityKey(frameworkHandoff.runtimeIntegrity.outputContract.candidateOutputTypeKey),
                    confirmed: frameworkHandoff.runtimeIntegrity.outputContract.confirmed === true,
                  }
                : null,
              malformedScopedViewKeys: Array.isArray(frameworkHandoff.runtimeIntegrity.malformedScopedViewKeys)
                ? frameworkHandoff.runtimeIntegrity.malformedScopedViewKeys.map(normalizeText).filter(Boolean)
                : [],
            }
          : null,
        ...(frameworkHandoff.reasoningBoundary
          ? { reasoningBoundary: frameworkHandoff.reasoningBoundary }
          : {}),
      },
      safetyGates,
    },
    information: {
      ...buildCustomerInformationStatus(truthSignature),
      missingInformationCount: Array.isArray(truthSignature.missingEvidence)
        ? truthSignature.missingEvidence.length
        : 0,
      sourceOutput: sourceOutputs[0] || null,
    },
    businessGuidance: {
      ...buildCustomerBusinessGuidance(projection.packBinding),
      sourceDocumentCount: Array.isArray(projection.packBinding?.sourceDocumentPacks)
        ? projection.packBinding.sourceDocumentPacks.length
        : 0,
    },
    deliverables: {
      status: normalizeToken(projection.deliverables?.status || 'UNAVAILABLE'),
      availableCount: Number(projection.deliverables?.availableCount || 0),
      unavailableCount: Number(projection.deliverables?.unavailableCount || 0),
      supportedFormats: Array.isArray(projection.deliverables?.supportedFormats)
        ? projection.deliverables.supportedFormats.map(normalizeToken).filter(Boolean)
        : [],
      available: Array.isArray(projection.deliverables?.available)
        ? projection.deliverables.available.map((deliverable) => ({
            key: normalizeCapabilityKey(deliverable.key),
            label: normalizeText(deliverable.label),
            formats: Array.isArray(deliverable.formats)
              ? deliverable.formats.map((format) => ({
                  format: normalizeToken(format.format),
                  label: normalizeText(format.label),
                  mimeType: normalizeText(format.mimeType),
                  extension: normalizeText(format.extension),
                }))
              : [],
          }))
        : [],
    },
    safetyGates,
    governanceEvidence: buildCustomerGovernanceEvidence({
      knowledgePackBinding: projection.packBinding,
      recordType: 'READINESS',
      runtimeContext: projection.runtimeContext,
      safetyGates: projection.safetyGates,
      sourceOutput: sourceOutputs[0],
      truthSignature,
    }),
    conversation: {
      enabled: projection.conversation?.enabled === true,
      disabledReason: canStartSession
        ? ''
        : normalizeText(readiness.nextAction)
          || 'Additional business information is required before a session can start.',
      requestMaxLength: Number(projection.conversation?.promptMaxLength || 2000),
    },
    sourceOutputs,
    sessions: Array.isArray(projection.sessions) ? projection.sessions : [],
    assets: Array.isArray(projection.assets) ? projection.assets : [],
  }
}

const listOutcomeSessionsForRuntime = async (runtimeInstanceId, {
  currentEvidence = null,
} = {}) => {
  const sessions = await OutcomeSession.find({ runtimeInstanceId })
    .sort({ createdAt: -1 })
    .limit(OUTCOME_STUDIO_SESSION_LIST_LIMIT)
    .lean()
  return sessions.map((session) => serializeOutcomeSessionSummary(session, { currentEvidence }))
}

const assertOutcomeSessionMutationPermission = async ({
  actorUserId,
  runtimeInstanceId,
  scopes,
} = {}) => {
  const runtimeInstance = await getRuntimeInstance({ runtimeInstanceId, scopes })
  const runtimeType = normalizeToken(runtimeInstance?.runtimeType)
  await assertRuntimePermission({
    actorUserId,
    scopes,
    customerId: runtimeInstance.customerId,
    tenantId: runtimeInstance.tenantId,
    permission: runtimeType === 'DEAL_ANALYSIS' ? 'DEAL_UPDATE' : 'VMF_UPDATE',
  })
  assertNormalOutcomeRuntime(runtimeInstance)
  return runtimeInstance
}

const findOutcomeSessionForRuntime = async ({
  detailsRuntimeInstanceId,
  runtimeInstanceId,
  sessionId,
}) => {
  const query = OutcomeSession.findOne({
    runtimeInstanceId,
    sessionId: normalizeText(sessionId),
  })
  const session = typeof query?.lean === 'function' ? await query.lean() : await query

  if (!session) {
    throw createOutcomeStudioError({
      status: 404,
      code: 'NOT_FOUND',
      message: 'Outcome Studio session not found.',
      reason: OUTCOME_STUDIO_ERROR_REASONS.OUTCOME_SESSION_NOT_FOUND,
      details: {
        runtimeInstanceId: detailsRuntimeInstanceId || runtimeInstanceId,
        sessionId: normalizeText(sessionId),
      },
    })
  }

  return session
}

export const getRuntimeOutcomeStudio = async ({
  actorUserId,
  auditRequest,
  runtimeInstanceId,
  scopes,
} = {}) => {
  const outputLab = await getRuntimeOutputLab({ includeRuntimeScope: true, runtimeInstanceId, scopes })
  const truthQuality = await getRuntimeTruthQuality({
    actorUserId,
    auditRequest,
    runtimeInstanceId,
    scopes,
  })
  const sourceOutput = sanitizeSourceOutputAsset({
    asset: selectSourceOutputAsset(Array.isArray(outputLab?.assets) ? outputLab.assets : []),
    readiness: outputLab?.readiness || {},
  })
  const currentEvidence = buildProjectionTruthEvidence({
    readiness: outputLab?.readiness || {},
    sourceOutput,
  })
  const sessions = await listOutcomeSessionsForRuntime(
    outputLab?.runtimeScope?.runtimeInstanceId || runtimeInstanceId,
    { currentEvidence },
  )
  const assets = await listOutcomeAssetsForRuntime({
    currentEvidence,
    runtimeInstanceId: outputLab?.runtimeScope?.runtimeInstanceId || runtimeInstanceId,
  })
  const projection = await buildOutcomeStudioProjection({
    assets,
    outputLab,
    sessions,
    truthQuality,
    scopes,
  })
  return buildOutcomeStudioCustomerProjection(projection)
}

const outcomeDevelopmentTraceScope = ({ runtimeInstance, session }) => {
  const binding = sanitizePersistedRequestPlan(session.contextBindings || {})
  const tenantId = toIdString(runtimeInstance.tenantId)
  const customerId = toIdString(runtimeInstance.customerId)
  const runtimeInstanceId = toIdString(runtimeInstance._id || runtimeInstance.id)
  if (!binding || toIdString(session.tenantId) !== tenantId || toIdString(session.customerId) !== customerId
    || toIdString(session.runtimeInstanceId) !== runtimeInstanceId) return null
  return { tenantId, customerId, runtimeInstanceId, sessionId: normalizeText(session.sessionId),
    requestId: binding.requestId, planId: binding.planId, planFingerprint: binding.planFingerprint }
}

const developmentComparisonBinding = (runtime, session) => {
  const requestPlan = sanitizePersistedRequestPlan(session.contextBindings || {})
  const requestId = requestPlan?.requestId || '', planId = requestPlan?.planId || ''
  return { runtime, sessionId: session.sessionId, requestPlan,
    messageId: requestId && planId ? buildConfirmedPlanMessageId({ requestId, planId }) : '',
    requestBinding: requestId && planId ? { requestId,
      draftId: `outcome_draft_${buildDeterministicOutcomeUuid(`SS-033:DRAFT:${requestId}:${planId}`)}`,
      draftIterationId: `outcome_draft_iteration_${buildDeterministicOutcomeUuid(`SS-033:ITERATION:1:${requestId}:${planId}`)}` } : null }
}

const readSavedPreviewReview = (record, preview) => {
  if (!preview || record?.previewFingerprint !== preview.fingerprint) return null
  if (record.status !== 'COMPLETE') return { status: record.status === 'CLAIMED' ? 'CLAIMED' : 'SUBMISSION_UNCERTAIN' }
  const { result } = record
  if (result?.previewFingerprint !== preview.fingerprint || hashOutcomeQualityStageValue(result) !== record.resultHash) {
    return { status: 'SUBMISSION_UNCERTAIN' }
  }
  return { status: 'COMPLETE', executionId: result.executionId,
    payloadSha256: result.transportReceipt.payloadSha256, review: result.review }
}

const continuationSlot = 'contextBindings.developmentPreviewContinuations'
const citationReviewKey = 'developmentPreviewCitationReview'
const citationRoleReviewKey = 'developmentPreviewCitationRoleReview'
const retainedClaimReviewKey = 'developmentPreviewRetainedClaimReview'
const passageNineReviewKey = 'developmentPreviewPassageNineReview'
const passageNineLocatorReviewKey = 'developmentPreviewPassageNineLocatorReview'
const passageNineSecondCurrentnessReviewKey = 'developmentPreviewPassageNineSecondCurrentnessReview'
const briefingCitationHeadingReviewKey = 'developmentPreviewBriefingCitationHeadingReview'
const departmentWordingReviewKey = 'developmentPreviewDepartmentWordingReview'
const remitDuplicateReviewKey = 'developmentPreviewRemitDuplicateReview'
const separateRemitSourcesReviewKey = 'developmentPreviewSeparateRemitSourcesReview'
const aboutRemitReviewKey = 'developmentPreviewAboutRemitReview'
const headingVariantsKey = 'developmentPreviewHeadingVariants'
const headingVariantsSlot = `contextBindings.${headingVariantsKey}`
const revisionSuccessorsKey = 'developmentPreviewRevisionSuccessors'
const revisionSuccessorsSlot = `contextBindings.${revisionSuccessorsKey}`
const revisionPagesKey = 'developmentPreviewRevisionPages'
const revisionPagesSlot = `contextBindings.${revisionPagesKey}`
const additionalRevisionPagesMax = 6
const headingVariantsMaxRecords = 4
const headingVariantsMaxBytes = 64 * 1024
const headingVariantKey = ({ parentResultHash, before, after }) => hashOutcomeQualityStageValue({ parentResultHash, before, after })
const previewVariantKey = ({ headingEdit, departmentEdit, revisionEdit, successorOf, requestCorrection }) => departmentEdit
  ? hashOutcomeQualityStageValue({ headingEdit, departmentEdit, revisionEdit, ...(successorOf ? { successorOf } : {}),
    ...(requestCorrection ? { requestCorrection } : {}) })
  : headingVariantKey(headingEdit)

export const independentRevisionInput = (records, key, correctedPayload) => {
  const record = records[key]
  const omission = record?.input?.citationOmission
  if (record?.status !== 'SUBMISSION_UNCERTAIN' || record.providerResponseId || !omission?.revisionEdit
    || omission.successorOf || previewVariantKey(omission) !== key) return null
  const originalOmission = { ...omission, successorOf: key }
  const prior = records[previewVariantKey(originalOmission)]
  if (correctedPayload !== undefined && (!/^[a-f0-9]{64}$/.test(correctedPayload)
    || correctedPayload === record.input.payloadSha256 || prior?.status !== 'COMPLETE'
    || hashOutcomeQualityStageValue(prior.input) !== hashOutcomeQualityStageValue({ ...record.input, citationOmission: originalOmission })
    || prior.result?.transportReceipt?.payloadSha256 !== record.input.payloadSha256)) return null
  const citationOmission = { ...originalOmission, ...(correctedPayload ? { requestCorrection: 'BASELINE_SCOPE_V1' } : {}) }
  return Object.hasOwn(records, previewVariantKey(citationOmission)) ? null : {
    ...record.input, ...(correctedPayload ? { payloadSha256: correctedPayload } : {}), citationOmission,
  }
}
const revisionSectionsFrom = (preview, parent, revision) => {
  const before = preview.sections.map(({ sectionKey, content }) => ({ sectionKey,
    content: sectionKey === parent.sectionKey ? parent.content : content }))
  const projected = applyExactBriefingRevision(before, revision.edits)
  return projected?.filter((row, index) => row.content !== before[index].content)
}
export const hasCompletedUnknownSuccessor = (records, key) => {
  const original = records[key]
  if (original?.status !== 'SUBMISSION_UNCERTAIN' || original.providerResponseId) return false
  const omission = original.input?.citationOmission
  if (!omission?.revisionEdit || omission.successorOf || previewVariantKey(omission) !== key) return false
  const linkedOmission = { ...omission, successorOf: key }
  const prior = records[previewVariantKey(linkedOmission)]
  const correctedOmission = { ...linkedOmission, requestCorrection: 'BASELINE_SCOPE_V1' }
  const corrected = records[previewVariantKey(correctedOmission)]
  return Boolean(prior?.status === 'COMPLETE' && corrected?.status === 'COMPLETE'
    && prior.resultHash === hashOutcomeQualityStageValue(prior.result)
    && corrected.resultHash === hashOutcomeQualityStageValue(corrected.result)
    && hashOutcomeQualityStageValue(prior.input) === hashOutcomeQualityStageValue({ ...original.input, citationOmission: linkedOmission })
    && hashOutcomeQualityStageValue(corrected.input) === hashOutcomeQualityStageValue({
      ...original.input, payloadSha256: corrected.input?.payloadSha256, citationOmission: correctedOmission,
    })
    && prior.result.transportReceipt?.payloadSha256 === original.input.payloadSha256
    && corrected.result.transportReceipt?.payloadSha256 === corrected.input.payloadSha256
    && corrected.input.payloadSha256 !== original.input.payloadSha256
    && /^[a-f0-9]{64}$/.test(prior.result.citationPresentation?.exactRevisionPresentation?.revisedCandidateSha256 || '')
    && corrected.result.citationPresentation?.exactRevisionPresentation?.revisedCandidateSha256
      === prior.result.citationPresentation?.exactRevisionPresentation?.revisedCandidateSha256)
}
const summarizeRevisionSections = sections => sections.map(({ sectionKey, content }) => ({
  sectionKey, contentSha256: hashOutcomeQualityStageValue(content),
}))
export const readExactRevisionPresentation = (stored, expected, revision) => {
  if (!stored || !expected) return null
  if (stored.storageVersion === undefined) return matchesExactRevision(stored, expected, revision) ? stored : null
  if (stored.storageVersion !== 1 || stored.sections !== undefined || !Array.isArray(stored.sectionHashes)
    || hashOutcomeQualityStageValue(stored.sectionHashes) !== hashOutcomeQualityStageValue(summarizeRevisionSections(expected))) return null
  const presentation = { parentResultHash: stored.parentResultHash, parentCandidateSha256: stored.parentCandidateSha256,
    revisedCandidateSha256: stored.revisedCandidateSha256, sections: expected }
  return matchesExactRevision(presentation, expected, revision) ? presentation : null
}
const compactRevisionPresentation = ({ sections, ...identity }) => ({
  ...identity, storageVersion: 1, sectionHashes: summarizeRevisionSections(sections),
})
const matchesExactRevision = (actual, expected, revision) => Boolean(actual && expected)
  && actual.parentResultHash === revision.parentResultHash && actual.parentCandidateSha256 === revision.parentCandidateSha256
  && /^[a-f0-9]{64}$/.test(actual.revisedCandidateSha256 || '') && actual.revisedCandidateSha256 !== revision.parentCandidateSha256
  && hashOutcomeQualityStageValue(actual.sections) === hashOutcomeQualityStageValue(expected)
const headingVariantsFit = variants => variants && typeof variants === 'object' && !Array.isArray(variants)
  && Object.keys(variants).length <= headingVariantsMaxRecords
  && Buffer.byteLength(JSON.stringify(variants), 'utf8') <= headingVariantsMaxBytes
const revisionHistoryBytesFit = (primary, successors, pages) =>
  Buffer.byteLength(JSON.stringify({ [headingVariantsKey]: primary, [revisionSuccessorsKey]: successors, [revisionPagesKey]: pages }), 'utf8') < 512 * 1024
export const readPreviewRevisionHistory = (primary = {}, successors = {}, additionalPages = {}) => {
  if (!additionalPages || typeof additionalPages !== 'object' || Array.isArray(additionalPages)) return null
  const keys = Object.keys(additionalPages)
  if (keys.length > additionalRevisionPagesMax || keys.some((key, index) => key !== String(index))) return null
  const pages = [primary, successors, ...keys.map(key => additionalPages[key])]
  const records = {}
  let target = null
  for (const [index, page] of pages.entries()) {
    if (!headingVariantsFit(page)) return null
    const entries = Object.entries(page)
    if (index >= 2 && !entries.length) return null
    if (target !== null && entries.length) return null
    for (const [key, record] of entries) {
      if (Object.hasOwn(records, key) || (index > 0 && !record?.input?.citationOmission?.revisionEdit)) return null
      Object.defineProperty(records, key, { value: record, enumerable: true })
    }
    if (target === null && entries.length < headingVariantsMaxRecords) target = index
  }
  if (!revisionHistoryBytesFit(primary, successors, additionalPages)) return null
  if (target === null && keys.length < additionalRevisionPagesMax) target = pages.length
  return { records, target, hasCapacity: target !== null }
}
const matchesExactDepartment = (presentation, baseline, parent) => {
  const expected = replaceExactDepartmentInterpretation(baseline)
  return Boolean(expected && presentation && presentation.sectionKey === 'direct-answer-or-current-conclusion')
    && Object.entries({ ...expected, ...parent }).every(([key, value]) => presentation[key] === value)
    && /^[a-f0-9]{64}$/.test(presentation.reviewedCandidateSha256 || '')
    && presentation.reviewedCandidateSha256 !== parent.parentCandidateSha256
}
const matchesExactHeading = (result, baseline, edit) => {
  if (!result || !baseline || edit.parentCandidateSha256 !== baseline.reviewedCandidateSha256) return false
  const delta = replaceExactBriefingHeading(baseline.content, edit)
  return Boolean(delta) && result.sectionKey === baseline.sectionKey && result.parentResultHash === edit.parentResultHash
    && result.baselineCandidateSha256 === edit.parentCandidateSha256
    && Object.entries(delta).every(([key, value]) => result[key] === value)
    && /^[a-f0-9]{64}$/.test(result.reviewedCandidateSha256 || '')
    && result.reviewedCandidateSha256 !== result.baselineCandidateSha256
}
const matchesSeparateRemitSources = (presentation, baseline, aboutOnly = false) => {
  if (!presentation || typeof baseline?.content !== 'string') return false
  const expected = reviseSeparateRemitSources(baseline.content, aboutOnly)
  return Boolean(expected) && presentation.sectionKey === baseline.sectionKey && presentation.content === expected.content
    && presentation.before === expected.before && presentation.after === expected.after && presentation.offset === expected.offset
    && presentation.evidenceReferences?.length === 2 && new Set(presentation.evidenceReferences).size === 2
    && presentation.evidenceReferences.every(reference => typeof reference === 'string' && reference.length > 0)
    && (!aboutOnly || presentation.evidenceReferences.every((reference, index) => reference === baseline.evidenceReferences?.[index]))
    && presentation.baselineCandidateSha256 === baseline.reviewedCandidateSha256
    && /^[a-f0-9]{64}$/.test(presentation.baselineCandidateSha256 || '')
    && /^[a-f0-9]{64}$/.test(presentation.reviewedCandidateSha256 || '')
    && presentation.reviewedCandidateSha256 !== presentation.baselineCandidateSha256
}
const matchesRemitDuplicateRemoval = (presentation, baseline, evidenceReference) => {
  if (!presentation || typeof baseline?.content !== 'string') return false
  const expected = removeRemitDuplicate(baseline.content, presentation.removed)
  return Boolean(expected) && presentation.sectionKey === baseline.sectionKey && presentation.content === expected.content
    && presentation.offset === expected.offset && Boolean(evidenceReference) && presentation.evidenceReference === evidenceReference
    && presentation.baselineCandidateSha256 === baseline.reviewedCandidateSha256
    && /^[a-f0-9]{64}$/.test(presentation.baselineCandidateSha256 || '')
    && /^[a-f0-9]{64}$/.test(presentation.reviewedCandidateSha256 || '')
    && presentation.reviewedCandidateSha256 !== presentation.baselineCandidateSha256
}
const matchesDepartmentWording = (presentation, baseline) => {
  if (!presentation || typeof baseline?.content !== 'string') return false
  const expected = reviseBriefingDepartmentWording(baseline.content)
  return Boolean(expected) && presentation.sectionKey === baseline.sectionKey && presentation.content === expected.content
    && hashOutcomeQualityStageValue(presentation.changes) === hashOutcomeQualityStageValue(expected.changes)
    && presentation.baselineCandidateSha256 === baseline.reviewedCandidateSha256
    && /^[a-f0-9]{64}$/.test(presentation.baselineCandidateSha256 || '')
    && /^[a-f0-9]{64}$/.test(presentation.reviewedCandidateSha256 || '')
    && presentation.reviewedCandidateSha256 !== presentation.baselineCandidateSha256
}
const matchesBriefingCitationHeading = (presentation, baseline) => {
  const { sectionKey, content, offset, before, after, baselineCandidateSha256, reviewedCandidateSha256 } = presentation || {}
  return sectionKey === baseline?.sectionKey && typeof baseline?.content === 'string' && Number.isSafeInteger(offset)
    && offset >= 2 && before === 'Captured source citations' && after === 'Sources cited in this briefing'
    && baseline.content.slice(offset - 2, offset + before.length + 2) === `\n\n${before} (`
    && content === baseline.content.slice(0, offset) + after + baseline.content.slice(offset + before.length)
    && baselineCandidateSha256 === baseline.reviewedCandidateSha256 && /^[a-f0-9]{64}$/.test(baselineCandidateSha256 || '')
    && /^[a-f0-9]{64}$/.test(reviewedCandidateSha256 || '') && reviewedCandidateSha256 !== baselineCandidateSha256
}
const matchesPassageNineInsertion = (presentation, baseline, expectedInsertion, expectedBaselineHash) => {
  const { sectionKey, content, insertion, offset, evidenceReference, baselineCandidateSha256, reviewedCandidateSha256 } = presentation || {}
  return sectionKey === baseline.sectionKey && typeof baseline.content === 'string' && Number.isSafeInteger(offset)
    && offset >= 0 && offset < baseline.content.length && baseline.content[offset] === '\n'
    && insertion === expectedInsertion
    && content === baseline.content.slice(0, offset) + insertion + baseline.content.slice(offset)
    && typeof evidenceReference === 'string' && evidenceReference.length > 0
    && baselineCandidateSha256 === expectedBaselineHash
    && /^[a-f0-9]{64}$/.test(baselineCandidateSha256 || '') && /^[a-f0-9]{64}$/.test(reviewedCandidateSha256 || '')
    && reviewedCandidateSha256 !== baselineCandidateSha256
}
export const readPreviewRevisionRecord = ({ key, record, preview, about, headingVariants }) => {
  const headingParent = about?.result?.citationPresentation?.aboutRemitPresentation
  if (!headingParent) return null
  const omission = record?.input?.citationOmission
  const edit = omission?.headingEdit
  if (!edit || edit.parentResultHash !== about.resultHash || previewVariantKey(omission) !== key) return null
  const review = readSavedPreviewReview(record, preview)
  if (!review || review.status !== record.status) return null
  const delta = replaceExactBriefingHeading(headingParent.content, edit)
  if (!delta || edit.parentCandidateSha256 !== headingParent.reviewedCandidateSha256) return null
  const department = omission.departmentEdit
  const revision = omission.revisionEdit
  const departmentParent = revision && headingVariants[previewVariantKey({ headingEdit: edit, departmentEdit: department })]
  const departmentSource = departmentParent?.result?.citationPresentation?.exactDepartmentPresentation
  if (revision && (readSavedPreviewReview(departmentParent, preview)?.status !== 'COMPLETE'
    || departmentParent.resultHash !== revision.parentResultHash
    || departmentSource?.reviewedCandidateSha256 !== revision.parentCandidateSha256)) return null
  const presentation = revision ? readExactRevisionPresentation(record.result?.citationPresentation?.exactRevisionPresentation,
    revisionSectionsFrom(preview, departmentSource, revision), revision)
    : department ? record.result?.citationPresentation?.exactDepartmentPresentation
    : record.result?.citationPresentation?.exactHeadingPresentation
  if (review.status === 'COMPLETE' && (review.payloadSha256 !== record.input.payloadSha256
    || !(revision ? Boolean(presentation) : department ? matchesExactDepartment(presentation, delta?.content, department)
      : matchesExactHeading(presentation, headingParent, edit)))) return null
  return { review, edit, delta, department, revision, presentation }
}

const readCompletedCitationReview = (record, preview) => {
  const review = readSavedPreviewReview(record, preview)
  const manifest = record?.result?.citationPresentation?.manifest
  return review?.status === 'COMPLETE' && review.payloadSha256 === record.input?.payloadSha256
    && manifest?.sectionKey === 'direct-answer-or-current-conclusion' && manifest.passageOrdinal === 6
    && /^[a-f0-9]{64}$/.test(manifest.reviewedCandidateSha256 || '') ? review : null
}
// The session claim remains uncertain even if GRR kept a readable result.
export const readUnlinkedHeadingReview = async ({ scope, requestPlan, draftPreview, head, about, priorLayers, record }) => {
  try {
    const { input } = record
    const payload = input.payloadSha256
    const previewFingerprint = head.preview.fingerprint
    if (!/^[a-f0-9]{64}$/.test(payload) || input.parentPreviewFingerprint !== previewFingerprint
      || input.edits?.length !== 0 || input.citationOmission?.rolePresentation !== 'ABOUT_REMIT_ONLY'
      || input.citationOmission.sectionKey !== 'direct-answer-or-current-conclusion' || input.citationOmission.passageOrdinal !== 6
      || !about.result.method || priorLayers.length !== 11) return null
    const { expectedWorkingDraftOutputFingerprint: workingDraft, expectedArlAttemptFingerprint: failedReview } = draftPreview
    if (![requestPlan.planFingerprint, workingDraft, failedReview].every(value => /^[a-f0-9]{64}$/.test(value))) return null
    const binding = hashOutcomeQualityStageValue({ planFingerprint: requestPlan.planFingerprint, previewFingerprint,
      workingDraft, failedReview, method: about.result.method, profile: 'SOURCE_PAIR_SUCCESSOR',
      priorResultHash: head.record.resultHash, parent: previewFingerprint, payload, priorLayers, citationOmission: input.citationOmission })
    const outputTypeKey = 'ARL_MEANING_REVIEW'
    const executions = await GovernedReasoningExecution.find({ ...scope, outputTypeKey, status: 'COMPLETED',
      providerMode: 'LIVE_TEST', 'knowledgeManifest.manifestId': requestPlan.planId, idempotencyKey: 'DEV_ARL_PREVIEW:' + binding,
    }, { executionId: 1 }).limit(2).maxTimeMS(3000).lean()
    const executionId = executions[0]?.executionId
    if (executions.length !== 1 || !/^grr_exec_[a-f0-9-]{36}$/.test(executionId || '')) return null
    const artifacts = await GovernedRuntimeArtifact.find({ ...scope, executionId, outputTypeKey, status: 'GENERATED',
      'safeJson.metadata.requestIdentity': payload,
    }, { runtimeArtifactId: 1, executionId: 1, generatedOutput: 1, 'safeJson.output': 1,
      'safeJson.metadata.requestIdentity': 1, 'safeJson.metadata.transportReceipt': 1 }).limit(2).maxTimeMS(3000).lean()
    const artifact = artifacts[0]
    if (artifacts.length !== 1 || artifact.executionId !== executionId
      || !/^grr_art_[a-f0-9-]{36}$/.test(artifact.runtimeArtifactId || '')
      || artifact.safeJson?.metadata?.requestIdentity !== payload || !artifact.safeJson.output
      || Buffer.byteLength(JSON.stringify(artifact.generatedOutput) || '') > 100000
      || hashOutcomeQualityStageValue(artifact.generatedOutput) !== hashOutcomeQualityStageValue(artifact.safeJson.output)) return null
    const receipt = assertOutcomeArlTransportReceipt(artifact.safeJson.metadata.transportReceipt, { succeeded: true })
    if (receipt.payloadSha256 !== payload || receipt.transportVersion !== NATIVE_CITATION_RECONCILIATION_TRANSPORT_VERSION
      || receipt.contextHash !== about.result.transportReceipt.contextHash) return null
    const review = normalizeOutcomeArlProviderReview(artifact.generatedOutput)
    for (const item of review.findings) {
      assertOutcomeSelectedDocumentPrivacy(item.finding)
      if (/\b(?:grr_exec_|grr_art_|resp_)[A-Za-z0-9_-]+/.test(item.finding)) return null
    }
    return { review, executionId, artifactId: artifact.runtimeArtifactId, payloadSha256: payload }
  } catch {
    return null
  }
}

// The ninth review uses the two anchors and eight prior continuations (ARL allows ten prior layers).
const continuationMaxRecords = 9
const continuationMaxBytes = 256 * 1024

export const readDevelopmentPreviewContinuations = (root, history = {}) => {
  if (!root || !history || typeof history !== 'object' || Array.isArray(history)) return null
  const count = Object.keys(history).length
  if (count > continuationMaxRecords || Buffer.byteLength(JSON.stringify(history), 'utf8') > continuationMaxBytes) return null
  let preview = root
  const entries = []
  const seen = new Set()
  while (Object.hasOwn(history, preview.fingerprint)) {
    const parentFingerprint = preview.fingerprint
    if (seen.has(parentFingerprint)) return null
    seen.add(parentFingerprint)
    const record = history[parentFingerprint]
    if (record?.input?.edits?.length !== 1) return null
    preview = buildDevelopmentDraftSuccessor(record?.input, preview)
    const review = readSavedPreviewReview(record, preview)
    if (!review || !preview) return null
    entries.push({ parentFingerprint, preview, review, record })
    if (review.status !== 'COMPLETE') break
  }
  if (entries.length !== count || seen.has(preview.fingerprint)) return null
  return { entries, canContinue: count < continuationMaxRecords
    && (!entries.length || entries.at(-1).review.status === 'COMPLETE') }
}

export const getRuntimeOutcomeSession = async ({
  runtimeInstanceId,
  scopes,
  sessionId,
} = {}) => {
  const runtimeInstance = await getRuntimeInstance({ runtimeInstanceId, scopes })
  assertNormalOutcomeRuntime(runtimeInstance)
  const runtimeObjectId = runtimeInstance._id || runtimeInstance.id
  const currentEvidence = buildRuntimeTruthEvidence(runtimeInstance)
  const session = await findOutcomeSessionForRuntime({
    detailsRuntimeInstanceId: runtimeInstanceId,
    runtimeInstanceId: runtimeObjectId,
    sessionId: normalizeText(sessionId),
  })
  const messages = await listOutcomeMessagesForSession({
    currentEvidence,
    runtimeInstanceId: runtimeObjectId,
    sessionId,
  })
  const drafts = await listOutcomeDraftsForSession({
    currentEvidence,
    runtimeInstanceId: runtimeObjectId,
    sessionId,
  })
  const assets = await listOutcomeAssetsForRuntime({
    currentEvidence,
    runtimeInstanceId: runtimeObjectId,
    sessionId,
  })

  return {
    ...serializeCustomerOutcomeSession(session, { currentEvidence }),
    messages,
    drafts,
    assets,
  }
}

export const listRuntimeOutcomeSessionAssets = async ({
  runtimeInstanceId,
  scopes,
  sessionId,
} = {}) => {
  const runtimeInstance = await getRuntimeInstance({ runtimeInstanceId, scopes })
  assertNormalOutcomeRuntime(runtimeInstance)
  const runtimeObjectId = runtimeInstance._id || runtimeInstance.id
  const currentEvidence = buildRuntimeTruthEvidence(runtimeInstance)
  await findOutcomeSessionForRuntime({
    detailsRuntimeInstanceId: runtimeInstanceId,
    runtimeInstanceId: runtimeObjectId,
    sessionId,
  })
  return listOutcomeAssetsForRuntime({
    currentEvidence,
    runtimeInstanceId: runtimeObjectId,
    sessionId,
  })
}

export const getRuntimeOutcomeAsset = async ({
  outcomeAssetId,
  runtimeInstanceId,
  scopes,
} = {}) => {
  const runtimeInstance = await getRuntimeInstance({ runtimeInstanceId, scopes })
  assertNormalOutcomeRuntime(runtimeInstance)
  const runtimeObjectId = runtimeInstance._id || runtimeInstance.id
  const currentEvidence = buildRuntimeTruthEvidence(runtimeInstance)
  const asset = await findOutcomeAssetForRuntime({
    detailsRuntimeInstanceId: runtimeInstanceId,
    outcomeAssetId,
    runtimeInstanceId: runtimeObjectId,
  })
  const versions = await listOutcomeAssetVersionsForAsset({
    currentEvidence,
    outcomeAssetId,
    runtimeInstanceId: runtimeObjectId,
  })

  return {
    ...serializeOutcomeAssetSummary(asset, { currentEvidence }),
    versions,
  }
}

export const getRuntimeOutcomeAssetVersion = async ({
  outcomeAssetId,
  outcomeAssetVersionId,
  runtimeInstanceId,
  scopes,
} = {}) => {
  const runtimeInstance = await getRuntimeInstance({ runtimeInstanceId, scopes })
  assertNormalOutcomeRuntime(runtimeInstance)
  const runtimeObjectId = runtimeInstance._id || runtimeInstance.id
  const currentEvidence = buildRuntimeTruthEvidence(runtimeInstance)
  await findOutcomeAssetForRuntime({
    detailsRuntimeInstanceId: runtimeInstanceId,
    outcomeAssetId,
    runtimeInstanceId: runtimeObjectId,
  })
  const version = await findOutcomeAssetVersionForRuntime({
    detailsRuntimeInstanceId: runtimeInstanceId,
    outcomeAssetId,
    outcomeAssetVersionId,
    runtimeInstanceId: runtimeObjectId,
  })

  return serializeCustomerOutcomeAssetVersion(version, { currentEvidence })
}

export const getRuntimeOutcomeAssetPreview = async ({
  outcomeAssetId,
  runtimeInstanceId,
  scopes,
} = {}) => {
  const runtimeInstance = await getRuntimeInstance({ runtimeInstanceId, scopes })
  assertNormalOutcomeRuntime(runtimeInstance)
  const runtimeObjectId = runtimeInstance._id || runtimeInstance.id
  const asset = await findOutcomeAssetForRuntime({
    detailsRuntimeInstanceId: runtimeInstanceId,
    outcomeAssetId,
    runtimeInstanceId: runtimeObjectId,
  })
  const currentEvidence = buildRuntimeTruthEvidence(runtimeInstance)
  const currentVersion = await findCurrentOutcomeAssetVersion({
    actionLabel: 'preview',
    asset,
    availabilityKey: 'previewAvailable',
    missingReason: OUTCOME_STUDIO_ERROR_REASONS.OUTCOME_ASSET_PREVIEW_CONTENT_UNAVAILABLE,
    runtimeInstanceId: runtimeObjectId,
  })
  const serializedAsset = serializeOutcomeAsset(asset, { currentEvidence })
  const serializedVersion = serializeOutcomeAssetVersion(currentVersion, { currentEvidence })
  assertCustomerReadyGeneration(currentVersion, { action: 'preview this content' })
  assertOutcomeCustomerLanguage({
    action: 'preview this content',
    customerContent: currentVersion.customerContent,
    limitations: currentVersion.limitations,
    warnings: currentVersion.warnings,
  })
  assertOutcomeAssetCurrentTruth({
    actionLabel: 'preview',
    asset: serializedAsset,
    availabilityKey: 'previewAvailable',
    reason: OUTCOME_STUDIO_ERROR_REASONS.OUTCOME_ASSET_PREVIEW_BLOCKED,
    version: serializedVersion,
  })
  const previewContent = getOutcomeAssetVersionPreviewContent({
    outcomeAssetId: serializedAsset.outcomeAssetId,
    version: currentVersion,
  })

  return {
    outcomeAssetId: serializedAsset.outcomeAssetId,
    outcomeAssetVersionId: serializedVersion.outcomeAssetVersionId,
    title: serializedVersion.title || serializedAsset.title,
    versionNumber: serializedVersion.versionNumber,
    status: serializedVersion.status,
    previewAvailable: true,
    contentFormat: 'MARKDOWN',
    markdown: previewContent.markdown,
    ...(previewContent.markdownHeadingOffset === 0 ? { markdownHeadingOffset: 0 } : {}), ...(previewContent.sourceQuoteFormat === 'COMMONMARK_LITERAL_V1' ? { sourceQuoteFormat: 'COMMONMARK_LITERAL_V1' } : {}),
    sections: previewContent.sections,
    warnings: serializedVersion.warnings,
    limitations: serializedVersion.limitations,
    generatedAt: serializedVersion.generatedAt,
  }
}

export const getRuntimeOutcomeDraftPreview = async ({
  draftId,
  runtimeInstanceId,
  scopes,
  sessionId,
} = {}) => {
  const runtimeInstance = await getRuntimeInstance({ runtimeInstanceId, scopes })
  assertNormalOutcomeRuntime(runtimeInstance)
  const runtimeObjectId = runtimeInstance._id || runtimeInstance.id
  const session = await findOutcomeSessionForRuntime({
    detailsRuntimeInstanceId: runtimeInstanceId,
    runtimeInstanceId: runtimeObjectId,
    sessionId,
  })
  const currentEvidence = buildRuntimeTruthEvidence(runtimeInstance)
  const serializedSession = serializeOutcomeSession(session, { currentEvidence })

  if (serializedSession.status !== OUTCOME_STUDIO_SESSION_STATUSES.ACTIVE) {
    throw buildOutcomeDraftPreviewBlockedError({
      blockerReason: 'OUTCOME_SESSION_NOT_ACTIVE',
      draftId,
      message: 'Outcome Studio draft preview cannot run for a non-active session.',
      sessionId: serializedSession.sessionId,
    })
  }

  assertOutcomeSessionTruthCurrent({
    actionLabel: 'draft preview',
    availabilityKey: 'previewAvailable',
    session: serializedSession,
  })

  const activeDraft = await findActiveOutcomeDraftForPreview({
    draftId,
    runtimeInstanceId: runtimeObjectId,
    sessionId: serializedSession.sessionId,
  })
  const currentIteration = await findCurrentOutcomeDraftIterationForPreview({
    activeDraft,
    runtimeInstanceId: runtimeObjectId,
    sessionId: serializedSession.sessionId,
  })
  const serializedDraft = serializeOutcomeDraft(activeDraft, { currentEvidence })
  const serializedIteration = serializeOutcomeDraftIteration(currentIteration)

  if (serializedIteration.iterationNumber !== serializedDraft.currentIterationNumber) {
    throw buildOutcomeDraftPreviewBlockedError({
      blockerReason: 'OUTCOME_DRAFT_ITERATION_NUMBER_MISMATCH',
      currentIterationId: serializedIteration.draftIterationId,
      draftId: serializedDraft.draftId,
      sessionId: serializedSession.sessionId,
    })
  }

  assertOutcomeDraftPreviewCurrentTruth({
    draft: serializedDraft,
    iteration: serializedIteration,
    session: serializedSession,
  })
  assertCustomerReadyGeneration(currentIteration)
  assertOutcomeDraftPreviewValidation({
    draft: activeDraft,
    iteration: currentIteration,
    sessionId: serializedSession.sessionId,
    requestPlan: serializedSession.requestPlan,
  })

  const title = normalizeText(serializedIteration.title || serializedDraft.title) || 'Working draft'
  const previewContent = getOutcomeDraftIterationPreviewContent({
    draftId: serializedDraft.draftId,
    iteration: currentIteration,
    sessionId: serializedSession.sessionId,
  })
  assertOutcomeCustomerLanguage({
    action: 'preview this draft',
    customerContent: previewContent,
    title,
  })

  return {
    draftId: serializedDraft.draftId,
    draftIterationId: serializedIteration.draftIterationId,
    iterationNumber: serializedIteration.iterationNumber,
    title,
    previewAvailable: true,
    contentFormat: previewContent.markdown ? 'MARKDOWN' : 'SECTIONS',
    markdown: previewContent.markdown,
    ...(previewContent.markdownHeadingOffset === 0 ? { markdownHeadingOffset: 0 } : {}), ...(previewContent.sourceQuoteFormat === 'COMMONMARK_LITERAL_V1' ? { sourceQuoteFormat: 'COMMONMARK_LITERAL_V1' } : {}),
    sections: previewContent.sections,
    generatedAt: serializedIteration.generatedAt,
  }
}

export const getRuntimeOutcomeDraftCompare = async ({
  draftId,
  runtimeInstanceId,
  scopes,
  sessionId,
} = {}) => {
  const runtimeInstance = await getRuntimeInstance({ runtimeInstanceId, scopes })
  assertNormalOutcomeRuntime(runtimeInstance)
  const runtimeObjectId = runtimeInstance._id || runtimeInstance.id
  const session = await findOutcomeSessionForRuntime({
    detailsRuntimeInstanceId: runtimeInstanceId,
    runtimeInstanceId: runtimeObjectId,
    sessionId,
  })
  const currentEvidence = buildRuntimeTruthEvidence(runtimeInstance)
  const serializedSession = serializeOutcomeSession(session, { currentEvidence })

  if (serializedSession.status !== OUTCOME_STUDIO_SESSION_STATUSES.ACTIVE) {
    throw buildOutcomeDraftPreviewBlockedError({
      blockerReason: 'OUTCOME_SESSION_NOT_ACTIVE',
      draftId,
      message: 'Outcome Studio draft comparison cannot run for a non-active session.',
      sessionId: serializedSession.sessionId,
    })
  }

  assertOutcomeSessionTruthCurrent({
    actionLabel: 'draft comparison',
    availabilityKey: 'previewAvailable',
    session: serializedSession,
  })

  const activeDraft = await findActiveOutcomeDraftForPreview({
    draftId,
    runtimeInstanceId: runtimeObjectId,
    sessionId: serializedSession.sessionId,
  })
  const currentIteration = await findCurrentOutcomeDraftIterationForPreview({
    activeDraft,
    runtimeInstanceId: runtimeObjectId,
    sessionId: serializedSession.sessionId,
  })
  const serializedDraft = serializeOutcomeDraft(activeDraft, { currentEvidence })
  const serializedCurrentIteration = serializeOutcomeDraftIteration(currentIteration)

  if (serializedCurrentIteration.iterationNumber !== serializedDraft.currentIterationNumber) {
    throw buildOutcomeDraftPreviewBlockedError({
      blockerReason: 'OUTCOME_DRAFT_ITERATION_NUMBER_MISMATCH',
      currentIterationId: serializedCurrentIteration.draftIterationId,
      draftId: serializedDraft.draftId,
      sessionId: serializedSession.sessionId,
    })
  }

  assertOutcomeDraftPreviewCurrentTruth({
    draft: serializedDraft,
    iteration: serializedCurrentIteration,
    session: serializedSession,
  })
  assertCustomerReadyGeneration(currentIteration)
  assertOutcomeDraftPreviewValidation({
    draft: activeDraft,
    iteration: currentIteration,
    sessionId: serializedSession.sessionId,
    requestPlan: serializedSession.requestPlan,
  })

  const previousIterationId = normalizeText(currentIteration.previousIterationId)
  if (!previousIterationId || previousIterationId === serializedCurrentIteration.draftIterationId) {
    throw buildOutcomeDraftPreviewBlockedError({
      blockerReason: 'OUTCOME_DRAFT_PREVIOUS_ITERATION_MISSING',
      compareAvailable: false,
      currentIterationId: serializedCurrentIteration.draftIterationId,
      draftId: serializedDraft.draftId,
      message: 'Compare is unavailable until this draft has a previous version.',
      sessionId: serializedSession.sessionId,
    })
  }

  const previousQuery = OutcomeDraftIteration.findOne({
    runtimeInstanceId: runtimeObjectId,
    sessionId: serializedSession.sessionId,
    draftId: serializedDraft.draftId,
    draftIterationId: previousIterationId,
  })
  const previousIteration = typeof previousQuery?.lean === 'function'
    ? await previousQuery.lean()
    : await previousQuery

  if (!previousIteration || Number(previousIteration.iterationNumber || 0) !== serializedCurrentIteration.iterationNumber - 1) {
    throw buildOutcomeDraftPreviewBlockedError({
      blockerReason: 'OUTCOME_DRAFT_PREVIOUS_ITERATION_INVALID',
      currentIterationId: serializedCurrentIteration.draftIterationId,
      draftId: serializedDraft.draftId,
      message: 'Compare is unavailable because the immediate previous draft version could not be verified.',
      sessionId: serializedSession.sessionId,
    })
  }

  assertCustomerReadyGeneration(previousIteration)
  assertOutcomeDraftPreviewValidation({
    draft: activeDraft,
    iteration: previousIteration,
    sessionId: serializedSession.sessionId,
    requestPlan: serializedSession.requestPlan,
  })

  return {
    draftId: serializedDraft.draftId,
    compareAvailable: true,
    from: serializeDraftCompareVersion({
      draftId: serializedDraft.draftId,
      iteration: previousIteration,
      sessionId: serializedSession.sessionId,
    }),
    to: serializeDraftCompareVersion({
      draftId: serializedDraft.draftId,
      iteration: currentIteration,
      sessionId: serializedSession.sessionId,
    }),
  }
}

export const getRuntimeOutcomeStudioReadiness = async ({
  actorUserId,
  auditRequest,
  runtimeInstanceId,
  scopes,
} = {}) => {
  const outputLab = await getRuntimeOutputLab({ includeRuntimeScope: true, runtimeInstanceId, scopes })
  const truthQuality = await getRuntimeTruthQuality({
    actorUserId,
    auditRequest,
    runtimeInstanceId,
    scopes,
  })
  const sessions = await listOutcomeSessionsForRuntime(outputLab?.runtimeScope?.runtimeInstanceId || runtimeInstanceId, {
    currentEvidence: buildProjectionTruthEvidence({
      readiness: outputLab?.readiness || {},
      sourceOutput: sanitizeSourceOutputAsset({
        asset: selectSourceOutputAsset(Array.isArray(outputLab?.assets) ? outputLab.assets : []),
        readiness: outputLab?.readiness || {},
      }),
    }),
  })
  const outcomeStudio = await buildOutcomeStudioProjection({ outputLab, truthQuality, scopes, sessions })
  return buildOutcomeStudioCustomerProjection(outcomeStudio).readiness
}

export const createRuntimeOutcomeSession = async ({
  actorUserId,
  auditRequest,
  payload = {},
  runtimeInstanceId,
  scopes,
  successorOperation,
  deps = {},
} = {}) => {
  const runtimeInstance = await (deps.assertMutationPermission || assertOutcomeSessionMutationPermission)({
    actorUserId,
    runtimeInstanceId,
    scopes,
  })
  assertNormalOutcomeRuntime(runtimeInstance)

  let confirmedPlan = null
  let successor = null
  const requestedPlanId = normalizeText(payload?.planId)
  const requestedRequestId = normalizeText(payload?.requestId)
  if (requestedPlanId || requestedRequestId) {
    if (!requestedPlanId || !requestedRequestId) {
      throw createOutcomeStudioError({ status: 422, code: 'VALIDATION_ERROR',
        message: 'A confirmed request plan identity is required.', reason: 'OUTCOME_CONFIRMED_PLAN_REQUIRED' })
    }
    confirmedPlan = await OutcomeKnowledgeCompositionPlan.findOne({
      tenantId: runtimeInstance.tenantId,
      customerId: runtimeInstance.customerId,
      runtimeInstanceId: runtimeInstance._id || runtimeInstance.id,
      requestId: requestedRequestId,
      planId: requestedPlanId,
    }).lean()
    if (!confirmedPlan) {
      throw createOutcomeStudioError({ status: 404, code: 'NOT_FOUND',
        message: 'The confirmed request plan was not found for this runtime.', reason: 'OUTCOME_CONFIRMED_PLAN_NOT_FOUND' })
    }
    const claimedSuccessor = await requireOutcomeSuccessorSessionClaim({ runtime: runtimeInstance,
      requestId: requestedRequestId, planId: requestedPlanId, successorOperation })
    if (claimedSuccessor) successor = sanitizeOutcomeSuccessorLineage(projectOutcomeSuccessorLineage(claimedSuccessor))
    assertOutcomeKnowledgeCompositionPlanIntegrity(confirmedPlan)
    if (confirmedPlan.payload?.clarificationReceipt?.status !== 'PASSED'
      || confirmedPlan.payload?.clarificationReceipt?.stageKey !== 'CLARIFICATION'
      || normalizeText(confirmedPlan.payload?.clarificationReceipt?.requestId) !== requestedRequestId) {
      throw createOutcomeStudioError({ status: 409, code: 'CONFLICT',
        message: 'The request plan has no matching Clarification execution receipt.', reason: 'OUTCOME_CLARIFICATION_RECEIPT_REQUIRED' })
    }
    const existingSession = await OutcomeSession.findOne({
      tenantId: runtimeInstance.tenantId,
      customerId: runtimeInstance.customerId,
      runtimeInstanceId: runtimeInstance._id || runtimeInstance.id,
      'contextBindings.requestPlan.requestId': requestedRequestId,
      'contextBindings.requestPlan.planId': requestedPlanId,
    }).lean()
    if (existingSession) {
      if (successor && JSON.stringify(sanitizeOutcomeSuccessorLineage(existingSession.contextBindings?.successor)) !== JSON.stringify(successor)) {
        throw createOutcomeStudioError({ status: 409, code: 'CONFLICT', message: 'The saved successor session has invalid lineage.',
          reason: 'OUTCOME_SUCCESSOR_RESULT_LINEAGE_INVALID' })
      }
      const initialMessageLookup = buildConfirmedPlanMessageLookup({
        planId: requestedPlanId,
        requestId: requestedRequestId,
        runtimeInstance,
        sessionId: existingSession.sessionId,
      })
      const existingMessage = await OutcomeMessage.findOne(initialMessageLookup).lean()
      if (!existingMessage) {
        try {
          await createRuntimeOutcomeMessage({ actorUserId, auditRequest, runtimeInstanceId, scopes,
            messageId: initialMessageLookup.messageId,
            sessionId: existingSession.sessionId, payload: {
              prompt: confirmedPlan.payload.consumerIntent.originalRequest,
              requestedOutputTypeKey: confirmedPlan.requestedOutputTypeKey,
            } })
        } catch (err) {
          if (err?.code !== 11000) throw err
          const concurrentMessage = await OutcomeMessage.findOne(initialMessageLookup).lean()
          if (!concurrentMessage) throw err
        }
      }
      return serializeCustomerOutcomeSession(existingSession)
    }
  }
  if (successorOperation && !confirmedPlan) {
    throw createOutcomeStudioError({ status: 409, code: 'CONFLICT', message: 'A successor requires its exact confirmed plan.',
      reason: 'OUTCOME_SUCCESSOR_EXECUTION_CLAIM_REQUIRED' })
  }
  const sessionPayload = confirmedPlan ? {
    ...payload,
    prompt: confirmedPlan.payload.consumerIntent.originalRequest,
    requestedOutputTypeKey: confirmedPlan.requestedOutputTypeKey,
  } : payload

  const outputLab = await getRuntimeOutputLab({ includeRuntimeScope: true, runtimeInstanceId, scopes })
  const explicitRequestedOutputTypeKey = normalizeCapabilityKey(sessionPayload?.requestedOutputTypeKey)
  const { binding: discoveryPackBinding } = await resolveOutcomeStudioKnowledgePackBinding({
    query: outputLab?.runtimeScope || {},
  })
  const discoveredDeliverables = projectOutcomeStudioDeliverableDiscovery(discoveryPackBinding)
  const initialOutputContractResolution = resolveOutcomeStudioConversationOutputContract({
    prompt: normalizeText(sessionPayload?.prompt),
    deliverables: discoveredDeliverables.available,
    requestedOutputTypeKey: explicitRequestedOutputTypeKey,
  })
  if (
    initialOutputContractResolution.status !== 'RESOLVED'
    && !preservesUnavailableExplicitOutputConflict({
      explicitRequestedOutputTypeKey,
      resolution: initialOutputContractResolution,
    })
  ) {
    throwOutputContractClarification(initialOutputContractResolution)
  }
  const requestedOutputTypeKey = explicitRequestedOutputTypeKey
    || normalizeCapabilityKey(initialOutputContractResolution.selectedOutputType?.key)
  let outcomeStudio = await buildOutcomeStudioProjection({
    outputLab,
    packBinding: discoveryPackBinding,
    sourceOutputAssetId: normalizeText(sessionPayload?.sourceOutputAssetId),
    requestedOutputTypeKey,
    scopes,
  })

  if (outcomeStudio.readiness.canStartSession !== true) {
    throw createOutcomeStudioError({
      status: 409,
      code: 'CONFLICT',
      message: 'Outcome Studio session cannot start until readiness blockers are resolved.',
      reason: OUTCOME_STUDIO_ERROR_REASONS.OUTCOME_SESSION_BLOCKED,
      details: {
        readiness: outcomeStudio.readiness,
        sourceOutputAssetId: normalizeText(sessionPayload?.sourceOutputAssetId),
      },
    })
  }

  const truthQuality = await getRuntimeTruthQuality({
    actorUserId,
    auditRequest,
    runtimeInstanceId,
    scopes,
  })
  outcomeStudio = await buildOutcomeStudioProjection({
    outputLab,
    packBinding: discoveryPackBinding,
    sourceOutputAssetId: normalizeText(sessionPayload?.sourceOutputAssetId),
    requestedOutputTypeKey,
    truthQuality,
    scopes,
  })

  if (outcomeStudio.truthBinding?.truthSignature?.status !== OUTCOME_STUDIO_BINDING_STATUSES.PROJECTED) {
    throw createOutcomeStudioError({
      status: 409,
      code: 'CONFLICT',
      message: 'Outcome Studio session cannot start until current verified business information is available.',
      reason: OUTCOME_STUDIO_ERROR_REASONS.OUTCOME_SESSION_BLOCKED,
      details: {
        readiness: outcomeStudio.readiness,
        truthSignature: outcomeStudio.truthBinding?.truthSignature || {},
      },
    })
  }

  const sourceOutput = outcomeStudio.truthBinding?.sourceOutput || outcomeStudio.sourceOutputs[0]
  const requestedSourceOutputAssetId = normalizeText(sessionPayload?.sourceOutputAssetId)
  if (requestedSourceOutputAssetId && requestedSourceOutputAssetId !== sourceOutput?.outputAssetId) {
    throw createOutcomeStudioError({
      status: 409,
      code: 'CONFLICT',
      message: 'Outcome Studio session source output no longer matches the current governed source output.',
      reason: OUTCOME_STUDIO_ERROR_REASONS.OUTCOME_SESSION_BLOCKED,
      details: {
        requestedSourceOutputAssetId,
        resolvedSourceOutputAssetId: sourceOutput?.outputAssetId || '',
      },
    })
  }

  const boundAt = new Date().toISOString()
  const sessionId = buildOutcomeSessionId()
  const truthSignatureId = buildTruthSignatureId()
  const runtimeScope = getRuntimeScope(runtimeInstance)
  const resolvedRequestedOutputTypeKey = requestedOutputTypeKey || sourceOutput?.outputTypeKey
  const knowledgeContextResult = await resolveOutcomeStudioKnowledgeContext({
    query: {
      ...runtimeScope,
      environmentKey: 'PRODUCTION',
      workspaceType: DEFAULT_OUTCOME_WORKSPACE_TYPE,
      requestedOutputTypeKey: resolvedRequestedOutputTypeKey,
      resolvedAt: boundAt,
    },
  })
  const resolvedKnowledgeContext = assertOutcomeStudioKnowledgeContextReady({
    availabilityKey: 'canStartSession',
    result: knowledgeContextResult,
    reason: OUTCOME_STUDIO_ERROR_REASONS.OUTCOME_SESSION_BLOCKED,
  })
  const requestedOutputTypeLabel = normalizeText(resolvedKnowledgeContext.outputType?.label)
  const knowledgePackBinding = buildSessionKnowledgePackBinding(
    knowledgeContextResult.reasoningBinding,
    boundAt,
  )
  const outputContractResolution = completeOutputContractResolution({
    binding: knowledgeContextResult.reasoningBinding,
    context: resolvedKnowledgeContext,
    frameworkKey: runtimeScope.frameworkKey,
    frameworkVersion: runtimeScope.packageVersion,
    resolution: initialOutputContractResolution,
  })
  const truthSignature = buildSessionTruthSignature(
    outcomeStudio.truthBinding.truthSignature,
    boundAt,
    truthSignatureId,
  )
  const contextBindings = {
    ...buildOutcomeContextBindings({
      contextType: 'SESSION',
      knowledgePackBinding,
      runtimeScope,
      sessionId,
      sourceOutput,
      truthSignature,
    }),
    outputContractResolution,
    ...(successor ? { successor } : {}),
    ...(confirmedPlan ? { requestPlan: {
      requestId: requestedRequestId,
      planId: requestedPlanId,
      planFingerprint: confirmedPlan.planFingerprint,
      clarificationReceiptId: confirmedPlan.payload.clarificationReceipt.receiptId,
    }, clarificationReceipt: {
      ...confirmedPlan.payload.clarificationReceipt,
      confirmedBy: toIdString(confirmedPlan.createdBy),
      executedAt: confirmedPlan.createdAt ? new Date(confirmedPlan.createdAt).toISOString() : boundAt,
    } } : {}),
  }
  const truthSignatureRecord = new TruthSignature({
    truthSignatureId,
    sessionId,
    ...runtimeScope,
    contractVersion: OUTCOME_STUDIO_CONTRACT_VERSION,
    phase: OUTCOME_STUDIO_PHASE,
    status: truthSignature.status,
    mode: truthSignature.mode,
    persistence: truthSignature.persistence,
    currentness: truthSignature.currentness,
    sourceOutputAssetId: sourceOutput.outputAssetId,
    sourceOutputTypeKey: sourceOutput.outputTypeKey,
    sourceOutputTypeLabel: sourceOutput.outputTypeLabel,
    sourceOutputSnapshot: sourceOutput,
    evidence: truthSignature.evidence,
    missingEvidence: truthSignature.missingEvidence,
    certification: outcomeStudio.truthBinding.certification || null,
    graph: outcomeStudio.truthBinding.graph || {},
    boundBy: actorUserId,
    boundAt,
  })
  const session = new OutcomeSession({
    sessionId,
    ...runtimeScope,
    workspaceType: DEFAULT_OUTCOME_WORKSPACE_TYPE,
    contractVersion: OUTCOME_STUDIO_CONTRACT_VERSION,
    phase: OUTCOME_STUDIO_PHASE,
    status: OUTCOME_STUDIO_SESSION_STATUSES.ACTIVE,
    sourceOutputAssetId: sourceOutput.outputAssetId,
    truthSignatureId,
    sourceOutputTypeKey: sourceOutput.outputTypeKey,
    sourceOutputTypeLabel: sourceOutput.outputTypeLabel,
    requestedOutputTypeKey: resolvedRequestedOutputTypeKey,
    requestedOutputTypeLabel,
    sourceOutputSnapshot: sourceOutput,
    truthSignature,
    knowledgePackBinding,
    contextBindings,
    prompt: normalizeText(sessionPayload?.prompt),
    startedBy: actorUserId,
    startedAt: boundAt,
    lastActivityAt: boundAt,
  })
  const sessionRelationshipDocuments = createRuntimeGraphRelationshipDocuments(
    buildSessionRuntimeGraphRelationships({
      actorUserId,
      knowledgePackBinding,
      runtimeScope,
      session,
      truthSignature,
    }),
  )
  const initialMessageId = confirmedPlan
    ? buildConfirmedPlanMessageId({ planId: requestedPlanId, requestId: requestedRequestId })
    : ''
  const initialMessage = confirmedPlan ? new OutcomeMessage({
    messageId: initialMessageId,
    sessionId,
    ...runtimeScope,
    workspaceType: DEFAULT_OUTCOME_WORKSPACE_TYPE,
    contractVersion: OUTCOME_STUDIO_CONTRACT_VERSION,
    phase: OUTCOME_STUDIO_PHASE,
    role: OUTCOME_STUDIO_MESSAGE_ROLES.USER,
    status: OUTCOME_STUDIO_MESSAGE_STATUSES.SUBMITTED,
    responseStatus: OUTCOME_STUDIO_RESPONSE_STATUSES.PENDING_RESPONSE,
    prompt: confirmedPlan.payload.consumerIntent.originalRequest,
    requestedOutputTypeKey: resolvedRequestedOutputTypeKey,
    requestedOutputTypeLabel,
    sourceOutputSnapshot: sourceOutput,
    truthSignature,
    knowledgePackBinding,
    contextBindings: {
      ...buildOutcomeContextBindings({
        contextType: 'MESSAGE',
        knowledgePackBinding,
        messageId: initialMessageId,
        runtimeScope,
        sessionId,
        sourceOutput,
        truthSignature,
      }),
      outputContractResolution,
      requestPlan: { ...contextBindings.requestPlan },
      ...(successor ? { successor } : {}),
    },
    submittedBy: actorUserId,
    submittedAt: boundAt,
  }) : null
  const persistSessionAndAudit = async (dbSession = null) => {
    const saveOptions = dbSession ? { session: dbSession } : undefined
    await truthSignatureRecord.save(saveOptions)
    await session.save(saveOptions)
    if (initialMessage) await initialMessage.save(saveOptions)
    try {
      await saveRuntimeGraphRelationshipDocuments(sessionRelationshipDocuments, { dbSession })
    } catch (err) {
      err.outcomeGraphRelationshipFailure = 'session'
      throw err
    }

    try {
      await logOutcomeSessionAudit({
        action: auditService.AUDIT_ACTIONS.OUTCOME_SESSION_CREATED,
        auditRequest,
        dbSession,
        runtimeInstance,
        session,
        summary: 'Outcome Studio session created from governed runtime truth.',
        diff: {
          actorUserId,
          sessionId: session.sessionId,
          runtimeInstanceId: toIdString(runtimeInstance._id || runtimeInstance.id),
          sourceOutputAssetId: sourceOutput.outputAssetId,
          sourceOutputTypeKey: sourceOutput.outputTypeKey,
          requestedOutputTypeKey: resolvedRequestedOutputTypeKey,
          outputContractResolution: {
            contractVersion: outputContractResolution.contractVersion,
            source: outputContractResolution.source,
            outputTypeKey: normalizeText(outputContractResolution.selectedOutputType?.key),
            outputSchemaKey: normalizeText(outputContractResolution.selectedOutputSchema?.key),
            styleKey: normalizeText(outputContractResolution.selectedStyle?.key),
          },
          truthSignatureId,
          truthSignatureStatus: truthSignature.status,
          knowledgePackBindingStatus: knowledgePackBinding.status,
          activeKnowledgePackCount: knowledgePackBinding.activeCount,
          requiredKnowledgePackCount: knowledgePackBinding.requiredCount,
          runtimeGraphRelationshipCount: sessionRelationshipDocuments.length,
        },
      })
      await logOutcomeSessionAudit({
        action: auditService.AUDIT_ACTIONS.TRUTH_SIGNATURE_BOUND,
        auditRequest,
        dbSession,
        runtimeInstance,
        session,
        summary: 'Outcome Studio Truth Signature bound to session.',
        diff: {
          actorUserId,
          sessionId: session.sessionId,
          truthSignatureId,
          sourceOutputAssetId: sourceOutput.outputAssetId,
          truthSignature: {
            truthSignatureId,
            status: truthSignature.status,
            mode: truthSignature.mode,
            persistence: truthSignature.persistence,
            currentness: truthSignature.currentness,
            boundAt,
            evidence: truthSignature.evidence,
            missingEvidence: truthSignature.missingEvidence,
          },
          runtimeGraphRelationshipId: sessionRelationshipDocuments[0]?.relationshipId || '',
        },
      })
      await logOutcomeSessionAudit({
        action: auditService.AUDIT_ACTIONS.KNOWLEDGE_PACK_BOUND_TO_SESSION,
        auditRequest,
        dbSession,
        runtimeInstance,
        session,
        summary: 'Outcome Studio Knowledge Pack binding captured for session.',
        diff: {
          actorUserId,
          sessionId: session.sessionId,
          knowledgePackBinding: {
            status: knowledgePackBinding.status,
            mode: knowledgePackBinding.mode,
            resolutionSource: knowledgePackBinding.resolutionSource,
            policyKey: knowledgePackBinding.policyKey,
            policyVersion: knowledgePackBinding.policyVersion,
            manifestId: knowledgePackBinding.manifestId,
            manifestKey: knowledgePackBinding.manifestKey,
            manifestVersion: knowledgePackBinding.manifestVersion,
            boundAt,
            activeCount: knowledgePackBinding.activeCount,
            resolvedCount: knowledgePackBinding.resolvedCount,
            requiredCount: knowledgePackBinding.requiredCount,
            activePacks: knowledgePackBinding.activePacks,
            resolutionReceipt: knowledgePackBinding.resolutionReceipt,
          },
          runtimeGraphRelationshipCount: Math.max(sessionRelationshipDocuments.length - 1, 0),
        },
      })
      if (initialMessage) {
        await logOutcomeMessageAudit({
          auditRequest,
          dbSession,
          runtimeInstance,
          message: initialMessage,
          summary: 'Outcome Studio confirmed request materialized with its governed session.',
          diff: {
            actorUserId,
            sessionId,
            messageId: initialMessage.messageId,
            runtimeInstanceId: toIdString(runtimeInstance._id || runtimeInstance.id),
            sourceOutputAssetId: sourceOutput.outputAssetId,
            sourceOutputTypeKey: sourceOutput.outputTypeKey,
            requestedOutputTypeKey: resolvedRequestedOutputTypeKey,
            outputContractResolution: {
              contractVersion: outputContractResolution.contractVersion,
              source: outputContractResolution.source,
              outputTypeKey: normalizeText(outputContractResolution.selectedOutputType?.key),
              outputSchemaKey: normalizeText(outputContractResolution.selectedOutputSchema?.key),
              styleKey: normalizeText(outputContractResolution.selectedStyle?.key),
            },
            truthSignatureStatus: truthSignature.status,
            knowledgePackBindingStatus: knowledgePackBinding.status,
            promptLength: initialMessage.prompt.length,
            responseStatus: OUTCOME_STUDIO_RESPONSE_STATUSES.PENDING_RESPONSE,
          },
        })
      }
    } catch (err) {
      err.outcomeSessionAuditFailure = true
      throw err
    }
  }

  if (canUseMongoTransaction()) {
    const dbSession = await mongoose.startSession()
    try {
      await dbSession.withTransaction(async () => {
        await persistSessionAndAudit(dbSession)
      })
    } catch (err) {
      if (confirmedPlan && err?.code === 11000) {
        const concurrentSession = await OutcomeSession.findOne({
          tenantId: runtimeInstance.tenantId,
          customerId: runtimeInstance.customerId,
          runtimeInstanceId: runtimeInstance._id || runtimeInstance.id,
          'contextBindings.requestPlan.requestId': requestedRequestId,
          'contextBindings.requestPlan.planId': requestedPlanId,
        }).lean()
        if (concurrentSession) return serializeCustomerOutcomeSession(concurrentSession)
      }
      if (err?.outcomeGraphRelationshipFailure === 'session') {
        throw failGraphRelationshipClosed(err, {
          sessionId: session.sessionId,
          truthSignatureId,
        })
      }
      if (!err?.outcomeSessionAuditFailure) throw err
      throw failAuditClosed(err, {
        sessionId: session.sessionId,
        truthSignatureId,
      })
    } finally {
      await dbSession.endSession()
    }
  } else {
    try {
      await persistSessionAndAudit()
    } catch (err) {
      await deleteRuntimeGraphRelationshipDocuments(sessionRelationshipDocuments)
      if (initialMessage) await OutcomeMessage.deleteOne({ _id: initialMessage._id })
      await OutcomeSession.deleteOne({ _id: session._id })
      await TruthSignature.deleteOne({ _id: truthSignatureRecord._id })
      if (confirmedPlan && err?.code === 11000) {
        const concurrentSession = await OutcomeSession.findOne({
          tenantId: runtimeInstance.tenantId,
          customerId: runtimeInstance.customerId,
          runtimeInstanceId: runtimeInstance._id || runtimeInstance.id,
          'contextBindings.requestPlan.requestId': requestedRequestId,
          'contextBindings.requestPlan.planId': requestedPlanId,
        }).lean()
        if (concurrentSession) return serializeCustomerOutcomeSession(concurrentSession)
      }
      if (err?.outcomeGraphRelationshipFailure === 'session') {
        throw failGraphRelationshipClosed(err, {
          sessionId: session.sessionId,
          truthSignatureId,
        })
      }
      if (!err?.outcomeSessionAuditFailure) throw err
      throw failAuditClosed(err, {
        sessionId: session.sessionId,
        truthSignatureId,
      })
    }
  }

  return serializeCustomerOutcomeSession(session)
}

export const createRuntimeOutcomeMessage = async ({
  actorUserId,
  auditRequest,
  messageId: suppliedMessageId = '',
  payload = {},
  runtimeInstanceId,
  scopes,
  sessionId,
} = {}) => {
  const runtimeInstance = await assertOutcomeSessionMutationPermission({
    actorUserId,
    runtimeInstanceId,
    scopes,
  })
  assertNormalOutcomeRuntime(runtimeInstance)
  const runtimeObjectId = runtimeInstance._id || runtimeInstance.id
  const session = await findOutcomeSessionForRuntime({
    detailsRuntimeInstanceId: runtimeInstanceId,
    runtimeInstanceId: runtimeObjectId,
    sessionId,
  })
  const currentEvidence = buildRuntimeTruthEvidence(runtimeInstance)
  const serializedSession = serializeOutcomeSession(session, { currentEvidence })

  if (serializedSession.status !== OUTCOME_STUDIO_SESSION_STATUSES.ACTIVE) {
    throw createOutcomeStudioError({
      status: 409,
      code: 'CONFLICT',
      message: 'Outcome Studio request cannot be submitted to a non-active session.',
      reason: OUTCOME_STUDIO_ERROR_REASONS.OUTCOME_SESSION_BLOCKED,
      details: {
        sessionId: serializedSession.sessionId,
        status: serializedSession.status,
      },
    })
  }

  assertOutcomeSessionTruthCurrent({
    actionLabel: 'request submission',
    availabilityKey: 'promptPersistenceAvailable',
    session: serializedSession,
  })

  const submittedAt = new Date().toISOString()
  const prompt = normalizeText(payload?.prompt)
  const runtimeScope = getRuntimeScope(runtimeInstance)
  const activeDraft = await findActiveOutcomeDraftForSession({
    runtimeInstanceId: runtimeObjectId,
    sessionId: serializedSession.sessionId,
  })
  const { binding: discoveryPackBinding } = await resolveOutcomeStudioKnowledgePackBinding({
    query: {
      ...runtimeScope,
      environmentKey: 'PRODUCTION',
      workspaceType: DEFAULT_OUTCOME_WORKSPACE_TYPE,
    },
  })
  const discoveredDeliverables = projectOutcomeStudioDeliverableDiscovery(discoveryPackBinding)
  const explicitRequestedOutputTypeKey = normalizeCapabilityKey(payload?.requestedOutputTypeKey)
  const sessionOutputTypeKey = normalizeCapabilityKey(
    serializedSession.requestedOutputTypeKey || serializedSession.sourceOutputTypeKey,
  )
  let outputContractResolution = resolveOutcomeStudioConversationOutputContract({
    prompt,
    deliverables: discoveredDeliverables.available,
    requestedOutputTypeKey: explicitRequestedOutputTypeKey,
  })
  if (outputContractResolution.status !== 'RESOLVED') {
    const preserveUnavailableConflict = preservesUnavailableExplicitOutputConflict({
      explicitRequestedOutputTypeKey,
      resolution: outputContractResolution,
    })
    if (!preserveUnavailableConflict) {
      const intent = classifyOutcomeStudioRequestIntent({
        prompt,
        hasActiveDraft: Boolean(activeDraft),
      })
      if (explicitRequestedOutputTypeKey || intent.refinement !== true || !activeDraft) {
        throwOutputContractClarification(outputContractResolution)
      }
      const boundResolution = serializedSession.outputContractResolution
        || resolveOutcomeStudioConversationOutputContract({
          prompt,
          deliverables: discoveredDeliverables.available,
          requestedOutputTypeKey: sessionOutputTypeKey,
        })
      outputContractResolution = withOutputContractSource(
        boundResolution,
        serializedSession.outputContractResolution ? 'BOUND_SESSION_REFINEMENT' : 'LEGACY_BOUND_SESSION',
      )
    }
  }
  const requestedOutputTypeKey = normalizeCapabilityKey(
    outputContractResolution.selectedOutputType?.key
    || explicitRequestedOutputTypeKey
    || sessionOutputTypeKey,
  )
  if (
    !explicitRequestedOutputTypeKey
    && requestedOutputTypeKey !== sessionOutputTypeKey
  ) {
    throw createOutcomeStudioError({
      status: 409,
      code: 'CONFLICT',
      message: 'This active Outcome Studio session is bound to a different output. Start a new session before changing the output type.',
      reason: 'OUTCOME_OUTPUT_CONTRACT_SESSION_MISMATCH',
      details: {
        requestedOutputTypeKey,
        sessionOutputTypeKey,
      },
    })
  }
  const knowledgeContextResult = await resolveOutcomeStudioKnowledgeContext({
    query: {
      ...runtimeScope,
      environmentKey: 'PRODUCTION',
      workspaceType: DEFAULT_OUTCOME_WORKSPACE_TYPE,
      requestedOutputTypeKey,
      resolvedAt: submittedAt,
    },
  })
  const resolvedKnowledgeContext = assertOutcomeStudioKnowledgeContextReady({
    availabilityKey: 'promptPersistenceAvailable',
    result: knowledgeContextResult,
    reason: OUTCOME_STUDIO_ERROR_REASONS.OUTCOME_SESSION_BLOCKED,
  })
  const requestedOutputTypeLabel = normalizeText(resolvedKnowledgeContext.outputType?.label)
  const requestKnowledgePackBinding = buildSessionKnowledgePackBinding(
    knowledgeContextResult.reasoningBinding,
    submittedAt,
  )
  outputContractResolution = completeOutputContractResolution({
    binding: knowledgeContextResult.reasoningBinding,
    context: resolvedKnowledgeContext,
    frameworkKey: runtimeScope.frameworkKey,
    frameworkVersion: runtimeScope.packageVersion,
    resolution: outputContractResolution,
  })
  const messageId = normalizeText(suppliedMessageId) || buildOutcomeMessageId()
  const contextBindings = {
    ...buildOutcomeContextBindings({
      contextType: 'MESSAGE',
      knowledgePackBinding: requestKnowledgePackBinding,
      messageId,
      runtimeScope,
      sessionId: serializedSession.sessionId,
      sourceOutput: serializedSession.sourceOutput,
      truthSignature: serializedSession.truthSignature,
    }),
    outputContractResolution,
    ...(serializedSession.requestPlan
      ? { requestPlan: { ...serializedSession.requestPlan } }
      : {}),
  }
  const message = new OutcomeMessage({
    messageId,
    sessionId: serializedSession.sessionId,
    ...runtimeScope,
    workspaceType: DEFAULT_OUTCOME_WORKSPACE_TYPE,
    contractVersion: OUTCOME_STUDIO_CONTRACT_VERSION,
    phase: OUTCOME_STUDIO_PHASE,
    role: OUTCOME_STUDIO_MESSAGE_ROLES.USER,
    status: OUTCOME_STUDIO_MESSAGE_STATUSES.SUBMITTED,
    responseStatus: OUTCOME_STUDIO_RESPONSE_STATUSES.PENDING_RESPONSE,
    prompt,
    requestedOutputTypeKey,
    requestedOutputTypeLabel,
    sourceOutputSnapshot: serializedSession.sourceOutput,
    truthSignature: serializedSession.truthSignature,
    knowledgePackBinding: requestKnowledgePackBinding,
    contextBindings,
    submittedBy: actorUserId,
    submittedAt,
  })

  const persistMessageAndAudit = async (dbSession = null) => {
    const saveOptions = dbSession ? { session: dbSession } : undefined
    await message.save(saveOptions)
    try {
      await logOutcomeMessageAudit({
        auditRequest,
        dbSession,
        runtimeInstance,
        message,
        summary: 'Outcome Studio prompt submitted to governed session.',
        diff: {
          actorUserId,
          sessionId: serializedSession.sessionId,
          messageId: message.messageId,
          runtimeInstanceId: toIdString(runtimeObjectId),
          sourceOutputAssetId: serializedSession.sourceOutputAssetId,
          sourceOutputTypeKey: serializedSession.sourceOutputTypeKey,
          requestedOutputTypeKey,
          outputContractResolution: {
            contractVersion: outputContractResolution.contractVersion,
            source: outputContractResolution.source,
            outputTypeKey: normalizeText(outputContractResolution.selectedOutputType?.key),
            outputSchemaKey: normalizeText(outputContractResolution.selectedOutputSchema?.key),
            styleKey: normalizeText(outputContractResolution.selectedStyle?.key),
          },
          truthSignatureStatus: serializedSession.truthSignature.status,
          knowledgePackBindingStatus: serializedSession.knowledgePackBinding.status,
          promptLength: prompt.length,
          responseStatus: OUTCOME_STUDIO_RESPONSE_STATUSES.PENDING_RESPONSE,
        },
      })
    } catch (err) {
      err.outcomeMessageAuditFailure = true
      throw err
    }
  }

  if (canUseMongoTransaction()) {
    const dbSession = await mongoose.startSession()
    try {
      await dbSession.withTransaction(async () => {
        await persistMessageAndAudit(dbSession)
      })
    } catch (err) {
      if (!err?.outcomeMessageAuditFailure) throw err
      throw failMessageAuditClosed(err, {
        sessionId: serializedSession.sessionId,
        messageId: message.messageId,
      })
    } finally {
      await dbSession.endSession()
    }
  } else {
    try {
      await persistMessageAndAudit()
    } catch (err) {
      await OutcomeMessage.deleteOne({ _id: message._id })
      if (!err?.outcomeMessageAuditFailure) throw err
      throw failMessageAuditClosed(err, {
        sessionId: serializedSession.sessionId,
        messageId: message.messageId,
      })
    }
  }

  return serializeCustomerOutcomeMessage(message)
}

const buildDeterministicOutcomeUuid = (value) => {
  const hex = createHash('sha256').update(value).digest('hex').slice(0, 32).split('')
  hex[12] = '4'
  hex[16] = ((Number.parseInt(hex[16], 16) & 0x3) | 0x8).toString(16)
  return `${hex.slice(0, 8).join('')}-${hex.slice(8, 12).join('')}-${hex.slice(12, 16).join('')}-${hex.slice(16, 20).join('')}-${hex.slice(20).join('')}`
}

export const buildGovernedQualityChainManifest = ({ plan, requestBinding, stages, stageHistory = stages, styleSource }) => {
  let accepted
  try {
    accepted = validateOutcomeGovernedQualityChain({ plan, requestBinding, stages: stageHistory, recordedStages: stages, styleSource })
  } catch (error) {
    throw createOutcomeStudioError({
      status: 409, code: 'CONFLICT', message: error.message,
      reason: OUTCOME_STUDIO_ERROR_REASONS.OUTCOME_RESPONSE_GENERATION_BLOCKED,
      details: error.details,
    })
  }
  const normalizedStages = accepted.map(projectOutcomeGovernedQualityStageReceipt)
  return {
    contractVersion: 'outcome-studio.governed-quality-chain.v1',
    status: 'PASSED',
    requestId: requestBinding.requestId,
    planId: normalizeText(plan.planId),
    planFingerprint: normalizeText(plan.planFingerprint).toLowerCase(),
    draftId: requestBinding.draftId,
    draftIterationId: requestBinding.draftIterationId,
    stages: normalizedStages,
  }
}

export const assertGovernedDraftMatchesShapedOutput = ({ draft, iteration, shapedStage }) => {
  const accepted = buildGovernedDraftCustomerContent(shapedStage)
  const contentHash = (content) => hashOutcomeQualityStageValue(projectOutcomeCustomerContent(content))
  const list = (value) => Array.isArray(value) ? value.map(normalizeText).filter(Boolean) : []
  if (!shapedStage || normalizeText(draft?.title) !== accepted.title || normalizeText(iteration?.title) !== accepted.title
    || contentHash(iteration?.customerContent) !== contentHash(accepted.customerContent)
    || (draft?.customerContent !== undefined && contentHash(draft.customerContent) !== contentHash(accepted.customerContent))
    || [draft, iteration].some((record) => !record || !Array.isArray(record.limitations) || !Array.isArray(record.warnings)
      || JSON.stringify(list(record.limitations)) !== JSON.stringify(accepted.limitations)
      || JSON.stringify(list(record.warnings)) !== JSON.stringify([]))) {
    throw createOutcomeStudioError({ status: 409, code: 'CONFLICT', message: 'The saved governed draft does not match its accepted shaped output.',
      reason: 'OUTCOME_SUCCESSOR_RESULT_CONTENT_CHANGED' })
  }
  return accepted
}

export const persistGovernedQualityDraft = async ({
  actorUserId,
  auditRequest,
  knowledgePackBinding,
  plan,
  requestBinding,
  runtimeInstance,
  serializedMessage,
  serializedSession,
  stages,
}) => {
  const runtimeInstanceId = runtimeInstance._id || runtimeInstance.id
  const successor = sanitizeOutcomeSuccessorLineage(serializedSession.successor)
  if (successor) {
    const operation = await assertOutcomeSuccessorExecutionClaim({ operationId: successor.operationId,
      claimId: serializedSession.successorClaimId, runtimeInstanceId, requestId: plan.requestId, planId: plan.planId,
      allowedStatuses: ['GENERATING'] })
    if (JSON.stringify(sanitizeOutcomeSuccessorLineage(projectOutcomeSuccessorLineage(operation))) !== JSON.stringify(successor)) {
      throw createOutcomeStudioError({ status: 409, code: 'CONFLICT', message: 'The successor lineage does not match its claimed operation.',
        reason: 'OUTCOME_SUCCESSOR_RESULT_LINEAGE_INVALID' })
    }
  }
  const stageHistory = stages.some((stage) => Number(stage.attemptNumber) > 1)
    ? await OutcomeQualityStageExecution.find(originalOutcomeQualityStageFilter({
        runtimeInstanceId, customerId: plan.customerId, tenantId: plan.tenantId,
        requestId: requestBinding.requestId, planId: plan.planId,
        draftId: requestBinding.draftId, draftIterationId: requestBinding.draftIterationId,
      })).sort({ stageOrder: 1, attemptNumber: 1 }).lean()
    : stages
  const styleSource = await loadOutcomeGovernedQualityChainStyleSource({ plan, stages: stageHistory })
  const qualityChain = buildGovernedQualityChainManifest({ plan, requestBinding, stages, stageHistory, styleSource })
  const responseMessageId = `outcome_message_${buildDeterministicOutcomeUuid(`SS-033:RESPONSE:${qualityChain.requestId}:${qualityChain.planId}`)}`
  const readExistingResult = async () => {
    const [existingMessage, existingDraft, existingIteration] = await Promise.all([
      OutcomeMessage.findOne({ runtimeInstanceId, messageId: responseMessageId }),
      OutcomeDraft.findOne({ runtimeInstanceId, draftId: requestBinding.draftId }),
      OutcomeDraftIteration.findOne({
        runtimeInstanceId,
        draftId: requestBinding.draftId,
        draftIterationId: requestBinding.draftIterationId,
      }),
    ])
    if (!existingMessage && !existingDraft && !existingIteration) return null
    const persistedChain = sanitizeGovernedQualityChainLineage(
      toPlainObject(existingIteration)?.lineageSummary || {},
    )
    const expectedChain = sanitizeGovernedQualityChainLineage({ governedQualityChain: qualityChain })
    if (!existingMessage || !existingDraft || !existingIteration
      || normalizeText(existingMessage.phase) !== OUTCOME_STUDIO_GOVERNED_PHASE
      || normalizeText(existingDraft.phase) !== OUTCOME_STUDIO_GOVERNED_PHASE
      || normalizeText(existingIteration.phase) !== OUTCOME_STUDIO_GOVERNED_PHASE
      || JSON.stringify(persistedChain) !== JSON.stringify(expectedChain)) {
      throw createOutcomeStudioError({
        status: 409,
        code: 'CONFLICT',
        message: 'Outcome Studio found an incomplete governed draft persistence result.',
        reason: OUTCOME_STUDIO_ERROR_REASONS.OUTCOME_RESPONSE_GENERATION_BLOCKED,
        details: { blockerReason: 'OUTCOME_GOVERNED_DRAFT_PERSISTENCE_INCOMPLETE' },
      })
    }
    return {
      message: serializeCustomerOutcomeMessage(existingMessage),
      draft: serializeCustomerOutcomeDraft(existingDraft, { currentIteration: existingIteration }),
      draftIteration: serializeCustomerOutcomeDraftIteration(existingIteration, {
        draft: existingDraft,
        knowledgePackBinding: existingDraft.knowledgePackBinding,
      }),
    }
  }
  const existingResult = await readExistingResult()
  if (existingResult) return existingResult

  const generatedAt = new Date().toISOString()
  const runtimeScope = getRuntimeScope(runtimeInstance)
  const shapedStage = stages[4]
  const rlStage = stages[5]
  const { title, customerContent, limitations } = buildGovernedDraftCustomerContent(shapedStage)
  assertOutcomeCustomerLanguage({
    action: 'create this governed draft',
    customerContent,
    limitations,
    title,
  })
  const outputTypeCapabilityKey = normalizeCapabilityKey(plan.requestedOutputTypeKey)
  const outputTypeKey = normalizeToken(
    plan.payload?.governedContext?.outputType?.key
    || serializedMessage.outputContractResolution?.selectedOutputType?.key
    || serializedSession.sourceOutputTypeKey
    || plan.requestedOutputTypeKey,
  )
  const outputTypeLabel = normalizeText(
    plan.payload?.consumerIntent?.outputTypeLabel
    || serializedMessage.outputContractResolution?.selectedOutputType?.label
    || serializedSession.requestedOutputTypeLabel
    || serializedSession.sourceOutputTypeLabel
    || title,
  )
  const sourceOutputAssetId = normalizeText(
    serializedSession.sourceOutputAssetId || serializedSession.sourceOutput?.outputAssetId,
  )
  const validationSummary = buildOutcomeAssetPostValidationSnapshot({
    asset: { outcomeAssetId: requestBinding.draftId, outputTypeKey },
    customerContent,
    knowledgePackBinding,
    limitations,
    truthSignature: serializedSession.truthSignature,
    validatedAt: generatedAt,
    version: { outcomeAssetVersionId: requestBinding.draftIterationId, outputTypeKey },
  })
  if (!isOutcomePostValidationAllowed(validationSummary)) {
    throw buildCustomerContentReviewError({ action: 'create this governed draft' })
  }
  Object.assign(validationSummary, {
    validationScope: 'OUTCOME_DRAFT_ITERATION',
    outcomeAssetId: '',
    outcomeAssetVersionId: '',
    draftId: requestBinding.draftId,
    draftIterationId: requestBinding.draftIterationId,
  })
  const lineageSummary = {
    sourceOutputAssetId,
    sourceOutputTypeKey: outputTypeKey,
    sourceOutputTypeLabel: outputTypeLabel,
    generatedAt,
    grrExecutionId: normalizeText(rlStage.executionIdentity?.grrExecutionId),
    grrRuntimeArtifactId: normalizeText(rlStage.executionIdentity?.grrRuntimeArtifactId),
    grrProviderMode: 'LIVE_TEST',
    governedQualityChain: qualityChain,
    ...(successor ? { successor } : {}),
  }
  const responseMessage = new OutcomeMessage({
    messageId: responseMessageId,
    sessionId: serializedSession.sessionId,
    ...runtimeScope,
    workspaceType: DEFAULT_OUTCOME_WORKSPACE_TYPE,
    contractVersion: OUTCOME_STUDIO_CONTRACT_VERSION,
    phase: OUTCOME_STUDIO_GOVERNED_PHASE,
    role: OUTCOME_STUDIO_MESSAGE_ROLES.ASSISTANT,
    status: OUTCOME_STUDIO_MESSAGE_STATUSES.GENERATED,
    responseStatus: OUTCOME_STUDIO_RESPONSE_STATUSES.RESPONSE_GENERATED,
    prompt: customerContent.markdown,
    requestedOutputTypeKey: outputTypeCapabilityKey,
    requestedOutputTypeLabel: outputTypeLabel,
    sourceOutputSnapshot: serializedSession.sourceOutput,
    truthSignature: serializedSession.truthSignature,
    knowledgePackBinding,
    contextBindings: { governedQualityChain: qualityChain, ...(successor ? { successor } : {}) },
    submittedBy: actorUserId,
    submittedAt: generatedAt,
  })
  const outcomeDraft = new OutcomeDraft({
    draftId: requestBinding.draftId,
    sessionId: serializedSession.sessionId,
    ...runtimeScope,
    workspaceType: DEFAULT_OUTCOME_WORKSPACE_TYPE,
    assetType: DEFAULT_OUTCOME_ASSET_TYPE,
    contractVersion: OUTCOME_STUDIO_CONTRACT_VERSION,
    phase: OUTCOME_STUDIO_GOVERNED_PHASE,
    status: OUTCOME_STUDIO_DRAFT_STATUSES.ACTIVE,
    outputTypeKey,
    outputTypeCapabilityKey,
    outputTypeLabel,
    title,
    sourceOutputAssetId,
    truthSignature: serializedSession.truthSignature,
    truthSignatureId: serializedSession.truthSignatureId || serializedSession.truthSignature?.truthSignatureId,
    knowledgePackBinding,
    currentIterationId: requestBinding.draftIterationId,
    currentIterationNumber: 1,
    contextBindings: { governedQualityChain: qualityChain, ...(successor ? { successor } : {}) },
    lineageSummary,
    validationSummary,
    limitations,
    createdBy: actorUserId,
  })
  const outcomeDraftIteration = new OutcomeDraftIteration({
    draftIterationId: requestBinding.draftIterationId,
    draftId: requestBinding.draftId,
    iterationNumber: 1,
    sessionId: serializedSession.sessionId,
    ...runtimeScope,
    workspaceType: DEFAULT_OUTCOME_WORKSPACE_TYPE,
    assetType: DEFAULT_OUTCOME_ASSET_TYPE,
    contractVersion: OUTCOME_STUDIO_CONTRACT_VERSION,
    phase: OUTCOME_STUDIO_GOVERNED_PHASE,
    iterationType: OUTCOME_STUDIO_DRAFT_ITERATION_TYPES.INITIAL,
    status: OUTCOME_STUDIO_DRAFT_ITERATION_STATUSES.CURRENT,
    outputTypeKey,
    outputTypeCapabilityKey,
    outputTypeLabel,
    title,
    sourceMessageId: serializedMessage.messageId,
    responseMessageId,
    truthSignatureId: serializedSession.truthSignatureId || serializedSession.truthSignature?.truthSignatureId,
    grrExecutionId: normalizeText(rlStage.executionIdentity?.grrExecutionId),
    grrRuntimeArtifactId: normalizeText(rlStage.executionIdentity?.grrRuntimeArtifactId),
    customerContent,
    validationSummary,
    lineageSummary,
    limitations,
    generatedBy: actorUserId,
    generatedAt,
  })
  const persistedHere = { message: false, draft: false, iteration: false, sourceMessage: false }
  const persist = async (dbSession = null) => {
    const saveOptions = dbSession ? { session: dbSession } : undefined
    await responseMessage.save(saveOptions)
    if (!dbSession) persistedHere.message = true
    await outcomeDraft.save(saveOptions)
    if (!dbSession) persistedHere.draft = true
    await outcomeDraftIteration.save(saveOptions)
    if (!dbSession) persistedHere.iteration = true
    await OutcomeMessage.updateOne(
      { runtimeInstanceId, messageId: serializedMessage.messageId },
      { $set: { responseStatus: OUTCOME_STUDIO_RESPONSE_STATUSES.RESPONSE_GENERATED } },
      dbSession ? { session: dbSession } : undefined,
    )
    if (!dbSession) persistedHere.sourceMessage = true
    await logOutcomeMessageAudit({
      action: auditService.AUDIT_ACTIONS.OUTCOME_RESPONSE_GENERATED,
      auditRequest,
      dbSession,
      runtimeInstance,
      message: responseMessage,
      summary: 'Outcome Studio governed quality-chain response generated.',
      diff: {
        actorUserId,
        requestId: qualityChain.requestId,
        planId: qualityChain.planId,
        messageId: serializedMessage.messageId,
        responseMessageId,
        draftId: requestBinding.draftId,
        draftIterationId: requestBinding.draftIterationId,
        qualityStageExecutionIds: qualityChain.stages.map((stage) => stage.stageExecutionId),
      },
    })
    await logOutcomeDraftGeneratedAudit({
      auditRequest,
      dbSession,
      runtimeInstance,
      draft: outcomeDraft,
      summary: 'Outcome Studio governed quality-chain draft generated.',
      diff: {
        actorUserId,
        requestId: qualityChain.requestId,
        planId: qualityChain.planId,
        draftId: requestBinding.draftId,
        draftIterationId: requestBinding.draftIterationId,
        qualityStageExecutionIds: qualityChain.stages.map((stage) => stage.stageExecutionId),
      },
    })
  }
  if (canUseMongoTransaction()) {
    const dbSession = await mongoose.startSession()
    let transactionError = null
    try {
      await dbSession.withTransaction(async () => persist(dbSession))
    } catch (error) {
      transactionError = error
    } finally {
      await dbSession.endSession()
    }
    if (transactionError) {
      if (transactionError?.code === 11000) {
        const winner = await readExistingResult()
        if (winner) return winner
      }
      throw transactionError
    }
  } else {
    try {
      await persist()
    } catch (error) {
      if (error?.code === 11000) {
        const winner = await readExistingResult()
        if (winner) return winner
      }
      if (persistedHere.iteration) {
        await OutcomeDraftIteration.deleteOne({ draftIterationId: requestBinding.draftIterationId })
      }
      if (persistedHere.draft) await OutcomeDraft.deleteOne({ draftId: requestBinding.draftId })
      if (persistedHere.message) await OutcomeMessage.deleteOne({ messageId: responseMessageId })
      if (persistedHere.sourceMessage) {
        await OutcomeMessage.updateOne(
          { runtimeInstanceId, messageId: serializedMessage.messageId },
          { $set: { responseStatus: serializedMessage.responseStatus } },
        )
      }
      throw error
    }
  }
  return {
    message: serializeCustomerOutcomeMessage(responseMessage),
    draft: serializeCustomerOutcomeDraft(outcomeDraft, { currentIteration: outcomeDraftIteration }),
    draftIteration: serializeCustomerOutcomeDraftIteration(outcomeDraftIteration, {
      draft: outcomeDraft,
      knowledgePackBinding,
    }),
  }
}

export const executeRequestScopedQualityCheckpoint = async ({
  actorUserId,
  auditRequest,
  arlMeaningReviewProviderAdapterFactory,
  frameworkGuidanceProviderAdapterFactory,
  knowledgePackBinding,
  providerDescriptor,
  renderedExpressionRlProviderAdapterFactory,
  rlTransportReviewFingerprint,
  nativeExpressionRevisionFingerprint,
  nativeExpressionRefinementFingerprint,
  rlOutputContractReviewFingerprint,
  rlAuditViewReviewFingerprint,
  nativePresentationRevisionFingerprint,
  nativeSurfaceRevisionFingerprint,
  nativeScopedSurfaceRevisionFingerprint,
  nativeNavigationRevisionFingerprint,
  nativeAccessibilityRevisionFingerprint,
  nativeDocumentRevisionFingerprint,
  nativeSectionAlignmentRevisionFingerprint,
  nativePortableQuotationRevisionFingerprint,
  nativeVisibleQuotationRevisionFingerprint,
  nativeQuoteSpacingRevisionFingerprint,
  nativeAnswerSummaryRevisionFingerprint,
  nativeLabelledQuoteRevisionFingerprint,
  nativeQuoteLeadInRevisionFingerprint,
  nativeContextualCitationRevisionFingerprint,
  nativeEvidenceLocationRevisionFingerprint,
  rlTitleScopeReviewFingerprint,
  rlRenderingCueReviewFingerprint,
  rlReasoningReviewFingerprint,
  captureRlReasoningResponse,
  rlPlainSurfaceReviewFingerprint,
  rlOutlineReviewFingerprint,
  rlApprovedMeaningReviewFingerprint,
  rlApplicabilityReviewFingerprint,
  requestPlan,
  runtimeInstance,
  runtimeInstanceId,
  scopes,
  serializedMessage,
  serializedSession,
  workingDraftProviderAdapterFactory,
  deps = {},
}) => {
  const requestId = normalizeText(requestPlan?.requestId)
  const planId = normalizeText(requestPlan?.planId)
  const planFingerprint = normalizeText(requestPlan?.planFingerprint).toLowerCase()
  if (!requestId || !planId || !/^[a-f0-9]{64}$/.test(planFingerprint)) {
    throw createOutcomeStudioError({
      status: 409,
      code: 'CONFLICT',
      message: 'Outcome Studio request plan binding is incomplete.',
      reason: OUTCOME_STUDIO_ERROR_REASONS.OUTCOME_RESPONSE_GENERATION_BLOCKED,
      details: { blockerReason: 'OUTCOME_REQUEST_PLAN_BINDING_INCOMPLETE' },
    })
  }
  if (typeof frameworkGuidanceProviderAdapterFactory !== 'function'
    || typeof workingDraftProviderAdapterFactory !== 'function'
    || typeof arlMeaningReviewProviderAdapterFactory !== 'function'
    || typeof renderedExpressionRlProviderAdapterFactory !== 'function') {
    throw buildDraftingServiceUnavailableError()
  }
  const plan = deps.findPlan
    ? await deps.findPlan({ runtimeInstanceId, requestId, planId, planFingerprint })
    : await OutcomeKnowledgeCompositionPlan.findOne({
        runtimeInstanceId,
        requestId,
        planId,
        planFingerprint,
      }).lean()
  observeOutcomeDevelopmentCheckpoint('PLAN_VALIDATION', () => {
    if (!plan) {
      throw createOutcomeStudioError({
        status: 409,
        code: 'CONFLICT',
        message: 'Outcome Studio could not resolve the exact confirmed request plan.',
        reason: OUTCOME_STUDIO_ERROR_REASONS.OUTCOME_RESPONSE_GENERATION_BLOCKED,
        details: { blockerReason: 'OUTCOME_REQUEST_PLAN_NOT_CURRENT', requestId, planId },
      })
    }
    ;(deps.assertPlan || assertOutcomeKnowledgeCompositionPlanIntegrity)(plan)
  })
  const requestBinding = {
    requestId,
    draftId: `outcome_draft_${buildDeterministicOutcomeUuid(`SS-033:DRAFT:${requestId}:${planId}`)}`,
    draftIterationId: `outcome_draft_iteration_${buildDeterministicOutcomeUuid(`SS-033:ITERATION:1:${requestId}:${planId}`)}`,
  }
  const stageIdentity = {
    actorUserId,
    auditRequest,
    expectedPlanFingerprint: planFingerprint,
    planRecordId: toIdString(plan._id || plan.id),
    providerDescriptor,
    requestBinding,
    runtimeInstanceId,
    scopes,
  }
  const frameworkGuidance = await observeOutcomeDevelopmentCheckpoint('FRAMEWORK_GUIDANCE', () => (deps.executeFrameworkGuidance || executeOutcomeFrameworkGuidance)({
    ...stageIdentity,
    providerAdapterFactory: frameworkGuidanceProviderAdapterFactory,
  }))
  if (frameworkGuidance.stage?.status !== 'SUCCEEDED') {
    throw createOutcomeStudioError({
      status: 409,
      code: 'CONFLICT',
      message: 'Outcome Studio Framework Guidance did not complete.',
      reason: OUTCOME_STUDIO_ERROR_REASONS.OUTCOME_RESPONSE_GENERATION_BLOCKED,
      details: {
        blockerReason: frameworkGuidance.stage?.failure?.failureCode || 'FRAMEWORK_GUIDANCE_INCOMPLETE',
        requestId,
        planId,
        stageExecutionId: frameworkGuidance.stage?.stageExecutionId || '',
      },
    })
  }
  const workingDraft = await observeOutcomeDevelopmentCheckpoint('WORKING_DRAFT', () => (deps.executeWorkingDraft || executeOutcomeWorkingDraft)({
    ...stageIdentity,
    providerAdapter: workingDraftProviderAdapterFactory(),
  }))
  if (workingDraft.stage?.status !== 'SUCCEEDED') {
    throw createOutcomeStudioError({
      status: 409,
      code: 'CONFLICT',
      message: 'Outcome Studio Working Draft did not complete.',
      reason: OUTCOME_STUDIO_ERROR_REASONS.OUTCOME_RESPONSE_GENERATION_BLOCKED,
      details: {
        blockerReason: workingDraft.stage?.failure?.failureCode || 'WORKING_DRAFT_INCOMPLETE',
        requestId,
        planId,
        stageExecutionId: workingDraft.stage?.stageExecutionId || '',
      },
    })
  }
  const arlReview = await observeOutcomeDevelopmentCheckpoint('ARL_MEANING_REVIEW', () => (deps.approveWorkingDraftMeaning || approveOutcomeWorkingDraftMeaning)({
    ...stageIdentity,
    providerAdapter: arlMeaningReviewProviderAdapterFactory(),
  }))
  if (arlReview.stage?.status !== 'SUCCEEDED') {
    throw createOutcomeStudioError({
      status: 409,
      code: 'CONFLICT',
      message: 'Outcome Studio ARL Meaning Review requires resolution before the quality chain can continue.',
      reason: OUTCOME_STUDIO_ERROR_REASONS.OUTCOME_RESPONSE_GENERATION_BLOCKED,
      details: {
        blockerReason: arlReview.stage?.failure?.failureCode || 'ARL_MEANING_REVIEW_INCOMPLETE',
        requestId,
        planId,
        stageExecutionId: arlReview.stage?.stageExecutionId || '',
      },
    })
  }
  const narrativePlan = await observeOutcomeDevelopmentCheckpoint('NARRATIVE_PLAN', () => (deps.createNarrativePlan || createOutcomeNarrativePlan)(stageIdentity))
  if (narrativePlan.stage?.status !== 'SUCCEEDED') {
    throw createOutcomeStudioError({
      status: 409,
      code: 'CONFLICT',
      message: 'Outcome Studio Narrative Plan did not complete.',
      reason: OUTCOME_STUDIO_ERROR_REASONS.OUTCOME_RESPONSE_GENERATION_BLOCKED,
      details: {
        blockerReason: narrativePlan.stage?.failure?.failureCode || 'OUTCOME_NARRATIVE_PLAN_INCOMPLETE',
        requestId,
        planId,
        stageExecutionId: narrativePlan.stage?.stageExecutionId || '',
      },
    })
  }
  let shapedCandidate = await observeOutcomeDevelopmentCheckpoint('OUTPUT_SHAPING', () => (deps.createShapedCandidate || createOutcomeShapedCandidate)({
    ...stageIdentity,
    title: workingDraft.stage?.outputSnapshot?.title,
  }))
  if (nativeExpressionRevisionFingerprint || nativeExpressionRefinementFingerprint || nativePresentationRevisionFingerprint || nativeSurfaceRevisionFingerprint || nativeScopedSurfaceRevisionFingerprint || nativeNavigationRevisionFingerprint || nativeAccessibilityRevisionFingerprint || nativeDocumentRevisionFingerprint || nativeSectionAlignmentRevisionFingerprint || nativePortableQuotationRevisionFingerprint || nativeVisibleQuotationRevisionFingerprint || nativeQuoteSpacingRevisionFingerprint || nativeAnswerSummaryRevisionFingerprint || nativeLabelledQuoteRevisionFingerprint || nativeQuoteLeadInRevisionFingerprint || nativeContextualCitationRevisionFingerprint || nativeEvidenceLocationRevisionFingerprint) {
    shapedCandidate = await observeOutcomeDevelopmentCheckpoint('EXPRESSION_REVISION', () =>
      (deps.createShapedCandidateRevision || createOutcomeShapedCandidateRevision)({ ...stageIdentity,
        expressionProfileVersion: nativeEvidenceLocationRevisionFingerprint ? 'native-readable-expression.v17' : nativeContextualCitationRevisionFingerprint ? 'native-readable-expression.v16' : nativeQuoteLeadInRevisionFingerprint ? 'native-readable-expression.v15' : nativeLabelledQuoteRevisionFingerprint ? 'native-readable-expression.v14' : nativeAnswerSummaryRevisionFingerprint ? 'native-readable-expression.v13' : nativeQuoteSpacingRevisionFingerprint ? 'native-readable-expression.v12' : nativeVisibleQuotationRevisionFingerprint ? 'native-readable-expression.v11' : nativePortableQuotationRevisionFingerprint ? 'native-readable-expression.v10' : nativeSectionAlignmentRevisionFingerprint ? 'native-readable-expression.v9' : nativeDocumentRevisionFingerprint ? 'native-readable-expression.v8' : nativeAccessibilityRevisionFingerprint ? 'native-readable-expression.v7' : nativeNavigationRevisionFingerprint ? 'native-readable-expression.v6' : nativeScopedSurfaceRevisionFingerprint ? 'native-readable-expression.v5' : nativeSurfaceRevisionFingerprint ? 'native-readable-expression.v4' : nativePresentationRevisionFingerprint ? 'native-readable-expression.v3'
          : nativeExpressionRefinementFingerprint ? 'native-readable-expression.v2' : 'native-readable-expression.v1',
        expectedFailedRlFingerprint: nativeEvidenceLocationRevisionFingerprint || nativeContextualCitationRevisionFingerprint || nativeQuoteLeadInRevisionFingerprint || nativeLabelledQuoteRevisionFingerprint || nativeAnswerSummaryRevisionFingerprint || nativeQuoteSpacingRevisionFingerprint || nativeVisibleQuotationRevisionFingerprint || nativePortableQuotationRevisionFingerprint || nativeSectionAlignmentRevisionFingerprint || nativeDocumentRevisionFingerprint || nativeAccessibilityRevisionFingerprint || nativeNavigationRevisionFingerprint || nativeScopedSurfaceRevisionFingerprint || nativeSurfaceRevisionFingerprint || nativePresentationRevisionFingerprint || nativeExpressionRefinementFingerprint || nativeExpressionRevisionFingerprint }))
  }
  if (shapedCandidate.stage?.status !== 'SUCCEEDED') {
    throw createOutcomeStudioError({
      status: 409,
      code: 'CONFLICT',
      message: 'Outcome Studio Output Shaping did not complete.',
      reason: OUTCOME_STUDIO_ERROR_REASONS.OUTCOME_RESPONSE_GENERATION_BLOCKED,
      details: {
        blockerReason: shapedCandidate.stage?.failure?.failureCode || 'OUTPUT_SHAPING_INCOMPLETE',
        requestId,
        planId,
        stageExecutionId: shapedCandidate.stage?.stageExecutionId || '',
      },
    })
  }
  const renderedExpressionRl = await observeOutcomeDevelopmentCheckpoint('RENDERED_EXPRESSION_RL', () => (deps.executeRenderedExpressionRl || executeOutcomeRenderedExpressionRl)({
    ...stageIdentity,
    providerAdapter: renderedExpressionRlProviderAdapterFactory(),
    ...(rlTransportReviewFingerprint ? { transportReviewFingerprint: rlTransportReviewFingerprint } : {}),
    ...(rlOutputContractReviewFingerprint ? { selectedOutputReviewFingerprint: rlOutputContractReviewFingerprint } : {}),
    ...(rlAuditViewReviewFingerprint ? { auditViewReviewFingerprint: rlAuditViewReviewFingerprint } : {}),
    ...(rlPlainSurfaceReviewFingerprint ? { plainSurfaceReviewFingerprint: rlPlainSurfaceReviewFingerprint } : {}),
    ...(rlOutlineReviewFingerprint ? { outlineReviewFingerprint: rlOutlineReviewFingerprint } : {}),
    ...(rlApprovedMeaningReviewFingerprint ? { approvedMeaningReviewFingerprint: rlApprovedMeaningReviewFingerprint } : {}),
    ...(rlApplicabilityReviewFingerprint ? { applicabilityReviewFingerprint: rlApplicabilityReviewFingerprint } : {}),
    ...(rlTitleScopeReviewFingerprint ? { schemaTitleReviewFingerprint: rlTitleScopeReviewFingerprint } : {}),
    ...(rlRenderingCueReviewFingerprint ? { renderingCueReviewFingerprint: rlRenderingCueReviewFingerprint } : {}),
    ...(rlReasoningReviewFingerprint ? { reasoningReviewFingerprint: rlReasoningReviewFingerprint } : {}),
    ...(captureRlReasoningResponse ? { captureRlReasoningResponse } : {}),
  }))
  if (renderedExpressionRl.stage?.status !== 'SUCCEEDED') {
    throw createOutcomeStudioError({
      status: 409,
      code: 'CONFLICT',
      message: 'Outcome Studio Rendered-Expression Review requires resolution before finalisation.',
      reason: OUTCOME_STUDIO_ERROR_REASONS.OUTCOME_RESPONSE_GENERATION_BLOCKED,
      details: {
        blockerReason: renderedExpressionRl.stage?.failure?.failureCode || 'RENDERED_EXPRESSION_RL_INCOMPLETE',
        requestId,
        planId,
        stageExecutionId: renderedExpressionRl.stage?.stageExecutionId || '',
      },
    })
  }
  return observeOutcomeDevelopmentCheckpoint('STUDIO_DRAFT_PERSIST', () => (deps.persistGovernedQualityDraft || persistGovernedQualityDraft)({
    actorUserId,
    auditRequest,
    knowledgePackBinding,
    plan,
    requestBinding,
    runtimeInstance,
    serializedMessage,
    serializedSession,
    stages: [
      frameworkGuidance.stage,
      workingDraft.stage,
      arlReview.stage,
      narrativePlan.stage,
      shapedCandidate.stage,
      renderedExpressionRl.stage,
    ],
  }))
}

export const generateRuntimeOutcomeResponse = async ({
  actorUserId,
  auditRequest,
  arlMeaningReviewProviderAdapterFactory,
  allowReadyWithGaps = false,
  developmentComparison,
  developmentDraftPreview,
  developmentPreviewReview,
  developmentPreviewPairReview,
  developmentPreviewSuccessor,
  developmentPreviewAdopt,
  developmentRlTransportReview,
  developmentNativeExpressionRevision,
  developmentNativeExpressionRefinement,
  developmentRlOutputContractReview,
  developmentRlAuditViewReview,
  developmentNativePresentationRevision,
  developmentNativeSurfaceRevision,
  developmentNativeScopedSurfaceRevision,
  developmentNativeNavigationRevision,
  developmentNativeAccessibilityRevision,
  developmentNativeDocumentRevision,
  developmentRlApplicabilityReview,
  developmentNativeSectionAlignmentRevision,
  developmentNativePortableQuotationRevision,
  developmentNativeVisibleQuotationRevision,
  developmentNativeQuoteSpacingRevision,
  developmentNativeAnswerSummaryRevision,
  developmentNativeLabelledQuoteRevision,
  developmentNativeQuoteLeadInRevision,
  developmentNativeContextualCitationRevision,
  developmentRlTitleScopeReview,
  developmentRlRenderingCueReview,
  developmentRlReasoningReview,
  developmentNativeEvidenceLocationRevision,
  developmentRlPlainSurfaceReview,
  developmentRlOutlineReview,
  developmentRlApprovedMeaningReview,
  executionMode,
  frameworkGuidanceProviderAdapterFactory,
  providerAdapter,
  providerDescriptor,
  renderedExpressionRlProviderAdapterFactory,
  runtimeInstanceId,
  scopes,
  sessionId,
  messageId,
  workingDraftProviderAdapterFactory,
  successorOperation,
  deps = {},
} = {}) => {
  const runtimeInstance = await (deps.assertMutationPermission || assertOutcomeSessionMutationPermission)({
    actorUserId,
    runtimeInstanceId,
    scopes,
  })
  assertNormalOutcomeRuntime(runtimeInstance)
  const runtimeObjectId = runtimeInstance._id || runtimeInstance.id
  const session = await findOutcomeSessionForRuntime({
    detailsRuntimeInstanceId: runtimeInstanceId,
    runtimeInstanceId: runtimeObjectId,
    sessionId,
  })
  const currentEvidence = buildRuntimeTruthEvidence(runtimeInstance)
  const serializedSession = serializeOutcomeSession(session, { currentEvidence })
  if (session.contextBindings?.developmentPreviewAdoption && (developmentDraftPreview || developmentPreviewReview
    || developmentPreviewPairReview || developmentPreviewSuccessor)) {
    throw createOutcomeStudioError({ status: 409, code: 'CONFLICT', message: 'The passed preview has already continued to the governed draft.',
      reason: 'DEVELOPMENT_PREVIEW_ALREADY_ADOPTED' })
  }
  let adoptionRecord
  if (developmentNativeEvidenceLocationRevision && (!developmentParagraphComparisonEnabled()
    || !session.contextBindings?.developmentPreviewAdoption || developmentRlTransportReview || developmentPreviewAdopt
    || developmentNativeExpressionRevision || developmentNativeExpressionRefinement || developmentNativePresentationRevision
    || developmentNativeSurfaceRevision || developmentNativeScopedSurfaceRevision || developmentNativeNavigationRevision
    || developmentRlOutputContractReview || developmentRlAuditViewReview || developmentRlPlainSurfaceReview || developmentRlOutlineReview
    || developmentRlReasoningReview || developmentRlRenderingCueReview || developmentNativeContextualCitationRevision || developmentNativeQuoteLeadInRevision || developmentRlTitleScopeReview || developmentNativeLabelledQuoteRevision || developmentNativeAnswerSummaryRevision || developmentNativeQuoteSpacingRevision || developmentNativeVisibleQuotationRevision || developmentNativePortableQuotationRevision || developmentNativeSectionAlignmentRevision || developmentRlApplicabilityReview || developmentNativeDocumentRevision || developmentNativeAccessibilityRevision || developmentRlApprovedMeaningReview || developmentComparison || developmentDraftPreview || developmentPreviewReview
    || developmentPreviewPairReview || developmentPreviewSuccessor || allowReadyWithGaps)) {
    throw createOutcomeStudioError({ status: 409, code: 'CONFLICT', message: 'The quotation-location revision requires its exact saved reviewed draft.',
      reason: 'NATIVE_EXPRESSION_REVISION_INVALID' })
  }
  if (developmentRlReasoningReview && (!developmentParagraphComparisonEnabled()
    || !session.contextBindings?.developmentPreviewAdoption || developmentRlTransportReview || developmentPreviewAdopt
    || developmentNativeExpressionRevision || developmentNativeExpressionRefinement || developmentNativePresentationRevision
    || developmentNativeSurfaceRevision || developmentNativeScopedSurfaceRevision || developmentNativeNavigationRevision
    || developmentRlOutputContractReview || developmentRlAuditViewReview || developmentRlPlainSurfaceReview || developmentRlOutlineReview
    || developmentRlRenderingCueReview || developmentNativeContextualCitationRevision || developmentNativeQuoteLeadInRevision || developmentRlTitleScopeReview || developmentNativeLabelledQuoteRevision || developmentNativeAnswerSummaryRevision || developmentNativeQuoteSpacingRevision || developmentNativeVisibleQuotationRevision || developmentNativePortableQuotationRevision || developmentNativeSectionAlignmentRevision || developmentRlApplicabilityReview || developmentNativeDocumentRevision || developmentNativeAccessibilityRevision || developmentRlApprovedMeaningReview || developmentComparison || developmentDraftPreview || developmentPreviewReview
    || developmentPreviewPairReview || developmentPreviewSuccessor || allowReadyWithGaps)) {
    throw createOutcomeStudioError({ status: 409, code: 'CONFLICT', message: 'The explicit-reasoning review requires its exact saved reviewed draft.',
      reason: 'NATIVE_EXPRESSION_REVISION_INVALID' })
  }
  if (developmentRlRenderingCueReview && (!developmentParagraphComparisonEnabled()
    || !session.contextBindings?.developmentPreviewAdoption || developmentRlTransportReview || developmentPreviewAdopt
    || developmentNativeExpressionRevision || developmentNativeExpressionRefinement || developmentNativePresentationRevision
    || developmentNativeSurfaceRevision || developmentNativeScopedSurfaceRevision || developmentNativeNavigationRevision
    || developmentRlOutputContractReview || developmentRlAuditViewReview || developmentRlPlainSurfaceReview || developmentRlOutlineReview
    || developmentNativeContextualCitationRevision || developmentNativeQuoteLeadInRevision || developmentRlTitleScopeReview || developmentNativeLabelledQuoteRevision || developmentNativeAnswerSummaryRevision || developmentNativeQuoteSpacingRevision || developmentNativeVisibleQuotationRevision || developmentNativePortableQuotationRevision || developmentNativeSectionAlignmentRevision || developmentRlApplicabilityReview || developmentNativeDocumentRevision || developmentNativeAccessibilityRevision || developmentRlApprovedMeaningReview || developmentComparison || developmentDraftPreview || developmentPreviewReview
    || developmentPreviewPairReview || developmentPreviewSuccessor || allowReadyWithGaps)) {
    throw createOutcomeStudioError({ status: 409, code: 'CONFLICT', message: 'The rendering-cue review requires its exact saved reviewed draft.',
      reason: 'NATIVE_EXPRESSION_REVISION_INVALID' })
  }
  if (developmentRlTitleScopeReview && (!developmentParagraphComparisonEnabled()
    || !session.contextBindings?.developmentPreviewAdoption || developmentRlTransportReview || developmentPreviewAdopt
    || developmentNativeExpressionRevision || developmentNativeExpressionRefinement || developmentNativePresentationRevision
    || developmentNativeSurfaceRevision || developmentNativeScopedSurfaceRevision || developmentNativeNavigationRevision
    || developmentRlOutputContractReview || developmentRlAuditViewReview || developmentRlPlainSurfaceReview || developmentRlOutlineReview
    || developmentNativeLabelledQuoteRevision || developmentNativeAnswerSummaryRevision || developmentNativeQuoteSpacingRevision || developmentNativeVisibleQuotationRevision || developmentNativePortableQuotationRevision || developmentNativeSectionAlignmentRevision || developmentRlApplicabilityReview || developmentNativeDocumentRevision || developmentNativeAccessibilityRevision || developmentRlApprovedMeaningReview || developmentComparison || developmentDraftPreview || developmentPreviewReview
    || developmentPreviewPairReview || developmentPreviewSuccessor || allowReadyWithGaps)) {
    throw createOutcomeStudioError({ status: 409, code: 'CONFLICT', message: 'The title-scope review requires its exact saved reviewed draft.',
      reason: 'NATIVE_EXPRESSION_REVISION_INVALID' })
  }
  if (developmentNativeContextualCitationRevision && (!developmentParagraphComparisonEnabled()
    || !session.contextBindings?.developmentPreviewAdoption || developmentRlTransportReview || developmentPreviewAdopt
    || developmentNativeExpressionRevision || developmentNativeExpressionRefinement || developmentNativePresentationRevision
    || developmentNativeSurfaceRevision || developmentNativeScopedSurfaceRevision || developmentNativeNavigationRevision
    || developmentRlOutputContractReview || developmentRlAuditViewReview || developmentRlPlainSurfaceReview || developmentRlOutlineReview
    || developmentNativeQuoteLeadInRevision || developmentRlTitleScopeReview || developmentNativeLabelledQuoteRevision || developmentNativeAnswerSummaryRevision || developmentNativeQuoteSpacingRevision || developmentNativeVisibleQuotationRevision || developmentNativePortableQuotationRevision || developmentNativeSectionAlignmentRevision || developmentRlApplicabilityReview || developmentNativeDocumentRevision || developmentNativeAccessibilityRevision || developmentRlApprovedMeaningReview || developmentComparison || developmentDraftPreview || developmentPreviewReview
    || developmentPreviewPairReview || developmentPreviewSuccessor || allowReadyWithGaps)) {
    throw createOutcomeStudioError({ status: 409, code: 'CONFLICT', message: 'The contextual-citation revision requires its exact saved reviewed draft.',
      reason: 'NATIVE_EXPRESSION_REVISION_INVALID' })
  }
  if (developmentNativeQuoteLeadInRevision && (!developmentParagraphComparisonEnabled()
    || !session.contextBindings?.developmentPreviewAdoption || developmentRlTransportReview || developmentPreviewAdopt
    || developmentNativeExpressionRevision || developmentNativeExpressionRefinement || developmentNativePresentationRevision
    || developmentNativeSurfaceRevision || developmentNativeScopedSurfaceRevision || developmentNativeNavigationRevision
    || developmentRlOutputContractReview || developmentRlAuditViewReview || developmentRlPlainSurfaceReview || developmentRlOutlineReview
    || developmentRlTitleScopeReview || developmentNativeLabelledQuoteRevision || developmentNativeAnswerSummaryRevision || developmentNativeQuoteSpacingRevision || developmentNativeVisibleQuotationRevision || developmentNativePortableQuotationRevision || developmentNativeSectionAlignmentRevision || developmentRlApplicabilityReview || developmentNativeDocumentRevision || developmentNativeAccessibilityRevision || developmentRlApprovedMeaningReview || developmentComparison || developmentDraftPreview || developmentPreviewReview
    || developmentPreviewPairReview || developmentPreviewSuccessor || allowReadyWithGaps)) {
    throw createOutcomeStudioError({ status: 409, code: 'CONFLICT', message: 'The quotation lead-in revision requires its exact saved reviewed draft.',
      reason: 'NATIVE_EXPRESSION_REVISION_INVALID' })
  }
  if (developmentNativeLabelledQuoteRevision && (!developmentParagraphComparisonEnabled()
    || !session.contextBindings?.developmentPreviewAdoption || developmentRlTransportReview || developmentPreviewAdopt
    || developmentNativeExpressionRevision || developmentNativeExpressionRefinement || developmentNativePresentationRevision
    || developmentNativeSurfaceRevision || developmentNativeScopedSurfaceRevision || developmentNativeNavigationRevision
    || developmentRlOutputContractReview || developmentRlAuditViewReview || developmentRlPlainSurfaceReview || developmentRlOutlineReview
    || developmentNativeAnswerSummaryRevision || developmentNativeQuoteSpacingRevision || developmentNativeVisibleQuotationRevision || developmentNativePortableQuotationRevision || developmentNativeSectionAlignmentRevision || developmentRlApplicabilityReview || developmentNativeDocumentRevision || developmentNativeAccessibilityRevision || developmentRlApprovedMeaningReview || developmentComparison || developmentDraftPreview || developmentPreviewReview
    || developmentPreviewPairReview || developmentPreviewSuccessor || allowReadyWithGaps)) {
    throw createOutcomeStudioError({ status: 409, code: 'CONFLICT', message: 'The labelled-quotation revision requires its exact saved reviewed draft.',
      reason: 'NATIVE_EXPRESSION_REVISION_INVALID' })
  }
  if (developmentNativeAnswerSummaryRevision && (!developmentParagraphComparisonEnabled()
    || !session.contextBindings?.developmentPreviewAdoption || developmentRlTransportReview || developmentPreviewAdopt
    || developmentNativeExpressionRevision || developmentNativeExpressionRefinement || developmentNativePresentationRevision
    || developmentNativeSurfaceRevision || developmentNativeScopedSurfaceRevision || developmentNativeNavigationRevision
    || developmentRlOutputContractReview || developmentRlAuditViewReview || developmentRlPlainSurfaceReview || developmentRlOutlineReview
    || developmentNativeQuoteSpacingRevision || developmentNativeVisibleQuotationRevision || developmentNativePortableQuotationRevision || developmentNativeSectionAlignmentRevision || developmentRlApplicabilityReview || developmentNativeDocumentRevision || developmentNativeAccessibilityRevision || developmentRlApprovedMeaningReview || developmentComparison || developmentDraftPreview || developmentPreviewReview
    || developmentPreviewPairReview || developmentPreviewSuccessor || allowReadyWithGaps)) {
    throw createOutcomeStudioError({ status: 409, code: 'CONFLICT', message: 'The answer-summary revision requires its exact saved reviewed draft.',
      reason: 'NATIVE_EXPRESSION_REVISION_INVALID' })
  }
  if (developmentNativeQuoteSpacingRevision && (!developmentParagraphComparisonEnabled()
    || !session.contextBindings?.developmentPreviewAdoption || developmentRlTransportReview || developmentPreviewAdopt
    || developmentNativeExpressionRevision || developmentNativeExpressionRefinement || developmentNativePresentationRevision
    || developmentNativeSurfaceRevision || developmentNativeScopedSurfaceRevision || developmentNativeNavigationRevision
    || developmentRlOutputContractReview || developmentRlAuditViewReview || developmentRlPlainSurfaceReview || developmentRlOutlineReview
    || developmentNativeVisibleQuotationRevision || developmentNativePortableQuotationRevision || developmentNativeSectionAlignmentRevision || developmentRlApplicabilityReview || developmentNativeDocumentRevision || developmentNativeAccessibilityRevision || developmentRlApprovedMeaningReview || developmentComparison || developmentDraftPreview || developmentPreviewReview
    || developmentPreviewPairReview || developmentPreviewSuccessor || allowReadyWithGaps)) {
    throw createOutcomeStudioError({ status: 409, code: 'CONFLICT', message: 'The quote-spacing revision requires its exact saved reviewed draft.',
      reason: 'NATIVE_EXPRESSION_REVISION_INVALID' })
  }
  if (developmentNativeVisibleQuotationRevision && (!developmentParagraphComparisonEnabled()
    || !session.contextBindings?.developmentPreviewAdoption || developmentRlTransportReview || developmentPreviewAdopt
    || developmentNativeExpressionRevision || developmentNativeExpressionRefinement || developmentNativePresentationRevision
    || developmentNativeSurfaceRevision || developmentNativeScopedSurfaceRevision || developmentNativeNavigationRevision
    || developmentRlOutputContractReview || developmentRlAuditViewReview || developmentRlPlainSurfaceReview || developmentRlOutlineReview
    || developmentNativePortableQuotationRevision || developmentNativeSectionAlignmentRevision || developmentRlApplicabilityReview || developmentNativeDocumentRevision || developmentNativeAccessibilityRevision || developmentRlApprovedMeaningReview || developmentComparison || developmentDraftPreview || developmentPreviewReview
    || developmentPreviewPairReview || developmentPreviewSuccessor || allowReadyWithGaps)) {
    throw createOutcomeStudioError({ status: 409, code: 'CONFLICT', message: 'The visible-quotation review revision requires its exact saved reviewed draft.',
      reason: 'NATIVE_EXPRESSION_REVISION_INVALID' })
  }
  if (developmentNativePortableQuotationRevision && (!developmentParagraphComparisonEnabled()
    || !session.contextBindings?.developmentPreviewAdoption || developmentRlTransportReview || developmentPreviewAdopt
    || developmentNativeExpressionRevision || developmentNativeExpressionRefinement || developmentNativePresentationRevision
    || developmentNativeSurfaceRevision || developmentNativeScopedSurfaceRevision || developmentNativeNavigationRevision
    || developmentRlOutputContractReview || developmentRlAuditViewReview || developmentRlPlainSurfaceReview || developmentRlOutlineReview
    || developmentNativeSectionAlignmentRevision || developmentRlApplicabilityReview || developmentNativeDocumentRevision || developmentNativeAccessibilityRevision || developmentRlApprovedMeaningReview || developmentComparison || developmentDraftPreview || developmentPreviewReview
    || developmentPreviewPairReview || developmentPreviewSuccessor || allowReadyWithGaps)) {
    throw createOutcomeStudioError({ status: 409, code: 'CONFLICT', message: 'The portable-quotation revision requires its exact saved reviewed draft.',
      reason: 'NATIVE_EXPRESSION_REVISION_INVALID' })
  }
  if (developmentNativeSectionAlignmentRevision && (!developmentParagraphComparisonEnabled()
    || !session.contextBindings?.developmentPreviewAdoption || developmentRlTransportReview || developmentPreviewAdopt
    || developmentNativeExpressionRevision || developmentNativeExpressionRefinement || developmentNativePresentationRevision
    || developmentNativeSurfaceRevision || developmentNativeScopedSurfaceRevision || developmentNativeNavigationRevision
    || developmentRlOutputContractReview || developmentRlAuditViewReview || developmentRlPlainSurfaceReview || developmentRlOutlineReview
    || developmentRlApplicabilityReview || developmentNativeDocumentRevision || developmentNativeAccessibilityRevision || developmentRlApprovedMeaningReview || developmentComparison || developmentDraftPreview || developmentPreviewReview
    || developmentPreviewPairReview || developmentPreviewSuccessor || allowReadyWithGaps)) {
    throw createOutcomeStudioError({ status: 409, code: 'CONFLICT', message: 'The section-alignment revision requires its exact saved reviewed draft.',
      reason: 'NATIVE_EXPRESSION_REVISION_INVALID' })
  }
  if (developmentRlApplicabilityReview && (!developmentParagraphComparisonEnabled()
    || !session.contextBindings?.developmentPreviewAdoption || developmentRlTransportReview || developmentPreviewAdopt
    || developmentNativeExpressionRevision || developmentNativeExpressionRefinement || developmentNativePresentationRevision
    || developmentNativeSurfaceRevision || developmentNativeScopedSurfaceRevision || developmentNativeNavigationRevision
    || developmentRlOutputContractReview || developmentRlAuditViewReview || developmentRlPlainSurfaceReview || developmentRlOutlineReview
    || developmentNativeDocumentRevision || developmentNativeAccessibilityRevision || developmentRlApprovedMeaningReview || developmentComparison || developmentDraftPreview || developmentPreviewReview
    || developmentPreviewPairReview || developmentPreviewSuccessor || allowReadyWithGaps)) {
    throw createOutcomeStudioError({ status: 409, code: 'CONFLICT', message: 'The separate applicability review requires its exact saved reviewed draft.',
      reason: 'NATIVE_EXPRESSION_REVISION_INVALID' })
  }
  if (developmentNativeDocumentRevision && (!developmentParagraphComparisonEnabled()
    || !session.contextBindings?.developmentPreviewAdoption || developmentRlTransportReview || developmentPreviewAdopt
    || developmentNativeExpressionRevision || developmentNativeExpressionRefinement || developmentNativePresentationRevision
    || developmentNativeSurfaceRevision || developmentNativeScopedSurfaceRevision || developmentNativeNavigationRevision
    || developmentRlOutputContractReview || developmentRlAuditViewReview || developmentRlPlainSurfaceReview || developmentRlOutlineReview
    || developmentNativeAccessibilityRevision || developmentRlApprovedMeaningReview || developmentComparison || developmentDraftPreview || developmentPreviewReview
    || developmentPreviewPairReview || developmentPreviewSuccessor || allowReadyWithGaps)) {
    throw createOutcomeStudioError({ status: 409, code: 'CONFLICT', message: 'The document-heading revision requires its exact saved reviewed draft.',
      reason: 'NATIVE_EXPRESSION_REVISION_INVALID' })
  }
  if (developmentNativeAccessibilityRevision && (!developmentParagraphComparisonEnabled()
    || !session.contextBindings?.developmentPreviewAdoption || developmentRlTransportReview || developmentPreviewAdopt
    || developmentNativeExpressionRevision || developmentNativeExpressionRefinement || developmentNativePresentationRevision
    || developmentNativeSurfaceRevision || developmentNativeScopedSurfaceRevision || developmentNativeNavigationRevision
    || developmentRlOutputContractReview || developmentRlAuditViewReview || developmentRlPlainSurfaceReview || developmentRlOutlineReview
    || developmentRlApprovedMeaningReview || developmentComparison || developmentDraftPreview || developmentPreviewReview
    || developmentPreviewPairReview || developmentPreviewSuccessor || allowReadyWithGaps)) {
    throw createOutcomeStudioError({ status: 409, code: 'CONFLICT', message: 'The accessibility revision requires its exact saved reviewed draft.',
      reason: 'NATIVE_EXPRESSION_REVISION_INVALID' })
  }
  if (developmentRlApprovedMeaningReview && (!developmentParagraphComparisonEnabled()
    || !session.contextBindings?.developmentPreviewAdoption || developmentRlTransportReview || developmentPreviewAdopt
    || developmentNativeExpressionRevision || developmentNativeExpressionRefinement || developmentNativePresentationRevision
    || developmentNativeSurfaceRevision || developmentNativeScopedSurfaceRevision || developmentNativeNavigationRevision
    || developmentRlOutputContractReview || developmentRlAuditViewReview || developmentRlPlainSurfaceReview || developmentRlOutlineReview
    || developmentComparison || developmentDraftPreview || developmentPreviewReview || developmentPreviewPairReview
    || developmentPreviewSuccessor || allowReadyWithGaps)) {
    throw createOutcomeStudioError({ status: 409, code: 'CONFLICT', message: 'The approved-meaning comparison requires its exact saved reviewed draft.',
      reason: 'RL_TRANSPORT_REVIEW_INVALID' })
  }
  if (developmentNativeNavigationRevision && (!developmentParagraphComparisonEnabled()
    || !session.contextBindings?.developmentPreviewAdoption || developmentRlTransportReview || developmentPreviewAdopt
    || developmentNativeExpressionRevision || developmentNativeExpressionRefinement || developmentNativePresentationRevision
    || developmentNativeSurfaceRevision || developmentNativeScopedSurfaceRevision || developmentRlOutputContractReview || developmentRlAuditViewReview
    || developmentRlPlainSurfaceReview || developmentRlOutlineReview || developmentComparison || developmentDraftPreview || developmentPreviewReview
    || developmentPreviewPairReview || developmentPreviewSuccessor || allowReadyWithGaps)) {
    throw createOutcomeStudioError({ status: 409, code: 'CONFLICT', message: 'The navigation revision requires its exact saved reviewed draft.',
      reason: 'NATIVE_EXPRESSION_REVISION_INVALID' })
  }
  if (developmentRlOutlineReview && (!developmentParagraphComparisonEnabled()
    || !session.contextBindings?.developmentPreviewAdoption || developmentRlTransportReview || developmentPreviewAdopt
    || developmentNativeExpressionRevision || developmentNativeExpressionRefinement || developmentNativePresentationRevision
    || developmentNativeSurfaceRevision || developmentNativeScopedSurfaceRevision || developmentRlOutputContractReview || developmentRlAuditViewReview
    || developmentRlPlainSurfaceReview || developmentComparison || developmentDraftPreview || developmentPreviewReview || developmentPreviewPairReview
    || developmentPreviewSuccessor || allowReadyWithGaps)) {
    throw createOutcomeStudioError({ status: 409, code: 'CONFLICT', message: 'The separate renderer-outline review requires its exact saved reviewed draft.',
      reason: 'RL_TRANSPORT_REVIEW_INVALID' })
  }
  if (developmentRlPlainSurfaceReview && (!developmentParagraphComparisonEnabled()
    || !session.contextBindings?.developmentPreviewAdoption || developmentRlTransportReview || developmentPreviewAdopt
    || developmentNativeExpressionRevision || developmentNativeExpressionRefinement || developmentNativePresentationRevision
    || developmentNativeSurfaceRevision || developmentNativeScopedSurfaceRevision || developmentRlOutputContractReview || developmentRlAuditViewReview
    || developmentComparison || developmentDraftPreview || developmentPreviewReview || developmentPreviewPairReview
    || developmentPreviewSuccessor || allowReadyWithGaps)) {
    throw createOutcomeStudioError({ status: 409, code: 'CONFLICT', message: 'The separate plain-surface review requires its saved reviewed draft.',
      reason: 'RL_TRANSPORT_REVIEW_INVALID' })
  }
  if (developmentRlTransportReview && (!developmentParagraphComparisonEnabled()
    || !session.contextBindings?.developmentPreviewAdoption || developmentPreviewAdopt || developmentDraftPreview
    || developmentPreviewReview || developmentPreviewPairReview || developmentPreviewSuccessor || developmentComparison || allowReadyWithGaps)) {
    throw createOutcomeStudioError({ status: 409, code: 'CONFLICT', message: 'A separate expression review requires its saved adopted draft.',
      reason: 'RL_TRANSPORT_REVIEW_INVALID' })
  }
  if ((developmentNativeExpressionRevision || developmentNativeExpressionRefinement || developmentNativePresentationRevision || developmentNativeSurfaceRevision || developmentNativeScopedSurfaceRevision) && (!developmentParagraphComparisonEnabled()
    || !session.contextBindings?.developmentPreviewAdoption || developmentRlTransportReview || developmentPreviewAdopt
    || [developmentNativeExpressionRevision, developmentNativeExpressionRefinement, developmentNativePresentationRevision, developmentNativeSurfaceRevision, developmentNativeScopedSurfaceRevision].filter(Boolean).length > 1
    || developmentRlOutputContractReview || developmentRlAuditViewReview
    || developmentDraftPreview || developmentPreviewReview || developmentPreviewPairReview
    || developmentPreviewSuccessor || developmentComparison || allowReadyWithGaps)) {
    throw createOutcomeStudioError({ status: 409, code: 'CONFLICT', message: 'The expression revision requires its saved reviewed draft.',
      reason: 'NATIVE_EXPRESSION_REVISION_INVALID' })
  }
  if (developmentRlOutputContractReview && (!developmentParagraphComparisonEnabled()
    || !session.contextBindings?.developmentPreviewAdoption || developmentRlTransportReview || developmentPreviewAdopt
    || developmentNativeExpressionRevision || developmentNativeExpressionRefinement || developmentNativePresentationRevision || developmentNativeSurfaceRevision || developmentNativeScopedSurfaceRevision || developmentRlAuditViewReview
    || developmentComparison || developmentDraftPreview || developmentPreviewReview || developmentPreviewPairReview
    || developmentPreviewSuccessor || allowReadyWithGaps)) {
    throw createOutcomeStudioError({ status: 409, code: 'CONFLICT', message: 'The selected-output review is unavailable for this request.',
      reason: 'RL_OUTPUT_CONTRACT_REVIEW_INVALID' })
  }
  if (developmentRlAuditViewReview && (!developmentParagraphComparisonEnabled()
    || !session.contextBindings?.developmentPreviewAdoption || developmentRlTransportReview || developmentPreviewAdopt
    || developmentNativeExpressionRevision || developmentNativeExpressionRefinement || developmentNativePresentationRevision || developmentNativeSurfaceRevision || developmentNativeScopedSurfaceRevision || developmentRlOutputContractReview
    || developmentComparison || developmentDraftPreview || developmentPreviewReview || developmentPreviewPairReview
    || developmentPreviewSuccessor || allowReadyWithGaps)) {
    throw createOutcomeStudioError({ status: 409, code: 'CONFLICT', message: 'The rendering-context review is unavailable for this request.',
      reason: 'RL_AUDIT_VIEW_REVIEW_INVALID' })
  }
  if (developmentPreviewAdopt) {
    if (developmentDraftPreview || developmentPreviewReview || developmentPreviewPairReview || developmentPreviewSuccessor
      || developmentComparison || allowReadyWithGaps) throw createOutcomeStudioError({ status: 409, code: 'CONFLICT',
      message: 'Continue a saved passed review separately.', reason: 'DEVELOPMENT_PREVIEW_INVALID' })
    const records = readPreviewRevisionHistory(session.contextBindings?.[headingVariantsKey],
      session.contextBindings?.[revisionSuccessorsKey], session.contextBindings?.[revisionPagesKey])
    adoptionRecord = records?.records[developmentPreviewAdopt]
    if (adoptionRecord?.status !== 'COMPLETE' || adoptionRecord.result?.review?.overallStatus !== 'PASS') {
      throw createOutcomeStudioError({ status: 409, code: 'CONFLICT', message: 'A completed passed review is required.',
        reason: 'DEVELOPMENT_PREVIEW_INVALID' })
    }
    developmentPreviewSuccessor = adoptionRecord.input
  }
  if (developmentDraftPreview || developmentPreviewReview || developmentPreviewPairReview || developmentPreviewSuccessor) {
    if (!developmentParagraphComparisonEnabled()) throw createOutcomeStudioError({ status: 403, code: 'FORBIDDEN',
      message: 'Draft preview is available only in Development/Test.', reason: 'DEVELOPMENT_PREVIEW_DISABLED' })
    const conflict = () => createOutcomeStudioError({ status: 409, code: 'CONFLICT',
      message: 'The source draft or review changed, the edits do not match, or a preview already exists.',
      reason: 'DEVELOPMENT_PREVIEW_INVALID' })
    const binding = developmentComparisonBinding(runtimeInstance, session)
    if (developmentComparison || allowReadyWithGaps
      || [developmentDraftPreview, developmentPreviewReview, developmentPreviewPairReview, developmentPreviewSuccessor].filter(Boolean).length !== 1
      || !binding.requestPlan || binding.messageId !== messageId
      || serializedSession.status !== OUTCOME_STUDIO_SESSION_STATUSES.ACTIVE
      || toIdString(session.tenantId) !== toIdString(runtimeInstance.tenantId)
      || toIdString(session.customerId) !== toIdString(runtimeInstance.customerId)) throw conflict()
    assertOutcomeSessionTruthCurrent({ actionLabel: 'use the Dev/Test draft preview',
      availabilityKey: 'responseGenerationAvailable', session: serializedSession })
    const draftPreview = developmentDraftPreview || session.contextBindings?.developmentDraftPreview
    const comparison = await (deps.readDevelopmentParagraphComparison || readDevelopmentParagraphComparison)({
      ...binding, draftPreview,
    })
    if (!comparison.draftPreview) throw conflict()
    const previewSlot = 'contextBindings.developmentDraftPreview'
    const predicate = {
      _id: session._id, sessionId, runtimeInstanceId: runtimeObjectId,
      tenantId: runtimeInstance.tenantId, customerId: runtimeInstance.customerId, updatedAt: session.updatedAt,
      'contextBindings.requestPlan.requestId': binding.requestPlan.requestId,
      'contextBindings.requestPlan.planId': binding.requestPlan.planId,
      'contextBindings.requestPlan.planFingerprint': binding.requestPlan.planFingerprint,
    }
    const citationOmission = developmentPreviewSuccessor?.citationOmission
    const headingEdit = citationOmission?.headingEdit
    const departmentEdit = citationOmission?.departmentEdit
    const revisionEdit = citationOmission?.revisionEdit
    const independentSourceKey = citationOmission?.successorOf
    if ((departmentEdit && !headingEdit) || (revisionEdit && !departmentEdit)) throw conflict()
    const aboutRemit = citationOmission?.rolePresentation === 'ABOUT_REMIT_ONLY'
    const separateRemitSources = aboutRemit || citationOmission?.rolePresentation === 'SEPARATE_REMIT_SOURCES'
    const remitDuplicate = separateRemitSources || citationOmission?.rolePresentation === 'REMIT_DUPLICATE_REMOVAL'
    const departmentWording = remitDuplicate || citationOmission?.rolePresentation === 'DEPARTMENT_WORDING'
    const briefingCitationHeading = departmentWording || citationOmission?.rolePresentation === 'BRIEFING_CITATION_HEADING'
    const passageNineSecondCurrentness = briefingCitationHeading || citationOmission?.rolePresentation === 'PASSAGE_9_SECOND_CURRENTNESS'
    const passageNineLocator = passageNineSecondCurrentness || citationOmission?.rolePresentation === 'PASSAGE_9_SECOND_LOCATOR'
    const passageNine = passageNineLocator || citationOmission?.rolePresentation === 'PASSAGE_9_CURRENTNESS'
    const retainedClaim = passageNine || citationOmission?.rolePresentation === 'RETAINED_EVIDENCE_ONLY'
    const citationRoles = retainedClaim || citationOmission?.rolePresentation === 'RETAINED_ONLY'
    if (headingEdit && !aboutRemit) throw conflict()
    if (citationOmission && (developmentPreviewSuccessor.edits.length !== 0
      || citationOmission.sectionKey !== 'direct-answer-or-current-conclusion' || citationOmission.passageOrdinal !== 6
      || (citationOmission.rolePresentation !== undefined && !citationRoles))) throw conflict()
    const overlapOnly = !citationOmission && developmentPreviewSuccessor?.edits.length === 0
    const coherenceOnly = citationOmission || overlapOnly || developmentPreviewSuccessor?.edits.length === 1
    const priorSuccessor = coherenceOnly ? session.contextBindings?.developmentPreviewSuccessor?.input : undefined
    let successorParent = coherenceOnly ? buildDevelopmentDraftSuccessor(priorSuccessor, comparison.draftPreview) : comparison.draftPreview
    const coherenceRecord = coherenceOnly && session.contextBindings?.developmentPreviewCoherence
    const history = session.contextBindings?.developmentPreviewContinuations
    let priorLayers, continuationHead
    if (coherenceRecord) {
      const root = buildDevelopmentDraftSuccessor(coherenceRecord.input, successorParent)
      if (readSavedPreviewReview(coherenceRecord, root)?.status !== 'COMPLETE') throw conflict()
      const chain = readDevelopmentPreviewContinuations(root, history)
      if (citationOmission ? chain?.entries.length !== continuationMaxRecords
        || chain.entries.at(-1)?.review.status !== 'COMPLETE' : !chain?.canContinue) throw conflict()
      continuationHead = chain.entries.at(-1)
      successorParent = continuationHead?.preview || root
      priorLayers = [priorSuccessor, coherenceRecord.input, ...chain.entries.map(entry => entry.record.input)]
    }
    if ((overlapOnly || citationOmission) && !continuationHead) throw conflict()
    const successorPreview = developmentPreviewSuccessor && buildDevelopmentDraftSuccessor(developmentPreviewSuccessor, successorParent)
    if (developmentPreviewSuccessor && !successorPreview) throw conflict()
    const targetPreview = successorPreview || comparison.draftPreview
    const reviewFingerprint = successorPreview?.fingerprint || developmentPreviewPairReview || developmentPreviewReview
    if (reviewFingerprint) {
      const headingKey = headingEdit ? previewVariantKey(citationOmission) : null
      const headingVariants = session.contextBindings?.[headingVariantsKey] ?? {}
      const revisionSuccessors = session.contextBindings?.[revisionSuccessorsKey] ?? {}
      const revisionPages = session.contextBindings?.[revisionPagesKey] ?? {}
      const revisionHistory = headingEdit ? readPreviewRevisionHistory(headingVariants, revisionSuccessors, revisionPages) : null
      if (independentSourceKey) {
        const expected = revisionHistory && independentRevisionInput(revisionHistory.records, independentSourceKey,
          citationOmission.requestCorrection === 'BASELINE_SCOPE_V1' ? developmentPreviewSuccessor.payloadSha256 : undefined)
        if (!expected || hashOutcomeQualityStageValue(expected) !== hashOutcomeQualityStageValue(developmentPreviewSuccessor)) throw conflict()
      }
      if (headingEdit && ((!developmentPreviewAdopt && (!revisionHistory?.hasCapacity || Object.hasOwn(revisionHistory.records, headingKey)))
        || (revisionHistory.target > 0 && !revisionEdit)
        || (!departmentEdit && Object.values(headingVariants).some(record => record?.status !== 'COMPLETE')))) throw conflict()
      const pageIndex = revisionHistory?.target ?? 0
      const additionalKey = String(pageIndex - 2)
      const reviewMap = pageIndex === 0 ? headingVariants : pageIndex === 1 ? revisionSuccessors : revisionPages[additionalKey] ?? {}
      const reviewMapKey = pageIndex === 0 ? headingVariantsKey : pageIndex === 1
        ? revisionSuccessorsKey : `${revisionPagesKey}.${additionalKey}`
      const slotKey = headingEdit ? `${reviewMapKey}.${headingKey}` : aboutRemit ? aboutRemitReviewKey : separateRemitSources ? separateRemitSourcesReviewKey : remitDuplicate ? remitDuplicateReviewKey : departmentWording ? departmentWordingReviewKey
        : briefingCitationHeading ? briefingCitationHeadingReviewKey : passageNineSecondCurrentness ? passageNineSecondCurrentnessReviewKey
        : passageNineLocator ? passageNineLocatorReviewKey : passageNine ? passageNineReviewKey : retainedClaim ? retainedClaimReviewKey
        : citationRoles ? citationRoleReviewKey : citationOmission ? citationReviewKey : overlapOnly ? 'developmentPreviewOverlapReview'
        : priorLayers ? `developmentPreviewContinuations.${successorParent.fingerprint}`
        : coherenceOnly ? 'developmentPreviewCoherence' : successorPreview ? 'developmentPreviewSuccessor'
        : developmentPreviewPairReview ? 'developmentPreviewPairReview' : 'developmentPreviewReview'
      const slot = `contextBindings.${slotKey}`
      if (targetPreview.fingerprint !== reviewFingerprint
        || (successorPreview && !overlapOnly && !citationOmission && targetPreview.fingerprint === successorParent?.fingerprint)
        || session.contextBindings?.[slotKey]
        || typeof arlMeaningReviewProviderAdapterFactory !== 'function') throw conflict()
      const priorCitationKey = headingEdit ? aboutRemitReviewKey : aboutRemit ? separateRemitSourcesReviewKey : separateRemitSources ? remitDuplicateReviewKey : remitDuplicate ? departmentWordingReviewKey
        : departmentWording ? briefingCitationHeadingReviewKey : briefingCitationHeading ? passageNineSecondCurrentnessReviewKey
        : passageNineSecondCurrentness ? passageNineLocatorReviewKey : passageNineLocator ? passageNineReviewKey
        : passageNine ? retainedClaimReviewKey : retainedClaim ? citationRoleReviewKey : citationReviewKey
      const priorCitationRecord = citationRoles ? session.contextBindings?.[priorCitationKey] : null
      if (citationRoles) {
        if (!readCompletedCitationReview(priorCitationRecord, targetPreview)) throw conflict()
        if (headingEdit) {
          const baseline = priorCitationRecord.result.citationPresentation.aboutRemitPresentation
          const heading = replaceExactBriefingHeading(baseline?.content, headingEdit)
          if (headingEdit.parentResultHash !== priorCitationRecord.resultHash
            || headingEdit.parentCandidateSha256 !== baseline?.reviewedCandidateSha256 || !heading
            || (departmentEdit && !replaceExactDepartmentInterpretation(heading.content))) throw conflict()
        }
        predicate[`contextBindings.${priorCitationKey}.resultHash`] = priorCitationRecord.resultHash
        predicate[`contextBindings.${priorCitationKey}.status`] = 'COMPLETE'
      }
      let pairBasis
      if (developmentPreviewPairReview || successorPreview) {
        const priorKey = priorLayers ? continuationHead ? `developmentPreviewContinuations.${continuationHead.parentFingerprint}`
          : 'developmentPreviewCoherence' : coherenceOnly ? 'developmentPreviewSuccessor'
          : successorPreview ? 'developmentPreviewPairReview' : 'developmentPreviewReview'
        const prior = continuationHead?.record || session.contextBindings?.[priorKey]
        if (readSavedPreviewReview(prior, successorParent)?.status !== 'COMPLETE'
          || prior.result?.transportReceipt?.transportVersion !== (successorPreview ? 'arl-native-source-review.v4' : 'arl-native-source-review.v3')
          || !/^[a-f0-9]{64}$/.test(prior.result.transportReceipt.contextHash || '')) throw conflict()
        normalizeOutcomeArlProviderReview(prior.result.review)
        pairBasis = { resultHash: prior.resultHash, contextHash: prior.result.transportReceipt.contextHash }
        predicate[`contextBindings.${priorKey}.resultHash`] = pairBasis.resultHash
        predicate[`contextBindings.${priorKey}.status`] = 'COMPLETE'
        if (coherenceOnly) predicate[`contextBindings.${priorKey}.input`] = prior.input
      }
      let revisedSections
      if (departmentEdit) {
        const sourceKey = headingVariantKey(headingEdit)
        const source = headingVariants[sourceKey]
        if ((!revisionEdit && Object.keys(headingVariants).length !== 1)
          || Object.entries(revisionHistory.records).some(([key, record]) => key !== sourceKey && key !== independentSourceKey
            && !hasCompletedUnknownSuccessor(revisionHistory.records, key)
            && readSavedPreviewReview(record, targetPreview)?.status !== 'COMPLETE')
          || source?.status !== 'SUBMISSION_UNCERTAIN'
          || source.input?.payloadSha256 !== departmentEdit.parentPayloadSha256
          || source.previewFingerprint !== reviewFingerprint
          || hashOutcomeQualityStageValue(source.input?.citationOmission?.headingEdit) !== hashOutcomeQualityStageValue(headingEdit)) throw conflict()
        const recovered = await readUnlinkedHeadingReview({
          scope: { tenantId: runtimeInstance.tenantId, customerId: runtimeInstance.customerId, runtimeInstanceId: runtimeObjectId },
          requestPlan: binding.requestPlan, draftPreview, head: continuationHead, about: priorCitationRecord, priorLayers, record: source,
        })
        if (recovered?.executionId !== departmentEdit.parentExecutionId || recovered?.artifactId !== departmentEdit.parentArtifactId) throw conflict()
        if (revisionEdit) {
          for (const [key, record] of Object.entries(revisionHistory.records)) {
            const detail = readPreviewRevisionRecord({ key, record, preview: targetPreview, about: priorCitationRecord, headingVariants })
            const expectedStatus = key === sourceKey || key === independentSourceKey
              || hasCompletedUnknownSuccessor(revisionHistory.records, key) ? 'SUBMISSION_UNCERTAIN' : 'COMPLETE'
            if (!detail || detail.review.status !== expectedStatus) throw conflict()
          }
          const parent = headingVariants[previewVariantKey({ headingEdit, departmentEdit })]
          const parentPresentation = parent?.result?.citationPresentation?.exactDepartmentPresentation
          if (readSavedPreviewReview(parent, targetPreview)?.status !== 'COMPLETE' || parent.resultHash !== revisionEdit.parentResultHash
            || parentPresentation?.reviewedCandidateSha256 !== revisionEdit.parentCandidateSha256) throw conflict()
          revisedSections = revisionSectionsFrom(targetPreview, parentPresentation, revisionEdit)
          if (!revisedSections?.length) throw conflict()
        }
      }
      const plan = await OutcomeKnowledgeCompositionPlan.findOne({
        tenantId: runtimeInstance.tenantId, customerId: runtimeInstance.customerId, runtimeInstanceId: runtimeObjectId,
        requestId: binding.requestPlan.requestId, planId: binding.requestPlan.planId, planFingerprint: binding.requestPlan.planFingerprint,
      }).lean()
      if (!plan) throw conflict()
      if (developmentPreviewAdopt) {
        const detail = readPreviewRevisionRecord({ key: developmentPreviewAdopt, record: adoptionRecord,
          preview: targetPreview, about: priorCitationRecord, headingVariants })
        if (!detail?.revision || detail.review.status !== 'COMPLETE' || !detail.presentation
          || detail.review.review?.overallStatus !== 'PASS') throw conflict()
        const scope = { tenantId: runtimeInstance.tenantId, customerId: runtimeInstance.customerId, runtimeInstanceId: runtimeObjectId }
        const canonicalScope = { ...scope, planId: plan.planId, requestId: binding.requestBinding.requestId,
          draftId: binding.requestBinding.draftId, draftIterationId: binding.requestBinding.draftIterationId }
        const [originalDraft, failedArl] = await Promise.all([
          OutcomeQualityStageExecution.findOne({ ...canonicalScope, stageKey: 'WORKING_DRAFT',
            outputFingerprint: draftPreview.expectedWorkingDraftOutputFingerprint }).lean(),
          OutcomeQualityStageExecution.findOne({ ...canonicalScope, stageKey: 'ARL_MEANING_REVIEW',
            attemptFingerprint: draftPreview.expectedArlAttemptFingerprint }).lean(),
        ])
        if (!originalDraft || !failedArl || failedArl.status !== 'FAILED') throw conflict()
        const output = structuredClone(originalDraft.outputSnapshot)
        const contents = new Map([...targetPreview.sections, ...detail.presentation.sections].map(row => [row.sectionKey, row.content]))
        output.sections = output.sections.map(row => ({ ...row, content: contents.get(row.sectionKey) ?? row.content }))
        const omission = priorCitationRecord.result.citationPresentation.structuredOmission
        if (!omission?.claimKey || !omission.decisionKey) throw conflict()
        output.sections.forEach(row => { row.claims = row.claims.filter(claim => claim.claimKey !== omission.claimKey) })
        output.decisionLogic = output.decisionLogic.filter(row => row.decisionKey !== omission.decisionKey)
        const reviewedCandidateSha256 = createHash('sha256').update(JSON.stringify(projectOutcomeArlWorkingDraftCandidate(output))).digest('hex')
        if (reviewedCandidateSha256 !== detail.presentation.revisedCandidateSha256) throw conflict()
        output.draftVersion = originalDraft.outputSnapshot.draftVersion + 1
        output.revisionHistory.push({ version: output.draftVersion,
          summary: 'Adopt the exact saved revision with its completed ARL review.',
          sourceStageExecutionId: originalDraft.inputSnapshot.sourceStage.stageExecutionId,
          sourceOutputFingerprint: originalDraft.inputSnapshot.sourceStage.outputFingerprint })
        output.compositionRevision = { draftStageExecutionId: originalDraft.stageExecutionId,
          draftOutputFingerprint: originalDraft.outputFingerprint, arlStageExecutionId: failedArl.stageExecutionId,
          arlAttemptFingerprint: failedArl.attemptFingerprint }
        const result = adoptionRecord.result
        const arlPacks = plan.payload.resolution.selectedPacks.filter(pack => pack.packType === 'ARL'
          && pack.stageAssignments?.includes('ARL_MEANING_REVIEW'))
        if (arlPacks.length !== 1 || arlPacks[0].packId !== result.method.packId
          || arlPacks[0].versionId !== result.method.versionId || arlPacks[0].contentHash !== result.method.contentHash) throw conflict()
        const adoption = { contractVersion: 'reviewed-preview-adoption.v1',
          projectionHash: originalDraft.inputSnapshot.evidenceToMeaning.projectionHash,
          reviewedCandidateSha256, reviewExecutionId: result.executionId, reviewArtifactId: result.artifactId,
          payloadSha256: result.transportReceipt.payloadSha256, omittedClaimKey: omission.claimKey, omittedDecisionKey: omission.decisionKey,
          sourceStageExecutionId: originalDraft.stageExecutionId, sourceOutputFingerprint: originalDraft.outputFingerprint,
          methodContentHash: result.method.contentHash.replace(/^sha256:/, ''), reviewHash: hashOutcomeQualityStageValue(result.review),
          canonicalContextHash: result.transportReceipt.contextHash, requestPlanFingerprint: plan.planFingerprint }
        const verifyAdoption = async transactionSession => {
          const read = query => transactionSession ? query.session(transactionSession).lean() : query.lean()
          const [savedSession, execution, artifact] = await Promise.all([
            read(OutcomeSession.findOne({ _id: session._id, ...scope, sessionId })),
            read(GovernedReasoningExecution.findOne({ ...scope, executionId: result.executionId, status: 'COMPLETED',
              providerMode: 'LIVE_TEST', idempotencyKey: 'DEV_ARL_PREVIEW:' + result.previewBinding,
              'knowledgeManifest.manifestId': plan.planId })),
            read(GovernedRuntimeArtifact.findOne({ ...scope, runtimeArtifactId: result.artifactId,
              executionId: result.executionId, status: 'GENERATED' })),
          ])
          const records = savedSession && readPreviewRevisionHistory(savedSession.contextBindings?.[headingVariantsKey],
            savedSession.contextBindings?.[revisionSuccessorsKey], savedSession.contextBindings?.[revisionPagesKey])
          if (!execution || !artifact || hashOutcomeQualityStageValue(records?.records[developmentPreviewAdopt])
            !== hashOutcomeQualityStageValue(adoptionRecord)
            || hashOutcomeQualityStageValue(artifact.generatedOutput) !== adoption.reviewHash
            || hashOutcomeQualityStageValue(artifact.safeJson?.output) !== adoption.reviewHash
            || artifact.safeJson?.metadata?.requestIdentity !== adoption.payloadSha256
            || hashOutcomeQualityStageValue(artifact.safeJson?.metadata?.transportReceipt)
              !== hashOutcomeQualityStageValue(result.transportReceipt)) throw conflict()
          const review = normalizeOutcomeArlProviderReview(artifact.generatedOutput)
          if (review.overallStatus !== 'PASS' || review.findings.some(row => row.status !== 'PASS' || row.requiredChange)) throw conflict()
        }
        const { createOutcomeReviewedPreviewAdoption, buildOutcomeQualityStageExecutionCandidate } = await import('./outcomeQualityStageExecutionService.js')
        const guidance = await OutcomeQualityStageExecution.findOne({ ...canonicalScope, stageKey: 'FRAMEWORK_GUIDANCE',
          stageExecutionId: originalDraft.inputSnapshot.sourceStage.stageExecutionId }).lean()
        if (!guidance) throw conflict()
        const withExpectedFingerprint = (args, sourceStageExecution) => ({
          ...args, expectedAttemptFingerprint: buildOutcomeQualityStageExecutionCandidate({ ...args, plan,
            runtimeInstanceId: runtimeObjectId, expectedPlanFingerprint: plan.planFingerprint,
            sourceStageExecution, requestBinding: binding.requestBinding }).attemptFingerprint,
        })
        const now = new Date().toISOString()
        await createOutcomeReviewedPreviewAdoption({
          actorUserId, scopes, planRecordId: toIdString(plan._id), runtimeInstanceId: runtimeObjectId,
          expectedPlanFingerprint: plan.planFingerprint, requestBinding: binding.requestBinding, adoption, verifyAdoption,
          workingDraft: withExpectedFingerprint({ stageKey: 'WORKING_DRAFT', status: 'SUCCEEDED', output, expectedLatestAttemptNumber: originalDraft.attemptNumber,
            predecessorStageExecutionId: originalDraft.stageExecutionId, predecessorAttemptFingerprint: originalDraft.attemptFingerprint,
            remediationSourceStageExecutionId: failedArl.stageExecutionId, startedAt: now, completedAt: now,
            executionIdentity: { ...originalDraft.executionIdentity, executionMode: 'REVIEWED_PREVIEW_ADOPTION',
              reviewedPreviewAdoption: adoption } }, guidance),
          buildArlArgs: savedDraft => withExpectedFingerprint({
            stageKey: 'ARL_MEANING_REVIEW', status: 'SUCCEEDED',
            output: buildOutcomeArlMeaningReviewOutput({ plan, sourceStageExecution: savedDraft, providerReview: result.review }),
            expectedLatestAttemptNumber: failedArl.attemptNumber, predecessorStageExecutionId: failedArl.stageExecutionId,
            predecessorAttemptFingerprint: failedArl.attemptFingerprint, startedAt: now, completedAt: now,
            executionIdentity: { ...failedArl.executionIdentity, executionMode: 'REVIEWED_PREVIEW_ADOPTION',
              grrExecutionId: result.executionId, grrRuntimeArtifactId: result.artifactId,
              transportReceipt: result.transportReceipt, reviewedPreviewAdoption: adoption },
          }, savedDraft),
          finalizeAdoption: async (transactionSession, pair) => {
            const marker = { reviewKey: developmentPreviewAdopt, reviewedCandidateSha256,
              workingDraftStageExecutionId: pair.workingDraft.stageExecutionId, arlStageExecutionId: pair.arlReview.stageExecutionId }
            const updated = await OutcomeSession.updateOne({ _id: session._id, ...scope, sessionId,
              $or: [{ 'contextBindings.developmentPreviewAdoption': { $exists: false } },
                { 'contextBindings.developmentPreviewAdoption': marker }] },
            { $set: { 'contextBindings.developmentPreviewAdoption': marker } }, { session: transactionSession, timestamps: false })
            if (updated.matchedCount !== 1) throw conflict()
          },
        })
        return generateRuntimeOutcomeResponse({ actorUserId, auditRequest, runtimeInstanceId, scopes, sessionId, messageId,
          executionMode, providerAdapter, providerDescriptor, arlMeaningReviewProviderAdapterFactory,
          frameworkGuidanceProviderAdapterFactory, workingDraftProviderAdapterFactory, renderedExpressionRlProviderAdapterFactory,
          successorOperation, deps })
      }
      await (deps.authorizeOutcomeStudioLiveTestExecution || authorizeOutcomeStudioLiveTestExecution)({ providerDescriptor, stage: 'PRE_IDEMPOTENCY' })
      const provider = arlMeaningReviewProviderAdapterFactory()
      const claim = { token: randomUUID(), status: 'CLAIMED', previewFingerprint: reviewFingerprint,
        ...(successorPreview ? { input: developmentPreviewSuccessor } : {}) }
      if (priorLayers && !overlapOnly && !citationOmission && Buffer.byteLength(JSON.stringify({ ...history, [successorParent.fingerprint]: claim }), 'utf8')
        > continuationMaxBytes) throw conflict()
      const headingClaimed = headingEdit ? { ...reviewMap, [headingKey]: claim } : null
      const fitsReviewPage = page => headingVariantsFit(page) && revisionHistoryBytesFit(
        pageIndex === 0 ? page : headingVariants,
        pageIndex === 1 ? page : revisionSuccessors,
        pageIndex >= 2 ? { ...revisionPages, [additionalKey]: page } : revisionPages,
      )
      if (headingEdit && !fitsReviewPage(headingClaimed)) throw conflict()
      if (revisionEdit && !fitsReviewPage({ ...headingClaimed, [headingKey]: { ...claim,
        revisionPresentation: compactRevisionPresentation({ parentResultHash: revisionEdit.parentResultHash,
          parentCandidateSha256: revisionEdit.parentCandidateSha256, revisedCandidateSha256: '0'.repeat(64), sections: revisedSections }),
        receiptReserve: ' '.repeat(12 * 1024),
      } })) throw conflict()
      const beforeClaim = headingEdit ? {
        [headingVariantsSlot]: session.contextBindings?.[headingVariantsKey] ?? { $exists: false },
        [revisionSuccessorsSlot]: session.contextBindings?.[revisionSuccessorsKey] ?? { $exists: false },
        [revisionPagesSlot]: session.contextBindings?.[revisionPagesKey] ?? { $exists: false },
      } : {}
      const afterClaim = headingEdit ? { ...beforeClaim, [`contextBindings.${pageIndex >= 2 ? revisionPagesKey : reviewMapKey}`]:
        pageIndex >= 2 ? { ...revisionPages, [additionalKey]: headingClaimed } : headingClaimed } : {}
      const saved = await OutcomeSession.updateOne({ ...predicate, [previewSlot]: draftPreview, [slot]: { $exists: false },
        ...beforeClaim,
        ...(priorLayers ? { [continuationSlot]: history ?? { $exists: false } } : {}) },
        { $set: { [slot]: claim } }, { timestamps: false })
      if (saved.matchedCount !== 1) throw conflict()
      const claimedPredicate = { ...predicate, [previewSlot]: draftPreview, [`${slot}.token`]: claim.token, [`${slot}.status`]: 'CLAIMED',
        ...afterClaim }
      try {
        const result = await (deps.approveOutcomeWorkingDraftMeaning || approveOutcomeWorkingDraftMeaning)({
          actorUserId, auditRequest, scopes, runtimeInstanceId: runtimeObjectId,
          expectedPlanFingerprint: binding.requestPlan.planFingerprint, planRecordId: toIdString(plan._id || plan.id),
          requestBinding: binding.requestBinding, providerDescriptor, providerAdapter: provider,
          previewReview: { input: draftPreview, fingerprint: reviewFingerprint, ...(pairBasis ? { pairBasis } : {}),
            onResponseAcknowledged: async providerResponseId => {
              if (!/^resp_[A-Za-z0-9_-]{1,195}$/.test(providerResponseId)) throw conflict()
              const responseSlot = `${slot}.providerResponseId`
              const acknowledged = await OutcomeSession.updateOne({ ...claimedPredicate, [responseSlot]: { $exists: false } },
                { $set: { [responseSlot]: providerResponseId } }, { timestamps: false })
              if (acknowledged.matchedCount !== 1) throw conflict()
              claim.providerResponseId = providerResponseId
            },
            ...(successorPreview ? { successor: developmentPreviewSuccessor } : {}),
            ...(priorLayers ? { priorLayers } : coherenceOnly ? { priorSuccessor } : {}) },
        })
        if (result?.previewFingerprint !== reviewFingerprint
          || (pairBasis && ((successorPreview ? result.transportReceipt?.payloadSha256 !== developmentPreviewSuccessor.payloadSha256
            : result.transportReceipt?.contextHash !== pairBasis.contextHash)
            || result.transportReceipt.transportVersion !== 'arl-native-source-review.v4'))) throw conflict()
        if (citationOmission && (result.citationPresentation?.sectionKey !== citationOmission.sectionKey
          || result.citationPresentation?.manifest?.passageOrdinal !== citationOmission.passageOrdinal)) throw conflict()
        if (citationRoles) {
          const { currentnessPresentation, secondLocatorPresentation, secondCurrentnessPresentation, headingPresentation, departmentPresentation, remitPresentation, remitSourcesPresentation, aboutRemitPresentation, exactHeadingPresentation, exactDepartmentPresentation, exactRevisionPresentation,
            structuredOmission, ...textPresentation } = result.citationPresentation
          const priorPresentation = priorCitationRecord.result.citationPresentation
          const expectedPresentation = headingEdit
            ? { ...textPresentation, structuredOmission, currentnessPresentation, secondLocatorPresentation, secondCurrentnessPresentation, headingPresentation,
              departmentPresentation, remitPresentation, remitSourcesPresentation, aboutRemitPresentation }
            : aboutRemit
            ? { ...textPresentation, structuredOmission, currentnessPresentation, secondLocatorPresentation, secondCurrentnessPresentation, headingPresentation, departmentPresentation, remitPresentation, remitSourcesPresentation }
            : separateRemitSources
            ? { ...textPresentation, structuredOmission, currentnessPresentation, secondLocatorPresentation, secondCurrentnessPresentation, headingPresentation, departmentPresentation, remitPresentation }
            : remitDuplicate
            ? { ...textPresentation, structuredOmission, currentnessPresentation, secondLocatorPresentation, secondCurrentnessPresentation, headingPresentation, departmentPresentation }
            : departmentWording
            ? { ...textPresentation, structuredOmission, currentnessPresentation, secondLocatorPresentation, secondCurrentnessPresentation, headingPresentation }
            : briefingCitationHeading
            ? { ...textPresentation, structuredOmission, currentnessPresentation, secondLocatorPresentation, secondCurrentnessPresentation }
            : passageNineSecondCurrentness ? { ...textPresentation, structuredOmission, currentnessPresentation, secondLocatorPresentation }
            : passageNineLocator ? { ...textPresentation, structuredOmission, currentnessPresentation }
            : passageNine ? { ...textPresentation, structuredOmission } : textPresentation
          const insertionMatches = headingEdit ? matchesExactHeading(exactHeadingPresentation, priorPresentation.aboutRemitPresentation, headingEdit)
            : aboutRemit ? matchesSeparateRemitSources(aboutRemitPresentation, priorPresentation.remitSourcesPresentation, true)
            : separateRemitSources ? matchesSeparateRemitSources(remitSourcesPresentation, priorPresentation.remitPresentation)
            : remitSourcesPresentation === undefined && (remitDuplicate ? matchesRemitDuplicateRemoval(remitPresentation,
            priorPresentation.departmentPresentation, priorPresentation.currentnessPresentation?.evidenceReference)
            : remitPresentation === undefined && (departmentWording ? matchesDepartmentWording(departmentPresentation, priorPresentation.headingPresentation)
            : departmentPresentation === undefined && (briefingCitationHeading
            ? matchesBriefingCitationHeading(headingPresentation, priorPresentation.secondCurrentnessPresentation)
            : headingPresentation === undefined && (passageNineSecondCurrentness ? Boolean(priorPresentation.secondLocatorPresentation)
            && secondCurrentnessPresentation?.evidenceReference === priorPresentation.secondLocatorPresentation.evidenceReference
            && matchesPassageNineInsertion(secondCurrentnessPresentation, priorPresentation.secondLocatorPresentation,
              ' This is the captured page’s wording. Current sponsorship is unverified.',
              priorPresentation.secondLocatorPresentation.reviewedCandidateSha256)
            : secondCurrentnessPresentation === undefined && (passageNineLocator ? Boolean(priorPresentation.currentnessPresentation)
            && secondLocatorPresentation?.evidenceReference === priorPresentation.currentnessPresentation.evidenceReference
            && matchesPassageNineInsertion(secondLocatorPresentation, priorPresentation.currentnessPresentation,
              ' (Source passage 9, UTF16_CODE_UNIT: 6473–6714)', priorPresentation.currentnessPresentation.reviewedCandidateSha256)
            : secondLocatorPresentation === undefined && (passageNine ? matchesPassageNineInsertion(currentnessPresentation,
              priorPresentation, ' This is the captured page’s wording. Current sponsorship is unverified.',
              priorPresentation.structuredOmission?.reviewedCandidateSha256) : currentnessPresentation === undefined))))))
          if (hashOutcomeQualityStageValue(expectedPresentation) !== hashOutcomeQualityStageValue(priorPresentation)
            || (!aboutRemit && aboutRemitPresentation !== undefined)
            || (!headingEdit && exactHeadingPresentation !== undefined)
            || (departmentEdit ? (!matchesExactDepartment(exactDepartmentPresentation, exactHeadingPresentation?.content, departmentEdit)
              || departmentEdit.parentCandidateSha256 !== exactHeadingPresentation?.reviewedCandidateSha256) : exactDepartmentPresentation !== undefined)
            || (revisionEdit ? (!matchesExactRevision(exactRevisionPresentation, revisedSections, revisionEdit)
              || exactDepartmentPresentation?.reviewedCandidateSha256 !== revisionEdit.parentCandidateSha256) : exactRevisionPresentation !== undefined)
            || !insertionMatches
            || (retainedClaim ? structuredOmission?.retainedEvidenceReference !== textPresentation.manifest.retainedEvidenceReference
              || !/^[a-f0-9]{64}$/.test(structuredOmission?.reviewedCandidateSha256 || '')
              || !structuredOmission?.claimKey || structuredOmission.decisionKey !== `decision_${structuredOmission.claimKey}`
              : structuredOmission !== undefined)) throw conflict()
        }
        normalizeOutcomeArlProviderReview(result.review)
        // The immutable parent owns the preceding presentations. Store only the heading delta and its receipt here.
        const savedResult = headingEdit ? {
          previewFingerprint: result.previewFingerprint, previewBinding: result.previewBinding, method: result.method,
          review: result.review, transportReceipt: result.transportReceipt, executionId: result.executionId, artifactId: result.artifactId,
          citationPresentation: revisionEdit
            ? { exactRevisionPresentation: compactRevisionPresentation(result.citationPresentation.exactRevisionPresentation) }
            : departmentEdit
            ? { exactDepartmentPresentation: result.citationPresentation.exactDepartmentPresentation }
            : { exactHeadingPresentation: result.citationPresentation.exactHeadingPresentation },
        } : result
        const complete = { ...claim, status: 'COMPLETE', result: savedResult, resultHash: hashOutcomeQualityStageValue(savedResult) }
        if (priorLayers && !overlapOnly && !citationOmission && Buffer.byteLength(JSON.stringify({ ...history, [successorParent.fingerprint]: complete }), 'utf8')
          > continuationMaxBytes) throw conflict()
        if (headingEdit && !fitsReviewPage({ ...headingClaimed, [headingKey]: complete })) throw conflict()
        const finalized = await OutcomeSession.updateOne(claimedPredicate, { $set: { [slot]: complete } }, { timestamps: false })
        if (finalized.matchedCount !== 1) throw conflict()
        const resultKey = headingEdit ? 'headingReview' : aboutRemit ? 'aboutRemitReview' : separateRemitSources ? 'separateRemitSourcesReview' : remitDuplicate ? 'remitDuplicateReview' : departmentWording ? 'departmentWordingReview'
          : briefingCitationHeading ? 'briefingCitationHeadingReview' : passageNineSecondCurrentness ? 'passageNineSecondCurrentnessReview'
          : passageNineLocator ? 'passageNineLocatorReview' : passageNine ? 'passageNineReview' : retainedClaim ? 'retainedClaimReview'
          : citationRoles ? 'citationRoleReview' : citationOmission ? 'citationReview' : overlapOnly ? 'overlapReview' : priorLayers ? 'continuationReview' : coherenceOnly ? 'coherenceReview' : successorPreview ? 'successorReview'
          : pairBasis ? 'draftPreviewPairReview' : 'draftPreviewReview'
        return { [resultKey]: readSavedPreviewReview(complete, targetPreview) }
      } catch (cause) {
        // A claimed submission is never released, even when its final receipt cannot be saved.
        try {
          await OutcomeSession.updateOne({ ...predicate, [`${slot}.token`]: claim.token, [`${slot}.status`]: 'CLAIMED' },
            { $set: { [`${slot}.status`]: 'SUBMISSION_UNCERTAIN' } }, { timestamps: false })
        } catch { /* The durable claim remains locked. */ }
        throw cause
      }
    }
    const result = await OutcomeSession.updateOne({ ...predicate, [previewSlot]: { $exists: false } },
      { $set: { [previewSlot]: developmentDraftPreview } }, { timestamps: false })
    if (result.matchedCount !== 1) throw conflict()
    return { draftPreview: comparison.draftPreview }
  }
  if (developmentComparison) {
    if (!developmentParagraphComparisonEnabled()) throw createOutcomeStudioError({ status: 403, code: 'FORBIDDEN',
      message: 'Paragraph comparison is available only in Development/Test.', reason: 'DEVELOPMENT_COMPARISON_DISABLED' })
    const binding = developmentComparisonBinding(runtimeInstance, session)
    if (serializedSession.status !== OUTCOME_STUDIO_SESSION_STATUSES.ACTIVE || !binding.requestPlan
      || binding.messageId !== messageId
      || toIdString(session.tenantId) !== toIdString(runtimeInstance.tenantId)
      || toIdString(session.customerId) !== toIdString(runtimeInstance.customerId)) throw createOutcomeStudioError({ status: 409, code: 'CONFLICT',
      message: 'The comparison session or request is unavailable.', reason: 'DEVELOPMENT_COMPARISON_INVALID' })
    assertOutcomeSessionTruthCurrent({ actionLabel: 'paragraph comparison', availabilityKey: 'responseGenerationAvailable', session: serializedSession })
    const requestMessage = await findOutcomeMessageForRuntime({ detailsRuntimeInstanceId: runtimeInstanceId,
      runtimeInstanceId: runtimeObjectId, sessionId, messageId })
    if (requestMessage.role !== OUTCOME_STUDIO_MESSAGE_ROLES.USER || typeof arlMeaningReviewProviderAdapterFactory !== 'function') {
      throw createOutcomeStudioError({ status: 409, code: 'CONFLICT', message: 'The comparison request or provider is unavailable.', reason: 'DEVELOPMENT_COMPARISON_INVALID' })
    }
    const plan = await OutcomeKnowledgeCompositionPlan.findOne({ tenantId: runtimeInstance.tenantId,
      customerId: runtimeInstance.customerId, runtimeInstanceId: runtimeObjectId, requestId: binding.requestPlan.requestId,
      planId: binding.requestPlan.planId, planFingerprint: binding.requestPlan.planFingerprint }).lean()
    if (!plan) throw createOutcomeStudioError({ status: 409, code: 'CONFLICT', message: 'The exact comparison plan is unavailable.', reason: 'DEVELOPMENT_COMPARISON_INVALID' })
    await authorizeOutcomeStudioLiveTestExecution({ providerDescriptor, stage: 'PRE_IDEMPOTENCY' })
    await approveOutcomeWorkingDraftMeaning({ actorUserId, auditRequest, scopes, runtimeInstanceId: runtimeObjectId,
      expectedPlanFingerprint: binding.requestPlan.planFingerprint, planRecordId: toIdString(plan._id || plan.id),
      requestBinding: binding.requestBinding, providerDescriptor, providerAdapter: arlMeaningReviewProviderAdapterFactory(),
      developmentComparison: { sessionId, messageId, edit: developmentComparison } })
    return { developmentComparison: await readDevelopmentParagraphComparison(binding) }
  }
  if (!session.contextBindings?.successor && serializedSession.requestPlan) {
    const expectedSuccessor = await requireOutcomeSuccessorSessionClaim({ runtime: runtimeInstance,
      requestId: serializedSession.requestPlan.requestId, planId: serializedSession.requestPlan.planId,
      successorOperation, allowedStatuses: ['GENERATING'] })
    if (expectedSuccessor) throw createOutcomeStudioError({ status: 409, code: 'CONFLICT',
      message: 'The successor session is missing its governed lineage.', reason: 'OUTCOME_SUCCESSOR_RESULT_LINEAGE_INVALID' })
  }
  if (session.contextBindings?.successor) {
    const lineage = sanitizeOutcomeSuccessorLineage(session.contextBindings.successor)
    if (!successorOperation || successorOperation.operationId !== lineage.operationId) {
      throw createOutcomeStudioError({ status: 409, code: 'CONFLICT', message: 'Use the governed successor action to continue this request.',
        reason: 'OUTCOME_SUCCESSOR_EXECUTION_CLAIM_REQUIRED' })
    }
    const operation = await assertOutcomeSuccessorExecutionClaim({ operationId: lineage.operationId,
      claimId: successorOperation.claimId, runtimeInstanceId: runtimeObjectId, requestId: serializedSession.requestPlan?.requestId,
      planId: serializedSession.requestPlan?.planId, allowedStatuses: ['GENERATING'] })
    if (operation.refs?.sessionId !== session.sessionId || operation.refs?.messageId !== messageId
      || JSON.stringify(sanitizeOutcomeSuccessorLineage(projectOutcomeSuccessorLineage(operation))) !== JSON.stringify(lineage)) {
      throw createOutcomeStudioError({ status: 409, code: 'CONFLICT', message: 'The successor session does not match its claimed operation.',
        reason: 'OUTCOME_SUCCESSOR_EXECUTION_CLAIM_REQUIRED' })
    }
    serializedSession.successorClaimId = successorOperation.claimId
  } else if (successorOperation) {
    throw createOutcomeStudioError({ status: 409, code: 'CONFLICT', message: 'The session has no governed successor binding.',
      reason: 'OUTCOME_SUCCESSOR_EXECUTION_CLAIM_REQUIRED' })
  }

  if (serializedSession.status !== OUTCOME_STUDIO_SESSION_STATUSES.ACTIVE) {
    throw createOutcomeStudioError({
      status: 409,
      code: 'CONFLICT',
      message: 'Outcome Studio response generation cannot run for a non-active session.',
      reason: OUTCOME_STUDIO_ERROR_REASONS.OUTCOME_SESSION_BLOCKED,
      details: {
        sessionId: serializedSession.sessionId,
        status: serializedSession.status,
      },
    })
  }

  assertOutcomeSessionTruthCurrent({
    actionLabel: 'response generation',
    availabilityKey: 'responseGenerationAvailable',
    session: serializedSession,
  })

  const message = await findOutcomeMessageForRuntime({
    detailsRuntimeInstanceId: runtimeInstanceId,
    messageId,
    runtimeInstanceId: runtimeObjectId,
    sessionId: serializedSession.sessionId,
  })
  const serializedMessage = serializeOutcomeMessage(message)

  if (serializedMessage.role !== OUTCOME_STUDIO_MESSAGE_ROLES.USER) {
    throw createOutcomeStudioError({
      status: 409,
      code: 'CONFLICT',
      message: 'Outcome Studio draft generation requires a customer request.',
      reason: OUTCOME_STUDIO_ERROR_REASONS.OUTCOME_RESPONSE_GENERATION_BLOCKED,
      details: {
        sessionId: serializedSession.sessionId,
        messageId: serializedMessage.messageId,
        role: serializedMessage.role,
        responseGenerationAvailable: false,
        blockerReason: 'OUTCOME_MESSAGE_ROLE_NOT_GENERATABLE',
        safetyGate: {
          code: OUTCOME_STUDIO_SAFETY_GATE_CODES.RESPONSE_GENERATION_ENGINE,
          status: OUTCOME_STUDIO_SAFETY_GATE_STATUSES.BLOCKED,
        },
      },
    })
  }

  if (serializedMessage.responseStatus !== OUTCOME_STUDIO_RESPONSE_STATUSES.PENDING_RESPONSE) {
    throw createOutcomeStudioError({
      status: 409,
      code: 'CONFLICT',
      message: 'Outcome Studio draft generation has already completed for this request.',
      reason: OUTCOME_STUDIO_ERROR_REASONS.OUTCOME_RESPONSE_GENERATION_BLOCKED,
      details: {
        sessionId: serializedSession.sessionId,
        messageId: serializedMessage.messageId,
        responseStatus: serializedMessage.responseStatus,
        responseGenerationAvailable: false,
        blockerReason: 'OUTCOME_RESPONSE_ALREADY_GENERATED',
        safetyGate: {
          code: OUTCOME_STUDIO_SAFETY_GATE_CODES.RESPONSE_GENERATION_ENGINE,
          status: OUTCOME_STUDIO_SAFETY_GATE_STATUSES.BLOCKED,
        },
      },
    })
  }

  const activeDraft = await findActiveOutcomeDraftForSession({
    runtimeInstanceId: runtimeObjectId,
    sessionId: serializedSession.sessionId,
  })
  const runtimeScope = getRuntimeScope(runtimeInstance)
  const generatedAt = new Date().toISOString()
  const requestedOutputTypeKey = normalizeCapabilityKey(
    serializedMessage.requestedOutputTypeKey
    || activeDraft?.outputTypeCapabilityKey
    || serializedSession.requestedOutputTypeKey
    || serializedSession.sourceOutputTypeKey
    || serializedSession.sourceOutput?.outputTypeKey,
  )
  const knowledgeContextResult = await resolveOutcomeStudioKnowledgeContext({
    query: {
      ...runtimeScope,
      environmentKey: 'PRODUCTION',
      workspaceType: DEFAULT_OUTCOME_WORKSPACE_TYPE,
      requestedOutputTypeKey,
      resolvedAt: generatedAt,
    },
  })
  const resolvedKnowledgeContext = assertOutcomeStudioKnowledgeContextReady({
    result: knowledgeContextResult,
  })
  const generationDeliverables = projectOutcomeStudioDeliverableDiscovery(
    knowledgeContextResult.reasoningBinding,
  )
  let generationOutputContractResolution = serializedMessage.outputContractResolution
    || serializedSession.outputContractResolution
  if (!generationOutputContractResolution) {
    generationOutputContractResolution = withOutputContractSource(
      resolveOutcomeStudioConversationOutputContract({
        prompt: serializedMessage.prompt,
        deliverables: generationDeliverables.available,
        requestedOutputTypeKey,
      }),
      'LEGACY_BOUND_SESSION',
    )
  }
  try {
    generationOutputContractResolution = completeOutputContractResolution({
      binding: knowledgeContextResult.reasoningBinding,
      context: resolvedKnowledgeContext,
      frameworkKey: runtimeScope.frameworkKey,
      frameworkVersion: runtimeScope.packageVersion,
      resolution: generationOutputContractResolution,
    })
  } catch (error) {
    throw createOutcomeStudioError({
      status: 409,
      code: 'CONFLICT',
      message: 'Outcome Studio must refresh the inferred output contract before generating this request.',
      reason: OUTPUT_CONTRACT_STALE_CODE,
      details: { cause: error.message },
    })
  }
  const requestResolution = assertOutcomeStudioRequestResolution({
    activeDraft,
    message: serializedMessage,
    requestedOutputTypeKey,
    resolvedKnowledgeContext,
    session: serializedSession,
  })
  const outcomeExecutionMode = executionMode === undefined ? 'LIVE_TEST' : executionMode
  if (outcomeExecutionMode === 'LEGACY' && typeof providerAdapter !== 'function') {
    throw buildDraftingServiceUnavailableError()
  }
  const liveTestConfiguration = resolveLiveTestConfiguration({
    executionMode: outcomeExecutionMode,
    providerAdapter,
    providerDescriptor,
  })
  if (liveTestConfiguration.executionMode === 'LIVE_TEST') {
    await authorizeOutcomeStudioLiveTestExecution({
      providerDescriptor: liveTestConfiguration.providerDescriptor,
      stage: 'PRE_IDEMPOTENCY',
    })
  }
  if (serializedSession.requestPlan) {
    const requestKnowledgePackBinding = buildSessionKnowledgePackBinding(
      knowledgeContextResult.reasoningBinding,
      generatedAt,
    )
    let transportClaim
    const expectedReviewFingerprint = developmentNativeEvidenceLocationRevision || developmentRlReasoningReview || developmentRlRenderingCueReview || developmentNativeContextualCitationRevision || developmentNativeQuoteLeadInRevision || developmentRlTitleScopeReview || developmentNativeLabelledQuoteRevision || developmentNativeAnswerSummaryRevision || developmentRlTransportReview || developmentNativeExpressionRevision || developmentNativeExpressionRefinement || developmentRlOutputContractReview || developmentRlAuditViewReview || developmentNativePresentationRevision || developmentNativeSurfaceRevision || developmentNativeScopedSurfaceRevision || developmentRlPlainSurfaceReview || developmentRlOutlineReview || developmentNativeNavigationRevision || developmentRlApprovedMeaningReview || developmentNativeAccessibilityRevision || developmentNativeDocumentRevision || developmentRlApplicabilityReview || developmentNativeSectionAlignmentRevision || developmentNativePortableQuotationRevision || developmentNativeVisibleQuotationRevision || developmentNativeQuoteSpacingRevision
    const claimPath = developmentNativeEvidenceLocationRevision ? RL_EVIDENCE_LOCATION_CLAIM_PATH : developmentRlReasoningReview ? 'contextBindings.developmentRlReasoningReview' : developmentRlRenderingCueReview ? 'contextBindings.developmentRlRenderingCueReview' : developmentNativeContextualCitationRevision ? 'contextBindings.developmentNativeContextualCitationRevision' : developmentNativeQuoteLeadInRevision ? 'contextBindings.developmentNativeQuoteLeadInRevision' : developmentRlTitleScopeReview ? 'contextBindings.developmentRlTitleScopeReview' : developmentNativeLabelledQuoteRevision ? 'contextBindings.developmentNativeLabelledQuoteRevision' : developmentNativeAnswerSummaryRevision ? 'contextBindings.developmentNativeAnswerSummaryRevision' : developmentNativeQuoteSpacingRevision ? 'contextBindings.developmentNativeQuoteSpacingRevision' : developmentNativeVisibleQuotationRevision ? 'contextBindings.developmentNativeVisibleQuotationRevision' : developmentNativePortableQuotationRevision ? 'contextBindings.developmentNativePortableQuotationRevision' : developmentNativeSectionAlignmentRevision ? 'contextBindings.developmentNativeSectionAlignmentRevision' : developmentRlApplicabilityReview ? 'contextBindings.developmentRlApplicabilityReview' : developmentNativeDocumentRevision ? 'contextBindings.developmentNativeDocumentRevision' : developmentNativeAccessibilityRevision ? 'contextBindings.developmentNativeAccessibilityRevision' : developmentRlApprovedMeaningReview ? 'contextBindings.developmentRlApprovedMeaningReview' : developmentNativeNavigationRevision ? 'contextBindings.developmentNativeNavigationRevision' : developmentRlOutlineReview ? 'contextBindings.developmentRlOutlineReview' : developmentRlPlainSurfaceReview ? 'contextBindings.developmentRlPlainSurfaceReview' : developmentNativeScopedSurfaceRevision ? 'contextBindings.developmentNativeScopedSurfaceRevision' : developmentNativeSurfaceRevision ? 'contextBindings.developmentNativeSurfaceRevision' : developmentNativePresentationRevision ? 'contextBindings.developmentNativePresentationRevision' : developmentRlAuditViewReview ? 'contextBindings.developmentRlAuditViewReview' : developmentRlOutputContractReview ? 'contextBindings.developmentRlOutputContractReview' : developmentNativeExpressionRefinement ? 'contextBindings.developmentNativeExpressionRefinement' : developmentNativeExpressionRevision
      ? 'contextBindings.developmentNativeExpressionRevision' : 'contextBindings.developmentRlTransportReview'
    if (expectedReviewFingerprint) {
      const binding = developmentComparisonBinding(runtimeInstance, session)
      const failed = await OutcomeQualityStageExecution.findOne({ tenantId: runtimeInstance.tenantId,
        customerId: runtimeInstance.customerId, runtimeInstanceId: runtimeObjectId, planId: serializedSession.requestPlan.planId,
        ...binding.requestBinding, stageKey: 'RENDERED_EXPRESSION_RL' }).sort({ attemptNumber: -1 }).lean()
      if (failed?.status !== 'FAILED' || failed.attemptNumber !== (developmentNativeEvidenceLocationRevision ? 27 : developmentRlReasoningReview ? 26 : developmentRlRenderingCueReview ? 25 : developmentNativeContextualCitationRevision ? 24 : developmentNativeQuoteLeadInRevision ? 23 : developmentRlTitleScopeReview ? 22 : developmentNativeLabelledQuoteRevision ? 21 : developmentNativeAnswerSummaryRevision ? 20 : developmentNativeQuoteSpacingRevision ? 19 : developmentNativeVisibleQuotationRevision ? 18 : developmentNativePortableQuotationRevision ? 17 : developmentNativeSectionAlignmentRevision ? 16 : developmentRlApplicabilityReview ? 15 : developmentNativeDocumentRevision ? 14 : developmentNativeAccessibilityRevision ? 13 : developmentRlApprovedMeaningReview ? 12 : developmentNativeNavigationRevision ? 11 : developmentRlOutlineReview ? 10 : developmentRlPlainSurfaceReview ? 9 : developmentNativeScopedSurfaceRevision ? 8 : developmentNativeSurfaceRevision ? 7 : developmentNativePresentationRevision ? 6 : developmentRlAuditViewReview ? 5 : developmentRlOutputContractReview ? 4 : developmentNativeExpressionRefinement ? 3 : developmentNativeExpressionRevision ? 2 : 1)
        || failed.failure?.failureCode !== 'RENDERED_EXPRESSION_RL_REQUIRED_CHANGE'
        || failed.attemptFingerprint !== expectedReviewFingerprint
        || (developmentNativeEvidenceLocationRevision
          ? (session.contextBindings?.developmentRlReasoningReview?.stageExecutionId !== failed.stageExecutionId
            || session.contextBindings.developmentRlReasoningReview.status !== 'REVIEW_SAVED')
          : developmentRlReasoningReview
          ? (session.contextBindings?.developmentRlRenderingCueReview?.stageExecutionId !== failed.stageExecutionId
            || session.contextBindings.developmentRlRenderingCueReview.status !== 'REVIEW_SAVED')
          : developmentRlRenderingCueReview
          ? (session.contextBindings?.developmentNativeContextualCitationRevision?.stageExecutionId !== failed.stageExecutionId
            || session.contextBindings.developmentNativeContextualCitationRevision.status !== 'REVIEW_SAVED')
          : developmentNativeContextualCitationRevision
          ? (session.contextBindings?.developmentNativeQuoteLeadInRevision?.stageExecutionId !== failed.stageExecutionId
            || session.contextBindings.developmentNativeQuoteLeadInRevision.status !== 'REVIEW_SAVED')
          : developmentNativeQuoteLeadInRevision
          ? (session.contextBindings?.developmentRlTitleScopeReview?.stageExecutionId !== failed.stageExecutionId
            || session.contextBindings.developmentRlTitleScopeReview.status !== 'REVIEW_SAVED')
          : developmentRlTitleScopeReview
          ? (session.contextBindings?.developmentNativeLabelledQuoteRevision?.stageExecutionId !== failed.stageExecutionId
            || session.contextBindings.developmentNativeLabelledQuoteRevision.status !== 'REVIEW_SAVED')
          : developmentNativeLabelledQuoteRevision
          ? (session.contextBindings?.developmentNativeAnswerSummaryRevision?.stageExecutionId !== failed.stageExecutionId
            || session.contextBindings.developmentNativeAnswerSummaryRevision.status !== 'REVIEW_SAVED')
          : developmentNativeAnswerSummaryRevision
          ? (session.contextBindings?.developmentNativeQuoteSpacingRevision?.stageExecutionId !== failed.stageExecutionId
            || session.contextBindings.developmentNativeQuoteSpacingRevision.status !== 'REVIEW_SAVED')
          : developmentNativeQuoteSpacingRevision
          ? (session.contextBindings?.developmentNativeVisibleQuotationRevision?.stageExecutionId !== failed.stageExecutionId
            || session.contextBindings.developmentNativeVisibleQuotationRevision.status !== 'REVIEW_SAVED')
          : developmentNativeVisibleQuotationRevision
          ? (session.contextBindings?.developmentNativePortableQuotationRevision?.stageExecutionId !== failed.stageExecutionId
            || session.contextBindings.developmentNativePortableQuotationRevision.status !== 'REVIEW_SAVED')
          : developmentNativePortableQuotationRevision
          ? (session.contextBindings?.developmentNativeSectionAlignmentRevision?.stageExecutionId !== failed.stageExecutionId
            || session.contextBindings.developmentNativeSectionAlignmentRevision.status !== 'REVIEW_SAVED')
          : developmentNativeSectionAlignmentRevision
          ? (session.contextBindings?.developmentRlApplicabilityReview?.stageExecutionId !== failed.stageExecutionId
            || session.contextBindings.developmentRlApplicabilityReview.status !== 'REVIEW_SAVED')
          : developmentRlApplicabilityReview
          ? (session.contextBindings?.developmentNativeDocumentRevision?.stageExecutionId !== failed.stageExecutionId
            || session.contextBindings.developmentNativeDocumentRevision.status !== 'REVIEW_SAVED')
          : developmentNativeDocumentRevision
          ? (session.contextBindings?.developmentNativeAccessibilityRevision?.stageExecutionId !== failed.stageExecutionId
            || session.contextBindings.developmentNativeAccessibilityRevision.status !== 'REVIEW_SAVED')
          : developmentNativeAccessibilityRevision
          ? (session.contextBindings?.developmentRlApprovedMeaningReview?.stageExecutionId !== failed.stageExecutionId
            || session.contextBindings.developmentRlApprovedMeaningReview.status !== 'REVIEW_SAVED')
          : developmentRlApprovedMeaningReview
          ? (session.contextBindings?.developmentNativeNavigationRevision?.stageExecutionId !== failed.stageExecutionId
            || session.contextBindings.developmentNativeNavigationRevision.status !== 'REVIEW_SAVED')
          : developmentNativeNavigationRevision
          ? (session.contextBindings?.developmentRlOutlineReview?.stageExecutionId !== failed.stageExecutionId
            || session.contextBindings.developmentRlOutlineReview.status !== 'REVIEW_SAVED')
          : developmentRlOutlineReview
          ? (session.contextBindings?.developmentRlPlainSurfaceReview?.stageExecutionId !== failed.stageExecutionId
            || session.contextBindings.developmentRlPlainSurfaceReview.status !== 'REVIEW_SAVED')
          : developmentRlPlainSurfaceReview
          ? (session.contextBindings?.developmentNativeScopedSurfaceRevision?.stageExecutionId !== failed.stageExecutionId
            || session.contextBindings.developmentNativeScopedSurfaceRevision.status !== 'REVIEW_SAVED')
          : developmentNativeScopedSurfaceRevision
          ? (session.contextBindings?.developmentNativeSurfaceRevision?.stageExecutionId !== failed.stageExecutionId
            || session.contextBindings.developmentNativeSurfaceRevision.status !== 'REVIEW_SAVED')
          : developmentNativeSurfaceRevision
          ? (session.contextBindings?.developmentNativePresentationRevision?.stageExecutionId !== failed.stageExecutionId
            || session.contextBindings.developmentNativePresentationRevision.status !== 'REVIEW_SAVED')
          : developmentNativePresentationRevision
          ? (session.contextBindings?.developmentRlAuditViewReview?.stageExecutionId !== failed.stageExecutionId
            || session.contextBindings.developmentRlAuditViewReview.status !== 'REVIEW_SAVED')
          : developmentRlAuditViewReview
          ? (session.contextBindings?.developmentRlOutputContractReview?.stageExecutionId !== failed.stageExecutionId
            || session.contextBindings.developmentRlOutputContractReview.status !== 'REVIEW_SAVED')
          : developmentRlOutputContractReview
          ? (session.contextBindings?.developmentNativeExpressionRefinement?.stageExecutionId !== failed.stageExecutionId
            || session.contextBindings.developmentNativeExpressionRefinement.status !== 'REVIEW_SAVED')
          : developmentNativeExpressionRefinement
          ? (session.contextBindings?.developmentNativeExpressionRevision?.stageExecutionId !== failed.stageExecutionId
            || session.contextBindings.developmentNativeExpressionRevision.status !== 'REVIEW_SAVED')
          : developmentNativeExpressionRevision
          ? failed.executionIdentity?.rlTransportReview?.contractVersion !== 'rl-readable-candidate.v1'
          : Boolean(failed.executionIdentity?.rlTransportReview))
        || failed.inputSnapshot?.evidenceToMeaning?.nativeWorkingDraftBasis?.witness?.contractVersion !== 'native-working-draft-output.v3') {
        throw createOutcomeStudioError({ status: 409, code: 'CONFLICT', message: 'The selected failed expression review is no longer eligible.',
          reason: 'RL_TRANSPORT_REVIEW_INVALID' })
      }
      transportClaim = { token: randomUUID(), status: 'CLAIMED', expectedFailedFingerprint: expectedReviewFingerprint,
        ...((developmentRlReasoningReview || developmentNativeEvidenceLocationRevision) ? { invocationProfile: projectOutcomeRlReasoningInvocationProfile(),
          invocationProfileHash: hashOutcomeRlReasoningInvocationProfile(projectOutcomeRlReasoningInvocationProfile()) } : {}) }
      const claimed = await OutcomeSession.updateOne({ _id: session._id, tenantId: runtimeInstance.tenantId,
        customerId: runtimeInstance.customerId, runtimeInstanceId: runtimeObjectId,
        'contextBindings.requestPlan.planFingerprint': serializedSession.requestPlan.planFingerprint,
        [claimPath]: { $exists: false } },
      { $set: { [claimPath]: transportClaim } }, { timestamps: false })
      if (claimed.matchedCount !== 1) throw createOutcomeStudioError({ status: 409, code: 'CONFLICT',
        message: 'The separate expression review has already been claimed. Reload its saved status.',
        reason: 'RL_TRANSPORT_REVIEW_ALREADY_CLAIMED' })
    }
    const finishTransportClaim = async completed => {
      if (!transportClaim) return
      try {
        const saved = await OutcomeQualityStageExecution.findOne({ tenantId: runtimeInstance.tenantId,
          customerId: runtimeInstance.customerId, runtimeInstanceId: runtimeObjectId,
          planId: serializedSession.requestPlan.planId, requestId: serializedSession.requestPlan.requestId,
          stageKey: 'RENDERED_EXPRESSION_RL',
          predecessorAttemptFingerprint: expectedReviewFingerprint }).lean()
        await OutcomeSession.updateOne({ _id: session._id,
          ...((developmentRlReasoningReview || developmentNativeEvidenceLocationRevision) ? { tenantId: runtimeInstance.tenantId, customerId: runtimeInstance.customerId,
            runtimeInstanceId: runtimeObjectId, 'contextBindings.requestPlan.planFingerprint': serializedSession.requestPlan.planFingerprint,
            [`${claimPath}.status`]: 'CLAIMED' } : {}),
          [`${claimPath}.token`]: transportClaim.token },
        { $set: (developmentRlReasoningReview || developmentNativeEvidenceLocationRevision)
          ? outcomeRlReasoningClaimTerminalFields({ completed, stageExecutionId: saved?.stageExecutionId, claimPath })
          : { [claimPath]: { ...transportClaim,
            status: completed ? 'COMPLETE' : saved ? 'REVIEW_SAVED' : 'SUBMISSION_UNCERTAIN',
            ...(saved ? { stageExecutionId: saved.stageExecutionId } : {}) } } }, { timestamps: false })
      } catch { /* The original claim stays locked if terminal readback is unavailable. */ }
    }
    try {
      const continued = await runOutcomeDevelopmentTrace(outcomeDevelopmentTraceScope({ runtimeInstance, session }), auditRequest?.requestId,
      () => executeRequestScopedQualityCheckpoint({
      actorUserId,
      auditRequest,
      arlMeaningReviewProviderAdapterFactory,
      frameworkGuidanceProviderAdapterFactory,
      knowledgePackBinding: requestKnowledgePackBinding,
      providerDescriptor: liveTestConfiguration.providerDescriptor,
      renderedExpressionRlProviderAdapterFactory,
      rlTransportReviewFingerprint: developmentRlTransportReview,
      nativeExpressionRevisionFingerprint: developmentNativeExpressionRevision,
      nativeExpressionRefinementFingerprint: developmentNativeExpressionRefinement,
      rlOutputContractReviewFingerprint: developmentRlOutputContractReview,
      rlAuditViewReviewFingerprint: developmentRlAuditViewReview,
      nativePresentationRevisionFingerprint: developmentNativePresentationRevision,
      nativeSurfaceRevisionFingerprint: developmentNativeSurfaceRevision,
      nativeScopedSurfaceRevisionFingerprint: developmentNativeScopedSurfaceRevision,
      nativeNavigationRevisionFingerprint: developmentNativeNavigationRevision,
      nativeAccessibilityRevisionFingerprint: developmentNativeAccessibilityRevision,
      nativeDocumentRevisionFingerprint: developmentNativeDocumentRevision,
      nativeSectionAlignmentRevisionFingerprint: developmentNativeSectionAlignmentRevision,
      nativePortableQuotationRevisionFingerprint: developmentNativePortableQuotationRevision,
      nativeVisibleQuotationRevisionFingerprint: developmentNativeVisibleQuotationRevision,
      nativeQuoteSpacingRevisionFingerprint: developmentNativeQuoteSpacingRevision,
      nativeAnswerSummaryRevisionFingerprint: developmentNativeAnswerSummaryRevision,
      nativeLabelledQuoteRevisionFingerprint: developmentNativeLabelledQuoteRevision,
      nativeQuoteLeadInRevisionFingerprint: developmentNativeQuoteLeadInRevision,
      nativeContextualCitationRevisionFingerprint: developmentNativeContextualCitationRevision,
      nativeEvidenceLocationRevisionFingerprint: developmentNativeEvidenceLocationRevision,
      rlTitleScopeReviewFingerprint: developmentRlTitleScopeReview,
      rlRenderingCueReviewFingerprint: developmentRlRenderingCueReview,
      rlReasoningReviewFingerprint: developmentRlReasoningReview,
      ...((developmentRlReasoningReview || developmentNativeEvidenceLocationRevision) ? { captureRlReasoningResponse: receipt => recordOutcomeRlReasoningClaimReceipt({
        sessionRecordId: session._id, tenantId: runtimeInstance.tenantId, customerId: runtimeInstance.customerId,
        runtimeInstanceId: runtimeObjectId, planFingerprint: serializedSession.requestPlan.planFingerprint,
        claim: transportClaim, receipt, claimPath,
      }) } : {}),
      rlPlainSurfaceReviewFingerprint: developmentRlPlainSurfaceReview,
      rlOutlineReviewFingerprint: developmentRlOutlineReview,
      rlApprovedMeaningReviewFingerprint: developmentRlApprovedMeaningReview,
      rlApplicabilityReviewFingerprint: developmentRlApplicabilityReview,
      requestPlan: serializedSession.requestPlan,
      runtimeInstance,
      runtimeInstanceId: runtimeObjectId,
      scopes,
      serializedMessage: {
        ...serializedMessage,
        outputContractResolution: generationOutputContractResolution,
      },
      serializedSession,
      workingDraftProviderAdapterFactory,
      }))
      await finishTransportClaim(true)
      return continued
    } catch (error) {
      await finishTransportClaim(false)
      throw error
    }
  }
  const isDraftRefinement = requestResolution?.intent?.refinement === true
  const currentDraftIteration = isDraftRefinement
    ? await findCurrentOutcomeDraftIterationForRefinement({
        activeDraft,
        messageId: serializedMessage.messageId,
        runtimeInstanceId: runtimeObjectId,
        sessionId: serializedSession.sessionId,
      })
    : null

  const resolvedOutputTypeKey = normalizeToken(
    requestResolution?.outputType?.key
    || serializedSession.sourceOutputTypeKey
    || serializedSession.sourceOutput?.outputTypeKey,
  )
  const resolvedOutputTypeLabel = normalizeText(
    requestResolution?.outputType?.label
    || serializedSession.sourceOutputTypeLabel
    || serializedSession.sourceOutput?.outputTypeLabel,
  )
  const resolvedOutputTypeCapabilityKey = normalizeCapabilityKey(
    requestResolution?.outputType?.capabilityKey || requestedOutputTypeKey,
  )
  const resolvedStyleKey = normalizeCapabilityKey(requestResolution?.style?.styleKey)
  assertRequestKnowledgePackBindingReady({
    binding: knowledgeContextResult.reasoningBinding,
    requestResolution,
  })
  const generationKnowledgePackBinding = buildSessionKnowledgePackBinding(
    knowledgeContextResult.reasoningBinding,
    generatedAt,
  )
  const frameworkHandoffResolution = await getRuntimeStateOutcomeHandoffReadiness({
    runtimeInstanceId: runtimeInstance?._id || runtimeInstance?.id,
    scopes,
    packBinding: knowledgeContextResult.reasoningBinding,
    knowledgeContextResult,
    requestedOutputTypeKey: resolvedOutputTypeCapabilityKey,
    outputContractState: 'CONFIRMED',
  })
  const liveComposition = await buildOutcomeStudioLiveComposition({
    runtimeInstance,
    frameworkState: getFrameworkState(runtimeInstance),
    frameworkHandoff: frameworkHandoffResolution.handoff,
    knowledgeContextResult,
    knowledgeContext: resolvedKnowledgeContext,
    binding: knowledgeContextResult.reasoningBinding,
    requestedOutputTypeKey: resolvedOutputTypeCapabilityKey,
    requestedFormat: normalizeToken(
      requestResolution?.format?.format
        || requestResolution?.formatKey
        || requestResolution?.outputFormat
        || '',
    ),
    userPrompt: serializedMessage.prompt,
    truthSignature: serializedSession.truthSignature,
    sourceOutput: serializedSession.sourceOutput,
    allowReadyWithGaps,
  })
  assertOutputContractMethodRolesCurrent({
    frameworkKey: runtimeScope.frameworkKey,
    methodGuidance: liveComposition.methodPackBindings,
    resolution: generationOutputContractResolution,
  })
  const grrEnabled = isOutcomeStudioGrrEnabled()
  if (!grrEnabled) throw buildDraftingServiceUnavailableError()
  const evidenceComposition = {
    ...liveComposition.compositionPackage,
    outputContractResolution: generationOutputContractResolution,
  }
  const providerInput = {
    customerPrompt: serializedMessage.prompt,
    currentDraftMarkdown: isDraftRefinement ? getDraftIterationMarkdown(currentDraftIteration) : '',
    request: {
      intentType: normalizeToken(requestResolution?.intent?.type),
      refinement: isDraftRefinement,
      outputTypeKey: resolvedOutputTypeKey,
      outputTypeLabel: resolvedOutputTypeLabel,
      outputSchemaKey: normalizeCapabilityKey(requestResolution?.outputSchema?.schemaKey),
      requiredSections: liveComposition.compositionPackage.outputBinding.requiredSections.map(normalizeText),
      styleKey: resolvedStyleKey,
      styleLabel: normalizeText(requestResolution?.style?.label),
      requestedOutputTypeKey: resolvedOutputTypeCapabilityKey,
      requestedStyleKey: resolvedStyleKey,
      workspaceType: DEFAULT_OUTCOME_WORKSPACE_TYPE,
    },
  }
  const grrExecution = await createGovernedReasoningExecution({
    actorUserId,
    auditRequest,
    payload: {
      outputTypeKey: resolvedOutputTypeKey,
      requestedOutputTypeKey: resolvedOutputTypeCapabilityKey,
      requestedStyleKey: resolvedStyleKey,
      executionIntent: buildGrrExecutionIntent({
        currentDraftIteration,
        message: serializedMessage,
        requestResolution,
        session: serializedSession,
      }),
      idempotencyKey: [
        DEFAULT_OUTCOME_WORKSPACE_TYPE,
        serializedSession.sessionId,
        serializedMessage.messageId,
        'GENERATE_RESPONSE',
      ].join(':'),
      workspaceType: DEFAULT_OUTCOME_WORKSPACE_TYPE,
    },
    deps: {
      executionMode: outcomeExecutionMode,
      providerAdapter,
      providerDescriptor,
      providerInput,
      evidenceComposition,
      methodGuidance: liveComposition.methodGuidance,
      governanceConstraints: liveComposition.governanceConstraints,
      generationContextConsumption: liveComposition.generationContextConsumption,
      generationContextConsumptionFingerprint: liveComposition.generationContextConsumptionFingerprint,
      requireGenerationContextConsumption: true,
      resolveKnowledgeBinding: async () => knowledgeContextResult.reasoningResolution,
    },
    runtimeInstanceId,
    scopes,
  })
  const generatedResponseText = buildGrrOutcomeResponseText({
    grrExecution,
    outputTypeLabel: resolvedOutputTypeLabel,
    session: serializedSession,
  })
  const responsePrompt = isDraftRefinement
    ? buildRefinedOutcomeDraftResponseText({
        currentIteration: currentDraftIteration,
        generatedResponseText,
        grrExecution,
        message: serializedMessage,
        outputTypeLabel: resolvedOutputTypeLabel,
        requestResolution,
        session: serializedSession,
      })
    : generatedResponseText
  const responseMessageId = buildOutcomeMessageId()
  const draftId = isDraftRefinement ? normalizeText(activeDraft.draftId) : buildOutcomeDraftId()
  const draftIterationId = buildOutcomeDraftIterationId()
  const previousDraftIterationId = normalizeText(currentDraftIteration?.draftIterationId)
  const previousDraftIterationNumber = Number(
    currentDraftIteration?.iterationNumber
    || activeDraft?.currentIterationNumber
    || 0,
  )
  const draftIterationNumber = isDraftRefinement ? previousDraftIterationNumber + 1 : 1
  const draftTitle = isDraftRefinement
    ? normalizeText(activeDraft.title) || buildOutcomeDraftTitle({ session: serializedSession })
    : buildOutcomeDraftTitle({
        outputTypeLabel: resolvedOutputTypeLabel,
        session: serializedSession,
      })
  const baseRefinementMetadata = isDraftRefinement
    ? buildDraftRefinementMetadata({
        currentIteration: currentDraftIteration,
        requestResolution,
      })
    : null
  const refinementMetadata = baseRefinementMetadata
    ? {
        ...baseRefinementMetadata,
        compare: {
          ...baseRefinementMetadata.compare,
          toIterationId: draftIterationId,
        },
      }
    : null
  const lineageSummary = buildGeneratedOutcomeAssetLineageSummary({
    generatedAt,
    grrExecution,
    runtimeInstance,
    session: serializedSession,
  })
  lineageSummary.outcomeStudioReadiness = {
    status: liveComposition.readiness.status,
    draftOnly: liveComposition.readiness.draftOnly === true,
    gapCount: liveComposition.readiness.gapCount,
    notice: liveComposition.readiness.notice,
    sources: liveComposition.readinessSources,
  }
  lineageSummary.knowledgeResolution = {
    status: generationKnowledgePackBinding.status,
    policyVersion: generationKnowledgePackBinding.resolution.policyVersion,
    resolvedAt: generationKnowledgePackBinding.lineage.resolvedAt,
    activationIds: generationKnowledgePackBinding.lineage.activationIds,
    versionIds: generationKnowledgePackBinding.lineage.versionIds,
    contentHashes: generationKnowledgePackBinding.lineage.contentHashes,
  }
  if (refinementMetadata) {
    lineageSummary.draftRefinement = refinementMetadata
  }
  const customerContent = buildGeneratedOutcomeDraftCustomerContent({
    responseText: responsePrompt,
    session: serializedSession,
    title: draftTitle,
  })
  const warnings = buildOutcomeWarningsFromGrr({ grrExecution })
  const limitations = buildOutcomeLimitationsFromGrr({ grrExecution })
  const renderingFrameworkState = getFrameworkState(runtimeInstance)
  const renderingRevision = getObjectValue(renderingFrameworkState, 'revision')
    || getObjectValue(runtimeInstance, 'revision')
    || {}
  const runtimeRevisionNumber = Number(
    lineageSummary.runtimeRevisionNumber
    || getObjectValue(renderingRevision, 'revisionNumber')
    || getObjectValue(runtimeInstance, 'currentRevisionNumber')
    || 0,
  )
  const runtimeRevisionReference = normalizeText(
    lineageSummary.runtimeRevisionId
    || getObjectValue(renderingRevision, 'revisionId')
    || getObjectValue(runtimeInstance, 'currentRevisionId'),
  ) || (Number.isSafeInteger(runtimeRevisionNumber) && runtimeRevisionNumber > 0
      ? String(runtimeRevisionNumber)
      : '')
  let runtimeTruthQualityProjection = null
  try {
    runtimeTruthQualityProjection = await evaluateRuntimeTruthQuality({
      actorUserId,
      auditMode: 'none',
      runtimeInstanceId: runtimeObjectId,
      scopes,
    })
  } catch (_error) {
    // The draft may still be persisted, but metadata validation remains absent.
    runtimeTruthQualityProjection = null
  }
  const runtimeQuality = runtimeTruthQualityProjection?.quality || {}
  const baseTruthCertificationCandidate = buildTruthCertificationCandidate({
    grrExecution,
    runtimeInstance,
    truthSignature: serializedSession.truthSignature,
    customerContent,
  })
  const truthCertificationCandidate = buildOutcomeStudioTruthCertificationCandidate({
    baseCandidate: baseTruthCertificationCandidate,
    runtimeQuality,
  })
  const renderingLayerReceipt = await executeRenderingLayerBoundary({
    asset: {
      outcomeAssetId: draftId,
    },
    customerContent,
    evidenceBoundaries: limitations,
    knowledgePackBinding: generationKnowledgePackBinding,
    limitations,
    lineageSummary,
    outputFormat: OUTCOME_STUDIO_EXPORT_FORMATS.MARKDOWN,
    runtimeRevisionReference,
    truthSignature: serializedSession.truthSignature,
    truthSignatureReference: serializedSession.truthSignatureId,
    version: {
      outcomeAssetVersionId: draftIterationId,
    },
  })
  const truthCertificationReceipt = await executeTruthCertificationBoundary({
    asset: {
      outcomeAssetId: draftId,
    },
    candidate: truthCertificationCandidate,
    customerContent,
    knowledgePackBinding: generationKnowledgePackBinding,
    version: {
      outcomeAssetVersionId: draftIterationId,
    },
  })
  const prohibitedOutputClaimsReceipt = await executeProhibitedOutputClaimsBoundary({
    asset: {
      outcomeAssetId: draftId,
    },
    customerContent,
    knowledgePackBinding: generationKnowledgePackBinding,
    version: {
      outcomeAssetVersionId: draftIterationId,
    },
  })
  const blockingRulesReceipt = await executeBlockingRulesBoundary({
    asset: {
      outcomeAssetId: draftId,
    },
    candidate: truthCertificationCandidate,
    knowledgePackBinding: generationKnowledgePackBinding,
    version: {
      outcomeAssetVersionId: draftIterationId,
    },
  })
  const certificationLevelsExecution = await executeCertificationLevelsBoundary({
    asset: {
      outcomeAssetId: draftId,
    },
    candidate: truthCertificationCandidate,
    knowledgePackBinding: generationKnowledgePackBinding,
    version: {
      outcomeAssetVersionId: draftIterationId,
    },
  })
  const truthQualityDimensionsExecution = await executeTruthQualityDimensionsBoundary({
    asset: {
      outcomeAssetId: draftId,
    },
    candidate: truthCertificationCandidate,
    knowledgePackBinding: generationKnowledgePackBinding,
    version: {
      outcomeAssetVersionId: draftIterationId,
    },
  })
  const runtimeWarningRulesExecution = await executeRuntimeWarningRulesBoundary({
    asset: {
      outcomeAssetId: draftId,
    },
    candidate: truthCertificationCandidate,
    knowledgePackBinding: generationKnowledgePackBinding,
    version: {
      outcomeAssetVersionId: draftIterationId,
    },
  })
  const exportMetadataPack = findPostValidationPack(
    generationKnowledgePackBinding,
    EXPORT_METADATA_RULES_EXECUTOR_KEY,
  )
  const knownGapMessages = Array.isArray(runtimeTruthQualityProjection?.quality?.knownGaps)
    ? runtimeTruthQualityProjection.quality.knownGaps
      .map((gap) => normalizeText(gap?.message))
      .filter(Boolean)
    : null
  const exportMetadataExpected = {
    certificationLevel: certificationLevelsExecution?.assignedLevel,
    truthQuality: {
      coverageScore: truthCertificationCandidate.coverageScore,
      confidenceScore: truthCertificationCandidate.confidenceScore,
      sourceDiversityScore: truthCertificationCandidate.sourceDiversityScore,
      contradictionRisk: truthCertificationCandidate.contradictionRisk,
    },
    truthSignatureId: serializedSession.truthSignatureId,
    truthSignature: serializedSession.truthSignature,
    runtimeRevision: runtimeRevisionReference,
    graphVersion: runtimeTruthQualityProjection?.graph?.graphVersion,
    knownGaps: knownGapMessages,
    activeWarnings: runtimeWarningRulesExecution?.warnings,
    limitations,
    generatedAt,
    sourceOutputAssetId: lineageSummary.sourceOutputAssetId,
    lineage: {
      grrExecutionId: lineageSummary.grrExecutionId,
      grrRuntimeArtifactId: lineageSummary.grrRuntimeArtifactId,
    },
  }
  const exportMetadataSnapshot = buildExportMetadataSnapshot({
    pack: exportMetadataPack || {},
    draft: {
      draftId,
      draftIterationId,
      draftIterationNumber,
    },
    customerContent,
    ...exportMetadataExpected,
  })
  const exportMetadataExecution = await executeExportMetadataRulesBoundary({
    asset: { outcomeAssetId: draftId },
    customerContent,
    expected: exportMetadataExpected,
    knowledgePackBinding: generationKnowledgePackBinding,
    metadataSnapshot: exportMetadataSnapshot,
    version: { outcomeAssetVersionId: draftIterationId },
  })
  if (exportMetadataExecution?.metadataSnapshot) {
    lineageSummary.exportMetadataSnapshot = exportMetadataExecution.metadataSnapshot
  }
  const postValidation = buildOutcomeAssetPostValidationSnapshot({
    asset: {
      outcomeAssetId: draftId,
      outputTypeKey: resolvedOutputTypeKey,
    },
    customerContent,
    knowledgePackBinding: generationKnowledgePackBinding,
    limitations,
    truthSignature: serializedSession.truthSignature,
    validatedAt: generatedAt,
    version: {
      outcomeAssetVersionId: draftIterationId,
      outputTypeKey: resolvedOutputTypeKey,
    },
    warnings,
  })
  if (!isOutcomePostValidationAllowed(postValidation)) {
    throw buildCustomerContentReviewError({ action: 'create this draft' })
  }
  const truthCertificationFrameworkExecution = await executeTruthCertificationFrameworkBoundary({
    asset: { outcomeAssetId: draftId },
    certificationLevelsExecution,
    dependencyReceipts: [
      truthQualityDimensionsExecution?.receipt,
      certificationLevelsExecution?.receipt,
      blockingRulesReceipt,
      runtimeWarningRulesExecution?.receipt,
      prohibitedOutputClaimsReceipt,
      truthCertificationReceipt,
    ].filter(Boolean),
    knowledgePackBinding: generationKnowledgePackBinding,
    lineageEvidence: {
      truthSignatureId: serializedSession.truthSignatureId,
      truthSignatureStatus: serializedSession.truthSignature?.status,
      truthSignatureCurrentness: serializedSession.truthSignature?.currentness,
      runtimeRevision: runtimeRevisionReference,
      graphVersion: runtimeTruthQualityProjection?.graph?.graphVersion
        || truthCertificationCandidate.graphVersion,
      publishSnapshotId: truthCertificationCandidate.publishSnapshotId,
      lockSnapshotId: truthCertificationCandidate.lockSnapshotId,
      replayAnchorId: truthCertificationCandidate.replayAnchorId,
      sourceOutputAssetId: lineageSummary.sourceOutputAssetId,
      grrExecutionId: lineageSummary.grrExecutionId,
      grrRuntimeArtifactId: lineageSummary.grrRuntimeArtifactId,
    },
    postValidation,
    runtimeWarningExecution: runtimeWarningRulesExecution,
    version: { outcomeAssetVersionId: draftIterationId },
  })
  const rlPostValidationReceipt = liveComposition.methodBoundaryReceipts
    ?.find((receipt) => receipt.validatorKey === 'outcome-method-document'
      && receipt.boundary === KNOWLEDGE_PACK_BOUNDARIES.POST_GENERATION_VALIDATION)
  lineageSummary.componentExecutionEvidence = completeOutcomeExecutionEvidence({
    boundaryReceipts: [
      truthCertificationReceipt,
      prohibitedOutputClaimsReceipt,
      blockingRulesReceipt,
      certificationLevelsExecution?.receipt,
      truthQualityDimensionsExecution?.receipt,
      runtimeWarningRulesExecution?.receipt,
      renderingLayerReceipt,
      exportMetadataExecution?.receipt,
      truthCertificationFrameworkExecution?.receipt,
      rlPostValidationReceipt,
    ].filter(Boolean),
    diagnosticBoundaryEvidence: [
      truthCertificationFrameworkExecution?.diagnosticEvidence,
      truthQualityDimensionsExecution?.diagnosticEvidence,
    ].filter(Boolean),
    draftId,
    draftIterationId,
    draftIterationNumber,
    evidence: grrExecution?.executionEvidence,
    knowledgePackBinding: generationKnowledgePackBinding,
    postValidation,
  })
  const draftValidationSummary = {
    ...postValidation,
    validationScope: 'OUTCOME_DRAFT_ITERATION',
    outcomeAssetId: '',
    outcomeAssetVersionId: '',
    draftId,
    draftIterationId,
    validators: Array.isArray(postValidation.validators)
      ? postValidation.validators.map((validator) => ({
          ...validator,
          message: normalizeText(validator?.message).replace(/generated asset/gi, 'generated draft'),
        }))
      : [],
  }
  const responseContextBindings = buildOutcomeContextBindings({
    contextType: 'MESSAGE',
    grrExecution,
    knowledgePackBinding: generationKnowledgePackBinding,
    messageId: responseMessageId,
    runtimeScope,
    sessionId: serializedSession.sessionId,
    sourceOutput: serializedSession.sourceOutput,
    truthSignature: serializedSession.truthSignature,
  })
  responseContextBindings.outputContractResolution = generationOutputContractResolution
  const draftContextBindings = buildOutcomeContextBindings({
    assetType: DEFAULT_OUTCOME_ASSET_TYPE,
    contextType: 'DRAFT',
    grrExecution,
    knowledgePackBinding: generationKnowledgePackBinding,
    runtimeScope,
    sessionId: serializedSession.sessionId,
    sourceOutput: serializedSession.sourceOutput,
    truthSignature: serializedSession.truthSignature,
  })
  draftContextBindings.outputContractResolution = generationOutputContractResolution
  const responseMessage = new OutcomeMessage({
    messageId: responseMessageId,
    sessionId: serializedSession.sessionId,
    ...runtimeScope,
    workspaceType: DEFAULT_OUTCOME_WORKSPACE_TYPE,
    contractVersion: OUTCOME_STUDIO_CONTRACT_VERSION,
    phase: OUTCOME_STUDIO_PHASE,
    role: OUTCOME_STUDIO_MESSAGE_ROLES.ASSISTANT,
    status: OUTCOME_STUDIO_MESSAGE_STATUSES.GENERATED,
    responseStatus: OUTCOME_STUDIO_RESPONSE_STATUSES.RESPONSE_GENERATED,
    prompt: responsePrompt,
    requestedOutputTypeKey: resolvedOutputTypeCapabilityKey,
    requestedOutputTypeLabel: resolvedOutputTypeLabel,
    sourceOutputSnapshot: serializedSession.sourceOutput,
    truthSignature: serializedSession.truthSignature,
    knowledgePackBinding: generationKnowledgePackBinding,
    contextBindings: responseContextBindings,
    submittedBy: actorUserId,
    submittedAt: generatedAt,
  })
  const outcomeDraft = isDraftRefinement
    ? {
        ...activeDraft,
        outputTypeKey: resolvedOutputTypeKey,
        outputTypeCapabilityKey: resolvedOutputTypeCapabilityKey,
        outputTypeLabel: resolvedOutputTypeLabel,
        knowledgePackBinding: generationKnowledgePackBinding,
        contextBindings: draftContextBindings,
        currentIterationId: draftIterationId,
        currentIterationNumber: draftIterationNumber,
        lineageSummary,
        validationSummary: draftValidationSummary,
        warnings,
        limitations,
        updatedAt: generatedAt,
      }
    : new OutcomeDraft({
        draftId,
        sessionId: serializedSession.sessionId,
        ...runtimeScope,
        workspaceType: DEFAULT_OUTCOME_WORKSPACE_TYPE,
        assetType: DEFAULT_OUTCOME_ASSET_TYPE,
        contractVersion: OUTCOME_STUDIO_CONTRACT_VERSION,
        phase: OUTCOME_STUDIO_PHASE,
        status: OUTCOME_STUDIO_DRAFT_STATUSES.ACTIVE,
        outputTypeKey: resolvedOutputTypeKey,
        outputTypeCapabilityKey: resolvedOutputTypeCapabilityKey,
        outputTypeLabel: resolvedOutputTypeLabel,
        title: draftTitle,
        sourceOutputAssetId: serializedSession.sourceOutputAssetId || serializedSession.sourceOutput?.outputAssetId,
        truthSignature: serializedSession.truthSignature,
        truthSignatureId: serializedSession.truthSignatureId || serializedSession.truthSignature?.truthSignatureId,
        knowledgePackBinding: generationKnowledgePackBinding,
        currentIterationId: draftIterationId,
        currentIterationNumber: 1,
        contextBindings: draftContextBindings,
        lineageSummary,
        validationSummary: draftValidationSummary,
        warnings,
        limitations,
        createdBy: actorUserId,
      })
  const outcomeDraftIteration = new OutcomeDraftIteration({
    draftIterationId,
    draftId,
    previousIterationId: previousDraftIterationId,
    iterationNumber: draftIterationNumber,
    sessionId: serializedSession.sessionId,
    ...runtimeScope,
    workspaceType: DEFAULT_OUTCOME_WORKSPACE_TYPE,
    assetType: DEFAULT_OUTCOME_ASSET_TYPE,
    contractVersion: OUTCOME_STUDIO_CONTRACT_VERSION,
    phase: OUTCOME_STUDIO_PHASE,
    iterationType: isDraftRefinement
      ? OUTCOME_STUDIO_DRAFT_ITERATION_TYPES.REFINEMENT
      : OUTCOME_STUDIO_DRAFT_ITERATION_TYPES.INITIAL,
    status: OUTCOME_STUDIO_DRAFT_ITERATION_STATUSES.CURRENT,
    outputTypeKey: outcomeDraft.outputTypeKey,
    outputTypeCapabilityKey: resolvedOutputTypeCapabilityKey,
    outputTypeLabel: outcomeDraft.outputTypeLabel,
    title: draftTitle,
    sourceMessageId: serializedMessage.messageId,
    responseMessageId,
    truthSignatureId: serializedSession.truthSignatureId || serializedSession.truthSignature?.truthSignatureId,
    grrExecutionId: grrExecution?.executionId || '',
    grrRuntimeArtifactId: grrExecution?.artifact?.runtimeArtifactId || '',
    customerContent,
    validationSummary: draftValidationSummary,
    lineageSummary,
    warnings,
    limitations,
    generatedBy: actorUserId,
    generatedAt,
  })

  let failureStage = 'write'
  let refinementClaimAcquired = false
  const persistGeneratedResponseAndAudit = async (dbSession = null) => {
    const saveOptions = dbSession ? { session: dbSession } : undefined
    await responseMessage.save(saveOptions)
    if (dbSession) {
      await OutcomeMessage.updateOne(
        { _id: message._id },
        { $set: { responseStatus: OUTCOME_STUDIO_RESPONSE_STATUSES.RESPONSE_GENERATED } },
        { session: dbSession },
      )
    } else {
      await OutcomeMessage.updateOne(
        { _id: message._id },
        { $set: { responseStatus: OUTCOME_STUDIO_RESPONSE_STATUSES.RESPONSE_GENERATED } },
      )
    }
    if (isDraftRefinement) {
      const previousIterationUpdate = {
        $set: {
          status: OUTCOME_STUDIO_DRAFT_ITERATION_STATUSES.SUPERSEDED,
        },
      }
      const draftUpdate = {
        $set: {
          outputTypeKey: resolvedOutputTypeKey,
          outputTypeCapabilityKey: resolvedOutputTypeCapabilityKey,
          outputTypeLabel: resolvedOutputTypeLabel,
          knowledgePackBinding: generationKnowledgePackBinding,
          contextBindings: draftContextBindings,
          currentIterationId: draftIterationId,
          currentIterationNumber: draftIterationNumber,
          lineageSummary,
          validationSummary: draftValidationSummary,
          warnings,
          limitations,
        },
      }
      const draftClaimFilter = {
        _id: activeDraft._id || activeDraft.id,
        status: OUTCOME_STUDIO_DRAFT_STATUSES.ACTIVE,
        currentIterationId: previousDraftIterationId,
      }
      const draftClaimResult = dbSession
        ? await OutcomeDraft.updateOne(draftClaimFilter, draftUpdate, { session: dbSession })
        : await OutcomeDraft.updateOne(draftClaimFilter, draftUpdate)
      if (Number(draftClaimResult?.modifiedCount || 0) !== 1) {
        throw buildOutcomeDraftRefinementBlockedError({
          blockerReason: 'OUTCOME_DRAFT_REFINEMENT_CONCURRENT_CHANGE',
          currentIterationId: previousDraftIterationId,
          draftId,
          messageId: serializedMessage.messageId,
          sessionId: serializedSession.sessionId,
        })
      }
      refinementClaimAcquired = true
      if (dbSession) {
        await OutcomeDraftIteration.updateMany(
          {
            runtimeInstanceId: runtimeObjectId,
            draftId,
            status: OUTCOME_STUDIO_DRAFT_ITERATION_STATUSES.CURRENT,
          },
          previousIterationUpdate,
          { session: dbSession },
        )
        await outcomeDraftIteration.save(saveOptions)
      } else {
        await OutcomeDraftIteration.updateMany(
          {
            runtimeInstanceId: runtimeObjectId,
            draftId,
            status: OUTCOME_STUDIO_DRAFT_ITERATION_STATUSES.CURRENT,
          },
          previousIterationUpdate,
        )
        await outcomeDraftIteration.save(saveOptions)
      }
    } else {
      await outcomeDraft.save(saveOptions)
      await outcomeDraftIteration.save(saveOptions)
    }
    try {
      failureStage = 'responseAudit'
      await logOutcomeMessageAudit({
        action: auditService.AUDIT_ACTIONS.OUTCOME_RESPONSE_GENERATED,
        auditRequest,
        dbSession,
        runtimeInstance,
        message: responseMessage,
        summary: 'Outcome Studio governed response generated for prompt.',
        diff: {
          actorUserId,
          sessionId: serializedSession.sessionId,
          messageId: serializedMessage.messageId,
          responseMessageId: responseMessage.messageId,
          runtimeInstanceId: toIdString(runtimeObjectId),
          sourceOutputAssetId: serializedSession.sourceOutputAssetId,
          sourceOutputTypeKey: serializedSession.sourceOutputTypeKey,
          truthSignatureStatus: serializedSession.truthSignature.status,
          knowledgePackBindingStatus: generationKnowledgePackBinding.status,
          knowledgePackResolutionPolicyVersion:
            generationKnowledgePackBinding.resolution.policyVersion,
          knowledgePackActivationIds: generationKnowledgePackBinding.lineage.activationIds,
          knowledgePackVersionIds: generationKnowledgePackBinding.lineage.versionIds,
          knowledgePackContentHashes: generationKnowledgePackBinding.lineage.contentHashes,
          responseStatus: OUTCOME_STUDIO_RESPONSE_STATUSES.RESPONSE_GENERATED,
          assetCreated: false,
          draftCreated: !isDraftRefinement,
          draftRefined: isDraftRefinement,
          draftId,
          draftIterationId,
          previousDraftIterationId,
          iterationNumber: draftIterationNumber,
          grrExecutionId: grrExecution?.executionId || '',
          grrRuntimeArtifactId: grrExecution?.artifact?.runtimeArtifactId || '',
          grrProviderMode: grrExecution?.providerMode || '',
          runtimeGraphRelationshipCount: 0,
        },
      })
      failureStage = 'draftAudit'
      await logOutcomeDraftGeneratedAudit({
        action: isDraftRefinement
          ? auditService.AUDIT_ACTIONS.OUTCOME_DRAFT_REFINED
          : auditService.AUDIT_ACTIONS.OUTCOME_DRAFT_GENERATED,
        auditRequest,
        dbSession,
        runtimeInstance,
        draft: outcomeDraft,
        summary: isDraftRefinement
          ? 'Outcome Studio conversation draft refined from governed response.'
          : 'Outcome Studio conversation draft and first iteration generated from governed response.',
        diff: {
          actorUserId,
          sessionId: serializedSession.sessionId,
          messageId: serializedMessage.messageId,
          responseMessageId: responseMessage.messageId,
          runtimeInstanceId: toIdString(runtimeObjectId),
          draftId,
          draftIterationId,
          previousDraftIterationId,
          iterationNumber: draftIterationNumber,
          draftCreated: !isDraftRefinement,
          draftRefined: isDraftRefinement,
          refinementMode: refinementMetadata?.mode || '',
          compareAvailable: refinementMetadata?.compare?.available === true,
          revertAvailable: refinementMetadata?.revert?.available === true,
          sourceOutputAssetId: outcomeDraft.sourceOutputAssetId,
          sourceOutputTypeKey: outcomeDraft.outputTypeKey,
          truthSignatureStatus: serializedSession.truthSignature.status,
          truthSignatureCurrentness: serializedSession.truthSignature.currentness,
          knowledgePackBindingStatus: generationKnowledgePackBinding.status,
          knowledgePackResolutionPolicyVersion:
            generationKnowledgePackBinding.resolution.policyVersion,
          knowledgePackActivationIds: generationKnowledgePackBinding.lineage.activationIds,
          knowledgePackVersionIds: generationKnowledgePackBinding.lineage.versionIds,
          knowledgePackContentHashes: generationKnowledgePackBinding.lineage.contentHashes,
          grrExecutionId: grrExecution?.executionId || '',
          grrRuntimeArtifactId: grrExecution?.artifact?.runtimeArtifactId || '',
          grrProviderMode: grrExecution?.providerMode || '',
          runtimeArtifactIsCertifiedTruth:
            grrExecution?.artifact?.certification?.runtimeArtifactIsCertifiedTruth === true,
          postValidation: buildOutcomePostValidationAuditSummary(draftValidationSummary),
          generatedBodyAvailable: true,
          assetVersionCreated: false,
          runtimeGraphRelationshipCount: 0,
        },
      })
    } catch (err) {
      err.outcomeResponseAuditFailure = failureStage
      throw err
    }
  }

  if (canUseMongoTransaction()) {
    const dbSession = await mongoose.startSession()
    try {
      await dbSession.withTransaction(async () => {
        await persistGeneratedResponseAndAudit(dbSession)
      })
    } catch (err) {
      if (err?.outcomeResponseAuditFailure === 'draftAudit') {
        const failClosed = isDraftRefinement
          ? failDraftRefinementAuditClosed
          : failDraftGenerationAuditClosed
        throw failClosed(err, {
          sessionId: serializedSession.sessionId,
          messageId: serializedMessage.messageId,
          responseMessageId: responseMessage.messageId,
          draftId,
          draftIterationId,
          previousDraftIterationId,
        })
      }
      if (err?.outcomeResponseAuditFailure !== 'responseAudit') throw err
      throw failMessageAuditClosed(err, {
        sessionId: serializedSession.sessionId,
        messageId: serializedMessage.messageId,
        responseMessageId: responseMessage.messageId,
        draftId,
        draftIterationId,
        previousDraftIterationId,
      })
    } finally {
      await dbSession.endSession()
    }
  } else {
    try {
      await persistGeneratedResponseAndAudit()
    } catch (err) {
      await OutcomeDraftIteration.deleteOne({ _id: outcomeDraftIteration._id })
      if (isDraftRefinement) {
        if (refinementClaimAcquired) {
          await OutcomeDraftIteration.updateMany(
            {
              runtimeInstanceId: runtimeObjectId,
              draftId,
              draftIterationId: previousDraftIterationId,
            },
            {
              $set: {
                status: OUTCOME_STUDIO_DRAFT_ITERATION_STATUSES.CURRENT,
              },
            },
          )
          await OutcomeDraft.updateOne(
            {
              _id: activeDraft._id || activeDraft.id,
              status: OUTCOME_STUDIO_DRAFT_STATUSES.ACTIVE,
              currentIterationId: draftIterationId,
            },
            {
              $set: {
                currentIterationId: previousDraftIterationId,
                currentIterationNumber: previousDraftIterationNumber,
                lineageSummary: activeDraft.lineageSummary || {},
                validationSummary: activeDraft.validationSummary || {},
                warnings: Array.isArray(activeDraft.warnings) ? activeDraft.warnings : [],
                limitations: Array.isArray(activeDraft.limitations) ? activeDraft.limitations : [],
              },
            },
          )
        }
      } else {
        await OutcomeDraft.deleteOne({ _id: outcomeDraft._id })
      }
      await OutcomeMessage.deleteOne({ _id: responseMessage._id })
      await OutcomeMessage.updateOne(
        { _id: message._id },
        { $set: { responseStatus: OUTCOME_STUDIO_RESPONSE_STATUSES.PENDING_RESPONSE } },
      )
      if (err?.outcomeResponseAuditFailure === 'draftAudit') {
        const failClosed = isDraftRefinement
          ? failDraftRefinementAuditClosed
          : failDraftGenerationAuditClosed
        throw failClosed(err, {
          sessionId: serializedSession.sessionId,
          messageId: serializedMessage.messageId,
          responseMessageId: responseMessage.messageId,
          draftId,
          draftIterationId,
          previousDraftIterationId,
        })
      }
      if (err?.outcomeResponseAuditFailure !== 'responseAudit') throw err
      throw failMessageAuditClosed(err, {
        sessionId: serializedSession.sessionId,
        messageId: serializedMessage.messageId,
        responseMessageId: responseMessage.messageId,
        draftId,
        draftIterationId,
        previousDraftIterationId,
      })
    }
  }

  return {
    ...serializeCustomerOutcomeMessage(responseMessage),
    draft: serializeCustomerOutcomeDraft(outcomeDraft, {
      currentEvidence,
      currentIteration: outcomeDraftIteration,
    }),
    draftIteration: serializeCustomerOutcomeDraftIteration(outcomeDraftIteration, {
      draft: outcomeDraft,
      knowledgePackBinding: outcomeDraft.knowledgePackBinding,
    }),
  }
}

export const reviseRuntimeOutcomeAsset = async ({
  actorUserId,
  auditRequest,
  outcomeAssetId,
  runtimeInstanceId,
  scopes,
  sessionId,
} = {}) => {
  const runtimeInstance = await assertOutcomeSessionMutationPermission({
    actorUserId,
    runtimeInstanceId,
    scopes,
  })
  assertNormalOutcomeRuntime(runtimeInstance)
  const runtimeObjectId = runtimeInstance._id || runtimeInstance.id
  const session = await findOutcomeSessionForRuntime({
    detailsRuntimeInstanceId: runtimeInstanceId,
    runtimeInstanceId: runtimeObjectId,
    sessionId,
  })
  const currentEvidence = buildRuntimeTruthEvidence(runtimeInstance)
  const serializedSession = serializeOutcomeSession(session, { currentEvidence })

  if (serializedSession.status !== OUTCOME_STUDIO_SESSION_STATUSES.ACTIVE) {
    throw buildOutcomeDraftRevisionBlockedError({
      blockerReason: 'OUTCOME_SESSION_NOT_ACTIVE',
      outcomeAssetId,
      sessionId: serializedSession.sessionId,
    })
  }
  assertOutcomeSessionTruthCurrent({
    actionLabel: 'approved-output revision',
    availabilityKey: 'actionAvailable',
    session: serializedSession,
  })

  const approvedAsset = await findOutcomeAssetForRuntime({
    detailsRuntimeInstanceId: runtimeInstanceId,
    outcomeAssetId,
    runtimeInstanceId: runtimeObjectId,
  })
  if (normalizeText(approvedAsset.sessionId) !== normalizeText(serializedSession.sessionId)) {
    throw buildOutcomeDraftRevisionBlockedError({
      blockerReason: 'OUTCOME_ASSET_SESSION_MISMATCH',
      outcomeAssetId,
      sessionId: serializedSession.sessionId,
    })
  }
  if (normalizeToken(approvedAsset.status) === OUTCOME_STUDIO_ASSET_STATUSES.PUBLISHED) {
    throw buildOutcomeDraftRevisionBlockedError({
      blockerReason: 'OUTCOME_ASSET_PUBLISHED_REVISION_BLOCKED',
      outcomeAssetId,
      sessionId: serializedSession.sessionId,
    })
  }

  const approvedVersionId = normalizeText(approvedAsset.currentVersionId)
  if (!approvedVersionId || Number(approvedAsset.currentVersionNumber || 0) < 1) {
    throw buildOutcomeDraftRevisionBlockedError({
      blockerReason: 'OUTCOME_ASSET_CURRENT_VERSION_NOT_FOUND',
      outcomeAssetId,
      sessionId: serializedSession.sessionId,
    })
  }
  const approvedVersion = await findOutcomeAssetVersionForRuntime({
    detailsRuntimeInstanceId: runtimeInstanceId,
    outcomeAssetId,
    outcomeAssetVersionId: approvedVersionId,
    runtimeInstanceId: runtimeObjectId,
  })
  if (
    normalizeToken(approvedVersion.status) !== OUTCOME_STUDIO_ASSET_VERSION_STATUSES.CURRENT
    || normalizeText(approvedVersion.outcomeAssetId) !== normalizeText(approvedAsset.outcomeAssetId)
    || normalizeText(approvedVersion.outcomeAssetVersionId) !== approvedVersionId
    || Number(approvedVersion.versionNumber || 0) !== Number(approvedAsset.currentVersionNumber || 0)
  ) {
    throw buildOutcomeDraftRevisionBlockedError({
      blockerReason: 'OUTCOME_ASSET_CURRENT_VERSION_POINTER_MISMATCH',
      outcomeAssetId,
      sessionId: serializedSession.sessionId,
    })
  }

  const approvedLineage = approvedVersion.lineageSummary?.draftApproval
    || approvedAsset.lineageSummary?.draftApproval
    || null
  const sourceDraftId = normalizeText(approvedLineage?.draftId)
  const sourceDraftIterationId = normalizeText(approvedLineage?.draftIterationId)
  if (
    !sourceDraftId
    || !sourceDraftIterationId
    || normalizeText(approvedLineage?.outcomeAssetId) !== normalizeText(approvedAsset.outcomeAssetId)
    || normalizeText(approvedLineage?.outcomeAssetVersionId) !== approvedVersionId
  ) {
    throw buildOutcomeDraftRevisionBlockedError({
      blockerReason: 'OUTCOME_APPROVED_BASELINE_LINEAGE_MISSING',
      outcomeAssetId,
      sessionId: serializedSession.sessionId,
    })
  }

  const sourceDraftQuery = OutcomeDraft.findOne({
    runtimeInstanceId: runtimeObjectId,
    sessionId: normalizeText(serializedSession.sessionId),
    draftId: sourceDraftId,
  })
  const sourceDraft = typeof sourceDraftQuery?.lean === 'function'
    ? await sourceDraftQuery.lean()
    : await sourceDraftQuery
  const sourceIterationQuery = OutcomeDraftIteration.findOne({
    runtimeInstanceId: runtimeObjectId,
    sessionId: normalizeText(serializedSession.sessionId),
    draftId: sourceDraftId,
    draftIterationId: sourceDraftIterationId,
    status: OUTCOME_STUDIO_DRAFT_ITERATION_STATUSES.APPROVED,
  })
  const sourceIteration = typeof sourceIterationQuery?.lean === 'function'
    ? await sourceIterationQuery.lean()
    : await sourceIterationQuery
  if (
    !sourceDraft
    || normalizeToken(sourceDraft.status) !== OUTCOME_STUDIO_DRAFT_STATUSES.APPROVED
    || normalizeText(sourceDraft.approvedIterationId) !== sourceDraftIterationId
    || normalizeText(sourceDraft.approvedAssetVersionId) !== approvedVersionId
    || !sourceIteration
  ) {
    throw buildOutcomeDraftRevisionBlockedError({
      blockerReason: 'OUTCOME_APPROVED_BASELINE_DRAFT_LINKAGE_INVALID',
      outcomeAssetId,
      sessionId: serializedSession.sessionId,
    })
  }

  const activeDraft = await findActiveOutcomeDraftForSession({
    runtimeInstanceId: runtimeObjectId,
    sessionId: serializedSession.sessionId,
  })
  if (activeDraft) {
    throw buildOutcomeDraftRevisionBlockedError({
      blockerReason: 'OUTCOME_DRAFT_ACTIVE_FORK_EXISTS',
      outcomeAssetId,
      sessionId: serializedSession.sessionId,
    })
  }

  const draftId = buildOutcomeDraftId()
  const draftIterationId = buildOutcomeDraftIterationId()
  const generatedAt = new Date()
  const generatedAtIso = generatedAt.toISOString()
  const runtimeScope = getRuntimeScope(runtimeInstance)
  const sourceContent = buildApprovedOutcomeAssetVersionCustomerContent({
    customerContent: approvedVersion.customerContent,
  })
  if (!Object.keys(sourceContent).length) {
    throw buildOutcomeDraftRevisionBlockedError({
      blockerReason: 'OUTCOME_APPROVED_BASELINE_CONTENT_MISSING',
      outcomeAssetId,
      sessionId: serializedSession.sessionId,
    })
  }
  const baselineValidation = sanitizeOutcomePostValidationSnapshot(approvedVersion.postValidation)
  if (!baselineValidation || !isOutcomePostValidationAllowed(baselineValidation)) {
    throw buildOutcomeDraftRevisionBlockedError({
      blockerReason: 'OUTCOME_APPROVED_BASELINE_VALIDATION_MISSING',
      outcomeAssetId,
      sessionId: serializedSession.sessionId,
    })
  }
  const draftValidationSummary = {
    ...cloneValue(baselineValidation),
    validationId: `outcome_post_val_baseline_${randomUUID()}`,
    mode: 'APPROVED_BASELINE_COPY',
    validationScope: 'OUTCOME_DRAFT_ITERATION',
    outcomeAssetId: '',
    outcomeAssetVersionId: '',
    draftId,
    draftIterationId,
    validatedAt: generatedAtIso,
  }
  const lineageSummary = buildOutcomeAssetLineageSummary({
    ...(approvedVersion.lineageSummary || approvedAsset.lineageSummary || {}),
    parentVersionId: approvedVersionId,
    generatedAt: generatedAtIso,
    componentExecutionEvidence: null,
  })
  lineageSummary.approvedBaseline = {
    sourceDraftId,
    sourceDraftIterationId,
    outcomeAssetId: normalizeText(approvedAsset.outcomeAssetId),
    outcomeAssetVersionId: approvedVersionId,
    versionNumber: Number(approvedVersion.versionNumber || 0),
    approvedAt: normalizeDateValue(approvedLineage.approvedAt),
    approvedBy: normalizeText(approvedLineage.approvedBy),
  }
  lineageSummary.draftRefinement = {
    operation: 'APPROVED_ASSET_REVISION_FORK',
    mode: 'APPROVED_BASELINE',
    intentType: 'REFINEMENT_REQUEST',
    sourceIterationId: sourceDraftIterationId,
    sourceIterationNumber: Number(sourceIteration.iterationNumber || approvedVersion.versionNumber || 0),
    compare: {
      available: true,
      fromIterationId: sourceDraftIterationId,
      toIterationId: draftIterationId,
    },
    revert: {
      available: false,
      targetIterationId: '',
    },
    preservedPreviousContent: true,
  }
  const knowledgePackBinding = sanitizePersistedKnowledgePackBinding(
    approvedVersion.knowledgePackBinding || approvedAsset.knowledgePackBinding,
  )
  const draftContextBindings = buildOutcomeContextBindings({
    assetType: DEFAULT_OUTCOME_ASSET_TYPE,
    contextType: 'DRAFT',
    knowledgePackBinding,
    runtimeScope,
    sessionId: serializedSession.sessionId,
    sourceOutput: approvedVersion.sourceOutputSnapshot || serializedSession.sourceOutput,
    truthSignature: approvedVersion.truthSignature || serializedSession.truthSignature,
  })
  const draftTitle = normalizeText(approvedVersion.title || approvedAsset.title)
    || buildOutcomeDraftTitle({ outputTypeLabel: approvedVersion.outputTypeLabel, session: serializedSession })
  const warnings = Array.isArray(approvedVersion.warnings) ? approvedVersion.warnings : []
  const limitations = Array.isArray(approvedVersion.limitations) ? approvedVersion.limitations : []
  const outcomeDraft = new OutcomeDraft({
    draftId,
    sessionId: serializedSession.sessionId,
    ...runtimeScope,
    workspaceType: DEFAULT_OUTCOME_WORKSPACE_TYPE,
    assetType: DEFAULT_OUTCOME_ASSET_TYPE,
    contractVersion: OUTCOME_STUDIO_CONTRACT_VERSION,
    phase: OUTCOME_STUDIO_PHASE,
    status: OUTCOME_STUDIO_DRAFT_STATUSES.ACTIVE,
    outputTypeKey: approvedVersion.outputTypeKey,
    outputTypeCapabilityKey: approvedVersion.outputTypeCapabilityKey,
    outputTypeLabel: approvedVersion.outputTypeLabel,
    title: draftTitle,
    sourceOutputAssetId: approvedVersion.sourceOutputAssetId || serializedSession.sourceOutputAssetId,
    truthSignature: cloneValue(approvedVersion.truthSignature || serializedSession.truthSignature),
    truthSignatureId: normalizeText(
      approvedVersion.truthSignature?.truthSignatureId
      || serializedSession.truthSignatureId
      || serializedSession.truthSignature?.truthSignatureId,
    ),
    knowledgePackBinding,
    currentIterationId: draftIterationId,
    currentIterationNumber: 1,
    contextBindings: draftContextBindings,
    lineageSummary,
    validationSummary: draftValidationSummary,
    warnings,
    limitations,
    createdBy: actorUserId,
  })
  const outcomeDraftIteration = new OutcomeDraftIteration({
    draftIterationId,
    draftId,
    previousIterationId: '',
    iterationNumber: 1,
    sessionId: serializedSession.sessionId,
    ...runtimeScope,
    workspaceType: DEFAULT_OUTCOME_WORKSPACE_TYPE,
    assetType: DEFAULT_OUTCOME_ASSET_TYPE,
    contractVersion: OUTCOME_STUDIO_CONTRACT_VERSION,
    phase: OUTCOME_STUDIO_PHASE,
    iterationType: OUTCOME_STUDIO_DRAFT_ITERATION_TYPES.INITIAL,
    status: OUTCOME_STUDIO_DRAFT_ITERATION_STATUSES.CURRENT,
    outputTypeKey: approvedVersion.outputTypeKey,
    outputTypeCapabilityKey: approvedVersion.outputTypeCapabilityKey,
    outputTypeLabel: approvedVersion.outputTypeLabel,
    title: draftTitle,
    truthSignatureId: normalizeText(
      approvedVersion.truthSignature?.truthSignatureId
      || serializedSession.truthSignatureId
      || serializedSession.truthSignature?.truthSignatureId,
    ),
    customerContent: sourceContent,
    validationSummary: draftValidationSummary,
    lineageSummary,
    warnings,
    limitations,
    generatedBy: actorUserId,
    generatedAt,
  })
  let failureStage = 'write'
  const persistRevisionAndAudit = async (dbSession = null) => {
    const saveOptions = dbSession ? { session: dbSession } : undefined
    await outcomeDraft.save(saveOptions)
    await outcomeDraftIteration.save(saveOptions)
    try {
      failureStage = 'draftRevisionAudit'
      await logOutcomeDraftGeneratedAudit({
        action: auditService.AUDIT_ACTIONS.OUTCOME_DRAFT_REVISED_FROM_APPROVED,
        auditRequest,
        dbSession,
        draft: outcomeDraft,
        runtimeInstance,
        summary: 'Outcome Studio approved output forked into a new unapproved working draft.',
        diff: {
          actorUserId,
          sessionId: serializedSession.sessionId,
          runtimeInstanceId: toIdString(runtimeObjectId),
          draftId,
          draftIterationId,
          outcomeAssetId: approvedAsset.outcomeAssetId,
          approvedAssetVersionId: approvedVersionId,
          approvedVersionNumber: Number(approvedVersion.versionNumber || 0),
          previousDraftStatus: OUTCOME_STUDIO_DRAFT_STATUSES.APPROVED,
          nextDraftStatus: OUTCOME_STUDIO_DRAFT_STATUSES.ACTIVE,
          preservedApprovedBaseline: true,
          executionEvidenceReset: true,
          baselineValidationMode: 'APPROVED_BASELINE_COPY',
        },
      })
    } catch (err) {
      err.outcomeDraftRevisionAuditFailure = failureStage
      throw err
    }
  }

  if (canUseMongoTransaction()) {
    const dbSession = await mongoose.startSession()
    try {
      await dbSession.withTransaction(async () => {
        await persistRevisionAndAudit(dbSession)
      })
    } catch (err) {
      if (err?.outcomeDraftRevisionAuditFailure === 'draftRevisionAudit') {
        throw failDraftRevisionAuditClosed(err, {
          draftId,
          draftIterationId,
          outcomeAssetId: approvedAsset.outcomeAssetId,
          approvedAssetVersionId: approvedVersionId,
        })
      }
      throw err
    } finally {
      await dbSession.endSession()
    }
  } else {
    try {
      await persistRevisionAndAudit()
    } catch (err) {
      await OutcomeDraftIteration.deleteOne({ _id: outcomeDraftIteration._id })
      await OutcomeDraft.deleteOne({ _id: outcomeDraft._id })
      if (err?.outcomeDraftRevisionAuditFailure === 'draftRevisionAudit') {
        throw failDraftRevisionAuditClosed(err, {
          draftId,
          draftIterationId,
          outcomeAssetId: approvedAsset.outcomeAssetId,
          approvedAssetVersionId: approvedVersionId,
        })
      }
      throw err
    }
  }

  return {
    draft: serializeCustomerOutcomeDraft(outcomeDraft, {
      currentEvidence,
      currentIteration: outcomeDraftIteration,
    }),
    draftIteration: serializeCustomerOutcomeDraftIteration(outcomeDraftIteration, {
      draft: outcomeDraft,
      knowledgePackBinding,
    }),
    approvedBaseline: {
      outcomeAssetId: normalizeText(approvedAsset.outcomeAssetId),
      outcomeAssetVersionId: approvedVersionId,
      versionNumber: Number(approvedVersion.versionNumber || 0),
      preserved: true,
    },
  }
}

export const approveRuntimeOutcomeDraft = async ({
  actorUserId,
  auditRequest,
  draftId,
  runtimeInstanceId,
  scopes,
  sessionId,
  deps = {},
} = {}) => {
  const runtimeInstance = await (deps.assertMutationPermission || assertOutcomeSessionMutationPermission)({
    actorUserId,
    runtimeInstanceId,
    scopes,
  })
  assertNormalOutcomeRuntime(runtimeInstance)
  const runtimeObjectId = runtimeInstance._id || runtimeInstance.id
  const session = await findOutcomeSessionForRuntime({
    detailsRuntimeInstanceId: runtimeInstanceId,
    runtimeInstanceId: runtimeObjectId,
    sessionId,
  })
  const currentEvidence = buildRuntimeTruthEvidence(runtimeInstance)
  const serializedSession = serializeOutcomeSession(session, { currentEvidence })

  if (serializedSession.status !== OUTCOME_STUDIO_SESSION_STATUSES.ACTIVE) {
    throw createOutcomeStudioError({
      status: 409,
      code: 'CONFLICT',
      message: 'Outcome Studio draft approval cannot run for a non-active session.',
      reason: OUTCOME_STUDIO_ERROR_REASONS.OUTCOME_SESSION_BLOCKED,
      details: {
        sessionId: serializedSession.sessionId,
        status: serializedSession.status,
        approvalAvailable: false,
      },
    })
  }

  assertOutcomeSessionTruthCurrent({
    actionLabel: 'draft approval',
    availabilityKey: 'approvalAvailable',
    session: serializedSession,
  })

  const activeDraft = await findActiveOutcomeDraftForApproval({
    draftId,
    runtimeInstanceId: runtimeObjectId,
    sessionId: serializedSession.sessionId,
    allowGovernedApproved: true,
  })
  const approvalScope = governedApprovalScope(runtimeInstance)
  const serializeWinner = (winner) => ({
    draft: serializeCustomerOutcomeDraft(winner.draft, { currentEvidence, currentIteration: winner.iteration }),
    draftIteration: serializeCustomerOutcomeDraftIteration(winner.iteration, { draft: winner.draft, knowledgePackBinding: winner.version.knowledgePackBinding }),
    asset: serializeOutcomeAssetSummary(winner.asset, { currentEvidence }),
    assetVersion: serializeCustomerOutcomeAssetVersion(winner.version, { currentEvidence }),
    renderOutput: projectRuntimeRenderOutput(winner.renderOutput), idempotent: true,
  })
  if (activeDraft.status === 'APPROVED' && activeDraft.phase === OUTCOME_STUDIO_GOVERNED_PHASE) {
    const state = await readGovernedApprovalState({ scope: approvalScope, sessionId: serializedSession.sessionId, draftId })
    const winner = await readCommittedGovernedApproval({ scope: approvalScope, sessionId: serializedSession.sessionId, draftId,
      expectedChain: state.iteration.lineageSummary.governedQualityChain })
    if (!winner) throw governedFinalisationConflict('OUTCOME_GOVERNED_APPROVAL_WINNER_INCOMPLETE')
    return serializeWinner(winner)
  }
  const currentDraftIteration = await findCurrentOutcomeDraftIterationForApproval({
    activeDraft,
    runtimeInstanceId: runtimeObjectId,
    sessionId: serializedSession.sessionId,
  })
  await assertOutcomeSuccessorApprovedDraftBinding({ runtime: runtimeInstance, draft: activeDraft, iteration: currentDraftIteration })
  const currentDraftPhase = normalizeText(currentDraftIteration.phase || activeDraft.phase)
  const confirmedRequestPlan = serializedSession.requestPlan
  const governedQualityChainRequired = Boolean(
    (confirmedRequestPlan?.requestId && confirmedRequestPlan?.planId)
      || currentDraftPhase === OUTCOME_STUDIO_GOVERNED_PHASE,
  )
  let governedApprovalState = null
  if (governedQualityChainRequired) {
    if (currentDraftPhase !== OUTCOME_STUDIO_GOVERNED_PHASE) throw governedFinalisationConflict('OUTCOME_GOVERNED_QUALITY_CHAIN_NOT_CURRENT')
    assertOutcomeQualityStageTransactionSupport()
    governedApprovalState = await readGovernedApprovalState({ scope: approvalScope, sessionId: serializedSession.sessionId, draftId })
    if (governedApprovalState.fingerprint !== governedApprovalSourceFingerprint({ session, draft: activeDraft, iteration: currentDraftIteration })) {
      throw governedFinalisationConflict('OUTCOME_GOVERNED_APPROVAL_SOURCE_CHANGED')
    }
    const acceptedContent = buildGovernedDraftCustomerContent(governedApprovalState.stages[4]).customerContent
    if (hashOutcomeQualityStageValue(projectOutcomeCustomerContent(currentDraftIteration.customerContent))
      !== hashOutcomeQualityStageValue(projectOutcomeCustomerContent(acceptedContent))) {
      throw governedFinalisationConflict('OUTCOME_GOVERNED_DRAFT_CONTENT_CHANGED')
    }
  }
  const approvalReadiness = buildOutcomeExecutionApprovalReadiness({
    draft: activeDraft,
    iteration: currentDraftIteration,
    knowledgePackBinding: activeDraft.knowledgePackBinding,
    requestPlan: confirmedRequestPlan,
  })
  if (!approvalReadiness.approvalAvailable) {
    throw buildOutcomeDraftApprovalBlockedError({
      blockerReason: approvalReadiness.blockerReason,
      currentIterationId: normalizeText(activeDraft.currentIterationId),
      draftId: activeDraft.draftId,
      sessionId: serializedSession.sessionId,
    })
  }
  assertCustomerReadyGeneration(currentDraftIteration, { action: 'approve this draft' })
  assertOutcomeCustomerLanguage({
    action: 'approve this draft',
    customerContent: currentDraftIteration.customerContent,
    limitations: currentDraftIteration.limitations || activeDraft.limitations,
    warnings: currentDraftIteration.warnings || activeDraft.warnings,
  })
  const approvedKnowledgePackBinding = sanitizePersistedKnowledgePackBinding(
    activeDraft.knowledgePackBinding,
  )

  const approvedAt = new Date()
  const approvedAtIso = approvedAt.toISOString()
  const runtimeScope = getRuntimeScope(runtimeInstance)
  const approvedBaseline = activeDraft.lineageSummary?.approvedBaseline || null
  let approvedBaselineAsset = null
  let approvedBaselineVersion = null
  if (approvedBaseline) {
    const baselineAssetId = normalizeText(approvedBaseline.outcomeAssetId)
    const baselineVersionId = normalizeText(approvedBaseline.outcomeAssetVersionId)
    if (!baselineAssetId || !baselineVersionId) {
      throw buildOutcomeDraftApprovalBlockedError({
        blockerReason: 'OUTCOME_APPROVED_BASELINE_LINKAGE_MISSING',
        currentIterationId: normalizeText(activeDraft.currentIterationId),
        draftId: activeDraft.draftId,
        sessionId: serializedSession.sessionId,
      })
    }
    approvedBaselineAsset = await findOutcomeAssetForRuntime({
      detailsRuntimeInstanceId: runtimeInstanceId,
      outcomeAssetId: baselineAssetId,
      runtimeInstanceId: runtimeObjectId,
    })
    approvedBaselineVersion = await findOutcomeAssetVersionForRuntime({
      detailsRuntimeInstanceId: runtimeInstanceId,
      outcomeAssetId: baselineAssetId,
      outcomeAssetVersionId: baselineVersionId,
      runtimeInstanceId: runtimeObjectId,
    })
    if (
      normalizeText(approvedBaselineAsset.sessionId) !== normalizeText(serializedSession.sessionId)
      || normalizeText(approvedBaselineAsset.currentVersionId) !== baselineVersionId
      || Number(approvedBaselineAsset.currentVersionNumber || 0) !== Number(approvedBaseline.versionNumber || 0)
      || normalizeToken(approvedBaselineVersion.status) !== OUTCOME_STUDIO_ASSET_VERSION_STATUSES.CURRENT
      || normalizeText(approvedBaselineVersion.outcomeAssetId) !== baselineAssetId
      || Number(approvedBaselineVersion.versionNumber || 0) !== Number(approvedBaseline.versionNumber || 0)
    ) {
      throw buildOutcomeDraftApprovalBlockedError({
        blockerReason: 'OUTCOME_APPROVED_BASELINE_POINTER_STALE',
        currentIterationId: normalizeText(activeDraft.currentIterationId),
        draftId: activeDraft.draftId,
        sessionId: serializedSession.sessionId,
      })
    }
  }
  const assetVersionIsAppend = Boolean(approvedBaselineAsset && approvedBaselineVersion)
  const outcomeAssetId = assetVersionIsAppend
    ? normalizeText(approvedBaselineAsset.outcomeAssetId)
    : buildOutcomeAssetId()
  const outcomeAssetVersionId = buildOutcomeAssetVersionId()
  const versionNumber = assetVersionIsAppend
    ? Number(approvedBaselineAsset.currentVersionNumber || 0) + 1
    : 1
  const parentVersionId = normalizeText(
    assetVersionIsAppend
      ? approvedBaselineVersion.outcomeAssetVersionId
      : activeDraft.lineageSummary?.parentVersionId
        || currentDraftIteration.lineageSummary?.parentVersionId,
  )
  const outputTypeKey = normalizeToken(activeDraft.outputTypeKey || serializedSession.sourceOutputTypeKey)
  const outputTypeCapabilityKey = assertPersistedOutputTypeCapabilityKey({
    actionLabel: 'approve this draft',
    availabilityKey: 'approvalAvailable',
    customerMessage: 'This draft cannot be approved until its output type is confirmed.',
    reason: OUTCOME_STUDIO_ERROR_REASONS.OUTCOME_DRAFT_APPROVAL_BLOCKED,
    records: [currentDraftIteration, activeDraft],
  })
  const outputTypeLabel = normalizeText(activeDraft.outputTypeLabel || serializedSession.sourceOutputTypeLabel)
  const sourceOutputAssetId = normalizeText(
    activeDraft.sourceOutputAssetId
    || serializedSession.sourceOutputAssetId
    || serializedSession.sourceOutput?.outputAssetId,
  )
  const title = projectApprovedOutcomeTitle({
    outputTypeLabel,
    title: activeDraft.title,
  }) || buildOutcomeAssetTitle({ session: serializedSession })
  const customerContent = buildApprovedOutcomeAssetVersionCustomerContent({
    customerContent: currentDraftIteration.customerContent,
  })
  const lineageSummary = {
    ...buildOutcomeAssetLineageSummary(
      currentDraftIteration.lineageSummary
      || activeDraft.lineageSummary
      || {},
    ),
    sourceOutputAssetId,
    sourceOutputTypeKey: outputTypeKey,
    sourceOutputTypeLabel: outputTypeLabel,
    truthSignatureStatus: normalizeToken(serializedSession.truthSignature?.status),
    truthSignatureCurrentness: normalizeToken(serializedSession.truthSignature?.currentness),
    parentVersionId,
    generatedAt: approvedAtIso,
    draftApproval: {
      operation: 'DRAFT_APPROVAL',
      draftId: normalizeText(activeDraft.draftId),
      draftIterationId: normalizeText(currentDraftIteration.draftIterationId),
      draftIterationNumber: Number(currentDraftIteration.iterationNumber || 0),
      approvedAt: approvedAtIso,
      approvedBy: actorUserId,
      outcomeAssetId,
      outcomeAssetVersionId,
      versionNumber,
    },
  }
  const postValidation = buildOutcomeAssetPostValidationSnapshot({
    asset: {
      outcomeAssetId,
      outputTypeKey,
    },
    customerContent,
    knowledgePackBinding: approvedKnowledgePackBinding,
    limitations: currentDraftIteration.limitations || activeDraft.limitations,
    truthSignature: serializedSession.truthSignature,
    validatedAt: approvedAtIso,
    version: {
      outcomeAssetVersionId,
      outputTypeKey,
    },
    warnings: currentDraftIteration.warnings || activeDraft.warnings,
  })
  if (!isOutcomePostValidationAllowed(postValidation)) {
    throw buildCustomerContentReviewError({ action: 'approve this draft' })
  }
  assertOutcomeAssetPostValidation({
    actionLabel: 'approval',
    asset: {
      outcomeAssetId,
    },
    availabilityKey: 'approvalAvailable',
    safetyGateCode: OUTCOME_STUDIO_SAFETY_GATE_CODES.ASSET_APPROVAL,
    version: {
      outcomeAssetVersionId,
      postValidation,
    },
  })

  const grrExecutionContext = normalizeText(currentDraftIteration.grrExecutionId)
    ? {
        executionId: currentDraftIteration.grrExecutionId,
        providerMode: lineageSummary.grrProviderMode,
        runtimeStateWrites: lineageSummary.grrRuntimeStateWrites,
        artifact: {
          runtimeArtifactId: currentDraftIteration.grrRuntimeArtifactId,
          certification: lineageSummary.grrCertification,
        },
      }
    : null
  const assetContextBindings = buildOutcomeContextBindings({
    assetType: DEFAULT_OUTCOME_ASSET_TYPE,
    contextType: 'ASSET',
    grrExecution: grrExecutionContext,
    knowledgePackBinding: approvedKnowledgePackBinding,
    outcomeAssetId,
    outcomeAssetVersionId,
    runtimeScope,
    sessionId: serializedSession.sessionId,
    sourceOutput: serializedSession.sourceOutput,
    truthSignature: serializedSession.truthSignature,
  })
  const versionContextBindings = buildOutcomeContextBindings({
    assetType: DEFAULT_OUTCOME_ASSET_TYPE,
    contextType: 'ASSET_VERSION',
    grrExecution: grrExecutionContext,
    knowledgePackBinding: approvedKnowledgePackBinding,
    outcomeAssetId,
    outcomeAssetVersionId,
    runtimeScope,
    sessionId: serializedSession.sessionId,
    sourceOutput: serializedSession.sourceOutput,
    truthSignature: serializedSession.truthSignature,
  })
  const approvedSelectedByLayer = activeDraft.knowledgePackBinding?.selectedByLayer || {}
  const approvedVisualSystem = Array.isArray(approvedSelectedByLayer.VISUAL_SYSTEM)
    && approvedSelectedByLayer.VISUAL_SYSTEM.length === 1
    ? approvedSelectedByLayer.VISUAL_SYSTEM[0]
    : null
  const renderingProfile = {
    outputContractResolution: cloneValue(versionContextBindings.outputContractResolution || null),
    visualSystemKey: normalizeCapabilityKey(
      activeDraft.visualSystemKey
      || activeDraft.contextBindings?.visualSystemKey
      || approvedVisualSystem?.capabilityKey,
    ),
    audience: normalizeText(activeDraft.audience || 'Leadership'),
  }
  const warnings = Array.isArray(currentDraftIteration.warnings) && currentDraftIteration.warnings.length
    ? currentDraftIteration.warnings
    : Array.isArray(activeDraft.warnings) ? activeDraft.warnings : []
  const limitations = Array.isArray(currentDraftIteration.limitations) && currentDraftIteration.limitations.length
    ? currentDraftIteration.limitations
    : Array.isArray(activeDraft.limitations) ? activeDraft.limitations : []
  const outcomeAssetFields = {
    outcomeAssetId,
    sessionId: serializedSession.sessionId,
    ...runtimeScope,
    workspaceType: DEFAULT_OUTCOME_WORKSPACE_TYPE,
    assetType: DEFAULT_OUTCOME_ASSET_TYPE,
    contractVersion: OUTCOME_STUDIO_CONTRACT_VERSION,
    phase: normalizeText(activeDraft.phase) || OUTCOME_STUDIO_PHASE,
    status: OUTCOME_STUDIO_ASSET_STATUSES.GENERATED,
    outputTypeKey,
    outputTypeCapabilityKey,
    outputTypeLabel,
    title,
    sourceOutputAssetId,
    currentVersionId: outcomeAssetVersionId,
    currentVersionNumber: versionNumber,
    sourceOutputSnapshot: serializedSession.sourceOutput,
    truthSignature: serializedSession.truthSignature,
    knowledgePackBinding: approvedKnowledgePackBinding,
    postValidation,
    contextBindings: assetContextBindings,
    lineageSummary,
    warnings,
    limitations,
    generatedBy: actorUserId,
    generatedAt: approvedAt,
  }
  const outcomeAsset = assetVersionIsAppend
    ? {
        ...approvedBaselineAsset,
        ...outcomeAssetFields,
        _id: approvedBaselineAsset._id,
      }
    : new OutcomeAsset(outcomeAssetFields)
  const outcomeAssetVersion = new OutcomeAssetVersion({
    outcomeAssetVersionId,
    outcomeAssetId,
    parentVersionId,
    sessionId: serializedSession.sessionId,
    ...runtimeScope,
    workspaceType: DEFAULT_OUTCOME_WORKSPACE_TYPE,
    assetType: DEFAULT_OUTCOME_ASSET_TYPE,
    contractVersion: OUTCOME_STUDIO_CONTRACT_VERSION,
    phase: normalizeText(activeDraft.phase) || OUTCOME_STUDIO_PHASE,
    versionNumber,
    status: OUTCOME_STUDIO_ASSET_VERSION_STATUSES.CURRENT,
    outputTypeKey,
    outputTypeCapabilityKey,
    outputTypeLabel,
    title,
    sourceOutputAssetId,
    sourceOutputSnapshot: serializedSession.sourceOutput,
    truthSignature: serializedSession.truthSignature,
    knowledgePackBinding: approvedKnowledgePackBinding,
    postValidation,
    contextBindings: versionContextBindings,
    renderingProfile,
    lineageSummary,
    customerContent,
    warnings,
    limitations,
    generatedBy: actorUserId,
    generatedAt: approvedAt,
  })
  let preparedRender = null
  if (governedApprovalState) {
    try {
      preparedRender = await prepareGovernedOutcomeApprovalRender({ state: governedApprovalState, assetVersion: outcomeAssetVersion,
        loadPackReceipt: deps.loadRenderingPackReceipt || loadRuntimeRenderingPackReceipt, prepareRender: deps.prepareRender })
    } catch (error) {
      throw mapAssetRenderingError(error, { format: 'MARKDOWN' })
    }
    lineageSummary.runtimeRevisionId = preparedRender.model.runtimeRevision.id
    lineageSummary.runtimeRevisionNumber = preparedRender.model.runtimeRevision.number
    lineageSummary.governedRender = { renderOutputId: preparedRender.record.renderOutputId, sourceContentChecksum: preparedRender.model.sourceContentChecksum,
      outputChecksum: preparedRender.record.artifact.outputChecksum, format: 'MARKDOWN',
      iterationContentFingerprint: hashOutcomeQualityStageValue(governedApprovalState.iteration.customerContent),
      assetContentFingerprint: hashOutcomeQualityStageValue(outcomeAssetVersion.customerContent) }
    outcomeAssetVersion.lineageSummary = { ...lineageSummary }
    outcomeAssetVersion.renderingProfile = { ...renderingProfile, frozenOutputContract: preparedRender.model.outputContract }
    if (!assetVersionIsAppend) outcomeAsset.lineageSummary = { ...lineageSummary }
  }
  let committedWinner = null
  const approvedDraft = {
    ...activeDraft,
    status: OUTCOME_STUDIO_DRAFT_STATUSES.APPROVED,
    approvedIterationId: currentDraftIteration.draftIterationId,
    approvedAssetVersionId: outcomeAssetVersionId,
    approvedBy: actorUserId,
    approvedAt,
    updatedAt: approvedAt,
  }
  const approvedDraftIteration = {
    ...currentDraftIteration,
    status: OUTCOME_STUDIO_DRAFT_ITERATION_STATUSES.APPROVED,
    updatedAt: approvedAt,
  }
  const assetRelationshipDocuments = createRuntimeGraphRelationshipDocuments(
    buildGeneratedAssetRuntimeGraphRelationships({
      actorUserId,
      asset: outcomeAsset,
      runtimeScope,
      session,
      version: outcomeAssetVersion,
    }),
  )

  let failureStage = 'write'
  let approvalClaimAcquired = false
  const persistApprovalAndAudit = async (dbSession = null) => {
    await assertOutcomeSuccessorApprovedDraftBinding({ runtime: runtimeInstance, draft: activeDraft,
      iteration: currentDraftIteration, session: dbSession })
    const saveOptions = dbSession ? { session: dbSession } : undefined
    const updateOptions = dbSession ? { session: dbSession } : undefined
    if (governedApprovalState) {
      const current = await readGovernedApprovalState({ scope: approvalScope, sessionId: serializedSession.sessionId, draftId, dbSession })
      if (current.draft.status === 'APPROVED') {
        committedWinner = await readCommittedGovernedApproval({ scope: approvalScope, sessionId: serializedSession.sessionId, draftId, dbSession,
          expectedChain: governedApprovalState.iteration.lineageSummary.governedQualityChain })
        if (!committedWinner) throw governedFinalisationConflict('OUTCOME_GOVERNED_APPROVAL_WINNER_INCOMPLETE')
        return
      }
      committedWinner = null
      if (current.fingerprint !== governedApprovalState.fingerprint || current.draft.status !== 'ACTIVE' || current.iteration.status !== 'CURRENT') {
        throw governedFinalisationConflict('OUTCOME_GOVERNED_APPROVAL_SOURCE_CHANGED')
      }
    }
    const draftClaimFilter = {
      ...(governedApprovalState ? approvalScope : {}),
      _id: activeDraft._id || activeDraft.id,
      status: OUTCOME_STUDIO_DRAFT_STATUSES.ACTIVE,
      currentIterationId: currentDraftIteration.draftIterationId,
      currentIterationNumber: Number(currentDraftIteration.iterationNumber || 0),
    }
    const draftApprovalUpdate = {
      $set: {
        status: OUTCOME_STUDIO_DRAFT_STATUSES.APPROVED,
        approvedIterationId: currentDraftIteration.draftIterationId,
        approvedAssetVersionId: outcomeAssetVersionId,
        approvedBy: actorUserId,
        approvedAt,
      },
    }
    const draftClaimResult = updateOptions
      ? await OutcomeDraft.updateOne(draftClaimFilter, draftApprovalUpdate, updateOptions)
      : await OutcomeDraft.updateOne(draftClaimFilter, draftApprovalUpdate)

    if (Number(draftClaimResult?.modifiedCount || 0) !== 1) {
      throw buildOutcomeDraftApprovalBlockedError({
        blockerReason: 'OUTCOME_DRAFT_ALREADY_APPROVED',
        currentIterationId: currentDraftIteration.draftIterationId,
        draftId: activeDraft.draftId,
        sessionId: serializedSession.sessionId,
      })
    }
    approvalClaimAcquired = true

    const iterationFilter = {
      runtimeInstanceId: runtimeObjectId,
      draftId: activeDraft.draftId,
      draftIterationId: currentDraftIteration.draftIterationId,
      status: OUTCOME_STUDIO_DRAFT_ITERATION_STATUSES.CURRENT,
    }
    const iterationApprovalUpdate = {
      $set: {
        status: OUTCOME_STUDIO_DRAFT_ITERATION_STATUSES.APPROVED,
      },
    }
    if (governedApprovalState) {
      const iterationClaim = await OutcomeDraftIteration.updateOne({ ...iterationFilter, ...approvalScope }, iterationApprovalUpdate, updateOptions)
      if (Number(iterationClaim.modifiedCount) !== 1) throw governedFinalisationConflict('OUTCOME_DRAFT_CURRENT_ITERATION_NOT_FOUND')
    } else if (updateOptions) {
      await OutcomeDraftIteration.updateMany(iterationFilter, iterationApprovalUpdate, updateOptions)
    } else {
      await OutcomeDraftIteration.updateMany(iterationFilter, iterationApprovalUpdate)
    }

    if (assetVersionIsAppend) {
      const assetClaimResult = updateOptions
        ? await OutcomeAsset.updateOne(
            {
              _id: approvedBaselineAsset._id,
              runtimeInstanceId: runtimeObjectId,
              outcomeAssetId,
              currentVersionId: approvedBaselineVersion.outcomeAssetVersionId,
              currentVersionNumber: Number(approvedBaselineVersion.versionNumber || 0),
            },
            {
              $set: {
                status: outcomeAssetFields.status,
                currentVersionId: outcomeAssetVersionId,
                currentVersionNumber: versionNumber,
                postValidation,
                contextBindings: assetContextBindings,
                lineageSummary,
                warnings,
                limitations,
                generatedBy: actorUserId,
                generatedAt: approvedAt,
              },
            },
            updateOptions,
          )
        : await OutcomeAsset.updateOne(
            {
              _id: approvedBaselineAsset._id,
              runtimeInstanceId: runtimeObjectId,
              outcomeAssetId,
              currentVersionId: approvedBaselineVersion.outcomeAssetVersionId,
              currentVersionNumber: Number(approvedBaselineVersion.versionNumber || 0),
            },
            {
              $set: {
                status: outcomeAssetFields.status,
                currentVersionId: outcomeAssetVersionId,
                currentVersionNumber: versionNumber,
                postValidation,
                contextBindings: assetContextBindings,
                lineageSummary,
                warnings,
                limitations,
                generatedBy: actorUserId,
                generatedAt: approvedAt,
              },
            },
          )
      if (Number(assetClaimResult?.modifiedCount || 0) !== 1) {
        throw buildOutcomeDraftApprovalBlockedError({
          blockerReason: 'OUTCOME_APPROVED_BASELINE_POINTER_STALE',
          currentIterationId: currentDraftIteration.draftIterationId,
          draftId: activeDraft.draftId,
          sessionId: serializedSession.sessionId,
        })
      }
    } else {
      await (governedApprovalState ? new OutcomeAsset(outcomeAsset.toObject({ depopulate: true })) : outcomeAsset).save(saveOptions)
    }
    await (governedApprovalState ? new OutcomeAssetVersion(outcomeAssetVersion.toObject({ depopulate: true })) : outcomeAssetVersion).save(saveOptions)
    if (preparedRender) await new OutcomeRenderOutput(preparedRender.record).save(saveOptions)
    try {
      await saveRuntimeGraphRelationshipDocuments(governedApprovalState
        ? assetRelationshipDocuments.map((doc) => new doc.constructor(doc.toObject({ depopulate: true })))
        : assetRelationshipDocuments, { dbSession })
    } catch (err) {
      err.outcomeGraphRelationshipFailure = 'approvedAsset'
      throw err
    }

    try {
      failureStage = 'draftApprovalAudit'
      await logOutcomeDraftGeneratedAudit({
        action: auditService.AUDIT_ACTIONS.OUTCOME_DRAFT_APPROVED,
        auditRequest,
        dbSession,
        draft: approvedDraft,
        runtimeInstance,
        summary: 'Outcome Studio conversation draft approved into a governed asset version.',
        diff: {
          actorUserId,
          sessionId: serializedSession.sessionId,
          runtimeInstanceId: toIdString(runtimeObjectId),
          draftId: activeDraft.draftId,
          draftIterationId: currentDraftIteration.draftIterationId,
          previousDraftStatus: normalizeToken(activeDraft.status),
          nextDraftStatus: OUTCOME_STUDIO_DRAFT_STATUSES.APPROVED,
          outcomeAssetId,
          outcomeAssetVersionId,
          versionNumber,
          approvalCreatedAssetVersion: !assetVersionIsAppend,
          assetVersionAppendedToExistingAsset: assetVersionIsAppend,
          truthSignatureStatus: serializedSession.truthSignature.status,
          truthSignatureCurrentness: serializedSession.truthSignature.currentness,
          postValidation: buildOutcomePostValidationAuditSummary(postValidation),
          runtimeGraphRelationshipCount: assetRelationshipDocuments.length,
        },
      })
      failureStage = 'assetAudit'
      await logOutcomeAssetGeneratedAudit({
        auditRequest,
        asset: outcomeAsset,
        dbSession,
        runtimeInstance,
        summary: 'Generated Outcome Studio governed asset version from approved conversation draft.',
        diff: {
          actorUserId,
          sessionId: serializedSession.sessionId,
          runtimeInstanceId: toIdString(runtimeObjectId),
          draftId: activeDraft.draftId,
          draftIterationId: currentDraftIteration.draftIterationId,
          outcomeAssetId,
          outcomeAssetVersionId,
          parentVersionId,
          versionNumber,
          assetVersionAppendedToExistingAsset: assetVersionIsAppend,
          sourceOutputAssetId,
          sourceOutputTypeKey: outputTypeKey,
          truthSignatureStatus: serializedSession.truthSignature.status,
          truthSignatureCurrentness: serializedSession.truthSignature.currentness,
          knowledgePackBindingStatus: approvedKnowledgePackBinding.status,
          knowledgePackResolutionPolicyVersion:
            approvedKnowledgePackBinding.resolution.policyVersion,
          knowledgePackActivationIds: approvedKnowledgePackBinding.lineage.activationIds,
          knowledgePackVersionIds: approvedKnowledgePackBinding.lineage.versionIds,
          knowledgePackContentHashes: approvedKnowledgePackBinding.lineage.contentHashes,
          postValidation: buildOutcomePostValidationAuditSummary(postValidation),
          generatedBodyAvailable: true,
          ...(preparedRender ? { governedRender: lineageSummary.governedRender } : {}),
          runtimeGraphRelationshipCount: assetRelationshipDocuments.length,
        },
      })
    } catch (err) {
      err.outcomeDraftApprovalAuditFailure = failureStage
      throw err
    }
  }

  if (canUseMongoTransaction()) {
    const dbSession = await mongoose.startSession()
    try {
      await dbSession.withTransaction(async () => {
        await persistApprovalAndAudit(dbSession)
      })
    } catch (err) {
      if (governedApprovalState) {
        const winner = await readCommittedGovernedApproval({ scope: approvalScope, sessionId: serializedSession.sessionId, draftId,
          expectedChain: governedApprovalState.iteration.lineageSummary.governedQualityChain })
        if (winner) return serializeWinner(winner)
      }
      if (err?.outcomeGraphRelationshipFailure === 'approvedAsset') {
        throw failGraphRelationshipClosed(err, {
          draftId: activeDraft.draftId,
          draftIterationId: currentDraftIteration.draftIterationId,
          outcomeAssetId,
          outcomeAssetVersionId,
        })
      }
      if (err?.outcomeDraftApprovalAuditFailure === 'draftApprovalAudit') {
        throw failDraftApprovalAuditClosed(err, {
          draftId: activeDraft.draftId,
          draftIterationId: currentDraftIteration.draftIterationId,
          outcomeAssetId,
          outcomeAssetVersionId,
        })
      }
      if (err?.outcomeDraftApprovalAuditFailure !== 'assetAudit') throw err
      throw failAssetGenerationAuditClosed(err, {
        draftId: activeDraft.draftId,
        draftIterationId: currentDraftIteration.draftIterationId,
        outcomeAssetId,
        outcomeAssetVersionId,
      })
    } finally {
      await dbSession.endSession()
    }
  } else {
    if (governedApprovalState) assertOutcomeQualityStageTransactionSupport()
    try {
      await persistApprovalAndAudit()
    } catch (err) {
      if (approvalClaimAcquired) {
        await deleteRuntimeGraphRelationshipDocuments(assetRelationshipDocuments)
        await OutcomeAssetVersion.deleteOne({ _id: outcomeAssetVersion._id })
        if (assetVersionIsAppend) {
          await OutcomeAsset.updateOne(
            {
              _id: approvedBaselineAsset._id,
              runtimeInstanceId: runtimeObjectId,
              outcomeAssetId,
              currentVersionId: outcomeAssetVersionId,
            },
            {
              $set: {
                status: approvedBaselineAsset.status,
                currentVersionId: approvedBaselineAsset.currentVersionId,
                currentVersionNumber: approvedBaselineAsset.currentVersionNumber,
                postValidation: approvedBaselineAsset.postValidation,
                contextBindings: approvedBaselineAsset.contextBindings,
                lineageSummary: approvedBaselineAsset.lineageSummary,
                warnings: approvedBaselineAsset.warnings || [],
                limitations: approvedBaselineAsset.limitations || [],
                generatedBy: approvedBaselineAsset.generatedBy,
                generatedAt: approvedBaselineAsset.generatedAt,
              },
            },
          )
        } else {
          await OutcomeAsset.deleteOne({ _id: outcomeAsset._id })
        }
        await OutcomeDraftIteration.updateMany(
          {
            runtimeInstanceId: runtimeObjectId,
            draftId: activeDraft.draftId,
            draftIterationId: currentDraftIteration.draftIterationId,
          },
          {
            $set: {
              status: OUTCOME_STUDIO_DRAFT_ITERATION_STATUSES.CURRENT,
            },
          },
        )
        await OutcomeDraft.updateOne(
          {
            _id: activeDraft._id || activeDraft.id,
            status: OUTCOME_STUDIO_DRAFT_STATUSES.APPROVED,
            approvedAssetVersionId: outcomeAssetVersionId,
          },
          {
            $set: {
              status: activeDraft.status || OUTCOME_STUDIO_DRAFT_STATUSES.ACTIVE,
              approvedIterationId: activeDraft.approvedIterationId || '',
              approvedAssetVersionId: activeDraft.approvedAssetVersionId || '',
              approvedBy: activeDraft.approvedBy || null,
              approvedAt: activeDraft.approvedAt || null,
            },
          },
        )
      }
      if (err?.outcomeGraphRelationshipFailure === 'approvedAsset') {
        throw failGraphRelationshipClosed(err, {
          draftId: activeDraft.draftId,
          draftIterationId: currentDraftIteration.draftIterationId,
          outcomeAssetId,
          outcomeAssetVersionId,
        })
      }
      if (err?.outcomeDraftApprovalAuditFailure === 'draftApprovalAudit') {
        throw failDraftApprovalAuditClosed(err, {
          draftId: activeDraft.draftId,
          draftIterationId: currentDraftIteration.draftIterationId,
          outcomeAssetId,
          outcomeAssetVersionId,
        })
      }
      if (err?.outcomeDraftApprovalAuditFailure !== 'assetAudit') throw err
      throw failAssetGenerationAuditClosed(err, {
        draftId: activeDraft.draftId,
        draftIterationId: currentDraftIteration.draftIterationId,
        outcomeAssetId,
        outcomeAssetVersionId,
      })
    }
  }

  if (committedWinner) return serializeWinner(committedWinner)
  return {
    ...(preparedRender ? { renderOutput: projectRuntimeRenderOutput(preparedRender.record), idempotent: false } : {}),
    draft: serializeCustomerOutcomeDraft(approvedDraft, {
      currentEvidence,
      currentIteration: approvedDraftIteration,
    }),
    draftIteration: serializeCustomerOutcomeDraftIteration(approvedDraftIteration, {
      draft: approvedDraft,
      knowledgePackBinding: approvedKnowledgePackBinding,
    }),
    asset: serializeOutcomeAssetSummary(outcomeAsset, { currentEvidence }),
    assetVersion: serializeCustomerOutcomeAssetVersion(outcomeAssetVersion, { currentEvidence }),
  }
}

export const discardRuntimeOutcomeDraft = async ({
  actorUserId,
  auditRequest,
  draftId,
  expectedUpdatedAt,
  runtimeInstanceId,
  scopes,
  sessionId,
} = {}) => {
  const runtimeInstance = await assertOutcomeSessionMutationPermission({
    actorUserId,
    runtimeInstanceId,
    scopes,
  })
  assertNormalOutcomeRuntime(runtimeInstance)
  const runtimeObjectId = runtimeInstance._id || runtimeInstance.id
  const session = await findOutcomeSessionForRuntime({
    detailsRuntimeInstanceId: runtimeInstanceId,
    runtimeInstanceId: runtimeObjectId,
    sessionId,
  })
  const currentEvidence = buildRuntimeTruthEvidence(runtimeInstance)
  const serializedSession = serializeOutcomeSession(session, { currentEvidence })

  if (serializedSession.status !== OUTCOME_STUDIO_SESSION_STATUSES.ACTIVE) {
    throw buildOutcomeDraftDiscardBlockedError({
      blockerReason: OUTCOME_STUDIO_DRAFT_DISCARD_BLOCKER_REASONS.SESSION_NOT_ACTIVE,
      draftId,
      sessionId: serializedSession.sessionId,
      status: serializedSession.status,
    })
  }

  const draftQuery = OutcomeDraft.findOne({
    runtimeInstanceId: runtimeObjectId,
    sessionId: serializedSession.sessionId,
    draftId: normalizeText(draftId),
  })
  const activeDraft = typeof draftQuery?.lean === 'function' ? await draftQuery.lean() : await draftQuery
  if (!activeDraft) {
    throw createOutcomeStudioError({
      status: 404,
      code: 'NOT_FOUND',
      message: 'Outcome Studio draft not found.',
      reason: OUTCOME_STUDIO_ERROR_REASONS.OUTCOME_DRAFT_NOT_FOUND,
      details: {
        runtimeInstanceId,
        sessionId: serializedSession.sessionId,
        draftId: normalizeText(draftId),
      },
    })
  }

  const currentStatus = normalizeToken(activeDraft.status)
  const currentIterationId = normalizeText(activeDraft.currentIterationId)
  if (currentStatus !== OUTCOME_STUDIO_DRAFT_STATUSES.ACTIVE) {
    throw buildOutcomeDraftDiscardBlockedError({
      blockerReason: OUTCOME_STUDIO_DRAFT_DISCARD_BLOCKER_REASONS.DRAFT_NOT_ACTIVE,
      currentIterationId,
      draftId: activeDraft.draftId,
      sessionId: serializedSession.sessionId,
      status: currentStatus,
    })
  }

  const expectedUpdatedAtIso = normalizeDateValue(expectedUpdatedAt)
  const loadedUpdatedAtIso = normalizeDateValue(activeDraft.updatedAt)
  if (!expectedUpdatedAtIso || loadedUpdatedAtIso !== expectedUpdatedAtIso) {
    throw buildOutcomeDraftDiscardBlockedError({
      blockerReason: OUTCOME_STUDIO_DRAFT_DISCARD_BLOCKER_REASONS.DRAFT_STALE,
      currentIterationId,
      draftId: activeDraft.draftId,
      sessionId: serializedSession.sessionId,
      status: currentStatus,
    })
  }

  const discardedAt = new Date()
  const discardedDraft = {
    ...activeDraft,
    status: OUTCOME_STUDIO_DRAFT_STATUSES.DISCARDED,
    discardedAt,
    discardedBy: actorUserId,
    updatedAt: discardedAt,
  }
  const claimFilter = {
    _id: activeDraft._id || activeDraft.id,
    status: OUTCOME_STUDIO_DRAFT_STATUSES.ACTIVE,
    updatedAt: new Date(expectedUpdatedAtIso),
    currentIterationId,
  }
  const discardUpdate = {
    $set: {
      status: OUTCOME_STUDIO_DRAFT_STATUSES.DISCARDED,
      discardedAt,
      discardedBy: actorUserId,
      updatedAt: discardedAt,
    },
  }
  let discardClaimAcquired = false

  const persistDiscardAndAudit = async (dbSession = null) => {
    const updateOptions = dbSession ? { session: dbSession } : undefined
    const claimResult = updateOptions
      ? await OutcomeDraft.updateOne(claimFilter, discardUpdate, updateOptions)
      : await OutcomeDraft.updateOne(claimFilter, discardUpdate)
    if (Number(claimResult?.modifiedCount || 0) !== 1) {
      throw buildOutcomeDraftDiscardBlockedError({
        blockerReason: OUTCOME_STUDIO_DRAFT_DISCARD_BLOCKER_REASONS.CONCURRENT_CHANGE,
        currentIterationId,
        draftId: activeDraft.draftId,
        sessionId: serializedSession.sessionId,
        status: currentStatus,
      })
    }
    discardClaimAcquired = true

    try {
      await logOutcomeDraftGeneratedAudit({
        action: auditService.AUDIT_ACTIONS.OUTCOME_DRAFT_DISCARDED,
        auditRequest,
        dbSession,
        draft: discardedDraft,
        runtimeInstance,
        summary: 'Outcome Studio working draft discarded and retained.',
        diff: {
          actorUserId,
          runtimeInstanceId: toIdString(runtimeObjectId),
          sessionId: serializedSession.sessionId,
          draftId: activeDraft.draftId,
          draftIterationId: currentIterationId,
          retainedIterationId: currentIterationId,
          previousDraftStatus: currentStatus,
          nextDraftStatus: OUTCOME_STUDIO_DRAFT_STATUSES.DISCARDED,
          discardedAt: discardedAt.toISOString(),
        },
      })
    } catch (err) {
      err.outcomeDraftDiscardAuditFailure = true
      throw err
    }
  }

  if (canUseMongoTransaction()) {
    const dbSession = await mongoose.startSession()
    try {
      await dbSession.withTransaction(async () => {
        await persistDiscardAndAudit(dbSession)
      })
    } catch (err) {
      if (!err?.outcomeDraftDiscardAuditFailure) throw err
      throw failDraftDiscardAuditClosed(err, {
        draftId: activeDraft.draftId,
        retainedIterationId: currentIterationId,
        sessionId: serializedSession.sessionId,
      })
    } finally {
      await dbSession.endSession()
    }
  } else {
    try {
      await persistDiscardAndAudit()
    } catch (err) {
      let rollbackError = null
      if (discardClaimAcquired) {
        try {
          const rollbackResult = await OutcomeDraft.updateOne(
            {
              _id: activeDraft._id || activeDraft.id,
              status: OUTCOME_STUDIO_DRAFT_STATUSES.DISCARDED,
              currentIterationId,
              discardedAt,
              discardedBy: actorUserId,
            },
            {
              $set: {
                status: activeDraft.status,
                discardedAt: activeDraft.discardedAt || null,
                discardedBy: activeDraft.discardedBy || null,
                updatedAt: activeDraft.updatedAt,
              },
            },
          )
          if (Number(rollbackResult?.modifiedCount || 0) !== 1) {
            rollbackError = new Error('Discard compensation did not restore the claimed draft.')
          }
        } catch (restoreError) {
          rollbackError = restoreError
        }
      }

      if (!err?.outcomeDraftDiscardAuditFailure) throw err
      throw failDraftDiscardAuditClosed(err, {
        draftId: activeDraft.draftId,
        retainedIterationId: currentIterationId,
        sessionId: serializedSession.sessionId,
        ...(rollbackError ? {
          rollbackFailure: {
            message: rollbackError.message || 'Discard compensation failed.',
          },
        } : {}),
      })
    }
  }

  return serializeCustomerOutcomeDraft(discardedDraft, { currentEvidence })
}

export const publishRuntimeOutcomeAsset = async ({
  actorUserId,
  auditRequest,
  outcomeAssetId,
  runtimeInstanceId,
  scopes,
} = {}) => {
  const runtimeInstance = await assertOutcomeSessionMutationPermission({
    actorUserId,
    runtimeInstanceId,
    scopes,
  })
  assertNormalOutcomeRuntime(runtimeInstance)
  const runtimeObjectId = runtimeInstance._id || runtimeInstance.id
  const asset = await findOutcomeAssetForRuntime({
    detailsRuntimeInstanceId: runtimeInstanceId,
    outcomeAssetId,
    runtimeInstanceId: runtimeObjectId,
  })
  const assetStatus = normalizeToken(asset.status)
  if (assetStatus !== OUTCOME_STUDIO_ASSET_STATUSES.GENERATED) {
    throw createOutcomeStudioError({
      status: 409,
      code: 'CONFLICT',
      message: 'Outcome Studio asset publish requires a generated asset that has not already been published.',
      reason: OUTCOME_STUDIO_ERROR_REASONS.OUTCOME_ASSET_PUBLISH_BLOCKED,
      details: {
        outcomeAssetId: normalizeText(asset.outcomeAssetId),
        status: assetStatus || 'UNKNOWN',
        publishAvailable: false,
        blockerReason: assetStatus === OUTCOME_STUDIO_ASSET_STATUSES.PUBLISHED
          ? 'OUTCOME_ASSET_ALREADY_PUBLISHED'
          : 'OUTCOME_ASSET_NOT_GENERATED',
        safetyGate: {
          code: OUTCOME_STUDIO_SAFETY_GATE_CODES.ASSET_PUBLISH,
          status: OUTCOME_STUDIO_SAFETY_GATE_STATUSES.BLOCKED,
        },
      },
    })
  }

  const currentEvidence = buildRuntimeTruthEvidence(runtimeInstance)
  const currentVersion = await findCurrentOutcomeAssetVersion({
    actionLabel: 'publish',
    asset,
    availabilityKey: 'publishAvailable',
    missingReason: OUTCOME_STUDIO_ERROR_REASONS.OUTCOME_ASSET_PUBLISH_BLOCKED,
    runtimeInstanceId: runtimeObjectId,
    safetyGateCode: OUTCOME_STUDIO_SAFETY_GATE_CODES.ASSET_PUBLISH,
  })
  const serializedAsset = serializeOutcomeAsset(asset, { currentEvidence })
  const serializedVersion = serializeOutcomeAssetVersion(currentVersion, { currentEvidence })
  assertCustomerReadyGeneration(currentVersion, { action: 'publish this content' })
  assertOutcomeCustomerLanguage({
    action: 'publish this content',
    customerContent: currentVersion.customerContent,
    limitations: currentVersion.limitations,
    warnings: currentVersion.warnings,
  })
  assertOutcomeAssetCurrentTruth({
    actionLabel: 'publish',
    asset: serializedAsset,
    availabilityKey: 'publishAvailable',
    reason: OUTCOME_STUDIO_ERROR_REASONS.OUTCOME_ASSET_PUBLISH_BLOCKED,
    safetyGateCode: OUTCOME_STUDIO_SAFETY_GATE_CODES.ASSET_PUBLISH,
    version: serializedVersion,
  })
  const postValidation = assertOutcomeAssetPostValidation({
    actionLabel: 'publish',
    asset: serializedAsset,
    availabilityKey: 'publishAvailable',
    safetyGateCode: OUTCOME_STUDIO_SAFETY_GATE_CODES.ASSET_PUBLISH,
    version: serializedVersion,
  })

  const publishedAt = new Date()
  const publishedAsset = {
    ...asset,
    previousStatus: serializedAsset.status,
    status: OUTCOME_STUDIO_ASSET_STATUSES.PUBLISHED,
    publishedBy: actorUserId,
    publishedAt,
    updatedAt: publishedAt,
  }
  const publishedAssetRelationshipDocuments = createRuntimeGraphRelationshipDocuments(
    buildPublishedAssetRuntimeGraphRelationships({
      actorUserId,
      asset: publishedAsset,
      runtimeScope: getRuntimeScope(runtimeInstance),
      version: currentVersion,
    }),
  )

  const persistPublishedAssetAndAudit = async (dbSession = null) => {
    const updateOptions = dbSession ? { session: dbSession } : undefined
    const updateResult = updateOptions
      ? await OutcomeAsset.updateOne({
          _id: asset._id,
          runtimeInstanceId: runtimeObjectId,
          outcomeAssetId: serializedAsset.outcomeAssetId,
          status: OUTCOME_STUDIO_ASSET_STATUSES.GENERATED,
        }, {
          $set: {
            status: OUTCOME_STUDIO_ASSET_STATUSES.PUBLISHED,
            publishedBy: actorUserId,
            publishedAt,
            updatedAt: publishedAt,
          },
        }, updateOptions)
      : await OutcomeAsset.updateOne({
          _id: asset._id,
          runtimeInstanceId: runtimeObjectId,
          outcomeAssetId: serializedAsset.outcomeAssetId,
          status: OUTCOME_STUDIO_ASSET_STATUSES.GENERATED,
        }, {
          $set: {
            status: OUTCOME_STUDIO_ASSET_STATUSES.PUBLISHED,
            publishedBy: actorUserId,
            publishedAt,
            updatedAt: publishedAt,
          },
        })

    if (!updateResult?.matchedCount && !updateResult?.modifiedCount) {
      throw createOutcomeStudioError({
        status: 409,
        code: 'CONFLICT',
        message: 'Outcome Studio asset publish could not confirm a generated asset mutation.',
        reason: OUTCOME_STUDIO_ERROR_REASONS.OUTCOME_ASSET_PUBLISH_BLOCKED,
        details: {
          outcomeAssetId: serializedAsset.outcomeAssetId,
          status: serializedAsset.status,
          publishAvailable: false,
          blockerReason: 'OUTCOME_ASSET_PUBLISH_MUTATION_NOT_CONFIRMED',
          safetyGate: {
            code: OUTCOME_STUDIO_SAFETY_GATE_CODES.ASSET_PUBLISH,
            status: OUTCOME_STUDIO_SAFETY_GATE_STATUSES.BLOCKED,
          },
        },
      })
    }

    try {
      await saveRuntimeGraphRelationshipDocuments(publishedAssetRelationshipDocuments, { dbSession })
    } catch (err) {
      err.outcomeGraphRelationshipFailure = 'publishedAsset'
      throw err
    }

    try {
      await logOutcomeAssetPublishedAudit({
        auditRequest,
        asset: publishedAsset,
        dbSession,
        runtimeInstance,
        diff: {
          actorUserId,
          outcomeAssetId: serializedAsset.outcomeAssetId,
          outcomeAssetVersionId: serializedVersion.outcomeAssetVersionId,
          previousStatus: serializedAsset.status,
          nextStatus: OUTCOME_STUDIO_ASSET_STATUSES.PUBLISHED,
          publishedAt: publishedAt.toISOString(),
          truthSignatureStatus: serializedAsset.truthSignature.status,
          truthSignatureCurrentness: serializedAsset.truthSignature.currentness,
          postValidation: buildOutcomePostValidationAuditSummary(postValidation),
          runtimeGraphRelationshipCount: publishedAssetRelationshipDocuments.length,
        },
        summary: 'Published Outcome Studio asset from current certified runtime truth.',
      })
    } catch (err) {
      err.outcomeAssetPublishAuditFailure = true
      throw err
    }
  }

  if (canUseMongoTransaction()) {
    const dbSession = await mongoose.startSession()
    try {
      await dbSession.withTransaction(async () => {
        await persistPublishedAssetAndAudit(dbSession)
      })
    } catch (err) {
      if (err?.outcomeGraphRelationshipFailure === 'publishedAsset') {
        throw failGraphRelationshipClosed(err, {
          outcomeAssetId: serializedAsset.outcomeAssetId,
          outcomeAssetVersionId: serializedVersion.outcomeAssetVersionId,
        })
      }
      if (!err?.outcomeAssetPublishAuditFailure) throw err
      throw failAssetPublishAuditClosed(err, {
        outcomeAssetId: serializedAsset.outcomeAssetId,
        outcomeAssetVersionId: serializedVersion.outcomeAssetVersionId,
      })
    } finally {
      await dbSession.endSession()
    }
  } else {
    try {
      await persistPublishedAssetAndAudit()
    } catch (err) {
      if (!err?.outcomeGraphRelationshipFailure && !err?.outcomeAssetPublishAuditFailure) {
        throw err
      }
      await deleteRuntimeGraphRelationshipDocuments(publishedAssetRelationshipDocuments)
      await OutcomeAsset.updateOne({ _id: asset._id }, {
        $set: {
          status: asset.status,
          publishedBy: asset.publishedBy || null,
          publishedAt: asset.publishedAt || null,
          updatedAt: asset.updatedAt || new Date(),
        },
      })
      if (err?.outcomeGraphRelationshipFailure === 'publishedAsset') {
        throw failGraphRelationshipClosed(err, {
          outcomeAssetId: serializedAsset.outcomeAssetId,
          outcomeAssetVersionId: serializedVersion.outcomeAssetVersionId,
        })
      }
      throw failAssetPublishAuditClosed(err, {
        outcomeAssetId: serializedAsset.outcomeAssetId,
        outcomeAssetVersionId: serializedVersion.outcomeAssetVersionId,
      })
    }
  }

  return {
    ...serializeOutcomeAssetSummary(publishedAsset, { currentEvidence }),
    publishAvailable: false,
    published: true,
  }
}

export const exportRuntimeOutcomeAsset = async ({
  actorUserId,
  auditRequest,
  format,
  outcomeAssetId,
  runtimeInstanceId,
  scopes,
  deps = {},
} = {}) => {
  const normalizedFormat = normalizeToken(format)
  if (!Object.values(OUTCOME_STUDIO_EXPORT_FORMATS).includes(normalizedFormat)) {
    throw createOutcomeStudioError({
      status: 422,
      code: 'VALIDATION_FAILED',
      message: 'Outcome Studio export format is not supported.',
      reason: OUTCOME_STUDIO_ERROR_REASONS.OUTCOME_ASSET_EXPORT_FORMAT_UNSUPPORTED,
      details: { format },
    })
  }

  const runtimeInstance = await (deps.getRuntimeInstance || getRuntimeInstance)({ runtimeInstanceId, scopes })
  assertNormalOutcomeRuntime(runtimeInstance)
  const runtimeObjectId = runtimeInstance._id || runtimeInstance.id
  const asset = await findOutcomeAssetForRuntime({
    detailsRuntimeInstanceId: runtimeInstanceId,
    outcomeAssetId,
    runtimeInstanceId: runtimeObjectId,
  })
  const currentEvidence = buildRuntimeTruthEvidence(runtimeInstance)
  const currentVersion = await findCurrentOutcomeAssetVersion({
    actionLabel: 'export',
    asset,
    availabilityKey: 'exportAvailable',
    missingReason: OUTCOME_STUDIO_ERROR_REASONS.OUTCOME_ASSET_EXPORT_CONTENT_UNAVAILABLE,
    runtimeInstanceId: runtimeObjectId,
  })
  const serializedAsset = serializeOutcomeAsset(asset, { currentEvidence })
  const serializedVersion = serializeOutcomeAssetVersion(currentVersion, { currentEvidence })
  assertCustomerReadyGeneration(currentVersion, { action: 'export this content' })
  assertOutcomeAssetCurrentTruth({
    actionLabel: 'export',
    asset: serializedAsset,
    availabilityKey: 'exportAvailable',
    reason: OUTCOME_STUDIO_ERROR_REASONS.OUTCOME_ASSET_EXPORT_BLOCKED,
    version: serializedVersion,
  })
  const postValidation = assertOutcomeAssetPostValidation({
    actionLabel: 'export',
    asset: serializedAsset,
    availabilityKey: 'exportAvailable',
    safetyGateCode: OUTCOME_STUDIO_SAFETY_GATE_CODES.EXPORT_RENDERER,
    version: serializedVersion,
  })
  const outputTypeCapabilityKey = assertPersistedOutputTypeCapabilityKey({
    actionLabel: 'export this content',
    availabilityKey: 'exportAvailable',
    customerMessage: 'This approved deliverable cannot be exported until its output type is confirmed.',
    reason: OUTCOME_STUDIO_ERROR_REASONS.OUTCOME_ASSET_EXPORT_BLOCKED,
    records: [serializedVersion, serializedAsset],
  })
  if (currentVersion.phase === OUTCOME_STUDIO_GOVERNED_PHASE) {
    const rendered = await renderRuntimeOutcomeAsset({ actorUserId, auditRequest, format, outcomeAssetId, runtimeInstanceId, scopes, deps })
    try {
      await logOutcomeAssetExportAudit({ auditRequest, asset, runtimeInstance,
        summary: 'Exported the exact completed governed Markdown output.',
        diff: { actorUserId, outcomeAssetId, outcomeAssetVersionId: currentVersion.outcomeAssetVersionId,
          format: normalizedFormat, renderOutputId: rendered.renderOutput.renderOutputId,
          outputChecksum: rendered.renderOutput.artifact.outputChecksum, contentIncludedInAudit: false } })
    } catch (error) {
      throw failExportAuditClosed(error, { outcomeAssetId, outcomeAssetVersionId: currentVersion.outcomeAssetVersionId,
        format: normalizedFormat, exportAvailable: false })
    }
    return rendered
  }
  const exportKnowledgeContextResult = await resolveOutcomeStudioKnowledgeContext({
    query: {
      ...getRuntimeScope(runtimeInstance),
      environmentKey: 'PRODUCTION',
      workspaceType: DEFAULT_OUTCOME_WORKSPACE_TYPE,
      requestedOutputTypeKey: outputTypeCapabilityKey,
      resolvedAt: new Date().toISOString(),
    },
  })
  const exportKnowledgeContext = assertOutcomeStudioKnowledgeContextReady({
    availabilityKey: 'exportAvailable',
    result: exportKnowledgeContextResult,
    reason: OUTCOME_STUDIO_ERROR_REASONS.OUTCOME_ASSET_EXPORT_BLOCKED,
  })
  const capabilityBinding = {
    outputSchemaKey: exportKnowledgeContext.outputSchema?.key,
    outputTypeKey: exportKnowledgeContext.outputType?.key,
    styleKey: exportKnowledgeContext.style?.key,
  }
  const { customerContent, markdown } = getOutcomeAssetVersionCustomerContent({
    format: normalizedFormat,
    outcomeAssetId: serializedAsset.outcomeAssetId,
    version: currentVersion,
  })
  const documentMetadata = {
    title: serializedAsset.title,
    deliverableType: serializedAsset.outputTypeLabel,
    outputTypeDisplayKey: serializedAsset.outputTypeKey,
    versionNumber: serializedVersion.versionNumber,
    status: serializedAsset.status,
    warnings: serializedAsset.warnings,
    limitations: serializedAsset.limitations,
  }
  const sourceBinding = {
    assetId: serializedAsset.outcomeAssetId,
    assetVersionId: serializedVersion.outcomeAssetVersionId,
    versionNumber: serializedVersion.versionNumber,
  }
  const governedContent = {
    markdown,
    structuredContent: projectOutcomeCustomerContent(customerContent),
  }
  let descriptor
  try {
    descriptor = describeOutputDerivative({
      capabilityBinding,
      documentMetadata,
      format: normalizedFormat,
    })
  } catch (err) {
    if (isOutputServiceError(err) && err.code === OUTPUT_SERVICE_ERROR_CODES.CAPABILITY_UNSUPPORTED) {
      throw createOutcomeStudioError({
        status: 422,
        code: 'VALIDATION_FAILED',
        message: 'Outcome Studio export format is not supported for this deliverable.',
        reason: OUTCOME_STUDIO_ERROR_REASONS.OUTCOME_ASSET_EXPORT_FORMAT_UNSUPPORTED,
        details: {
          exportAvailable: false,
          format: normalizedFormat,
          blockerReason: err.reason,
          outputTypeKey: exportKnowledgeContext.outputType?.key,
        },
      })
    }
    if (isOutputServiceError(err) && err.code === OUTPUT_SERVICE_ERROR_CODES.INPUT_INVALID) {
      throw createOutcomeStudioError({
        status: 409,
        code: 'CONFLICT',
        message: 'Outcome Studio asset export requires persisted customer content for the requested format.',
        reason: OUTCOME_STUDIO_ERROR_REASONS.OUTCOME_ASSET_EXPORT_CONTENT_UNAVAILABLE,
        details: { exportAvailable: false, format: normalizedFormat },
      })
    }
    throw createOutcomeStudioError({
      status: 500,
      code: 'OUTCOME_ACTION_FAILED',
      message: 'This deliverable could not be prepared for download.',
      reason: OUTCOME_STUDIO_ERROR_REASONS.OUTCOME_ASSET_EXPORT_RENDER_FAILED,
      details: { exportAvailable: false, format: normalizedFormat },
    })
  }
  assertOutcomeCustomerLanguage({
    action: 'export this content',
    customerContent,
    filename: descriptor.filename,
    limitations: serializedVersion.limitations,
    warnings: serializedVersion.warnings,
  })
  let renderedDerivative
  try {
    renderedDerivative = await renderOutputDerivative({
      capabilityBinding,
      documentMetadata,
      format: normalizedFormat,
      governedContent,
      sourceBinding,
      persistReadyEvidence: async (outputServiceEvidence) => logOutcomeAssetExportAudit({
        auditRequest,
        asset,
        diff: {
          actorUserId,
          runtimeInstanceId: String(runtimeObjectId),
          runtimeInstanceKey: serializedAsset.runtimeInstanceKey,
          outcomeAssetId: serializedAsset.outcomeAssetId,
          outcomeAssetVersionId: serializedVersion.outcomeAssetVersionId,
          versionNumber: serializedVersion.versionNumber,
          format: normalizedFormat,
          filename: descriptor.filename,
          mimeType: descriptor.mimeType,
          contentIncludedInAudit: false,
          postValidation: buildOutcomePostValidationAuditSummary(postValidation),
          outputService: outputServiceEvidence,
        },
        runtimeInstance,
        summary: `Outcome Studio asset ${serializedAsset.outcomeAssetId} exported as ${normalizedFormat}.`,
      }),
    })
  } catch (err) {
    if (isOutputServiceError(err) && err.code === OUTPUT_SERVICE_ERROR_CODES.READY_EVIDENCE_FAILED) {
      throw failExportAuditClosed(err.cause || err, {
        outcomeAssetId: serializedAsset.outcomeAssetId,
        outcomeAssetVersionId: serializedVersion.outcomeAssetVersionId,
        format: normalizedFormat,
        exportAvailable: false,
      })
    }
    if (isOutputServiceError(err) && err.code === OUTPUT_SERVICE_ERROR_CODES.CAPABILITY_UNSUPPORTED) {
      throw createOutcomeStudioError({
        status: 422,
        code: 'VALIDATION_FAILED',
        message: 'Outcome Studio export format is not supported for this deliverable.',
        reason: OUTCOME_STUDIO_ERROR_REASONS.OUTCOME_ASSET_EXPORT_FORMAT_UNSUPPORTED,
        details: { exportAvailable: false, format: normalizedFormat },
      })
    }
    if (isOutputServiceError(err) && err.code === OUTPUT_SERVICE_ERROR_CODES.INPUT_INVALID) {
      throw createOutcomeStudioError({
        status: 409,
        code: 'CONFLICT',
        message: 'Outcome Studio asset export requires persisted customer content for the requested format.',
        reason: OUTCOME_STUDIO_ERROR_REASONS.OUTCOME_ASSET_EXPORT_CONTENT_UNAVAILABLE,
        details: { exportAvailable: false, format: normalizedFormat },
      })
    }
    throw createOutcomeStudioError({
      status: 500,
      code: 'OUTCOME_ACTION_FAILED',
      message: 'This deliverable could not be prepared for download.',
      reason: OUTCOME_STUDIO_ERROR_REASONS.OUTCOME_ASSET_EXPORT_RENDER_FAILED,
      details: { exportAvailable: false, format: normalizedFormat },
    })
  }
  return renderedDerivative.delivery
}

const createAssetRenderingRuntimeError = ({
  status = 409,
  message = 'Outcome Studio could not prepare this governed render.',
  reason = 'OUTCOME_STUDIO_RENDER_BLOCKED',
  details = {},
} = {}) => createOutcomeStudioError({
  status,
  code: status >= 500 ? 'OUTCOME_ACTION_FAILED' : 'CONFLICT',
  message,
  reason,
  details: {
    exportAvailable: false,
    contentIncludedInError: false,
    ...details,
  },
})

const isStructuredRenderingObject = (value) => Boolean(
  value
  && typeof value === 'object'
  && !Array.isArray(value),
)

const getStructuredRenderingValue = (source, paths = []) => {
  for (const path of paths) {
    const value = path.split('.').reduce((current, key) => (
      current && typeof current === 'object' ? current[key] : undefined
    ), source)
    if (value !== undefined && value !== null) return value
  }
  return undefined
}

const parseRenderingPackContent = ({ content, pack }) => {
  try {
    const parsed = parseYaml(String(content || ''))
    return isStructuredRenderingObject(parsed) ? parsed : {}
  } catch (error) {
    throw createAssetRenderingRuntimeError({
      status: 409,
      reason: 'OUTCOME_STUDIO_RENDER_PACK_CONTENT_INVALID',
      message: 'A selected rendering pack could not be used safely.',
      details: {
        packKey: normalizeText(pack?.packKey),
        versionId: normalizeText(pack?.versionId),
      },
    })
  }
}

const renderingPackContentHash = (content) => `sha256:${createHash('sha256')
  .update(String(content || ''), 'utf8')
  .digest('hex')}`

const normalizeRenderingPackTokenKey = (value) => normalizeText(value)
  .replace(/[-_\s]/g, '')
  .toLowerCase()

const STYLE_RENDER_TOKEN_KEYS = Object.freeze({
  accentcolor: 'accentColor',
  calloutbackground: 'calloutBackground',
  headingcolor: 'headingColor',
  bodycolor: 'bodyColor',
  mutedcolor: 'mutedColor',
  bordercolor: 'borderColor',
  surfacecolor: 'surfaceColor',
})

const extractStyleRenderingTokens = (content) => {
  const source = getStructuredRenderingValue(content, [
    'tokens',
    'style.tokens',
    'theme.tokens',
    'rendering.tokens',
    'designTokens',
  ])
  if (!isStructuredRenderingObject(source)) return {}

  return Object.entries(source).reduce((result, [key, value]) => {
    const canonicalKey = STYLE_RENDER_TOKEN_KEYS[normalizeRenderingPackTokenKey(key)]
    const normalizedValue = normalizeText(value)
    if (!canonicalKey || !normalizedValue || normalizedValue.length > 32) return result
    if (!/^#[0-9a-f]{6}$/i.test(normalizedValue)) return result
    result[canonicalKey] = normalizedValue
    return result
  }, {})
}

const extractVisualSystemComponents = (content) => {
  const source = getStructuredRenderingValue(content, [
    'allowedComponents',
    'allowed_components',
    'components.allowed',
    'components.allowedComponents',
    'rendering.allowedComponents',
    'rendering.allowed_components',
    'visual.allowedComponents',
    'componentPolicy.allowed',
  ])
  const values = Array.isArray(source)
    ? source
    : Array.isArray(content.components) ? content.components : []
  return [...new Set(values.map(normalizeToken).filter(Boolean))]
}

const loadRuntimeRenderingPackReceipt = async ({ pack, role }) => {
  const packKey = normalizeText(pack?.packKey).toLowerCase()
  const versionId = normalizeText(pack?.versionId)
  if (!packKey || !versionId || !normalizeText(pack?.contentHash)) {
    throw createAssetRenderingRuntimeError({
      reason: `${role}_PACK_IDENTITY_INCOMPLETE`,
      message: 'A selected rendering pack is missing governed identity evidence.',
      details: { role },
    })
  }
  const loaded = await loadOutcomeKnowledgePackVersionContent({
    packId: pack.packId,
    versionId,
  })
  if (!loaded?.available || normalizeText(loaded.packKey).toLowerCase() !== packKey) {
    throw createAssetRenderingRuntimeError({
      reason: `${role}_PACK_CONTENT_UNAVAILABLE`,
      message: 'A selected rendering pack is not available for this governed asset.',
      details: { role, packKey, versionId },
    })
  }
  const expectedHash = renderingPackContentHash(loaded.content)
  if (expectedHash !== normalizeText(loaded.contentHash)
    || expectedHash !== normalizeText(pack.contentHash)) {
    throw createAssetRenderingRuntimeError({
      reason: `${role}_PACK_CONTENT_HASH_MISMATCH`,
      message: 'A selected rendering pack changed and cannot be used for this render.',
      details: { role, packKey, versionId },
    })
  }
  const content = parseRenderingPackContent({ content: loaded.content, pack })
  const receipt = {
    packKey,
    versionId,
    version: normalizeText(pack.semanticVersion || loaded.semanticVersion),
    contentHash: expectedHash,
    status: normalizeToken(pack.status || 'ACTIVE'),
  }
  if (role === 'STYLE') {
    const tokens = extractStyleRenderingTokens(content)
    if (Object.keys(tokens).length > 0) receipt.tokens = tokens
    return receipt
  }

  const allowedComponents = extractVisualSystemComponents(content)
  if (!allowedComponents.length) {
    throw createAssetRenderingRuntimeError({
      reason: 'VISUAL_SYSTEM_COMPONENTS_MISSING',
      message: 'The selected Visual System pack does not define an allowed component set.',
      details: { packKey, versionId },
    })
  }
  return { ...receipt, allowedComponents }
}

const buildRuntimeRenderEvidenceReferences = ({
  currentVersion,
  currentEvidence,
} = {}) => {
  const explicit = currentVersion.evidenceReferences
    || currentVersion.truthSignature?.evidence?.references
    || currentVersion.truthSignature?.evidence?.items
    || currentVersion.truthSignature?.evidence?.sources
  if (Array.isArray(explicit) && explicit.length > 0) return explicit

  const truthEvidence = currentVersion.truthSignature?.evidence
  const scalarEvidence = truthEvidence && typeof truthEvidence === 'object' && !Array.isArray(truthEvidence)
    ? truthEvidence
    : {}
  const runtimeEvidence = currentEvidence && typeof currentEvidence === 'object' ? currentEvidence : {}
  const values = [
    ...Object.entries(scalarEvidence),
    ...Object.entries(runtimeEvidence).map(([key, value]) => [`runtime.${key}`, value]),
  ].filter(([, value]) => normalizeText(value))
  const sourceId = normalizeText(
    currentVersion.sourceOutputAssetId
    || currentVersion.truthSignature?.truthSignatureId
    || currentVersion.outcomeAssetVersionId,
  )
  // Compatibility fallback preserves only the evidence locator identity. The
  // value may be customer-specific or narrative and must not be copied into a
  // Render Output receipt.
  return values.map(([key]) => ({
    sourceId,
    locator: key,
    status: 'ACCEPTED',
  }))
}

const buildRuntimeRenderGovernanceMarkers = ({
  currentVersion,
  runtimeRevisionId,
} = {}) => {
  const source = currentVersion.governanceMarkers && typeof currentVersion.governanceMarkers === 'object'
    ? currentVersion.governanceMarkers
    : {}
  const evidenceBoundary = normalizeText(
    source.evidenceBoundary
    || currentVersion.evidenceBoundary
    || currentVersion.truthSignature?.evidenceBoundary,
  ) || `Current accepted evidence bound to runtime revision ${runtimeRevisionId}.`
  const claimRestrictions = Array.isArray(source.claimRestrictions) && source.claimRestrictions.length
    ? source.claimRestrictions
    : Array.isArray(currentVersion.claimRestrictions) && currentVersion.claimRestrictions.length
      ? currentVersion.claimRestrictions
      : [
          'Do not invent quantified impact, ROI or named-customer proof.',
          'Do not create facts outside the recorded accepted evidence.',
        ]
  return {
    evidenceBoundary,
    claimRestrictions: claimRestrictions.map(normalizeText).filter(Boolean),
    warnings: Array.isArray(source.warnings) ? source.warnings : currentVersion.warnings,
    limitations: Array.isArray(source.limitations) ? source.limitations : currentVersion.limitations,
  }
}

const selectedRenderingPack = (binding, layer) => {
  const selected = binding?.selectedByLayer?.[layer]
  return Array.isArray(selected) && selected.length === 1 ? selected[0] : null
}

const buildRuntimeRenderingProfile = ({ currentVersion, context }) => {
  const profile = currentVersion.renderingProfile && typeof currentVersion.renderingProfile === 'object'
    ? currentVersion.renderingProfile
    : {}
  const contextBindings = currentVersion.contextBindings && typeof currentVersion.contextBindings === 'object'
    ? currentVersion.contextBindings
    : {}
  return {
    ...profile,
    visualSystemKey: normalizeText(
      profile.visualSystemKey
      || contextBindings.visualSystemKey
      || currentVersion.visualSystemKey,
    ).toLowerCase(),
    audience: normalizeText(profile.audience || currentVersion.audience || 'Leadership'),
    outputContractResolution: profile.outputContractResolution
      || contextBindings.outputContractResolution
      || null,
    context,
  }
}

const mapAssetRenderingError = (error, { format = '' } = {}) => {
  if (error?.status && error?.code) return error
  const reason = normalizeText(error?.reason || 'OUTCOME_STUDIO_RENDER_FAILED')
  const isConflict = [
    OUTCOME_STUDIO_ASSET_RENDERING_ERROR_CODES.INPUT_INVALID,
    OUTCOME_STUDIO_ASSET_RENDERING_ERROR_CODES.VISUAL_UNSUPPORTED,
    OUTCOME_STUDIO_ASSET_RENDERING_ERROR_CODES.CONTENT_CHANGED_REQUIRES_NEW_VERSION,
    OUTCOME_STUDIO_ASSET_RENDERING_ERROR_CODES.VALIDATION_FAILED,
  ].includes(error?.code)
  return createAssetRenderingRuntimeError({
    status: isConflict ? 409 : 500,
    reason,
    message: isConflict
      ? 'This governed render is not currently available.'
      : 'Outcome Studio could not complete the governed render. No download was created.',
    details: {
      format: normalizeToken(format),
      ...(error?.details && typeof error.details === 'object'
        ? Object.fromEntries(Object.entries(error.details).filter(([key]) => key !== 'content'))
        : {}),
    },
  })
}

const projectRuntimeRenderOutput = (output = {}) => {
  const plain = toPlainObject(output)
  return {
    renderOutputId: normalizeText(plain.renderOutputId),
    outcomeAssetId: normalizeText(plain.outcomeAssetId),
    outcomeAssetVersionId: normalizeText(plain.outcomeAssetVersionId),
    versionNumber: Number(plain.versionNumber || 0),
    format: normalizeToken(plain.format),
    status: normalizeToken(plain.status),
    sourceContentChecksum: normalizeText(plain.sourceContentChecksum),
    outputContract: cloneValue(plain.outputContract || {}),
    renderer: cloneValue(plain.renderer || {}),
    stylePackReceipt: cloneValue(plain.stylePackReceipt || {}),
    visualSystemPackReceipt: cloneValue(plain.visualSystemPackReceipt || {}),
    visualResolution: cloneValue(plain.visualResolution || {}),
    artifact: cloneValue(plain.artifact || {}),
    renderReceipt: cloneValue(plain.renderReceipt || {}),
    createdAt: normalizeDateValue(plain.createdAt),
    updatedAt: normalizeDateValue(plain.updatedAt),
  }
}

export const renderRuntimeOutcomeAsset = async ({
  actorUserId,
  auditRequest,
  format,
  outcomeAssetId,
  runtimeInstanceId,
  scopes,
  deps = {},
} = {}) => {
  const normalizedFormat = normalizeToken(format)
  if (!Object.values(OUTCOME_STUDIO_RENDER_FORMATS).includes(normalizedFormat)) {
    throw createAssetRenderingRuntimeError({
      status: 422,
      reason: OUTCOME_STUDIO_ERROR_REASONS.OUTCOME_ASSET_EXPORT_FORMAT_UNSUPPORTED,
      message: 'Outcome Studio render format is not supported.',
      details: { format: normalizedFormat },
    })
  }

  const runtimeInstance = await (deps.getRuntimeInstance || getRuntimeInstance)({ runtimeInstanceId, scopes })
  assertNormalOutcomeRuntime(runtimeInstance)
  const runtimeObjectId = runtimeInstance._id || runtimeInstance.id
  const asset = await findOutcomeAssetForRuntime({
    detailsRuntimeInstanceId: runtimeInstanceId,
    outcomeAssetId,
    runtimeInstanceId: runtimeObjectId,
  })
  const currentEvidence = buildRuntimeTruthEvidence(runtimeInstance)
  const currentVersion = await findCurrentOutcomeAssetVersion({
    actionLabel: 'render',
    asset,
    availabilityKey: 'exportAvailable',
    missingReason: OUTCOME_STUDIO_ERROR_REASONS.OUTCOME_ASSET_EXPORT_CONTENT_UNAVAILABLE,
    runtimeInstanceId: runtimeObjectId,
  })
  const serializedAsset = serializeOutcomeAsset(asset, { currentEvidence })
  const serializedVersion = serializeOutcomeAssetVersion(currentVersion, { currentEvidence })
  assertCustomerReadyGeneration(currentVersion, { action: 'render this content' })
  assertOutcomeAssetCurrentTruth({
    actionLabel: 'render this content',
    asset: serializedAsset,
    availabilityKey: 'exportAvailable',
    reason: OUTCOME_STUDIO_ERROR_REASONS.OUTCOME_ASSET_EXPORT_BLOCKED,
    version: serializedVersion,
  })
  const postValidation = assertOutcomeAssetPostValidation({
    actionLabel: 'render this content',
    asset: serializedAsset,
    availabilityKey: 'exportAvailable',
    safetyGateCode: OUTCOME_STUDIO_SAFETY_GATE_CODES.EXPORT_RENDERER,
    version: serializedVersion,
  })
  const outputTypeCapabilityKey = assertPersistedOutputTypeCapabilityKey({
    actionLabel: 'render this content',
    availabilityKey: 'exportAvailable',
    customerMessage: 'This approved deliverable cannot be rendered until its output type is confirmed.',
    reason: OUTCOME_STUDIO_ERROR_REASONS.OUTCOME_ASSET_EXPORT_BLOCKED,
    records: [serializedVersion, serializedAsset],
  })

  if (currentVersion.phase === OUTCOME_STUDIO_GOVERNED_PHASE) {
    if (normalizedFormat !== 'MARKDOWN') throw createAssetRenderingRuntimeError({ status: 422,
      reason: OUTCOME_STUDIO_ERROR_REASONS.OUTCOME_ASSET_EXPORT_FORMAT_UNSUPPORTED,
      message: 'This governed completion supports Markdown.', details: { exportAvailable: false, format: normalizedFormat } })
    const scope = governedApprovalScope(runtimeInstance)
    const draftId = currentVersion.lineageSummary?.draftApproval?.draftId
    const state = await readGovernedApprovalState({ scope, sessionId: currentVersion.sessionId, draftId })
    const winner = await readCommittedGovernedApproval({ scope, sessionId: currentVersion.sessionId, draftId,
      expectedChain: state.iteration.lineageSummary.governedQualityChain })
    if (!winner || winner.version.outcomeAssetVersionId !== currentVersion.outcomeAssetVersionId) {
      throw governedFinalisationConflict('OUTCOME_GOVERNED_APPROVAL_WINNER_INCOMPLETE')
    }
    let prepared
    try {
      prepared = await prepareGovernedOutcomeApprovalRender({ state, assetVersion: currentVersion,
        loadPackReceipt: deps.loadRenderingPackReceipt || loadRuntimeRenderingPackReceipt })
    } catch (error) { throw mapAssetRenderingError(error, { format: normalizedFormat }) }
    if (prepared.model.sourceContentChecksum !== winner.renderOutput.sourceContentChecksum
      || prepared.record.artifact.outputChecksum !== winner.renderOutput.artifact.outputChecksum) {
      throw governedFinalisationConflict('OUTCOME_GOVERNED_RENDER_RECEIPT_CHANGED')
    }
    return { format: 'MARKDOWN', filename: winner.renderOutput.artifact.filename,
      mimeType: winner.renderOutput.artifact.mimeType, encoding: 'base64', contentBase64: prepared.buffer.toString('base64'),
      exportAvailable: true, renderOutput: projectRuntimeRenderOutput(winner.renderOutput),
      sourceContentChecksum: winner.renderOutput.sourceContentChecksum, contentIncludedInReceipt: false }
  }
  const renderingProfile = buildRuntimeRenderingProfile({ currentVersion })
  if (!renderingProfile.visualSystemKey) {
    throw createAssetRenderingRuntimeError({
      reason: 'VISUAL_SYSTEM_NOT_BOUND_TO_ASSET_VERSION',
      message: 'This governed asset version does not have a Visual System pack bound for rendering.',
      details: { exportAvailable: false },
    })
  }
  const knowledgeContextResult = await resolveOutcomeStudioKnowledgeContext({
    query: {
      ...getRuntimeScope(runtimeInstance),
      environmentKey: 'PRODUCTION',
      workspaceType: DEFAULT_OUTCOME_WORKSPACE_TYPE,
      requestedOutputTypeKey: outputTypeCapabilityKey,
      visualSystemKey: renderingProfile.visualSystemKey,
      resolvedAt: new Date().toISOString(),
    },
  })
  const knowledgeContext = assertOutcomeStudioKnowledgeContextReady({
    availabilityKey: 'exportAvailable',
    result: knowledgeContextResult,
    reason: OUTCOME_STUDIO_ERROR_REASONS.OUTCOME_ASSET_EXPORT_BLOCKED,
  })
  const stylePack = selectedRenderingPack(knowledgeContextResult.reasoningBinding, 'STYLE')
  const visualSystemPack = selectedRenderingPack(knowledgeContextResult.reasoningBinding, 'VISUAL_SYSTEM')
  if (!stylePack || !visualSystemPack) {
    throw createAssetRenderingRuntimeError({
      reason: 'RENDERING_PACK_SELECTION_INCOMPLETE',
      message: 'The governed Style and Visual System packs could not be resolved for rendering.',
      details: { exportAvailable: false },
    })
  }
  let stylePackReceipt
  let visualSystemPackReceipt
  try {
    stylePackReceipt = await loadRuntimeRenderingPackReceipt({ pack: stylePack, role: 'STYLE' })
    visualSystemPackReceipt = await loadRuntimeRenderingPackReceipt({ pack: visualSystemPack, role: 'VISUAL_SYSTEM' })
  } catch (error) {
    throw error?.status ? error : mapAssetRenderingError(error, { format: normalizedFormat })
  }

  const runtimeRevisionId = normalizeText(
    currentVersion.runtimeRevisionId
    || currentVersion.lineageSummary?.runtimeRevisionId,
  )
  const runtimeRevisionNumber = Number(
    currentVersion.runtimeRevisionNumber
    || currentVersion.lineageSummary?.runtimeRevisionNumber
    || currentEvidence.runtimeRevision,
  )
  const evidenceReferences = buildRuntimeRenderEvidenceReferences({ currentVersion, currentEvidence })
  const governanceMarkers = buildRuntimeRenderGovernanceMarkers({ currentVersion, runtimeRevisionId })
  const visualIntent = currentVersion.visualIntent
    || renderingProfile.visualIntent
    || { layoutPattern: 'DOCUMENT', components: [{ type: 'CALLOUT', fallbackType: 'PARAGRAPH' }] }
  const outputContract = {
    outputTypeKey: normalizeText(knowledgeContext.outputType?.key),
    outputSchemaKey: normalizeText(knowledgeContext.outputSchema?.key),
    styleKey: normalizeText(knowledgeContext.style?.key),
    audience: renderingProfile.audience,
  }
  if (!runtimeRevisionId || !Number.isSafeInteger(runtimeRevisionNumber) || runtimeRevisionNumber < 1) {
    throw createAssetRenderingRuntimeError({
      reason: 'RUNTIME_REVISION_NOT_BOUND_TO_ASSET_VERSION',
      message: 'This governed asset version is missing its runtime revision evidence.',
      details: { exportAvailable: false },
    })
  }

  let existingQuery = OutcomeRenderOutput.find({
    runtimeInstanceId: runtimeObjectId,
    outcomeAssetId: serializedAsset.outcomeAssetId,
    outcomeAssetVersionId: serializedVersion.outcomeAssetVersionId,
  }).sort({ createdAt: -1 })
  const existingRenderOutputs = typeof existingQuery?.lean === 'function'
    ? await existingQuery.lean()
    : await existingQuery

  try {
    const rendered = await renderOutcomeStudioAsset({
      assetVersion: currentVersion,
      runtimeRevision: { id: runtimeRevisionId, number: runtimeRevisionNumber },
      outputContract,
      stylePackReceipt,
      visualSystemPackReceipt,
      evidenceReferences,
      governanceMarkers,
      visualIntent,
      formats: [normalizedFormat],
      existingRenderOutputs,
      persistRenderOutput: async (record) => {
        const saved = await new OutcomeRenderOutput(record).save()
        await OutcomeRenderOutput.updateMany(
          {
            runtimeInstanceId: runtimeObjectId,
            outcomeAssetId: serializedAsset.outcomeAssetId,
            outcomeAssetVersionId: serializedVersion.outcomeAssetVersionId,
            format: normalizedFormat,
            status: OUTCOME_STUDIO_RENDER_OUTPUT_STATUSES.READY,
            renderOutputId: { $ne: record.renderOutputId },
          },
          { $set: { status: OUTCOME_STUDIO_RENDER_OUTPUT_STATUSES.SUPERSEDED } },
        )
        return saved
      },
    })
    const first = rendered.renderOutputs[0]
    return {
      ...first.delivery,
      renderOutput: projectRuntimeRenderOutput(first.record),
      sourceContentChecksum: rendered.model.sourceContentChecksum,
      contentIncludedInReceipt: false,
      audit: {
        action: 'ASSET_RENDERED',
        actorUserId: actorUserId || null,
        requestBound: Boolean(auditRequest),
        postValidation: buildOutcomePostValidationAuditSummary(postValidation),
      },
    }
  } catch (error) {
    throw mapAssetRenderingError(error, { format: normalizedFormat })
  }
}

export const listRuntimeOutcomeAssetRenderOutputs = async ({
  outcomeAssetId,
  runtimeInstanceId,
  scopes,
} = {}) => {
  const runtimeInstance = await getRuntimeInstance({ runtimeInstanceId, scopes })
  assertNormalOutcomeRuntime(runtimeInstance)
  const runtimeObjectId = runtimeInstance._id || runtimeInstance.id
  const asset = await findOutcomeAssetForRuntime({
    detailsRuntimeInstanceId: runtimeInstanceId,
    outcomeAssetId,
    runtimeInstanceId: runtimeObjectId,
  })
  const currentEvidence = buildRuntimeTruthEvidence(runtimeInstance)
  const currentVersion = await findCurrentOutcomeAssetVersion({
    actionLabel: 'list render outputs for',
    asset,
    availabilityKey: 'exportAvailable',
    missingReason: OUTCOME_STUDIO_ERROR_REASONS.OUTCOME_ASSET_EXPORT_CONTENT_UNAVAILABLE,
    runtimeInstanceId: runtimeObjectId,
  })
  const serializedVersion = serializeOutcomeAssetVersion(currentVersion, { currentEvidence })
  const query = OutcomeRenderOutput.find({
    runtimeInstanceId: runtimeObjectId,
    outcomeAssetId: normalizeText(outcomeAssetId),
    outcomeAssetVersionId: serializedVersion.outcomeAssetVersionId,
  }).sort({ createdAt: -1 })
  const outputs = typeof query?.lean === 'function' ? await query.lean() : await query
  return {
    outcomeAssetId: normalizeText(outcomeAssetId),
    outcomeAssetVersionId: serializedVersion.outcomeAssetVersionId,
    versionNumber: serializedVersion.versionNumber,
    outputs: outputs.map(projectRuntimeRenderOutput),
    contentIncludedInResponse: false,
  }
}

export const updateRuntimeOutcomeSessionFromLatestTruth = async ({
  actorUserId,
  auditRequest,
  runtimeInstanceId,
  scopes,
  sessionId,
} = {}) => {
  const runtimeInstance = await assertOutcomeSessionMutationPermission({
    actorUserId,
    runtimeInstanceId,
    scopes,
  })
  assertNormalOutcomeRuntime(runtimeInstance)
  const runtimeObjectId = runtimeInstance._id || runtimeInstance.id
  const session = await findOutcomeSessionForRuntime({
    detailsRuntimeInstanceId: runtimeInstanceId,
    runtimeInstanceId: runtimeObjectId,
    sessionId,
  })
  const currentEvidence = buildRuntimeTruthEvidence(runtimeInstance)
  const serializedSession = serializeOutcomeSession(session, { currentEvidence })

  if (serializedSession.status !== OUTCOME_STUDIO_SESSION_STATUSES.ACTIVE) {
    throw createOutcomeStudioError({
      status: 409,
      code: 'CONFLICT',
      message: 'Outcome Studio session truth cannot be updated for a non-active session.',
      reason: OUTCOME_STUDIO_ERROR_REASONS.OUTCOME_SESSION_BLOCKED,
      details: {
        sessionId: serializedSession.sessionId,
        status: serializedSession.status,
      },
    })
  }

  const truthSignatureCurrentness = normalizeToken(serializedSession.truthSignature?.currentness)
  if (!TRUTH_SIGNATURE_DRIFT_CURRENTNESS.has(truthSignatureCurrentness)) {
    throw createOutcomeStudioError({
      status: 409,
      code: 'CONFLICT',
      message: 'Outcome Studio can update a session only when newer verified business information is available.',
      reason: OUTCOME_STUDIO_ERROR_REASONS.OUTCOME_TRUTH_UPDATE_BLOCKED,
      details: {
        sessionId: serializedSession.sessionId,
        truthSignatureId: serializedSession.truthSignatureId,
        truthSignatureCurrentness: truthSignatureCurrentness || '',
        updateAvailable: false,
        blockerReason: 'TRUTH_SIGNATURE_ALREADY_CURRENT',
        safetyGate: {
          code: OUTCOME_STUDIO_SAFETY_GATE_CODES.TRUTH_UPDATE_WORKFLOW,
          status: OUTCOME_STUDIO_SAFETY_GATE_STATUSES.BLOCKED,
        },
      },
    })
  }

  try {
    await logOutcomeSessionAudit({
      action: auditService.AUDIT_ACTIONS.OUTCOME_DRIFT_DETECTED,
      auditRequest,
      runtimeInstance,
      session: {
        ...serializedSession,
        _id: session._id || session.id,
      },
      summary: 'Outcome Studio session truth drift detected before update-from-latest-truth.',
      diff: {
        actorUserId,
        sessionId: serializedSession.sessionId,
        truthSignatureId: serializedSession.truthSignatureId,
        truthSignatureCurrentness,
        previousEvidence: serializedSession.truthSignature?.evidence || {},
        currentEvidence,
        updateAvailable: true,
        blockerReason: '',
        contentIncludedInAudit: false,
      },
    })
  } catch (err) {
    throw failTruthDriftAuditClosed(err, {
      sessionId: serializedSession.sessionId,
      truthSignatureId: serializedSession.truthSignatureId,
      truthSignatureCurrentness,
    })
  }

  const updateProofMissing = TRUTH_SIGNATURE_REQUIRED_CURRENT_PROOF
    .some((key) => !normalizeText(currentEvidence[key]))
  if (updateProofMissing) {
    throw createOutcomeStudioError({
      status: 409,
      code: 'CONFLICT',
      message: 'Outcome Studio cannot update the session because the latest verified business information is incomplete.',
      reason: OUTCOME_STUDIO_ERROR_REASONS.OUTCOME_TRUTH_UPDATE_BLOCKED,
      details: {
        sessionId: serializedSession.sessionId,
        truthSignatureId: serializedSession.truthSignatureId,
        truthSignatureCurrentness: truthSignatureCurrentness || '',
        updateAvailable: false,
        blockerReason: 'CURRENT_RUNTIME_PROOF_INCOMPLETE',
        safetyGate: {
          code: OUTCOME_STUDIO_SAFETY_GATE_CODES.TRUTH_UPDATE_WORKFLOW,
          status: OUTCOME_STUDIO_SAFETY_GATE_STATUSES.BLOCKED,
        },
      },
    })
  }

  const boundAt = new Date().toISOString()
  const previousTruthSignature = serializedSession.truthSignature || {}
  const nextTruthSignatureId = buildTruthSignatureId()
  const nextEvidence = {
    ...currentEvidence,
    sourceOutputAssetId: serializedSession.sourceOutputAssetId,
  }
  const nextTruthSignature = {
    ...cloneValue(previousTruthSignature),
    truthSignatureId: nextTruthSignatureId,
    status: OUTCOME_STUDIO_BINDING_STATUSES.PROJECTED,
    mode: previousTruthSignature.mode || 'PROJECTED_FROM_RUNTIME_EVIDENCE',
    persistence: 'SESSION_BOUND',
    currentness: 'CURRENT',
    boundAt,
    evidence: nextEvidence,
    missingEvidence: [],
  }
  const runtimeScope = getRuntimeScope(runtimeInstance)
  const truthSignatureRecord = new TruthSignature({
    truthSignatureId: nextTruthSignatureId,
    sessionId: serializedSession.sessionId,
    ...runtimeScope,
    contractVersion: OUTCOME_STUDIO_CONTRACT_VERSION,
    phase: OUTCOME_STUDIO_PHASE,
    status: nextTruthSignature.status,
    mode: nextTruthSignature.mode,
    persistence: nextTruthSignature.persistence,
    currentness: nextTruthSignature.currentness,
    sourceOutputAssetId: serializedSession.sourceOutputAssetId,
    sourceOutputTypeKey: serializedSession.sourceOutputTypeKey,
    sourceOutputTypeLabel: serializedSession.sourceOutputTypeLabel,
    sourceOutputSnapshot: serializedSession.sourceOutput,
    evidence: nextEvidence,
    missingEvidence: [],
    certification: previousTruthSignature.certification || null,
    graph: previousTruthSignature.graph || {},
    boundBy: actorUserId,
    boundAt,
  })
  const sessionUpdate = {
    truthSignatureId: nextTruthSignatureId,
    truthSignature: nextTruthSignature,
    lastActivityAt: boundAt,
  }
  const rollbackSessionUpdate = {
    truthSignatureId: serializedSession.truthSignatureId,
    truthSignature: previousTruthSignature,
    lastActivityAt: serializedSession.lastActivityAt || serializedSession.updatedAt || serializedSession.startedAt || boundAt,
  }
  const assetRebindFilter = {
    runtimeInstanceId: runtimeObjectId,
    sessionId: serializedSession.sessionId,
    status: {
      $nin: [
        OUTCOME_STUDIO_ASSET_STATUSES.PUBLISHED,
        OUTCOME_STUDIO_ASSET_STATUSES.SUPERSEDED,
        OUTCOME_STUDIO_ASSET_STATUSES.ARCHIVED,
      ],
    },
    publishedAt: null,
    'lineageSummary.draftApproval': { $exists: false },
  }
  const assetVersionRebindFilter = {
    ...assetRebindFilter,
    status: OUTCOME_STUDIO_ASSET_VERSION_STATUSES.CURRENT,
  }
  const nextAssetTruthUpdate = {
    truthSignature: nextTruthSignature,
    'lineageSummary.truthSignatureStatus': nextTruthSignature.status,
    'lineageSummary.truthSignatureCurrentness': nextTruthSignature.currentness,
  }
  const previousAssetTruthUpdate = {
    truthSignature: previousTruthSignature,
    'lineageSummary.truthSignatureStatus': previousTruthSignature.status,
    'lineageSummary.truthSignatureCurrentness': truthSignatureCurrentness,
  }
  let assetRebindResult = { modifiedCount: 0, matchedCount: 0 }
  let assetVersionRebindResult = { modifiedCount: 0, matchedCount: 0 }

  try {
    await truthSignatureRecord.save()
    await OutcomeSession.updateOne(
      { runtimeInstanceId: runtimeObjectId, sessionId: serializedSession.sessionId },
      { $set: sessionUpdate },
    )
    assetRebindResult = await OutcomeAsset.updateMany(
      assetRebindFilter,
      { $set: nextAssetTruthUpdate },
    )
    assetVersionRebindResult = await OutcomeAssetVersion.updateMany(
      assetVersionRebindFilter,
      { $set: nextAssetTruthUpdate },
    )
  } catch (err) {
    await OutcomeAsset.updateMany(
      assetRebindFilter,
      { $set: previousAssetTruthUpdate },
    )
    await OutcomeAssetVersion.updateMany(
      assetVersionRebindFilter,
      { $set: previousAssetTruthUpdate },
    )
    await TruthSignature.deleteOne({ _id: truthSignatureRecord._id })
    await OutcomeSession.updateOne(
      { runtimeInstanceId: runtimeObjectId, sessionId: serializedSession.sessionId },
      { $set: rollbackSessionUpdate },
    )
    throw err
  }

  try {
    await logOutcomeSessionAudit({
      action: auditService.AUDIT_ACTIONS.OUTCOME_UPDATED_FROM_NEW_TRUTH,
      auditRequest,
      runtimeInstance,
      session: {
        ...serializedSession,
        _id: session._id || session.id,
        truthSignatureId: nextTruthSignatureId,
      },
      summary: 'Outcome Studio session Truth Signature updated from current runtime proof.',
      diff: {
        actorUserId,
        sessionId: serializedSession.sessionId,
        previousTruthSignatureId: serializedSession.truthSignatureId,
        nextTruthSignatureId,
        previousTruthSignatureCurrentness: truthSignatureCurrentness,
        nextTruthSignatureCurrentness: 'CURRENT',
        previousEvidence: previousTruthSignature.evidence || {},
        currentEvidence: nextEvidence,
        reboundOutcomeAssets: Number(assetRebindResult?.modifiedCount || 0),
        reboundOutcomeAssetVersions: Number(assetVersionRebindResult?.modifiedCount || 0),
        contentIncludedInAudit: false,
      },
    })
  } catch (err) {
    await OutcomeSession.updateOne(
      { runtimeInstanceId: runtimeObjectId, sessionId: serializedSession.sessionId },
      { $set: rollbackSessionUpdate },
    )
    await OutcomeAsset.updateMany(
      assetRebindFilter,
      { $set: previousAssetTruthUpdate },
    )
    await OutcomeAssetVersion.updateMany(
      assetVersionRebindFilter,
      { $set: previousAssetTruthUpdate },
    )
    await TruthSignature.deleteOne({ _id: truthSignatureRecord._id })
    throw failTruthUpdateAuditClosed(err, {
      sessionId: serializedSession.sessionId,
      previousTruthSignatureId: serializedSession.truthSignatureId,
      nextTruthSignatureId,
    })
  }

  return {
    sessionId: serializedSession.sessionId,
    status: serializedSession.status,
    informationStatus: buildCustomerInformationStatus(
      sanitizePersistedTruthSignature(nextTruthSignature, { currentEvidence: nextEvidence }),
    ),
    updatedAt: boundAt,
    lastActivityAt: boundAt,
    update: {
      status: 'UPDATED',
      informationCurrentness: 'CURRENT',
      updatedAssetCount: Number(assetRebindResult?.modifiedCount || 0),
      updatedVersionCount: Number(assetVersionRebindResult?.modifiedCount || 0),
    },
  }
}

export const __testables = Object.freeze({
  buildDraftProviderCompositionCheck,
  resolveRequestPlanEvidenceCompositionCheck,
  buildConfirmedPlanMessageLookup,
  buildGovernedDraftCustomerContent,
  buildSafetyGates,
})
