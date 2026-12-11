import mongoose from 'mongoose'
import { validPostLockRow } from '../services/postLockEvidenceIntakeContract.js'
import { validPostLockImpactHistoryRow } from '../services/postLockImpactDecisionContract.js'
import { projectPostLockOrigin, validPostLockAdmissionRow } from '../services/postLockSuccessorAdmissionContract.js'
import { validateEvidenceSupport } from '../services/sourceEvidenceContract.js'
import { createControlledReplayProvenanceSchema, validateStoredControlledReplayProvenance,
  controlledReplayProvenanceForRow } from '../services/controlledReplayContract.js'
import { assertEvidenceDraftQualification } from '../services/evidenceDraftQualification.js'
import { assertNeutralQualification } from '../services/evidenceNeutralQualificationContract.js'
import { hasInboundEmailBodyIdentity } from '../services/inboundEmailBody.js'

import {
  createRuntimeStateSchema,
  sha256Field,
  scopedCurrentIndex,
  scopedVersionIndex,
  isBoundedSafeJson,
} from './runtimeStateSchemas.js'

export const isValidEvidenceSourceLocation = (value) => {
  if (value === undefined || value === null) return true
  if (typeof value !== 'string' && (typeof value !== 'object' || Array.isArray(value)
    || ![Object.prototype, null].includes(Object.getPrototypeOf(value)))) return false
  return isBoundedSafeJson(value, { maxDepth: 6, maxEntries: 100, maxBytes: 8192 })
}

const confidenceSchema = new mongoose.Schema({
  level: {
    type: String,
    required: true,
    trim: true,
    uppercase: true,
    maxlength: 80,
  },
  score: {
    type: Number,
    required: true,
    min: 0,
    max: 1,
  },
  basis: {
    type: [{ type: String, trim: true, maxlength: 500 }],
    default: [],
    validate: {
      validator: (value) => value.length <= 100,
      message: 'confidence basis exceeds 100 items',
    },
  },
}, { _id: false, strict: 'throw' })

const evidenceSupportSchema = new mongoose.Schema({
  contractVersion: String, sourceId: String, originalContentHash: String, captureTextHash: String,
  coordinateSystem: String, start: Number, end: Number, exactExcerpt: String, excerptHash: String,
  statementOrigin: String, epistemicType: String, supportStatus: String,
  restrictions: { type: [String], default: undefined },
}, { _id: false, strict: 'throw' })

