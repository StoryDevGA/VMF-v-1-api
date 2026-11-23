import { afterEach, expect, jest, test } from '@jest/globals'
import { performance } from 'node:perf_hooks'
import { createHash } from 'node:crypto'
const registration = await import('../constants/publicResearchFixtureBindings.js')
const bindings = []
jest.unstable_mockModule('../constants/publicResearchFixtureBindings.js', () => ({ ...registration, PUBLIC_RESEARCH_COVERAGE_BINDINGS: bindings }))
const env = await import('../config/env.js')
jest.unstable_mockModule('../config/env.js', () => ({ default: { ...env.default, nodeEnv: 'test', appEnv: 'development' } }))
const { loadCoverageFixture, verifyCoverageFixtureScope, buildCoverageFixturePlan } = await import('../services/publicResearchFixtureService.js')
const { executePublicResearchOperations } = await import('../services/publicResearchOrchestrationService.js')
const { readAcquiredWebsiteOriginal } = await import('../services/discoveryIntelligenceService.js')
const { validatePublicResearchPlan, publicResearchSelectorSchema, publicResearchHash, publicResearchInputDescriptors,
  initialPublicResearchState, publicResearchLedgerHash, validatePublicResearchState, buildPublicResearchPlan,
  publicResearchOperatingPolicySchema } = await import('../services/publicResearchContract.js')
const actorUserId = '444444444444444444444444', now = new Date().toISOString()
const runtime = { _id: '111111111111111111111111', customerId: '222222222222222222222222', tenantId: '333333333333333333333333',
  runtimeInstanceKey: 'synthetic-coverage', stateVersion: 'rsv2:11111111-1111-4111-8111-111111111111', updatedAt: now }
const asset = await loadCoverageFixture()
const configuration = { configurationVersion: '22222222-2222-4222-8222-222222222222', configurationHash: `sha256:${'a'.repeat(64)}`,
  basisStateVersion: runtime.stateVersion, basisUpdatedAt: now, coverage: 'STANDARD',
  settings: { startingUrls: [asset.pages[0].url], sources: ['WEBSITE'] } }
const execution = () => ({ asset, configuration, plan: buildCoverageFixturePlan({ asset, configuration, runtimeInstance: runtime,
  actorUserId, requestKey: '33333333-3333-4333-8333-333333333333' }) })
const context = () => ({ runId: '44444444-4444-4444-8444-444444444444', executionAttemptId: '55555555-5555-4555-8555-555555555555' })
afterEach(() => { bindings.splice(0); jest.restoreAllMocks() })

