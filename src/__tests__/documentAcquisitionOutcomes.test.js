import { randomUUID } from 'node:crypto'
import { jest } from '@jest/globals'
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import path from 'node:path'
import JSZip from 'jszip'
import { createRetainedPdfFixture, createRetainedPptxFixture, retainedDocumentText } from './fixtures/retainedDocumentFormats.js'
import { ingestUploadedDocumentDiscoveryEvidence, readAcquiredDocumentMaterials, readAcquiredDocumentOriginal } from '../services/discoveryIntelligenceService.js'
import { normalizeDiscoveryEvidenceObjects, buildDiscoverySourceRegistry } from '../services/discoveryIntelligenceService.js'
import { buildEvidenceSupport, sourceEvidenceHash, validateSourceCapture, validateEvidenceSupport,
  assertSourceEvidenceMetadataPairs } from '../services/sourceEvidenceContract.js'
import { buildRuntimeSectionEvidenceQualifications } from '../services/runtimeSectionEvidenceQualificationService.js'

const stamp = '2026-10-05T10:00:00.000Z'
const saveFormatProof = (key, value, binary = false) => {
  const directory = process.env.VMF_ORIGINAL_EVIDENCE_DIR
  if (!directory) return
  if (!path.isAbsolute(directory) || !path.resolve(directory).toLowerCase().startsWith('c:\\dev\\storylineos\\vmf-evidence\\ss-057\\')) {
    throw new Error('FORMAT_PROOF_DIRECTORY_INVALID')
  }
  const target = path.join(directory, 'format-fixtures')
  mkdirSync(target, { recursive: true })
  writeFileSync(path.join(target, key + (binary ? '.bin' : '.json')),
    binary ? value : JSON.stringify(value, null, 2), { flag: 'wx' })
}
const text = (fileName, textContent) => ({ fileName, textContent, mimeType: 'text/plain' })
const valid = name => text(name, 'The synthetic business supplies workflow monitoring services to test customers in the United Kingdom.')
const acquire = (documentSources, batchOutcomes = true) => ingestUploadedDocumentDiscoveryEvidence({
  documentSources, batchOutcomes, acquisitionProfile: 'STANDARD', capturedAt: stamp,
})

