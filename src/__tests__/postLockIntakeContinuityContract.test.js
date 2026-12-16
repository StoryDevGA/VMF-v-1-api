import { buildPostLockHumanAuditEvent, POST_LOCK_SUBMISSION_AUDIT_V2, POST_LOCK_IMPACT_AUDIT_V2 } from '../services/postLockHumanActionAuditContract.js'
import { expect, jest, test } from '@jest/globals'
import mongoose from 'mongoose'
import AuditLog from '../models/AuditLog.js'
import { generateChecksum } from '../services/governanceAudit/checksumService.js'
import { POST_LOCK_INTAKE_FACTS_VERSION } from '../services/postLockIntakeFactsContract.js'
import { createPostLockSignedIntakeReaders } from '../services/postLockSignedIntakeReaders.js'
import { POST_LOCK_INTAKE_CONTINUITY_VERSION, POST_LOCK_IMPACT_CONTINUITY_VERSION,
  verifyPostLockIntakeContinuity } from '../services/postLockIntakeContinuityContract.js'

const id = n => String(n).padStart(24, '0')
const objectId = value => new mongoose.Types.ObjectId(value)
const binding = {
  customerId: id(1), tenantId: id(2), runtimeInstanceId: id(3), runtimeInstanceKey: 'test-only-predecessor',
  revisionNumber: 1, basisStateVersion: 'rsv2:11111111-1111-4111-8111-111111111111',
  evidenceSnapshotId: 'evidence_snapshot_22222222-2222-4222-8222-222222222222', membershipHash: 'b'.repeat(64),
  lockSnapshotId: 'test-lock', lockSnapshotHash: 'c'.repeat(64), packageId: id(4), packageVersion: '1.0.0',
  dependencySnapshotId: 'test-dep', dependencySnapshotHash: 'd'.repeat(64), policyHash: 'e'.repeat(64),
}
const item = { evidenceId: 'test-only-item', contentHash: 'sha256:' + 'a'.repeat(64), binding }
const itemLocatorHash = generateChecksum({ passage: 'synthetic passage' })
const target = { customerId: id(1), tenantId: id(2), predecessorRuntimeId: id(3), runtimeInstanceId: id(5),
  revisionNumber: 2, stateVersion: 'rsv2:22222222-2222-4222-8222-222222222222' }
const reference = row => ({ recordId: String(row._id), recordVersion: row.diff.recordVersion, recordHash: generateChecksum(row.diff) })
const signed = ({ kind, diff, recordId, actor }) => {
  const isImpact = kind === 'impact'
  const action = isImpact ? 'POST_LOCK_IMPACT_CONTINUITY_ATTESTED' : 'POST_LOCK_INTAKE_CONTINUITY_ATTESTED'
  const row = new AuditLog({
    _id: objectId(recordId), action, systemEventType: action, isSystemEvent: true, actorType: 'SERVICE',
    actorUserId: objectId(actor), systemActor: isImpact ? 'TEST_IMPACT_SIGNER' : 'TEST_INTAKE_SIGNER', signatureVersion: 3,
    resourceType: 'RuntimeInstance', resourceId: objectId(binding.runtimeInstanceId),
    scope: { customerId: objectId(binding.customerId), tenantId: objectId(binding.tenantId),
      runtimeInstanceId: objectId(binding.runtimeInstanceId), runtimeInstanceKey: binding.runtimeInstanceKey },
    diff,
  })
  row.generateSignature()
  return row.toObject({ transform: false })
}

