import mongoose from 'mongoose'
import { createHash } from 'node:crypto'
import env from '../config/env.js'
import FrameworkPackage from '../models/FrameworkPackage.js'
import RuntimeInstance from '../models/RuntimeInstance.js'
import OutcomeDraft from '../models/OutcomeDraft.js'
import OutcomeDraftIteration from '../models/OutcomeDraftIteration.js'
import AuditLog from '../models/AuditLog.js'
import KnowledgePackVersion from '../models/KnowledgePackVersion.js'
import auditService from './auditService.js'
import { readAM02ArchiveReadiness } from './archivedEvidenceProvenanceService.js'
import { AM02_PREVIEW_RUNTIME_CONTRACT, hashAM02PreviewRuntime, isAM02WorkspaceReservation,
  matchesAM02PreviewRuntimeScope, matchesArchivedEvidencePreviewDatabase,
  readAM02PreviewPackInputs } from './archivedEvidencePreviewContract.js'
import { generateChecksum } from './governanceAudit/checksumService.js'
import { assertCustomerTenantContext, assertFeatureEntitlement, assertRuntimePermission,
  getFeatureForRuntimeType } from './runtimeInstanceService.js'

const PHASE = 'AM02_PROVIDER_FREE_PREVIEW'
const HANDOFF_PATH = 'framework_state.website_analysis.report_brief.outcome_studio_request_payload'
const BIND_ACTION = 'AM02_BIND_WEBSITE_ANALYSIS_HANDOFF'
const digest = value => `sha256:${generateChecksum(value)}`
const saveBlocked = () => Object.assign(new Error('The draft could not be safely verified.'), { status: 409 })
const runtimePayload = runtime => runtime?.framework_state?.website_analysis?.report_brief?.outcome_studio_request_payload

const readPreviewContext = async ({ runtimeInstanceId, scopes, actorUserId, save, handoff }) => {
  const customerId = scopes.customer?._id
  const tenantId = scopes.tenant?._id
  if (!isAM02WorkspaceReservation(runtimeInstanceId) || !mongoose.isValidObjectId(customerId)
    || !mongoose.isValidObjectId(tenantId) || !actorUserId
    || !matchesArchivedEvidencePreviewDatabase(mongoose.connection.name)
    || env.isAppProduction || !['development', 'test'].includes(env.appEnv)) return null

  const runtime = await RuntimeInstance.findOne({ customerId, tenantId, runtimeInstanceKey: runtimeInstanceId,
    workspaceId: runtimeInstanceId, 'am02PreviewBinding.contractVersion': AM02_PREVIEW_RUNTIME_CONTRACT }).lean()
  if (!runtime || !matchesAM02PreviewRuntimeScope(runtime)) return null
  try {
    await assertRuntimePermission({ scopes, actorUserId, customerId, tenantId, permission: 'VMF_VIEW' })
    if (save) await assertRuntimePermission({ scopes, actorUserId, customerId, tenantId, permission: 'VMF_UPDATE' })
    const { customer } = await assertCustomerTenantContext({ customerId, tenantId })
    await assertFeatureEntitlement({ customerId, customer, feature: getFeatureForRuntimeType(runtime.runtimeType) })
  } catch (error) {
    if ([403, 404].includes(error.status)) return null
    throw error
  }

  const frameworkPackage = await FrameworkPackage.findById(runtime.packageId).lean()
  const registration = frameworkPackage?.am02Registration
  const manifest = registration?.manifest
  if (!manifest || runtime.status !== 'DRAFT' || runtime.executionStatus !== 'BLOCKED'
    || manifest.workspaceReservationKey !== runtimeInstanceId
    || registration.manifestHash !== 'sha256:' + generateChecksum(manifest)
    || runtime.am02PreviewBinding.manifestHash !== registration.manifestHash
    || runtime.am02PreviewBinding.stateHash !== hashAM02PreviewRuntime(runtime)) return null

  const archive = await readAM02ArchiveReadiness(frameworkPackage, { actorUserId, scopes,
    includePreviewEvidence: true, includeHandoffMapping: handoff })
  const inputs = await readAM02PreviewPackInputs({ manifest, archive, runtime: {
    status: runtime.status, executionStatus: runtime.executionStatus, runtimeId: String(runtime._id),
  } })
  return { runtime, registration, archive, inputs }
}

