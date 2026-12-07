import { projectOutcomeRlReasoningInvocationProfile, hashOutcomeRlReasoningInvocationProfile } from '../services/outcomeRlReasoningInvocationProfile.js'
import { createHash } from 'node:crypto'
import { reverseNativeExpressionSection } from '../utils/outcomeNativeExpressionProfile.js'
import { buildLiveTestEffectivePayload, buildLiveTestRequestFingerprint } from '../services/governedReasoningRuntimeService.js'
import { buildOutcomeMethodDocument, readOutcomeMethodDocument } from '../services/outcomeMethodDocumentService.js'
import { jest } from '@jest/globals'

import {
  OUTCOME_QUALITY_STAGE_OUTPUT_TYPES,
  OUTCOME_QUALITY_STAGE_STATUSES,
  OUTCOME_QUALITY_STAGES,
  OUTCOME_RENDERED_EXPRESSION_RL_PROVIDER_CONFIG_VERSION,
  OUTCOME_RENDERED_EXPRESSION_RL_PROVIDER_RESPONSE_SCHEMA_NAME,
  OUTCOME_RENDERED_EXPRESSION_RL_SCHEMA_VERSION,
  OUTCOME_RENDERED_EXPRESSION_SCHEMA_VERSION,
} from '../constants/outcomeGovernedQuality.js'
import { OUTCOME_STUDIO_PROVIDER_SAFE_CONTEXT_POLICY } from '../constants/outcomeStudioReadiness.js'
import { createOpenAiOutcomeRenderedExpressionRlProviderAdapter } from '../services/openAiOutcomeRenderedExpressionRlProviderAdapter.js'
import { buildOutcomeRenderedExpressionRlFailureLineage, normalizeOutcomeRenderedExpressionRlMethodSelection,
  assertSavedOutcomeRenderedExpressionRlFailure, buildOutcomeRenderedExpressionRlProviderInput,
  outcomeRlAuditProjectionVersionForSource, outcomeRlSurfaceProjectionVersionForSource } from '../services/outcomeRenderedExpressionRlExecutionService.js'
import {
  assertOutcomeRenderedExpressionRlProviderSafeContext,
  buildOutcomeRenderedExpressionRlProviderSafeContext,
  assertSelectedOutputReviewHeadings,
} from '../services/outcomeRenderedExpressionRlProviderSafeContextService.js'
import { buildOutcomeStudioProviderSafeRequest } from '../services/outcomeStudioProviderSafeContextService.js'
import { hashOutcomeQualityStageValue } from '../services/outcomeQualityStageExecutionService.js'
import { COMMERCIAL_OUTPUT_SECTION_KEYS } from '../utils/outcomeCommercialExpressionProfile.js'
import { COMMERCIAL_RL_CONTEXT_VERSION, loadCommercialReviewDocuments } from '../services/commercialOutputReviewContract.js'
import { assertRlTransportReviewReceipt, assertRlTransportReviewSubmissionMetadata, isRlTransportReviewLineage, assertOutcomeInheritedReasoningPolicy } from '../services/outcomeRlTransportReviewContract.js'
import { projectOutcomeRlRequirementApplicabilityPolicy } from '../services/outcomeRlRequirementApplicabilityPolicy.js'

it('requires the exact bounded RL transport receipt and preserves ordinary failed-review blocking', () => {
  const receipt = { contractVersion: 'rl-readable-candidate.v1',
    failedStageExecutionId: 'outcome_quality_stage_00000000-0000-4000-8000-000000000001',
    failedAttemptFingerprint: 'a'.repeat(64), sourceOutputFingerprint: 'b'.repeat(64),
    priorReviewHash: 'c'.repeat(64), priorRequestIdentity: 'd'.repeat(64) }
  expect(assertRlTransportReviewReceipt(receipt)).toEqual(receipt)
  for (const changed of [{ ...receipt, extra: true }, { ...receipt, contractVersion: 'unknown' },
    { ...receipt, priorRequestIdentity: '' }, { ...receipt, failedStageExecutionId: 'another' }]) {
    expect(() => assertRlTransportReviewReceipt(changed)).toThrow()
  }
  const source = makeSource()
  const latest = { status: 'FAILED', attemptNumber: 1, stageKey: 'RENDERED_EXPRESSION_RL',
    stageExecutionId: receipt.failedStageExecutionId, attemptFingerprint: receipt.failedAttemptFingerprint,
    failure: { failureCode: 'RENDERED_EXPRESSION_RL_REQUIRED_CHANGE' } }
  expect(isRlTransportReviewLineage({ receipt, latest, source })).toBe(false)
  expect(() => buildOutcomeRenderedExpressionRlFailureLineage({ latestRl: latest, source,
    rlTransportReview: receipt })).toThrow()
  expect(latest.status).toBe('FAILED')
})

it('admits only the exact selected-output review receipt and keeps legacy review identity unchanged', () => {
  const receipt = { contractVersion: 'rl-selected-output-contract-review.v1',
    failedStageExecutionId: 'outcome_quality_stage_00000000-0000-4000-8000-000000000001',
    failedAttemptFingerprint: 'a'.repeat(64), sourceOutputFingerprint: 'b'.repeat(64),
    priorReviewHash: 'c'.repeat(64), priorRequestIdentity: 'd'.repeat(64), selectedContractFingerprint: 'e'.repeat(64) }
  expect(assertRlTransportReviewReceipt(receipt)).toEqual(receipt)
  const execution = { executionEvidence: { providerContextContractVersion: 'fs-003-rendered-expression-rl-provider-safe-context.v0.4' } }
  const metadata = { transportVersion: 'rl-readable-candidate.v2', selectedOutputContractHash: receipt.selectedContractFingerprint }
  expect(assertRlTransportReviewSubmissionMetadata({ receipt, execution, metadata })).toEqual(metadata)
  for (const changed of [{ ...metadata, transportVersion: 'rl-readable-candidate.v1' },
    { ...metadata, selectedOutputContractHash: 'f'.repeat(64) }]) {
    expect(() => assertRlTransportReviewSubmissionMetadata({ receipt, execution, metadata: changed })).toThrow()
  }
  expect(() => assertRlTransportReviewSubmissionMetadata({ receipt, execution: {}, metadata })).toThrow()
  const { selectedContractFingerprint: _removed, ...missing } = receipt
  for (const changed of [missing, { ...receipt, selectedContractFingerprint: '' }, { ...receipt, extra: true },
    { ...receipt, contractVersion: 'rl-readable-candidate.v1' }]) expect(() => assertRlTransportReviewReceipt(changed)).toThrow()
  const source = makeSource()
  expect(buildOutcomeRenderedExpressionRlProviderInput(source).request.styleKey).toBe('executive-brief-review')
  const selected = buildOutcomeRenderedExpressionRlProviderInput(source, { selectedOutputReview: true })
  expect(selected.customerPrompt).toContain('governed-response')
  expect(selected.request.styleKey).toBe('selected-output-expression-review')
  expect(JSON.stringify(selected)).not.toContain('Executive Brief')
  expect(buildOutcomeRenderedExpressionRlProviderInput(source, { selectedOutputReview: true,
    selectedOutputTypeKey: 'selected-unit-output' }).customerPrompt).toContain('selected-unit-output')
  expect(isRlTransportReviewLineage({ receipt, latest: { stageKey: 'RENDERED_EXPRESSION_RL', attemptNumber: 3 }, source })).toBe(false)
})

it('requires the separately identified audit-view review without weakening earlier receipts', () => {
  const receipt = { contractVersion: 'rl-render-audit-review.v1',
    failedStageExecutionId: 'outcome_quality_stage_00000000-0000-4000-8000-000000000001',
    failedAttemptFingerprint: 'a'.repeat(64), sourceOutputFingerprint: 'b'.repeat(64),
    priorReviewHash: 'c'.repeat(64), priorRequestIdentity: 'd'.repeat(64), selectedContractFingerprint: 'e'.repeat(64),
    auditProjectionVersion: 'rl-render-audit-projection.v1', auditProjectionReceiptHash: 'f'.repeat(64) }
  expect(assertRlTransportReviewReceipt(receipt)).toEqual(receipt)
  for (const changed of [{ ...receipt, auditProjectionVersion: 'different' },
    { ...receipt, auditProjectionReceiptHash: '' }, { ...receipt, extra: true },
    { ...receipt, contractVersion: 'rl-selected-output-contract-review.v1' }]) {
    expect(() => assertRlTransportReviewReceipt(changed)).toThrow()
  }
  const metadata = { transportVersion: 'rl-rendered-candidate.v1', selectedOutputContractHash: receipt.selectedContractFingerprint,
    auditProjectionVersion: receipt.auditProjectionVersion, auditProjectionReceiptHash: receipt.auditProjectionReceiptHash,
    contextHash: '1'.repeat(64), reviewContextHash: '2'.repeat(64),
    renderAuditProjectionReceipt: { originalContextHash: '1'.repeat(64), reviewContextHash: '2'.repeat(64) } }
  const captured = { contractVersion: receipt.auditProjectionVersion, originalContextHash: metadata.contextHash,
    reviewContextHash: metadata.reviewContextHash, auditProjectionReceiptHash: receipt.auditProjectionReceiptHash }
  const execution = { executionEvidence: { providerContextContractVersion: 'fs-003-rendered-expression-rl-provider-safe-context.v0.4',
    renderAuditProjection: captured } }
  expect(assertRlTransportReviewSubmissionMetadata({ receipt, execution, metadata })).toEqual(metadata)
  expect(() => assertRlTransportReviewSubmissionMetadata({ receipt, metadata,
    execution: { executionEvidence: { providerContextContractVersion: execution.executionEvidence.providerContextContractVersion } } })).toThrow()
  for (const key of ['originalContextHash', 'reviewContextHash', 'auditProjectionReceiptHash']) {
    expect(() => assertRlTransportReviewSubmissionMetadata({ receipt, metadata,
      execution: { executionEvidence: { ...execution.executionEvidence, renderAuditProjection: { ...captured, [key]: '0'.repeat(64) } } } })).toThrow()
  }
  expect(isRlTransportReviewLineage({ receipt, latest: { stageKey: 'RENDERED_EXPRESSION_RL', attemptNumber: 4 }, source: makeSource() })).toBe(false)
})

it('admits a distinct plain-surface receipt only with audit v2 and trusted pre-dispatch hashes', () => {
  const receipt = { contractVersion: 'rl-plain-rendered-review.v1',
    failedStageExecutionId: 'outcome_quality_stage_00000000-0000-4000-8000-000000000009',
    failedAttemptFingerprint: 'a'.repeat(64), sourceOutputFingerprint: 'b'.repeat(64),
    priorReviewHash: 'c'.repeat(64), priorRequestIdentity: 'd'.repeat(64), selectedContractFingerprint: 'e'.repeat(64),
    auditProjectionVersion: 'rl-render-audit-projection.v2', auditProjectionReceiptHash: 'f'.repeat(64) }
  expect(assertRlTransportReviewReceipt(receipt)).toEqual(receipt)
  expect(() => assertRlTransportReviewReceipt({ ...receipt, auditProjectionVersion: 'rl-render-audit-projection.v1' })).toThrow()
  expect(() => assertRlTransportReviewReceipt({ ...receipt, extra: true })).toThrow()
  const captured = { contractVersion: receipt.auditProjectionVersion, originalContextHash: '1'.repeat(64),
    reviewContextHash: '2'.repeat(64), auditProjectionReceiptHash: receipt.auditProjectionReceiptHash }
  const execution = { executionEvidence: { providerContextContractVersion: 'fs-003-rendered-expression-rl-provider-safe-context.v0.4', renderAuditProjection: captured } }
  const metadata = { transportVersion: 'rl-plain-rendered-customer-surface.v1', selectedOutputContractHash: receipt.selectedContractFingerprint,
    auditProjectionVersion: receipt.auditProjectionVersion, auditProjectionReceiptHash: receipt.auditProjectionReceiptHash,
    contextHash: captured.originalContextHash, reviewContextHash: captured.reviewContextHash,
    renderAuditProjectionReceipt: { originalContextHash: captured.originalContextHash, reviewContextHash: captured.reviewContextHash } }
  expect(assertRlTransportReviewSubmissionMetadata({ receipt, execution, metadata })).toEqual(metadata)
  expect(() => assertRlTransportReviewSubmissionMetadata({ receipt, execution,
    metadata: { ...metadata, transportVersion: 'rl-rendered-customer-surface.v2' } })).toThrow()
  expect(() => assertRlTransportReviewSubmissionMetadata({ receipt, metadata, execution: {} })).toThrow()
})

it('requires exact parser-facts identity for a separate outline review and preserves plain receipt shape', () => {
  const receipt = { contractVersion: 'rl-rendered-outline-review.v1',
    failedStageExecutionId: 'outcome_quality_stage_00000000-0000-4000-8000-000000000010',
    failedAttemptFingerprint: 'a'.repeat(64), sourceOutputFingerprint: 'b'.repeat(64),
    priorReviewHash: 'c'.repeat(64), priorRequestIdentity: 'd'.repeat(64), selectedContractFingerprint: 'e'.repeat(64),
    auditProjectionVersion: 'rl-render-audit-projection.v2', auditProjectionReceiptHash: 'f'.repeat(64), rendererFactsHash: '3'.repeat(64) }
  expect(assertRlTransportReviewReceipt(receipt)).toEqual(receipt)
  const { rendererFactsHash: _removed, ...missing } = receipt
  for (const changed of [missing, { ...receipt, rendererFactsHash: '' },
    { ...receipt, contractVersion: 'rl-plain-rendered-review.v1' }, { ...receipt, extra: true }]) {
    expect(() => assertRlTransportReviewReceipt(changed)).toThrow()
  }
  const captured = { contractVersion: receipt.auditProjectionVersion, originalContextHash: '1'.repeat(64),
    reviewContextHash: '2'.repeat(64), auditProjectionReceiptHash: receipt.auditProjectionReceiptHash }
  const outline = { contractVersion: 'safe-markdown-outline-facts.v1', rendererFactsHash: receipt.rendererFactsHash }
  const execution = { executionEvidence: { providerContextContractVersion: 'fs-003-rendered-expression-rl-provider-safe-context.v0.4',
    renderAuditProjection: captured, renderedOutline: outline } }
  const metadata = { transportVersion: 'rl-plain-rendered-outline.v1', selectedOutputContractHash: receipt.selectedContractFingerprint,
    auditProjectionVersion: receipt.auditProjectionVersion, auditProjectionReceiptHash: receipt.auditProjectionReceiptHash,
    contextHash: captured.originalContextHash, reviewContextHash: captured.reviewContextHash,
    renderAuditProjectionReceipt: { originalContextHash: captured.originalContextHash, reviewContextHash: captured.reviewContextHash },
    rendererFactsHash: receipt.rendererFactsHash, rendererFactsReceipt: outline }
  expect(assertRlTransportReviewSubmissionMetadata({ receipt, execution, metadata })).toEqual(metadata)
  expect(() => assertRlTransportReviewSubmissionMetadata({ receipt, execution,
    metadata: { ...metadata, rendererFactsHash: '4'.repeat(64) } })).toThrow()
  expect(() => assertRlTransportReviewSubmissionMetadata({ receipt, execution: {
    executionEvidence: { ...execution.executionEvidence, renderedOutline: undefined } }, metadata })).toThrow()
})

