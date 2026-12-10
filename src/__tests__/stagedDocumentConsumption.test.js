import { createHash, randomUUID } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import path from 'node:path'
import { Readable } from 'node:stream'
import JSZip from 'jszip'
import { jest } from '@jest/globals'
import { createRetainedPptxFixture, retainedDocumentText } from './fixtures/retainedDocumentFormats.js'

// Isolate the real staging filesystem from other processes. No database or listener.
const os = await import('node:os')
const tempRoot = await mkdtemp(path.join(os.tmpdir(), 'vmf-staged-consumers-'))
jest.unstable_mockModule('node:os', () => ({ ...os, tmpdir: () => tempRoot }))
const zlib = await import('node:zlib')
const inflateRaw = jest.fn(zlib.default.inflateRaw)
jest.unstable_mockModule('node:zlib', () => ({ ...zlib, default: { ...zlib.default, inflateRaw } }))
const uploadConfig = await import('../config/documentUploadPolicy.js')
const consumerPolicy = { ...uploadConfig.documentUploadPolicy }
jest.unstable_mockModule('../config/documentUploadPolicy.js', () => ({
  ...uploadConfig, documentUploadPolicy: consumerPolicy,
  documentUploadFileLimit: pptx => Math.min(consumerPolicy.maxBatchBytes, pptx ? consumerPolicy.maxPptxBytes : consumerPolicy.maxFileBytes),
}))
const staging = await import('../services/documentUploadStagingService.js')
const readStagedDocument = jest.fn(staging.readStagedDocument)
jest.unstable_mockModule('../services/documentUploadStagingService.js', () => ({
  ...staging, readStagedDocument,
}))
afterAll(async () => {
  if (path.dirname(tempRoot) !== path.resolve(os.tmpdir()) || !path.basename(tempRoot).startsWith('vmf-staged-consumers-')) throw Error('Unexpected temp directory')
  await rm(tempRoot, { recursive: true, force: true })
})
const { acquisitionRequestFingerprint } = await import('../services/acquisitionRunService.js')
const { withRuntimeDocumentUploads, updateRuntimeDiscoveryInputs, updateRuntimeSectionEvidence, transformSectionDocumentAcquisition } =
  await import('../services/runtimeStateMutationService.js')
const { executeRuntimeAction } = await import('../services/runtimeActionExecutionService.js')
const { ingestUploadedDocumentDiscoveryEvidence, readAcquiredDocumentMaterials, readAcquiredDocumentOriginal } =
  await import('../services/discoveryIntelligenceService.js')
const { validateCustomerReportSubmission } = await import('../services/customerSuppliedResearchContract.js')
const { validateExecuteRuntimeAction, validateUpdateDiscoveryInputs, validateUpdateRuntimeSectionEvidence } =
  await import('../validators/runtimeInstance.validator.js')

const stamp = '2026-12-10T10:00:00.000Z'
const actorUserId = '1'.repeat(24)
const requestKey = randomUUID()
const metadata = { fileName: 'test.txt', mimeType: 'text/plain', assetType: 'CUSTOMER_DOCUMENT' }
const declaration = { contractVersion: 'customer-supplied-research-input.v1', rightsConfirmed: true, rightsReference: 'Synthetic report' }
const command = document => ({ expectedUpdatedAt: stamp, inputs: {}, acquisitionProfile: 'STANDARD', requestKey, documentSources: [document] })
const reference = () => ({ ...metadata, sizeBytes: 12, uploadId: randomUUID() })
const validate = (middleware, body, actionKey) => {
  const req = { body, params: { actionKey } }
  const next = jest.fn()
  const res = { status: jest.fn().mockReturnThis(), json: jest.fn() }
  middleware(req, res, next)
  return next.mock.calls.length ? req.body : res.json.mock.calls[0][0]
}
const stage = async (bytes, purpose, fields = metadata) => {
  const scope = staging.documentUploadScope({ actorUserId, runtimeInstance: { _id: '3'.repeat(24),
    customerId: '4'.repeat(24), tenantId: '5'.repeat(24) }, purpose, sectionKey: purpose === 'section' ? 'objectives' : undefined })
  const { uploadId, sizeBytes } = await staging.stageDocument({ input: Readable.from([bytes]), scope, metadata: fields, contentLength: bytes.length })
  return { scope, documents: [{ ...fields, sizeBytes, uploadId }] }
}

