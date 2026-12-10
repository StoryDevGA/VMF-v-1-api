import { createHash, randomUUID } from 'node:crypto'
import { lstat, mkdir, open, opendir, rmdir, unlink } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { documentUploadPolicy, documentUploadFileLimit, uploadFileExtension } from '../config/documentUploadPolicy.js'
export { documentUploadPolicy } from '../config/documentUploadPolicy.js'

const uploadLifetimeMs = 15 * 60 * 1000
const maintenanceIntervalMs = 60_000
const processStartedAt = Date.now() - process.uptime() * 1000
const uuidPattern = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/
const spoolRoot = path.join(tmpdir(), 'vmf-document-uploads' + (process.getuid ? '-' + process.getuid() : ''))
const processSpool = path.join(spoolRoot, process.pid + '-' + randomUUID())
const records = new Map()
const activeDocuments = new WeakMap()
const completedReceipts = new Map()
const maxOutstandingUploads = 256
const maxCompletedReceipts = 256
const maxSimultaneousTransfers = 4
const referenceFields = new Set(['uploadId', 'fileName', 'sizeBytes', 'mimeType', 'assetType'])
let preparingSpool
let maintenanceTimer
let maintenanceRun
let batchInProgress = false
const reject = (status, code, message) => { throw Object.assign(new Error(message), { status, code }) }
const unavailable = () => reject(409, 'CONFLICT', 'This upload is unavailable for this user and revision. Select the file again.')
const storageUnavailable = () => reject(503, 'DOCUMENT_UPLOAD_STORAGE_UNAVAILABLE', 'Temporary document storage is unavailable. Please try again later.')
const tooLarge = () => reject(413, 'PAYLOAD_TOO_LARGE', 'The document exceeds the current upload size limit.')

function assertPrivateDirectory(stat) {
  if (!stat.isDirectory() || (process.getuid && (stat.uid !== process.getuid() || (stat.mode & 0o077)))) {
    throw new Error('Document spool is not private')
  }
}
async function prepareDirectory() {
  await mkdir(spoolRoot, { recursive: true, mode: 0o700 })
  assertPrivateDirectory(await lstat(spoolRoot))
  const created = await mkdir(processSpool, { recursive: true, mode: 0o700 })
  assertPrivateDirectory(await lstat(processSpool))
  if (created) {
    // A temporary-directory cleanup can remove the old spool while the API is running.
    for (const record of records.values()) {
      if (record.state === 'ready' || record.state === 'deleting') records.delete(record.uploadId)
    }
  }
}

async function reclaimAbandonedDirectories() {
  let parentStat
  try { parentStat = await lstat(spoolRoot) } catch (error) {
    if (error.code === 'ENOENT') return
    throw error
  }
  assertPrivateDirectory(parentStat)
  for await (const entry of await opendir(spoolRoot)) {
    const separator = entry.name.indexOf('-')
    const pid = Number(entry.name.slice(0, separator))
    if (!entry.isDirectory() || !Number.isSafeInteger(pid) || pid <= 0 || String(pid) !== entry.name.slice(0, separator)
        || !uuidPattern.test(entry.name.slice(separator + 1))) continue
    const abandoned = path.join(spoolRoot, entry.name)
    if (abandoned === processSpool) continue
    try {
      const stat = await lstat(abandoned)
      assertPrivateDirectory(stat)
      // A fast restart can reuse the same PID within the filesystem's clock tolerance.
      // The current spool was excluded above. Give ambiguous same-PID spools one upload lifetime.
      const previousBoot = pid === process.pid && (stat.mtimeMs < processStartedAt - 2000
        || Date.now() - stat.mtimeMs >= uploadLifetimeMs)
      // Elapsed time alone cannot distinguish a suspended peer from a dead one.
      if (!previousBoot) {
        try { process.kill(pid, 0); continue } catch (error) { if (error.code !== 'ESRCH') continue }
      }
      for await (const file of await opendir(abandoned)) {
        if (file.isFile() && uuidPattern.test(file.name)) await unlink(path.join(abandoned, file.name))
      }
      await rmdir(abandoned)
    } catch (error) {
      // Simultaneous service starts may both observe the same orphan.
      if (!['ENOENT', 'ENOTEMPTY'].includes(error.code)) throw error
    }
  }
}

