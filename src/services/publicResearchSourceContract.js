import { GITHUB_CAPTURE_VERSION, GITHUB_API_VERSION, githubCaptureSchema, githubCaptureRequestUrl, githubCaptureCanonicalUrl } from './publicResearchGithubContract.js'
import { industryCaptureSchema } from './publicResearchIndustryContract.js'
import { sourceEvidenceHash } from './sourceEvidenceContract.js'
import { z } from 'zod'
import { parse } from 'parse5'

export const PUBLIC_RESEARCH_SOURCE_VERSION = 'public-research-source.v1'
const text = max => z.string().trim().min(1).max(max)
const hash = z.string().regex(/^sha256:[a-f0-9]{64}$/)
const date = z.string().datetime({ precision: 3 })
const url = z.string().max(2000).url().refine(value => {
  try {
    const parsed = new URL(value)
    return parsed.protocol === 'https:' && !parsed.username && !parsed.password && !parsed.hash
      && (!parsed.port || parsed.port === '443')
  } catch { return false }
})
export const researchSourceInputSchema = z.object({
  mode: z.literal('PROVIDER_FREE_FIXTURE'),
  provider: z.literal('SELF_AUTHORED_FIXTURE'),
  fixtureId: text(160),
  category: z.enum(['WEBSITE', 'GITHUB', 'NEWS']),
  publisher: text(255),
  publishedAt: date.nullable(),
  permittedInterpretation: text(2000),
  prohibitedInterpretation: text(2000),
  limitations: text(2000),
}).strict()
const schema = researchSourceInputSchema.extend({
  contractVersion: z.literal(PUBLIC_RESEARCH_SOURCE_VERSION),
  sourceId: text(240), originalContentHash: hash,
  requestedUrl: url, finalUrl: url, retrievedAt: date,
  currentness: z.literal('SYNTHETIC_FIXTURE_NOT_LIVE_CURRENTNESS'),
}).strict()
const nativeNewsSchema = z.object({
  contractVersion: z.literal('public-research-source.v2'),
  mode: z.literal('LIVE_PUBLIC_WEB'), provider: z.literal('PUBLIC_HTTPS'), category: z.literal('NEWS'),
  metadataMethod: z.literal('NEWSARTICLE_JSON_LD'),
  title: text(500), publisher: text(255), author: text(255).nullable(),
  publishedAt: z.string().datetime({ offset: true }).nullable(),
  currentness: z.literal('PUBLISHER_ASSERTED_NOT_INDEPENDENTLY_VERIFIED'),
  permittedInterpretation: text(2000), prohibitedInterpretation: text(2000), limitations: text(2000),
  sourceId: text(240), originalContentHash: hash, requestedUrl: url, finalUrl: url, retrievedAt: date,
}).strict()
const nativeGithubSchema = githubCaptureSchema.omit({ contractVersion: true }).extend({
  contractVersion: z.literal('public-research-source.v3'), mode: z.literal('LIVE_PUBLIC_API'),
  provider: z.literal('GITHUB_CONTENTS'), category: z.literal('GITHUB'),
  metadataMethod: z.literal('GITHUB_CONTENTS_RENDERED_HTML'), apiVersion: z.literal(GITHUB_API_VERSION),
  canonicalUrl: url, publishedAt: z.null(), currentness: z.literal('PINNED_REVISION_NOT_LATEST_STATUS'),
  permittedInterpretation: text(2000), prohibitedInterpretation: text(2000), limitations: text(2000),
  sourceId: text(240), originalContentHash: hash, requestedUrl: url, finalUrl: url, retrievedAt: date,
}).strict()
const nativeIndustrySchema = z.object({
  contractVersion: z.literal('public-research-source.v4'), mode: z.literal('LIVE_PUBLIC_WEB'),
  provider: z.literal('PUBLIC_HTTPS'), category: z.literal('INDUSTRY'),
  metadataMethod: z.literal('GOVUK_HTML_PUBLICATION_METADATA'),
  title: text(500), publisher: text(255), publishedAt: z.string().datetime({ offset: true }),
  publicationContentId: z.string().uuid(), canonicalUrl: url,
  reportingPeriodQuote: industryCaptureSchema.shape.reportingPeriodQuote,
  reportCaveatQuote: industryCaptureSchema.shape.reportCaveatQuote,
  scopeMethod: z.literal('NOMINATED_QUOTES_MATCHED_CAPTURE_TEXT'),
  currentness: z.literal('PUBLISHER_ASSERTED_NOT_INDEPENDENTLY_VERIFIED'),
  permittedInterpretation: text(2000), prohibitedInterpretation: text(2000), limitations: text(2000),
  sourceId: text(240), originalContentHash: hash, requestedUrl: url, finalUrl: url, retrievedAt: date,
}).strict()
const fail = () => { throw Object.assign(new Error('Recorded public-source provenance is invalid.'), {
  code: 'PUBLIC_RESEARCH_SOURCE_INVALID', status: 409,
}) }
export const validatePublicResearchSource = (value, source) => {
  const parsed = (value?.contractVersion === 'public-research-source.v4' ? nativeIndustrySchema
    : value?.contractVersion === 'public-research-source.v3' ? nativeGithubSchema
    : value?.contractVersion === 'public-research-source.v2' ? nativeNewsSchema : schema).safeParse(value)
  if (!parsed.success) fail()
  const result = parsed.data, capture = source?.sourceCapture
  const locator = source?.sourceRef ?? source?.url
  if (!source || result.sourceId !== source.sourceId || source.sourceType !== 'WEBSITE'
    || result.originalContentHash !== source.contentHash
    || result.originalContentHash !== capture?.originalContentHash
    || result.retrievedAt !== capture?.capturedAt || result.requestedUrl !== locator
    || result.finalUrl !== result.requestedUrl
    || source.finalUrl !== undefined && result.finalUrl !== source.finalUrl) fail()
  if (result.contractVersion === 'public-research-source.v3') {
    const identity = { contractVersion: GITHUB_CAPTURE_VERSION, owner: result.owner, repository: result.repository,
      path: result.path, commit: result.commit }
    if (result.requestedUrl !== githubCaptureRequestUrl(identity) || result.canonicalUrl !== githubCaptureCanonicalUrl(identity)) fail()
  }
  if (result.contractVersion === 'public-research-source.v4' && (result.canonicalUrl !== result.requestedUrl
    || !industryCaptureSchema.safeParse({ contractVersion: 'public-research-industry-capture.v1', reportUrl: result.requestedUrl,
      reportingPeriodQuote: result.reportingPeriodQuote, reportCaveatQuote: result.reportCaveatQuote }).success)) fail()
  return result
}
export const projectPublicResearchSource = source => Object.hasOwn(source, 'publicResearchProvenance')
  ? { publicResearchProvenance: validatePublicResearchSource(source.publicResearchProvenance, source) } : {}
