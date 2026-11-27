import { buildNativeNewsSource, buildNativeGithubSource, buildNativeIndustrySource } from '../services/publicResearchSourceContract.js'
import { expect, test } from '@jest/globals'
import { ACQUISITION_HISTORY_PROJECTION, publicAcquisitionRun } from '../services/acquisitionRunService.js'
import { buildPublicResearchPlan, initialPublicResearchState, publicResearchOperationId, publicResearchHash,
 publicResearchLedgerHash, publicResearchInputDescriptors, buildPublicResearchOutcomes, validatePublicResearchRun, validatePublicResearchState, publicResearchTerminalStatus, publicPublicResearchSummary, WEBSITE_HASH_RECEIPT_VERSION, assertPublicResearchCaptureSource } from '../services/publicResearchContract.js'
import { sourceEvidenceHash } from '../services/sourceEvidenceContract.js'
import { researchConfigurationHash, configurationPurpose } from '../services/researchConfigurationContract.js'
import { prepareTavilySearchRequest, adaptTavilySearchTransportResponse } from '../services/publicResearchResponseContract.js'

// Pure unit-only sample rows. This checks the actual history field selection
// against its validator; it does not execute MongoDB or a provider.
const rowFor = (sources, hashOnly = false, traversal = false) => {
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
  captureAuthorizations:[{owner:'PRODUCT_GOVERNANCE',scope,url:'https://unit.example/',policyId:'UNIT_ONLY',policyVersion:'1',reference:'Unit test only',kind:hashOnly?'PUBLISHER_TERMS':'WRITTEN_CONSENT',
   ...(hashOnly?{attribution:{publisher:'Unit only',licenceUrl:'https://unit.example/licence',statement:'Unit test only'}}:{}),
   decision:'ALLOWED',legalStatus:'CONFIRMED',retentionAllowed:true,recordedAt:'2020-01-01T00:00:00.000Z',reviewBy:'2099-01-01T00:00:00.000Z'}]}
 if(traversal){
  policy.websiteTraversal={contractVersion:'public-research-website-traversal.v1',maxDepth:1,maxLinks:100}
  policy.approvedDiscoveryUrls=['https://unit.example/about'];policy.limits.maxPages=2
  policy.captureAuthorizations.push({...policy.captureAuthorizations[0],url:'https://unit.example/about'})
 }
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
  if(hashOnly && category==='WEBSITE') Object.assign(operation.receipt,{contractVersion:WEBSITE_HASH_RECEIPT_VERSION,responseText:null})
  operation.operationId=publicResearchOperationId(row,operation);return operation
 })
 if(traversal){
  const parent=operations[0]
  parent.receipt.linkScan={observedAnchorCount:1,approvedLinkCount:1,truncated:false,baseUnsupported:false,pageLimitReached:false}
  const child=structuredClone(parent);child.ordinal=child.inputIndex=1;child.requestDescriptor.url='https://unit.example/about'
  child.requestHash=publicResearchHash(child.requestDescriptor);child.capture.sourceId='unit-source-child';delete child.receipt.linkScan
  child.discovery={method:'HTML_ANCHOR',parentOrdinal:0,parentContentHash:parent.capture.contentHash,depth:1}
  child.operationId=publicResearchOperationId(row,child);operations.push(child)
 }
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


test('marked website receipts survive history projection without storing the decoded body', () => {
 const row=rowFor(['SEARCH','WEBSITE'],true), projected=selectedHistoryFields(row)
 expect(()=>validatePublicResearchRun(projected)).not.toThrow()
 const summary=publicPublicResearchSummary(projected)
 expect(summary.receipts[0]).not.toHaveProperty('bodyDisposition')
 expect(summary.receipts[1]).toMatchObject({bodyDisposition:'NOT_RETAINED_IN_RUN',responseTextHash:sourceEvidenceHash('<p>Unit page</p>')})
 expect(row.publicResearch.operations[1].receipt.responseText).toBeNull()
 expect(row.publicResearch.operations[0].receipt.responseText).toBe('{}')
 expect(publicPublicResearchSummary(rowFor(['WEBSITE'])).receipts[0]).not.toHaveProperty('bodyDisposition')
})

test.each([['COMPLETE', true], ['LIMIT_EXCEEDED', false], ['TIMEOUT', false], ['FAILED', false]])(
 'projects the saved transport observation %s without inferring or changing it', (transportOutcome, bodyComplete) => {
 const row = rowFor(['WEBSITE'], true), operation = row.publicResearch.operations[0]
 Object.assign(operation.receipt, { transportOutcome, bodyComplete })
 if (!bodyComplete) { operation.outcome = 'FAILED'; delete operation.capture }
 row.publicResearch.ledgerHash = publicResearchLedgerHash(row.publicResearch)
 const before = JSON.stringify(row)
 const receipt = publicPublicResearchSummary(row).receipts[0]
 expect(receipt).toMatchObject({ transportOutcome, bodyComplete, bodyDisposition: 'NOT_RETAINED_IN_RUN' })
 expect(receipt).not.toHaveProperty('responseText')
 expect(JSON.stringify(row)).toBe(before)
})

test('does not manufacture transport observations before a receipt is recorded', () => {
 const row = rowFor(['WEBSITE']), operation = row.publicResearch.operations[0]
 Object.assign(operation, { phase: 'DISPATCHING', receipt: null })
 delete operation.completedAt; delete operation.outcome; delete operation.capture
 row.publicResearch.ledgerSequence = 1
 row.publicResearch.ledgerHash = publicResearchLedgerHash(row.publicResearch)
 const receipt = publicPublicResearchSummary(row).receipts[0]
 expect(receipt).not.toHaveProperty('transportOutcome')
 expect(receipt).not.toHaveProperty('bodyComplete')
})

