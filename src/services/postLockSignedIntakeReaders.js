import mongoose from 'mongoose'
import { z } from 'zod'
import AuditLog from '../models/AuditLog.js'
import { generateChecksum } from './governanceAudit/checksumService.js'
import { postLockBindingSchema } from './postLockEvidenceIntakeContract.js'
import { POST_LOCK_HUMAN_RECEIPT_ACTIONS, postLockHumanIntakeDiffV2, postLockHumanImpactDiffV2 } from './postLockHumanActionAuditContract.js'

export const POST_LOCK_FACT_RECEIPT_VERSION = 'post-lock-intake-fact-receipt.v2'
export const POST_LOCK_LICENCE_MAPPING_RECORD_VERSION = 'post-lock-governed-licence-map.v2'
const factAction = 'POST_LOCK_INTAKE_FACT_ATTESTED'
const licenceAction = 'POST_LOCK_LICENCE_MAPPING_ATTESTED'
const continuityActions = Object.freeze({
  intake: 'POST_LOCK_INTAKE_CONTINUITY_ATTESTED', impact: 'POST_LOCK_IMPACT_CONTINUITY_ATTESTED',
})
const MAX_SIGNED_RECORD_BYTES = 256 * 1024
const object = shape => z.object(shape).strict()
const token = z.string().min(1).max(240).refine(value => value === value.trim())
const digest = z.string().regex(/^[a-f0-9]{64}$/)
const referenceSchema = object({
  recordId: z.string().regex(/^[a-f0-9]{24}$/), recordVersion: token, recordHash: digest,
})
const itemSchema = object({
  evidenceId: token, contentHash: z.string().regex(/^sha256:[a-f0-9]{64}$/), binding: postLockBindingSchema,
})
const factReceipt = object({
  contractVersion: z.literal(POST_LOCK_FACT_RECEIPT_VERSION), recordVersion: token, item: itemSchema,
  purpose: z.enum(['EVIDENCE_PRODUCTION', 'ACQUISITION_EVENT', 'GOVERNED_REGION', 'DISCLOSURE_CLASSIFICATION', 'LICENCE_PROVENANCE']),
  value: z.union([token, object({ regionKey: token, regionBasis: token }), object({ issuerKey: token, licenceRef: z.string().min(1).max(2000) }),
    object({ evidenceTypeKey: token, asOfAt: z.string().datetime().refine(value => new Date(value).toISOString() === value) })]),
})
const licenceReceipt = object({
  contractVersion: z.literal(POST_LOCK_LICENCE_MAPPING_RECORD_VERSION), recordVersion: token,
  packageBinding: object({ packageId: token, packageVersion: token, dependencySnapshotId: token,
    dependencySnapshotHash: digest, policyHash: digest }),
  mapping: object({ version: token, hash: digest,
    entries: z.array(object({ issuerKey: token, licenceRef: z.string().min(1).max(2000), governedLicenceKey: token, retentionPermitted: z.boolean().optional() })).max(1000) }),
})
const equal = (left, right) => generateChecksum(left) === generateChecksum(right)
const objectId = value => new mongoose.Types.ObjectId(value)

const matchingV3Record = (row, ref, action, resourceType, resourceId, scope, human) => Boolean(row
  && Buffer.byteLength(JSON.stringify(row), 'utf8') <= MAX_SIGNED_RECORD_BYTES
  && String(row._id) === ref.recordId && row.signatureVersion === 3 && row.action === action
  && (human ? row.isSystemEvent === false && row.actorType === 'USER' && !row.systemActor && !row.systemEventType
    : row.isSystemEvent === true && row.actorType === 'SERVICE' && row.systemEventType === action)
  && row.resourceType === resourceType && String(row.resourceId) === resourceId
  && Object.entries(scope).every(([key, expected]) => String(row.scope?.[key]) === expected)
  && row.diff?.recordVersion === ref.recordVersion && generateChecksum(row.diff) === ref.recordHash
  && AuditLog.hydrate(row).verifySignature())

