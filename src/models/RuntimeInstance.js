import mongoose from 'mongoose'
import { validPostLockRevisionAdmission } from '../services/postLockSuccessorAdmissionContract.js'
import {
  AM02_PACKAGE_KEY,
  AM02_PREVIEW_RUNTIME_CONTRACT,
  hashAM02PreviewRuntime,
  matchesAM02PreviewRuntimeScope,
} from '../services/archivedEvidencePreviewContract.js'

export const RUNTIME_INSTANCE_STATUSES = Object.freeze({
  DRAFT: 'DRAFT',
  ACTIVE: 'ACTIVE',
  LOCKED: 'LOCKED',
  COMPLETED: 'COMPLETED',
  ARCHIVED: 'ARCHIVED',
  FAILED: 'FAILED',
})

export const RUNTIME_EXECUTION_STATUSES = Object.freeze({
  IDLE: 'IDLE',
  RUNNING: 'RUNNING',
  VALIDATING: 'VALIDATING',
  BLOCKED: 'BLOCKED',
  WAITING_APPROVAL: 'WAITING_APPROVAL',
  COMPLETE: 'COMPLETE',
  ERROR: 'ERROR',
})

export const RUNTIME_MODES = Object.freeze({
  INTERACTIVE: 'INTERACTIVE',
  ASSISTED: 'ASSISTED',
  AUTOMATED: 'AUTOMATED',
})

export const RUNTIME_TYPES = Object.freeze({
  VALUE_NARRATIVE: 'VALUE_NARRATIVE',
  DEAL_ANALYSIS: 'DEAL_ANALYSIS',
})

const runtimeInstanceKeyPattern = /^[a-z][a-z0-9-]{2,159}$/
const tokenPattern = /^[A-Z][A-Z0-9_]{1,79}$/

const frameworkStateSchema = new mongoose.Schema(
  {
    lifecycle: {
      type: mongoose.Schema.Types.Mixed,
      default: () => ({ stage: 'DRAFT' }),
    },
    sections: {
      type: mongoose.Schema.Types.Mixed,
      default: () => ({}),
    },
    evidence_pack: {
      type: mongoose.Schema.Types.Mixed,
      default: () => ({}),
    },
    validation: {
      type: mongoose.Schema.Types.Mixed,
      default: () => ({}),
    },
    readiness: {
      type: mongoose.Schema.Types.Mixed,
      default: () => ({}),
    },
    publish: {
      type: mongoose.Schema.Types.Mixed,
      default: () => ({}),
    },
    lock: {
      type: mongoose.Schema.Types.Mixed,
      default: () => ({}),
    },
    policy: {
      type: mongoose.Schema.Types.Mixed,
      default: () => ({}),
    },
    attachments: {
      type: mongoose.Schema.Types.Mixed,
      default: () => ({}),
    },
    artifacts: {
      type: mongoose.Schema.Types.Mixed,
      default: () => ({}),
    },
    intelligence_graph: {
      type: mongoose.Schema.Types.Mixed,
      default: () => ({}),
    },
    website_analysis: {
      report_brief: {
        outcome_studio_request_payload: { type: mongoose.Schema.Types.Mixed, default: undefined },
      },
    },
  },
  { _id: false },
)

const runtimeAnchorSchema = new mongoose.Schema(
  {
    runtimeInstanceId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'RuntimeInstance',
      required: true,
    },
    runtimeInstanceKey: {
      type: String,
      trim: true,
      maxlength: 160,
      default: '',
    },
    runtimeType: {
      type: String,
      trim: true,
      uppercase: true,
      maxlength: 80,
      default: '',
    },
    relationship: {
      type: String,
      trim: true,
      uppercase: true,
      maxlength: 80,
      default: '',
    },
    lockedAt: {
      type: Date,
      default: null,
    },
  },
  { _id: false },
)

const runtimeEvidenceSchema = new mongoose.Schema(
  {
    activationId: {
      type: String,
      trim: true,
      maxlength: 180,
      required: true,
    },
    deploymentId: {
      type: String,
      trim: true,
      maxlength: 180,
      required: true,
    },
    dependencySnapshotId: {
      type: String,
      trim: true,
      maxlength: 180,
      required: true,
    },
    dependencySnapshotHash: {
      type: String,
      trim: true,
      maxlength: 180,
      default: '',
    },
  },
  { _id: false },
)

