import { verifyNativeAuthorisedArlReview, readAuthorisedArlProof, unresolvedAuthorisedArlProof,
  AUTHORED_NATIVE_ARL_TRANSPORT_VERSION, NATIVE_CITATION_RECONCILIATION_TRANSPORT_VERSION, assertOutcomeArlTransportReceipt } from './outcomeArlTransportRecoveryService.js'
import { observeOutcomeDevelopmentCheckpoint } from './outcomeDevelopmentTraceService.js'
import { isOutcomeArlTransportRecovery } from './outcomeArlTransportRecoveryService.js'
import { isFreshArlAfterCompositionRevision } from './outcomeWorkingDraftCompositionService.js'
import { assertRuntimeEvidenceToMeaningReady, runtimeEvidenceStageDependencies,
  readRuntimeEvidenceToMeaningProviderProjection } from './outcomeRuntimeEvidenceToMeaningService.js'
import { assertEvidenceToMeaningBoundedProviderOutput } from './outcomeEvidenceToMeaningProviderService.js'
import mongoose from 'mongoose'
import env from '../config/env.js'
import { assertNativeWorkingDraftWitness } from './outcomeNativeSourceAssertionContract.js'
import { assertNativeSectionDirectQuotes } from './outcomeWorkingDraftCompositionService.js'
import { assertOutcomeSelectedDocumentPrivacy } from './outcomeStudioProviderSafeContextService.js'
import { OUTCOME_ARL_RELATIONSHIP_PRESENTATION_FINGERPRINT, verifyNativeExcerptOverlaps } from './openAiOutcomeArlMeaningReviewProviderAdapter.js'

import {
  DEV_PREVIEW_EDIT_MAX_BYTES,
  DEV_PREVIEW_SUCCESSOR_EDIT_MAX_BYTES,
  OUTCOME_ARL_MEANING_REVIEW_SCHEMA_VERSION,
  OUTCOME_ARL_MEANING_REVIEW_PROVIDER_CONFIG_VERSION,
  OUTCOME_ARL_MEANING_REVIEW_PROVIDER_SAFE_CONTEXT_VERSION,
  OUTCOME_QUALITY_STAGE_OUTPUT_TYPES,
  OUTCOME_QUALITY_STAGE_STATUSES,
  OUTCOME_QUALITY_STAGES,
} from '../constants/outcomeGovernedQuality.js'
import {
  OutcomeKnowledgeCompositionPlan,
  OutcomeQualityStageExecution,
  RuntimeInstance,
  GovernedReasoningExecution,
  GovernedRuntimeArtifact,
} from '../models/index.js'
import {
  assertOutcomeKnowledgeCompositionPlanIntegrity,
  assertLegacyOutcomeKnowledgeCompositionPlan,
  assertOutcomeKnowledgeCompositionPlanMatchesRuntime,
} from './outcomeKnowledgeCompositionPlanService.js'
import {
  buildOutcomeQualityVisibleGaps,
  buildOutcomeQualityStageExecutionCandidate,
  createOutcomeQualityStageExecution,
  hashOutcomeQualityStageValue,
  serializeOutcomeQualityStageExecution,
  assertOutcomeQualityStageTransactionSupport,
} from './outcomeQualityStageExecutionService.js'
import { assertRuntimePermission } from './runtimeInstanceService.js'
import { normalizeOutcomeArlProviderReview } from './outcomeArlReviewContract.js'
import { createGovernedReasoningExecution } from './governedReasoningRuntimeService.js'
import { loadOutcomeMethodDocument } from './outcomeMethodDocumentService.js'
import { loadOutcomeKnowledgePackVersionContent } from './outcomeKnowledgePackRegistryService.js'
import { resolveKnowledgePackBoundary } from '../constants/knowledgeRuntime.js'
import {
  assertOutcomeArlMeaningReviewProviderSafeContext,
  buildOutcomeArlMeaningReviewProviderSafeContext,
  projectOutcomeArlWorkingDraftCandidate,
} from './outcomeArlMeaningReviewProviderSafeContextService.js'

const SHA256_PATTERN = /^[a-f0-9]{64}$/
const REQUIRED_DIMENSIONS = Object.freeze([
  'ANALYTICAL_STRENGTH',
  'COHERENCE',
  'PRIORITISATION',
  'EVIDENCE_USE',
  'DECISION_USEFULNESS',
])

const text = (value) => String(value ?? '').trim()
const lower = (value) => text(value).toLowerCase()
const toId = (value) => value?.toString ? value.toString() : text(value)
const toPlain = (value) => value?.toObject ? value.toObject({ depopulate: true }) : value
const execQuery = async (query) => (typeof query?.lean === 'function' ? query.lean() : query)

const error = (message, details = {}) => Object.assign(new Error(message), {
  status: 409,
  code: 'OUTCOME_ARL_MEANING_REVIEW_INVALID',
  details: { reason: 'OUTCOME_ARL_MEANING_REVIEW_INVALID', ...details },
})

const COMPARISON_VERSION = 'dev-paragraph-comparison.v1'
const SECOND_COMPARISON_VERSION = 'dev-paragraph-comparison.v2'
const THIRD_COMPARISON_VERSION = 'dev-paragraph-comparison.v3'
const REUSABLE_COMPARISON_VERSION = 'dev-paragraph-comparison.v4'
const OVERALL_COMPARISON_VERSION = 'dev-paragraph-comparison.v5'
const CURRENT_FAILURE_COMPARISON_VERSION = 'dev-paragraph-comparison.v6'
const OVERALL_TARGET_DIMENSIONS = ['PRIORITISATION', 'DECISION_USEFULNESS']
const overallComparisonVersions = [OVERALL_COMPARISON_VERSION, CURRENT_FAILURE_COMPARISON_VERSION]
const reusableComparisonVersions = [REUSABLE_COMPARISON_VERSION, ...overallComparisonVersions]
const currentFailureDimensions = review => REQUIRED_DIMENSIONS.filter(dimension => review.findings.some(row => row.dimension === dimension && row.status === 'FAIL'))
const COMPARISON_VALIDATION_LIMIT = 32
const comparisonHistoryError = (reason, message) => error(message, { reason })
const COMPARISON_CLASS = 'DEV_TEST_COMPARISON_ONLY'
const SAVED_REVIEW_VERSION = 'dev-saved-comparison-review.v1'
const RELATIONSHIP_REVIEW_VERSION = 'dev-saved-comparison-review.v2'
const BASELINE_REPEAT_VERSION = 'dev-comparison-baseline-repeat.v1'
const SAVED_REVIEW_CLASS = 'DEV_TEST_COMPARISON_REVIEW_ONLY'
export const developmentParagraphComparisonEnabled = () => ['development', 'test'].includes(env.nodeEnv)
  && ['development', 'test'].includes(env.appEnv)
const comparisonKey = value => reusableComparisonVersions.includes(value.contractVersion)
  ? `DEV_ARL_COMPARISON_SUCCESSOR:${value.sessionId}:${value.parent.comparisonFingerprint}`
  : `DEV_ARL_COMPARISON:${value.sessionId}:${value.workingDraftStageExecutionId}:${value.dimension}:${value.comparisonFingerprint.slice(0, 24)}`
const readComparisonRecord = async (model, filter, sort = null, projection = undefined) => {
  let query = model.findOne(filter, projection)
  if (sort && typeof query?.sort === 'function') query = query.sort(sort)
  if (typeof query?.maxTimeMS === 'function') query = query.maxTimeMS(5000)
  return execQuery(query)
}
const comparisonMethodFingerprint = plan => {
  const assignment = plan.payload.stagePlan.find(row => row.stageKey === 'ARL_MEANING_REVIEW')
  const selected = plan.payload.resolution.selectedPacks.filter(row => assignment?.assignedActivationIds.includes(row.activationId))
  if (selected.length !== 1 || selected[0].packType !== 'ARL') throw error('Comparison method binding is unavailable.')
  const { packId, versionId, semanticVersion, contentHash } = selected[0]
  return hashOutcomeQualityStageValue({ packId, versionId, semanticVersion, contentHash })
}

const inlineQuotationTokens = value => {
  const tokens = []; let start = -1
  for (let i = 0; i < value.length; i += 1) {
    if (value[i] === '“') { if (start >= 0) throw error('Comparison quotation framing is invalid.'); start = i }
    if (value[i] === '”') {
      if (start < 0) throw error('Comparison quotation framing is invalid.')
      if (!value.slice(start + 1, i).trim()) throw error('Comparison quotation framing is invalid.')
      tokens.push(value.slice(start, i + 1)); start = -1
    }
  }
  if (start >= 0) throw error('Comparison quotation framing is invalid.')
  return tokens
}
const applyComparisonParagraph = ({ candidate, projection, edit, preserved = [], interpretationBefore = false, preserveInlineQuotes = false }) => {
  const section = candidate.sections.find(row => row.sectionKey === edit.sectionKey)
  const ledger = projection.sectionLedger.find(row => row.targetSectionKey === edit.sectionKey)
  if (!section || ledger?.status !== 'SOURCE_ASSERTION_CONTEXT'
    || [edit.before, edit.after].some(value => typeof value !== 'string' || !value.trim() || Buffer.byteLength(value, 'utf8') > 4096)
    || edit.before === edit.after || section.content.split(edit.before).length !== 2) throw error('Comparison requires one exact authored paragraph edit.')
  const at = section.content.indexOf(edit.before), end = at + edit.before.length
  for (const change of preserved.filter(row => row.sectionKey === edit.sectionKey)) {
    const preservedAt = section.content.indexOf(change.after)
    if (section.content.split(change.after).length !== 2 || (at < preservedAt + change.after.length && end > preservedAt)) throw error('The next comparison cannot alter an earlier saved edit.')
  }
  const footer = section.content.indexOf('\n\nCaptured source citations ('), prefixEnd = section.content.indexOf('\n\n') + 2
  const openQuote = section.content.slice(0, at).lastIndexOf('“') > section.content.slice(0, at).lastIndexOf('”')
  if (at < prefixEnd || (at && section.content[at - 1] !== '\n') || (end < section.content.length && section.content[end] !== '\n')
    || openQuote || (!interpretationBefore && /[“”]/.test(edit.before)) || /\r?\n[\t ]*\r?\n/.test(edit.before)
    || (interpretationBefore && !preserveInlineQuotes && /[“”]/.test(edit.before) && !/^Interpretation(?: for [^\r\n:]{1,80})?:/.test(edit.before))
    || (interpretationBefore && /^[\t ]*(?:[-*][\t ]+)?Excerpt from [^\r\n:]{1,300}:/m.test(edit.before))
    || /^[\t ]*(?:>|(?:[-*][\t ]+)?From [^\r\n:]{1,300}:)/m.test(edit.before) || (footer >= 0 && end > footer)
    || /Captured source citations|Source-grounded interpretation \(not independently verified\):/.test(edit.after)) throw error('Comparison cannot replace quotations, citations or role labels.')
  if (preserveInlineQuotes) {
    const beforeTokens = inlineQuotationTokens(edit.before), afterTokens = inlineQuotationTokens(edit.after)
    if (JSON.stringify(beforeTokens) !== JSON.stringify(afterTokens)
      || (beforeTokens.length && !/[\p{L}\p{N}]/u.test(beforeTokens.reduce((prose, token) => prose.replace(token, ''), edit.before)))) throw error('Comparison must preserve inline quotations exactly.')
  }
  const sourceQuoteFrame = /^[\t ]*(?:[-*][\t ]+)?(?:(Excerpt from)|From) [^\r\n:]{1,300}:[\t ]*“/m.test(edit.after)
  if (/[“”]/.test(edit.after) && (!preserveInlineQuotes || sourceQuoteFrame)) assertNativeSectionDirectQuotes(edit.after, section.claims.map(row => row.statement))
  section.content = section.content.slice(0, at) + edit.after + section.content.slice(end)
  assertEvidenceToMeaningBoundedProviderOutput({ projection, output: candidate })
}

export const prepareDevelopmentParagraphComparison = ({ plan, sourceStage, existingArl, sessionId, messageId, edit, parent = null }) => {
  if (!developmentParagraphComparisonEnabled() || !/^out_sess_[a-f0-9-]{36}$/.test(sessionId || '')
    || !/^out_msg_plan_[a-f0-9]{64}$/.test(messageId || '') || edit?.dimension !== 'ANALYTICAL_STRENGTH'
    || sourceStage.stageExecutionId !== edit.workingDraftStageExecutionId
    || sourceStage.outputFingerprint !== edit.expectedWorkingDraftOutputFingerprint
    || existingArl?.stageKey !== 'ARL_MEANING_REVIEW' || existingArl.status !== 'FAILED'
    || existingArl.failure?.failureCode !== 'ARL_MEANING_REVIEW_REQUIRED_CHANGE'
    || existingArl.stageExecutionId !== edit.arlStageExecutionId || existingArl.attemptFingerprint !== edit.expectedArlAttemptFingerprint
    || existingArl.planFingerprint !== plan.planFingerprint || existingArl.requestId !== plan.requestId
    || existingArl.inputSnapshot?.sourceStage?.stageExecutionId !== sourceStage.stageExecutionId
    || existingArl.inputSnapshot.sourceStage.outputFingerprint !== sourceStage.outputFingerprint
    || existingArl.inputSnapshot.sourceStage.attemptFingerprint !== sourceStage.attemptFingerprint) throw error('Comparison parent is unavailable or stale.')
  const projection = readRuntimeEvidenceToMeaningProviderProjection(plan)
  if (projection?.mode !== 'NATIVE_SOURCE_ASSERTIONS' || !projection.nativeDraftAuthoring) throw error('Comparison requires an authored native source draft.')
  assertWorkingDraft({ sourceStage, plan, runtimeInstanceId: plan.runtimeInstanceId })
  assertNativeWorkingDraftWitness(sourceStage.inputSnapshot.evidenceToMeaning, sourceStage.outputSnapshot)
  const sourceCandidate = projectOutcomeArlWorkingDraftCandidate(sourceStage.outputSnapshot)
  if (parent ? parent.receipt.contractVersion !== COMPARISON_VERSION
    || edit.parentComparisonFingerprint !== parent.receipt.comparisonFingerprint
    || edit.expectedParentCandidateHash !== parent.receipt.candidateHash
    || parent.receipt.sourceCandidateHash !== hashOutcomeQualityStageValue(sourceCandidate)
    || parent.receipt.candidateHash !== hashOutcomeQualityStageValue(parent.receipt.candidate)
    : edit.parentComparisonFingerprint || edit.expectedParentCandidateHash) throw error('The saved comparison basis is unavailable or stale.')
  const candidate = JSON.parse(JSON.stringify(parent ? parent.receipt.candidate : sourceCandidate))
  applyComparisonParagraph({ candidate, projection, edit, preserved: parent ? [parent.receipt] : [] })
  const receipt = {
    contractVersion: parent ? SECOND_COMPARISON_VERSION : COMPARISON_VERSION, classification: COMPARISON_CLASS,
    tenantId: toId(plan.tenantId), customerId: toId(plan.customerId), runtimeInstanceId: toId(plan.runtimeInstanceId),
    sessionId, messageId, requestId: plan.requestId, planId: plan.planId, planFingerprint: plan.planFingerprint,
    workingDraftStageExecutionId: sourceStage.stageExecutionId, workingDraftOutputFingerprint: sourceStage.outputFingerprint,
    workingDraftAttemptFingerprint: sourceStage.attemptFingerprint, arlStageExecutionId: existingArl.stageExecutionId,
    arlAttemptFingerprint: existingArl.attemptFingerprint, dimension: edit.dimension, sectionKey: edit.sectionKey,
    before: edit.before, after: edit.after, sourceCandidateHash: hashOutcomeQualityStageValue(sourceCandidate),
    candidateHash: hashOutcomeQualityStageValue(candidate), methodFingerprint: comparisonMethodFingerprint(plan),
    ...(parent ? { parent: { runtimeArtifactId: parent.runtimeArtifactId, executionId: parent.executionId,
      comparisonFingerprint: parent.receipt.comparisonFingerprint, candidateHash: parent.receipt.candidateHash } } : {}),
  }
  return { ...receipt, comparisonFingerprint: hashOutcomeQualityStageValue(receipt), candidate }
}

