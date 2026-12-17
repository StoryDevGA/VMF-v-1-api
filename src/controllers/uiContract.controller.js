import { isDeepStrictEqual } from 'node:util'
import UIContract, {
  UI_CONTRACT_SECTION_SOURCES,
  UI_CONTRACT_STATUSES,
} from '../models/UIContract.js'
import FrameworkPackage, { FRAMEWORK_PACKAGE_STATUSES } from '../models/FrameworkPackage.js'
import RuntimePathRegistry, { RUNTIME_PATH_REGISTRY_STATUSES } from '../models/RuntimePathRegistry.js'
import WorkflowPolicy, {
  WORKFLOW_POLICY_GOVERNED_ACTIONS,
  WORKFLOW_POLICY_STATUSES,
} from '../models/WorkflowPolicy.js'
import auditService from '../services/auditService.js'
import {
  buildInactiveFrameworkKeyMessage,
  buildUnknownFrameworkKeyMessage,
  resolveKnownFrameworkKeys,
} from '../services/frameworkRegistryService.js'
import { escapeRegex, serializeUserSummary } from '../utils/controllerUtils.js'
import {
  LOCKED_RUNTIME_CONTROL_EDIT_MESSAGE,
  RUNTIME_CONTROL_VERSION_STATUSES,
} from '../utils/runtimeControlVersioning.js'

const UI_CONTRACT_NOT_FOUND_MESSAGE = 'UI Contract was not found.'
const DUPLICATE_UI_CONTRACT_KEY_MESSAGE = 'UI Contract key must be unique.'
const LIFECYCLE_STAGE_PATH_KEY = 'framework_state.lifecycle.stage'
const KNOWN_GOVERNED_ACTION_VALUES = Object.values(WORKFLOW_POLICY_GOVERNED_ACTIONS)
const KNOWN_GOVERNED_ACTION_MESSAGE = KNOWN_GOVERNED_ACTION_VALUES.join(', ')

const toIdString = (value) => {
  if (!value) return null
  if (typeof value === 'string') return value
  if (value._id && typeof value._id.toString === 'function') return value._id.toString()
  if (typeof value.toString === 'function') return value.toString()
  return String(value)
}

const cloneAuditValue = (value) => {
  if (value === undefined) return value
  if (value === null) return null
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') return value
  return JSON.parse(JSON.stringify(value))
}

const buildActorSummary = (req) => {
  const actor = req.scopes?.user
  const id = toIdString(actor?.id || actor?._id || req.context?.userId || req.userId)
  if (!id) return null
  return {
    id,
    ...(actor?.name ? { name: actor.name } : {}),
    ...(actor?.email ? { email: actor.email } : {}),
  }
}

const normalizeOptionalText = (value) => {
  if (value === undefined || value === null) return null
  const normalized = String(value).trim()
  return normalized || null
}

const serializeUIContract = (uiContract, { fallbackUpdatedBy = null } = {}) => {
  const plain = typeof uiContract?.toJSON === 'function'
    ? uiContract.toJSON()
    : { ...uiContract }

  if (!plain.id && plain.stableId) plain.id = plain.stableId
  plain.resolvedAt = plain.resolvedAt ?? plain.updatedAt ?? plain.createdAt ?? null
  plain.deprecatedInVersion = normalizeOptionalText(plain.deprecatedInVersion)
  plain.lockedReason = normalizeOptionalText(plain.lockedReason)

  delete plain._id
  delete plain.__v
  delete plain.stableId

  const serializedUpdatedBy = serializeUserSummary(plain.updatedBy)
  plain.createdBy = serializeUserSummary(plain.createdBy)
  plain.updatedBy =
    (serializedUpdatedBy?.name || serializedUpdatedBy?.email)
      ? serializedUpdatedBy
      : (fallbackUpdatedBy || serializedUpdatedBy)

  return plain
}

const buildListFilter = ({ q, status, frameworkKey }) => {
  const filter = {}
  if (status) filter.status = status
  if (frameworkKey) filter.frameworkKeys = frameworkKey

  const normalizedQuery = String(q || '').trim()
  if (normalizedQuery) {
    const regex = new RegExp(escapeRegex(normalizedQuery), 'i')
    filter.$or = [
      { stableId: regex },
      { uiContractKey: regex },
      { name: regex },
      { description: regex },
      { frameworkKeys: regex },
      { compatibilityTags: regex },
      { sourcePackageKey: regex },
      { sourcePackageVersion: regex },
      { sourceFrameworkKey: regex },
      { 'sections.sectionKey': regex },
      { 'sections.runtimePath': regex },
      { 'sections.label': regex },
      { 'lifecycleStages.stageKey': regex },
      { 'lifecycleStages.label': regex },
      { 'actions.actionKey': regex },
      { 'actions.governedAction': regex },
      { 'actions.buttonLabel': regex },
    ]
  }

  return filter
}

