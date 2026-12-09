import { createHash, createPublicKey, verify } from 'node:crypto'
import { lstat, readFile } from 'node:fs/promises'
import { isAbsolute, join } from 'node:path'
import mongoose from 'mongoose'
import env from '../config/env.js'
import AuditLog, { verifySS057FreezeFixtureAudit } from '../models/AuditLog.js'
import { boundedPackageJson, packageHash } from './evidencePackageContract.js'
import { AM02_PACKAGE_KEY } from './archivedEvidencePreviewContract.js'
import { getReviewCompletion } from './reviewCompletionService.js'

const receiptId = 'b6e738e8-43a8-454b-966c-06e7f436e17a'
const reviewReceiptId = '725fabbb-e3b9-4f23-b4fd-d729a15d6701'
const reviewRuntimeId = '6afc364d2b78275ce6fe667a'
const reviewCustomerId = '6a6c75f2cace7a21bd41ef98'
const reviewTenantId = '6a6c76e3cace7a21bd41eff9'
const reviewMembershipHash = '06e4cab9ca1421543ceb45e77e593e0ee5ff004b1da234f7fb07320c1d50c011'
const requestKey = 'ss057-neve-escalate-2026-12-07-v1'
const bodyHash = '55723cd06181426fe1b35ca3347500492e81524c57ed9391e6f3666d9774a8d0'
const signerFingerprint = 'd318455a278759d2e327c12796c1a82deac3b2c914cd4978ad562ad8ab10ea3f'
const freezeId = 'e14d0c1e-0eb1-40d6-b29a-7ebc6ce771ca'
const freezeRuntimeId = '6b019297d6ed766e19893877'
const freezeState = 'rsv2:bf4fff4b-241c-4a85-b658-0c4e5bfe8636'
const freezeBodyHash = '8d809dc9ce95cea2878e9649eabc0171398f01fdda9aebd018ecd7d836a03e22'
const freezeMembershipHash = 'e796a2dbb97978fb4353bed2f72704e4b92ed3f4876be76a2040b50c916a8f8c'
const fixtureCompletionId = 'c55aee6f-d36d-4bd5-8ada-efe4b5628a4f'
const freezeEvidenceIds = [
  'evidence_website_023c707f9d32', 'evidence_website_0a859b157339',
  'evidence_website_91aecd0af604', 'evidence_website_b2b9af9afd06',
]
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex')
const unavailable = reason => ({ handback: { status: 'UNVERIFIABLE', reason } })

const readPinnedFreezeFile = async (path, hash, limit) => {
  const file = await lstat(path)
  if (!file.isFile() || file.size > limit) throw new Error('Invalid archived file.')
  const bytes = await readFile(path)
  if (bytes.length > limit || sha256(bytes) !== hash) throw new Error('Archive hash mismatch.')
  return bytes.toString('utf8').replace(/^\uFEFF/, '')
}

