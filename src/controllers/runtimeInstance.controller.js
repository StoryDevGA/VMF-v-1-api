import {
  createRuntimeInstance as createRuntimeInstanceRecord,
  getRuntimeInstance as getRuntimeInstanceRecord,
  getRuntimeInstanceSummary as getRuntimeInstanceSummaryRecord,
  listAvailableFrameworkPackages as listAvailableFrameworkPackageRecords,
  listRuntimeInstanceActivity as listRuntimeInstanceActivityRecords,
  listRuntimeInstances as listRuntimeInstanceRecords,
} from '../services/runtimeInstanceService.js'
import { createRuntimeRevision as createRuntimeRevisionRecord } from '../services/runtimeRevisionService.js'
import logger from '../config/logger.js'
import { assertNormalOutcomeRuntime } from '../services/syntheticOutcomeIsolationService.js'
import { planOutcomeStudioRequest, confirmOutcomeStudioRequestPlan, retrieveOutcomeStudioRequestPlan } from '../services/outcomeStudioRequestPlanService.js'
import {
  adoptRuntimeRelease as adoptRuntimeReleaseRecord,
  rollbackRuntimeRelease as rollbackRuntimeReleaseRecord,
} from '../services/runtimeReleaseAdoptionService.js'
import { executeRuntimeAction as executeRuntimeActionRecord } from '../services/runtimeActionExecutionService.js'
import { getRuntimeRenderer as getRuntimeRendererProjection } from '../services/runtimeRendererService.js'
import { getRuntimeTruthQuality as getRuntimeTruthQualityProjection } from '../services/runtimeTruthQualityService.js'
import {
  createGovernedReasoningExecution as createGovernedReasoningExecutionRecord,
  getGovernedReasoningExecution as getGovernedReasoningExecutionRecord,
} from '../services/governedReasoningRuntimeService.js'
import {
  buildCommercialStrategyDecisionPaperRuntimeReadinessPackage,
} from '../services/outcomeCommercialStrategyDecisionPaperRuntimeReadinessService.js'
import {
  getRuntimeIntelligenceGraph as getRuntimeIntelligenceGraphRecord,
  getRuntimeIntelligenceGraphCoverage as getRuntimeIntelligenceGraphCoverageRecord,
  getRuntimeIntelligenceGraphHealth as getRuntimeIntelligenceGraphHealthRecord,
  getRuntimeIntelligenceGraphNodeLineage as getRuntimeIntelligenceGraphNodeLineageRecord,
  getRuntimeIntelligenceGraphQuery as getRuntimeIntelligenceGraphQueryRecord,
  getRuntimeIntelligenceGraphSectionDependencies as getRuntimeIntelligenceGraphSectionDependenciesRecord,
} from '../services/runtimeIntelligenceGraphService.js'
import {
  acceptRuntimeDiscovery as acceptRuntimeDiscoveryRecord,
  acceptRuntimeSection as acceptRuntimeSectionRecord,
  clearRuntimeSectionEvidence as clearRuntimeSectionEvidenceRecord,
  getRuntimeDiscoveryEvidence as getRuntimeDiscoveryEvidenceRecord,
  mutateRuntimeState as mutateRuntimeStateRecord,
  rebuildRuntimeIntelligenceGraph as rebuildRuntimeIntelligenceGraphRecord,
  resetRuntimeDiscovery as resetRuntimeDiscoveryRecord,
  reviewAllRuntimeSectionEvidence as reviewAllRuntimeSectionEvidenceRecord,
  reviewRuntimeDiscoveryEvidence as reviewRuntimeDiscoveryEvidenceRecord,
  recordRuntimeSourceVerification as recordRuntimeSourceVerificationRecord,
  recordRuntimeEvidenceDraftQualification as recordRuntimeEvidenceDraftQualificationRecord,
  getRuntimeDiscoveryContradictions as getRuntimeDiscoveryContradictionsRecord,
  reviewRuntimeDiscoveryContradiction as reviewRuntimeDiscoveryContradictionRecord,
  reviewRuntimeSectionEvidence as reviewRuntimeSectionEvidenceRecord,
  updateRuntimeSectionEvidence as updateRuntimeSectionEvidenceRecord,
  updateRuntimeDiscoveryInputs as updateRuntimeDiscoveryInputsRecord,
} from '../services/runtimeStateMutationService.js'
import {
  createRuntimeOutputRequest as createRuntimeOutputRequestRecord,
  exportRuntimeOutputAsset as exportRuntimeOutputAssetRecord,
  generateRuntimeOutputAsset as generateRuntimeOutputAssetRecord,
  getOutputLabDefinitions as getRuntimeOutputLabDefinitionsRecord,
  getRuntimeOutputAsset as getRuntimeOutputAssetRecord,
  getRuntimeOutputLab as getRuntimeOutputLabRecord,
  getRuntimeOutputLabReadiness as getRuntimeOutputLabReadinessRecord,
  getRuntimeOutputRequest as getRuntimeOutputRequestRecord,
  listRuntimeOutputAssets as listRuntimeOutputAssetsRecord,
  publishRuntimeOutputAsset as publishRuntimeOutputAssetRecord,
} from '../services/runtimeOutputLabService.js'
import {
  approveRuntimeOutcomeDraft as approveRuntimeOutcomeDraftRecord,
  createRuntimeOutcomeMessage as createRuntimeOutcomeMessageRecord,
  createRuntimeOutcomeSession as createRuntimeOutcomeSessionRecord,
  discardRuntimeOutcomeDraft as discardRuntimeOutcomeDraftRecord,
  exportRuntimeOutcomeAsset as exportRuntimeOutcomeAssetRecord,
  generateRuntimeOutcomeResponse as generateRuntimeOutcomeResponseRecord,
  getRuntimeOutcomeAsset as getRuntimeOutcomeAssetRecord,
  getRuntimeOutcomeAssetPreview as getRuntimeOutcomeAssetPreviewRecord,
  getRuntimeOutcomeAssetVersion as getRuntimeOutcomeAssetVersionRecord,
  getRuntimeOutcomeDraftCompare as getRuntimeOutcomeDraftCompareRecord,
  getRuntimeOutcomeDraftPreview as getRuntimeOutcomeDraftPreviewRecord,
  getRuntimeOutcomeSession as getRuntimeOutcomeSessionRecord,
  getRuntimeOutcomeStudio as getRuntimeOutcomeStudioRecord,
  getRuntimeOutcomeStudioReadiness as getRuntimeOutcomeStudioReadinessRecord,
  listRuntimeOutcomeSessionAssets as listRuntimeOutcomeSessionAssetsRecord,
  listRuntimeOutcomeAssetRenderOutputs as listRuntimeOutcomeAssetRenderOutputsRecord,
  publishRuntimeOutcomeAsset as publishRuntimeOutcomeAssetRecord,
  renderRuntimeOutcomeAsset as renderRuntimeOutcomeAssetRecord,
  reviseRuntimeOutcomeAsset as reviseRuntimeOutcomeAssetRecord,
  updateRuntimeOutcomeSessionFromLatestTruth as updateRuntimeOutcomeSessionFromLatestTruthRecord,
} from '../services/outcomeStudioService.js'
import { isOutcomeCustomerLanguageSafe } from '../services/outcomeCustomerLanguageService.js'
import { resolveOutcomeStudioCanonicalBinding } from '../services/discoveryContractReadinessService.js'
import {
  getRuntimeStateBootstrap as readRuntimeStateBootstrap,
  getRuntimeStateControl,
  getRuntimeStateGraphManifest as readRuntimeStateGraphManifest,
  getRuntimeStateGraphProjection as readRuntimeStateGraphProjection,
  getRuntimeStateGraphNeighbourhood as readRuntimeStateGraphNeighbourhood,
  getRuntimeStateOutcomeHandoffReadiness as readRuntimeStateOutcomeHandoffReadiness,
  getRuntimeStateSectionSummary as readRuntimeStateSectionSummary,
  listRuntimeStateEvidenceObjects,
  listRuntimeStateSources,
  getRuntimeStateSourceSummary as readRuntimeStateSourceSummary,
  getRuntimeStateDiscoveryHealth as readRuntimeStateDiscoveryHealth,
  getRuntimeStateLockBasis as readRuntimeStateLockBasis,
  getRuntimeStateContradictionHistory as readRuntimeStateContradictionHistory,
  getRuntimeStateFindings as readRuntimeStateFindings,
  getRuntimeStateEvidenceInventory as readRuntimeStateEvidenceInventory,
} from '../services/runtimeStateRepository.js'

const buildRuntimeInstanceErrorResponse = (req, err) => ({
  error: {
    code: err.code || 'REQUEST_ERROR',
    message: err.message,
    ...(err.details ? { details: err.details } : {}),
    requestId: req.requestId,
  },
})

const OUTCOME_CUSTOMER_ERROR_STATE_KEYS = Object.freeze([
  'actionAvailable',
  'approvalAvailable',
  'compareAvailable',
  'draftCreated',
  'exportAvailable',
  'previewAvailable',
  'publishAvailable',
  'responseCreated',
  'responseGenerationAvailable',
  'updateAvailable',
])

const OUTCOME_CUSTOMER_ERROR_CODES = new Set([
  'CONFLICT',
  'CUSTOMER_CONTENT_REQUIRES_REVIEW',
  'DRAFTING_SERVICE_UNAVAILABLE',
  'FORBIDDEN',
  'NOT_FOUND',
  'OUTCOME_OUTPUT_CONTRACT_CLARIFICATION_REQUIRED',
  'VALIDATION_ERROR',
  'VALIDATION_FAILED',
])

const OUTCOME_PROVIDER_PUBLIC_FAILURES = Object.freeze({
  LIVE_TEST_PROVIDER_CUSTOMER_LANGUAGE_BLOCKED: Object.freeze({
    code: 'CUSTOMER_LANGUAGE_BLOCKED',
    message: 'Outcome Studio blocked the draft because its customer-facing wording did not pass the content-safety language check. No changes were made.',
  }),
})