const draftIdentity = runtime => ({ runtimeInstanceId: runtime._id, customerId: runtime.customerId,
  tenantId: runtime.tenantId, draftId: `am02-preview-${runtime._id}`, phase: PHASE })

const positioningByEvidence = {
  evidence_website_023c707f9d32: 'Névé presents its consulting as embedded in the client team, combining strategic guidance with skills development and accountability.',
  evidence_website_0a859b157339: 'Névé presents strategy as starting from the commercial objective and giving each asset and campaign a defined purpose.',
  evidence_website_91aecd0af604: 'Névé describes adapting creative from a production for different channels, including social video, email and out-of-home media.',
  evidence_website_b2b9af9afd06: 'Névé presents photography, video, animation, design and ad copywriting as an integrated production offer under one creative direction.',
}

const buildDraft = ({ runtime, registration, archive, inputs }) => {
  const { excerpts, qualificationLedger: _ledger, ...freeze } = archive.freeze
  const policy = registration.manifest.savePolicy
  return {
    title: 'Névé’s advertised positioning', route: 'QUALIFIED',
    status: policy.draftStatus, truthCertification: policy.truthCertificationStatus,
    buyerComprehension: 'Open question. The archived homepage excerpts do not establish how buyers understood the offer.',
    limitations: ['First-party homepage statements from an archived capture. Currentness and independent verification are unknown.',
      'The evidence remains unassigned to analysis sections. It supports a description of advertised positioning only.'],
    evidence: excerpts,
    receipts: { review: archive.review, freeze, handback: archive.handback },
    runtime: { id: String(runtime._id), workspaceId: runtime.workspaceId, revision: runtime.revision.revisionNumber,
      stateVersion: runtime.stateVersion, stateHash: runtime.am02PreviewBinding.stateHash },
    manifestHash: registration.manifestHash, packs: inputs.selected,
    stages: Object.fromEntries(['GENERATION', 'SHAPING', 'ARL', 'RL'].map(stage => [stage, inputs.arl])),
  }
}

const readStored = async (identity, expectedHash, session = null, iterationNumber = 1, historical = false) => {
  const draft = await OutcomeDraft.findOne(identity).session(session).lean()
  if (!draft) return null
  const iteration = await OutcomeDraftIteration.findOne({ ...identity, sessionId: draft.sessionId,
    draftIterationId: `${identity.draftId}-${iterationNumber}`, iterationNumber }).session(session).lean()
  const audit = await AuditLog.findOne({ resourceId: draft._id, resourceType: 'OutcomeDraft',
    action: iterationNumber === 1 ? auditService.AUDIT_ACTIONS.OUTCOME_DRAFT_GENERATED : auditService.AUDIT_ACTIONS.OUTCOME_DRAFT_REFINED,
    'scope.customerId': identity.customerId, 'scope.tenantId': identity.tenantId, 'diff.action': PHASE,
    'diff.draftHash': expectedHash }).session(session).lean()
  const currentNumber = historical ? 2 : iterationNumber
  const lineage = runtimePayload(iteration?.customerContent)?.auditLineage
  if (!iteration || draft.currentIterationNumber !== currentNumber || draft.status !== 'ACTIVE'
    || draft.currentIterationId !== `${identity.draftId}-${currentNumber}`
    || iteration.status !== (historical ? 'SUPERSEDED' : 'CURRENT')
    || (!historical && draft.lineageSummary?.draftHash !== expectedHash)
    || (iterationNumber === 2 && (iteration.previousIterationId !== `${identity.draftId}-1`
      || iteration.iterationType !== 'REFINEMENT' || audit?.diff?.iterationNumber !== 2
      || !lineage || ['previousIterationId', 'iterationId', 'previousDraftHash', 'previousHandoffHash']
        .some(key => audit?.diff?.[key] !== lineage[key])))
    || digest(iteration.customerContent) !== expectedHash || !audit || !AuditLog.hydrate(audit).verifySignature()
    || audit.diff?.handoffHash !== iteration.customerContent.handoffHash) {
    throw saveBlocked()
  }
  return { ...iteration.customerContent, draftId: draft.draftId, draftHash: expectedHash,
    iterationNumber, auditId: String(audit._id) }
}