const fixture = ({ changeIntake = () => {}, changeImpact = () => {}, mutateSignedImpact = () => {}, human = false, changeHumanRow = () => {} } = {}) => {
  const material = { contractVersion: POST_LOCK_INTAKE_FACTS_VERSION, item: structuredClone(item), facts: Object.fromEntries(
    ['evidenceTypeKey', 'acquisitionModeKey', 'regionKey', 'disclosureKey', 'governedLicenceKey'].map((key, index) => [
      key, { status: 'VERIFIED', value: 'TEST_' + key, reference: { recordId: id(20 + index), recordVersion: 'test-v2', recordHash: 'f'.repeat(64) } },
    ]),
  ) }
  const verifiedFacts = { ...material, factsHash: generateChecksum(material), blockers: [], status: 'VERIFIED' }
  const intake = {
    contractVersion: POST_LOCK_INTAKE_CONTINUITY_VERSION, recordVersion: 'test-v2', item: structuredClone(item), itemLocatorHash,
    factsHash: verifiedFacts.factsHash, submittedBy: id(6),
  }
  if (human) Object.assign(intake, { contractVersion: POST_LOCK_SUBMISSION_AUDIT_V2, recordVersion: 'v2',
    licenceMappingReference: { recordId: '0'.repeat(24), recordVersion: 'test-v1', recordHash: 'a'.repeat(64) },
    submissionId: '1'.repeat(64), requestDigest: '2'.repeat(64), sourceRowId: id(30), evidenceRowId: id(31),
    submittedAt: '2026-12-15T12:00:00.000Z' })
  const signHuman = (operation, material, recordId, actorUserId) => {
    const event = buildPostLockHumanAuditEvent({ operation, material, actorUserId })
    changeHumanRow(event, operation)
    const entry = new AuditLog({ ...event, _id: objectId(recordId), signatureVersion: 3 })
    entry.generateSignature()
    return entry.toObject({ transform: false })
  }
  changeIntake(intake)
  const intakeRow = human ? signHuman('intake', intake, id(7), id(6))
    : signed({ kind: 'intake', diff: intake, recordId: id(7), actor: id(6) })
  const intakeRef = reference(intakeRow)
  const impact = {
    contractVersion: POST_LOCK_IMPACT_CONTINUITY_VERSION, recordVersion: 'test-v2', item: structuredClone(item), itemLocatorHash,
    factsHash: verifiedFacts.factsHash, intakeRef: structuredClone(intakeRef), disposition: 'SUCCESSOR_REVISION_REQUIRED',
    rationale: 'Synthetic review required a distinct successor.', reviewedBy: id(8),
  }
  if (human) Object.assign(impact, { contractVersion: POST_LOCK_IMPACT_AUDIT_V2, recordVersion: 'v2',
    submissionId: intake.submissionId, evidenceRowId: intake.evidenceRowId, submissionRequestDigest: intake.requestDigest,
    decisionHash: '3'.repeat(64), previousDecisionHash: null, decidedAt: '2026-12-15T12:10:00.000Z' })
  changeImpact(impact)
  const impactRow = human ? signHuman('impact', impact, id(9), id(8))
    : signed({ kind: 'impact', diff: impact, recordId: id(9), actor: id(8) })
  mutateSignedImpact(impactRow)
  const auditCollection = { findOne: jest.fn(async query => [intakeRow, impactRow].find(row => String(row._id) === String(query._id))) }
  const { readVerifiedContinuityReceipt, readVerifiedHumanActionReceipt } = createPostLockSignedIntakeReaders({ item, auditCollection,
    continuityAuthorities: { intake: 'TEST_INTAKE_SIGNER', impact: 'TEST_IMPACT_SIGNER' } })
  const read = { verifiedFacts, itemLocatorHash, intakeRef,
    ...(human ? { readVerifiedHumanActionReceipt } : { readVerifiedContinuityReceipt }) }
  const admission = { impactRef: reference(impactRow), allowedDispositions: ['SUCCESSOR_REVISION_REQUIRED'],
    resolvedSuccessor: { ...target }, expectedSuccessor: { ...target } }
  return { read, admission, auditCollection }
}

test('checks review material against the signed intake and admission against both signed receipts and target', async () => {
  const { read, admission, auditCollection } = fixture()
  expect(await verifyPostLockIntakeContinuity(read)).toMatchObject({
    status: 'VERIFIED', proof: { intakeRef: read.intakeRef, factsHash: read.verifiedFacts.factsHash },
  })
  expect(auditCollection.findOne).toHaveBeenCalledTimes(1)
  expect(await verifyPostLockIntakeContinuity({ ...read, admission })).toMatchObject({
    status: 'VERIFIED', proof: { intakeRef: read.intakeRef, impactRef: admission.impactRef, target },
  })
  expect(auditCollection.findOne).toHaveBeenCalledTimes(3)
})

test('rejects modified facts before any receipt lookup', async () => {
  const { read, auditCollection } = fixture()
  read.verifiedFacts.facts.evidenceTypeKey.value = 'CHANGED'
  expect(await verifyPostLockIntakeContinuity(read)).toMatchObject({ status: 'BLOCKED', reason: 'INTAKE_FACTS_CHANGED', proof: null })
  expect(auditCollection.findOne).not.toHaveBeenCalled()
})

