import { describe, test, expect, jest } from '@jest/globals'
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { resolveFrameworkOutcomeStudioHandoff } from '../services/outcomeFrameworkHandoffService.js'
import { projectOutcomeSelectedTargetBinding } from '../services/outcomeSelectedTargetService.js'

import {
  buildOutcomeStudioLiveComposition,
  resolveOutcomeStudioCompositionInputs,
  OUTCOME_STUDIO_LIVE_COMPOSITION_BLOCKERS,
} from '../services/outcomeStudioLiveCompositionBridgeService.js'

// Captured active Development/Test schema v1.0.0, 2026-09-02; only file-ending whitespace differs.
const capturedSchema = readFileSync(new URL('./fixtures/executive-brief-schema-v1-captured.md', import.meta.url), 'utf8').trimEnd()
const capturedDecisionType = readFileSync(new URL('./fixtures/commercial-strategy-and-decision-paper-v1-captured.md', import.meta.url), 'utf8')
const capturedDecisionSchema = readFileSync(new URL('./fixtures/commercial-strategy-and-decision-paper-schema-v1-captured.md', import.meta.url), 'utf8')
// Exact approved Development/Test source-preview bodies, 27 November 2026; unit resources only.
const capturedSemanticType = readFileSync(new URL('./fixtures/governed-response-type-v0.3-captured.md', import.meta.url), 'utf8')
const capturedSemanticSchema = readFileSync(new URL('./fixtures/governed-response-schema-v0.2-captured.md', import.meta.url), 'utf8')

const makePack = ({ packKey, capabilityKey = packKey, boundary = '', format = 'YAML' } = {}) => ({
  packId: `pack-${packKey}`,
  activationId: `activation-${packKey}`,
  versionId: `version-${packKey}`,
  contentHash: `sha256:${packKey.charCodeAt(0).toString(16).padStart(2, '0').repeat(32)}`,
  semanticVersion: '1.0.0',
  status: 'ACTIVE',
  packKey,
  packType: packKey === 'adaptive-reasoning-layer' ? 'ARL' : packKey === 'rendering-layer' ? 'RL' : 'OUTPUT_TYPE',
  capabilityKey,
  executionMode: 'PROVIDER_CONTEXT',
  contentFormat: format,
  ...(boundary ? { boundary } : {}),
})

const contentByPack = {
  'executive-brief': `# Executive Brief\n\n## Required Structure\n1. Executive context\n2. Material findings grounded in Certified Truth\n3. Business implications\n4. Recommended decisions\n5. Immediate actions and accountable owners\n\n## Governance Rules\n- Do not introduce claims absent from Certified Truth.\n- Separate evidence, interpretation, and recommendation.\n- Make uncertainty and missing evidence explicit.\n- Use resolved Executive Brief schema/style dependencies.`,
  'executive-brief-schema': `schemas:\n  executive-brief-schema:\n    required_sections:\n      - context\n      - findings\n      - implications\n      - decisions\n      - actions\n      - assumptions\n      - evidence\n      - risks\n      - next_steps\n    optional_sections:\n      - appendix\n      - sources\n    prohibited:\n      - Unsupported certainty`,
  'adaptive-reasoning-layer': `pack:\n  key: adaptive-reasoning-layer\n  principle: Preserve verified business information and make uncertainty visible.\ntruth_binding_rules:\n  must_preserve:\n    - Accepted evidence wording\n  must_not:\n    - Introduce unsupported claims\nreasoning_stages:\n  - key: assess\n    purpose: Assess decision relevance\nsafety_gates:\n  - key: truth\n    outcome: Preserve current evidence\ncustomer_visible:\n  prohibited:\n    - Hidden implementation detail`,
  'rendering-layer': `pack:\n  key: rendering-layer\n  principle: Present a clear, neutral business response.\nrendering_rules:\n  must_include:\n    - Required sections\n  must_not:\n    - Add unsupported certainty\ncustomer_safe_output:\n  sections:\n    - Business context\n  prohibited:\n    - Internal implementation detail\n    - unsupported ROI\n    - unsupported customer proof\nexport_rules:\n  MARKDOWN:\n    allowed: true\n    customer_content_only: true`,
}