describe('retained native-text PDF and PPTX contract', () => {
  const previousOcr = process.env.STORYLINEOS_PDF_OCR_ENABLED
  beforeAll(() => { process.env.STORYLINEOS_PDF_OCR_ENABLED = 'false' })
  afterAll(() => {
    if (previousOcr === undefined) delete process.env.STORYLINEOS_PDF_OCR_ENABLED
    else process.env.STORYLINEOS_PDF_OCR_ENABLED = previousOcr
  })
  const formats = [
    { extension: 'pdf', mimeType: 'application/pdf', build: createRetainedPdfFixture,
      extractionMethod: 'PDF_TEXT_LAYER', captureText: retainedDocumentText },
    { extension: 'pptx', mimeType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
      build: createRetainedPptxFixture, extractionMethod: 'PPTX_OPENXML_TEXT',
      captureText: `Slide 1: ${retainedDocumentText}\nSlide 1 speaker notes: 1` },
  ]
  const inputFor = (format, bytes, wire = false) => ({ fileName: `native.${format.extension}`, mimeType: format.mimeType,
    contentBase64: (wire ? `data:${format.mimeType};base64,` : '') + bytes.toString('base64') })
  const retain = (documentSources, acquisitionIdentity) => ingestUploadedDocumentDiscoveryEvidence({
    acquisitionProfile: 'STANDARD', capturedAt: stamp, documentSources, batchOutcomes: true,
    retainOriginalBytes: true, acquisitionIdentity,
  })

  for (const format of formats) {
    test.each([false, true])(`actual ${format.extension} extraction retains exact bytes and spans; Data URL=%s`, async wire => {
      const bytes = await format.build(), ids = { runId: randomUUID(), attemptId: randomUUID() }
      const proofKey = `${format.extension}-${wire ? 'dataurl' : 'base64'}`
      saveFormatProof(proofKey, bytes, true)
      const batch = await retain([inputFor(format, bytes, wire)], ids)
      saveFormatProof(proofKey, { ids, batch })
      expect(batch.itemOutcomes).toHaveLength(1)
      expect(batch.itemOutcomes[0]).toMatchObject({ status: 'SUCCEEDED', inputIndex: 0 })
      const materials = readAcquiredDocumentMaterials(batch)
      expect(materials).toHaveLength(1)
      const material = materials[0], capture = validateSourceCapture(material.source.sourceCapture)
      expect(readAcquiredDocumentOriginal(material).bytes).toEqual(bytes)
      expect(capture.originalContentHash).toBe(sourceEvidenceHash(bytes))
      expect(capture.captureTextHash).toBe(sourceEvidenceHash(format.captureText))
      expect(capture.extractionMethod).toBe(format.extractionMethod)
      expect(capture.captureReceipt).toMatchObject({ ...ids, inputIndex: 0, operation: 'DOCUMENT_TEXT_CAPTURE' })
      expect(material.sourceRegistryEntry.sourceCapture).toEqual(capture)
      expect(material.evidenceObjects.length).toBeGreaterThan(0)
      for (const row of material.evidenceObjects) {
        expect(row.reviewStatus).toBe('PENDING')
        const support = validateEvidenceSupport(row.evidenceSupport, { sourceId: material.source.sourceId, sourceCapture: capture })
        expect(format.captureText.slice(support.start, support.end)).toBe(support.exactExcerpt)
        expect(support.originalContentHash).toBe(sourceEvidenceHash(bytes))
        expect(support.restrictions).toEqual(['EXTRACTED_TEXT_COORDINATES_ONLY', 'SOURCE_ASSERTION_NOT_INDEPENDENTLY_VERIFIED'])
      }
      const normalized = normalizeDiscoveryEvidenceObjects({ evidenceObjects: batch.evidenceObjects, sources: batch.sources })
      const registry = buildDiscoverySourceRegistry({ sourceRegistry: batch.sourceRegistry, evidenceObjects: normalized })
      expect(() => assertSourceEvidenceMetadataPairs({ sources: registry, evidenceObjects: normalized })).not.toThrow()
    })

    test(`legacy retention-off ${format.extension} keeps its previous capture boundary`, async () => {
      const bytes = await format.build()
      saveFormatProof(`legacy-${format.extension}`, bytes, true)
      const result = await acquire([inputFor(format, bytes)])
      saveFormatProof(`legacy-${format.extension}`, result)
      expect(result.itemOutcomes[0].status).toBe('SUCCEEDED')
      expect(Object.hasOwn(result.sources[0], 'sourceCapture')).toBe(false)
      expect(result.evidenceObjects.every(row => !Object.hasOwn(row, 'evidenceSupport'))).toBe(true)
    })
  }

  test.each([
    ['image-only PDF with OCR disabled', formats[0], () => createRetainedPdfFixture({ imageOnly: true })],
    ['password-protected PDF without a password', formats[0], () => createRetainedPdfFixture({ encrypted: true })],
    ['PPTX without authored slide text', formats[1], () => createRetainedPptxFixture({ empty: true })],
  ])('does not manufacture evidence from %s', async (_label, format, build) => {
    const bytes = await build(), key = `${format.extension}-${_label.includes('image-only') ? 'image-only' : _label.includes('password') ? 'protected' : 'no-text'}`
    saveFormatProof(key, bytes, true)
    const batch = await retain([inputFor(format, bytes)], { runId: randomUUID(), attemptId: randomUUID() })
    saveFormatProof(key, batch)
    expect(batch.itemOutcomes[0].status).toBe('FAILED')
    expect(batch.sources).toEqual([]); expect(batch.evidenceObjects).toEqual([])
    expect(readAcquiredDocumentMaterials(batch)).toEqual([])
  })

  test('a failed first container keeps later PDF/PPTX input indices', async () => {
    const pdf = await createRetainedPdfFixture(), pptx = await createRetainedPptxFixture()
    saveFormatProof('mixed-pdf', pdf, true); saveFormatProof('mixed-pptx', pptx, true)
    const batch = await retain([{ fileName: 'bad.pptx', contentBase64: 'YQ==' },
      inputFor(formats[0], pdf), inputFor(formats[1], pptx)],
    { runId: randomUUID(), attemptId: randomUUID() })
    saveFormatProof('mixed-result', batch)
    expect(batch.itemOutcomes.map(row => [row.inputIndex, row.status])).toEqual([[0, 'FAILED'], [1, 'SUCCEEDED'], [2, 'SUCCEEDED']])
    expect(readAcquiredDocumentMaterials(batch).map(row => row.source.sourceCapture.captureReceipt.inputIndex)).toEqual([1, 2])
  })
})