const OUTCOME_PROVIDER_SAFE_CONTEXT_PUBLIC_STAGES = Object.freeze({
  REQUEST_VALIDATION: 'REQUEST',
  TRUTH_PROJECTION: 'TRUTH',
  KNOWLEDGE_SELECTION_VALIDATION: 'KNOWLEDGE_SELECTION',
  SELECTED_VERSION_LOOKUP: 'KNOWLEDGE_VERSION',
  GUIDANCE_PROJECTION: 'GUIDANCE',
  REQUIRED_GUIDANCE_ADMISSION: 'GUIDANCE',
  CONTEXT_VALIDATION: 'SAFE_CONTEXT',
})

const OUTCOME_PROVIDER_SAFE_CONTEXT_PUBLIC_CODES = Object.freeze({
  SAFE_REQUEST_INVALID: 'REQUEST_INVALID',
  TRUTH_PROJECTION_REJECTED: 'TRUTH_UNUSABLE',
  KNOWLEDGE_SELECTION_INVALID: 'KNOWLEDGE_SELECTION_INVALID',
  SELECTED_VERSION_LOOKUP_FAILED: 'KNOWLEDGE_VERSION_UNAVAILABLE',
  GUIDANCE_PROJECTION_REJECTED: 'GUIDANCE_NOT_USABLE',
  REQUIRED_GUIDANCE_MISSING: 'REQUIRED_GUIDANCE_UNAVAILABLE',
  CONTEXT_VALIDATION_REJECTED: 'SAFE_CONTEXT_VALIDATION_FAILED',
  PACK_CONTENT_TYPE_INVALID: 'GUIDANCE_CONTENT_REJECTED',
  PACK_CONTENT_TOO_LARGE: 'GUIDANCE_CONTENT_REJECTED',
  PACK_CONTENT_TOO_MANY_LINES: 'GUIDANCE_CONTENT_REJECTED',
  PACK_CONTENT_MALFORMED: 'GUIDANCE_CONTENT_REJECTED',
  PACK_CONTENT_CONTROL_CHARACTER: 'GUIDANCE_CONTENT_REJECTED',
  PACK_CONTENT_PII_OR_CREDENTIAL: 'GUIDANCE_CONTENT_REJECTED',
})

const OUTCOME_QUALITY_STAGE_PUBLIC_DIAGNOSTICS = Object.freeze({
  FRAMEWORK_GUIDANCE: 'FRAMEWORK_GUIDANCE',
  WORKING_DRAFT: 'WORKING_DRAFT',
  ARL_MEANING_REVIEW: 'ARL_MEANING_REVIEW',
  OUTCOME_NARRATIVE_PLAN: 'OUTCOME_NARRATIVE_PLAN',
  OUTPUT_SHAPING: 'OUTPUT_SHAPING',
  RENDERED_EXPRESSION_RL: 'RENDERED_EXPRESSION_RL',
})

const getOutcomeCustomerErrorCode = (err = {}) => {
  if (OUTCOME_CUSTOMER_ERROR_CODES.has(err.code)) return err.code
  const providerFailure = OUTCOME_PROVIDER_PUBLIC_FAILURES[err.details?.reason]
  if (providerFailure) return providerFailure.code
  if ([400, 422].includes(err.status)) return 'INVALID_REQUEST'
  if ([401, 403].includes(err.status)) return 'FORBIDDEN'
  if (err.status === 404) return 'NOT_FOUND'
  if (err.status === 409) return 'CONFLICT'
  return 'OUTCOME_ACTION_FAILED'
}

const getOutcomeCustomerErrorMessage = (err = {}) => {
  const providerFailure = OUTCOME_PROVIDER_PUBLIC_FAILURES[err.details?.reason]
  if (providerFailure) return providerFailure.message
  if (Number(err.status) >= 500) {
    return 'Outcome Studio could not complete this action. No changes were made.'
  }

  const message = String(err.message || '').trim()
  if (message && isOutcomeCustomerLanguageSafe(message, { path: 'error.message' })) return message
  if ([400, 422].includes(err.status)) return 'Please review the information provided and try again.'
  if ([401, 403].includes(err.status)) return 'You do not have permission to perform this action.'
  if (err.status === 404) return 'The requested Outcome Studio item could not be found.'
  return 'Outcome Studio cannot complete this action in its current state.'
}

const getOutcomeCustomerErrorState = (details = {}) => {
  if (!details || typeof details !== 'object') return null
  const state = {}
  OUTCOME_CUSTOMER_ERROR_STATE_KEYS.forEach((key) => {
    if (typeof details[key] === 'boolean') state[key] = details[key]
  })
  return Object.keys(state).length > 0 ? state : null
}

const getOutcomeCustomerErrorDiagnostic = (err = {}) => {
  if (err.code === 'GRR_PROVIDER_SAFE_CONTEXT_BLOCKED') {
    const failureStage = OUTCOME_PROVIDER_SAFE_CONTEXT_PUBLIC_STAGES[err.internalFailureStage]
    const diagnosticCode = OUTCOME_PROVIDER_SAFE_CONTEXT_PUBLIC_CODES[err.internalDiagnosticCode]
    if (!failureStage || !diagnosticCode) return null
    return { failureStage, diagnosticCode }
  }
  const diagnosticCode = String(err.details?.blockerReason || '').trim().toUpperCase()
  const failureStage = Object.keys(OUTCOME_QUALITY_STAGE_PUBLIC_DIAGNOSTICS)
    .find((stage) => diagnosticCode.startsWith(stage))
    || Object.keys(OUTCOME_QUALITY_STAGE_PUBLIC_DIAGNOSTICS)
      .find((stage) => String(err.details?.stageKey || '').trim().toUpperCase() === stage)
  if (!failureStage || !/^[A-Z0-9_]{3,120}$/.test(diagnosticCode)) return null
  return {
    failureStage: OUTCOME_QUALITY_STAGE_PUBLIC_DIAGNOSTICS[failureStage],
    diagnosticCode,
    stageExecutionId: String(err.details?.stageExecutionId || '').trim(),
  }
}

const buildRuntimeOutcomeErrorResponse = (req, err) => {
  const state = getOutcomeCustomerErrorState(err.details)
  const diagnostic = getOutcomeCustomerErrorDiagnostic(err)
  return {
    error: {
      code: getOutcomeCustomerErrorCode(err),
      message: getOutcomeCustomerErrorMessage(err),
      ...(state ? { state } : {}),
      ...(diagnostic ? { diagnostic } : {}),
      requestId: req.requestId,
    },
  }
}

export const createRuntimeInstance = async (req, res, next) => {
  try {
    const runtimeInstance = await createRuntimeInstanceRecord({
      actorUserId: req.context?.userId || req.userId,
      auditRequest: req,
      scopes: req.scopes,
      payload: req.body,
    })

    return res.status(201).json({
      data: runtimeInstance,
      meta: { requestId: req.requestId, version: 'v1' },
    })
  } catch (err) {
    if (err?.status && err?.code) {
      return res.status(err.status).json(buildRuntimeInstanceErrorResponse(req, err))
    }
    return next(err)
  }
}

export const createRuntimeRevision = async (req, res, next) => {
  try {
    const admissionBinding = req.body?.postLockAdmission?.expectedBinding
    const runtimeInstance = await createRuntimeRevisionRecord({
      actorUserId: req.context?.userId || req.userId,
      auditRequest: req,
      scopes: admissionBinding ? buildRuntimeStateRequestScopes({ scopes: req.scopes, query: {
        customerId: admissionBinding.customerId, tenantId: admissionBinding.tenantId,
      } }) : req.scopes,
      runtimeInstanceId: req.params.runtimeInstanceId,
      payload: req.body,
    })

    const admission = Object.hasOwn(req.body || {}, 'postLockAdmission') ? runtimeInstance.admission : null
    return res.status(admission?.replayed ? 200 : 201).json({
      data: admission ? runtimeInstance.runtimeInstance : runtimeInstance,
      meta: { requestId: req.requestId, version: 'v1', ...(admission ? { admission } : {}) },
    })
  } catch (err) {
    if (err?.status && err?.code) {
      return res.status(err.status).json(buildRuntimeInstanceErrorResponse(req, err))
    }
    return next(err)
  }
}

export const listRuntimeInstances = async (req, res, next) => {
  try {
    const { data, meta } = await listRuntimeInstanceRecords({
      scopes: req.scopes,
      query: req.query,
    })

    return res.status(200).json({
      data,
      meta: {
        ...meta,
        requestId: req.requestId,
        version: 'v1',
      },
    })
  } catch (err) {
    if (err?.status && err?.code) {
      return res.status(err.status).json(buildRuntimeInstanceErrorResponse(req, err))
    }
    return next(err)
  }
}

export const getRuntimeInstance = async (req, res, next) => {
  try {
    const runtimeInstance = await getRuntimeInstanceRecord({
      scopes: req.scopes,
      runtimeInstanceId: req.params.runtimeInstanceId,
    })

    return res.status(200).json({
      data: runtimeInstance,
      meta: { requestId: req.requestId, version: 'v1' },
    })
  } catch (err) {
    if (err?.status && err?.code) {
      return res.status(err.status).json(buildRuntimeInstanceErrorResponse(req, err))
    }
    return next(err)
  }
}

const sendRuntimeStateRead = async ({ req, res, next, read }) => {
  try {
    const data = await read()
    return res.status(200).json({
      data,
      meta: { requestId: req.requestId, version: 'v1', storage: 'runtime-state-v2-read-only' },
    })
  } catch (err) {
    if (err?.status && err?.code) {
      return res.status(err.status).json(buildRuntimeInstanceErrorResponse(req, err))
    }
    return next(err)
  }
}

