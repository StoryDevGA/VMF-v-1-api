import { jest, beforeAll, afterAll, beforeEach, afterEach, expect, test } from '@jest/globals'
import { createHash, randomUUID } from 'node:crypto'
import { snapshotHash } from '../utils/outcomeEvidenceSnapshot.js'
import { sectionSpendScope } from '../services/singleUseSectionAllowance.js'
import { buildRuntimeSectionReasoningProviderRuntime, resolveSectionProvider } from '../config/runtimeSectionReasoningProvider.js'
import { makeOutput, makeFrameworkPackage, makeExecutionContract, makeEvidence } from './fixtures/runtimeSectionOutput.js'
import { buildReasonedGeneratedSection } from '../services/runtimeSectionReasoningService.js'
import mongoose from 'mongoose'
import { MongoMemoryReplSet } from 'mongodb-memory-server'
import Runtime from '../models/RuntimeInstance.js'
import Run from '../models/RuntimeAcquisitionRun.js'
import Audit from '../models/AuditLog.js'
import auditService from '../services/auditService.js'
import { lookupAcquisitionRequest, startAcquisitionRun, recordAcquisitionTerminal,
  withAcquisitionTransaction } from '../services/acquisitionRunService.js'
import { buildDiscoveryEvidencePack } from '../services/runtimeStateMutationService.js'
import { readAcquiredWebsiteOriginal } from '../services/discoveryIntelligenceService.js'
import { coverageSources } from './fixtures/publicResearchCoverageFixture.js'

const { url, html } = coverageSources[0]
const id = () => new mongoose.Types.ObjectId()
const originalDns = globalThis.__STORYLINEOS_DISCOVERY_DNS_LOOKUP__
const originalFetch = globalThis.fetch
let replica, grants, runtime, authority, actorUserId
let allowances, plan, credential
const allowance = () => allowances.findOne({ _id: plan.credentialHash })
beforeAll(async () => {
  if (mongoose.connection.readyState !== 0) throw new Error('Isolated connection required')
  replica = await MongoMemoryReplSet.create({ replSet: { count: 1, storageEngine: 'wiredTiger' } })
  const uri = replica.getUri('grant_' + randomUUID().replaceAll('-', ''))
  if (!uri.startsWith('mongodb://127.0.0.1:')) throw new Error('Loopback required')
  await mongoose.connect(uri, { autoCreate: false, autoIndex: false })
  await Run.createIndexes()
  await Audit.createCollection()
  grants = mongoose.connection.db.collection('runtime_website_grants')
  allowances = mongoose.connection.db.collection('runtime_section_allowances')
}, 120000)
afterAll(async () => {
  if (grants) await mongoose.disconnect()
  await replica?.stop()
})
const lookup = (key = randomUUID(), grant = authority, inputs = {}) => lookupAcquisitionRequest({
  runtimeInstance: runtime, actorUserId, actionKey: 'SAVE_DISCOVERY_INPUTS', websiteGrant: grant,
  auditRequest: { requestId: randomUUID() },
  payload: { expectedUpdatedAt: runtime.updatedAt.toISOString(), requestKey: key, acquisitionProfile: 'STANDARD',
    inputs: { companyWebsite: url, websiteSources: [url], companyName: 'Synthetic', marketRegion: 'UK',
      targetOffer: 'Monitoring', ...inputs } },
})
const start = context => startAcquisitionRun(context, context.payload.inputs)
const read = () => grants.findOne({ _id: authority.grantId })
beforeEach(async () => {
  globalThis.fetch = jest.fn(async () => new Response(html, { headers: { 'content-type': 'text/html' } }))
  globalThis.__STORYLINEOS_DISCOVERY_DNS_LOOKUP__ = jest.fn(async () => [{ address: '93.184.216.34', family: 4 }])
  actorUserId = id()
  runtime = { _id: id(), customerId: id(), tenantId: id(), runtimeInstanceKey: 'synthetic-' + randomUUID(),
    status: 'ACTIVE', executionStatus: 'IDLE', revision: { revisionNumber: 1 },
    stateVersion: randomUUID(), updatedAt: new Date(), framework_state: {} }
  await Runtime.collection.insertOne(runtime)
  credential = randomUUID()
  plan = { grantId: randomUUID(), credentialHash: createHash('sha256').update(credential).digest('hex'),
    scope: sectionSpendScope(runtime, actorUserId), fundingRef: 'synthetic-only', exclusive: true,
    reloadDisabled: true, rate: 'gpt-5.2/default/1.75/14', expiresAt: new Date(Date.now() + 60000).toISOString(),
    sections: ['customer_context', 'objectives'], budgetMicros: 1596000 }
  await allowances.insertOne({ _id: plan.credentialHash, plan, status: 'READY', enabled: true })
  authority = { grantId: plan.grantId, credentialHash: plan.credentialHash, planHash: snapshotHash(plan),
    url, documentSha256: 'a'.repeat(64), permissionRef: 'synthetic-permission',
    supplyRef: 'synthetic-upload', retentionRef: 'synthetic-policy', revisionNumber: 1, basisStateVersion: runtime.stateVersion }
  await grants.insertOne({ _id: authority.grantId, bindingHash: (await lookup()).requestFingerprint,
    status: 'READY', expiresAt: new Date(Date.now() + 60000) })
})
afterEach(() => {
  jest.restoreAllMocks()
  globalThis.fetch = originalFetch
  globalThis.__STORYLINEOS_DISCOVERY_DNS_LOOKUP__ = originalDns
})
const capture = async (context, changes = {}) => {
  const originalAcquisitions = []
  await buildDiscoveryEvidencePack({ runtimeInstance: runtime, inputs: context.payload.inputs, actorUserId,
    acquisitionProfile: 'STANDARD', originalAcquisitions, acquisitionExecution: context, ...changes })
  return originalAcquisitions[0]
}

