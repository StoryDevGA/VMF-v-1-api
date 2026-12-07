import { OutcomeDraft, OutcomeDraftIteration, OutcomeKnowledgeCompositionPlan, OutcomeQualityStageExecution } from '../models/index.js'
import { OUTCOME_QUALITY_STAGE_SEQUENCE } from '../constants/outcomeGovernedQuality.js'
import { OUTCOME_STUDIO_GOVERNED_PHASE } from '../constants/runtimeOutcomeStudio.js'
import { originalOutcomeQualityStageFilter } from '../utils/outcomeQualityStageSubjects.js'
import { assertOutcomeNativeReviewMembership } from '../utils/outcomeEvidenceSnapshot.js'
import { assertOutcomeKnowledgeCompositionPlanIntegrity, assertOutcomeKnowledgeCompositionPlanMatchesRuntime } from './outcomeKnowledgeCompositionPlanService.js'
import { buildOutcomeQualityStageExecutionCandidate, hashOutcomeQualityStageValue as hash } from './outcomeQualityStageExecutionService.js'
import { readRuntimeEvidenceToMeaningContract, readRuntimeEvidenceToMeaningProviderProjection } from './outcomeRuntimeEvidenceToMeaningService.js'
import { buildGovernedDraftCustomerContent } from './outcomeGovernedDraftContentService.js'
import { projectOutcomeGovernedQualityStageReceipt } from './outcomeGovernedQualityChainValidationService.js'

export const SAVED_DRAFT_LINEAGE_VERSION = 'saved-outcome-draft-lineage.v1'
const sequence = OUTCOME_QUALITY_STAGE_SEQUENCE.slice(0, 6)
const rawHash = /^[a-f0-9]{64}$/
const prefixedHash = /^sha256:[a-f0-9]{64}$/
const text = value => String(value ?? '').trim()
const plain = value => value?.toObject ? value.toObject({ depopulate: true }) : value
const same = (left, right) => hash(left) === hash(right)
const reject = (reason = 'SAVED_LINEAGE_INTEGRITY_FAILED') => { throw Object.assign(new Error(reason), { savedLineageReason: reason }) }
const requireValue = (condition, reason) => { if (!condition) reject(reason) }
const strings = values => Array.isArray(values) && values.every(value => typeof value === 'string' && value.length > 0)
const unique = values => [...new Set(values)].sort()
const limitations = [
  'This read-only view is derived from saved records. It does not change the locked Intelligence Graph or create approval.',
  'Recorded section support and frozen section inputs do not mean every input was quoted, independently verified or accepted as a new draft claim.',
  'Framework Guidance is method guidance, not customer evidence. Retained-only evidence is not promoted to draft use.',
]
const reasons = new Set(['SAVED_LINEAGE_SCOPE_MISMATCH', 'SAVED_LINEAGE_NOT_CURRENT', 'SAVED_LINEAGE_INCOMPLETE',
  'SAVED_LINEAGE_INTEGRITY_FAILED', 'SAVED_LINEAGE_READ_UNAVAILABLE', 'SAVED_LINEAGE_BOUND_EXCEEDED'])
const unavailable = (status, reason) => ({ contractVersion: SAVED_DRAFT_LINEAGE_VERSION, status, reason,
  binding: null, basis: null, stages: [], graph: { nodes: [], edges: [] }, limitations: [...limitations] })

export const assertOutcomeSavedDraftStageReceipt = (stage, receipt) => {
  requireValue(same(projectOutcomeGovernedQualityStageReceipt(stage), receipt))
}

