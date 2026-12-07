import { jest } from '@jest/globals'
import { hashOutcomeQualityStageValue as hash } from '../services/outcomeQualityStageExecutionService.js'
import { assertOutcomeSavedDraftFrozenBinding, assertOutcomeSavedDraftStageReceipt, loadOutcomeSavedDraftLineage, projectOutcomeSavedDraftLineageGraph } from '../services/outcomeSavedDraftLineageService.js'
import { serializeRuntimeInstance } from '../services/runtimeInstanceService.js'
import { projectOutcomeGovernedQualityStageReceipt } from '../services/outcomeGovernedQualityChainValidationService.js'

const digest = `sha256:${'a'.repeat(64)}`
const fixture = () => {
  const claims = ['used', 'retained', 'unrelated'].map(claimKey => ({ claimKey }))
  const ledger = { version: 'working-draft-reference-ledger.v2', claims: claims.map(claim => ({
    claimKey: claim.claimKey, sourceSectionKeys: ['vmf_a'], targetSectionKeys: ['answer'],
  })), retainedOnly: { claimKey: 'retained' } }
  ledger.fingerprint = hash(ledger)
  return {
    snapshot: { sourceRegistry: [{ sourceId: 'source', sourceRef: 'https://example.com/about', contentHash: digest,
      sourceCapture: { capturedAt: '2026-12-04T00:00:00.000Z' } }], inventoryReceipt: { sectionCoverage: [
      { sectionKey: 'vmf_a', evidenceIds: ['used', 'retained'], missingReferences: [] },
      { sectionKey: 'vmf_b', evidenceIds: ['unrelated'], missingReferences: [] },
    ] } },
    projection: { claimProjections: claims, customerClaims: claims.map(claim => ({ ...claim, evidenceReference: claim.claimKey,
      sourceReference: 'source', sourceSectionKeys: ['vmf_a'], sectionKeys: ['answer'], reviewRationale: 'PRIVATE OPERATOR NOTE' })),
    nativeSourceProposal: { assertions: claims.map(claim => ({ evidenceReference: claim.claimKey, sourceReference: 'source',
      exactExcerpt: 'Do not copy source prose into the graph.', capture: { capturedAt: '2026-12-04T00:00:00.000Z',
        start: 0, end: 12, coordinateSystem: 'UTF16_CODE_UNIT', originalContentHash: digest, captureTextHash: digest, excerptHash: digest } })) } },
    acceptedSections: [{ sectionKey: 'vmf-a', stateSectionKey: 'vmf_a', truthHash: digest },
      { sectionKey: 'vmf-b', stateSectionKey: 'vmf_b', truthHash: digest }],
    workingDraft: { inputSnapshot: { workingDraftReferenceLedger: ledger }, outputSnapshot: { sections: [
      { sectionKey: 'answer', truthReferences: ['answer'], claims: [claims[0]] },
    ] } },
    draft: { title: 'Saved briefing', draftId: 'draft', currentIterationId: 'iteration' },
  }
}
const reseal = value => {
  const ledger = value.workingDraft.inputSnapshot.workingDraftReferenceLedger
  const { fingerprint: _fingerprint, ...body } = ledger
  ledger.fingerprint = hash(body)
}

test('projects recorded support separately from actual admitted draft inputs, without leaking prose', () => {
  const graph = projectOutcomeSavedDraftLineageGraph(fixture())
  expect(graph.nodes).toHaveLength(7)
  expect(graph.edges).toHaveLength(7)
  const usages = Object.fromEntries(graph.nodes.filter(row => row.type === 'EVIDENCE').map(row => [row.details.evidenceObjectId, row.details.usageDisposition]))
  expect(usages).toEqual({ used: 'ADMITTED_SOURCE_ASSERTION', retained: 'RETAINED_ONLY', unrelated: 'NOT_ASSIGNED_IN_CLAIM_LEDGER' })
  const input = graph.edges.filter(row => row.type === 'FROZEN_SECTION_INPUT')
  expect(input).toHaveLength(1)
  expect(input[0].basis).toEqual({ claimKeys: ['used'], evidenceObjectIds: ['used'], sourceSectionKeys: ['vmf_a'], targetSectionKeys: ['answer'] })
  expect(graph.edges.some(row => row.type === 'RECORDED_SECTION_SUPPORT' && row.basis.evidenceObjectIds.includes('retained'))).toBe(true)
  expect(JSON.stringify(graph)).not.toContain('PRIVATE OPERATOR NOTE')
  expect(JSON.stringify(graph)).not.toContain('Do not copy source prose')
  expect(graph.edges.every(row => graph.nodes.some(node => node.id === row.from) && graph.nodes.some(node => node.id === row.to))).toBe(true)
})

