import { jest, test, expect, afterEach } from '@jest/globals'
import { createHash } from 'node:crypto'
import { buildWebsiteDiscoveryEvidenceFromDecodedHtml, acquireWebsiteDiscoveryEvidence,
  buildDiscoverySourceRegistry, normalizeDiscoveryEvidenceObjects } from '../services/discoveryIntelligenceService.js'
import { projectPublicResearchSource, assertPublicResearchSourcePairs } from '../services/publicResearchSourceContract.js'
import { sourceMaterialFingerprint } from '../services/sourceVerificationContext.js'
import { createRuntimeStateLegacySourceRowSet } from '../services/runtimeStateLegacyMapper.js'
import Source from '../models/RuntimeEvidenceSource.js'
import { coverageSources, researchSourceFor } from './fixtures/publicResearchCoverageFixture.js'

const at = '2026-11-23T00:00:00.000Z'
const build = (row = coverageSources[0], researchSource = researchSourceFor(row)) =>
  buildWebsiteDiscoveryEvidenceFromDecodedHtml({ html: row.html, normalizedUrl: row.url, finalUrl: row.url,
    acquisitionProfile: 'STANDARD', acquiredAt: at, recordSourceCapture: true, researchSource })
const clone = value => structuredClone(value)
const originalFetch = globalThis.fetch, originalDns = globalThis.__STORYLINEOS_DISCOVERY_DNS_LOOKUP__
afterEach(() => { globalThis.fetch = originalFetch; globalThis.__STORYLINEOS_DISCOVERY_DNS_LOOKUP__ = originalDns })

test('four distinct synthetic original sources keep exact support, category and unknown publication date', () => {
  const products = coverageSources.map(row => build(row))
  expect(new Set(products.map(p => p.source.sourceId)).size).toBe(4)
  expect(new Set(products.map(p => p.source.contentHash)).size).toBe(4)
  for (const [index, product] of products.entries()) {
    const metadata = product.source.publicResearchProvenance
    expect(metadata).toMatchObject({ category: coverageSources[index].category,
      mode: 'PROVIDER_FREE_FIXTURE', provider: 'SELF_AUTHORED_FIXTURE', publishedAt: null,
      requestedUrl: coverageSources[index].url, finalUrl: coverageSources[index].url, retrievedAt: at })
    expect(product.sourceRegistryEntry.publicResearchProvenance).toEqual(metadata)
    expect(product.evidenceObjects.length).toBeGreaterThan(0)
    expect(product.evidenceObjects.every(row => row.reviewStatus === 'PENDING' && row.evidenceSupport
      && row.evidenceSupport.originalContentHash === product.source.contentHash)).toBe(true)
    expect(metadata.prohibitedInterpretation).toMatch(/Do not infer/)
  }
})

test.each(['sourceId', 'originalContentHash', 'requestedUrl', 'retrievedAt'])('refuses mismatched %s at source readback', key => {
  const source = clone(build().source)
  const values = { sourceId: 'other-source', originalContentHash: 'sha256:' + 'f'.repeat(64),
    requestedUrl: 'https://other.example/', retrievedAt: '2026-11-22T00:00:00.000Z' }
  source.publicResearchProvenance[key] = values[key]
  expect(() => projectPublicResearchSource(source)).toThrow(expect.objectContaining({ code: 'PUBLIC_RESEARCH_SOURCE_INVALID' }))
})

test('rejects tampered final locator when native source has no standalone finalUrl', () => {
  const source = clone(build().source)
  delete source.finalUrl
  source.publicResearchProvenance.finalUrl = 'https://coverage.example/other'
  expect(() => projectPublicResearchSource(source)).toThrow()
})

test.each(['requestedUrl', 'finalUrl'])('malformed %s returns the owned provenance conflict', key => {
  for (const value of ['not a url', 'https://[', '', null, {}]) {
    const source = clone(build().source)
    source.publicResearchProvenance[key] = value
    expect(() => projectPublicResearchSource(source)).toThrow(expect.objectContaining({
      code: 'PUBLIC_RESEARCH_SOURCE_INVALID', status: 409,
    }))
  }
})

