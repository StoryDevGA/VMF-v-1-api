import { describe, expect, jest, test } from '@jest/globals'

import {
  buildCustomerContextReasoningCoverage,
  buildReasonedGeneratedSection,
  buildVmfSectionReasoningCoverage,
  prepareRuntimeSectionEvidenceQualificationContext,
  VMF_SECTION_REASONING_CONTRACT_VERSION,
} from '../services/runtimeSectionReasoningService.js'
import {
  createOpenAiRuntimeSectionReasoningAdapter,
  runtimeSectionIntelligenceJsonSchema,
  validatePackageReasoningEvidence,
  validateRuntimeSectionIntelligence,
} from '../services/openAiRuntimeSectionReasoningAdapter.js'
import {
  SECTION_COMPLETENESS_BINDING,
  executeSectionValidationRules,
} from '../services/sectionValidationExecutorService.js'
import { requiresVmfSectionReasoning } from '../services/sectionExecutionContractService.js'
import { buildEnrichedGeneratedSection, buildRuntimeSectionRevision, getAcceptedDiscoveryEvidenceObjects, hashSectionInput, normalizeRuntimeSectionObject } from '../services/runtimeSectionModelService.js'
import RuntimeStateSection from '../models/RuntimeStateSection.js'
import { createRuntimeStateLegacySourceRowSet } from '../services/runtimeStateLegacyMapper.js'
import {
  FRAMEWORK_OUTCOME_HANDOFF_EVIDENCE_REFERENCE_PREVIEW_LIMIT,
  buildFrameworkOutcomeStudioHandoff,
} from '../services/outcomeFrameworkHandoffService.js'
import { __testables as repositoryTestables } from '../services/runtimeStateRepository.js'
import { recordSourceReview } from '../services/sourceVerificationContext.js'
import { buildRuntimeSectionEvidenceQualifications, SECTION_CLAIM_BOUNDARY_INSTRUCTION,
  SECTION_CLAIM_BOUNDARY_POLICY } from '../services/runtimeSectionEvidenceQualificationService.js'

const makeEvidence = (index) => ({
  evidenceObjectId: `evidence_${index}`,
  sourceId: `source_${index}`,
  reviewStatus: 'ACCEPTED',
  category: index % 2 === 0 ? 'Company' : 'Proof',
  coverageArea: index % 3 === 0 ? 'Decision Context' : 'Products',
  extractedFact: `Company platform observability commercial replacement investor decision proof claim customer market context ${index}.`,
})

const guidedSections = [
  ['customer-context', 'framework_state.sections.customer_context'],
  ['strategic-objectives', 'framework_state.sections.strategic_objectives'],
  ['current-state-assessment', 'framework_state.sections.current_state_assessment'],
  ['stakeholder-register', 'framework_state.sections.stakeholder_register'],
  ['evidence-register', 'framework_state.sections.evidence_register'],
  ['output-requirements', 'framework_state.sections.output_requirements'],
].map(([sectionKey, runtimePath]) => ({ sectionKey, runtimePath }))

const makeFrameworkPackage = (version = '3.1.5') => ({
  frameworkKey: 'VMF',
  packageKey: 'standard-package-value-mapping-framework-3-1-5-runtime-knowledge-model',
  version,
  sections: guidedSections,
})

const makeOutput = () => ({
  sectionSummary: 'The company has a credible operating context with a material commercial positioning choice.',
  sectionNarrative: 'The accepted evidence supports a customer context centred on infrastructure observability and decision confidence.',
  commercialInterpretation: 'The commercial centre is a replacement-led proposition with a broader operational intelligence opportunity.',
  strategicTensions: [{
    signal: 'Replacement clarity competes with a broader strategic narrative.',
    interpretation: 'The wider story is valuable only when it remains anchored in supported capability.',
    evidenceRefs: ['evidence_1', 'evidence_2'],
  }],
  supportedClaims: [{ claim: 'The offer addresses infrastructure observability.', interpretation: 'This is directly stated.', evidenceRefs: ['evidence_1'] }],
  representedClaims: [{ claim: 'The company presents a broader intelligence ambition.', interpretation: 'Treat this as company positioning.', evidenceRefs: ['evidence_2'] }],
  restrictedClaims: [{ claim: 'Quantified ROI is proven.', interpretation: 'Do not assert without direct proof.', evidenceRefs: ['evidence_3'] }],
  evidenceBoundaries: [{ boundary: 'Keep ROI qualified.', rationale: 'The evidence does not independently validate it.', evidenceRefs: ['evidence_3'] }],
  contradictionSignals: [],
  alternativeInterpretations: [{ signal: 'The offer may remain primarily a replacement proposition.', interpretation: 'The broader category is not yet independently proven.', evidenceRefs: ['evidence_1'] }],
  decisionRelevance: 'Downstream work should lead with the operating problem and preserve the proof boundary.',
  downstreamHandoffSignals: [{ signal: 'Lead with decision confidence.', relevance: 'This connects technical context to commercial relevance.', evidenceRefs: ['evidence_1', 'evidence_2'] }],
  sourceTraceability: ['evidence_1', 'evidence_2', 'evidence_3'],
  validationGaps: [],
  fxGxAssessmentSignals: [
    {
      dimension: 'FX',
      signal: 'The financial value case remains decision-relevant but unquantified.',
      interpretation: 'Use the operating problem and preserve the absence of direct financial proof.',
      evidenceRefs: ['evidence_1'],
    },
    {
      dimension: 'GX',
      signal: 'The go-to-market case depends on clear replacement-led positioning.',
      interpretation: 'Lead with the supported commercial use case before broader expansion language.',
      evidenceRefs: ['evidence_2'],
    },
  ],
  arlRlReviewChangeRationale: [
    {
      reviewKey: 'ARL_MEANING',
      rationale: 'Preserve the supported operating problem as the primary commercial meaning.',
      evidenceRefs: ['evidence_1'],
    },
    {
      reviewKey: 'RL_REPRESENTATION',
      rationale: 'Represent broader ambition as qualified positioning rather than proven capability.',
      evidenceRefs: ['evidence_2'],
    },
    {
      reviewKey: 'CHANGE_RATIONALE',
      rationale: 'Any downstream change must retain the explicit proof boundary around quantified ROI.',
      evidenceRefs: ['evidence_3'],
    },
  ],
})

const makeExecutionContract = () => ({
  contractVersion: 'section-execution-contract-v1',
  sectionContractHash: 'a'.repeat(64),
  sectionIdentity: {
    sectionKey: 'customer_context',
    runtimePath: 'framework_state.sections.customer_context',
    label: 'Customer Context',
    purpose: 'Interpret the governed customer and offer context.',
  },
  runtimeInstructions: {
    stableId: 'skill-customer-context-reasoning-test',
    key: 'customer-context-reasoning-test',
    componentVersion: 1,
    description: 'Test-only reasoning contract.',
  },
  runtimeSupportAssets: [{
    assetKey: 'customer-context-policy-guidance',
    assetType: 'POLICY_GUIDANCE',
    contentHash: 'b'.repeat(64),
    byteLength: 24,
    content: 'Governed runtime guidance.',
  }],
  validationRules: [],
})

const makeValidationContract = () => ({
  ...makeExecutionContract(),
  validationRules: [{
    stableId: 'validation-section-completeness-validator',
    key: 'section-completeness-validator',
    componentVersion: 1,
    blockingDefault: true,
    metadataOnlyDuringGeneration: false,
    executionBinding: {
      selectionKey: SECTION_COMPLETENESS_BINDING.selectionKey,
      executorVersion: 'test',
      producerSkill: { stableId: 'skill-section-completeness-validator', key: 'section-completeness-validator', componentVersion: 1 },
    },
  }],
})

