import mongoose from 'mongoose'
import { EVIDENCE_PACKAGE_VERSION, boundedPackageJson, packageHash } from '../services/evidencePackageContract.js'

const text = max => ({ type: String, required: true, maxlength: max, immutable: true })
const id = ref => ({ type: mongoose.Schema.Types.ObjectId, ref, required: true, immutable: true })
const hash = { ...text(64), match: /^[a-f0-9]{64}$/ }
const schema = new mongoose.Schema({
  customerId: id('Customer'), tenantId: id('Tenant'), runtimeInstanceId: id('RuntimeInstance'),
  runtimeInstanceKey: text(160), receiptId: { ...text(36), match: /^[a-f0-9-]{36}$/ },
  kind: { ...text(12), enum: ['BATCH', 'FREEZE', 'PACKAGE'] },
  contractVersion: { ...text(80), enum: [EVIDENCE_PACKAGE_VERSION] },
  requestKey: { ...text(36), match: /^[a-f0-9-]{36}$/ }, payloadHash: hash,
  basisStateVersion: text(100), actorUserId: id('User'), createdAt: { type: Date, required: true, immutable: true },
  body: { type: mongoose.Schema.Types.Mixed, required: true, immutable: true }, bodyHash: hash,
  auditId: id('AuditLog'), auditSignatureVersion: { type: Number, required: true, min: 1, immutable: true },
}, { collection: 'runtime_evidence_package_receipts', strict: 'throw', versionKey: false, minimize: false })
schema.index({ customerId: 1, tenantId: 1, runtimeInstanceId: 1, kind: 1, requestKey: 1 },
  { unique: true, name: 'unique_scoped_package_request' })
schema.index({ customerId: 1, tenantId: 1, runtimeInstanceId: 1, receiptId: 1 },
  { unique: true, name: 'unique_scoped_package_receipt' })
schema.index({ customerId: 1, tenantId: 1, runtimeInstanceId: 1, kind: 1, createdAt: -1, _id: -1 },
  { name: 'scoped_package_receipt_history' })
schema.pre('validate', function () {
  try { if (packageHash(boundedPackageJson(this.body)) !== this.bodyHash) this.invalidate('body', 'Invalid package body hash.') }
  catch { this.invalidate('body', 'Invalid package receipt body.') }
})
schema.pre('save', function () { if (!this.isNew) throw new Error('Evidence package receipts are append-only.') })
for (const operation of ['updateOne', 'updateMany', 'findOneAndUpdate', 'replaceOne', 'findOneAndReplace', 'deleteOne', 'deleteMany', 'findOneAndDelete', 'bulkWrite'])
  schema.pre(operation, function () { throw new Error('Evidence package receipts are append-only.') })
schema.pre('insertMany', function () { throw new Error('Use validated evidence package receipt creation.') })
export default mongoose.model('RuntimeEvidencePackageReceipt', schema)
