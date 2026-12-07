import { describe, expect, test } from '@jest/globals'
import { createHash } from 'node:crypto'
import { makeGovernedSectionLayoutFixture, makePortableSectionLayoutFixture } from './fixtures/outcomeGovernedSectionLayoutFixture.js'
import { buildGovernedDraftCustomerContent } from '../services/outcomeGovernedDraftContentService.js'
import { projectOutcomeRlRenderedSurfaceContext } from '../services/outcomeRenderedExpressionRlSurfaceProjection.js'
const sha = value => createHash('sha256').update(value).digest('hex')
const fixture = () => ({
  contextVersion: 'original',
  candidate: { title: 'Source briefing', visibleGaps: ['Currentness unverified.'], sections: [{
    sectionKey: 'evidence', heading: 'Supporting evidence.',
    body: '### Existing topic\n\nQuoted source text:\n\n````\n“Exact source wording.”\n````',
    qualification: '**Qualification:**\n\nNot independently verified.',
    diagram: { present: false, description: '', accessibleText: '' },
  }] },
  evidenceToMeaning: { mode: 'NATIVE_SOURCE_ASSERTIONS', nativeSourceProposal: { assertions: [{
    evidenceReference: 'source-one', exactExcerpt: 'Exact source wording.',
    review: { status: 'ACCEPTED', rationale: 'Operator-only review note.' },
    unknowns: ['Currentness unverified.'],
  }] } },
  nativeExpression: { profileVersion: 'native-readable-expression.v4', sections: [{ edits: ['private recipe'] }] },
  selectedOutputDocuments: [{ content: 'Exact selected schema.' }],
  selectedOutputContract: { contractVersion: 'selected-output-review-contract.v1' },
})

