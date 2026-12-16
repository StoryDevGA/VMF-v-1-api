import AuditLog from '../models/AuditLog.js'
import { generateChecksum } from '../services/governanceAudit/checksumService.js'
import { POST_LOCK_INTAKE_FACTS_VERSION, resolvePostLockIntakeFacts } from '../services/postLockIntakeFactsContract.js'
import { createPostLockSignedIntakeReaders, POST_LOCK_FACT_RECEIPT_VERSION,
  POST_LOCK_LICENCE_MAPPING_RECORD_VERSION } from '../services/postLockSignedIntakeReaders.js'
import { POST_LOCK_INTAKE_CONTINUITY_VERSION, POST_LOCK_IMPACT_CONTINUITY_VERSION,
  verifyPostLockIntakeContinuity } from '../services/postLockIntakeContinuityContract.js'
import { createHash } from 'node:crypto'
import KnowledgePackActivation from '../models/KnowledgePackActivation.js'
import KnowledgePackVersion from '../models/KnowledgePackVersion.js'
import { buildCanonicalJson } from '../services/governanceAudit/checksumService.js'
import { fillPostLockPolicyReadinessBudget, makePostLockDiscoveryPolicyV2Fixture } from './fixtures/postLockDiscoveryPolicyV2.js'
import { afterAll, beforeAll, describe, expect, test } from '@jest/globals'
import mongoose from 'mongoose'
import { MongoMemoryReplSet } from 'mongodb-memory-server'
import FrameworkPackage from '../models/FrameworkPackage.js'
import { inspectDiscoveryPolicy, discoveryPolicySnapshot, inspectInstalledDiscoveryPolicy, captureInstalledDiscoveryPolicy } from '../services/discoveryPolicyContract.js'

let replica, connection, Package
beforeAll(async () => {
  replica = await MongoMemoryReplSet.create({ replSet: { count: 1, name: 'ss038_isolated' } })
  const uri = replica.getUri('ss038_policy_test')
  if (!/^mongodb:\/\/127\.0\.0\.1:\d+\/ss038_policy_test\?/.test(uri)) throw new Error('Only an isolated loopback database is permitted.')
  await mongoose.connect(uri)
  connection = mongoose.connection
  Package = FrameworkPackage
  await Package.init()
  await AuditLog.init()
}, 60000)
afterAll(async () => {
  if (connection) await connection.close()
  if (replica) await replica.stop()
})
const policy = (key) => ({ contractVersion: 'framework-package-discovery-policy-v1', policyKey: `${key}-policy`, policyVersion: '1.0.0', evidencePolicy: { ownerMappings: [{ mappingKey: 'synthetic', vmfCapabilityRef: 'unverified', ownerRuntime: 'unverified', resultType: 'unverified' }] } })
const fixture = (key) => ({ frameworkKey: key, frameworkName: key, version: '1.0.0', packageKey: `${key.toLowerCase()}-ss038`, status: 'DRAFT', createdBy: new mongoose.Types.ObjectId(), updatedBy: new mongoose.Types.ObjectId(), discoveryPolicy: policy(key) })