const sendValidationFailed = (res, req, details, message = 'Please check the form for errors.') =>
  res.status(422).json({
    error: {
      code: 'VALIDATION_FAILED',
      message,
      details,
      requestId: req.requestId,
    },
  })

const sendConflict = (res, req, message, details = {}) =>
  res.status(409).json({
    error: {
      code: 'CONFLICT',
      message,
      ...(Object.keys(details).length > 0 ? { details } : {}),
      requestId: req.requestId,
    },
  })

const validateFrameworkKeys = async (frameworkKeys = []) => {
  const { missingKeys, inactiveKeys } = await resolveKnownFrameworkKeys(frameworkKeys, undefined, { requireActive: true })
  const details = {}
  if (missingKeys.length > 0) {
    details.frameworkKeys = buildUnknownFrameworkKeyMessage(missingKeys)
  } else if (inactiveKeys.length > 0) {
    details.frameworkKeys = buildInactiveFrameworkKeyMessage(inactiveKeys)
  }
  return details
}

const normalizeSectionKey = (value) => String(value || '').trim().toLowerCase()
const normalizeRuntimePath = (value) => String(value || '').trim()

const isCustomSection = (section = {}) =>
  section?.isCustom === true
  || String(section?.source || '').trim().toUpperCase() === UI_CONTRACT_SECTION_SOURCES.CUSTOM

const appendSectionIssue = (issues, issue) => {
  if (issue) issues.push(issue)
}

const validateUIContractSectionMapping = ({ sections = [], sourcePackage = null }) => {
  const details = {}
  const issues = []
  const uiSections = Array.isArray(sections) ? sections : []
  const packageBackedSections = uiSections.filter((section) => !isCustomSection(section))

  if (!sourcePackage) {
    if (packageBackedSections.length > 0) {
      details.sections = 'Package-backed UI Contract sections require a source package.'
    }
    return details
  }

  const packageSections = Array.isArray(sourcePackage.sections) ? sourcePackage.sections : []
  const packageSectionByKey = new Map()
  packageSections.forEach((section) => {
    const sectionKey = normalizeSectionKey(section?.sectionKey)
    if (sectionKey) packageSectionByKey.set(sectionKey, section)
  })

  const mappedSectionKeys = new Set()
  const emptyRuntimePathKeys = []
  const orphanedSectionKeys = []
  const runtimePathMismatches = []

  packageBackedSections.forEach((section) => {
    const sectionKey = normalizeSectionKey(section?.sectionKey)
    if (!sectionKey) return

    const runtimePath = normalizeRuntimePath(section?.runtimePath)
    if (!runtimePath) {
      emptyRuntimePathKeys.push(sectionKey)
      return
    }

    const packageSection = packageSectionByKey.get(sectionKey)
    if (!packageSection) {
      orphanedSectionKeys.push(sectionKey)
      return
    }

    const expectedRuntimePath = normalizeRuntimePath(packageSection?.runtimePath)
    if (runtimePath !== expectedRuntimePath) {
      runtimePathMismatches.push(`${sectionKey} expected ${expectedRuntimePath || '(empty)'}`)
      return
    }

    mappedSectionKeys.add(sectionKey)
  })

  const missingRequiredSectionKeys = packageSections
    .filter((section) => section?.required === true)
    .map((section) => normalizeSectionKey(section?.sectionKey))
    .filter((sectionKey) => sectionKey && !mappedSectionKeys.has(sectionKey))

  appendSectionIssue(
    issues,
    emptyRuntimePathKeys.length > 0
      ? `Package-backed UI Contract sections require runtime paths: ${emptyRuntimePathKeys.join(', ')}.`
      : '',
  )
  appendSectionIssue(
    issues,
    orphanedSectionKeys.length > 0
      ? `UI Contract sections must exist in the source package unless marked custom: ${orphanedSectionKeys.join(', ')}.`
      : '',
  )
  appendSectionIssue(
    issues,
    runtimePathMismatches.length > 0
      ? `UI Contract section runtime paths must match the source package: ${runtimePathMismatches.join(', ')}.`
      : '',
  )
  appendSectionIssue(
    issues,
    missingRequiredSectionKeys.length > 0
      ? `Required package sections must have mapped UI Contract sections: ${missingRequiredSectionKeys.join(', ')}.`
      : '',
  )

  if (issues.length > 0) {
    details.sections = issues.join(' ')
  }

  return details
}