const makeInput = ({
  contextStatus = 'READY',
  contextAvailable = contextStatus === 'READY',
  bindingStatus = 'READY',
  allowReadyWithGaps = false,
  handoffStatus = 'READY',
  contextBlockers = [],
  bindingBlockers = [],
  handoffBlockers = [],
  arlBoundary = 'GENERATION_CONTEXT',
  requestedFormat = '',
  outputTypeFormat = 'MARKDOWN',
  schemaFormat = 'YAML',
  renderingFormat = 'YAML',
  outputTypeContent = contentByPack['executive-brief'],
  schemaContent = contentByPack['executive-brief-schema'],
  renderingContent = contentByPack['rendering-layer'],
  bindingLineageOverrides = {},
  loadedOverridesByPack = {},
  buildComposition,
} = {}) => {
  const outputType = makePack({ packKey: 'executive-brief', capabilityKey: 'executive-brief', format: outputTypeFormat })
  const schema = makePack({ packKey: 'executive-brief-schema', capabilityKey: 'executive-brief-schema', format: schemaFormat })
  const style = makePack({ packKey: 'executive-briefing-style', capabilityKey: 'executive-brief-style' })
  const arl = makePack({ packKey: 'adaptive-reasoning-layer', boundary: arlBoundary })
  const rl = makePack({ packKey: 'rendering-layer', boundary: 'POST_GENERATION_VALIDATION', format: renderingFormat })
  const packs = [outputType, schema, style, arl, rl]
  const frameworkState = {
    lock: {
      outputEligibility: {
        locked: true,
        outputEligible: true,
        canonicalOutputEligible: true,
        snapshotId: 'lock-1',
        snapshotHash: 'hash-lock-1',
        replayAnchorId: 'replay-1',
        replayAnchorHash: 'hash-replay-1',
      },
    },
    evidence_pack: {
      evidenceObjects: [{
        evidenceObjectId: 'evidence-1',
        sourceId: 'source-1',
        lineageRef: 'lineage-1',
        extractedFact: 'The customer has a governed decision process.',
        reviewStatus: 'ACCEPTED',
        validationStatus: 'VALIDATED',
        currentness: 'CURRENT',
      }],
      sourceRegistry: [{ sourceId: 'source-1', sourceType: 'DOCUMENT', label: 'Source 1' }],
      lineage: { builder: { version: 'evidence-v1' } },
      discoveryHealth: { contradictionCandidates: [] },
    },
    sections: {
      customer_context: { accepted: { supportingEvidenceRefs: ['evidence-1'] } },
    },
    intelligence_graph: { graphVersion: 'graph-v1', graphHash: 'hash-graph-1' },
  }
  return {
    runtimeInstance: {
      _id: 'runtime-1',
      runtimeInstanceKey: 'runtime-key-1',
      runtimeType: 'VALUE_NARRATIVE',
      frameworkKey: 'VMF',
      packageKey: 'standard-package',
      packageVersion: '3.1.3',
      status: 'LOCKED',
      revision: { revisionNumber: 2 },
    },
    frameworkState,
    frameworkHandoff: {
      status: handoffStatus,
      contractVersion: 'handoff-v1',
      currentness: { status: 'CURRENT', sectionTruthHash: 'section-truth-v1', handoffHash: 'handoff-hash-1' },
      warnings: ['Framework warning'],
      customerSafe: { nextAction: 'Resolve the Framework gap.' },
      blockers: handoffBlockers,
      gaps: handoffStatus === 'READY_WITH_GAPS' ? ['A bounded gap.'] : [],
      claimBoundaries: [
        'QUANTIFIED_CLAIMS',
        'ROI_CLAIMS',
        'FINANCIAL_IMPACT_CLAIMS',
        'CUSTOMER_PROOF',
        'NAMED_CUSTOMER_CLAIMS',
      ].map((claimType) => ({
        claimType,
        policyVersion: 'ss-011.claim-boundary-policy.v1',
        status: 'BLOCKED_UNLESS_ACCEPTED_EVIDENCE_AND_BOUNDARY_PASS',
      })),
    },
    knowledgeContextResult: {
      context: {
        status: contextStatus,
        available: contextAvailable,
        outputType: { key: 'executive-brief', label: 'Executive Brief', version: '1.0.0' },
        outputSchema: { key: 'executive-brief-schema', version: '1.0.0' },
        style: { key: 'executive-brief-style', version: '1.0.0' },
        lineage: { versionIds: ['context-v1'], contentHashes: ['context-hash-v1'] },
        warnings: ['A warning'],
        blockers: contextBlockers,
      },
      reasoningBinding: {
        status: bindingStatus,
        blockers: bindingBlockers,
        lineage: {
          versionIds: packs.map((pack) => pack.versionId),
          activationIds: packs.map((pack) => pack.activationId),
          contentHashes: packs.map((pack) => pack.contentHash),
          ...bindingLineageOverrides,
        },
        selectedByLayer: {
          OUTPUT_TYPE: [outputType],
          OUTPUT_SCHEMA: [schema],
          STYLE: [style],
          REASONING: [arl],
          COMMUNICATION_PATTERN: [rl],
        },
      },
    },
    truthSignature: {
      truthSignatureId: 'truth-signature-1',
      status: 'PROJECTED',
      currentness: 'CURRENT',
      evidence: { unresolvedContradictionCount: 0 },
    },
    sourceOutput: { outputAssetId: 'source-output-1', outputTypeKey: 'EXECUTIVE_BRIEF' },
    requestedOutputTypeKey: 'executive-brief',
    requestedFormat,
    userPrompt: 'Prepare a governed Executive Brief from the current business information.',
    allowReadyWithGaps,
    loadPackContent: jest.fn(async ({ packId, versionId }) => {
      const pack = packs.find((entry) => entry.packId === packId && entry.versionId === versionId)
      const loaded = {
        available: true,
        packId: pack.packId,
        packKey: pack.packKey,
        versionId,
        semanticVersion: pack.semanticVersion,
        status: pack.status,
        contentHash: pack.contentHash,
        contentFormat: pack.contentFormat,
        content: pack.packKey === 'executive-brief'
          ? outputTypeContent
          : pack.packKey === 'executive-brief-schema'
            ? schemaContent
            : pack.packKey === 'rendering-layer'
            ? renderingContent
              : contentByPack[pack.packKey],
      }
      return { ...loaded, ...(loadedOverridesByPack[pack.packKey] || {}) }
    }),
    ...(buildComposition ? { buildComposition } : {}),
  }
}

const expectBlockedWithoutComposition = async (input, reason) => {
  await expect(buildOutcomeStudioLiveComposition(input)).rejects.toMatchObject({ reason })
  expect(input.buildComposition).not.toHaveBeenCalled()
}

const semanticInput = ({ content = capturedSemanticType, metadata = {}, typeKey = 'governed-response' } = {}) => {
  const input = makeInput()
  const { context, reasoningBinding: binding } = input.knowledgeContextResult
  const [type] = binding.selectedByLayer.OUTPUT_TYPE, [schema] = binding.selectedByLayer.OUTPUT_SCHEMA
  const originalLoader = input.loadPackContent
  Object.assign(type, { packId: `kp-output-type-definition-${typeKey}`, packKey: typeKey, capabilityKey: typeKey,
    versionId: `kpv-output-type-definition-${typeKey}-0-3-0-global`, semanticVersion: '0.3.0', knowledgeLayer: 'OUTPUT_TYPE',
    packType: 'OUTPUT_TYPE_DEFINITION', contentFormat: 'MARKDOWN', contentHash: `sha256:${createHash('sha256').update(content).digest('hex')}`, ...metadata })
  Object.assign(schema, { packId: 'kp-output-schema-governed-response-schema', packKey: 'governed-response-schema', capabilityKey: 'governed-response-schema',
    versionId: 'kpv-output-schema-governed-response-schema-0-2-0-global', semanticVersion: '0.2.0', knowledgeLayer: 'OUTPUT_SCHEMA',
    packType: 'OUTPUT_SCHEMA', contentFormat: 'MARKDOWN', contentHash: `sha256:${createHash('sha256').update(capturedSemanticSchema).digest('hex')}` })
  context.outputType = { key: typeKey, label: 'Governed Response', version: '0.3.0' }
  context.outputSchema = { key: schema.packKey, version: '0.2.0' }
  for (const [field, key] of [['activationIds', 'activationId'], ['versionIds', 'versionId'], ['contentHashes', 'contentHash']])
    binding.lineage[field] = Object.values(binding.selectedByLayer).flat().map(pack => pack[key])
  input.requestedOutputTypeKey = typeKey
  input.loadPackContent = jest.fn(async args => {
    const selected = [type, schema].find(pack => pack.packId === args.packId && pack.versionId === args.versionId)
    return selected ? { ...selected, available: true, content: selected === type ? content : capturedSemanticSchema } : originalLoader(args)
  })
  return input
}

