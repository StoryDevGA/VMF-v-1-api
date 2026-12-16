import { expect, test } from '@jest/globals'
import AuditLog from '../models/AuditLog.js'
import { generateChecksum } from '../services/governanceAudit/checksumService.js'
import { POST_LOCK_INTAKE_FACTS_VERSION } from '../services/postLockIntakeFactReferencesContract.js'
import { POST_LOCK_ASSOCIATION_VERSION_V2, POST_LOCK_SUBMISSION_VERSION, POST_LOCK_SUBMISSION_VERSION_V2,
  parsePostLockSubmission, postLockSubmissionSchema, postLockSubmissionId, postLockRequestDigest,
  postLockSourceHash, validPostLockRow } from '../services/postLockEvidenceIntakeContract.js'
import { parsePostLockOriginalPair, verifyPostLockOriginalReceipt } from '../services/postLockEvidenceIntakeService.js'
import { buildPostLockHumanAuditEvent } from '../services/postLockHumanActionAuditContract.js'

const id = n => String(n).padStart(24, '0')
const at = '2026-12-15T12:00:00.000Z'
const item = () => ({
  contractVersion: POST_LOCK_SUBMISSION_VERSION_V2, requestKey: '123e4567-e89b-42d3-a456-426614174001',
  binding: {
    customerId: id(1), tenantId: id(2), runtimeInstanceId: id(3), runtimeInstanceKey: 'test-only-v2',
    revisionNumber: 1, basisStateVersion: 'rsv2:123e4567-e89b-42d3-a456-426614174000',
    evidenceSnapshotId: 'evidence_snapshot_123e4567-e89b-42d3-a456-426614174002', membershipHash: 'a'.repeat(64),
    lockSnapshotId: 'test-lock', lockSnapshotHash: 'b'.repeat(64), packageId: id(4), packageVersion: '1.0.0',
    dependencySnapshotId: 'test-dependency', dependencySnapshotHash: 'c'.repeat(64), policyHash: 'd'.repeat(64),
  },
  source: {
    sourceId: 'test-only-source', sourceType: 'MANUAL_DOCUMENT', title: 'Test-only source',
    locator: { passage: 'Synthetic passage.' }, contentHash: 'sha256:' + 'e'.repeat(64), retrievedAt: at,
    currentness: 'UNCONFIRMED', qualifications: [], licensing: { licenceRef: 'TEST/REF', retentionPermitted: true, retainUntil: null },
    provenance: { producerKey: 'manual', producerVersion: '1', receiptRef: 'source-receipt', acquiredAt: at },
  },
  evidence: { title: 'Test-only evidence', statement: 'Synthetic fact.', sectionKeys: [] },
  reason: 'Test-only review', intakeEvidenceId: 'external-test-evidence',
  intakeFactsV2: { contractVersion: POST_LOCK_INTAKE_FACTS_VERSION,
    evidenceTypeKey: { recordId: id(11), recordVersion: 'v2', recordHash: 'f'.repeat(64) } },
})

