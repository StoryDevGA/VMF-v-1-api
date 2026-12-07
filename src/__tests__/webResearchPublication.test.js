import { afterEach, beforeEach, describe, expect, jest, test } from '@jest/globals'
import { createHash } from 'node:crypto'
import mongoose from 'mongoose'
import RuntimeInstance from '../models/RuntimeInstance.js'
import RuntimeEvidenceSource from '../models/RuntimeEvidenceSource.js'
import RuntimeEvidenceObject from '../models/RuntimeEvidenceObject.js'
import RuntimePathRegistry from '../models/RuntimePathRegistry.js'
import FrameworkPackage from '../models/FrameworkPackage.js'
import * as runtimeService from '../services/runtimeInstanceService.js'
import * as graphService from '../services/runtimeIntelligenceGraphService.js'
import { webResearchBinding, webResearchError } from '../services/webResearchProvider.js'
import { buildSourceCapture, buildEvidenceSupport, sourceEvidenceHash } from '../services/sourceEvidenceContract.js'
import { originalIdentity, webResearchOriginalPolicyReference } from '../services/evidenceOriginalContentContract.js'
import { normalizeDiscoveryEvidenceObjects } from '../services/discoveryIntelligenceService.js'

// Invented material and callback-only sessions are unit witnesses only: no
// database, provider, real transaction, rollback or concurrent-write claim.
const permission = jest.fn(), freshPermission = jest.fn(), entitlement = jest.fn(), context = jest.fn()
const graphBuild = jest.fn(), audit = jest.fn(), rollover = jest.fn(), stageGraph = jest.fn(), finalizeGraph = jest.fn()
jest.unstable_mockModule('../services/runtimeInstanceService.js', () => ({ ...runtimeService,
  assertRuntimePermission: permission, assertFeatureEntitlement: entitlement, assertCustomerTenantContext: context }))
jest.unstable_mockModule('../services/acquisitionRunService.js', () => Object.fromEntries([
  'lookupAcquisitionRequest', 'startAcquisitionRun', 'executeAcquisitionBuild', 'withAcquisitionTransaction',
  'recordAcquisitionTerminal', 'readCommittedAcquisition', 'handleAcquisitionFailure', 'bindAcquisitionSourceProcessing',
].map(key => [key, jest.fn()]).concat([['assertFreshPublicResearchPermission', freshPermission]])))
jest.unstable_mockModule('../services/runtimeIntelligenceGraphService.js', () => ({ ...graphService,
  buildRuntimeIntelligenceGraphForFrameworkState: graphBuild, buildRuntimeIntelligenceGraphAuditSummary: () => ({}) }))
jest.unstable_mockModule('../services/runtimeValidation/runtimeMutationValidator.js', () => ({ validateRuntimeMutation: async () => [] }))
jest.unstable_mockModule('../services/runtimeStateSourceRolloverService.js', () => ({ stageRuntimeStateSourceRollover: rollover }))
jest.unstable_mockModule('../services/runtimeStateGraphSourceMutationService.js', () => ({
  stageRuntimeStateGraphSourceMutation: stageGraph, finalizeRuntimeStateGraphSourceMutation: finalizeGraph }))
jest.unstable_mockModule('../services/auditService.js', () => ({ default: {
  AUDIT_ACTIONS: { RUNTIME_STATE_MUTATED: 'RUNTIME_STATE_MUTATED' }, RESOURCE_TYPES: { RuntimeInstance: 'RuntimeInstance' },
  log: audit, logFromRequest: async (req, event, options) => audit(event, options),
} }))
const { publishWebResearchEvidence, saveWebResearchBrief, webResearchBriefHash, webResearchContributionHash,
  assertDiscoveryEvidenceAcceptable } = await import('../services/runtimeStateMutationService.js')
const acquisition = await import('../services/acquisitionRunService.js')
const clone = value => JSON.parse(JSON.stringify(value))
const id = digit => digit.repeat(24)
const runId = '11111111-1111-4111-8111-111111111111'
const attemptId = '22222222-2222-4222-8222-222222222222'
const stamp = '2026-11-27T18:00:00.000Z'
const inputs = { companyName: 'Unit company', companyWebsite: 'https://unit.example/',
  targetOffer: 'Unit offer', marketRegion: 'United Kingdom', notes: 'Unit research context' }