test('the exact byte-pinned manifest is separate from the one-page fixture and grants no scope', () => {
  expect(asset.pages).toHaveLength(2)
  expect(asset.pages[0].html).toContain('href="/about"')
  expect(() => verifyCoverageFixtureScope({ runtimeInstance: runtime, actorUserId })).toThrow()
  expect(publicResearchSelectorSchema.safeParse({ mode: 'OFFLINE', fixture: registration.PUBLIC_RESEARCH_COVERAGE_FIXTURE }).success).toBe(true)
  expect(publicResearchSelectorSchema.safeParse({ mode: 'LIVE', fixture: registration.PUBLIC_RESEARCH_COVERAGE_FIXTURE }).success).toBe(false)
})
test('fixture scope requires one exact registered actor, revision, scope and manifest', () => {
  const row = { scope: { customerId: runtime.customerId, tenantId: runtime.tenantId, runtimeInstanceId: runtime._id },
    revisionId: runtime.runtimeInstanceKey, actorUserId, manifestHash: registration.PUBLIC_RESEARCH_COVERAGE_FIXTURE.fixtureFileSha256 }
  bindings.push(row)
  expect(() => verifyCoverageFixtureScope({ runtimeInstance: runtime, actorUserId })).not.toThrow()
  expect(() => verifyCoverageFixtureScope({ runtimeInstance: runtime, actorUserId: '555555555555555555555555' })).toThrow()
  expect(() => verifyCoverageFixtureScope({ runtimeInstance: { ...runtime, tenantId: runtime._id }, actorUserId })).toThrow()
  bindings.push(row); expect(() => verifyCoverageFixtureScope({ runtimeInstance: runtime, actorUserId })).toThrow()
})
test.each(['version', 'mode', 'fixture', 'categories', 'url', 'budget'])('a forged %s cannot widen the v2 fixture plan', field => {
  const plan = execution().plan
  if (field === 'version') plan.contractVersion = 'public-research-planner.v1'
  if (field === 'mode') plan.mode = 'LIVE'
  if (field === 'fixture') plan.fixture.fixtureFileSha256 = 'f'.repeat(64)
  if (field === 'categories') plan.selectedCategories.push('SEARCH')
  if (field === 'url') plan.approvedDiscoveryUrls[0] = 'https://other.example/'
  if (field === 'budget') plan.limits.maxTotalBytes++
  const { planHash: _hash, ...body } = plan; plan.planHash = publicResearchHash(body)
  expect(() => validatePublicResearchPlan(plan)).toThrow()
})
test('the native worker reserves and confirms each distinct original serially without DNS or fetch', async () => {
  const fetch = jest.spyOn(globalThis, 'fetch').mockImplementation(() => { throw Error('No network') })
  globalThis.__STORYLINEOS_DISCOVERY_DNS_LOOKUP__ = jest.fn(() => { throw Error('No DNS') })
  const events = [], run = context(), complete = jest.fn(async (index, patch) => {
    events.push(`record:${index}`); expect(patch.outcome).toBe('SUCCEEDED'); expect(patch.receipt.bodyComplete).toBe(true)
  })
  try {
    const result = await executePublicResearchOperations({ context: run, execution: execution(),
      reserve: async input => { events.push(`reserve:${input.inputIndex}`); expect(input.requestDescriptor.url).toBe(asset.pages[input.inputIndex].url) },
      complete, assertActive: async () => {} })
    expect(events).toEqual(['reserve:0', 'record:0', 'reserve:1', 'record:1'])
    expect(result.captures.size).toBe(2)
    for (const [index, material] of [...result.captures.values()].entries()) {
      expect(readAcquiredWebsiteOriginal(material).bytes.toString()).toBe(asset.pages[index].html)
      expect(material.source.sourceCapture.captureReceipt).toMatchObject({ runId: run.runId, attemptId: run.executionAttemptId, inputIndex: index })
    }
    expect(publicResearchInputDescriptors(execution().plan).map(row => row.kind)).toEqual(['WEBSITE', 'WEBSITE'])
    expect(fetch).not.toHaveBeenCalled(); expect(globalThis.__STORYLINEOS_DISCOVERY_DNS_LOOKUP__).not.toHaveBeenCalled()
  } finally { delete globalThis.__STORYLINEOS_DISCOVERY_DNS_LOOKUP__ }
})
test.each(['reserve', 'record'])('a failed %s cannot dispatch the next page', async stage => {
  const reserve = jest.fn(async () => { if (stage === 'reserve') throw Error('reserve failed') })
  const complete = jest.fn(async () => { throw Error('record failed') })
  await expect(executePublicResearchOperations({ context: context(), execution: execution(), reserve, complete, assertActive: async () => {} })).rejects.toThrow()
  expect(reserve).toHaveBeenCalledTimes(1); expect(complete).toHaveBeenCalledTimes(stage === 'reserve' ? 0 : 1)
})
test('page receipts record distinct elapsed durations instead of cumulative worker time', async () => {
  let clock = 0
  jest.spyOn(performance, 'now').mockImplementation(() => clock)
  const elapsed = []
  await executePublicResearchOperations({ context: context(), execution: execution(), assertActive: async () => {},
    reserve: async input => { clock += input.inputIndex === 0 ? 20 : 30 },
    complete: async (_index, patch) => { elapsed.push(patch.receipt.elapsedMs) } })
  expect(elapsed).toEqual([20, 30])
})
test('deadline expiry after reservation records not-attempted without capture or sibling reservation', async () => {
  let clock = 0
  jest.spyOn(performance, 'now').mockImplementation(() => clock)
  const reserve = jest.fn(async () => { clock = 18001 }), complete = jest.fn()
  await expect(executePublicResearchOperations({ context: context(), execution: execution(), reserve, complete,
    assertActive: async () => {} })).rejects.toThrow()
  expect(reserve).toHaveBeenCalledTimes(1)
  expect(complete).toHaveBeenCalledWith(0, { outcome: 'FAILED', failureReason: 'PUBLIC_RESEARCH_NOT_ATTEMPTED', receipt: null })
})
test.each(['FAILED', 'EMPTY', 'zero-bytes'])('v2 refuses a forged %s capture without weakening failed-transfer observations', kind => {
  const state = initialPublicResearchState(execution().plan), html = asset.pages[0].html
  const contentHash = `sha256:${createHash('sha256').update(html).digest('hex')}`
  const descriptor = { method: 'GET', url: asset.pages[0].url }
  state.operations.push({ ordinal: 0, operationId: `sha256:${'a'.repeat(64)}`, category: 'WEBSITE', inputIndex: 0,
    requestDescriptor: descriptor, requestHash: publicResearchHash(descriptor), reservedCostMicros: 0,
    phase: 'RECORDED', startedAt: now, completedAt: now, outcome: 'SUCCEEDED',
    receipt: { httpStatus: 200, responseText: html, responseTextHash: contentHash, bytesRead: Buffer.byteLength(html),
      elapsedMs: 1, transportOutcome: 'COMPLETE', bodyComplete: true },
    capture: { sourceId: 'synthetic-source', contentHash, evidenceObjectCount: 1 } })
  Object.assign(state, { ledgerSequence: 2, previousLedgerHash: `sha256:${'b'.repeat(64)}`, ledgerAuditId: '1'.repeat(24), ledgerAuditSignatureVersion: 1 })
  state.ledgerHash = publicResearchLedgerHash(state)
  expect(() => validatePublicResearchState(state)).not.toThrow()
  if (kind === 'zero-bytes') state.operations[0].receipt.bytesRead = 0
  else state.operations[0].outcome = kind
  state.ledgerHash = publicResearchLedgerHash(state)
  expect(() => validatePublicResearchState(state)).toThrow()
  const operation = state.operations[0]
  operation.outcome = 'FAILED'; delete operation.capture
  operation.receipt = { ...operation.receipt, responseText: null, responseTextHash: null, bytesRead: 700000,
    bodyComplete: false, transportOutcome: 'LIMIT_EXCEEDED' }
  state.ledgerHash = publicResearchLedgerHash(state)
  expect(() => validatePublicResearchState(state)).not.toThrow()
})
test.each(['v1', 'v2'].flatMap(version => ['startingUrls', 'approvedDiscoveryUrls', 'references'].map(field => [version, field])))('malformed %s plan %s returns the owned rejection instead of a URL exception', (version, field) => {
  const plan = execution().plan
  if (version === 'v1') {
    plan.contractVersion = 'public-research-planner.v1'
    plan.fixture = { fixtureId: 'controlled-public-research.v1', fixtureVersion: 1, fixtureFileSha256: 'a'.repeat(64) }
    const { planHash: _oldHash, ...body } = plan; plan.planHash = publicResearchHash(body)
  }
  expect(() => validatePublicResearchPlan(plan)).not.toThrow()
  if (field === 'references') plan.references[0].url = 'https://['
  else plan[field][0] = 'https://['
  const { planHash: _oldHash, ...body } = plan; plan.planHash = publicResearchHash(body)
  expect(() => validatePublicResearchPlan(plan)).toThrow(expect.objectContaining({ status: 409, code: 'CONFLICT',
    details: { reason: 'PUBLIC_RESEARCH_PLAN_UNVERIFIED' } }))
})
test.each(['not-url', 'https://['])('malformed policy URL %s returns the owned policy rejection', value => {
  const plan = execution().plan
  const policy = { ...Object.fromEntries(Object.keys(publicResearchOperatingPolicySchema.shape)
    .filter(key => Object.hasOwn(plan, key)).map(key => [key, plan[key]])),
  contractVersion: 'public-research-operating-policy.v1', environment: 'DEVELOPMENT_TEST', approvedStartingUrls: [...plan.startingUrls] }
  const build = () => buildPublicResearchPlan({ policy, configuration, runtime, actorUserId, requestKey: plan.releaseId, mode: 'OFFLINE' })
  expect(build).not.toThrow()
  policy.approvedStartingUrls[0] = value
  expect(build).toThrow(expect.objectContaining({ status: 409, code: 'CONFLICT',
    details: { reason: 'PUBLIC_RESEARCH_POLICY_UNAVAILABLE' } }))
})
