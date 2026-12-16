import { assertPostLockOperationalCapabilityEnvelope } from '../services/postLockEvidenceOperationalCapabilityContract.js'
import { assertPostLockV2ActionPrerequisite } from '../services/postLockPolicyActionAuthorityService.js'
import { createHash } from 'node:crypto'
import { expect, jest, test } from '@jest/globals'
import Activation from '../models/KnowledgePackActivation.js'
import Version from '../models/KnowledgePackVersion.js'
import { buildCanonicalJson } from '../services/governanceAudit/checksumService.js'
import { inspectInstalledDiscoveryPolicy, captureInstalledDiscoveryPolicy, discoveryPolicySnapshot } from '../services/discoveryPolicyContract.js'
import { buildPostLockPolicyReadiness } from '../services/postLockPolicyReadinessService.js'
import { fillPostLockPolicyReadinessBudget, makePostLockDiscoveryPolicyV2Fixture } from './fixtures/postLockDiscoveryPolicyV2.js'

const readAt = '2026-11-10T12:00:00.000Z'
const arrange = async ({ actionAuthorities = false, capacityBoundary = false } = {}) => {
  const policy = makePostLockDiscoveryPolicyV2Fixture()
  if (actionAuthorities) {
    const rules = policy.postLockDiscoveryPolicy
    rules.authorisedReviewerRoles = ['TEST_SUBMITTER', 'TEST_REVIEWER', 'TEST_ADMITTER']
    rules.actionAuthorities = {
      submission: { roleKeys: ['TEST_SUBMITTER'], permission: 'VMF_UPDATE' },
      impact: { roleKeys: ['TEST_REVIEWER'], permission: 'VMF_UPDATE', allowedDispositions: ['CORROBORATIVE'] },
      admission: { roleKeys: ['TEST_ADMITTER'], permission: 'VMF_UPDATE', allowedDispositions: ['SUCCESSOR_REVISION_REQUIRED'] },
    }
  }
  const scope = policy.postLockDiscoveryPolicy.effectiveScope
  const runtime = {
    customerId: '000000000000000000000001', tenantId: '000000000000000000000002',
    id: '000000000000000000000003', runtimeInstanceKey: 'ss050-ss056-contract-only-r1',
    revision: { revisionNumber: 1 }, stateVersion: 'rsv2:11111111-1111-4111-8111-111111111111',
    packageId: '000000000000000000000004', frameworkKey: scope.frameworkKeys[0],
    packageKey: scope.packageKeys[0], packageVersion: scope.packageVersions[0],
    runtimeType: 'VALUE_NARRATIVE', status: 'LOCKED', dependencyLockId: 'ss050-contract-only-dependency-1',
    evidence: { dependencySnapshotId: 'ss050-contract-only-dependency-1', dependencySnapshotHash: 'c'.repeat(64) },
  }
  if (capacityBoundary) fillPostLockPolicyReadinessBudget(policy)
  const content = buildCanonicalJson(policy)
  policy.cataloguePin = { activationId: 'test-act', versionId: 'test-ver',
    contentHash: `sha256:${createHash('sha256').update(content).digest('hex')}` }
  const query = row => ({
    select() { return this }, session() { return this }, setOptions() { return this }, lean: async () => row,
  })
  const activation = jest.spyOn(Activation, 'findOne').mockImplementation(() => query({ packKey: 'test-only', packType: 'VALIDATION_EVIDENCE' }))
  const version = jest.spyOn(Version, 'findOne').mockImplementation(() => query({ content }))
  const pack = { _id: runtime.packageId, frameworkKey: runtime.frameworkKey, packageKey: runtime.packageKey,
    version: runtime.packageVersion, status: 'ACTIVE', discoveryPolicy: policy }
  const installed = await inspectInstalledDiscoveryPolicy(pack)
  pack.dependencyLock = { status: 'PASS', snapshotId: runtime.dependencyLockId, snapshotHash: runtime.evidence.dependencySnapshotHash,
    ...discoveryPolicySnapshot(policy), ...captureInstalledDiscoveryPolicy(pack, installed) }
  const pointer = { snapshotId: 'evidence_snapshot_22222222-2222-4222-8222-222222222222',
    membershipHash: 'a'.repeat(64), lockSnapshotId: 'ss050-contract-only-lock-r1', lockSnapshotHash: 'b'.repeat(64) }
  const get = (overrides = {}) => buildPostLockPolicyReadiness({ runtime, pack, pointer, readAt,
    readBudget: Object.assign(() => ({ maxTimeMS: 2000 }), { check: jest.fn() }), ...overrides })
  return { get, pack, runtime, pointer, activation, version, query }
}