test.each([null, {}, { contractVersion: 'public-research-source.v2' }])('rejects present malformed envelope %j', value => {
  const source = clone(build().source)
  source.publicResearchProvenance = value
  expect(() => projectPublicResearchSource(source)).toThrow()
})

test('rejects unknown envelope fields and a changed capture hash', () => {
  const source = clone(build().source)
  source.publicResearchProvenance.extra = 'unimplemented meaning'
  expect(() => projectPublicResearchSource(source)).toThrow()
  delete source.publicResearchProvenance.extra
  source.sourceCapture.originalContentHash = 'sha256:' + 'f'.repeat(64)
  expect(() => projectPublicResearchSource(source)).toThrow()
})

test.each(['LIVE', 'OFFLINE', null])('cannot enable a live source by supplying mode %s', mode => {
  expect(() => build(coverageSources[0], { ...researchSourceFor(coverageSources[0]), mode })).toThrow()
})
test.each(['LINKEDIN', 'REGISTRY', 'SOCIAL'])('does not silently implement category %s', category => {
  expect(() => build(coverageSources[0], { ...researchSourceFor(coverageSources[0]), category })).toThrow()
})

test.each(['missing', 'different', 'duplicate'])('refuses %s source/registry envelope pairs', kind => {
  const product = build(), registry = [clone(product.sourceRegistryEntry)]
  if (kind === 'missing') delete registry[0].publicResearchProvenance
  if (kind === 'different') registry[0].publicResearchProvenance.publisher = 'Different fixture publisher'
  if (kind === 'duplicate') registry.push(clone(registry[0]))
  expect(() => assertPublicResearchSourcePairs([product.source], registry)).toThrow()
  expect(() => buildDiscoverySourceRegistry({ sources: [product.source], sourceRegistry: registry,
    evidenceObjects: product.evidenceObjects })).toThrow()
})

test('metadata survives normalization, canonical mapping and native model validation', () => {
  const products = coverageSources.map(row => build(row)), sources = products.map(p => p.source)
  const evidenceObjects = normalizeDiscoveryEvidenceObjects({ sources, evidenceObjects: products.flatMap(p => p.evidenceObjects) })
  const sourceRegistry = buildDiscoverySourceRegistry({ sources,
    sourceRegistry: products.map(p => p.sourceRegistryEntry), evidenceObjects })
  const mapped = createRuntimeStateLegacySourceRowSet({
    legacyInput: { rawBsonBytes: 16384, sections: {}, evidencePack: { sourceRegistry, evidenceObjects,
      lineage: { sources } }, intelligenceGraph: { graphVersion: 'fixture', nodes: [], edges: [] } },
    scope: { runtimeInstanceId: '64b7f7a4e1e5f8320c000001', runtimeInstanceKey: 'coverage-source-fixture',
      customerId: '64b7f7a4e1e5f8320c000002', tenantId: '64b7f7a4e1e5f8320c000003' },
    stateVersion: 'rsv2:123e4567-e89b-42d3-a456-426614174000',
    migrationReceiptId: '64b7f7a4e1e5f8320c000004', migrationTimestamp: at,
  })
  for (const row of mapped.rows.evidenceSources) {
    expect(new Source(row).validateSync()).toBeUndefined()
    expect(row.publicResearchProvenance).toEqual(sourceRegistry.find(p => p.sourceId === row.sourceId).publicResearchProvenance)
  }
})

