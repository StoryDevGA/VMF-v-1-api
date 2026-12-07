import { createHash } from 'node:crypto'
import { assertEvidenceMembershipBody, membershipHash, evidenceMaterialHash } from '../services/runtimeEvidenceSnapshotContract.js'
import { getDiscoveryContradictionReview } from '../services/discoveryContradictionReviewService.js'

export const OUTCOME_EVIDENCE_SNAPSHOT_VERSION = 'outcome-evidence-inventory.v1'
export const OUTCOME_EVIDENCE_PAGE_SIZE = 150
const canonical = (value) => Array.isArray(value) ? value.map(canonical)
  : value && typeof value === 'object'
    ? Object.fromEntries(Object.keys(value).sort().map((key) => [key, canonical(value[key])])) : value
export const snapshotHash = (value) => createHash('sha256')
  .update(JSON.stringify(canonical(JSON.parse(JSON.stringify(value))))).digest('hex')
const fail = (reason, receipt) => { throw Object.assign(new Error('The governed evidence inventory is incomplete.'), {
  code: `OUTCOME_EVIDENCE_SNAPSHOT_${reason}`, status: 409,
  details: { snapshotReceipt: { ...receipt, completeness: 'INCOMPLETE', reason } },
}) }
const idsForReference = (reference, records) => records.filter((row) => row.id === reference
  || row.sourceReference === reference).map((row) => row.id)
