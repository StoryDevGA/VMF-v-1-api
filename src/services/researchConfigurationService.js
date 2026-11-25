import { assessPublicResearchSourceAccess } from './publicResearchSourceAccessContract.js'
import { CONTROLLED_REPLAY_BINDINGS, verifyProviderFreeSearchReceiptScope } from '../constants/controlledReplayBindings.js'
import { resolveControlledReplayAcquisition, assertControlledReplayCurrent, PROVIDER_FREE_SEARCH_FIXTURE,
  loadProviderFreeSearchFixture, PUBLIC_RESEARCH_FIXTURE, assertPublicResearchFixtureExecution } from './controlledReplayAcquisitionService.js'
import { resolvePublicResearchExecution } from './publicResearchOrchestrationService.js'
import { isCombinedPublicResearchPlan } from './publicResearchContract.js'
import { readPublicResearchOperatingPolicy } from '../config/publicResearchProvider.js'
import { assertProviderFreeSearchStartAction } from './runtimeActionExecutionService.js'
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
const fixtureStartFor = async ({ runtime, configuration, basis, canEdit, currency }, args, session) => {
  const unavailable = reason => ({ contractVersion: 'controlled-fixture-start.v1', eligible: false, reason })
  if (!configuration || !canEdit || currency !== 'CURRENT_BASIS') return unavailable('BASIS_UNAVAILABLE')
  const settings = configuration.settings
  if (settings.sources.length === 1 && settings.sources[0] === 'SEARCH') {
    const unavailableSearch = reason => ({ contractVersion: 'provider-free-search-start.v1', eligible: false, reason })
    if (settings.startingUrls.length !== 1 || settings.startingUrls[0] !== PROVIDER_FREE_SEARCH_FIXTURE.targetUrl)
      return unavailableSearch('SETTINGS_UNSUPPORTED')
    try {
      await assertRuntimePermission({ actorUserId: args.actorUserId, scopes: args.scopes, customerId: runtime.customerId,
        tenantId: runtime.tenantId, permission: 'VMF_UPDATE', session, maxTimeMS: 2000 })
      await verifyProviderFreeSearchReceiptScope({ runtimeInstance: runtime, actorUserId: args.actorUserId, session })
      await loadProviderFreeSearchFixture()
      await assertProviderFreeSearchStartAction(args)
    } catch (error) {
      if ([403, 404, 409, 422].includes(error.status)) return unavailableSearch(error.details?.reason || 'ACTION_UNAVAILABLE')
      throw error
    }
    return { contractVersion: 'provider-free-search-start.v1', eligible: true, classification: 'LOCAL_SYNTHETIC_RECEIPT_ONLY',
      provider: 'TAVILY_SEARCH', receiptOnly: true, liveExecutionEnabled: false,
      actorUserId: String(args.actorUserId), scope: scopeFor(runtime), basis, fixture: PROVIDER_FREE_SEARCH_FIXTURE,
      selector: { configurationVersion: configuration.configurationVersion, configurationHash: configuration.configurationHash,
        basisStateVersion: basis.stateVersion } }
  }
  if (settings.sources.length !== 1 || settings.sources[0] !== 'WEBSITE' || settings.startingUrls.length !== 1)
    return unavailable('SETTINGS_UNSUPPORTED')
  const candidates = CONTROLLED_REPLAY_BINDINGS.filter(entry => {
    const binding = entry.binding
    return binding?.scope?.customerId === String(runtime.customerId) && binding.scope.tenantId === String(runtime.tenantId)
      && binding.scope.runtimeInstanceId === String(runtime.id) && binding.revisionId === runtime.runtimeInstanceKey
      && binding.actorUserId === String(args.actorUserId) && binding.basisStateVersion === basis.stateVersion
      && binding.fixture?.sourceUrl === settings.startingUrls[0]
  })
  if (candidates.length !== 1) return unavailable(candidates.length ? 'REGISTRATION_AMBIGUOUS' : 'NOT_REGISTERED')
  try {
    await assertRuntimePermission({ actorUserId: args.actorUserId, scopes: args.scopes, customerId: runtime.customerId,
      tenantId: runtime.tenantId, permission: 'VMF_UPDATE', session, maxTimeMS: 2000 })
  } catch (error) { if (error.status === 403) return unavailable('UPDATE_NOT_PERMITTED'); throw error }
  const payload = { controlledReplay: { bindingId: candidates[0].binding.bindingId }, expectedUpdatedAt: basis.updatedAt,
    acquisitionProfile: configuration.coverage }
  let context
  try {
    context = await resolveControlledReplayAcquisition({ payload, runtimeInstance: runtime, actorUserId: args.actorUserId, actionKey: 'BUILD_EVIDENCE_PACK', session })
    assertControlledReplayCurrent(context, runtime, payload)
  } catch (error) { if (error.status === 409) return unavailable(error.details?.reason || 'AUTHORITY_UNVERIFIED'); throw error }
  return { contractVersion: 'controlled-fixture-start.v1', eligible: true, classification: 'CONTROLLED_SYNTHETIC_REPLAY',
    actorUserId: String(args.actorUserId), scope: scopeFor(runtime), basis,
    bindingId: context.descriptor.binding.bindingId, bindingDigest: context.descriptor.provenance.bindingDigest,
    fixture: context.descriptor.binding.fixture,
    selector: { configurationVersion: configuration.configurationVersion, configurationHash: configuration.configurationHash,
      basisStateVersion: basis.stateVersion } }
}
const researchStartFor = async ({ runtime, configuration, basis, canEdit, currency }, args, session) => {
  const blocked = reason => ({ contractVersion: 'public-research-start.v1', eligible: false,
    mode: 'LIVE', liveExecutionEnabled: false, reason })
  if (!configuration || !canEdit || currency !== 'CURRENT_BASIS') return blocked('BASIS_UNAVAILABLE')
  const selector = { configurationVersion: configuration.configurationVersion, configurationHash: configuration.configurationHash,
    basisStateVersion: basis.stateVersion }
  const offline = configuration.settings.sources.length === 2 && ['SEARCH', 'WEBSITE'].every(key => configuration.settings.sources.includes(key))
    && configuration.settings.startingUrls.length === 1 && configuration.settings.startingUrls[0] === 'https://controlled-context.example/case-study'
  try {
    await assertRuntimePermission({ actorUserId: args.actorUserId, scopes: args.scopes, customerId: runtime.customerId,
      tenantId: runtime.tenantId, permission: 'VMF_UPDATE', session, maxTimeMS: 2000 })
    await assertProviderFreeSearchStartAction(args)
    if (offline) {
      const payload = { controlledReplay: { bindingId: PUBLIC_RESEARCH_FIXTURE.controlledBindingId }, expectedUpdatedAt: basis.updatedAt,
        acquisitionProfile: configuration.coverage }
      const controlledContext = await resolveControlledReplayAcquisition({ payload, runtimeInstance: runtime, actorUserId: args.actorUserId,
        actionKey: 'BUILD_EVIDENCE_PACK', session })
      await assertPublicResearchFixtureExecution({ configuration, runtimeInstance: runtime, actorUserId: args.actorUserId, controlledContext, payload, session })
    } else {
      const policy = readPublicResearchOperatingPolicy()
      if (!policy) return blocked('OPERATING_APPROVAL_NOT_RECORDED')
      const execution = await resolvePublicResearchExecution({ configuration, runtimeInstance: runtime, actorUserId: args.actorUserId, session,
        payload: { requestKey: policy.releaseId, expectedUpdatedAt: basis.updatedAt, researchConfiguration: selector,
          publicResearch: { mode: 'LIVE', releaseId: policy.releaseId } } })
      return { contractVersion: 'public-research-start.v1', eligible: true, mode: 'LIVE', liveExecutionEnabled: true,
        classification: 'NATIVE_PUBLIC_RESEARCH', actorUserId: String(args.actorUserId), scope: scopeFor(runtime), basis, selector, requestKey: policy.releaseId,
        ...(isCombinedPublicResearchPlan(execution.plan) ? { newsCapture: execution.plan.newsCapture } : {}),
        ...(execution.plan.githubCapture ? { githubCapture: execution.plan.githubCapture } : {}),
        ...(execution.plan.industryCapture ? { industryCapture: execution.plan.industryCapture } : {}) }
    }
    return { contractVersion: 'public-research-start.v1', eligible: true, mode: 'OFFLINE', liveExecutionEnabled: false,
      classification: 'CONTROLLED_PROVIDER_FREE_RESEARCH', actorUserId: String(args.actorUserId), scope: scopeFor(runtime), basis,
      selector, requestKey: null, fixture: PUBLIC_RESEARCH_FIXTURE }
  } catch (error) {
    if ([403, 404, 409, 422].includes(error.status)) return blocked(error.details?.reason || 'ACTION_UNAVAILABLE')
    throw error
  }
}
const view = async ({ runtime, configuration }, args, session) => {
  const basis = basisFor(runtime), canEdit = editable(runtime), currency = !configuration ? 'NOT_RECORDED'
    : configuration.basisStateVersion === basis.stateVersion && configuration.basisUpdatedAt === basis.updatedAt ? 'CURRENT_BASIS' : 'STALE_BASIS'
  const context = { runtime, configuration, basis, canEdit, currency }
  const fixtureStart = await fixtureStartFor(context, args, session)
  const operatingPolicy = readPublicResearchOperatingPolicy()
  const binding = operatingPolicy?.binding
  const providerConfigured = Boolean(configuration && binding
    && binding.customerId === String(runtime.customerId) && binding.tenantId === String(runtime.tenantId)
    && binding.runtimeInstanceId === String(runtime.id) && binding.runtimeInstanceKey === runtime.runtimeInstanceKey
    && binding.actorUserId === String(args.actorUserId) && binding.configurationVersion === configuration.configurationVersion
    && binding.configurationHash === configuration.configurationHash && binding.basisStateVersion === basis.stateVersion
    && binding.basisUpdatedAt === basis.updatedAt)
  const sourceAccess = configuration ? assessPublicResearchSourceAccess({ configuration, policy: operatingPolicy,
    scope: { customerId: String(runtime.customerId), tenantId: String(runtime.tenantId) }, editable: canEdit,
    current: currency === 'CURRENT_BASIS', providerConfigured,
    searchConfigured: Boolean(process.env.TAVILY_API_KEY?.trim()),
    environment: process.env.APP_ENV === 'development' || process.env.APP_ENV === 'test' ? 'DEVELOPMENT_TEST'
      : process.env.APP_ENV === 'production' ? 'PRODUCTION' : 'UNVERIFIED',
  }) : null
  return { contractVersion: 'public-research-configuration-read.v1', scope: scopeFor(runtime), basis, configuration, sourceAccess,
    editable: canEdit, currency, availability: { ...researchAvailability({ configuration, basis, editable: canEdit, currency }),
      fixtureStart, ...(!fixtureStart.eligible ? { researchStart: await researchStartFor(context, args, session) } : {}) } }
}
export const getResearchConfiguration = args => inTransaction(async session => view(await load(args, session), args, session))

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
    return view({ runtime, configuration: record }, args, session)
  })
}

// Existing action owner calls this only after controlled authority and replay lookup.
export const resolveResearchDispatchConfiguration = async ({ payload, fixtureUrl, ...args }) => {
  const data = await getResearchConfiguration(args), record = data.configuration, selector = payload.researchConfiguration
  if (!record || !data.editable || data.currency !== 'CURRENT_BASIS'
    || record.configurationVersion !== selector.configurationVersion || record.configurationHash !== selector.configurationHash
    || data.basis.stateVersion !== selector.basisStateVersion || data.basis.updatedAt !== payload.expectedUpdatedAt) {
    fail('RESEARCH_CONFIGURATION_STALE', 'Saved research settings or revision changed. Reload before dispatching.')
  }
  if (payload.acquisitionProfile !== record.coverage || record.settings.sources.length !== 1
    || record.settings.sources[0] !== 'WEBSITE' || record.settings.startingUrls.length !== 1
    || record.settings.startingUrls[0] !== fixtureUrl) {
    fail('RESEARCH_FIXTURE_SETTINGS_UNSUPPORTED', 'This controlled dispatch supports only its registered website fixture and saved coverage.')
  }
  return record
}
