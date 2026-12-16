import { expect, jest, test } from '@jest/globals'
import mongoose from 'mongoose'
import AuditLog from '../models/AuditLog.js'
import { generateChecksum } from '../services/governanceAudit/checksumService.js'
import { createPostLockSignedIntakeReaders, POST_LOCK_FACT_RECEIPT_VERSION,
  POST_LOCK_LICENCE_MAPPING_RECORD_VERSION } from '../services/postLockSignedIntakeReaders.js'
import { POST_LOCK_INTAKE_FACTS_VERSION, resolvePostLockIntakeFacts } from '../services/postLockIntakeFactsContract.js'
import { makePostLockDiscoveryPolicyV2Fixture } from './fixtures/postLockDiscoveryPolicyV2.js'

const id = n => String(n).padStart(24, '0')
const objectId = value => new mongoose.Types.ObjectId(value)
const item = {
  evidenceId: 'signed-fixture-item', contentHash: 'sha256:' + 'a'.repeat(64),
  binding: {
    customerId: id(1), tenantId: id(2), runtimeInstanceId: id(3), runtimeInstanceKey: 'test-only-runtime',
    revisionNumber: 1, basisStateVersion: 'rsv2:11111111-1111-4111-8111-111111111111',
    evidenceSnapshotId: 'evidence_snapshot_22222222-2222-4222-8222-222222222222', membershipHash: 'b'.repeat(64),
    lockSnapshotId: 'test-lock', lockSnapshotHash: 'c'.repeat(64), packageId: id(4), packageVersion: '1.0.0',
    dependencySnapshotId: 'test-dep', dependencySnapshotHash: 'd'.repeat(64), policyHash: 'e'.repeat(64),
  },
}
const selectedScope = { customerId: objectId(id(1)), tenantId: objectId(id(2)) }
const runtimeScope = { ...selectedScope, runtimeInstanceId: objectId(id(3)), runtimeInstanceKey: 'test-only-runtime' }

const signed = ({ number = 11, purpose = 'EVIDENCE_PRODUCTION', value = 'FIXTURE_EVIDENCE',
  signer = purpose, scope = runtimeScope, mapping, packageBinding, version = 3 } = {}) => {
  const action = mapping ? 'POST_LOCK_LICENCE_MAPPING_ATTESTED' : 'POST_LOCK_INTAKE_FACT_ATTESTED'
  const diff = { contractVersion: mapping ? POST_LOCK_LICENCE_MAPPING_RECORD_VERSION : POST_LOCK_FACT_RECEIPT_VERSION,
    recordVersion: 'test-v2', ...(mapping ? { mapping, packageBinding } : { purpose, value, item }) }
  const log = new AuditLog({
    _id: objectId(id(number)), action, systemEventType: action, actorType: 'SERVICE', actorUserId: objectId(id(9)),
    systemActor: signer, isSystemEvent: true, signatureVersion: version, scope,
    resourceId: objectId(mapping ? id(4) : id(3)), resourceType: mapping ? 'FrameworkPackage' : 'RuntimeInstance', diff,
  })
  log.generateSignature()
  return log.toObject({ transform: false })
}

const ref = row => ({ recordId: String(row._id), recordVersion: row.diff.recordVersion, recordHash: generateChecksum(row.diff) })
const licenceWitness = ({ packageBinding = item.binding, signer = 'LICENCE_GOVERNOR' } = {}) => {
  const { packageId, packageVersion, dependencySnapshotId, dependencySnapshotHash, policyHash } = packageBinding
  const body = { version: 'test-map-v2', entries: [
    { issuerKey: 'TEST_ISSUER', licenceRef: 'TEST/REPORT-A', governedLicenceKey: 'FIXTURE_INTERNAL' },
  ] }
  return signed({ number: 16, scope: selectedScope, signer, mapping: { ...body, hash: generateChecksum(body) },
    packageBinding: { packageId, packageVersion, dependencySnapshotId, dependencySnapshotHash, policyHash } })
}
const fixture = (rows, pin) => {
  const auditCollection = { findOne: jest.fn(async query => rows.find(row => String(row._id) === String(query._id)) || null) }
  const readBudget = Object.assign(() => ({ maxTimeMS: 500 }), { check: jest.fn() })
  const session = { synthetic: true }
  const readers = createPostLockSignedIntakeReaders({
    item, auditCollection, readBudget, session, licenceMappingPin: pin, licenceMappingAuthority: 'LICENCE_GOVERNOR',
    authorityByPurpose: Object.fromEntries(['EVIDENCE_PRODUCTION', 'ACQUISITION_EVENT', 'GOVERNED_REGION',
      'DISCLOSURE_CLASSIFICATION', 'LICENCE_PROVENANCE'].map(key => [key, key])),
  })
  return { ...readers, auditCollection, readBudget, session }
}

