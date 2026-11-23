import { test, expect } from '@jest/globals'
import { createHash, randomUUID } from 'node:crypto'
import { ingestUploadedDocumentDiscoveryEvidence, buildDiscoverySourceRegistry } from '../services/discoveryIntelligenceService.js'
import { validateSourceCapture } from '../services/sourceEvidenceContract.js'
import { bindAcquisitionSourceProcessing } from '../services/acquisitionRunService.js'

const make = async (textContent = 'abc') => {
  const hash = createHash('sha256').update(textContent).digest('hex')
  const result = await ingestUploadedDocumentDiscoveryEvidence({ documentSources: [{ fileName: 'short.txt', textContent }],
    acquisitionProfile: 'STANDARD', capturedAt: '2026-10-06T10:00:00.000Z', batchOutcomes: true })
  const context = { runId: randomUUID(), row: { acquisitionProfile: 'STANDARD', inputs: [
    { kind: 'BRIEF', inputIndex: 0, contentHash: 'a'.repeat(64) },
    { kind: 'DOCUMENT', inputIndex: 0, contentHash: hash },
  ] } }
  const pack = { inputComplete: true, evidenceObjects: result.evidenceObjects, sourceRegistry: result.sourceRegistry,
    lineage: { sources: result.sources }, acquisition: { documentAcquisition: { latestAttempt: { items: result.itemOutcomes } } } }
  return { context, pack, hash }
}

test('actual zero-object TXT extraction binds exact Run/input/hash and survives registry normalization', async () => {
  const { context, pack, hash } = await make()
  expect(pack.evidenceObjects).toHaveLength(0)
  bindAcquisitionSourceProcessing(context, pack)
  const receipt = { contractVersion: 'document-processing-receipt.v1', runId: context.runId, inputIndex: 0, contentHash: `sha256:${hash}` }
  expect(pack.sourceRegistry[0]).toMatchObject({ contentHash: `sha256:${hash}`, processingReceipt: receipt })
  expect(buildDiscoverySourceRegistry({ sourceRegistry: pack.sourceRegistry })[0]).toMatchObject({ processingReceipt: receipt })
})

test.each(['duplicate', 'missing', 'kind', 'hash'])('rejects %s registry binding before stamping any source', async mode => {
  const { context, pack } = await make()
  if (mode === 'duplicate') pack.sourceRegistry.push(structuredClone(pack.sourceRegistry[0]))
  if (mode === 'missing') pack.sourceRegistry = []
  if (mode === 'kind') pack.sourceRegistry[0].sourceType = 'WEBSITE'
  if (mode === 'hash') pack.sourceRegistry[0].documentHash = `sha256:${'f'.repeat(64)}`
  expect(() => bindAcquisitionSourceProcessing(context, pack)).toThrow('registry does not match')
  expect(pack.sourceRegistry.every(source => source.processingReceipt === undefined)).toBe(true)
})

test('failed unchanged retry retains the prior recorded success pointer without stamping a new one', async () => {
  const { context, pack } = await make()
  bindAcquisitionSourceProcessing(context, pack)
  const receipt = structuredClone(pack.sourceRegistry[0].processingReceipt)
  const retry = { ...context, runId: randomUUID() }
  pack.acquisition.documentAcquisition.latestAttempt.items = [{ inputIndex: 0, status: 'FAILED', evidenceObjectCount: 0 }]
  bindAcquisitionSourceProcessing(retry, pack)
  expect(pack.sourceRegistry[0].processingReceipt).toEqual(receipt)
})


const makeBound = async () => {
  const bytes = Buffer.from('The synthetic company supplies workflow monitoring services in Ireland.'), runId = randomUUID(), executionAttemptId = randomUUID()
  const result = await ingestUploadedDocumentDiscoveryEvidence({ documentSources: [{ fileName: 'bound.txt', contentBase64: bytes.toString('base64') }],
    acquisitionProfile: 'STANDARD', capturedAt: '2026-11-20T10:00:00.000Z', batchOutcomes: true,
    retainOriginalBytes: true, acquisitionIdentity: { runId, attemptId: executionAttemptId } })
  const context = { runId, executionAttemptId, row: { acquisitionProfile: 'STANDARD', inputs: [
    { kind: 'BRIEF', inputIndex: 0, contentHash: 'a'.repeat(64) },
    { kind: 'DOCUMENT', inputIndex: 0, contentHash: createHash('sha256').update(bytes).digest('hex') }] } }
  const pack = { inputComplete: true, evidenceObjects: result.evidenceObjects, sourceRegistry: result.sourceRegistry,
    lineage: { sources: result.sources }, acquisition: { documentAcquisition: { latestAttempt: { items: result.itemOutcomes } } } }
  return { context, pack }
}
test('prebound document capture verifies actual Run/Attempt without changing support or legacy processing receipt', async () => {
  const { context, pack } = await makeBound(), capture = structuredClone(pack.sourceRegistry[0].sourceCapture), evidence = structuredClone(pack.evidenceObjects)
  bindAcquisitionSourceProcessing(context, pack); const once = structuredClone(pack)
  bindAcquisitionSourceProcessing(context, pack); expect(pack).toEqual(once)
  expect(pack.sourceRegistry[0].sourceCapture).toEqual(capture); expect(pack.evidenceObjects).toEqual(evidence)
  expect(pack.sourceRegistry[0].processingReceipt).toEqual({ contractVersion: 'document-processing-receipt.v1', runId: context.runId,
    inputIndex: 0, contentHash: capture.originalContentHash })
})
test.each(['run','attempt','index','hash','lineage','support'])('refuses prebound document %s mismatch before any stamping', async mode => {
  const { context, pack } = await makeBound()
  if (mode === 'run') context.runId = randomUUID()
  if (mode === 'attempt') context.executionAttemptId = randomUUID()
  if (mode === 'index') pack.sourceRegistry[0].sourceCapture.captureReceipt.inputIndex = 1
  if (mode === 'hash') pack.sourceRegistry[0].sourceCapture.originalContentHash = 'sha256:'+'f'.repeat(64)
  if (mode === 'lineage') pack.lineage.sources[0].sourceCapture.captureReceipt.attemptId = randomUUID()
  if (mode === 'support') pack.evidenceObjects[0].evidenceSupport.originalContentHash = 'sha256:'+'e'.repeat(64)
  const before = structuredClone(pack)
  expect(()=>bindAcquisitionSourceProcessing(context, pack)).toThrow()
  expect(pack).toEqual(before); expect(pack.sourceRegistry[0].processingReceipt).toBeUndefined()
})
test.each(['runId','attemptId'])('rejects mixed null document receipt %s and preserves legacy null pair', async field => {
  const { pack } = await makeBound(), capture = JSON.parse(JSON.stringify(pack.sourceRegistry[0].sourceCapture))
  expect(validateSourceCapture(capture)).toEqual(capture)
  capture.captureReceipt[field] = null
  expect(()=>validateSourceCapture(capture)).toThrow(expect.objectContaining({ code: 'SOURCE_EVIDENCE_CONTRACT_INVALID' }))
  capture.captureReceipt.runId = null; capture.captureReceipt.attemptId = null
  expect(validateSourceCapture(capture).captureReceipt).toMatchObject({ runId: null, attemptId: null })
})
