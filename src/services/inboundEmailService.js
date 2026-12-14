import { createHash, createHmac, randomBytes } from 'node:crypto'
import InboundEmailAddress from '../models/InboundEmailAddress.js'
import InboundEmailReceipt, { heldEmailDisposition } from '../models/InboundEmailReceipt.js'
import RuntimeInstance from '../models/RuntimeInstance.js'
import User from '../models/User.js'
import env from '../config/env.js'
import { hasRenderEnvironment, isHostedMailgunWindowOpen } from '../config/mailgunDevWindow.js'
import { scanAttachmentInEu } from './attachmentAvScanner.js'
import { isDeepStrictEqual } from 'node:util'
import { readMailgunTestConfig } from '../config/mailgunTestConfig.js'
import { inboundAttachmentByteLimit, scanInboundAttachment } from './inboundAttachmentScanner.js'
import { ingestUploadedDocumentDiscoveryEvidence } from './discoveryIntelligenceService.js'
import { appendInboundEmailEvidence } from './runtimeStateMutationService.js'
import { isRuntimeLifecycleTruthImmutable, isRuntimeLocked } from './runtimeActionPolicyService.js'
import { assertNoControlledReplayIsolation, attachNativeControlledReplayIsolation } from './controlledReplayIsolationService.js'
import { requireCanonicalRuntimeStateVersion } from './runtimeStateVersionService.js'
import { assertCustomerTenantContext, assertFeatureEntitlement, getFeatureForRuntimeType } from './runtimeInstanceService.js'
import auditService from './auditService.js'
import { mailgunCheckError, withMailgunCheck } from './mailgunReceiveDiagnostics.js'

export const emailDigest = bytes => createHash('sha256').update(bytes).digest('hex')
export const rejectEmail = () => Object.assign(new Error('Inbound message rejected.'), { inboundRejection: true })
export const inboundEmailDevDomain = 'inbound-dev.storylineos.com'
const mailgunDevServiceActor = 'mailgun-inbound-dev'

export function decodeInboundAttachmentBytes(contentBase64) {
  if (typeof contentBase64 !== 'string' || !contentBase64.length
    || contentBase64.length > 4 * Math.ceil(inboundAttachmentByteLimit / 3)) throw rejectEmail()
  const bytes = Buffer.from(contentBase64, 'base64')
  if (!bytes.length || bytes.length > inboundAttachmentByteLimit || bytes.toString('base64') !== contentBase64) throw rejectEmail()
  return bytes
}

export function decodeInboundAttachment(contentBase64, sha256) {
  const bytes = decodeInboundAttachmentBytes(contentBase64)
  if (emailDigest(bytes) !== sha256) throw rejectEmail()
  return bytes
}

const addressTransactionOptions = {
  readPreference: 'primary', readConcern: { level: 'snapshot' }, writeConcern: { w: 'majority' },
}

const developmentAddressId = recipient => emailDigest('development\n' + recipient)

// Address mutations and fresh admissions contend on the same mapping document.
export async function disableInboundEmailAddress({ addressId, scope, actorUserId }) {
  const { customerId, tenantId, projectId, runtimeInstanceId, runtimeInstanceKey } = scope
  const target = { _id: addressId, environment: 'development', customerId, tenantId, projectId, runtimeInstanceId, runtimeInstanceKey }

  return InboundEmailAddress.db.transaction(async session => {
    const change = await InboundEmailAddress.updateOne(
      { ...target, enabled: true }, { $set: { enabled: false } }, { session },
    )
    if (change.modifiedCount === 0) {
      return Boolean(await InboundEmailAddress.exists({ ...target, enabled: false }).session(session))
    }
    const audit = await auditService.log({
      action: auditService.AUDIT_ACTIONS.INBOUND_EMAIL_ADDRESS_DISABLED,
      resourceType: auditService.RESOURCE_TYPES.RuntimeInstance,
      resourceId: runtimeInstanceId,
      actorUserId,
      scope: { customerId, tenantId },
      diff: { addressId, environment: target.environment, projectId, runtimeInstanceKey, before: { enabled: true }, after: { enabled: false } },
    }, { session, throwOnError: true })
    if (!audit?._id) throw new Error('Inbound email address disable audit unavailable.')
    return true
  }, addressTransactionOptions)
}