describe('literal normalized-capture slices survive display cleanup', () => {
  const first = 'The synthetic business supplies monitoring services.'
  const second = 'The engineering team supports customer workflows.'
  const cases = [
    ['newline', `${first}\n${second}`, `${first}\n${second}`],
    ['tabs-spaces', 'The synthetic\tbusiness  supplies monitoring services.\nThe engineering team supports customer workflows.', `${first}\n${second}`],
    ['crlf', `${first}\r\n${second}`, `${first}\n${second}`],
    ['multibyte', 'The café business supplies 🧭 monitoring services.\nThe engineering team supports customer workflows.', 'The café business supplies 🧭 monitoring services.\nThe engineering team supports customer workflows.'],
    ['double-newline', `${first}\n\n${second}`, `${first}\n\n${second}`],
  ]
  test.each(cases)('%s keeps literal spans and candidate display/order/IDs', async (key, raw, captureText) => {
    const bytes = Buffer.from(raw, 'utf8')
    const input = { fileName: 'span.txt', mimeType: 'text/plain', contentBase64: bytes.toString('base64') }
    saveFormatProof(`span-${key}`, bytes, true)
    const legacy = await acquire([input])
    saveFormatProof(`span-${key}-off`, legacy)
    const current = await ingestUploadedDocumentDiscoveryEvidence({ documentSources: [input], batchOutcomes: true,
      retainOriginalBytes: true, acquisitionIdentity: { runId: randomUUID(), attemptId: randomUUID() },
      acquisitionProfile: 'STANDARD', capturedAt: stamp })
    saveFormatProof(`span-${key}-on`, current)
    const identity = rows => rows.map(row => ({ id: row.evidenceObjectId, fact: row.extractedFact,
      category: row.category, coverageArea: row.coverageArea, reviewStatus: row.reviewStatus }))
    expect(identity(current.evidenceObjects)).toEqual(identity(legacy.evidenceObjects))
    const material = readAcquiredDocumentMaterials(current)[0]
    expect(readAcquiredDocumentOriginal(material).bytes).toEqual(bytes)
    const capture = material.source.sourceCapture
    expect(capture.captureTextHash).toBe(sourceEvidenceHash(captureText))
    expect(current.evidenceObjects.length).toBeGreaterThan(0)
    for (const row of current.evidenceObjects) {
      const support = validateEvidenceSupport(row.evidenceSupport, { sourceCapture: capture, sourceId: row.sourceId })
      expect(captureText.slice(support.start, support.end)).toBe(support.exactExcerpt)
    }
  })

  test('repeated literal passages do not acquire a guessed occurrence', async () => {
    const raw = `${first}\n\n${first}`, bytes = Buffer.from(raw)
    saveFormatProof('span-repeated', bytes, true)
    const batch = await ingestUploadedDocumentDiscoveryEvidence({ documentSources: [{ fileName: 'repeated.txt', contentBase64: bytes.toString('base64') }],
      batchOutcomes: true, retainOriginalBytes: true, acquisitionIdentity: { runId: randomUUID(), attemptId: randomUUID() },
      acquisitionProfile: 'STANDARD', capturedAt: stamp })
    saveFormatProof('span-repeated', batch)
    expect(batch.evidenceObjects.length).toBeGreaterThan(0)
    expect(batch.evidenceObjects.every(row => !Object.hasOwn(row, 'evidenceSupport'))).toBe(true)
  })
})

const manualReference = JSON.parse(readFileSync(new URL('./fixtures/manualReferenceEvidence.json', import.meta.url), 'utf8'))
const manualParagraph = manualReference.text.split('\n').find(line => line.startsWith('E019 | ')).split(' | ')[4]
// A reconstructed test container, not the original customer's DOCX or a web capture.
const docxInput = async (fileName, paragraphs) => {
  const escaped = value => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  const zip = new JSZip()
  zip.file('word/document.xml', '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>'
    + paragraphs.map(value => `<w:p><w:r><w:t>${escaped(value)}</w:t></w:r></w:p>`).join('')
    + '</w:body></w:document>')
  const buffer = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' })
  return { buffer, input: { fileName,
    mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    contentBase64: buffer.toString('base64') } }
}

