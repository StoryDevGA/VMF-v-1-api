import { projectOutcomeRlReasoningInvocationProfile, hashOutcomeRlReasoningInvocationProfile } from './outcomeRlReasoningInvocationProfile.js'
import { createHash } from 'node:crypto'
import { generateChecksum as hashOutcomeQualityStageValue } from './governanceAudit/checksumService.js'
import { assertNativeStageWitness } from './outcomeNativeSourceAssertionContract.js'
import { buildOutcomeRlAuditOmissionReceipt } from './outcomeRenderedExpressionRlAuditProjection.js'
import { buildOutcomeRlRenderedSurfaceCandidate, outcomeRlCustomerMarkdownRendererForProfile,
  RL_RENDERED_SURFACE_PROJECTION_VERSION, RL_SCOPED_RENDERED_SURFACE_PROJECTION_VERSION,
  RL_NAVIGATION_RENDERED_SURFACE_PROJECTION_VERSION, RL_ACCESSIBLE_RENDERED_SURFACE_PROJECTION_VERSION, RL_DOCUMENT_RENDERED_SURFACE_PROJECTION_VERSION, RL_SECTION_ALIGNED_RENDERED_SURFACE_PROJECTION_VERSION, RL_PORTABLE_RENDERED_SURFACE_PROJECTION_VERSION, RL_VISIBLE_QUOTATION_RENDERED_SURFACE_PROJECTION_VERSION, RL_ANSWER_SUMMARY_RENDERED_SURFACE_PROJECTION_VERSION, RL_LABELLED_QUOTE_RENDERED_SURFACE_PROJECTION_VERSION, RL_QUOTE_LEAD_IN_RENDERED_SURFACE_PROJECTION_VERSION, RL_CONTEXTUAL_CITATION_RENDERED_SURFACE_PROJECTION_VERSION, RL_EVIDENCE_LOCATION_RENDERED_SURFACE_PROJECTION_VERSION } from './outcomeRenderedExpressionRlSurfaceProjection.js'
import { buildGovernedDraftNavigationMoveReceipt, buildGovernedDraftSectionLayoutReceipt } from './outcomeGovernedDraftContentService.js'
import { buildOutcomeRlRendererFacts, hashOutcomeRlRendererFacts, outcomeRlRendererFactsVersionForProfile } from './outcomeRenderedExpressionRlRendererFacts.js'
import { projectOutcomeRlVisibleQuotationCandidate } from './outcomeRlVisibleQuotationView.js'
import { RL_REQUIREMENT_APPLICABILITY_TITLE_VERSION, RL_REQUIREMENT_APPLICABILITY_RENDERING_CUE_VERSION } from './outcomeRlRequirementApplicabilityPolicy.js'
import { APPROVED_MEANING_RL_CONTEXT_VERSION, loadOutcomeApprovedMeaningBaseline,
  projectOutcomeApprovedMeaningBaselineReceipt, hashOutcomeApprovedMeaningBaseline,
  projectOutcomeRlRequirementApplicabilityReceipt, RL_REQUIREMENT_APPLICABILITY_VERSION } from './outcomeApprovedMeaningBaselineService.js'

