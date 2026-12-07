import { makeSs041Fixture, freezeSs041Snapshot } from './fixtures/outcomeEvidenceToDraftFixtures.js'
import { composeEvidenceBoundWorkingDraftSections, workingDraftReaderHeading } from '../services/outcomeWorkingDraftCompositionService.js'
import { decodeOutcomeArlContext } from '../services/outcomeArlContextTransport.js'
import { makeSs040Fixture } from './fixtures/ss040EvidenceToMeaningFixtures.js'
import { compileEvidenceToMeaningContract, hashEvidenceToMeaningValue } from '../services/outcomeEvidenceToMeaningContractService.js'
import { projectEvidenceToMeaningProviderContract } from '../services/outcomeEvidenceToMeaningProviderService.js'
import { createHash } from 'node:crypto'

import { expect, jest, test } from '@jest/globals'

import {
  OUTCOME_ARL_MEANING_REVIEW_PROVIDER_CONFIG_VERSION,
  OUTCOME_ARL_MEANING_REVIEW_SCHEMA_VERSION,
  OUTCOME_QUALITY_STAGE_STATUSES,
  OUTCOME_QUALITY_STAGES,
  OUTCOME_WORKING_DRAFT_SCHEMA_VERSION,
} from '../constants/outcomeGovernedQuality.js'
import { OUTCOME_STUDIO_PROVIDER_SAFE_CONTEXT_POLICY } from '../constants/outcomeStudioReadiness.js'
import { createOpenAiOutcomeArlMeaningReviewProviderAdapter, buildOutcomeArlSerializedRequest, projectBriefingCitationHeading, projectDepartmentWording, projectNativeCitationOmission, projectPassageNineCurrentness, projectRemitDuplicateRemoval, projectRetainedEvidenceOnly, projectSeparateRemitSources, replaceExactBriefingHeading, replaceExactDepartmentInterpretation, applyExactBriefingRevision, verifyNativeExcerptOverlaps } from '../services/openAiOutcomeArlMeaningReviewProviderAdapter.js'
import { buildOutcomeArlMeaningReviewProviderSafeContext, assertOutcomeArlMeaningReviewProviderSafeContext } from '../services/outcomeArlMeaningReviewProviderSafeContextService.js'
import { buildOutcomeMethodDocument } from '../services/outcomeMethodDocumentService.js'
import { buildOutcomeStudioProviderSafeRequest } from '../services/outcomeStudioProviderSafeContextService.js'
import { hashOutcomeQualityStageValue } from '../services/outcomeQualityStageExecutionService.js'
import { assertOutcomeArlTransportReceipt, measureOutcomeArlRequest } from '../services/outcomeArlTransportRecoveryService.js'

test('verifies strict UTF-16 excerpt overlap across distinct retained source records', () => {
  const digest = text => `sha256:${createHash('sha256').update(text).digest('hex')}`
  const record = (id, start, text) => ({ evidenceReference: id, sourceReference: `source-${id}`,
    sourceUrl: 'https://example.test/page', exactExcerpt: text, capture: {
      start, end: start + text.length, coordinateSystem: 'UTF16_CODE_UNIT',
      captureTextHash: digest('recorded capture'), originalContentHash: digest(id), excerptHash: digest(text),
    } })
  const outer = record('outer', 10, 'AB😀CD')
  const inner = record('inner', 12, '😀C')
  const sections = [{ evidenceReferences: ['outer', 'inner'] }]
  expect(verifyNativeExcerptOverlaps([outer, inner], sections)).toEqual([expect.objectContaining({
    kind: 'EXACT_EXCERPT_SLICE_MATCH',
    outer: expect.objectContaining({ passageOrdinal: 1, sourceReference: 'source-outer' }),
    inner: expect.objectContaining({ passageOrdinal: 2, sourceReference: 'source-inner' }),
  })])
  for (const invalid of [
    { ...inner, sourceUrl: 'https://example.test/other' },
    { ...inner, capture: { ...inner.capture, coordinateSystem: 'BYTES' } },
    { ...inner, capture: { ...inner.capture, captureTextHash: digest('other capture') } },
    { ...inner, capture: { ...inner.capture, excerptHash: digest('incorrect') } },
    { ...inner, capture: { ...inner.capture, originalContentHash: undefined } },
    record('inner', 12, 'ABC'),
    record('inner', 10, 'AB😀CD'),
    record('inner', 15, 'CD'),
  ]) expect(verifyNativeExcerptOverlaps([outer, invalid], sections)).toEqual([])
  expect(verifyNativeExcerptOverlaps([outer, inner], [{ evidenceReferences: ['outer'] }])).toEqual([])
})

test('omits only a unique footer citation with a retained, quoted containing excerpt', () => {
  const sectionKey = 'answer'
  const sha = text => `sha256:${createHash('sha256').update(text).digest('hex')}`
  const record = (id, start, exactExcerpt) => ({ evidenceReference: id, sourceReference: id,
    sourceUrl: 'https://example.test/', exactExcerpt, capture: { start, end: start + exactExcerpt.length,
      coordinateSystem: 'UTF16_CODE_UNIT', captureTextHash: sha('ABC'), originalContentHash: sha(id),
      excerptHash: sha(exactExcerpt) } })
  const assertions = [record('outer', 0, 'ABC'), record('inner', 1, 'B')]
  const sources = assertions.map((source, index) => ({ ...source, reference: source.evidenceReference,
    exactQuote: source.exactExcerpt, passageOrdinal: index + 1, sourceLabel: 'Page' }))
  const footer = '\n\nCaptured source citations (source assertions, not independent verification):\n'
  const first = '- Source passage 1: Page — https://example.test/ (UTF16_CODE_UNIT: 0–3)'
  const second = '- Source passage 2: Page — https://example.test/ (UTF16_CODE_UNIT: 1–2)'
  const content = `“ABC”${footer}${first}\n${second}`
  const project = (text, evidence = assertions) => projectNativeCitationOmission(
    { sections: [{ sectionKey, content: text }] }, [{ sectionKey, sources }], { assertions: evidence },
    { sectionKey, passageOrdinal: 2 })
  const result = project(content)
  expect(result.projected.sections[0].content).toBe(`“ABC”${footer}${first}`)
  expect(result.presentation.manifest).toMatchObject({ retainedEvidenceReference: 'inner', containingPassageOrdinal: 1 })
  expect(result.presentation.manifest.reviewedCandidateSha256).not.toBe(result.presentation.manifest.canonicalCandidateSha256)
  for (const invalid of [`Passage 2 ${content}`, `“B” ${content}`, `${content}\n${second}`,
    content.replace(first, ''), content.replace(second, ''), content.replace('“ABC”', '')]) {
    expect(() => project(invalid)).toThrow('cannot be omitted safely')
  }
  expect(() => project(content, [assertions[0], record('inner', 1, 'X')])).toThrow('cannot be omitted safely')
})

