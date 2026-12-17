export const makeOutput = () => ({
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

export const makeEvidence = (index) => ({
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

export const makeFrameworkPackage = (version = '3.1.5') => ({
  frameworkKey: 'VMF',
  packageKey: 'standard-package-value-mapping-framework-3-1-5-runtime-knowledge-model',
  version,
  sections: guidedSections,
})

export const makeExecutionContract = () => ({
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
