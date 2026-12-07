import { resolveOutcomeAudienceRequest } from '../services/outcomeAudienceRequestResolutionService.js'
import { resolveOutcomeCompositionRequest } from '../services/outcomeCompositionRequestResolutionService.js'
import mongoose from 'mongoose'
import { WORKING_DRAFT_COMPOSITION_VERSION, composeEvidenceBoundWorkingDraftSections } from '../services/outcomeWorkingDraftCompositionService.js'
import { jest } from '@jest/globals'

import {
  OUTCOME_ACCEPTED_TRUTH_IDENTITY_CONTRACT_VERSION,
  OUTCOME_ARL_MEANING_REVIEW_SCHEMA_VERSION,
  OUTCOME_ARL_MEANING_REVIEW_PROVIDER_CONFIG_VERSIONS,
  OUTCOME_FRAMEWORK_GUIDANCE_PROVIDER_CONFIG_VERSION,
  OUTCOME_FRAMEWORK_GUIDANCE_PROVIDER_CONFIG_VERSIONS,
  OUTCOME_FRAMEWORK_GUIDANCE_SCHEMA_VERSION,
  OUTCOME_NARRATIVE_PLAN_SCHEMA_VERSION,
  OUTCOME_QUALITY_STAGE_ERROR_CODES,
  OUTCOME_QUALITY_STAGE_OUTPUT_TYPES,
  OUTCOME_QUALITY_STAGE_STATUSES,
  OUTCOME_QUALITY_STAGES,
  OUTCOME_RENDERED_EXPRESSION_RL_PROVIDER_CONFIG_VERSION,
  OUTCOME_RENDERED_EXPRESSION_RL_SCHEMA_VERSION,
  OUTCOME_RENDERED_EXPRESSION_SCHEMA_VERSION,
  OUTCOME_WORKING_DRAFT_PROVIDER_CONFIG_VERSION,
  OUTCOME_WORKING_DRAFT_PROVIDER_CONFIG_VERSIONS,
  OUTCOME_WORKING_DRAFT_SCHEMA_VERSION,
} from '../constants/outcomeGovernedQuality.js'
import OutcomeQualityStageExecution from '../models/OutcomeQualityStageExecution.js'
import { attachSs040PlanFixtureContract, ss040TargetHashFor } from './fixtures/ss040EvidenceToMeaningFixtures.js'
import { freezeSs041Snapshot } from './fixtures/outcomeEvidenceToDraftFixtures.js'
import { compileEvidenceToMeaningContract } from '../services/outcomeEvidenceToMeaningContractService.js'
import { EVIDENCE_TO_DRAFT_INPUT_VERSION } from '../services/outcomeEvidenceToDraftContractService.js'
import { EVIDENCE_TO_MEANING_PROVIDER_VERSION, EVIDENCE_TO_DRAFT_PROVIDER_VERSION } from '../services/outcomeEvidenceToMeaningProviderService.js'
import { readRuntimeEvidenceToMeaningProviderProjection } from '../services/outcomeRuntimeEvidenceToMeaningService.js'
import { buildWorkingDraftStageOutputFromProviderOutput } from '../services/outcomeWorkingDraftExecutionService.js'
import {
  assertOutcomeKnowledgeCompositionPlanIntegrity,
  buildOutcomeKnowledgeCompositionPlanCandidate,
  hashOutcomeKnowledgeCompositionSemanticValue,
} from '../services/outcomeKnowledgeCompositionPlanService.js'
import {
  buildOutcomeQualityVisibleGaps,
  buildOutcomeQualityStageExecutionCandidate,
  createOutcomeQualityStageExecution,
  hashOutcomeQualityStageValue,
  serializeOutcomeQualityStageExecution,
  createOutcomeReviewedPreviewAdoption,
  assertOutcomeQualityStageRetryLineage,
} from '../services/outcomeQualityStageExecutionService.js'

test('reviewed preview adoption refuses an unverified pair before either stage is written', async () => {
  const session = { withTransaction: jest.fn(async callback => callback()), endSession: jest.fn(async () => {}) }
  const verifyAdoption = jest.fn(async () => { throw new Error('Saved review changed') })
  const buildArlArgs = jest.fn()
  const adoption = { contractVersion: 'reviewed-preview-adoption.v1' }
  await expect(createOutcomeReviewedPreviewAdoption({
    adoption, workingDraft: { executionIdentity: { reviewedPreviewAdoption: adoption } },
    verifyAdoption, buildArlArgs,
    deps: { mongoose: { startSession: async () => session }, assertTransactionSupport: jest.fn() },
  })).rejects.toThrow('Saved review changed')
  expect(verifyAdoption).toHaveBeenCalledWith(session)
  expect(buildArlArgs).not.toHaveBeenCalled()
  expect(session.endSession).toHaveBeenCalledTimes(1)
})

test('reviewed preview adoption requires matching original failed ARL and immutable cohort', () => {
  const hash = 'a'.repeat(64)
  const source = { stageExecutionId: 'framework', outputFingerprint: hash }
  const latest = { stageExecutionId: 'draft', stageKey: 'WORKING_DRAFT', status: 'SUCCEEDED', attemptNumber: 1,
    attemptFingerprint: hash, outputFingerprint: hash, planFingerprint: hash, qualityRunId: 'run',
    inputSnapshot: { sourceStage: source } }
  const remediation = { stageKey: 'ARL_MEANING_REVIEW', status: 'FAILED',
    failure: { failureCode: 'ARL_MEANING_REVIEW_REQUIRED_CHANGE' },
    inputSnapshot: { sourceStage: { stageExecutionId: 'draft', outputFingerprint: hash } } }
  const candidate = { stageKey: 'WORKING_DRAFT', status: 'SUCCEEDED', planFingerprint: hash, qualityRunId: 'run',
    predecessorStageExecutionId: 'draft', predecessorAttemptFingerprint: hash, inputSnapshot: { sourceStage: source },
    executionIdentity: { executionMode: 'REVIEWED_PREVIEW_ADOPTION',
      reviewedPreviewAdoption: { sourceStageExecutionId: 'draft', sourceOutputFingerprint: hash } } }
  expect(() => assertOutcomeQualityStageRetryLineage({ candidate, latest, source, remediation })).not.toThrow()
  expect(() => assertOutcomeQualityStageRetryLineage({ candidate, latest, source,
    remediation: { ...remediation, status: 'SUCCEEDED' } })).toThrow()
  expect(() => assertOutcomeQualityStageRetryLineage({ candidate: { ...candidate, qualityRunId: 'other' },
    latest, source, remediation })).toThrow()
})

test('native expression revisions retain the exact failed RL and narrative lineage', () => {
  const digest = 'a'.repeat(64)
  const source = { stageExecutionId: 'narrative', outputFingerprint: digest }
  const latest = { stageKey: 'OUTPUT_SHAPING', status: 'SUCCEEDED', stageExecutionId: 'shaping',
    attemptNumber: 1, attemptFingerprint: digest, outputFingerprint: digest, qualityRunId: 'run', planFingerprint: digest,
    inputSnapshot: { sourceStage: source } }
  const remediation = { stageKey: 'RENDERED_EXPRESSION_RL', status: 'FAILED', stageExecutionId: 'rl2',
    attemptNumber: 2, attemptFingerprint: digest, failure: { failureCode: 'RENDERED_EXPRESSION_RL_REQUIRED_CHANGE' },
    inputSnapshot: { sourceStage: { stageExecutionId: 'shaping', attemptFingerprint: digest, outputFingerprint: digest } } }
  const candidate = { stageKey: 'OUTPUT_SHAPING', status: 'SUCCEEDED', attemptNumber: 2,
    predecessorStageExecutionId: 'shaping', predecessorAttemptFingerprint: digest, qualityRunId: 'run', planFingerprint: digest,
    inputSnapshot: { sourceStage: source }, outputSnapshot: { expressionProfileVersion: 'native-readable-expression.v1',
      revisionScope: 'EXPRESSION_ONLY', revisionOfStageExecutionId: 'shaping', revisionOfOutputFingerprint: digest,
      remediationSourceStageExecutionId: 'rl2', remediationSourceAttemptFingerprint: digest } }
  expect(() => assertOutcomeQualityStageRetryLineage({ candidate, latest, source, remediation })).not.toThrow()
  expect(() => assertOutcomeQualityStageRetryLineage({ candidate, latest, source,
    remediation: { ...remediation, attemptFingerprint: 'b'.repeat(64) } })).toThrow()
  expect(() => assertOutcomeQualityStageRetryLineage({ candidate: { ...candidate,
    inputSnapshot: { sourceStage: { ...source, outputFingerprint: 'b'.repeat(64) } } }, latest, source, remediation })).toThrow()
  expect(latest.status).toBe('SUCCEEDED')
  expect(remediation.status).toBe('FAILED')
})
import {
  buildOutcomeNarrativePlanOutput,
  buildOutcomeShapedCandidateRevisionOutput,
  buildOutcomeShapedCandidateOutput,
  createOutcomeNarrativePlan,
} from '../services/outcomePostArlQualityChainService.js'
import { AUTHORISED_ARL_APPROVAL, AUTHORISED_ARL_SCOPE, AUTHORISED_ARL_BODY,
  authorisedArlRequestIdentity } from '../services/outcomeArlTransportRecoveryService.js'
import {
  OUTCOME_READABLE_EXPRESSION_PROFILE_VERSION,
  buildExpressionOnlyRevisionSection,
  isInternalRenderedExpressionText,
} from '../utils/outcomeRenderedExpressionRevision.js'

import {
  ids,
  makeSection,
  makeRuntime,
  makeBinding,
  makePlan,
  makeLegacyPlan,
  makeOutput,
  executionIdentity,
  buildSuccess,
  buildFailure,
  internalExecutionIdentity,
  workingDraftExecutionIdentity,
  makeFrameworkGuidanceSource,
  makeWorkingDraftOutput,
  buildWorkingDraft,
  makeWorkingDraftSource,
  makeArlOutput,
  buildArlReview,
  makeArlSource,
  buildNarrativePlan,
  makeNarrativePlanSource,
  buildShapedCandidate,
  makeShapedCandidateSource,
  buildRenderedExpressionRl,
} from './fixtures/outcomeQualityStageFixtures.js'

const workingDraftExecutionIdentityForLegacyComposition = () => ({ ...workingDraftExecutionIdentity(), providerConfigurationVersion: OUTCOME_WORKING_DRAFT_PROVIDER_CONFIG_VERSIONS.OPENAI_RESPONSES_V43_EVIDENCE_BOUND_COMPOSITION })
const clone = (value) => structuredClone(value)

const makeFailedRlArtifact = (failedRl, findings) => ({
  runtimeArtifactId: failedRl.executionIdentity?.grrRuntimeArtifactId,
  executionId: failedRl.executionIdentity?.grrExecutionId,
  status: 'GENERATED',
  outputTypeKey: 'RENDERED_EXPRESSION_RL',
  generatedOutput: {
    outputType: OUTCOME_QUALITY_STAGE_OUTPUT_TYPES.RENDERED_EXPRESSION_RL,
    schemaVersion: OUTCOME_RENDERED_EXPRESSION_RL_SCHEMA_VERSION,
    overallStatus: 'FAIL',
    findings,
  },
})

const refreshStageRecordFingerprints = (record) => {
  record.inputFingerprint = hashOutcomeQualityStageValue(record.inputSnapshot)
  record.attemptFingerprint = hashOutcomeQualityStageValue({
    qualityRunId: record.qualityRunId,
    planId: record.planId,
    planVersion: record.planVersion,
    planFingerprint: record.planFingerprint,
    stageKey: record.stageKey,
    stageOrder: record.stageOrder,
    attemptNumber: record.attemptNumber,
    predecessorStageExecutionId: record.predecessorStageExecutionId,
    predecessorAttemptFingerprint: record.predecessorAttemptFingerprint,
    status: record.status,
    inputFingerprint: record.inputFingerprint,
    outputFingerprint: record.outputFingerprint,
    output: record.outputSnapshot,
    failure: record.failure,
    executionIdentity: record.executionIdentity,
  })
}

describe('strict evidence lineage receipt at the quality-stage model boundary', () => {
  const receipt = (contractVersion = EVIDENCE_TO_DRAFT_PROVIDER_VERSION) => ({ contractVersion,
    contractId: `etm_${'a'.repeat(64)}`, contractHash: 'a'.repeat(64), projectionHash: 'b'.repeat(64) })
  const document = (value) => new OutcomeQualityStageExecution({
    stageExecutionId: 'outcome_quality_stage_lineage_validation', ...value, createdBy: ids.actor,
  })
  it.each([EVIDENCE_TO_MEANING_PROVIDER_VERSION, EVIDENCE_TO_DRAFT_PROVIDER_VERSION])('accepts exact %s receipt in an actual service-built candidate', async (version) => {
    const candidate = buildSuccess()
    candidate.inputSnapshot.evidenceToMeaning = receipt(version)
    refreshStageRecordFingerprints(candidate)
    const value = document(candidate)
    await expect(value.validate()).resolves.toBeUndefined()
    expect(value.toObject().inputSnapshot.evidenceToMeaning).toEqual(receipt(version))
    expect(hashOutcomeQualityStageValue(value.toObject().inputSnapshot)).toBe(candidate.inputFingerprint)
  })
  it('preserves receipt-absent legacy bytes and fingerprints without supplying a default', async () => {
    const candidate = buildSuccess()
    const before = JSON.stringify(candidate.inputSnapshot)
    const value = document(candidate)
    await expect(value.validate()).resolves.toBeUndefined()
    expect(Object.hasOwn(value.toObject().inputSnapshot, 'evidenceToMeaning')).toBe(false)
    expect(JSON.stringify(candidate.inputSnapshot)).toBe(before)
    expect(hashOutcomeQualityStageValue(value.toObject().inputSnapshot)).toBe(candidate.inputFingerprint)
  })
  it.each([null, { contractVersion: 'native-source-authoring.v9' }, { contractVersion: 'native-source-authoring.v1' }])('rejects unsupported or unbound authoring policy at the real model boundary: %j', async policy => {
    const candidate = buildWorkingDraft()
    candidate.inputSnapshot.evidenceToMeaning = { ...receipt(), nativeDraftAuthoring: policy }
    refreshStageRecordFingerprints(candidate)
    await expect(document(candidate).validate()).rejects.toBeInstanceOf(mongoose.Error.ValidationError)
  })
  it.each([
    ['null', null], ['empty', {}], ['missing projection', { ...receipt(), projectionHash: undefined }],
    ['unknown version', { ...receipt(), contractVersion: 'unknown' }],
    ['compiler v1 instead of provider version', { ...receipt(), contractVersion: 'evidence-to-meaning.v1' }],
    ['compiler v2 instead of provider version', { ...receipt(), contractVersion: 'evidence-to-draft.v2' }],
    ['uppercase contract hash', { ...receipt(), contractHash: 'A'.repeat(64) }],
    ['uppercase projection hash', { ...receipt(), projectionHash: 'B'.repeat(64) }],
    ['malformed hash', { ...receipt(), projectionHash: 'bad' }],
    ['identity mismatch', { ...receipt(), contractId: `etm_${'c'.repeat(64)}` }],
    ['raw object', { ...receipt(), contractHash: { evidenceObjects: [] } }],
    ['string-coercible object', { ...receipt(), contractHash: { toString: () => 'a'.repeat(64) } }],
    ['extra field', { ...receipt(), rawEvidence: [] }],
  ])('rejects %s before persistence', async (_label, value) => {
    const candidate = buildSuccess()
    candidate.inputSnapshot.evidenceToMeaning = value
    refreshStageRecordFingerprints(candidate)
    await expect(document(candidate).validate()).rejects.toBeInstanceOf(mongoose.Error.ValidationError)
  })
  it('rejects lineage tampering when the original input fingerprint is retained', async () => {
    const candidate = buildSuccess()
    candidate.inputSnapshot.evidenceToMeaning = receipt()
    refreshStageRecordFingerprints(candidate)
    candidate.inputSnapshot.evidenceToMeaning.projectionHash = 'c'.repeat(64)
    await expect(document(candidate).validate()).rejects.toBeInstanceOf(mongoose.Error.ValidationError)
  })
  it('rejects removing a receipt while retaining its original input fingerprint', async () => {
    const candidate = buildSuccess()
    candidate.inputSnapshot.evidenceToMeaning = receipt()
    refreshStageRecordFingerprints(candidate)
    delete candidate.inputSnapshot.evidenceToMeaning
    await expect(document(candidate).validate()).rejects.toBeInstanceOf(mongoose.Error.ValidationError)
  })
  it.each([EVIDENCE_TO_MEANING_PROVIDER_VERSION, EVIDENCE_TO_DRAFT_PROVIDER_VERSION])('uses actual projector and candidate writer for %s without manual receipt injection', async (version) => {
    const binding = makeBinding()
    Object.values(binding.selectedByLayer).flat().forEach((pack) => {
      if (['executive-brief', 'executive-brief-schema'].includes(pack.capabilityKey)) pack.contentHash = ss040TargetHashFor(pack.capabilityKey)
    })
    const plan = makePlan({}, makeRuntime(), binding)
    attachSs040PlanFixtureContract(plan.payload)
    const input = JSON.parse(plan.payload.evidenceToMeaning.contractJson).inputs
    input.composition.providerCompatibility = { contractVersion: version, status: 'READY' }
    if (version === EVIDENCE_TO_DRAFT_PROVIDER_VERSION) {
      input.composition.contractVersion = EVIDENCE_TO_DRAFT_INPUT_VERSION
      input.sourceSnapshot.evidenceObjects.forEach((row) => Object.assign(row, {
        claimStatus: 'SOURCE_PRESENTED', sourceLocation: 'source-1#synthetic-storage-regression',
        scope: { organisation: 'Explicit synthetic storage regression' }, time: { from: '2026-01-01', to: '2026-10-01' },
        materiality: 'SOURCE_RECORDED', proofOrderDisposition: 'NOT_ESTABLISHED', proofRequirementCodes: ['ATTRIBUTION'],
      }))
      await freezeSs041Snapshot(input, { scopeOverride: { tenantId: String(plan.tenantId),
        customerId: String(plan.customerId), runtimeInstanceId: String(plan.runtimeInstanceId) } })
    }
    const contract = compileEvidenceToMeaningContract(input)
    expect(['READY', 'READY_TO_DRAFT']).toContain(contract.status)
    plan.payload.evidenceToMeaning = { contractVersion: contract.contractVersion, contractId: contract.contractId,
      contractHash: contract.contractHash, contractJson: JSON.stringify(contract) }
    plan.planFingerprint = hashOutcomeKnowledgeCompositionSemanticValue(plan.payload)
    const projection = readRuntimeEvidenceToMeaningProviderProjection(plan)
    expect(projection.contractVersion).toBe(version)
    const candidate = buildSuccess({ plan })
    const expected = Object.fromEntries(['contractVersion', 'contractId', 'contractHash', 'projectionHash'].map((field) => [field, projection[field]]))
    expect(candidate.inputSnapshot.evidenceToMeaning).toEqual(expected)
    const value = document(candidate)
    await expect(value.validate()).resolves.toBeUndefined()
    expect(value.toObject().inputSnapshot.evidenceToMeaning).toEqual(expected)
    expect(hashOutcomeQualityStageValue(value.toObject().inputSnapshot)).toBe(candidate.inputFingerprint)
  })
})

const makePlacedWorkingDraft = async ({ placement = 'explicit', restrictions = null, composed = false, allLockedSources = false } = {}) => {
  const binding = makeBinding()
  Object.values(binding.selectedByLayer).flat().forEach((pack) => {
    if (['executive-brief', 'executive-brief-schema'].includes(pack.capabilityKey)) pack.contentHash = ss040TargetHashFor(pack.capabilityKey)
  })
  const runtime = makeRuntime()
  if (placement !== 'explicit') {
    runtime.framework_state.sections['executive-summary'] = makeSection('executive-summary', '3')
  }
  const plan = makePlan({}, runtime, binding)
  attachSs040PlanFixtureContract(plan.payload)
  const input = JSON.parse(plan.payload.evidenceToMeaning.contractJson).inputs
  input.composition.contractVersion = EVIDENCE_TO_DRAFT_INPUT_VERSION
  input.composition.providerCompatibility = { contractVersion: EVIDENCE_TO_DRAFT_PROVIDER_VERSION, status: 'READY' }
  input.sourceSnapshot.evidenceObjects.forEach((row) => Object.assign(row, {
    claimStatus: 'SOURCE_PRESENTED', sourceLocation: 'source-1#synthetic-reference-regression',
    ...(restrictions ? { blockedStrongerClaim: restrictions } : {}),
    scope: { organisation: 'Explicit synthetic reference regression' }, time: { from: '2026-01-01', to: '2026-10-01' },
    materiality: 'SOURCE_RECORDED', proofOrderDisposition: 'NOT_ESTABLISHED', proofRequirementCodes: ['ATTRIBUTION'],
  }))
  if (placement === 'mixed') {
    input.sourceSnapshot.evidenceObjects.push({ ...input.sourceSnapshot.evidenceObjects[0],
      evidenceObjectId: 'evidence-implicit', lineageRef: 'lineage:source-1:implicit' })
    input.composition.businessFactLedger.facts.push({ ...input.composition.businessFactLedger.facts[0],
      evidenceObjectId: 'evidence-implicit', factId: 'fact-implicit',
      provenance: { ...input.composition.businessFactLedger.facts[0].provenance, lineageRef: 'lineage:source-1:implicit' } })
  }
  input.composition.businessFactLedger.facts.forEach((fact) => {
    if (placement === 'implicit' || fact.evidenceObjectId === 'evidence-implicit') return
    const sourceSectionKeys = allLockedSources
      ? plan.payload.lockedTruth.acceptedSections.map((section) => section.stateSectionKey)
      : ['customer_context']
    input.sourceSnapshot.evidenceObjects.find((row) => row.evidenceObjectId === fact.evidenceObjectId).draftPlacement = {
      version: 'evidence-to-draft-placement.v1', targetReceiptFingerprint: input.selectedTarget.receiptFingerprint,
      sourceSectionKeys: [...sourceSectionKeys], targetSectionKeys: [...fact.sectionKeys],
    }
    fact.sectionKeys = [...sourceSectionKeys]
  })
  await freezeSs041Snapshot(input, { scopeOverride: { tenantId: String(plan.tenantId), customerId: String(plan.customerId),
    runtimeInstanceId: String(plan.runtimeInstanceId) }, sourceSections: [
    ...new Set(input.composition.businessFactLedger.facts.flatMap((fact) => fact.sectionKeys)),
  ].map((sectionKey) => ({ sectionKey, references: input.composition.businessFactLedger.facts
    .filter((fact) => fact.sectionKeys.includes(sectionKey)).map((fact) => fact.evidenceObjectId) })) })
  const contract = compileEvidenceToMeaningContract(input)
  expect(contract.status).toBe('READY_TO_DRAFT')
  plan.payload.evidenceToMeaning = { contractVersion: contract.contractVersion, contractId: contract.contractId,
    contractHash: contract.contractHash, contractJson: JSON.stringify(contract) }
  plan.planFingerprint = hashOutcomeKnowledgeCompositionSemanticValue(plan.payload)
  const projection = readRuntimeEvidenceToMeaningProviderProjection(plan)
  const source = makeFrameworkGuidanceSource(plan)
  const providerOutput = { outputType: 'WORKING_DRAFT', schemaVersion: OUTCOME_WORKING_DRAFT_SCHEMA_VERSION,
    draftVersion: 1, title: 'Working Draft',
    sections: projection.sectionLedger.filter((row) => row.status === 'SUPPORTED').map((row, index) => ({
      order: index + 1, sectionKey: row.targetSectionKey, title: row.heading,
      content: projection.claimProjections.filter((claim) => row.claimKeys.includes(claim.claimKey)).map((claim) => claim.statement).join(' '),
      claims: projection.claimProjections.filter((claim) => row.claimKeys.includes(claim.claimKey)),
      truthReferences: [row.targetSectionKey], assumptions: [], gaps: buildOutcomeQualityVisibleGaps(plan),
    })), decisionLogic: projection.decisionProjections, assumptions: [], visibleGaps: buildOutcomeQualityVisibleGaps(plan) }
  if (composed) {
    providerOutput.compositionVersion = WORKING_DRAFT_COMPOSITION_VERSION
    providerOutput.sections.forEach((section, index) => { section.content = composeEvidenceBoundWorkingDraftSections(projection)[index].content })
  }
  const output = buildWorkingDraftStageOutputFromProviderOutput({ providerOutput, plan, sourceStage: source })
  return { plan, projection, source, providerOutput, output, candidate: buildWorkingDraft({ plan, sourceStageExecution: source, output, ...(composed ? { executionIdentity: workingDraftExecutionIdentityForLegacyComposition() } : {}) }) }
}

describe('Working Draft exact v2 multiline restrictions', () => {
  const restrictions = ['The source does not authorise trial execution.', 'Production use is not established.']
  it('preserves approved restriction lines through both consumers and the real stage model', async () => {
    const { candidate, projection } = await makePlacedWorkingDraft({ restrictions })
    const expected = restrictions.join('\n')
    expect(projection.claimProjections[0].blockedStrongerClaim).toBe(expected)
    expect(candidate.outputSnapshot.sections[0].claims[0].blockedStrongerClaim).toBe(expected)
    await expect(new OutcomeQualityStageExecution({ ...candidate, stageExecutionId: 'multiline-restriction-regression', createdBy: ids.actor }).validate()).resolves.toBeUndefined()
  })
  it.each([
    ['flattened', value => value.replaceAll('\n', ' ')],
    ['omitted restriction', value => value.split('\n')[0]],
    ['NUL', value => value + '\u0000'],
    ['vertical tab', value => value + '\u000b'],
    ['DEL', value => value + '\u007f'],
    ['over limit', () => 'x'.repeat(2001)],
    ['leading whitespace', value => ' ' + value],
  ])('rejects %s through both consumers without rewriting the approved restrictions', async (_name, mutate) => {
    const { plan, source, providerOutput, output } = await makePlacedWorkingDraft({ restrictions })
    const change = value => { const copy = clone(value); copy.sections[0].claims[0].blockedStrongerClaim = mutate(copy.sections[0].claims[0].blockedStrongerClaim); return copy }
    expect(() => buildWorkingDraftStageOutputFromProviderOutput({ providerOutput: change(providerOutput), plan, sourceStage: source })).toThrow()
    expect(() => buildWorkingDraft({ plan, sourceStageExecution: source, output: change(output) })).toThrow()
  })
  it('retains single-line restriction enforcement for non-v2 inputs in both consumers', () => {
    const plan = makePlan(), source = makeFrameworkGuidanceSource(plan), output = makeWorkingDraftOutput(plan, source)
    output.sections[0].claims[0].blockedStrongerClaim += '\nAnother restriction.'
    expect(() => buildWorkingDraft({ plan, sourceStageExecution: source, output })).toThrow()
    const providerOutput = Object.fromEntries(['outputType', 'schemaVersion', 'draftVersion', 'title', 'sections', 'decisionLogic', 'assumptions', 'visibleGaps'].map(key => [key, clone(output[key])]))
    providerOutput.sections.forEach(section => { delete section.contributingActivationIds })
    expect(() => buildWorkingDraftStageOutputFromProviderOutput({ providerOutput, plan, sourceStage: source })).toThrow()
  })
})