test('retained-only evidence is not projected as an independent briefing claim or decision', () => {
  const source = { reference: 'evidence-inner', exactQuote: 'captured text', sourceLabel: 'Source', sourceUrl: 'https://example.test/' }
  const manifest = { sectionKey: 'answer', retainedEvidenceReference: source.reference }
  const ledger = [{ targetSectionKey: 'answer', evidenceReferences: ['evidence-outer', source.reference], claimKeys: ['outer', 'inner'] }]
  const outer = { claimKey: 'outer', statement: 'longer captured text' }
  const inner = { claimKey: 'inner', statement: source.exactQuote, meaningClass: 'SOURCE_PRESENTED',
    evidence: [source.exactQuote, source.sourceLabel, source.sourceUrl] }
  const decision = { decisionKey: 'decision_inner', rationale: source.exactQuote, priority: 'NOT_ESTABLISHED',
    priorityBasis: 'NOT_ESTABLISHED', closureState: 'INCOMPLETE', actionAuthorization: 'NONE' }
  const original = { sections: [{ sectionKey: 'answer', content: 'longer captured text', claims: [outer, inner] }],
    decisionLogic: [decision, { decisionKey: 'decision_outer' }] }
  const originalBytes = JSON.stringify(original)
  const { reviewed, structuredOmission } = projectRetainedEvidenceOnly(original, ledger, manifest, source)
  expect(reviewed).toEqual({ sections: [{ ...original.sections[0], claims: [outer] }], decisionLogic: [original.decisionLogic[1]] })
  expect(structuredOmission).toMatchObject({ claimKey: 'inner', decisionKey: 'decision_inner', retainedEvidenceReference: source.reference })
  expect(JSON.stringify(original)).toBe(originalBytes)
  for (const badLedger of [[...ledger, ledger[0]], [{ ...ledger[0], claimKeys: ['inner'] }],
    [{ ...ledger[0], claimKeys: ['inner', 'outer'] }]]) {
    expect(() => projectRetainedEvidenceOnly(original, badLedger, manifest, source)).toThrow('cannot be separated')
  }
  for (const decisionLogic of [[{ ...decision, actionAuthorization: 'REQUIRED' }],
    [decision, decision], [decision, { decisionKey: 'other', rationale: 'Relies on evidence-inner' }]]) {
    expect(() => projectRetainedEvidenceOnly({ ...original, decisionLogic }, ledger, manifest, source)).toThrow('cannot be separated')
  }
})

test('passage 9 caveat is inserted only beside the exact earlier quotation and locator', () => {
  const source = { passageOrdinal: 9, exactQuote: 'Captured About wording', reference: 'about-evidence',
    sourceUrl: 'https://www.gov.uk/government/organisations/companies-house/about',
    capture: { start: 12, end: 34, coordinateSystem: 'UTF16_CODE_UNIT' } }
  const locator = '(Source passage 9, UTF16_CODE_UNIT: 12–34)'
  const quote = `- From Companies House About page: “${source.exactQuote}” ${locator}`
  const later = '\n6) Sponsoring-department descriptions\n- Passage 9: “Captured About wording”'
  const input = content => ({ sections: [{ sectionKey: 'answer', content, claims: [] }], decisionLogic: [] })
  const baseline = input(quote + later)
  const { reviewed, currentnessPresentation } = projectPassageNineCurrentness(baseline, 'answer', [source])
  expect(currentnessPresentation).toMatchObject({ offset: quote.length, evidenceReference: 'about-evidence',
    insertion: ' This is the captured page’s wording. Current sponsorship is unverified.' })
  expect(reviewed).toEqual(input(quote + currentnessPresentation.insertion + later))
  expect(baseline).toEqual(input(quote + later))
  for (const invalid of [quote + currentnessPresentation.insertion + later, quote + '\n' + quote + later, later + '\n' + quote,
    quote.replace(locator, '') + later, quote.replace('Captured About wording', 'Other wording') + later]) {
    expect(() => projectPassageNineCurrentness(input(invalid), 'answer', [source])).toThrow('could not be identified exactly')
  }
  expect(() => projectPassageNineCurrentness(baseline, 'answer', [source, source])).toThrow('could not be identified exactly')
  expect(() => projectPassageNineCurrentness(baseline, 'answer', [{ ...source, passageOrdinal: 4 }])).toThrow('could not be identified exactly')
})