const normalizeActionKey = (value) => String(value || '').trim().toUpperCase()

const validateUIContractLifecycleStages = async ({ lifecycleStages = [], frameworkKeys = [] } = {}) => {
  const visibleStages = (Array.isArray(lifecycleStages) ? lifecycleStages : [])
    .filter((stage) => stage?.isVisible !== false)
  if (visibleStages.length === 0) return {}

  const lifecycleRuntimePath = await RuntimePathRegistry.findOne({
    pathKey: LIFECYCLE_STAGE_PATH_KEY,
    status: RUNTIME_PATH_REGISTRY_STATUSES.ACTIVE,
    frameworkKeys: { $in: frameworkKeys },
  })
    .select('pathKey allowedValues')
    .lean()

  if (!lifecycleRuntimePath) {
    return {
      lifecycleStages: `Lifecycle stages require active Runtime Path "${LIFECYCLE_STAGE_PATH_KEY}".`,
    }
  }

  const allowedValues = new Set(
    (Array.isArray(lifecycleRuntimePath.allowedValues) ? lifecycleRuntimePath.allowedValues : [])
      .map((value) => normalizeActionKey(value))
      .filter(Boolean),
  )

  const invalidStageKeys = visibleStages
    .map((stage) => normalizeActionKey(stage?.stageKey))
    .filter((stageKey) => stageKey && !allowedValues.has(stageKey))

  return invalidStageKeys.length > 0
    ? {
        lifecycleStages:
          `Lifecycle stage keys must exist in Runtime Path "${LIFECYCLE_STAGE_PATH_KEY}": ${invalidStageKeys.join(', ')}.`,
      }
    : {}
}

const validateUIContractActions = async ({ actions = [], sourcePackage = null } = {}) => {
  const visibleActions = (Array.isArray(actions) ? actions : [])
    .filter((action) => action?.isVisible !== false)
  if (visibleActions.length === 0) return {}

  const policyKeys = [
    ...new Set(
      (Array.isArray(sourcePackage?.workflowBindings) ? sourcePackage.workflowBindings : [])
        .map((binding) => String(binding?.policyKey || '').trim().toLowerCase())
        .filter(Boolean),
    ),
  ]

  if (policyKeys.length === 0) return {}

  const workflowPolicies = await WorkflowPolicy.find({ key: { $in: policyKeys } })
    .select('key status governedAction')
    .lean()
  const policyKeyTokens = new Set(policyKeys.flatMap((policyKey) => [
    normalizeActionKey(policyKey),
    normalizeActionKey(policyKey).replace(/-/g, '_'),
  ]))
  const governedActionTokens = new Set(
    workflowPolicies
      .filter((policy) => policy.status === WORKFLOW_POLICY_STATUSES.ACTIVE)
      .map((policy) => normalizeActionKey(policy.governedAction))
      .filter(Boolean),
  )
  // Global registry verbs are valid UI actions; package-bound policy actions remain valid for legacy/custom bindings.
  // Framework Package validation/checkpoint owns whether a valid action has executable runtime policy coverage.
  const knownGovernedActionTokens = new Set(
    KNOWN_GOVERNED_ACTION_VALUES
      .map((governedAction) => normalizeActionKey(governedAction))
      .filter(Boolean),
  )

  const policyKeyCollisions = []
  const unknownGovernedActions = []

  visibleActions.forEach((action) => {
    const governedAction = normalizeActionKey(action?.governedAction || action?.actionKey)
    if (!governedAction) return

    if (policyKeyTokens.has(governedAction)) {
      policyKeyCollisions.push(governedAction)
      return
    }

    if (!knownGovernedActionTokens.has(governedAction) && !governedActionTokens.has(governedAction)) {
      unknownGovernedActions.push(governedAction)
    }
  })

  if (policyKeyCollisions.length > 0) {
    return {
      actions:
        `UI Contract governed actions must not use workflow policy keys: ${[...new Set(policyKeyCollisions)].join(', ')}.`,
    }
  }

  if (unknownGovernedActions.length > 0) {
    return {
      actions:
        `UI Contract governed actions must use known governed actions (${KNOWN_GOVERNED_ACTION_MESSAGE}) or actions governed by active workflow policies on the selected package. Rejected actions: ${[...new Set(unknownGovernedActions)].join(', ')}.`,
    }
  }

  return {}
}

