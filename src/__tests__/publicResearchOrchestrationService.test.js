import { publicResearchHash } from '../services/publicResearchContract.js'
import { assessPublicResearchSourceAccess } from '../services/publicResearchSourceAccessContract.js'
import { expect, jest, test } from '@jest/globals'
import { performance } from 'node:perf_hooks'
import { executePublicResearchOperations } from '../services/publicResearchOrchestrationService.js'
import { sourceEvidenceHash } from '../services/sourceEvidenceContract.js'
import { acquireWebsiteDiscoveryEvidence } from '../services/discoveryIntelligenceService.js'

// LIVE-shaped requests use explicitly injected in-memory senders. No key,
// network, database or native approval is supplied or proved by this suite.
const url = 'https://research.example/'
const create = ({ settings = {}, policy = {}, send, acquireWebsite } = {}) => {
  const events = [], context = { row: { publicResearch: { operations: [] } }, runId: '11111111-1111-4111-8111-111111111111', executionAttemptId: '22222222-2222-4222-8222-222222222222' }
  const search = { query: 'site:research.example workflow', request_id: 'synthetic-request',
    results: [{ url, title: 'Synthetic public website', content: 'Discovery only', score: 0.5 }], response_time: 0.001, usage: { credits: 1 } }
  const execution = { configuration: { configurationVersion: '11111111-1111-4111-8111-111111111111',
    configurationHash: 'sha256:' + 'a'.repeat(64), basisStateVersion: 'rsv2:22222222-2222-4222-8222-222222222222', coverage: 'STANDARD',
    settings: { startingUrls: [url], sources: ['SEARCH', 'WEBSITE'], legalEntity: '', countryCode: '', entityIdentifier: '',
      entityConfirmed: false, ukSubsidiary: false, instructions: '', ...settings } },
  plan: { mode: 'LIVE', hostname: 'research.example', selectedCategories: ['SEARCH', 'WEBSITE'], startingUrls: [url],
    approvedDiscoveryUrls: [], approvedTerms: ['workflow'], registry: { applicable: false }, partialSave: 'PRESERVE_PENDING',
    approvalRef: 'SYNTHETIC_ONLY', releaseId: '11111111-1111-4111-8111-111111111111', credentialOwner: 'SYNTHETIC_ONLY',
    spendOwner: 'SYNTHETIC_ONLY', expiresAt: '2099-01-01T00:00:00.000Z',
    limits: { maxElapsedMs: 10000, maxRequestMs: 1000, maxTotalBytes: 20000, maxJsonBytes: 16384, maxPageBytes: 1000, maxPages: 1 }, ...policy },
  resolveCredential: jest.fn(() => { events.push('credential'); return 'synthetic-unit-token-never-a-real-key' }),
  send: jest.fn(send || (async () => { events.push('search'); return new Response(JSON.stringify(search)) })),
  acquireWebsite: jest.fn(acquireWebsite || (async ({ websiteUrl }) => {
    events.push('website:' + websiteUrl)
    return { source: { sourceId: 'website_original', sourceCapture: { originalContentHash: sourceEvidenceHash('original') } },
      evidenceObjects: [{ evidenceObjectId: 'original-1' }], transportReceipt: { httpStatus: 200, transportOutcome: 'COMPLETE',
        bodyComplete: true, responseText: 'original', responseTextHash: sourceEvidenceHash('original'), bytesRead: 8 } }
  })) }
  execution.plan.sourceAccess = assessPublicResearchSourceAccess({
    configuration: { ...execution.configuration, settings: { ...execution.configuration.settings,
      startingUrls: [...new Set([...execution.plan.startingUrls, ...execution.plan.approvedDiscoveryUrls])],
      sources: execution.plan.selectedCategories } },
    scope: { customerId: '1'.repeat(24), tenantId: '2'.repeat(24) }, providerConfigured: true,
    policy: { captureAuthorizations: [...new Set([...execution.plan.startingUrls, ...execution.plan.approvedDiscoveryUrls])].map(url => ({
      owner: 'PRODUCT_GOVERNANCE', scope: { customerId: '1'.repeat(24), tenantId: '2'.repeat(24) }, url,
      policyId: 'SELF_AUTHORED_UNIT_ONLY', policyVersion: '1', reference: 'Unit fixture only, no live permission',
      kind: 'PUBLISHER_TERMS', attribution: { publisher: 'Unit only', licenceUrl: 'https://research.example/licence', statement: 'Unit test only' }, decision: 'ALLOWED', legalStatus: 'CONFIRMED', retentionAllowed: true,
      recordedAt: '2020-01-01T00:00:00.000Z', reviewBy: '2099-01-01T00:00:00.000Z',
    })) },
  })
  const reserve = jest.fn(async input => {
    events.push('reserve:' + input.category)
    const operation = { ...input, ordinal: context.row.publicResearch.operations.length, phase: 'DISPATCHING', receipt: null }
    context.row.publicResearch.operations.push(operation)
    return operation
  })
  const complete = jest.fn(async (ordinal, patch) => {
    events.push('commit:' + context.row.publicResearch.operations[ordinal].category)
    Object.assign(context.row.publicResearch.operations[ordinal], patch, { phase: 'RECORDED' })
  })
  const assertActive = jest.fn(async () => { events.push('current') })
  return { context, execution, reserve, complete, assertActive, events }
}

