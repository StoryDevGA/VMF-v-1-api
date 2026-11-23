import mongoose from 'mongoose'
import { assertOriginalContentReference, originalHash } from '../services/evidenceOriginalContentContract.js'

const schema = new mongoose.Schema({
  originalId: { type: String, required: true, immutable: true, match: /^original_[a-f0-9]{64}$/ },
  customerId: { type: mongoose.Schema.Types.ObjectId, required: true, immutable: true },
  tenantId: { type: mongoose.Schema.Types.ObjectId, required: true, immutable: true },
  runtimeInstanceId: { type: mongoose.Schema.Types.ObjectId, required: true, immutable: true },
  runtimeInstanceKey: { type: String, required: true, immutable: true },
  revisionNumber: { type: Number, required: true, immutable: true, min: 1 },
  sourceId: { type: String, required: true, immutable: true },
  reference: { type: mongoose.Schema.Types.Mixed, required: true, immutable: true },
  referenceHash: { type: String, required: true, immutable: true },
  chunkCount: { type: Number, required: true, immutable: true, min: 1, max: 160 },
  retentionDeadline: { type: Date, required: true, immutable: true },
  deletionState: { type: String, required: true, immutable: true, enum: ['RETAINED'] },
  previousOriginalId: { type: String, immutable: true, default: null },
  captureAuditId: { type: mongoose.Schema.Types.ObjectId, required: true, immutable: true },
  rootSaveAuditId: { type: mongoose.Schema.Types.ObjectId, required: true, immutable: true },
  attachedStateVersion: { type: String, required: true, immutable: true },
  createdBy: { type: mongoose.Schema.Types.ObjectId, required: true, immutable: true },
  controlVersion: { type: Number, required: true, default: 0, min: 0 },
  readVersion: { type: Number, required: true, default: 0, min: 0 },
  lastReadAt: { type: Date, default: null },
}, { collection: 'evidence_original_contents', strict: 'throw', versionKey: false, autoCreate: false, autoIndex: false })
schema.index({ originalId: 1 }, { unique: true, name: 'unique_evidence_original_identity' })
schema.index({ customerId: 1, tenantId: 1, runtimeInstanceId: 1, sourceId: 1 }, { unique: true, name: 'unique_scoped_original_source' })
schema.pre('validate', function () {
  const ref = assertOriginalContentReference(this.reference, { scope: this })
  if (ref.originalId !== this.originalId || originalHash(ref) !== this.referenceHash
    || this.retentionDeadline.getTime() !== Date.parse(ref.acquiredAt) + 30 * 86400000) throw new Error('Original metadata binding is invalid.')
})
const immutable = () => Object.assign(new Error('Original content identity and hash history are immutable.'), { status: 409, code: 'EVIDENCE_ORIGINAL_IMMUTABLE' })
schema.pre('save', function () { if (!this.isNew) throw immutable() })
for (const operation of ['updateMany', 'replaceOne', 'findOneAndReplace', 'deleteOne', 'deleteMany', 'findOneAndDelete']) schema.pre(operation, function () { throw immutable() })
for (const operation of ['updateOne', 'findOneAndUpdate']) schema.pre(operation, function () {
  const update = this.getUpdate(), keys = Object.keys(update || {})
  if (this.getOptions().upsert || keys.length !== 1 || keys[0] !== '$set'
    || Object.keys(update.$set).sort().join() !== 'lastReadAt,readVersion') throw immutable()
})
export default mongoose.model('EvidenceOriginalContent', schema)