it('requires the approved-meaning receipt and its independently captured baseline identity', () => {
  const receipt = { contractVersion: 'rl-approved-meaning-review.v1',
    failedStageExecutionId: 'outcome_quality_stage_00000000-0000-4000-8000-000000000012',
    failedAttemptFingerprint: 'a'.repeat(64), sourceOutputFingerprint: 'b'.repeat(64),
    priorReviewHash: 'c'.repeat(64), priorRequestIdentity: 'd'.repeat(64), selectedContractFingerprint: 'e'.repeat(64),
    auditProjectionVersion: 'rl-render-audit-projection.v2', auditProjectionReceiptHash: 'f'.repeat(64),
    approvedMeaningBaselineHash: '3'.repeat(64) }
  expect(assertRlTransportReviewReceipt(receipt)).toEqual(receipt)
  const { approvedMeaningBaselineHash: _removed, ...missing } = receipt
  for (const changed of [missing, { ...receipt, approvedMeaningBaselineHash: '' }, { ...receipt, extra: true },
    { ...receipt, contractVersion: 'rl-rendered-outline-review.v1' }]) expect(() => assertRlTransportReviewReceipt(changed)).toThrow()
  const captured = { contractVersion: receipt.auditProjectionVersion, originalContextHash: '1'.repeat(64),
    reviewContextHash: '2'.repeat(64), auditProjectionReceiptHash: receipt.auditProjectionReceiptHash }
  const execution = { executionEvidence: { providerContextContractVersion: 'fs-003-rendered-expression-rl-provider-safe-context.v0.5',
    renderAuditProjection: captured, approvedMeaningBaseline: { approvedMeaningBaselineHash: receipt.approvedMeaningBaselineHash } } }
  const metadata = { transportVersion: 'rl-approved-meaning-rendered.v1', selectedOutputContractHash: receipt.selectedContractFingerprint,
    auditProjectionVersion: receipt.auditProjectionVersion, auditProjectionReceiptHash: receipt.auditProjectionReceiptHash,
    contextHash: captured.originalContextHash, reviewContextHash: captured.reviewContextHash,
    renderAuditProjectionReceipt: { originalContextHash: captured.originalContextHash, reviewContextHash: captured.reviewContextHash },
    approvedMeaningBaselineHash: receipt.approvedMeaningBaselineHash }
  expect(assertRlTransportReviewSubmissionMetadata({ receipt, execution, metadata })).toEqual(metadata)
  for (const changed of [{ ...metadata, approvedMeaningBaselineHash: '4'.repeat(64) },
    { ...metadata, transportVersion: 'rl-plain-rendered-outline.v1' }]) {
    expect(() => assertRlTransportReviewSubmissionMetadata({ receipt, execution, metadata: changed })).toThrow()
  }
  expect(() => assertRlTransportReviewSubmissionMetadata({ receipt, metadata, execution: {
    executionEvidence: { ...execution.executionEvidence, approvedMeaningBaseline: undefined } } })).toThrow()
  expect(() => assertRlTransportReviewSubmissionMetadata({ receipt, metadata, execution: {
    executionEvidence: { ...execution.executionEvidence, providerContextContractVersion: 'fs-003-rendered-expression-rl-provider-safe-context.v0.4' } } })).toThrow()
})

it('requires a separately captured applicability policy and both approved-baseline bindings', () => {
  const receipt = { contractVersion: 'rl-requirement-applicability-review.v1',
    failedStageExecutionId: 'outcome_quality_stage_00000000-0000-4000-8000-000000000015',
    failedAttemptFingerprint: 'a'.repeat(64), sourceOutputFingerprint: 'b'.repeat(64),
    priorReviewHash: 'c'.repeat(64), priorRequestIdentity: 'd'.repeat(64), selectedContractFingerprint: 'e'.repeat(64),
    auditProjectionVersion: 'rl-render-audit-projection.v2', auditProjectionReceiptHash: 'f'.repeat(64),
    approvedMeaningBaselineHash: '3'.repeat(64), approvedMeaningBaselineReceiptHash: '4'.repeat(64) }
  expect(assertRlTransportReviewReceipt(receipt)).toEqual(receipt)
  const { approvedMeaningBaselineReceiptHash: _missing, ...partial } = receipt
  for (const changed of [partial, { ...receipt, extra: true }, { ...receipt, approvedMeaningBaselineReceiptHash: '' }]) {
    expect(() => assertRlTransportReviewReceipt(changed)).toThrow()
  }
  const policy = projectOutcomeRlRequirementApplicabilityPolicy(receipt.approvedMeaningBaselineReceiptHash)
  const captured = { contractVersion: receipt.auditProjectionVersion, originalContextHash: '1'.repeat(64),
    reviewContextHash: '2'.repeat(64), auditProjectionReceiptHash: receipt.auditProjectionReceiptHash }
  const execution = { executionEvidence: { providerContextContractVersion: 'fs-003-rendered-expression-rl-provider-safe-context.v0.5',
    renderAuditProjection: captured, approvedMeaningBaseline: { approvedMeaningBaselineHash: receipt.approvedMeaningBaselineHash },
    requirementApplicabilityReview: policy } }
  const metadata = { transportVersion: policy.contractVersion, selectedOutputContractHash: receipt.selectedContractFingerprint,
    auditProjectionVersion: receipt.auditProjectionVersion, auditProjectionReceiptHash: receipt.auditProjectionReceiptHash,
    contextHash: captured.originalContextHash, reviewContextHash: captured.reviewContextHash,
    renderAuditProjectionReceipt: { originalContextHash: captured.originalContextHash, reviewContextHash: captured.reviewContextHash },
    approvedMeaningBaselineHash: receipt.approvedMeaningBaselineHash, applicabilityReviewVersion: policy.contractVersion,
    approvedMeaningBaselineReceiptHash: policy.approvedMeaningBaselineReceiptHash, applicabilityInstructionsHash: policy.instructionsHash }
  expect(assertRlTransportReviewSubmissionMetadata({ receipt, execution, metadata })).toEqual(metadata)
  for (const key of ['applicabilityInstructionsHash', 'approvedMeaningBaselineReceiptHash', 'approvedMeaningBaselineHash']) {
    expect(() => assertRlTransportReviewSubmissionMetadata({ receipt, execution, metadata: { ...metadata, [key]: '9'.repeat(64) } })).toThrow()
  }
  expect(() => assertRlTransportReviewSubmissionMetadata({ receipt, metadata, execution: {
    executionEvidence: { ...execution.executionEvidence, requirementApplicabilityReview: undefined } } })).toThrow()
})

it.each([
  { contractVersion: 'rl-schema-title-review.v1', policyVersion: 'rl-requirement-applicability.v2', priorVersion: 'rl-requirement-applicability.v1' },
  { contractVersion: 'rl-rendering-cue-review.v1', policyVersion: 'rl-requirement-applicability.v3', priorVersion: 'rl-requirement-applicability.v2' },
  { contractVersion: 'rl-reasoning-review.v1', policyVersion: 'rl-requirement-applicability.v3', priorVersion: 'rl-requirement-applicability.v2' },
])('binds $contractVersion to its exact policy without accepting the prior policy capture', ({ contractVersion, policyVersion, priorVersion }) => {
  const receipt = { contractVersion,
    failedStageExecutionId: 'outcome_quality_stage_00000000-0000-4000-8000-000000000022',
    failedAttemptFingerprint: 'a'.repeat(64), sourceOutputFingerprint: 'b'.repeat(64),
    priorReviewHash: 'c'.repeat(64), priorRequestIdentity: 'd'.repeat(64), selectedContractFingerprint: 'e'.repeat(64),
    auditProjectionVersion: 'rl-render-audit-projection.v2', auditProjectionReceiptHash: 'f'.repeat(64),
    approvedMeaningBaselineHash: '3'.repeat(64), approvedMeaningBaselineReceiptHash: '4'.repeat(64) }
  const reasoning = contractVersion === 'rl-reasoning-review.v1'
  const invocationProfile = projectOutcomeRlReasoningInvocationProfile()
  const invocationProfileHash = hashOutcomeRlReasoningInvocationProfile(invocationProfile)
  if (reasoning) receipt.invocationProfileHash = invocationProfileHash
  expect(assertRlTransportReviewReceipt(receipt)).toEqual(receipt)
  const policy = projectOutcomeRlRequirementApplicabilityPolicy(receipt.approvedMeaningBaselineReceiptHash,
    { version: policyVersion })
  const audit = { contractVersion: receipt.auditProjectionVersion, originalContextHash: '1'.repeat(64),
    reviewContextHash: '2'.repeat(64), auditProjectionReceiptHash: receipt.auditProjectionReceiptHash }
  const execution = { executionEvidence: { providerContextContractVersion: 'fs-003-rendered-expression-rl-provider-safe-context.v0.5',
    renderAuditProjection: audit, approvedMeaningBaseline: { approvedMeaningBaselineHash: receipt.approvedMeaningBaselineHash },
    requirementApplicabilityReview: policy, ...(reasoning ? { reasoningInvocation: { invocationProfile, invocationProfileHash } } : {}) } }
  const metadata = { ...(reasoning ? { invocationProfile, invocationProfileHash } : {}), transportVersion: 'rl-visible-quotation-review.v1', selectedOutputContractHash: receipt.selectedContractFingerprint,
    auditProjectionVersion: receipt.auditProjectionVersion, auditProjectionReceiptHash: receipt.auditProjectionReceiptHash,
    contextHash: audit.originalContextHash, reviewContextHash: audit.reviewContextHash,
    renderAuditProjectionReceipt: { originalContextHash: audit.originalContextHash, reviewContextHash: audit.reviewContextHash },
    approvedMeaningBaselineHash: receipt.approvedMeaningBaselineHash, applicabilityReviewVersion: policy.contractVersion,
    approvedMeaningBaselineReceiptHash: policy.approvedMeaningBaselineReceiptHash, applicabilityInstructionsHash: policy.instructionsHash }
  expect(assertRlTransportReviewSubmissionMetadata({ receipt, execution, metadata })).toEqual(metadata)
  if (reasoning) {
    expect(() => assertRlTransportReviewReceipt({ ...receipt, invocationProfileHash: undefined })).toThrow()
    expect(() => assertRlTransportReviewReceipt({ ...receipt, unexpected: true })).toThrow()
    expect(() => assertRlTransportReviewSubmissionMetadata({ receipt, metadata, execution: { executionEvidence: { ...execution.executionEvidence, reasoningInvocation: undefined } } })).toThrow()
    expect(() => assertRlTransportReviewSubmissionMetadata({ receipt, execution, metadata: { ...metadata, invocationProfile: { ...invocationProfile, reasoning: { effort: 'high' } } } })).toThrow()
    expect(() => assertRlTransportReviewSubmissionMetadata({ receipt, execution, metadata: { ...metadata, invocationProfileHash: '9'.repeat(64) } })).toThrow()
  }
  expect(() => assertRlTransportReviewSubmissionMetadata({ receipt, metadata, execution: { executionEvidence: {
    ...execution.executionEvidence, requirementApplicabilityReview: projectOutcomeRlRequirementApplicabilityPolicy(receipt.approvedMeaningBaselineReceiptHash, { version: priorVersion }),
  } } })).toThrow()
  expect(() => assertRlTransportReviewSubmissionMetadata({ receipt, execution, metadata: {
    ...metadata, applicabilityReviewVersion: priorVersion,
  } })).toThrow()
})

it('binds the v3 source request to audit projection v2 while retaining historical audit v1 identities', () => {
  expect(outcomeRlAuditProjectionVersionForSource({ outputSnapshot: { expressionProfileVersion: 'native-readable-expression.v3' } }))
    .toBe('rl-render-audit-projection.v2')
  expect(outcomeRlAuditProjectionVersionForSource({ outputSnapshot: { expressionProfileVersion: 'native-readable-expression.v4' } }))
    .toBe('rl-render-audit-projection.v2')
  expect(outcomeRlAuditProjectionVersionForSource({ outputSnapshot: { expressionProfileVersion: 'native-readable-expression.v5' } }))
    .toBe('rl-render-audit-projection.v2')
  expect(outcomeRlSurfaceProjectionVersionForSource({ outputSnapshot: { expressionProfileVersion: 'native-readable-expression.v5' } }))
    .toBe('rl-rendered-customer-surface.v2')
  expect(outcomeRlSurfaceProjectionVersionForSource({ outputSnapshot: { expressionProfileVersion: 'native-readable-expression.v4' } }))
    .toBe('rl-rendered-customer-surface.v1')
  expect(outcomeRlAuditProjectionVersionForSource({ outputSnapshot: { expressionProfileVersion: 'native-readable-expression.v6' } }))
    .toBe('rl-render-audit-projection.v2')
  expect(outcomeRlSurfaceProjectionVersionForSource({ outputSnapshot: { expressionProfileVersion: 'native-readable-expression.v6' } }))
    .toBe('rl-rendered-customer-surface.v3')
  expect(outcomeRlAuditProjectionVersionForSource({ outputSnapshot: { expressionProfileVersion: 'native-readable-expression.v7' } }))
    .toBe('rl-render-audit-projection.v2')
  expect(outcomeRlSurfaceProjectionVersionForSource({ outputSnapshot: { expressionProfileVersion: 'native-readable-expression.v7' } }))
    .toBe('rl-rendered-customer-surface.v4')
  expect(outcomeRlAuditProjectionVersionForSource({ outputSnapshot: { expressionProfileVersion: 'native-readable-expression.v8' } }))
    .toBe('rl-render-audit-projection.v2')
  expect(outcomeRlSurfaceProjectionVersionForSource({ outputSnapshot: { expressionProfileVersion: 'native-readable-expression.v8' } }))
    .toBe('rl-rendered-customer-surface.v5')
  expect(outcomeRlAuditProjectionVersionForSource({ outputSnapshot: { expressionProfileVersion: 'native-readable-expression.v9' } }))
    .toBe('rl-render-audit-projection.v2')
  expect(outcomeRlSurfaceProjectionVersionForSource({ outputSnapshot: { expressionProfileVersion: 'native-readable-expression.v9' } }))
    .toBe('rl-rendered-customer-surface.v6')
  expect(outcomeRlAuditProjectionVersionForSource({ outputSnapshot: { expressionProfileVersion: 'native-readable-expression.v10' } }))
    .toBe('rl-render-audit-projection.v2')
  expect(outcomeRlSurfaceProjectionVersionForSource({ outputSnapshot: { expressionProfileVersion: 'native-readable-expression.v10' } }))
    .toBe('rl-rendered-customer-surface.v7')
  expect(outcomeRlAuditProjectionVersionForSource({ outputSnapshot: { expressionProfileVersion: 'native-readable-expression.v11' } }))
    .toBe('rl-render-audit-projection.v2')
  expect(outcomeRlSurfaceProjectionVersionForSource({ outputSnapshot: { expressionProfileVersion: 'native-readable-expression.v11' } }))
    .toBe('rl-rendered-customer-surface.v8')
  expect(outcomeRlAuditProjectionVersionForSource({ outputSnapshot: { expressionProfileVersion: 'native-readable-expression.v12' } }))
    .toBe('rl-render-audit-projection.v2')
  expect(outcomeRlSurfaceProjectionVersionForSource({ outputSnapshot: { expressionProfileVersion: 'native-readable-expression.v12' } }))
    .toBe('rl-rendered-customer-surface.v8')
  expect(outcomeRlAuditProjectionVersionForSource({ outputSnapshot: { expressionProfileVersion: 'native-readable-expression.v13' } }))
    .toBe('rl-render-audit-projection.v2')
  expect(outcomeRlSurfaceProjectionVersionForSource({ outputSnapshot: { expressionProfileVersion: 'native-readable-expression.v13' } }))
    .toBe('rl-rendered-customer-surface.v9')
  expect(outcomeRlAuditProjectionVersionForSource({ outputSnapshot: { expressionProfileVersion: 'native-readable-expression.v14' } }))
    .toBe('rl-render-audit-projection.v2')
  expect(outcomeRlSurfaceProjectionVersionForSource({ outputSnapshot: { expressionProfileVersion: 'native-readable-expression.v14' } }))
    .toBe('rl-rendered-customer-surface.v10')
  expect(outcomeRlAuditProjectionVersionForSource({ outputSnapshot: { expressionProfileVersion: 'native-readable-expression.v15' } }))
    .toBe('rl-render-audit-projection.v2')
  expect(outcomeRlSurfaceProjectionVersionForSource({ outputSnapshot: { expressionProfileVersion: 'native-readable-expression.v15' } }))
    .toBe('rl-rendered-customer-surface.v11')
  expect(outcomeRlAuditProjectionVersionForSource({ outputSnapshot: { expressionProfileVersion: 'native-readable-expression.v16' } }))
    .toBe('rl-render-audit-projection.v2')
  expect(outcomeRlSurfaceProjectionVersionForSource({ outputSnapshot: { expressionProfileVersion: 'native-readable-expression.v16' } }))
    .toBe('rl-rendered-customer-surface.v12')
  for (const profile of ['native-readable-expression.v1', 'native-readable-expression.v2']) {
    expect(outcomeRlAuditProjectionVersionForSource({ outputSnapshot: { expressionProfileVersion: profile } }))
      .toBe('rl-render-audit-projection.v1')
  }
})

