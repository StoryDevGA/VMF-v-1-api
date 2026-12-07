import { describe, test, expect, jest, afterEach } from '@jest/globals'
import AuditLog from '../models/AuditLog.js'
import RuntimeReviewCompletion from '../models/RuntimeReviewCompletion.js'
import { readNativeOutcomeReviewMembership } from '../services/reviewCompletionService.js'
import { makeNativeSourceAssertionFixture } from './fixtures/outcomeNativeSourceAssertionFixtures.js'
import { buildSourceAssertionProposalContext, validateSourceAssertionProposal, buildNativeSourceDraft,
  isExecutableDraftSection, projectNativeSourceProposal, NATIVE_SOURCE_AUTHORING_VERSION,
  isNativeSourceAuthoringProjection } from '../services/outcomeNativeSourceAssertionContract.js'
import { compileEvidenceToMeaningContract, assertEvidenceToMeaningContract, hashEvidenceToMeaningValue } from '../services/outcomeEvidenceToMeaningContractService.js'
import { projectEvidenceToMeaningProviderContract, assertEvidenceToMeaningBoundedProviderOutput,
  assertEvidenceToMeaningProviderProjection } from '../services/outcomeEvidenceToMeaningProviderService.js'
import { composeEvidenceBoundWorkingDraftSections, WORKING_DRAFT_DESCRIPTIVE_COMPOSITION_VERSION } from '../services/outcomeWorkingDraftCompositionService.js'

const proposalFor = input => {
  const context = buildSourceAssertionProposalContext(input)
  return { contractVersion: context.contractVersion, contextHash: context.contextHash,
    sourceSnapshotHash: context.sourceSnapshotHash, targetReceiptFingerprint: context.targetReceiptFingerprint, requestHash: context.requestHash,
    assignments: context.sections.map((section, index) => ({ targetSectionKey: section.targetSectionKey,
      representation: ['REQUEST_CONTEXT', 'SOURCE_ASSERTIONS', 'RECORDED_LIMITATIONS'][index],
      assertionIds: index === 1 ? context.assertions.map(row => row.evidenceReference) : [] })), omissions: [],
    providerReceipt: { requestedModel: 'gpt-5.2', returnedModel: 'gpt-5.2', responseId: 'resp_unit_source_proposal', requestId: null,
      requestHash: 'a'.repeat(64), responseHash: 'b'.repeat(64), requestedAt: '2026-11-27T10:00:00.000Z', receivedAt: '2026-11-27T10:00:01.000Z' } }
}
const ready = async () => {
  const fixture = await makeNativeSourceAssertionFixture()
  fixture.input.composition.sourceAssertionProposal = proposalFor(fixture.input)
  return fixture
}
const briefProposalFor = input => {
  const context = buildSourceAssertionProposalContext(input, { version: 'native-source-assertion-draft-proposal.v2' })
  const previous = proposalFor(input)
  return { ...previous, contractVersion: context.contractVersion, contextHash: context.contextHash,
    assignments: previous.assignments.map(row => ({ ...row,
      narrative: row.representation === 'SOURCE_ASSERTIONS' ? 'The captured source describes a public reference service and document intake; these remain attributed source representations.' : '',
      requestUse: row.representation === 'REQUEST_CONTEXT' ? 'PURPOSE' : null })) }
}
const outputFor = projection => {
  const rendered = composeEvidenceBoundWorkingDraftSections(projection, WORKING_DRAFT_DESCRIPTIVE_COMPOSITION_VERSION)
  return { title: 'Working Draft', compositionVersion: WORKING_DRAFT_DESCRIPTIVE_COMPOSITION_VERSION,
    decisionLogic: projection.decisionProjections, assumptions: [], sections: projection.sectionLedger.map((section, index) => {
      const claims = section.claimKeys.map(key => projection.claimProjections.find(claim => claim.claimKey === key))
      return { sectionKey: section.targetSectionKey, title: section.heading, content: rendered[index].content,
        claims, assumptions: [], truthReferences: [...new Set(claims.flatMap(claim => claim.truthReferences))] }
    }) }
}
afterEach(() => jest.restoreAllMocks())

