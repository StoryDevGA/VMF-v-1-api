import { randomUUID } from 'node:crypto'
import dns from 'node:dns/promises'
import { afterEach, describe, expect, jest, test } from '@jest/globals'
import mongoose from 'mongoose'
import User from '../models/User.js'
import Role from '../models/Role.js'
import Customer from '../models/Customer.js'
import Tenant from '../models/Tenant.js'
import AuditLog from '../models/AuditLog.js'
import RuntimeAcquisitionRun from '../models/RuntimeAcquisitionRun.js'
import auditService from '../services/auditService.js'
import { snapshotHash } from '../utils/outcomeEvidenceSnapshot.js'
import RuntimeEvidenceSource from '../models/RuntimeEvidenceSource.js'
import FrameworkPackage from '../models/FrameworkPackage.js'
import { customerSuppliedResearchInputSchema, readCustomerResearchDeclaration,
  validateCustomerReportSubmission, projectCustomerSuppliedResearch } from '../services/customerSuppliedResearchContract.js'
import { ingestUploadedDocumentDiscoveryEvidence, readAcquiredDocumentMaterials,
  readAcquiredDocumentOriginal, buildDiscoverySourceRegistry } from '../services/discoveryIntelligenceService.js'
import { buildDiscoveryEvidencePack, planDiscoveryAcquisition } from '../services/runtimeStateMutationService.js'
import { acquisitionRequestFingerprint, bindAcquisitionSourceProcessing, ACQUISITION_HISTORY_PROJECTION, readCustomerSuppliedCaptureRun,
  readCommittedAcquisition, recordAcquisitionTerminal, buildAcquisitionRunOutcomes } from '../services/acquisitionRunService.js'
import { originalByteHash, originalIdentity, assertOriginalContentReference, assertCustomerReportOriginalFits,
  originalPolicyReferenceSchema } from '../services/evidenceOriginalContentContract.js'
import { resolveCustomerOriginalPolicy, resolveOriginalFixturePolicy } from '../config/evidenceOriginalContentPolicy.js'
import { sourceMaterialFingerprint } from '../services/sourceVerificationContext.js'

// Invented material is confined to these unit tests. No application/DB/provider
// operation or genuine report is used by this suite.
const supplier = '1'.repeat(24)
const stamp = '2026-11-25T12:00:00.000Z'
const reportInput = () => ({ contractVersion: 'customer-supplied-research-input.v1',
  rightsConfirmed: true, rightsReference: 'Unit-only author declaration; not a runtime grant' })
const bytes = Buffer.from('\ufeffUnit report: an invented company supplies observability services.\r\nThe unit report preserves uncertain claims for human review.\r\n')
const file = () => ({ fileName: 'unit-report.txt', mimeType: 'text/plain', contentBase64: bytes.toString('base64') })
const payload = () => ({ customerSuppliedResearch: reportInput(), documentSources: [file()], requestKey: randomUUID(),
  inputs: { companyName: 'Unit company', companyWebsite: 'https://unit.example/', marketRegion: 'Unit region',
    targetOffer: 'Unit offer', notes: 'Unit context' }, acquisitionProfile: 'STANDARD', expectedUpdatedAt: stamp })
const produce = async (ids = { runId: randomUUID(), attemptId: randomUUID() }, report = true, delivery) => {
  const result = await ingestUploadedDocumentDiscoveryEvidence({ capturedAt: stamp, documentSources: [file()],
    acquisitionProfile: 'STANDARD', batchOutcomes: true, retainOriginalBytes: true, acquisitionIdentity: ids,
    ...(report ? { customerSuppliedResearch: { suppliedBy: supplier,
      declaration: readCustomerResearchDeclaration(reportInput()), ...(delivery ? { delivery } : {}) } } : {}) })
  return { result, material: readAcquiredDocumentMaterials(result)[0] }
}

