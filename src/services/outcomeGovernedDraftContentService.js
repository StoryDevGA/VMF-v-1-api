import { createHash } from 'node:crypto'
import { NATIVE_EXPRESSION_SCOPED_SURFACE_PROFILE_VERSION, NATIVE_EXPRESSION_NAVIGATION_PROFILE_VERSION, NATIVE_EXPRESSION_ACCESSIBLE_PROFILE_VERSION, NATIVE_EXPRESSION_DOCUMENT_PROFILE_VERSION, NATIVE_EXPRESSION_SECTION_ALIGNED_PROFILE_VERSION, NATIVE_EXPRESSION_PORTABLE_PROFILE_VERSION, NATIVE_EXPRESSION_VISIBLE_QUOTE_PROFILE_VERSION, NATIVE_EXPRESSION_QUOTE_SPACING_PROFILE_VERSION, NATIVE_EXPRESSION_ANSWER_SUMMARY_PROFILE_VERSION, NATIVE_EXPRESSION_LABELLED_QUOTE_PROFILE_VERSION, NATIVE_EXPRESSION_QUOTE_LEAD_IN_PROFILE_VERSION, NATIVE_EXPRESSION_CONTEXTUAL_CITATION_PROFILE_VERSION, NATIVE_EXPRESSION_EVIDENCE_LOCATION_PROFILE_VERSION } from '../utils/outcomeNativeExpressionProfile.js'
import { encodeLiteralSourceQuote, decodeLiteralSourceQuote, LITERAL_SOURCE_QUOTE_FORMAT } from './outcomeLiteralSourceQuoteContract.js'
const normalizeText = value => String(value ?? '').trim()
export const CAPTURED_QUOTE_LEAD_IN = 'Quoted source text (verbatim):'
export const CAPTURED_QUOTE_SPACING_NOTE = '**Note:** Irregular spacing is as captured.'
export const CAPTURED_QUOTE_EXPLANATORY_NOTE = '**Note:** Blank or indented lines in the following quotation are part of the captured excerpt.'
export const capturedQuoteNeedsSpacingNote = payload => typeof payload === 'string'
  && (/\n[ \t\r]*\n/.test(payload) || /(?:^|\n)[ \t]+/.test(payload))