describe('existing DOCX input source capture', () => {
  test('binds actual DOCX bytes and exact Neve reference text without website or authenticity promotion', async () => {
    const document = await docxInput('manual-reference.docx', [manualParagraph])
    const result = await acquire([document.input])
    const source = result.sourceRegistry[0], capture = source.sourceCapture
    expect(capture.originalContentHash).toBe(sourceEvidenceHash(document.buffer))
    expect(capture.originalContentHash).not.toBe(`sha256:${manualReference.originalDocxSha256}`)
    expect(capture.captureTextHash).toBe(sourceEvidenceHash(manualParagraph))
    expect(capture.extractionMethod).toBe('DOCX_XML_TEXT')
    expect(capture.adapter).toBe('document-docx-text-extraction-v1')
    expect(source.sourceType).toBe('UPLOADED_DOCUMENT')
    expect(result.itemOutcomes[0]).toMatchObject({ status: 'SUCCEEDED', inputIndex: 0, documentHash: capture.originalContentHash })
    const supported = result.evidenceObjects.filter(row => row.evidenceSupport)
    expect(supported.length).toBeGreaterThan(0)
    for (const row of supported) {
      const support = row.evidenceSupport
      expect(manualParagraph.slice(support.start, support.end)).toBe(support.exactExcerpt)
      expect(support.originalContentHash).toBe(capture.originalContentHash)
      expect(support.epistemicType).toBe('SOURCE_ASSERTION')
      expect(support.restrictions).toEqual(['EXTRACTED_TEXT_COORDINATES_ONLY', 'SOURCE_ASSERTION_NOT_INDEPENDENTLY_VERIFIED'])
    }
    const normalized = normalizeDiscoveryEvidenceObjects({ evidenceObjects: result.evidenceObjects, sources: result.sources })
    const registry = buildDiscoverySourceRegistry({ sourceRegistry: result.sourceRegistry, evidenceObjects: normalized })
    expect(registry[0].sourceCapture).toEqual(capture)
    expect(normalized.filter(row => row.evidenceSupport).map(row => row.evidenceSupport)).toEqual(supported.map(row => row.evidenceSupport))
    expect(() => assertSourceEvidenceMetadataPairs({ sources: registry, evidenceObjects: normalized })).not.toThrow()
    const qualified = buildRuntimeSectionEvidenceQualifications({ evidenceObjects: normalized,
      sourceRegistry: registry, lineageSources: result.sources,
      admittedEvidenceIds: supported.map(row => row.evidenceObjectId) })
    expect(qualified.sources[0].sourceReview).toEqual({ status: 'NOT_RECORDED', authenticity: null })
    expect(qualified.sources[0].recordedSourceType).toBe('UPLOADED_DOCUMENT')
  })

  test('does not assign an exact locator to repeated DOCX passages', async () => {
    const sentence = manualParagraph.split('. ')[0] + '.'
    const document = await docxInput('repeated.docx', [sentence, sentence])
    const result = await acquire([document.input])
    expect(result.sourceRegistry[0].sourceCapture).toBeDefined()
    expect(result.evidenceObjects.length).toBeGreaterThan(0)
    expect(result.evidenceObjects.every(row => !Object.hasOwn(row, 'evidenceSupport'))).toBe(true)
  })

  test('retains the legacy nonbatch DOCX metadata boundary', async () => {
    const document = await docxInput('legacy.docx', [manualParagraph])
    const result = await acquire([document.input], false)
    expect(result.evidenceObjects.length).toBeGreaterThan(0)
    expect(result.sourceRegistry.every(row => !Object.hasOwn(row, 'sourceCapture'))).toBe(true)
    expect(result.evidenceObjects.every(row => !Object.hasOwn(row, 'evidenceSupport'))).toBe(true)
  })

  test('records a nonempty zero-fact DOCX capture without inventing evidence', async () => {
    const document = await docxInput('short.docx', ['abc'])
    const result = await acquire([document.input])
    expect(result.sourceRegistry[0].sourceCapture.textLength).toBe(3)
    expect(result.sourceRegistry[0].sourceCapture.originalContentHash).toBe(sourceEvidenceHash(document.buffer))
    expect(result.evidenceObjects).toEqual([])
    expect(result.itemOutcomes[0]).toMatchObject({ status: 'SUCCEEDED', evidenceObjectCount: 0, evidenceObjectIds: [] })
  })

  test('keeps valid-invalid-valid DOCX input positions and excludes the failed capture', async () => {
    const first = await docxInput('first.docx', [manualParagraph])
    const third = await docxInput('third.docx', [manualParagraph])
    const invalid = { ...first.input, fileName: 'invalid.docx', contentBase64: Buffer.from('not a DOCX archive').toString('base64') }
    const result = await acquire([first.input, invalid, third.input])
    expect(result.itemOutcomes.map(item => [item.inputIndex, item.status])).toEqual([[0, 'SUCCEEDED'], [1, 'FAILED'], [2, 'SUCCEEDED']])
    expect(result.sourceRegistry).toHaveLength(2)
    expect(result.sourceRegistry.map(row => row.sourceCapture.captureReceipt.inputIndex)).toEqual([0, 2])
    expect(result.sourceRegistry.map(row => row.contentHash)).toEqual([sourceEvidenceHash(first.buffer), sourceEvidenceHash(third.buffer)])
    expect(result.evidenceObjects.every(row => result.sourceRegistry.some(source => source.sourceId === row.sourceId))).toBe(true)
    expect(result.itemOutcomes[1]).not.toHaveProperty('sourceCapture')
  })

  test('fails blank DOCX extraction without a source, capture or evidence record', async () => {
    const document = await docxInput('blank.docx', ['   '])
    const result = await acquire([document.input])
    expect(result.itemOutcomes[0].status).toBe('FAILED')
    expect(result.sources).toEqual([])
    expect(result.sourceRegistry).toEqual([])
    expect(result.evidenceObjects).toEqual([])
  })
})