describe('customer report passage selection (unit material only)', () => {
  const ingest = async (text, report = true) => ingestUploadedDocumentDiscoveryEvidence({
    capturedAt: stamp, acquisitionProfile: 'STANDARD', batchOutcomes: true,
    retainOriginalBytes: true, acquisitionIdentity: { runId: randomUUID(), attemptId: randomUUID() },
    documentSources: [{ ...file(), contentBase64: Buffer.from(text).toString('base64') }],
    ...(report ? { customerSuppliedResearch: { suppliedBy: supplier,
      declaration: readCustomerResearchDeclaration(reportInput()) } } : {}),
  })

  test.each([
    'The unit report describes a service that retains\ncustomer records for an explicitly bounded period.',
    'The unit report states: "Customers must review\neach supplied passage before making a decision."',
    'The unit report describes the review process (each\nsource remains qualified until a human decides.)',
  ])('retains a literal wrapped passage and closing punctuation: %s', async passage => {
    const text = `Contents\nService and customer evidence review 12\n\n${passage}`
    const result = await ingest(text)
    expect(result.evidenceObjects).toHaveLength(1)
    const support = result.evidenceObjects[0].evidenceSupport
    expect(support.exactExcerpt).toBe(passage)
    expect(text.slice(support.start, support.end)).toBe(passage)
    expect(support.excerptHash).toBe(originalByteHash(Buffer.from(passage)))
    expect(result.sources[0].sourceCapture.captureTextHash).toBe(originalByteHash(Buffer.from(text)))
    expect(result.evidenceObjects[0].reviewStatus).toBe('PENDING')
  })

  test('withholds repeated ambiguous spans and unpunctuated fragments without changing ordinary extraction', async () => {
    const repeated = 'The unit report records a complete statement for customer review.'
    const report = await ingest(`${repeated}\n\n${repeated}`)
    expect(report.evidenceObjects).toEqual([])
    const fragment = 'Service and customer evidence review procedures for unit records 12'
    const withheld = await ingest(fragment)
    expect(withheld.evidenceObjects).toEqual([])
    expect(withheld.sourceRegistry).toHaveLength(1)
    const ordinary = await ingest(fragment, false)
    expect(ordinary.evidenceObjects).toHaveLength(1)
    expect(ordinary.evidenceObjects[0].evidenceSupport.exactExcerpt).toBe(fragment)
  })
})
const urlDelivery = () => {
  const url='https://unit.example/unit-report.txt'
  const authorization={owner:'PRODUCT_GOVERNANCE',scope:{customerId:'2'.repeat(24),tenantId:'3'.repeat(24)},url,
    policyId:'UNIT',policyVersion:'1',reference:'Unit-only capture basis',kind:'PUBLISHER_TERMS',decision:'ALLOWED',legalStatus:'CONFIRMED',
    retentionAllowed:true,recordedAt:'2026-11-25T11:00:00.000Z',reviewBy:'2026-11-26T12:00:00.000Z'}
  return {mode:'PUBLIC_URL',url,fileName:'unit-report.txt',contentType:'text/plain',httpStatus:200,retrievedAt:stamp,
    authorization,authorizationHash:'sha256:'+snapshotHash(authorization)}
}
test('URL report binds its exact URL request and actual file bytes to the existing document receipt',async()=>{
  const delivery=urlDelivery(), {result}=await produce(undefined,true,delivery), source=result.sourceRegistry[0]
  const context={runId:source.customerSuppliedResearch.runId,executionAttemptId:source.customerSuppliedResearch.attemptId,
    row:{acquisitionProfile:'STANDARD',inputs:[{kind:'BRIEF',inputIndex:0,contentHash:'a'.repeat(64)},
      {kind:'DOCUMENT',inputIndex:0,contentHash:snapshotHash(delivery.url)}]}}
  const pack={inputComplete:true,evidenceObjects:result.evidenceObjects,sourceRegistry:result.sourceRegistry,lineage:{sources:result.sources},
    acquisition:{documentAcquisition:{latestAttempt:{items:result.itemOutcomes}}}}
  bindAcquisitionSourceProcessing(context,pack)
  expect(source.processingReceipt.contentHash).toBe(originalByteHash(bytes));expect(source.sourceRef).toBe(delivery.url)
  expect(context.row.inputs[1].contentHash).not.toBe(source.contentHash.slice(7))
  const runtime={_id:'4'.repeat(24),customerId:'2'.repeat(24),tenantId:'3'.repeat(24),runtimeInstanceKey:'unit-report',revision:{revisionNumber:1}}
  expect(assertCustomerReportOriginalFits(source,runtime)).toMatchObject({inputKind:'PUBLIC_URL',byteHash:originalByteHash(bytes),binding:{sourceLocator:delivery.url}})
  context.row.inputs[1].contentHash='f'.repeat(64)
  expect(()=>bindAcquisitionSourceProcessing(context,pack)).toThrow()
})
test('complete non-ASCII original reference is bounded before canonical save',async()=>{
  const {result}=await produce(undefined,true,urlDelivery()), source=result.sourceRegistry[0]
  source.customerSuppliedResearch.declaration.rightsReference='界'.repeat(1000)
  const record=source.customerSuppliedResearch.delivery.authorization
  record.reference='界'.repeat(500)
  record.attribution={publisher:'界'.repeat(160),licenceUrl:'https://unit.example/licence',statement:'界'.repeat(1000)}
  source.customerSuppliedResearch.delivery.authorizationHash='sha256:'+snapshotHash(record)
  expect(()=>assertCustomerReportOriginalFits(source,{_id:'4'.repeat(24),customerId:'2'.repeat(24),tenantId:'3'.repeat(24),
    runtimeInstanceKey:'unit-report',revision:{revisionNumber:1}})).toThrow(expect.objectContaining({code:'EVIDENCE_ORIGINAL_REFERENCE_INVALID'}))
})
const policyFor = (source, acquiredDocumentBinding, action = 'retain', actorUserId = supplier, policy) => {
  const ref = { binding: { customerId: '2'.repeat(24), tenantId: '3'.repeat(24), runtimeInstanceId: '4'.repeat(24),
    runtimeInstanceKey: 'unit-report', revisionNumber: 1, sourceId: source.sourceId,
    sourceContentHash: source.contentHash, sourceLocator: source.fileName },
  inputKind: 'UPLOADED_FILE', byteHash: source.contentHash, ...(policy ? { policy } : {}) }
  return { ref, result: resolveCustomerOriginalPolicy({ ref, source, action, actorUserId, acquiredDocumentBinding },
    { APP_ENV: 'development', NODE_ENV: 'development' }) }
}

