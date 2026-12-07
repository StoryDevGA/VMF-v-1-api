import { createHash } from 'node:crypto'
import { buildOutcomeRlRendererFacts, hashOutcomeRlRendererFacts, OUTCOME_RL_PORTABLE_RENDERER_FACTS_VERSION } from './outcomeRenderedExpressionRlRendererFacts.js'
import { decodeLiteralSourceQuote, encodeLiteralSourceQuote, LITERAL_SOURCE_QUOTE_FORMAT } from './outcomeLiteralSourceQuoteContract.js'

export const VISIBLE_QUOTATION_REVIEW_VERSION = 'rl-visible-quotation-view.v1'
export const VISIBLE_QUOTATION_CANDIDATE_FORMAT = 'RENDERED_QUOTATION_SEGMENTS_V1'
const sha = value => createHash('sha256').update(value, 'utf8').digest('hex')
const hash = value => sha(JSON.stringify(value))
const fail = () => { throw new TypeError('Visible quotation review projection is invalid.') }

export const projectOutcomeRlVisibleQuotationCandidate = (surface, rendererFacts) => {
  if (Object.keys(surface || {}).sort().join(',') !== ['format', 'content', 'limitations', 'markdownHeadingOffset', 'sourceQuoteFormat'].sort().join(',')
    || surface.format !== 'MARKDOWN' || surface.markdownHeadingOffset !== 0
    || surface.sourceQuoteFormat !== LITERAL_SOURCE_QUOTE_FORMAT) return fail()
  const expected = buildOutcomeRlRendererFacts(surface, { version: OUTCOME_RL_PORTABLE_RENDERER_FACTS_VERSION })
  if (hashOutcomeRlRendererFacts(rendererFacts) !== hashOutcomeRlRendererFacts(expected)) return fail()
  const segments = [], projection = [], quotations = []
  let cursor = 0
  for (const row of expected.sourceQuotes) {
    if (!Number.isSafeInteger(row.start) || !Number.isSafeInteger(row.end) || row.start < cursor || row.end <= row.start
      || row.end > surface.content.length || row.sourceQuoteFormat !== LITERAL_SOURCE_QUOTE_FORMAT) return fail()
    const outside = surface.content.slice(cursor, row.start), encoded = surface.content.slice(row.start, row.end)
    const literal = decodeLiteralSourceQuote(encoded)
    if (sha(encoded) !== row.encodedHash || sha(literal) !== row.payloadHash || literal.length !== row.payloadLength) return fail()
    segments.push(['MARKDOWN', outside], ['SOURCE_QUOTATION', literal])
    projection.push(['MARKDOWN', cursor, row.start, sha(outside)], ['SOURCE_QUOTATION', row.start, row.end, sha(literal)])
    quotations.push([row.start, row.end, row.encodedHash, row.payloadHash])
    cursor = row.end
  }
  const tail = surface.content.slice(cursor)
  segments.push(['MARKDOWN', tail])
  projection.push(['MARKDOWN', cursor, surface.content.length, sha(tail)])
  const candidate = { format: VISIBLE_QUOTATION_CANDIDATE_FORMAT, segments, limitations: [...surface.limitations],
    markdownHeadingOffset: 0, sourceQuoteFormat: LITERAL_SOURCE_QUOTE_FORMAT }
  const restored = segments.map(([kind, value]) => kind === 'MARKDOWN' ? value : encodeLiteralSourceQuote(value)).join('')
  if (restored !== surface.content || sha(restored) !== expected.markdownHash) return fail()
  return { candidate, receipt: { contractVersion: VISIBLE_QUOTATION_REVIEW_VERSION,
    canonicalSurfaceHash: hash(surface), projectedCandidateHash: hash(candidate), markdownHash: expected.markdownHash,
    quotationManifestHash: hash(quotations), projectionHash: hash(projection) } }
}

// Input is the rendering-purpose view after validation of the complete retained
// context. Only the provider's candidate representation changes.
export const projectOutcomeRlVisibleQuotationContext = (renderedContext, rendererFacts) => {
  const original = JSON.stringify(renderedContext)
  const projected = projectOutcomeRlVisibleQuotationCandidate(renderedContext?.candidate, rendererFacts)
  const context = { ...renderedContext, candidate: projected.candidate }
  if (JSON.stringify({ ...context, candidate: renderedContext.candidate }) !== original) return fail()
  return { context, receipt: { ...projected.receipt, renderedViewHash: sha(original), providerViewHash: hash(context) } }
}
