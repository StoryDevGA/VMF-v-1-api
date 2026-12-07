import { afterEach, beforeEach, describe, expect, jest, test } from '@jest/globals'
import mongoose from 'mongoose'
import express from 'express'
import request from 'supertest'
import WebResearchRun from '../models/WebResearchRun.js'
import { researchHash, webResearchError } from '../services/webResearchProvider.js'
import { originalHash } from '../services/evidenceOriginalContentContract.js'

// Unit-only invented input and query doubles. They do not simulate MongoDB
// transactions, unique-index races, rollback, or authenticated customer isolation.
const ids = { customer: '111111111111111111111111', tenant: '222222222222222222222222',
  runtime: '333333333333333333333333', actor: '444444444444444444444444', other: '555555555555555555555555' }
const keys = ['11111111-1111-4111-8111-111111111111', '22222222-2222-4222-8222-222222222222',
  '33333333-3333-4333-8333-333333333333']
const input = { companyName: 'Unit company', websiteUrl: 'https://example.org/', productService: 'Unit service',
  marketRegion: 'United Kingdom', researchBrief: 'Find public product claims.', categories: ['WEBSITE', 'NEWS'] }
const providerResult = { provider: 'OPENAI', model: 'unit-model', evidenceStatus: 'DISCOVERY_ONLY',
  requestHash: 'a'.repeat(64), responseHash: 'b'.repeat(64), passages: [], discoveries: [], limitations: [] }
const getRuntimeInstance = jest.fn()
const permission = jest.fn()
const attachIsolation = jest.fn()
const assertIsolation = jest.fn()
const locked = jest.fn()
const immutable = jest.fn()
const readConfig = jest.fn()
const research = jest.fn()
const provider = { research, selectEvidence: jest.fn() }
const providerFactory = jest.fn(() => provider)
const auditLog = jest.fn()
const auditFindOne = jest.fn()
const logError = jest.fn()
const buildScopes = jest.fn(({ scopes }) => scopes)
const saveBrief = jest.fn()
const completeResearch = jest.fn()
const briefHash = value => originalHash(Object.fromEntries(Object.entries(value || {}).filter(([, item]) => item !== '')))
const auditService = { log: auditLog, AUDIT_ACTIONS: { RUNTIME_ACQUISITION_RECORDED: 'RUNTIME_ACQUISITION_RECORDED',
  RUNTIME_STATE_MUTATED: 'RUNTIME_STATE_MUTATED' },
  RESOURCE_TYPES: { RuntimeInstance: 'RuntimeInstance' } }
jest.unstable_mockModule('../services/runtimeInstanceService.js', () => ({ getRuntimeInstance }))
jest.unstable_mockModule('../services/acquisitionRunService.js', () => ({ assertFreshPublicResearchPermission: permission }))
jest.unstable_mockModule('../services/controlledReplayIsolationService.js', () => ({
  attachNativeControlledReplayIsolation: attachIsolation, assertNoControlledReplayIsolation: assertIsolation }))
jest.unstable_mockModule('../services/runtimeActionPolicyService.js', () => ({ isRuntimeLocked: locked,
  isRuntimeLifecycleTruthImmutable: immutable }))
jest.unstable_mockModule('../config/webResearchProvider.js', () => ({ readWebResearchProvider: readConfig }))
jest.unstable_mockModule('../services/openAiWebResearchProvider.js', () => ({ createOpenAiWebResearchProvider: providerFactory }))
jest.unstable_mockModule('../services/auditService.js', () => ({ default: auditService }))
jest.unstable_mockModule('../models/AuditLog.js', () => ({ default: { findOne: auditFindOne } }))
jest.unstable_mockModule('../config/logger.js', () => ({ default: { error: logError } }))
jest.unstable_mockModule('../controllers/runtimeInstance.controller.js', () => ({ buildRuntimeStateRequestScopes: buildScopes }))
jest.unstable_mockModule('../services/runtimeStateMutationService.js', () => ({
  saveWebResearchBrief: saveBrief, webResearchBriefHash: briefHash,
}))
jest.unstable_mockModule('../services/webResearchPipelineService.js', () => ({ completeWebResearch: completeResearch }))
const { startWebResearch, getWebResearchRuns, requireWebResearchStorage,
  webResearchPublicationTransaction } = await import('../services/webResearchRunService.js')