test.each(['unmarked hash','retained body','unknown version','unknown field','search marker','offline marker','missing grant',
 'consent grant','missing attribution','wrong scope','wrong URL','capture hash','partial capture hash','incomplete capture','HTTP error capture','ledger tamper'])(
 'rejects invalid minimized receipt: %s', kind => {
 const row=rowFor(['SEARCH','WEBSITE'],true), state=row.publicResearch, operation=state.operations[1], receipt=operation.receipt
 if(kind==='unmarked hash') delete receipt.contractVersion
 if(kind==='retained body') receipt.responseText='<p>Unit page</p>'
 if(kind==='unknown version') receipt.contractVersion='public-research-website-receipt.v2'
 if(kind==='unknown field') receipt.invented=true
 if(kind==='search marker') Object.assign(state.operations[0].receipt,{contractVersion:WEBSITE_HASH_RECEIPT_VERSION,responseText:null})
 if(kind==='offline marker') state.plan.mode='OFFLINE'
 if(kind==='missing grant') delete state.plan.sourceAccess
 if(kind==='consent grant') state.plan.sourceAccess.sources[0].basis.kind='WRITTEN_CONSENT'
 if(kind==='missing attribution') delete state.plan.sourceAccess.sources[0].basis.attribution
 if(kind==='wrong scope') state.plan.sourceAccess.scope.customerId='a'.repeat(24)
 if(kind==='wrong URL') { operation.requestDescriptor.url='https://unit.example/other';operation.requestHash=publicResearchHash(operation.requestDescriptor) }
 if(kind==='capture hash'||kind==='partial capture hash') operation.capture.contentHash='sha256:'+'d'.repeat(64)
 if(kind==='partial capture hash') operation.outcome='PARTIAL'
 if(kind==='incomplete capture') {receipt.bodyComplete=false;receipt.transportOutcome='TIMEOUT';operation.outcome='PARTIAL'}
 if(kind==='HTTP error capture') receipt.httpStatus=404
 const {planHash,...planBody}=state.plan;state.plan.planHash=publicResearchHash(planBody)
 if(kind!=='ledger tamper') state.ledgerHash=publicResearchLedgerHash(state)
 else receipt.bytesRead++
 expect(()=>validatePublicResearchState(state)).toThrow()
})

test('a complete captured page may have an overall partial outcome without losing its observed hash',()=>{
 const state=rowFor(['WEBSITE'],true).publicResearch
 state.operations[0].outcome='PARTIAL';state.ledgerHash=publicResearchLedgerHash(state)
 expect(()=>validatePublicResearchState(state)).not.toThrow()
})


test('native traversal parent observations and child hash lineage survive history projection',()=>{
 const row=rowFor(['WEBSITE'],true,true), projected=selectedHistoryFields(row)
 expect(()=>validatePublicResearchRun(projected)).not.toThrow()
 const summary=publicPublicResearchSummary(projected)
 expect(summary.websiteTraversal).toMatchObject({maxDepth:1,maxLinks:100})
 expect(summary.receipts[0].linkScan.approvedLinkCount).toBe(1)
 expect(summary.receipts[1].discovery).toMatchObject({parentOrdinal:0,parentContentHash:summary.receipts[0].responseTextHash,depth:1})
})

test('scan truncation preserves complete originals but makes the terminal and category result partial',()=>{
 const row=rowFor(['WEBSITE'],true,true)
 Object.assign(row.publicResearch.operations[0].receipt.linkScan,{observedAnchorCount:100,truncated:true})
 row.publicResearch.ledgerHash=publicResearchLedgerHash(row.publicResearch)
 expect(()=>validatePublicResearchRun(row)).toThrow()
 row.status='PARTIALLY_SUCCEEDED'
 expect(()=>validatePublicResearchRun(row)).not.toThrow()
 const summary=publicPublicResearchSummary(row)
 expect(summary.categories.find(category=>category.key==='WEBSITE').status).toBe('PARTIAL')
 expect(summary.qualifications).toContain('WEBSITE_LINK_SCAN_LIMIT_REACHED')
 expect(row.outcomes.every(outcome=>outcome.evidenceObjectCount===1)).toBe(true)
})

test.each(['missing opt-in','missing parent scan','missing child lineage','wrong parent','wrong parent hash','wrong depth',
 'base with child','unobserved child','false scan count','child scan','wrong child input','wrong root URL'])(
 'refuses inconsistent traversal lineage: %s',kind=>{
 const state=rowFor(['WEBSITE'],true,true).publicResearch, root=state.operations[0],child=state.operations[1]
 if(kind==='missing opt-in')delete state.plan.websiteTraversal
 if(kind==='missing parent scan')delete root.receipt.linkScan
 if(kind==='missing child lineage')delete child.discovery
 if(kind==='wrong parent')child.discovery.parentOrdinal=1
 if(kind==='wrong parent hash')child.discovery.parentContentHash='sha256:'+'f'.repeat(64)
 if(kind==='wrong depth')child.discovery.depth=2
 if(kind==='base with child'){root.receipt.linkScan.baseUnsupported=true;root.receipt.linkScan.approvedLinkCount=0}
 if(kind==='unobserved child')root.receipt.linkScan.approvedLinkCount=0
 if(kind==='false scan count')root.receipt.linkScan.observedAnchorCount=0
 if(kind==='child scan')child.receipt.linkScan={...root.receipt.linkScan}
 if(kind==='wrong child input')child.inputIndex=0
 if(kind==='wrong root URL')root.requestDescriptor.url='https://unit.example/about'
 root.requestHash=publicResearchHash(root.requestDescriptor)
 const {planHash,...body}=state.plan;state.plan.planHash=publicResearchHash(body);state.ledgerHash=publicResearchLedgerHash(state)
 expect(()=>validatePublicResearchState(state)).toThrow()
})