test('reviewed preview adoption keeps the frozen ledger and binds only a contained retained excerpt', async () => {
  const { assertReviewedPreviewAdoption, assertReviewedPreviewAdoptionReceipt, buildNativeWorkingDraftWitness,
    assertNativeWorkingDraftWitness, buildNativeStageWitness, assertNativeStageWitness } = await import('../services/outcomeNativeSourceAssertionContract.js')
  const h = hashEvidenceToMeaningValue
  const omittedClaimKey = `claim_${'1'.repeat(32)}`, keptClaimKey = `claim_${'2'.repeat(32)}`
  const descriptor = { contractVersion: 'native-source-assertion-draft-proposal.v2', contextHash: 'a'.repeat(64),
    proposalHash: 'b'.repeat(64), sourceSnapshotHash: 'c'.repeat(64), targetReceiptFingerprint: 'd'.repeat(64),
    requestHash: 'e'.repeat(64), reviewPopulationHash: 'f'.repeat(64) }
  const projection = { contractVersion: 'evidence-to-draft-provider.v2', contractHash: 'a'.repeat(64),
    contractId: `etm_${'a'.repeat(64)}`, projectionHash: 'b'.repeat(64), mode: 'NATIVE_SOURCE_ASSERTIONS',
    nativeDraftAuthoring: { contractVersion: NATIVE_SOURCE_AUTHORING_VERSION }, nativeSourceDescriptor: descriptor,
    sectionLedger: [{ targetSectionKey: 'source-statements', status: 'SOURCE_ASSERTION_CONTEXT',
      nativeSourceProposalHash: descriptor.proposalHash, nativeSourceContextHash: descriptor.contextHash,
      claimKeys: [keptClaimKey, omittedClaimKey] }],
    customerClaims: [{ claimKey: omittedClaimKey, evidenceReference: 'omitted' }],
    claimProjections: [{ claimKey: keptClaimKey }, { claimKey: omittedClaimKey }],
    decisionProjections: [{ decisionKey: `decision_${omittedClaimKey}` }],
    nativeSourceProposal: { assertions: [
      { evidenceReference: 'kept', sourceUrl: 'https://example.org/source', exactExcerpt: 'Full retained source excerpt.' },
      { evidenceReference: 'omitted', sourceUrl: 'https://example.org/source', exactExcerpt: 'retained source' },
    ] } }
  const adoption = { contractVersion: 'reviewed-preview-adoption.v1', projectionHash: projection.projectionHash,
    reviewedCandidateSha256: 'c'.repeat(64), reviewExecutionId: 'grr_exec_00000000-0000-4000-8000-000000000001',
    reviewArtifactId: 'grr_art_00000000-0000-4000-8000-000000000002', payloadSha256: 'd'.repeat(64),
    omittedClaimKey, omittedDecisionKey: `decision_${omittedClaimKey}`,
    sourceStageExecutionId: 'outcome_quality_stage_00000000-0000-4000-8000-000000000003',
    sourceOutputFingerprint: 'e'.repeat(64), methodContentHash: 'f'.repeat(64), reviewHash: 'a'.repeat(64),
    canonicalContextHash: 'b'.repeat(64), requestPlanFingerprint: 'c'.repeat(64) }
  const frozen = JSON.stringify(projection)
  expect(assertReviewedPreviewAdoption(projection, adoption)).toBe(adoption)
  for (const changed of [{ ...adoption, extra: true }, { ...adoption, omittedDecisionKey: 'another' },
    { ...adoption, projectionHash: 'd'.repeat(64) }, { ...adoption, reviewExecutionId: 'unknown' }]) {
    expect(() => assertReviewedPreviewAdoptionReceipt(changed, projection.projectionHash)).toThrow()
  }
  const wrongSource = structuredClone(projection)
  wrongSource.nativeSourceProposal.assertions[0].sourceUrl = 'https://example.org/different'
  expect(() => assertReviewedPreviewAdoption(wrongSource, adoption)).toThrow()
  const output = { compositionVersion: 'native-source-authored-composition.v1', sections: [{ sectionKey: 'source-statements',
    content: 'Reviewed exact content', claims: [{ claimKey: keptClaimKey }], truthReferences: ['source-statements'] }] }
  const witness = buildNativeWorkingDraftWitness(projection, output, adoption)
  expect(witness.contractVersion).toBe('native-working-draft-output.v3')
  const receipt = { ...projection, nativeSourceOutput: witness }
  expect(assertNativeWorkingDraftWitness(receipt, output)).toEqual(witness)
  expect(() => assertNativeWorkingDraftWitness(receipt, { ...output, sections: [{ ...output.sections[0], content: 'tampered' }] })).toThrow()
  expect(() => assertNativeWorkingDraftWitness({ ...receipt, nativeSourceOutput: { ...witness, adoption: undefined } }, output)).toThrow()
  const basis = { stageExecutionId: adoption.sourceStageExecutionId, outputFingerprint: h(output), witness }
  const narrative = { outputType: 'OUTCOME_NARRATIVE_PLAN', sections: [{ sectionKey: 'source-statements', keyMessages: ['Reviewed exact content'] }] }
  const stageWitness = buildNativeStageWitness(projection, narrative, basis)
  expect(stageWitness.contractVersion).toBe('native-review-chain-output.v3')
  expect(assertNativeStageWitness({ ...projection, nativeWorkingDraftBasis: basis, nativeStageOutput: stageWitness }, narrative)).toEqual(stageWitness)
  const { NATIVE_EXPRESSION_PROFILE_VERSION, buildNativeExpressionSection,
    buildNativeExpressionTitle } = await import('../utils/outcomeNativeExpressionProfile.js')
  const narrativeSource = { stageKey: 'OUTCOME_NARRATIVE_PLAN', status: 'SUCCEEDED', stageExecutionId: 'narrative',
    outputSnapshot: { ...narrative, sections: [{ ...narrative.sections[0], heading: 'Source.', qualification: '' }] } }
  narrativeSource.outputFingerprint = h(narrativeSource.outputSnapshot)
  const expressionOutput = { outputType: 'RENDERED_EXPRESSION', expressionProfileVersion: NATIVE_EXPRESSION_PROFILE_VERSION,
    title: buildNativeExpressionTitle(projection), narrativePlanStageExecutionId: narrativeSource.stageExecutionId,
    narrativePlanOutputFingerprint: narrativeSource.outputFingerprint,
    revisionOfStageExecutionId: 'prior-shaping', revisionOfOutputFingerprint: 'a'.repeat(64),
    remediationSourceStageExecutionId: 'failed-rl', remediationSourceAttemptFingerprint: 'b'.repeat(64),
    sections: [{ sectionKey: 'source-statements', ...buildNativeExpressionSection(narrativeSource.outputSnapshot.sections[0], { projection }) }] }
  const expressionWitness = buildNativeStageWitness(projection, expressionOutput, basis, narrativeSource)
  expect(expressionWitness.contractVersion).toBe('native-review-chain-output.v4')
  const partialReceipt = { contractVersion: projection.contractVersion, contractId: projection.contractId,
    contractHash: projection.contractHash, projectionHash: projection.projectionHash,
    nativeDraftAuthoring: projection.nativeDraftAuthoring, nativeWorkingDraftBasis: basis, nativeStageOutput: expressionWitness }
  expect(assertNativeStageWitness(partialReceipt, expressionOutput)).toEqual(expressionWitness)
  const malformedExpression = structuredClone(expressionOutput)
  malformedExpression.sections[0].body += ' Different wording.'
  expect(() => assertNativeStageWitness({ ...partialReceipt, nativeStageOutput: {
    ...expressionWitness, outputHash: h(malformedExpression),
  } }, malformedExpression)).toThrow()
  expect(JSON.stringify(projection)).toBe(frozen)
})