describe('isolated Discovery Policy persistence', () => {
  test.each(['VMF', 'WEBSITE'])('roundtrips %s draft configuration without activating provisional semantics', async (key) => {
    const source = await Package.create(fixture(key))
    const read = await Package.findById(source._id).lean()
    expect(read.discoveryPolicy).toEqual(policy(key))
    expect(inspectDiscoveryPolicy(read.discoveryPolicy).status).toBe('UNRESOLVED')
    source.discoveryPolicy = { ...source.discoveryPolicy, label: 'Saved draft' }
    await source.save()
    expect((await Package.findById(source._id).lean()).discoveryPolicy.label).toBe('Saved draft')
    source.status = 'VALIDATED'
    await expect(source.save()).rejects.toThrow(/governing method source/)
    expect((await Package.findById(source._id).lean()).status).toBe('DRAFT')
  })
  test('isolated transaction abort preserves policy bytes and checksum', async () => {
    const source = await Package.create({ ...fixture('TX'), dependencyLock: { snapshotId: 'synthetic', status: 'PASS', packageKey: 'tx-ss038', packageVersion: '1.0.0', ...discoveryPolicySnapshot(policy('TX')) } })
    const before = await Package.findById(source._id).lean()
    const session = await connection.startSession()
    try {
      await expect(session.withTransaction(async () => {
        const candidate = await Package.findById(source._id).session(session)
        candidate.discoveryPolicy = { ...candidate.discoveryPolicy, label: 'Aborted' }
        await candidate.save({ session })
        throw new Error('Synthetic transaction failure')
      })).rejects.toThrow('Synthetic transaction failure')
    } finally { await session.endSession() }
    const after = await Package.findById(source._id).lean()
    expect(after.discoveryPolicy).toEqual(before.discoveryPolicy)
    expect(after.dependencyLock.discoveryPolicyHash).toBe(before.dependencyLock.discoveryPolicyHash)
  })
})

describe('isolated v2 post-lock draft and dependency snapshot', () => {
  test.each(['VMF', 'WEBSITE'])('reads %s exactly and blocks activation with unresolved rules', async framework => {
    const data = { ...fixture(framework), version: '2.0.0' }
    data.packageKey = `ss050-test-only-${framework.toLowerCase()}`
    data.discoveryPolicy = makePostLockDiscoveryPolicyV2Fixture()
    data.discoveryPolicy.postLockDiscoveryPolicy.effectiveScope.frameworkKeys = [framework]
    data.discoveryPolicy.postLockDiscoveryPolicy.effectiveScope.packageKeys = [data.packageKey]
    data.discoveryPolicy.postLockDiscoveryPolicy.effectiveScope.packageVersions = [data.version]
    const configured = data.discoveryPolicy
    const snapshot = discoveryPolicySnapshot(configured)
    const unresolved = inspectDiscoveryPolicy(configured)
    expect(unresolved.status).toBe('UNRESOLVED')
    expect(unresolved.unresolvedReferences).toHaveLength(3)
    expect(unresolved.unresolvedReferences[0]).toMatchObject({
      path: 'discoveryPolicy.postLockDiscoveryPolicy.references.0', reason: 'POST_LOCK_POLICY_UNRESOLVED',
    })
    const candidate = await Package.create({
      ...data,
      dependencyLock: {
        snapshotId: `ss050-test-only-${framework}`, status: 'FAIL',
        packageKey: data.packageKey, packageVersion: data.version, ...snapshot,
      },
    })
    const before = await Package.findById(candidate._id).lean()
    expect(before.discoveryPolicy).toEqual(configured)
    expect(before.dependencyLock.discoveryPolicy).toEqual(configured)
    expect(before.dependencyLock.discoveryPolicyHash).toBe(unresolved.policyHash)
    expect(before.dependencyLock.discoveryPolicyBindings).toBeUndefined()

    candidate.status = 'ACTIVE'
    await expect(candidate.save()).rejects.toThrow(/installed governing catalogue/)
    const after = await Package.findById(candidate._id).lean()
    expect(after.status).toBe('DRAFT')
    expect(after.dependencyLock).toEqual(before.dependencyLock)
  })
})

