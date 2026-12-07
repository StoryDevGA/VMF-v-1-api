import { afterEach, beforeEach, describe, expect, jest, test } from '@jest/globals'
import mongoose from 'mongoose'
import RuntimeInstance from '../models/RuntimeInstance.js'
import AuditLog from '../models/AuditLog.js'
import { PUBLIC_RESEARCH_COVERAGE_FIXTURE } from '../constants/publicResearchFixtureBindings.js'
import { configurationPurpose, researchConfigurationHash } from '../services/researchConfigurationContract.js'

// Unit-only request metadata; no provider/fixture dispatch, DB connection or
// real signature/transaction claim. Historical replay verification stays in its
// maintained owner and is represented by an explicit read boundary here.
const runtimeService = await import('../services/runtimeInstanceService.js')
const controlled = await import('../services/controlledReplayAcquisitionService.js')
const getRuntime = jest.fn(), permission = jest.fn(), fixtureLoad = jest.fn()
const controlledResolve = jest.fn()
const readPolicy = jest.fn()
const acquisition = Object.fromEntries([
  'lookupAcquisitionRequest', 'startAcquisitionRun', 'executeAcquisitionBuild', 'withAcquisitionTransaction',
  'replayRegisteredProviderFreeSearchRequest', 'replayPublicResearchRequest', 'recordAcquisitionTerminal',
  'readCommittedAcquisition', 'handleAcquisitionFailure', 'bindAcquisitionSourceProcessing',
  'assertAcquisitionResearchConfigurationCurrent', 'assertFreshPublicResearchPermission',
].map(key => [key, jest.fn()]))
jest.unstable_mockModule('../services/acquisitionRunService.js', () => ({ ...acquisition,
  ACQUISITION_TRANSACTION_OPTIONS: { readConcern: { level: 'snapshot' }, writeConcern: { w: 'majority' } } }))
jest.unstable_mockModule('../services/runtimeInstanceService.js', () => ({ ...runtimeService,
  getRuntimeInstance: getRuntime, assertRuntimePermission: permission }))
jest.unstable_mockModule('../services/controlledReplayAcquisitionService.js', () => ({ ...controlled,
  loadProviderFreeSearchFixture: fixtureLoad,
  resolveControlledReplayAcquisition: controlledResolve }))
jest.unstable_mockModule('../config/publicResearchProvider.js', () => ({
  readPublicResearchOperatingPolicy: readPolicy }))
const { executeRuntimeAction } = await import('../services/runtimeActionExecutionService.js')
const { getResearchConfiguration, loadResearchConfigurationForReceipt } = await import('../services/researchConfigurationService.js')
const id = digit => digit.repeat(24)
const stamp = '2026-11-27T18:00:00.000Z'
const requestKey = '11111111-1111-4111-8111-111111111111'
const selector = { configurationVersion: '22222222-2222-4222-8222-222222222222',
  configurationHash: 'sha256:' + 'a'.repeat(64), basisStateVersion: 'rsv2:33333333-3333-4333-8333-333333333333' }
const args = payload => ({ runtimeInstanceId: id('3'), actorUserId: id('4'), scopes: { unit: true },
  auditRequest: { requestId: 'unit-legacy-replay' }, actionKey: 'BUILD_EVIDENCE_PACK', payload })
const payloadFor = kind => {
  const payload = { requestKey, expectedUpdatedAt: stamp, acquisitionProfile: 'STANDARD', researchConfiguration: { ...selector } }
  if (kind === 'LIVE') return { ...payload, publicResearch: { mode: 'LIVE', releaseId: requestKey } }
  if (kind === 'OFFLINE coverage') return { ...payload, publicResearch: { mode: 'OFFLINE', fixture: { ...PUBLIC_RESEARCH_COVERAGE_FIXTURE } } }
  if (kind === 'OFFLINE controlled') {
    const { fixtureId, fixtureVersion, fixtureFileSha256 } = controlled.PUBLIC_RESEARCH_FIXTURE
    return { ...payload, publicResearch: { mode: 'OFFLINE', fixture: { fixtureId, fixtureVersion, fixtureFileSha256 } },
      controlledReplay: { bindingId: controlled.PUBLIC_RESEARCH_FIXTURE.controlledBindingId } }
  }
  const { fixtureId, fixtureVersion, fixtureFileSha256 } = controlled.PROVIDER_FREE_SEARCH_FIXTURE
  return { ...payload, providerFreeSearch: { fixtureId, fixtureVersion, fixtureFileSha256 } }
}
const runtime = () => ({ id: id('3'), _id: id('3'), customerId: id('1'), tenantId: id('2'),
  runtimeInstanceKey: 'unit-runtime', runtimeType: 'VALUE_NARRATIVE', stateVersion: selector.basisStateVersion,
  updatedAt: stamp, status: 'ACTIVE', framework_state: {} })