test('different keys compete for one grant, one signed Run and one dispatch', async () => {
  const contexts = await Promise.all([lookup(), lookup()])
  const starts = await Promise.allSettled(contexts.map(start))
  expect(starts.filter(result => result.status === 'fulfilled')).toHaveLength(1)
  const winner = contexts[starts.findIndex(result => result.status === 'fulfilled')]
  expect(await read()).toMatchObject({ status: 'CLAIMED', runId: winner.runId })
  const results = await Promise.allSettled([capture(winner), capture(winner)])
  const success = results.filter(result => result.status === 'fulfilled')
  expect(success).toHaveLength(1)
  expect(readAcquiredWebsiteOriginal(success[0].value).bytes).toEqual(Buffer.from(html))
  expect(globalThis.fetch).toHaveBeenCalledTimes(1)
  expect(await read()).toMatchObject({ status: 'DISPATCHED' })
})

test('audit failure rolls back the grant and Run together', async () => {
  const context = await lookup()
  const failure = jest.spyOn(auditService, 'log').mockRejectedValueOnce(new Error('audit unavailable'))
  await expect(start(context)).rejects.toThrow('audit unavailable')
  expect(failure).toHaveBeenCalled()
  expect((await allowance()).status).toBe('READY')
  expect((await read()).status).toBe('READY')
  expect(await Run.countDocuments(context.scope)).toBe(0)
  expect(globalThis.fetch).not.toHaveBeenCalled()
})

test.each(['documentSha256', 'permissionRef', 'supplyRef', 'retentionRef', 'basisStateVersion', 'actor'])(
  'changed %s cannot claim the approval', async field => {
    if (field === 'actor') actorUserId = id()
    else authority[field] = field === 'documentSha256' ? 'b'.repeat(64) : 'changed'
    await expect(start(await lookup())).rejects.toMatchObject({ details: {
      reason: 'WEBSITE_GRANT_UNAVAILABLE',
    } })
    expect((await read()).status).toBe('READY')
  })

test('a second URL and a changed revision are refused before claim', async () => {
  await expect(lookup(undefined, authority, { websiteSources: [url, url] })).rejects.toThrow('Single-use')
  runtime.revision.revisionNumber++
  await expect(lookup()).rejects.toThrow('Single-use')
  expect((await read()).status).toBe('READY')
})

test('expiry between admission and dispatch stops fetch', async () => {
  const context = await lookup()
  await start(context)
  await grants.updateOne({ _id: authority.grantId }, { $set: { expiresAt: new Date(0) } })
  await expect(capture(context)).rejects.toThrow('Single-use')
  expect((await Run.findOne(context.scope).lean()).websiteDispatchedAt).toBeUndefined()
  expect((await Runtime.collection.findOne({ _id: runtime._id })).__v).toBeUndefined()
  expect(globalThis.fetch).not.toHaveBeenCalled()
})