test('reserves and records search before capturing only the approved original once', async () => {
  const input = create()
  await executePublicResearchOperations(input)
  expect(input.events).toEqual(['current', 'credential', 'reserve:SEARCH', 'current', 'search', 'commit:SEARCH',
    'current', 'reserve:WEBSITE', 'current', 'website:' + url, 'commit:WEBSITE', 'current'])
  expect(input.execution.send).toHaveBeenCalledTimes(1)
  expect(input.execution.acquireWebsite).toHaveBeenCalledTimes(1)
  expect(input.execution.resolveCredential).toHaveBeenCalledTimes(1)
  expect(input.context.publicResearchMaySave).toBe(true)
  expect([...input.context.publicResearchCaptures.keys()]).toEqual([url])
  expect(input.context.row.publicResearch.operations[0]).toMatchObject({ outcome: 'SUCCEEDED', mapping: { classification: 'DISCOVERY_ONLY' } })
  expect(input.context.row.publicResearch.operations[0].capture).toBeUndefined()
  expect(input.context.row.publicResearch.operations[1]).toMatchObject({ capture: { sourceId: 'website_original', evidenceObjectCount: 1 } })
  expect(input.context.publicResearchCaptures.get(url).transportReceipt).toMatchObject({ bodyComplete: true })
})

test.each([429, 500])('preserves HTTP%s response and stops without a website or registry call', async status => {
  const input = create({ send: async () => new Response('{"error":"synthetic refusal"}', { status }) })
  await executePublicResearchOperations(input)
  expect(input.context.publicResearchMaySave).toBe(false)
  expect(input.execution.acquireWebsite).not.toHaveBeenCalled()
  expect(input.execution.send).toHaveBeenCalledTimes(1)
  expect(input.complete.mock.calls[0][1]).toMatchObject({ outcome: 'FAILED', receipt: { httpStatus: status,
    responseText: '{"error":"synthetic refusal"}', bodyComplete: true } })
})

test('malformed success is recorded as failed rather than becoming original evidence', async () => {
  const input = create({ send: async () => new Response('{"wrong":true}') })
  await executePublicResearchOperations(input)
  expect(input.complete.mock.calls[0][1]).toMatchObject({ outcome: 'FAILED', failureReason: 'PUBLIC_RESEARCH_RESPONSE_INVALID' })
  expect(input.execution.acquireWebsite).not.toHaveBeenCalled()
})

test('empty discovery still permits the explicitly approved starting original', async () => {
  const input = create({ send: async () => new Response(JSON.stringify({ query: 'site:research.example workflow',
    request_id: 'synthetic-empty', results: [], response_time: 0.001, usage: { credits: 1 } })) })
  await executePublicResearchOperations(input)
  expect(input.context.row.publicResearch.operations[0].outcome).toBe('EMPTY')
  expect(input.context.publicResearchMaySave).toBe(true)
})

test('an IO failure stops with an uncertain outcome and no automatic dispatch', async () => {
  const input = create({ send: async () => { throw new Error('private dependency detail') } })
  await executePublicResearchOperations(input)
  expect(input.execution.send).toHaveBeenCalledTimes(1)
  expect(input.execution.acquireWebsite).not.toHaveBeenCalled()
  expect(input.complete.mock.calls[0][1]).toMatchObject({ outcome: 'UNKNOWN' })
  expect(JSON.stringify(input.complete.mock.calls)).not.toContain('private dependency detail')
})

test('a failed reservation cannot send a request', async () => {
  const input = create(); input.reserve.mockRejectedValue(new Error('synthetic reserve failure'))
  await expect(executePublicResearchOperations(input)).rejects.toThrow('synthetic reserve failure')
  expect(input.execution.send).not.toHaveBeenCalled()
  expect(input.complete).not.toHaveBeenCalled()
})

test('an unconfirmed response commit prevents every next operation', async () => {
  const input = create(); input.complete.mockRejectedValue(new Error('synthetic unconfirmed commit'))
  await expect(executePublicResearchOperations(input)).rejects.toThrow('synthetic unconfirmed commit')
  expect(input.execution.send).toHaveBeenCalledTimes(1)
  expect(input.execution.acquireWebsite).not.toHaveBeenCalled()
  expect(input.context.publicResearchMaySave).toBeUndefined()
})

test('a cancelled or stale Run cannot dispatch the next website', async () => {
  const input = create(); input.assertActive.mockResolvedValueOnce(undefined).mockRejectedValue(new Error('synthetic no longer active'))
  await expect(executePublicResearchOperations(input)).rejects.toThrow('synthetic no longer active')
  expect(input.complete).toHaveBeenCalledTimes(1)
  expect(input.execution.acquireWebsite).not.toHaveBeenCalled()
})

