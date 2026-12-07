import { createHash } from 'node:crypto'
import { decodeLiteralSourceQuote, LITERAL_SOURCE_QUOTE_FORMAT } from './outcomeLiteralSourceQuoteContract.js'

export const OUTCOME_RL_RENDERER_FACTS_VERSION = 'safe-markdown-outline-facts.v1'
export const OUTCOME_RL_ACCESSIBLE_RENDERER_FACTS_VERSION = 'safe-markdown-outline-facts.v2'
export const OUTCOME_RL_DOCUMENT_RENDERER_FACTS_VERSION = 'safe-markdown-outline-facts.v3'
export const OUTCOME_RL_PORTABLE_RENDERER_FACTS_VERSION = 'safe-markdown-outline-facts.v4'
export const outcomeRlRendererFactsVersionForProfile = profileVersion => ['native-readable-expression.v10', 'native-readable-expression.v11', 'native-readable-expression.v12', 'native-readable-expression.v13', 'native-readable-expression.v14', 'native-readable-expression.v15', 'native-readable-expression.v16', 'native-readable-expression.v17'].includes(profileVersion)
  ? OUTCOME_RL_PORTABLE_RENDERER_FACTS_VERSION : ['native-readable-expression.v8', 'native-readable-expression.v9'].includes(profileVersion)
  ? OUTCOME_RL_DOCUMENT_RENDERER_FACTS_VERSION : profileVersion === 'native-readable-expression.v7'
  ? OUTCOME_RL_ACCESSIBLE_RENDERER_FACTS_VERSION : OUTCOME_RL_RENDERER_FACTS_VERSION
const sha = value => createHash('sha256').update(value, 'utf8').digest('hex')
const TRIM_RULE = 'JS.String.trim per line outside matching fences'
const TRIM_DOMAIN = 'nonblank nonheading nonlist lines outside matching fenced payloads'
const PORTABLE_TRIM_RULE = 'JS.String.trim per line outside matching fences and canonical literal source quotes'
const PORTABLE_TRIM_DOMAIN = 'nonblank nonheading nonlist lines outside matching fenced and canonical literal source quotation payloads'