const getDraftCandidate = async (context, { handoff }) => {
  const original = draftIdentity(context.runtime)
  const content = buildDraft(context)
  if (!handoff) return { identity: original, content }

  const parentHash = digest(content)
  const parent = await readStored(original, parentHash)
  if (!parent || content.evidence.some(item => !positioningByEvidence[item.evidenceId])) throw saveBlocked()
  const candidate = {
    identity: { ...original, draftId: `${original.draftId}-synthesis` },
    content: { ...content, predecessor: { draftId: parent.draftId, draftHash: parentHash },
      positioning: content.evidence.map(({ evidenceId, url }) => ({ evidenceId, url, claim: positioningByEvidence[evidenceId] })) },
  }
  const contract = context.registration.manifest.handoff
  if (contract?.key !== 'website_analysis_outcome_handoff_v1'
    || contract.payloadPath !== HANDOFF_PATH
    || contract.source !== 'Website Analysis' || contract.destination !== 'Outcome Studio'
    || contract.output !== 'Customer Website Story') throw saveBlocked()
  const synthesisHash = digest(candidate.content)
  if (!await readStored(candidate.identity, synthesisHash)) throw saveBlocked()
  const payload = {
    contractVersion: contract.key, source: contract.source, destination: contract.destination, output: contract.output,
    route: content.route, runtime: content.runtime, packManifestHash: content.manifestHash, packs: content.packs,
    receipts: content.receipts, evidence: content.evidence.map(({ evidenceId, url, excerptHash }) => ({ evidenceId, url, excerptHash })),
    predecessor: { draftId: candidate.identity.draftId, draftHash: synthesisHash },
    policy: context.registration.manifest.savePolicy,
  }
  return {
    identity: { ...original, draftId: `${original.draftId}-website-analysis` },
    content: { ...candidate.content, predecessor: payload.predecessor,
      executiveSnapshot: 'Across the four archived homepage excerpts, Névé presents itself as a partner that works inside client teams, starts with commercial objectives, adapts creative across channels and brings production disciplines together.',
      nextStep: 'Review this positioning summary against the linked excerpts in Outcome Studio and keep buyer comprehension open until permitted buyer evidence is available.',
      handoffHash: digest(payload),
      framework_state: { website_analysis: { report_brief: { outcome_studio_request_payload: payload } } },
    },
  }
}

// This is the bounded deterministic implementation of the pinned OSC-026 source,
// not a general Pack interpreter or a replacement for provider-backed validation.
const sectionTitles = ['Request purpose/question', 'Source-attributed positioning',
  'Supporting evidence and source lineage', 'Open questions', 'Limitations and evidence gaps',
  'Follow-up evidence needed and route state']
const audiencePin = { asset: 'AUD-015', versionId: 'kpv-audience-executive-leadership-team-1-0-0-global',
  version: '1.0.0', contentHash: 'sha256:46dc92ec1ca61385438ce0331a7be1761ac6345c9736c9a415d9870ed25e8ad5' }