test('a complete parent captured at the total deadline stays partial when its approved child was never attempted',()=>{
 const row=rowFor(['WEBSITE'],true,true), state=row.publicResearch
 state.operations.pop();state.operations[0].outcome='PARTIAL';state.ledgerSequence=2
 state.ledgerHash=publicResearchLedgerHash(state);row.status='PARTIALLY_SUCCEEDED';row.outcomes=buildPublicResearchOutcomes(row,true)
 expect(publicResearchTerminalStatus(state)).toBe('PARTIALLY_SUCCEEDED')
 expect(()=>validatePublicResearchRun(row)).not.toThrow()
 expect(row.outcomes[0].evidenceObjectCount).toBe(1)
 expect(row.outcomes[1]).toMatchObject({status:'UNATTEMPTED',reason:'PUBLIC_RESEARCH_NOT_ATTEMPTED'})
})


// Unit samples only: exercise the public projection, never dispatch or persist.
const discoveryRow = (results = [{ title: 'Unit title', url: 'https://unit.example/about', content: 'Unit snippet' }], httpStatus = 200, searchResultScope) => {
 const row = rowFor(['SEARCH', 'WEBSITE'], true), plan = row.publicResearch.plan
 if (searchResultScope) plan.searchResultScope = searchResultScope
 const configuration = row.researchConfiguration
 Object.assign(configuration, { contractVersion: 'public-research-configuration.v1',
  scope: { customerId: row.customerId, tenantId: row.tenantId, runtimeInstanceId: row.runtimeInstanceId, runtimeInstanceKey: row.runtimeInstanceKey },
  contextSource: 'USER_PREPARED_CONTEXT_BRIEF', context: { companyName: 'Unit only', marketRegion: '', targetOffer: '', notes: '' },
  coverage: 'STANDARD', savedAt: row.createdAt, savedBy: row.actorUserId, saveAuditId: 'a'.repeat(24) })
 Object.assign(configuration.settings, { legalEntity: '', countryCode: '', entityIdentifier: '', entityConfirmed: false, ukSubsidiary: false, instructions: '' })
 configuration.purpose = configurationPurpose(configuration.context)
 configuration.configurationHash = researchConfigurationHash(configuration)
 plan.binding.configurationHash = configuration.configurationHash
 plan.sourceAccess.configurationHash = configuration.configurationHash
 const { planHash: _planHash, ...planBody } = plan
 plan.planHash = publicResearchHash(planBody)
 row.inputs = publicResearchInputDescriptors(plan); row.acquisitionProfile = 'STANDARD'
 const request = { selector: { configurationVersion: configuration.configurationVersion,
  configurationHash: configuration.configurationHash, basisStateVersion: configuration.basisStateVersion },
  settings: configuration.settings, approvedHostname: plan.hostname, approvedTerms: plan.approvedTerms }
 const prepared = prepareTavilySearchRequest(request), operation = row.publicResearch.operations[0]
 operation.requestDescriptor = { method: 'POST', url: prepared.descriptor.url, body: prepared.body }
 operation.requestHash = publicResearchHash(operation.requestDescriptor)
 operation.operationId = publicResearchOperationId(row, operation)
 const body = JSON.stringify(httpStatus === 200 ? { query: prepared.query, request_id: 'unit-request', results, usage: { credits: 1 }, response_time: 0.01 } : {})
 Object.assign(operation.receipt, { httpStatus, responseText: body, responseTextHash: sourceEvidenceHash(body), bytesRead: Buffer.byteLength(body) })
 operation.mapping = adaptTavilySearchTransportResponse({ request, transport: operation.receipt, searchResultScope: plan.searchResultScope })
 if (httpStatus !== 200) {
  row.publicResearch.operations.pop(); operation.outcome = 'FAILED'; row.status = 'FAILED'; row.canonicalSaved = false
  delete row.outputStateVersion; delete row.saveAuditId; delete row.saveAuditSignature; delete row.saveAuditSignatureVersion
 } else operation.outcome = results.length ? 'SUCCEEDED' : 'EMPTY'
 row.publicResearch.ledgerSequence = row.publicResearch.operations.length * 2
 row.publicResearch.ledgerHash = publicResearchLedgerHash(row.publicResearch)
 row.outcomes = buildPublicResearchOutcomes(row, row.canonicalSaved)
 return row
}
test('native discovery projection includes verified query binding and discovery-only snippets without changing the row', () => {
 const row = discoveryRow(), before = JSON.stringify(row), discovery = publicAcquisitionRun(row).discovery
 expect(discovery).toMatchObject({ classification: 'DISCOVERY_METADATA_ONLY', originalEvidence: false, status: 'SUCCESS',
  queryBinding: { contractVersion: 'tavily-query-binding.v2', submittedQuery: 'unit.example', providerQuery: 'unit.example', normalization: 'EXACT' },
  items: [{ url: 'https://unit.example/about', title: 'Unit title', snippet: 'Unit snippet', resultOrder: 1 }] })
 expect(discovery.requestHash).toBe(row.publicResearch.operations[0].requestHash)
 expect(discovery.responseHash).toBe(row.publicResearch.operations[0].receipt.responseTextHash)
 expect(JSON.stringify(row)).toBe(before)
})
test.each([200, 429, 503])('empty/error native discovery projection preserves actual HTTP %s without inventing items', httpStatus => {
 const discovery = publicAcquisitionRun(discoveryRow([], httpStatus)).discovery
 expect(discovery.items).toEqual([])
 expect(discovery.status).toBe(httpStatus === 200 ? 'EMPTY' : httpStatus === 429 ? 'RATE_LIMITED' : 'UNAVAILABLE')
 expect(Boolean(discovery.queryBinding)).toBe(httpStatus === 200)
})
test.each(['mapping', 'request'])('native discovery projection refuses resealed %s drift against the observed transport', kind => {
 const row = discoveryRow(), operation = row.publicResearch.operations[0]
 if (kind === 'mapping') operation.mapping.items[0].snippet = 'Changed snippet'
 else { operation.requestDescriptor.body.query = 'different'; operation.requestHash = publicResearchHash(operation.requestDescriptor); operation.operationId = publicResearchOperationId(row, operation) }
 row.publicResearch.ledgerHash = publicResearchLedgerHash(row.publicResearch)
 expect(() => publicAcquisitionRun(row)).toThrow()
})


