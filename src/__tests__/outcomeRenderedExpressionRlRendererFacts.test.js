import { expect, test } from '@jest/globals'
import { createHash } from 'node:crypto'
import { encodeLiteralSourceQuote, decodeLiteralSourceQuote } from '../services/outcomeLiteralSourceQuoteContract.js'
import { buildOutcomeRlRendererFacts, hashOutcomeRlRendererFacts, outcomeRlRendererFactsVersionForProfile, assertOutcomeRlRendererTrimFacts } from '../services/outcomeRenderedExpressionRlRendererFacts.js'

const surface = content => ({ format: 'MARKDOWN', content, limitations: [] })
test('records heading and fence facts including CRLF, indentation and quote exclusion', () => {
  const markdown = '  # Title 😀  \r\n\r\n## Schema.\r\n````text\r\n### Not heading\r\n```\r\n````\r\n  ### Topic\r\n#### Deep\r\n## Last schema.\r\n```text\r\n## Unclosed quote heading'
  const candidate = surface(markdown), before = JSON.stringify(candidate)
  const facts = buildOutcomeRlRendererFacts(candidate)
  expect(facts.headings.map(row => [row.htmlLevel, row.text])).toEqual([
    [4, 'Title 😀'], [5, 'Schema.'], [6, 'Topic'], [6, 'Deep'], [5, 'Last schema.'],
  ])
  expect(facts.headings.map(row => row.parentIndex)).toEqual([null, 0, 1, 2, 0])
  for (const row of facts.headings) expect(markdown.slice(row.start, row.end)).toBe(`${'#'.repeat(row.markdownLevel)} ${row.text}`)
  expect(facts.fences.map(row => row.closed)).toEqual([true, false])
  expect(facts.renderer.sourceSha256).toBe('17084fa78da66dad968bbb13fb745a832df807a2cb3ad174ae5a75c2a639736d')
  expect(facts.classification).toBe('PARSE_DERIVED_NOT_DOM_OR_COMPLIANCE')
  expect(facts.sourceCandidateHash).toBe(createHash('sha256').update(before).digest('hex'))
  expect(hashOutcomeRlRendererFacts(facts)).toBe(createHash('sha256').update(JSON.stringify(facts)).digest('hex'))
  expect(JSON.stringify(candidate)).toBe(before)
})

test('does not recognize invalid opening fences or five-hash headings and binds changed text to changed hashes', () => {
  const candidate = surface('```invalid label\n## Visible\n##### Not supported\n### Child')
  const facts = buildOutcomeRlRendererFacts(candidate)
  expect(facts.fences).toEqual([])
  expect(facts.headings.map(row => row.text)).toEqual(['Visible', 'Child'])
  expect(facts.headings[1].parentIndex).toBe(0)
  candidate.content += '\nText'
  expect(buildOutcomeRlRendererFacts(candidate).markdownHash).not.toBe(facts.markdownHash)
  expect(() => buildOutcomeRlRendererFacts({ format: 'MARKDOWN', content: '' })).toThrow()
})

test('selects accessible facts only for v7 while preserving the exact legacy version and renderer identity', () => {
  const candidate = surface('# Schema.\n\n````source-quote\n“Exact  text.\r\n<script>source</script>”\n````\n\n [Source passage 4](https://www.gov.uk/page)\n[bad](https://user:pw@example.org)\n[bad](javascript:alert(1))\n')
  const legacy = buildOutcomeRlRendererFacts(candidate)
  expect(legacy.contractVersion).toBe('safe-markdown-outline-facts.v1')
  expect(legacy).not.toHaveProperty('sourceQuotes')
  expect(legacy.renderer.sourceSha256).toBe('17084fa78da66dad968bbb13fb745a832df807a2cb3ad174ae5a75c2a639736d')
  expect(outcomeRlRendererFactsVersionForProfile('native-readable-expression.v6')).toBe(legacy.contractVersion)
  const facts = buildOutcomeRlRendererFacts(candidate, { version: outcomeRlRendererFactsVersionForProfile('native-readable-expression.v7') })
  expect(facts.renderer.sourceSha256).toBe('4ebd38d903cb04d6fe231d65a07271b34ef2e1b57cf0b16e7f29bbdbb7dac2c5')
  expect(facts.sourceQuotes).toHaveLength(1)
  const quote = facts.sourceQuotes[0]
  expect(candidate.content.slice(quote.payloadStart, quote.payloadEnd)).toBe('“Exact  text.\r\n<script>source</script>”')
  expect(quote.payloadHash).toBe(createHash('sha256').update(candidate.content.slice(quote.payloadStart, quote.payloadEnd)).digest('hex'))
  expect(facts.links).toHaveLength(1)
  expect(facts.links[0].destination).toBe('https://www.gov.uk/page')
  expect(facts.paragraphTrims[0].leadingCodeUnits).toBe(1)
  for (const row of facts.paragraphTrims) {
    const raw = candidate.content.slice(row.lineStart, row.lineEnd)
    expect(row.rawHash).toBe(createHash('sha256').update(raw).digest('hex'))
    expect(row.trimmedHash).toBe(createHash('sha256').update(raw.trim()).digest('hex'))
    expect(row.leadingCodeUnits).toBe(raw.length - raw.trimStart().length)
    expect(row.trailingCodeUnits).toBe(raw.length - raw.trimEnd().length)
    expect(row).not.toHaveProperty('text')
  }
  expect(facts.paragraphTrimRule).toBe('JS.String.trim per line outside matching fences')
  expect(facts.paragraphTrimConsideredCount).toBe(facts.paragraphTrims.length + facts.paragraphTrimUnchangedCount)
  expect(assertOutcomeRlRendererTrimFacts(candidate.content, facts)).toBe(facts)
  const tampered = structuredClone(facts); tampered.paragraphTrimUnchangedCount += 1
  expect(() => assertOutcomeRlRendererTrimFacts(candidate.content, tampered)).toThrow()
  const missing = structuredClone(facts); missing.paragraphTrims = []
  expect(() => assertOutcomeRlRendererTrimFacts(candidate.content, missing)).toThrow()
  expect(() => buildOutcomeRlRendererFacts(candidate, { version: 'unknown' })).toThrow()
})