test('reads five exact signed records and the server-pinned governed mapping', async () => {
  const facts = {
    evidenceTypeKey: signed(),
    acquisitionModeKey: signed({ number: 12, purpose: 'ACQUISITION_EVENT', value: 'UPLOAD' }),
    regionKey: signed({ number: 13, purpose: 'GOVERNED_REGION', value: { regionKey: 'GB', regionBasis: 'STORAGE' } }),
    disclosureKey: signed({ number: 14, purpose: 'DISCLOSURE_CLASSIFICATION', value: 'INTERNAL_TEST_ONLY' }),
    governedLicenceKey: signed({ number: 15, purpose: 'LICENCE_PROVENANCE',
      value: { issuerKey: 'TEST_ISSUER', licenceRef: 'TEST/REPORT-A' } }),
  }
  const licence = licenceWitness()
  const readers = fixture([...Object.values(facts), licence], ref(licence))
  const references = { contractVersion: POST_LOCK_INTAKE_FACTS_VERSION,
    ...Object.fromEntries(Object.entries(facts).map(([key, row]) => [key, ref(row)])) }
  const policy = makePostLockDiscoveryPolicyV2Fixture().postLockDiscoveryPolicy
  policy.allowedAcquisitionModes = ['UPLOAD']
  const result = await resolvePostLockIntakeFacts({ references, item, policy, regionBasis: 'STORAGE', ...readers })
  expect(result).toMatchObject({ status: 'VERIFIED', blockers: [], facts: {
    acquisitionModeKey: { value: 'UPLOAD' },
    governedLicenceKey: { value: 'FIXTURE_INTERNAL', issuerKey: 'TEST_ISSUER', licenceRef: 'TEST/REPORT-A',
      mappingVersion: 'test-map-v2' },
  } })
  expect(result.factsHash).toMatch(/^[a-f0-9]{64}$/)
  expect(readers.auditCollection.findOne).toHaveBeenCalledTimes(6)
  expect(readers.auditCollection.findOne).toHaveBeenCalledWith(expect.objectContaining({
    _id: objectId(id(11)), resourceId: objectId(id(3)), 'scope.customerId': objectId(id(1)),
    'scope.tenantId': objectId(id(2)), 'scope.runtimeInstanceKey': 'test-only-runtime', signatureVersion: 3,
  }), { session: readers.session, maxTimeMS: 500 })
})

test.each([
  ['revoked signer', () => signed({ signer: 'ANOTHER_SERVICE' })],
  ['foreign tenant', () => signed({ scope: { ...runtimeScope, tenantId: objectId(id(99)) } })],
  ['old signature version', () => signed({ version: 2 })],
  ['tampered value with recomputed reference', () => {
    const row = signed()
    row.diff.value = 'INJECTED_VALUE'
    return row
  }],
  ['tampered system event', () => ({ ...signed(), isSystemEvent: false })],
])('rejects %s even when the fixture store returns the document', async (_, makeRow) => {
  const row = makeRow()
  expect(await fixture([row]).readVerifiedReceipt(ref(row))).toEqual([])
})

test('rejects a signed mapping for a different policy or an unapproved issuer', async () => {
  for (const row of [
    licenceWitness({ packageBinding: { ...item.binding, policyHash: '0'.repeat(64) } }),
    licenceWitness({ signer: 'OTHER_SERVICE' }),
  ]) await expect(fixture([row], ref(row)).readVerifiedLicenceMapping()).resolves.toBeNull()
})

test('does not read an unpinned mapping and propagates storage failures for valid references', async () => {
  const row = signed()
  const readers = fixture([row])
  expect(await readers.readVerifiedLicenceMapping()).toBeNull()
  expect(readers.auditCollection.findOne).not.toHaveBeenCalled()
  const failure = new Error('synthetic audit dependency unavailable')
  readers.auditCollection.findOne.mockRejectedValueOnce(failure)
  await expect(readers.readVerifiedReceipt(ref(row))).rejects.toBe(failure)
})