// Unit-only transport prefixes: no dispatch, database, or audit rewrite.
test.each([null, 200, 429].flatMap(httpStatus => [false, true].map(cancelled => [httpStatus, cancelled])))(
 'saved timeout with observed HTTP %s remains readable (cancelled: %s)', (httpStatus, cancelled) => {
 const row = discoveryRow([], 503), operation = row.publicResearch.operations[0], plan = row.publicResearch.plan
 const request = { selector: { configurationVersion: plan.binding.configurationVersion,
  configurationHash: plan.binding.configurationHash, basisStateVersion: plan.binding.basisStateVersion },
  settings: row.researchConfiguration.settings, approvedHostname: plan.hostname, approvedTerms: plan.approvedTerms }
 Object.assign(operation.receipt, { httpStatus: null, transportOutcome: 'TIMEOUT', bodyComplete: false,
  responseText: '{', responseTextHash: sourceEvidenceHash('{'), bytesRead: 1 })
 operation.mapping = adaptTavilySearchTransportResponse({ request, transport: operation.receipt })
 operation.outcome = 'UNKNOWN'
 // The saved receipt preserves headers actually observed before the body timeout.
 operation.receipt.httpStatus = httpStatus
 row.publicResearch.ledgerHash = publicResearchLedgerHash(row.publicResearch)
 row.outcomes = buildPublicResearchOutcomes(row, false)
 if (cancelled) {
  row.status = 'CANCELLED'; row.reason = 'CANCELLED_BEFORE_SAVE'
  row.outcomes = row.inputs.map(input => ({ kind: input.kind, inputIndex: input.inputIndex,
   status: 'CANCELLED', evidenceObjectCount: 0, reason: row.reason }))
 }
 const before = JSON.stringify(row)
 expect(() => validatePublicResearchRun(selectedHistoryFields(row))).not.toThrow()
 const projected = publicAcquisitionRun(selectedHistoryFields(row))
 expect(projected.discovery).toMatchObject({ status: 'UNAVAILABLE', items: [],
  responseHash: sourceEvidenceHash('{') })
 expect(projected.discovery).not.toHaveProperty('queryBinding')
 expect(projected.publicResearch.receipts[0]).toMatchObject({ httpStatus, providerRequestId: null })
 expect(projected.publicResearch.categories.find(category => category.key === 'SEARCH'))
  .toMatchObject({ status: cancelled ? 'CANCELLED' : 'UNKNOWN', unknownCount: 1 })
 expect(JSON.stringify(row)).toBe(before)
})


const nativeNewsRow = () => {
  const row = discoveryRow(), plan = row.publicResearch.plan, configuration = row.researchConfiguration
  configuration.settings.sources = ['NEWS']; configuration.configurationHash = researchConfigurationHash(configuration)
  plan.binding.configurationHash = plan.sourceAccess.configurationHash = configuration.configurationHash
  plan.sourceAccess.search.status = 'NOT_APPLICABLE'; plan.selectedCategories = ['NEWS']; plan.approvedTerms = []
  plan.newsCapture = { contractVersion: 'public-research-news-capture.v1' }
  Object.assign(plan.limits, { maxSearchRequests: 0, maxRegistryRequests: 0, maxPages: 1,
    maxCostMicros: 0, searchRequestCostMicros: 0, registryRequestCostMicros: 0 })
  const { planHash: oldHash, ...body } = plan; plan.planHash = publicResearchHash(body)
  const operation = row.publicResearch.operations[1]
  Object.assign(operation, { ordinal: 0, category: 'NEWS' })
  operation.receipt.contractVersion = 'public-research-news-receipt.v1'
  const source = { sourceId: operation.capture.sourceId, sourceType: 'WEBSITE', sourceRef: 'https://unit.example/',
    contentHash: operation.capture.contentHash, sourceCapture: { sourceId: operation.capture.sourceId,
      originalContentHash: operation.capture.contentHash, capturedAt: operation.completedAt } }
  const html = '<script type="application/ld+json">' + JSON.stringify({
    '@context': 'https://schema.org', '@type': 'NewsArticle', mainEntityOfPage: { '@id': source.sourceRef },
    name: 'Unit article', publisher: { '@type': 'Organization', name: 'Unit publisher' } }) + '</script>'
  source.contentHash = source.sourceCapture.originalContentHash = operation.capture.contentHash = operation.receipt.responseTextHash = sourceEvidenceHash(html)
  operation.receipt.bytesRead = Buffer.byteLength(html)
  source.publicResearchProvenance = buildNativeNewsSource(source, html)
  operation.capture.provenanceHash = publicResearchHash(source.publicResearchProvenance)
  operation.operationId = publicResearchOperationId(row, operation)
  row.publicResearch.operations = [operation]; row.publicResearch.ledgerSequence = 2
  row.publicResearch.ledgerHash = publicResearchLedgerHash(row.publicResearch)
  row.inputs = publicResearchInputDescriptors(plan); row.outcomes = buildPublicResearchOutcomes(row, true)
  return { row, source }
}