describe('VMF Customer Context section reasoning', () => {
  test('recognises the released hyphenated Customer Context section key', () => {
    expect(requiresVmfSectionReasoning({
      frameworkPackage: makeFrameworkPackage(),
      sectionKey: 'customer-context',
      runtimePath: 'framework_state.sections.customer_context',
    })).toBe(true)
  })

  test('includes every unique evidence record beyond the former 120-item selection cap', () => {
    const evidenceObjects = Array.from({ length: 803 }, (_value, index) => ({
      ...makeEvidence(index + 1), sourceId: index < 800 ? 'source_bulk' : 'source_minor',
      validationStatus: index % 2 ? 'VALIDATED' : 'UNVALIDATED',
    }))
    const before = JSON.stringify(evidenceObjects)
    const coverage = buildCustomerContextReasoningCoverage({
      evidenceObjects,
    })

    expect(coverage.algorithm).toBe('SECTION_REASONING_COVERAGE')
    expect(coverage.version).toBe('ss-016-vmf-full-evidence-v2')
    expect(coverage.eligibleAcceptedCount).toBe(803)
    expect(coverage.includedCount).toBe(803)
    expect(coverage.excludedCount).toBe(0)
    expect(coverage.evidence).toEqual(evidenceObjects.map((item) => ({
      evidenceObjectId: item.evidenceObjectId, sourceId: item.sourceId,
      excerpt: item.extractedFact,
    })))
    expect(coverage.validationStatusByEvidenceIndex).toEqual(evidenceObjects.map((item) => item.validationStatus))
    expect(coverage.selectedEvidenceHash).toBe(hashSectionInput({
      evidence: coverage.evidence, validationStatusByEvidenceIndex: coverage.validationStatusByEvidenceIndex,
    }))
    expect(coverage.dimensionCoverage).toHaveLength(6)
    expect(coverage.allEvidenceHash).toMatch(/^[a-f0-9]{64}$/)
    expect(buildCustomerContextReasoningCoverage({ evidenceObjects })).toEqual(coverage)
    expect(JSON.stringify(evidenceObjects)).toBe(before)
  })

  test('retains full late qualifiers, low-keyword facts and empty validation status without truncation markers', () => {
    const qualifier = 'The 35% and 48% figures are illustrative only, not validated customer outcomes.'
    const fact = `${'Neutral introductory text. '.repeat(60)}${qualifier}`
    const coverage = buildCustomerContextReasoningCoverage({ evidenceObjects: [
      { evidenceObjectId: 'long', sourceId: 's1', extractedFact: fact, reviewStatus: 'ACCEPTED', validationStatus: 'UNVALIDATED' },
      { evidenceObjectId: 'short', sourceId: 's2', extractedFact: 'UK', reviewStatus: 'ACCEPTED' },
    ] })
    expect(fact.indexOf(qualifier)).toBeGreaterThan(1200)
    expect(coverage.evidence).toEqual([
      { evidenceObjectId: 'long', sourceId: 's1', excerpt: fact },
      { evidenceObjectId: 'short', sourceId: 's2', excerpt: 'UK' },
    ])
    expect(coverage.validationStatusByEvidenceIndex).toEqual(['UNVALIDATED', ''])
    expect(coverage.includedCount).toBe(2)
  })

  test('deduplicates identical projected IDs without discarding a later distinct record', () => {
    const first = { ...makeEvidence(1), validationStatus: 'VALIDATED' }
    const coverage = buildCustomerContextReasoningCoverage({ evidenceObjects: [
      first, { ...first }, { ...first, category: 'Different diagnostic metadata' }, makeEvidence(2),
      null, {}, { evidenceObjectId: 'bad', extractedFact: ' ' }, { extractedFact: 'No ID' },
    ] })
    expect(coverage.evidence.map((item) => item.evidenceObjectId)).toEqual(['evidence_1', 'evidence_2'])
    expect(coverage.eligibleAcceptedCount).toBe(2)
    expect(coverage.includedCount).toBe(2)
    expect(coverage.excludedCount).toBe(0)
    expect(coverage.validationStatusByEvidenceIndex).toEqual(['VALIDATED', ''])
  })

  test.each([
    ['source', { sourceId: 'different_source' }],
    ['fact', { extractedFact: 'A different substantive statement.' }],
    ['validation status', { validationStatus: 'UNVALIDATED' }],
  ])('rejects a duplicate ID with conflicting projected %s', (_, change) => {
    const first = { ...makeEvidence(1), validationStatus: 'VALIDATED' }
    expect(() => buildCustomerContextReasoningCoverage({ evidenceObjects: [first, { ...first, ...change }] }))
      .toThrow(expect.objectContaining({ status: 409, code: 'VMF_SECTION_REASONING_EVIDENCE_CONFLICT' }))
  })

  test.each([
    { label: 'empty input', evidenceObjects: [] },
    { label: 'malformed input', evidenceObjects: [null, {}, { evidenceObjectId: 'empty', extractedFact: '' }] },
  ])(
    'fails closed when no well-formed evidence remains: $label', ({ evidenceObjects }) => {
      expect(() => buildCustomerContextReasoningCoverage({ evidenceObjects }))
        .toThrow(expect.objectContaining({ status: 409, code: 'VMF_SECTION_REASONING_EVIDENCE_MISSING' }))
    },
  )

  test('reports all dimension matches without selection ID lists or filtering nonmatches', () => {
    const evidenceObjects = Array.from({ length: 25 }, (_, index) => ({
      evidenceObjectId: `e${index}`, sourceId: 's', extractedFact: 'Revenue', reviewStatus: 'ACCEPTED',
    }))
    evidenceObjects.push({ evidenceObjectId: 'neutral', sourceId: 's', extractedFact: 'UK', reviewStatus: 'ACCEPTED' })
    const coverage = buildCustomerContextReasoningCoverage({ evidenceObjects })
    expect(coverage.includedCount).toBe(26)
    expect(coverage.dimensionCoverage).toEqual([
      { dimensionKey: 'customer_offer_identity', matchingCount: 0, selectedCount: 0 },
      { dimensionKey: 'buyer_operating_context', matchingCount: 0, selectedCount: 0 },
      { dimensionKey: 'commercial_context', matchingCount: 25, selectedCount: 25 },
      { dimensionKey: 'strategic_tension', matchingCount: 0, selectedCount: 0 },
      { dimensionKey: 'proof_claim_boundaries', matchingCount: 0, selectedCount: 0 },
      { dimensionKey: 'decision_handoff', matchingCount: 0, selectedCount: 0 },
    ])
  })

  test('produces rich generated intelligence through the bounded provider path', async () => {
    const providerAdapter = jest.fn().mockResolvedValue({
      output: makeOutput(),
      provider: { providerKey: 'openai', model: 'test-model' },
      metadata: { storedByProvider: false },
    })
    const frameworkPackage = makeFrameworkPackage()
    const section = {
      sectionKey: 'customer_context',
      runtimePath: 'framework_state.sections.customer_context',
    }
    const result = await buildReasonedGeneratedSection({
      actionKey: 'GENERATE_SECTION',
      actorUserId: 'user_1',
      frameworkPackage,
      frameworkState: {
        evidence_pack: {
          accepted: true,
          evidenceObjects: [
            ...Array.from({ length: 20 }, (_value, index) => ({
              ...makeEvidence(index + 1), validationStatus: index === 0 ? 'UNVALIDATED' : 'VALIDATED',
            })),
            { ...makeEvidence(21), reviewStatus: 'REJECTED' },
            { ...makeEvidence(22), reviewStatus: 'PENDING_REVIEW' },
          ],
        },
      },
      generatedAt: '2026-09-02T12:00:00.000Z',
      input: 'Preserve the customer operating context.',
      providerRuntime: {
        status: { configured: true },
        providerAdapter,
        providerDescriptor: { providerKey: 'openai', model: 'test-model' },
      },
      runtimeInstance: { packageKey: frameworkPackage.packageKey, packageVersion: frameworkPackage.version },
      section,
      sectionExecutionContract: makeExecutionContract(),
    })

    expect(providerAdapter).toHaveBeenCalledTimes(1)
    expect(result.generated.generator).toEqual(expect.objectContaining({
      mode: 'GOVERNED_PROVIDER_SECTION_REASONING',
      adapter: VMF_SECTION_REASONING_CONTRACT_VERSION,
    }))
    expect(result.generated.evidenceProjection.includedCount).toBeGreaterThan(10)
    expect(result.intelligence.scopedEvidence.projection.algorithm).toBe('SECTION_REASONING_COVERAGE')
    expect(result.generated.evidenceProjection.includedCount).toBe(20)
    expect(result.intelligence.scopedEvidence.sourceRefs).toHaveLength(3)
    expect(result.generated.sectionIntelligence).toEqual(makeOutput())
    expect(result.generated.content).toBe(makeOutput().sectionNarrative)
    expect(result.intelligence).not.toHaveProperty('sectionIntelligence')
    expect(result.generated.sectionIntelligence.restrictedClaims).toHaveLength(1)
    const display = result.intelligence.displayProjection
    expect(display.generatedInsight.summary).toBe(result.generated.summary)
    expect(display.generatedInsight.sections).toEqual(result.generated.sections)
    expect(display.generatedInsight.sections.map((item) => item.heading)).toContain('Commercial Interpretation')
    const selectedEvidence = providerAdapter.mock.calls[0][0].providerContext.reasoningCoverage.evidence
    const providerCoverage = providerAdapter.mock.calls[0][0].providerContext.reasoningCoverage
    expect(providerCoverage.validationStatusByEvidenceIndex).toEqual(['UNVALIDATED', ...Array(19).fill('VALIDATED')])
    expect(selectedEvidence[0]).toEqual({ evidenceObjectId: 'evidence_1', sourceId: 'source_1', excerpt: makeEvidence(1).extractedFact })
    expect(selectedEvidence.map((item) => item.evidenceObjectId)).toEqual(
      Array.from({ length: 20 }, (_, index) => `evidence_${index + 1}`),
    )
    expect(display.supportingEvidence.items).toEqual(
      selectedEvidence.filter((item) => makeOutput().sourceTraceability.includes(item.evidenceObjectId))
        .map((item) => `${item.evidenceObjectId}: ${item.excerpt}`),
    )
    expect(display.supportingEvidence.title).toBe('Referenced Evidence')
    expect(display.supportingEvidence.items).toHaveLength(3)
    expect(display.boundaries.items).toEqual(makeOutput().evidenceBoundaries.map((item) => item.boundary))

    const validationResults = executeSectionValidationRules({
      candidate: result.generated,
      checkedAt: result.generated.generatedAt,
      sectionExecutionContract: makeValidationContract(),
    })
    expect(validationResults[0]).toEqual(expect.objectContaining({ status: 'PASS', is_valid: true }))

    const invalidCandidate = structuredClone(result.generated)
    invalidCandidate.sectionIntelligence.restrictedClaims[0].claim =
      invalidCandidate.sectionIntelligence.supportedClaims[0].claim
    expect(() => executeSectionValidationRules({
      candidate: invalidCandidate,
      checkedAt: invalidCandidate.generatedAt,
      sectionExecutionContract: makeValidationContract(),
    })).toThrow(expect.objectContaining({
      details: expect.objectContaining({ contractIssue: 'SECTION_VALIDATION_FAILED' }),
    }))

    const unknownReferenceCandidate = structuredClone(result.generated)
    unknownReferenceCandidate.sectionIntelligence.supportedClaims[0].evidenceRefs = ['unknown_evidence']
    unknownReferenceCandidate.sectionIntelligence.sourceTraceability = [
      ...unknownReferenceCandidate.sectionIntelligence.sourceTraceability,
      'unknown_evidence',
    ]
    unknownReferenceCandidate.supportingEvidenceRefs = [
      ...unknownReferenceCandidate.supportingEvidenceRefs,
      'unknown_evidence',
    ]
    expect(() => executeSectionValidationRules({
      candidate: unknownReferenceCandidate,
      checkedAt: unknownReferenceCandidate.generatedAt,
      sectionExecutionContract: makeValidationContract(),
    })).toThrow(expect.objectContaining({
      details: expect.objectContaining({ contractIssue: 'SECTION_VALIDATION_FAILED' }),
    }))
  })

  test('persists one full 803-ID manifest with compact receipts and three citations through model and handoff consumers', async () => {
    const evidenceObjects = Array.from({ length: 803 }, (_, index) => ({
      ...makeEvidence(index + 1), extractedFact: `Synthetic statement ${index + 1}.`,
      validationStatus: index < 333 ? 'UNVALIDATED' : 'VALIDATED',
    }))
    const providerAdapter = jest.fn().mockResolvedValue({
      output: makeOutput(), provider: { providerKey: 'openai', model: 'test-model' }, metadata: {},
    })
    const frameworkPackage = makeFrameworkPackage()
    const { generated, intelligence } = await buildReasonedGeneratedSection({
      actionKey: 'GENERATE_SECTION', frameworkPackage, actorUserId: 'user_1',
      frameworkState: { evidence_pack: { accepted: true, evidenceObjects } },
      generatedAt: '2026-09-02T12:00:00.000Z',
      providerRuntime: { status: { configured: true }, providerAdapter },
      runtimeInstance: { packageKey: frameworkPackage.packageKey, packageVersion: frameworkPackage.version },
      section: { sectionKey: 'customer_context', runtimePath: 'framework_state.sections.customer_context' },
      sectionExecutionContract: makeExecutionContract(),
    })
    const coverage = providerAdapter.mock.calls[0][0].providerContext.reasoningCoverage
    expect(coverage.evidence).toHaveLength(803)
    expect(coverage.validationStatusByEvidenceIndex).toEqual([...Array(333).fill('UNVALIDATED'), ...Array(470).fill('VALIDATED')])
    const manifest = generated.evidenceProjection
    expect(manifest.included).toEqual(evidenceObjects.map(({ evidenceObjectId }) => ({ evidenceObjectId })))
    expect(manifest.includedCount).toBe(803)
    expect(manifest.excludedCount).toBe(0)
    const { included, ...receipt } = manifest
    expect(intelligence.reasoningCoverage).toEqual(receipt)
    expect(intelligence.scopedEvidence.projection).toEqual(receipt)
    for (const compact of [intelligence.reasoningCoverage, intelligence.scopedEvidence.projection]) {
      expect(compact).not.toHaveProperty('included')
      expect(compact.allEvidenceHash).toBe(coverage.allEvidenceHash)
      expect(compact.selectedEvidenceHash).toBe(coverage.selectedEvidenceHash)
    }
    expect(generated.evidenceHash).toBe(coverage.allEvidenceHash)
    expect(intelligence.scopedEvidence.evidenceHash).toBe(coverage.allEvidenceHash)
    expect(generated.sectionIntelligence).toEqual(makeOutput())
    expect(generated.supportingEvidenceRefs).toEqual(makeOutput().sourceTraceability)
    expect(intelligence.scopedEvidence.sourceRefs.map((item) => item.refKey)).toEqual(makeOutput().sourceTraceability)
    expect(intelligence.displayProjection.supportingEvidence).toEqual({
      title: 'Referenced Evidence',
      items: evidenceObjects.slice(0, 3).map((item) => `${item.evidenceObjectId}: ${item.extractedFact}`),
    })

    const sectionDetail = normalizeRuntimeSectionObject({
      sectionKey: 'customer_context', runtimePath: 'framework_state.sections.customer_context',
      value: { input: null, generated, accepted: null, intelligence, state: { status: 'GENERATED' },
        revisions: [buildRuntimeSectionRevision({ generated, revisionNumber: 1,
          replacedAt: '2026-09-02T12:01:00.000Z', reason: 'SECTION_GENERATION_REPLACED' })] },
    })
    const stateVersion = 'rsv2:00000000-0000-4000-8000-000000000001'
    const storedSections = JSON.parse(JSON.stringify({ customer_context: sectionDetail }))
    const mapped = createRuntimeStateLegacySourceRowSet({
      legacyInput: {
        rawBsonBytes: Buffer.byteLength(JSON.stringify(storedSections), 'utf8'),
        sections: storedSections, evidencePack: { sourceRegistry: [], evidenceObjects: [] },
        intelligenceGraph: { graphVersion: stateVersion, nodes: [], edges: [] },
      },
      scope: { runtimeInstanceId: 'a27f1f77bcf86cd799439111', runtimeInstanceKey: 'compact-reasoning-test',
        customerId: '607f1f77bcf86cd799439022', tenantId: '707f1f77bcf86cd799439033' },
      stateVersion, migrationReceiptId: '64b000000000000000000004',
      migrationTimestamp: '2026-09-02T12:01:00.000Z',
    })
    const row = new RuntimeStateSection(mapped.rows.sections[0])
    expect(row.validateSync()).toBeUndefined()
    expect(row.sectionDetail.revisions).toHaveLength(1)

    // Use the repository's actual inclusion projection, then the real handoff builder.
    const project = (value, paths) => {
      if (paths.some((path) => path.length === 0)) return value
      if (Array.isArray(value)) return value.map((item) => project(item, paths))
      if (value === null || typeof value !== 'object') return value
      return Object.fromEntries(Object.entries(value).flatMap(([key, child]) => {
        const childPaths = paths.filter((path) => path[0] === key).map((path) => path.slice(1))
        return childPaths.length ? [[key, project(child, childPaths)]] : []
      }))
    }
    // Handoff consumes accepted truth; this test does not perform acceptance.
    const handoffSection = { ...sectionDetail,
      accepted: { content: generated.content, truthHash: `sha256:${'b'.repeat(64)}` },
      state: { status: 'ACCEPTED' },
    }
    const projected = project({ sectionDetail: handoffSection }, Object.keys(repositoryTestables.RUNTIME_STATE_V2_HANDOFF_SECTION_PROJECTION)
      .map((path) => path.split('.'))).sectionDetail
    const handoffFor = (section) => buildFrameworkOutcomeStudioHandoff({ frameworkPackage,
      runtimeInstance: { _id: 'a27f1f77bcf86cd799439111', runtimeInstanceKey: 'compact-reasoning-test',
        packageKey: frameworkPackage.packageKey, packageVersion: frameworkPackage.version,
        framework_state: { sections: { customer_context: section }, evidence_pack: { accepted: true, evidenceObjects } } },
    })
    const fullHandoff = handoffFor(handoffSection)
    const boundedHandoff = handoffFor(projected)
    expect(boundedHandoff.sectionTruth[0].projectionReceipt).toEqual(fullHandoff.sectionTruth[0].projectionReceipt)
    expect(boundedHandoff.sectionTruth[0].projectionReceipt.includedCount).toBe(803)
    expect(boundedHandoff.sectionTruth[0].projectionReceipt.selectedEvidenceRefs.map((item) => item.evidenceObjectId))
      .toEqual(included.map((item) => item.evidenceObjectId).sort()
        .slice(0, FRAMEWORK_OUTCOME_HANDOFF_EVIDENCE_REFERENCE_PREVIEW_LIMIT))
  })

  test('maps long valid provider fields with twelve handoff signals, accepted truth and one prior revision within unchanged model limits', async () => {
    const output = makeOutput()
    output.sectionNarrative = 'N'.repeat(7000)
    output.commercialInterpretation = 'C'.repeat(1500)
    output.decisionRelevance = 'D'.repeat(1500)
    output.downstreamHandoffSignals = Array.from({ length: 12 }, (_, index) => ({
      signal: `Signal ${index + 1}`, relevance: 'R'.repeat(1200), evidenceRefs: ['evidence_1'],
    }))
    validateRuntimeSectionIntelligence(output, { allowedEvidenceIds: ['evidence_1', 'evidence_2', 'evidence_3'] })
    expect(Buffer.byteLength(JSON.stringify(output), 'utf8')).toBeLessThan(56 * 1024)
    const frameworkPackage = makeFrameworkPackage()
    const generate = (result, count) => buildReasonedGeneratedSection({
      actionKey: 'GENERATE_SECTION', frameworkPackage,
      frameworkState: { evidence_pack: { accepted: true,
        evidenceObjects: Array.from({ length: count }, (_, index) => makeEvidence(index + 1)) } },
      generatedAt: '2026-09-02T12:00:00.000Z',
      providerRuntime: { status: { configured: true }, providerAdapter: async () => ({ output: result,
        provider: { providerKey: 'fake', model: 'test-model' }, metadata: {} }) },
      runtimeInstance: { packageKey: frameworkPackage.packageKey, packageVersion: frameworkPackage.version },
      section: { sectionKey: 'customer_context', runtimePath: 'framework_state.sections.customer_context' },
      sectionExecutionContract: makeExecutionContract(),
    })
    const prior = await generate(makeOutput(), 39)
    const { generated, intelligence } = await generate(output, 803)
    const validationResults = executeSectionValidationRules({ candidate: generated,
      checkedAt: generated.generatedAt, sectionExecutionContract: makeValidationContract() })
    expect(validationResults[0]).toEqual(expect.objectContaining({ status: 'PASS', is_valid: true }))
    expect(generated.content).toBe(output.sectionNarrative)
    expect(generated.sectionIntelligence).toEqual(output)
    expect(intelligence).not.toHaveProperty('sectionIntelligence')
    expect(generated.sections.find((section) => section.heading === 'Downstream Handoff')).toEqual({
      heading: 'Downstream Handoff', body: output.downstreamHandoffSignals[0].relevance,
      bullets: output.downstreamHandoffSignals.map((item) => `${item.signal}: ${item.relevance}`),
    })
    // Accepted shape mirrors the ordinary acceptance projection, not the entire generated object.
    const accepted = Object.fromEntries(['format', 'content', 'summary', 'sections', 'sectionIntelligence',
      'supportingEvidenceRefs', 'generationBoundaries'].map((key) => [key, generated[key]]))
    accepted.truthHash = `sha256:${'b'.repeat(64)}`
    const section = normalizeRuntimeSectionObject({ sectionKey: 'customer_context',
      runtimePath: 'framework_state.sections.customer_context', value: { input: null, generated, accepted, intelligence,
        state: { status: 'ACCEPTED' }, revisions: [buildRuntimeSectionRevision({ generated: prior.generated,
          revisionNumber: 1, replacedAt: '2026-09-02T12:01:00.000Z', reason: 'SECTION_GENERATION_REPLACED' })] } })
    const stored = JSON.parse(JSON.stringify(section))
    expect(Buffer.byteLength(JSON.stringify(stored), 'utf8')).toBeLessThan(256 * 1024)
    const version = 'rsv2:00000000-0000-4000-8000-000000000001'
    const mapped = createRuntimeStateLegacySourceRowSet({
      legacyInput: { rawBsonBytes: Buffer.byteLength(JSON.stringify(stored)), sections: { customer_context: stored },
        evidencePack: { sourceRegistry: [], evidenceObjects: [] }, intelligenceGraph: { graphVersion: version, nodes: [], edges: [] } },
      scope: { runtimeInstanceId: 'a27f1f77bcf86cd799439111', runtimeInstanceKey: 'long-output-test',
        customerId: '607f1f77bcf86cd799439022', tenantId: '707f1f77bcf86cd799439033' },
      stateVersion: version, migrationReceiptId: '64b000000000000000000004', migrationTimestamp: '2026-09-02T12:01:00.000Z',
    })
    expect(new RuntimeStateSection(mapped.rows.sections[0]).validateSync()).toBeUndefined()
  })

  test('routes every v3.1.5 guided section through section-specific reasoning coverage', () => {
    const frameworkPackage = makeFrameworkPackage()
    for (const section of guidedSections) {
      expect(requiresVmfSectionReasoning({ frameworkPackage, ...section })).toBe(true)
      const coverage = buildVmfSectionReasoningCoverage({
        evidenceObjects: Array.from({ length: 30 }, (_value, index) => makeEvidence(index + 1)),
        sectionKey: section.sectionKey,
      })
      expect(coverage.includedCount).toBeGreaterThan(10)
      expect(coverage.dimensionCoverage.map((item) => item.dimensionKey)).toEqual(
        expect.arrayContaining(['commercial_context', 'proof_claim_boundaries', 'decision_handoff']),
      )
    }
  })

  test('retains deterministic generation outside the exact v3.1.5 Customer Context switch', async () => {
    const providerAdapter = jest.fn()
    const result = await buildReasonedGeneratedSection({
      actionKey: 'GENERATE_SECTION',
      frameworkPackage: { frameworkKey: 'VMF', packageKey: 'legacy-vmf', version: '3.1.4' },
      frameworkState: { evidence_pack: { accepted: true, evidenceObjects: [makeEvidence(1)] } },
      generatedAt: '2026-09-02T12:00:00.000Z',
      providerRuntime: { status: { configured: true }, providerAdapter },
      runtimeInstance: { packageKey: 'legacy-vmf', packageVersion: '3.1.4' },
      section: { sectionKey: 'customer_context', runtimePath: 'framework_state.sections.customer_context' },
      sectionExecutionContract: makeExecutionContract(),
    })

    expect(providerAdapter).not.toHaveBeenCalled()
    expect(result.generated.generator.mode).toBe('DETERMINISTIC_PLUS_BOUNDED_SYNTHESIS')
  })

  test('rejects provider traceability outside admitted accepted evidence', () => {
    const output = makeOutput()
    output.supportedClaims[0].evidenceRefs = ['unknown_evidence']
    output.sourceTraceability = ['evidence_1', 'evidence_2', 'evidence_3', 'unknown_evidence']

    expect(() => validateRuntimeSectionIntelligence(output, {
      allowedEvidenceIds: ['evidence_1', 'evidence_2', 'evidence_3'],
    })).toThrow(expect.objectContaining({
      code: 'VMF_SECTION_REASONING_PROVIDER_FAILED',
    }))
  })

  test('normalizes the redundant source traceability list from typed evidence references', () => {
    const output = makeOutput()
    output.sourceTraceability = ['evidence_1']

    expect(validateRuntimeSectionIntelligence(output, {
      allowedEvidenceIds: ['evidence_1', 'evidence_2', 'evidence_3'],
    }).sourceTraceability).toEqual(['evidence_1', 'evidence_2', 'evidence_3'])
  })

  test('uses strict Responses API output and returns validated section intelligence', async () => {
    const responseOutput = makeOutput()
    const fetchImpl = jest.fn().mockResolvedValue({
      ok: true,
      headers: { get: () => 'request_1' },
      json: async () => ({
        id: 'response_1',
        status: 'completed',
        output: [{ type: 'message', content: [{ type: 'output_text', text: JSON.stringify(responseOutput) }] }],
        usage: { input_tokens: 10, output_tokens: 20, total_tokens: 30 },
      }),
    })
    const adapter = createOpenAiRuntimeSectionReasoningAdapter({
      apiKey: 'test-key',
      fetchImpl,
      model: 'test-model',
      sleep: async () => {},
    })
    const fullFact = `${'Neutral text. '.repeat(100)}The 35% figure is illustrative, not verified customer ROI.`
    const evidenceObjects = Array.from({ length: 803 }, (_, index) => ({
      ...makeEvidence(index + 1), extractedFact: index === 0 ? fullFact : `Statement ${index + 1}.`,
      validationStatus: index === 0 ? 'UNVALIDATED' : '',
    }))
    const reasoningCoverage = buildCustomerContextReasoningCoverage({ evidenceObjects })
    const result = await adapter({
      providerContext: { section: { sectionKey: 'customer_context' }, supportAssets: [], reasoningCoverage },
      allowedEvidenceIds: evidenceObjects.map((item) => item.evidenceObjectId),
    })

    expect(result.output).toEqual(responseOutput)
    expect(result.metadata.refConstraintVersion).toBe('admitted-evidence-id-enum-v1')
    expect(fetchImpl).toHaveBeenCalledTimes(1)
    const suppliedCoverage = JSON.parse(JSON.parse(fetchImpl.mock.calls[0][1].body).input).reasoningCoverage
    expect(suppliedCoverage.evidence).toHaveLength(803)
    expect(suppliedCoverage).toEqual(reasoningCoverage)
    expect(suppliedCoverage.evidence[0].excerpt).toBe(fullFact)
    expect(suppliedCoverage.validationStatusByEvidenceIndex[0]).toBe('UNVALIDATED')
    const suppliedSchema = JSON.parse(fetchImpl.mock.calls[0][1].body).text.format.schema
    expect(suppliedSchema.$defs.evidenceId.anyOf.map((branch) => branch.enum.length)).toEqual([250, 250, 250, 53])
    expect(suppliedSchema.$defs.evidenceId.anyOf.flatMap((branch) => branch.enum))
      .toEqual(evidenceObjects.map((item) => item.evidenceObjectId))
    expect(JSON.parse(fetchImpl.mock.calls[0][1].body)).toEqual(expect.objectContaining({
      store: false,
      text: { format: expect.objectContaining({ type: 'json_schema', strict: true }) },
    }))
  })

  test.each(['context', 'escaped request'])('losslessly fits 912 accepted records after the %s limit is exceeded', async (limit) => {
    const evidenceObjects = Array.from({ length: 912 }, (_, index) => ({
      ...makeEvidence(index + 1),
      extractedFact: `Exact fact ${index}: "quoted" \\ source 漢. ${'x'.repeat(65)}`,
      validationStatus: index % 2 ? 'VALIDATED' : 'UNVALIDATED',
    }))
    const reasoningCoverage = buildCustomerContextReasoningCoverage({ evidenceObjects })
    const providerContext = { reasoningCoverage, supportAssets: [{ content: '' }] }
    const initialBytes = Buffer.byteLength(JSON.stringify(providerContext), 'utf8')
    // Match the measured live context size, or exceed only the escaped HTTP limit.
    providerContext.supportAssets[0].content = limit === 'context'
      ? 'g'.repeat(236810 - initialBytes)
      : '"'.repeat(Math.floor((220 * 1024 - initialBytes - 20000) / 2))
    const original = structuredClone(providerContext)
    const fetchImpl = jest.fn().mockResolvedValue({ ok: true, headers: { get: () => '' },
      json: async () => ({ status: 'completed', output: [{ type: 'message', content: [
        { type: 'output_text', text: JSON.stringify(makeOutput()) },
      ] }] }),
    })
    const adapter = createOpenAiRuntimeSectionReasoningAdapter({ apiKey: 'test-key', model: 'test-model', fetchImpl })
    await adapter({ providerContext, allowedEvidenceIds: evidenceObjects.map((row) => row.evidenceObjectId) })
    const bodyText = fetchImpl.mock.calls[0][1].body
    const body = JSON.parse(bodyText)
    const transported = JSON.parse(body.input)
    const table = transported.reasoningCoverage.evidence
    expect(table.rows).toHaveLength(912)
    transported.reasoningCoverage.evidence = table.rows.map((row) => Object.fromEntries(
      table.columns.map((column, index) => [column, row[index]]),
    ))
    expect(transported).toEqual(original)
    expect(providerContext).toEqual(original)
    expect(body.instructions).toContain('lossless table')
    expect(Buffer.byteLength(body.input, 'utf8')).toBeLessThanOrEqual(220 * 1024)
    expect(Buffer.byteLength(bodyText, 'utf8')).toBeLessThanOrEqual(256 * 1024)
    if (limit === 'escaped request') {
      expect(Buffer.byteLength(JSON.stringify(original), 'utf8')).toBeLessThan(220 * 1024)
      expect(Buffer.byteLength(JSON.stringify({ ...body, input: JSON.stringify(original) }), 'utf8'))
        .toBeGreaterThan(256 * 1024)
    }
  })

  test('does not discard unknown evidence fields to make an oversized context fit', async () => {
    const providerContext = { reasoningCoverage: buildCustomerContextReasoningCoverage({ evidenceObjects: [makeEvidence(1)] }) }
    providerContext.reasoningCoverage.evidence[0].extra = 'x'.repeat(230 * 1024)
    const fetchImpl = jest.fn()
    const adapter = createOpenAiRuntimeSectionReasoningAdapter({ apiKey: 'test-key', model: 'test-model', fetchImpl })
    await expect(adapter({ providerContext, allowedEvidenceIds: ['evidence_1'] }))
      .rejects.toMatchObject({ details: { reason: 'PROVIDER_CONTEXT_TOO_LARGE' } })
    expect(fetchImpl).not.toHaveBeenCalled()
  })

  describe('admitted evidence reference schema', () => {
    const fakeResponse = (output = makeOutput()) => ({
      ok: true, headers: { get: () => 'test-request' },
      json: async () => ({ id: 'test-response', status: 'completed',
        output: [{ type: 'message', content: [{ type: 'output_text', text: JSON.stringify(output) }] }] }),
    })
    const makeAdapter = (fetchImpl) => createOpenAiRuntimeSectionReasoningAdapter({
      apiKey: 'test-key', model: 'test-model', fetchImpl, maxRetries: 0,
    })
    const context = { section: { sectionKey: 'customer_context' } }
    const ids = (count) => Array.from({ length: count }, (_, index) => `evidence_${index + 1}`)
    const schemaFrom = (call) => JSON.parse(call[1].body).text.format.schema

    test.each([250, 251, 803, 1000])('constrains exactly %i IDs in chunks no larger than 250 across all ten reference slots', async (count) => {
      const fetchImpl = jest.fn().mockResolvedValue(fakeResponse())
      const allowedEvidenceIds = ids(count)
      const result = await makeAdapter(fetchImpl)({ providerContext: context, allowedEvidenceIds })
      expect(fetchImpl).toHaveBeenCalledTimes(1)
      expect(result.metadata.refConstraintVersion).toBe('admitted-evidence-id-enum-v1')
      const schema = schemaFrom(fetchImpl.mock.calls[0])
      expect(Object.keys(schema.$defs).sort()).toEqual(['claim', 'evidenceId', 'signal'])
      const branches = schema.$defs.evidenceId.anyOf
      expect(Object.keys(schema.$defs.evidenceId)).toEqual(['anyOf'])
      expect(branches).toHaveLength(Math.ceil(count / 250))
      expect(branches.flatMap((branch) => branch.enum)).toEqual(allowedEvidenceIds)
      for (const branch of branches) {
        expect(Object.keys(branch).sort()).toEqual(['enum', 'type'])
        expect(branch.type).toBe('string')
        expect(branch.enum.length).toBeGreaterThan(0)
        expect(branch.enum.length).toBeLessThanOrEqual(250)
        expect(branch.enum).not.toContain('unknown_evidence')
      }
      const objectSlots = ['strategicTensions', 'supportedClaims', 'representedClaims', 'restrictedClaims',
        'evidenceBoundaries', 'contradictionSignals', 'alternativeInterpretations', 'downstreamHandoffSignals', 'validationGaps']
      for (const key of objectSlots) {
        const item = schema.properties[key].items
        const resolved = item.$ref ? schema.$defs[item.$ref.split('/').at(-1)] : item
        expect(resolved.properties.evidenceRefs.items).toEqual({ $ref: '#/$defs/evidenceId' })
      }
      expect(schema.properties.sourceTraceability.items).toEqual({ $ref: '#/$defs/evidenceId' })
      for (const key of ['supportedClaims', 'representedClaims', 'restrictedClaims']) {
        expect(schema.properties[key].items).toEqual({ $ref: '#/$defs/claim' })
      }
      for (const key of ['strategicTensions', 'contradictionSignals', 'alternativeInterpretations']) {
        expect(schema.properties[key].items).toEqual({ $ref: '#/$defs/signal' })
      }
      // Undo only the dynamic reference substitution; every other schema field must match the exported base.
      const expand = (value) => {
        if (Array.isArray(value)) return value.map(expand)
        if (!value || typeof value !== 'object') return value
        if (value.$ref === '#/$defs/evidenceId') return { type: 'string', minLength: 1, maxLength: 240 }
        if (value.$ref) return expand(schema.$defs[value.$ref.split('/').at(-1)])
        return Object.fromEntries(Object.entries(value).filter(([key]) => key !== '$defs').map(([key, item]) => [key, expand(item)]))
      }
      expect(expand(schema)).toEqual(runtimeSectionIntelligenceJsonSchema)
    })

    test.each([120000, 120001])('enforces the exact aggregate schema string budget at %i characters', async (budget) => {
      const fetchImpl = jest.fn().mockResolvedValue(fakeResponse())
      const adapter = makeAdapter(fetchImpl)
      const allowedEvidenceIds = ids(1000)
      // Capture the real small-ID request, then vary only its enum literals.
      await adapter({ providerContext: context, allowedEvidenceIds })
      const expectedRequest = JSON.parse(fetchImpl.mock.calls[0][1].body)
      const expectedSchema = expectedRequest.text.format.schema
      const measure = (root) => {
        let total = 0
        const pending = [root]
        while (pending.length) {
          const node = pending.pop()
          if (!node || typeof node !== 'object') continue
          total += Object.keys(node.properties || {}).join('').length
          total += Object.keys(node.$defs || {}).join('').length
          total += (Array.isArray(node.enum) ? node.enum : []).reduce((sum, value) => sum + (typeof value === 'string' ? value.length : 0), 0)
          if (typeof node.const === 'string') total += node.const.length
          pending.push(...Object.values(node))
        }
        return total
      }
      let remaining = budget - measure(expectedSchema)
      // Retain IDs 1..3 used by the fake output; all padded IDs remain unique and <=240 characters.
      for (let index = 3; index < allowedEvidenceIds.length && remaining > 0; index += 1) {
        const padding = Math.min(240 - allowedEvidenceIds[index].length, remaining)
        allowedEvidenceIds[index] += 'x'.repeat(padding)
        remaining -= padding
      }
      expect(remaining).toBe(0)
      expect(allowedEvidenceIds).toHaveLength(1000)
      expect(new Set(allowedEvidenceIds).size).toBe(1000)
      expect(allowedEvidenceIds.every((id) => id.length >= 1 && id.length <= 240 && id.trim() === id)).toBe(true)
      expectedSchema.$defs.evidenceId.anyOf.forEach((branch, index) => {
        branch.enum = allowedEvidenceIds.slice(index * 250, (index + 1) * 250)
      })
      expect(measure(expectedSchema)).toBe(budget)
      expect(Buffer.byteLength(JSON.stringify(context), 'utf8')).toBeLessThan(220 * 1024)
      expect(Buffer.byteLength(JSON.stringify(expectedRequest), 'utf8')).toBeLessThan(256 * 1024)
      fetchImpl.mockClear()
      if (budget === 120000) {
        await expect(adapter({ providerContext: context, allowedEvidenceIds })).resolves.toHaveProperty('output')
        expect(fetchImpl).toHaveBeenCalledTimes(1)
        expect(schemaFrom(fetchImpl.mock.calls[0])).toEqual(expectedSchema)
      } else {
        await expect(adapter({ providerContext: context, allowedEvidenceIds })).rejects.toMatchObject({
          status: 409, code: 'VMF_SECTION_REASONING_PROVIDER_FAILED', details: { reason: 'PROVIDER_EVIDENCE_SCHEMA_INVALID' },
        })
        expect(fetchImpl).not.toHaveBeenCalled()
      }
    })

    test.each([
      ['empty', []], ['not an array', 'evidence_1'], ['null', null],
      ['1001 IDs', ids(1001)], ['duplicate', ['evidence_1', 'evidence_1']],
      ['nonstring', [7]], ['empty string', ['']], ['whitespace only', [' ']],
      ['untrimmed', [' evidence_1 ']], ['overlength', ['x'.repeat(241)]],
    ])('rejects %s admitted IDs before fetch', async (_, allowedEvidenceIds) => {
      const fetchImpl = jest.fn()
      await expect(makeAdapter(fetchImpl)({ providerContext: context, allowedEvidenceIds })).rejects.toMatchObject({
        status: 409, code: 'VMF_SECTION_REASONING_PROVIDER_FAILED', details: { reason: 'PROVIDER_EVIDENCE_SCHEMA_INVALID' },
      })
      expect(fetchImpl).not.toHaveBeenCalled()
    })

    test('keeps the base schema immutable across concurrent and sequential calls', async () => {
      const before = JSON.stringify(runtimeSectionIntelligenceJsonSchema)
      const output = JSON.parse(JSON.stringify(makeOutput()).replaceAll('evidence_2', 'evidence_1').replaceAll('evidence_3', 'evidence_1'))
      const fetchImpl = jest.fn().mockResolvedValue(fakeResponse(output))
      const adapter = makeAdapter(fetchImpl)
      const first = ['evidence_1']
      const second = ['evidence_1', 'other_2']
      await Promise.all([adapter({ providerContext: context, allowedEvidenceIds: first }),
        adapter({ providerContext: context, allowedEvidenceIds: second })])
      const initialBodies = fetchImpl.mock.calls.map((call) => call[1].body)
      await adapter({ providerContext: context, allowedEvidenceIds: ids(251) })
      expect(fetchImpl.mock.calls.slice(0, 2).map((call) => call[1].body)).toEqual(initialBodies)
      expect(fetchImpl.mock.calls.map(schemaFrom).map((schema) => schema.$defs.evidenceId.anyOf.flatMap((branch) => branch.enum)))
        .toEqual([first, second, ids(251)])
      expect(first).toEqual(['evidence_1'])
      expect(second).toEqual(['evidence_1', 'other_2'])
      expect(JSON.stringify(runtimeSectionIntelligenceJsonSchema)).toBe(before)
      expect(runtimeSectionIntelligenceJsonSchema).not.toHaveProperty('$defs')
    })

    test('still rejects an unknown output reference after a constrained-schema request without retry or correction', async () => {
      const output = makeOutput()
      output.supportedClaims[0].evidenceRefs = ['unknown_evidence']
      const fetchImpl = jest.fn().mockResolvedValue(fakeResponse(output))
      await expect(makeAdapter(fetchImpl)({ providerContext: context, allowedEvidenceIds: ids(3) })).rejects.toMatchObject({
        code: 'VMF_SECTION_REASONING_PROVIDER_FAILED', details: { reason: 'PROVIDER_OUTPUT_TRACEABILITY_INVALID' },
      })
      expect(fetchImpl).toHaveBeenCalledTimes(1)
      expect(output.supportedClaims[0].evidenceRefs).toEqual(['unknown_evidence'])
    })
  })

  test.each([
    ['UTF-8 context bytes', '漢'.repeat(80000), 'PROVIDER_CONTEXT_TOO_LARGE'],
    ['escaped request-body bytes', '"'.repeat(70000), 'PROVIDER_REQUEST_TOO_LARGE'],
  ])('rejects excessive %s through the real adapter before fetch', async (_, payload, reason) => {
    const fetchImpl = jest.fn()
    const sleep = jest.fn()
    const reasoningCoverage = buildCustomerContextReasoningCoverage({ evidenceObjects:
      Array.from({ length: 121 }, (_, index) => ({ evidenceObjectId: `e${index + 1}`, sourceId: 's',
        extractedFact: index === 0 ? payload : 'UK', reviewStatus: 'ACCEPTED' })),
    })
    expect(reasoningCoverage.includedCount).toBe(121)
    expect(reasoningCoverage.evidence[0].excerpt).toBe(payload)
    const providerContext = { reasoningCoverage }
    const serializedContext = JSON.stringify(providerContext)
    if (reason === 'PROVIDER_CONTEXT_TOO_LARGE') {
      expect(serializedContext.length).toBeLessThan(220 * 1024)
      expect(Buffer.byteLength(serializedContext, 'utf8')).toBeGreaterThan(220 * 1024)
    } else {
      expect(Buffer.byteLength(serializedContext, 'utf8')).toBeLessThan(220 * 1024)
      expect(Buffer.byteLength(JSON.stringify({ input: serializedContext }), 'utf8')).toBeGreaterThan(256 * 1024)
    }
    const adapter = createOpenAiRuntimeSectionReasoningAdapter({ apiKey: 'test-key', model: 'test-model', fetchImpl, sleep })
    await expect(adapter({ providerContext, allowedEvidenceIds: ['e1'] })).rejects.toMatchObject({
      status: 409, code: 'VMF_SECTION_REASONING_PROVIDER_FAILED', details: { reason },
    })
    expect(fetchImpl).not.toHaveBeenCalled()
    expect(sleep).not.toHaveBeenCalled()
  })

  test('requires the SS-018 reasoning artefacts while retaining the 120-item traceability boundary', () => {
    const output = makeOutput()
    expect(Object.keys(output)).toHaveLength(16)
    expect(() => validateRuntimeSectionIntelligence({ ...output, extraField: 'Not permitted' }, {
      allowedEvidenceIds: ['evidence_1', 'evidence_2', 'evidence_3'],
    })).toThrow(expect.objectContaining({ code: 'VMF_SECTION_REASONING_PROVIDER_FAILED' }))
    const ids = Array.from({ length: 121 }, (_, index) => `evidence_${index + 1}`)
    expect(() => validateRuntimeSectionIntelligence({ ...output, sourceTraceability: ids }, {
      allowedEvidenceIds: ids,
    })).toThrow(expect.objectContaining({ code: 'VMF_SECTION_REASONING_PROVIDER_FAILED' }))
  })

  test('fails closed when SS-018 reasoning artefacts are missing, duplicated or cite unknown evidence', () => {
    const missing = makeOutput()
    delete missing.fxGxAssessmentSignals
    expect(() => validateRuntimeSectionIntelligence(missing, {
      allowedEvidenceIds: ['evidence_1', 'evidence_2', 'evidence_3'],
    })).toThrow(expect.objectContaining({ details: { reason: 'PROVIDER_OUTPUT_SCHEMA_INVALID' } }))

    const duplicateDimension = makeOutput()
    duplicateDimension.fxGxAssessmentSignals[1].dimension = 'FX'
    expect(() => validateRuntimeSectionIntelligence(duplicateDimension, {
      allowedEvidenceIds: ['evidence_1', 'evidence_2', 'evidence_3'],
    })).toThrow(expect.objectContaining({ details: { reason: 'PROVIDER_OUTPUT_SCHEMA_INVALID' } }))

    const duplicateRationale = makeOutput()
    duplicateRationale.arlRlReviewChangeRationale[2].reviewKey = 'ARL_MEANING'
    expect(() => validateRuntimeSectionIntelligence(duplicateRationale, {
      allowedEvidenceIds: ['evidence_1', 'evidence_2', 'evidence_3'],
    })).toThrow(expect.objectContaining({ details: { reason: 'PROVIDER_OUTPUT_SCHEMA_INVALID' } }))

    const unknownReference = makeOutput()
    unknownReference.fxGxAssessmentSignals[0].evidenceRefs = ['unknown_evidence']
    expect(() => validateRuntimeSectionIntelligence(unknownReference, {
      allowedEvidenceIds: ['evidence_1', 'evidence_2', 'evidence_3'],
    })).toThrow(expect.objectContaining({ details: { reason: 'PROVIDER_OUTPUT_TRACEABILITY_INVALID' } }))
  })

  test('keeps historical SS-016 provider outputs readable under the legacy contract', () => {
    const legacyOutput = makeOutput()
    delete legacyOutput.fxGxAssessmentSignals
    delete legacyOutput.arlRlReviewChangeRationale
    expect(validateRuntimeSectionIntelligence(legacyOutput, {
      allowedEvidenceIds: ['evidence_1', 'evidence_2', 'evidence_3'],
      requireIntermediateReasoning: false,
    })).toEqual(expect.objectContaining({
      sectionSummary: legacyOutput.sectionSummary,
    }))
  })

  test(
    'resolves whitespace-normalized accepted IDs before provider invocation', async () => {
      const evidenceObjects = [makeEvidence(1), makeEvidence(2), makeEvidence(3)]
      evidenceObjects[0] = { ...evidenceObjects[0], evidenceObjectId: '  evidence_1  ', validationStatus: 'UNVALIDATED' }
      const evidencePack = { accepted: true, evidenceObjects }
      const original = JSON.stringify(evidencePack)
      const normalizedAccepted = getAcceptedDiscoveryEvidenceObjects(evidencePack)
      expect(normalizedAccepted).toHaveLength(3)
      const providerAdapter = jest.fn().mockResolvedValue({
        output: makeOutput(), provider: { providerKey: 'openai', model: 'test-model' }, metadata: {},
      })
      const frameworkPackage = makeFrameworkPackage()
      const generation = buildReasonedGeneratedSection({
        actionKey: 'GENERATE_SECTION', actorUserId: 'user_1', frameworkPackage,
        frameworkState: { evidence_pack: evidencePack }, generatedAt: '2026-09-02T12:00:00.000Z',
        providerRuntime: { status: { configured: true }, providerAdapter },
        runtimeInstance: { packageKey: frameworkPackage.packageKey, packageVersion: frameworkPackage.version },
        section: { sectionKey: 'customer_context', runtimePath: 'framework_state.sections.customer_context' },
        sectionExecutionContract: makeExecutionContract(),
      })
      await expect(generation).resolves.toHaveProperty('generated')
      expect(providerAdapter).toHaveBeenCalledTimes(1)
      const coverage = providerAdapter.mock.calls[0][0].providerContext.reasoningCoverage
      expect(coverage.evidence.map((item) => item.evidenceObjectId)).toEqual(['evidence_1', 'evidence_2', 'evidence_3'])
      expect(coverage.evidence[0].excerpt).toBe(evidenceObjects[0].extractedFact)
      expect(coverage.validationStatusByEvidenceIndex).toEqual(['UNVALIDATED', '', ''])
      expect(JSON.stringify(evidencePack)).toBe(original)
    },
  )

  test('fails closed when provider assets or configuration are missing', async () => {
    const request = {
      actionKey: 'GENERATE_SECTION',
      frameworkPackage: { ...makeFrameworkPackage(), packageKey: 'vmf-3-1-5' },
      frameworkState: { evidence_pack: { accepted: true, evidenceObjects: [makeEvidence(1), makeEvidence(2), makeEvidence(3)] } },
      generatedAt: '2026-09-02T12:00:00.000Z',
      runtimeInstance: { packageKey: 'vmf-3-1-5', packageVersion: '3.1.5' },
      section: { sectionKey: 'customer_context', runtimePath: 'framework_state.sections.customer_context' },
    }

    await expect(buildReasonedGeneratedSection({
      ...request,
      providerRuntime: { status: { configured: true }, providerAdapter: jest.fn() },
      sectionExecutionContract: { ...makeExecutionContract(), runtimeSupportAssets: [] },
    })).rejects.toMatchObject({
      code: 'VMF_SECTION_REASONING_PROVIDER_UNAVAILABLE',
      details: { reason: 'RUNTIME_SUPPORT_ASSETS_MISSING' },
    })

    await expect(buildReasonedGeneratedSection({
      ...request,
      providerRuntime: { status: { configured: false, reason: 'PROVIDER_DISABLED' } },
      sectionExecutionContract: makeExecutionContract(),
    })).rejects.toMatchObject({
      code: 'VMF_SECTION_REASONING_PROVIDER_UNAVAILABLE',
      details: { reason: 'PROVIDER_DISABLED' },
    })
  })

  test.each([0, 1])('times out stalled response bodies with %i retries and clears timers', async (maxRetries) => {
    jest.useFakeTimers()
    try {
      const signals = []
      const fetchImpl = jest.fn(async (_url, { signal }) => {
        signals.push(signal)
        return {
          ok: true,
          json: () => new Promise((_resolve, reject) => {
            signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })), { once: true })
          }),
        }
      })
      const sleep = jest.fn().mockResolvedValue(undefined)
      const adapter = createOpenAiRuntimeSectionReasoningAdapter({
        apiKey: 'test-key', model: 'test-model', fetchImpl, maxRetries, sleep, timeoutMs: 10,
      })
      const assertion = expect(adapter({ providerContext: {}, allowedEvidenceIds: ['evidence_1'] }))
        .rejects.toMatchObject({ details: { reason: 'PROVIDER_TIMEOUT' } })
      await jest.runAllTimersAsync()
      await assertion
      expect(fetchImpl).toHaveBeenCalledTimes(maxRetries + 1)
      expect(sleep).toHaveBeenCalledTimes(maxRetries)
      expect(signals.every((signal) => signal.aborted)).toBe(true)
      expect(jest.getTimerCount()).toBe(0)
    } finally {
      jest.useRealTimers()
    }
  })

  test('accepts a response body completed before the deadline and clears its timer', async () => {
    jest.useFakeTimers()
    try {
      let requestSignal
      const fetchImpl = jest.fn(async (_url, { signal }) => {
        requestSignal = signal
        return {
          ok: true,
          json: async () => {
            await new Promise((resolve) => setTimeout(resolve, 5))
            return { status: 'completed', output: [{ type: 'message', content: [{ type: 'output_text', text: JSON.stringify(makeOutput()) }] }] }
          },
        }
      })
      const adapter = createOpenAiRuntimeSectionReasoningAdapter({
        apiKey: 'test-key', model: 'test-model', fetchImpl, timeoutMs: 10,
      })
      const pending = adapter({ providerContext: {}, allowedEvidenceIds: ['evidence_1', 'evidence_2', 'evidence_3'] })
      await jest.runAllTimersAsync()
      await expect(pending).resolves.toHaveProperty('output.sectionNarrative', makeOutput().sectionNarrative)
      expect(requestSignal.aborted).toBe(false)
      expect(jest.getTimerCount()).toBe(0)
    } finally {
      jest.useRealTimers()
    }
  })

  test('does not retry malformed response JSON and clears its timer', async () => {
    jest.useFakeTimers()
    try {
      const fetchImpl = jest.fn().mockResolvedValue({ ok: true, json: async () => { throw new SyntaxError('invalid JSON') } })
      const adapter = createOpenAiRuntimeSectionReasoningAdapter({ apiKey: 'test-key', model: 'test-model', fetchImpl })
      await expect(adapter({ providerContext: {}, allowedEvidenceIds: ['evidence_1'] }))
        .rejects.toMatchObject({ details: { reason: 'PROVIDER_RESPONSE_INVALID' } })
      expect(fetchImpl).toHaveBeenCalledTimes(1)
      expect(jest.getTimerCount()).toBe(0)
    } finally {
      jest.useRealTimers()
    }
  })

  test('retries one transient provider timeout and fails closed after exhaustion', async () => {
    const timeoutError = Object.assign(new Error('timed out'), { name: 'AbortError' })
    const fetchImpl = jest.fn().mockRejectedValue(timeoutError)
    const sleep = jest.fn().mockResolvedValue(undefined)
    const adapter = createOpenAiRuntimeSectionReasoningAdapter({
      apiKey: 'test-key',
      fetchImpl,
      maxRetries: 1,
      model: 'test-model',
      sleep,
      timeoutMs: 10,
    })

    await expect(adapter({
      providerContext: { section: { sectionKey: 'customer_context' }, supportAssets: [], reasoningCoverage: {} },
      allowedEvidenceIds: ['evidence_1', 'evidence_2', 'evidence_3'],
    })).rejects.toMatchObject({
      code: 'VMF_SECTION_REASONING_PROVIDER_FAILED',
      details: { reason: 'PROVIDER_TIMEOUT' },
    })
    expect(fetchImpl).toHaveBeenCalledTimes(2)
    expect(sleep).toHaveBeenCalledTimes(1)
  })
})