const query = value => {
  const chain = { select: () => chain, session: () => chain, maxTimeMS: () => chain,
    lean: async () => value, then: (resolve, reject) => Promise.resolve(value).then(resolve, reject) }
  return chain
}
const record = () => {
  const context = { companyName: 'Unit company', targetOffer: 'Unit offer', marketRegion: 'United Kingdom', notes: 'Unit external prompt context' }
  const row = { contractVersion: 'public-research-configuration.v1', configurationVersion: selector.configurationVersion,
    scope: { customerId: id('1'), tenantId: id('2'), runtimeInstanceId: id('3'), runtimeInstanceKey: 'unit-runtime' },
    basisStateVersion: selector.basisStateVersion, basisUpdatedAt: stamp, contextSource: 'USER_PREPARED_CONTEXT_BRIEF',
    context, coverage: 'STANDARD', purpose: configurationPurpose(context), settings: { startingUrls: ['https://example.org/'],
      legalEntity: '', countryCode: '', entityIdentifier: '', entityConfirmed: false, ukSubsidiary: false,
      sources: ['WEBSITE', 'SEARCH'], instructions: 'Keep this saved external research instruction.' },
    savedAt: stamp, savedBy: id('4'), saveAuditId: id('5') }
  return { ...row, configurationHash: researchConfigurationHash(row) }
}
let savedConfiguration, savedAudit, rootRead, rootWrite
beforeEach(() => {
  jest.clearAllMocks()
  acquisition.replayPublicResearchRequest.mockResolvedValue(null)
  acquisition.replayRegisteredProviderFreeSearchRequest.mockResolvedValue(null)
  getRuntime.mockImplementation(async () => runtime())
  permission.mockResolvedValue(undefined)
  fixtureLoad.mockImplementation(() => { throw new Error('Unexpected fixture load') })
  savedConfiguration = record()
  savedAudit = { actorUserId: id('4'), diff: { configurationVersion: savedConfiguration.configurationVersion,
    configurationHash: savedConfiguration.configurationHash }, verifySignature: () => true }
  rootRead = jest.spyOn(RuntimeInstance, 'findOne').mockImplementation(() => query({ researchConfiguration: savedConfiguration }))
  rootWrite = jest.spyOn(RuntimeInstance, 'findOneAndUpdate').mockImplementation(() => { throw new Error('Unexpected root write') })
  jest.spyOn(AuditLog, 'findOne').mockImplementation(() => query(savedAudit))
  jest.spyOn(mongoose, 'startSession').mockResolvedValue({ withTransaction: async callback => callback(), endSession: async () => {} })
})
afterEach(() => jest.restoreAllMocks())
const expectNoFreshExecution = () => {
  for (const dependency of [fixtureLoad, controlledResolve, readPolicy,
    acquisition.lookupAcquisitionRequest, acquisition.startAcquisitionRun, acquisition.executeAcquisitionBuild]) expect(dependency).not.toHaveBeenCalled()
  expect(rootWrite).not.toHaveBeenCalled()
}