describe('Source-neutral exact TXT capture through the actual document producer', () => {
  test('keeps original bytes, normalized text and exact quotation separate from displayed normalization', async () => {
    const input = 'MARKET POSITION  The fictional business supplies workflow monitoring to a bounded pilot in Ireland.\r\nThe pilot reviewer has not approved the trial.'
    const result = await acquire([text('qualified.txt', input)])
    const source = result.sourceRegistry[0], capture = source.sourceCapture
    const captured = input.replace(/\r\n/g, '\n').replace(/[^\S\n]+/g, ' ').trim()
    expect(capture.originalContentHash).toBe(sourceEvidenceHash(Buffer.from(input)))
    expect(capture.captureTextHash).toBe(sourceEvidenceHash(captured))
    expect(capture.captureTextHash).not.toBe(capture.originalContentHash)
    expect(capture.captureReceipt).toEqual({ contractVersion: 'source-capture-receipt.v1', operation: 'DOCUMENT_TEXT_CAPTURE',
      status: 'SUCCEEDED', runId: null, attemptId: null, inputIndex: 0 })
    const evidence = result.evidenceObjects.find(row => row.evidenceSupport)
    expect(evidence).toBeDefined()
    const support = evidence.evidenceSupport
    expect(captured.slice(support.start, support.end)).toBe(support.exactExcerpt)
    expect(support.exactExcerpt).not.toBe(evidence.extractedFact)
    const normalized = normalizeDiscoveryEvidenceObjects({ evidenceObjects: result.evidenceObjects, sources: result.sources })
    const registry = buildDiscoverySourceRegistry({ sourceRegistry: result.sourceRegistry, evidenceObjects: normalized })
    expect(normalized.find(row => row.evidenceObjectId === evidence.evidenceObjectId).evidenceSupport).toEqual(support)
    expect(registry[0].sourceCapture).toEqual(capture)
    const fallback = buildDiscoverySourceRegistry({ sources: result.sources, evidenceObjects: normalized })
    expect(fallback[0].sourceCapture).toEqual(capture)
    expect(fallback[0].contentHash).toBe(capture.originalContentHash)
    expect(() => assertSourceEvidenceMetadataPairs({ sources: registry, evidenceObjects: normalized })).not.toThrow()
    expect(JSON.stringify(capture)).not.toMatch(/textContent|contentBase64|MARKET POSITION/)
  })
  test('does not guess one location for repeated exact text, and nonbatch helper metadata stays absent', async () => {
    const sentence = 'The fictional business supplies workflow monitoring to a bounded pilot in Ireland.'
    const captured = sentence + '\n' + sentence, bytes = Buffer.from(captured)
    saveFormatProof('repeat-single-newline', bytes, true)
    const result = await acquire([text('repeat.txt', captured)])
    saveFormatProof('repeat-single-newline-off', result)
    const retained = await ingestUploadedDocumentDiscoveryEvidence({ documentSources: [{ fileName: 'repeat.txt', mimeType: 'text/plain', contentBase64: bytes.toString('base64') }],
      batchOutcomes: true, retainOriginalBytes: true, acquisitionIdentity: { runId: randomUUID(), attemptId: randomUUID() },
      acquisitionProfile: 'STANDARD', capturedAt: stamp })
    saveFormatProof('repeat-single-newline-on', retained)
    const display = batch => batch.evidenceObjects.map(row => ({ id: row.evidenceObjectId, text: row.extractedFact }))
    expect(display(retained)).toEqual(display(result))
    expect(result.evidenceObjects.length).toBeGreaterThan(0)
    const single = result.evidenceObjects.filter(row => row.extractedFact.split(sentence).length === 2)
    expect(single).toHaveLength(1)
    expect(single.every(row => !Object.hasOwn(row, 'evidenceSupport'))).toBe(true)
    const combined = result.evidenceObjects.filter(row => row.extractedFact.split(sentence).length === 3)
    expect(combined).toHaveLength(1)
    const support = validateEvidenceSupport(combined[0].evidenceSupport, { sourceCapture: result.sources[0].sourceCapture })
    expect(support.exactExcerpt).toBe(captured)
    expect(support.start).toBe(0); expect(support.end).toBe(captured.length)
    expect(result.evidenceObjects.every(row => row.evidenceSupport?.exactExcerpt !== sentence)).toBe(true)
    const legacy = await acquire([text('single.txt', sentence)], false)
    expect(legacy.sources.every(row => !Object.hasOwn(row, 'sourceCapture'))).toBe(true)
    expect(legacy.evidenceObjects.every(row => !Object.hasOwn(row, 'evidenceSupport'))).toBe(true)
  })
  test('ignores forged input envelopes and records a genuine zero-fact capture', async () => {
    const result = await acquire([{ ...text('tiny.txt', 'abc'), sourceCapture: { runId: 'forged' }, evidenceSupport: 'forged' }])
    expect(result.evidenceObjects).toEqual([])
    expect(result.sourceRegistry[0].sourceCapture.textLength).toBe(3)
    expect(result.sourceRegistry[0].sourceCapture.captureReceipt.runId).toBeNull()
  })
  test('rejects malformed hash, offset, private keys, getters and hostile restriction arrays without invoking them', async () => {
    const result = await acquire([valid('exact.txt')]), source = result.sourceRegistry[0]
    const support = result.evidenceObjects.find(row => row.evidenceSupport).evidenceSupport
    const getter = jest.fn()
    for (const mutate of [value => { value.end++ }, value => { value.excerptHash = 'sha256:' + '0'.repeat(64) },
      value => { value.privateToken = 'secret' }, value => { Object.defineProperty(value, 'exactExcerpt', { enumerable: true, get: getter }) },
      value => { Object.setPrototypeOf(value.restrictions, { toJSON: getter }) },
      value => { Object.defineProperty(value.restrictions, '01', { value: 'alias' }) },
      value => { Object.defineProperty(value.restrictions, '0', { value: value.restrictions[0], enumerable: false }) },
      value => { value.restrictions[0] = 'VERIFIED' }, value => { value.start = '0' }, value => { value.exactExcerpt = 'x'.repeat(4097) }]) {
      const changed = JSON.parse(JSON.stringify(support)); mutate(changed)
      expect(() => validateEvidenceSupport(changed)).toThrow(expect.objectContaining({ code: 'SOURCE_EVIDENCE_CONTRACT_INVALID' }))
    }
    expect(getter).not.toHaveBeenCalled()
    expect(() => validateSourceCapture(null)).toThrow()
    expect(() => validateSourceCapture({ ...source.sourceCapture, textLength: '55' })).toThrow()
    expect(() => buildEvidenceSupport({ sourceCapture: source.sourceCapture, captureText: 'tampered', exactSegment: 'tampered' })).toThrow()
    const wrong = JSON.parse(JSON.stringify(source)); wrong.sourceCapture.captureTextHash = 'sha256:' + 'f'.repeat(64)
    expect(() => assertSourceEvidenceMetadataPairs({ sources: [wrong], evidenceObjects: result.evidenceObjects })).toThrow()
  })
})