const readFreezeReadiness = async (manifest, includePreviewEvidence, includeHandoffMapping) => {
  const fail = reason => ({ status: 'UNVERIFIABLE', reason })
  if (manifest.archiveRequirements?.freeze?.receiptId !== freezeId) return fail('FREEZE_BINDING_MISMATCH')
  const root = process.env.SS060_FREEZE_ARCHIVE_DIRECTORY?.trim()
  if (!root || !isAbsolute(root)) return fail('ARCHIVE_NOT_CONFIGURED')

  try {
    const [signingContext, witness, published] = await Promise.all([
      readPinnedFreezeFile(join(root, 'functional-signing-context.json'),
        '6e2ad2c006b8fe51991d764470c8569d4ec9885f018b46bebad2473596618da9', 4096).then(JSON.parse),
      readPinnedFreezeFile(join(root, 'persistence', 'case-9.bson.json'),
        'b27f369dd95b136d527555965ef3f958e02106224cd1f5af28b123cab3d68743', 256 * 1024)
        .then(mongoose.mongo.BSON.EJSON.parse),
      readPinnedFreezeFile(join(root, 'persistence', 'published-handoff.json'),
        '73f33fef083619696ba389adc5eda8f0f0ea34b9b60592bc5b84691de27d12b3', 256 * 1024).then(JSON.parse),
    ])
    const freeze = witness.runtime_evidence_package_receipts.find(row => row.receiptId === freezeId)
    const completion = witness.runtime_review_completions.find(row => row.receiptId === fixtureCompletionId)
    const source = witness.runtime_instances.find(row => String(row._id) === freezeRuntimeId)
    const qualified = published.packet.handoff.qualifiedEvidencePackage
    if (signingContext.keyId !== 'ss057-package-functional-only' || freeze?.kind !== 'FREEZE'
      || String(freeze.runtimeInstanceId) !== freezeRuntimeId || String(completion?.runtimeInstanceId) !== freezeRuntimeId
      || source?.revision?.revisionNumber !== 1 || freeze.basisStateVersion !== freezeState
      || completion?.observedStateVersion !== freezeState || freeze.body.completionReceiptId !== fixtureCompletionId
      || completion.populationHash !== freeze.body.completionPopulationHash
      || freeze.bodyHash !== freezeBodyHash || packageHash(boundedPackageJson(freeze.body)) !== freezeBodyHash
      || freeze.body.membershipHash !== freezeMembershipHash
      || packageHash(freeze.body.membership) !== freezeMembershipHash
      || JSON.stringify([...freeze.body.unassignedEvidenceIds].sort()) !== JSON.stringify(freezeEvidenceIds)
      || !Array.isArray(qualified.sectionSupport) || qualified.sectionSupport.length
      || qualified.capsule.freezeReceipt?.receiptId !== freezeId
      || qualified.capsule.freezeReceipt?.bodyHash !== freezeBodyHash) return fail('FREEZE_BINDING_MISMATCH')

    const findAudit = row => witness.auditlogs.find(audit => String(audit._id) === String(row.auditId))
    const freezeAudit = findAudit(freeze)
    const completionAudit = findAudit(completion)
    if (freezeAudit?.diff?.receiptId !== freezeId || freezeAudit.diff.bodyHash !== freezeBodyHash
      || completionAudit?.diff?.receiptId !== fixtureCompletionId
      || completionAudit.diff.populationHash !== completion.populationHash
      || ![freezeAudit, completionAudit].every(audit =>
        verifySS057FreezeFixtureAudit(AuditLog.hydrate(audit), signingContext.publicTestKey))) {
      return fail('FREEZE_SIGNATURE_INVALID')
    }
    const readiness = { status: 'VERIFIED_ARCHIVED_PROVENANCE', receiptId: freezeId, assignment: 'UNASSIGNED' }
    if (!includePreviewEvidence) return readiness
    const ledger = qualified.capsule.packageReceipt?.body?.qualificationLedger
    if (!Array.isArray(ledger) || ledger.length !== freezeEvidenceIds.length
      || JSON.stringify(ledger.map(row => row.evidenceObjectId).sort()) !== JSON.stringify(freezeEvidenceIds)
      || ledger.some(row => row.locator !== 'https://neve.studio/'
        || typeof row.exactExcerpt !== 'string' || !row.exactExcerpt.trim()
        || row.excerptHash !== `sha256:${sha256(row.exactExcerpt)}`)) return fail('FREEZE_EVIDENCE_MISMATCH')
    return { ...readiness, membershipHash: freezeMembershipHash, bodyHash: freezeBodyHash,
      ...(includeHandoffMapping ? { qualificationLedger: ledger } : {}),
      runtimeId: freezeRuntimeId, stateVersion: freezeState, revision: 1, sectionSupport: [],
      excerpts: ledger.map(row => ({ evidenceId: row.evidenceObjectId, url: row.locator, excerpt: row.exactExcerpt,
        excerptHash: row.excerptHash, retrievedAt: row.retrievedAt, qualifications: row.qualifications,
        limitations: row.limitations, unknowns: row.unknowns })) }
  } catch {
    return fail('FREEZE_ARCHIVE_UNAVAILABLE')
  }
}
const readHandbackReadiness = async () => {
  const root = process.env.SS060_HANDBACK_ARCHIVE_DIRECTORY?.trim()
  if (!root || !isAbsolute(root)) return unavailable('ARCHIVE_NOT_CONFIGURED')

  try {
    const directory = await lstat(root)
    const databasePath = join(root, 'escalate.sqlite')
    const keyPath = join(root, 'signer-public.pem')
    const [database, signer] = await Promise.all([lstat(databasePath), lstat(keyPath)])
    if (!directory.isDirectory() || !database.isFile() || database.size > 4 * 1024 * 1024
      || !signer.isFile() || signer.size > 2048) return unavailable('ARCHIVE_ARTIFACT_INVALID')
    const publicKey = await readFile(keyPath)
    if (publicKey.length > 2048 || sha256(publicKey) !== signerFingerprint) {
      return unavailable('ARCHIVE_SIGNER_MISMATCH')
    }

    const { DatabaseSync } = await import('node:sqlite')
    const archive = new DatabaseSync(databasePath, { readOnly: true })
    try {
      const row = archive.prepare(
        'SELECT r.request_key, r.body, r.digest, a.at, a.signature FROM receipt r JOIN audit a ON r.id = a.receipt_id WHERE r.id = ?'
      ).get(receiptId)
      if (!row || row.request_key !== requestKey || row.digest !== bodyHash
        || typeof row.body !== 'string' || Buffer.byteLength(row.body) > 64 * 1024
        || sha256(row.body) !== bodyHash || typeof row.at !== 'string'
        || !Number.isFinite(Date.parse(row.at)) || new Date(row.at).toISOString() !== row.at
        || !(row.signature instanceof Uint8Array) || row.signature.length !== 64) {
        return unavailable('ARCHIVE_ARTIFACT_INVALID')
      }
      const key = createPublicKey(publicKey)
      const message = Buffer.from(JSON.stringify([receiptId, requestKey, bodyHash, row.at]))
      if (key.asymmetricKeyType !== 'ed25519' || !verify(null, message, key, row.signature)) {
        return unavailable('ARCHIVE_SIGNATURE_INVALID')
      }
      return { handback: { status: 'VERIFIED_ARCHIVED_PROVENANCE', receiptId } }
    } finally {
      archive.close()
    }
  } catch {
    return unavailable('ARCHIVE_UNREADABLE')
  }
}