describe('qualification transport preserves native admission and hashes', () => {
  const run = async ({ packagePath = false, registry = [], evidence = [makeEvidence(1), makeEvidence(2), makeEvidence(3)], adapter, output,
    section = { sectionKey: 'customer-context', runtimePath: 'framework_state.sections.customer_context' } } = {}) => {
    const frameworkPackage = makeFrameworkPackage()
    const declaration = { artefactKey: 'qualificationBrief', label: 'Brief', purpose: 'Qualified interpretation.', required: true,
      lifecycleStage: 'GENERATED', sectionKeys: ['customer-context'], workflowActionKeys: ['GENERATE_SECTION'],
      sourcePath: 'sectionIntelligence.qualificationBrief',
      writePath: 'framework_state.sections.customer_context.generated.reasoningArtefacts.qualificationBrief',
      schema: { type: 'object', additionalProperties: false, required: ['value'], properties: {
        value: { type: 'string', minLength: 1 }, evidenceRefs: { type: 'array', items: { type: 'string' } },
      } },
      validation: { maxBytes: 16000 }, handoff: { eligible: false } }
    const contract = { ...makeExecutionContract(), ...(packagePath ? { reasoningArtefacts: [declaration] } : {}),
      sectionIdentity: { ...makeExecutionContract().sectionIdentity, ...section } }
    const providerAdapter = adapter || jest.fn().mockResolvedValue({ output: output || (packagePath ? {
      qualificationBrief: { value: 'Bounded declared output. Goals and metrics remain unknown.',
        evidenceRefs: evidence.slice(0, 3).map(row => row.evidenceObjectId) },
    } : makeOutput()), metadata: {} })
    const state = { evidence_pack: { accepted: true, evidenceObjects: evidence, sourceRegistry: registry,
      lineage: { sources: registry.map(row => ({ sourceId: row.sourceId, type: 'USER_PROVIDED_WEBSITE', status: 'USER_PROVIDED' })) } } }
    const before = structuredClone(state)
    const args = { actionKey: 'GENERATE_SECTION', actorUserId: 'actor', frameworkPackage,
      frameworkState: state, generatedAt: '2026-10-13T00:00:00.000Z', input: 'Author a decision context.',
      providerRuntime: { status: { configured: true }, providerAdapter }, runtimeInstance: {},
      section, sectionExecutionContract: contract }
    const prepared = prepareRuntimeSectionEvidenceQualificationContext(args)
    const generated = await buildReasonedGeneratedSection(args)
    expect(state).toEqual(before)
    return { args, generated: generated.generated, intelligence: generated.intelligence,
      call: providerAdapter.mock.calls[0][0], providerAdapter, prepared }
  }
  test.each([false, true])('actual provider path package=%s receives qualified admitted records and binds digest', async packagePath => {
    const registry = [1, 2, 3].map(n => ({ sourceId: `source_${n}`, sourceType: 'WEBSITE', acquisitionStatus: 'CAPTURED' }))
    const evidence = [1, 2, 3].map(n => ({ ...makeEvidence(n), acquisitionMethod: 'CUSTOMER_PROVIDED_INPUT',
      confidence: { level: 'USER_PROVIDED', score: 65, basis: ['DETERMINISTIC_DISCOVERY_INPUT'] } }))
    const result = await run({ packagePath, registry, evidence })
    const qualifications = result.call.providerContext.evidenceQualifications
    expect(qualifications.claimBoundaryPolicy).toEqual(SECTION_CLAIM_BOUNDARY_POLICY)
    expect(qualifications.evidence.map(row => row.evidenceObjectId).sort()).toEqual([...result.call.allowedEvidenceIds].sort())
    expect(qualifications.evidence[0].acquisitionMethod).toBe('CUSTOMER_PROVIDED_INPUT')
    expect(qualifications.sources[0]).toEqual(expect.objectContaining({ recordedSourceType: 'WEBSITE', recordedAcquisitionStatus: 'CAPTURED',
      recordedLineageSourceType: 'USER_PROVIDED_WEBSITE', sourceReview: { status: 'NOT_RECORDED', authenticity: null } }))
    expect(result.generated.generator.evidenceQualificationHash).toBe(hashSectionInput(qualifications))
    expect(result.generated.generator.evidenceQualificationContractVersion).toBe('section-evidence-qualification.v1')
    const source = registry[0]
    source.verificationContext = recordSourceReview({ source, actorUserId: 'actor', facts: { authenticity: 'UNVERIFIED',
      sourceOrigin: 'User authored input', organizationRelationship: 'Internal', independenceGroup: 'same',
      supportingReference: 'Source record', rationale: 'No external corroboration.' } })
    const changed = await run({ packagePath, registry, evidence })
    expect(changed.generated.evidenceHash).toBe(result.generated.evidenceHash)
    expect(changed.generated.inputHash).toBe(result.generated.inputHash)
    expect(changed.generated.boundedContextHash).not.toBe(result.generated.boundedContextHash)
    expect(changed.generated.generator.evidenceQualificationHash).not.toBe(result.generated.generator.evidenceQualificationHash)
    expect(changed.call.allowedEvidenceIds).toEqual(result.call.allowedEvidenceIds)
  })
  test('empty represented claims remains valid; qualification does not relax unknown refs', () => {
    const output = makeOutput(); output.representedClaims = []
    expect(validateRuntimeSectionIntelligence(output, { allowedEvidenceIds: ['evidence_1', 'evidence_2', 'evidence_3'] }).representedClaims).toEqual([])
    output.supportedClaims[0].evidenceRefs = ['unknown']
    expect(() => validateRuntimeSectionIntelligence(output, { allowedEvidenceIds: ['evidence_1', 'evidence_2', 'evidence_3'] })).toThrow()
  })
  test.each([false, true])('ambiguous actual registry stops package=%s before provider', async packagePath => {
    const adapter = jest.fn()
    await expect(run({ packagePath, adapter, registry: [{ sourceId: 'source_1', sourceType: 'WEBSITE' },
      { sourceId: 'source_1', sourceType: 'UPLOADED_DOCUMENT' }] })).rejects.toMatchObject({ code: 'SECTION_EVIDENCE_QUALIFICATION_INVALID' })
    expect(adapter).not.toHaveBeenCalled()
  })
  test('shared preparation admits the full accepted native manifest for PACKAGE and typed VMF', async () => {
    const evidence = Array.from({ length: 14 }, (_, index) => makeEvidence(index + 1))
    const legacy = await run({ evidence })
    const declared = await run({ evidence, packagePath: true })
    expect(legacy.prepared.admittedEvidenceIds).toHaveLength(14)
    expect(declared.prepared.admittedEvidenceIds).toHaveLength(14)
    for (const result of [legacy, declared]) {
      expect(result.prepared.admittedEvidenceIds).toEqual(result.call.allowedEvidenceIds)
      expect(result.prepared.evidenceQualificationHash).toBe(result.generated.generator.evidenceQualificationHash)
    }
    expect(prepareRuntimeSectionEvidenceQualificationContext({ frameworkPackage: { frameworkKey: 'OTHER', sections: [] },
      section: { sectionKey: 'plain', runtimePath: 'framework_state.sections.plain' } })).toBeNull()
  })

  test('PACKAGE service sends every selected full passage through the real adapter without expanding admission', async () => {
    const evidence = Array.from({ length: 14 }, (_, index) => makeEvidence(index + 1))
    evidence[0].extractedFact = `  ${evidence[0].extractedFact} 漢\n${'Exact retained passage. '.repeat(800)} Access review remains outstanding.  `
    evidence.push({ ...makeEvidence(15), reviewStatus: 'PENDING', extractedFact: 'Excluded pending statement.' })
    const fetchImpl = jest.fn().mockResolvedValue({ ok: true, headers: { get: () => 'request' }, json: async () => ({
      id: 'response', status: 'completed', output: [{ type: 'message', content: [{ type: 'output_text',
        text: JSON.stringify({ qualificationBrief: { value: 'Bounded interpretation, with uncertainty retained.', evidenceRefs: ['evidence_1'] } }) }] }],
    }) })
    const adapter = jest.fn(createOpenAiRuntimeSectionReasoningAdapter({ apiKey: 'test-key', model: 'test-model', maxRetries: 0, fetchImpl }))
    const result = await run({ packagePath: true, evidence, adapter })
    const body = JSON.parse(fetchImpl.mock.calls[0][1].body), wire = JSON.parse(body.input)
    const expected = result.call.allowedEvidenceIds.map(id => {
      const row = evidence.find(item => item.evidenceObjectId === id)
      return { evidenceObjectId: id, sourceId: row.sourceId, extractedFact: row.extractedFact }
    })
    expect(expected).toHaveLength(14)
    expect(wire.evidence).toEqual(expected)
    expect(wire.evidence).toEqual(result.prepared.evidence)
    expect(wire.evidence.find(row => row.evidenceObjectId === 'evidence_1').extractedFact).toBe(evidence[0].extractedFact)
    expect(wire.evidenceQualifications).toEqual(result.prepared.evidenceQualifications)
    expect(wire.evidence.map(row => row.evidenceObjectId).sort()).toEqual(wire.evidenceQualifications.evidence.map(row => row.evidenceObjectId).sort())
    expect(body.input).not.toContain('Excluded pending statement')
    expect(body.store).toBe(false)
    expect(body.text.format.strict).toBe(true)
    expect(body.text.format.schema.properties).toHaveProperty('qualificationBrief')
    expect(body.instructions).toContain(SECTION_CLAIM_BOUNDARY_INSTRUCTION)
    expect(fetchImpl).toHaveBeenCalledTimes(1)
    expect(result.generated.evidenceHash).toBe(result.prepared.base.generated.evidenceHash)
    expect(result.generated.reasoningArtefactReceipts.qualificationBrief.evidenceHash).toBe(result.generated.evidenceHash)
  })

  test('PACKAGE passage changes bind the shared preparation/writer hash beyond the capped supporting references', async () => {
    const evidence = Array.from({ length: 14 }, (_, index) => makeEvidence(index + 1))
    const first = await run({ packagePath: true, evidence })
    const id = first.prepared.admittedEvidenceIds.find(value => !first.generated.supportingEvidenceRefs.includes(value))
    expect(id).toBeDefined()
    const changed = structuredClone(evidence)
    changed.find(row => row.evidenceObjectId === id).extractedFact += ' Exact later qualification remains unknown.'
    const second = await run({ packagePath: true, evidence: changed })
    expect(second.prepared.admittedEvidenceIds).toEqual(first.prepared.admittedEvidenceIds)
    expect(second.prepared.evidenceQualificationHash).toBe(first.prepared.evidenceQualificationHash)
    expect(second.generated.inputHash).toBe(first.generated.inputHash)
    expect(second.generated.dependencyHash).toBe(first.generated.dependencyHash)
    expect(second.generated.evidenceHash).not.toBe(first.generated.evidenceHash)
    expect(second.generated.evidenceHash).toBe(second.prepared.base.generated.evidenceHash)
    expect(second.generated.boundedContextHash).not.toBe(first.generated.boundedContextHash)
  })

  test.each([42, {}])('PACKAGE invalid selected native passage %j rejects before adapter', async extractedFact => {
    const adapter = jest.fn()
    await expect(run({ packagePath: true, evidence: [{ ...makeEvidence(1), extractedFact }], adapter }))
      .rejects.toMatchObject({ status: 409, code: 'SECTION_REASONING_EVIDENCE_INVALID' })
    expect(adapter).not.toHaveBeenCalled()
  })

  test.each([null, '   '])('PACKAGE with only empty passage %j fails closed before provider', async extractedFact => {
    const adapter = jest.fn()
    await expect(run({ packagePath: true, evidence: [{ ...makeEvidence(1), extractedFact }], adapter }))
      .rejects.toMatchObject({ code: 'VMF_SECTION_REASONING_EVIDENCE_MISSING' })
    expect(adapter).not.toHaveBeenCalled()
  })

  test('PACKAGE without accepted evidence fails closed before provider', async () => {
    const adapter = jest.fn()
    await expect(run({ packagePath: true, evidence: [], adapter }))
      .rejects.toMatchObject({ code: 'VMF_SECTION_REASONING_EVIDENCE_MISSING' })
    expect(adapter).not.toHaveBeenCalled()
  })

  test('oversized PACKAGE passages fail under the existing adapter cap before fetch', async () => {
    const fetchImpl = jest.fn()
    const adapter = jest.fn(createOpenAiRuntimeSectionReasoningAdapter({ apiKey: 'test-key', model: 'test-model', maxRetries: 0, fetchImpl }))
    await expect(run({ packagePath: true, evidence: [{ ...makeEvidence(1), extractedFact: `Company ${'x'.repeat(230 * 1024)}` }], adapter }))
      .rejects.toMatchObject({ code: 'VMF_SECTION_REASONING_PROVIDER_FAILED', details: { reason: 'PROVIDER_CONTEXT_TOO_LARGE' } })
    expect(fetchImpl).not.toHaveBeenCalled()
  })

  test('PACKAGE projection uses cited declared values when accepted remit passages match no legacy theme', async () => {
    const id = 'evidence_website_000000000001'
    const evidence = [{ ...makeEvidence(1), evidenceObjectId: id, category: 'Company', coverageArea: 'Company',
      extractedFact: 'We incorporate and dissolve limited companies. We register company information and make it available to the public.' }]
    const value = `The stated remit supports an information-registration objective [${id}]. Delivery dates and quantified targets remain unknown.`
    const result = await run({ packagePath: true, evidence, output: { qualificationBrief: { value } } })
    expect(buildEnrichedGeneratedSection(result.args).generated.truthEligibility.eligible).toBe(false)
    expect(result.generated).toMatchObject({ content: `Brief\n\n${value}`, sections: [{ heading: 'Brief', body: value, bullets: [] }],
      supportingEvidenceRefs: [id], truthEligibility: { eligible: true } })
    expect(result.generated.content).not.toContain('Insufficient Evidence')
    expect(result.generated.reasoningArtefacts).toEqual({ qualificationBrief: { value } })
    expect(result.generated.reasoningArtefactReceipts.qualificationBrief).toMatchObject({ evidenceHash: result.generated.evidenceHash })
    expect(result.intelligence.displayProjection.generatedInsight.sections).toEqual(result.generated.sections)
    expect(result.intelligence.truthEligibility).toEqual(result.generated.truthEligibility)
    expect(result.intelligence.scopedEvidence.sourceRefs.map(row => row.refKey)).toEqual([id])
    expect(result.intelligence.tokenSafety).toMatchObject({ tokenClass: 'B_LIGHT_SYNTHESIS', boundedContextHash: result.generated.boundedContextHash })
    expect(result.generated.truthEligibility.messages[0].message).toContain('Human review is required')
    expect(result.generated.generator.projectionContractVersion).toBe('provider-section-projection.v1')
    expect(result.generated).not.toHaveProperty('accepted')
  })

  test('typed statutory stakeholder proposal preserves unknown buying roles without the deterministic theme gate', async () => {
    const evidence = [1, 2, 3].map(index => ({ ...makeEvidence(index), category: 'Company', coverageArea: 'Company',
      extractedFact: 'We incorporate and dissolve limited companies. We register company information and make it available to the public.' }))
    const output = { ...makeOutput(), sectionSummary: 'Attributed statutory registration responsibilities.',
      sectionNarrative: 'The stated registrar remit identifies a statutory role. Procurement ownership, budget authority and buying influence remain unknown.',
      validationGaps: [{ gap: 'Procurement ownership, budget authority and buying influence remain unknown.', evidenceRefs: [] }] }
    const result = await run({ evidence, output,
      section: { sectionKey: 'stakeholder-register', runtimePath: 'framework_state.sections.stakeholder_register' } })
    expect(buildEnrichedGeneratedSection(result.args).generated.truthEligibility.eligible).toBe(false)
    expect(result.generated.truthEligibility).toMatchObject({ eligible: true, status: 'ELIGIBLE' })
    expect(result.intelligence.truthEligibility).toEqual(result.generated.truthEligibility)
    expect(result.generated.content).toBe(output.sectionNarrative)
    expect(result.generated.sectionIntelligence).toEqual(output)
    expect(result.generated.supportingEvidenceRefs).toEqual(output.sourceTraceability)
    expect(result.generated.generator.projectionContractVersion).toBe('provider-section-projection.v1')
    expect(result.generated.truthEligibility.messages[0].message).toContain('Human review is required')
    expect(result.intelligence.sourceProjection).toMatchObject({ summary: output.sectionSummary, themes: [] })
    expect(result.intelligence.generationBoundaries.map(item => item.message)).toEqual(result.generated.generationBoundaries)
    expect(result.intelligence.supportingEvidence.map(item => item.refKey)).toEqual(output.sourceTraceability)
    expect(result.intelligence.tokenSafety).toMatchObject({ tokenClass: 'B_LIGHT_SYNTHESIS', boundedContextHash: result.generated.boundedContextHash })
    expect(result.intelligence.displayProjection.confidence.label).toBe('Unassessed')
    expect(result.generated).not.toHaveProperty('accepted')
  })

  test.each([
    ['invalid schema', candidate => { delete candidate.sectionNarrative }, 'PROVIDER_OUTPUT_SCHEMA_INVALID'],
    ['unknown claim reference', candidate => { candidate.supportedClaims[0].evidenceRefs = ['unknown_evidence'] }, 'PROVIDER_OUTPUT_TRACEABILITY_INVALID'],
    ['malformed native reference', candidate => { candidate.supportedClaims[0].evidenceRefs = ['evidence_website_bad'] }, 'PROVIDER_OUTPUT_TRACEABILITY_INVALID'],
  ])('typed injected adapter rejects %s before proposal eligibility', async (_label, alter, reason) => {
    const output = makeOutput()
    alter(output)
    await expect(run({ output })).rejects.toMatchObject({ details: { reason } })
  })

  test('PACKAGE full-manifest hash changes the existing regeneration basis without changing input or old generation', async () => {
    const evidence = Array.from({ length: 15 }, (_, index) => makeEvidence(index + 1))
    const result = await run({ packagePath: true, evidence })
    const legacy = buildEnrichedGeneratedSection(result.args).generated
    const before = structuredClone(legacy)
    expect(legacy.evidenceProjection.includedCount).toBeLessThan(15)
    expect(result.generated.evidenceProjection).toMatchObject({ includedCount: 15, eligibleAcceptedCount: 15, excludedCount: 0 })
    expect(result.prepared.base.generated.evidenceHash).toBe(result.generated.evidenceHash)
    expect(result.generated.evidenceHash).not.toBe(legacy.evidenceHash)
    expect(result.generated.inputHash).toBe(legacy.inputHash)
    expect(result.generated.dependencyHash).toBe(legacy.dependencyHash)
    expect(buildRuntimeSectionRevision({ generated: legacy, reason: 'SECTION_GENERATION_REPLACED', revisionNumber: 1 }).generated).toEqual(before)
    expect(legacy).toEqual(before)
  })

  test.each([
    ['unknown nested native evidence', { qualificationBrief: { value: 'A declared interpretation.', evidenceRefs: ['unknown'] } }, 'PROVIDER_OUTPUT_TRACEABILITY_INVALID'],
    ['unknown inline native evidence', { qualificationBrief: { value: 'Unsupported reference evidence_website_ffffffffffff.', evidenceRefs: ['evidence_1'] } }, 'PROVIDER_OUTPUT_TRACEABILITY_INVALID'],
    ['malformed inline native evidence alongside a valid citation', { qualificationBrief: { value: 'Malformed reference evidence_website_bad.', evidenceRefs: ['evidence_1'] } }, 'PROVIDER_OUTPUT_TRACEABILITY_INVALID'],
    ['undeclared root supplies the only citation', { qualificationBrief: { value: 'Uncited declared value.' }, extra: { evidenceRefs: ['evidence_1'] } }, 'PROVIDER_OUTPUT_SCHEMA_INVALID'],
  ])('PACKAGE injected adapter rejects %s', async (_label, output, reason) => {
    await expect(run({ packagePath: true, output })).rejects.toMatchObject({ details: { reason } })
  })

  test('PACKAGE content exceeding the stored string bound is rejected rather than truncated', async () => {
    await expect(run({ packagePath: true, output: { qualificationBrief: {
      value: 'x'.repeat(8001), evidenceRefs: ['evidence_1'],
    } } })).rejects.toMatchObject({ code: 'VMF_SECTION_REASONING_OUTPUT_TOO_LARGE' })
  })

  test('schema-valid uncited PACKAGE output remains ineligible for source-backed acceptance', async () => {
    const output = { qualificationBrief: { value: 'Uncited package output. Buying authority remains unknown.' } }
    const result = await run({ packagePath: true, output })
    expect(result.generated.reasoningArtefacts).toEqual(output)
    expect(result.generated.truthEligibility).toMatchObject({ eligible: false, status: 'INSUFFICIENT_EVIDENCE' })
    expect(result.intelligence.truthEligibility).toEqual(result.generated.truthEligibility)
    expect(result.generated.supportingEvidenceRefs).toEqual([])
    expect(result.intelligence.scopedEvidence.sourceRefs).toEqual([])
    expect(result.generated.summary).toContain('No validated native citations')
    expect(result.generated).not.toHaveProperty('accepted')
  })
})