// Unit-only combined records: no persistence, provider request or human decision.
const combinedResearchRow = (searchResultScope) => {
  const row = discoveryRow(searchResultScope ? [{url:'https://unit.example/a',title:'A',content:'Unit'},{url:'https://other.example/b',title:'B',content:'Unit'}] : undefined, 200, searchResultScope), state = row.publicResearch, plan = state.plan, config = row.researchConfiguration
  const targets = ['https://unit.example/', 'https://unit.example/about', 'https://unit.example/news']
  config.settings.sources = ['WEBSITE', 'SEARCH', 'NEWS']; config.settings.startingUrls = targets
  config.configurationHash = researchConfigurationHash(config)
  plan.binding.configurationHash = plan.sourceAccess.configurationHash = config.configurationHash
  plan.selectedCategories = [...config.settings.sources]; plan.startingUrls = targets; plan.limits.maxPages = targets.length
  plan.newsCapture = { contractVersion: 'public-research-news-capture.v2', articleUrl: targets[2] }
  const access = plan.sourceAccess.sources[0]
  plan.sourceAccess.sources = targets.map(url => ({ ...structuredClone(access), url, basis: { ...structuredClone(access.basis), url } }))
  const { planHash: previousHash, ...body } = plan; plan.planHash = publicResearchHash(body)
  const website = state.operations[1], about = structuredClone(website), news = structuredClone(website)
  about.ordinal = 2; about.inputIndex = 1; about.requestDescriptor.url = targets[1]; about.capture.sourceId = 'unit-about'
  news.ordinal = 3; news.inputIndex = 2; news.category = 'NEWS'; news.requestDescriptor.url = targets[2]; news.capture.sourceId = 'unit-news'
  const source = { sourceId: news.capture.sourceId, sourceType: 'WEBSITE', sourceRef: targets[2], contentHash: '',
    sourceCapture: { sourceId: news.capture.sourceId, originalContentHash: '', capturedAt: news.completedAt } }
  const html = '<script type="application/ld+json">' + JSON.stringify({ '@context': 'https://schema.org', '@type': 'NewsArticle',
    mainEntityOfPage: { '@id': source.sourceRef }, name: 'Unit article', publisher: { '@type': 'Organization', name: 'Unit publisher' } }) + '</script>'
  source.contentHash = source.sourceCapture.originalContentHash = news.capture.contentHash = news.receipt.responseTextHash = sourceEvidenceHash(html)
  source.publicResearchProvenance = buildNativeNewsSource(source, html)
  news.capture.provenanceHash = publicResearchHash(source.publicResearchProvenance)
  news.receipt.contractVersion = 'public-research-news-receipt.v1'; news.receipt.bytesRead = Buffer.byteLength(html)
  state.operations = [state.operations[0], website, about, news]
  for (const operation of state.operations) {
    operation.requestHash = publicResearchHash(operation.requestDescriptor)
    operation.operationId = publicResearchOperationId(row, operation)
  }
  state.ledgerSequence = state.operations.length * 2; state.ledgerHash = publicResearchLedgerHash(state)
  row.inputs = publicResearchInputDescriptors(plan); row.outcomes = buildPublicResearchOutcomes(row, true)
  return { row, source }
}

test('one native combined receipt preserves Search metadata and distinct Website/News originals', () => {
  const { row, source } = combinedResearchRow(), before = JSON.stringify(row)
  const projected = publicAcquisitionRun(selectedHistoryFields(row))
  expect(projected.discovery).toMatchObject({ originalEvidence: false, classification: 'DISCOVERY_METADATA_ONLY' })
  expect(projected.publicResearch.newsCapture).toMatchObject({ articleUrl: source.sourceRef, inputIndex: 2 })
  expect(projected.publicResearch.receipts.map(item => item.category)).toEqual(['SEARCH', 'WEBSITE', 'WEBSITE', 'NEWS'])
  expect(projected.publicResearch.categories.find(item => item.key === 'WEBSITE')).toMatchObject({ evidenceObjectCount: 2, notAttemptedCount: 0 })
  expect(projected.publicResearch.categories.find(item => item.key === 'NEWS')).toMatchObject({ evidenceObjectCount: 1, notAttemptedCount: 0 })
  expect(() => assertPublicResearchCaptureSource(row.publicResearch.plan, row.publicResearch.operations[3], source)).not.toThrow()
  expect(JSON.stringify(row)).toBe(before)
})

test('combined Website source cannot inherit News publisher provenance', () => {
  const { row, source } = combinedResearchRow(), operation = row.publicResearch.operations[1]
  const website = { sourceId: operation.capture.sourceId, sourceType: 'WEBSITE', sourceRef: operation.requestDescriptor.url,
    contentHash: operation.capture.contentHash }
  expect(() => assertPublicResearchCaptureSource(row.publicResearch.plan, operation, website)).not.toThrow()
  website.publicResearchProvenance = source.publicResearchProvenance
  expect(() => assertPublicResearchCaptureSource(row.publicResearch.plan, operation, website)).toThrow()
})

test.each(['category', 'URL', 'index', 'duplicate target', 'missing provenance'])(
  'combined history rejects a resealed %s mismatch', kind => {
    const { row } = combinedResearchRow(), state = row.publicResearch, article = state.operations[3]
    if (kind === 'category') article.category = 'WEBSITE'
    if (kind === 'URL') article.requestDescriptor.url = state.plan.startingUrls[1]
    if (kind === 'index') article.inputIndex = 1
    if (kind === 'duplicate target') state.operations[2].inputIndex = 0
    if (kind === 'missing provenance') delete article.capture.provenanceHash
    article.requestHash = publicResearchHash(article.requestDescriptor)
    article.operationId = publicResearchOperationId(row, article)
    state.ledgerHash = publicResearchLedgerHash(state)
    expect(() => validatePublicResearchRun(row)).toThrow()
  })