export const RL_READABLE_TRANSPORT_VERSION = 'rl-readable-candidate.v1'
export const RL_SELECTED_OUTPUT_REVIEW_VERSION = 'rl-selected-output-contract-review.v1'
export const RL_AUDIT_VIEW_REVIEW_VERSION = 'rl-render-audit-review.v1'
export const RL_PLAIN_SURFACE_REVIEW_VERSION = 'rl-plain-rendered-review.v1'
export const RL_OUTLINE_REVIEW_VERSION = 'rl-rendered-outline-review.v1'
export const RL_APPROVED_MEANING_REVIEW_VERSION = 'rl-approved-meaning-review.v1'
export const RL_REQUIREMENT_APPLICABILITY_REVIEW_VERSION = 'rl-requirement-applicability-review.v1'
export const RL_SCHEMA_TITLE_REVIEW_VERSION = 'rl-schema-title-review.v1'
export const RL_RENDERING_CUE_REVIEW_VERSION = 'rl-rendering-cue-review.v1'
export const RL_REASONING_REVIEW_VERSION = 'rl-reasoning-review.v1'
const isApplicabilityReview = receipt => [RL_REQUIREMENT_APPLICABILITY_REVIEW_VERSION, RL_SCHEMA_TITLE_REVIEW_VERSION, RL_RENDERING_CUE_REVIEW_VERSION, RL_REASONING_REVIEW_VERSION].includes(receipt?.contractVersion)
const isBaselineReview = receipt => receipt?.contractVersion === RL_APPROVED_MEANING_REVIEW_VERSION || isApplicabilityReview(receipt)
const isPlainReview = receipt => [RL_PLAIN_SURFACE_REVIEW_VERSION, RL_OUTLINE_REVIEW_VERSION].includes(receipt?.contractVersion) || isBaselineReview(receipt)
const isSelectedReview = receipt => [RL_SELECTED_OUTPUT_REVIEW_VERSION, RL_AUDIT_VIEW_REVIEW_VERSION].includes(receipt?.contractVersion) || isPlainReview(receipt)
const isAuditReview = receipt => receipt?.contractVersion === RL_AUDIT_VIEW_REVIEW_VERSION || isPlainReview(receipt)
const SHA256 = /^[a-f0-9]{64}$/
const fail = () => {
  throw Object.assign(new Error('The separate RL transport review is not bound to its saved candidate.'), {
    status: 409, code: 'OUTCOME_RL_TRANSPORT_REVIEW_INVALID',
  })
}
export const assertRlTransportReviewReceipt = receipt => {
  const keys = ['contractVersion', 'failedStageExecutionId', 'failedAttemptFingerprint', 'sourceOutputFingerprint',
    'priorReviewHash', 'priorRequestIdentity', ...(isSelectedReview(receipt) ? ['selectedContractFingerprint'] : []),
    ...(isAuditReview(receipt) ? ['auditProjectionVersion', 'auditProjectionReceiptHash'] : []),
    ...(receipt?.contractVersion === RL_OUTLINE_REVIEW_VERSION ? ['rendererFactsHash'] : []),
    ...(isBaselineReview(receipt) ? ['approvedMeaningBaselineHash'] : []),
    ...(isApplicabilityReview(receipt) ? ['approvedMeaningBaselineReceiptHash'] : []),
    ...(receipt?.contractVersion === RL_REASONING_REVIEW_VERSION ? ['invocationProfileHash'] : [])]
  if (!receipt || Object.keys(receipt).length !== keys.length || keys.some(key => !Object.hasOwn(receipt, key))
    || ![RL_READABLE_TRANSPORT_VERSION, RL_SELECTED_OUTPUT_REVIEW_VERSION, RL_AUDIT_VIEW_REVIEW_VERSION, RL_PLAIN_SURFACE_REVIEW_VERSION, RL_OUTLINE_REVIEW_VERSION, RL_APPROVED_MEANING_REVIEW_VERSION, RL_REQUIREMENT_APPLICABILITY_REVIEW_VERSION, RL_SCHEMA_TITLE_REVIEW_VERSION, RL_RENDERING_CUE_REVIEW_VERSION, RL_REASONING_REVIEW_VERSION].includes(receipt.contractVersion)
    || !/^outcome_quality_stage_[a-f0-9-]{36}$/.test(receipt.failedStageExecutionId)
    || keys.slice(2).filter(key => key !== 'auditProjectionVersion').some(key => !SHA256.test(receipt[key] || ''))
    || (isAuditReview(receipt) && receipt.auditProjectionVersion !== (isPlainReview(receipt)
      ? 'rl-render-audit-projection.v2' : 'rl-render-audit-projection.v1'))) fail()
  return { ...receipt }
}
export const isRlTransportReviewLineage = ({ receipt, latest, source }) => {
  try {
    assertRlTransportReviewReceipt(receipt)
    const selected = isSelectedReview(receipt)
    const audit = receipt.contractVersion === RL_AUDIT_VIEW_REVIEW_VERSION
    const plain = isPlainReview(receipt)
    const outline = receipt.contractVersion === RL_OUTLINE_REVIEW_VERSION
    const baseline = receipt.contractVersion === RL_APPROVED_MEANING_REVIEW_VERSION
    const applicability = receipt.contractVersion === RL_REQUIREMENT_APPLICABILITY_REVIEW_VERSION
    const schemaTitle = receipt.contractVersion === RL_SCHEMA_TITLE_REVIEW_VERSION
    const reasoning = receipt.contractVersion === RL_REASONING_REVIEW_VERSION
    const renderingCue = receipt.contractVersion === RL_RENDERING_CUE_REVIEW_VERSION
    if (latest?.stageKey !== 'RENDERED_EXPRESSION_RL' || latest.status !== 'FAILED'
      || latest.attemptNumber !== (reasoning ? 26 : renderingCue ? 25 : schemaTitle ? 22 : applicability ? 15 : baseline ? 12 : outline ? 10 : plain ? 9 : audit ? 5 : selected ? 4 : 1)
      || latest.failure?.failureCode !== 'RENDERED_EXPRESSION_RL_REQUIRED_CHANGE'
      || (outline ? latest.executionIdentity?.rlTransportReview?.contractVersion !== RL_PLAIN_SURFACE_REVIEW_VERSION
        || latest.executionIdentity.rlTransportReview.sourceOutputFingerprint !== receipt.sourceOutputFingerprint
        || latest.executionIdentity.rlTransportReview.selectedContractFingerprint !== receipt.selectedContractFingerprint
        || latest.executionIdentity.rlTransportReview.auditProjectionReceiptHash !== receipt.auditProjectionReceiptHash
        : audit ? latest.executionIdentity?.rlTransportReview?.contractVersion !== RL_SELECTED_OUTPUT_REVIEW_VERSION
        || latest.executionIdentity.rlTransportReview.sourceOutputFingerprint !== receipt.sourceOutputFingerprint
        || latest.executionIdentity.rlTransportReview.selectedContractFingerprint !== receipt.selectedContractFingerprint
        : reasoning ? latest.executionIdentity?.rlTransportReview?.contractVersion !== RL_RENDERING_CUE_REVIEW_VERSION
        : latest.executionIdentity?.rlTransportReview)
      || receipt.failedStageExecutionId !== latest.stageExecutionId || receipt.failedAttemptFingerprint !== latest.attemptFingerprint
      || source?.stageKey !== 'OUTPUT_SHAPING' || source.status !== 'SUCCEEDED'
      || receipt.sourceOutputFingerprint !== source.outputFingerprint
      || hashOutcomeQualityStageValue(source.outputSnapshot) !== source.outputFingerprint
      || latest.inputSnapshot?.sourceStage?.stageExecutionId !== source.stageExecutionId
      || latest.inputSnapshot.sourceStage.attemptFingerprint !== source.attemptFingerprint
      || latest.inputSnapshot.sourceStage.outputFingerprint !== source.outputFingerprint
      || (selected ? source.inputSnapshot?.evidenceToMeaning?.nativeStageOutput?.contractVersion !== 'native-review-chain-output.v4'
        || source.outputSnapshot?.expressionProfileVersion !== (reasoning || renderingCue ? 'native-readable-expression.v16' : schemaTitle ? 'native-readable-expression.v14' : applicability ? 'native-readable-expression.v8' : baseline ? 'native-readable-expression.v6' : plain ? 'native-readable-expression.v5' : 'native-readable-expression.v2')
        : source.inputSnapshot?.evidenceToMeaning?.nativeStageOutput?.contractVersion !== 'native-review-chain-output.v3')
      || ['tenantId', 'customerId', 'runtimeInstanceId', 'planId', 'planFingerprint', 'requestId', 'draftId', 'draftIterationId', 'qualityRunId']
        .some(key => String(source[key] || '') !== String(latest[key] || ''))) return false
    if (schemaTitle && (source.attemptNumber !== 15
      || source.outputFingerprint !== '13e05862662fa747a283562ffb022f3624bb5a0e1a6eb1ec45b905c8414495dd'
      || latest.attemptFingerprint !== '53950919e4681eb25b1b47c9cdd1452be83859f641ad7be4e7bb99b4b50941d1')) return false
    if (renderingCue && (source.attemptNumber !== 17
      || source.outputFingerprint !== '69d8845bc42ee3c2235bbdea8de9fce1e8c102575b15b6f741e562f4062b69a3'
      || latest.attemptFingerprint !== 'e4f95de77323cda9ed02aa79e69464d1af77984278be7a402cbcc263d84047d1')) return false
    if (reasoning && (source.attemptNumber !== 17
      || source.outputFingerprint !== '69d8845bc42ee3c2235bbdea8de9fce1e8c102575b15b6f741e562f4062b69a3'
      || latest.attemptFingerprint !== '3350d4df5b1a1d518d40a2a593ce6ef173835a6059faf9d76ea23eedd0c2418e'
      || receipt.invocationProfileHash !== hashOutcomeRlReasoningInvocationProfile(projectOutcomeRlReasoningInvocationProfile()))) return false
    assertNativeStageWitness(source.inputSnapshot.evidenceToMeaning, source.outputSnapshot)
    if (audit || outline) assertRlTransportReviewReceipt(latest.executionIdentity.rlTransportReview)
    return true
  } catch { return false }
}
export const buildRlTransportReviewReceipt = ({ latest, source, artifact, selectedContractFingerprint, auditProjectionReceiptHash, plainRenderedSurface = false, rendererFactsHash, approvedMeaningBaselineHash, approvedMeaningBaselineReceiptHash, schemaTitleReview = false, renderingCueReview = false, reasoningReview = false }) => {
  const receipt = { contractVersion: reasoningReview ? RL_REASONING_REVIEW_VERSION : renderingCueReview ? RL_RENDERING_CUE_REVIEW_VERSION : schemaTitleReview ? RL_SCHEMA_TITLE_REVIEW_VERSION : approvedMeaningBaselineReceiptHash ? RL_REQUIREMENT_APPLICABILITY_REVIEW_VERSION : approvedMeaningBaselineHash ? RL_APPROVED_MEANING_REVIEW_VERSION : rendererFactsHash ? RL_OUTLINE_REVIEW_VERSION : plainRenderedSurface ? RL_PLAIN_SURFACE_REVIEW_VERSION : auditProjectionReceiptHash ? RL_AUDIT_VIEW_REVIEW_VERSION : selectedContractFingerprint ? RL_SELECTED_OUTPUT_REVIEW_VERSION : RL_READABLE_TRANSPORT_VERSION, failedStageExecutionId: latest?.stageExecutionId,
    failedAttemptFingerprint: latest?.attemptFingerprint, sourceOutputFingerprint: source?.outputFingerprint,
    priorReviewHash: hashOutcomeQualityStageValue(artifact?.generatedOutput),
    priorRequestIdentity: artifact?.safeJson?.metadata?.requestIdentity,
    ...(selectedContractFingerprint ? { selectedContractFingerprint } : {}),
    ...(auditProjectionReceiptHash ? { auditProjectionVersion: plainRenderedSurface || rendererFactsHash ? 'rl-render-audit-projection.v2' : 'rl-render-audit-projection.v1', auditProjectionReceiptHash } : {}),
    ...(rendererFactsHash ? { rendererFactsHash } : {}),
    ...(approvedMeaningBaselineHash ? { approvedMeaningBaselineHash } : {}),
    ...(approvedMeaningBaselineReceiptHash ? { approvedMeaningBaselineReceiptHash } : {}),
    ...(reasoningReview ? { invocationProfileHash: hashOutcomeRlReasoningInvocationProfile(projectOutcomeRlReasoningInvocationProfile()) } : {}) }
  if (!isRlTransportReviewLineage({ receipt, latest, source })) fail()
  return receipt
}
export const assertRlTransportReviewSubmissionMetadata = ({ receipt, execution, metadata }) => {
  assertRlTransportReviewReceipt(receipt)
  const selected = isSelectedReview(receipt)
  if (metadata?.transportVersion !== ([RL_SCHEMA_TITLE_REVIEW_VERSION, RL_RENDERING_CUE_REVIEW_VERSION, RL_REASONING_REVIEW_VERSION].includes(receipt.contractVersion) ? 'rl-visible-quotation-review.v1' : receipt.contractVersion === RL_REQUIREMENT_APPLICABILITY_REVIEW_VERSION ? RL_REQUIREMENT_APPLICABILITY_VERSION : receipt.contractVersion === RL_APPROVED_MEANING_REVIEW_VERSION ? 'rl-approved-meaning-rendered.v1' : receipt.contractVersion === RL_OUTLINE_REVIEW_VERSION ? 'rl-plain-rendered-outline.v1' : receipt.contractVersion === RL_PLAIN_SURFACE_REVIEW_VERSION ? 'rl-plain-rendered-customer-surface.v1' : receipt.contractVersion === RL_AUDIT_VIEW_REVIEW_VERSION
    ? 'rl-rendered-candidate.v1' : selected ? 'rl-readable-candidate.v2' : RL_READABLE_TRANSPORT_VERSION)
    || (selected && (metadata.selectedOutputContractHash !== receipt.selectedContractFingerprint
      || execution?.executionEvidence?.providerContextContractVersion !== (isBaselineReview(receipt)
        ? APPROVED_MEANING_RL_CONTEXT_VERSION : 'fs-003-rendered-expression-rl-provider-safe-context.v0.4')))
    || (isAuditReview(receipt)
      && (metadata.auditProjectionVersion !== receipt.auditProjectionVersion
        || metadata.auditProjectionReceiptHash !== receipt.auditProjectionReceiptHash))) fail()
  if (isAuditReview(receipt)) {
    const captured = execution?.executionEvidence?.renderAuditProjection
    const fullReceipt = metadata.renderAuditProjectionReceipt
    const keys = ['contractVersion', 'originalContextHash', 'reviewContextHash', 'auditProjectionReceiptHash']
    if (!captured || Object.keys(captured).length !== keys.length || keys.some(key => !Object.hasOwn(captured, key))
      || captured.contractVersion !== receipt.auditProjectionVersion
      || captured.auditProjectionReceiptHash !== receipt.auditProjectionReceiptHash
      || !SHA256.test(captured.originalContextHash || '') || !SHA256.test(captured.reviewContextHash || '')
      || captured.originalContextHash !== metadata.contextHash
      || captured.originalContextHash !== fullReceipt?.originalContextHash
      || captured.reviewContextHash !== metadata.reviewContextHash
      || captured.reviewContextHash !== fullReceipt?.reviewContextHash) fail()
  }
  if (receipt.contractVersion === RL_OUTLINE_REVIEW_VERSION) {
    const captured = execution?.executionEvidence?.renderedOutline
    if (!captured || Object.keys(captured).length !== 2
      || captured.contractVersion !== 'safe-markdown-outline-facts.v1'
      || captured.rendererFactsHash !== receipt.rendererFactsHash
      || metadata.rendererFactsHash !== receipt.rendererFactsHash
      || metadata.rendererFactsReceipt?.rendererFactsHash !== receipt.rendererFactsHash) fail()
  }
  if (isBaselineReview(receipt)
    && (metadata.approvedMeaningBaselineHash !== receipt.approvedMeaningBaselineHash
      || execution?.executionEvidence?.approvedMeaningBaseline?.approvedMeaningBaselineHash !== receipt.approvedMeaningBaselineHash)) fail()
  if (isApplicabilityReview(receipt)) {
    const policyVersion = [RL_RENDERING_CUE_REVIEW_VERSION, RL_REASONING_REVIEW_VERSION].includes(receipt.contractVersion) ? RL_REQUIREMENT_APPLICABILITY_RENDERING_CUE_VERSION : receipt.contractVersion === RL_SCHEMA_TITLE_REVIEW_VERSION ? RL_REQUIREMENT_APPLICABILITY_TITLE_VERSION : RL_REQUIREMENT_APPLICABILITY_VERSION
    const captured = execution?.executionEvidence?.requirementApplicabilityReview
    if (!captured || Object.keys(captured).length !== 3 || captured.contractVersion !== policyVersion
      || captured.approvedMeaningBaselineReceiptHash !== receipt.approvedMeaningBaselineReceiptHash
      || metadata.applicabilityReviewVersion !== policyVersion
      || metadata.approvedMeaningBaselineReceiptHash !== receipt.approvedMeaningBaselineReceiptHash
      || !SHA256.test(captured.instructionsHash || '') || metadata.applicabilityInstructionsHash !== captured.instructionsHash) fail()
  }
  if (receipt.contractVersion === RL_REASONING_REVIEW_VERSION) {
    const expectedProfile = projectOutcomeRlReasoningInvocationProfile()
    const expectedHash = hashOutcomeRlReasoningInvocationProfile(expectedProfile)
    const captured = execution?.executionEvidence?.reasoningInvocation
    if (!captured || Object.keys(captured).length !== 2
      || hashOutcomeQualityStageValue(captured.invocationProfile) !== hashOutcomeQualityStageValue(expectedProfile)
      || captured.invocationProfileHash !== expectedHash || receipt.invocationProfileHash !== expectedHash
      || hashOutcomeQualityStageValue(metadata.invocationProfile) !== hashOutcomeQualityStageValue(expectedProfile)
      || metadata.invocationProfileHash !== expectedHash) fail()
  }
  return metadata
}
export const verifyRlTransportReviewRecords = async ({ receipt, latest, source, plan, identity, models, session }) => {
  if (!isRlTransportReviewLineage({ receipt, latest, source })) fail()
  const scope = { tenantId: plan.tenantId, customerId: plan.customerId, runtimeInstanceId: source.runtimeInstanceId }
  const read = query => {
    if (session && typeof query.session === 'function') query = query.session(session)
    return typeof query.lean === 'function' ? query.lean() : query
  }
  const [priorExecution, priorArtifact] = await Promise.all([
    read(models.GovernedReasoningExecution.findOne({ ...scope, executionId: latest.executionIdentity.grrExecutionId, status: 'COMPLETED' })),
    read(models.GovernedRuntimeArtifact.findOne({ ...scope, executionId: latest.executionIdentity.grrExecutionId,
      runtimeArtifactId: latest.executionIdentity.grrRuntimeArtifactId, status: 'GENERATED' })),
  ])
  if (!priorExecution || !priorArtifact || priorExecution.providerMode !== 'LIVE_TEST'
    || priorExecution.provider?.liveProvider !== true || priorArtifact.generatedOutput?.overallStatus !== 'FAIL'
    || hashOutcomeQualityStageValue(priorArtifact.generatedOutput) !== receipt.priorReviewHash
    || !priorArtifact.safeJson?.output || hashOutcomeQualityStageValue(priorArtifact.safeJson.output) !== receipt.priorReviewHash
    || priorArtifact.safeJson?.metadata?.requestIdentity !== receipt.priorRequestIdentity) fail()
  if (receipt.contractVersion === RL_PLAIN_SURFACE_REVIEW_VERSION || isBaselineReview(receipt)) {
    await verifyOutcomeRlRenderAuditSubmission({ source, plan, identity: latest.executionIdentity, models, session,
      ...(receipt.contractVersion === RL_REASONING_REVIEW_VERSION ? { plainSurfaceReviewReceipt: latest.executionIdentity.rlTransportReview } : {}) })
  }
  if ([RL_OUTLINE_REVIEW_VERSION, RL_REASONING_REVIEW_VERSION].includes(receipt.contractVersion)) {
    const previousReceipt = assertRlTransportReviewReceipt(latest.executionIdentity.rlTransportReview)
    const previousFailed = await read(models.OutcomeQualityStageExecution.findOne({ ...scope, planId: plan.planId,
      stageExecutionId: previousReceipt.failedStageExecutionId }))
    await verifyRlTransportReviewRecords({ receipt: previousReceipt, latest: previousFailed, source, plan,
      identity: latest.executionIdentity, models, session })
  }
  if (isSelectedReview(receipt)) {
    const { buildOutcomeSelectedOutputReviewContract, loadOutcomeSelectedOutputReviewDocuments } = await import('./outcomeSelectedOutputReviewContract.js')
    const { readRuntimeEvidenceToMeaningProviderProjection } = await import('./outcomeRuntimeEvidenceToMeaningService.js')
    const { loadOutcomeKnowledgePackVersionContent } = await import('./outcomeKnowledgePackRegistryService.js')
    const selectedOutputContract = buildOutcomeSelectedOutputReviewContract({ plan, projection: readRuntimeEvidenceToMeaningProviderProjection(plan) })
    const selectedOutputDocuments = await loadOutcomeSelectedOutputReviewDocuments({ contract: selectedOutputContract,
      loadPackContent: args => (models.loadPackContent || loadOutcomeKnowledgePackVersionContent)({ ...args, session }) })
    if (!selectedOutputDocuments.length || hashOutcomeQualityStageValue(selectedOutputContract) !== receipt.selectedContractFingerprint) fail()
  }
  let auditOmissions
  if (isAuditReview(receipt)) {
    const { readRuntimeEvidenceToMeaningProviderProjection } = await import('./outcomeRuntimeEvidenceToMeaningService.js')
    auditOmissions = buildOutcomeRlAuditOmissionReceipt(readRuntimeEvidenceToMeaningProviderProjection(plan),
      isPlainReview(receipt) ? { version: 'rl-render-audit-projection.v2',
        nativeExpression: source.inputSnapshot?.evidenceToMeaning?.nativeStageOutput?.expression } : {})
    if (hashOutcomeQualityStageValue(auditOmissions) !== receipt.auditProjectionReceiptHash
      || !SHA256.test(priorArtifact.safeJson.metadata.contextHash || '')) fail()
  }
  if (receipt.contractVersion === RL_OUTLINE_REVIEW_VERSION) {
    const { readRuntimeEvidenceToMeaningProviderProjection } = await import('./outcomeRuntimeEvidenceToMeaningService.js')
    const { projectOutcomeRenderedExpressionRlCandidate } = await import('./outcomeRenderedExpressionRlProviderSafeContextService.js')
    const projection = readRuntimeEvidenceToMeaningProviderProjection(plan)
    const candidate = projectOutcomeRenderedExpressionRlCandidate(source, projection)
    const expectedFacts = buildOutcomeRlRendererFacts(buildOutcomeRlRenderedSurfaceCandidate(candidate,
      { profileVersion: source.outputSnapshot.expressionProfileVersion, projection }))
    if (hashOutcomeRlRendererFacts(expectedFacts) !== receipt.rendererFactsHash) fail()
  }
  if (isBaselineReview(receipt)) {
    const { readRuntimeEvidenceToMeaningProviderProjection } = await import('./outcomeRuntimeEvidenceToMeaningService.js')
    const baseline = await loadOutcomeApprovedMeaningBaseline({ plan, sourceStageExecution: source,
      projection: readRuntimeEvidenceToMeaningProviderProjection(plan), models, session })
    if (hashOutcomeApprovedMeaningBaseline(baseline) !== receipt.approvedMeaningBaselineHash) fail()
    if (isApplicabilityReview(receipt)
      && projectOutcomeRlRequirementApplicabilityReceipt(baseline).approvedMeaningBaselineReceiptHash !== receipt.approvedMeaningBaselineReceiptHash) fail()
  }
  if (receipt.contractVersion === RL_REASONING_REVIEW_VERSION) {
    await verifyOutcomeRlReasoningRequest({ receipt, source, plan, models, session, priorExecution, priorArtifact })
  }
  if (!identity) return receipt
  const [execution, artifact] = await Promise.all([
    read(models.GovernedReasoningExecution.findOne({ ...scope, executionId: identity.grrExecutionId, status: 'COMPLETED' })),
    read(models.GovernedRuntimeArtifact.findOne({ ...scope, executionId: identity.grrExecutionId,
      runtimeArtifactId: identity.grrRuntimeArtifactId, status: 'GENERATED' })),
  ])
  const metadata = artifact?.safeJson?.metadata
  const { projectOutcomeRenderedExpressionRlCandidate } = await import('./outcomeRenderedExpressionRlProviderSafeContextService.js')
  const { readRuntimeEvidenceToMeaningProviderProjection } = await import('./outcomeRuntimeEvidenceToMeaningService.js')
  const candidate = projectOutcomeRenderedExpressionRlCandidate(source, readRuntimeEvidenceToMeaningProviderProjection(plan))
  const candidateHash = createHash('sha256').update(JSON.stringify(candidate)).digest('hex')
  assertRlTransportReviewSubmissionMetadata({ receipt, execution, metadata })
  if (receipt.contractVersion === RL_REASONING_REVIEW_VERSION) {
    await verifyOutcomeRlReasoningRequest({ receipt, source, plan, models, session, priorExecution, priorArtifact, execution, metadata, identity })
  }
  if (auditOmissions) {
    const audit = metadata.renderAuditProjectionReceipt
    const expectedKeys = ['contractVersion', 'omissions', 'originalContextHash', 'reviewContextHash']
    if (!audit || Object.keys(audit).length !== expectedKeys.length || expectedKeys.some(key => !Object.hasOwn(audit, key))
      || hashOutcomeQualityStageValue({ contractVersion: audit.contractVersion, omissions: audit.omissions }) !== receipt.auditProjectionReceiptHash
      || (receipt.contractVersion !== RL_APPROVED_MEANING_REVIEW_VERSION && audit.originalContextHash !== priorArtifact.safeJson.metadata.contextHash)
      || metadata.contextHash !== audit.originalContextHash
      || !SHA256.test(audit.reviewContextHash || '') || metadata.reviewContextHash !== audit.reviewContextHash) fail()
  }
  if (!execution || !artifact || execution.providerMode !== 'LIVE_TEST' || execution.provider?.liveProvider !== true
    || execution.idempotencyKey === priorExecution.idempotencyKey
    || !execution.idempotencyKey?.startsWith(`RENDERED_EXPRESSION_RL:${plan.planId}:v${plan.planVersion}:`)
    || identity.grrExecutionId === latest.executionIdentity.grrExecutionId
    || metadata.candidateHash !== candidateHash
    || !SHA256.test(metadata.contextHash || '') || !SHA256.test(metadata.requestIdentity || '')
    || metadata.requestIdentity === receipt.priorRequestIdentity) fail()
  if (isPlainReview(receipt) && receipt.contractVersion !== RL_APPROVED_MEANING_REVIEW_VERSION) {
    const previous = priorArtifact.safeJson.metadata
    if (['candidateHash', 'renderedSurfaceHash', 'contextHash', 'reviewContextHash', 'wireViewHash',
      'selectedOutputContractHash', 'auditProjectionVersion', 'auditProjectionReceiptHash']
      .some(key => metadata[key] !== previous[key])
      || hashOutcomeQualityStageValue(execution.executionEvidence?.renderedSurfaceProjection)
        !== hashOutcomeQualityStageValue(priorExecution.executionEvidence?.renderedSurfaceProjection)
      || hashOutcomeQualityStageValue(execution.executionEvidence?.renderAuditProjection)
        !== hashOutcomeQualityStageValue(priorExecution.executionEvidence?.renderAuditProjection)) fail()
    await verifyOutcomeRlRenderAuditSubmission({ source, plan, identity, models, session, plainSurfaceReviewReceipt: receipt })
  }
  if (isApplicabilityReview(receipt)
    && (metadata.rendererFactsHash !== priorArtifact.safeJson.metadata.rendererFactsHash
      || metadata.approvedMeaningBaselineHash !== priorArtifact.safeJson.metadata.approvedMeaningBaselineHash
      || receipt.approvedMeaningBaselineReceiptHash !== hashOutcomeQualityStageValue(priorArtifact.safeJson.metadata.approvedMeaningBaselineReceipt))) fail()
  if (receipt.contractVersion === RL_APPROVED_MEANING_REVIEW_VERSION) {
    if (['candidateHash', 'renderedSurfaceHash', 'rendererFactsHash', 'selectedOutputContractHash', 'auditProjectionVersion', 'auditProjectionReceiptHash']
      .some(key => metadata[key] !== priorArtifact.safeJson.metadata[key])) fail()
    await verifyOutcomeRlRenderAuditSubmission({ source, plan, identity, models, session, plainSurfaceReviewReceipt: receipt })
  }
  return receipt
}

