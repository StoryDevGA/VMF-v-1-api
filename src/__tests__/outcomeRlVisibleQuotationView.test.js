import { expect, test } from '@jest/globals'
import { createHash } from 'node:crypto'
import { encodeLiteralSourceQuote } from '../services/outcomeLiteralSourceQuoteContract.js'
import { buildOutcomeRlRendererFacts } from '../services/outcomeRenderedExpressionRlRendererFacts.js'
import { projectOutcomeRlVisibleQuotationCandidate, projectOutcomeRlVisibleQuotationContext } from '../services/outcomeRlVisibleQuotationView.js'
const sha = value => createHash('sha256').update(value).digest('hex')
const fixture = () => {
  const first = '“First source.\r\n      Exact indentation. <script>source</script> **literal**”'
  const second = '“Second source.\n\tExact tab.”'
  const surface = { format: 'MARKDOWN', content: '# Title\n\n' + encodeLiteralSourceQuote(first)
    + '\n\n**Citation:** source one.\n\n' + encodeLiteralSourceQuote(second) + '\n\nFinal limitation.',
  limitations: ['Unverified.'], markdownHeadingOffset: 0, sourceQuoteFormat: 'COMMONMARK_LITERAL_V1' }
  return { first, second, surface, facts: buildOutcomeRlRendererFacts(surface, { version: 'safe-markdown-outline-facts.v4' }) }
}
test('sends each clean quotation once and reconstructs every original Markdown byte', () => {
  const { surface, facts, first, second } = fixture(), before = JSON.stringify(surface)
  const { candidate, receipt } = projectOutcomeRlVisibleQuotationCandidate(surface, facts)
  expect(candidate.format).toBe('RENDERED_QUOTATION_SEGMENTS_V1')
  expect(candidate).not.toHaveProperty('content')
  expect(candidate.segments).toHaveLength(5)
  expect(candidate.segments.filter(([kind]) => kind === 'SOURCE_QUOTATION').map(([, text]) => text)).toEqual([first, second])
  expect(JSON.stringify(candidate)).not.toContain('&#32;')
  const inverse = candidate.segments.map(([kind, text]) => kind === 'MARKDOWN' ? text : encodeLiteralSourceQuote(text)).join('')
  expect(inverse).toBe(surface.content)
  expect(receipt.canonicalSurfaceHash).toBe(sha(before))
  expect(receipt.projectedCandidateHash).toBe(sha(JSON.stringify(candidate)))
  expect(receipt.markdownHash).toBe(sha(surface.content))
  expect(receipt.quotationManifestHash).toBe(sha(JSON.stringify(facts.sourceQuotes.map(row => [row.start, row.end, row.encodedHash, row.payloadHash]))))
  expect(JSON.stringify(surface)).toBe(before)
})
test('independently derives canonical quote boundaries instead of trusting supplied ranges or hashes', () => {
  const { surface, facts } = fixture()
  const forged = structuredClone(facts); forged.sourceQuotes[0].start += 1
  expect(() => projectOutcomeRlVisibleQuotationCandidate(surface, forged)).toThrow()
  const altered = { ...surface, content: surface.content + ' Extra.' }
  expect(() => projectOutcomeRlVisibleQuotationCandidate(altered, facts)).toThrow()
  expect(() => projectOutcomeRlVisibleQuotationCandidate({ ...surface, extra: 'unbound' }, facts)).toThrow()
})
test('changes only the purpose-view candidate and binds canonical and final provider context separately', () => {
  const { surface, facts } = fixture()
  const original = { candidate: surface, methodDocument: { content: 'Complete method.' }, evidenceToMeaning: { qualification: 'Unverified.' } }
  const before = JSON.stringify(original)
  const { context, receipt } = projectOutcomeRlVisibleQuotationContext(original, facts)
  expect(context.methodDocument).toEqual(original.methodDocument)
  expect(context.evidenceToMeaning).toEqual(original.evidenceToMeaning)
  expect(receipt.renderedViewHash).toBe(sha(before))
  expect(receipt.providerViewHash).toBe(sha(JSON.stringify(context)))
  expect(JSON.stringify({ ...context, candidate: original.candidate })).toBe(before)
  expect(JSON.stringify(original)).toBe(before)
})
