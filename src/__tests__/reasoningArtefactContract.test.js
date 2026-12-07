import { describe, expect, jest, test } from '@jest/globals'

import {
  buildReasoningArtefactOutputs,
  projectHandoffReasoningArtefacts,
  resolvePackageReasoningArtefacts,
  validateReasoningArtefactCandidate,
  validateReasoningArtefactDeclarations,
} from '../services/reasoningArtefactContractService.js'
import { buildIntermediateReasoningManifest } from '../services/outcomeStudioEvidenceCompositionService.js'
import { buildReasonedGeneratedSection } from '../services/runtimeSectionReasoningService.js'
import { createOpenAiRuntimeSectionReasoningAdapter } from '../services/openAiRuntimeSectionReasoningAdapter.js'
import {
  SECTION_COMPLETENESS_BINDING,
  executeSectionValidationRules,
} from '../services/sectionValidationExecutorService.js'
import { validateGeneratedReasoningArtefactsForAcceptance } from '../services/runtimeStateMutationService.js'
import FrameworkPackage from '../models/FrameworkPackage.js'

const objectSchema = (property) => ({
  type: 'object',
  additionalProperties: false,
  required: [property],
  properties: { [property]: { type: 'string', minLength: 1 } },
})

const declaration = (artefactKey, {
  sectionKey = 'customer-context',
  sourcePath = `sectionIntelligence.${artefactKey}`,
  lifecycleStage = 'GENERATED',
  handoff = { eligible: true, mappingKey: artefactKey, targetPath: `outcome_studio.intermediate_reasoning.${artefactKey}` },
} = {}) => ({
  artefactKey,
  label: artefactKey,
  purpose: `Governed ${artefactKey}.`,
  required: true,
  lifecycleStage,
  sectionKeys: [sectionKey],
  workflowActionKeys: ['GENERATE_SECTION'],
  sourcePath,
  writePath: `framework_state.sections.customer_context.${lifecycleStage.toLowerCase()}.reasoningArtefacts.${artefactKey}`,
  schema: objectSchema('value'),
  validation: {
    currentnessFields: ['packageVersion', 'inputHash', 'evidenceHash', 'dependencyHash', 'sectionContractHash', 'generatedAt'],
    maxBytes: 4096,
  },
  handoff,
})

const packageWith = (reasoningArtefacts, frameworkKey = 'VMF') => ({
  frameworkKey,
  packageKey: `${frameworkKey.toLowerCase()}-fixture`,
  version: '3.1.6',
  sections: [{ sectionKey: 'customer-context', runtimePath: 'framework_state.sections.customer_context' }],
  reasoningArtefacts,
})

const context = {
  packageKey: 'vmf-fixture',
  packageVersion: '3.1.6',
  inputHash: 'a'.repeat(64),
  evidenceHash: 'b'.repeat(64),
  dependencyHash: 'c'.repeat(64),
  sectionContractHash: 'd'.repeat(64),
  generatedAt: '2026-09-07T12:00:00.000Z',
}