describe('Working Draft composed real-model shape', () => {
  it('accepts the exact marked v2 composition through both consumers and Mongoose', async () => {
    const { candidate } = await makePlacedWorkingDraft({ composed: true })
    expect(candidate.outputSnapshot.compositionVersion).toBe(WORKING_DRAFT_COMPOSITION_VERSION)
    await expect(new OutcomeQualityStageExecution({ ...candidate, stageExecutionId: 'composition-model-check', createdBy: ids.actor }).validate()).resolves.toBeUndefined()
  })
  it.each([
    ['unknown version', output => { output.compositionVersion = 'future' }],
    ['null revision', output => { output.compositionRevision = null }],
    ['extra revision', output => { output.compositionRevision = { approved: true } }],
  ])('rejects %s without silently dropping it', async (_name, alter) => {
    const { candidate } = await makePlacedWorkingDraft({ composed: true })
    alter(candidate.outputSnapshot)
    candidate.outputFingerprint = hashOutcomeQualityStageValue(candidate.outputSnapshot)
    await expect(new OutcomeQualityStageExecution({ ...candidate, stageExecutionId: 'composition-model-reject', createdBy: ids.actor }).validate()).rejects.toThrow()
  })
})

describe('Working Draft v2 input-owned target reference authority', () => {
  const document = (candidate) => new OutcomeQualityStageExecution({ ...candidate,
    stageExecutionId: 'outcome_quality_stage_reference_regression', createdBy: ids.actor })
  const refresh = (candidate) => {
    candidate.outputFingerprint = hashOutcomeQualityStageValue(candidate.outputSnapshot)
    refreshStageRecordFingerprints(candidate)
  }
  it('derives source/target ledger from genuine compiler, projector and normalizer before model validation', async () => {
    const { candidate, projection } = await makePlacedWorkingDraft()
    const ledger = candidate.inputSnapshot.workingDraftReferenceLedger
    expect(ledger.claims[0].sourceSectionKeys).toEqual(['customer_context'])
    expect(ledger.targetSectionKeys).toEqual([...new Set(projection.customerClaims.flatMap((claim) => claim.sectionKeys))].sort())
    expect(ledger.targetSectionKeys).not.toContain('customer_context')
    expect(ledger.projectionHash).toBe(projection.projectionHash)
    await expect(document(candidate).validate()).resolves.toBeUndefined()
  })
  it.each(['implicit', 'mixed'])('preserves inventory source membership for %s identity placement through native stage validation', async (placement) => {
    const { candidate, projection } = await makePlacedWorkingDraft({ placement })
    const identity = projection.customerClaims.find((claim) => placement === 'implicit' || claim.evidenceReference === 'evidence-implicit')
    expect(identity.sourceSectionKeys).toEqual(['executive-summary'])
    expect(identity.sectionKeys).toEqual(['executive-summary'])
    expect(identity).not.toHaveProperty('draftPlacement')
    const ledger = candidate.inputSnapshot.workingDraftReferenceLedger
    expect(ledger.claims.find((claim) => claim.claimKey === identity.claimKey).sourceSectionKeys).toEqual(['executive-summary'])
    if (placement === 'mixed') expect(ledger.claims.some((claim) => claim.sourceSectionKeys.includes('customer_context'))).toBe(true)
    await expect(document(candidate).validate()).resolves.toBeUndefined()
  })
  it.each([
    ['null ledger', (row) => { row.inputSnapshot.workingDraftReferenceLedger = null }],
    ['empty ledger', (row) => { row.inputSnapshot.workingDraftReferenceLedger = {} }],
    ['extra field', (row) => { row.inputSnapshot.workingDraftReferenceLedger.rawEvidence = [] }],
    ['receipt mismatch', (row) => { row.inputSnapshot.workingDraftReferenceLedger.projectionHash = 'a'.repeat(64) }],
    ['fingerprint mismatch', (row) => { row.inputSnapshot.workingDraftReferenceLedger.fingerprint = 'a'.repeat(64) }],
    ['missing target', (row) => { row.inputSnapshot.workingDraftReferenceLedger.targetSectionKeys = [] }],
    ['duplicate claim', (row) => { row.inputSnapshot.workingDraftReferenceLedger.claims.push(row.inputSnapshot.workingDraftReferenceLedger.claims[0]) }],
    ['source identity alias', (row) => { row.inputSnapshot.workingDraftReferenceLedger.claims[0].sourceSectionKeys = ['customer-context'] }],
    ['unknown target output', (row) => { row.outputSnapshot.sections[0].truthReferences = ['invented-target'] }],
    ['wrong claim identity', (row) => { row.outputSnapshot.sections[0].claims[0].claimKey = 'invented-claim' }],
    ['duplicate output claim reference', (row) => { row.outputSnapshot.sections[0].claims[0].truthReferences.push(row.outputSnapshot.sections[0].claims[0].truthReferences[0]) }],
    ['missing claim placement', (row) => { row.outputSnapshot.sections[0].claims = [] }],
    ['legacy version flag', (row) => { row.inputSnapshot.evidenceToMeaning.contractVersion = EVIDENCE_TO_MEANING_PROVIDER_VERSION }],
  ])('rejects %s even with recomputed stage fingerprints', async (_label, mutate) => {
    const { candidate } = await makePlacedWorkingDraft()
    mutate(candidate)
    const ledger = candidate.inputSnapshot.workingDraftReferenceLedger
    if (ledger && ledger.fingerprint !== 'a'.repeat(64)) {
      const { fingerprint: _fingerprint, ...payload } = ledger
      ledger.fingerprint = hashOutcomeQualityStageValue(payload)
    }
    refresh(candidate)
    await expect(document(candidate).validate()).rejects.toBeInstanceOf(mongoose.Error.ValidationError)
  })
  it('rejects removing authority from target-key output and keeps historical source-key output unchanged', async () => {
    const { candidate } = await makePlacedWorkingDraft()
    delete candidate.inputSnapshot.workingDraftReferenceLedger
    refresh(candidate)
    await expect(document(candidate).validate()).rejects.toBeInstanceOf(mongoose.Error.ValidationError)
    await expect(document(buildWorkingDraft()).validate()).resolves.toBeUndefined()
  })
  it('rejects a ledger on Framework Guidance without modifying its source-reference contract', async () => {
    const { candidate, source } = await makePlacedWorkingDraft()
    source.inputSnapshot.workingDraftReferenceLedger = candidate.inputSnapshot.workingDraftReferenceLedger
    refresh(source)
    await expect(document(source).validate()).rejects.toBeInstanceOf(mongoose.Error.ValidationError)
  })
})

const makeQuery = (value) => {
  const query = {
    lean: jest.fn(async () => value),
    session: jest.fn(() => query),
    sort: jest.fn(() => query),
  }
  return query
}

const makePersistenceDeps = ({
  latest = null,
  remediationStage = null,
  sourceStage = null,
  transactionSourceStage = sourceStage,
  auditError = null,
  saveError = null,
  plan: suppliedPlan = null,
  latestPlan: suppliedLatestPlan = null,
  runtime: suppliedRuntime = null,
  transactionPlan: suppliedTransactionPlan = null,
  transactionLatestPlan: suppliedTransactionLatestPlan = null,
  transactionRuntime: suppliedTransactionRuntime = null,
  invalidSession = false,
} = {}) => {
  const plan = suppliedPlan || makePlan()
  const latestPlan = suppliedLatestPlan || plan
  const runtime = suppliedRuntime || makeRuntime()
  const transactionPlan = suppliedTransactionPlan || plan
  const transactionLatestPlan = suppliedTransactionLatestPlan || latestPlan
  const transactionRuntime = suppliedTransactionRuntime || runtime
  const saved = []
  const committedAudits = []
  const pendingStages = []
  const pendingAudits = []
  let planReadCount = 0
  let latestPlanReadCount = 0
  let runtimeReadCount = 0
  let sourceStageReadCount = 0
  const planModel = {
    findOne: jest.fn((filter) => {
      if (filter._id) return makeQuery(planReadCount++ === 0 ? plan : transactionPlan)
      return makeQuery(latestPlanReadCount++ === 0 ? latestPlan : transactionLatestPlan)
    }),
  }
  const runtimeModel = {
    findOne: jest.fn(() => makeQuery(runtimeReadCount++ === 0 ? runtime : transactionRuntime)),
  }
  function StageModel(payload) {
    Object.assign(this, payload)
    this._id = ids.stage
    this.createdAt = new Date('2026-08-03T09:00:02.000Z')
    this.save = jest.fn(async () => {
      if (saveError) throw saveError
      pendingStages.push(this)
      return this
    })
  }
  StageModel.findOne = jest.fn((filter) => {
    if (filter.stageExecutionId) return makeQuery(
      remediationStage?.stageExecutionId === filter.stageExecutionId ? remediationStage : null,
    )
    const isSourceRead = sourceStage?.stageKey === filter.stageKey
      || transactionSourceStage?.stageKey === filter.stageKey
    if (isSourceRead) {
      return makeQuery(sourceStageReadCount++ === 0 ? sourceStage : transactionSourceStage)
    }
    return makeQuery(latest)
  })
  const audit = {
    AUDIT_ACTIONS: { OUTCOME_QUALITY_STAGE_RECORDED: 'OUTCOME_QUALITY_STAGE_RECORDED' },
    RESOURCE_TYPES: { OutcomeQualityStageExecution: 'OutcomeQualityStageExecution' },
    log: jest.fn(async () => {
      if (auditError) throw auditError
      const record = { _id: new mongoose.Types.ObjectId() }
      pendingAudits.push(record)
      return record
    }),
  }
  const session = {
    withTransaction: jest.fn(async (callback) => {
      try {
        const result = await callback()
        saved.push(...pendingStages.splice(0))
        committedAudits.push(...pendingAudits.splice(0))
        return result
      } catch (error) {
        pendingStages.splice(0)
        pendingAudits.splice(0)
        throw error
      }
    }),
    endSession: jest.fn(async () => {}),
  }
  const mongooseClient = { startSession: jest.fn(async () => (invalidSession ? {} : session)) }
  return {
    plan,
    saved,
    audit,
    committedAudits,
    session,
    deps: {
      OutcomeKnowledgeCompositionPlan: planModel,
      OutcomeQualityStageExecution: StageModel,
      RuntimeInstance: runtimeModel,
      auditService: audit,
      mongoose: mongooseClient,
      assertTransactionSupport: jest.fn(),
    },
  }
}

const createArgs = (plan, candidate, overrides = {}) => ({
  planRecordId: ids.plan,
  runtimeInstanceId: ids.runtime,
  expectedPlanFingerprint: plan.planFingerprint,
  stageKey: OUTCOME_QUALITY_STAGES.FRAMEWORK_GUIDANCE,
  expectedLatestAttemptNumber: 0,
  status: OUTCOME_QUALITY_STAGE_STATUSES.SUCCEEDED,
  output: makeOutput(plan),
  executionIdentity: executionIdentity(),
  startedAt: '2026-08-03T09:00:00.000Z',
  completedAt: '2026-08-03T09:00:01.250Z',
  expectedAttemptFingerprint: candidate.attemptFingerprint,
  actorUserId: ids.actor,
  ...overrides,
})