test('second passage 9 locator preserves the earlier caveat and accepts only the exact sponsorship quote', () => {
  const sectionKey = 'answer'
  const source = { passageOrdinal: 9, exactQuote: 'Captured About wording', reference: 'about-evidence',
    sourceUrl: 'https://www.gov.uk/government/organisations/companies-house/about',
    capture: { start: 6473, end: 6714, coordinateSystem: 'UTF16_CODE_UNIT' } }
  const earlier = 'Earlier quote. Current sponsorship is unverified.'
  const heading = '\n6) Sponsoring-department descriptions\n'
  const quote = `- Passage 9 (Companies House About page): “${source.exactQuote}”`
  const end = '\n\nInterpretation (handling of variance):'
  const content = earlier + heading + quote + end
  const candidate = value => ({ sections: [{ sectionKey, content: value }] })
  const baseline = candidate(content)
  const result = projectPassageNineCurrentness(baseline, sectionKey, [source], 'SECOND_LOCATOR')
  expect(result.reviewed).toEqual(candidate(earlier + heading + quote + ' (Source passage 9, UTF16_CODE_UNIT: 6473–6714)' + end))
  expect(baseline).toEqual(candidate(content))
  for (const invalid of [content.replace(heading, '\nDifferent heading\n'), content.replace(source.exactQuote, 'Altered'), content.replace(quote, quote + '\n' + quote),
    result.reviewed.sections[0].content, quote + '\n' + earlier + heading + end]) {
    expect(() => projectPassageNineCurrentness(candidate(invalid), sectionKey, [source], 'SECOND_LOCATOR')).toThrow('could not be identified exactly')
  }
  expect(() => projectPassageNineCurrentness(baseline, sectionKey, [{ ...source, capture: { ...source.capture, start: 6472 } }], 'SECOND_LOCATOR'))
    .toThrow('could not be identified exactly')
  const caveat = projectPassageNineCurrentness(result.reviewed, sectionKey, [source], 'SECOND_CAVEAT')
  expect(caveat.reviewed).toEqual(candidate(earlier + heading + quote
    + ' (Source passage 9, UTF16_CODE_UNIT: 6473–6714) This is the captured page’s wording. Current sponsorship is unverified.' + end))
  expect(() => projectPassageNineCurrentness(caveat.reviewed, sectionKey, [source], 'SECOND_CAVEAT')).toThrow('could not be identified exactly')
  expect(() => projectPassageNineCurrentness(baseline, sectionKey, [source], 'SECOND_CAVEAT')).toThrow('could not be identified exactly')
})

test('renames only the unique briefing citation footer heading', () => {
  const marker = '\n\nCaptured source citations (source assertions, not independent verification):\n'
  const oldContent = 'The title Captured source citations can occur in prose.' + marker + '- Source passage 4'
  const input = content => ({ sections: [{ sectionKey: 'answer', content }, { sectionKey: 'other', content: oldContent }] })
  const baseline = input(oldContent)
  const { reviewed, headingPresentation } = projectBriefingCitationHeading(baseline, 'answer')
  const final = oldContent.replace(marker, marker.replace('Captured source citations', 'Sources cited in this briefing'))
  expect(reviewed).toEqual(input(final))
  expect(baseline).toEqual(input(oldContent))
  expect(headingPresentation).toMatchObject({ before: 'Captured source citations', after: 'Sources cited in this briefing', content: final })
  for (const invalid of [final, oldContent + marker, oldContent.replace(marker, '\n\nCitations\n')]) {
    expect(() => projectBriefingCitationHeading(input(invalid), 'answer')).toThrow('could not be identified exactly')
  }
  expect(() => projectBriefingCitationHeading(baseline, 'absent')).toThrow('could not be identified exactly')
})

test('distinguishes the captured department phrasings while preserving both exact quotes', () => {
  const sectionKey = 'answer'
  const url = 'https://www.gov.uk/government/organisations/companies-house'
  const source = (passageOrdinal, sourceUrl, start, end, exactQuote) => ({
    passageOrdinal, sourceUrl, reference: `source-${passageOrdinal}`, exactQuote,
    capture: { coordinateSystem: 'UTF16_CODE_UNIT', start, end },
  })
  const four = source(4, url, 179, 408, 'An agency, sponsored by the Department for Business, Innovation, Science and Trade .')
  const nine = source(9, url + '/about', 6473, 6714, 'An executive agency of the  Department for Business and Trade .')
  const quote4 = `- From Companies House page: “${four.exactQuote}” (Source passage 4, UTF16_CODE_UNIT: 179–408)`
  const quote9 = `- Passage 9 (Companies House About page): “${nine.exactQuote}” (Source passage 9, UTF16_CODE_UNIT: 6473–6714)`
  const title = '6) Sponsoring-department descriptions (must be preserved as separate wordings; current sponsorship remains unverified)'
  const interpretation = 'Interpretation (handling of variance): The evidence supports that two captured GOV.UK pages use two different department names in their sponsorship/agency wording. This draft does not resolve which is current or authoritative; it reports both as captured.'
  const content = `Intro\n${title}\n${quote4}\n\n${quote9}\n\n${interpretation}\nEnd`
  const candidate = text => ({ sections: [{ sectionKey, content: text }] })
  const baseline = candidate(content)
  const { reviewed, departmentPresentation } = projectDepartmentWording(baseline, sectionKey, [four, nine])
  expect(departmentPresentation.changes.map(change => change.before)).toEqual([title, interpretation])
  expect(reviewed.sections[0].content).toContain(`${quote4}\n\n${quote9}`)
  expect(reviewed.sections[0].content).toContain('Passage 9 uses “executive agency of”')
  expect(baseline).toEqual(candidate(content))
  for (const invalid of [content.replace(quote9, ''), content.replace(title, title + '\n' + title),
    content.replace(quote4, quote9).replace(`\n\n${quote9}`, `\n\n${quote4}`), content.replace(interpretation, 'Changed interpretation')]) {
    expect(() => projectDepartmentWording(candidate(invalid), sectionKey, [four, nine])).toThrow('could not be matched')
  }
  expect(() => projectDepartmentWording(baseline, sectionKey, [four, { ...nine, sourceUrl: url }])).toThrow('could not be matched')
})