const releaseBindingSchema = new mongoose.Schema({
  uiContractDisplayKey: { type: String, trim: true, default: undefined },
  packageId: { type: mongoose.Schema.Types.ObjectId, ref: 'FrameworkPackage', required: true },
  packageKey: { type: String, required: true },
  packageVersion: { type: String, required: true },
  dependencyLockId: { type: String, required: true },
  activationId: { type: String, required: true },
  deploymentId: { type: String, required: true },
  evidence: { type: runtimeEvidenceSchema, required: true },
}, { _id: false, strict: 'throw' })

const releaseBindingHistorySchema = new mongoose.Schema({
  operationId: { type: String, required: true, match: /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i },
  kind: { type: String, required: true, enum: ['ADOPT', 'ROLLBACK'] },
  revertsOperationId: { type: String, default: undefined },
  from: { type: releaseBindingSchema, required: true },
  to: { type: releaseBindingSchema, required: true },
  stateVersion: { type: String, required: true },
  changedAt: { type: Date, required: true },
  changedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  reason: { type: String, required: true, maxlength: 1000 },
}, { _id: false, strict: 'throw' })

const runtimeRevisionSchema = new mongoose.Schema(
  {
    postLockAdmission: { type: mongoose.Schema.Types.Mixed, default: undefined, immutable: true, validate: {
      validator: function (value) {
        const owner = this.ownerDocument()
        return value === undefined || validPostLockRevisionAdmission(owner.toObject({ depopulate: true }), { initial: owner.isNew })
      }, message: 'Invalid historical revision admission receipt.',
    } },
    revisionNumber: {
      type: Number,
      min: 1,
      default: 1,
      index: true,
    },
    parentRuntimeId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'RuntimeInstance',
      default: null,
      index: true,
    },
    parentRuntimeInstanceKey: {
      type: String,
      trim: true,
      lowercase: true,
      maxlength: 160,
      default: '',
    },
    rootRuntimeId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'RuntimeInstance',
      default: null,
      index: true,
    },
    rootRuntimeInstanceKey: {
      type: String,
      trim: true,
      lowercase: true,
      maxlength: 160,
      default: '',
    },
    createdFromRevision: {
      type: Number,
      min: 1,
      default: 1,
    },
    revisionReason: {
      type: String,
      trim: true,
      maxlength: 1000,
      default: '',
    },
    derivedFromPublishSnapshotId: {
      type: String,
      trim: true,
      maxlength: 180,
      default: '',
    },
    derivedFromPublishSnapshotHash: {
      type: String,
      trim: true,
      maxlength: 240,
      default: '',
    },
    derivedFromLockSnapshotId: {
      type: String,
      trim: true,
      maxlength: 180,
      default: '',
    },
    derivedFromLockSnapshotHash: {
      type: String,
      trim: true,
      maxlength: 240,
      default: '',
    },
    derivedFromReplayAnchorId: {
      type: String,
      trim: true,
      maxlength: 180,
      default: '',
    },
    derivedFromReplayAnchorHash: {
      type: String,
      trim: true,
      maxlength: 240,
      default: '',
    },
    createdAt: {
      type: Date,
      default: null,
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
  },
  { _id: false },
)

const am02PreviewBindingSchema = new mongoose.Schema({
  contractVersion: { type: String, required: true, enum: [AM02_PREVIEW_RUNTIME_CONTRACT] },
  manifestHash: { type: String, required: true, match: /^sha256:[a-f0-9]{64}$/ },
  stateHash: { type: String, required: true, match: /^sha256:[a-f0-9]{64}$/ },
}, { _id: false, strict: 'throw' })

const requiresStandardRelease = function () {
  return this.am02PreviewBinding === undefined
}

