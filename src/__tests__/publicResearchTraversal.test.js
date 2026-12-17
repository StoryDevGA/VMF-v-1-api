import { afterEach, expect, jest, test } from '@jest/globals'
import { acquirePublicResearchFixturePages, extractPublicResearchPageLinks } from '../services/publicResearchTraversalService.js'
import { acquireWebsiteDiscoveryEvidence, readAcquiredWebsiteOriginal, ordinaryWebsiteCaptureText } from '../services/discoveryIntelligenceService.js'
import { coverageSources, researchSourceFor } from './fixtures/publicResearchCoverageFixture.js'

const home = coverageSources[0], about = coverageSources[1], third = 'https://coverage.example/team'
const originalFetch = globalThis.fetch, originalDns = globalThis.__STORYLINEOS_DISCOVERY_DNS_LOOKUP__
afterEach(() => {
  globalThis.fetch = originalFetch
  globalThis.__STORYLINEOS_DISCOVERY_DNS_LOOKUP__ = originalDns
  jest.restoreAllMocks()
})
const options = patch => ({ mode: 'PROVIDER_FREE_FIXTURE', startingUrl: home.url,
  approvedUrls: [home.url, about.url, third], researchSource: researchSourceFor(home), acquisitionProfile: 'STANDARD',
  limits: { maxPages: 3, maxDepth: 2, maxLinks: 100, maxPageBytes: 320000, maxTotalBytes: 960000,
    maxRequestMs: 6000, maxElapsedMs: 18000 }, ...patch })
const transport = (pages = {}, handler) => {
  const map = new Map([[home.url, home.html], [about.url, about.html], [third, about.html], ...Object.entries(pages)])
  globalThis.fetch = jest.fn(async (url, init) => {
    if (!map.has(url)) throw new Error('UNEXPECTED_FIXTURE_DESTINATION')
    if (handler) return handler(url, init, map.get(url))
    return new Response(map.get(url), { headers: { 'content-type': 'text/html' } })
  })
  globalThis.__STORYLINEOS_DISCOVERY_DNS_LOOKUP__ = jest.fn(async hostname => {
    if (hostname !== 'coverage.example') throw new Error('UNEXPECTED_FIXTURE_DNS')
    return [{ address: '93.184.216.34', family: 4 }]
  })
  return globalThis.fetch
}
const markup = links => home.html.replace('<a href="/about">About this fixture</a>', links)

const singlePage = lifecycle => options({ approvedUrls: [home.url],
  limits: { ...options().limits, maxPages: 1, maxDepth: 0 }, lifecycle })

test('one approved page keeps its exact original and ignores embedded destinations', async () => {
  const fetch = transport()
  const result = await acquirePublicResearchFixturePages(singlePage())
  expect(fetch.mock.calls.map(([url]) => url)).toEqual([home.url])
  expect(fetch.mock.calls[0][1].redirect).toBe('manual')
  expect(result.materials).toHaveLength(1)
  const [material] = result.materials
  const original = readAcquiredWebsiteOriginal(material)
  expect(original.bytes).toEqual(Buffer.from(home.html))
  expect(original.binding.sourceId).toBe(material.source.sourceId)
  expect(() => readAcquiredWebsiteOriginal(structuredClone(material))).toThrow()
})

test.each([301, 302, 303, 307, 308, 'lost response'])(
  'single-page acquisition stops after %s without another dispatch', async status => {
    const fetch = transport({}, () => {
      if (status === 'lost response') throw new Error('connection lost after dispatch')
      return new Response(null, { status, headers: { location: about.url } })
    })
    const result = await acquirePublicResearchFixturePages(singlePage())
    expect(fetch.mock.calls.map(([url]) => url)).toEqual([home.url])
    expect(result.outcome).toBe('UNAVAILABLE')
    expect(result.byteUsageComplete).toBe(false)
    expect(result.materials).toHaveLength(0)
  })