test('unknown optional declarations remain null; source/tool quality is not invented', () => {
  expect(readCustomerResearchDeclaration(reportInput())).toEqual({ rightsConfirmed: true,
    rightsReference: reportInput().rightsReference, tool: null, model: null, searchMethod: null, citationUrls: [] })
})
test.each([undefined, false, null, 'true', 1])('requires explicit affirmative rights, not %s', value => {
  expect(customerSuppliedResearchInputSchema.safeParse({ ...reportInput(), rightsConfirmed: value }).success).toBe(false)
})
test.each(['suppliedBy', 'suppliedAt', 'originalByteHash', 'rightsStatus', 'policy'])('rejects caller-owned %s', key => {
  expect(customerSuppliedResearchInputSchema.safeParse({ ...reportInput(), [key]: 'forged' }).success).toBe(false)
})
test.each(['javascript:alert(1)', 'https://name:secret@unit.example/', 'file:///report'])('refuses unsafe declared citation %s without fetching it', url => {
  expect(customerSuppliedResearchInputSchema.safeParse({ ...reportInput(), citationUrls: [url] }).success).toBe(false)
})
test('metadata is bounded in UTF8 bytes as well as field length', () => {
  expect(customerSuppliedResearchInputSchema.safeParse({ ...reportInput(), rightsReference: '字'.repeat(1000),
    searchMethod: '字'.repeat(1000) }).success).toBe(false)
})
test.each(['profile', 'batch', 'key', 'format', 'text', 'publicResearch', 'controlledReplay', 'providerFreeSearch', 'researchConfiguration'])('refuses incompatible %s submission', kind => {
  const value = payload()
  if (kind === 'profile') value.acquisitionProfile = 'ENHANCED'
  else if (kind === 'batch') value.documentSources.push(file())
  else if (kind === 'key') delete value.requestKey
  else if (kind === 'format') value.documentSources[0].fileName = 'unit-report.md'
  else if (kind === 'text') value.documentSources[0].textContent = 'not exact supplied bytes'
  else value[kind] = {}
  expect(() => validateCustomerReportSubmission(value)).toThrow()
})