const validateUIContractRuntimeSafety = async ({
  frameworkKeys = [],
  sourcePackage = null,
  sections = [],
  lifecycleStages = [],
  actions = [],
  enforceActionGovernance = true,
} = {}) => {
  const sectionMappingDetails = validateUIContractSectionMapping({ sections, sourcePackage })
  if (Object.keys(sectionMappingDetails).length > 0) return sectionMappingDetails

  const lifecycleDetails = await validateUIContractLifecycleStages({ lifecycleStages, frameworkKeys })
  if (Object.keys(lifecycleDetails).length > 0) return lifecycleDetails

  if (!enforceActionGovernance) return {}

  return validateUIContractActions({ actions, sourcePackage })
}

const resolveSourcePackage = async ({
  sourcePackageKey = '',
  sourcePackageVersion = '',
  sourceFrameworkKey = '',
  frameworkKeys = [],
}) => {
  const normalizedSourcePackageKey = String(sourcePackageKey || '').trim().toLowerCase()
  const normalizedSourceFrameworkKey = String(sourceFrameworkKey || '').trim().toUpperCase()
  const normalizedSourcePackageVersion = String(sourcePackageVersion || '').trim()
  if (!normalizedSourcePackageKey && !normalizedSourceFrameworkKey && !normalizedSourcePackageVersion) {
    return { details: {}, sourcePackage: null }
  }

  let sourcePackage = null

  if (normalizedSourcePackageKey) {
    sourcePackage = await FrameworkPackage.findOne({ packageKey: normalizedSourcePackageKey })
      .select('packageKey version frameworkKey status sections.sectionKey sections.runtimePath sections.required workflowBindings.policyKey')
      .lean()
  }

  if (!sourcePackage && normalizedSourceFrameworkKey && normalizedSourcePackageVersion) {
    sourcePackage = await FrameworkPackage.findOne({
      frameworkKey: normalizedSourceFrameworkKey,
      version: normalizedSourcePackageVersion,
    })
      .select('packageKey version frameworkKey status sections.sectionKey sections.runtimePath sections.required workflowBindings.policyKey')
      .lean()
  }

  if (!sourcePackage) {
    const packageReference = normalizedSourcePackageKey
      || [normalizedSourceFrameworkKey, normalizedSourcePackageVersion].filter(Boolean).join(' ')
    return {
      details: { sourcePackageKey: `Framework Package "${packageReference}" was not found.` },
      sourcePackage: null,
    }
  }

  // UI Contracts activate independently from packages; package validation/checkpoint enforces ACTIVE dependencies later.
  const allowedStatuses = new Set([
    FRAMEWORK_PACKAGE_STATUSES.DRAFT,
    FRAMEWORK_PACKAGE_STATUSES.VALIDATED,
    FRAMEWORK_PACKAGE_STATUSES.ACTIVE,
  ])

  if (!allowedStatuses.has(sourcePackage.status)) {
    const sourcePackageLabel = sourcePackage.packageKey || normalizedSourcePackageKey || normalizedSourceFrameworkKey || 'selected package'
    return {
      details: {
        sourcePackageKey:
          `Framework Package "${sourcePackageLabel}" must be DRAFT, VALIDATED, or ACTIVE.`,
      },
      sourcePackage: null,
    }
  }

  if (normalizedSourceFrameworkKey && normalizedSourceFrameworkKey !== sourcePackage.frameworkKey) {
    return {
      details: {
        sourceFrameworkKey: `Source framework key must match package framework "${sourcePackage.frameworkKey}".`,
      },
      sourcePackage: null,
    }
  }

  const normalizedFrameworkKeys = Array.isArray(frameworkKeys)
    ? frameworkKeys.map((key) => String(key || '').trim().toUpperCase())
    : []
  if (!normalizedFrameworkKeys.includes(sourcePackage.frameworkKey)) {
    return {
      details: {
        sourcePackageKey: `Framework Package "${normalizedSourcePackageKey}" is not compatible with selected framework keys.`,
      },
      sourcePackage: null,
    }
  }

  if (normalizedSourcePackageVersion && normalizedSourcePackageVersion !== sourcePackage.version) {
    return {
      details: {
        sourcePackageVersion: `Source package version must match package version "${sourcePackage.version}".`,
      },
      sourcePackage: null,
    }
  }

  return { details: {}, sourcePackage }
}

const findUIContractById = (uiContractId) => {
  const normalized = String(uiContractId || '').trim().toLowerCase()
  if (normalized.startsWith('ui-contract-')) {
    return UIContract.findByStableId(normalized)
  }
  return UIContract.findById(normalized)
}

