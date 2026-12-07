import { describe, expect, test } from '@jest/globals'
import { generateChecksum as hash } from '../services/governanceAudit/checksumService.js'
import { NATIVE_EXPRESSION_PROFILE_VERSION, NATIVE_EXPRESSION_REFINEMENT_PROFILE_VERSION,
  NATIVE_EXPRESSION_PRESENTATION_PROFILE_VERSION, NATIVE_EXPRESSION_SURFACE_PROFILE_VERSION, NATIVE_EXPRESSION_SCOPED_SURFACE_PROFILE_VERSION, NATIVE_EXPRESSION_NAVIGATION_PROFILE_VERSION, NATIVE_EXPRESSION_ACCESSIBLE_PROFILE_VERSION, NATIVE_EXPRESSION_DOCUMENT_PROFILE_VERSION, NATIVE_EXPRESSION_SECTION_ALIGNED_PROFILE_VERSION, NATIVE_EXPRESSION_PORTABLE_PROFILE_VERSION, NATIVE_EXPRESSION_VISIBLE_QUOTE_PROFILE_VERSION, NATIVE_EXPRESSION_QUOTE_SPACING_PROFILE_VERSION,
  renderNativeExpressionSection, buildNativeExpressionSection,
  reverseNativeExpressionSection, buildNativeExpressionTitle, buildNativeExpressionManifest,
  assertNativeExpressionManifest, assertNativeExpressionCandidate } from '../utils/outcomeNativeExpressionProfile.js'

const fixture = () => {
  const quote = 'The page states a future change.\n1) This line belongs to the quotation.'
  const projection = { nativeSourceProposal: { assertions: [{ sourceUrl: 'https://www.gov.uk/source', exactExcerpt: quote }] },
    sectionLedger: [{ targetSectionKey: 'source-statements' }] }
  const planned = { sectionKey: 'source-statements', heading: 'Supporting evidence.', qualification: 'Currentness unverified.',
    keyMessages: [`Source-grounded interpretation (not independently verified):\n\n1) Existing topic\n“${quote}” (Source passage 4)\n\nInterpretation (use-now vs needs-proof): Attributed wording only.\n\n“${quote}” (Source passage 4)\n\nBuying roles and funding\nUnknown.\n\nSources cited in this briefing\nSource passage 4.`] }
  return { quote, projection, planned }
}