// A new presentation may retain the policy of its verified failed review;
// this does not create or invent a same-candidate correction receipt.
export const assertOutcomeInheritedSchemaTitlePolicy = async ({ source, plan, models, session }) => {
  const contract = source?.outputSnapshot?.expressionProfileVersion === 'native-readable-expression.v15'
    ? { ancestorId: 'outcome_quality_stage_52a0278a-715b-4f24-bb27-505695c335d4',
      ancestorFingerprint: 'defead9f2003f269f058f668d2187eaf2605d366c73ecd782b758cbf1d981315',
      priorOutputFingerprint: '13e05862662fa747a283562ffb022f3624bb5a0e1a6eb1ec45b905c8414495dd',
      priorProfile: 'native-readable-expression.v14', ancestorAttempt: 23, titleReceipt: true }
    : source?.outputSnapshot?.expressionProfileVersion === 'native-readable-expression.v16'
    ? { ancestorId: 'outcome_quality_stage_72193893-1441-45c0-b920-65f8eb4ef8c7',
      ancestorFingerprint: '1f6c06f217a3107aecfcc8f59a7c6b1d4178035edc4b473b518f590ab0522336',
      priorOutputFingerprint: 'e53a7c9123d42595b26746e4d51f57390a6995183795c61bddb9f766768fe40b',
      priorProfile: 'native-readable-expression.v15', ancestorAttempt: 24, titleReceipt: false }
    : null
  if (source?.stageKey !== 'OUTPUT_SHAPING' || source.status !== 'SUCCEEDED'
    || hashOutcomeQualityStageValue(source.outputSnapshot) !== source.outputFingerprint
    || !contract || source.outputSnapshot.remediationSourceStageExecutionId !== contract.ancestorId
    || source.outputSnapshot.remediationSourceAttemptFingerprint !== contract.ancestorFingerprint
    || source.outputSnapshot.revisionOfOutputFingerprint !== contract.priorOutputFingerprint) fail()
  assertNativeStageWitness(source.inputSnapshot.evidenceToMeaning, source.outputSnapshot)
  const read = id => {
    let query = models.OutcomeQualityStageExecution.findOne({ tenantId: plan.tenantId, customerId: plan.customerId,
      runtimeInstanceId: source.runtimeInstanceId, planId: plan.planId, stageExecutionId: id })
    if (session && typeof query.session === 'function') query = query.session(session)
    return typeof query.lean === 'function' ? query.lean() : query
  }
  const ancestor = await read(source.outputSnapshot.remediationSourceStageExecutionId)
  const prior = await read(source.outputSnapshot.revisionOfStageExecutionId)
  if (!ancestor || !prior || ancestor.status !== 'FAILED' || ancestor.attemptNumber !== contract.ancestorAttempt
    || ancestor.failure?.failureCode !== 'RENDERED_EXPRESSION_RL_REQUIRED_CHANGE'
    || hashOutcomeQualityStageValue(ancestor.inputSnapshot) !== ancestor.inputFingerprint
    || ancestor.attemptFingerprint !== source.outputSnapshot.remediationSourceAttemptFingerprint
    || prior.outputFingerprint !== source.outputSnapshot.revisionOfOutputFingerprint
    || prior.outputSnapshot?.expressionProfileVersion !== contract.priorProfile
    || source.predecessorStageExecutionId !== prior.stageExecutionId
    || source.predecessorAttemptFingerprint !== prior.attemptFingerprint
    || ['tenantId', 'customerId', 'runtimeInstanceId', 'planId', 'planFingerprint', 'requestId', 'draftId', 'draftIterationId', 'qualityRunId']
      .some(key => String(source[key] || '') !== String(ancestor[key] || '') || String(source[key] || '') !== String(prior[key] || ''))
    || ancestor.inputSnapshot?.sourceStage?.stageExecutionId !== prior.stageExecutionId) fail()
  if (contract.titleReceipt) {
    const receipt = assertRlTransportReviewReceipt(ancestor.executionIdentity?.rlTransportReview)
    if (receipt.contractVersion !== RL_SCHEMA_TITLE_REVIEW_VERSION) fail()
    const failed = await read(receipt.failedStageExecutionId)
    await verifyRlTransportReviewRecords({ receipt, latest: failed, source: prior, plan,
      identity: ancestor.executionIdentity, models, session })
  } else {
    if (ancestor.executionIdentity?.rlTransportReview) fail()
    await verifyOutcomeRlRenderAuditSubmission({ source: prior, plan, identity: ancestor.executionIdentity, models, session })
  }
  return RL_REQUIREMENT_APPLICABILITY_TITLE_VERSION
}