const safeComparisonReview = output => {
  const review = normalizeOutcomeArlProviderReview(output)
  review.findings.forEach(row => assertOutcomeSelectedDocumentPrivacy(row.finding))
  if (review.findings.some(row => /\b(?:grr_exec_|grr_art_|resp_)[A-Za-z0-9_-]+/.test(row.finding))) throw error('Comparison review is unavailable.')
  return review
}
const comparisonResult = (receipt, output, createdAt, changes = null) => {
  const review = safeComparisonReview(output)
  return { classification: COMPARISON_CLASS, comparisonFingerprint: receipt.comparisonFingerprint,
    sourceCandidateHash: receipt.sourceCandidateHash, candidateHash: receipt.candidateHash,
    sectionKey: receipt.sectionKey, before: receipt.before, after: receipt.after,
    createdAt: new Date(createdAt).toISOString(), changes: changes || [{ sequence: 1, sectionKey: receipt.sectionKey, before: receipt.before, after: receipt.after }],
    basis: null, previousComparisons: [], reviewFingerprint: null, revisionNumber: (changes || []).length || 1, review }
}

const comparisonArtifactProjection = { tenantId: 1, customerId: 1, runtimeInstanceId: 1, status: 1,
  executionId: 1, runtimeArtifactId: 1, createdAt: 1, generatedAt: 1, generatedOutput: 1,
  'safeJson.output': 1, 'safeJson.metadata.developmentComparison': 1 }
const comparisonArtifactFilter = ({ plan, sourceStage, sessionId }) => ({
  tenantId: plan.tenantId, customerId: plan.customerId, runtimeInstanceId: plan.runtimeInstanceId,
  outputTypeKey: 'ARL_MEANING_REVIEW', status: 'GENERATED',
  'safeJson.metadata.developmentComparison.sessionId': sessionId,
  'safeJson.metadata.developmentComparison.requestId': plan.requestId,
  'safeJson.metadata.developmentComparison.planId': plan.planId,
  'safeJson.metadata.developmentComparison.workingDraftStageExecutionId': sourceStage.stageExecutionId,
})
const comparisonEdit = receipt => ({ dimension: receipt.dimension,
  ...(overallComparisonVersions.includes(receipt.contractVersion) ? { action: receipt.action, targetDimensions: receipt.targetDimensions } : {}),
  workingDraftStageExecutionId: receipt.workingDraftStageExecutionId, expectedWorkingDraftOutputFingerprint: receipt.workingDraftOutputFingerprint,
  arlStageExecutionId: receipt.arlStageExecutionId, expectedArlAttemptFingerprint: receipt.arlAttemptFingerprint,
  sectionKey: receipt.sectionKey, before: receipt.before, after: receipt.after,
  ...(receipt.parent ? { parentComparisonFingerprint: receipt.parent.comparisonFingerprint, expectedParentCandidateHash: receipt.parent.candidateHash } : {}) })

const verifySavedComparison = async ({ artifact, prepared, plan, executions, changes }) => {
  const receipt = artifact?.safeJson?.metadata?.developmentComparison
  if (!receipt || Buffer.byteLength(JSON.stringify(receipt)) > 150000 || artifact.status !== 'GENERATED'
    || ['tenantId', 'customerId', 'runtimeInstanceId'].some(key => toId(artifact[key]) !== toId(plan[key]))
    || !/^grr_exec_[a-f0-9-]{36}$/.test(artifact.executionId || '') || !/^grr_art_[a-f0-9-]{36}$/.test(artifact.runtimeArtifactId || '')) throw error('Saved comparison artifact is unavailable.')
  const { reviewHash, ...stored } = receipt
  if (hashOutcomeQualityStageValue(stored) !== hashOutcomeQualityStageValue(prepared)
    || reviewHash !== hashOutcomeQualityStageValue(artifact.generatedOutput)
    || hashOutcomeQualityStageValue(artifact.safeJson.output) !== reviewHash) throw error('Saved comparison receipt is invalid.')
  const execution = await readComparisonRecord(executions, { tenantId: plan.tenantId, customerId: plan.customerId,
    runtimeInstanceId: plan.runtimeInstanceId, executionId: artifact.executionId, status: 'COMPLETED', idempotencyKey: comparisonKey(prepared) },
  null, { tenantId: 1, customerId: 1, runtimeInstanceId: 1, status: 1, artifactIds: 1 })
  if (!execution || execution.status !== 'COMPLETED' || ['tenantId', 'customerId', 'runtimeInstanceId'].some(key => toId(execution[key]) !== toId(plan[key]))
    || !execution.artifactIds?.includes(artifact.runtimeArtifactId)) throw error('Saved comparison execution is unavailable.')
  const reviewFingerprint = hashOutcomeQualityStageValue({ comparisonFingerprint: prepared.comparisonFingerprint, candidateHash: prepared.candidateHash,
    reviewHash, executionId: artifact.executionId, runtimeArtifactId: artifact.runtimeArtifactId })
  return { receipt: prepared, executionId: artifact.executionId, runtimeArtifactId: artifact.runtimeArtifactId, changes, reviewFingerprint,
    result: { ...comparisonResult(prepared, artifact.generatedOutput, artifact.createdAt || artifact.generatedAt, changes), reviewFingerprint } }
}

// A fixed original→first→second replay, never an arbitrary-depth revision walk.
const validateSavedComparison = async ({ artifact, plan, sourceStage, existingArl, sessionId, messageId, artifacts, executions }) => {
  const receipt = artifact?.safeJson?.metadata?.developmentComparison
  if (reusableComparisonVersions.includes(receipt?.contractVersion)) return validateReusableComparison({ artifact, plan, sourceStage, existingArl, sessionId, messageId, artifacts, executions })
  if (receipt?.contractVersion === THIRD_COMPARISON_VERSION) return validateThirdComparison({ artifact, plan, sourceStage, existingArl, sessionId, messageId, artifacts, executions })
  if (!receipt || ![COMPARISON_VERSION, SECOND_COMPARISON_VERSION].includes(receipt.contractVersion)) throw error('Saved comparison version is unavailable.')
  const context = { plan, sourceStage, existingArl, sessionId, messageId }
  let parent = null
  if (receipt.contractVersion === SECOND_COMPARISON_VERSION) {
    const ref = receipt.parent
    if (!ref || Object.keys(ref).sort().join(',') !== 'candidateHash,comparisonFingerprint,executionId,runtimeArtifactId'
      || !/^grr_art_[a-f0-9-]{36}$/.test(ref.runtimeArtifactId || '') || !/^grr_exec_[a-f0-9-]{36}$/.test(ref.executionId || '')
      || ref.runtimeArtifactId === artifact.runtimeArtifactId || ref.executionId === artifact.executionId
      || ref.comparisonFingerprint === receipt.comparisonFingerprint || !SHA256_PATTERN.test(ref.comparisonFingerprint || '') || !SHA256_PATTERN.test(ref.candidateHash || '')) throw error('Saved comparison parent is invalid.')
    const firstArtifact = await readComparisonRecord(artifacts, { ...comparisonArtifactFilter(context), runtimeArtifactId: ref.runtimeArtifactId,
      executionId: ref.executionId }, null, comparisonArtifactProjection)
    const first = firstArtifact?.safeJson?.metadata?.developmentComparison
    if (first?.contractVersion !== COMPARISON_VERSION || first.comparisonFingerprint !== ref.comparisonFingerprint || first.candidateHash !== ref.candidateHash) throw error('The exact first comparison is unavailable.')
    const preparedFirst = prepareDevelopmentParagraphComparison({ ...context, edit: comparisonEdit(first) })
    parent = await verifySavedComparison({ artifact: firstArtifact, prepared: preparedFirst, plan, executions,
      changes: [{ sequence: 1, sectionKey: first.sectionKey, before: first.before, after: first.after }] })
  }
  const prepared = prepareDevelopmentParagraphComparison({ ...context, edit: comparisonEdit(receipt), parent })
  const changes = [...(parent?.changes || []), { sequence: parent ? 2 : 1, sectionKey: prepared.sectionKey, before: prepared.before, after: prepared.after }]
  return { ...await verifySavedComparison({ artifact, prepared, plan, executions, changes }), parentComparison: parent }
}

const savedReviewKey = receipt => `DEV_ARL_COMPARISON_REVIEW:${receipt.sessionId}:${receipt.reviewFingerprint}`
const emptySavedReview = status => ({ status, reviewFingerprint: null, comparisonFingerprint: null, candidateHash: null,
  transportVersion: null, presentationFingerprint: null, createdAt: null, review: null, previousReviews: [] })
const prepareSavedComparisonReview = ({ parent, plan, edit = null, transportVersion = AUTHORED_NATIVE_ARL_TRANSPORT_VERSION, previousReview = null }) => {
  const basis = parent?.receipt
  if (basis?.contractVersion !== SECOND_COMPARISON_VERSION || parent.changes.length !== 2
    || basis.methodFingerprint !== comparisonMethodFingerprint(plan)
    || (edit && (edit.action !== 'REVIEW_SAVED' || edit.dimension !== 'COHERENCE'
      || edit.parentComparisonFingerprint !== basis.comparisonFingerprint || edit.expectedParentCandidateHash !== basis.candidateHash
      || edit.workingDraftStageExecutionId !== basis.workingDraftStageExecutionId
      || edit.expectedWorkingDraftOutputFingerprint !== basis.workingDraftOutputFingerprint
      || edit.arlStageExecutionId !== basis.arlStageExecutionId || edit.expectedArlAttemptFingerprint !== basis.arlAttemptFingerprint))) {
    throw error('Reload the exact saved two-edit comparison before re-review.')
  }
  if (![AUTHORED_NATIVE_ARL_TRANSPORT_VERSION, NATIVE_CITATION_RECONCILIATION_TRANSPORT_VERSION].includes(transportVersion)
    || (transportVersion === NATIVE_CITATION_RECONCILIATION_TRANSPORT_VERSION && (!previousReview
      || !/^grr_art_[a-f0-9-]{36}$/.test(previousReview.runtimeArtifactId || '') || !/^grr_exec_[a-f0-9-]{36}$/.test(previousReview.executionId || '')
      || !SHA256_PATTERN.test(previousReview.reviewFingerprint || '')))) throw error('The previous saved review is unavailable.')
  const receipt = { contractVersion: SAVED_REVIEW_VERSION, classification: SAVED_REVIEW_CLASS,
    ...Object.fromEntries(['tenantId', 'customerId', 'runtimeInstanceId', 'sessionId', 'messageId', 'requestId', 'planId', 'planFingerprint',
      'workingDraftStageExecutionId', 'workingDraftOutputFingerprint', 'workingDraftAttemptFingerprint', 'arlStageExecutionId',
      'arlAttemptFingerprint', 'sourceCandidateHash', 'candidateHash', 'comparisonFingerprint', 'methodFingerprint'].map(key => [key, basis[key]])),
    dimension: 'COHERENCE', transportVersion,
    parent: { runtimeArtifactId: parent.runtimeArtifactId, executionId: parent.executionId,
      comparisonFingerprint: basis.comparisonFingerprint, candidateHash: basis.candidateHash },
    ...(transportVersion === NATIVE_CITATION_RECONCILIATION_TRANSPORT_VERSION ? { previousReview } : {}) }
  return { ...receipt, reviewFingerprint: hashOutcomeQualityStageValue(receipt) }
}
const savedReviewFilter = ({ plan, sessionId }) => ({ tenantId: plan.tenantId, customerId: plan.customerId, runtimeInstanceId: plan.runtimeInstanceId,
  outputTypeKey: 'ARL_MEANING_REVIEW', status: 'GENERATED', 'safeJson.metadata.developmentComparisonReview.sessionId': sessionId,
  'safeJson.metadata.developmentComparisonReview.requestId': plan.requestId, 'safeJson.metadata.developmentComparisonReview.planId': plan.planId })
const savedReviewProjection = { tenantId: 1, customerId: 1, runtimeInstanceId: 1, status: 1, executionId: 1, runtimeArtifactId: 1,
  createdAt: 1, generatedAt: 1, generatedOutput: 1, 'safeJson.output': 1, 'safeJson.metadata.developmentComparisonReview': 1,
  'safeJson.metadata.transportReceipt': 1 }
const verifySavedComparisonReview = async ({ artifact, prepared, plan, executions }) => {
  const receipt = artifact?.safeJson?.metadata?.developmentComparisonReview
  if (!receipt || Buffer.byteLength(JSON.stringify(receipt)) > 20000 || artifact.status !== 'GENERATED'
    || ['tenantId', 'customerId', 'runtimeInstanceId'].some(key => toId(artifact[key]) !== toId(plan[key]))
    || !/^grr_exec_[a-f0-9-]{36}$/.test(artifact.executionId || '') || !/^grr_art_[a-f0-9-]{36}$/.test(artifact.runtimeArtifactId || '')) throw error('Saved re-review artifact is unavailable.')
  const { reviewHash, ...stored } = receipt
  const transport = assertOutcomeArlTransportReceipt(artifact.safeJson.metadata.transportReceipt, { succeeded: true })
  if (hashOutcomeQualityStageValue(stored) !== hashOutcomeQualityStageValue(prepared)
    || reviewHash !== hashOutcomeQualityStageValue(artifact.generatedOutput) || hashOutcomeQualityStageValue(artifact.safeJson.output) !== reviewHash
    || transport.transportVersion !== prepared.transportVersion) throw error('Saved re-review receipt is invalid.')
  const execution = await readComparisonRecord(executions, { tenantId: plan.tenantId, customerId: plan.customerId,
    runtimeInstanceId: plan.runtimeInstanceId, executionId: artifact.executionId, status: 'COMPLETED', idempotencyKey: savedReviewKey(prepared) },
  null, { tenantId: 1, customerId: 1, runtimeInstanceId: 1, status: 1, artifactIds: 1 })
  if (!execution || execution.status !== 'COMPLETED' || ['tenantId', 'customerId', 'runtimeInstanceId'].some(key => toId(execution[key]) !== toId(plan[key]))
    || !execution.artifactIds?.includes(artifact.runtimeArtifactId)) throw error('Saved re-review execution is unavailable.')
  return { status: 'AVAILABLE', reviewFingerprint: prepared.reviewFingerprint, comparisonFingerprint: prepared.comparisonFingerprint,
    candidateHash: prepared.candidateHash, transportVersion: prepared.transportVersion, presentationFingerprint: prepared.presentationFingerprint || null,
    createdAt: new Date(artifact.createdAt || artifact.generatedAt).toISOString(), review: safeComparisonReview(artifact.generatedOutput) }
}