test('competing starts respect a rejected reservation before transport even when completion is uncertain', async () => {
  // A simulated reservation owner checks callback ordering only. Database atomicity requires separate proof.
  const fetch = transport()
  const lifecycle = {
    reserve: jest.fn().mockRejectedValue(new Error('already claimed')).mockResolvedValueOnce(undefined),
    capture: jest.fn(acquireWebsiteDiscoveryEvidence),
    complete: jest.fn().mockRejectedValue(new Error('receipt uncertain')),
  }
  const start = () => acquirePublicResearchFixturePages(singlePage(lifecycle))
  const [first, second] = await Promise.allSettled([start(), start()])
  expect(first.reason?.message).toBe('receipt uncertain')
  expect(second.reason?.message).toBe('already claimed')
  await expect(start()).rejects.toThrow('already claimed')
  expect(lifecycle.capture).toHaveBeenCalledTimes(1)
  expect(lifecycle.complete).toHaveBeenCalledTimes(1)
  expect(fetch.mock.calls.map(([url]) => url)).toEqual([home.url])
})

test('follows the homepage anchor to a distinct original in breadth-first order without cloning retained material', async () => {
  const fetch = transport({ [home.url]: markup('<a href="/about">About</a><a href="/team">Team</a>'),
    [about.url]: about.html.replace('</html>', '<a href="/">Home</a></html>') })
  const result = await acquirePublicResearchFixturePages(options())
  expect(result.outcome).toBe('COMPLETE')
  expect(fetch.mock.calls.map(row => row[0])).toEqual([home.url, about.url, third])
  expect(new Set(result.materials.map(row => row.source.sourceId)).size).toBe(3)
  expect(result.links.map(row => row.outcome)).toEqual(['SUCCEEDED', 'SUCCEEDED', 'DUPLICATE'])
  expect(result.pages.map(row => row.depth)).toEqual([0, 1, 1])
  expect(result.materials.flatMap(row => row.evidenceObjects).every(row => row.reviewStatus === 'PENDING')).toBe(true)
  expect(readAcquiredWebsiteOriginal(result.materials[1]).bytes.equals(Buffer.from(about.html.replace('</html>', '<a href="/">Home</a></html>')))).toBe(true)
})

test('resolves relative paths, dot segments and fragments and visits a URL only once', async () => {
  const fetch = transport({ [home.url]: markup('<a href="./x/../about#one">About</a><A HREF=/about#two>About</A>') })
  const result = await acquirePublicResearchFixturePages(options())
  expect(fetch).toHaveBeenCalledTimes(2)
  expect(result.links.map(row => row.outcome)).toEqual(['SUCCEEDED', 'DUPLICATE'])
})

const complexMarkup = '<script>"<a href=/team>Fake</a>"</script><!-- <a href=/team>Fake</a> -->'
  + '<template><a href=/team>Fake</a></template><svg><a href=/team>Fake</a></svg><a href="/&#97;bout">About</a>'
test('parser decodes entities and ignores script, comment, template and foreign anchors', () => {
  expect(extractPublicResearchPageLinks(complexMarkup, 10)).toEqual({ hrefs: ['/about'], base: false, truncated: false })
})

test('unit fixture combined markup retains exact support and follows only its real About anchor', async () => {
  const fetch = transport({ [home.url]: markup(complexMarkup) })
  const result = await acquirePublicResearchFixturePages(options())
  expect(result.outcome).toBe('COMPLETE')
  expect(fetch.mock.calls.map(([url]) => url)).toEqual([home.url, about.url])
  expect(result.links).toEqual([{ fromUrl: home.url, depth: 1, outcome: 'SUCCEEDED', url: about.url }])
  expect(new Set(result.materials.map(material => material.source.sourceId)).size).toBe(2)
  for (const material of result.materials) {
    const text = ordinaryWebsiteCaptureText(readAcquiredWebsiteOriginal(material).bytes.toString('utf8'))
    for (const evidence of material.evidenceObjects) {
      const support = evidence.evidenceSupport
      expect(support).toBeDefined()
      expect(text.slice(support.start, support.end)).toBe(support.exactExcerpt)
      expect(support.originalContentHash).toBe(material.source.sourceCapture.originalContentHash)
      expect(support.captureTextHash).toBe(material.source.sourceCapture.captureTextHash)
    }
  }
})

test('an entity-encoded HTML anchor reaches the second original through real capture', async () => {
  const fetch = transport({ [home.url]: markup('<a href="/&#97;bout">About</a>') })
  const result = await acquirePublicResearchFixturePages(options())
  expect(fetch.mock.calls.map(row => row[0])).toEqual([home.url, about.url])
  expect(result.links).toHaveLength(1)
})

