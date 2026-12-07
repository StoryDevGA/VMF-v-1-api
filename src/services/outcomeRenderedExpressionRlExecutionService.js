import { projectOutcomeRlReasoningInvocationProfile, hashOutcomeRlReasoningInvocationProfile } from './outcomeRlReasoningInvocationProfile.js'
import mongoose from 'mongoose'
import { createHash } from 'node:crypto'
import { buildLiveTestEffectivePayload, buildLiveTestRequestFingerprint } from './governedReasoningRuntimeService.js'
import { buildOutcomeStudioProviderSafeRequest } from './outcomeStudioProviderSafeContextService.js'
import { normalizeOutcomeRenderedExpressionRlProviderOutput } from './openAiOutcomeRenderedExpressionRlProviderAdapter.js'
import { loadOutcomeMethodDocument } from './outcomeMethodDocumentService.js'
import { loadOutcomeKnowledgePackVersionContent } from './outcomeKnowledgePackRegistryService.js'
import { readRuntimeEvidenceToMeaningProviderProjection } from './outcomeRuntimeEvidenceToMeaningService.js'
import { assertCommercialOutputContract } from '../utils/outcomeCommercialExpressionProfile.js'
import { COMMERCIAL_RL_CONTEXT_VERSION, loadCommercialReviewDocuments } from './commercialOutputReviewContract.js'
import { buildRlTransportReviewReceipt, isRlTransportReviewLineage, verifyRlTransportReviewRecords, assertOutcomeInheritedSchemaTitlePolicy, assertOutcomeInheritedReasoningPolicy } from './outcomeRlTransportReviewContract.js'
import { NATIVE_EXPRESSION_PROFILE_VERSIONS, NATIVE_EXPRESSION_PRESENTATION_PROFILE_VERSION, NATIVE_EXPRESSION_SURFACE_PROFILE_VERSION,
  NATIVE_EXPRESSION_SCOPED_SURFACE_PROFILE_VERSION, NATIVE_EXPRESSION_NAVIGATION_PROFILE_VERSION, NATIVE_EXPRESSION_ACCESSIBLE_PROFILE_VERSION, NATIVE_EXPRESSION_DOCUMENT_PROFILE_VERSION, NATIVE_EXPRESSION_SECTION_ALIGNED_PROFILE_VERSION, NATIVE_EXPRESSION_PORTABLE_PROFILE_VERSION, NATIVE_EXPRESSION_VISIBLE_QUOTE_PROFILE_VERSION, NATIVE_EXPRESSION_QUOTE_SPACING_PROFILE_VERSION, NATIVE_EXPRESSION_ANSWER_SUMMARY_PROFILE_VERSION, NATIVE_EXPRESSION_LABELLED_QUOTE_PROFILE_VERSION, NATIVE_EXPRESSION_QUOTE_LEAD_IN_PROFILE_VERSION, NATIVE_EXPRESSION_CONTEXTUAL_CITATION_PROFILE_VERSION, NATIVE_EXPRESSION_EVIDENCE_LOCATION_PROFILE_VERSION } from '../utils/outcomeNativeExpressionProfile.js'
import { isNativeSourceAuthoringProjection } from './outcomeNativeSourceAssertionContract.js'
import { buildOutcomeRlAuditOmissionReceipt, RL_RENDER_AUDIT_PROJECTION_VERSION,
  RL_RENDER_AUDIT_RECIPE_PROJECTION_VERSION } from './outcomeRenderedExpressionRlAuditProjection.js'
import { RL_RENDERED_SURFACE_PROJECTION_VERSION, RL_SCOPED_RENDERED_SURFACE_PROJECTION_VERSION,
  RL_NAVIGATION_RENDERED_SURFACE_PROJECTION_VERSION, RL_ACCESSIBLE_RENDERED_SURFACE_PROJECTION_VERSION, RL_DOCUMENT_RENDERED_SURFACE_PROJECTION_VERSION, RL_SECTION_ALIGNED_RENDERED_SURFACE_PROJECTION_VERSION, RL_PORTABLE_RENDERED_SURFACE_PROJECTION_VERSION, RL_VISIBLE_QUOTATION_RENDERED_SURFACE_PROJECTION_VERSION, RL_ANSWER_SUMMARY_RENDERED_SURFACE_PROJECTION_VERSION, RL_LABELLED_QUOTE_RENDERED_SURFACE_PROJECTION_VERSION, RL_QUOTE_LEAD_IN_RENDERED_SURFACE_PROJECTION_VERSION, RL_CONTEXTUAL_CITATION_RENDERED_SURFACE_PROJECTION_VERSION, RL_EVIDENCE_LOCATION_RENDERED_SURFACE_PROJECTION_VERSION, buildOutcomeRlRenderedSurfaceCandidate } from './outcomeRenderedExpressionRlSurfaceProjection.js'
import { buildOutcomeRlRendererFacts, hashOutcomeRlRendererFacts } from './outcomeRenderedExpressionRlRendererFacts.js'
import { APPROVED_MEANING_RL_CONTEXT_VERSION, loadOutcomeApprovedMeaningBaseline,
  hashOutcomeApprovedMeaningBaseline, projectOutcomeRlRequirementApplicabilityReceipt } from './outcomeApprovedMeaningBaselineService.js'
import { RL_REQUIREMENT_APPLICABILITY_VERSION, RL_REQUIREMENT_APPLICABILITY_TITLE_VERSION, RL_REQUIREMENT_APPLICABILITY_RENDERING_CUE_VERSION } from './outcomeRlRequirementApplicabilityPolicy.js'
import { SELECTED_OUTPUT_RL_CONTEXT_VERSION, buildOutcomeSelectedOutputReviewContract,
  loadOutcomeSelectedOutputReviewDocuments } from './outcomeSelectedOutputReviewContract.js'

import {
  OUTCOME_QUALITY_STAGE_OUTPUT_TYPES,
  OUTCOME_QUALITY_STAGE_STATUSES,
  OUTCOME_QUALITY_STAGES,
  OUTCOME_RENDERED_EXPRESSION_RL_PROVIDER_CONFIG_VERSION,
  OUTCOME_RENDERED_EXPRESSION_RL_PROVIDER_SAFE_CONTEXT_VERSION,
  OUTCOME_RENDERED_EXPRESSION_RL_SCHEMA_VERSION,
  OUTCOME_RENDERED_EXPRESSION_SCHEMA_VERSION,
} from '../constants/outcomeGovernedQuality.js'
import { OUTCOME_STUDIO_PROVIDER_SAFE_CONTEXT_POLICY } from '../constants/outcomeStudioReadiness.js'
import {
  KNOWLEDGE_PACK_BOUNDARIES,
  resolveKnowledgePackBoundary,
} from '../constants/knowledgeRuntime.js'
import {
  GovernedReasoningExecution,
  GovernedRuntimeArtifact,
  OutcomeKnowledgeCompositionPlan,
  OutcomeQualityStageExecution,
  RuntimeInstance,
} from '../models/index.js'
import { createGovernedReasoningExecution } from './governedReasoningRuntimeService.js'
import {
  assertOutcomeKnowledgeCompositionPlanIntegrity,
  assertLegacyOutcomeKnowledgeCompositionPlan,
  assertOutcomeKnowledgeCompositionPlanMatchesRuntime,
} from './outcomeKnowledgeCompositionPlanService.js'
import { persistOutcomeRenderedExpressionRl } from './outcomePostArlQualityChainService.js'
import {
  assertOutcomeQualityStageTransactionSupport,
  buildOutcomeQualityStageExecutionCandidate,
  createOutcomeQualityStageExecution,
  hashOutcomeQualityStageValue,
  serializeOutcomeQualityStageExecution,
} from './outcomeQualityStageExecutionService.js'
import {
  assertOutcomeRenderedExpressionRlProviderSafeContext,
  buildOutcomeRenderedExpressionRlProviderSafeContext,
  projectOutcomeRenderedExpressionRlCandidate,
} from './outcomeRenderedExpressionRlProviderSafeContextService.js'