test('projects exact verified scope and binding without exposing catalogue coordinates', async () => {
  try {
    const { get, pack } = await arrange()
    const response = await get()
    expect(response).toMatchObject({
      contractVersion: 'framework-post-lock-readiness.v1', status: 'VALID', readAt, blockedBy: [],
      evaluatedScope: { runtimeInstanceId: '000000000000000000000003', revisionNumber: 1 },
      binding: { policyHash: pack.dependencyLock.discoveryPolicyHash, membershipHash: 'a'.repeat(64) },
      policyRef: { dependencySnapshotHash: 'c'.repeat(64), policyVersion: '1.0.0' },
    })
    expect(response.rules.references).toHaveLength(3)
    expect(JSON.stringify(response)).not.toMatch(/sourceRef|sourceVersion|test-act|test-ver/)
  } finally { jest.restoreAllMocks() }
})

test.each([
  ['POST_LOCK_POLICY_NOT_RECORDED', ({ pack }) => {
    delete pack.dependencyLock.discoveryPolicy
    delete pack.dependencyLock.discoveryPolicyHash
  }],
  ['POST_LOCK_POLICY_MISMATCH', ({ pack }) => { pack.dependencyLock.discoveryPolicyHash = '0'.repeat(64) }],
  ['POST_LOCK_POLICY_MISMATCH', ({ pack }) => { delete pack.dependencyLock.discoveryPolicy }],
  ['POST_LOCK_POLICY_UNRESOLVED', ({ pack }) => { pack.status = 'DRAFT' }],
  ['POST_LOCK_POLICY_UNRESOLVED', ({ pack }) => { pack.dependencyLock.status = 'FAIL' }],
  ['POST_LOCK_POLICY_INCOMPATIBLE', ({ pack, runtime }) => {
    pack.discoveryPolicy.postLockDiscoveryPolicy.enabled = false
    Object.assign(pack.dependencyLock, discoveryPolicySnapshot(pack.discoveryPolicy))
    runtime.runtimeType = 'DEAL_ANALYSIS'
  }],
  ['POST_LOCK_POLICY_UNRESOLVED', ({ pack, version, query }) => {
    const policy = pack.discoveryPolicy
    policy.postLockDiscoveryPolicy.references[0].implementationVersion = 'unregistered'
    const { cataloguePin, ...declaration } = policy
    const content = buildCanonicalJson(declaration)
    cataloguePin.contentHash = 'sha256:' + createHash('sha256').update(content).digest('hex')
    version.mockImplementation(() => query({ content }))
    Object.assign(pack.dependencyLock, discoveryPolicySnapshot(policy))
    expect(pack.dependencyLock.discoveryPolicyHash).toBeTruthy()
  }],
  ['POST_LOCK_POLICY_STALE', ({ pack }) => { pack.dependencyLock.snapshotId = 'different' }],
  ['POST_LOCK_POLICY_DISABLED', ({ pack }) => {
    pack.discoveryPolicy.postLockDiscoveryPolicy.enabled = false
    Object.assign(pack.dependencyLock, discoveryPolicySnapshot(pack.discoveryPolicy))
  }],
  ['POST_LOCK_POLICY_UNRESOLVED', ({ version, query }) => { version.mockImplementation(() => query(null)) }],
  ...[false, true].map(sameDeclaration => [
    sameDeclaration ? 'POST_LOCK_POLICY_DUPLICATE' : 'POST_LOCK_POLICY_MISMATCH',
    ({ pack }) => {
      const policy = pack.dependencyLock.discoveryPolicy
      policy.postLockDiscoveryPolicy.references.push(policy.postLockDiscoveryPolicy.references[0])
      pack.dependencyLock.discoveryPolicyHash = createHash('sha256').update(buildCanonicalJson(policy)).digest('hex')
      if (sameDeclaration) pack.discoveryPolicy = policy
    },
  ]),
  ['POST_LOCK_POLICY_MISMATCH', ({ pack, runtime }) => {
    runtime.runtimeType = 'DEAL_ANALYSIS'
    pack.dependencyLock.discoveryPolicyBindings = []
  }],
  ['POST_LOCK_POLICY_INCOMPATIBLE', ({ runtime, version, query }) => {
    runtime.runtimeType = 'DEAL_ANALYSIS'
    version.mockImplementation(() => query(null))
  }],
  ['POST_LOCK_POLICY_DISABLED', ({ pack, version, query }) => {
    pack.discoveryPolicy.postLockDiscoveryPolicy.enabled = false
    Object.assign(pack.dependencyLock, discoveryPolicySnapshot(pack.discoveryPolicy))
    version.mockImplementation(() => query(null))
  }],
  ['POST_LOCK_POLICY_INCOMPATIBLE', ({ runtime }) => { runtime.runtimeType = 'DEAL_ANALYSIS' }],
])('fails closed with %s', async (code, change) => {
  try {
    const input = await arrange()
    change(input)
    expect(await input.get()).toMatchObject({ status: 'BLOCKED', binding: null, policyRef: null, rules: null,
      blockedBy: [{ code, path: expect.any(String), message: expect.any(String), remedy: expect.any(String) }] })
  } finally { jest.restoreAllMocks() }
})

