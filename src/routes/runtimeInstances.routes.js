import express, { Router } from 'express'
import { discardDocumentUpload, getDocumentUploadPolicy, receiveDocumentUpload, validateDocumentUploadTarget,
  validateUploadPolicyQuery } from '../controllers/documentUpload.controller.js'
import { submitRuntimePostLockEvidence, getRuntimePostLockEvidence, getRuntimePostLockEvidenceList,
  getRuntimePostLockOperationalCapability } from '../controllers/runtimeInstance.controller.js'
import { validatePostLockEvidenceSubmission, validatePostLockSubmissionParams, validatePostLockEvidenceListQuery } from '../validators/runtimeInstance.validator.js'
import { recordRuntimePostLockImpact, getRuntimePostLockImpactHistory } from '../controllers/runtimeInstance.controller.js'
import { validatePostLockImpactDecision, validatePostLockImpactHistoryQuery } from '../validators/runtimeInstance.validator.js'
import { readSyntheticTestDisposition, saveSyntheticTestDisposition, readSyntheticTestCompletion,
  saveSyntheticTestCompletion } from '../controllers/syntheticTestDisposition.controller.js'
import { validateSyntheticTestDispositionBody } from '../validators/syntheticTestDisposition.validator.js'
import { inspectIsolatedSyntheticOutcomeEndpoint, planIsolatedSyntheticOutcomeEndpoint, confirmIsolatedSyntheticOutcomePlanEndpoint,
  executeIsolatedSyntheticOutcomeEndpoint, readIsolatedSyntheticOutcomeEndpoint, readOutcomeDocxRenditionSourceEndpoint, completeIsolatedSyntheticOutcomeEndpoint } from '../controllers/isolatedSyntheticOutcome.controller.js'
import { validateIsolatedSyntheticScope, validateIsolatedSyntheticPlan, validateIsolatedSyntheticConfirm,
  validateIsolatedSyntheticExecute, validateIsolatedSyntheticRequestParams, validateIsolatedSyntheticComplete } from '../validators/isolatedSyntheticOutcome.validator.js'
import { preflightOutcomeSuccessor, confirmRuntimeOutcomeSuccessor, createRuntimeOutcomeSuccessor,
  readRuntimeOutcomeSuccessor, compareRuntimeOutcomeSuccessor, reconcileRuntimeOutcomeSuccessor,
  previewRuntimeOutcomeSelectedVersion, readRuntimeOutcomeSuccessorByKey } from '../controllers/outcomeSuccessor.controller.js'
import { validateOutcomeSuccessorQuery, validateOutcomeSuccessorPreflightQuery, validateOutcomeSuccessorOperationParams,
  validateOutcomeSuccessorConfirmation, validateOutcomeSuccessorCreation,
  validateOutcomeSuccessorReconciliation, validateOutcomeSuccessorReadbackQuery,
  validateOutcomeSuccessorVersionParams } from '../validators/runtimeInstance.validator.js'
import { recordRuntimeSourceVerification } from '../controllers/runtimeInstance.controller.js'
import { recordRuntimeEvidenceDraftQualification } from '../controllers/runtimeInstance.controller.js'
import { inspectEvidenceNeutralQualification, recordEvidenceNeutralQualification,
  inspectEvidenceNeutralQualificationReceipt, inspectEvidenceNeutralQualificationHistory } from '../controllers/evidenceNeutralQualification.controller.js'
import { validateNeutralParams, validateNeutralReceiptParams, validateNeutralRequestParams, validateNeutralScope,
  validateNeutralHistoryScope, validateNeutralSave } from '../validators/evidenceNeutralQualification.validator.js'
import { validateEvidenceDraftQualification } from '../validators/runtimeInstance.validator.js'
import { validateRecordSourceVerification, validateSourceVerificationParams } from '../validators/runtimeInstance.validator.js'
import authJwt from '../middleware/authJwt.js'
import { recordEvidenceOriginal, readEvidenceOriginal, readEvidenceOriginalBytes, readEvidenceOriginalCommand } from '../controllers/evidenceOriginalContent.controller.js'
import { validateOriginalSourceParams, validateOriginalReadParams, validateOriginalRequestParams,
  validateOriginalCaptureScope, validateOriginalReadScope, validateOriginalCapture } from '../validators/evidenceOriginalContent.validator.js'
import { readEvidencePackage, recordBatchEvidenceReview, recordEvidencePackageFreeze, recordEvidencePackage,
  readEvidencePackageReceipt, readEvidencePackageHandoff } from '../controllers/evidencePackage.controller.js'
import { validateBatchEvidenceReview, validateFreezeEvidencePackage, validateSaveEvidencePackage,
  validateEvidencePackageReceiptParams } from '../validators/evidencePackage.validator.js'
import loadScopes from '../middleware/loadScopes.js'
import { createPrivateDocxCandidateEndpoint, readPrivateDocxCandidateEndpoint, readPrivateDocxCandidateFileEndpoint, listCurrentPrivateDocxCandidatesEndpoint } from '../controllers/outcomeDocxCandidate.controller.js'
import { validatePrivateDocxCandidateCreate, validatePrivateDocxCandidateParams } from '../validators/outcomeDocxCandidate.validator.js'
import { createDocxPagePreviewEndpoint, readCurrentDocxPagePreviewEndpoint, readDocxPagePreviewEndpoint, readDocxPagePreviewBundleEndpoint, readCurrentDocxPagePreviewBundleEndpoint } from '../controllers/outcomeDocxPagePreview.controller.js'
import { validateDocxPagePreviewCreate, validateDocxPagePreviewParams } from '../validators/outcomeDocxPagePreview.validator.js'
import { readReviewCompletion, recordReviewCompletion, readPublishedDispositionRecovery, recordSupplementalPublishedDisposition,
  readSupplementalFindingReview, recordSupplementalFinding, readRuntimeProductAuthority, recordRuntimeProductAuthority,
  readEvidenceSnapshotRecovery, recordEvidenceSnapshotRecovery } from '../controllers/reviewCompletion.controller.js'
