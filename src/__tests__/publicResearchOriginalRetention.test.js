import { jest, test, expect, beforeEach, afterEach } from '@jest/globals'
import { nativeOriginalPolicyReference, originalByteHash } from '../services/evidenceOriginalContentContract.js'

// Unit-only sample data and mocked dependencies. No persistence or app proof.
const indexRead = jest.fn(), retain = jest.fn(), runtimeRead = jest.fn(), runRead = jest.fn(), policyRead = jest.fn(), permissionRead = jest.fn()
jest.unstable_mockModule('../services/evidenceOriginalContentService.js', () => ({
  requireOriginalContentIndexes: indexRead, captureAcquiredWebsiteOriginalContent: retain }))
jest.unstable_mockModule('../services/runtimeInstanceService.js', () => ({ getRuntimeInstance: runtimeRead }))
jest.unstable_mockModule('../services/acquisitionRunService.js', () => ({ readNativeOriginalCaptureRun: runRead, assertFreshPublicResearchPermission: permissionRead }))
jest.unstable_mockModule('../config/publicResearchProvider.js', () => ({ readPublicResearchOperatingPolicy: policyRead }))
const { assertNativeOriginalRetentionReady, resolveNativeOriginalPolicy, retainNativeResearchOriginals } =
  await import('../services/publicResearchOriginalRetentionService.js')
const { publicResearchHash } = await import('../services/publicResearchContract.js')
const grant = { owner: 'PRODUCT_GOVERNANCE', scope: { customerId: '1'.repeat(24), tenantId: '2'.repeat(24) },
  url: 'https://unit.example/', policyId: 'UNIT_ONLY', policyVersion: '1', reference: 'Unit test only',
  kind: 'PUBLISHER_TERMS', decision: 'ALLOWED', legalStatus: 'CONFIRMED', retentionAllowed: true,
  recordedAt: '2020-01-01T00:00:00.000Z', reviewBy: '2099-01-01T00:00:00.000Z',
  attribution: { publisher: 'Unit publisher', licenceUrl: 'https://unit.example/licence', statement: 'Unit attribution' } }
const capture = { contractVersion: 'source-capture.v1', sourceId: 'unit-source', originalContentHash: originalByteHash(Buffer.from('html')),
  captureTextHash: originalByteHash(Buffer.from('text')), textLength: 4, coordinateSystem: 'UTF16_CODE_UNIT',
  captureScope: 'NORMALIZED_EXTRACTED_TEXT_ONLY', adapter: 'website-html-fetch-v1', extractionMethod: 'DECODED_HTML_STRIPPED_TEXT',
  capturedAt: '2026-11-24T12:00:00.000Z', captureReceipt: { contractVersion: 'source-capture-receipt.v1',
    operation: 'WEBSITE_DECODED_TEXT_CAPTURE', status: 'SUCCEEDED', runId: '11111111-1111-4111-8111-111111111111',
    attemptId: '22222222-2222-4222-8222-222222222222', inputIndex: 0 } }
const ref = { binding: { ...grant.scope, runtimeInstanceId: '3'.repeat(24), runtimeInstanceKey: 'unit', revisionNumber: 1,
  sourceId: capture.sourceId, sourceContentHash: capture.originalContentHash, sourceLocator: grant.url },
  inputKind: 'PUBLIC_URL', byteHash: originalByteHash(Buffer.from('html')) }
const sourceAccess = { contractVersion: 'public-research-source-access.v1', owner: 'PRODUCT_GOVERNANCE',
  assessedAt: '2026-11-24T12:00:00.000Z', scope: grant.scope, configurationVersion: capture.captureReceipt.runId,
  configurationHash: 'sha256:'+'a'.repeat(64), basisStateVersion: 'unit-state', environment: 'DEVELOPMENT_TEST',
  providerReadiness: 'CONFIGURATION_ONLY_NOT_HEALTH_PROOF', search: {status: 'NOT_APPLICABLE', originalEvidence: false},
  sources: [{url: grant.url, status: 'CAPTURE_ALLOWED', basis: grant, explanation: 'Unit test only', nextActions: ['CAPTURE']}],
  customerSupplied: {nextAction: 'SUPPLY_MATERIAL', qualification: 'EXISTING_INGESTION_AND_RETENTION_POLICY_REQUIRED'},
  retention: {policyId: 'FS-006', policyVersion: '0.2', environment: 'DEVELOPMENT_TEST', retentionDays: 30, qualification: 'BASELINE_NOT_RETENTION_ACTIVATION'} }