const completeHandoffCandidate = async (context, legacy) => {
  const resolved = await readAM02PreviewPackInputs({ manifest: context.registration.manifest,
    archive: context.archive, runtime: { status: context.runtime.status,
      executionStatus: context.runtime.executionStatus, runtimeId: String(context.runtime._id) },
    audienceKey: 'executive-leadership-team' })
  const audience = resolved.audience
  if (resolved.status !== 'PREVIEW_PACK_INPUTS_VERIFIED' || audience?.knowledgeAssetId !== audiencePin.asset
    || audience.versionId !== audiencePin.versionId || audience.contentHash !== audiencePin.contentHash
    || audience.semanticVersion !== audiencePin.version || audience.scopeKey !== 'GLOBAL'
    || digest(resolved.selected) !== digest(context.inputs.selected)) throw saveBlocked()
  const sources = await Promise.all([...resolved.selected, audiencePin].map(async pin => {
    const version = await KnowledgePackVersion.findOne({ versionId: pin.versionId }).select('+content').lean()
    if (!version || version.contentHash !== pin.contentHash || typeof version.content !== 'string'
      || `sha256:${createHash('sha256').update(version.content).digest('hex')}` !== pin.contentHash) throw saveBlocked()
    return version.content
  }))
  if (!sectionTitles.every((title, index) => sources[1].includes(`${index + 1}. **${title}**`))) throw saveBlocked()
  const ledger = context.archive.freeze.qualificationLedger
  if (!Array.isArray(ledger) || ledger.length !== 4) throw saveBlocked()
  const evidence = legacy.content.evidence.map(item => {
    const row = ledger.find(entry => entry.evidenceObjectId === item.evidenceId)
    if (!row || row.exactExcerpt !== item.excerpt || row.excerptHash !== item.excerptHash
      || !Number.isInteger(row.start) || !Number.isInteger(row.end) || row.start < 0
      || row.end - row.start !== row.exactExcerpt.length || row.coordinateSystem !== 'UTF16_CODE_UNIT'
      || row.sectionKeys?.length !== 0 || row.supportStatus !== 'EXACT_CAPTURE_SPAN_VERIFIED') throw saveBlocked()
    return { ...item, sourceId: row.sourceId, sourceType: row.sourceType,
      span: { start: row.start, end: row.end, coordinateSystem: row.coordinateSystem },
      sourceHash: row.sourceHash, captureTextHash: row.captureTextHash, contentHash: row.contentHash,
      currentness: row.currentness, recordedConfidence: row.recordedConfidence, certainty: row.certainty,
      permittedInterpretation: row.permittedInterpretation, prohibitedInterpretations: row.prohibitedInterpretations,
      scope: row.scope, sectionKeys: row.sectionKeys, mappingStatus: row.mappingStatus,
      lineageRef: row.lineageRef, captureReceipt: row.captureReceipt,
      qualificationReceipt: row.neutralQualificationReceipt ? {
        receiptId: row.neutralQualificationReceipt.receiptId, bodyHash: row.neutralQualificationReceipt.bodyHash,
        origin: 'ARCHIVED_FREEZE_QUALIFICATION',
      } : null }
  })
  const positioning = evidence.map(item => ({ evidenceId: item.evidenceId, url: item.url,
    claim: item.permittedInterpretation === 'Quote only with the stated limitations.'
      ? `Névé states: “${item.excerpt}”` : positioningByEvidence[item.evidenceId],
    kind: item.permittedInterpretation === 'Quote only with the stated limitations.' ? 'SOURCE_QUOTATION' : 'SOURCE_ATTRIBUTED_SUMMARY',
    span: item.span, excerptHash: item.excerptHash,
  }))
  const outputContract = {
    payloadRevision: 2, outputType: resolved.selected[0], schema: resolved.selected[1], style: resolved.selected[2],
    audience: { ...audiencePin, label: audience.label, scopeKey: audience.scopeKey, activationId: audience.activationId,
      selection: 'Owner selected the existing Executive Leadership Team audience for SS-060 AM02.' },
    tone: 'Professional, objective, balanced and cautious; source-attributed rather than promotional.',
    format: 'Existing Outcome Studio HTML Preview; the six ordered OSC-026 sections. No rendered export.',
    refinements: { status: 'NONE_REQUESTED', allowed: false, reason: 'This deterministic pending preview has no provider-backed refinement.' },
    finalisation: { allowed: false, reason: 'NOT_CERTIFIED / PENDING_HUMAN_REVIEW; ARL and RL NOT_RUN.' },
    validation: { status: 'DETERMINISTIC_STRUCTURE_AND_BINDINGS_VERIFIED', providerReview: 'NOT_RUN' },
  }
  const requestPurpose = 'How does Névé present its offer across the four retained homepage excerpts? Describe advertised positioning only.'
  const openQuestions = [legacy.content.buyerComprehension,
    'Buyer confusion, its frequency, conversion impact, priority and expected benefit remain unverified.',
    'The retained source does not resolve the evidence-level unknowns listed below.']
  const followUp = 'If buyer comprehension is later in scope, obtain permitted prospect feedback, sales-call notes, win/loss records or linked enquiry/conversion evidence. No new evidence collection is authorised by this draft.'
  const executiveSnapshot = 'Névé states: “Your expertise shouldn’t live outside your company.” Its other archived excerpts describe strategy led by commercial objectives, adapting creative across channels and integrated production.'
  const sections = [
    { title: sectionTitles[0], paragraphs: [requestPurpose, 'Route: QUALIFIED for archived advertised positioning only.'] },
    { title: sectionTitles[1], executiveSnapshot, claims: positioning },
    { title: sectionTitles[2], evidence },
    { title: sectionTitles[3], paragraphs: openQuestions },
    { title: sectionTitles[4], paragraphs: [...legacy.content.limitations,
      'Review remains STALE. Freeze membership is UNASSIGNED with no section support. The historical SS-057 handback remains ESCALATE.'],
      qualifications: evidence.map(item => ({ evidenceId: item.evidenceId, qualifications: item.qualifications,
        limitations: item.limitations, unknowns: item.unknowns, permittedInterpretation: item.permittedInterpretation,
        prohibitedInterpretations: item.prohibitedInterpretations, recordedConfidence: item.recordedConfidence })) },
    { title: sectionTitles[5], paragraphs: [followUp, legacy.content.nextStep,
      'QUALIFIED permits this pending positioning preview only. Missing evidence or unverifiable bindings require ESCALATE; approval, finalisation and publication remain blocked.'] },
  ]
  const payload = { ...runtimePayload(legacy.content), payloadRevision: 2,
    sourceEvidence: evidence, claims: positioning, requestPurpose,
    customerIntake: { status: 'NOT_SUPPLIED', reason: 'Only the four archived homepage excerpts are in scope.', evidence: [] },
    interpretation: { state: 'QUALIFIED', boundary: 'Archived advertised positioning only; not current Runtime/customer truth.',
      sectionSupport: [], assignment: 'UNASSIGNED', confidence: { status: 'NOT_RECORDED', value: null } },
    outputContract, outputContractHash: digest(outputContract), openQuestions, followUp,
    prohibitedClaims: ['Buyer confusion', 'Confusion frequency', 'Conversion impact', 'Priority recommendation', 'Expected benefit', 'Independent customer truth'],
    requiredQualifications: evidence.map(item => ({ evidenceId: item.evidenceId, qualifications: item.qualifications,
      limitations: item.limitations, unknowns: item.unknowns })),
    escalation: { historicalHandbackRoute: 'ESCALATE', currentRoute: 'QUALIFIED',
      reason: 'AM02 permits archived positioning only; it does not satisfy the original buyer-analysis question.',
      onMissingBinding: 'ESCALATE; do not save a story. Ask the workspace administrator to verify the named binding.' },
    stages: legacy.content.stages,
    customerLabels: { output: 'Customer Website Story', evidence: 'Archived Névé homepage excerpts', status: 'Pending human review · Not certified' },
    permissionBoundary: { save: 'VMF_VIEW and VMF_UPDATE with customer/tenant feature entitlement', approval: false, finalisation: false, publication: false },
    creditBoundary: { providerCalls: 0, providerCharge: 'NOT_APPLICABLE', reason: 'PROVIDER_FREE_DETERMINISTIC_COMPOSITION' },
    auditLineage: { previousDraftHash: digest(legacy.content), previousHandoffHash: legacy.content.handoffHash,
      previousIterationId: `${legacy.identity.draftId}-1`, iterationId: `${legacy.identity.draftId}-2`,
      requiredActions: ['OUTCOME_DRAFT_REFINED', 'RUNTIME_STATE_MUTATED'] },
  }
  const { executiveSnapshot: _snapshot, ...retained } = legacy.content
  return { identity: legacy.identity, content: { ...retained, executiveSnapshot, evidence, positioning, sections, outputContract,
    outputContractHash: payload.outputContractHash, handoffHash: digest(payload),
    framework_state: { website_analysis: { report_brief: { outcome_studio_request_payload: payload } } } } }
}

