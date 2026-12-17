import { resolveSectionProvider } from '../config/runtimeSectionReasoningProvider.js'
import { sectionSpendScope } from './singleUseSectionAllowance.js'
import {
  buildEnrichedGeneratedSection,
  getAcceptedDiscoveryEvidenceObjects,
  hashSectionInput,
} from './runtimeSectionModelService.js'
import { requiresVmfSectionReasoning } from './sectionExecutionContractService.js'
import { buildRuntimeSectionEvidenceQualifications, SECTION_EVIDENCE_QUALIFICATION_VERSION } from './runtimeSectionEvidenceQualificationService.js'
import { VMF_SECTION_REASONING_CONTRACT_VERSION } from '../constants/runtimeSectionReasoningContract.js'
import { validatePackageReasoningEvidence, validateRuntimeSectionIntelligence } from './openAiRuntimeSectionReasoningAdapter.js'
import {
  buildReasoningArtefactOutputs,
  resolvePackageReasoningArtefacts,
  REASONING_ARTEFACT_CONTRACT_VERSION,
  validateReasoningArtefactDeclarations,
} from './reasoningArtefactContractService.js'

// Preserve the historical public export while the generic contract owns the implementation.
export { VMF_SECTION_REASONING_CONTRACT_VERSION }
export const PROVIDER_SECTION_PROJECTION_CONTRACT_VERSION = 'provider-section-projection.v1'

const VMF_SECTION_REASONING_COVERAGE_VERSION = 'ss-016-vmf-full-evidence-v2'
const MAX_ADDITIONAL_CONTEXT_CHARS = 4000
const MAX_SECTION_INTELLIGENCE_BYTES = 56 * 1024

const text = (value) => String(value || '').trim()
const normalized = (value) => text(value).normalize('NFKC').toLowerCase()
const byteLength = (value) => Buffer.byteLength(JSON.stringify(value), 'utf8')
const lastPathSegment = (value, fallback = '') => {
  const segments = text(value).split('.').map((segment) => segment.trim()).filter(Boolean)
  return segments.at(-1) || text(fallback)
}

const COMMON_DIMENSIONS = Object.freeze([
  Object.freeze({ key: 'commercial_context', keywords: ['commercial', 'market', 'position', 'proposition', 'revenue', 'growth', 'value'] }),
  Object.freeze({ key: 'strategic_tension', keywords: ['tension', 'investor', 'board', 'strategy', 'strategic', 'narrative', 'pressure', 'risk'] }),
  Object.freeze({ key: 'proof_claim_boundaries', keywords: ['proof', 'claim', 'represented', 'validated', 'evidence', 'roi', 'tco', 'financial', 'unsupported'] }),
  Object.freeze({ key: 'decision_handoff', keywords: ['decision', 'outcome', 'priority', 'implication', 'readiness', 'recommend', 'requirement'] }),
])

const SECTION_DIMENSIONS = Object.freeze({
  customer_context: Object.freeze([
    Object.freeze({ key: 'customer_offer_identity', keywords: ['company', 'customer', 'offer', 'product', 'platform', 'business', 'website'] }),
    Object.freeze({ key: 'buyer_operating_context', keywords: ['buyer', 'stakeholder', 'audience', 'infrastructure', 'operation', 'hybrid', 'container', 'complexity'] }),
  ]),
  strategic_objectives: Object.freeze([
    Object.freeze({ key: 'objective_intent', keywords: ['objective', 'goal', 'priority', 'strategy', 'target', 'ambition', 'outcome'] }),
    Object.freeze({ key: 'objective_measurement', keywords: ['measure', 'metric', 'success', 'kpi', 'financial', 'growth', 'revenue', 'impact'] }),
  ]),
  current_state_assessment: Object.freeze([
    Object.freeze({ key: 'current_operating_state', keywords: ['current', 'today', 'existing', 'process', 'system', 'operation', 'capability', 'environment'] }),
    Object.freeze({ key: 'constraint_and_gap', keywords: ['constraint', 'gap', 'issue', 'problem', 'challenge', 'friction', 'risk', 'complexity'] }),
  ]),
  stakeholder_register: Object.freeze([
    Object.freeze({ key: 'stakeholder_identity', keywords: ['stakeholder', 'buyer', 'user', 'customer', 'leader', 'executive', 'team', 'role'] }),
    Object.freeze({ key: 'influence_and_need', keywords: ['influence', 'decision', 'need', 'priority', 'concern', 'objection', 'sponsor', 'owner'] }),
  ]),
  evidence_register: Object.freeze([
    Object.freeze({ key: 'evidence_and_source', keywords: ['evidence', 'source', 'document', 'website', 'fact', 'proof', 'reference', 'claim'] }),
    Object.freeze({ key: 'evidence_quality', keywords: ['validated', 'represented', 'restricted', 'unsupported', 'quality', 'confidence', 'diligence', 'traceability'] }),
  ]),
  output_requirements: Object.freeze([
    Object.freeze({ key: 'output_definition', keywords: ['output', 'deliverable', 'document', 'brief', 'paper', 'format', 'style', 'requirement'] }),
    Object.freeze({ key: 'audience_and_use', keywords: ['audience', 'reader', 'executive', 'decision', 'purpose', 'use', 'tone', 'action'] }),
  ]),
})