test('combined partial receipt identifies an unattempted News target without inventing a request', () => {
  const { row } = combinedResearchRow(), state = row.publicResearch
  state.operations.pop(); state.ledgerSequence = state.operations.length * 2; state.ledgerHash = publicResearchLedgerHash(state)
  row.status = publicResearchTerminalStatus(state); row.outcomes = buildPublicResearchOutcomes(row, true)
  expect(row.status).toBe('PARTIALLY_SUCCEEDED')
  const summary = publicAcquisitionRun(selectedHistoryFields(row)).publicResearch
  expect(summary.categories.find(item => item.key === 'NEWS')).toMatchObject({ status: 'NOT_ATTEMPTED', notAttemptedCount: 1, unknownCount: 0, failedCount: 0 })
  expect(summary.receipts).toHaveLength(3)
  expect(row.outcomes[3]).toMatchObject({ status: 'UNATTEMPTED', evidenceObjectCount: 0 })
})

test('combined history refuses a Succeeded claim while its News target was never attempted', () => {
  const { row } = combinedResearchRow(), state = row.publicResearch
  state.operations.pop(); state.ledgerSequence = state.operations.length * 2; state.ledgerHash = publicResearchLedgerHash(state)
  row.outcomes = buildPublicResearchOutcomes(row, true)
  expect(row.status).toBe('SUCCEEDED')
  expect(() => validatePublicResearchRun(row)).toThrow()
})
test('native News category, minimized receipt and provenance hash survive actual history projection', () => {
  const { row, source } = nativeNewsRow(), before = JSON.stringify(row)
  const projected = publicAcquisitionRun(selectedHistoryFields(row))
  expect(projected.publicResearch.categories.find(category => category.key === 'NEWS')).toMatchObject({ status: 'SUCCEEDED', evidenceObjectCount: 1 })
  expect(projected.publicResearch.receipts[0]).toMatchObject({ category: 'NEWS', bodyDisposition: 'NOT_RETAINED_IN_RUN',
    provenanceHash: publicResearchHash(source.publicResearchProvenance) })
  expect(() => assertPublicResearchCaptureSource(row.publicResearch.plan, row.publicResearch.operations[0], source)).not.toThrow()
  expect(JSON.stringify(row)).toBe(before)
})
test.each(['missing opt-in', 'unmarked body', 'missing provenance hash', 'wrong URL', 'wrong category'])(
  'rejects inconsistent native News receipt: %s', kind => {
    const { row } = nativeNewsRow(), operation = row.publicResearch.operations[0]
    if (kind === 'missing opt-in') delete row.publicResearch.plan.newsCapture
    if (kind === 'unmarked body') delete operation.receipt.contractVersion
    if (kind === 'missing provenance hash') delete operation.capture.provenanceHash
    if (kind === 'wrong URL') operation.requestDescriptor.url = 'https://unit.example/other'
    if (kind === 'wrong category') operation.category = 'WEBSITE'
    operation.requestHash = publicResearchHash(operation.requestDescriptor); operation.operationId = publicResearchOperationId(row, operation)
    const { planHash, ...body } = row.publicResearch.plan; row.publicResearch.plan.planHash = publicResearchHash(body)
    row.publicResearch.ledgerHash = publicResearchLedgerHash(row.publicResearch)
    expect(() => validatePublicResearchState(row.publicResearch)).toThrow()
  })
test.each(['publisher', 'sourceId', 'requestedUrl'])('canonical save refuses changed News %s in either source copy', field => {
  const { row, source } = nativeNewsRow()
  source.publicResearchProvenance[field] = 'changed'
  expect(() => assertPublicResearchCaptureSource(row.publicResearch.plan, row.publicResearch.operations[0], source)).toThrow()
})


// Null transport is an actual public-projection shape, not a response body.
test.each(['refused', 'unknown'])('native News history preserves %s without a transport receipt', kind => {
  const { row } = nativeNewsRow(), operation = row.publicResearch.operations[0]
  Object.assign(operation, { outcome: kind === 'refused' ? 'FAILED' : 'UNKNOWN',
    failureReason: kind === 'refused' ? 'PUBLIC_RESEARCH_NOT_ATTEMPTED' : 'PUBLIC_RESEARCH_OPERATION_FAILED', receipt: null })
  delete operation.capture
  row.status = 'FAILED'; row.canonicalSaved = false
  for (const field of ['outputStateVersion', 'saveAuditId', 'saveAuditSignature', 'saveAuditSignatureVersion']) delete row[field]
  row.publicResearch.ledgerHash = publicResearchLedgerHash(row.publicResearch)
  row.outcomes = buildPublicResearchOutcomes(row, false)
  const before = JSON.stringify(row), projected = publicAcquisitionRun(selectedHistoryFields(row))
  expect(projected.publicResearch.receipts[0]).toMatchObject({ category: 'NEWS', phase: 'RECORDED',
    httpStatus: null, responseTextHash: null, providerRequestId: null, sourceId: null,
    bytesRead: 0, elapsedMs: 0, evidenceObjectCount: 0 })
  expect(projected.publicResearch.receipts[0]).not.toHaveProperty('bodyDisposition')
  expect(projected.publicResearch.receipts[0]).not.toHaveProperty('provenanceHash')
  expect(projected.publicResearch.categories.find(category => category.key === 'NEWS')).toMatchObject({
    status: kind === 'refused' ? 'FAILED' : 'UNKNOWN', completedCount: 1,
    failedCount: kind === 'refused' ? 1 : 0, unknownCount: kind === 'unknown' ? 1 : 0, evidenceObjectCount: 0 })
  expect(projected.outcomes).toEqual([expect.objectContaining({ kind: 'WEBSITE', inputIndex: 0, status: 'FAILED', evidenceObjectCount: 0 })])
  expect(JSON.stringify(row)).toBe(before)
})