describe('native expression-only formatting', () => {
  test('preserves every repeated quote and source locator while moving the exact role label to qualifications', () => {
    const { quote, projection, planned } = fixture(), before = JSON.stringify({ projection, planned })
    const rendered = renderNativeExpressionSection(planned, projection)
    expect(rendered.heading).toBe('Supporting evidence')
    expect(rendered.body).toContain('### 1) Existing topic')
    expect(rendered.body).toContain('### Buying roles and funding')
    expect(rendered.body).toContain('### Sources cited in this briefing')
    expect(rendered.body.split(`<blockquote>“${quote}”</blockquote> (Source passage 4)`).length).toBe(3)
    expect(rendered.body).not.toContain('### 1) This line belongs to the quotation.')
    expect(rendered.body).toContain('Interpretation: Attributed wording only.')
    expect(rendered.qualification).toBe('Currentness unverified.\n\nSource-grounded interpretation (not independently verified):')
    expect(reverseNativeExpressionSection(rendered, rendered.manifest)).toEqual({ sectionKey: planned.sectionKey,
      heading: planned.heading, body: planned.keyMessages[0], qualification: planned.qualification })
    expect(JSON.stringify({ projection, planned })).toBe(before)
    expect(rendered.manifest.edits.filter(row => row.kind.startsWith('QUOTE_'))
      .every(row => row.before === '' && ['<blockquote>', '</blockquote>'].includes(row.after))).toBe(true)
  })

  test('retains interpretation labels when no equivalent source qualifier is visible', () => {
    const { projection } = fixture()
    const rendered = renderNativeExpressionSection({ sectionKey: 'source-statements', heading: 'Source',
      body: 'Interpretation (use-now vs needs-proof): Attributed wording.', qualification: '' }, projection)
    expect(rendered.body).toBe('Interpretation (use-now vs needs-proof): Attributed wording.')
  })

  test('keeps interpretation-label text inside admitted quotations byte-identical while shortening only surrounding prose', () => {
    const label = 'Interpretation (use-now vs needs-proof):'
    const quote = `Exact source wording. ${label} keep this label.`
    const projection = { nativeSourceProposal: { assertions: [{ sourceUrl: 'https://www.gov.uk/source', exactExcerpt: quote }] } }
    const planned = { sectionKey: 'source-statements', heading: 'Source.', qualification: '',
      body: `Source-grounded interpretation (not independently verified):\n\n${label} Before quote.\n“${quote}” (Source passage 4)\n${label} After quote.\n“${quote}” (Source passage 4)` }
    const rendered = renderNativeExpressionSection(planned, projection)
    expect(rendered.body).toContain('Interpretation: Before quote.')
    expect(rendered.body).toContain('Interpretation: After quote.')
    expect(rendered.body.split(`<blockquote>“${quote}”</blockquote> (Source passage 4)`).length).toBe(3)
    expect(rendered.manifest.edits.filter(edit => edit.kind === 'INTERPRETATION_LABEL')).toHaveLength(2)
    expect(reverseNativeExpressionSection(rendered, rendered.manifest).body).toBe(planned.body)
  })

  test.each([NATIVE_EXPRESSION_PROFILE_VERSION, NATIVE_EXPRESSION_REFINEMENT_PROFILE_VERSION, NATIVE_EXPRESSION_PRESENTATION_PROFILE_VERSION, NATIVE_EXPRESSION_SURFACE_PROFILE_VERSION, NATIVE_EXPRESSION_SCOPED_SURFACE_PROFILE_VERSION, NATIVE_EXPRESSION_NAVIGATION_PROFILE_VERSION, NATIVE_EXPRESSION_ACCESSIBLE_PROFILE_VERSION, NATIVE_EXPRESSION_DOCUMENT_PROFILE_VERSION, NATIVE_EXPRESSION_SECTION_ALIGNED_PROFILE_VERSION, NATIVE_EXPRESSION_PORTABLE_PROFILE_VERSION, NATIVE_EXPRESSION_VISIBLE_QUOTE_PROFILE_VERSION, NATIVE_EXPRESSION_QUOTE_SPACING_PROFILE_VERSION])(
    'binds %s to the exact narrative, prior shaping and failed RL without copying the source body', profileVersion => {
    const { projection, planned } = fixture()
    const basis = { witness: { sections: [{ sectionKey: planned.sectionKey, contentHash: hash(planned.keyMessages[0]) }] } }
    const narrative = { stageKey: 'OUTCOME_NARRATIVE_PLAN', status: 'SUCCEEDED', stageExecutionId: 'narrative',
      outputSnapshot: { sections: [planned] } }
    narrative.outputFingerprint = hash(narrative.outputSnapshot)
    const output = { expressionProfileVersion: profileVersion, title: buildNativeExpressionTitle(projection, { profileVersion }),
      narrativePlanStageExecutionId: narrative.stageExecutionId, narrativePlanOutputFingerprint: narrative.outputFingerprint,
      remediationSourceStageExecutionId: 'failed-rl', remediationSourceAttemptFingerprint: 'a'.repeat(64),
      revisionOfStageExecutionId: 'prior-shaping', revisionOfOutputFingerprint: 'b'.repeat(64),
      sections: [{ sectionKey: planned.sectionKey, ...buildNativeExpressionSection(planned, { projection, profileVersion }) }] }
    const expression = buildNativeExpressionManifest({ projection, basis, output, sourceStageExecution: narrative })
    expect(assertNativeExpressionManifest({ projection, basis, output, expression })).toBe(expression)
    expect(assertNativeExpressionManifest({ projection: {}, basis, output, expression })).toBe(expression)
    const candidate = { title: output.title, sections: output.sections.map(({ sectionKey: _key, ...section }) => section) }
    expect(assertNativeExpressionCandidate({ candidate, projection, basis, expression })).toBe(expression)
    const tampered = structuredClone(output)
    tampered.sections[0].body += ' Added meaning.'
    expect(() => assertNativeExpressionManifest({ projection, basis, output: tampered, expression })).toThrow()
    expect(() => assertNativeExpressionManifest({ projection, basis, output: { ...output, title: 'Unrelated' }, expression })).toThrow()
    expect(() => assertNativeExpressionManifest({ projection, basis, output,
      expression: { ...expression, sourceNarrative: { ...expression.sourceNarrative, outputFingerprint: 'c'.repeat(64) } } })).toThrow()
  })

  test('rejects arbitrary markup placements and changes to the original body even when rendered hashes are resealed', () => {
    const { projection, planned } = fixture(), rendered = renderNativeExpressionSection(planned, projection)
    const changed = structuredClone(rendered)
    changed.manifest.edits.push({ index: changed.body.length, before: '', after: '### ', kind: 'TOPIC_HEADING' })
    changed.body += '### '
    changed.manifest.bodyHash = hash(changed.body)
    expect(() => reverseNativeExpressionSection(changed, changed.manifest)).toThrow()
    expect(() => renderNativeExpressionSection({ ...planned, diagram: { present: true, description: 'New diagram', accessibleText: 'New diagram' } }, projection)).toThrow()
  })

  test('requires one evidenced host for the source-attributed title', () => {
    const { projection } = fixture()
    expect(buildNativeExpressionTitle(projection)).toBe('gov.uk — source-attributed briefing')
    projection.nativeSourceProposal.assertions.push({ sourceUrl: 'https://example.org/other', exactExcerpt: 'Other source' })
    expect(() => buildNativeExpressionTitle(projection)).toThrow()
  })

  test('v2 keeps v1 frozen while using visible plain quotes and bold qualification anchors only outside source excerpts', () => {
    const profileVersion = NATIVE_EXPRESSION_REFINEMENT_PROFILE_VERSION
    const quote = 'Current sponsorship is unverified.\n2) Literal source heading.'
    const projection = { nativeSourceProposal: { assertions: [{ sourceUrl: 'https://www.gov.uk/source', exactExcerpt: quote }] } }
    const planned = { sectionKey: 'source-statements', heading: 'Source.', qualification: 'Source qualification.',
      body: `Source-grounded interpretation (not independently verified):\n\n1) Topic\n“${quote}” (Source passage 4) Current sponsorship remains unverified.\n\n“${quote}” (Source passage 4)` }
    const before = JSON.stringify({ projection, planned })
    const legacy = renderNativeExpressionSection(planned, projection)
    expect(legacy).toEqual(renderNativeExpressionSection(planned, projection, { profileVersion: NATIVE_EXPRESSION_PROFILE_VERSION }))
    expect(legacy.body).toContain('### 1) Topic')
    expect(legacy.body).toContain(`<blockquote>“${quote}”</blockquote>`)
    const refined = renderNativeExpressionSection(planned, projection, { profileVersion })
    expect(refined.body).toContain('**1) Topic**')
    expect(refined.body).not.toContain('### ')
    expect(refined.body).not.toContain('<blockquote>')
    expect(refined.body.split(`Quoted source text:\n\n“${quote}”\n\n (Source passage 4)`).length).toBe(3)
    expect(refined.body).toContain('\n\n**Qualification:**\n\nCurrent sponsorship remains unverified.\n\n')
    expect(refined.manifest.edits.filter(edit => edit.kind === 'INLINE_QUALIFICATION')).toHaveLength(1)
    expect(refined.qualification).toBe('**Qualification:**\n\nSource qualification.\n\nSource-grounded interpretation (not independently verified):')
    expect(reverseNativeExpressionSection(refined, refined.manifest, { profileVersion }).body).toBe(planned.body)
    expect(() => reverseNativeExpressionSection(refined, refined.manifest)).toThrow()
    expect(() => reverseNativeExpressionSection(legacy, legacy.manifest, { profileVersion })).toThrow()
    expect(buildNativeExpressionTitle(projection, { profileVersion })).toBe('GOV.UK - source-attributed briefing')
    expect(buildNativeExpressionTitle(projection)).toBe('gov.uk — source-attributed briefing')
    expect(JSON.stringify({ projection, planned })).toBe(before)
  })

  test('v3 fences exact multiline sources with a longer marker and separates only external locators and footer paragraphs', () => {
    const profileVersion = NATIVE_EXPRESSION_PRESENTATION_PROFILE_VERSION
    const quote = 'Exact text.\r\n`````\r\n1) Source list line.\r\n(Source passage 9, UTF16_CODE_UNIT: 1–2)\r\nCurrent sponsorship is unverified.'
    const projection = { nativeSourceProposal: { assertions: [{ sourceUrl: 'https://www.gov.uk/source', exactExcerpt: quote }] } }
    const body = `Source-grounded interpretation (not independently verified):\n\n1) Topic\n“${quote}” (Source passage 4, UTF16_CODE_UNIT: 10–20) Current sponsorship is unverified.\n\nCurrent sponsorship is unverified.\n\nSources cited in this briefing\n- Source passage 4: Exact locator one\n- Source passage 9: Exact locator two`
    const planned = { sectionKey: 'source-statements', heading: 'Direct answer or current conclusion.', body, qualification: '' }
    const old1 = renderNativeExpressionSection(planned, projection)
    const old2 = renderNativeExpressionSection(planned, projection, { profileVersion: NATIVE_EXPRESSION_REFINEMENT_PROFILE_VERSION })
    const rendered = renderNativeExpressionSection(planned, projection, { profileVersion })
    expect(rendered.heading).toBe('Direct answer or current conclusion')
    expect(rendered.body).toContain('### 1) Topic')
    expect(rendered.body).toContain(`Quoted source text:\n\n${'`'.repeat(6)}\n“${quote}”\n${'`'.repeat(6)}\n\n`)
    expect(rendered.body).toContain('\n\n**Citation:**\n\n(Source passage 4, UTF16_CODE_UNIT: 10–20)\n\n')
    expect(rendered.body).not.toContain('**Citation:**\n\n(Source passage 9, UTF16_CODE_UNIT: 1–2)')
    expect(rendered.body).toContain('- Source passage 4: Exact locator one\n\n- Source passage 9: Exact locator two')
    expect(rendered.body.split('Current sponsorship is unverified.').length).toBe(body.split('Current sponsorship is unverified.').length)
    expect(rendered.manifest.edits.some(edit => edit.kind.startsWith('INLINE_QUALIFICATION'))).toBe(false)
    expect(reverseNativeExpressionSection(rendered, rendered.manifest, { profileVersion }).body).toBe(body)
    expect(() => reverseNativeExpressionSection(rendered, rendered.manifest)).toThrow()
    expect(renderNativeExpressionSection(planned, projection)).toEqual(old1)
    expect(renderNativeExpressionSection(planned, projection, { profileVersion: NATIVE_EXPRESSION_REFINEMENT_PROFILE_VERSION })).toEqual(old2)
    expect(buildNativeExpressionTitle(projection, { profileVersion })).toBe('GOV.UK - source-attributed briefing')
  })
})