test('exact unit bytes, server origin and pending supports survive the maintained material handoff', async () => {
  const ids = { runId: randomUUID(), attemptId: randomUUID() }, { result, material } = await produce(ids)
  const acquired = readAcquiredDocumentOriginal(material), source = result.sourceRegistry[0]
  expect(acquired.bytes).toEqual(bytes)
  expect(source.contentHash).toBe(originalByteHash(bytes))
  expect(source.customerSuppliedResearch).toMatchObject({ suppliedBy: supplier, suppliedAt: stamp,
    runId: ids.runId, attemptId: ids.attemptId, originalByteHash: originalByteHash(bytes),
    classification: 'CUSTOMER_SUPPLIED_RESEARCH', rightsStatus: 'CUSTOMER_DECLARED_NOT_VERIFIED' })
  expect(acquired.binding.customerSuppliedResearch).toEqual(source.customerSuppliedResearch)
  expect(result.evidenceObjects.length).toBeGreaterThan(0)
  expect(result.evidenceObjects.every(item => item.reviewStatus === 'PENDING' && item.sourceId === source.sourceId)).toBe(true)
  expect(buildDiscoverySourceRegistry({ sourceRegistry: result.sourceRegistry,
    sources: result.sources, evidenceObjects: result.evidenceObjects })[0].customerSuppliedResearch).toEqual(source.customerSuppliedResearch)
  material.sourceRegistryEntry.customerSuppliedResearch.declaration.tool = 'tampered after seal'
  expect(() => readAcquiredDocumentOriginal(material)).toThrow()
})
test('new report Run versions the same file; ordinary document identity remains unchanged', async () => {
  const reportA = await produce(), reportB = await produce(), ordinaryA = await produce(undefined, false), ordinaryB = await produce(undefined, false)
  expect(reportA.result.sourceRegistry[0].sourceId).not.toBe(reportB.result.sourceRegistry[0].sourceId)
  expect(ordinaryA.result.sourceRegistry[0].sourceId).toBe(ordinaryB.result.sourceRegistry[0].sourceId)
  expect(ordinaryA.result.sourceRegistry[0]).not.toHaveProperty('customerSuppliedResearch')
})
test('request identity binds normalized declarations while leaving the ordinary request unchanged', () => {
  const value = payload(), args = { payload: value, actionKey: 'SAVE_DISCOVERY_INPUTS', actorUserId: supplier }
  const hash = acquisitionRequestFingerprint(args)
  expect(acquisitionRequestFingerprint({ ...args, payload: { ...value,
    customerSuppliedResearch: { ...value.customerSuppliedResearch, tool: 'Declared unit tool' } } })).not.toBe(hash)
  const ordinary = { ...value }; delete ordinary.customerSuppliedResearch
  expect(acquisitionRequestFingerprint({ ...args, payload: ordinary })).toBe(acquisitionRequestFingerprint({ ...args,
    payload: { ...ordinary, customerSuppliedResearch: undefined } }))
  expect(ACQUISITION_HISTORY_PROJECTION.customerSuppliedResearchHash).toBe(1)
})
test.each(['STANDARD', 'ENHANCED'])('report planner suppresses website transport and preserves saved brief under %s', profile => {
  const saved = payload().inputs, plan = planDiscoveryAcquisition({ inputs: { ...saved, notes: 'Different incoming brief' },
    acquisitionProfile: profile, previousEvidencePack: { inputs: saved }, customerSuppliedResearch: reportInput() })
  expect(plan.websiteSources).toEqual([])
  expect(plan.normalizedInputs.notes).toBe(saved.notes)
})
test('report builder appends without changing previous brief evidence or dispatching a website', async () => {
  const p = payload(), originals = [], oldFetch = globalThis.fetch
  const packageRead = jest.spyOn(FrameworkPackage, 'findById').mockResolvedValue(null)
  const fetch = jest.fn(() => { throw new Error('Unexpected unit transport') }); globalThis.fetch = fetch
  try {
    const previous = await buildDiscoveryEvidencePack({ inputs: { ...p.inputs, companyWebsite: '' }, acquisitionProfile: 'STANDARD' })
    const before = structuredClone(previous)
    const pack = await buildDiscoveryEvidencePack({ inputs: { ...p.inputs, notes: 'Do not replace saved brief' },
      previousEvidencePack: previous, acquisitionProfile: 'STANDARD', documentSources: p.documentSources,
      actorUserId: supplier, customerSuppliedResearch: validateCustomerReportSubmission(p), originalAcquisitions: originals,
      acquisitionExecution: { runId: randomUUID(), executionAttemptId: randomUUID() } })
    expect(fetch).not.toHaveBeenCalled()
    expect(pack.inputs).toEqual(before.inputs)
    expect(previous).toEqual(before)
    for (const old of before.evidenceObjects) expect(pack.evidenceObjects.find(item => item.evidenceObjectId === old.evidenceObjectId)).toEqual(old)
    for (const old of before.lineage.sources) expect(pack.lineage.sources.find(item => item.sourceId === old.sourceId)).toEqual(old)
    const report = pack.sourceRegistry.filter(source => source.customerSuppliedResearch)
    expect(report).toHaveLength(1); expect(originals).toHaveLength(1)
    expect(pack.evidenceObjects.filter(item => item.sourceId === report[0].sourceId).every(item => item.reviewStatus === 'PENDING')).toBe(true)
  } finally { globalThis.fetch = oldFetch; packageRead.mockRestore() }
})