const SHA256_PATTERN = /^[a-f0-9]{64}$/
const SUCCESS = OUTCOME_QUALITY_STAGE_STATUSES.SUCCEEDED
export const outcomeRlAuditProjectionVersionForSource = source => [NATIVE_EXPRESSION_PRESENTATION_PROFILE_VERSION, NATIVE_EXPRESSION_SURFACE_PROFILE_VERSION, NATIVE_EXPRESSION_SCOPED_SURFACE_PROFILE_VERSION, NATIVE_EXPRESSION_NAVIGATION_PROFILE_VERSION, NATIVE_EXPRESSION_ACCESSIBLE_PROFILE_VERSION, NATIVE_EXPRESSION_DOCUMENT_PROFILE_VERSION, NATIVE_EXPRESSION_SECTION_ALIGNED_PROFILE_VERSION, NATIVE_EXPRESSION_PORTABLE_PROFILE_VERSION, NATIVE_EXPRESSION_VISIBLE_QUOTE_PROFILE_VERSION, NATIVE_EXPRESSION_QUOTE_SPACING_PROFILE_VERSION, NATIVE_EXPRESSION_ANSWER_SUMMARY_PROFILE_VERSION, NATIVE_EXPRESSION_LABELLED_QUOTE_PROFILE_VERSION, NATIVE_EXPRESSION_QUOTE_LEAD_IN_PROFILE_VERSION, NATIVE_EXPRESSION_CONTEXTUAL_CITATION_PROFILE_VERSION, NATIVE_EXPRESSION_EVIDENCE_LOCATION_PROFILE_VERSION].includes(source?.outputSnapshot?.expressionProfileVersion)
  ? RL_RENDER_AUDIT_RECIPE_PROJECTION_VERSION : RL_RENDER_AUDIT_PROJECTION_VERSION
export const outcomeRlSurfaceProjectionVersionForSource = source => source?.outputSnapshot?.expressionProfileVersion === NATIVE_EXPRESSION_EVIDENCE_LOCATION_PROFILE_VERSION
  ? RL_EVIDENCE_LOCATION_RENDERED_SURFACE_PROJECTION_VERSION : source?.outputSnapshot?.expressionProfileVersion === NATIVE_EXPRESSION_CONTEXTUAL_CITATION_PROFILE_VERSION
  ? RL_CONTEXTUAL_CITATION_RENDERED_SURFACE_PROJECTION_VERSION : source?.outputSnapshot?.expressionProfileVersion === NATIVE_EXPRESSION_QUOTE_LEAD_IN_PROFILE_VERSION
  ? RL_QUOTE_LEAD_IN_RENDERED_SURFACE_PROJECTION_VERSION : source?.outputSnapshot?.expressionProfileVersion === NATIVE_EXPRESSION_LABELLED_QUOTE_PROFILE_VERSION
  ? RL_LABELLED_QUOTE_RENDERED_SURFACE_PROJECTION_VERSION : source?.outputSnapshot?.expressionProfileVersion === NATIVE_EXPRESSION_ANSWER_SUMMARY_PROFILE_VERSION
  ? RL_ANSWER_SUMMARY_RENDERED_SURFACE_PROJECTION_VERSION : [NATIVE_EXPRESSION_VISIBLE_QUOTE_PROFILE_VERSION, NATIVE_EXPRESSION_QUOTE_SPACING_PROFILE_VERSION, NATIVE_EXPRESSION_ANSWER_SUMMARY_PROFILE_VERSION, NATIVE_EXPRESSION_LABELLED_QUOTE_PROFILE_VERSION, NATIVE_EXPRESSION_QUOTE_LEAD_IN_PROFILE_VERSION, NATIVE_EXPRESSION_CONTEXTUAL_CITATION_PROFILE_VERSION, NATIVE_EXPRESSION_EVIDENCE_LOCATION_PROFILE_VERSION].includes(source?.outputSnapshot?.expressionProfileVersion)
  ? RL_VISIBLE_QUOTATION_RENDERED_SURFACE_PROJECTION_VERSION : source?.outputSnapshot?.expressionProfileVersion === NATIVE_EXPRESSION_PORTABLE_PROFILE_VERSION
  ? RL_PORTABLE_RENDERED_SURFACE_PROJECTION_VERSION : source?.outputSnapshot?.expressionProfileVersion === NATIVE_EXPRESSION_SECTION_ALIGNED_PROFILE_VERSION
  ? RL_SECTION_ALIGNED_RENDERED_SURFACE_PROJECTION_VERSION : source?.outputSnapshot?.expressionProfileVersion === NATIVE_EXPRESSION_DOCUMENT_PROFILE_VERSION
  ? RL_DOCUMENT_RENDERED_SURFACE_PROJECTION_VERSION : source?.outputSnapshot?.expressionProfileVersion === NATIVE_EXPRESSION_ACCESSIBLE_PROFILE_VERSION
  ? RL_ACCESSIBLE_RENDERED_SURFACE_PROJECTION_VERSION : source?.outputSnapshot?.expressionProfileVersion === NATIVE_EXPRESSION_SCOPED_SURFACE_PROFILE_VERSION
  ? RL_SCOPED_RENDERED_SURFACE_PROJECTION_VERSION : source?.outputSnapshot?.expressionProfileVersion === NATIVE_EXPRESSION_NAVIGATION_PROFILE_VERSION
  ? RL_NAVIGATION_RENDERED_SURFACE_PROJECTION_VERSION : RL_RENDERED_SURFACE_PROJECTION_VERSION
const REQUIRED_DIMENSIONS = Object.freeze([
  'STATEMENTS', 'HEADINGS', 'DIAGRAMS', 'HIERARCHY', 'QUALIFICATION', 'ACCESSIBILITY', 'BRAND_EXPRESSION',
])
const RETRYABLE_PROVIDER_REASONS = new Set([
  'RENDERED_EXPRESSION_RL_PROVIDER_REQUEST_FAILED',
  'RENDERED_EXPRESSION_RL_PROVIDER_TIMEOUT',
  'RENDERED_EXPRESSION_RL_PROVIDER_NETWORK_FAILED',
  'RENDERED_EXPRESSION_RL_PROVIDER_TRANSIENT_FAILURE',
])
const PROVIDER_REASONS = new Set([
  ...RETRYABLE_PROVIDER_REASONS,
  'RENDERED_EXPRESSION_RL_PROVIDER_REJECTED',
  'RENDERED_EXPRESSION_RL_PROVIDER_CONTEXT_OVERFLOW',
  'RENDERED_EXPRESSION_RL_PROVIDER_REFUSED',
  'RENDERED_EXPRESSION_RL_PROVIDER_RESPONSE_INVALID',
  'RENDERED_EXPRESSION_RL_PROVIDER_OUTPUT_INVALID',
  'RENDERED_EXPRESSION_RL_PROVIDER_OUTPUT_TOO_LARGE',
])