const handoffStatus = async (runtime, draft, session = null) => {
  const payload = runtimePayload(runtime)
  if (payload === undefined) return 'PENDING_BINDING'
  if (!draft?.handoffHash || digest(payload) !== draft.handoffHash) throw saveBlocked()
  const audit = await AuditLog.findOne({ resourceId: runtime._id, resourceType: 'RuntimeInstance',
    action: auditService.AUDIT_ACTIONS.RUNTIME_STATE_MUTATED, 'diff.action': BIND_ACTION,
    'scope.customerId': runtime.customerId, 'scope.tenantId': runtime.tenantId,
    'diff.handoffHash': draft.handoffHash, 'diff.draftHash': draft.draftHash,
    'diff.stateHash': runtime.am02PreviewBinding.stateHash }).session(session).lean()
  if (!audit || !AuditLog.hydrate(audit).verifySignature()
    || (payload.payloadRevision === 2 && (audit.diff.iterationNumber !== 2
      || ['previousIterationId', 'iterationId', 'previousDraftHash', 'previousHandoffHash']
        .some(key => audit.diff[key] !== payload.auditLineage?.[key])))) throw saveBlocked()
  return 'VERIFIED'
}

const readCompletedHandoff = async (context, legacy, candidate, session = null) => {
  const prior = await readStored(legacy.identity, digest(legacy.content), session, 1, true)
  const draft = await readStored(candidate.identity, digest(candidate.content), session, 2)
  if (!prior || !draft) throw saveBlocked()
  const historicalRuntime = { ...context.runtime, framework_state: prior.framework_state }
  if (await handoffStatus(historicalRuntime, prior, session) !== 'VERIFIED') throw saveBlocked()
  if (await handoffStatus(context.runtime, draft, session) !== 'VERIFIED') throw saveBlocked()
  return { status: 'INPUTS_VERIFIED', draft, runtimeHandoffStatus: 'VERIFIED' }
}