const reasoningDimensionsFor = (sectionKey) => [
  ...(SECTION_DIMENSIONS[normalized(sectionKey).replace(/-/g, '_')] || []),
  ...COMMON_DIMENSIONS,
]

const scoreDimension = (evidenceObject, dimension) => {
  const haystack = normalized([
    evidenceObject.coverageArea,
    evidenceObject.category,
    evidenceObject.extractedFact,
    evidenceObject.sourceId,
  ].filter(Boolean).join(' '))
  return dimension.keywords.reduce((score, keyword) => (
    haystack.includes(keyword) ? score + 1 : score
  ), 0)
}

export const buildVmfSectionReasoningCoverage = ({ evidenceObjects = [], sectionKey } = {}) => {
  const accepted = []
  const seen = new Map()
  evidenceObjects.forEach((evidenceObject) => {
    const evidenceObjectId = text(evidenceObject?.evidenceObjectId)
    const extractedFact = text(evidenceObject?.extractedFact)
    if (!evidenceObjectId || !extractedFact) return
    const projected = {
      evidenceObjectId,
      sourceId: text(evidenceObject.sourceId),
      excerpt: extractedFact,
      validationStatus: text(evidenceObject.validationStatus),
    }
    if (seen.has(evidenceObjectId)) {
      if (JSON.stringify(seen.get(evidenceObjectId)) !== JSON.stringify(projected)) {
        const error = new Error('Accepted evidence contains conflicting records for the same evidence identifier.')
        error.status = 409
        error.code = 'VMF_SECTION_REASONING_EVIDENCE_CONFLICT'
        throw error
      }
      return
    }
    seen.set(evidenceObjectId, projected)
    accepted.push({ evidenceObject, evidenceObjectId, extractedFact })
  })

  // Dimensions describe the input; they do not rank or remove evidence.
  // The provider's byte guards reject oversized contexts without sampling them.
  const dimensions = reasoningDimensionsFor(sectionKey)
  const dimensionCoverage = dimensions.map((dimension) => {
    const matchingCount = accepted.filter(({ evidenceObject }) => scoreDimension(evidenceObject, dimension) > 0).length
    return {
      dimensionKey: dimension.key,
      matchingCount,
      selectedCount: matchingCount,
    }
  })
  // The status at index i belongs to evidence[i]. This preserves stored labels
  // without repeating the metadata key hundreds of times in provider context.
  const validationStatusByEvidenceIndex = [...seen.values()].map((item) => item.validationStatus)
  const evidence = [...seen.values()].map(({ validationStatus, ...item }) => item)
  if (evidence.length === 0) {
    const error = new Error('No accepted evidence is available for VMF section reasoning.')
    error.status = 409
    error.code = 'VMF_SECTION_REASONING_EVIDENCE_MISSING'
    throw error
  }

  const allEvidenceHash = hashSectionInput(accepted.map(({ evidenceObjectId, extractedFact }) => ({
    evidenceObjectId,
    extractedFact,
  })))
  const selectedEvidenceHash = hashSectionInput({ evidence, validationStatusByEvidenceIndex })

  return {
    algorithm: 'SECTION_REASONING_COVERAGE',
    version: VMF_SECTION_REASONING_COVERAGE_VERSION,
    eligibleAcceptedCount: accepted.length,
    includedCount: evidence.length,
    excludedCount: accepted.length - evidence.length,
    dimensionCoverage,
    allEvidenceHash,
    selectedEvidenceHash,
    evidence,
    validationStatusByEvidenceIndex,
  }
}