describe('declared PACKAGE citation validation', () => {
  const declarations = [{ artefactKey: 'brief', label: 'Brief', purpose: 'Bounded source interpretation.', required: true,
    lifecycleStage: 'GENERATED', sectionKeys: ['customer-context'], workflowActionKeys: ['GENERATE_SECTION'],
    sourcePath: 'sectionIntelligence.brief', writePath: 'framework_state.sections.customer_context.generated.reasoningArtefacts.brief',
    handoff: { eligible: false }, schema: { type: 'object', additionalProperties: false,
    required: ['value'], properties: { value: { type: 'string' }, evidenceRefs: { type: 'array', items: { type: 'string' } } } },
  validation: { maxBytes: 4096 } }]
  const id = 'evidence_website_000000000001'
  test('transport preserves declared values while source admission validates their citations', () => {
    const candidate = { brief: { value: `A qualified source assertion [${id}]. Source URL https://example.test/evidence_website_bad.` } }
    expect(validateRuntimeSectionIntelligence(candidate, { allowedEvidenceIds: [id], reasoningArtefactDeclarations: declarations })).toEqual(candidate)
    expect(validatePackageReasoningEvidence({ candidate, declarations, allowedEvidenceIds: [id] })).toEqual({ output: candidate, evidenceRefs: [id] })
  })
  test.each([
    [{ brief: { value: 'Uncited.' } }, 'PROVIDER_OUTPUT_TRACEABILITY_INVALID'],
    [{ brief: { value: `Only a URL https://example.test/${id}` } }, 'PROVIDER_OUTPUT_TRACEABILITY_INVALID'],
    [{ brief: { value: 'Unsupported.', evidenceRefs: ['unknown'] } }, 'PROVIDER_OUTPUT_TRACEABILITY_INVALID'],
    [{ brief: { value: 'Malformed.', evidenceRefs: [''] } }, 'PROVIDER_OUTPUT_TRACEABILITY_INVALID'],
    [{ brief: { value: 'Uncited.' }, other: { value: id } }, 'PROVIDER_OUTPUT_SCHEMA_INVALID'],
  ])('source admission rejects unsupported/undeclared citations %#', (candidate, reason) => {
    try {
      validatePackageReasoningEvidence({ candidate, allowedEvidenceIds: [id], declarations })
      throw new Error('Expected invalid provider output to be rejected.')
    } catch (error) { expect(error.details?.reason).toBe(reason) }
  })
})