test.each(['target-as-source', 'retained-admitted', 'changed-ledger', 'foreign-evidence', 'unresolved-support'])('rejects an unbound stored join: %s', kind => {
  const value = fixture()
  if (kind === 'target-as-source') {
    value.workingDraft.inputSnapshot.workingDraftReferenceLedger.claims[0].sourceSectionKeys = ['answer']
    value.projection.customerClaims[0].sourceSectionKeys = ['answer']
    reseal(value)
  }
  if (kind === 'retained-admitted') value.workingDraft.outputSnapshot.sections[0].claims.push(value.projection.claimProjections[1])
  if (kind === 'changed-ledger') value.workingDraft.inputSnapshot.workingDraftReferenceLedger.claims[0].targetSectionKeys.push('different')
  if (kind === 'foreign-evidence') value.projection.customerClaims[0].evidenceReference = 'foreign'
  if (kind === 'unresolved-support') value.snapshot.inventoryReceipt.sectionCoverage[0].evidenceIds.push('foreign')
  expect(() => projectOutcomeSavedDraftLineageGraph(value)).toThrow()
})

test.each(['missing-customer', 'ambiguous-customer', 'wrong-source', 'missing-assertion', 'missing-ledger', 'ambiguous-ledger'])('requires a unique recorded retained-only join: %s', kind => {
  const value = fixture()
  if (kind === 'missing-customer') value.projection.customerClaims = value.projection.customerClaims.filter(row => row.claimKey !== 'retained')
  if (kind === 'ambiguous-customer') value.projection.customerClaims.push({ ...value.projection.customerClaims[1] })
  if (kind === 'wrong-source') value.projection.customerClaims[1].sourceReference = 'foreign'
  if (kind === 'missing-assertion') value.projection.nativeSourceProposal.assertions = value.projection.nativeSourceProposal.assertions.filter(row => row.evidenceReference !== 'retained')
  if (kind === 'missing-ledger') value.workingDraft.inputSnapshot.workingDraftReferenceLedger.claims = value.workingDraft.inputSnapshot.workingDraftReferenceLedger.claims.filter(row => row.claimKey !== 'retained')
  if (kind === 'ambiguous-ledger') value.workingDraft.inputSnapshot.workingDraftReferenceLedger.claims.push({ ...value.workingDraft.inputSnapshot.workingDraftReferenceLedger.claims[1] })
  reseal(value)
  expect(() => projectOutcomeSavedDraftLineageGraph(value)).toThrow()
})

test.each([null, {}, { claimKey: '' }, { claimKey: 42 }])('rejects an explicitly corrupt retained-only declaration: %s', retainedOnly => {
  const value = fixture()
  value.workingDraft.inputSnapshot.workingDraftReferenceLedger.retainedOnly = retainedOnly
  reseal(value)
  expect(() => projectOutcomeSavedDraftLineageGraph(value)).toThrow()
})

test.each(['http://example.com', 'https://user:secret@example.com', 'https://example.com/\nprivate'])('rejects unsafe source URLs: %s', url => {
  const value = fixture()
  value.snapshot.sourceRegistry[0].sourceRef = url
  expect(() => projectOutcomeSavedDraftLineageGraph(value)).toThrow()
})

test('rejects explicit technical overbounds rather than truncating the graph', () => {
  const value = fixture()
  value.projection.nativeSourceProposal.assertions = Array.from({ length: 51 }, () => value.projection.nativeSourceProposal.assertions[0])
  expect(() => projectOutcomeSavedDraftLineageGraph(value)).toThrow('SAVED_LINEAGE_BOUND_EXCEEDED')
})