export const buildCustomerContextReasoningCoverage = (input = {}) => buildVmfSectionReasoningCoverage({
  ...input,
  sectionKey: 'customer-context',
})

const buildRendererSections = (sectionIntelligence, sectionLabel) => [{
  heading: sectionLabel || 'Section Intelligence',
  body: sectionIntelligence.sectionNarrative,
  bullets: [],
}, {
  heading: 'Commercial Interpretation',
  body: sectionIntelligence.commercialInterpretation,
  bullets: sectionIntelligence.strategicTensions.map((item) => item.signal),
}, {
  heading: 'Claim and Evidence Boundaries',
  body: sectionIntelligence.decisionRelevance,
  bullets: [
    ...sectionIntelligence.representedClaims.map((item) => `Represented: ${item.claim}`),
    ...sectionIntelligence.restrictedClaims.map((item) => `Restricted: ${item.claim}`),
    ...sectionIntelligence.evidenceBoundaries.map((item) => item.boundary),
  ].slice(0, 16),
}, {
  heading: 'Downstream Handoff',
  body: sectionIntelligence.downstreamHandoffSignals[0].relevance,
  bullets: sectionIntelligence.downstreamHandoffSignals.map((item) => `${item.signal}: ${item.relevance}`),
}]

const providerConfigurationError = (status) => {
  const error = new Error('VMF section generation requires a configured governed reasoning provider.')
  error.status = 409
  error.code = 'VMF_SECTION_REASONING_PROVIDER_UNAVAILABLE'
  error.details = { reason: status?.reason || 'PROVIDER_CONFIGURATION_INCOMPLETE' }
  return error
}

const fullEvidenceProjection = coverage => ({
  algorithm: coverage.algorithm, version: coverage.version, eligibleAcceptedCount: coverage.eligibleAcceptedCount,
  includedCount: coverage.includedCount, included: coverage.evidence.map(item => ({ evidenceObjectId: item.evidenceObjectId })),
  excludedCount: coverage.excludedCount, excludedReasonCounts: coverage.excludedCount > 0
    ? { COVERAGE_SYNTHESIS_BOUND: coverage.excludedCount } : {},
  selectedCoverageAreas: coverage.dimensionCoverage.filter(item => item.selectedCount > 0).map(item => item.dimensionKey),
  gaps: coverage.dimensionCoverage.filter(item => item.selectedCount === 0).map(item => `NO_${item.dimensionKey.toUpperCase()}_EVIDENCE`),
  dimensionCoverage: coverage.dimensionCoverage, allEvidenceHash: coverage.allEvidenceHash, selectedEvidenceHash: coverage.selectedEvidenceHash,
})

const buildProviderProposalEligibility = (hasCitations = true) => ({
  eligible: hasCitations,
  status: hasCitations ? 'ELIGIBLE' : 'INSUFFICIENT_EVIDENCE',
  messages: [{ severity: hasCitations ? 'INFO' : 'WARNING', message: hasCitations
    ? 'Governed provider reasoning is schema-valid and cited to admitted source assertions. Human review is required; this does not establish independent truth or complete business context.'
    : 'Package-declared output is schema-valid but has no validated native citations. Source-backed readiness is not established.' }],
})