test.each(['https://evil.example/', 'https://sub.coverage.example/about', 'http://coverage.example/about',
  'https://user:secret@coverage.example/about', '/about?token=secret', 'javascript:alert(1)', 'https://127.0.0.1/', '/not-approved'])('does not fetch an unapproved or unsafe anchor %s or echo its secret text', async href => {
  const fetch = transport({ [home.url]: markup(`<a href="${href}">Link</a>`) })
  const result = await acquirePublicResearchFixturePages(options())
  expect(fetch).toHaveBeenCalledTimes(1)
  expect(result.links).toEqual([{ fromUrl: home.url, depth: 1, outcome: 'TARGET_UNAPPROVED' }])
  expect(JSON.stringify(result.links)).not.toContain('secret')
})

test.each([{ mode: 'LIVE' }, { approvedUrls: [home.url, 'https://evil.example/'] },
  { approvedUrls: [home.url, home.url] }, { startingUrl: 'https://127.0.0.1/' },
  { acquisitionProfile: 'STRATEGIC' }, { acquisitionIdentity: { runId: 'invalid', attemptId: 'invalid', inputIndex: 0 } },
  { acquisitionIdentity: { runId: '11111111-1111-4111-8111-111111111111',
    attemptId: '22222222-2222-4222-8222-222222222222', inputIndex: 8 } },
  { acquisitionIdentity: { runId: '11111111-1111-7111-8111-111111111111',
    attemptId: '22222222-2222-4222-8222-222222222222', inputIndex: 0 } },
  { unexpected: true }])('rejects invalid options before any DNS or fetch: %j', async patch => {
  const fetch = transport()
  await expect(acquirePublicResearchFixturePages(options(patch))).rejects.toThrow()
  expect(fetch).not.toHaveBeenCalled()
  expect(globalThis.__STORYLINEOS_DISCOVERY_DNS_LOOKUP__).not.toHaveBeenCalled()
})

test.each([['maxPages', 1, 'PAGE_LIMIT'], ['maxDepth', 0, 'DEPTH_LIMIT'], ['maxLinks', 1, 'LINK_LIMIT']])('reports the %s bound without fetching more pages', async (key, value, reason) => {
  const fetch = transport({ [home.url]: markup('<a href=/about>About</a><a href=/team>Team</a>') })
  const input = options(); input.limits[key] = value
  const result = await acquirePublicResearchFixturePages(input)
  expect(result.outcome).toBe('PARTIAL'); expect(result.reasons).toContain(reason)
  expect(fetch).toHaveBeenCalledTimes(key === 'maxLinks' ? 2 : 1)
  expect(result.links.length).toBeLessThanOrEqual(input.limits.maxLinks)
})

test('a base href makes traversal explicitly unsupported and does not follow any anchors', async () => {
  const fetch = transport({ [home.url]: markup('<base href=https://evil.example/><a href=/about>About</a>') })
  const result = await acquirePublicResearchFixturePages(options())
  expect(result.outcome).toBe('PARTIAL'); expect(result.reasons).toContain('UNSUPPORTED_BASE')
  expect(result.materials).toHaveLength(1); expect(fetch).toHaveBeenCalledTimes(1)
})

test('a measured failed page is not retried and does not prevent a bounded sibling capture', async () => {
  const fetch = transport({ [home.url]: markup('<a href=/about>About</a><a href=/team>Team</a>') }, (url, _init, html) =>
    new Response(html, { status: url === about.url ? 503 : 200, headers: { 'content-type': 'text/html' } }))
  const result = await acquirePublicResearchFixturePages(options())
  expect(result.outcome).toBe('PARTIAL'); expect(result.pages.map(row => row.outcome)).toEqual(['SUCCEEDED', 'FAILED', 'SUCCEEDED'])
  expect(fetch.mock.calls.map(row => row[0])).toEqual([home.url, about.url, third])
  expect(result.pages[1].bytesRead).toBe(Buffer.byteLength(about.html))
})