export const buildPublicResearchSource = (source, input) => {
  const parsed = researchSourceInputSchema.safeParse(input)
  if (!parsed.success) fail()
  return validatePublicResearchSource({ ...parsed.data, contractVersion: PUBLIC_RESEARCH_SOURCE_VERSION,
    sourceId: source.sourceId, originalContentHash: source.contentHash,
    requestedUrl: source.sourceRef ?? source.url, finalUrl: source.finalUrl ?? source.sourceRef ?? source.url,
    retrievedAt: source.sourceCapture?.capturedAt, currentness: 'SYNTHETIC_FIXTURE_NOT_LIVE_CURRENTNESS',
  }, source)
}

// Read publisher assertions from the exact captured HTML. Never execute scripts
// or fetch metadata links; unsupported or conflicting metadata refuses capture.
export const buildNativeNewsSource = (source, html) => {
  if (typeof html !== 'string' || Buffer.byteLength(html) > 320000) fail()
  const articles = [], pending = [parse(html)]
  while (pending.length) {
    const node = pending.pop()
    if (node.tagName === 'script' && node.attrs?.some(attribute => attribute.name === 'type'
      && attribute.value.trim().toLowerCase() === 'application/ld+json')) {
      let value
      try { value = JSON.parse((node.childNodes || []).map(child => child.value || '').join('')) }
      catch { fail() }
      if (value?.['@type'] === 'NewsArticle') articles.push(value)
    }
    if (node.childNodes) pending.push(...node.childNodes)
  }
  const article = articles[0], locator = source?.sourceRef ?? source?.url
  if (articles.length !== 1 || article.mainEntityOfPage?.['@id'] !== locator
    || !['http://schema.org', 'https://schema.org'].includes(article['@context'])
    || article.publisher?.['@type'] !== 'Organization') fail()
  return validatePublicResearchSource({
    contractVersion: 'public-research-source.v2', mode: 'LIVE_PUBLIC_WEB', provider: 'PUBLIC_HTTPS', category: 'NEWS',
    metadataMethod: 'NEWSARTICLE_JSON_LD', title: article.headline ?? article.name,
    publisher: article.publisher.name, author: article.author === undefined ? null : article.author?.name,
    publishedAt: article.datePublished === undefined ? null : article.datePublished,
    currentness: 'PUBLISHER_ASSERTED_NOT_INDEPENDENTLY_VERIFIED',
    permittedInterpretation: 'Attribute statements to this captured article and its recorded publisher.',
    prohibitedInterpretation: 'Do not infer independent verification, a confirmed company identity, currentness or verified customer outcomes.',
    limitations: 'Article content, authorship and publication metadata are publisher assertions. Independent reporting is not established.',
    sourceId: source.sourceId, originalContentHash: source.contentHash, requestedUrl: locator,
    finalUrl: source.finalUrl ?? locator, retrievedAt: source.sourceCapture?.capturedAt,
  }, source)
}

export const assertPublicResearchSourcePairs = (sources, registry) => {
  for (const [left, right] of [[sources, registry], [registry, sources]]) {
    for (const source of left) {
      if (!Object.hasOwn(source, 'publicResearchProvenance')) continue
      const value = projectPublicResearchSource(source)
      const matches = right.filter(row => row.sourceId === source.sourceId)
      if (matches.length !== 1
        || JSON.stringify(value) !== JSON.stringify(projectPublicResearchSource(matches[0]))) fail()
    }
  }
}