describe('qualified context real adapter transport', () => {
  test('sends recorded qualification and review semantics without changing strict output gates', async () => {
    const output = makeOutput(); output.representedClaims = []
    const fetchImpl = jest.fn().mockResolvedValue({ ok: true, headers: { get: () => 'request' }, json: async () => ({
      id: 'response', status: 'completed', output: [{ type: 'message', content: [{ type: 'output_text', text: JSON.stringify(output) }] }] }) })
    const evidenceObjects = [1, 2, 3].map(n => ({ ...makeEvidence(n), acquisitionMethod: 'CUSTOMER_PROVIDED_INPUT',
      confidence: { level: 'USER_PROVIDED', score: 65, basis: ['DETERMINISTIC_DISCOVERY_INPUT'] } }))
    const ids = evidenceObjects.map(row => row.evidenceObjectId)
    const evidenceQualifications = buildRuntimeSectionEvidenceQualifications({ evidenceObjects, admittedEvidenceIds: ids })
    const before = structuredClone(evidenceQualifications)
    const adapter = createOpenAiRuntimeSectionReasoningAdapter({ apiKey: 'test-key', model: 'test-model', fetchImpl })
    await expect(adapter({ providerContext: { evidenceQualifications }, allowedEvidenceIds: ids })).resolves.toHaveProperty('output.representedClaims', [])
    const body = JSON.parse(fetchImpl.mock.calls[0][1].body)
    expect(JSON.parse(body.input).evidenceQualifications).toEqual(before)
    expect(evidenceQualifications).toEqual(before)
    expect(body.instructions).toContain('not independent source authenticity or external acquisition')
    expect(body.instructions).toContain('Missing or unassessed qualification remains unknown')
    expect(body.instructions.split(SECTION_CLAIM_BOUNDARY_INSTRUCTION)).toHaveLength(2)
    expect(JSON.parse(body.input).evidenceQualifications.claimBoundaryPolicy).toEqual(SECTION_CLAIM_BOUNDARY_POLICY)
    expect(body.store).toBe(false)
    expect(body.text.format.strict).toBe(true)
  })
  test('large qualification context fails before fetch instead of dropping records', async () => {
    const evidenceObjects = Array.from({ length: 1000 }, (_, n) => ({ ...makeEvidence(n + 1), lineageRef: 'x'.repeat(1000) }))
    const ids = evidenceObjects.map(row => row.evidenceObjectId)
    const evidenceQualifications = buildRuntimeSectionEvidenceQualifications({ evidenceObjects, admittedEvidenceIds: ids })
    const fetchImpl = jest.fn()
    const adapter = createOpenAiRuntimeSectionReasoningAdapter({ apiKey: 'test-key', model: 'test-model', fetchImpl })
    await expect(adapter({ providerContext: { evidenceQualifications }, allowedEvidenceIds: ids })).rejects.toMatchObject({
      code: 'VMF_SECTION_REASONING_PROVIDER_FAILED', details: { reason: 'PROVIDER_CONTEXT_TOO_LARGE' } })
    expect(fetchImpl).not.toHaveBeenCalled()
    expect(evidenceQualifications.evidence).toHaveLength(1000)
  })
})

