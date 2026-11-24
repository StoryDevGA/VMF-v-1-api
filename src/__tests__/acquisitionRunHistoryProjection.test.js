import { expect, test } from '@jest/globals'
import { ACQUISITION_HISTORY_PROJECTION } from '../services/acquisitionRunService.js'
import { buildPublicResearchPlan, initialPublicResearchState, publicResearchOperationId, publicResearchHash,
 publicResearchLedgerHash, publicResearchInputDescriptors, buildPublicResearchOutcomes, validatePublicResearchRun } from '../services/publicResearchContract.js'
import { sourceEvidenceHash } from '../services/sourceEvidenceContract.js'

// Pure unit-only sample rows. This checks the actual history field selection
// against its validator; it does not execute MongoDB or a provider.
const rowFor = sources => {
 const scope={customerId:'1'.repeat(24),tenantId:'2'.repeat(24)}, actorUserId='3'.repeat(24)
 const runtime={...scope,_id:'4'.repeat(24),runtimeInstanceKey:'unit-history',stateVersion:'rsv2:11111111-1111-4111-8111-111111111111',updatedAt:'2026-11-24T12:00:00.000Z'}
 const configuration={configurationVersion:'22222222-2222-4222-8222-222222222222',configurationHash:'sha256:'+'a'.repeat(64),
  basisStateVersion:runtime.stateVersion,basisUpdatedAt:runtime.updatedAt,settings:{sources,startingUrls:['https://unit.example/']}}
 const policy={contractVersion:'public-research-operating-policy.v1',environment:'DEVELOPMENT_TEST',releaseId:'33333333-3333-4333-8333-333333333333',
  expiresAt:'2099-01-01T00:00:00.000Z',binding:{...scope,runtimeInstanceId:runtime._id,runtimeInstanceKey:runtime.runtimeInstanceKey,actorUserId,
   configurationVersion:configuration.configurationVersion,configurationHash:configuration.configurationHash,basisStateVersion:runtime.stateVersion,basisUpdatedAt:runtime.updatedAt},
  approvalRef:'UNIT_ONLY',licensingRef:'UNIT_ONLY',retentionRef:'UNIT_ONLY',disclosureRef:'UNIT_ONLY',processingRegion:'UNIT_ONLY',credentialOwner:'UNIT_ONLY',spendOwner:'UNIT_ONLY',
  references:[{url:'https://unit.example/licence',version:'UNIT_ONLY',sha256:'sha256:'+'b'.repeat(64)}],approvedStartingUrls:configuration.settings.startingUrls,approvedDiscoveryUrls:[],approvedTerms:[],partialSave:'PRESERVE_PENDING',
  limits:{maxSearchRequests:sources.includes('SEARCH')?1:0,maxRegistryRequests:0,maxPages:1,maxPageBytes:1000,maxJsonBytes:1000,maxTotalBytes:2000,maxElapsedMs:10000,maxRequestMs:1000,
   maxCostMicros:0,searchRequestCostMicros:0,registryRequestCostMicros:0,concurrency:1,retries:0,redirects:0,modelTokens:0},
  captureAuthorizations:[{owner:'PRODUCT_GOVERNANCE',scope,url:'https://unit.example/',policyId:'UNIT_ONLY',policyVersion:'1',reference:'Unit test only',kind:'WRITTEN_CONSENT',
   decision:'ALLOWED',legalStatus:'CONFIRMED',retentionAllowed:true,recordedAt:'2020-01-01T00:00:00.000Z',reviewBy:'2099-01-01T00:00:00.000Z'}]}
 const plan=buildPublicResearchPlan({policy,configuration,runtime,actorUserId,requestKey:policy.releaseId,mode:'LIVE',searchConfigured:true})
 const row={...scope,runtimeInstanceId:runtime._id,runtimeInstanceKey:runtime.runtimeInstanceKey,actorUserId,runId:'44444444-4444-4444-8444-444444444444',
  executionAttemptId:'55555555-5555-4555-8555-555555555555',requestKey:policy.releaseId,contractVersion:'public-research-run.v1',plannerVersion:plan.contractVersion,
  basisStateVersion:runtime.stateVersion,basisUpdatedAt:runtime.updatedAt,researchConfiguration:configuration,actionKey:'BUILD_EVIDENCE_PACK',
  status:'SUCCEEDED',active:false,createdAt:runtime.updatedAt,startedAt:runtime.updatedAt,completedAt:runtime.updatedAt,
  admissionAuditId:'5'.repeat(24),startAuditId:'6'.repeat(24),startAuditSignatureVersion:3,terminalAuditId:'7'.repeat(24),terminalAuditSignatureVersion:3,
  saveAuditId:'8'.repeat(24),saveAuditSignature:'unit-only-signature',saveAuditSignatureVersion:3,canonicalSaved:true,outputStateVersion:'unit-output',
  inputs:publicResearchInputDescriptors(plan),publicResearch:initialPublicResearchState(plan)}
 const operations=sources.map((category,ordinal)=>{
  const requestDescriptor=category==='SEARCH'?{method:'POST',url:'https://api.tavily.com/search',body:{query:'unit'}}:{method:'GET',url:'https://unit.example/'}
  const text=category==='SEARCH'?'{}':'<p>Unit page</p>'
  const operation={ordinal,category,inputIndex:0,requestDescriptor,requestHash:publicResearchHash(requestDescriptor),reservedCostMicros:0,
   phase:'RECORDED',startedAt:runtime.updatedAt,completedAt:runtime.updatedAt,outcome:'SUCCEEDED',
   receipt:{httpStatus:200,responseText:text,responseTextHash:sourceEvidenceHash(text),bytesRead:Buffer.byteLength(text),elapsedMs:1,transportOutcome:'COMPLETE',bodyComplete:true},
   ...(category==='WEBSITE'?{capture:{sourceId:'unit-source',contentHash:sourceEvidenceHash(text),evidenceObjectCount:1}}:{})}
  operation.operationId=publicResearchOperationId(row,operation);return operation
 })
 Object.assign(row.publicResearch,{operations,ledgerSequence:operations.length*2,previousLedgerHash:'sha256:'+'c'.repeat(64),ledgerAuditId:'9'.repeat(24),ledgerAuditSignatureVersion:3})
 row.publicResearch.ledgerHash=publicResearchLedgerHash(row.publicResearch);row.outcomes=buildPublicResearchOutcomes(row,true)
 return row
}
const selectedHistoryFields = row => {
 const selected=Object.fromEntries(Object.keys(ACQUISITION_HISTORY_PROJECTION).filter(key=>!key.includes('.')&&Object.hasOwn(row,key)).map(key=>[key,row[key]]))
 const outcomeKeys=Object.keys(ACQUISITION_HISTORY_PROJECTION).filter(key=>key.startsWith('outcomes.')).map(key=>key.slice(9))
 selected.outcomes=row.outcomes.map(outcome=>Object.fromEntries(outcomeKeys.filter(key=>Object.hasOwn(outcome,key)).map(key=>[key,outcome[key]])))
 return selected
}
test.each([['WEBSITE'],['SEARCH','WEBSITE']])('history preserves validator inputs for source-access %j rows',(...categories)=>{
 const row=rowFor(categories)
 expect(()=>validatePublicResearchRun(row)).not.toThrow()
 const projected=selectedHistoryFields(row)
 expect(()=>validatePublicResearchRun(projected)).not.toThrow()
 expect(projected.outcomes.find(item=>item.kind==='WEBSITE').contentHash).toBe(row.outcomes.find(item=>item.kind==='WEBSITE').contentHash)
 for(const field of ['active','startAuditSignatureVersion','terminalAuditSignatureVersion','saveAuditSignature','saveAuditSignatureVersion']){
  const changed=structuredClone(projected);delete changed[field];expect(()=>validatePublicResearchRun(changed)).toThrow()
 }
 const changed=structuredClone(projected);changed.outcomes.find(item=>item.kind==='WEBSITE').contentHash='d'.repeat(64)
 expect(()=>validatePublicResearchRun(changed)).toThrow()
})