export const buildRuntimeStateRequestScopes = ({ scopes = {}, query = {} } = {}) => {
  const hasCustomerScopeQuery = Object.prototype.hasOwnProperty.call(query, 'customerId')
  const hasTenantScopeQuery = Object.prototype.hasOwnProperty.call(query, 'tenantId')
  const customerId = hasCustomerScopeQuery ? query.customerId : scopes.customer?._id
  const tenantId = hasTenantScopeQuery ? query.tenantId : scopes.tenant?._id
  const tenantCustomerId = hasCustomerScopeQuery
    ? query.customerId
    : scopes.tenant?.customerId
      ?? scopes.tenant?.customer?._id
      ?? scopes.customer?._id

  return {
    ...scopes,
    customer: {
      ...scopes.customer,
      _id: customerId,
    },
    tenant: {
      ...scopes.tenant,
      _id: tenantId,
      customerId: tenantCustomerId,
    },
  }
}

export const getRuntimeInstanceSummary = async (req, res, next) => {
  try {
    const runtimeInstance = await getRuntimeInstanceSummaryRecord({
      scopes: req.scopes,
      customerId: req.query.customerId,
      tenantId: req.query.tenantId,
      runtimeInstanceId: req.params.runtimeInstanceId,
    })

    return res.status(200).json({
      data: runtimeInstance,
      meta: { requestId: req.requestId, version: 'v1' },
    })
  } catch (err) {
    if (err?.status && err?.code) {
      return res.status(err.status).json(buildRuntimeInstanceErrorResponse(req, err))
    }
    return next(err)
  }
}

export const listRuntimeInstanceActivity = async (req, res, next) => {
  try {
    const { data, meta } = await listRuntimeInstanceActivityRecords({
      scopes: req.scopes,
      query: req.query,
    })

    return res.status(200).json({
      data,
      meta: {
        ...meta,
        requestId: req.requestId,
        version: 'v1',
      },
    })
  } catch (err) {
    if (err?.status && err?.code) {
      return res.status(err.status).json(buildRuntimeInstanceErrorResponse(req, err))
    }
    return next(err)
  }
}

export const listAvailableFrameworkPackages = async (req, res, next) => {
  try {
    const { data, meta } = await listAvailableFrameworkPackageRecords({
      scopes: req.scopes,
      query: { ...req.query, requestId: req.requestId },
    })

    return res.status(200).json({
      data,
      meta: {
        ...meta,
        requestId: req.requestId,
        version: 'v1',
      },
    })
  } catch (err) {
    if (err?.status && err?.code) {
      return res.status(err.status).json(buildRuntimeInstanceErrorResponse(req, err))
    }
    return next(err)
  }
}

const handleRuntimeReleaseChange = (operation) => async (req, res, next) => {
  try {
    const receipt = await operation({
      actorUserId: req.context?.userId || req.userId,
      auditRequest: req,
      scopes: req.scopes,
      runtimeInstanceId: req.params.runtimeInstanceId,
      payload: req.body,
    })
    return res.status(200).json({ data: receipt, meta: { requestId: req.requestId, version: 'v1' } })
  } catch (err) {
    if (err?.status && err?.code) return res.status(err.status).json(buildRuntimeInstanceErrorResponse(req, err))
    return next(err)
  }
}

export const adoptRuntimeRelease = handleRuntimeReleaseChange(adoptRuntimeReleaseRecord)
export const rollbackRuntimeRelease = handleRuntimeReleaseChange(rollbackRuntimeReleaseRecord)

const getRuntimeStateRequestScopes = (req) => buildRuntimeStateRequestScopes({
  scopes: req.scopes,
  query: req.query,
})

export const getRuntimeStateBootstrap = async (req, res, next) => sendRuntimeStateRead({
  req,
  res,
  next,
  read: () => readRuntimeStateBootstrap({
    scopes: getRuntimeStateRequestScopes(req),
    runtimeInstanceId: req.params.runtimeInstanceId,
  }),
})

export const getRuntimeStateSectionSummary = async (req, res, next) => sendRuntimeStateRead({
  req,
  res,
  next,
  read: () => readRuntimeStateSectionSummary({
    scopes: getRuntimeStateRequestScopes(req),
    runtimeInstanceId: req.params.runtimeInstanceId,
    sectionKey: req.params.sectionKey,
    historyRevision: req.query.historyRevision,
  }),
})

export const getRuntimeStateEvidencePage = async (req, res, next) => sendRuntimeStateRead({
  req,
  res,
  next,
  read: () => listRuntimeStateEvidenceObjects({
    scopes: getRuntimeStateRequestScopes(req),
    runtimeInstanceId: req.params.runtimeInstanceId,
    page: req.query.page,
    pageSize: req.query.pageSize,
    reviewStatus: req.query.reviewStatus,
    acceptanceState: req.query.acceptanceState,
    sourceId: req.query.sourceId,
    evidenceObjectId: req.query.evidenceObjectId,
    search: req.query.search,
  }),
})

export const getRuntimeStateSourceSummary = async (req, res, next) => sendRuntimeStateRead({
  req, res, next,
  read: () => readRuntimeStateSourceSummary({ scopes: getRuntimeStateRequestScopes(req),
    runtimeInstanceId: req.params.runtimeInstanceId }),
})

export const getRuntimeStateEvidenceInventory = async (req, res, next) => sendRuntimeStateRead({
  req, res, next,
  read: () => readRuntimeStateEvidenceInventory({ scopes: getRuntimeStateRequestScopes(req),
    runtimeInstanceId: req.params.runtimeInstanceId }),
})

export const getRuntimeStateDiscoveryHealth = async (req, res, next) => sendRuntimeStateRead({
  req, res, next,
  read: () => readRuntimeStateDiscoveryHealth({ scopes: getRuntimeStateRequestScopes(req),
    runtimeInstanceId: req.params.runtimeInstanceId }),
})

export const getRuntimeStateLockBasis = async (req, res, next) => sendRuntimeStateRead({
  req, res, next,
  read: () => readRuntimeStateLockBasis({ scopes: getRuntimeStateRequestScopes(req),
    runtimeInstanceId: req.params.runtimeInstanceId }),
})

export const getRuntimeStateContradictionHistory = async (req, res, next) => sendRuntimeStateRead({
  req, res, next,
  read: () => readRuntimeStateContradictionHistory({ scopes: getRuntimeStateRequestScopes(req),
    runtimeInstanceId: req.params.runtimeInstanceId, findingId: req.query.findingId,
    page: req.query.page, pageSize: req.query.pageSize }),
})

export const getRuntimeStateFindings = async (req, res, next) => sendRuntimeStateRead({ req, res, next,
  read: () => readRuntimeStateFindings({ scopes: getRuntimeStateRequestScopes(req), runtimeInstanceId: req.params.runtimeInstanceId,
    ...Object.fromEntries(['search', 'type', 'population', 'sort', 'page', 'pageSize'].map(field => [field, req.query[field]])) }),
})

export const getRuntimeStateSourceRegistry = async (req, res, next) => sendRuntimeStateRead({
  req, res, next,
  read: () => listRuntimeStateSources({
    scopes: getRuntimeStateRequestScopes(req), runtimeInstanceId: req.params.runtimeInstanceId,
    page: req.query.page, pageSize: req.query.pageSize, search: req.query.search,
    sourceId: req.query.sourceId, sourceType: req.query.sourceType,
  }),
})

export const getRuntimeStateGraphManifest = async (req, res, next) => sendRuntimeStateRead({
  req,
  res,
  next,
  read: () => readRuntimeStateGraphManifest({
    scopes: getRuntimeStateRequestScopes(req),
    runtimeInstanceId: req.params.runtimeInstanceId,
  }),
})

export const getRuntimeStateGraphProjection = async (req, res, next) => sendRuntimeStateRead({
  req,
  res,
  next,
  read: () => readRuntimeStateGraphProjection({
    scopes: getRuntimeStateRequestScopes(req),
    runtimeInstanceId: req.params.runtimeInstanceId,
  }),
})

export const getRuntimeStateGraphNeighbourhood = async (req, res, next) => sendRuntimeStateRead({
  req, res, next,
  read: () => readRuntimeStateGraphNeighbourhood({
    scopes: getRuntimeStateRequestScopes(req), runtimeInstanceId: req.params.runtimeInstanceId,
    nodeId: req.query.nodeId, evidenceObjectId: req.query.evidenceObjectId,
    mode: req.query.mode, graphHash: req.query.graphHash,
    ...(req.query.afterEdgeKey ? { afterEdgeKey: req.query.afterEdgeKey } : {}),
  }),
})

export const getRuntimeStateOutcomeHandoffReadiness = async (req, res, next) => sendRuntimeStateRead({
  req,
  res,
  next,
  read: () => readRuntimeStateOutcomeHandoffReadiness({
    scopes: getRuntimeStateRequestScopes(req),
    runtimeInstanceId: req.params.runtimeInstanceId,
  }),
})

export const getRuntimeRenderer = async (req, res, next) => {
  try {
    const hasRequestedScope = Object.prototype.hasOwnProperty.call(req.query || {}, 'customerId')
      || Object.prototype.hasOwnProperty.call(req.query || {}, 'tenantId')
    const renderer = await getRuntimeRendererProjection({
      scopes: hasRequestedScope ? getRuntimeStateRequestScopes(req) : req.scopes,
      runtimeInstanceId: req.params.runtimeInstanceId,
    })

    return res.status(200).json({
      data: renderer,
      meta: {
        requestId: req.requestId,
        renderTraceId: renderer.diagnostics?.renderTraceId,
        version: 'v1',
      },
    })
  } catch (err) {
    if (err?.status && err?.code) {
      return res.status(err.status).json(buildRuntimeInstanceErrorResponse(req, err))
    }
    return next(err)
  }
}

export const getRuntimeTruthQuality = async (req, res, next) => {
  try {
    const truthQuality = await getRuntimeTruthQualityProjection({
      actorUserId: req.context?.userId || req.userId,
      auditRequest: req,
      scopes: req.scopes,
      runtimeInstanceId: req.params.runtimeInstanceId,
    })

    return res.status(200).json({
      data: truthQuality,
      meta: { requestId: req.requestId, version: 'v1' },
    })
  } catch (err) {
    if (err?.status && err?.code) {
      return res.status(err.status).json(buildRuntimeInstanceErrorResponse(req, err))
    }
    return next(err)
  }
}

