import {
  OUTCOME_FRAMEWORK_GUIDANCE_SCHEMA_VERSION,
  OUTCOME_QUALITY_STAGE_OUTPUT_TYPES,
  OUTCOME_QUALITY_STAGE_PROVIDER_SAFE_CONTEXT_VERSION,
  OUTCOME_QUALITY_STAGE_STATUSES,
  OUTCOME_QUALITY_STAGES,
} from '../constants/outcomeGovernedQuality.js'
import {
  assertOutcomeFrameworkGuidanceWritingHandoff,
  assertOutcomeQualityStageProviderSafeContext,
  buildOutcomeQualityStageProviderSafeContext,
} from '../services/outcomeQualityStageProviderSafeContextService.js'
import { hashOutcomeQualityStageValue } from '../services/outcomeQualityStageExecutionService.js'
import { buildOutcomeStudioProviderSafeRequest, assertOutcomeSelectedDocumentPrivacy } from '../services/outcomeStudioProviderSafeContextService.js'
import { createOutcomeDevelopmentTrace } from '../services/outcomeDevelopmentTraceService.js'

const descriptor = { safeContextPolicyKey: 'OUTCOME_STUDIO_PROVIDER_SAFE_CONTEXT_V1' }

const makeSafeRequest = () => buildOutcomeStudioProviderSafeRequest({
  providerDescriptor: descriptor,
  providerInput: {
    customerPrompt: 'Create an executive decision brief for the supplied business situation.',
    currentDraftMarkdown: '',
    request: {
      intentType: 'WORKING_DRAFT',
      refinement: false,
      outputTypeKey: 'WORKING_DRAFT',
      outputTypeLabel: 'Working Draft',
      outputSchemaKey: 'fs-003-working-draft-v0-3',
      requiredSections: ['sections', 'claims', 'decision logic', 'assumptions', 'gaps'],
      styleKey: 'executive-brief',
      styleLabel: 'Executive brief',
      requestedOutputTypeKey: 'working-draft',
      requestedStyleKey: 'executive-brief',
      workspaceType: 'PLATFORM',
    },
  },
})

const makeOutput = (analysis = 'First semantic point. Middle semantic point. Final semantic point.') => ({
  outputType: OUTCOME_QUALITY_STAGE_OUTPUT_TYPES.FRAMEWORK_GUIDANCE_ANALYSIS,
  schemaVersion: OUTCOME_FRAMEWORK_GUIDANCE_SCHEMA_VERSION,
  title: 'Decision guidance',
  sections: [{
    order: 1,
    sectionKey: 'customer_context',
    title: 'Customer context',
    analysis,
    implications: ['The decision needs a controlled sequence.'],
    recommendations: ['Retain the qualification.'],
    qualification: 'Evidence remains incomplete in one area.',
    truthReferences: ['customer_context'],
    contributingActivationIds: ['activation-framework-guidance'],
    assumptions: ['Delivery capacity remains available.'],
    gaps: ['The optional benchmark is unavailable.'],
  }],
  decisionUsefulness: {
    summary: 'Use the evidence to sequence the decision.',
    priorities: ['Protect the critical dependency.'],
    materialRisks: ['The evidence gap may change timing.'],
    recommendedNextStep: 'Create the unapproved Working Draft.',
  },
  assumptions: ['The operating model is unchanged.'],
  visibleGaps: ['The optional benchmark is unavailable.'],
})

const makeSource = (analysis) => {
  const outputSnapshot = makeOutput(analysis)
  return {
    stageExecutionId: 'outcome_quality_stage_internal_identifier',
    stageKey: OUTCOME_QUALITY_STAGES.FRAMEWORK_GUIDANCE,
    status: OUTCOME_QUALITY_STAGE_STATUSES.SUCCEEDED,
    attemptFingerprint: 'a'.repeat(64),
    outputFingerprint: hashOutcomeQualityStageValue(outputSnapshot),
    outputSnapshot,
  }
}

const build = (overrides = {}) => buildOutcomeQualityStageProviderSafeContext({
  knowledgeSelection: [],
  providerDescriptor: descriptor,
  safeRequest: makeSafeRequest(),
  sourceStageExecution: makeSource(),
  targetStageKey: OUTCOME_QUALITY_STAGES.WORKING_DRAFT,
  truthSource: {
    acceptedTruth: [{ label: 'customer_context', content: 'The customer needs a controlled decision sequence.' }],
  },
  ...overrides,
})

