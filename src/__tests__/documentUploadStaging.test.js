import { afterAll, beforeEach, describe, expect, jest, test } from '@jest/globals'
import { createHash, randomUUID } from 'node:crypto'
import { lstat, mkdir, mkdtemp, readFile, readdir, rm, rmdir, unlink, utimes, writeFile } from 'node:fs/promises'
import * as systemOs from 'node:os'
import path from 'node:path'
import { Readable } from 'node:stream'
import express from 'express'
import request from 'supertest'

// Give only this suite a private spool, with deliberately small limits for boundary tests.
const parent = path.resolve(systemOs.tmpdir())
const sandbox = await mkdtemp(path.join(parent, 'vmf-stage-test-'))
const spoolRoot = path.join(sandbox, 'vmf-document-uploads' + (process.getuid ? '-' + process.getuid() : ''))
jest.unstable_mockModule('node:os', () => ({ ...systemOs, tmpdir: () => sandbox }))
const settings = jest.replaceProperty(process, 'env', {
  ...process.env,
  DOCUMENT_UPLOAD_MAX_FILE_BYTES: '16',
  DOCUMENT_UPLOAD_MAX_PPTX_BYTES: '32',
  DOCUMENT_UPLOAD_MAX_BATCH_BYTES: '40',
})
const {
  documentUploadPolicy, documentUploadScope, readStagedDocument, releaseStagedDocument,
  stageDocument, stagedDocumentDigest, startDocumentUploadMaintenance, withStagedDocuments,
} = await import('../services/documentUploadStagingService.js')
settings.restore()

const runtime = {
  customerId: '507f1f77bcf86cd799439011',
  tenantId: '507f1f77bcf86cd799439012',
  _id: '507f1f77bcf86cd799439013',
}
const actorUserId = '507f1f77bcf86cd799439014'
const otherActorUserId = '507f1f77bcf86cd799439015'
const section = { runtimeInstance: runtime, actorUserId, purpose: 'section', sectionKey: 'objectives' }
const scope = documentUploadScope(section)
const metadata = { fileName: 'fixture.txt', mimeType: 'text/plain' }

function stage(bytes, options = {}) {
  return stageDocument({ input: Readable.from([bytes]), scope, metadata, ...options })
}

function reference({ uploadId, fileName, mimeType, sizeBytes }) {
  return { uploadId, fileName, mimeType, sizeBytes, assetType: 'CUSTOMER_DOCUMENT' }
}

async function stagedFiles() {
  const entries = await readdir(sandbox, { recursive: true, withFileTypes: true })
  return entries.filter(entry => entry.isFile()).map(entry => entry.name)
}

async function removeTestSpool(uploadId) {
  const entries = await readdir(spoolRoot, { recursive: true, withFileTypes: true })
  const file = entries.find(entry => entry.isFile() && entry.name === uploadId)
  expect(file).toBeDefined()
  const directory = path.resolve(file.parentPath)
  expect(path.dirname(directory)).toBe(spoolRoot)
  expect(path.basename(directory).startsWith(`${process.pid}-`)).toBe(true)
  await unlink(path.join(directory, uploadId))
  await rmdir(directory)
  return directory
}

afterAll(async () => {
  if (path.dirname(sandbox) !== parent || !path.basename(sandbox).startsWith('vmf-stage-test-')) {
    throw new Error('Unexpected test directory')
  }
  await rm(sandbox, { recursive: true, force: true })
})