test('scoped discovery projection revalidates actual body and preserves excluded and accepted provider positions',()=>{
 const row=discoveryRow([{url:'https://unit.example/a',title:'A',content:'Unit'},{url:'https://other.example/b',title:'B',content:'Unit'},{url:'https://unit.example/c',title:'C',content:'Unit'}],200,'EXCLUDE_OUT_OF_SCOPE_V1')
 const result=publicAcquisitionRun(row)
 expect(result.discovery.items.map(item=>item.resultOrder)).toEqual([1,3])
 expect(result.discovery.scopeDisposition).toMatchObject({receivedCount:3,excluded:[{url:'https://other.example/b',resultOrder:2}]})
 expect(result.publicResearch.qualifications).toContain('SEARCH_OUT_OF_SCOPE_RESULTS_EXCLUDED')
 row.publicResearch.operations[0].mapping.scopeDisposition.excluded[0].resultOrder=1;row.publicResearch.ledgerHash=publicResearchLedgerHash(row.publicResearch)
 expect(()=>publicAcquisitionRun(row)).toThrow()
})


test('excluded Search plus incomplete News transport emits nine truthful qualifications',()=>{
 const {row}=combinedResearchRow('EXCLUDE_OUT_OF_SCOPE_V1'),state=row.publicResearch,news=state.operations[3]
 delete news.capture;news.outcome='FAILED';news.failureReason='PUBLIC_RESEARCH_TRANSPORT_INVALID'
 Object.assign(news.receipt,{bodyComplete:false,transportOutcome:'TIMEOUT',responseTextHash:sourceEvidenceHash('prefix'),bytesRead:6})
 state.ledgerHash=publicResearchLedgerHash(state);row.status=publicResearchTerminalStatus(state);row.outcomes=buildPublicResearchOutcomes(row,true)
 const projected=publicAcquisitionRun(row)
 expect(projected.status).toBe('PARTIALLY_SUCCEEDED');expect(projected.publicResearch.qualifications).toHaveLength(9)
 expect(projected.publicResearch.qualifications).toContain('SEARCH_OUT_OF_SCOPE_RESULTS_EXCLUDED')
 expect(projected.publicResearch.qualifications).toContain('RESPONSE_PREFIX_OR_WITHHELD_BODY')
})


const nativeGithubRow = () => {
  const { row, source } = nativeNewsRow(), plan = row.publicResearch.plan, configuration = row.researchConfiguration
  const identity = { contractVersion: 'public-research-github-capture.v1', owner: 'unit-owner', repository: 'unit-repo', path: 'README.md', commit: 'a'.repeat(40) }
  const target = 'https://api.github.com/repos/unit-owner/unit-repo/contents/README.md?ref=' + 'a'.repeat(40)
  delete plan.newsCapture; plan.githubCapture = identity; plan.selectedCategories = ['GITHUB']; plan.startingUrls = [target]; plan.hostname = 'api.github.com'
  configuration.settings.sources = ['GITHUB']; configuration.settings.startingUrls = [target]
  configuration.configurationHash = researchConfigurationHash(configuration)
  plan.binding.configurationHash = plan.sourceAccess.configurationHash = configuration.configurationHash
  plan.sourceAccess.sources[0].url = plan.sourceAccess.sources[0].basis.url = target
  const { planHash, ...body } = plan; plan.planHash = publicResearchHash(body)
  source.sourceRef = target; source.publicResearchProvenance = buildNativeGithubSource(source, identity)
  const operation = row.publicResearch.operations[0]
  operation.category = 'GITHUB'; operation.requestDescriptor.url = target; operation.requestHash = publicResearchHash(operation.requestDescriptor)
  operation.receipt.contractVersion = 'public-research-github-receipt.v1'
  operation.capture.provenanceHash = publicResearchHash(source.publicResearchProvenance)
  operation.operationId = publicResearchOperationId(row, operation)
  row.publicResearch.ledgerHash = publicResearchLedgerHash(row.publicResearch)
  row.inputs = publicResearchInputDescriptors(plan); row.outcomes = buildPublicResearchOutcomes(row, true)
  return { row, source }
}
test('native GitHub category, minimized receipt and source identity survive existing history projection', () => {
  const { row, source } = nativeGithubRow()
  const projected = publicAcquisitionRun(selectedHistoryFields(row))
  expect(projected.publicResearch.githubCapture.commit).toBe('a'.repeat(40))
  expect(projected.publicResearch.categories.find(category => category.key === 'GITHUB')).toMatchObject({ status: 'SUCCEEDED', evidenceObjectCount: 1 })
  expect(projected.publicResearch.receipts[0]).toMatchObject({ category: 'GITHUB', bodyDisposition: 'NOT_RETAINED_IN_RUN',
    provenanceHash: publicResearchHash(source.publicResearchProvenance) })
  expect(() => assertPublicResearchCaptureSource(row.publicResearch.plan, row.publicResearch.operations[0], source)).not.toThrow()
})
test.each(['missing marker', 'wrong target', 'missing provenance hash', 'unmarked receipt'])('rejects inconsistent native GitHub receipt %s', kind => {
  const { row } = nativeGithubRow(), operation = row.publicResearch.operations[0]
  if (kind === 'missing marker') delete row.publicResearch.plan.githubCapture
  if (kind === 'wrong target') operation.requestDescriptor.url += '&extra=1'
  if (kind === 'missing provenance hash') delete operation.capture.provenanceHash
  if (kind === 'unmarked receipt') delete operation.receipt.contractVersion
  operation.requestHash = publicResearchHash(operation.requestDescriptor); operation.operationId = publicResearchOperationId(row, operation)
  const { planHash, ...body } = row.publicResearch.plan; row.publicResearch.plan.planHash = publicResearchHash(body)
  row.publicResearch.ledgerHash = publicResearchLedgerHash(row.publicResearch)
  expect(() => validatePublicResearchState(row.publicResearch)).toThrow()
})

const industryUnitUrl = 'https://www.gov.uk/government/statistics/unit-release/unit-release'
const industryUnitMarker = { contractVersion: 'public-research-industry-capture.v1', reportUrl: industryUnitUrl,
  reportingPeriodQuote: 'at the start of 2026', reportCaveatQuote: 'official statistics in development' }