it('binds period-stripped native presentation to the exact selected schema heading without allowing aliases', () => {
  const value = { selectedOutputContract: { sections: [{ sectionKey: 'purpose', heading: 'Response purpose or question addressed.' }] },
    nativeExpression: { sections: [{ sectionKey: 'purpose', sourceHeading: 'Response purpose or question addressed.', heading: 'Response purpose or question addressed' }] },
    candidate: { sections: [{ heading: 'Response purpose or question addressed' }] } }
  expect(() => assertSelectedOutputReviewHeadings(value)).not.toThrow()
  for (const heading of ['Purpose', 'Response purpose or question addressed.']) {
    expect(() => assertSelectedOutputReviewHeadings({ ...value, candidate: { sections: [{ heading }] } })).toThrow()
  }
  expect(() => assertSelectedOutputReviewHeadings({ ...value,
    selectedOutputContract: { sections: [{ sectionKey: 'other', heading: 'Response purpose or question addressed.' }] } })).toThrow()
})

const providerDescriptor = {
  providerKey: 'openai',
  model: 'gpt-5.2',
  providerMode: 'LIVE_TEST',
  environment: 'TEST',
  safeContextPolicyKey: OUTCOME_STUDIO_PROVIDER_SAFE_CONTEXT_POLICY,
  failurePosture: 'FAIL_CLOSED',
}

const providerInput = {
  customerPrompt: 'Review the Executive Brief expression.',
  currentDraftMarkdown: '',
  request: {
    intentType: 'RENDERED_EXPRESSION_RL',
    refinement: false,
    outputTypeKey: 'RENDERED_EXPRESSION_RL',
    outputTypeLabel: 'Rendered-expression RL review',
    outputSchemaKey: 'fs-003-rendered-expression-rl-v0-2',
    requiredSections: ['STATEMENTS', 'HEADINGS', 'DIAGRAMS', 'HIERARCHY', 'QUALIFICATION', 'ACCESSIBILITY', 'BRAND_EXPRESSION'],
    styleKey: 'executive-brief-review',
    styleLabel: 'Executive Brief expression review',
    requestedOutputTypeKey: 'rendered-expression-rl',
    requestedStyleKey: 'executive-brief-review',
    workspaceType: 'PLATFORM',
  },
}

const makeSource = () => {
  const outputSnapshot = {
    outputType: OUTCOME_QUALITY_STAGE_OUTPUT_TYPES.RENDERED_EXPRESSION,
    schemaVersion: OUTCOME_RENDERED_EXPRESSION_SCHEMA_VERSION,
    narrativePlanStageExecutionId: 'internal-stage-id',
    narrativePlanOutputFingerprint: '1'.repeat(64),
    candidateType: 'EXECUTIVE_BRIEF',
    title: 'Parlon Executive Brief',
    sections: [{
      order: 1,
      elementId: 'executive_brief_position_1',
      sectionKey: 'executive_position',
      heading: 'Executive position',
      body: 'Parlon can proceed with a bounded decision while retaining the stated evidence limitations.',
      qualification: 'Delivery channel remains unspecified.',
      diagram: { present: false, description: '', accessibleText: '' },
      truthReferences: ['customer_context'],
    }],
    truthReferences: ['customer_context'],
    contributingActivationIds: ['internal-activation-id'],
    visibleGaps: ['Delivery channel remains unspecified'],
  }
  return {
    stageExecutionId: 'internal-shaped-stage-id',
    stageKey: OUTCOME_QUALITY_STAGES.OUTPUT_SHAPING,
    stageOrder: 5,
    status: OUTCOME_QUALITY_STAGE_STATUSES.SUCCEEDED,
    outputFingerprint: hashOutcomeQualityStageValue(outputSnapshot),
    outputSnapshot,
  }
}

const makeDocument = (content = '# RL\r\n\r\nReview all expression.\r\n| A | B |\r\n|---|---|\r\n| 😀 | preserve |\r\n', versionId = 'rl-version-1') => {
  const selection = {
    packId: 'rl-pack', packKey: 'library-rl', versionId, semanticVersion: '1.0.0',
    contentHash: 'sha256:' + createHash('sha256').update(content).digest('hex'),
    contentFormat: 'MARKDOWN', status: 'ACTIVE', packType: 'RL',
    activationId: 'rl-activation', capabilityKey: 'rendered-expression-review', executionMode: 'PROVIDER_CONTEXT',
    boundary: 'POST_GENERATION_VALIDATION',
  }
  return buildOutcomeMethodDocument({ role: 'RL', selection, loaded: { ...selection, available: true, content } })
}

const makeContext = (document = makeDocument(), captureExecutionEvidence) => buildOutcomeRenderedExpressionRlProviderSafeContext({
  captureExecutionEvidence,
  knowledgeSelection: [{ versionId: document.source.versionId, knowledgeLayer: 'COMMUNICATION_PATTERN', executionMode: 'PROVIDER_CONTEXT' }],
  methodDocument: document,
  providerDescriptor,
  safeRequest: buildOutcomeStudioProviderSafeRequest({ providerDescriptor, providerInput }),
  sourceStageExecution: makeSource(),
  targetStageKey: OUTCOME_QUALITY_STAGES.RENDERED_EXPRESSION_RL,
})

const makeNativeTransportContext = async ({ selected = false, expression = true, methodContent, profileVersion = 'native-readable-expression.v2' } = {}) => {
  const { makeNativeSourceAssertionFixture } = await import('./fixtures/outcomeNativeSourceAssertionFixtures.js')
  const { buildSourceAssertionProposalContext } = await import('../services/outcomeNativeSourceAssertionContract.js')
  const { compileEvidenceToMeaningContract } = await import('../services/outcomeEvidenceToMeaningContractService.js')
  const { projectEvidenceToMeaningProviderContract } = await import('../services/outcomeEvidenceToMeaningProviderService.js')
  const { composeEvidenceBoundWorkingDraftSections, WORKING_DRAFT_DESCRIPTIVE_COMPOSITION_VERSION } = await import('../services/outcomeWorkingDraftCompositionService.js')
  const { input } = await makeNativeSourceAssertionFixture()
  if (['native-readable-expression.v6', 'native-readable-expression.v7', 'native-readable-expression.v8', 'native-readable-expression.v13', 'native-readable-expression.v14', 'native-readable-expression.v15', 'native-readable-expression.v16', 'native-readable-expression.v17'].includes(profileVersion)) {
    const { makeSs040Fixture } = await import('./fixtures/ss040EvidenceToMeaningFixtures.js')
    const target = makeSs040Fixture({ required: ['native-readable-expression.v13', 'native-readable-expression.v14', 'native-readable-expression.v15', 'native-readable-expression.v16', 'native-readable-expression.v17'].includes(profileVersion) ? ['Direct answer or current conclusion.', 'Supporting evidence and source lineage.', 'Assumptions, limitations and uncertainty.'] : ['Response purpose or question addressed.', 'Direct answer or current conclusion.', 'Supporting evidence and source lineage.'] })
    input.composition.outputBinding = target.composition.outputBinding
    input.selectedTarget = target.selectedTarget
  }
  const sourceContext = buildSourceAssertionProposalContext(input)
  input.composition.sourceAssertionProposal = { contractVersion: sourceContext.contractVersion,
    contextHash: sourceContext.contextHash, sourceSnapshotHash: sourceContext.sourceSnapshotHash,
    targetReceiptFingerprint: sourceContext.targetReceiptFingerprint, requestHash: sourceContext.requestHash,
    assignments: sourceContext.sections.map((section, index) => ({ targetSectionKey: section.targetSectionKey,
      representation: ['REQUEST_CONTEXT', 'SOURCE_ASSERTIONS', 'RECORDED_LIMITATIONS'][index],
      assertionIds: index === 1 ? sourceContext.assertions.map(row => row.evidenceReference) : [] })), omissions: [],
    providerReceipt: { requestedModel: 'gpt-5.2', returnedModel: 'gpt-5.2', responseId: 'resp_unit_native_rl', requestId: null,
      requestHash: 'a'.repeat(64), responseHash: 'b'.repeat(64), requestedAt: '2026-11-27T10:00:00.000Z', receivedAt: '2026-11-27T10:00:01.000Z' } }
  if (selected) input.composition.nativeDraftAuthoring = { contractVersion: 'native-source-authoring.v1' }
  const projection = projectEvidenceToMeaningProviderContract(compileEvidenceToMeaningContract(input))
  const rendered = selected ? projection.sectionLedger.map(section => ({ sectionKey: section.targetSectionKey,
    content: 'Unit source-attributed interpretation; independent verification remains unknown.' }))
    : composeEvidenceBoundWorkingDraftSections(projection, WORKING_DRAFT_DESCRIPTIVE_COMPOSITION_VERSION)
  if (['native-readable-expression.v6', 'native-readable-expression.v7', 'native-readable-expression.v8'].includes(profileVersion)) {
    const assertion = projection.nativeSourceProposal.assertions[0]
    rendered[1].content += '\n\nThis list covers the briefing citations. Passage 6 is retained for traceability and omitted here. Its overlap with cited passage 4 does not establish corroboration.\n\nSources cited in this briefing (source assertions, not independent verification):\n\n'
      + `- Source passage 1: Unit source — ${assertion.sourceUrl} (UTF16_CODE_UNIT: ${assertion.capture.start}–${assertion.capture.end})`
  }
  if (['native-readable-expression.v13', 'native-readable-expression.v14', 'native-readable-expression.v15', 'native-readable-expression.v16', 'native-readable-expression.v17'].includes(profileVersion)) {
    const { makeAnswerSummaryLayoutFixture, makeEvidenceLocationLayoutFixture } = await import('./fixtures/outcomeGovernedSectionLayoutFixture.js')
    const layout = profileVersion === 'native-readable-expression.v17' ? makeEvidenceLocationLayoutFixture() : makeAnswerSummaryLayoutFixture()
    for (let i = 0; i < rendered.length; i += 1) rendered[i].content = layout.sections[i + 1].body
  }
  const source = makeSource()
  source.outputSnapshot.title = 'Working Draft'
  source.outputSnapshot.sections = rendered.map((row, index) => ({ ...source.outputSnapshot.sections[0],
    order: index + 1, sectionKey: row.sectionKey, heading: projection.sectionLedger[index].heading, body: row.content }))
  source.outputFingerprint = hashOutcomeQualityStageValue(source.outputSnapshot)
  let selectedRequirements = {}
  const originalOutput = source.outputSnapshot
  if (selected) {
    const { buildNativeWorkingDraftWitness, buildNativeStageWitness } = await import('../services/outcomeNativeSourceAssertionContract.js')
    const { buildNativeExpressionSection, buildNativeExpressionTitle } = await import('../utils/outcomeNativeExpressionProfile.js')
    const basis = { stageExecutionId: 'unit-working-draft', outputFingerprint: 'a'.repeat(64),
      witness: buildNativeWorkingDraftWitness(projection, { sections: rendered }) }
    const narrative = { stageKey: 'OUTCOME_NARRATIVE_PLAN', status: 'SUCCEEDED', stageExecutionId: 'unit-narrative',
      outputSnapshot: { sections: source.outputSnapshot.sections.map(section => ({ ...section, keyMessages: [section.body] })) } }
    narrative.outputFingerprint = hashOutcomeQualityStageValue(narrative.outputSnapshot)
    source.outputSnapshot = { ...source.outputSnapshot, expressionProfileVersion: profileVersion,
      title: buildNativeExpressionTitle(projection, { profileVersion }),
      narrativePlanStageExecutionId: narrative.stageExecutionId, narrativePlanOutputFingerprint: narrative.outputFingerprint,
      revisionOfStageExecutionId: 'unit-prior-shaping', revisionOfOutputFingerprint: 'b'.repeat(64),
      remediationSourceStageExecutionId: 'unit-failed-rl', remediationSourceAttemptFingerprint: 'c'.repeat(64),
      sections: narrative.outputSnapshot.sections.map((section, index) => ({ order: index + 1, sectionKey: section.sectionKey,
        ...buildNativeExpressionSection(section, { projection, profileVersion }) })) }
    source.outputFingerprint = hashOutcomeQualityStageValue(source.outputSnapshot)
    source.inputSnapshot = { evidenceToMeaning: { ...projection, nativeWorkingDraftBasis: basis,
      nativeStageOutput: buildNativeStageWitness(projection, source.outputSnapshot, basis, narrative) } }
    if (!expression) {
      source.outputSnapshot = originalOutput
      source.outputFingerprint = hashOutcomeQualityStageValue(originalOutput)
    }
    const roles = ['OUTPUT_TYPE_DEFINITION', 'OUTPUT_SCHEMA', 'AUDIENCE']
    const docs = roles.map((role, i) => { const content = `# Unit ${role}\nOnly the selected unit contract applies.\n`
      return { source: { packType: role, packId: `pack-${i}`, packKey: `unit-${i}`, versionId: `version-${i}`,
        activationId: `activation-${i}`, stageAssignments: [i === 2 ? 'FRAMEWORK_GUIDANCE' : 'OUTPUT_SHAPING'],
        semanticVersion: '1.0.0', contentHash: `sha256:${createHash('sha256').update(content).digest('hex')}`, contentFormat: 'MARKDOWN' }, content } })
    selectedRequirements = { selectedOutputContract: { contractVersion: 'selected-output-review-contract.v1',
      outputTypeKey: 'unit-0', outputSchemaKey: 'unit-1',
      packs: docs.map(({ source: { contentFormat: _format, ...descriptor } }) => descriptor),
      sections: projection.sectionLedger.map(section => ({ sectionKey: section.targetSectionKey, heading: section.heading })) }, selectedOutputDocuments: docs }
  }
  const document = makeDocument(methodContent)
  if (selected) {
    const { projectOutcomeRenderedExpressionRlCandidate } = await import('../services/outcomeRenderedExpressionRlProviderSafeContextService.js')
    return assertOutcomeRenderedExpressionRlProviderSafeContext({ ...makeContext(document),
      contractVersion: 'fs-003-rendered-expression-rl-provider-safe-context.v0.4',
      candidate: ['native-readable-expression.v6', 'native-readable-expression.v7', 'native-readable-expression.v8', 'native-readable-expression.v13', 'native-readable-expression.v14', 'native-readable-expression.v15', 'native-readable-expression.v16', 'native-readable-expression.v17'].includes(profileVersion) ? {
        candidateType: source.outputSnapshot.candidateType, title: source.outputSnapshot.title,
        sections: source.outputSnapshot.sections.map(({ order, heading, body, qualification, diagram }) => ({ order, heading, body, qualification, diagram })),
        visibleGaps: source.outputSnapshot.visibleGaps,
      } : projectOutcomeRenderedExpressionRlCandidate(source), evidenceToMeaning: projection,
      nativeWorkingDraftBasis: source.inputSnapshot.evidenceToMeaning.nativeWorkingDraftBasis,
      ...(expression ? { nativeExpression: source.inputSnapshot.evidenceToMeaning.nativeStageOutput.expression } : {}), ...selectedRequirements })
  }
  return buildOutcomeRenderedExpressionRlProviderSafeContext({
    knowledgeSelection: [{ versionId: document.source.versionId, knowledgeLayer: 'COMMUNICATION_PATTERN', executionMode: 'PROVIDER_CONTEXT' }],
    methodDocument: document, providerDescriptor,
    safeRequest: buildOutcomeStudioProviderSafeRequest({ providerDescriptor, providerInput: selected
      ? buildOutcomeRenderedExpressionRlProviderInput(source, { selectedOutputReview: true }) : providerInput }),
    sourceStageExecution: source, targetStageKey: OUTCOME_QUALITY_STAGES.RENDERED_EXPRESSION_RL,
    evidenceToMeaning: projection,
    ...selectedRequirements,
  })
}

