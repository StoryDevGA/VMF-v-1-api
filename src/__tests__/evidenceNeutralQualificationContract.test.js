import { describe, test, expect } from '@jest/globals'
import { createHash } from 'node:crypto'
import { assertNeutralQualification, neutralBindingCurrency, neutralEnvelopeSchema, neutralFactsSchema,
  neutralHash, neutralMaterial, neutralRequestSchema, preserveNeutralQualification,
  projectNeutralQualification } from '../services/evidenceNeutralQualificationContract.js'
import { draftQualificationFactsSchema } from '../services/evidenceDraftQualification.js'

const facts = Object.fromEntries(['scope', 'currentness', 'time', 'historicalContext', 'attribution',
  'permittedStatement', 'permittedInterpretation', 'prohibitedInterpretation', 'limitations'].map(key => [key, null]))
const evidence = { evidenceObjectId: 'claim', sourceId: 'source', extractedFact: 'Synthetic recorded assertion.', reviewStatus: 'PENDING' }
const source = { sourceId: 'source', sourceType: 'EMAIL_TEXT', title: 'Synthetic', sourceRef: 'fixture://message' }
const envelope = () => ({ contractVersion: 'evidence-neutral-qualification.v1',
  receiptId: '00000000-0000-4000-8000-000000000001', authoredBy: '1'.repeat(24), authoredAt: '2026-11-19T00:00:00.000Z',
  binding: { evidenceObjectId: 'claim', sourceId: 'source', ...neutralMaterial(evidence, source) }, facts })
const request = () => ({ requestKey: '00000000-0000-4000-8000-000000000002', expectedStateVersion: 'rsv2:00000000-0000-4000-8000-000000000003',
  expectedUpdatedAt: '2026-11-19T00:00:00.000Z', expectedQualificationHash: null,
  ...Object.fromEntries(Object.entries(neutralMaterial(evidence, source)).map(([key, value]) => [`expected${key[0].toUpperCase()}${key.slice(1)}`, value])),
  facts, rationale: null })

describe('neutral authored qualification without admission meaning', () => {
  test('keeps absent records absent and explicit nullable facts unchanged', () => {
    expect(projectNeutralQualification(evidence)).toEqual({})
    expect(neutralFactsSchema.parse(facts)).toEqual(facts)
    expect(neutralRequestSchema.parse(request()).rationale).toBeNull()
    expect(neutralBindingCurrency(null, evidence, source)).toBe('ABSENT')
  })
  test('preserves historical, Unknown, limitations and plain text literally', () => {
    const value = { ...envelope(), facts: { ...facts, currentness: 'HISTORICAL', time: 'Unknown',
      limitations: '<script>alert("not HTML")</script>' } }
    expect(assertNeutralQualification({ ...evidence, neutralQualification: value })).toEqual(value)
  })
  test('a material change makes a structurally valid record stale without rewriting it', () => {
    const value = envelope(), row = { ...evidence, extractedFact: 'Changed assertion.', neutralQualification: value }
    expect(assertNeutralQualification(row)).toEqual(value)
    expect(neutralBindingCurrency(value, row, source)).toBe('STALE_MATERIAL')
    expect(neutralBindingCurrency(value, evidence, source)).toBe('MATCHES_CURRENT_MATERIAL')
  })
  test('material fingerprints exclude qualification itself', () => {
    expect(neutralMaterial({ ...evidence, neutralQualification: envelope() }, source)).toEqual(neutralMaterial(evidence, source))
  })
  test('source changes independently stale a record', () => {
    expect(neutralBindingCurrency(envelope(), evidence, { ...source, title: 'Changed source' })).toBe('STALE_MATERIAL')
  })
  test('preservation does not supply confidence or change the recorded statement', () => {
    const raw = { ...evidence, neutralQualification: envelope() }
    expect(preserveNeutralQualification(raw, evidence)).toEqual(raw)
    expect(raw).not.toHaveProperty('confidence')
  })
  test.each(['confidence', 'authenticity', 'reviewStatus', 'targetSectionKeys'])('rejects unapproved %s qualification facts', key => {
    expect(neutralFactsSchema.safeParse({ ...facts, [key]: 'AUTHORED' }).success).toBe(false)
  })
  test.each([null, { ...envelope(), extra: true }, { ...envelope(), binding: { ...envelope().binding, sourceId: 'foreign' } }])(
    'refuses malformed or mismatched qualification records', value => {
      expect(() => assertNeutralQualification({ ...evidence, neutralQualification: value })).toThrow()
    })
  test('rejects getters before accessing authored fields', () => {
    const value = envelope()
    Object.defineProperty(value, 'facts', { get: () => { throw new Error('Getter must not run') }, enumerable: true })
    expect(() => assertNeutralQualification({ ...evidence, neutralQualification: value })).toThrow('neutral qualification')
  })
  test.each(['', ' padded ', 'x'.repeat(2001)])('rejects invalid bounded currentness text', value => {
    expect(neutralFactsSchema.safeParse({ ...facts, currentness: value }).success).toBe(false)
  })
  test('requires explicit nulls instead of filling omitted facts', () => {
    const { time: _time, ...missing } = facts
    expect(neutralFactsSchema.safeParse(missing).success).toBe(false)
  })
  test('matches canonical sorted JSON hash without a signature claim', () => {
    expect(neutralHash({ b: 2, a: 1 })).toBe(`sha256:${createHash('sha256').update('{"a":1,"b":2}').digest('hex')}`)
  })
  test('does not weaken specialized CURRENT and target-bound requirements', () => {
    expect(draftQualificationFactsSchema.safeParse({ ...facts, currentness: 'HISTORICAL' }).success).toBe(false)
    expect(neutralEnvelopeSchema.safeParse(envelope()).success).toBe(true)
  })
})