// Fixed historical v3→v4 validation; no presentation successor can be its parent.
const loadLegacySavedComparisonReviews = async ({ saved, parent, plan, sessionId, artifacts, executions }) => {
  const receipt = saved.safeJson?.metadata?.developmentComparisonReview
  const version = receipt?.transportVersion
  if (receipt?.contractVersion !== SAVED_REVIEW_VERSION || ![AUTHORED_NATIVE_ARL_TRANSPORT_VERSION, NATIVE_CITATION_RECONCILIATION_TRANSPORT_VERSION].includes(version)) throw error('Saved review version is unavailable.')
  if (version === NATIVE_CITATION_RECONCILIATION_TRANSPORT_VERSION && (!receipt.previousReview
    || Object.keys(receipt.previousReview).sort().join(',') !== 'executionId,reviewFingerprint,runtimeArtifactId'
    || !/^grr_art_[a-f0-9-]{36}$/.test(receipt.previousReview.runtimeArtifactId || '')
    || !/^grr_exec_[a-f0-9-]{36}$/.test(receipt.previousReview.executionId || '')
    || !SHA256_PATTERN.test(receipt.previousReview.reviewFingerprint || '')
    || receipt.previousReview.runtimeArtifactId === saved.runtimeArtifactId || receipt.previousReview.executionId === saved.executionId)) throw error('Saved prior review identity is invalid.')
  const prior = version === AUTHORED_NATIVE_ARL_TRANSPORT_VERSION ? saved : await readComparisonRecord(artifacts, {
    ...savedReviewFilter({ plan, sessionId }), runtimeArtifactId: receipt.previousReview?.runtimeArtifactId,
    executionId: receipt.previousReview?.executionId, 'safeJson.metadata.developmentComparisonReview.transportVersion': AUTHORED_NATIVE_ARL_TRANSPORT_VERSION,
  }, null, savedReviewProjection)
  const preparedPrior = prepareSavedComparisonReview({ parent, plan })
  const priorResult = await verifySavedComparisonReview({ artifact: prior, prepared: preparedPrior, plan, executions })
  const previousReview = { runtimeArtifactId: prior.runtimeArtifactId, executionId: prior.executionId, reviewFingerprint: priorResult.reviewFingerprint }
  const prepared = version === AUTHORED_NATIVE_ARL_TRANSPORT_VERSION ? preparedPrior
    : prepareSavedComparisonReview({ parent, plan, transportVersion: version, previousReview })
  const result = version === AUTHORED_NATIVE_ARL_TRANSPORT_VERSION ? { ...priorResult, previousReviews: [] }
    : { ...await verifySavedComparisonReview({ artifact: saved, prepared, plan, executions }), previousReviews: [priorResult] }
  return { result, previousReview, targetVersion: NATIVE_CITATION_RECONCILIATION_TRANSPORT_VERSION, profilePrior: { artifact: saved, prepared },
    targetPresentationFingerprint: version === NATIVE_CITATION_RECONCILIATION_TRANSPORT_VERSION ? OUTCOME_ARL_RELATIONSHIP_PRESENTATION_FINGERPRINT : null }
}

const prepareRelationshipReview = prior => {
  if (prior?.prepared.contractVersion !== SAVED_REVIEW_VERSION || prior.prepared.transportVersion !== NATIVE_CITATION_RECONCILIATION_TRANSPORT_VERSION) throw error('The exact prior v4 review is unavailable.')
  const receipt = { ...prior.prepared, contractVersion: RELATIONSHIP_REVIEW_VERSION,
    presentationFingerprint: OUTCOME_ARL_RELATIONSHIP_PRESENTATION_FINGERPRINT,
    previousReview: { runtimeArtifactId: prior.artifact.runtimeArtifactId, executionId: prior.artifact.executionId, reviewFingerprint: prior.prepared.reviewFingerprint } }
  delete receipt.reviewFingerprint
  return { ...receipt, reviewFingerprint: hashOutcomeQualityStageValue(receipt) }
}
// One fixed presentation successor, preserving the actual v3 and original v4 results.
const loadSavedComparisonReviews = async context => {
  const { plan, sessionId, artifacts, executions } = context
  const saved = context.heldReviewArtifact || await readComparisonRecord(artifacts, savedReviewFilter({ plan, sessionId }), { createdAt: -1, _id: -1 }, savedReviewProjection)
  if (!saved) return { result: emptySavedReview('NOT_RECORDED'), targetVersion: AUTHORED_NATIVE_ARL_TRANSPORT_VERSION,
    previousReview: null, targetPresentationFingerprint: null }
  const receipt = saved.safeJson?.metadata?.developmentComparisonReview
  if (receipt?.contractVersion !== RELATIONSHIP_REVIEW_VERSION) {
    const legacy = await loadLegacySavedComparisonReviews({ ...context, saved })
    return { ...legacy, latestReview: legacy.profilePrior }
  }
  const ref = receipt.previousReview
  if (!ref || Object.keys(ref).sort().join(',') !== 'executionId,reviewFingerprint,runtimeArtifactId'
    || !/^grr_art_[a-f0-9-]{36}$/.test(ref.runtimeArtifactId || '') || !/^grr_exec_[a-f0-9-]{36}$/.test(ref.executionId || '')
    || !SHA256_PATTERN.test(ref.reviewFingerprint || '') || ref.runtimeArtifactId === saved.runtimeArtifactId || ref.executionId === saved.executionId) throw error('The original v4 review reference is invalid.')
  const originalV4 = await readComparisonRecord(artifacts, { ...savedReviewFilter({ plan, sessionId }), runtimeArtifactId: ref.runtimeArtifactId,
    executionId: ref.executionId, 'safeJson.metadata.developmentComparisonReview.contractVersion': SAVED_REVIEW_VERSION,
    'safeJson.metadata.developmentComparisonReview.transportVersion': NATIVE_CITATION_RECONCILIATION_TRANSPORT_VERSION }, null, savedReviewProjection)
  const legacy = await loadLegacySavedComparisonReviews({ ...context, saved: originalV4 })
  const prepared = prepareRelationshipReview(legacy.profilePrior)
  const priorResult = { ...legacy.result }; delete priorResult.previousReviews
  return { ...legacy, result: { ...await verifySavedComparisonReview({ artifact: saved, prepared, plan, executions }),
    previousReviews: [...legacy.result.previousReviews, priorResult] }, latestReview: { artifact: saved, prepared } }
}

const canCompareThird = (parent, reviews) => parent?.receipt.contractVersion === SECOND_COMPARISON_VERSION
  && parent.changes.length === 2 && reviews?.latestReview?.prepared.contractVersion === RELATIONSHIP_REVIEW_VERSION
  && reviews.latestReview.prepared.presentationFingerprint === OUTCOME_ARL_RELATIONSHIP_PRESENTATION_FINGERPRINT
  && reviews.result.review?.overallStatus === 'FAIL'
  && reviews.result.review.findings.some(row => row.dimension === 'COHERENCE' && row.status === 'FAIL')

const prepareThirdComparison = ({ parent, reviews, plan, edit }) => {
  const basis = parent?.receipt, review = reviews?.latestReview
  if (!developmentParagraphComparisonEnabled() || !canCompareThird(parent, reviews)
    || edit.action !== 'COMPARE_COHERENCE_PARAGRAPH' || edit.dimension !== 'COHERENCE'
    || edit.parentComparisonFingerprint !== basis.comparisonFingerprint || edit.expectedParentCandidateHash !== basis.candidateHash
    || edit.expectedReviewFingerprint !== review.prepared.reviewFingerprint
    || edit.workingDraftStageExecutionId !== basis.workingDraftStageExecutionId || edit.expectedWorkingDraftOutputFingerprint !== basis.workingDraftOutputFingerprint
    || edit.arlStageExecutionId !== basis.arlStageExecutionId || edit.expectedArlAttemptFingerprint !== basis.arlAttemptFingerprint) throw error('The third comparison basis is unavailable or stale.')
  const candidate = JSON.parse(JSON.stringify(basis.candidate)), projection = readRuntimeEvidenceToMeaningProviderProjection(plan)
  applyComparisonParagraph({ candidate, projection, edit, preserved: parent.changes, interpretationBefore: true })
  const receipt = { ...basis, contractVersion: THIRD_COMPARISON_VERSION, dimension: 'COHERENCE', sectionKey: edit.sectionKey,
    before: edit.before, after: edit.after, candidateHash: hashOutcomeQualityStageValue(candidate),
    parent: { runtimeArtifactId: parent.runtimeArtifactId, executionId: parent.executionId,
      comparisonFingerprint: basis.comparisonFingerprint, candidateHash: basis.candidateHash },
    reviewBasis: { runtimeArtifactId: review.artifact.runtimeArtifactId, executionId: review.artifact.executionId,
      reviewFingerprint: review.prepared.reviewFingerprint, presentationFingerprint: review.prepared.presentationFingerprint },
    transportVersion: NATIVE_CITATION_RECONCILIATION_TRANSPORT_VERSION, presentationFingerprint: OUTCOME_ARL_RELATIONSHIP_PRESENTATION_FINGERPRINT }
  delete receipt.candidate; delete receipt.comparisonFingerprint
  return { ...receipt, comparisonFingerprint: hashOutcomeQualityStageValue(receipt), candidate }
}

const validateThirdComparison = async context => {
  const { artifact, plan, artifacts, executions } = context, receipt = artifact.safeJson?.metadata?.developmentComparison
  const ref = receipt?.parent, reviewRef = receipt?.reviewBasis
  if (!ref || !reviewRef || !/^grr_art_[a-f0-9-]{36}$/.test(ref.runtimeArtifactId || '') || !/^grr_exec_[a-f0-9-]{36}$/.test(ref.executionId || '')
    || !/^grr_art_[a-f0-9-]{36}$/.test(reviewRef.runtimeArtifactId || '') || !/^grr_exec_[a-f0-9-]{36}$/.test(reviewRef.executionId || '')
    || ref.runtimeArtifactId === artifact.runtimeArtifactId || ref.executionId === artifact.executionId
    || ref.comparisonFingerprint === receipt.comparisonFingerprint || !SHA256_PATTERN.test(ref.comparisonFingerprint || '')
    || !SHA256_PATTERN.test(ref.candidateHash || '') || !SHA256_PATTERN.test(reviewRef.reviewFingerprint || '')) throw error('The third comparison parent is invalid.')
  const held = await readComparisonRecord(artifacts, { ...comparisonArtifactFilter(context), runtimeArtifactId: ref.runtimeArtifactId,
    executionId: ref.executionId }, null, comparisonArtifactProjection)
  if (held?.safeJson?.metadata?.developmentComparison?.contractVersion !== SECOND_COMPARISON_VERSION) throw error('The exact two-edit comparison is unavailable.')
  const parent = await validateSavedComparison({ ...context, artifact: held })
  const heldReviewArtifact = await readComparisonRecord(artifacts, { ...savedReviewFilter(context), runtimeArtifactId: reviewRef.runtimeArtifactId,
    executionId: reviewRef.executionId }, null, savedReviewProjection)
  if (!heldReviewArtifact) throw error('The exact scoped review is unavailable.')
  const reviews = await loadSavedComparisonReviews({ ...context, parent, heldReviewArtifact })
  const prepared = prepareThirdComparison({ parent, reviews, plan, edit: { ...comparisonEdit(receipt),
    action: 'COMPARE_COHERENCE_PARAGRAPH', expectedReviewFingerprint: reviewRef.reviewFingerprint } })
  const changes = [...parent.changes, { sequence: 3, sectionKey: prepared.sectionKey, before: prepared.before, after: prepared.after }]
  const verified = await verifySavedComparison({ artifact, prepared, plan, executions, changes })
  return { ...verified, parentComparison: parent, result: { ...verified.result,
    basis: { comparisonFingerprint: parent.receipt.comparisonFingerprint, candidateHash: parent.receipt.candidateHash,
      reviewFingerprint: reviews.latestReview.prepared.reviewFingerprint }, previousComparisons: [parent.parentComparison.result, parent.result] } }
}

const assertUniqueComparisonSuccessor = async (context, parent, expectedArtifactId = null) => {
  const { artifacts, plan } = context
  const rows = await execQuery(artifacts.find({ ...comparisonArtifactFilter(context),
    'safeJson.metadata.developmentComparison.parent.comparisonFingerprint': parent.comparisonFingerprint,
    'safeJson.metadata.developmentComparison.parent.runtimeArtifactId': parent.runtimeArtifactId,
    'safeJson.metadata.developmentComparison.parent.candidateHash': parent.candidateHash },
  { tenantId: 1, customerId: 1, runtimeInstanceId: 1, executionId: 1, runtimeArtifactId: 1 }).limit(2).maxTimeMS(5000))
  if (!Array.isArray(rows) || rows.some(row => ['tenantId', 'customerId', 'runtimeInstanceId'].some(key => toId(row[key]) !== toId(plan[key])))) {
    throw comparisonHistoryError('HISTORY_UNAVAILABLE', 'Comparison successor history is unavailable.')
  }
  if (rows.length > 1) throw comparisonHistoryError('AMBIGUOUS_HISTORY', 'Comparison history has conflicting saved successors.')
  if (expectedArtifactId ? rows.length !== 1 || rows[0].runtimeArtifactId !== expectedArtifactId : rows.length !== 0) {
    throw comparisonHistoryError('HISTORY_UNAVAILABLE', 'Reload the current comparison before revising it.')
  }
}

const prepareReusableComparison = ({ parent, plan, edit, overallVersion = CURRENT_FAILURE_COMPARISON_VERSION }) => {
  const basis = parent?.receipt
  const overall = edit.action === 'COMPARE_REVIEW_PARAGRAPH'
  if (!developmentParagraphComparisonEnabled() || ![THIRD_COMPARISON_VERSION, ...reusableComparisonVersions].includes(basis?.contractVersion)
    || parent.changes.length >= COMPARISON_VALIDATION_LIMIT) throw comparisonHistoryError('TECHNICAL_LIMIT', 'The local comparison validation budget was reached.')
  const targets = overallVersion === OVERALL_COMPARISON_VERSION ? OVERALL_TARGET_DIMENSIONS : currentFailureDimensions(parent.result.review)
  const eligibleFocus = overall
    ? overallComparisonVersions.includes(overallVersion) && edit.dimension === 'OVERALL' && targets.length > 0
      && JSON.stringify(edit.targetDimensions) === JSON.stringify(targets)
      && targets.every(dimension => parent.result.review.findings.some(row => row.dimension === dimension && row.status === 'FAIL'))
    : !overallComparisonVersions.includes(basis.contractVersion) && edit.action === 'COMPARE_COHERENCE_PARAGRAPH' && edit.dimension === 'COHERENCE'
      && parent.result.review.findings.some(row => row.dimension === 'COHERENCE' && row.status === 'FAIL')
  if (parent.result.review.overallStatus !== 'FAIL' || !eligibleFocus
    || edit.parentComparisonFingerprint !== basis.comparisonFingerprint || edit.expectedParentCandidateHash !== basis.candidateHash
    || edit.expectedReviewFingerprint !== parent.reviewFingerprint || basis.methodFingerprint !== comparisonMethodFingerprint(plan)
    || edit.workingDraftStageExecutionId !== basis.workingDraftStageExecutionId || edit.expectedWorkingDraftOutputFingerprint !== basis.workingDraftOutputFingerprint
    || edit.arlStageExecutionId !== basis.arlStageExecutionId || edit.expectedArlAttemptFingerprint !== basis.arlAttemptFingerprint) throw error('The current comparison review is unavailable or stale.')
  const candidate = JSON.parse(JSON.stringify(basis.candidate)), projection = readRuntimeEvidenceToMeaningProviderProjection(plan)
  applyComparisonParagraph({ candidate, projection, edit, preserved: parent.changes.slice(0, 2), interpretationBefore: true, preserveInlineQuotes: overall })
  for (const protectedEdit of parent.changes.slice(0, 2)) if (candidate.sections.find(row => row.sectionKey === protectedEdit.sectionKey)?.content.split(protectedEdit.after).length !== 2) throw error('An earlier protected edit changed.')
  const receipt = { ...basis, contractVersion: overall ? overallVersion : REUSABLE_COMPARISON_VERSION, revisionNumber: parent.changes.length + 1,
    ...(overall ? { action: 'COMPARE_REVIEW_PARAGRAPH', targetDimensions: [...targets] } : {}),
    dimension: overall ? 'OVERALL' : 'COHERENCE', sectionKey: edit.sectionKey, before: edit.before, after: edit.after, candidateHash: hashOutcomeQualityStageValue(candidate),
    parent: { runtimeArtifactId: parent.runtimeArtifactId, executionId: parent.executionId,
      comparisonFingerprint: basis.comparisonFingerprint, candidateHash: basis.candidateHash },
    reviewBasis: { runtimeArtifactId: parent.runtimeArtifactId, executionId: parent.executionId, reviewFingerprint: parent.reviewFingerprint } }
  delete receipt.candidate; delete receipt.comparisonFingerprint
  return { ...receipt, comparisonFingerprint: hashOutcomeQualityStageValue(receipt), candidate }
}