test.each(['VMF', 'WEBSITE'])('fences and reads back an installed test-only %s catalogue on the model lifecycle', async frameworkKey => {
  const packageKey = `ss050-installed-test-${frameworkKey.toLowerCase()}`
  const version = '3.0.0'
  const policy = makePostLockDiscoveryPolicyV2Fixture()
  Object.assign(policy.postLockDiscoveryPolicy.effectiveScope, {
    frameworkKeys: [frameworkKey], packageKeys: [packageKey], packageVersions: [version],
  })
  fillPostLockPolicyReadinessBudget(policy)
  const content = buildCanonicalJson(policy)
  const contentHash = `sha256:${createHash('sha256').update(content).digest('hex')}`
  const activationId = `${packageKey}-activation`
  const versionId = `${packageKey}-catalogue-version`
  const scopeKey = `PACKAGE:${frameworkKey}:${packageKey.toUpperCase()}:${version}`
  const identity = { versionId, contentHash, scopeType: 'PACKAGE', scopeKey, packType: 'VALIDATION_EVIDENCE', packKey: packageKey }
  // Seed exact synthetic installed rows. This setup is not a Knowledge Pack import or activation witness.
  await KnowledgePackVersion.collection.insertOne({ ...identity, status: 'VALIDATED', reviewStatus: 'APPROVED', content })
  await KnowledgePackActivation.collection.insertOne({
    ...identity, activationId, status: 'ACTIVE', frameworkKey, packageKey, packageVersion: version,
  })

  const discoveryPolicy = { ...policy, cataloguePin: { activationId, versionId, contentHash } }
  const draft = await Package.create({ ...fixture(frameworkKey), packageKey, version, discoveryPolicy })
  const session = await connection.startSession()
  try {
    await session.withTransaction(async () => {
      const candidate = await Package.findById(draft._id).session(session)
      const report = await inspectInstalledDiscoveryPolicy(candidate, { session })
      expect(report.status).toBe('CONFIGURED_LOCAL')
      const capture = captureInstalledDiscoveryPolicy(candidate, report)
      candidate.dependencyLock = {
        snapshotId: `${packageKey}-lock`, status: 'PASS', packageKey, packageVersion: version,
        ...discoveryPolicySnapshot(discoveryPolicy), ...capture,
      }
      candidate.status = 'VALIDATED'
      await candidate.save({ session })
      candidate.status = 'ACTIVE'
      await candidate.save({ session })
    })
    const locked = await Package.findById(draft._id).lean()
    expect(locked).toMatchObject({
      status: 'ACTIVE', isLocked: true, dependencyLock: {
        ...discoveryPolicySnapshot(discoveryPolicy),
        discoveryPolicyBindings: {
          packageIdentity: { packageId: String(draft._id), frameworkKey, packageKey, packageVersion: version },
          references: expect.arrayContaining([
            expect.objectContaining({ binding: expect.objectContaining({ activationId, versionId, contentHash, scopeKey }) }),
          ]),
        },
      },
    })
    expect(locked.dependencyLock.discoveryPolicyBindings.references).toHaveLength(policy.postLockDiscoveryPolicy.references.length)
    expect(await KnowledgePackActivation.collection.findOne({ activationId })).toMatchObject({ __v: 2 })
    expect(await KnowledgePackVersion.collection.findOne({ versionId })).toMatchObject({ __v: 2 })

    await KnowledgePackVersion.collection.updateOne({ versionId }, { $set: { reviewStatus: 'DRAFT' } })
    await expect(session.withTransaction(async () => {
      const candidate = await Package.findById(draft._id).session(session)
      candidate.frameworkName = 'Attempt after catalogue de-approval'
      await candidate.save({ session })
    })).rejects.toThrow(/installed governing catalogue/)
    expect(await Package.findById(draft._id).lean()).toEqual(locked)
  } finally {
    await session.endSession()
  }
})