const { createWebResearchRun, readWebResearchRuns } = await import('../controllers/webResearchRun.controller.js')
const { validateWebResearchQuery, validateWebResearchStart } = await import('../validators/webResearchRun.validator.js')

const clone = value => value == null ? value : JSON.parse(JSON.stringify(value))
const baseRuntime = () => ({ id: ids.runtime, customerId: ids.customer, tenantId: ids.tenant,
  runtimeInstanceKey: 'unit-runtime', runtimeType: 'VALUE_NARRATIVE', status: 'ACTIVE', frameworkKey: 'unit-framework',
  packageId: '666666666666666666666666', packageKey: 'unit-package', packageVersion: '1.0.0',
  revision: { number: 1 }, framework_state: {} })
const runtime = () => clone(currentRuntime)
const storedBrief = () => ({ companyName: input.companyName, companyWebsite: input.websiteUrl,
  websiteSources: [input.websiteUrl], targetOffer: input.productService, marketRegion: input.marketRegion, notes: input.researchBrief })
const args = (requestKey = keys[0], changes = {}) => ({ actorUserId: ids.actor, runtimeInstanceId: ids.runtime,
  scopes: { customerId: ids.customer, tenantId: ids.tenant }, requestId: 'unit-request',
  payload: { requestKey, input: clone(input) }, ...changes })
const refusal = reason => expect.objectContaining({ code: `WEB_RESEARCH_${reason}` })
const tick = () => new Promise(resolve => setImmediate(resolve))
const flush = async () => { for (let i = 0; i < 5; i++) await tick() }
let rows, audits, pending, sessions, initialEnv, createSpy, updateSpy, findOneSpy, findSpy, indexesSpy, currentRuntime
const valueAt = (value, path) => path.split('.').reduce((item, key) => item?.[key], value)
const matches = (row, filter) => Object.entries(filter).every(([key, value]) => {
  const actual = valueAt(row, key)
  if (value && typeof value === 'object' && !(value instanceof mongoose.Types.ObjectId)) {
    if ('$gt' in value) return new Date(actual) > value.$gt
    if ('$lte' in value) return new Date(actual) <= value.$lte
  }
  if (Array.isArray(actual)) return actual.includes(value)
  return String(actual) === String(value)
})
const query = get => {
  const chain = { select: jest.fn(() => chain), session: jest.fn(() => chain),
    sort: jest.fn(() => chain), limit: jest.fn(() => chain), maxTimeMS: jest.fn(() => chain),
    lean: jest.fn(async () => clone(get())) }
  return chain
}