const withApprovedMeaningBaseline = context => {
  const projection = context.evidenceToMeaning, basis = context.nativeWorkingDraftBasis
  const checksum = hashOutcomeQualityStageValue
  const dimensions = ['ANALYTICAL_STRENGTH', 'COHERENCE', 'PRIORITISATION', 'EVIDENCE_USE', 'DECISION_USEFULNESS']
  const receipt = stageExecutionId => ({ stageExecutionId, attemptFingerprint: 'a'.repeat(64), inputFingerprint: 'b'.repeat(64), outputFingerprint: 'c'.repeat(64) })
  const sections = basis.witness.sections.map((row, index) => ({ order: index + 1, sectionKey: row.sectionKey,
    title: projection.sectionLedger[index].heading, content: context.nativeExpression
      ? reverseNativeExpressionSection(context.candidate.sections[index], context.nativeExpression.sections[index], { profileVersion: context.nativeExpression.profileVersion }).body
      : context.candidate.sections[index].body,
    role: row.role, truthReferences: [], assumptions: [], gaps: [], claimKeys: row.claimKeys }))
  const claims = sections.flatMap(section => section.claimKeys.map(key => projection.claimProjections.find(row => row.claimKey === key)))
  const decisionLogic = projection.decisionProjections
  const meaning = { state: 'APPROVED', version: 1, workingDraftStageExecutionId: basis.stageExecutionId,
    workingDraftOutputFingerprint: basis.outputFingerprint, meaningSummary: 'Unit source-attributed meaning with uncertainty preserved.',
    decisionLogic, decisionLogicFingerprint: checksum(decisionLogic) }
  meaning.meaningFingerprint = checksum({ workingDraftStageExecutionId: meaning.workingDraftStageExecutionId,
    workingDraftOutputFingerprint: meaning.workingDraftOutputFingerprint, decisionLogicFingerprint: meaning.decisionLogicFingerprint })
  return { ...context, contractVersion: 'fs-003-rendered-expression-rl-provider-safe-context.v0.5', approvedMeaningBaseline: {
    contractVersion: 'rl-approved-meaning-baseline.v1',
    binding: { tenantId: 'unit-tenant', customerId: 'unit-customer', runtimeInstanceId: 'unit-runtime', planId: 'unit-plan',
      planFingerprint: 'a'.repeat(64), requestId: 'unit-request', draftId: 'unit-draft', draftIterationId: 'unit-iteration', qualityRunId: 'unit-run' },
    stages: { shaping: receipt('unit-shaping'), narrative: { ...receipt('unit-narrative'),
      ...(context.nativeExpression ? { stageExecutionId: context.nativeExpression.sourceNarrative.stageExecutionId,
        outputFingerprint: context.nativeExpression.sourceNarrative.outputFingerprint } : {}) }, arl: receipt('unit-arl'),
      workingDraft: { ...receipt(basis.stageExecutionId), outputFingerprint: basis.outputFingerprint } },
    workingDraft: { outputType: 'WORKING_DRAFT', schemaVersion: 'fs-003-working-draft.v0.3', draftVersion: 1,
      compositionVersion: 'native-source-authored-composition.v1', title: 'Working Draft', sections, assumptions: [], visibleGaps: [] },
    approvedArl: { findings: dimensions.map((dimension, index) => ({ findingKey: `unit-${index}`, dimension,
      severity: 'LOW', finding: 'Unit meaning preserved.', requiredChange: false, disposition: 'ACCEPTED_NO_CHANGE', changeApplied: false })),
      approvedMeaning: meaning, methodContentHashes: [`sha256:${'a'.repeat(64)}`] },
    reviewSource: { executionId: 'unit-arl-execution', artifactId: 'unit-arl-artifact', reviewHash: 'a'.repeat(64),
      payloadSha256: 'a'.repeat(64), methodContentHash: 'a'.repeat(64), reviewedCandidateSha256: 'a'.repeat(64), overallStatus: 'PASS',
      dimensions: dimensions.map(dimension => ({ dimension, status: 'PASS', requiredChange: false })) },
    claimsReference: { path: 'evidenceToMeaning.claimProjections', projectionHash: projection.projectionHash,
      orderedClaimKeys: claims.map(row => row.claimKey), contentHash: checksum(claims), retainedOnlyOmission: null },
    frozenMeaningProjectionHash: projection.projectionHash,
  } }
}

