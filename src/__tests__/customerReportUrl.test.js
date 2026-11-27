import { afterEach, beforeEach, expect, jest, test } from '@jest/globals'
import dns from 'node:dns/promises'
import https from 'node:https'
import { EventEmitter } from 'node:events'
import { Readable } from 'node:stream'
import { randomUUID } from 'node:crypto'
import { retrieveCustomerReportUrl, resolveCustomerReportUrlAccess } from '../services/customerReportUrlService.js'
import { customerReportUrlSchema, validateCustomerReportSubmission } from '../services/customerSuppliedResearchContract.js'

// All URLs, responses and grants here are unit-only. No request leaves the test.
const url = 'https://unit.example/report.txt', actorUserId = '4'.repeat(24)
const runtime = { _id:'3'.repeat(24),customerId:'1'.repeat(24),tenantId:'2'.repeat(24),runtimeInstanceKey:'unit-report',
  stateVersion:'rsv2:22222222-2222-4222-8222-222222222222',updatedAt:'2026-11-25T12:00:00.000Z' }
const grant = () => ({owner:'PRODUCT_GOVERNANCE',scope:{customerId:runtime.customerId,tenantId:runtime.tenantId},url,
  policyId:'UNIT',policyVersion:'1',reference:'Unit-only authorization, never a runtime grant',kind:'WRITTEN_CONSENT',
  decision:'ALLOWED',legalStatus:'CONFIRMED',retentionAllowed:true,recordedAt:new Date(Date.now()-1000).toISOString(),reviewBy:new Date(Date.now()+3600000).toISOString()})
const policy = () => ({contractVersion:'public-research-operating-policy.v1',environment:'DEVELOPMENT_TEST',releaseId:randomUUID(),
  expiresAt:new Date(Date.now()+3600000).toISOString(),binding:{customerId:runtime.customerId,tenantId:runtime.tenantId,
    runtimeInstanceId:runtime._id,runtimeInstanceKey:runtime.runtimeInstanceKey,actorUserId,configurationVersion:randomUUID(),
    configurationHash:'sha256:'+'a'.repeat(64),basisStateVersion:runtime.stateVersion,basisUpdatedAt:runtime.updatedAt},
  approvalRef:'Unit-only',licensingRef:'Unit-only',retentionRef:'Unit-only',disclosureRef:'Unit-only',processingRegion:'Unit-only',
  credentialOwner:'Unit-only',spendOwner:'Unit-only',references:[{url:'https://unit.example/terms',version:'1',sha256:'sha256:'+'b'.repeat(64)}],
  approvedStartingUrls:[url],approvedDiscoveryUrls:[],approvedTerms:[],partialSave:'PRESERVE_PENDING',captureAuthorizations:[grant()],
  limits:{maxSearchRequests:0,maxRegistryRequests:0,maxPages:1,maxPageBytes:320000,maxJsonBytes:16384,maxTotalBytes:320000,
    maxElapsedMs:60000,maxRequestMs:6000,maxCostMicros:0,searchRequestCostMicros:0,registryRequestCostMicros:0,
    concurrency:1,retries:0,redirects:0,modelTokens:0}})
const envBefore = {APP_ENV:process.env.APP_ENV,PUBLIC_RESEARCH_OPERATING_POLICY:process.env.PUBLIC_RESEARCH_OPERATING_POLICY}
let lookupSpy, requestSpy, responseBytes, responseHeaders, responseStatus, complete
beforeEach(()=>{
  process.env.APP_ENV='development';process.env.PUBLIC_RESEARCH_OPERATING_POLICY=JSON.stringify(policy())
  lookupSpy=jest.spyOn(dns,'lookup').mockResolvedValue([{address:'8.8.8.8',family:4}])
  responseBytes=Buffer.from('Unit-only report body');responseHeaders={'content-type':'text/plain'};responseStatus=200;complete=true
  requestSpy=jest.spyOn(https,'request').mockImplementation((_url,_options,callback)=>{
    const request=new EventEmitter();request.destroy=jest.fn();request.end=()=>queueMicrotask(()=>{
      const incoming=Readable.from([responseBytes]);incoming.headers=responseHeaders;incoming.statusCode=responseStatus;incoming.complete=complete
      callback(incoming)
    });return request
  })
})
afterEach(()=>{jest.useRealTimers();jest.restoreAllMocks();for(const [key,value] of Object.entries(envBefore)){if(value===undefined)delete process.env[key];else process.env[key]=value}})
const run = (assertCurrent=jest.fn().mockResolvedValue(runtime)) => retrieveCustomerReportUrl({url,runtime,actorUserId,assertCurrent})