describe('private staged documents', () => {
  test('maintenance reclaims old and rapid-restart spools while preserving a live peer', async () => {
    await mkdir(spoolRoot, { recursive: true, mode: 0o700 })
    const previousBoot = path.join(spoolRoot, process.pid + '-' + randomUUID())
    const rapidRestart = path.join(spoolRoot, process.pid + '-' + randomUUID())
    const currentPeer = path.join(spoolRoot, process.ppid + '-' + randomUUID())
    await mkdir(previousBoot, { mode: 0o700 })
    await mkdir(rapidRestart, { mode: 0o700 })
    await mkdir(currentPeer, { mode: 0o700 })
    const currentFile = path.join(currentPeer, randomUUID())
    await writeFile(path.join(previousBoot, randomUUID()), 'abandoned bytes', { mode: 0o600 })
    const recentFile = path.join(rapidRestart, randomUUID())
    await writeFile(recentFile, 'interrupted before restart', { mode: 0o600 })
    await writeFile(currentFile, 'live peer bytes', { mode: 0o600 })
    const beforeProcessStart = new Date(Date.now() - process.uptime() * 1000 - 60 * 60 * 1000)
    await utimes(previousBoot, beforeProcessStart, beforeProcessStart)
    const nearStart = new Date(Date.now() - process.uptime() * 1000)
    await utimes(rapidRestart, nearStart, nearStart)

    await startDocumentUploadMaintenance()

    await expect(lstat(previousBoot)).rejects.toMatchObject({ code: 'ENOENT' })
    await expect(readFile(recentFile, 'utf8')).resolves.toBe('interrupted before restart')
    const clock = jest.spyOn(Date, 'now').mockReturnValue(Date.now() + 16 * 60 * 1000)
    try {
      await startDocumentUploadMaintenance()
      await expect(lstat(rapidRestart)).rejects.toMatchObject({ code: 'ENOENT' })
    } finally {
      clock.mockRestore()
    }
    await expect(readFile(currentFile, 'utf8')).resolves.toBe('live peer bytes')
  })

  test('derives length and digest across chunks, reads the exact bytes while claimed, and deletes the file', async () => {
    const bytes = Buffer.from('a normal fixture')
    const input = Readable.from([bytes.subarray(0, 3), bytes.subarray(3)])
    const receipt = await stageDocument({ scope, metadata, input, contentLength: bytes.length })
    const digest = createHash('sha256').update(bytes).digest('hex')
    expect(receipt).toEqual({ ...metadata, uploadId: expect.any(String), sizeBytes: bytes.length, sha256: digest })
    expect(await stagedFiles()).toContain(receipt.uploadId)

    const doc = reference(receipt)
    expect(await readStagedDocument(doc)).toBeUndefined()
    const result = await withStagedDocuments({ documents: [doc], scope }, async ([claimed]) => {
      expect(stagedDocumentDigest(claimed)).toBe(digest)
      expect(await readStagedDocument(claimed)).toEqual(bytes)
      return 'processed'
    })
    expect(result).toBe('processed')
    expect(await stagedFiles()).not.toContain(receipt.uploadId)
    await expect(withStagedDocuments({ documents: [doc], scope }, jest.fn())).rejects.toMatchObject({ status: 409 })
  })

  test('requires the same actor, customer, tenant, runtime, purpose and section for consumption', async () => {
    const doc = reference(await stage(Buffer.from('scope')))
    const denied = jest.fn()
    const others = [
      { ...section, actorUserId: 'other-user' },
      { ...section, runtimeInstance: { ...runtime, customerId: 'other-customer' } },
      { ...section, runtimeInstance: { ...runtime, tenantId: 'other-tenant' } },
      { ...section, runtimeInstance: { ...runtime, _id: 'other-runtime' } },
      { ...section, purpose: 'context', sectionKey: undefined },
      { ...section, sectionKey: 'other-section' },
    ]
    for (const other of others) {
      await expect(withStagedDocuments({ documents: [doc], scope: documentUploadScope(other) }, denied))
        .rejects.toMatchObject({ status: 409 })
    }
    expect(denied).not.toHaveBeenCalled()
    await withStagedDocuments({ documents: [doc], scope }, async ([claimed]) => {
      expect(await readStagedDocument(claimed)).toEqual(Buffer.from('scope'))
    })
  })

  test('rejects a conflicting media type and accepts an ordinary file with a generic browser media type', async () => {
    const before = await stagedFiles()
    await expect(stage(Buffer.from('text'), { metadata: { ...metadata, mimeType: 'application/pdf' } }))
      .rejects.toMatchObject({ status: 415, code: 'VALIDATION_FAILED' })
    expect(await stagedFiles()).toEqual(before)
    const receipt = await stage(Buffer.from('text'), { metadata: { ...metadata, mimeType: 'application/octet-stream' } })
    await withStagedDocuments({ documents: [reference(receipt)], scope }, async ([claimed]) => {
      expect(await readStagedDocument(claimed)).toEqual(Buffer.from('text'))
    })
  })

  test('uses a recognized MIME for an extensionless document while rejecting ambiguous or unsupported types', async () => {
    const bytes = Buffer.from('%PDF-1.4\n%%EOF')
    const nameOnly = { fileName: 'Brief' }
    for (const mimeType of ['', 'application/octet-stream', 'application/unknown']) {
      await expect(stage(bytes, { metadata: { ...nameOnly, mimeType } })).rejects.toMatchObject({ status: 415 })
    }
    const receipt = await stage(bytes, { metadata: { ...nameOnly, mimeType: 'application/pdf' } })
    expect(receipt).toMatchObject({ ...nameOnly, mimeType: 'application/pdf', sizeBytes: bytes.length })
    await withStagedDocuments({ documents: [reference(receipt)], scope }, async ([doc]) => {
      expect(await readStagedDocument(doc)).toEqual(bytes)
    })
  })

  test('rejects altered, mixed and duplicate descriptors before processing the authentic batch', async () => {
    const doc = reference(await stage(Buffer.from('proof')))
    const operation = jest.fn()
    for (const documents of [[{ ...doc, sizeBytes: doc.sizeBytes + 1 }], [doc, doc], [{ ...doc, sha256: 'client-owned' }]]) {
      await expect(withStagedDocuments({ documents, scope }, operation)).rejects.toMatchObject({ status: 409 })
    }
    await expect(withStagedDocuments({ documents: [doc, metadata], scope }, operation))
      .rejects.toMatchObject({ status: 422 })
    expect(operation).not.toHaveBeenCalled()
    await withStagedDocuments({ documents: [doc], scope }, operation)
    expect(operation).toHaveBeenCalledTimes(1)
  })

  test('replaying the same request key retains the digest for receipt matching without rereading bytes', async () => {
    const receipt = await stage(Buffer.from('receipt'))
    const documents = [reference(receipt)]
    const requestKey = randomUUID()
    await withStagedDocuments({ documents, scope, requestKey }, async ([doc]) => {
      expect(await readStagedDocument(doc)).toEqual(Buffer.from('receipt'))
    })
    expect(await stagedFiles()).not.toContain(receipt.uploadId)
    await withStagedDocuments({ documents, scope, requestKey }, async ([doc]) => {
      expect(stagedDocumentDigest(doc)).toBe(receipt.sha256)
      await expect(readStagedDocument(doc)).rejects.toMatchObject({ status: 409 })
    })
    await expect(withStagedDocuments({ documents, scope, requestKey: randomUUID() }, jest.fn()))
      .rejects.toMatchObject({ status: 409 })
  })

  test('an active consumer keeps its bytes while a second claim of the same reference is refused', async () => {
    const bytes = Buffer.from('held')
    const receipt = await stage(bytes)
    const documents = [reference(receipt)]
    const started = Promise.withResolvers()
    const release = Promise.withResolvers()
    const first = withStagedDocuments({ documents, scope }, async ([doc]) => {
      started.resolve()
      await release.promise
      return readStagedDocument(doc)
    })
    try {
      await started.promise
      const second = jest.fn()
      await expect(withStagedDocuments({ documents, scope }, second)).rejects.toMatchObject({ status: 409 })
      expect(second).not.toHaveBeenCalled()
      expect(await stagedFiles()).toContain(receipt.uploadId)
    } finally {
      release.resolve()
      await expect(first).resolves.toEqual(bytes)
    }
    expect(await stagedFiles()).not.toContain(receipt.uploadId)
  })

  test('cleans incomplete, oversized and interrupted streams without publishing a reference', async () => {
    const before = await stagedFiles()
    await expect(stage(Buffer.from('x'), { contentLength: 17 })).rejects.toMatchObject({ status: 413 })
    await expect(stage(Buffer.alloc(17))).rejects.toMatchObject({ status: 413 })
    await expect(stage(Buffer.from('x'), { contentLength: 2 })).rejects.toMatchObject({ status: 422 })
    const interrupted = Readable.from((async function* () {
      yield Buffer.from('partial')
      throw new Error('interrupted unit-test stream')
    })())
    await expect(stageDocument({ scope, metadata, input: interrupted })).rejects.toMatchObject({ status: 400, code: 'BAD_REQUEST' })
    expect(await stagedFiles()).toEqual(before)
  })

  test('enforces the reservation across files and releases it when processing fails', async () => {
    const docs = []
    for (let index = 0; index < 4; index++) docs.push(reference(await stage(Buffer.alloc(10), { contentLength: 10 })))
    await expect(stage(Buffer.from('x'), { contentLength: 1 })).rejects.toMatchObject({ status: 429 })
    await expect(withStagedDocuments({ documents: docs, scope, requestKey: randomUUID() }, async () => {
      throw new Error('processor failed')
    })).rejects.toThrow('processor failed')
    const remaining = await stagedFiles()
    for (const doc of docs) expect(remaining).not.toContain(doc.uploadId)
    const next = reference(await stage(Buffer.alloc(1)))
    await withStagedDocuments({ documents: [next], scope }, jest.fn())
  })

  test('recreates its missing process directory, refuses old references, and reads a fresh upload', async () => {
    const old = reference(await stage(Buffer.from('old receipt')))
    await removeTestSpool(old.uploadId)
    const bytes = Buffer.from('new receipt')
    const fresh = reference(await stage(bytes))
    const operation = jest.fn()
    await expect(withStagedDocuments({ documents: [old], scope }, operation)).rejects.toMatchObject({ status: 409 })
    expect(operation).not.toHaveBeenCalled()
    await withStagedDocuments({ documents: [fresh], scope }, async ([doc]) => {
      expect(await readStagedDocument(doc)).toEqual(bytes)
    })
  })

  test('completed receipts cannot consume active upload capacity', async () => {
    // Fill the real 256-entry receipt cache with one-byte, sequential transfers.
    let last
    for (let index = 0; index < 256; index++) {
      const doc = reference(await stage(Buffer.from('x')))
      const requestKey = randomUUID()
      await withStagedDocuments({ documents: [doc], scope, requestKey }, async () => {})
      last = { doc, requestKey }
    }
    const fresh = reference(await stage(Buffer.from('y')))
    await withStagedDocuments({ documents: [last.doc], scope, requestKey: last.requestKey }, async ([replayed]) => {
      expect(stagedDocumentDigest(replayed)).toBe(createHash('sha256').update('x').digest('hex'))
    })
    await withStagedDocuments({ documents: [fresh], scope }, async ([claimed]) => {
      expect(await readStagedDocument(claimed)).toEqual(Buffer.from('y'))
    })
  })

  test('refuses a reference past its time-to-live', async () => {
    const documents = [reference(await stage(Buffer.from('expires')))]
    const clock = jest.spyOn(Date, 'now').mockReturnValue(Date.now() + 24 * 60 * 60 * 1000)
    try {
      await expect(withStagedDocuments({ documents, scope }, jest.fn())).rejects.toMatchObject({ status: 409 })
    } finally {
      clock.mockRestore()
      await releaseStagedDocument({ scope, uploadId: documents[0].uploadId })
    }
  })
})

