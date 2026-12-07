import { generateChecksum as hash } from './governanceAudit/checksumService.js'
import { RL_REQUIREMENT_APPLICABILITY_VERSION, projectOutcomeRlRequirementApplicabilityPolicy } from './outcomeRlRequirementApplicabilityPolicy.js'
import { assertOutcomeSelectedDocumentPrivacy } from './outcomeStudioProviderSafeContextService.js'

export const APPROVED_MEANING_RL_CONTEXT_VERSION = 'fs-003-rendered-expression-rl-provider-safe-context.v0.5'
export const APPROVED_MEANING_BASELINE_VERSION = 'rl-approved-meaning-baseline.v1'
export const hashOutcomeApprovedMeaningBaseline = hash
const dimensions = ['ANALYTICAL_STRENGTH', 'COHERENCE', 'PRIORITISATION', 'EVIDENCE_USE', 'DECISION_USEFULNESS']
const digest = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value)
const exact = (value, keys) => value && typeof value === 'object' && !Array.isArray(value)
  && Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key))
const fail = () => { throw Object.assign(new Error('The approved meaning baseline is unavailable or does not match its frozen source.'), {
  code: 'OUTCOME_RL_APPROVED_MEANING_BASELINE_INVALID', status: 409,
}) }
const text = value => typeof value === 'string' && value.trim() && value.length <= 255
const stageReceipt = stage => ({ stageExecutionId: stage.stageExecutionId, attemptFingerprint: stage.attemptFingerprint,
  inputFingerprint: stage.inputFingerprint, outputFingerprint: stage.outputFingerprint })
const validStage = stage => exact(stage, ['stageExecutionId', 'attemptFingerprint', 'inputFingerprint', 'outputFingerprint'])
  && text(stage.stageExecutionId) && ['attemptFingerprint', 'inputFingerprint', 'outputFingerprint'].every(key => digest(stage[key]))