import { readAcquisitionRuns, readAcquisitionRun, readResearchConfiguration, writeResearchConfiguration, cancelRecordedAcquisitionRun } from '../controllers/acquisitionRun.controller.js'
import { createWebResearchRun, readWebResearchRuns } from '../controllers/webResearchRun.controller.js'
import { validateWebResearchQuery, validateWebResearchStart } from '../validators/webResearchRun.validator.js'
import { getRuntimeStateSourceSummary, getRuntimeStateEvidenceInventory, getRuntimeStateDiscoveryHealth, getRuntimeStateLockBasis, getRuntimeStateContradictionHistory, getRuntimeStateFindings } from '../controllers/runtimeInstance.controller.js'
import { validateContradictionHistoryQuery } from '../validators/contradictionHistory.validator.js'
import { validateIntelligenceFindingQuery } from '../validators/intelligenceFinding.validator.js'
import { validateAcquisitionCancellation, validateAcquisitionRunScope, validateAcquisitionRunParams, validateResearchConfigurationScope, validateResearchConfigurationSave } from '../validators/acquisitionRun.validator.js'
import { validateReviewCompletionBody, validateReviewCompletionScope, validatePostLockCapabilityScope, validateReviewCompletionReadQuery, validatePublishedDispositionBody,
  validateSupplementalFindingBody, validateRuntimeProductAuthorityBody, validateSnapshotRecoveryBody } from '../validators/reviewCompletion.validator.js'
import { validateGraphNeighbourhoodQuery } from '../validators/graphNeighbourhood.validator.js'
import { planRuntimeOutcomeRequest, confirmRuntimeOutcomeRequestPlan, retrieveRuntimeOutcomeRequestPlan } from '../controllers/runtimeInstance.controller.js'
import { validateOutcomePlanningBody, validateOutcomePlanningConfirmation, validateOutcomePlanningRequestParams } from '../validators/runtimeInstance.validator.js'
import { documentIngestionRateLimit, documentUploadRateLimit, vmfManagementRateLimit } from '../middleware/rateLimits.js'
import {
  acceptRuntimeDiscovery,
  acceptRuntimeSection,
  approveRuntimeOutcomeDraft,
  buildRuntimeStateRequestScopes,
  clearRuntimeSectionEvidence,
  createGovernedReasoningExecution,
  createRuntimeInstance,
  createRuntimeOutcomeMessage,
  createRuntimeOutcomeSession,
  createRuntimeOutputRequest,
  discardRuntimeOutcomeDraft,
  createRuntimeRevision,
  adoptRuntimeRelease,
  rollbackRuntimeRelease,
  executeRuntimeAction,
  exportRuntimeOutcomeAsset,
  exportRuntimeOutputAsset,
  generateRuntimeOutcomeResponse,
  getGovernedReasoningExecution,
  getRuntimeCommercialStrategyDecisionPaperReadiness,
  getRuntimeOutcomeAsset,
  getRuntimeOutcomeAssetPreview,
  getRuntimeOutcomeAssetVersion,
  getRuntimeOutcomeDraftCompare,
  getRuntimeOutcomeDraftPreview,
  getRuntimeInstance,
  getRuntimeInstanceSummary,
  getRuntimeEvidence,
  getRuntimeIntelligenceGraph,
  getRuntimeIntelligenceGraphCoverage,
  getRuntimeIntelligenceGraphHealth,
  getRuntimeIntelligenceGraphNodeLineage,
  getRuntimeIntelligenceGraphQuery,
  getRuntimeIntelligenceGraphSectionDependencies,
  getRuntimeOutputAsset,
  getRuntimeOutputLab,
  getRuntimeOutputLabDefinitions,
  getRuntimeOutputLabReadiness,
  getRuntimeOutputRequest,
  getRuntimeOutcomeSession,
  getRuntimeOutcomeStudio,
  getRuntimeDiscoveryContractReadiness,
  getRuntimeOutcomeStudioCanonicalRevisionConsumption,
  getRuntimeOutcomeStudioReadiness,
  getRuntimeRenderer,
  getRuntimeStateBootstrap,
  getRuntimeStateEvidencePage,
  getRuntimeStateSourceRegistry,
  getRuntimeStateGraphManifest,
  getRuntimeStateGraphProjection,
  getRuntimeStateGraphNeighbourhood,
  getRuntimeStateOutcomeHandoffReadiness,
  getRuntimeStateSectionSummary,
  getRuntimeTruthQuality,
  generateRuntimeOutputRequest,
  listRuntimeOutputAssets,
  listRuntimeOutcomeSessionAssets,
  listRuntimeOutcomeAssetRenderOutputs,
  listRuntimeInstanceActivity,
  listRuntimeInstances,
  listAvailableFrameworkPackages,
  mutateRuntimeState,
  publishRuntimeOutcomeAsset,
  renderRuntimeOutcomeAsset,
  reviseRuntimeOutcomeAsset,
  publishRuntimeOutputAsset,
  rebuildRuntimeIntelligenceGraph,
  resetRuntimeDiscovery,
  reviewAllRuntimeSectionEvidence,
  reviewRuntimeDiscoveryEvidence,
  getRuntimeDiscoveryContradictions,
  reviewRuntimeDiscoveryContradiction,
  reviewRuntimeSectionEvidence,
  updateRuntimeOutcomeSessionFromLatestTruth,
  updateRuntimeSectionEvidence,
  updateRuntimeDiscoveryInputs,
} from '../controllers/runtimeInstance.controller.js'
import {
  validateAcceptRuntimeDiscovery,
  validateAcceptRuntimeSection,
  validateClearRuntimeSectionEvidence,
  validateCreateRuntimeOutcomeMessage,
  validateCreateRuntimeOutcomeSession,
  validateCreateGovernedReasoningExecution,
  validateCreateRuntimeOutputRequest,
  validateCreateRuntimeInstance,
  validateCreateRuntimeRevision,
  validateAdoptRuntimeRelease,
  validateRollbackRuntimeRelease,
  validateExecuteRuntimeAction,
  validateGenerateRuntimeOutcomeResponse,
  validateDiscardRuntimeOutcomeDraft,
  validateGenerateRuntimeOutputRequest,
  validateApproveRuntimeOutcomeDraft,
  validateGovernedReasoningExecutionParams,
  validateListRuntimeInstances,
  validateListRuntimeInstanceActivity,
  validateListFrameworkPackages,
  validateMutateRuntimeState,
  validatePublishRuntimeOutputAsset,
  validateReviewAllRuntimeSectionEvidence,
  validateRebuildRuntimeIntelligenceGraph,
  validateReviewRuntimeDiscoveryEvidence,
  validateRuntimeDiscoveryContradictionParams,
  validateReviewRuntimeDiscoveryContradiction,
  validateReviewRuntimeSectionEvidence,
  validateResetRuntimeDiscovery,
  validateRuntimeIntelligenceGraphNodeParams,
  validateRuntimeIntelligenceGraphQueryParams,
  validateRuntimeIntelligenceGraphSectionParams,
  validateRuntimeDiscoveryEvidenceParams,
  validateRuntimeOutputAssetExportParams,
  validateRuntimeOutputAssetParams,
  validatePublishRuntimeOutcomeAsset,
  validateRuntimeOutcomeAssetExportParams,
  validateRuntimeOutcomeAssetRenderParams,
  validateRuntimeOutcomeAssetParams,
  validateRuntimeOutcomeAssetVersionParams,
  validateRuntimeOutcomeDraftParams,
  validateRuntimeOutcomeInstanceId,
  validateRuntimeOutcomeCanonicalRevisionParams,
  validateRuntimeOutcomeMessageParams,
  validateRuntimeOutcomeReadinessGateQuery,
  validateRuntimeOutputRequestParams,
  validateRuntimeOutcomeSessionParams,
  validateRuntimeOutcomeSessionAssetParams,
  validateRuntimeActionParams,
  validateRuntimeInstanceId,
  validateRuntimeInstanceSummaryQuery,
  validateRuntimeSectionEvidenceParams,
  validateUpdateRuntimeOutcomeSessionFromLatestTruth,
  validateUpdateDiscoveryInputs,
  validateUpdateRuntimeSectionEvidence,
} from '../validators/runtimeInstance.validator.js'