export function documentUploadScope({ runtimeInstance, actorUserId, purpose, sectionKey }) {
  const ids = [actorUserId, runtimeInstance.customerId, runtimeInstance.tenantId, runtimeInstance._id]
  if (ids.some(id => !id) || !['section', 'context'].includes(purpose) || (purpose === 'section' && !sectionKey)) unavailable()
  return JSON.stringify([...ids.map(String), purpose, sectionKey || ''])
}

async function dispose(record, keepReceipt = false) {
  // Continue to account for a file until the OS confirms it is gone.
  record.state = 'removing'
  try {
    await unlink(record.path)
  } catch (error) {
    if (error.code !== 'ENOENT') {
      record.state = 'deleting'
      record.keepReceipt = keepReceipt
      return
    }
  }
  record.reserved = 0
  records.delete(record.uploadId)
  if (keepReceipt) {
    record.state = 'consumed'
    record.expires = Date.now() + uploadLifetimeMs
    if (completedReceipts.size >= maxCompletedReceipts) completedReceipts.delete(completedReceipts.keys().next().value)
    completedReceipts.set(record.uploadId, record)
  }
}

async function sweep() {
  for (const record of records.values()) {
    if (record.state === 'deleting' || (record.state === 'ready' && record.expires <= Date.now())) await dispose(record, record.keepReceipt)
  }
  for (const record of completedReceipts.values()) {
    if (record.expires <= Date.now()) completedReceipts.delete(record.uploadId)
  }
}
export function startDocumentUploadMaintenance(onError = () => {}) {
  const run = () => {
    maintenanceRun ??= (async () => {
      await sweep()
      await reclaimAbandonedDirectories()
    })().finally(() => { maintenanceRun = undefined })
    return maintenanceRun
  }
  maintenanceTimer ??= setInterval(() => { run().catch(onError) }, maintenanceIntervalMs).unref()
  return run()
}

export async function stageDocument({ input, scope, metadata, contentLength }) {
  const { fileName, mimeType } = metadata || {}
  if (typeof scope !== 'string' || !scope || typeof fileName !== 'string' || !fileName.trim()
      || fileName !== fileName.trim() || fileName.length > 255 || /[\\/\p{Cc}]/u.test(fileName)
      || typeof mimeType !== 'string' || mimeType !== mimeType.trim() || mimeType.length > 120 || /[^\x20-\x7e]/.test(mimeType)) {
    reject(422, 'VALIDATION_FAILED', 'Invalid document metadata.')
  }
  const extension = uploadFileExtension(fileName, mimeType)
  if (!extension) reject(415, 'VALIDATION_FAILED', 'Unsupported or mismatched document type.')
  const limit = documentUploadFileLimit(extension === 'pptx')
  const declared = contentLength === undefined ? undefined : Number(contentLength)
  if (declared !== undefined && (!Number.isSafeInteger(declared) || declared < 1)) reject(422, 'VALIDATION_FAILED', 'Invalid document length.')
  if (declared > limit) tooLarge()
  const reserved = declared ?? limit
  await (preparingSpool ??= prepareDirectory().catch(storageUnavailable).finally(() => { preparingSpool = undefined }))
  const current = [...records.values()]
  const sameScope = current.filter(row => row.scope === scope && row.reserved)
  if (current.length >= maxOutstandingUploads || current.filter(row => row.state === 'writing').length >= maxSimultaneousTransfers
      || sameScope.length >= documentUploadPolicy.maxFiles
      || sameScope.reduce((sum, row) => sum + row.reserved, reserved) > documentUploadPolicy.maxBatchBytes
      || current.reduce((sum, row) => sum + row.reserved, reserved) > maxSimultaneousTransfers * documentUploadPolicy.maxBatchBytes) {
    reject(429, 'RATE_LIMIT_EXCEEDED', 'Temporary upload capacity is in use. Try again after the outstanding upload expires.')
  }
  const uploadId = randomUUID()
  const record = { uploadId, fileName, mimeType, scope, reserved, path: path.join(processSpool, uploadId), state: 'writing' }
  records.set(uploadId, record)
  const hash = createHash('sha256')
  let sizeBytes = 0
  let file
  let created = false
  const timer = setTimeout(() => input.destroy(new Error('Document upload timed out')), uploadLifetimeMs).unref()
  try {
    file = await open(record.path, 'wx', 0o600)
    created = true
    for await (const chunk of input.iterator({ destroyOnReturn: false })) {
      sizeBytes += chunk.length
      if (sizeBytes > limit || (declared !== undefined && sizeBytes > declared)) tooLarge()
      hash.update(chunk)
      await file.writeFile(chunk)
    }
    if (!sizeBytes || (declared !== undefined && declared !== sizeBytes)) reject(422, 'VALIDATION_FAILED', 'Incomplete document upload.')
    await file.close()
    file = undefined
    const sha256 = hash.digest('hex')
    Object.assign(record, { sizeBytes, sha256, reserved: sizeBytes, state: 'ready', expires: Date.now() + uploadLifetimeMs })
    return { uploadId, fileName, mimeType, sizeBytes, sha256 }
  } catch (error) {
    await file?.close().catch(() => {})
    if (created) await dispose(record)
    else records.delete(record.uploadId)
    if (error.status) throw error
    if (input.errored || input.aborted) reject(400, 'BAD_REQUEST', 'The document transfer was interrupted. Select the file again.')
    storageUnavailable()
  } finally {
    clearTimeout(timer)
  }
}