const runtimeEvidenceObjectSchema = createRuntimeStateSchema({
  collection: 'runtime_evidence_objects',
  validatePostLockAssociation: row => validPostLockRow(row, 'evidence'),
  fields: {
    postLockOrigin: { type: mongoose.Schema.Types.Mixed, default: undefined, immutable: true, validate: {
      validator: function (value) {
        if (value === undefined) return true
        try { projectPostLockOrigin(this.toObject({ depopulate: true }), 'evidence'); return true } catch { return false }
      }, message: 'Invalid historical post-lock evidence origin.',
    } },
    postLockAdmission: { type: mongoose.Schema.Types.Mixed, default: undefined, immutable: true, validate: {
      validator: function (value) { return value === undefined || validPostLockAdmissionRow(this.toObject({ depopulate: true })) },
      message: 'Invalid pending evidence admission receipt.',
    } },
    postLockImpactHistory: { type: mongoose.Schema.Types.Mixed, default: undefined,
      validate: { validator: function (value) { return value === undefined || validPostLockImpactHistoryRow(this) },
        message: 'Invalid retained post-lock impact history.' } },
    postLockAssociation: { type: mongoose.Schema.Types.Mixed, default: undefined, immutable: true,
      validate: { validator: function (value) { return value === undefined || validPostLockRow(this, 'evidence') },
        message: 'Invalid pending post-lock evidence association.' } },
    controlledReplayProvenance: { type: createControlledReplayProvenanceSchema(mongoose), default: undefined,
      set: value => value === undefined ? undefined : validateStoredControlledReplayProvenance(
        value instanceof mongoose.Document ? value.toObject() : value), validate: {
        validator: function (value) {
          if (value === undefined) return true
          try { controlledReplayProvenanceForRow(this.toObject({ depopulate: true }), this); return true } catch { return false }
        }, message: 'Invalid stored controlled replay provenance.',
      } },
    evidenceObjectId: {
      type: String,
      required: true,
      trim: true,
      maxlength: 240,
    },
    neutralQualification: { type: mongoose.Schema.Types.Mixed, default: undefined, validate: {
      validator: function (value) {
        if (value === undefined) return true
        try { assertNeutralQualification(this.toObject({ depopulate: true })); return true } catch { return false }
      }, message: 'Invalid neutral evidence qualification.',
    } },
    draftQualification: { type: mongoose.Schema.Types.Mixed, default: undefined, validate: {
      validator: function (value) {
        if (value === undefined) return true
        try { assertEvidenceDraftQualification({ evidence: this.toObject({ depopulate: true }) }); return true } catch { return false }
      }, message: 'Invalid authored evidence qualification.',
    } },
    sourceId: {
      type: String,
      required: true,
      trim: true,
      maxlength: 240,
    },
    sourceType: {
      type: String,
      trim: true,
      uppercase: true,
      maxlength: 100,
      default: '',
    },
    lineageRef: {
      type: String,
      trim: true,
      maxlength: 1000,
      default: '',
    },
    sourceLocation: {
      type: mongoose.Schema.Types.Mixed,
      default: undefined,
      validate: { validator: isValidEvidenceSourceLocation, message: 'Invalid or oversized source location.' },
    },
    evidenceSupport: { type: evidenceSupportSchema, default: undefined,
      set: value => value === undefined ? undefined : validateEvidenceSupport(
        value instanceof mongoose.Document ? value.toObject() : value), validate: {
      validator: function (value) {
        if (value === undefined) return true
        try { validateEvidenceSupport(value instanceof mongoose.Document ? value.toObject() : value,
          { sourceId: this.sourceId }); return true } catch { return false }
      }, message: 'Invalid recorded evidence support.',
    } },
    extractedFact: {
      type: String,
      set: function (value, previous, path) {
        const text = typeof value === 'string' ? value : path.cast(value)
        return text && !hasInboundEmailBodyIdentity(this) ? text.trim() : text
      },
      maxlength: 8000,
      default: '',
    },
    reviewStatus: {
      type: String,
      trim: true,
      uppercase: true,
      maxlength: 80,
      default: '',
    },
    reviewRationale: { type: String, trim: true, minlength: 10, maxlength: 2000, default: undefined },
    acceptedBy: { type: String, trim: true, maxlength: 160, default: undefined },
    acceptanceTimestamp: { type: String, trim: true, maxlength: 100, default: undefined },
    rejectedBy: { type: String, trim: true, maxlength: 160, default: undefined },
    rejectionTimestamp: { type: String, trim: true, maxlength: 100, default: undefined },
    acceptanceState: {
      type: String,
      trim: true,
      uppercase: true,
      maxlength: 80,
      default: '',
    },
    validationStatus: {
      type: String,
      trim: true,
      uppercase: true,
      maxlength: 80,
      default: undefined,
    },
    confidence: {
      type: confidenceSchema,
      default: undefined,
    },
    materiality: {
      type: String,
      trim: true,
      uppercase: true,
      maxlength: 80,
      default: undefined,
    },
    materialityScore: {
      type: Number,
      min: 0,
      max: 1,
      default: undefined,
    },
    title: {
      type: String,
      trim: true,
      maxlength: 1000,
      default: '',
    },
    summary: {
      type: String,
      trim: true,
      maxlength: 8000,
      default: '',
    },
    contentHash: sha256Field(),
    truthHash: sha256Field(),
    lineageHash: sha256Field(),
  },
  indexes: [
    scopedVersionIndex('evidenceObjectId', 'unique_runtime_evidence_object_version'),
    scopedCurrentIndex('evidenceObjectId', 'unique_current_runtime_evidence_object'),
  ],
})

const RuntimeEvidenceObject = mongoose.model('RuntimeEvidenceObject', runtimeEvidenceObjectSchema)

export { runtimeEvidenceObjectSchema }
export default RuntimeEvidenceObject