export const createGovernedReasoningExecution = async (req, res, next) => {
  try {
    const execution = await createGovernedReasoningExecutionRecord({
      actorUserId: req.context?.userId || req.userId,
      auditRequest: req,
      payload: req.body,
      runtimeInstanceId: req.params.runtimeInstanceId,
      scopes: req.scopes,
    })
    assertNormalOutcomeRuntime(execution)

    return res.status(201).json({
      data: execution,
      meta: { requestId: req.requestId, version: 'v1' },
    })
  } catch (err) {
    if (err?.status && err?.code) {
      return res.status(err.status).json(buildRuntimeInstanceErrorResponse(req, err))
    }
    return next(err)
  }
}

export const getGovernedReasoningExecution = async (req, res, next) => {
  try {
    const execution = await getGovernedReasoningExecutionRecord({
      executionId: req.params.executionId,
      runtimeInstanceId: req.params.runtimeInstanceId,
      scopes: req.scopes,
    })
    assertNormalOutcomeRuntime(execution)

    return res.status(200).json({
      data: execution,
      meta: { requestId: req.requestId, version: 'v1' },
    })
  } catch (err) {
    if (err?.status && err?.code) {
      return res.status(err.status).json(buildRuntimeInstanceErrorResponse(req, err))
    }
    return next(err)
  }
}

export const mutateRuntimeState = async (req, res, next) => {
  try {
    const mutation = await mutateRuntimeStateRecord({
      actorUserId: req.context?.userId || req.userId,
      auditRequest: req,
      scopes: req.scopes,
      runtimeInstanceId: req.params.runtimeInstanceId,
      payload: req.body,
    })

    return res.status(200).json({
      data: mutation,
      meta: { requestId: req.requestId, version: 'v1' },
    })
  } catch (err) {
    if (err?.status && err?.code) {
      return res.status(err.status).json(buildRuntimeInstanceErrorResponse(req, err))
    }
    return next(err)
  }
}

export const updateRuntimeDiscoveryInputs = async (req, res, next) => {
  try {
    const discovery = await updateRuntimeDiscoveryInputsRecord({
      actorUserId: req.context?.userId || req.userId,
      auditRequest: req,
      scopes: req.body?.customerSuppliedResearch !== undefined || process.env.FS006_ORIGINAL_FIXTURE_ENABLED === 'true'
        ? buildRuntimeStateRequestScopes({ scopes: req.scopes, query: req.query }) : req.scopes,
      runtimeInstanceId: req.params.runtimeInstanceId,
      payload: req.body,
    })

    return res.status(200).json({
      data: discovery,
      meta: { requestId: req.requestId, version: 'v1' },
    })
  } catch (err) {
    if (err?.status && err?.code) {
      return res.status(err.status).json(buildRuntimeInstanceErrorResponse(req, err))
    }
    return next(err)
  }
}

export const acceptRuntimeDiscovery = async (req, res, next) => {
  try {
    const discovery = await acceptRuntimeDiscoveryRecord({
      actorUserId: req.context?.userId || req.userId,
      auditRequest: req,
      scopes: req.scopes,
      runtimeInstanceId: req.params.runtimeInstanceId,
      payload: req.body,
    })

    return res.status(200).json({
      data: discovery,
      meta: { requestId: req.requestId, version: 'v1' },
    })
  } catch (err) {
    if (err?.status && err?.code) {
      return res.status(err.status).json(buildRuntimeInstanceErrorResponse(req, err))
    }
    return next(err)
  }
}

export const getRuntimeDiscoveryContradictions = async (req, res, next) => {
  try {
    const data = await getRuntimeDiscoveryContradictionsRecord({
      actorUserId: req.context?.userId || req.userId,
      scopes: req.scopes, runtimeInstanceId: req.params.runtimeInstanceId,
    })
    return res.status(200).json({ data, meta: { requestId: req.requestId, version: 'v1' } })
  } catch (err) {
    if (err?.status && err?.code) return res.status(err.status).json(buildRuntimeInstanceErrorResponse(req, err))
    return next(err)
  }
}

export const reviewRuntimeDiscoveryContradiction = async (req, res, next) => {
  try {
    const data = await reviewRuntimeDiscoveryContradictionRecord({
      actorUserId: req.context?.userId || req.userId, auditRequest: req,
      scopes: req.scopes, runtimeInstanceId: req.params.runtimeInstanceId,
      contradictionId: req.params.contradictionId, payload: req.body,
    })
    return res.status(200).json({ data, meta: { requestId: req.requestId, version: 'v1' } })
  } catch (err) {
    if (err?.status && err?.code) return res.status(err.status).json(buildRuntimeInstanceErrorResponse(req, err))
    return next(err)
  }
}

export const reviewRuntimeDiscoveryEvidence = async (req, res, next) => {
  try {
    const discovery = await reviewRuntimeDiscoveryEvidenceRecord({
      actorUserId: req.context?.userId || req.userId,
      auditRequest: req,
      evidenceObjectId: req.params.evidenceObjectId,
      scopes: req.scopes,
      runtimeInstanceId: req.params.runtimeInstanceId,
      payload: req.body,
    })

    return res.status(200).json({
      data: discovery,
      meta: { requestId: req.requestId, version: 'v1' },
    })
  } catch (err) {
    if (err?.status && err?.code) {
      return res.status(err.status).json(buildRuntimeInstanceErrorResponse(req, err))
    }
    return next(err)
  }
}

export const recordRuntimeEvidenceDraftQualification = async (req, res, next) => {
  try {
    const data = await recordRuntimeEvidenceDraftQualificationRecord({ actorUserId: req.context?.userId || req.userId,
      auditRequest: req, scopes: req.scopes, runtimeInstanceId: req.params.runtimeInstanceId,
      evidenceObjectId: req.params.evidenceObjectId, payload: req.body })
    return res.status(200).json({ data, meta: { requestId: req.requestId, version: 'v1' } })
  } catch (error) {
    if (error?.status && error?.code) return res.status(error.status).json(buildRuntimeInstanceErrorResponse(req, error))
    return next(error)
  }
}

export const recordRuntimeSourceVerification = async (req, res, next) => {
  try {
    const data = await recordRuntimeSourceVerificationRecord({ actorUserId: req.context?.userId || req.userId,
      auditRequest: req, scopes: req.scopes, runtimeInstanceId: req.params.runtimeInstanceId,
      sourceId: req.params.sourceId, payload: req.body })
    return res.status(200).json({ data, meta: { requestId: req.requestId, version: 'v1' } })
  } catch (error) {
    if (error?.status && error?.code) return res.status(error.status).json(buildRuntimeInstanceErrorResponse(req, error))
    return next(error)
  }
}

export const updateRuntimeSectionEvidence = async (req, res, next) => {
  try {
    const sectionEvidence = await updateRuntimeSectionEvidenceRecord({
      actorUserId: req.context?.userId || req.userId,
      auditRequest: req,
      scopes: req.scopes,
      runtimeInstanceId: req.params.runtimeInstanceId,
      payload: req.body,
    })

    return res.status(200).json({
      data: sectionEvidence,
      meta: { requestId: req.requestId, version: 'v1' },
    })
  } catch (err) {
    if (err?.status && err?.code) {
      return res.status(err.status).json(buildRuntimeInstanceErrorResponse(req, err))
    }
    return next(err)
  }
}

export const reviewRuntimeSectionEvidence = async (req, res, next) => {
  try {
    const sectionEvidence = await reviewRuntimeSectionEvidenceRecord({
      actorUserId: req.context?.userId || req.userId,
      auditRequest: req,
      evidenceObjectId: req.params.evidenceObjectId,
      scopes: req.scopes,
      runtimeInstanceId: req.params.runtimeInstanceId,
      payload: req.body,
    })

    return res.status(200).json({
      data: sectionEvidence,
      meta: { requestId: req.requestId, version: 'v1' },
    })
  } catch (err) {
    if (err?.status && err?.code) {
      return res.status(err.status).json(buildRuntimeInstanceErrorResponse(req, err))
    }
    return next(err)
  }
}

export const reviewAllRuntimeSectionEvidence = async (req, res, next) => {
  try {
    const sectionEvidence = await reviewAllRuntimeSectionEvidenceRecord({
      actorUserId: req.context?.userId || req.userId,
      auditRequest: req,
      scopes: req.scopes,
      runtimeInstanceId: req.params.runtimeInstanceId,
      payload: req.body,
    })

    return res.status(200).json({
      data: sectionEvidence,
      meta: { requestId: req.requestId, version: 'v1' },
    })
  } catch (err) {
    if (err?.status && err?.code) {
      return res.status(err.status).json(buildRuntimeInstanceErrorResponse(req, err))
    }
    return next(err)
  }
}

export const clearRuntimeSectionEvidence = async (req, res, next) => {
  try {
    const sectionEvidence = await clearRuntimeSectionEvidenceRecord({
      actorUserId: req.context?.userId || req.userId,
      auditRequest: req,
      scopes: req.scopes,
      runtimeInstanceId: req.params.runtimeInstanceId,
      payload: req.body,
    })

    return res.status(200).json({
      data: sectionEvidence,
      meta: { requestId: req.requestId, version: 'v1' },
    })
  } catch (err) {
    if (err?.status && err?.code) {
      return res.status(err.status).json(buildRuntimeInstanceErrorResponse(req, err))
    }
    return next(err)
  }
}

export const resetRuntimeDiscovery = async (req, res, next) => {
  try {
    const discovery = await resetRuntimeDiscoveryRecord({
      actorUserId: req.context?.userId || req.userId,
      auditRequest: req,
      scopes: req.scopes,
      runtimeInstanceId: req.params.runtimeInstanceId,
      payload: req.body,
    })

    return res.status(200).json({
      data: discovery,
      meta: { requestId: req.requestId, version: 'v1' },
    })
  } catch (err) {
    if (err?.status && err?.code) {
      return res.status(err.status).json(buildRuntimeInstanceErrorResponse(req, err))
    }
    return next(err)
  }
}