test.each(['SEARCH', 'WEBSITE'])('authority rejection after %s reservation records not-attempted without dispatch', async category => {
  const input = create(), reserve = input.reserve.getMockImplementation()
  const rejection = Object.assign(new Error('Unit-only policy change'), {
    code: 'CONFLICT', details: { reason: 'PUBLIC_RESEARCH_POLICY_CHANGED' },
  })
  let revoked = false
  input.reserve.mockImplementation(async operation => {
    const reserved = await reserve(operation)
    if (operation.category === category) revoked = true
    return reserved
  })
  input.assertActive.mockImplementation(async () => { if (revoked) throw rejection })
  await expect(executePublicResearchOperations(input)).rejects.toBe(rejection)
  expect(input.complete).toHaveBeenLastCalledWith(category === 'SEARCH' ? 0 : 1, {
    outcome: 'FAILED', failureReason: 'PUBLIC_RESEARCH_NOT_ATTEMPTED', receipt: null,
  })
  expect(input.execution.send).toHaveBeenCalledTimes(category === 'SEARCH' ? 0 : 1)
  expect(input.execution.acquireWebsite).not.toHaveBeenCalled()
  expect(input.context.publicResearchMaySave).toBeUndefined()
})

test('missing credentials fail before reservation or sending', async () => {
  const input = create(); input.execution.resolveCredential.mockImplementation(() => { throw new Error('synthetic unavailable') })
  await expect(executePublicResearchOperations(input)).rejects.toThrow('synthetic unavailable')
  expect(input.reserve).not.toHaveBeenCalled()
  expect(input.execution.send).not.toHaveBeenCalled()
})

test('an observed failed website body remains private and cannot become a capture', async () => {
  const input = create({ acquireWebsite: async () => { throw Object.assign(new Error('private body failure'), { transportReceipt: {
    httpStatus: 404, responseText: 'not found', responseTextHash: sourceEvidenceHash('not found'), bytesRead: 9,
    transportOutcome: 'COMPLETE', bodyComplete: true } }) } })
  await executePublicResearchOperations(input)
  expect(input.context.publicResearchMaySave).toBe(false)
  expect(input.complete.mock.calls[1][1]).toMatchObject({ outcome: 'UNKNOWN', receipt: { contractVersion: 'public-research-website-receipt.v1', httpStatus: 404, responseText: null, responseTextHash: sourceEvidenceHash('not found') } })
  expect(input.complete.mock.calls[1][1].capture).toBeUndefined()
})

test('a real website reader timeout records its partial receipt and stops without saving', async () => {
  const originalFetch = globalThis.fetch, originalDns = globalThis.__STORYLINEOS_DISCOVERY_DNS_LOOKUP__
  const prefix = '<html><p>Incomplete synthetic original'
  globalThis.__STORYLINEOS_DISCOVERY_DNS_LOOKUP__ = jest.fn(async () => [{ address: '93.184.216.34', family: 4 }])
  globalThis.fetch = jest.fn(async () => new Response(new ReadableStream({
    start(controller) { controller.enqueue(new TextEncoder().encode(prefix)) },
  }), { headers: { 'content-type': 'text/html' } }))
  const input = create({ settings: { sources: ['WEBSITE'] }, policy: { selectedCategories: ['WEBSITE'],
    limits: { maxElapsedMs: 10000, maxRequestMs: 100, maxTotalBytes: 20000, maxJsonBytes: 16384, maxPageBytes: 1000, maxPages: 1 } },
  acquireWebsite: acquireWebsiteDiscoveryEvidence })
  try {
    await executePublicResearchOperations(input)
    expect(input.complete).toHaveBeenCalledTimes(1)
    expect(input.complete.mock.calls[0][1]).toMatchObject({ outcome: 'UNKNOWN', receipt: { httpStatus: 200,
      contractVersion: 'public-research-website-receipt.v1', responseText: null, responseTextHash: sourceEvidenceHash(prefix), bytesRead: Buffer.byteLength(prefix),
      bodyComplete: false, transportOutcome: 'TIMEOUT' } })
    expect(input.complete.mock.calls[0][1].capture).toBeUndefined()
    expect(input.context.publicResearchMaySave).toBe(false)
    expect(input.context.publicResearchCaptures.size).toBe(0)
    expect(globalThis.fetch).toHaveBeenCalledTimes(1)
    expect(input.execution.send).not.toHaveBeenCalled()
    expect(input.execution.resolveCredential).not.toHaveBeenCalled()
  } finally {
    globalThis.fetch = originalFetch
    globalThis.__STORYLINEOS_DISCOVERY_DNS_LOOKUP__ = originalDns
  }
})

test('search-only execution saves receipts without original candidates', async () => {
  const input = create({ settings: { sources: ['SEARCH'] }, policy: { selectedCategories: ['SEARCH'] } })
  await executePublicResearchOperations(input)
  expect(input.execution.acquireWebsite).not.toHaveBeenCalled()
  expect(input.context.publicResearchMaySave).toBe(false)
  expect(input.context.row.publicResearch.operations).toHaveLength(1)
})

