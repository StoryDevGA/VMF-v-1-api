import { attachSs040PlanFixtureContract, readSs040PlanFixtureSnapshot, ss040TargetHashFor, makeSs040Fixture } from './fixtures/ss040EvidenceToMeaningFixtures.js'
import mongoose from 'mongoose'
import { describe, expect, jest, test } from '@jest/globals'

import {
  OUTCOME_FRAMEWORK_GUIDANCE_PROVIDER_CONFIG_VERSION,
  OUTCOME_FRAMEWORK_GUIDANCE_SCHEMA_VERSION,
  OUTCOME_QUALITY_STAGE_OUTPUT_TYPES,
  OUTCOME_QUALITY_STAGE_PROVIDER_SAFE_CONTEXT_VERSION,
  OUTCOME_QUALITY_STAGE_STATUSES,
  OUTCOME_QUALITY_STAGES,
  OUTCOME_WORKING_DRAFT_PROVIDER_CONFIG_VERSION,
  OUTCOME_WORKING_DRAFT_PROVIDER_CONFIG_VERSIONS,
  OUTCOME_WORKING_DRAFT_SCHEMA_VERSION,
  OUTCOME_ARL_MEANING_REVIEW_SCHEMA_VERSION,
  OUTCOME_ARL_MEANING_REVIEW_PROVIDER_CONFIG_VERSIONS,
} from '../constants/outcomeGovernedQuality.js'
import {
  buildOutcomeKnowledgeCompositionPlanCandidate,
  hashOutcomeKnowledgeCompositionSemanticValue,
} from '../services/outcomeKnowledgeCompositionPlanService.js'
import {
  buildOutcomeQualityVisibleGaps,
  buildOutcomeQualityStageExecutionCandidate,
  hashOutcomeQualityStageValue,
  assertOutcomeQualityStageRetryLineage,
} from '../services/outcomeQualityStageExecutionService.js'
import {
  buildWorkingDraftStageOutputFromProviderOutput,
  executeOutcomeWorkingDraft,
} from '../services/outcomeWorkingDraftExecutionService.js'
import { buildOutcomeStudioProviderSafeRequest } from '../services/outcomeStudioProviderSafeContextService.js'
import { OUTCOME_STUDIO_PROVIDER_SAFEGUARDS } from '../services/outcomeStudioProviderSafeContextService.js'
import OutcomeQualityStageExecution from '../models/OutcomeQualityStageExecution.js'
import { makeNativeSourceAssertionFixture } from './fixtures/outcomeNativeSourceAssertionFixtures.js'
import { buildSourceAssertionProposalContext, NATIVE_SOURCE_AUTHORING_VERSION,
  NATIVE_SOURCE_AUTHORED_COMPOSITION_VERSION } from '../services/outcomeNativeSourceAssertionContract.js'
import { compileEvidenceToMeaningContract } from '../services/outcomeEvidenceToMeaningContractService.js'
import { readRuntimeEvidenceToMeaningProviderProjection, projectRuntimeEvidenceOutputPlanBinding } from '../services/outcomeRuntimeEvidenceToMeaningService.js'
import { createOpenAiOutcomeWorkingDraftProviderAdapter } from '../services/openAiOutcomeWorkingDraftProviderAdapter.js'
import { hashOutcomeShapingValue } from '../utils/outcomeSelectedTargetIdentity.js'
import { buildOutcomeArlMeaningReviewProviderSafeContext, assertOutcomeArlMeaningReviewProviderSafeContext, projectArlTruthSummaries } from '../services/outcomeArlMeaningReviewProviderSafeContextService.js'
import { buildOutcomeArlSerializedRequest, createOpenAiOutcomeArlMeaningReviewProviderAdapter,
  OUTCOME_ARL_RELATIONSHIP_PRESENTATION_FINGERPRINT } from '../services/openAiOutcomeArlMeaningReviewProviderAdapter.js'
import { assertOutcomeArlTransportReceipt } from '../services/outcomeArlTransportRecoveryService.js'
import { buildOutcomeArlMeaningReviewOutput } from '../services/outcomeArlMeaningReviewService.js'
import { buildOutcomeNarrativePlanOutput, buildOutcomeShapedCandidateOutput } from '../services/outcomePostArlQualityChainService.js'
import { buildOutcomeRenderedExpressionRlProviderSafeContext, assertOutcomeRenderedExpressionRlProviderSafeContext } from '../services/outcomeRenderedExpressionRlProviderSafeContextService.js'
import { buildOutcomeRenderedExpressionRlProviderInput } from '../services/outcomeRenderedExpressionRlExecutionService.js'
import { buildOutcomeMethodDocument } from '../services/outcomeMethodDocumentService.js'
import { createHash } from 'node:crypto'
import env from '../config/env.js'
import { runOutcomeDevelopmentTrace, readOutcomeDevelopmentTrace } from '../services/outcomeDevelopmentTraceService.js'
import { approveOutcomeWorkingDraftMeaning, prepareDevelopmentParagraphComparison,
  readDevelopmentParagraphComparison } from '../services/outcomeArlMeaningReviewService.js'
import { OUTCOME_ARL_MEANING_REVIEW_PROVIDER_CONFIG_VERSION } from '../constants/outcomeGovernedQuality.js'

const ids = {
  runtime: new mongoose.Types.ObjectId('6a6c8115bb9cebc18a1eca9c'),
  tenant: new mongoose.Types.ObjectId('6a6b14eca737c717e99b8069'),
  customer: new mongoose.Types.ObjectId('6a6b12fea737c717e99b7f6b'),
  actor: new mongoose.Types.ObjectId('6a6b135ba737c717e99b7f8a'),
  plan: new mongoose.Types.ObjectId('6a705569a7b760264f6a501f'),
  frameworkStage: new mongoose.Types.ObjectId('6a7100000000000000000001'),
  workingDraftStage: new mongoose.Types.ObjectId('6a7100000000000000000002'),
}
const runtimeUpdatedAt = '2026-08-02T18:59:29.591Z'
const descriptor = {
  providerKey: 'openai',
  model: 'approved-working-draft-test-model',
  providerMode: 'LIVE_TEST',
  environment: 'TEST',
  safeContextPolicyKey: 'OUTCOME_STUDIO_PROVIDER_SAFE_CONTEXT_V1',
  failurePosture: 'FAIL_CLOSED',
}
const emptyRelationshipHash = '4f53cda18c2baa0c0354bb5f9a3ecbe5ed12ab4d8e11ba873c2f11161202b945'

const makeSection = (key, suffix, content) => ({
  state: { status: 'ACCEPTED' },
  accepted: {
    sectionKey: key,
    runtimePath: `framework_state.sections.${key}`,
    content,
    truthHash: `sha256:${suffix.repeat(64).slice(0, 64)}`,
    acceptedAt: '2026-08-01T20:00:00.000Z',
    acceptedBy: ids.actor,
    sourceActionKey: 'GENERATE_SECTION',
    sourceGeneratedAt: '2026-08-01T19:59:00.000Z',
  },
})

const makeRuntime = () => ({
  _id: ids.runtime,
  tenantId: ids.tenant,
  customerId: ids.customer,
  runtimeInstanceKey: 'value-narrative-ebc18a1eca9c',
  runtimeType: 'VALUE_NARRATIVE',
  frameworkKey: 'VMF',
  packageKey: 'standard-package-vmf-3-1-3-rkm',
  packageVersion: '3.1.3',
  status: 'LOCKED',
  updatedAt: new Date(runtimeUpdatedAt),
  framework_state: {
    sections: {
      customer_context: makeSection('customer_context', 'a', 'Parlon serves regulated teams with evidence-sensitive decisions.'),
      strategic_objectives: makeSection('strategic_objectives', 'b', 'Parlon needs faster executive decisions without losing traceability.'),
    },
    publish: { snapshot: { snapshotId: 'publish-qa', snapshotHash: 'c'.repeat(64) } },
    lock: {
      state: 'LOCKED',
      locked: true,
      lockedAt: '2026-08-02T18:59:29.533Z',
      lockedBy: ids.actor,
      publish: { snapshotId: 'publish-qa', snapshotHash: 'c'.repeat(64) },
      snapshot: { snapshotId: 'lock-qa', snapshotHash: 'd'.repeat(64) },
      anchor: { replayAnchorId: 'replay-qa', replayAnchorHash: 'e'.repeat(64) },
      evidence: { dependencySnapshotId: 'dependency-qa', dependencySnapshotHash: 'f'.repeat(64) },
      outputEligibility: { canonicalOutputEligible: true },
    },
  },
})

const makePack = ({ packType, packKey, knowledgeLayer, capabilityKey = '', suffix }) => ({
  activationId: `activation-${packKey}`,
  packId: `pack-${packKey}`,
  versionId: `version-${packKey}`,
  knowledgeAssetId: `QA-${packKey.toUpperCase()}`,
  packCategory: packType === 'TRUTH_CERTIFICATION' ? 'PLATFORM' : 'OUTCOME',
  purposeCategory: packType === 'TRUTH_CERTIFICATION' ? 'VALIDATION' : 'SYSTEM',
  knowledgeLayer,
  capabilityKey,
  packType,
  packKey,
  label: packKey,
  semanticVersion: '1.0.0',
  schemaVersion: '1.0.0',
  status: 'ACTIVE',
  scopeType: 'GLOBAL',
  scopeKey: 'GLOBAL',
  executionMode: packType === 'TRUTH_CERTIFICATION' ? 'POST_VALIDATION' : 'PROVIDER_CONTEXT',
  visibility: 'PLATFORM',
  workspaceCompatibility: ['OUTCOME'],
  contentHash: ss040TargetHashFor(capabilityKey) || `sha256:${suffix.repeat(64).slice(0, 64)}`,
  relationshipContractVersion: 'SS002_RELATIONSHIP_V1',
  relationshipChecksum: emptyRelationshipHash,
  relationshipGovernanceError: '',
  dependencyReferences: [],
})

const makeBinding = () => {
  const mandatory = [
    makePack({ packType: 'ARL', packKey: 'adaptive-reasoning-layer', knowledgeLayer: 'REASONING', suffix: '1' }),
    makePack({ packType: 'TRUTH_CERTIFICATION', packKey: 'truth-certification-pack', knowledgeLayer: 'VALIDATION', suffix: '4' }),
  ]
  const selected = [
    ...mandatory,
    makePack({ packType: 'RL', packKey: 'expression-review', knowledgeLayer: 'COMMUNICATION_PATTERN', suffix: '2' }),
    makePack({ packType: 'TRUTH_CERTIFICATION', packKey: 'blocking-rules', knowledgeLayer: 'VALIDATION', suffix: '6' }),
    makePack({ packType: 'OUTPUT_TYPE_DEFINITION', packKey: 'executive-brief', knowledgeLayer: 'OUTPUT_TYPE', capabilityKey: 'executive-brief', suffix: '7' }),
    makePack({ packType: 'OUTPUT_SCHEMA', packKey: 'executive-brief-schema', knowledgeLayer: 'OUTPUT_SCHEMA', capabilityKey: 'executive-brief-schema', suffix: '8' }),
    makePack({ packType: 'STYLE', packKey: 'executive-briefing-style', knowledgeLayer: 'STYLE', capabilityKey: 'executive-brief-style', suffix: '9' }),
  ]
  return {
    status: 'READY',
    mode: 'REQUEST_SPECIFIC',
    policyKey: 'outcome-studio-v1-required-packs',
    policyVersion: '2.0.0',
    mandatorySafeguards: mandatory,
    selectedByLayer: {
      COMMUNICATION_PATTERN: [selected[2]],
      VALIDATION: [selected[3]],
      OUTPUT_TYPE: [selected[4]],
      OUTPUT_SCHEMA: [selected[5]],
      STYLE: [selected[6]],
    },
    excludedCandidates: [],
    blockedPacks: [],
    missingDependencies: [],
    relationshipFailures: [],
    ambiguousCandidates: [],
    incompatibleCandidates: [],
    warnings: [],
    dependencyGraph: { nodes: [], edges: [], cycles: [], depthOverflows: [] },
    lineage: {
      activationIds: selected.map((pack) => pack.activationId),
      versionIds: selected.map((pack) => pack.versionId),
      contentHashes: selected.map((pack) => pack.contentHash),
    },
    resolution: {
      request: { workspaceType: 'OUTCOME', requestedOutputTypeKey: 'executive-brief' },
      scopeCandidates: [{ scopeKey: 'GLOBAL' }],
    },
  }
}

const makeContext = () => ({
  contractVersion: 'outcome-studio-knowledge-context.v1',
  contextId: 'context-qa',
  status: 'READY',
  available: true,
  blockerReason: '',
  requestedOutputTypeKey: 'executive-brief',
  outputType: { key: 'executive-brief', label: 'Executive Brief', version: '1.0.0' },
  outputSchema: { key: 'executive-brief-schema', label: 'Executive Brief Schema', version: '1.0.0' },
  style: { key: 'executive-brief-style', label: 'Executive Briefing Style', version: '1.0.0' },
  renderer: { rendererKey: 'current-document' },
  warnings: [],
  lineage: { activationIds: ['activation-executive-brief'] },
})

const makePlan = (runtime = makeRuntime(), traceOptions = {}) => {
  const binding = makeBinding()
  if (traceOptions.methodContent) {
    const arl = binding.mandatorySafeguards.find(pack => pack.packType === 'ARL')
    const oldHash = arl.contentHash
    arl.contentHash = `sha256:${createHash('sha256').update(traceOptions.methodContent).digest('hex')}`
    arl.contentFormat = 'MARKDOWN'
    arl.capabilityKey = 'unit-arl-review'
    binding.lineage.contentHashes = binding.lineage.contentHashes.map(hash => hash === oldHash ? arl.contentHash : hash)
  }
  const candidate = buildOutcomeKnowledgeCompositionPlanCandidate({
    runtime,
    binding,
    context: makeContext(),
    consumerIntent: {
      outcome: 'One Parlon Executive Brief',
      decisionPurpose: 'Support the executive sponsor decision with governed meaning.',
      consumer: 'Quinn Fixture QA',
      audience: ['Quinn Fixture QA', 'Riley Fixture QA'],
      requestedOutputTypeKey: 'executive-brief',
      format: 'Executive Brief with searchable and accessible text',
      channel: '',
      requirements: ['Editable structure where supported', 'Element-level lineage'],
      unresolvedGaps: ['Exact delivery file type is not specified', 'Exact delivery channel is not specified'],
    },
  })
  if (traceOptions.requestId) candidate.payload.requestId = traceOptions.requestId
  attachSs040PlanFixtureContract(candidate.payload)
  candidate.planFingerprint = hashOutcomeKnowledgeCompositionSemanticValue(candidate.payload)
  return {
    _id: ids.plan,
    ...(traceOptions.requestId ? { requestId: traceOptions.requestId } : {}),
    planId: 'outcome_kcp_qa',
    planVersion: 1,
    contractVersion: candidate.payload.contractVersion,
    operation: 'INITIAL',
    status: candidate.status,
    tenantId: ids.tenant,
    customerId: ids.customer,
    runtimeInstanceId: ids.runtime,
    runtimeInstanceKey: 'value-narrative-ebc18a1eca9c',
    runtimeType: 'VALUE_NARRATIVE',
    frameworkKey: 'VMF',
    packageKey: 'standard-package-vmf-3-1-3-rkm',
    packageVersion: '3.1.3',
    requestedOutputTypeKey: 'executive-brief',
    publishSnapshotId: candidate.payload.lockedTruth.publishSnapshotId,
    lockSnapshotId: candidate.payload.lockedTruth.lockSnapshotId,
    replayAnchorId: candidate.payload.lockedTruth.replayAnchorId,
    dependencySnapshotId: candidate.payload.lockedTruth.dependencySnapshotId,
    planFingerprint: candidate.planFingerprint,
    resolutionFingerprint: candidate.resolutionFingerprint,
    contextFingerprint: candidate.contextFingerprint,
    selectedPackCount: candidate.selectedPackCount,
    consideredPackCount: candidate.consideredPackCount,
    gapCount: candidate.gapCount,
    payload: candidate.payload,
    createdBy: ids.actor,
    createdAt: new Date('2026-08-03T08:46:33.351Z'),
  }
}

const frameworkGuidanceOutput = (plan = makePlan()) => {
  const assigned = plan.payload.stagePlan
    .find((stage) => stage.stageKey === OUTCOME_QUALITY_STAGES.FRAMEWORK_GUIDANCE)
    .assignedActivationIds
  const truth = plan.payload.lockedTruth.acceptedSections.map((section) => section.sectionKey)
  return {
    outputType: OUTCOME_QUALITY_STAGE_OUTPUT_TYPES.FRAMEWORK_GUIDANCE_ANALYSIS,
    schemaVersion: OUTCOME_FRAMEWORK_GUIDANCE_SCHEMA_VERSION,
    title: 'Parlon Executive Brief Framework Analysis QA',
    sections: [{
      order: 1,
      sectionKey: 'governed_position',
      title: 'Governed position',
      analysis: 'The accepted sections establish the bounded context for the executive decision.',
      implications: ['Priorities must remain traceable to accepted truth.'],
      recommendations: ['Use the evidence boundary when ranking the next actions.'],
      qualification: 'No delivery file type or channel is inferred.',
      truthReferences: truth,
      contributingActivationIds: assigned,
      assumptions: [],
      gaps: [...plan.payload.consumerIntent.unresolvedGaps],
    }],
    decisionUsefulness: {
      summary: 'The evidence supports a bounded executive decision discussion.',
      priorities: ['Preserve the accepted evidence boundary.'],
      materialRisks: ['Unspecified delivery details remain visible.'],
      recommendedNextStep: 'Develop a Working Draft from this governed analysis after this stage is accepted.',
    },
    assumptions: [],
    visibleGaps: buildOutcomeQualityVisibleGaps(plan),
  }
}

const frameworkIdentity = () => ({
  executionMode: 'LIVE_TEST',
  providerKey: 'openai',
  providerConfigurationVersion: OUTCOME_FRAMEWORK_GUIDANCE_PROVIDER_CONFIG_VERSION,
  model: 'framework-model',
  grrExecutionId: 'grr_exec_framework_guidance',
  grrRuntimeArtifactId: 'grr_art_framework_guidance',
  runtimeVersion: 'runtime.v1',
})

const workingDraftIdentity = () => ({
  executionMode: 'LIVE_TEST',
  providerKey: 'openai',
  providerConfigurationVersion: OUTCOME_WORKING_DRAFT_PROVIDER_CONFIG_VERSION,
  model: descriptor.model,
  grrExecutionId: 'grr_exec_working_draft',
  grrRuntimeArtifactId: 'grr_art_working_draft',
  runtimeVersion: runtimeUpdatedAt,
})

const makeFrameworkGuidanceStage = (plan = makePlan(), overrides = {}) => {
  const candidate = buildOutcomeQualityStageExecutionCandidate({
    plan,
    requestBinding: plan.requestId ? { requestId: plan.requestId, draftId: 'outcome_draft_trace', draftIterationId: 'outcome_draft_iteration_trace' } : undefined,
    runtimeInstanceId: plan.runtimeInstanceId,
    expectedPlanFingerprint: plan.planFingerprint,
    stageKey: OUTCOME_QUALITY_STAGES.FRAMEWORK_GUIDANCE,
    expectedLatestAttemptNumber: 0,
    status: OUTCOME_QUALITY_STAGE_STATUSES.SUCCEEDED,
    output: frameworkGuidanceOutput(plan),
    executionIdentity: frameworkIdentity(),
    startedAt: '2026-08-03T09:00:00.000Z',
    completedAt: '2026-08-03T09:00:01.000Z',
  })
  return {
    _id: ids.frameworkStage,
    stageExecutionId: 'outcome_quality_stage_framework_source',
    createdBy: ids.actor,
    createdAt: new Date('2026-08-03T09:00:02.000Z'),
    ...candidate,
    ...overrides,
  }
}