test('preserves a rejected catalogue lookup as an error for the mounted normalizer', async () => {
  try {
    const { get, version } = await arrange()
    const failure = new Error('test catalogue lookup rejected')
    version.mockImplementation(() => ({ select() { return this }, session() { return this },
      setOptions() { return this }, lean: async () => { throw failure } }))
    await expect(get()).rejects.toBe(failure)
  } finally { jest.restoreAllMocks() }
})

const actionCheck = ({ pack, runtime, query }, { operation = 'submission', disposition, tenantId = runtime.tenantId,
  role = 'TEST_SUBMITTER', roleActive = true } = {}) => {
  const UserModel = { findOne: jest.fn(() => query({
    memberships: [{ customerId: runtime.customerId, roles: ['CUSTOMER_ADMIN'] }],
    tenantMemberships: [{ customerId: runtime.customerId, tenantId, roles: [role] }],
  })) }
  const RoleModel = { findOne: jest.fn(() => query(roleActive ? { _id: 'active-role' } : null)) }
  const args = { pack, runtime, operation, disposition, actorUserId: '000000000000000000000005',
    session: { inTransaction: () => true } }
  return { UserModel, RoleModel, invoke: () => assertPostLockV2ActionPrerequisite(args, { UserModel, RoleModel }) }
}

test.each([
  ['submission', 'TEST_SUBMITTER', undefined],
  ['impact', 'TEST_REVIEWER', 'CORROBORATIVE'],
  ['admission', 'TEST_ADMITTER', 'SUCCESSOR_REVISION_REQUIRED'],
])('rechecks exact live %s role membership and keeps execution closed', async (operation, role, disposition) => {
  try {
    const input = await arrange({ actionAuthorities: true })
    const { invoke, UserModel, RoleModel } = actionCheck(input, { operation, role, disposition })
    await expect(invoke()).rejects.toMatchObject({ status: 409,
      details: { reason: 'POST_LOCK_ACTION_EXECUTION_UNAVAILABLE', operation } })
    expect(UserModel.findOne).toHaveBeenCalledWith({ _id: '000000000000000000000005', isActive: true })
    expect(RoleModel.findOne).toHaveBeenCalledWith({ key: { $in: [role] }, isActive: true,
      scope: { $in: ['TENANT', 'VMF'] }, permissions: 'VMF_UPDATE' })
  } finally { jest.restoreAllMocks() }
})

