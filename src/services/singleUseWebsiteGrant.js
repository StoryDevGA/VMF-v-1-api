import mongoose from 'mongoose'
import { z } from 'zod'
import { snapshotHash } from '../utils/outcomeEvidenceSnapshot.js'
import { reserveSectionSchedule } from './singleUseSectionAllowance.js'

// Server metadata only. No upsert, TTL, automatic release or request-body grant selection.
const reference = z.string().trim().min(1).max(256)
const bindings = new WeakMap()
const grantSchema = z.object({
  grantId: z.string().uuid(),
  credentialHash: z.string().regex(/^[a-f0-9]{64}$/),
  planHash: z.string().regex(/^[a-f0-9]{64}$/),
  url: z.string().url().refine(value => {
    const url = new URL(value)
    return url.protocol === 'https:' && !url.username && !url.password && !url.hash && url.href === value
  }),
  documentSha256: z.string().regex(/^[a-f0-9]{64}$/),
  permissionRef: reference, supplyRef: reference, retentionRef: reference,
  revisionNumber: z.number().int().positive(), basisStateVersion: z.string().min(1).max(100),
}).strict()

const deny = () => {
  throw Object.assign(new Error('Single-use website authority is unavailable. Inspect the original Run.'), {
    status: 409, code: 'CONFLICT', details: { reason: 'WEBSITE_GRANT_UNAVAILABLE' },
  })
}

export const bindWebsiteGrant = (context, authority) => {
  const parsed = grantSchema.safeParse(authority)
  const { runtime, payload, scope } = context
  if (!parsed.success || context.actionKey !== 'SAVE_DISCOVERY_INPUTS' || context.controlledContext
    || !payload.requestKey || payload.acquisitionProfile !== 'STANDARD'
    || Object.keys(payload).some(key => !['requestKey', 'expectedUpdatedAt', 'inputs', 'acquisitionProfile'].includes(key))
    || payload.inputs?.companyWebsite !== parsed.data.url || !Array.isArray(payload.inputs.websiteSources)
    || payload.inputs.websiteSources.length !== 1 || payload.inputs.websiteSources[0] !== parsed.data.url
    || runtime.revision?.revisionNumber !== parsed.data.revisionNumber) deny()
  const grant = Object.freeze(parsed.data)
  const fingerprint = snapshotHash({ grant, actor: String(context.actorUserId), scope,
    runtimeInstanceKey: runtime.runtimeInstanceKey, request: context.requestFingerprint })
  Object.defineProperty(context, 'websiteGrant', { value: grant, enumerable: true })
  bindings.set(context, { fingerprint, inputHash: snapshotHash(payload.inputs) })
  context.requestFingerprint = fingerprint
}

export const assertWebsiteInputs = (context, inputs) => {
  const binding = bindings.get(context)
  if (!binding || binding.fingerprint !== context.requestFingerprint || !inputs
    || binding.inputHash !== snapshotHash(inputs) || context.controlledContext || context.publicResearchExecution
    || context.researchConfiguration || context.payload.acquisitionProfile !== 'STANDARD') deny()
}

const grants = () => mongoose.connection.db.collection('runtime_website_grants')
const selector = context => {
  const { websiteGrant, requestFingerprint, basisStateVersion } = context
  if (!websiteGrant || websiteGrant.basisStateVersion !== basisStateVersion) deny()
  return { _id: websiteGrant.grantId, bindingHash: requestFingerprint, $expr: { $gt: ['$expiresAt', '$$NOW'] },
    expiresAt: { $type: 'date' } }
}
const owner = ({ runId, executionAttemptId, requestKey }) => ({ runId, executionAttemptId, requestKey })

export const claimWebsiteGrant = async (context, plan, session) => {
  if (!session?.inTransaction() || !plan.inputComplete || plan.profile !== 'STANDARD'
    || plan.websiteSources.length !== 1 || plan.websiteSources[0] !== context.websiteGrant.url) deny()
  const result = await grants().updateOne({ ...selector(context), status: 'READY' },
    { $set: { status: 'CLAIMED', ...owner(context) }, $currentDate: { claimedAt: true } },
    { session, maxTimeMS: 2000 })
  if (result.modifiedCount !== 1) deny()
  await reserveSectionSchedule(context, session)
}

export const consumeWebsiteDispatch = async (context, websiteUrl, session) => {
  if (!session?.inTransaction() || websiteUrl !== context.websiteGrant.url) deny()
  await reserveSectionSchedule(context, session, true)
  const result = await grants().updateOne({ ...selector(context), ...owner(context), status: 'CLAIMED' },
    { $set: { status: 'DISPATCHED' }, $currentDate: { dispatchedAt: true } },
    { session, maxTimeMS: 2000 })
  if (result.modifiedCount !== 1) deny()
}