describe('native customer surface RL projection', () => {
  test('portable source format and corrected layout are bound only to the new surface receipt', () => {
    const original = fixture(), input = makePortableSectionLayoutFixture()
    original.nativeExpression.profileVersion = 'native-readable-expression.v10'
    original.candidate = { title: input.title, sections: input.sections, visibleGaps: [] }
    const before = JSON.stringify(original), result = projectOutcomeRlRenderedSurfaceContext(original)
    expect(result.projectionReceipt.contractVersion).toBe('rl-rendered-customer-surface.v7')
    expect(result.projectionReceipt.sectionLayout.contractVersion).toBe('governed-section-layout.v2')
    expect(result.context.candidate.sourceQuoteFormat).toBe('COMMONMARK_LITERAL_V1')
    expect(result.projectionReceipt.renderer.sourceQuoteFormat).toBe('COMMONMARK_LITERAL_V1')
    expect(result.context.candidate.content).not.toContain('````source-quote')
    expect(JSON.stringify(original)).toBe(before)
  })
  test('aligned view binds generic title and exact source-layout receipts without mutating its raw candidate', () => {
    const original = fixture(), input = makeGovernedSectionLayoutFixture()
    original.nativeExpression.profileVersion = 'native-readable-expression.v9'
    original.candidate = { title: input.title, sections: input.sections, visibleGaps: [] }
    const before = JSON.stringify(original), result = projectOutcomeRlRenderedSurfaceContext(original)
    expect(result.projectionReceipt.contractVersion).toBe('rl-rendered-customer-surface.v6')
    expect(result.projectionReceipt.sectionLayout.moves).toHaveLength(3)
    expect(result.projectionReceipt.sectionLayout.headingQualifiers).toHaveLength(5)
    expect(result.context.candidate.content).toContain('# Source-attributed briefing\n')
    expect(result.context.candidate.markdownHeadingOffset).toBe(0)
    expect(result.projectionReceipt.sourceCandidateHash).toBe(sha(JSON.stringify(original.candidate)))
    expect(result.projectionReceipt.renderedSurfaceHash).toBe(sha(JSON.stringify(result.context.candidate)))
    expect(JSON.stringify(original)).toBe(before)
  })
  test.each([['native-readable-expression.v6', 'rl-rendered-customer-surface.v3'], ['native-readable-expression.v8', 'rl-rendered-customer-surface.v5']])('%s binds the exact one-time citation move and heading contract', (profileVersion, receiptVersion) => {
    const original = fixture(); original.nativeExpression.profileVersion = profileVersion
    const lead = 'This list covers the briefing citations. Passage 6 is retained for traceability and omitted here. Its overlap with cited passage 4 does not establish corroboration.'
    original.candidate.sections = [
      { heading: 'Direct answer or current conclusion.', body: 'Answer.\n\n' + lead + '\n\n### Sources cited in this briefing (source assertions, not independent verification):\n\n- Source passage 4: Website Source — https://www.gov.uk/source (UTF16_CODE_UNIT: 1–3)', qualification: '' },
      { heading: 'Supporting evidence and source lineage.', body: 'Existing evidence.', qualification: '' },
    ]
    const before = JSON.stringify(original), result = projectOutcomeRlRenderedSurfaceContext(original)
    expect(result.projectionReceipt.contractVersion).toBe(receiptVersion)
    expect(result.projectionReceipt.navigationMove).toMatchObject({ sourceSectionIndex: 0, targetSectionIndex: 1, sourceStart: 9, targetStart: 20 })
    expect(result.projectionReceipt.navigationMove.blockHash).toBe(sha(original.candidate.sections[0].body.slice(9)))
    expect(result.context.candidate.content).toBe(buildGovernedDraftCustomerContent({ outputSnapshot: { ...original.candidate, expressionProfileVersion: profileVersion } }).customerContent.markdown)
    if (profileVersion === 'native-readable-expression.v8') {
      expect(result.context.candidate.markdownHeadingOffset).toBe(0)
      expect(result.projectionReceipt.renderer.headingOffset).toBe(0)
      expect(result.projectionReceipt.renderer.headingLevels).toEqual({ '#': 'h1', '##': 'h2', '###': 'h3' })
    } else expect(result.context.candidate).not.toHaveProperty('markdownHeadingOffset')
    expect(JSON.stringify(original)).toBe(before)
  })
  test('binds scoped v5 output to a distinct receipt while using the same shared customer writer', () => {
    const original = fixture(); original.nativeExpression.profileVersion = 'native-readable-expression.v5'
    const result = projectOutcomeRlRenderedSurfaceContext(original)
    const shaped = { outputSnapshot: { ...original.candidate, expressionProfileVersion: 'native-readable-expression.v5' } }
    expect(result.context.candidate.content).toBe(buildGovernedDraftCustomerContent(shaped).customerContent.markdown)
    expect(result.context.candidate.content).toContain('**Section qualification:** Not independently verified.')
    expect(result.projectionReceipt.contractVersion).toBe('rl-rendered-customer-surface.v2')
    expect(result.auditProjectionReceipt.contractVersion).toBe('rl-render-audit-projection.v2')
    expect(original.nativeExpression.profileVersion).toBe('native-readable-expression.v5')
  })
  test('supports the first selected native authored review without an expression recipe', () => {
    const original = fixture(); delete original.nativeExpression
    const before = JSON.stringify(original)
    const result = projectOutcomeRlRenderedSurfaceContext(original)
    expect(result.context.candidate.content).toBe(buildGovernedDraftCustomerContent({ outputSnapshot: original.candidate }).customerContent.markdown)
    expect(result.auditProjectionReceipt.contractVersion).toBe('rl-render-audit-projection.v1')
    expect(JSON.stringify(original)).toBe(before)
    delete original.selectedOutputContract
    expect(() => projectOutcomeRlRenderedSurfaceContext(original)).toThrow()
  })
  test('uses the same customer markdown and limitations while excluding invisible scaffolding', () => {
    const original = fixture(), before = JSON.stringify(original)
    const { context, projectionReceipt, auditProjectionReceipt } = projectOutcomeRlRenderedSurfaceContext(original)
    const expected = buildGovernedDraftCustomerContent({ outputSnapshot: original.candidate })
    expect(context.candidate).toEqual({ format: 'MARKDOWN', content: expected.customerContent.markdown, limitations: expected.limitations })
    expect(context.candidate.content).toContain('## Supporting evidence.')
    expect(context.candidate.content).toContain('“Exact source wording.”')
    expect(JSON.stringify(context.candidate)).not.toContain('accessibleText')
    expect(context.selectedOutputDocuments).toEqual(original.selectedOutputDocuments)
    expect(context.evidenceToMeaning.nativeSourceProposal.assertions[0].unknowns).toEqual(['Currentness unverified.'])
    expect(context).not.toHaveProperty('nativeExpression')
    expect(JSON.stringify(context)).not.toContain('Operator-only review note.')
    expect(projectionReceipt.sourceCandidateHash).toBe(sha(JSON.stringify(original.candidate)))
    expect(projectionReceipt.renderedSurfaceHash).toBe(sha(JSON.stringify(context.candidate)))
    expect(projectionReceipt.originalContextHash).toBe(sha(before))
    expect(projectionReceipt.reviewContextHash).toBe(sha(JSON.stringify(context)))
    expect(auditProjectionReceipt.originalContextHash).toBe(projectionReceipt.originalContextHash)
    expect(auditProjectionReceipt.reviewContextHash).not.toBe(projectionReceipt.reviewContextHash)
    expect(JSON.stringify(original)).toBe(before)
    expect(projectOutcomeRlRenderedSurfaceContext(original)).toEqual({ context, projectionReceipt, auditProjectionReceipt })
  })

  test.each(['native-readable-expression.v1', 'native-readable-expression.v2', 'native-readable-expression.v3', undefined])(
    'does not silently change historical %s wire behavior', version => {
      const original = fixture(); original.nativeExpression.profileVersion = version
      expect(() => projectOutcomeRlRenderedSurfaceContext(original)).toThrow()
    })
})