const scope = { tenantId: 'tenant', customerId: 'customer', runtimeInstanceId: 'runtime' }
const runtime = { _id: scope.runtimeInstanceId, tenantId: scope.tenantId, customerId: scope.customerId }
const session = { ...scope, sessionId: 'session', contextBindings: { requestPlan: { planId: 'plan', requestId: 'request', planFingerprint: 'a'.repeat(64) } } }
const query = value => ({ limit: jest.fn().mockReturnThis(), maxTimeMS: jest.fn().mockReturnThis(), lean: jest.fn(async () => value) })
const expectEmpty = dto => {
  expect(dto.status).toBe('UNAVAILABLE')
  expect(dto.binding).toBeNull()
  expect(dto.basis).toBeNull()
  expect(dto.stages).toEqual([])
  expect(dto.graph).toEqual({ nodes: [], edges: [] })
}

test('does not query for a foreign session or an unrecorded plan', async () => {
  const find = jest.fn()
  expectEmpty(await loadOutcomeSavedDraftLineage({ runtimeInstance: runtime, session: { ...session, customerId: 'foreign' }, models: { OutcomeDraft: { find } } }))
  const dto = await loadOutcomeSavedDraftLineage({ runtimeInstance: runtime, session: { ...session, contextBindings: {} }, models: { OutcomeDraft: { find } } })
  expect(dto.status).toBe('NOT_RECORDED')
  expect(find).not.toHaveBeenCalled()
})

test('bounds and scopes the draft lookup and rejects ambiguous records', async () => {
  const result = query([{}, {}]), find = jest.fn(() => result)
  const dto = await loadOutcomeSavedDraftLineage({ runtimeInstance: runtime, session, models: { OutcomeDraft: { find } } })
  expectEmpty(dto)
  expect(find).toHaveBeenCalledWith(expect.objectContaining({ ...scope, sessionId: 'session', status: 'ACTIVE',
    'lineageSummary.governedQualityChain.planId': 'plan', 'lineageSummary.governedQualityChain.requestId': 'request' }))
  expect(result.limit).toHaveBeenCalledWith(2)
  expect(result.maxTimeMS).toHaveBeenCalledWith(expect.any(Number))
})

test.each(['session', 'phase', 'scope', 'status'])('rejects a foreign returned draft even if a dependency ignored the query: %s', kind => {
  const draft = { ...scope, sessionId: 'session', status: 'ACTIVE', phase: 'GOVERNED_QUALITY_CHAIN' }
  if (kind === 'session') draft.sessionId = 'foreign'
  if (kind === 'phase') draft.phase = 'foreign'
  if (kind === 'scope') draft.tenantId = 'foreign'
  if (kind === 'status') draft.status = 'DISCARDED'
  return loadOutcomeSavedDraftLineage({ runtimeInstance: runtime, session, models: { OutcomeDraft: { find: () => query([draft]) } } }).then(expectEmpty)
})

test('rejected reads return only an owned safe reason', async () => {
  const result = query([])
  result.lean.mockRejectedValue(Object.assign(new Error('PRIVATE DATABASE DETAIL'), { savedLineageReason: 'PRIVATE DATABASE DETAIL' }))
  const dto = await loadOutcomeSavedDraftLineage({ runtimeInstance: runtime, session, models: { OutcomeDraft: { find: () => result } } })
  expectEmpty(dto)
  expect(dto.reason).toBe('SAVED_LINEAGE_READ_UNAVAILABLE')
  expect(JSON.stringify(dto)).not.toContain('PRIVATE DATABASE DETAIL')
})

test.each([null, undefined])('a dependency rejecting with %s cannot break ordinary session GET', async value => {
  const result = query([])
  result.lean.mockRejectedValue(value)
  expectEmpty(await loadOutcomeSavedDraftLineage({ runtimeInstance: runtime, session, models: { OutcomeDraft: { find: () => result } } }))
  expectEmpty(await loadOutcomeSavedDraftLineage({ runtimeInstance: runtime, session, models: { OutcomeDraft: { find: () => { throw value } } } }))
})