const validateReusableComparison = async context => {
  const pending = [], seen = new Set()
  let artifact = context.artifact
  while (reusableComparisonVersions.includes(artifact?.safeJson?.metadata?.developmentComparison?.contractVersion)) {
    const receipt = artifact.safeJson.metadata.developmentComparison, ref = receipt.parent
    if (pending.length >= COMPARISON_VALIDATION_LIMIT - 3) throw comparisonHistoryError('TECHNICAL_LIMIT', 'The local comparison validation depth was exceeded.')
    if (Number.isSafeInteger(receipt.revisionNumber) && receipt.revisionNumber > COMPARISON_VALIDATION_LIMIT) throw comparisonHistoryError('TECHNICAL_LIMIT', 'The local comparison validation depth was exceeded.')
    if (seen.has(artifact.runtimeArtifactId) || seen.has(artifact.executionId) || !ref
      || !/^grr_art_[a-f0-9-]{36}$/.test(ref.runtimeArtifactId || '') || !/^grr_exec_[a-f0-9-]{36}$/.test(ref.executionId || '')
      || !SHA256_PATTERN.test(ref.comparisonFingerprint || '') || !SHA256_PATTERN.test(ref.candidateHash || '')
      || !Number.isSafeInteger(receipt.revisionNumber) || receipt.revisionNumber < 4 || receipt.revisionNumber > COMPARISON_VALIDATION_LIMIT) throw error('Comparison lineage is invalid.')
    seen.add(artifact.runtimeArtifactId); seen.add(artifact.executionId)
    await assertUniqueComparisonSuccessor(context, ref, artifact.runtimeArtifactId)
    pending.push(artifact)
    artifact = await readComparisonRecord(context.artifacts, { ...comparisonArtifactFilter(context), runtimeArtifactId: ref.runtimeArtifactId,
      executionId: ref.executionId }, null, comparisonArtifactProjection)
    if (!artifact) throw error('An exact comparison predecessor is unavailable.')
  }
  if (artifact?.safeJson?.metadata?.developmentComparison?.contractVersion !== THIRD_COMPARISON_VERSION) throw error('Comparison lineage has no verified third-comparison anchor.')
  let validated = await validateSavedComparison({ ...context, artifact })
  for (const current of pending.reverse()) {
    const stored = current.safeJson.metadata.developmentComparison
    const prepared = prepareReusableComparison({ parent: validated, plan: context.plan,
      overallVersion: stored.contractVersion,
      edit: { ...comparisonEdit(stored), action: overallComparisonVersions.includes(stored.contractVersion) ? stored.action : 'COMPARE_COHERENCE_PARAGRAPH', expectedReviewFingerprint: stored.reviewBasis?.reviewFingerprint } })
    const changes = [...validated.changes, { sequence: validated.changes.length + 1, sectionKey: prepared.sectionKey, before: prepared.before, after: prepared.after }]
    const verified = await verifySavedComparison({ artifact: current, prepared, plan: context.plan, executions: context.executions, changes })
    const previous = { ...validated.result, previousComparisons: [] }
    validated = { ...verified, parentComparison: validated, result: { ...verified.result,
      basis: { comparisonFingerprint: validated.receipt.comparisonFingerprint, candidateHash: validated.receipt.candidateHash,
        reviewFingerprint: validated.reviewFingerprint }, previousComparisons: [...validated.result.previousComparisons, previous] } }
  }
  return validated
}

// Per-request engineering budgets, not revision permission or Product quotas.
const validateComparisonHistory = async context => {
  const started = Date.now(); let bytes = Buffer.byteLength(JSON.stringify(context.artifact ?? null))
  const check = () => { if (Date.now() - started > 15000 || bytes > 5 * 1024 * 1024) throw comparisonHistoryError('TECHNICAL_LIMIT', 'The local comparison validation time or size budget was exceeded.') }
  const wrap = model => Object.fromEntries(['findOne', 'find'].map(method => [method, (...args) => {
    check(); let query = model[method](...args)
    const result = { lean: async () => { check(); const value = await execQuery(query); bytes += Buffer.byteLength(JSON.stringify(value ?? null)); check(); return value } }
    for (const operation of ['sort', 'limit', 'maxTimeMS']) result[operation] = (...values) => { if (typeof query?.[operation] === 'function') query = query[operation](...values); return result }
    return result
  }]))
  const bounded = { ...context, artifacts: wrap(context.artifacts), executions: wrap(context.executions) }
  const validated = await validateSavedComparison(bounded)
  if (validated.receipt.parent) await assertUniqueComparisonSuccessor(bounded, validated.receipt.parent, validated.runtimeArtifactId)
  check()
  return validated
}

const emptyBaselineRepeat = () => ({ status: 'UNAVAILABLE', canRepeat: false, original: null, repeat: null })
const assertBaselineTransport = (actual, expected) => {
  const validated = assertOutcomeArlTransportReceipt(actual, { succeeded: true })
  const baseline = assertOutcomeArlTransportReceipt(expected, { succeeded: true })
  if (Object.keys(baseline).some(key => validated[key] !== baseline[key])) throw error('The reconstructed request does not match the saved baseline.', { reason: 'BASELINE_TRANSPORT_MISMATCH' })
  return validated
}
const PRIORITY_ONLY_REVIEW_VERSION = 'dev-comparison-priority-instructions.v1'
const EXCERPT_REVIEW_VERSION = 'dev-comparison-priority-instructions.v2'
const CURRENTNESS_REVIEW_VERSION = 'dev-comparison-priority-instructions.v3'
const PRIORITY_REVIEW_VERSION = 'dev-comparison-priority-instructions.v4'
const PASSAGE_11_PARENT_CANDIDATE = 'f13351ddeb0821c803aa64bdc92955af01836740ea58a35e932a62ab9715eedc'
const SPONSOR_WORDING_PARENT_CANDIDATE = '0290bffd73b507aeadb1a51b242362898966c13d81b0b583f5a87519fa1b6862'
const CITATION_FOOTER_PARENT_CANDIDATE = 'a84f897c2f4e59db9fb171328e8422e8e85eb28966b0eb7c8f6f8dfc01e4cf18'
const SPONSOR_CLARIFICATION_PARENT_CANDIDATE = '9da6b7f52abeaedb98a7e4cff1ef24cbb120e9f9e0b52366c00a6da2357a71e6'
const PRIOR_REVIEW_VERSIONS = new Map([[EXCERPT_REVIEW_VERSION, PRIORITY_ONLY_REVIEW_VERSION], [CURRENTNESS_REVIEW_VERSION, EXCERPT_REVIEW_VERSION], [PRIORITY_REVIEW_VERSION, CURRENTNESS_REVIEW_VERSION]])
const PRIORITY_REVIEW_ACTION = 'REVIEW_SAVED_PRIORITY'
const SAME_CONTEXT_REVIEW = 'SAME_CONTEXT_REVISED_INSTRUCTIONS'
const assertPriorityReviewTransport = (actual, original) => {
  const receipt = assertOutcomeArlTransportReceipt(actual, { succeeded: true })
  const unchanged = ['contextHash', 'contextBytes', 'transportVersion', 'maxBytes', 'safetyMarginBytes']
  if (unchanged.some(key => receipt[key] !== original[key]) || receipt.payloadSha256 === original.payloadSha256) {
    throw error('The revised review must preserve the original context and change the request.')
  }
  return receipt
}
const baselineRepeatKey = receipt => receipt.contractVersion !== BASELINE_REPEAT_VERSION
  ? [receipt.contractVersion, receipt.sessionId, receipt.original.reviewFingerprint].join(':')
  : `DEV_ARL_BASELINE_REPEAT:${receipt.sessionId}:${receipt.original.reviewFingerprint}`
const baselineRepeatFilter = ({ plan, sessionId }) => ({ tenantId: plan.tenantId, customerId: plan.customerId,
  runtimeInstanceId: plan.runtimeInstanceId, status: 'GENERATED', outputTypeKey: 'ARL_MEANING_REVIEW',
  'safeJson.metadata.developmentComparisonBaselineRepeat.sessionId': sessionId,
  'safeJson.metadata.developmentComparisonBaselineRepeat.requestId': plan.requestId,
  'safeJson.metadata.developmentComparisonBaselineRepeat.planId': plan.planId })
const baselineRepeatProjection = { tenantId: 1, customerId: 1, runtimeInstanceId: 1, status: 1, executionId: 1, runtimeArtifactId: 1,
  createdAt: 1, generatedAt: 1, generatedOutput: 1, 'safeJson.output': 1, 'safeJson.provider': 1,
  'safeJson.metadata.transportReceipt': 1, 'safeJson.metadata.requestIdentity': 1, 'safeJson.metadata.configurationVersion': 1,
  'safeJson.metadata.developmentComparisonBaselineRepeat': 1 }

const readBaselineRepeat = async ({ parent, plan, sessionId, artifacts, executions, edit = null, providerDescriptor = null, correctedReview = false, reviewVersion = PRIORITY_REVIEW_VERSION }) => {
  const basis = parent?.receipt
  const contractVersion = correctedReview
    ? reviewVersion
    : BASELINE_REPEAT_VERSION
  const classification = correctedReview ? 'DEV_TEST_PRIORITY_REVIEW_ONLY' : 'DEV_TEST_BASELINE_REPEAT_ONLY'
  const verificationStatus = correctedReview ? SAME_CONTEXT_REVIEW : 'EXACT_REQUEST_MATCH'
  const eligible = correctedReview
    ? basis?.contractVersion === CURRENT_FAILURE_COMPARISON_VERSION && parent.changes.length === 28
    : basis?.contractVersion === REUSABLE_COMPARISON_VERSION
  if (!eligible || basis.transportVersion !== NATIVE_CITATION_RECONCILIATION_TRANSPORT_VERSION
    || basis.presentationFingerprint !== OUTCOME_ARL_RELATIONSHIP_PRESENTATION_FINGERPRINT
    || (edit && (edit.action !== (correctedReview ? PRIORITY_REVIEW_ACTION : 'REPEAT_SAVED_BASELINE') || edit.parentComparisonFingerprint !== basis.comparisonFingerprint
      || edit.expectedParentCandidateHash !== basis.candidateHash || edit.expectedReviewFingerprint !== parent.reviewFingerprint
      || edit.workingDraftStageExecutionId !== basis.workingDraftStageExecutionId || edit.expectedWorkingDraftOutputFingerprint !== basis.workingDraftOutputFingerprint
      || edit.arlStageExecutionId !== basis.arlStageExecutionId || edit.expectedArlAttemptFingerprint !== basis.arlAttemptFingerprint))) throw error('The exact saved baseline is unavailable or stale.')
  const originalArtifact = await readComparisonRecord(artifacts, { tenantId: plan.tenantId, customerId: plan.customerId,
    runtimeInstanceId: plan.runtimeInstanceId, executionId: parent.executionId, runtimeArtifactId: parent.runtimeArtifactId,
    outputTypeKey: 'ARL_MEANING_REVIEW', status: 'GENERATED' }, null, baselineRepeatProjection)
  const metadata = originalArtifact?.safeJson?.metadata, provider = originalArtifact?.safeJson?.provider
  let transportReceipt
  try { transportReceipt = assertOutcomeArlTransportReceipt(metadata?.transportReceipt, { succeeded: true }) }
  catch { throw error('The original baseline request receipt is unavailable.') }
  const reviewHash = hashOutcomeQualityStageValue(originalArtifact?.generatedOutput)
  if (!originalArtifact || originalArtifact.status !== 'GENERATED' || originalArtifact.executionId !== parent.executionId
    || originalArtifact.runtimeArtifactId !== parent.runtimeArtifactId || ['tenantId', 'customerId', 'runtimeInstanceId'].some(key => toId(originalArtifact[key]) !== toId(plan[key]))
    || transportReceipt.transportVersion !== basis.transportVersion || metadata.requestIdentity !== transportReceipt.payloadSha256
    || metadata.configurationVersion !== OUTCOME_ARL_MEANING_REVIEW_PROVIDER_CONFIG_VERSION
    || provider?.providerKey !== 'openai' || provider.model !== 'gpt-5.2' || provider.providerMode !== 'LIVE_TEST' || provider.liveProvider !== true
    || (providerDescriptor && (lower(providerDescriptor.providerKey) !== provider.providerKey || text(providerDescriptor.model) !== provider.model))
    || hashOutcomeQualityStageValue(originalArtifact.safeJson.output) !== reviewHash
    || hashOutcomeQualityStageValue({ comparisonFingerprint: basis.comparisonFingerprint, candidateHash: basis.candidateHash,
      reviewHash, executionId: parent.executionId, runtimeArtifactId: parent.runtimeArtifactId }) !== parent.reviewFingerprint) throw error('The original baseline request receipt is unavailable.')
  const priorVersion = PRIOR_REVIEW_VERSIONS.get(contractVersion)
  const prior = priorVersion ? (await readBaselineRepeat({ parent, plan, sessionId, artifacts, executions, correctedReview: true, reviewVersion: priorVersion })).dto : null
  const previous = prior?.repeat
  const previousReviews = previous ? [...(prior.previousReviews ?? []), previous] : []
  if (priorVersion && !previous) throw error('The prior saved revision 28 review is unavailable.')
  const body = { contractVersion, classification, ...(previous ? { previousReviewFingerprint: previous.repeatFingerprint } : {}),
    ...Object.fromEntries(['tenantId', 'customerId', 'runtimeInstanceId', 'sessionId', 'messageId', 'requestId', 'planId', 'planFingerprint',
      'workingDraftStageExecutionId', 'workingDraftOutputFingerprint', 'arlStageExecutionId', 'arlAttemptFingerprint', 'methodFingerprint', 'presentationFingerprint'].map(key => [key, basis[key]])),
    original: { runtimeArtifactId: parent.runtimeArtifactId, executionId: parent.executionId, comparisonFingerprint: basis.comparisonFingerprint,
      candidateHash: basis.candidateHash, reviewFingerprint: parent.reviewFingerprint, reviewHash, revisionNumber: parent.changes.length },
    transportReceipt, model: provider.model, configurationVersion: metadata.configurationVersion }
  const receipt = { ...body, repeatFingerprint: hashOutcomeQualityStageValue(body) }
  const original = { comparisonFingerprint: basis.comparisonFingerprint, candidateHash: basis.candidateHash,
    reviewFingerprint: parent.reviewFingerprint, revisionNumber: parent.changes.length, review: parent.result.review,
    transportReceipt, model: provider.model, configurationVersion: metadata.configurationVersion, presentationFingerprint: basis.presentationFingerprint }
  const saved = await readComparisonRecord(artifacts, { ...baselineRepeatFilter({ plan, sessionId }),
    'safeJson.metadata.developmentComparisonBaselineRepeat.contractVersion': contractVersion }, { createdAt: -1, _id: -1 }, baselineRepeatProjection)
  const state = { receipt, original, candidate: JSON.parse(JSON.stringify(basis.candidate)),
    dto: { status: 'NOT_RECORDED', canRepeat: true, original, repeat: null, ...(previous ? { previous, previousReviews, policyVersion: contractVersion } : {}) } }
  if (!saved) return state
  const stored = saved.safeJson?.metadata?.developmentComparisonBaselineRepeat
  if (!stored || Buffer.byteLength(JSON.stringify(stored)) > 20000 || ['tenantId', 'customerId', 'runtimeInstanceId'].some(key => toId(saved[key]) !== toId(plan[key]))
    || !/^grr_exec_[a-f0-9-]{36}$/.test(saved.executionId || '') || !/^grr_art_[a-f0-9-]{36}$/.test(saved.runtimeArtifactId || '')) throw error('The saved baseline repeat is unavailable.')
  const { reviewHash: repeatedHash, verification, ...storedReceipt } = stored
  if (hashOutcomeQualityStageValue(storedReceipt) !== hashOutcomeQualityStageValue(receipt)
    || repeatedHash !== hashOutcomeQualityStageValue(saved.generatedOutput) || hashOutcomeQualityStageValue(saved.safeJson.output) !== repeatedHash
    || !verification || Object.keys(verification).sort().join(',') !== 'status,transportReceipt' || verification.status !== verificationStatus
    || saved.safeJson.metadata.configurationVersion !== receipt.configurationVersion || saved.safeJson.provider?.model !== receipt.model
    || saved.safeJson.provider?.providerKey !== 'openai' || saved.safeJson.provider?.providerMode !== 'LIVE_TEST'
    || saved.safeJson.provider?.liveProvider !== true || saved.safeJson.metadata.requestIdentity !== verification.transportReceipt?.payloadSha256) throw error('The baseline repeat receipt is invalid.')
  if (correctedReview) assertPriorityReviewTransport(verification.transportReceipt, transportReceipt)
  else assertBaselineTransport(verification.transportReceipt, transportReceipt)
  assertBaselineTransport(saved.safeJson.metadata.transportReceipt, verification.transportReceipt)
  const execution = await readComparisonRecord(executions, { tenantId: plan.tenantId, customerId: plan.customerId,
    runtimeInstanceId: plan.runtimeInstanceId, executionId: saved.executionId, status: 'COMPLETED', idempotencyKey: baselineRepeatKey(receipt) }, null,
  { tenantId: 1, customerId: 1, runtimeInstanceId: 1, status: 1, artifactIds: 1 })
  if (!execution || execution.status !== 'COMPLETED' || ['tenantId', 'customerId', 'runtimeInstanceId'].some(key => toId(execution[key]) !== toId(plan[key]))
    || !execution.artifactIds?.includes(saved.runtimeArtifactId)) throw error('The exact baseline repeat execution is unavailable.')
  const review = safeComparisonReview(saved.generatedOutput)
  return { ...state, dto: { status: 'AVAILABLE', canRepeat: false, original, ...(previous ? { previous, previousReviews, policyVersion: contractVersion } : {}), repeat: { repeatFingerprint: receipt.repeatFingerprint,
    createdAt: new Date(saved.createdAt || saved.generatedAt).toISOString(), review,
    verification: { status: verificationStatus, transportReceipt: verification.transportReceipt, candidateHash: basis.candidateHash, model: receipt.model, configurationVersion: receipt.configurationVersion },
    dimensions: original.review.findings.map(row => ({ dimension: row.dimension, originalStatus: row.status,
      repeatStatus: review.findings.find(item => item.dimension === row.dimension).status,
      changed: row.status !== review.findings.find(item => item.dimension === row.dimension).status })) } } }
}