test('scope, mode and brief mismatches stop before dispatch', async () => {
  const context = await lookup()
  await expect(startAcquisitionRun(context, {})).rejects.toThrow('Single-use')
  await start(context)
  for (const patch of [{ inputs: {} }, { runtimeInstance: { ...runtime, tenantId: id() } },
    { acquisitionProfile: 'ENHANCED' }, { documentSources: [{}] }, { controlledContext: {} }]) {
    await expect(capture(context, patch)).rejects.toThrow(/single-use/i)
  }
  expect((await read()).status).toBe('CLAIMED')
  expect(globalThis.fetch).not.toHaveBeenCalled()
})

test.each(['stateVersion', 'tenantId', 'runtimeInstanceKey', 'revision.revisionNumber', 'status'])(
  'rechecks persisted %s immediately before dispatch', async field => {
    const context = await lookup()
    await start(context)
    await Runtime.collection.updateOne({ _id: runtime._id }, { $set: { [field]: 'changed' } })
    await expect(capture(context)).rejects.toMatchObject({ status: 409 })
    expect((await read()).status).toBe('CLAIMED')
    expect(globalThis.fetch).not.toHaveBeenCalled()
  })

test('lost acknowledgement after durable dispatch prevents fetch and repeat', async () => {
  const context = await lookup()
  await start(context)
  const session = await mongoose.startSession()
  const commit = session.commitTransaction.bind(session)
  jest.spyOn(session, 'commitTransaction').mockImplementationOnce(async () => {
    await commit()
    throw new mongoose.mongo.MongoError('lost acknowledgement')
  })
  jest.spyOn(mongoose, 'startSession').mockResolvedValueOnce(session)
  await expect(capture(context)).rejects.toThrow('lost acknowledgement')
  expect((await read()).status).toBe('DISPATCHED')
  await expect(capture(context)).rejects.toMatchObject({ status: 409 })
  expect(globalThis.fetch).not.toHaveBeenCalled()
})

test.each(['redirect', 'lost response'])('%s consumes authority and replay reads the signed failure', async outcome => {
  const context = await lookup()
  await start(context)
  if (outcome === 'redirect') globalThis.fetch.mockResolvedValueOnce(new Response(null, {
    status: 302, headers: { location: url + 'other' },
  }))
  else globalThis.fetch.mockRejectedValueOnce(new Error('connection lost'))
  await expect(capture(context)).rejects.toThrow(outcome === 'redirect' ? /redirect/ : /fetch/)
  await withAcquisitionTransaction(session => recordAcquisitionTerminal({ context, session, error: new Error(outcome) }))
  expect((await lookup(context.requestKey)).replay).toMatchObject({ runId: context.runId, status: 'FAILED' })
  await expect(start(await lookup())).rejects.toThrow('Single-use')
  expect(globalThis.fetch).toHaveBeenCalledTimes(1)
  expect((await read()).status).toBe('DISPATCHED')
})

// Metered transport is always synthetic. The terminal acquisition fixture stands
// in for the separate evidence acceptance journey, never a live success claim.
const provider = (fetchImpl, changes = {}, sectionAllowance = { planHash: authority.planHash }) =>
  buildRuntimeSectionReasoningProviderRuntime({ fetchImpl, sectionAllowance, config: {
    appEnv: 'test', vmfSectionReasoningProviderEnabled: true, vmfSectionReasoningProviderKey: 'openai',
    vmfSectionReasoningProviderModel: 'gpt-5.2', vmfSectionReasoningProviderApiKey: credential,
    vmfSectionReasoningProviderMaxRetries: 1, vmfSectionReasoningProviderMaxOutputTokens: 7000, ...changes,
  } })
const generate = (adapter, sectionKey = 'customer_context', scope = plan.scope) => adapter.providerAdapter({
  spendScope: scope, providerContext: { section: { sectionKey }, supportAssets: [] },
  allowedEvidenceIds: ['evidence_1', 'evidence_2', 'evidence_3'],
})
const response = (changes = {}) => ({
  ok: true, headers: { get: () => randomUUID() },
  json: async () => ({ id: randomUUID(), model: 'gpt-5.2', service_tier: 'default', status: 'completed',
    output: [{ type: 'message', content: [{ type: 'output_text', text: JSON.stringify(makeOutput()) }] }],
    usage: { input_tokens: 11, output_tokens: 20, total_tokens: 31 }, ...changes }),
})
const prepare = async () => {
  const context = await lookup()
  await start(context)
  expect(await allowance()).toMatchObject({ status: 'RESERVED', reservedMicros: 1596000 })
  await capture(context)
  await Run.collection.updateOne({ runId: context.runId }, { $set: {
    status: 'SUCCEEDED', active: false, canonicalSaved: true,
  } })
  return context
}