const policy = { unit: 'not a real operating policy' }
const plan = () => ({ mode: 'LIVE', sourceAccess: structuredClone(sourceAccess), policyHash: publicResearchHash(policy), expiresAt: '2099-01-01T00:00:00.000Z' })
let previousEnv
beforeEach(() => {
  jest.resetAllMocks(); previousEnv = { APP_ENV: process.env.APP_ENV, NODE_ENV: process.env.NODE_ENV }
  process.env.APP_ENV = 'development'; process.env.NODE_ENV = 'development'
  permissionRead.mockResolvedValue(); indexRead.mockResolvedValue(); retain.mockResolvedValue({ receiptId: 'unit-receipt' })
  runtimeRead.mockResolvedValue({ stateVersion: 'current', updatedAt: '2026-11-24T12:00:00.000Z' })
  runRead.mockResolvedValue({ publicResearch: { plan: plan() } }); policyRead.mockReturnValue(policy)
})
afterEach(() => { for (const [key, value] of Object.entries(previousEnv)) { if (value === undefined) delete process.env[key]; else process.env[key] = value } })
test('publisher readiness rejects missing attribution and missing indexes before capture', async () => {
  const value = plan(); delete value.sourceAccess.sources[0].basis.attribution
  await expect(assertNativeOriginalRetentionReady(value)).rejects.toMatchObject({code: 'EVIDENCE_ORIGINAL_ATTRIBUTION_REQUIRED'})
  expect(indexRead).not.toHaveBeenCalled()
  indexRead.mockRejectedValueOnce(new Error('missing indexes'))
  await expect(assertNativeOriginalRetentionReady(plan())).rejects.toThrow('missing indexes')
  await assertNativeOriginalRetentionReady(plan()); expect(indexRead).toHaveBeenCalledTimes(2)
})
test('historical offline paths do not activate native retention', async () => {
  await assertNativeOriginalRetentionReady({ ...plan(), mode: 'OFFLINE' })
  await retainNativeResearchOriginals({context: {publicResearchExecution: {plan: {...plan(), mode: 'OFFLINE'}}}})
  expect(indexRead).not.toHaveBeenCalled(); expect(runtimeRead).not.toHaveBeenCalled()
})
test.each(['WRITTEN_CONSENT', 'CUSTOMER_OWNED_STANDING'])('unsupported native retention basis %s blocks before storage or capture', async kind => {
  const value = plan(); value.sourceAccess.sources[0].basis.kind = kind
  await expect(assertNativeOriginalRetentionReady(value)).rejects.toMatchObject({
    status: 409, code: 'EVIDENCE_ORIGINAL_RETENTION_BASIS_UNSUPPORTED' })
  expect(indexRead).not.toHaveBeenCalled()
  const args = invocation(); args.context.publicResearchExecution.plan = value
  await expect(retainNativeResearchOriginals(args)).rejects.toMatchObject({status: 503,
    details: {sourceMutationCommitted: true, reason: 'EVIDENCE_ORIGINAL_RETENTION_BASIS_UNSUPPORTED'}})
  expect(runtimeRead).not.toHaveBeenCalled(); expect(retain).not.toHaveBeenCalled()
})
test('retain requires internal acquisition, verified Run, and matching current policy', async () => {
  const args = {nativePublicResearch: true, acquiredWebsiteBinding: {sourceCapture: capture}, originalResolvedRuntime: {id:'unit'}, actorUserId:'actor', scopes:{unit:'scope'}}
  await expect(resolveNativeOriginalPolicy({args:{}, ref, action:'retain'})).rejects.toMatchObject({code:'EVIDENCE_ORIGINAL_RETENTION_DENIED'})
  runRead.mockRejectedValueOnce(new Error('unverified Run'))
  await expect(resolveNativeOriginalPolicy({args,ref,action:'retain',session:'same-session'})).rejects.toThrow('unverified Run')
  expect(runRead.mock.lastCall[0]).toMatchObject({session:'same-session',scopes:args.scopes})
  policyRead.mockReturnValueOnce(null)
  await expect(resolveNativeOriginalPolicy({args,ref,action:'retain'})).rejects.toMatchObject({code:'EVIDENCE_ORIGINAL_POLICY_CHANGED'})
  expect((await resolveNativeOriginalPolicy({args,ref,action:'retain'})).reference.nativeResearch.grant).toEqual(grant)
})
test('recorded certificate read does not depend on an expired operating release', async () => {
  const reference = nativeOriginalPolicyReference({...ref,grant,capture})
  expect((await resolveNativeOriginalPolicy({args:{},ref:{...ref,policy:reference},action:'read'})).reference).toEqual(reference)
  expect(policyRead).not.toHaveBeenCalled(); expect(runRead).not.toHaveBeenCalled()
  expect(permissionRead.mock.lastCall[0]).toMatchObject({permission:'VMF_VIEW'})
  permissionRead.mockRejectedValueOnce(new Error('Current permission denied'))
  await expect(resolveNativeOriginalPolicy({args:{},ref:{...ref,policy:reference},action:'read',session:'read-session'})).rejects.toThrow('Current permission denied')
  expect(permissionRead.mock.lastCall[0].session).toBe('read-session')
  const changed = structuredClone(reference); changed.nativeResearch.grant.attribution.statement = 'Changed'
  await expect(resolveNativeOriginalPolicy({args:{},ref:{...ref,policy:changed},action:'read'})).rejects.toThrow()
  process.env.APP_ENV = 'production'
  await expect(resolveNativeOriginalPolicy({args:{},ref:{...ref,policy:reference},action:'read'})).rejects.toMatchObject({code:'EVIDENCE_ORIGINAL_ENVIRONMENT_DENIED'})
})
const invocation = () => ({context: {runId: '11111111-1111-4111-8111-111111111111', executionAttemptId:'attempt', publicResearchExecution:{plan:plan()},
  publicResearchCaptures:new Map([[grant.url,{source:{sourceId:'unit-source'}}]])},response:{acquisitionRun:{status:'SUCCEEDED'}},
  runtimeInstanceId:'unit',scopes:{},actorUserId:'actor'})