test('removes only the duplicate remit quotation and preserves the complete department quotation', () => {
  const sectionKey = 'answer'
  const source = { passageOrdinal: 9, reference: 'about-evidence', exactQuote: 'Captured About wording',
    sourceUrl: 'https://www.gov.uk/government/organisations/companies-house/about',
    capture: { start: 6473, end: 6714, coordinateSystem: 'UTF16_CODE_UNIT' } }
  const quoted = '“Captured About wording” (Source passage 9, UTF16_CODE_UNIT: 6473–6714) This is the captured page’s wording. Current sponsorship is unverified.\n\n'
  const early = '- From Companies House About page: ' + quoted
  const later = '- Passage 9 (Companies House About page): ' + quoted
  const base = 'Intro\n1) Public remit / responsibilities\nEarlier remit text.\n\n'
  const bridge = 'Interpretation (use-now vs needs-proof): Remit text.\n\n6) Department wording on the captured pages\n'
  const content = base + early + bridge + later + 'Passage 4 uses “sponsored by” for the first phrasing.'
  const candidate = text => ({ sections: [{ sectionKey, content: text }] })
  const original = candidate(content)
  const result = projectRemitDuplicateRemoval(original, sectionKey, [source])
  expect(result.remitPresentation.removed).toBe(early)
  expect(result.reviewed).toEqual(candidate(content.replace(early, '')))
  expect(original).toEqual(candidate(content))
  for (const invalid of [content.replace(early, ''), content.replace(early, early + early), content.replace(later, ''),
    content.replace(later, later.replace('Current sponsorship is unverified.', ''))]) {
    expect(() => projectRemitDuplicateRemoval(candidate(invalid), sectionKey, [source])).toThrow('could not be separated')
  }
  expect(() => projectRemitDuplicateRemoval(original, sectionKey, [{ ...source, capture: { ...source.capture, end: 6715 } }]))
    .toThrow('could not be separated')
})

test('remit phrasing separates two exact captured page excerpts without changing their quotations', () => {
  const sectionKey = 'answer'
  const url = 'https://www.gov.uk/government/organisations/companies-house'
  const four = { passageOrdinal: 4, reference: 'home', sourceUrl: url, exactQuote: 'We incorporate.',
    capture: { coordinateSystem: 'UTF16_CODE_UNIT', start: 179, end: 408 } }
  const eight = { passageOrdinal: 8, reference: 'about', sourceUrl: url + '/about', exactQuote: 'We are responsible.',
    capture: { coordinateSystem: 'UTF16_CODE_UNIT', start: 7670, end: 7864 } }
  const quote4 = '- From Companies House page: “We incorporate.” (Source passage 4, UTF16_CODE_UNIT: 179–408)'
  const quote8 = '- From Companies House About page: “We are responsible.” (Source passage 8, UTF16_CODE_UNIT: 7670–7864)'
  const paragraph = 'Interpretation (use-now vs needs-proof): These passages support only that the GOV.UK pages describe Companies House’s remit in these terms. They do not, by themselves, prove the full legal scope of responsibilities, actual operational performance, or currentness beyond the captured text.'
  const text = `Intro\n1) Public remit / responsibilities\n${quote8}\n${paragraph}\n2) Leadership\n6) Department wording on the captured pages\n${quote4}\nPassage 4 uses “sponsored by” as captured.\n`
  const candidate = content => ({ sections: [{ sectionKey, content }] })
  const baseline = candidate(text)
  const { reviewed, remitSourcesPresentation } = projectSeparateRemitSources(baseline, sectionKey, [four, eight])
  expect(reviewed).toEqual(candidate(text.replace(paragraph, remitSourcesPresentation.after)))
  expect(remitSourcesPresentation.evidenceReferences).toEqual(['about', 'home'])
  expect(baseline).toEqual(candidate(text))
  const about = projectSeparateRemitSources(reviewed, sectionKey, [four, eight], true)
  expect(about.reviewed).toEqual(candidate(text.replace(paragraph, about.remitSourcesPresentation.after)))
  expect(about.remitSourcesPresentation.before).toBe(remitSourcesPresentation.after)
  expect(about.remitSourcesPresentation.baselineCandidateSha256).toBe(remitSourcesPresentation.reviewedCandidateSha256)
  expect(about.remitSourcesPresentation.after).toMatch(/Passage 8.*Companies House About page/)
  expect(reviewed).toEqual(candidate(text.replace(paragraph, remitSourcesPresentation.after)))
  expect(() => projectSeparateRemitSources(baseline, sectionKey, [four, eight], true)).toThrow('could not be matched')
  expect(() => projectSeparateRemitSources(reviewed, sectionKey, [four, {
    ...eight, capture: { ...eight.capture, end: 7865 },
  }], true)).toThrow('could not be matched')
  for (const invalid of [text.replace(quote8, 'Missing'), text.replace(quote4, quote4 + '\n' + quote4),
    text.replace(paragraph, 'Changed paragraph'), text.replace(quote8, quote8 + '\nPassage 9'), text.replace('2) Leadership', 'Other')]) {
    expect(() => projectSeparateRemitSources(candidate(invalid), sectionKey, [four, eight])).toThrow('could not be matched')
  }
  expect(() => projectSeparateRemitSources(baseline, sectionKey, [four, { ...eight, sourceUrl: url }])).toThrow('could not be matched')
})

test('exact heading revision preserves every other line and fails closed on ambiguity', () => {
  const before = '1) Public remit / responsibilities (as stated on captured GOV.UK pages)'
  const after = '1) Responsibilities listed on the Companies House About page'
  const content = `intro\n${before}\nquote\n2) Other\n`
  expect(replaceExactBriefingHeading(content, { before, after })).toEqual({
    before, after, offset: 6, content: content.replace(before, after),
  })
  for (const invalid of ['2) Different number', '1) Source passage 8', '1) Caf\u00e9', '1) New\nheading',
    '1) Two  spaces', '1) Short ', '1) ' + 'a'.repeat(158)]) {
    expect(replaceExactBriefingHeading(content, { before, after: invalid })).toBeNull()
  }
  expect(replaceExactBriefingHeading(content + before + '\n', { before, after })).toBeNull()
  expect(replaceExactBriefingHeading(content, { before: 'Public remit', after })).toBeNull()
})

test('exact department interpretation keeps both quotations and all surrounding text', () => {
  const before = 'Passage 4 uses “sponsored by” for the Department for Business, Innovation, Science and Trade. Passage 9 uses “executive agency of” for the Department for Business and Trade. The excerpts leave the scope and timing of those descriptions unresolved. Current sponsorship remains unverified.'
  const prefix = 'Intro\n6) Department wording on the captured pages\nQuote 4 and its locator\nQuote 9 and its locator\n\n'
  const suffix = '\n\nBuying roles, budgets\nUnverified'
  const original = prefix + before + suffix
  const revision = replaceExactDepartmentInterpretation(original)
  expect(revision.offset).toBe(prefix.length)
  expect(revision.content).toBe(prefix + revision.after + suffix)
  expect(revision.after).toContain('attribute each quotation to its own captured GOV.UK page')
  for (const input of [original.replace(before, 'Changed'), original.replace(suffix, before + suffix),
    original.replace('6) Department wording', '3) Department wording'), original.replace('Buying roles, budgets', 'Other')]) {
    expect(replaceExactDepartmentInterpretation(input)).toBeNull()
  }
})

