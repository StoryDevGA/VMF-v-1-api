import { expect, test } from '@jest/globals'
import { createHash } from 'node:crypto'
import { makeGovernedSectionLayoutFixture, makePortableSectionLayoutFixture, makeAnswerSummaryLayoutFixture, makeEvidenceLocationLayoutFixture } from './fixtures/outcomeGovernedSectionLayoutFixture.js'
import { decodeLiteralSourceQuote } from '../services/outcomeLiteralSourceQuoteContract.js'
import { buildGovernedDraftCustomerContent, buildReviewBoundCustomerPreview, buildGovernedDraftNavigationMoveReceipt, buildGovernedDraftSectionLayoutReceipt,
  capturedQuoteNeedsSpacingNote, CAPTURED_QUOTE_SPACING_NOTE, CAPTURED_QUOTE_EXPLANATORY_NOTE, CAPTURED_QUOTE_LEAD_IN } from '../services/outcomeGovernedDraftContentService.js'
const version = 'native-readable-expression.v5'
test.each([
  ['“A\n\nB”', true], ['“A\r\n\r\nB”', true], ['“A\n \t\r\nB”', true],
  ['“A\n  B”', true], ['“A\r\n\tB”', true], ['“A\nB”', false], ['“A\r\nB”', false], ['“A  B”', false],
])('captured-spacing predicate is explicit for LF/CRLF and line-leading indentation: %s', (payload, expected) => {
  expect(capturedQuoteNeedsSpacingNote(payload)).toBe(expected)
})
test('spacing profile adds only an adjacent nonquote note while all quote payloads and earlier rendering remain fixed', () => {
  const output = makePortableSectionLayoutFixture(); output.expressionProfileVersion = 'native-readable-expression.v11'
  output.sections[1].body = output.sections[1].body.replace('“Unit source 1.”', '“Unit source 1.\r\n \t\r\n   Continuation.”')
  const raw = JSON.stringify(output.sections), previous = buildGovernedDraftCustomerContent({ outputSnapshot: output }).customerContent.markdown
  expect(previous).not.toContain(CAPTURED_QUOTE_SPACING_NOTE)
  output.expressionProfileVersion = 'native-readable-expression.v12'
  const next = buildGovernedDraftCustomerContent({ outputSnapshot: output }).customerContent.markdown
  expect(next.split(CAPTURED_QUOTE_SPACING_NOTE)).toHaveLength(2)
  expect(next.replaceAll(`${CAPTURED_QUOTE_SPACING_NOTE}\n\n`, '')).toBe(previous)
  expect(next).toContain(`${CAPTURED_QUOTE_SPACING_NOTE}\n\n> `)
  const quotes = [...next.matchAll(/(?:^> [^\n]*(?:\n|$))+/gm)].map(row => decodeLiteralSourceQuote(row[0].replace(/\n$/, '')))
  expect(quotes.some(quote => quote.includes('Unit source 1.\r\n \t\r\n   Continuation.'))).toBe(true)
  expect(quotes.every(quote => !quote.includes('Irregular spacing is as captured.'))).toBe(true)
  expect(JSON.stringify(output.sections)).toBe(raw)
})
test('visible-quotation profile scopes only the numbering sentence and preserves raw prose and priority boundary', () => {
  const output = makePortableSectionLayoutFixture(), before = JSON.stringify(output.sections)
  output.expressionProfileVersion = 'native-readable-expression.v11'
  const content = buildGovernedDraftCustomerContent({ outputSnapshot: output }).customerContent
  expect(content.sections[2].body).toContain('The numbering organizes the Supporting evidence section for reference. It does not indicate importance or decision priority.')
  expect(content.sections[1].body).not.toContain('The numbering organizes')
  expect(content.sourceQuoteFormat).toBe('COMMONMARK_LITERAL_V1')
  const receipt = buildGovernedDraftSectionLayoutReceipt(output, { profileVersion: output.expressionProfileVersion })
  expect(receipt.contractVersion).toBe('governed-section-layout.v3')
  expect(receipt.presentationEdits.filter(row => row.kind === 'NUMBERING_SCOPE')).toHaveLength(1)
  expect(JSON.stringify(output.sections)).toBe(before)
})
test('portable view keeps numbering local and source claims out of the unknowns block without losing any quote', () => {
  const output = makePortableSectionLayoutFixture(), before = JSON.stringify(output)
  const { customerContent } = buildGovernedDraftCustomerContent({ outputSnapshot: output })
  const direct = customerContent.sections[1].body, support = customerContent.sections[2].body, limits = customerContent.sections[3].body
  expect(direct).toContain('### Unit topic 1')
  expect(direct).not.toContain('The numbering organizes')
  for (let number = 1; number <= 5; number += 1) expect(support).toContain(`### ${number}) Unit topic ${number + 1}`)
  expect(support).toContain('The numbering organizes the briefing for reference. It does not indicate importance or decision priority.')
  expect(support).toContain('**While one passage asserts intended economic effects, it is still only a source-presented statement and not outcome evidence:**')
  expect(limits).toContain('Buying authority and outcomes are unknown.')
  expect(limits).not.toContain('While one passage')
  expect(customerContent.sourceQuoteFormat).toBe('COMMONMARK_LITERAL_V1')
  expect(customerContent.markdown).not.toContain('````source-quote')
  const encoded = [...customerContent.markdown.matchAll(/(?:^> [^\n]*(?:\n|$))+/gm)].map(row => row[0].replace(/\n$/, ''))
  const decoded = encoded.map(decodeLiteralSourceQuote).sort()
  const original = [...output.sections.map(row => row.body).join('\n').matchAll(/“[^”]*”/g)].map(row => row[0]).sort()
  expect(decoded).toEqual(original)
  const proof = buildGovernedDraftSectionLayoutReceipt(output, { profileVersion: output.expressionProfileVersion })
  expect(proof.contractVersion).toBe('governed-section-layout.v2')
  expect(proof.moves).toHaveLength(5)
  expect(proof.presentationEdits.filter(row => row.kind === 'DISPLAY_ORDINAL')).toHaveLength(6)
  expect(JSON.stringify(output)).toBe(before)
})
test('aligned view keeps a real answer and relocates full blocks without dropping any quotation or heading qualifier', () => {
  const output = makeGovernedSectionLayoutFixture(), before = JSON.stringify(output)
  const { title, customerContent } = buildGovernedDraftCustomerContent({ outputSnapshot: output })
  const [purpose, direct, support, limits, next] = customerContent.sections
  expect(title).toBe('Source-attributed briefing')
  expect(customerContent.markdownHeadingOffset).toBe(0)
  expect(direct.body).toContain('Introductory attribution.')
  expect(direct.body).toContain('### 1) Unit topic 1')
  expect(direct.body).toContain('“Unit source 1.”')
  expect(direct.body).not.toContain('### 2)')
  for (let index = 2; index <= 6; index += 1) expect(support.body).toContain(`### ${index}) Unit topic ${index}\n\n(`)
  expect(support.body).not.toContain('### Buying roles')
  expect(support.body).toContain('\nFrom Unit page (captured pointer text list):\nExcerpt from Unit page: Quoted source text:')
  expect(support.body).not.toContain('- Excerpt from Unit page:')
  expect(limits.body).toContain('“Unit outcome claim remains unverified.”')
  expect(limits.body).toContain('Existing uncertainty remains.')
  expect(purpose.body).toContain('Unit purpose.'); expect(next.body).toContain('Existing follow-up questions.')
  const quotes = value => [...value.matchAll(/“([^”]*)”/g)].map(row => row[0]).sort()
  expect(quotes(customerContent.markdown)).toEqual(quotes(output.sections.map(row => row.body).join('\n')))
  const suffix = '(as stated on captured GOV.UK page text)'
  expect(customerContent.markdown.split(suffix)).toHaveLength(3)
  const receipt = buildGovernedDraftSectionLayoutReceipt(output)
  expect(receipt.moves).toHaveLength(3); expect(receipt.headingQualifiers).toHaveLength(5)
  for (const row of [...receipt.moves, ...receipt.headingQualifiers]) {
    const raw = output.sections[row.sourceSectionIndex].body.slice(row.sourceStart, row.sourceEnd)
    expect(row.contentHash).toBe(createHash('sha256').update(raw).digest('hex'))
  }
  expect(JSON.stringify(output)).toBe(before)
})