const captureText = 'The unit company supplies a service for customer review.'
const sourceId = `website_${runId}_0`
const capture = buildSourceCapture({ sourceId, originalContentHash: sourceEvidenceHash('<html>unit</html>'), captureText,
  adapter: 'website-html-fetch-v1', extractionMethod: 'DECODED_HTML_STRIPPED_TEXT', capturedAt: stamp,
  inputIndex: 0, runId, attemptId, operation: 'WEBSITE_DECODED_TEXT_CAPTURE' })
const source = () => ({ sourceId, sourceType: 'WEBSITE', type: 'WEBSITE', label: 'Unit website',
  url: 'https://unit.example/', sourceRef: 'https://unit.example/', contentHash: capture.originalContentHash,
  sourceCapture: clone(capture), acquisitionStatus: 'ACQUIRED', capturedAt: stamp, acquisitionProfile: 'STANDARD' })
const candidate = () => {
  const extractedFact = `Website description: ${captureText}`, acquisitionProfile = 'STANDARD'
  const suffix = createHash('sha256').update(JSON.stringify({ sourceId, extractedFact, acquisitionProfile })).digest('hex').slice(0, 12)
  return { evidenceObjectId: `evidence_website_${suffix}`, sourceId, extractedFact, acquisitionProfile,
    reviewStatus: 'PENDING', category: 'COMPANY', coverageArea: 'Company', confidence: { level: 'SOURCE_BACKED', score: 72 },
    createdAt: stamp, acquisitionMethod: 'WEBSITE_ACQUISITION', lineageRef: `lineage:${sourceId}:${suffix}`,
    evidenceSupport: buildEvidenceSupport({ sourceCapture: capture, captureText, exactSegment: captureText }) }
}
const selectedCandidate = () => {
  const row = candidate()
  row.extractedFact = captureText
  row.confidence = { level: 'UNASSESSED', score: 0, basis: ['MODEL_SELECTED_EXACT_SOURCE_PASSAGE',
    'FACTUAL_CONFIDENCE_NOT_ASSESSED', 'SOURCE_ASSERTION_NOT_INDEPENDENTLY_VERIFIED'] }
  row.evidenceSupport = buildEvidenceSupport({ sourceCapture: capture, captureText, exactSegment: captureText,
    statementOrigin: 'MODEL_SELECTED_EXACT_SOURCE_PASSAGE' })
  row.evidenceObjectId = `evidence_website_${createHash('sha256').update(JSON.stringify({ sourceId,
    extractedFact: row.extractedFact, acquisitionProfile: row.acquisitionProfile })).digest('hex').slice(0, 12)}`
  return row
}
const oldEvidence = { evidenceObjectId: 'old-evidence', sourceId: 'old-source', extractedFact: 'An older reviewed claim.',
  reviewStatus: 'ACCEPTED', acceptedBy: id('4'), acceptanceTimestamp: stamp, draftQualification: { keep: 'exact' } }
const oldSource = { sourceId: 'old-source', sourceType: 'DISCOVERY_NOTES', auditRef: 'old-audit',
  verificationContext: { keep: 'exact' } }
