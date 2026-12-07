import { describe, expect, jest, test } from '@jest/globals'
import { AuditLog, FrameworkPackage } from '../models/index.js'
import {
  __testables as repositoryTestables,
  RUNTIME_STATE_V2_MAX_SERIALIZED_READ_BYTES,
} from '../services/runtimeStateRepository.js'

import {
  FRAMEWORK_OUTCOME_CLAIM_TYPES,
  FRAMEWORK_OUTCOME_HANDOFF_BLOCKER_CODES,
  FRAMEWORK_OUTCOME_HANDOFF_STATUSES,
  FRAMEWORK_OUTCOME_HANDOFF_BOUNDED_READ_POLICY,
  FRAMEWORK_OUTCOME_HANDOFF_EVIDENCE_REFERENCE_PREVIEW_LIMIT,
  FRAMEWORK_OUTCOME_HANDOFF_V2_PARITY_CONTRACT_VERSION,
  buildFrameworkOutcomeHandoffV2ParityDigest,
  buildFrameworkOutcomeStudioHandoff,
  buildOutcomePlanningRuntimeEvidence,
  checkFrameworkOutcomeStudioHandoffCurrentness,
  evaluateFrameworkOutcomeClaimBoundary,
  resolveFrameworkOutcomeStudioHandoff,
  validateFrameworkOutcomeStudioHandoff,
} from '../services/outcomeFrameworkHandoffService.js'

const projectHandoffSection = (section) => {
  const include = (value, paths) => {
    if (paths.some((path) => path.length === 0)) return value
    if (Array.isArray(value)) return value.map((entry) => include(entry, paths))
    if (value === null || typeof value !== 'object') return value
    return Object.fromEntries(Object.entries(value).flatMap(([key, child]) => {
      const childPaths = paths.filter((path) => path[0] === key).map((path) => path.slice(1))
      return childPaths.length ? [[key, include(child, childPaths)]] : []
    }))
  }
  return include({ sectionDetail: JSON.parse(JSON.stringify(section)) },
    Object.keys(repositoryTestables.RUNTIME_STATE_V2_HANDOFF_SECTION_PROJECTION)
      .map((path) => path.split('.'))).sectionDetail
}

const makeEvidence = (index, evidenceObjectId = `evidence_object_${index}`) => ({
  evidenceObjectId,
  sourceId: `source_${index}`,
  lineageRef: `lineage:source_${index}:evidence_object_${index}`,
  reviewStatus: 'ACCEPTED',
  extractedFact: `Accepted fact ${index}.`,
})

const makeFixture = ({
  sectionKeys = [
    'customer_context',
    'customer_problem',
    'value_drivers',
    'current_state_assessment',
    'stakeholder_register',
    'output_requirements',
  ],
  evidenceIds = [],
  truthHashes = [],
  runtimeIdentity = {},
} = {}) => {
  const evidenceObjects = sectionKeys.map((_sectionKey, index) =>
    makeEvidence(index + 1, evidenceIds[index]),
  )
  const sections = Object.fromEntries(sectionKeys.map((sectionKey, index) => {
    const evidence = evidenceObjects[index]
    return [sectionKey, {
      accepted: {
        content: `Accepted ${sectionKey} truth.`,
        truthHash: truthHashes[index] || `sha256:${String(index + 1).repeat(64)}`,
        acceptedAt: '2026-08-14T08:00:00.000Z',
        acceptedBy: 'user_1',
        sourceActionKey: 'GENERATE_SECTION',
        sourceGeneratedAt: '2026-08-14T07:59:00.000Z',
        supportingEvidenceRefs: [evidence.evidenceObjectId],
        generationBoundaries: [{
          boundaryKey: `${sectionKey}_claim_boundary`,
          reason: 'UNSUPPORTED_CLAIM',
          message: 'Verify direct support before unsupported commercial claims.',
        }],
      },
      generated: {
        evidenceProjection: {
          algorithm: 'SECTION_DOMAIN_KEYWORD_RANKING',
          version: 'vmf-section-evidence-projection-v1',
          sectionKey,
          knownSection: true,
          candidateCount: evidenceObjects.length,
          eligibleAcceptedCount: evidenceObjects.length,
          includedCount: 1,
          included: [{
            evidenceObjectId: evidence.evidenceObjectId,
            coverageArea: 'Proof',
            category: 'Proof',
            relevanceScore: 100,
            reasonCodes: ['SECTION_COVERAGE_MATCH'],
          }],
          excludedCount: evidenceObjects.length - 1,
          excludedReasonCounts: { SECTION_SELECTION: evidenceObjects.length - 1 },
          selectedCoverageAreas: ['Proof'],
          gaps: [],
        },
      },
      state: { status: 'ACCEPTED' },
      review: { status: 'ACCEPTED' },
    }]
  }))

  const frameworkPackage = {
    _id: runtimeIdentity.packageId || 'package_1',
    packageKey: runtimeIdentity.packageKey || 'standard-package-vmf-3-1-3-rkm',
    version: runtimeIdentity.packageVersion || '3.1.3',
    sections: sectionKeys.map((sectionKey) => ({
      sectionKey,
      runtimePath: `framework_state.sections.${sectionKey}`,
      label: sectionKey,
      required: true,
    })),
  }

  const runtimeInstance = {
    _id: runtimeIdentity.runtimeId || 'runtime_1',
    packageId: 'package_1',
    runtimeInstanceKey: 'value-narrative-parlon-ss011',
    runtimeType: 'VALUE_NARRATIVE',
    frameworkKey: 'VMF',
    packageKey: frameworkPackage.packageKey,
    packageVersion: frameworkPackage.version,
    status: 'LOCKED',
    executionStatus: 'COMPLETE',
    updatedAt: '2026-08-14T08:10:00.000Z',
    revision: { revisionId: 'revision_1', revisionNumber: 2 },
    framework_state: {
      sections,
      evidence_pack: {
        accepted: true,
        evidenceObjects,
      },
      publish: {
        state: 'PUBLISHED',
        published: true,
        snapshot: { snapshotId: 'publish_1', snapshotHash: 'publish_hash_1' },
      },
      lock: {
        state: 'LOCKED',
        locked: true,
        outputEligible: false,
        snapshot: { snapshotId: 'lock_1', snapshotHash: 'lock_hash_1' },
        replayAnchor: { replayAnchorId: 'anchor_1', replayAnchorHash: 'anchor_hash_1' },
        outputEligibility: {
          state: 'OUTPUT_ELIGIBLE',
          outputEligible: true,
          canonicalOutputEligible: true,
          anchorEligible: true,
          intelligenceEligible: true,
          sectionTruthReady: true,
        },
      },
    },
  }

  const packBinding = {
    status: 'PROJECTED',
    mode: 'REGISTRY',
    resolutionSource: 'OUTCOME_KNOWLEDGE_PACK_REGISTRY',
    policyKey: 'outcome-studio',
    policyVersion: 'v1',
    requiredPacks: [
      { packType: 'ARL', packKey: 'adaptive-reasoning-layer', runtimeBindable: true, status: 'ACTIVE' },
      { packType: 'RL', packKey: 'rendering-layer', runtimeBindable: true, status: 'ACTIVE' },
    ],
    activePacks: [
      { packType: 'ARL', packKey: 'adaptive-reasoning-layer', runtimeBindable: true, status: 'ACTIVE' },
      { packType: 'RL', packKey: 'rendering-layer', runtimeBindable: true, status: 'ACTIVE' },
    ],
  }

  const knowledgeContext = {
    contractVersion: 'oes-004-resolved-knowledge-context.v1',
    contextId: 'context_1',
    status: 'READY',
    available: true,
    requestedOutputTypeKey: 'executive-brief',
    outputType: { key: 'executive-brief' },
    outputSchema: { key: 'executive-brief-schema' },
    style: { key: 'executive-brief-style' },
    renderer: { capabilityKey: 'executive-brief', capabilityVersion: '1' },
    lineage: { contentHashes: ['sha256:knowledge_1'] },
  }

  Object.assign(runtimeInstance, runtimeIdentity)
  return { runtimeInstance, frameworkPackage, packBinding, knowledgeContext, sectionKeys }
}

