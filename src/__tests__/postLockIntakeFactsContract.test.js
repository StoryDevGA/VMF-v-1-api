import { expect, jest, test } from '@jest/globals'
import { generateChecksum } from '../services/governanceAudit/checksumService.js'
import { POST_LOCK_INTAKE_FACTS_VERSION, resolvePostLockIntakeFacts } from '../services/postLockIntakeFactsContract.js'
import { makePostLockDiscoveryPolicyV2Fixture } from './fixtures/postLockDiscoveryPolicyV2.js'

const fixture = () => {
  const item = {
    evidenceId: 'test-only-item', contentHash: 'sha256:' + 'a'.repeat(64),
    binding: {
      customerId: '000000000000000000000001', tenantId: '000000000000000000000002',
      runtimeInstanceId: '000000000000000000000003', runtimeInstanceKey: 'test-only-runtime', revisionNumber: 1,
      basisStateVersion: 'rsv2:11111111-1111-4111-8111-111111111111',
      evidenceSnapshotId: 'evidence_snapshot_22222222-2222-4222-8222-222222222222', membershipHash: 'b'.repeat(64),
      lockSnapshotId: 'test-only-lock', lockSnapshotHash: 'c'.repeat(64), packageId: '000000000000000000000004',
      packageVersion: '1.0.0', dependencySnapshotId: 'test-only-dependency', dependencySnapshotHash: 'd'.repeat(64),
      policyHash: 'e'.repeat(64),
    },
  }
  const recordInputs = {
    evidenceTypeKey: ['EVIDENCE_PRODUCTION', 'FIXTURE_EVIDENCE'],
    acquisitionModeKey: ['ACQUISITION_EVENT', 'UPLOAD'],
    regionKey: ['GOVERNED_REGION', { regionKey: 'GB', regionBasis: 'STORAGE' }],
    disclosureKey: ['DISCLOSURE_CLASSIFICATION', 'INTERNAL_TEST_ONLY'],
    governedLicenceKey: ['LICENCE_PROVENANCE', { issuerKey: 'TEST_ISSUER', licenceRef: 'Test/Report-1' }],
  }
  const references = { contractVersion: POST_LOCK_INTAKE_FACTS_VERSION }
  const records = {}
  for (const [field, [purpose, value]] of Object.entries(recordInputs)) {
    const reference = { recordId: field, recordVersion: 'test-v1', recordHash: generateChecksum({ purpose, value, item }) }
    references[field] = reference
    records[field] = [{ reference, purpose, value, item: structuredClone(item) }]
  }
  const policy = makePostLockDiscoveryPolicyV2Fixture().postLockDiscoveryPolicy
  policy.allowedAcquisitionModes = ['UPLOAD']
  const mapping = { version: 'test-map-v1',
    entries: [{ issuerKey: 'TEST_ISSUER', licenceRef: 'Test/Report-1', governedLicenceKey: 'FIXTURE_INTERNAL' }] }
  const readVerifiedReceipt = jest.fn(async ref => records[ref.recordId] || [])
  const reference = { recordId: '0'.repeat(24), recordVersion: 'test-v1', recordHash: 'a'.repeat(64) }
  const readVerifiedLicenceMapping = jest.fn(async () => ({ ...mapping, hash: generateChecksum(mapping), reference }))
  return { records, mapping, args: { references, item, policy, regionBasis: 'STORAGE', readVerifiedReceipt, readVerifiedLicenceMapping } }
}

test('binds verified facts and the exact licence mapping to the item and frozen basis', async () => {
  const { args } = fixture()
  const result = await resolvePostLockIntakeFacts(args)
  expect(result).toMatchObject({ status: 'VERIFIED', blockers: [], item: args.item, facts: {
    acquisitionModeKey: { value: 'UPLOAD' }, regionKey: { value: 'GB', regionBasis: 'STORAGE' },
    governedLicenceKey: { value: 'FIXTURE_INTERNAL', licenceRef: 'Test/Report-1', issuerKey: 'TEST_ISSUER',
      mappingVersion: 'test-map-v1' },
  } })
  const { status, blockers, factsHash, ...material } = result
  expect(factsHash).toBe(generateChecksum(material))
  expect(args.readVerifiedLicenceMapping).toHaveBeenCalledWith({ issuerKey: 'TEST_ISSUER', licenceRef: 'Test/Report-1' })
})

test('rejects client-supplied values in place of signed references', async () => {
  const { args } = fixture()
  args.references.evidenceTypeKey = 'FIXTURE_EVIDENCE'
  await expect(resolvePostLockIntakeFacts(args)).rejects.toThrow()
  expect(args.readVerifiedReceipt).not.toHaveBeenCalled()
})

