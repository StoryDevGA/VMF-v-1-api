import mongoose from 'mongoose'
import { assertOriginalContentReference, originalHash } from '../services/evidenceOriginalContentContract.js'
const schema = new mongoose.Schema({
  receiptId: { type: String, required: true, immutable: true },
  requestKey: { type: String, required: true, immutable: true },
  customerId: { type: mongoose.Schema.Types.ObjectId, required: true, immutable: true },
  tenantId: { type: mongoose.Schema.Types.ObjectId, required: true, immutable: true },
  runtimeInstanceId: { type: mongoose.Schema.Types.ObjectId, required: true, immutable: true },
  sourceId: { type: String, required: true, immutable: true },
  actorUserId: { type: mongoose.Schema.Types.ObjectId, required: true, immutable: true },
  payloadHash: { type: String, required: true, immutable: true },
  reference: { type: mongoose.Schema.Types.Mixed, required: true, immutable: true },
  referenceHash: { type: String, required: true, immutable: true },
  disposition: { type: String, required: true, immutable: true, enum: ['ATTACHED_ORIGINAL', 'REUSED_ORIGINAL'] },
  observedStateVersion: { type: String, required: true, immutable: true },
  outputStateVersion: { type: String, required: true, immutable: true },
  auditId: { type: mongoose.Schema.Types.ObjectId, required: true, immutable: true },
  rootSaveAuditId: { type: mongoose.Schema.Types.ObjectId, immutable: true, default: null },
  recordedAt: { type: Date, required: true, immutable: true },
}, { collection: 'evidence_original_request_receipts', strict: 'throw', versionKey: false, autoCreate: false, autoIndex: false })
schema.index({ customerId: 1, tenantId: 1, runtimeInstanceId: 1, sourceId: 1, requestKey: 1 }, { unique: true, name: 'unique_scoped_original_request' })
schema.index({ receiptId: 1 }, { unique: true, name: 'unique_original_request_receipt' })
schema.pre('validate', function () {
  const ref = assertOriginalContentReference(this.reference, { scope: this })
  if (originalHash(ref) !== this.referenceHash || ref.binding.sourceId !== this.sourceId) throw new Error('Original receipt binding is invalid.')
})
const immutable = () => Object.assign(new Error('Original request receipts are immutable.'), { status: 409, code: 'EVIDENCE_ORIGINAL_IMMUTABLE' })
schema.pre('save', function () { if (!this.isNew) throw immutable() })
for (const operation of ['updateOne', 'updateMany', 'findOneAndUpdate', 'replaceOne', 'deleteOne', 'deleteMany', 'findOneAndDelete']) schema.pre(operation, function () { throw immutable() })
export default mongoose.model('EvidenceOriginalRequestReceipt', schema)
