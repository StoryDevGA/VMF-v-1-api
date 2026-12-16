import User from '../models/User.js'
import Role from '../models/Role.js'
import { assertInstalledDiscoveryPolicySnapshot } from './discoveryPolicyContract.js'
import { POST_LOCK_DISCOVERY_POLICY_VERSION } from './postLockDiscoveryPolicyContract.js'

const permission = 'VMF_UPDATE'
const v2 = value => value?.contractVersion === POST_LOCK_DISCOVERY_POLICY_VERSION
const denied = (reason, message, operation, status = 403) => Object.assign(new Error(message), {
  status, code: status === 403 ? 'FORBIDDEN' : 'CONFLICT', details: { reason, operation },
})

// Called inside the action transaction, after the existing scoped permission and runtime feature entitlement.
// A matched role establishes the action authority prerequisite only.
export const verifyPostLockV2ActionPrerequisite = async ({ pack, runtime, session, actorUserId, operation, disposition },
  { UserModel = User, RoleModel = Role } = {}) => {
  const captured = pack?.dependencyLock?.discoveryPolicy
  if (!v2(captured) && !v2(pack?.discoveryPolicy)) return

  const lock = pack.dependencyLock
  const expectedLockId = runtime.dependencyLockId || runtime.evidence?.dependencySnapshotId
  const expectedLockHash = runtime.evidence?.dependencySnapshotHash
  const unavailable = () => denied('POST_LOCK_ACTION_POLICY_UNVERIFIED',
    'Verify the captured policy, package and dependency lock before attempting this action.', operation, 409)
  if (session?.inTransaction?.() !== true || !v2(captured) || !v2(pack.discoveryPolicy)
    || pack.status !== 'ACTIVE' || lock?.status !== 'PASS'
    || String(pack._id) !== String(runtime.packageId) || pack.frameworkKey !== runtime.frameworkKey
    || pack.packageKey !== runtime.packageKey || pack.version !== runtime.packageVersion
    || !expectedLockId || !expectedLockHash || lock.snapshotId !== expectedLockId || lock.snapshotHash !== expectedLockHash
    || (runtime.evidence?.dependencySnapshotId && runtime.evidence.dependencySnapshotId !== lock.snapshotId)) throw unavailable()
  try { await assertInstalledDiscoveryPolicySnapshot(pack, { session }) }
  catch (error) {
    if (['DISCOVERY_POLICY_MAPPING_UNVERIFIED', 'DISCOVERY_POLICY_CAPTURED_BINDING_MISMATCH'].includes(error.code)) throw unavailable()
    throw error
  }

  const policy = captured.postLockDiscoveryPolicy
  const action = policy.actionAuthorities?.[operation]
  if (!policy.enabled || runtime.status !== 'LOCKED' || !policy.effectiveScope.runtimeTypes.includes(runtime.runtimeType)
    || !action || action.permission !== permission
    || policy.requiredReviewerPermissions.length !== 1 || !policy.requiredReviewerPermissions.includes(permission)) throw unavailable()
  if (disposition !== undefined && (!policy.allowedDispositions.includes(disposition)
    || !action.allowedDispositions?.includes(disposition))) {
    throw denied('POST_LOCK_ACTION_DISPOSITION_FORBIDDEN',
      'The installed policy does not permit this disposition for the requested action.', operation)
  }

  const account = await UserModel.findOne({ _id: actorUserId, isActive: true })
    .select('tenantMemberships isActive').setOptions({ session, maxTimeMS: 2000 }).lean()
  const membershipRoles = new Set((account?.tenantMemberships || [])
    .filter(row => String(row.customerId) === String(runtime.customerId) && String(row.tenantId) === String(runtime.tenantId))
    .flatMap(row => row.roles || []))
  const allowed = action.roleKeys.filter(role => policy.authorisedReviewerRoles.includes(role) && membershipRoles.has(role))
  const hasCurrentRole = allowed.length > 0 && await RoleModel.findOne({
    key: { $in: allowed }, isActive: true, scope: { $in: ['TENANT', 'VMF'] }, permissions: permission,
  }).select('_id').setOptions({ session, maxTimeMS: 2000 }).lean()
  if (!hasCurrentRole) throw denied('POST_LOCK_ACTION_ROLE_REQUIRED',
    'An approved role with the action permission is required in the selected customer and tenant.', operation)

  return policy
}

export const assertPostLockV2ActionPrerequisite = async (args, dependencies) => {
  if (!await verifyPostLockV2ActionPrerequisite(args, dependencies)) return
  throw denied('POST_LOCK_ACTION_EXECUTION_UNAVAILABLE',
    'This policy is available for readiness only. The action material checks are not available.', args.operation, 409)
}
