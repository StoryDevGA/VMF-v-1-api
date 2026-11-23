import mongoose from 'mongoose'
import RuntimeInstance from '../models/RuntimeInstance.js'
import RuntimeEvidenceObject from '../models/RuntimeEvidenceObject.js'
import RuntimeEvidenceSource from '../models/RuntimeEvidenceSource.js'
import RuntimeStateSection from '../models/RuntimeStateSection.js'
import RuntimeEvidencePackageReceipt from '../models/RuntimeEvidencePackageReceipt.js'
import { getRuntimeInstance, assertRuntimePermission } from './runtimeInstanceService.js'
import { resolveFrameworkOutcomeStudioHandoff } from './outcomeFrameworkHandoffService.js'
import { readVerifiedRuntimeEvidenceSnapshot } from './runtimeEvidenceSnapshotService.js'
import { evidenceMaterialHash } from './runtimeEvidenceSnapshotContract.js'
import { createSectionHistoryReadContext } from './runtimeSectionHistoryContract.js'
import { evidencePackageScope, verifyEvidencePackageReceipt } from './evidencePackageService.js'
import { readPackageNeutralQualification } from './evidenceNeutralQualificationService.js'
import { assembleEvidencePackage, evidencePackageOutput, packageHash, requirePackage, packageError,
  QUALIFIED_PACKAGE_CONTENT_VERSION, boundedPackageJson } from './evidencePackageContract.js'
import { PACKAGE_ROLLOVER_RULE, assertPackageRolloverMaterial, sealPublishedPackageCapsule } from './publishedEvidencePackageHandoffContract.js'

const dto = row => Object.fromEntries(['receiptId', 'kind', 'basisStateVersion', 'body', 'bodyHash', 'requestKey',
  'payloadHash', 'actorUserId', 'createdAt', 'auditId', 'auditSignatureVersion'].map(key => [key, row[key]]))
const families = { evidence: [RuntimeEvidenceObject, 'evidenceObjectId'], sources: [RuntimeEvidenceSource, 'sourceId'],
  sections: [RuntimeStateSection, 'sectionKey'] }

