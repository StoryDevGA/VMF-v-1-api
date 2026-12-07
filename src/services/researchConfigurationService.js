import { randomUUID } from 'node:crypto'
import mongoose from 'mongoose'
import RuntimeInstance from '../models/RuntimeInstance.js'
import AuditLog from '../models/AuditLog.js'
import auditService from './auditService.js'
import { getRuntimeInstance, assertRuntimePermission } from './runtimeInstanceService.js'
import { isRuntimeLocked, isRuntimeLifecycleTruthImmutable } from './runtimeActionPolicyService.js'
import { requireCanonicalRuntimeStateVersion } from './runtimeStateVersionService.js'
import { ACQUISITION_TRANSACTION_OPTIONS } from './acquisitionRunService.js'
import { saveResearchConfigurationSchema, configurationPurpose, researchConfigurationHash,
  validateStoredResearchConfiguration, researchAvailability } from './researchConfigurationContract.js'

const fail = (reason, message, status = 409) => {
  throw Object.assign(new Error(message), { status, code: status === 503 ? 'SERVICE_UNAVAILABLE' : 'CONFLICT', details: { reason } })
}
const scopeFor = runtime => ({ customerId: String(runtime.customerId), tenantId: String(runtime.tenantId),
  runtimeInstanceId: String(runtime.id), runtimeInstanceKey: runtime.runtimeInstanceKey })
const editable = runtime => runtime.status === 'ACTIVE' && !isRuntimeLocked({ runtimeInstance: runtime })
  && !isRuntimeLifecycleTruthImmutable(runtime.framework_state)
const basisFor = runtime => ({ stateVersion: requireCanonicalRuntimeStateVersion(runtime), updatedAt: new Date(runtime.updatedAt).toISOString() })
const inTransaction = async work => {
  const session = await mongoose.startSession()
  try {
    let result
    await session.withTransaction(async () => { result = await work(session) }, ACQUISITION_TRANSACTION_OPTIONS)
    return result
  } finally { await session.endSession() }
}
const load = async (args, session) => {
  const runtime = await getRuntimeInstance({ scopes: args.scopes, runtimeInstanceId: args.runtimeInstanceId, session,
    maxTimeMS: 2000, metadataMaxTimeMS: 2000,
    projection: 'customerId tenantId runtimeInstanceKey runtimeType revision stateVersion runtimeStateVersion updatedAt status executionStatus lockedAt framework_state.lock framework_state.publish framework_state.lifecycle framework_state.evidence_pack.sourceRegistry framework_state.evidence_pack.evidenceObjects controlledReplayIsolation',
  })
  // Read the private path only after ordinary scoped runtime authorization.
  const row = await RuntimeInstance.findOne({ _id: runtime.id, customerId: runtime.customerId, tenantId: runtime.tenantId })
    .select({ researchConfiguration: 1 }).session(session).maxTimeMS(2000).lean()
  if (!row) fail('RESEARCH_CONFIGURATION_BASIS_CHANGED', 'The revision changed. Reload before saving.')
  const configuration = row.researchConfiguration === undefined ? null : validateStoredResearchConfiguration(row.researchConfiguration, runtime)
  if (configuration) {
    const audit = await AuditLog.findOne({ _id: configuration.saveAuditId, resourceId: runtime.id,
      'scope.customerId': runtime.customerId, 'scope.tenantId': runtime.tenantId,
      action: auditService.AUDIT_ACTIONS.RUNTIME_RESEARCH_CONFIGURATION_SAVED,
      resourceType: auditService.RESOURCE_TYPES.RuntimeInstance }).session(session).maxTimeMS(2000)
    if (!audit?.verifySignature() || String(audit.actorUserId) !== configuration.savedBy
      || audit.diff?.configurationVersion !== configuration.configurationVersion
      || audit.diff?.configurationHash !== configuration.configurationHash) {
      fail('RESEARCH_CONFIGURATION_AUDIT_UNVERIFIED', 'Saved research configuration audit could not be verified.', 503)
    }
  }
  return { runtime, configuration }
}
// The receipt owner shares this exact signed, session-bound read. It grants no execution.
export const loadResearchConfigurationForReceipt = (args, session) => load(args, session)
// Saved settings remain a signed read for historical receipts and external
// research prompts. They no longer prepare or advertise the retired executor.
const view = ({ runtime, configuration }) => {
  const basis = basisFor(runtime), canEdit = editable(runtime), currency = !configuration ? 'NOT_RECORDED'
    : configuration.basisStateVersion === basis.stateVersion && configuration.basisUpdatedAt === basis.updatedAt ? 'CURRENT_BASIS' : 'STALE_BASIS'
  const availability = researchAvailability({ configuration, basis, editable: canEdit, currency })
  const reason = 'RESEARCH_EXECUTION_RETIRED'
  return { contractVersion: 'public-research-configuration-read.v1', scope: scopeFor(runtime), basis,
    configuration, sourceAccess: null, editable: canEdit, currency,
    availability: { ...availability, reason, requestMapping: null,
      categories: availability.categories.map(category => category.selected
        ? { ...category, status: 'UNAVAILABLE', reason } : category),
      fixtureStart: { contractVersion: 'controlled-fixture-start.v1', eligible: false, reason },
      researchStart: { contractVersion: 'public-research-start.v1', eligible: false, mode: 'LIVE', liveExecutionEnabled: false, reason },
    } }
}
export const getResearchConfiguration = args => inTransaction(async session => view(await load(args, session)))

