import { beforeEach, expect, jest, test } from '@jest/globals'
import { buildSourceCapture, buildEvidenceSupport, sourceEvidenceHash } from '../services/sourceEvidenceContract.js'
import { originalByteHash } from '../services/evidenceOriginalContentContract.js'

// Unit-only material. No network, storage, rollback or application proof.
const acquire = jest.fn(), publish = jest.fn(), retain = jest.fn(), read = jest.fn(), owner = jest.fn()
const capture = jest.fn(), progress = jest.fn(), order = []
const select = jest.fn()
const runId = '11111111-1111-4111-8111-111111111111', attemptId = '22222222-2222-4222-8222-222222222222'
const sourceId = `website_${runId}_0`, text = 'A unit source claim.', bytes = Buffer.from(`<p>${text}</p>`)
const sourceCapture = buildSourceCapture({ sourceId, originalContentHash: sourceEvidenceHash(bytes.toString()), captureText: text,
  adapter: 'website-html-fetch-v1', extractionMethod: 'DECODED_HTML_STRIPPED_TEXT',
  capturedAt: '2026-11-27T18:00:00.000Z', runId, attemptId, inputIndex: 0, operation: 'WEBSITE_DECODED_TEXT_CAPTURE' })
const source = { sourceId, sourceType: 'WEBSITE', url: 'https://example.org/', sourceCapture }
source.acquisitionProfile = 'STANDARD'
const evidence = { sourceId, evidenceObjectId: 'unit-evidence', reviewStatus: 'PENDING',
  evidenceSupport: buildEvidenceSupport({ sourceCapture, captureText: text, exactSegment: text }) }
const clone = value => JSON.parse(JSON.stringify(value))
const material = () => ({ source: clone(source), sourceRegistryEntry: clone(source), evidenceObjects: [clone(evidence)] })
const ref = { originalId: 'unit-original', byteHash: originalByteHash(bytes) }
jest.unstable_mockModule('../services/discoveryIntelligenceService.js', () => ({ acquireWebsiteDiscoveryEvidence: acquire,
  readAcquiredWebsiteOriginal: () => ({ bytes, binding: { sourceId } }),
  isGovernedDiscoveryEvidenceFact: value => value.trim().split(/\s+/).length >= 3 }))
jest.unstable_mockModule('../services/runtimeInstanceService.js', () => ({ getRuntimeInstance: async () => ({ stateVersion: 'unit-state', updatedAt: new Date() }) }))
jest.unstable_mockModule('../services/runtimeStateMutationService.js', () => ({ publishWebResearchEvidence: publish,
  webResearchContributionHash: () => 'unit-contribution' }))
jest.unstable_mockModule('../services/evidenceOriginalContentService.js', () => ({ captureAcquiredWebsiteOriginalContent: retain,
  readEvidenceOriginalContent: read }))
jest.unstable_mockModule('../services/webResearchRunService.js', () => ({ assertWebResearchExecution: owner,
  recordWebResearchCapture: capture, recordWebResearchProgress: progress,
  webResearchPublicationTransaction: (args, row, phase) => ({ phase }) }))
const { completeWebResearch, selectWebResearchCaptures } = await import('../services/webResearchPipelineService.js')
const row = { runId, attemptId, ownerToken: 'unit-owner', binding: {}, briefHash: 'unit-brief', model: 'unit-model',
  input: { websiteUrl: source.url, categories: ['WEBSITE'] } }