export const getRuntimeEvidence = async (req, res, next) => {
  try {
    const evidence = await getRuntimeDiscoveryEvidenceRecord({
      actorUserId: req.context?.userId || req.userId,
      scopes: req.scopes,
      runtimeInstanceId: req.params.runtimeInstanceId,
    })

    return res.status(200).json({
      data: evidence,
      meta: { requestId: req.requestId, version: 'v1' },
    })
  } catch (err) {
    if (err?.status && err?.code) {
      return res.status(err.status).json(buildRuntimeInstanceErrorResponse(req, err))
    }
    return next(err)
  }
}

export const rebuildRuntimeIntelligenceGraph = async (req, res, next) => {
  try {
    const graph = await rebuildRuntimeIntelligenceGraphRecord({
      actorUserId: req.context?.userId || req.userId,
      auditRequest: req,
      scopes: req.scopes,
      runtimeInstanceId: req.params.runtimeInstanceId,
      payload: req.body,
    })

    return res.status(200).json({
      data: graph,
      meta: { requestId: req.requestId, version: 'v1' },
    })
  } catch (err) {
    if (err?.status && err?.code) {
      return res.status(err.status).json(buildRuntimeInstanceErrorResponse(req, err))
    }
    return next(err)
  }
}

export const getRuntimeIntelligenceGraph = async (req, res, next) => {
  try {
    const graph = await getRuntimeIntelligenceGraphRecord({
      scopes: req.scopes,
      runtimeInstanceId: req.params.runtimeInstanceId,
    })

    return res.status(200).json({
      data: graph,
      meta: { requestId: req.requestId, version: 'v1' },
    })
  } catch (err) {
    if (err?.status && err?.code) {
      return res.status(err.status).json(buildRuntimeInstanceErrorResponse(req, err))
    }
    return next(err)
  }
}

export const getRuntimeIntelligenceGraphHealth = async (req, res, next) => {
  try {
    const graph = await getRuntimeIntelligenceGraphHealthRecord({
      scopes: req.scopes,
      runtimeInstanceId: req.params.runtimeInstanceId,
    })

    return res.status(200).json({
      data: graph,
      meta: { requestId: req.requestId, version: 'v1' },
    })
  } catch (err) {
    if (err?.status && err?.code) {
      return res.status(err.status).json(buildRuntimeInstanceErrorResponse(req, err))
    }
    return next(err)
  }
}

export const getRuntimeIntelligenceGraphCoverage = async (req, res, next) => {
  try {
    const graph = await getRuntimeIntelligenceGraphCoverageRecord({
      scopes: req.scopes,
      runtimeInstanceId: req.params.runtimeInstanceId,
    })

    return res.status(200).json({
      data: graph,
      meta: { requestId: req.requestId, version: 'v1' },
    })
  } catch (err) {
    if (err?.status && err?.code) {
      return res.status(err.status).json(buildRuntimeInstanceErrorResponse(req, err))
    }
    return next(err)
  }
}

export const getRuntimeIntelligenceGraphQuery = async (req, res, next) => {
  try {
    const graph = await getRuntimeIntelligenceGraphQueryRecord({
      queryType: req.params.queryType,
      scopes: req.scopes,
      runtimeInstanceId: req.params.runtimeInstanceId,
    })

    return res.status(200).json({
      data: graph,
      meta: { requestId: req.requestId, version: 'v1' },
    })
  } catch (err) {
    if (err?.status && err?.code) {
      return res.status(err.status).json(buildRuntimeInstanceErrorResponse(req, err))
    }
    return next(err)
  }
}

export const getRuntimeIntelligenceGraphNodeLineage = async (req, res, next) => {
  try {
    const lineage = await getRuntimeIntelligenceGraphNodeLineageRecord({
      nodeId: req.params.nodeId,
      scopes: req.scopes,
      runtimeInstanceId: req.params.runtimeInstanceId,
    })

    return res.status(200).json({
      data: lineage,
      meta: { requestId: req.requestId, version: 'v1' },
    })
  } catch (err) {
    if (err?.status && err?.code) {
      return res.status(err.status).json(buildRuntimeInstanceErrorResponse(req, err))
    }
    return next(err)
  }
}

export const getRuntimeIntelligenceGraphSectionDependencies = async (req, res, next) => {
  try {
    const dependencies = await getRuntimeIntelligenceGraphSectionDependenciesRecord({
      scopes: req.scopes,
      runtimeInstanceId: req.params.runtimeInstanceId,
      sectionKey: req.params.sectionKey,
    })

    return res.status(200).json({
      data: dependencies,
      meta: { requestId: req.requestId, version: 'v1' },
    })
  } catch (err) {
    if (err?.status && err?.code) {
      return res.status(err.status).json(buildRuntimeInstanceErrorResponse(req, err))
    }
    return next(err)
  }
}

export const acceptRuntimeSection = async (req, res, next) => {
  try {
    const section = await acceptRuntimeSectionRecord({
      actorUserId: req.context?.userId || req.userId,
      auditRequest: req,
      scopes: req.scopes,
      runtimeInstanceId: req.params.runtimeInstanceId,
      payload: req.body,
    })

    return res.status(200).json({
      data: section,
      meta: { requestId: req.requestId, version: 'v1' },
    })
  } catch (err) {
    if (err?.status && err?.code) {
      return res.status(err.status).json(buildRuntimeInstanceErrorResponse(req, err))
    }
    return next(err)
  }
}

export const getRuntimeOutputLab = async (req, res, next) => {
  try {
    const outputLab = await getRuntimeOutputLabRecord({
      scopes: req.scopes,
      runtimeInstanceId: req.params.runtimeInstanceId,
    })

    return res.status(200).json({
      data: outputLab,
      meta: { requestId: req.requestId, version: 'v1' },
    })
  } catch (err) {
    if (err?.status && err?.code) {
      return res.status(err.status).json(buildRuntimeInstanceErrorResponse(req, err))
    }
    return next(err)
  }
}

const publicOutcomePlanningCodes = new Set([
  'OUTCOME_PLANNING_RECEIPT_UNAVAILABLE', 'OUTCOME_PLANNING_RECEIPT_INVALID',
  'OUTCOME_PLANNING_UNAUTHORIZED', 'OUTCOME_PLANNING_SCOPE_MISMATCH',
  'OUTCOME_PLANNING_SESSION_MISMATCH', 'OUTCOME_PLANNING_ANSWER_REQUIRED',
  'OUTCOME_PLANNING_PREDECESSOR_REQUIRED', 'OUTCOME_PLANNING_EXPLICIT_RERESOLUTION_REQUIRED',
  'OUTCOME_PLANNING_CONFIRMATION_REQUIRED', 'OUTCOME_PLANNING_IDENTITY_INVALID',
  'OUTCOME_PLANNING_TRUTH_BLOCKED',
])
const sourceProposalFailureFields = new Map([
  ['CONFIGURATION_INVALID', [undefined]], ['CONTEXT_INVALID', [undefined, 'context']],
  ['OUTPUT_INVALID', [undefined, 'assignments', 'narrative', 'requestUse', 'omissions', 'coverage']],
  ['NARRATIVE_BUDGET', ['narrative', 'narrativeTotal']], ['DESCRIPTOR_BUDGET', ['proposal']],
  ['PROVIDER_REJECTED', [undefined, 'response']], ['RESPONSE_INVALID', [undefined, 'response']],
  ['RESPONSE_TOO_LARGE', [undefined, 'response']], ['TIMEOUT', [undefined]], ['RESPONSE_UNAVAILABLE', [undefined]],
])
const projectSourceProposalFailure = error => {
  if (error?.status !== 503 || error?.code !== 'OUTCOME_SOURCE_ASSERTION_PROPOSAL_UNAVAILABLE') return null
  const { reason, field, observedBytes, maxBytes } = error.details || {}
  if (!sourceProposalFailureFields.get(reason)?.includes(field)) return null
  const diagnostic = { reason, ...(field ? { field } : {}) }
  const expectedLimit = reason === 'DESCRIPTOR_BUDGET' ? 4000
    : reason === 'NARRATIVE_BUDGET' ? field === 'narrative' ? 600 : 1200 : null
  if (expectedLimit && maxBytes === expectedLimit && Number.isSafeInteger(observedBytes)
    && observedBytes > expectedLimit && observedBytes <= 1000000) {
    diagnostic.observedBytes = observedBytes
    diagnostic.maxBytes = expectedLimit
  }
  return diagnostic
}
const outcomePlanningHandler = (operation) => async (req, res) => {
  try {
    const data = await operation({ actorUserId: req.context?.userId || req.userId, scopes: req.scopes,
      runtimeInstanceId: req.params.runtimeInstanceId, requestId: req.params.requestId,
      planId: req.params.planId, payload: req.body || {} })
    return res.status(200).json({ data, meta: { requestId: req.requestId, version: 'v1' } })
  } catch (error) {
    // Never expose underlying resolver diagnostics, database identities or receipts.
    if (![401, 403, 404, 409, 422, 503].includes(error?.status) || !error?.code) {
      ;(req.log || logger).error({ err: error, requestId: req.requestId }, 'Outcome Studio planning failed unexpectedly')
      return res.status(500).json({ error: {
        code: 'OUTCOME_PLANNING_UNAVAILABLE',
        message: 'Outcome planning is temporarily unavailable. Retry after the required evidence is available.',
        details: { reason: 'OUTCOME_PLANNING_UNAVAILABLE', execution: { status: 'BLOCKED', canExecute: false } },
      }, meta: { requestId: req.requestId, version: 'v1' } })
    }
    const status = error.status
    const code = publicOutcomePlanningCodes.has(error?.code)
      ? error.code : 'OUTCOME_PLANNING_UNAVAILABLE'
    const sourceProposal = projectSourceProposalFailure(error)
    return res.status(status).json({ error: { code, message: 'Outcome planning is blocked. Check the request or retry after the required evidence is available.',
      details: { reason: code, execution: { status: 'BLOCKED', canExecute: false },
        ...(sourceProposal ? { sourceProposal } : {}) } }, meta: { requestId: req.requestId, version: 'v1' } })
  }
}
export const planRuntimeOutcomeRequest = outcomePlanningHandler(planOutcomeStudioRequest)
export const confirmRuntimeOutcomeRequestPlan = outcomePlanningHandler(confirmOutcomeStudioRequestPlan)
export const retrieveRuntimeOutcomeRequestPlan = outcomePlanningHandler(retrieveOutcomeStudioRequestPlan)