describe('native rendered-expression request transport', () => {
  it('changes only reasoning effort for the explicit complete source16/v3 invocation', async () => {
    const { prepareOutcomeRenderedExpressionRlRequest: prepare } = await import('../services/openAiOutcomeRenderedExpressionRlProviderAdapter.js')
    const { projectOutcomeRlReasoningInvocationProfile: profile, hashOutcomeRlReasoningInvocationProfile: hash } = await import('../services/outcomeRlReasoningInvocationProfile.js')
    const context = withApprovedMeaningBaseline(await makeNativeTransportContext({ selected: true, profileVersion: 'native-readable-expression.v16', methodContent: 'Unit method. '.repeat(10000) }))
    const options = { renderedSurface: true, plainRenderedSurface: true, renderedOutline: true, applicabilityReview: true,
      visibleQuotations: true, applicabilityPolicyVersion: 'rl-requirement-applicability.v3' }
    const clone = jest.spyOn(global, 'structuredClone').mockImplementation(value => JSON.parse(JSON.stringify(value)))
    try {
      const original = JSON.stringify(context), before = prepare(context, options), next = prepare(context, { ...options, reasoningReview: true })
      const { reasoning, ...unchanged } = next.requestBody
      expect(reasoning).toEqual({ effort: 'low' })
      expect(unchanged).toEqual(before.requestBody)
      expect(next.requestBody.input).toBe(before.requestBody.input)
      expect(next.requestBody.instructions).toBe(before.requestBody.instructions)
      expect(next.requestBody.max_output_tokens).toBe(4000)
      expect(next.transport.invocationProfile).toEqual(profile())
      expect(next.transport.invocationProfileHash).toBe(hash(profile()))
      expect(before.transport).not.toHaveProperty('invocationProfile')
      expect(prepare(context, { ...options, reasoningReview: false }).serializedRequest).toBe(before.serializedRequest)
      expect(() => prepare(context, { ...options, reasoningReview: 'low' })).toThrow()
      expect(() => prepare(context, { ...options, reasoningReview: true, applicabilityPolicyVersion: 'rl-requirement-applicability.v2' })).toThrow()
      expect(() => prepare(context, { ...options, reasoningReview: true, visibleQuotations: false })).toThrow()
      expect(JSON.stringify(context)).toBe(original)
      const document = context.selectedOutputDocuments[0]
      const rehash = () => { document.source.contentHash = 'sha256:' + createHash('sha256').update(document.content).digest('hex'); context.selectedOutputContract.packs[0].contentHash = document.source.contentHash }
      document.content += 'z'.repeat(300000 - Buffer.byteLength(next.serializedRequest)); rehash()
      expect(Buffer.byteLength(prepare(context, { ...options, reasoningReview: true }).serializedRequest)).toBe(300000)
      document.content += 'z'; rehash()
      expect(() => prepare(context, { ...options, reasoningReview: true })).toThrow(/too large/)
    } finally { clone.mockRestore() }
  })
  it('adds neutral rendering-cue applicability only to the explicit complete source16 policy and preserves every input', async () => {
    const { prepareOutcomeRenderedExpressionRlRequest: prepare } = await import('../services/openAiOutcomeRenderedExpressionRlProviderAdapter.js')
    const { RL_REQUIREMENT_APPLICABILITY_TITLE_VERSION: v2, RL_REQUIREMENT_APPLICABILITY_RENDERING_CUE_VERSION: v3,
      outcomeRlRequirementApplicabilityInstructionsForVersion: select, projectOutcomeRlRequirementApplicabilityPolicy: policy } = await import('../services/outcomeRlRequirementApplicabilityPolicy.js')
    expect(select(v3).slice(0, 3)).toEqual(select(v2))
    expect(select(v3)).toHaveLength(4)
    expect(select(v3)[3]).toBe("Distinguish an output type's semantic purpose and required structure from a descriptive document title. A title need not repeat the Output Type name unless an applicable supplied requirement requires that wording; assess whether the actual title misrepresents the artefact's intent, evidence status or audience use. Assess quotation boundaries from the complete supplied visible lead-in, semantic blockquote rendering and attribution together. An equivalent clear quotation cue does not require a particular synonym such as 'Quotation:' unless a supplied requirement demands it. Still require changes for any concrete misleading identity, unclear source/generated-text boundary, unreadable density or assistive-technology/navigation defect; identify the affected text or rendered feature and its consequence. These distinctions do not waive any of the seven dimensions or prescribe a verdict.")
    const context = withApprovedMeaningBaseline(await makeNativeTransportContext({ selected: true, profileVersion: 'native-readable-expression.v16', methodContent: 'Unit method. '.repeat(10000) }))
    const options = { renderedSurface: true, plainRenderedSurface: true, renderedOutline: true, applicabilityReview: true, visibleQuotations: true, applicabilityPolicyVersion: v2 }
    const clone = jest.spyOn(global, 'structuredClone').mockImplementation(value => JSON.parse(JSON.stringify(value)))
    try {
      const original = JSON.stringify(context), old = prepare(context, options), nextOptions = { ...options, applicabilityPolicyVersion: v3 }, next = prepare(context, nextOptions)
      const before = JSON.parse(old.requestBody.input), after = JSON.parse(next.requestBody.input)
      expect({ ...after, reviewPolicy: before.reviewPolicy }).toEqual(before)
      expect(after.reviewPolicy).toEqual(policy(before.reviewPolicy.approvedMeaningBaselineReceiptHash, { version: v3 }))
      expect(next.requestBody.instructions).toBe(old.requestBody.instructions.replace(select(v2).join(' '), select(v3).join(' ')))
      expect(next.requestBody.instructions).not.toContain('h4/h5/h6')
      expect(next.requestBody.instructions).toContain('Assess exactly statements, headings, diagrams, hierarchy, qualification, accessibility and brand expression.')
      expect(next.transport.contextHash).toBe(old.transport.contextHash)
      expect(next.transport.candidateHash).toBe(old.transport.candidateHash)
      expect(next.transport.wireViewHash).toBe(old.transport.wireViewHash)
      expect(next.transport.renderedSurfaceHash).toBe(old.transport.renderedSurfaceHash)
      expect(next.transport.rendererFactsHash).toBe(old.transport.rendererFactsHash)
      expect(() => prepare(context, { ...nextOptions, applicabilityReview: false })).toThrow()
      expect(() => prepare(context, { ...nextOptions, visibleQuotations: false })).toThrow()
      expect(() => prepare(context, { ...nextOptions, applicabilityPolicyVersion: 'unknown' })).toThrow()
      const wrong = withApprovedMeaningBaseline(await makeNativeTransportContext({ selected: true, profileVersion: 'native-readable-expression.v15' }))
      expect(() => prepare(wrong, nextOptions)).toThrow()
      const partial = structuredClone(context); delete partial.approvedMeaningBaseline
      expect(() => prepare(partial, nextOptions)).toThrow()
      expect(JSON.stringify(context)).toBe(original)
      const document = context.selectedOutputDocuments[0]
      const rehash = () => { document.source.contentHash = 'sha256:' + createHash('sha256').update(document.content).digest('hex'); context.selectedOutputContract.packs[0].contentHash = document.source.contentHash }
      document.content += 'z'.repeat(300000 - Buffer.byteLength(next.serializedRequest)); rehash()
      expect(Buffer.byteLength(prepare(context, nextOptions).serializedRequest)).toBe(300000)
      document.content += 'z'; rehash()
      expect(() => prepare(context, nextOptions)).toThrow(/too large/)
    } finally { clone.mockRestore() }
  })
  it('corrects title-scope and renderer instructions only under the explicit fixed-source v2 policy', async () => {
    const { prepareOutcomeRenderedExpressionRlRequest: prepare } = await import('../services/openAiOutcomeRenderedExpressionRlProviderAdapter.js')
    const { RL_REQUIREMENT_APPLICABILITY_VERSION: v1, RL_REQUIREMENT_APPLICABILITY_TITLE_VERSION: v2,
      RL_REQUIREMENT_APPLICABILITY_INSTRUCTIONS: first, outcomeRlRequirementApplicabilityInstructionsForVersion: select,
      projectOutcomeRlRequirementApplicabilityPolicy: policy } = await import('../services/outcomeRlRequirementApplicabilityPolicy.js')
    expect(select(v2).slice(0, 2)).toEqual(first)
    expect(select(v2)).toHaveLength(3)
    expect(select(v2)[2]).toBe('A single document title is distinct from the required schema sections; its presence alone does not add an extra schema section. Check the actual required section labels, order and visible hierarchy against the selected requirements. A misleading title or genuine heading/section mismatch or ambiguity may still require changes.')
    expect(policy('a'.repeat(64))).toEqual(policy('a'.repeat(64), { version: v1 }))
    expect(() => policy('a'.repeat(64), { version: 'unsupported' })).toThrow()
    expect(() => policy('invalid', { version: v2 })).toThrow()
    const context = withApprovedMeaningBaseline(await makeNativeTransportContext({ selected: true, profileVersion: 'native-readable-expression.v14' }))
    const options = { renderedSurface: true, plainRenderedSurface: true, renderedOutline: true, applicabilityReview: true, visibleQuotations: true }
    const clone = jest.spyOn(global, 'structuredClone').mockImplementation(value => JSON.parse(JSON.stringify(value)))
    try {
      const original = JSON.stringify(context), previous = prepare(context, options), next = prepare(context, { ...options, applicabilityPolicyVersion: v2 })
      const oldWire = JSON.parse(previous.requestBody.input), newWire = JSON.parse(next.requestBody.input)
      expect(previous.serializedRequest).toBe(prepare(context, { ...options, applicabilityPolicyVersion: v1 }).serializedRequest)
      expect(newWire.context).toEqual(oldWire.context)
      expect(newWire.rendererFacts).toEqual(oldWire.rendererFacts)
      expect(newWire.renderedSurfaceProjection).toEqual(oldWire.renderedSurfaceProjection)
      expect(newWire.auditProjection).toEqual(oldWire.auditProjection)
      expect(newWire.reviewPolicy).toEqual(policy(oldWire.reviewPolicy.approvedMeaningBaselineReceiptHash, { version: v2 }))
      expect(next.transport.candidateHash).toBe(previous.transport.candidateHash)
      expect(next.transport.contextHash).toBe(previous.transport.contextHash)
      expect(next.transport.wireViewHash).toBe(previous.transport.wireViewHash)
      expect(next.transport.renderedSurfaceHash).toBe(previous.transport.renderedSurfaceHash)
      expect(previous.requestBody.instructions).toContain('headings to h4/h5/h6')
      expect(next.requestBody.instructions).not.toContain('h4/h5/h6')
      expect(next.requestBody.instructions).not.toContain('fenced payloads to escaped pre/code')
      expect(next.requestBody.instructions).toContain('document title at h1, five schema sections at h2 and topics at h3')
      expect(next.requestBody.instructions).toContain('semantic blockquotes with preserved whitespace')
      expect(next.requestBody.instructions).toContain(select(v2)[2])
      expect(next.requestBody.instructions).toContain('Assess exactly statements, headings, diagrams, hierarchy, qualification, accessibility and brand expression.')
      expect(() => prepare(context, { ...options, applicabilityPolicyVersion: 'unsupported' })).toThrow()
      expect(() => prepare(context, { ...options, applicabilityReview: false, applicabilityPolicyVersion: v2 })).toThrow()
      expect(() => prepare(context, { ...options, visibleQuotations: false, applicabilityPolicyVersion: v2 })).toThrow()
      const other = withApprovedMeaningBaseline(await makeNativeTransportContext({ selected: true, profileVersion: 'native-readable-expression.v13' }))
      expect(() => prepare(other, { ...options, applicabilityPolicyVersion: v2 })).toThrow()
      expect(JSON.stringify(context)).toBe(original)
    } finally { clone.mockRestore() }
  })
  it.each(['native-readable-expression.v13', 'native-readable-expression.v14', 'native-readable-expression.v15', 'native-readable-expression.v16', 'native-readable-expression.v17'])('admits 300000 bytes only for fully validated %s and rejects the next byte and partial admission', async profileVersion => {
    const { prepareOutcomeRenderedExpressionRlRequest: prepare } = await import('../services/openAiOutcomeRenderedExpressionRlProviderAdapter.js')
    const context = withApprovedMeaningBaseline(await makeNativeTransportContext({ selected: true, profileVersion, methodContent: 'Unit method. '.repeat(10000) }))
    const options = { renderedSurface: true, plainRenderedSurface: true, renderedOutline: true, applicabilityReview: true, visibleQuotations: true,
      ...(['native-readable-expression.v15', 'native-readable-expression.v16', 'native-readable-expression.v17'].includes(profileVersion) ? { applicabilityPolicyVersion: profileVersion.endsWith('v17') ? 'rl-requirement-applicability.v3' : 'rl-requirement-applicability.v2', ...(profileVersion.endsWith('v17') ? { reasoningReview: true } : {}) } : {}) }
    const clone = jest.spyOn(global, 'structuredClone').mockImplementation(value => JSON.parse(JSON.stringify(value)))
    try {
      const prepared = prepare(context, options), wire = JSON.parse(prepared.requestBody.input)
      expect(wire.renderedSurfaceProjection.contractVersion).toBe(profileVersion.endsWith('v17') ? 'rl-rendered-customer-surface.v13' : profileVersion.endsWith('v16') ? 'rl-rendered-customer-surface.v12' : profileVersion.endsWith('v15') ? 'rl-rendered-customer-surface.v11' : profileVersion.endsWith('v14') ? 'rl-rendered-customer-surface.v10' : 'rl-rendered-customer-surface.v9')
      expect(wire.context.candidate.format).toBe('RENDERED_QUOTATION_SEGMENTS_V1')
      expect(() => prepare(context, { ...options, visibleQuotations: false })).toThrow()
      if (profileVersion.endsWith('v17')) expect(() => prepare(context, { ...options, reasoningReview: false })).toThrow()
      expect(() => prepare(context, { ...options, applicabilityReview: false })).toThrow()
      if (['native-readable-expression.v15', 'native-readable-expression.v16', 'native-readable-expression.v17'].includes(profileVersion)) expect(() => prepare(context, { ...options, applicabilityPolicyVersion: 'rl-requirement-applicability.v1' })).toThrow()
      const partial = structuredClone(context); delete partial.approvedMeaningBaseline
      expect(() => prepare(partial, options)).toThrow()
      const document = context.selectedOutputDocuments[0]
      const rehash = () => { document.source.contentHash = 'sha256:' + createHash('sha256').update(document.content).digest('hex'); context.selectedOutputContract.packs[0].contentHash = document.source.contentHash }
      document.content += 'z'.repeat(300000 - Buffer.byteLength(prepared.serializedRequest)); rehash()
      expect(Buffer.byteLength(prepare(context, options).serializedRequest)).toBe(300000)
      document.content += 'z'; rehash()
      expect(() => prepare(context, options)).toThrow(/too large/)
    } finally { clone.mockRestore() }
  })
  it.each([false, true])('clarifies review applicability with complete context unchanged (document profile: %s)', async expression => {
    const { prepareOutcomeRenderedExpressionRlRequest: prepare } = await import('../services/openAiOutcomeRenderedExpressionRlProviderAdapter.js')
    const { projectOutcomeRlRequirementApplicabilityPolicy, RL_REQUIREMENT_APPLICABILITY_INSTRUCTIONS } = await import('../services/outcomeRlRequirementApplicabilityPolicy.js')
    const { projectOutcomeApprovedMeaningBaselineReceipt } = await import('../services/outcomeApprovedMeaningBaselineService.js')
    const context = withApprovedMeaningBaseline(await makeNativeTransportContext({ selected: true, expression,
      profileVersion: expression ? 'native-readable-expression.v8' : 'native-readable-expression.v2' }))
    const options = { renderedSurface: true, plainRenderedSurface: true, renderedOutline: true }
    const clone = jest.spyOn(global, 'structuredClone').mockImplementation(value => JSON.parse(JSON.stringify(value)))
    try {
      const original = JSON.stringify(context), prior = prepare(context, options)
      const prepared = prepare(context, { ...options, applicabilityReview: true })
      const before = JSON.parse(prior.requestBody.input), wire = JSON.parse(prepared.requestBody.input)
      expect(wire.transportVersion).toBe('rl-requirement-applicability.v1')
      expect(wire.context).toEqual(before.context)
      expect(wire.rendererFacts).toEqual(before.rendererFacts)
      expect(wire.auditProjection).toEqual(before.auditProjection)
      expect(wire.renderedSurfaceProjection).toEqual(before.renderedSurfaceProjection)
      const receiptHash = hashOutcomeQualityStageValue(projectOutcomeApprovedMeaningBaselineReceipt(context.approvedMeaningBaseline))
      expect(wire.reviewPolicy).toEqual(projectOutcomeRlRequirementApplicabilityPolicy(receiptHash))
      expect(prepared.transport.approvedMeaningBaselineReceiptHash).toBe(receiptHash)
      expect(prepared.transport.applicabilityInstructionsHash).toBe(createHash('sha256').update(RL_REQUIREMENT_APPLICABILITY_INSTRUCTIONS.join(' ')).digest('hex'))
      for (const paragraph of RL_REQUIREMENT_APPLICABILITY_INSTRUCTIONS) expect(prepared.requestBody.instructions).toContain(paragraph)
      expect(prepared.requestBody.text).toEqual(prior.requestBody.text)
      expect(prepared.transport.candidateHash).toBe(prior.transport.candidateHash)
      expect(prepared.transport.renderedSurfaceHash).toBe(prior.transport.renderedSurfaceHash)
      expect(prepare(context, { ...options, applicabilityReview: false }).serializedRequest).toBe(prior.serializedRequest)
      expect(() => prepare(context, { ...options, applicabilityReview: 1 })).toThrow()
      expect(() => prepare(context, { applicabilityReview: true })).toThrow()
      expect(() => prepare(context, { ...options, applicabilityReview: true, visibleQuotations: true })).toThrow()
      const old = { ...context, contractVersion: 'fs-003-rendered-expression-rl-provider-safe-context.v0.4' }
      delete old.approvedMeaningBaseline
      expect(() => prepare(old, { ...options, applicabilityReview: true })).toThrow()
      expect(JSON.stringify(context)).toBe(original)
      if (expression) {
        context.methodDocument = makeDocument('Unit policy boundary. '.repeat(10000).slice(0, 180000))
        const policyOptions = { ...options, applicabilityReview: true }
        const beforeBytes = Buffer.byteLength(prepare(context, policyOptions).serializedRequest)
        const document = context.selectedOutputDocuments[0]
        const rehash = () => {
          document.source.contentHash = `sha256:${createHash('sha256').update(document.content).digest('hex')}`
          context.selectedOutputContract.packs[0].contentHash = document.source.contentHash
        }
        document.content += 'z'.repeat(288000 - beforeBytes); rehash()
        expect(Buffer.byteLength(prepare(context, policyOptions).serializedRequest)).toBe(288000)
        document.content += 'z'; rehash()
        expect(() => prepare(context, policyOptions)).toThrow(/too large/)
      }
    } finally { clone.mockRestore() }
  })
  it('binds document v8 zero-offset semantics to its facts and surface without changing upstream meaning', async () => {
    const { prepareOutcomeRenderedExpressionRlRequest: prepare } = await import('../services/openAiOutcomeRenderedExpressionRlProviderAdapter.js')
    const context = withApprovedMeaningBaseline(await makeNativeTransportContext({ selected: true, profileVersion: 'native-readable-expression.v8' }))
    const clone = jest.spyOn(global, 'structuredClone').mockImplementation(value => JSON.parse(JSON.stringify(value)))
    try {
      const before = JSON.stringify(context)
      const prepared = prepare(context, { renderedSurface: true, plainRenderedSurface: true, renderedOutline: true })
      const wire = JSON.parse(prepared.requestBody.input)
      expect(wire.renderedSurfaceProjection.contractVersion).toBe('rl-rendered-customer-surface.v5')
      expect(wire.context.candidate.markdownHeadingOffset).toBe(0)
      expect(wire.rendererFacts.contractVersion).toBe('safe-markdown-outline-facts.v3')
      expect(wire.rendererFacts.renderer.headingOffset).toBe(0)
      expect(wire.rendererFacts.headings[0].htmlLevel).toBe(1)
      expect(wire.rendererFacts.headings.filter(row => row.markdownLevel === 2).every(row => row.htmlLevel === 2)).toBe(true)
      expect(prepared.requestBody.instructions).toContain('candidate.markdownHeadingOffset is explicitly zero')
      expect(prepared.requestBody.instructions).not.toContain('supplied h4/h5/h6 content')
      expect(wire.context.approvedMeaningBaseline).toEqual(context.approvedMeaningBaseline)
      expect(JSON.stringify(context)).toBe(before)
    } finally { clone.mockRestore() }
  })
  it('uses accessible surface and facts versions only for the explicitly bound v7 profile', async () => {
    const { prepareOutcomeRenderedExpressionRlRequest: prepare } = await import('../services/openAiOutcomeRenderedExpressionRlProviderAdapter.js')
    const context = withApprovedMeaningBaseline(await makeNativeTransportContext({ selected: true, profileVersion: 'native-readable-expression.v7' }))
    const options = { renderedSurface: true, plainRenderedSurface: true, renderedOutline: true }
    const clone = jest.spyOn(global, 'structuredClone').mockImplementation(value => JSON.parse(JSON.stringify(value)))
    try {
      const original = JSON.stringify(context), prepared = prepare(context, options), wire = JSON.parse(prepared.requestBody.input)
      expect(wire.renderedSurfaceProjection.contractVersion).toBe('rl-rendered-customer-surface.v4')
      expect(wire.renderedSurfaceProjection.renderer.sourceQuoteElement).toBe('blockquote')
      expect(wire.rendererFacts.contractVersion).toBe('safe-markdown-outline-facts.v2')
      expect(wire.rendererFacts.renderer.sourceSha256).toBe('4ebd38d903cb04d6fe231d65a07271b34ef2e1b57cf0b16e7f29bbdbb7dac2c5')
      expect(prepared.requestBody.instructions).toContain('Markdown # syntax is markup, not visible heading text')
      expect(wire.context.approvedMeaningBaseline).toEqual(context.approvedMeaningBaseline)
      expect(JSON.stringify(context)).toBe(original)
    } finally { clone.mockRestore() }
  })
  it('adds the approved baseline to v6 without changing raw candidate or exact customer surface', async () => {
    const { prepareOutcomeRenderedExpressionRlRequest: prepare } = await import('../services/openAiOutcomeRenderedExpressionRlProviderAdapter.js')
    const old = await makeNativeTransportContext({ selected: true, profileVersion: 'native-readable-expression.v6' })
    const context = withApprovedMeaningBaseline(old)
    const options = { renderedSurface: true, plainRenderedSurface: true, renderedOutline: true }
    const clone = jest.spyOn(global, 'structuredClone').mockImplementation(value => JSON.parse(JSON.stringify(value)))
    try {
      const previous = prepare(old, options), prepared = prepare(context, options)
      const before = JSON.parse(previous.requestBody.input), wire = JSON.parse(prepared.requestBody.input)
      expect(wire.transportVersion).toBe('rl-approved-meaning-rendered.v1')
      expect(wire.context.candidate).toEqual(before.context.candidate)
      expect(wire.context.methodDocument).toEqual(before.context.methodDocument)
      expect(wire.context.evidenceToMeaning).toEqual(before.context.evidenceToMeaning)
      expect(wire.context.selectedOutputDocuments).toEqual(before.context.selectedOutputDocuments)
      expect(prepared.transport.candidateHash).toBe(previous.transport.candidateHash)
      expect(prepared.transport.renderedSurfaceHash).toBe(previous.transport.renderedSurfaceHash)
      expect(wire.rendererFacts).toEqual(before.rendererFacts)
      expect(wire.context.approvedMeaningBaseline.approvedArl.findings).toHaveLength(5)
      expect(previous.transport.transportVersion).toBe('rl-plain-rendered-outline.v1')
    } finally { clone.mockRestore() }
  })
  it('preserves a complete first-native baseline and checks the isolated 288000-byte ceiling', async () => {
    const { prepareOutcomeRenderedExpressionRlRequest: prepare } = await import('../services/openAiOutcomeRenderedExpressionRlProviderAdapter.js')
    const { hashOutcomeApprovedMeaningBaseline, projectOutcomeApprovedMeaningBaselineReceipt } = await import('../services/outcomeApprovedMeaningBaselineService.js')
    const context = withApprovedMeaningBaseline(await makeNativeTransportContext({ selected: true, expression: false }))
    const options = { renderedSurface: true, plainRenderedSurface: true, renderedOutline: true }
    const clone = jest.spyOn(global, 'structuredClone').mockImplementation(value => JSON.parse(JSON.stringify(value)))
    try {
      const original = JSON.stringify(context), prepared = prepare(context, options), wire = JSON.parse(prepared.requestBody.input)
      expect(wire.transportVersion).toBe('rl-approved-meaning-rendered.v1')
      expect(wire.context.approvedMeaningBaseline).toEqual(context.approvedMeaningBaseline)
      expect(wire.renderedSurfaceProjection.contractVersion).toBe('rl-rendered-customer-surface.v1')
      expect(prepared.transport.approvedMeaningBaselineHash).toBe(hashOutcomeApprovedMeaningBaseline(context.approvedMeaningBaseline))
      expect(prepared.transport.approvedMeaningBaselineReceipt).toEqual(projectOutcomeApprovedMeaningBaselineReceipt(context.approvedMeaningBaseline))
      expect(prepared.requestBody.instructions).toContain('not additional rendered customer prose')
      expect(JSON.stringify(context)).toBe(original)
      expect(() => prepare(context, { ...options, renderedOutline: false })).toThrow()
      const partial = structuredClone(context); partial.approvedMeaningBaseline.approvedArl.findings.pop()
      expect(() => prepare(partial, options)).toThrow()
      const method = Array.from({ length: 18000 }, (_, i) => `Approved baseline boundary word ${i}. `).join('')
      context.methodDocument = makeDocument(method.slice(0, 180000))
      const doc = context.selectedOutputDocuments[0]
      const rehash = () => {
        doc.source.contentHash = `sha256:${createHash('sha256').update(doc.content).digest('hex')}`
        context.selectedOutputContract.packs[0].contentHash = doc.source.contentHash
      }
      const before = Buffer.byteLength(prepare(context, options).serializedRequest)
      doc.content += 'z'.repeat(288000 - before); rehash()
      expect(Buffer.byteLength(prepare(context, options).serializedRequest)).toBe(288000)
      doc.content += 'z'; rehash()
      expect(() => prepare(context, options)).toThrow(/too large/)
    } finally { clone.mockRestore() }
  })
  it('does not obtain the approved-meaning allowance by spoofing a version or partial baseline', async () => {
    const { prepareOutcomeRenderedExpressionRlRequest: prepare } = await import('../services/openAiOutcomeRenderedExpressionRlProviderAdapter.js')
    const context = await makeNativeTransportContext({ selected: true, expression: false })
    const options = { renderedSurface: true, plainRenderedSurface: true, renderedOutline: true }
    const spoofed = { ...context, contractVersion: 'fs-003-rendered-expression-rl-provider-safe-context.v0.5' }
    expect(() => prepare(spoofed, options)).toThrow()
    expect(() => prepare({ ...spoofed, approvedMeaningBaseline: { contractVersion: 'rl-approved-meaning-baseline.v1' } }, options)).toThrow()
  })
  it('sends the exact complete v5 surface view as unencoded JSON only by explicit opt-in', async () => {
    const { prepareOutcomeRenderedExpressionRlRequest: prepare } = await import('../services/openAiOutcomeRenderedExpressionRlProviderAdapter.js')
    const { projectOutcomeRlRenderedSurfaceContext } = await import('../services/outcomeRenderedExpressionRlSurfaceProjection.js')
    const context = await makeNativeTransportContext({ selected: true, profileVersion: 'native-readable-expression.v5' })
    const clone = jest.spyOn(global, 'structuredClone').mockImplementation(value => JSON.parse(JSON.stringify(value)))
    try {
      const options = { renderedSurface: true, plainRenderedSurface: true }
      const original = JSON.stringify(context), expected = projectOutcomeRlRenderedSurfaceContext(context)
      const prepared = prepare(context, options), wire = JSON.parse(prepared.requestBody.input)
      expect(wire).toEqual({ transportVersion: 'rl-plain-rendered-customer-surface.v1', context: expected.context,
        auditProjection: expected.auditProjectionReceipt, renderedSurfaceProjection: expected.projectionReceipt })
      expect(JSON.stringify(wire.context)).toBe(JSON.stringify(expected.context))
      expect(prepared.transport.wireViewHash).toBe(expected.projectionReceipt.reviewContextHash)
      expect(prepared.requestBody.instructions).toContain('No dictionary decoding')
      expect(prepared.requestBody.instructions).toContain('literal terminal periods')
      const { buildOutcomeRlRendererFacts, hashOutcomeRlRendererFacts } = await import('../services/outcomeRenderedExpressionRlRendererFacts.js')
      const outlined = prepare(context, { ...options, renderedOutline: true })
      const outlinedWire = JSON.parse(outlined.requestBody.input)
      expect(outlinedWire.transportVersion).toBe('rl-plain-rendered-outline.v1')
      expect(JSON.stringify(outlinedWire.context)).toBe(JSON.stringify(wire.context))
      expect(outlinedWire.rendererFacts).toEqual(buildOutcomeRlRendererFacts(wire.context.candidate))
      expect(outlined.transport.rendererFactsHash).toBe(hashOutcomeRlRendererFacts(outlinedWire.rendererFacts))
      expect(outlined.transport.rendererFactsReceipt.markdownHash).toBe(outlinedWire.rendererFacts.markdownHash)
      expect(outlined.requestBody.instructions).toContain('not a browser DOM observation')
      expect(prepare(context, { ...options, renderedOutline: false }).serializedRequest).toBe(prepared.serializedRequest)
      expect(() => prepare(context, { renderedOutline: true, renderedSurface: true })).toThrow()
      expect(JSON.stringify(context)).toBe(original)
      const implicit = prepare(context, { renderedSurface: true })
      expect(implicit.serializedRequest).toBe(prepare(context, { renderedSurface: true, plainRenderedSurface: false }).serializedRequest)
      expect(JSON.parse(implicit.requestBody.input).transportVersion).toBe('rl-rendered-customer-surface.v2')
      expect(() => prepare(context, { plainRenderedSurface: true })).toThrow()
      const old = await makeNativeTransportContext({ selected: true, profileVersion: 'native-readable-expression.v4' })
      expect(() => prepare(old, options)).toThrow()
      expect(() => prepare({ ...context, selectedOutputDocuments: [] }, options)).toThrow()
      const unitMethod = Array.from({ length: 18000 }, (_, i) => `Plain boundary word ${i}. `).join('')
      let low = 1, high = 190000
      while (low < high) {
        const middle = Math.ceil((low + high) / 2)
        context.methodDocument = makeDocument(unitMethod.slice(0, middle))
        try { prepare(context, options); low = middle } catch { high = middle - 1 }
      }
      context.methodDocument = makeDocument(unitMethod.slice(0, low - 256))
      const before = Buffer.byteLength(prepare(context, options).serializedRequest)
      const doc = context.selectedOutputDocuments[0]
      doc.content += 'z'.repeat(256000 - before)
      const rehash = () => {
        doc.source.contentHash = `sha256:${createHash('sha256').update(doc.content).digest('hex')}`
        context.selectedOutputContract.packs[0].contentHash = doc.source.contentHash
      }
      rehash()
      expect(Buffer.byteLength(prepare(context, options).serializedRequest)).toBe(256000)
      doc.content += 'z'; rehash()
      expect(() => prepare(context, options)).toThrow(/too large/)
      doc.content = doc.content.slice(0, -10000); rehash()
      const outlineOptions = { ...options, renderedOutline: true }
      const outlineBefore = Buffer.byteLength(prepare(context, outlineOptions).serializedRequest)
      doc.content += 'z'.repeat(256000 - outlineBefore); rehash()
      expect(Buffer.byteLength(prepare(context, outlineOptions).serializedRequest)).toBe(256000)
      doc.content += 'z'; rehash()
      expect(() => prepare(context, outlineOptions)).toThrow(/too large/)
    } finally { clone.mockRestore() }
  })
  it('admits selected output requirements for a first authored native candidate without inventing an expression manifest', async () => {
    const context = await makeNativeTransportContext({ selected: true, expression: false })
    expect(context.contractVersion).toBe('fs-003-rendered-expression-rl-provider-safe-context.v0.4')
    expect(context).not.toHaveProperty('nativeExpression')
    expect(context.candidate.sections.map(section => section.heading)).toEqual(context.evidenceToMeaning.sectionLedger.map(section => section.heading))
    expect(() => assertOutcomeRenderedExpressionRlProviderSafeContext(context)).not.toThrow()
    const { prepareOutcomeRenderedExpressionRlRequest: prepare } = await import('../services/openAiOutcomeRenderedExpressionRlProviderAdapter.js')
    // Jest's VM structuredClone creates objects in the host realm. Keep this
    // JSON-only unit clone in the tested module realm for the strict codec.
    const clone = jest.spyOn(global, 'structuredClone').mockImplementation(value => JSON.parse(JSON.stringify(value)))
    let prepared
    try { prepared = prepare(context, { readableCandidate: true, renderAuditProjection: true, renderedSurface: true }) }
    finally { clone.mockRestore() }
    expect(prepared.transport.auditProjectionVersion).toBe('rl-render-audit-projection.v1')
    expect(prepared.transport.renderedSurfaceProjectionReceipt.contractVersion).toBe('rl-rendered-customer-surface.v1')
    expect(JSON.parse(JSON.parse(prepared.serializedRequest).input).candidate.format).toBe('MARKDOWN')
    context.candidate.sections[0].heading = 'A different title'
    expect(() => assertOutcomeRenderedExpressionRlProviderSafeContext(context)).toThrow()
  })

  it('checks complete valid requests at the separate selected and legacy byte boundaries before dispatch', async () => {
    const { prepareOutcomeRenderedExpressionRlRequest: prepare } = await import('../services/openAiOutcomeRenderedExpressionRlProviderAdapter.js')
    const selected = await makeNativeTransportContext({ selected: true })
    const legacy = makeContext()
    const unitMethod = Array.from({ length: 12000 }, (_, index) => `Unit review boundary word ${index}. `).join('')
    for (const [context, ceiling, options] of [[selected, 200000, { readableCandidate: true }], [legacy, 160000, {}]]) {
      let low = 1, high = 190000
      while (low < high) {
        const middle = Math.ceil((low + high) / 2)
        context.methodDocument = makeDocument(unitMethod.slice(0, middle))
        try { prepare(context, options); low = middle } catch { high = middle - 1 }
      }
      context.methodDocument = makeDocument(unitMethod.slice(0, low - 256))
      const before = Buffer.byteLength(prepare(context, options).serializedRequest)
      context.businessRequest.instruction += 'z'.repeat(ceiling - before)
      expect(Buffer.byteLength(prepare(context, options).serializedRequest)).toBe(ceiling)
      context.businessRequest.instruction += 'z'
      expect(() => prepare(context, options)).toThrow(/too large/)
    }
    const spoofed = { ...makeContext(), contractVersion: 'fs-003-rendered-expression-rl-provider-safe-context.v0.4' }
    expect(() => prepare(spoofed)).toThrow()
  })

  it('keeps the non-native request context in its existing plain JSON representation', async () => {
    const { prepareOutcomeRenderedExpressionRlRequest } = await import('../services/openAiOutcomeRenderedExpressionRlProviderAdapter.js')
    const context = makeContext()
    const prepared = prepareOutcomeRenderedExpressionRlRequest(context)
    expect(JSON.parse(prepared.serializedRequest).input).toBe(JSON.stringify(context))
  })

  it('round-trips the complete admitted native context without changing candidate, method or evidence', async () => {
    const { prepareOutcomeRenderedExpressionRlRequest } = await import('../services/openAiOutcomeRenderedExpressionRlProviderAdapter.js')
    const { decodeOutcomeArlContext } = await import('../services/outcomeArlContextTransport.js')
    const context = await makeNativeTransportContext(), original = JSON.stringify(context)
    const prepared = prepareOutcomeRenderedExpressionRlRequest(context, { readableCandidate: true })
    const request = JSON.parse(prepared.serializedRequest), wire = JSON.parse(request.input)
    const { candidate, ...remainingContext } = context
    const decodedContext = decodeOutcomeArlContext(wire.context, { expectedBytes: Buffer.byteLength(JSON.stringify(remainingContext), 'utf8') })
    const restored = Object.fromEntries(Object.keys(context).map(key => [key, key === 'candidate' ? wire.candidate : decodedContext[key]]))
    expect(wire.transportVersion).toBe('rl-readable-candidate.v1')
    expect(wire.candidate).toEqual(candidate)
    expect(decodedContext).not.toHaveProperty('candidate')
    expect(JSON.stringify(restored)).toBe(original)
    expect(restored).toEqual(context)
    expect(readOutcomeMethodDocument(restored.methodDocument)).toBe(readOutcomeMethodDocument(context.methodDocument))
    expect(restored.evidenceToMeaning).toEqual(context.evidenceToMeaning)
    expect(wire.candidate.sections.at(-1).body).toBe(candidate.sections.at(-1).body)
    expect(wire.candidate.sections.at(-1).body.length).toBeGreaterThan(0)
    expect(Buffer.byteLength(request.input, 'utf8')).toBeLessThan(Buffer.byteLength(original, 'utf8'))
    expect(Buffer.byteLength(prepared.serializedRequest, 'utf8')).toBeLessThanOrEqual(160000)
    expect(prepared.requestIdentity).toBe(createHash('sha256').update(prepared.serializedRequest).digest('hex'))
    expect(prepared.transport).toEqual({ transportVersion: 'rl-readable-candidate.v1',
      candidateHash: createHash('sha256').update(JSON.stringify(candidate)).digest('hex'),
      contextHash: createHash('sha256').update(original).digest('hex') })
    expect(JSON.stringify(context)).toBe(original)
  })

  it('rejects altered native body content before encoding or dispatch', async () => {
    const { prepareOutcomeRenderedExpressionRlRequest } = await import('../services/openAiOutcomeRenderedExpressionRlProviderAdapter.js')
    const context = await makeNativeTransportContext()
    context.candidate.sections[1].body += '\nUnsupported rewritten meaning.'
    expect(() => prepareOutcomeRenderedExpressionRlRequest(context)).toThrow()
  })
})