beforeEach(() => {
  jest.clearAllMocks()
  initialEnv = process.env.APP_ENV
  process.env.APP_ENV = 'development'
  rows = []; audits = new Map(); pending = []; sessions = []
  currentRuntime = baseRuntime()
  getRuntimeInstance.mockImplementation(async () => runtime())
  permission.mockResolvedValue(undefined)
  attachIsolation.mockResolvedValue(undefined)
  assertIsolation.mockImplementation(() => {})
  locked.mockReturnValue(false); immutable.mockReturnValue(false)
  readConfig.mockReturnValue({ ready: true, provider: 'OPENAI', model: 'unit-model', apiKey: 'UNIT_ONLY_PRIVATE_KEY' })
  research.mockImplementation((value, { signal }) => new Promise((resolve, reject) => { pending.push({ resolve, reject, signal, input: value }) }))
  completeResearch.mockImplementation(async (actualArgs, row, result) => ({ status: 'SUCCEEDED', result, reason: null }))
  jest.spyOn(mongoose, 'startSession').mockImplementation(async () => {
    const session = { withTransaction: jest.fn(async callback => callback()), endSession: jest.fn(async () => {}) }
    sessions.push(session); return session
  })
  indexesSpy = jest.spyOn(WebResearchRun.collection, 'indexes').mockResolvedValue(
    WebResearchRun.schema.indexes().map(([key, options]) => ({ key, ...options })))
  findOneSpy = jest.spyOn(WebResearchRun, 'findOne').mockImplementation(filter => query(() => rows.find(row => matches(row, filter)) || null))
  findSpy = jest.spyOn(WebResearchRun, 'find').mockImplementation(filter => query(() => rows.filter(row => matches(row, filter))))
  createSpy = jest.spyOn(WebResearchRun, 'create').mockImplementation(async candidates => candidates.map(candidate => {
    const doc = new WebResearchRun(candidate)
    const error = doc.validateSync()
    if (error) throw error
    rows.push(clone(doc.toObject()))
    return doc
  }))
  updateSpy = jest.spyOn(WebResearchRun, 'updateOne').mockImplementation(async (filter, update) => {
    const row = rows.find(item => matches(item, filter))
    if (!row) return { modifiedCount: 0 }
    Object.assign(row, clone(update.$set || {}))
    if (update.$addToSet?.requestKeys && !row.requestKeys.includes(update.$addToSet.requestKeys)) row.requestKeys.push(update.$addToSet.requestKeys)
    if (update.$push?.publications) row.publications.push(clone(update.$push.publications))
    return { modifiedCount: 1 }
  })
  auditLog.mockImplementation(async event => {
    const entry = { ...clone(event), _id: new mongoose.Types.ObjectId(), verifySignature: () => true }
    audits.set(String(entry._id), entry); return entry
  })
  auditFindOne.mockImplementation(filter => {
    const chain = { session: () => chain, maxTimeMS: async () => {
      const entry = audits.get(String(filter._id))
      return entry && matches(entry, filter) ? entry : null
    } }
    return chain
  })
  saveBrief.mockImplementation(async ({ inputs, receiptTransaction }) => {
    const unitSession = await mongoose.startSession()
    let replay
    try {
      await unitSession.withTransaction(async () => {
        replay = await receiptTransaction.before(unitSession)
        if (replay) return
        const fresh = { ...runtime(), framework_state: { ...runtime().framework_state,
          evidence_pack: { ...(runtime().framework_state.evidence_pack || {}), inputs: clone(inputs) } } }
        await receiptTransaction.after(unitSession, fresh, { _id: '666666666666666666666666' })
        currentRuntime = fresh
      })
    } finally { await unitSession.endSession() }
    return replay ? { replayedReceipt: replay } : runtime()
  })
})
afterEach(async () => {
  for (const item of pending) item.resolve(clone(providerResult))
  await flush()
  jest.restoreAllMocks()
  if (initialEnv === undefined) delete process.env.APP_ENV
  else process.env.APP_ENV = initialEnv
})
const prepareUnchangedBrief = () => {
  currentRuntime.framework_state.evidence_pack = { inputs: storedBrief() }
  saveBrief.mockResolvedValue({ briefUnchanged: true, runtime: runtime() })
}

test('passes the admitted frozen provider instance from discovery into exact source selection without redispatch', async () => {
  await startWebResearch(args()); await flush()
  pending[0].resolve(clone(providerResult)); await flush()
  expect(providerFactory).toHaveBeenCalledTimes(1)
  expect(completeResearch).toHaveBeenCalledTimes(1)
  expect(completeResearch.mock.calls[0][4]).toBe(provider)
  expect(research).toHaveBeenCalledTimes(1)
})