export const listUIContracts = async (req, res, next) => {
  try {
    const pageNum = Math.max(1, Number(req.query.page) || 1)
    const limit = Math.min(100, Math.max(1, Number(req.query.pageSize) || 20))
    const filter = buildListFilter(req.query)
    const total = await UIContract.countDocuments(filter)
    const totalPages = Math.max(1, Math.ceil(total / limit))
    const normalizedPage = Math.min(pageNum, totalPages)

    const rows = await UIContract.find(filter)
      .sort({ status: 1, updatedAt: -1, uiContractKey: 1 })
      .skip((normalizedPage - 1) * limit)
      .limit(limit)
      .populate('createdBy', 'name email')
      .populate('updatedBy', 'name email')
      .lean()

    return res.status(200).json({
      data: rows.map((row) => serializeUIContract(row)),
      meta: {
        page: normalizedPage,
        pageSize: limit,
        total,
        totalPages,
        requestId: req.requestId,
        version: 'v1',
      },
    })
  } catch (err) {
    next(err)
  }
}

export const createUIContract = async (req, res, next) => {
  try {
    const frameworkDetails = await validateFrameworkKeys(req.body.frameworkKeys)
    if (Object.keys(frameworkDetails).length > 0) {
      return sendValidationFailed(res, req, frameworkDetails)
    }

    const sourcePackageResult = await resolveSourcePackage({
      sourcePackageKey: req.body.sourcePackageKey,
      sourcePackageVersion: req.body.sourcePackageVersion,
      sourceFrameworkKey: req.body.sourceFrameworkKey,
      frameworkKeys: req.body.frameworkKeys,
    })
    const sourcePackageDetails = sourcePackageResult.details
    if (Object.keys(sourcePackageDetails).length > 0) {
      return sendValidationFailed(res, req, sourcePackageDetails)
    }

    const runtimeSafetyDetails = await validateUIContractRuntimeSafety({
      frameworkKeys: req.body.frameworkKeys,
      sections: req.body.sections,
      lifecycleStages: req.body.lifecycleStages,
      actions: req.body.actions,
      sourcePackage: sourcePackageResult.sourcePackage,
      enforceActionGovernance: req.body.status !== UI_CONTRACT_STATUSES.DRAFT,
    })
    if (Object.keys(runtimeSafetyDetails).length > 0) {
      return sendValidationFailed(res, req, runtimeSafetyDetails)
    }

    const existing = await UIContract.findOne({ uiContractKey: req.body.uiContractKey }).select('_id')
    if (existing) {
      return sendConflict(res, req, DUPLICATE_UI_CONTRACT_KEY_MESSAGE, {
        field: 'uiContractKey',
        reason: 'UI_CONTRACT_KEY_CONFLICT',
      })
    }

    const actorUserId = req.context?.userId || req.userId
    const uiContract = new UIContract({
      ...req.body,
      createdBy: actorUserId,
      updatedBy: actorUserId,
    })

    await uiContract.save()
    await uiContract.populate([
      { path: 'createdBy', select: 'name email' },
      { path: 'updatedBy', select: 'name email' },
    ])

    await auditService.logFromRequest(req, {
      action: auditService.AUDIT_ACTIONS.UI_CONTRACT_CREATED,
      resourceType: auditService.RESOURCE_TYPES.UIContract,
      resourceId: uiContract._id,
      scope: { frameworkKey: uiContract.frameworkKeys?.[0] },
      display: { resourceLabel: uiContract.uiContractKey },
      diff: cloneAuditValue(uiContract),
    })

    return res.status(201).json({
      data: serializeUIContract(uiContract, { fallbackUpdatedBy: buildActorSummary(req) }),
      meta: { requestId: req.requestId, version: 'v1' },
    })
  } catch (err) {
    if (err?.code === 11000) {
      return sendConflict(res, req, DUPLICATE_UI_CONTRACT_KEY_MESSAGE, {
        field: 'uiContractKey',
        reason: 'UI_CONTRACT_KEY_CONFLICT',
      })
    }
    next(err)
  }
}

export const getUIContract = async (req, res, next) => {
  try {
    const uiContract = await findUIContractById(req.params.uiContractId)
    if (!uiContract) {
      return res.status(404).json({
        error: {
          code: 'NOT_FOUND',
          message: UI_CONTRACT_NOT_FOUND_MESSAGE,
          requestId: req.requestId,
        },
      })
    }

    await uiContract.populate([
      { path: 'createdBy', select: 'name email' },
      { path: 'updatedBy', select: 'name email' },
    ])

    return res.status(200).json({
      data: serializeUIContract(uiContract),
      meta: { requestId: req.requestId, version: 'v1' },
    })
  } catch (err) {
    next(err)
  }
}