const commercialFixture = () => {
  const keys = ['commercial-strategy-and-decision-paper', 'commercial-strategy-and-decision-paper-schema', 'strategic-advisory-style', 'executive-consulting-visual-style']
  const roles = ['OUTPUT_TYPE_DEFINITION', 'OUTPUT_SCHEMA', 'STYLE', 'VISUAL_SYSTEM']
  const documents = keys.map((key, index) => {
    const content = `# ${key}\nPreserve material limits and the selected section structure.\n`
    return { source: { packType: roles[index], packId: `pack-${key}`, packKey: key,
      versionId: `version-${key}`, semanticVersion: '1.0.0',
      contentHash: `sha256:${createHash('sha256').update(content).digest('hex')}`, contentFormat: 'MARKDOWN' }, content }
  })
  const outputContract = { outputTypeKey: keys[0], outputSchemaKey: keys[1], styleKey: keys[2], visualSystemKey: keys[3],
    sections: [...COMMERCIAL_OUTPUT_SECTION_KEYS], packs: documents.map(({ source: { contentFormat: _format, ...source } }) => source) }
  const source = makeSource()
  source.outputSnapshot = { ...source.outputSnapshot, candidateType: 'COMMERCIAL_STRATEGY_AND_DECISION_PAPER',
    expressionProfileVersion: 'outcome-commercial-expression.v1', outputContract,
    diagramApplicability: 'No diagrams are used in this document.',
    sections: COMMERCIAL_OUTPUT_SECTION_KEYS.map((sectionKey, index) => ({ ...source.outputSnapshot.sections[0],
      order: index + 1, sectionKey, heading: `Section ${index + 1}`, body: 'A possible bounded trial does not authorise execution.' })) }
  source.outputFingerprint = hashOutcomeQualityStageValue(source.outputSnapshot)
  const capture = jest.fn()
  const context = () => buildOutcomeRenderedExpressionRlProviderSafeContext({ captureExecutionEvidence: capture,
    knowledgeSelection: [{ versionId: 'rl-version-1', knowledgeLayer: 'COMMUNICATION_PATTERN', executionMode: 'PROVIDER_CONTEXT' }],
    methodDocument: makeDocument(), providerDescriptor,
    safeRequest: buildOutcomeStudioProviderSafeRequest({ providerDescriptor, providerInput: buildOutcomeRenderedExpressionRlProviderInput(source) }),
    sourceStageExecution: source, targetStageKey: OUTCOME_QUALITY_STAGES.RENDERED_EXPRESSION_RL,
    outputContractDocuments: documents })
  return { source, documents, outputContract, capture, context }
}

describe('selected Commercial output review mapping', () => {
  it.each(['outcome-commercial-expression.v1', 'outcome-commercial-expression.v2'])('carries all fourteen sections and complete pinned requirements for %s separately from unchanged RL guidance', (profile) => {
    const f = commercialFixture()
    f.source.outputSnapshot.expressionProfileVersion = profile
    f.source.outputFingerprint = hashOutcomeQualityStageValue(f.source.outputSnapshot)
    const context = f.context()
    expect(context.contractVersion).toBe(COMMERCIAL_RL_CONTEXT_VERSION)
    expect(context.candidate.candidateType).toBe('COMMERCIAL_STRATEGY_AND_DECISION_PAPER')
    expect(context.candidate.sections).toHaveLength(14)
    expect(context.candidate.diagramApplicability).toBe('No diagrams are used in this document.')
    expect(context.outputContractDocuments).toEqual(f.documents)
    expect(readOutcomeMethodDocument(context.methodDocument)).toBe(readOutcomeMethodDocument(makeDocument()))
    expect(context.businessRequest.instruction).toContain('Commercial Strategy and Decision Paper')
    expect(context.businessRequest.instruction).not.toContain('Executive Brief')
    expect(f.capture.mock.calls[0][0].selectedOutputContractReceipts).toHaveLength(4)
    expect(JSON.stringify(f.capture.mock.calls[0][0])).not.toContain('Preserve material limits')
  })
  it('uses selected-output instructions without introducing Executive Brief criteria', async () => {
    const fetchImpl = jest.fn(async () => response({ id: 'resp_commercial', status: 'completed',
      output: [{ type: 'message', content: [{ type: 'output_text', text: JSON.stringify(reviewOutput()) }] }] }))
    await makeAdapter(fetchImpl)({ providerContext: commercialFixture().context() })
    const body = JSON.parse(fetchImpl.mock.calls[0][1].body)
    expect(body.instructions).toContain('Commercial Strategy and Decision Paper')
    expect(body.instructions).toContain('Executive Brief is a separate output')
    expect(body.instructions).not.toContain('Review only the supplied Executive Brief')
    expect(body.truncation).toBe('disabled')
    expect(fetchImpl).toHaveBeenCalledTimes(1)
  })
  it.each(['missing', 'hash', 'version', 'format', 'identifier', 'privacy', 'fourteen', 'diagram', 'profile'])('fails closed for %s', (kind) => {
    const f = commercialFixture()
    if (kind === 'missing') f.documents.pop()
    if (kind === 'hash') f.documents[0].content += 'changed'
    if (kind === 'version') f.documents[0].source.semanticVersion = '2.0.0'
    if (kind === 'format') f.documents[0].source.contentFormat = 'HTML'
    if (kind === 'identifier') f.documents[0].source.packId = 'other'
    if (kind === 'privacy') {
      f.documents[0].content = 'Contact private@example.com'
      f.documents[0].source.contentHash = `sha256:${createHash('sha256').update(f.documents[0].content).digest('hex')}`
      f.source.outputSnapshot.outputContract.packs[0].contentHash = f.documents[0].source.contentHash
    }
    if (kind === 'fourteen') f.source.outputSnapshot.sections.pop()
    if (kind === 'diagram') f.source.outputSnapshot.diagramApplicability = 'No diagram review required.'
    if (kind === 'profile') f.source.outputSnapshot.expressionProfileVersion = 'outcome-commercial-expression.v3'
    f.source.outputFingerprint = hashOutcomeQualityStageValue(f.source.outputSnapshot)
    expect(f.context).toThrow()
  })
  it('loads only exact pinned registry versions and rejects inactive or missing content', async () => {
    const f = commercialFixture()
    const load = jest.fn(async ({ versionId }) => ({ ...f.documents.find((d) => d.source.versionId === versionId)?.source,
      available: true, status: 'ACTIVE', content: f.documents.find((d) => d.source.versionId === versionId)?.content }))
    expect(await loadCommercialReviewDocuments({ contract: f.outputContract, loadPackContent: load })).toEqual(f.documents)
    expect(load.mock.calls.map(([args]) => args)).toEqual(f.outputContract.packs.map(({ packId, versionId }) => ({ packId, versionId })))
    await expect(loadCommercialReviewDocuments({ contract: f.outputContract,
      loadPackContent: async () => ({ available: false }) })).rejects.toThrow()
    await expect(loadCommercialReviewDocuments({ contract: f.outputContract,
      loadPackContent: async (args) => ({ ...await load(args), status: 'DEPRECATED' }) })).rejects.toThrow()
  })
  it.each(['section key', 'diagram boolean', 'diagram description'])('rejects changed Commercial %s at direct adapter admission', (kind) => {
    const context = commercialFixture().context()
    if (kind === 'section key') context.candidate.sections[0].sectionKey = 'executive-position'
    if (kind === 'diagram boolean') context.candidate.sections[0].diagram.present = ''
    if (kind === 'diagram description') context.candidate.sections[0].diagram.description = 'Invented diagram'
    expect(() => assertOutcomeRenderedExpressionRlProviderSafeContext(context)).toThrow()
  })
})