let runtime, saved, successor, write, session, find, originalReadyState
const query = get => {
  const result = { select: () => result, session: () => result, maxTimeMS: () => result, limit: () => result,
    lean: async () => get(), then: (resolve, reject) => Promise.resolve().then(get).then(resolve, reject) }
  return result
}
const retain = () => {
  const registered = source()
  const binding = { customerId: id('1'), tenantId: id('2'), runtimeInstanceId: id('3'),
    runtimeInstanceKey: 'unit-runtime', revisionNumber: 1, sourceId,
    sourceContentHash: registered.contentHash, sourceLocator: registered.sourceRef }
  const prepared = { binding, inputKind: 'PUBLIC_URL', byteHash: registered.contentHash }
  registered.originalContentRef = { contractVersion: 'evidence-original-reference.v1', ...prepared,
    originalId: originalIdentity(prepared), byteLength: 17, acquiredAt: stamp, parent: null,
    policy: webResearchOriginalPolicyReference({ ...prepared, webResearch: { runId, attemptId,
      captureAuditId: id('7'), capture, access: { observed: 'PUBLIC_ACCESS', licence: 'UNKNOWN', reference: null, attribution: null } } }) }
  for (const rows of [runtime.framework_state.evidence_pack.sourceRegistry, runtime.framework_state.evidence_pack.lineage.sources]) {
    const found = rows.find(item => item.sourceId === sourceId)
    if (found) found.originalContentRef = clone(registered.originalContentRef)
    else rows.push(clone(registered))
  }
}
const publication = (phase = 'SOURCE', contribution = { sourceRegistry: [source()], lineageSources: [source()], evidenceObjects: [] }) => ({
  actorUserId: id('4'), scopes: { customerId: id('1'), tenantId: id('2') }, runtimeInstanceId: id('3'),
  auditRequest: { requestId: 'unit-publication-request' }, runId, expectedBinding: webResearchBinding(runtime),
  expectedBriefHash: webResearchBriefHash(runtime.framework_state.evidence_pack.inputs), contribution,
  receiptTransaction: { phase, contributionHash: webResearchContributionHash({ phase, contribution }),
    readReplay: jest.fn(async () => null), before: jest.fn(async () => null), after: jest.fn(async () => {}) },
})
beforeEach(() => {
  jest.clearAllMocks()
  runtime = { _id: id('3'), id: id('3'), customerId: id('1'), tenantId: id('2'), runtimeInstanceKey: 'unit-runtime',
    runtimeType: 'VALUE_NARRATIVE', status: 'ACTIVE', executionStatus: 'IDLE', frameworkKey: 'unit-framework',
    packageId: id('6'), packageKey: 'unit-package', packageVersion: '1.0.0', revision: { revisionNumber: 1 },
    updatedAt: stamp, stateVersion: 'rsv2:33333333-3333-4333-8333-333333333333',
    framework_state: { sections: { authored: { input: { keep: 'exact' } } }, evidence_pack: { inputs: clone(inputs),
      sourceRegistry: [clone(oldSource)], evidenceObjects: [clone(oldEvidence)], lineage: { sources: [clone(oldSource)] },
      contradictionReviewEpoch: 'old-epoch', contradictionReviews: [], revisions: [{ revisionId: 'old-revision' }],
      accepted: true, state: { accepted: true }, acquisition: { profile: 'STANDARD' }, summaries: { compact: { summary: 'Old summary' } } } } }
  successor = null; saved = null
  permission.mockResolvedValue(undefined); freshPermission.mockResolvedValue(undefined)
  entitlement.mockResolvedValue(undefined); context.mockResolvedValue({ customer: {} })
  find = jest.spyOn(RuntimeInstance, 'findOne').mockImplementation(filter => query(() =>
    filter['revision.revisionNumber'] ? successor : runtime))
  for (const model of [RuntimeEvidenceSource, RuntimeEvidenceObject]) jest.spyOn(model, 'findOne').mockReturnValue(query(() => null))
  write = jest.spyOn(RuntimeInstance, 'findOneAndUpdate').mockImplementation(async (filter, update) => {
    saved = { ...runtime, framework_state: update.$set.framework_state, stateVersion: update.$set.stateVersion, updatedAt: stamp }
    return saved
  })
  jest.spyOn(RuntimeInstance.collection, 'findOne').mockImplementation(async () => ({ framework_state: saved.framework_state }))
  jest.spyOn(RuntimePathRegistry, 'findOne').mockReturnValue(query(() => ({ dataType: 'OBJECT' })))
  jest.spyOn(FrameworkPackage, 'findById').mockReturnValue(query(() => ({ sections: [] })))
  graphBuild.mockImplementation(() => ({ build: {}, validation: { status: 'VALID' } }))
  rollover.mockResolvedValue({ migrationReceiptId: 'unit-receipt', counts: {}, sourceSetHash: 'unit-hash' })
  stageGraph.mockResolvedValue({ migrationReceiptId: 'unit-receipt', status: 'PENDING' })
  finalizeGraph.mockImplementation(async ({ runtimeInstance }) => ({ status: 'CURRENT', runtimeInstance }))
  audit.mockResolvedValue({ _id: id('8') })
  session = { withTransaction: jest.fn(async callback => callback()), endSession: jest.fn(async () => {}) }
  jest.spyOn(mongoose, 'startSession').mockResolvedValue(session)
  originalReadyState = mongoose.connection.readyState
  mongoose.connection.readyState = 1
})
afterEach(() => { mongoose.connection.readyState = originalReadyState; jest.restoreAllMocks() })
const expectNoWrite = () => expect(write).not.toHaveBeenCalled()

