import { z } from 'zod'
import { parseFragment } from 'parse5'
import { acquireWebsiteDiscoveryEvidence, normalizeDiscoveryWebsiteUrl } from './discoveryIntelligenceService.js'
import { researchSourceInputSchema } from './publicResearchSourceContract.js'

const canonicalUrl = z.string().max(2000).refine(value => {
  try {
    const url = new URL(value)
    return normalizeDiscoveryWebsiteUrl(value, { requireHttps: true }) === value
      && !url.search && !url.hash && !url.port
  } catch { return false }
})
const positive = max => z.number().int().min(1).max(max)
const uuid = z.string().regex(/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/)
const callback = z.custom(value => typeof value === 'function')
const schema = z.object({
  mode: z.literal('PROVIDER_FREE_FIXTURE'), startingUrl: canonicalUrl,
  approvedUrls: z.array(canonicalUrl).min(1).max(3),
  researchSource: researchSourceInputSchema.extend({ category: z.literal('WEBSITE') }),
  acquisitionProfile: z.enum(['STANDARD', 'ENHANCED']),
  acquisitionIdentity: z.object({ runId: uuid, attemptId: uuid,
    inputIndex: z.number().int().min(0).max(9) }).strict().optional(),
  limits: z.object({ maxPages: positive(3), maxDepth: z.number().int().min(0).max(2),
    maxLinks: positive(100), maxPageBytes: positive(320000), maxTotalBytes: positive(960000),
    maxRequestMs: positive(6000), maxElapsedMs: positive(18000) }).strict(),
  signal: z.instanceof(AbortSignal).optional(),
  lifecycle: z.object({ reserve: callback, complete: callback, capture: callback }).strict().optional(),
}).strict().refine(value => new Set(value.approvedUrls).size === value.approvedUrls.length
  && value.approvedUrls.includes(value.startingUrl)
  && value.approvedUrls.every(url => new URL(url).origin === new URL(value.startingUrl).origin)
  && (!value.acquisitionIdentity || value.acquisitionIdentity.inputIndex + value.limits.maxPages - 1 <= 9))

// parse5 decodes entities and distinguishes markup from script/comment text.
// Ignore template contents and foreign anchors. A base href is explicitly unsupported.
export const extractPublicResearchPageLinks = (html, cap) => {
  if (typeof html !== 'string' || Buffer.byteLength(html) > 320000
    || !Number.isSafeInteger(cap) || cap < 0 || cap > 100) throw new Error('Invalid bounded link input.')
  const stack = [parseFragment(html)], hrefs = []
  let base = false, truncated = false
  while (stack.length) {
    const node = stack.pop(), attrs = node.attrs || []
    if (node.namespaceURI === 'http://www.w3.org/1999/xhtml') {
      if (node.tagName === 'base' && attrs.some(attr => attr.name === 'href')) base = true
      if (node.tagName === 'a') {
        const href = attrs.find(attr => attr.name === 'href')?.value
        if (href !== undefined) {
          if (hrefs.length < cap) hrefs.push(href)
          else truncated = true
        }
      }
    }
    for (let i = (node.childNodes?.length || 0) - 1; i >= 0; i--) stack.push(node.childNodes[i])
  }
  return { hrefs, base, truncated }
}
const observedBytes = receipt => Number.isSafeInteger(receipt?.bytesRead) && receipt.bytesRead >= 0
  ? receipt.bytesRead : null