// The accepted producer identities and the licence-map pin are selected by the server, not the request.
// These proposed audit families do not enable any existing producer to issue either kind of record.
export const createPostLockSignedIntakeReaders = ({ item, authorityByPurpose, licenceMappingAuthority,
  licenceMappingPin, continuityAuthorities, session, readBudget, auditCollection = AuditLog.collection }) => {
  const expectedItem = itemSchema.parse(item)
  const basis = expectedItem.binding
  const sharedScope = { customerId: basis.customerId, tenantId: basis.tenantId }
  const runtimeScope = { ...sharedScope, runtimeInstanceId: basis.runtimeInstanceId, runtimeInstanceKey: basis.runtimeInstanceKey }
  const findRecord = async (ref, action, resourceType, resourceId, scope, human = false) => {
    const checked = referenceSchema.safeParse(ref)
    if (!checked.success) return null
    readBudget?.check()
    const scoped = Object.fromEntries(Object.entries(scope).map(([key, value]) =>
      [`scope.${key}`, key.endsWith('Id') ? objectId(value) : value]))
    const row = await auditCollection.findOne({
      _id: objectId(ref.recordId), action, resourceType, resourceId: objectId(resourceId),
      isSystemEvent: !human, actorType: human ? 'USER' : 'SERVICE', signatureVersion: 3, ...scoped,
    }, { session, maxTimeMS: 2000, ...(readBudget ? readBudget() : {}) })
    readBudget?.check()
    return matchingV3Record(row, ref, action, resourceType, resourceId, scope, human) ? row : null
  }

  return {
    readVerifiedContinuityReceipt: async (kind, ref) => {
      if (!Object.hasOwn(continuityActions, kind) || !Object.hasOwn(continuityAuthorities ?? {}, kind)
        || !continuityAuthorities[kind]) return null
      const row = await findRecord(ref, continuityActions[kind], 'RuntimeInstance', basis.runtimeInstanceId, runtimeScope)
      if (!row || row.systemActor !== continuityAuthorities[kind]) return null
      return { reference: referenceSchema.parse(ref), actorUserId: String(row.actorUserId), material: row.diff }
    },
    readVerifiedHumanActionReceipt: async (kind, ref) => {
      if (!Object.hasOwn(POST_LOCK_HUMAN_RECEIPT_ACTIONS, kind)) return null
      const row = await findRecord(ref, POST_LOCK_HUMAN_RECEIPT_ACTIONS[kind], 'RuntimeInstance',
        basis.runtimeInstanceId, runtimeScope, true)
      if (!row) return null
      const parsed = (kind === 'intake' ? postLockHumanIntakeDiffV2 : postLockHumanImpactDiffV2).safeParse(row.diff)
      if (!parsed.success || !equal(parsed.data.item, expectedItem)
        || String(row.actorUserId) !== (kind === 'intake' ? parsed.data.submittedBy : parsed.data.reviewedBy)) return null
      return { reference: referenceSchema.parse(ref), actorUserId: String(row.actorUserId), material: parsed.data }
    },
    readVerifiedReceipt: async ref => {
      const row = await findRecord(ref, factAction, 'RuntimeInstance', basis.runtimeInstanceId, runtimeScope)
      if (!row) return []
      const parsed = factReceipt.safeParse(row.diff)
      if (!parsed.success || !equal(parsed.data.item, expectedItem)
        || !Object.hasOwn(authorityByPurpose ?? {}, parsed.data.purpose)
        || !authorityByPurpose[parsed.data.purpose]
        || row.systemActor !== authorityByPurpose[parsed.data.purpose]) return []
      return [{ reference: referenceSchema.parse(ref), item: parsed.data.item,
        purpose: parsed.data.purpose, value: parsed.data.value }]
    },
    readVerifiedLicenceMapping: async () => {
      if (!licenceMappingAuthority) return null
      const row = await findRecord(licenceMappingPin, licenceAction, 'FrameworkPackage', basis.packageId, sharedScope)
      if (!row || row.systemActor !== licenceMappingAuthority) return null
      const parsed = licenceReceipt.safeParse(row.diff)
      if (!parsed.success || !equal(parsed.data.packageBinding, {
        packageId: basis.packageId, packageVersion: basis.packageVersion, dependencySnapshotId: basis.dependencySnapshotId,
        dependencySnapshotHash: basis.dependencySnapshotHash, policyHash: basis.policyHash,
      })) return null
      return { ...parsed.data.mapping, reference: referenceSchema.parse(licenceMappingPin) }
    },
  }
}