test('omitted metadata keeps the legacy result and fingerprint unchanged; present metadata binds its meaning', () => {
  const row = coverageSources[0]
  const args = { html: row.html, normalizedUrl: row.url, finalUrl: row.url, acquisitionProfile: 'STANDARD',
    acquiredAt: at, recordSourceCapture: true }
  const legacy = buildWebsiteDiscoveryEvidenceFromDecodedHtml(args)
  expect(buildWebsiteDiscoveryEvidenceFromDecodedHtml({ ...args, researchSource: undefined })).toEqual(legacy)
  expect(projectPublicResearchSource(legacy.source)).toEqual({})
  const product = build(), changed = clone(product.source)
  changed.publicResearchProvenance.publisher = 'Another self-authored attribution'
  expect(sourceMaterialFingerprint(changed)).not.toBe(sourceMaterialFingerprint(product.source))
})

test('invalid source mode is rejected before DNS or transport', async () => {
  globalThis.fetch = jest.fn(); globalThis.__STORYLINEOS_DISCOVERY_DNS_LOOKUP__ = jest.fn()
  await expect(acquireWebsiteDiscoveryEvidence({ websiteUrl: coverageSources[0].url, recordSourceCapture: true,
    researchSource: { ...researchSourceFor(coverageSources[0]), mode: 'LIVE' } })).rejects.toThrow()
  expect(globalThis.fetch).not.toHaveBeenCalled()
  expect(globalThis.__STORYLINEOS_DISCOVERY_DNS_LOOKUP__).not.toHaveBeenCalled()
})

test('a unique short heading/body retains exact support before source provenance is attached', () => {
  const row = { ...coverageSources[0], html: '<html><h1>Synthetic company</h1><p>The self-authored company fixture describes workflow monitoring services for a controlled research check.</p></html>' }
  const value = build(row)
  const capture = '  Synthetic company  The self-authored company fixture describes workflow monitoring services for a controlled research check.  '
  expect(value.evidenceObjects.length).toBeGreaterThan(0)
  for (const item of value.evidenceObjects) {
    const support = item.evidenceSupport
    expect(capture.slice(support.start, support.end)).toBe(support.exactExcerpt)
    expect(support.excerptHash).toBe('sha256:' + createHash('sha256').update(support.exactExcerpt).digest('hex'))
  }
})

test('refuses genuinely ambiguous repeated body text instead of inventing a support span', () => {
  const repeated = 'The self-authored company fixture describes workflow monitoring services for a controlled research check.'
  const row = { ...coverageSources[0], html: '<p>' + repeated + '</p><p>' + repeated + '</p>' }
  expect(() => build(row)).toThrow('Public-source provenance requires exact support for every candidate.')
})

test('source fixture redirects are refused without a follow-up fetch', async () => {
  globalThis.__STORYLINEOS_DISCOVERY_DNS_LOOKUP__ = jest.fn(async () => [{ address: '93.184.216.34', family: 4 }])
  globalThis.fetch = jest.fn(async () => new Response('', { status: 302, headers: { location: '/about' } }))
  await expect(acquireWebsiteDiscoveryEvidence({ websiteUrl: coverageSources[0].url, recordSourceCapture: true,
    researchSource: researchSourceFor(coverageSources[0]) })).rejects.toThrow(/redirect limit/)
  expect(globalThis.fetch).toHaveBeenCalledTimes(1)
})

test('refuses a differing response URL even when transport reports HTTP 200', async () => {
  globalThis.__STORYLINEOS_DISCOVERY_DNS_LOOKUP__ = jest.fn(async () => [{ address: '93.184.216.34', family: 4 }])
  globalThis.fetch = jest.fn(async () => {
    const response = new Response(coverageSources[0].html, { headers: { 'content-type': 'text/html' } })
    Object.defineProperty(response, 'url', { value: 'https://coverage.example/about' })
    return response
  })
  await expect(acquireWebsiteDiscoveryEvidence({ websiteUrl: coverageSources[0].url, recordSourceCapture: true,
    researchSource: researchSourceFor(coverageSources[0]) })).rejects.toThrow('Public-source fixtures must not redirect.')
  expect(globalThis.fetch).toHaveBeenCalledTimes(1)
})