const frozenContexts = (receipt, section) => {
  if (!receipt.frozenMembership) return []
  const frozen = receipt.frozenMembership
  const body = assertEvidenceMembershipBody(frozen.body)
  if (membershipHash(body) !== frozen.membershipHash || !/^evidence_snapshot_[a-f0-9-]{36}$/.test(frozen.snapshotId)
    || ['customerId', 'tenantId', 'runtimeInstanceId', 'runtimeInstanceKey'].some(key => body.scope[key] !== receipt.scope[key])
    || body.basisStateVersion !== receipt.scope.stateVersion) fail('FROZEN_CONTEXT_INVALID', receipt)
  const member = body.sections.find(row => row.sectionKey === section.sectionKey)
  if (!member || section.storageId !== member.storageId || section.materialHash !== member.materialHash
    || snapshotHash([...new Set(section.references)].sort()) !== snapshotHash(member.references.supportingEvidenceRefs || [])) fail('FROZEN_CONTEXT_INVALID', receipt)
  return member.contextBindings?.references || []
}
export const isOutcomeContextMetadataReference = (snapshot, sectionKey, reference) => {
  const receipt = snapshot?.inventoryReceipt
  if (!receipt?.frozenMembership) return false
  const section = receipt.sectionSnapshot.find(row => row.sectionKey === sectionKey)
  return Boolean(section && frozenContexts(receipt, section).some(row => row.refKey === reference))
}
// A frozen registered note is provenance, never an implicit fact selection.
// Keep its omission in the ledger; only independently sufficient claims may draft.
export const isOutcomeSourceMetadataReference = (snapshot, sectionKey, reference) => {
  const receipt = snapshot?.inventoryReceipt
  if (!receipt?.frozenMembership || snapshot.evidenceObjects?.some(row => row.evidenceObjectId === reference)
    || receipt.frozenMembership.body.evidence.some(row => row.evidenceObjectId === reference)) return false
  const section = receipt.sectionSnapshot?.find(row => row.sectionKey === sectionKey)
  if (!section?.references?.includes(reference)) return false
  frozenContexts(receipt, section)
  const sources = (snapshot.sourceRegistry || []).filter(row => row.sourceId === reference)
  if (sources.length !== 1) return false
  const source = sources[0], member = receipt.frozenMembership.body.sources.find(row => row.storageId === String(source._id))
  return Boolean(source.sourceType === 'DISCOVERY_NOTES' && source.current === true && source.isCurrent !== false
    && (!source.stateStatus || source.stateStatus === 'CURRENT') && (!source.status || source.status === 'CURRENT')
    && ['customerId', 'tenantId', 'runtimeInstanceId', 'runtimeInstanceKey'].every(key => String(source[key]) === receipt.scope[key])
    && source.stateVersion === receipt.scope.stateVersion && source.sourceStateVersion === receipt.scope.stateVersion
    && member?.sourceId === reference && member.materialHash === evidenceMaterialHash(source))
}
// This witness is emitted only after the native signed lock consumer verifies
// the recorded review/completion. It is not a VE02 or dimensional approval.
export const assertOutcomeRecordedFinding = snapshot => {
  const receipt = snapshot?.inventoryReceipt, record = receipt?.recordedReviewCompletion
  if (!record) return null
  const frozen = receipt.frozenMembership, link = record.link
  const reviews = (snapshot.contradictionReviews || []).filter(row => row.reviewId === link?.reviewId)
  const review = reviews[0]
  if (!frozen || !record.scope || record.contractVersion !== 'outcome-recorded-review-completion.v1'
    || snapshotHash(record.scope) !== snapshotHash(receipt.scope) || record.snapshotId !== frozen.snapshotId
    || record.snapshotMembershipHash !== frozen.membershipHash || membershipHash(frozen.body) !== frozen.membershipHash
    || link?.route !== 'RECORDED_NATIVE_REVIEW_COMPLETION' || link.classification !== 'NON_AUTHORITATIVE_SYNTHETIC_DEV_TEST'
    || link.authoritative !== false || !link.completionId || !link.completionAuditId || !link.reviewAuditId
    || !/^[a-f0-9]{24}$/.test(record.lockAuditId || '') || !/^[a-f0-9]{64}$/.test(record.lockAuditHash || '')
    || !Number.isSafeInteger(record.lockAuditSignatureVersion) || record.lockAuditSignatureVersion < 1
    || !/^[a-f0-9]{64}$/.test(link.populationHash || '') || !/^[a-f0-9]{64}$/.test(link.materialHash || '')
    || !link.delegationReference || !/^[a-f0-9]{64}$/.test(link.delegationHash || '')
    || reviews.length !== 1 || membershipHash(review) !== link.reviewHash
    || review.runtimeInstanceId !== receipt.scope.runtimeInstanceId || review.disposition !== 'NOT_CONTRADICTORY'
    || review.contradictionId !== record.contradictionId || review.evidencePairHash !== record.evidencePairHash
    || review.reviewEpoch !== record.reviewEpoch || snapshot.contradictionReviewEpoch !== record.reviewEpoch
    || frozen.body.basisStateVersion !== receipt.scope.stateVersion
    || ['customerId', 'tenantId', 'runtimeInstanceId', 'runtimeInstanceKey'].some(key => frozen.body.scope[key] !== receipt.scope[key])) {
    fail('RECORDED_FINDING_INVALID', receipt)
  }
  return record
}
export const assertOutcomeSupplementalFinding = snapshot => {
  const receipt = snapshot?.inventoryReceipt, finding = receipt?.supplementalFinding
  if (!finding) return null
  const frozen = receipt.frozenMembership
  const pair = getDiscoveryContradictionReview(finding.candidate, snapshot.evidenceObjects, null,
    receipt.scope.runtimeInstanceId, finding.reviewEpoch)
  if (!frozen || finding.disposition !== 'NOT_CONTRADICTORY'
    || !/^[a-f0-9]{24}$/.test(finding.storageId || '') || !/^[a-f0-9]{24}$/.test(finding.auditId || '')
    || !/^[a-f0-9]{64}$/.test(finding.bodyHash || '') || !Number.isSafeInteger(finding.auditSignatureVersion) || finding.auditSignatureVersion < 1
    || !finding.receiptId || !finding.reviewerUserId || !Number.isFinite(Date.parse(finding.createdAt))
    || !finding.authority?.receiptId || !/^[a-f0-9]{64}$/.test(finding.authority?.bodyHash || '')
    || !finding.authority?.approvalReference || !finding.authority?.version || !/^[a-f0-9]{64}$/.test(finding.authority?.documentHash || '')
    || !finding.rationale || finding.snapshotMembershipHash !== frozen.membershipHash
    || snapshotHash(finding.scope) !== snapshotHash(receipt.scope)
    || snapshotHash(snapshot.discoveryHealth?.contradictionCandidates || []) !== snapshotHash([finding.candidate])
    || snapshot.contradictionReviewEpoch !== finding.reviewEpoch
    || Object.hasOwn(snapshot, 'contradictionReviews')
    || pair.evidencePairHash !== finding.evidencePairHash || snapshotHash(pair.evidence) !== snapshotHash(finding.evidence)) fail('SUPPLEMENTAL_FINDING_INVALID', receipt)
  return finding
}
export const assertOutcomeNativeReviewMembership = snapshot => {
  const proof = snapshot?.nativeReviewMembership
  if (!proof) return null
  const receipt = snapshot.inventoryReceipt, frozen = receipt?.frozenMembership
  const manifest = proof.manifest, decision = proof.receipt
  const same = (left, right) => snapshotHash(left) === snapshotHash(right)
  if (!frozen || proof.contractVersion !== 'native-outcome-review-membership.v1'
    || !same(proof.scope, receipt.scope) || membershipHash(frozen.body) !== frozen.membershipHash
    || !manifest || manifest.refreshNeeded !== false || decision?.currency !== 'CURRENT'
    || decision.populationHash !== snapshotHash(manifest) || decision.populationPolicy !== manifest.policy
    || decision.authority !== 'VMF_UPDATE' || !decision.receiptId
    || !/^[a-f0-9]{24}$/.test(decision.actorUserId || '') || !/^[a-f0-9]{24}$/.test(decision.auditId || '')
    || !Number.isSafeInteger(decision.auditSignatureVersion) || decision.auditSignatureVersion < 1
    || !Number.isFinite(Date.parse(decision.completedAt))
    || ['customerId', 'tenantId', 'runtimeInstanceId', 'runtimeInstanceKey'].some(key => manifest.binding?.[key] !== receipt.scope[key])
    || !same((manifest.evidence || []).map(row => row.id).sort(), receipt.collections.evidence.orderedIds.slice().sort())
    || !same((manifest.sources || []).map(row => row.id).sort(), receipt.collections.sources.orderedIds.slice().sort())
    || manifest.evidence.some(row => !['ACCEPTED', 'REJECTED'].includes(row.status))
    || manifest.contradictions.some(row => row.status !== 'NOT_CONTRADICTORY')) fail('NATIVE_REVIEW_MEMBERSHIP_INVALID', receipt)
  for (const row of snapshot.evidenceObjects) {
    const member = manifest.evidence.find(item => item.id === row.evidenceObjectId)
    const { exactExcerpt: _excerpt, ...support } = row.evidenceSupport || {}
    const accepted = row.reviewStatus === 'ACCEPTED'
    if (!member || member.sourceId !== row.sourceId || member.status !== row.reviewStatus
      || !same(member.support ?? null, row.evidenceSupport ? support : null)
      || member.decision?.status !== row.reviewStatus
      || member.decision.reviewerId !== (accepted ? row.acceptedBy : row.rejectedBy)
      || member.decision.reviewedAt !== (accepted ? row.acceptanceTimestamp : row.rejectionTimestamp)
      || member.decision.rationale !== (row.reviewRationale ?? null)) fail('NATIVE_REVIEW_MEMBERSHIP_INVALID', receipt)
  }
  for (const row of snapshot.sourceRegistry) {
    const member = manifest.sources.find(item => item.id === row.sourceId)
    if (!member || member.contentHash !== (row.contentHash ?? null)
      || member.sourceRef !== (row.sourceRef ?? null)
      || !same(member.capture ?? null, row.sourceCapture ?? null)
      || !same(member.originalContentRef ?? null, row.originalContentRef ?? null)) fail('NATIVE_REVIEW_MEMBERSHIP_INVALID', receipt)
  }
  return proof
}
export const deriveSnapshotSelection = (receipt) => {
  const records = receipt.collections.evidence.records
  const selected = new Set(receipt.sectionCoverage.flatMap((section) => section.references
    .flatMap((ref) => idsForReference(ref, records))))
  receipt.contradictionReferences.forEach((ref) => idsForReference(ref, records).forEach((id) => selected.add(id)))
  let changed = true
  while (changed) {
    changed = false
    records.filter((row) => selected.has(row.id)).forEach((row) => row.proofReferences.forEach((ref) => {
      idsForReference(ref, records).forEach((id) => { if (!selected.has(id)) { selected.add(id); changed = true } })
    }))
  }
  return [...selected].sort()
}

