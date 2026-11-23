import { buildRuntimeStateRequestScopes } from './runtimeInstance.controller.js'
import { captureEvidenceOriginalContent, readEvidenceOriginalContent, readEvidenceOriginalRequest } from '../services/evidenceOriginalContentService.js'
const handle = (operation, includeBytes = false) => async (req, res, next) => {
  try {
    const result = await operation({ actorUserId: req.context?.userId || req.userId,
      scopes: buildRuntimeStateRequestScopes({ scopes: req.scopes, query: req.query }), runtimeInstanceId: req.params.runtimeInstanceId,
      sourceId: req.params.sourceId, originalId: req.params.originalId, requestKey: req.params.requestKey,
      purpose: req.query.purpose, payload: req.body, includeBytes, auditRequest: req })
    // All service transactions, integrity checks and required read audits have
    // committed before a byte or download header is exposed.
    res.set('Cache-Control', 'no-store')
    if (includeBytes) return res.set({ 'Content-Type': 'application/octet-stream', 'Content-Disposition': 'attachment; filename="evidence-original.bin"',
      'X-Content-Type-Options': 'nosniff', 'X-Evidence-Original-Audit': result.auditId }).send(result.buffer)
    return res.status(200).json({ data: result, meta: { requestId: req.requestId, version: 'v1' } })
  } catch (error) {
    if (error.status && error.code) return res.status(error.status).json({ error: { code: error.code,
      message: error.message, details: error.details, requestId: req.requestId } })
    next(error)
  }
}
export const recordEvidenceOriginal = handle(captureEvidenceOriginalContent)
export const readEvidenceOriginal = handle(readEvidenceOriginalContent)
export const readEvidenceOriginalBytes = handle(readEvidenceOriginalContent, true)
export const readEvidenceOriginalCommand = handle(readEvidenceOriginalRequest)