// Internal fixture worker: this descriptor does not grant live access or alter
// the frozen v1 research dispatcher. Existing capture owns DNS, bytes and originals.
export const acquirePublicResearchFixturePages = async options => {
  const input = schema.parse(options), { limits } = input
  const started = performance.now(), origin = new URL(input.startingUrl).origin
  const queue = [{ url: input.startingUrl, depth: 0 }], seen = new Set([input.startingUrl])
  const materials = [], pages = [], links = [], reasons = new Set()
  let bytesRead = 0, interrupted = false, uncertainBytes = false
  const remainingMs = () => Math.floor(limits.maxElapsedMs - (performance.now() - started))
  const canContinue = () => {
    if (input.signal?.aborted) { interrupted = true; reasons.add('INTERRUPTED'); return false }
    if (remainingMs() <= 0) { reasons.add('TIME_LIMIT'); return false }
    if (bytesRead >= limits.maxTotalBytes) { reasons.add('BYTE_LIMIT'); return false }
    return !uncertainBytes
  }
  for (let cursor = 0; cursor < queue.length; cursor++) {
    if (!canContinue()) break
    if (pages.length >= limits.maxPages) { reasons.add('PAGE_LIMIT'); break }
    let requestMs = Math.min(limits.maxRequestMs, remainingMs())
    if (requestMs <= 0) { reasons.add('TIME_LIMIT'); break }
    const item = queue[cursor], ordinal = pages.length
    const page = { ...item, ordinal, outcome: 'FAILED', bytesRead: null }
    pages.push(page)
    if (input.lifecycle) {
      await input.lifecycle.reserve({ ...page })
      if (!canContinue()) {
        Object.assign(page, { reason: 'NOT_ATTEMPTED', bytesRead: 0 })
        await input.lifecycle.complete({ ...page })
        break
      }
    }
    if (input.lifecycle) requestMs = Math.min(limits.maxRequestMs, remainingMs())
    if (requestMs <= 0) {
      reasons.add('TIME_LIMIT')
      if (input.lifecycle) await input.lifecycle.complete({ ...page, reason: 'NOT_ATTEMPTED', bytesRead: 0 })
      break
    }
    let material
    try {
      material = await (input.lifecycle?.capture || acquireWebsiteDiscoveryEvidence)({ websiteUrl: item.url,
        acquiredAt: new Date().toISOString(), acquisitionProfile: input.acquisitionProfile,
        researchSource: input.researchSource, recordSourceCapture: true, retainOriginalBytes: true,
        ...(input.acquisitionIdentity ? { acquisitionIdentity: { ...input.acquisitionIdentity,
          inputIndex: input.acquisitionIdentity.inputIndex + ordinal } } : {}),
        researchTransport: { maxResponseBytes: Math.min(limits.maxPageBytes, limits.maxTotalBytes - bytesRead),
          timeoutMs: requestMs },
      })
      page.bytesRead = observedBytes(material.transportReceipt)
      if (page.bytesRead === null) throw new Error('Missing byte observation')
      bytesRead += page.bytesRead
      Object.assign(page, { outcome: 'SUCCEEDED', sourceId: material.source.sourceId,
        contentHash: material.source.contentHash })
      // Keep the exact object: the capture owner binds retained original bytes to it.
      materials.push(material)
    } catch (error) {
      page.bytesRead = observedBytes(error.transportReceipt)
      if (page.bytesRead === null) { uncertainBytes = true; reasons.add('BYTE_USAGE_UNKNOWN') }
      else bytesRead += page.bytesRead
      page.reason = error.transportReceipt?.transportOutcome === 'LIMIT_EXCEEDED' ? 'BYTE_LIMIT' : 'CAPTURE_UNAVAILABLE'
      reasons.add(page.reason)
      if (input.lifecycle) await input.lifecycle.complete({ ...page }, undefined, error.transportReceipt)
      if (!canContinue()) break
      continue
    }
    if (input.lifecycle) await input.lifecycle.complete({ ...page }, material)
    if (!canContinue()) break
    const discovered = extractPublicResearchPageLinks(material.transportReceipt.responseText, limits.maxLinks - links.length)
    if (discovered.base) { reasons.add('UNSUPPORTED_BASE'); continue }
    if (discovered.truncated) reasons.add('LINK_LIMIT')
    for (const href of discovered.hrefs) {
      const link = { fromUrl: item.url, depth: item.depth + 1, outcome: 'TARGET_UNAPPROVED' }
      links.push(link)
      let url
      try {
        const parsed = new URL(href, item.url)
        parsed.hash = ''
        url = parsed.href
        if (!canonicalUrl.safeParse(url).success || parsed.origin !== origin || !input.approvedUrls.includes(url)) continue
      } catch { continue }
      link.url = url
      if (seen.has(url)) { link.outcome = 'DUPLICATE'; continue }
      if (link.depth > limits.maxDepth) { link.outcome = 'DEPTH_LIMIT'; reasons.add('DEPTH_LIMIT'); continue }
      seen.add(url); link.outcome = 'QUEUED'; queue.push({ url, depth: link.depth })
    }
  }
  for (const link of links.filter(row => row.outcome === 'QUEUED')) {
    const page = pages.find(row => row.url === link.url)
    link.outcome = page?.outcome || (reasons.has('PAGE_LIMIT') ? 'PAGE_LIMIT' : 'NOT_ATTEMPTED')
  }
  return { materials, pages, links, bytesRead, reasons: [...reasons],
    outcome: interrupted ? 'INTERRUPTED' : !materials.length ? 'UNAVAILABLE' : reasons.size ? 'PARTIAL' : 'COMPLETE',
    linkScanLimitReached: reasons.has('LINK_LIMIT'), byteUsageComplete: !uncertainBytes }
}