test.each(['duplicate-topic', 'missing-suffix', 'missing-limits', 'quote-only-heading'])('aligned view rejects an unproved %s', kind => {
  const output = makeGovernedSectionLayoutFixture()
  if (kind === 'duplicate-topic') output.sections[1].body = output.sections[1].body.replace('### 3)', '### 2)')
  if (kind === 'missing-suffix') output.sections[1].body = output.sections[1].body.replace(' (current sponsorship remains unverified)', '')
  if (kind === 'missing-limits') output.sections[3].heading = 'Different section'
  if (kind === 'quote-only-heading') output.sections[1].body = output.sections[1].body.replace('### 2) Unit topic 2 (as stated on captured GOV.UK page text)', '````\n### 2) Unit topic 2 (as stated on captured GOV.UK page text)\n````')
  expect(() => buildGovernedDraftCustomerContent({ outputSnapshot: output })).toThrow()
})
const navigationLead = 'This list covers the briefing citations. Passage 6 is retained for traceability and omitted here. Its overlap with cited passage 4 does not establish corroboration.'
const footer = '- Source passage 4: Website Source — https://www.gov.uk/page (UTF16_CODE_UNIT: 10–20)'
const quote = '````\n“Exact source\r\n \r\n\r\ntext.”\n````\n'
const make = () => ({ outputSnapshot: { title: 'Title', expressionProfileVersion: version, sections: [{
  heading: 'Direct answer or current conclusion.', sectionKey: 'answer',
  body: `### Existing topic\n\n${quote}\n \n\n**Citation:**\n\n(Source passage 4, UTF16_CODE_UNIT: 10–20)\n\n\n\nInterpretation: Unverified.\n\n${footer}`,
  qualification: '**Qualification:**\n\nSource-grounded interpretation (not independently verified)',
}] } })