test('unavailable report URL records a failed document input and preserves earlier evidence without dispatch',async()=>{
  const p=payload(), oldPolicy=process.env.PUBLIC_RESEARCH_OPERATING_POLICY
  delete process.env.PUBLIC_RESEARCH_OPERATING_POLICY
  const packageRead=jest.spyOn(FrameworkPackage,'findById').mockResolvedValue(null)
  const lookup=jest.spyOn(dns,'lookup').mockRejectedValue(Error('Unit must not resolve a host'))
  try {
    const previous=await buildDiscoveryEvidencePack({inputs:{...p.inputs,companyWebsite:''},acquisitionProfile:'STANDARD'})
    const before=structuredClone(previous)
    let failure
    try { await buildDiscoveryEvidencePack({inputs:previous.inputs,previousEvidencePack:previous,acquisitionProfile:'STANDARD',
      customerSuppliedResearch:validateCustomerReportSubmission(p),customerReportUrl:urlDelivery().url,actorUserId:supplier,
      originalAcquisitions:[],acquisitionExecution:{runId:randomUUID(),executionAttemptId:randomUUID()},
      runtimeInstance:{_id:'4'.repeat(24),customerId:'2'.repeat(24),tenantId:'3'.repeat(24)}}) } catch(error) { failure=error }
    expect(failure).toMatchObject({details:{documentItemOutcomes:[{inputIndex:0,status:'FAILED',reason:'REPORT_URL_SOURCE_ACCESS_REQUIRED'}]}})
    const context={runId:randomUUID(),payload:{customerReportUrl:urlDelivery().url},row:{inputs:[
      {kind:'BRIEF',inputIndex:0},{kind:'DOCUMENT',inputIndex:0,contentHash:snapshotHash(urlDelivery().url)}]}}
    expect(buildAcquisitionRunOutcomes(context,null,failure)[1]).toEqual({kind:'DOCUMENT',inputIndex:0,status:'FAILED',
      evidenceObjectCount:0,reason:'REPORT_URL_SOURCE_ACCESS_REQUIRED'})
    delete context.payload.customerReportUrl
    expect(buildAcquisitionRunOutcomes(context,null,failure)[1].reason).toBe('DOCUMENT_EXTRACTION_FAILED')
    expect(previous).toEqual(before);expect(lookup).not.toHaveBeenCalled()
  } finally { packageRead.mockRestore();lookup.mockRestore();if(oldPolicy===undefined)delete process.env.PUBLIC_RESEARCH_OPERATING_POLICY;else process.env.PUBLIC_RESEARCH_OPERATING_POLICY=oldPolicy }
})
describe('real customer policy is distinct from historical fixture authority', () => {
  test('policy binds source/origin/bytes and preserves unknowns for another permitted reader', async () => {
    const { result, material } = await produce(), source = result.sourceRegistry[0]
    const binding = readAcquiredDocumentOriginal(material).binding
    const { ref, result: policy } = policyFor(source, binding)
    expect(policy.reference.retentionDays).toBe(30)
    expect(policy.reference.customerSuppliedResearch.amendment).toBe('SS-058-AM02')
    expect(policy.reference).not.toHaveProperty('nativeResearch')
    const reference = { contractVersion: 'evidence-original-reference.v1', originalId: originalIdentity(ref), ...ref,
      byteLength: bytes.length, acquiredAt: stamp, policy: policy.reference, parent: null }
    expect(assertOriginalContentReference(reference, { source })).toEqual(reference)
    expect(policyFor(source, undefined, 'read', '5'.repeat(24), policy.reference).result.reference).toEqual(policy.reference)
    expect(() => policyFor(source, binding, 'retain', '5'.repeat(24))).toThrow()
    expect(() => assertOriginalContentReference({ ...reference, byteHash: `sha256:${'f'.repeat(64)}` })).toThrow()
    expect(() => assertOriginalContentReference(reference, { scope: { tenantId: '6'.repeat(24) } })).toThrow()
    const changed = structuredClone(source); changed.customerSuppliedResearch.declaration.tool = 'different declaration'
    expect(() => assertOriginalContentReference(reference, { source: changed })).toThrow()
    expect(sourceMaterialFingerprint(changed)).not.toBe(sourceMaterialFingerprint(source))
    expect(originalPolicyReferenceSchema.safeParse({ ...policy.reference, nativeResearch: {} }).success).toBe(false)
    expect(() => resolveOriginalFixturePolicy({ actorUserId: supplier, ...ref }, { APP_ENV: 'development', NODE_ENV: 'development' })).toThrow()
  })
  test.each(['production', 'test', 'missing'])('does not activate customer retention under %s environment', async kind => {
    const { result, material } = await produce(), source = result.sourceRegistry[0]
    const args = policyFor(source, readAcquiredDocumentOriginal(material).binding)
    expect(() => resolveCustomerOriginalPolicy({ ref: args.ref, source, action: 'retain', actorUserId: supplier,
      acquiredDocumentBinding: readAcquiredDocumentOriginal(material).binding },
    kind === 'missing' ? {} : { APP_ENV: kind, NODE_ENV: kind })).toThrow()
  })
  test('strict native source model preserves provenance and rejects a mismatched capture', async () => {
    const { result } = await produce(), source = result.sourceRegistry[0]
    const row = { customerId: '2'.repeat(24), tenantId: '3'.repeat(24), runtimeInstanceId: '4'.repeat(24),
      runtimeInstanceKey: 'unit-report', stateVersion: 'rsv2:123e4567-e89b-42d3-a456-426614174000',
      sourceStateVersion: 'rsv2:123e4567-e89b-42d3-a456-426614174000', sourceHash: `sha256:${'a'.repeat(64)}`,
      migrationReceiptId: '6'.repeat(24), sourceId: source.sourceId, sourceType: 'UPLOADED_DOCUMENT',
      sourceRef: source.fileName, contentHash: source.contentHash, sourceCapture: source.sourceCapture,
      customerSuppliedResearch: source.customerSuppliedResearch }
    const doc = new RuntimeEvidenceSource(row)
    expect(doc.validateSync()).toBeUndefined()
    expect(doc.toObject().customerSuppliedResearch).toEqual(source.customerSuppliedResearch)
    const changed = structuredClone(row); changed.customerSuppliedResearch.originalByteHash = `sha256:${'b'.repeat(64)}`
    expect(new RuntimeEvidenceSource(changed).validateSync()).toBeDefined()
    expect(() => projectCustomerSuppliedResearch({ ...source, publicResearchProvenance: {} })).toThrow()
  })
})