describe('durable web research admission unit contract', () => {
  test('keeps K1 and deduplicated K2 aliases after terminal completion without dispatching again', async () => {
    const first = await startWebResearch(args())
    await flush()
    const second = await startWebResearch(args(keys[1]))
    expect(second).toMatchObject({ replay: true, run: { runId: first.run.runId, attemptId: first.run.attemptId } })
    expect(rows[0].requestKeys).toEqual([keys[0], keys[1]])
    expect(research).toHaveBeenCalledTimes(1)
    pending[0].resolve(clone(providerResult)); await flush()
    expect(rows[0]).toMatchObject({ status: 'SUCCEEDED', active: false })
    readConfig.mockReturnValue({ ready: false, reason: 'PROVIDER_NOT_CONFIGURED' })
    for (const key of keys.slice(0, 2)) {
      const replay = await startWebResearch(args(key))
      expect(replay).toMatchObject({ replay: true, run: { status: 'SUCCEEDED', runId: first.run.runId, attemptId: first.run.attemptId } })
      expect((await getWebResearchRuns({ ...args(), query: { requestKey: key } })).run.runId).toBe(first.run.runId)
    }
    expect(research).toHaveBeenCalledTimes(1)
    expect(createSpy).toHaveBeenCalledTimes(1)
    const admission = auditLog.mock.calls.find(([event]) => event.diff.phase === 'ADMITTED')
    expect(admission[0]).toMatchObject({ resourceId: ids.runtime, scope: { runtimeInstanceId: ids.runtime,
      customerId: ids.customer, tenantId: ids.tenant }, diff: { inputHash: researchHash(JSON.stringify(rows[0].input)) } })
    expect(admission[1]).toMatchObject({ session: sessions[0], throwOnError: true })
  })
  test('rejects the same request key with changed input rather than dispatching another task', async () => {
    await startWebResearch(args()); await flush()
    const changed = args(); changed.payload.input.researchBrief = 'A different question.'
    await expect(startWebResearch(changed)).rejects.toEqual(refusal('REQUEST_KEY_CONFLICT'))
    expect(research).toHaveBeenCalledTimes(1); expect(createSpy).toHaveBeenCalledTimes(1)
  })
  test('returns the original exact replay without overwriting a subsequently saved brief', async () => {
    const first = await startWebResearch(args()); await flush()
    pending[0].resolve(clone(providerResult)); await flush()
    currentRuntime.framework_state.evidence_pack.inputs.notes = 'A later explicitly saved brief.'
    saveBrief.mockClear()
    const replay = await startWebResearch(args())
    expect(replay).toMatchObject({ replay: true, run: { runId: first.run.runId, attemptId: first.run.attemptId } })
    expect(currentRuntime.framework_state.evidence_pack.inputs.notes).toBe('A later explicitly saved brief.')
    expect(saveBrief).not.toHaveBeenCalled(); expect(research).toHaveBeenCalledTimes(1)
  })
  test('admits distinct active fingerprints instead of applying a global active-run restriction', async () => {
    await startWebResearch(args())
    const changed = args(keys[1]); changed.payload.input.categories = ['SEARCH']
    await startWebResearch(changed); await flush()
    expect(rows).toHaveLength(2); expect(rows.every(row => row.active)).toBe(true)
    expect(rows[0].fingerprint).not.toBe(rows[1].fingerprint)
    expect(research).toHaveBeenCalledTimes(2)
    const [fields, options] = WebResearchRun.schema.indexes().find(([, value]) => value.name === 'unique_inflight_web_research')
    expect(fields).toEqual({ customerId: 1, tenantId: 1, runtimeInstanceId: 1, actorUserId: 1, fingerprint: 1 })
    expect(options).toMatchObject({ unique: true, partialFilterExpression: { active: true } })
  })
  test.each(['permission', 'foreign scope', 'shared user selected customer', 'locked', 'immutable', 'isolation', 'inactive'])(
    'rejects %s before admission and provider dispatch', async branch => {
    const selected = args()
    if (branch === 'permission') permission.mockRejectedValue(webResearchError('PERMISSION_DENIED', {}, 403))
    if (branch === 'foreign scope' || branch === 'shared user selected customer') {
      selected.scopes = { customerId: ids.other, tenantId: ids.tenant }
      permission.mockImplementation(async ({ scopes, runtime: actual }) => {
        if (scopes.customerId !== actual.customerId) throw webResearchError('SCOPE_DENIED', {}, 403)
      })
    }
    if (branch === 'locked') locked.mockReturnValue(true)
    if (branch === 'immutable') immutable.mockReturnValue(true)
    if (branch === 'isolation') assertIsolation.mockImplementation(() => { throw webResearchError('ISOLATION_DENIED', {}, 403) })
    if (branch === 'inactive') getRuntimeInstance.mockResolvedValue({ ...runtime(), status: 'SUPERSEDED' })
    await expect(startWebResearch(selected)).rejects.toThrow()
    expect(permission).toHaveBeenCalledWith(expect.objectContaining({ permission: 'VMF_UPDATE', scopes: selected.scopes }))
    expect(createSpy).not.toHaveBeenCalled(); expect(research).not.toHaveBeenCalled(); expect(auditLog).not.toHaveBeenCalled()
    })
  test('rechecks permission inside admission rather than treating initial permission as permanent', async () => {
    prepareUnchangedBrief()
    permission.mockResolvedValueOnce(undefined).mockRejectedValueOnce(webResearchError('PERMISSION_DENIED', {}, 403))
    await expect(startWebResearch(args())).rejects.toEqual(refusal('PERMISSION_DENIED'))
    expect(createSpy).not.toHaveBeenCalled(); expect(research).not.toHaveBeenCalled()
  })
  test('rejects a changed revision binding before admission', async () => {
    prepareUnchangedBrief()
    getRuntimeInstance.mockResolvedValueOnce(runtime()).mockResolvedValueOnce({ ...runtime(), revision: { number: 2 } })
    await expect(startWebResearch(args())).rejects.toEqual(refusal('REVISION_CHANGED'))
    expect(createSpy).not.toHaveBeenCalled(); expect(research).not.toHaveBeenCalled()
  })
  test('rechecks permission before provider dispatch after admission has completed', async () => {
    prepareUnchangedBrief()
    permission.mockResolvedValueOnce(undefined).mockResolvedValueOnce(undefined)
      .mockRejectedValue(webResearchError('PERMISSION_DENIED', {}, 403))
    await startWebResearch(args()); await flush()
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ active: false, status: 'FAILED', reason: 'WEB_RESEARCH_PERMISSION_DENIED' })
    expect(research).not.toHaveBeenCalled()
  })
  test('resolves the E11000 branch through exact-request lookup without dispatching a second task', async () => {
    // A query-double witness for the conflict handler, not an actual index race.
    createSpy.mockImplementationOnce(async ([candidate]) => {
      rows.push(clone(candidate))
      throw Object.assign(new Error('unit duplicate index branch'), { code: 11000 })
    })
    const replay = await startWebResearch(args())
    expect(replay).toMatchObject({ replay: true, run: { runId: rows[0].runId, attemptId: rows[0].attemptId } })
    expect(research).not.toHaveBeenCalled()
    expect(findOneSpy.mock.calls.some(([filter]) => filter.requestKeys === keys[0] && filter.actorUserId === ids.actor)).toBe(true)
  })
  test('does not dispatch when the required admission audit rejects', async () => {
    auditLog.mockRejectedValue(new Error('unit audit unavailable'))
    await expect(startWebResearch(args())).rejects.toThrow('unit audit unavailable')
    expect(createSpy).not.toHaveBeenCalled(); expect(research).not.toHaveBeenCalled()
    expect(sessions[0].endSession).toHaveBeenCalledTimes(1)
  })
  test('does not dispatch when an admission audit has no valid signature', async () => {
    auditLog.mockResolvedValue({ _id: new mongoose.Types.ObjectId(), verifySignature: () => false })
    await expect(startWebResearch(args())).rejects.toEqual(refusal('AUDIT_UNAVAILABLE'))
    expect(createSpy).not.toHaveBeenCalled(); expect(research).not.toHaveBeenCalled()
  })
  test('does not dispatch after a committed-but-unverified brief save and seals only the failed admission', async () => {
    const save = saveBrief.getMockImplementation()
    saveBrief.mockImplementationOnce(async options => {
      await save(options)
      throw Object.assign(webResearchError('ADMISSION_FINALIZATION_UNVERIFIED', {}, 503), {
        details: { sourceMutationCommitted: true },
      })
    })
    await expect(startWebResearch(args())).rejects.toMatchObject({
      code: 'WEB_RESEARCH_ADMISSION_FINALIZATION_UNVERIFIED', details: { sourceMutationCommitted: true },
    })
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ active: false, status: 'FAILED', reason: 'ADMISSION_FINALIZATION_UNVERIFIED' })
    expect(research).not.toHaveBeenCalled(); expect(completeResearch).not.toHaveBeenCalled()
    expect((await getWebResearchRuns({ ...args(), runId: rows[0].runId })).run.status).toBe('FAILED')
  })
  test('does not record a terminal success when terminal audit persistence rejects', async () => {
    const write = auditLog.getMockImplementation()
    auditLog.mockImplementation((event, options) => event.diff.phase === 'TERMINAL'
      ? Promise.reject(new Error('unit terminal audit unavailable')) : write(event, options))
    await startWebResearch(args()); await flush()
    pending[0].resolve(clone(providerResult)); await flush()
    expect(rows[0]).toMatchObject({ status: 'RUNNING', active: true })
    expect(rows[0].terminalAuditId).toBeUndefined()
    expect(updateSpy.mock.calls.some(([, update]) => update.$set?.status === 'SUCCEEDED')).toBe(false)
    expect(logError).toHaveBeenCalledWith({ runId: rows[0].runId }, expect.any(String))
  })
  test('expires the run and fences a late provider result without claiming a remote stop', async () => {
    const first = await startWebResearch(args()); await flush()
    rows[0].deadlineAt = new Date(Date.now() - 1).toISOString()
    const detail = await getWebResearchRuns({ ...args(), runId: first.run.runId })
    expect(detail.run).toMatchObject({ active: false, status: 'INTERRUPTED', result: null,
      reason: 'DEADLINE_EXPIRED_PROVIDER_OUTCOME_UNKNOWN' })
    expect(pending[0].signal.aborted).toBe(true)
    const terminal = clone(rows[0])
    pending[0].resolve(clone(providerResult)); await flush()
    expect(rows[0]).toEqual(terminal)
    expect(research).toHaveBeenCalledTimes(1)
  })
  test('expiry seals the newer transactional progress rather than overwriting it with a stale reader snapshot', async () => {
    const first = await startWebResearch(args()); await flush()
    rows[0].deadlineAt = new Date(Date.now() - 1).toISOString()
    rows[0].result = { phase: 'SOURCE_SAVED', count: 1 }
    const newerProgress = { phase: 'ORIGINAL_RETAINED', count: 2, sourceIds: ['unit-source'] }
    findSpy.mockImplementationOnce(filter => query(() => {
      const stale = clone(rows.filter(row => matches(row, filter)))
      rows[0].result = clone(newerProgress)
      return stale
    }))
    const detail = await getWebResearchRuns({ ...args(), runId: first.run.runId })
    expect(detail.run).toMatchObject({ status: 'INTERRUPTED', result: newerProgress,
      reason: 'DEADLINE_EXPIRED_PROVIDER_OUTCOME_UNKNOWN' })
    expect(rows[0].resultHash).toBe(researchHash(JSON.stringify(newerProgress)))
    expect(audits.get(String(rows[0].terminalAuditId)).diff.resultHash).toBe(rows[0].resultHash)
  })
  test('does not seal a success after the execution owner token changes', async () => {
    await startWebResearch(args()); await flush()
    rows[0].ownerToken = keys[2]
    pending[0].resolve(clone(providerResult)); await flush()
    expect(rows[0]).toMatchObject({ active: true, status: 'RUNNING' })
    expect(auditLog.mock.calls.filter(([event]) => event.diff.phase === 'TERMINAL')).toHaveLength(0)
  })
  test('keeps a result arriving beyond its deadline out of the success receipt', async () => {
    await startWebResearch(args()); await flush()
    rows[0].deadlineAt = new Date(Date.now() - 1).toISOString()
    pending[0].resolve(clone(providerResult)); await flush()
    expect(rows[0]).toMatchObject({ active: true, status: 'RUNNING' })
    expect(auditLog.mock.calls.filter(([event]) => event.diff.phase === 'TERMINAL')).toHaveLength(0)
  })
  test('projects only safe durable run fields and preserves discovery-only qualification', async () => {
    const first = await startWebResearch(args()); await flush()
    pending[0].resolve(clone(providerResult)); await flush()
    const detail = await getWebResearchRuns({ ...args(), runId: first.run.runId })
    expect(Object.keys(detail.run).sort()).toEqual(['contractVersion', 'runId', 'attemptId', 'scope', 'status', 'active', 'input',
      'provider', 'model', 'createdAt', 'deadlineAt', 'completedAt', 'result', 'reason', 'admissionAuditId', 'terminalAuditId'].sort())
    expect(detail.run.result.evidenceStatus).toBe('DISCOVERY_ONLY')
    expect(JSON.stringify(detail)).not.toMatch(/ownerToken|requestKeys|fingerprint|binding|UNIT_ONLY_PRIVATE_KEY/)
  })
  test('does not store arbitrary provider error messages in a failed receipt', async () => {
    await startWebResearch(args()); await flush()
    pending[0].reject(new Error('PRIVATE_PROVIDER_MESSAGE')); await flush()
    const detail = await getWebResearchRuns({ ...args(), runId: rows[0].runId })
    expect(detail.run).toMatchObject({ status: 'FAILED', reason: 'EXECUTION_FAILED', result: {} })
    expect(JSON.stringify(detail)).not.toContain('PRIVATE_PROVIDER_MESSAGE')
  })
  test('rejects an unverified admission audit on normal read', async () => {
    await startWebResearch(args()); await flush()
    audits.get(String(rows[0].admissionAuditId)).verifySignature = () => false
    await expect(getWebResearchRuns({ ...args(), runId: rows[0].runId })).rejects.toEqual(refusal('RECEIPT_UNVERIFIED'))
  })
  test('rejects terminal result tampering instead of returning a successful receipt', async () => {
    await startWebResearch(args()); await flush()
    pending[0].resolve(clone(providerResult)); await flush()
    rows[0].result.discoveries = [{ url: 'https://example.org/changed' }]
    await expect(getWebResearchRuns({ ...args(), runId: rows[0].runId })).rejects.toEqual(refusal('RECEIPT_UNVERIFIED'))
  })
  test.each(['input', 'provider', 'model', 'reason', 'active'])('rejects %s receipt tampering on the actual normal reader', async field => {
    await startWebResearch(args()); await flush()
    pending[0].resolve(clone(providerResult)); await flush()
    if (field === 'input') rows[0].input.researchBrief = 'A forged brief after admission.'
    if (field === 'provider') rows[0].provider = 'FORGED_PROVIDER'
    if (field === 'model') rows[0].model = 'forged-model'
    if (field === 'reason') rows[0].reason = 'FORGED_TERMINAL_REASON'
    if (field === 'active') rows[0].active = true
    await expect(getWebResearchRuns({ ...args(), runId: rows[0].runId })).rejects.toEqual(refusal('RECEIPT_UNVERIFIED'))
  })
  test('requires the exact maintained indexes before admission', async () => {
    indexesSpy.mockResolvedValue(WebResearchRun.schema.indexes().slice(1).map(([key, options]) => ({ key, ...options })))
    await expect(startWebResearch(args())).rejects.toEqual(refusal('STORAGE_NOT_READY'))
    expect(createSpy).not.toHaveBeenCalled(); expect(research).not.toHaveBeenCalled()
  })
  test('rejects an incorrectly scoped active-fingerprint index rather than silently accepting storage readiness', async () => {
    const indexes = WebResearchRun.schema.indexes().map(([key, options]) => ({ key: { ...key }, ...options }))
    delete indexes.find(value => value.name === 'unique_inflight_web_research').key.fingerprint
    indexesSpy.mockResolvedValue(indexes)
    await expect(requireWebResearchStorage()).rejects.toEqual(refusal('STORAGE_NOT_READY'))
  })
  test('request-key recovery is actor-scoped and returns null for another actor', async () => {
    const first = await startWebResearch(args()); await flush()
    expect((await getWebResearchRuns({ ...args(), query: { requestKey: keys[0] } })).run.runId).toBe(first.run.runId)
    expect(await getWebResearchRuns({ ...args(), actorUserId: ids.other, query: { requestKey: keys[0] } })).toEqual({ run: null })
    expect(findSpy).toHaveBeenLastCalledWith(expect.objectContaining({ actorUserId: ids.other, requestKeys: keys[0],
      customerId: ids.customer, tenantId: ids.tenant, runtimeInstanceId: ids.runtime }))
    expect(permission).toHaveBeenLastCalledWith(expect.objectContaining({ actorUserId: ids.other, permission: 'VMF_VIEW' }))
  })
  test('returns a not-found error for an unknown scoped run', async () => {
    await expect(getWebResearchRuns({ ...args(), runId: keys[2] })).rejects.toEqual(refusal('RUN_NOT_FOUND'))
    expect(findOneSpy).not.toHaveBeenCalled()
  })
  test('rejects malformed input before reading storage or calling a provider', async () => {
    const invalid = args(); invalid.payload.input.categories = ['LINKEDIN']
    await expect(startWebResearch(invalid)).rejects.toEqual(refusal('INPUT_INVALID'))
    expect(indexesSpy).not.toHaveBeenCalled(); expect(research).not.toHaveBeenCalled()
  })
  test('does not admit a new task outside Development', async () => {
    process.env.APP_ENV = 'production'
    await expect(startWebResearch(args())).rejects.toEqual(refusal('ENVIRONMENT_UNAVAILABLE'))
    expect(getRuntimeInstance).not.toHaveBeenCalled(); expect(research).not.toHaveBeenCalled()
  })
})