export const getRuntimeOutputLabDefinitions = async (req, res, next) => {
  try {
    const definitions = await getRuntimeOutputLabDefinitionsRecord()

    return res.status(200).json({
      data: definitions,
      meta: { requestId: req.requestId, version: 'v1' },
    })
  } catch (err) {
    if (err?.status && err?.code) {
      return res.status(err.status).json(buildRuntimeInstanceErrorResponse(req, err))
    }
    return next(err)
  }
}

export const getRuntimeOutputLabReadiness = async (req, res, next) => {
  try {
    const readiness = await getRuntimeOutputLabReadinessRecord({
      scopes: req.scopes,
      runtimeInstanceId: req.params.runtimeInstanceId,
    })

    return res.status(200).json({
      data: readiness,
      meta: { requestId: req.requestId, version: 'v1' },
    })
  } catch (err) {
    if (err?.status && err?.code) {
      return res.status(err.status).json(buildRuntimeInstanceErrorResponse(req, err))
    }
    return next(err)
  }
}

export const getRuntimeOutcomeStudio = async (req, res, next) => {
  try {
    const outcomeStudio = await getRuntimeOutcomeStudioRecord({
      actorUserId: req.context?.userId || req.userId,
      auditRequest: req,
      scopes: req.scopes,
      runtimeInstanceId: req.params.runtimeInstanceId,
    })

    return res.status(200).json({
      data: outcomeStudio,
      meta: { requestId: req.requestId, version: 'v1' },
    })
  } catch (err) {
    if (err?.status && err?.code) {
      return res.status(err.status).json(buildRuntimeOutcomeErrorResponse(req, err))
    }
    return next(err)
  }
}

export const getRuntimeOutcomeStudioReadiness = async (req, res, next) => {
  try {
    const readiness = await getRuntimeOutcomeStudioReadinessRecord({
      actorUserId: req.user?._id || req.user?.id,
      auditRequest: req,
      scopes: req.scopes,
      runtimeInstanceId: req.params.runtimeInstanceId,
    })

    return res.status(200).json({
      data: readiness,
      meta: { requestId: req.requestId, version: 'v1' },
    })
  } catch (err) {
    if (err?.status && err?.code) {
      return res.status(err.status).json(buildRuntimeOutcomeErrorResponse(req, err))
    }
    return next(err)
  }
}

export const getRuntimeDiscoveryContractReadiness = async (req, res, next) => {
  try {
    const readinessResolver = req.app?.locals?.discoveryContractReadinessResolver
    if (typeof readinessResolver !== 'function') {
      return res.status(503).json({
        error: {
          code: 'DISCOVERY_CONTRACT_RESOLVER_UNAVAILABLE',
          message: 'Discovery Contract readiness is unavailable.',
          requestId: req.requestId,
        },
      })
    }

    const resolved = await readinessResolver({
      runtimeInstanceId: req.params.runtimeInstanceId,
      scopes: req.scopes,
    })
    if (!resolved) {
      return res.status(404).json({
        error: {
          code: 'RUNTIME_INSTANCE_NOT_FOUND',
          message: 'Runtime instance was not found.',
          requestId: req.requestId,
        },
      })
    }

    return res.status(200).json({
      data: resolved.proof,
      meta: { requestId: req.requestId, version: 'v1' },
    })
  } catch (err) {
    if (err?.status && err?.code) {
      return res.status(err.status).json(buildRuntimeOutcomeErrorResponse(req, err))
    }
    return next(err)
  }
}

export const getRuntimeOutcomeStudioCanonicalRevisionConsumption = async (req, res, next) => {
  try {
    const revisionResolver = req.app?.locals?.discoveryContractRevisionResolver
    const binding = await resolveOutcomeStudioCanonicalBinding({
      requestedRuntimeInstanceId: req.params.runtimeInstanceId,
      requestedRevisionId: req.params.revisionId,
      revisionResolver: typeof revisionResolver === 'function'
        ? (identity) => revisionResolver({ ...identity, scopes: req.scopes })
        : undefined,
    })

    if (binding.status !== 'READY') {
      return res.status(409).json({
        error: {
          code: 'DISCOVERY_CONTRACT_BINDING_BLOCKED',
          message: 'The exact locked canonical revision is not available for Outcome Studio consumption.',
          details: binding,
          requestId: req.requestId,
        },
      })
    }

    return res.status(200).json({
      data: binding,
      meta: { requestId: req.requestId, version: 'v1' },
    })
  } catch (err) {
    if (err?.status && err?.code) {
      return res.status(err.status).json(buildRuntimeOutcomeErrorResponse(req, err))
    }
    return next(err)
  }
}

export const getRuntimeCommercialStrategyDecisionPaperReadiness = async (req, res, next) => {
  try {
    const readinessPackage = await buildCommercialStrategyDecisionPaperRuntimeReadinessPackage({
      actorUserId: req.user?._id || req.user?.id,
      auditRequest: req,
      scopes: req.scopes,
      runtimeInstanceId: req.params.runtimeInstanceId,
      expectedRuntimeUpdatedAt: req.query.expectedRuntimeUpdatedAt,
      consumerIntent: {
        source: 'RUNTIME_OUTCOME_STUDIO_READINESS_ROUTE',
      },
      deps: req.app.locals.outcomeStudioReasoningDeps || {},
    })

    return res.status(200).json({
      data: readinessPackage,
      meta: { requestId: req.requestId, version: 'v1' },
    })
  } catch (err) {
    if (err?.status && err?.code) {
      return res.status(err.status).json(buildRuntimeOutcomeErrorResponse(req, err))
    }
    return next(err)
  }
}

export const getRuntimeOutcomeSession = async (req, res, next) => {
  try {
    const outcomeSession = await getRuntimeOutcomeSessionRecord({
      scopes: req.scopes,
      runtimeInstanceId: req.params.runtimeInstanceId,
      sessionId: req.params.sessionId,
    })

    return res.status(200).json({
      data: outcomeSession,
      meta: { requestId: req.requestId, version: 'v1' },
    })
  } catch (err) {
    if (err?.status && err?.code) {
      return res.status(err.status).json(buildRuntimeOutcomeErrorResponse(req, err))
    }
    return next(err)
  }
}

export const listRuntimeOutcomeSessionAssets = async (req, res, next) => {
  try {
    const outcomeAssets = await listRuntimeOutcomeSessionAssetsRecord({
      scopes: req.scopes,
      runtimeInstanceId: req.params.runtimeInstanceId,
      sessionId: req.params.sessionId,
    })

    return res.status(200).json({
      data: outcomeAssets,
      meta: { requestId: req.requestId, version: 'v1' },
    })
  } catch (err) {
    if (err?.status && err?.code) {
      return res.status(err.status).json(buildRuntimeOutcomeErrorResponse(req, err))
    }
    return next(err)
  }
}

export const getRuntimeOutcomeAsset = async (req, res, next) => {
  try {
    const outcomeAsset = await getRuntimeOutcomeAssetRecord({
      outcomeAssetId: req.params.outcomeAssetId,
      scopes: req.scopes,
      runtimeInstanceId: req.params.runtimeInstanceId,
    })

    return res.status(200).json({
      data: outcomeAsset,
      meta: { requestId: req.requestId, version: 'v1' },
    })
  } catch (err) {
    if (err?.status && err?.code) {
      return res.status(err.status).json(buildRuntimeOutcomeErrorResponse(req, err))
    }
    return next(err)
  }
}

export const getRuntimeOutcomeAssetVersion = async (req, res, next) => {
  try {
    const outcomeAssetVersion = await getRuntimeOutcomeAssetVersionRecord({
      outcomeAssetId: req.params.outcomeAssetId,
      outcomeAssetVersionId: req.params.outcomeAssetVersionId,
      scopes: req.scopes,
      runtimeInstanceId: req.params.runtimeInstanceId,
    })

    return res.status(200).json({
      data: outcomeAssetVersion,
      meta: { requestId: req.requestId, version: 'v1' },
    })
  } catch (err) {
    if (err?.status && err?.code) {
      return res.status(err.status).json(buildRuntimeOutcomeErrorResponse(req, err))
    }
    return next(err)
  }
}

export const getRuntimeOutcomeAssetPreview = async (req, res, next) => {
  try {
    const outcomeAssetPreview = await getRuntimeOutcomeAssetPreviewRecord({
      outcomeAssetId: req.params.outcomeAssetId,
      scopes: req.scopes,
      runtimeInstanceId: req.params.runtimeInstanceId,
    })

    return res.status(200).json({
      data: outcomeAssetPreview,
      meta: { requestId: req.requestId, version: 'v1' },
    })
  } catch (err) {
    if (err?.status && err?.code) {
      return res.status(err.status).json(buildRuntimeOutcomeErrorResponse(req, err))
    }
    return next(err)
  }
}

export const getRuntimeOutcomeDraftPreview = async (req, res, next) => {
  try {
    const outcomeDraftPreview = await getRuntimeOutcomeDraftPreviewRecord({
      draftId: req.params.draftId,
      scopes: req.scopes,
      runtimeInstanceId: req.params.runtimeInstanceId,
      sessionId: req.params.sessionId,
    })

    return res.status(200).json({
      data: outcomeDraftPreview,
      meta: { requestId: req.requestId, version: 'v1' },
    })
  } catch (err) {
    if (err?.status && err?.code) {
      return res.status(err.status).json(buildRuntimeOutcomeErrorResponse(req, err))
    }
    return next(err)
  }
}