describe('approved semantic output type and schema ownership', () => {
  test.each(['governed-response', 'future-semantic-response'])('reads full approved intent and schema-owned headings for %s without a key exception', async typeKey => {
    const input = semanticInput({ typeKey })
    const result = await buildOutcomeStudioLiveComposition(input)
    const purpose = 'Governed Response defines the governed output intent for a clear, evidence-bounded response to a customer, stakeholder or operational request where the response must remain traceable to authorised context and explicit decision boundaries.'
    expect(result.compositionPackage.outputBinding.outputTypeStructure).toHaveLength(8)
    expect(result.compositionPackage.outputBinding.outputTypeStructure[0]).toBe(purpose)
    expect(result.compositionPackage.outputBinding.outputTypeStructure).toContain('Preserve source qualifications and avoid silent reclassification of truth.')
    expect(result.compositionPackage.outputBinding.requiredSections).toHaveLength(5)
    expect(result.compositionPackage.outputBinding.requiredSections.join(' ')).toContain('supporting evidence and source lineage')
    expect(result.compositionPackage.outputBinding.requiredSections).not.toContain(purpose.toLowerCase())
    const constraints = result.governanceConstraints.join(' ')
    expect(constraints).toContain('It does not prescribe a fixed schema')
    expect(constraints).toContain('Include an explicit limitation or uncertainty section whenever evidence is partial, conflicting, stale or insufficient.')
    expect(constraints).toContain('Omit sections that have no governed content rather than manufacturing filler.')
    expect(constraints).toContain('This compatibility does not authorise publication.')
    expect(constraints).toContain('Out of scope are invented facts, unsupported commitments')
    expect(constraints).toContain('Avoid inventing actions, permissions, commitments or outcomes.')
    expect(createHash('sha256').update(capturedSemanticType).digest('hex')).toBe('4d01380c06030af6d38b18b17cc60645c52b4cd4f71a391025e6bdd5dfed6c70')
    expect(createHash('sha256').update(capturedSemanticSchema).digest('hex')).toBe('2c4ce457dcfd313d50c7b079bc82e72c88c88f51f3fd2e6f363d48baf2a996ac')
    expect(capturedSemanticType).toContain('status: DRAFT')
    expect(input.knowledgeContextResult.reasoningBinding.selectedByLayer.OUTPUT_TYPE[0].status).toBe('ACTIVE')
  })

  test.each([
    ['duplicate purpose', content => `${content}\n## Purpose\nDuplicate purpose.`],
    ['indented duplicate purpose', content => `${content}\n  ## Purpose\nDuplicate purpose.`],
    ['duplicate obligations', content => `${content}\n## Semantic Obligations\n- Duplicate obligations.`],
    ['missing purpose', content => content.replace('## Purpose', '## Unknown purpose')],
    ['mixed list syntax', content => content.replace('- Answer the stated request', '1. Answer the stated request')],
    ['duplicate obligation', content => content.replace('## Success Conditions', '- Answer the stated request directly and within the resolved scope.\n\n## Success Conditions')],
    ['unknown normative container', content => `${content}\n## Additional mandatory rules\nKeep this entire instruction.`],
    ['indented unknown normative container', content => content.replace('## Scope', '  ## Additional mandatory rules\n\nKeep this entire mandatory instruction.\n\n## Scope')],
    ['malformed legacy container cannot fall through', content => `${content}\n## Required Structure\n1. First\n## Required Structure\n1. Second`],
    ['oversized purpose', content => content.replace('Governed Response defines the governed output intent', `${'x'.repeat(241)} Governed Response defines the governed output intent`)],
  ])('rejects %s without dropping authored meaning', async (_label, mutate) => {
    await expect(buildOutcomeStudioLiveComposition(semanticInput({ content: mutate(capturedSemanticType) })))
      .rejects.toMatchObject({ reason: OUTCOME_STUDIO_LIVE_COMPOSITION_BLOCKERS.KNOWLEDGE_CONTENT_SHAPE_INVALID })
  })

  test.each([{ knowledgeLayer: 'STYLE' }, { executionMode: 'SYSTEM_ONLY' }])('rejects unsupported semantic type metadata %j', async metadata => {
    await expect(buildOutcomeStudioLiveComposition(semanticInput({ metadata })))
      .rejects.toMatchObject({ reason: OUTCOME_STUDIO_LIVE_COMPOSITION_BLOCKERS.KNOWLEDGE_CONTENT_SHAPE_INVALID })
  })
})

