import { createHash } from 'node:crypto'
import { z } from 'zod'
import { evidenceDraftMaterialFingerprint } from './evidenceDraftQualification.js'
import { sourceMaterialFingerprint } from './sourceVerificationContext.js'

export const NEUTRAL_QUALIFICATION_VERSION = 'evidence-neutral-qualification.v1'
export const NEUTRAL_RECEIPT_VERSION = 'evidence-neutral-qualification-receipt.v1'
export const neutralHashSchema = z.string().regex(/^sha256:[a-f0-9]{64}$/)
const text = max => z.string().min(1).max(max).refine(value => value === value.trim())
const nullableText = max => text(max).nullable()
const canonical = value => Array.isArray(value) ? value.map(canonical) : value && typeof value === 'object'
  ? Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])])) : value
export const neutralHash = value => `sha256:${createHash('sha256').update(JSON.stringify(canonical(value))).digest('hex')}`
export const neutralError = (code, status = 409) => Object.assign(new Error(
  status === 503 ? 'Neutral qualification could not be verified. Refresh or inspect the original request.'
    : 'The neutral qualification request cannot be applied. Reload the selected evidence.'), { code, status })
export const requireNeutral = (condition, code = 'NEUTRAL_QUALIFICATION_CONFLICT', status = 409) => {
  if (!condition) throw neutralError(code, status)
}
const safeJson = value => {
  if (value === null || ['string', 'boolean'].includes(typeof value)) return true
  if (typeof value === 'number') return Number.isFinite(value)
  if (Array.isArray(value)) return Object.keys(value).length === value.length && value.every(safeJson)
  return Boolean(value && [Object.prototype, null].includes(Object.getPrototypeOf(value)) && Object.keys(value).every(key => {
    const descriptor = Object.getOwnPropertyDescriptor(value, key)
    return !['__proto__', 'constructor', 'prototype'].includes(key) && !descriptor.get && !descriptor.set && safeJson(descriptor.value)
  }))
}
export const neutralFactsSchema = z.object({
  scope: nullableText(2000), currentness: nullableText(2000), time: nullableText(2000),
  historicalContext: nullableText(4000), attribution: nullableText(1000), permittedStatement: nullableText(8000),
  permittedInterpretation: nullableText(4000), prohibitedInterpretation: nullableText(4000), limitations: nullableText(4000),
}).strict().refine(value => Buffer.byteLength(JSON.stringify(value)) <= 32768)
export const neutralEnvelopeSchema = z.object({
  contractVersion: z.literal(NEUTRAL_QUALIFICATION_VERSION), receiptId: z.string().uuid(),
  authoredBy: z.string().regex(/^[a-f0-9]{24}$/), authoredAt: z.string().datetime(),
  binding: z.object({ evidenceObjectId: text(240), sourceId: text(240),
    evidenceFingerprint: neutralHashSchema, sourceFingerprint: neutralHashSchema }).strict(), facts: neutralFactsSchema,
}).strict()
export const neutralRequestSchema = z.object({
  requestKey: z.string().uuid(), expectedStateVersion: z.string().regex(/^rsv2:[a-f0-9-]{36}$/),
  expectedUpdatedAt: z.string().datetime(), expectedEvidenceFingerprint: neutralHashSchema,
  expectedSourceFingerprint: neutralHashSchema, expectedQualificationHash: neutralHashSchema.nullable(),
  facts: neutralFactsSchema, rationale: nullableText(2000),
}).strict()
const objectId = z.string().regex(/^[a-f0-9]{24}$/)
export const neutralScopeSchema = z.object({ customerId: objectId, tenantId: objectId, runtimeInstanceId: objectId,
  runtimeInstanceKey: text(160), revisionNumber: z.number().int().min(1),
  evidenceObjectId: text(240), sourceId: text(240) }).strict()
export const neutralReceiptBodySchema = z.object({ operation: z.literal('RECORD_NEUTRAL_QUALIFICATION'),
  scope: neutralScopeSchema, inputStateVersion: z.string().regex(/^rsv2:[a-f0-9-]{36}$/),
  outputStateVersion: z.string().regex(/^rsv2:[a-f0-9-]{36}$/),
  qualificationHash: neutralHashSchema, previousQualificationHash: neutralHashSchema.nullable(),
  previousReceiptId: z.string().uuid().nullable(), qualification: neutralEnvelopeSchema, rationale: nullableText(2000),
}).strict()
export const assertNeutralQualification = evidence => {
  if (!Object.hasOwn(evidence, 'neutralQualification')) return null
  const value = evidence.neutralQualification
  requireNeutral(safeJson(value) && Buffer.byteLength(JSON.stringify(value)) <= 49152,
    'NEUTRAL_QUALIFICATION_INVALID')
  const parsed = neutralEnvelopeSchema.safeParse(value)
  requireNeutral(parsed.success && parsed.data.binding.evidenceObjectId === evidence.evidenceObjectId
    && parsed.data.binding.sourceId === evidence.sourceId, 'NEUTRAL_QUALIFICATION_INVALID')
  // Historical material mismatches do not make an authored record structurally invalid.
  return parsed.data
}
export const projectNeutralQualification = evidence => {
  const value = assertNeutralQualification(evidence)
  return value ? { neutralQualification: value } : {}
}
export const preserveNeutralQualification = (raw, normalized) => {
  const qualification = assertNeutralQualification(raw)
  if (!qualification) return normalized
  const result = { ...normalized, neutralQualification: qualification }
  assertNeutralQualification(result)
  return result
}
export const neutralMaterial = (evidence, source) => ({
  evidenceFingerprint: evidenceDraftMaterialFingerprint(evidence), sourceFingerprint: sourceMaterialFingerprint(source),
})
export const neutralBindingCurrency = (qualification, evidence, source) => !qualification ? 'ABSENT'
  : Object.entries(neutralMaterial(evidence, source)).every(([key, value]) => qualification.binding[key] === value)
    ? 'MATCHES_CURRENT_MATERIAL' : 'STALE_MATERIAL'