const router = Router()
const defaultRuntimeInstanceJsonParser = express.json({ limit: '1mb' })
const documentCommandParser = express.json({ limit: '4mb' })
const originalCaptureParser = express.json({ limit: '60mb' })

const isDocumentIngestionMutation = (req) => {
  if (!['POST', 'PATCH', 'PUT'].includes(req.method)) return false
  const routePath = String(req.path || '')
  return /^\/[^/]+\/section-evidence\/?$/i.test(routePath)
    || /^\/[^/]+\/discovery-sources\/[^/]+\/originals\/?$/i.test(routePath)
    || /^\/[^/]+\/discovery-inputs\/?$/i.test(routePath)
    || /^\/[^/]+\/actions\/[^/]+\/?$/i.test(routePath)
}

router.use(authJwt, loadScopes)
router.use((req, res, next) => (
  isDocumentIngestionMutation(req) ? documentIngestionRateLimit(req, res, next) : next()
))
// Receive binary streams before any JSON body parser.
router.post('/:runtimeInstanceId/document-uploads', documentUploadRateLimit, validateRuntimeInstanceId, validateDocumentUploadTarget, receiveDocumentUpload)
router.delete('/:runtimeInstanceId/document-uploads/:uploadId', validateRuntimeInstanceId, validateDocumentUploadTarget, discardDocumentUpload)
router.get('/:runtimeInstanceId/document-upload-policy', validateRuntimeInstanceId, validateUploadPolicyQuery, getDocumentUploadPolicy)
router.use((req, res, next) => {
  if (!isDocumentIngestionMutation(req)) return defaultRuntimeInstanceJsonParser(req, res, next)
  if (/^\/[^/]+\/discovery-sources\/[^/]+\/originals\/?$/i.test(req.path)) return originalCaptureParser(req, res, next)
  return documentCommandParser(req, res, error => {
    if (error?.type === 'entity.too.large') return res.status(413).json({ error: { code: 'PAYLOAD_TOO_LARGE',
      message: 'This command exceeds the JSON size limit. Upload files using binary document staging.', requestId: req.requestId } })
    return next(error)
  })
})

// Generic package catalogue for customer runtime entry. Keep this before the
// `/:runtimeInstanceId` route so "framework-packages" is never treated as an id.
router.get('/framework-packages', validateListFrameworkPackages, listAvailableFrameworkPackages)
router.get('/', validateListRuntimeInstances, listRuntimeInstances)
router.get('/activity', validateListRuntimeInstanceActivity, listRuntimeInstanceActivity)
router.get('/:runtimeInstanceId/summary', validateRuntimeInstanceId, validateRuntimeInstanceSummaryQuery, getRuntimeInstanceSummary)
router.post('/', validateCreateRuntimeInstance, createRuntimeInstance)
router.get('/:runtimeInstanceId/state/bootstrap', validateRuntimeInstanceId, getRuntimeStateBootstrap)
router.get('/:runtimeInstanceId/state/sections/:sectionKey', validateRuntimeInstanceId, getRuntimeStateSectionSummary)
router.get('/:runtimeInstanceId/state/evidence', validateRuntimeInstanceId, getRuntimeStateEvidencePage)
router.get('/:runtimeInstanceId/state/sources', validateRuntimeInstanceId, getRuntimeStateSourceRegistry)
router.get('/:runtimeInstanceId/state/source-summary', validateRuntimeInstanceId, validateReviewCompletionScope, getRuntimeStateSourceSummary)
router.get('/:runtimeInstanceId/state/evidence-inventory', validateRuntimeInstanceId, validateReviewCompletionScope, getRuntimeStateEvidenceInventory)
router.get('/:runtimeInstanceId/state/discovery-health', validateRuntimeInstanceId, validateReviewCompletionScope, getRuntimeStateDiscoveryHealth)
router.get('/:runtimeInstanceId/state/lock-basis', validateRuntimeInstanceId, validateReviewCompletionScope, getRuntimeStateLockBasis)
router.get('/:runtimeInstanceId/post-lock-evidence-capability', validateRuntimeInstanceId,
  validatePostLockCapabilityScope, getRuntimePostLockOperationalCapability)
router.post('/:runtimeInstanceId/post-lock-evidence', validateRuntimeInstanceId, validateReviewCompletionScope,
  validatePostLockEvidenceSubmission, submitRuntimePostLockEvidence)
router.get('/:runtimeInstanceId/post-lock-evidence', validateRuntimeInstanceId,
  validatePostLockEvidenceListQuery, getRuntimePostLockEvidenceList)
