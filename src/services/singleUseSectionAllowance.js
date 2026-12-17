import { createHash, randomUUID } from 'node:crypto'
import mongoose from 'mongoose'
import { z } from 'zod'
import { snapshotHash } from '../utils/outcomeEvidenceSnapshot.js'

import { sectionAllowancePolicy as policy } from '../config/sectionAllowancePolicy.js'

const { cost, ceiling } = policy
const digest = z.string().regex(/^[a-f0-9]{64}$/)
const key = z.string().regex(/^[a-z0-9][a-z0-9._-]{0,139}$/)
const objectId = z.string().regex(/^[a-f0-9]{24}$/)
const scopeSchema = z.object({
  customerId: objectId, tenantId: objectId, runtimeInstanceId: objectId, actorUserId: objectId,
  revisionNumber: z.number().int().positive(),
}).strict()
const planSchema = z.object({
  grantId: z.string().uuid(), credentialHash: digest, scope: scopeSchema,
  fundingRef: z.string().trim().min(1).max(256), exclusive: z.literal(true), reloadDisabled: z.literal(true),
  rate: z.literal(policy.rate), expiresAt: z.string().datetime(),
  budgetMicros: z.number().int().positive().safe(),
  sections: z.array(key).min(1).max(100).refine(items => new Set(items).size === items.length),
}).strict()
const deny = () => {
  throw Object.assign(new Error('Section allowance unavailable. Check the reservation before continuing.'), {
    status: 409, code: 'CONFLICT', details: { reason: 'SECTION_ALLOWANCE_UNAVAILABLE' },
  })
}
const ledger = () => mongoose.connection.db.collection('runtime_section_allowances')
const hash = value => createHash('sha256').update(value).digest('hex')
export const sectionSpendScope = (runtime, actor) => ({
  runtimeInstanceId: String(runtime?._id), customerId: String(runtime?.customerId),
  tenantId: String(runtime?.tenantId), actorUserId: String(actor), revisionNumber: runtime?.revision?.revisionNumber,
})

// Only a pre-existing, independently funded record may be used. No issuer,
// upsert, balance reset or credential material in this path.
const readPlan = async (credentialHash, planHash, session) => {
  if (!digest.safeParse(credentialHash).success || !digest.safeParse(planHash).success) deny()
  const row = await ledger().findOne({ _id: credentialHash }, { session, maxTimeMS: 2000 })
  const parsed = planSchema.safeParse(row?.plan)
  if (!parsed.success || parsed.data.credentialHash !== credentialHash || snapshotHash(row.plan) !== planHash
    || parsed.data.budgetMicros < ceiling * parsed.data.sections.length) deny()
  return row
}
const transition = async (row, from, patch, session) => {
  const result = await ledger().updateOne({
    _id: row._id, plan: row.plan, status: from, enabled: true,
    $expr: { $gt: [new Date(row.plan.expiresAt), '$$NOW'] },
    ...patch.match,
  }, { $set: patch.set, $currentDate: { updatedAt: true }, ...(patch.push ? { $push: patch.push } : {}) },
  session ? { session, maxTimeMS: 2000 } : { writeConcern: { w: 'majority' }, timeoutMS: 5000 })
  if (result.modifiedCount !== 1) deny()
}

export const reserveSectionSchedule = async (context, session, dispatch = false) => {
  if (!session?.inTransaction()) deny()
  const { credentialHash, planHash, grantId } = context.websiteGrant
  const row = await readPlan(credentialHash, planHash, session)
  if (row.plan.grantId !== grantId
    || snapshotHash(row.plan.scope) !== snapshotHash(sectionSpendScope(context.runtime, context.actorUserId))) deny()
  const reservedMicros = ceiling * row.plan.sections.length
  if (dispatch) {
    await transition(row, 'RESERVED', { match: { runId: context.runId, reservedMicros, receipts: [] },
      set: { status: 'AWAITING_EVIDENCE' } }, session)
  } else {
    await transition(row, 'READY', { match: { runId: { $exists: false }, receipts: { $exists: false } },
      set: { status: 'RESERVED', runId: context.runId, reservedMicros, receipts: [], spentMicros: 0 } }, session)
  }
}