const signedReviewFixture = async () => {
  const fixture = await makeNativeSourceAssertionFixture(), { runtime, receipt, manifest } = fixture
  const audit = new AuditLog({ actorUserId: receipt.actorUserId, action: 'RUNTIME_STATE_MUTATED', resourceType: 'RuntimeInstance',
    resourceId: runtime.id, scope: { customerId: runtime.customerId, tenantId: runtime.tenantId,
      runtimeInstanceId: runtime.id, runtimeInstanceKey: runtime.runtimeInstanceKey },
    diff: { action: 'REVIEW_COMPLETION', receiptId: receipt.receiptId, populationHash: receipt.populationHash,
      populationPolicy: receipt.populationPolicy, stateVersion: receipt.observedStateVersion, rationale: receipt.rationale } })
  audit.generateSignature()
  const stored = { ...receipt, contractVersion: 'intelligence-review-completion.v1', manifest,
    auditId: audit._id, auditSignatureVersion: audit.signatureVersion,
    runtimeInstanceKey: runtime.runtimeInstanceKey, rootRuntimeInstanceKey: runtime.runtimeInstanceKey }
  const raw = audit.toObject()
  const query = value => { const chain = { select: () => chain, sort: () => chain, session: () => chain,
    setOptions: () => chain, lean: async () => value }; return chain }
  jest.spyOn(RuntimeReviewCompletion, 'findOne').mockImplementation(() => query(stored))
  jest.spyOn(AuditLog, 'findOne').mockImplementation(() => query(raw))
  const deps = { loadRuntime: jest.fn(async () => runtime), compileReviewPopulation: jest.fn(async () => ({
    summary: { complete: true, confirmedReadinessBlockers: 0 }, populationHash: receipt.populationHash, manifest })) }
  const session = { unitSession: true }
  return { ...fixture, stored, raw, deps, session,
    read: () => readNativeOutcomeReviewMembership({ runtimeInstanceId: runtime.id, scopes: { unit: true }, session, deps }) }
}