describe('Existing document engine batch outcomes', () => {
  test('retains valid-failed-valid outputs and original-position identities', async () => {
    const inputs = [valid('first.txt'), { fileName: 'invalid.exe', textContent: 'SECRET INVALID DOCUMENT' }, valid('third.txt')]
    const result = await acquire(inputs)
    const control = await acquire([inputs[0], valid('middle.txt'), inputs[2]], false)
    expect(result.itemOutcomes.map(item => [item.inputIndex, item.status])).toEqual([[0, 'SUCCEEDED'], [1, 'FAILED'], [2, 'SUCCEEDED']])
    expect(result.sources.map(item => item.sourceId)).toEqual([control.sources[0].sourceId, control.sources[2].sourceId])
    expect(result.evidenceObjects.length).toBeGreaterThan(0)
    expect(result.evidenceObjects.map(item => item.sourceId)).toEqual(expect.arrayContaining(result.sources.map(item => item.sourceId)))
    expect(JSON.stringify(result.itemOutcomes)).not.toMatch(/SECRET INVALID|textContent|contentBase64|stack|supplies workflow/)
  })
  test('default section/helper path continues to throw on a bad input', async () => {
    await expect(acquire([valid('first.txt'), { fileName: 'invalid.exe', textContent: 'Invalid' }], false))
      .rejects.toThrow('Uploaded document must be PDF, PPTX, DOCX, or TXT.')
  })
  test('nonempty successfully extracted text with zero eligible facts is not failure', async () => {
    const result = await acquire([text('short.txt', 'abc')])
    expect(result.evidenceObjects).toEqual([])
    expect(result.sources).toHaveLength(1)
    expect(result.sourceRegistry[0]).toMatchObject({ documentStatus: 'PROCESSED', evidenceProduced: 0 })
    expect(result.itemOutcomes[0]).toMatchObject({ status: 'SUCCEEDED', evidenceObjectCount: 0, evidenceObjectIds: [], documentHash: expect.stringMatching(/^sha256:[a-f0-9]{64}$/) })
    await expect(acquire([text('short.txt', 'abc')], false)).rejects.toThrow('did not produce reviewable evidence')
  })
  test('blank extraction remains failed and does not create a processed source', async () => {
    const result = await acquire([{ fileName: 'blank.txt', mimeType: 'text/plain', contentBase64: Buffer.from('   \n\t').toString('base64') }])
    expect(result.sources).toEqual([])
    expect(result.itemOutcomes).toEqual([{ inputIndex: 0, status: 'FAILED', reason: 'DOCUMENT_EXTRACTION_FAILED', message: 'Document extraction failed. Choose a supported readable file and retry.' }])
  })
  test('all failed inputs have safe exact outcomes with no fabricated source or evidence', async () => {
    const result = await acquire([{ fileName: 'a.exe', textContent: 'Private text' }, { fileName: 'b.exe', textContent: 'Other private text' }])
    expect(result.sources).toEqual([])
    expect(result.evidenceObjects).toEqual([])
    expect(result.itemOutcomes.map(item => item.inputIndex)).toEqual([0, 1])
    expect(result.itemOutcomes.every(item => item.status === 'FAILED')).toBe(true)
    expect(JSON.stringify(result.itemOutcomes)).not.toContain('private text')
  })
  test('opt-in does not silently drop intended inputs beyond the five-document limit', async () => {
    await expect(acquire(Array.from({ length: 6 }, (_, i) => valid(`${i}.txt`)))).rejects.toThrow('at most five inputs')
  })
})