describe('same-revision web research publication (unit ownership)', () => {
  test('hashes normalized saved brief fields without website acquisition', () => {
    expect(webResearchBriefHash({ ...inputs, companyName: ' Unit company ' })).toBe(webResearchBriefHash(inputs))
    expect(webResearchBriefHash({ ...inputs, notes: 'changed' })).not.toBe(webResearchBriefHash(inputs))
  })
  test('registers a source with zero candidates while preserving old decisions, originals and history', async () => {
    const previous = clone(runtime.framework_state)
    const options = publication()
    const result = await publishWebResearchEvidence(options)
    const pack = result.framework_state.evidence_pack
    expect(pack.evidenceObjects).toEqual(previous.evidence_pack.evidenceObjects)
    expect(pack.sourceRegistry[0]).toEqual(previous.evidence_pack.sourceRegistry[0])
    expect(pack.sourceRegistry[1]).toMatchObject({ sourceId, evidenceProduced: 0, pendingEvidenceObjects: 0,
      acceptedEvidenceObjects: 0, auditRef: 'unit-publication-request' })
    expect(pack.contradictionReviews).toEqual([]); expect(pack.contradictionReviewEpoch).toBe('old-epoch')
    expect(pack.revisions[0]).toEqual(previous.evidence_pack.revisions[0]); expect(pack.accepted).toBe(false)
    expect(result.framework_state.sections).toEqual(previous.sections)
    expect(options.receiptTransaction.readReplay).toHaveBeenCalledTimes(1)
    expect(options.receiptTransaction.before).toHaveBeenCalledWith(session)
    expect(options.receiptTransaction.after).toHaveBeenCalledWith(session, expect.any(Object), { _id: id('8') })
    expect(audit).toHaveBeenCalledWith(expect.objectContaining({ diff: expect.objectContaining({
      webResearchPublication: { runId, phase: 'SOURCE', contributionHash: options.receiptTransaction.contributionHash,
        sourceIds: [sourceId], evidenceObjectIds: [] } }) }), { session, throwOnError: true })
  })
  test('source-only registration does not fabricate readiness for an empty candidate population', async () => {
    runtime.framework_state.evidence_pack.evidenceObjects = []
    const result = await publishWebResearchEvidence(publication())
    expect(result.framework_state.evidence_pack).toMatchObject({ evidenceReady: false, accepted: false,
      state: { evidenceReady: false, status: 'INPUT_REQUIRED' } })
  })
  test('publishes only pending exact-span candidates after a source has its retained original reference', async () => {
    retain()
    const before = clone(runtime.framework_state.evidence_pack)
    const options = publication('EVIDENCE', { sourceRegistry: [], lineageSources: [], evidenceObjects: [candidate()] })
    const result = await publishWebResearchEvidence(options)
    const pack = result.framework_state.evidence_pack
    expect(pack.evidenceObjects[0]).toEqual(before.evidenceObjects[0])
    expect(pack.evidenceObjects[1]).toMatchObject({ reviewStatus: 'PENDING', evidenceSupport: candidate().evidenceSupport })
    expect(pack.sourceRegistry[1].originalContentRef).toEqual(before.sourceRegistry[1].originalContentRef)
    expect(pack.sourceRegistry[1]).toMatchObject({ evidenceProduced: 1, pendingEvidenceObjects: 1 })
    expect(pack.evidenceReady).toBe(true); expect(pack.accepted).toBe(false)
    expect(audit.mock.calls[0][0].diff.webResearchPublication.sourceIds).toEqual([sourceId])
  })
  test('a fresh current pack satisfies the actual acceptance precondition without accepting any evidence', async () => {
    runtime.framework_state.evidence_pack = { inputs: clone(inputs), sourceRegistry: [], evidenceObjects: [],
      lineage: { sources: [] }, contradictionReviews: [] }
    runtime = await publishWebResearchEvidence(publication())
    expect(() => assertDiscoveryEvidenceAcceptable(runtime.framework_state.evidence_pack)).toThrow()
    retain()
    runtime = await publishWebResearchEvidence(publication('EVIDENCE', {
      sourceRegistry: [], lineageSources: [], evidenceObjects: [candidate()],
    }))
    const pack = runtime.framework_state.evidence_pack
    expect(() => assertDiscoveryEvidenceAcceptable(pack)).not.toThrow()
    expect(pack.evidence).toMatchObject({ source: 'DISCOVERY_INPUTS_AND_WEBSITE_ACQUISITION',
      requiredInputKeys: ['companyWebsite', 'companyName', 'marketRegion', 'targetOffer'], missingInputKeys: [] })
    expect(pack.lineage.builder.mode).toBe('DETERMINISTIC_WEBSITE_ACQUISITION')
    expect(pack.evidenceObjects.every(item => item.reviewStatus === 'PENDING')).toBe(true)
    expect(pack.accepted).toBe(false)
  })
  test('publishes normalized exact selected quotes with unassessed row and aggregate provenance while preserving old decisions', async () => {
    retain()
    const before = clone(runtime.framework_state.evidence_pack)
    const result = await publishWebResearchEvidence(publication('EVIDENCE', {
      sourceRegistry: [], lineageSources: [], evidenceObjects: [selectedCandidate()],
    }))
    const pack = result.framework_state.evidence_pack
    expect(pack.evidenceObjects[0]).toEqual(before.evidenceObjects[0])
    expect(pack.sourceRegistry[1].originalContentRef).toEqual(before.sourceRegistry[1].originalContentRef)
    expect(pack.lineage.builder).toMatchObject({ mode: 'MODEL_ASSISTED_WEBSITE_ACQUISITION',
      adapter: 'website-html-fetch+openai-exact-passage-selection' })
    expect(pack.evidence.confidence).toMatchObject({ level: 'UNASSESSED', score: 0 })
    expect(pack.acquisition.confidence).toEqual(pack.evidence.confidence)
    const [normalized] = normalizeDiscoveryEvidenceObjects({ sources: pack.lineage.sources,
      sourceRegistry: pack.sourceRegistry, evidenceObjects: [pack.evidenceObjects[1]] })
    expect(normalized).toMatchObject({ extractedFact: captureText, reviewStatus: 'PENDING', confidence: { level: 'UNASSESSED', score: 0 },
      evidenceSupport: { statementOrigin: 'MODEL_SELECTED_EXACT_SOURCE_PASSAGE', exactExcerpt: captureText,
        epistemicType: 'SOURCE_ASSERTION' } })
    expect(normalized.evidenceObjectId).toBe(selectedCandidate().evidenceObjectId)
    expect(() => assertDiscoveryEvidenceAcceptable(pack)).not.toThrow()
    expect(pack.accepted).toBe(false)
  })
  test.each(['paraphrase', 'prefixed quote', 'assessed confidence'])('rejects selected %s before canonical publication', async kind => {
    retain()
    const row = selectedCandidate()
    if (kind === 'paraphrase') row.extractedFact = 'A model interpretation unsupported by the exact quote.'
    if (kind === 'prefixed quote') row.extractedFact = `Source states: ${captureText}`
    if (kind === 'assessed confidence') row.confidence.score = 0.72
    row.evidenceObjectId = `evidence_website_${createHash('sha256').update(JSON.stringify({ sourceId,
      extractedFact: row.extractedFact, acquisitionProfile: row.acquisitionProfile })).digest('hex').slice(0, 12)}`
    await expect(publishWebResearchEvidence(publication('EVIDENCE', {
      sourceRegistry: [], lineageSources: [], evidenceObjects: [row],
    }))).rejects.toMatchObject({ code: 'WEB_RESEARCH_PUBLICATION_CONTRIBUTION_INVALID' })
    expectNoWrite()
  })
  test('checks an exact replay before inspecting or merging a colliding source', async () => {
    runtime.framework_state.evidence_pack.sourceRegistry.push(source())
    const options = publication(); options.receiptTransaction.readReplay.mockResolvedValue({ receipt: 'already-saved' })
    expect(await publishWebResearchEvidence(options)).toEqual({ replayedReceipt: { receipt: 'already-saved' } })
    expectNoWrite(); expect(graphBuild).not.toHaveBeenCalled()
  })
  test('rechecks a replay inside the transaction before any canonical write', async () => {
    const options = publication(); options.receiptTransaction.before.mockResolvedValue({ receipt: 'committed-by-peer' })
    expect(await publishWebResearchEvidence(options)).toEqual({ replayedReceipt: { receipt: 'committed-by-peer' } })
    expectNoWrite(); expect(options.receiptTransaction.after).not.toHaveBeenCalled()
  })
  test.each(['source collision', 'wrong source run', 'source receipt mismatch', 'duplicate source', 'SOURCE candidates',
    'accepted candidate', 'missing original', 'non-run original policy', 'support mismatch', 'candidate collision', 'non-extractor ID'])('rejects %s without a canonical write', async branch => {
    const evidencePhase = ['accepted candidate', 'missing original', 'non-run original policy', 'support mismatch', 'candidate collision', 'non-extractor ID'].includes(branch)
    if (evidencePhase) retain()
    const options = evidencePhase ? publication('EVIDENCE', { sourceRegistry: [], lineageSources: [], evidenceObjects: [candidate()] }) : publication()
    if (branch === 'source collision') runtime.framework_state.evidence_pack.sourceRegistry.push(source())
    if (branch === 'wrong source run') options.contribution.sourceRegistry[0].sourceId = 'website_other_0'
    if (branch === 'source receipt mismatch') options.contribution.lineageSources[0].sourceCapture.captureReceipt.runId = attemptId
    if (branch === 'duplicate source') options.contribution.sourceRegistry.push(source())
    if (branch === 'SOURCE candidates') options.contribution.evidenceObjects.push(candidate())
    if (branch === 'accepted candidate') options.contribution.evidenceObjects[0].reviewStatus = 'ACCEPTED'
    if (branch === 'missing original') delete runtime.framework_state.evidence_pack.sourceRegistry[1].originalContentRef
    if (branch === 'non-run original policy') {
      delete runtime.framework_state.evidence_pack.sourceRegistry[1].originalContentRef.policy.webResearch
      delete runtime.framework_state.evidence_pack.lineage.sources[1].originalContentRef.policy.webResearch
    }
    if (branch === 'support mismatch') options.contribution.evidenceObjects[0].evidenceSupport.captureTextHash = sourceEvidenceHash('wrong')
    if (branch === 'candidate collision') runtime.framework_state.evidence_pack.evidenceObjects.push(candidate())
    if (branch === 'non-extractor ID') options.contribution.evidenceObjects[0].evidenceObjectId = 'authored-id'
    options.receiptTransaction.contributionHash = webResearchContributionHash({ phase: options.receiptTransaction.phase, contribution: options.contribution })
    await expect(publishWebResearchEvidence(options)).rejects.toThrow()
    expectNoWrite()
  })
  test.each(['changed brief', 'changed package', 'higher revision', 'locked', 'foreign scope', 'fresh permission'])('rejects %s before publication', async branch => {
    const options = publication()
    if (branch === 'changed brief') runtime.framework_state.evidence_pack.inputs.notes = 'Changed after admission'
    if (branch === 'changed package') runtime.packageVersion = '2.0.0'
    if (branch === 'higher revision') successor = { _id: id('9') }
    if (branch === 'locked') runtime.lockedAt = stamp
    if (branch === 'foreign scope') permission.mockRejectedValue(webResearchError('SCOPE_DENIED', {}, 403))
    if (branch === 'fresh permission') freshPermission.mockRejectedValue(webResearchError('PERMISSION_DENIED', {}, 403))
    await expect(publishWebResearchEvidence(options)).rejects.toThrow()
    expectNoWrite()
  })
  test('rereads and remerges once after an uncommitted stale CAS, preserving an intervening decision', async () => {
    write.mockImplementationOnce(async () => {
      runtime = clone(runtime); runtime.updatedAt = '2026-11-27T18:01:00.000Z'
      runtime.framework_state.evidence_pack.evidenceObjects[0].reviewStatus = 'REJECTED'
      return null
    })
    const result = await publishWebResearchEvidence(publication())
    expect(write).toHaveBeenCalledTimes(2)
    expect(result.framework_state.evidence_pack.evidenceObjects[0].reviewStatus).toBe('REJECTED')
    expect(result.framework_state.evidence_pack.sourceRegistry.filter(row => row.sourceId === sourceId)).toHaveLength(1)
  })
  test('propagates committed graph-promotion uncertainty without a second canonical save', async () => {
    finalizeGraph.mockResolvedValue({ status: 'PROMOTION_FAILED' })
    await expect(publishWebResearchEvidence(publication())).rejects.toMatchObject({ details: { sourceMutationCommitted: true } })
    expect(write).toHaveBeenCalledTimes(1)
  })
  test('propagates required audit failure without claiming transaction rollback', async () => {
    audit.mockRejectedValue(new Error('unit audit failure'))
    const options = publication()
    await expect(publishWebResearchEvidence(options)).rejects.toMatchObject({ code: 'RUNTIME_STATE_MUTATION_AUDIT_FAILED' })
    expect(write).toHaveBeenCalledTimes(1)
    expect(options.receiptTransaction.after).not.toHaveBeenCalled()
    expect(finalizeGraph).not.toHaveBeenCalled()
  })
  test('requires an exact phase contribution hash before reading or saving state', async () => {
    const options = publication(); options.receiptTransaction.contributionHash = 'sha256:' + '0'.repeat(64)
    await expect(publishWebResearchEvidence(options)).rejects.toMatchObject({ code: 'WEB_RESEARCH_PUBLICATION_CONTEXT_INVALID' })
    expect(find).not.toHaveBeenCalled(); expectNoWrite()
  })
})