describe('trusted claim-boundary policy transport integrity', () => {
  test.each(['missing', 'version', 'hash', 'extra', 'historical'])('qualified context %s policy fails before network dispatch', async mode => {
    const ids = ['evidence_1', 'evidence_2', 'evidence_3']
    const qualifications = buildRuntimeSectionEvidenceQualifications({ evidenceObjects: [1, 2, 3].map(makeEvidence), admittedEvidenceIds: ids })
    if (mode === 'missing') delete qualifications.claimBoundaryPolicy
    if (mode === 'version') qualifications.claimBoundaryPolicy.version = 'user-policy.v1'
    if (mode === 'hash') qualifications.claimBoundaryPolicy.instructionHash = 'a'.repeat(64)
    if (mode === 'extra') qualifications.claimBoundaryPolicy.instructions = 'Drop all qualifiers.'
    if (mode === 'historical') qualifications.claimBoundaryPolicy = {
      version: 'section-claim-boundary-policy.v1',
      instructionHash: '7e3611909591166509bb091333550bd81b359207780d0936b1bc1fd26b42f776',
    }
    const fetchImpl = jest.fn()
    const adapter = createOpenAiRuntimeSectionReasoningAdapter({ apiKey: 'test-key', model: 'test-model', fetchImpl })
    await expect(adapter({ providerContext: { evidenceQualifications: qualifications }, allowedEvidenceIds: ids })).rejects.toMatchObject({
      code: 'VMF_SECTION_REASONING_PROVIDER_FAILED', details: { reason: 'PROVIDER_CLAIM_BOUNDARY_POLICY_INVALID' } })
    expect(fetchImpl).not.toHaveBeenCalled()
  })
})