describe('Outcome quality stage execution contract', () => {
  it('builds a deterministic KCP-derived framework/guidance success candidate', () => {
    const first = buildSuccess()
    const second = buildSuccess()
    expect(second).toEqual(first)
    expect(first).toMatchObject({
      stageKey: OUTCOME_QUALITY_STAGES.FRAMEWORK_GUIDANCE,
      stageOrder: 1,
      attemptNumber: 1,
      status: OUTCOME_QUALITY_STAGE_STATUSES.SUCCEEDED,
      outputFingerprint: expect.stringMatching(/^[a-f0-9]{64}$/),
      attemptFingerprint: expect.stringMatching(/^[a-f0-9]{64}$/),
      durationMs: 1250,
      truthReferenceCount: 2,
    })
    expect(first.inputSnapshot).not.toHaveProperty('prompt')
    expect(first.inputSnapshot.lockedTruth).toMatchObject({
      acceptedTruthIdentityContractVersion: OUTCOME_ACCEPTED_TRUTH_IDENTITY_CONTRACT_VERSION,
    })
    expect(first.inputSnapshot.lockedTruth.acceptedSections[0]).toEqual(expect.objectContaining({
      sectionKey: 'customer_context',
      stateSectionKey: 'customer_context',
      runtimePath: 'framework_state.sections.customer_context',
    }))
    expect(first.inputSnapshot.stage.assignedPacks.every((pack) => !('content' in pack))).toBe(true)
  })

  it('preserves resolution and governed-context warnings through every governed stage', () => {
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
    plan.planFingerprint = hashOutcomeKnowledgeCompositionSemanticValue(plan.payload)
    const expected = [
      'Exact delivery file type is not specified',
      'Exact delivery channel is not specified',
      'Knowledge resolution warning QA.',
      'Governed context warning QA.',
    ]

    const stages = [
      makeFrameworkGuidanceSource(plan),
      makeWorkingDraftSource(plan),
      makeArlSource(plan).arlStage,
      makeNarrativePlanSource(plan),
      makeShapedCandidateSource(plan),
      buildRenderedExpressionRl({ plan, sourceStageExecution: makeShapedCandidateSource(plan) }),
    ]

    stages.forEach((stage) => expect(stage.outputSnapshot.visibleGaps).toEqual(expected))
  })

  it('builds a typed Working Draft from the exact successful Framework Guidance predecessor', async () => {
    const candidate = buildWorkingDraft()
    expect(candidate.stageKey).toBe(OUTCOME_QUALITY_STAGES.WORKING_DRAFT)
    expect(candidate.stageOrder).toBe(2)
    expect(candidate.attemptNumber).toBe(1)
    expect(candidate.assignedActivationCount).toBe(0)
    expect(candidate.inputSnapshot.sourceStage).toEqual(expect.objectContaining({
      stageKey: OUTCOME_QUALITY_STAGES.FRAMEWORK_GUIDANCE,
      stageExecutionId: candidate.predecessorStageExecutionId,
    }))
    expect(candidate.outputSnapshot.outputType).toBe(OUTCOME_QUALITY_STAGE_OUTPUT_TYPES.WORKING_DRAFT)
    expect(candidate.outputSnapshot).not.toHaveProperty('approvedMeaning')
    const document = new OutcomeQualityStageExecution({
      stageExecutionId: 'outcome_quality_stage_working_draft_model',
      ...candidate,
      createdBy: ids.actor,
    })
    await expect(document.validate()).resolves.toBeUndefined()
  })

  it('retains claim boundary fields in the versioned persisted Working Draft snapshot', () => {
    const plan = makePlan()
    const sourceStageExecution = makeFrameworkGuidanceSource(plan)
    const output = makeWorkingDraftOutput(plan, sourceStageExecution)
    output.sections[0].claims[0] = {
      ...output.sections[0].claims[0],
      statement: 'The supplied summary presents Parlon as claiming this outcome; independent verification is not established in the supplied summaries.',
      validationStatus: 'NOT_STATED',
      proofDisposition: 'NOT_ESTABLISHED',
      whatCanBeSaidNow: 'The supplied summary presents Parlon as claiming this outcome.',
      blockedStrongerClaim: 'An achieved outcome is not established in the supplied summaries.',
      evidenceRequiredToSubstantiate: ['Evidence identifying the measure, scope, baseline, method and measurement window.'],
    }
    output.decisionLogic[0].rationale = 'Interpretive placeholder: Source-presented framing: the supplied summary presents Parlon as expressing the claim. Recognition gap: recognition is not established in the supplied summaries. Understanding gap: measurement meaning is not established in the supplied summaries. Bounded interpretation now: the supplied summary presents Parlon as claiming this outcome. Qualified Reality: an achieved outcome is not established in the supplied summaries. Unresolved proof dependencies: Any proof questions not stated in accepted truth are author-added placeholders, not adopted Parlon requirements. Ordering is not established in the supplied evidence.'

    const candidate = buildWorkingDraft({ plan, sourceStageExecution, output })

    expect(candidate.outputSnapshot.sections[0].claims[0]).toMatchObject({
      meaningClass: 'SOURCE_PRESENTED',
      truthReferences: output.sections[0].claims[0].truthReferences,
      validationStatus: 'NOT_STATED',
      proofDisposition: 'NOT_ESTABLISHED',
      whatCanBeSaidNow: 'The supplied summary presents Parlon as claiming this outcome.',
      blockedStrongerClaim: 'An achieved outcome is not established in the supplied summaries.',
      evidenceRequiredToSubstantiate: ['Evidence identifying the measure, scope, baseline, method and measurement window.'],
    })
  })

  it('persists a Framework-guided provisional proof sequence without treating it as customer priority', async () => {
    const plan = makePlan()
    const source = makeFrameworkGuidanceSource(plan)
    const output = makeWorkingDraftOutput(plan, source)
      output.decisionLogic[0].priority = 'PROVISIONAL_SEQUENCE_1'
      output.decisionLogic[0].priorityBasis = 'FRAMEWORK_GUIDANCE'
      output.decisionLogic[0].rationale = output.decisionLogic[0].rationale.replace(
        'Ordering is not established in the supplied evidence.',
        'Hypothetical next proof step: If pursued, this author-proposed proof step could follow the explicit Framework/process guidance as a hypothetical proof-work example. It is non-authorising, not Parlon evidence, and not a commercial priority.',
      )
    const candidate = buildWorkingDraft({ plan, sourceStageExecution: source, output })
    const document = new OutcomeQualityStageExecution({
      stageExecutionId: 'outcome_quality_stage_framework_guided_sequence',
      ...candidate,
      createdBy: ids.actor,
    })

    await expect(document.validate()).resolves.toBeUndefined()
    expect(document.outputSnapshot.decisionLogic[0]).toMatchObject({
      priority: 'PROVISIONAL_SEQUENCE_1',
      priorityBasis: 'FRAMEWORK_GUIDANCE',
      closureState: 'INCOMPLETE',
      actionAuthorization: 'NONE',
    })
  })

  it('rejects Working Draft approval claims and invalid source-stage lineage', () => {
    const plan = makePlan()
    const source = makeFrameworkGuidanceSource(plan)
    const output = makeWorkingDraftOutput(plan, source)
    output.approvedMeaning = { state: 'APPROVED' }
    expect(() => buildWorkingDraft({ plan, sourceStageExecution: source, output }))
      .toThrow(expect.objectContaining({ code: OUTCOME_QUALITY_STAGE_ERROR_CODES.INPUT_INVALID }))
    const semanticClaim = makeWorkingDraftOutput(plan, source)
    semanticClaim.sections[0].claims[0].statement = 'Meaning is approved.'
    expect(() => buildWorkingDraft({ plan, sourceStageExecution: source, output: semanticClaim }))
      .toThrow(expect.objectContaining({ code: OUTCOME_QUALITY_STAGE_ERROR_CODES.INPUT_INVALID }))
    for (const statement of ['ARL approved the meaning.', 'The meaning received approval.']) {
      const equivalentClaim = makeWorkingDraftOutput(plan, source)
      equivalentClaim.sections[0].claims[0].statement = statement
      expect(() => buildWorkingDraft({ plan, sourceStageExecution: source, output: equivalentClaim }))
        .toThrow(expect.objectContaining({ code: OUTCOME_QUALITY_STAGE_ERROR_CODES.INPUT_INVALID }))
    }
    const multilineClaim = makeWorkingDraftOutput(plan, source)
    multilineClaim.sections[0].claims[0].statement = 'Meaning\nis approved.'
    expect(() => buildWorkingDraft({ plan, sourceStageExecution: source, output: multilineClaim }))
      .toThrow(expect.objectContaining({ code: OUTCOME_QUALITY_STAGE_ERROR_CODES.INPUT_INVALID }))
    expect(() => buildWorkingDraft({
      plan,
      sourceStageExecution: { ...source, status: OUTCOME_QUALITY_STAGE_STATUSES.FAILED },
    })).toThrow(expect.objectContaining({ code: OUTCOME_QUALITY_STAGE_ERROR_CODES.PREDECESSOR_INVALID }))
    expect(() => buildWorkingDraft({
      plan,
      sourceStageExecution: source,
      predecessorStageExecutionId: 'wrong-stage',
    })).toThrow(expect.objectContaining({ code: OUTCOME_QUALITY_STAGE_ERROR_CODES.PREDECESSOR_INVALID }))
  })

  it('builds an ARL-approved meaning record from the exact successful Working Draft', async () => {
    const candidate = buildArlReview()
    expect(candidate.stageKey).toBe(OUTCOME_QUALITY_STAGES.ARL_MEANING_REVIEW)
    expect(candidate.stageOrder).toBe(3)
    expect(candidate.outputSnapshot.approvedMeaning.state).toBe('APPROVED')
    expect(candidate.outputSnapshot.approvedMeaning.workingDraftStageExecutionId)
      .toBe(candidate.inputSnapshot.sourceStage.stageExecutionId)
    const document = new OutcomeQualityStageExecution({
      stageExecutionId: 'outcome_quality_stage_arl_model',
      ...candidate,
      createdBy: ids.actor,
    })
    await expect(document.validate()).resolves.toBeUndefined()
  })

  it('fails closed when ARL has an unresolved required change or mismatched meaning fingerprint', () => {
    const plan = makePlan()
    const source = makeWorkingDraftSource(plan)
    const unresolved = makeArlOutput(plan, source)
    unresolved.findings[0] = {
      ...unresolved.findings[0],
      requiredChange: true,
      disposition: 'OPEN',
      changeApplied: false,
    }
    expect(() => buildArlReview({ plan, sourceStageExecution: source, output: unresolved }))
      .toThrow(expect.objectContaining({ code: OUTCOME_QUALITY_STAGE_ERROR_CODES.INPUT_INVALID }))
    const mismatched = makeArlOutput(plan, source)
    mismatched.approvedMeaning.meaningFingerprint = '9'.repeat(64)
    expect(() => buildArlReview({ plan, sourceStageExecution: source, output: mismatched }))
      .toThrow(expect.objectContaining({ code: OUTCOME_QUALITY_STAGE_ERROR_CODES.INPUT_INVALID }))
    const missingDimension = makeArlOutput(plan, source)
    missingDimension.findings.pop()
    expect(() => buildArlReview({ plan, sourceStageExecution: source, output: missingDimension }))
      .toThrow(expect.objectContaining({ code: OUTCOME_QUALITY_STAGE_ERROR_CODES.INPUT_INVALID }))
    const concealedBlocking = makeArlOutput(plan, source)
    concealedBlocking.findings[0].severity = 'BLOCKING'
    expect(() => buildArlReview({ plan, sourceStageExecution: source, output: concealedBlocking }))
      .toThrow(expect.objectContaining({ code: OUTCOME_QUALITY_STAGE_ERROR_CODES.INPUT_INVALID }))
  })

  it('builds the ordered ONP and deterministic Executive Brief candidate from exact approved meaning', async () => {
    const narrativePlan = buildNarrativePlan()
    expect(narrativePlan).toMatchObject({
      stageKey: OUTCOME_QUALITY_STAGES.OUTCOME_NARRATIVE_PLAN,
      stageOrder: 4,
      assignedActivationCount: 0,
      outputSnapshot: {
        outputType: OUTCOME_QUALITY_STAGE_OUTPUT_TYPES.OUTCOME_NARRATIVE_PLAN,
        schemaVersion: OUTCOME_NARRATIVE_PLAN_SCHEMA_VERSION,
      },
    })
    expect(narrativePlan.outputSnapshot.sections.map((section) => section.order)).toEqual([1])

    const shaped = buildShapedCandidate()
    expect(shaped).toMatchObject({
      stageKey: OUTCOME_QUALITY_STAGES.OUTPUT_SHAPING,
      stageOrder: 5,
      outputSnapshot: {
        outputType: OUTCOME_QUALITY_STAGE_OUTPUT_TYPES.RENDERED_EXPRESSION,
        schemaVersion: OUTCOME_RENDERED_EXPRESSION_SCHEMA_VERSION,
        candidateType: 'EXECUTIVE_BRIEF',
      },
    })
    const rendered = shaped.outputSnapshot.sections[0]
    expect(rendered.heading).toBe('Executive position')
    expect(rendered.body).toBe(makeNarrativePlanSource().outputSnapshot.sections[0].keyMessages.join('\n\n'))
    expect(shaped.executionIdentity.providerKey).toBe('')

    await expect(new OutcomeQualityStageExecution({
      stageExecutionId: 'outcome_quality_stage_narrative_plan_model',
      ...narrativePlan,
      createdBy: ids.actor,
    }).validate()).resolves.toBeUndefined()
    await expect(new OutcomeQualityStageExecution({
      stageExecutionId: 'outcome_quality_stage_shaped_candidate_model',
      ...shaped,
      createdBy: ids.actor,
    }).validate()).resolves.toBeUndefined()

    const plan = makePlan()
    const sources = makeArlSource(plan)
    const persistedNarrative = buildNarrativePlan({ plan, sources })
    const persistence = makePersistenceDeps({ plan, sourceStage: sources.arlStage })
    const persisted = await createOutcomeQualityStageExecution({
      planRecordId: ids.plan,
      runtimeInstanceId: ids.runtime,
      expectedPlanFingerprint: plan.planFingerprint,
      stageKey: OUTCOME_QUALITY_STAGES.OUTCOME_NARRATIVE_PLAN,
      expectedLatestAttemptNumber: 0,
      predecessorStageExecutionId: sources.arlStage.stageExecutionId,
      predecessorAttemptFingerprint: sources.arlStage.attemptFingerprint,
      sourceStageExecution: sources.arlStage,
      status: OUTCOME_QUALITY_STAGE_STATUSES.SUCCEEDED,
      output: persistedNarrative.outputSnapshot,
      executionIdentity: internalExecutionIdentity(),
      startedAt: persistedNarrative.startedAt,
      completedAt: persistedNarrative.completedAt,
      expectedAttemptFingerprint: persistedNarrative.attemptFingerprint,
      actorUserId: ids.actor,
      deps: persistence.deps,
    })
    expect(persisted.idempotent).toBe(false)
    expect(persistence.saved).toHaveLength(1)
    expect(persistence.committedAudits).toHaveLength(1)
  })

  it('splits long or multiline approved draft content into bounded ordered narrative messages', () => {
    const plan = makePlan()
    const sources = makeArlSource(plan)
    sources.workingDraftStage.outputSnapshot.sections[0].content = `${'Approved wording '.repeat(350)}\nSecond approved paragraph.`
    sources.workingDraftStage.outputFingerprint = hashOutcomeQualityStageValue(sources.workingDraftStage.outputSnapshot)
    sources.workingDraftStage.attemptFingerprint = hashOutcomeQualityStageValue({
      previous: sources.workingDraftStage.attemptFingerprint,
      outputFingerprint: sources.workingDraftStage.outputFingerprint,
    })
    sources.arlStage.predecessorAttemptFingerprint = sources.workingDraftStage.attemptFingerprint
    sources.arlStage.inputSnapshot.sourceStage.attemptFingerprint = sources.workingDraftStage.attemptFingerprint
    sources.arlStage.inputSnapshot.sourceStage.outputFingerprint = sources.workingDraftStage.outputFingerprint
    sources.arlStage.outputSnapshot.workingDraftOutputFingerprint = sources.workingDraftStage.outputFingerprint
    sources.arlStage.outputSnapshot.approvedMeaning.workingDraftOutputFingerprint = sources.workingDraftStage.outputFingerprint
    sources.arlStage.outputSnapshot.approvedMeaning.meaningFingerprint = hashOutcomeQualityStageValue({
      workingDraftStageExecutionId: sources.workingDraftStage.stageExecutionId,
      workingDraftOutputFingerprint: sources.workingDraftStage.outputFingerprint,
      decisionLogicFingerprint: sources.arlStage.outputSnapshot.approvedMeaning.decisionLogicFingerprint,
    })
    const output = buildOutcomeNarrativePlanOutput({
      plan,
      arlStage: sources.arlStage,
      workingDraftStage: sources.workingDraftStage,
    })
    expect(output.sections[0].keyMessages.length).toBeGreaterThan(1)
    expect(output.sections[0].keyMessages.every((message) => message.length <= 4000 && !message.includes('\n'))).toBe(true)
  })

  it('rejects Stage 5 meaning drift instead of silently bypassing ARL', () => {
    const plan = makePlan()
    const source = makeNarrativePlanSource(plan)
    const output = buildOutcomeShapedCandidateOutput({
      plan,
      narrativePlanStage: source,
      title: 'Parlon Executive Brief',
    })
    output.sections[0].body = 'A new unsupported claim replaces the approved meaning.'
    expect(() => buildShapedCandidate({ plan, sourceStageExecution: source, output }))
      .toThrow(expect.objectContaining({ code: OUTCOME_QUALITY_STAGE_ERROR_CODES.STAGE_BINDING_INVALID }))
    output.sections[0].body = source.outputSnapshot.sections[0].keyMessages.join('\n\n')
    output.sections[0].heading = 'A materially different conclusion'
    expect(() => buildShapedCandidate({ plan, sourceStageExecution: source, output }))
      .toThrow(expect.objectContaining({ code: OUTCOME_QUALITY_STAGE_ERROR_CODES.STAGE_BINDING_INVALID }))
  })

  it('builds a bounded expression-only Stage 5 revision from the exact failed RL lineage', async () => {
    const plan = makePlan()
    const narrativePlan = makeNarrativePlanSource(plan)
    narrativePlan.outputSnapshot.sections[0].keyMessages.push(
      'Parlon can prioritise the evidence-backed operating choice while keeping unresolved constraints visible.',
    )
    narrativePlan.outputFingerprint = hashOutcomeQualityStageValue(narrativePlan.outputSnapshot)
    const priorCandidate = {
      _id: new mongoose.Types.ObjectId('6a7100000000000000000005'),
      stageExecutionId: 'outcome_quality_stage_shaped_candidate_source',
      createdBy: ids.actor,
      createdAt: new Date('2026-08-03T09:04:01.000Z'),
      ...buildShapedCandidate({ plan, sourceStageExecution: narrativePlan }),
    }
    const failedRlCandidate = buildOutcomeQualityStageExecutionCandidate({
      plan,
      runtimeInstanceId: ids.runtime,
      expectedPlanFingerprint: plan.planFingerprint,
      stageKey: OUTCOME_QUALITY_STAGES.RENDERED_EXPRESSION_RL,
      expectedLatestAttemptNumber: 0,
      predecessorStageExecutionId: priorCandidate.stageExecutionId,
      predecessorAttemptFingerprint: priorCandidate.attemptFingerprint,
      sourceStageExecution: priorCandidate,
      status: OUTCOME_QUALITY_STAGE_STATUSES.FAILED,
      failure: {
        failureCode: 'RENDERED_EXPRESSION_RL_REQUIRED_CHANGE',
        safeReason: 'Rendered expression requires customer-facing revision.',
        retryable: false,
      },
      executionIdentity: executionIdentity({
        providerConfigurationVersion: OUTCOME_RENDERED_EXPRESSION_RL_PROVIDER_CONFIG_VERSION,
        runtimeVersion: 'rendered-expression-rl.v1',
      }),
      startedAt: '2026-08-03T09:05:00.000Z',
      completedAt: '2026-08-03T09:05:00.500Z',
    })
    const failedRl = {
      _id: new mongoose.Types.ObjectId(),
      stageExecutionId: 'outcome_quality_stage_rendered_expression_rl_failed',
      createdBy: ids.actor,
      createdAt: new Date('2026-08-03T09:05:01.000Z'),
      ...failedRlCandidate,
    }
    const findings = [
      'STATEMENTS', 'HEADINGS', 'DIAGRAMS', 'HIERARCHY', 'QUALIFICATION', 'ACCESSIBILITY', 'BRAND_EXPRESSION',
    ].map((dimension) => ({ dimension, status: 'FAIL', finding: `${dimension} requires revision.`, requiredChange: true }))
    const output = buildOutcomeShapedCandidateRevisionOutput({
      failedRlStage: failedRl,
      narrativePlanStage: narrativePlan,
      plan,
      priorCandidateStage: priorCandidate,
      rlArtifact: makeFailedRlArtifact(failedRl, findings),
      title: 'Parlon Executive Brief',
    })
    expect(output).toMatchObject({
      candidateType: 'EXECUTIVE_BRIEF',
      candidateVersion: 2,
      revisionScope: 'EXPRESSION_ONLY',
      revisionOfStageExecutionId: priorCandidate.stageExecutionId,
      revisionOfOutputFingerprint: priorCandidate.outputFingerprint,
      remediationSourceStageExecutionId: failedRl.stageExecutionId,
      remediationSourceAttemptFingerprint: failedRl.attemptFingerprint,
      remediationFailureCode: 'RENDERED_EXPRESSION_RL_REQUIRED_CHANGE',
      narrativePlanStageExecutionId: narrativePlan.stageExecutionId,
      narrativePlanOutputFingerprint: narrativePlan.outputFingerprint,
      truthReferences: narrativePlan.outputSnapshot.truthReferences,
      visibleGaps: narrativePlan.outputSnapshot.visibleGaps,
    })
    expect(output.sections.map((section) => section.sectionKey))
      .toEqual(narrativePlan.outputSnapshot.sections.map((section) => section.sectionKey))
    expect(output.sections.every((section) => section.body.startsWith('Executive takeaway: '))).toBe(true)
    expect(output.sections.every((section) => section.body.includes('\n\nEvidence\n- '))).toBe(true)
    expect(output.sections.every((section) => !section.qualification
      || section.qualification.startsWith('What remains unknown\n- '))).toBe(true)
    expect(output.sections.flatMap((section) => [section.heading, section.body, section.qualification])
      .every((value) => !isInternalRenderedExpressionText(value))).toBe(true)

    const revisionCandidate = buildOutcomeQualityStageExecutionCandidate({
      plan,
      runtimeInstanceId: ids.runtime,
      expectedPlanFingerprint: plan.planFingerprint,
      stageKey: OUTCOME_QUALITY_STAGES.OUTPUT_SHAPING,
      expectedLatestAttemptNumber: 1,
      predecessorStageExecutionId: priorCandidate.stageExecutionId,
      predecessorAttemptFingerprint: priorCandidate.attemptFingerprint,
      sourceStageExecution: narrativePlan,
      status: OUTCOME_QUALITY_STAGE_STATUSES.SUCCEEDED,
      output,
      executionIdentity: internalExecutionIdentity(),
      startedAt: '2026-08-03T09:06:00.000Z',
      completedAt: '2026-08-03T09:06:00.100Z',
    })
    await expect(new OutcomeQualityStageExecution({
      stageExecutionId: 'outcome_quality_stage_shaped_candidate_revision_model',
      ...revisionCandidate,
      createdBy: ids.actor,
    }).validate()).resolves.toBeUndefined()

    const readable = buildOutcomeShapedCandidateRevisionOutput({
      failedRlStage: failedRl, narrativePlanStage: narrativePlan, plan,
      priorCandidateStage: priorCandidate, rlArtifact: makeFailedRlArtifact(failedRl, findings),
      expressionProfileVersion: OUTCOME_READABLE_EXPRESSION_PROFILE_VERSION,
    })
    const args = {
      plan, runtimeInstanceId: ids.runtime, expectedPlanFingerprint: plan.planFingerprint,
      stageKey: OUTCOME_QUALITY_STAGES.OUTPUT_SHAPING, expectedLatestAttemptNumber: 1,
      predecessorStageExecutionId: priorCandidate.stageExecutionId,
      predecessorAttemptFingerprint: priorCandidate.attemptFingerprint, sourceStageExecution: narrativePlan,
      status: OUTCOME_QUALITY_STAGE_STATUSES.SUCCEEDED, output: readable,
      executionIdentity: internalExecutionIdentity(), startedAt: '2026-08-03T09:06:00.000Z', completedAt: '2026-08-03T09:06:00.100Z',
    }
    const readableCandidate = buildOutcomeQualityStageExecutionCandidate(args)
    expect(readableCandidate.outputSnapshot.expressionProfileVersion).toBe(OUTCOME_READABLE_EXPRESSION_PROFILE_VERSION)
    expect(readableCandidate.outputSnapshot.title).toBe(priorCandidate.outputSnapshot.title)
    await expect(new OutcomeQualityStageExecution({
      stageExecutionId: 'outcome_quality_stage_readable_revision_model', ...readableCandidate, createdBy: ids.actor,
    }).validate()).resolves.toBeUndefined()
    for (const changed of [
      { ...readable, expressionProfileVersion: 'unknown.v1' },
      { ...readable, sections: readable.sections.map((section, index) => index ? section : { ...section, body: 'Changed claim.' }) },
      { ...readable, unexpected: true },
    ]) expect(() => buildOutcomeQualityStageExecutionCandidate({ ...args, output: changed })).toThrow()
    expect(() => buildOutcomeShapedCandidateRevisionOutput({
      failedRlStage: failedRl, narrativePlanStage: narrativePlan, plan,
      priorCandidateStage: priorCandidate, rlArtifact: makeFailedRlArtifact(failedRl, findings),
      title: 'Parlon Executive Brief', expressionProfileVersion: 'unknown.v1',
    })).toThrow('profile is invalid')
    expect(() => buildOutcomeShapedCandidateRevisionOutput({
      failedRlStage: failedRl, narrativePlanStage: narrativePlan, plan,
      priorCandidateStage: priorCandidate, rlArtifact: makeFailedRlArtifact(failedRl, findings),
      title: 'Changed title', expressionProfileVersion: OUTCOME_READABLE_EXPRESSION_PROFILE_VERSION,
    })).toThrow('cannot change the saved title')
  })

  it('translates the inherited governance heading without changing its decision purpose', () => {
    const section = buildExpressionOnlyRevisionSection({
      sectionKey: 'output-requirements',
      heading: 'Output requirements and governance constraints (review note)',
      keyMessages: [
        'Known (accepted truth): - Customer: Parlon. - Market: Global infrastructure. Downstream governance note: ARL approval remains required.',
        'Parlon is the customer organization in scope.',
      ],
      qualification: 'Only the supplied evidence supports the decision.',
      diagramIntent: '',
    })
    expect(section.heading).toBe('Delivery requirements')
    expect(isInternalRenderedExpressionText(section.heading)).toBe(false)
    expect(section.body).toContain('- Customer: Parlon.')
    expect(section.body).toContain('- Market: Global infrastructure.')
    expect(section.body).not.toContain('analytical review')
    expect(section.body).toMatch(/^Executive takeaway: (Customer: Parlon\.|Market: Global infrastructure\.)/)
    expect(section.body).toContain('\n\nEvidence\n')
  })

  it('separates exact facts, implications and compact unknowns without inventing an action', () => {
    const section = buildExpressionOnlyRevisionSection({
      sectionKey: 'customer-context',
      heading: 'Customer and offer context',
      keyMessages: [
        'Known (accepted truth): - Customer: Parlon. - Market: Global infrastructure. Decision-relevance implications (bounded by evidence): - Buying context is not evidenced. - Regional tailoring is unsupported. Downstream governance note: ARL approval is required.',
      ],
      qualification: 'Company website not provided. Decision owner not evidenced.',
      diagramIntent: '',
    })
    expect(section).toMatchObject({ heading: 'Executive context' })
    expect(section.body).toContain('Executive takeaway: Buying context is not established in the supplied information.')
    expect(section.body).toContain('Evidence\n- Customer: Parlon.\n- Market: Global infrastructure.')
    expect(section.body).toContain('Decision implications\n- Regional tailoring is unsupported.')
    expect(section.qualification).toBe('What remains unknown\n- Company website not provided.\n- Decision owner not established in the supplied information.')
    expect(section.body).not.toMatch(/recommend|immediate action|owner|KPI|date|benefit/i)
  })

  it('expresses evidence constraints conditionally without claiming delivery conformance', () => {
    const section = buildExpressionOnlyRevisionSection({
      sectionKey: 'output-requirements',
      heading: 'Output requirements',
      keyMessages: [
        'Known (accepted truth): - The brief must retain searchable and accessible text. - The brief must retain editable structure where supported. Decision-relevance implications (bounded by evidence): - Delivery logistics for file type and channel are a blocking dependency for final delivery but are not yet evidenced. - Counts do not establish proof for outcomes, comparisons, or quantified claims. Downstream governance note: ARL review follows.',
      ],
      qualification: 'Element-level source traceability will be implemented as traceable mappings from each substantive statement to validated source evidence reference keys and specific evidence items once itemization exists. The executive brief will likely require outcome or comparative statements; those require traceable, item-level support that is not yet present. A decision-ready executive brief may require cross-functional inputs depending on decision scope; such stakeholders are not yet evidenced.',
      diagramIntent: '',
    })
    const visible = `${section.body}\n${section.qualification}`
    expect(section.body).toContain('- Searchable and accessible text is a stated delivery requirement.')
    expect(section.body).toContain('- Editable structure, where supported, is a stated delivery requirement.')
    expect(section.body).toContain('Executive takeaway: If final delivery is required, the missing file type and channel remain unresolved constraints.')
    expect(section.body).toContain('- Source counts alone do not support outcomes, comparisons, or quantified claims.')
    expect(section.qualification).toContain('- The stated element-level source-traceability requirement depends on itemized evidence references, which are not yet available.')
    expect(section.qualification).toContain('- If the brief includes outcome or comparative statements, traceable item-level support is not yet available.')
    expect(section.qualification).toContain('- If the decision scope includes cross-functional review, the relevant stakeholders are not yet established in the supplied information.')
    expect(visible).not.toMatch(/blocking dependency|will likely require|may require|will be implemented|retains searchable|retains editable|validated source evidence|available role record|available counts alone|QA run|unevidenced/i)
    expect(section.diagram).toEqual({ present: false, description: '', accessibleText: '' })
  })

  it('keeps normalization grammar-safe for current-state and stakeholder limitations', () => {
    const currentState = buildExpressionOnlyRevisionSection({
      sectionKey: 'current-state-assessment',
      heading: 'Current state',
      keyMessages: [
        'Known (accepted truth): - Current-state guidance is supplied. Decision-relevance implications (bounded by evidence): - No evidenced performance baseline, observed friction profile (frequency/scale/cost), or constraints are available to support quantified comparisons or prioritization. Downstream governance note: review follows.',
      ],
      qualification: 'No evidenced baseline metrics. No evidenced constraints.',
      diagramIntent: '',
    })
    const stakeholders = buildExpressionOnlyRevisionSection({
      sectionKey: 'stakeholder-register',
      heading: 'Stakeholders',
      keyMessages: [
        'Known (accepted truth): - Quinn Fixture QA is sponsor. Decision-relevance implications (bounded by evidence): - Approval criteria are not evidenced. Downstream governance note: review follows.',
      ],
      qualification: 'No additional stakeholders evidenced beyond Quinn and Riley.',
      diagramIntent: '',
    })
    expect(currentState.body).toContain(
      'Executive takeaway: The supplied information provides no performance baseline, observed friction profile across frequency, scale and cost, or constraints to support quantified comparisons or prioritization.',
    )
    expect(stakeholders.qualification).toContain(
      '- The supplied information identifies no additional stakeholders beyond Quinn and Riley.',
    )
    expect(`${currentState.body}\n${currentState.qualification}\n${stakeholders.qualification}`)
      .not.toMatch(/contains no .* are available|\. beyond/i)
  })

  it.each([
    ['unsupported RL failure', (fixture) => { fixture.failedRl.failure.failureCode = 'RENDERED_EXPRESSION_RL_PROVIDER_OUTPUT_INVALID' }],
    ['different prior candidate', (fixture) => { fixture.failedRl.predecessorStageExecutionId = 'outcome_quality_stage_other_candidate' }],
    ['different narrative plan', (fixture) => { fixture.priorCandidate.outputSnapshot.narrativePlanOutputFingerprint = '9'.repeat(64) }],
    ['incomplete RL findings', (fixture) => { fixture.findings.pop() }],
    ['unrelated GRR artifact', (fixture) => { fixture.artifact.executionId = 'grr_exec_unrelated' }],
    ['duplicate RL dimension', (fixture) => { fixture.findings[6].dimension = 'STATEMENTS' }],
    ['all-pass RL findings', (fixture) => {
      fixture.artifact.generatedOutput.overallStatus = 'PASS'
      fixture.findings.forEach((finding) => { finding.status = 'PASS'; finding.requiredChange = false })
    }],
  ])('rejects expression-only revision when %s breaks the recovery contract', (_label, mutate) => {
    const plan = makePlan()
    const narrativePlan = makeNarrativePlanSource(plan)
    const priorCandidate = makeShapedCandidateSource(plan)
    const failedRl = {
      stageExecutionId: 'outcome_quality_stage_rendered_expression_rl_failed',
      stageKey: OUTCOME_QUALITY_STAGES.RENDERED_EXPRESSION_RL,
      status: OUTCOME_QUALITY_STAGE_STATUSES.FAILED,
      attemptFingerprint: '8'.repeat(64),
      predecessorStageExecutionId: priorCandidate.stageExecutionId,
      predecessorAttemptFingerprint: priorCandidate.attemptFingerprint,
      failure: { failureCode: 'RENDERED_EXPRESSION_RL_REQUIRED_CHANGE', retryable: false },
      executionIdentity: { grrExecutionId: 'grr_exec_qa', grrRuntimeArtifactId: 'grr_art_qa' },
    }
    const findings = [
      'STATEMENTS', 'HEADINGS', 'DIAGRAMS', 'HIERARCHY', 'QUALIFICATION', 'ACCESSIBILITY', 'BRAND_EXPRESSION',
    ].map((dimension) => ({ dimension, status: 'FAIL', finding: 'Requires revision.', requiredChange: true }))
    const artifact = makeFailedRlArtifact(failedRl, findings)
    const fixture = { artifact, failedRl, findings, priorCandidate }
    mutate(fixture)
    expect(() => buildOutcomeShapedCandidateRevisionOutput({
      failedRlStage: fixture.failedRl,
      narrativePlanStage: narrativePlan,
      plan,
      priorCandidateStage: fixture.priorCandidate,
      rlArtifact: fixture.artifact,
      title: 'Parlon Executive Brief',
    })).toThrow('Expression-only remediation lineage is invalid.')
  })

  it('persists exactly one expression-only Stage 5 successor after a required-change RL failure', async () => {
    const plan = makePlan()
    const narrativePlan = makeNarrativePlanSource(plan)
    narrativePlan.outputSnapshot.sections[0].keyMessages.push('Parlon can prioritise the evidence-backed operating choice.')
    narrativePlan.outputFingerprint = hashOutcomeQualityStageValue(narrativePlan.outputSnapshot)
    const latestStage5 = {
      _id: new mongoose.Types.ObjectId(),
      stageExecutionId: 'outcome_quality_stage_shaped_candidate_attempt_1',
      createdBy: ids.actor,
      createdAt: new Date('2026-08-03T09:04:01.000Z'),
      ...buildShapedCandidate({ plan, sourceStageExecution: narrativePlan }),
    }
    const failedRlCandidate = buildOutcomeQualityStageExecutionCandidate({
      plan,
      runtimeInstanceId: ids.runtime,
      expectedPlanFingerprint: plan.planFingerprint,
      stageKey: OUTCOME_QUALITY_STAGES.RENDERED_EXPRESSION_RL,
      expectedLatestAttemptNumber: 0,
      predecessorStageExecutionId: latestStage5.stageExecutionId,
      predecessorAttemptFingerprint: latestStage5.attemptFingerprint,
      sourceStageExecution: latestStage5,
      status: OUTCOME_QUALITY_STAGE_STATUSES.FAILED,
      failure: { failureCode: 'RENDERED_EXPRESSION_RL_REQUIRED_CHANGE', safeReason: 'Revision required.', retryable: false },
      executionIdentity: executionIdentity({
        providerConfigurationVersion: OUTCOME_RENDERED_EXPRESSION_RL_PROVIDER_CONFIG_VERSION,
        runtimeVersion: 'rendered-expression-rl.v1',
      }),
      startedAt: '2026-08-03T09:05:00.000Z',
      completedAt: '2026-08-03T09:05:00.500Z',
    })
    const failedRl = {
      _id: new mongoose.Types.ObjectId(),
      stageExecutionId: 'outcome_quality_stage_rendered_expression_rl_failed',
      createdBy: ids.actor,
      createdAt: new Date('2026-08-03T09:05:01.000Z'),
      ...failedRlCandidate,
    }
    const findings = [
      'STATEMENTS', 'HEADINGS', 'DIAGRAMS', 'HIERARCHY', 'QUALIFICATION', 'ACCESSIBILITY', 'BRAND_EXPRESSION',
    ].map((dimension) => ({ dimension, status: 'FAIL', finding: 'Requires revision.', requiredChange: true }))
    const output = buildOutcomeShapedCandidateRevisionOutput({
      failedRlStage: failedRl,
      narrativePlanStage: narrativePlan,
      plan,
      priorCandidateStage: latestStage5,
      rlArtifact: makeFailedRlArtifact(failedRl, findings),
      title: 'Parlon Executive Brief',
    })
    const candidateArgs = {
      plan,
      runtimeInstanceId: ids.runtime,
      expectedPlanFingerprint: plan.planFingerprint,
      stageKey: OUTCOME_QUALITY_STAGES.OUTPUT_SHAPING,
      expectedLatestAttemptNumber: 1,
      predecessorStageExecutionId: latestStage5.stageExecutionId,
      predecessorAttemptFingerprint: latestStage5.attemptFingerprint,
      sourceStageExecution: narrativePlan,
      status: OUTCOME_QUALITY_STAGE_STATUSES.SUCCEEDED,
      output,
      executionIdentity: internalExecutionIdentity(),
      startedAt: '2026-08-03T09:06:00.000Z',
      completedAt: '2026-08-03T09:06:00.100Z',
    }
    const candidate = buildOutcomeQualityStageExecutionCandidate(candidateArgs)
    const fixture = makePersistenceDeps({
      latest: latestStage5,
      plan,
      remediationStage: failedRl,
      sourceStage: narrativePlan,
    })
    const result = await createOutcomeQualityStageExecution({
      planRecordId: ids.plan,
      runtimeInstanceId: ids.runtime,
      expectedPlanFingerprint: plan.planFingerprint,
      stageKey: OUTCOME_QUALITY_STAGES.OUTPUT_SHAPING,
      expectedLatestAttemptNumber: 1,
      predecessorStageExecutionId: latestStage5.stageExecutionId,
      predecessorAttemptFingerprint: latestStage5.attemptFingerprint,
      status: OUTCOME_QUALITY_STAGE_STATUSES.SUCCEEDED,
      output,
      executionIdentity: internalExecutionIdentity(),
      startedAt: '2026-08-03T09:06:00.000Z',
      completedAt: '2026-08-03T09:06:00.100Z',
      expectedAttemptFingerprint: candidate.attemptFingerprint,
      actorUserId: ids.actor,
      remediationSourceStageExecutionId: failedRl.stageExecutionId,
      deps: fixture.deps,
    })
    expect(result.idempotent).toBe(false)
    expect(result.execution).toMatchObject({
      attemptNumber: 2,
      predecessorStageExecutionId: latestStage5.stageExecutionId,
      outputSnapshot: {
        revisionScope: 'EXPRESSION_ONLY',
        remediationSourceStageExecutionId: failedRl.stageExecutionId,
      },
    })
    expect(fixture.saved).toHaveLength(1)
    expect(fixture.committedAudits).toHaveLength(1)
  })

  it('persists a fresh Stage 6 review only against the exact expression-only successor', async () => {
    const plan = makePlan()
    const narrativePlan = makeNarrativePlanSource(plan)
    narrativePlan.outputSnapshot.sections[0].keyMessages.push('Parlon can prioritise the evidence-backed operating choice.')
    narrativePlan.outputFingerprint = hashOutcomeQualityStageValue(narrativePlan.outputSnapshot)
    const originalStage5 = {
      stageExecutionId: 'outcome_quality_stage_shaped_candidate_attempt_1',
      ...buildShapedCandidate({ plan, sourceStageExecution: narrativePlan }),
    }
    const failedRlCandidate = buildOutcomeQualityStageExecutionCandidate({
      plan,
      runtimeInstanceId: ids.runtime,
      expectedPlanFingerprint: plan.planFingerprint,
      stageKey: OUTCOME_QUALITY_STAGES.RENDERED_EXPRESSION_RL,
      expectedLatestAttemptNumber: 0,
      predecessorStageExecutionId: originalStage5.stageExecutionId,
      predecessorAttemptFingerprint: originalStage5.attemptFingerprint,
      sourceStageExecution: originalStage5,
      status: OUTCOME_QUALITY_STAGE_STATUSES.FAILED,
      failure: { failureCode: 'RENDERED_EXPRESSION_RL_REQUIRED_CHANGE', safeReason: 'Revision required.', retryable: false },
      executionIdentity: executionIdentity({
        providerConfigurationVersion: OUTCOME_RENDERED_EXPRESSION_RL_PROVIDER_CONFIG_VERSION,
        runtimeVersion: 'rendered-expression-rl.v1',
      }),
      startedAt: '2026-08-03T09:05:00.000Z',
      completedAt: '2026-08-03T09:05:00.500Z',
    })
    const failedRl = { stageExecutionId: 'outcome_quality_stage_rendered_expression_rl_failed', ...failedRlCandidate }
    const findings = [
      'STATEMENTS', 'HEADINGS', 'DIAGRAMS', 'HIERARCHY', 'QUALIFICATION', 'ACCESSIBILITY', 'BRAND_EXPRESSION',
    ].map((dimension) => ({ dimension, status: 'FAIL', finding: 'Requires revision.', requiredChange: true }))
    const revisionOutput = buildOutcomeShapedCandidateRevisionOutput({
      failedRlStage: failedRl,
      narrativePlanStage: narrativePlan,
      plan,
      priorCandidateStage: originalStage5,
      rlArtifact: makeFailedRlArtifact(failedRl, findings),
      title: 'Parlon Executive Brief',
    })
    const revisedStage5 = {
      stageExecutionId: 'outcome_quality_stage_shaped_candidate_attempt_2',
      ...buildOutcomeQualityStageExecutionCandidate({
        plan,
        runtimeInstanceId: ids.runtime,
        expectedPlanFingerprint: plan.planFingerprint,
        stageKey: OUTCOME_QUALITY_STAGES.OUTPUT_SHAPING,
        expectedLatestAttemptNumber: 1,
        predecessorStageExecutionId: originalStage5.stageExecutionId,
        predecessorAttemptFingerprint: originalStage5.attemptFingerprint,
        sourceStageExecution: narrativePlan,
        status: OUTCOME_QUALITY_STAGE_STATUSES.SUCCEEDED,
        output: revisionOutput,
        executionIdentity: internalExecutionIdentity(),
        startedAt: '2026-08-03T09:06:00.000Z',
        completedAt: '2026-08-03T09:06:00.100Z',
      }),
    }
    const rlOutput = buildRenderedExpressionRl({ sourceStageExecution: revisedStage5 }).outputSnapshot
    const rlArgs = {
      plan,
      runtimeInstanceId: ids.runtime,
      expectedPlanFingerprint: plan.planFingerprint,
      stageKey: OUTCOME_QUALITY_STAGES.RENDERED_EXPRESSION_RL,
      expectedLatestAttemptNumber: 1,
      predecessorStageExecutionId: failedRl.stageExecutionId,
      predecessorAttemptFingerprint: failedRl.attemptFingerprint,
      sourceStageExecution: revisedStage5,
      status: OUTCOME_QUALITY_STAGE_STATUSES.SUCCEEDED,
      output: rlOutput,
      executionIdentity: executionIdentity({
        providerConfigurationVersion: OUTCOME_RENDERED_EXPRESSION_RL_PROVIDER_CONFIG_VERSION,
        runtimeVersion: 'rendered-expression-rl.v1',
      }),
      startedAt: '2026-08-03T09:07:00.000Z',
      completedAt: '2026-08-03T09:07:00.500Z',
    }
    const candidate = buildOutcomeQualityStageExecutionCandidate(rlArgs)
    const fixture = makePersistenceDeps({ latest: failedRl, plan, sourceStage: revisedStage5 })
    const result = await createOutcomeQualityStageExecution({
      planRecordId: ids.plan,
      runtimeInstanceId: ids.runtime,
      expectedPlanFingerprint: plan.planFingerprint,
      stageKey: OUTCOME_QUALITY_STAGES.RENDERED_EXPRESSION_RL,
      expectedLatestAttemptNumber: 1,
      predecessorStageExecutionId: failedRl.stageExecutionId,
      predecessorAttemptFingerprint: failedRl.attemptFingerprint,
      status: OUTCOME_QUALITY_STAGE_STATUSES.SUCCEEDED,
      output: rlOutput,
      executionIdentity: rlArgs.executionIdentity,
      startedAt: rlArgs.startedAt,
      completedAt: rlArgs.completedAt,
      expectedAttemptFingerprint: candidate.attemptFingerprint,
      actorUserId: ids.actor,
      deps: fixture.deps,
    })
    expect(result.idempotent).toBe(false)
    expect(result.execution).toMatchObject({
      attemptNumber: 2,
      predecessorStageExecutionId: failedRl.stageExecutionId,
      inputSnapshot: { sourceStage: { stageExecutionId: revisedStage5.stageExecutionId } },
    })
  })

  it('builds the next expression-only revision from a later RL attempt source snapshot', () => {
    const plan = makePlan()
    const narrativePlan = makeNarrativePlanSource(plan)
    narrativePlan.outputSnapshot.sections[0].keyMessages = [
      'Known (accepted truth): - Customer: Parlon. Decision-relevance implications (bounded by evidence): - Buying context is not evidenced. Downstream governance note: ARL approval is required.',
    ]
    narrativePlan.outputFingerprint = hashOutcomeQualityStageValue(narrativePlan.outputSnapshot)
    const priorCandidate = {
      stageExecutionId: 'outcome_quality_stage_shaped_candidate_attempt_2',
      ...buildShapedCandidate({ plan, sourceStageExecution: narrativePlan }),
      attemptNumber: 2,
    }
    const failedRl = {
      stageExecutionId: 'outcome_quality_stage_rendered_expression_rl_attempt_2',
      stageKey: OUTCOME_QUALITY_STAGES.RENDERED_EXPRESSION_RL,
      status: OUTCOME_QUALITY_STAGE_STATUSES.FAILED,
      attemptNumber: 2,
      attemptFingerprint: '8'.repeat(64),
      predecessorStageExecutionId: 'outcome_quality_stage_rendered_expression_rl_attempt_1',
      predecessorAttemptFingerprint: '7'.repeat(64),
      inputSnapshot: {
        sourceStage: {
          stageExecutionId: priorCandidate.stageExecutionId,
          attemptFingerprint: priorCandidate.attemptFingerprint,
          outputFingerprint: priorCandidate.outputFingerprint,
        },
      },
      failure: { failureCode: 'RENDERED_EXPRESSION_RL_REQUIRED_CHANGE', retryable: false },
      executionIdentity: { grrExecutionId: 'grr_exec_qa', grrRuntimeArtifactId: 'grr_art_qa' },
    }
    const findings = [
      'STATEMENTS', 'HEADINGS', 'DIAGRAMS', 'HIERARCHY', 'QUALIFICATION', 'ACCESSIBILITY', 'BRAND_EXPRESSION',
    ].map((dimension) => ({
      dimension,
      status: dimension === 'DIAGRAMS' ? 'PASS' : 'FAIL',
      finding: 'Expression revision required.',
      requiredChange: dimension !== 'DIAGRAMS',
    }))
    const output = buildOutcomeShapedCandidateRevisionOutput({
      failedRlStage: failedRl,
      narrativePlanStage: narrativePlan,
      plan,
      priorCandidateStage: priorCandidate,
      rlArtifact: makeFailedRlArtifact(failedRl, findings),
      title: 'Parlon Executive Brief',
    })
    expect(output).toMatchObject({
      candidateVersion: 2,
      revisionOfStageExecutionId: priorCandidate.stageExecutionId,
      remediationSourceStageExecutionId: failedRl.stageExecutionId,
    })
  })

  it('persists Stage 5 attempt 3 from the exact later RL source snapshot', async () => {
    const plan = makePlan()
    const narrativePlan = makeNarrativePlanSource(plan)
    narrativePlan.outputSnapshot.sections[0].keyMessages = [
      'Known (accepted truth): - Customer: Parlon. Decision-relevance implications (bounded by evidence): - Buying context is not evidenced. Downstream governance note: ARL approval is required.',
    ]
    narrativePlan.outputFingerprint = hashOutcomeQualityStageValue(narrativePlan.outputSnapshot)
    const stage5Attempt1 = {
      stageExecutionId: 'outcome_quality_stage_shaped_candidate_attempt_1',
      ...buildShapedCandidate({ plan, sourceStageExecution: narrativePlan }),
    }
    const failureIdentity = executionIdentity({
      providerConfigurationVersion: OUTCOME_RENDERED_EXPRESSION_RL_PROVIDER_CONFIG_VERSION,
      runtimeVersion: 'rendered-expression-rl.v1',
    })
    const failedRl1 = {
      stageExecutionId: 'outcome_quality_stage_rendered_expression_rl_attempt_1',
      ...buildOutcomeQualityStageExecutionCandidate({
        plan,
        runtimeInstanceId: ids.runtime,
        expectedPlanFingerprint: plan.planFingerprint,
        stageKey: OUTCOME_QUALITY_STAGES.RENDERED_EXPRESSION_RL,
        expectedLatestAttemptNumber: 0,
        predecessorStageExecutionId: stage5Attempt1.stageExecutionId,
        predecessorAttemptFingerprint: stage5Attempt1.attemptFingerprint,
        sourceStageExecution: stage5Attempt1,
        status: OUTCOME_QUALITY_STAGE_STATUSES.FAILED,
        failure: { failureCode: 'RENDERED_EXPRESSION_RL_REQUIRED_CHANGE', safeReason: 'Revision required.', retryable: false },
        executionIdentity: failureIdentity,
        startedAt: '2026-08-03T09:05:00.000Z',
        completedAt: '2026-08-03T09:05:00.500Z',
      }),
    }
    const findings = [
      'STATEMENTS', 'HEADINGS', 'DIAGRAMS', 'HIERARCHY', 'QUALIFICATION', 'ACCESSIBILITY', 'BRAND_EXPRESSION',
    ].map((dimension) => ({
      dimension,
      status: dimension === 'DIAGRAMS' ? 'PASS' : 'FAIL',
      finding: 'Expression revision required.',
      requiredChange: dimension !== 'DIAGRAMS',
    }))
    const output2 = buildOutcomeShapedCandidateRevisionOutput({
      failedRlStage: failedRl1,
      narrativePlanStage: narrativePlan,
      plan,
      priorCandidateStage: stage5Attempt1,
      rlArtifact: makeFailedRlArtifact(failedRl1, findings),
      title: 'Parlon Executive Brief',
    })
    const stage5Attempt2 = {
      stageExecutionId: 'outcome_quality_stage_shaped_candidate_attempt_2',
      ...buildOutcomeQualityStageExecutionCandidate({
        plan,
        runtimeInstanceId: ids.runtime,
        expectedPlanFingerprint: plan.planFingerprint,
        stageKey: OUTCOME_QUALITY_STAGES.OUTPUT_SHAPING,
        expectedLatestAttemptNumber: 1,
        predecessorStageExecutionId: stage5Attempt1.stageExecutionId,
        predecessorAttemptFingerprint: stage5Attempt1.attemptFingerprint,
        sourceStageExecution: narrativePlan,
        status: OUTCOME_QUALITY_STAGE_STATUSES.SUCCEEDED,
        output: output2,
        executionIdentity: internalExecutionIdentity(),
        startedAt: '2026-08-03T09:06:00.000Z',
        completedAt: '2026-08-03T09:06:00.100Z',
      }),
    }
    const failedRl2 = {
      stageExecutionId: 'outcome_quality_stage_rendered_expression_rl_attempt_2',
      ...buildOutcomeQualityStageExecutionCandidate({
        plan,
        runtimeInstanceId: ids.runtime,
        expectedPlanFingerprint: plan.planFingerprint,
        stageKey: OUTCOME_QUALITY_STAGES.RENDERED_EXPRESSION_RL,
        expectedLatestAttemptNumber: 1,
        predecessorStageExecutionId: failedRl1.stageExecutionId,
        predecessorAttemptFingerprint: failedRl1.attemptFingerprint,
        sourceStageExecution: stage5Attempt2,
        status: OUTCOME_QUALITY_STAGE_STATUSES.FAILED,
        failure: { failureCode: 'RENDERED_EXPRESSION_RL_REQUIRED_CHANGE', safeReason: 'Revision required.', retryable: false },
        executionIdentity: failureIdentity,
        startedAt: '2026-08-03T09:07:00.000Z',
        completedAt: '2026-08-03T09:07:00.500Z',
      }),
    }
    const output3 = buildOutcomeShapedCandidateRevisionOutput({
      failedRlStage: failedRl2,
      narrativePlanStage: narrativePlan,
      plan,
      priorCandidateStage: stage5Attempt2,
      rlArtifact: makeFailedRlArtifact(failedRl2, findings),
      title: 'Parlon Executive Brief',
    })
    const candidateArgs = {
      plan,
      runtimeInstanceId: ids.runtime,
      expectedPlanFingerprint: plan.planFingerprint,
      stageKey: OUTCOME_QUALITY_STAGES.OUTPUT_SHAPING,
      expectedLatestAttemptNumber: 2,
      predecessorStageExecutionId: stage5Attempt2.stageExecutionId,
      predecessorAttemptFingerprint: stage5Attempt2.attemptFingerprint,
      sourceStageExecution: narrativePlan,
      status: OUTCOME_QUALITY_STAGE_STATUSES.SUCCEEDED,
      output: output3,
      executionIdentity: internalExecutionIdentity(),
      startedAt: '2026-08-03T09:08:00.000Z',
      completedAt: '2026-08-03T09:08:00.100Z',
    }
    const candidate = buildOutcomeQualityStageExecutionCandidate(candidateArgs)
    const fixture = makePersistenceDeps({ latest: stage5Attempt2, plan, remediationStage: failedRl2, sourceStage: narrativePlan })
    const result = await createOutcomeQualityStageExecution({
      planRecordId: ids.plan,
      runtimeInstanceId: ids.runtime,
      expectedPlanFingerprint: plan.planFingerprint,
      stageKey: OUTCOME_QUALITY_STAGES.OUTPUT_SHAPING,
      expectedLatestAttemptNumber: 2,
      predecessorStageExecutionId: stage5Attempt2.stageExecutionId,
      predecessorAttemptFingerprint: stage5Attempt2.attemptFingerprint,
      status: OUTCOME_QUALITY_STAGE_STATUSES.SUCCEEDED,
      output: output3,
      executionIdentity: internalExecutionIdentity(),
      startedAt: candidateArgs.startedAt,
      completedAt: candidateArgs.completedAt,
      expectedAttemptFingerprint: candidate.attemptFingerprint,
      actorUserId: ids.actor,
      remediationSourceStageExecutionId: failedRl2.stageExecutionId,
      deps: fixture.deps,
    })
    expect(result.execution).toMatchObject({
      attemptNumber: 3,
      predecessorStageExecutionId: stage5Attempt2.stageExecutionId,
      outputSnapshot: { candidateVersion: 3, remediationSourceStageExecutionId: failedRl2.stageExecutionId },
    })
  })

  it('binds rendered-expression RL to the exact candidate and all seven required dimensions', async () => {
    const rl = buildRenderedExpressionRl()
    expect(rl.stageOrder).toBe(6)
    expect(rl.outputSnapshot.findings).toHaveLength(7)
    expect(new Set(rl.outputSnapshot.findings.map((finding) => finding.dimension))).toEqual(new Set([
      'STATEMENTS', 'HEADINGS', 'DIAGRAMS', 'HIERARCHY', 'QUALIFICATION', 'ACCESSIBILITY', 'BRAND_EXPRESSION',
    ]))
    await expect(new OutcomeQualityStageExecution({
      stageExecutionId: 'outcome_quality_stage_rendered_expression_rl_model',
      ...rl,
      createdBy: ids.actor,
    }).validate()).resolves.toBeUndefined()

    const source = makeShapedCandidateSource()
    const missingDimension = clone(buildRenderedExpressionRl({ sourceStageExecution: source }).outputSnapshot)
    missingDimension.findings.pop()
    expect(() => buildRenderedExpressionRl({ sourceStageExecution: source, output: missingDimension }))
      .toThrow(expect.objectContaining({ code: OUTCOME_QUALITY_STAGE_ERROR_CODES.INPUT_INVALID }))
    expect(() => buildRenderedExpressionRl({
      sourceStageExecution: source,
      predecessorStageExecutionId: 'wrong-candidate',
    })).toThrow(expect.objectContaining({ code: OUTCOME_QUALITY_STAGE_ERROR_CODES.PREDECESSOR_INVALID }))
    expect(() => buildRenderedExpressionRl({
      sourceStageExecution: source,
      executionIdentity: internalExecutionIdentity(),
    })).toThrow(expect.objectContaining({ code: OUTCOME_QUALITY_STAGE_ERROR_CODES.INPUT_INVALID }))
  })

  it('rejects fingerprint-consistent direct-model tampering in new stage nested shapes', async () => {
    const working = buildWorkingDraft()
    const workingRecord = {
      stageExecutionId: 'outcome_quality_stage_working_nested_tamper',
      ...clone(working),
      createdBy: ids.actor,
    }
    workingRecord.outputSnapshot.sections[0].claims[0].unknown = 'tampered'
    workingRecord.outputFingerprint = hashOutcomeQualityStageValue(workingRecord.outputSnapshot)
    refreshStageRecordFingerprints(workingRecord)
    await expect(new OutcomeQualityStageExecution(workingRecord).validate()).rejects.toBeDefined()

    const arl = buildArlReview()
    const arlRecord = {
      stageExecutionId: 'outcome_quality_stage_arl_fingerprint_tamper',
      ...clone(arl),
      createdBy: ids.actor,
    }
    arlRecord.outputSnapshot.approvedMeaning.decisionLogicFingerprint = '9'.repeat(64)
    arlRecord.outputFingerprint = hashOutcomeQualityStageValue(arlRecord.outputSnapshot)
    refreshStageRecordFingerprints(arlRecord)
    await expect(new OutcomeQualityStageExecution(arlRecord).validate()).rejects.toBeDefined()

    const arlMeaningTamper = {
      stageExecutionId: 'outcome_quality_stage_arl_meaning_tamper',
      ...clone(arl),
      createdBy: ids.actor,
    }
    arlMeaningTamper.outputSnapshot.approvedMeaning.decisionLogic = []
    arlMeaningTamper.outputSnapshot.approvedMeaning.decisionLogicFingerprint = hashOutcomeQualityStageValue([])
    arlMeaningTamper.outputSnapshot.approvedMeaning.meaningFingerprint = hashOutcomeQualityStageValue({
      workingDraftStageExecutionId: arlMeaningTamper.outputSnapshot.approvedMeaning.workingDraftStageExecutionId,
      workingDraftOutputFingerprint: arlMeaningTamper.outputSnapshot.approvedMeaning.workingDraftOutputFingerprint,
      decisionLogicFingerprint: arlMeaningTamper.outputSnapshot.approvedMeaning.decisionLogicFingerprint,
    })
    arlMeaningTamper.outputFingerprint = hashOutcomeQualityStageValue(arlMeaningTamper.outputSnapshot)
    refreshStageRecordFingerprints(arlMeaningTamper)
    await expect(new OutcomeQualityStageExecution(arlMeaningTamper).validate()).rejects.toBeDefined()
  })

  it('retains divergent storage lineage while allowing only semantic truth references', () => {
    const runtime = makeRuntime()
    runtime.framework_state.sections.section_1_customer_context = runtime.framework_state.sections.customer_context
    delete runtime.framework_state.sections.customer_context
    runtime.framework_state.sections.section_1_customer_context.accepted.runtimePath = 'framework_state.sections.section_1_customer_context'
    const plan = makePlan({}, runtime)
    const candidate = buildSuccess({ plan })
    expect(candidate.inputSnapshot.lockedTruth.acceptedSections).toEqual(expect.arrayContaining([
      expect.objectContaining({
        sectionKey: 'customer_context',
        stateSectionKey: 'section_1_customer_context',
      }),
    ]))
    const output = makeOutput(plan)
    output.sections[0].truthReferences = output.sections[0].truthReferences
      .map((reference) => reference === 'customer_context' ? 'section_1_customer_context' : reference)
    expect(() => buildSuccess({ plan, output })).toThrow(expect.objectContaining({
      code: OUTCOME_QUALITY_STAGE_ERROR_CODES.STAGE_BINDING_INVALID,
    }))
  })

  it('changes input, output and attempt fingerprints when governed semantic identity lineage changes', () => {
    const baseline = buildSuccess()
    const runtime = makeRuntime()
    runtime.framework_state.sections.customer_context.accepted.sectionKey = 'customer_context_v2'
    const changedPlan = makePlan({}, runtime)
    const changed = buildSuccess({ plan: changedPlan })
    expect(changed.inputFingerprint).not.toBe(baseline.inputFingerprint)
    expect(changed.outputFingerprint).not.toBe(baseline.outputFingerprint)
    expect(changed.attemptFingerprint).not.toBe(baseline.attemptFingerprint)
  })

  it('preserves exact marker-free stage input and fingerprint across a legacy retry', () => {
    const plan = makeLegacyPlan()
    const failed = buildFailure(OUTCOME_QUALITY_STAGE_STATUSES.FAILED, { plan })
    const retry = buildSuccess({
      plan,
      expectedLatestAttemptNumber: 1,
      predecessorStageExecutionId: 'outcome_quality_stage_legacy_failed',
      predecessorAttemptFingerprint: failed.attemptFingerprint,
    })
    expect(failed.inputSnapshot.lockedTruth).not.toHaveProperty('acceptedTruthIdentityContractVersion')
    expect(failed.inputSnapshot.lockedTruth.acceptedSections[0]).not.toHaveProperty('stateSectionKey')
    expect(retry.inputSnapshot).toEqual(failed.inputSnapshot)
    expect(retry.inputFingerprint).toBe(failed.inputFingerprint)
  })

  it('accepts the minimum valid successful candidate at the direct model boundary', async () => {
    const candidate = buildSuccess()
    const document = new OutcomeQualityStageExecution({
      stageExecutionId: 'outcome_quality_stage_model_valid',
      ...candidate,
      createdBy: ids.actor,
    })
    await expect(document.validate()).resolves.toBeUndefined()
  })

  it('binds a request-scoped stage to stable draft identities without changing legacy candidates', async () => {
    const requestId = '557d3e2e-3adb-4cb4-b71a-a4c256f2f878'
    const requestPlan = makePlan()
    requestPlan.requestId = requestId
    requestPlan.payload.requestId = requestId
    requestPlan.planFingerprint = hashOutcomeKnowledgeCompositionSemanticValue(requestPlan.payload)
    const requestBinding = {
      requestId,
      draftId: 'outcome_draft_4c8ec790-51c2-4a69-a371-9a32be91c520',
      draftIterationId: 'outcome_draft_iteration_3f856bc1-8bb8-42e7-8bca-e81037c737db',
    }
    const candidate = buildSuccess({ plan: requestPlan, requestBinding })
    expect(candidate).toEqual(expect.objectContaining(requestBinding))
    expect(candidate.inputSnapshot.requestBindingFingerprint).toBe(
      hashOutcomeQualityStageValue(requestBinding),
    )
    await expect(new OutcomeQualityStageExecution({
      stageExecutionId: 'outcome_quality_stage_request_bound',
      ...candidate,
      createdBy: ids.actor,
    }).validate()).resolves.toBeUndefined()
    expect(serializeOutcomeQualityStageExecution(candidate)).toEqual(expect.objectContaining(requestBinding))
  })

  it('accepts an exact marker-free legacy stage shape at the direct model boundary', async () => {
    const candidate = buildSuccess({ plan: makeLegacyPlan() })
    const document = new OutcomeQualityStageExecution({
      stageExecutionId: 'outcome_quality_stage_model_legacy_valid',
      ...candidate,
      createdBy: ids.actor,
    })
    await expect(document.validate()).resolves.toBeUndefined()
  })

  it.each([
    ['unknown marker', (record) => { record.inputSnapshot.lockedTruth.acceptedTruthIdentityContractVersion = 'unknown.v1' }],
    ['marked missing storage key', (record) => { delete record.inputSnapshot.lockedTruth.acceptedSections[0].stateSectionKey }],
    ['marked accepted leaf', (record) => { record.inputSnapshot.lockedTruth.acceptedSections[0].runtimePath += '.accepted' }],
    ['duplicate semantic identity', (record) => {
      record.inputSnapshot.lockedTruth.acceptedSections[1].sectionKey = record.inputSnapshot.lockedTruth.acceptedSections[0].sectionKey
    }],
    ['duplicate storage identity', (record) => {
      record.inputSnapshot.lockedTruth.acceptedSections[1].stateSectionKey = record.inputSnapshot.lockedTruth.acceptedSections[0].stateSectionKey
      record.inputSnapshot.lockedTruth.acceptedSections[1].runtimePath = record.inputSnapshot.lockedTruth.acceptedSections[0].runtimePath
    }],
    ['marked path/storage mismatch', (record) => {
      record.inputSnapshot.lockedTruth.acceptedSections[0].runtimePath = 'framework_state.sections.section_1_customer_context'
    }],
    ['legacy mixed storage key', (record) => {
      delete record.inputSnapshot.lockedTruth.acceptedTruthIdentityContractVersion
      record.inputSnapshot.lockedTruth.acceptedSections[0].stateSectionKey = 'customer_context'
    }],
  ])('rejects direct-model accepted truth identity contradiction: %s', async (_label, mutate) => {
    const candidate = buildSuccess()
    const record = { stageExecutionId: 'outcome_quality_stage_model_identity_invalid', ...candidate, createdBy: ids.actor }
    mutate(record)
    refreshStageRecordFingerprints(record)
    const document = new OutcomeQualityStageExecution(record)
    await expect(document.validate()).rejects.toBeDefined()
  })

  it.each([
    OUTCOME_QUALITY_STAGE_STATUSES.BLOCKED,
    OUTCOME_QUALITY_STAGE_STATUSES.FAILED,
  ])('accepts a valid direct-model %s shape', async (status) => {
    const candidate = buildFailure(status)
    const document = new OutcomeQualityStageExecution({
      stageExecutionId: `outcome_quality_stage_model_${status.toLowerCase()}`,
      ...candidate,
      createdBy: ids.actor,
    })
    await expect(document.validate()).resolves.toBeUndefined()
  })

  it('rejects a non-boolean retryable flag at the direct model boundary', async () => {
    const candidate = buildFailure()
    candidate.failure.retryable = 'false'
    const document = new OutcomeQualityStageExecution({
      stageExecutionId: 'outcome_quality_stage_model_retry_type',
      ...candidate,
      createdBy: ids.actor,
    })
    await expect(document.validate()).rejects.toBeDefined()
  })

  it.each([
    ['success without output', (record) => { delete record.outputSnapshot; record.outputFingerprint = '' }],
    ['success with failure', (record) => { record.failure = { failureCode: 'INVALID', safeReason: 'Invalid.', retryable: false } }],
    ['failed with output', (record) => { record.status = OUTCOME_QUALITY_STAGE_STATUSES.FAILED; record.failure = { failureCode: 'FAILED', safeReason: 'Failed.', retryable: false } }],
    ['input fingerprint mismatch', (record) => { record.inputFingerprint = '9'.repeat(64) }],
    ['output fingerprint mismatch', (record) => { record.outputFingerprint = '8'.repeat(64) }],
    ['attempt fingerprint mismatch', (record) => { record.attemptFingerprint = '7'.repeat(64) }],
    ['count mismatch', (record) => { record.contributingActivationCount += 1 }],
    ['duration mismatch', (record) => { record.durationMs += 1 }],
    ['string attempt number', (record) => { record.attemptNumber = '1' }],
    ['string stage order', (record) => { record.stageOrder = '1' }],
    ['string output order', (record) => { record.outputSnapshot.sections[0].order = '1' }],
    ['later-stage claim', (record) => { record.outputSnapshot.sections[0].analysis = 'Meaning is approved.' }],
  ])('rejects direct-model contradiction: %s', async (_label, mutate) => {
    const candidate = buildSuccess()
    const record = { stageExecutionId: 'outcome_quality_stage_model_invalid', ...candidate, createdBy: ids.actor }
    mutate(record)
    const document = new OutcomeQualityStageExecution(record)
    await expect(document.validate()).rejects.toBeDefined()
  })

  it.each([
    ['approved-meaning disposition', 'The approved meaning is complete.'],
    ['current meaning approval', 'Meaning is approved.'],
    ['multiline meaning approval', 'Meaning\nis approved.'],
    ['meaning approval record', 'This records approval of the meaning.'],
    ['final candidate disposition', 'The final candidate is ready.'],
    ['final asset publication', 'The final asset has been published.'],
    ['later quality stage', 'Working Draft is complete.'],
    ['out-of-scope delivery', 'The presentation is ready.'],
  ])('rejects a fingerprint-consistent direct-model %s claim', async (_label, claim) => {
    const candidate = buildSuccess()
    candidate.outputSnapshot.sections[0].analysis = claim
    candidate.outputFingerprint = hashOutcomeQualityStageValue(candidate.outputSnapshot)
    refreshStageRecordFingerprints(candidate)
    const document = new OutcomeQualityStageExecution({
      stageExecutionId: 'outcome_quality_stage_model_prohibited_claim',
      ...candidate,
      createdBy: ids.actor,
    })
    await expect(document.validate()).rejects.toBeDefined()
  })

  it.each([
    ['input', (record) => { record.inputSnapshot.prompt = 'unsafe' }],
    ['output', (record) => { record.outputSnapshot.sections[0].providerContext = 'unsafe' }],
    ['failure', (record) => { record.status = OUTCOME_QUALITY_STAGE_STATUSES.FAILED; delete record.outputSnapshot; record.outputFingerprint = ''; record.failure = { failureCode: 'FAILED', safeReason: 'Failed.', retryable: false, unexpected: true } }],
    ['execution identity', (record) => { record.executionIdentity.unexpected = true }],
  ])('rejects direct-model unknown nested key in %s', async (_label, mutate) => {
    const candidate = buildSuccess()
    const record = { stageExecutionId: 'outcome_quality_stage_model_unknown', ...candidate, createdBy: ids.actor }
    mutate(record)
    const document = new OutcomeQualityStageExecution(record)
    await expect(document.validate()).rejects.toBeDefined()
  })

  it('keeps undefined/omitted KCP properties persistence-equivalent', () => {
    const plan = makePlan()
    plan.payload.resolution.dependencyGraph.versionConstraint = undefined
    expect(() => assertOutcomeKnowledgeCompositionPlanIntegrity(plan)).not.toThrow()
    delete plan.payload.resolution.dependencyGraph.versionConstraint
    expect(() => assertOutcomeKnowledgeCompositionPlanIntegrity(plan)).not.toThrow()
  })

  it.each([
    ['unknown output key', (plan, output) => { output.unknown = true }],
    ['forbidden prompt field', (plan, output) => { output.sections[0].prompt = 'hidden' }],
    ['missing truth coverage', (plan, output) => { output.sections[0].truthReferences.pop() }],
    ['missing activation coverage', (plan, output) => { output.sections[0].contributingActivationIds.pop() }],
    ['duplicate truth reference', (plan, output) => { output.sections[0].truthReferences.push(output.sections[0].truthReferences[0]) }],
    ['additional truth reference', (plan, output) => { output.sections[0].truthReferences.push('not-accepted') }],
    ['duplicate activation reference', (plan, output) => { output.sections[0].contributingActivationIds.push(output.sections[0].contributingActivationIds[0]) }],
    ['additional activation reference', (plan, output) => { output.sections[0].contributingActivationIds.push('not-assigned') }],
    ['concealed visible gap', (plan, output) => { output.visibleGaps.pop() }],
    ['duplicate section key', (plan, output) => { output.sections.push({ ...clone(output.sections[0]), order: 2 }) }],
    ['later-stage claim', (plan, output) => { output.sections[0].analysis = 'The approved meaning is complete.' }],
    ['overlong title', (plan, output) => { output.title = 'x'.repeat(256) }],
    ['overlong analysis', (plan, output) => { output.sections[0].analysis = 'x'.repeat(12001) }],
    ['overlong array', (plan, output) => { output.sections[0].recommendations = Array(21).fill('bounded') }],
  ])('rejects %s', (_label, mutate) => {
    const plan = makePlan()
    const output = makeOutput(plan)
    mutate(plan, output)
    expect(() => buildSuccess({ plan, output })).toThrow(expect.objectContaining({
      code: expect.stringMatching(/^OUTCOME_QUALITY_STAGE_/),
    }))
  })

  it.each([
    'Meaning is approved.',
    'This records approval of the meaning.',
    'The final disposition is complete.',
    'The Working Draft has been completed.',
    'The Outcome Narrative Plan is ready.',
    'Output shaping was completed.',
    'Rendered-expression review is approved.',
    'Publication has been completed.',
    'The presentation is ready.',
    'The infographic was completed.',
    'The final asset has been published.',
  ])('rejects later-stage disposition wording: %s', (claim) => {
    const plan = makePlan()
    const output = makeOutput(plan)
    output.sections[0].analysis = claim
    expect(() => buildSuccess({ plan, output })).toThrow(expect.objectContaining({
      code: OUTCOME_QUALITY_STAGE_ERROR_CODES.INPUT_INVALID,
    }))
  })

  it.each([
    ['pending approval', 'Meaning still requires ARL approval.'],
    ['explicit negation', 'This framework is not approved meaning.'],
    ['governed sequencing', 'Output shaping occurs only after ARL-approved meaning.'],
    ['accepted source', 'The approved source policy remains bounded evidence.'],
    ['historical source approval', 'The board approved the source policy in 2024.'],
  ])('permits %s language at the service and direct-model boundaries', async (_label, analysis) => {
    const plan = makePlan()
    const output = makeOutput(plan)
    output.sections[0].analysis = analysis
    const candidate = buildSuccess({ plan, output })
    const document = new OutcomeQualityStageExecution({
      stageExecutionId: 'outcome_quality_stage_model_allowed_claim_context',
      ...candidate,
      createdBy: ids.actor,
    })
    await expect(document.validate()).resolves.toBeUndefined()
  })

  it('accepts exact text/array boundaries and rejects boundary overflow', () => {
    const plan = makePlan()
    const output = makeOutput(plan)
    output.title = 'x'.repeat(255)
    output.sections[0].analysis = 'x'.repeat(12000)
    output.sections[0].recommendations = Array(20).fill('x'.repeat(2000))
    expect(() => buildSuccess({ plan, output })).not.toThrow()
    output.sections[0].recommendations[19] = 'x'.repeat(2001)
    expect(() => buildSuccess({ plan, output })).toThrow(expect.objectContaining({ code: OUTCOME_QUALITY_STAGE_ERROR_CODES.INPUT_INVALID }))
  })

  it.each([
    ['output title', 255, (output, value) => { output.title = value }],
    ['section key', 140, (output, value) => { output.sections[0].sectionKey = `a${value.slice(1, -1)}a` }],
    ['section title', 255, (output, value) => { output.sections[0].title = value }],
    ['section analysis', 12000, (output, value) => { output.sections[0].analysis = value }],
    ['section qualification', 2000, (output, value) => { output.sections[0].qualification = value }],
    ['decision summary', 4000, (output, value) => { output.decisionUsefulness.summary = value }],
    ['recommended next step', 2000, (output, value) => { output.decisionUsefulness.recommendedNextStep = value }],
  ])('enforces boundary minus one, boundary and overflow for %s', (_label, max, mutate) => {
    for (const length of [max - 1, max]) {
      const plan = makePlan()
      const output = makeOutput(plan)
      mutate(output, 'x'.repeat(length))
      expect(() => buildSuccess({ plan, output })).not.toThrow()
    }
    const plan = makePlan()
    const output = makeOutput(plan)
    mutate(output, 'x'.repeat(max + 1))
    expect(() => buildSuccess({ plan, output })).toThrow(expect.objectContaining({
      code: OUTCOME_QUALITY_STAGE_ERROR_CODES.INPUT_INVALID,
    }))
  })

  it.each([
    ['implications', (output, value) => { output.sections[0].implications = value }],
    ['recommendations', (output, value) => { output.sections[0].recommendations = value }],
    ['section assumptions', (output, value) => { output.sections[0].assumptions = value }],
    ['section gaps', (output, value) => { output.sections[0].gaps = value }],
    ['decision priorities', (output, value) => { output.decisionUsefulness.priorities = value }],
    ['material risks', (output, value) => { output.decisionUsefulness.materialRisks = value }],
    ['output assumptions', (output, value) => { output.assumptions = value }],
  ])('enforces item and array boundaries for %s', (_label, mutate) => {
    for (const count of [19, 20]) {
      const plan = makePlan()
      const output = makeOutput(plan)
      mutate(output, Array(count).fill('x'.repeat(2000)))
      expect(() => buildSuccess({ plan, output })).not.toThrow()
    }
    const overCountPlan = makePlan()
    const overCountOutput = makeOutput(overCountPlan)
    mutate(overCountOutput, Array(21).fill('x'))
    expect(() => buildSuccess({ plan: overCountPlan, output: overCountOutput })).toThrow(expect.objectContaining({
      code: OUTCOME_QUALITY_STAGE_ERROR_CODES.INPUT_INVALID,
    }))
    const overItemPlan = makePlan()
    const overItemOutput = makeOutput(overItemPlan)
    mutate(overItemOutput, ['x'.repeat(2001)])
    expect(() => buildSuccess({ plan: overItemPlan, output: overItemOutput })).toThrow(expect.objectContaining({
      code: OUTCOME_QUALITY_STAGE_ERROR_CODES.INPUT_INVALID,
    }))
  })

  it('enforces visible-gap item and array boundaries from the KCP', () => {
    for (const length of [1999, 2000]) {
      const plan = makePlan({ unresolvedGaps: ['x'.repeat(length)] })
      expect(() => buildSuccess({ plan, output: makeOutput(plan) })).not.toThrow()
    }
    const overItemPlan = makePlan({ unresolvedGaps: ['x'.repeat(2001)] })
    expect(() => buildSuccess({ plan: overItemPlan, output: makeOutput(overItemPlan) }))
      .toThrow(expect.objectContaining({ code: OUTCOME_QUALITY_STAGE_ERROR_CODES.INPUT_INVALID }))
    const overCountPlan = makePlan({ unresolvedGaps: Array.from({ length: 51 }, (_, index) => `gap-${index}`) })
    expect(() => buildSuccess({ plan: overCountPlan, output: makeOutput(overCountPlan) }))
      .toThrow(expect.objectContaining({ code: OUTCOME_QUALITY_STAGE_ERROR_CODES.INPUT_INVALID }))
  })

  it.each([
    ['execution mode', 80, (identity, value) => { identity.executionMode = value }],
    ['provider key', 140, (identity, value) => { identity.providerKey = value }],
    ['model', 160, (identity, value) => { identity.model = value }],
    ['GRR execution id', 180, (identity, value) => { identity.grrExecutionId = value }],
    ['GRR artefact id', 180, (identity, value) => { identity.grrRuntimeArtifactId = value }],
    ['runtime version', 80, (identity, value) => { identity.runtimeVersion = value }],
  ])('enforces execution-identity boundary minus one, boundary and overflow for %s', (_label, max, mutate) => {
    for (const length of [max - 1, max]) {
      const identity = executionIdentity()
      mutate(identity, 'x'.repeat(length))
      expect(() => buildSuccess({ executionIdentity: identity })).not.toThrow()
    }
    const identity = executionIdentity()
    mutate(identity, 'x'.repeat(max + 1))
    expect(() => buildSuccess({ executionIdentity: identity })).toThrow(expect.objectContaining({
      code: OUTCOME_QUALITY_STAGE_ERROR_CODES.INPUT_INVALID,
    }))
  })

  it('accepts only recognized provider configuration versions', () => {
    expect(OUTCOME_FRAMEWORK_GUIDANCE_PROVIDER_CONFIG_VERSION)
      .toBe(OUTCOME_FRAMEWORK_GUIDANCE_PROVIDER_CONFIG_VERSIONS.OPENAI_RESPONSES_V8_SINGLE_LINE_TEXT)
    Object.values(OUTCOME_FRAMEWORK_GUIDANCE_PROVIDER_CONFIG_VERSIONS).forEach((version) => {
      expect(() => buildSuccess({
        executionIdentity: executionIdentity({ providerConfigurationVersion: version }),
      })).not.toThrow()
    })
    expect(() => buildSuccess({
      executionIdentity: executionIdentity({ providerConfigurationVersion: 'OUTCOME_FRAMEWORK_GUIDANCE_UNKNOWN' }),
    })).toThrow(expect.objectContaining({ code: OUTCOME_QUALITY_STAGE_ERROR_CODES.INPUT_INVALID }))
  })

  it('accepts provider configuration identity only for its owning quality stage', async () => {
    expect(OUTCOME_WORKING_DRAFT_PROVIDER_CONFIG_VERSION)
      .toBe(OUTCOME_WORKING_DRAFT_PROVIDER_CONFIG_VERSIONS.OPENAI_RESPONSES_V51_DESCRIPTIVE_DECISION_CONTEXT)
    const workingIdentity = executionIdentity({
      providerConfigurationVersion: OUTCOME_WORKING_DRAFT_PROVIDER_CONFIG_VERSION,
    })
    const working = buildWorkingDraft({ executionIdentity: workingIdentity })
    await expect(new OutcomeQualityStageExecution({
      stageExecutionId: 'outcome_quality_stage_working_provider_identity',
      ...working,
      createdBy: ids.actor,
    }).validate()).resolves.toBeUndefined()
    expect(() => buildSuccess({ executionIdentity: workingIdentity }))
      .toThrow(expect.objectContaining({ code: OUTCOME_QUALITY_STAGE_ERROR_CODES.INPUT_INVALID }))
    expect(() => buildWorkingDraft({ executionIdentity: executionIdentity() }))
      .toThrow(expect.objectContaining({ code: OUTCOME_QUALITY_STAGE_ERROR_CODES.INPUT_INVALID }))
    expect(() => buildWorkingDraft({ executionIdentity: internalExecutionIdentity() }))
      .toThrow(expect.objectContaining({ code: OUTCOME_QUALITY_STAGE_ERROR_CODES.INPUT_INVALID }))
  })

  it('includes provider configuration identity in attempt fingerprints and serialization', () => {
    const v1 = buildSuccess({
      executionIdentity: executionIdentity({
        providerConfigurationVersion:
          OUTCOME_FRAMEWORK_GUIDANCE_PROVIDER_CONFIG_VERSIONS.OPENAI_RESPONSES_V1,
      }),
    })
    const active = buildSuccess()
    expect(v1.attemptFingerprint).not.toBe(active.attemptFingerprint)
    expect(serializeOutcomeQualityStageExecution({
      _id: ids.stage,
      createdBy: ids.actor,
      createdAt: new Date('2026-08-03T09:00:02.000Z'),
      stageExecutionId: 'outcome_quality_stage_serialized',
      ...active,
    }).executionIdentity.providerConfigurationVersion)
      .toBe(OUTCOME_FRAMEWORK_GUIDANCE_PROVIDER_CONFIG_VERSION)
  })

  it.each([
    ['failure code', 140, (failure, value) => { failure.failureCode = value }],
    ['safe reason', 500, (failure, value) => { failure.safeReason = value }],
  ])('enforces failure boundary minus one, boundary and overflow for %s', (_label, max, mutate) => {
    for (const length of [max - 1, max]) {
      const failure = { failureCode: 'FAILED', safeReason: 'Failed.', retryable: false }
      mutate(failure, 'x'.repeat(length))
      expect(() => buildFailure(OUTCOME_QUALITY_STAGE_STATUSES.FAILED, { failure })).not.toThrow()
    }
    const failure = { failureCode: 'FAILED', safeReason: 'Failed.', retryable: false }
    mutate(failure, 'x'.repeat(max + 1))
    expect(() => buildFailure(OUTCOME_QUALITY_STAGE_STATUSES.FAILED, { failure })).toThrow(expect.objectContaining({
      code: OUTCOME_QUALITY_STAGE_ERROR_CODES.INPUT_INVALID,
    }))
  })

  it('accepts all optional output arrays at their zero boundary', () => {
    const plan = makePlan()
    const output = makeOutput(plan)
    output.sections[0].recommendations = []
    output.sections[0].assumptions = []
    output.sections[0].gaps = []
    output.decisionUsefulness.materialRisks = []
    output.assumptions = []
    expect(() => buildSuccess({ plan, output })).not.toThrow()
  })

  it.each([
    'executionMode',
    'providerKey',
    'providerConfigurationVersion',
    'model',
    'grrExecutionId',
    'grrRuntimeArtifactId',
    'runtimeVersion',
  ])
  ('rejects empty required successful execution identity field %s', (field) => {
    const identity = executionIdentity()
    identity[field] = ''
    expect(() => buildSuccess({ executionIdentity: identity })).toThrow(expect.objectContaining({
      code: OUTCOME_QUALITY_STAGE_ERROR_CODES.INPUT_INVALID,
    }))
  })

  it.each(['failureCode', 'safeReason'])('rejects empty required failure field %s', (field) => {
    const failure = { failureCode: 'FAILED', safeReason: 'Failed.', retryable: false }
    failure[field] = ''
    expect(() => buildFailure(OUTCOME_QUALITY_STAGE_STATUSES.FAILED, { failure })).toThrow(expect.objectContaining({
      code: OUTCOME_QUALITY_STAGE_ERROR_CODES.INPUT_INVALID,
    }))
  })

  it.each([
    ['empty required title', (output) => { output.title = '' }],
    ['empty required analysis', (output) => { output.sections[0].analysis = '' }],
    ['empty required implication list', (output) => { output.sections[0].implications = [] }],
    ['empty decision summary', (output) => { output.decisionUsefulness.summary = '' }],
    ['empty priority list', (output) => { output.decisionUsefulness.priorities = [] }],
    ['empty recommended next step', (output) => { output.decisionUsefulness.recommendedNextStep = '' }],
    ['overlong qualification', (output) => { output.sections[0].qualification = 'x'.repeat(2001) }],
    ['overlong assumption', (output) => { output.assumptions = ['x'.repeat(2001)] }],
    ['too many sections', (output) => { output.sections = Array.from({ length: 21 }, (_, index) => ({ ...clone(output.sections[0]), order: index + 1, sectionKey: `section-${index}` })) }],
    ['unknown decision key', (output) => { output.decisionUsefulness.unknown = 'x' }],
  ])('rejects field boundary violation: %s', (_label, mutate) => {
    const plan = makePlan()
    const output = makeOutput(plan)
    mutate(output)
    expect(() => buildSuccess({ plan, output })).toThrow(expect.objectContaining({
      code: OUTCOME_QUALITY_STAGE_ERROR_CODES.INPUT_INVALID,
    }))
  })

  it('rejects non-finite, reversed and over-one-day timing', () => {
    expect(() => buildSuccess({ startedAt: 'not-a-date' })).toThrow(expect.objectContaining({ code: OUTCOME_QUALITY_STAGE_ERROR_CODES.INPUT_INVALID }))
    expect(() => buildSuccess({ completedAt: '2026-08-03T08:59:59.000Z' })).toThrow(expect.objectContaining({ code: OUTCOME_QUALITY_STAGE_ERROR_CODES.INPUT_INVALID }))
    expect(() => buildSuccess({ completedAt: '2026-08-04T09:00:00.001Z' })).toThrow(expect.objectContaining({ code: OUTCOME_QUALITY_STAGE_ERROR_CODES.INPUT_INVALID }))
  })

  it('builds mutually exclusive blocked/failed attempts with no output fingerprint', () => {
    const plan = makePlan()
    const failed = buildOutcomeQualityStageExecutionCandidate({
      plan,
      runtimeInstanceId: ids.runtime,
      expectedPlanFingerprint: plan.planFingerprint,
      stageKey: OUTCOME_QUALITY_STAGES.FRAMEWORK_GUIDANCE,
      expectedLatestAttemptNumber: 0,
      status: OUTCOME_QUALITY_STAGE_STATUSES.FAILED,
      failure: { failureCode: 'PROVIDER_UNAVAILABLE', safeReason: 'The governed provider was unavailable.', retryable: true },
      executionIdentity: executionIdentity({ providerKey: '', model: '', grrExecutionId: '', grrRuntimeArtifactId: '' }),
      startedAt: '2026-08-03T09:00:00.000Z',
      completedAt: '2026-08-03T09:00:00.250Z',
    })
    expect(failed.outputFingerprint).toBe('')
    expect(failed).not.toHaveProperty('outputSnapshot')
    expect(failed.failure).toMatchObject({ retryable: true })
    expect(() => buildSuccess({ failure: { failureCode: 'X', safeReason: 'x', retryable: false } }))
      .toThrow(expect.objectContaining({ code: OUTCOME_QUALITY_STAGE_ERROR_CODES.INPUT_INVALID }))
    expect(() => buildOutcomeQualityStageExecutionCandidate({
      plan,
      runtimeInstanceId: ids.runtime,
      expectedPlanFingerprint: plan.planFingerprint,
      stageKey: OUTCOME_QUALITY_STAGES.FRAMEWORK_GUIDANCE,
      status: OUTCOME_QUALITY_STAGE_STATUSES.BLOCKED,
      output: makeOutput(plan),
      failure: { failureCode: 'BLOCKED', safeReason: 'Blocked.', retryable: false },
      executionIdentity: executionIdentity({ providerKey: '', model: '', grrExecutionId: '', grrRuntimeArtifactId: '' }),
      startedAt: '2026-08-03T09:00:00.000Z',
      completedAt: '2026-08-03T09:00:00.250Z',
    })).toThrow(expect.objectContaining({ code: OUTCOME_QUALITY_STAGE_ERROR_CODES.INPUT_INVALID }))
  })

  it('rejects unsafe execution/failure shapes and their bounds', () => {
    const plan = makePlan()
    expect(() => buildSuccess({ executionIdentity: { ...executionIdentity(), unexpected: true } }))
      .toThrow(expect.objectContaining({ code: OUTCOME_QUALITY_STAGE_ERROR_CODES.INPUT_INVALID }))
    expect(() => buildOutcomeQualityStageExecutionCandidate({
      plan,
      runtimeInstanceId: ids.runtime,
      expectedPlanFingerprint: plan.planFingerprint,
      stageKey: OUTCOME_QUALITY_STAGES.FRAMEWORK_GUIDANCE,
      status: OUTCOME_QUALITY_STAGE_STATUSES.FAILED,
      failure: { failureCode: 'FAILED', safeReason: 'x'.repeat(501), retryable: true },
      executionIdentity: executionIdentity({ providerKey: '', model: '', grrExecutionId: '', grrRuntimeArtifactId: '' }),
      startedAt: '2026-08-03T09:00:00.000Z',
      completedAt: '2026-08-03T09:00:00.250Z',
    })).toThrow(expect.objectContaining({ code: OUTCOME_QUALITY_STAGE_ERROR_CODES.INPUT_INVALID }))
    expect(() => buildOutcomeQualityStageExecutionCandidate({
      plan,
      runtimeInstanceId: ids.runtime,
      expectedPlanFingerprint: plan.planFingerprint,
      stageKey: OUTCOME_QUALITY_STAGES.FRAMEWORK_GUIDANCE,
      status: OUTCOME_QUALITY_STAGE_STATUSES.FAILED,
      failure: { failureCode: 'FAILED', safeReason: 'Failed.', retryable: 'false' },
      executionIdentity: executionIdentity({ providerKey: '', model: '', grrExecutionId: '', grrRuntimeArtifactId: '' }),
      startedAt: '2026-08-03T09:00:00.000Z',
      completedAt: '2026-08-03T09:00:00.250Z',
    })).toThrow(expect.objectContaining({ code: OUTCOME_QUALITY_STAGE_ERROR_CODES.INPUT_INVALID }))
    expect(() => buildSuccess({ expectedLatestAttemptNumber: '0' }))
      .toThrow(expect.objectContaining({ code: OUTCOME_QUALITY_STAGE_ERROR_CODES.INPUT_INVALID }))
    const output = makeOutput(plan)
    output.sections[0].order = '1'
    expect(() => buildSuccess({ plan, output })).toThrow(expect.objectContaining({ code: OUTCOME_QUALITY_STAGE_ERROR_CODES.INPUT_INVALID }))
  })

  it.each([
    ['plan fingerprint input', (plan) => { plan.payload.consumerIntent.consumer = 'Tampered QA' }],
    ['resolution fingerprint mirror', (plan) => { plan.resolutionFingerprint = '1'.repeat(64) }],
    ['context fingerprint mirror', (plan) => { plan.contextFingerprint = '2'.repeat(64) }],
    ['runtime scope mirror', (plan) => { plan.runtimeInstanceKey = 'tampered' }],
    ['tenant scope mirror', (plan) => { plan.tenantId = new mongoose.Types.ObjectId() }],
    ['customer scope mirror', (plan) => { plan.customerId = new mongoose.Types.ObjectId() }],
    ['publish snapshot mirror', (plan) => { plan.publishSnapshotId = 'tampered' }],
    ['lock snapshot mirror', (plan) => { plan.lockSnapshotId = 'tampered' }],
    ['replay anchor mirror', (plan) => { plan.replayAnchorId = 'tampered' }],
    ['dependency snapshot mirror', (plan) => { plan.dependencySnapshotId = 'tampered' }],
    ['pack count mirror', (plan) => { plan.selectedPackCount += 1 }],
    ['selected pack activation', (plan) => { plan.payload.resolution.selectedPacks[0].activationId = 'tampered' }],
    ['selected pack id', (plan) => { plan.payload.resolution.selectedPacks[0].packId = 'tampered' }],
    ['selected pack version', (plan) => { plan.payload.resolution.selectedPacks[0].versionId = 'tampered' }],
    ['selected pack content hash', (plan) => { plan.payload.resolution.selectedPacks[0].contentHash = `sha256:${'9'.repeat(64)}` }],
    ['selected pack stage role', (plan) => { plan.payload.resolution.selectedPacks[0].stageAssignments = [] }],
    ['considered pack identity', (plan) => { plan.payload.resolution.consideredPacks[0].activationId = 'tampered' }],
    ['gap count mirror', (plan) => { plan.gapCount += 1 }],
    ['optional gap count mirror', (plan) => { plan.payload.optionalGapCount += 1 }],
    ['stage plan order', (plan) => { plan.payload.stagePlan[0].order = 2 }],
    ['stage plan assignment', (plan) => { plan.payload.stagePlan[0].assignedActivationIds.pop() }],
    ['accepted truth hash', (plan) => { plan.payload.lockedTruth.acceptedSections[0].truthHash = `sha256:${'9'.repeat(64)}` }],
  ])('fails closed on KCP tamper: %s', (_label, mutate) => {
    const plan = makePlan()
    mutate(plan)
    expect(() => assertOutcomeKnowledgeCompositionPlanIntegrity(plan)).toThrow()
    expect(() => buildSuccess({ plan })).toThrow(expect.objectContaining({ code: OUTCOME_QUALITY_STAGE_ERROR_CODES.KCP_INVALID }))
  })

  it('rejects unsupported stage and invalid predecessor shape', () => {
    expect(() => buildSuccess({ stageKey: OUTCOME_QUALITY_STAGES.CANDIDATE_DISPOSITION }))
      .toThrow(expect.objectContaining({ code: OUTCOME_QUALITY_STAGE_ERROR_CODES.STAGE_NOT_SUPPORTED }))
    expect(() => buildSuccess({ expectedLatestAttemptNumber: 1 }))
      .toThrow(expect.objectContaining({ code: OUTCOME_QUALITY_STAGE_ERROR_CODES.PREDECESSOR_INVALID }))
  })

  it('defines only the two approved unique indexes', () => {
    expect(OutcomeQualityStageExecution.schema.indexes()).toEqual(expect.arrayContaining([
      [{ stageExecutionId: 1 }, expect.objectContaining({ unique: true, name: 'uniq_outcome_quality_stage_execution_id' })],
      [{ runtimeInstanceId: 1, planId: 1, stageKey: 1, attemptNumber: 1 }, expect.objectContaining({ unique: true, name: 'uniq_outcome_quality_stage_attempt' })],
    ]))
    expect(OutcomeQualityStageExecution.schema.indexes()).toHaveLength(2)
  })

  it.each([
    ['updateOne', [{ stageExecutionId: 'qa' }, { $set: { status: 'FAILED' } }]],
    ['updateMany', [{ stageExecutionId: 'qa' }, { $set: { status: 'FAILED' } }]],
    ['findOneAndUpdate', [{ stageExecutionId: 'qa' }, { $set: { status: 'FAILED' } }]],
    ['replaceOne', [{ stageExecutionId: 'qa' }, { stageExecutionId: 'replacement' }]],
    ['findOneAndReplace', [{ stageExecutionId: 'qa' }, { stageExecutionId: 'replacement' }]],
    ['deleteOne', [{ stageExecutionId: 'qa' }]],
    ['deleteMany', [{ stageExecutionId: 'qa' }]],
    ['findOneAndDelete', [{ stageExecutionId: 'qa' }]],
  ])('rejects append-only mutation operation %s', async (operation, args) => {
    const query = OutcomeQualityStageExecution[operation](...args)
    await expect(query.exec()).rejects.toMatchObject({ code: OUTCOME_QUALITY_STAGE_ERROR_CODES.IMMUTABLE })
  })

  it('persists one successful attempt and an exact content-safe audit in one session', async () => {
    const fixture = makePersistenceDeps()
    const candidate = buildSuccess({ plan: fixture.plan })
    const result = await createOutcomeQualityStageExecution({
      ...createArgs(fixture.plan, candidate),
      deps: fixture.deps,
    })
    expect(result.idempotent).toBe(false)
    expect(fixture.saved).toHaveLength(1)
    expect(fixture.saved[0].save).toHaveBeenCalledWith({ session: fixture.session })
    expect(fixture.saved).toHaveLength(1)
    expect(fixture.committedAudits).toHaveLength(1)
    expect(fixture.audit.log).toHaveBeenCalledTimes(1)
    const [auditPayload, auditOptions] = fixture.audit.log.mock.calls[0]
    expect(Object.keys(auditPayload.diff).sort()).toEqual([
      'assignedActivationCount',
      'attemptNumber',
      'contributingActivationCount',
      'durationMs',
      'failureCode',
      'inputFingerprint',
      'outputFingerprint',
      'planFingerprint',
      'planId',
      'planVersion',
      'predecessorStageExecutionId',
      'providerConfigurationVersion',
      'qualityRunId',
      'retryable',
      'stageExecutionId',
      'stageKey',
      'stageOrder',
      'status',
      'truthReferenceCount',
    ])
    expect(JSON.stringify(auditPayload.diff)).not.toMatch(/analysis|recommendation|prompt|content|truthHash/i)
    expect(auditPayload.diff.providerConfigurationVersion)
      .toBe(OUTCOME_FRAMEWORK_GUIDANCE_PROVIDER_CONFIG_VERSION)
    expect(auditOptions).toEqual({ session: fixture.session, throwOnError: true })
  })

  it('rejects a request-bound attempt without its evidence contract inside the transaction', async () => {
    const requestId = '557d3e2e-3adb-4cb4-b71a-a4c256f2f878'
    const plan = makePlan()
    plan.requestId = requestId
    plan.payload.requestId = requestId
    plan.planFingerprint = hashOutcomeKnowledgeCompositionSemanticValue(plan.payload)
    const requestBinding = {
      requestId,
      draftId: 'outcome_draft_4c8ec790-51c2-4a69-a371-9a32be91c520',
      draftIterationId: 'outcome_draft_iteration_3f856bc1-8bb8-42e7-8bca-e81037c737db',
    }
    const fixture = makePersistenceDeps({ plan })
    const candidate = buildSuccess({ plan, requestBinding })
    await expect(createOutcomeQualityStageExecution({
      ...createArgs(plan, candidate),
      requestBinding,
      deps: fixture.deps,
    })).rejects.toMatchObject({ code: 'EVIDENCE_TO_MEANING_CLARIFICATION_REQUIRED',
      details: { reason: 'CONTRACT_REQUIRED_RE_RESOLVE_REQUEST' } })
    expect(fixture.saved).toHaveLength(0)
    expect(fixture.deps.OutcomeKnowledgeCompositionPlan.findOne).toHaveBeenCalledWith(
      expect.objectContaining({ runtimeInstanceId: ids.runtime, requestId }),
    )
    expect(fixture.deps.OutcomeQualityStageExecution.findOne).not.toHaveBeenCalled()
    expect(fixture.audit.log).not.toHaveBeenCalled()
  })

  it('persists a first Working Draft only from the exact successful Framework Guidance source', async () => {
    const plan = makePlan()
    const sourceStage = makeFrameworkGuidanceSource(plan)
    const fixture = makePersistenceDeps({ plan, sourceStage })
    const output = makeWorkingDraftOutput(plan, sourceStage)
    const candidate = buildWorkingDraft({ plan, sourceStageExecution: sourceStage, output })
    const result = await createOutcomeQualityStageExecution({
      planRecordId: ids.plan,
      runtimeInstanceId: ids.runtime,
      expectedPlanFingerprint: plan.planFingerprint,
      stageKey: OUTCOME_QUALITY_STAGES.WORKING_DRAFT,
      expectedLatestAttemptNumber: 0,
      predecessorStageExecutionId: sourceStage.stageExecutionId,
      predecessorAttemptFingerprint: sourceStage.attemptFingerprint,
      status: OUTCOME_QUALITY_STAGE_STATUSES.SUCCEEDED,
      output,
      executionIdentity: workingDraftExecutionIdentity(),
      startedAt: '2026-08-03T09:01:00.000Z',
      completedAt: '2026-08-03T09:01:00.500Z',
      expectedAttemptFingerprint: candidate.attemptFingerprint,
      actorUserId: ids.actor,
      deps: fixture.deps,
    })
    expect(result.idempotent).toBe(false)
    expect(fixture.saved).toHaveLength(1)
    expect(fixture.saved[0].inputSnapshot.sourceStage.stageExecutionId).toBe(sourceStage.stageExecutionId)
    expect(fixture.audit.log).toHaveBeenCalledTimes(1)
    expect(JSON.stringify(fixture.audit.log.mock.calls[0][0].diff))
      .not.toMatch(/statement|meaningSummary|decisionLogic|content|claims|findings/i)
  })

  it('fails closed when the successful source stage drifts inside the transaction', async () => {
    const plan = makePlan()
    const sourceStage = makeFrameworkGuidanceSource(plan)
    const transactionSourceStage = {
      ...clone(sourceStage),
      outputFingerprint: '9'.repeat(64),
    }
    const fixture = makePersistenceDeps({ plan, sourceStage, transactionSourceStage })
    const output = makeWorkingDraftOutput(plan, sourceStage)
    const candidate = buildWorkingDraft({ plan, sourceStageExecution: sourceStage, output })
    await expect(createOutcomeQualityStageExecution({
      planRecordId: ids.plan,
      runtimeInstanceId: ids.runtime,
      expectedPlanFingerprint: plan.planFingerprint,
      stageKey: OUTCOME_QUALITY_STAGES.WORKING_DRAFT,
      expectedLatestAttemptNumber: 0,
      predecessorStageExecutionId: sourceStage.stageExecutionId,
      predecessorAttemptFingerprint: sourceStage.attemptFingerprint,
      status: OUTCOME_QUALITY_STAGE_STATUSES.SUCCEEDED,
      output,
      executionIdentity: workingDraftExecutionIdentity(),
      startedAt: '2026-08-03T09:01:00.000Z',
      completedAt: '2026-08-03T09:01:00.500Z',
      expectedAttemptFingerprint: candidate.attemptFingerprint,
      actorUserId: ids.actor,
      deps: fixture.deps,
    })).rejects.toMatchObject({ code: OUTCOME_QUALITY_STAGE_ERROR_CODES.PREDECESSOR_INVALID })
    expect(fixture.saved).toHaveLength(0)
    expect(fixture.committedAudits).toHaveLength(0)
  })

  it('persists ARL approved meaning without persisting review prose in the audit diff', async () => {
    const plan = makePlan()
    const sourceStage = makeWorkingDraftSource(plan)
    const fixture = makePersistenceDeps({ plan, sourceStage })
    const output = makeArlOutput(plan, sourceStage)
    const candidate = buildArlReview({ plan, sourceStageExecution: sourceStage, output })
    const result = await createOutcomeQualityStageExecution({
      planRecordId: ids.plan,
      runtimeInstanceId: ids.runtime,
      expectedPlanFingerprint: plan.planFingerprint,
      stageKey: OUTCOME_QUALITY_STAGES.ARL_MEANING_REVIEW,
      expectedLatestAttemptNumber: 0,
      predecessorStageExecutionId: sourceStage.stageExecutionId,
      predecessorAttemptFingerprint: sourceStage.attemptFingerprint,
      status: OUTCOME_QUALITY_STAGE_STATUSES.SUCCEEDED,
      output,
      executionIdentity: internalExecutionIdentity(),
      startedAt: '2026-08-03T09:02:00.000Z',
      completedAt: '2026-08-03T09:02:00.500Z',
      expectedAttemptFingerprint: candidate.attemptFingerprint,
      actorUserId: ids.actor,
      deps: fixture.deps,
    })
    expect(result.execution.outputSnapshot.approvedMeaning.state).toBe('APPROVED')
    expect(fixture.saved).toHaveLength(1)
    expect(fixture.audit.log).toHaveBeenCalledTimes(1)
    expect(JSON.stringify(fixture.audit.log.mock.calls[0][0].diff))
      .not.toMatch(/meaningSummary|decisionLogic|finding|statement|content/i)
  })

  it.each([
    ['superseded plan', () => {
      const plan = makePlan()
      const latestPlan = { ...clone(plan), _id: new mongoose.Types.ObjectId(), planId: 'outcome_kcp_qa_v2', planVersion: 2 }
      return makePersistenceDeps({ plan, latestPlan })
    }],
    ['runtime updated', () => {
      const runtime = makeRuntime()
      runtime.updatedAt = new Date('2026-08-03T09:30:00.000Z')
      return makePersistenceDeps({ runtime })
    }],
    ['publish snapshot drift', () => {
      const runtime = makeRuntime()
      runtime.framework_state.lock.publish.snapshotHash = '9'.repeat(64)
      return makePersistenceDeps({ runtime })
    }],
    ['lock snapshot drift', () => {
      const runtime = makeRuntime()
      runtime.framework_state.lock.snapshot.snapshotHash = '9'.repeat(64)
      return makePersistenceDeps({ runtime })
    }],
    ['dependency snapshot drift', () => {
      const runtime = makeRuntime()
      runtime.framework_state.lock.evidence.dependencySnapshotHash = '9'.repeat(64)
      return makePersistenceDeps({ runtime })
    }],
    ['accepted truth drift', () => {
      const runtime = makeRuntime()
      runtime.framework_state.sections.customer_context.accepted.truthHash = `sha256:${'9'.repeat(64)}`
      return makePersistenceDeps({ runtime })
    }],
    ['transaction-time runtime drift', () => {
      const transactionRuntime = makeRuntime()
      transactionRuntime.framework_state.lock.anchor.replayAnchorHash = '9'.repeat(64)
      return makePersistenceDeps({ transactionRuntime })
    }],
    ['transaction-time latest-plan drift', () => {
      const plan = makePlan()
      const transactionLatestPlan = { ...clone(plan), _id: new mongoose.Types.ObjectId(), planId: 'outcome_kcp_qa_v2', planVersion: 2 }
      return makePersistenceDeps({ plan, transactionLatestPlan })
    }],
  ])('fails closed on current KCP/runtime freshness: %s', async (_label, buildFixture) => {
    const fixture = buildFixture()
    const candidate = buildSuccess({ plan: fixture.plan })
    await expect(createOutcomeQualityStageExecution({
      ...createArgs(fixture.plan, candidate),
      deps: fixture.deps,
    })).rejects.toMatchObject({ code: OUTCOME_QUALITY_STAGE_ERROR_CODES.KCP_INVALID })
    expect(fixture.saved).toHaveLength(0)
    expect(fixture.committedAudits).toHaveLength(0)
  })

  it('fails closed when the selected KCP or current runtime freshness evidence is missing', async () => {
    for (const missing of ['plan', 'runtime']) {
      const fixture = makePersistenceDeps()
      if (missing === 'plan') fixture.deps.OutcomeKnowledgeCompositionPlan.findOne = jest.fn(() => makeQuery(null))
      if (missing === 'runtime') fixture.deps.RuntimeInstance.findOne = jest.fn(() => makeQuery(null))
      const candidate = buildSuccess({ plan: fixture.plan })
      await expect(createOutcomeQualityStageExecution({
        ...createArgs(fixture.plan, candidate),
        deps: fixture.deps,
      })).rejects.toMatchObject({ code: OUTCOME_QUALITY_STAGE_ERROR_CODES.KCP_INVALID })
    }
  })

  it('returns identical successful attempt idempotently without save or audit', async () => {
    const base = makePersistenceDeps()
    const candidate = buildSuccess({ plan: base.plan })
    const latest = {
      _id: ids.stage,
      stageExecutionId: 'outcome_quality_stage_existing',
      createdBy: ids.actor,
      createdAt: new Date('2026-08-03T09:00:02.000Z'),
      ...candidate,
    }
    const fixture = makePersistenceDeps({ latest })
    const repeatCandidate = buildSuccess({ plan: fixture.plan })
    const result = await createOutcomeQualityStageExecution({
      ...createArgs(fixture.plan, repeatCandidate),
      deps: fixture.deps,
    })
    expect(result.idempotent).toBe(true)
    expect(fixture.saved).toHaveLength(0)
    expect(fixture.audit.log).not.toHaveBeenCalled()
  })

  it.each([
    OUTCOME_QUALITY_STAGE_STATUSES.FAILED,
    OUTCOME_QUALITY_STAGE_STATUSES.BLOCKED,
  ])('allows an exact retry after a retryable %s predecessor', async (predecessorStatus) => {
    const initial = makePersistenceDeps()
    const plan = initial.plan
    const failedCandidate = buildOutcomeQualityStageExecutionCandidate({
      plan,
      runtimeInstanceId: ids.runtime,
      expectedPlanFingerprint: plan.planFingerprint,
      stageKey: OUTCOME_QUALITY_STAGES.FRAMEWORK_GUIDANCE,
      expectedLatestAttemptNumber: 0,
      status: predecessorStatus,
      failure: { failureCode: predecessorStatus, safeReason: 'The prior attempt did not succeed.', retryable: true },
      executionIdentity: executionIdentity({ providerKey: '', model: '', grrExecutionId: '', grrRuntimeArtifactId: '' }),
      startedAt: '2026-08-03T09:00:00.000Z',
      completedAt: '2026-08-03T09:00:00.250Z',
    })
    const latest = {
      _id: ids.stage,
      stageExecutionId: 'outcome_quality_stage_failed',
      createdBy: ids.actor,
      createdAt: new Date('2026-08-03T09:00:01.000Z'),
      ...failedCandidate,
    }
    const fixture = makePersistenceDeps({ latest })
    const retryCandidate = buildSuccess({
      plan: fixture.plan,
      expectedLatestAttemptNumber: 1,
      predecessorStageExecutionId: latest.stageExecutionId,
      predecessorAttemptFingerprint: latest.attemptFingerprint,
    })
    const result = await createOutcomeQualityStageExecution({
      ...createArgs(fixture.plan, retryCandidate, {
        expectedLatestAttemptNumber: 1,
        predecessorStageExecutionId: latest.stageExecutionId,
        predecessorAttemptFingerprint: latest.attemptFingerprint,
      }),
      deps: fixture.deps,
    })
    expect(result.execution.attemptNumber).toBe(2)
    expect(result.execution.predecessorAttemptFingerprint).toBe(latest.attemptFingerprint)
  })

  it('allows an exact retryable V2 timeout predecessor to advance to active V4', async () => {
    const initial = makePersistenceDeps()
    const plan = initial.plan
    const failedCandidate = buildOutcomeQualityStageExecutionCandidate({
      plan,
      runtimeInstanceId: ids.runtime,
      expectedPlanFingerprint: plan.planFingerprint,
      stageKey: OUTCOME_QUALITY_STAGES.FRAMEWORK_GUIDANCE,
      expectedLatestAttemptNumber: 0,
      status: OUTCOME_QUALITY_STAGE_STATUSES.FAILED,
      failure: {
        failureCode: 'FRAMEWORK_GUIDANCE_PROVIDER_TIMEOUT',
        safeReason: 'The provider request timed out.',
        retryable: true,
      },
      executionIdentity: executionIdentity({
        providerConfigurationVersion:
          OUTCOME_FRAMEWORK_GUIDANCE_PROVIDER_CONFIG_VERSIONS.OPENAI_RESPONSES_V2,
        grrExecutionId: '',
        grrRuntimeArtifactId: '',
      }),
      startedAt: '2026-08-03T09:00:00.000Z',
      completedAt: '2026-08-03T09:00:00.250Z',
    })
    const latest = {
      _id: ids.stage,
      stageExecutionId: 'outcome_quality_stage_v2_timeout',
      createdBy: ids.actor,
      createdAt: new Date('2026-08-03T09:00:01.000Z'),
      ...failedCandidate,
    }
    const fixture = makePersistenceDeps({ latest })
    const retryCandidate = buildSuccess({
      plan: fixture.plan,
      expectedLatestAttemptNumber: 1,
      predecessorStageExecutionId: latest.stageExecutionId,
      predecessorAttemptFingerprint: latest.attemptFingerprint,
      executionIdentity: executionIdentity({
        providerConfigurationVersion:
          OUTCOME_FRAMEWORK_GUIDANCE_PROVIDER_CONFIG_VERSIONS.OPENAI_RESPONSES_V4_SAFE_OUTPUT_DIAGNOSTICS,
      }),
    })
    const result = await createOutcomeQualityStageExecution({
      ...createArgs(fixture.plan, retryCandidate, {
        expectedLatestAttemptNumber: 1,
        predecessorStageExecutionId: latest.stageExecutionId,
        predecessorAttemptFingerprint: latest.attemptFingerprint,
        executionIdentity: executionIdentity({
          providerConfigurationVersion:
            OUTCOME_FRAMEWORK_GUIDANCE_PROVIDER_CONFIG_VERSIONS.OPENAI_RESPONSES_V4_SAFE_OUTPUT_DIAGNOSTICS,
        }),
      }),
      deps: fixture.deps,
    })
    expect(result.execution).toMatchObject({
      attemptNumber: 2,
      predecessorStageExecutionId: latest.stageExecutionId,
      executionIdentity: expect.objectContaining({
        providerConfigurationVersion:
          OUTCOME_FRAMEWORK_GUIDANCE_PROVIDER_CONFIG_VERSIONS.OPENAI_RESPONSES_V4_SAFE_OUTPUT_DIAGNOSTICS,
      }),
    })
  })

  it.each([
    OUTCOME_FRAMEWORK_GUIDANCE_PROVIDER_CONFIG_VERSIONS.OPENAI_RESPONSES_V2,
    OUTCOME_FRAMEWORK_GUIDANCE_PROVIDER_CONFIG_VERSIONS.OPENAI_RESPONSES_V3_BACKGROUND,
    OUTCOME_FRAMEWORK_GUIDANCE_PROVIDER_CONFIG_VERSIONS.OPENAI_RESPONSES_V4_SAFE_OUTPUT_DIAGNOSTICS,
    OUTCOME_FRAMEWORK_GUIDANCE_PROVIDER_CONFIG_VERSIONS.OPENAI_RESPONSES_V5_SEMANTIC_CLAIM_CALIBRATION,
    OUTCOME_FRAMEWORK_GUIDANCE_PROVIDER_CONFIG_VERSIONS.OPENAI_RESPONSES_V6_ARL_BOUNDARY_DIAGNOSTICS,
  ])('allows one exact legacy V1 output-contract recovery under repaired lineage %s', async (
    candidateConfigurationVersion,
  ) => {
    const base = makePersistenceDeps()
    const predecessorCandidate = buildOutcomeQualityStageExecutionCandidate({
      plan: base.plan,
      runtimeInstanceId: ids.runtime,
      expectedPlanFingerprint: base.plan.planFingerprint,
      stageKey: OUTCOME_QUALITY_STAGES.FRAMEWORK_GUIDANCE,
      expectedLatestAttemptNumber: 0,
      status: OUTCOME_QUALITY_STAGE_STATUSES.FAILED,
      failure: {
        failureCode: 'FRAMEWORK_GUIDANCE_PROVIDER_OUTPUT_INVALID',
        safeReason: 'The governed provider output was invalid.',
        retryable: false,
      },
      executionIdentity: executionIdentity({
        providerConfigurationVersion:
          OUTCOME_FRAMEWORK_GUIDANCE_PROVIDER_CONFIG_VERSIONS.OPENAI_RESPONSES_V1,
        grrExecutionId: '',
        grrRuntimeArtifactId: '',
      }),
      startedAt: '2026-08-03T09:00:00.000Z',
      completedAt: '2026-08-03T09:00:00.250Z',
    })
    const latest = {
      _id: ids.stage,
      stageExecutionId: 'outcome_quality_stage_v1_output_invalid',
      createdBy: ids.actor,
      createdAt: new Date('2026-08-03T09:00:01.000Z'),
      ...predecessorCandidate,
    }
    delete latest.executionIdentity.providerConfigurationVersion
    const fixture = makePersistenceDeps({ latest })
    const retryCandidate = buildSuccess({
      plan: fixture.plan,
      expectedLatestAttemptNumber: 1,
      predecessorStageExecutionId: latest.stageExecutionId,
      predecessorAttemptFingerprint: latest.attemptFingerprint,
      executionIdentity: executionIdentity({
        providerConfigurationVersion: candidateConfigurationVersion,
      }),
    })
    const result = await createOutcomeQualityStageExecution({
      ...createArgs(fixture.plan, retryCandidate, {
        expectedLatestAttemptNumber: 1,
        predecessorStageExecutionId: latest.stageExecutionId,
        predecessorAttemptFingerprint: latest.attemptFingerprint,
        executionIdentity: executionIdentity({
          providerConfigurationVersion: candidateConfigurationVersion,
        }),
      }),
      deps: fixture.deps,
    })
    expect(result.execution).toMatchObject({
      attemptNumber: 2,
      predecessorStageExecutionId: latest.stageExecutionId,
      executionIdentity: expect.objectContaining({
        providerConfigurationVersion: candidateConfigurationVersion,
      }),
    })
  })

  it.each([
    ['successful V3-to-V4', OUTCOME_QUALITY_STAGE_STATUSES.SUCCEEDED,
      OUTCOME_FRAMEWORK_GUIDANCE_PROVIDER_CONFIG_VERSIONS.OPENAI_RESPONSES_V3_BACKGROUND,
      OUTCOME_FRAMEWORK_GUIDANCE_PROVIDER_CONFIG_VERSIONS.OPENAI_RESPONSES_V4_SAFE_OUTPUT_DIAGNOSTICS],
    ['failure-shaped V3-to-V4', OUTCOME_QUALITY_STAGE_STATUSES.FAILED,
      OUTCOME_FRAMEWORK_GUIDANCE_PROVIDER_CONFIG_VERSIONS.OPENAI_RESPONSES_V3_BACKGROUND,
      OUTCOME_FRAMEWORK_GUIDANCE_PROVIDER_CONFIG_VERSIONS.OPENAI_RESPONSES_V4_SAFE_OUTPUT_DIAGNOSTICS],
    ['successful V4-to-V5', OUTCOME_QUALITY_STAGE_STATUSES.SUCCEEDED,
      OUTCOME_FRAMEWORK_GUIDANCE_PROVIDER_CONFIG_VERSIONS.OPENAI_RESPONSES_V4_SAFE_OUTPUT_DIAGNOSTICS,
      OUTCOME_FRAMEWORK_GUIDANCE_PROVIDER_CONFIG_VERSIONS.OPENAI_RESPONSES_V5_SEMANTIC_CLAIM_CALIBRATION],
    ['failure-shaped V4-to-V5', OUTCOME_QUALITY_STAGE_STATUSES.FAILED,
      OUTCOME_FRAMEWORK_GUIDANCE_PROVIDER_CONFIG_VERSIONS.OPENAI_RESPONSES_V4_SAFE_OUTPUT_DIAGNOSTICS,
      OUTCOME_FRAMEWORK_GUIDANCE_PROVIDER_CONFIG_VERSIONS.OPENAI_RESPONSES_V5_SEMANTIC_CLAIM_CALIBRATION],
    ['successful V5-to-V6', OUTCOME_QUALITY_STAGE_STATUSES.SUCCEEDED,
      OUTCOME_FRAMEWORK_GUIDANCE_PROVIDER_CONFIG_VERSIONS.OPENAI_RESPONSES_V5_SEMANTIC_CLAIM_CALIBRATION,
      OUTCOME_FRAMEWORK_GUIDANCE_PROVIDER_CONFIG_VERSIONS.OPENAI_RESPONSES_V6_ARL_BOUNDARY_DIAGNOSTICS],
    ['failure-shaped V5-to-V6', OUTCOME_QUALITY_STAGE_STATUSES.FAILED,
      OUTCOME_FRAMEWORK_GUIDANCE_PROVIDER_CONFIG_VERSIONS.OPENAI_RESPONSES_V5_SEMANTIC_CLAIM_CALIBRATION,
      OUTCOME_FRAMEWORK_GUIDANCE_PROVIDER_CONFIG_VERSIONS.OPENAI_RESPONSES_V6_ARL_BOUNDARY_DIAGNOSTICS],
  ])('allows one exact %s recovery candidate', async (
    _label,
    candidateStatus,
    predecessorConfigurationVersion,
    candidateConfigurationVersion,
  ) => {
    const base = makePersistenceDeps()
    const predecessorCandidate = buildOutcomeQualityStageExecutionCandidate({
      plan: base.plan,
      runtimeInstanceId: ids.runtime,
      expectedPlanFingerprint: base.plan.planFingerprint,
      stageKey: OUTCOME_QUALITY_STAGES.FRAMEWORK_GUIDANCE,
      expectedLatestAttemptNumber: 0,
      status: OUTCOME_QUALITY_STAGE_STATUSES.FAILED,
      failure: {
        failureCode: 'FRAMEWORK_GUIDANCE_PROVIDER_OUTPUT_INVALID',
        safeReason: 'The governed provider output was invalid.',
        retryable: false,
      },
      executionIdentity: executionIdentity({
        providerConfigurationVersion: predecessorConfigurationVersion,
        grrExecutionId: '',
        grrRuntimeArtifactId: '',
      }),
      startedAt: '2026-08-03T09:00:00.000Z',
      completedAt: '2026-08-03T09:00:00.250Z',
    })
    const latest = {
      _id: ids.stage,
      stageExecutionId: 'outcome_quality_stage_v3_output_invalid',
      createdBy: ids.actor,
      createdAt: new Date('2026-08-03T09:00:01.000Z'),
      ...predecessorCandidate,
    }
    const fixture = makePersistenceDeps({ latest })
    const common = {
      plan: fixture.plan,
      expectedLatestAttemptNumber: 1,
      predecessorStageExecutionId: latest.stageExecutionId,
      predecessorAttemptFingerprint: latest.attemptFingerprint,
      executionIdentity: executionIdentity({
        providerConfigurationVersion: candidateConfigurationVersion,
        ...(candidateStatus === OUTCOME_QUALITY_STAGE_STATUSES.FAILED
          ? { grrExecutionId: '', grrRuntimeArtifactId: '' }
          : {}),
      }),
    }
    const failure = {
      failureCode: 'FRAMEWORK_GUIDANCE_PROVIDER_OUTPUT_INVALID',
      safeReason: 'The governed framework and guidance provider did not complete this attempt.',
      retryable: false,
    }
    const retryCandidate = candidateStatus === OUTCOME_QUALITY_STAGE_STATUSES.SUCCEEDED
      ? buildSuccess(common)
      : buildFailure(OUTCOME_QUALITY_STAGE_STATUSES.FAILED, { ...common, failure })
    const result = await createOutcomeQualityStageExecution({
      ...createArgs(fixture.plan, retryCandidate, {
        expectedLatestAttemptNumber: 1,
        predecessorStageExecutionId: latest.stageExecutionId,
        predecessorAttemptFingerprint: latest.attemptFingerprint,
        status: candidateStatus,
        ...(candidateStatus === OUTCOME_QUALITY_STAGE_STATUSES.SUCCEEDED
          ? { output: makeOutput(fixture.plan) }
          : { output: undefined, failure }),
        executionIdentity: common.executionIdentity,
      }),
      deps: fixture.deps,
    })
    expect(result.execution).toMatchObject({
      attemptNumber: 2,
      status: candidateStatus,
      predecessorStageExecutionId: latest.stageExecutionId,
      predecessorAttemptFingerprint: latest.attemptFingerprint,
      executionIdentity: expect.objectContaining({
        providerConfigurationVersion: candidateConfigurationVersion,
      }),
    })
    if (candidateStatus === OUTCOME_QUALITY_STAGE_STATUSES.FAILED) {
      expect(result.execution).toMatchObject({ failure })
      expect(result.execution).not.toHaveProperty('outputSnapshot')
      expect(fixture.audit.log).toHaveBeenCalledWith(expect.objectContaining({
        diff: expect.objectContaining({
          failureCode: 'FRAMEWORK_GUIDANCE_PROVIDER_OUTPUT_INVALID',
          retryable: false,
          providerConfigurationVersion: candidateConfigurationVersion,
        }),
      }), { session: fixture.session, throwOnError: true })
      const auditPayload = fixture.audit.log.mock.calls[0][0]
      expect(auditPayload).not.toHaveProperty('diagnostic')
      expect(auditPayload.diff).not.toHaveProperty('diagnostic')
      const rawContentLeakPattern = new RegExp([
        'rawProviderOutput',
        'rawProviderBody',
        'rawCustomerContent',
        'raw' + 'Par' + 'lonContent',
      ].join('|'), 'i')
      expect(JSON.stringify(auditPayload)).not.toMatch(rawContentLeakPattern)
    }
  })

  it.each([
    ['V2 output-invalid to V2', 'FRAMEWORK_GUIDANCE_PROVIDER_OUTPUT_INVALID',
      OUTCOME_FRAMEWORK_GUIDANCE_PROVIDER_CONFIG_VERSIONS.OPENAI_RESPONSES_V2,
      OUTCOME_FRAMEWORK_GUIDANCE_PROVIDER_CONFIG_VERSIONS.OPENAI_RESPONSES_V2],
    ['V2 output-invalid to V4', 'FRAMEWORK_GUIDANCE_PROVIDER_OUTPUT_INVALID',
      OUTCOME_FRAMEWORK_GUIDANCE_PROVIDER_CONFIG_VERSIONS.OPENAI_RESPONSES_V2,
      OUTCOME_FRAMEWORK_GUIDANCE_PROVIDER_CONFIG_VERSIONS.OPENAI_RESPONSES_V4_SAFE_OUTPUT_DIAGNOSTICS],
    ['V3 output-invalid to V3', 'FRAMEWORK_GUIDANCE_PROVIDER_OUTPUT_INVALID',
      OUTCOME_FRAMEWORK_GUIDANCE_PROVIDER_CONFIG_VERSIONS.OPENAI_RESPONSES_V3_BACKGROUND,
      OUTCOME_FRAMEWORK_GUIDANCE_PROVIDER_CONFIG_VERSIONS.OPENAI_RESPONSES_V3_BACKGROUND],
    ['V4 output-invalid to V3', 'FRAMEWORK_GUIDANCE_PROVIDER_OUTPUT_INVALID',
      OUTCOME_FRAMEWORK_GUIDANCE_PROVIDER_CONFIG_VERSIONS.OPENAI_RESPONSES_V4_SAFE_OUTPUT_DIAGNOSTICS,
      OUTCOME_FRAMEWORK_GUIDANCE_PROVIDER_CONFIG_VERSIONS.OPENAI_RESPONSES_V3_BACKGROUND],
    ['V4 output-invalid to V4', 'FRAMEWORK_GUIDANCE_PROVIDER_OUTPUT_INVALID',
      OUTCOME_FRAMEWORK_GUIDANCE_PROVIDER_CONFIG_VERSIONS.OPENAI_RESPONSES_V4_SAFE_OUTPUT_DIAGNOSTICS,
      OUTCOME_FRAMEWORK_GUIDANCE_PROVIDER_CONFIG_VERSIONS.OPENAI_RESPONSES_V4_SAFE_OUTPUT_DIAGNOSTICS],
    ['V2 output-invalid to V5', 'FRAMEWORK_GUIDANCE_PROVIDER_OUTPUT_INVALID',
      OUTCOME_FRAMEWORK_GUIDANCE_PROVIDER_CONFIG_VERSIONS.OPENAI_RESPONSES_V2,
      OUTCOME_FRAMEWORK_GUIDANCE_PROVIDER_CONFIG_VERSIONS.OPENAI_RESPONSES_V5_SEMANTIC_CLAIM_CALIBRATION],
    ['V3 output-invalid to V5', 'FRAMEWORK_GUIDANCE_PROVIDER_OUTPUT_INVALID',
      OUTCOME_FRAMEWORK_GUIDANCE_PROVIDER_CONFIG_VERSIONS.OPENAI_RESPONSES_V3_BACKGROUND,
      OUTCOME_FRAMEWORK_GUIDANCE_PROVIDER_CONFIG_VERSIONS.OPENAI_RESPONSES_V5_SEMANTIC_CLAIM_CALIBRATION],
    ['V5 output-invalid to V5', 'FRAMEWORK_GUIDANCE_PROVIDER_OUTPUT_INVALID',
      OUTCOME_FRAMEWORK_GUIDANCE_PROVIDER_CONFIG_VERSIONS.OPENAI_RESPONSES_V5_SEMANTIC_CLAIM_CALIBRATION,
      OUTCOME_FRAMEWORK_GUIDANCE_PROVIDER_CONFIG_VERSIONS.OPENAI_RESPONSES_V5_SEMANTIC_CLAIM_CALIBRATION],
    ['V2 output-invalid to V6', 'FRAMEWORK_GUIDANCE_PROVIDER_OUTPUT_INVALID',
      OUTCOME_FRAMEWORK_GUIDANCE_PROVIDER_CONFIG_VERSIONS.OPENAI_RESPONSES_V2,
      OUTCOME_FRAMEWORK_GUIDANCE_PROVIDER_CONFIG_VERSIONS.OPENAI_RESPONSES_V6_ARL_BOUNDARY_DIAGNOSTICS],
    ['V3 output-invalid to V6', 'FRAMEWORK_GUIDANCE_PROVIDER_OUTPUT_INVALID',
      OUTCOME_FRAMEWORK_GUIDANCE_PROVIDER_CONFIG_VERSIONS.OPENAI_RESPONSES_V3_BACKGROUND,
      OUTCOME_FRAMEWORK_GUIDANCE_PROVIDER_CONFIG_VERSIONS.OPENAI_RESPONSES_V6_ARL_BOUNDARY_DIAGNOSTICS],
    ['V4 output-invalid to V6', 'FRAMEWORK_GUIDANCE_PROVIDER_OUTPUT_INVALID',
      OUTCOME_FRAMEWORK_GUIDANCE_PROVIDER_CONFIG_VERSIONS.OPENAI_RESPONSES_V4_SAFE_OUTPUT_DIAGNOSTICS,
      OUTCOME_FRAMEWORK_GUIDANCE_PROVIDER_CONFIG_VERSIONS.OPENAI_RESPONSES_V6_ARL_BOUNDARY_DIAGNOSTICS],
    ['V6 output-invalid to V6', 'FRAMEWORK_GUIDANCE_PROVIDER_OUTPUT_INVALID',
      OUTCOME_FRAMEWORK_GUIDANCE_PROVIDER_CONFIG_VERSIONS.OPENAI_RESPONSES_V6_ARL_BOUNDARY_DIAGNOSTICS,
      OUTCOME_FRAMEWORK_GUIDANCE_PROVIDER_CONFIG_VERSIONS.OPENAI_RESPONSES_V6_ARL_BOUNDARY_DIAGNOSTICS],
    ['different non-retryable failure', 'FRAMEWORK_GUIDANCE_PROVIDER_REFUSED',
      OUTCOME_FRAMEWORK_GUIDANCE_PROVIDER_CONFIG_VERSIONS.OPENAI_RESPONSES_V5_SEMANTIC_CLAIM_CALIBRATION,
      OUTCOME_FRAMEWORK_GUIDANCE_PROVIDER_CONFIG_VERSIONS.OPENAI_RESPONSES_V6_ARL_BOUNDARY_DIAGNOSTICS],
    ['provider identity drift', 'FRAMEWORK_GUIDANCE_PROVIDER_OUTPUT_INVALID',
      OUTCOME_FRAMEWORK_GUIDANCE_PROVIDER_CONFIG_VERSIONS.OPENAI_RESPONSES_V5_SEMANTIC_CLAIM_CALIBRATION,
      OUTCOME_FRAMEWORK_GUIDANCE_PROVIDER_CONFIG_VERSIONS.OPENAI_RESPONSES_V6_ARL_BOUNDARY_DIAGNOSTICS,
      { providerKey: 'different-provider' }],
    ['model identity drift', 'FRAMEWORK_GUIDANCE_PROVIDER_OUTPUT_INVALID',
      OUTCOME_FRAMEWORK_GUIDANCE_PROVIDER_CONFIG_VERSIONS.OPENAI_RESPONSES_V5_SEMANTIC_CLAIM_CALIBRATION,
      OUTCOME_FRAMEWORK_GUIDANCE_PROVIDER_CONFIG_VERSIONS.OPENAI_RESPONSES_V6_ARL_BOUNDARY_DIAGNOSTICS,
      { model: 'different-model' }],
  ])('rejects provider-contract recovery for %s', async (
    _label,
    failureCode,
    predecessorVersion,
    candidateVersion,
    predecessorIdentityOverrides = {},
  ) => {
    const base = makePersistenceDeps()
    const predecessorCandidate = buildOutcomeQualityStageExecutionCandidate({
      plan: base.plan,
      runtimeInstanceId: ids.runtime,
      expectedPlanFingerprint: base.plan.planFingerprint,
      stageKey: OUTCOME_QUALITY_STAGES.FRAMEWORK_GUIDANCE,
      expectedLatestAttemptNumber: 0,
      status: OUTCOME_QUALITY_STAGE_STATUSES.FAILED,
      failure: { failureCode, safeReason: 'The governed attempt failed.', retryable: false },
      executionIdentity: executionIdentity({
        providerConfigurationVersion: predecessorVersion,
        grrExecutionId: '',
        grrRuntimeArtifactId: '',
        ...predecessorIdentityOverrides,
      }),
      startedAt: '2026-08-03T09:00:00.000Z',
      completedAt: '2026-08-03T09:00:00.250Z',
    })
    const latest = {
      _id: ids.stage,
      stageExecutionId: 'outcome_quality_stage_non_retryable',
      createdBy: ids.actor,
      createdAt: new Date('2026-08-03T09:00:01.000Z'),
      ...predecessorCandidate,
    }
    const fixture = makePersistenceDeps({ latest })
    const retryCandidate = buildSuccess({
      plan: fixture.plan,
      expectedLatestAttemptNumber: 1,
      predecessorStageExecutionId: latest.stageExecutionId,
      predecessorAttemptFingerprint: latest.attemptFingerprint,
      executionIdentity: executionIdentity({ providerConfigurationVersion: candidateVersion }),
    })
    await expect(createOutcomeQualityStageExecution({
      ...createArgs(fixture.plan, retryCandidate, {
        expectedLatestAttemptNumber: 1,
        predecessorStageExecutionId: latest.stageExecutionId,
        predecessorAttemptFingerprint: latest.attemptFingerprint,
        executionIdentity: executionIdentity({ providerConfigurationVersion: candidateVersion }),
      }),
      deps: fixture.deps,
    })).rejects.toMatchObject({ code: OUTCOME_QUALITY_STAGE_ERROR_CODES.PREDECESSOR_INVALID })
  })

  it.each([
    ['stage execution id', (latest) => ({
      predecessorStageExecutionId: `${latest.stageExecutionId}-wrong`,
      predecessorAttemptFingerprint: latest.attemptFingerprint,
    })],
    ['attempt fingerprint', (latest) => ({
      predecessorStageExecutionId: latest.stageExecutionId,
      predecessorAttemptFingerprint: '9'.repeat(64),
    })],
    ['input fingerprint', (latest) => {
      latest.inputFingerprint = '8'.repeat(64)
      return {
        predecessorStageExecutionId: latest.stageExecutionId,
        predecessorAttemptFingerprint: latest.attemptFingerprint,
      }
    }],
    ['quality run id', (latest) => {
      latest.qualityRunId = 'outcome_quality_run_mismatched'
      refreshStageRecordFingerprints(latest)
      return {
        predecessorStageExecutionId: latest.stageExecutionId,
        predecessorAttemptFingerprint: latest.attemptFingerprint,
      }
    }],
    ['plan fingerprint', (latest) => {
      latest.planFingerprint = '7'.repeat(64)
      refreshStageRecordFingerprints(latest)
      return {
        predecessorStageExecutionId: latest.stageExecutionId,
        predecessorAttemptFingerprint: latest.attemptFingerprint,
      }
    }],
  ])('rejects V5-to-V6 recovery predecessor mismatch in %s', async (_label, mismatch) => {
    const base = makePersistenceDeps()
    const failedCandidate = buildOutcomeQualityStageExecutionCandidate({
      plan: base.plan,
      runtimeInstanceId: ids.runtime,
      expectedPlanFingerprint: base.plan.planFingerprint,
      stageKey: OUTCOME_QUALITY_STAGES.FRAMEWORK_GUIDANCE,
      expectedLatestAttemptNumber: 0,
      status: OUTCOME_QUALITY_STAGE_STATUSES.FAILED,
      failure: {
        failureCode: 'FRAMEWORK_GUIDANCE_PROVIDER_OUTPUT_INVALID',
        safeReason: 'The governed provider output was invalid.',
        retryable: false,
      },
      executionIdentity: executionIdentity({
        providerConfigurationVersion:
          OUTCOME_FRAMEWORK_GUIDANCE_PROVIDER_CONFIG_VERSIONS.OPENAI_RESPONSES_V5_SEMANTIC_CLAIM_CALIBRATION,
        grrExecutionId: '',
        grrRuntimeArtifactId: '',
      }),
      startedAt: '2026-08-03T09:00:00.000Z',
      completedAt: '2026-08-03T09:00:00.250Z',
    })
    const latest = {
      _id: ids.stage,
      stageExecutionId: 'outcome_quality_stage_failed',
      createdBy: ids.actor,
      createdAt: new Date('2026-08-03T09:00:01.000Z'),
      ...failedCandidate,
    }
    const predecessor = mismatch(latest)
    const fixture = makePersistenceDeps({ latest })
    const retryCandidate = buildSuccess({
      plan: fixture.plan,
      expectedLatestAttemptNumber: 1,
      ...predecessor,
      executionIdentity: executionIdentity({
        providerConfigurationVersion:
          OUTCOME_FRAMEWORK_GUIDANCE_PROVIDER_CONFIG_VERSIONS.OPENAI_RESPONSES_V6_ARL_BOUNDARY_DIAGNOSTICS,
      }),
    })
    await expect(createOutcomeQualityStageExecution({
      ...createArgs(fixture.plan, retryCandidate, {
        expectedLatestAttemptNumber: 1,
        ...predecessor,
        executionIdentity: executionIdentity({
          providerConfigurationVersion:
            OUTCOME_FRAMEWORK_GUIDANCE_PROVIDER_CONFIG_VERSIONS.OPENAI_RESPONSES_V6_ARL_BOUNDARY_DIAGNOSTICS,
        }),
      }),
      deps: fixture.deps,
    })).rejects.toMatchObject({ code: OUTCOME_QUALITY_STAGE_ERROR_CODES.PREDECESSOR_INVALID })
  })

  it.each([
    ['success predecessor', OUTCOME_QUALITY_STAGE_STATUSES.SUCCEEDED, true, OUTCOME_QUALITY_STAGE_ERROR_CODES.RETRY_NOT_ALLOWED],
    ['non-retryable failure', OUTCOME_QUALITY_STAGE_STATUSES.FAILED, false, OUTCOME_QUALITY_STAGE_ERROR_CODES.PREDECESSOR_INVALID],
  ])('rejects retry after %s', async (_label, latestStatus, retryable, code) => {
    const base = makePersistenceDeps()
    const candidate = buildSuccess({ plan: base.plan })
    const latest = {
      _id: ids.stage,
      stageExecutionId: 'outcome_quality_stage_previous',
      createdBy: ids.actor,
      createdAt: new Date('2026-08-03T09:00:02.000Z'),
      ...candidate,
      status: latestStatus,
      failure: latestStatus === OUTCOME_QUALITY_STAGE_STATUSES.SUCCEEDED
        ? undefined
        : { failureCode: 'BLOCKED', safeReason: 'Blocked.', retryable },
    }
    const fixture = makePersistenceDeps({ latest })
    const retryCandidate = buildSuccess({
      plan: fixture.plan,
      expectedLatestAttemptNumber: 1,
      predecessorStageExecutionId: latest.stageExecutionId,
      predecessorAttemptFingerprint: latest.attemptFingerprint,
    })
    await expect(createOutcomeQualityStageExecution({
      ...createArgs(fixture.plan, retryCandidate, {
        expectedLatestAttemptNumber: 1,
        predecessorStageExecutionId: latest.stageExecutionId,
        predecessorAttemptFingerprint: latest.attemptFingerprint,
      }),
      deps: fixture.deps,
    })).rejects.toMatchObject({ code })
  })

  it('does not apply Framework Guidance provider-output recovery to Working Draft retries', async () => {
    const plan = makePlan()
    const sourceStage = makeFrameworkGuidanceSource(plan)
    const failedCandidate = buildOutcomeQualityStageExecutionCandidate({
      plan,
      runtimeInstanceId: ids.runtime,
      expectedPlanFingerprint: plan.planFingerprint,
      stageKey: OUTCOME_QUALITY_STAGES.WORKING_DRAFT,
      expectedLatestAttemptNumber: 0,
      predecessorStageExecutionId: sourceStage.stageExecutionId,
      predecessorAttemptFingerprint: sourceStage.attemptFingerprint,
      sourceStageExecution: sourceStage,
      status: OUTCOME_QUALITY_STAGE_STATUSES.FAILED,
      failure: {
        failureCode: 'FRAMEWORK_GUIDANCE_PROVIDER_OUTPUT_INVALID',
        safeReason: 'A deliberately stage-mismatched fixture failed.',
        retryable: false,
      },
      executionIdentity: workingDraftExecutionIdentity(),
      startedAt: '2026-08-03T09:01:00.000Z',
      completedAt: '2026-08-03T09:01:00.250Z',
    })
    const latest = {
      _id: new mongoose.Types.ObjectId(),
      stageExecutionId: 'outcome_quality_stage_working_non_retryable',
      createdBy: ids.actor,
      createdAt: new Date('2026-08-03T09:01:01.000Z'),
      ...failedCandidate,
    }
    const output = makeWorkingDraftOutput(plan, sourceStage)
    const retryCandidate = buildOutcomeQualityStageExecutionCandidate({
      plan,
      runtimeInstanceId: ids.runtime,
      expectedPlanFingerprint: plan.planFingerprint,
      stageKey: OUTCOME_QUALITY_STAGES.WORKING_DRAFT,
      expectedLatestAttemptNumber: 1,
      predecessorStageExecutionId: latest.stageExecutionId,
      predecessorAttemptFingerprint: latest.attemptFingerprint,
      sourceStageExecution: sourceStage,
      status: OUTCOME_QUALITY_STAGE_STATUSES.SUCCEEDED,
      output,
      executionIdentity: workingDraftExecutionIdentity(),
      startedAt: '2026-08-03T09:01:02.000Z',
      completedAt: '2026-08-03T09:01:02.500Z',
    })
    const fixture = makePersistenceDeps({ plan, latest, sourceStage })
    await expect(createOutcomeQualityStageExecution({
      planRecordId: ids.plan,
      runtimeInstanceId: ids.runtime,
      expectedPlanFingerprint: plan.planFingerprint,
      stageKey: OUTCOME_QUALITY_STAGES.WORKING_DRAFT,
      expectedLatestAttemptNumber: 1,
      predecessorStageExecutionId: latest.stageExecutionId,
      predecessorAttemptFingerprint: latest.attemptFingerprint,
      status: OUTCOME_QUALITY_STAGE_STATUSES.SUCCEEDED,
      output,
      executionIdentity: workingDraftExecutionIdentity(),
      startedAt: '2026-08-03T09:01:02.000Z',
      completedAt: '2026-08-03T09:01:02.500Z',
      expectedAttemptFingerprint: retryCandidate.attemptFingerprint,
      actorUserId: ids.actor,
      deps: fixture.deps,
    })).rejects.toMatchObject({ code: OUTCOME_QUALITY_STAGE_ERROR_CODES.PREDECESSOR_INVALID })
    expect(fixture.saved).toHaveLength(0)
  })

  it('fails closed on expected-latest races, duplicate-key races, transaction absence and audit failure', async () => {
    const versionFixture = makePersistenceDeps({ latest: { attemptNumber: 1, status: 'FAILED' } })
    const versionCandidate = buildSuccess({ plan: versionFixture.plan })
    await expect(createOutcomeQualityStageExecution({
      ...createArgs(versionFixture.plan, versionCandidate),
      deps: versionFixture.deps,
    })).rejects.toMatchObject({ code: OUTCOME_QUALITY_STAGE_ERROR_CODES.VERSION_CONFLICT })

    const duplicateFixture = makePersistenceDeps({ saveError: Object.assign(new Error('E11000'), { code: 11000 }) })
    const duplicateCandidate = buildSuccess({ plan: duplicateFixture.plan })
    await expect(createOutcomeQualityStageExecution({
      ...createArgs(duplicateFixture.plan, duplicateCandidate),
      deps: duplicateFixture.deps,
    })).rejects.toMatchObject({ code: OUTCOME_QUALITY_STAGE_ERROR_CODES.VERSION_CONFLICT })

    const topologyFixture = makePersistenceDeps()
    topologyFixture.deps.assertTransactionSupport = jest.fn(() => { throw Object.assign(new Error('no transaction'), { code: OUTCOME_QUALITY_STAGE_ERROR_CODES.TRANSACTION_REQUIRED }) })
    const topologyCandidate = buildSuccess({ plan: topologyFixture.plan })
    await expect(createOutcomeQualityStageExecution({
      ...createArgs(topologyFixture.plan, topologyCandidate),
      deps: topologyFixture.deps,
    })).rejects.toMatchObject({ code: OUTCOME_QUALITY_STAGE_ERROR_CODES.TRANSACTION_REQUIRED })
    expect(topologyFixture.deps.mongoose.startSession).not.toHaveBeenCalled()

    const auditFixture = makePersistenceDeps({ auditError: new Error('audit unavailable') })
    const auditCandidate = buildSuccess({ plan: auditFixture.plan })
    await expect(createOutcomeQualityStageExecution({
      ...createArgs(auditFixture.plan, auditCandidate),
      deps: auditFixture.deps,
    })).rejects.toMatchObject({ code: OUTCOME_QUALITY_STAGE_ERROR_CODES.AUDIT_FAILED })
    expect(auditFixture.session.withTransaction).toHaveBeenCalledTimes(1)
    expect(auditFixture.saved).toHaveLength(0)
    expect(auditFixture.committedAudits).toHaveLength(0)

    const persistenceFixture = makePersistenceDeps({ saveError: new Error('persistence unavailable') })
    const persistenceCandidate = buildSuccess({ plan: persistenceFixture.plan })
    await expect(createOutcomeQualityStageExecution({
      ...createArgs(persistenceFixture.plan, persistenceCandidate),
      deps: persistenceFixture.deps,
    })).rejects.toMatchObject({ code: OUTCOME_QUALITY_STAGE_ERROR_CODES.PERSISTENCE_FAILED })
    expect(persistenceFixture.saved).toHaveLength(0)
    expect(persistenceFixture.committedAudits).toHaveLength(0)

    const invalidSessionFixture = makePersistenceDeps({ invalidSession: true })
    const invalidSessionCandidate = buildSuccess({ plan: invalidSessionFixture.plan })
    await expect(createOutcomeQualityStageExecution({
      ...createArgs(invalidSessionFixture.plan, invalidSessionCandidate),
      deps: invalidSessionFixture.deps,
    })).rejects.toMatchObject({ code: OUTCOME_QUALITY_STAGE_ERROR_CODES.TRANSACTION_REQUIRED })

    const readFailureFixture = makePersistenceDeps()
    readFailureFixture.deps.RuntimeInstance.findOne = jest.fn(() => { throw new Error('read unavailable') })
    const readFailureCandidate = buildSuccess({ plan: readFailureFixture.plan })
    await expect(createOutcomeQualityStageExecution({
      ...createArgs(readFailureFixture.plan, readFailureCandidate),
      deps: readFailureFixture.deps,
    })).rejects.toMatchObject({ code: OUTCOME_QUALITY_STAGE_ERROR_CODES.PERSISTENCE_FAILED })
  })

  it('serializes only the governed allowlist and excludes internal or unsafe top-level fields', () => {
    const candidate = buildSuccess()
    const serialized = serializeOutcomeQualityStageExecution({
      _id: ids.stage,
      stageExecutionId: 'outcome_quality_stage_serialized',
      ...candidate,
      createdBy: ids.actor,
      createdAt: new Date('2026-08-03T09:00:02.000Z'),
      __v: 7,
      secret: 'must-not-leak',
      internalProviderResponse: { prompt: 'must-not-leak' },
    })
    expect(serialized).not.toHaveProperty('__v')
    expect(serialized).not.toHaveProperty('secret')
    expect(serialized).not.toHaveProperty('internalProviderResponse')
    expect(Object.keys(serialized).sort()).toEqual([
      'assignedActivationCount', 'attemptFingerprint', 'attemptNumber', 'completedAt', 'contextFingerprint',
      'contractVersion', 'contributingActivationCount', 'createdAt', 'createdBy', 'customerId', 'durationMs', 'executionIdentity',
      'id', 'inputFingerprint', 'inputSnapshot', 'knowledgeCompositionPlanRecordId', 'outputFingerprint',
      'outputSnapshot', 'planFingerprint', 'planId', 'planVersion', 'predecessorAttemptFingerprint',
      'predecessorStageExecutionId', 'qualityRunId', 'resolutionFingerprint', 'runtimeInstanceId',
      'runtimeInstanceKey', 'stageExecutionId', 'stageKey', 'stageOrder', 'startedAt', 'status', 'tenantId',
      'truthReferenceCount',
    ].sort())
  })
})