describe('Outcome Studio live composition bridge', () => {
  test('consumes a renamed active Markdown ARL in full without a source-specific profile', async () => {
    const input = makeInput()
    const content = '# Future reasoning guidance\r\n\r\nProse must remain complete.\r\n\r\n| Rule | Meaning |\r\n| --- | --- |\r\n| Evidence | Preserve uncertainty |\r\n' + 'Additional guidance.\n'.repeat(700)
    const selection = input.knowledgeContextResult.reasoningBinding.selectedByLayer.REASONING[0]
    const oldVersion = selection.versionId
    const oldHash = selection.contentHash
    Object.assign(selection, { packId: 'future-arl', packKey: 'andrew-new-method', versionId: 'future-arl-v2', semanticVersion: '2.0.0', contentFormat: 'MARKDOWN', contentHash: `sha256:${createHash('sha256').update(content).digest('hex')}` })
    const lineage = input.knowledgeContextResult.reasoningBinding.lineage
    lineage.versionIds = lineage.versionIds.map((id) => id === oldVersion ? selection.versionId : id)
    lineage.contentHashes = lineage.contentHashes.map((hash) => hash === oldHash ? selection.contentHash : hash)
    const originalLoader = input.loadPackContent
    input.loadPackContent = jest.fn((identity) => identity.versionId === selection.versionId
      ? Promise.resolve({ ...selection, available: true, content }) : originalLoader(identity))
    const result = await buildOutcomeStudioLiveComposition(input)
    const document = result.methodGuidance.find((entry) => entry.role === 'ARL').document
    expect(document.chunks.map((chunk) => chunk.text).join('')).toBe(content)
    expect(document.source).toMatchObject({ packId: 'future-arl', semanticVersion: '2.0.0', contentHash: selection.contentHash })
    expect(result.methodDocumentReceipts[0]).toMatchObject({ contentHash: selection.contentHash, characterCount: content.length })
    expect(JSON.stringify(result.methodDocumentReceipts)).not.toContain('Additional guidance.')
  })

  test('composes individual packs with the actual fourteen-section schema and no legacy RL or style', async () => {
    const input = makeInput({ outputTypeContent: capturedDecisionType, schemaContent: capturedDecisionSchema, schemaFormat: 'MARKDOWN' })
    input.knowledgeContextResult.context.style = null
    input.knowledgeContextResult.reasoningBinding.selectedByLayer.COMMUNICATION_PATTERN = []
    const result = await buildOutcomeStudioLiveComposition(input)
    expect(result.compositionPackage.outputBinding.requiredSections).toHaveLength(14)
    expect(result.compositionPackage.outputBinding.requiredSections[0]).toBe('title and decision context')
    expect(result.compositionPackage.outputBinding.requiredSections).not.toContain('scope')
    expect(result.compositionPackage.outputBinding.outputTypeStructure).toHaveLength(8)
    expect(result.methodPackBindings.map((item) => item.role)).toEqual(['ARL'])
    expect(result.governanceConstraints.join(' ')).toContain('intended decision authority')
    expect(result.governanceConstraints.join(' ')).toContain('otherwise identify the missing inputs')
    expect(input.loadPackContent).toHaveBeenCalledTimes(3)
  })

  test.each([
    ['out-of-order', '1. First\n3. Third'],
    ['duplicate', '1. Same\n2. Same'],
    ['oversized', Array.from({ length: 25 }, (_, i) => `${i + 1}. Section ${i + 1}`).join('\n')],
    ['empty', ''],
  ])('rejects %s individual schema structure', async (_label, entries) => {
    const input = makeInput({ schemaFormat: 'MARKDOWN', schemaContent: `## Required structure\n${entries}` })
    await expect(buildOutcomeStudioLiveComposition(input)).rejects.toMatchObject({
      reason: OUTCOME_STUDIO_LIVE_COMPOSITION_BLOCKERS.KNOWLEDGE_CONTENT_SHAPE_INVALID,
    })
  })

  test('readiness validates executable content without composing or needing an optional style', async () => {
    const input = makeInput({ buildComposition: jest.fn() })
    input.knowledgeContextResult.context.style = null
    input.knowledgeContextResult.context.renderer = { metadataOnly: true, generationEligible: false }
    const result = await resolveOutcomeStudioCompositionInputs({
      ...input,
      knowledgeContext: input.knowledgeContextResult.context,
      binding: input.knowledgeContextResult.reasoningBinding,
    })
    expect(result.outputStructure).toHaveLength(5)
    expect(result.styleSelection).toBeNull()
    expect(input.loadPackContent).toHaveBeenCalledTimes(4)
    expect(input.buildComposition).not.toHaveBeenCalled()
    expect(result).not.toHaveProperty('receipt')
  })
  test.each(['allowed', 'excluded', 'unavailable'])('prospective style source is checked before composition: %s', async mode => {
    const input = makeInput({ requestedFormat: 'MARKDOWN', buildComposition: jest.fn() })
    const binding = input.knowledgeContextResult.reasoningBinding
    binding.resolution = { styleOverlayPolicy: 'style-overlay.default-compatible.v1', request: { audienceKeys: [] } }
    const style = binding.selectedByLayer.STYLE[0]
    const content = JSON.stringify({ styleConstraints: { contractVersion: 'style-overlay.constraints.v1',
      incompatibleOutputTypes: mode === 'excluded' ? ['executive-brief'] : [], incompatibleAudienceKeys: [],
      requiredRendererCapabilities: ['CALLOUT'] } })
    style.packType = 'STYLE'; style.contentFormat = 'JSON'
    style.contentHash = `sha256:${createHash('sha256').update(content).digest('hex')}`
    binding.lineage.contentHashes = [...binding.lineage.contentHashes, style.contentHash]
    const loader = input.loadPackContent
    input.loadPackContent = jest.fn(identity => identity.packId === style.packId
      ? mode === 'unavailable' ? Promise.reject(new Error('source unavailable')) : Promise.resolve({ ...style, available: true, content })
      : loader(identity))
    const promise = resolveOutcomeStudioCompositionInputs({ ...input, binding, knowledgeContext: input.knowledgeContextResult.context })
    if (mode === 'allowed') {
      const result = await promise
      expect(result.styleOverlayReceipt).toMatchObject({ rlApproved: false, contentValidated: false,
        style: { versionId: style.versionId }, renderer: { format: 'MARKDOWN' } })
    } else await expect(promise).rejects.toThrow()
    expect(input.buildComposition).not.toHaveBeenCalled()
  })

  test('resolves an editable target through the actual canonical handoff without upgrading readiness', async () => {
    const input = makeInput({ outputTypeContent: capturedDecisionType, schemaContent: capturedDecisionSchema,
      schemaFormat: 'MARKDOWN', buildComposition: jest.fn() })
    const binding = input.knowledgeContextResult.reasoningBinding
    const context = input.knowledgeContextResult.context
    context.style = null
    binding.selectedByLayer.COMMUNICATION_PATTERN = []
    for (const [layer, content] of [['OUTPUT_TYPE', capturedDecisionType], ['OUTPUT_SCHEMA', capturedDecisionSchema]]) {
      binding.selectedByLayer[layer][0].contentHash = `sha256:${createHash('sha256').update(content).digest('hex')}`
    }
    binding.lineage.contentHashes = Object.values(binding.selectedByLayer).flat().map(pack => pack.contentHash)
    const frameworkPackage = { _id: 'editable-package', packageKey: 'fixture', version: '1.0.0', sections: [] }
    const runtimeInstance = { _id: 'editable-runtime', runtimeInstanceKey: 'editable-runtime', status: 'ACTIVE',
      packageId: frameworkPackage._id, packageKey: 'fixture', packageVersion: '1.0.0', framework_state: {} }
    const before = JSON.stringify(runtimeInstance)
    const canonical = await resolveFrameworkOutcomeStudioHandoff({ runtimeInstance, frameworkPackage,
      packBinding: binding, knowledgeContext: context, requestedOutputTypeKey: input.requestedOutputTypeKey,
      outputContractState: 'CANDIDATE' })
    expect(canonical.frameworkPackage).toBe(frameworkPackage)
    expect(canonical.handoff.status).toBe('BLOCKED')
    expect(canonical.handoff.blockers.some(blocker => blocker.code === 'HANDOFF_RESOLUTION_FAILED')).toBe(false)
    expect(canonical.handoff.runtimeIntegrity.outputContract).toMatchObject({ state: 'CANDIDATE', confirmed: false })
    const args = { ...input, binding, knowledgeContext: context }
    const resolved = await resolveOutcomeStudioCompositionInputs({ ...args, frameworkHandoff: canonical.handoff })
    const target = projectOutcomeSelectedTargetBinding({ contract: {
      outputType: { ...resolved.outputType, actualContentHash: resolved.outputType.contentHash },
      schema: { ...resolved.schema, actualContentHash: resolved.schema.contentHash }, schemaProjection: resolved.schemaProjection,
    } })
    expect(target.receipt.targetSections.required).toHaveLength(14)
    expect(target.receipt.contractIdentity.outputType.actualContentHash).toBe(binding.selectedByLayer.OUTPUT_TYPE[0].contentHash)
    expect(target.receipt.contractIdentity.schema.actualContentHash).toBe(binding.selectedByLayer.OUTPUT_SCHEMA[0].contentHash)
    for (const frameworkHandoff of [undefined, { ...canonical.handoff, claimBoundaries: canonical.handoff.claimBoundaries.slice(0, 4) }]) {
      await expect(resolveOutcomeStudioCompositionInputs({ ...args, frameworkHandoff })).rejects.toMatchObject({
        reason: OUTCOME_STUDIO_LIVE_COMPOSITION_BLOCKERS.GOVERNANCE_CONSTRAINTS_INVALID,
        details: { field: 'frameworkHandoff.claimBoundaries' },
      })
    }
    expect(canonical.handoff.status).toBe('BLOCKED')
    expect(canonical.handoff.runtimeIntegrity.outputContract.confirmed).toBe(false)
    expect(JSON.stringify(runtimeInstance)).toBe(before)
    expect(input.buildComposition).not.toHaveBeenCalled()
  })

  test('readiness fails closed on the same content identity mismatch as generation', async () => {
    const input = makeInput({ loadedOverridesByPack: { 'executive-brief': { contentHash: 'changed' } } })
    await expect(resolveOutcomeStudioCompositionInputs({
      ...input,
      knowledgeContext: input.knowledgeContextResult.context,
      binding: input.knowledgeContextResult.reasoningBinding,
    })).rejects.toMatchObject({ reason: OUTCOME_STUDIO_LIVE_COMPOSITION_BLOCKERS.KNOWLEDGE_CONTENT_IDENTITY_MISMATCH })
  })

  test('projects active content and truth identities into the composition worker', async () => {
    const input = makeInput()
    const result = await buildOutcomeStudioLiveComposition(input)

    expect(result.contractVersion).toBe('outcome-studio.live-composition-bridge.v1')
    expect(result.compositionPackage.status).toBe('READY')
    expect(result.compositionPackage.outputBinding.outputTypeStructure).toHaveLength(5)
    expect(result.compositionPackage.outputBinding.requiredSections).toHaveLength(9)
    expect(result.methodGuidance.map((entry) => entry.role)).toEqual(['ARL'])
    expect(result.methodPackBindings.map((entry) => entry.role)).toEqual(['ARL', 'RL'])
    expect(result.governanceConstraints.length).toBeGreaterThan(0)
    expect(result.governanceConstraints.length).toBeLessThanOrEqual(16)
    expect(result.governanceConstraints.join(' ')).toContain('Unsupported certainty')
    expect(result.governanceConstraints.join(' ')).toMatch(/ROI.*financial impact.*customer proof.*named customer/i)
    expect(result.governanceConstraints.join(' ')).toMatch(/Hidden.*internal.*raw source.*system-level instructions/i)
    expect(result.governanceConstraints.join(' ')).not.toMatch(/Add unsupported certainty|Internal implementation detail/)
    expect(result.generationContextConsumption.map((entry) => entry.role)).toEqual([
      'ARL',
      'OUTPUT_SCHEMA',
      'OUTPUT_TYPE',
    ])
    expect(result.generationContextConsumption).not.toEqual(expect.arrayContaining([
      expect.objectContaining({ role: 'RL' }),
      expect.objectContaining({ role: 'STYLE' }),
    ]))
    expect(result.generationContextConsumptionFingerprint).toMatch(/^sha256:[a-f0-9]{64}$/)
    expect(result.compositionPackage.truthBinding.evidenceVersion).toBe('evidence-v1')
    expect(result.compositionPackage.truthBinding.sectionTruthVersion).toBe('section-truth-v1')
    expect(input.loadPackContent).toHaveBeenCalledTimes(4)
  })

  test('records a governed RL boundary receipt when the active Markdown document is consumed', async () => {
    const renderingContent = '# Rendering guidance\n\nPreserve the complete customer-safe document.\n'
    const input = makeInput({
      renderingFormat: 'MARKDOWN',
      renderingContent,
    })
    const renderingPack = input.knowledgeContextResult.reasoningBinding.selectedByLayer.COMMUNICATION_PATTERN[0]
    const renderingHash = `sha256:${createHash('sha256').update(renderingContent, 'utf8').digest('hex')}`
    renderingPack.contentHash = renderingHash
    input.knowledgeContextResult.reasoningBinding.lineage.contentHashes = [
      ...input.knowledgeContextResult.reasoningBinding.lineage.contentHashes.map((value) => (
        value === `sha256:${'72'.repeat(32)}` ? renderingHash : value
      )),
    ]
    const result = await buildOutcomeStudioLiveComposition(input)

    expect(result.methodBoundaryReceipts).toEqual([
      expect.objectContaining({
        boundary: 'POST_GENERATION_VALIDATION',
        receiptType: 'POST_VALIDATION',
        validatorKey: 'outcome-method-document',
        status: 'PASSED',
      }),
    ])
  })

  test('fails closed when the rich Framework handoff lacks required intermediate reasoning', async () => {
    const input = makeInput()
    input.frameworkHandoff.sectionTruth = [{
      sectionKey: 'customer_context',
      sectionHash: 'sha256:section-1',
      sectionIntelligence: {},
    }]

    await expect(buildOutcomeStudioLiveComposition(input)).rejects.toMatchObject({
      code: 'OUTCOME_STUDIO_COMPOSITION_BLOCKED',
      reason: 'COMPOSITION_INTERMEDIATE_REASONING_MISSING',
      details: expect.objectContaining({
        missingArtefacts: expect.arrayContaining([
          'claimHypothesisMatrix',
          'fxGxAssessmentSignals',
          'arlRlReviewChangeRationale',
        ]),
        intermediateReasoning: expect.objectContaining({
          status: 'BLOCKED',
          artefacts: expect.any(Array),
        }),
      }),
    })
  })

  test('blocks READY_WITH_GAPS before active content loading', async () => {
    const input = makeInput({ contextStatus: 'READY_WITH_GAPS' })

    await expect(buildOutcomeStudioLiveComposition(input)).rejects.toMatchObject({
      reason: OUTCOME_STUDIO_LIVE_COMPOSITION_BLOCKERS.READY_WITH_GAPS_BLOCKED,
      details: expect.objectContaining({
        warnings: expect.arrayContaining(['A warning']),
        nextAction: 'Resolve the Framework gap.',
      }),
    })
    expect(input.loadPackContent).not.toHaveBeenCalled()
  })

  test.each(['true', 1, null])('rejects non-boolean READY_WITH_GAPS opt-in: %p', async (allowReadyWithGaps) => {
    const input = makeInput({ allowReadyWithGaps })

    await expect(buildOutcomeStudioLiveComposition(input)).rejects.toMatchObject({
      reason: OUTCOME_STUDIO_LIVE_COMPOSITION_BLOCKERS.KNOWLEDGE_CONTEXT_BLOCKED,
      details: { field: 'allowReadyWithGaps' },
    })
    expect(input.loadPackContent).not.toHaveBeenCalled()
  })

  test('allows an explicitly opted-in READY_WITH_GAPS draft while preserving readiness evidence', async () => {
    const input = makeInput({
      contextStatus: 'READY_WITH_GAPS',
      contextAvailable: true,
      bindingStatus: 'READY_WITH_GAPS',
      handoffStatus: 'READY_WITH_GAPS',
      allowReadyWithGaps: true,
    })

    const result = await buildOutcomeStudioLiveComposition(input)

    expect(result.readiness).toEqual(expect.objectContaining({
      status: 'READY_WITH_GAPS',
      draftOnly: true,
      gapCount: 4,
    }))
    expect(result.compositionPackage.readiness).toEqual(result.readiness)
    expect(result.readinessSources).toEqual({
      knowledgeContext: 'READY_WITH_GAPS',
      reasoningBinding: 'READY_WITH_GAPS',
      frameworkHandoff: 'READY_WITH_GAPS',
    })
    expect(input.loadPackContent).toHaveBeenCalledTimes(4)
  })

  test('projects the active Markdown schema into required, optional, and prohibited guidance', async () => {
    const input = makeInput({
      schemaFormat: 'MARKDOWN',
      schemaContent: '# Executive Brief Schema\n\n## Required Sections\n1. Executive Summary\n2. Current Situation\n3. Strategic Problem\n4. Value Opportunity\n5. Supporting Evidence\n6. Key Risks and Gaps\n7. Recommended Focus\n8. Limitations\n9. Lineage Summary\n\n## Optional Sections\n- Truth Certification\n- Output Warnings\n\n## Output Controls\n- Do not present uncertain inference as certified fact.',
    })

    const result = await buildOutcomeStudioLiveComposition(input)

    expect(result.compositionPackage.outputBinding.requiredSections).toEqual([
      'executive summary',
      'current situation',
      'strategic problem',
      'value opportunity',
      'supporting evidence',
      'key risks and gaps',
      'recommended focus',
      'limitations',
      'lineage summary',
    ])
    expect(result.governanceConstraints.join(' ')).toMatch(/uncertain inference.*certified fact/i)
  })

  test('projects the exact captured H3 schema children, not document metadata', async () => {
    expect(createHash('sha256').update(capturedSchema).digest('hex')).toBe('aacae5271db6bf3fdab28c3c15b0c29fb8590fec15c77a5d4899b0e4dee59dee')
    const input = makeInput({ schemaFormat: 'MARKDOWN', schemaContent: capturedSchema })
    const result = await buildOutcomeStudioLiveComposition(input)
    expect(result.compositionPackage.outputBinding.requiredSections).toEqual([
      'executive summary', 'current situation', 'strategic problem', 'value opportunity',
      'supporting evidence', 'key risks and gaps', 'recommended focus', 'limitations', 'lineage summary',
    ])
    expect(result.compositionPackage.outputBinding.optionalSections).toEqual(['truth certification', 'output warnings'])
  })

  test('ignores narrative bullets beneath explicit H3 sections', async () => {
    const input = makeInput({ schemaFormat: 'MARKDOWN', schemaContent: capturedSchema.replace(
      '### Executive Summary', '### Executive Summary\n\n- Preserve uncertainty in this narrative.',
    ) })
    const result = await buildOutcomeStudioLiveComposition(input)
    expect(result.compositionPackage.outputBinding.requiredSections).toHaveLength(9)
    expect(result.compositionPackage.outputBinding.requiredSections).not.toContain('preserve uncertainty in this narrative.')
  })

  test('preserves governance bullets beneath their own descriptive H3 heading', async () => {
    const input = makeInput({ schemaFormat: 'MARKDOWN', schemaContent: capturedSchema + '\n\n## Output Controls\n### Claim controls\n- Keep uncertain claims qualified.' })
    const result = await buildOutcomeStudioLiveComposition(input)
    expect(result.governanceConstraints.join(' ')).toContain('Keep uncertain claims qualified.')
  })

  test.each([
    ['empty explicit container', '## Required Sections\n\n## Runtime Consumers\nMetadata only.'],
    ['prose-only explicit container', '## Required Sections\nNo section definitions.\n## Runtime Consumers\nMetadata only.'],
    ['duplicate required H3', '## Required Sections\n### Summary\n### Summary'],
    ['duplicate optional H3', '## Required Sections\n### Summary\n## Optional Sections\n### Detail\n### Detail'],
    ['overlapping headings', '## Required Sections\n### Summary\n## Optional Sections\n### Summary'],
    ['duplicate containers', '## Required Sections\n### Summary\n## Required Sections\n### Detail'],
    ['mixed top-level list and H3', '## Required Sections\n- Summary\n### Detail'],
    ['blank H3', '## Required Sections\n### '],
  ])('rejects %s rather than falling back to metadata', async (_label, schemaContent) => {
    await expect(buildOutcomeStudioLiveComposition(makeInput({ schemaFormat: 'MARKDOWN', schemaContent })))
      .rejects.toMatchObject({ reason: OUTCOME_STUDIO_LIVE_COMPOSITION_BLOCKERS.KNOWLEDGE_CONTENT_SHAPE_INVALID })
  })

  test('projects a Markdown schema whose required sections are direct headings', async () => {
    const input = makeInput({
      schemaFormat: 'MARKDOWN',
      schemaContent: '# Executive Brief Schema\n\n## Executive Summary\nDecision context.\n\n## Current Situation\nVerified situation.\n\n## Strategic Problem\nDecision problem.\n\n## Value Opportunity\nValue opportunity.\n\n## Supporting Evidence\nEvidence.\n\n## Key Risks and Gaps\nRisks.\n\n## Recommended Focus\nFocus.\n\n## Limitations\nLimitations.\n\n## Lineage Summary\nLineage.\n\n## Truth Certification\nOptional.\n\n## Output Warnings\nOptional.\n\n## Prohibited Claims\n- Do not present uncertain inference as certified fact.',
    })

    const result = await buildOutcomeStudioLiveComposition(input)

    expect(result.compositionPackage.outputBinding.requiredSections).toHaveLength(9)
    expect(result.governanceConstraints.join(' ')).toMatch(/uncertain inference.*certified fact/i)
  })

  test('keeps explicitly opted-in drafts blocked when a readiness blocker is present', async () => {
    const input = makeInput({
      contextStatus: 'READY_WITH_GAPS',
      contextAvailable: true,
      allowReadyWithGaps: true,
      contextBlockers: ['required truth missing'],
      buildComposition: jest.fn(),
    })

    await expectBlockedWithoutComposition(
      input,
      OUTCOME_STUDIO_LIVE_COMPOSITION_BLOCKERS.KNOWLEDGE_CONTEXT_BLOCKED,
    )
    expect(input.loadPackContent).not.toHaveBeenCalled()
  })

  test('requires the explicit ARL activation boundary', async () => {
    const input = makeInput({ arlBoundary: '' })

    await expect(buildOutcomeStudioLiveComposition(input)).rejects.toMatchObject({
      reason: OUTCOME_STUDIO_LIVE_COMPOSITION_BLOCKERS.METHOD_BOUNDARY_MISSING,
    })
  })

  test('keeps equivalent direct-consumption identity deterministic', async () => {
    const first = await buildOutcomeStudioLiveComposition(makeInput())
    const second = await buildOutcomeStudioLiveComposition(makeInput())

    expect(second.generationContextConsumption).toEqual(first.generationContextConsumption)
    expect(second.generationContextConsumptionFingerprint)
      .toBe(first.generationContextConsumptionFingerprint)
  })

  test('uses only the canonical builder and handoff truth identities', async () => {
    const input = makeInput()
    input.frameworkState.evidence_pack.lineage.builder.version = ''
    input.frameworkState.evidence_pack.evidenceVersion = 'alias-evidence-version'
    input.frameworkState.sectionTruthVersion = 'alias-section-truth-version'

    await expect(buildOutcomeStudioLiveComposition(input)).rejects.toMatchObject({
      reason: OUTCOME_STUDIO_LIVE_COMPOSITION_BLOCKERS.TRUTH_IDENTITY_MISSING,
    })
  })

  test.each([
    ['case', 'EXECUTIVE CONTEXT'],
    ['trimming', '  Executive context  '],
    ['repeated spaces', 'Executive   context'],
    ['tab', 'Executive\tcontext'],
    ['underscore', 'Executive_context'],
  ])('rejects Markdown structure duplicates after %s normalization', async (_dimension, duplicateValue) => {
    const buildComposition = jest.fn()
    const input = makeInput({
      buildComposition,
      outputTypeContent: contentByPack['executive-brief'].replace(
        '2. Material findings grounded in Certified Truth',
        `2. ${duplicateValue}`,
      ),
    })

    await expectBlockedWithoutComposition(
      input,
      OUTCOME_STUDIO_LIVE_COMPOSITION_BLOCKERS.KNOWLEDGE_CONTENT_SHAPE_INVALID,
    )
  })

  test('requires all Framework claim-boundary types', async () => {
    const input = makeInput()
    input.frameworkHandoff.claimBoundaries = input.frameworkHandoff.claimBoundaries.slice(0, 4)

    await expect(buildOutcomeStudioLiveComposition(input)).rejects.toMatchObject({
      reason: OUTCOME_STUDIO_LIVE_COMPOSITION_BLOCKERS.GOVERNANCE_CONSTRAINTS_INVALID,
    })
  })

  test('rejects malformed schema arrays', async () => {
    const input = makeInput({
      schemaContent: 'schemas:\n  executive-brief-schema:\n    required_sections: not-an-array',
    })

    await expect(buildOutcomeStudioLiveComposition(input)).rejects.toMatchObject({
      reason: OUTCOME_STUDIO_LIVE_COMPOSITION_BLOCKERS.KNOWLEDGE_CONTENT_SHAPE_INVALID,
    })
  })

  test.each([
    ['packId', { packId: '' }],
    ['versionId', { versionId: '' }],
    ['packKey', { packKey: '' }],
    ['semanticVersion', { semanticVersion: '' }],
    ['contentHash', { contentHash: '' }],
    ['status', { status: '' }],
    ['status', { status: 'DRAFT' }],
  ])('rejects missing or inactive returned %s metadata', async (_field, override) => {
    const buildComposition = jest.fn()
    const input = makeInput({
      buildComposition,
      loadedOverridesByPack: { 'executive-brief': override },
    })

    await expectBlockedWithoutComposition(
      input,
      OUTCOME_STUDIO_LIVE_COMPOSITION_BLOCKERS.KNOWLEDGE_CONTENT_IDENTITY_MISMATCH,
    )
  })

  test.each([
    ['packId', { packId: 'pack-other' }],
    ['versionId', { versionId: 'version-other' }],
    ['packKey', { packKey: 'other-pack' }],
    ['semanticVersion', { semanticVersion: '9.9.9' }],
    ['contentHash', { contentHash: 'hash-other' }],
  ])('rejects mismatched returned %s metadata', async (_field, override) => {
    const buildComposition = jest.fn()
    const input = makeInput({
      buildComposition,
      loadedOverridesByPack: { 'executive-brief': override },
    })

    await expectBlockedWithoutComposition(
      input,
      OUTCOME_STUDIO_LIVE_COMPOSITION_BLOCKERS.KNOWLEDGE_CONTENT_IDENTITY_MISMATCH,
    )
  })

  test('rejects an unsupported persisted content format without composing', async () => {
    const buildComposition = jest.fn()
    const input = makeInput({
      buildComposition,
      outputTypeFormat: '',
      loadedOverridesByPack: { 'executive-brief': { contentFormat: 'TOML' } },
    })

    await expectBlockedWithoutComposition(
      input,
      OUTCOME_STUDIO_LIVE_COMPOSITION_BLOCKERS.KNOWLEDGE_CONTENT_FORMAT_UNSUPPORTED,
    )
  })

  test('rejects a missing persisted content format without composing', async () => {
    const buildComposition = jest.fn()
    const input = makeInput({
      buildComposition,
      outputTypeFormat: '',
      loadedOverridesByPack: { 'executive-brief': { contentFormat: '' } },
    })

    await expectBlockedWithoutComposition(
      input,
      OUTCOME_STUDIO_LIVE_COMPOSITION_BLOCKERS.KNOWLEDGE_CONTENT_IDENTITY_MISMATCH,
    )
  })

  test('rejects a persisted content format that conflicts with an optional binding hint', async () => {
    const buildComposition = jest.fn()
    const input = makeInput({
      buildComposition,
      loadedOverridesByPack: { 'executive-brief': { contentFormat: 'JSON' } },
    })

    await expectBlockedWithoutComposition(
      input,
      OUTCOME_STUDIO_LIVE_COMPOSITION_BLOCKERS.KNOWLEDGE_CONTENT_IDENTITY_MISMATCH,
    )
  })

  test('rejects an inactive selected activation before composing', async () => {
    const buildComposition = jest.fn()
    const input = makeInput({ buildComposition })
    input.knowledgeContextResult.reasoningBinding.selectedByLayer.OUTPUT_TYPE[0].status = 'DRAFT'

    await expectBlockedWithoutComposition(
      input,
      OUTCOME_STUDIO_LIVE_COMPOSITION_BLOCKERS.KNOWLEDGE_CONTENT_IDENTITY_MISMATCH,
    )
  })

  test('rejects a selected activation missing its activation ID before composing', async () => {
    const buildComposition = jest.fn()
    const input = makeInput({ buildComposition })
    input.knowledgeContextResult.reasoningBinding.selectedByLayer.OUTPUT_TYPE[0].activationId = ''

    await expectBlockedWithoutComposition(
      input,
      OUTCOME_STUDIO_LIVE_COMPOSITION_BLOCKERS.KNOWLEDGE_CONTENT_IDENTITY_MISMATCH,
    )
  })

  test('rejects a selected activation missing from active lineage before composing', async () => {
    const buildComposition = jest.fn()
    const input = makeInput({
      buildComposition,
      bindingLineageOverrides: { activationIds: [] },
    })

    await expectBlockedWithoutComposition(
      input,
      OUTCOME_STUDIO_LIVE_COMPOSITION_BLOCKERS.KNOWLEDGE_CONTENT_IDENTITY_MISMATCH,
    )
  })

  test('rejects a selected version missing from active lineage before composing', async () => {
    const buildComposition = jest.fn()
    const input = makeInput({
      buildComposition,
      bindingLineageOverrides: { versionIds: [] },
    })

    await expectBlockedWithoutComposition(
      input,
      OUTCOME_STUDIO_LIVE_COMPOSITION_BLOCKERS.KNOWLEDGE_CONTENT_IDENTITY_MISMATCH,
    )
  })

  test('rejects a selected content hash missing from active lineage before composing', async () => {
    const buildComposition = jest.fn()
    const input = makeInput({
      buildComposition,
      bindingLineageOverrides: { contentHashes: [] },
    })

    await expectBlockedWithoutComposition(
      input,
      OUTCOME_STUDIO_LIVE_COMPOSITION_BLOCKERS.KNOWLEDGE_CONTENT_IDENTITY_MISMATCH,
    )
  })

  test('rejects missing schema prohibition governance before composing', async () => {
    const buildComposition = jest.fn()
    const input = makeInput({
      buildComposition,
      schemaContent: contentByPack['executive-brief-schema'].replace(
        '    prohibited:\n      - Unsupported certainty',
        '',
      ),
    })

    await expectBlockedWithoutComposition(
      input,
      OUTCOME_STUDIO_LIVE_COMPOSITION_BLOCKERS.KNOWLEDGE_CONTENT_SHAPE_INVALID,
    )
  })

  test('rejects malformed schema prohibition governance before composing', async () => {
    const buildComposition = jest.fn()
    const input = makeInput({
      buildComposition,
      schemaContent: contentByPack['executive-brief-schema'].replace(
        '    prohibited:\n      - Unsupported certainty',
        '    prohibited: unsupported',
      ),
    })

    await expectBlockedWithoutComposition(
      input,
      OUTCOME_STUDIO_LIVE_COMPOSITION_BLOCKERS.KNOWLEDGE_CONTENT_SHAPE_INVALID,
    )
  })

  test('requires selected-format RL export permission', async () => {
    const input = makeInput({
      requestedFormat: 'MARKDOWN',
      renderingContent: contentByPack['rendering-layer'].replace('allowed: true', 'allowed: false'),
    })

    await expect(buildOutcomeStudioLiveComposition(input)).rejects.toMatchObject({
      reason: OUTCOME_STUDIO_LIVE_COMPOSITION_BLOCKERS.METHOD_GUIDANCE_INVALID,
    })
  })

  test('rejects missing RL guidance fields', async () => {
    const input = makeInput({
      renderingContent: 'pack:\n  key: rendering-layer\n  principle: Present a clear response.',
    })

    await expect(buildOutcomeStudioLiveComposition(input)).rejects.toMatchObject({
      reason: OUTCOME_STUDIO_LIVE_COMPOSITION_BLOCKERS.KNOWLEDGE_CONTENT_SHAPE_INVALID,
    })
  })

  test('rejects non-string structured output entries', async () => {
    const input = makeInput({
      outputTypeFormat: 'YAML',
      outputTypeContent: `outputTypeStructure:
  - Executive context
  - { invalid: true }
  - Business implications
  - Recommended decisions
  - Immediate actions`,
    })

    await expect(buildOutcomeStudioLiveComposition(input)).rejects.toMatchObject({
      reason: OUTCOME_STUDIO_LIVE_COMPOSITION_BLOCKERS.KNOWLEDGE_CONTENT_SHAPE_INVALID,
    })
  })

  test('rejects an output type without governance rules', async () => {
    const input = makeInput({
      outputTypeContent: contentByPack['executive-brief'].split('## Governance Rules')[0],
    })

    await expect(buildOutcomeStudioLiveComposition(input)).rejects.toMatchObject({
      reason: OUTCOME_STUDIO_LIVE_COMPOSITION_BLOCKERS.GOVERNANCE_CONSTRAINTS_INVALID,
    })
  })
})