const makeNativePlan = async (options = {}) => {
  const plan = makePlan(makeRuntime(), options)
  // This unit inventory contains one accepted source section; do not invent another source membership.
  plan.payload.lockedTruth.acceptedSections = plan.payload.lockedTruth.acceptedSections.filter(row => row.sectionKey === 'customer_context')
  const runtimeOverrides = options.assertionCount === 15 ? {} : {
    _id: String(ids.runtime), id: String(ids.runtime), customerId: String(ids.customer), tenantId: String(ids.tenant),
    runtimeInstanceKey: plan.runtimeInstanceKey,
  }
  const { input, runtime } = await makeNativeSourceAssertionFixture({ exactWhitespace: true, ...options, runtimeOverrides })
  if (options.relationshipPair) {
    const snapshot = input.sourceSnapshot, membership = snapshot.nativeReviewMembership
    const refs = snapshot.evidenceObjects.map(row => row.evidenceObjectId)
    const review = { reviewId: 'unit-pair-review', reviewEpoch: 1, evidencePairHash: `sha256:${'e'.repeat(64)}`,
      disposition: 'NOT_CONTRADICTORY', reviewedBy: ids.actor, reviewedAt: '2026-11-27T10:00:00Z', rationale: 'Unit pair-only relationship assessment.' }
    snapshot.contradictionReviewEpoch = 1
    snapshot.contradictionReviews = [review]
    snapshot.discoveryHealth.contradictionCandidates = [{ contradictionId: 'unit-pair', evidenceObjectIds: [refs[0], refs.at(-1)] }]
    membership.manifest.contradictions = [{ id: 'unit-pair', status: 'NOT_CONTRADICTORY', reviewId: review.reviewId,
      evidencePairHash: review.evidencePairHash, decisionHash: hashOutcomeQualityStageValue(review) }]
    membership.receipt.populationHash = hashOutcomeQualityStageValue(membership.manifest)
  }
  if (options.assertionCount === 15) {
    // Reuse the shared native scale fixture's established identities, not generated replacements.
    Object.assign(plan, { runtimeInstanceId: runtime.id, customerId: runtime.customerId, tenantId: runtime.tenantId,
      runtimeInstanceKey: runtime.runtimeInstanceKey })
    Object.assign(plan.payload.runtime, { runtimeInstanceId: runtime.id, customerId: runtime.customerId,
      tenantId: runtime.tenantId, runtimeInstanceKey: runtime.runtimeInstanceKey })
    const target = makeSs040Fixture({ required: ['Response purpose', 'Direct source answer', 'Source lineage', 'Limitations', 'Recorded request context'] })
    input.selectedTarget = target.selectedTarget
    input.composition.outputBinding = target.composition.outputBinding
  }
  for (const identity of Object.values(input.selectedTarget.receipt.contractIdentity)) {
    const pack = plan.payload.resolution.selectedPacks.find(row => row.capabilityKey === identity.selection.capabilityKey)
    for (const row of [...plan.payload.resolution.selectedPacks, ...plan.payload.resolution.consideredPacks]) {
      if (row.activationId === pack.activationId) row.contentHash = identity.actualContentHash
    }
    identity.selection = { ...identity.selection, ...Object.fromEntries(
      ['packId', 'activationId', 'versionId', 'semanticVersion', 'packKey', 'capabilityKey', 'contentHash'].map(key => [key, pack[key]])) }
  }
  const { resolutionFingerprint: _previous, selectedPacks, consideredPacks, consideredPackCoverage: _coverage, ...resolution } = plan.payload.resolution
  plan.resolutionFingerprint = hashOutcomeKnowledgeCompositionSemanticValue({ resolution, selectedPacks, consideredPacks })
  plan.payload.resolution.resolutionFingerprint = plan.resolutionFingerprint
  input.selectedTarget.receiptFingerprint = hashOutcomeShapingValue(input.selectedTarget.receipt)
  input.composition.runtimeBinding = plan.payload.runtime
  input.composition.truthBinding = { lockedTruth: plan.payload.lockedTruth, frameworkHandoff: null }
  input.composition.requestBinding = { ...plan.payload.consumerIntent, requestId: options.requestId || '' }
  input.composition.outputPlanBinding = projectRuntimeEvidenceOutputPlanBinding(plan.payload)
  input.composition.providerCompatibility = { contractVersion: 'evidence-to-draft-provider.v2', status: 'READY' }
  if (options.authored) input.composition.nativeDraftAuthoring = { contractVersion: NATIVE_SOURCE_AUTHORING_VERSION }
  input.composition.outputBinding.lineage = {
    versionIds: Object.values(input.selectedTarget.receipt.contractIdentity).map(row => row.selection.versionId),
    contentHashes: Object.values(input.selectedTarget.receipt.contractIdentity).map(row => row.actualContentHash),
  }
  const normalized = compileEvidenceToMeaningContract(input).inputs
  const context = buildSourceAssertionProposalContext(normalized, { version: options.proposalVersion })
  normalized.composition.sourceAssertionProposal = { contractVersion: context.contractVersion, contextHash: context.contextHash,
    sourceSnapshotHash: context.sourceSnapshotHash, targetReceiptFingerprint: context.targetReceiptFingerprint, requestHash: context.requestHash,
    assignments: context.sections.map((row, index) => ({ targetSectionKey: row.targetSectionKey,
      representation: (options.assertionCount === 15
        ? ['REQUEST_CONTEXT', 'SOURCE_ASSERTIONS', 'SOURCE_ASSERTIONS', 'RECORDED_LIMITATIONS', 'REQUEST_CONTEXT']
        : ['REQUEST_CONTEXT', 'SOURCE_ASSERTIONS', 'RECORDED_LIMITATIONS'])[index],
      assertionIds: options.assertionCount === 15
        ? (index === 1 ? context.assertions.slice(0, 10) : index === 2 ? context.assertions.slice(10) : []).map(assertion => assertion.evidenceReference)
        : index === 1 ? context.assertions.map(assertion => assertion.evidenceReference) : [] })), omissions: [],
    providerReceipt: { requestedModel: 'gpt-5.2', returnedModel: 'gpt-5.2', responseId: 'resp_unit_native_execution', requestId: null,
      requestHash: 'a'.repeat(64), responseHash: 'b'.repeat(64), requestedAt: '2026-11-27T10:00:00.000Z', receivedAt: '2026-11-27T10:00:01.000Z' } }
  if (options.proposalVersion === 'native-source-assertion-draft-proposal.v2') {
    normalized.composition.sourceAssertionProposal.assignments.forEach((row, index) => {
      row.narrative = row.representation === 'SOURCE_ASSERTIONS'
        ? 'The captured source describes public reference services; this remains an attributed unit interpretation. '.repeat(10).slice(0, 600).trimEnd().padEnd(600, '.') : ''
      row.requestUse = row.representation === 'REQUEST_CONTEXT' ? index === 0 ? 'PURPOSE' : 'FOLLOW_UP' : null
    })
  }
  if (options.relationshipPair) {
    const omitted = context.assertions.at(-1).evidenceReference
    normalized.composition.sourceAssertionProposal.assignments.forEach(row => { row.assertionIds = row.assertionIds.filter(id => id !== omitted) })
    normalized.composition.sourceAssertionProposal.omissions = [{ assertionId: omitted, reason: 'NOT_SELECTED_FOR_REQUEST' }]
  }
  const contract = compileEvidenceToMeaningContract(normalized)
  expect(contract.status).toBe('READY_TO_DRAFT')
  plan.payload.evidenceToMeaning = { contractVersion: contract.contractVersion, contractId: contract.contractId,
    contractHash: contract.contractHash, contractJson: JSON.stringify(contract) }
  plan.planFingerprint = hashOutcomeKnowledgeCompositionSemanticValue(plan.payload)
  return plan
}

const nativeWorkingDraftCandidate = async (options) => {
  const plan = await makeNativePlan(options)
  const savedPlan = JSON.stringify(plan)
  let projection
  try { projection = readRuntimeEvidenceToMeaningProviderProjection(plan) } catch (error) {
    error.message += ` ${JSON.stringify(error.details?.clarification?.missingFields || error.details)}`
    throw error
  }
  const source = makeFrameworkGuidanceStage(plan)
  const wire = { transportVersion: options?.authored ? 'working-draft-native-authoring.v1' : 'working-draft-claim-references.v10', projectionHash: projection.projectionHash,
    sections: projection.sectionLedger.map((row, index) => ({ sectionKey: row.targetSectionKey, claimKeys: row.claimKeys,
      ...(options?.authored ? { content: row.status === 'REQUEST_CONTEXT' ? '' : (row.status === 'SOURCE_ASSERTION_CONTEXT'
        ? `From the unit source: “${projection.claimProjections.find(claim => claim.claimKey === row.claimKeys[0]).statement}”\n\n` : '') + (index === 1
        ? 'The captured passages present public reference services, not independently verified operating results. Buying roles, budgets and measured outcomes are not established; further evidence would be needed before a commercial decision.' + (options.additionalAuthoredParagraph ? `\n\n${options.additionalAuthoredParagraph}` : '')
        : index === 2 ? 'The source descriptions may be used as attributed wording for this internal brief. Their scope and effective time remain unestablished, and repeating a source does not independently corroborate it.'
          : 'This section addresses the confirmed request and recorded evidence limitations without establishing new business facts or authorising action.') } : {}) })),
    decisionKeys: projection.decisionProjections.map(row => row.decisionKey) }
  const fetchImpl = jest.fn(async () => ({ ok: true, status: 200, headers: { get: () => 'req_unit_native' },
    json: async () => ({ id: 'resp_unit_native', model: 'gpt-5.2', status: 'completed',
      output: [{ type: 'message', content: [{ type: 'output_text', text: JSON.stringify(wire) }] }] }) }))
  const adapter = createOpenAiOutcomeWorkingDraftProviderAdapter({ apiKey: 'unit-only', providerKey: 'openai', model: 'gpt-5.2',
    maxRetries: 0, timeoutMs: 60000, completionTimeoutMs: 300000, maxOutputTokens: 8000, pollIntervalMs: 1000, fetchImpl })
  const providerContext = { contractVersion: OUTCOME_QUALITY_STAGE_PROVIDER_SAFE_CONTEXT_VERSION,
    businessRequest: { outputTypeKey: 'WORKING_DRAFT', requestedOutputTypeKey: 'working-draft', requestedStyleKey: 'governed-working-draft', workspaceType: 'PLATFORM',
      instruction: 'Create the unapproved Working Draft.' },
    draftContext: { content: '' },
    truthSummaries: [{ label: 'customer_context', summary: 'Unit accepted source context.' }],
    guidance: { businessInstructions: ['Draft exact quotations.'], reasoningGuidance: ['Preserve source attribution.'],
      outputSchema: ['Use the supplied section structure.'], styleGuidance: ['Keep qualifications visible.'],
      validationCriteria: ['Preserve exact source assertions.'], prohibitedOutputBoundaries: ['No independent verification.'] },
    safeguards: [...OUTCOME_STUDIO_PROVIDER_SAFEGUARDS],
    targetStage: 'WORKING_DRAFT', sourceCandidate: { ...source.outputSnapshot, stageKey: 'FRAMEWORK_GUIDANCE',
      sections: source.outputSnapshot.sections.map(({ contributingActivationIds: _activations, ...section }) => section) } }
  const result = await adapter({ providerContext, evidenceToMeaning: projection })
  expect(fetchImpl).toHaveBeenCalledTimes(1)
  const output = buildWorkingDraftStageOutputFromProviderOutput({ providerOutput: result.output, plan, sourceStage: source })
  const candidate = buildOutcomeQualityStageExecutionCandidate({ plan, runtimeInstanceId: plan.runtimeInstanceId,
    requestBinding: plan.requestId ? { requestId: plan.requestId, draftId: 'outcome_draft_trace', draftIterationId: 'outcome_draft_iteration_trace' } : undefined,
    expectedPlanFingerprint: plan.planFingerprint, stageKey: 'WORKING_DRAFT', expectedLatestAttemptNumber: 0,
    predecessorStageExecutionId: source.stageExecutionId, predecessorAttemptFingerprint: source.attemptFingerprint,
    sourceStageExecution: source, status: 'SUCCEEDED', output, executionIdentity: { ...workingDraftIdentity(),
      ...(options?.authored ? { providerConfigurationVersion: OUTCOME_WORKING_DRAFT_PROVIDER_CONFIG_VERSIONS.OPENAI_RESPONSES_V52_NATIVE_SOURCE_AUTHORING } : {}) },
    startedAt: '2026-08-03T09:01:00.000Z', completedAt: '2026-08-03T09:01:01.000Z' })
  expect(JSON.stringify(plan)).toBe(savedPlan)
  return { candidate, output, result, plan, sentRequest: JSON.parse(fetchImpl.mock.calls[0][1].body) }
}

test('native exact output survives the real adapter, execution builder, stage candidate and actual persisted model validator', async () => {
  const { candidate, output, result } = await nativeWorkingDraftCandidate()
  expect(result.output.sections.map(row => row.claims.length)).toEqual([0, 2, 0])
  expect(output.sections[1].claims[0].statement).toMatch(/^ {2}.*\n.* {2}$/)
  await expect(new OutcomeQualityStageExecution({ ...candidate, stageExecutionId: 'unit_native_working_draft', createdBy: ids.actor }).validate()).resolves.toBeUndefined()
  expect(candidate.inputSnapshot.evidenceToMeaning.nativeSourceOutput).toBeDefined()
})

const nativeRetryPair = async (authored = true) => {
  const { candidate: first, plan } = await nativeWorkingDraftCandidate({ authored })
  const source = makeFrameworkGuidanceStage(plan)
  const common = { plan, runtimeInstanceId: plan.runtimeInstanceId, expectedPlanFingerprint: plan.planFingerprint,
    stageKey: 'WORKING_DRAFT', sourceStageExecution: source, executionIdentity: first.executionIdentity,
    startedAt: first.startedAt, completedAt: first.completedAt }
  const latest = { ...buildOutcomeQualityStageExecutionCandidate({ ...common, expectedLatestAttemptNumber: 0,
    predecessorStageExecutionId: source.stageExecutionId, predecessorAttemptFingerprint: source.attemptFingerprint,
    status: 'FAILED', failure: { failureCode: 'WORKING_DRAFT_PROVIDER_TIMEOUT', safeReason: 'Unit timeout.', retryable: true } }),
  stageExecutionId: 'unit-native-retry-failed', createdBy: ids.actor }
  const candidate = buildOutcomeQualityStageExecutionCandidate({ ...common, expectedLatestAttemptNumber: 1,
    predecessorStageExecutionId: latest.stageExecutionId, predecessorAttemptFingerprint: latest.attemptFingerprint,
    status: 'SUCCEEDED', output: first.outputSnapshot })
  return { latest, candidate, source }
}

test('native authored retry compares unchanged basis while retaining both full hashes and the verified output witness', async () => {
  const { latest, candidate, source } = await nativeRetryPair()
  const before = JSON.stringify({ latest, candidate })
  expect(candidate.inputFingerprint).not.toBe(latest.inputFingerprint)
  expect(hashOutcomeQualityStageValue(latest.inputSnapshot)).toBe(latest.inputFingerprint)
  expect(hashOutcomeQualityStageValue(candidate.inputSnapshot)).toBe(candidate.inputFingerprint)
  expect(candidate.inputSnapshot.evidenceToMeaning.nativeSourceOutput.contractVersion).toBe('native-working-draft-output.v2')
  expect(() => assertOutcomeQualityStageRetryLineage({ candidate, latest, source })).not.toThrow()
  await expect(new OutcomeQualityStageExecution(latest).validate()).resolves.toBeUndefined()
  await expect(new OutcomeQualityStageExecution({ ...candidate, stageExecutionId: 'unit-native-retry-success', createdBy: ids.actor }).validate()).resolves.toBeUndefined()
  expect(JSON.stringify({ latest, candidate })).toBe(before)
})

test.each(['candidate input hash', 'predecessor input hash', 'output hash', 'witness hash', 'content hash', 'missing stamp',
  'null stamp', 'V1 stamp', 'policy', 'request', 'source', 'plan', 'run', 'predecessor', 'not retryable', 'successful predecessor'])('native authored retry rejects changed %s without weakening other lineage guards', async kind => {
  const { latest, candidate, source } = await nativeRetryPair()
  const receipt = candidate.inputSnapshot.evidenceToMeaning
  if (kind === 'candidate input hash') candidate.inputFingerprint = latest.inputFingerprint
  if (kind === 'predecessor input hash') latest.inputFingerprint = 'f'.repeat(64)
  if (kind === 'output hash') candidate.outputFingerprint = 'f'.repeat(64)
  if (kind === 'witness hash') receipt.nativeSourceOutput.outputHash = 'f'.repeat(64)
  if (kind === 'content hash') receipt.nativeSourceOutput.sections[1].contentHash = 'f'.repeat(64)
  if (kind === 'missing stamp') delete receipt.nativeSourceOutput
  if (kind === 'null stamp') receipt.nativeSourceOutput = null
  if (kind === 'V1 stamp') receipt.nativeSourceOutput.contractVersion = 'native-working-draft-output.v1'
  if (kind === 'policy') receipt.nativeDraftAuthoring = { contractVersion: 'native-source-authoring.v9' }
  if (kind === 'request') candidate.inputSnapshot.consumerIntent.outcome = 'Changed unit request'
  if (kind === 'source') candidate.inputSnapshot.sourceStage.outputFingerprint = 'f'.repeat(64)
  if (kind === 'plan') candidate.planFingerprint = 'f'.repeat(64)
  if (kind === 'run') candidate.qualityRunId = 'another-unit-run'
  if (kind === 'predecessor') candidate.predecessorAttemptFingerprint = 'f'.repeat(64)
  if (kind === 'not retryable') latest.failure.retryable = false
  if (kind === 'successful predecessor') latest.status = 'SUCCEEDED'
  if (!['candidate input hash', 'predecessor input hash'].includes(kind)) candidate.inputFingerprint = hashOutcomeQualityStageValue(candidate.inputSnapshot)
  expect(() => assertOutcomeQualityStageRetryLineage({ candidate, latest, source })).toThrow(expect.objectContaining({
    code: kind === 'successful predecessor' ? 'OUTCOME_QUALITY_STAGE_RETRY_NOT_ALLOWED' : 'OUTCOME_QUALITY_STAGE_PREDECESSOR_INVALID' }))
})

test('the authored retry exception does not change historical native V1 witness equality', async () => {
  const { latest, candidate, source } = await nativeRetryPair(false)
  expect(candidate.inputSnapshot.evidenceToMeaning.nativeSourceOutput.contractVersion).toBe('native-working-draft-output.v1')
  expect(() => assertOutcomeQualityStageRetryLineage({ candidate, latest, source })).toThrow(expect.objectContaining({
    code: 'OUTCOME_QUALITY_STAGE_PREDECESSOR_INVALID' }))
})

test.each(['missing witness', 'null witness', 'changed quote', 'changed role', 'changed projection'])('native model rejects %s even with refreshed outer fingerprints', async kind => {
  const { candidate } = await nativeWorkingDraftCandidate()
  const receipt = candidate.inputSnapshot.evidenceToMeaning
  if (kind === 'missing witness') delete receipt.nativeSourceOutput
  if (kind === 'null witness') receipt.nativeSourceOutput = null
  if (kind === 'changed quote') candidate.outputSnapshot.sections[1].claims[0].statement += ' Unsupported addition.'
  if (kind === 'changed role') receipt.nativeSourceOutput.sections[0].role = 'SOURCE_ASSERTION_CONTEXT'
  if (kind === 'changed projection') receipt.nativeSourceOutput.projectionHash = 'f'.repeat(64)
  candidate.inputFingerprint = hashOutcomeQualityStageValue(candidate.inputSnapshot)
  candidate.outputFingerprint = hashOutcomeQualityStageValue(candidate.outputSnapshot)
  await expect(new OutcomeQualityStageExecution({ ...candidate, stageExecutionId: 'unit_native_invalid', createdBy: ids.actor }).validate()).rejects.toThrow()
})

test('execution builder rejects native source tampering before emitting a stage output', async () => {
  const { plan, result } = await nativeWorkingDraftCandidate()
  result.output.sections[1].claims[0].statement += ' Unsupported addition.'
  expect(() => buildWorkingDraftStageOutputFromProviderOutput({ providerOutput: result.output, plan,
    sourceStage: makeFrameworkGuidanceStage(plan) })).toThrow()
})

test('the model rejects a native output witness attached to another governed stage', async () => {
  const { candidate, plan } = await nativeWorkingDraftCandidate()
  const guidance = makeFrameworkGuidanceStage(plan)
  guidance.inputSnapshot.evidenceToMeaning.nativeSourceOutput = candidate.inputSnapshot.evidenceToMeaning.nativeSourceOutput
  guidance.inputFingerprint = hashOutcomeQualityStageValue(guidance.inputSnapshot)
  await expect(new OutcomeQualityStageExecution(guidance).validate()).rejects.toThrow('Native output witness requires a successful Working Draft.')
})

const nativeMethodDocument = role => {
  const content = `# ${role}\nPreserve quoted source assertions, unknowns and recorded limitations.`
  const selection = { packId: `unit-${role}`, packKey: `unit-${role.toLowerCase()}`, versionId: `unit-${role}-version`,
    semanticVersion: '1.0.0', contentHash: `sha256:${createHash('sha256').update(content).digest('hex')}`,
    contentFormat: 'MARKDOWN', status: 'ACTIVE', packType: role, activationId: `unit-${role}-activation`,
    capabilityKey: 'unit-review', executionMode: 'PROVIDER_CONTEXT',
    boundary: role === 'ARL' ? 'GENERATION_CONTEXT' : 'POST_GENERATION_VALIDATION' }
  return buildOutcomeMethodDocument({ role, selection, loaded: { ...selection, available: true, content } })
}