const saveCompletedHandoff = async (args, request, context, legacy) => {
  const candidate = await completeHandoffCandidate(context, legacy)
  const expectedHash = digest(candidate.content)
  const priorHash = digest(legacy.content)
  const deadline = Date.now() + 30000
  const verifyInputs = async () => {
    if (Date.now() > deadline) throw saveBlocked()
    const fresh = await readPreviewContext({ ...args, save: true })
    if (!fresh || fresh.inputs.status !== 'PREVIEW_PACK_INPUTS_VERIFIED'
      || digest(buildDraft(fresh)) !== digest(buildDraft(context))) throw saveBlocked()
    const next = await completeHandoffCandidate(fresh, await getDraftCandidate(fresh, args))
    if (digest(next.content) !== expectedHash || Date.now() > deadline) throw saveBlocked()
  }
  const session = await mongoose.startSession()
  try {
    await session.withTransaction(async () => {
      await verifyInputs()
      const current = await RuntimeInstance.findById(context.runtime._id).session(session).lean()
      if (!current || digest({ ...current, framework_state: undefined }) !== digest({ ...context.runtime, framework_state: undefined })) throw saveBlocked()
      const row = await OutcomeDraft.findOne(legacy.identity).session(session).lean()
      if (!row) throw saveBlocked()
      if (row.currentIterationNumber === 2) {
        await readCompletedHandoff({ ...context, runtime: current }, legacy, candidate, session)
        await verifyInputs()
        return
      }
      const prior = await readStored(legacy.identity, priorHash, session)
      if (!prior || await handoffStatus(current, prior, session) !== 'VERIFIED') throw saveBlocked()
      const previous = await OutcomeDraftIteration.findOne({ ...legacy.identity, draftIterationId: row.currentIterationId,
        iterationNumber: 1, status: 'CURRENT' }).session(session).lean()
      if (!previous) throw saveBlocked()
      const nextId = `${row.draftId}-2`
      const { _id, __v, createdAt, updatedAt, generatedAt, ...iterationFields } = previous
      await OutcomeDraftIteration.create([{ ...iterationFields, draftIterationId: nextId, previousIterationId: row.currentIterationId,
        iterationNumber: 2, iterationType: 'REFINEMENT', status: 'CURRENT', customerContent: candidate.content,
        generatedBy: args.actorUserId, lineageSummary: { draftHash: expectedHash, manifestHash: candidate.content.manifestHash } }], { session })
      const superseded = await OutcomeDraftIteration.updateOne({ _id: previous._id, status: 'CURRENT' },
        { $set: { status: 'SUPERSEDED' } }, { session, timestamps: false })
      const changed = await OutcomeDraft.updateOne({ ...legacy.identity, _id: row._id, status: 'ACTIVE',
        currentIterationId: row.currentIterationId, currentIterationNumber: 1, 'lineageSummary.draftHash': priorHash },
      { $set: { currentIterationId: nextId, currentIterationNumber: 2,
        lineageSummary: { draftHash: expectedHash, manifestHash: candidate.content.manifestHash } } }, { session })
      const bound = await RuntimeInstance.updateOne({ _id: current._id, customerId: current.customerId,
        tenantId: current.tenantId, stateVersion: current.stateVersion, status: 'DRAFT', executionStatus: 'BLOCKED',
        'am02PreviewBinding.stateHash': current.am02PreviewBinding.stateHash,
        'am02PreviewBinding.manifestHash': context.registration.manifestHash, [HANDOFF_PATH]: runtimePayload(legacy.content) },
      { $set: { [HANDOFF_PATH]: runtimePayload(candidate.content) } }, { session, timestamps: false })
      if ([superseded, changed, bound].some(result => result.modifiedCount !== 1)) throw saveBlocked()
      const scope = { customerId: current.customerId, tenantId: current.tenantId }
      const diff = { action: PHASE, draftHash: expectedHash, handoffHash: candidate.content.handoffHash,
        manifestHash: context.registration.manifestHash, status: candidate.content.status, iterationNumber: 2,
        previousIterationId: row.currentIterationId, iterationId: nextId, previousDraftHash: priorHash,
        previousHandoffHash: legacy.content.handoffHash }
      const outcomeAudit = await auditService.logFromRequest(request, { action: auditService.AUDIT_ACTIONS.OUTCOME_DRAFT_REFINED,
        resourceType: auditService.RESOURCE_TYPES.OutcomeDraft, resourceId: row._id, scope, diff }, { session, throwOnError: true })
      const runtimeAudit = await auditService.logFromRequest(request, { action: auditService.AUDIT_ACTIONS.RUNTIME_STATE_MUTATED,
        resourceType: auditService.RESOURCE_TYPES.RuntimeInstance, resourceId: current._id, scope,
        diff: { ...diff, action: BIND_ACTION, stateHash: current.am02PreviewBinding.stateHash, stateVersion: current.stateVersion } },
      { session, throwOnError: true })
      if (!outcomeAudit || !runtimeAudit) throw saveBlocked()
      await verifyInputs()
    })
  } finally { await session.endSession() }
  const result = await readArchivedEvidencePreview(args)
  if (result?.draft?.draftHash !== expectedHash || result.runtimeHandoffStatus !== 'VERIFIED') throw saveBlocked()
  return result
}