export const prepareRuntimeSectionEvidenceQualificationContext = (args = {}) => {
  const { actionKey, frameworkPackage, frameworkState = {}, section, sectionExecutionContract } = args
  const sectionKey = text(section?.sectionKey || section?.key).toLowerCase()
  const runtimePath = text(section?.runtimePath).toLowerCase()
  const declarations = Array.isArray(sectionExecutionContract?.reasoningArtefacts)
    ? validateReasoningArtefactDeclarations({ frameworkPackage, declarations: sectionExecutionContract.reasoningArtefacts })
    : resolvePackageReasoningArtefacts({ frameworkPackage, sectionKey, actionKey })
  const legacy = requiresVmfSectionReasoning({ frameworkPackage, sectionKey, runtimePath })
  if (!declarations.length && !legacy) return null
  const evidencePack = frameworkState.evidence_pack || frameworkState.evidencePack || {}
  let base, coverage, admittedEvidenceIds, evidenceObjects
  const acceptedIds = new Set(getAcceptedDiscoveryEvidenceObjects(evidencePack).map(row => text(row.evidenceObjectId)))
  evidenceObjects = (Array.isArray(evidencePack.evidenceObjects) ? evidencePack.evidenceObjects : [])
    .filter(row => acceptedIds.has(text(row?.evidenceObjectId)))
  // Generic declared schemas may describe non-evidence outputs. Their valid
  // shape alone never establishes source-backed review eligibility.
  const genericWithoutNative = declarations.length > 0 && !legacy && acceptedIds.size === 0
  coverage = genericWithoutNative ? null : buildVmfSectionReasoningCoverage({ evidenceObjects, sectionKey })
  if (coverage && coverage.includedCount !== acceptedIds.size) {
    const error = new Error('Accepted evidence could not be resolved completely to its stored records.')
    error.status = 409
    error.code = 'VMF_SECTION_REASONING_EVIDENCE_MISSING'
    throw error
  }
  admittedEvidenceIds = coverage ? coverage.evidence.map(row => row.evidenceObjectId) : []
  const evidenceQualifications = buildRuntimeSectionEvidenceQualifications({ evidenceObjects,
    sourceRegistry: evidencePack.sourceRegistry || [], lineageSources: evidencePack.lineage?.sources || [], admittedEvidenceIds })
  let evidence
  if (declarations.length) {
    base = buildEnrichedGeneratedSection(args)
    // Qualification validation above resolves unique native owners; never substitute summary text for their passages.
    const records = new Map(evidenceObjects.filter(row => row).map(row => [text(row.evidenceObjectId), row]))
    evidence = admittedEvidenceIds.map(evidenceObjectId => {
      const record = records.get(evidenceObjectId)
      if (typeof record?.extractedFact !== 'string' || !record.extractedFact.trim()) {
        throw Object.assign(new Error('Selected section evidence has no valid passage.'), {
          status: 409, code: 'SECTION_REASONING_EVIDENCE_INVALID',
        })
      }
      return { evidenceObjectId, sourceId: text(record.sourceId), extractedFact: record.extractedFact }
    })
    if (coverage) base = { ...base, generated: { ...base.generated, evidenceHash: hashSectionInput({
      version: 'package-full-native-evidence-v1', allEvidenceHash: coverage.allEvidenceHash,
      selectedEvidenceHash: coverage.selectedEvidenceHash, evidence,
    }) } }
  }
  return { branch: declarations.length ? 'PACKAGE' : 'VMF', declarations, base, coverage, admittedEvidenceIds,
    ...(declarations.length ? { evidence } : {}),
    evidenceQualifications, evidenceQualificationHash: hashSectionInput(evidenceQualifications),
    evidenceQualificationContractVersion: SECTION_EVIDENCE_QUALIFICATION_VERSION }
}