test.each(['v1', 'v2', 'authored'])('native %s fifteen-assertion draft continues through exact ARL serialization, review model, Narrative, Shaping and RL context', async version => {
  const authored = version === 'authored'
  const { candidate, plan, sentRequest, result } = await nativeWorkingDraftCandidate({ assertionCount: 15, quotePadding: 250, reviewPadding: 500,
    authored, proposalVersion: `native-source-assertion-draft-proposal.${authored ? 'v2' : version}` })
  const projection = readRuntimeEvidenceToMeaningProviderProjection(plan)
  const draft = { ...candidate, _id: ids.workingDraftStage, stageExecutionId: 'unit-native-draft', createdBy: ids.actor }
  await expect(new OutcomeQualityStageExecution(draft).validate()).resolves.toBeUndefined()
  const doc = nativeMethodDocument('ARL'), nativeDescriptor = { ...descriptor, model: 'gpt-5.2' }
  // Invented text with the five actual observed byte lengths reproduces the generic12000-byte boundary.
  const duplicateVmfSummaries = { acceptedTruth: [1014, 8001, 5057, 1566, 2370]
    .map((size, index) => ({ label: `unit_section_${index}`, content: 'x'.repeat(size) })) }
  expect(() => projectArlTruthSummaries(duplicateVmfSummaries)).toThrow()
  const safeRequest = buildOutcomeStudioProviderSafeRequest({ providerDescriptor: nativeDescriptor, providerInput: {
    customerPrompt: 'Review the exact source assertions.', currentDraftMarkdown: '', request: {
      intentType: 'ARL_MEANING_REVIEW', refinement: false, outputTypeKey: 'ARL_MEANING_REVIEW',
      outputTypeLabel: 'ARL Meaning Review', outputSchemaKey: 'fs-003-arl-meaning-review-v0-2', requiredSections: ['findings'],
      styleKey: 'meaning-review', styleLabel: 'Meaning review', requestedOutputTypeKey: 'executive-brief',
      requestedStyleKey: 'executive-briefing-style', workspaceType: 'PLATFORM' } } })
  const arlContext = buildOutcomeArlMeaningReviewProviderSafeContext({ methodDocument: doc,
    methodSelection: { ...doc.source, packType: 'ARL', knowledgeLayer: 'INTERPRETATION', executionMode: 'PROVIDER_CONTEXT', boundary: 'GENERATION_CONTEXT' },
    knowledgeSelection: [{ versionId: doc.source.versionId, packType: 'ARL', knowledgeLayer: 'INTERPRETATION', executionMode: 'PROVIDER_CONTEXT' }],
    providerDescriptor: nativeDescriptor, safeRequest, sourceStageExecution: draft,
    truthSource: duplicateVmfSummaries,
    targetStageKey: 'ARL_MEANING_REVIEW', evidenceToMeaning: projection })
  expect(assertOutcomeArlMeaningReviewProviderSafeContext(arlContext)).toBe(arlContext)
  expect(arlContext.truthSummaries).toEqual([])
  expect(arlContext.guidance.businessInstructions.join(' ')).toContain('source-only')
  expect(arlContext.evidenceToMeaning.nativeSourceProposal.assertions).toHaveLength(15)
  expect(arlContext.candidate.sections[1].content).toContain('https://example.org/unit')
  const beforeArl = structuredClone(arlContext)
  const serializedArl = buildOutcomeArlSerializedRequest(arlContext)
  const readable = JSON.parse(JSON.parse(serializedArl.serializedRequest).input)
  expect(serializedArl.wire).toBeNull()
  expect(serializedArl.transportReceipt.transportVersion).toBe(authored ? 'arl-native-source-review.v3' : 'arl-native-source-review.v1')
  expect(readable.evidenceToMeaning).toBeUndefined()
  expect(readable.candidate).toEqual(arlContext.candidate)
  expect(readable.methodDocument).toEqual(arlContext.methodDocument)
  expect(readable.nativeSourceReview.canonicalContextHash).toBe(serializedArl.transportReceipt.contextHash)
  expect(serializedArl.transportReceipt.contextHash).toBe(createHash('sha256').update(JSON.stringify(arlContext)).digest('hex'))
  expect(readable.nativeSourceReview.descriptor).toEqual(projection.nativeSourceDescriptor)
  expect(readable.nativeSourceReview.fingerprints).toEqual(projection.fingerprints)
  readable.nativeSourceReview.sections.forEach((section, index) => {
    const confirmed = projection.nativeSourceProposal.sections[index]
    expect(section.sectionKey).toBe(confirmed.targetSectionKey)
    if (authored) {
      expect(section).not.toHaveProperty('narrative')
      expect(readable.candidate.sections.find(row => row.sectionKey === section.sectionKey).content).toBe(arlContext.candidate.sections[index].content)
    } else {
      expect(section.narrative).toBe(confirmed.narrative || '')
    }
    expect(section.requestUse).toBe(confirmed.requestUse || null)
    expect(section.sources.map(source => source.reference)).toEqual(confirmed.evidenceReferences)
    section.sources.forEach(source => {
      const assertion = projection.nativeSourceProposal.assertions.find(row => row.evidenceReference === source.reference)
      expect(source).toEqual({ reference: assertion.evidenceReference, sourceReference: assertion.sourceReference,
        exactQuote: assertion.exactExcerpt, sourceLabel: assertion.sourceLabel, sourceUrl: assertion.sourceUrl,
        capturedAt: assertion.capture.capturedAt, ...(authored ? { passageOrdinal: projection.nativeSourceProposal.assertions.indexOf(assertion) + 1,
          capture: { coordinateSystem: assertion.capture.coordinateSystem, start: assertion.capture.start, end: assertion.capture.end } } : {}) })
      if (authored) {
        const content = readable.candidate.sections.find(row => row.sectionKey === section.sectionKey).content
        expect(content).toContain(`Source passage ${source.passageOrdinal}: ${source.sourceLabel} — ${source.sourceUrl} (${source.capture.coordinateSystem}: ${source.capture.start}–${source.capture.end})`)
      }
    })
  })
  expect(arlContext).toEqual(beforeArl)
  for (const transportVersion of ['arl-native-source-review.v1', 'arl-native-source-review.v2', 'arl-native-source-review.v3', 'arl-native-source-review.v4']) {
    expect(assertOutcomeArlTransportReceipt({ ...serializedArl.transportReceipt, transportVersion }).transportVersion).toBe(transportVersion)
  }
  expect(() => assertOutcomeArlTransportReceipt({ ...serializedArl.transportReceipt, transportVersion: 'arl-native-source-review.v5' })).toThrow()
  if (authored) {
    const v4 = buildOutcomeArlSerializedRequest(arlContext, { nativeCitationReconciliation: true })
    const v4Body = JSON.parse(v4.serializedRequest), v4Input = JSON.parse(v4Body.input)
    expect(v4.transportReceipt.transportVersion).toBe('arl-native-source-review.v4')
    expect(v4Input.candidate).toEqual(readable.candidate)
    expect(v4Input.methodDocument).toEqual(readable.methodDocument)
    expect(v4Body.instructions).toContain('do not establish semantic Coherence')
    const reconciled = v4Input.nativeSourceReview.citationReconciliation
    expect(reconciled.contractVersion).toBe('native-citation-reconciliation.v1')
    expect(reconciled.sections).toEqual(v4Input.nativeSourceReview.sections.map(row => ({ sectionKey: row.sectionKey,
      footerCitationCount: row.sources.length, sourceMappingCount: row.sources.length, exactMatchCount: row.sources.length,
      matchedPassageOrdinals: row.sources.map(source => source.passageOrdinal) })))
    expect(v4.transportReceipt.payloadBytes).toBeLessThanOrEqual(159000)
    for (const kind of ['ordinal', 'URL', 'offset', 'duplicate footer']) {
      const invalid = JSON.parse(JSON.stringify(arlContext)), section = invalid.candidate.sections[1]
      const at = section.content.indexOf('Captured source citations (')
      const prefix = section.content.slice(0, at), footer = section.content.slice(at)
      section.content = prefix + (kind === 'ordinal' ? footer.replace(/Source passage \d+:/, 'Source passage 999:')
        : kind === 'URL' ? footer.replace('https://', 'http://') : kind === 'offset' ? footer.replace(/UTF16_CODE_UNIT: \d+/, 'UTF16_CODE_UNIT: 999999')
          : footer + '\n\n' + footer)
      expect(() => buildOutcomeArlSerializedRequest(invalid, { nativeCitationReconciliation: true })).toThrow()
    }
  } else expect(() => buildOutcomeArlSerializedRequest(arlContext, { nativeCitationReconciliation: true })).toThrow()
  if (authored) {
    expect(draft.outputSnapshot.compositionVersion).toBe(NATIVE_SOURCE_AUTHORED_COMPOSITION_VERSION)
    expect(result.metadata.configurationVersion).toBe(OUTCOME_WORKING_DRAFT_PROVIDER_CONFIG_VERSIONS.OPENAI_RESPONSES_V52_NATIVE_SOURCE_AUTHORING)
    expect(JSON.parse(sentRequest.input).frameworkGuidanceSource.sections[0].analysis).toBe(makeFrameworkGuidanceStage(plan).outputSnapshot.sections[0].analysis)
    expect(draft.outputSnapshot.sections[1].content).toContain('Buying roles, budgets and measured outcomes are not established')
    expect(draft.inputSnapshot.evidenceToMeaning.nativeSourceOutput.contractVersion).toBe('native-working-draft-output.v2')
    expect(draft.outputSnapshot.sections[1].content).not.toContain(projection.nativeSourceProposal.sections[1].narrative)
    const withDuplicate = structuredClone(readable)
    withDuplicate.nativeSourceReview.sections.forEach(section => {
      section.narrative = readable.candidate.sections.find(row => row.sectionKey === section.sectionKey).content
    })
    const duplicatedRequest = { ...JSON.parse(serializedArl.serializedRequest), input: JSON.stringify(withDuplicate) }
    expect(serializedArl.transportReceipt.payloadBytes).toBeLessThan(Buffer.byteLength(JSON.stringify(duplicatedRequest)))
    expect(serializedArl.transportReceipt.payloadBytes).toBeLessThanOrEqual(159000)
  }
  expect(serializedArl.transportReceipt.payloadBytes).toBeLessThanOrEqual(
    serializedArl.transportReceipt.maxBytes - serializedArl.transportReceipt.safetyMarginBytes)
  if (version === 'v2') {
    const proposal = JSON.parse(plan.payload.evidenceToMeaning.contractJson).inputs.composition.sourceAssertionProposal
    expect(proposal.assignments.reduce((sum, row) => sum + Buffer.byteLength(row.narrative), 0)).toBe(1200)
    expect(Buffer.byteLength(JSON.stringify(proposal))).toBeLessThanOrEqual(4000)
    expect(draft.outputSnapshot.sections[1].content).toContain('Proposed source-grounded interpretation')
    expect(draft.outputSnapshot.sections[0].content).not.toContain(plan.payload.consumerIntent.originalRequest || plan.payload.consumerIntent.outcome)
  }
  const review = { outputType: 'ARL_MEANING_REVIEW', schemaVersion: OUTCOME_ARL_MEANING_REVIEW_SCHEMA_VERSION,
    overallStatus: 'PASS', findings: ['ANALYTICAL_STRENGTH', 'COHERENCE', 'PRIORITISATION', 'EVIDENCE_USE', 'DECISION_USEFULNESS']
      .map(dimension => ({ dimension, status: 'PASS', finding: 'Unit review preserves the recorded source limitations.', requiredChange: false })) }
  const fetchImpl = jest.fn(async () => ({ ok: true, headers: { get: () => null }, json: async () => ({ id: 'resp_native_readable',
    status: 'completed', output: [{ type: 'message', content: [{ type: 'output_text', text: JSON.stringify(review) }] }] }) }))
  const adapter = createOpenAiOutcomeArlMeaningReviewProviderAdapter({ apiKey: 'inert-unit-key', fetchImpl,
    model: 'gpt-5.2', maxOutputTokens: 4000, maxRetries: 0, providerKey: 'openai', timeoutMs: 60000,
    completionTimeoutMs: 300000, pollIntervalMs: 1000 })
  const response = await adapter({ providerContext: arlContext })
  expect(fetchImpl).toHaveBeenCalledTimes(1)
  expect(fetchImpl.mock.calls[0][1].body).toBe(serializedArl.serializedRequest)
  expect(response.metadata.transportReceipt).toEqual(serializedArl.transportReceipt)
  const tampered = structuredClone(arlContext)
  tampered.candidate.sections[1].claims[0].statement += ' Unsupported assertion.'
  await expect(adapter({ providerContext: tampered })).rejects.toThrow()
  expect(fetchImpl).toHaveBeenCalledTimes(1)
  const makeStage = async (stageKey, output, sourceStage, id, identity) => {
    const value = buildOutcomeQualityStageExecutionCandidate({ plan, runtimeInstanceId: plan.runtimeInstanceId, expectedPlanFingerprint: plan.planFingerprint,
      stageKey, expectedLatestAttemptNumber: 0, predecessorStageExecutionId: sourceStage.stageExecutionId,
      predecessorAttemptFingerprint: sourceStage.attemptFingerprint, sourceStageExecution: sourceStage,
      status: 'SUCCEEDED', output, executionIdentity: identity, startedAt: '2026-08-03T09:02:00.000Z', completedAt: '2026-08-03T09:02:01.000Z' })
    const row = { ...value, _id: new mongoose.Types.ObjectId(id), stageExecutionId: `unit-native-${stageKey}`, createdBy: ids.actor }
    const model = new OutcomeQualityStageExecution(row)
    try { await model.validate() } catch (error) {
      error.message += ` stage=${stageKey} inputHashMatch=${hashOutcomeQualityStageValue(model.inputSnapshot.toObject()) === row.inputFingerprint} outputHashMatch=${hashOutcomeQualityStageValue(model.outputSnapshot) === row.outputFingerprint}`
      throw error
    }
    return row
  }
  // Provider review is invented unit data; exact v7 transport/persistence remains covered by its existing owners.
  const arl = await makeStage('ARL_MEANING_REVIEW', buildOutcomeArlMeaningReviewOutput({ plan, sourceStageExecution: draft, providerReview: review }), draft,
    '6a7100000000000000000003', { ...workingDraftIdentity(), providerConfigurationVersion: Object.values(OUTCOME_ARL_MEANING_REVIEW_PROVIDER_CONFIG_VERSIONS)[0] })
  const internalIdentity = { executionMode: 'INTERNAL_DETERMINISTIC', providerKey: '', providerConfigurationVersion: '', model: '',
    grrExecutionId: '', grrRuntimeArtifactId: '', runtimeVersion: runtimeUpdatedAt }
  const narrative = await makeStage('OUTCOME_NARRATIVE_PLAN', buildOutcomeNarrativePlanOutput({ plan, arlStage: arl, workingDraftStage: draft }), arl,
    '6a7100000000000000000004', internalIdentity)
  const shaped = await makeStage('OUTPUT_SHAPING', buildOutcomeShapedCandidateOutput({ plan, narrativePlanStage: narrative, title: 'Working Draft' }), narrative,
    '6a7100000000000000000005', internalIdentity)
  expect(shaped.outputSnapshot.sections.map(row => row.body)).toEqual(draft.outputSnapshot.sections.map(row => row.content))
  if (authored) {
    const basis = arl.inputSnapshot.evidenceToMeaning.nativeWorkingDraftBasis
    expect(basis.stageExecutionId).toBe(draft.stageExecutionId)
    expect(basis.outputFingerprint).toBe(draft.outputFingerprint)
    expect(shaped.inputSnapshot.evidenceToMeaning.nativeWorkingDraftBasis).toEqual(basis)
    expect(shaped.inputSnapshot.evidenceToMeaning.nativeStageOutput.contractVersion).toBe('native-review-chain-output.v2')
    const changedBasis = structuredClone(arl)
    changedBasis.inputSnapshot.evidenceToMeaning.nativeWorkingDraftBasis.outputFingerprint = 'f'.repeat(64)
    changedBasis.inputFingerprint = hashOutcomeQualityStageValue(changedBasis.inputSnapshot)
    await expect(new OutcomeQualityStageExecution(changedBasis).validate()).rejects.toThrow()
    for (const kind of ['absent basis', 'null basis', 'wrong stage', 'changed authored body']) {
      const bad = structuredClone(arl)
      if (kind === 'absent basis') delete bad.inputSnapshot.evidenceToMeaning.nativeWorkingDraftBasis
      if (kind === 'null basis') bad.inputSnapshot.evidenceToMeaning.nativeWorkingDraftBasis = null
      if (kind === 'wrong stage') bad.inputSnapshot.evidenceToMeaning.nativeWorkingDraftBasis.stageExecutionId = 'another-stage'
      if (kind === 'changed authored body') bad.inputSnapshot.evidenceToMeaning.nativeWorkingDraftBasis.witness.sections[1].contentHash = 'f'.repeat(64)
      bad.inputFingerprint = hashOutcomeQualityStageValue(bad.inputSnapshot)
      await expect(new OutcomeQualityStageExecution(bad).validate()).rejects.toThrow()
    }
  }
  expect(shaped.outputSnapshot.sections.map(row => row.truthReferences.length)).toEqual([0, 1, 1, 0, 0])
  const missingWitness = structuredClone(narrative)
  delete missingWitness.inputSnapshot.evidenceToMeaning.nativeStageOutput
  missingWitness.inputFingerprint = hashOutcomeQualityStageValue(missingWitness.inputSnapshot)
  await expect(new OutcomeQualityStageExecution(missingWitness).validate()).rejects.toThrow()
  const changedOutput = structuredClone(shaped)
  changedOutput.outputSnapshot.sections[1].body += ' Unsupported source meaning.'
  changedOutput.outputFingerprint = hashOutcomeQualityStageValue(changedOutput.outputSnapshot)
  await expect(new OutcomeQualityStageExecution(changedOutput).validate()).rejects.toThrow()
  const rlDoc = nativeMethodDocument('RL')
  const rlContext = buildOutcomeRenderedExpressionRlProviderSafeContext({ methodDocument: rlDoc,
    knowledgeSelection: [{ versionId: rlDoc.source.versionId, knowledgeLayer: 'COMMUNICATION_PATTERN', executionMode: 'PROVIDER_CONTEXT' }],
    providerDescriptor: nativeDescriptor, safeRequest: buildOutcomeStudioProviderSafeRequest({ providerDescriptor: nativeDescriptor,
      providerInput: buildOutcomeRenderedExpressionRlProviderInput(shaped) }), sourceStageExecution: shaped,
    targetStageKey: 'RENDERED_EXPRESSION_RL', evidenceToMeaning: projection })
  expect(assertOutcomeRenderedExpressionRlProviderSafeContext(rlContext)).toBe(rlContext)
  const changed = structuredClone(rlContext)
  changed.candidate.sections[1].body += '\nhttps://unrecorded.example/private'
  expect(() => assertOutcomeRenderedExpressionRlProviderSafeContext(changed)).toThrow()
  const changedArl = structuredClone(arlContext)
  changedArl.candidate.sections[1].claims[0].statement += ' Unsupported.'
  expect(() => assertOutcomeArlMeaningReviewProviderSafeContext(changedArl)).toThrow()
})

const providerOutput = (plan = makePlan()) => {
  const truth = plan.payload.lockedTruth.acceptedSections.map((section) => section.sectionKey)
  return {
    outputType: OUTCOME_QUALITY_STAGE_OUTPUT_TYPES.WORKING_DRAFT,
    schemaVersion: OUTCOME_WORKING_DRAFT_SCHEMA_VERSION,
    draftVersion: 1,
    title: 'Parlon Executive Brief Working Draft QA',
    sections: [{
      order: 1,
      sectionKey: 'executive_position',
      title: 'Executive position',
      content: 'The governed evidence supports a bounded executive decision with explicit qualifications.',
      claims: [{
        claimKey: 'claim_governed_position',
        statement: 'The supplied summary presents Parlon as claiming this outcome; independent verification is not established in the supplied summaries.',
        truthReferences: truth,
        evidence: ['Accepted truth provides the bounded source for the decision.'],
        meaningClass: 'SOURCE_PRESENTED',
        proofDependencies: [],
        validationStatus: 'NOT_STATED',
        proofDisposition: 'NOT_ESTABLISHED',
        whatCanBeSaidNow: 'The supplied summary presents Parlon as claiming this outcome.',
        blockedStrongerClaim: 'An achieved outcome is not established in the supplied summaries.',
        evidenceRequiredToSubstantiate: ['Evidence identifying the measure, scope, baseline, method and measurement window.'],
      }],
      truthReferences: truth,
      assumptions: [],
      gaps: [...plan.payload.consumerIntent.unresolvedGaps],
    }],
    decisionLogic: [{
      decisionKey: 'preserve_evidence_boundary',
      rationale: 'Interpretive placeholder: Source-presented framing: the supplied summary presents Parlon as expressing the claim. Recognition gap: recognition is not established in the supplied summaries. Understanding gap: measurement meaning is not established in the supplied summaries. Bounded interpretation now: the supplied summary presents Parlon as claiming this outcome. Qualified Reality: an achieved outcome is not established in the supplied summaries. Unresolved proof dependencies: Any proof questions not stated in accepted truth are author-added placeholders, not adopted Parlon requirements. Ordering is not established in the supplied evidence.',
      priority: 'NOT_ESTABLISHED',
      priorityBasis: 'NOT_ESTABLISHED',
      closureState: 'INCOMPLETE',
      actionAuthorization: 'NONE',
      truthReferences: truth,
    }],
    assumptions: [],
    visibleGaps: buildOutcomeQualityVisibleGaps(plan),
  }
}

const makeWorkingDraftStage = (plan = makePlan(), source = makeFrameworkGuidanceStage(plan)) => {
  const output = buildWorkingDraftStageOutputFromProviderOutput({
    providerOutput: providerOutput(plan),
    plan,
    sourceStage: source,
  })
  const candidate = buildOutcomeQualityStageExecutionCandidate({
    plan,
    runtimeInstanceId: ids.runtime,
    requestBinding: plan.requestId ? { requestId: plan.requestId, draftId: 'outcome_draft_trace', draftIterationId: 'outcome_draft_iteration_trace' } : undefined,
    expectedPlanFingerprint: plan.planFingerprint,
    stageKey: OUTCOME_QUALITY_STAGES.WORKING_DRAFT,
    expectedLatestAttemptNumber: 0,
    predecessorStageExecutionId: source.stageExecutionId,
    predecessorAttemptFingerprint: source.attemptFingerprint,
    sourceStageExecution: source,
    status: OUTCOME_QUALITY_STAGE_STATUSES.SUCCEEDED,
    output,
    executionIdentity: workingDraftIdentity(),
    startedAt: '2026-08-03T09:01:00.000Z',
    completedAt: '2026-08-03T09:01:01.000Z',
  })
  return {
    _id: ids.workingDraftStage,
    stageExecutionId: 'outcome_quality_stage_working_draft_success',
    createdBy: ids.actor,
    createdAt: new Date('2026-08-03T09:01:02.000Z'),
    ...candidate,
  }
}

const makeQuery = (value) => {
  const query = {
    lean: jest.fn(async () => value),
    sort: jest.fn(() => query),
    session: jest.fn(() => query),
    limit: jest.fn(() => query),
    maxTimeMS: jest.fn(() => query),
  }
  return query
}

const makeModels = ({
  plan = makePlan(),
  latestPlan = null,
  runtime = makeRuntime(),
  frameworkStage = null,
  workingDraftStage = null,
  grrExecution = null,
  grrArtifact = null,
} = {}) => ({
  readOutcomeEvidenceContractSnapshot: jest.fn(async () => readSs040PlanFixtureSnapshot(plan)),
  OutcomeKnowledgeCompositionPlan: {
    findOne: jest.fn((filter) => makeQuery(filter._id ? plan : (latestPlan || plan))),
  },
  RuntimeInstance: {
    findOne: jest.fn(() => makeQuery(runtime)),
  },
  OutcomeQualityStageExecution: {
    findOne: jest.fn((filter) => {
      if (filter.stageKey === OUTCOME_QUALITY_STAGES.FRAMEWORK_GUIDANCE) return makeQuery(frameworkStage)
      if (filter.stageKey === OUTCOME_QUALITY_STAGES.WORKING_DRAFT) return makeQuery(workingDraftStage)
      return makeQuery(null)
    }),
  },
  GovernedReasoningExecution: {
    findOne: jest.fn(() => makeQuery(grrExecution)),
  },
  GovernedRuntimeArtifact: {
    findOne: jest.fn(() => makeQuery(grrArtifact)),
  },
})

const makeGrrSuccess = (plan = makePlan()) => ({
  executionId: 'grr_exec_working_draft',
  provider: {
    providerKey: descriptor.providerKey,
    model: descriptor.model,
    providerMode: 'LIVE_TEST',
    liveProvider: true,
  },
  artifact: {
    runtimeArtifactId: 'grr_art_working_draft',
    generatedOutput: providerOutput(plan),
  },
  requestedAt: new Date('2026-08-03T09:01:00.000Z'),
  completedAt: new Date('2026-08-03T09:01:01.000Z'),
})

const makeCreateStage = () => jest.fn(async (call) => ({
  idempotent: false,
  execution: {
    id: ids.workingDraftStage.toString(),
    stageExecutionId: 'outcome_quality_stage_working_draft_persisted',
    createdBy: ids.actor.toString(),
    createdAt: '2026-08-03T09:01:02.000Z',
    ...call,
    deps: undefined,
  },
}))

const makeProviderAdapter = () => {
  const adapter = jest.fn()
  adapter.configurationVersion = OUTCOME_WORKING_DRAFT_PROVIDER_CONFIG_VERSION
  return adapter
}

const executeArgs = ({
  plan = makePlan(),
  runtime = makeRuntime(),
  frameworkStage = undefined,
  workingDraftStage = null,
  createGrr = null,
  createStage = null,
  latestPlan = null,
  grrExecution = null,
  grrArtifact = null,
} = {}) => ({
  actorUserId: ids.actor,
  auditRequest: { ip: '127.0.0.1' },
  expectedPlanFingerprint: plan.planFingerprint,
  planRecordId: ids.plan,
  providerAdapter: makeProviderAdapter(),
  providerDescriptor: descriptor,
  runtimeInstanceId: ids.runtime,
  scopes: { tenantId: ids.tenant, customerId: ids.customer },
  deps: {
    ...makeModels({
      plan,
      latestPlan,
      runtime,
      frameworkStage: frameworkStage === undefined ? makeFrameworkGuidanceStage(plan) : frameworkStage,
      workingDraftStage,
      grrExecution,
      grrArtifact,
    }),
    assertOutcomeQualityStageTransactionSupport: jest.fn(),
    createGovernedReasoningExecution: createGrr || jest.fn(async () => makeGrrSuccess(plan)),
    createOutcomeQualityStageExecution: createStage || makeCreateStage(),
  },
})

