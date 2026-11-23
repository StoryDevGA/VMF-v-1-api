import mongoose from 'mongoose'
import { neutralHash, NEUTRAL_RECEIPT_VERSION } from '../services/evidenceNeutralQualificationContract.js'

const id = ref => ({ type: mongoose.Schema.Types.ObjectId, ref, required: true, immutable: true })
const text = max => ({ type: String, required: true, maxlength: max, immutable: true })
const hash = { ...text(71), match: /^sha256:[a-f0-9]{64}$/ }
const schema = new mongoose.Schema({
  customerId: id('Customer'), tenantId: id('Tenant'), runtimeInstanceId: id('RuntimeInstance'),
  runtimeInstanceKey: text(160), evidenceObjectId: text(240), receiptId: { ...text(36), match: /^[a-f0-9-]{36}$/ },
  contractVersion: { ...text(80), enum: [NEUTRAL_RECEIPT_VERSION] }, requestKey: text(36),
  payloadHash: hash, bodyHash: hash, actorUserId: id('User'), createdAt: { type: Date, required: true, immutable: true },
  body: { type: mongoose.Schema.Types.Mixed, required: true, immutable: true },
  auditId: id('AuditLog'), auditSignatureVersion: { type: Number, required: true, immutable: true },
}, { collection: 'runtime_evidence_qualification_receipts', strict: 'throw', versionKey: false, minimize: false })
schema.index({ customerId: 1, tenantId: 1, runtimeInstanceId: 1, evidenceObjectId: 1, requestKey: 1 },
  { unique: true, name: 'unique_scoped_qualification_request' })
schema.index({ customerId: 1, tenantId: 1, runtimeInstanceId: 1, receiptId: 1 },
  { unique: true, name: 'unique_scoped_qualification_receipt' })
schema.index({ customerId: 1, tenantId: 1, runtimeInstanceId: 1, evidenceObjectId: 1, createdAt: -1, receiptId: -1 },
  { name: 'scoped_qualification_history' })
schema.pre('validate', function () {
  try {
    if (!this.body || neutralHash(this.body) !== this.bodyHash) this.invalidate('body', 'Invalid qualification receipt body hash.')
  } catch { this.invalidate('body', 'Invalid qualification receipt body hash.') }
})
schema.pre('save', function () { if (!this.isNew) throw new Error('Qualification receipts are append-only.') })
for (const operation of ['updateOne', 'updateMany', 'findOneAndUpdate', 'replaceOne', 'findOneAndReplace',
  'deleteOne', 'deleteMany', 'findOneAndDelete', 'bulkWrite']) {
  schema.pre(operation, function () { throw new Error('Qualification receipts are append-only.') })
}
schema.pre('insertMany', function () { throw new Error('Use validated qualification receipt creation.') })
export default mongoose.model('RuntimeEvidenceQualificationReceipt', schema)