const boundPreview = () => {
  const scope = { tenantId: 'tenant', customerId: 'customer', runtimeInstanceId: 'runtime', planId: 'plan', requestId: 'request', draftId: 'draft', draftIterationId: 'iteration' }
  const source = { ...make(), ...scope, stageKey: 'OUTPUT_SHAPING', status: 'SUCCEEDED', stageExecutionId: 'source', outputFingerprint: 'a'.repeat(64) }
  const review = { ...scope, stageKey: 'RENDERED_EXPRESSION_RL', status: 'FAILED', stageExecutionId: 'review',
    inputSnapshot: { sourceStage: { stageExecutionId: 'source', outputFingerprint: source.outputFingerprint } } }
  return { source, review, scope, computedOutputFingerprint: source.outputFingerprint }
}

test('read-only preview exposes exactly the bound customer surface and marks its failed review honestly', () => {
  const input = boundPreview(), before = JSON.stringify(input)
  const result = buildReviewBoundCustomerPreview(input)
  expect(result.markdown).toBe(buildGovernedDraftCustomerContent(input.source).customerContent.markdown)
  expect(result).toMatchObject({ reviewStatus: 'FAILED', notCustomerDraft: true, sourceStageExecutionId: 'source' })
  expect(result.outputSnapshot).toBeUndefined()
  expect(JSON.stringify(input)).toBe(before)
})

test.each(['tenantId', 'customerId', 'runtimeInstanceId', 'planId', 'requestId', 'draftId', 'draftIterationId'])('preview rejects a cross-boundary source %s', key => {
  const input = boundPreview(); input.source[key] = 'different'
  expect(buildReviewBoundCustomerPreview(input)).toBeNull()
})

test.each(['missing-source', 'wrong-stage', 'not-succeeded', 'stale-source-id', 'stale-output', 'wrong-computed-hash'])('preview rejects %s without a latest-source fallback', kind => {
  const input = boundPreview()
  if (kind === 'missing-source') input.source = null
  if (kind === 'wrong-stage') input.source.stageKey = 'WORKING_DRAFT'
  if (kind === 'not-succeeded') input.source.status = 'FAILED'
  if (kind === 'stale-source-id') input.review.inputSnapshot.sourceStage.stageExecutionId = 'other'
  if (kind === 'stale-output') input.review.inputSnapshot.sourceStage.outputFingerprint = 'b'.repeat(64)
  if (kind === 'wrong-computed-hash') input.computedOutputFingerprint = 'b'.repeat(64)
  expect(buildReviewBoundCustomerPreview(input)).toBeNull()
})

