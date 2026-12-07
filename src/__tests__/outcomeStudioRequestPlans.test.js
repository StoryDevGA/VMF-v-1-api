import { randomUUID, createHmac, createHash } from 'node:crypto'
import { jest } from '@jest/globals'
import mongoose from 'mongoose'
import { OutcomeKnowledgeCompositionPlan, RuntimeInstance, AuditLog, Customer, Tenant, FrameworkPackage } from '../models/index.js'
import { getRuntimeOutcomePlanningEvidence, RUNTIME_STATE_V2_COLLECTIONS } from '../services/runtimeStateRepository.js'
import { getRuntimeOutcomeEvidenceContractSnapshot } from '../services/runtimeStateRepository.js'
import { readRuntimeEvidenceToMeaningContract, getSourceAssertionProposalContext } from '../services/outcomeRuntimeEvidenceToMeaningService.js'
import encryption from '../services/fieldEncryptionService.js'
import { OUTCOME_KCP_OPERATIONS } from '../constants/outcomeGovernedQuality.js'
import { buildOutcomeKnowledgeCompositionPlanCandidate, buildOutcomeKnowledgeCompositionPlanForRuntime } from '../services/outcomeKnowledgeCompositionPlanService.js'
import { buildOutcomePlanningRuntimeEvidence, OUTCOME_PLANNING_EVIDENCE_VERSIONS,
  FRAMEWORK_OUTCOME_CLAIM_TYPES, FRAMEWORK_OUTCOME_HANDOFF_POLICY_VERSION } from '../services/outcomeFrameworkHandoffService.js'
import { inferOutcomeStudioRequestIntent, planOutcomeStudioRequest, confirmOutcomeStudioRequestPlan, retrieveOutcomeStudioRequestPlan } from '../services/outcomeStudioRequestPlanService.js'
import { makeNativeSourceAssertionFixture } from './fixtures/outcomeNativeSourceAssertionFixtures.js'
const ids = {
  runtime: new mongoose.Types.ObjectId('6a6c8115bb9cebc18a1eca9c'),
  tenant: new mongoose.Types.ObjectId('6a6b14eca737c717e99b8069'),
  customer: new mongoose.Types.ObjectId('6a6b12fea737c717e99b7f6b'),
  actor: new mongoose.Types.ObjectId('6a6b135ba737c717e99b7f8a'),
  plan: new mongoose.Types.ObjectId('6a7000000000000000000001'),
}

const runtimeUpdatedAt = '2026-08-02T18:59:29.591Z'
const emptyRelationshipHash = '4f53cda18c2baa0c0354bb5f9a3ecbe5ed12ab4d8e11ba873c2f11161202b945'

const makeSection = (key, suffix) => ({
  state: { status: 'ACCEPTED' },
  accepted: {
    sectionKey: key,
    runtimePath: `framework_state.sections.${key}`,
    truthHash: `sha256:${suffix.repeat(64).slice(0, 64)}`,
    acceptedAt: '2026-08-01T20:00:00.000Z',
    acceptedBy: ids.actor,
    sourceActionKey: 'GENERATE_SECTION',
    sourceGeneratedAt: '2026-08-01T19:59:00.000Z',
  },
})

const makeRuntime = () => ({
  _id: ids.runtime,
  tenantId: ids.tenant,
  customerId: ids.customer,
  runtimeInstanceKey: 'value-narrative-qa',
  runtimeType: 'VALUE_NARRATIVE',
  frameworkKey: 'VMF',
  packageKey: 'standard-package-vmf-3-1-3-rkm',
  packageVersion: '3.1.3',
  status: 'LOCKED',
  updatedAt: new Date(runtimeUpdatedAt),
  framework_state: {
    sections: {
      customer_context: makeSection('customer_context', 'a'),
      output_requirements: makeSection('output_requirements', 'b'),
    },
    publish: {
      snapshot: {
        snapshotId: 'publish-snapshot-qa',
        snapshotHash: 'c'.repeat(64),
      },
    },
    lock: {
      state: 'LOCKED',
      locked: true,
      lockedAt: '2026-08-02T18:59:29.533Z',
      lockedBy: ids.actor,
      publish: {
        snapshotId: 'publish-snapshot-qa',
        snapshotHash: 'c'.repeat(64),
      },
      snapshot: {
        snapshotId: 'lock-snapshot-qa',
        snapshotHash: 'd'.repeat(64),
      },
      anchor: {
        replayAnchorId: 'replay-anchor-qa',
        replayAnchorHash: 'e'.repeat(64),
      },
      evidence: {
        dependencySnapshotId: 'dependency-snapshot-qa',
        dependencySnapshotHash: 'f'.repeat(64),
      },
      outputEligibility: { canonicalOutputEligible: true },
    },
  },
})

const makePack = ({ packType, packKey, knowledgeLayer, capabilityKey = '', suffix }) => ({
  activationId: `activation-${packKey}`,
  packId: `pack-${packKey}`,
  versionId: `version-${packKey}`,
  knowledgeAssetId: `QA-${packKey.toUpperCase()}`,
  packCategory: packType === 'TRUTH_CERTIFICATION' ? 'PLATFORM' : 'OUTCOME',
  purposeCategory: packType === 'TRUTH_CERTIFICATION' ? 'VALIDATION' : 'SYSTEM',
  knowledgeLayer,
  capabilityKey,
  packType,
  packKey,
  label: packKey,
  semanticVersion: '1.0.0',
  schemaVersion: '1.0.0',
  status: 'ACTIVE',
  scopeType: 'GLOBAL',
  scopeKey: 'GLOBAL',
  executionMode: packType === 'TRUTH_CERTIFICATION' ? 'POST_VALIDATION' : 'PROVIDER_CONTEXT',
  visibility: 'PLATFORM',
  workspaceCompatibility: ['OUTCOME'],
  contentHash: `sha256:${suffix.repeat(64).slice(0, 64)}`,
  relationshipContractVersion: 'SS002_RELATIONSHIP_V1',
  relationshipChecksum: emptyRelationshipHash,
  relationshipGovernanceError: '',
  dependencyReferences: [],
})

const mandatory = () => [
  makePack({ packType: 'ARL', packKey: 'adaptive-reasoning-layer', knowledgeLayer: 'REASONING', suffix: '1' }),
  makePack({ packType: 'RL', packKey: 'rendering-layer', knowledgeLayer: 'COMMUNICATION_PATTERN', suffix: '2' }),
  makePack({ packType: 'OUTPUT_SCHEMA', packKey: 'output-schemas-pack', knowledgeLayer: 'OUTPUT_SCHEMA', suffix: '3' }),
  makePack({ packType: 'TRUTH_CERTIFICATION', packKey: 'truth-certification-pack', knowledgeLayer: 'VALIDATION', suffix: '4' }),
  makePack({ packType: 'OUTPUT_TYPE_DEFINITION', packKey: 'outcome-output-types', knowledgeLayer: 'OUTPUT_TYPE', suffix: '5' }),
]

const requestPacks = () => ({
  truthDependency: makePack({ packType: 'TRUTH_CERTIFICATION', packKey: 'blocking-rules', knowledgeLayer: 'VALIDATION', suffix: '6' }),
  outputType: makePack({ packType: 'OUTPUT_TYPE_DEFINITION', packKey: 'executive-brief', knowledgeLayer: 'OUTPUT_TYPE', capabilityKey: 'executive-brief', suffix: '7' }),
  outputSchema: makePack({ packType: 'OUTPUT_SCHEMA', packKey: 'executive-brief-schema', knowledgeLayer: 'OUTPUT_SCHEMA', capabilityKey: 'executive-brief-schema', suffix: '8' }),
  style: makePack({ packType: 'STYLE', packKey: 'executive-briefing-style', knowledgeLayer: 'STYLE', capabilityKey: 'executive-brief-style', suffix: '9' }),
  excluded: makePack({ packType: 'STYLE', packKey: 'commercial-assessment-style', knowledgeLayer: 'STYLE', suffix: 'a' }),
})

const makeBinding = () => {
  const safeguards = mandatory()
  const packs = requestPacks()
  const selected = [...safeguards, packs.truthDependency, packs.outputType, packs.outputSchema, packs.style]
  return {
    status: 'READY',
    mode: 'REQUEST_SPECIFIC',
    policyKey: 'outcome-studio-v1-required-packs',
    policyVersion: '2.0.0',
    mandatorySafeguards: safeguards.filter((pack) => ['ARL', 'TRUTH_CERTIFICATION'].includes(pack.packType)),
    selectedByLayer: {
      COMMUNICATION_PATTERN: [safeguards[1]],
      VALIDATION: [packs.truthDependency],
      OUTPUT_TYPE: [safeguards[4], packs.outputType],
      OUTPUT_SCHEMA: [safeguards[2], packs.outputSchema],
      STYLE: [packs.style],
    },
    excludedCandidates: [{ reason: 'NOT_SELECTED', candidate: packs.excluded }],
    blockedPacks: [{ ...packs.excluded, blockedReason: 'SYSTEM_ONLY_PACK' }],
    missingDependencies: [],
    relationshipFailures: [],
    ambiguousCandidates: [],
    incompatibleCandidates: [],
    warnings: [],
    dependencyGraph: {
      nodes: selected.map((pack) => ({ nodeId: pack.activationId, activationId: pack.activationId })),
      edges: [
        { from: safeguards[3].activationId, to: packs.truthDependency.activationId, requirement: 'REQUIRED', relationshipType: 'REQUIRED_AT_RUNTIME', requiredAt: 'RUNTIME', cardinality: 'ONE' },
        { from: packs.outputType.activationId, to: packs.outputSchema.activationId, requirement: 'REQUIRED', relationshipType: 'REQUIRES_COMPATIBLE_PACK', requiredAt: 'RUNTIME', cardinality: 'ONE_OR_MORE' },
        { from: packs.outputType.activationId, to: packs.style.activationId, requirement: 'REQUIRED', relationshipType: 'REQUIRED_AT_RUNTIME', requiredAt: 'RUNTIME', cardinality: 'ONE' },
      ],
      cycles: [],
      depthOverflows: [],
    },
    lineage: {
      activationIds: selected.map((pack) => pack.activationId),
      versionIds: selected.map((pack) => pack.versionId),
      contentHashes: selected.map((pack) => pack.contentHash),
    },
    resolution: {
      request: { workspaceType: 'OUTCOME', requestedOutputTypeKey: 'executive-brief' },
      scopeCandidates: [{ scopeKey: 'GLOBAL' }],
    },
  }
}