test('elapsed deadline remains enforced after operation completion and before save', async () => {
  const input = create()
  await executePublicResearchOperations(input)
  input.execution.plan.limits.maxElapsedMs = 1
  await new Promise(resolve => setTimeout(resolve, 5))
  expect(() => input.context.assertPublicResearchDeadline()).toThrow(expect.objectContaining({ details: { reason: 'PUBLIC_RESEARCH_LIMIT_EXCEEDED' } }))
})

test.each(['SEARCH', 'WEBSITE'])('exhausted %s reservation records a no-send failure and stops', async category => {
  const input = create({ settings: { sources: [category] }, policy: { selectedCategories: [category] } })
  let elapsed = 0
  const clock = jest.spyOn(performance, 'now').mockImplementation(() => elapsed)
  const reserve = input.reserve.getMockImplementation()
  input.reserve.mockImplementation(async value => {
    const operation = await reserve(value)
    elapsed = input.execution.plan.limits.maxElapsedMs + 1
    return operation
  })
  try {
    await expect(executePublicResearchOperations(input)).rejects.toMatchObject({ details: { reason: 'PUBLIC_RESEARCH_LIMIT_EXCEEDED' } })
    expect(input.reserve).toHaveBeenCalledTimes(1)
    expect(input.complete).toHaveBeenCalledTimes(1)
    expect(input.complete).toHaveBeenCalledWith(0, {
      outcome: 'FAILED', failureReason: 'PUBLIC_RESEARCH_LIMIT_EXCEEDED', receipt: null,
    })
    expect(input.context.row.publicResearch.operations[0]).toMatchObject({ phase: 'RECORDED', outcome: 'FAILED', receipt: null })
    expect(input.execution.send).not.toHaveBeenCalled()
    expect(input.execution.acquireWebsite).not.toHaveBeenCalled()
    expect(input.context.publicResearchMaySave).toBeUndefined()
  } finally { clock.mockRestore() }
})

test.each(['elapsed', 'approval'])('JSON and original-page timeouts use the %s budget remaining after each durable reservation', async kind => {
  const input = create()
  const now = Date.now()
  input.execution.plan.limits.maxElapsedMs = kind === 'elapsed' ? 1000 : 10000
  if (kind === 'approval') input.execution.plan.expiresAt = new Date(now + 1000).toISOString()
  let elapsed = 0
  const clock = jest.spyOn(performance, 'now').mockImplementation(() => kind === 'elapsed' ? elapsed : 0)
  const wallClock = jest.spyOn(Date, 'now').mockImplementation(() => now + (kind === 'approval' ? elapsed : 0))
  const timers = jest.spyOn(globalThis, 'setTimeout')
  const reserve = input.reserve.getMockImplementation()
  input.reserve.mockImplementation(async value => {
    const operation = await reserve(value)
    elapsed += value.category === 'SEARCH' ? 700 : 100
    return operation
  })
  try {
    await executePublicResearchOperations(input)
    expect(timers.mock.calls.map(call => call[1])).toEqual([300])
    expect(input.execution.acquireWebsite).toHaveBeenCalledWith(expect.objectContaining({
      researchTransport: { maxResponseBytes: 1000, timeoutMs: 200 },
    }))
    expect(input.execution.send).toHaveBeenCalledTimes(1)
    expect(input.execution.acquireWebsite).toHaveBeenCalledTimes(1)
  } finally { timers.mockRestore(); wallClock.mockRestore(); clock.mockRestore() }
})

test('approval expiring during reservation cannot dispatch an original website', async () => {
  const now = Date.now(), input = create({ settings: { sources: ['WEBSITE'] }, policy: { selectedCategories: ['WEBSITE'] } })
  input.execution.plan.expiresAt = new Date(now + 1000).toISOString()
  let elapsed = 0
  const clock = jest.spyOn(performance, 'now').mockReturnValue(0)
  const wallClock = jest.spyOn(Date, 'now').mockImplementation(() => now + elapsed)
  const reserve = input.reserve.getMockImplementation()
  input.reserve.mockImplementation(async value => { const operation = await reserve(value); elapsed = 1001; return operation })
  try {
    await expect(executePublicResearchOperations(input)).rejects.toMatchObject({ details: { reason: 'PUBLIC_RESEARCH_POLICY_EXPIRED' } })
    expect(input.complete).toHaveBeenCalledTimes(1)
    expect(input.complete).toHaveBeenCalledWith(0, { outcome: 'FAILED', failureReason: 'PUBLIC_RESEARCH_POLICY_EXPIRED', receipt: null })
    expect(input.execution.send).not.toHaveBeenCalled()
    expect(input.execution.acquireWebsite).not.toHaveBeenCalled()
  } finally { wallClock.mockRestore(); clock.mockRestore() }
})