test('scopes qualifications, preserves exact fenced source bytes and footer, and tightens matching citation presentation', () => {
  const stage = make(), before = JSON.stringify(stage)
  const result = buildGovernedDraftCustomerContent(stage).customerContent.markdown
  expect(result).toContain('## Direct answer or current conclusion.\n\n**Section qualification:** Source-grounded interpretation (not independently verified)\n\n### Existing topic')
  expect(result).toContain(quote)
  expect(result).toContain('**Citation:** (Source passage 4)\n\nInterpretation: Unverified.')
  expect(result).toContain(footer)
  expect(JSON.stringify(stage)).toBe(before)
  const raw = structuredClone(stage.outputSnapshot); delete raw.expressionProfileVersion
  expect(buildGovernedDraftCustomerContent({ outputSnapshot: raw }, { profileVersion: version })).toEqual(buildGovernedDraftCustomerContent(stage))
})

test.each(['missing', 'different-range', 'ambiguous', 'invalid-url'])('retains full inline locator for %s footer', kind => {
  const stage = make()
  if (kind === 'missing') stage.outputSnapshot.sections[0].body = stage.outputSnapshot.sections[0].body.replace(footer, '')
  if (kind === 'different-range') stage.outputSnapshot.sections[0].body = stage.outputSnapshot.sections[0].body.replace(footer, footer.replace('10–20', '11–20'))
  if (kind === 'ambiguous') stage.outputSnapshot.sections[0].body += `\n${footer}`
  if (kind === 'invalid-url') stage.outputSnapshot.sections[0].body = stage.outputSnapshot.sections[0].body.replace(footer, footer.replace('https:', 'http:'))
  expect(buildGovernedDraftCustomerContent(stage).customerContent.markdown).toContain('(Source passage 4, UTF16_CODE_UNIT: 10–20)')
})

test('old version retains old body and trailing qualification byte-for-byte', () => {
  const stage = make(); stage.outputSnapshot.expressionProfileVersion = 'native-readable-expression.v4'
  const section = stage.outputSnapshot.sections[0]
  expect(buildGovernedDraftCustomerContent(stage).customerContent.sections[0].body).toBe(`${section.body}\n\n${section.qualification}`)
})

const navigation = () => {
const block = navigationLead+'\n\n### Sources cited in this briefing (source assertions, not independent verification):\n\n'+footer
return {outputSnapshot:{title:'Title',expressionProfileVersion:'native-readable-expression.v6',sections:[
{sectionKey:'answer',heading:'Direct answer or current conclusion.',qualification:'**Qualification:**\n\nUnverified',body:'### 1) Existing topic\n\n'+quote+'\n**Citation:**\n\n(Source passage 4, UTF16_CODE_UNIT: 10–20)\n\n### Buying roles, budgets, and measured outcomes (explicitly not established here)\nUnknown.\n\n'+block},
{sectionKey:'support',heading:'Supporting evidence and source lineage.',qualification:'',body:'Existing supporting text.'}]}}
}