const runtimeInstanceSchema = new mongoose.Schema(
  {
    am02PreviewBinding: { type: am02PreviewBindingSchema, immutable: true, default: undefined },
    controlledReplayIsolation: { type: createControlledReplayIsolationSchema(mongoose), default: undefined,
      set: value => value === undefined ? undefined : validateControlledReplayIsolation(value),
      validate: { validator: function (value) {
        if (value === undefined) return true
        try { validateControlledReplayIsolation(value, this); return true } catch { return false }
      }, message: 'Invalid controlled replay isolation marker.' } },
    runtimeInstanceKey: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
      unique: true,
      maxlength: 160,
      match: [runtimeInstanceKeyPattern, 'Runtime instance key must use lowercase letters, numbers, or hyphens'],
      index: true,
    },
    customerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Customer',
      required: true,
      index: true,
    },
    tenantId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Tenant',
      required: true,
      index: true,
    },
    workspaceId: {
      type: String,
      trim: true,
      maxlength: 160,
      default: '',
      index: true,
    },
    lockedEvidenceSnapshot: {
      type: new mongoose.Schema({
        contractVersion: { type: String, required: true, enum: ['runtime-evidence-membership.v1'] },
        snapshotId: { type: String, required: true, maxlength: 240 },
        membershipHash: { type: String, required: true, match: /^[a-f0-9]{64}$/ },
        basisStateVersion: { type: String, required: true, maxlength: 100 },
        lockSnapshotId: { type: String, required: true, maxlength: 240 },
        lockSnapshotHash: { type: String, required: true, match: /^[a-f0-9]{64}$/ },
      }, { _id: false, strict: 'throw' }),
      default: undefined,
    },
    runtimeType: {
      type: String,
      required: true,
      enum: Object.values(RUNTIME_TYPES),
      default: RUNTIME_TYPES.VALUE_NARRATIVE,
      index: true,
    },
    frameworkKey: {
      type: String,
      required: true,
      trim: true,
      uppercase: true,
      maxlength: 80,
      match: [tokenPattern, 'Framework key must use uppercase letters, numbers, or underscores'],
      index: true,
    },
    packageId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'FrameworkPackage',
      required: true,
      index: true,
    },
    packageKey: {
      type: String,
      trim: true,
      maxlength: 120,
      required: true,
    },
    uiContractDisplayKey: { type: String, trim: true, default: undefined },
    packageVersion: {
      type: String,
      trim: true,
      maxlength: 50,
      required: true,
    },
    dependencyLockId: {
      type: String,
      trim: true,
      maxlength: 180,
      required: requiresStandardRelease,
      index: true,
    },
    activationId: {
      type: String,
      trim: true,
      maxlength: 180,
      required: requiresStandardRelease,
      index: true,
    },
    deploymentId: {
      type: String,
      trim: true,
      maxlength: 180,
      required: requiresStandardRelease,
      index: true,
    },
    evidence: {
      type: runtimeEvidenceSchema,
      required: requiresStandardRelease,
    },
    revision: {
      type: runtimeRevisionSchema,
      default: () => ({ revisionNumber: 1 }),
    },
    releaseBindingHistory: {
      type: [releaseBindingHistorySchema],
      default: undefined,
    },
    stateVersion: {
      type: String,
      trim: true,
      maxlength: 200,
      default: undefined,
    },
    runtimeStateVersion: {
      type: String,
      trim: true,
      maxlength: 200,
      immutable: true,
      default: undefined,
    },
    status: {
      type: String,
      required: true,
      enum: Object.values(RUNTIME_INSTANCE_STATUSES),
      default: RUNTIME_INSTANCE_STATUSES.ACTIVE,
      index: true,
    },
    executionStatus: {
      type: String,
      required: true,
      enum: Object.values(RUNTIME_EXECUTION_STATUSES),
      default: RUNTIME_EXECUTION_STATUSES.IDLE,
      index: true,
    },
    runtimeMode: {
      type: String,
      required: true,
      enum: Object.values(RUNTIME_MODES),
      default: RUNTIME_MODES.INTERACTIVE,
    },
    sectionSpendingPlanHash: { type: String, match: /^[a-f0-9]{64}$/, select: false, immutable: true },
    runtimeCapacitySlot: {
      type: Number,
      min: 1,
      default: null,
      index: true,
      select: false,
    },
    name: {
      type: String,
      required: true,
      trim: true,
      maxlength: 255,
    },
    description: {
      type: String,
      trim: true,
      maxlength: 1000,
      default: '',
    },
    researchConfiguration: {
      type: mongoose.Schema.Types.Mixed,
      default: undefined,
      select: false,
      validate: {
        validator(value) {
          if (value === undefined) return true
          try {
            validateStoredResearchConfiguration(value, typeof this.getFilter === 'function' ? this.getFilter() : this)
            return true
          } catch { return false }
        },
        message: 'Research configuration must bind its exact revision and save receipt.',
      },
    },
    framework_state: {
      type: frameworkStateSchema,
      default: () => ({}),
    },
    lockedAt: {
      type: Date,
      default: null,
      index: true,
    },
    lockedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    lockedReason: {
      type: String,
      trim: true,
      maxlength: 500,
      default: '',
    },
    assignedTo: [{
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
    }],
    anchors: {
      type: [runtimeAnchorSchema],
      default: [],
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    updatedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
  },
  {
    collection: 'runtime_instances',
    timestamps: true,
    toJSON: {
      transform: function transform(_doc, ret) {
        ret.id = String(ret._id)
        delete ret._id
        delete ret.__v
        delete ret.lockedEvidenceSnapshot
        delete ret.sectionSpendingPlanHash
        return ret
      },
    },
  },
)