test.each(['complete','empty','unavailable'])('new website receipt omits %s text and hashes only actual observed decoded text',async kind=>{
 const text=kind==='unavailable'?null:kind==='empty'?'':'original'
 const material={source:{sourceId:'unit-source',sourceCapture:{originalContentHash:sourceEvidenceHash(text??'unused')}},evidenceObjects:[{}],
  transportReceipt:{httpStatus:200,transportOutcome:'COMPLETE',bodyComplete:true,responseText:text,responseTextHash:sourceEvidenceHash('untrusted supplied hash'),bytesRead:text?.length||0}}
 const input=create({policy:{selectedCategories:['WEBSITE']},acquireWebsite:async()=>{
  if(kind==='unavailable') throw Object.assign(new Error('Unit body unavailable'),{transportReceipt:material.transportReceipt})
  return material
 }})
 await executePublicResearchOperations(input)
 const receipt=input.complete.mock.calls[0][1].receipt
 expect(receipt).toMatchObject({contractVersion:'public-research-website-receipt.v1',responseText:null,responseTextHash:text===null?null:sourceEvidenceHash(text)})
 if(kind!=='unavailable') expect(input.context.publicResearchCaptures.get(url)).toBe(material)
})


const traversalUnit = (html, { approved = [url + 'about'], maxPages = 2, failChild = false } = {}) => {
  const materials = []
  const input = create({ policy: { selectedCategories: ['WEBSITE'], approvedDiscoveryUrls: approved,
    websiteTraversal: { contractVersion: 'public-research-website-traversal.v1', maxDepth: 1, maxLinks: 100 },
    limits: { maxElapsedMs: 10000, maxRequestMs: 1000, maxTotalBytes: 20000, maxJsonBytes: 16384, maxPageBytes: 10000, maxPages } },
  acquireWebsite: async ({ websiteUrl }) => {
    if (failChild && websiteUrl !== url) throw new Error('Unit child unavailable')
    const text = websiteUrl === url ? html : '<p>Unit child</p><a href="/third">No second hop</a>'
    const material = { source: { sourceId: websiteUrl === url ? 'unit-parent' : 'unit-child',
      sourceCapture: { originalContentHash: sourceEvidenceHash(text) } }, evidenceObjects: [{}],
      transportReceipt: { httpStatus: 200, responseText: text, bodyComplete: true, transportOutcome: 'COMPLETE', bytesRead: Buffer.byteLength(text) } }
    materials.push(material); return material
  } })
  return { input, materials }
}

test('native traversal seals the observed parent before reserving its exact approved child once', async () => {
  const { input, materials } = traversalUnit('<a href="/about#heading">About</a><a href="https://research.example/about">Duplicate</a>')
  await executePublicResearchOperations(input)
  expect(input.execution.acquireWebsite.mock.calls.map(([arg]) => arg.websiteUrl)).toEqual([url, url + 'about'])
  const operations = input.context.row.publicResearch.operations
  expect(operations[0].receipt).toMatchObject({ responseText: null, linkScan: { observedAnchorCount: 2, approvedLinkCount: 1, truncated: false } })
  expect(operations[1].discovery).toEqual({ method: 'HTML_ANCHOR', parentOrdinal: 0, parentContentHash: sourceEvidenceHash(materials[0].transportReceipt.responseText), depth: 1 })
  expect(input.events.indexOf('commit:WEBSITE')).toBeLessThan(input.events.lastIndexOf('reserve:WEBSITE'))
  expect(input.context.publicResearchCaptures.get(url)).toBe(materials[0])
  expect(input.context.publicResearchCaptures.get(url + 'about')).toBe(materials[1])
  expect(operations[1].receipt).not.toHaveProperty('linkScan')
})

test.each([
  '<p>No anchor</p>', '<script>"<a href="/about">not markup</a>"</script>',
  '<a href="https://foreign.example/about">Foreign</a><a href="javascript:alert(1)">Unsafe</a>',
  '<a href="/about?tracking=1">Unapproved query</a><a href="/unapproved">Unknown</a>',
  '<base href="https://research.example/"><a href="/about">Unsupported base</a>',
])('approved discovery URLs are never a fallback for absent or unsafe anchors: %s', async html => {
  const { input } = traversalUnit(html)
  await executePublicResearchOperations(input)
  expect(input.execution.acquireWebsite).toHaveBeenCalledTimes(1)
  expect(input.context.row.publicResearch.operations[0].receipt.linkScan.approvedLinkCount).toBe(0)
})

test('scan truncation is recorded without pretending an unobserved approved link was followed', async () => {
  const { input } = traversalUnit('<a href="/unapproved">Unknown</a>'.repeat(100) + '<a href="/about">Outside scan bound</a>')
  await executePublicResearchOperations(input)
  expect(input.execution.acquireWebsite).toHaveBeenCalledTimes(1)
  expect(input.complete.mock.calls[0][1].receipt.linkScan).toMatchObject({ observedAnchorCount: 100, truncated: true, approvedLinkCount: 0 })
})

test('page limit records both approved links observed and captures only its one remaining slot', async () => {
  const { input } = traversalUnit('<a href="/about">About</a><a href="/third">Third</a>', { approved: [url + 'about', url + 'third'] })
  await executePublicResearchOperations(input)
  expect(input.execution.acquireWebsite.mock.calls.map(([arg]) => arg.websiteUrl)).toEqual([url, url + 'about'])
  expect(input.complete.mock.calls[0][1].receipt.linkScan).toMatchObject({ approvedLinkCount: 2, pageLimitReached: true })
})

