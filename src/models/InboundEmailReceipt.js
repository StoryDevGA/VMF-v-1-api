import mongoose from 'mongoose'

const digest = { type: String, required: true, match: /^[a-f0-9]{64}$/ }
const scopeId = { type: mongoose.Schema.Types.ObjectId, required: true }
const embedded = { _id: false, strict: 'throw' }
const heldAttachment = new mongoose.Schema({
  fileName: { type: String, required: true, maxlength: 100, match: /^[a-z0-9][\w .-]*\.txt$/i },
  mimeType: { type: String, required: true, enum: ['text/plain'] },
  sizeBytes: { type: Number, required: true, min: 1, max: 16 * 1024 },
  contentBase64: { type: String, required: true, maxlength: 4 * Math.ceil(16 * 1024 / 3) },
  sha256: digest,
}, embedded)
const heldMessage = new mongoose.Schema({
  subject: { type: String, required: true, maxlength: 240 },
  body: { type: String, required: true, maxlength: 4000 },
  attachment: { type: heldAttachment, required: true },
}, embedded)
export const heldEmailDisposition = 'HELD_IMMUTABLE_REVISION'
const mailgunAssessment = new mongoose.Schema({
  spamScore: { type: Number, required: true, validate: Number.isFinite },
  spf: { type: String, enum: ['pass', 'neutral', 'fail', 'softfail'] },
  dkim: { type: String, enum: ['pass', 'fail'] },
}, embedded)
const schema = new mongoose.Schema({
  _id: digest,
  addressId: digest,
  environment: { type: String, required: true },
  customerId: scopeId, tenantId: scopeId, projectId: scopeId, runtimeInstanceId: scopeId,
  runtimeInstanceKey: { type: String, required: true },
  messageId: { type: String, required: true, maxlength: 255 },
  sender: { type: String, required: true, maxlength: 254 },
  sentAt: { type: Date, required: true },
  receivedAt: { type: Date, required: true },
  payloadHash: digest,
  firstDeliveryHash: digest,
  mailgun: { type: mailgunAssessment },
  disposition: { type: String, enum: ['EVIDENCE_REGISTERED', heldEmailDisposition], default: 'EVIDENCE_REGISTERED' },
  heldMessage: { type: heldMessage, select: false, required() { return this.disposition === heldEmailDisposition } },
  sourceIds: { type: [String], required: true },
  evidenceObjectIds: { type: [String], required: true },
  stateVersion: { type: String, required: true },
  auditId: scopeId,
}, { collection: 'inbound_email_receipts', strict: 'throw', versionKey: false, autoCreate: false, autoIndex: false })

schema.pre('validate', function validateDisposition() {
  if (this.disposition === heldEmailDisposition && (this.sourceIds?.length || this.evidenceObjectIds?.length)) {
    this.invalidate('disposition', 'Held email cannot have registered evidence.')
  }
  if (this.heldMessage && this.disposition !== heldEmailDisposition) {
    this.invalidate('heldMessage', 'Only a held receipt can retain email content.')
  }
})

export default mongoose.model('InboundEmailReceipt', schema)