describe('signed publication receipt bindings (unit signature dependency)', () => {
  const recordReceipt = async () => {
    await startWebResearch(args()); await flush()
    const row = clone(rows[0]), sourceId = `website_${row.runId}_0`
    const contributionHash = originalHash({ phase: 'SOURCE', sourceId })
    const transaction = webResearchPublicationTransaction(args(), row, 'SOURCE', contributionHash, sourceId)
    const saveAudit = await auditLog({ actorUserId: ids.actor, action: 'RUNTIME_STATE_MUTATED',
      resourceId: ids.runtime, scope: { customerId: ids.customer, tenantId: ids.tenant },
      diff: { webResearchPublication: { runId: row.runId, phase: 'SOURCE', contributionHash,
        sourceIds: [sourceId], evidenceObjectIds: [] } } })
    const session = sessions[0]
    await transaction.after(session, { stateVersion: 'rsv2:33333333-3333-4333-8333-333333333333',
      updatedAt: '2026-11-27T18:00:00.000Z' }, saveAudit)
    return { transaction, receipt: rows[0].publications[0], saveAudit, session }
  }
  test('reads a phase receipt only when both the phase hash and root publication binding verify', async () => {
    const { transaction, receipt, session } = await recordReceipt()
    const { auditId, ...signed } = receipt
    expect(audits.get(auditId).diff.receiptHash).toBe(originalHash(signed))
    expect(await transaction.readReplay()).toEqual(receipt)
    expect(await transaction.before(session)).toEqual(receipt)
  })
  test.each(['phase receipt', 'root source IDs'])('rejects tampered %s instead of replaying an unverified publication', async target => {
    const { transaction, receipt, saveAudit } = await recordReceipt()
    if (target === 'phase receipt') receipt.stateVersion = 'rsv2:44444444-4444-4444-8444-444444444444'
    else saveAudit.diff.webResearchPublication.sourceIds = ['unrelated-source']
    await expect(transaction.readReplay()).rejects.toEqual(refusal('RECEIPT_UNVERIFIED'))
  })
})