router.get('/:runtimeInstanceId/post-lock-evidence/:submissionId', validateRuntimeInstanceId, validateReviewCompletionScope,
  validatePostLockSubmissionParams, getRuntimePostLockEvidence)
router.post('/:runtimeInstanceId/post-lock-evidence/:submissionId/impact-decisions', validateRuntimeInstanceId,
  validateReviewCompletionScope, validatePostLockSubmissionParams, validatePostLockImpactDecision, recordRuntimePostLockImpact)
router.get('/:runtimeInstanceId/post-lock-evidence/:submissionId/impact-decisions', validateRuntimeInstanceId,
  validatePostLockSubmissionParams, validatePostLockImpactHistoryQuery, getRuntimePostLockImpactHistory)
router.get('/:runtimeInstanceId/state/contradiction-history', validateRuntimeInstanceId, validateContradictionHistoryQuery, getRuntimeStateContradictionHistory)
router.get('/:runtimeInstanceId/state/findings', validateRuntimeInstanceId, validateIntelligenceFindingQuery, getRuntimeStateFindings)
router.get('/:runtimeInstanceId/review-completion', validateRuntimeInstanceId, validateReviewCompletionReadQuery, readReviewCompletion)
router.get('/:runtimeInstanceId/synthetic-outcome', validateRuntimeInstanceId, validateIsolatedSyntheticScope, inspectIsolatedSyntheticOutcomeEndpoint)
router.post('/:runtimeInstanceId/synthetic-outcome/plan', vmfManagementRateLimit, validateRuntimeInstanceId, validateIsolatedSyntheticScope, validateIsolatedSyntheticPlan, planIsolatedSyntheticOutcomeEndpoint)
router.post('/:runtimeInstanceId/synthetic-outcome/requests/:requestId/confirm', vmfManagementRateLimit, validateIsolatedSyntheticRequestParams, validateIsolatedSyntheticScope, validateIsolatedSyntheticConfirm, confirmIsolatedSyntheticOutcomePlanEndpoint)
router.post('/:runtimeInstanceId/synthetic-outcome/execute', vmfManagementRateLimit, validateRuntimeInstanceId, validateIsolatedSyntheticScope, validateIsolatedSyntheticExecute, executeIsolatedSyntheticOutcomeEndpoint)
router.post('/:runtimeInstanceId/synthetic-outcome/complete', vmfManagementRateLimit, validateRuntimeInstanceId, validateIsolatedSyntheticScope, validateIsolatedSyntheticComplete, completeIsolatedSyntheticOutcomeEndpoint)
router.get('/:runtimeInstanceId/synthetic-outcome/run', validateRuntimeInstanceId, validateIsolatedSyntheticScope, readIsolatedSyntheticOutcomeEndpoint)
router.get('/:runtimeInstanceId/outcome-studio/docx-rendition-source', validateRuntimeInstanceId, validateIsolatedSyntheticScope, readOutcomeDocxRenditionSourceEndpoint)
router.post('/:runtimeInstanceId/outcome-studio/docx-candidates', validateRuntimeInstanceId, validateIsolatedSyntheticScope, validatePrivateDocxCandidateCreate, createPrivateDocxCandidateEndpoint)
router.get('/:runtimeInstanceId/outcome-studio/docx-candidates', validateRuntimeInstanceId, validateIsolatedSyntheticScope, listCurrentPrivateDocxCandidatesEndpoint)
router.get('/:runtimeInstanceId/outcome-studio/docx-candidates/:candidateId', validateRuntimeInstanceId, validateIsolatedSyntheticScope, validatePrivateDocxCandidateParams, readPrivateDocxCandidateEndpoint)
router.get('/:runtimeInstanceId/outcome-studio/docx-candidates/:candidateId/file', validateRuntimeInstanceId, validateIsolatedSyntheticScope, validatePrivateDocxCandidateParams, readPrivateDocxCandidateFileEndpoint)
router.get('/:runtimeInstanceId/outcome-studio/docx-candidates/:candidateId/page-preview-bundle', validateRuntimeInstanceId, validateIsolatedSyntheticScope, validatePrivateDocxCandidateParams, readCurrentDocxPagePreviewBundleEndpoint)
router.post('/:runtimeInstanceId/outcome-studio/docx-candidates/:candidateId/page-previews', validateRuntimeInstanceId, validateIsolatedSyntheticScope, validatePrivateDocxCandidateParams, validateDocxPagePreviewCreate, createDocxPagePreviewEndpoint)
router.get('/:runtimeInstanceId/outcome-studio/docx-candidates/:candidateId/page-previews', validateRuntimeInstanceId, validateIsolatedSyntheticScope, validatePrivateDocxCandidateParams, readCurrentDocxPagePreviewEndpoint)
router.get('/:runtimeInstanceId/outcome-studio/docx-candidates/:candidateId/page-previews/:previewId', validateRuntimeInstanceId, validateIsolatedSyntheticScope, validateDocxPagePreviewParams, readDocxPagePreviewEndpoint)
router.get('/:runtimeInstanceId/outcome-studio/docx-candidates/:candidateId/page-previews/:previewId/bundle', validateRuntimeInstanceId, validateIsolatedSyntheticScope, validateDocxPagePreviewParams, readDocxPagePreviewBundleEndpoint)
router.get('/:runtimeInstanceId/synthetic-test-disposition', validateRuntimeInstanceId, validateReviewCompletionScope, readSyntheticTestDisposition)
router.post('/:runtimeInstanceId/synthetic-test-disposition', validateRuntimeInstanceId, validateReviewCompletionScope, validateSyntheticTestDispositionBody, saveSyntheticTestDisposition)
router.get('/:runtimeInstanceId/synthetic-test-completion', validateRuntimeInstanceId, validateReviewCompletionScope, readSyntheticTestCompletion)
router.post('/:runtimeInstanceId/synthetic-test-completion', validateRuntimeInstanceId, validateReviewCompletionScope, validateReviewCompletionBody, saveSyntheticTestCompletion)
router.get('/:runtimeInstanceId/acquisition-runs', validateRuntimeInstanceId, validateAcquisitionRunScope, readAcquisitionRuns)
router.post('/:runtimeInstanceId/web-research-runs', validateRuntimeInstanceId, validateResearchConfigurationScope, validateWebResearchStart, createWebResearchRun)
router.get('/:runtimeInstanceId/web-research-runs', validateRuntimeInstanceId, validateWebResearchQuery, readWebResearchRuns)
router.get('/:runtimeInstanceId/web-research-runs/:runId', validateAcquisitionRunParams, validateResearchConfigurationScope, readWebResearchRuns)
router.get('/:runtimeInstanceId/research-configuration', validateRuntimeInstanceId, validateResearchConfigurationScope, readResearchConfiguration)
router.put('/:runtimeInstanceId/research-configuration', validateRuntimeInstanceId, validateResearchConfigurationScope, validateResearchConfigurationSave, writeResearchConfiguration)
router.post('/:runtimeInstanceId/acquisition-runs/:runId/cancel', validateAcquisitionRunParams, validateResearchConfigurationScope, validateAcquisitionCancellation, cancelRecordedAcquisitionRun)
router.get('/:runtimeInstanceId/acquisition-runs/:runId', validateAcquisitionRunParams, validateAcquisitionRunScope, readAcquisitionRun)
router.post('/:runtimeInstanceId/review-completion', validateRuntimeInstanceId, validateReviewCompletionScope, validateReviewCompletionBody, recordReviewCompletion)
router.get('/:runtimeInstanceId/evidence-package', validateRuntimeInstanceId, validateReviewCompletionScope, readEvidencePackage)
router.post('/:runtimeInstanceId/discovery-sources/:sourceId/originals', validateOriginalSourceParams, validateOriginalCaptureScope, validateOriginalCapture, recordEvidenceOriginal)
router.get('/:runtimeInstanceId/discovery-sources/:sourceId/originals/requests/:requestKey', validateOriginalRequestParams, validateOriginalReadScope, readEvidenceOriginalCommand)
router.get('/:runtimeInstanceId/discovery-sources/:sourceId/originals/:originalId/content', validateOriginalReadParams, validateOriginalReadScope, readEvidenceOriginalBytes)
router.get('/:runtimeInstanceId/discovery-sources/:sourceId/originals/:originalId', validateOriginalReadParams, validateOriginalReadScope, readEvidenceOriginal)
router.post('/:runtimeInstanceId/discovery-evidence/batch-review', validateRuntimeInstanceId, validateReviewCompletionScope, validateBatchEvidenceReview, recordBatchEvidenceReview)
router.post('/:runtimeInstanceId/evidence-package/freeze', validateRuntimeInstanceId, validateReviewCompletionScope, validateFreezeEvidencePackage, recordEvidencePackageFreeze)
router.post('/:runtimeInstanceId/evidence-package', validateRuntimeInstanceId, validateReviewCompletionScope, validateSaveEvidencePackage, recordEvidencePackage)
router.get('/:runtimeInstanceId/evidence-package/:receiptId', validateEvidencePackageReceiptParams, validateReviewCompletionScope, readEvidencePackageReceipt)
router.get('/:runtimeInstanceId/evidence-package/:receiptId/handoff', validateEvidencePackageReceiptParams, validateReviewCompletionScope, readEvidencePackageHandoff)
router.get('/:runtimeInstanceId/published-disposition-recovery', validateRuntimeInstanceId, validateReviewCompletionScope, readPublishedDispositionRecovery)
router.post('/:runtimeInstanceId/published-disposition-recovery', validateRuntimeInstanceId, validateReviewCompletionScope, validatePublishedDispositionBody, recordSupplementalPublishedDisposition)
router.get('/:runtimeInstanceId/supplemental-finding-review', validateRuntimeInstanceId, validateReviewCompletionScope, readSupplementalFindingReview)
router.post('/:runtimeInstanceId/supplemental-finding-review', validateRuntimeInstanceId, validateReviewCompletionScope, validateSupplementalFindingBody, recordSupplementalFinding)
router.get('/:runtimeInstanceId/product-authority', validateRuntimeInstanceId, validateReviewCompletionScope, readRuntimeProductAuthority)
router.post('/:runtimeInstanceId/product-authority', validateRuntimeInstanceId, validateReviewCompletionScope, validateRuntimeProductAuthorityBody, recordRuntimeProductAuthority)
router.get('/:runtimeInstanceId/evidence-snapshot-recovery', validateRuntimeInstanceId, validateReviewCompletionScope, readEvidenceSnapshotRecovery)
router.post('/:runtimeInstanceId/evidence-snapshot-recovery', validateRuntimeInstanceId, validateReviewCompletionScope, validateSnapshotRecoveryBody, recordEvidenceSnapshotRecovery)
router.get('/:runtimeInstanceId/state/graph-manifest', validateRuntimeInstanceId, getRuntimeStateGraphManifest)
router.get('/:runtimeInstanceId/state/graph-projection', validateRuntimeInstanceId, getRuntimeStateGraphProjection)
router.get('/:runtimeInstanceId/state/graph-neighbourhood', validateRuntimeInstanceId, validateGraphNeighbourhoodQuery, getRuntimeStateGraphNeighbourhood)
router.get(
  '/:runtimeInstanceId/state/outcome-handoff/readiness',
  validateRuntimeInstanceId,
  getRuntimeStateOutcomeHandoffReadiness,
)
router.patch('/:runtimeInstanceId/discovery-acceptance', validateRuntimeInstanceId, validateAcceptRuntimeDiscovery, acceptRuntimeDiscovery)
router.get('/:runtimeInstanceId/discovery-contradictions', validateRuntimeInstanceId, getRuntimeDiscoveryContradictions)
router.patch(
  '/:runtimeInstanceId/discovery-contradictions/:contradictionId/review',
  validateRuntimeDiscoveryContradictionParams,
  validateReviewRuntimeDiscoveryContradiction,
  reviewRuntimeDiscoveryContradiction,
)
router.patch(
  '/:runtimeInstanceId/discovery-evidence/:evidenceObjectId/review',
  validateRuntimeDiscoveryEvidenceParams,
  validateReviewRuntimeDiscoveryEvidence,
  reviewRuntimeDiscoveryEvidence,
)
router.patch('/:runtimeInstanceId/discovery-reset', validateRuntimeInstanceId, validateResetRuntimeDiscovery, resetRuntimeDiscovery)
router.get('/:runtimeInstanceId/discovery-evidence/:evidenceObjectId/neutral-qualification',
  validateNeutralParams, validateNeutralScope, inspectEvidenceNeutralQualification)