const reviewOutput = () => ({
  outputType: OUTCOME_QUALITY_STAGE_OUTPUT_TYPES.RENDERED_EXPRESSION_RL,
  schemaVersion: OUTCOME_RENDERED_EXPRESSION_RL_SCHEMA_VERSION,
  overallStatus: 'PASS',
  findings: [
    'STATEMENTS', 'HEADINGS', 'DIAGRAMS', 'HIERARCHY', 'QUALIFICATION', 'ACCESSIBILITY', 'BRAND_EXPRESSION',
  ].map((dimension) => ({
    dimension,
    status: 'PASS',
    finding: `${dimension.replaceAll('_', ' ')} passes the rendered-expression review.`,
    requiredChange: false,
  })),
})

const response = (body, { ok = true, status = 200 } = {}) => ({
  ok,
  status,
  headers: { get: jest.fn(() => 'req_rl_qa') },
  json: jest.fn(async () => body),
})

const makeAdapter = (fetchImpl) => createOpenAiOutcomeRenderedExpressionRlProviderAdapter({
  apiKey: 'test-key-not-real',
  completionTimeoutMs: 300000,
  fetchImpl,
  maxOutputTokens: 4000,
  maxRetries: 0,
  model: 'gpt-5.2',
  now: () => 1000,
  pollIntervalMs: 1000,
  providerKey: 'openai',
  sleep: jest.fn(async () => {}),
  timeoutMs: 60000,
})

describe('Rendered-expression RL provider boundary', () => {
  const withLowInvocation = async run => {
    const providerContext = withApprovedMeaningBaseline(await makeNativeTransportContext({ selected: true, profileVersion: 'native-readable-expression.v16' }))
    const clone = jest.spyOn(global, 'structuredClone').mockImplementation(value => JSON.parse(JSON.stringify(value)))
    try { return await run({ providerContext, renderedSurface: true, plainRenderedSurface: true, renderedOutline: true,
      applicabilityReview: true, visibleQuotations: true, applicabilityPolicyVersion: 'rl-requirement-applicability.v3', reasoningReview: true }) }
    finally { clone.mockRestore() }
  }
  it('requires the server receipt callback before any low-reasoning provider submission', async () => withLowInvocation(async args => {
    const fetchImpl = jest.fn()
    await expect(makeAdapter(fetchImpl)(args)).rejects.toThrow(/receipt callback/)
    expect(fetchImpl).not.toHaveBeenCalled()
  }))
  it('awaits the acknowledgement before polling and the terminal receipt before returning the review', async () => withLowInvocation(async args => {
    const fetchImpl = jest.fn().mockResolvedValueOnce(response({ id: 'resp_low_awaited', status: 'queued', usage: { input_tokens: 100 } }))
      .mockResolvedValueOnce(response({ id: 'resp_low_awaited', status: 'completed', usage: { output_tokens: 400, total_tokens: 500, output_tokens_details: { reasoning_tokens: 200 } },
        output: [{ type: 'message', content: [{ type: 'output_text', text: JSON.stringify(reviewOutput()) }] }] }))
    let release
    const onProviderReceipt = jest.fn().mockImplementationOnce(() => new Promise(resolve => { release = resolve })).mockResolvedValue(undefined)
    const running = makeAdapter(fetchImpl)({ ...args, onProviderReceipt })
    await new Promise(resolve => setImmediate(resolve))
    expect(fetchImpl).toHaveBeenCalledTimes(1)
    expect(onProviderReceipt).toHaveBeenCalledTimes(1)
    expect(onProviderReceipt.mock.calls[0][0]).toEqual({ requestIdentity: expect.stringMatching(/^[a-f0-9]{64}$/), responseId: 'resp_low_awaited', status: 'queued', tokenUsage: { inputTokens: 100 } })
    release()
    const result = await running
    expect(fetchImpl).toHaveBeenCalledTimes(2)
    expect(onProviderReceipt).toHaveBeenCalledTimes(2)
    expect(onProviderReceipt.mock.calls[1][0]).toEqual({ requestIdentity: onProviderReceipt.mock.calls[0][0].requestIdentity, responseId: 'resp_low_awaited', status: 'completed', tokenUsage: { outputTokens: 400, totalTokens: 500, reasoningTokens: 200 } })
    expect(result.metadata.tokenUsage).toEqual({ outputTokens: 400, totalTokens: 500, reasoningTokens: 200 })
    expect(result.metadata.invocationProfile.reasoning.effort).toBe('low')
    expect(JSON.parse(fetchImpl.mock.calls[0][1].body).reasoning).toEqual({ effort: 'low' })
  }))
  it('preserves an observed incomplete acknowledgement before failing without retry or accepting partial output', async () => withLowInvocation(async args => {
    const fetchImpl = jest.fn().mockResolvedValueOnce(response({ id: 'resp_low_incomplete', status: 'queued' }))
      .mockResolvedValueOnce(response({ id: 'resp_low_incomplete', status: 'incomplete', usage: { output_tokens: 4000, output_tokens_details: { reasoning_tokens: 3500 } },
        incomplete_details: { reason: 'max_output_tokens' }, output: [{ type: 'message', content: [{ type: 'output_text', text: JSON.stringify(reviewOutput()) }] }] }))
    const onProviderReceipt = jest.fn(async () => {})
    await expect(makeAdapter(fetchImpl)({ ...args, onProviderReceipt })).rejects.toMatchObject({ details: { reason: 'RENDERED_EXPRESSION_RL_PROVIDER_REQUEST_FAILED' } })
    expect(fetchImpl).toHaveBeenCalledTimes(2)
    expect(onProviderReceipt.mock.calls[1][0]).toEqual({ requestIdentity: expect.any(String), responseId: 'resp_low_incomplete', status: 'incomplete', tokenUsage: { outputTokens: 4000, reasoningTokens: 3500 } })
    expect(Object.keys(onProviderReceipt.mock.calls[1][0])).toEqual(['requestIdentity', 'responseId', 'status', 'tokenUsage'])
  }))
  it.each(['failed', 'cancelled'])('records terminal %s before stopping the low invocation', async status => withLowInvocation(async args => {
    const fetchImpl = jest.fn(async () => response({ id: 'resp_low_terminal', status }))
    const onProviderReceipt = jest.fn(async () => {})
    await expect(makeAdapter(fetchImpl)({ ...args, onProviderReceipt })).rejects.toMatchObject({ details: { reason: 'RENDERED_EXPRESSION_RL_PROVIDER_REQUEST_FAILED' } })
    expect(fetchImpl).toHaveBeenCalledTimes(1)
    expect(onProviderReceipt).toHaveBeenCalledTimes(2)
    expect(onProviderReceipt.mock.calls[1][0].status).toBe(status)
  }))
  it('stops before polling when acknowledgement persistence rejects', async () => withLowInvocation(async args => {
    const fetchImpl = jest.fn(async () => response({ id: 'resp_low_ack_rejected', status: 'queued' }))
    const onProviderReceipt = jest.fn(async () => { throw new Error('Acknowledgement persistence rejected') })
    await expect(makeAdapter(fetchImpl)({ ...args, onProviderReceipt })).rejects.toThrow('Acknowledgement persistence rejected')
    expect(fetchImpl).toHaveBeenCalledTimes(1)
  }))
  it('awaits terminal persistence before attempting to parse even malformed output', async () => withLowInvocation(async args => {
    const fetchImpl = jest.fn().mockResolvedValueOnce(response({ id: 'resp_low_parse_order', status: 'queued' }))
      .mockResolvedValueOnce(response({ id: 'resp_low_parse_order', status: 'completed', output: [] }))
    const onProviderReceipt = jest.fn().mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error('Terminal persistence rejected'))
    await expect(makeAdapter(fetchImpl)({ ...args, onProviderReceipt })).rejects.toThrow('Terminal persistence rejected')
    expect(fetchImpl).toHaveBeenCalledTimes(2)
  }))
  it('leaves absent usage unknown and never creates reasoning counts or retained response content', async () => withLowInvocation(async args => {
    const fetchImpl = jest.fn(async () => response({ id: 'resp_low_usage_unknown', status: 'completed',
      output: [{ type: 'message', content: [{ type: 'output_text', text: JSON.stringify(reviewOutput()) }] }] }))
    const onProviderReceipt = jest.fn(async () => {})
    const result = await makeAdapter(fetchImpl)({ ...args, onProviderReceipt })
    expect(result.metadata.tokenUsage).toEqual({})
    for (const [receipt] of onProviderReceipt.mock.calls) expect(Object.keys(receipt)).toEqual(['requestIdentity', 'responseId', 'status'])
  }))
  it('does not let an unvalidated native basis widen the legacy RL context', () => {
    const context = makeContext(), before = JSON.stringify(context)
    context.nativeWorkingDraftBasis = { stageExecutionId: 'unverified-stage', outputFingerprint: 'a'.repeat(64) }
    expect(() => assertOutcomeRenderedExpressionRlProviderSafeContext(context)).toThrow()
    delete context.nativeWorkingDraftBasis
    expect(JSON.stringify(context)).toBe(before)
    expect(assertOutcomeRenderedExpressionRlProviderSafeContext(context)).toBe(context)
  })
  it('never accepts an incomplete response as a successful review', async () => {
    const fetchImpl = jest.fn(async () => response({
      id: 'resp_incomplete', status: 'incomplete',
      output: [{ type: 'message', content: [{ type: 'output_text', text: JSON.stringify(reviewOutput()) }] }],
    }))
    await expect(makeAdapter(fetchImpl)({ providerContext: makeContext() })).rejects.toMatchObject({
      details: { reason: 'RENDERED_EXPRESSION_RL_PROVIDER_REQUEST_FAILED' },
    })
    expect(fetchImpl).toHaveBeenCalledTimes(1)
  })
  it.each([
    [400, 'context_length_exceeded', 'RENDERED_EXPRESSION_RL_PROVIDER_CONTEXT_OVERFLOW'],
    [500, 'context_window_exceeded', 'RENDERED_EXPRESSION_RL_PROVIDER_CONTEXT_OVERFLOW'],
    [200, 'context_overflow', 'RENDERED_EXPRESSION_RL_PROVIDER_CONTEXT_OVERFLOW'],
    [400, 'invalid_request_error', 'RENDERED_EXPRESSION_RL_PROVIDER_REJECTED'],
  ])('rejects context overflow distinctly without retry (%s %s)', async (status, code, reason) => {
    const fetchImpl = jest.fn(async () => response({ error: { code } }, { status, ok: status === 200 }))
    await expect(makeAdapter(fetchImpl)({ providerContext: makeContext() })).rejects.toMatchObject({ details: { reason } })
    expect(fetchImpl).toHaveBeenCalledTimes(1)
    expect(JSON.parse(fetchImpl.mock.calls[0][1].body).truncation).toBe('disabled')
  })
  it('rejects personal data in canonical RL text without altering the document', () => {
    const document = makeDocument('# Review\nContact qa@example.com for review.')
    expect(() => makeContext(document)).toThrow()
    expect(readOutcomeMethodDocument(document)).toBe('# Review\nContact qa@example.com for review.')
  })
  it('normalizes the KCP lifecycleStatus field for exact canonical document loading', () => {
    const document = makeDocument()
    const pack = { ...document.source, lifecycleStatus: 'ACTIVE', packType: 'RL', activationId: 'rl-activation', capabilityKey: 'rendered-expression-review', executionMode: 'PROVIDER_CONTEXT', boundary: 'POST_GENERATION_VALIDATION' }
    const selection = normalizeOutcomeRenderedExpressionRlMethodSelection(pack)
    expect(selection.status).toBe('ACTIVE')
    expect(pack).not.toHaveProperty('status')
    expect(buildOutcomeMethodDocument({ role: 'RL', selection, loaded: { ...document.source, status: 'ACTIVE', available: true, content: readOutcomeMethodDocument(document) } })).toEqual(document)
  })

  it.each([
    { lifecycleStatus: 'ACTIVE', status: 'DEPRECATED' },
    { lifecycleStatus: 'DEPRECATED', status: 'ACTIVE' },
    { lifecycleStatus: 'DRAFT' }, {},
  ])('rejects missing or contradictory KCP lifecycle %#', (pack) => {
    expect(() => normalizeOutcomeRenderedExpressionRlMethodSelection(pack)).toThrow()
  })
  it('transmits every chunk of the upgraded full source and captures only text-free provenance', async () => {
    const content = '# Review\r\n' + '| preserve 😀 | full prose |\r\n'.repeat(700) + '\nFinal instruction.  \n'
    const document = makeDocument(content, 'rl-version-2')
    const capture = jest.fn()
    const context = makeContext(document, capture)
    const fetchImpl = jest.fn(async () => response({
      id: 'resp_full_source', status: 'completed',
      output: [{ type: 'message', content: [{ type: 'output_text', text: JSON.stringify(reviewOutput()) }] }],
    }))
    await makeAdapter(fetchImpl)({ providerContext: context })
    const transmitted = JSON.parse(JSON.parse(fetchImpl.mock.calls[0][1].body).input).methodDocument
    expect(transmitted).toEqual(document)
    expect(transmitted.chunks.length).toBeGreaterThan(1)
    expect(readOutcomeMethodDocument(transmitted)).toBe(content)
    const evidence = capture.mock.calls[0][0]
    expect(evidence.methodDocumentReceipts[0]).toMatchObject({ versionId: 'rl-version-2', contentHash: document.source.contentHash, chunkCount: document.chunks.length })
    expect(evidence.packs[0].status).toBe('NOT_RECORDED')
    expect(JSON.stringify(evidence)).not.toContain('Final instruction')
    expect(JSON.stringify(evidence)).not.toContain('chunks')
  })

  it.each(['missing', 'reordered', 'modified', 'hash'])('rejects %s source coverage before provider invocation', async (kind) => {
    const context = makeContext(makeDocument('Canonical guidance.\n'.repeat(1000)))
    if (kind === 'missing') context.methodDocument.chunks.pop()
    if (kind === 'reordered') context.methodDocument.chunks.reverse()
    if (kind === 'modified') context.methodDocument.chunks[0].text = 'Changed'
    if (kind === 'hash') context.methodDocument.source.contentHash = 'sha256:' + '0'.repeat(64)
    const fetchImpl = jest.fn()
    await expect(makeAdapter(fetchImpl)({ providerContext: context })).rejects.toThrow()
    expect(fetchImpl).not.toHaveBeenCalled()
  })

  it('rejects the final serialized request budget without truncating source', async () => {
    const document = makeDocument('"'.repeat(79000))
    const context = makeContext(document)
    const fetchImpl = jest.fn()
    await expect(makeAdapter(fetchImpl)({ providerContext: context })).rejects.toThrow(/too large/)
    expect(fetchImpl).not.toHaveBeenCalled()
    expect(readOutcomeMethodDocument(document)).toBe('"'.repeat(79000))
  })

  it('appends a second failed RL attempt behind the immutable first failure and revised candidate', () => {
    const latestRl = {
      stageExecutionId: 'outcome_quality_stage_rl_attempt_1',
      attemptNumber: 1,
      attemptFingerprint: 'a'.repeat(64),
      status: OUTCOME_QUALITY_STAGE_STATUSES.FAILED,
      failure: { failureCode: 'RENDERED_EXPRESSION_RL_REQUIRED_CHANGE', retryable: false },
    }
    const source = makeSource()
    source.attemptFingerprint = 'b'.repeat(64)
    source.outputSnapshot.revisionScope = 'EXPRESSION_ONLY'
    source.outputSnapshot.remediationSourceStageExecutionId = latestRl.stageExecutionId
    source.outputSnapshot.remediationSourceAttemptFingerprint = latestRl.attemptFingerprint
    expect(buildOutcomeRenderedExpressionRlFailureLineage({ latestRl, source })).toEqual({
      expectedLatestAttemptNumber: 1,
      predecessorStageExecutionId: latestRl.stageExecutionId,
      predecessorAttemptFingerprint: latestRl.attemptFingerprint,
    })
    delete source.outputSnapshot.revisionScope
    expect(() => buildOutcomeRenderedExpressionRlFailureLineage({ latestRl, source }))
      .toThrow(expect.objectContaining({ code: 'OUTCOME_RENDERED_EXPRESSION_RL_STAGE_HISTORY_INVALID' }))
  })

  it('projects the exact visible candidate without internal lineage identifiers', () => {
    const context = makeContext()
    expect(context.candidate).toEqual({
      candidateType: 'EXECUTIVE_BRIEF',
      title: 'Parlon Executive Brief',
      sections: [{
        order: 1,
        heading: 'Executive position',
        body: 'Parlon can proceed with a bounded decision while retaining the stated evidence limitations.',
        qualification: 'Delivery channel remains unspecified.',
        diagram: { present: false, description: '', accessibleText: '' },
      }],
      visibleGaps: ['Delivery channel remains unspecified'],
    })
    expect(JSON.stringify(context)).not.toContain('internal-')
  })

  it.each([
    ['email', 'Contact qa@example.com for the decision.'],
    ['credential', 'api_key=not-a-real-provider-secret'],
    ['URL', 'See https://example.com/private-source for evidence.'],
  ])('rejects an unsafe %s anywhere in the projected candidate before provider submission', (_label, unsafeText) => {
    const source = makeSource()
    source.outputSnapshot.sections[0].body = unsafeText
    source.outputFingerprint = hashOutcomeQualityStageValue(source.outputSnapshot)
    expect(() => buildOutcomeRenderedExpressionRlProviderSafeContext({
      knowledgeSelection: [{ versionId: 'rl-version-1', knowledgeLayer: 'COMMUNICATION_PATTERN', executionMode: 'PROVIDER_CONTEXT' }],
  methodDocument: makeDocument(),
      providerDescriptor,
      safeRequest: buildOutcomeStudioProviderSafeRequest({ providerDescriptor, providerInput }),
      sourceStageExecution: source,
      targetStageKey: OUTCOME_QUALITY_STAGES.RENDERED_EXPRESSION_RL,
    })).toThrow(expect.objectContaining({ code: 'GRR_PROVIDER_SAFE_CONTEXT_BLOCKED' }))
  })

  it('revalidates the candidate when an already-built context is supplied directly', () => {
    const context = makeContext()
    context.candidate.sections[0].body = 'Bearer unsafe-test-token'
    expect(() => assertOutcomeRenderedExpressionRlProviderSafeContext(context))
      .toThrow(expect.objectContaining({ code: 'GRR_PROVIDER_SAFE_CONTEXT_BLOCKED' }))
  })

  it('executes one no-retry Responses call and returns all seven RL dimensions', async () => {
    const fetchImpl = jest.fn(async () => response({
      id: 'resp_rl_qa_1',
      status: 'completed',
      created_at: 1,
      output: [{ type: 'message', content: [{ type: 'output_text', text: JSON.stringify(reviewOutput()) }] }],
      usage: { input_tokens: 100, output_tokens: 200, total_tokens: 300 },
    }))
    const adapter = makeAdapter(fetchImpl)
    const result = await adapter({ providerContext: makeContext() })
    expect(adapter.configurationVersion).toBe(OUTCOME_RENDERED_EXPRESSION_RL_PROVIDER_CONFIG_VERSION)
    expect(fetchImpl).toHaveBeenCalledTimes(1)
    const requestBody = JSON.parse(fetchImpl.mock.calls[0][1].body)
    expect(readOutcomeMethodDocument(JSON.parse(requestBody.input).methodDocument)).toBe(readOutcomeMethodDocument(makeDocument()))
    expect(result.output.overallStatus).toBe('PASS')
    expect(result.output.findings).toHaveLength(7)
    expect(result.metadata).toEqual(expect.objectContaining({
      responseId: 'resp_rl_qa_1',
      storeRequested: false,
      responseSchema: {
        name: OUTCOME_RENDERED_EXPRESSION_RL_PROVIDER_RESPONSE_SCHEMA_NAME,
        version: OUTCOME_RENDERED_EXPRESSION_RL_SCHEMA_VERSION,
        strict: true,
        parsed: true,
      },
      tokenUsage: { inputTokens: 100, outputTokens: 200, totalTokens: 300 },
    }))
  })

  it('rejects duplicate dimensions and does not retry a transient provider response', async () => {
    const duplicate = reviewOutput()
    duplicate.findings[6].dimension = 'STATEMENTS'
    const invalidFetch = jest.fn(async () => response({
      id: 'resp_rl_qa_2',
      status: 'completed',
      output: [{ type: 'message', content: [{ type: 'output_text', text: JSON.stringify(duplicate) }] }],
    }))
    await expect(makeAdapter(invalidFetch)({ providerContext: makeContext() })).rejects.toMatchObject({
      code: 'OUTCOME_RENDERED_EXPRESSION_RL_PROVIDER_FAILED',
      details: { reason: 'RENDERED_EXPRESSION_RL_PROVIDER_OUTPUT_INVALID' },
    })
    const transientFetch = jest.fn(async () => response({}, { ok: false, status: 429 }))
    await expect(makeAdapter(transientFetch)({ providerContext: makeContext() })).rejects.toMatchObject({
      details: { reason: 'RENDERED_EXPRESSION_RL_PROVIDER_TRANSIENT_FAILURE' },
    })
    expect(transientFetch).toHaveBeenCalledTimes(1)
  })
})