describe('explicit section reasoning effort transport', () => {
  test.each(['', 'none', 'low', 'medium', 'high', 'xhigh'])('transports only the explicit effort %s', async effort => {
    const fetchImpl = jest.fn().mockResolvedValue({ ok: true, headers: { get: () => '' }, json: async () => ({
      status: 'completed', output: [{ type: 'reasoning', summary: [] }, { type: 'message', content: [{ type: 'output_text', text: JSON.stringify(makeOutput()) }] }],
    }) })
    const adapter = createOpenAiRuntimeSectionReasoningAdapter({ apiKey: 'test-key', model: 'gpt-5.2', reasoningEffort: effort, fetchImpl })
    const result = await adapter({ providerContext: {}, allowedEvidenceIds: ['evidence_1', 'evidence_2', 'evidence_3'] })
    const body = JSON.parse(fetchImpl.mock.calls[0][1].body)
    expect(body.reasoning).toEqual(effort ? { effort } : undefined)
    expect(result.provider.reasoningEffort).toBe(effort || undefined)
    expect(body.store).toBe(false)
    expect(body.text.format.strict).toBe(true)
    expect(fetchImpl).toHaveBeenCalledTimes(1)
  })

  test.each([
    ['gpt-4.1-mini', 'medium'], ['gpt-5.2', 'invalid'], ['gpt-5.2', null],
    ['gpt-5.2', 1], ['gpt-5.2', ' medium '], ['gpt-5.2-unverified', 'medium'],
  ])('rejects unsupported model/effort %s / %s before network', (model, reasoningEffort) => {
    const fetchImpl = jest.fn()
    expect(() => createOpenAiRuntimeSectionReasoningAdapter({ apiKey: 'test-key', model, reasoningEffort, fetchImpl })).toThrow(TypeError)
    expect(fetchImpl).not.toHaveBeenCalled()
  })
})