const makeContext = () => ({
  contractVersion: 'outcome-studio-knowledge-context.v1',
  contextId: 'context-qa',
  status: 'READY',
  available: true,
  blockerReason: '',
  requestedOutputTypeKey: 'executive-brief',
  outputType: { key: 'executive-brief', label: 'Executive Brief', version: '1.0.0' },
  outputSchema: { key: 'executive-brief-schema', label: 'Executive Brief Schema', version: '1.0.0' },
  style: { key: 'executive-brief-style', label: 'Executive Briefing Style', version: '1.0.0' },
  renderer: { rendererKey: 'current-document' },
  warnings: [],
  lineage: { activationIds: ['activation-executive-brief'] },
})

const consumerIntent = () => ({
  outcome: 'One Parlon Executive Brief',
  decisionPurpose: 'Support the executive sponsor decision with governed meaning.',
  consumer: 'Quinn Fixture QA',
  audience: ['Quinn Fixture QA', 'Riley Fixture QA'],
  requestedOutputTypeKey: 'executive-brief',
  format: 'Executive Brief with searchable and accessible text',
  channel: '',
  requirements: ['Element-level lineage', 'Editable structure where supported'],
  unresolvedGaps: ['Exact delivery file type is not specified'],
})

const buildCandidate = (overrides = {}) => buildOutcomeKnowledgeCompositionPlanCandidate({
  runtime: overrides.runtime || makeRuntime(),
  binding: overrides.binding || makeBinding(),
  context: overrides.context || makeContext(),
  consumerIntent: overrides.consumerIntent || consumerIntent(),
})

const makePlanRecord = (candidate = buildCandidate()) => ({
  _id: ids.plan,
  planId: 'outcome_kcp_qa',
  planVersion: 1,
  contractVersion: candidate.payload.contractVersion,
  operation: OUTCOME_KCP_OPERATIONS.INITIAL,
  status: candidate.status,
  tenantId: ids.tenant,
  customerId: ids.customer,
  runtimeInstanceId: ids.runtime,
  runtimeInstanceKey: 'value-narrative-qa',
  runtimeType: 'VALUE_NARRATIVE',
  frameworkKey: 'VMF',
  packageKey: 'standard-package-vmf-3-1-3-rkm',
  packageVersion: '3.1.3',
  requestedOutputTypeKey: 'executive-brief',
  publishSnapshotId: candidate.payload.lockedTruth.publishSnapshotId,
  lockSnapshotId: candidate.payload.lockedTruth.lockSnapshotId,
  replayAnchorId: candidate.payload.lockedTruth.replayAnchorId,
  dependencySnapshotId: candidate.payload.lockedTruth.dependencySnapshotId,
  planFingerprint: candidate.planFingerprint,
  resolutionFingerprint: candidate.resolutionFingerprint,
  contextFingerprint: candidate.contextFingerprint,
  selectedPackCount: candidate.selectedPackCount,
  consideredPackCount: candidate.consideredPackCount,
  gapCount: candidate.gapCount,
  payload: candidate.payload,
  createdBy: ids.actor,
})

const newScope = () => ({ requestId: randomUUID(), runtimeInstanceId: ids.runtime, tenantId: ids.tenant, customerId: ids.customer })
const goodIndexes = () => [{ name: 'uniq_outcome_kcp_request_version', key: { runtimeInstanceId: 1, requestId: 1, planVersion: 1 }, unique: true }]
const matches = (row, filter) => Object.entries(filter).every(([key, value]) => value?.$exists !== undefined
  ? Object.prototype.hasOwnProperty.call(row, key) === value.$exists
  : String(row[key] ?? '') === String(value ?? ''))
const queryOf = (read) => {
  let sort
  const query = { sort: jest.fn((value) => { sort = value; return query }), session: jest.fn(() => query),
    lean: jest.fn(async () => read(sort)), then: (resolve, reject) => Promise.resolve().then(() => read(sort)).then(resolve, reject) }
  return query
}
const memoryState = () => {
  const state = { rows: [], audits: [], runtime: makeRuntime(), binding: makeBinding(), context: makeContext() }
  function Model(payload) {
    Object.assign(this, { sourcePlanId: '', sourcePlanFingerprint: '', reResolutionReason: '' }, payload)
    this._id = new mongoose.Types.ObjectId()
    this.save = async () => { state.rows.push(this); return this }
  }
  Model.findOne = jest.fn((filter) => queryOf((sort) => {
    const rows = state.rows.filter((row) => matches(row, filter))
    return (sort ? rows.sort((a, b) => b.planVersion - a.planVersion) : rows)[0] || null
  }))
  Model.collection = { listIndexes: jest.fn(() => ({ toArray: async () => goodIndexes() })) }
  state.session = { endSession: jest.fn(), withTransaction: async (fn) => {
    const rows = [...state.rows], audits = [...state.audits]
    try { return await fn() } catch (error) { state.rows = rows; state.audits = audits; throw error }
  } }
  state.deps = {
    OutcomeKnowledgeCompositionPlan: Model,
    RuntimeInstance: { findById: jest.fn(() => queryOf(() => state.runtime)) },
    mongoose: { startSession: jest.fn(async () => state.session) }, assertTransactionSupport: jest.fn(),
    assertRuntimePermission: jest.fn(async () => {}),
    resolveBinding: jest.fn(async () => ({ binding: state.binding })),
    resolveContext: jest.fn(async () => ({ context: state.context })),
    auditService: { AUDIT_ACTIONS: { OUTCOME_KNOWLEDGE_COMPOSITION_PLAN_CREATED: 'OUTCOME_KNOWLEDGE_COMPOSITION_PLAN_CREATED' },
      RESOURCE_TYPES: { OutcomeKnowledgeCompositionPlan: 'OutcomeKnowledgeCompositionPlan' },
      log: jest.fn(async (entry) => { state.audits.push(entry); return entry }) },
  }
  return state
}

const secret = 'synthetic-planning-receipt-secret-longer-than-32'
const receiptKey = createHmac('sha256', secret).update('outcome-studio.request-planning:encryption:v1').digest('hex')
const fixture = () => {
  const state = memoryState()
  state.runtime = buildOutcomePlanningRuntimeEvidence({ runtimeInstance: state.runtime,
    frameworkPackage: { packageKey: state.runtime.packageKey, version: state.runtime.packageVersion,
      sections: Object.keys(state.runtime.framework_state.sections).map((sectionKey) => ({
        sectionKey, runtimePath: `framework_state.sections.${sectionKey}`, required: true, sectionMode: 'GUIDED',
      })) } })
  const packs = requestPacks()
  state.binding.availableOutputTypes = [{ status: 'READY', capabilityKey: 'executive-brief', outputType: packs.outputType, outputSchema: packs.outputSchema }]
  Object.assign(state.deps, {
    resolveBinding: jest.fn(async ({ query }) => {
      if (!query.audienceKeys?.length || state.binding.selectedByLayer.AUDIENCE) return { binding: state.binding }
      const audiences = query.audienceKeys.map((capabilityKey) => makePack({ packType: 'AUDIENCE',
        packKey: capabilityKey.replace(/[^a-z0-9-]/gi, '-'), knowledgeLayer: 'AUDIENCE', capabilityKey, suffix: 'c' }))
      return { binding: { ...state.binding, selectedByLayer: { ...state.binding.selectedByLayer, AUDIENCE: audiences },
        lineage: { activationIds: [...state.binding.lineage.activationIds, ...audiences.map((pack) => pack.activationId)],
          versionIds: [...state.binding.lineage.versionIds, ...audiences.map((pack) => pack.versionId)],
          contentHashes: [...state.binding.lineage.contentHashes, ...audiences.map((pack) => pack.contentHash)] } } }
    }),
    receiptSecret: secret,
    readRuntimeControl: jest.fn(async () => state.runtime),
    readKcpRuntimeEvidence: jest.fn(async () => state.runtime),
    OutcomeSession: { findOne: jest.fn(() => ({ lean: async () => null })) },
  })
  return state
}
const args = (state, payload) => ({ actorUserId: ids.actor, runtimeInstanceId: ids.runtime, scopes: { fixture: true }, payload, deps: state.deps })
const start = (state) => planOutcomeStudioRequest(args(state, { prompt: 'Prepare an executive brief' }))
const complete = async (state, initial) => {
  let result = initial || await start(state)
  for (const prompt of ['Support the executive sponsor decision', 'Board; Finance']) {
    if (result.status === 'CONFIRMATION_REQUIRED') break
    result = await planOutcomeStudioRequest(args(state, { prompt, continuation: result.continuation }))
  }
  return result
}
const confirm = (state, result) => confirmOutcomeStudioRequestPlan({ ...args(state, { continuation: result.continuation, confirm: true }), requestId: result.requestId })