const text = (value) => String(value ?? '').trim()
const lower = (value) => text(value).toLowerCase()
const upper = (value) => text(value).toUpperCase()
const toId = (value) => value?.toString ? value.toString() : text(value)
const toIso = (value) => {
  const date = value instanceof Date ? value : new Date(value)
  return Number.isFinite(date.getTime()) ? date.toISOString() : ''
}
const plain = (value) => value?.toObject ? value.toObject({ depopulate: true }) : value
const execQuery = async (query) => typeof query?.lean === 'function' ? query.lean() : query
const readLatest = async (model, filter, sort = { attemptNumber: -1 }) => {
  const query = model.findOne(filter)
  return execQuery(typeof query?.sort === 'function' ? query.sort(sort) : query)
}
const error = (code, message, field, status = 409) => Object.assign(new Error(message), {
  status,
  code,
  details: { reason: code, ...(field ? { field } : {}) },
})
const invalid = (field) => error('OUTCOME_RENDERED_EXPRESSION_RL_EXECUTION_INVALID', 'Rendered-expression RL execution input is invalid.', field, 422)
const bindingInvalid = (field) => error('OUTCOME_RENDERED_EXPRESSION_RL_BINDING_INVALID', 'Rendered-expression RL does not match the current plan.', field)
const historyInvalid = (field) => error('OUTCOME_RENDERED_EXPRESSION_RL_STAGE_HISTORY_INVALID', 'Rendered-expression RL stage history is not eligible.', field)
const lineageInvalid = (field) => error('OUTCOME_RENDERED_EXPRESSION_RL_LINEAGE_INVALID', 'Rendered-expression RL lineage is incomplete.', field)

const planScope = (requestBinding) => requestBinding
  ? { requestId: requestBinding.requestId }
  : { requestId: { $exists: false } }

const reviewIdentity = (source) => {
  const commercial = source?.outputSnapshot?.candidateType === 'COMMERCIAL_STRATEGY_AND_DECISION_PAPER'
  return {
    commercial,
    contextVersion: commercial ? COMMERCIAL_RL_CONTEXT_VERSION : OUTCOME_RENDERED_EXPRESSION_RL_PROVIDER_SAFE_CONTEXT_VERSION,
    styleKey: commercial ? 'selected-output-expression-review' : 'executive-brief-review',
    label: commercial ? 'Commercial Strategy and Decision Paper' : 'Executive Brief',
  }
}

const stageScope = (requestBinding) => requestBinding
  ? {
      requestId: requestBinding.requestId,
      draftId: requestBinding.draftId,
      draftIterationId: requestBinding.draftIterationId,
    }
  : { requestId: { $exists: false } }

const assertCurrentPlan = ({ selectedPlan, latestPlan, runtime, runtimeInstanceId, expectedPlanFingerprint, requestBinding }) => {
  let selected
  let latest
  try {
    selected = requestBinding
      ? assertOutcomeKnowledgeCompositionPlanIntegrity(selectedPlan)
      : assertLegacyOutcomeKnowledgeCompositionPlan(selectedPlan)
    latest = requestBinding
      ? assertOutcomeKnowledgeCompositionPlanIntegrity(latestPlan)
      : assertLegacyOutcomeKnowledgeCompositionPlan(latestPlan)
    assertOutcomeKnowledgeCompositionPlanMatchesRuntime(selected, runtime)
  } catch {
    throw bindingInvalid('planIntegrity')
  }
  if (toId(selected.runtimeInstanceId) !== toId(runtimeInstanceId)
    || lower(selected.planFingerprint) !== lower(expectedPlanFingerprint)
    || (requestBinding && text(selected.requestId) !== requestBinding.requestId)
    || toId(selected._id || selected.id) !== toId(latest._id || latest.id)
    || lower(selected.planFingerprint) !== lower(latest.planFingerprint)) throw bindingInvalid('currentPlan')
  return selected
}

const assertSource = ({ source, plan, runtimeInstanceId }) => {
  const stage = plain(source)
  if (!stage
    || stage.status !== SUCCESS
    || stage.stageKey !== OUTCOME_QUALITY_STAGES.OUTPUT_SHAPING
    || Number(stage.stageOrder) !== 5
    || toId(stage.runtimeInstanceId) !== toId(runtimeInstanceId)
    || text(stage.planId) !== text(plan.planId)
    || lower(stage.planFingerprint) !== lower(plan.planFingerprint)
    || !SHA256_PATTERN.test(lower(stage.attemptFingerprint))
    || !SHA256_PATTERN.test(lower(stage.outputFingerprint))
    || hashOutcomeQualityStageValue(stage.outputSnapshot) !== lower(stage.outputFingerprint)
    || stage.outputSnapshot?.outputType !== OUTCOME_QUALITY_STAGE_OUTPUT_TYPES.RENDERED_EXPRESSION
    || stage.outputSnapshot?.schemaVersion !== OUTCOME_RENDERED_EXPRESSION_SCHEMA_VERSION) {
    throw historyInvalid('renderedExpressionSource')
  }
  return stage
}

export const normalizeOutcomeRenderedExpressionRlMethodSelection = (pack) => {
  if (!pack || (pack.lifecycleStatus !== undefined && pack.lifecycleStatus !== 'ACTIVE')
    || (pack.status !== undefined && pack.status !== 'ACTIVE')
    || (pack.lifecycleStatus === undefined && pack.status === undefined)) {
    throw bindingInvalid('assignedPackLifecycle')
  }
  return { ...pack, status: 'ACTIVE' }
}

const buildBinding = (plan) => {
  const stage = plan.payload.stagePlan.find((entry) => entry.stageKey === OUTCOME_QUALITY_STAGES.RENDERED_EXPRESSION_RL)
  if (!stage || stage.order !== 6 || !Array.isArray(stage.assignedActivationIds) || stage.assignedActivationIds.length !== 1) {
    throw bindingInvalid('stagePlan')
  }
  const pack = plan.payload.resolution.selectedPacks.find((entry) => (
    text(entry.activationId) === text(stage.assignedActivationIds[0])
  ))
  if (!pack
    || !text(pack.versionId)
    || !Array.isArray(pack.stageAssignments)
    || !pack.stageAssignments.includes(OUTCOME_QUALITY_STAGES.RENDERED_EXPRESSION_RL)) throw bindingInvalid('assignedPack')
  if (resolveKnowledgePackBoundary(pack) !== KNOWLEDGE_PACK_BOUNDARIES.POST_GENERATION_VALIDATION) {
    throw bindingInvalid('assignedPackBoundary')
  }
  return { stage, pack }
}

export const buildOutcomeRenderedExpressionRlKnowledgeFacade = ({ plan, binding, source, selectedOutputReview = false }) => {
  const pack = { ...binding.pack }
  const layer = upper(pack.knowledgeLayer)
  const postValidationPacks = [pack]
  return {
    manifest: {
      sourceType: 'KNOWLEDGE_COMPOSITION_PLAN',
      policyKey: text(plan.payload.resolution.policyKey),
      policyVersion: text(plan.payload.resolution.policyVersion),
      manifestId: text(plan.planId),
      manifestKey: 'rendered-expression-rl',
      manifestName: 'Rendered-expression RL',
      semanticVersion: String(plan.planVersion),
      status: 'ACTIVE',
    },
    binding: {
      status: 'READY',
      mode: 'KCP_RENDERED_EXPRESSION_RL_STAGE_BINDING',
      requiredPacks: [pack],
      optionalPacks: [],
      validationPacks: [pack],
      providerContextPacks: [],
      preValidationPacks: [],
      postValidationPacks,
      systemOnlyPacks: [],
      selectedByLayer: { [layer]: [pack] },
      dependencyGraph: plan.payload.resolution.dependencyGraph || {},
      resolution: {
        status: 'READY',
        activeCount: 1,
        resolvedCount: 1,
        requiredCount: 1,
        optionalCount: 0,
        validationCount: 1,
        blockedCount: 0,
        requestedContextCategories: [],
        policyVersion: text(plan.payload.resolution.policyVersion),
        request: {
          requestedOutputTypeKey: 'rendered-expression-rl',
          requestedStyleKey: selectedOutputReview ? 'selected-output-expression-review' : reviewIdentity(source).styleKey,
        },
      },
      lineage: {
        resolvedAt: toIso(plan.resolvedAt || plan.createdAt),
        activationIds: [text(pack.activationId)],
        versionIds: [text(pack.versionId)],
        contentHashes: [lower(pack.contentHash)],
      },
    },
  }
}