export const assertOutcomeApprovedMeaningBaseline = (baseline, { projection, nativeWorkingDraftBasis, nativeExpression } = {}) => {
  if (!exact(baseline, ['contractVersion', 'binding', 'stages', 'workingDraft', 'approvedArl', 'reviewSource', 'claimsReference', 'frozenMeaningProjectionHash'])
    || baseline.contractVersion !== APPROVED_MEANING_BASELINE_VERSION
    || !exact(baseline.binding, ['tenantId', 'customerId', 'runtimeInstanceId', 'planId', 'planFingerprint', 'requestId', 'draftId', 'draftIterationId', 'qualityRunId'])
    || !['tenantId', 'customerId', 'runtimeInstanceId', 'planId', 'planFingerprint', 'qualityRunId'].every(key => text(baseline.binding[key]))
    || !['requestId', 'draftId', 'draftIterationId'].every(key => typeof baseline.binding[key] === 'string' && (baseline.binding[key] === '' || text(baseline.binding[key])))
    || ![0, 3].includes(['requestId', 'draftId', 'draftIterationId'].filter(key => baseline.binding[key] !== '').length)
    || !digest(baseline.binding.planFingerprint)
    || !exact(baseline.stages, ['shaping', 'narrative', 'workingDraft', 'arl']) || !Object.values(baseline.stages).every(validStage)
    || baseline.frozenMeaningProjectionHash !== projection?.projectionHash
    || baseline.stages.workingDraft.stageExecutionId !== nativeWorkingDraftBasis?.stageExecutionId
    || baseline.stages.workingDraft.outputFingerprint !== nativeWorkingDraftBasis.outputFingerprint) fail()
  const wd = baseline.workingDraft, arl = baseline.approvedArl, source = baseline.reviewSource
  if (!exact(wd, ['outputType', 'schemaVersion', 'draftVersion', 'compositionVersion', 'title', 'sections', 'assumptions', 'visibleGaps'])
    || !text(wd.outputType) || !text(wd.schemaVersion) || !text(wd.title) || !text(wd.compositionVersion)
    || !Number.isInteger(wd.draftVersion) || wd.draftVersion < 1 || !Array.isArray(wd.assumptions) || !Array.isArray(wd.visibleGaps)
    || !Array.isArray(wd.sections) || wd.sections.length !== nativeWorkingDraftBasis.witness.sections.length
    || !exact(arl, ['findings', 'approvedMeaning', 'methodContentHashes'])
    || !Array.isArray(arl.findings) || arl.findings.length !== 5 || !Array.isArray(arl.methodContentHashes) || arl.methodContentHashes.length !== 1
    || !/^sha256:[a-f0-9]{64}$/.test(arl.methodContentHashes[0] || '')
    || !exact(source, ['executionId', 'artifactId', 'reviewHash', 'payloadSha256', 'methodContentHash', 'reviewedCandidateSha256', 'overallStatus', 'dimensions'])
    || !text(source.executionId) || !text(source.artifactId) || source.overallStatus !== 'PASS'
    || ['reviewHash', 'payloadSha256', 'methodContentHash', 'reviewedCandidateSha256'].some(key => !digest(source[key]))
    || source.methodContentHash !== arl.methodContentHashes[0].replace(/^sha256:/, '')
    || !Array.isArray(source.dimensions) || source.dimensions.length !== 5) fail()
  for (const dimension of dimensions) {
    const rows = arl.findings.filter(row => row.dimension === dimension)
    const passed = source.dimensions.filter(row => row.dimension === dimension)
    if (rows.length !== 1 || !exact(rows[0], ['findingKey', 'dimension', 'severity', 'finding', 'requiredChange', 'disposition', 'changeApplied'])
      || !text(rows[0].findingKey) || typeof rows[0].finding !== 'string' || !rows[0].finding.trim()
      || rows[0].requiredChange !== false || rows[0].changeApplied !== false || rows[0].disposition !== 'ACCEPTED_NO_CHANGE'
      || passed.length !== 1 || !exact(passed[0], ['dimension', 'status', 'requiredChange'])
      || passed[0].status !== 'PASS' || passed[0].requiredChange !== false) fail()
    assertOutcomeSelectedDocumentPrivacy(rows[0].finding)
  }
  const adopted = nativeWorkingDraftBasis.witness.adoption
  const claims = []
  wd.sections.forEach((section, index) => {
    const witness = nativeWorkingDraftBasis.witness.sections[index]
    const ledger = projection.sectionLedger[index]
    if (!exact(section, ['order', 'sectionKey', 'title', 'content', 'role', 'truthReferences', 'assumptions', 'gaps', 'claimKeys'])
      || section.order !== index + 1 || section.sectionKey !== witness.sectionKey || section.sectionKey !== ledger.targetSectionKey
      || section.title !== ledger.heading || section.role !== witness.role || typeof section.content !== 'string'
      || hash(section.content) !== witness.contentHash || !Array.isArray(section.truthReferences)
      || !Array.isArray(section.assumptions) || !Array.isArray(section.gaps)
      || hash(section.claimKeys) !== hash(witness.claimKeys)
      || hash(section.claimKeys) !== hash(ledger.claimKeys.filter(key => key !== adopted?.omittedClaimKey))) fail()
    assertOutcomeSelectedDocumentPrivacy(section.content)
    section.claimKeys.forEach(key => {
      const matching = projection.claimProjections.filter(claim => claim.claimKey === key)
      if (matching.length !== 1) fail()
      claims.push(matching[0])
    })
  })
  const reference = baseline.claimsReference
  const omission = adopted ? { claimKey: adopted.omittedClaimKey, decisionKey: adopted.omittedDecisionKey } : null
  if (!exact(reference, ['path', 'projectionHash', 'orderedClaimKeys', 'contentHash', 'retainedOnlyOmission'])
    || reference.path !== 'evidenceToMeaning.claimProjections' || reference.projectionHash !== projection.projectionHash
    || hash(reference.orderedClaimKeys) !== hash(claims.map(claim => claim.claimKey))
    || reference.contentHash !== hash(claims) || hash(reference.retainedOnlyOmission) !== hash(omission)) fail()
  const meaning = arl.approvedMeaning
  if (!exact(meaning, ['state', 'version', 'workingDraftStageExecutionId', 'workingDraftOutputFingerprint', 'meaningSummary', 'decisionLogic', 'meaningFingerprint', 'decisionLogicFingerprint'])
    || meaning.state !== 'APPROVED' || !Number.isInteger(meaning.version) || meaning.version < 1
    || meaning.workingDraftStageExecutionId !== baseline.stages.workingDraft.stageExecutionId
    || meaning.workingDraftOutputFingerprint !== baseline.stages.workingDraft.outputFingerprint
    || typeof meaning.meaningSummary !== 'string' || !meaning.meaningSummary.trim()
    || meaning.decisionLogicFingerprint !== hash(meaning.decisionLogic)
    || hash(meaning.decisionLogic) !== hash(projection.decisionProjections.filter(row => row.decisionKey !== adopted?.omittedDecisionKey))
    || meaning.meaningFingerprint !== hash({ workingDraftStageExecutionId: meaning.workingDraftStageExecutionId,
      workingDraftOutputFingerprint: meaning.workingDraftOutputFingerprint, decisionLogicFingerprint: meaning.decisionLogicFingerprint })) fail()
  assertOutcomeSelectedDocumentPrivacy(meaning.meaningSummary)
  if (nativeExpression && (nativeExpression.sourceNarrative.stageExecutionId !== baseline.stages.narrative.stageExecutionId
    || nativeExpression.sourceNarrative.outputFingerprint !== baseline.stages.narrative.outputFingerprint)) fail()
  return baseline
}