const syntheticId = () => String(new mongoose.Types.ObjectId())
const continuityFixture = () => {
  const binding = {
    customerId: syntheticId(), tenantId: syntheticId(), runtimeInstanceId: syntheticId(),
    runtimeInstanceKey: 'test-only-signed-predecessor', revisionNumber: 1,
    basisStateVersion: 'rsv2:11111111-1111-4111-8111-111111111111',
    evidenceSnapshotId: 'evidence_snapshot_22222222-2222-4222-8222-222222222222', membershipHash: 'b'.repeat(64),
    lockSnapshotId: 'test-lock', lockSnapshotHash: 'c'.repeat(64), packageId: syntheticId(), packageVersion: '1.0.0',
    dependencySnapshotId: 'test-dep', dependencySnapshotHash: 'd'.repeat(64), policyHash: 'e'.repeat(64),
  }
  const item = { evidenceId: 'test-only-item', contentHash: 'sha256:' + 'a'.repeat(64), binding }
  const { customerId, tenantId, runtimeInstanceId, runtimeInstanceKey } = binding
  const sharedScope = { customerId, tenantId }
  const runtimeScope = { ...sharedScope, runtimeInstanceId, runtimeInstanceKey }
  const itemLocatorHash = generateChecksum({ passage: 'synthetic test-only passage' })
  const target = { ...sharedScope, predecessorRuntimeId: runtimeInstanceId, runtimeInstanceId: syntheticId(),
    revisionNumber: 2, stateVersion: 'rsv2:22222222-2222-4222-8222-222222222222' }
  const policy = makePostLockDiscoveryPolicyV2Fixture().postLockDiscoveryPolicy
  policy.allowedAcquisitionModes = ['UPLOAD']
  return { item, binding, sharedScope, runtimeScope, itemLocatorHash, target, policy, actor: syntheticId() }
}
const factValues = {
  evidenceTypeKey: ['EVIDENCE_PRODUCTION', 'FIXTURE_EVIDENCE'],
  acquisitionModeKey: ['ACQUISITION_EVENT', 'UPLOAD'],
  regionKey: ['GOVERNED_REGION', { regionKey: 'GB', regionBasis: 'STORAGE' }],
  disclosureKey: ['DISCLOSURE_CLASSIFICATION', 'INTERNAL_TEST_ONLY'],
  governedLicenceKey: ['LICENCE_PROVENANCE', { issuerKey: 'TEST_ISSUER', licenceRef: 'TEST/EXACT-REF' }],
}
const makeReaders = ({ item, licenceMappingPin }, session) => createPostLockSignedIntakeReaders({
  item, session, licenceMappingPin, licenceMappingAuthority: 'TEST_LICENCE_GOVERNOR',
  authorityByPurpose: Object.fromEntries(Object.values(factValues).map(([purpose]) => [purpose, purpose])),
  continuityAuthorities: { intake: 'TEST_INTAKE_SIGNER', impact: 'TEST_IMPACT_SIGNER' },
})
const resolveFresh = (context, session) => resolvePostLockIntakeFacts({
  references: context.references, item: context.item, policy: context.policy, regionBasis: 'STORAGE',
  ...makeReaders(context, session),
})
const verifyChain = async (context, session) => verifyPostLockIntakeContinuity({
  verifiedFacts: await resolveFresh(context, session), itemLocatorHash: context.itemLocatorHash,
  intakeRef: context.intakeRef, readVerifiedContinuityReceipt: makeReaders(context, session).readVerifiedContinuityReceipt,
  admission: { impactRef: context.impactRef, allowedDispositions: context.policy.allowedDispositions,
    resolvedSuccessor: context.target, expectedSuccessor: { ...context.target } },
})