test('surface profile keeps exact schema punctuation and completes only a terminal qualification colon', () => {
  const {projection, planned}=fixture()
  const v3=renderNativeExpressionSection(planned,projection,{profileVersion:NATIVE_EXPRESSION_PRESENTATION_PROFILE_VERSION})
  const v4=renderNativeExpressionSection(planned,projection,{profileVersion:NATIVE_EXPRESSION_SURFACE_PROFILE_VERSION})
  expect(v4.heading).toBe(planned.heading)
  expect(v4.body).toBe(v3.body)
  expect(v4.qualification).toBe(v3.qualification.replace(/:$/, ''))
  expect(reverseNativeExpressionSection(v4,v4.manifest,{profileVersion:NATIVE_EXPRESSION_SURFACE_PROFILE_VERSION}).body).toBe(planned.keyMessages[0])
  const tampered=structuredClone(v4); tampered.heading= v3.heading
  expect(()=>reverseNativeExpressionSection(tampered,v4.manifest,{profileVersion:NATIVE_EXPRESSION_SURFACE_PROFILE_VERSION})).toThrow()
})

test('scoped surface profile preserves every native v4 body and qualification byte',()=>{
const {projection,planned}=fixture();
const four=renderNativeExpressionSection(planned,projection,{profileVersion:NATIVE_EXPRESSION_SURFACE_PROFILE_VERSION});
const five=renderNativeExpressionSection(planned,projection,{profileVersion:NATIVE_EXPRESSION_SCOPED_SURFACE_PROFILE_VERSION});
expect(five).toEqual(four);
expect(reverseNativeExpressionSection(five,five.manifest,{profileVersion:NATIVE_EXPRESSION_SCOPED_SURFACE_PROFILE_VERSION}).body).toBe(planned.keyMessages[0]);
})