describe('prompt-only planning contract', () => {
  it('keeps Executive Team separate from Channel and carries requested optional layers through confirmation', async () => {
    const state = fixture()
    const channel = makePack({ packType: 'CHANNEL', packKey: 'linkedin-post-channel', knowledgeLayer: 'CHANNEL', capabilityKey: 'linkedin-post-channel', suffix: 'b' })
    state.binding.selectedByLayer.CHANNEL = [channel]
    state.binding.lineage.activationIds.push(channel.activationId)
    state.binding.lineage.versionIds.push(channel.versionId)
    state.binding.lineage.contentHashes.push(channel.contentHash)
    let result = await planOutcomeStudioRequest(args(state, { prompt: 'Prepare an executive brief for the Executive Team on LinkedIn.' }))
    expect(result.intent.audience).toEqual(['Executive Team'])
    result = await planOutcomeStudioRequest(args(state, { prompt: 'Support an executive decision', continuation: result.continuation }))
    expect(state.deps.resolveContext.mock.calls.every(([value]) => value.query.channelKey === 'linkedin-post-channel')).toBe(true)
    expect(result).toMatchObject({ planStatus: 'READY', compositionResolution: { blockers: [],
      selectedPacks: [expect.objectContaining({ capabilityKey: 'linkedin-post-channel', contentHash: channel.contentHash })] },
      evidenceToMeaning: { canExecute: false } })
    const saved = await confirm(state, result)
    expect(saved.plan.clarificationReceipt.compositionResolution).toEqual(result.clarificationReceipt.compositionResolution)
    expect(state.rows[0].payload.governedContext.compositionPacks).toEqual(result.compositionResolution.selectedPacks)
    expect(saved.plan.execution.canExecute).toBe(false)
  })
  it.each(['missing', 'ambiguous'])('exposes the requested Audience %s blocker without saving a plan', async (kind) => {
    const state = fixture()
    const selector = { knowledgeLayer: 'AUDIENCE', capabilityKey: 'executive-leadership-team' }
    state.binding.status = kind === 'ambiguous' ? 'AMBIGUOUS' : 'BLOCKED'
    if (kind === 'ambiguous') state.binding.ambiguousCandidates = [{ selector, requiredBy: 'REQUESTED_AUDIENCE', candidates: [] }]
    else state.binding.missingDependencies = [{ selector, requirement: 'REQUIRED', reason: 'REQUESTED_CAPABILITY_MISSING', requiredBy: 'REQUESTED_AUDIENCE' }]
    state.deps.resolveBinding = jest.fn(async ({ query }) => ({ binding: query.audienceKeys?.length
      ? state.binding : { ...state.binding, status: 'READY', missingDependencies: [], ambiguousCandidates: [] } }))
    let result = await planOutcomeStudioRequest(args(state, { prompt: 'Prepare an executive brief for the Executive Team.' }))
    result = await planOutcomeStudioRequest(args(state, { prompt: 'Support an executive decision', continuation: result.continuation }))
    const code = kind === 'ambiguous' ? 'REQUESTED_AUDIENCE_AMBIGUOUS' : 'REQUESTED_AUDIENCE_UNAVAILABLE'
    expect(result).toMatchObject({ status: 'BLOCKED', blockers: [code], execution: { canExecute: false },
      audienceResolution: { blockers: [{ code, capabilityKey: selector.capabilityKey }] } })
    expect(state.rows).toHaveLength(0)
    expect(state.audits).toHaveLength(0)
  })
  it('carries Audience selection through preview, confirmed receipt and downstream plan without clearing evidence blockers', async () => {
    const state = fixture()
    const audience = makePack({ packType: 'AUDIENCE', packKey: 'executive-leadership-team', knowledgeLayer: 'AUDIENCE',
      capabilityKey: 'executive-leadership-team', suffix: 'c' })
    state.binding.selectedByLayer.AUDIENCE = [audience]
    state.binding.lineage.activationIds.push(audience.activationId)
    state.binding.lineage.versionIds.push(audience.versionId)
    state.binding.lineage.contentHashes.push(audience.contentHash)
    let preview = await planOutcomeStudioRequest(args(state, { prompt: 'Prepare an executive brief for the Executive Team.' }))
    preview = await planOutcomeStudioRequest(args(state, { prompt: 'Support an executive decision', continuation: preview.continuation }))
    expect(preview).toMatchObject({ status: 'CONFIRMATION_REQUIRED', planStatus: 'READY', intent: { audience: ['Executive Team'] },
      evidenceToMeaning: { canExecute: false }, audienceResolution: { blockers: [] },
      selectedByLayer: { AUDIENCE: [expect.objectContaining({ activationId: audience.activationId, versionId: audience.versionId,
        scopeType: 'GLOBAL', scopeKey: 'GLOBAL', contentHash: audience.contentHash })] } })
    expect(state.deps.resolveBinding.mock.calls.some(([value]) => value.query.audienceKeys?.[0] === audience.capabilityKey)).toBe(true)
    expect(state.deps.resolveContext.mock.calls.every(([value]) => value.query.audienceKeys?.[0] === audience.capabilityKey)).toBe(true)
    const saved = await confirm(state, preview)
    expect(saved.plan.clarificationReceipt.audienceResolution).toEqual(preview.clarificationReceipt.audienceResolution)
    expect(saved.plan.outputContract.selectedByLayer.AUDIENCE).toEqual(preview.selectedByLayer.AUDIENCE)
    expect(state.rows[0].payload.governedContext.audiencePacks).toEqual(preview.selectedByLayer.AUDIENCE)
    expect(saved.plan.evidenceToMeaning.canExecute).toBe(false)
    expect(saved.plan.execution.canExecute).toBe(false)
  })
  it('pins new v2 state through confirmation and keeps old sealed continuations on v1', async () => {
    const current = fixture(), preview = await complete(current)
    const sealed = JSON.parse(encryption.decrypt(preview.continuation, receiptKey))
    expect(sealed.planningEvidenceVersion).toBe(OUTCOME_PLANNING_EVIDENCE_VERSIONS.V2)
    await confirm(current, preview)
    expect(current.deps.readKcpRuntimeEvidence.mock.calls.every(([value]) => value.planningEvidenceVersion === OUTCOME_PLANNING_EVIDENCE_VERSIONS.V2)).toBe(true)
    const historical = fixture(), started = await start(historical)
    const oldState = JSON.parse(encryption.decrypt(started.continuation, receiptKey))
    delete oldState.planningEvidenceVersion
    const old = await complete(historical, { ...started, continuation: encryption.encrypt(JSON.stringify(oldState), receiptKey) })
    await confirm(historical, old)
    expect(historical.deps.readKcpRuntimeEvidence.mock.calls.every(([value]) => value.planningEvidenceVersion === OUTCOME_PLANNING_EVIDENCE_VERSIONS.V1)).toBe(true)
    const bad = { ...sealed, planningEvidenceVersion: 'unknown' }
    await expect(confirm(current, { ...preview, continuation: encryption.encrypt(JSON.stringify(bad), receiptKey) })).rejects.toMatchObject({ code: 'OUTCOME_PLANNING_RECEIPT_INVALID' })
  })
  it.each([OUTCOME_PLANNING_EVIDENCE_VERSIONS.V2, OUTCOME_PLANNING_EVIDENCE_VERSIONS.V1, undefined])(
    'preserves stored planning version %s when reopening before explicit re-resolution', async (version) => {
      const state = fixture()
      if (version === undefined) delete state.runtime.planningEvidence.contractVersion
      else state.runtime.planningEvidence.contractVersion = version
      const boundaries = [{ claimType: 'SOURCE_ASSERTION', policyVersion: 'source-policy.v1', status: 'QUALIFIED' }]
      if (version === OUTCOME_PLANNING_EVIDENCE_VERSIONS.V2) state.runtime.planningEvidence.frameworkHandoff.claimBoundaries = boundaries
      const saved = await confirm(state, await complete(state))
      const before = JSON.stringify({ rows: state.rows, audits: state.audits })
      state.deps.readKcpRuntimeEvidence.mockClear()
      const retrieved = await retrieveOutcomeStudioRequestPlan({ ...args(state), requestId: saved.requestId, planId: saved.plan.planId })
      const reopened = JSON.parse(encryption.decrypt(retrieved.continuation, receiptKey))
      expect(reopened.planningEvidenceVersion).toBe(version)
      expect(retrieved.plan.currentness).toMatchObject({ current: false, evidenceStatus: 'NOT_REVALIDATED' })
      expect(state.deps.readKcpRuntimeEvidence).not.toHaveBeenCalled()
      expect(JSON.stringify({ rows: state.rows, audits: state.audits })).toBe(before)
      let next = await planOutcomeStudioRequest(args(state, { action: 'RE_RESOLVE', prompt: 'Use the same governed evidence', continuation: retrieved.continuation }))
      for (const prompt of ['Prepare an executive brief', 'Support the bounded decision', 'Board; Finance']) {
        if (next.status === 'CONFIRMATION_REQUIRED') break
        next = await planOutcomeStudioRequest(args(state, { prompt, continuation: next.continuation }))
      }
      expect(next.status).toBe('CONFIRMATION_REQUIRED')
      expect(state.deps.readKcpRuntimeEvidence).toHaveBeenCalled()
      expect(state.deps.readKcpRuntimeEvidence.mock.calls.every(([value]) => value.planningEvidenceVersion
        === (version || OUTCOME_PLANNING_EVIDENCE_VERSIONS.V1))).toBe(true)
      if (version === OUTCOME_PLANNING_EVIDENCE_VERSIONS.V2) expect(next.intent.runtimeIntegrity.frameworkHandoff.claimBoundaries).toEqual(boundaries)
      expect(JSON.stringify({ rows: state.rows, audits: state.audits })).toBe(before)
    })
  it.each(['unknown', null, {}])('rejects unsupported stored planning version %p before issuing a continuation', async (version) => {
    const state = fixture()
    state.runtime.planningEvidence.contractVersion = version
    const saved = await confirm(state, await complete(state))
    const before = JSON.stringify({ rows: state.rows, audits: state.audits })
    await expect(retrieveOutcomeStudioRequestPlan({ ...args(state), requestId: saved.requestId, planId: saved.plan.planId }))
      .rejects.toMatchObject({ code: 'OUTCOME_PLANNING_EVIDENCE_VERSION_UNSUPPORTED', status: 409 })
    expect(JSON.stringify({ rows: state.rows, audits: state.audits })).toBe(before)
  })
  it('infers the exact Parlon request and reaches confirmation without unnecessary questions or writes', async () => {
    const prompt = 'Create a Commercial Strategy and Decision Paper for Parlon leadership using the current governed Parlon evidence base. Focus on how Parlon should move from a coherent replacement proposition to a repeatable, evidence-backed buying decision system. Preserve all evidence boundaries, claim restrictions and governance gates.'
    const resolution = {
      selectedOutputType: { key: 'commercial-strategy-and-decision-paper', label: 'Commercial Strategy and Decision Paper' },
      audience: { label: 'Executive leadership' },
      purpose: { label: 'Decision or recommendation' },
    }
    expect(inferOutcomeStudioRequestIntent({ prompt, resolution, deliverables: [resolution.selectedOutputType] })).toMatchObject({
      originalRequest: prompt,
      requestedOutputTypeKey: 'commercial-strategy-and-decision-paper',
      audience: ['Parlon leadership'],
      decisionPurpose: 'how Parlon should move from a coherent replacement proposition to a repeatable, evidence-backed buying decision system',
      evidenceSource: 'the current governed Parlon evidence base',
      constraints: ['Preserve evidence boundaries', 'Preserve claim restrictions', 'Preserve governance gates'],
      format: 'document', channel: '', missingRequiredFields: [], clarificationQuestions: [],
    })

    const state = fixture()
    const commercial = requestPacks()
    commercial.outputType = { ...commercial.outputType, capabilityKey: 'commercial-strategy-and-decision-paper', label: 'Commercial Strategy and Decision Paper' }
    state.binding.availableOutputTypes = [{ status: 'READY', capabilityKey: 'commercial-strategy-and-decision-paper',
      outputType: commercial.outputType, outputSchema: commercial.outputSchema }]
    state.deps.buildKcpCandidate = jest.fn(async () => ({ status: 'READY', planFingerprint: 'a'.repeat(64) }))
    const preview = await planOutcomeStudioRequest(args(state, { prompt }))
    expect(preview).toMatchObject({ status: 'CONFIRMATION_REQUIRED', question: '',
      intent: { requestedOutputTypeKey: 'commercial-strategy-and-decision-paper', audience: ['Parlon leadership'],
        missingRequiredFields: [], clarificationQuestions: [] } })
    expect(state.rows).toHaveLength(0); expect(state.audits).toHaveLength(0)
  })

  it('does not replace the decision purpose with a later proof-check focus instruction', () => {
    const prompt = 'Create a Commercial Strategy and Decision Paper for Parlon using only the same accepted governed evidence summaries. Preserve source-presented Expressed Reality and claim-specific Qualified Reality for quantified, comparative, causal, outcome-style, proactive, transformational, and cost-related statements. Apply Framework proof-check only to quantified outcome measures, not general stakeholder imperatives or positioning.'
    const resolution = {
      selectedOutputType: { key: 'commercial-strategy-and-decision-paper', label: 'Commercial Strategy and Decision Paper' },
      audience: { label: 'Executive leadership' },
      purpose: { label: 'Decision or recommendation' },
    }

    expect(inferOutcomeStudioRequestIntent({ prompt, resolution, deliverables: [resolution.selectedOutputType] }))
      .toMatchObject({
        outcome: 'Create a Commercial Strategy and Decision Paper for Parlon using only the same accepted governed evidence summaries',
        decisionPurpose: 'Decision or recommendation',
        audience: ['Parlon'],
      })
  })

  it('collects genuinely missing facts without writes, then confirms once with a persisted Clarification receipt', async () => {
    const state = fixture(), first = await start(state)
    expect(first.status).toBe('CLARIFICATION_REQUIRED')
    expect(first.intent).toMatchObject({ requestedOutputTypeKey: 'executive-brief',
      missingRequiredFields: ['decisionPurpose', 'audience'] })
    expect(first.continuation).toMatch(/^enc:v1:/)
    expect(first.continuation).not.toContain(String(ids.actor))
    expect(JSON.stringify(first)).not.toContain(String(ids.runtime))
    const preview = await complete(state, first)
    expect(preview.status).toBe('CONFIRMATION_REQUIRED')
    expect(preview.intent).toMatchObject({ outcome: 'Prepare an executive brief',
      decisionPurpose: 'Support the executive sponsor decision', audience: ['Board', 'Finance'], channel: '' })
    expect(state.rows).toHaveLength(0); expect(state.audits).toHaveLength(0)
    expect(state.deps.OutcomeSession.findOne).not.toHaveBeenCalled()
    const saved = await confirm(state, preview)
    expect(saved).toMatchObject({ status: 'SAVED', execution: { canExecute: false }, plan: { planVersion: 1,
      clarificationReceipt: { stageKey: 'CLARIFICATION', status: 'PASSED', requestId: saved.requestId } } })
    expect(saved.plan).not.toHaveProperty('payload')
    expect(JSON.stringify(saved)).not.toContain(String(ids.tenant))
    expect(state.rows[0].payload.requestAssociation).toEqual({ sessionId: '' })
    expect(state.rows[0].payload.clarificationReceipt).toMatchObject({
      contractVersion: 'outcome-studio.clarification-execution-receipt.v1',
      stageKey: 'CLARIFICATION', status: 'PASSED', requestId: saved.requestId,
    })
    expect(state.rows).toHaveLength(1); expect(state.audits).toHaveLength(1)
  })
  it('re-infers a natural-language amendment before confirmation without persisting the preview', async () => {
    const state = fixture()
    state.deps.buildKcpCandidate = jest.fn(async () => ({ status: 'READY', planFingerprint: 'b'.repeat(64) }))
    const first = await complete(state)
    const amended = await planOutcomeStudioRequest(args(state, {
      action: 'RE_RESOLVE', continuation: first.continuation,
      prompt: 'Prepare an Executive Brief for the Board to decide the next investment step using the current governed evidence base.',
    }))
    expect(amended).toMatchObject({ status: 'CONFIRMATION_REQUIRED',
      intent: { audience: ['Board'], decisionPurpose: 'decide the next investment step using the current governed evidence base' } })
    expect(state.rows).toHaveLength(0); expect(state.audits).toHaveLength(0)
  })
  it.each(['SAVED', 'CONFIRMATION_REQUIRED'])('re-resolution clears inherited READY execution from %s before new clarification', async (phase) => {
    const state = fixture()
    const preview = await complete(state)
    const previous = phase === 'SAVED' ? await confirm(state, preview) : preview
    const sealed = JSON.parse(encryption.decrypt(previous.continuation, receiptKey))
    // Supported saved requests carry READY; a new clarification must never reuse it.
    sealed.execution = { status: 'READY', canExecute: true, reason: 'CLARIFICATION_CONFIRMED' }
    const before = { plans: state.rows.length, audits: state.audits.length }
    const re = await planOutcomeStudioRequest(args(state, {
      action: 'RE_RESOLVE', continuation: encryption.encrypt(JSON.stringify(sealed), receiptKey),
      prompt: 'Prepare an executive brief',
    }))
    expect(re).toMatchObject({ status: 'CLARIFICATION_REQUIRED', requestId: previous.requestId,
      execution: { status: 'BLOCKED', canExecute: false, reason: 'REQUEST_EXECUTION_NOT_ENABLED' } })
    expect(re.question).toBe(phase === 'SAVED' ? 'Which output type do you want? Use its name.' : 'What decision should this output support?')
    const nextState = JSON.parse(encryption.decrypt(re.continuation, receiptKey))
    expect(nextState.execution).toEqual(re.execution)
    if (phase === 'SAVED') expect(nextState).toMatchObject({ operation: 'RE_RESOLUTION',
      expectedCurrentPlanVersion: sealed.planVersion, sourcePlanId: sealed.planId,
      sourcePlanFingerprint: sealed.planFingerprint, reResolutionReason: 'Prepare an executive brief' })
    const next = await planOutcomeStudioRequest(args(state, { continuation: re.continuation,
      prompt: phase === 'SAVED' ? 'Prepare an executive brief' : 'Support the bounded decision' }))
    expect(next).toMatchObject({ status: 'CLARIFICATION_REQUIRED', requestId: previous.requestId,
      execution: { status: 'BLOCKED', canExecute: false } })
    expect({ plans: state.rows.length, audits: state.audits.length }).toEqual(before)
    expect(state.deps.assertRuntimePermission).toHaveBeenCalledWith(expect.objectContaining({
      actorUserId: ids.actor, permission: 'VMF_UPDATE',
    }))
  })
  it('samples the clock once per seal even when each sample advances', async () => {
    const state = fixture(); let clock = 100000
    state.deps.now = () => ++clock
    const first = await start(state)
    const claims = JSON.parse(encryption.decrypt(first.continuation, receiptKey))
    expect(claims.expiresAt - claims.issuedAt).toBe(1800000)
    expect((await planOutcomeStudioRequest(args(state, { prompt: 'Explicit outcome', continuation: first.continuation }))).status).toBe('CLARIFICATION_REQUIRED')
  })
  it.each(['expired', 'purpose', 'version', 'actor', 'tenant', 'customer', 'runtime', 'tampered', 'plaintext'])('rejects %s continuation without writes', async (kind) => {
    const state = fixture(), first = await start(state)
    const claim = JSON.parse(encryption.decrypt(first.continuation, receiptKey))
    if (kind === 'expired') state.deps.now = () => claim.expiresAt + 1
    if (kind === 'purpose') claim.purpose = 'login'
    if (kind === 'version') claim.version = 2
    if (kind === 'actor') claim.actorUserId = String(new mongoose.Types.ObjectId())
    if (kind === 'tenant') claim.scope.tenantId = String(new mongoose.Types.ObjectId())
    if (kind === 'customer') claim.scope.customerId = String(new mongoose.Types.ObjectId())
    if (kind === 'runtime') claim.scope.runtimeInstanceId = String(new mongoose.Types.ObjectId())
    let continuation = encryption.encrypt(JSON.stringify(claim), receiptKey)
    if (kind === 'tampered') continuation = continuation.slice(0, -6) + 'aaaaaa'
    if (kind === 'plaintext') continuation = JSON.stringify(claim)
    await expect(planOutcomeStudioRequest(args(state, { prompt: 'Answer', continuation }))).rejects.toMatchObject({ status: 403 })
    expect(state.rows).toHaveLength(0); expect(state.audits).toHaveLength(0)
  })
  it('reauthorizes every continuation, including confirmation after permission revocation', async () => {
    const state = fixture(), preview = await complete(state)
    state.deps.assertRuntimePermission.mockRejectedValue(Object.assign(new Error('deny'), { status: 403 }))
    await expect(confirm(state, preview)).rejects.toMatchObject({ status: 403 })
    expect(state.rows).toHaveLength(0)
  })
  it('requires an exact persisted session association and rechecks it at confirmation', async () => {
    const state = fixture()
    await expect(planOutcomeStudioRequest(args(state, { prompt: 'Executive brief', sessionId: 'foreign-session' }))).rejects.toMatchObject({ status: 404 })
    state.deps.OutcomeSession.findOne.mockImplementation((filter) => ({ lean: async () => filter.sessionId === 'owned' ? { sessionId: 'owned' } : null }))
    const first = await planOutcomeStudioRequest(args(state, { prompt: 'Executive brief', sessionId: 'owned' }))
    const preview = await complete(state, first)
    const saved = await confirm(state, preview)
    expect(state.rows[0].payload.requestAssociation).toEqual({ sessionId: 'owned' })
    for (const [filter] of state.deps.OutcomeSession.findOne.mock.calls) expect(filter).toMatchObject({ tenantId: String(ids.tenant), customerId: String(ids.customer), runtimeInstanceId: String(ids.runtime) })
    state.deps.OutcomeSession.findOne.mockReturnValue({ lean: async () => null })
    await expect(retrieveOutcomeStudioRequestPlan({ ...args(state), requestId: saved.requestId, planId: saved.plan.planId })).rejects.toMatchObject({ status: 404 })
  })
  it('historical confirm retry reuses original plan without duplicate audit after explicit re-resolution', async () => {
    const state = fixture(), firstPreview = await complete(state), first = await confirm(state, firstPreview)
    const re = await planOutcomeStudioRequest(args(state, { prompt: 'Decision changed', action: 'RE_RESOLVE', continuation: first.continuation }))
    const output = await planOutcomeStudioRequest(args(state, { prompt: 'Executive brief', continuation: re.continuation }))
    let next = await planOutcomeStudioRequest(args(state, { prompt: 'Changed explicit outcome', continuation: output.continuation }))
    for (const prompt of ['Approve next step', 'Sponsor', 'Board', 'PDF', 'skip', 'skip']) next = await planOutcomeStudioRequest(args(state, { prompt, continuation: next.continuation }))
    expect((await confirm(state, next)).plan.planVersion).toBe(2)
    const retry = await confirm(state, firstPreview)
    expect(retry.plan).toMatchObject({ planId: first.plan.planId, idempotent: true, currentness: { current: false, latestInRequest: false } })
    expect(state.rows).toHaveLength(2); expect(state.audits).toHaveLength(2)
  })
  it.each(['BLOCKED', 'AMBIGUOUS'])('no eligible %s configuration is blocked, not an intent question loop', async (status) => {
    const state = fixture(); state.binding.status = status
    const result = await start(state)
    expect(result).toMatchObject({ status: 'BLOCKED', question: '', blockers: ['NO_ELIGIBLE_OUTPUT_CONTRACT'] })
    expect(result.message).toMatch(/administrator/)
    expect(state.rows).toHaveLength(0)
  })
  it('available contracts plus unmatched customer intent requests clarification, not configuration repair', async () => {
    const state = fixture()
    const result = await planOutcomeStudioRequest(args(state, { prompt: 'Something unclear' }))
    expect(result.status).toBe('CLARIFICATION_REQUIRED'); expect(result.question).toMatch(/output type/)
  })
  it('requires explicit confirmation and rejects direct confirmation of an incomplete receipt', async () => {
    const state = fixture(), first = await start(state)
    await expect(confirm(state, first)).rejects.toMatchObject({ status: 422 })
    const preview = await complete(state, first)
    await expect(confirmOutcomeStudioRequestPlan({ ...args(state, { continuation: preview.continuation }), requestId: preview.requestId })).rejects.toMatchObject({ status: 422 })
    expect(state.rows).toHaveLength(0)
  })
  it('source evidence drift between preview and confirmation fails closed', async () => {
    const state = fixture(), preview = await complete(state)
    state.runtime.framework_state.sections.customer_context.accepted.truthHash = `sha256:${'1'.repeat(64)}`
    await expect(confirm(state, preview)).rejects.toMatchObject({ status: 409 })
    expect(state.rows).toHaveLength(0)
  })
  it('confirms unchanged semantic context despite a fresh resolver observation identity', async () => {
    const state = fixture(), preview = await complete(state)
    state.context.contextId = 'new-observation-context-id'
    state.context.lineage.resolvedAt = '2026-09-16T14:00:00.000Z'
    const saved = await confirm(state, preview)
    expect(saved.status).toBe('SAVED')
    expect(state.rows).toHaveLength(1)
  })
  it('rejects missing planning evidence with a stable stale error before persistence', async () => {
    const state = fixture(), preview = await complete(state)
    delete state.runtime.planningEvidence
    await expect(confirm(state, preview)).rejects.toMatchObject({ status: 409, details: { field: 'planningEvidence' } })
    expect(state.rows).toHaveLength(0)
    expect(state.audits).toHaveLength(0)
  })
})