export const readArchivedEvidencePreview = async args => {
  const context = await readPreviewContext(args)
  if (!context) return null
  if (context.inputs.status !== 'PREVIEW_PACK_INPUTS_VERIFIED') return {
    status: 'BLOCKED', route: 'ESCALATE', blockers: [{
      code: 'ARCHIVED_PREVIEW_INPUTS_UNVERIFIABLE',
      message: 'The archived evidence or selected Knowledge Packs could not be verified for this preview.',
      nextAction: 'Ask your workspace administrator to verify the receipt bindings and selected Pack versions. No story can be saved until those checks pass.',
    }],
  }
  if (args.synthesis) return {
    status: 'BLOCKED', route: 'ESCALATE', blockers: [{
      code: 'HISTORICAL_SYNTHESIS_QUOTE_ONLY',
      message: 'The historical positioning draft does not meet an archived source’s quote-only restriction.',
      nextAction: 'Open the completed Customer Website Story in Working Drafts to see the supported positioning.',
    }],
  }
  const { identity, content } = await getDraftCandidate(context, args)
  if (args.handoff) {
    const current = await OutcomeDraft.findOne(identity).lean()
    if (current?.currentIterationNumber === 2) {
      const candidate = await completeHandoffCandidate(context, { identity, content })
      return readCompletedHandoff(context, { identity, content }, candidate)
    }
    const prior = await readStored(identity, digest(content))
    if (prior && await handoffStatus(context.runtime, prior) === 'VERIFIED') {
      try {
        await completeHandoffCandidate(context, { identity, content })
        return { status: 'INPUTS_VERIFIED', draft: null, successorAvailable: true, runtimeHandoffStatus: 'VERIFIED' }
      } catch (error) {
        if (error.status !== 409) throw error
      }
    }
    return {
      status: 'BLOCKED', route: 'ESCALATE', blockers: [{
        code: 'HISTORICAL_HANDOFF_REQUIRES_VERIFIED_SUCCESSOR',
        message: 'The historical handoff does not meet the archived source’s quote-only restriction.',
        nextAction: 'Ask your workspace administrator to verify the existing handoff binding and selected Packs before saving a completed handoff.',
      }],
    }
  }
  const draft = await readStored(identity, digest(content))
  return { status: 'INPUTS_VERIFIED', draft }
}