test('retrieves one exact file with checked DNS, identity encoding and server-owned source basis',async()=>{
  const assertCurrent=jest.fn().mockResolvedValue(runtime), result=await run(assertCurrent)
  expect(Buffer.from(result.document.contentBase64,'base64')).toEqual(responseBytes)
  expect(result.delivery).toMatchObject({mode:'PUBLIC_URL',url,fileName:'report.txt',contentType:'text/plain',httpStatus:200,authorization:{reference:grant().reference}})
  expect(assertCurrent).toHaveBeenCalledTimes(3);expect(requestSpy).toHaveBeenCalledTimes(1)
  const options=requestSpy.mock.calls[0][1]
  expect(options.headers['Accept-Encoding']).toBe('identity');expect(options.headers.Authorization).toBeUndefined()
  const callback=jest.fn();options.lookup('unit.example',{},callback)
  expect(callback).toHaveBeenCalledWith(null,'8.8.8.8',4)
})
test.each(['grant','foreign','expired','conflict','restricted','stale'])('refuses %s access before DNS or network',async mode=>{
  const current=policy()
  if(mode==='grant')current.captureAuthorizations=[]
  if(mode==='foreign')current.binding.actorUserId='5'.repeat(24)
  if(mode==='expired')current.captureAuthorizations[0].reviewBy=new Date(Date.now()-1).toISOString()
  if(mode==='conflict')current.captureAuthorizations.push(grant())
  if(mode==='restricted')current.captureAuthorizations[0].decision='RESTRICTED'
  if(mode==='stale')current.binding.basisStateVersion='rsv2:33333333-3333-4333-8333-333333333333'
  process.env.PUBLIC_RESEARCH_OPERATING_POLICY=JSON.stringify(current)
  await expect(run()).rejects.toThrow();expect(lookupSpy).not.toHaveBeenCalled();expect(requestSpy).not.toHaveBeenCalled()
})
test('does not dispatch to a public name resolving to a private address',async()=>{
  lookupSpy.mockResolvedValue([{address:'127.0.0.1',family:4}]);await expect(run()).rejects.toThrow();expect(requestSpy).not.toHaveBeenCalled()
})
test('rechecks source permission and policy after DNS, before dispatch',async()=>{
  const assertCurrent=jest.fn().mockResolvedValueOnce(runtime).mockRejectedValueOnce(Error('revoked'))
  await expect(run(assertCurrent)).rejects.toThrow();expect(requestSpy).not.toHaveBeenCalled()
})
test.each(['redirect','encoding','range','partial','length','type','size'])('refuses %s response without a usable report',async mode=>{
  if(mode==='redirect')responseStatus=302
  if(mode==='encoding')responseHeaders['content-encoding']='gzip'
  if(mode==='range')responseHeaders['content-range']='bytes 0-10/20'
  if(mode==='partial')complete=false
  if(mode==='length')responseHeaders['content-length']=String(responseBytes.length+1)
  if(mode==='type')responseHeaders['content-type']='text/html'
  if(mode==='size')responseBytes=Buffer.alloc(2500001)
  await expect(run()).rejects.toThrow();expect(requestSpy).toHaveBeenCalledTimes(1)
})
test('records the actual octet-stream type without replacing it with the expected file MIME',async()=>{
  responseHeaders['content-type']='application/octet-stream';expect((await run()).delivery.contentType).toBe('application/octet-stream')
})
test.each(['http://unit.example/report.txt','https://user:secret@unit.example/report.txt','https://unit.example/share',
  'https://unit.example/report.pdf?token=secret','https://unit.example/report.txt#fragment','https://unit.example:8443/report.txt'])('refuses unsupported URL shape %s',value=>{
  expect(customerReportUrlSchema.safeParse(value).success).toBe(false)
})
test('requires exactly one URL or file and explicit declaration; URL identity is not native release permission',()=>{
  const payload={customerReportUrl:url,requestKey:randomUUID(),acquisitionProfile:'STANDARD',customerSuppliedResearch:{
    contractVersion:'customer-supplied-research-input.v1',rightsConfirmed:true,rightsReference:'Unit-only supplier declaration'}}
  expect(validateCustomerReportSubmission(payload).rightsConfirmed).toBe(true)
  expect(()=>validateCustomerReportSubmission({...payload,documentSources:[]})).toThrow()
  expect(()=>validateCustomerReportSubmission({...payload,customerSuppliedResearch:undefined})).toThrow()
  expect(()=>resolveCustomerReportUrlAccess({policy:{...policy(),captureAuthorizations:[]},runtime,actorUserId,url})).toThrow()
})