const research = { passages: [{ text: 'Model narrative is not a candidate.' }], discoveries: [{ url: source.url, cited: true }], limitations: [] }
const execute = () => completeWebResearch({ requestId: 'unit-request' }, row, research, new AbortController().signal, { selectEvidence: select })
beforeEach(() => {
  jest.clearAllMocks(); order.length = 0
  acquire.mockImplementation(async () => { order.push('acquire'); return material() })
  publish.mockImplementation(async args => { order.push(args.receiptTransaction.phase); return {} })
  retain.mockImplementation(async () => { order.push('retain'); return { originalContentRef: ref } })
  read.mockImplementation(async () => { order.push('read'); return { originalContentRef: ref, capturedText: text } })
  owner.mockResolvedValue({}); capture.mockResolvedValue({}); progress.mockResolvedValue(undefined)
  select.mockImplementation(async () => { order.push('select'); return { passages: [{ quote: text, category: 'Services' }],
    metadata: { provider: 'OPENAI', requestedModel: row.model, model: 'unit-model', responseId: 'unit-selection',
      requestHash: 'a'.repeat(64), responseHash: 'b'.repeat(64), requestId: 'unit-provider-request', httpStatus: 200 } } })
})
test('registers source, retains and reopens exact original before publishing pending passages', async () => {
  const output = await execute()
  expect(order).toEqual(['acquire', 'SOURCE', 'retain', 'read', 'select', 'EVIDENCE'])
  expect(output).toMatchObject({ status: 'SUCCEEDED', result: { reviewStatus: 'PENDING', sources: [
    { evidenceSelection: { status: 'SUCCEEDED', validatedCount: 1, rejectedCount: 0, responseId: 'unit-selection' } },
  ] } })
  const [candidate] = publish.mock.calls[1][0].contribution.evidenceObjects
  expect(candidate).toMatchObject({ extractedFact: text, sourceId, reviewStatus: 'PENDING',
    confidence: { level: 'UNASSESSED', score: 0 }, evidenceSupport: { statementOrigin: 'MODEL_SELECTED_EXACT_SOURCE_PASSAGE',
      epistemicType: 'SOURCE_ASSERTION', exactExcerpt: text, start: 0, end: text.length } })
  expect(output.result.evidenceObjectIds).toEqual([candidate.evidenceObjectId])
  expect(candidate.evidenceObjectId).not.toBe('unit-evidence')
  expect(select).toHaveBeenCalledWith(expect.objectContaining({ sourceId, sourceCapture, capturedText: text,
    report: 'Model narrative is not a candidate.' }), expect.objectContaining({ signal: expect.any(AbortSignal) }))
  expect(JSON.stringify(publish.mock.calls)).not.toContain('Model narrative')
  expect(acquire).toHaveBeenCalledWith(expect.objectContaining({ webResearchSourceId: sourceId, recordSourceCapture: true,
    retainOriginalBytes: true, acquisitionIdentity: { runId, attemptId, inputIndex: 0 } }))
})
test('retention failure leaves source registration truthful and publishes no candidate', async () => {
  retain.mockRejectedValueOnce({ code: 'EVIDENCE_ORIGINAL_RETENTION_DENIED' })
  const output = await execute()
  expect(output.status).toBe('FAILED')
  expect(output.result.sources[0]).toMatchObject({ status: 'SOURCE_SAVED', reason: 'EVIDENCE_ORIGINAL_RETENTION_DENIED' })
  expect(publish).toHaveBeenCalledTimes(1); expect(read).not.toHaveBeenCalled()
  expect(select).not.toHaveBeenCalled()
})
test.each(['span', 'byte'])('rejects %s mismatch after retention without publishing candidates', async mismatch => {
  read.mockResolvedValueOnce({ originalContentRef: mismatch === 'byte' ? { ...ref, byteHash: 'changed' } : ref,
    capturedText: mismatch === 'span' ? 'Changed source text.' : text })
  const output = await execute()
  expect(output.status).toBe('FAILED'); expect(output.result.sources[0].status).toBe('ORIGINAL_RETAINED')
  expect(publish).toHaveBeenCalledTimes(1)
  expect(select).not.toHaveBeenCalled()
})
test('does not retry a committed-unverified source save or claim no source was saved', async () => {
  publish.mockRejectedValueOnce({ code: 'WEB_RESEARCH_PUBLICATION_UNVERIFIED', details: { sourceMutationCommitted: true } })
  const output = await execute()
  expect(output.result.sources[0].status).toBe('COMMITTED_UNVERIFIED')
  expect(publish).toHaveBeenCalledTimes(1); expect(retain).not.toHaveBeenCalled()
})
test('a transport failure retains metadata without copying response bodies into Run results', async () => {
  acquire.mockRejectedValueOnce({ transportReceipt: { httpStatus: 403, responseText: 'body-not-for-run',
    responseTextHash: 'unit-hash', bodyComplete: true } })
  const output = await execute()
  expect(output.result.sources[0].transport).toEqual({ httpStatus: 403, responseTextHash: 'unit-hash', bodyComplete: true })
  expect(JSON.stringify(output.result)).not.toContain('body-not-for-run'); expect(publish).not.toHaveBeenCalled()
})
test('capture selection respects category boundary, excluded services and technical maximum', () => {
  const discoveries = ['https://linkedin.com/company/unit', 'https://example.org/a', 'https://example.org/b',
    'https://example.org/c', 'https://example.org/d', 'https://different.example/'].map(url => ({ url, cited: true }))
  const selected = selectWebResearchCaptures(row.input, { discoveries })
  expect(selected.urls).toEqual([source.url, 'https://example.org/a', 'https://example.org/b', 'https://example.org/c'])
  expect(selected.limitations.map(item => item.reason)).toEqual(['EXTERNAL_REPORT_ROUTE_REQUIRED', 'CAPTURE_LIMIT', 'OUTSIDE_SELECTED_WEBSITE'])
})
test('loss of execution ownership prevents the source fetch', async () => {
  owner.mockRejectedValueOnce({ code: 'WEB_RESEARCH_RUN_OWNERSHIP_LOST' })
  await expect(execute()).rejects.toMatchObject({ code: 'WEB_RESEARCH_RUN_OWNERSHIP_LOST' })
  expect(acquire).not.toHaveBeenCalled()
})