test('reusable briefing revision accepts only sequential exact prose edits with the evidence tokens intact', () => {
  const sectionKey = 'direct-answer-or-current-conclusion'
  const content = '1) Remit\n“Exact quote” (Source passage 4, UTF16_CODE_UNIT: 10–20)\nFirst point\nSecond point'
  const baseline = [{ sectionKey, content }, { sectionKey: 'other', content: 'Leave unchanged' }]
  const index = content.indexOf('First point')
  const edits = [
    { sectionKey, index, before: 'First point', after: 'First point explained' },
    { sectionKey, index: index + 'First point explained\n'.length, before: 'Second point', after: 'Second point bounded' },
  ]
  expect(applyExactBriefingRevision(baseline, edits)).toEqual([
    { sectionKey, content: content.replace('First point\nSecond point', 'First point explained\nSecond point bounded') },
    baseline[1],
  ])
  expect(baseline[0].content).toBe(content)
  expect(applyExactBriefingRevision(baseline, edits.toReversed())).toBeNull()
  for (const [before, after] of [
    ['Exact quote', 'Changed quote'], ['1) Remit', '2) Remit'], ['Source passage 4', 'Source passage 6'],
    ['10–20', '11–20'], ['First point', 'New source https://example.test/'], ['First point', '\rFirst point'],
    ['First point', 'é'.repeat(601)],
  ]) {
    expect(applyExactBriefingRevision(baseline, [{ sectionKey, index: content.indexOf(before), before, after }])).toBeNull()
  }
  expect(applyExactBriefingRevision(baseline, [{ ...edits[0], sectionKey: 'other' }])).toBeNull()
  expect(applyExactBriefingRevision([{ sectionKey, content: content + '\nFirst point' }], [edits[0]])).toBeNull()
  const numbered = Array.from({ length: 11 }, (_, n) => `Sentence ${n.toString().padStart(2, '0')}.`)
  const long = [{ sectionKey, content: numbered.join('\n') }]
  const changes = numbered.map(before => ({ sectionKey, index: long[0].content.indexOf(before),
    before, after: before.replace('Sentence', 'Evidence') }))
  expect(applyExactBriefingRevision(long, changes.slice(0, 10))?.[0].content).toContain('Evidence 09.')
  expect(applyExactBriefingRevision(long, changes)).toBeNull()
})

const descriptor = {
  providerKey: 'openai',
  model: 'gpt-5.2',
  providerMode: 'LIVE_TEST',
  environment: 'TEST',
  safeContextPolicyKey: OUTCOME_STUDIO_PROVIDER_SAFE_CONTEXT_POLICY,
  failurePosture: 'FAIL_CLOSED',
}

const methodDocument = (content = '# ARL\n\nPreserve meaning, evidence boundaries and qualification visibility.') => {
  const selection = {
    packId: 'arl-pack',
    packKey: 'library-arl',
    versionId: 'arl-version-1',
    semanticVersion: '1.0.0',
    contentHash: `sha256:${createHash('sha256').update(content).digest('hex')}`,
    contentFormat: 'MARKDOWN',
    status: 'ACTIVE',
    packType: 'ARL',
    activationId: 'arl-activation',
    capabilityKey: 'meaning-review',
    executionMode: 'PROVIDER_CONTEXT',
    boundary: 'GENERATION_CONTEXT',
  }
  return buildOutcomeMethodDocument({
    role: 'ARL',
    selection,
    loaded: { ...selection, available: true, content },
  })
}

const workingDraftSource = () => {
  const outputSnapshot = {
    outputType: 'WORKING_DRAFT',
    schemaVersion: OUTCOME_WORKING_DRAFT_SCHEMA_VERSION,
    title: 'Bounded Parlon Working Draft',
    sections: [{
      order: 1,
      sectionKey: 'customer-context',
      title: 'Customer context',
      content: 'The supplied summary presents a qualified outcome claim.',
      claims: [{
        claimKey: 'qualified-outcome',
        statement: 'The outcome is source-presented and not independently validated.',
        truthReferences: ['customer-context'],
        evidence: ['The supplied summary presents the outcome as a company claim.'],
        meaningClass: 'QUALIFIED',
        proofDependencies: ['METRIC_DEFINITION'],
        validationStatus: 'NOT_STATED',
        proofDisposition: 'AUTHOR_PROPOSED',
        whatCanBeSaidNow: 'The supplied summary presents the outcome as a company claim.',
        blockedStrongerClaim: 'An achieved outcome is not established in the supplied summaries.',
        evidenceRequiredToSubstantiate: ['Evidence identifying the measure, scope, baseline and method.'],
      }],
      truthReferences: ['customer-context'],
      assumptions: [],
      gaps: ['The measurement meaning is not established in the supplied summaries.'],
    }],
    decisionLogic: [{
      decisionKey: 'framework-proof-work',
      rationale: 'Interpretive placeholder: Expressed Reality: the claim is source-presented. Recognition gap: recognition is not established in the supplied summaries. Understanding gap: measurement meaning is not established in the supplied summaries. Bounded interpretation now: retain the claim only as qualified positioning. Qualified Reality: the outcome is not independently validated. Hypothetical next proof step: apply the Framework metric-definition check.',
      priority: 'PROVISIONAL_SEQUENCE_1',
      priorityBasis: 'FRAMEWORK_GUIDANCE',
      closureState: 'INCOMPLETE',
      actionAuthorization: 'NONE',
      truthReferences: ['customer-context'],
    }],
    assumptions: [],
    visibleGaps: ['The measurement meaning is not established in the supplied summaries.'],
  }
  return {
    stageExecutionId: 'outcome_quality_stage_working_draft_qa',
    stageKey: OUTCOME_QUALITY_STAGES.WORKING_DRAFT,
    stageOrder: 2,
    status: OUTCOME_QUALITY_STAGE_STATUSES.SUCCEEDED,
    outputFingerprint: hashOutcomeQualityStageValue(outputSnapshot),
    outputSnapshot,
  }
}