const previewSections = [
  'direct-answer-or-current-conclusion',
  'direct-answer-or-current-conclusion',
  'assumptions-limitations-and-uncertainty',
  'implications-decisions-required-or-recommended-next-actions',
]

export const buildDevelopmentDraftPreview = (input, draft, review) => {
  if (input.expectedWorkingDraftOutputFingerprint !== draft.outputFingerprint
    || input.expectedArlAttemptFingerprint !== review.attemptFingerprint
    || input.edits?.length !== previewSections.length) return null
  const sections = draft.outputSnapshot.sections.map(({ sectionKey, title, content }) => ({ sectionKey, title, content }))
  return applyPreviewEdits(draft.outputSnapshot.title, sections, input.edits, previewSections)
}

const applyPreviewEdits = (title, sections, edits, keys, maxBytes = DEV_PREVIEW_EDIT_MAX_BYTES) => {
  if (edits?.length !== keys.length) return null
  for (const [order, edit] of edits.entries()) {
    if (edit.sectionKey !== keys[order]) return null
    const section = sections.find(row => row.sectionKey === edit.sectionKey)
    const footer = section?.content.indexOf('Captured source citations (')
    const end = edit.index + edit.before.length
    if (!section || !Number.isSafeInteger(edit.index) || edit.index < 0 || edit.before === edit.after
      || [edit.before, edit.after].some(value => !value || Buffer.byteLength(value, 'utf8') > maxBytes)
      || edit.after.includes('Captured source citations (')
      || (footer >= 0 && end > footer)
      || section.content.slice(edit.index, end) !== edit.before) return null
    section.content = section.content.slice(0, edit.index) + edit.after + section.content.slice(end)
  }
  return { status: 'UNREVIEWED', title, sections,
    fingerprint: hashOutcomeQualityStageValue(sections) }
}

export const buildDevelopmentDraftSuccessor = (input, parent) => {
  if (!parent || input?.parentPreviewFingerprint !== parent.fingerprint) return null
  if (input.edits?.length === 0) return parent
  const singleKey = input.edits?.[0]?.sectionKey
  if (input.edits?.length === 1 && ![previewSections[0], previewSections[2]].includes(singleKey)) return null
  const keys = input.edits?.length === 1 ? [singleKey] : previewSections.slice(0, 3)
  return applyPreviewEdits(parent.title, parent.sections.map(section => ({ ...section })),
    input.edits, keys, keys.length === 1 ? DEV_PREVIEW_SUCCESSOR_EDIT_MAX_BYTES : DEV_PREVIEW_EDIT_MAX_BYTES)
}

export const readDevelopmentParagraphComparison = async ({ runtime, sessionId, messageId, requestPlan, requestBinding, draftPreview, includeExcerptOverlaps = false, deps = {} }) => {
  const base = { enabled: developmentParagraphComparisonEnabled(), status: 'DISABLED', sessionId,
    messageId, requestId: requestPlan?.requestId || '', planId: requestPlan?.planId || '', source: null, comparison: null,
    reReview: emptySavedReview('UNAVAILABLE'), baselineRepeat: emptyBaselineRepeat(), comparisonHistory: { status: 'UNAVAILABLE', count: 0,
      validationLimit: COMPARISON_VALIDATION_LIMIT, reason: 'HISTORY_UNAVAILABLE', reviewAnchor: null } }
  if (!base.enabled) return base
  base.status = 'UNAVAILABLE'
  try {
    if (!requestPlan || !SHA256_PATTERN.test(requestPlan.planFingerprint || '') || !requestBinding) return base
    const scope = { tenantId: runtime.tenantId, customerId: runtime.customerId, runtimeInstanceId: runtime._id || runtime.id }
    const plans = deps.OutcomeKnowledgeCompositionPlan || OutcomeKnowledgeCompositionPlan
    const stages = deps.OutcomeQualityStageExecution || OutcomeQualityStageExecution
    const artifacts = deps.GovernedRuntimeArtifact || GovernedRuntimeArtifact
    const executions = deps.GovernedReasoningExecution || GovernedReasoningExecution
    const filter = { ...scope, requestId: requestPlan.requestId, planId: requestPlan.planId, planFingerprint: requestPlan.planFingerprint }
    const [plan, wd, arl] = await Promise.all([
      readComparisonRecord(plans, filter),
      readComparisonRecord(stages, { ...filter, ...stageScope(requestBinding), stageKey: 'WORKING_DRAFT',
        ...(draftPreview ? { outputFingerprint: draftPreview.expectedWorkingDraftOutputFingerprint } : {}) }, { attemptNumber: -1 }),
      readComparisonRecord(stages, { ...filter, ...stageScope(requestBinding), stageKey: 'ARL_MEANING_REVIEW',
        ...(draftPreview ? { attemptFingerprint: draftPreview.expectedArlAttemptFingerprint } : {}) }, { attemptNumber: -1 }),
    ])
    if (!plan || !wd || !arl || plan.requestId !== requestPlan.requestId || plan.planId !== requestPlan.planId
      || plan.planFingerprint !== requestPlan.planFingerprint) return base
    assertOutcomeKnowledgeCompositionPlanIntegrity(plan)
    if (Object.entries(scope).some(([key, value]) => [plan, wd, arl].some(row => toId(row[key]) !== toId(value)))
      || [wd, arl].some(row => row.requestId !== plan.requestId || row.planId !== plan.planId || row.planFingerprint !== plan.planFingerprint
        || row.draftId !== requestBinding.draftId || row.draftIterationId !== requestBinding.draftIterationId)
      || !/^outcome_quality_stage_[a-f0-9-]{36}$/.test(wd.stageExecutionId || '')
      || !/^outcome_quality_stage_[a-f0-9-]{36}$/.test(arl.stageExecutionId || '')) return base
    const projection = readRuntimeEvidenceToMeaningProviderProjection(plan)
    if (!projection?.nativeDraftAuthoring || wd.status !== 'SUCCEEDED' || arl.status !== 'FAILED' || wd.planVersion !== plan.planVersion || arl.planVersion !== plan.planVersion
      || arl.failure?.failureCode !== 'ARL_MEANING_REVIEW_REQUIRED_CHANGE'
      || arl.inputSnapshot?.sourceStage?.stageExecutionId !== wd.stageExecutionId
      || arl.inputSnapshot.sourceStage.outputFingerprint !== wd.outputFingerprint
      || arl.inputSnapshot.sourceStage.attemptFingerprint !== wd.attemptFingerprint) return base
    assertWorkingDraft({ sourceStage: wd, plan, runtimeInstanceId: scope.runtimeInstanceId })
    assertNativeWorkingDraftWitness(wd.inputSnapshot.evidenceToMeaning, wd.outputSnapshot)
    if (draftPreview) base.draftPreview = buildDevelopmentDraftPreview(draftPreview, wd, arl)
    if (includeExcerptOverlaps && base.draftPreview && projection.nativeSourceProposal) {
      const { assertions, sections } = projection.nativeSourceProposal
      try {
        const span = ({ passageOrdinal, start, end }) => ({ passageOrdinal, start, end })
        base.excerptOverlaps = verifyNativeExcerptOverlaps(assertions, sections)
          .map(({ sourceUrl, outer, inner }) => ({ sourceUrl, outer: span(outer), inner: span(inner) }))
      } catch {
        // Omit the diagnostic if verification fails. Keep the saved review readable.
      }
    }
    const sourceCandidate = projectOutcomeArlWorkingDraftCandidate(wd.outputSnapshot)
    const editableSections = candidate => candidate.sections.filter(row => projection.sectionLedger.find(s => s.targetSectionKey === row.sectionKey)?.status === 'SOURCE_ASSERTION_CONTEXT')
      .map(({ sectionKey, title, content }) => ({ sectionKey, title, content }))
    base.source = { workingDraftStageExecutionId: wd.stageExecutionId, workingDraftOutputFingerprint: wd.outputFingerprint,
      arlStageExecutionId: arl.stageExecutionId, arlAttemptFingerprint: arl.attemptFingerprint,
      basis: 'WORKING_DRAFT', parentComparisonFingerprint: null, candidateHash: hashOutcomeQualityStageValue(sourceCandidate),
      canCompare: true, canReReview: false, reviewTransportVersion: AUTHORED_NATIVE_ARL_TRANSPORT_VERSION,
      reviewPresentationFingerprint: null, comparisonDimension: 'ANALYTICAL_STRENGTH', comparisonAction: null,
      expectedReviewFingerprint: null, comparisonBasis: 'WORKING_DRAFT', comparisonAvailabilityReason: null, targetDimensions: null,
      revisionNumber: 0, sections: editableSections(sourceCandidate) }
    const artifact = await readComparisonRecord(artifacts, comparisonArtifactFilter({ plan, sourceStage: wd, sessionId }),
      { createdAt: -1, _id: -1 }, comparisonArtifactProjection)
    if (!artifact) return { ...base, status: 'NOT_RECORDED', comparisonHistory: { ...base.comparisonHistory, status: 'COMPLETE', reason: null } }
    const context = { artifact, plan, sourceStage: wd, existingArl: arl, sessionId, messageId, artifacts, executions }
    const validated = await validateComparisonHistory(context)
    let reReview = emptySavedReview('NOT_RECORDED')
    let reviewTransportVersion = AUTHORED_NATIVE_ARL_TRANSPORT_VERSION
    let reviewPresentationFingerprint = null
    let thirdEligible = false, expectedReviewFingerprint = null
    let anchor = validated
    while (reusableComparisonVersions.includes(anchor.receipt.contractVersion)) anchor = anchor.parentComparison
    const reviewParent = anchor.receipt.contractVersion === THIRD_COMPARISON_VERSION ? anchor.parentComparison : anchor
    if (reviewParent.receipt.contractVersion === SECOND_COMPARISON_VERSION) {
      try {
        const reviews = await loadSavedComparisonReviews({ parent: reviewParent, plan, sessionId, artifacts, executions })
        reReview = reviews.result
        reviewTransportVersion = reviews.targetVersion
        reviewPresentationFingerprint = reviews.targetPresentationFingerprint
        thirdEligible = canCompareThird(validated, reviews)
        expectedReviewFingerprint = thirdEligible ? reviews.latestReview.prepared.reviewFingerprint : null
      } catch { reReview = emptySavedReview('UNAVAILABLE') }
    }
    const reusable = [THIRD_COMPARISON_VERSION, ...reusableComparisonVersions].includes(validated.receipt.contractVersion)
    const atLimit = validated.changes.length >= COMPARISON_VALIDATION_LIMIT
    const targets = currentFailureDimensions(validated.result.review)
    const canReviseOverall = reusable && !atLimit && validated.result.review.overallStatus === 'FAIL' && targets.length > 0
    const canCompare = validated.receipt.contractVersion === COMPARISON_VERSION || thirdEligible || canReviseOverall
    const availability = canCompare ? null : reusable ? atLimit ? 'TECHNICAL_LIMIT' : validated.result.review.overallStatus === 'PASS' ? 'OVERALL_PASSED'
      : 'REVIEW_UNAVAILABLE' : 'NOT_ELIGIBLE'
    let baselineRepeat = emptyBaselineRepeat()
    let baselineParent = validated
    while (overallComparisonVersions.includes(baselineParent.receipt.contractVersion)) baselineParent = baselineParent.parentComparison
    if (baselineParent.receipt.contractVersion === REUSABLE_COMPARISON_VERSION) {
      try {
        baselineRepeat = (await readBaselineRepeat({ parent: baselineParent, plan, sessionId, artifacts, executions })).dto
        if (baselineParent !== validated) baselineRepeat = { ...baselineRepeat, canRepeat: false }
      } catch { /* Invalid repeat is unavailable; original history remains visible. */ }
    }
    let sameCandidateReview = null
    if (validated.receipt.contractVersion === CURRENT_FAILURE_COMPARISON_VERSION && validated.changes.length === 28) {
      try {
        sameCandidateReview = (await readBaselineRepeat({ parent: validated, plan, sessionId, artifacts, executions, correctedReview: true })).dto
      } catch { /* The original review remains available. */ }
    }
    return { ...base, status: 'AVAILABLE', reReview, baselineRepeat, sameCandidateReview, comparisonHistory: { status: 'COMPLETE', count: validated.changes.length,
      validationLimit: COMPARISON_VALIDATION_LIMIT, reason: atLimit ? 'TECHNICAL_LIMIT' : null,
      reviewAnchor: reReview.status === 'AVAILABLE' ? { comparisonFingerprint: reReview.comparisonFingerprint,
        candidateHash: reReview.candidateHash, reviewFingerprint: reReview.reviewFingerprint } : null }, source: { ...base.source, basis: 'COMPARISON',
      parentComparisonFingerprint: validated.receipt.comparisonFingerprint, candidateHash: validated.receipt.candidateHash,
      canCompare, comparisonAvailabilityReason: availability, revisionNumber: validated.changes.length,
      comparisonBasis: reusable ? 'CURRENT_COMPARISON' : thirdEligible ? 'SCOPED_REVIEW' : 'WORKING_DRAFT',
      comparisonDimension: canReviseOverall ? 'OVERALL' : thirdEligible || reusable ? 'COHERENCE' : 'ANALYTICAL_STRENGTH',
      comparisonAction: canReviseOverall ? 'COMPARE_REVIEW_PARAGRAPH' : thirdEligible ? 'COMPARE_COHERENCE_PARAGRAPH' : null,
      targetDimensions: canReviseOverall ? [...targets] : null,
      expectedReviewFingerprint: canReviseOverall ? validated.reviewFingerprint : expectedReviewFingerprint,
      reviewTransportVersion, reviewPresentationFingerprint,
      canReReview: validated.receipt.contractVersion === SECOND_COMPARISON_VERSION && (reReview.status === 'NOT_RECORDED'
        || (reReview.status === 'AVAILABLE' && (reReview.transportVersion === AUTHORED_NATIVE_ARL_TRANSPORT_VERSION
          || (reviewPresentationFingerprint && reReview.presentationFingerprint !== reviewPresentationFingerprint)))),
      sections: editableSections(validated.receipt.candidate) }, comparison: validated.result }
  } catch (cause) {
    const reason = ['TECHNICAL_LIMIT', 'AMBIGUOUS_HISTORY'].includes(cause?.details?.reason) ? cause.details.reason : 'HISTORY_UNAVAILABLE'
    return { ...base, source: base.source ? { ...base.source, canCompare: false, canReReview: false, comparisonAvailabilityReason: reason } : null,
      comparisonHistory: { ...base.comparisonHistory, reason } }
  }
}

