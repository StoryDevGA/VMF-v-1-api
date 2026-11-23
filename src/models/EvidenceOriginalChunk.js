import mongoose from 'mongoose'
import { originalByteHash, ORIGINAL_CHUNK_BYTES } from '../services/evidenceOriginalContentContract.js'
const schema = new mongoose.Schema({
  originalId: { type: String, required: true, immutable: true },
  customerId: { type: mongoose.Schema.Types.ObjectId, required: true, immutable: true },
  tenantId: { type: mongoose.Schema.Types.ObjectId, required: true, immutable: true },
  runtimeInstanceId: { type: mongoose.Schema.Types.ObjectId, required: true, immutable: true },
  sourceId: { type: String, required: true, immutable: true },
  chunkIndex: { type: Number, required: true, immutable: true, min: 0, max: 159 },
  byteHash: { type: String, required: true, immutable: true },
  byteLength: { type: Number, required: true, immutable: true, min: 1, max: ORIGINAL_CHUNK_BYTES },
  bytes: { type: Buffer, required: true, immutable: true, select: false },
}, { collection: 'evidence_original_chunks', strict: 'throw', versionKey: false, autoCreate: false, autoIndex: false,
  toJSON: { transform: (_doc, value) => { delete value.bytes; return value } } })
schema.index({ customerId: 1, tenantId: 1, runtimeInstanceId: 1, sourceId: 1, originalId: 1, chunkIndex: 1 },
  { unique: true, name: 'unique_scoped_original_chunk' })
schema.pre('validate', function () {
  if (!Buffer.isBuffer(this.bytes) || this.bytes.length !== this.byteLength || originalByteHash(this.bytes) !== this.byteHash) throw new Error('Original chunk hash is invalid.')
})
const immutable = () => Object.assign(new Error('Original chunks are immutable.'), { status: 409, code: 'EVIDENCE_ORIGINAL_IMMUTABLE' })
schema.pre('save', function () { if (!this.isNew) throw immutable() })
for (const operation of ['updateOne', 'updateMany', 'findOneAndUpdate', 'replaceOne', 'deleteOne', 'deleteMany', 'findOneAndDelete']) schema.pre(operation, function () { throw immutable() })
export default mongoose.model('EvidenceOriginalChunk', schema)