describe('native Outcome read uses the existing signed Review owner', () => {
  test('verifies the real AuditLog signature within the supplied session without a write', async () => {
    const fixture = await signedReviewFixture(), result = await fixture.read()
    expect(result).toMatchObject({ contractVersion: 'native-outcome-review-membership.v1',
      receipt: { currency: 'CURRENT', populationHash: fixture.receipt.populationHash }, manifest: fixture.manifest })
    expect(fixture.deps.compileReviewPopulation).toHaveBeenCalledWith(fixture.runtime, fixture.session, expect.any(Number), undefined)
    expect(AuditLog.findOne.mock.calls[0][0].resourceId.toString()).toBe(fixture.runtime.id)
  })
  test.each(['signature', 'audit actor', 'audit scope', 'signed receipt', 'manifest'])('rejects changed %s', async kind => {
    const fixture = await signedReviewFixture()
    if (kind === 'signature') fixture.raw.signature = '0'.repeat(64)
    if (kind === 'audit actor') fixture.raw.actorUserId = '0'.repeat(24)
    if (kind === 'audit scope') fixture.raw.scope.customerId = '0'.repeat(24)
    if (kind === 'signed receipt') fixture.stored.rationale = 'A different unsigned rationale.'
    if (kind === 'manifest') fixture.stored.manifest.evidence[0].status = 'REJECTED'
    await expect(fixture.read()).rejects.toMatchObject({ code: 'REVIEW_COMPLETION_PROOF_INVALID', status: 503 })
  })
  test('does not upgrade an old receipt without recorded membership', async () => {
    const fixture = await signedReviewFixture()
    delete fixture.stored.manifest.binding
    // Keep the original fingerprint: this changed material must fail, not gain a native witness.
    await expect(fixture.read()).rejects.toMatchObject({ code: 'REVIEW_COMPLETION_PROOF_INVALID' })
  })
  test('propagates rejected population reads instead of returning an empty success', async () => {
    const fixture = await signedReviewFixture(), failure = Object.assign(new Error('Unit unavailable'), { status: 503 })
    fixture.deps.compileReviewPopulation.mockRejectedValue(failure)
    await expect(fixture.read()).rejects.toBe(failure)
    expect(RuntimeReviewCompletion.findOne).not.toHaveBeenCalled()
  })
})