// Normal fresh native reviews have no same-candidate retry receipt. Their
// provider view is instead bound to the server's captured pre-dispatch hashes.
export const verifyOutcomeRlRenderAuditSubmission = async ({ source, plan, identity, models, session, plainSurfaceReviewReceipt }) => {
  const scope = { tenantId: plan.tenantId, customerId: plan.customerId, runtimeInstanceId: source.runtimeInstanceId }
  const read = query => {
    if (session && typeof query.session === 'function') query = query.session(session)
    return typeof query.lean === 'function' ? query.lean() : query
  }
  const [execution, artifact] = await Promise.all([
    read(models.GovernedReasoningExecution.findOne({ ...scope, executionId: identity.grrExecutionId, status: 'COMPLETED' })),
    read(models.GovernedRuntimeArtifact.findOne({ ...scope, executionId: identity.grrExecutionId,
      runtimeArtifactId: identity.grrRuntimeArtifactId, status: 'GENERATED' })),
  ])
  const metadata = artifact?.safeJson?.metadata
  const captured = execution?.executionEvidence?.renderAuditProjection
  const surfaceCapture = execution?.executionEvidence?.renderedSurfaceProjection
  const baselineCapture = execution?.executionEvidence?.approvedMeaningBaseline
  const applicabilityCapture = execution?.executionEvidence?.requirementApplicabilityReview
  const withApplicability = applicabilityCapture !== undefined
  const withBaseline = baselineCapture !== undefined
  const profile = source.outputSnapshot?.expressionProfileVersion
  const evidenceLocation = profile === 'native-readable-expression.v17'
  const contextualCitations = profile === 'native-readable-expression.v16' || evidenceLocation
  const quoteLeadIn = profile === 'native-readable-expression.v15' || contextualCitations
  if (quoteLeadIn && applicabilityCapture?.contractVersion !== RL_REQUIREMENT_APPLICABILITY_TITLE_VERSION
    && !(contextualCitations && applicabilityCapture?.contractVersion === RL_REQUIREMENT_APPLICABILITY_RENDERING_CUE_VERSION
      && ([RL_RENDERING_CUE_REVIEW_VERSION, RL_REASONING_REVIEW_VERSION].includes(plainSurfaceReviewReceipt?.contractVersion) || evidenceLocation))) fail()
  const labelledQuotes = profile === 'native-readable-expression.v14' || quoteLeadIn
  const answerSummary = profile === 'native-readable-expression.v13' || labelledQuotes
  const visibleQuotations = ['native-readable-expression.v11', 'native-readable-expression.v12', 'native-readable-expression.v13', 'native-readable-expression.v14', 'native-readable-expression.v15', 'native-readable-expression.v16', 'native-readable-expression.v17'].includes(profile)
  const portable = profile === 'native-readable-expression.v10' || visibleQuotations
  const aligned = profile === 'native-readable-expression.v9' || portable
  const document = profile === 'native-readable-expression.v8' || aligned
  const accessible = profile === 'native-readable-expression.v7' || document
  const navigation = profile === 'native-readable-expression.v6' || accessible
  const receiptBoundPlain = plainSurfaceReviewReceipt !== undefined
  const plain = receiptBoundPlain || navigation || withBaseline
  const outline = plainSurfaceReviewReceipt?.contractVersion === RL_OUTLINE_REVIEW_VERSION || navigation || withBaseline
  if (receiptBoundPlain && (!isPlainReview(assertRlTransportReviewReceipt(plainSurfaceReviewReceipt))
    || profile !== ([RL_RENDERING_CUE_REVIEW_VERSION, RL_REASONING_REVIEW_VERSION].includes(plainSurfaceReviewReceipt?.contractVersion) ? 'native-readable-expression.v16' : plainSurfaceReviewReceipt?.contractVersion === RL_SCHEMA_TITLE_REVIEW_VERSION ? 'native-readable-expression.v14' : plainSurfaceReviewReceipt?.contractVersion === RL_REQUIREMENT_APPLICABILITY_REVIEW_VERSION ? 'native-readable-expression.v8' : plainSurfaceReviewReceipt?.contractVersion === RL_APPROVED_MEANING_REVIEW_VERSION ? 'native-readable-expression.v6' : 'native-readable-expression.v5')
    || plainSurfaceReviewReceipt.sourceOutputFingerprint !== source.outputFingerprint)) fail()
  const recipeProfile = ['native-readable-expression.v3', 'native-readable-expression.v4', 'native-readable-expression.v5', 'native-readable-expression.v6', 'native-readable-expression.v7', 'native-readable-expression.v8', 'native-readable-expression.v9', 'native-readable-expression.v10', 'native-readable-expression.v11', 'native-readable-expression.v12', 'native-readable-expression.v13', 'native-readable-expression.v14', 'native-readable-expression.v15', 'native-readable-expression.v16', 'native-readable-expression.v17'].includes(profile)
  const surfaceVersion = evidenceLocation ? RL_EVIDENCE_LOCATION_RENDERED_SURFACE_PROJECTION_VERSION : contextualCitations ? RL_CONTEXTUAL_CITATION_RENDERED_SURFACE_PROJECTION_VERSION : quoteLeadIn ? RL_QUOTE_LEAD_IN_RENDERED_SURFACE_PROJECTION_VERSION : labelledQuotes ? RL_LABELLED_QUOTE_RENDERED_SURFACE_PROJECTION_VERSION : answerSummary ? RL_ANSWER_SUMMARY_RENDERED_SURFACE_PROJECTION_VERSION : visibleQuotations ? RL_VISIBLE_QUOTATION_RENDERED_SURFACE_PROJECTION_VERSION : portable ? RL_PORTABLE_RENDERED_SURFACE_PROJECTION_VERSION : aligned ? RL_SECTION_ALIGNED_RENDERED_SURFACE_PROJECTION_VERSION : document ? RL_DOCUMENT_RENDERED_SURFACE_PROJECTION_VERSION : accessible ? RL_ACCESSIBLE_RENDERED_SURFACE_PROJECTION_VERSION : navigation ? RL_NAVIGATION_RENDERED_SURFACE_PROJECTION_VERSION : profile === 'native-readable-expression.v5' ? RL_SCOPED_RENDERED_SURFACE_PROJECTION_VERSION : RL_RENDERED_SURFACE_PROJECTION_VERSION
  if (!recipeProfile && !captured && !surfaceCapture && !metadata?.auditProjectionVersion) return
  const { readRuntimeEvidenceToMeaningProviderProjection } = await import('./outcomeRuntimeEvidenceToMeaningService.js')
  const { projectOutcomeRenderedExpressionRlCandidate } = await import('./outcomeRenderedExpressionRlProviderSafeContextService.js')
  const { buildOutcomeSelectedOutputReviewContract, loadOutcomeSelectedOutputReviewDocuments } = await import('./outcomeSelectedOutputReviewContract.js')
  const { loadOutcomeKnowledgePackVersionContent } = await import('./outcomeKnowledgePackRegistryService.js')
  const projection = readRuntimeEvidenceToMeaningProviderProjection(plan)
  const selectedOutputContract = buildOutcomeSelectedOutputReviewContract({ plan, projection })
  await loadOutcomeSelectedOutputReviewDocuments({ contract: selectedOutputContract,
    loadPackContent: args => (models.loadPackContent || loadOutcomeKnowledgePackVersionContent)({ ...args, session }) })
  const expected = buildOutcomeRlAuditOmissionReceipt(projection, recipeProfile
    ? { version: 'rl-render-audit-projection.v2', nativeExpression: source.inputSnapshot?.evidenceToMeaning?.nativeStageOutput?.expression } : {})
  const expectedHash = hashOutcomeQualityStageValue(expected)
  const fullReceipt = metadata?.renderAuditProjectionReceipt
  const capturedKeys = ['contractVersion', 'originalContextHash', 'reviewContextHash', 'auditProjectionReceiptHash']
  const fullKeys = ['contractVersion', 'omissions', 'originalContextHash', 'reviewContextHash']
  const candidate = projectOutcomeRenderedExpressionRlCandidate(source, projection)
  if (!execution || !artifact || execution.providerMode !== 'LIVE_TEST' || execution.provider?.liveProvider !== true
    || !captured || Object.keys(captured).length !== capturedKeys.length || capturedKeys.some(key => !Object.hasOwn(captured, key))
    || !fullReceipt || Object.keys(fullReceipt).length !== fullKeys.length || fullKeys.some(key => !Object.hasOwn(fullReceipt, key))
    || captured.contractVersion !== expected.contractVersion || fullReceipt.contractVersion !== expected.contractVersion
    || metadata.auditProjectionVersion !== expected.contractVersion || captured.auditProjectionReceiptHash !== expectedHash
    || metadata.auditProjectionReceiptHash !== expectedHash
    || hashOutcomeQualityStageValue({ contractVersion: fullReceipt.contractVersion, omissions: fullReceipt.omissions }) !== expectedHash
    || !SHA256.test(captured.originalContextHash || '') || !SHA256.test(captured.reviewContextHash || '')
    || captured.originalContextHash !== metadata.contextHash || captured.originalContextHash !== fullReceipt.originalContextHash
    || captured.reviewContextHash !== metadata.reviewContextHash || captured.reviewContextHash !== fullReceipt.reviewContextHash
    || metadata.transportVersion !== (visibleQuotations ? 'rl-visible-quotation-review.v1' : withApplicability ? RL_REQUIREMENT_APPLICABILITY_VERSION : withBaseline ? 'rl-approved-meaning-rendered.v1' : outline
      ? 'rl-plain-rendered-outline.v1' : plain ? 'rl-plain-rendered-customer-surface.v1' : surfaceCapture ? surfaceVersion
      : recipeProfile ? 'rl-rendered-candidate.v2' : 'rl-rendered-candidate.v1')
    || execution.executionEvidence?.providerContextContractVersion !== (withBaseline ? APPROVED_MEANING_RL_CONTEXT_VERSION : 'fs-003-rendered-expression-rl-provider-safe-context.v0.4')
    || metadata.selectedOutputContractHash !== hashOutcomeQualityStageValue(selectedOutputContract)
    || metadata.candidateHash !== createHash('sha256').update(JSON.stringify(candidate)).digest('hex')
    || !SHA256.test(metadata.requestIdentity || '')) fail()
  if (['native-readable-expression.v4', 'native-readable-expression.v5', 'native-readable-expression.v6', 'native-readable-expression.v7', 'native-readable-expression.v8', 'native-readable-expression.v9', 'native-readable-expression.v10', 'native-readable-expression.v11', 'native-readable-expression.v12', 'native-readable-expression.v13', 'native-readable-expression.v14', 'native-readable-expression.v15', 'native-readable-expression.v16', 'native-readable-expression.v17'].includes(profile) || surfaceCapture || metadata.renderedSurfaceProjectionReceipt) {
    const surfaceReceipt = metadata.renderedSurfaceProjectionReceipt
    const surfaceKeys = ['contractVersion', 'sourceCandidateHash', 'renderedSurfaceHash', 'originalContextHash', 'reviewContextHash', 'renderer',
      ...(navigation ? ['navigationMove'] : []), ...(aligned ? ['sectionLayout'] : [])]
    const surfaceHash = createHash('sha256').update(JSON.stringify(buildOutcomeRlRenderedSurfaceCandidate(candidate, { profileVersion: profile, projection }))).digest('hex')
    if (!surfaceCapture || Object.keys(surfaceCapture).length !== surfaceKeys.length || surfaceKeys.some(key => !Object.hasOwn(surfaceCapture, key))
      || !surfaceReceipt || hashOutcomeQualityStageValue(surfaceReceipt) !== hashOutcomeQualityStageValue(surfaceCapture)
      || surfaceCapture.contractVersion !== surfaceVersion
      || surfaceCapture.sourceCandidateHash !== metadata.candidateHash
      || surfaceCapture.renderedSurfaceHash !== surfaceHash || metadata.renderedSurfaceHash !== surfaceHash
      || surfaceCapture.originalContextHash !== captured.originalContextHash
      || !SHA256.test(surfaceCapture.reviewContextHash || '') || (!visibleQuotations && metadata.wireViewHash !== surfaceCapture.reviewContextHash)
      || hashOutcomeQualityStageValue(surfaceCapture.renderer) !== hashOutcomeQualityStageValue(outcomeRlCustomerMarkdownRendererForProfile(profile))) fail()
    if (navigation && hashOutcomeQualityStageValue(surfaceCapture.navigationMove)
      !== hashOutcomeQualityStageValue(buildGovernedDraftNavigationMoveReceipt(candidate))) fail()
    if (aligned && hashOutcomeQualityStageValue(surfaceCapture.sectionLayout)
      !== hashOutcomeQualityStageValue(buildGovernedDraftSectionLayoutReceipt(candidate, { profileVersion: profile }))) fail()
  }
  if (outline) {
    const canonicalSurface = buildOutcomeRlRenderedSurfaceCandidate(candidate, { profileVersion: profile, projection })
    const facts = buildOutcomeRlRendererFacts(canonicalSurface, {
      version: outcomeRlRendererFactsVersionForProfile(profile),
    })
    const factsHash = hashOutcomeRlRendererFacts(facts)
    const expectedReceipt = { contractVersion: facts.contractVersion, rendererFactsHash: factsHash,
      sourceCandidateHash: facts.sourceCandidateHash, markdownHash: facts.markdownHash, renderer: facts.renderer }
    const capturedOutline = execution.executionEvidence?.renderedOutline
    if ((plainSurfaceReviewReceipt?.contractVersion === RL_OUTLINE_REVIEW_VERSION && factsHash !== plainSurfaceReviewReceipt.rendererFactsHash) || metadata.rendererFactsHash !== factsHash
      || !capturedOutline || Object.keys(capturedOutline).length !== 2
      || capturedOutline.contractVersion !== facts.contractVersion || capturedOutline.rendererFactsHash !== factsHash
      || hashOutcomeQualityStageValue(metadata.rendererFactsReceipt) !== hashOutcomeQualityStageValue(expectedReceipt)) fail()
    const visibleCapture = execution.executionEvidence?.visibleQuotationReview
    if (visibleQuotations) {
      const expected = projectOutcomeRlVisibleQuotationCandidate(canonicalSurface, facts).receipt
      const keys = [...Object.keys(expected), 'renderedViewHash', 'providerViewHash']
      if (!withApplicability || !visibleCapture || Object.keys(visibleCapture).length !== keys.length
        || keys.some(key => !Object.hasOwn(visibleCapture, key))
        || Object.entries(expected).some(([key, value]) => visibleCapture[key] !== value)
        || visibleCapture.renderedViewHash !== surfaceCapture.reviewContextHash
        || !SHA256.test(visibleCapture.providerViewHash || '') || visibleCapture.providerViewHash !== metadata.wireViewHash
        || metadata.providerCandidateHash !== expected.projectedCandidateHash
        || hashOutcomeQualityStageValue(metadata.visibleQuotationReviewReceipt) !== hashOutcomeQualityStageValue(visibleCapture)) fail()
    } else if (visibleCapture !== undefined || metadata.visibleQuotationReviewReceipt !== undefined || metadata.providerCandidateHash !== undefined) fail()
  }
  if (withBaseline || metadata.approvedMeaningBaselineHash || metadata.approvedMeaningBaselineReceipt) {
    if (!withBaseline) fail()
    const baseline = await loadOutcomeApprovedMeaningBaseline({ plan, sourceStageExecution: source, projection, models, session })
    const expectedReceipt = projectOutcomeApprovedMeaningBaselineReceipt(baseline)
    if (hashOutcomeQualityStageValue(baselineCapture) !== hashOutcomeQualityStageValue(expectedReceipt)
      || hashOutcomeQualityStageValue(metadata.approvedMeaningBaselineReceipt) !== hashOutcomeQualityStageValue(expectedReceipt)
      || metadata.approvedMeaningBaselineHash !== expectedReceipt.approvedMeaningBaselineHash) fail()
    if (withApplicability || metadata.applicabilityReviewVersion || metadata.approvedMeaningBaselineReceiptHash || metadata.applicabilityInstructionsHash) {
      if (![RL_REQUIREMENT_APPLICABILITY_VERSION, RL_REQUIREMENT_APPLICABILITY_TITLE_VERSION, RL_REQUIREMENT_APPLICABILITY_RENDERING_CUE_VERSION].includes(applicabilityCapture?.contractVersion)
        || (applicabilityCapture.contractVersion === RL_REQUIREMENT_APPLICABILITY_TITLE_VERSION
          && !(profile === 'native-readable-expression.v14' && plainSurfaceReviewReceipt?.contractVersion === RL_SCHEMA_TITLE_REVIEW_VERSION) && !quoteLeadIn)
        || (applicabilityCapture.contractVersion === RL_REQUIREMENT_APPLICABILITY_RENDERING_CUE_VERSION
          && !(evidenceLocation || (profile === 'native-readable-expression.v16' && [RL_RENDERING_CUE_REVIEW_VERSION, RL_REASONING_REVIEW_VERSION].includes(plainSurfaceReviewReceipt?.contractVersion))))) fail()
      if (evidenceLocation) await assertOutcomeInheritedReasoningPolicy({ source, plan, models, session })
      else if (quoteLeadIn) await assertOutcomeInheritedSchemaTitlePolicy({ source, plan, models, session })
      const expectedPolicy = projectOutcomeRlRequirementApplicabilityReceipt(baseline, { version: applicabilityCapture.contractVersion })
      if (!withApplicability || !applicabilityCapture || Object.keys(applicabilityCapture).length !== 3
        || hashOutcomeQualityStageValue(applicabilityCapture) !== hashOutcomeQualityStageValue(expectedPolicy)
        || metadata.applicabilityReviewVersion !== expectedPolicy.contractVersion
        || metadata.approvedMeaningBaselineReceiptHash !== expectedPolicy.approvedMeaningBaselineReceiptHash
        || metadata.applicabilityInstructionsHash !== expectedPolicy.instructionsHash) fail()
    }
  }
  if (evidenceLocation) {
    if (plainSurfaceReviewReceipt || !withApplicability || applicabilityCapture.contractVersion !== RL_REQUIREMENT_APPLICABILITY_RENDERING_CUE_VERSION) fail()
    const expectedProfile = projectOutcomeRlReasoningInvocationProfile()
    const expectedHash = hashOutcomeRlReasoningInvocationProfile(expectedProfile)
    const invocation = execution?.executionEvidence?.reasoningInvocation
    if (!invocation || Object.keys(invocation).length !== 2
      || hashOutcomeQualityStageValue(invocation.invocationProfile) !== hashOutcomeQualityStageValue(expectedProfile)
      || invocation.invocationProfileHash !== expectedHash || metadata.invocationProfileHash !== expectedHash
      || hashOutcomeQualityStageValue(metadata.invocationProfile) !== hashOutcomeQualityStageValue(expectedProfile)) fail()
    await verifyOutcomeRlReasoningRequest({ source, plan, models, session, execution, metadata, identity })
  }
  if (withApplicability && !withBaseline) fail()
}