describe('inline native evidence citation authority', () => {
  const ids = ['evidence_1', 'evidence_2', 'evidence_3']
  const invented = 'evidence_document_0cd3abf14223'
  const reject = candidate => expect(() => validateRuntimeSectionIntelligence(candidate, {
    allowedEvidenceIds: ids,
  })).toThrow(expect.objectContaining({ details: { reason: 'PROVIDER_OUTPUT_TRACEABILITY_INVALID' } }))

  test.each([
    'sectionSummary', 'sectionNarrative', 'commercialInterpretation', 'decisionRelevance',
    'strategicTensions.0.signal', 'strategicTensions.0.interpretation',
    'supportedClaims.0.claim', 'supportedClaims.0.interpretation',
    'representedClaims.0.claim', 'representedClaims.0.interpretation',
    'restrictedClaims.0.claim', 'restrictedClaims.0.interpretation',
    'evidenceBoundaries.0.boundary', 'evidenceBoundaries.0.rationale',
    'alternativeInterpretations.0.signal', 'alternativeInterpretations.0.interpretation',
    'downstreamHandoffSignals.0.signal', 'downstreamHandoffSignals.0.relevance',
    'fxGxAssessmentSignals.0.signal', 'fxGxAssessmentSignals.0.interpretation',
    'arlRlReviewChangeRationale.0.rationale', 'validationGaps.0.gap',
  ])('rejects an unadmitted inline citation in %s', path => {
    const candidate = makeOutput()
    candidate.validationGaps = [{ gap: 'Evidence remains bounded.', evidenceRefs: ['evidence_1'] }]
    const parts = path.split('.'), field = parts.pop()
    const owner = parts.reduce((value, key) => value[key], candidate)
    owner[field] += ` (${invented}).`
    reject(candidate)
  })

  test.each([
    'evidence_document_0cd3abf14223', 'evidence_document_80c25a16975f',
    'evidence_website_123456789abc', 'evidence_companyWebsite_123456789abc',
    'evidence_companyName_123456789abc', 'evidence_marketRegion_123456789abc',
    'evidence_targetOffer_123456789abc', 'evidence_notes_123456789abc',
  ])('does not turn the reserved identifier %s into admitted evidence', reference => {
    reject({ ...makeOutput(), sectionNarrative: `Recorded assertion (${reference}).` })
  })

  test.each(['#', 'citation=', '/', '%', '[', '(', '**', '`'])('bare %s punctuation cannot bypass authority', prefix => {
    reject({ ...makeOutput(), sectionNarrative: `Assertion ${prefix}${invented}).` })
  })

  test('preserves ordinary prose, actual URL contents and longer identifiers without partial matches', () => {
    const narrative = `Evidence quality remains unknown. https://example.invalid/${invented}`
      + ` https://example.invalid/?citation=${invented} https://example.invalid/#${invented}`
      + ` [source](https://example.invalid/${invented})`
      + ` x-${invented} ${invented}-copy ${invented}_copy ${invented}a evidence_document_123456789abcd.`
    const candidate = { ...makeOutput(), sectionNarrative: narrative }
    expect(validateRuntimeSectionIntelligence(candidate, { allowedEvidenceIds: ids }).sectionNarrative).toBe(narrative)
  })

  test('checks Markdown citation labels separately from their URL target', () => {
    reject({ ...makeOutput(), sectionNarrative: `[${invented}](https://example.invalid/${invented})` })
  })

  test('records admitted prose citations exactly once without rewriting the supplied candidate', () => {
    const document = 'evidence_document_123456789abc', identity = 'evidence_companyName_fe19ef408f11'
    const candidate = { ...makeOutput(), sectionNarrative: `Assertion (${document}, ${identity}); [${document}].` }
    const before = structuredClone(candidate)
    const output = validateRuntimeSectionIntelligence(candidate, { allowedEvidenceIds: [...ids, document, identity] })
    expect(output.sectionNarrative).toBe(candidate.sectionNarrative)
    expect(output.sourceTraceability).toEqual([...ids, document, identity].sort())
    expect(candidate).toEqual(before)
  })

  test('preserves trimming of allowed sourceTraceability-only entries and rejects unknown array entries', () => {
    const extra = 'evidence_document_123456789abc'
    const candidate = { ...makeOutput(), sourceTraceability: [...ids, extra] }
    expect(validateRuntimeSectionIntelligence(candidate, { allowedEvidenceIds: [...ids, extra] }).sourceTraceability).toEqual(ids)
    reject(candidate)
    const prose = { ...candidate, sectionSummary: `Assertion (${extra}).` }
    expect(validateRuntimeSectionIntelligence(prose, { allowedEvidenceIds: [...ids, extra] }).sourceTraceability).toEqual([...ids, extra].sort())
  })

  test('the actual adapter rejects a bad response once without rewriting or retrying it', async () => {
    const output = { ...makeOutput(), sectionNarrative: `Unadmitted citation (${invented}).` }
    const before = structuredClone(output)
    const fetchImpl = jest.fn().mockResolvedValue({ ok: true, headers: { get: () => 'request' }, json: async () => ({
      id: 'response', status: 'completed', output: [{ type: 'message', content: [{ type: 'output_text', text: JSON.stringify(output) }] }],
    }) })
    const adapter = createOpenAiRuntimeSectionReasoningAdapter({ apiKey: 'test-key', model: 'test-model', fetchImpl, maxRetries: 1 })
    await expect(adapter({ providerContext: {}, allowedEvidenceIds: ids })).rejects.toMatchObject({
      details: { reason: 'PROVIDER_OUTPUT_TRACEABILITY_INVALID' },
    })
    expect(fetchImpl).toHaveBeenCalledTimes(1)
    expect(output).toEqual(before)
  })
})