const readReviewReadiness = async (manifest, access) => {
  if (manifest.archiveRequirements?.review?.receiptId !== reviewReceiptId
    || manifest.customerId !== reviewCustomerId || manifest.tenantId !== reviewTenantId) {
    return { status: 'UNVERIFIABLE', reason: 'REVIEW_BINDING_MISMATCH' }
  }
  try {
    const { receipt, scope } = await getReviewCompletion({
      actorUserId: access.actorUserId,
      scopes: access.scopes,
      runtimeInstanceId: reviewRuntimeId,
      receiptId: reviewReceiptId,
    })
    if (scope?.runtimeInstanceId !== reviewRuntimeId || scope.customerId !== manifest.customerId
      || scope.tenantId !== manifest.tenantId || receipt?.receiptId !== reviewReceiptId
      || receipt.currency !== 'STALE' || receipt.membershipStatus !== 'VERIFIED'
      || receipt.membership?.membershipHash !== reviewMembershipHash) {
      return { status: 'UNVERIFIABLE', reason: 'REVIEW_BINDING_MISMATCH' }
    }
    return { status: 'VERIFIED_ARCHIVED_PROVENANCE', receiptId: reviewReceiptId, currency: receipt.currency,
      ...(access.includePreviewEvidence ? { runtimeId: reviewRuntimeId, membershipHash: reviewMembershipHash,
        stateVersion: receipt.membership.observedStateVersion, revision: 1 } : {}) }
  } catch {
    return { status: 'UNVERIFIABLE', reason: 'REVIEW_READ_UNAVAILABLE' }
  }
}

export const readAM02ArchiveReadiness = async (frameworkPackage, access = {}) => {
  const manifest = frameworkPackage?.am02Registration?.manifest
  if (frameworkPackage?.packageKey !== AM02_PACKAGE_KEY
    || frameworkPackage.version !== '1.0.0'
    || frameworkPackage.status !== 'DRAFT'
    || frameworkPackage.visibility !== 'INTERNAL_ONLY'
    || frameworkPackage.isDefault !== false
    || manifest?.archiveRequirements?.handback?.receiptId !== receiptId
    || !['development', 'test'].includes(process.env.APP_ENV?.trim().toLowerCase())
    || !['development', 'test'].includes(env.appEnv)
    || env.isAppProduction) return undefined

  const [handback, review, freeze] = await Promise.all([
    readHandbackReadiness(),
    readReviewReadiness(manifest, access),
    readFreezeReadiness(manifest, access.includePreviewEvidence, access.includeHandoffMapping),
  ])
  return { ...handback, review, freeze }
}