runtimeInstanceSchema.index({ customerId: 1, tenantId: 1, runtimeType: 1, status: 1, updatedAt: -1 })
runtimeInstanceSchema.index({ customerId: 1, tenantId: 1, frameworkKey: 1, packageId: 1, updatedAt: -1 })
runtimeInstanceSchema.index({ customerId: 1, tenantId: 1, executionStatus: 1, updatedAt: -1 })
runtimeInstanceSchema.index({ assignedTo: 1, status: 1, updatedAt: -1 })
runtimeInstanceSchema.index({ customerId: 1, tenantId: 1, 'revision.rootRuntimeId': 1, 'revision.revisionNumber': 1 })
runtimeInstanceSchema.index(
  { customerId: 1, tenantId: 1, 'revision.parentRuntimeId': 1 },
  {
    unique: true,
    partialFilterExpression: {
      'revision.parentRuntimeId': { $type: 'objectId' },
    },
  },
)
runtimeInstanceSchema.index(
  { customerId: 1, tenantId: 1, runtimeType: 1, status: 1, runtimeCapacitySlot: 1 },
  {
    unique: true,
    partialFilterExpression: {
      status: RUNTIME_INSTANCE_STATUSES.ACTIVE,
      runtimeCapacitySlot: { $type: 'number' },
    },
  },
)

runtimeInstanceSchema.pre('validate', function normalizeRuntimeInstance(next) {
  if (this.packageKey === AM02_PACKAGE_KEY || this.am02PreviewBinding !== undefined) {
    if (!this.am02PreviewBinding || !matchesAM02PreviewRuntimeScope(this)
      || this.status !== RUNTIME_INSTANCE_STATUSES.DRAFT
      || this.executionStatus !== RUNTIME_EXECUTION_STATUSES.BLOCKED
      || this.runtimeType !== RUNTIME_TYPES.VALUE_NARRATIVE
      || this.runtimeMode !== RUNTIME_MODES.INTERACTIVE
      || this.revision?.revisionNumber !== 1
      || this.revision?.parentRuntimeId || this.revision?.rootRuntimeId
      || this.runtimeCapacitySlot != null || this.anchors?.length
      || this.dependencyLockId !== undefined || this.activationId !== undefined
      || this.deploymentId !== undefined || this.evidence !== undefined
      || this.lockedAt || this.lockedBy || this.lockedEvidenceSnapshot
      || this.releaseBindingHistory?.length || this.controlledReplayIsolation !== undefined
      || this.framework_state?.lifecycle?.stage !== 'DRAFT'
      || !/^rsv2:[a-f0-9-]{36}$/.test(this.stateVersion || '')
      || this.am02PreviewBinding.stateHash !== hashAM02PreviewRuntime(this)) {
      this.invalidate('am02PreviewBinding', 'Invalid preview-only AM02 Runtime binding.')
    }
  }

  if (this.isNew || this.isModified('runtimeInstanceKey')) {
    this.runtimeInstanceKey = String(this.runtimeInstanceKey || '').trim().toLowerCase()
  }

  if (this.isNew || this.isModified('frameworkKey')) {
    this.frameworkKey = String(this.frameworkKey || '').trim().toUpperCase()
  }

  if (!this.framework_state) {
    this.framework_state = {}
  }

  if (this.isNew || this.isModified('lockedReason')) {
    this.lockedReason = String(this.lockedReason || '').trim()
  }

  const frameworkState = this.framework_state
  frameworkState.lifecycle = frameworkState.lifecycle || { stage: 'DRAFT' }
  frameworkState.sections = frameworkState.sections || {}
  frameworkState.validation = frameworkState.validation || {}
  frameworkState.readiness = frameworkState.readiness || {}
  frameworkState.publish = frameworkState.publish || {}
  frameworkState.lock = frameworkState.lock || {}
  frameworkState.policy = frameworkState.policy || {}
  frameworkState.attachments = frameworkState.attachments || {}
  frameworkState.artifacts = frameworkState.artifacts || {}
  frameworkState.intelligence_graph = frameworkState.intelligence_graph || {}

  next()
})

const RuntimeInstance = mongoose.model('RuntimeInstance', runtimeInstanceSchema)

export default RuntimeInstance
import { createControlledReplayIsolationSchema, validateControlledReplayIsolation } from '../services/controlledReplayIsolationService.js'
import { validateStoredResearchConfiguration } from '../services/researchConfigurationContract.js'