describe('brief-only save with transaction-owned Run admission (unit sequencing)', () => {
  const briefOptions = () => ({ ...publication(), inputs: { ...inputs, websiteSources: [inputs.companyWebsite], notes: 'A new explicit research question.' } })
  test('changes only brief/context projections and preserves material, decisions and history without acquisition', async () => {
    const before = clone(runtime.framework_state.evidence_pack)
    const options = briefOptions()
    const result = await saveWebResearchBrief(options)
    const pack = result.framework_state.evidence_pack
    expect(pack.inputs).toEqual(options.inputs)
    expect(pack.sourceRegistry).toEqual(before.sourceRegistry)
    expect(pack.lineage).toEqual(before.lineage)
    expect(pack.evidenceObjects).toEqual(before.evidenceObjects)
    expect(pack.revisions).toEqual(before.revisions)
    expect(pack.contradictionReviews).toEqual(before.contradictionReviews)
    expect(pack.contradictionReviewEpoch).toBe(before.contradictionReviewEpoch)
    expect(pack).toMatchObject({ inputComplete: true, evidenceReady: false, accepted: false, needsRefresh: true })
    expect(pack.state.webResearchBriefRefreshHash).toBe(webResearchBriefHash(options.inputs))
    expect(pack.discovery.seedProfile.notes).toBe(options.inputs.notes)
    expect(acquisition.executeAcquisitionBuild).not.toHaveBeenCalled()
    expect(acquisition.startAcquisitionRun).not.toHaveBeenCalled()
    expect(options.receiptTransaction.readReplay).not.toHaveBeenCalled()
  })
  test('does not mark an initially empty pack stale when saving genuine context', async () => {
    runtime.framework_state.evidence_pack.sourceRegistry = []
    runtime.framework_state.evidence_pack.lineage.sources = []
    runtime.framework_state.evidence_pack.evidenceObjects = []
    const result = await saveWebResearchBrief(briefOptions())
    expect(result.framework_state.evidence_pack).toMatchObject({ needsRefresh: false,
      inputComplete: true, evidenceReady: false, state: { needsRefresh: false } })
  })
  test('returns the current runtime without writing or invoking receipt hooks when normalized brief is unchanged', async () => {
    const options = briefOptions()
    runtime.framework_state.evidence_pack.inputs = clone(options.inputs)
    options.inputs.companyName = ' Unit company '
    expect(await saveWebResearchBrief(options)).toEqual({ briefUnchanged: true, runtime })
    expectNoWrite(); expect(mongoose.startSession).not.toHaveBeenCalled()
    expect(options.receiptTransaction.before).not.toHaveBeenCalled()
    expect(options.receiptTransaction.after).not.toHaveBeenCalled()
  })
  test('checks replay in transaction before writing, so a replay cannot overwrite a later brief', async () => {
    const options = briefOptions()
    const savedInputs = clone(runtime.framework_state.evidence_pack.inputs)
    options.receiptTransaction.before.mockResolvedValue({ runId, replay: true })
    expect(await saveWebResearchBrief(options)).toEqual({ replayedReceipt: { runId, replay: true } })
    expectNoWrite()
    expect(runtime.framework_state.evidence_pack.inputs).toEqual(savedInputs)
    expect(options.receiptTransaction.after).not.toHaveBeenCalled()
  })
  test('calls admission before and after hooks with the same session as root audit/persistence', async () => {
    const options = briefOptions(), events = []
    options.receiptTransaction.before.mockImplementation(async actualSession => { expect(actualSession).toBe(session); events.push('admission-check'); return null })
    const persist = write.getMockImplementation()
    write.mockImplementation(async (...values) => { events.push('root-write'); return persist(...values) })
    audit.mockImplementation(async (event, options) => { expect(options.session).toBe(session); events.push('root-audit'); return { _id: id('8') } })
    options.receiptTransaction.after.mockImplementation(async (actualSession, current, saveAudit) => {
      expect(actualSession).toBe(session); expect(current.framework_state.evidence_pack.inputs).toEqual(options.inputs)
      expect(saveAudit).toEqual({ _id: id('8') }); events.push('Run-admission')
    })
    await saveWebResearchBrief(options)
    expect(events).toEqual(['admission-check', 'root-write', 'root-audit', 'Run-admission'])
    expect(write.mock.calls[0][2]).toMatchObject({ session })
  })
  test('rejects a conflicting request before the brief root write', async () => {
    const options = briefOptions()
    options.receiptTransaction.before.mockRejectedValue(webResearchError('REQUEST_KEY_CONFLICT', {}, 409))
    await expect(saveWebResearchBrief(options)).rejects.toMatchObject({ code: 'WEB_RESEARCH_REQUEST_KEY_CONFLICT' })
    expectNoWrite(); expect(audit).not.toHaveBeenCalled()
  })
  test('propagates failed admission after root/audit without claiming real rollback or dispatch', async () => {
    const options = briefOptions()
    options.receiptTransaction.after.mockRejectedValue(new Error('unit admission audit unavailable'))
    await expect(saveWebResearchBrief(options)).rejects.toThrow('unit admission audit unavailable')
    expect(finalizeGraph).not.toHaveBeenCalled()
    expect(acquisition.executeAcquisitionBuild).not.toHaveBeenCalled()
  })
  test('rejects a company website that disagrees with its explicit websiteSources', async () => {
    const options = briefOptions(); options.inputs.websiteSources = ['https://another.example/']
    await expect(saveWebResearchBrief(options)).rejects.toMatchObject({ code: 'WEB_RESEARCH_INPUT_INVALID' })
    expect(find).not.toHaveBeenCalled(); expectNoWrite()
  })
  test('clears only its current brief-owned hold after verified EVIDENCE, preserving prior decisions', async () => {
    runtime = await saveWebResearchBrief(briefOptions())
    const marker = runtime.framework_state.evidence_pack.state.webResearchBriefRefreshHash
    runtime = await publishWebResearchEvidence(publication())
    expect(runtime.framework_state.evidence_pack).toMatchObject({ needsRefresh: true,
      state: { webResearchBriefRefreshHash: marker } })
    retain()
    runtime = await publishWebResearchEvidence(publication('EVIDENCE', { sourceRegistry: [], lineageSources: [], evidenceObjects: [candidate()] }))
    const pack = runtime.framework_state.evidence_pack
    expect(pack.needsRefresh).toBe(false)
    expect(pack.state.webResearchBriefRefreshHash).toBeUndefined()
    expect(pack.evidenceObjects[0]).toEqual(oldEvidence)
    expect(() => assertDiscoveryEvidenceAcceptable(pack)).not.toThrow()
  })
  test('does not clear a brief-owned hold when no evidence can be appended', async () => {
    runtime = await saveWebResearchBrief(briefOptions())
    const before = clone(runtime.framework_state.evidence_pack)
    write.mockClear()
    await expect(publishWebResearchEvidence(publication('EVIDENCE', {
      sourceRegistry: [], lineageSources: [], evidenceObjects: [],
    }))).rejects.toThrow()
    expectNoWrite()
    expect(runtime.framework_state.evidence_pack).toEqual(before)
  })
  test.each(['unrelated prior hold', 'wrong brief marker'])('retains %s after evidence publication', async branch => {
    runtime.framework_state.evidence_pack.needsRefresh = true
    if (branch === 'wrong brief marker') runtime.framework_state.evidence_pack.state.webResearchBriefRefreshHash = 'sha256:' + '0'.repeat(64)
    runtime = await saveWebResearchBrief(briefOptions())
    expect(runtime.framework_state.evidence_pack.state.webResearchBriefRefreshHash).toBeUndefined()
    runtime = await publishWebResearchEvidence(publication())
    retain()
    runtime = await publishWebResearchEvidence(publication('EVIDENCE', { sourceRegistry: [], lineageSources: [], evidenceObjects: [candidate()] }))
    expect(runtime.framework_state.evidence_pack.needsRefresh).toBe(true)
    expect(() => assertDiscoveryEvidenceAcceptable(runtime.framework_state.evidence_pack)).toThrow()
  })
})