describe('source proposal planning orchestration', () => {
  it.each(['v1', 'v2'])('confirms and reopens the same native %s proposal through the real candidate/compiler without redispatch', async version => {
    const native = await makeNativeSourceAssertionFixture(), state = fixture()
    const frameworkState = structuredClone(state.runtime.framework_state)
    frameworkState.lock.snapshot = native.input.sourceSnapshot.inventoryReceipt.frozenMembership.body.lockTruthRecord
    frameworkState.sections.customer_context.accepted.supportingEvidenceRefs = native.evidence.map(row => row.evidenceObjectId)
    state.runtime = buildOutcomePlanningRuntimeEvidence({ planningEvidenceVersion: OUTCOME_PLANNING_EVIDENCE_VERSIONS.V2,
      handoff: { claimBoundaries: FRAMEWORK_OUTCOME_CLAIM_TYPES.map(claimType => ({ claimType,
        policyVersion: FRAMEWORK_OUTCOME_HANDOFF_POLICY_VERSION, status: 'BLOCKED_UNLESS_ACCEPTED_EVIDENCE_AND_BOUNDARY_PASS' })) },
      runtimeInstance: { ...state.runtime, ...native.runtime,
      frameworkKey: 'VMF', updatedAt: new Date(runtimeUpdatedAt), framework_state: frameworkState },
    frameworkPackage: { packageKey: native.runtime.packageKey, version: native.runtime.packageVersion,
      sections: Object.keys(frameworkState.sections).map(sectionKey => ({ sectionKey,
        runtimePath: `framework_state.sections.${sectionKey}`, required: true, sectionMode: 'GUIDED' })) } })
    const structure = '1. Response purpose\n2. Source statements\n3. Limitations'
    const contents = {
      'executive-brief': `# Executive Brief\n\n## Required Structure\n${structure}\n\n## Governance Rules\n- Preserve source attribution and unknowns.`,
      'executive-brief-schema': `# Executive Brief Schema\n\n## Required Structure\n${structure}\n\n## Prohibited Content\n- Unsupported certainty`,
      'adaptive-reasoning-layer': 'pack:\n  key: adaptive-reasoning-layer\n  principle: Preserve source attribution.\ntruth_binding_rules:\n  must_preserve:\n    - Exact source wording\n  must_not:\n    - Invent business proof\nreasoning_stages:\n  - key: assess\n    purpose: Identify source limitations\nsafety_gates:\n  - key: truth\n    outcome: Preserve current evidence',
      'rendering-layer': 'pack:\n  key: rendering-layer\n  principle: Render the recorded source.\nrendering_rules:\n  must_include:\n    - Source limitations\n  must_not:\n    - Add unsupported certainty\ncustomer_safe_output:\n  sections:\n    - Source statements\n  prohibited:\n    - Unsupported claims\nexport_rules:\n  DOCUMENT:\n    allowed: true\n    customer_content_only: true\n  MARKDOWN:\n    allowed: true\n    customer_content_only: true',
    }
    state.binding.selectedByLayer.REASONING = state.binding.mandatorySafeguards.filter(pack => pack.packType === 'ARL')
    const packs = Object.values(state.binding.selectedByLayer).flat()
    for (const pack of packs) if (contents[pack.packKey]) {
      pack.contentHash = `sha256:${createHash('sha256').update(contents[pack.packKey]).digest('hex')}`
      pack.contentFormat = ['executive-brief', 'executive-brief-schema'].includes(pack.packKey) ? 'MARKDOWN' : 'YAML'
      if (pack.packType === 'ARL') pack.boundary = 'GENERATION_CONTEXT'
      if (pack.packType === 'RL') pack.boundary = 'POST_GENERATION_VALIDATION'
    }
    state.binding.lineage.contentHashes = packs.map(pack => pack.contentHash)
    state.deps.loadPackContent = jest.fn(async ({ packId, versionId }) => {
      const pack = packs.find(row => row.packId === packId && row.versionId === versionId)
      return { ...pack, available: true, content: contents[pack.packKey] }
    })
    state.deps.readOutcomeEvidenceContractSnapshot = jest.fn(async () => structuredClone(native.input.sourceSnapshot))
    if (version === 'v1') state.deps.getSourceAssertionProposalContext = candidate => getSourceAssertionProposalContext(candidate)
    state.deps.sourceAssertionProposalProviderAdapter = jest.fn(async ({ proposalContext }) => ({
      assignments: proposalContext.sections.map((section, index) => ({ targetSectionKey: section.targetSectionKey,
        representation: index === 0 ? 'REQUEST_CONTEXT' : index === 2 ? 'RECORDED_LIMITATIONS' : 'SOURCE_ASSERTIONS',
        assertionIds: index === 1 ? proposalContext.assertions.map(row => row.evidenceReference) : [],
        ...(version === 'v2' ? { narrative: index === 1 ? 'The source describes a public reference service and document intake, without independent verification.' : '',
          requestUse: index === 0 ? 'PURPOSE' : null } : {}) })), omissions: [],
      providerReceipt: { requestedModel: 'gpt-5.2', returnedModel: 'gpt-5.2', responseId: 'resp_native_unit', requestId: null,
        requestHash: 'e'.repeat(64), responseHash: 'f'.repeat(64), requestedAt: runtimeUpdatedAt, receivedAt: runtimeUpdatedAt },
    }))
    const nativeArgs = payload => ({ ...args(state, payload), runtimeInstanceId: native.runtime._id })
    let preview = await planOutcomeStudioRequest(nativeArgs({ prompt: 'Prepare an executive brief for Executive Team in Markdown.' }))
    const answers = { outcome: 'Summarise attributed sources', decisionPurpose: 'Identify what the sources state and what remains unknown',
      audience: 'Executive Team', format: 'Markdown', channel: 'skip', requirements: 'skip' }
    for (let count = 0; preview.status === 'CLARIFICATION_REQUIRED' && count < 7; count++) {
      const field = JSON.parse(encryption.decrypt(preview.continuation, receiptKey)).field
      preview = await planOutcomeStudioRequest(nativeArgs({ prompt: answers[field], continuation: preview.continuation }))
    }
    expect(preview.status).toBe('CONFIRMATION_REQUIRED')
    expect(preview.nativeSourceProposal).toMatchObject({ status: 'PROPOSED', assertions: expect.any(Array) })
    const descriptor = JSON.parse(encryption.decrypt(preview.continuation, receiptKey)).sourceAssertionProposal
    expect(descriptor.contractVersion).toBe(`native-source-assertion-draft-proposal.${version}`)
    const saved = await confirmOutcomeStudioRequestPlan({ ...nativeArgs({ continuation: preview.continuation, confirm: true }), requestId: preview.requestId })
    expect(saved.plan.nativeSourceProposal).toEqual({ ...preview.nativeSourceProposal, status: 'CONFIRMED' })
    expect(state.rows).toHaveLength(1)
    expect(readRuntimeEvidenceToMeaningContract(state.rows[0]).inputs.composition.sourceAssertionProposal).toEqual(descriptor)
    expect(readRuntimeEvidenceToMeaningContract(state.rows[0]).inputs.composition.nativeDraftAuthoring)
      .toEqual({ contractVersion: 'native-source-authoring.v1' })
    const storedContract = state.rows[0].payload.evidenceToMeaning.contractJson
    const reopened = await retrieveOutcomeStudioRequestPlan({ ...nativeArgs(), requestId: saved.requestId, planId: saved.plan.planId })
    expect(reopened.plan.nativeSourceProposal).toEqual(saved.plan.nativeSourceProposal)
    expect(reopened.plan.evidenceToMeaning.contractHash).toBe(saved.plan.evidenceToMeaning.contractHash)
    expect(JSON.parse(encryption.decrypt(reopened.continuation, receiptKey)).sourceAssertionProposal).toEqual(descriptor)
    const retried = await confirmOutcomeStudioRequestPlan({ ...nativeArgs({ continuation: preview.continuation, confirm: true }), requestId: preview.requestId })
    expect(retried.plan.planId).toBe(saved.plan.planId)
    expect(state.rows[0].payload.evidenceToMeaning.contractJson).toBe(storedContract)
    expect(state.deps.sourceAssertionProposalProviderAdapter).toHaveBeenCalledTimes(1)
    expect(state.rows).toHaveLength(1)
  })
  // The validated native context/candidate is a unit boundary here. Native
  // membership/compiler tests and the real application prove that boundary.
  const prepared = async () => {
    const state = fixture(), initial = await complete(state)
    const opened = JSON.parse(encryption.decrypt(initial.continuation, receiptKey))
    const candidate = await buildOutcomeKnowledgeCompositionPlanForRuntime({ actorUserId: ids.actor,
      runtimeInstanceId: ids.runtime, scopes: { fixture: true }, consumerIntent: opened.intent,
      requestScope: { requestId: initial.requestId, runtimeInstanceId: String(ids.runtime),
        tenantId: String(ids.tenant), customerId: String(ids.customer) }, requestAssociation: { sessionId: '' },
      expectedRuntimeUpdatedAt: runtimeUpdatedAt, deps: state.deps })
    state.deps.buildKcpCandidate = jest.fn(async () => candidate)
    state.deps.getSourceAssertionProposalContext = jest.fn(() => ({ contextHash: 'a'.repeat(64),
      sourceSnapshotHash: 'b'.repeat(64), targetReceiptFingerprint: 'c'.repeat(64), requestHash: 'd'.repeat(64),
      assertions: [{ evidenceReference: 'evidence_unit' }], sections: [{ targetSectionKey: 'findings' }] }))
    state.deps.sourceAssertionProposalProviderAdapter = jest.fn(async () => ({
      assignments: [{ targetSectionKey: 'findings', representation: 'SOURCE_ASSERTIONS', assertionIds: ['evidence_unit'] }], omissions: [],
      providerReceipt: { requestedModel: 'gpt-5.2', returnedModel: 'gpt-5.2', responseId: 'resp_unit', requestId: null,
        requestHash: 'e'.repeat(64), responseHash: 'f'.repeat(64), requestedAt: runtimeUpdatedAt, receivedAt: runtimeUpdatedAt },
    }))
    return { state, initial }
  }
  const preview = (state, continuation) => planOutcomeStudioRequest(args(state, { prompt: 'Review this source proposal', continuation }))
  it('obtains one proposal then reuses its exact signed descriptor without another call', async () => {
    const { state, initial } = await prepared()
    const result = await preview(state, initial.continuation)
    const opened = JSON.parse(encryption.decrypt(result.continuation, receiptKey))
    expect(opened.sourceAssertionProposal).toMatchObject({ contextHash: 'a'.repeat(64), providerReceipt: { responseId: 'resp_unit' } })
    expect(state.deps.buildKcpCandidate.mock.calls[1][0].deps.sourceAssertionProposal).toEqual(opened.sourceAssertionProposal)
    expect(result.continuation.length).toBeLessThanOrEqual(32768)
    const again = await preview(state, result.continuation)
    expect(JSON.parse(encryption.decrypt(again.continuation, receiptKey)).sourceAssertionProposal).toEqual(opened.sourceAssertionProposal)
    expect(state.deps.sourceAssertionProposalProviderAdapter).toHaveBeenCalledTimes(1)
    expect(state.deps.getSourceAssertionProposalContext).toHaveBeenCalledTimes(1)
    // A different, non-native candidate cannot consume the cached proposal.
    await expect(confirm(state, result)).rejects.toMatchObject({ status: 409 })
    expect(state.deps.sourceAssertionProposalProviderAdapter).toHaveBeenCalledTimes(1)
    expect(state.rows).toHaveLength(0)
  })
  it('discards the old proposal on explicit re-resolution before planning anything again', async () => {
    const { state, initial } = await prepared(), result = await preview(state, initial.continuation)
    state.deps.getSourceAssertionProposalContext.mockReturnValue(null)
    const next = await planOutcomeStudioRequest(args(state, { prompt: 'Executive brief', action: 'RE_RESOLVE', continuation: result.continuation }))
    expect(JSON.parse(encryption.decrypt(next.continuation, receiptKey)).sourceAssertionProposal).toBeUndefined()
    expect(state.deps.sourceAssertionProposalProviderAdapter).toHaveBeenCalledTimes(1)
  })
  it('does not retry when the deterministic rebuild rejects a changed proposal binding', async () => {
    const { state, initial } = await prepared()
    state.deps.buildKcpCandidate.mockImplementationOnce(state.deps.buildKcpCandidate.getMockImplementation())
      .mockRejectedValueOnce(Object.assign(new Error('Changed binding'), { status: 409, code: 'NATIVE_SOURCE_ASSERTION_PROPOSAL_INVALID' }))
    await expect(preview(state, initial.continuation)).rejects.toMatchObject({ status: 409 })
    expect(state.deps.sourceAssertionProposalProviderAdapter).toHaveBeenCalledTimes(1)
    expect(state.rows).toHaveLength(0)
  })
  it('rejects an oversized descriptor before candidate rebuild or persistence', async () => {
    const { state, initial } = await prepared()
    state.deps.sourceAssertionProposalProviderAdapter.mockResolvedValue({ assignments: ['x'.repeat(4000)], omissions: [], providerReceipt: {} })
    await expect(preview(state, initial.continuation)).rejects.toMatchObject({ status: 503,
      details: { reason: 'DESCRIPTOR_BUDGET', field: 'proposal', observedBytes: expect.any(Number), maxBytes: 4000 } })
    expect(state.deps.buildKcpCandidate).toHaveBeenCalledTimes(1)
    expect(state.rows).toHaveLength(0)
  })
  it('rejects a final encrypted continuation above the actual route limit', async () => {
    const { state, initial } = await prepared()
    const opened = JSON.parse(encryption.decrypt(initial.continuation, receiptKey))
    let token = initial.continuation
    opened.intent.requirements = ['']
    while (token.length < 32200) {
      opened.intent.requirements[0] += 'x'.repeat(50)
      token = encryption.encrypt(JSON.stringify(opened), receiptKey)
    }
    expect(token.length).toBeLessThan(32768)
    await expect(preview(state, token)).rejects.toMatchObject({ code: 'OUTCOME_PLANNING_RECEIPT_UNAVAILABLE', status: 503 })
    expect(state.deps.sourceAssertionProposalProviderAdapter).toHaveBeenCalledTimes(1)
    expect(state.rows).toHaveLength(0)
  })
  it('does not create a plan or retry a failed provider preview', async () => {
    const { state, initial } = await prepared()
    state.deps.sourceAssertionProposalProviderAdapter.mockRejectedValue(Object.assign(new Error('Unavailable'), { status: 503 }))
    await expect(preview(state, initial.continuation)).rejects.toMatchObject({ status: 503 })
    expect(state.deps.sourceAssertionProposalProviderAdapter).toHaveBeenCalledTimes(1)
    expect(state.deps.buildKcpCandidate).toHaveBeenCalledTimes(1)
    expect(state.rows).toHaveLength(0)
  })
})