describe('package-declared reasoning artefact runtime contract', () => {
  test('canonical validation uses exact artefact keys when generation source paths collide with other keys', () => {
    const declarations = [
      declaration('proof', { sourcePath: 'sectionIntelligence.other' }),
      declaration('other', { sourcePath: 'sectionIntelligence.original' }),
    ]
    const args = { ...context, declarations, sectionKey: 'customer-context', stateSectionKey: 'customer_context' }
    const generated = buildReasoningArtefactOutputs({ ...args,
      candidate: { sectionIntelligence: { other: { value: 'A' }, original: { value: 'B' } } },
    })
    expect(generated.values).toEqual({ proof: { value: 'A' }, other: { value: 'B' } })
    expect(buildReasoningArtefactOutputs({ ...args, candidate: generated.values, canonicalCandidate: true })).toEqual(generated)
    expect(() => buildReasoningArtefactOutputs({ ...args, candidate: { other: { value: 'B' } }, canonicalCandidate: true }))
      .toThrow(expect.objectContaining({ reason: 'REASONING_ARTEFACT_REQUIRED_MISSING' }))
  })

  test('resolves VMF declarations by section and workflow without framework constants', () => {
    const frameworkPackage = packageWith([
      declaration('fxGxAssessmentSignals'),
      declaration('arlRlReviewChangeRationale'),
    ])
    expect(resolvePackageReasoningArtefacts({
      frameworkPackage,
      sectionKey: 'customer_context',
      actionKey: 'GENERATE_SECTION',
    }).map((item) => item.artefactKey)).toEqual([
      'fxGxAssessmentSignals',
      'arlRlReviewChangeRationale',
    ])
  })

  test('fails closed when a required VMF artefact is missing before persistence', () => {
    const declarations = validateReasoningArtefactDeclarations({
      frameworkPackage: packageWith([declaration('fxGxAssessmentSignals')]),
    })
    expect(() => buildReasoningArtefactOutputs({
      candidate: {},
      declarations,
      sectionKey: 'customer-context',
      stateSectionKey: 'customer_context',
      ...context,
    })).toThrow(expect.objectContaining({ reason: 'REASONING_ARTEFACT_REQUIRED_MISSING' }))
  })

  test('accepts a non-VMF package declaration without VMF artefact requirements', () => {
    const frameworkPackage = packageWith([declaration('riskNarrative')], 'CUSTOM')
    const declarations = resolvePackageReasoningArtefacts({
      frameworkPackage,
      sectionKey: 'customer-context',
      actionKey: 'GENERATE_SECTION',
    })
    const candidate = { riskNarrative: { value: 'The operating risk remains bounded.' } }
    expect(() => validateReasoningArtefactCandidate({ candidate, declarations })).not.toThrow()
    const result = buildReasoningArtefactOutputs({
      candidate,
      declarations,
      sectionKey: 'customer-context',
      stateSectionKey: 'customer_context',
      ...context,
      packageKey: frameworkPackage.packageKey,
    })
    expect(result.values).toEqual({ riskNarrative: { value: 'The operating risk remains bounded.' } })
    expect(result.receipts.riskNarrative.handoffEligible).toBe(true)
  })

  test('uses the declared artefact key for provider output when the source path is a mapped field', async () => {
    const frameworkPackage = packageWith([
      declaration('riskNarrative', { sourcePath: 'sectionIntelligence.customRiskSignal' }),
    ], 'CUSTOM')
    const declarations = validateReasoningArtefactDeclarations({ frameworkPackage })
    const providerAdapter = jest.fn().mockResolvedValue({
      output: { riskNarrative: { value: 'Mapped provider output.' } },
      provider: { providerKey: 'fixture', model: 'fixture-model' },
      metadata: { storedByProvider: false },
    })
    const result = await buildReasonedGeneratedSection({
      actionKey: 'GENERATE_SECTION',
      frameworkPackage,
      frameworkState: {},
      generatedAt: context.generatedAt,
      input: 'Customer operating context',
      providerRuntime: { status: { configured: true }, providerAdapter },
      runtimeInstance: { packageKey: frameworkPackage.packageKey, packageVersion: frameworkPackage.version },
      section: frameworkPackage.sections[0],
      sectionExecutionContract: {
        contractVersion: 'section-execution-contract-v1',
        sectionContractHash: context.sectionContractHash,
        sectionIdentity: { sectionKey: 'customer-context', runtimePath: 'framework_state.sections.customer_context', label: 'Customer Context', purpose: 'Fixture.' },
        reasoningArtefacts: declarations,
      },
    })
    expect(result.generated.reasoningArtefacts).toEqual({ riskNarrative: { value: 'Mapped provider output.' } })
  })

  test('sends package artefact keys, rather than source-path suffixes, to the strict provider schema', async () => {
    const frameworkPackage = packageWith([
      declaration('riskNarrative', { sourcePath: 'sectionIntelligence.customRiskSignal' }),
      { ...declaration('riskSummary'), validation: { ...declaration('riskSummary').validation, maxBytes: 2048 } },
    ], 'CUSTOM')
    const declarations = validateReasoningArtefactDeclarations({ frameworkPackage })
    const fetchImpl = jest.fn().mockResolvedValue({
      ok: true,
      headers: { get: () => 'provider-request' },
      json: async () => ({
        id: 'provider-response',
        status: 'completed',
        output: [{ type: 'message', content: [{
          type: 'output_text',
          text: JSON.stringify({ riskNarrative: { value: 'Strict schema output.' }, riskSummary: { value: 'Bounded summary.' } }),
        }] }],
      }),
    })
    const adapter = createOpenAiRuntimeSectionReasoningAdapter({
      apiKey: 'test-key',
      model: 'test-model',
      fetchImpl,
      maxRetries: 0,
    })
    await expect(adapter({
      providerContext: { section: { sectionKey: 'customer-context' } },
      reasoningArtefactDeclarations: declarations,
    })).resolves.toMatchObject({ output: { riskNarrative: { value: 'Strict schema output.' } } })
    const requestBody = JSON.parse(fetchImpl.mock.calls[0][1].body)
    expect(requestBody.text.format.schema.properties).toHaveProperty('riskNarrative')
    expect(requestBody.text.format.schema.properties).not.toHaveProperty('customRiskSignal')
    expect(requestBody.text.format.schema.properties.riskNarrative).toEqual(declarations[0].schema)
    expect(requestBody.text.format.schema.properties.riskSummary).toEqual(declarations[1].schema)
    expect(requestBody.instructions).toContain('UTF-8 bytes of JSON.stringify(value), including JSON syntax and escaped characters')
    expect(requestBody.instructions).toContain('Budgets by artefact key: {"riskNarrative":4096,"riskSummary":2048}')
    expect(requestBody.instructions).toContain('Planning targets by artefact key: {"riskNarrative":2048,"riskSummary":1024}')
    expect(requestBody.instructions).toContain('Advisory prose word targets by artefact key: {"riskNarrative":170,"riskSummary":85}')
    expect(requestBody.instructions).toContain('Word targets are planning guidance, not acceptance limits or a guarantee of byte fit')
    expect(requestBody.instructions).toContain('advisory drafting targets')
    expect(requestBody.instructions).toContain('the declared hard budgets remain the acceptance limits')
    expect(requestBody.instructions).toContain('never merge distinct claims or omit required fields, relevant exact evidence references, qualifications or uncertainty')
    expect(requestBody.instructions).toContain('preserving required fields, exact evidence references, qualifications and uncertainty')
    expect(JSON.parse(requestBody.input)).toEqual({ section: { sectionKey: 'customer-context' } })
    expect(declarations.map(item => item.validation.maxBytes)).toEqual([4096, 2048])
  })

  test.each([
    { schema: { type: 'object', additionalProperties: false, required: ['count'], properties: { count: { type: 'integer' } } }, value: { count: 1 } },
    { schema: { type: 'object', additionalProperties: false, required: ['value', 'note'], properties: { value: { type: 'string' }, note: { type: 'string' } } }, value: { value: 'Claim.', note: 'Qualified.' } },
  ])('does not impose prose word targets on structured or multi-field package schemas: %j', async ({ schema, value }) => {
    const declarations = validateReasoningArtefactDeclarations({ frameworkPackage: packageWith([
      { ...declaration('structured'), schema },
    ], 'CUSTOM') })
    const providerContext = { section: { sectionKey: 'customer-context' }, preservedContext: 'Evidence remains complete.' }
    const fetchImpl = jest.fn().mockResolvedValue({ ok: true, headers: { get: () => 'provider-request' },
      json: async () => ({ id: 'provider-response', status: 'completed', output: [{ type: 'message',
        content: [{ type: 'output_text', text: JSON.stringify({ structured: value }) }] }] }) })
    const adapter = createOpenAiRuntimeSectionReasoningAdapter({ apiKey: 'test-key', model: 'test-model', fetchImpl, maxRetries: 0 })
    await expect(adapter({ providerContext, reasoningArtefactDeclarations: declarations })).resolves.toMatchObject({ output: { structured: value } })
    const requestBody = JSON.parse(fetchImpl.mock.calls[0][1].body)
    expect(requestBody.instructions).toContain('Advisory prose word targets by artefact key: {}')
    expect(requestBody.text.format.schema.properties.structured).toEqual(schema)
    expect(JSON.parse(requestBody.input)).toEqual(providerContext)
    expect(declarations[0].validation.maxBytes).toBe(4096)
    expect(fetchImpl).toHaveBeenCalledTimes(1)
  })

  test.each([4096, 4097])('real package adapter enforces the serialized UTF-8 artefact byte boundary at %i', async bytes => {
    const declarations = validateReasoningArtefactDeclarations({ frameworkPackage: packageWith([declaration('riskNarrative')], 'CUSTOM') })
    const value = { value: `"${'é'.repeat(2041)}${bytes === 4097 ? 'x' : ''}` }
    expect(Buffer.byteLength(JSON.stringify(value), 'utf8')).toBe(bytes)
    const fetchImpl = jest.fn().mockResolvedValue({ ok: true, headers: { get: () => 'provider-request' },
      json: async () => ({ id: 'provider-response', status: 'completed', output: [{ type: 'message',
        content: [{ type: 'output_text', text: JSON.stringify({ riskNarrative: value }) }] }] }) })
    const adapter = createOpenAiRuntimeSectionReasoningAdapter({ apiKey: 'test-key', model: 'test-model', fetchImpl, maxRetries: 0 })
    const result = adapter({ providerContext: { section: { sectionKey: 'customer-context' } }, reasoningArtefactDeclarations: declarations })
    if (bytes === 4096) await expect(result).resolves.toMatchObject({ output: { riskNarrative: value } })
    else await expect(result).rejects.toMatchObject({ code: 'REASONING_ARTEFACT_CONTRACT_INVALID', reason: 'REASONING_ARTEFACT_TOO_LARGE',
      details: { artefactKey: 'riskNarrative', byteLength: 4097, maxBytes: 4096 } })
    expect(fetchImpl).toHaveBeenCalledTimes(1)
    expect(value.value).toBe(`"${'é'.repeat(2041)}${bytes === 4097 ? 'x' : ''}`)
  })

  test('CUSTOM integer-only output remains schema-valid without claiming source-backed readiness', async () => {
    const frameworkPackage = packageWith([{ ...declaration('count'), schema: {
      type: 'object', additionalProperties: false, required: ['count'], properties: { count: { type: 'integer' } },
    } }], 'CUSTOM')
    const declarations = validateReasoningArtefactDeclarations({ frameworkPackage })
    const providerAdapter = jest.fn().mockResolvedValue({ output: { count: { count: 1 } }, metadata: {} })
    const result = await buildReasonedGeneratedSection({ actionKey: 'GENERATE_SECTION', frameworkPackage,
      frameworkState: {}, generatedAt: context.generatedAt, input: 'Count supplied items.',
      providerRuntime: { status: { configured: true }, providerAdapter },
      runtimeInstance: { packageKey: frameworkPackage.packageKey, packageVersion: frameworkPackage.version },
      section: frameworkPackage.sections[0], sectionExecutionContract: {
        contractVersion: 'section-execution-contract-v1', sectionContractHash: context.sectionContractHash,
        sectionIdentity: { sectionKey: 'customer-context', runtimePath: frameworkPackage.sections[0].runtimePath },
        reasoningArtefacts: declarations,
      } })
    expect(providerAdapter).toHaveBeenCalledTimes(1)
    expect(providerAdapter.mock.calls[0][0].allowedEvidenceIds).toEqual([])
    expect(providerAdapter.mock.calls[0][0].providerContext.evidence).toEqual([])
    expect(providerAdapter.mock.calls[0][0].providerContext.evidenceQualifications.evidence).toEqual([])
    expect(providerAdapter.mock.calls[0][0].providerContext).not.toHaveProperty('reasoningCoverage')
    expect(result.generated.reasoningArtefacts).toEqual({ count: { count: 1 } })
    expect(result.generated.reasoningArtefactReceipts.count.outputHash).toBeDefined()
    expect(result.generated.truthEligibility).toMatchObject({ eligible: false, status: 'INSUFFICIENT_EVIDENCE' })
    expect(result.intelligence.truthEligibility).toEqual(result.generated.truthEligibility)
    expect(result.generated.supportingEvidenceRefs).toEqual([])
    expect(result.intelligence.scopedEvidence.sourceRefs).toEqual([])
    expect(result.generated).not.toHaveProperty('accepted')
  })

  test('rejects malformed, duplicate and conflicting package declarations', () => {
    expect(() => validateReasoningArtefactDeclarations({
      frameworkPackage: packageWith([declaration('riskNarrative'), declaration('riskNarrative')], 'CUSTOM'),
    })).toThrow(expect.objectContaining({ reason: 'DECLARATION_DUPLICATE_KEY' }))
    expect(() => validateReasoningArtefactDeclarations({
      frameworkPackage: packageWith([{ ...declaration('riskNarrative'), writePath: 'framework_state.runtime.riskNarrative' }], 'CUSTOM'),
    })).toThrow(expect.objectContaining({ reason: 'DECLARATION_WRITE_PATH_INVALID' }))
    expect(() => validateReasoningArtefactDeclarations({
      frameworkPackage: packageWith([{ ...declaration('riskNarrative'), schema: {} }], 'CUSTOM'),
    })).toThrow(expect.objectContaining({ reason: 'DECLARATION_SCHEMA_MALFORMED' }))
    expect(() => validateReasoningArtefactDeclarations({
      frameworkPackage: packageWith([{ ...declaration('riskNarrative'), schema: undefined }], 'CUSTOM'),
    })).toThrow(expect.objectContaining({ reason: 'DECLARATION_SCHEMA_MALFORMED' }))
    expect(() => validateReasoningArtefactDeclarations({
      frameworkPackage: packageWith([{ ...declaration('riskNarrative'), schema: { type: 'object' } }], 'CUSTOM'),
    })).toThrow(expect.objectContaining({ reason: 'DECLARATION_SCHEMA_MALFORMED' }))
    expect(() => validateReasoningArtefactDeclarations({
      frameworkPackage: packageWith([
        declaration('riskNarrative'),
        declaration('riskSummary', { sourcePath: 'sectionIntelligence.riskNarrative' }),
      ], 'CUSTOM'),
    })).toThrow(expect.objectContaining({ reason: 'DECLARATION_DUPLICATE_SOURCE_PATH' }))
    expect(() => validateReasoningArtefactDeclarations({
      frameworkPackage: packageWith([
        declaration('riskNarrative', {
          handoff: {
            eligible: true,
            mappingKey: 'riskNarrative',
            targetPath: 'outcome_studio.intermediate_reasoning.otherKey',
          },
        }),
      ], 'CUSTOM'),
    })).toThrow(expect.objectContaining({ reason: 'DECLARATION_HANDOFF_MAPPING_INVALID' }))
  })

  test('fails closed for stale or schema-incompatible generated artefacts', () => {
    const staleDeclaration = declaration('riskNarrative')
    staleDeclaration.validation.maxAgeSeconds = 60
    const declarations = validateReasoningArtefactDeclarations({
      frameworkPackage: packageWith([staleDeclaration], 'CUSTOM'),
    })
    expect(() => buildReasoningArtefactOutputs({
      candidate: { riskNarrative: { value: 'Old risk.' } },
      declarations,
      sectionKey: 'customer-context',
      stateSectionKey: 'customer_context',
      ...context,
      now: '2026-09-07T12:02:00.000Z',
    })).toThrow(expect.objectContaining({ reason: 'REASONING_ARTEFACT_STALE' }))

    const incompatible = validateReasoningArtefactDeclarations({
      frameworkPackage: packageWith([declaration('riskNarrative')], 'CUSTOM'),
    })
    expect(() => buildReasoningArtefactOutputs({
      candidate: { riskNarrative: { value: 42 } },
      declarations: incompatible,
      sectionKey: 'customer-context',
      stateSectionKey: 'customer_context',
      ...context,
    })).toThrow(expect.objectContaining({ reason: 'REASONING_ARTEFACT_SCHEMA_INVALID' }))

    expect(() => buildReasoningArtefactOutputs({
      candidate: { riskNarrative: { value: 'Malformed lineage.' } },
      declarations: incompatible,
      sectionKey: 'customer-context',
      stateSectionKey: 'customer_context',
      ...context,
      generatedAt: 'not-a-timestamp',
    })).toThrow(expect.objectContaining({ reason: 'REASONING_ARTEFACT_CURRENTNESS_INVALID' }))
  })

  test('projects only current handoff-eligible artefacts from accepted truth', () => {
    const frameworkPackage = packageWith([declaration('riskNarrative')], 'CUSTOM')
    const declarations = validateReasoningArtefactDeclarations({ frameworkPackage })
    const generated = buildReasoningArtefactOutputs({
      candidate: { riskNarrative: { value: 'Current risk.' } },
      declarations,
      sectionKey: 'customer-context',
      stateSectionKey: 'customer_context',
      ...context,
    })
    const projection = projectHandoffReasoningArtefacts({
      frameworkPackage,
      sectionKey: 'customer-context',
      acceptedSection: {
        reasoningArtefacts: generated.values,
        reasoningArtefactReceipts: generated.receipts,
        inputHash: context.inputHash,
        evidenceHash: context.evidenceHash,
        dependencyHash: context.dependencyHash,
        sectionContractHash: context.sectionContractHash,
        sourceGeneratedAt: context.generatedAt,
      },
    })
    expect(projection.values).toEqual({ risknarrative: { value: 'Current risk.' } })
    expect(projection.receipts.risknarrative.currentnessStatus).toBe('CURRENT')
    expect(() => projectHandoffReasoningArtefacts({
      frameworkPackage,
      sectionKey: 'customer-context',
      acceptedSection: {
        reasoningArtefacts: generated.values,
        reasoningArtefactReceipts: generated.receipts,
      },
    })).toThrow(expect.objectContaining({ reason: 'REASONING_ARTEFACT_CURRENTNESS_MISSING' }))
    expect(() => projectHandoffReasoningArtefacts({
      frameworkPackage,
      sectionKey: 'customer-context',
      acceptedSection: {
        reasoningArtefacts: { riskNarrative: { value: 42 } },
        reasoningArtefactReceipts: generated.receipts,
      },
    })).toThrow(expect.objectContaining({ reason: 'REASONING_ARTEFACT_SCHEMA_INVALID' }))

    expect(() => projectHandoffReasoningArtefacts({
      frameworkPackage,
      sectionKey: 'customer-context',
      acceptedSection: {
        inputHash: 'f'.repeat(64),
        evidenceHash: context.evidenceHash,
        dependencyHash: context.dependencyHash,
        sectionContractHash: context.sectionContractHash,
        sourceGeneratedAt: context.generatedAt,
        reasoningArtefacts: generated.values,
        reasoningArtefactReceipts: generated.receipts,
      },
      })).toThrow(expect.objectContaining({ reason: 'REASONING_ARTEFACT_CURRENTNESS_MISMATCH' }))

    expect(() => projectHandoffReasoningArtefacts({
      frameworkPackage,
      sectionKey: 'customer-context',
      acceptedSection: {
        inputHash: context.inputHash,
        evidenceHash: context.evidenceHash,
        dependencyHash: context.dependencyHash,
        sectionContractHash: context.sectionContractHash,
        sourceGeneratedAt: context.generatedAt,
        reasoningArtefacts: generated.values,
        reasoningArtefactReceipts: {
          ...generated.receipts,
          riskNarrative: {
            ...generated.receipts.riskNarrative,
            dependencyHash: 'f'.repeat(64),
          },
        },
      },
    })).toThrow(expect.objectContaining({ reason: 'REASONING_ARTEFACT_CURRENTNESS_MISMATCH' }))

    const staleDeclaration = declaration('riskNarrative')
    staleDeclaration.validation.maxAgeSeconds = 60
    const stalePackage = packageWith([staleDeclaration], 'CUSTOM')
    const staleDeclarations = validateReasoningArtefactDeclarations({ frameworkPackage: stalePackage })
    const staleGenerated = buildReasoningArtefactOutputs({
      candidate: { riskNarrative: { value: 'Stale risk.' } },
      declarations: staleDeclarations,
      sectionKey: 'customer-context',
      stateSectionKey: 'customer_context',
      ...context,
      now: context.generatedAt,
    })
    expect(() => projectHandoffReasoningArtefacts({
      frameworkPackage: stalePackage,
      sectionKey: 'customer-context',
      acceptedSection: {
        reasoningArtefacts: staleGenerated.values,
        reasoningArtefactReceipts: staleGenerated.receipts,
        inputHash: context.inputHash,
        evidenceHash: context.evidenceHash,
        dependencyHash: context.dependencyHash,
        sectionContractHash: context.sectionContractHash,
        sourceGeneratedAt: context.generatedAt,
      },
      now: '2026-09-07T12:02:00.000Z',
    })).toThrow(expect.objectContaining({ reason: 'REASONING_ARTEFACT_STALE' }))
  })

  test('does not project declared artefacts that are not handoff-eligible', () => {
    const frameworkPackage = packageWith([
      declaration('riskNarrative'),
      declaration('internalNote', { handoff: { eligible: false } }),
    ], 'CUSTOM')
    const declarations = validateReasoningArtefactDeclarations({ frameworkPackage })
    const generated = buildReasoningArtefactOutputs({
      candidate: {
        riskNarrative: { value: 'Current risk.' },
        internalNote: { value: 'Runtime-only note.' },
      },
      declarations,
      sectionKey: 'customer-context',
      stateSectionKey: 'customer_context',
      ...context,
    })
    const projection = projectHandoffReasoningArtefacts({
      frameworkPackage,
      sectionKey: 'customer-context',
      acceptedSection: {
        reasoningArtefacts: generated.values,
        reasoningArtefactReceipts: generated.receipts,
        inputHash: context.inputHash,
        evidenceHash: context.evidenceHash,
        dependencyHash: context.dependencyHash,
        sectionContractHash: context.sectionContractHash,
        sourceGeneratedAt: context.generatedAt,
      },
    })
    expect(projection.values).toEqual({ risknarrative: { value: 'Current risk.' } })
    expect(projection.values).not.toHaveProperty('internalnote')
  })

  test('does not apply the legacy VMF checklist to a non-VMF package with internal artefacts only', () => {
    const frameworkPackage = packageWith([
      declaration('internalNote', { handoff: { eligible: false } }),
    ], 'CUSTOM')
    const manifest = buildIntermediateReasoningManifest({
      frameworkHandoff: {
        reasoningArtefactsContractActive: true,
        reasoningArtefactDeclarations: validateReasoningArtefactDeclarations({ frameworkPackage }),
        sectionTruth: [{
          sectionKey: 'customer-context',
          reasoningArtefacts: {},
          reasoningArtefactReceipts: {},
        }],
      },
      knowledgeContext: {
        outputTypeStructure: ['a', 'b', 'c', 'd', 'e'],
        outputSchema: { key: 'schema', version: '1', requiredSections: ['a'] },
        style: { key: 'style', version: '1' },
      },
      enforceMissing: false,
    }).manifest
    expect(manifest.status).toBe('READY')
    expect(manifest.artefacts.map((entry) => entry.key)).toEqual(['outputSpecificCompositionGuidance'])
    expect(manifest.artefacts.map((entry) => entry.key)).not.toEqual(expect.arrayContaining([
      'fxGxAssessmentSignals',
      'arlRlReviewChangeRationale',
    ]))
  })

  test('requires a current eligible receipt before a package artefact is admitted to Outcome Studio', () => {
    const frameworkPackage = packageWith([declaration('riskNarrative')], 'CUSTOM')
    const declarations = validateReasoningArtefactDeclarations({ frameworkPackage })
    const manifest = buildIntermediateReasoningManifest({
      frameworkHandoff: {
        reasoningArtefactsContractActive: true,
        reasoningArtefactDeclarations: declarations,
        sectionTruth: [{
          sectionKey: 'customer-context',
          reasoningArtefacts: { riskNarrative: { value: 'Value without receipt.' } },
          reasoningArtefactReceipts: {},
        }],
      },
      knowledgeContext: {
        outputTypeStructure: ['a', 'b', 'c', 'd', 'e'],
        outputSchema: { key: 'schema', version: '1', requiredSections: ['a'] },
        style: { key: 'style', version: '1' },
      },
      enforceMissing: false,
    }).manifest
    expect(manifest.status).toBe('BLOCKED')
    expect(manifest.artefacts).toEqual(expect.arrayContaining([
      expect.objectContaining({ key: 'risknarrative', present: false, classification: 'MISSING' }),
    ]))
  })

  test('does not apply VMF artefacts to a non-VMF package that declares no reasoning artefacts', () => {
    const manifest = buildIntermediateReasoningManifest({
      frameworkHandoff: {
        reasoningArtefactsContractActive: true,
        reasoningArtefactDeclarations: [],
        sectionTruth: [{ sectionKey: 'customer-context' }],
      },
      knowledgeContext: {
        outputTypeStructure: ['a', 'b', 'c', 'd', 'e'],
        outputSchema: { key: 'schema', version: '1', requiredSections: ['a'] },
        style: { key: 'style', version: '1' },
      },
      enforceMissing: false,
    }).manifest
    expect(manifest.status).toBe('READY')
    expect(manifest.artefacts.map((entry) => entry.key)).toEqual(['outputSpecificCompositionGuidance'])
  })

  test('revalidates generated artefacts before accepted truth is written', () => {
    const frameworkPackage = packageWith([declaration('riskNarrative')], 'CUSTOM')
    const declarations = validateReasoningArtefactDeclarations({ frameworkPackage })
    const generated = buildReasoningArtefactOutputs({
      candidate: { riskNarrative: { value: 'Current risk.' } },
      declarations,
      sectionKey: 'customer-context',
      stateSectionKey: 'customer_context',
      ...context,
      packageKey: frameworkPackage.packageKey,
    })
    const generatedSection = {
      content: 'Generated content.',
      reasoningArtefacts: generated.values,
      reasoningArtefactReceipts: generated.receipts,
      inputHash: context.inputHash,
      evidenceHash: context.evidenceHash,
      dependencyHash: context.dependencyHash,
      generatedAt: context.generatedAt,
      generator: { sectionContractHash: context.sectionContractHash },
      actionKey: 'GENERATE_SECTION',
    }
    expect(() => validateGeneratedReasoningArtefactsForAcceptance({
      frameworkPackage,
      generated: generatedSection,
      sectionKey: 'customer-context',
      stateSectionKey: 'customer_context',
    })).not.toThrow()
    expect(() => validateGeneratedReasoningArtefactsForAcceptance({
      frameworkPackage,
      generated: { ...generatedSection, actionKey: 'REGENERATE_SECTION' },
      sectionKey: 'customer-context',
      stateSectionKey: 'customer_context',
    })).not.toThrow()
    const tampered = {
      ...generatedSection,
      reasoningArtefactReceipts: {
        ...generatedSection.reasoningArtefactReceipts,
        riskNarrative: {
          ...generatedSection.reasoningArtefactReceipts.riskNarrative,
          outputHash: 'f'.repeat(64),
        },
      },
    }
    expect(() => validateGeneratedReasoningArtefactsForAcceptance({
      frameworkPackage,
      generated: tampered,
      sectionKey: 'customer-context',
      stateSectionKey: 'customer_context',
    })).toThrow(expect.objectContaining({ details: expect.objectContaining({ reason: 'REASONING_ARTEFACT_ACCEPTANCE_INVALID' }) }))
  })

  test('rejects unsupported accepted lifecycle declarations instead of silently dropping them', () => {
    expect(() => validateReasoningArtefactDeclarations({
      frameworkPackage: packageWith([declaration('riskNarrative', { lifecycleStage: 'ACCEPTED' })], 'CUSTOM'),
    })).toThrow(expect.objectContaining({ reason: 'DECLARATION_LIFECYCLE_INVALID' }))
  })

  test('section generation persists declared artefacts in the existing generated envelope', async () => {
    const frameworkPackage = packageWith([declaration('riskNarrative')], 'CUSTOM')
    const declarations = validateReasoningArtefactDeclarations({ frameworkPackage })
    const providerAdapter = jest.fn().mockResolvedValue({
      output: { riskNarrative: { value: 'Generated from the custom package contract.' } },
      provider: { providerKey: 'fixture', model: 'fixture-model' },
      metadata: { storedByProvider: false },
    })
    const result = await buildReasonedGeneratedSection({
      actionKey: 'GENERATE_SECTION',
      frameworkPackage,
      frameworkState: {},
      generatedAt: context.generatedAt,
      input: 'Customer operating context',
      providerRuntime: { status: { configured: true }, providerAdapter },
      runtimeInstance: { packageKey: frameworkPackage.packageKey, packageVersion: frameworkPackage.version },
      section: frameworkPackage.sections[0],
      sectionExecutionContract: {
        contractVersion: 'section-execution-contract-v1',
        sectionContractHash: context.sectionContractHash,
        sectionIdentity: { sectionKey: 'customer-context', runtimePath: 'framework_state.sections.customer_context', label: 'Customer Context', purpose: 'Fixture.' },
        reasoningArtefacts: declarations,
      },
    })
    expect(providerAdapter).toHaveBeenCalledWith(expect.objectContaining({
      reasoningArtefactDeclarations: declarations,
    }))
    expect(result.generated.sectionIntelligence).toEqual({
      riskNarrative: { value: 'Generated from the custom package contract.' },
    })
    expect(result.generated.reasoningArtefacts).toEqual({ riskNarrative: { value: 'Generated from the custom package contract.' } })
    expect(result.generated.reasoningArtefactReceipts.riskNarrative.statePath)
      .toBe('framework_state.sections.customer_context.generated.reasoningArtefacts.riskNarrative')
  })

  test('generates VMF v3.1.6 artefacts through the package contract', async () => {
    const evidenceId = 'evidence_website_000000000001'
    const frameworkPackage = packageWith([
      declaration('fxGxAssessmentSignals'),
      declaration('arlRlReviewChangeRationale'),
    ])
    const declarations = validateReasoningArtefactDeclarations({ frameworkPackage })
    const providerAdapter = jest.fn().mockResolvedValue({
      output: {
        fxGxAssessmentSignals: { value: `FX/GX unit signal [${evidenceId}].` },
        arlRlReviewChangeRationale: { value: `ARL/RL unit rationale [${evidenceId}].` },
      },
      provider: { providerKey: 'fixture', model: 'fixture-model' },
      metadata: { storedByProvider: false },
    })
    const section = frameworkPackage.sections[0]
    const result = await buildReasonedGeneratedSection({
      actionKey: 'GENERATE_SECTION',
      frameworkPackage,
      frameworkState: { evidence_pack: { accepted: true, evidenceObjects: [{ evidenceObjectId: evidenceId,
        sourceId: 'source_unit', reviewStatus: 'ACCEPTED', extractedFact: 'A unit-only admitted source assertion.' }] } },
      generatedAt: context.generatedAt,
      input: 'VMF v3.1.6 Customer Context',
      providerRuntime: { status: { configured: true }, providerAdapter },
      runtimeInstance: { packageKey: frameworkPackage.packageKey, packageVersion: frameworkPackage.version },
      section,
      sectionExecutionContract: {
        contractVersion: 'section-execution-contract-v1',
        sectionContractHash: context.sectionContractHash,
        sectionIdentity: { sectionKey: 'customer-context', runtimePath: section.runtimePath, label: 'Customer Context', purpose: 'Fixture.' },
        reasoningArtefacts: declarations,
      },
    })
    expect(result.generated.generator.mode).toBe('GOVERNED_PACKAGE_REASONING')
    expect(Object.keys(result.generated.reasoningArtefacts)).toEqual([
      'fxGxAssessmentSignals',
      'arlRlReviewChangeRationale',
    ])
    expect(providerAdapter).toHaveBeenCalledTimes(1)
  })

  test('completeness validation reads package artefacts from the generated envelope', async () => {
    const frameworkPackage = packageWith([declaration('riskNarrative')], 'CUSTOM')
    const declarations = validateReasoningArtefactDeclarations({ frameworkPackage })
    const providerAdapter = jest.fn().mockResolvedValue({
      output: { riskNarrative: { value: 'Generated for completeness validation.' } },
      provider: { providerKey: 'fixture', model: 'fixture-model' },
      metadata: { storedByProvider: false },
    })
    const sectionExecutionContract = {
      contractVersion: 'section-execution-contract-v1',
      sectionContractHash: context.sectionContractHash,
      packageIdentity: {
        packageKey: frameworkPackage.packageKey,
        packageVersion: frameworkPackage.version,
      },
      sectionIdentity: {
        sectionKey: 'customer-context',
        runtimePath: 'framework_state.sections.customer_context',
        label: 'Customer Context',
        purpose: 'Fixture.',
      },
      reasoningArtefacts: declarations,
      validationRules: [{
        stableId: SECTION_COMPLETENESS_BINDING.validationStableId,
        key: SECTION_COMPLETENESS_BINDING.validationKey,
        componentVersion: SECTION_COMPLETENESS_BINDING.validationComponentVersion,
        blockingDefault: true,
        metadataOnlyDuringGeneration: false,
        executionBinding: {
          selectionKey: SECTION_COMPLETENESS_BINDING.selectionKey,
          executorVersion: SECTION_COMPLETENESS_BINDING.executorVersion,
          producerSkill: {
            stableId: SECTION_COMPLETENESS_BINDING.producerSkillStableId,
            key: SECTION_COMPLETENESS_BINDING.producerSkillKey,
            componentVersion: SECTION_COMPLETENESS_BINDING.producerSkillComponentVersion,
          },
        },
      }],
    }
    const result = await buildReasonedGeneratedSection({
      actionKey: 'GENERATE_SECTION',
      frameworkPackage,
      frameworkState: {},
      generatedAt: context.generatedAt,
      input: 'Custom package completeness fixture',
      providerRuntime: { status: { configured: true }, providerAdapter },
      runtimeInstance: { packageKey: frameworkPackage.packageKey, packageVersion: frameworkPackage.version },
      section: frameworkPackage.sections[0],
      sectionExecutionContract,
    })

    expect(executeSectionValidationRules({
      candidate: result.generated,
      checkedAt: result.generated.generatedAt,
      sectionExecutionContract,
    })[0]).toEqual(expect.objectContaining({ status: 'PASS', is_valid: true }))
  })

  test('rejects malformed declarations before invoking the provider', async () => {
    const providerAdapter = jest.fn()
    await expect(buildReasonedGeneratedSection({
      actionKey: 'GENERATE_SECTION',
      frameworkPackage: packageWith([declaration('riskNarrative')], 'CUSTOM'),
      frameworkState: {},
      generatedAt: context.generatedAt,
      input: 'Customer operating context',
      providerRuntime: { status: { configured: true }, providerAdapter },
      runtimeInstance: { packageKey: 'custom-fixture', packageVersion: '3.1.6' },
      section: packageWith([declaration('riskNarrative')], 'CUSTOM').sections[0],
      sectionExecutionContract: {
        contractVersion: 'section-execution-contract-v1',
        sectionContractHash: context.sectionContractHash,
        sectionIdentity: { sectionKey: 'customer-context', runtimePath: 'framework_state.sections.customer_context', label: 'Customer Context', purpose: 'Fixture.' },
        reasoningArtefacts: [{
          ...declaration('riskNarrative'),
          writePath: 'framework_state.runtime.riskNarrative',
        }],
      },
    })).rejects.toThrow(expect.objectContaining({ reason: 'DECLARATION_WRITE_PATH_INVALID' }))
    expect(providerAdapter).not.toHaveBeenCalled()
  })

  test('persists the package declaration envelope without introducing a new collection', () => {
    const frameworkPackage = new FrameworkPackage({
      frameworkKey: 'CUSTOM',
      frameworkName: 'Custom fixture',
      version: '1.0.0',
      packageKey: 'custom-fixture-1',
      packageScope: 'SYSTEM',
      packageType: 'CUSTOM',
      status: 'DRAFT',
      isDefault: false,
      createdBy: '507f1f77bcf86cd799439011',
      updatedBy: '507f1f77bcf86cd799439011',
      sections: packageWith([declaration('riskNarrative')], 'CUSTOM').sections,
      reasoningArtefacts: [declaration('riskNarrative')],
    })
    expect(frameworkPackage.validateSync()).toBeUndefined()
    expect(frameworkPackage.toObject().reasoningArtefacts[0].schema).toEqual(objectSchema('value'))
    expect(frameworkPackage.collection.name).toBe('frameworkpackages')
  })
})