test.each([
  ['INTAKE_RECEIPT_MISMATCH', { changeIntake: row => { row.itemLocatorHash = '0'.repeat(64) } }],
  ['INTAKE_RECEIPT_MISMATCH', { changeIntake: row => { row.submittedBy = id(15) } }],
  ['IMPACT_RECEIPT_MISMATCH', { changeImpact: row => { row.item.binding.policyHash = '0'.repeat(64) } }],
  ['IMPACT_RECEIPT_MISMATCH', { changeImpact: row => { row.intakeRef.recordId = id(15) } }],
  ['IMPACT_RECEIPT_MISMATCH', { mutateSignedImpact: row => { row.diff.rationale = 'Changed after signing' } }],
  ['IMPACT_DISPOSITION_BLOCKED', { changeImpact: row => { row.disposition = 'CORROBORATIVE' } }],
])('blocks %s with no material proof', async (reason, overrides) => {
  const { read, admission } = fixture(overrides)
  expect(await verifyPostLockIntakeContinuity({ ...read, admission })).toEqual({ status: 'BLOCKED', reason, proof: null })
})

test.each([
  ['wrong successor state', ({ expectedSuccessor }) => { expectedSuccessor.stateVersion = binding.basisStateVersion }],
  ['predecessor as target', ({ expectedSuccessor, resolvedSuccessor }) => {
    expectedSuccessor.runtimeInstanceId = binding.runtimeInstanceId
    resolvedSuccessor.runtimeInstanceId = binding.runtimeInstanceId
  }],
  ['foreign target', ({ expectedSuccessor, resolvedSuccessor }) => {
    expectedSuccessor.tenantId = id(99)
    resolvedSuccessor.tenantId = id(99)
  }],
])('blocks %s', async (_, change) => {
  const { read, admission } = fixture()
  change(admission)
  expect(await verifyPostLockIntakeContinuity({ ...read, admission })).toMatchObject({
    status: 'BLOCKED', reason: 'SUCCESSOR_TARGET_STALE', proof: null,
  })
})

test('reads the distinct signed v2 human events without using producer authority', async () => {
  const { read, admission, auditCollection } = fixture({ human: true })
  expect(await verifyPostLockIntakeContinuity({ ...read, admission })).toMatchObject({ status: 'VERIFIED' })
  expect(auditCollection.findOne.mock.calls.map(([query]) => [query.action, query.actorType, query.isSystemEvent])).toEqual([
    ['POST_LOCK_EVIDENCE_SUBMITTED', 'USER', false], ['POST_LOCK_IMPACT_DECISION_RECORDED', 'USER', false],
  ])
})

test.each([
  ['wrong event', event => { event.action = 'POST_LOCK_INTAKE_FACT_ATTESTED' }],
  ['wrong human', event => { event.actorUserId = id(42) }],
  ['producer claim', event => { event.systemActor = 'TEST_UNRELATED_PRODUCER' }],
  ['wrong scope', event => { event.scope.tenantId = id(42) }],
  ['legacy signed diff', event => { event.diff.contractVersion = 'post-lock-evidence-association.v1' }],
])('rejects a signed human record with %s', async (_, change) => {
  const { read, admission } = fixture({
    human: true, changeHumanRow: (event, kind) => { if (kind === 'intake') change(event) },
  })
  expect(await verifyPostLockIntakeContinuity({ ...read, admission })).toMatchObject({
    status: 'BLOCKED', reason: 'INTAKE_RECEIPT_MISMATCH',
  })
})

test.each([
  ['linked request digest', impact => { impact.submissionRequestDigest = impact.factsHash }],
  ['evidence row', impact => { impact.evidenceRowId = id(42) }],
  ['submission', impact => { impact.submissionId = '4'.repeat(64) }],
])('rejects an otherwise signed impact record with a different %s', async (_, changeImpact) => {
  const { read, admission } = fixture({ human: true, changeImpact })
  expect(await verifyPostLockIntakeContinuity({ ...read, admission })).toMatchObject({
    status: 'BLOCKED', reason: 'IMPACT_RECEIPT_MISMATCH',
  })
})