test('records selection intent before dispatch and does not copy selected source text into the Run receipt', async () => {
  const recorded = []
  progress.mockImplementation(async (_args, _row, phase, result) => recorded.push({ phase, result: clone(result) }))
  select.mockImplementation(async () => {
    expect(recorded.at(-1).result.sources[0].evidenceSelection).toEqual({ status: 'REQUESTED', provider: 'OPENAI', requestedModel: 'unit-model' })
    return { passages: [{ quote: text, category: 'Services' }], metadata: { responseId: 'unit-result',
      responseHash: 'd'.repeat(64), responseText: 'PRIVATE_BODY', apiKey: 'PRIVATE_KEY' } }
  })
  const output = await execute()
  expect(output.status).toBe('SUCCEEDED')
  const receipt = output.result.sources[0].evidenceSelection
  expect(receipt).toMatchObject({ responseId: 'unit-result', responseHash: 'd'.repeat(64) })
  expect(JSON.stringify(receipt)).not.toContain(text)
  expect(JSON.stringify(receipt)).not.toMatch(/PRIVATE_BODY|PRIVATE_KEY/)
})

test('keeps safe received selection metadata when permission changes after the provider response', async () => {
  owner.mockResolvedValueOnce({}).mockResolvedValueOnce({}).mockResolvedValueOnce({})
    .mockRejectedValueOnce({ code: 'WEB_RESEARCH_PERMISSION_DENIED', details: { secret: 'DO_NOT_STORE' } })
  const output = await execute()
  expect(select).toHaveBeenCalledTimes(1)
  expect(output.result.sources[0]).toMatchObject({ status: 'ORIGINAL_RETAINED', reason: 'WEB_RESEARCH_PERMISSION_DENIED',
    evidenceSelection: { status: 'FAILED', responseId: 'unit-selection', responseHash: 'b'.repeat(64) } })
  expect(publish).toHaveBeenCalledTimes(1)
  expect(JSON.stringify(output.result)).not.toContain('DO_NOT_STORE')
})

test('preserves safe selection failure receipt and original without fallback or retry', async () => {
  select.mockRejectedValueOnce({ code: 'WEB_RESEARCH_TIMEOUT', details: { requestedModel: 'unit-model',
    requestHash: 'c'.repeat(64), requestId: 'unit-request-id', responseText: 'DO_NOT_STORE', apiKey: 'DO_NOT_STORE' } })
  const output = await execute()
  expect(output).toMatchObject({ status: 'FAILED', result: { sources: [{ status: 'ORIGINAL_RETAINED',
    evidenceSelection: { status: 'FAILED', reason: 'WEB_RESEARCH_TIMEOUT', requestHash: 'c'.repeat(64) } }] } })
  expect(select).toHaveBeenCalledTimes(1); expect(publish).toHaveBeenCalledTimes(1)
  expect(JSON.stringify(output.result)).not.toContain('DO_NOT_STORE')
})

test.each(['same length changed text', 'different length'])('checks full capture integrity before selection: %s', async kind => {
  read.mockResolvedValueOnce({ originalContentRef: ref,
    capturedText: kind === 'different length' ? `${text} ` : text.replace('unit', 'fake') })
  const output = await execute()
  expect(output.result.sources[0].reason).toBe('WEB_RESEARCH_ORIGINAL_READBACK_MISMATCH')
  expect(select).not.toHaveBeenCalled(); expect(publish).toHaveBeenCalledTimes(1)
})