// Rebuild both requests from canonical sources; the only invocation delta is low effort.
const verifyOutcomeRlReasoningRequest = async ({ receipt, source, plan, models, session, priorExecution, priorArtifact, execution, metadata, identity }) => {
  const { readRuntimeEvidenceToMeaningProviderProjection } = await import('./outcomeRuntimeEvidenceToMeaningService.js')
  const { buildOutcomeSelectedOutputReviewContract, loadOutcomeSelectedOutputReviewDocuments } = await import('./outcomeSelectedOutputReviewContract.js')
  const { loadOutcomeKnowledgePackVersionContent } = await import('./outcomeKnowledgePackRegistryService.js')
  const { loadOutcomeMethodDocument, projectOutcomeMethodDocumentReceipt } = await import('./outcomeMethodDocumentService.js')
  const { normalizeOutcomeRenderedExpressionRlMethodSelection, buildOutcomeRenderedExpressionRlProviderInput } = await import('./outcomeRenderedExpressionRlExecutionService.js')
  const { buildOutcomeStudioProviderSafeRequest } = await import('./outcomeStudioProviderSafeContextService.js')
  const { buildOutcomeRenderedExpressionRlProviderSafeContext } = await import('./outcomeRenderedExpressionRlProviderSafeContextService.js')
  const { prepareOutcomeRenderedExpressionRlRequest } = await import('./openAiOutcomeRenderedExpressionRlProviderAdapter.js')
  const projection = readRuntimeEvidenceToMeaningProviderProjection(plan)
  const stage = plan.payload.stagePlan.find(row => row.stageKey === 'RENDERED_EXPRESSION_RL')
  if (!stage || stage.assignedActivationIds?.length !== 1) fail()
  const pack = plan.payload.resolution.selectedPacks.find(row => row.activationId === stage.assignedActivationIds[0])
  const loadPackContent = args => (models.loadPackContent || loadOutcomeKnowledgePackVersionContent)({ ...args, session })
  const methodDocument = await loadOutcomeMethodDocument({ role: 'RL', selection: normalizeOutcomeRenderedExpressionRlMethodSelection(pack), loadPackContent })
  const actualMethodReceipts = (priorExecution || execution)?.executionEvidence?.methodDocumentReceipts
  if (hashOutcomeQualityStageValue(actualMethodReceipts) !== hashOutcomeQualityStageValue([projectOutcomeMethodDocumentReceipt(methodDocument)])) fail()
  const selectedOutputContract = buildOutcomeSelectedOutputReviewContract({ plan, projection })
  const selectedOutputDocuments = await loadOutcomeSelectedOutputReviewDocuments({ contract: selectedOutputContract, loadPackContent })
  const approvedMeaningBaseline = await loadOutcomeApprovedMeaningBaseline({ plan, sourceStageExecution: source, projection, models, session })
  const providerDescriptor = { providerKey: 'openai', model: 'gpt-5.2', providerMode: 'LIVE_TEST', environment: 'TEST', safeContextPolicyKey: 'OUTCOME_STUDIO_PROVIDER_SAFE_CONTEXT_V1', failurePosture: 'FAIL_CLOSED' }
  const context = buildOutcomeRenderedExpressionRlProviderSafeContext({ methodDocument, knowledgeSelection: [{ versionId: methodDocument.source.versionId }], providerDescriptor,
    safeRequest: buildOutcomeStudioProviderSafeRequest({ providerDescriptor, providerInput: buildOutcomeRenderedExpressionRlProviderInput(source, { selectedOutputReview: true, selectedOutputTypeKey: selectedOutputContract.outputTypeKey }) }),
    sourceStageExecution: source, targetStageKey: 'RENDERED_EXPRESSION_RL', selectedOutputContract, selectedOutputDocuments, evidenceToMeaning: projection,
    approvedMeaningBaseline, renderAuditProjection: true, renderedSurface: true, renderedOutline: true, applicabilityReview: true,
    applicabilityPolicyVersion: RL_REQUIREMENT_APPLICABILITY_RENDERING_CUE_VERSION, visibleQuotations: true })
  const options = { readableCandidate: true, renderAuditProjection: true, renderedSurface: true, plainRenderedSurface: true, renderedOutline: true, applicabilityReview: true,
    applicabilityPolicyVersion: RL_REQUIREMENT_APPLICABILITY_RENDERING_CUE_VERSION, visibleQuotations: true }
  if (receipt) {
    const prior = prepareOutcomeRenderedExpressionRlRequest(context, options)
    if (prior.requestIdentity !== receipt.priorRequestIdentity || prior.requestIdentity !== priorArtifact.safeJson.metadata.requestIdentity) fail()
  }
  if (metadata) {
    const prepared = prepareOutcomeRenderedExpressionRlRequest(context, { ...options, reasoningReview: true })
    if (metadata.requestIdentity !== prepared.requestIdentity || identity.model !== prepared.requestBody.model
      || hashOutcomeQualityStageValue(execution.executionEvidence?.reasoningInvocation) !== hashOutcomeQualityStageValue({ invocationProfile: projectOutcomeRlReasoningInvocationProfile(), invocationProfileHash: hashOutcomeRlReasoningInvocationProfile(projectOutcomeRlReasoningInvocationProfile()) })) fail()
  }
}