test('document v8 has a semantic title and protects explicit zero offset in content and saved preview only', () => {
  const stage = navigation(); stage.outputSnapshot.expressionProfileVersion = 'native-readable-expression.v7'
  const previous = buildGovernedDraftCustomerContent(stage), raw = JSON.stringify(stage.outputSnapshot.sections)
  expect(previous.customerContent).not.toHaveProperty('markdownHeadingOffset')
  stage.outputSnapshot.expressionProfileVersion = 'native-readable-expression.v8'
  const next = buildGovernedDraftCustomerContent(stage)
  expect(next.customerContent.markdown).toContain('# Title\n\n## Direct answer or current conclusion.')
  expect(next.customerContent.markdown).toContain('### 1) Existing topic')
  expect(next.customerContent.markdownHeadingOffset).toBe(0)
  expect(next.customerContent.markdown).toContain(quote)
  expect(next.customerContent.markdown).toContain('[Source passage 4](https://www.gov.uk/page)')
  expect(JSON.stringify(stage.outputSnapshot.sections)).toBe(raw)
  const bound = boundPreview(); bound.source.outputSnapshot = stage.outputSnapshot
  expect(buildReviewBoundCustomerPreview(bound).markdownHeadingOffset).toBe(0)
  bound.source.outputSnapshot.expressionProfileVersion = 'native-readable-expression.v7'
  expect(buildReviewBoundCustomerPreview(bound)).not.toHaveProperty('markdownHeadingOffset')
})
test('navigation moves citations once and preserves quotation bytes with source URL navigation',()=>{
const stage=navigation(),before=JSON.stringify(stage),result=buildGovernedDraftCustomerContent(stage),[answer,support]=result.customerContent.sections
expect(result.customerContent.markdown.startsWith('**Title**\n\n# Direct answer or current conclusion.')).toBe(true)
expect(answer.body).toContain('## 1) Existing topic')
expect(answer.body).toContain('**Buying roles, budgets, and measured outcomes (explicitly not established here)**')
expect(answer.body).toContain(quote)
expect(answer.body).toContain('**Citation:** (Source passage 4) https://www.gov.uk/page')
expect(answer.body).not.toContain(footer)
expect(support.body).toContain(navigationLead)
expect(support.body).toContain('**Sources cited in this briefing (source assertions, not independent verification):**')
expect(result.customerContent.markdown.split(footer)).toHaveLength(2)
const move=buildGovernedDraftNavigationMoveReceipt(stage.outputSnapshot)
expect(move.sourceSectionIndex).toBe(0);expect(move.targetSectionIndex).toBe(1)
expect(stage.outputSnapshot.sections[0].body.slice(move.sourceStart,move.sourceEnd)).toContain(navigationLead)
expect(move.targetStart).toBe(stage.outputSnapshot.sections[1].body.length+2)
expect(JSON.stringify(stage)).toBe(before)
})
test.each(['duplicate','unexpected-prose','quote','different-lead','missing-target'])('rejects ambiguous navigation %s',kind=>{
const stage=navigation()
if(kind==='duplicate')stage.outputSnapshot.sections[0].body+='\n'+navigationLead
if(kind==='unexpected-prose')stage.outputSnapshot.sections[0].body+='\nExtra statement.'
if(kind==='quote')stage.outputSnapshot.sections[0].body+='\n'+quote
if(kind==='different-lead')stage.outputSnapshot.sections[0].body=stage.outputSnapshot.sections[0].body.replace(navigationLead,'Other lead.')
if(kind==='missing-target')stage.outputSnapshot.sections.pop()
expect(()=>buildGovernedDraftCustomerContent(stage)).toThrow()
})

test('accessible template tags only admitted-source quotation containers, links matching citations and trims only outside indentation', () => {
  const stage = navigation(); stage.outputSnapshot.expressionProfileVersion = 'native-readable-expression.v7'
  stage.outputSnapshot.sections[0].body = stage.outputSnapshot.sections[0].body.replace(quote, `Quoted source text:\n\n${quote}`)
    .replace('Unknown.', ' Unknown.\n\n````\n“Ordinary code fence.”\n````')
  const before = JSON.stringify(stage), result = buildGovernedDraftCustomerContent(stage)
  expect(result.customerContent.markdown).toContain(quote.replace('````\n', '````source-quote\n'))
  expect(result.customerContent.markdown).toContain('````\n“Ordinary code fence.”\n````')
  expect(result.customerContent.markdown).toContain('**Citation:** [Source passage 4](https://www.gov.uk/page)')
  expect(result.customerContent.markdown).toContain('[https://www.gov.uk/page](https://www.gov.uk/page) (UTF16_CODE_UNIT: 10–20)')
  expect(result.customerContent.markdown).toContain('\nUnknown.\n')
  expect(result.customerContent.markdown).not.toContain('\n Unknown.')
  expect(JSON.stringify(stage)).toBe(before)
})

test('legacy v6 leaves pre-existing bracket-citation separation unchanged', () => {
  const stage = navigation()
  const citation = '**Citation:**\n\n[Source passage 4](https://www.gov.uk/page)'
  stage.outputSnapshot.sections[0].body = stage.outputSnapshot.sections[0].body.replace('**Citation:**\n\n(Source passage 4, UTF16_CODE_UNIT: 10–20)', citation)
  expect(buildGovernedDraftCustomerContent(stage).customerContent.markdown).toContain(citation)
  stage.outputSnapshot.expressionProfileVersion = 'native-readable-expression.v7'
  expect(buildGovernedDraftCustomerContent(stage).customerContent.markdown).toContain('**Citation:** [Source passage 4](https://www.gov.uk/page)')
})

