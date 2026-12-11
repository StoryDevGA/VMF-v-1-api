import mongoose from 'mongoose'

const rotationReceipt = new mongoose.Schema({
  nonce: { type: String, required: true, match: /^[a-f0-9]{32}$/ },
  successorId: { type: String, required: true, match: /^[a-f0-9]{64}$/ },
}, { _id: false, strict: 'throw' })

// The primary key is the hash of the environment and verified envelope recipient.
// Operators bind it to a specific project revision before enabling intake.
const schema = new mongoose.Schema({
  _id: { type: String, required: true, match: /^[a-f0-9]{64}$/ },
  environment: { type: String, required: true, immutable: true },
  customerId: { type: mongoose.Schema.Types.ObjectId, required: true, immutable: true },
  tenantId: { type: mongoose.Schema.Types.ObjectId, required: true, immutable: true },
  projectId: { type: mongoose.Schema.Types.ObjectId, required: true, immutable: true },
  runtimeInstanceId: { type: mongoose.Schema.Types.ObjectId, required: true, immutable: true },
  runtimeInstanceKey: { type: String, required: true, immutable: true },
  enabled: { type: Boolean, required: true, default: false },
  admissions: { type: Number, required: true, default: 0, min: 0 },
  rotation: { type: rotationReceipt, select: false },
}, { collection: 'inbound_email_addresses', strict: 'throw', versionKey: false, autoCreate: false, autoIndex: false })

export default mongoose.model('InboundEmailAddress', schema)