const context = (document = methodDocument()) => {
  const providerInput = {
    customerPrompt: 'Prepare a bounded Commercial Strategy and Decision Paper for Parlon.',
    currentDraftMarkdown: '',
    request: {
      intentType: 'ARL_MEANING_REVIEW',
      refinement: false,
      outputTypeKey: 'ARL_MEANING_REVIEW',
      outputTypeLabel: 'ARL Meaning Review',
      outputSchemaKey: 'fs-003-arl-meaning-review-v0-2',
      requiredSections: ['findings'],
      styleKey: 'meaning-review',
      styleLabel: 'Meaning review',
      requestedOutputTypeKey: 'commercial-strategy-and-decision-paper',
      requestedStyleKey: 'commercial-strategy',
      workspaceType: 'PLATFORM',
    },
  }
  return buildOutcomeArlMeaningReviewProviderSafeContext({
    knowledgeSelection: [{
      versionId: document.source.versionId,
      packType: 'ARL',
      knowledgeLayer: 'INTERPRETATION',
      executionMode: 'PROVIDER_CONTEXT',
    }],
    methodDocument: document,
    methodSelection: {
      ...document.source,
      packType: 'ARL',
      knowledgeLayer: 'INTERPRETATION',
      executionMode: 'PROVIDER_CONTEXT',
      boundary: 'GENERATION_CONTEXT',
    },
    providerDescriptor: descriptor,
    safeRequest: buildOutcomeStudioProviderSafeRequest({ providerDescriptor: descriptor, providerInput }),
    sourceStageExecution: workingDraftSource(),
    targetStageKey: OUTCOME_QUALITY_STAGES.ARL_MEANING_REVIEW,
    truthSource: {
      acceptedTruth: [{
        label: 'customer-context',
        content: 'The supplied summary presents the outcome as a company claim requiring further validation.',
      }],
    },
  })
}

const review = {
  outputType: 'ARL_MEANING_REVIEW',
  schemaVersion: OUTCOME_ARL_MEANING_REVIEW_SCHEMA_VERSION,
  overallStatus: 'PASS',
  findings: ['ANALYTICAL_STRENGTH', 'COHERENCE', 'PRIORITISATION', 'EVIDENCE_USE', 'DECISION_USEFULNESS']
    .map((dimension) => ({
      dimension,
      status: 'PASS',
      finding: `${dimension} preserves the bounded meaning contract.`,
      requiredChange: false,
    })),
}

test('the native readable receipt names its purpose view while binding the full canonical context and exact request', () => {
  const canonical = context(), serialized = JSON.stringify({ input: 'native readable purpose view' })
  const receipt = measureOutcomeArlRequest(serialized, canonical, 'arl-native-source-review.v1')
  expect(assertOutcomeArlTransportReceipt(receipt, { succeeded: true })).toEqual(receipt)
  expect(receipt.contextHash).toBe(createHash('sha256').update(JSON.stringify(canonical)).digest('hex'))
  expect(receipt.payloadSha256).toBe(createHash('sha256').update(serialized).digest('hex'))
  expect(() => assertOutcomeArlTransportReceipt({ ...receipt, transportVersion: 'future' })).toThrow()
})