describe('legacy inline batch admission', () => {
  beforeEach(() => { consumerPolicy.maxBatchBytes = 10 })
  afterEach(() => { Object.assign(consumerPolicy, uploadConfig.documentUploadPolicy) })

  test.each([undefined, []])('preserves a command with no files', async documentSources => {
    const args = { payload: { documentSources } }
    const owner = jest.fn().mockReturnValue('result')
    await expect(withRuntimeDocumentUploads(args, 'context', owner)).resolves.toBe('result')
    expect(owner).toHaveBeenCalledWith(args)
  })

  // Six UTF-8 bytes after trimming. Legacy text takes precedence over an accompanying byte string.
  const textFile = { fileName: 'first.txt', textContent: ' é🙂 ', contentBase64: 'YWJjZGVmZ2hp' }
  const encodedFile = value => ({ fileName: 'second.txt', sizeBytes: 1,
    contentBase64: 'data:text/plain;base64,' + Buffer.from(value).toString('base64') })
  test('admits the exact decoded limit including UTF-8 text and a Data URL despite missing and understated sizes', async () => {
    const args = { payload: { documentSources: [textFile, encodedFile('abcd')] } }
    const owner = jest.fn().mockResolvedValue('result')
    await expect(withRuntimeDocumentUploads(args, 'context', owner)).resolves.toBe('result')
    expect(owner).toHaveBeenCalledWith(args)
  })

  test('rejects one decoded byte over the limit before invoking the command owner on each entry point', async () => {
    const args = { payload: { documentSources: [textFile, encodedFile('abcde')] } }
    const owner = jest.fn()
    const error = { status: 413, code: 'PAYLOAD_TOO_LARGE', details: { reason: 'DOCUMENT_UPLOAD_BATCH_TOO_LARGE' } }
    await expect(withRuntimeDocumentUploads(args, 'section', owner)).rejects.toMatchObject(error)
    expect(owner).not.toHaveBeenCalled()
    await expect(updateRuntimeDiscoveryInputs(args)).rejects.toMatchObject(error)
    await expect(updateRuntimeSectionEvidence(args)).rejects.toMatchObject(error)
    await expect(executeRuntimeAction({ ...args, actionKey: 'BUILD_EVIDENCE_PACK' })).rejects.toMatchObject(error)
    await expect(executeRuntimeAction({ ...args, actionKey: 'REFRESH_EVIDENCE_PACK' })).rejects.toMatchObject(error)
  })

  test.each([undefined, 1, 7])('rejects an oversized inline file before any owner work (declared %s)', async sizeBytes => {
    consumerPolicy.maxFileBytes = 6
    const doc = { ...metadata, ...(sizeBytes === undefined ? {} : { sizeBytes }),
      contentBase64: 'data:text/plain;base64,' + Buffer.from('1234567').toString('base64') }
    const args = { payload: command(doc) }
    const expected = { status: 413, code: 'PAYLOAD_TOO_LARGE', details: { reason: 'DOCUMENT_UPLOAD_FILE_TOO_LARGE' } }
    expect(validate(validateUpdateDiscoveryInputs, args.payload).documentSources).toEqual([doc])
    await expect(updateRuntimeDiscoveryInputs(args)).rejects.toMatchObject(expected)
    await expect(updateRuntimeSectionEvidence(args)).rejects.toMatchObject(expected)
    await expect(executeRuntimeAction({ ...args, actionKey: 'BUILD_EVIDENCE_PACK' })).rejects.toMatchObject(expected)
    const owner = jest.fn().mockResolvedValue('admitted')
    await expect(withRuntimeDocumentUploads({ payload: command({ ...metadata, textContent: 'é🙂' }) }, 'context', owner)).resolves.toBe('admitted')
  })
})