// Test-only issuance. No application route or production attestation issuer is represented here.
const storeSyntheticContinuity = async (session, context, ids) => {
  const { item, binding, sharedScope, runtimeScope, itemLocatorHash, actor } = context
  const write = async ({ action, signer, diff, licence = false }) => {
    const row = await AuditLog.createLog({
      actorUserId: actor, action, systemEventType: action, isSystemEvent: true, actorType: 'SERVICE',
      systemActor: signer, signatureVersion: 3, resourceType: licence ? 'FrameworkPackage' : 'RuntimeInstance',
      resourceId: licence ? binding.packageId : binding.runtimeInstanceId, scope: licence ? sharedScope : runtimeScope, diff,
    }, { session })
    ids.push(row._id)
    return { recordId: String(row._id), recordVersion: diff.recordVersion, recordHash: generateChecksum(diff) }
  }
  context.references = { contractVersion: POST_LOCK_INTAKE_FACTS_VERSION }
  for (const [field, [purpose, value]] of Object.entries(factValues)) {
    context.references[field] = await write({
      action: 'POST_LOCK_INTAKE_FACT_ATTESTED', signer: purpose,
      diff: { contractVersion: POST_LOCK_FACT_RECEIPT_VERSION, recordVersion: 'test-v2', item, purpose, value },
    })
  }
  const { packageId, packageVersion, dependencySnapshotId, dependencySnapshotHash, policyHash } = binding
  const map = { version: 'synthetic-map-v2', entries: [
    { issuerKey: 'TEST_ISSUER', licenceRef: 'TEST/EXACT-REF', governedLicenceKey: 'FIXTURE_INTERNAL' },
  ] }
  context.licenceMappingPin = await write({
    action: 'POST_LOCK_LICENCE_MAPPING_ATTESTED', signer: 'TEST_LICENCE_GOVERNOR', licence: true,
    diff: { contractVersion: POST_LOCK_LICENCE_MAPPING_RECORD_VERSION, recordVersion: 'test-v2',
      packageBinding: { packageId, packageVersion, dependencySnapshotId, dependencySnapshotHash, policyHash },
      mapping: { ...map, hash: generateChecksum(map) } },
  })
  const verified = await resolveFresh(context, session)
  expect(verified.status).toBe('VERIFIED')
  const common = { recordVersion: 'test-v2', item, itemLocatorHash, factsHash: verified.factsHash }
  context.intakeRef = await write({ action: 'POST_LOCK_INTAKE_CONTINUITY_ATTESTED', signer: 'TEST_INTAKE_SIGNER',
    diff: { contractVersion: POST_LOCK_INTAKE_CONTINUITY_VERSION, ...common, submittedBy: actor } })
  context.impactRef = await write({ action: 'POST_LOCK_IMPACT_CONTINUITY_ATTESTED', signer: 'TEST_IMPACT_SIGNER',
    diff: { contractVersion: POST_LOCK_IMPACT_CONTINUITY_VERSION, ...common, intakeRef: context.intakeRef,
      disposition: 'SUCCESSOR_REVISION_REQUIRED', rationale: 'Synthetic distinct successor.', reviewedBy: actor } })
  return verified.factsHash
}

test('reads the exact committed signed chain and discards all eight rows on transaction abort', async () => {
  const context = continuityFixture()
  const committedIds = [], abortedIds = []
  const writer = await connection.startSession()
  try {
    const factsHash = await writer.withTransaction(async () => {
      const hash = await storeSyntheticContinuity(writer, context, committedIds)
      expect(await verifyChain(context, writer)).toMatchObject({ status: 'VERIFIED', proof: { factsHash: hash } })
      return hash
    })
    expect(committedIds).toHaveLength(8)
    const before = await AuditLog.collection.find({ _id: { $in: committedIds } }).sort({ _id: 1 }).toArray()
    expect(before).toHaveLength(8)
    expect(before.every(row => row.signatureVersion === 3 && AuditLog.hydrate(row).verifySignature())).toBe(true)

    const reader = await connection.startSession()
    try {
      await reader.withTransaction(async () => expect(await verifyChain(context, reader)).toMatchObject({
        status: 'VERIFIED', proof: { intakeRef: context.intakeRef, impactRef: context.impactRef, factsHash, target: context.target },
      }))
    } finally { await reader.endSession() }

    const abort = new Error('Synthetic failure after all receipt writes')
    await expect(writer.withTransaction(async () => {
      const uncommitted = continuityFixture()
      await storeSyntheticContinuity(writer, uncommitted, abortedIds)
      expect(await verifyChain(uncommitted, writer)).toMatchObject({ status: 'VERIFIED' })
      throw abort
    })).rejects.toBe(abort)
    expect(abortedIds).toHaveLength(8)
    expect(await AuditLog.collection.countDocuments({ _id: { $in: abortedIds } })).toBe(0)
    expect(await AuditLog.collection.find({ _id: { $in: committedIds } }).sort({ _id: 1 }).toArray()).toEqual(before)
  } finally { await writer.endSession() }
})