const buildPackageReasonedGeneratedSection = async ({
  actorUserId,
  runtimeInstance,
  frameworkPackage,
  generatedAt,
  input,
  providerRuntime,
  section,
  sectionExecutionContract,
  declarations,
  preparedContext,
} = {}) => {
  const runtime = await resolveSectionProvider(runtimeInstance, providerRuntime)
  if (runtime?.status?.configured !== true || typeof runtime.providerAdapter !== 'function') {
    throw providerConfigurationError(runtime?.status)
  }
  const { base, coverage, admittedEvidenceIds: evidenceIds, evidenceQualifications, evidenceQualificationHash, evidence } = preparedContext
  const providerResult = await runtime.providerAdapter({
    spendScope: sectionSpendScope(runtimeInstance, actorUserId),
    providerContext: {
      evidenceQualifications,
      evidence,
      ...(coverage ? { reasoningCoverage: fullEvidenceProjection(coverage) } : {}),
      contractVersion: REASONING_ARTEFACT_CONTRACT_VERSION,
      framework: {
        frameworkKey: text(frameworkPackage?.frameworkKey),
        packageKey: text(frameworkPackage?.packageKey),
        packageVersion: text(frameworkPackage?.version),
      },
      section: {
        sectionKey: text(section?.sectionKey || section?.key),
        runtimePath: text(section?.runtimePath),
        label: text(sectionExecutionContract?.sectionIdentity?.label),
        purpose: text(sectionExecutionContract?.sectionIdentity?.purpose),
      },
      additionalContext: text(input).slice(0, MAX_ADDITIONAL_CONTEXT_CHARS),
      reasoningArtefactDeclarations: declarations,
      baseGenerated: {
        content: base.generated.content,
        summary: base.generated.summary,
        inputHash: base.generated.inputHash,
        evidenceHash: base.generated.evidenceHash,
        dependencyHash: base.generated.dependencyHash,
      },
    },
    allowedEvidenceIds: evidenceIds,
    reasoningArtefactDeclarations: declarations,
  })
  const { output, evidenceRefs } = validatePackageReasoningEvidence({ candidate: providerResult.output, declarations,
    allowedEvidenceIds: evidenceIds, requireCitations: false })
  const artefacts = buildReasoningArtefactOutputs({
    candidate: output,
    declarations,
    packageKey: frameworkPackage?.packageKey,
    packageVersion: frameworkPackage?.version,
    sectionKey: section?.sectionKey || section?.key,
    stateSectionKey: lastPathSegment(section?.runtimePath, section?.sectionKey || section?.key),
    inputHash: base.generated.inputHash,
    evidenceHash: base.generated.evidenceHash,
    dependencyHash: base.generated.dependencyHash,
    sectionContractHash: sectionExecutionContract?.sectionContractHash,
    generatedAt,
  })
  const sections = declarations.filter(declaration => Object.hasOwn(artefacts.values, declaration.artefactKey)).map(declaration => {
    const value = artefacts.values[declaration.artefactKey]
    return { heading: declaration.label, body: value && typeof value === 'object' && !Array.isArray(value)
      && Object.keys(value).join() === 'value' && typeof value.value === 'string' ? value.value : JSON.stringify(value, null, 2), bullets: [] }
  })
  const content = sections.map(item => `${item.heading}\n\n${item.body}`).join('\n\n')
  if (Array.from(content).length > 8000 || byteLength(artefacts.values) > MAX_SECTION_INTELLIGENCE_BYTES) {
    throw Object.assign(new Error('Package section presentation exceeds its existing persistence bound.'), {
      status: 409, code: 'VMF_SECTION_REASONING_OUTPUT_TOO_LARGE' })
  }
  const summary = evidenceRefs.length
    ? `Package-declared reasoning supplied for human review against ${evidenceIds.length} accepted evidence items.`
    : 'Package-declared output supplied for inspection. No validated native citations were supplied; source-backed readiness is not established.'
  const truthEligibility = buildProviderProposalEligibility(evidenceRefs.length > 0)
  const boundaries = [...base.generated.generationBoundaries.filter(message => message !== 'Evidence is not sufficient to derive this section safely.'),
    'This package-declared reasoning is a proposal for human review. Unstated goals, metrics and source qualifications remain unknown.']
  const projection = coverage ? fullEvidenceProjection(coverage) : base.generated.evidenceProjection
  const coverageReceipt = { ...projection }; delete coverageReceipt.included
  const cited = evidence.filter(item => evidenceRefs.includes(item.evidenceObjectId))
  const sourceRefs = cited.map(item => ({ refKey: item.evidenceObjectId, label: item.evidenceObjectId,
    type: 'DISCOVERY_EVIDENCE_OBJECT', safeDisplay: item.extractedFact }))
  const generated = {
    ...base.generated,
    content, summary, sections, truthEligibility, generationBoundaries: boundaries,
    supportingEvidenceRefs: evidenceRefs, evidenceProjection: projection,
    boundedContextHash: hashSectionInput({ boundedContextHash: base.generated.boundedContextHash, evidenceQualificationHash, evidence }),
    // Package-declared artefacts may be authored against the existing
    // sectionIntelligence envelope. Preserve that source location alongside
    // the canonical reasoningArtefacts projection so generation, readiness,
    // and handoff resolve the same contract.
    sectionIntelligence: {
      ...artefacts.values,
    },
    reasoningArtefacts: artefacts.values,
    reasoningArtefactReceipts: artefacts.receipts,
    generator: {
      ...base.generated.generator,
      mode: 'GOVERNED_PACKAGE_REASONING',
      projectionContractVersion: PROVIDER_SECTION_PROJECTION_CONTRACT_VERSION,
      adapter: REASONING_ARTEFACT_CONTRACT_VERSION,
      provider: runtime.providerDescriptor || providerResult.provider,
      reasoningArtefactKeys: declarations.map((declaration) => declaration.artefactKey),
      providerMetadata: providerResult.metadata,
      evidenceQualificationHash,
      evidenceQualificationContractVersion: SECTION_EVIDENCE_QUALIFICATION_VERSION,
    },
  }
  return {
    generated,
    intelligence: {
      ...base.intelligence,
      truthEligibility,
      sourceProjection: { summary, themes: [], generatedAt, projectionHash: generated.evidenceHash },
      generationBoundaries: boundaries.map(message => base.intelligence.generationBoundaries.find(item => item.message === message)
        || { severity: 'INFO', message }),
      supportingEvidence: cited.map(item => ({ refKey: item.evidenceObjectId, label: item.evidenceObjectId,
        summary: item.extractedFact, type: 'DISCOVERY_EVIDENCE_OBJECT' })),
      boundedContext: { ...base.intelligence.boundedContext, evidenceHash: generated.evidenceHash,
        boundedContextHash: generated.boundedContextHash },
      tokenSafety: { ...base.intelligence.tokenSafety, tokenClass: 'B_LIGHT_SYNTHESIS', boundedContextHash: generated.boundedContextHash },
      scopedEvidence: { ...base.intelligence.scopedEvidence, sourceRefs, evidenceHash: generated.evidenceHash, projection: coverageReceipt },
      reasoningCoverage: coverageReceipt,
      displayProjection: { ...base.intelligence.displayProjection,
        suggestedFromDiscovery: { title: 'Admitted source evidence', summary, bullets: [], evidenceScope: 'Accepted evidence is supplied for interpretation; review does not independently verify source assertions.' },
        generatedInsight: { title: 'Generated Insight', summary, sections },
        supportingEvidence: { title: 'Referenced evidence', items: cited.map(item => `${item.evidenceObjectId}: ${item.extractedFact}`) },
        boundaries: { title: 'Boundaries / Not Assumed', items: boundaries },
        confidence: { label: 'Unassessed', signals: ['Human review is required. Source assertion truth is not independently established.'] } },
      reasoningArtefacts: Object.keys(artefacts.receipts).map((artefactKey) => artefacts.receipts[artefactKey]),
    },
  }
}