test.each(['https://user:password@www.gov.uk/page', 'https://www.gov.uk/%0a', 'https://www.gov.uk/a(b)'])('accessible template leaves untrusted Markdown destination %s unlinked', url => {
  const stage = navigation(); stage.outputSnapshot.expressionProfileVersion = 'native-readable-expression.v7'
  stage.outputSnapshot.sections[0].body = stage.outputSnapshot.sections[0].body.replaceAll('https://www.gov.uk/page', url)
  expect(buildGovernedDraftCustomerContent(stage).customerContent.markdown).not.toContain(`[Source passage 4](${url})`)
})

test('answer summary copies six qualified answers once into Direct and preserves every original group in Supporting', () => {
  const output = makeAnswerSummaryLayoutFixture(), before = JSON.stringify(output)
  const result = buildGovernedDraftCustomerContent({ outputSnapshot: output })
  const direct = result.customerContent.sections[1].body, support = result.customerContent.sections[2].body
  expect([...direct.matchAll(/^### [1-6]\) /gm)]).toHaveLength(6)
  expect([...support.matchAll(/^### [1-6]\) /gm)]).toHaveLength(6)
  expect(direct).not.toContain('> ')
  expect(direct).toContain('Supporting evidence topic 1 quotes')
  expect(support).toContain('item 1 quotes')
  expect(direct.match(/Interpretation: Unit source 1\./g)).toHaveLength(1)
  expect(support.match(/Interpretation: Unit source 1\./g)).toHaveLength(1)
  const refs = [...direct.matchAll(/\[Source passage (\d+)\]/g)].map(row => Number(row[1]))
  expect(refs).toEqual([8, 3, 15, 5, 10, 2, 7, 4, 9, 8])
  expect(refs).not.toContain(6)
  const receipt = buildGovernedDraftSectionLayoutReceipt(output)
  expect(receipt.contractVersion).toBe('governed-section-layout.v4')
  expect(receipt.answerCopies).toHaveLength(6)
  expect(receipt.answerCopies.flatMap(row => row.sourceSpans)).toHaveLength(7)
  for (const copy of receipt.answerCopies) for (const span of copy.sourceSpans) {
    expect(createHash('sha256').update(output.sections[copy.sourceSectionIndex].body.slice(span.start, span.end)).digest('hex')).toBe(span.contentHash)
  }
  expect(JSON.stringify(output)).toBe(before)
})
test.each(['missing-reference', 'duplicate-answer', 'missing-deictic'])('answer summary rejects ambiguous source layout: %s', kind => {
  const output = makeAnswerSummaryLayoutFixture()
  if (kind === 'missing-reference') output.sections[1].body = output.sections[1].body.replace('- Source passage 15:', '- Source passage 16:')
  if (kind === 'duplicate-answer') output.sections[1].body = output.sections[1].body.replace('Interpretation: Unit source 1.', 'Interpretation: Duplicate.\n\nInterpretation: Unit source 1.')
  if (kind === 'missing-deictic') output.sections[1].body = output.sections[1].body.replace('item 1 quotes', 'another topic quotes')
  expect(() => buildGovernedDraftCustomerContent({ outputSnapshot: output })).toThrow()
})

test('labelled quote profile changes only Direct topic6 prefix and generated notes, leaving all source spans intact', () => {
  const output = makeAnswerSummaryLayoutFixture()
  output.sections[1].body = output.sections[1].body.replace('“Unit source 1.”', '“Unit source 1.\n  Source indentation.”')
  const raw = JSON.stringify(output.sections)
  const previous = buildGovernedDraftCustomerContent({ outputSnapshot: output }).customerContent.markdown
  const priorReceipt = buildGovernedDraftSectionLayoutReceipt(output)
  output.expressionProfileVersion = 'native-readable-expression.v14'
  const next = buildGovernedDraftCustomerContent({ outputSnapshot: output }).customerContent.markdown
  const receipt = buildGovernedDraftSectionLayoutReceipt(output)
  expect(next.replace('Interpretation: Passage 4 is quoted', 'Passage 4 is quoted').replaceAll(CAPTURED_QUOTE_EXPLANATORY_NOTE, CAPTURED_QUOTE_SPACING_NOTE)).toBe(previous)
  expect(next).toContain(CAPTURED_QUOTE_EXPLANATORY_NOTE + '\n\n> ')
  expect(receipt.contractVersion).toBe('governed-section-layout.v5')
  expect(receipt.answerCopies.map(row => row.sourceSpans)).toEqual(priorReceipt.answerCopies.map(row => row.sourceSpans))
  expect(receipt.answerCopies[5].generatedPrefix).toEqual({ text: 'Interpretation: ', contentHash: createHash('sha256').update('Interpretation: ').digest('hex') })
  expect(receipt.answerCopies.slice(0, 5).some(row => row.generatedPrefix)).toBe(false)
  expect(JSON.stringify(output.sections)).toBe(raw)
})

test('quotation lead-in profile adds one adjacent plain label per canonical quote after existing notes only', () => {
  const output = makeAnswerSummaryLayoutFixture(); output.expressionProfileVersion = 'native-readable-expression.v14'
  output.sections[1].body = output.sections[1].body.replace('“Unit source 1.”', '“Unit source 1.\n  Source indentation.”')
  const raw = JSON.stringify(output.sections), prior = buildGovernedDraftCustomerContent({ outputSnapshot: output }).customerContent.markdown
  const priorReceipt = buildGovernedDraftSectionLayoutReceipt(output)
  output.expressionProfileVersion = 'native-readable-expression.v15'
  const next = buildGovernedDraftCustomerContent({ outputSnapshot: output }).customerContent.markdown
  expect(next.replaceAll(CAPTURED_QUOTE_LEAD_IN + '\n\n', '')).toBe(prior)
  const beforeQuotes = [...prior.matchAll(/(?:^> [^\n]*(?:\n|$))+/gm)].map(row => decodeLiteralSourceQuote(row[0].replace(/\n$/, '')))
  const afterQuotes = [...next.matchAll(/(?:^> [^\n]*(?:\n|$))+/gm)].map(row => decodeLiteralSourceQuote(row[0].replace(/\n$/, '')))
  expect(afterQuotes).toEqual(beforeQuotes)
  expect(next.split(CAPTURED_QUOTE_LEAD_IN)).toHaveLength(afterQuotes.length + 1)
  expect(next).toContain(CAPTURED_QUOTE_EXPLANATORY_NOTE + '\n\n' + CAPTURED_QUOTE_LEAD_IN + '\n\n> ')
  expect(buildGovernedDraftSectionLayoutReceipt(output)).toEqual(priorReceipt)
  expect(JSON.stringify(output.sections)).toBe(raw)
})

test('contextual citation profile restores the original Direct numbering caveat and changes only generated link labels', () => {
  const output = makeAnswerSummaryLayoutFixture(); output.expressionProfileVersion = 'native-readable-expression.v15'
  const raw = JSON.stringify(output.sections), previous = buildGovernedDraftCustomerContent({ outputSnapshot: output }).customerContent.markdown
  output.expressionProfileVersion = 'native-readable-expression.v16'
  const result = buildGovernedDraftCustomerContent({ outputSnapshot: output }), next = result.customerContent.markdown
  const note = 'The numbering organizes the briefing for reference. It does not indicate importance or decision priority.'
  expect(result.customerContent.sections[1].body).toContain(note + '\n\n### 1) ')
  const restored = next.split('\n').map(line => line.replace(/\[Source passage (\d+) — [^\]]+\]\((https:[^)]+)\)/g,
    (full, n, url) => line.startsWith('- Source passage ') ? '[' + url + '](' + url + ')' : '[Source passage ' + n + '](' + url + ')')).join('\n').replace(note + '\n\n', '')
  expect(restored).toBe(previous)
  const links = [...next.matchAll(/\[([^\]\r\n]+)\]\((https:[^)]+)\)/g)]
  expect(new Set(links.map(row => row[1])).size).toBe(links.length)
  expect(links.some(row => row[1].startsWith('Source passage 6 —'))).toBe(false)
  const originalLinks = [...previous.matchAll(/\[([^\]\r\n]+)\]\((https:[^)]+)\)/g)]
  expect(links.map(row => row[2])).toEqual(originalLinks.map(row => row[2]))
  const receipt = buildGovernedDraftSectionLayoutReceipt(output)
  expect(receipt.contractVersion).toBe('governed-section-layout.v6')
  const proof = receipt.directNumberingQualification
  expect(output.sections[proof.sourceSectionIndex].body.slice(proof.sourceStart, proof.sourceEnd)).toBe(note)
  expect(proof.contentHash).toBe(createHash('sha256').update(note).digest('hex'))
  expect(JSON.stringify(output.sections)).toBe(raw)
})
test.each(['unsafe-label', 'duplicate-citation', 'wrong-destination'])('contextual citation profile rejects %s without changing protected quotation bytes', kind => {
  const output = makeAnswerSummaryLayoutFixture(); output.expressionProfileVersion = 'native-readable-expression.v16'
  if (kind === 'unsafe-label') output.sections[1].body = output.sections[1].body.replace('### 1) Unit topic 1', '### 1) Unit [unsafe] topic 1')
  if (kind === 'duplicate-citation') output.sections[1].body = output.sections[1].body.replace('Interpretation: Unit source 1.', 'Interpretation: Unit source 1. [Source passage 8](https://example.org/page8)')
  if (kind === 'wrong-destination') output.sections[1].body = output.sections[1].body.replace('Interpretation: Unit source 1.', 'Interpretation: Unit source 1. [Source passage 8](https://other.example/page)')
  expect(() => buildGovernedDraftCustomerContent({ outputSnapshot: output })).toThrow()
})