test.each([{ budgetMicros: 1595999 }, { reloadDisabled: false }, { exclusive: false },
  { sections: ['customer_context', 'customer_context'] }, { rate: 'unknown' }, { expiresAt: new Date(0).toISOString() }])(
  'invalid funding stops before the grant or capture %j', async patch => {
    Object.assign(plan, patch)
    authority.planHash = snapshotHash(plan)
    await allowances.updateOne({ _id: plan.credentialHash }, { $set: { plan } })
    const context = await lookup()
    await grants.updateOne({ _id: authority.grantId }, { $set: { bindingHash: context.requestFingerprint } })
    await expect(start(context)).rejects.toMatchObject({ details: { reason: 'SECTION_ALLOWANCE_UNAVAILABLE' } })
    expect((await read()).status).toBe('READY')
    expect(globalThis.fetch).not.toHaveBeenCalled()
  })

test('a disabled reservation rolls back both dispatch markers before website transport', async () => {
  const context = await lookup()
  await start(context)
  await allowances.updateOne({ _id: plan.credentialHash }, { $set: { enabled: false } })
  await expect(capture(context)).rejects.toThrow('allowance')
  expect((await Runtime.collection.findOne({ _id: runtime._id })).sectionSpendingPlanHash).toBeUndefined()
  expect((await read()).status).toBe('CLAIMED')
  expect(globalThis.fetch).not.toHaveBeenCalled()
})

test('concurrent generation consumes only one slot, reconciles rounded usage and closes the schedule', async () => {
  await prepare()
  const fetch = jest.fn(async () => response())
  const client = provider(fetch)
  await expect(generate(client, 'objectives')).rejects.toThrow('allowance')
  const attempts = await Promise.allSettled([generate(client), generate(client)])
  expect(attempts.filter(item => item.status === 'fulfilled')).toHaveLength(1)
  expect(fetch).toHaveBeenCalledTimes(1)
  expect(fetch.mock.calls[0][1].redirect).toBe('error')
  expect(JSON.parse(fetch.mock.calls[0][1].body)).toMatchObject({ service_tier: 'default', max_output_tokens: 7000 })
  expect(await allowance()).toMatchObject({ status: 'AVAILABLE', reservedMicros: 798000, spentMicros: 300 })
  await expect(generate(client)).rejects.toThrow('allowance')
  await generate(client, 'objectives')
  await expect(generate(client, 'objectives')).rejects.toThrow('allowance')
  expect(await allowance()).toMatchObject({ status: 'COMPLETE', spentMicros: 600, reservedMicros: 0 })
  expect(fetch).toHaveBeenCalledTimes(2)
  expect(JSON.stringify(await allowance())).not.toContain(credential)
})

test.each(['timeout', 'missing usage', 'wrong tier', 'overrun', 'transient', 'settlement failure'])(
  'uncertain %s holds the full allowance and never retries', async failure => {
    await prepare()
    const fetch = jest.fn(async () => {
      if (failure === 'timeout') throw Object.assign(new Error('timeout'), { name: 'AbortError' })
      if (failure === 'transient') return { status: 503, ok: false }
      if (failure === 'settlement failure') {
        await allowances.updateOne({ _id: plan.credentialHash }, { $set: { 'plan.fundingRef': 'changed' } })
        return response()
      }
      if (failure === 'wrong tier') return response({ service_tier: 'priority' })
      return response({ usage: failure === 'missing usage' ? undefined
        : { input_tokens: 1, output_tokens: 7001, total_tokens: 7002 } })
    })
    const client = provider(fetch)
    await expect(generate(client)).rejects.toThrow()
    await expect(generate(client)).rejects.toThrow('allowance')
    await expect(generate(client, 'objectives')).rejects.toThrow('allowance')
    expect(fetch).toHaveBeenCalledTimes(1)
    expect(await allowance()).toMatchObject({ status: 'PENDING', reservedMicros: 1596000, spentMicros: 0 })
  })