export const buildOutcomeRenderedExpressionRlProviderInput = (source, { selectedOutputReview = false, selectedOutputTypeKey = 'governed-response' } = {}) => ({
  customerPrompt: `Review this ${selectedOutputReview ? selectedOutputTypeKey : reviewIdentity(source).label} rendered expression against the seven required RL dimensions.`,
  currentDraftMarkdown: '',
  request: {
    intentType: 'RENDERED_EXPRESSION_RL',
    refinement: false,
    outputTypeKey: 'RENDERED_EXPRESSION_RL',
    outputTypeLabel: 'Rendered-expression RL review',
    outputSchemaKey: 'fs-003-rendered-expression-rl-v0-2',
    requiredSections: [...REQUIRED_DIMENSIONS],
    styleKey: selectedOutputReview ? 'selected-output-expression-review' : reviewIdentity(source).styleKey,
    styleLabel: `${selectedOutputReview ? selectedOutputTypeKey : reviewIdentity(source).label} expression review`,
    requestedOutputTypeKey: 'rendered-expression-rl',
    requestedStyleKey: selectedOutputReview ? 'selected-output-expression-review' : reviewIdentity(source).styleKey,
    workspaceType: 'PLATFORM',
  },
})

const buildStageOutput = ({ generatedOutput, plan, source }) => {
  if (!generatedOutput
    || generatedOutput.outputType !== OUTCOME_QUALITY_STAGE_OUTPUT_TYPES.RENDERED_EXPRESSION_RL
    || generatedOutput.schemaVersion !== OUTCOME_RENDERED_EXPRESSION_RL_SCHEMA_VERSION
    || upper(generatedOutput.overallStatus) !== 'PASS'
    || !Array.isArray(generatedOutput.findings)
    || generatedOutput.findings.length !== 7) throw invalid('providerOutput')
  return {
    outputType: OUTCOME_QUALITY_STAGE_OUTPUT_TYPES.RENDERED_EXPRESSION_RL,
    schemaVersion: OUTCOME_RENDERED_EXPRESSION_RL_SCHEMA_VERSION,
    candidateStageExecutionId: source.stageExecutionId,
    candidateOutputFingerprint: lower(source.outputFingerprint),
    overallStatus: 'PASS',
    findings: generatedOutput.findings.map((finding) => ({ ...finding })),
    truthReferences: [...source.outputSnapshot.truthReferences],
    contributingActivationIds: [...plan.payload.stagePlan
      .find((stage) => stage.stageKey === OUTCOME_QUALITY_STAGES.RENDERED_EXPRESSION_RL)
      .assignedActivationIds],
    visibleGaps: [...source.outputSnapshot.visibleGaps],
  }
}

export const buildOutcomeRenderedExpressionRlFailureLineage = ({ latestRl, source, rlTransportReview } = {}) => {
  if (!latestRl) return {
    expectedLatestAttemptNumber: 0,
    predecessorStageExecutionId: source?.stageExecutionId,
    predecessorAttemptFingerprint: source?.attemptFingerprint,
  }
  if (!isRlTransportReviewLineage({ receipt: rlTransportReview, latest: latestRl, source })
    && (latestRl.status !== OUTCOME_QUALITY_STAGE_STATUSES.FAILED
    || latestRl.failure?.failureCode !== 'RENDERED_EXPRESSION_RL_REQUIRED_CHANGE'
    || source?.outputSnapshot?.revisionScope !== 'EXPRESSION_ONLY'
    || source?.outputSnapshot?.remediationSourceStageExecutionId !== latestRl.stageExecutionId
    || lower(source?.outputSnapshot?.remediationSourceAttemptFingerprint) !== lower(latestRl.attemptFingerprint))) {
    throw historyInvalid('failureLineage')
  }
  return {
    expectedLatestAttemptNumber: Number(latestRl.attemptNumber),
    predecessorStageExecutionId: latestRl.stageExecutionId,
    predecessorAttemptFingerprint: latestRl.attemptFingerprint,
  }
}

export const persistOutcomeRenderedExpressionRlFailure = async ({
  actorUserId, createStage, expectedPlanFingerprint, failureCode, grrExecutionId = '',
  grrRuntimeArtifactId = '', latestRl, plan, providerDescriptor, retryable, runtimeInstanceId,
  runtimeVersion, source, stageDeps, startedAt,
  requestBinding, scopes, completedAt, rlTransportReview,
}) => {
  const failureLineage = buildOutcomeRenderedExpressionRlFailureLineage({ latestRl, source, rlTransportReview })
  const args = {
    plan,
    runtimeInstanceId,
    expectedPlanFingerprint,
    stageKey: OUTCOME_QUALITY_STAGES.RENDERED_EXPRESSION_RL,
    ...failureLineage,
    sourceStageExecution: source,
    status: OUTCOME_QUALITY_STAGE_STATUSES.FAILED,
    failure: {
      failureCode,
      safeReason: `Rendered-expression RL did not pass the exact ${reviewIdentity(source).label} candidate.`,
      retryable,
    },
    executionIdentity: {
    ...(rlTransportReview ? { rlTransportReview } : {}),
      executionMode: 'LIVE_TEST',
      providerKey: lower(providerDescriptor.providerKey),
      providerConfigurationVersion: OUTCOME_RENDERED_EXPRESSION_RL_PROVIDER_CONFIG_VERSION,
      model: text(providerDescriptor.model),
      grrExecutionId,
      grrRuntimeArtifactId,
      runtimeVersion,
    },
    startedAt,
    completedAt: completedAt || new Date().toISOString(),
    requestBinding,
  }
  const candidate = buildOutcomeQualityStageExecutionCandidate(args)
  return createStage({
    planRecordId: toId(plan._id || plan.id),
    runtimeInstanceId,
    expectedPlanFingerprint,
    ...args,
    expectedAttemptFingerprint: candidate.attemptFingerprint,
    actorUserId,
    requestBinding,
    scopes,
    deps: stageDeps,
  })
}