// Complete inventory is distinct from the bounded full-body section projection.
export const assembleOutcomeEvidenceInventory = async ({ scope, sections, contradictionReferences = [], frozenMembership, supplementalFinding, recordedReviewCompletion,
  readPage, count, validateRows, maxBytes = 512 * 1024 }) => {
  const receipt = { version: OUTCOME_EVIDENCE_SNAPSHOT_VERSION, pageSize: OUTCOME_EVIDENCE_PAGE_SIZE,
    scope, completeness: 'INCOMPLETE', collections: {},
    sectionSnapshot: sections, sectionSnapshotHash: snapshotHash(sections),
    sectionCoverage: sections.map((section) => ({ sectionKey: section.sectionKey,
      references: [...new Set(section.references)].sort() })).sort((a, b) => a.sectionKey < b.sectionKey ? -1 : a.sectionKey > b.sectionKey ? 1 : 0),
    contradictionReferences: [...new Set(contradictionReferences)].sort(),
    ...(frozenMembership ? { frozenMembership } : {}), ...(supplementalFinding ? { supplementalFinding } : {}),
    ...(recordedReviewCompletion ? { recordedReviewCompletion } : {}) }
  const bodies = {}
  const scan = async (kind) => {
    const totalCount = await count(kind)
    if (!Number.isSafeInteger(totalCount) || totalCount < 0) fail('COUNT_INVALID', receipt)
    const result = { totalCount, orderedIds: [], records: [], pages: [] }
    if (!receipt.collections[kind]) receipt.collections[kind] = result
    let after = null
    const semanticIds = new Set()
    while (result.records.length < totalCount) {
      const rows = await readPage(kind, after, OUTCOME_EVIDENCE_PAGE_SIZE)
      if (!rows.length || rows.length > OUTCOME_EVIDENCE_PAGE_SIZE) fail('PAGE_MISSING_OR_INVALID', receipt)
      validateRows(kind, rows)
      const records = rows.map((row) => ({ id: String(kind === 'evidence' ? row.evidenceObjectId : row.sourceId),
        storageId: String(row._id), hash: snapshotHash(row),
        ...(kind === 'evidence' ? { sourceReference: String(row.sourceId),
          proofReferences: Array.isArray(row.proofDependency) ? row.proofDependency : [] } : {}) }))
      for (let index = 0; index < records.length; index++) {
        const record = records[index]
        if (!record.id || !rowIdentity(rows[index]) || semanticIds.has(record.id)
          || (after && record.storageId <= String(after))) fail('DUPLICATE_OR_UNORDERED_RECORD', receipt)
        semanticIds.add(record.id); after = rows[index]._id
      }
      result.records.push(...records); result.orderedIds.push(...records.map((row) => row.id))
      result.pages.push({ index: result.pages.length, ids: records.map((row) => row.id), hash: snapshotHash(records) })
      if (result.records.length > totalCount) fail('COUNT_CHANGED', receipt)
      if (Buffer.byteLength(JSON.stringify(result)) > maxBytes) fail('INVENTORY_BYTE_BOUND', receipt)
      if (!bodies[kind]) bodies[kind] = []
      bodies[kind].push(...rows)
    }
    if (await count(kind) !== totalCount) fail('COUNT_CHANGED', receipt)
    return result
  }
  try {
    for (const kind of ['evidence', 'sources']) receipt.collections[kind] = await scan(kind)
    // Re-read full bodies: identical IDs/counts alone cannot establish unchanged evidence.
    const firstBodies = { evidence: bodies.evidence || [], sources: bodies.sources || [] }
    for (const kind of ['evidence', 'sources']) {
      bodies[kind] = []
      if (snapshotHash(await scan(kind)) !== snapshotHash(receipt.collections[kind])) fail('RECORDS_CHANGED', receipt)
    }
      const sourceIds = new Set(receipt.collections.sources.orderedIds)
    if (receipt.collections.evidence.records.some((row) => !sourceIds.has(row.sourceReference))) fail('SOURCE_REFERENCE_MISSING', receipt)
    receipt.sectionCoverage = receipt.sectionCoverage.map((section) => ({ ...section,
      evidenceIds: [...new Set(section.references.flatMap((ref) => idsForReference(ref, receipt.collections.evidence.records)))].sort(),
      missingReferences: section.references.filter((ref) => !idsForReference(ref, receipt.collections.evidence.records).length
        && !frozenContexts(receipt, receipt.sectionSnapshot.find(row => row.sectionKey === section.sectionKey)).some(binding => binding.refKey === ref)) }))
    receipt.sectionReadiness = receipt.sectionCoverage.some((section) => section.missingReferences.length)
      || receipt.contradictionReferences.some((ref) => !idsForReference(ref, receipt.collections.evidence.records).length)
      ? 'UNRESOLVED' : 'REFERENCES_RESOLVED'
    receipt.selectedEvidenceIds = deriveSnapshotSelection(receipt)
    receipt.completeness = 'COMPLETE'
    receipt.overallHash = snapshotHash(receipt)
    const selected = new Set(receipt.selectedEvidenceIds)
    return { receipt, evidenceObjects: firstBodies.evidence.filter((row) => selected.has(row.evidenceObjectId)),
      sourceRegistry: firstBodies.sources }
  } catch (error) {
    if (error.details?.snapshotReceipt) throw error
    fail(error.code || 'READ_UNAVAILABLE', receipt)
  }
}
const rowIdentity = (row) => row._id != null && String(row._id).length > 0