const runtimeMutation = await import('../services/runtimeStateMutationService.js')
const authorize = jest.fn()
jest.unstable_mockModule('../services/runtimeStateMutationService.js', () => ({ ...runtimeMutation, authorizeDocumentUpload: authorize }))
const tokenModule = await import('../services/tokenService.js')
jest.unstable_mockModule('../services/tokenService.js', () => ({ ...tokenModule, default: {
  isTokenBlacklisted: async () => false,
  verifyAccessToken: token => ({ userId: token === 'other-user' ? otherActorUserId : actorUserId }),
} }))
jest.unstable_mockModule('../middleware/loadScopes.js', () => ({ default: (req, _res, next) => {
  req.scopes = { customer: { _id: runtime.customerId }, tenant: { _id: runtime.tenantId, customerId: runtime.customerId } }
  next()
} }))
const runtimeControllers = await import('../controllers/runtimeInstance.controller.js')
const commandHandler = jest.fn((_req, res) => res.sendStatus(204))
jest.unstable_mockModule('../controllers/runtimeInstance.controller.js', () => ({
  ...runtimeControllers,
  updateRuntimeDiscoveryInputs: commandHandler,
  updateRuntimeSectionEvidence: commandHandler,
  executeRuntimeAction: commandHandler,
}))
const { default: router } = await import('../routes/runtimeInstances.routes.js')
const { default: errorHandler } = await import('../middleware/errorHandler.js')
const app = express()
app.use((req, _res, next) => {
  req.requestId = 'staging-test'
  req.context = {}
  req.log = { error: jest.fn() }
  next()
})
app.use('/runtime', router)
app.use(errorHandler)
const base = `/runtime/${runtime._id}`
const query = { customerId: runtime.customerId, tenantId: runtime.tenantId }
const target = { ...query, purpose: 'section', sectionKey: section.sectionKey }
const post = (uploadTarget = target) => request(app).post(`${base}/document-uploads`).query(uploadTarget)
  .set('X-Document-Metadata', encodeURIComponent(JSON.stringify(metadata))).type('application/octet-stream')