test('a child failure preserves the recorded parent and does not retry or follow a second hop', async () => {
  const { input } = traversalUnit('<a href="/about">About</a>', { failChild: true })
  await executePublicResearchOperations(input)
  expect(input.execution.acquireWebsite).toHaveBeenCalledTimes(2)
  expect(input.context.row.publicResearch.operations.map(operation => operation.outcome)).toEqual(['SUCCEEDED', 'UNKNOWN'])
  expect(input.context.publicResearchCaptures.size).toBe(1)
})

test('loss of authority after the parent stops child dispatch without inventing a response', async () => {
  const { input } = traversalUnit('<a href="/about">About</a>')
  input.assertActive.mockImplementation(async () => { if (input.complete.mock.calls.length) throw new Error('Unit permission changed') })
  await expect(executePublicResearchOperations(input)).rejects.toThrow('Unit permission changed')
  expect(input.execution.acquireWebsite).toHaveBeenCalledTimes(1)
  expect(input.reserve).toHaveBeenCalledTimes(1)
})


test('native News uses the existing HTML owner once, with no search or registry credential', async () => {
  const provenance = { category: 'NEWS', unit: 'Unit-only source metadata' }
  const material = { source: { sourceId: 'news-unit', publicResearchProvenance: provenance,
    sourceCapture: { originalContentHash: sourceEvidenceHash('unit article') } }, evidenceObjects: [{}],
    transportReceipt: { httpStatus: 200, transportOutcome: 'COMPLETE', bodyComplete: true,
      responseText: 'unit article', bytesRead: 12 } }
  const input = create({ settings: { sources: ['NEWS'] }, policy: { selectedCategories: ['NEWS'],
    newsCapture: { contractVersion: 'public-research-news-capture.v1' } }, acquireWebsite: async options => {
      expect(options.nativeNewsCapture).toBe(true); return material
    } })
  await executePublicResearchOperations(input)
  expect(input.execution.send).not.toHaveBeenCalled(); expect(input.execution.resolveCredential).not.toHaveBeenCalled()
  expect(input.execution.acquireWebsite).toHaveBeenCalledTimes(1)
  expect(input.complete).toHaveBeenCalledWith(0, expect.objectContaining({ outcome: 'SUCCEEDED',
    receipt: expect.objectContaining({ contractVersion: 'public-research-news-receipt.v1', responseText: null,
      responseTextHash: sourceEvidenceHash('unit article') }), capture: expect.objectContaining({ provenanceHash: publicResearchHash(provenance) }) }))
  expect(input.context.publicResearchCaptures.get(url)).toBe(material)
})

const combinedExecution = (failAt = null) => {
  const targets = [url, url + 'about', url + 'news']
  return create({ settings: { startingUrls: targets, sources: ['WEBSITE', 'SEARCH', 'NEWS'] },
    policy: { selectedCategories: ['WEBSITE', 'SEARCH', 'NEWS'], startingUrls: targets,
      newsCapture: { contractVersion: 'public-research-news-capture.v2', articleUrl: targets[2] },
      limits: { maxElapsedMs: 10000, maxRequestMs: 1000, maxTotalBytes: 20000, maxJsonBytes: 16384, maxPageBytes: 1000, maxPages: 3 } },
    ...(failAt === 'search' ? { send: async () => new Response('{}', { status: 503 }) } : {}),
    acquireWebsite: async options => {
      if (options.websiteUrl === failAt) throw new Error('Unit-only transport failure')
      const article = options.websiteUrl === targets[2], text = 'Unit-only original for ' + options.websiteUrl
      expect(options.nativeNewsCapture === true).toBe(article)
      return { source: { sourceId: article ? 'unit-news' : options.websiteUrl === url ? 'unit-home' : 'unit-about',
        sourceCapture: { originalContentHash: sourceEvidenceHash(text) },
        ...(article ? { publicResearchProvenance: { category: 'NEWS', unit: 'Unit-only publisher metadata' } } : {}) },
        evidenceObjects: [{ reviewStatus: 'PENDING' }], transportReceipt: { httpStatus: 200, transportOutcome: 'COMPLETE',
          bodyComplete: true, responseText: text, bytesRead: Buffer.byteLength(text) } }
    } })
}

test('combined worker sends one Search then two Website pages and the explicitly assigned News article', async () => {
  const input = combinedExecution()
  await executePublicResearchOperations(input)
  expect(input.context.row.publicResearch.operations.map(item => item.category)).toEqual(['SEARCH', 'WEBSITE', 'WEBSITE', 'NEWS'])
  expect(input.execution.send).toHaveBeenCalledTimes(1)
  expect(input.execution.acquireWebsite).toHaveBeenCalledTimes(3)
  const receipts = input.complete.mock.calls.map(([, item]) => item)
  expect(receipts.slice(1, 3).every(item => !Object.hasOwn(item.capture, 'provenanceHash'))).toBe(true)
  expect(receipts[3].capture.provenanceHash).toBeDefined()
  expect([...input.context.publicResearchCaptures.values()].every(item => item.evidenceObjects[0].reviewStatus === 'PENDING')).toBe(true)
})