export const cloneUIContractRecord = async (req, res, next) => {
  try {
    const source = await findUIContractById(req.params.uiContractId)
    if (!source) {
      return res.status(404).json({
        error: {
          code: 'NOT_FOUND',
          message: UI_CONTRACT_NOT_FOUND_MESSAGE,
          requestId: req.requestId,
        },
      })
    }

    const existing = await UIContract.findOne({ uiContractKey: req.body.uiContractKey }).select('_id')
    if (existing) {
      return sendConflict(res, req, DUPLICATE_UI_CONTRACT_KEY_MESSAGE, {
        field: 'uiContractKey',
        reason: 'UI_CONTRACT_KEY_CONFLICT',
      })
    }

    const sourceObject = typeof source.toObject === 'function'
      ? source.toObject()
      : cloneAuditValue(source)
    const actorUserId = req.context?.userId || req.userId
    const sourceStableId = source.stableId || sourceObject.stableId || sourceObject.id
    const clonePayload = {
      ...sourceObject,
      uiContractKey: req.body.uiContractKey,
      name: req.body.name,
      description: req.body.description ?? source.description ?? '',
      status: UI_CONTRACT_STATUSES.DRAFT,
      isSystem: false,
      isProtected: false,
      componentVersion: (Number(source.componentVersion) || 1) + 1,
      versionStatus: RUNTIME_CONTROL_VERSION_STATUSES.DRAFT,
      lineageId: source.lineageId || sourceStableId,
      isLocked: false,
      lockedAt: null,
      lockedBy: null,
      lockedReason: null,
      lockedByPackageKeys: [],
      clonedFromStableId: sourceStableId,
      supersedesStableId: sourceStableId,
      supersededByStableId: null,
      createdBy: actorUserId,
      updatedBy: actorUserId,
    }
    delete clonePayload._id
    delete clonePayload.stableId
    delete clonePayload.resolvedAt
    delete clonePayload.createdAt
    delete clonePayload.updatedAt

    const sourcePackageResult = await resolveSourcePackage({
      sourcePackageKey: clonePayload.sourcePackageKey,
      sourcePackageVersion: clonePayload.sourcePackageVersion,
      sourceFrameworkKey: clonePayload.sourceFrameworkKey,
      frameworkKeys: clonePayload.frameworkKeys,
    })
    if (Object.keys(sourcePackageResult.details).length > 0) {
      return sendValidationFailed(res, req, sourcePackageResult.details)
    }

    const runtimeSafetyDetails = await validateUIContractRuntimeSafety({
      frameworkKeys: clonePayload.frameworkKeys,
      sections: clonePayload.sections,
      lifecycleStages: clonePayload.lifecycleStages,
      actions: clonePayload.actions,
      sourcePackage: sourcePackageResult.sourcePackage,
      enforceActionGovernance: false,
    })
    if (Object.keys(runtimeSafetyDetails).length > 0) {
      return sendValidationFailed(res, req, runtimeSafetyDetails)
    }

    const clone = new UIContract(clonePayload)
    clone.markResolved()
    await clone.save()

    await UIContract.updateOne(
      { _id: source._id },
      {
        $set: {
          supersededByStableId: clone.stableId,
          updatedBy: actorUserId,
        },
      },
      { runValidators: false },
    )

    await clone.populate([
      { path: 'createdBy', select: 'name email' },
      { path: 'updatedBy', select: 'name email' },
    ])

    await auditService.logFromRequest(req, {
      action: auditService.AUDIT_ACTIONS.UI_CONTRACT_CLONED,
      resourceType: auditService.RESOURCE_TYPES.UIContract,
      resourceId: clone._id,
      scope: { frameworkKey: clone.frameworkKeys?.[0] },
      display: { resourceLabel: clone.uiContractKey },
      diff: {
        sourceStableId,
        clonedStableId: clone.stableId,
        componentVersion: clone.componentVersion,
        sourceComponentVersion: source.componentVersion,
        lineageId: clone.lineageId,
      },
    })

    return res.status(201).json({
      data: serializeUIContract(clone, { fallbackUpdatedBy: buildActorSummary(req) }),
      meta: { requestId: req.requestId, version: 'v1' },
    })
  } catch (err) {
    if (err?.code === 11000) {
      return sendConflict(res, req, DUPLICATE_UI_CONTRACT_KEY_MESSAGE, {
        field: 'uiContractKey',
        reason: 'UI_CONTRACT_KEY_CONFLICT',
      })
    }
    next(err)
  }
}

const staleContract = (res, req) => sendConflict(res, req,
  'This UI Contract has changed. Copy your edits and reload before saving.',
  { reason: 'UI_CONTRACT_STALE' })