test('navigation profile preserves all raw v5 section bytes',()=>{const {projection,planned}=fixture();expect(renderNativeExpressionSection(planned,projection,{profileVersion:NATIVE_EXPRESSION_NAVIGATION_PROFILE_VERSION})).toEqual(renderNativeExpressionSection(planned,projection,{profileVersion:NATIVE_EXPRESSION_SCOPED_SURFACE_PROFILE_VERSION}));})

test('accessible profile keeps raw v6 body and qualification unchanged',()=>{const {projection,planned}=fixture();expect(renderNativeExpressionSection(planned,projection,{profileVersion:NATIVE_EXPRESSION_ACCESSIBLE_PROFILE_VERSION})).toEqual(renderNativeExpressionSection(planned,projection,{profileVersion:NATIVE_EXPRESSION_NAVIGATION_PROFILE_VERSION}));})

test('document profile preserves raw v7 body and qualification byte-for-byte',()=>{const {projection,planned}=fixture();expect(renderNativeExpressionSection(planned,projection,{profileVersion:NATIVE_EXPRESSION_DOCUMENT_PROFILE_VERSION})).toEqual(renderNativeExpressionSection(planned,projection,{profileVersion:NATIVE_EXPRESSION_ACCESSIBLE_PROFILE_VERSION}));})

