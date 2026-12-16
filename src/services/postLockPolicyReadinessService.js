import { z } from 'zod'
import { generateChecksum } from './governanceAudit/checksumService.js'
import { assertInstalledDiscoveryPolicySnapshot, inspectDiscoveryPolicy } from './discoveryPolicyContract.js'
import { POST_LOCK_DISCOVERY_POLICY_VERSION, projectPostLockPolicyRules } from './postLockDiscoveryPolicyContract.js'
import { postLockBindingSchema } from './postLockEvidenceIntakeContract.js'
import { buildPostLockRecordingBinding } from './postLockEvidenceIntakeService.js'
import { postLockOperationalCapabilityError } from './postLockEvidenceOperationalCapabilityContract.js'

export const POST_LOCK_OPERATIONAL_CAPABILITY_V2 = 'post-lock-evidence-operational-capability.v2'
const scopeSchema = postLockBindingSchema.omit({
  evidenceSnapshotId: true, membershipHash: true, lockSnapshotId: true, lockSnapshotHash: true, policyHash: true,
}).extend({ frameworkKey: z.string().min(1).max(80), packageKey: z.string().min(1).max(140) })

export const buildPostLockPolicyReadiness = async ({ runtime, pack, pointer, readAt, session, readBudget }) => {
  const scope = scopeSchema.safeParse({
    customerId: runtime.customerId, tenantId: runtime.tenantId, runtimeInstanceId: runtime.id,
    runtimeInstanceKey: runtime.runtimeInstanceKey, revisionNumber: runtime.revision?.revisionNumber,
    basisStateVersion: runtime.stateVersion, packageId: String(runtime.packageId ?? ''),
    frameworkKey: runtime.frameworkKey, packageKey: runtime.packageKey, packageVersion: runtime.packageVersion,
    dependencySnapshotId: runtime.dependencyLockId || runtime.evidence?.dependencySnapshotId,
    dependencySnapshotHash: runtime.evidence?.dependencySnapshotHash,
  })
  if (!scope.success) throw Object.assign(new Error('The selected runtime has no complete policy binding.'), {
    status: 409, code: 'CONFLICT', details: { reason: 'POST_LOCK_BINDING_STALE' },
  })
  const evaluatedScope = scope.data
  const base = { contractVersion: 'framework-post-lock-readiness.v1', readAt, currency: 'AS_READ', evaluatedScope }
  const block = (code, path, message, remedy) => ({
    ...base, status: 'BLOCKED', binding: null, policyRef: null, rules: null, blockedBy: [{ code, path, message, remedy }],
  })
  const mismatch = (path, message) => block('POST_LOCK_POLICY_MISMATCH', path, message,
    'Inspect the certified package and dependency snapshot for the selected revision.')
  const unresolved = (path, message) => block('POST_LOCK_POLICY_UNRESOLVED', path, message,
    'Verify the installed catalogue and rule bindings before using this policy.')

  if (!pointer) return unresolved('lockedEvidenceSnapshot', 'The frozen evidence basis could not be verified for this read.')
  if (!pack) return unresolved('packageId', 'The governing Framework Package could not be found.')
  if (String(pack._id) !== evaluatedScope.packageId || pack.frameworkKey !== evaluatedScope.frameworkKey
    || pack.packageKey !== evaluatedScope.packageKey || pack.version !== evaluatedScope.packageVersion) {
    return mismatch('packageId', 'The installed package does not match the selected revision.')
  }
  const snapshot = pack.dependencyLock
  if (snapshot?.snapshotId !== evaluatedScope.dependencySnapshotId
    || snapshot?.snapshotHash !== evaluatedScope.dependencySnapshotHash
    || (runtime.evidence?.dependencySnapshotId && runtime.evidence.dependencySnapshotId !== snapshot?.snapshotId)) {
    return block('POST_LOCK_POLICY_STALE', 'dependencyLock', 'The dependency snapshot differs from the selected revision.',
      'Re-read the selected revision and its original dependency snapshot before retrying.')
  }
  if (pack.status !== 'ACTIVE' || snapshot.status !== 'PASS') {
    return unresolved('dependencyLock.status', 'The governing package and dependency lock are not active and verified.')
  }
  const captured = snapshot.discoveryPolicy
  if ((captured === undefined && snapshot.discoveryPolicyHash)
    || (captured !== undefined && generateChecksum(captured) !== snapshot.discoveryPolicyHash)) {
    return mismatch('dependencyLock.discoveryPolicyHash', 'The recorded post-lock policy hash does not match its captured content.')
  }

  if (!captured?.postLockDiscoveryPolicy) return block('POST_LOCK_POLICY_NOT_RECORDED',
    'dependencyLock.discoveryPolicy.postLockDiscoveryPolicy', 'This revision has no recorded post-lock policy.',
    'Use a separately authorised package/runtime with a valid captured policy; do not alter this locked revision.')
  if (generateChecksum(pack.discoveryPolicy) !== snapshot.discoveryPolicyHash) {
    return mismatch('dependencyLock.discoveryPolicy', 'The installed policy declaration differs from the captured policy.')
  }
  if (captured.contractVersion !== POST_LOCK_DISCOVERY_POLICY_VERSION) {
    return unresolved('dependencyLock.discoveryPolicy.contractVersion', 'The captured policy uses an unsupported post-lock contract.')
  }
  const report = inspectDiscoveryPolicy(captured)
  if (report.status === 'INVALID') {
    const classification = ['POST_LOCK_POLICY_DUPLICATE', 'POST_LOCK_POLICY_INCOMPATIBLE', 'POST_LOCK_POLICY_CAPACITY_EXCEEDED']
      .find(code => report.errors.some(error => error.reason === code))
    if (classification) {
      const error = report.errors.find(row => row.reason === classification)
      return block(classification, `dependencyLock.${error.path}`, error.message, 'Correct the governing catalogue in a separate package version.')
    }
    return unresolved('dependencyLock.discoveryPolicy', 'The captured post-lock policy is invalid.')
  }
  const policy = captured.postLockDiscoveryPolicy
  let mappingUnverified = false
  try {
    readBudget.check()
    await assertInstalledDiscoveryPolicySnapshot(pack, { session, readBudget })
    readBudget.check()
  } catch (error) {
    if (error.code === 'DISCOVERY_POLICY_CAPTURED_BINDING_MISMATCH') {
      return mismatch('dependencyLock.discoveryPolicyBindings', 'The verified catalogue bindings differ from the captured bindings.')
    }
    if (error.code !== 'DISCOVERY_POLICY_MAPPING_UNVERIFIED') throw error
    mappingUnverified = true
  }

  const effectiveScope = policy.effectiveScope
  if (!effectiveScope.frameworkKeys.includes(runtime.frameworkKey) || !effectiveScope.packageKeys.includes(runtime.packageKey)
    || !effectiveScope.packageVersions.includes(runtime.packageVersion) || !effectiveScope.runtimeTypes.includes(runtime.runtimeType)
    || !effectiveScope.revisionStates.includes(runtime.status)) {
    return block('POST_LOCK_POLICY_INCOMPATIBLE', 'dependencyLock.discoveryPolicy.postLockDiscoveryPolicy.effectiveScope',
      'The recorded policy does not cover this runtime and revision.', 'Verify the governing policy scope for this package version.')
  }

  if (!policy.enabled) return block('POST_LOCK_POLICY_DISABLED', 'dependencyLock.discoveryPolicy.postLockDiscoveryPolicy.enabled',
    'The recorded post-lock policy is disabled.', 'Review the governing policy for this package version.')
  if (mappingUnverified) {
    return unresolved('dependencyLock.discoveryPolicyBindings', 'The installed rule bindings could not be verified.')
  }

  const binding = postLockBindingSchema.safeParse(buildPostLockRecordingBinding(runtime, pointer, report.policyHash))
  if (!binding.success) throw postLockOperationalCapabilityError('RESPONSE_INVALID')
  const { frameworkKey, packageId, packageKey, packageVersion, dependencySnapshotId, dependencySnapshotHash } = evaluatedScope
  return {
    ...base, status: 'VALID', binding: binding.data,
    policyRef: { policyKey: report.policyKey, policyVersion: report.policyVersion, policyHash: report.policyHash,
      frameworkKey, packageId, packageKey, packageVersion, dependencySnapshotId, dependencySnapshotHash },
    rules: projectPostLockPolicyRules(policy),
    blockedBy: [],
  }
}