test.each(['search', url + 'about', url + 'news'])('combined worker preserves the stop at %s without requesting later targets', async failAt => {
  const input = combinedExecution(failAt)
  await executePublicResearchOperations(input)
  const expectedCalls = failAt === 'search' ? 0 : failAt === url + 'about' ? 2 : 3
  expect(input.execution.acquireWebsite).toHaveBeenCalledTimes(expectedCalls)
  expect(input.execution.send).toHaveBeenCalledTimes(1)
  expect(input.context.publicResearchCaptures.size).toBe(Math.max(0, expectedCalls - 1))
  expect(input.context.publicResearchMaySave).toBe(expectedCalls > 1)
  expect(input.context.row.publicResearch.operations).toHaveLength(expectedCalls + 1)
})
test.each(['TIMEOUT', 'LIMIT_EXCEEDED'])('News preserves a %s prefix receipt without retry or invented original', async transportOutcome => {
  const input = create({ policy: { selectedCategories: ['NEWS'], newsCapture: { contractVersion: 'public-research-news-capture.v1' } },
    acquireWebsite: async () => { throw Object.assign(new Error('Unit transport stop'), { transportReceipt: {
      httpStatus: 200, transportOutcome, bodyComplete: false, responseText: 'prefix', bytesRead: 6 } }) } })
  await executePublicResearchOperations(input)
  expect(input.execution.acquireWebsite).toHaveBeenCalledTimes(1); expect(input.execution.send).not.toHaveBeenCalled()
  expect(input.context.publicResearchMaySave).toBe(false); expect(input.context.publicResearchCaptures.size).toBe(0)
  expect(input.complete.mock.calls[0][1]).toMatchObject({ receipt: { responseText: null, responseTextHash: sourceEvidenceHash('prefix'),
    contractVersion: 'public-research-news-receipt.v1', bodyComplete: false } })
  expect(input.complete.mock.calls[0][1].capture).toBeUndefined()
})
test('revoked News authority after reservation stops HTML dispatch', async () => {
  const input = create({ policy: { selectedCategories: ['NEWS'], newsCapture: { contractVersion: 'public-research-news-capture.v1' } } })
  input.assertActive.mockImplementation(async () => { if (input.reserve.mock.calls.length) throw new Error('Unit authority revoked') })
  await expect(executePublicResearchOperations(input)).rejects.toThrow('Unit authority revoked')
  expect(input.execution.acquireWebsite).not.toHaveBeenCalled(); expect(input.execution.resolveCredential).not.toHaveBeenCalled()
  expect(input.complete).toHaveBeenCalledWith(0, { outcome: 'FAILED', failureReason: 'PUBLIC_RESEARCH_NOT_ATTEMPTED', receipt: null })
})


test.each([false,true])('scope exclusions continue approved capture with allExcluded=%s and never dispatch excluded URLs',async allExcluded=>{
 const body={query:'site:research.example workflow',request_id:'unit-scope',usage:{credits:1},response_time:0.01,results:[{url,title:'Unit title',content:'Unit snippet'}]};const other={...body.results[0],url:'https://other.example/article'};body.results=allExcluded?[other]:[body.results[0],other]
 const input=create({send:async()=>new Response(JSON.stringify(body)),policy:{searchResultScope:'EXCLUDE_OUT_OF_SCOPE_V1',approvedDiscoveryUrls:[]}})
 await executePublicResearchOperations(input)
 expect(input.execution.acquireWebsite).toHaveBeenCalledTimes(1)
 expect(input.execution.acquireWebsite.mock.calls[0][0].websiteUrl).toBe(url)
 expect(input.complete.mock.calls[0][1]).toMatchObject({outcome:allExcluded?'EMPTY':'SUCCEEDED',mapping:{scopeDisposition:{excluded:[{url:other.url,reason:'HOSTNAME_OUTSIDE_APPROVED_SCOPE'}]}}})
})


test('native GitHub reserves one capture and keeps only hashes in the Run without credentials or metadata calls', async () => {
  const identity = { contractVersion: 'public-research-github-capture.v1', owner: 'unit-owner', repository: 'unit-repo', path: 'README.md', commit: 'a'.repeat(40) }
  const target = 'https://api.github.com/repos/unit-owner/unit-repo/contents/README.md?ref=' + 'a'.repeat(40)
  const provenance = { category: 'GITHUB', unit: 'Unit-only pinned source' }
  const material = { source: { sourceId: 'github_unit', publicResearchProvenance: provenance,
    sourceCapture: { originalContentHash: sourceEvidenceHash('unit rendering') } }, evidenceObjects: [{}],
    transportReceipt: { httpStatus: 200, transportOutcome: 'COMPLETE', bodyComplete: true, responseText: 'unit rendering', bytesRead: 14 } }
  const input = create({ settings: { sources: ['GITHUB'], startingUrls: [target] },
    policy: { selectedCategories: ['GITHUB'], startingUrls: [target], githubCapture: identity },
    acquireWebsite: async options => { expect(options.nativeGithubCapture).toEqual(identity); return material } })
  await executePublicResearchOperations(input)
  expect(input.execution.resolveCredential).not.toHaveBeenCalled(); expect(input.execution.send).not.toHaveBeenCalled()
  expect(input.reserve).toHaveBeenCalledTimes(1); expect(input.execution.acquireWebsite).toHaveBeenCalledTimes(1)
  expect(input.complete).toHaveBeenCalledWith(0, expect.objectContaining({ outcome: 'SUCCEEDED',
    receipt: expect.objectContaining({ contractVersion: 'public-research-github-receipt.v1', responseText: null,
      responseTextHash: sourceEvidenceHash('unit rendering') }),
    capture: expect.objectContaining({ provenanceHash: publicResearchHash(provenance) }) }))
})