export const stagedDocumentDigest = document => activeDocuments.get(document)?.sha256
export async function readStagedDocument(document) {
  const record = activeDocuments.get(document)
  if (!record) return undefined
  if (record.state !== 'claimed') unavailable()
  let file
  try {
    file = await open(record.path, 'r')
    if ((await file.stat()).size !== record.sizeBytes) unavailable()
    const bytes = Buffer.allocUnsafe(record.sizeBytes)
    let offset = 0
    while (offset < bytes.length) {
      const { bytesRead } = await file.read(bytes, offset, bytes.length - offset, offset)
      if (!bytesRead) unavailable()
      offset += bytesRead
    }
    return bytes
  } catch (error) {
    if (error.code === 'ENOENT') unavailable()
    if (error.status) throw error
    storageUnavailable()
  } finally {
    if (file) await file.close().catch(storageUnavailable)
  }
}

export const sectionDocumentIdForUpload = uploadId =>
  'section_document_' + createHash('sha256').update(uploadId).digest('hex').slice(0, 16)

export async function releaseStagedDocument({ uploadId, scope }) {
  const record = records.get(uploadId)
  if (record?.scope === scope && record.state === 'ready') await dispose(record)
}

function resolveUploadReference(document, scope, requestKey) {
  const record = records.get(document.uploadId) ?? completedReceipts.get(document.uploadId)
  if (!record || record.scope !== scope || record.expires <= Date.now()) unavailable()
  const sameCompletedRequest = record.state === 'consumed' && requestKey && record.requestKey === requestKey
  if (record.state !== 'ready' && !sameCompletedRequest) unavailable()
  if (document.assetType !== 'CUSTOMER_DOCUMENT' || Object.keys(document).some(key => !referenceFields.has(key))
      || document.fileName !== record.fileName || document.sizeBytes !== record.sizeBytes || document.mimeType !== record.mimeType) unavailable()
  return record
}

export async function withStagedDocuments({ documents, scope, requestKey }, operation) {
  if (!documents?.some(doc => doc?.uploadId)) return operation(documents)
  if (documents.length > documentUploadPolicy.maxFiles || documents.some(doc => !doc?.uploadId)) {
    reject(422, 'VALIDATION_FAILED', 'Submit the selected documents as a single staged batch.')
  }
  const batch = documents.map(document => resolveUploadReference(document, scope, requestKey))
  if (new Set(batch).size !== batch.length || batch.some(record => record.state !== batch[0].state)) unavailable()
  if (batch.reduce((sum, row) => sum + row.sizeBytes, 0) > documentUploadPolicy.maxBatchBytes) tooLarge()
  if (batchInProgress) reject(429, 'RATE_LIMIT_EXCEEDED', 'Another document batch is being processed. Try again shortly.')
  batchInProgress = true
  const replay = batch[0].state === 'consumed'
  const resolved = documents.map((doc, index) => {
    const record = batch[index]
    if (!replay) record.state = 'claimed'
    const descriptor = Object.freeze({ ...doc })
    activeDocuments.set(descriptor, record)
    return descriptor
  })
  let completed = false
  try {
    const result = await operation(resolved)
    completed = true
    return result
  } finally {
    resolved.forEach(doc => activeDocuments.delete(doc))
    if (!replay) {
      for (const record of batch) {
        record.requestKey = requestKey
        await dispose(record, Boolean(completed && requestKey))
      }
    }
    batchInProgress = false
  }
}