test('document facts v3 binds explicit zero offset while old facts preserve their exact heading mapping', () => {
  const candidate = { ...surface('# Title\n\n## Exact schema.\n\n### Topic'), markdownHeadingOffset: 0 }
  const v2 = buildOutcomeRlRendererFacts(candidate, { version: 'safe-markdown-outline-facts.v2' })
  const v3 = buildOutcomeRlRendererFacts(candidate, { version: outcomeRlRendererFactsVersionForProfile('native-readable-expression.v8') })
  expect(v2.headings.map(row => row.htmlLevel)).toEqual([4, 5, 6])
  expect(v3.headings.map(row => row.htmlLevel)).toEqual([1, 2, 3])
  expect(v3.headings.map(row => row.parentIndex)).toEqual([null, 0, 1])
  expect(v3.renderer.headingOffset).toBe(0)
  expect(v3.renderer.sourceSha256).toBe(v2.renderer.sourceSha256)
  expect(v2.renderer.headingOffset).toBe(3)
  const missing = { ...candidate }; delete missing.markdownHeadingOffset
  expect(() => buildOutcomeRlRendererFacts(missing, { version: 'safe-markdown-outline-facts.v3' })).toThrow()
})

test('portable facts v4 binds canonical encoded spans and exact decoded source while excluding quotation markup from headings and links', () => {
  const payload = '“Exact.\r\n      # source heading\r\n<script>source</script> [not a link](https://example.org)\r\n”'
  const encoded = encodeLiteralSourceQuote(payload)
  const candidate = { ...surface('# Title\n\n' + encoded + '\n\n## Next.\n\n[Source](https://example.org)'), markdownHeadingOffset: 0, sourceQuoteFormat: 'COMMONMARK_LITERAL_V1' }
  const facts = buildOutcomeRlRendererFacts(candidate, { version: outcomeRlRendererFactsVersionForProfile('native-readable-expression.v10') })
  expect(facts.contractVersion).toBe('safe-markdown-outline-facts.v4')
  expect(facts.renderer.sourceSha256).toBe('a8e5f5fb69c2af8cd43d9e0fcba401d1e0defa8145a22bf59b5fb493474b949b')
  expect(facts.headings.map(row => row.text)).toEqual(['Title', 'Next.'])
  expect(facts.links).toHaveLength(1)
  expect(facts.sourceQuotes).toHaveLength(1)
  const row = facts.sourceQuotes[0], block = candidate.content.slice(row.start, row.end)
  expect(block).toBe(encoded)
  expect(decodeLiteralSourceQuote(block)).toBe(payload)
  expect(row.payloadHash).toBe(createHash('sha256').update(payload).digest('hex'))
  expect(row.encodedHash).toBe(createHash('sha256').update(encoded).digest('hex'))
  expect(facts.fences).toEqual([])
  expect(facts.paragraphTrimConsideredCount).toBe(1)
  const missing = { ...candidate }; delete missing.sourceQuoteFormat
  expect(() => buildOutcomeRlRendererFacts(missing, { version: 'safe-markdown-outline-facts.v4' })).toThrow()
})