describe('canonical request resolutions at actual stage model persistence boundary', () => {
  const candidate = () => {
    const value = buildSuccess(), intent = value.inputSnapshot.consumerIntent
    intent.audienceResolution = resolveOutcomeAudienceRequest(intent.audience)
    intent.compositionResolution = resolveOutcomeCompositionRequest([{ layer: 'STYLE', phrase: 'strategic-advisory-style' },
      { layer: 'VISUAL_SYSTEM', phrase: 'executive-consulting-visual-style' }])
    value.inputSnapshot.consumerIntentFingerprint = hashOutcomeQualityStageValue(intent)
    refreshStageRecordFingerprints(value)
    return value
  }
  const document = value => new OutcomeQualityStageExecution({ ...value, stageExecutionId: 'outcome_quality_stage_resolution', createdBy: ids.actor })
  test('keeps both canonical resolution records and exact input fingerprint through Mongoose validation', async () => {
    const value = candidate(), row = document(value)
    await expect(row.validate()).resolves.toBeUndefined()
    expect(row.toObject().inputSnapshot.consumerIntent).toEqual(value.inputSnapshot.consumerIntent)
    expect(hashOutcomeQualityStageValue(row.toObject().inputSnapshot)).toBe(value.inputFingerprint)
  })
  test.each([
    ['unknown version', intent => { intent.audienceResolution.contractVersion = 'unapproved' }],
    ['extra resolution key', intent => { intent.compositionResolution.hiddenApproval = true }],
    ['mismatched audience', intent => { intent.audienceResolution.audienceKeys = ['different'] }],
    ['wrong composition key', intent => { intent.compositionResolution.request.requestedStyleKey = 'different' }],
    ['null resolution', intent => { intent.audienceResolution = null }],
    ['non-array mappings', intent => { intent.compositionResolution.mappings = {} }],
    ['too many mappings', intent => { intent.compositionResolution = resolveOutcomeCompositionRequest(Array.from({ length: 51 }, () => ({ layer: 'STYLE', phrase: 'strategic-advisory-style' }))) }],
    ['unknown intent key', intent => { intent.nonCanonicalApproval = true }],
  ])('rejects resealed %s without weakening strict validation', async (_name, alter) => {
    const value = candidate(); alter(value.inputSnapshot.consumerIntent)
    value.inputSnapshot.consumerIntentFingerprint = hashOutcomeQualityStageValue(value.inputSnapshot.consumerIntent)
    refreshStageRecordFingerprints(value)
    await expect(document(value).validate()).rejects.toThrow()
  })
  test('rejects missing consumer intent as a governed validation error rather than hashing undefined', async () => {
    const value = candidate(); delete value.inputSnapshot.consumerIntent
    await expect(document(value).validate()).rejects.not.toMatchObject({ code: 'ERR_INVALID_ARG_TYPE' })
  })
})

