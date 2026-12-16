import { createHash } from 'node:crypto'
import { expect, jest, test } from '@jest/globals'
import { makePostLockDiscoveryPolicyV2Fixture } from './fixtures/postLockDiscoveryPolicyV2.js'
import { buildCanonicalJson } from '../services/governanceAudit/checksumService.js'
import { readPostLockPolicyCatalogue, fencePostLockPolicyCatalogue } from '../services/postLockPolicyCatalogueService.js'

const arrange = (frameworkKey = 'VMF', editReferences = () => {}) => {
  const policy = makePostLockDiscoveryPolicyV2Fixture()
  const packageKey = `ss050-test-only-${frameworkKey.toLowerCase()}`
  const version = '2.0.0'
  Object.assign(policy.postLockDiscoveryPolicy.effectiveScope, {
    frameworkKeys: [frameworkKey], packageKeys: [packageKey], packageVersions: [version],
  })
  editReferences(policy.postLockDiscoveryPolicy.references)
  const content = buildCanonicalJson(policy)
  const contentHash = `sha256:${createHash('sha256').update(content).digest('hex')}`
  const cataloguePin = { activationId: 'test-activation', versionId: 'test-version', contentHash }
  const activation = { packType: 'VALIDATION_EVIDENCE', packKey: 'test-only-post-lock' }
  const query = document => ({ select() { return this }, session() { return this }, lean: async () => document })
  const Activation = { findOne: jest.fn(() => query(activation)), updateOne: jest.fn(async () => ({ matchedCount: 1 })) }
  const Version = { findOne: jest.fn(() => query({ content })), updateOne: jest.fn(async () => ({ matchedCount: 1 })) }
  const session = { inTransaction: () => true }
  return {
    packageRecord: { frameworkKey, packageKey, version, discoveryPolicy: { ...policy, cataloguePin } },
    cataloguePin, scopeKey: `PACKAGE:${frameworkKey}:${packageKey.toUpperCase()}:${version}`,
    dependencies: { Activation, Version, session }, query, content,
  }
}

test.each(['VMF', 'WEBSITE'])('verifies the exact %s catalogue and fences both approved rows', async framework => {
  const { packageRecord, cataloguePin, scopeKey, dependencies, content } = arrange(framework)
  const { Activation, Version, session } = dependencies
  const catalogue = await readPostLockPolicyCatalogue(packageRecord, dependencies)
  expect(catalogue.pin).toMatchObject({ ...cataloguePin, scopeKey })
  expect(Activation.findOne).toHaveBeenCalledWith(expect.objectContaining({
    status: 'ACTIVE', scopeType: 'PACKAGE', frameworkKey: framework, scopeKey,
    packageKey: packageRecord.packageKey, packageVersion: packageRecord.version, ...cataloguePin,
  }))
  expect(Version.findOne).toHaveBeenCalledWith(expect.objectContaining({
    scopeType: 'PACKAGE', scopeKey, reviewStatus: 'APPROVED', contentHash: cataloguePin.contentHash,
  }))
  await fencePostLockPolicyCatalogue(catalogue, dependencies)
  expect(Activation.updateOne).toHaveBeenCalledWith(catalogue.activationFilter, { $inc: { __v: 1 } }, { session, timestamps: false })
  expect(Version.updateOne).toHaveBeenCalledWith({ ...Version.findOne.mock.calls[0][0], content },
    { $inc: { __v: 1 } }, { session, timestamps: false })
})

test('blocks missing pins, wrong scope, missing approval and changed catalogue bytes', async () => {
  const { packageRecord, dependencies, query } = arrange()
  const unpinned = structuredClone(packageRecord)
  delete unpinned.discoveryPolicy.cataloguePin
  expect(await readPostLockPolicyCatalogue(unpinned, dependencies)).toBeNull()
  expect(await readPostLockPolicyCatalogue({ ...packageRecord, version: '9.0.0' }, dependencies)).toBeNull()
  expect(dependencies.Activation.findOne).not.toHaveBeenCalled()
  dependencies.Version.findOne.mockReturnValueOnce(query(null)).mockReturnValueOnce(query({ content: '{}' }))
  expect(await readPostLockPolicyCatalogue(packageRecord, dependencies)).toBeNull()
  expect(await readPostLockPolicyCatalogue(packageRecord, dependencies)).toBeNull()
})

test('blocks authored policy differing from installed declaration and rejects a concurrent fence mismatch', async () => {
  const { packageRecord, dependencies } = arrange()
  const changed = structuredClone(packageRecord)
  changed.discoveryPolicy.postLockDiscoveryPolicy.currentness.maxAgeDays = 10
  expect(await readPostLockPolicyCatalogue(changed, dependencies)).toBeNull()
  const catalogue = await readPostLockPolicyCatalogue(packageRecord, dependencies)
  dependencies.Version.updateOne.mockResolvedValueOnce({ matchedCount: 0 })
  await expect(fencePostLockPolicyCatalogue(catalogue, dependencies)).rejects.toMatchObject({
    code: 'DISCOVERY_POLICY_CAPTURED_BINDING_MISMATCH', status: 409,
  })
})

test('accepts reordered registered rules under their own exact approved content hash', async () => {
  const { packageRecord, dependencies } = arrange('WEBSITE', rows => rows.reverse())
  expect(await readPostLockPolicyCatalogue(packageRecord, dependencies)).toBeTruthy()
})

test.each([
  ['missing rule', rows => rows.pop()],
  ['duplicate rule', rows => { rows[1] = rows[0] }],
  ['extra rule', rows => rows.push({ ...rows[0], mappingKey: 'unknown' })],
  ...['mappingKey', 'implementationRef', 'implementationVersion', 'resultType', 'resultContractVersion',
    'ownerRuntime', 'sourceRef', 'sourceVersion'].map(field => [field, rows => { rows[1][field] = 'unregistered' }]),
])('rejects approved matching catalogue bytes with an unregistered %s', async (_, edit) => {
  const { packageRecord, dependencies } = arrange('VMF', edit)
  expect(await readPostLockPolicyCatalogue(packageRecord, dependencies)).toBeNull()
  expect(dependencies.Version.findOne).toHaveBeenCalled()
})