const industryUnitHtml = '<link rel="canonical" href="' + industryUnitUrl + '">'
  + '<meta property="og:title" content="Unit statistical publication"><meta property="og:url" content="' + industryUnitUrl + '">'
  + '<meta name="govuk:format" content="html_publication"><meta name="govuk:schema-name" content="html_publication">'
  + '<meta name="govuk:primary-publishing-organisation" content="Unit department"><meta name="govuk:first-published-at" content="2026-11-05T08:50:47+00:00">'
  + '<meta name="govuk:content-id" content="11111111-1111-4111-8111-111111111111">'
  + '<h1>Unit statistical publication</h1><p>Unit business counts at the start of 2026 are attributed estimates, with official statistics in development. Other measures need their own footnotes.</p>'
const nativeIndustryRow = () => {
  const { row, source } = nativeNewsRow(), plan = row.publicResearch.plan, configuration = row.researchConfiguration
  delete plan.newsCapture; plan.industryCapture = { ...industryUnitMarker }; plan.selectedCategories = ['INDUSTRY']
  plan.startingUrls = [industryUnitUrl]; plan.hostname = 'www.gov.uk'
  configuration.settings.sources = ['INDUSTRY']; configuration.settings.startingUrls = [industryUnitUrl]
  configuration.configurationHash = researchConfigurationHash(configuration)
  plan.binding.configurationHash = plan.sourceAccess.configurationHash = configuration.configurationHash
  plan.sourceAccess.sources[0].url = plan.sourceAccess.sources[0].basis.url = industryUnitUrl
  const { planHash, ...body } = plan; plan.planHash = publicResearchHash(body)
  const text = 'Unit report at the start of 2026 uses official statistics in development'
  source.sourceRef = source.finalUrl = industryUnitUrl; source.contentHash = sourceEvidenceHash(industryUnitHtml)
  Object.assign(source.sourceCapture, { originalContentHash: source.contentHash, captureTextHash: sourceEvidenceHash(text), textLength: text.length })
  source.publicResearchProvenance = buildNativeIndustrySource(source, industryUnitHtml, text, industryUnitMarker)
  const operation = row.publicResearch.operations[0]
  operation.category = 'INDUSTRY'; operation.requestDescriptor.url = industryUnitUrl
  operation.requestHash = publicResearchHash(operation.requestDescriptor)
  Object.assign(operation.receipt, { contractVersion: 'public-research-industry-receipt.v1', responseTextHash: source.contentHash, bytesRead: Buffer.byteLength(industryUnitHtml) })
  operation.capture.contentHash = source.contentHash; operation.capture.provenanceHash = publicResearchHash(source.publicResearchProvenance)
  operation.operationId = publicResearchOperationId(row, operation); row.publicResearch.ledgerHash = publicResearchLedgerHash(row.publicResearch)
  row.inputs = publicResearchInputDescriptors(plan); row.outcomes = buildPublicResearchOutcomes(row, true)
  return { row, source }
}
test('Industry minimized Run and source metadata survive current history projection', () => {
  const { row, source } = nativeIndustryRow(), projected = publicAcquisitionRun(selectedHistoryFields(row))
  expect(projected.publicResearch.industryCapture).toEqual(industryUnitMarker)
  expect(projected.publicResearch.categories.find(c => c.key === 'INDUSTRY')).toMatchObject({ status: 'SUCCEEDED', evidenceObjectCount: 1 })
  expect(projected.publicResearch.receipts[0]).toMatchObject({ category: 'INDUSTRY', bodyDisposition: 'NOT_RETAINED_IN_RUN', provenanceHash: publicResearchHash(source.publicResearchProvenance) })
  expect(() => assertPublicResearchCaptureSource(row.publicResearch.plan, row.publicResearch.operations[0], source)).not.toThrow()
})
test.each(['missing marker', 'wrong target', 'missing provenance hash', 'unmarked receipt'])(
  'Industry refuses inconsistent saved Run: %s', kind => {
    const { row } = nativeIndustryRow(), operation = row.publicResearch.operations[0]
    if (kind === 'missing marker') delete row.publicResearch.plan.industryCapture
    if (kind === 'wrong target') operation.requestDescriptor.url += '?extra=1'
    if (kind === 'missing provenance hash') delete operation.capture.provenanceHash
    if (kind === 'unmarked receipt') delete operation.receipt.contractVersion
    operation.requestHash = publicResearchHash(operation.requestDescriptor); operation.operationId = publicResearchOperationId(row, operation)
    const { planHash, ...body } = row.publicResearch.plan; row.publicResearch.plan.planHash = publicResearchHash(body)
    row.publicResearch.ledgerHash = publicResearchLedgerHash(row.publicResearch)
    expect(() => validatePublicResearchState(row.publicResearch)).toThrow()
  })
test.each(['reportingPeriodQuote', 'reportCaveatQuote'])('Industry source scope remains bound to plan: %s', key => {
  const { row, source } = nativeIndustryRow(), operation = row.publicResearch.operations[0]
  source.publicResearchProvenance[key] = 'Other nominated text'; operation.capture.provenanceHash = publicResearchHash(source.publicResearchProvenance)
  expect(() => assertPublicResearchCaptureSource(row.publicResearch.plan, operation, source)).toThrow()
})

test('Industry successful Run requires canonical material to have been saved', () => {
  const { row } = nativeIndustryRow()
  row.canonicalSaved = false
  delete row.outputStateVersion; delete row.saveAuditId; delete row.saveAuditSignature; delete row.saveAuditSignatureVersion
  row.outcomes = buildPublicResearchOutcomes(row, false)
  expect(() => validatePublicResearchRun(row)).toThrow()
})
