import { createHash } from 'node:crypto'
import { acquireWebsiteDiscoveryEvidence, readAcquiredWebsiteOriginal, isGovernedDiscoveryEvidenceFact } from './discoveryIntelligenceService.js'
import { WEB_RESEARCH_SELECTION_LIMITS } from '../config/webResearchProvider.js'
import { getRuntimeInstance } from './runtimeInstanceService.js'
import { publishWebResearchEvidence, webResearchContributionHash } from './runtimeStateMutationService.js'
import { captureAcquiredWebsiteOriginalContent, readEvidenceOriginalContent } from './evidenceOriginalContentService.js'
import { originalByteHash, originalSourceLocator } from './evidenceOriginalContentContract.js'
import { buildEvidenceSupport, sourceEvidenceHash, validateSourceCapture } from './sourceEvidenceContract.js'
import { publicResearchUrl, webResearchError } from './webResearchProvider.js'
import { assertWebResearchExecution, recordWebResearchCapture, recordWebResearchProgress,
  webResearchPublicationTransaction } from './webResearchRunService.js'

const MAX_CAPTURES = 4
const unavailableHosts = ['linkedin.com', 'instagram.com', 'facebook.com', 'x.com', 'twitter.com',
  'trustpilot.com', 'api.company-information.service.gov.uk', 'find-and-update.company-information.service.gov.uk']
const excluded = url => unavailableHosts.some(host => new URL(url).hostname === host || new URL(url).hostname.endsWith(`.${host}`))

export const selectWebResearchCaptures = (input, research) => {
  const urls = [], limitations = []
  const websiteOnly = input.categories.length === 1 && input.categories[0] === 'WEBSITE'
  const host = new URL(input.websiteUrl).hostname
  const candidates = [...(input.categories.includes('WEBSITE') ? [input.websiteUrl] : []),
    ...research.discoveries.filter(source => source.cited).map(source => source.url)]
  for (const candidate of new Set(candidates)) {
    const url = publicResearchUrl(candidate)
    const reason = !url ? 'UNSUPPORTED_URL' : excluded(url) ? 'EXTERNAL_REPORT_ROUTE_REQUIRED'
      : websiteOnly && new URL(url).hostname !== host ? 'OUTSIDE_SELECTED_WEBSITE'
        : urls.length >= MAX_CAPTURES ? 'CAPTURE_LIMIT' : null
    if (reason) limitations.push({ url: candidate, reason })
    else if (!urls.includes(url)) urls.push(url)
  }
  return { urls, limitations }
}

// This is an observed licence statement, not an inferred grant for third-party material.
const accessFor = (url, bytes) => {
  const ogl = new URL(url).hostname === 'www.gov.uk'
    && bytes.toString('utf8').includes('nationalarchives.gov.uk/doc/open-government-licence/version/3')
  return { observed: 'PUBLIC_ACCESS', licence: ogl ? 'OGL_3_0' : 'UNKNOWN',
    reference: ogl ? 'https://www.gov.uk/help/reuse-govuk-content' : null,
    attribution: ogl ? 'Contains public sector information licensed under the Open Government Licence v3.0, except where otherwise stated. Source: ' + url : null }
}
const transportMetadata = receipt => receipt ? Object.fromEntries([
  'httpStatus', 'responseTextHash', 'bytesRead', 'requestedUrl', 'finalUrl', 'transportOutcome', 'bodyComplete',
].filter(key => receipt[key] !== undefined).map(key => [key, receipt[key]])) : undefined
const safeFailure = error => typeof error.code === 'string'
  && /^(WEB_RESEARCH_|EVIDENCE_ORIGINAL_)[A-Z_]+$/.test(error.code) ? error.code : 'SOURCE_CAPTURE_UNAVAILABLE'

