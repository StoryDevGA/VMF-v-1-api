import { z } from 'zod'
import { documentUploadPolicy } from '../config/documentUploadPolicy.js'
import { releaseStagedDocument, sectionDocumentIdForUpload, stageDocument } from '../services/documentUploadStagingService.js'
import { authorizeDocumentUpload } from '../services/runtimeStateMutationService.js'
import { createQueryValidator } from '../validators/shared.js'
import { buildRuntimeStateRequestScopes } from './runtimeInstance.controller.js'

const scopeId = z.string().regex(/^[a-f0-9]{24}$/i)
const scopeQuery = z.object({ customerId: scopeId, tenantId: scopeId }).strict()
export const validateUploadPolicyQuery = createQueryValidator(scopeQuery)
export const validateDocumentUploadTarget = createQueryValidator(z.discriminatedUnion('purpose', [
  scopeQuery.extend({ purpose: z.literal('context') }),
  scopeQuery.extend({ purpose: z.literal('section'), sectionKey: z.string().trim().min(1).max(120) }),
]))

const metadataSchema = z.object({ fileName: z.string(), mimeType: z.string() }).strict()
function readMetadata(header) {
  if (header && header.length <= 4096) {
    try { return metadataSchema.parse(JSON.parse(decodeURIComponent(header))) } catch { /* Return a safe public error. */ }
  }
  throw Object.assign(new Error('Invalid upload metadata.'), { status: 422, code: 'VALIDATION_FAILED' })
}

function resolveUploadScope(req) {
  return authorizeDocumentUpload({
    ...req.query,
    purpose: req.query.purpose || 'context',
    runtimeInstanceId: req.params.runtimeInstanceId,
    actorUserId: req.context?.userId || req.userId,
    scopes: buildRuntimeStateRequestScopes({ scopes: req.scopes, query: req.query }),
  })
}

export async function getDocumentUploadPolicy(req, res, next) {
  try {
    await resolveUploadScope(req)
    return res.json({ data: documentUploadPolicy, meta: { requestId: req.requestId, version: 'v1' } })
  } catch (error) { return next(error) }
}

export async function receiveDocumentUpload(req, res, next) {
  try {
    if (!req.is('application/octet-stream') || (req.get('Content-Encoding') || 'identity').toLowerCase() !== 'identity') {
      return res.status(415).json({ error: { code: 'VALIDATION_FAILED', message: 'Send raw document bytes.', requestId: req.requestId } })
    }
    const metadata = readMetadata(req.get('X-Document-Metadata'))
    const scope = await resolveUploadScope(req)
    const data = await stageDocument({ input: req, metadata, scope, contentLength: req.get('Content-Length') })
    if (req.query.purpose === 'section') data.sectionDocumentId = sectionDocumentIdForUpload(data.uploadId)
    return res.status(201).json({ data, meta: { requestId: req.requestId, version: 'v1' } })
  } catch (error) {
    if (error.code === 'DOCUMENT_UPLOAD_STORAGE_UNAVAILABLE') {
      return res.status(error.status).json({ error: { code: error.code, message: error.message, requestId: req.requestId } })
    }
    return next(error)
  }
}

export async function discardDocumentUpload(req, res, next) {
  try {
    const scope = await resolveUploadScope(req)
    await releaseStagedDocument({ scope, uploadId: req.params.uploadId })
    return res.sendStatus(204)
  } catch (error) { return next(error) }
}