export const saveResearchConfiguration = async args => {
  const payload = saveResearchConfigurationSchema.parse(args.payload)
  const configurationVersion = randomUUID()
  return inTransaction(async session => {
    const current = await load(args, session), { runtime, configuration } = current
    await assertRuntimePermission({ actorUserId: args.actorUserId, scopes: args.scopes,
      customerId: runtime.customerId, tenantId: runtime.tenantId, permission: 'VMF_UPDATE', session, maxTimeMS: 2000 })
    if (!editable(runtime)) fail('RESEARCH_CONFIGURATION_LOCKED', 'Research settings cannot change this locked, published or inactive revision.')
    const basis = basisFor(runtime)
    if (payload.expectedUpdatedAt !== basis.updatedAt || payload.expectedStateVersion !== basis.stateVersion
      || payload.expectedConfigurationVersion !== (configuration?.configurationVersion || null)) {
      fail('RESEARCH_CONFIGURATION_STALE', 'The revision or saved configuration changed. Reload before saving.')
    }
    const record = { contractVersion: 'public-research-configuration.v1', configurationVersion, scope: scopeFor(runtime),
      basisStateVersion: basis.stateVersion, basisUpdatedAt: basis.updatedAt,
      contextSource: 'USER_PREPARED_CONTEXT_BRIEF', context: payload.context, coverage: payload.coverage,
      purpose: configurationPurpose(payload.context), settings: payload.settings, savedAt: new Date().toISOString(), savedBy: String(args.actorUserId) }
    record.configurationHash = researchConfigurationHash(record)
    const audit = await auditService.log({ actorUserId: args.actorUserId, scope: scopeFor(runtime),
      action: auditService.AUDIT_ACTIONS.RUNTIME_RESEARCH_CONFIGURATION_SAVED, resourceType: auditService.RESOURCE_TYPES.RuntimeInstance,
      resourceId: runtime.id, requestId: args.requestId,
      summary: 'Saved research configuration without executing research.',
      diff: { configurationVersion, configurationHash: record.configurationHash,
        previousConfigurationVersion: configuration?.configurationVersion || null, basisStateVersion: basis.stateVersion } },
    { session, throwOnError: true })
    if (!audit?._id || !audit.verifySignature()) fail('RESEARCH_CONFIGURATION_AUDIT_UNVERIFIED', 'Research configuration save audit is unavailable.', 503)
    record.saveAuditId = String(audit._id)
    validateStoredResearchConfiguration(record, runtime)
    const result = await RuntimeInstance.updateOne({ _id: runtime.id, customerId: runtime.customerId, tenantId: runtime.tenantId,
      runtimeInstanceKey: runtime.runtimeInstanceKey, updatedAt: runtime.updatedAt, status: runtime.status,
      ...(runtime.stateVersion ? { stateVersion: runtime.stateVersion } : { runtimeStateVersion: runtime.runtimeStateVersion }),
      'researchConfiguration.configurationVersion': configuration?.configurationVersion || { $exists: false } },
    { $set: { researchConfiguration: record } }, { session, runValidators: true, timestamps: false })
    if (result.matchedCount !== 1) fail('RESEARCH_CONFIGURATION_STALE', 'The revision or saved configuration changed. Reload before saving.')
    return view({ runtime, configuration: record })
  })
}