// Explicit receipt selection; the caller cannot supply a capsule or a lock pointer.
export const readPublishedEvidencePackageHandoff = async (args, deps = {}) => {
  requirePackage(/^[a-f0-9-]{36}$/.test(args.receiptId || ''), 'INVALID', 422)
  const session = await mongoose.startSession(), deadline = Date.now() + 12000
  const budget = () => { const remaining = deadline - Date.now(); requirePackage(remaining > 0, 'HANDOFF_DEADLINE', 503); return { maxTimeMS: Math.min(2000, remaining) } }
  try {
    session.startTransaction({ readConcern: { level: 'snapshot' } })
    const authorized = await getRuntimeInstance({ scopes: args.scopes, runtimeInstanceId: args.runtimeInstanceId, session, ...budget() })
    await assertRuntimePermission({ actorUserId: args.actorUserId, scopes: args.scopes, customerId: authorized.customerId,
      tenantId: authorized.tenantId, permission: 'VMF_VIEW', session, ...budget() })
    const scope = evidencePackageScope(authorized)
    const runtime = await RuntimeInstance.findOne({ _id: scope.runtimeInstanceId, customerId: scope.customerId,
      tenantId: scope.tenantId, runtimeInstanceKey: authorized.runtimeInstanceKey }).session(session).setOptions(budget()).lean()
    requirePackage(runtime && runtime.stateVersion === authorized.stateVersion && runtime.status === 'LOCKED', 'HANDOFF_GATES_REQUIRED')
    runtime.id = String(runtime._id)
    const resolve = deps.resolveHandoff || resolveFrameworkOutcomeStudioHandoff
    let proof
    await readVerifiedRuntimeEvidenceSnapshot({ runtime, pointer: runtime.lockedEvidenceSnapshot, session, readBudget: budget,
      deps: { onVerifiedMembership: verified => { proof = verified } } })
    requirePackage(proof?.body && proof.observed, 'HANDOFF_BINDING_INVALID')
    const canonicalRuntime = { ...runtime, framework_state: { ...runtime.framework_state,
      sections: Object.fromEntries(proof.observed.sections.map(row => [row.sectionKey, row.sectionDetail])),
      evidence_pack: { ...runtime.framework_state.evidence_pack, evidenceObjects: proof.observed.evidence,
        sourceRegistry: proof.observed.sources } } }
    const base = await resolve({ runtimeInstance: canonicalRuntime, scopes: args.scopes })
    requirePackage(base?.handoff && base.handoff.status !== 'BLOCKED', 'HANDOFF_GATES_REQUIRED')
    const record = await RuntimeEvidencePackageReceipt.findOne({ ...scope, kind: 'PACKAGE', receiptId: args.receiptId })
      .session(session).setOptions(budget()).lean()
    requirePackage(record, 'NOT_FOUND', 404)
    await verifyEvidencePackageReceipt(runtime, record, session, deadline)
    requirePackage(record.body.contentVersion === QUALIFIED_PACKAGE_CONTENT_VERSION, 'CONTENT_VERSION', 409)
    const freeze = await RuntimeEvidencePackageReceipt.findOne({ ...scope, kind: 'FREEZE', receiptId: record.body.freezeReceiptId })
      .session(session).setOptions(budget()).lean()
    const membership = freeze.body.membership, historical = {}, crosswalk = { rule: PACKAGE_ROLLOVER_RULE }
    const history = createSectionHistoryReadContext({ session, readBudget: budget,
      readRows: (filter, options) => RuntimeStateSection.collection.find(filter, options).limit(2).toArray() })
    const materializeSection = async row => {
      await history.verify([row])
      if (!Array.isArray(row.sectionDetail?.revisions)) return row
      const revisions = []
      for (let index = 0; index < row.sectionDetail.revisions.length; index++)
        revisions.push(Object.hasOwn(row.sectionDetail.revisions[index] || {}, 'historyReference')
          ? await history.resolve(row, index) : row.sectionDetail.revisions[index])
      return { ...row, sectionDetail: { ...row.sectionDetail, revisions } }
    }
    for (const [kind, [model, key]] of Object.entries(families)) {
      historical[kind] = []; crosswalk[kind] = []
      for (const member of membership[kind]) {
        const old = await model.findOne({ ...scope, _id: member.storageId, runtimeInstanceKey: runtime.runtimeInstanceKey,
          stateVersion: membership.basisStateVersion }).session(session).setOptions(budget()).lean()
        requirePackage(old && evidenceMaterialHash(old) === member.materialHash && old[key] === member[key], 'HANDOFF_HISTORICAL_MATERIAL_INVALID')
        const lockedMember = proof.body[kind].find(row => row[key] === member[key])
        const locked = proof.observed[kind].find(row => String(row._id) === lockedMember?.storageId)
        requirePackage(locked && evidenceMaterialHash(locked) === lockedMember.materialHash, 'HANDOFF_BINDING_INVALID')
        assertPackageRolloverMaterial(kind === 'sections' ? await materializeSection(old) : old,
          kind === 'sections' ? await materializeSection(locked) : locked)
        historical[kind].push(old)
        crosswalk[kind].push({ id: member[key], historicalStorageId: member.storageId, historicalMaterialHash: member.materialHash,
          lockedStorageId: lockedMember.storageId, lockedMaterialHash: lockedMember.materialHash })
      }
    }
    requirePackage(packageHash(membership.evidence.map(row => row.evidenceObjectId).sort())
      === packageHash(proof.observed.evidence.filter(row => row.reviewStatus === 'ACCEPTED').map(row => row.evidenceObjectId).sort())
      && packageHash(membership.sections.map(row => row.sectionKey).sort())
      === packageHash(proof.observed.sections.map(row => row.sectionKey).sort()), 'HANDOFF_MEMBERSHIP_CHANGED')
    const neutralQualifications = Object.create(null)
    for (const row of historical.evidence) {
      const qualification = await readPackageNeutralQualification({ runtime, evidence: row,
        source: historical.sources.find(source => source.sourceId === row.sourceId), session, deadline })
      if (qualification) neutralQualifications[row.evidenceObjectId] = qualification
    }
    const content = assembleEvidencePackage({ membership, evidence: historical.evidence, sources: historical.sources,
      contradictions: record.body.analysis.contradictions, neutralQualifications })
    requirePackage(packageHash(evidencePackageOutput(content)) === packageHash(evidencePackageOutput(record.body)), 'HANDOFF_CONTENT_INVALID')
    const capsule = sealPublishedPackageCapsule({ packageReceipt: dto(record), freezeReceipt: dto(freeze), crosswalk,
      lockedMembership: { snapshotId: runtime.lockedEvidenceSnapshot.snapshotId,
        membershipHash: runtime.lockedEvidenceSnapshot.membershipHash, body: proof.body } })
    const consumed = await resolve({ runtimeInstance: canonicalRuntime, scopes: args.scopes,
      frameworkPackage: base.frameworkPackage, packBinding: base.packBinding, knowledgeContext: base.knowledgeContext,
      qualifiedEvidencePackage: capsule })
    requirePackage(consumed?.handoff?.status !== 'BLOCKED'
      && consumed?.handoff?.qualifiedEvidencePackage?.capsule.capsuleHash === capsule.capsuleHash, 'HANDOFF_CONSUMPTION_FAILED')
    budget()
    const result = boundedPackageJson({ handoff: consumed.handoff, packageCurrency: 'HISTORICAL_VERIFIED_ENDPOINT_EQUIVALENCE',
      proofBoundary: 'Verified endpoint material equivalence; no intervening-history or new admission assertion.' })
    await session.abortTransaction()
    return result
  } catch (error) {
    if (error.status && error.code) throw error
    throw packageError('HANDOFF_UNAVAILABLE', 'The published package handoff could not be verified.', 503)
  } finally {
    try { if (session.inTransaction()) await session.abortTransaction() } finally { await session.endSession() }
  }
}