test('redirect refusal stops safely when byte usage is unknown and never follows its location', async () => {
  const fetch = transport({}, () => new Response(null, { status: 302, headers: { location: about.url } }))
  const result = await acquirePublicResearchFixturePages(options())
  expect(result.outcome).toBe('UNAVAILABLE'); expect(result.reasons).toContain('BYTE_USAGE_UNKNOWN')
  expect(result.byteUsageComplete).toBe(false); expect(result.pages[0].bytesRead).toBeNull()
  expect(fetch).toHaveBeenCalledTimes(1)
})

test('private DNS results refuse before fetch and preserve an unavailable outcome', async () => {
  const fetch = transport()
  globalThis.__STORYLINEOS_DISCOVERY_DNS_LOOKUP__ = jest.fn(async () => [{ address: '127.0.0.1', family: 4 }])
  const result = await acquirePublicResearchFixturePages(options())
  expect(result.outcome).toBe('UNAVAILABLE'); expect(fetch).not.toHaveBeenCalled()
})

test.each(['maxPageBytes', 'maxTotalBytes'])('accounts oversized response bytes and does not redispatch: %s', async key => {
  const fetch = transport(), input = options(); input.limits[key] = 20
  const result = await acquirePublicResearchFixturePages(input)
  expect(result.outcome).toBe('UNAVAILABLE'); expect(result.reasons).toContain('BYTE_LIMIT')
  expect(result.bytesRead).toBeGreaterThan(20); expect(result.materials).toHaveLength(0)
  expect(fetch).toHaveBeenCalledTimes(1)
})

test('cooperative cancellation before acquisition sends nothing', async () => {
  const fetch = transport(), controller = new AbortController(); controller.abort()
  const result = await acquirePublicResearchFixturePages(options({ signal: controller.signal }))
  expect(result.outcome).toBe('INTERRUPTED'); expect(result.pages).toHaveLength(0); expect(fetch).not.toHaveBeenCalled()
})

test('cooperative cancellation preserves a completed page and starts no next page', async () => {
  const controller = new AbortController(), fetch = transport({}, (_url, _init, html) => {
    controller.abort(); return new Response(html, { headers: { 'content-type': 'text/html' } })
  })
  const result = await acquirePublicResearchFixturePages(options({ signal: controller.signal }))
  expect(result.outcome).toBe('INTERRUPTED'); expect(result.materials).toHaveLength(1)
  expect(result.pages[0].outcome).toBe('SUCCEEDED'); expect(fetch).toHaveBeenCalledTimes(1)
})

test('a bounded timed-out request is not automatically retried', async () => {
  const fetch = transport({}, () => new Promise(() => {})), input = options()
  input.limits.maxRequestMs = 5; input.limits.maxElapsedMs = 20
  const result = await acquirePublicResearchFixturePages(input)
  expect(result.outcome).toBe('UNAVAILABLE'); expect(result.reasons).toContain('BYTE_USAGE_UNKNOWN')
  expect(fetch).toHaveBeenCalledTimes(1)
})

test('all sequential input identities are bound within the existing zero-to-nine capture range', async () => {
  transport({ [home.url]: markup('<a href=/about>About</a><a href=/team>Team</a>') })
  const result = await acquirePublicResearchFixturePages(options({ acquisitionIdentity: {
    runId: '11111111-1111-4111-8111-111111111111', attemptId: '22222222-2222-4222-8222-222222222222', inputIndex: 7 } }))
  expect(result.outcome).toBe('COMPLETE')
  expect(result.materials.map(row => row.source.sourceCapture.captureReceipt.inputIndex)).toEqual([7, 8, 9])
})

test('a measured partial HTTP response produces no original but allows an approved sibling', async () => {
  const fetch = transport({ [home.url]: markup('<a href=/about>About</a><a href=/team>Team</a>') }, (url, _init, html) =>
    new Response(html, { status: url === about.url ? 206 : 200, headers: { 'content-type': 'text/html' } }))
  const result = await acquirePublicResearchFixturePages(options())
  expect(result.pages.map(row => row.outcome)).toEqual(['SUCCEEDED', 'FAILED', 'SUCCEEDED'])
  expect(result.materials.map(row => row.source.url)).toEqual([home.url, third])
  expect(fetch).toHaveBeenCalledTimes(3)
})