describe('Narrative exact source and same-stage ARL retry history', () => {
  const authorisedSources = () => {
    const plan = makePlan()
    plan.runtimeInstanceId = AUTHORISED_ARL_SCOPE.runtimeInstanceId
    const { arlStage, workingDraftStage } = makeArlSource()
    for (const stage of [arlStage, workingDraftStage]) stage.runtimeInstanceId = plan.runtimeInstanceId
    workingDraftStage.stageExecutionId = AUTHORISED_ARL_SCOPE.workingDraftId
    workingDraftStage.attemptNumber = 12
    const source = arlStage.inputSnapshot.sourceStage
    Object.assign(source, { stageExecutionId: workingDraftStage.stageExecutionId, attemptNumber: 12 })
    arlStage.outputSnapshot.workingDraftStageExecutionId = workingDraftStage.stageExecutionId
    arlStage.outputSnapshot.approvedMeaning.workingDraftStageExecutionId = workingDraftStage.stageExecutionId
    arlStage.outputSnapshot.approvedMeaning.meaningFingerprint = hashOutcomeQualityStageValue({
      workingDraftStageExecutionId: workingDraftStage.stageExecutionId,
      workingDraftOutputFingerprint: workingDraftStage.outputFingerprint,
      decisionLogicFingerprint: arlStage.outputSnapshot.approvedMeaning.decisionLogicFingerprint,
    })
    arlStage.outputFingerprint = hashOutcomeQualityStageValue(arlStage.outputSnapshot)
    const prior = clone(arlStage)
    Object.assign(prior, { stageExecutionId: AUTHORISED_ARL_SCOPE.priorArlId, attemptNumber: 11,
      status: 'FAILED', failure: { failureCode: 'ARL_MEANING_REVIEW_REQUIRED_CHANGE', retryable: false },
      outputSnapshot: {}, outputFingerprint: '', attemptFingerprint: '3'.repeat(64) })
    arlStage.stageExecutionId = 'outcome_quality_stage_authorised_arl12_fixture'
    arlStage.attemptNumber = 12
    arlStage.predecessorStageExecutionId = prior.stageExecutionId
    arlStage.predecessorAttemptFingerprint = prior.attemptFingerprint
    const claimEventId = '11111111-1111-4111-8111-111111111111', claimBodyHash = 'a'.repeat(64)
    const requestIdentity = authorisedArlRequestIdentity(claimEventId, claimBodyHash, AUTHORISED_ARL_BODY.payloadSha256)
    arlStage.executionIdentity.authorisedReview = {
      contractVersion: 'authorised-arl-review.v1', claimEventId, claimBodyHash,
      approvalReference: AUTHORISED_ARL_APPROVAL.reference, approvalSha256: AUTHORISED_ARL_APPROVAL.documentSha256,
      discrepancyOutcome: 'DISCREPANCY', workingDraftStageExecutionId: workingDraftStage.stageExecutionId,
      workingDraftOutputFingerprint: workingDraftStage.outputFingerprint,
      workingDraftAttemptFingerprint: workingDraftStage.attemptFingerprint, workingDraftMaterialHash: 'e'.repeat(64),
      priorArlStageExecutionId: prior.stageExecutionId, priorArlAttemptFingerprint: prior.attemptFingerprint,
      priorArlMaterialHash: 'f'.repeat(64), priorResponseId: 'resp_prior_fixture',
      requestPayloadSha256: AUTHORISED_ARL_BODY.payloadSha256, requestPayloadBytes: AUTHORISED_ARL_BODY.payloadBytes,
      requestContextHash: AUTHORISED_ARL_BODY.contextHash, requestContextBytes: AUTHORISED_ARL_BODY.contextBytes,
      transportVersion: AUTHORISED_ARL_BODY.transportVersion,
      providerConfigurationVersion: OUTCOME_ARL_MEANING_REVIEW_PROVIDER_CONFIG_VERSIONS.OPENAI_RESPONSES_V7_EXACT_TRANSPORT,
      methodFingerprint: '1b2e77dabcb15eac8da085cd4dfedc0807743ab3d93194cb57e2d0b57eb6186e',
      requestIdentity, grrIdempotencyKey: `ARL_AUTHORISED_REVIEW:${requestIdentity}`,
      responseState: 'FRESH', responseId: 'resp_new_fixture', unresolvedReason: '',
    }
    return { plan, arlStage, workingDraftStage, arlRetryPredecessor: prior }
  }

  it('accepts a verified authorised retry without changing its failed predecessor or exact draft', () => {
    const args = authorisedSources(), before = JSON.stringify(args)
    const output = buildOutcomeNarrativePlanOutput(args)
    expect(output.arlStageExecutionId).toBe(args.arlStage.stageExecutionId)
    expect(args.arlStage.predecessorStageExecutionId).toBe(AUTHORISED_ARL_SCOPE.priorArlId)
    expect(args.arlRetryPredecessor.status).toBe('FAILED')
    expect(JSON.stringify(args)).toBe(before)
  })

  it.each(['missing', 'runtimeInstanceId', 'customerId', 'tenantId', 'requestId', 'draftId', 'draftIterationId',
    'qualityRunId', 'planId', 'planFingerprint', 'stageKey', 'stageOrder', 'attemptNumber', 'stageExecutionId', 'attemptFingerprint'])('rejects the %s prior ARL binding', (key) => {

    const args = authorisedSources()
    if (key === 'missing') args.arlRetryPredecessor = null
    else args.arlRetryPredecessor[key] = typeof args.arlRetryPredecessor[key] === 'number' ? 99 : 'unrelated'
    const before = JSON.stringify(args)
    expect(() => buildOutcomeNarrativePlanOutput(args)).toThrow('ARL review history is not eligible')
    expect(JSON.stringify(args)).toBe(before)
  })

  it.each(['missing', 'stageExecutionId', 'attemptFingerprint', 'outputFingerprint'])('rejects the %s actual draft source', (key) => {
    const args = authorisedSources()
    if (key === 'missing') delete args.arlStage.inputSnapshot.sourceStage
    else args.arlStage.inputSnapshot.sourceStage[key] = 'unrelated'
    expect(() => buildOutcomeNarrativePlanOutput(args)).toThrow('not bound to the Working Draft')
  })

  it.each(['workingDraftStageExecutionId', 'workingDraftOutputFingerprint'])('rejects changed approved meaning %s', (key) => {
    const args = authorisedSources()
    args.arlStage.outputSnapshot.approvedMeaning[key] = 'unrelated'
    expect(() => buildOutcomeNarrativePlanOutput(args)).toThrow('not bound to the Working Draft')
  })

  it.each(['missing', 'extra', 'responseState', 'workingDraftOutputFingerprint', 'priorArlAttemptFingerprint'])('rejects %s authorised receipt without reopening semantic finality', (key) => {

    const args = authorisedSources()
    if (key === 'missing') delete args.arlStage.executionIdentity.authorisedReview
    else args.arlStage.executionIdentity.authorisedReview[key] = 'invalid'
    expect(() => buildOutcomeNarrativePlanOutput(args)).toThrow('ARL review history is not eligible')
    expect(args.arlRetryPredecessor.failure.retryable).toBe(false)
  })

  it('retains direct predecessor rejection for first-attempt legacy ARL', () => {
    const plan = makePlan(), sources = makeArlSource(plan)
    sources.arlStage.predecessorStageExecutionId = 'unrelated'
    expect(() => buildOutcomeNarrativePlanOutput({ plan, ...sources })).toThrow('ARL review history is not eligible')
  })

  it('reads the exact scoped prior ARL record before building a native retry Narrative', async () => {
    const plan = makeLegacyPlan(), runtime = makeRuntime(), sources = makeArlSource(plan)
    const prior = clone(sources.arlStage)
    prior.status = 'FAILED'
    prior.failure = { failureCode: 'ARL_MEANING_REVIEW_PROVIDER_TIMEOUT', retryable: true }
    sources.arlStage.stageExecutionId = 'outcome_quality_stage_retry_arl_fixture'
    sources.arlStage.attemptNumber = 2
    sources.arlStage.predecessorStageExecutionId = prior.stageExecutionId
    sources.arlStage.predecessorAttemptFingerprint = prior.attemptFingerprint
    const createStage = jest.fn(async () => ({ idempotent: false, execution: { stageExecutionId: 'narrative_fixture' } }))
    const stageModel = { findOne: jest.fn(filter => makeQuery(filter.stageExecutionId ? prior
      : filter.stageKey === 'ARL_MEANING_REVIEW' ? sources.arlStage
        : filter.stageKey === 'WORKING_DRAFT' ? sources.workingDraftStage : null)) }
    await createOutcomeNarrativePlan({ actorUserId: String(ids.actor), runtimeInstanceId: String(ids.runtime),
      planRecordId: String(ids.plan), expectedPlanFingerprint: plan.planFingerprint,
      deps: { OutcomeKnowledgeCompositionPlan: { findOne: () => makeQuery(plan) },
        RuntimeInstance: { findOne: () => makeQuery(runtime) }, OutcomeQualityStageExecution: stageModel,
        assertRuntimePermission: jest.fn(), createOutcomeQualityStageExecution: createStage } })
    expect(stageModel.findOne).toHaveBeenCalledWith({ runtimeInstanceId: String(ids.runtime),
      planId: plan.planId, requestId: { $exists: false }, stageKey: 'ARL_MEANING_REVIEW',
      stageExecutionId: prior.stageExecutionId })
    expect(createStage).toHaveBeenCalledTimes(1)
  })

  it('forwards the current actor scopes to native Narrative stage persistence', async () => {
    const plan = makeLegacyPlan(), runtime = makeRuntime(), sources = makeArlSource(plan)
    const scopes = { customerIds: [String(ids.customer)], tenantIds: [String(ids.tenant)] }
    const createStage = jest.fn(async () => ({ idempotent: false, execution: { stageExecutionId: 'narrative_fixture' } }))
    const stageModel = { findOne: jest.fn(filter => makeQuery(filter.stageKey === 'ARL_MEANING_REVIEW'
      ? sources.arlStage : filter.stageKey === 'WORKING_DRAFT' ? sources.workingDraftStage : null)) }
    await createOutcomeNarrativePlan({ actorUserId: String(ids.actor), runtimeInstanceId: String(ids.runtime),
      planRecordId: String(ids.plan), expectedPlanFingerprint: plan.planFingerprint, scopes,
      deps: { OutcomeKnowledgeCompositionPlan: { findOne: () => makeQuery(plan) },
        RuntimeInstance: { findOne: () => makeQuery(runtime) }, OutcomeQualityStageExecution: stageModel,
        assertRuntimePermission: jest.fn(), createOutcomeQualityStageExecution: createStage } })
    expect(createStage).toHaveBeenCalledWith(expect.objectContaining({ scopes, actorUserId: String(ids.actor) }))
  })
})

