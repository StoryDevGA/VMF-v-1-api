import mongoose from 'mongoose'

const id = ref => ({ type: mongoose.Schema.Types.ObjectId, ref, required: true, immutable: true })
const text = max => ({ type: String, required: true, maxlength: max, immutable: true })
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/
const schema = new mongoose.Schema({
  contractVersion: { ...text(40), enum: ['web-research.v1'] },
  customerId: id('Customer'), tenantId: id('Tenant'), runtimeInstanceId: id('RuntimeInstance'),
  runtimeInstanceKey: text(160), actorUserId: id('User'),
  runId: { ...text(36), match: uuid }, attemptId: { ...text(36), match: uuid },
  requestKeys: { type: [String], required: true, validate: keys => keys.length > 0 && keys.length <= 100 && keys.every(key => uuid.test(key)) },
  fingerprint: { ...text(64), match: /^[a-f0-9]{64}$/ },
  input: { type: mongoose.Schema.Types.Mixed, required: true, immutable: true },
  binding: { type: mongoose.Schema.Types.Mixed, required: true, immutable: true },
  briefHash: { ...text(71), match: /^sha256:[a-f0-9]{64}$/ },
  provider: { ...text(20), enum: ['OPENAI'] }, model: text(100),
  ownerToken: { ...text(36), match: uuid, select: false },
  active: { type: Boolean, required: true },
  status: { type: String, required: true, enum: ['RUNNING', 'DISCOVERED', 'SUCCEEDED', 'PARTIALLY_SUCCEEDED', 'FAILED', 'INTERRUPTED'] },
  phase: { type: String, enum: ['DISCOVERY', 'CAPTURE', 'SOURCE_SAVED', 'ORIGINAL_RETAINED', 'EVIDENCE_SAVED'] },
  captures: { type: [mongoose.Schema.Types.Mixed], default: [], validate: values => values.length <= 4 },
  publications: { type: [mongoose.Schema.Types.Mixed], default: [], validate: values => values.length <= 8 },
  createdAt: { type: Date, required: true, immutable: true }, deadlineAt: { type: Date, required: true, immutable: true }, completedAt: Date,
  result: { type: mongoose.Schema.Types.Mixed, default: undefined }, reason: { type: String, maxlength: 80 },
  resultHash: { type: String, match: /^[a-f0-9]{64}$/ },
  admissionAuditId: id('AuditLog'), terminalAuditId: { type: mongoose.Schema.Types.ObjectId, ref: 'AuditLog' },
}, { collection: 'web_research_runs', strict: 'throw', versionKey: false, autoCreate: false, autoIndex: false })
schema.index({ customerId: 1, tenantId: 1, runtimeInstanceId: 1, actorUserId: 1, requestKeys: 1 },
  { unique: true, name: 'unique_web_research_request' })
schema.index({ customerId: 1, tenantId: 1, runtimeInstanceId: 1, actorUserId: 1, fingerprint: 1 },
  { unique: true, partialFilterExpression: { active: true }, name: 'unique_inflight_web_research' })
schema.index({ customerId: 1, tenantId: 1, runtimeInstanceId: 1, runId: 1 },
  { unique: true, name: 'unique_web_research_run' })
schema.index({ customerId: 1, tenantId: 1, runtimeInstanceId: 1, createdAt: -1, _id: -1 },
  { name: 'web_research_history' })
export default mongoose.model('WebResearchRun', schema)