export const getRuntimeOutcomeDraftCompare = async (req, res, next) => {
  try {
    const outcomeDraftCompare = await getRuntimeOutcomeDraftCompareRecord({
      draftId: req.params.draftId,
      scopes: req.scopes,
      runtimeInstanceId: req.params.runtimeInstanceId,
      sessionId: req.params.sessionId,
    })

    return res.status(200).json({
      data: outcomeDraftCompare,
      meta: { requestId: req.requestId, version: 'v1' },
    })
  } catch (err) {
    if (err?.status && err?.code) {
      return res.status(err.status).json(buildRuntimeOutcomeErrorResponse(req, err))
    }
    return next(err)
  }
}

export const publishRuntimeOutcomeAsset = async (req, res, next) => {
  try {
    const outcomeAsset = await publishRuntimeOutcomeAssetRecord({
      actorUserId: req.context?.userId || req.userId,
      auditRequest: req,
      outcomeAssetId: req.params.outcomeAssetId,
      scopes: req.scopes,
      runtimeInstanceId: req.params.runtimeInstanceId,
    })

    return res.status(200).json({
      data: outcomeAsset,
      meta: { requestId: req.requestId, version: 'v1' },
    })
  } catch (err) {
    if (err?.status && err?.code) {
      return res.status(err.status).json(buildRuntimeOutcomeErrorResponse(req, err))
    }
    return next(err)
  }
}

export const exportRuntimeOutcomeAsset = async (req, res, next) => {
  try {
    const outcomeAssetExport = await exportRuntimeOutcomeAssetRecord({
      actorUserId: req.context?.userId || req.userId,
      auditRequest: req,
      format: req.params.format,
      outcomeAssetId: req.params.outcomeAssetId,
      scopes: req.scopes,
      runtimeInstanceId: req.params.runtimeInstanceId,
    })

    return res.status(200).json({
      data: outcomeAssetExport,
      meta: { requestId: req.requestId, version: 'v1' },
    })
  } catch (err) {
    if (err?.status && err?.code) {
      return res.status(err.status).json(buildRuntimeOutcomeErrorResponse(req, err))
    }
    return next(err)
  }
}

export const renderRuntimeOutcomeAsset = async (req, res, next) => {
  try {
    const outcomeAssetRender = await renderRuntimeOutcomeAssetRecord({
      actorUserId: req.context?.userId || req.userId,
      auditRequest: req,
      format: req.params.format,
      outcomeAssetId: req.params.outcomeAssetId,
      scopes: req.scopes,
      runtimeInstanceId: req.params.runtimeInstanceId,
    })

    return res.status(201).json({
      data: outcomeAssetRender,
      meta: { requestId: req.requestId, version: 'v1' },
    })
  } catch (err) {
    if (err?.status && err?.code) {
      return res.status(err.status).json(buildRuntimeOutcomeErrorResponse(req, err))
    }
    return next(err)
  }
}

export const listRuntimeOutcomeAssetRenderOutputs = async (req, res, next) => {
  try {
    const renderOutputs = await listRuntimeOutcomeAssetRenderOutputsRecord({
      outcomeAssetId: req.params.outcomeAssetId,
      scopes: req.scopes,
      runtimeInstanceId: req.params.runtimeInstanceId,
    })

    return res.status(200).json({
      data: renderOutputs,
      meta: { requestId: req.requestId, version: 'v1' },
    })
  } catch (err) {
    if (err?.status && err?.code) {
      return res.status(err.status).json(buildRuntimeOutcomeErrorResponse(req, err))
    }
    return next(err)
  }
}

export const createRuntimeOutcomeSession = async (req, res, next) => {
  try {
    const outcomeSession = await createRuntimeOutcomeSessionRecord({
      actorUserId: req.context?.userId || req.userId,
      auditRequest: req,
      payload: req.body,
      scopes: req.scopes,
      runtimeInstanceId: req.params.runtimeInstanceId,
    })

    return res.status(201).json({
      data: outcomeSession,
      meta: { requestId: req.requestId, version: 'v1' },
    })
  } catch (err) {
    if (err?.status && err?.code) {
      return res.status(err.status).json(buildRuntimeOutcomeErrorResponse(req, err))
    }
    return next(err)
  }
}

export const createRuntimeOutcomeMessage = async (req, res, next) => {
  try {
    const outcomeMessage = await createRuntimeOutcomeMessageRecord({
      actorUserId: req.context?.userId || req.userId,
      auditRequest: req,
      payload: req.body,
      scopes: req.scopes,
      runtimeInstanceId: req.params.runtimeInstanceId,
      sessionId: req.params.sessionId,
    })

    return res.status(201).json({
      data: outcomeMessage,
      meta: { requestId: req.requestId, version: 'v1' },
    })
  } catch (err) {
    if (err?.status && err?.code) {
      return res.status(err.status).json(buildRuntimeOutcomeErrorResponse(req, err))
    }
    return next(err)
  }
}

export const generateRuntimeOutcomeResponse = async (req, res, next) => {
  try {
    const outcomeResponse = await generateRuntimeOutcomeResponseRecord({
      actorUserId: req.context?.userId || req.userId,
      auditRequest: req,
      allowReadyWithGaps: req.body?.allowReadyWithGaps,
      executionMode: req.app.locals.outcomeStudioReasoningDeps?.executionMode,
      arlMeaningReviewProviderAdapterFactory:
        req.app.locals.outcomeStudioReasoningDeps?.arlMeaningReviewProviderAdapterFactory,
      frameworkGuidanceProviderAdapterFactory:
        req.app.locals.outcomeStudioReasoningDeps?.frameworkGuidanceProviderAdapterFactory,
      providerAdapter: req.app.locals.outcomeStudioReasoningDeps?.providerAdapter,
      providerDescriptor: req.app.locals.outcomeStudioReasoningDeps?.providerDescriptor,
      renderedExpressionRlProviderAdapterFactory:
        req.app.locals.outcomeStudioReasoningDeps?.renderedExpressionRlProviderAdapterFactory,
      scopes: req.scopes,
      runtimeInstanceId: req.params.runtimeInstanceId,
      sessionId: req.params.sessionId,
      messageId: req.params.messageId,
      workingDraftProviderAdapterFactory:
        req.app.locals.outcomeStudioReasoningDeps?.workingDraftProviderAdapterFactory,
    })

    return res.status(200).json({
      data: outcomeResponse,
      meta: { requestId: req.requestId, version: 'v1' },
    })
  } catch (err) {
    if (err?.status && err?.code) {
      return res.status(err.status).json(buildRuntimeOutcomeErrorResponse(req, err))
    }
    return next(err)
  }
}

export const approveRuntimeOutcomeDraft = async (req, res, next) => {
  try {
    const approvedOutcomeDraft = await approveRuntimeOutcomeDraftRecord({
      actorUserId: req.context?.userId || req.userId,
      auditRequest: req,
      draftId: req.params.draftId,
      scopes: req.scopes,
      runtimeInstanceId: req.params.runtimeInstanceId,
      sessionId: req.params.sessionId,
    })

    return res.status(201).json({
      data: approvedOutcomeDraft,
      meta: { requestId: req.requestId, version: 'v1' },
    })
  } catch (err) {
    if (err?.status && err?.code) {
      return res.status(err.status).json(buildRuntimeOutcomeErrorResponse(req, err))
    }
    return next(err)
  }
}

export const reviseRuntimeOutcomeAsset = async (req, res, next) => {
  try {
    const revisedOutcomeAsset = await reviseRuntimeOutcomeAssetRecord({
      actorUserId: req.context?.userId || req.userId,
      auditRequest: req,
      outcomeAssetId: req.params.outcomeAssetId,
      scopes: req.scopes,
      runtimeInstanceId: req.params.runtimeInstanceId,
      sessionId: req.params.sessionId,
    })
    return res.status(201).json({ data: revisedOutcomeAsset })
  } catch (err) {
    if (err?.status && err?.code) {
      return res.status(err.status).json(buildRuntimeOutcomeErrorResponse(req, err))
    }
    return next(err)
  }
}

export const discardRuntimeOutcomeDraft = async (req, res, next) => {
  try {
    const discardedDraft = await discardRuntimeOutcomeDraftRecord({
      actorUserId: req.context?.userId || req.userId,
      auditRequest: req,
      draftId: req.params.draftId,
      expectedUpdatedAt: req.body.expectedUpdatedAt,
      scopes: req.scopes,
      runtimeInstanceId: req.params.runtimeInstanceId,
      sessionId: req.params.sessionId,
    })

    return res.status(200).json({
      data: { draft: discardedDraft },
      meta: { requestId: req.requestId, version: 'v1' },
    })
  } catch (err) {
    if (err?.status && err?.code) {
      return res.status(err.status).json(buildRuntimeOutcomeErrorResponse(req, err))
    }
    return next(err)
  }
}

export const updateRuntimeOutcomeSessionFromLatestTruth = async (req, res, next) => {
  try {
    const outcomeSession = await updateRuntimeOutcomeSessionFromLatestTruthRecord({
      actorUserId: req.context?.userId || req.userId,
      auditRequest: req,
      scopes: req.scopes,
      runtimeInstanceId: req.params.runtimeInstanceId,
      sessionId: req.params.sessionId,
    })

    return res.status(200).json({
      data: outcomeSession,
      meta: { requestId: req.requestId, version: 'v1' },
    })
  } catch (err) {
    if (err?.status && err?.code) {
      return res.status(err.status).json(buildRuntimeOutcomeErrorResponse(req, err))
    }
    return next(err)
  }
}