test('defines Framework-derived proof sequencing without granting automatic ARL approval', async () => {
  const fetchImpl = jest.fn(async () => ({
    ok: true,
    status: 200,
    headers: { get: jest.fn(() => 'req_arl_contract') },
    json: jest.fn(async () => ({
      id: 'resp_arl_contract',
      status: 'completed',
      created_at: 1784707200,
      output: [{ type: 'message', content: [{ type: 'output_text', text: JSON.stringify(review) }] }],
      usage: { input_tokens: 100, output_tokens: 100, total_tokens: 200 },
    })),
  }))
  const adapter = createOpenAiOutcomeArlMeaningReviewProviderAdapter({
    apiKey: 'test-key-not-real',
    completionTimeoutMs: 300000,
    fetchImpl,
    maxOutputTokens: 4000,
    maxRetries: 0,
    model: 'gpt-5.2',
    now: () => 1000,
    pollIntervalMs: 1000,
    providerKey: 'openai',
    sleep: jest.fn(async () => {}),
    timeoutMs: 60000,
  })

  const acknowledgement = jest.fn(async () => { throw new Error('acknowledgement write failed') })
  fetchImpl.mockResolvedValueOnce({ ok: true, json: async () => ({ id: 'resp_queued', status: 'queued' }) })
  await expect(adapter({ providerContext: context(), independentSubmissionKey: 'a'.repeat(64),
    onResponseAcknowledged: acknowledgement })).rejects.toThrow('acknowledgement write failed')
  expect(acknowledgement).toHaveBeenCalledWith('resp_queued')
  expect(fetchImpl).toHaveBeenCalledTimes(1)
  expect(fetchImpl.mock.calls[0][1].headers['Idempotency-Key']).toBe('a'.repeat(64))
  expect(fetchImpl.mock.calls[0][1].body).toBe(buildOutcomeArlSerializedRequest(context()).serializedRequest)
  fetchImpl.mockClear()
  acknowledgement.mockResolvedValue(undefined)

  const receipts = []
  await expect(adapter({ providerContext: context(), onResponseAcknowledged: acknowledgement,
    onRequestPrepared: value => receipts.push(value) })).resolves.toMatchObject({
    metadata: { configurationVersion: OUTCOME_ARL_MEANING_REVIEW_PROVIDER_CONFIG_VERSION },
  })
  expect(acknowledgement).toHaveBeenLastCalledWith('resp_arl_contract')
  const serialized = fetchImpl.mock.calls[0][1].body
  const prepared = buildOutcomeArlSerializedRequest(context())
  expect(serialized).toBe(prepared.serializedRequest)
  expect(receipts).toEqual([prepared.transportReceipt])
  expect(Buffer.byteLength(serialized, 'utf8')).toBe(receipts[0].payloadBytes)
  expect(createHash('sha256').update(serialized).digest('hex')).toBe(receipts[0].payloadSha256)
  expect(fetchImpl.mock.calls[0][1].headers['Idempotency-Key']).toBe(receipts[0].payloadSha256)
  const body = JSON.parse(serialized)
  expect(body.instructions).toContain('FRAMEWORK_GUIDANCE and PROVISIONAL_SEQUENCE_n identify non-authorising proof-work order')
  expect(body.instructions).toContain('must not fail PRIORITISATION solely because')
  const revised = buildOutcomeArlSerializedRequest(context(), { clarifyUnestablishedPriority: true })
  const revisedBody = JSON.parse(revised.serializedRequest)
  expect(body.instructions).not.toContain('A decisionLogic row with priority')
  expect(revisedBody.instructions).toContain('priority and priorityBasis both NOT_ESTABLISHED, closureState INCOMPLETE and actionAuthorization NONE')
  expect(revisedBody.instructions).toContain('must cite the exact candidate wording or field value that asserts or implies it and explain the inference')
  expect({ ...revisedBody, instructions: body.instructions }).toEqual(body)
  const excerptReview = JSON.parse(buildOutcomeArlSerializedRequest(context(), {
    clarifyUnestablishedPriority: true, clarifyExcerptScope: true,
  }).serializedRequest)
  expect(revisedBody.instructions).not.toContain('locate the exact candidate wording in its actual section')
  expect(excerptReview.instructions).toContain('locate the exact candidate wording in its actual section')
  expect(excerptReview.instructions).toContain('priority and priorityBasis both NOT_ESTABLISHED')
  expect({ ...excerptReview, instructions: body.instructions }).toEqual(body)
  const currentnessReview = JSON.parse(buildOutcomeArlSerializedRequest(context(), {
    clarifyUnestablishedPriority: true, clarifyExcerptScope: true, clarifyCurrentness: true,
  }).serializedRequest)
  expect(excerptReview.instructions).not.toContain('withholding an assertion of currentness')
  expect(currentnessReview.instructions).toContain('withholding an assertion of currentness')
  expect(currentnessReview.instructions).toContain('Continue to assess genuine unsupported implications')
  expect({ ...currentnessReview, instructions: excerptReview.instructions }).toEqual(excerptReview)
  const attributionReview = JSON.parse(buildOutcomeArlSerializedRequest(context(), {
    clarifyUnestablishedPriority: true, clarifyExcerptScope: true, clarifyCurrentness: true, clarifyAttribution: true,
  }).serializedRequest)
  expect(currentnessReview.instructions).not.toContain('check a provenance note')
  expect(attributionReview.instructions).toContain('check a provenance note')
  expect(attributionReview.instructions).toContain('cite the exact added wording or field and explain the inference')
  expect({ ...attributionReview, instructions: currentnessReview.instructions }).toEqual(currentnessReview)
  expect(body.instructions).toContain('proofDependencies are unresolved qualification metadata')
  expect(body.instructions).toContain('do not treat them as evidence-backed customer facts or governance requirements')
  expect(body.instructions).toContain('meaningClass SOURCE_PRESENTED is an explicit reality boundary')
  expect(body.instructions).toContain('active verb from the attributed source does not convert it into observed operational practice')
  expect(body.instructions).toContain('structured meaningClass and proofDependencies fields govern their classification')
  expect(body.instructions).toContain('A bounded conclusion may still be decision-useful')
  expect(body.instructions).toContain('Do not automatically pass')
  expect(JSON.parse(body.input).candidate.decisionLogic[0]).toMatchObject({
    priority: 'PROVISIONAL_SEQUENCE_1',
    priorityBasis: 'FRAMEWORK_GUIDANCE',
    closureState: 'INCOMPLETE',
    actionAuthorization: 'NONE',
  })
  expect(JSON.parse(body.input).candidate.sections[0].claims[0]).toMatchObject({
    validationStatus: 'NOT_STATED',
    proofDisposition: 'AUTHOR_PROPOSED',
    whatCanBeSaidNow: 'The supplied summary presents the outcome as a company claim.',
    blockedStrongerClaim: 'An achieved outcome is not established in the supplied summaries.',
    evidenceRequiredToSubstantiate: ['Evidence identifying the measure, scope, baseline and method.'],
  })
  expect(OUTCOME_ARL_MEANING_REVIEW_PROVIDER_CONFIG_VERSION)
    .toBe('OUTCOME_ARL_MEANING_REVIEW_OPENAI_RESPONSES_V7_EXACT_TRANSPORT')
})

test.each(['framework', 'lineage', 'source metadata'])('SS-040 rejects private %s even in a rehashed projection before fetch', async (field) => {
  const projection = projectEvidenceToMeaningProviderContract(compileEvidenceToMeaningContract(makeSs040Fixture()))
  if (field === 'framework') projection.frameworkGuidance.content = { guidance: [{ instructions: 'person@example.test' }] }
  if (field === 'lineage') projection.customerClaims[0].lineageRef = 'api_key=synthetic-review-secret'
  if (field === 'source metadata') projection.customerClaims[0].attribution.storedSourceHash = 'api_key=synthetic-review-secret'
  const { projectionHash, ...payload } = projection
  projection.projectionHash = hashEvidenceToMeaningValue(payload)
  const fetchImpl = jest.fn(), providerContext = context()
  providerContext.evidenceToMeaning = projection
  await expect(createOpenAiOutcomeArlMeaningReviewProviderAdapter({ apiKey: 'test-secret-not-real', fetchImpl, model: 'gpt-5.2', maxOutputTokens: 4000, maxRetries: 0, providerKey: 'openai', timeoutMs: 60000, completionTimeoutMs: 300000, pollIntervalMs: 1000 })({ providerContext })).rejects.toThrow()
  expect(fetchImpl).not.toHaveBeenCalled()
})