// Native metadata samples exist only inside this unit suite.
const newsMetadata = () => ({ '@context': 'https://schema.org', '@type': 'NewsArticle',
  mainEntityOfPage: { '@id': 'https://unit.example/news' }, name: 'Unit article', publisher: { '@type': 'Organization', name: 'Unit publisher' },
  author: { '@type': 'Organization', name: 'Unit author' }, datePublished: '2026-11-18T09:00:07+00:00' })
const newsHtml = metadata => '<title>Unit article</title><meta name="description" content="A unit article describing a published announcement for review."><body><p>A unit article has readable material supporting its source assertion.</p><script type="application/ld+json">'
  + JSON.stringify(metadata) + '</script></body>'
const buildNews = (html = newsHtml(newsMetadata())) => buildWebsiteDiscoveryEvidenceFromDecodedHtml({
  html, normalizedUrl: 'https://unit.example/news', finalUrl: 'https://unit.example/news', acquisitionProfile: 'STANDARD',
  acquiredAt: at, recordSourceCapture: true, nativeNewsCapture: true })
test('native article provenance comes from captured metadata and survives both source projections', () => {
  const material = buildNews(), provenance = projectPublicResearchSource(material.source).publicResearchProvenance
  expect(provenance).toMatchObject({ contractVersion: 'public-research-source.v2', mode: 'LIVE_PUBLIC_WEB', category: 'NEWS',
    publisher: 'Unit publisher', author: 'Unit author', publishedAt: '2026-11-18T09:00:07+00:00',
    currentness: 'PUBLISHER_ASSERTED_NOT_INDEPENDENTLY_VERIFIED' })
  expect(material.sourceRegistryEntry.publicResearchProvenance).toEqual(provenance)
  expect(() => assertPublicResearchSourcePairs([material.source], [material.sourceRegistryEntry])).not.toThrow()
  expect(material.evidenceObjects.every(item => item.reviewStatus === 'PENDING' && item.evidenceSupport.originalContentHash === provenance.originalContentHash)).toBe(true)
})
test('missing article author and publication time stay explicit unknowns', () => {
  const metadata = newsMetadata(); delete metadata.author; delete metadata.datePublished
  expect(buildNews(newsHtml(metadata)).source.publicResearchProvenance).toMatchObject({ author: null, publishedAt: null })
})
test.each(['missing', 'malformed', 'duplicate', 'foreign identity', 'publisher', 'date', 'oversize', 'fixture mixed'])(
  'refuses unsupported News metadata: %s', kind => {
    const metadata = newsMetadata()
    if (kind === 'foreign identity') metadata.mainEntityOfPage['@id'] = 'https://elsewhere.example/news'
    if (kind === 'publisher') delete metadata.publisher
    if (kind === 'date') metadata.datePublished = 'not recorded as a date'
    let html = newsHtml(metadata)
    if (kind === 'missing') html = '<title>No article metadata</title><p>A readable unit article lacks publisher metadata.</p>'
    if (kind === 'malformed') html = html.replace(JSON.stringify(metadata), '{')
    if (kind === 'duplicate') html += '<script type="application/ld+json">' + JSON.stringify(metadata) + '</script>'
    if (kind === 'oversize') html += ' '.repeat(320001)
    if (kind === 'fixture mixed') {
      expect(() => buildWebsiteDiscoveryEvidenceFromDecodedHtml({ html, normalizedUrl: 'https://unit.example/news',
        finalUrl: 'https://unit.example/news', acquiredAt: at, recordSourceCapture: true, nativeNewsCapture: true,
        researchSource: researchSourceFor(coverageSources[0]) })).toThrow()
    } else expect(() => buildNews(html)).toThrow()
  })
test.each(['sourceId', 'originalContentHash', 'requestedUrl', 'retrievedAt'])('native provenance rejects changed binding %s', key => {
  const source = buildNews().source
  source.publicResearchProvenance[key] = key === 'originalContentHash' ? 'sha256:' + 'f'.repeat(64) : 'changed'
  expect(() => projectPublicResearchSource(source)).toThrow()
})