describe('canonical planning section classification', () => {
  const pkg = () => ({ packageKey: makeRuntime().packageKey, version: makeRuntime().packageVersion,
    sections: ['customer_context', 'output_requirements'].map((sectionKey) => ({ sectionKey, runtimePath: `framework_state.sections.${sectionKey}`, required: true, sectionMode: 'GUIDED' })) })
  it('opts in to exact canonical boundaries only for v2 and rejects unknown versions', () => {
    const args = { runtimeInstance: makeRuntime(), frameworkPackage: pkg(), handoff: {
      claimBoundaries: [{ claimType: 'quantified', policyVersion: 'source-policy', status: 'source-status' }],
    } }
    const legacy = buildOutcomePlanningRuntimeEvidence(args)
    expect(legacy).toEqual(buildOutcomePlanningRuntimeEvidence({ ...args, planningEvidenceVersion: OUTCOME_PLANNING_EVIDENCE_VERSIONS.V1 }))
    expect(legacy.planningEvidence.contractVersion).toBe('outcome-planning-evidence.v1')
    expect(legacy.planningEvidence.frameworkHandoff).not.toHaveProperty('claimBoundaries')
    const next = buildOutcomePlanningRuntimeEvidence({ ...args, planningEvidenceVersion: OUTCOME_PLANNING_EVIDENCE_VERSIONS.V2 })
    expect(next.planningEvidence.contractVersion).toBe('outcome-planning-evidence.v2')
    expect(next.planningEvidence.frameworkHandoff.claimBoundaries).toEqual(args.handoff.claimBoundaries)
    expect(next.planningEvidence.frameworkHandoff.claimBoundaries).not.toBe(args.handoff.claimBoundaries)
    delete next.planningEvidence.frameworkHandoff.claimBoundaries
    next.planningEvidence.contractVersion = 'outcome-planning-evidence.v1'
    expect(JSON.stringify(next)).toBe(JSON.stringify(legacy))
    const absent = buildOutcomePlanningRuntimeEvidence({ ...args, handoff: {}, planningEvidenceVersion: OUTCOME_PLANNING_EVIDENCE_VERSIONS.V2 })
    expect(absent.planningEvidence.frameworkHandoff).not.toHaveProperty('claimBoundaries')
    expect(() => buildOutcomePlanningRuntimeEvidence({ ...args, planningEvidenceVersion: 'unknown' })).toThrow()
  })
  it('projects declared customer truth and binds storage version without changing legacy inputs', () => {
    const runtime = makeRuntime(), before = structuredClone(runtime)
    const projected = buildOutcomePlanningRuntimeEvidence({ runtimeInstance: { ...runtime, stateVersion: 'rsv2:test' }, frameworkPackage: pkg() })
    expect(projected.framework_state.sections).toEqual(runtime.framework_state.sections)
    expect(projected.planningEvidence.stateVersion).toBe('rsv2:test')
    expect(runtime).toEqual(before)
  })
  it.each(['missing', 'undeclared', 'duplicate', 'package'])('rejects %s canonical evidence instead of filtering it away', (kind) => {
    const runtime = makeRuntime(), frameworkPackage = pkg()
    if (kind === 'missing') delete runtime.framework_state.sections.customer_context
    if (kind === 'undeclared') runtime.framework_state.sections.unknown = makeSection('unknown', 'a')
    if (kind === 'duplicate') frameworkPackage.sections.push(frameworkPackage.sections[0])
    if (kind === 'package') frameworkPackage.version = 'other'
    expect(() => buildOutcomePlanningRuntimeEvidence({ runtimeInstance: runtime, frameworkPackage })).toThrow()
  })
})