describe('retired legacy research execution entry', () => {
  test.each(['LIVE', 'OFFLINE coverage', 'OFFLINE controlled', 'provider-free'])('retires a fresh %s request after an exact replay miss', async kind => {
    await expect(executeRuntimeAction(args(payloadFor(kind)))).rejects.toMatchObject({ status: 409,
      code: 'CONFLICT', details: { reason: 'RESEARCH_EXECUTION_RETIRED' } })
    const replay = kind === 'provider-free' ? acquisition.replayRegisteredProviderFreeSearchRequest : acquisition.replayPublicResearchRequest
    expect(replay).toHaveBeenCalledWith(expect.objectContaining({ payload: payloadFor(kind), actorUserId: id('4'), scopes: { unit: true } }))
    expect(rootRead).not.toHaveBeenCalled()
    expectNoFreshExecution()
  })
  test.each(['LIVE', 'provider-free'])('returns the exact saved %s replay without dispatching or changing its identity', async kind => {
    const saved = { runId: requestKey, executionAttemptId: selector.configurationVersion,
      replay: true, requiresRefresh: true, status: 'SUCCEEDED', receiptHash: 'sha256:' + 'b'.repeat(64) }
    const replay = kind === 'provider-free' ? acquisition.replayRegisteredProviderFreeSearchRequest : acquisition.replayPublicResearchRequest
    replay.mockResolvedValue(saved)
    const result = await executeRuntimeAction(args(payloadFor(kind)))
    expect(result.acquisitionRun).toBe(saved)
    expectNoFreshExecution()
  })
  test('preserves historical replay permission/dependency rejection instead of replacing it with a retired or empty success', async () => {
    const rejected = Object.assign(new Error('Unit permission dependency'), { status: 503, code: 'UNIT_PERMISSION_UNAVAILABLE' })
    acquisition.replayPublicResearchRequest.mockRejectedValue(rejected)
    await expect(executeRuntimeAction(args(payloadFor('LIVE')))).rejects.toBe(rejected)
    expectNoFreshExecution()
  })
  test('rejects changed provider-free fixture identity before replay without reading its bytes', async () => {
    const payload = payloadFor('provider-free'); payload.providerFreeSearch.fixtureFileSha256 = '0'.repeat(64)
    await expect(executeRuntimeAction(args(payload))).rejects.toMatchObject({ details: { reason: 'PROVIDER_FREE_SEARCH_ASSET_UNVERIFIED' } })
    expect(acquisition.replayRegisteredProviderFreeSearchRequest).not.toHaveBeenCalled()
    expectNoFreshExecution()
  })
  test('keeps an ordinary action on its existing permission path', async () => {
    rootRead.mockResolvedValue(runtime())
    const rejected = Object.assign(new Error('Unit ordinary permission'), { status: 403, code: 'UNIT_FORBIDDEN' })
    permission.mockRejectedValue(rejected)
    await expect(executeRuntimeAction(args({ expectedUpdatedAt: stamp }))).rejects.toBe(rejected)
    expect(permission).toHaveBeenCalledWith(expect.objectContaining({ permission: 'VMF_UPDATE' }))
    expect(acquisition.replayPublicResearchRequest).not.toHaveBeenCalled()
    expect(acquisition.replayRegisteredProviderFreeSearchRequest).not.toHaveBeenCalled()
    expectNoFreshExecution()
  })
  test.each(['standalone', 'saved configuration'])('retires %s controlled HTML customer POST after permission and before fixture resolution', async kind => {
    rootRead.mockResolvedValue(runtime())
    const payload = kind === 'standalone' ? { expectedUpdatedAt: stamp,
      controlledReplay: { bindingId: controlled.PUBLIC_RESEARCH_FIXTURE.controlledBindingId } } : payloadFor('OFFLINE controlled')
    if (kind === 'saved configuration') delete payload.publicResearch
    await expect(executeRuntimeAction(args(payload))).rejects.toMatchObject({ status: 409,
      details: { reason: 'RESEARCH_EXECUTION_RETIRED' } })
    expect(permission).toHaveBeenCalledWith(expect.objectContaining({ permission: 'VMF_UPDATE', actorUserId: id('4') }))
    expectNoFreshExecution()
  })
})

describe('signed saved configuration read without legacy execution preparation', () => {
  test('preserves the signed configuration, basis and instructions while marking old execution retired', async () => {
    const data = await getResearchConfiguration(args())
    expect(data.configuration).toEqual(savedConfiguration)
    expect(data.configuration.settings.instructions).toBe('Keep this saved external research instruction.')
    expect(data).toMatchObject({ currency: 'CURRENT_BASIS', editable: true, sourceAccess: null,
      availability: { canStart: false, executionEnabled: false, reason: 'RESEARCH_EXECUTION_RETIRED', requestMapping: null,
        fixtureStart: { eligible: false }, researchStart: { eligible: false, liveExecutionEnabled: false } } })
    expect(data.availability.categories.filter(category => category.selected).every(category => category.reason === 'RESEARCH_EXECUTION_RETIRED')).toBe(true)
    expectNoFreshExecution()
  })
  test('keeps the same session-bound signed configuration reader for historical receipt owners', async () => {
    const result = await loadResearchConfigurationForReceipt(args(), { unitSession: true })
    expect(result.configuration).toEqual(savedConfiguration)
    expect(result.runtime).toEqual(runtime())
    expectNoFreshExecution()
  })
  test('still rejects a bad saved configuration audit', async () => {
    savedAudit.verifySignature = () => false
    await expect(getResearchConfiguration(args())).rejects.toMatchObject({ status: 503,
      details: { reason: 'RESEARCH_CONFIGURATION_AUDIT_UNVERIFIED' } })
    expectNoFreshExecution()
  })
})