export const assertOutcomeRlRendererTrimFacts = (markdown, facts) => {
  const portable = facts.contractVersion === OUTCOME_RL_PORTABLE_RENDERER_FACTS_VERSION
  const changed = []
  let fence = null, offset = 0, considered = 0, unchanged = 0
  for (const line of markdown.split('\n')) {
    if (portable && !fence && line.startsWith('> ')) { offset += line.length + 1; continue }
    const trimmed = line.trim()
    if (fence) { if (trimmed === fence) fence = null }
    else {
      const opening = trimmed.match(/^(`{3,})(?:[A-Za-z0-9_-]+)?$/)
      if (opening) fence = opening[1]
      else if (trimmed && !/^(#{1,4})\s+(.+)$/.test(trimmed) && !/^[-*]\s+|^\d+[.)]\s+/.test(trimmed)) {
        considered += 1
        const leadingCodeUnits = line.length - line.trimStart().length, trailingCodeUnits = line.length - line.trimEnd().length
        if (leadingCodeUnits || trailingCodeUnits) changed.push({ lineStart: offset, lineEnd: offset + line.length,
          rawHash: sha(line), trimmedHash: sha(trimmed), leadingCodeUnits, trailingCodeUnits })
        else { if (line !== trimmed) throw new TypeError('Renderer trim no-op changed its source.'); unchanged += 1 }
      }
    }
    offset += line.length + 1
  }
  if (facts.paragraphTrimRule !== (portable ? PORTABLE_TRIM_RULE : TRIM_RULE) || facts.paragraphTrimDomain !== (portable ? PORTABLE_TRIM_DOMAIN : TRIM_DOMAIN)
    || facts.paragraphTrimConsideredCount !== considered || facts.paragraphTrimUnchangedCount !== unchanged
    || JSON.stringify(facts.paragraphTrims) !== JSON.stringify(changed)) throw new TypeError('Renderer trim facts changed their declared Markdown domain.')
  return facts
}

// A bounded lexical projection of the existing renderer, not DOM, accessibility,
// semantic, schema-compliance or review acceptance evidence.
export const buildOutcomeRlRendererFacts = (surfaceCandidate, { version = OUTCOME_RL_RENDERER_FACTS_VERSION } = {}) => {
  if (![OUTCOME_RL_RENDERER_FACTS_VERSION, OUTCOME_RL_ACCESSIBLE_RENDERER_FACTS_VERSION, OUTCOME_RL_DOCUMENT_RENDERER_FACTS_VERSION, OUTCOME_RL_PORTABLE_RENDERER_FACTS_VERSION].includes(version)) throw new TypeError('Unknown renderer facts version.')
  const portable = version === OUTCOME_RL_PORTABLE_RENDERER_FACTS_VERSION
  const document = portable || version === OUTCOME_RL_DOCUMENT_RENDERER_FACTS_VERSION
  const accessible = document || version === OUTCOME_RL_ACCESSIBLE_RENDERER_FACTS_VERSION
  const headingOffset = document ? 0 : 3
  if (document && surfaceCandidate?.markdownHeadingOffset !== 0) throw new TypeError('Document renderer facts require the explicit zero heading offset.')
  if (portable && surfaceCandidate?.sourceQuoteFormat !== LITERAL_SOURCE_QUOTE_FORMAT) throw new TypeError('Portable renderer facts require the explicit literal quote format.')
  if (surfaceCandidate?.format !== 'MARKDOWN' || typeof surfaceCandidate.content !== 'string'
    || !Array.isArray(surfaceCandidate.limitations)) throw new TypeError('Renderer facts require the exact customer Markdown surface.')
  const markdown = surfaceCandidate.content
  const headings = [], fences = []
  const sourceQuotes = [], links = [], paragraphTrims = []
  let offset = 0, fence = null, literal = null
  const flushLiteral = () => {
    if (!literal) return
    const encoded = markdown.slice(literal.start, literal.end), payload = decodeLiteralSourceQuote(encoded)
    sourceQuotes.push({ start: literal.start, end: literal.end, encodedHash: sha(encoded), payloadHash: sha(payload),
      payloadLength: payload.length, element: 'blockquote', whitespace: 'pre-wrap', sourceQuoteFormat: LITERAL_SOURCE_QUOTE_FORMAT })
    literal = null
  }
  for (const line of markdown.split('\n')) {
    if (portable && !fence && line.startsWith('> ')) {
      literal ||= { start: offset, end: offset }
      literal.end = offset + line.length
      offset += line.length + 1
      continue
    }
    flushLiteral()
    const trimmed = line.trim()
    if (fence) {
      if (trimmed === fence.marker) {
        const { payloadStart, info, ...baseFence } = fence
        fences.push({ ...baseFence, end: offset + line.length, closed: true })
        if (accessible && info === 'source-quote') {
          const payloadEnd = Math.max(payloadStart, offset - 1)
          sourceQuotes.push({ start: fence.start, end: offset + line.length, payloadStart, payloadEnd,
            payloadHash: sha(markdown.slice(payloadStart, payloadEnd)), element: 'blockquote', whitespace: 'pre-wrap' })
        }
        fence = null
      }
    } else {
      const opening = trimmed.match(/^(`{3,})(?:[A-Za-z0-9_-]+)?$/)
      if (opening) fence = { start: offset + line.indexOf(trimmed), marker: opening[1],
        ...(accessible ? { payloadStart: offset + line.length + 1, info: trimmed.slice(opening[1].length) } : {}) }
      else {
        const heading = trimmed.match(/^(#{1,4})\s+(.+)$/)
        if (heading) {
          const level = heading[1].length
          const parent = headings.findLast(row => row.markdownLevel < level)
          const start = offset + line.indexOf(trimmed)
          headings.push({ index: headings.length, markdownLevel: level, htmlLevel: Math.min(level + headingOffset, 6),
            text: heading[2], start, end: start + trimmed.length, parentIndex: parent?.index ?? null })
        }
        if (accessible) {
          for (const token of line.matchAll(/\[[^\]\r\n]+\]\([^()\r\n]*\)/g)) {
            const match = token[0].match(/^\[([^\]\r\n]+)\]\(([^()\r\n]*)\)$/)
            let safe = false
            try { const url = new URL(match[2]); safe = url.protocol === 'https:' && !url.username && !url.password
              && !/[\s\p{Cc}]/u.test(match[2]) } catch { /* Not a rendered link. */ }
            if (safe) links.push({ start: offset + token.index, end: offset + token.index + token[0].length,
              text: match[1], destination: match[2], element: 'a' })
          }
          if (trimmed && !heading && !/^[-*]\s+|^\d+[.)]\s+/.test(trimmed)) paragraphTrims.push({
            lineStart: offset, lineEnd: offset + line.length, rawHash: sha(line), trimmedHash: sha(trimmed),
            leadingCodeUnits: line.length - line.trimStart().length, trailingCodeUnits: line.length - line.trimEnd().length,
          })
        }
      }
    }
    offset += line.length + 1
  }
  flushLiteral()
  if (fence) { const { payloadStart: _payloadStart, info: _info, ...baseFence } = fence; fences.push({ ...baseFence, end: markdown.length, closed: false }) }
  if (accessible) {
    for (const row of paragraphTrims) {
      const raw = markdown.slice(row.lineStart, row.lineEnd)
      if (sha(raw) !== row.rawHash || sha(raw.trim()) !== row.trimmedHash
        || raw.length - raw.trimStart().length !== row.leadingCodeUnits
        || raw.length - raw.trimEnd().length !== row.trailingCodeUnits) throw new TypeError('Renderer trim facts changed their original Markdown source.')
    }
  }
  const facts = {
    contractVersion: version,
    classification: 'PARSE_DERIVED_NOT_DOM_OR_COMPLIANCE',
    renderer: { sourceOwner: 'VMF-v-1-client/src/utils/safeMarkdown.jsx',
      sourceSha256: portable ? 'a8e5f5fb69c2af8cd43d9e0fcba401d1e0defa8145a22bf59b5fb493474b949b'
        : accessible ? '4ebd38d903cb04d6fe231d65a07271b34ef2e1b57cf0b16e7f29bbdbb7dac2c5'
        : '17084fa78da66dad968bbb13fb745a832df807a2cb3ad174ae5a75c2a639736d',
      parserContractVersion: portable ? 'safe-markdown-portable-lexer.v4' : document ? 'safe-markdown-document-lexer.v3' : accessible ? 'safe-markdown-accessible-lexer.v2' : 'safe-markdown-heading-fence-lexer.v1', headingOffset,
      ...(portable ? { sourceQuoteFormat: LITERAL_SOURCE_QUOTE_FORMAT } : {}) },
    sourceCandidateHash: sha(JSON.stringify(surfaceCandidate)), markdownHash: sha(markdown), headings, fences,
    ...(accessible ? { sourceQuotes, links, paragraphTrimRule: portable ? PORTABLE_TRIM_RULE : TRIM_RULE, paragraphTrimDomain: portable ? PORTABLE_TRIM_DOMAIN : TRIM_DOMAIN,
      paragraphTrimConsideredCount: paragraphTrims.length,
      paragraphTrimUnchangedCount: paragraphTrims.filter(row => !row.leadingCodeUnits && !row.trailingCodeUnits).length,
      paragraphTrims: paragraphTrims.filter(row => row.leadingCodeUnits || row.trailingCodeUnits) } : {}),
  }
  if (accessible) assertOutcomeRlRendererTrimFacts(markdown, facts)
  return facts
}

export const hashOutcomeRlRendererFacts = facts => sha(JSON.stringify(facts))