function replacementFor(predecessorId, nonce, rotationKey) {
  // A retry can recover the mailbox from its private key and the stored nonce.
  // A database snapshot alone contains neither the key nor the mailbox.
  const token = createHmac('sha256', Buffer.from(rotationKey, 'hex'))
    .update(['inbound-email-rotation-v1', inboundEmailDevDomain, predecessorId, nonce].join('\n'))
    .digest('hex').slice(0, 32)
  const address = `dev-p-${token}@${inboundEmailDevDomain}`
  return { addressId: developmentAddressId(address), address }
}

export async function rotateInboundEmailAddress({ addressId, scope, actorUserId, rotationKey }) {
  const { customerId, tenantId, projectId, runtimeInstanceId, runtimeInstanceKey } = scope
  const binding = { environment: 'development', customerId, tenantId, projectId, runtimeInstanceId, runtimeInstanceKey }
  const target = { _id: addressId, ...binding }

  return InboundEmailAddress.db.transaction(async session => {
    const old = await InboundEmailAddress.findOne(target).select('enabled +rotation').session(session).lean()
    if (!old || (old.enabled !== true && !old.rotation)) return { status: 404 }
    if (old.rotation) {
      if (old.enabled !== false) throw new Error('Inconsistent inbound email rotation receipt.')
      const { nonce, successorId } = old.rotation
      const replacement = replacementFor(addressId, nonce, rotationKey)
      if (replacement.addressId === successorId &&
        await InboundEmailAddress.exists({ _id: successorId, ...binding, enabled: true }).session(session)) {
        return { status: 200, body: replacement }
      }
      return { status: 409, body: { addressId: successorId } }
    }

    const nonce = randomBytes(16).toString('hex')
    const replacement = replacementFor(addressId, nonce, rotationKey)
    const retired = await InboundEmailAddress.updateOne(
      { ...target, enabled: true, rotation: { $exists: false } },
      { $set: { enabled: false, rotation: { nonce, successorId: replacement.addressId } } },
      { session, runValidators: true },
    )
    if (retired.modifiedCount !== 1) throw new Error('Inbound email address retirement failed.')
    await InboundEmailAddress.create([{ _id: replacement.addressId, ...binding, enabled: true }], { session })
    const audit = await auditService.log({
      action: auditService.AUDIT_ACTIONS.INBOUND_EMAIL_ADDRESS_ROTATED,
      resourceType: auditService.RESOURCE_TYPES.RuntimeInstance,
      resourceId: runtimeInstanceId,
      actorUserId,
      scope: { customerId, tenantId },
      diff: { addressId, successorId: replacement.addressId, environment: binding.environment, projectId, runtimeInstanceKey },
    }, { session, throwOnError: true })
    if (!audit?._id) throw new Error('Inbound email rotation audit unavailable.')
    return { status: 201, body: replacement }
  }, addressTransactionOptions)
}

async function checkEntitlement(address, session) {
  const customerId = String(address.customerId), tenantId = String(address.tenantId)
  try {
    const { customer } = await assertCustomerTenantContext({ customerId, tenantId, session, maxTimeMS: 2000 })
    if (customer.status !== 'ACTIVE') throw rejectEmail()
    await assertFeatureEntitlement({ customerId, customer, feature: getFeatureForRuntimeType('VALUE_NARRATIVE'), session, maxTimeMS: 2000 })
  } catch (error) {
    if ([403, 404].includes(error.status)) throw rejectEmail()
    throw error
  }
}