test.each([
  ['wrong tenant', { tenantId: '000000000000000000000099' }],
  ['revoked role', { roleActive: false }],
  ['review cannot admit', { operation: 'admission', role: 'TEST_REVIEWER', disposition: 'SUCCESSOR_REVISION_REQUIRED' }],
])('denies write authority for %s', async (_, options) => {
  try {
    const input = await arrange({ actionAuthorities: true })
    await expect(actionCheck(input, options).invoke()).rejects.toMatchObject({
      status: 403, details: { reason: 'POST_LOCK_ACTION_ROLE_REQUIRED' },
    })
  } finally { jest.restoreAllMocks() }
})

test('denies a missing action declaration, wrong disposition and a downgraded draft', async () => {
  try {
    const input = await arrange()
    await expect(actionCheck(input).invoke()).rejects.toMatchObject({
      status: 409, details: { reason: 'POST_LOCK_ACTION_POLICY_UNVERIFIED' },
    })
    const explicit = await arrange({ actionAuthorities: true })
    await expect(actionCheck(explicit, { operation: 'impact', role: 'TEST_REVIEWER',
      disposition: 'SUCCESSOR_REVISION_REQUIRED' }).invoke()).rejects.toMatchObject({
      status: 403, details: { reason: 'POST_LOCK_ACTION_DISPOSITION_FORBIDDEN' },
    })
    explicit.pack.discoveryPolicy = undefined
    await expect(actionCheck(explicit).invoke()).rejects.toMatchObject({
      status: 409, details: { reason: 'POST_LOCK_ACTION_POLICY_UNVERIFIED' },
    })
  } finally { jest.restoreAllMocks() }
})

test('a policy at its allocation fits with maximally escaped variable runtime metadata', async () => {
  try {
    const { get, pack, runtime, pointer } = await arrange({ capacityBoundary: true })
    runtime.runtimeInstanceKey = '\u0000'.repeat(160)
    runtime.revision.revisionNumber = Number.MAX_SAFE_INTEGER
    runtime.dependencyLockId = '\u0001'.repeat(240)
    runtime.evidence.dependencySnapshotId = runtime.dependencyLockId
    pack.dependencyLock.snapshotId = runtime.dependencyLockId
    pointer.lockSnapshotId = '\u0002'.repeat(240)

    const policyReadiness = await get()
    expect(policyReadiness.status).toBe('VALID')
    const envelope = {
      data: {
        contractVersion: 'post-lock-evidence-operational-capability.v2', readAt, currency: 'AS_READ',
        recording: {
          eligibility: 'BLOCKED', blockedBy: ['VMF_UPDATE_REQUIRED', 'POST_LOCK_POLICY_UNAVAILABLE'], binding: null,
          checks: { authority: 'VMF_UPDATE_REQUIRED', isolation: 'CLEAR', frozenBasis: 'VERIFIED',
            policy: 'UNAVAILABLE', storageIndexes: 'NOT_CHECKED' },
        },
        impact: { eligibility: 'ITEM_REQUIRED' }, admission: { eligibility: 'ITEM_REQUIRED' },
        execution: { mode: 'EXPLICIT_SUBMIT_REQUIRED', recheck: 'SERVER_RECHECKS_ON_SUBMIT',
          indexRead: 'OUTSIDE_TRANSACTION_NOT_ATOMIC', submissionMaterial: 'NOT_CHECKED' },
        policyReadiness,
      },
      meta: { requestId: '11111111-1111-4111-8111-111111111111', version: 'v1' },
    }
    expect(assertPostLockOperationalCapabilityEnvelope(envelope)).toBe(envelope)
  } finally { jest.restoreAllMocks() }
})