describe('Dev/Test uploaded original capabilities', () => {
  const identity = () => ({ runId: randomUUID(), attemptId: randomUUID() })
  const options = (documentSources, acquisitionIdentity = identity()) => ({ documentSources, acquisitionIdentity,
    batchOutcomes: true, retainOriginalBytes: true, acquisitionProfile: 'STANDARD', capturedAt: stamp })
  const exact = bytes => ({ fileName: 'exact.txt', mimeType: 'text/plain', contentBase64: bytes.toString('base64') })
  test('preserves TXT BOM/CRLF bytes independently of extracted support and returns copies', async () => {
    const bytes = Buffer.concat([Buffer.from([239,187,191]), Buffer.from('The synthetic café supplies workflow monitoring services in Ireland.\r\n  Recorded claim only.\r\n')])
    const ids = identity(), batch = await ingestUploadedDocumentDiscoveryEvidence(options([exact(bytes)], ids))
    const materials = readAcquiredDocumentMaterials(batch); expect(materials).toHaveLength(1)
    const original = readAcquiredDocumentOriginal(materials[0]); expect(original.bytes).toEqual(bytes)
    expect(materials[0].source.sourceCapture.captureReceipt).toMatchObject({ ...ids, inputIndex: 0 })
    expect(materials[0].source.sourceCapture.originalContentHash).toBe(sourceEvidenceHash(bytes))
    original.bytes.fill(0); expect(readAcquiredDocumentOriginal(materials[0]).bytes).toEqual(bytes)
    expect(JSON.stringify(batch)).not.toContain(bytes.toString('base64'))
    expect(batch.evidenceObjects.every(row => row.reviewStatus !== 'ACCEPTED')).toBe(true)
  })
  test('preserves actual DOCX container bytes rather than extracted text', async () => {
    const doc = await docxInput('exact.docx', [manualParagraph]), batch = await ingestUploadedDocumentDiscoveryEvidence(options([doc.input]))
    const material = readAcquiredDocumentMaterials(batch)[0], original = readAcquiredDocumentOriginal(material)
    expect(original.bytes).toEqual(doc.buffer)
    expect(sourceEvidenceHash(original.bytes)).not.toBe(material.source.sourceCapture.captureTextHash)
    expect(material.source.sourceCapture.extractionMethod).toBe('DOCX_XML_TEXT')
  })
  test('does not renumber after failed input and distinguishes duplicate filenames with different bytes', async () => {
    const batch = await ingestUploadedDocumentDiscoveryEvidence(options([{ fileName: 'bad.pdf', contentBase64: 'YQ==' },
      exact(Buffer.from('The first synthetic company supplies monitoring services.')), exact(Buffer.from('The second synthetic company supplies consultancy services.'))]))
    expect(batch.itemOutcomes.map(r => [r.inputIndex,r.status])).toEqual([[0,'FAILED'],[1,'SUCCEEDED'],[2,'SUCCEEDED']])
    const materials = readAcquiredDocumentMaterials(batch)
    expect(materials.map(m=>m.source.sourceCapture.captureReceipt.inputIndex)).toEqual([1,2])
    expect(new Set(materials.map(m=>m.source.sourceId)).size).toBe(2)
  })
  test('refuses copied batches, copied handles and mutated materials', async () => {
    const batch = await ingestUploadedDocumentDiscoveryEvidence(options([exact(Buffer.from('The synthetic company supplies monitoring services.'))]))
    const material = readAcquiredDocumentMaterials(batch)[0]
    expect(()=>readAcquiredDocumentMaterials(structuredClone(batch))).toThrow()
    expect(()=>readAcquiredDocumentOriginal(structuredClone(material))).toThrow()
    material.source.label = 'Changed after acquisition'
    expect(()=>readAcquiredDocumentOriginal(material)).toThrow()
    expect(()=>readAcquiredDocumentMaterials(batch)).toThrow()
  })
  test.each([{ runId: randomUUID(), attemptId: null }, { runId: 'invalid', attemptId: randomUUID() },
    { runId: randomUUID(), attemptId: randomUUID(), inputIndex: 0 }])('refuses invalid acquisition identity before processing %#', async ids => {
    await expect(ingestUploadedDocumentDiscoveryEvidence(options([exact(Buffer.from('abc'))], ids))).rejects.toThrow('options are invalid')
  })
  test.each([{ fileName: 'bad.pdf', contentBase64: 'YQ==' }, { fileName: 'bad.pptx', contentBase64: 'YQ==' },
    { fileName: 'trimmed.txt', textContent: '  supplied text  ' }, { fileName: 'dual.txt', textContent: 'abc', contentBase64: 'YWJj' },
    { fileName: 'noncanonical.txt', contentBase64: 'YQ' }])('refuses unsupported or ambiguous retained originals %#', async input => {
    const batch = await ingestUploadedDocumentDiscoveryEvidence(options([input]))
    expect(batch.itemOutcomes[0].status).toBe('FAILED'); expect(readAcquiredDocumentMaterials(batch)).toEqual([])
    expect(batch.sources).toEqual([]); expect(batch.evidenceObjects).toEqual([])
  })
})