// Store only bounded request identities, never provider error text or source material.
const selectionMetadata = value => {
  const result = {}
  for (const key of ['provider', 'model', 'responseId', 'requestId', 'requestedModel', 'requestedAt', 'receivedAt']) {
    if (typeof value?.[key] === 'string' && value[key].length <= 200
      && Array.from(value[key]).every(character => character.charCodeAt(0) >= 32 && character.charCodeAt(0) !== 127)) result[key] = value[key]
  }
  for (const key of ['requestHash', 'responseHash']) if (/^[a-f0-9]{64}$/.test(value?.[key])) result[key] = value[key]
  if (Number.isInteger(value?.httpStatus) && value.httpStatus >= 100 && value.httpStatus <= 599) result.httpStatus = value.httpStatus
  return result
}
const selectedEvidence = ({ passages, source, capturedText }) => {
  const evidence = [], rejected = new Map(), seen = new Set()
  const reject = reason => rejected.set(reason, (rejected.get(reason) || 0) + 1)
  for (const { quote, category } of passages) {
    if (Buffer.byteLength(quote, 'utf8') > WEB_RESEARCH_SELECTION_LIMITS.excerptBytes) { reject('QUOTE_TOO_LARGE'); continue }
    const extractedFact = quote.trim().replace(/\s+/g, ' ')
    if (seen.has(extractedFact)) { reject('DUPLICATE_QUOTE'); continue }
    if (!isGovernedDiscoveryEvidenceFact(extractedFact)) { reject('QUOTE_NOT_REVIEWABLE'); continue }
    const evidenceSupport = buildEvidenceSupport({ sourceCapture: source.sourceCapture, captureText: capturedText,
      exactSegment: quote, statementOrigin: 'MODEL_SELECTED_EXACT_SOURCE_PASSAGE' })
    if (!evidenceSupport) { reject('QUOTE_ABSENT_OR_AMBIGUOUS'); continue }
    seen.add(extractedFact)
    const acquisitionProfile = source.acquisitionProfile
    const suffix = createHash('sha256').update(JSON.stringify({ sourceId: source.sourceId, extractedFact, acquisitionProfile }))
      .digest('hex').slice(0, 12)
    const timestamp = new Date().toISOString()
    evidence.push({ evidenceObjectId: `evidence_website_${suffix}`, sourceId: source.sourceId, extractedFact, category,
      coverageArea: category === 'Differentiators' ? 'Differentiation' : category === 'Value Drivers' ? 'Decision Context' : category,
      confidence: { level: 'UNASSESSED', score: 0, basis: ['MODEL_SELECTED_EXACT_SOURCE_PASSAGE',
        'FACTUAL_CONFIDENCE_NOT_ASSESSED', 'SOURCE_ASSERTION_NOT_INDEPENDENTLY_VERIFIED'] },
      createdAt: timestamp, reviewStatus: 'PENDING', acquisitionMethod: 'WEBSITE_ACQUISITION', extractionTimestamp: timestamp,
      acceptedBy: '', acceptanceTimestamp: '', rejectedBy: '', rejectionTimestamp: '', auditRef: '',
      lineageRef: `lineage:${source.sourceId}:${suffix}`, acquisitionProfile, sourceUrl: source.finalUrl || source.url,
      evidenceSupport })
  }
  return { evidence, rejected: [...rejected].map(([reason, count]) => ({ reason, count })) }
}