// Persistence-only recovery. This function has no provider adapter/factory or GRR executor.
// The caller owns the signed journal fence and verifies immutable provider/audit hashes.
export const assertSavedOutcomeRenderedExpressionRlFailure = ({ execution, artifact, source, plan, runtime, classification }) => {
  assertSource({ source, plan, runtimeInstanceId: toId(runtime._id || runtime.id) })
  const binding = buildBinding(plan)
  const review = reviewIdentity(source)
  if (review.commercial) assertCommercialOutputContract(source.outputSnapshot.outputContract, { plan })
  const providerDescriptor = { providerKey: 'openai', model: text(execution.provider?.model), providerMode: 'LIVE_TEST',
    environment: 'TEST', safeContextPolicyKey: OUTCOME_STUDIO_PROVIDER_SAFE_CONTEXT_POLICY, failurePosture: 'FAIL_CLOSED' }
  const bindingFingerprint = hashOutcomeQualityStageValue({ targetStage: OUTCOME_QUALITY_STAGES.RENDERED_EXPRESSION_RL,
    planFingerprint: plan.planFingerprint, sourceStageExecutionId: source.stageExecutionId,
    sourceAttemptFingerprint: source.attemptFingerprint, sourceOutputFingerprint: source.outputFingerprint,
    providerContextVersion: review.contextVersion })
  const payload = { outputTypeKey: 'RENDERED_EXPRESSION_RL', requestedOutputTypeKey: 'rendered-expression-rl',
    requestedStyleKey: review.styleKey, executionIntent: `Review the exact ${review.label} rendered expression without changing meaning.`,
    idempotencyKey: `RENDERED_EXPRESSION_RL:${plan.planId}:v${plan.planVersion}:${bindingFingerprint.slice(0, 24)}`,
    workspaceType: 'PLATFORM', manifestId: plan.planId }
  const safeRequest = buildOutcomeStudioProviderSafeRequest({ providerDescriptor, providerInput: buildOutcomeRenderedExpressionRlProviderInput(source) })
  const requestFingerprint = buildLiveTestRequestFingerprint({ payload: buildLiveTestEffectivePayload({ payload, safeRequest }),
    providerContextBindingFingerprint: bindingFingerprint, providerContextContractVersion: review.contextVersion,
    providerDescriptor, runtimeInstance: runtime, safeRequest })
  const fingerprint = 'sha256:' + createHash('sha256').update(JSON.stringify({ requestFingerprint, syntheticClassification: classification })).digest('hex')
  const generatedOutput = normalizeOutcomeRenderedExpressionRlProviderOutput(artifact.generatedOutput)
  const same = (a, b) => hashOutcomeQualityStageValue(a) === hashOutcomeQualityStageValue(b)
  const metadata = artifact.safeJson?.metadata
  const times = [execution.requestedAt, execution.completedAt].map(toIso)
  if (generatedOutput.overallStatus !== 'FAIL' || !same(generatedOutput, artifact.generatedOutput)
    || !same(artifact.safeJson?.output, artifact.generatedOutput)
    || execution.executionEvidence?.providerContextContractVersion !== review.contextVersion
    || execution.requestFingerprint !== fingerprint || execution.executionEvidence?.requestFingerprint !== fingerprint
    || execution.idempotencyKey !== payload.idempotencyKey || execution.knowledgeManifest?.manifestId !== plan.planId
    || !same(execution.knowledgeBinding?.lineage?.activationIds, [binding.pack.activationId])
    || !same(execution.knowledgeBinding?.lineage?.versionIds, [binding.pack.versionId])
    || !same(execution.knowledgeBinding?.lineage?.contentHashes, [lower(binding.pack.contentHash)])
    || !same(execution.provider, artifact.safeJson?.provider) || execution.provider?.providerKey !== 'openai'
    || !providerDescriptor.model || execution.providerMode !== 'LIVE_TEST' || execution.provider?.liveProvider !== true
    || metadata?.configurationVersion !== OUTCOME_RENDERED_EXPRESSION_RL_PROVIDER_CONFIG_VERSION
    || metadata?.responseSchema?.version !== OUTCOME_RENDERED_EXPRESSION_RL_SCHEMA_VERSION
    || metadata?.responseSchema?.strict !== true || metadata?.responseSchema?.parsed !== true
    || !times[0] || !times[1] || times[0] > times[1] || times[1] > new Date().toISOString()) throw lineageInvalid('savedFailure')
  return { providerDescriptor, startedAt: times[0], completedAt: times[1] }
}
export const persistSavedOutcomeRenderedExpressionRlFailure = async ({ execution, artifact, source, plan, runtime, classification,
  actorUserId, scopes, requestBinding, deps = {} }) => {
  const verified = assertSavedOutcomeRenderedExpressionRlFailure({ execution, artifact, source, plan, runtime, classification })
  return persistOutcomeRenderedExpressionRlFailure({ ...verified, actorUserId, scopes, requestBinding,
    createStage: deps.createOutcomeQualityStageExecution || createOutcomeQualityStageExecution,
    expectedPlanFingerprint: plan.planFingerprint, failureCode: 'RENDERED_EXPRESSION_RL_REQUIRED_CHANGE',
    grrExecutionId: execution.executionId, grrRuntimeArtifactId: artifact.runtimeArtifactId, latestRl: null,
    plan, retryable: false, runtimeInstanceId: toId(runtime._id || runtime.id), runtimeVersion: toIso(runtime.updatedAt),
    source, stageDeps: deps.stageDeps || {} })
}