export const projectOutcomeApprovedMeaningBaselineReceipt = baseline => ({
  contractVersion: APPROVED_MEANING_BASELINE_VERSION,
  approvedMeaningBaselineHash: hash(baseline),
  shapingStageExecutionId: baseline.stages.shaping.stageExecutionId,
  narrativeStageExecutionId: baseline.stages.narrative.stageExecutionId,
  arlStageExecutionId: baseline.stages.arl.stageExecutionId,
  workingDraftStageExecutionId: baseline.stages.workingDraft.stageExecutionId,
  workingDraftOutputFingerprint: baseline.stages.workingDraft.outputFingerprint,
  arlOutputFingerprint: baseline.stages.arl.outputFingerprint,
  reviewExecutionId: baseline.reviewSource.executionId,
  reviewArtifactId: baseline.reviewSource.artifactId,
})

export { RL_REQUIREMENT_APPLICABILITY_VERSION }
export const projectOutcomeRlRequirementApplicabilityReceipt = (baseline, options) =>
  projectOutcomeRlRequirementApplicabilityPolicy(hash(projectOutcomeApprovedMeaningBaselineReceipt(baseline)), options)

export const loadOutcomeApprovedMeaningBaseline = async ({ plan, sourceStageExecution, projection, models, session }) => {
  const source = sourceStageExecution
  const scope = { tenantId: plan.tenantId, customerId: plan.customerId, runtimeInstanceId: plan.runtimeInstanceId,
    planId: plan.planId, requestId: plan.requestId, draftId: source.draftId, draftIterationId: source.draftIterationId }
  const read = query => {
    if (session && typeof query.session === 'function') query = query.session(session)
    return typeof query.lean === 'function' ? query.lean() : query
  }
  const stage = async (id, key) => {
    const row = await read(models.OutcomeQualityStageExecution.findOne({ ...scope, stageExecutionId: id }))
    if (!row || row.stageKey !== key || row.status !== 'SUCCEEDED' || row.planFingerprint !== plan.planFingerprint
      || row.qualityRunId !== source.qualityRunId || hash(row.inputSnapshot) !== row.inputFingerprint || hash(row.outputSnapshot) !== row.outputFingerprint) fail()
    return row
  }
  if (source?.stageKey !== 'OUTPUT_SHAPING' || source.status !== 'SUCCEEDED' || hash(source.outputSnapshot) !== source.outputFingerprint
    || Object.entries(scope).some(([key, value]) => String(source[key] || '') !== String(value || ''))) fail()
  const narrative = await stage(source.inputSnapshot.sourceStage.stageExecutionId, 'OUTCOME_NARRATIVE_PLAN')
  const arl = await stage(narrative.inputSnapshot.sourceStage.stageExecutionId, 'ARL_MEANING_REVIEW')
  const wd = await stage(arl.inputSnapshot.sourceStage.stageExecutionId, 'WORKING_DRAFT')
  const guidance = await stage(wd.inputSnapshot.sourceStage.stageExecutionId, 'FRAMEWORK_GUIDANCE')
  const { buildOutcomeQualityStageExecutionCandidate, assertReviewedPreviewAdoptedStage } = await import('./outcomeQualityStageExecutionService.js')
  for (const [row, predecessor] of [[wd, guidance], [arl, wd], [narrative, arl], [source, narrative]]) {
    if (row.inputSnapshot.sourceStage.outputFingerprint !== predecessor.outputFingerprint
      || row.inputSnapshot.sourceStage.attemptFingerprint !== predecessor.attemptFingerprint) fail()
    const rebuilt = buildOutcomeQualityStageExecutionCandidate({ plan, runtimeInstanceId: plan.runtimeInstanceId,
      expectedPlanFingerprint: plan.planFingerprint, stageKey: row.stageKey, expectedLatestAttemptNumber: row.attemptNumber - 1,
      predecessorStageExecutionId: row.predecessorStageExecutionId, predecessorAttemptFingerprint: row.predecessorAttemptFingerprint,
      sourceStageExecution: predecessor, status: row.status, output: row.outputSnapshot, executionIdentity: row.executionIdentity,
      startedAt: row.startedAt, completedAt: row.completedAt,
      requestBinding: { requestId: row.requestId, draftId: row.draftId, draftIterationId: row.draftIterationId } })
    if (rebuilt.attemptFingerprint !== row.attemptFingerprint || rebuilt.inputFingerprint !== row.inputFingerprint || rebuilt.outputFingerprint !== row.outputFingerprint) fail()
  }
  const adopted = wd.executionIdentity.reviewedPreviewAdoption
  if (adopted) {
    await assertReviewedPreviewAdoptedStage({ stage: wd, plan, runtimeInstanceId: plan.runtimeInstanceId, models, session })
    await assertReviewedPreviewAdoptedStage({ stage: arl, workingDraftStage: wd, plan, runtimeInstanceId: plan.runtimeInstanceId, models, session })
  }
  const reviewExecutionId = adopted?.reviewExecutionId || arl.executionIdentity.grrExecutionId
  const reviewArtifactId = adopted?.reviewArtifactId || arl.executionIdentity.grrRuntimeArtifactId
  const artifactScope = { tenantId: plan.tenantId, customerId: plan.customerId, runtimeInstanceId: plan.runtimeInstanceId }
  const [execution, artifact] = await Promise.all([
    read(models.GovernedReasoningExecution.findOne({ ...artifactScope, executionId: reviewExecutionId, status: 'COMPLETED' })),
    read(models.GovernedRuntimeArtifact.findOne({ ...artifactScope, executionId: reviewExecutionId, runtimeArtifactId: reviewArtifactId, status: 'GENERATED' })),
  ])
  const review = artifact?.generatedOutput
  const methods = arl.inputSnapshot.stage.assignedPacks
  if (!execution || execution.providerMode !== 'LIVE_TEST' || execution.provider?.liveProvider !== true
    || !artifact || review?.overallStatus !== 'PASS' || review.findings?.length !== 5
    || hash(artifact.safeJson?.output) !== hash(review) || methods.length !== 1
    || !dimensions.every(dimension => review.findings.filter(row => row.dimension === dimension && row.status === 'PASS' && row.requiredChange === false).length === 1)) fail()
  const { buildOutcomeArlMeaningReviewOutput, buildOutcomeArlRequestBindingFingerprint } = await import('./outcomeArlMeaningReviewService.js')
  if (!adopted) {
    const receipts = execution.executionEvidence?.methodDocumentReceipts
    const selected = plan.payload.resolution.selectedPacks.find(row => row.activationId === methods[0].activationId)
    if (!Array.isArray(receipts) || receipts.length !== 1 || receipts[0].role !== 'ARL'
      || !selected || ['packId', 'packKey', 'versionId', 'semanticVersion', 'contentHash'].some(key => receipts[0][key] !== selected[key])) fail()
    const methodSource = Object.fromEntries(['packId', 'packKey', 'versionId', 'semanticVersion', 'contentHash', 'contentFormat'].map(key => [key, receipts[0][key]]))
    const binding = buildOutcomeArlRequestBindingFingerprint({ plan, sourceStage: wd, methodDocument: { source: methodSource } })
    if (execution.idempotencyKey !== `ARL_MEANING_REVIEW:${plan.planId}:v${plan.planVersion}:${binding.slice(0, 24)}`
      || artifact.safeJson?.metadata?.responseSchema?.strict !== true || artifact.safeJson.metadata.responseSchema.parsed !== true) fail()
  }
  if (hash(buildOutcomeArlMeaningReviewOutput({ plan, sourceStageExecution: wd, providerReview: review })) !== arl.outputFingerprint) fail()
  const { projectOutcomeArlWorkingDraftCandidate } = await import('./outcomeArlMeaningReviewProviderSafeContextService.js')
  const { createHash } = await import('node:crypto')
  const candidateHash = createHash('sha256').update(JSON.stringify(projectOutcomeArlWorkingDraftCandidate(wd.outputSnapshot))).digest('hex')
  const approvedClaims = wd.outputSnapshot.sections.flatMap(section => section.claims)
  if (approvedClaims.some(claim => hash(claim) !== hash(projection.claimProjections.find(row => row.claimKey === claim.claimKey)))) fail()
  const baseline = {
    contractVersion: APPROVED_MEANING_BASELINE_VERSION,
    binding: Object.fromEntries(['tenantId', 'customerId', 'runtimeInstanceId', 'planId', 'planFingerprint', 'requestId', 'draftId', 'draftIterationId', 'qualityRunId'].map(key => [key, String(source[key] ?? '')])),
    stages: { shaping: stageReceipt(source), narrative: stageReceipt(narrative), workingDraft: stageReceipt(wd), arl: stageReceipt(arl) },
    workingDraft: { outputType: wd.outputSnapshot.outputType, schemaVersion: wd.outputSnapshot.schemaVersion, draftVersion: wd.outputSnapshot.draftVersion,
      compositionVersion: wd.outputSnapshot.compositionVersion, title: wd.outputSnapshot.title,
      sections: wd.outputSnapshot.sections.map(section => ({ order: section.order, sectionKey: section.sectionKey, title: section.title, content: section.content,
        role: source.inputSnapshot.evidenceToMeaning.nativeWorkingDraftBasis.witness.sections.find(row => row.sectionKey === section.sectionKey).role,
        truthReferences: section.truthReferences, assumptions: section.assumptions, gaps: section.gaps, claimKeys: section.claims.map(claim => claim.claimKey) })),
      assumptions: wd.outputSnapshot.assumptions, visibleGaps: wd.outputSnapshot.visibleGaps },
    approvedArl: { findings: arl.outputSnapshot.findings, approvedMeaning: arl.outputSnapshot.approvedMeaning, methodContentHashes: methods.map(row => row.contentHash) },
    reviewSource: { executionId: reviewExecutionId, artifactId: reviewArtifactId, reviewHash: hash(review),
      payloadSha256: artifact.safeJson.metadata.requestIdentity, methodContentHash: methods[0].contentHash.replace(/^sha256:/, ''),
      reviewedCandidateSha256: candidateHash, overallStatus: review.overallStatus,
      dimensions: review.findings.map(({ dimension, status, requiredChange }) => ({ dimension, status, requiredChange })) },
    claimsReference: { path: 'evidenceToMeaning.claimProjections', projectionHash: projection.projectionHash,
      orderedClaimKeys: approvedClaims.map(claim => claim.claimKey), contentHash: hash(approvedClaims),
      retainedOnlyOmission: adopted ? { claimKey: adopted.omittedClaimKey, decisionKey: adopted.omittedDecisionKey } : null },
    frozenMeaningProjectionHash: projection.projectionHash,
  }
  return assertOutcomeApprovedMeaningBaseline(baseline, { projection,
    nativeWorkingDraftBasis: source.inputSnapshot.evidenceToMeaning.nativeWorkingDraftBasis,
    nativeExpression: source.inputSnapshot.evidenceToMeaning.nativeStageOutput?.expression })
}