describe('Framework-to-Outcome Studio Evidence-to-Knowledge handoff', () => {
  test('projects persisted discovery readiness state and missing coverage areas', () => {
    const fixture = makeFixture()
    fixture.runtimeInstance.framework_state.evidence_pack.discoveryHealth = {
      readiness: {
        state: 'NOT_READY',
        contradictionCount: 6,
        unresolvedContradictionCount: 6,
        blockerReasons: ['CONTRADICTIONS_REQUIRE_REVIEW'],
        warningReasons: ['MISSING_COVERAGE_AREAS'],
      },
      missingAreas: ['Constraints'],
    }

    const handoff = buildFrameworkOutcomeStudioHandoff(fixture)

    expect(handoff.evidenceReadiness).toEqual(expect.objectContaining({
      status: 'NOT_READY',
      unresolvedContradictionCount: 6,
      missingDomains: ['Constraints'],
    }))
    expect(handoff.runtimeIntegrity.evidenceReadiness).toEqual(handoff.evidenceReadiness)
  })

  test('does not resurrect a stale contradiction count when the current candidate projection is present', () => {
    const fixture = makeFixture()
    fixture.runtimeInstance.framework_state.evidence_pack.discoveryHealth = {
      contradictionCandidates: [],
      readiness: {
        state: 'NOT_READY',
        contradictionCount: 6,
        unresolvedContradictionCount: 6,
        blockerReasons: ['CONTRADICTIONS_REQUIRE_REVIEW'],
      },
    }

    const handoff = buildFrameworkOutcomeStudioHandoff(fixture)

    expect(handoff.evidenceReadiness.unresolvedContradictionCount).toBe(0)
    expect(handoff.runtimeIntegrity.evidenceReadiness.unresolvedContradictionCount).toBe(0)
  })

  test('preserves an explicit zero unresolved contradiction count', () => {
    const fixture = makeFixture()
    fixture.runtimeInstance.framework_state.evidence_pack.discoveryHealth = {
      readiness: {
        state: 'READY',
        contradictionCount: 6,
        unresolvedContradictionCount: 0,
      },
    }

    const handoff = buildFrameworkOutcomeStudioHandoff(fixture)

    expect(handoff.evidenceReadiness.unresolvedContradictionCount).toBe(0)
  })

  test('planning uses the current reviewed contradiction count without rewriting persisted readiness', () => {
    const fixture = makeFixture()
    fixture.runtimeInstance.framework_state.evidence_pack.discoveryHealth = { contradictionCandidates: [],
      readiness: { state: 'PARTIALLY_READY', contradictionCount: 1 }, missingAreas: ['Economics'] }
    const before = structuredClone(fixture.runtimeInstance)
    const handoff = buildFrameworkOutcomeStudioHandoff(fixture)
    const result = buildOutcomePlanningRuntimeEvidence({ ...fixture, handoff })
    expect(result.planningEvidence.evidenceReadiness).toMatchObject({ contradictionCount: 0, missingDomains: ['Economics'] })
    expect(result.framework_state.sections).toEqual(before.framework_state.sections)
    expect(fixture.runtimeInstance).toEqual(before)
  })

  test.each(['absent', 'stale', 'package', 'missing candidates'])('planning does not borrow zero from %s handoff basis', variant => {
    const fixture = makeFixture()
    fixture.runtimeInstance.framework_state.evidence_pack.discoveryHealth = { contradictionCandidates: [],
      readiness: { state: 'PARTIALLY_READY', contradictionCount: 1 } }
    let handoff = buildFrameworkOutcomeStudioHandoff(fixture)
    if (variant === 'absent') handoff = null
    if (variant === 'stale') fixture.runtimeInstance.updatedAt = '2026-11-27T12:00:00.000Z'
    if (variant === 'package') handoff.package.packageKey = 'another-package'
    if (variant === 'missing candidates') delete fixture.runtimeInstance.framework_state.evidence_pack.discoveryHealth.contradictionCandidates
    const result = buildOutcomePlanningRuntimeEvidence({ ...fixture, handoff })
    expect(result.planningEvidence.evidenceReadiness.contradictionCount).toBe(1)
  })

  test('planning rejects a malformed count on an otherwise current handoff', () => {
    const fixture = makeFixture()
    fixture.runtimeInstance.framework_state.evidence_pack.discoveryHealth = { contradictionCandidates: [], readiness: { contradictionCount: 1 } }
    const handoff = buildFrameworkOutcomeStudioHandoff(fixture)
    handoff.evidenceReadiness.unresolvedContradictionCount = -1
    expect(() => buildOutcomePlanningRuntimeEvidence({ ...fixture, handoff })).toThrow(expect.objectContaining({ code: 'OUTCOME_PLANNING_TRUTH_BLOCKED' }))
  })

  test.each([
    ['renderer metadata flag', { renderer: { metadataOnly: true } }],
    ['renderer generation denial', { renderer: { generationEligible: false } }],
    ['resolved metadata receipt', { outputSpecificCompositionGuidance: { status: 'RESOLVED_METADATA' } }],
    ['receipt generation denial', { outputSpecificCompositionGuidance: { generationEligible: false } }],
  ])('preserves %s as metadata-only in the hashed handoff context', (_label, denial) => {
    const fixture = makeFixture()
    const legacy = buildFrameworkOutcomeStudioHandoff(fixture)
    Object.assign(fixture.knowledgeContext, denial)
    const handoff = buildFrameworkOutcomeStudioHandoff(fixture)
    expect(legacy.knowledgeResolution.context).toMatchObject({ available: true, metadataOnly: false })
    expect(handoff.knowledgeResolution.context).toMatchObject({ available: true, metadataOnly: true })
    expect(handoff.knowledgeResolution.resolutionHash).not.toBe(legacy.knowledgeResolution.resolutionHash)
  })

  test.each(['null', 'absent'])('returns ordinary missing-truth blockers for %s accepted content', (scenario) => {
    const fixture = makeFixture()
    const section = fixture.runtimeInstance.framework_state.sections.customer_context
    if (scenario === 'null') section.accepted = null
    else delete section.accepted
    section.state = { status: 'GENERATED' }
    section.review = { status: 'PENDING_REVIEW' }
    section.generated.content = 'Generated content must not become accepted truth.'
    const before = JSON.stringify(fixture)

    const handoff = buildFrameworkOutcomeStudioHandoff(fixture)

    expect(handoff.status).toBe(FRAMEWORK_OUTCOME_HANDOFF_STATUSES.BLOCKED)
    expect(handoff.sectionTruth.find((item) => item.sectionKey === 'customer_context').truth)
      .toEqual(expect.objectContaining({ contentPresent: false, contentHash: '', truthHash: '' }))
    expect(handoff.blockers).toEqual(expect.arrayContaining([
      expect.objectContaining({ code: FRAMEWORK_OUTCOME_HANDOFF_BLOCKER_CODES.SECTION_TRUTH_MISSING, sectionKey: 'customer_context' }),
      expect.objectContaining({ code: FRAMEWORK_OUTCOME_HANDOFF_BLOCKER_CODES.PACKAGE_REQUIRED_SECTION_MISSING,
        sectionKeys: expect.arrayContaining(['customer_context']) }),
    ]))
    expect(JSON.stringify(fixture)).toBe(before)
  })

  test.each(['content', 'summary', 'value', 'narrative'])('preserves accepted %s fallback and precedence', (field) => {
    const fixture = makeFixture()
    const baseline = buildFrameworkOutcomeStudioHandoff(fixture)
    const accepted = fixture.runtimeInstance.framework_state.sections.customer_context.accepted
    const originalContent = accepted.content
    const fields = ['content', 'summary', 'value', 'narrative']
    fields.forEach((key, index) => {
      accepted[key] = index < fields.indexOf(field) ? '' : key === field ? originalContent : 'Lower-priority content.'
    })
    expect(buildFrameworkOutcomeStudioHandoff(fixture)).toEqual(baseline)
  })

  test.each(['null', 'absent'])('preserves legacy root-accepted fallback when accepted is %s', (scenario) => {
    const fixture = makeFixture()
    const baseline = buildFrameworkOutcomeStudioHandoff(fixture)
    const section = fixture.runtimeInstance.framework_state.sections.customer_context
    Object.assign(section, section.accepted)
    if (scenario === 'null') section.accepted = null
    else delete section.accepted
    expect(buildFrameworkOutcomeStudioHandoff(fixture)).toEqual(baseline)
  })

  test.each([
    'generated projection', 'intelligence projection', 'nested generated projection', 'root projection', 'accepted projection',
    'empty generated projection', 'empty intelligence projection', 'empty nested generated projection', 'empty root projection',
    'empty scoped evidence', 'empty nested scoped evidence', 'root scoped evidence',
    'legacy root accepted', 'summary content', 'value content', 'narrative content', 'blocked refs',
  ])('preserves the complete resolved handoff after projection: %s', async (scenario) => {
    const fixture = makeFixture()
    fixture.runtimeInstance.stateVersion = 'runtime-revision:1'
    const section = fixture.runtimeInstance.framework_state.sections.customer_context
    const receipt = section.generated.evidenceProjection
    const refs = ['evidence_object_1', { refKey: 'evidence_object_1' }, { sourceId: 'source_1' }]
    section.lineage = { sectionKey: 'customer_context', runtimePath: 'framework_state.sections.customer_context' }
    section.accepted.sectionIntelligence = { sectionNarrative: 'Full accepted intelligence', restrictedClaims: [{ claim: 'Unproven ROI' }] }
    section.accepted.supportingEvidenceRefs = refs
    section.accepted.truthEligibility = { messages: ['Preserve qualification'] }
    section.generated.generationBoundaries = ['Generated boundary']
    section.generated.sections = [{ body: 'Duplicate narrative' }]
    section.generated.sectionIntelligence = { sectionNarrative: 'Duplicate narrative' }
    section.intelligence = { acceptedTruth: { truthHash: 'fallback-truth' }, displayProjection: { duplicate: 'cache' } }
    delete section.accepted.truthHash
    const scoped = { projection: receipt, sourceRefs: ['evidence_object_2', { sourceId: 'source_2' }], evidenceObjectIds: ['evidence_object_3'] }
    const alternatives = [
      [section.generated, 'evidenceProjection'],
      [section.intelligence, 'scopedEvidence'],
      [section.generated, 'intelligence'],
      [section, 'evidenceProjection'],
      [section.accepted, 'evidenceProjection'],
    ]
    delete section.generated.evidenceProjection
    section.intelligence.scopedEvidence = scoped
    section.generated.intelligence = { scopedEvidence: scoped }
    section.evidenceProjection = receipt
    section.accepted.evidenceProjection = receipt
    section.scopedEvidence = scoped
    const index = ['generated projection', 'intelligence projection', 'nested generated projection', 'root projection', 'accepted projection'].indexOf(scenario)
    const emptyIndex = ['empty generated projection', 'empty intelligence projection', 'empty nested generated projection', 'empty root projection'].indexOf(scenario)
    const selectedIndex = index >= 0 ? index : emptyIndex >= 0 ? emptyIndex : 0
    section.generated.evidenceProjection = receipt
    alternatives.slice(0, selectedIndex).forEach(([owner, key]) => { delete owner[key] })
    if (emptyIndex === 0) section.generated.evidenceProjection = {}
    if (emptyIndex === 1) section.intelligence.scopedEvidence = { projection: {} }
    if (emptyIndex === 2) section.generated.intelligence = { scopedEvidence: { projection: {} } }
    if (emptyIndex === 3) section.evidenceProjection = {}
    if (scenario === 'empty scoped evidence') section.intelligence.scopedEvidence = {}
    if (scenario === 'empty nested scoped evidence') {
      delete section.intelligence.scopedEvidence
      section.generated.intelligence.scopedEvidence = {}
    }
    if (scenario === 'root scoped evidence') {
      delete section.intelligence.scopedEvidence
      delete section.generated.intelligence.scopedEvidence
    }
    if (scenario === 'legacy root accepted') {
      Object.assign(section, section.accepted)
      delete section.accepted
    }
    if (['summary content', 'value content', 'narrative content'].includes(scenario)) {
      section.accepted[scenario.split(' ')[0]] = section.accepted.content
      delete section.accepted.content
    }
    if (scenario === 'blocked refs') section.generated.evidenceProjection = { ...receipt, included: [{ evidenceObjectId: 'missing-evidence' }] }
    const full = await resolveFrameworkOutcomeStudioHandoff({ ...fixture, requestedOutputTypeKey: 'executive-brief' })
    const projectedRuntime = JSON.parse(JSON.stringify(fixture.runtimeInstance))
    projectedRuntime.framework_state.sections = Object.fromEntries(Object.entries(projectedRuntime.framework_state.sections)
      .map(([key, value]) => [key, projectHandoffSection(value)]))
    projectedRuntime.stateVersion = 'runtime-revision:1'
    const projected = await resolveFrameworkOutcomeStudioHandoff({
      ...fixture, runtimeInstance: projectedRuntime, requestedOutputTypeKey: 'executive-brief',
      boundedDependencyPolicy: FRAMEWORK_OUTCOME_HANDOFF_BOUNDED_READ_POLICY,
      boundedStateParityReceipt: {
        contractVersion: FRAMEWORK_OUTCOME_HANDOFF_V2_PARITY_CONTRACT_VERSION,
        stateVersion: projectedRuntime.stateVersion,
        sectionCount: Object.keys(projectedRuntime.framework_state.sections).length,
        evidenceObjectCount: projectedRuntime.framework_state.evidence_pack.evidenceObjects.length,
        sectionKeys: Object.keys(projectedRuntime.framework_state.sections),
        stateDigest: buildFrameworkOutcomeHandoffV2ParityDigest(projectedRuntime),
      },
    })
    // Entire result, including content/truth/section hashes, refs, gaps, boundaries and blockers.
    expect(projected.handoff).toEqual(full.handoff)
    expect(projected.handoff.sectionTruth.find((item) => item.sectionKey === 'customer_context').sectionIntelligence)
      .toEqual({ sectionNarrative: 'Full accepted intelligence', restrictedClaims: [{ claim: 'Unproven ROI' }] })
    expect(projectedRuntime.framework_state.sections.customer_context.generated).not.toHaveProperty('sections')
    expect(projectedRuntime.framework_state.sections.customer_context.intelligence).not.toHaveProperty('displayProjection')
  })

  test('projects accepted VMF section intelligence into the governed handoff', () => {
    const fixture = makeFixture()
    fixture.runtimeInstance.framework_state.sections.customer_context.accepted.sectionIntelligence = {
      sectionSummary: 'Governed customer context.',
      commercialInterpretation: 'The offer connects observability to decision confidence.',
      strategicTensions: [{ signal: 'Replacement versus broader category.' }],
      supportedClaims: [{ claim: 'Infrastructure observability offer.' }],
      representedClaims: [{ claim: 'Broader intelligence ambition.' }],
      restrictedClaims: [{ claim: 'Quantified ROI.' }],
      evidenceBoundaries: [{ boundary: 'Keep ROI qualified.' }],
      contradictionSignals: [],
      alternativeInterpretations: [],
      downstreamHandoffSignals: [{ signal: 'Lead with operating reality.' }],
      sourceTraceability: ['evidence_object_1'],
      validationGaps: [],
    }

    const handoff = buildFrameworkOutcomeStudioHandoff({
      ...fixture,
      requestedOutputTypeKey: 'executive-brief',
    })
    const customerContext = handoff.sectionTruth.find((section) => section.sectionKey === 'customer_context')

    expect(customerContext.sectionIntelligence).toEqual(
      fixture.runtimeInstance.framework_state.sections.customer_context.accepted.sectionIntelligence,
    )
    expect(customerContext.sectionHash).toMatch(/^sha256:/)
  })

  test('exposes the Draft 0.2 reasoning boundary and keeps missing explicit artefacts blocked', () => {
    const fixture = makeFixture({ sectionKeys: ['customer_context'] })
    fixture.knowledgeContext.outputTypeStructure = [
      'Executive context',
      'Material findings',
      'Business implications',
      'Recommended decisions',
      'Immediate actions',
    ]
    fixture.knowledgeContext.outputSchema.version = '1.0.0'
    fixture.knowledgeContext.outputSchema.requiredSections = ['Executive Summary']
    fixture.knowledgeContext.style.version = '1.0.0'
    fixture.runtimeInstance.framework_state.sections.customer_context.accepted.sectionIntelligence = {
      sectionSummary: 'Accepted section summary.',
      sectionNarrative: 'Accepted section narrative.',
      commercialInterpretation: 'Bounded commercial interpretation.',
      strategicTensions: [{ signal: 'Scope tension.' }],
      supportedClaims: [{ claim: 'Supported claim.' }],
      representedClaims: [],
      restrictedClaims: [{ claim: 'Restricted claim.' }],
      evidenceBoundaries: [{ boundary: 'Keep the claim qualified.' }],
      contradictionSignals: [],
      alternativeInterpretations: [],
      decisionRelevance: 'Use the section as the decision anchor.',
      downstreamHandoffSignals: [{ signal: 'Decision signal.' }],
      sourceTraceability: ['evidence_object_1'],
      validationGaps: [],
    }

    const handoff = buildFrameworkOutcomeStudioHandoff(fixture)

    expect(handoff.intermediateReasoning).toEqual(expect.objectContaining({
      contractVersion: 'outcome-studio.intermediate-reasoning-boundary.v1',
      requiredFor: 'COMMERCIAL_STRATEGY_DECISION_PAPER',
      status: 'BLOCKED',
      artefacts: expect.arrayContaining([
        expect.objectContaining({
          key: 'claimHypothesisMatrix',
          classification: 'CONSUMED_FROM_FRAMEWORK_RUNTIME',
          present: true,
        }),
        expect.objectContaining({
          key: 'outputSpecificCompositionGuidance',
          classification: 'GENERATED_IN_OUTCOME_STUDIO',
          present: true,
        }),
        expect.objectContaining({
          key: 'fxGxAssessmentSignals',
          classification: 'MISSING',
          present: false,
        }),
        expect.objectContaining({
          key: 'arlRlReviewChangeRationale',
          classification: 'MISSING',
          present: false,
        }),
      ]),
    }))
  })

  test('consumes explicit Framework FX/GX and ARL/RL artefacts through the accepted handoff', () => {
    const fixture = makeFixture({ sectionKeys: ['customer_context'] })
    fixture.runtimeInstance.framework_state.sections.customer_context.accepted.sectionIntelligence = {
      sectionSummary: 'Accepted section summary.',
      sectionNarrative: 'Accepted section narrative.',
      commercialInterpretation: 'Bounded commercial interpretation.',
      strategicTensions: [{ signal: 'Scope tension.' }],
      supportedClaims: [{ claim: 'Supported claim.' }],
      representedClaims: [],
      restrictedClaims: [{ claim: 'Restricted claim.' }],
      evidenceBoundaries: [{ boundary: 'Keep the claim qualified.' }],
      contradictionSignals: [],
      alternativeInterpretations: [],
      decisionRelevance: 'Use the section as the decision anchor.',
      downstreamHandoffSignals: [{ signal: 'Decision signal.' }],
      sourceTraceability: ['evidence_object_1'],
      validationGaps: [],
      fxGxAssessmentSignals: [
        { dimension: 'FX', signal: 'Financial signal.', interpretation: 'Financial interpretation.', evidenceRefs: ['evidence_object_1'] },
        { dimension: 'GX', signal: 'GTM signal.', interpretation: 'GTM interpretation.', evidenceRefs: ['evidence_object_1'] },
      ],
      arlRlReviewChangeRationale: [
        { reviewKey: 'ARL_MEANING', rationale: 'Meaning rationale.', evidenceRefs: ['evidence_object_1'] },
        { reviewKey: 'RL_REPRESENTATION', rationale: 'Representation rationale.', evidenceRefs: ['evidence_object_1'] },
        { reviewKey: 'CHANGE_RATIONALE', rationale: 'Change rationale.', evidenceRefs: ['evidence_object_1'] },
      ],
    }

    const handoff = buildFrameworkOutcomeStudioHandoff(fixture)
    expect(handoff.intermediateReasoning.artefacts).toEqual(expect.arrayContaining([
      expect.objectContaining({
        key: 'fxGxAssessmentSignals',
        classification: 'CONSUMED_FROM_FRAMEWORK_RUNTIME',
        source: 'framework_runtime.accepted.sectionIntelligence',
        present: true,
      }),
      expect.objectContaining({
        key: 'arlRlReviewChangeRationale',
        classification: 'CONSUMED_FROM_FRAMEWORK_RUNTIME',
        source: 'framework_runtime.accepted.sectionIntelligence',
        present: true,
      }),
    ]))
    expect(handoff.sectionTruth[0].sectionIntelligence.fxGxAssessmentSignals).toHaveLength(2)
    expect(handoff.sectionTruth[0].sectionIntelligence.arlRlReviewChangeRationale).toHaveLength(3)
  })

  test.each([0, 99, 100, 101, 803])(
    'keeps the evidence preview bounded while preserving the full reference receipt for %i references',
    (referenceCount) => {
      const fixture = makeFixture()
      const evidenceObjects = Array.from({ length: Math.max(referenceCount, 6) }, (_value, index) =>
        makeEvidence(index + 1),
      )
      fixture.runtimeInstance.framework_state.evidence_pack.evidenceObjects = evidenceObjects
      const section = fixture.runtimeInstance.framework_state.sections.customer_context
      section.generated.evidenceProjection.included = Array.from(
        { length: referenceCount },
        (_value, index) => ({ evidenceObjectId: `evidence_object_${index + 1}` }),
      )
      section.generated.evidenceProjection.includedCount = referenceCount
      section.generated.evidenceProjection.eligibleAcceptedCount = referenceCount

      const handoff = buildFrameworkOutcomeStudioHandoff(fixture)
      const projectedSection = handoff.sectionTruth.find((item) => item.sectionKey === 'customer_context')
      const receipt = projectedSection.projectionReceipt.selectedEvidenceRefsReceipt

      expect(projectedSection.projectionReceipt.selectedEvidenceRefs).toHaveLength(
        Math.min(referenceCount, FRAMEWORK_OUTCOME_HANDOFF_EVIDENCE_REFERENCE_PREVIEW_LIMIT),
      )
      expect(receipt).toEqual(expect.objectContaining({
        totalCount: referenceCount,
        retainedCount: Math.min(referenceCount, FRAMEWORK_OUTCOME_HANDOFF_EVIDENCE_REFERENCE_PREVIEW_LIMIT),
        limit: FRAMEWORK_OUTCOME_HANDOFF_EVIDENCE_REFERENCE_PREVIEW_LIMIT,
        omittedCount: Math.max(0, referenceCount - FRAMEWORK_OUTCOME_HANDOFF_EVIDENCE_REFERENCE_PREVIEW_LIMIT),
        truncated: referenceCount > FRAMEWORK_OUTCOME_HANDOFF_EVIDENCE_REFERENCE_PREVIEW_LIMIT,
        fullReferenceHash: expect.stringMatching(/^sha256:/),
      }))
      expect(projectedSection.projectionReceipt.includedCount).toBe(referenceCount)
    },
  )

  test('validates an unresolved reference in the omitted tail before exposing the bounded preview', () => {
    const fixture = makeFixture()
    fixture.runtimeInstance.framework_state.evidence_pack.evidenceObjects = Array.from(
      { length: 100 },
      (_value, index) => makeEvidence(index + 1),
    )
    const section = fixture.runtimeInstance.framework_state.sections.customer_context
    section.generated.evidenceProjection.included = [
      ...Array.from({ length: 100 }, (_value, index) => ({ evidenceObjectId: `evidence_object_${index + 1}` })),
      { evidenceObjectId: 'missing_tail' },
    ]
    section.generated.evidenceProjection.includedCount = 101
    section.generated.evidenceProjection.eligibleAcceptedCount = 101

    const handoff = buildFrameworkOutcomeStudioHandoff(fixture)
    const projectedSection = handoff.sectionTruth.find((item) => item.sectionKey === 'customer_context')

    expect(projectedSection.projectionReceipt.selectedEvidenceRefs).toHaveLength(100)
    expect(projectedSection.projectionReceipt.selectedEvidenceRefs).not.toEqual(
      expect.arrayContaining([expect.objectContaining({ reference: 'missing_tail' })]),
    )
    expect(projectedSection.projectionReceipt.selectedEvidenceRefsReceipt).toEqual(expect.objectContaining({
      totalCount: 101,
      omittedCount: 1,
      truncated: true,
    }))
    expect(handoff.blockers).toEqual(expect.arrayContaining([
      expect.objectContaining({
        code: FRAMEWORK_OUTCOME_HANDOFF_BLOCKER_CODES.EVIDENCE_REF_UNRESOLVED,
        message: expect.stringContaining('missing_tail'),
      }),
    ]))
  })

  test('canonicalizes evidence order and changes the full receipt when an omitted reference changes', () => {
    const fixture = makeFixture()
    fixture.runtimeInstance.framework_state.evidence_pack.evidenceObjects = Array.from(
      { length: 101 },
      (_value, index) => makeEvidence(index + 1),
    )
    const section = fixture.runtimeInstance.framework_state.sections.customer_context
    const included = Array.from(
      { length: 101 },
      (_value, index) => ({ evidenceObjectId: `evidence_object_${index + 1}` }),
    )
    section.generated.evidenceProjection.included = included
    section.generated.evidenceProjection.includedCount = included.length
    section.generated.evidenceProjection.eligibleAcceptedCount = included.length

    const baseline = buildFrameworkOutcomeStudioHandoff(fixture)
    const reversedFixture = JSON.parse(JSON.stringify(fixture))
    reversedFixture.runtimeInstance.framework_state.sections.customer_context.generated.evidenceProjection.included = [
      ...included,
    ].reverse()
    const reversed = buildFrameworkOutcomeStudioHandoff(reversedFixture)
    const baselineSection = baseline.sectionTruth.find((item) => item.sectionKey === 'customer_context')
    const reversedSection = reversed.sectionTruth.find((item) => item.sectionKey === 'customer_context')

    expect(reversedSection.projectionReceipt.selectedEvidenceRefs).toEqual(
      baselineSection.projectionReceipt.selectedEvidenceRefs,
    )
    expect(reversedSection.projectionReceipt.selectedEvidenceRefsReceipt.fullReferenceHash).toBe(
      baselineSection.projectionReceipt.selectedEvidenceRefsReceipt.fullReferenceHash,
    )

    const changedFixture = JSON.parse(JSON.stringify(fixture))
    changedFixture.runtimeInstance.framework_state.evidence_pack.evidenceObjects[98].sourceId = 'changed_source_99'
    const changed = buildFrameworkOutcomeStudioHandoff(changedFixture)
    const changedSection = changed.sectionTruth.find((item) => item.sectionKey === 'customer_context')

    expect(changedSection.projectionReceipt.selectedEvidenceRefs).toEqual(
      baselineSection.projectionReceipt.selectedEvidenceRefs,
    )
    expect(changedSection.projectionReceipt.selectedEvidenceRefsReceipt.fullReferenceHash).not.toBe(
      baselineSection.projectionReceipt.selectedEvidenceRefsReceipt.fullReferenceHash,
    )
  })

  test('keeps the six-section 803-evidence handoff under the existing read guard without thinning truth or intelligence', () => {
    const fixture = makeFixture()
    const baseline = buildFrameworkOutcomeStudioHandoff(fixture)
    fixture.runtimeInstance.framework_state.evidence_pack.evidenceObjects = Array.from(
      { length: 803 },
      (_value, index) => makeEvidence(index + 1),
    )
    Object.values(fixture.runtimeInstance.framework_state.sections).forEach((section) => {
      section.accepted.sectionIntelligence = {
        sectionSummary: 'Rich accepted section intelligence remains in the handoff.',
        commercialInterpretation: 'Customer context is connected to the governed decision boundary.',
        supportedClaims: [{ claim: 'Supported operating reality.' }],
        restrictedClaims: [{ claim: 'Unproven quantified impact.' }],
      }
      const included = Array.from(
        { length: 803 },
        (_value, index) => ({ evidenceObjectId: `evidence_object_${index + 1}` }),
      )
      section.generated.evidenceProjection.included = included
      section.generated.evidenceProjection.includedCount = included.length
      section.generated.evidenceProjection.eligibleAcceptedCount = included.length
    })

    const handoff = buildFrameworkOutcomeStudioHandoff(fixture)
    const serializedBytes = Buffer.byteLength(JSON.stringify(handoff), 'utf8')

    expect(serializedBytes).toBeLessThan(RUNTIME_STATE_V2_MAX_SERIALIZED_READ_BYTES)
    expect(handoff.sectionTruth).toHaveLength(6)
    expect(handoff.evidenceRefs).toHaveLength(803)
    expect(typeof handoff.evidenceRefs[0]).toBe('string')
    handoff.sectionTruth.forEach((section, index) => {
      const baselineSection = baseline.sectionTruth.find((item) => item.sectionKey === section.sectionKey)
      expect(section.truth).toEqual(baselineSection.truth)
      expect(section.sectionIntelligence).toEqual(expect.objectContaining({
        sectionSummary: 'Rich accepted section intelligence remains in the handoff.',
      }))
      expect(section.projectionReceipt.selectedEvidenceRefs).toHaveLength(100)
      expect(section.projectionReceipt.selectedEvidenceRefsReceipt).toEqual(expect.objectContaining({
        totalCount: 803,
        retainedCount: 100,
        omittedCount: 703,
        truncated: true,
      }))
      expect(section.acceptedEvidenceRefsReceipt).toEqual(expect.objectContaining({
        totalCount: 803,
        omittedCount: 703,
        truncated: true,
      }))
      expect(section.sectionHash).toMatch(/^sha256:/)
      expect(index).toBeLessThan(6)
    })
  })

  test('builds one current runtime-scoped handoff and treats nested lock eligibility as canonical', () => {
    const fixture = makeFixture()
    const handoff = buildFrameworkOutcomeStudioHandoff({
      ...fixture,
      requestedOutputTypeKey: 'executive-brief',
    })

    expect(handoff.status).toBe(FRAMEWORK_OUTCOME_HANDOFF_STATUSES.READY)
    expect(handoff.runtime).toEqual(expect.objectContaining({
      runtimeInstanceKey: 'value-narrative-parlon-ss011',
      runtimeType: 'VALUE_NARRATIVE',
      frameworkKey: 'VMF',
    }))
    expect(handoff.package).toEqual(expect.objectContaining({
      packageKey: 'standard-package-vmf-3-1-3-rkm',
      packageVersion: '3.1.3',
      requiredSections: expect.arrayContaining([
        expect.objectContaining({ sectionKey: 'customer_context' }),
      ]),
    }))
    expect(handoff.canonicalEligibility).toEqual(expect.objectContaining({
      outputEligible: true,
      canonicalOutputEligible: true,
      outerOutputEligible: false,
      outerEligibilityMismatch: true,
    }))
    expect(handoff.contradictions).toEqual(expect.arrayContaining([
      expect.objectContaining({ code: 'OUTER_NESTED_OUTPUT_ELIGIBILITY_CONTRADICTION' }),
    ]))
    expect(handoff.sectionTruth).toHaveLength(6)
    expect(handoff.sectionTruth[0].projectionReceipt).toEqual(expect.objectContaining({
      version: 'vmf-section-evidence-projection-v1',
      selectedEvidenceRefs: expect.any(Array),
    }))
    expect(handoff.knowledgeResolution).toEqual(expect.objectContaining({
      binding: expect.objectContaining({ status: 'PROJECTED' }),
      context: expect.objectContaining({ available: true }),
      resolutionHash: expect.stringMatching(/^sha256:/),
    }))
    expect(handoff.currentness.handoffHash).toMatch(/^sha256:/)
    expect(validateFrameworkOutcomeStudioHandoff(handoff)).toEqual({ valid: true, failures: [] })
  })

  test('proves the locked SS-010 Parlon Runtime 3 fixture resolves through the handoff boundary', () => {
    const fixture = makeFixture({
      sectionKeys: [
        'customer_context',
        'strategic_objectives',
        'current_state_assessment',
        'stakeholder_register',
        'evidence_register',
        'output_requirements',
      ],
      evidenceIds: [
        'evidence_document_f9c69de5de07',
        'evidence_website_2830350dfa99',
        'evidence_document_d751c1cbf788',
        'evidence_document_faffe70c4817',
        'evidence_document_771995418eca',
        'evidence_document_edf3c9e8d1ab',
      ],
      truthHashes: [
        'sha256:7667ea0bea230b9c1b16975693dd8b66b01de8a3a632bdf09ce36f61f1ed4522',
        'sha256:5de804e78e0dab928be2be24991ed5d0db851c4bffebaf9616d0b007a5704d34',
        'sha256:c450933f9d2494bc46b63140f6e85287af9ad370492850a10ecc9311e3055052',
        'sha256:783bba36c9ac1cc559ac87203964e4e52f9ce7d6c7e52dece85a96a3418c3aff',
        'sha256:416bb69a30f59abc9eba00b3f0f5a3019f201a58c2dd40deec30ccb3efe8acfa',
        'sha256:8cec1e743c77923542df85a2779c81f1878b4e58925d2b8b59b51102eda3f58d',
      ],
      runtimeIdentity: {
        runtimeId: '6a7dea9c941bfa90798ba9b3',
        runtimeInstanceKey: 'value-narrative-7a21bd41f055-rev-2-798ba9b3',
        packageId: '6a6a2cfabb9cebc18a1ebfd9',
        packageKey: 'standard-package-vmf-3-1-3-rkm',
        packageVersion: '3.1.3',
      },
    })
    fixture.runtimeInstance.framework_state.publish.snapshot = {
      snapshotId: 'runtime-truth-publish-value-narrative-7a21bd41f055-rev-2-798ba9b3-27ec8e0d44b10c3f',
      snapshotHash: '27ec8e0d44b10c3fbcb19e2ecfb7b65da43c63a66bf7d7b63f3a4869c7887ff6',
    }
    fixture.runtimeInstance.framework_state.lock.snapshot = {
      snapshotId: 'runtime-truth-lock-record-value-narrative-7a21bd41f055-rev-2-798ba9b3-119c32489d60afa8',
      snapshotHash: '119c32489d60afa856e05ab24bfdf08d3f2f36612c956d92c5786b126daca152',
    }
    fixture.runtimeInstance.framework_state.lock.replayAnchor = {
      replayAnchorId: 'runtime-replay-anchor-3b05e5f049fa1cc3',
      replayAnchorHash: '3b05e5f049fa1cc38c951d8a2a1b54c673b2867bded2bbf26b60de83b7a8ed40',
    }

    const handoff = buildFrameworkOutcomeStudioHandoff({
      ...fixture,
      requestedOutputTypeKey: 'executive-brief',
    })

    expect(handoff.status).toBe(FRAMEWORK_OUTCOME_HANDOFF_STATUSES.READY)
    expect(handoff.runtime).toEqual(expect.objectContaining({
      runtimeInstanceId: '6a7dea9c941bfa90798ba9b3',
      runtimeInstanceKey: 'value-narrative-7a21bd41f055-rev-2-798ba9b3',
    }))
    expect(handoff.package).toEqual(expect.objectContaining({
      packageId: '6a6a2cfabb9cebc18a1ebfd9',
      packageKey: 'standard-package-vmf-3-1-3-rkm',
      packageVersion: '3.1.3',
      requiredSections: expect.arrayContaining([
        expect.objectContaining({ sectionKey: 'strategic_objectives' }),
        expect.objectContaining({ sectionKey: 'evidence_register' }),
      ]),
    }))
    expect(handoff.sectionTruth).toHaveLength(6)
    expect(handoff.sectionTruth).toEqual(expect.arrayContaining([
      expect.objectContaining({
        sectionKey: 'strategic_objectives',
        truth: expect.objectContaining({
          truthHash: 'sha256:5de804e78e0dab928be2be24991ed5d0db851c4bffebaf9616d0b007a5704d34',
        }),
        projectionReceipt: expect.objectContaining({
          sectionKey: 'strategic_objectives',
          version: 'vmf-section-evidence-projection-v1',
        }),
      }),
    ]))
    expect(handoff.canonicalEligibility).toEqual(expect.objectContaining({
      outputEligible: true,
      canonicalOutputEligible: true,
      outerOutputEligible: false,
      outerEligibilityMismatch: true,
      lockSnapshotId: expect.stringContaining('runtime-truth-lock-record-'),
      replayAnchorId: 'runtime-replay-anchor-3b05e5f049fa1cc3',
    }))
    expect(handoff.blockers).toEqual([])
    expect(handoff.contradictions).toEqual(expect.arrayContaining([
      expect.objectContaining({ code: 'OUTER_NESTED_OUTPUT_ELIGIBILITY_CONTRADICTION' }),
    ]))
  })

  test('blocks a missing projection receipt and required package section', () => {
    const missingProjection = makeFixture()
    delete missingProjection.runtimeInstance.framework_state.sections.customer_context.generated
    const projectionHandoff = buildFrameworkOutcomeStudioHandoff(missingProjection)
    expect(projectionHandoff.status).toBe('BLOCKED')
    expect(projectionHandoff.blockers).toEqual(expect.arrayContaining([
      expect.objectContaining({
        code: FRAMEWORK_OUTCOME_HANDOFF_BLOCKER_CODES.PROJECTION_RECEIPT_MISSING,
        sectionKey: 'customer_context',
      }),
    ]))

    const missingRequired = makeFixture()
    delete missingRequired.runtimeInstance.framework_state.sections.output_requirements
    const requiredHandoff = buildFrameworkOutcomeStudioHandoff(missingRequired)
    expect(requiredHandoff.blockers).toEqual(expect.arrayContaining([
      expect.objectContaining({
        code: FRAMEWORK_OUTCOME_HANDOFF_BLOCKER_CODES.PACKAGE_REQUIRED_SECTION_MISSING,
        sectionKeys: ['output_requirements'],
      }),
    ]))
  })

  test('detects stale runtime currentness without rewriting the handoff', () => {
    const fixture = makeFixture()
    const handoff = buildFrameworkOutcomeStudioHandoff(fixture)
    const staleRuntime = {
      ...fixture.runtimeInstance,
      updatedAt: '2026-08-14T08:11:00.000Z',
    }
    expect(checkFrameworkOutcomeStudioHandoffCurrentness({
      handoff,
      runtimeInstance: staleRuntime,
    })).toEqual(expect.objectContaining({
      current: false,
      status: 'STALE',
      reasons: expect.arrayContaining(['RUNTIME_IDENTITY_CHANGED']),
    }))
  })

  test.each(FRAMEWORK_OUTCOME_CLAIM_TYPES)('%s remains fail-closed without accepted evidence or boundary pass', (claimType) => {
    expect(evaluateFrameworkOutcomeClaimBoundary({ claimType })).toEqual(expect.objectContaining({
      status: 'BLOCKED',
      permitted: false,
    }))
    expect(evaluateFrameworkOutcomeClaimBoundary({
      claimType,
      acceptedEvidenceRefs: [{ acceptanceState: 'ACCEPTED' }],
      boundaryPassed: true,
    })).toEqual(expect.objectContaining({
      status: 'PERMITTED_BY_ACCEPTED_EVIDENCE_AND_BOUNDARY',
      permitted: true,
    }))
  })

  test('returns a blocked handoff instead of throwing when resolution fails', async () => {
    const fixture = makeFixture()
    const result = await resolveFrameworkOutcomeStudioHandoff({
      runtimeInstance: fixture.runtimeInstance,
      frameworkPackage: fixture.frameworkPackage,
      requestedOutputTypeKey: 'executive-brief',
      resolvePack: async () => {
        throw new Error('registry unavailable')
      },
    })
    expect(result.handoff.status).toBe('BLOCKED')
    expect(result.handoff.blockers[0]).toEqual(expect.objectContaining({
      code: FRAMEWORK_OUTCOME_HANDOFF_BLOCKER_CODES.HANDOFF_RESOLUTION_FAILED,
    }))
  })

  test('bounded handoff reads use the package projection, ceiling, and timeout without legacy state access', async () => {
    const fixture = makeFixture()
    fixture.runtimeInstance.customerId = 'customer_1'
    const boundedPackage = {
      _id: 'package_1',
      packageKey: fixture.frameworkPackage.packageKey,
      version: fixture.frameworkPackage.version,
      frameworkKey: 'VMF',
      status: 'ACTIVE',
      visibility: 'CUSTOMER_VISIBLE',
      customerAccessMode: 'ALL_CUSTOMERS',
      assignedCustomerIds: [],
      sections: fixture.frameworkPackage.sections.map((section) => ({
        sectionKey: section.sectionKey,
        runtimePath: section.runtimePath,
        required: section.required,
        notes: '',
      })),
    }
    const query = {
      select: jest.fn().mockReturnThis(),
      sort: jest.fn().mockReturnThis(),
      limit: jest.fn().mockReturnThis(),
      maxTimeMS: jest.fn().mockReturnThis(),
      lean: jest.fn().mockResolvedValue([boundedPackage]),
    }
    const originalFind = FrameworkPackage.find
    FrameworkPackage.find = jest.fn().mockReturnValue(query)

    try {
      fixture.runtimeInstance.stateVersion = 'rsv2:11111111-1111-4111-8111-111111111111'
      const result = await resolveFrameworkOutcomeStudioHandoff({
        runtimeInstance: fixture.runtimeInstance,
        packBinding: fixture.packBinding,
        boundedDependencyPolicy: {
          policyVersion: 'ss-014.runtime-state-v2.handoff-dependencies.v1',
          maxTimeMS: 2000,
          packageLimit: 2,
          activationLimit: 501,
          versionLimit: 501,
          commandIds: [
            'HANDOFF_CONTROL_READ',
            'HANDOFF_FRAMEWORK_PACKAGE_READ',
            'HANDOFF_KNOWLEDGE_ACTIVATION_READ',
            'HANDOFF_KNOWLEDGE_VERSION_READ',
            'HANDOFF_RENDERER_CAPABILITY_READ',
          ],
        },
      })

      expect(result.handoff.status).toBe(FRAMEWORK_OUTCOME_HANDOFF_STATUSES.BLOCKED)
      expect(query.select).toHaveBeenCalledWith(expect.stringContaining('sections.sectionKey'))
      expect(query.sort).toHaveBeenCalledWith({ _id: 1 })
      expect(query.limit).toHaveBeenCalledWith(2)
      expect(query.maxTimeMS).toHaveBeenCalledWith(2000)
      expect(result.boundedDependencyReceipt).toEqual(expect.objectContaining({
        policyVersion: 'ss-014.runtime-state-v2.handoff-dependencies.v1',
        providerAccessed: false,
        networkAccessed: false,
        fullRuntimeFetched: false,
        dependencies: expect.arrayContaining([
          expect.objectContaining({
            dependencyKey: 'framework_package',
            commandKey: 'HANDOFF_FRAMEWORK_PACKAGE_READ',
            limit: 2,
            overflowed: false,
          }),
        ]),
      }))

      const parityResult = await resolveFrameworkOutcomeStudioHandoff({
        runtimeInstance: fixture.runtimeInstance,
        packBinding: fixture.packBinding,
        boundedDependencyPolicy: {
          policyVersion: 'ss-014.runtime-state-v2.handoff-dependencies.v1',
          maxTimeMS: 2000,
          packageLimit: 2,
          activationLimit: 501,
          versionLimit: 501,
          commandIds: [
            'HANDOFF_CONTROL_READ',
            'HANDOFF_FRAMEWORK_PACKAGE_READ',
            'HANDOFF_KNOWLEDGE_ACTIVATION_READ',
            'HANDOFF_KNOWLEDGE_VERSION_READ',
            'HANDOFF_RENDERER_CAPABILITY_READ',
          ],
        },
        boundedStateParityReceipt: {
          contractVersion: FRAMEWORK_OUTCOME_HANDOFF_V2_PARITY_CONTRACT_VERSION,
          stateVersion: fixture.runtimeInstance.stateVersion,
          sectionCount: Object.keys(fixture.runtimeInstance.framework_state.sections).length,
          evidenceObjectCount: fixture.runtimeInstance.framework_state.evidence_pack.evidenceObjects.length,
          sectionKeys: Object.keys(fixture.runtimeInstance.framework_state.sections),
          stateDigest: buildFrameworkOutcomeHandoffV2ParityDigest(fixture.runtimeInstance),
        },
      })

      expect([
        FRAMEWORK_OUTCOME_HANDOFF_STATUSES.READY,
        FRAMEWORK_OUTCOME_HANDOFF_STATUSES.READY_WITH_GAPS,
      ]).toContain(parityResult.handoff.status)
    } finally {
      FrameworkPackage.find = originalFind
    }
  })

  test('records an access-denied audit event when a bounded package is not customer accessible', async () => {
    const fixture = makeFixture()
    fixture.runtimeInstance.customerId = 'customer_1'
    const inaccessiblePackage = {
      _id: 'package_1',
      packageKey: fixture.frameworkPackage.packageKey,
      version: fixture.frameworkPackage.version,
      frameworkKey: 'VMF',
      status: 'ACTIVE',
      visibility: 'CUSTOMER_VISIBLE',
      customerAccessMode: 'SELECTED_CUSTOMERS',
      assignedCustomerIds: ['another_customer'],
      sections: fixture.frameworkPackage.sections,
    }
    const query = {
      select: jest.fn().mockReturnThis(),
      sort: jest.fn().mockReturnThis(),
      limit: jest.fn().mockReturnThis(),
      maxTimeMS: jest.fn().mockReturnThis(),
      lean: jest.fn().mockResolvedValue([inaccessiblePackage]),
    }
    const originalFind = FrameworkPackage.find
    const originalCreateLog = AuditLog.createLog
    FrameworkPackage.find = jest.fn().mockReturnValue(query)
    AuditLog.createLog = jest.fn().mockResolvedValue({})

    try {
      const result = await resolveFrameworkOutcomeStudioHandoff({
        runtimeInstance: fixture.runtimeInstance,
        scopes: { user: { id: 'user_1' } },
        packBinding: fixture.packBinding,
        boundedDependencyPolicy: {
          policyVersion: 'ss-014.runtime-state-v2.handoff-dependencies.v1',
          maxTimeMS: 2000,
          packageLimit: 2,
          activationLimit: 501,
          versionLimit: 501,
          commandIds: [
            'HANDOFF_CONTROL_READ',
            'HANDOFF_FRAMEWORK_PACKAGE_READ',
            'HANDOFF_KNOWLEDGE_ACTIVATION_READ',
            'HANDOFF_KNOWLEDGE_VERSION_READ',
            'HANDOFF_RENDERER_CAPABILITY_READ',
          ],
        },
      })

      expect(result.handoff.status).toBe(FRAMEWORK_OUTCOME_HANDOFF_STATUSES.BLOCKED)
      expect(AuditLog.createLog).toHaveBeenCalledWith(expect.objectContaining({
        actorUserId: 'user_1',
        action: 'ACCESS_DENIED',
        resourceType: 'FrameworkPackage',
        resourceId: 'package_1',
        scope: expect.objectContaining({
          customerId: 'customer_1',
          runtimeInstanceId: 'runtime_1',
        }),
        diff: expect.objectContaining({
          reason: 'FRAMEWORK_PACKAGE_CUSTOMER_ACCESS_DENIED',
        }),
      }))
    } finally {
      FrameworkPackage.find = originalFind
      AuditLog.createLog = originalCreateLog
    }
  })

  test('bounded handoff rejects reader overrides and remains blocked', async () => {
    const fixture = makeFixture()
    const resolvePack = jest.fn()
    const result = await resolveFrameworkOutcomeStudioHandoff({
      runtimeInstance: fixture.runtimeInstance,
      frameworkPackage: fixture.frameworkPackage,
      packBinding: fixture.packBinding,
      boundedDependencyPolicy: {
        policyVersion: 'ss-014.runtime-state-v2.handoff-dependencies.v1',
        maxTimeMS: 2000,
        packageLimit: 2,
        activationLimit: 501,
        versionLimit: 501,
        commandIds: [
          'HANDOFF_CONTROL_READ',
          'HANDOFF_FRAMEWORK_PACKAGE_READ',
          'HANDOFF_KNOWLEDGE_ACTIVATION_READ',
          'HANDOFF_KNOWLEDGE_VERSION_READ',
          'HANDOFF_RENDERER_CAPABILITY_READ',
        ],
      },
      resolvePack,
    })

    expect(result.handoff.status).toBe(FRAMEWORK_OUTCOME_HANDOFF_STATUSES.BLOCKED)
    expect(result.handoff.blockers).toEqual(expect.arrayContaining([
      expect.objectContaining({
        code: FRAMEWORK_OUTCOME_HANDOFF_BLOCKER_CODES.HANDOFF_RESOLUTION_FAILED,
      }),
    ]))
    expect(resolvePack).not.toHaveBeenCalled()
  })

  test('bounded handoff replaces dependency error details with a customer-safe diagnostic', async () => {
    const fixture = makeFixture()
    const query = {
      select: jest.fn().mockReturnThis(),
      sort: jest.fn().mockReturnThis(),
      limit: jest.fn().mockReturnThis(),
      lean: jest.fn().mockRejectedValue(new Error('Mongo collection runtime_evidence_objects failed: provider timeout')),
    }
    const originalFind = FrameworkPackage.find
    FrameworkPackage.find = jest.fn().mockReturnValue(query)

    try {
      const result = await resolveFrameworkOutcomeStudioHandoff({
        runtimeInstance: fixture.runtimeInstance,
        packBinding: fixture.packBinding,
        boundedDependencyPolicy: {
          policyVersion: 'ss-014.runtime-state-v2.handoff-dependencies.v1',
          maxTimeMS: 2000,
          packageLimit: 2,
          activationLimit: 501,
          versionLimit: 501,
          commandIds: [
            'HANDOFF_CONTROL_READ',
            'HANDOFF_FRAMEWORK_PACKAGE_READ',
            'HANDOFF_KNOWLEDGE_ACTIVATION_READ',
            'HANDOFF_KNOWLEDGE_VERSION_READ',
            'HANDOFF_RENDERER_CAPABILITY_READ',
          ],
        },
      })

      expect(result.handoff.contradictions[0]).toEqual(expect.objectContaining({
        message: 'Bounded handoff dependency resolution failed.',
      }))
      expect(JSON.stringify(result.handoff)).not.toMatch(/runtime_evidence_objects|provider timeout/i)
    } finally {
      FrameworkPackage.find = originalFind
    }
  })
})