describe('Narrative persisted claim-ledger source mapping', () => {
  const fixture = async (options = {}) => {
    const { plan, candidate, projection } = await makePlacedWorkingDraft({ allLockedSources: true, ...options })
    const workingDraftStage = { ...candidate, stageExecutionId: 'outcome_quality_stage_placed_draft_fixture' }
    const arlStage = { ...buildArlReview({ plan, sourceStageExecution: workingDraftStage }),
      stageExecutionId: 'outcome_quality_stage_placed_arl_fixture' }
    return { plan, workingDraftStage, arlStage, projection }
  }
  const refreshDraft = (args) => {
    args.workingDraftStage.outputFingerprint = hashOutcomeQualityStageValue(args.workingDraftStage.outputSnapshot)
    args.arlStage.inputSnapshot.sourceStage.outputFingerprint = args.workingDraftStage.outputFingerprint
    args.arlStage.outputSnapshot.approvedMeaning.workingDraftOutputFingerprint = args.workingDraftStage.outputFingerprint
  }
  const resealLedger = (args) => {
    const ledger = args.workingDraftStage.inputSnapshot.workingDraftReferenceLedger
    if (ledger) {
      const { fingerprint: _fingerprint, ...payload } = ledger
      ledger.fingerprint = hashOutcomeQualityStageValue(payload)
    }
  }

  it('maps persisted output targets through claims to canonical locked truth and passes the unchanged native writer/model', async () => {
    const args = await fixture(), before = JSON.stringify(args)
    const output = buildOutcomeNarrativePlanOutput(args)
    const expected = args.plan.payload.lockedTruth.acceptedSections.map((section) => section.sectionKey).sort()
    expect(output.sections[0].truthReferences).toEqual(expected)
    expect(output.sections[0].truthReferences).not.toEqual(args.workingDraftStage.outputSnapshot.sections[0].truthReferences)
    expect(output.sections[0].sectionKey).toBe(args.workingDraftStage.outputSnapshot.sections[0].sectionKey)
    expect(output.sections[0].keyMessages[0]).toBe(args.workingDraftStage.outputSnapshot.sections[0].content)
    const candidate = buildNarrativePlan({ plan: args.plan, sources: args, output })
    await expect(new OutcomeQualityStageExecution({ ...candidate,
      stageExecutionId: 'outcome_quality_stage_mapped_narrative_fixture', createdBy: ids.actor }).validate()).resolves.toBeUndefined()
    expect(JSON.stringify(args)).toBe(before)
  })

  it('keeps direct-source legacy Narrative output unchanged', () => {
    const plan = makePlan(), args = { plan, ...makeArlSource(plan) }
    const output = buildOutcomeNarrativePlanOutput(args)
    expect(output.sections.map((section) => section.truthReferences))
      .toEqual(args.workingDraftStage.outputSnapshot.sections.map((section) => section.truthReferences))
  })

  it.each(['missing', 'null', 'version', 'fingerprint', 'contractId', 'contractHash', 'projectionHash', 'extra', 'duplicate claim',
    'wrong source', 'wrong target', 'duplicate target'])('rejects %s ledger even if its fingerprint is recomputed', async (kind) => {
    const args = await fixture(), ledger = args.workingDraftStage.inputSnapshot.workingDraftReferenceLedger
    if (kind === 'missing') delete args.workingDraftStage.inputSnapshot.workingDraftReferenceLedger
    else if (kind === 'null') args.workingDraftStage.inputSnapshot.workingDraftReferenceLedger = null
    else if (kind === 'duplicate claim') ledger.claims.push(clone(ledger.claims[0]))
    else if (kind === 'wrong source') ledger.claims[0].sourceSectionKeys = ['invented_source']
    else if (kind === 'wrong target') ledger.claims[0].targetSectionKeys = ['invented-target']
    else if (kind === 'duplicate target') ledger.targetSectionKeys.push(ledger.targetSectionKeys[0])
    else ledger[kind] = 'changed'
    if (kind !== 'fingerprint') resealLedger(args)
    const before = JSON.stringify(args)
    expect(() => buildOutcomeNarrativePlanOutput(args)).toThrow('persisted Working Draft claim ledger')
    expect(JSON.stringify(args)).toBe(before)
  })

  it.each(['contractVersion', 'contractId', 'contractHash', 'projectionHash'])('rejects changed saved provider receipt %s', async (key) => {
    const args = await fixture()
    args.workingDraftStage.inputSnapshot.evidenceToMeaning[key] = 'changed'
    expect(() => buildOutcomeNarrativePlanOutput(args)).toThrow('persisted Working Draft claim ledger')
  })

  it.each(['unknown claim', 'missing claim', 'duplicate claim', 'wrong claim target', 'wrong section target', 'wrong section references'])('rejects %s without silently filling missing lineage', async (kind) => {

    const args = await fixture(), section = args.workingDraftStage.outputSnapshot.sections[0]
    if (kind === 'unknown claim') section.claims[0].claimKey = 'claim_invented'
    if (kind === 'missing claim') section.claims = []
    if (kind === 'duplicate claim') section.claims.push(clone(section.claims[0]))
    if (kind === 'wrong claim target') section.claims[0].truthReferences = ['invented-target']
    if (kind === 'wrong section target') section.sectionKey = 'invented-target'
    if (kind === 'wrong section references') section.truthReferences = ['invented-target']
    refreshDraft(args)
    expect(() => buildOutcomeNarrativePlanOutput(args)).toThrow('persisted Working Draft claim ledger')
  })

  it.each(['input state source', 'input truth hash', 'plan marker', 'missing source', 'ambiguous source', 'wrong ARL coverage'])('rejects %s identity or coverage', async (kind) => {

    const args = await fixture()
    const planRows = args.plan.payload.lockedTruth.acceptedSections
    const inputRows = args.workingDraftStage.inputSnapshot.lockedTruth.acceptedSections
    if (kind === 'input state source') inputRows[0].stateSectionKey = 'invented_source'
    if (kind === 'input truth hash') inputRows[0].truthHash = inputRows[0].truthHash === 'sha256:' + 'a'.repeat(64)
      ? 'sha256:' + 'b'.repeat(64) : 'sha256:' + 'a'.repeat(64)
    if (kind === 'plan marker') args.plan.payload.lockedTruth.acceptedTruthIdentityContractVersion = 'unrecognised'
    if (kind === 'missing source') { planRows[0].stateSectionKey = 'invented_source'; inputRows[0].stateSectionKey = 'invented_source' }
    if (kind === 'ambiguous source') { planRows[0].stateSectionKey = planRows[1].stateSectionKey; inputRows[0].stateSectionKey = planRows[1].stateSectionKey }
    if (kind === 'wrong ARL coverage') args.arlStage.outputSnapshot.truthReferences = [planRows[0].sectionKey]
    expect(() => buildOutcomeNarrativePlanOutput(args)).toThrow('persisted Working Draft claim ledger')
  })

  it('rejects incomplete legitimate source coverage instead of assigning every locked section', async () => {
    const args = await fixture({ allLockedSources: false })
    expect(() => buildOutcomeNarrativePlanOutput(args)).toThrow('persisted Working Draft claim ledger')
  })
})
