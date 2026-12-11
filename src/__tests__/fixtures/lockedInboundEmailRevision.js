import assert from 'node:assert/strict'
import mongoose from 'mongoose'
import AuditLog from '../../models/AuditLog.js'
import FrameworkPackage from '../../models/FrameworkPackage.js'
import RuntimeInstance from '../../models/RuntimeInstance.js'
import { buildRuntimeActionTransition } from '../../services/runtimeActionPolicyService.js'
import { prepareRuntimeEvidenceSnapshot, persistRuntimeEvidenceSnapshot,
  readVerifiedRuntimeEvidenceSnapshot } from '../../services/runtimeEvidenceSnapshotService.js'
import { stageRuntimeStateSourceRollover } from '../../services/runtimeStateSourceRolloverService.js'
import { createNextRuntimeStateVersion } from '../../services/runtimeStateVersionService.js'

// Seeds a lock directly in the suite's isolated replica. Publish eligibility is
// outside this fixture; the lock record, membership and audit use the real owners.
export async function lockInboundEmailRevision({ runtimeInstanceId, actorUserId }) {
  const runtimeId = new mongoose.Types.ObjectId(runtimeInstanceId)
  const actor = new mongoose.Types.ObjectId(actorUserId)
  return mongoose.connection.transaction(async session => {
    const draft = await RuntimeInstance.collection.findOne({ _id: runtimeId, status: 'ACTIVE' }, { session })
    assert.ok(draft, 'Expected a persisted editable test revision')
    const pack = await FrameworkPackage.collection.findOne({ _id: draft.packageId }, { session })
    assert.ok(pack, 'Expected the test revision package')
    const bindings = {
      dependencyLockId: draft.dependencyLockId || 'fixture-dependency',
      activationId: draft.activationId || 'fixture-activation',
      deploymentId: draft.deploymentId || 'fixture-deployment',
    }
    const lock = buildRuntimeActionTransition({ actionKey: 'LOCK_RECORD', actorUserId: actor,
      frameworkPackage: pack, runtimeInstance: { ...draft, ...bindings } })
    const stateVersion = createNextRuntimeStateVersion(draft.stateVersion)
    const locked = await RuntimeInstance.collection.findOneAndUpdate(
      { _id: runtimeId, stateVersion: draft.stateVersion, updatedAt: draft.updatedAt },
      { $set: { ...bindings, ...lock.runtimeUpdate, lockedBy: actor, updatedBy: actor,
        updatedAt: new Date(lock.actionedAt), stateVersion, executionStatus: lock.nextExecutionStatus,
        framework_state: lock.nextFrameworkState } },
      { session, returnDocument: 'after', includeResultMetadata: false },
    )
    assert.ok(locked, 'Draft changed before the test lock could commit')
    await stageRuntimeStateSourceRollover({ runtimeInstance: draft, expectedStateVersion: draft.stateVersion,
      nextStateVersion: stateVersion, nextFrameworkState: locked.framework_state,
      mutationTimestamp: new Date(lock.actionedAt), session })
    const prepared = await prepareRuntimeEvidenceSnapshot({ runtime: locked, session })
    assert.ok(prepared.body.counts.sources > 0 && prepared.body.counts.evidence > 0,
      'Freeze actual signed email sources and evidence before running the receipt test')
    const audit = new AuditLog({ actorUserId: actor, action: 'RUNTIME_ACTION_EXECUTED', resourceType: 'RuntimeInstance',
      resourceId: runtimeId, scope: { customerId: draft.customerId, tenantId: draft.tenantId,
        runtimeInstanceId: runtimeId, runtimeInstanceKey: draft.runtimeInstanceKey },
      diff: { actionKey: 'LOCK_RECORD', actionedAt: lock.actionedAt,
        evidenceMembershipSnapshot: { ...prepared.pointer, counts: prepared.body.counts } } })
    audit.generateSignature()
    await audit.save({ session })
    await persistRuntimeEvidenceSnapshot({ prepared, actorUserId: actor, audit, session })
    const frozen = await RuntimeInstance.collection.findOneAndUpdate(
      { _id: runtimeId, stateVersion, lockedEvidenceSnapshot: { $exists: false } },
      { $set: { lockedEvidenceSnapshot: prepared.pointer } },
      { session, returnDocument: 'after', includeResultMetadata: false },
    )
    assert.ok(frozen, 'Expected one new frozen membership pointer')
    await readVerifiedRuntimeEvidenceSnapshot({ runtime: frozen, pointer: frozen.lockedEvidenceSnapshot, session })
    return frozen
  })
}