test('remaining total bytes bound a second page and prevent a third dispatch', async () => {
  const html = markup('<a href=/about>About</a><a href=/team>Team</a>'), fetch = transport({ [home.url]: html })
  const input = options(); input.limits.maxTotalBytes = Buffer.byteLength(html) + 20
  const result = await acquirePublicResearchFixturePages(input)
  expect(result.materials).toHaveLength(1); expect(result.reasons).toContain('BYTE_LIMIT')
  expect(result.pages[1].outcome).toBe('FAILED'); expect(fetch.mock.calls.map(row => row[0])).toEqual([home.url, about.url])
})

test('an exhausted run deadline refuses before the first dispatch', async () => {
  const fetch = transport()
  jest.spyOn(performance, 'now').mockReturnValueOnce(0).mockReturnValue(18001)
  const result = await acquirePublicResearchFixturePages(options())
  expect(result.outcome).toBe('UNAVAILABLE'); expect(result.reasons).toEqual(['TIME_LIMIT'])
  expect(fetch).not.toHaveBeenCalled()
})

test('deadline exhaustion between loop check and dispatch does not create a failed undispatched page', async () => {
  const fetch = transport()
  jest.spyOn(performance, 'now').mockReturnValueOnce(0).mockReturnValueOnce(0).mockReturnValue(18000)
  const result = await acquirePublicResearchFixturePages(options())
  expect(result.reasons).toEqual(['TIME_LIMIT'])
  expect(result.pages).toEqual([]); expect(result.byteUsageComplete).toBe(true)
  expect(fetch).not.toHaveBeenCalled(); expect(globalThis.__STORYLINEOS_DISCOVERY_DNS_LOOKUP__).not.toHaveBeenCalled()
})

test.each([{ sizes: [320001] }, { sizes: [80000, 240001] }])('oversized retained chunks $sizes charge actual bytes and block later siblings', async ({ sizes }) => {
  const html = markup('<a href=/about>About</a><a href=/team>Team</a>')
  const fetch = transport({ [home.url]: html }, (url, _init, body) => {
    const content = url === about.url ? new ReadableStream({ start(controller) {
      for (const size of sizes) controller.enqueue(new Uint8Array(size).fill(65))
      controller.close()
    } }) : body
    return new Response(content, { headers: { 'content-type': 'text/html' } })
  })
  const input = options(); input.limits.maxTotalBytes = 320000
  const result = await acquirePublicResearchFixturePages(input)
  expect(fetch.mock.calls.map(row => row[0])).toEqual([home.url, about.url])
  expect(result.pages[1]).toMatchObject({ outcome: 'FAILED', bytesRead: 320001, reason: 'BYTE_LIMIT' })
  expect(result.bytesRead).toBe(Buffer.byteLength(html) + 320001)
  expect(result.byteUsageComplete).toBe(true); expect(result.materials).toHaveLength(1)
  expect(result.links.find(row => row.url === third).outcome).toBe('NOT_ATTEMPTED')
})

test.each([false, true])('abort during a failed final capture is preserved, with completed prefix=%s', async prefix => {
  const controller = new AbortController()
  const fetch = transport({}, (url, _init, body) => {
    const fail = !prefix || url === about.url
    if (fail) controller.abort()
    return new Response(body, { status: fail ? 503 : 200, headers: { 'content-type': 'text/html' } })
  })
  const result = await acquirePublicResearchFixturePages(options({ signal: controller.signal }))
  expect(result.outcome).toBe('INTERRUPTED'); expect(result.reasons).toContain('INTERRUPTED')
  expect(result.pages.at(-1)).toMatchObject({ outcome: 'FAILED', reason: 'CAPTURE_UNAVAILABLE' })
  expect(result.materials).toHaveLength(prefix ? 1 : 0)
  expect(fetch).toHaveBeenCalledTimes(prefix ? 2 : 1)
})

test('run deadline is still recorded after the final failed capture', async () => {
  const clock = jest.spyOn(performance, 'now').mockReturnValue(0)
  const fetch = transport({}, (_url, _init, body) => {
    clock.mockReturnValue(18000)
    return new Response(body, { status: 503, headers: { 'content-type': 'text/html' } })
  })
  const result = await acquirePublicResearchFixturePages(options())
  expect(result.reasons).toContain('TIME_LIMIT'); expect(result.pages[0].outcome).toBe('FAILED')
  expect(result.byteUsageComplete).toBe(true); expect(fetch).toHaveBeenCalledTimes(1)
})