export const assertOutcomeEvidenceInventory = (snapshot) => {
  const receipt = snapshot.inventoryReceipt
  if (!receipt) return // Bounded legacy contracts remain supported.
  const { overallHash, ...body } = receipt
  if (receipt.completeness !== 'COMPLETE') fail(receipt.reason || 'INCOMPLETE', receipt)
  if (receipt.version !== OUTCOME_EVIDENCE_SNAPSHOT_VERSION || receipt.pageSize !== OUTCOME_EVIDENCE_PAGE_SIZE
    || overallHash !== snapshotHash(body)) fail('RECEIPT_INVALID', receipt)
  for (const kind of ['evidence', 'sources']) {
    const collection = receipt.collections[kind]
    if (collection.totalCount !== collection.records.length || collection.orderedIds.length !== collection.totalCount
      || new Set(collection.orderedIds).size !== collection.totalCount
      || snapshotHash(collection.orderedIds) !== snapshotHash(collection.records.map((row) => row.id))) fail('RECEIPT_COUNT_INVALID', receipt)
    let offset = 0; let previous = ''
    for (const [index, page] of collection.pages.entries()) {
      const records = collection.records.slice(offset, offset + page.ids.length)
      if (page.index !== index || !page.ids.length || page.ids.length > receipt.pageSize
        || snapshotHash(page.ids) !== snapshotHash(records.map((row) => row.id))
        || page.hash !== snapshotHash(records)) fail('RECEIPT_PAGE_INVALID', receipt)
      records.forEach((row) => { if (!row.storageId || row.storageId <= previous) fail('RECEIPT_ORDER_INVALID', receipt); previous = row.storageId })
      offset += records.length
    }
    if (offset !== collection.totalCount) fail('RECEIPT_PAGE_MISSING', receipt)
  }
  if (snapshotHash(receipt.sectionSnapshot) !== receipt.sectionSnapshotHash
    || snapshotHash(receipt.sectionSnapshot.map((section) => ({ sectionKey: section.sectionKey,
      references: [...new Set(section.references)].sort() })).sort((a, b) => a.sectionKey < b.sectionKey ? -1 : a.sectionKey > b.sectionKey ? 1 : 0))
      !== snapshotHash(receipt.sectionCoverage.map(({ sectionKey, references }) => ({ sectionKey, references })))) fail('SECTION_SNAPSHOT_INVALID', receipt)
  for (const row of snapshot.evidenceObjects) {
    const record = receipt.collections.evidence.records.find((record) => record.id === row.evidenceObjectId)
    if (!record || record.storageId !== String(row._id) || record.sourceReference !== row.sourceId
      || snapshotHash(record.proofReferences) !== snapshotHash(Array.isArray(row.proofDependency) ? row.proofDependency : [])) fail('PROJECTION_METADATA_INVALID', receipt)
  }
  const sourceIds = new Set(receipt.collections.sources.orderedIds)
  if (receipt.collections.evidence.records.some((row) => !sourceIds.has(row.sourceReference))) fail('SOURCE_REFERENCE_MISSING', receipt)
  const sectionKeys = new Set()
  for (const section of receipt.sectionCoverage) {
    if (!section.sectionKey || sectionKeys.has(section.sectionKey)) fail('SECTION_COVERAGE_INVALID', receipt)
    sectionKeys.add(section.sectionKey)
    const expected = [...new Set(section.references.flatMap((ref) => idsForReference(ref, receipt.collections.evidence.records)))].sort()
    const original = receipt.sectionSnapshot.find(row => row.sectionKey === section.sectionKey)
    const contexts = frozenContexts(receipt, original)
    if (contexts.some(binding => idsForReference(binding.refKey, receipt.collections.evidence.records).length)) fail('FROZEN_CONTEXT_INVALID', receipt)
    const missing = section.references.filter((ref) => !idsForReference(ref, receipt.collections.evidence.records).length
      && !contexts.some(binding => binding.refKey === ref))
    if (snapshotHash(missing) !== snapshotHash(section.missingReferences)
      || snapshotHash(expected) !== snapshotHash(section.evidenceIds)) fail('SECTION_COVERAGE_INVALID', receipt)
  }
  const sectionReadiness = receipt.sectionCoverage.some((section) => section.missingReferences.length)
    || receipt.contradictionReferences.some((ref) => !idsForReference(ref, receipt.collections.evidence.records).length)
    ? 'UNRESOLVED' : 'REFERENCES_RESOLVED'
  if (receipt.sectionReadiness !== sectionReadiness) fail('SECTION_COVERAGE_INVALID', receipt)
  const selection = deriveSnapshotSelection(receipt)
  if (snapshotHash(selection) !== snapshotHash(receipt.selectedEvidenceIds)
    || snapshotHash(selection) !== snapshotHash(snapshot.evidenceObjects.map((row) => row.evidenceObjectId).sort())) fail('PROJECTION_COVERAGE_INVALID', receipt)
  for (const [kind, rows] of [['evidence', snapshot.evidenceObjects], ['sources', snapshot.sourceRegistry]]) {
    const records = new Map(receipt.collections[kind].records.map((row) => [row.id, row]))
    if (kind === 'sources' && rows.length !== records.size) fail('SOURCE_REFERENCE_MISSING', receipt)
    rows.forEach((row) => {
      const id = kind === 'evidence' ? row.evidenceObjectId : row.sourceId
      if (String(row.customerId) !== receipt.scope.customerId || String(row.tenantId) !== receipt.scope.tenantId
        || String(row.runtimeInstanceId) !== receipt.scope.runtimeInstanceId || row.stateVersion !== receipt.scope.stateVersion) fail('SCOPE_MISMATCH', receipt)
      if (records.get(id)?.storageId !== String(row._id) || records.get(id)?.hash !== snapshotHash(row)) fail('PROJECTION_RECORD_CHANGED', receipt)
      if (receipt.frozenMembership) {
        const member = receipt.frozenMembership.body[kind].find(member => member.storageId === String(row._id))
        if (!member || member.materialHash !== evidenceMaterialHash(row)) fail('FROZEN_CONTEXT_INVALID', receipt)
      }
    })
  }
  assertOutcomeSupplementalFinding(snapshot)
  assertOutcomeRecordedFinding(snapshot)
  assertOutcomeNativeReviewMembership(snapshot)
}