const CITATION_LEAD = 'This list covers the briefing citations. Passage 6 is retained for traceability and omitted here. Its overlap with cited passage 4 does not establish corroboration.'
const CITATION_HEADING = '### Sources cited in this briefing (source assertions, not independent verification):'
const BUYING_HEADING = '### Buying roles, budgets, and measured outcomes (explicitly not established here)'
const citationEntry = /^- Source passage ([1-9]\d*): [^\r\n]*? — (https?:\/\/\S+) \(UTF16_CODE_UNIT: (\d+)[–-](\d+)\)$/
const failNavigation = () => { throw new TypeError('Governed citation navigation move is invalid.') }
const trustedHttpsDestination = value => {
  if (typeof value !== 'string' || /[\s\p{Cc}]/u.test(value) || /[\\()[\]]/.test(value) || /%(?:0[0-9a-f]|1[0-9a-f]|7f)/i.test(value)) return false
  try { const parsed = new URL(value); return parsed.protocol === 'https:' && !parsed.username && !parsed.password } catch { return false }
}
const navigationMove = output => {
  const sources = output.sections?.filter(section => section.heading === 'Direct answer or current conclusion.') || []
  const targets = output.sections?.filter(section => section.heading === 'Supporting evidence and source lineage.') || []
  if (sources.length !== 1 || targets.length !== 1) return failNavigation()
  const source = sources[0], target = targets[0]
  if (typeof source.body !== 'string' || typeof target.body !== 'string') return failNavigation()
  const occurrences = (value, token) => value.split(token).length - 1
  if (occurrences(source.body, CITATION_LEAD) !== 1 || occurrences(source.body, CITATION_HEADING) !== 1
    || output.sections.some(section => section !== source && (String(section.body).includes(CITATION_LEAD) || String(section.body).includes(CITATION_HEADING)))) return failNavigation()
  const start = source.body.indexOf(CITATION_LEAD), block = source.body.slice(start)
  const expectedStart = `${CITATION_LEAD}\n\n${CITATION_HEADING}\n\n`
  if (!block.startsWith(expectedStart) || (start > 0 && !source.body.slice(0, start).endsWith('\n\n'))) return failNavigation()
  const entries = block.slice(expectedStart.length).split('\n').filter(line => line.trim())
  const numbers = new Set()
  if (!entries.length || entries.some(line => {
    const match = line.match(citationEntry)
    if (!match || numbers.has(match[1])) return true
    numbers.add(match[1])
    try { return new URL(match[2]).protocol !== 'https:' } catch { return true }
  })) return failNavigation()
  const receipt = { contractVersion: 'governed-source-citation-move.v1', sourceSectionIndex: output.sections.indexOf(source),
    targetSectionIndex: output.sections.indexOf(target), sourceStart: start, sourceEnd: source.body.length,
    targetStart: target.body.length + 2, blockHash: createHash('sha256').update(block, 'utf8').digest('hex') }
  return { receipt, block, source, target }
}
export const buildGovernedDraftNavigationMoveReceipt = output => navigationMove(output).receipt
const outsideLines = body => {
  const rows = []
  let offset = 0, fence = null
  for (const line of body.split('\n')) {
    const trimmed = line.trim()
    if (fence) { if (trimmed === fence) fence = null }
    else {
      const opening = trimmed.match(/^(`{3,})(?:[A-Za-z0-9_-]+)?$/)
      if (opening) fence = opening[1]
      else rows.push({ text: line, start: offset, end: offset + line.length })
    }
    offset += line.length + 1
  }
  if (fence) return failNavigation()
  return rows
}
const sectionLayout = (output, { portable = false, visibleQuotes = false } = {}) => {
  const footerMove = navigationMove(output)
  const sourceIndex = output.sections.indexOf(footerMove.source), supportIndex = output.sections.indexOf(footerMove.target)
  const limits = output.sections.filter(section => section.heading === 'Assumptions, limitations and uncertainty.')
  if (limits.length !== 1 || typeof limits[0].body !== 'string') return failNavigation()
  const limitsIndex = output.sections.indexOf(limits[0]), source = footerMove.source.body
  const rows = outsideLines(source), topics = rows.filter(row => /^### [1-9]\d*\) /.test(row.text))
  if (topics.length !== 6 || topics.some((row, index) => !row.text.startsWith(`### ${index + 1}) `))) return failNavigation()
  const buying = rows.filter(row => row.text === BUYING_HEADING)
  const pointer = outsideLines(footerMove.target.body).filter(row => row.text === 'Cross-page evidence pointer text (captured as page content, not evaluated):')
  if (buying.length !== 1 || pointer.length !== 1 || topics[5].end >= buying[0].start
    || buying[0].end >= footerMove.receipt.sourceStart) return failNavigation()
  const topicStart = topics[1].start, topicEnd = buying[0].start
  const buyingStart = buying[0].start, buyingEnd = footerMove.receipt.sourceStart
  const topicBlock = source.slice(topicStart, topicEnd), buyingBlock = source.slice(buyingStart, buyingEnd)
  const prefix = source.slice(0, topicStart)
  if (prefix + topicBlock + buyingBlock + footerMove.block !== source) return failNavigation()
  const numberingNote = 'The numbering organizes the briefing for reference. It does not indicate importance or decision priority.'
  const economicIntro = '- While one passage asserts intended economic effects, it is still only a source-presented statement and not outcome evidence:'
  const notes = portable ? rows.filter(row => row.text === numberingNote) : []
  const economics = portable ? rows.filter(row => row.text === economicIntro) : []
  if (portable && (notes.length !== 1 || notes[0].end >= topics[0].start || economics.length !== 1
    || economics[0].start <= buyingStart || economics[0].end >= buyingEnd)) return failNavigation()
  const economicBlock = portable ? source.slice(economics[0].start, buyingEnd) : ''
  const unknownBlock = portable ? source.slice(buyingStart, economics[0].start) : buyingBlock
  const noteBlock = portable ? `${numberingNote}\n\n` : ''
  const bodies = output.sections.map(section => section.body)
  bodies[sourceIndex] = portable ? prefix.replace(numberingNote, '') : prefix
  bodies[supportIndex] = footerMove.target.body.slice(0, pointer[0].start) + noteBlock + topicBlock + economicBlock
    + footerMove.target.body.slice(pointer[0].start) + `\n\n${footerMove.block}`
  bodies[limitsIndex] = `${limits[0].body}\n\n${unknownBlock}`
  const contentHash = value => createHash('sha256').update(value, 'utf8').digest('hex')
  const moves = [
    { kind: 'SOURCE_TOPICS', sourceSectionIndex: sourceIndex, sourceStart: topicStart, sourceEnd: topicEnd,
      targetSectionIndex: supportIndex, targetStart: pointer[0].start + noteBlock.length, contentHash: contentHash(topicBlock) },
    { kind: 'BUYING_UNKNOWNS', sourceSectionIndex: sourceIndex, sourceStart: buyingStart, sourceEnd: portable ? economics[0].start : buyingEnd,
      targetSectionIndex: limitsIndex, targetStart: limits[0].body.length + 2, contentHash: contentHash(unknownBlock) },
    { kind: 'SOURCE_CITATIONS', sourceSectionIndex: sourceIndex, sourceStart: footerMove.receipt.sourceStart, sourceEnd: source.length,
      targetSectionIndex: supportIndex, targetStart: footerMove.target.body.length + noteBlock.length + topicBlock.length + economicBlock.length + 2, contentHash: contentHash(footerMove.block) },
  ]
  if (portable) moves.push(
    { kind: 'NUMBERING_NOTE', sourceSectionIndex: sourceIndex, sourceStart: notes[0].start, sourceEnd: notes[0].end,
      targetSectionIndex: supportIndex, targetStart: pointer[0].start, contentHash: contentHash(numberingNote) },
    { kind: 'ECONOMIC_SOURCE_CLUSTER', sourceSectionIndex: sourceIndex, sourceStart: economics[0].start, sourceEnd: buyingEnd,
      targetSectionIndex: supportIndex, targetStart: pointer[0].start + noteBlock.length + topicBlock.length, contentHash: contentHash(economicBlock) })
  const suffixes = ['(as stated on captured GOV.UK page text)', '(as stated on captured GOV.UK page text)',
    '(describe as instructions/links, not verified service availability)',
    '(retain as a source-stated future change, not a verified plan)', '(current sponsorship remains unverified)']
  const headingQualifiers = []
  // Descending edits keep each recorded destination relative to the preceding
  // move/edit state; every original parenthetical remains verbatim.
  for (let index = 5; index >= 1; index -= 1) {
    const heading = topics[index], suffix = suffixes[index - 1]
    if (!heading.text.endsWith(` ${suffix}`)) return failNavigation()
    const matches = outsideLines(bodies[supportIndex]).filter(row => row.text === heading.text)
    if (matches.length !== 1) return failNavigation()
    const core = heading.text.slice(0, -suffix.length - 1), at = matches[0].start
    bodies[supportIndex] = bodies[supportIndex].slice(0, at) + `${core}\n\n${suffix}` + bodies[supportIndex].slice(at + heading.text.length)
    headingQualifiers.push({ sourceSectionIndex: sourceIndex, sourceStart: heading.end - suffix.length,
      sourceEnd: heading.end, targetSectionIndex: supportIndex, targetStart: at + core.length + 2, contentHash: contentHash(suffix) })
  }
  const presentationEdits = []
  if (portable) {
    const ordinals = topics.map((topic, index) => {
      const targetIndex = index === 0 ? sourceIndex : supportIndex
      const matches = outsideLines(bodies[targetIndex]).filter(row => row.text.startsWith(`### ${index + 1}) `))
      if (matches.length !== 1) return failNavigation()
      const before = `${index + 1}) `, after = index === 0 ? '' : `${index}) `, at = matches[0].start + 4
      return { topic, targetIndex, before, after, at }
    }).sort((left, right) => left.targetIndex - right.targetIndex || right.at - left.at)
    for (const { topic, targetIndex, before, after, at } of ordinals) {
      if (bodies[targetIndex].slice(at, at + before.length) !== before) return failNavigation()
      bodies[targetIndex] = bodies[targetIndex].slice(0, at) + after + bodies[targetIndex].slice(at + before.length)
      presentationEdits.push({ kind: 'DISPLAY_ORDINAL', sourceSectionIndex: sourceIndex,
        sourceStart: topic.start + 4, sourceEnd: topic.start + 4 + before.length,
        targetSectionIndex: targetIndex, targetStart: at, beforeHash: contentHash(before), afterHash: contentHash(after) })
    }
    const intro = outsideLines(bodies[supportIndex]).filter(row => row.text === economicIntro)
    if (intro.length !== 1) return failNavigation()
    const after = `**${economicIntro.slice(2)}**`, at = intro[0].start
    bodies[supportIndex] = bodies[supportIndex].slice(0, at) + after + bodies[supportIndex].slice(intro[0].end)
    presentationEdits.push({ kind: 'ECONOMIC_GROUP_LABEL', sourceSectionIndex: sourceIndex,
      sourceStart: economics[0].start, sourceEnd: economics[0].end, targetSectionIndex: supportIndex,
      targetStart: at, beforeHash: contentHash(economicIntro), afterHash: contentHash(after) })
    if (visibleQuotes) {
      const before = 'The numbering organizes the briefing for reference.'
      const scoped = 'The numbering organizes the Supporting evidence section for reference.'
      const matches = outsideLines(bodies[supportIndex]).filter(row => row.text === numberingNote)
      if (matches.length !== 1) return failNavigation()
      const start = matches[0].start
      bodies[supportIndex] = bodies[supportIndex].slice(0, start) + scoped + bodies[supportIndex].slice(start + before.length)
      presentationEdits.push({ kind: 'NUMBERING_SCOPE', sourceSectionIndex: sourceIndex,
        sourceStart: notes[0].start, sourceEnd: notes[0].start + before.length, targetSectionIndex: supportIndex,
        targetStart: start, beforeHash: contentHash(before), afterHash: contentHash(scoped) })
    }
  }
  return { bodies, receipt: { contractVersion: visibleQuotes ? 'governed-section-layout.v3' : portable ? 'governed-section-layout.v2' : 'governed-section-layout.v1', coordinateSystem: 'UTF16_CODE_UNIT',
    targetCoordinateState: 'AFTER_PRIOR_MOVES_AND_QUALIFIER_EDITS', moves, headingQualifiers,
    ...(portable ? { presentationEdits } : {}) } }
}
const answerSummaryLayout = (output, { labelledQuote = false, contextualCitations = false, evidenceLocation = false } = {}) => {
  const base = sectionLayout(output, { portable: true, visibleQuotes: true })
  const moved = navigationMove(output), source = moved.source.body
  const sourceIndex = output.sections.indexOf(moved.source), supportIndex = output.sections.indexOf(moved.target)
  const topics = outsideLines(source).filter(row => /^### [1-6]\) /.test(row.text))
  const buying = outsideLines(source).find(row => row.text === BUYING_HEADING)
  const hash = value => createHash('sha256').update(value, 'utf8').digest('hex')
  const refs = [[8], [3, 15], [5], [10, 2], [7], [4, 9, 8]]
  const footer = moved.block.split('\n').map(line => line.match(citationEntry)).filter(Boolean)
  const caption = ordinals => ordinals.map(ordinal => {
    const entries = footer.filter(row => Number(row[1]) === ordinal)
    if (entries.length !== 1 || !trustedHttpsDestination(entries[0][2])) return failNavigation()
    return '(Source passage ' + ordinal + ', UTF16_CODE_UNIT: ' + entries[0][3] + '–' + entries[0][4] + ')'
  }).join('; ')
  const suffixes = ['(as stated on captured GOV.UK page text)', '(as stated on captured GOV.UK page text)',
    '(describe as instructions/links, not verified service availability)',
    '(retain as a source-stated future change, not a verified plan)', '(current sponsorship remains unverified)']
  const answerCopies = topics.map((topic, index) => {
    const end = topics[index + 1]?.start ?? buying.start
    const rows = outsideLines(source.slice(topic.start, end))
    const starts = index < 5 ? ['Interpretation:'] : ['Passage 4 is quoted from the main page;', 'For an internal briefing,']
    const spans = starts.map(prefix => {
      const matches = rows.filter(row => row.text.startsWith(prefix))
      if (matches.length !== 1) return failNavigation()
      const start = topic.start + matches[0].start
      const boundary = source.indexOf('\n\n', start)
      const finish = boundary < 0 ? end : Math.min(boundary, end)
      const text = source.slice(start, finish)
      return { start, end: finish, text }
    })
    let text = spans.map(row => row.text).join('\n\n')
    if (index === 5) {
      if (text.split('item 1 quotes').length !== 2) return failNavigation()
      text = text.replace('item 1 quotes', 'Supporting evidence topic 1 quotes')
    }
    const generatedPrefix = labelledQuote && index === 5 ? 'Interpretation: ' : ''
    text = generatedPrefix + text
    let heading = topic.text
    if (index) heading = heading.slice(0, -suffixes[index - 1].length - 1)
    return { heading, text, caption: caption(refs[index]), citationOrdinals: refs[index], spans, generatedPrefix }
  })
  const before = 'The numbering organizes the Supporting evidence section for reference.'
  const after = 'The numbering matches answer topics to Supporting evidence topics for reference.'
  let support = base.bodies[supportIndex]
  if (support.split(before).length !== 2) return failNavigation()
  support = support.replace(before, after)
  const ordinalRows = outsideLines(support).filter(row => /^### [1-5]\) /.test(row.text))
  if (ordinalRows.length !== 5) return failNavigation()
  for (let index = ordinalRows.length - 1; index >= 0; index -= 1) {
    const row = ordinalRows[index], old = (index + 1) + ') ', replacement = (index + 2) + ') '
    if (!row.text.startsWith('### ' + old)) return failNavigation()
    const start = row.start + 4
    support = support.slice(0, start) + replacement + support.slice(start + old.length)
  }
  const originalGroup = source.slice(topics[0].start, topics[1].start)
  const insertion = support.indexOf('### 2) ')
  if (insertion < 0) return failNavigation()
  support = support.slice(0, insertion) + originalGroup + support.slice(insertion)
  const bodies = [...base.bodies]
  const directNumberingNote = 'The numbering organizes the briefing for reference. It does not indicate importance or decision priority.'
  const originalPrefix = source.slice(0, topics[0].start)
  let prefix = (contextualCitations ? originalPrefix : originalPrefix.replace(directNumberingNote, '')).trimEnd()
  const intro = 'This briefing attributes the statements below to their captured GOV.UK pages. The quotations do not independently verify effective dates, measured outcomes, budgets, or buying authority. For every item, safe reuse means attributed page wording only; the excerpts do not substantiate stronger operational or commercial claims.'
  const insertions = [{ index: intro.indexOf('The quotations') + 'The quotations'.length, text: ' reproduced in the Supporting evidence section' },
    { index: intro.indexOf('the excerpts') + 'the excerpts'.length, text: ' reproduced in that Supporting evidence section' }]
  let clarified = intro
  if (evidenceLocation) {
    if (!prefix.startsWith(intro + '\n\n') || source.split(intro).length !== 2) return failNavigation()
    for (const edit of [...insertions].reverse()) clarified = clarified.slice(0, edit.index) + edit.text + clarified.slice(edit.index)
    prefix = clarified + prefix.slice(intro.length)
  }
  let direct = prefix + '\n\n'
  const copies = answerCopies.map(answer => {
    direct += answer.heading + '\n\n' + answer.caption + '\n\n'
    const targetStart = direct.length
    direct += answer.text + '\n\n'
    return { sourceSectionIndex: sourceIndex, sourceSpans: answer.spans.map(row => ({ start: row.start, end: row.end, contentHash: hash(row.text) })),
      targetSectionIndex: sourceIndex, targetStart, targetEnd: targetStart + answer.text.length,
      contentHash: hash(answer.text), citationOrdinals: answer.citationOrdinals,
      ...(answer.generatedPrefix ? { generatedPrefix: { text: answer.generatedPrefix, contentHash: hash(answer.generatedPrefix) } } : {}) }
  })
  bodies[sourceIndex] = direct.trimEnd(); bodies[supportIndex] = support
  return { bodies, receipt: { contractVersion: evidenceLocation ? 'governed-section-layout.v7' : contextualCitations ? 'governed-section-layout.v6' : labelledQuote ? 'governed-section-layout.v5' : 'governed-section-layout.v4', coordinateSystem: 'UTF16_CODE_UNIT',
    targetCoordinateState: 'FINAL_LAYOUT_BEFORE_SURFACE_FORMATTING', baseLayoutHash: hash(JSON.stringify(base.receipt)),
    sourceGroupMove: { sourceSectionIndex: sourceIndex, sourceStart: topics[0].start, sourceEnd: topics[1].start,
      targetSectionIndex: supportIndex, targetStart: insertion, contentHash: hash(originalGroup) }, answerCopies: copies,
    numberingScope: { beforeHash: hash(before), afterHash: hash(after) },
    ...(evidenceLocation ? { evidenceLocationClarification: { sourceSectionIndex: sourceIndex, sourceStart: 0, sourceEnd: intro.length,
      targetSectionIndex: sourceIndex, targetStart: 0, targetEnd: clarified.length, beforeHash: hash(intro), afterHash: hash(clarified), insertions } } : {}),
    ...(contextualCitations ? { directNumberingQualification: { sourceSectionIndex: sourceIndex, sourceStart: source.indexOf(directNumberingNote),
      sourceEnd: source.indexOf(directNumberingNote) + directNumberingNote.length, targetSectionIndex: sourceIndex,
      targetStart: prefix.indexOf(directNumberingNote), contentHash: hash(directNumberingNote) } } : {}) } }
}
export const buildGovernedDraftSectionLayoutReceipt = (output, { profileVersion = output.expressionProfileVersion } = {}) =>
  ([NATIVE_EXPRESSION_ANSWER_SUMMARY_PROFILE_VERSION, NATIVE_EXPRESSION_LABELLED_QUOTE_PROFILE_VERSION, NATIVE_EXPRESSION_QUOTE_LEAD_IN_PROFILE_VERSION, NATIVE_EXPRESSION_CONTEXTUAL_CITATION_PROFILE_VERSION, NATIVE_EXPRESSION_EVIDENCE_LOCATION_PROFILE_VERSION].includes(profileVersion) ? answerSummaryLayout(output, { labelledQuote: [NATIVE_EXPRESSION_LABELLED_QUOTE_PROFILE_VERSION, NATIVE_EXPRESSION_QUOTE_LEAD_IN_PROFILE_VERSION, NATIVE_EXPRESSION_CONTEXTUAL_CITATION_PROFILE_VERSION, NATIVE_EXPRESSION_EVIDENCE_LOCATION_PROFILE_VERSION].includes(profileVersion), contextualCitations: [NATIVE_EXPRESSION_CONTEXTUAL_CITATION_PROFILE_VERSION, NATIVE_EXPRESSION_EVIDENCE_LOCATION_PROFILE_VERSION].includes(profileVersion), evidenceLocation: profileVersion === NATIVE_EXPRESSION_EVIDENCE_LOCATION_PROFILE_VERSION }) : sectionLayout(output, { portable: [NATIVE_EXPRESSION_PORTABLE_PROFILE_VERSION, NATIVE_EXPRESSION_VISIBLE_QUOTE_PROFILE_VERSION, NATIVE_EXPRESSION_QUOTE_SPACING_PROFILE_VERSION, NATIVE_EXPRESSION_ANSWER_SUMMARY_PROFILE_VERSION, NATIVE_EXPRESSION_LABELLED_QUOTE_PROFILE_VERSION, NATIVE_EXPRESSION_QUOTE_LEAD_IN_PROFILE_VERSION, NATIVE_EXPRESSION_CONTEXTUAL_CITATION_PROFILE_VERSION, NATIVE_EXPRESSION_EVIDENCE_LOCATION_PROFILE_VERSION].includes(profileVersion),
    visibleQuotes: [NATIVE_EXPRESSION_VISIBLE_QUOTE_PROFILE_VERSION, NATIVE_EXPRESSION_QUOTE_SPACING_PROFILE_VERSION, NATIVE_EXPRESSION_ANSWER_SUMMARY_PROFILE_VERSION, NATIVE_EXPRESSION_LABELLED_QUOTE_PROFILE_VERSION, NATIVE_EXPRESSION_QUOTE_LEAD_IN_PROFILE_VERSION, NATIVE_EXPRESSION_CONTEXTUAL_CITATION_PROFILE_VERSION, NATIVE_EXPRESSION_EVIDENCE_LOCATION_PROFILE_VERSION].includes(profileVersion) })).receipt
const outsideFooterText = sections => sections.flatMap(section => {
  let fence = null
  return String(section.body || '').split('\n').filter(line => {
    const trimmed = line.trim()
    if (fence) { if (trimmed === fence) fence = null; return false }
    const opening = trimmed.match(/^(`{3,})(?:[A-Za-z0-9_-]+)?$/)
    if (opening) { fence = opening[1]; return false }
    return citationEntry.test(line)
  })
}).join('\n')

// Preserve fenced source bytes. Only generated surrounding presentation changes.
const scopedBody = (value, { navigation = false, accessible = false, document = false, aligned = false, portable = false, spacingNote = false, spacingNoteText = CAPTURED_QUOTE_SPACING_NOTE, quoteLeadIn = false, footerText } = {}) => {
  const lines = String(value ?? '').split(/(?<=\n)/)
  let fence = null
  const outside = []
  const segments = []
  const flush = () => {
    if (outside.length) { segments.push({ protected: false, text: outside.splice(0).join('') }) }
  }
  for (const line of lines) {
    const marker = line.match(/^(`{3,})(?:[^`\r\n]*)\r?\n?$/)?.[1]
      || line.match(/^(`{3,})\r?\n?$/)?.[1]
    if (!fence && marker) { flush(); fence = marker; segments.push({ protected: true, text: line, opening: line, marker }) }
    else if (fence) { segments[segments.length - 1].text += line; if (marker === fence) { segments[segments.length - 1].closing = line; fence = null } }
    else outside.push(line)
  }
  flush()
  if (fence) return String(value ?? '')
  const footers = []
  for (const segment of footerText === undefined ? segments.filter(row => !row.protected) : [{ text: footerText }]) {
    for (const match of segment.text.matchAll(/^- Source passage ([1-9]\d*): [^\r\n]*? — (https?:\/\/\S+) \(UTF16_CODE_UNIT: (\d+)[–-](\d+)\)$/gm)) {
      footers.push({ number: Number(match[1]), url: match[2], start: Number(match[3]), end: Number(match[4]) })
    }
  }
  return segments.map((segment, segmentIndex) => {
    if (segment.protected) {
      if (!accessible || !segment.closing || !/^`{4,}\r?\n$/.test(segment.opening)
        || !/Quoted source text:\r?\n\r?\n$/.test(segments[segmentIndex - 1]?.text || '')) return segment.text
      const payload = segment.text.slice(segment.opening.length, -segment.closing.length).replace(/\r?\n$/, '')
      // These exact curly-quoted payloads are produced by the validated native
      // profile's admitted-source renderer. Never tag arbitrary code fences.
      if (!payload.startsWith('“') || !payload.endsWith('”')) return segment.text
      if (portable) {
        const encoded = encodeLiteralSourceQuote(payload)
        const literal = decodeLiteralSourceQuote(encoded)
        if (literal !== payload) return failNavigation()
        return `${spacingNote && capturedQuoteNeedsSpacingNote(literal) ? `${spacingNoteText}\n\n` : ''}${quoteLeadIn ? `${CAPTURED_QUOTE_LEAD_IN}\n\n` : ''}${encoded}\n`
      }
      return segment.text.replace(segment.opening, segment.opening.replace(segment.marker, `${segment.marker}source-quote`))
    }
    return segment.text.replace(/\(Source passage ([1-9]\d*), UTF16_CODE_UNIT: (\d+)[–-](\d+)\)/g, (full, n, start, end) => {
      const matches = footers.filter(row => row.number === Number(n))
      if (matches.length !== 1 || matches[0].start !== Number(start) || matches[0].end !== Number(end)) return full
      try { if (new URL(matches[0].url).protocol !== 'https:') return full } catch { return full }
      if (accessible) return trustedHttpsDestination(matches[0].url)
        ? `[Source passage ${n}](${matches[0].url})` : full
      return navigation ? `(Source passage ${n}) ${matches[0].url}` : `(Source passage ${n})`
    }).replace(/\*\*Citation:\*\*\s*\n\s*\n(?=\(Source passage )/g, '**Citation:** ')
      .replace(/\*\*Citation:\*\*\s*\n\s*\n(?=\[Source passage )/g, full => accessible ? '**Citation:** ' : full)
      .replace(/^[ \t]+(?=\r?$)/gm, '').replace(/(?:\r?\n){3,}/g, '\n\n')
      .replace(/^### ([1-9]\d*\) .+)$/gm, (full, heading) => navigation && !document ? `## ${heading}` : full)
      .replace(new RegExp(`^${BUYING_HEADING.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'gm'), full => navigation ? `**${full.slice(4)}**` : full)
      .replace(new RegExp(`^${CITATION_HEADING.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'gm'), full => navigation ? `**${full.slice(4)}**` : full)
      .replace(/^[ \t]*- (?=(?:From [^\r\n]+ \(captured pointer text list\):|Excerpt from [^\r\n]+: Quoted source text:)$)/gm, full => aligned ? '' : full)
      .replace(/^- Source passage ([1-9]\d*): ([^\r\n]*?) — (https?:\/\/\S+) \(UTF16_CODE_UNIT: (\d+)[–-](\d+)\)$/gm, (full, n, label, url, start, end) => {
        if (!accessible || !trustedHttpsDestination(url)) return full
        const matches = footers.filter(row => row.number === Number(n))
        if (matches.length !== 1 || matches[0].url !== url || matches[0].start !== Number(start) || matches[0].end !== Number(end)) return full
        return `- Source passage ${n}: ${label} — [${url}](${url}) (UTF16_CODE_UNIT: ${start}–${end})`
      })
      .replace(/^[^\S\r\n]+(?=\S)/gm, full => accessible ? '' : full)
  }).join('')
}

const contextualCitationBody = (body, { sectionRole, footerText, labels }) => {
  const sources = footerText.split('\n').map(line => line.match(citationEntry)).filter(Boolean)
  let topic = '', pointer = '', sourceList = false, fence = null
  const linkLabel = (number, context, url) => {
    const matches = sources.filter(row => row[1] === number)
    if (matches.length !== 1 || matches[0][2] !== url || !trustedHttpsDestination(url) || !context) return failNavigation()
    const label = 'Source passage ' + number + ' — ' + context
    if (/[[\]\r\n\p{Cc}]/u.test(label) || labels.has(label)) return failNavigation()
    labels.add(label)
    return '[' + label + '](' + url + ')'
  }
  return body.split('\n').map(line => {
    const marker = line.trim().match(/^(\x60{3,})(?:[A-Za-z0-9_-]+)?$/)?.[1]
    if (fence) { if (line.trim() === fence) fence = null; return line }
    if (marker) { fence = marker; return line }
    if (line.startsWith('> ')) return line
    if (line.startsWith('### ')) topic = line.slice(4)
    if (line.startsWith('**While one passage asserts intended economic effects') && line.endsWith('**')) topic = line.slice(2, -2)
    if (line.startsWith('Excerpt from ') && line.endsWith(': Quoted source text:')) pointer = line.slice(0, -': Quoted source text:'.length)
    if (line === '**' + CITATION_HEADING.slice(4) + '**') sourceList = true
    return line.replace(/\[Source passage (\d+)\]\((https:\/\/[^)]+)\)/g, (full, number, url) =>
      linkLabel(number, sectionRole + ': ' + topic, url))
      .replace(/^- Source passage (\d+): ([^\n]*?) — \[(https:\/\/[^)]+)\]\(\3\)/,
        (full, number, caption, url) => '- Source passage ' + number + ': ' + caption + ' — '
          + linkLabel(number, sourceList ? 'Source list: ' + caption : sectionRole + ': ' + pointer, url))
  }).join('\n')
}

// Shared by the governed draft writer and its rendered-expression reviewer.
export const buildGovernedDraftCustomerContent = (shapedStage, { profileVersion } = {}) => {
  const output = shapedStage?.outputSnapshot || {}
  const evidenceLocation = (profileVersion ?? output.expressionProfileVersion) === NATIVE_EXPRESSION_EVIDENCE_LOCATION_PROFILE_VERSION
  const contextualCitations = evidenceLocation || (profileVersion ?? output.expressionProfileVersion) === NATIVE_EXPRESSION_CONTEXTUAL_CITATION_PROFILE_VERSION
  const quoteLeadIn = contextualCitations || (profileVersion ?? output.expressionProfileVersion) === NATIVE_EXPRESSION_QUOTE_LEAD_IN_PROFILE_VERSION
  const labelledQuote = quoteLeadIn || (profileVersion ?? output.expressionProfileVersion) === NATIVE_EXPRESSION_LABELLED_QUOTE_PROFILE_VERSION
  const answerSummary = labelledQuote || (profileVersion ?? output.expressionProfileVersion) === NATIVE_EXPRESSION_ANSWER_SUMMARY_PROFILE_VERSION
  const spacingNote = answerSummary || (profileVersion ?? output.expressionProfileVersion) === NATIVE_EXPRESSION_QUOTE_SPACING_PROFILE_VERSION
  const visibleQuotes = spacingNote || (profileVersion ?? output.expressionProfileVersion) === NATIVE_EXPRESSION_VISIBLE_QUOTE_PROFILE_VERSION
  const portable = visibleQuotes || (profileVersion ?? output.expressionProfileVersion) === NATIVE_EXPRESSION_PORTABLE_PROFILE_VERSION
  const aligned = portable || (profileVersion ?? output.expressionProfileVersion) === NATIVE_EXPRESSION_SECTION_ALIGNED_PROFILE_VERSION
  const document = aligned || (profileVersion ?? output.expressionProfileVersion) === NATIVE_EXPRESSION_DOCUMENT_PROFILE_VERSION
  const accessible = document || (profileVersion ?? output.expressionProfileVersion) === NATIVE_EXPRESSION_ACCESSIBLE_PROFILE_VERSION
  const navigation = accessible || (profileVersion ?? output.expressionProfileVersion) === NATIVE_EXPRESSION_NAVIGATION_PROFILE_VERSION
  const scoped = navigation || (profileVersion ?? output.expressionProfileVersion) === NATIVE_EXPRESSION_SCOPED_SURFACE_PROFILE_VERSION
  const moved = navigation ? navigationMove(output) : null
  const layout = aligned ? answerSummary ? answerSummaryLayout(output, { labelledQuote, contextualCitations, evidenceLocation }) : sectionLayout(output, { portable, visibleQuotes }) : null
  const footerText = accessible ? outsideFooterText(output.sections) : moved?.block
  const title = aligned ? 'Source-attributed briefing' : normalizeText(output.title) || 'Governed Outcome'
  const limitations = Array.isArray(output.visibleGaps)
    ? output.visibleGaps.map(normalizeText).filter(Boolean)
    : []
  const sections = Array.isArray(output.sections) ? output.sections.map((section, index) => ({
    key: normalizeText(section?.sectionKey) || `section-${index + 1}`,
    label: normalizeText(section?.heading) || `Section ${index + 1}`,
    body: scoped ? [normalizeText(section?.qualification).replace(/^\*\*Qualification:\*\*\n\n/, '**Section qualification:** '),
      scopedBody(layout ? layout.bodies[index] : moved && section === moved.source ? section.body.slice(0, moved.receipt.sourceStart)
        : moved && section === moved.target ? `${section.body}\n\n${moved.block}` : section?.body,
      { navigation, accessible, document, aligned, portable, spacingNote, quoteLeadIn, ...(labelledQuote ? { spacingNoteText: CAPTURED_QUOTE_EXPLANATORY_NOTE } : {}), ...(moved ? { footerText } : {}) }).trim()].filter(Boolean).join('\n\n')
      : [normalizeText(section?.body), normalizeText(section?.qualification)].filter(Boolean).join('\n\n'),
  })) : []
  if (contextualCitations) {
    const labels = new Set()
    for (const section of sections) section.body = contextualCitationBody(section.body, {
      sectionRole: section.label === 'Direct answer or current conclusion.' ? 'Direct answer' : 'Supporting evidence', footerText, labels })
  }
  const markdown = [
    navigation && !document ? `**${title}**` : `# ${title}`,
    ...sections.flatMap((section) => [`${navigation && !document ? '#' : '##'} ${section.label}`, section.body]),
  ].filter(Boolean).join('\n\n')
  return { title, customerContent: { markdown, sections, ...(document ? { markdownHeadingOffset: 0 } : {}),
    ...(portable ? { sourceQuoteFormat: LITERAL_SOURCE_QUOTE_FORMAT } : {}) }, limitations }
}

// Read-only Dev/Test proof. The caller computes the fingerprint with the stage owner.
export const buildReviewBoundCustomerPreview = ({ source, review, scope, computedOutputFingerprint } = {}) => {
  const identity = value => String(value ?? '')
  const bound = review?.inputSnapshot?.sourceStage
  if (!source || !review || !scope || source.status !== 'SUCCEEDED'
    || source.stageKey !== 'OUTPUT_SHAPING' || review.stageKey !== 'RENDERED_EXPRESSION_RL'
    || !['FAILED', 'SUCCEEDED'].includes(review.status)
    || source.stageExecutionId !== bound?.stageExecutionId
    || source.outputFingerprint !== bound?.outputFingerprint
    || source.outputFingerprint !== computedOutputFingerprint
    || !/^[a-f0-9]{64}$/.test(computedOutputFingerprint || '')) return null
  for (const key of ['tenantId', 'customerId', 'runtimeInstanceId', 'planId', 'requestId']) {
    if (!identity(scope[key]) || identity(source[key]) !== identity(scope[key])
      || identity(review[key]) !== identity(scope[key])) return null
  }
  for (const key of ['draftId', 'draftIterationId']) {
    if (identity(source[key]) !== identity(review[key])
      || (scope[key] && identity(source[key]) !== identity(scope[key]))) return null
  }
  const { customerContent } = buildGovernedDraftCustomerContent(source)
  return { markdown: customerContent.markdown, sourceStageExecutionId: source.stageExecutionId,
    outputFingerprint: source.outputFingerprint, reviewStageExecutionId: review.stageExecutionId,
    reviewStatus: review.status, notCustomerDraft: true,
    ...(customerContent.markdownHeadingOffset === 0 ? { markdownHeadingOffset: 0 } : {}),
    ...(customerContent.sourceQuoteFormat ? { sourceQuoteFormat: customerContent.sourceQuoteFormat } : {}) }
}