export const saveArchivedEvidencePreview = async (args, request) => {
  const context = await readPreviewContext({ ...args, save: true })
  if (!context) return null
  if (context.inputs.status !== 'PREVIEW_PACK_INPUTS_VERIFIED' || args.synthesis) throw saveBlocked()
  const { runtime, registration } = context
  const { identity, content } = await getDraftCandidate(context, args)
  if (args.handoff) {
    if (runtimePayload(runtime) === undefined || !await OutcomeDraft.exists(identity)) throw saveBlocked()
    return saveCompletedHandoff(args, request, context, { identity, content })
  }
  const draftHash = digest(content)
  const inputHash = digest(buildDraft(context))
  const verificationDeadline = Date.now() + 30000
  const verifyInputs = async () => {
    if (Date.now() > verificationDeadline) throw saveBlocked()
    const current = await readPreviewContext({ ...args, save: true })
    if (!current || current.inputs.status !== 'PREVIEW_PACK_INPUTS_VERIFIED'
      || digest(buildDraft(current)) !== inputHash || Date.now() > verificationDeadline) throw saveBlocked()
  }
  const common = { ...identity, sessionId: identity.draftId, runtimeInstanceKey: runtime.runtimeInstanceKey,
    runtimeType: runtime.runtimeType, frameworkKey: runtime.frameworkKey, packageKey: runtime.packageKey,
    packageVersion: runtime.packageVersion, outputTypeKey: 'CUSTOMER_WEBSITE_STORY',
    outputTypeCapabilityKey: 'customer-website-story', outputTypeLabel: 'Customer Website Story', title: content.title,
    validationSummary: { status: content.status, truthCertification: content.truthCertification },
    lineageSummary: { draftHash, manifestHash: registration.manifestHash } }
  const session = await mongoose.startSession()
  try {
    await session.withTransaction(async () => {
      await verifyInputs()
      const stored = await readStored(identity, draftHash, session)
      if (stored) {
        await verifyInputs()
        return
      }
      const current = await RuntimeInstance.findOne({ _id: runtime._id, customerId: runtime.customerId,
        tenantId: runtime.tenantId, stateVersion: runtime.stateVersion, status: 'DRAFT', executionStatus: 'BLOCKED',
        'am02PreviewBinding.stateHash': runtime.am02PreviewBinding.stateHash }).session(session).lean()
      if (!current || hashAM02PreviewRuntime(current) !== runtime.am02PreviewBinding.stateHash) throw saveBlocked()
      const currentIterationId = `${identity.draftId}-1`
      const [draft] = await OutcomeDraft.create([{ ...common, sourceOutputAssetId: registration.manifest.handoff.key,
        currentIterationId, currentIterationNumber: 1, createdBy: args.actorUserId }], { session })
      await OutcomeDraftIteration.create([{ ...common, draftIterationId: currentIterationId,
        iterationNumber: 1, customerContent: content, generatedBy: args.actorUserId }], { session })
      const audit = await auditService.logFromRequest(request, { action: auditService.AUDIT_ACTIONS.OUTCOME_DRAFT_GENERATED,
        resourceType: auditService.RESOURCE_TYPES.OutcomeDraft, resourceId: draft._id,
        scope: { customerId: runtime.customerId, tenantId: runtime.tenantId },
        diff: { action: PHASE, draftHash, status: content.status, manifestHash: registration.manifestHash } },
      { session, throwOnError: true })
      if (!audit) throw saveBlocked()
      await verifyInputs()
    })
  } catch (error) {
    if (error.code !== 11000) throw error
  } finally { await session.endSession() }
  // A source change after commit cannot undo that commit. Do not report stale
  // success: normal deterministic replay will reconcile the retained draft.
  const result = await readArchivedEvidencePreview(args)
  if (result?.status !== 'INPUTS_VERIFIED' || result.draft?.draftHash !== draftHash) throw saveBlocked()
  return result
}