const makeRows = () => {
  const submission = item(), actor = id(5)
  const { binding, requestKey, intakeEvidenceId, intakeFactsV2 } = submission
  const submissionId = postLockSubmissionId(submission), requestDigest = postLockRequestDigest(submission, actor)
  const factsHash = '1'.repeat(64)
  const licenceMappingReference = { recordId: '0'.repeat(24), recordVersion: 'test-v1', recordHash: 'a'.repeat(64) }
  const common = { contractVersion: POST_LOCK_ASSOCIATION_VERSION_V2, submissionId, requestKey, requestDigest, binding,
    submittedBy: actor, submittedAt: at, receiptId: id(8), status: 'PENDING_REVIEW', intakeEvidenceId, intakeFactsV2, factsHash, licenceMappingReference }
  const row = { customerId: binding.customerId, tenantId: binding.tenantId, runtimeInstanceId: binding.runtimeInstanceId,
    runtimeInstanceKey: binding.runtimeInstanceKey, current: false, stateVersion: binding.basisStateVersion,
    sourceStateVersion: binding.basisStateVersion, sourceHash: postLockSourceHash(requestDigest),
    sourceId: 'post-lock-source:' + submissionId, sourceType: submission.source.sourceType, contentHash: submission.source.contentHash,
    lineageRef: submission.source.provenance.receiptRef, reviewStatus: 'PENDING_REVIEW' }
  const source = { ...row, _id: id(6), title: submission.source.title, sourceRef: '', acquisitionStatus: 'POST_LOCK_PENDING',
    postLockAssociation: { ...JSON.parse(JSON.stringify(common)), source: submission.source } }
  const evidence = { ...row, _id: id(7), evidenceObjectId: 'post-lock:' + submissionId, title: submission.evidence.title,
    extractedFact: submission.evidence.statement, acceptanceState: 'POST_LOCK_PENDING',
    postLockAssociation: { ...JSON.parse(JSON.stringify(common)), evidence: submission.evidence, reason: submission.reason } }
  const event = buildPostLockHumanAuditEvent({ operation: 'intake', actorUserId: actor, material: {
    contractVersion: POST_LOCK_ASSOCIATION_VERSION_V2, recordVersion: 'v2',
    item: { evidenceId: intakeEvidenceId, contentHash: source.contentHash, binding },
    factsHash, licenceMappingReference, itemLocatorHash: generateChecksum(submission.source.locator), submissionId, requestDigest,
    submittedBy: actor, submittedAt: at, sourceRowId: source._id, evidenceRowId: evidence._id,
  } })
  const audit = new AuditLog({ ...event, _id: id(8), signatureVersion: 3 })
  audit.generateSignature()
  return { source, evidence, audit, submissionId, requestDigest, factsHash }
}

test('versioned request parsing accepts references but keeps the exported v1 contract and ID domain strict', () => {
  const payload = item()
  expect(parsePostLockSubmission(payload)).toEqual(payload)
  expect(postLockSubmissionSchema.safeParse(payload).success).toBe(false)
  const legacy = { ...payload, contractVersion: POST_LOCK_SUBMISSION_VERSION }
  delete legacy.intakeEvidenceId
  delete legacy.intakeFactsV2
  expect(postLockSubmissionSchema.safeParse(legacy).success).toBe(true)
  expect(postLockSubmissionId(legacy)).not.toBe(postLockSubmissionId(payload))
  expect(() => parsePostLockSubmission({ ...payload, intakeFactsV2: {
    ...payload.intakeFactsV2, evidenceTypeKey: 'MANUAL_DOCUMENT',
  } })).toThrow()
})

test('reads two immutable v2 pending rows and verifies the exact human audit receipt', () => {
  const rows = makeRows()
  expect(validPostLockRow(rows.source, 'source')).toBe(true)
  expect(validPostLockRow(rows.evidence, 'evidence')).toBe(true)
  const pair = parsePostLockOriginalPair(rows)
  expect(verifyPostLockOriginalReceipt({ ...rows, pair })).toMatchObject({
    contractVersion: POST_LOCK_SUBMISSION_VERSION_V2, intakeEvidenceId: 'external-test-evidence',
    factsHash: rows.factsHash, requestDigest: rows.requestDigest, outsideFrozenMembership: true,
    receipt: { verified: true },
  })
})

test.each([
  ['mixed association versions', rows => { rows.source.postLockAssociation.contractVersion = 'post-lock-evidence-association.v1' }],
  ['different facts digest on one row', rows => { rows.source.postLockAssociation.factsHash = '2'.repeat(64) }],
  ['changed client receipt reference on both rows', rows => {
    for (const row of [rows.source, rows.evidence]) row.postLockAssociation.intakeFactsV2.evidenceTypeKey.recordId = id(99)
  }],
])('rejects %s before audit readback', (_, change) => {
  const rows = makeRows()
  change(rows)
  expect(() => parsePostLockOriginalPair(rows)).toThrow()
})

test.each([
  ['facts digest changed', diff => { diff.factsHash = '2'.repeat(64) }],
  ['locator digest changed', diff => { diff.itemLocatorHash = '2'.repeat(64) }],
  ['row identity changed', diff => { diff.evidenceRowId = id(99) }],
])('rejects an otherwise signed receipt with %s', (_, change) => {
  const rows = makeRows(), pair = parsePostLockOriginalPair(rows)
  change(rows.audit.diff)
  rows.audit.generateSignature()
  expect(rows.audit.verifySignature()).toBe(true)
  expect(() => verifyPostLockOriginalReceipt({ ...rows, pair })).toThrow()
})