export const assertOutcomeSavedDraftFrozenBinding = ({ runtime, snapshot }) => {
  const control = runtime.__evidenceSnapshotControl
  const pointer = control === undefined ? runtime.lockedEvidenceSnapshot : control?.pointer
  const frozen = snapshot.inventoryReceipt.frozenMembership
  requireValue((control === undefined || control?.pointerRecorded === true) && pointer && frozen?.body
    && snapshot.inventoryReceipt.completeness === 'COMPLETE' && snapshot.inventoryReceipt.sectionReadiness === 'REFERENCES_RESOLVED'
    && snapshot.inventoryReceipt.scope.stateVersion === runtime.stateVersion
    && frozen.body.basisStateVersion === runtime.stateVersion
    && same(pointer, { contractVersion: frozen.body.contractVersion, snapshotId: frozen.snapshotId,
      membershipHash: frozen.membershipHash, basisStateVersion: frozen.body.basisStateVersion,
      lockSnapshotId: frozen.body.lockTruthRecord.snapshotId, lockSnapshotHash: frozen.body.lockTruthRecord.snapshotHash }), 'SAVED_LINEAGE_NOT_CURRENT')
}

// Joins only stored identifiers. In particular, output-section keys are never aliases for VMF sections.
export const projectOutcomeSavedDraftLineageGraph = ({ snapshot, projection, acceptedSections, workingDraft, draft }) => {
  const sources = snapshot.sourceRegistry
  const assertions = projection.nativeSourceProposal?.assertions
  requireValue(Array.isArray(sources) && Array.isArray(assertions) && Array.isArray(acceptedSections))
  requireValue(sources.length <= 50 && assertions.length <= 50 && acceptedSections.length <= 50, 'SAVED_LINEAGE_BOUND_EXCEEDED')
  const nodes = [], edges = []
  const addNode = (type, recordId, label, details) => {
    const id = `${type}:${recordId}`
    requireValue(!nodes.some(node => node.id === id) && typeof label === 'string' && label.length <= 255)
    nodes.push({ id, type, label, details })
    return id
  }
  const addEdge = (type, from, to, basis) => {
    const value = { type, from, to, basis: { claimKeys: [], evidenceObjectIds: [], sourceSectionKeys: [], targetSectionKeys: [], ...basis } }
    const id = `edge:${hash(value)}`
    if (!edges.some(edge => edge.id === id)) edges.push({ id, ...value })
  }
  const sourceNodes = new Map(), evidenceNodes = new Map()
  const ledger = workingDraft.inputSnapshot?.workingDraftReferenceLedger
  requireValue(ledger && ['working-draft-reference-ledger.v1', 'working-draft-reference-ledger.v2'].includes(ledger.version))
  const { fingerprint, ...ledgerBody } = ledger
  requireValue(rawHash.test(fingerprint || '') && fingerprint === hash(ledgerBody) && Array.isArray(ledger.claims))
  const admitted = workingDraft.outputSnapshot.sections.flatMap(section => section.claims.map(claim => ({ claim, section })))
  requireValue(!Object.hasOwn(ledger, 'retainedOnly') || (ledger.retainedOnly && typeof ledger.retainedOnly === 'object'
    && !Array.isArray(ledger.retainedOnly) && typeof ledger.retainedOnly.claimKey === 'string' && ledger.retainedOnly.claimKey.trim().length > 0))
  const omitted = ledger.retainedOnly?.claimKey
  requireValue(!omitted || !admitted.some(row => row.claim.claimKey === omitted))
  let retainedEvidenceId
  if (omitted) {
    const retainedRows = ledger.claims.filter(row => row.claimKey === omitted)
    const retainedCustomers = projection.customerClaims.filter(row => row.claimKey === omitted)
    requireValue(retainedRows.length === 1 && retainedCustomers.length === 1)
    const customer = retainedCustomers[0]
    const retainedAssertions = assertions.filter(row => row.evidenceReference === customer.evidenceReference)
    requireValue(retainedAssertions.length === 1 && retainedAssertions[0].sourceReference === customer.sourceReference
      && sources.filter(row => row.sourceId === customer.sourceReference).length === 1)
    retainedEvidenceId = customer.evidenceReference
  }
  const admittedByEvidence = new Map(), sectionUse = new Map()
  for (const { claim, section } of admitted) {
    const entries = ledger.claims.filter(row => row.claimKey === claim.claimKey)
    const customers = projection.customerClaims.filter(row => row.claimKey === claim.claimKey)
    requireValue(entries.length === 1 && customers.length === 1 && claim.claimKey !== omitted)
    const entry = entries[0], customer = customers[0]
    requireValue(strings(entry.sourceSectionKeys) && strings(entry.targetSectionKeys)
      && same(unique(entry.sourceSectionKeys), unique(customer.sourceSectionKeys))
      && same(unique(entry.targetSectionKeys), unique(customer.sectionKeys))
      && section.truthReferences.includes(section.sectionKey) && entry.targetSectionKeys.includes(section.sectionKey))
    requireValue(same(claim, projection.claimProjections.find(row => row.claimKey === claim.claimKey)))
    const assertion = assertions.find(row => row.evidenceReference === customer.evidenceReference)
    requireValue(assertion && assertion.sourceReference === customer.sourceReference)
    admittedByEvidence.set(customer.evidenceReference, true)
    for (const key of entry.sourceSectionKeys) {
      const accepted = acceptedSections.filter(row => row.stateSectionKey === key)
      requireValue(accepted.length === 1)
      const use = sectionUse.get(key) || { claimKeys: [], evidenceObjectIds: [], sourceSectionKeys: [key], targetSectionKeys: [] }
      use.claimKeys.push(claim.claimKey)
      use.evidenceObjectIds.push(customer.evidenceReference)
      use.targetSectionKeys.push(section.sectionKey)
      sectionUse.set(key, use)
    }
  }
  for (const source of sources) {
    const url = source.sourceRef || source.url
    // eslint-disable-next-line no-control-regex
    requireValue(typeof url === 'string' && url.length <= 2048 && !/[\u0000-\u001f\u007f]/u.test(url))
    let parsed
    try { parsed = new URL(url) } catch { reject() }
    requireValue(parsed.protocol === 'https:' && !parsed.username && !parsed.password && prefixedHash.test(source.contentHash || ''))
    sourceNodes.set(source.sourceId, addNode('SOURCE', source.sourceId, `${parsed.hostname}${parsed.pathname}`.slice(0, 255), {
      sourceId: source.sourceId, url, contentHash: source.contentHash, capturedAt: source.sourceCapture.capturedAt,
    }))
  }
  for (const assertion of assertions) {
    const source = sourceNodes.get(assertion.sourceReference), capture = assertion.capture
    requireValue(source && capture && ['originalContentHash', 'captureTextHash', 'excerptHash'].every(key => prefixedHash.test(capture[key] || ''))
      && capture.coordinateSystem === 'UTF16_CODE_UNIT' && Number.isSafeInteger(capture.start) && capture.start >= 0
      && Number.isSafeInteger(capture.end) && capture.end > capture.start)
    const node = addNode('EVIDENCE', assertion.evidenceReference, 'Accepted source assertion', {
      evidenceObjectId: assertion.evidenceReference, sourceId: assertion.sourceReference,
      usageDisposition: admittedByEvidence.has(assertion.evidenceReference) ? 'ADMITTED_SOURCE_ASSERTION'
        : assertion.evidenceReference === retainedEvidenceId ? 'RETAINED_ONLY' : 'NOT_ASSIGNED_IN_CLAIM_LEDGER',
      capturedAt: capture.capturedAt, start: capture.start, end: capture.end, coordinateSystem: capture.coordinateSystem,
      originalContentHash: capture.originalContentHash, captureTextHash: capture.captureTextHash, excerptHash: capture.excerptHash,
    })
    evidenceNodes.set(assertion.evidenceReference, node)
    addEdge('SOURCE_PRODUCES_EVIDENCE', source, node, { evidenceObjectIds: [assertion.evidenceReference] })
  }
  const draftNode = addNode('DRAFT', draft.currentIterationId, draft.title, { draftId: draft.draftId, draftIterationId: draft.currentIterationId })
  for (const section of acceptedSections) {
    requireValue(prefixedHash.test(section.truthHash || ''))
    const node = addNode('ACCEPTED_SECTION', section.stateSectionKey, section.sectionKey, {
      sectionKey: section.sectionKey, stateSectionKey: section.stateSectionKey, truthHash: section.truthHash,
    })
    const coverage = snapshot.inventoryReceipt.sectionCoverage.filter(row => row.sectionKey === section.stateSectionKey)
    requireValue(coverage.length === 1 && strings(coverage[0].evidenceIds) && !coverage[0].missingReferences.length)
    for (const evidenceId of unique(coverage[0].evidenceIds)) {
      requireValue(evidenceNodes.has(evidenceId))
      addEdge('RECORDED_SECTION_SUPPORT', evidenceNodes.get(evidenceId), node, {
        evidenceObjectIds: [evidenceId], sourceSectionKeys: [section.stateSectionKey],
      })
    }
    const use = sectionUse.get(section.stateSectionKey)
    if (use) addEdge('FROZEN_SECTION_INPUT', node, draftNode, Object.fromEntries(Object.entries(use).map(([key, value]) => [key, unique(value)])))
  }
  requireValue(nodes.length <= 151 && edges.length <= 2600, 'SAVED_LINEAGE_BOUND_EXCEEDED')
  return { nodes, edges }
}