router.patch('/:runtimeInstanceId/discovery-evidence/:evidenceObjectId/neutral-qualification',
  validateNeutralParams, validateNeutralScope, validateNeutralSave, recordEvidenceNeutralQualification)
router.get('/:runtimeInstanceId/discovery-evidence/:evidenceObjectId/neutral-qualification/history',
  validateNeutralParams, validateNeutralHistoryScope, inspectEvidenceNeutralQualificationHistory)
router.get('/:runtimeInstanceId/discovery-evidence/:evidenceObjectId/neutral-qualification/receipts/:receiptId',
  validateNeutralReceiptParams, validateNeutralScope, inspectEvidenceNeutralQualificationReceipt)
router.get('/:runtimeInstanceId/discovery-evidence/:evidenceObjectId/neutral-qualification/requests/:requestKey',
  validateNeutralRequestParams, validateNeutralScope, inspectEvidenceNeutralQualificationReceipt)
router.patch('/:runtimeInstanceId/discovery-evidence/:evidenceObjectId/draft-qualification',
  validateRuntimeDiscoveryEvidenceParams, validateEvidenceDraftQualification, recordRuntimeEvidenceDraftQualification)
router.patch('/:runtimeInstanceId/discovery-sources/:sourceId/verification',
  validateSourceVerificationParams, validateRecordSourceVerification, recordRuntimeSourceVerification)