test('evidence-location profile adds only two explicit clauses while every original qualification and source byte stays fixed', () => {
  const output = makeEvidenceLocationLayoutFixture(); output.expressionProfileVersion = 'native-readable-expression.v16'
  const raw = JSON.stringify(output.sections), previous = buildGovernedDraftCustomerContent({ outputSnapshot: output }).customerContent.markdown
  const oldProof = buildGovernedDraftSectionLayoutReceipt(output)
  output.expressionProfileVersion = 'native-readable-expression.v17'
  const next = buildGovernedDraftCustomerContent({ outputSnapshot: output }).customerContent.markdown
  expect(next.replace(' reproduced in the Supporting evidence section', '').replace(' reproduced in that Supporting evidence section', '')).toBe(previous)
  expect(next).toContain('statements below to their captured GOV.UK pages. The quotations reproduced in the Supporting evidence section do not independently verify')
  expect(next).toContain('the excerpts reproduced in that Supporting evidence section do not substantiate stronger operational or commercial claims.')
  const proof = buildGovernedDraftSectionLayoutReceipt(output)
  expect(proof.contractVersion).toBe('governed-section-layout.v7')
  expect(proof.answerCopies.map(copy => copy.sourceSpans)).toEqual(oldProof.answerCopies.map(copy => copy.sourceSpans))
  const edit = proof.evidenceLocationClarification
  const before = output.sections[edit.sourceSectionIndex].body.slice(edit.sourceStart, edit.sourceEnd)
  expect(createHash('sha256').update(before).digest('hex')).toBe(edit.beforeHash)
  let after = before
  for (const insertion of [...edit.insertions].reverse()) after = after.slice(0, insertion.index) + insertion.text + after.slice(insertion.index)
  expect(createHash('sha256').update(after).digest('hex')).toBe(edit.afterHash)
  expect(next).toContain(after)
  expect(JSON.stringify(output.sections)).toBe(raw)
})
test.each(['altered-intro', 'duplicate-intro'])('evidence-location profile rejects %s instead of guessing a prose transformation', kind => {
  const output = makeEvidenceLocationLayoutFixture()
  const intro = "This briefing attributes the statements below to their captured GOV.UK pages. The quotations do not independently verify effective dates, measured outcomes, budgets, or buying authority. For every item, safe reuse means attributed page wording only; the excerpts do not substantiate stronger operational or commercial claims."
  output.sections[1].body = output.sections[1].body.replace(intro, kind === 'altered-intro' ? intro.replace('The quotations', 'These quotations') : intro + '\n\n' + intro)
  expect(() => buildGovernedDraftCustomerContent({ outputSnapshot: output })).toThrow()
})
