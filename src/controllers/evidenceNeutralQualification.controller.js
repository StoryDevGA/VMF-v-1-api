import { readNeutralQualification, readNeutralQualificationReceipt, readNeutralQualificationHistory,
  saveNeutralQualification } from '../services/evidenceNeutralQualificationService.js'
import { buildRuntimeStateRequestScopes } from './runtimeInstance.controller.js'

const handle = operation => async (req, res, next) => {
  try {
    const data = await operation({ actorUserId: req.context?.userId || req.userId,
      runtimeInstanceId: req.params.runtimeInstanceId, evidenceObjectId: req.params.evidenceObjectId,
      receiptId: req.params.receiptId, requestKey: req.params.requestKey,
      pagination: req.neutralQualificationQuery,
      scopes: buildRuntimeStateRequestScopes({ scopes: req.scopes, query: req.query }),
      payload: req.body, auditRequest: req })
    return res.status(200).json({ data, meta: { requestId: req.requestId, version: 'v1' } })
  } catch (error) {
    if (error.status && error.code) return res.status(error.status).json({ error: {
      code: error.code, message: error.message, details: error.details, requestId: req.requestId,
    } })
    return next(error)
  }
}
export const inspectEvidenceNeutralQualification = handle(readNeutralQualification)
export const recordEvidenceNeutralQualification = handle(saveNeutralQualification)
export const inspectEvidenceNeutralQualificationReceipt = handle(readNeutralQualificationReceipt)
export const inspectEvidenceNeutralQualificationHistory = handle(readNeutralQualificationHistory)