test('retains actual acquisitions sequentially using refreshed current state', async () => {
  const args=invocation(); await retainNativeResearchOriginals(args)
  expect(retain.mock.lastCall[0]).toMatchObject({nativePublicResearch:true,payload:{expectedStateVersion:'current',requestKey:args.context.runId}})
  expect(retain.mock.lastCall[0].payload.requestKey).toMatch(/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/)
  expect(args.response.nativeOriginalRetention).toMatchObject({status:'RETAINED',outcomes:[{sourceId:'unit-source',status:'RETAINED'}]})
  expect(args.response.acquisitionRun).toEqual({status:'SUCCEEDED'})
})
test.each(['before-first','during-retain'])('postcanonical failure %s is committed research even with zero originals', async failure => {
  const args=invocation()
  if(failure==='before-first')runtimeRead.mockRejectedValueOnce(new Error('read failed'))
  else retain.mockRejectedValueOnce(Object.assign(new Error('audit failed'),{code:'EVIDENCE_ORIGINAL_AUDIT_UNAVAILABLE'}))
  await expect(retainNativeResearchOriginals(args)).rejects.toMatchObject({status:503,details:{sourceMutationCommitted:true,runId:args.context.runId,attemptId:'attempt',acquisitionRun:{status:'SUCCEEDED'}}})
  expect(retain.mock.calls.length).toBe(failure==='before-first'?0:1)
  expect(args.response.acquisitionRun).toEqual({status:'SUCCEEDED'})
})