// The charge stays pending on every uncertain outcome, including a lost database acknowledgement.
export const beginSectionCharge = async ({ apiKey, planHash, scope, requestBody, serialized }) => {
  const row = await readPlan(hash(apiKey), planHash)
  const { plan, receipts, runId } = row
  if (!scopeSchema.safeParse(scope).success || snapshotHash(scope) !== snapshotHash(plan.scope)
    || !Array.isArray(receipts) || receipts.length >= plan.sections.length || !z.string().uuid().safeParse(runId).success
    || requestBody.model !== policy.model || requestBody.service_tier !== policy.tier
    || requestBody.tools !== undefined || !Number.isSafeInteger(requestBody.max_output_tokens)
    || requestBody.max_output_tokens < 1 || requestBody.max_output_tokens > policy.maxOutputTokens
    || Buffer.byteLength(serialized) > 256 * 1024) deny()
  const section = JSON.parse(requestBody.input).section?.sectionKey
  if (section !== plan.sections[receipts.length]) deny()
  const acquired = await mongoose.connection.db.collection('runtime_acquisition_runs').findOne({
    ...Object.fromEntries(['customerId', 'tenantId', 'runtimeInstanceId', 'actorUserId']
      .map(field => [field, new mongoose.Types.ObjectId(scope[field])])),
    runId, status: 'SUCCEEDED', canonicalSaved: true, active: false, websiteDispatchedAt: { $type: 'date' },
  }, { projection: { _id: 1 }, readConcern: { level: 'majority' }, maxTimeMS: 2000 })
  if (!acquired) deny()
  const remaining = (plan.sections.length - receipts.length) * ceiling
  const pending = { section, attemptId: randomUUID(), requestHash: hash(serialized) }
  const match = { runId, receipts, reservedMicros: remaining, spentMicros: row.spentMicros }
  if (!Number.isSafeInteger(row.spentMicros) || row.spentMicros < 0 || row.spentMicros + remaining > plan.budgetMicros) deny()
  await transition(row, receipts.length ? 'AVAILABLE' : 'AWAITING_EVIDENCE',
    { match: { ...match, pending: { $exists: false } }, set: { status: 'PENDING', pending } })
  return async (response, body) => {
    const usage = body?.usage
    const input = usage?.input_tokens, output = usage?.output_tokens
    const requestId = response.headers?.get?.('x-request-id')
    if (body?.status !== 'completed' || body.service_tier !== policy.tier
      || ![policy.model, policy.snapshot].includes(body.model)
      || !Number.isSafeInteger(input) || input < 1 || input > policy.maxInputTokens
      || !Number.isSafeInteger(output) || output < 1 || output > requestBody.max_output_tokens
      || usage.total_tokens !== input + output || !validId(requestId) || !validId(body.id)
      || receipts.some(item => item.requestId === requestId || item.responseId === body.id)) deny()
    const chargedMicros = cost(input, output)
    const receipt = { ...pending, requestId, responseId: body.id, input, output, chargedMicros }
    const result = await ledger().updateOne({ _id: row._id, plan, status: 'PENDING', pending, ...match },
      { $unset: { pending: '' }, $push: { receipts: receipt },
        $inc: { spentMicros: chargedMicros, reservedMicros: -ceiling },
        $set: { status: remaining === ceiling ? 'COMPLETE' : 'AVAILABLE' }, $currentDate: { updatedAt: true } },
      { writeConcern: { w: 'majority' }, timeoutMS: 5000 })
    if (result.modifiedCount !== 1) deny()
  }
}
const validId = id => typeof id === 'string' && /^[a-zA-Z0-9_-]{1,200}$/.test(id)