export async function buildInboundEmailContribution(message, receiptId, receivedAt, profile) {
  const sourceId = 'email_' + receiptId
  const attachmentId = 'email_attachment_' + receiptId + '_1'
  const common = { acquisitionProfile: profile, acquisitionStatus: 'ACQUIRED', reviewStatus: 'PENDING',
    dateAdded: receivedAt.toISOString(), capturedAt: receivedAt.toISOString(), status: 'ACQUIRED' }
  const location = { receiptId, messageId: message.messageId, sender: message.sender,
    sentAt: message.sentAt, receivedAt: receivedAt.toISOString() }
  const { fileName, mimeType, sizeBytes, contentBase64 } = message.attachment
  const document = await ingestUploadedDocumentDiscoveryEvidence({ acquisitionProfile: profile, capturedAt: receivedAt.toISOString(),
    documentSources: [{ fileName, mimeType, sizeBytes, contentBase64 }] })
  if (document.sourceRegistry.length !== 1 || !document.evidenceObjects.length) throw rejectEmail()
  const parent = { ...common, sourceId, sourceType: 'EMAIL', type: 'EMAIL', title: message.subject,
    label: message.subject, sourceRef: message.messageId, lineageRef: receiptId,
    contentHash: 'sha256:' + emailDigest(message.body), evidenceProduced: 1 }
  const attachment = { ...common, sourceId: attachmentId, sourceType: 'EMAIL_ATTACHMENT', type: 'EMAIL_ATTACHMENT',
    title: message.attachment.fileName, label: message.attachment.fileName, sourceRef: message.attachment.fileName,
    lineageRef: sourceId, contentHash: 'sha256:' + message.attachment.sha256, evidenceProduced: document.evidenceObjects.length }
  const body = { evidenceObjectId: 'evidence_' + sourceId, sourceId, sourceType: 'EMAIL', title: message.subject,
    extractedFact: message.body, reviewStatus: 'PENDING', acquisitionMethod: 'INBOUND_EMAIL', lineageRef: receiptId,
    acquisitionProfile: profile, createdAt: location.receivedAt, extractionTimestamp: location.receivedAt,
    sourceLocation: { ...location, part: 'BODY' } }
  const extracted = document.evidenceObjects.map((row, i) => ({
    ...row, evidenceObjectId: 'evidence_' + attachmentId + '_' + (i + 1), sourceId: attachmentId, sourceType: 'EMAIL_ATTACHMENT',
    acquisitionMethod: 'INBOUND_EMAIL_ATTACHMENT', lineageRef: sourceId,
    sourceLocation: { ...location, part: 'ATTACHMENT', parentSourceId: sourceId, attachmentIndex: 1,
      fileName: message.attachment.fileName, extractionMethod: row.extractionMethod },
  }))
  return { sources: [parent, attachment], evidenceObjects: [body, ...extracted] }
}

const immutableRevision = runtime => isRuntimeLocked({ runtimeInstance: runtime })
  || isRuntimeLifecycleTruthImmutable(runtime.framework_state)

async function readInboundTarget({ customerId, tenantId, projectId, runtimeInstanceId, runtimeInstanceKey }, session) {
  const query = RuntimeInstance.findOne({ _id: runtimeInstanceId, customerId, tenantId, runtimeInstanceKey,
    runtimeType: 'VALUE_NARRATIVE', am02PreviewBinding: { $exists: false }, controlledReplayIsolation: { $exists: false },
  }).session(session).maxTimeMS(2000)
  // The admission recheck only needs routing, version and lock markers.
  if (session) query.select('customerId tenantId runtimeInstanceKey revision.rootRuntimeId stateVersion runtimeStateVersion status lockedAt framework_state.lifecycle.stage framework_state.lock.locked')
  const runtime = await query
  if (!runtime || String(runtime.revision?.rootRuntimeId || runtime._id) !== String(projectId)) throw rejectEmail()
  await attachNativeControlledReplayIsolation(runtime, { session })
  return assertNoControlledReplayIsolation(runtime)
}

export async function receiveInboundEmail({ message, operator, runtimeId, deliveryHash, receivedAt }) {
  if (!runtimeId) throw rejectEmail()
  return receiveAtMappedAddress({ message, operator, deliveryHash, receivedAt,
    addressBinding: { runtimeInstanceId: runtimeId }, serviceActor: 'inbound-email-fixture' })
}

export async function receiveMailgunDevEmail({ message, mailgun, operator, deliveryHash, receivedAt }) {
  return receiveAtMappedAddress({ message, operator, deliveryHash, receivedAt, mailgun,
    addressBinding: {}, serviceActor: mailgunDevServiceActor })
}