test.each([
  ['wrong tenant', record => { record.item.binding.tenantId = '000000000000000000000009' }],
  ['wrong revision', record => { record.item.binding.revisionNumber = 2 }],
  ['wrong frozen basis', record => { record.item.binding.lockSnapshotHash = '9'.repeat(64) }],
  ['wrong content', record => { record.item.contentHash = 'sha256:' + '9'.repeat(64) }],
  ['wrong purpose', record => { record.purpose = 'ACQUISITION_EVENT' }],
  ['different record version', record => { record.reference = { ...record.reference, recordVersion: 'test-v2' } }],
])('blocks a valid-looking fact for %s', async (_, mutate) => {
  const { args, records } = fixture()
  mutate(records.evidenceTypeKey[0])
  expect(await resolvePostLockIntakeFacts(args)).toMatchObject({ status: 'BLOCKED', factsHash: null,
    blockers: [{ field: 'evidenceTypeKey', reason: 'FACT_SOURCE_MISMATCH' }] })
})

test('distinguishes unknown from a verified inapplicable restriction', async () => {
  const { args } = fixture()
  delete args.references.disclosureKey
  expect(await resolvePostLockIntakeFacts(args)).toMatchObject({ status: 'BLOCKED',
    blockers: [{ field: 'disclosureKey', reason: 'FACT_NOT_RECORDED' }] })
  args.policy.restrictions.disclosure = { applicability: 'NOT_APPLICABLE' }
  expect(await resolvePostLockIntakeFacts(args)).toMatchObject({
    status: 'VERIFIED', facts: { disclosureKey: { status: 'NOT_APPLICABLE' } },
  })
})

test('does not infer website capture or interchange region categories', async () => {
  const { args } = fixture()
  args.policy.allowedAcquisitionModes = ['WEBSITE_CAPTURE']
  args.regionBasis = 'PROCESSING'
  expect(await resolvePostLockIntakeFacts(args)).toMatchObject({ status: 'BLOCKED', blockers: [
    { field: 'acquisitionModeKey', reason: 'FACT_NOT_PERMITTED' },
    { field: 'regionKey', reason: 'FACT_REGION_BASIS_UNVERIFIED' },
  ] })
})

test.each([
  ['LICENCE_MAPPING_NOT_RECORDED', map => { map.entries[0].licenceRef = 'test/report-1' }],
  ['LICENCE_MAPPING_NOT_RECORDED', map => { map.entries[0].issuerKey = 'ANOTHER_ISSUER' }],
  ['LICENCE_MAPPING_AMBIGUOUS', map => { map.entries.push({ ...map.entries[0] }) }],
  ['FACT_NOT_PERMITTED', map => { map.entries[0].governedLicenceKey = 'OTHER_LICENCE' }],
])('fails closed for licence result %s', async (reason, change) => {
  const { args, mapping } = fixture()
  change(mapping)
  expect(await resolvePostLockIntakeFacts(args)).toMatchObject({ status: 'BLOCKED', blockers: [{ field: 'governedLicenceKey', reason }] })
})

test('blocks duplicate receipt authorities and a tampered mapping digest', async () => {
  const { args, records, mapping } = fixture()
  records.evidenceTypeKey.push(records.evidenceTypeKey[0])
  args.readVerifiedLicenceMapping.mockResolvedValue({ ...mapping, hash: '0'.repeat(64) })
  expect(await resolvePostLockIntakeFacts(args)).toMatchObject({ status: 'BLOCKED', blockers: [
    { field: 'evidenceTypeKey', reason: 'FACT_SOURCE_AMBIGUOUS' },
    { field: 'governedLicenceKey', reason: 'LICENCE_MAPPING_UNVERIFIED' },
  ] })
})

test('preserves a receipt dependency error rather than manufacturing a missing fact', async () => {
  const { args } = fixture()
  const failure = new Error('receipt reader failed')
  args.readVerifiedReceipt.mockRejectedValueOnce(failure)
  await expect(resolvePostLockIntakeFacts(args)).rejects.toBe(failure)
})

test('identical licence mapping contents under another record produce a different facts digest', async () => {
  const { args } = fixture()
  const original = await resolvePostLockIntakeFacts(args)
  const mapping = await args.readVerifiedLicenceMapping()
  args.readVerifiedLicenceMapping.mockResolvedValue({
    ...mapping, reference: { ...mapping.reference, recordId: '1'.repeat(24) },
  })
  const replacement = await resolvePostLockIntakeFacts(args)
  expect(original.status).toBe('VERIFIED')
  expect(replacement.status).toBe('VERIFIED')
  expect(replacement.factsHash).not.toBe(original.factsHash)
})