test('native Industry reserves one capture and keeps only hashes in the Run without credentials or metadata calls', async () => {
  const identity = { contractVersion: 'public-research-industry-capture.v1', reportUrl: 'https://www.gov.uk/government/statistics/unit-release/unit-release', reportingPeriodQuote: 'at the start of 2026', reportCaveatQuote: 'official statistics in development' }
  const target = identity.reportUrl
  const provenance = { category: 'INDUSTRY', unit: 'Unit-only pinned source' }
  const material = { source: { sourceId: 'github_unit', publicResearchProvenance: provenance,
    sourceCapture: { originalContentHash: sourceEvidenceHash('unit rendering') } }, evidenceObjects: [{}],
    transportReceipt: { httpStatus: 200, transportOutcome: 'COMPLETE', bodyComplete: true, responseText: 'unit rendering', bytesRead: 14 } }
  const input = create({ settings: { sources: ['INDUSTRY'], startingUrls: [target] },
    policy: { selectedCategories: ['INDUSTRY'], startingUrls: [target], industryCapture: identity },
    acquireWebsite: async options => { expect(options.nativeIndustryCapture).toEqual(identity); return material } })
  await executePublicResearchOperations(input)
  expect(input.execution.resolveCredential).not.toHaveBeenCalled(); expect(input.execution.send).not.toHaveBeenCalled()
  expect(input.reserve).toHaveBeenCalledTimes(1); expect(input.execution.acquireWebsite).toHaveBeenCalledTimes(1)
  expect(input.complete).toHaveBeenCalledWith(0, expect.objectContaining({ outcome: 'SUCCEEDED',
    receipt: expect.objectContaining({ contractVersion: 'public-research-industry-receipt.v1', responseText: null,
      responseTextHash: sourceEvidenceHash('unit rendering') }),
    capture: expect.objectContaining({ provenanceHash: publicResearchHash(provenance) }) }))
})


test.each(['TIMEOUT', 'LIMIT_EXCEEDED'])('Industry keeps %s prefix hashes without automatic redispatch', async transportOutcome => {
  const target = 'https://www.gov.uk/government/statistics/unit-release/unit-release'
  const marker = { contractVersion: 'public-research-industry-capture.v1', reportUrl: target,
    reportingPeriodQuote: 'at the start of 2026', reportCaveatQuote: 'official statistics in development' }
  const input = create({ settings: { sources: ['INDUSTRY'], startingUrls: [target] },
    policy: { selectedCategories: ['INDUSTRY'], startingUrls: [target], industryCapture: marker },
    acquireWebsite: async () => { throw Object.assign(new Error('Unit transport stop'), { transportReceipt: {
      httpStatus: 200, transportOutcome, bodyComplete: false, responseText: 'prefix', bytesRead: 6 } }) } })
  await executePublicResearchOperations(input)
  expect(input.execution.acquireWebsite).toHaveBeenCalledTimes(1); expect(input.execution.send).not.toHaveBeenCalled()
  expect(input.context.publicResearchMaySave).toBe(false); expect(input.context.publicResearchCaptures.size).toBe(0)
  expect(input.complete.mock.calls[0][1]).toMatchObject({ receipt: { responseText: null, responseTextHash: sourceEvidenceHash('prefix'),
    contractVersion: 'public-research-industry-receipt.v1', bodyComplete: false } })
  expect(input.complete.mock.calls[0][1].capture).toBeUndefined()
})
test('Industry authority revoked after reservation stops the native GET', async () => {
  const target = 'https://www.gov.uk/government/statistics/unit-release/unit-release'
  const input = create({ settings: { sources: ['INDUSTRY'], startingUrls: [target] },
    policy: { selectedCategories: ['INDUSTRY'], startingUrls: [target], industryCapture: {
      contractVersion: 'public-research-industry-capture.v1', reportUrl: target,
      reportingPeriodQuote: 'at the start of 2026', reportCaveatQuote: 'official statistics in development' } } })
  input.assertActive.mockImplementation(async () => { if (input.reserve.mock.calls.length) throw new Error('Unit authority revoked') })
  await expect(executePublicResearchOperations(input)).rejects.toThrow('Unit authority revoked')
  expect(input.execution.acquireWebsite).not.toHaveBeenCalled(); expect(input.execution.resolveCredential).not.toHaveBeenCalled()
  expect(input.complete).toHaveBeenCalledWith(0, { outcome: 'FAILED', failureReason: 'PUBLIC_RESEARCH_NOT_ATTEMPTED', receipt: null })
})