const applyUIContractUpdate = async (req, res, next, payload, auditAction) => {
  try {
    const uiContract = await findUIContractById(req.params.uiContractId)
    if (!uiContract) {
      return res.status(404).json({
        error: {
          code: 'NOT_FOUND',
          message: UI_CONTRACT_NOT_FOUND_MESSAGE,
          requestId: req.requestId,
        },
      })
    }

    if (uiContract.isLocked || uiContract.isProtected) {
      return sendConflict(res, req, LOCKED_RUNTIME_CONTROL_EDIT_MESSAGE, {
        field: uiContract.isLocked ? 'isLocked' : 'isProtected',
        reason: 'UI_CONTRACT_LOCKED',
        lockedByPackageKeys: Array.isArray(uiContract.lockedByPackageKeys)
          ? uiContract.lockedByPackageKeys
          : [],
      })
    }

    const nextFrameworkKeys = payload.frameworkKeys ?? uiContract.frameworkKeys
    const frameworkDetails = await validateFrameworkKeys(nextFrameworkKeys)
    if (Object.keys(frameworkDetails).length > 0) {
      return sendValidationFailed(res, req, frameworkDetails)
    }

    if (req.method === 'PATCH' && (!uiContract.updatedAt ||
        payload.expectedUpdatedAt !== uiContract.updatedAt.toISOString())) {
      return staleContract(res, req)
    }

    const nextSourcePackageKey = payload.sourcePackageKey ?? uiContract.sourcePackageKey
    const nextSourcePackageVersion = payload.sourcePackageVersion ?? uiContract.sourcePackageVersion
    const nextSourceFrameworkKey = payload.sourceFrameworkKey ?? uiContract.sourceFrameworkKey
    const nextSections = payload.sections ?? uiContract.sections
    const nextLifecycleStages = payload.lifecycleStages ?? uiContract.lifecycleStages
    const nextActions = payload.actions ?? uiContract.actions
    const nextStatus = payload.status ?? uiContract.status

    const sourcePackageResult = await resolveSourcePackage({
      sourcePackageKey: nextSourcePackageKey,
      sourcePackageVersion: nextSourcePackageVersion,
      sourceFrameworkKey: nextSourceFrameworkKey,
      frameworkKeys: nextFrameworkKeys,
    })
    const sourcePackageDetails = sourcePackageResult.details
    if (Object.keys(sourcePackageDetails).length > 0) {
      return sendValidationFailed(res, req, sourcePackageDetails)
    }

    const runtimeSafetyDetails = await validateUIContractRuntimeSafety({
      frameworkKeys: nextFrameworkKeys,
      sections: nextSections,
      lifecycleStages: nextLifecycleStages,
      actions: nextActions,
      sourcePackage: sourcePackageResult.sourcePackage,
      enforceActionGovernance: nextStatus !== UI_CONTRACT_STATUSES.DRAFT,
    })
    if (Object.keys(runtimeSafetyDetails).length > 0) {
      return sendValidationFailed(res, req, runtimeSafetyDetails)
    }

    const diff = {}
    const fields = [
      'name',
      'description',
      'status',
      'frameworkKeys',
      'introducedInVersion',
      'deprecatedInVersion',
      'compatibilityTags',
      'compatibilityMode',
      'sourcePackageKey',
      'sourcePackageVersion',
      'sourceFrameworkKey',
      'sections',
      'lifecycleStages',
      'actions',
      'isSystem',
      'isProtected',
    ]

    for (const field of fields) {
      if (payload[field] === undefined) continue
      const previousValue = cloneAuditValue(uiContract[field])
      const nextValue = cloneAuditValue(payload[field])
      if (isDeepStrictEqual(previousValue, nextValue)) continue
      diff[field] = { from: previousValue, to: nextValue }
      uiContract[field] = payload[field]
    }

    uiContract.updatedBy = req.context?.userId || req.userId
    uiContract.markResolved()
    // Mongoose includes document.$where in the same update as the validated changes.
    const baseline = uiContract.updatedAt
    uiContract.$where = { updatedAt: baseline ?? null, isLocked: { $ne: true }, isProtected: { $ne: true } }
    uiContract.updatedAt = new Date(Math.max(Date.now(), (baseline?.getTime() ?? 0) + 1))
    try {
      await uiContract.save({ timestamps: false })
    } catch (error) {
      if (['DocumentNotFoundError', 'VersionError'].includes(error.name)) return staleContract(res, req)
      throw error
    }
    await uiContract.populate([
      { path: 'createdBy', select: 'name email' },
      { path: 'updatedBy', select: 'name email' },
    ])

    if (Object.keys(diff).length > 0) {
      await auditService.logFromRequest(req, {
        action: auditAction || auditService.AUDIT_ACTIONS.UI_CONTRACT_UPDATED,
        resourceType: auditService.RESOURCE_TYPES.UIContract,
        resourceId: uiContract._id,
        scope: { frameworkKey: uiContract.frameworkKeys?.[0] },
        display: { resourceLabel: uiContract.uiContractKey },
        diff: {
          ...diff,
          _resolution: { resolvedAt: cloneAuditValue(uiContract.resolvedAt) },
        },
      })
    }

    return res.status(200).json({
      data: serializeUIContract(uiContract, { fallbackUpdatedBy: buildActorSummary(req) }),
      meta: { requestId: req.requestId, version: 'v1' },
    })
  } catch (err) {
    next(err)
  }
}