router.post(
  '/:runtimeInstanceId/intelligence-graph/rebuild',
  validateRuntimeInstanceId,
  validateRebuildRuntimeIntelligenceGraph,
  rebuildRuntimeIntelligenceGraph,
)
router.get(
  '/:runtimeInstanceId/intelligence-graph/health',
  validateRuntimeInstanceId,
  getRuntimeIntelligenceGraphHealth,
)
router.get(
  '/:runtimeInstanceId/intelligence-graph/coverage',
  validateRuntimeInstanceId,
  getRuntimeIntelligenceGraphCoverage,
)
router.get(
  '/:runtimeInstanceId/intelligence-graph/query/:queryType',
  validateRuntimeIntelligenceGraphQueryParams,
  getRuntimeIntelligenceGraphQuery,
)
router.get(
  '/:runtimeInstanceId/intelligence-graph/nodes/:nodeId/lineage',
  validateRuntimeIntelligenceGraphNodeParams,
  getRuntimeIntelligenceGraphNodeLineage,
)
router.get(
  '/:runtimeInstanceId/intelligence-graph/sections/:sectionKey/dependencies',
  validateRuntimeIntelligenceGraphSectionParams,
  getRuntimeIntelligenceGraphSectionDependencies,
)
router.get('/:runtimeInstanceId/intelligence-graph', validateRuntimeInstanceId, getRuntimeIntelligenceGraph)
router.patch('/:runtimeInstanceId/section-evidence', validateRuntimeInstanceId, validateUpdateRuntimeSectionEvidence, updateRuntimeSectionEvidence)
router.patch(
  '/:runtimeInstanceId/section-evidence/clear',
  validateRuntimeInstanceId,
  validateClearRuntimeSectionEvidence,
  clearRuntimeSectionEvidence,
)
router.patch(
  '/:runtimeInstanceId/section-evidence/review-all',
  validateRuntimeInstanceId,
  validateReviewAllRuntimeSectionEvidence,
  reviewAllRuntimeSectionEvidence,
)
router.patch(
  '/:runtimeInstanceId/section-evidence/:evidenceObjectId/review',
  validateRuntimeSectionEvidenceParams,
  validateReviewRuntimeSectionEvidence,
  reviewRuntimeSectionEvidence,
)
router.patch('/:runtimeInstanceId/section-acceptance', validateRuntimeInstanceId, validateAcceptRuntimeSection, acceptRuntimeSection)
router.patch('/:runtimeInstanceId/discovery-inputs', validateRuntimeInstanceId, validateUpdateDiscoveryInputs, updateRuntimeDiscoveryInputs)
router.patch('/:runtimeInstanceId/data', validateRuntimeInstanceId, validateMutateRuntimeState, mutateRuntimeState)
router.post(
  '/:runtimeInstanceId/actions/:actionKey',
  validateRuntimeActionParams,
  validateExecuteRuntimeAction,
  executeRuntimeAction,
)
router.get('/:runtimeInstanceId/evidence', validateRuntimeInstanceId, getRuntimeEvidence)
router.post(
  '/:runtimeInstanceId/governed-reasoning/executions',
  validateRuntimeInstanceId,
  validateCreateGovernedReasoningExecution,
  createGovernedReasoningExecution,
)
router.get(
  '/:runtimeInstanceId/governed-reasoning/executions/:executionId',
  validateGovernedReasoningExecutionParams,
  getGovernedReasoningExecution,
)
router.get('/:runtimeInstanceId/output-lab', validateRuntimeInstanceId, getRuntimeOutputLab)
router.get('/:runtimeInstanceId/output-lab/definitions', validateRuntimeInstanceId, getRuntimeOutputLabDefinitions)
router.get('/:runtimeInstanceId/output-lab/readiness', validateRuntimeInstanceId, getRuntimeOutputLabReadiness)
router.use('/:runtimeInstanceId/outcome-studio', (req, _res, next) => {
  const hasRequestedScope = Object.prototype.hasOwnProperty.call(req.query || {}, 'customerId')
    || Object.prototype.hasOwnProperty.call(req.query || {}, 'tenantId')
  if (hasRequestedScope) {
    req.scopes = buildRuntimeStateRequestScopes({ scopes: req.scopes, query: req.query })
  }
  next()
})
router.get('/:runtimeInstanceId/outcome-studio', validateRuntimeOutcomeInstanceId, getRuntimeOutcomeStudio)
const am02Preview = async (req, res, next) => {
  try {
    const invalidScope = Object.entries(req.query || {}).some(([key, value]) =>
      !['customerId', 'tenantId'].includes(key) || typeof value !== 'string')
    const hasPayload = Number(req.get('content-length') || 0) > 0 || Boolean(req.get('transfer-encoding'))
    const invalidBody = req.method === 'POST' && (
      (hasPayload && !req.is('application/json')) || (req.body !== undefined
      && (!req.body || typeof req.body !== 'object' || Array.isArray(req.body) || Object.keys(req.body).length > 0)))
    if (invalidScope || invalidBody) return res.status(422).json({ error: {
      code: 'VALIDATION_FAILED', message: 'This preview accepts only the retained positioning evidence and existing workspace scope.',
      details: { route: 'ESCALATE', reason: 'FIXED_ARCHIVED_PREVIEW_ONLY',
        nextAction: 'Use the existing Working Drafts preview. Broader claims need separately qualified evidence and scope.' },
    } })
    const { readArchivedEvidencePreview, saveArchivedEvidencePreview } = await import('../services/archivedEvidencePreviewService.js')
    const args = { runtimeInstanceId: req.params.runtimeInstanceId, synthesis: req.route.path.endsWith('/synthesis'),
      handoff: req.route.path.endsWith('/handoff'),
      scopes: req.scopes, actorUserId: req.context?.userId || req.userId }
    const data = req.method === 'POST' ? await saveArchivedEvidencePreview(args, req) : await readArchivedEvidencePreview(args)
    if (!data) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Preview workspace not found.' } })
    return res.json({ data })
  } catch (error) {
    if (error.status === 409) return res.status(409).json({ error: {
      code: 'PREVIEW_UNVERIFIABLE', message: 'The saved preview could not be verified against its retained evidence.',
      details: { route: 'ESCALATE', nextAction: 'Ask your workspace administrator to check the archived receipt and saved draft bindings before retrying.' },
    } })
    return next(error)
  }
}
router.get('/:runtimeInstanceId/outcome-studio/am02-preview', validateRuntimeOutcomeInstanceId, am02Preview)
router.post('/:runtimeInstanceId/outcome-studio/am02-preview', vmfManagementRateLimit, validateRuntimeOutcomeInstanceId, am02Preview)
router.get('/:runtimeInstanceId/outcome-studio/am02-preview/synthesis', validateRuntimeOutcomeInstanceId, am02Preview)
router.post('/:runtimeInstanceId/outcome-studio/am02-preview/synthesis', vmfManagementRateLimit, validateRuntimeOutcomeInstanceId, am02Preview)
router.get('/:runtimeInstanceId/outcome-studio/am02-preview/handoff', validateRuntimeOutcomeInstanceId, am02Preview)
router.post('/:runtimeInstanceId/outcome-studio/am02-preview/handoff', vmfManagementRateLimit, validateRuntimeOutcomeInstanceId, am02Preview)
router.post('/:runtimeInstanceId/outcome-studio/planning', vmfManagementRateLimit, validateRuntimeOutcomeInstanceId, validateOutcomePlanningBody, planRuntimeOutcomeRequest)
router.post('/:runtimeInstanceId/outcome-studio/requests/:requestId/plans', vmfManagementRateLimit, validateOutcomePlanningRequestParams, validateOutcomePlanningConfirmation, confirmRuntimeOutcomeRequestPlan)
router.get('/:runtimeInstanceId/outcome-studio/requests/:requestId/plans/:planId', validateOutcomePlanningRequestParams, retrieveRuntimeOutcomeRequestPlan)
router.get('/:runtimeInstanceId/outcome-studio/readiness', validateRuntimeOutcomeInstanceId, getRuntimeOutcomeStudioReadiness)
router.get(
  '/:runtimeInstanceId/discovery-contract/readiness',
  validateRuntimeOutcomeInstanceId,
  getRuntimeDiscoveryContractReadiness,
)
router.get(
  '/:runtimeInstanceId/outcome-studio/canonical-revisions/:revisionId/consumption',
  validateRuntimeOutcomeCanonicalRevisionParams,
  getRuntimeOutcomeStudioCanonicalRevisionConsumption,
)
router.get(
  '/:runtimeInstanceId/outcome-studio/commercial-strategy-decision-paper/readiness',
  validateRuntimeOutcomeInstanceId,
  validateRuntimeOutcomeReadinessGateQuery,
  getRuntimeCommercialStrategyDecisionPaperReadiness,
)
router.get(
  '/:runtimeInstanceId/outcome-studio/sessions/:sessionId/assets',
  validateRuntimeOutcomeSessionParams,
  listRuntimeOutcomeSessionAssets,
)
router.get(
  '/:runtimeInstanceId/outcome-studio/sessions/:sessionId',
  validateRuntimeOutcomeSessionParams,
  getRuntimeOutcomeSession,
)
router.get(
  '/:runtimeInstanceId/outcome-studio/assets/:outcomeAssetId/versions/:outcomeAssetVersionId',
  validateRuntimeOutcomeAssetVersionParams,
  getRuntimeOutcomeAssetVersion,
)
router.get(
  '/:runtimeInstanceId/outcome-studio/assets/:outcomeAssetId/render-outputs',
  validateRuntimeOutcomeAssetParams,
  listRuntimeOutcomeAssetRenderOutputs,
)
router.post(
  '/:runtimeInstanceId/outcome-studio/assets/:outcomeAssetId/render/:format',
  validateRuntimeOutcomeAssetRenderParams,
  renderRuntimeOutcomeAsset,
)
router.get(
  '/:runtimeInstanceId/outcome-studio/assets/:outcomeAssetId/preview',
  validateRuntimeOutcomeAssetParams,
  getRuntimeOutcomeAssetPreview,
)
router.get(
  '/:runtimeInstanceId/outcome-studio/assets/:outcomeAssetId',
  validateRuntimeOutcomeAssetParams,
  getRuntimeOutcomeAsset,
)
router.get(
  '/:runtimeInstanceId/outcome-studio/sessions/:sessionId/drafts/:draftId/preview',
  validateRuntimeOutcomeDraftParams,
  getRuntimeOutcomeDraftPreview,
)
router.get(
  '/:runtimeInstanceId/outcome-studio/sessions/:sessionId/drafts/:draftId/compare',
  validateRuntimeOutcomeDraftParams,
  getRuntimeOutcomeDraftCompare,
)
router.post(
  '/:runtimeInstanceId/outcome-studio/assets/:outcomeAssetId/publish',
  validateRuntimeOutcomeAssetParams,
  validatePublishRuntimeOutcomeAsset,
  publishRuntimeOutcomeAsset,
)
router.get(
  '/:runtimeInstanceId/outcome-studio/assets/:outcomeAssetId/export/:format',
  validateRuntimeOutcomeAssetExportParams,
  exportRuntimeOutcomeAsset,
)
router.post(
  '/:runtimeInstanceId/outcome-studio/sessions/:sessionId/drafts/:draftId/approve',
  validateRuntimeOutcomeDraftParams,
  validateApproveRuntimeOutcomeDraft,
  approveRuntimeOutcomeDraft,
)
router.post(
  '/:runtimeInstanceId/outcome-studio/sessions/:sessionId/assets/:outcomeAssetId/revise',
  validateRuntimeOutcomeSessionAssetParams,
  reviseRuntimeOutcomeAsset,
)
router.post(
  '/:runtimeInstanceId/outcome-studio/sessions/:sessionId/drafts/:draftId/discard',
  validateRuntimeOutcomeDraftParams,
  validateDiscardRuntimeOutcomeDraft,
  discardRuntimeOutcomeDraft,
)
router.post(
  '/:runtimeInstanceId/outcome-studio/sessions/:sessionId/update-from-latest-truth',
  validateRuntimeOutcomeSessionParams,
  validateUpdateRuntimeOutcomeSessionFromLatestTruth,
  updateRuntimeOutcomeSessionFromLatestTruth,
)
router.post(
  '/:runtimeInstanceId/outcome-studio/sessions/:sessionId/messages/:messageId/generate-response',
  validateRuntimeOutcomeMessageParams,
  validateGenerateRuntimeOutcomeResponse,
  generateRuntimeOutcomeResponse,
)
router.post(
  '/:runtimeInstanceId/outcome-studio/sessions/:sessionId/messages',
  validateRuntimeOutcomeSessionParams,
  validateCreateRuntimeOutcomeMessage,
  createRuntimeOutcomeMessage,
)
router.post(
  '/:runtimeInstanceId/outcome-studio/sessions',
  validateRuntimeOutcomeInstanceId,
  validateCreateRuntimeOutcomeSession,
  createRuntimeOutcomeSession,
)
router.post(
  '/:runtimeInstanceId/output-lab/requests',
  validateRuntimeInstanceId,
  validateCreateRuntimeOutputRequest,
  createRuntimeOutputRequest,
)
router.get(
  '/:runtimeInstanceId/output-lab/requests/:outputRequestId',
  validateRuntimeOutputRequestParams,
  getRuntimeOutputRequest,
)
router.post(
  '/:runtimeInstanceId/output-lab/requests/:outputRequestId/generate',
  validateRuntimeOutputRequestParams,
  validateGenerateRuntimeOutputRequest,
  generateRuntimeOutputRequest,
)
router.get('/:runtimeInstanceId/output-lab/assets', validateRuntimeInstanceId, listRuntimeOutputAssets)
router.get(
  '/:runtimeInstanceId/output-lab/assets/:outputAssetId',
  validateRuntimeOutputAssetParams,
  getRuntimeOutputAsset,
)
router.post(
  '/:runtimeInstanceId/output-lab/assets/:outputAssetId/publish',
  validateRuntimeOutputAssetParams,
  validatePublishRuntimeOutputAsset,
  publishRuntimeOutputAsset,
)
router.get(
  '/:runtimeInstanceId/output-lab/assets/:outputAssetId/export/:format',
  validateRuntimeOutputAssetExportParams,
  exportRuntimeOutputAsset,
)
router.post(
  '/:runtimeInstanceId/revisions',
  validateRuntimeInstanceId,
  validateCreateRuntimeRevision,
  createRuntimeRevision,
)
router.get('/:runtimeInstanceId/truth-quality', validateRuntimeInstanceId, getRuntimeTruthQuality)
router.post('/:runtimeInstanceId/release-adoption', validateRuntimeInstanceId, validateAdoptRuntimeRelease, adoptRuntimeRelease)
router.post('/:runtimeInstanceId/release-adoption/rollback', validateRuntimeInstanceId, validateRollbackRuntimeRelease, rollbackRuntimeRelease)
router.get('/:runtimeInstanceId/renderer', validateRuntimeInstanceId, getRuntimeRenderer)
router.get('/:runtimeInstanceId', validateRuntimeInstanceId, getRuntimeInstance)

