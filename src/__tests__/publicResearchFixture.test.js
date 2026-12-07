import { afterEach, expect, jest, test } from '@jest/globals'
import { createHash } from 'node:crypto'
const registration = await import('../constants/publicResearchFixtureBindings.js')
const bindings = [], categoryBindings = []
jest.unstable_mockModule('../constants/publicResearchFixtureBindings.js', () => ({ ...registration,
  PUBLIC_RESEARCH_COVERAGE_BINDINGS: bindings, PUBLIC_RESEARCH_CATEGORY_BINDINGS: categoryBindings }))
const env = await import('../config/env.js')
jest.unstable_mockModule('../config/env.js', () => ({ default: { ...env.default, nodeEnv: 'test', appEnv: 'development' } }))
const { loadCoverageFixture, verifyCoverageFixtureScope, buildCoverageFixturePlan } = await import('../services/publicResearchFixtureService.js')
const { validatePublicResearchPlan, publicResearchSelectorSchema, publicResearchHash, publicResearchInputDescriptors,
  initialPublicResearchState, publicResearchLedgerHash, validatePublicResearchState, buildPublicResearchPlan,
  publicResearchOperatingPolicySchema, buildPublicResearchOutcomes } = await import('../services/publicResearchContract.js')
const actorUserId = '444444444444444444444444', now = new Date().toISOString()
const runtime = { _id: '111111111111111111111111', customerId: '222222222222222222222222', tenantId: '333333333333333333333333',
  runtimeInstanceKey: 'synthetic-coverage', stateVersion: 'rsv2:11111111-1111-4111-8111-111111111111', updatedAt: now }
const asset = await loadCoverageFixture()
const categoryAsset = await loadCoverageFixture(registration.PUBLIC_RESEARCH_CATEGORY_FIXTURE)
const configuration = { configurationVersion: '22222222-2222-4222-8222-222222222222', configurationHash: `sha256:${'a'.repeat(64)}`,
  basisStateVersion: runtime.stateVersion, basisUpdatedAt: now, coverage: 'STANDARD',
  settings: { startingUrls: [asset.pages[0].url], sources: ['WEBSITE'] } }
const execution = () => ({ asset, configuration, plan: buildCoverageFixturePlan({ asset, configuration, runtimeInstance: runtime,
  actorUserId, requestKey: '33333333-3333-4333-8333-333333333333' }) })
// Unit-only historical row constructor, not an executable application plan factory.
const historicalCategoryPlan = () => {
  const { planHash: _old, ...body } = execution().plan
  const plan = { ...body, contractVersion: 'public-research-planner.v3',
    selectedCategories: ['WEBSITE', 'GITHUB', 'NEWS'], fixture: registration.PUBLIC_RESEARCH_CATEGORY_FIXTURE,
    limits: { ...body.limits, maxPages: 4, maxTotalBytes: categoryAsset.limits.maxTotalBytes } }
  return { ...plan, planHash: publicResearchHash(plan) }
}
const historicalCategoryState = () => {
  const plan = historicalCategoryPlan()
  const operations = categoryAsset.pages.map((page, index) => {
    const requestDescriptor = { method: 'GET', url: page.url }, contentHash = 'sha256:' + createHash('sha256').update(page.html).digest('hex')
    return { category: page.category, inputIndex: index, ordinal: index, operationId: 'sha256:' + 'a'.repeat(64),
      requestDescriptor, requestHash: publicResearchHash(requestDescriptor), reservedCostMicros: 0,
      phase: 'RECORDED', startedAt: now, completedAt: now, outcome: 'SUCCEEDED',
      receipt: { httpStatus: 200, transportOutcome: 'COMPLETE', bodyComplete: true, responseText: page.html,
        responseTextHash: contentHash, bytesRead: Buffer.byteLength(page.html), elapsedMs: 1 },
      capture: { sourceId: 'unit-source-' + index, contentHash, evidenceObjectCount: 1 } }
  })
  const state = { ...initialPublicResearchState(plan), operations, ledgerSequence: 8,
    previousLedgerHash: 'sha256:' + 'b'.repeat(64), ledgerAuditId: '1'.repeat(24), ledgerAuditSignatureVersion: 1 }
  state.ledgerHash = publicResearchLedgerHash(state)
  return state
}
afterEach(() => { bindings.splice(0); categoryBindings.splice(0); jest.restoreAllMocks() })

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
test('v3 has its own four-slot contract and never inherits the v2 registration', () => {
  const entry = { scope: { customerId: runtime.customerId, tenantId: runtime.tenantId, runtimeInstanceId: runtime._id },
    revisionId: runtime.runtimeInstanceKey, actorUserId, manifestHash: registration.PUBLIC_RESEARCH_COVERAGE_FIXTURE.fixtureFileSha256 }
  bindings.push(entry)
  expect(() => verifyCoverageFixtureScope({ runtimeInstance: runtime, actorUserId, fixture: registration.PUBLIC_RESEARCH_CATEGORY_FIXTURE })).toThrow()
  categoryBindings.push({ ...entry, manifestHash: registration.PUBLIC_RESEARCH_CATEGORY_FIXTURE.fixtureFileSha256 })
  expect(() => verifyCoverageFixtureScope({ runtimeInstance: runtime, actorUserId, fixture: registration.PUBLIC_RESEARCH_CATEGORY_FIXTURE })).not.toThrow()
  const plan = historicalCategoryPlan()
  expect(() => validatePublicResearchPlan(plan)).not.toThrow()
  expect(publicResearchInputDescriptors(plan).map(input => [input.kind, input.inputIndex])).toEqual([['WEBSITE', 0], ['WEBSITE', 1], ['WEBSITE', 2], ['WEBSITE', 3]])
  const { planHash: _old, ...body } = { ...plan, contractVersion: 'public-research-planner.v2' }
  expect(() => validatePublicResearchPlan({ ...body, planHash: publicResearchHash(body) })).toThrow()
})
test('retired v3 cannot be planned; historical receipt readers remain separate', () => {
  expect(() => buildCoverageFixturePlan({ asset: categoryAsset, configuration, runtimeInstance: runtime,
    actorUserId, requestKey: '66666666-6666-4666-8666-666666666666' })).toThrow(expect.objectContaining({
    details: { reason: 'PUBLIC_RESEARCH_FIXTURE_RETIRED' } }))
})
test.each(['slot', 'category', 'body', 'mapping', 'bytes'])('historical v3 reader rejects forged %s receipt data without execution', kind => {
  const state = historicalCategoryState(), operations = state.operations
  expect(() => validatePublicResearchState(state)).not.toThrow()
  const row = { inputs: publicResearchInputDescriptors(state.plan), publicResearch: state }
  expect(buildPublicResearchOutcomes(row, true).map(outcome => outcome.status)).toEqual(['SUCCEEDED', 'SUCCEEDED', 'SUCCEEDED', 'SUCCEEDED'])
  if (kind === 'slot') operations[3].inputIndex = 2
  if (kind === 'category') operations[2].category = 'WEBSITE'
  if (kind === 'body') operations[3].requestDescriptor.method = 'POST'
  if (kind === 'mapping') operations[2].mapping = { snippet: 'Not an original' }
  if (kind === 'bytes') operations[2].receipt.bytesRead = 0
  state.ledgerHash = publicResearchLedgerHash(state)
  expect(() => validatePublicResearchState(state)).toThrow()
})