describe('Existing FileReader Data URL original wire', () => {
  const bytes = Buffer.from('The synthetic café supplies workflow monitoring services.\r\n')
  const retain = documentSources => ingestUploadedDocumentDiscoveryEvidence({ documentSources, batchOutcomes: true,
    retainOriginalBytes: true, acquisitionIdentity: { runId: randomUUID(), attemptId: randomUUID() },
    acquisitionProfile: 'STANDARD', capturedAt: stamp })
  test.each(['text/plain', 'application/octet-stream', '', 'text/plain;charset=utf-8'])('retains exact TXT bytes for header %s without trusting its type', async header => {
    const batch = await retain([{ fileName: 'wire.txt', mimeType: '', contentBase64: 'data:'+header+';base64,'+bytes.toString('base64') }])
    expect(batch.itemOutcomes[0].status).toBe('SUCCEEDED')
    const material = readAcquiredDocumentMaterials(batch)[0]
    expect(readAcquiredDocumentOriginal(material).bytes).toEqual(bytes)
    expect(material.source.sourceCapture.originalContentHash).toBe(sourceEvidenceHash(bytes))
    expect(material.source.sourceCapture.captureReceipt).toMatchObject({ inputIndex: 0, operation: 'DOCUMENT_TEXT_CAPTURE' })
  })
  test('retains DOCX Data URL bytes with an empty supplied file type', async () => {
    const doc = await docxInput('wire.docx', [manualParagraph])
    const batch = await retain([{ ...doc.input, mimeType: '', contentBase64: 'data:application/octet-stream;base64,'+doc.buffer.toString('base64') }])
    expect(batch.itemOutcomes[0].status).toBe('SUCCEEDED')
    const material = readAcquiredDocumentMaterials(batch)[0]
    expect(readAcquiredDocumentOriginal(material).bytes).toEqual(doc.buffer)
    expect(material.source.sourceCapture.originalContentHash).toBe(sourceEvidenceHash(doc.buffer))
  })
  test.each(['data:text/plain,YQ==', 'data:text/plain;base64,%61', 'data:text/plain;base64,YQ==,extra',
    'data:text/plain;base64,', 'data:text/plain;base64,YQ', 'data:text/plain;base64;base64,YQ==',
    'data:text/plain ;base64,YQ==', 'data:text/plain\t;base64,YQ==', 'data:text/plain\u0000;base64,YQ==', 'data:text/plain;base64,YQ==\n'])('refuses malformed retained wire %#', async contentBase64 => {
    const batch = await retain([{ fileName: 'bad.txt', contentBase64 }])
    expect(batch.itemOutcomes[0].status).toBe('FAILED');expect(batch.sources).toEqual([])
    expect(readAcquiredDocumentMaterials(batch)).toEqual([])
  })
  test('refuses a second text representation even when the file envelope is valid', async () => {
    const batch = await retain([{ fileName: 'dual.txt', textContent: 'other', contentBase64: 'data:text/plain;base64,'+bytes.toString('base64') }])
    expect(batch.itemOutcomes[0].status).toBe('FAILED');expect(readAcquiredDocumentMaterials(batch)).toEqual([])
  })
  test('refuses an otherwise valid envelope with a final newline', async () => {
    const batch = await retain([{ fileName: 'bad.txt', contentBase64: 'data:text/plain;base64,YQ=='+String.fromCharCode(10) }])
    expect(batch.itemOutcomes[0].status).toBe('FAILED');expect(readAcquiredDocumentMaterials(batch)).toEqual([])
  })

})
