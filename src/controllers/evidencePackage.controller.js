import { inspectEvidencePackage, batchReviewEvidence, freezeEvidencePackage, saveEvidencePackage, readSavedEvidencePackage } from '../services/evidencePackageService.js'
import { buildRuntimeStateRequestScopes } from './runtimeInstance.controller.js'
import { readPublishedEvidencePackageHandoff } from '../services/publishedEvidencePackageHandoffService.js'

const handle = operation => async (req, res, next) => {
  try {
    const data = await operation({ actorUserId: req.context?.userId || req.userId,
      runtimeInstanceId: req.params.runtimeInstanceId, receiptId: req.params.receiptId,
      scopes: buildRuntimeStateRequestScopes({ scopes: req.scopes, query: req.query }), payload: req.body, auditRequest: req })
    return res.status(200).json({ data, meta: { requestId: req.requestId, version: 'v1' } })
  } catch (error) {
    if (error.status && error.code) return res.status(error.status).json({ error: {
      code: error.code, message: error.message, details: error.details, requestId: req.requestId,
    } })
    return next(error)
  }
}
export const readEvidencePackage = handle(inspectEvidencePackage)
export const recordBatchEvidenceReview = handle(batchReviewEvidence)
export const recordEvidencePackageFreeze = handle(freezeEvidencePackage)
export const recordEvidencePackage = handle(saveEvidencePackage)
export const readEvidencePackageReceipt = handle(readSavedEvidencePackage)
export const readEvidencePackageHandoff = handle(readPublishedEvidencePackageHandoff)