// Return freshly observed rows at each checkpoint; never accept cached admission as current.
test.each(['stateVersion','updatedAt','runtimeInstanceKey','customerId','tenantId','_id'])('rejects changed %s after DNS before GET',async field=>{
  const changed={...runtime,[field]:field==='updatedAt'?'2026-11-25T12:00:01.000Z':'changed'}
  const current=jest.fn().mockResolvedValueOnce(runtime).mockResolvedValueOnce(changed)
  await expect(run(current)).rejects.toMatchObject({details:{reason:'WORKSPACE_CHANGED'}})
  expect(lookupSpy).toHaveBeenCalledTimes(1);expect(requestSpy).not.toHaveBeenCalled()
})
test('rejects a workspace change after response without returning usable bytes',async()=>{
  const current=jest.fn().mockResolvedValueOnce(runtime).mockResolvedValueOnce(runtime)
    .mockResolvedValueOnce({...runtime,stateVersion:'changed'})
  await expect(run(current)).rejects.toMatchObject({details:{reason:'WORKSPACE_CHANGED'}})
  expect(requestSpy).toHaveBeenCalledTimes(1)
})

test.each([1, 2, 3])('bounds authority checkpoint %s and prevents continuation after its late result', async checkpoint => {
  jest.useFakeTimers({ doNotFake: ['nextTick', 'queueMicrotask'] })
  let release, settled = false, failure, result
  const pending = new Promise(resolve => { release = resolve })
  const current = jest.fn().mockResolvedValue(runtime)
  for (let index = 1; index < checkpoint; index++) current.mockResolvedValueOnce(runtime)
  current.mockReturnValueOnce(pending)
  const completion = run(current).then(value => { settled = true; result = value }, error => { settled = true; failure = error })
  await jest.advanceTimersByTimeAsync(14999)
  expect(current).toHaveBeenCalledTimes(checkpoint)
  expect(settled).toBe(false)
  await jest.advanceTimersByTimeAsync(1)
  expect(settled).toBe(true)
  await completion
  expect(failure).toMatchObject({ code: 'CUSTOMER_REPORT_URL_UNAVAILABLE', details: { reason: 'TIMEOUT' } })
  expect(result).toBeUndefined()
  release(runtime)
  await jest.advanceTimersByTimeAsync(0)
  expect(current).toHaveBeenCalledTimes(checkpoint)
  expect(lookupSpy).toHaveBeenCalledTimes(checkpoint === 1 ? 0 : 1)
  expect(requestSpy).toHaveBeenCalledTimes(checkpoint === 3 ? 1 : 0)
  if (checkpoint === 3) expect(requestSpy.mock.results[0].value.destroy).toHaveBeenCalled()
  expect(jest.getTimerCount()).toBe(0)
})

test('bounds stalled DNS and does not dispatch after a late DNS result', async () => {
  jest.useFakeTimers({ doNotFake: ['nextTick', 'queueMicrotask'] })
  let release, settled = false, failure
  lookupSpy.mockReturnValue(new Promise(resolve => { release = resolve }))
  const current = jest.fn().mockResolvedValue(runtime)
  const completion = run(current).catch(error => { settled = true; failure = error })
  await jest.advanceTimersByTimeAsync(15000)
  expect(settled).toBe(true)
  await completion
  expect(failure).toMatchObject({ details: { reason: 'TIMEOUT' } })
  release([{ address: '8.8.8.8', family: 4 }])
  await jest.advanceTimersByTimeAsync(0)
  expect(current).toHaveBeenCalledTimes(1)
  expect(requestSpy).not.toHaveBeenCalled()
  expect(jest.getTimerCount()).toBe(0)
})

test('bounds stalled HTTP and destroys a response delivered after timeout', async () => {
  jest.useFakeTimers({ doNotFake: ['nextTick', 'queueMicrotask'] })
  let deliver, settled = false, failure, result
  const request = new EventEmitter()
  request.end = jest.fn(); request.destroy = jest.fn()
  requestSpy.mockImplementation((_url, _options, callback) => { deliver = callback; return request })
  const current = jest.fn().mockResolvedValue(runtime)
  const completion = run(current).then(value => { settled = true; result = value }, error => { settled = true; failure = error })
  await jest.advanceTimersByTimeAsync(15000)
  expect(settled).toBe(true)
  await completion
  expect(failure).toMatchObject({ details: { reason: 'TIMEOUT' } })
  expect(request.destroy).toHaveBeenCalled()
  expect(requestSpy.mock.calls[0][1].signal.aborted).toBe(true)
  const late = { destroy: jest.fn() }
  deliver(late)
  await jest.advanceTimersByTimeAsync(0)
  expect(late.destroy).toHaveBeenCalled()
  expect(current).toHaveBeenCalledTimes(2)
  expect(requestSpy).toHaveBeenCalledTimes(1)
  expect(result).toBeUndefined()
  expect(jest.getTimerCount()).toBe(0)
})