// Identity comes from the approved immutable request, not repository ownership inference.
export const buildNativeGithubSource = (source, value) => {
  const identity = githubCaptureSchema.parse(value)
  return validatePublicResearchSource({ ...identity, contractVersion: 'public-research-source.v3',
    mode: 'LIVE_PUBLIC_API', provider: 'GITHUB_CONTENTS', category: 'GITHUB',
    metadataMethod: 'GITHUB_CONTENTS_RENDERED_HTML', apiVersion: GITHUB_API_VERSION,
    canonicalUrl: githubCaptureCanonicalUrl(identity), publishedAt: null, currentness: 'PINNED_REVISION_NOT_LATEST_STATUS',
    sourceId: source.sourceId, originalContentHash: source.contentHash, requestedUrl: source.sourceRef ?? source.url,
    finalUrl: source.finalUrl ?? source.sourceRef ?? source.url, retrievedAt: source.sourceCapture?.capturedAt,
    permittedInterpretation: 'Attribute recorded repository documentation to the nominated repository at this requested revision.',
    prohibitedInterpretation: 'No company identity, repository ownership, adoption, security, customer outcome or latest-state verification.',
    limitations: 'Captured GitHub API HTML rendering, not raw Markdown file bytes or independent Git-object verification. No linked resources were fetched. Publication time is not recorded.',
  }, source)
}

// Read only the exact captured publication. Nominated scope quotes are not a
// claim that every table or metric uses the same period or statistical status.
export const buildNativeIndustrySource = (source, html, captureText, value) => {
  const identity = industryCaptureSchema.parse(value)
  if (typeof html !== 'string' || Buffer.byteLength(html) > 320000 || typeof captureText !== 'string'
    || sourceEvidenceHash(html) !== source?.contentHash
    || sourceEvidenceHash(captureText) !== source.sourceCapture?.captureTextHash) fail()
  const names = ['og:title', 'og:url', 'govuk:format', 'govuk:schema-name',
    'govuk:primary-publishing-organisation', 'govuk:first-published-at', 'govuk:content-id']
  const metadata = new Map(), canonical = [], pending = [parse(html)]
  while (pending.length) {
    const node = pending.pop(), attrs = Object.fromEntries((node.attrs || []).map(attr => [attr.name, attr.value]))
    const name = attrs.name || attrs.property
    if (node.tagName === 'meta' && names.includes(name)) {
      if (metadata.has(name) || typeof attrs.content !== 'string' || !attrs.content.trim()) fail()
      metadata.set(name, attrs.content)
    }
    if (node.tagName === 'link' && attrs.rel?.split(/\s+/).includes('canonical')) canonical.push(attrs.href)
    if (node.childNodes) pending.push(...node.childNodes)
  }
  const normalized = captureText.replace(/\s+/g, ' ').trim()
  if (metadata.size !== names.length || canonical.length !== 1 || canonical[0] !== identity.reportUrl
    || metadata.get('og:url') !== identity.reportUrl || (source.sourceRef ?? source.url) !== identity.reportUrl
    || metadata.get('govuk:format') !== 'html_publication' || metadata.get('govuk:schema-name') !== 'html_publication'
    || ![identity.reportingPeriodQuote, identity.reportCaveatQuote].every(quote => normalized.includes(quote))) fail()
  return validatePublicResearchSource({
    contractVersion: 'public-research-source.v4', mode: 'LIVE_PUBLIC_WEB', provider: 'PUBLIC_HTTPS', category: 'INDUSTRY',
    metadataMethod: 'GOVUK_HTML_PUBLICATION_METADATA', title: metadata.get('og:title'),
    publisher: metadata.get('govuk:primary-publishing-organisation'), publishedAt: metadata.get('govuk:first-published-at'),
    publicationContentId: metadata.get('govuk:content-id'), canonicalUrl: canonical[0],
    reportingPeriodQuote: identity.reportingPeriodQuote, reportCaveatQuote: identity.reportCaveatQuote,
    scopeMethod: 'NOMINATED_QUOTES_MATCHED_CAPTURE_TEXT', currentness: 'PUBLISHER_ASSERTED_NOT_INDEPENDENTLY_VERIFIED',
    permittedInterpretation: 'Attribute the captured industry and market context to this publication and its recorded publisher.',
    prohibitedInterpretation: 'No company identity, ownership, customer outcome, latest-state or independently verified statistical conclusion.',
    limitations: 'Publication metadata and statistical statements are publisher assertions. The nominated period and caveat quotes occur in captured text; they do not apply every metric to one period. Read tables, footnotes and uncertainty in context. No linked resources were fetched.',
    sourceId: source.sourceId, originalContentHash: source.contentHash, requestedUrl: identity.reportUrl,
    finalUrl: source.finalUrl ?? identity.reportUrl, retrievedAt: source.sourceCapture?.capturedAt,
  }, source)
}