test.each(['session', 'draft', 'iteration', 'phase', 'status'])('rejects an incorrectly returned current iteration: %s', async kind => {
  const draft = { ...scope, sessionId: 'session', status: 'ACTIVE', phase: 'GOVERNED_QUALITY_CHAIN', draftId: 'draft', currentIterationId: 'iteration' }
  const iteration = { ...scope, sessionId: 'session', status: 'CURRENT', phase: 'GOVERNED_QUALITY_CHAIN', draftId: 'draft', draftIterationId: 'iteration' }
  if (kind === 'session') iteration.sessionId = 'foreign'
  if (kind === 'draft') iteration.draftId = 'foreign'
  if (kind === 'iteration') iteration.draftIterationId = 'foreign'
  if (kind === 'phase') iteration.phase = 'foreign'
  if (kind === 'status') iteration.status = 'SUPERSEDED'
  expectEmpty(await loadOutcomeSavedDraftLineage({ runtimeInstance: runtime, session, models: {
    OutcomeDraft: { find: () => query([draft]) }, OutcomeDraftIteration: { findOne: () => query(iteration) },
    OutcomeKnowledgeCompositionPlan: { findOne: () => query({ ...scope }) },
  } }))
})

test.each(['stageKey', 'stageOrder', 'status', 'sourceStageExecutionId', 'sourceAttemptFingerprint', 'predecessorStageExecutionId',
  'predecessorAttemptFingerprint', 'grrExecutionId', 'grrRuntimeArtifactId', 'unknown'])('rejects a manifest receipt changed in both saved copies: %s', field => {
  const stage = { stageKey: 'ARL_MEANING_REVIEW', stageOrder: 3, status: 'SUCCEEDED', stageExecutionId: 'stage',
    attemptFingerprint: 'a'.repeat(64), outputFingerprint: 'b'.repeat(64), predecessorStageExecutionId: 'prior-review',
    predecessorAttemptFingerprint: 'c'.repeat(64), inputSnapshot: { sourceStage: { stageExecutionId: 'working-draft', attemptFingerprint: 'd'.repeat(64) } },
    executionIdentity: { grrExecutionId: 'real-execution', grrRuntimeArtifactId: 'real-artifact' } }
  const receipt = projectOutcomeGovernedQualityStageReceipt(stage)
  expect(() => assertOutcomeSavedDraftStageReceipt(stage, receipt)).not.toThrow()
  const tampered = { ...receipt, [field]: field === 'stageOrder' ? 9 : 'forged' }
  expect(() => assertOutcomeSavedDraftStageReceipt(stage, tampered)).toThrow()
})

test('the public runtime omits the pointer while the trusted internal read preserves its exact frozen binding', () => {
  const pointer = { contractVersion: 'runtime-evidence-membership.v1', snapshotId: 'snapshot', membershipHash: 'a'.repeat(64),
    basisStateVersion: 'state', lockSnapshotId: 'lock', lockSnapshotHash: 'b'.repeat(64) }
  const snapshot = { inventoryReceipt: { completeness: 'COMPLETE', sectionReadiness: 'REFERENCES_RESOLVED', scope: { stateVersion: 'state' },
    frozenMembership: { snapshotId: 'snapshot', membershipHash: 'a'.repeat(64), body: { contractVersion: pointer.contractVersion,
      basisStateVersion: 'state', lockTruthRecord: { snapshotId: 'lock', snapshotHash: 'b'.repeat(64) } } } } }
  const serialized = serializeRuntimeInstance({ _id: 'runtime', stateVersion: 'state', lockedEvidenceSnapshot: pointer })
  expect(serialized.lockedEvidenceSnapshot).toBeUndefined()
  expect(() => assertOutcomeSavedDraftFrozenBinding({ runtime: serialized, snapshot })).toThrow('SAVED_LINEAGE_NOT_CURRENT')
  const trusted = { ...serialized, __evidenceSnapshotControl: { pointerRecorded: true, pointer } }
  expect(() => assertOutcomeSavedDraftFrozenBinding({ runtime: trusted, snapshot })).not.toThrow()
  for (const control of [undefined, null, { pointerRecorded: false, pointer }, { pointerRecorded: true },
    { pointerRecorded: true, pointer: { ...pointer, membershipHash: 'f'.repeat(64) } },
    { pointerRecorded: true, pointer: { ...pointer, extra: true } }]) {
    expect(() => assertOutcomeSavedDraftFrozenBinding({ runtime: { ...serialized, __evidenceSnapshotControl: control }, snapshot })).toThrow()
  }
})