test('missing plan, wrong actor, changed rate, wrong key and excessive output stop before any charge', async () => {
  await prepare()
  const fetch = jest.fn()
  await expect(generate(provider(fetch, {}, {}))).rejects.toThrow('allowance')
  await expect(generate(provider(fetch), 'customer_context', { ...plan.scope, actorUserId: String(id()) })).rejects.toThrow('allowance')
  await expect(generate(provider(fetch, { vmfSectionReasoningProviderApiKey: randomUUID() }))).rejects.toThrow('allowance')
  await expect(generate(provider(fetch, { vmfSectionReasoningProviderMaxOutputTokens: 7001 }))).rejects.toThrow('allowance')
  await allowances.updateOne({ _id: plan.credentialHash }, { $set: { 'plan.rate': 'changed' } })
  await expect(generate(provider(fetch))).rejects.toThrow('allowance')
  expect(fetch).not.toHaveBeenCalled()
})

test('stale hydrated documents cannot use an unguarded adapter and the marker stays private', async () => {
  const stale = await Runtime.findById(runtime._id)
  const ordinary = { status: { configured: true }, providerAdapter: jest.fn() }
  expect(await resolveSectionProvider(stale, ordinary)).toBe(ordinary)
  await prepare()
  expect((await resolveSectionProvider(stale, ordinary)).status.configured).toBe(false)
  const client = provider(jest.fn())
  expect(await resolveSectionProvider(stale, client)).toBe(client)
  expect((await Runtime.findById(runtime._id).lean()).sectionSpendingPlanHash).toBeUndefined()
  const marked = await Runtime.findById(runtime._id).select('+sectionSpendingPlanHash')
  expect(marked.sectionSpendingPlanHash).toBe(authority.planHash)
  expect(marked.toJSON().sectionSpendingPlanHash).toBeUndefined()
})

test('lost acknowledgement after charge reservation prevents initial and repeated dispatch', async () => {
  await prepare()
  const fetch = jest.fn()
  const client = provider(fetch)
  const prototype = mongoose.mongo.Collection.prototype
  const write = prototype.updateOne
  jest.spyOn(prototype, 'updateOne').mockImplementationOnce(async function (...args) {
    await write.apply(this, args)
    throw new mongoose.mongo.MongoError('lost charge acknowledgement')
  })
  await expect(generate(client)).rejects.toThrow('lost charge acknowledgement')
  await expect(generate(client)).rejects.toThrow('allowance')
  expect((await allowance()).status).toBe('PENDING')
  expect(fetch).not.toHaveBeenCalled()
})

test('ordinary legacy revision defaults survive the marker lookup', async () => {
  await Runtime.collection.updateOne({ _id: runtime._id }, { $unset: { revision: '' } })
  const legacy = await Runtime.findById(runtime._id)
  const ordinary = { providerAdapter: jest.fn() }
  expect(await resolveSectionProvider(legacy, ordinary)).toBe(ordinary)
})

test('the actual section builder requires the bound provider and charges the right actor and section', async () => {
  const stale = await Runtime.findById(runtime._id)
  await prepare()
  const fetch = jest.fn(async () => response())
  const generateSection = (providerRuntime, actor = actorUserId) => buildReasonedGeneratedSection({
    actionKey: 'GENERATE_SECTION', actorUserId: String(actor), frameworkPackage: makeFrameworkPackage(),
    frameworkState: { evidence_pack: { accepted: true, evidenceObjects: [1, 2, 3].map(makeEvidence) } },
    generatedAt: new Date().toISOString(), input: 'Synthetic context only.', runtimeInstance: stale,
    section: { sectionKey: 'customer_context', runtimePath: 'framework_state.sections.customer_context' },
    sectionExecutionContract: makeExecutionContract(), providerRuntime,
  })
  await expect(generateSection(undefined)).rejects.toMatchObject({ details: { reason: 'SECTION_ALLOWANCE_UNAVAILABLE' } })
  await expect(generateSection(provider(fetch), id())).rejects.toThrow('allowance')
  expect(fetch).not.toHaveBeenCalled()
  await generateSection(provider(fetch))
  expect(fetch).toHaveBeenCalledTimes(1)
  expect((await allowance()).receipts[0]).toMatchObject({ section: 'customer_context', chargedMicros: 300 })
})