export const executeOutcomeRenderedExpressionRl = async ({
  actorUserId,
  auditRequest,
  expectedPlanFingerprint,
  planRecordId,
  providerAdapter,
  providerDescriptor,
  runtimeInstanceId,
  scopes,
  requestBinding,
  transportReviewFingerprint,
  selectedOutputReviewFingerprint,
  auditViewReviewFingerprint,
  plainSurfaceReviewFingerprint,
  outlineReviewFingerprint,
  approvedMeaningReviewFingerprint,
  applicabilityReviewFingerprint,
  schemaTitleReviewFingerprint,
  renderingCueReviewFingerprint,
  reasoningReviewFingerprint,
  captureRlReasoningResponse,
  deps = {},
} = {}) => {
  if (!mongoose.isValidObjectId(actorUserId)
    || !mongoose.isValidObjectId(planRecordId)
    || !mongoose.isValidObjectId(runtimeInstanceId)
    || !SHA256_PATTERN.test(lower(expectedPlanFingerprint))
    || typeof providerAdapter !== 'function'
    || text(providerAdapter.configurationVersion) !== OUTCOME_RENDERED_EXPRESSION_RL_PROVIDER_CONFIG_VERSION
    || lower(providerDescriptor?.providerKey) !== 'openai'
    || !text(providerDescriptor?.model)
    || providerDescriptor?.providerMode !== 'LIVE_TEST'
    || providerDescriptor?.environment !== 'TEST'
    || providerDescriptor?.safeContextPolicyKey !== OUTCOME_STUDIO_PROVIDER_SAFE_CONTEXT_POLICY
    || providerDescriptor?.failurePosture !== 'FAIL_CLOSED') throw invalid('identity')
  const models = {
    OutcomeKnowledgeCompositionPlan: deps.OutcomeKnowledgeCompositionPlan || OutcomeKnowledgeCompositionPlan,
    OutcomeQualityStageExecution: deps.OutcomeQualityStageExecution || OutcomeQualityStageExecution,
    RuntimeInstance: deps.RuntimeInstance || RuntimeInstance,
    GovernedReasoningExecution: deps.GovernedReasoningExecution || GovernedReasoningExecution,
    GovernedRuntimeArtifact: deps.GovernedRuntimeArtifact || GovernedRuntimeArtifact,
  }
  ;(deps.assertOutcomeQualityStageTransactionSupport || assertOutcomeQualityStageTransactionSupport)(deps.mongoose || mongoose)
  const [selectedPlan, latestPlan, runtime] = await Promise.all([
    execQuery(models.OutcomeKnowledgeCompositionPlan.findOne({ _id: planRecordId, runtimeInstanceId, ...planScope(requestBinding) })),
    readLatest(models.OutcomeKnowledgeCompositionPlan, { runtimeInstanceId, ...planScope(requestBinding) }, { planVersion: -1 }),
    execQuery(models.RuntimeInstance.findOne({ _id: runtimeInstanceId })),
  ])
  const plan = assertCurrentPlan({ selectedPlan, latestPlan, runtime, runtimeInstanceId, expectedPlanFingerprint, requestBinding })
  const [sourceRecord, latestRl] = await Promise.all([
    readLatest(models.OutcomeQualityStageExecution, {
      runtimeInstanceId, planId: plan.planId, ...stageScope(requestBinding), stageKey: OUTCOME_QUALITY_STAGES.OUTPUT_SHAPING,
    }),
    readLatest(models.OutcomeQualityStageExecution, {
      runtimeInstanceId, planId: plan.planId, ...stageScope(requestBinding), stageKey: OUTCOME_QUALITY_STAGES.RENDERED_EXPRESSION_RL,
    }),
  ])
  const source = assertSource({ source: sourceRecord, plan, runtimeInstanceId })
  const requestedPlainFingerprint = plainSurfaceReviewFingerprint || outlineReviewFingerprint || approvedMeaningReviewFingerprint || applicabilityReviewFingerprint || schemaTitleReviewFingerprint || renderingCueReviewFingerprint || reasoningReviewFingerprint
  if (reasoningReviewFingerprint && typeof captureRlReasoningResponse !== 'function') throw invalid('reasoningReviewReceiptCallback')
  const requestedReviewFingerprint = transportReviewFingerprint || selectedOutputReviewFingerprint || auditViewReviewFingerprint || requestedPlainFingerprint
  if (requestedReviewFingerprint && !latestRl) throw historyInvalid('transportReview')
  if ([transportReviewFingerprint, selectedOutputReviewFingerprint, auditViewReviewFingerprint, plainSurfaceReviewFingerprint, outlineReviewFingerprint, approvedMeaningReviewFingerprint, applicabilityReviewFingerprint, schemaTitleReviewFingerprint, renderingCueReviewFingerprint, reasoningReviewFingerprint].filter(Boolean).length > 1) throw historyInvalid('transportReview')
  const review = reviewIdentity(source)
  let rlTransportReview
  let selectedReview
  let approvedMeaningBaseline
  const nativeProjection = plan.payload.evidenceToMeaning ? readRuntimeEvidenceToMeaningProviderProjection(plan) : null
  const freshNativeRevision = latestRl?.status === 'FAILED'
    && latestRl.failure?.failureCode === 'RENDERED_EXPRESSION_RL_REQUIRED_CHANGE'
    && source.outputSnapshot?.revisionScope === 'EXPRESSION_ONLY'
    && source.outputSnapshot.remediationSourceStageExecutionId === latestRl.stageExecutionId
    && source.outputSnapshot.remediationSourceAttemptFingerprint === latestRl.attemptFingerprint
  const freshSelectedNativeReview = isNativeSourceAuthoringProjection(nativeProjection) && (!latestRl || freshNativeRevision)
  const navigationReview = freshSelectedNativeReview && source.outputSnapshot?.expressionProfileVersion === NATIVE_EXPRESSION_NAVIGATION_PROFILE_VERSION
  const applicabilityReview = Boolean(applicabilityReviewFingerprint || schemaTitleReviewFingerprint || renderingCueReviewFingerprint || reasoningReviewFingerprint || freshSelectedNativeReview)
  const inheritsReasoningPolicy = freshSelectedNativeReview && source.outputSnapshot?.expressionProfileVersion === NATIVE_EXPRESSION_EVIDENCE_LOCATION_PROFILE_VERSION
  if (inheritsReasoningPolicy) await assertOutcomeInheritedReasoningPolicy({ source, plan, models })
  const reasoningInvocation = Boolean(reasoningReviewFingerprint || inheritsReasoningPolicy)
  if (reasoningInvocation && typeof captureRlReasoningResponse !== 'function') throw invalid('reasoningReviewReceiptCallback')
  const inheritsTitlePolicy = !inheritsReasoningPolicy && freshSelectedNativeReview && [NATIVE_EXPRESSION_QUOTE_LEAD_IN_PROFILE_VERSION, NATIVE_EXPRESSION_CONTEXTUAL_CITATION_PROFILE_VERSION, NATIVE_EXPRESSION_EVIDENCE_LOCATION_PROFILE_VERSION].includes(source.outputSnapshot?.expressionProfileVersion)
  if (inheritsTitlePolicy) await assertOutcomeInheritedSchemaTitlePolicy({ source, plan, models })
  const applicabilityPolicyVersion = renderingCueReviewFingerprint || reasoningInvocation ? RL_REQUIREMENT_APPLICABILITY_RENDERING_CUE_VERSION : schemaTitleReviewFingerprint || inheritsTitlePolicy ? RL_REQUIREMENT_APPLICABILITY_TITLE_VERSION : RL_REQUIREMENT_APPLICABILITY_VERSION
  const visibleQuotations = Boolean(schemaTitleReviewFingerprint || renderingCueReviewFingerprint || reasoningReviewFingerprint || (freshSelectedNativeReview && [NATIVE_EXPRESSION_VISIBLE_QUOTE_PROFILE_VERSION, NATIVE_EXPRESSION_QUOTE_SPACING_PROFILE_VERSION, NATIVE_EXPRESSION_ANSWER_SUMMARY_PROFILE_VERSION, NATIVE_EXPRESSION_LABELLED_QUOTE_PROFILE_VERSION, NATIVE_EXPRESSION_QUOTE_LEAD_IN_PROFILE_VERSION, NATIVE_EXPRESSION_CONTEXTUAL_CITATION_PROFILE_VERSION, NATIVE_EXPRESSION_EVIDENCE_LOCATION_PROFILE_VERSION].includes(source.outputSnapshot?.expressionProfileVersion)))
  const needsBaseline = Boolean(approvedMeaningReviewFingerprint || applicabilityReview || freshSelectedNativeReview)
  const renderedOutline = Boolean(outlineReviewFingerprint || navigationReview || needsBaseline)
  const plainRenderedSurface = Boolean(requestedPlainFingerprint || navigationReview || needsBaseline)
  const renderAuditProjection = Boolean(auditViewReviewFingerprint || requestedPlainFingerprint || freshSelectedNativeReview)
  const renderedSurface = Boolean(requestedPlainFingerprint || (freshSelectedNativeReview && !requestedReviewFingerprint))
  if (selectedOutputReviewFingerprint || auditViewReviewFingerprint || requestedPlainFingerprint || freshSelectedNativeReview) {
    const selectedOutputContract = buildOutcomeSelectedOutputReviewContract({ plan, projection: nativeProjection })
    const selectedOutputDocuments = await loadOutcomeSelectedOutputReviewDocuments({ contract: selectedOutputContract,
      loadPackContent: deps.loadPackContent || loadOutcomeKnowledgePackVersionContent })
    selectedReview = { selectedOutputContract, selectedOutputDocuments }
    review.contextVersion = SELECTED_OUTPUT_RL_CONTEXT_VERSION
    review.styleKey = 'selected-output-expression-review'
    review.label = selectedOutputContract.outputTypeKey
  }
  if (needsBaseline) {
    approvedMeaningBaseline = await loadOutcomeApprovedMeaningBaseline({ plan, sourceStageExecution: source,
      projection: nativeProjection, models })
    review.contextVersion = APPROVED_MEANING_RL_CONTEXT_VERSION
  }
  if (review.commercial) assertCommercialOutputContract(source.outputSnapshot.outputContract, { plan })
  if (latestRl) {
    if (latestRl.status === SUCCESS) {
      if (latestRl.executionIdentity?.rlTransportReview) {
        const prior = await execQuery(models.OutcomeQualityStageExecution.findOne({
          runtimeInstanceId, planId: plan.planId, ...stageScope(requestBinding),
          stageExecutionId: latestRl.executionIdentity.rlTransportReview.failedStageExecutionId,
        }))
        await verifyRlTransportReviewRecords({ receipt: latestRl.executionIdentity.rlTransportReview, latest: prior,
          source, plan, identity: latestRl.executionIdentity, models })
        if (requestedReviewFingerprint && requestedReviewFingerprint !== prior.attemptFingerprint) throw historyInvalid('transportReview')
      } else {
        const revisedNativeSource = NATIVE_EXPRESSION_PROFILE_VERSIONS.includes(source.outputSnapshot?.expressionProfileVersion)
          && latestRl.outputSnapshot?.overallStatus === 'PASS'
          && hashOutcomeQualityStageValue(latestRl.outputSnapshot) === latestRl.outputFingerprint
          && latestRl.inputSnapshot?.sourceStage?.stageExecutionId === source.stageExecutionId
          && latestRl.inputSnapshot.sourceStage.attemptFingerprint === source.attemptFingerprint
          && latestRl.inputSnapshot.sourceStage.outputFingerprint === source.outputFingerprint
          && latestRl.outputSnapshot?.candidateStageExecutionId === source.stageExecutionId
          && latestRl.outputSnapshot.candidateOutputFingerprint === source.outputFingerprint
        if (!revisedNativeSource && (latestRl.predecessorStageExecutionId !== source.stageExecutionId
          || lower(latestRl.predecessorAttemptFingerprint) !== lower(source.attemptFingerprint))) throw historyInvalid('existingAttempt')
      }
      return { idempotent: true, grr: {
        executionId: text(latestRl.executionIdentity?.grrExecutionId),
        runtimeArtifactId: text(latestRl.executionIdentity?.grrRuntimeArtifactId),
      }, stage: serializeOutcomeQualityStageExecution(latestRl) }
    }
    if (requestedReviewFingerprint) {
      if (requestedReviewFingerprint !== latestRl.attemptFingerprint) throw historyInvalid('transportReview')
      const artifact = await execQuery(models.GovernedRuntimeArtifact.findOne({
        tenantId: plan.tenantId, customerId: plan.customerId, runtimeInstanceId,
        executionId: latestRl.executionIdentity?.grrExecutionId,
        runtimeArtifactId: latestRl.executionIdentity?.grrRuntimeArtifactId, status: 'GENERATED',
      }))
      rlTransportReview = buildRlTransportReviewReceipt({ latest: latestRl, source, artifact,
        ...(selectedReview ? { selectedContractFingerprint: hashOutcomeQualityStageValue(selectedReview.selectedOutputContract) } : {}),
        ...(auditViewReviewFingerprint || requestedPlainFingerprint ? { auditProjectionReceiptHash: hashOutcomeQualityStageValue(buildOutcomeRlAuditOmissionReceipt(nativeProjection,
          requestedPlainFingerprint ? { version: RL_RENDER_AUDIT_RECIPE_PROJECTION_VERSION,
            nativeExpression: source.inputSnapshot?.evidenceToMeaning?.nativeStageOutput?.expression } : {})) } : {}),
        ...(requestedPlainFingerprint ? { plainRenderedSurface: true } : {}),
        ...(approvedMeaningReviewFingerprint || applicabilityReviewFingerprint || schemaTitleReviewFingerprint || renderingCueReviewFingerprint || reasoningReviewFingerprint ? { approvedMeaningBaselineHash: hashOutcomeApprovedMeaningBaseline(approvedMeaningBaseline) } : {}),
        ...(applicabilityReviewFingerprint || schemaTitleReviewFingerprint || renderingCueReviewFingerprint || reasoningReviewFingerprint ? { approvedMeaningBaselineReceiptHash: projectOutcomeRlRequirementApplicabilityReceipt(approvedMeaningBaseline).approvedMeaningBaselineReceiptHash } : {}),
        ...(schemaTitleReviewFingerprint ? { schemaTitleReview: true } : {}),
        ...(renderingCueReviewFingerprint ? { renderingCueReview: true } : {}),
        ...(reasoningReviewFingerprint ? { reasoningReview: true } : {}),
        ...(outlineReviewFingerprint ? { rendererFactsHash: hashOutcomeRlRendererFacts(buildOutcomeRlRendererFacts(
          buildOutcomeRlRenderedSurfaceCandidate(projectOutcomeRenderedExpressionRlCandidate(source, nativeProjection),
            { profileVersion: source.outputSnapshot.expressionProfileVersion, projection: nativeProjection }))) } : {}) })
      await verifyRlTransportReviewRecords({ receipt: rlTransportReview, latest: latestRl, source, plan, models })
    } else if (latestRl.failure?.failureCode !== 'RENDERED_EXPRESSION_RL_REQUIRED_CHANGE'
      || source.outputSnapshot?.revisionScope !== 'EXPRESSION_ONLY'
      || source.outputSnapshot?.remediationSourceStageExecutionId !== latestRl.stageExecutionId
      || lower(source.outputSnapshot?.remediationSourceAttemptFingerprint) !== lower(latestRl.attemptFingerprint)) {
      throw historyInvalid('existingAttempt')
    }
  }
  const binding = buildBinding(plan)
  const runtimeVersion = toIso(runtime.updatedAt)
  if (!runtimeVersion) throw bindingInvalid('runtimeVersion')
  const bindingFingerprint = hashOutcomeQualityStageValue({
    targetStage: OUTCOME_QUALITY_STAGES.RENDERED_EXPRESSION_RL,
    planFingerprint: plan.planFingerprint,
    sourceStageExecutionId: source.stageExecutionId,
    sourceAttemptFingerprint: source.attemptFingerprint,
    sourceOutputFingerprint: source.outputFingerprint,
    providerContextVersion: review.contextVersion,
    ...(renderAuditProjection ? { renderAuditProjectionVersion: outcomeRlAuditProjectionVersionForSource(source) } : {}),
    ...(renderedSurface ? { renderedSurfaceProjectionVersion: outcomeRlSurfaceProjectionVersionForSource(source) } : {}),
    ...(plainRenderedSurface ? { plainRenderedSurfaceVersion: 'rl-plain-rendered-customer-surface.v1' } : {}),
    ...(renderedOutline ? { renderedOutlineVersion: 'rl-plain-rendered-outline.v1' } : {}),
    ...(approvedMeaningBaseline ? { approvedMeaningBaselineHash: hashOutcomeApprovedMeaningBaseline(approvedMeaningBaseline) } : {}),
    ...(applicabilityReview ? { requirementApplicabilityReview: projectOutcomeRlRequirementApplicabilityReceipt(approvedMeaningBaseline, { version: applicabilityPolicyVersion }) } : {}),
    ...(visibleQuotations ? { visibleQuotationViewVersion: 'rl-visible-quotation-view.v1' } : {}),
    ...(reasoningInvocation ? { reasoningInvocation: { invocationProfile: projectOutcomeRlReasoningInvocationProfile(), invocationProfileHash: hashOutcomeRlReasoningInvocationProfile(projectOutcomeRlReasoningInvocationProfile()) } } : {}),
    ...(rlTransportReview ? { rlTransportReview } : {}),
  })
  const createGrr = deps.createGovernedReasoningExecution || createGovernedReasoningExecution
  const createStage = deps.createOutcomeQualityStageExecution || createOutcomeQualityStageExecution
  const startedAt = new Date().toISOString()
  if (rlTransportReview) {
    const existingReview = await execQuery(models.GovernedReasoningExecution.findOne({
      tenantId: plan.tenantId, customerId: plan.customerId, runtimeInstanceId,
      idempotencyKey: `RENDERED_EXPRESSION_RL:${plan.planId}:v${plan.planVersion}:${bindingFingerprint.slice(0, 24)}`,
    }))
    if (existingReview) throw historyInvalid('transportReviewAlreadySubmitted')
  }
  let grr
  try {
    grr = await createGrr({
      actorUserId,
      auditRequest,
      payload: {
        outputTypeKey: 'RENDERED_EXPRESSION_RL',
        requestedOutputTypeKey: 'rendered-expression-rl',
        requestedStyleKey: review.styleKey,
        executionIntent: `Review the exact ${review.label} rendered expression without changing meaning.`,
        idempotencyKey: `RENDERED_EXPRESSION_RL:${plan.planId}:v${plan.planVersion}:${bindingFingerprint.slice(0, 24)}`,
        workspaceType: 'PLATFORM',
        manifestId: plan.planId,
      },
      deps: {
        executionMode: 'LIVE_TEST',
        providerAdapter: rlTransportReview || selectedReview || NATIVE_EXPRESSION_PROFILE_VERSIONS.includes(source.outputSnapshot?.expressionProfileVersion)
          ? input => providerAdapter({ ...input, readableCandidate: true,
            ...(renderAuditProjection ? { renderAuditProjection: true } : {}),
            ...(renderedSurface ? { renderedSurface: true } : {}),
            ...(plainRenderedSurface ? { plainRenderedSurface: true } : {}),
            ...(renderedOutline ? { renderedOutline: true } : {}),
            ...(applicabilityReview ? { applicabilityReview: true, applicabilityPolicyVersion } : {}),
            ...(visibleQuotations ? { visibleQuotations: true } : {}),
            ...(reasoningInvocation ? { reasoningReview: true, onProviderReceipt: captureRlReasoningResponse } : {}) }) : providerAdapter,
        providerDescriptor,
        providerInput: buildOutcomeRenderedExpressionRlProviderInput(source, { selectedOutputReview: Boolean(selectedReview),
          selectedOutputTypeKey: selectedReview?.selectedOutputContract.outputTypeKey }),
        resolveKnowledgeBinding: async () => buildOutcomeRenderedExpressionRlKnowledgeFacade({ plan, binding, source,
          selectedOutputReview: Boolean(selectedReview) }),
        buildProviderSafeContext: async ({ boundarySelection, ...args }) => buildOutcomeRenderedExpressionRlProviderSafeContext({
          ...args,
          methodDocument: await loadOutcomeMethodDocument({
            role: 'RL', selection: normalizeOutcomeRenderedExpressionRlMethodSelection(binding.pack),
            loadPackContent: deps.loadPackContent || loadOutcomeKnowledgePackVersionContent,
          }),
          knowledgeSelection: boundarySelection,
          sourceStageExecution: source,
          evidenceToMeaning: plan.payload.evidenceToMeaning ? readRuntimeEvidenceToMeaningProviderProjection(plan) : null,
          targetStageKey: OUTCOME_QUALITY_STAGES.RENDERED_EXPRESSION_RL,
          renderAuditProjection,
          renderedSurface,
          renderedOutline,
          applicabilityReview,
          applicabilityPolicyVersion,
          visibleQuotations,
          reasoningReview: reasoningInvocation,
          ...(approvedMeaningBaseline ? { approvedMeaningBaseline } : {}),
          ...selectedReview,
          ...(review.commercial ? { outputContractDocuments: await loadCommercialReviewDocuments({
            contract: source.outputSnapshot.outputContract,
            loadPackContent: deps.loadPackContent || loadOutcomeKnowledgePackVersionContent,
          }) } : {}),
        }),
        assertProviderSafeContext: assertOutcomeRenderedExpressionRlProviderSafeContext,
        providerContextContractVersion: review.contextVersion,
        providerContextBindingFingerprint: bindingFingerprint,
      },
      runtimeInstanceId,
      scopes,
    })
  } catch (providerError) {
    const reason = providerError?.details?.reason
    if (providerError?.code !== 'OUTCOME_RENDERED_EXPRESSION_RL_PROVIDER_FAILED' || !PROVIDER_REASONS.has(reason)) throw providerError
    const failure = await persistOutcomeRenderedExpressionRlFailure({
      actorUserId, createStage, expectedPlanFingerprint, failureCode: reason, plan,
      latestRl, providerDescriptor, retryable: RETRYABLE_PROVIDER_REASONS.has(reason), runtimeInstanceId,
      runtimeVersion, source, stageDeps: deps.stageDeps || {}, startedAt,
      requestBinding, scopes,
      rlTransportReview,
    })
    return { idempotent: failure.idempotent, grr: null, stage: failure.execution }
  }
  const grrExecutionId = text(grr?.executionId)
  const grrRuntimeArtifactId = text(grr?.artifact?.runtimeArtifactId)
  const generatedOutput = grr?.artifact?.generatedOutput
  if (!grrExecutionId
    || !grrRuntimeArtifactId
    || !generatedOutput
    || lower(grr?.provider?.providerKey) !== lower(providerDescriptor.providerKey)
    || text(grr?.provider?.model) !== text(providerDescriptor.model)
    || grr?.provider?.providerMode !== 'LIVE_TEST'
    || grr?.provider?.liveProvider !== true) throw lineageInvalid('grrResult')
  if (upper(generatedOutput.overallStatus) !== 'PASS') {
    const failure = await persistOutcomeRenderedExpressionRlFailure({
      actorUserId, createStage, expectedPlanFingerprint,
      failureCode: 'RENDERED_EXPRESSION_RL_REQUIRED_CHANGE', grrExecutionId, grrRuntimeArtifactId,
      latestRl, plan, providerDescriptor, retryable: false, runtimeInstanceId, runtimeVersion, source,
      stageDeps: deps.stageDeps || {}, startedAt,
      requestBinding, scopes,
      rlTransportReview,
    })
    return { idempotent: failure.idempotent, grr: { executionId: grrExecutionId, runtimeArtifactId: grrRuntimeArtifactId }, stage: failure.execution }
  }
  const output = buildStageOutput({ generatedOutput, plan, source })
  const result = await (deps.persistOutcomeRenderedExpressionRl || persistOutcomeRenderedExpressionRl)({
    actorUserId,
    expectedPlanFingerprint,
    executionIdentity: {
      ...(rlTransportReview ? { rlTransportReview } : {}),
      executionMode: 'LIVE_TEST',
      providerKey: 'openai',
      providerConfigurationVersion: OUTCOME_RENDERED_EXPRESSION_RL_PROVIDER_CONFIG_VERSION,
      model: text(providerDescriptor.model),
      grrExecutionId,
      grrRuntimeArtifactId,
      runtimeVersion,
    },
    output,
    planRecordId,
    runtimeInstanceId,
    scopes,
    startedAt: toIso(grr.requestedAt),
    completedAt: toIso(grr.completedAt),
    deps: deps.postArlDeps || {},
    requestBinding,
  })
  return { idempotent: result.idempotent, grr: { executionId: grrExecutionId, runtimeArtifactId: grrRuntimeArtifactId }, stage: result.stage }
}

export default { executeOutcomeRenderedExpressionRl }