const discard = (uploadId, uploadTarget = target, runtimeId = runtime._id) =>
  request(app).delete(`/runtime/${runtimeId}/document-uploads/${uploadId}`).query(uploadTarget)

describe('mounted document upload routes', () => {
  beforeEach(() => {
    commandHandler.mockClear()
    authorize.mockReset().mockImplementation(async ({ actorUserId, customerId, tenantId, runtimeInstanceId, purpose, sectionKey }) =>
      documentUploadScope({ actorUserId, runtimeInstance: { customerId, tenantId, _id: runtimeInstanceId }, purpose, sectionKey }))
  })

  test('requires authentication for policy, binary intake and cancellation before loading upload authority', async () => {
    const requests = [() => request(app).get(`${base}/document-upload-policy`).query(query), () => post().send(Buffer.from('x')), () => discard(randomUUID())]
    for (const send of requests) {
      const response = await send()
      expect(response.status).toBe(401)
      expect(response.body.error.code).toBe('UNAUTHENTICATED')
    }
    expect(authorize).not.toHaveBeenCalled()
  })

  test('refuses a denied write scope before storing any bytes', async () => {
    const before = await stagedFiles()
    authorize.mockRejectedValueOnce(Object.assign(new Error('Forbidden'), { status: 403, code: 'FORBIDDEN' }))
    const result = await post().set('Authorization', 'Bearer test').send(Buffer.from('x'))
    expect(result.status).toBe(403)
    expect(result.body.error.code).toBe('FORBIDDEN')
    expect(await stagedFiles()).toEqual(before)
  })

  test('supplies the effective policy and stages authenticated octet-stream bytes for the section', async () => {
    const policy = await request(app).get(`${base}/document-upload-policy`).query(query).set('Authorization', 'Bearer test')
    expect(policy.status).toBe(200)
    expect(policy.body.data).toEqual(documentUploadPolicy)
    expect(policy.body.data.mediaTypes).toMatchObject({ txt: ['text/plain'], pdf: ['application/pdf'],
      pptx: ['application/vnd.openxmlformats-officedocument.presentationml.presentation'] })
    const bytes = Buffer.from('section upload')
    const staged = await post().set('Authorization', 'Bearer test').send(bytes)
    expect(staged.status).toBe(201)
    expect(staged.body.data).toMatchObject({ ...metadata, sizeBytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') })
    const expectedSectionId = 'section_document_' + createHash('sha256').update(staged.body.data.uploadId).digest('hex').slice(0, 16)
    expect(staged.body.data.sectionDocumentId).toBe(expectedSectionId)
    expect(authorize).toHaveBeenCalledWith(expect.objectContaining({ ...query, actorUserId, runtimeInstanceId: runtime._id, purpose: 'section', sectionKey: section.sectionKey }))
    await withStagedDocuments({ documents: [reference(staged.body.data)], scope }, async ([doc]) => {
      expect(await readStagedDocument(doc)).toEqual(bytes)
    })
  })

  test('the owner can cancel a partial selection twice and release its staged file', async () => {
    const staged = await post().set('Authorization', 'Bearer test').send(Buffer.from('first file'))
    expect(staged.status).toBe(201)
    const { uploadId } = staged.body.data
    const rejected = await post().set('Authorization', 'Bearer test').send(Buffer.alloc(17))
    expect(rejected.status).toBe(413)
    expect(await stagedFiles()).toContain(uploadId)
    for (let attempt = 0; attempt < 2; attempt++) {
      const cancelled = await discard(uploadId).set('Authorization', 'Bearer test')
      expect(cancelled.status).toBe(204)
      expect(cancelled.text).toBe('')
      expect(await stagedFiles()).not.toContain(uploadId)
    }
    const operation = jest.fn()
    await expect(withStagedDocuments({ documents: [reference(staged.body.data)], scope }, operation)).rejects.toMatchObject({ status: 409 })
    expect(operation).not.toHaveBeenCalled()
  })

  test('a cancellation from another upload scope leaves the owner’s bytes readable', async () => {
    const bytes = Buffer.from('owned bytes')
    const doc = reference(await stage(bytes))
    const otherId = '507f1f77bcf86cd799439099'
    const attempts = [
      { token: 'other-user' },
      { uploadTarget: { ...target, customerId: otherId } },
      { uploadTarget: { ...target, tenantId: otherId } },
      { runtimeId: otherId },
      { uploadTarget: { ...target, sectionKey: 'other-section' } },
      { uploadTarget: { ...query, purpose: 'context' } },
    ]
    for (const { token = 'test', uploadTarget = target, runtimeId = runtime._id } of attempts) {
      const response = await discard(doc.uploadId, uploadTarget, runtimeId).set('Authorization', `Bearer ${token}`)
      expect(response.status).toBe(204)
      expect(response.text).toBe('')
    }
    await withStagedDocuments({ documents: [doc], scope }, async ([claimed]) => {
      expect(await readStagedDocument(claimed)).toEqual(bytes)
    })
  })

  test('cancellation during a live claim preserves the bytes and subsequent receipt replay', async () => {
    const bytes = Buffer.from('in use')
    const doc = reference(await stage(bytes))
    const batch = { documents: [doc], scope, requestKey: randomUUID() }
    await withStagedDocuments(batch, async ([claimed]) => {
      expect((await discard(doc.uploadId).set('Authorization', 'Bearer test')).status).toBe(204)
      expect(await readStagedDocument(claimed)).toEqual(bytes)
    })
    expect(await stagedFiles()).not.toContain(doc.uploadId)
    expect((await discard(doc.uploadId).set('Authorization', 'Bearer test')).status).toBe(204)
    await withStagedDocuments(batch, async ([replayed]) => {
      expect(stagedDocumentDigest(replayed)).toBe(createHash('sha256').update(bytes).digest('hex'))
    })
  })

  test('an unavailable spool returns a retryable response without disclosing the filesystem path', async () => {
    const old = await stage(Buffer.from('old'))
    const directory = await removeTestSpool(old.uploadId)
    // A regular file in place of our own empty spool simulates a local storage failure.
    await writeFile(directory, 'fixture', { flag: 'wx', mode: 0o600 })
    try {
      const response = await post().set('Authorization', 'Bearer test').send(Buffer.from('retry'))
      expect(response.status).toBe(503)
      expect(response.body.error).toEqual({ code: 'DOCUMENT_UPLOAD_STORAGE_UNAVAILABLE', message: expect.any(String), requestId: 'staging-test' })
      const publicError = JSON.stringify(response.body.error).toLowerCase()
      expect(publicError).not.toContain(path.basename(sandbox).toLowerCase())
      expect(publicError).not.toContain(path.basename(directory).toLowerCase())
      expect(publicError).not.toContain('enotdir')
    } finally {
      await unlink(directory)
    }
    const recovered = await post().set('Authorization', 'Bearer test').send(Buffer.from('retry'))
    expect(recovered.status).toBe(201)
    expect((await discard(recovered.body.data.uploadId).set('Authorization', 'Bearer test')).status).toBe(204)
  })

  test('returns typed errors for unsupported media and over-limit binary without leaking a staged file', async () => {
    const before = await stagedFiles()
    const media = await post().set('Authorization', 'Bearer test').type('text/plain').send('document')
    expect(media.status).toBe(415)
    expect(media.body.error.code).toBe('VALIDATION_FAILED')
    const size = await post().set('Authorization', 'Bearer test').send(Buffer.alloc(17))
    expect(size.status).toBe(413)
    expect(size.body.error.code).toBe('PAYLOAD_TOO_LARGE')
    expect(await stagedFiles()).toEqual(before)
  })

  test('binary uploads and section commands use independent rate-limit counters', async () => {
    const { default: env } = await import('../config/env.js')
    // Exercise the development middleware against its process-local MemoryStore.
    const environment = jest.replaceProperty(env, 'nodeEnv', 'development')
    const docs = []
    try {
      for (let index = 0; index < 2; index++) {
        const upload = await post().set('Authorization', 'Bearer test').send(Buffer.from('x'))
        expect(upload.status).toBe(201)
        docs.push(reference(upload.body.data))
        expect(upload.headers.ratelimit).toContain(`limit=50, remaining=${49 - index},`)

        const command = await request(app).patch(`${base}/section-evidence`).set('Authorization', 'Bearer test')
          .send({ sectionKey: section.sectionKey, expectedUpdatedAt: '2026-01-01T00:00:00Z', documentSources: [docs[index]] })
        expect(command.status).toBe(204)
        expect(command.headers.ratelimit).toContain(`limit=10, remaining=${9 - index},`)
      }
      expect(commandHandler).toHaveBeenCalledTimes(2)
    } finally {
      environment.restore()
      for (const doc of docs) await discard(doc.uploadId).set('Authorization', 'Bearer test')
    }
  })

  test.each([
    ['patch', 'discovery-inputs'],
    ['patch', 'section-evidence'],
    ['post', 'actions/BUILD_EVIDENCE_PACK'],
  ])('enforces the 4 MiB JSON boundary before a %s %s mutation', async (method, route) => {
    // Valid JSON with an invalid command shape reaches schema validation at the exact limit.
    const atLimit = JSON.stringify(['local parser fixture']).padEnd(4 * 1024 * 1024, ' ')
    const send = body => request(app)[method](`${base}/${route}`)
      .set('Authorization', 'Bearer test').type('application/json').send(body)
    const bounded = await send(atLimit)
    expect(bounded.status).toBe(422)
    const refused = await send(atLimit + ' ')
    expect(refused.status).toBe(413)
    expect(refused.body.error).toMatchObject({ code: 'PAYLOAD_TOO_LARGE', requestId: 'staging-test' })
    expect(commandHandler).not.toHaveBeenCalled()
  })

  test('rejects client-supplied server-owned properties before authorization and staging', async () => {
    const before = await stagedFiles()
    const response = await post().set('Authorization', 'Bearer test')
      .set('X-Document-Metadata', encodeURIComponent(JSON.stringify({ ...metadata, sha256: 'unverified' })))
      .send(Buffer.from('x'))
    expect(response.status).toBe(422)
    expect(response.body.error.code).toBe('VALIDATION_FAILED')
    expect(authorize).not.toHaveBeenCalled()
    expect(await stagedFiles()).toEqual(before)
  })
})