// The fresh successor inherits the authenticated invocation, never a fabricated retry receipt.
export const assertOutcomeInheritedReasoningPolicy = async ({ source, plan, models, session }) => {
  if (source?.stageKey !== 'OUTPUT_SHAPING' || source.status !== 'SUCCEEDED'
    || hashOutcomeQualityStageValue(source.outputSnapshot) !== source.outputFingerprint
    || source?.outputSnapshot?.expressionProfileVersion !== 'native-readable-expression.v17'
    || source.outputSnapshot.remediationSourceStageExecutionId !== 'outcome_quality_stage_6f0c0830-6ea0-45d1-82bd-f5578c527a91'
    || source.outputSnapshot.remediationSourceAttemptFingerprint !== 'bf05b6d5abf87c3d2ee3c815eecf0c0574f3c8278e71b1cba0aab71ec1cab0fe'
    || source.outputSnapshot.revisionOfOutputFingerprint !== '69d8845bc42ee3c2235bbdea8de9fce1e8c102575b15b6f741e562f4062b69a3') fail()
  const scope = { tenantId: plan.tenantId, customerId: plan.customerId, runtimeInstanceId: source.runtimeInstanceId, planId: plan.planId }
  const read = id => {
    let query = models.OutcomeQualityStageExecution.findOne({ ...scope, stageExecutionId: id })
    if (session && typeof query.session === 'function') query = query.session(session)
    return typeof query.lean === 'function' ? query.lean() : query
  }
  const [ancestor, prior] = await Promise.all([read(source.outputSnapshot.remediationSourceStageExecutionId), read(source.outputSnapshot.revisionOfStageExecutionId)])
  if (!ancestor || !prior || ancestor.status !== 'FAILED' || ancestor.attemptNumber !== 27
    || ancestor.attemptFingerprint !== source.outputSnapshot.remediationSourceAttemptFingerprint
    || prior.outputFingerprint !== source.outputSnapshot.revisionOfOutputFingerprint
    || hashOutcomeQualityStageValue(prior.outputSnapshot) !== prior.outputFingerprint
    || hashOutcomeQualityStageValue(ancestor.inputSnapshot) !== ancestor.inputFingerprint
    || prior.outputSnapshot.expressionProfileVersion !== 'native-readable-expression.v16'
    || source.predecessorStageExecutionId !== prior.stageExecutionId || source.predecessorAttemptFingerprint !== prior.attemptFingerprint
    || ['tenantId', 'customerId', 'runtimeInstanceId', 'planId', 'planFingerprint', 'requestId', 'draftId', 'draftIterationId', 'qualityRunId']
      .some(key => String(source[key] || '') !== String(ancestor[key] || '') || String(source[key] || '') !== String(prior[key] || ''))
    || ancestor.inputSnapshot?.sourceStage?.stageExecutionId !== prior.stageExecutionId) fail()
  assertNativeStageWitness(source.inputSnapshot.evidenceToMeaning, source.outputSnapshot)
  const receipt = assertRlTransportReviewReceipt(ancestor.executionIdentity?.rlTransportReview)
  if (receipt.contractVersion !== RL_REASONING_REVIEW_VERSION) fail()
  const failed = await read(receipt.failedStageExecutionId)
  await verifyRlTransportReviewRecords({ receipt, latest: failed, source: prior, plan, identity: ancestor.executionIdentity, models, session })
  return RL_REQUIREMENT_APPLICABILITY_RENDERING_CUE_VERSION
}