test('section-aligned profile preserves raw v8 body and qualification exactly',()=>{const {projection,planned}=fixture();expect(renderNativeExpressionSection(planned,projection,{profileVersion:NATIVE_EXPRESSION_SECTION_ALIGNED_PROFILE_VERSION})).toEqual(renderNativeExpressionSection(planned,projection,{profileVersion:NATIVE_EXPRESSION_DOCUMENT_PROFILE_VERSION}));})

test('portable profile keeps raw v9 body and qualification byte-identical',()=>{const {projection,planned}=fixture();expect(renderNativeExpressionSection(planned,projection,{profileVersion:NATIVE_EXPRESSION_PORTABLE_PROFILE_VERSION})).toEqual(renderNativeExpressionSection(planned,projection,{profileVersion:NATIVE_EXPRESSION_SECTION_ALIGNED_PROFILE_VERSION}));})

test('visible-quotation profile preserves raw v10 body and qualification bytes',()=>{const {projection,planned}=fixture();expect(renderNativeExpressionSection(planned,projection,{profileVersion:NATIVE_EXPRESSION_VISIBLE_QUOTE_PROFILE_VERSION})).toEqual(renderNativeExpressionSection(planned,projection,{profileVersion:NATIVE_EXPRESSION_PORTABLE_PROFILE_VERSION}));})

test('spacing profile preserves raw v11 body and qualification bytes',()=>{const {projection,planned}=fixture();expect(renderNativeExpressionSection(planned,projection,{profileVersion:NATIVE_EXPRESSION_QUOTE_SPACING_PROFILE_VERSION})).toEqual(renderNativeExpressionSection(planned,projection,{profileVersion:NATIVE_EXPRESSION_VISIBLE_QUOTE_PROFILE_VERSION}));})