describe('mounted web research controller dependency guards (unit scope resolver)', () => {
  const app = () => {
    const instance = express(); instance.use(express.json())
    instance.use((req, res, next) => { req.context = { userId: ids.actor }; req.requestId = 'unit-http-request';
      req.scopes = args().scopes; next() })
    instance.post('/:runtimeInstanceId/web-research-runs', validateWebResearchQuery, validateWebResearchStart, createWebResearchRun)
    instance.get('/:runtimeInstanceId/web-research-runs', validateWebResearchQuery, readWebResearchRuns)
    instance.use((error, req, res, next) => { void next; res.status(error.status || 500).json({ error: { code: error.code || 'UNIT_DEPENDENCY_REJECTED' } }) })
    return instance
  }
  const url = `/${ids.runtime}/web-research-runs?customerId=${ids.customer}&tenantId=${ids.tenant}`
  test.each(['runtime', 'permission'])('propagates a rejected %s dependency through the actual controller without empty success', async dependency => {
    const error = webResearchError('DEPENDENCY_UNAVAILABLE', {}, 503)
    if (dependency === 'runtime') getRuntimeInstance.mockRejectedValue(error)
    else permission.mockRejectedValue(error)
    const response = await request(app()).post(url).send(args().payload)
    expect(response.status).toBe(503)
    expect(response.body.error).toMatchObject({ code: 'WEB_RESEARCH_DEPENDENCY_UNAVAILABLE',
      details: { reason: 'DEPENDENCY_UNAVAILABLE' }, requestId: 'unit-http-request' })
    expect(response.body.data).toBeUndefined(); expect(createSpy).not.toHaveBeenCalled(); expect(research).not.toHaveBeenCalled()
  })
  test('validates request-key recovery query before the actual controller read', async () => {
    const response = await request(app()).get(`${url}&requestKey=invalid`)
    expect(response.status).toBe(422)
    expect(getRuntimeInstance).not.toHaveBeenCalled(); expect(research).not.toHaveBeenCalled()
  })
})