export const buildReasonedGeneratedSection = async ({
  actionKey,
  actorUserId,
  dependencySectionKeys = [],
  frameworkPackage,
  frameworkState = {},
  generatedAt,
  input,
  providerRuntime,
  runtimeInstance,
  section,
  sectionExecutionContract,
} = {}) => {
  const sectionKey = text(section?.sectionKey || section?.key).toLowerCase()
  const runtimePath = text(section?.runtimePath).toLowerCase()
  const preparedContext = prepareRuntimeSectionEvidenceQualificationContext({ actionKey, actorUserId, dependencySectionKeys,
    frameworkPackage, frameworkState, generatedAt, input, runtimeInstance, section, sectionExecutionContract })
  const declaredArtefacts = preparedContext?.declarations || []
  if (preparedContext?.branch === 'PACKAGE') {
    return buildPackageReasonedGeneratedSection({
      actionKey,
      actorUserId,
      dependencySectionKeys,
      frameworkPackage,
      frameworkState,
      generatedAt,
      input,
      providerRuntime,
      runtimeInstance,
      section,
      sectionExecutionContract,
      declarations: declaredArtefacts,
      preparedContext,
    })
  }
  if (!preparedContext) {
    return buildEnrichedGeneratedSection({
      actionKey,
      actorUserId,
      dependencySectionKeys,
      frameworkPackage,
      frameworkState,
      generatedAt,
      input,
      runtimeInstance,
      section,
      sectionExecutionContract,
    })
  }

  const supportAssets = Array.isArray(sectionExecutionContract?.runtimeSupportAssets)
    ? sectionExecutionContract.runtimeSupportAssets
    : []
  if (supportAssets.length === 0) throw providerConfigurationError({ reason: 'RUNTIME_SUPPORT_ASSETS_MISSING' })
  const { coverage, evidenceQualifications, evidenceQualificationHash } = preparedContext
  const runtime = await resolveSectionProvider(runtimeInstance, providerRuntime)
  if (runtime?.status?.configured !== true || typeof runtime.providerAdapter !== 'function') {
    throw providerConfigurationError(runtime?.status)
  }

  const providerContext = {
    evidenceQualifications,
    contractVersion: VMF_SECTION_REASONING_CONTRACT_VERSION,
    framework: {
      frameworkKey: text(frameworkPackage?.frameworkKey),
      packageKey: text(frameworkPackage?.packageKey),
      packageVersion: text(frameworkPackage?.version),
    },
    section: {
      sectionKey,
      runtimePath,
      label: text(sectionExecutionContract?.sectionIdentity?.label),
      purpose: text(sectionExecutionContract?.sectionIdentity?.purpose),
    },
    additionalContext: text(input).slice(0, MAX_ADDITIONAL_CONTEXT_CHARS),
    supportAssets: supportAssets.map((asset) => ({
      assetKey: asset.assetKey,
      assetType: asset.assetType,
      contentHash: asset.contentHash,
      content: asset.content,
    })),
    reasoningCoverage: coverage,
  }
  const providerResult = await runtime.providerAdapter({
    spendScope: sectionSpendScope(runtimeInstance, actorUserId),
    providerContext,
    allowedEvidenceIds: coverage.evidence.map((item) => item.evidenceObjectId),
  })
  if (byteLength(providerResult.output) > MAX_SECTION_INTELLIGENCE_BYTES) {
    const error = new Error('VMF section intelligence exceeds the persistence bound.')
    error.status = 409
    error.code = 'VMF_SECTION_REASONING_OUTPUT_TOO_LARGE'
    throw error
  }
  const sectionIntelligence = validateRuntimeSectionIntelligence(providerResult.output, {
    allowedEvidenceIds: coverage.evidence.map(item => item.evidenceObjectId),
  })
  const truthEligibility = buildProviderProposalEligibility()

  const base = buildEnrichedGeneratedSection({
    actionKey,
    actorUserId,
    dependencySectionKeys,
    evidenceProjectionMaxItems: 10,
    frameworkPackage,
    frameworkState,
    generatedAt,
    input,
    runtimeInstance,
    section,
    sectionExecutionContract,
  })
  const sections = buildRendererSections(sectionIntelligence, providerContext.section.label)
  const assetHashes = supportAssets.map((asset) => asset.contentHash).sort()
  const evidenceHash = coverage.allEvidenceHash
  const boundedContextHash = hashSectionInput({
    contractVersion: VMF_SECTION_REASONING_CONTRACT_VERSION,
    evidenceHash,
    selectedEvidenceHash: coverage.selectedEvidenceHash,
    assetHashes,
    inputHash: base.generated.inputHash,
    dependencyHash: base.generated.dependencyHash,
    sectionContractHash: sectionExecutionContract.sectionContractHash,
    evidenceQualificationHash,
  })
  const generated = {
    ...base.generated,
    // Keep the complete narrative within the existing per-string storage bound.
    // Claims, commercial interpretation and handoff remain in the structured fields.
    content: sectionIntelligence.sectionNarrative,
    summary: sectionIntelligence.sectionSummary,
    truthEligibility,
    sections,
    sectionIntelligence,
    ...(declaredArtefacts.length > 0
      ? (() => {
          const artefacts = buildReasoningArtefactOutputs({
            candidate: sectionIntelligence,
            declarations: declaredArtefacts,
            packageKey: frameworkPackage?.packageKey,
            packageVersion: frameworkPackage?.version,
            sectionKey,
            stateSectionKey: lastPathSegment(runtimePath, sectionKey),
            inputHash: base.generated.inputHash,
            evidenceHash,
            dependencyHash: base.generated.dependencyHash,
            sectionContractHash: sectionExecutionContract.sectionContractHash,
            generatedAt,
          })
          return { reasoningArtefacts: artefacts.values, reasoningArtefactReceipts: artefacts.receipts }
        })()
      : {}),
    supportingEvidenceRefs: sectionIntelligence.sourceTraceability,
    evidenceProjection: fullEvidenceProjection(coverage),
    generationBoundaries: sectionIntelligence.evidenceBoundaries.map((item) => item.boundary),
    evidenceHash,
    boundedContextHash,
    generator: {
      ...base.generated.generator,
      mode: 'GOVERNED_PROVIDER_SECTION_REASONING',
      projectionContractVersion: PROVIDER_SECTION_PROJECTION_CONTRACT_VERSION,
      adapter: VMF_SECTION_REASONING_CONTRACT_VERSION,
      provider: runtime.providerDescriptor || providerResult.provider,
      supportAssetHashes: assetHashes,
      providerMetadata: providerResult.metadata,
      evidenceQualificationHash,
      evidenceQualificationContractVersion: SECTION_EVIDENCE_QUALIFICATION_VERSION,
    },
  }
  const citedEvidenceIds = new Set(sectionIntelligence.sourceTraceability)
  const referencedEvidence = coverage.evidence.filter((item) => citedEvidenceIds.has(item.evidenceObjectId))
  // Keep the full admission manifest once, on generated.evidenceProjection.
  // Display and handoff receipts need its counts/hashes, not repeated copies.
  const coverageReceipt = { ...generated.evidenceProjection }
  delete coverageReceipt.included
  const intelligence = {
    ...base.intelligence,
    truthEligibility,
    sourceProjection: { summary: generated.summary, themes: [], generatedAt, projectionHash: evidenceHash },
    generationBoundaries: generated.generationBoundaries.map(message => ({ severity: 'INFO', message })),
    supportingEvidence: referencedEvidence.map(item => ({ refKey: item.evidenceObjectId, label: item.evidenceObjectId,
      summary: item.excerpt, type: 'DISCOVERY_EVIDENCE_OBJECT' })),
    boundedContext: { ...base.intelligence.boundedContext, evidenceHash, boundedContextHash },
    tokenSafety: { ...base.intelligence.tokenSafety, tokenClass: 'B_LIGHT_SYNTHESIS', boundedContextHash },
    displayProjection: {
      ...base.intelligence.displayProjection,
      suggestedFromDiscovery: { title: 'Admitted source evidence', summary: generated.summary, bullets: [],
        evidenceScope: 'Accepted evidence is supplied for interpretation; review does not independently verify source assertions.' },
      generatedInsight: {
        title: 'Generated Insight',
        summary: generated.summary,
        sections: generated.sections,
      },
      supportingEvidence: {
        title: 'Referenced Evidence',
        items: referencedEvidence.map((item) => `${item.evidenceObjectId}: ${item.excerpt}`),
      },
      boundaries: {
        title: 'Boundaries / Not Assumed',
        items: generated.generationBoundaries,
      },
      confidence: { label: 'Unassessed', signals: ['Human review is required. Source assertion truth is not independently established.'] },
    },
    scopedEvidence: {
      ...base.intelligence.scopedEvidence,
      sourceRefs: referencedEvidence.map((item) => ({
        refKey: item.evidenceObjectId,
        label: item.category || item.coverageArea || 'Accepted evidence',
        type: 'DISCOVERY_EVIDENCE_OBJECT',
        safeDisplay: item.excerpt,
      })),
      evidenceHash,
      projection: coverageReceipt,
    },
    reasoningCoverage: coverageReceipt,
  }
  return { generated, intelligence }
}

export default {
  VMF_SECTION_REASONING_CONTRACT_VERSION,
  buildCustomerContextReasoningCoverage,
  buildVmfSectionReasoningCoverage,
  buildReasonedGeneratedSection,
}