const readLatest = ({ model, filter, sort }) => {
  const query = model.findOne(filter)
  return execQuery(typeof query?.sort === 'function' ? query.sort(sort) : query)
}

const planScope = (requestBinding) => requestBinding
  ? { requestId: requestBinding.requestId }
  : { requestId: { $exists: false } }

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
    throw error('The current Knowledge Composition Plan is unavailable or stale.')
  }
  if (toId(selected.runtimeInstanceId) !== toId(runtimeInstanceId)
    || lower(selected.planFingerprint) !== lower(expectedPlanFingerprint)
    || (requestBinding && text(selected.requestId) !== requestBinding.requestId)
    || toId(selected._id || selected.id) !== toId(latest._id || latest.id)
    || text(selected.planId) !== text(latest.planId)
    || Number(selected.planVersion) !== Number(latest.planVersion)
    || lower(selected.planFingerprint) !== lower(latest.planFingerprint)) {
    throw error('The selected Knowledge Composition Plan is not current.')
  }
  return selected
}

const assertWorkingDraft = ({ sourceStage, plan, runtimeInstanceId }) => {
  const source = toPlain(sourceStage)
  if (!source
    || source.stageKey !== OUTCOME_QUALITY_STAGES.WORKING_DRAFT
    || source.status !== OUTCOME_QUALITY_STAGE_STATUSES.SUCCEEDED
    || Number(source.stageOrder) !== 2
    || toId(source.runtimeInstanceId) !== toId(runtimeInstanceId)
    || text(source.planId) !== text(plan.planId)
    || lower(source.planFingerprint) !== lower(plan.planFingerprint)
    || !SHA256_PATTERN.test(lower(source.attemptFingerprint))
    || !SHA256_PATTERN.test(lower(source.outputFingerprint))
    || hashOutcomeQualityStageValue(source.outputSnapshot) !== lower(source.outputFingerprint)) {
    throw error('ARL requires the exact successful Working Draft predecessor.')
  }
  if (plan.payload.evidenceToMeaning) {
    const projection = readRuntimeEvidenceToMeaningProviderProjection(plan)
    if (projection) assertEvidenceToMeaningBoundedProviderOutput({ projection, output: source.outputSnapshot,
      adoption: source.executionIdentity?.reviewedPreviewAdoption })
  }
  return source
}

export const buildOutcomeArlMeaningReviewOutput = ({ plan, sourceStageExecution, providerReview }) => {
  if (plan.requestId && !providerReview) throw error('ARL requires an actual provider review.')
  const review = providerReview ? normalizeOutcomeArlProviderReview(providerReview) : null
  if (review && review.overallStatus !== 'PASS') {
    throw error('ARL requires changes to the Working Draft.', { reason: 'ARL_MEANING_REVIEW_REQUIRED_CHANGE' })
  }
  const source = assertWorkingDraft({
    sourceStage: sourceStageExecution,
    plan,
    runtimeInstanceId: plan.runtimeInstanceId,
  })
  const truthReferences = (plan.payload?.lockedTruth?.acceptedSections || [])
    .map((section) => lower(section.sectionKey))
  const stage = (plan.payload?.stagePlan || [])
    .find((entry) => entry.stageKey === OUTCOME_QUALITY_STAGES.ARL_MEANING_REVIEW)
  const contributingActivationIds = [...new Set(stage?.assignedActivationIds || [])].sort()
  if (truthReferences.length < 1 || contributingActivationIds.length < 1) {
    throw error('ARL truth or Knowledge Pack assignment is incomplete.')
  }
  const decisionLogicFingerprint = hashOutcomeQualityStageValue(source.outputSnapshot.decisionLogic)
  const meaningFingerprint = hashOutcomeQualityStageValue({
    workingDraftStageExecutionId: source.stageExecutionId,
    workingDraftOutputFingerprint: source.outputFingerprint,
    decisionLogicFingerprint,
  })
  return {
    outputType: OUTCOME_QUALITY_STAGE_OUTPUT_TYPES.ARL_MEANING_REVIEW,
    schemaVersion: OUTCOME_ARL_MEANING_REVIEW_SCHEMA_VERSION,
    workingDraftStageExecutionId: source.stageExecutionId,
    workingDraftOutputFingerprint: lower(source.outputFingerprint),
    findings: REQUIRED_DIMENSIONS.map((dimension) => ({
      findingKey: `${dimension.toLowerCase()}_confirmed`,
      dimension,
      severity: 'LOW',
      finding: review
        ? review.findings.find((finding) => finding.dimension === dimension).finding
        : `${dimension.replaceAll('_', ' ')} is supported by the governed Working Draft and retained evidence boundaries.`,
      requiredChange: false,
      disposition: 'ACCEPTED_NO_CHANGE',
      changeApplied: false,
    })),
    approvedMeaning: {
      state: 'APPROVED',
      version: Number(source.outputSnapshot.draftVersion || 1),
      workingDraftStageExecutionId: source.stageExecutionId,
      workingDraftOutputFingerprint: lower(source.outputFingerprint),
      meaningSummary: 'The governed Working Draft meaning and decision logic satisfy the required ARL dimensions and are approved for narrative planning.',
      decisionLogic: source.outputSnapshot.decisionLogic,
      meaningFingerprint,
      decisionLogicFingerprint,
    },
    truthReferences,
    contributingActivationIds,
    visibleGaps: buildOutcomeQualityVisibleGaps(plan),
  }
}

const buildRequestBindingFingerprint = ({ plan, sourceStage, methodDocument }) => hashOutcomeQualityStageValue({
  targetStage: OUTCOME_QUALITY_STAGES.ARL_MEANING_REVIEW,
  targetAttemptNumber: 1,
  planId: plan.planId,
  planVersion: plan.planVersion,
  planFingerprint: plan.planFingerprint,
  sourceStageExecutionId: sourceStage.stageExecutionId,
  sourceAttemptFingerprint: sourceStage.attemptFingerprint,
  sourceOutputFingerprint: sourceStage.outputFingerprint,
  methodSource: methodDocument.source,
  providerConfigurationVersion: OUTCOME_ARL_MEANING_REVIEW_PROVIDER_CONFIG_VERSION,
  providerContextVersion: OUTCOME_ARL_MEANING_REVIEW_PROVIDER_SAFE_CONTEXT_VERSION,
})
export { buildRequestBindingFingerprint as buildOutcomeArlRequestBindingFingerprint }