const successorVersionPath = '/:runtimeInstanceId/outcome-studio/assets/:outcomeAssetId/versions/:outcomeAssetVersionId'
const successorOperationPath = '/:runtimeInstanceId/outcome-studio/successor-operations/:operationId'
router.get(`${successorVersionPath}/successor/preflight`, validateOutcomeSuccessorVersionParams,
  validateOutcomeSuccessorPreflightQuery, preflightOutcomeSuccessor)
router.get(`${successorVersionPath}/successor/operation-by-key`, validateOutcomeSuccessorVersionParams,
  validateOutcomeSuccessorReadbackQuery, readRuntimeOutcomeSuccessorByKey)
router.post(`${successorVersionPath}/successor/confirmation`, validateOutcomeSuccessorVersionParams,
  validateOutcomeSuccessorQuery, validateOutcomeSuccessorConfirmation, confirmRuntimeOutcomeSuccessor)
router.post(`${successorVersionPath}/successor`, validateOutcomeSuccessorVersionParams,
  validateOutcomeSuccessorQuery, validateOutcomeSuccessorCreation, createRuntimeOutcomeSuccessor)
router.get(`${successorVersionPath}/preview`, validateOutcomeSuccessorVersionParams,
  validateOutcomeSuccessorQuery, previewRuntimeOutcomeSelectedVersion)
router.get(successorOperationPath, validateOutcomeSuccessorOperationParams,
  validateOutcomeSuccessorQuery, readRuntimeOutcomeSuccessor)
router.get(`${successorOperationPath}/compare`, validateOutcomeSuccessorOperationParams,
  validateOutcomeSuccessorQuery, compareRuntimeOutcomeSuccessor)
router.post(`${successorOperationPath}/reconcile`, validateOutcomeSuccessorOperationParams,
  validateOutcomeSuccessorQuery, validateOutcomeSuccessorReconciliation, reconcileRuntimeOutcomeSuccessor)

export default router