describe('customer report signed Run witness (unit model reads only)', () => {
  afterEach(() => jest.restoreAllMocks())
  const reader = '5'.repeat(24)
  const query = value => {
    const promise = Promise.resolve(value)
    return { select: jest.fn().mockReturnThis(), lean: jest.fn().mockReturnThis(),
      session: jest.fn().mockReturnThis(), maxTimeMS: jest.fn().mockReturnThis(), setOptions: jest.fn().mockReturnThis(),
      then: promise.then.bind(promise), catch: promise.catch.bind(promise) }
  }
  const signed = event => {
    const audit = new AuditLog({ signatureVersion: 3, ...event })
    audit.generateSignature()
    expect(audit.verifySignature()).toBe(true)
    return audit
  }
  const savedReport = async (actorUserId = reader, permission = 'VMF_VIEW', delivery) => {
    const { result } = await produce(undefined,true,delivery), source = result.sourceRegistry[0], origin = source.customerSuppliedResearch
    const scope = { customerId: new mongoose.Types.ObjectId('2'.repeat(24)), tenantId: new mongoose.Types.ObjectId('3'.repeat(24)),
      runtimeInstanceId: new mongoose.Types.ObjectId('4'.repeat(24)) }
    const runtime = { _id: scope.runtimeInstanceId, customerId: scope.customerId, tenantId: scope.tenantId }
    const row = { ...scope, rootRuntimeInstanceId: scope.runtimeInstanceId, runtimeInstanceKey: 'unit-report',
      rootRuntimeInstanceKey: 'unit-report', runId: origin.runId, executionAttemptId: origin.attemptId, requestKey: randomUUID(),
      actorUserId: new mongoose.Types.ObjectId(supplier), requestFingerprint: 'a'.repeat(64), plannerFingerprint: 'b'.repeat(64),
      customerSuppliedResearchHash: snapshotHash(origin.declaration), contractVersion: 'acquisition-run.v1',
      plannerVersion: 'discovery-acquisition-planner.v1', actionKey: 'SAVE_DISCOVERY_INPUTS', acquisitionProfile: 'STANDARD',
      authority: 'VMF_UPDATE', basisStateVersion: 'rsv2:unit-basis', basisUpdatedAt: new Date(stamp), createdAt: new Date(stamp),
      startedAt: new Date(stamp), completedAt: new Date(stamp), status: 'SUCCEEDED', active: false, canonicalSaved: true,
      admissionAuditId: new mongoose.Types.ObjectId(), admissionAuditSignatureVersion: 3,
      startAuditId: new mongoose.Types.ObjectId(), startAuditSignatureVersion: 3,
      terminalAuditId: new mongoose.Types.ObjectId(), terminalAuditSignatureVersion: 3,
      saveAuditId: new mongoose.Types.ObjectId(), saveAuditSignatureVersion: 3, outputStateVersion: 'rsv2:unit-result',
      inputs: [{ kind: 'BRIEF', inputIndex: 0, contentHash: 'c'.repeat(64) },
        { kind: 'DOCUMENT', inputIndex: 0, contentHash: delivery ? snapshotHash(delivery.url) : source.contentHash.slice(7) }],
      outcomes: [{ kind: 'BRIEF', inputIndex: 0, status: 'SUCCEEDED', evidenceObjectCount: 0 },
        { kind: 'DOCUMENT', inputIndex: 0, status: 'SUCCEEDED', sourceId: source.sourceId,
          contentHash: source.contentHash.slice(7), evidenceObjectCount: result.evidenceObjects.length }] }
    const save = signed({ _id: row.saveAuditId, resourceId: row.runtimeInstanceId, actorUserId: row.actorUserId,
      resourceType: 'RuntimeInstance', action: 'RUNTIME_STATE_MUTATED', diff: { unitOnly: true } })
    row.saveAuditSignature = save.signature
    const audit = signed({ _id: row.terminalAuditId, resourceId: row.runtimeInstanceId, actorUserId: row.actorUserId,
      resourceType: 'RuntimeInstance', action: 'RUNTIME_ACQUISITION_RECORDED', diff: {
        runId: row.runId, executionAttemptId: row.executionAttemptId, requestFingerprint: row.requestFingerprint,
        customerSuppliedResearchHash: row.customerSuppliedResearchHash, phase: row.status, outcomeHash: snapshotHash(row.outcomes),
        canonicalSaved: true, outputStateVersion: row.outputStateVersion, saveAuditId: String(row.saveAuditId), saveAuditSignature: save.signature } })
    await expect(new RuntimeAcquisitionRun(row).validate()).resolves.toBeUndefined()
    const user = { _id: actorUserId, isActive: true, memberships: [{ customerId: scope.customerId, roles: ['CUSTOMER_ADMIN'] }],
      tenantMemberships: [], vmfGrants: [] }
    jest.spyOn(User, 'findById').mockImplementation(id => { expect(String(id)).toBe(actorUserId); return query(user) })
    jest.spyOn(Role, 'find').mockImplementation(() => query([
      { key: 'CUSTOMER_ADMIN', scope: 'CUSTOMER', isActive: true, permissions: [permission] },
    ]))
    jest.spyOn(Customer, 'findById').mockImplementation(id => {
      expect(String(id)).toBe(String(scope.customerId)); return query({ _id: scope.customerId, status: 'ACTIVE' })
    })
    jest.spyOn(Tenant, 'findById').mockImplementation(id => {
      expect(String(id)).toBe(String(scope.tenantId)); return query({ _id: scope.tenantId, customerId: scope.customerId, status: 'ENABLED' })
    })
    const expectedFilter = { ...scope, runId: row.runId, executionAttemptId: row.executionAttemptId, actorUserId: row.actorUserId }
    jest.spyOn(RuntimeAcquisitionRun.collection, 'findOne').mockImplementation(async filter => {
      expect(filter).toEqual(expectedFilter); return row
    })
    jest.spyOn(AuditLog, 'findOne').mockImplementation(filter => {
      expect(String(filter.resourceId)).toBe(String(row.runtimeInstanceId))
      expect(String(filter.actorUserId)).toBe(supplier)
      if (String(filter._id) === String(row.terminalAuditId)) return query(audit)
      if (String(filter._id) === String(row.saveAuditId)) return query(save)
      throw new Error('Unexpected unit audit lookup')
    })
    return { source, row, scope, audit, user, args: { runtime, actorUserId, source, permission, scopes: {} },
      context: { scope, runId: row.runId, executionAttemptId: row.executionAttemptId, actorUserId: supplier, row } }
  }
  test.each([[supplier, 'VMF_UPDATE'], [reader, 'VMF_VIEW']])('current %s with %s can verify the supplier-owned Run', async (actor, permission) => {
    const f = await savedReport(actor, permission)
    expect(await readCustomerSuppliedCaptureRun(f.args)).toBe(f.row)
    expect(User.findById).toHaveBeenCalledWith(actor)
    expect(Role.find).toHaveBeenCalled()
    expect(RuntimeAcquisitionRun.collection.findOne).toHaveBeenCalledTimes(1)
    expect(AuditLog.findOne).toHaveBeenCalledTimes(2)
  })
  test('URL original read verifies signed actual-byte outcome and its distinct URL input',async()=>{
    const f=await savedReport(reader,'VMF_VIEW',urlDelivery())
    expect(await readCustomerSuppliedCaptureRun(f.args)).toBe(f.row)
    f.row.inputs[1].contentHash='f'.repeat(64)
    await expect(readCustomerSuppliedCaptureRun(f.args)).rejects.toMatchObject({status:503,details:{reason:'ACQUISITION_RECEIPT_UNVERIFIED'}})
  })
  test('fresh selected scope rejects stale passed permission hints before any Run read', async () => {
    const f = await savedReport()
    f.user.memberships[0].customerId = '6'.repeat(24)
    f.args.scopes = { roles: ['SUPER_ADMIN'], permissions: ['VMF_VIEW', 'VMF_UPDATE'] }
    await expect(readCustomerSuppliedCaptureRun(f.args)).rejects.toMatchObject({ status: 403 })
    expect(RuntimeAcquisitionRun.collection.findOne).not.toHaveBeenCalled()
  })
  test('rejected fresh authority dependency propagates without an empty success or Run read', async () => {
    const f = await savedReport(), error = new Error('Unit current-user dependency rejected')
    User.findById.mockImplementationOnce(() => query(Promise.reject(error)))
    await expect(readCustomerSuppliedCaptureRun(f.args)).rejects.toBe(error)
    expect(RuntimeAcquisitionRun.collection.findOne).not.toHaveBeenCalled()
  })
  test.each(['missing Run', 'declaration', 'document'])('rejects mismatching %s at its intended witness boundary', async kind => {
    const f = await savedReport()
    if (kind === 'missing Run') RuntimeAcquisitionRun.collection.findOne.mockResolvedValueOnce(null)
    if (kind === 'declaration') f.row.customerSuppliedResearchHash = 'f'.repeat(64)
    if (kind === 'document') {
      f.row.outcomes[1].contentHash = 'f'.repeat(64)
      f.audit.diff.outcomeHash = snapshotHash(f.row.outcomes); f.audit.generateSignature()
      expect(f.audit.verifySignature()).toBe(true)
    }
    await expect(readCustomerSuppliedCaptureRun(f.args)).rejects.toMatchObject({
      status: 503, details: { reason: 'ACQUISITION_RECEIPT_UNVERIFIED' },
    })
    expect(AuditLog.findOne).toHaveBeenCalledTimes(kind === 'document' ? 2 : 0)
  })
  test('a validly re-signed different declaration audit is refused', async () => {
    const f = await savedReport()
    f.audit.diff.customerSuppliedResearchHash = 'f'.repeat(64); f.audit.generateSignature()
    expect(f.audit.verifySignature()).toBe(true)
    await expect(readCustomerSuppliedCaptureRun(f.args)).rejects.toMatchObject({
      status: 503, details: { reason: 'ACQUISITION_RECEIPT_UNVERIFIED' },
    })
    expect(AuditLog.findOne).toHaveBeenCalledTimes(1)
  })
  test.each([false, true])('legacy absent marker permits only an absent signed marker (unexpected=%s)', async unexpected => {
    const f = await savedReport()
    delete f.row.customerSuppliedResearchHash
    if (!unexpected) delete f.audit.diff.customerSuppliedResearchHash
    f.audit.generateSignature(); expect(f.audit.verifySignature()).toBe(true)
    const result = readCommittedAcquisition(f.context)
    if (unexpected) await expect(result).rejects.toMatchObject({ status: 503, details: { reason: 'ACQUISITION_RECEIPT_UNVERIFIED' } })
    else await expect(result).resolves.toMatchObject({ runId: f.row.runId, status: 'SUCCEEDED', canonicalSaved: true })
  })
  test.each(['row', 'payload', 'absent'])('terminal audit uses %s marker selection without a database write', async kind => {
    const f = await savedReport(), row = { ...f.row, status: 'RUNNING', active: true }
    for (const key of ['completedAt', 'outcomes', 'canonicalSaved', 'outputStateVersion', 'terminalAuditId',
      'terminalAuditSignatureVersion', 'saveAuditId', 'saveAuditSignatureVersion', 'saveAuditSignature']) delete row[key]
    const declaration = { ...reportInput(), tool: 'Different declared unit tool' }
    if (kind !== 'row') delete row.customerSuppliedResearchHash
    const context = { ...f.context, row, runtime: { runtimeInstanceKey: row.runtimeInstanceKey },
      payload: kind === 'absent' ? {} : { customerSuppliedResearch: declaration } }
    const log = jest.spyOn(auditService, 'log').mockImplementation(async event => signed(event))
    const update = jest.spyOn(RuntimeAcquisitionRun.collection, 'updateOne').mockResolvedValue({ modifiedCount: 1 })
    const session = { unitOnly: true }
    await recordAcquisitionTerminal({ context, session })
    const [event, options] = log.mock.calls[0]
    expect(options).toEqual({ session, throwOnError: true })
    if (kind === 'absent') expect(event.diff).not.toHaveProperty('customerSuppliedResearchHash')
    else expect(event.diff.customerSuppliedResearchHash).toBe(kind === 'row'
      ? f.row.customerSuppliedResearchHash : snapshotHash(readCustomerResearchDeclaration(declaration)))
    expect((await log.mock.results[0].value).verifySignature()).toBe(true)
    expect(update).toHaveBeenCalledWith({ ...f.scope, runId: row.runId, executionAttemptId: row.executionAttemptId,
      actorUserId: row.actorUserId, status: 'RUNNING', active: true },
    { $set: expect.objectContaining({ status: 'FAILED', canonicalSaved: false, active: false }) }, { session })
  })
})