export const loadOutcomeSavedDraftLineage = async ({ runtimeInstance, session: sessionValue, models: overrides = {} } = {}) => {
  try {
    const runtime = plain(runtimeInstance), session = plain(sessionValue)
    const scope = { tenantId: runtime.tenantId, customerId: runtime.customerId, runtimeInstanceId: runtime._id || runtime.id }
    const scoped = row => row && ['tenantId', 'customerId', 'runtimeInstanceId'].every(key => text(row[key]) === text(scope[key]))
    requireValue(scoped(session), 'SAVED_LINEAGE_SCOPE_MISMATCH')
    const request = session.contextBindings?.requestPlan
    if (!request?.planId) return unavailable('NOT_RECORDED', 'NO_SAVED_GOVERNED_DRAFT')
    const models = { OutcomeDraft, OutcomeDraftIteration, OutcomeKnowledgeCompositionPlan, OutcomeQualityStageExecution, ...overrides }
    const deadline = Date.now() + 10000
    const read = async (query, limit) => {
      const remaining = deadline - Date.now()
      requireValue(remaining > 0, 'SAVED_LINEAGE_READ_UNAVAILABLE')
      if (limit && typeof query.limit === 'function') query = query.limit(limit)
      if (typeof query.maxTimeMS === 'function') query = query.maxTimeMS(remaining)
      try { return await (typeof query.lean === 'function' ? query.lean() : query) }
      catch { reject('SAVED_LINEAGE_READ_UNAVAILABLE') }
    }
    const drafts = await read(models.OutcomeDraft.find({ ...scope, sessionId: session.sessionId, status: 'ACTIVE',
      'lineageSummary.governedQualityChain.planId': request.planId, 'lineageSummary.governedQualityChain.requestId': request.requestId }), 2)
    if (!drafts.length) return unavailable('NOT_RECORDED', 'NO_SAVED_GOVERNED_DRAFT')
    requireValue(drafts.length === 1, 'SAVED_LINEAGE_INCOMPLETE')
    const draft = plain(drafts[0])
    requireValue(scoped(draft) && draft.sessionId === session.sessionId && draft.status === 'ACTIVE'
      && draft.phase === OUTCOME_STUDIO_GOVERNED_PHASE, 'SAVED_LINEAGE_SCOPE_MISMATCH')
    const [iteration, plan] = await Promise.all([
      read(models.OutcomeDraftIteration.findOne({ ...scope, sessionId: session.sessionId, draftId: draft.draftId, draftIterationId: draft.currentIterationId, status: 'CURRENT' })),
      read(models.OutcomeKnowledgeCompositionPlan.findOne({ ...scope, planId: request.planId, requestId: request.requestId })),
    ])
    requireValue(scoped(draft) && scoped(iteration) && scoped(plan), 'SAVED_LINEAGE_SCOPE_MISMATCH')
    requireValue(iteration.sessionId === session.sessionId && iteration.draftId === draft.draftId
      && iteration.draftIterationId === draft.currentIterationId && iteration.status === 'CURRENT'
      && iteration.phase === OUTCOME_STUDIO_GOVERNED_PHASE, 'SAVED_LINEAGE_SCOPE_MISMATCH')
    requireValue(session.status === 'ACTIVE' && runtime.status === 'LOCKED' && request.planFingerprint === plan.planFingerprint, 'SAVED_LINEAGE_NOT_CURRENT')
    assertOutcomeKnowledgeCompositionPlanIntegrity(plan)
    assertOutcomeKnowledgeCompositionPlanMatchesRuntime(plan, runtime)
    const chain = iteration.lineageSummary?.governedQualityChain
    requireValue(chain?.status === 'PASSED' && chain.contractVersion === 'outcome-studio.governed-quality-chain.v1'
      && same(chain, draft.lineageSummary?.governedQualityChain) && chain.planId === plan.planId && chain.planFingerprint === plan.planFingerprint
      && chain.requestId === request.requestId && chain.draftId === draft.draftId && chain.draftIterationId === iteration.draftIterationId
      && iteration.iterationNumber === draft.currentIterationNumber && chain.stages?.length === 6, 'SAVED_LINEAGE_INCOMPLETE')
    const records = await read(models.OutcomeQualityStageExecution.find(originalOutcomeQualityStageFilter({ ...scope, planId: plan.planId,
      requestId: request.requestId, draftId: draft.draftId, draftIterationId: iteration.draftIterationId,
      stageExecutionId: { $in: chain.stages.map(row => row.stageExecutionId) } })), 7)
    requireValue(records.length === 6, 'SAVED_LINEAGE_INCOMPLETE')
    const stages = chain.stages.map((receipt, index) => {
      const stage = records.find(row => row.stageExecutionId === receipt.stageExecutionId)
      requireValue(scoped(stage) && stage.stageKey === sequence[index] && stage.status === 'SUCCEEDED' && stage.stageOrder === index + 1
        && stage.planId === plan.planId && stage.planFingerprint === plan.planFingerprint && stage.requestId === request.requestId
        && stage.draftId === draft.draftId && stage.draftIterationId === iteration.draftIterationId
        && stage.inputFingerprint === hash(stage.inputSnapshot) && stage.outputFingerprint === hash(stage.outputSnapshot)
        && receipt.outputFingerprint === stage.outputFingerprint && receipt.attemptFingerprint === stage.attemptFingerprint
        && ['stageKey', 'stageOrder', 'status', 'predecessorStageExecutionId', 'predecessorAttemptFingerprint'].every(key => receipt[key] === stage[key])
        && receipt.sourceStageExecutionId === (stage.inputSnapshot.sourceStage?.stageExecutionId || '')
        && receipt.sourceAttemptFingerprint === (stage.inputSnapshot.sourceStage?.attemptFingerprint || ''))
      assertOutcomeSavedDraftStageReceipt(stage, receipt)
      return stage
    })
    const requestBinding = { requestId: request.requestId, draftId: draft.draftId, draftIterationId: iteration.draftIterationId }
    stages.forEach((stage, index) => {
      const source = index ? stages[index - 1] : undefined
      if (source) requireValue(stage.inputSnapshot.sourceStage?.stageExecutionId === source.stageExecutionId
        && stage.inputSnapshot.sourceStage.outputFingerprint === source.outputFingerprint && stage.inputSnapshot.sourceStage.attemptFingerprint === source.attemptFingerprint)
      const rebuilt = buildOutcomeQualityStageExecutionCandidate({ plan, runtimeInstanceId: scope.runtimeInstanceId, expectedPlanFingerprint: plan.planFingerprint,
        stageKey: stage.stageKey, expectedLatestAttemptNumber: stage.attemptNumber - 1, predecessorStageExecutionId: stage.predecessorStageExecutionId,
        predecessorAttemptFingerprint: stage.predecessorAttemptFingerprint, sourceStageExecution: source, status: stage.status, output: stage.outputSnapshot,
        executionIdentity: stage.executionIdentity, startedAt: stage.startedAt, completedAt: stage.completedAt, requestBinding })
      requireValue(['inputFingerprint', 'outputFingerprint', 'attemptFingerprint', 'qualityRunId'].every(key => rebuilt[key] === stage[key]))
    })
    requireValue(stages[2].outputSnapshot.findings?.length === 5 && stages[2].outputSnapshot.approvedMeaning?.state === 'APPROVED'
      && stages[2].outputSnapshot.findings.every(finding => finding.disposition === 'ACCEPTED_NO_CHANGE' && finding.requiredChange === false)
      && stages[5].outputSnapshot.findings?.length === 7 && stages[5].outputSnapshot.overallStatus === 'PASS'
      && stages[5].outputSnapshot.findings.every(finding => finding.status === 'PASS' && finding.requiredChange === false))
    requireValue(same(iteration.customerContent, buildGovernedDraftCustomerContent(stages[4]).customerContent))
    const contract = readRuntimeEvidenceToMeaningContract(plan), projection = readRuntimeEvidenceToMeaningProviderProjection(plan)
    const snapshot = contract.inputs.sourceSnapshot
    requireValue(assertOutcomeNativeReviewMembership(snapshot), 'SAVED_LINEAGE_INCOMPLETE')
    assertOutcomeSavedDraftFrozenBinding({ runtime, snapshot })
    const graph = projectOutcomeSavedDraftLineageGraph({ snapshot, projection, acceptedSections: plan.payload.lockedTruth.acceptedSections, workingDraft: stages[1], draft })
    const binding = { tenantId: text(scope.tenantId), customerId: text(scope.customerId), sessionId: session.sessionId, ...requestBinding,
      planId: plan.planId, planFingerprint: plan.planFingerprint, runtimeInstanceId: text(scope.runtimeInstanceId), runtimeInstanceKey: runtime.runtimeInstanceKey,
      revisionNumber: runtime.revision?.revisionNumber, stateVersion: runtime.stateVersion, packageKey: plan.packageKey, packageVersion: plan.packageVersion }
    requireValue(Number.isSafeInteger(binding.revisionNumber) && binding.revisionNumber >= 1)
    const basis = { kind: 'DERIVED_FROM_SAVED_RECORDS', frozenMembershipHash: snapshot.inventoryReceipt.frozenMembership.membershipHash,
      inventoryHash: snapshot.inventoryReceipt.overallHash, lockSnapshotHash: plan.payload.lockedTruth.lockSnapshotHash,
      evidenceProjectionHash: projection.projectionHash, runtimeGraphHash: session.truthSignature?.evidence?.graphHash }
    requireValue(['frozenMembershipHash', 'inventoryHash', 'lockSnapshotHash', 'evidenceProjectionHash'].every(key => rawHash.test(basis[key] || ''))
      && prefixedHash.test(basis.runtimeGraphHash || '') && basis.runtimeGraphHash === runtime.framework_state?.intelligence_graph?.graphHash)
    const result = { contractVersion: SAVED_DRAFT_LINEAGE_VERSION, status: 'AVAILABLE', reason: '', binding, basis,
      stages: stages.map(row => ({ stageKey: row.stageKey, stageOrder: row.stageOrder, status: row.status, stageExecutionId: row.stageExecutionId,
        attemptNumber: row.attemptNumber, inputFingerprint: row.inputFingerprint, outputFingerprint: row.outputFingerprint,
        attemptFingerprint: row.attemptFingerprint, sourceStageExecutionId: row.inputSnapshot.sourceStage?.stageExecutionId || '',
        completedAt: new Date(row.completedAt).toISOString() })), graph, limitations: [...limitations] }
    basis.derivedProjectionHash = hash(result)
    requireValue(Buffer.byteLength(JSON.stringify(result), 'utf8') <= 512 * 1024, 'SAVED_LINEAGE_BOUND_EXCEEDED')
    return result
  } catch (error) {
    return unavailable('UNAVAILABLE', reasons.has(error?.savedLineageReason) ? error.savedLineageReason : 'SAVED_LINEAGE_INTEGRITY_FAILED')
  }
}