describe('native exact-source assertion drafting contract', () => {
  test.each([null, {}, { contractVersion: 'native-source-authoring.v9' },
    { contractVersion: NATIVE_SOURCE_AUTHORING_VERSION, extra: true }])('rejects present invalid authoring policy %j', async policy => {
    const { input } = await ready()
    input.composition.nativeDraftAuthoring = policy
    expect(() => buildNativeSourceDraft(input)).toThrow()
    expect(() => isNativeSourceAuthoringProjection({ mode: 'NATIVE_SOURCE_ASSERTIONS', nativeDraftAuthoring: policy })).toThrow()
  })
  test('new native authoring is explicit while absence preserves the old projection and source snapshot', async () => {
    const { input } = await ready(), before = JSON.stringify(input.sourceSnapshot)
    const old = projectEvidenceToMeaningProviderContract(compileEvidenceToMeaningContract(input))
    expect(isNativeSourceAuthoringProjection(old)).toBe(false)
    expect(old).not.toHaveProperty('nativeDraftAuthoring')
    input.composition.nativeDraftAuthoring = { contractVersion: NATIVE_SOURCE_AUTHORING_VERSION }
    const current = projectEvidenceToMeaningProviderContract(compileEvidenceToMeaningContract(input))
    expect(isNativeSourceAuthoringProjection(current)).toBe(true)
    expect(current.projectionHash).not.toBe(old.projectionHash)
    expect(JSON.stringify(input.sourceSnapshot)).toBe(before)
    expect(() => isNativeSourceAuthoringProjection({ ...current, mode: 'AUTHORED_BUSINESS_EVIDENCE' })).toThrow()
    expect(() => outputFor(current)).toThrow()
  })
  test('V2 interpretation binds the plan without changing exact source claims or historical V1 rendering', async () => {
    const { input } = await makeNativeSourceAssertionFixture()
    input.composition.sourceAssertionProposal = proposalFor(input)
    const previous = compileEvidenceToMeaningContract(input), oldBytes = JSON.stringify(previous)
    const oldRendering = composeEvidenceBoundWorkingDraftSections(projectEvidenceToMeaningProviderContract(previous), WORKING_DRAFT_DESCRIPTIVE_COMPOSITION_VERSION)
    delete input.composition.sourceAssertionProposal
    input.composition.sourceAssertionProposal = briefProposalFor(input)
    const brief = compileEvidenceToMeaningContract(input), projected = projectEvidenceToMeaningProviderContract(brief)
    expect(brief.customerClaims).toEqual(previous.customerClaims.map(claim => ({ ...claim,
      nativeSourceAssertion: { ...claim.nativeSourceAssertion, ...brief.nativeSourceDescriptor } })))
    const rendered = composeEvidenceBoundWorkingDraftSections(projected, WORKING_DRAFT_DESCRIPTIVE_COMPOSITION_VERSION)
    expect(rendered[1].content).toContain(input.composition.sourceAssertionProposal.assignments[1].narrative)
    expect(rendered[1].content).toContain('Proposed source-grounded interpretation')
    expect(rendered[2].content).toContain('Buying roles, budgets and measured outcomes are not established')
    expect(rendered[0].content).not.toContain(input.composition.requestBinding.originalRequest)
    expect(composeEvidenceBoundWorkingDraftSections(projectEvidenceToMeaningProviderContract(assertEvidenceToMeaningContract(JSON.parse(oldBytes))), WORKING_DRAFT_DESCRIPTIVE_COMPOSITION_VERSION)).toEqual(oldRendering)
    expect(projectNativeSourceProposal(input).sections[1].narrative).toBe(input.composition.sourceAssertionProposal.assignments[1].narrative)
  })
  test.each(['unknown version', 'missing narrative', 'source request role', 'unsupported reference', 'too long', 'private prose'])('V2 rejects %s without upgrading its sources', async kind => {
    const { input } = await makeNativeSourceAssertionFixture()
    const proposal = briefProposalFor(input)
    if (kind === 'unknown version') proposal.contractVersion = 'native-source-assertion-draft-proposal.v9'
    if (kind === 'missing narrative') delete proposal.assignments[1].narrative
    if (kind === 'source request role') proposal.assignments[1].requestUse = 'FOLLOW_UP'
    if (kind === 'unsupported reference') proposal.assignments[1].assertionIds = ['unknown_assertion']
    if (kind === 'too long') proposal.assignments[1].narrative = 'x'.repeat(601)
    if (kind === 'private prose') proposal.assignments[1].narrative = 'Contact private.person@example.org for a password.'
    input.composition.sourceAssertionProposal = proposal
    if (kind === 'private prose') expect(() => projectEvidenceToMeaningProviderContract(compileEvidenceToMeaningContract(input))).toThrow()
    else expect(() => validateSourceAssertionProposal(input, proposal)).toThrow()
  })
  test('retains all quotes and shared provenance at 15-assertion scale within the unchanged provider bound', async () => {
    const { input: rawInput } = await makeNativeSourceAssertionFixture({ assertionCount: 15, quotePadding: 250, reviewPadding: 500 })
    rawInput.composition.requestBinding.runtimeIntegrity = { unitMetadata: 'Invented unit context. '.repeat(660) }
    // The real planner proposes against the compiler-normalized candidate.
    const input = compileEvidenceToMeaningContract(rawInput).inputs
    input.composition.sourceAssertionProposal = proposalFor(input)
    const publicBefore = projectNativeSourceProposal(input, { confirmed: true }), contract = compileEvidenceToMeaningContract(input)
    expect(contract.clarification.errors).toEqual([])
    expect(contract.status).toBe('READY_TO_DRAFT')
    const canonicalBefore = JSON.stringify(contract.customerClaims)
    let projection
    try { projection = projectEvidenceToMeaningProviderContract(contract) } catch (error) {
      error.message += ` ${JSON.stringify(error.details?.clarification?.missingFields)}`
      throw error
    }
    expect(Buffer.byteLength(JSON.stringify(projection))).toBeLessThanOrEqual(120000)
    expect(projection.customerClaims).toHaveLength(15)
    expect(projection.customerClaims.every(claim => !Object.hasOwn(claim, 'nativeSourceAssertion')
      && !Object.hasOwn(claim, 'sourceLocation') && !Object.hasOwn(claim, 'permittedStatement'))).toBe(true)
    expect(contract.customerClaims.every(claim => claim.nativeSourceAssertion && claim.sourceLocation
      && claim.permittedStatement === claim.statement)).toBe(true)
    expect(JSON.stringify(contract.customerClaims)).toBe(canonicalBefore)
    expect(projection.nativeSourceProposal.assertions).toEqual(publicBefore.assertions)
    expect(projectNativeSourceProposal(input, { confirmed: true })).toEqual(publicBefore)
    expect(assertEvidenceToMeaningProviderProjection(projection)).toBe(projection)
    const output = outputFor(projection)
    expect(output.sections[1].claims).toHaveLength(15)
    expect(output.sections[1].claims.map(claim => claim.statement)).toEqual(publicBefore.assertions.map(row => row.exactExcerpt))
    expect(assertEvidenceToMeaningBoundedProviderOutput({ projection, output })).toBe(projection)
  })
  test('retains the dated provider receipt in the recorded proposal while omitting it from semantic drafting context', async () => {
    const { input } = await ready()
    input.composition.sourceAssertionProposal.providerReceipt.returnedModel = 'gpt-5.2-2025-12-11'
    const before = JSON.stringify(input), publicBefore = projectNativeSourceProposal(input, { confirmed: true })
    const contract = compileEvidenceToMeaningContract(input), contractHash = contract.contractHash
    const projection = projectEvidenceToMeaningProviderContract(contract)
    expect(projection.nativeSourceProposal).not.toHaveProperty('providerReceipt')
    expect(assertEvidenceToMeaningProviderProjection(projection)).toBe(projection)
    expect(projectNativeSourceProposal(input, { confirmed: true })).toEqual(publicBefore)
    expect(publicBefore.providerReceipt.returnedModel).toBe('gpt-5.2-2025-12-11')
    expect(contract.inputs.composition.sourceAssertionProposal.providerReceipt).toEqual(publicBefore.providerReceipt)
    expect(contract.contractHash).toBe(contractHash)
    expect(JSON.stringify(input)).toBe(before)
  })
  test.each([
    ['requestedModel', 'gpt-6'], ['requestedModel', 'gpt-5.2-2025-12-11'],
    ['returnedModel', 'arbitrary-model'], ['returnedModel', 'person@example.org'], ['returnedModel', 'gpt-5.2 token=unit'],
  ])('rejects arbitrary typed model metadata %s %s', async (field, value) => {
    const { input } = await ready()
    input.composition.sourceAssertionProposal.providerReceipt[field] = value
    expect(() => validateSourceAssertionProposal(input, input.composition.sourceAssertionProposal)).toThrow()
  })
  test('keeps private source prose subject to the ordinary semantic projection privacy guard', async () => {
    const { input } = await ready(), projection = projectEvidenceToMeaningProviderContract(compileEvidenceToMeaningContract(input))
    projection.customerClaims[0].statement = 'Contact person@example.org for this private source.'
    const { projectionHash: _oldHash, ...payload } = projection
    projection.projectionHash = hashEvidenceToMeaningValue(payload)
    let failure
    try { assertEvidenceToMeaningProviderProjection(projection) } catch (error) { failure = error }
    expect(failure?.details?.clarification?.missingFields).toContain('customerClaims[0].statement')
  })
  test('requires a proposed layout rather than accepting business metadata from ACCEPTED', async () => {
    const { input } = await makeNativeSourceAssertionFixture(), before = JSON.stringify(input)
    const context = buildSourceAssertionProposalContext(input), contract = compileEvidenceToMeaningContract(input)
    expect(context.assertions).toHaveLength(2)
    expect(context.assertions[0].recordedMateriality).toEqual({ value: 'HIGH', score: 0.75 })
    expect(context.assertions[0].unknowns.join(' ')).toContain('effective time')
    expect(contract).toMatchObject({ mode: 'NATIVE_SOURCE_ASSERTIONS', status: 'CLARIFICATION_REQUIRED', customerClaims: [] })
    expect(contract.sectionLedger.every(section => section.status === 'SOURCE_PROPOSAL_REQUIRED')).toBe(true)
    expect(JSON.stringify(input)).toBe(before)
  })
  test('uses exact quotes and unknowns after a bound proposal without inventing source verification', async () => {
    const { input } = await ready(), before = JSON.stringify(input)
    const draft = buildNativeSourceDraft(input), contract = compileEvidenceToMeaningContract(input)
    expect(contract.status).toBe('READY_TO_DRAFT')
    expect(assertEvidenceToMeaningContract(contract)).toBe(contract)
    expect(contract.sectionLedger.map(section => section.status)).toEqual(['REQUEST_CONTEXT', 'SOURCE_ASSERTION_CONTEXT', 'RECORDED_LIMITATIONS'])
    expect(draft.claims.every(claim => claim.claimStatus === 'SOURCE_PRESENTED' && claim.scope === 'NOT_RECORDED'
      && claim.time === 'NOT_RECORDED' && claim.proofRequirementCodes === 'NOT_RECORDED')).toBe(true)
    expect(draft.claims.map(claim => claim.statement)).toEqual(input.sourceSnapshot.evidenceObjects.map(row => row.evidenceSupport.exactExcerpt))
    const projection = projectEvidenceToMeaningProviderContract(contract)
    expect(projection.claimProjections.every(claim => claim.meaningClass === 'SOURCE_PRESENTED'
      && claim.validationStatus === 'NOT_STATED' && claim.proofDisposition === 'NOT_ESTABLISHED' && !claim.proofDependencies.length)).toBe(true)
    const output = outputFor(projection)
    expect(assertEvidenceToMeaningBoundedProviderOutput({ projection, output })).toBe(projection)
    expect(output.sections[0].claims).toEqual([])
    expect(output.sections[2].claims).toEqual([])
    expect(output.sections[2].content).toContain('not established by its capture timestamp')
    expect(output.sections[1].content).toContain('https://example.org/unit')
    expect(JSON.stringify(input)).toBe(before)
  })
  test.each(['native status alone', 'wrong proposal', 'wrong context'])('rejects %s as drafting authority', async kind => {
    const { input } = await ready(), draft = buildNativeSourceDraft(input)
    const section = { ...draft.sections[1] }, descriptor = { ...draft.descriptor }
    if (kind === 'native status alone') expect(isExecutableDraftSection(section)).toBe(false)
    else {
      if (kind === 'wrong proposal') descriptor.proposalHash = 'f'.repeat(64)
      else descriptor.contextHash = 'f'.repeat(64)
      expect(isExecutableDraftSection(section, descriptor)).toBe(false)
    }
    expect(isExecutableDraftSection({ status: 'SUPPORTED' })).toBe(true)
  })
  test.each(['scope', 'receipt hash', 'review status', 'source hash', 'span hash', 'decision', 'actor', 'original revision'])('rejects changed %s provenance', async kind => {
    const { input } = await ready(), snapshot = input.sourceSnapshot
    if (kind === 'scope') snapshot.nativeReviewMembership.scope.customerId = '0'.repeat(24)
    if (kind === 'receipt hash') snapshot.nativeReviewMembership.receipt.populationHash = 'f'.repeat(64)
    if (kind === 'review status') snapshot.evidenceObjects[0].reviewStatus = 'PENDING'
    if (kind === 'source hash') snapshot.sourceRegistry[0].contentHash = 'sha256:' + 'f'.repeat(64)
    if (kind === 'span hash') snapshot.evidenceObjects[0].evidenceSupport.excerptHash = 'sha256:' + 'f'.repeat(64)
    if (kind === 'decision') snapshot.evidenceObjects[0].reviewRationale = 'Changed unit review rationale.'
    if (kind === 'actor') snapshot.evidenceObjects[0].acceptedBy = '0'.repeat(24)
    if (kind === 'original revision') snapshot.sourceRegistry[0].originalContentRef.binding.revisionNumber = 2
    expect(() => buildSourceAssertionProposalContext(input)).toThrow()
    expect(compileEvidenceToMeaningContract(input).status).toBe('CLARIFICATION_REQUIRED')
  })
  test.each(['source', 'target', 'request', 'extra field', 'unknown ID', 'unknown section', 'duplicate section', 'empty source section',
    'facts in context', 'missing coverage', 'duplicate omission', 'selected omission', 'oversize'])('rejects invalid proposal %s', async kind => {
    const { input } = await ready(), proposal = structuredClone(input.composition.sourceAssertionProposal)
    if (kind === 'source') proposal.sourceSnapshotHash = 'f'.repeat(64)
    if (kind === 'target') proposal.targetReceiptFingerprint = 'f'.repeat(64)
    if (kind === 'request') proposal.requestHash = 'f'.repeat(64)
    if (kind === 'extra field') proposal.paraphrase = 'Invented business conclusion.'
    if (kind === 'unknown ID') proposal.assignments[1].assertionIds[0] = 'unknown'
    if (kind === 'unknown section') proposal.assignments[0].targetSectionKey = 'unknown'
    if (kind === 'duplicate section') proposal.assignments[0].targetSectionKey = proposal.assignments[1].targetSectionKey
    if (kind === 'empty source section') proposal.assignments[1].assertionIds = []
    if (kind === 'facts in context') proposal.assignments[0].assertionIds = [proposal.assignments[1].assertionIds[0]]
    if (kind === 'missing coverage') proposal.assignments[1].assertionIds.pop()
    if (kind === 'duplicate omission') { const id = proposal.assignments[1].assertionIds.pop(); proposal.omissions = [0, 1].map(() => ({ assertionId: id, reason: 'NOT_SELECTED_FOR_REQUEST' })) }
    if (kind === 'selected omission') proposal.omissions = [{ assertionId: proposal.assignments[1].assertionIds[0], reason: 'SOURCE_METADATA_ONLY' }]
    if (kind === 'oversize') proposal.providerReceipt.responseId = 'x'.repeat(5000)
    expect(() => validateSourceAssertionProposal(input, proposal)).toThrow()
  })
  test('keeps explicit omissions visible in proposed and confirmed projections', async () => {
    const { input } = await ready(), proposal = input.composition.sourceAssertionProposal
    const omitted = proposal.assignments[1].assertionIds.pop()
    proposal.omissions.push({ assertionId: omitted, reason: 'SOURCE_METADATA_ONLY' })
    expect(validateSourceAssertionProposal(input, proposal)).toEqual(proposal)
    expect(projectNativeSourceProposal(input)).toMatchObject({ status: 'PROPOSED', omissions: [{ evidenceReference: omitted, reason: 'SOURCE_METADATA_ONLY' }] })
    expect(projectNativeSourceProposal(input, { confirmed: true }).status).toBe('CONFIRMED')
    const contract = compileEvidenceToMeaningContract(input), projection = projectEvidenceToMeaningProviderContract(contract)
    expect(projection.customerClaims).toHaveLength(1)
    expect(outputFor(projection).sections[2].content).toContain(omitted)
  })
  test.each(['statement', 'uncited prose', 'request prose', 'unknowns hidden', 'quote removed'])('rejects changed final %s', async kind => {
    const { input } = await ready(), projection = projectEvidenceToMeaningProviderContract(compileEvidenceToMeaningContract(input))
    const output = outputFor(projection)
    if (kind === 'statement') output.sections[1].claims[0].statement = 'A stronger business fact.'
    if (kind === 'uncited prose') output.sections[1].content += '\nThe organisation has achieved an economic benefit.'
    if (kind === 'request prose') output.sections[0].content = 'Unsupported customer conclusion.'
    if (kind === 'unknowns hidden') output.sections[2].content = 'Everything is verified.'
    if (kind === 'quote removed') output.sections[1].content = 'Source quoted.'
    expect(() => assertEvidenceToMeaningBoundedProviderOutput({ projection, output })).toThrow()
  })
})