const executeRequestArl = async ({
  actorUserId,
  auditRequest,
  expectedPlanFingerprint,
  plan,
  planRecordId,
  providerAdapter,
  providerDescriptor,
  requestBinding,
  runtime,
  runtimeInstanceId,
  scopes,
  sourceStage,
  existingArl,
  authorisedReview,
  developmentComparison,
  previewReview,
  deps,
}) => {
  const configVersion = OUTCOME_ARL_MEANING_REVIEW_PROVIDER_CONFIG_VERSION
  if (typeof providerAdapter !== 'function'
    || providerAdapter.configurationVersion !== configVersion
    || lower(providerDescriptor?.providerKey) !== 'openai'
    || text(providerDescriptor?.model) !== 'gpt-5.2'
    || providerDescriptor?.providerMode !== 'LIVE_TEST'
    || providerDescriptor?.environment !== 'TEST'
    || providerDescriptor?.failurePosture !== 'FAIL_CLOSED'
    || providerDescriptor?.safeContextPolicyKey !== 'OUTCOME_STUDIO_PROVIDER_SAFE_CONTEXT_V1') {
    throw error('ARL review provider is not configured.', { reason: 'STAGE_PROVIDER_NOT_CONFIGURED' })
  }
  ;(deps.assertOutcomeQualityStageTransactionSupport || assertOutcomeQualityStageTransactionSupport)(deps.mongoose || mongoose)
  if (sourceStage.requestId !== requestBinding.requestId
    || sourceStage.draftId !== requestBinding.draftId
    || sourceStage.draftIterationId !== requestBinding.draftIterationId) {
    throw error('ARL draft binding is invalid.')
  }
  const assignment = plan.payload.stagePlan.find((stage) => stage.stageKey === OUTCOME_QUALITY_STAGES.ARL_MEANING_REVIEW)
  const assigned = assignment?.assignedActivationIds || []
  const matches = plan.payload.resolution.selectedPacks.filter((pack) => assigned.includes(pack.activationId))
  const selected = matches[0]
  observeOutcomeDevelopmentCheckpoint('ARL_METHOD_ADMISSION', () => {
    if (assignment?.order !== 3 || assigned.length !== 1 || matches.length !== 1
      || selected?.packType !== 'ARL'
      || !selected.stageAssignments?.includes(OUTCOME_QUALITY_STAGES.ARL_MEANING_REVIEW)
      || resolveKnowledgePackBoundary(selected) !== 'GENERATION_CONTEXT'
      || !['ACTIVE'].includes(selected.lifecycleStatus || selected.status)) {
      throw error('ARL method binding is invalid.')
    }
  })
  const pack = { ...selected, status: 'ACTIVE', boundary: 'GENERATION_CONTEXT' }
  const methodDocument = await observeOutcomeDevelopmentCheckpoint('ARL_METHOD_LOAD', () => loadOutcomeMethodDocument({
    role: 'ARL',
    selection: pack,
    loadPackContent: deps.loadPackContent || loadOutcomeKnowledgePackVersionContent,
  }))
  const adoption = sourceStage.executionIdentity?.reviewedPreviewAdoption
  if (!previewReview && !developmentComparison && !authorisedReview && adoption) {
    const { assertReviewedPreviewAdoptedStage } = await import('./outcomeQualityStageExecutionService.js')
    await assertReviewedPreviewAdoptedStage({ stage: existingArl, workingDraftStage: sourceStage, plan, runtimeInstanceId,
      models: { GovernedRuntimeArtifact: deps.GovernedRuntimeArtifact || GovernedRuntimeArtifact,
        GovernedReasoningExecution: deps.GovernedReasoningExecution || GovernedReasoningExecution } })
    if (methodDocument.source.contentHash.replace(/^sha256:/, '') !== adoption.methodContentHash) {
      throw error('The adopted review no longer matches its saved draft and method.')
    }
    return { idempotent: true, stage: serializeOutcomeQualityStageExecution(existingArl) }
  }
  const correctedReview = developmentComparison?.edit?.action === PRIORITY_REVIEW_ACTION
  let passage11ReviewBasis = null
  let comparison = null, comparisonReview = null, reviewCandidate = null, baselineRepeat = null, baselineTransportVerified = null
  const parentPreview = previewReview && existingArl?.status === 'FAILED'
    && existingArl.failure?.failureCode === 'ARL_MEANING_REVIEW_REQUIRED_CHANGE'
    && existingArl.inputSnapshot?.sourceStage?.stageExecutionId === sourceStage.stageExecutionId
    && existingArl.inputSnapshot.sourceStage.outputFingerprint === sourceStage.outputFingerprint
    && existingArl.inputSnapshot.sourceStage.attemptFingerprint === sourceStage.attemptFingerprint
    && buildDevelopmentDraftPreview(previewReview.input, sourceStage, existingArl)
  const successor = previewReview?.successor
  const citationOmission = successor?.citationOmission
  const overlapReview = !citationOmission && successor?.edits.length === 0
  const priorLayers = previewReview?.priorLayers || (previewReview?.priorSuccessor ? [previewReview.priorSuccessor] : [])
  if (citationOmission ? priorLayers.length !== 11 || successor.edits.length !== 0 || !previewReview.pairBasis
    : priorLayers.length > 10) throw error('Preview review history exceeds its limit.')
  const successorParent = priorLayers.reduce((parent, input) => buildDevelopmentDraftSuccessor(input, parent), parentPreview)
  const preview = successor ? buildDevelopmentDraftSuccessor(successor, successorParent) : parentPreview
  if (previewReview && (!preview || preview.fingerprint !== previewReview.fingerprint)) throw error('The exact unreviewed preview is unavailable.')
  const pairReview = previewReview?.pairBasis
  if (pairReview && (!SHA256_PATTERN.test(pairReview.resultHash || '') || !SHA256_PATTERN.test(pairReview.contextHash || ''))) {
    throw error('The exact prior preview review is unavailable.')
  }
  const previewBinding = preview && hashOutcomeQualityStageValue({
    planFingerprint: expectedPlanFingerprint, previewFingerprint: preview.fingerprint,
    workingDraft: sourceStage.outputFingerprint, failedReview: existingArl.attemptFingerprint,
    method: methodDocument.source,
    ...(pairReview ? { profile: 'SOURCE_PAIR_CONTEXT', priorResultHash: pairReview.resultHash } : {}),
    ...(successor ? { profile: 'SOURCE_PAIR_SUCCESSOR', parent: successorParent.fingerprint, payload: successor.payloadSha256 } : {}),
    ...(previewReview?.priorLayers ? { priorLayers } : {}),
    ...(overlapReview ? { reviewPresentation: 'VERIFIED_EXCERPT_OVERLAPS' } : {}),
    ...(citationOmission ? { citationOmission } : {}),
  })
  if (developmentComparison) {
    const context = { plan, sourceStage, existingArl, sessionId: developmentComparison.sessionId, messageId: developmentComparison.messageId }
    const artifacts = deps.GovernedRuntimeArtifact || GovernedRuntimeArtifact
    const executions = deps.GovernedReasoningExecution || GovernedReasoningExecution
    const latestArtifact = await readComparisonRecord(artifacts, comparisonArtifactFilter(context), { createdAt: -1, _id: -1 }, comparisonArtifactProjection)
    const latest = latestArtifact ? await validateComparisonHistory({ ...context, artifact: latestArtifact, artifacts, executions }) : null
    if (correctedReview || developmentComparison.edit.action === 'REPEAT_SAVED_BASELINE') {
      baselineRepeat = await readBaselineRepeat({ parent: latest, plan, sessionId: developmentComparison.sessionId,
        artifacts, executions, edit: developmentComparison.edit, providerDescriptor, correctedReview })
      if (baselineRepeat.dto.status === 'AVAILABLE') return { comparisonOnly: true, baselineRepeat: baselineRepeat.dto }
      reviewCandidate = baselineRepeat.candidate
    } else if (['COMPARE_COHERENCE_PARAGRAPH', 'COMPARE_REVIEW_PARAGRAPH'].includes(developmentComparison.edit.action)) {
      if ([THIRD_COMPARISON_VERSION, ...reusableComparisonVersions].includes(latest?.receipt.contractVersion)) {
        await assertUniqueComparisonSuccessor({ ...context, artifacts }, { runtimeArtifactId: latest.runtimeArtifactId,
          comparisonFingerprint: latest.receipt.comparisonFingerprint, candidateHash: latest.receipt.candidateHash })
        comparison = prepareReusableComparison({ parent: latest, plan, edit: developmentComparison.edit })
        const passage11Successor = comparison.revisionNumber === 29 && latest.receipt.candidateHash === PASSAGE_11_PARENT_CANDIDATE
        const sponsorWordingSuccessor = comparison.revisionNumber === 30 && latest.receipt.candidateHash === SPONSOR_WORDING_PARENT_CANDIDATE
        const citationFooterSuccessor = comparison.revisionNumber === 31 && latest.receipt.candidateHash === CITATION_FOOTER_PARENT_CANDIDATE
        const sponsorClarificationSuccessor = comparison.revisionNumber === 32 && latest.receipt.candidateHash === SPONSOR_CLARIFICATION_PARENT_CANDIDATE
        if (passage11Successor || sponsorWordingSuccessor || citationFooterSuccessor || sponsorClarificationSuccessor) {
          const citationParent = sponsorClarificationSuccessor ? latest.parentComparison : latest
          if (sponsorClarificationSuccessor && citationParent?.receipt.candidateHash !== CITATION_FOOTER_PARENT_CANDIDATE) throw error('The saved revision 30 comparison is unavailable.')
          const predecessor = citationFooterSuccessor || sponsorClarificationSuccessor ? citationParent.parentComparison : latest
          if ((citationFooterSuccessor || sponsorClarificationSuccessor) && predecessor?.receipt.candidateHash !== SPONSOR_WORDING_PARENT_CANDIDATE) throw error('The saved revision 29 comparison is unavailable.')
          const reviewerParent = passage11Successor ? latest : predecessor.parentComparison
          if (reviewerParent?.receipt.candidateHash !== PASSAGE_11_PARENT_CANDIDATE) throw error('The saved revision 28 reviewer basis is unavailable.')
          const { dto } = await readBaselineRepeat({ parent: reviewerParent, plan, sessionId: developmentComparison.sessionId,
            artifacts, executions, providerDescriptor, correctedReview: true })
          if (dto.status !== 'AVAILABLE') throw error('The saved revision 28 reviewer profile result is unavailable.')
          passage11ReviewBasis = dto.repeat.repeatFingerprint
        }
      } else {
        if (developmentComparison.edit.action === 'COMPARE_REVIEW_PARAGRAPH') throw error('The current comparison is unavailable.')
        if (latest?.receipt.contractVersion !== SECOND_COMPARISON_VERSION) throw error('The current comparison is unavailable.')
        const reviews = await loadSavedComparisonReviews({ parent: latest, plan, sessionId: developmentComparison.sessionId, artifacts, executions })
        comparison = prepareThirdComparison({ parent: latest, reviews, plan, edit: developmentComparison.edit })
      }
    } else if (developmentComparison.edit.action === 'REVIEW_SAVED') {
      // Validate eligibility and the exact prior result before a distinct v4 review.
      if (!latest) throw error('The saved comparison is unavailable.')
      const reviews = await loadSavedComparisonReviews({ parent: latest, plan, sessionId: developmentComparison.sessionId, artifacts, executions })
      const basisReview = prepareSavedComparisonReview({ parent: latest, plan, edit: developmentComparison.edit,
        transportVersion: reviews.targetVersion, previousReview: reviews.previousReview })
      comparisonReview = reviews.targetPresentationFingerprint ? prepareRelationshipReview(reviews.profilePrior) : basisReview
      reviewCandidate = latest.receipt.candidate
    } else if (developmentComparison.edit.parentComparisonFingerprint || developmentComparison.edit.expectedParentCandidateHash) {
      if (!latest || latest.receipt.contractVersion !== COMPARISON_VERSION) throw error('Reload the saved comparison before making the one next edit.')
      comparison = prepareDevelopmentParagraphComparison({ ...context, edit: developmentComparison.edit, parent: latest })
    } else {
      comparison = prepareDevelopmentParagraphComparison({ ...context, edit: developmentComparison.edit })
      if (latest && latest.receipt.comparisonFingerprint !== comparison.comparisonFingerprint) throw error('A saved comparison exists; reload its exact candidate before editing.')
    }
  }
  const authorisedProof = authorisedReview ? await verifyNativeAuthorisedArlReview({ ...authorisedReview, actorUserId, runtimeInstanceId, plan, source: sourceStage, latest: existingArl, deps }) : null
  const compositionReview = Boolean(authorisedProof) || isFreshArlAfterCompositionRevision({ latest: existingArl, source: sourceStage })
    || isOutcomeArlTransportRecovery({ latest: existingArl, source: sourceStage, configurationVersion: configVersion })
  if (existingArl && !compositionReview && !comparison && !comparisonReview && !baselineRepeat && !preview) {
    if (existingArl.planFingerprint !== plan.planFingerprint
      || existingArl.predecessorStageExecutionId !== sourceStage.stageExecutionId
      || existingArl.predecessorAttemptFingerprint !== sourceStage.attemptFingerprint
      || existingArl.requestId !== requestBinding.requestId
      || existingArl.draftId !== requestBinding.draftId
      || existingArl.draftIterationId !== requestBinding.draftIterationId
      || existingArl.executionIdentity?.providerConfigurationVersion !== configVersion) {
      throw error('ARL history is not reusable.')
    }
    return observeOutcomeDevelopmentCheckpoint('ARL_HISTORY_REUSE', () => ({ idempotent: true, stage: serializeOutcomeQualityStageExecution(existingArl) }))
  }
  const bindingFingerprint = buildRequestBindingFingerprint({ plan, sourceStage, methodDocument })
  const providerInput = {
    customerPrompt: text(plan.payload.consumerIntent.originalRequest),
    currentDraftMarkdown: '',
    request: {
      intentType: 'ARL_MEANING_REVIEW',
      refinement: false,
      outputTypeKey: 'ARL_MEANING_REVIEW',
      outputTypeLabel: 'ARL Meaning Review',
      outputSchemaKey: 'fs-003-arl-meaning-review-v0-2',
      requiredSections: [...REQUIRED_DIMENSIONS],
      styleKey: 'meaning-review',
      styleLabel: 'Meaning review',
      requestedOutputTypeKey: 'arl-meaning-review',
      requestedStyleKey: 'meaning-review',
      workspaceType: 'PLATFORM',
    },
  }
  const knowledgeFacade = {
    manifest: {
      sourceType: 'KNOWLEDGE_COMPOSITION_PLAN',
      policyKey: plan.payload.resolution.policyKey,
      policyVersion: plan.payload.resolution.policyVersion,
      manifestId: plan.planId,
      manifestKey: 'arl-meaning-review',
      manifestName: 'ARL Meaning Review',
      semanticVersion: String(plan.planVersion),
      status: 'ACTIVE',
    },
    binding: {
      status: 'READY',
      mode: 'KCP_ARL_MEANING_REVIEW_STAGE_BINDING',
      requiredPacks: [pack],
      optionalPacks: [],
      validationPacks: [],
      providerContextPacks: [pack],
      preValidationPacks: [],
      postValidationPacks: [],
      systemOnlyPacks: [],
      selectedByLayer: { [pack.knowledgeLayer]: [pack] },
      dependencyGraph: plan.payload.resolution.dependencyGraph || {},
      resolution: {
        status: 'READY',
        activeCount: 1,
        resolvedCount: 1,
        requiredCount: 1,
        optionalCount: 0,
        validationCount: 0,
        blockedCount: 0,
        requestedContextCategories: [],
        policyVersion: plan.payload.resolution.policyVersion,
        request: { requestedOutputTypeKey: 'arl-meaning-review', requestedStyleKey: 'meaning-review' },
      },
      lineage: {
        resolvedAt: new Date(plan.resolvedAt || plan.createdAt).toISOString(),
        activationIds: [pack.activationId],
        versionIds: [pack.versionId],
        contentHashes: [pack.contentHash],
      },
    },
  }
  const startedAt = new Date().toISOString()
  let grr
  let failure, transportReceipt, citationPresentation
  try {
    grr = await observeOutcomeDevelopmentCheckpoint('ARL_GRR_EXECUTE', () => (deps.createGovernedReasoningExecution || createGovernedReasoningExecution)({
      actorUserId,
      auditRequest,
      runtimeInstanceId,
      scopes,
      payload: {
        outputTypeKey: 'ARL_MEANING_REVIEW',
        requestedOutputTypeKey: 'arl-meaning-review',
        requestedStyleKey: 'meaning-review',
        executionIntent: pairReview ? 'Review the same saved Development/Test preview with the recorded source pair context.'
          : preview ? 'Review the exact saved Development/Test preview once.'
          : correctedReview ? 'Development/Test review of the exact saved candidate with revised Prioritisation and Evidence Use currentness instructions; separate result, no authoring or stage approval.'
          : baselineRepeat ? 'Development/Test one fixed saved-baseline repeat only; unchanged candidate/request, separate result, no authoring or stage approval.'
          : comparisonReview ? 'Development/Test re-review of the exact saved two-edit candidate only; no paragraph edit, saved Working Draft or stage approval.'
          : comparison ? 'Development/Test paragraph comparison only; not a saved Working Draft or stage approval.' : 'Review the immutable Working Draft meaning without applying changes.',
        idempotencyKey: preview ? `DEV_ARL_PREVIEW:${previewBinding}` : baselineRepeat ? baselineRepeatKey(baselineRepeat.receipt) : comparisonReview ? savedReviewKey(comparisonReview) : comparison ? comparisonKey(comparison) : authorisedProof ? readAuthorisedArlProof(authorisedProof).grrIdempotencyKey : `ARL_MEANING_REVIEW:${plan.planId}:v${plan.planVersion}:${bindingFingerprint.slice(0, 24)}`,
        workspaceType: 'PLATFORM',
        manifestId: plan.planId,
      },
      deps: {
        executionMode: 'LIVE_TEST',
        providerAdapter: async input => {
          const result = await providerAdapter({ ...input, ...(authorisedProof ? { authorisedReviewProof: authorisedProof } : {}),
            onResponseAcknowledged: previewReview?.onResponseAcknowledged,
            independentSubmissionKey: citationOmission?.successorOf ? previewBinding : undefined,
            ...(overlapReview ? { verifiedExcerptOverlaps: true } : {}),
            ...(citationOmission ? { citationOmission } : {}),
            ...(pairReview || baselineRepeat || comparisonReview?.transportVersion === NATIVE_CITATION_RECONCILIATION_TRANSPORT_VERSION || [THIRD_COMPARISON_VERSION, ...reusableComparisonVersions].includes(comparison?.contractVersion) ? { nativeCitationReconciliation: true } : {}),
            ...(pairReview || baselineRepeat || comparisonReview?.presentationFingerprint || [THIRD_COMPARISON_VERSION, ...reusableComparisonVersions].includes(comparison?.contractVersion) ? { relationshipScopePresentation: true } : {}),
            ...(correctedReview || passage11ReviewBasis ? { clarifyUnestablishedPriority: true, clarifyExcerptScope: true, clarifyCurrentness: true, clarifyAttribution: true } : {}),
            onRequestPrepared: (receipt, originalInstructionsReceipt, presentation) => {
              if (pairReview && ((successor ? receipt.payloadSha256 !== successor.payloadSha256 : receipt.contextHash !== pairReview.contextHash)
                || receipt.transportVersion !== NATIVE_CITATION_RECONCILIATION_TRANSPORT_VERSION)) {
                throw error('The pair-context request does not match the prior preview context.')
              }
              if (correctedReview) assertBaselineTransport(originalInstructionsReceipt, baselineRepeat.receipt.transportReceipt)
              if (baselineRepeat) baselineTransportVerified = correctedReview
                ? assertPriorityReviewTransport(receipt, baselineRepeat.receipt.transportReceipt)
                : assertBaselineTransport(receipt, baselineRepeat.receipt.transportReceipt)
              transportReceipt = receipt
              if (citationOmission && (presentation?.sectionKey !== citationOmission.sectionKey
                || presentation.manifest?.passageOrdinal !== citationOmission.passageOrdinal)) {
                throw error('The briefing citation omission was not prepared.')
              }
              citationPresentation = presentation
            } })
          if (baselineRepeat) {
            if (!baselineTransportVerified) throw error('The baseline request was not verified before dispatch.')
            assertBaselineTransport(result.metadata?.transportReceipt, baselineTransportVerified)
            if (result.metadata.requestIdentity !== baselineTransportVerified.payloadSha256
              || result.metadata.configurationVersion !== baselineRepeat.receipt.configurationVersion
              || result.provider?.model !== baselineRepeat.receipt.model || lower(result.provider?.providerKey) !== 'openai') throw error('The baseline provider result identity changed.')
            normalizeOutcomeArlProviderReview(result.output)
            return { ...result, metadata: { ...result.metadata, developmentComparisonBaselineRepeat: { ...baselineRepeat.receipt,
              verification: { status: correctedReview ? SAME_CONTEXT_REVIEW : 'EXACT_REQUEST_MATCH', transportReceipt: baselineTransportVerified }, reviewHash: hashOutcomeQualityStageValue(result.output) } } }
          }
          if (comparisonReview) {
            const receipt = assertOutcomeArlTransportReceipt(result.metadata?.transportReceipt, { succeeded: true })
            if (receipt.transportVersion !== comparisonReview.transportVersion) throw error('The saved-candidate re-review transport is invalid.')
            normalizeOutcomeArlProviderReview(result.output)
            return { ...result, metadata: { ...result.metadata, developmentComparisonReview: {
              ...comparisonReview, reviewHash: hashOutcomeQualityStageValue(result.output),
            } } }
          }
          if (!comparison) return result
          normalizeOutcomeArlProviderReview(result.output)
          return { ...result, metadata: { ...result.metadata,
            ...(passage11ReviewBasis ? { developmentComparisonReviewerBasis: { policyVersion: PRIORITY_REVIEW_VERSION, reviewFingerprint: passage11ReviewBasis } } : {}),
            developmentComparison: {
            ...comparison, reviewHash: hashOutcomeQualityStageValue(result.output),
          } } }
        },
        providerDescriptor,
        providerInput,
        resolveKnowledgeBinding: async () => knowledgeFacade,
        buildProviderSafeContext: async (contextArgs) => {
          const context = buildOutcomeArlMeaningReviewProviderSafeContext({ ...contextArgs, methodDocument, methodSelection: pack,
            sourceStageExecution: sourceStage, evidenceToMeaning: readRuntimeEvidenceToMeaningProviderProjection(plan),
            targetStageKey: OUTCOME_QUALITY_STAGES.ARL_MEANING_REVIEW })
          if (preview) return assertOutcomeArlMeaningReviewProviderSafeContext({ ...context, candidate: {
            ...context.candidate,
            sections: context.candidate.sections.map((section, index) => ({ ...section, content: preview.sections[index].content })),
          } })
          return comparison || comparisonReview || baselineRepeat ? assertOutcomeArlMeaningReviewProviderSafeContext({ ...context,
            candidate: comparisonReview || baselineRepeat ? reviewCandidate : comparison.candidate }) : context
        },
        assertProviderSafeContext: assertOutcomeArlMeaningReviewProviderSafeContext,
        providerContextContractVersion: OUTCOME_ARL_MEANING_REVIEW_PROVIDER_SAFE_CONTEXT_VERSION,
        providerContextBindingFingerprint: previewBinding || (baselineRepeat ? baselineRepeat.receipt.repeatFingerprint : comparisonReview ? comparisonReview.reviewFingerprint : comparison ? comparison.comparisonFingerprint : bindingFingerprint),
      },
    }))
  } catch (cause) {
    if (comparison || comparisonReview || baselineRepeat || preview) throw cause
    if (cause?.code !== 'OUTCOME_ARL_MEANING_REVIEW_PROVIDER_FAILED'
      && !(authorisedProof && cause?.code === 'ARL_AUTHORISED_REVIEW_INVALID')) throw cause
    failure = {
      failureCode: cause.details?.reason || 'ARL_MEANING_REVIEW_PROVIDER_REQUEST_FAILED',
      safeReason: 'ARL meaning review could not be completed.',
      retryable: !authorisedProof && /_(TIMEOUT|NETWORK_FAILED|TRANSIENT_FAILURE|REQUEST_FAILED)$/.test(cause.details?.reason || ''),
    }
  }
  if (baselineRepeat) {
    const current = await readBaselineRepeat({ parent: await validateComparisonHistory({ plan, sourceStage, existingArl,
      sessionId: developmentComparison.sessionId, messageId: developmentComparison.messageId,
      artifact: await readComparisonRecord(deps.GovernedRuntimeArtifact || GovernedRuntimeArtifact,
        comparisonArtifactFilter({ plan, sourceStage, sessionId: developmentComparison.sessionId }), { createdAt: -1, _id: -1 }, comparisonArtifactProjection),
      artifacts: deps.GovernedRuntimeArtifact || GovernedRuntimeArtifact, executions: deps.GovernedReasoningExecution || GovernedReasoningExecution }),
      plan, sessionId: developmentComparison.sessionId, artifacts: deps.GovernedRuntimeArtifact || GovernedRuntimeArtifact,
      executions: deps.GovernedReasoningExecution || GovernedReasoningExecution, edit: developmentComparison.edit, providerDescriptor, correctedReview })
    if (current.dto.status !== 'AVAILABLE') throw error('The exact baseline repeat was not saved.')
    return { comparisonOnly: true, baselineRepeat: current.dto }
  }
  if (preview) {
    const receipt = assertOutcomeArlTransportReceipt(transportReceipt, { succeeded: true })
    if ((successor && receipt.payloadSha256 !== successor.payloadSha256)
      || receipt.transportVersion !== (pairReview ? NATIVE_CITATION_RECONCILIATION_TRANSPORT_VERSION : AUTHORED_NATIVE_ARL_TRANSPORT_VERSION)
      || !/^grr_exec_[a-f0-9-]{36}$/.test(grr?.executionId || '')
      || !/^grr_art_[a-f0-9-]{36}$/.test(grr?.artifact?.runtimeArtifactId || '')) throw error('The exact preview review execution was not saved.')
    return { previewFingerprint: preview.fingerprint, previewBinding, method: methodDocument.source,
      review: normalizeOutcomeArlProviderReview(grr.artifact.generatedOutput), transportReceipt: receipt,
      executionId: grr.executionId, artifactId: grr.artifact.runtimeArtifactId,
      ...(citationOmission ? { citationPresentation } : {}) }
  }
  if (comparison || comparisonReview) {
    if (!/^grr_exec_[a-f0-9-]{36}$/.test(grr?.executionId || '') || !/^grr_art_[a-f0-9-]{36}$/.test(grr?.artifact?.runtimeArtifactId || '')) {
      throw error('The exact comparison execution identity was not saved.')
    }
    // GRR's public serializer deliberately scrubs scope keys in metadata. Read
    // the exact newly persisted artifact rather than trusting that projection.
    const saved = await readComparisonRecord(deps.GovernedRuntimeArtifact || GovernedRuntimeArtifact,
      { tenantId: plan.tenantId, customerId: plan.customerId, runtimeInstanceId,
        executionId: grr?.executionId, runtimeArtifactId: grr?.artifact?.runtimeArtifactId, status: 'GENERATED' }, null,
      comparisonReview ? savedReviewProjection : { generatedOutput: 1, 'safeJson.metadata.developmentComparison': 1 })
    if (comparisonReview) {
      return { comparisonOnly: true, reReview: await verifySavedComparisonReview({ artifact: saved, prepared: comparisonReview, plan,
        executions: deps.GovernedReasoningExecution || GovernedReasoningExecution }) }
    }
    const output = saved?.generatedOutput
    const receipt = saved?.safeJson?.metadata?.developmentComparison
    const expected = { ...comparison, reviewHash: hashOutcomeQualityStageValue(output) }
    if (!output || !receipt || hashOutcomeQualityStageValue(receipt) !== hashOutcomeQualityStageValue(expected)) {
      throw error('The exact comparison result was not saved.')
    }
    return { comparison: comparisonResult(comparison, output, grr.completedAt || new Date()), comparisonOnly: true }
  }
  if (authorisedProof && !grr && readAuthorisedArlProof(authorisedProof).responseState === 'FRESH') {
    throw Object.assign(new Error('The completed authorised response could not be used as an ARL review.'), {
      status: 409, code: 'ARL_AUTHORISED_REVIEW_UNRESOLVED', details: { reason: 'COMPLETED_RESPONSE_UNUSABLE',
        authorisedReview: readAuthorisedArlProof(authorisedProof) },
    })
  }
  let output
  if (grr) {
    const review = observeOutcomeDevelopmentCheckpoint('ARL_REVIEW_PARSE', () => normalizeOutcomeArlProviderReview(grr.artifact?.generatedOutput))
    if (observeOutcomeDevelopmentCheckpoint('ARL_RESULT', () => review.overallStatus) === 'FAIL') {
      failure = {
        failureCode: 'ARL_MEANING_REVIEW_REQUIRED_CHANGE',
        safeReason: 'ARL meaning review requires changes to the Working Draft.',
        retryable: false,
      }
    } else {
      output = buildOutcomeArlMeaningReviewOutput({ plan, sourceStageExecution: sourceStage, providerReview: review })
    }
  }
  const args = {
    plan,
    runtimeInstanceId,
    expectedPlanFingerprint,
    stageKey: OUTCOME_QUALITY_STAGES.ARL_MEANING_REVIEW,
    expectedLatestAttemptNumber: compositionReview ? existingArl.attemptNumber : 0,
    predecessorStageExecutionId: compositionReview ? existingArl.stageExecutionId : sourceStage.stageExecutionId,
    predecessorAttemptFingerprint: compositionReview ? existingArl.attemptFingerprint : sourceStage.attemptFingerprint,
    sourceStageExecution: sourceStage,
    status: failure ? OUTCOME_QUALITY_STAGE_STATUSES.FAILED : OUTCOME_QUALITY_STAGE_STATUSES.SUCCEEDED,
    ...(failure ? { failure } : { output }),
    executionIdentity: {
      executionMode: 'LIVE_TEST',
      ...(transportReceipt ? { transportReceipt } : {}),
      ...(authorisedProof ? { authorisedReview: unresolvedAuthorisedArlProof(authorisedProof) } : {}),
      providerKey: lower(providerDescriptor.providerKey),
      providerConfigurationVersion: configVersion,
      model: text(providerDescriptor.model),
      grrExecutionId: text(grr?.executionId),
      grrRuntimeArtifactId: text(grr?.artifact?.runtimeArtifactId),
      runtimeVersion: new Date(runtime.updatedAt).toISOString(),
    },
    startedAt,
    completedAt: new Date().toISOString(),
    requestBinding,
  }
  const candidate = observeOutcomeDevelopmentCheckpoint('ARL_CANDIDATE_BUILD', () => buildOutcomeQualityStageExecutionCandidate(args))
  const result = await observeOutcomeDevelopmentCheckpoint('ARL_STAGE_PERSIST', () => (deps.createOutcomeQualityStageExecution || createOutcomeQualityStageExecution)({
    planRecordId,
    runtimeInstanceId,
    expectedPlanFingerprint,
    ...args,
    expectedAttemptFingerprint: candidate.attemptFingerprint,
    actorUserId,
    requestBinding,
    deps: runtimeEvidenceStageDependencies(deps),
    scopes,
  }))
  return { idempotent: result.idempotent, stage: result.execution }
}