const savedFailureFixture = () => {
  const runtime = { _id: '6ad715c91f39fea112115875', customerId: '6a6c75f2cace7a21bd41ef98', tenantId: '6a6c76e3cace7a21bd41eff9',
    frameworkKey: 'VMF', runtimeType: 'VALUE_NARRATIVE', packageKey: 'synthetic-package', packageVersion: '1.0.0' }
  const pack = { activationId: 'rl-activation', versionId: 'rl-version', contentHash: 'sha256:' + 'b'.repeat(64),
    packType: 'RL', knowledgeLayer: 'FRAMEWORK', executionMode: 'PROVIDER_CONTEXT', boundary: 'POST_GENERATION_VALIDATION', stageAssignments: ['RENDERED_EXPRESSION_RL'] }
  const plan = { planId: 'outcome_kcp_fixture', planVersion: 1, planFingerprint: 'a'.repeat(64), payload: {
    stagePlan: [{ stageKey: 'RENDERED_EXPRESSION_RL', order: 6, assignedActivationIds: [pack.activationId] }], resolution: { selectedPacks: [pack] } } }
  const source = { ...makeSource(), runtimeInstanceId: runtime._id, planId: plan.planId,
    planFingerprint: plan.planFingerprint, attemptFingerprint: 'c'.repeat(64) }
  const classification = { classification: 'NON_AUTHORITATIVE_SYNTHETIC_DEV_TEST', authoritative: false, runEventId: 'saved-title-claim' }
  const bindingFingerprint = hashOutcomeQualityStageValue({ targetStage: 'RENDERED_EXPRESSION_RL', planFingerprint: plan.planFingerprint,
    sourceStageExecutionId: source.stageExecutionId, sourceAttemptFingerprint: source.attemptFingerprint,
    sourceOutputFingerprint: source.outputFingerprint, providerContextVersion: 'fs-003-rendered-expression-rl-provider-safe-context.v0.2' })
  const payload = { outputTypeKey: 'RENDERED_EXPRESSION_RL', requestedOutputTypeKey: 'rendered-expression-rl',
    requestedStyleKey: 'executive-brief-review', executionIntent: 'Review the exact Executive Brief rendered expression without changing meaning.',
    idempotencyKey: `RENDERED_EXPRESSION_RL:${plan.planId}:v1:${bindingFingerprint.slice(0, 24)}`, workspaceType: 'PLATFORM', manifestId: plan.planId }
  const safeRequest = buildOutcomeStudioProviderSafeRequest({ providerDescriptor, providerInput: buildOutcomeRenderedExpressionRlProviderInput() })
  const initial = buildLiveTestRequestFingerprint({ payload: buildLiveTestEffectivePayload({ payload, safeRequest }), providerDescriptor,
    providerContextBindingFingerprint: bindingFingerprint, providerContextContractVersion: 'fs-003-rendered-expression-rl-provider-safe-context.v0.2',
    runtimeInstance: runtime, safeRequest })
  const fingerprint = 'sha256:' + createHash('sha256').update(JSON.stringify({ requestFingerprint: initial, syntheticClassification: classification })).digest('hex')
  const generatedOutput = reviewOutput(); generatedOutput.overallStatus = 'FAIL'; generatedOutput.findings[1].status = 'FAIL'; generatedOutput.findings[1].requiredChange = true
  const provider = { providerKey: 'openai', model: 'gpt-5.2', providerMode: 'LIVE_TEST', liveProvider: true }
  const execution = { idempotencyKey: payload.idempotencyKey, requestFingerprint: fingerprint, provider, providerMode: 'LIVE_TEST',
    executionEvidence: { providerContextContractVersion: 'fs-003-rendered-expression-rl-provider-safe-context.v0.2', requestFingerprint: fingerprint },
    knowledgeManifest: { manifestId: plan.planId }, knowledgeBinding: { lineage: { activationIds: [pack.activationId], versionIds: [pack.versionId], contentHashes: [pack.contentHash] } },
    requestedAt: '2026-10-01T10:00:00.000Z', completedAt: '2026-10-01T10:01:00.000Z' }
  const artifact = { generatedOutput, safeJson: { output: structuredClone(generatedOutput), provider, metadata: {
    configurationVersion: OUTCOME_RENDERED_EXPRESSION_RL_PROVIDER_CONFIG_VERSION,
    responseSchema: { version: OUTCOME_RENDERED_EXPRESSION_RL_SCHEMA_VERSION, strict: true, parsed: true } } } }
  return { execution, artifact, source, plan, runtime, classification }
}
describe('immutable saved RL FAIL verification without a provider', () => {
  it('checks the canonical original request binding and preserves original provider times', () => {
    const fixture = savedFailureFixture(), before = JSON.stringify(fixture)
    expect(assertSavedOutcomeRenderedExpressionRlFailure(fixture)).toMatchObject({ startedAt: fixture.execution.requestedAt, completedAt: fixture.execution.completedAt })
    expect(JSON.stringify(fixture)).toBe(before)
  })
  it.each(['PASS', 'dimension', 'qualification', 'duplicate dimension', 'safeJson', 'fingerprint', 'context', 'provider key', 'model',
    'idempotency', 'source attempt', 'source output', 'plan', 'classification', 'schema', 'time', 'future', 'pack'])('rejects changed %s', kind => {
    const f = savedFailureFixture()
    if (kind === 'PASS') f.artifact.generatedOutput.overallStatus = 'PASS'
    if (kind === 'dimension') f.artifact.generatedOutput.findings.pop()
    if (kind === 'qualification') f.artifact.generatedOutput.findings[1].requiredChange = false
    if (kind === 'duplicate dimension') f.artifact.generatedOutput.findings[1].dimension = 'STATEMENTS'
    if (kind === 'safeJson') f.artifact.safeJson.output.findings[0].finding = 'changed'
    if (kind === 'fingerprint') f.execution.requestFingerprint = 'sha256:' + 'd'.repeat(64)
    if (kind === 'context') f.execution.executionEvidence.providerContextContractVersion = 'different'
    if (kind === 'provider key') f.execution.provider.providerKey = 'different'
    if (kind === 'model') f.execution.provider.model = 'different'
    if (kind === 'idempotency') f.execution.idempotencyKey = 'different'
    if (kind === 'source attempt') f.source.attemptFingerprint = 'd'.repeat(64)
    if (kind === 'source output') f.source.outputSnapshot.title = 'different'
    if (kind === 'plan') f.plan.planFingerprint = 'd'.repeat(64)
    if (kind === 'classification') f.classification.runEventId = 'different'
    if (kind === 'schema') f.artifact.safeJson.metadata.responseSchema.strict = false
    if (kind === 'time') f.execution.completedAt = '2026-09-01T10:01:00.000Z'
    if (kind === 'future') f.execution.completedAt = '2099-09-01T10:01:00.000Z'
    if (kind === 'pack') f.execution.knowledgeBinding.lineage.versionIds = ['different']
    expect(() => assertSavedOutcomeRenderedExpressionRlFailure(f)).toThrow()
  })
})

// Admission is source-owned; neither an arbitrary profile nor an unbound failure can inherit low reasoning.
it.each(['wrong-profile', 'wrong-failed-review', 'wrong-failed-fingerprint', 'wrong-source-output'])('rejects unbound evidence-location inheritance: %s', async kind => {
  const outputSnapshot = { expressionProfileVersion: 'native-readable-expression.v17',
    remediationSourceStageExecutionId: 'outcome_quality_stage_6f0c0830-6ea0-45d1-82bd-f5578c527a91',
    remediationSourceAttemptFingerprint: 'bf05b6d5abf87c3d2ee3c815eecf0c0574f3c8278e71b1cba0aab71ec1cab0fe',
    revisionOfOutputFingerprint: '69d8845bc42ee3c2235bbdea8de9fce1e8c102575b15b6f741e562f4062b69a3' }
  if (kind === 'wrong-profile') outputSnapshot.expressionProfileVersion = 'native-readable-expression.v16'
  if (kind === 'wrong-failed-review') outputSnapshot.remediationSourceStageExecutionId = 'another'
  if (kind === 'wrong-failed-fingerprint') outputSnapshot.remediationSourceAttemptFingerprint = 'f'.repeat(64)
  if (kind === 'wrong-source-output') outputSnapshot.revisionOfOutputFingerprint = 'f'.repeat(64)
  const findOne = jest.fn()
  await expect(assertOutcomeInheritedReasoningPolicy({ source: { stageKey: 'OUTPUT_SHAPING', status: 'SUCCEEDED', outputSnapshot,
    outputFingerprint: hashOutcomeQualityStageValue(outputSnapshot) }, plan: {}, models: { OutcomeQualityStageExecution: { findOne } } })).rejects.toThrow()
  expect(findOne).not.toHaveBeenCalled()
})
it('selects only evidence-location source17 for surface13 without changing source16', () => {
  expect(outcomeRlSurfaceProjectionVersionForSource({ outputSnapshot: { expressionProfileVersion: 'native-readable-expression.v17' } })).toBe('rl-rendered-customer-surface.v13')
  expect(outcomeRlSurfaceProjectionVersionForSource({ outputSnapshot: { expressionProfileVersion: 'native-readable-expression.v16' } })).toBe('rl-rendered-customer-surface.v12')
})