export const completeWebResearch = async (args, row, research, signal, provider) => {
  const selection = selectWebResearchCaptures(row.input, research)
  const result = { research, sources: [], evidenceObjectIds: [],
    limitations: [...research.limitations, ...selection.limitations], reviewStatus: 'NO_EVIDENCE' }
  const auditRequest = { requestId: args.requestId }
  const base = { actorUserId: args.actorUserId, scopes: args.scopes, runtimeInstanceId: args.runtimeInstanceId, auditRequest }
  const progress = phase => recordWebResearchProgress(args, row, phase, result)
  const publish = async (phase, sourceId, contribution) => publishWebResearchEvidence({ ...base,
    runId: row.runId, expectedBinding: row.binding, expectedBriefHash: row.briefHash, contribution,
    receiptTransaction: webResearchPublicationTransaction(args, row, phase,
      webResearchContributionHash({ phase, contribution }), sourceId) })
  await progress('DISCOVERY')
  for (const [inputIndex, url] of selection.urls.entries()) {
    signal.throwIfAborted()
    await assertWebResearchExecution(args, row)
    const sourceId = `website_${row.runId}_${inputIndex}`
    const outcome = { url, sourceId, status: 'UNAVAILABLE', reason: null, evidenceObjectIds: [] }
    result.sources.push(outcome)
    try {
      const acquisition = await acquireWebsiteDiscoveryEvidence({ acquisitionProfile: 'STANDARD',
        acquiredAt: new Date().toISOString(), websiteUrl: url, recordSourceCapture: true, retainOriginalBytes: true,
        webResearchSourceId: sourceId, acquisitionIdentity: { runId: row.runId, attemptId: row.attemptId, inputIndex },
        researchTransport: { maxResponseBytes: 320000, timeoutMs: 6000 } })
      signal.throwIfAborted()
      await assertWebResearchExecution(args, row)
      const original = readAcquiredWebsiteOriginal(acquisition)
      outcome.byteHash = originalByteHash(original.bytes)
      outcome.captureTextHash = acquisition.source.sourceCapture.captureTextHash
      outcome.transport = transportMetadata(acquisition.transportReceipt)
      outcome.access = accessFor(url, original.bytes)
      await recordWebResearchCapture(args, row, { url: originalSourceLocator(acquisition.sourceRegistryEntry),
        byteHash: outcome.byteHash, capture: acquisition.source.sourceCapture, access: outcome.access })
      await publish('SOURCE', sourceId, { sourceRegistry: [{ ...acquisition.sourceRegistryEntry, evidenceProduced: 0 }],
        lineageSources: [{ ...acquisition.source, evidenceProduced: 0 }], evidenceObjects: [] })
      outcome.status = 'SOURCE_SAVED'
      await progress('SOURCE_SAVED')
      const current = await getRuntimeInstance(base)
      const receipt = await captureAcquiredWebsiteOriginalContent({ ...base, sourceId, acquisition,
        webResearchOriginal: { runId: row.runId, attemptId: row.attemptId, ownerToken: row.ownerToken },
        payload: { requestKey: row.runId, expectedStateVersion: current.stateVersion,
          expectedUpdatedAt: new Date(current.updatedAt).toISOString() } })
      outcome.originalReceipt = receipt
      outcome.originalContentRef = receipt.originalContentRef
      outcome.status = 'ORIGINAL_RETAINED'
      await progress('ORIGINAL_RETAINED')
      const reopened = await readEvidenceOriginalContent({ ...base, sourceId,
        originalId: receipt.originalContentRef.originalId, purpose: 'Verify exact captured passages before candidate publication' })
      const sourceCapture = validateSourceCapture(acquisition.source.sourceCapture, { sourceId })
      if (reopened.originalContentRef.byteHash !== outcome.byteHash || typeof reopened.capturedText !== 'string'
        || reopened.capturedText.length !== sourceCapture.textLength
        || sourceEvidenceHash(reopened.capturedText) !== sourceCapture.captureTextHash)
        throw webResearchError('ORIGINAL_READBACK_MISMATCH')
      signal.throwIfAborted()
      await assertWebResearchExecution(args, row)
      let report = research.passages.map(passage => passage.text).join('\n').slice(0, WEB_RESEARCH_SELECTION_LIMITS.reportCharacters)
      if (/[\uD800-\uDBFF]$/.test(report)) report = report.slice(0, -1)
      outcome.evidenceSelection = { status: 'REQUESTED', provider: 'OPENAI', requestedModel: row.model }
      await progress('ORIGINAL_RETAINED')
      const selection = await provider.selectEvidence({ input: row.input, sourceId, sourceCapture,
        capturedText: reopened.capturedText, report }, { signal })
      Object.assign(outcome.evidenceSelection, selectionMetadata(selection.metadata))
      signal.throwIfAborted()
      await assertWebResearchExecution(args, row)
      const { evidence, rejected } = selectedEvidence({ passages: selection.passages,
        source: acquisition.source, capturedText: reopened.capturedText })
      const rejectedCount = rejected.reduce((sum, item) => sum + item.count, 0)
      outcome.evidenceSelection = { ...selectionMetadata(selection.metadata),
        status: evidence.length ? rejectedCount ? 'PARTIALLY_SUCCEEDED' : 'SUCCEEDED' : 'FAILED',
        selectedCount: selection.passages.length, validatedCount: evidence.length, rejectedCount, rejections: rejected }
      if (rejectedCount) result.limitations.push({ url, reason: 'SOURCE_PASSAGE_SELECTION_REJECTED', count: rejectedCount, rejections: rejected })
      if (!evidence.length) throw webResearchError('NO_EXACT_SOURCE_EVIDENCE')
      await publish('EVIDENCE', sourceId, { sourceRegistry: [], lineageSources: [], evidenceObjects: evidence })
      outcome.evidenceObjectIds = evidence.map(item => item.evidenceObjectId)
      outcome.status = 'EVIDENCE_SAVED'
      result.evidenceObjectIds.push(...outcome.evidenceObjectIds)
      result.reviewStatus = 'PENDING'
      await progress('EVIDENCE_SAVED')
    } catch (error) {
      outcome.reason = safeFailure(error)
      if (outcome.evidenceSelection?.status === 'REQUESTED') outcome.evidenceSelection = {
        ...outcome.evidenceSelection, ...selectionMetadata(error.details), status: 'FAILED', reason: outcome.reason }
      if (error.transportReceipt) outcome.transport = transportMetadata(error.transportReceipt)
      const committed = error.details?.sourceMutationCommitted || error.details?.originalOperationCommitted
      if (committed) outcome.status = 'COMMITTED_UNVERIFIED'
      result.limitations.push({ url, reason: outcome.reason })
      await progress('CAPTURE')
      if (committed || signal.aborted || /OWNERSHIP|BASIS_CHANGED|REVISION|PERMISSION|RECEIPT|READBACK|SPAN_MISMATCH/.test(outcome.reason)) break
    }
  }
  const complete = result.sources.length > 0 && result.sources.every(source => source.status === 'EVIDENCE_SAVED')
  const status = result.evidenceObjectIds.length ? complete && !result.limitations.length ? 'SUCCEEDED' : 'PARTIALLY_SUCCEEDED' : 'FAILED'
  return { status, result, reason: status === 'FAILED' ? 'NO_SOURCE_EVIDENCE' : null }
}