test.each([[158999, true], [159000, true], [159001, false], [160000, false], [160001, false]])('actual adapter measures and enforces exact serialized body at %i bytes', async (target, permitted) => {
  let lo = 1, hi = 175000
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2)
    const prepared = buildOutcomeArlSerializedRequest(context(methodDocument('q'.repeat(mid))))
    if (prepared.transportReceipt.payloadBytes < target) lo = mid + 1
    else hi = mid
  }
  const value = context(methodDocument('q'.repeat(lo))), prepared = buildOutcomeArlSerializedRequest(value)
  expect(prepared.transportReceipt.payloadBytes).toBe(target)
  const receipts = [], fetchImpl = jest.fn(async () => ({ ok: true, headers: { get: () => null }, json: async () => ({ id: 'resp_boundary', status: 'completed', output: [{ type: 'message', content: [{ type: 'output_text', text: JSON.stringify(review) }] }] }) }))
  const adapter = createOpenAiOutcomeArlMeaningReviewProviderAdapter({ apiKey: 'inert-test-key', fetchImpl, model: 'gpt-5.2', maxOutputTokens: 4000, maxRetries: 0, providerKey: 'openai', timeoutMs: 60000, completionTimeoutMs: 300000, pollIntervalMs: 1000 })
  const attempt = adapter({ providerContext: value, onRequestPrepared: item => receipts.push(item) })
  if (permitted) {
    await expect(attempt).resolves.toMatchObject({ metadata: { transportReceipt: prepared.transportReceipt } })
    expect(fetchImpl.mock.calls[0][1].body).toBe(prepared.serializedRequest)
  } else {
    await expect(attempt).rejects.toMatchObject({ details: { reason: 'ARL_MEANING_REVIEW_PROVIDER_CONTEXT_OVERFLOW' } })
    expect(fetchImpl).not.toHaveBeenCalled()
  }
  expect(receipts).toEqual([prepared.transportReceipt])
})


test.each(['evidence-bound-composition.v2', 'evidence-bound-composition.v3', 'evidence-bound-composition.v6', 'future', null])('rejects composition marker %s without its supported evidence projection', marker => {
  const input = structuredClone(context()); input.candidate.compositionVersion = marker
  expect(() => assertOutcomeArlMeaningReviewProviderSafeContext(input)).toThrow()
})


const compositionContext = async version => {
  const source=await makeSs041Fixture({required:['Executive Summary','Evidence Boundary']})
  source.composition.businessFactLedger.facts[0].sectionKeys=['executive-summary','evidence-boundary'];await freezeSs041Snapshot(source)
  const input=context(),p=projectEvidenceToMeaningProviderContract(compileEvidenceToMeaningContract(source))
  const rows=p.sectionLedger.filter(x=>x.status==='SUPPORTED'),text=composeEvidenceBoundWorkingDraftSections(p,version)
  input.evidenceToMeaning=p;input.candidate={compositionVersion:version,title:'Working Draft',sections:rows.map((row,i)=>({order:i+1,sectionKey:row.targetSectionKey,title:workingDraftReaderHeading(row,version),content:text[i].content,claims:row.claimKeys.map(k=>p.claimProjections.find(x=>x.claimKey===k)),truthReferences:[...new Set(row.claimKeys.flatMap(k=>p.claimProjections.find(x=>x.claimKey===k).truthReferences))],assumptions:[],gaps:[]})),decisionLogic:p.decisionProjections,assumptions:[],visibleGaps:[]}
  return input
}
test('V9 alone adds input-role presentation while preserving every grading instruction and full context',async()=>{
  const old=buildOutcomeArlSerializedRequest(await compositionContext('evidence-bound-composition.v8')),input=await compositionContext('evidence-bound-composition.v9'),before=structuredClone(input),fresh=buildOutcomeArlSerializedRequest(input)
  const oldRequest=JSON.parse(old.serializedRequest),request=JSON.parse(fresh.serializedRequest)
  const prefix='Input roles (arl-input-roles.v1): ',start=request.instructions.indexOf(prefix),end=request.instructions.indexOf('Assess exactly analytical strength',start)
  expect(start).toBeGreaterThan(0);expect(end).toBeGreaterThan(start)
  expect(request.instructions.slice(start,end)).toContain('still check contract alignment')
  expect(request.instructions.slice(start,end)).toContain('Fail unsupported candidate authority')
  expect(request.instructions.slice(start,end)).toContain('assess candidate titles, prose, claims and decisions')
  expect(request.instructions.slice(0,start)+request.instructions.slice(end)).toBe(oldRequest.instructions)
  expect(decodeOutcomeArlContext(JSON.parse(request.input),{expectedBytes:Buffer.byteLength(JSON.stringify(input),'utf8')})).toEqual(input)
  expect(input).toEqual(before);expect(request.model).toBe(oldRequest.model);expect(request.text).toEqual(oldRequest.text)
  expect(request.truncation).toBe('disabled');expect(request.max_output_tokens).toBe(4000)
})
test.each(['unsupported prose','permission upgrade','unknown marker','missing projection','null projection','malformed projection','legacy projection'])('role clarification does not exempt %s from fail-closed validation',async kind=>{
  const input=await compositionContext('evidence-bound-composition.v9')
  if(kind==='unsupported prose')input.candidate.sections[0].content+=' The trial is approved.'
  if(kind==='permission upgrade')input.candidate.decisionLogic[0].actionAuthorization='EXECUTE'
  if(kind==='unknown marker')input.candidate.compositionVersion='future'
  if(kind==='missing projection')delete input.evidenceToMeaning
  if(kind==='null projection')input.evidenceToMeaning=null
  if(kind==='malformed projection')input.evidenceToMeaning={}
  if(kind==='legacy projection')input.evidenceToMeaning=projectEvidenceToMeaningProviderContract(compileEvidenceToMeaningContract(makeSs040Fixture({name:'CodeKarma'})))
  expect(()=>buildOutcomeArlSerializedRequest(input)).toThrow()
  const fetchImpl=jest.fn(),adapter=createOpenAiOutcomeArlMeaningReviewProviderAdapter({apiKey:'inert-test-key',fetchImpl,model:'gpt-5.2',maxOutputTokens:4000,maxRetries:0,providerKey:'openai',timeoutMs:60000,completionTimeoutMs:300000,pollIntervalMs:1000})
  await expect(adapter({providerContext:input})).rejects.toThrow()
  expect(fetchImpl).not.toHaveBeenCalled()
})