export const getUIContractDependencies = async (req, res, next) => {
  try {
    const uiContract = await findUIContractById(req.params.uiContractId)
    if (!uiContract) {
      return res.status(404).json({
        error: {
          code: 'NOT_FOUND',
          message: UI_CONTRACT_NOT_FOUND_MESSAGE,
          requestId: req.requestId,
        },
      })
    }

    const frameworkPackages = await FrameworkPackage.find({ uiContractKey: uiContract.uiContractKey })
      .select('_id frameworkKey version packageName status')
      .lean()
    const activePackages = frameworkPackages.filter((pkg) => pkg.status === 'ACTIVE')

    return res.status(200).json({
      data: {
        uiContractKey: uiContract.uiContractKey,
        dependencies: {
          frameworkPackages,
          summary: {
            frameworkPackages: frameworkPackages.length,
            activeFrameworkPackages: activePackages.length,
            total: frameworkPackages.length,
          },
          hasDependencies: frameworkPackages.length > 0,
          hasActiveDependencies: activePackages.length > 0,
        },
      },
      meta: { requestId: req.requestId, version: 'v1' },
    })
  } catch (err) {
    next(err)
  }
}

export const updateUIContract = (req, res, next) => applyUIContractUpdate(req, res, next, req.body)

export const validateUIContract = async (req, res, next) => {
  try {
    const uiContract = await findUIContractById(req.params.uiContractId)
    if (!uiContract) {
      return res.status(404).json({
        error: {
          code: 'NOT_FOUND',
          message: UI_CONTRACT_NOT_FOUND_MESSAGE,
          requestId: req.requestId,
        },
      })
    }

    const sourcePackageResult = await resolveSourcePackage({
      sourcePackageKey: uiContract.sourcePackageKey,
      sourcePackageVersion: uiContract.sourcePackageVersion,
      sourceFrameworkKey: uiContract.sourceFrameworkKey,
      frameworkKeys: uiContract.frameworkKeys,
    })
    const details = {
      ...sourcePackageResult.details,
      ...await validateUIContractRuntimeSafety({
        frameworkKeys: uiContract.frameworkKeys,
        sections: uiContract.sections,
        lifecycleStages: uiContract.lifecycleStages,
        actions: uiContract.actions,
        sourcePackage: sourcePackageResult.sourcePackage,
      }),
    }
    const isValid = Object.keys(details).length === 0

    await auditService.logFromRequest(req, {
      action: isValid
        ? auditService.AUDIT_ACTIONS.UI_CONTRACT_VALIDATION_RUN
        : auditService.AUDIT_ACTIONS.UI_CONTRACT_VALIDATION_FAILED,
      resourceType: auditService.RESOURCE_TYPES.UIContract,
      resourceId: uiContract._id,
      scope: { frameworkKey: uiContract.frameworkKeys?.[0] },
      display: { resourceLabel: uiContract.uiContractKey },
      diff: {
        valid: isValid,
        details,
        componentVersion: uiContract.componentVersion,
        versionStatus: uiContract.versionStatus,
      },
    })

    if (!isValid) {
      return sendValidationFailed(res, req, details, 'UI Contract validation failed.')
    }

    return res.status(200).json({
      data: {
        valid: true,
        details: {},
        componentVersion: uiContract.componentVersion,
        versionStatus: uiContract.versionStatus,
      },
      meta: { requestId: req.requestId, version: 'v1' },
    })
  } catch (err) {
    next(err)
  }
}

export const activateUIContract = (req, res, next) =>
  applyUIContractUpdate(req, res, next, { status: UI_CONTRACT_STATUSES.ACTIVE })

export const deprecateUIContract = (req, res, next) =>
  applyUIContractUpdate(req, res, next, { status: UI_CONTRACT_STATUSES.DEPRECATED }, auditService.AUDIT_ACTIONS.UI_CONTRACT_DEPRECATED)

export const archiveUIContract = (req, res, next) =>
  applyUIContractUpdate(req, res, next, { status: UI_CONTRACT_STATUSES.ARCHIVED }, auditService.AUDIT_ACTIONS.UI_CONTRACT_ARCHIVED)