describe('Outcome Studio local trace ARL wiring', () => {
  const makeArlArgs = async (status = 'FAIL', options = {}) => {
    const methodContent = '# ARL\n\nAssess the five meaning dimensions against the supplied sources.'
    const { plan, candidate } = await nativeWorkingDraftCandidate({ authored: true, methodContent, requestId: '11111111-1111-4111-8111-111111111111', ...options })
    const source = { ...candidate, _id: ids.workingDraftStage, stageExecutionId: 'outcome_quality_stage_trace_draft', createdBy: ids.actor }
    const runtime = makeRuntime(); delete runtime.framework_state.sections.strategic_objectives
    const binding = { requestId: plan.requestId, draftId: source.draftId, draftIterationId: source.draftIterationId }
    const review = { outputType: 'ARL_MEANING_REVIEW', schemaVersion: OUTCOME_ARL_MEANING_REVIEW_SCHEMA_VERSION,
      overallStatus: status, findings: ['ANALYTICAL_STRENGTH', 'COHERENCE', 'PRIORITISATION', 'EVIDENCE_USE', 'DECISION_USEFULNESS']
        .map(dimension => ({ dimension, status, finding: status === 'PASS' ? 'The meaning is supported.' : 'Clarify the attributed meaning.', requiredChange: status === 'FAIL' })) }
    const providerAdapter = jest.fn()
    providerAdapter.configurationVersion = OUTCOME_ARL_MEANING_REVIEW_PROVIDER_CONFIG_VERSION
    const arlPack = { ...plan.payload.resolution.selectedPacks.find(pack => pack.packType === 'ARL'), status: 'ACTIVE', contentFormat: 'MARKDOWN', boundary: 'GENERATION_CONTEXT' }
    const method = buildOutcomeMethodDocument({ role: 'ARL', selection: arlPack, loaded: { ...arlPack, available: true, content: methodContent } })
    const arlDescriptor = { ...descriptor, model: 'gpt-5.2' }
    const context = buildOutcomeArlMeaningReviewProviderSafeContext({ methodDocument: method, methodSelection: arlPack,
      knowledgeSelection: [{ versionId: arlPack.versionId, packType: 'ARL', knowledgeLayer: arlPack.knowledgeLayer, executionMode: 'PROVIDER_CONTEXT' }],
      providerDescriptor: arlDescriptor, sourceStageExecution: source, truthSource: { acceptedTruth: [] },
      targetStageKey: 'ARL_MEANING_REVIEW', evidenceToMeaning: readRuntimeEvidenceToMeaningProviderProjection(plan),
      safeRequest: buildOutcomeStudioProviderSafeRequest({ providerDescriptor: arlDescriptor, providerInput: {
        customerPrompt: 'Review the exact source assertions.', currentDraftMarkdown: '', request: {
          intentType: 'ARL_MEANING_REVIEW', refinement: false, outputTypeKey: 'ARL_MEANING_REVIEW', outputTypeLabel: 'ARL Meaning Review',
          outputSchemaKey: 'fs-003-arl-meaning-review-v0-2', requiredSections: ['findings'], styleKey: 'meaning-review', styleLabel: 'Meaning review',
          requestedOutputTypeKey: 'executive-brief', requestedStyleKey: 'executive-briefing-style', workspaceType: 'PLATFORM' } } }) })
    // Reuse the existing native positive serializer to supply the required V7 receipt.
    const receipt = buildOutcomeArlSerializedRequest(context).transportReceipt
    providerAdapter.mockImplementation(({ onRequestPrepared }) => { onRequestPrepared(receipt) })
    const args = { actorUserId: ids.actor, planRecordId: ids.plan, expectedPlanFingerprint: plan.planFingerprint,
      runtimeInstanceId: ids.runtime, scopes: {}, providerAdapter, providerDescriptor: { ...descriptor, model: 'gpt-5.2' }, requestBinding: binding,
      deps: { ...makeModels({ plan, runtime, workingDraftStage: source }), assertRuntimePermission: jest.fn(),
        assertOutcomeQualityStageTransactionSupport: jest.fn(),
        loadPackContent: jest.fn(async () => ({ ...plan.payload.resolution.selectedPacks.find(pack => pack.packType === 'ARL'), status: 'ACTIVE', contentFormat: 'MARKDOWN', available: true, content: methodContent })),
        createGovernedReasoningExecution: jest.fn(async call => {
          await call.deps.providerAdapter({ providerContext: context })
          return { executionId: 'grr_exec_unit_trace', artifact: { runtimeArtifactId: 'grr_art_unit_trace', generatedOutput: review } }
        }),
        createOutcomeQualityStageExecution: jest.fn(async call => ({ idempotent: false, execution: {
          ...buildOutcomeQualityStageExecutionCandidate(call), stageExecutionId: 'outcome_quality_stage_trace_arl', createdBy: ids.actor,
        } })),
      } }
    return { args, plan, source, runtime, context, review, scope: { tenantId: String(ids.tenant), customerId: String(ids.customer), runtimeInstanceId: String(ids.runtime),
      sessionId: 'session-trace-arl', requestId: plan.requestId, planId: plan.planId, planFingerprint: plan.planFingerprint } }
  }
  const inDevelopment = async task => {
    const previous = { nodeEnv: env.nodeEnv, appEnv: env.appEnv }
    env.nodeEnv = 'development'; env.appEnv = 'development'
    try { return await task() } finally { Object.assign(env, previous) }
  }
  test.each(['PASS', 'FAIL'])('records actual %s parse/classification/persistence without inventing a transport failure', async status => {
    await inDevelopment(async () => {
      const { args, scope } = await makeArlArgs(status)
      const result = await runOutcomeDevelopmentTrace(scope, null, () => approveOutcomeWorkingDraftMeaning(args))
      expect(result.stage.status).toBe(status === 'PASS' ? 'SUCCEEDED' : 'FAILED')
      const events = readOutcomeDevelopmentTrace(scope).events
      expect(events.find(event => event.checkpointKey === 'ARL_RESULT' && event.phase === 'COMPLETION').result).toBe(status)
      expect(events.some(event => event.checkpointKey === 'ARL_STAGE_PERSIST' && event.phase === 'COMPLETION')).toBe(true)
      expect(events.some(event => event.phase === 'ERROR')).toBe(false)
      expect(args.deps.createGovernedReasoningExecution).toHaveBeenCalledTimes(1)
      if (status === 'FAIL') expect(result.stage.failure.failureCode).toBe('ARL_MEANING_REVIEW_REQUIRED_CHANGE')
    })
  })
  test.each(['GRR', 'parse', 'persist'])('preserves the actual %s exception and never reports persistence completion', async phase => {
    await inDevelopment(async () => {
      const { args, scope } = await makeArlArgs()
      const original = new TypeError('The supplied value is missing.')
      if (phase === 'GRR') args.deps.createGovernedReasoningExecution.mockRejectedValue(original)
      if (phase === 'parse') args.deps.createGovernedReasoningExecution.mockResolvedValue({ artifact: { generatedOutput: {} } })
      if (phase === 'persist') args.deps.createOutcomeQualityStageExecution.mockRejectedValue(original)
      const task = runOutcomeDevelopmentTrace(scope, null, () => approveOutcomeWorkingDraftMeaning(args))
      if (phase === 'parse') await expect(task).rejects.toBeDefined()
      else await expect(task).rejects.toBe(original)
      expect(readOutcomeDevelopmentTrace(scope).events.some(event => event.checkpointKey === 'ARL_STAGE_PERSIST' && event.phase === 'COMPLETION')).toBe(false)
    })
  })
  test('records existing-stage REUSED and no GRR execution', async () => {
    await inDevelopment(async () => {
      const { args, scope } = await makeArlArgs('PASS')
      const first = await approveOutcomeWorkingDraftMeaning(args)
      const previousFind = args.deps.OutcomeQualityStageExecution.findOne
      args.deps.OutcomeQualityStageExecution.findOne = jest.fn(filter => filter.stageKey === 'ARL_MEANING_REVIEW' ? makeQuery(first.stage) : previousFind(filter))
      args.deps.createGovernedReasoningExecution.mockClear()
      await runOutcomeDevelopmentTrace(scope, null, () => approveOutcomeWorkingDraftMeaning(args))
      const events = readOutcomeDevelopmentTrace(scope).events
      expect(events.find(event => event.checkpointKey === 'ARL_HISTORY_REUSE' && event.phase === 'COMPLETION').result).toBe('REUSED')
      expect(events.some(event => event.checkpointKey === 'ARL_GRR_EXECUTE')).toBe(false)
      expect(args.deps.createGovernedReasoningExecution).not.toHaveBeenCalled()
    })
  })

  const plainAuthoringBullet = '- Needs more evidence before stronger commercial conclusions: Any claim about actual service performance/availability, legal authority beyond the quoted text, currentness of sponsor arrangements, budget ownership, procurement readiness, or measured impact would require additional accepted evidence beyond these excerpts.'
  const plainAuthoringParagraph = 'The retained evidence leaves implementation timing and performance unverified.'
  const protectedBlockquote = '> A retained source quotation.'
  const protectedAttribution = 'From the unit source: A retained source attribution.'
  const protectedExcerptAttribution = 'Excerpt from the unit source:'
  const plainCurlyParagraph = 'This existing wording contains “a fragment” without an interpretation prefix.'
  const useNowParagraph = '- Use-now (supported): You can use the quoted excerpts above as attributed descriptions of remit, responsibilities, leadership titles/locations, objectives, scale figures, and the “April 2028” statement.'
  const useNowReplacement = '- For the internal briefing: The cited GOV.UK excerpts support attributed wording about remit, responsibilities, leadership titles and locations, objectives, scale figures, and the “April 2028” statement. Before drawing any commercial conclusion, the open questions are who holds procurement authority, whether a budget has been approved, and what outcome measurements exist. The retained passages do not answer those questions.'
  const malformedInlineParagraphs = ['An authored “unclosed fragment.', 'An authored unopened fragment”.', 'An authored “outer “inner” fragment”.', 'An authored “” empty fragment.']
  const comparisonFixture = async (status = 'FAIL') => {
    const f = await makeArlArgs(status, { additionalAuthoredParagraph: ['The source descriptions may be used as attributed wording for this internal brief. Their scope and effective time remain unestablished, and repeating a source does not independently corroborate it.',
      'Interpretation for ELT: The timing is “a later date”; the retained wording does not independently verify delivery readiness.',
      plainAuthoringBullet, plainAuthoringParagraph, protectedBlockquote, protectedAttribution, protectedExcerptAttribution, plainCurlyParagraph,
      useNowParagraph, ...malformedInlineParagraphs, '“A complete quotation.”'].join('\n\n') })
    const { args, source, plan, runtime, review } = f
    source.stageExecutionId = 'outcome_quality_stage_22222222-2222-4222-8222-222222222222'
    const arl = { ...source, stageKey: 'ARL_MEANING_REVIEW', stageOrder: 3, status: 'FAILED',
      stageExecutionId: 'outcome_quality_stage_33333333-3333-4333-8333-333333333333',
      attemptFingerprint: 'c'.repeat(64), failure: { failureCode: 'ARL_MEANING_REVIEW_REQUIRED_CHANGE', retryable: false },
      inputSnapshot: { sourceStage: { stageExecutionId: source.stageExecutionId, attemptFingerprint: source.attemptFingerprint, outputFingerprint: source.outputFingerprint } } }
    args.deps.OutcomeQualityStageExecution.findOne.mockImplementation(filter => makeQuery(filter.stageKey === 'WORKING_DRAFT' ? source : arl))
    const before = 'The captured passages present public reference services, not independently verified operating results. Buying roles, budgets and measured outcomes are not established; further evidence would be needed before a commercial decision.'
    const edit = { dimension: 'ANALYTICAL_STRENGTH', workingDraftStageExecutionId: source.stageExecutionId,
      expectedWorkingDraftOutputFingerprint: source.outputFingerprint, arlStageExecutionId: arl.stageExecutionId,
      expectedArlAttemptFingerprint: arl.attemptFingerprint, sectionKey: source.outputSnapshot.sections[1].sectionKey,
      before, after: 'The captured wording can be attributed to the source. It does not independently establish measured business outcomes.' }
    args.developmentComparison = { sessionId: 'out_sess_44444444-4444-4444-8444-444444444444', messageId: `out_msg_plan_${'a'.repeat(64)}`, edit }
    let artifact, execution, sentContext
    const artifacts = [], executions = []
    args.providerAdapter.mockImplementation(async ({ providerContext, onRequestPrepared, nativeCitationReconciliation = false, relationshipScopePresentation = false }) => {
      const transportReceipt = buildOutcomeArlSerializedRequest(providerContext, { nativeCitationReconciliation, relationshipScopePresentation }).transportReceipt
      onRequestPrepared?.(transportReceipt)
      return { provider: { providerKey: 'openai', model: 'gpt-5.2', providerMode: 'LIVE_TEST', liveProvider: true },
        output: review, metadata: { configurationVersion: OUTCOME_ARL_MEANING_REVIEW_PROVIDER_CONFIG_VERSION,
          requestIdentity: transportReceipt.payloadSha256, transportReceipt } }
    })
    args.deps.GovernedRuntimeArtifact = { find: jest.fn(filter => makeQuery(artifacts.filter(row => {
      const parent = row.safeJson.metadata.developmentComparison?.parent
      return parent?.comparisonFingerprint === filter['safeJson.metadata.developmentComparison.parent.comparisonFingerprint']
        && parent?.runtimeArtifactId === filter['safeJson.metadata.developmentComparison.parent.runtimeArtifactId']
        && parent?.candidateHash === filter['safeJson.metadata.developmentComparison.parent.candidateHash']
    }).slice(0, 2))), findOne: jest.fn(filter => makeQuery(filter.runtimeArtifactId
      ? artifacts.find(row => row.runtimeArtifactId === filter.runtimeArtifactId && row.executionId === filter.executionId)
      : [...artifacts].reverse().find(row => filter['safeJson.metadata.developmentComparisonBaselineRepeat.sessionId']
        ? row.safeJson.metadata.developmentComparisonBaselineRepeat : filter['safeJson.metadata.developmentComparisonReview.sessionId']
          ? row.safeJson.metadata.developmentComparisonReview : row.safeJson.metadata.developmentComparison))) }
    args.deps.GovernedReasoningExecution = { findOne: jest.fn(filter => makeQuery(executions.find(row => row.executionId === filter.executionId
      && row.idempotencyKey === filter.idempotencyKey))) }
    args.deps.createGovernedReasoningExecution.mockImplementation(async call => {
      const facade = await call.deps.resolveKnowledgeBinding()
      sentContext = await call.deps.buildProviderSafeContext({ providerDescriptor: args.providerDescriptor,
        safeRequest: buildOutcomeStudioProviderSafeRequest({ providerDescriptor: args.providerDescriptor, providerInput: call.deps.providerInput }),
        knowledgeSelection: facade.binding.providerContextPacks.map(({ versionId, packType, knowledgeLayer, executionMode }) => ({ versionId, packType, knowledgeLayer, executionMode })), truthSource: { acceptedTruth: [] } })
      const response = await call.deps.providerAdapter({ providerContext: sentContext })
      const scope = { tenantId: plan.tenantId, customerId: plan.customerId, runtimeInstanceId: plan.runtimeInstanceId }
      const next = [['55555555-5555-4555-8555-555555555555', '66666666-6666-4666-8666-666666666666'],
        ['77777777-7777-4777-8777-777777777777', '88888888-8888-4888-8888-888888888888'],
        ['99999999-9999-4999-8999-999999999999', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'],
        ['bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'cccccccc-cccc-4ccc-8ccc-cccccccccccc'],
        ['dddddddd-dddd-4ddd-8ddd-dddddddddddd', 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee'],
        ['ffffffff-ffff-4fff-8fff-ffffffffffff', '00000000-0000-4000-8000-000000000001']][artifacts.length]
        || [`12345678-1234-4234-8234-${String(artifacts.length).padStart(12, '0')}`, `87654321-4321-4321-8321-${String(artifacts.length).padStart(12, '0')}`]
      artifact = { ...scope, executionId: `grr_exec_${next[0]}`,
        runtimeArtifactId: `grr_art_${next[1]}`, status: 'GENERATED', outputTypeKey: 'ARL_MEANING_REVIEW',
        createdAt: new Date('2026-12-01T10:00:00Z'), generatedOutput: response.output, safeJson: { output: response.output, provider: response.provider, metadata: response.metadata } }
      execution = { ...scope, executionId: artifact.executionId, status: 'COMPLETED', artifactIds: [artifact.runtimeArtifactId],
        idempotencyKey: call.payload.idempotencyKey, provider: response.provider }
      artifacts.push(artifact); executions.push(execution)
      return { executionId: execution.executionId, completedAt: artifact.createdAt, artifact }
    })
    const read = () => readDevelopmentParagraphComparison({ runtime, ...args.developmentComparison,
      requestPlan: { requestId: plan.requestId, planId: plan.planId, planFingerprint: plan.planFingerprint }, requestBinding: args.requestBinding, deps: args.deps })
    const prepare = () => prepareDevelopmentParagraphComparison({ plan, sourceStage: source, existingArl: arl, ...args.developmentComparison })
    return { ...f, arl, edit, read, prepare, artifacts, executions, get artifact() { return artifact }, get execution() { return execution }, get sentContext() { return sentContext } }
  }

  test.each(['PASS', 'FAIL'])('saves a real-shaped %s comparison separately and revalidates exact candidate on read', async status => {
    await inDevelopment(async () => {
      const f = await comparisonFixture(status), before = JSON.stringify([f.source, f.arl, f.plan])
      const result = await approveOutcomeWorkingDraftMeaning(f.args)
      expect(result.comparisonOnly).toBe(true)
      expect(result.comparison.review.overallStatus).toBe(status)
      expect(f.args.providerAdapter).toHaveBeenCalledTimes(1)
      expect(f.args.deps.createOutcomeQualityStageExecution).not.toHaveBeenCalled()
      const receipt = f.artifact.safeJson.metadata.developmentComparison
      expect(receipt.classification).toBe('DEV_TEST_COMPARISON_ONLY')
      expect(receipt.candidate).toEqual(f.sentContext.candidate)
      expect(receipt.candidateHash).toBe(hashOutcomeQualityStageValue(f.sentContext.candidate))
      expect(f.sentContext.candidate.sections[1].content).toContain(f.edit.after)
      expect(f.sentContext.candidate.sections[1].content).not.toContain(f.edit.before)
      const loaded = await f.read()
      expect(loaded.status).toBe('AVAILABLE')
      expect(loaded.comparison.review).toEqual(f.review)
      expect(loaded.comparison.comparisonFingerprint).toBe(receipt.comparisonFingerprint)
      expect(loaded.comparison.after).toBe(f.edit.after)
      expect(loaded.source).toMatchObject({ basis: 'COMPARISON', parentComparisonFingerprint: receipt.comparisonFingerprint,
        candidateHash: receipt.candidateHash, canCompare: true })
      expect(loaded.source.sections.find(row => row.sectionKey === f.edit.sectionKey).content).toContain(f.edit.after)
      expect(loaded.comparison.changes).toEqual([{ sequence: 1, sectionKey: f.edit.sectionKey, before: f.edit.before, after: f.edit.after }])
      expect(JSON.stringify([f.source, f.arl, f.plan])).toBe(before)
    })
  })

  test.each([
    ['stale WD', edit => { edit.expectedWorkingDraftOutputFingerprint = 'f'.repeat(64) }],
    ['stale ARL', edit => { edit.expectedArlAttemptFingerprint = 'f'.repeat(64) }],
    ['no-op', edit => { edit.after = edit.before }],
    ['missing text', edit => { edit.before = 'This paragraph does not exist.' }],
    ['duplicate text', edit => { edit.before = 'the' }],
    ['partial paragraph', edit => { edit.before = 'The captured passages' }],
    ['wrong role', (edit, f) => { edit.sectionKey = f.source.outputSnapshot.sections[0].sectionKey }],
    ['oversized UTF8', edit => { edit.after = 'é'.repeat(3000) }],
    ['foreign direct quote', edit => { edit.after = 'From the unit source: “Not in the selected source.”' }],
  ])('rejects %s before provider or any stage writer', async (_kind, change) => {
    await inDevelopment(async () => {
      const f = await comparisonFixture()
      change(f.edit, f)
      await expect(approveOutcomeWorkingDraftMeaning(f.args)).rejects.toThrow()
      expect(f.args.providerAdapter).not.toHaveBeenCalled()
      expect(f.args.deps.createGovernedReasoningExecution).not.toHaveBeenCalled()
      expect(f.args.deps.createOutcomeQualityStageExecution).not.toHaveBeenCalled()
    })
  })

  test('accepts an exact locally admitted quotation in the replacement without altering its bytes', async () => {
    await inDevelopment(async () => {
      const f = await comparisonFixture(), quotation = f.source.outputSnapshot.sections[1].claims[0].statement
      f.edit.after = `From the unit source: “${quotation}”\nInterpretation: this wording is not independent outcome verification.`
      await approveOutcomeWorkingDraftMeaning(f.args)
      expect((await f.read()).comparison.after).toContain(quotation)
    })
  })

  test.each(['candidate', 'review', 'parent', 'scope', 'missing execution', 'artifact rejection', 'stage rejection', 'plan rejection'])(
    'returns unavailable rather than trusting %s on comparison readback', async kind => {
      await inDevelopment(async () => {
        const f = await comparisonFixture()
        await approveOutcomeWorkingDraftMeaning(f.args)
        if (kind === 'candidate') f.artifact.safeJson.metadata.developmentComparison.candidate.sections[1].content += ' changed'
        if (kind === 'review') f.artifact.generatedOutput = { ...f.review, overallStatus: 'PASS' }
        if (kind === 'parent') f.artifact.safeJson.metadata.developmentComparison.workingDraftOutputFingerprint = 'f'.repeat(64)
        if (kind === 'scope') f.artifact.customerId = ids.actor
        if (kind === 'missing execution') f.args.deps.GovernedReasoningExecution.findOne.mockReturnValue(makeQuery(null))
        if (kind === 'artifact rejection') f.args.deps.GovernedRuntimeArtifact.findOne.mockRejectedValue(new Error('unit dependency failed'))
        if (kind === 'stage rejection') f.args.deps.OutcomeQualityStageExecution.findOne.mockRejectedValue(new Error('unit dependency failed'))
        if (kind === 'plan rejection') f.args.deps.OutcomeKnowledgeCompositionPlan.findOne.mockRejectedValue(new Error('unit dependency failed'))
        expect((await f.read()).status).toBe('UNAVAILABLE')
        expect(f.args.providerAdapter).toHaveBeenCalledTimes(1)
        expect(f.args.deps.createOutcomeQualityStageExecution).not.toHaveBeenCalled()
      })
    })

  const prepareNextEdit = async f => {
    await approveOutcomeWorkingDraftMeaning(f.args)
    const first = f.artifact.safeJson.metadata.developmentComparison
    Object.assign(f.edit, { parentComparisonFingerprint: first.comparisonFingerprint, expectedParentCandidateHash: first.candidateHash,
      sectionKey: f.source.outputSnapshot.sections[1].sectionKey,
      before: 'The source descriptions may be used as attributed wording for this internal brief. Their scope and effective time remain unestablished, and repeating a source does not independently corroborate it.',
      after: 'This is an attributed source description, not independent evidence of availability or operating effectiveness.' })
    return first
  }

  test('replays the saved first candidate before a second real-shaped review and restores both literal changes', async () => {
    await inDevelopment(async () => {
      const f = await comparisonFixture(), original = JSON.stringify([f.source, f.arl, f.plan])
      const first = await prepareNextEdit(f), firstArtifact = JSON.stringify(f.artifacts[0])
      await approveOutcomeWorkingDraftMeaning(f.args)
      const loaded = await f.read(), second = f.artifact.safeJson.metadata.developmentComparison
      expect(second.contractVersion).toBe('dev-paragraph-comparison.v2')
      expect(second.parent).toEqual({ runtimeArtifactId: f.artifacts[0].runtimeArtifactId, executionId: f.executions[0].executionId,
        comparisonFingerprint: first.comparisonFingerprint, candidateHash: first.candidateHash })
      expect(loaded.status).toBe('AVAILABLE')
      expect(loaded.source).toMatchObject({ basis: 'COMPARISON', parentComparisonFingerprint: second.comparisonFingerprint,
        candidateHash: second.candidateHash, canCompare: false })
      expect(loaded.comparison.changes).toEqual([
        { sequence: 1, sectionKey: first.sectionKey, before: first.before, after: first.after },
        { sequence: 2, sectionKey: f.edit.sectionKey, before: f.edit.before, after: f.edit.after },
      ])
      expect(f.sentContext.candidate.sections[1].content).toContain(first.after)
      expect(f.sentContext.candidate.sections[1].content).not.toContain(first.before)
      expect(f.sentContext.candidate.sections[1].content).toContain(f.edit.after)
      expect(loaded.source.sections.find(row => row.sectionKey === f.edit.sectionKey).content).toBe(f.sentContext.candidate.sections[1].content)
      expect(second.candidateHash).toBe(hashOutcomeQualityStageValue(f.sentContext.candidate))
      expect(f.args.providerAdapter).toHaveBeenCalledTimes(2)
      expect(f.args.deps.createOutcomeQualityStageExecution).not.toHaveBeenCalled()
      expect(JSON.stringify(f.artifacts[0])).toBe(firstArtifact)
      expect(JSON.stringify([f.source, f.arl, f.plan])).toBe(original)
      const parentQuery = f.args.deps.GovernedRuntimeArtifact.findOne.mock.calls.find(([filter]) => filter.runtimeArtifactId === f.artifacts[0].runtimeArtifactId
        && filter['safeJson.metadata.developmentComparison.sessionId'])[0]
      expect(parentQuery).toMatchObject({ tenantId: f.plan.tenantId, customerId: f.plan.customerId, runtimeInstanceId: f.plan.runtimeInstanceId,
        executionId: f.executions[0].executionId, 'safeJson.metadata.developmentComparison.sessionId': f.args.developmentComparison.sessionId,
        'safeJson.metadata.developmentComparison.requestId': f.plan.requestId, 'safeJson.metadata.developmentComparison.planId': f.plan.planId })
    })
  })

  test.each(['parent fingerprint', 'candidate hash', 'missing parent', 'overlap', 'different original proposal', 'one missing header'])(
    'rejects a second edit with %s before another provider call', async kind => {
      await inDevelopment(async () => {
        const f = await comparisonFixture(), first = await prepareNextEdit(f)
        if (kind === 'parent fingerprint') f.edit.parentComparisonFingerprint = 'f'.repeat(64)
        if (kind === 'candidate hash') f.edit.expectedParentCandidateHash = 'f'.repeat(64)
        if (kind === 'missing parent') f.args.deps.GovernedRuntimeArtifact.findOne.mockReturnValue(makeQuery(null))
        if (kind === 'overlap') Object.assign(f.edit, { sectionKey: first.sectionKey, before: first.after })
        if (kind === 'different original proposal') { delete f.edit.parentComparisonFingerprint; delete f.edit.expectedParentCandidateHash }
        if (kind === 'one missing header') delete f.edit.expectedParentCandidateHash
        await expect(approveOutcomeWorkingDraftMeaning(f.args)).rejects.toThrow()
        expect(f.args.providerAdapter).toHaveBeenCalledTimes(1)
        expect(f.args.deps.createGovernedReasoningExecution).toHaveBeenCalledTimes(1)
        expect(f.args.deps.createOutcomeQualityStageExecution).not.toHaveBeenCalled()
      })
    })

  test('rejects a third extension while keeping both saved comparisons available', async () => {
    await inDevelopment(async () => {
      const f = await comparisonFixture(); await prepareNextEdit(f); await approveOutcomeWorkingDraftMeaning(f.args)
      const second = f.artifact.safeJson.metadata.developmentComparison
      Object.assign(f.edit, { parentComparisonFingerprint: second.comparisonFingerprint, expectedParentCandidateHash: second.candidateHash,
        before: f.edit.after, after: 'A third change is not part of this bounded comparison.' })
      await expect(approveOutcomeWorkingDraftMeaning(f.args)).rejects.toThrow()
      expect(f.args.providerAdapter).toHaveBeenCalledTimes(2)
      expect((await f.read()).comparison.changes).toHaveLength(2)
    })
  })

  const prepareReReview = async f => {
    await prepareNextEdit(f); await approveOutcomeWorkingDraftMeaning(f.args)
    const second = f.artifact.safeJson.metadata.developmentComparison
    f.args.developmentComparison.edit = { action: 'REVIEW_SAVED', dimension: 'COHERENCE',
      workingDraftStageExecutionId: f.source.stageExecutionId, expectedWorkingDraftOutputFingerprint: f.source.outputFingerprint,
      arlStageExecutionId: f.arl.stageExecutionId, expectedArlAttemptFingerprint: f.arl.attemptFingerprint,
      parentComparisonFingerprint: second.comparisonFingerprint, expectedParentCandidateHash: second.candidateHash }
    return second
  }

  test('presents exact recorded pair members without duplicating a selected quotation or upgrading an omitted member', async () => {
    const { context } = await makeArlArgs('FAIL', { relationshipPair: true })
    const ordinary = buildOutcomeArlSerializedRequest(context, { nativeCitationReconciliation: true })
    const profiled = buildOutcomeArlSerializedRequest(context, { nativeCitationReconciliation: true, relationshipScopePresentation: true })
    const ordinaryBody = JSON.parse(ordinary.serializedRequest), profiledBody = JSON.parse(profiled.serializedRequest)
    const base = JSON.parse(ordinaryBody.input), view = JSON.parse(profiledBody.input)
    expect(profiled.transportReceipt.transportVersion).toBe('arl-native-source-review.v4')
    expect(view.candidate).toEqual(base.candidate)
    expect(view.methodDocument).toEqual(base.methodDocument)
    expect(view.nativeSourceReview.citationReconciliation).toEqual(base.nativeSourceReview.citationReconciliation)
    expect(base.nativeSourceReview).not.toHaveProperty('relationshipPresentationFingerprint')
    expect(view.nativeSourceReview.relationshipPresentationFingerprint).toBe(OUTCOME_ARL_RELATIONSHIP_PRESENTATION_FINGERPRINT)
    const original = context.evidenceToMeaning.nativeSourceProposal.sourceRelationshipReviews[0]
    const presented = view.nativeSourceReview.sourceRelationshipReviews[0]
    expect(presented).toMatchObject(original)
    expect(presented.members.map(row => row.reference)).toEqual(original.evidenceReferences)
    for (const member of presented.members) {
      const assertion = context.evidenceToMeaning.nativeSourceProposal.assertions.find(row => row.evidenceReference === member.reference)
      expect(member.passageOrdinal).toBe(context.evidenceToMeaning.nativeSourceProposal.assertions.indexOf(assertion) + 1)
      if (member.sectionKeys.length) expect(member).not.toHaveProperty('exactQuote')
      else expect(member).toMatchObject({ exactQuote: assertion.exactExcerpt, sourceLabel: assertion.sourceLabel, sourceUrl: assertion.sourceUrl })
    }
    expect(presented.members.some(row => row.sectionKeys.length === 0)).toBe(true)
    expect(presented.members.some(row => row.sectionKeys.length > 0)).toBe(true)
    expect(profiledBody.instructions).toContain('must name both exact member references')
    expect(profiledBody.instructions).toContain('prescribes no Coherence outcome')
    expect(profiled.transportReceipt.payloadBytes).toBeLessThanOrEqual(159000)
    expect(() => buildOutcomeArlSerializedRequest(context, { relationshipScopePresentation: true })).toThrow()
  })

  test.each(['PASS', 'FAIL'])('separately saves an actual %s re-review of the identical two-edit candidate', async status => {
    await inDevelopment(async () => {
      const f = await comparisonFixture('PASS'), second = await prepareReReview(f)
      const prior = JSON.stringify([f.source, f.arl, f.plan, ...f.artifacts]), previous = (await f.read()).comparison
      expect((await f.read()).source.canReReview).toBe(true)
      const actualReview = { ...f.review, overallStatus: status, findings: f.review.findings.map(row => ({ ...row,
        status, requiredChange: status === 'FAIL', finding: status === 'PASS' ? 'The source attribution is coherent.' : 'Clarify the remaining meaning.' })) }
      f.args.providerAdapter.mockImplementation(async ({ providerContext, onRequestPrepared }) => {
        const transportReceipt = buildOutcomeArlSerializedRequest(providerContext).transportReceipt
        onRequestPrepared?.(transportReceipt)
        return { provider: { providerKey: 'openai', model: 'gpt-5.2', providerMode: 'LIVE_TEST', liveProvider: true },
          output: actualReview, metadata: { configurationVersion: OUTCOME_ARL_MEANING_REVIEW_PROVIDER_CONFIG_VERSION, transportReceipt } }
      })
      const result = await approveOutcomeWorkingDraftMeaning(f.args), loaded = await f.read()
      const saved = f.artifact.safeJson.metadata.developmentComparisonReview
      expect(result.comparisonOnly).toBe(true)
      expect(result.reReview.review).toEqual(actualReview)
      expect(saved).toMatchObject({ contractVersion: 'dev-saved-comparison-review.v1', classification: 'DEV_TEST_COMPARISON_REVIEW_ONLY',
        comparisonFingerprint: second.comparisonFingerprint, candidateHash: second.candidateHash, methodFingerprint: second.methodFingerprint,
        transportVersion: 'arl-native-source-review.v3' })
      expect(saved).not.toHaveProperty('candidate')
      expect(saved.reviewFingerprint).not.toBe(second.comparisonFingerprint)
      expect(f.artifact.safeJson.metadata).not.toHaveProperty('developmentComparison')
      expect(f.sentContext.candidate).toEqual(second.candidate)
      expect(hashOutcomeQualityStageValue(f.sentContext.candidate)).toBe(second.candidateHash)
      expect(f.executions[2].idempotencyKey).toMatch(/^DEV_ARL_COMPARISON_REVIEW:/)
      expect(f.executions[2].idempotencyKey).not.toBe(f.executions[1].idempotencyKey)
      expect(loaded.source).toMatchObject({ canCompare: false, canReReview: true, reviewTransportVersion: 'arl-native-source-review.v4', candidateHash: second.candidateHash,
        parentComparisonFingerprint: second.comparisonFingerprint })
      expect(loaded.comparison).toEqual(previous)
      expect(loaded.comparison.review.overallStatus).toBe('PASS')
      expect(loaded.reReview).toMatchObject({ status: 'AVAILABLE', reviewFingerprint: saved.reviewFingerprint,
        comparisonFingerprint: second.comparisonFingerprint, candidateHash: second.candidateHash,
        transportVersion: 'arl-native-source-review.v3', review: actualReview })
      expect(loaded.comparison.changes).toHaveLength(2)
      expect(JSON.stringify([f.source, f.arl, f.plan, ...f.artifacts.slice(0, 2)])).toBe(prior)
      expect(f.args.providerAdapter).toHaveBeenCalledTimes(3)
      expect(f.args.deps.createOutcomeQualityStageExecution).not.toHaveBeenCalled()
    })
  })

  test.each(['comparison fingerprint', 'candidate hash', 'original WD', 'original ARL', 'first comparison', 'missing second'])(
    'rejects re-review with stale %s before provider dispatch', async kind => {
      await inDevelopment(async () => {
        const f = await comparisonFixture(); await prepareReReview(f)
        const edit = f.args.developmentComparison.edit
        if (kind === 'comparison fingerprint') edit.parentComparisonFingerprint = 'f'.repeat(64)
        if (kind === 'candidate hash') edit.expectedParentCandidateHash = 'f'.repeat(64)
        if (kind === 'original WD') edit.expectedWorkingDraftOutputFingerprint = 'f'.repeat(64)
        if (kind === 'original ARL') edit.expectedArlAttemptFingerprint = 'f'.repeat(64)
        if (kind === 'first comparison') f.artifacts.pop()
        if (kind === 'missing second') f.args.deps.GovernedRuntimeArtifact.findOne.mockReturnValue(makeQuery(null))
        await expect(approveOutcomeWorkingDraftMeaning(f.args)).rejects.toThrow()
        expect(f.args.providerAdapter).toHaveBeenCalledTimes(2)
        expect(f.args.deps.createOutcomeQualityStageExecution).not.toHaveBeenCalled()
      })
    })

  test('saves one distinct v4 reconciliation review and restores the immutable v3 result alongside it', async () => {
    await inDevelopment(async () => {
      const f = await comparisonFixture(); await prepareReReview(f); await approveOutcomeWorkingDraftMeaning(f.args)
      const prior = JSON.stringify([f.source, f.arl, f.plan, ...f.artifacts]), old = await f.read()
      const v3 = old.reReview
      expect(v3.transportVersion).toBe('arl-native-source-review.v3')
      expect(old.source).toMatchObject({ canReReview: true, reviewTransportVersion: 'arl-native-source-review.v4' })
      await approveOutcomeWorkingDraftMeaning(f.args)
      const loaded = await f.read(), receipt = f.artifact.safeJson.metadata.developmentComparisonReview
      expect(receipt.transportVersion).toBe('arl-native-source-review.v4')
      expect(receipt.reviewFingerprint).not.toBe(v3.reviewFingerprint)
      expect(receipt.previousReview).toEqual({ runtimeArtifactId: f.artifacts[2].runtimeArtifactId,
        executionId: f.executions[2].executionId, reviewFingerprint: v3.reviewFingerprint })
      expect(f.args.providerAdapter.mock.calls[3][0].nativeCitationReconciliation).toBe(true)
      expect(hashOutcomeQualityStageValue(f.sentContext.candidate)).toBe(v3.candidateHash)
      expect(loaded.comparison).toEqual(old.comparison)
      expect(loaded.reReview).toMatchObject({ status: 'AVAILABLE', transportVersion: 'arl-native-source-review.v4',
        candidateHash: v3.candidateHash, comparisonFingerprint: v3.comparisonFingerprint, review: f.review })
      const { previousReviews: _emptyHistory, ...priorReview } = v3
      expect(loaded.reReview.previousReviews).toEqual([priorReview])
      expect(loaded.source).toMatchObject({ canReReview: true, canCompare: false, reviewTransportVersion: 'arl-native-source-review.v4',
        reviewPresentationFingerprint: OUTCOME_ARL_RELATIONSHIP_PRESENTATION_FINGERPRINT })
      expect(f.executions[3].idempotencyKey).not.toBe(f.executions[2].idempotencyKey)
      expect(JSON.stringify([f.source, f.arl, f.plan, ...f.artifacts.slice(0, 3)])).toBe(prior)
      expect(f.args.deps.createOutcomeQualityStageExecution).not.toHaveBeenCalled()
    })
  })

  test.each(['missing v3', 'tampered v3', 'missing v3 execution', 'malformed prior link'])(
    'returns v4 unavailable instead of hiding %s', async kind => {
      await inDevelopment(async () => {
        const f = await comparisonFixture(); await prepareReReview(f); await approveOutcomeWorkingDraftMeaning(f.args)
        await approveOutcomeWorkingDraftMeaning(f.args)
        if (kind === 'missing v3') f.artifacts.splice(2, 1)
        if (kind === 'tampered v3') f.artifacts[2].safeJson.metadata.developmentComparisonReview.methodFingerprint = 'f'.repeat(64)
        if (kind === 'missing v3 execution') f.executions.splice(2, 1)
        if (kind === 'malformed prior link') delete f.artifact.safeJson.metadata.developmentComparisonReview.previousReview.executionId
        const loaded = await f.read()
        expect(loaded.status).toBe('AVAILABLE')
        expect(loaded.comparison.changes).toHaveLength(2)
        expect(loaded.reReview.status).toBe('UNAVAILABLE')
        expect(loaded.source.canReReview).toBe(false)
        expect(f.args.providerAdapter).toHaveBeenCalledTimes(4)
        expect(f.args.deps.createOutcomeQualityStageExecution).not.toHaveBeenCalled()
      })
    })

  test('persists one fixed pair-scope presentation review while retaining original v3/v4 and both edits', async () => {
    await inDevelopment(async () => {
      const f = await comparisonFixture(); await prepareReReview(f); await approveOutcomeWorkingDraftMeaning(f.args); await approveOutcomeWorkingDraftMeaning(f.args)
      const prior = JSON.stringify([f.source, f.arl, f.plan, ...f.artifacts]), old = await f.read()
      expect(old.reReview.presentationFingerprint).toBeNull()
      expect(old.source.reviewPresentationFingerprint).toBe(OUTCOME_ARL_RELATIONSHIP_PRESENTATION_FINGERPRINT)
      await approveOutcomeWorkingDraftMeaning(f.args)
      const loaded = await f.read(), receipt = f.artifact.safeJson.metadata.developmentComparisonReview
      expect(receipt).toMatchObject({ contractVersion: 'dev-saved-comparison-review.v2', transportVersion: 'arl-native-source-review.v4',
        presentationFingerprint: OUTCOME_ARL_RELATIONSHIP_PRESENTATION_FINGERPRINT, candidateHash: old.reReview.candidateHash,
        methodFingerprint: f.artifacts[3].safeJson.metadata.developmentComparisonReview.methodFingerprint })
      expect(receipt.previousReview).toEqual({ runtimeArtifactId: f.artifacts[3].runtimeArtifactId,
        executionId: f.executions[3].executionId, reviewFingerprint: old.reReview.reviewFingerprint })
      expect(f.args.providerAdapter.mock.calls[4][0]).toMatchObject({ nativeCitationReconciliation: true, relationshipScopePresentation: true })
      expect(f.executions[4].idempotencyKey).not.toBe(f.executions[3].idempotencyKey)
      expect(loaded.source.canReReview).toBe(false)
      expect(loaded.reReview).toMatchObject({ presentationFingerprint: OUTCOME_ARL_RELATIONSHIP_PRESENTATION_FINGERPRINT,
        candidateHash: old.reReview.candidateHash, comparisonFingerprint: old.reReview.comparisonFingerprint, review: f.review })
      expect(loaded.reReview.previousReviews.map(row => row.reviewFingerprint)).toEqual([old.reReview.previousReviews[0].reviewFingerprint, old.reReview.reviewFingerprint])
      expect(loaded.reReview.previousReviews.every(row => row.presentationFingerprint === null)).toBe(true)
      expect(loaded.comparison).toEqual(old.comparison)
      expect(JSON.stringify([f.source, f.arl, f.plan, ...f.artifacts.slice(0, 4)])).toBe(prior)
      expect(hashOutcomeQualityStageValue(f.sentContext.candidate)).toBe(old.source.candidateHash)
      expect(f.args.deps.createOutcomeQualityStageExecution).not.toHaveBeenCalled()
    })
  })

  test.each(['missing original4', 'changed original4', 'wrong presentation', 'missing execution'])(
    'returns pair-scope review unavailable with %s', async kind => {
      await inDevelopment(async () => {
        const f = await comparisonFixture(); await prepareReReview(f); await approveOutcomeWorkingDraftMeaning(f.args)
        await approveOutcomeWorkingDraftMeaning(f.args); await approveOutcomeWorkingDraftMeaning(f.args)
        if (kind === 'missing original4') f.artifacts.splice(3, 1)
        if (kind === 'changed original4') f.artifacts[3].safeJson.metadata.developmentComparisonReview.methodFingerprint = 'f'.repeat(64)
        if (kind === 'wrong presentation') f.artifact.safeJson.metadata.developmentComparisonReview.presentationFingerprint = 'f'.repeat(64)
        if (kind === 'missing execution') f.executions.pop()
        const loaded = await f.read()
        expect(loaded.comparison.changes).toHaveLength(2)
        expect(loaded.reReview.status).toBe('UNAVAILABLE')
        expect(loaded.source.canReReview).toBe(false)
        expect(f.args.providerAdapter).toHaveBeenCalledTimes(5)
        expect(f.args.deps.createOutcomeQualityStageExecution).not.toHaveBeenCalled()
      })
    })

  const thirdBefore = 'Interpretation for ELT: The timing is “a later date”; the retained wording does not independently verify delivery readiness.'
  const prepareThirdEdit = async f => {
    await prepareReReview(f); await approveOutcomeWorkingDraftMeaning(f.args)
    await approveOutcomeWorkingDraftMeaning(f.args); await approveOutcomeWorkingDraftMeaning(f.args)
    const loaded = await f.read(), source = loaded.source
    f.args.developmentComparison.edit = { action: 'COMPARE_COHERENCE_PARAGRAPH', dimension: 'COHERENCE',
      workingDraftStageExecutionId: source.workingDraftStageExecutionId, expectedWorkingDraftOutputFingerprint: source.workingDraftOutputFingerprint,
      arlStageExecutionId: source.arlStageExecutionId, expectedArlAttemptFingerprint: source.arlAttemptFingerprint,
      parentComparisonFingerprint: source.parentComparisonFingerprint, expectedParentCandidateHash: source.candidateHash,
      expectedReviewFingerprint: source.expectedReviewFingerprint, sectionKey: f.source.outputSnapshot.sections[1].sectionKey,
      before: thirdBefore, after: 'Interpretation for ELT: The source states this timing. The retained evidence does not independently verify that schedule or delivery readiness.' }
    return loaded
  }

  test('saves a terminal third interpretation comparison with both edits and every prior result unchanged', async () => {
    await inDevelopment(async () => {
      const f = await comparisonFixture(), basis = await prepareThirdEdit(f), old = JSON.stringify([f.source, f.arl, f.plan, ...f.artifacts])
      expect(basis.source).toMatchObject({ canCompare: true, comparisonDimension: 'COHERENCE', comparisonAction: 'COMPARE_COHERENCE_PARAGRAPH',
        expectedReviewFingerprint: basis.reReview.reviewFingerprint })
      const fullQuote = f.source.outputSnapshot.sections[1].content.split('\n\n')[1]
      await approveOutcomeWorkingDraftMeaning(f.args)
      const loaded = await f.read(), receipt = f.artifact.safeJson.metadata.developmentComparison
      expect(receipt).toMatchObject({ contractVersion: 'dev-paragraph-comparison.v3', dimension: 'COHERENCE',
        parent: { comparisonFingerprint: basis.comparison.comparisonFingerprint, candidateHash: basis.source.candidateHash },
        reviewBasis: { reviewFingerprint: basis.reReview.reviewFingerprint, presentationFingerprint: basis.reReview.presentationFingerprint } })
      expect(f.args.providerAdapter.mock.calls[5][0]).toMatchObject({ nativeCitationReconciliation: true, relationshipScopePresentation: true })
      expect(loaded.status).toBe('AVAILABLE')
      expect(loaded.comparison.changes).toHaveLength(3)
      expect(loaded.comparison.changes.slice(0, 2)).toEqual(basis.comparison.changes)
      expect(loaded.comparison.basis).toEqual({ comparisonFingerprint: basis.comparison.comparisonFingerprint,
        candidateHash: basis.source.candidateHash, reviewFingerprint: basis.reReview.reviewFingerprint })
      expect(loaded.comparison.previousComparisons).toHaveLength(2)
      expect(loaded.comparison.previousComparisons[1]).toEqual(basis.comparison)
      expect(loaded.reReview).toEqual(basis.reReview)
      expect(loaded.reReview.comparisonFingerprint).not.toBe(loaded.comparison.comparisonFingerprint)
      expect(loaded.source).toMatchObject({ canCompare: true, canReReview: false, comparisonAction: 'COMPARE_REVIEW_PARAGRAPH', comparisonDimension: 'OVERALL',
        comparisonBasis: 'CURRENT_COMPARISON', expectedReviewFingerprint: loaded.comparison.reviewFingerprint, candidateHash: receipt.candidateHash })
      const current = loaded.source.sections.find(row => row.sectionKey === f.args.developmentComparison.edit.sectionKey).content
      expect(current).toContain(fullQuote)
      expect(current).toContain(f.args.developmentComparison.edit.after)
      expect(current).not.toContain(thirdBefore)
      expect(JSON.stringify([f.source, f.arl, f.plan, ...f.artifacts.slice(0, 5)])).toBe(old)
      expect(f.args.deps.createOutcomeQualityStageExecution).not.toHaveBeenCalled()
      await expect(approveOutcomeWorkingDraftMeaning(f.args)).rejects.toThrow()
      expect(f.args.providerAdapter).toHaveBeenCalledTimes(6)
    })
  })

  test.each(['stale review', 'stale candidate', 'first edit', 'second edit', 'full quote', 'not interpretation', 'foreign replacement quote'])(
    'rejects invalid third %s before a new review', async kind => {
      await inDevelopment(async () => {
        const f = await comparisonFixture(), basis = await prepareThirdEdit(f), edit = f.args.developmentComparison.edit
        if (kind === 'stale review') edit.expectedReviewFingerprint = 'f'.repeat(64)
        if (kind === 'stale candidate') edit.expectedParentCandidateHash = 'f'.repeat(64)
        if (kind === 'first edit') edit.before = basis.comparison.changes[0].after
        if (kind === 'second edit') edit.before = basis.comparison.changes[1].after
        if (kind === 'full quote') edit.before = f.source.outputSnapshot.sections[1].content.split('\n\n')[1]
        if (kind === 'not interpretation') edit.before = 'The timing is “a later date”'
        if (kind === 'foreign replacement quote') edit.after = 'From another source: “Not admitted in this section.”'
        await expect(approveOutcomeWorkingDraftMeaning(f.args)).rejects.toThrow()
        expect(f.args.providerAdapter).toHaveBeenCalledTimes(5)
        expect(f.args.deps.createOutcomeQualityStageExecution).not.toHaveBeenCalled()
      })
    })

  test('keeps first-comparison quoted-before rejection unchanged', async () => {
    await inDevelopment(async () => {
      const f = await comparisonFixture(); f.edit.before = thirdBefore
      await expect(approveOutcomeWorkingDraftMeaning(f.args)).rejects.toThrow()
      expect(f.args.providerAdapter).not.toHaveBeenCalled()
    })
  })

  test.each(['parent comparison', 'scoped review', 'third body', 'missing execution'])(
    'does not trust third readback with altered %s', async kind => {
      await inDevelopment(async () => {
        const f = await comparisonFixture(); await prepareThirdEdit(f); await approveOutcomeWorkingDraftMeaning(f.args)
        if (kind === 'parent comparison') f.artifacts[1].safeJson.metadata.developmentComparison.candidateHash = 'f'.repeat(64)
        if (kind === 'scoped review') f.artifacts[4].safeJson.metadata.developmentComparisonReview.methodFingerprint = 'f'.repeat(64)
        if (kind === 'third body') f.artifact.safeJson.metadata.developmentComparison.candidate.sections[1].content += ' changed'
        if (kind === 'missing execution') f.executions.pop()
        expect((await f.read()).status).toBe('UNAVAILABLE')
        expect(f.args.providerAdapter).toHaveBeenCalledTimes(6)
        expect(f.args.deps.createOutcomeQualityStageExecution).not.toHaveBeenCalled()
      })
    })

  const prepareCurrentRevision = async f => {
    await prepareThirdEdit(f); await approveOutcomeWorkingDraftMeaning(f.args)
    return f.read()
  }
  const setRevisionEdit = (f, loaded, before, after) => {
    Object.assign(f.args.developmentComparison.edit, { parentComparisonFingerprint: loaded.source.parentComparisonFingerprint,
      expectedParentCandidateHash: loaded.source.candidateHash, expectedReviewFingerprint: loaded.source.expectedReviewFingerprint, before, after })
  }

  test('reuses Coherence revisions and offers the separate overall action after Coherence PASS with both targets FAIL', async () => {
    await inDevelopment(async () => {
      const f = await comparisonFixture(), third = await prepareCurrentRevision(f)
      const old = JSON.stringify([f.source, f.arl, f.plan, ...f.artifacts])
      const thirdAfter = f.args.developmentComparison.edit.after
      const fourthAfter = 'Interpretation for ELT: The retained source gives this timing; no independent implementation conclusion follows.'
      setRevisionEdit(f, third, thirdAfter, fourthAfter)
      await approveOutcomeWorkingDraftMeaning(f.args)
      const fourth = await f.read()
      expect(f.artifact.safeJson.metadata.developmentComparison).toMatchObject({ contractVersion: 'dev-paragraph-comparison.v4', revisionNumber: 4 })
      expect(fourth.source).toMatchObject({ comparisonBasis: 'CURRENT_COMPARISON', canCompare: true,
        expectedReviewFingerprint: fourth.comparison.reviewFingerprint, revisionNumber: 4 })
      expect(fourth.comparison.reviewFingerprint).not.toBe(third.comparison.reviewFingerprint)
      expect(fourth.comparison.previousComparisons).toHaveLength(3)
      expect(fourth.comparisonHistory).toMatchObject({ status: 'COMPLETE', count: 4, validationLimit: 32,
        reviewAnchor: { comparisonFingerprint: third.reReview.comparisonFingerprint, candidateHash: third.reReview.candidateHash,
          reviewFingerprint: third.reReview.reviewFingerprint } })
      expect(fourth.reReview).toEqual(third.reReview)
      const beforeFifth = JSON.stringify(f.artifacts[6])
      setRevisionEdit(f, fourth, fourthAfter, 'Interpretation for ELT: This is attributed wording; the retained evidence leaves its effective time unresolved.')
      const pass = { ...f.review, findings: f.review.findings.map(row => row.dimension === 'COHERENCE'
        ? { ...row, status: 'PASS', requiredChange: false, finding: 'The attributed interpretation is coherent.' } : { ...row }) }
      f.args.providerAdapter.mockImplementationOnce(async ({ providerContext, onRequestPrepared, ...profile }) => {
        const transportReceipt = buildOutcomeArlSerializedRequest(providerContext, profile).transportReceipt
        onRequestPrepared?.(transportReceipt)
        return { provider: { providerKey: 'openai', model: 'gpt-5.2', providerMode: 'LIVE_TEST', liveProvider: true },
          output: pass, metadata: { configurationVersion: OUTCOME_ARL_MEANING_REVIEW_PROVIDER_CONFIG_VERSION, transportReceipt } }
      })
      await approveOutcomeWorkingDraftMeaning(f.args)
      const fifth = await f.read()
      expect(fifth.comparison.changes).toHaveLength(5)
      expect(fifth.comparison.previousComparisons).toHaveLength(4)
      expect(fifth.comparison.previousComparisons.every(row => row.previousComparisons.length === 0)).toBe(true)
      expect(fifth.comparison.review.overallStatus).toBe('FAIL')
      expect(fifth.comparison.review.findings.find(row => row.dimension === 'COHERENCE').status).toBe('PASS')
      expect(fifth.source).toMatchObject({ canCompare: true, comparisonAvailabilityReason: null, revisionNumber: 5,
        comparisonAction: 'COMPARE_REVIEW_PARAGRAPH', comparisonDimension: 'OVERALL', targetDimensions: ['ANALYTICAL_STRENGTH', 'PRIORITISATION', 'EVIDENCE_USE', 'DECISION_USEFULNESS'] })
      expect(fifth.comparisonHistory.count).toBe(5)
      expect(f.executions[6].idempotencyKey).toBe(`DEV_ARL_COMPARISON_SUCCESSOR:${f.args.developmentComparison.sessionId}:${third.comparison.comparisonFingerprint}`)
      expect(f.executions[7].idempotencyKey).not.toBe(f.executions[6].idempotencyKey)
      const content = fifth.source.sections.find(row => row.sectionKey === f.args.developmentComparison.edit.sectionKey).content
      for (const change of third.comparison.changes.slice(0, 2)) expect(content).toContain(change.after)
      expect(content).not.toContain(fourthAfter)
      expect(JSON.stringify([f.source, f.arl, f.plan, ...f.artifacts.slice(0, 6)])).toBe(old)
      expect(JSON.stringify(f.artifacts[6])).toBe(beforeFifth)
      expect(f.args.deps.createOutcomeQualityStageExecution).not.toHaveBeenCalled()
      const [filter, projection] = f.args.deps.GovernedRuntimeArtifact.find.mock.calls.at(-1)
      expect(filter).toMatchObject({ tenantId: f.plan.tenantId, customerId: f.plan.customerId, runtimeInstanceId: f.plan.runtimeInstanceId })
      expect(projection).not.toHaveProperty('generatedOutput')
      await expect(approveOutcomeWorkingDraftMeaning(f.args)).rejects.toThrow()
      expect(f.args.providerAdapter).toHaveBeenCalledTimes(8)
    })
  })

  test.each(['stale review', 'protected first edit', 'source quote'])(
    'rejects reusable %s before provider dispatch', async kind => {
      await inDevelopment(async () => {
        const f = await comparisonFixture(), current = await prepareCurrentRevision(f), oldAfter = f.args.developmentComparison.edit.after
        setRevisionEdit(f, current, oldAfter, 'Interpretation for ELT: A revised attributed statement.')
        if (kind === 'stale review') f.args.developmentComparison.edit.expectedReviewFingerprint = current.reReview.reviewFingerprint
        if (kind === 'protected first edit') f.args.developmentComparison.edit.before = current.comparison.changes[0].after
        if (kind === 'source quote') f.args.developmentComparison.edit.before = f.source.outputSnapshot.sections[1].content.split('\n\n')[1]
        await expect(approveOutcomeWorkingDraftMeaning(f.args)).rejects.toThrow()
        expect(f.args.providerAdapter).toHaveBeenCalledTimes(6)
      })
    })

  test.each([plainAuthoringBullet, plainAuthoringParagraph])('allows plain authored paragraph without an Interpretation prefix: %s', async before => {
    await inDevelopment(async () => {
      const f = await comparisonFixture(), current = await prepareCurrentRevision(f)
      const immutable = JSON.stringify([f.source, f.arl, f.plan, ...f.artifacts])
      const after = '- Further accepted evidence would be needed for those stronger conclusions.'
      setRevisionEdit(f, current, before, after)
      await approveOutcomeWorkingDraftMeaning(f.args)
      const loaded = await f.read(), section = loaded.source.sections.find(row => row.sectionKey === f.args.developmentComparison.edit.sectionKey)
      expect(loaded.status).toBe('AVAILABLE')
      expect(section.content).toContain(after)
      expect(section.content).not.toContain(before)
      expect(loaded.comparison.changes.at(-1)).toMatchObject({ before, after })
      expect(JSON.stringify([f.source, f.arl, f.plan, ...f.artifacts.slice(0, 6)])).toBe(immutable)
      for (const change of current.comparison.changes.slice(0, 2)) expect(section.content).toContain(change.after)
      expect(section.content).toContain(f.source.outputSnapshot.sections[1].content.split('\n\n')[1])
      expect(f.args.deps.createOutcomeQualityStageExecution).not.toHaveBeenCalled()
    })
  })

  test.each(['curly prose', 'blockquote', 'From attribution', 'Excerpt attribution', 'footer', 'role prefix'])(
    'keeps protected %s outside plain authored admission', async kind => {
      await inDevelopment(async () => {
        const f = await comparisonFixture(), current = await prepareCurrentRevision(f), body = current.source.sections[0].content
        const before = kind === 'curly prose' ? plainCurlyParagraph : kind === 'blockquote' ? protectedBlockquote
          : kind === 'From attribution' ? protectedAttribution : kind === 'Excerpt attribution' ? protectedExcerptAttribution
            : kind === 'footer' ? body.slice(body.indexOf('Captured source citations (')) : 'Source-grounded interpretation (not independently verified):'
        setRevisionEdit(f, current, before, 'A replacement is forbidden for this protected region.')
        await expect(approveOutcomeWorkingDraftMeaning(f.args)).rejects.toThrow()
        expect(f.args.providerAdapter).toHaveBeenCalledTimes(6)
        expect(f.args.deps.createOutcomeQualityStageExecution).not.toHaveBeenCalled()
      })
    })

  test.each(['ambiguous siblings', 'dependency rejection', 'cycle', 'skipped revision', 'depth budget', 'byte budget', 'time budget'])(
    'marks reusable history unavailable for %s without hidden branching', async kind => {
      await inDevelopment(async () => {
        const f = await comparisonFixture(), current = await prepareCurrentRevision(f)
        setRevisionEdit(f, current, f.args.developmentComparison.edit.after, 'Interpretation for ELT: A revised attributed statement.')
        await approveOutcomeWorkingDraftMeaning(f.args)
        if (kind === 'ambiguous siblings') f.artifacts.push({ ...f.artifact, runtimeArtifactId: 'grr_art_11111111-1111-4111-8111-111111111111' })
        if (kind === 'dependency rejection') f.args.deps.GovernedRuntimeArtifact.find.mockRejectedValue(new Error('unit history unavailable'))
        if (kind === 'cycle') f.artifact.safeJson.metadata.developmentComparison.parent.runtimeArtifactId = f.artifact.runtimeArtifactId
        if (kind === 'skipped revision') f.artifact.safeJson.metadata.developmentComparison.revisionNumber = 7
        if (kind === 'depth budget') f.artifact.safeJson.metadata.developmentComparison.revisionNumber = 33
        if (kind === 'byte budget') f.artifact.safeJson.metadata.developmentComparison.candidate.sections[1].content += 'x'.repeat(5 * 1024 * 1024)
        let clock
        if (kind === 'time budget') { let tick = 0; clock = jest.spyOn(Date, 'now').mockImplementation(() => { tick += 16001; return tick }) }
        let loaded
        try { loaded = await f.read() } finally { clock?.mockRestore() }
        expect(loaded.status).toBe('UNAVAILABLE')
        expect(loaded.source?.canCompare).not.toBe(true)
        expect(loaded.comparisonHistory.status).toBe('UNAVAILABLE')
        if (kind === 'ambiguous siblings') expect(loaded.comparisonHistory.reason).toBe('AMBIGUOUS_HISTORY')
        if (kind.endsWith('budget')) expect(loaded.comparisonHistory.reason).toBe('TECHNICAL_LIMIT')
        expect(f.args.providerAdapter).toHaveBeenCalledTimes(7)
        expect(f.args.deps.createOutcomeQualityStageExecution).not.toHaveBeenCalled()
      })
    })

  const prepareBaselineFixture = async (originalReview = null) => {
    const f = await comparisonFixture(), third = await prepareCurrentRevision(f)
    setRevisionEdit(f, third, f.args.developmentComparison.edit.after, 'Interpretation for ELT: The source presents this timing without independent implementation verification.')
    if (originalReview) f.args.providerAdapter = realBaselineAdapter(originalReview).adapter
    await approveOutcomeWorkingDraftMeaning(f.args)
    const current = await f.read()
    f.args.developmentComparison.edit = { action: 'REPEAT_SAVED_BASELINE',
      workingDraftStageExecutionId: current.source.workingDraftStageExecutionId, expectedWorkingDraftOutputFingerprint: current.source.workingDraftOutputFingerprint,
      arlStageExecutionId: current.source.arlStageExecutionId, expectedArlAttemptFingerprint: current.source.arlAttemptFingerprint,
      parentComparisonFingerprint: current.source.parentComparisonFingerprint, expectedParentCandidateHash: current.source.candidateHash,
      expectedReviewFingerprint: current.comparison.reviewFingerprint }
    return { f, current }
  }
  const realBaselineAdapter = review => {
    const fetchImpl = jest.fn(async () => ({ ok: true, status: 200, headers: { get: () => 'unit-http-baseline' },
      json: async () => ({ id: 'resp_unit_baseline_repeat', status: 'completed', model: 'gpt-5.2',
        output: [{ type: 'message', content: [{ type: 'output_text', text: JSON.stringify(review) }] }] }) }))
    const adapter = createOpenAiOutcomeArlMeaningReviewProviderAdapter({ apiKey: 'unit-only', providerKey: 'openai', model: 'gpt-5.2',
      maxRetries: 0, timeoutMs: 60000, completionTimeoutMs: 300000, maxOutputTokens: 4000, pollIntervalMs: 1000, fetchImpl })
    return { adapter, fetchImpl }
  }

  it('rejects a revised Prioritisation review of a different saved revision before provider dispatch', async () => {
    const { f } = await prepareBaselineFixture()
    const provider = realBaselineAdapter(f.review)
    f.args.providerAdapter = provider.adapter
    f.args.developmentComparison.edit.action = 'REVIEW_SAVED_PRIORITY'
    await expect(approveOutcomeWorkingDraftMeaning(f.args)).rejects.toThrow('The exact saved baseline is unavailable or stale.')
    expect(provider.fetchImpl).not.toHaveBeenCalled()
  })

  const prepareOverallFixture = async (failures = ['ANALYTICAL_STRENGTH', 'PRIORITISATION', 'EVIDENCE_USE', 'DECISION_USEFULNESS']) => {
    const base = await makeArlArgs(), originalReview = { ...base.review, overallStatus: failures.length ? 'FAIL' : 'PASS', findings: base.review.findings.map(row => failures.includes(row.dimension)
      ? { ...row } : { ...row, status: 'PASS', requiredChange: false, finding: 'This meaning dimension is supported.' }) }
    originalReview.findings.reverse()
    const { f, current } = await prepareBaselineFixture(originalReview)
    const repeated = realBaselineAdapter(f.review); f.args.providerAdapter = repeated.adapter
    await approveOutcomeWorkingDraftMeaning(f.args)
    const loaded = await f.read(), next = realBaselineAdapter(f.review)
    f.args.providerAdapter = next.adapter
    f.args.developmentComparison.edit = { action: 'COMPARE_REVIEW_PARAGRAPH', dimension: 'OVERALL', targetDimensions: loaded.source.targetDimensions,
      workingDraftStageExecutionId: loaded.source.workingDraftStageExecutionId, expectedWorkingDraftOutputFingerprint: loaded.source.workingDraftOutputFingerprint,
      arlStageExecutionId: loaded.source.arlStageExecutionId, expectedArlAttemptFingerprint: loaded.source.arlAttemptFingerprint,
      parentComparisonFingerprint: loaded.source.parentComparisonFingerprint, expectedParentCandidateHash: loaded.source.candidateHash,
      expectedReviewFingerprint: loaded.comparison.reviewFingerprint, sectionKey: f.edit.sectionKey, before: useNowParagraph, after: useNowReplacement }
    return { f, current, loaded, next }
  }

  test('saves an overall successor from the original review and retains both baseline outcomes on their original candidate', async () => {
    await inDevelopment(async () => {
      const { f, loaded, next } = await prepareOverallFixture(), original = JSON.stringify([f.source, f.arl, f.plan, ...f.artifacts])
      expect(loaded.source).toMatchObject({ canCompare: true, comparisonAction: 'COMPARE_REVIEW_PARAGRAPH', comparisonDimension: 'OVERALL',
        comparisonBasis: 'CURRENT_COMPARISON', targetDimensions: ['ANALYTICAL_STRENGTH', 'PRIORITISATION', 'EVIDENCE_USE', 'DECISION_USEFULNESS'], expectedReviewFingerprint: loaded.comparison.reviewFingerprint })
      expect(loaded.comparison.review.findings.find(row => row.dimension === 'COHERENCE').status).toBe('PASS')
      expect(loaded.baselineRepeat.repeat.review.findings.find(row => row.dimension === 'COHERENCE').status).toBe('FAIL')
      await approveOutcomeWorkingDraftMeaning(f.args)
      const successor = await f.read(), receipt = f.artifact.safeJson.metadata.developmentComparison
      expect(next.fetchImpl).toHaveBeenCalledTimes(1)
      expect(receipt).toMatchObject({ contractVersion: 'dev-paragraph-comparison.v6', action: 'COMPARE_REVIEW_PARAGRAPH', dimension: 'OVERALL',
        targetDimensions: loaded.source.targetDimensions, revisionNumber: 5,
        reviewBasis: { reviewFingerprint: loaded.comparison.reviewFingerprint } })
      expect(successor.status).toBe('AVAILABLE')
      expect(successor.comparison.changes).toHaveLength(5)
      expect(successor.comparison.previousComparisons.at(-1)).toMatchObject({ comparisonFingerprint: loaded.comparison.comparisonFingerprint, review: loaded.comparison.review })
      expect(successor.baselineRepeat).toEqual({ ...loaded.baselineRepeat, canRepeat: false })
      expect(successor.source.sections[0].content).toContain(useNowReplacement)
      expect(successor.source.sections[0].content).toContain(plainAuthoringBullet)
      const expectedCandidate = structuredClone(loaded.source.sections)
      expectedCandidate[0].content = expectedCandidate[0].content.replace(useNowParagraph, useNowReplacement)
      expect(successor.source.sections).toEqual(expectedCandidate)
      expect(JSON.stringify([f.source, f.arl, f.plan, ...f.artifacts.slice(0, -1)])).toBe(original)
      expect(f.args.deps.createOutcomeQualityStageExecution).not.toHaveBeenCalled()
      Object.assign(f.args.developmentComparison.edit, { parentComparisonFingerprint: successor.source.parentComparisonFingerprint,
        expectedParentCandidateHash: successor.source.candidateHash, expectedReviewFingerprint: successor.comparison.reviewFingerprint,
        targetDimensions: successor.source.targetDimensions,
        before: useNowReplacement, after: useNowReplacement.replace('The retained passages do not answer those questions.', 'Those commercial questions remain unanswered by the retained passages.') })
      await approveOutcomeWorkingDraftMeaning(f.args)
      const nextLoaded = await f.read()
      expect(nextLoaded.comparison.changes).toHaveLength(6)
      expect(nextLoaded.baselineRepeat).toEqual(successor.baselineRepeat)
    })
  })

  test.each(['stale parent', 'stale hash', 'repeat as review', 'missing targets', 'reversed targets', 'duplicate targets', 'subset', 'extra passed target', 'target passed', 'overall passed'])(
    'rejects overall successor %s before dispatch', async kind => {
      await inDevelopment(async () => {
        const { f, loaded, next } = await prepareOverallFixture(), edit = f.args.developmentComparison.edit
        if (kind === 'stale parent') edit.parentComparisonFingerprint = 'f'.repeat(64)
        if (kind === 'stale hash') edit.expectedParentCandidateHash = 'f'.repeat(64)
        if (kind === 'repeat as review') edit.expectedReviewFingerprint = loaded.baselineRepeat.repeat.repeatFingerprint
        if (kind === 'missing targets') delete edit.targetDimensions
        if (kind === 'reversed targets') edit.targetDimensions.reverse()
        if (kind === 'duplicate targets') edit.targetDimensions = ['PRIORITISATION', 'PRIORITISATION']
        if (kind === 'subset') edit.targetDimensions = ['PRIORITISATION', 'DECISION_USEFULNESS']
        if (kind === 'extra passed target') edit.targetDimensions = ['ANALYTICAL_STRENGTH', 'COHERENCE', 'PRIORITISATION', 'EVIDENCE_USE', 'DECISION_USEFULNESS']
        if (kind === 'target passed' || kind === 'overall passed') {
          const artifact = f.artifacts.find(row => row.safeJson.metadata.developmentComparison?.comparisonFingerprint === loaded.comparison.comparisonFingerprint)
          if (kind === 'target passed') Object.assign(artifact.generatedOutput.findings.find(row => row.dimension === 'PRIORITISATION'), { status: 'PASS', requiredChange: false })
          else { artifact.generatedOutput.overallStatus = 'PASS'; artifact.generatedOutput.findings.forEach(row => Object.assign(row, { status: 'PASS', requiredChange: false })) }
          artifact.safeJson.metadata.developmentComparison.reviewHash = hashOutcomeQualityStageValue(artifact.generatedOutput)
          edit.expectedReviewFingerprint = hashOutcomeQualityStageValue({ comparisonFingerprint: loaded.comparison.comparisonFingerprint,
            candidateHash: loaded.source.candidateHash, reviewHash: hashOutcomeQualityStageValue(artifact.generatedOutput), executionId: artifact.executionId, runtimeArtifactId: artifact.runtimeArtifactId })
        }
        await expect(approveOutcomeWorkingDraftMeaning(f.args)).rejects.toThrow()
        expect(next.fetchImpl).not.toHaveBeenCalled()
        expect(f.args.deps.createOutcomeQualityStageExecution).not.toHaveBeenCalled()
      })
    })

  test.each(['changed token', 'removed token', 'added token', 'foreign source frame', 'unclosed', 'unopened', 'nested', 'empty', 'whole quote', 'From', 'Excerpt', 'blockquote', 'footer', 'prefix', 'first edit'])(
    'keeps overall paragraph quotation and protected-region guard: %s', async kind => {
      await inDevelopment(async () => {
        const { f, loaded, next } = await prepareOverallFixture(), edit = f.args.developmentComparison.edit, body = loaded.source.sections[0].content
        if (kind === 'changed token') edit.after = useNowReplacement.replace('April 2028', 'April 2029')
        if (kind === 'removed token') edit.after = useNowReplacement.replace('“April 2028”', 'April 2028')
        if (kind === 'added token') edit.after += ' “Another fragment”.'
        if (kind === 'foreign source frame') { edit.before = plainCurlyParagraph; edit.after = 'From the unit source: “a fragment”' }
        if (['unclosed', 'unopened', 'nested', 'empty'].includes(kind)) {
          edit.before = malformedInlineParagraphs[['unclosed', 'unopened', 'nested', 'empty'].indexOf(kind)]; edit.after = edit.before + ' Revised.'
        }
        if (kind === 'whole quote') { edit.before = '“A complete quotation.”'; edit.after = '“A complete quotation.” Revised.' }
        if (kind === 'From') edit.before = protectedAttribution
        if (kind === 'Excerpt') edit.before = protectedExcerptAttribution
        if (kind === 'blockquote') edit.before = protectedBlockquote
        if (kind === 'footer') edit.before = body.slice(body.indexOf('Captured source citations ('))
        if (kind === 'prefix') edit.before = 'Source-grounded interpretation (not independently verified):'
        if (kind === 'first edit') edit.before = loaded.comparison.changes[0].after
        await expect(approveOutcomeWorkingDraftMeaning(f.args)).rejects.toThrow()
        expect(next.fetchImpl).not.toHaveBeenCalled()
        expect(f.args.deps.createOutcomeQualityStageExecution).not.toHaveBeenCalled()
      })
    })

  test('does not trust a modified current target receipt or historical baseline after a successor', async () => {
    await inDevelopment(async () => {
      const { f, loaded } = await prepareOverallFixture()
      await approveOutcomeWorkingDraftMeaning(f.args)
      const successor = f.artifact, repeat = f.artifacts.find(row => row.safeJson.metadata.developmentComparisonBaselineRepeat)
      repeat.safeJson.metadata.developmentComparisonBaselineRepeat.original.candidateHash = 'f'.repeat(64)
      const read = await f.read()
      expect(read.status).toBe('AVAILABLE')
      expect(read.comparison.candidateHash).not.toBe(loaded.source.candidateHash)
      expect(read.baselineRepeat.status).toBe('UNAVAILABLE')
      successor.safeJson.metadata.developmentComparison.targetDimensions.reverse()
      expect((await f.read()).status).toBe('UNAVAILABLE')
    })
  })

  test.each([['COHERENCE', 'EVIDENCE_USE'], ['EVIDENCE_USE'], ['ANALYTICAL_STRENGTH', 'COHERENCE', 'PRIORITISATION', 'EVIDENCE_USE', 'DECISION_USEFULNESS']])(
    'derives every current failed dimension without requiring the old pair: %j', async (...failures) => {
      await inDevelopment(async () => {
        const { f, loaded, next } = await prepareOverallFixture(failures)
        expect(loaded.source).toMatchObject({ canCompare: true, comparisonAction: 'COMPARE_REVIEW_PARAGRAPH', comparisonDimension: 'OVERALL', targetDimensions: failures })
        await approveOutcomeWorkingDraftMeaning(f.args)
        const current = await f.read()
        expect(next.fetchImpl).toHaveBeenCalledTimes(1)
        expect(f.artifact.safeJson.metadata.developmentComparison).toMatchObject({ contractVersion: 'dev-paragraph-comparison.v6', targetDimensions: failures })
        expect(current.comparison.review).toEqual(f.review)
        expect(current.source.targetDimensions).toEqual(f.review.findings.map(row => row.dimension))
        expect(current.comparison.previousComparisons.at(-1).review).toEqual(loaded.comparison.review)
        expect(current.baselineRepeat).toEqual(loaded.baselineRepeat)
      })
    })

  test('stops generic editing on the actual current overall PASS', async () => {
    await inDevelopment(async () => {
      const { f, loaded, next } = await prepareOverallFixture([])
      expect(loaded.source).toMatchObject({ canCompare: false, targetDimensions: null, comparisonAvailabilityReason: 'OVERALL_PASSED' })
      f.args.developmentComparison.edit.targetDimensions = ['COHERENCE']
      await expect(approveOutcomeWorkingDraftMeaning(f.args)).rejects.toThrow()
      expect(next.fetchImpl).not.toHaveBeenCalled()
    })
  })

  test('replays retained fixed-pair v5 unchanged before a generic v6 successor with a different failed set', async () => {
    await inDevelopment(async () => {
      const { f } = await prepareOverallFixture()
      await approveOutcomeWorkingDraftMeaning(f.args)
      // A schema-correct historical fixture retains v5's fixed-pair policy, not v6's current-failure policy.
      const { candidate, comparisonFingerprint: _fingerprint, reviewHash, ...body } = f.artifact.safeJson.metadata.developmentComparison
      body.contractVersion = 'dev-paragraph-comparison.v5'; body.targetDimensions = ['PRIORITISATION', 'DECISION_USEFULNESS']
      f.artifact.safeJson.metadata.developmentComparison = { ...body, comparisonFingerprint: hashOutcomeQualityStageValue(body), candidate, reviewHash }
      const oldArtifact = JSON.stringify(f.artifact), retained = await f.read()
      expect(retained.status).toBe('AVAILABLE')
      expect(retained.source.targetDimensions).toEqual(f.review.findings.map(row => row.dimension))
      Object.assign(f.args.developmentComparison.edit, { parentComparisonFingerprint: retained.source.parentComparisonFingerprint,
        expectedParentCandidateHash: retained.source.candidateHash, expectedReviewFingerprint: retained.comparison.reviewFingerprint,
        targetDimensions: retained.source.targetDimensions, before: useNowReplacement,
        after: useNowReplacement.replace('The retained passages do not answer those questions.', 'The commercial questions remain unresolved in the retained passages.') })
      await approveOutcomeWorkingDraftMeaning(f.args)
      const successor = await f.read()
      expect(successor.status).toBe('AVAILABLE')
      expect(successor.comparison.changes).toHaveLength(6)
      expect(successor.comparison.previousComparisons.at(-1)).toMatchObject({ comparisonFingerprint: retained.comparison.comparisonFingerprint, review: retained.comparison.review })
      expect(JSON.stringify(f.artifacts.at(-2))).toBe(oldArtifact)
      expect(successor.baselineRepeat).toEqual(retained.baselineRepeat)
      expect(f.args.deps.createOutcomeQualityStageExecution).not.toHaveBeenCalled()
    })
  })

  test('repeats an exact saved baseline through the actual adapter and keeps a separate five-dimension result', async () => {
    await inDevelopment(async () => {
      const { f, current } = await prepareBaselineFixture(), original = JSON.stringify([f.source, f.arl, f.plan, ...f.artifacts])
      expect(current.baselineRepeat).toMatchObject({ status: 'NOT_RECORDED', canRepeat: true,
        original: { comparisonFingerprint: current.comparison.comparisonFingerprint, candidateHash: current.source.candidateHash,
          reviewFingerprint: current.comparison.reviewFingerprint, revisionNumber: 4 } })
      const repeated = { ...f.review, findings: f.review.findings.map(row => row.dimension === 'COHERENCE'
        ? { ...row, status: 'PASS', requiredChange: false, finding: 'The same input was assessed as coherent in this repeat.' } : { ...row }) }
      const real = realBaselineAdapter(repeated); f.args.providerAdapter = real.adapter
      await approveOutcomeWorkingDraftMeaning(f.args)
      const loaded = await f.read(), repeat = loaded.baselineRepeat.repeat
      expect(real.fetchImpl).toHaveBeenCalledTimes(1)
      const body = real.fetchImpl.mock.calls[0][1].body
      expect(createHash('sha256').update(body).digest('hex')).toBe(current.baselineRepeat.original.transportReceipt.payloadSha256)
      expect(Buffer.byteLength(body)).toBe(current.baselineRepeat.original.transportReceipt.payloadBytes)
      expect(loaded.baselineRepeat).toMatchObject({ status: 'AVAILABLE', canRepeat: false })
      expect(repeat.review).toEqual(repeated)
      expect(repeat.verification).toEqual({ status: 'EXACT_REQUEST_MATCH', transportReceipt: current.baselineRepeat.original.transportReceipt,
        candidateHash: current.source.candidateHash, model: 'gpt-5.2', configurationVersion: OUTCOME_ARL_MEANING_REVIEW_PROVIDER_CONFIG_VERSION })
      expect(repeat.dimensions).toHaveLength(5)
      expect(repeat.dimensions.find(row => row.dimension === 'COHERENCE')).toEqual({ dimension: 'COHERENCE', originalStatus: 'FAIL', repeatStatus: 'PASS', changed: true })
      expect(loaded.comparison).toEqual(current.comparison)
      expect(loaded.comparisonHistory).toEqual(current.comparisonHistory)
      expect(loaded.baselineRepeat.original.review).toEqual(current.comparison.review)
      expect(f.artifact.safeJson.metadata).not.toHaveProperty('developmentComparison')
      expect(f.artifact.safeJson.metadata.developmentComparisonBaselineRepeat).toMatchObject({ contractVersion: 'dev-comparison-baseline-repeat.v1', classification: 'DEV_TEST_BASELINE_REPEAT_ONLY' })
      expect(f.executions.at(-1).idempotencyKey).toMatch(/^DEV_ARL_BASELINE_REPEAT:/)
      expect(JSON.stringify([f.source, f.arl, f.plan, ...f.artifacts.slice(0, 7)])).toBe(original)
      expect(f.args.deps.createOutcomeQualityStageExecution).not.toHaveBeenCalled()
      await approveOutcomeWorkingDraftMeaning(f.args)
      expect(real.fetchImpl).toHaveBeenCalledTimes(1)
      expect(f.args.deps.createGovernedReasoningExecution).toHaveBeenCalledTimes(8)
    })
  })

  test.each(['payloadBytes', 'payloadSha256', 'contextBytes', 'contextHash', 'transportVersion', 'maxBytes', 'safetyMarginBytes'])(
    'blocks mismatched original baseline %s before actual adapter fetch', async field => {
      await inDevelopment(async () => {
        const { f } = await prepareBaselineFixture(), metadata = f.artifact.safeJson.metadata
        const changed = { ...metadata.transportReceipt }
        changed[field] = field.endsWith('Hash') || field === 'payloadSha256' ? 'f'.repeat(64)
          : field === 'transportVersion' ? 'arl-native-source-review.v3' : changed[field] + 1
        metadata.transportReceipt = changed
        if (field === 'payloadSha256') metadata.requestIdentity = changed.payloadSha256
        const real = realBaselineAdapter(f.review); f.args.providerAdapter = real.adapter
        await expect(approveOutcomeWorkingDraftMeaning(f.args)).rejects.toThrow()
        expect(real.fetchImpl).not.toHaveBeenCalled()
        expect(f.artifacts).toHaveLength(7)
        expect(f.args.deps.createOutcomeQualityStageExecution).not.toHaveBeenCalled()
      })
    })

  test.each(['stale review', 'missing receipt', 'configuration', 'stored model', 'current model'])(
    'rejects unavailable baseline %s without provider dispatch', async kind => {
      await inDevelopment(async () => {
        const { f } = await prepareBaselineFixture()
        if (kind === 'stale review') f.args.developmentComparison.edit.expectedReviewFingerprint = 'f'.repeat(64)
        if (kind === 'missing receipt') delete f.artifact.safeJson.metadata.transportReceipt
        if (kind === 'configuration') f.artifact.safeJson.metadata.configurationVersion = 'different-configuration'
        if (kind === 'stored model') f.artifact.safeJson.provider = { ...f.artifact.safeJson.provider, model: 'another-model' }
        if (kind === 'current model') f.args.providerDescriptor.model = 'another-model'
        const real = realBaselineAdapter(f.review); f.args.providerAdapter = real.adapter
        await expect(approveOutcomeWorkingDraftMeaning(f.args)).rejects.toThrow()
        expect(real.fetchImpl).not.toHaveBeenCalled()
        expect(f.args.deps.createOutcomeQualityStageExecution).not.toHaveBeenCalled()
      })
    })

  test('does not persist a baseline result when the request-prepared observer was omitted', async () => {
    await inDevelopment(async () => {
      const { f } = await prepareBaselineFixture(), original = f.artifact
      f.args.providerAdapter = Object.assign(async () => ({ provider: original.safeJson.provider, output: f.review,
        metadata: original.safeJson.metadata }), { configurationVersion: OUTCOME_ARL_MEANING_REVIEW_PROVIDER_CONFIG_VERSION })
      await expect(approveOutcomeWorkingDraftMeaning(f.args)).rejects.toThrow('not verified before dispatch')
      expect(f.artifacts).toHaveLength(7)
      expect(f.args.deps.createOutcomeQualityStageExecution).not.toHaveBeenCalled()
    })
  })

  test.each(['receipt', 'transport', 'output', 'unsafe output', 'scope', 'execution', 'dependency'])(
    'preserves original baseline when repeat %s is unavailable', async kind => {
      await inDevelopment(async () => {
        const { f, current } = await prepareBaselineFixture(), real = realBaselineAdapter(f.review)
        f.args.providerAdapter = real.adapter
        await approveOutcomeWorkingDraftMeaning(f.args)
        if (kind === 'receipt') f.artifact.safeJson.metadata.developmentComparisonBaselineRepeat.original.candidateHash = 'f'.repeat(64)
        if (kind === 'transport') f.artifact.safeJson.metadata.transportReceipt = { ...f.artifact.safeJson.metadata.transportReceipt, contextHash: 'f'.repeat(64) }
        if (kind === 'output') f.artifact.generatedOutput = { ...f.review, overallStatus: 'PASS' }
        if (kind === 'unsafe output') {
          f.artifact.generatedOutput.findings[0].finding = 'password=PRIVATE_BASELINE_VALUE'
          f.artifact.safeJson.metadata.developmentComparisonBaselineRepeat.reviewHash = hashOutcomeQualityStageValue(f.artifact.generatedOutput)
        }
        if (kind === 'scope') f.artifact.customerId = ids.actor
        if (kind === 'execution') f.executions.pop()
        if (kind === 'dependency') {
          const lookup = f.args.deps.GovernedRuntimeArtifact.findOne.getMockImplementation()
          f.args.deps.GovernedRuntimeArtifact.findOne.mockImplementation(filter => filter['safeJson.metadata.developmentComparisonBaselineRepeat.sessionId']
            ? Promise.reject(new Error('unit repeat dependency unavailable')) : lookup(filter))
        }
        const loaded = await f.read()
        expect(loaded.status).toBe('AVAILABLE')
        expect(loaded.comparison).toEqual(current.comparison)
        expect(loaded.baselineRepeat).toMatchObject({ status: 'UNAVAILABLE', canRepeat: false, repeat: null })
        expect(JSON.stringify(loaded)).not.toContain('PRIVATE_BASELINE_VALUE')
        expect(real.fetchImpl).toHaveBeenCalledTimes(1)
        expect(f.args.deps.createOutcomeQualityStageExecution).not.toHaveBeenCalled()
      })
    })

  test.each(['candidate hash', 'method', 'receipt transport', 'actual transport', 'output', 'scope', 'execution', 'dependency'])(
    'keeps prior comparison visible and marks %s re-review unavailable', async kind => {
      await inDevelopment(async () => {
        const f = await comparisonFixture(); await prepareReReview(f); await approveOutcomeWorkingDraftMeaning(f.args)
        const saved = f.artifact.safeJson.metadata.developmentComparisonReview
        if (kind === 'candidate hash') saved.candidateHash = 'f'.repeat(64)
        if (kind === 'method') saved.methodFingerprint = 'f'.repeat(64)
        if (kind === 'receipt transport') saved.transportVersion = 'arl-native-source-review.v2'
        if (kind === 'actual transport') f.artifact.safeJson.metadata.transportReceipt = {
          ...f.artifact.safeJson.metadata.transportReceipt, transportVersion: 'arl-native-source-review.v2' }
        if (kind === 'output') f.artifact.generatedOutput = { ...f.review, overallStatus: 'PASS' }
        if (kind === 'scope') f.artifact.customerId = ids.actor
        if (kind === 'execution') f.executions.pop()
        if (kind === 'dependency') {
          const lookup = f.args.deps.GovernedRuntimeArtifact.findOne.getMockImplementation()
          f.args.deps.GovernedRuntimeArtifact.findOne.mockImplementation(filter => {
            if (filter['safeJson.metadata.developmentComparisonReview.sessionId']) throw new Error('unit re-review dependency failed')
            return lookup(filter)
          })
        }
        const loaded = await f.read()
        expect(loaded.status).toBe('AVAILABLE')
        expect(loaded.comparison.changes).toHaveLength(2)
        expect(loaded.reReview.status).toBe('UNAVAILABLE')
        expect(loaded.source.canReReview).toBe(false)
        expect(f.args.providerAdapter).toHaveBeenCalledTimes(3)
        expect(f.args.deps.createOutcomeQualityStageExecution).not.toHaveBeenCalled()
      })
    })

  test.each(['missing parent artifact', 'wrong parent scope', 'parent body', 'parent review', 'parent execution', 'cycle', 'deeper chain', 'parent dependency rejection'])(
    'does not trust a second saved receipt with %s', async kind => {
      await inDevelopment(async () => {
        const f = await comparisonFixture(); await prepareNextEdit(f); await approveOutcomeWorkingDraftMeaning(f.args)
        const first = f.artifacts[0], latest = f.artifact.safeJson.metadata.developmentComparison
        if (kind === 'missing parent artifact') f.artifacts.shift()
        if (kind === 'wrong parent scope') first.customerId = ids.actor
        if (kind === 'parent body') first.safeJson.metadata.developmentComparison.candidate.sections[1].content += ' changed'
        if (kind === 'parent review') first.generatedOutput = { ...f.review, overallStatus: 'PASS' }
        if (kind === 'parent execution') f.executions.shift()
        if (kind === 'cycle') latest.parent.runtimeArtifactId = f.artifact.runtimeArtifactId
        if (kind === 'deeper chain') first.safeJson.metadata.developmentComparison.contractVersion = 'dev-paragraph-comparison.v2'
        if (kind === 'parent dependency rejection') {
          const lookup = f.args.deps.GovernedRuntimeArtifact.findOne.getMockImplementation()
          f.args.deps.GovernedRuntimeArtifact.findOne.mockImplementation(filter => {
            if (filter.runtimeArtifactId) throw new Error('unit parent dependency failed')
            return lookup(filter)
          })
        }
        expect((await f.read()).status).toBe('UNAVAILABLE')
        expect(f.args.providerAdapter).toHaveBeenCalledTimes(2)
        expect(f.args.deps.createOutcomeQualityStageExecution).not.toHaveBeenCalled()
      })
    })

  test('shows NOT_RECORDED only for an eligible parent with a successful absent-result lookup', async () => {
    await inDevelopment(async () => {
      const f = await comparisonFixture()
      const result = await f.read()
      expect(result.status).toBe('NOT_RECORDED')
      expect(result.source.workingDraftStageExecutionId).toBe(f.source.stageExecutionId)
      expect(result.source).toMatchObject({ basis: 'WORKING_DRAFT', parentComparisonFingerprint: null, canCompare: true,
        candidateHash: expect.stringMatching(/^[a-f0-9]{64}$/) })
      expect(result.comparison).toBeNull()
      expect(f.args.providerAdapter).not.toHaveBeenCalled()
    })
  })

  test('does not expose or dispatch paragraph comparisons in production', async () => {
    const previous = { nodeEnv: env.nodeEnv, appEnv: env.appEnv }
    try {
      const f = await comparisonFixture()
      env.nodeEnv = env.appEnv = 'production'
      expect((await f.read()).status).toBe('DISABLED')
      await expect(approveOutcomeWorkingDraftMeaning(f.args)).rejects.toThrow()
      expect(f.args.providerAdapter).not.toHaveBeenCalled()
    } finally { Object.assign(env, previous) }
  })
})

describe('executeOutcomeWorkingDraft', () => {
  test.each(['current', 'wrong configuration'])('checks native %s result identity inside the real GRR provider callback before stage persistence', async kind => {
    const { plan, result: providerResult } = await nativeWorkingDraftCandidate({ authored: true })
    const runtime = makeRuntime()
    delete runtime.framework_state.sections.strategic_objectives
    const createGrr = jest.fn(async call => {
      expect(call.deps.providerDescriptor).toEqual(descriptor)
      const providerContext = await call.deps.buildProviderSafeContext({ providerDescriptor: descriptor,
        safeRequest: buildOutcomeStudioProviderSafeRequest({ providerDescriptor: descriptor, providerInput: call.deps.providerInput }),
        truthSource: { acceptedTruth: [{ label: 'customer_context', content: 'Recorded unit source context.' }] }, knowledgeSelection: [] })
      expect(call.deps.assertProviderSafeContext(providerContext)).toBe(providerContext)
      const result = await call.deps.providerAdapter({ providerContext })
      return { ...makeGrrSuccess(plan), artifact: { runtimeArtifactId: 'grr_art_native_unit', generatedOutput: result.output } }
    })
    const args = executeArgs({ plan, runtime, createGrr })
    args.deps.readOutcomeEvidenceContractSnapshot.mockResolvedValue(JSON.parse(plan.payload.evidenceToMeaning.contractJson).inputs.sourceSnapshot)
    args.providerAdapter.mockResolvedValue({ ...providerResult, metadata: { ...providerResult.metadata,
      ...(kind === 'wrong configuration' ? { configurationVersion: OUTCOME_WORKING_DRAFT_PROVIDER_CONFIG_VERSION } : {}) } })
    const result = await executeOutcomeWorkingDraft(args)
    expect(args.providerAdapter.configurationVersion).toBe(OUTCOME_WORKING_DRAFT_PROVIDER_CONFIG_VERSION)
    expect(args.providerAdapter).toHaveBeenCalledTimes(1)
    expect(result.stage.executionIdentity.providerConfigurationVersion)
      .toBe(OUTCOME_WORKING_DRAFT_PROVIDER_CONFIG_VERSIONS.OPENAI_RESPONSES_V52_NATIVE_SOURCE_AUTHORING)
    expect(result.stage.status).toBe(kind === 'current' ? 'SUCCEEDED' : 'FAILED')
    if (kind === 'wrong configuration') expect(result.stage.failure.failureCode).toBe('WORKING_DRAFT_PROVIDER_OUTPUT_INVALID')
  })
  test('accepts the complete ordered visible-gap contract when the plan contains warnings', () => {
    const plan = makePlan()
    plan.payload.resolution.warnings = ['Knowledge resolution warning QA.']
    plan.payload.governedContext.warnings = ['Governed context warning QA.']
    plan.payload.optionalGapCount += 2
    plan.gapCount += 2
    const {
      resolutionFingerprint: _resolutionFingerprint,
      selectedPacks,
      consideredPacks,
      consideredPackCoverage: _consideredPackCoverage,
      ...resolution
    } = plan.payload.resolution
    plan.resolutionFingerprint = hashOutcomeKnowledgeCompositionSemanticValue({
      resolution,
      selectedPacks,
      consideredPacks,
    })
    plan.payload.resolution.resolutionFingerprint = plan.resolutionFingerprint
    const { contextFingerprint: _contextFingerprint, ...governedContext } = plan.payload.governedContext
    plan.contextFingerprint = hashOutcomeKnowledgeCompositionSemanticValue(governedContext)
    plan.payload.governedContext.contextFingerprint = plan.contextFingerprint
    attachSs040PlanFixtureContract(plan.payload)
    plan.planFingerprint = hashOutcomeKnowledgeCompositionSemanticValue(plan.payload)
    const source = makeFrameworkGuidanceStage(plan)

    expect(buildWorkingDraftStageOutputFromProviderOutput({
      providerOutput: providerOutput(plan),
      plan,
      sourceStage: source,
    }).visibleGaps).toEqual([
      'Exact delivery file type is not specified',
      'Exact delivery channel is not specified',
      'Knowledge resolution warning QA.',
      'Governed context warning QA.',
    ])
  })

  test('orchestrates Working Draft through GRR and rehydrates server-owned contribution lineage', async () => {
    const plan = makePlan()
    const args = executeArgs({ plan })
    const result = await executeOutcomeWorkingDraft(args)

    expect(result.stage.stageKey).toBe(OUTCOME_QUALITY_STAGES.WORKING_DRAFT)
    expect(args.deps.createGovernedReasoningExecution).toHaveBeenCalledTimes(1)
    const grrCall = args.deps.createGovernedReasoningExecution.mock.calls[0][0]
    expect(grrCall.payload.idempotencyKey).toMatch(/^WORKING_DRAFT:outcome_kcp_qa:v1:[a-f0-9]{24}$/)
    expect(grrCall.payload.requestedOutputTypeKey)
      .toBe(grrCall.deps.providerInput.request.requestedOutputTypeKey)
    expect(grrCall.deps.providerInput).toEqual(expect.objectContaining({
      customerPrompt: expect.stringContaining('Generate the governed Working Draft only'),
      currentDraftMarkdown: '',
      request: expect.objectContaining({ outputTypeKey: 'WORKING_DRAFT' }),
    }))
    expect(Object.keys(grrCall.deps.providerInput).sort()).toEqual(['currentDraftMarkdown', 'customerPrompt', 'request'])
    expect(grrCall.deps.buildProviderSafeContext).toEqual(expect.any(Function))
    expect(grrCall.deps.assertProviderSafeContext).toEqual(expect.any(Function))
    expect(grrCall.deps.providerContextContractVersion)
      .toBe(OUTCOME_QUALITY_STAGE_PROVIDER_SAFE_CONTEXT_VERSION)
    expect(grrCall.deps.providerContextBindingFingerprint).toMatch(/^[a-f0-9]{64}$/)
    expect(grrCall.payload.executionIntent).toContain('successful Framework Guidance')
    expect(grrCall.payload.executionIntent).not.toContain('approved Framework Guidance')
    const providerContext = await grrCall.deps.buildProviderSafeContext({
      providerDescriptor: descriptor,
      safeRequest: buildOutcomeStudioProviderSafeRequest({
        providerDescriptor: descriptor,
        providerInput: grrCall.deps.providerInput,
      }),
      truthSource: {
        acceptedTruth: plan.payload.lockedTruth.acceptedSections.map((section) => ({
          label: section.sectionKey,
          content: `Accepted ${section.sectionKey} truth.`,
        })),
      },
      knowledgeSelection: [],
    })
    expect(providerContext.sourceCandidate.sections[0].analysis)
      .toContain('bounded context for the executive decision')
    expect(grrCall.deps.assertProviderSafeContext(providerContext)).toBe(providerContext)
    expect(JSON.stringify(providerContext)).not.toMatch(/outcome_quality_stage_framework_source|activation-|sha256:/)
    expect(grrCall.deps.providerAdapter).not.toBe(args.providerAdapter)
    await grrCall.deps.providerAdapter({ providerContext })
    expect(args.providerAdapter).toHaveBeenCalledWith({
      providerContext,
      providerAttemptIdentity: grrCall.deps.providerContextBindingFingerprint,
    })
    const projectedLongTruth = await grrCall.deps.buildProviderSafeContext({
      providerDescriptor: descriptor,
      safeRequest: buildOutcomeStudioProviderSafeRequest({
        providerDescriptor: descriptor,
        providerInput: grrCall.deps.providerInput,
      }),
      truthSource: {
        acceptedTruth: [{
          label: 'customer_context',
          content: `Read https://example.com/source ${'x'.repeat(1800)}`,
        }],
      },
      knowledgeSelection: [],
    })
    expect(projectedLongTruth.truthSummaries[0].summary).toHaveLength(1600)
    expect(projectedLongTruth.truthSummaries[0].summary).not.toContain('https://')
    expect(projectedLongTruth.truthSummaries[0].summary).toContain('[source link omitted]')
    const stageCall = args.deps.createOutcomeQualityStageExecution.mock.calls[0][0]
    expect(stageCall.output.compositionProvenance).toEqual({
      frameworkGuidanceStageExecutionId: 'outcome_quality_stage_framework_source',
      frameworkGuidanceOutputFingerprint: stageCall.sourceStageExecution.outputFingerprint,
      planFingerprint: plan.planFingerprint,
    })
    expect(stageCall.output.sections[0].contributingActivationIds)
      .toEqual(expect.arrayContaining(['activation-blocking-rules', 'activation-truth-certification-pack']))
    expect(stageCall.executionIdentity).toMatchObject({
      providerKey: 'openai',
      providerConfigurationVersion: OUTCOME_WORKING_DRAFT_PROVIDER_CONFIG_VERSION,
      model: descriptor.model,
      grrExecutionId: 'grr_exec_working_draft',
      grrRuntimeArtifactId: 'grr_art_working_draft',
    })
  })

  test('accepts multiline section content while rejecting other control characters', async () => {
    const plan = makePlan()
    const multiline = makeGrrSuccess(plan)
    multiline.artifact.generatedOutput.sections[0].content = 'First paragraph.\n\nSecond paragraph.'
    await expect(executeOutcomeWorkingDraft(executeArgs({
      plan,
      createGrr: jest.fn(async () => multiline),
    })))
      .resolves.toMatchObject({ stage: { stageKey: OUTCOME_QUALITY_STAGES.WORKING_DRAFT } })

    const unsafe = makeGrrSuccess(plan)
    unsafe.artifact.generatedOutput.sections[0].content = 'Unsafe\u0007content.'
    await expect(executeOutcomeWorkingDraft(executeArgs({
      plan,
      createGrr: jest.fn(async () => unsafe),
    })))
      .rejects.toMatchObject({ code: 'OUTCOME_WORKING_DRAFT_EXECUTION_INVALID' })
  })

  test('fails closed before GRR when Framework Guidance is missing, failed or stale', async () => {
    const missing = executeArgs({ frameworkStage: null })
    await expect(executeOutcomeWorkingDraft(missing))
      .rejects.toMatchObject({ code: 'OUTCOME_WORKING_DRAFT_STAGE_HISTORY_INVALID' })
    expect(missing.deps.createGovernedReasoningExecution).not.toHaveBeenCalled()

    const plan = makePlan()
    const failedSource = makeFrameworkGuidanceStage(plan, {
      status: OUTCOME_QUALITY_STAGE_STATUSES.FAILED,
      outputSnapshot: undefined,
      outputFingerprint: '',
      failure: { failureCode: 'FAILED', safeReason: 'Failed.', retryable: true },
    })
    const failed = executeArgs({ plan, frameworkStage: failedSource })
    await expect(executeOutcomeWorkingDraft(failed))
      .rejects.toMatchObject({ code: 'OUTCOME_WORKING_DRAFT_STAGE_HISTORY_INVALID' })
    expect(failed.deps.createGovernedReasoningExecution).not.toHaveBeenCalled()

    const stalePlan = makePlan()
    const staleSource = makeFrameworkGuidanceStage(stalePlan)
    staleSource.planFingerprint = '9'.repeat(64)
    const stale = executeArgs({ plan: stalePlan, frameworkStage: staleSource })
    await expect(executeOutcomeWorkingDraft(stale))
      .rejects.toMatchObject({ code: 'OUTCOME_WORKING_DRAFT_STAGE_HISTORY_INVALID' })
    expect(stale.deps.createGovernedReasoningExecution).not.toHaveBeenCalled()
  })

  test('fails closed before GRR on current KCP/runtime drift', async () => {
    const plan = makePlan()
    const latestPlan = structuredClone(plan)
    latestPlan.planVersion = 2
    latestPlan.payload.consumerIntent.outcome = 'Changed outcome QA'
    latestPlan.planFingerprint = hashOutcomeKnowledgeCompositionSemanticValue(latestPlan.payload)
    const args = executeArgs({ plan, latestPlan })

    await expect(executeOutcomeWorkingDraft(args))
      .rejects.toMatchObject({ code: 'OUTCOME_WORKING_DRAFT_BINDING_INVALID' })
    expect(args.deps.createGovernedReasoningExecution).not.toHaveBeenCalled()
  })

  test('fails closed before GRR on provider identity, source integrity, or retry lineage drift', async () => {
    const invalidAdapter = executeArgs()
    invalidAdapter.providerAdapter.configurationVersion = 'fs-003-working-draft-provider.invalid'
    await expect(executeOutcomeWorkingDraft(invalidAdapter))
      .rejects.toMatchObject({ code: 'OUTCOME_WORKING_DRAFT_EXECUTION_INVALID' })
    expect(invalidAdapter.deps.createGovernedReasoningExecution).not.toHaveBeenCalled()

    const invalidPolicy = executeArgs()
    invalidPolicy.providerDescriptor = { ...descriptor, safeContextPolicyKey: 'UNSAFE' }
    await expect(executeOutcomeWorkingDraft(invalidPolicy))
      .rejects.toMatchObject({ code: 'OUTCOME_WORKING_DRAFT_EXECUTION_INVALID' })
    expect(invalidPolicy.deps.createGovernedReasoningExecution).not.toHaveBeenCalled()

    const plan = makePlan()
    const tamperedSource = makeFrameworkGuidanceStage(plan)
    tamperedSource.outputSnapshot.title = 'Tampered after fingerprinting QA'
    const sourceDrift = executeArgs({ plan, frameworkStage: tamperedSource })
    await expect(executeOutcomeWorkingDraft(sourceDrift))
      .rejects.toMatchObject({ code: 'OUTCOME_WORKING_DRAFT_STAGE_HISTORY_INVALID' })
    expect(sourceDrift.deps.createGovernedReasoningExecution).not.toHaveBeenCalled()

    const source = makeFrameworkGuidanceStage(plan)
    const retry = makeWorkingDraftStage(plan, source)
    retry.status = OUTCOME_QUALITY_STAGE_STATUSES.FAILED
    retry.outputSnapshot = undefined
    retry.outputFingerprint = ''
    retry.failure = { failureCode: 'WORKING_DRAFT_PROVIDER_TIMEOUT', safeReason: 'Timed out.', retryable: true }
    retry.inputSnapshot.sourceStage.outputFingerprint = '9'.repeat(64)
    const retryDrift = executeArgs({ plan, frameworkStage: source, workingDraftStage: retry })
    await expect(executeOutcomeWorkingDraft(retryDrift))
      .rejects.toMatchObject({ code: 'OUTCOME_WORKING_DRAFT_STAGE_HISTORY_INVALID' })
    expect(retryDrift.deps.createGovernedReasoningExecution).not.toHaveBeenCalled()
  })

  test.each(['RATIONALE_STRUCTURE', 'OPTIONAL_PROOF_PLACEHOLDER'])('persists enumerated provider failures including %s with declared retryability', async (validationRule) => {
    const plan = makePlan()
    const transient = new Error('provider timeout')
    transient.code = 'OUTCOME_WORKING_DRAFT_PROVIDER_FAILED'
    transient.details = { reason: 'WORKING_DRAFT_PROVIDER_TIMEOUT' }
    const createGrr = jest.fn(async () => { throw transient })
    const createStage = makeCreateStage()
    const args = executeArgs({ plan, createGrr, createStage })

    const result = await executeOutcomeWorkingDraft(args)
    expect(result.stage.status).toBe(OUTCOME_QUALITY_STAGE_STATUSES.FAILED)
    const stageCall = createStage.mock.calls[0][0]
    expect(stageCall.failure).toEqual({
      failureCode: 'WORKING_DRAFT_PROVIDER_TIMEOUT',
      safeReason: 'The governed Working Draft provider did not complete this attempt.',
      retryable: true,
    })
    expect(stageCall.executionIdentity).toMatchObject({
      providerKey: 'openai',
      providerConfigurationVersion: OUTCOME_WORKING_DRAFT_PROVIDER_CONFIG_VERSION,
      model: descriptor.model,
      grrExecutionId: '',
      grrRuntimeArtifactId: '',
    })

    const semanticMiss = new Error('provider output missed the governed meaning contract')
    semanticMiss.code = 'OUTCOME_WORKING_DRAFT_PROVIDER_FAILED'
    semanticMiss.details = {
      reason: 'WORKING_DRAFT_PROVIDER_OUTPUT_INVALID',
      validationField: 'decisionLogic[0].rationale',
      validationRule,
    }
    const semanticStage = makeCreateStage()
    const semanticArgs = executeArgs({
      plan,
      createGrr: jest.fn(async () => { throw semanticMiss }),
      createStage: semanticStage,
    })

    await executeOutcomeWorkingDraft(semanticArgs)
    expect(semanticStage.mock.calls[0][0].failure).toEqual({
      failureCode: 'WORKING_DRAFT_PROVIDER_OUTPUT_INVALID',
      safeReason: `The governed Working Draft provider output failed validation at decisionLogic[0].rationale (${validationRule}).`,
      retryable: true,
    })

    const incomplete = new Error('provider response incomplete')
    incomplete.code = 'OUTCOME_WORKING_DRAFT_PROVIDER_FAILED'
    incomplete.details = {
      reason: 'WORKING_DRAFT_PROVIDER_INCOMPLETE',
      providerStatusReason: 'max_tokens',
    }
    const incompleteStage = makeCreateStage()
    await executeOutcomeWorkingDraft(executeArgs({
      plan,
      createGrr: jest.fn(async () => { throw incomplete }),
      createStage: incompleteStage,
    }))
    expect(incompleteStage.mock.calls[0][0].failure).toEqual({
      failureCode: 'WORKING_DRAFT_PROVIDER_INCOMPLETE',
      safeReason: 'The governed Working Draft provider did not complete this attempt (max_tokens).',
      retryable: true,
    })

    const grrPersistence = new Error('grr audit failed')
    grrPersistence.code = 'GRR_AUDIT_FAILED'
    const grrErrorArgs = executeArgs({
      plan,
      createGrr: jest.fn(async () => { throw grrPersistence }),
      createStage: makeCreateStage(),
    })
    await expect(executeOutcomeWorkingDraft(grrErrorArgs)).rejects.toBe(grrPersistence)
    expect(grrErrorArgs.deps.createOutcomeQualityStageExecution).not.toHaveBeenCalled()
  })

  test('does not report success when stage persistence fails and keeps GRR idempotency stable for retry', async () => {
    const plan = makePlan()
    const createGrr = jest.fn(async () => makeGrrSuccess(plan))
    const stageError = new Error('stage audit failed')
    stageError.code = 'OUTCOME_QUALITY_STAGE_AUDIT_FAILED'
    const createStage = jest.fn(async () => { throw stageError })
    const first = executeArgs({ plan, createGrr, createStage })

    await expect(executeOutcomeWorkingDraft(first)).rejects.toBe(stageError)
    const firstKey = createGrr.mock.calls[0][0].payload.idempotencyKey

    const second = executeArgs({ plan, createGrr, createStage })
    await expect(executeOutcomeWorkingDraft(second)).rejects.toBe(stageError)
    expect(createGrr).toHaveBeenCalledTimes(2)
    expect(createGrr.mock.calls[1][0].payload.idempotencyKey).toBe(firstKey)
  })

  test('returns an existing successful Working Draft only after exact GRR artifact lineage verifies', async () => {
    const plan = makePlan()
    const source = makeFrameworkGuidanceStage(plan)
    const existingStage = makeWorkingDraftStage(plan, source)
    const grrExecution = {
      executionId: 'grr_exec_working_draft',
      runtimeInstanceId: ids.runtime,
      status: 'COMPLETED',
      provider: {
        providerKey: 'openai',
        model: descriptor.model,
        providerMode: 'LIVE_TEST',
        liveProvider: true,
      },
    }
    const grrArtifact = {
      runtimeArtifactId: 'grr_art_working_draft',
      executionId: 'grr_exec_working_draft',
      runtimeInstanceId: ids.runtime,
      status: 'GENERATED',
      generatedOutput: providerOutput(plan),
    }
    const args = executeArgs({
      plan,
      frameworkStage: source,
      workingDraftStage: existingStage,
      grrExecution,
      grrArtifact,
    })

    const result = await executeOutcomeWorkingDraft(args)
    expect(result.idempotent).toBe(true)
    expect(result.stage.stageExecutionId).toBe(existingStage.stageExecutionId)
    expect(args.deps.createGovernedReasoningExecution).not.toHaveBeenCalled()
    expect(args.deps.createOutcomeQualityStageExecution).not.toHaveBeenCalled()

    const tampered = executeArgs({
      plan,
      frameworkStage: source,
      workingDraftStage: existingStage,
      grrExecution,
      grrArtifact: { ...grrArtifact, generatedOutput: { ...grrArtifact.generatedOutput, title: 'Tampered QA' } },
    })
    await expect(executeOutcomeWorkingDraft(tampered))
      .rejects.toMatchObject({ code: 'OUTCOME_WORKING_DRAFT_LINEAGE_INVALID' })
  })

  test('rejects provider output that claims approval or later-stage state before stage success', async () => {
    const plan = makePlan()
    const output = providerOutput(plan)
    output.approvedMeaning = { state: 'APPROVED' }
    const createGrr = jest.fn(async () => ({
      ...makeGrrSuccess(plan),
      artifact: {
        runtimeArtifactId: 'grr_art_working_draft',
        generatedOutput: output,
      },
    }))
    const args = executeArgs({ plan, createGrr })

    await expect(executeOutcomeWorkingDraft(args))
      .rejects.toMatchObject({ code: 'OUTCOME_WORKING_DRAFT_EXECUTION_INVALID' })
    expect(args.deps.createOutcomeQualityStageExecution).not.toHaveBeenCalled()
  })
})