test('accepts metadata references only on the ordinary Context and section commands and discovery actions', () => {
  const doc = reference()
  expect(validate(validateUpdateDiscoveryInputs, command(doc)).documentSources).toEqual([doc])
  const section = { expectedUpdatedAt: stamp, sectionKey: 'strategic_objectives', documentSources: [doc] }
  expect(validate(validateUpdateRuntimeSectionEvidence, section).documentSources).toEqual([doc])
  for (const action of ['SAVE_DISCOVERY_INPUTS', 'BUILD_EVIDENCE_PACK', 'REFRESH_EVIDENCE_PACK']) {
    expect(validate(validateExecuteRuntimeAction, command(doc), action).documentSources).toEqual([doc])
  }
  expect(validate(validateExecuteRuntimeAction, command(doc), 'VALIDATE').error.code).toBe('VALIDATION_FAILED')
})

test.each([
  ['inline base64', { contentBase64: 'YWJj' }], ['inline text', { textContent: 'another input' }],
  ['claimed digest', { contentHash: 'a'.repeat(64) }], ['disk path', { path: 'untrusted' }],
  ['invalid reference', { uploadId: 'invalid' }], ['no measured size', { sizeBytes: undefined }],
])('rejects %s on an uploaded reference before either command', (_case, fields) => {
  const doc = { ...reference(), ...fields }
  expect(validate(validateUpdateDiscoveryInputs, command(doc)).error.code).toBe('VALIDATION_FAILED')
  expect(validate(validateUpdateRuntimeSectionEvidence, { expectedUpdatedAt: stamp, sectionKey: 'key', documentSources: [doc] }).error.code)
    .toBe('VALIDATION_FAILED')
})