export async function receiveMailgunTestEmail({ message, mailgun, deliveryHash, receivedAt, testConfig }) {
  if (!testConfig) throw mailgunCheckError('receiving_window', 'Test receiving is unavailable.')
  return receiveAtMappedAddress({ message, operator: testConfig.actorId, deliveryHash, receivedAt, mailgun,
    addressBinding: { projectId: testConfig.projectId }, serviceActor: 'mailgun-inbound-test', testConfig })
}

async function receiveAtMappedAddress({ message: input, operator, addressBinding, serviceActor, deliveryHash, receivedAt, mailgun, testConfig }) {
  // Keep the signature-normalized fields stable across the scan and extraction.
  const message = { ...input, attachment: { ...input.attachment } }
  const environment = testConfig ? 'test' : 'development'
  const addressId = emailDigest(environment + '\n' + message.recipient)
  if (testConfig && addressId !== testConfig.addressId) throw rejectEmail()
  const hosted = serviceActor === mailgunDevServiceActor && hasRenderEnvironment()
  const checkWindow = () => {
    if (testConfig && !isDeepStrictEqual(testConfig, readMailgunTestConfig())) {
      throw mailgunCheckError('receiving_window', 'Test receiving is unavailable.')
    }
    if (!hosted) return
    if (!isHostedMailgunWindowOpen()) throw mailgunCheckError('receiving_window', 'Dev receiving window closed.')
    if (process.env.MAILGUN_DEV_ADDRESS_ID !== addressId) throw rejectEmail()
  }
  checkWindow()
  const receiptId = emailDigest(addressId + '\n' + message.messageId)
  const payloadHash = emailDigest(JSON.stringify(message))
  const address = await withMailgunCheck('address_lookup', () => InboundEmailAddress
    .findOne({ _id: addressId, environment, enabled: true, ...addressBinding }).maxTimeMS(2000).lean())
  if (!address) throw rejectEmail()
  const { customerId, tenantId, projectId, runtimeInstanceId, runtimeInstanceKey } = address
  const scope = { customerId, tenantId, projectId, runtimeInstanceId, runtimeInstanceKey }
  const verifyTarget = async session => {
    checkWindow()
    if (testConfig || serviceActor === mailgunDevServiceActor) {
      if (!await withMailgunCheck('sponsor_lookup', () => User.exists({ _id: operator, isActive: true })
        .session(session).maxTimeMS(2000))) {
        throw mailgunCheckError('sponsor_lookup', 'Mailgun ingestion actor unavailable.')
      }
      if (session && !await withMailgunCheck('address_lookup', () => InboundEmailAddress
        .exists({ _id: addressId, environment, enabled: true, ...scope }).session(session).maxTimeMS(2000))) throw rejectEmail()
    }
    const current = await withMailgunCheck('target_lookup', () => readInboundTarget(scope, session))
    await withMailgunCheck('entitlement', () => checkEntitlement(address, session))
    return current
  }
  const readReceipt = session => withMailgunCheck('receipt_lookup', () => InboundEmailReceipt
    .findOne({ _id: receiptId, addressId, environment, ...scope }).session(session).maxTimeMS(2000).lean())
  const outcome = async (receipt, session) => {
    if (!receipt) return null
    checkWindow()
    if (receipt.payloadHash === payloadHash) return { accepted: true }
    await withMailgunCheck('audit_write', () => auditService.log({ action: 'INBOUND_EMAIL_IDENTITY_CONFLICT', resourceType: 'RuntimeInstance',
      resourceId: runtimeInstanceId, actorUserId: operator, actorType: 'SERVICE', systemActor: serviceActor,
      scope: { customerId, tenantId }, diff: { receiptId, receivedContentHash: payloadHash } },
    { throwOnError: true, ...(session ? { session } : {}) }))
    checkWindow()
    return { accepted: false }
  }
  const runtime = await verifyTarget(null)
  const existing = await readReceipt(null)
  if (existing) {
    // A conflicting identity writes an audit. Check native authority in the same snapshot.
    const previous = (testConfig || serviceActor === mailgunDevServiceActor) && existing.payloadHash !== payloadHash
      ? await withMailgunCheck('transaction', () => InboundEmailReceipt.db.transaction(async session => {
        await verifyTarget(session)
        return outcome(await readReceipt(session), session)
      }, addressTransactionOptions))
      : await outcome(existing, null)
    if (!previous?.accepted) throw rejectEmail()
    return
  }

  const bytes = decodeInboundAttachment(message.attachment.contentBase64, message.attachment.sha256)
  if (bytes.length !== message.attachment.sizeBytes) throw rejectEmail()
  if (testConfig) checkWindow()
  const verdict = await withMailgunCheck('attachment_scan', () =>
    testConfig ? scanAttachmentInEu(bytes, testConfig.scannerKey)
      : scanInboundAttachment(bytes, env.inboundEmailClamdPort, { requireCurrentDefinitions: hosted }))
  if (testConfig) checkWindow()
  if (verdict === 'unsafe') {
    const rejection = rejectEmail()
    throw await withMailgunCheck('attachment_unsafe', () => { throw rejection })
  }
  if (verdict !== 'clean') throw mailgunCheckError('attachment_scan', 'Inbound attachment screening unavailable.')
  const writeReceipt = async (session, target, audit, details) => {
    if (!audit?._id) throw mailgunCheckError('audit_write', 'Inbound email audit unavailable.')
    await withMailgunCheck('receipt_write', () => InboundEmailReceipt.create([{ _id: receiptId, addressId, environment, ...scope,
      messageId: message.messageId, sender: message.sender, sentAt: message.sentAt, receivedAt,
      firstDeliveryHash: deliveryHash, payloadHash, stateVersion: requireCanonicalRuntimeStateVersion(target),
      auditId: audit._id, ...(mailgun ? { mailgun } : {}), ...details }], { session }))
    checkWindow()
  }
  const claimDelivery = async session => {
    const current = await verifyTarget(session)
    const replay = await outcome(await readReceipt(session), session)
    if (replay) return replay
    // Fresh admissions and disable/rotation contend on the same address.
    const claimed = await withMailgunCheck('address_claim', () => InboundEmailAddress
      .updateOne({ _id: addressId, environment, ...scope, enabled: true }, { $inc: { admissions: 1 } }, { session }))
    if (claimed.modifiedCount !== 1) throw rejectEmail()
    if (!immutableRevision(current)) return null

    const audit = await withMailgunCheck('audit_write', () => auditService.log({ action: auditService.AUDIT_ACTIONS.INBOUND_EMAIL_HELD,
      resourceType: 'RuntimeInstance', resourceId: runtimeInstanceId, actorUserId: operator,
      actorType: 'SERVICE', systemActor: serviceActor, scope: { customerId, tenantId },
      diff: { receiptId, payloadHash, stateVersion: current.stateVersion, disposition: heldEmailDisposition },
    }, { session, throwOnError: true }))
    await writeReceipt(session, current, audit, { disposition: heldEmailDisposition, sourceIds: [], evidenceObjectIds: [],
      heldMessage: { subject: message.subject, body: message.body, attachment: message.attachment } })
    return { accepted: true }
  }

  if (immutableRevision(runtime)) {
    const result = await withMailgunCheck('transaction', () => InboundEmailReceipt.db.transaction(async session => {
      const handled = await claimDelivery(session)
      if (!handled) throw mailgunCheckError('target_lookup', 'Inbound target changed during receipt.')
      return handled
    }, addressTransactionOptions))
    if (!result.accepted) throw rejectEmail()
    return
  }

  const contribution = await withMailgunCheck('attachment_extraction', () =>
    buildInboundEmailContribution(message, receiptId, receivedAt, runtime.framework_state?.evidence_pack?.acquisition?.profile || 'STANDARD'))
  const receiptTransaction = {
    requestKey: receiptId,
    before: claimDelivery,
    after: async (session, savedRuntime, audit) => {
      await writeReceipt(session, savedRuntime, audit, { sourceIds: contribution.sources.map(source => source.sourceId),
        evidenceObjectIds: contribution.evidenceObjects.map(row => row.evidenceObjectId) })
    },
  }
  const saved = await withMailgunCheck('governed_admission', () =>
    appendInboundEmailEvidence({ runtime, operator, serviceActor, contribution, receiptId, receiptTransaction }))
  if (saved?.replayedReceipt?.accepted === false) throw rejectEmail()
}