export const createRuntimeOutputRequest = async (req, res, next) => {
  try {
    const outputRequest = await createRuntimeOutputRequestRecord({
      actorUserId: req.context?.userId || req.userId,
      auditRequest: req,
      payload: req.body,
      scopes: req.scopes,
      runtimeInstanceId: req.params.runtimeInstanceId,
    })

    return res.status(201).json({
      data: outputRequest,
      meta: { requestId: req.requestId, version: 'v1' },
    })
  } catch (err) {
    if (err?.status && err?.code) {
      return res.status(err.status).json(buildRuntimeInstanceErrorResponse(req, err))
    }
    return next(err)
  }
}

export const getRuntimeOutputRequest = async (req, res, next) => {
  try {
    const outputRequest = await getRuntimeOutputRequestRecord({
      scopes: req.scopes,
      outputRequestId: req.params.outputRequestId,
      runtimeInstanceId: req.params.runtimeInstanceId,
    })

    return res.status(200).json({
      data: outputRequest,
      meta: { requestId: req.requestId, version: 'v1' },
    })
  } catch (err) {
    if (err?.status && err?.code) {
      return res.status(err.status).json(buildRuntimeInstanceErrorResponse(req, err))
    }
    return next(err)
  }
}

export const generateRuntimeOutputRequest = async (req, res, next) => {
  try {
    const outputAsset = await generateRuntimeOutputAssetRecord({
      actorUserId: req.context?.userId || req.userId,
      auditRequest: req,
      outputRequestId: req.params.outputRequestId,
      scopes: req.scopes,
      runtimeInstanceId: req.params.runtimeInstanceId,
    })

    return res.status(200).json({
      data: outputAsset,
      meta: { requestId: req.requestId, version: 'v1' },
    })
  } catch (err) {
    if (err?.status && err?.code) {
      return res.status(err.status).json(buildRuntimeInstanceErrorResponse(req, err))
    }
    return next(err)
  }
}

export const listRuntimeOutputAssets = async (req, res, next) => {
  try {
    const outputAssets = await listRuntimeOutputAssetsRecord({
      scopes: req.scopes,
      runtimeInstanceId: req.params.runtimeInstanceId,
    })

    return res.status(200).json({
      data: outputAssets,
      meta: { requestId: req.requestId, version: 'v1' },
    })
  } catch (err) {
    if (err?.status && err?.code) {
      return res.status(err.status).json(buildRuntimeInstanceErrorResponse(req, err))
    }
    return next(err)
  }
}

export const getRuntimeOutputAsset = async (req, res, next) => {
  try {
    const outputAsset = await getRuntimeOutputAssetRecord({
      scopes: req.scopes,
      outputAssetId: req.params.outputAssetId,
      runtimeInstanceId: req.params.runtimeInstanceId,
    })

    return res.status(200).json({
      data: outputAsset,
      meta: { requestId: req.requestId, version: 'v1' },
    })
  } catch (err) {
    if (err?.status && err?.code) {
      return res.status(err.status).json(buildRuntimeInstanceErrorResponse(req, err))
    }
    return next(err)
  }
}

export const publishRuntimeOutputAsset = async (req, res, next) => {
  try {
    const outputAsset = await publishRuntimeOutputAssetRecord({
      actorUserId: req.context?.userId || req.userId,
      auditRequest: req,
      outputAssetId: req.params.outputAssetId,
      scopes: req.scopes,
      runtimeInstanceId: req.params.runtimeInstanceId,
    })

    return res.status(200).json({
      data: outputAsset,
      meta: { requestId: req.requestId, version: 'v1' },
    })
  } catch (err) {
    if (err?.status && err?.code) {
      return res.status(err.status).json(buildRuntimeInstanceErrorResponse(req, err))
    }
    return next(err)
  }
}

export const exportRuntimeOutputAsset = async (req, res, next) => {
  try {
    const exportedAsset = await exportRuntimeOutputAssetRecord({
      format: req.params.format,
      scopes: req.scopes,
      outputAssetId: req.params.outputAssetId,
      runtimeInstanceId: req.params.runtimeInstanceId,
    })

    return res.status(200).json({
      data: exportedAsset,
      meta: { requestId: req.requestId, version: 'v1' },
    })
  } catch (err) {
    if (err?.status && err?.code) {
      return res.status(err.status).json(buildRuntimeInstanceErrorResponse(req, err))
    }
    return next(err)
  }
}

export const executeRuntimeAction = async (req, res, next) => {
  try {
    const hasRequestedScope = Object.prototype.hasOwnProperty.call(req.query || {}, 'customerId')
      || Object.prototype.hasOwnProperty.call(req.query || {}, 'tenantId')
    const action = await executeRuntimeActionRecord({
      actionKey: req.params.actionKey,
      actorUserId: req.context?.userId || req.userId,
      auditRequest: req,
      scopes: hasRequestedScope ? getRuntimeStateRequestScopes(req) : req.scopes,
      runtimeInstanceId: req.params.runtimeInstanceId,
      payload: req.body,
    })

    return res.status(200).json({
      data: action,
      meta: { requestId: req.requestId, version: 'v1' },
    })
  } catch (err) {
    if (err?.status && err?.code) {
      return res.status(err.status).json(buildRuntimeInstanceErrorResponse(req, err))
    }
    return next(err)
  }
}
import { submitPostLockEvidence } from '../services/postLockEvidenceIntakeService.js'
import { createPostLockReadBudget, readPostLockEvidenceState,
  assertPostLockReadResponseEnvelope } from '../services/postLockEvidenceReadStateService.js'
import { listPostLockEvidence, normalizePostLockEvidenceListError } from '../services/postLockEvidenceListService.js'
import { assertPostLockEvidenceListResponseEnvelope } from '../services/postLockEvidenceListContract.js'
import { readPostLockOperationalCapability, normalizePostLockOperationalCapabilityError } from '../services/postLockEvidenceOperationalCapabilityService.js'
import { assertPostLockOperationalCapabilityEnvelope } from '../services/postLockEvidenceOperationalCapabilityContract.js'

export const getRuntimePostLockOperationalCapability = async (req, res, next) => {
  res.set('Cache-Control', 'private, no-store')
  const readBudget = createPostLockReadBudget()
  try {
    const data = await readPostLockOperationalCapability({ scopes: getRuntimeStateRequestScopes(req),
      runtimeInstanceId: req.params.runtimeInstanceId, actorUserId: req.context?.userId || req.userId,
      capabilityVersion: req.query.capabilityVersion }, { readBudget })
    const response = { data, meta: { requestId: req.requestId, version: 'v1' } }
    readBudget.check()
    assertPostLockOperationalCapabilityEnvelope(response)
    readBudget.check()
    return res.status(200).json(response)
  } catch (caught) {
    const error = normalizePostLockOperationalCapabilityError(caught, readBudget)
    if (error?.status && error?.code) return res.status(error.status).json(buildRuntimeInstanceErrorResponse(req, error))
    return next(error)
  }
}

export const getRuntimePostLockEvidenceList = async (req, res, next) => {
  const readBudget = createPostLockReadBudget()
  try {
    const data = await listPostLockEvidence({ scopes: getRuntimeStateRequestScopes(req),
      runtimeInstanceId: req.params.runtimeInstanceId, query: req.query }, { readBudget })
    const response = { data, meta: { requestId: req.requestId, version: 'v1' } }
    readBudget.check()
    assertPostLockEvidenceListResponseEnvelope(response)
    readBudget.check()
    return res.status(200).json(response)
  } catch (caught) {
    const error = normalizePostLockEvidenceListError(caught, readBudget)
    if (error?.status && error?.code) return res.status(error.status).json(buildRuntimeInstanceErrorResponse(req, error))
    return next(error)
  }
}

const sendPostLockEvidence = async (req, res, next, write) => {
  try {
    const args = { scopes: buildRuntimeStateRequestScopes({ scopes: req.scopes, query: req.query }),
      runtimeInstanceId: req.params.runtimeInstanceId, submissionId: req.params.submissionId,
      actorUserId: req.context?.userId || req.userId, payload: req.body, auditRequest: req }
    const readBudget = write ? null : createPostLockReadBudget()
    const data = await (write ? submitPostLockEvidence(args) : readPostLockEvidenceState(args, { readBudget }))
    const response = { data, meta: { requestId: req.requestId, version: 'v1' } }
    if (readBudget) {
      readBudget.check()
      assertPostLockReadResponseEnvelope(response)
      readBudget.check()
    }
    return res.status(write && !data.replayed ? 201 : 200).json(response)
  } catch (error) {
    if (error?.status && error?.code) return res.status(error.status).json(buildRuntimeInstanceErrorResponse(req, error))
    return next(error)
  }
}
export const submitRuntimePostLockEvidence = (req, res, next) => sendPostLockEvidence(req, res, next, true)
export const getRuntimePostLockEvidence = (req, res, next) => sendPostLockEvidence(req, res, next, false)

import { recordPostLockImpactDecision, readPostLockImpactHistory } from '../services/postLockImpactDecisionService.js'
const sendPostLockImpact = async (req, res, next, write) => {
  try {
    const args = { scopes: buildRuntimeStateRequestScopes({ scopes: req.scopes, query: req.query }),
      runtimeInstanceId: req.params.runtimeInstanceId, submissionId: req.params.submissionId,
      actorUserId: req.context?.userId || req.userId, payload: req.body, auditRequest: req,
      afterSequence: req.query.afterSequence, limit: req.query.limit }
    const data = await (write ? recordPostLockImpactDecision(args) : readPostLockImpactHistory(args))
    return res.status(write && !data.replayed ? 201 : 200).json({ data, meta: { requestId: req.requestId, version: 'v1' } })
  } catch (error) {
    if (error?.status && error?.code) return res.status(error.status).json(buildRuntimeInstanceErrorResponse(req, error))
    return next(error)
  }
}
export const recordRuntimePostLockImpact = (req, res, next) => sendPostLockImpact(req, res, next, true)
export const getRuntimePostLockImpactHistory = (req, res, next) => sendPostLockImpact(req, res, next, false)