test('request fingerprint and section extraction match legacy bytes without reading a file for the fingerprint', async () => {
  const bytes = await createRetainedPptxFixture()
  const batch = await stage(bytes, 'section', { ...metadata, fileName: 'test.pptx',
    mimeType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation' })
  const { uploadId, ...fields } = batch.documents[0]
  const legacy = { ...fields, contentBase64: bytes.toString('base64') }
  const fingerprint = item => acquisitionRequestFingerprint({ actionKey: 'SAVE_DISCOVERY_INPUTS', actorUserId, payload: command(item) })
  readStagedDocument.mockClear()
  const produce = item => ingestUploadedDocumentDiscoveryEvidence({ capturedAt: stamp, acquisitionProfile: 'STANDARD', documentSources: [item] })
  const section = await staging.withStagedDocuments(batch, async ([doc]) => {
    expect(fingerprint(doc)).toBe(fingerprint(legacy))
    expect(readStagedDocument).not.toHaveBeenCalled()
    return produce(doc)
  })
  expect(section).toEqual(await produce(legacy))
  expect(section.sourceRegistry[0].extractionMethod).toBe('PPTX_OPENXML_TEXT')
  expect(readStagedDocument).toHaveBeenCalledTimes(1)
  expect(() => readAcquiredDocumentMaterials(section)).toThrow()
})

test('retained Context report binds its original bytes to the same digest and keeps its declaration gates', async () => {
  const bytes = Buffer.from(retainedDocumentText)
  const batch = await stage(bytes, 'context')
  const reported = { ...command(batch.documents[0]), customerSuppliedResearch: declaration }
  expect(validate(validateUpdateDiscoveryInputs, reported).documentSources).toEqual(batch.documents)
  expect(() => validateCustomerReportSubmission({ ...reported, documentSources: [metadata] })).toThrow()
  expect(() => validateCustomerReportSubmission({ ...reported, acquisitionProfile: 'ENHANCED' })).toThrow()
  const captured = await staging.withStagedDocuments({ ...batch, requestKey }, async ([doc]) => {
    return ingestUploadedDocumentDiscoveryEvidence({ capturedAt: stamp, acquisitionProfile: 'STANDARD',
      documentSources: [doc], batchOutcomes: true, retainOriginalBytes: true,
      acquisitionIdentity: { runId: randomUUID(), attemptId: randomUUID() },
      customerSuppliedResearch: { suppliedBy: actorUserId, declaration: validateCustomerReportSubmission({ ...reported, documentSources: [doc] }) } })
  })
  const [material] = readAcquiredDocumentMaterials(captured)
  const stored = readAcquiredDocumentOriginal(material)
  expect(stored.bytes).toEqual(bytes)
  expect(stored.binding.contentHash).toBe('sha256:' + createHash('sha256').update(bytes).digest('hex'))
  expect(material.sourceRegistryEntry.customerSuppliedResearch.originalByteHash).toBe(stored.binding.contentHash)
  await staging.withStagedDocuments({ ...batch, requestKey }, async ([doc]) => {
    expect(staging.stagedDocumentDigest(doc)).toBe(stored.binding.contentHash.slice(7))
    await expect(readStagedDocument(doc)).rejects.toThrow()
  })
})

test('section receipts and pending evidence keep the preassigned identities, including identical-looking files', async () => {
  const bytes = Buffer.from(retainedDocumentText)
  const first = await stage(bytes, 'section'), second = await stage(bytes, 'section')
  const batch = { scope: first.scope, documents: [...first.documents, ...second.documents] }
  const expected = batch.documents.map(doc => staging.sectionDocumentIdForUpload(doc.uploadId))
  await staging.withStagedDocuments(batch, async documentSources => {
    const acquisition = await ingestUploadedDocumentDiscoveryEvidence({ documentSources, capturedAt: stamp, acquisitionProfile: 'STANDARD' })
    const args = { acquisition, actorUserId, capturedAt: stamp, documentSources, sectionKey: 'objectives',
      stateSectionKey: 'objectives', runtimePath: 'framework_state.sections.objectives' }
    const result = transformSectionDocumentAcquisition(args)
    expect(result.documents.map(row => row.sectionDocumentId)).toEqual(expected)
    expect(result.documents.map(row => row.sourceId)).toEqual(expected)
    expect([...new Set(result.evidenceObjects.map(row => row.sourceId))]).toEqual(expected)
    expect(result.evidenceObjects.every(row => row.reviewStatus === 'PENDING' && row.lineageRef.includes(row.sourceId))).toBe(true)
    for (const { uploadId } of documentSources) expect(JSON.stringify(result)).not.toContain(uploadId)
    const legacy = transformSectionDocumentAcquisition({ ...args, documentSources: undefined })
    expect(legacy.documents.every(row => /^section_document_[a-f0-9]{16}$/.test(row.sectionDocumentId))).toBe(true)
    expect(legacy.documents.map(row => row.sectionDocumentId)).not.toEqual(expected)
    const mismatch = 'The extracted files could not be matched'
    expect(() => transformSectionDocumentAcquisition({ ...args, acquisition: { ...acquisition,
      sourceRegistry: [...acquisition.sourceRegistry].reverse() } })).toThrow(mismatch)
    expect(() => transformSectionDocumentAcquisition({ ...args, documentSources: [documentSources[0]] })).toThrow(mismatch)
    expect(() => transformSectionDocumentAcquisition({ ...args, acquisition: { ...acquisition, evidenceObjects: [{ sourceId: 'absent' }] } })).toThrow(mismatch)
    expect(() => transformSectionDocumentAcquisition({ ...args, previousSection: { additionalEvidence: { documents: result.documents } } })).toThrow(mismatch)
  })
})

test('a PowerPoint deadline waits for the bounded active inflate and starts no further members', async () => {
  const archive = await JSZip.loadAsync(await createRetainedPptxFixture())
  const bytes = await archive.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' })
  const doc = { fileName: 'timed.pptx', contentBase64: bytes.toString('base64') }
  let now = 0, resume
  const clock = jest.spyOn(performance, 'now').mockImplementation(() => now)
  const pending = new Promise(resolve => {
    inflateRaw.mockClear().mockImplementationOnce((data, options, callback) => {
      resume = () => zlib.default.inflateRaw(data, options, callback)
      resolve()
    })
  })
  try {
    let settled = false
    const acquiring = ingestUploadedDocumentDiscoveryEvidence({ documentSources: [doc], capturedAt: stamp, acquisitionProfile: 'STANDARD' })
      .finally(() => { settled = true })
    await pending
    now = 60_000
    await Promise.resolve()
    expect(settled).toBe(false)
    resume()
    await expect(acquiring).rejects.toThrow('PowerPoint extraction timed out')
    expect(inflateRaw).toHaveBeenCalledTimes(1)
  } finally {
    clock.mockRestore()
  }
})