test('keeps the valid subset and reports repeated or missing quotes as partial', async () => {
  select.mockResolvedValueOnce({ passages: [{ quote: text, category: 'Services' }, { quote: text, category: 'Company' },
    { quote: 'This model claim is absent from the original.', category: 'Proof' }], metadata: {} })
  const output = await execute()
  expect(output.status).toBe('PARTIALLY_SUCCEEDED')
  expect(output.result.sources[0].evidenceSelection).toMatchObject({ validatedCount: 1, rejectedCount: 2,
    rejections: [{ reason: 'DUPLICATE_QUOTE', count: 1 }, { reason: 'QUOTE_ABSENT_OR_AMBIGUOUS', count: 1 }] })
  expect(publish.mock.calls[1][0].contribution.evidenceObjects).toHaveLength(1)
  expect(JSON.stringify(publish.mock.calls)).not.toContain('This model claim')
})

test('an invalid normalized duplicate does not suppress the later exact original quote', async () => {
  select.mockResolvedValueOnce({ passages: [{ quote: text.replace('unit source', 'unit   source'), category: 'Services' },
    { quote: text, category: 'Services' }], metadata: {} })
  const output = await execute()
  expect(output.status).toBe('PARTIALLY_SUCCEEDED')
  expect(output.result.sources[0].evidenceSelection).toMatchObject({ validatedCount: 1, rejectedCount: 1,
    rejections: [{ reason: 'QUOTE_ABSENT_OR_AMBIGUOUS', count: 1 }] })
  expect(publish.mock.calls[1][0].contribution.evidenceObjects[0].evidenceSupport.exactExcerpt).toBe(text)
})

test.each(['empty', 'absent', 'oversized', 'not reviewable'])('publishes no generic fallback when selected passages are %s', async kind => {
  const quotes = { empty: [], absent: ['A claim absent from the actual source.'], oversized: ['é'.repeat(2049)], 'not reviewable': ['claim'] }
  select.mockResolvedValueOnce({ passages: quotes[kind].map(quote => ({ quote, category: 'Company' })), metadata: {} })
  const output = await execute()
  expect(output.status).toBe('FAILED')
  expect(output.result.sources[0]).toMatchObject({ status: 'ORIGINAL_RETAINED', reason: 'WEB_RESEARCH_NO_EXACT_SOURCE_EVIDENCE',
    evidenceSelection: { validatedCount: 0 } })
  expect(publish).toHaveBeenCalledTimes(1)
})

test.each(['multiline', 'ambiguous'])('uses exact original coordinates for %s passages', async kind => {
  const quote = 'Research for customers.\nReporting for customer teams.'
  const capturedText = kind === 'multiline' ? `Unit services:\n${quote}` : `${quote}\n${quote}`
  const acquisition = material()
  const capture = buildSourceCapture({ ...sourceCapture, sourceId, originalContentHash: sourceCapture.originalContentHash,
    captureText: capturedText, adapter: sourceCapture.adapter, extractionMethod: sourceCapture.extractionMethod,
    capturedAt: sourceCapture.capturedAt, runId, attemptId, inputIndex: 0, operation: 'WEBSITE_DECODED_TEXT_CAPTURE' })
  acquisition.source.sourceCapture = capture; acquisition.sourceRegistryEntry.sourceCapture = capture
  acquire.mockResolvedValueOnce(acquisition)
  read.mockResolvedValueOnce({ originalContentRef: ref, capturedText })
  select.mockResolvedValueOnce({ passages: [{ quote, category: 'Services' }], metadata: {} })
  const output = await execute()
  if (kind === 'ambiguous') {
    expect(output.status).toBe('FAILED'); expect(publish).toHaveBeenCalledTimes(1)
    expect(output.result.sources[0].evidenceSelection.rejections).toEqual([{ reason: 'QUOTE_ABSENT_OR_AMBIGUOUS', count: 1 }])
  } else {
    const candidate = publish.mock.calls[1][0].contribution.evidenceObjects[0]
    expect(candidate.extractedFact).toBe('Research for customers. Reporting for customer teams.')
    expect(candidate.evidenceSupport).toMatchObject({ exactExcerpt: quote, start: capturedText.indexOf(quote),
      end: capturedText.indexOf(quote) + quote.length, excerptHash: sourceEvidenceHash(quote) })
  }
})

test('bounds discovery hypotheses sent to selection without promoting them to facts', async () => {
  const bounded = { ...research, passages: [{ text: 'h'.repeat(13000) }] }
  await completeWebResearch({ requestId: 'unit-request' }, row, bounded, new AbortController().signal, { selectEvidence: select })
  expect(select.mock.calls[0][0].report).toHaveLength(12000)
  expect(publish.mock.calls[1][0].contribution.evidenceObjects[0].extractedFact).toBe(text)
})