// Explicit fresh loopback launcher only; never consume the configured application URI.
const localUri = process.env.KCP_ISOLATION_TEST_URI
const standalone = process.env.KCP_ISOLATION_STANDALONE === 'true'
const replica = localUri && !standalone ? it : it.skip
const single = localUri && standalone ? it : it.skip
beforeAll(async () => {
  if (!localUri) return
  const expected = `mongodb://127.0.0.1:${process.env.KCP_ISOLATION_PORT}/${process.env.KCP_ISOLATION_DATABASE}${standalone ? '' : '?replicaSet=kcp_isolation'}`
  if (localUri !== expected || !/^mongodb:\/\/127\.0\.0\.1:\d+\/kcp_isolation_\d+(\?replicaSet=kcp_isolation)?$/.test(localUri)) throw new Error('Fresh loopback identity required')
  await mongoose.connect(localUri, { autoIndex: false, autoCreate: false })
  await OutcomeKnowledgeCompositionPlan.createCollection()
  await AuditLog.createCollection()
  await OutcomeKnowledgeCompositionPlan.createIndexes()
  await RuntimeInstance.collection.insertOne(makeRuntime())
}, 30000)
afterAll(async () => { if (localUri) await mongoose.disconnect() })
const persistedFixture = () => {
  const state = fixture()
  Object.assign(state.deps, { OutcomeKnowledgeCompositionPlan, RuntimeInstance, mongoose })
  delete state.deps.assertTransactionSupport
  delete state.deps.auditService
  // Resolver/auth remain synthetic; real persistence and signed transactional audit are exercised.
  return state
}
const persistedCounts = async () => [await OutcomeKnowledgeCompositionPlan.countDocuments(), await AuditLog.countDocuments()]
describe('isolated real planning orchestration persistence', () => {
  replica('real bounded repository reconstructs V2 truth and rejects stale receipts without legacy fallback', async () => {
    const runtime = makeRuntime(), packageId = new mongoose.Types.ObjectId()
    runtime._id = new mongoose.Types.ObjectId()
    runtime.runtimeInstanceKey = `planning-v2-${runtime._id}`
    runtime.packageId = packageId
    runtime.stateVersion = 'runtime-revision:planning-test'
    await Customer.collection.insertOne({ _id: ids.customer, status: 'ACTIVE', entitlements: ['VMF'] })
    await Tenant.collection.insertOne({ _id: ids.tenant, customerId: ids.customer, status: 'ENABLED' })
    await FrameworkPackage.collection.insertOne({ _id: packageId, packageKey: runtime.packageKey,
      version: runtime.packageVersion, frameworkKey: runtime.frameworkKey, status: 'ACTIVE',
      visibility: 'CUSTOMER_VISIBLE', customerAccessMode: 'ALL_CUSTOMERS',
      sections: Object.keys(runtime.framework_state.sections).map((sectionKey) => ({ sectionKey,
        runtimePath: `framework_state.sections.${sectionKey}`, sectionMode: 'GUIDED', required: true })) })
    const sections = JSON.parse(JSON.stringify(runtime.framework_state.sections))
    // A legacy decoy must never become planning truth for a V2 runtime.
    runtime.framework_state.sections = { decoy: makeSection('decoy', 'c') }
    await RuntimeInstance.collection.insertOne(runtime)
    const collection = mongoose.connection.collection(RUNTIME_STATE_V2_COLLECTIONS.SECTIONS)
    await collection.insertMany(Object.entries(sections).map(([sectionKey, sectionDetail]) => ({
      runtimeInstanceId: runtime._id, tenantId: ids.tenant, customerId: ids.customer, sectionKey,
      current: true, stateStatus: 'CURRENT', stateVersion: runtime.stateVersion,
      sourceStateVersion: runtime.stateVersion, sectionDetail,
    })))
    const scopes = { customer: { _id: String(ids.customer) }, tenant: { _id: String(ids.tenant), customerId: String(ids.customer) },
      resolvedPermissions: { platform: { roleKeys: ['SUPER_ADMIN'], permissions: [] }, customers: [], tenants: [] } }
    const input = { runtimeInstanceId: runtime._id, scopes }
    const projected = await getRuntimeOutcomePlanningEvidence(input)
    expect(projected.framework_state.sections).toEqual(sections)
    expect(projected.planningEvidence.stateVersion).toBe(runtime.stateVersion)
    const identity = { runtimeInstanceId: runtime._id, tenantId: ids.tenant, customerId: ids.customer,
      current: true, stateStatus: 'CURRENT', stateVersion: runtime.stateVersion, sourceStateVersion: runtime.stateVersion }
    const evidenceCollection = mongoose.connection.collection(RUNTIME_STATE_V2_COLLECTIONS.EVIDENCE_OBJECTS)
    await collection.updateOne({ runtimeInstanceId: runtime._id, sectionKey: 'customer_context' }, { $set: { 'sectionDetail.accepted.supportingEvidenceRefs': ['proof-evidence'] } })
    await evidenceCollection.insertOne({ ...identity, evidenceObjectId: 'proof-evidence', sourceId: 'proof-source',
      __v: 7, extractedFact: 'Stored exact excerpt.', currentness: 'CURRENT', classification: 'CUSTOMER_EVIDENCE',
      attribution: 'Stored author', confidenceWarnings: ['Qualification'], permittedInterpretation: 'EXACT_STATEMENT_ONLY',
      blockedStrongerClaim: ['No stronger inference'], proofDependency: [], proofOrderDisposition: 'PROOF_BEFORE_INTERPRETATION' })
    await mongoose.connection.collection(RUNTIME_STATE_V2_COLLECTIONS.EVIDENCE_SOURCES).insertOne({
      ...identity, sourceId: 'proof-source', label: 'Exact stored source', __v: 3 })
    await evidenceCollection.insertMany(Array.from({ length: 852 }, (_, index) => ({ ...identity,
      evidenceObjectId: 'unselected-' + index, sourceId: 'proof-source', extractedFact: 'Exact unselected fact.' })))
    const session = await mongoose.startSession()
    try {
      await session.withTransaction(async () => {
        const snapshot = await getRuntimeOutcomeEvidenceContractSnapshot({ ...input, session })
        expect(snapshot.inventoryReceipt).toMatchObject({ completeness: 'COMPLETE', collections: { evidence: { totalCount: 853 } } })
        expect(snapshot.inventoryReceipt.collections.evidence.pages).toHaveLength(6)
        expect(snapshot.evidenceObjects).toHaveLength(1)
        expect(await getRuntimeOutcomeEvidenceContractSnapshot({ ...input, session })).toEqual(snapshot)
        expect(snapshot.evidenceObjects[0]).toMatchObject({ __v: 7, attribution: 'Stored author',
          currentness: 'CURRENT', proofOrderDisposition: 'PROOF_BEFORE_INTERPRETATION' })
        expect(snapshot.sourceRegistry[0]).toMatchObject({ __v: 3, label: 'Exact stored source' })
      })
    } finally { await session.endSession() }
    await collection.updateOne({ runtimeInstanceId: runtime._id, sectionKey: 'customer_context' }, { $set: { sourceStateVersion: 'runtime-revision:stale' } })
    await expect(getRuntimeOutcomePlanningEvidence(input)).rejects.toMatchObject({ status: 409 })
    expect(await RuntimeInstance.findById(runtime._id).lean()).toMatchObject({ framework_state: { sections: { decoy: expect.any(Object) } } })
  })
  replica('clarification writes nothing; confirmation persists and retry/retrieval reuse the exact plan', async () => {
    const state = persistedFixture(), before = await persistedCounts()
    const runtimeBefore = await RuntimeInstance.findById(ids.runtime).lean()
    const preview = await complete(state)
    expect(await persistedCounts()).toEqual(before)
    const saved = await confirm(state, preview)
    expect(saved.execution.canExecute).toBe(false)
    expect(await persistedCounts()).toEqual(before.map((count) => count + 1))
    const retry = await confirm(state, preview)
    expect(retry.plan.planId).toBe(saved.plan.planId)
    expect(retry.plan.idempotent).toBe(true)
    const retrieved = await retrieveOutcomeStudioRequestPlan({ ...args(state), requestId: saved.requestId, planId: saved.plan.planId })
    expect(retrieved.plan.planId).toBe(saved.plan.planId)
    expect(await persistedCounts()).toEqual(before.map((count) => count + 1))
    expect(await RuntimeInstance.findById(ids.runtime).lean()).toEqual(runtimeBefore)
    const row = await OutcomeKnowledgeCompositionPlan.findOne({ planId: saved.plan.planId }).lean()
    const contract = readRuntimeEvidenceToMeaningContract(row)
    expect(row.payload.evidenceToMeaning.contractHash).toBe(saved.plan.evidenceToMeaning.contractHash)
    expect(JSON.parse(row.payload.evidenceToMeaning.contractJson)).toEqual(contract)
    expect(contract.status).toBe('CLARIFICATION_REQUIRED')
    expect(retrieved.plan.evidenceToMeaning.contractHash).toBe(contract.contractHash)
    expect((await AuditLog.findOne({ resourceId: row._id }).lean()).signature).toBeTruthy()
  })
  replica('SS-040 concurrent confirmation persists one exact contract and one audit', async () => {
    const state = persistedFixture(), preview = await complete(state), before = await persistedCounts()
    const [one, two] = await Promise.all([confirm(state, preview), confirm(state, preview)])
    expect(one.plan.planId).toBe(two.plan.planId)
    expect(one.plan.evidenceToMeaning.contractHash).toBe(two.plan.evidenceToMeaning.contractHash)
    expect(await persistedCounts()).toEqual(before.map((count) => count + 1))
    const row = await OutcomeKnowledgeCompositionPlan.findOne({ planId: one.plan.planId }).lean()
    expect(readRuntimeEvidenceToMeaningContract(row).contractHash).toBe(one.plan.evidenceToMeaning.contractHash)
  })
  replica('distinct server-issued requests with identical answers persist separate histories', async () => {
    const state = persistedFixture(), before = await persistedCounts()
    const a = await complete(state), b = await complete(state)
    const [one, two] = await Promise.all([confirm(state, a), confirm(state, b)])
    expect(one.requestId).not.toBe(two.requestId)
    expect(one.plan.planId).not.toBe(two.plan.planId)
    expect(one.plan.planVersion).toBe(1)
    expect(two.plan.planVersion).toBe(1)
    expect(await persistedCounts()).toEqual(before.map((count) => count + 2))
  })
  replica('signed audit insert followed by failure rolls back the confirmed plan and audit', async () => {
    const state = persistedFixture(), preview = await complete(state), before = await persistedCounts()
    const original = AuditLog.createLog
    const spy = jest.spyOn(AuditLog, 'createLog').mockImplementationOnce(async function (...call) {
      const row = await original.apply(this, call)
      expect(await AuditLog.countDocuments({ _id: row._id }).session(call[1].session)).toBe(1)
      throw new Error('Synthetic failure after audit insertion')
    })
    try { await expect(confirm(state, preview)).rejects.toMatchObject({ status: 503 }) }
    finally { spy.mockRestore() }
    expect(await persistedCounts()).toEqual(before)
  })
  single('standalone confirmation fails closed without plan or audit writes', async () => {
    const state = persistedFixture(), preview = await complete(state), before = await persistedCounts()
    await expect(confirm(state, preview)).rejects.toMatchObject({ status: 503 })
    expect(await persistedCounts()).toEqual(before)
  })
})