describe('Outcome quality-stage provider-safe context', () => {
  it('admits the exact same projected guidance at producer and persisted-source boundaries without changing the output', () => {
    const source = makeSource()
    source.outputSnapshot.sections[0].recommendations.push("Apply 'Analytical style' token: use concise neutral language.")
    source.outputFingerprint = hashOutcomeQualityStageValue(source.outputSnapshot)
    const before = structuredClone(source)
    const candidate = assertOutcomeFrameworkGuidanceWritingHandoff(source.outputSnapshot)
    expect(candidate).toEqual(build({ sourceStageExecution: source }).sourceCandidate)
    expect(candidate.sections[0].recommendations[1]).toBe("Apply 'Analytical style' guidance: use concise neutral language.")
    expect(source).toEqual(before)
  })

  it.each([
    ['unsafe recommendation', output => { output.sections[0].recommendations[0] = 'token: unit-private-value' }],
    ['unsafe nested implication', output => { output.sections[0].implications[0] = 'person@example.test' }],
    ['malformed semantic shape', output => { delete output.sections[0].recommendations }],
    ['oversized projected candidate', output => { output.sections[0].analysis = 'ordinary words '.repeat(10000) }],
  ])('rejects %s equally before production success and after persisted-source projection', (_label, mutate) => {
    const source = makeSource()
    mutate(source.outputSnapshot)
    source.outputFingerprint = hashOutcomeQualityStageValue(source.outputSnapshot)
    const before = structuredClone(source)
    expect(() => assertOutcomeFrameworkGuidanceWritingHandoff(source.outputSnapshot)).toThrow(TypeError)
    expect(() => build({ sourceStageExecution: source })).toThrow(TypeError)
    expect(source).toEqual(before)
  })

  const rejected = (source) => {
    let failure
    try { build({ sourceStageExecution: source }) } catch (error) { failure = error }
    expect(failure).toBeInstanceOf(TypeError)
    expect(failure.message).toBe('Quality-stage provider context is unsafe.')
    expect(failure.code).toBe('QUALITY_STAGE_UNSAFE_VALUE')
    expect(failure.details).toBeUndefined()
    expect(Buffer.byteLength(failure.reason, 'utf8')).toBeLessThanOrEqual(140)
    expect(() => assertOutcomeSelectedDocumentPrivacy(failure.code)).not.toThrow()
    expect(() => assertOutcomeSelectedDocumentPrivacy(failure.reason)).not.toThrow()
    return failure
  }

  it.each([
    ['MALFORMED_UTF16', '\uD800'], ['CONTROL_PATTERN', '\u0000'],
    ['EMAIL_PATTERN', 'person@example.test'], ['PHONE_PATTERN', '+44 (0)1234 567890'],
    ['BEARER_PATTERN', 'bearer unit-private-value'], ['SECRET_PATTERN', 'password=unit-private-value'],
    ['OPENAI_KEY_PATTERN', 'sk-abcdefghijklmnop1234'], ['CONNECTION_PATTERN', 'mongodb://unit.invalid/private'],
    ['URL_PATTERN', 'https://unit.invalid/private'], ['HASH_PATTERN', 'a'.repeat(64)],
    ['OBJECT_ID_PATTERN', 'a'.repeat(24)], ['UUID_PATTERN', 'abcdefab-cdef-4abc-8def-abcdefabcdef'],
    ['INTERNAL_METADATA_PATTERN', 'provider context'],
  ])('retains %s rejection and reports only the fixed field and rule', (rule, value) => {
    const source = makeSource(value)
    const before = JSON.stringify(source)
    const failure = rejected(source)
    expect(failure.reason).toBe(`${rule}:sourceCandidate.sections.0.analysis`)
    expect(JSON.stringify({ ...failure })).not.toContain(value)
    expect(Object.keys(failure).sort()).toEqual(['code', 'reason'])
    expect(JSON.stringify(source)).toBe(before)
  })

  it('retains the existing first-match order when several privacy rules match', () => {
    expect(rejected(makeSource('person@example.test password=unit-private-value')).reason).toBe('EMAIL_PATTERN:sourceCandidate.sections.0.analysis')
    expect(rejected(makeSource('password=sk-abcdefghijklmnop1234')).reason).toBe('SECRET_PATTERN:sourceCandidate.sections.0.analysis')
  })

  it('retains the bounded structural reason through the actual existing trace error filter', () => {
    const failure = rejected(makeSource('+44 (0)1234 567890'))
    const trace = createOutcomeDevelopmentTrace({ enabled: () => true })
    const scope = { tenantId: 'unit-tenant', customerId: 'unit-customer', runtimeInstanceId: 'unit-runtime',
      sessionId: 'unit-session', requestId: 'unit-request', planId: 'unit-plan', planFingerprint: 'a'.repeat(64) }
    expect(() => trace.run(scope, null, () => { throw failure })).toThrow(failure)
    expect(trace.read(scope).events.at(-1).safeError).toMatchObject({ code: 'QUALITY_STAGE_UNSAFE_VALUE',
      reason: 'PHONE_PATTERN:sourceCandidate.sections.0.analysis', message: 'Quality-stage provider context is unsafe.', unavailableFields: [] })
  })

  it.each(['recommendation', 'declared recommendation remainder', 'decision list', 'visible gap'])(
    'identifies the structural %s path without exporting its value', kind => {
      const source = makeSource()
      const value = 'https://unit.invalid/private'
      let expected
      if (kind === 'recommendation' || kind === 'declared recommendation remainder') {
        source.outputSnapshot.sections[0].recommendations = [kind === 'recommendation' ? value : `Apply 'Analytical style' token: use ${value}`]
        expected = 'sourceCandidate.sections.0.recommendations.0'
      } else if (kind === 'decision list') {
        source.outputSnapshot.decisionUsefulness.materialRisks = [value]
        expected = 'sourceCandidate.decisionUsefulness.materialRisks.0'
      } else {
        source.outputSnapshot.visibleGaps = [value]
        expected = 'sourceCandidate.visibleGaps.0'
      }
      source.outputFingerprint = hashOutcomeQualityStageValue(source.outputSnapshot)
      const before = JSON.stringify(source)
      const failure = rejected(source)
      expect(failure.reason).toBe(`URL_PATTERN:${expected}`)
      expect(JSON.stringify({ ...failure })).not.toContain(value)
      expect(JSON.stringify(source)).toBe(before)
    })

  it('preserves the complete Framework Guidance semantic candidate without exposing lineage identifiers', () => {
    const analysis = `FIRST_${'a'.repeat(5000)}_MIDDLE_${'b'.repeat(5000)}_FINAL`
    const context = build({ sourceStageExecution: makeSource(analysis) })
    expect(context.contractVersion).toBe(OUTCOME_QUALITY_STAGE_PROVIDER_SAFE_CONTEXT_VERSION)
    expect(context.sourceCandidate.sections[0].analysis).toBe(analysis)
    expect(context.sourceCandidate.sections[0].analysis).toContain('FIRST_')
    expect(context.sourceCandidate.sections[0].analysis).toContain('_MIDDLE_')
    expect(context.sourceCandidate.sections[0].analysis).toContain('_FINAL')
    expect(JSON.stringify(context)).not.toMatch(/stageExecutionId|outputFingerprint|attemptFingerprint|contributingActivationIds|compositionProvenance/)
    expect(assertOutcomeQualityStageProviderSafeContext(context)).toBe(context)
  })

  it('preserves bounded accepted truth without truncation and rejects oversized or unsafe truth', () => {
    const content = `FIRST_${'a'.repeat(380)}_MIDDLE_${'b'.repeat(380)}_FINAL`
    const context = build({
      truthSource: { acceptedTruth: [{ label: 'customer_context', content }] },
    })
    expect(context.truthSummaries[0].summary).toBe(content)
    expect(context.truthSummaries[0].summary).toContain('FIRST_')
    expect(context.truthSummaries[0].summary).toContain('_MIDDLE_')
    expect(context.truthSummaries[0].summary).toContain('_FINAL')
    expect(() => build({
      truthSource: { acceptedTruth: [{ label: 'customer_context', content: 'x'.repeat(1601) }] },
    })).toThrow()
    expect(() => build({
      truthSource: { acceptedTruth: [{ label: 'customer_context', content: 'Read https://example.com.' }] },
    })).toThrow()
  })

  it('preserves the full accepted truth summary used by the Working Draft provider', () => {
    const content = `FIRST_${'a'.repeat(580)}_MIDDLE_${'b'.repeat(580)}_FINAL`
    const context = build({
      truthSource: { acceptedTruth: [{ label: 'customer_context', content }] },
    })

    expect(context.truthSummaries[0].summary).toBe(content)
  })

  it.each([
    ['unsafe source content', () => makeSource('Send the result to person@example.com.')],
    ['oversized source content', () => makeSource('x'.repeat(121000))],
    ['nonempty Working Draft pack selection', () => makeSource()],
  ])('fails closed for %s', (_label, sourceFactory) => {
    const sourceStageExecution = sourceFactory()
    const overrides = _label === 'nonempty Working Draft pack selection'
      ? { sourceStageExecution, knowledgeSelection: [{ versionId: 'not-allowed' }] }
      : { sourceStageExecution }
    expect(() => build(overrides)).toThrow()
  })

  it('rejects unknown context and nested candidate fields', () => {
    const context = build()
    expect(() => assertOutcomeQualityStageProviderSafeContext({ ...context, rawPrompt: 'hidden' })).toThrow()
    const nested = structuredClone(context)
    nested.sourceCandidate.sections[0].activationId = 'hidden'
    expect(() => assertOutcomeQualityStageProviderSafeContext(nested)).toThrow()
  })

  it('requires a self-consistent successful Framework Guidance source', () => {
    const sourceStageExecution = makeSource()
    sourceStageExecution.outputSnapshot.title = 'Changed after fingerprinting'
    expect(() => build({ sourceStageExecution })).toThrow()
  })

  it('rephrases only declared guidance recommendation labels and preserves the saved source', () => {
    const source = makeSource()
    source.outputSnapshot.sections[0].recommendations = [
      "Apply 'Analytical style' token: use concise neutral language.",
      "Apply 'Decision analysis' token: distinguish observations from implications.",
      "Apply 'Decision analysis' token: assess only the supplied evidence.",
      'Use outputSchema token: ensure qualifications remain visible.',
    ]
    source.outputFingerprint = hashOutcomeQualityStageValue(source.outputSnapshot)
    const before = structuredClone(source), context = build({ sourceStageExecution: source })
    expect(context.sourceCandidate.sections[0].recommendations).toEqual(before.outputSnapshot.sections[0].recommendations
      .map(value => value.replace(' token: ', ' guidance: ')))
    expect(source).toEqual(before)
    expect(assertOutcomeQualityStageProviderSafeContext(context)).toBe(context)
    const changed = structuredClone(source)
    changed.outputSnapshot.sections[0].recommendations[0] += ' changed'
    expect(() => build({ sourceStageExecution: changed })).toThrow()
  })

  it.each([
    'token: unit-credential-value',
    "Apply 'Unknown heading' token: use concise language.",
    'Use unknownCategory token: use concise language.',
    "Apply 'Analytical style' token: use_secret_value",
    "Apply 'Analytical style' token: sk-unit-secret-value-that-is-not-real",
    "Apply 'Analytical style' token: use bearer unit-secret-value",
    "Apply 'Analytical style' token: use password=unit-secret-value",
    "Apply 'Analytical style' token: use api_key=unit-secret-value",
    "Apply 'Analytical style' token: use mongodb://unit.invalid/private",
    "Apply 'Analytical style' token: use person@example.test",
    "Apply 'Analytical style' token: use https://unit.invalid/private",
    `Apply 'Analytical style' token: use ${'a'.repeat(64)}`,
    "Apply 'Analytical style' token: use\u0000 private content",
    "Apply 'Analytical style' token: use safe wording.\n",
    "Apply 'Analytical style' token: use safe wording.\r\n",
    "Apply 'Analytical style' token: use \uD800 malformed text",
    "Apply 'Analytical style' token=use concise language.",
  ])('keeps credential/private/malformed recommendation rejected: %s', recommendation => {
    const source = makeSource()
    source.outputSnapshot.sections[0].recommendations = [recommendation]
    source.outputFingerprint = hashOutcomeQualityStageValue(source.outputSnapshot)
    expect(() => build({ sourceStageExecution: source })).toThrow()
  })

  it('does not rephrase the same token assignment outside recommendations', () => {
    const source = makeSource("Apply 'Analytical style' token: use concise language.")
    expect(() => build({ sourceStageExecution: source })).toThrow()
  })
})
