import { boundedPackageJson, packageHash, evidencePackageOutput, requirePackage } from './evidencePackageContract.js'
import { evidenceSnapshotScope, assertPublishedEvidenceMembershipManifest, assertEvidenceMembershipBody,
  evidenceMaterialHash } from './runtimeEvidenceSnapshotContract.js'

export const PUBLISHED_PACKAGE_HANDOFF_VERSION = 'published-qualified-evidence-package.v1'
export const PACKAGE_ROLLOVER_RULE = 'EXACT_NATIVE_MATERIAL_STORAGE_ROLLOVER.v1'
// These fields are supplied by the native mapper, not authored evidence content.
const storageFields = ['_id', 'stateVersion', 'sourceStateVersion', 'sourceHash', 'migrationReceiptId',
  'createdAt', 'updatedAt', 'current', '__v']
export const assertPackageRolloverMaterial = (historical, locked) => {
  const rebased = { ...historical }
  for (const field of storageFields) {
    if (Object.hasOwn(locked, field)) rebased[field] = locked[field]
    else delete rebased[field]
  }
  if (historical.sectionKey || locked.sectionKey) {
    const old = historical.projectionReceipt, next = locked.projectionReceipt
    requirePackage(old && next && old.sourceHash === historical.sourceHash && old.stateVersion === historical.stateVersion
      && next.sourceHash === locked.sourceHash && next.stateVersion === locked.stateVersion,
    'HANDOFF_PROJECTION_INVALID')
    rebased.projectionReceipt = { ...old, sourceHash: next.sourceHash, stateVersion: next.stateVersion }
  }
  requirePackage(evidenceMaterialHash(rebased) === evidenceMaterialHash(locked), 'HANDOFF_MATERIAL_CHANGED')
}

export const validatePublishedPackageCapsule = ({ capsule, runtime, sectionTruth = [] }) => {
  requirePackage(capsule?.contractVersion === PUBLISHED_PACKAGE_HANDOFF_VERSION, 'HANDOFF_CAPSULE_INVALID')
  const { capsuleHash, ...unsigned } = capsule
  requirePackage(packageHash(unsigned) === capsuleHash, 'HANDOFF_CAPSULE_INVALID')
  const { packageReceipt: receipt, freezeReceipt: freeze, lockedMembership: lock, crosswalk } = capsule
  const membership = assertPublishedEvidenceMembershipManifest(freeze?.body?.membership)
  const locked = assertEvidenceMembershipBody(lock?.body)
  const scope = evidenceSnapshotScope(runtime)
  requirePackage(packageHash(scope) === packageHash(membership.scope) && packageHash(scope) === packageHash(locked.scope)
    && packageHash(membership.package) === packageHash(locked.package)
    && locked.basisStateVersion === runtime.stateVersion
    && packageHash(locked) === lock.membershipHash
    && lock.snapshotId === runtime.lockedEvidenceSnapshot?.snapshotId
    && lock.membershipHash === runtime.lockedEvidenceSnapshot?.membershipHash
    && packageHash(locked.lockTruthRecord) === packageHash(runtime.framework_state?.lock?.snapshot), 'HANDOFF_BINDING_INVALID')
  requirePackage(receipt.kind === 'PACKAGE' && freeze.kind === 'FREEZE'
    && receipt.bodyHash === packageHash(receipt.body) && freeze.bodyHash === packageHash(freeze.body)
    && receipt.basisStateVersion === freeze.basisStateVersion && freeze.basisStateVersion === membership.basisStateVersion
    && receipt.body.freezeReceiptId === freeze.receiptId
    && receipt.body.completionReceiptId === freeze.body.completionReceiptId
    && receipt.body.membershipHash === packageHash(membership) && freeze.body.membershipHash === receipt.body.membershipHash
    && receipt.body.ledgerHash === packageHash(receipt.body.qualificationLedger)
    && receipt.body.outputHash === packageHash(evidencePackageOutput(receipt.body))
    && Number.isFinite(Date.parse(receipt.createdAt)) && Date.parse(receipt.createdAt) <= new Date(runtime.lockedAt).getTime(),
  'HANDOFF_RECEIPT_INVALID')
  requirePackage(crosswalk?.rule === PACKAGE_ROLLOVER_RULE, 'HANDOFF_BINDING_INVALID')
  for (const kind of ['evidence', 'sources', 'sections']) {
    const key = { evidence: 'evidenceObjectId', sources: 'sourceId', sections: 'sectionKey' }[kind]
    requirePackage(Array.isArray(crosswalk[kind]) && crosswalk[kind].length === membership[kind].length,
      'HANDOFF_BINDING_INVALID')
    for (const member of membership[kind]) {
      const target = locked[kind].find(row => row[key] === member[key])
      const links = crosswalk[kind].filter(row => row.id === member[key])
      requirePackage(target && links.length === 1 && links[0].historicalStorageId === member.storageId
        && links[0].historicalMaterialHash === member.materialHash && links[0].lockedStorageId === target.storageId
        && links[0].lockedMaterialHash === target.materialHash, 'HANDOFF_BINDING_INVALID')
    }
  }
  const ledger = receipt.body.qualificationLedger
  requirePackage(ledger.length === membership.evidence.length && new Set(ledger.map(row => row.evidenceObjectId)).size === ledger.length,
    'HANDOFF_LEDGER_INVALID')
  const sectionSupport = []
  for (const member of membership.evidence) {
    const row = ledger.find(item => item.evidenceObjectId === member.evidenceObjectId)
    const source = membership.sources.find(item => item.sourceId === member.sourceId)
    const mappings = membership.sections.filter(item => item.resolvedEvidenceIds.includes(member.evidenceObjectId)).map(item => item.sectionKey)
    requirePackage(row && row.sourceId === member.sourceId && row.memberMaterialHash === member.materialHash
      && row.sourceMaterialHash === source.materialHash && packageHash(row.sectionKeys) === packageHash(mappings)
      && row.mappingStatus === (mappings.length ? 'MAPPING_RECORDED' : 'UNASSIGNED / MAPPING_NOT_ESTABLISHED'), 'HANDOFF_LEDGER_INVALID')
    for (const sectionKey of mappings) {
      const truth = sectionTruth.find(section => section.sectionKey === sectionKey)
      const refs = truth?.canonicalEvidenceRefs || truth?.acceptedEvidenceRefs || []
      if (refs.some(ref => (typeof ref === 'string' ? ref : ref.evidenceObjectId || ref.reference) === member.evidenceObjectId))
        sectionSupport.push({ sectionKey, evidenceObjectId: member.evidenceObjectId, sourceId: member.sourceId })
    }
  }
  return { capsule: boundedPackageJson(capsule), sectionSupport }
}

export const sealPublishedPackageCapsule = value => {
  const body = boundedPackageJson({ contractVersion: PUBLISHED_PACKAGE_HANDOFF_VERSION, ...value })
  return boundedPackageJson({ ...body, capsuleHash: packageHash(body) })
}