export const approveOutcomeWorkingDraftMeaning = async ({
  actorUserId,
  auditRequest,
  expectedPlanFingerprint,
  planRecordId,
  runtimeInstanceId,
  scopes,
  requestBinding,
  providerAdapter,
  providerDescriptor,
  authorisedReview,
  developmentComparison,
  previewReview,
  deps = {},
} = {}) => {
  if (previewReview && (!developmentParagraphComparisonEnabled() || authorisedReview || developmentComparison || !requestBinding)) {
    throw error('Development/Test preview review is unavailable.')
  }
  if (developmentComparison && (!developmentParagraphComparisonEnabled() || authorisedReview)) throw error('Development/Test comparison is unavailable.')
  if (!mongoose.isValidObjectId(actorUserId)
    || !mongoose.isValidObjectId(planRecordId)
    || !mongoose.isValidObjectId(runtimeInstanceId)
    || !SHA256_PATTERN.test(lower(expectedPlanFingerprint))) {
    throw error('ARL governed identity is invalid.')
  }
  const models = {
    OutcomeKnowledgeCompositionPlan: deps.OutcomeKnowledgeCompositionPlan || OutcomeKnowledgeCompositionPlan,
    OutcomeQualityStageExecution: deps.OutcomeQualityStageExecution || OutcomeQualityStageExecution,
    RuntimeInstance: deps.RuntimeInstance || RuntimeInstance,
  }
  const [selectedPlan, latestPlan, runtime] = await Promise.all([
    execQuery(models.OutcomeKnowledgeCompositionPlan.findOne({ _id: planRecordId, runtimeInstanceId, ...planScope(requestBinding) })),
    readLatest({ model: models.OutcomeKnowledgeCompositionPlan, filter: { runtimeInstanceId, ...planScope(requestBinding) }, sort: { planVersion: -1 } }),
    execQuery(models.RuntimeInstance.findOne({ _id: runtimeInstanceId })),
  ])
  if (!selectedPlan || !latestPlan || !runtime) throw error('ARL source records are unavailable.')
  const plan = assertCurrentPlan({ selectedPlan, latestPlan, runtime, runtimeInstanceId, expectedPlanFingerprint, requestBinding })
  await assertRuntimeEvidenceToMeaningReady({ plan, scopes, deps })
  await (deps.assertRuntimePermission || assertRuntimePermission)({
    actorUserId,
    scopes,
    customerId: toId(plan.customerId),
    tenantId: toId(plan.tenantId),
    permission: 'VMF_UPDATE',
  })
  const [sourceRecord, existingArl] = await Promise.all([
    readLatest({
      model: models.OutcomeQualityStageExecution,
      filter: {
        runtimeInstanceId,
        planId: plan.planId,
        ...stageScope(requestBinding),
        stageKey: OUTCOME_QUALITY_STAGES.WORKING_DRAFT,
      },
      sort: { attemptNumber: -1 },
    }),
    readLatest({
      model: models.OutcomeQualityStageExecution,
      filter: {
        runtimeInstanceId,
        planId: plan.planId,
        ...stageScope(requestBinding),
        stageKey: OUTCOME_QUALITY_STAGES.ARL_MEANING_REVIEW,
      },
      sort: { attemptNumber: -1 },
    }),
  ])
  const sourceStage = assertWorkingDraft({ sourceStage: sourceRecord, plan, runtimeInstanceId })
  if (requestBinding) {
    return executeRequestArl({
      actorUserId,
      auditRequest,
      expectedPlanFingerprint,
      plan,
      planRecordId,
      providerAdapter,
      providerDescriptor,
      requestBinding,
      runtime,
      runtimeInstanceId,
      scopes,
      sourceStage,
      existingArl,
      authorisedReview,
      developmentComparison,
      previewReview,
      deps,
    })
  }
  if (existingArl) {
    if (existingArl.status !== OUTCOME_QUALITY_STAGE_STATUSES.SUCCEEDED
      || existingArl.predecessorStageExecutionId !== sourceStage.stageExecutionId) {
      throw error('Existing ARL stage history is not reusable.')
    }
    return { idempotent: true, stage: serializeOutcomeQualityStageExecution(existingArl) }
  }
  const output = buildOutcomeArlMeaningReviewOutput({ plan, sourceStageExecution: sourceStage })
  const startedAt = new Date().toISOString()
  const completedAt = new Date().toISOString()
  const executionIdentity = {
    executionMode: 'INTERNAL_GOVERNED',
    providerKey: '',
    providerConfigurationVersion: '',
    model: '',
    grrExecutionId: '',
    grrRuntimeArtifactId: '',
    runtimeVersion: new Date(runtime.updatedAt).toISOString(),
  }
  const args = {
    plan,
    runtimeInstanceId,
    expectedPlanFingerprint,
    stageKey: OUTCOME_QUALITY_STAGES.ARL_MEANING_REVIEW,
    expectedLatestAttemptNumber: 0,
    predecessorStageExecutionId: sourceStage.stageExecutionId,
    predecessorAttemptFingerprint: sourceStage.attemptFingerprint,
    sourceStageExecution: sourceStage,
    status: OUTCOME_QUALITY_STAGE_STATUSES.SUCCEEDED,
    output,
    executionIdentity,
    startedAt,
    completedAt,
  }
  const candidate = buildOutcomeQualityStageExecutionCandidate(args)
  const createStage = deps.createOutcomeQualityStageExecution || createOutcomeQualityStageExecution
  const result = await createStage({
    planRecordId: toId(plan._id || plan.id),
    runtimeInstanceId,
    expectedPlanFingerprint,
    ...args,
    expectedAttemptFingerprint: candidate.attemptFingerprint,
    actorUserId,
    deps: runtimeEvidenceStageDependencies(deps),
    scopes,
  })
  return { idempotent: result.idempotent, stage: result.execution }
}

export default {
  approveOutcomeWorkingDraftMeaning,
  buildOutcomeArlMeaningReviewOutput,
}
