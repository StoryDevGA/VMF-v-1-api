import { expect, test } from '@jest/globals'
import fs from 'node:fs'
import { assertOriginalContentReference, projectOriginalContentReference, decodeOriginalInput, originalByteHash,
  originalHash, originalIdentity, nativeOriginalPolicyReference, ORIGINAL_CHUNK_BYTES } from '../services/evidenceOriginalContentContract.js'
import { resolveOriginalFixturePolicy } from '../config/evidenceOriginalContentPolicy.js'
const fixture = JSON.parse(fs.readFileSync(new URL('./fixtures/evidenceOriginalContentFixture.json', import.meta.url), 'utf8'))
const binding = { customerId: '111111111111111111111111', tenantId: '222222222222222222222222',
  runtimeInstanceId: '333333333333333333333333', runtimeInstanceKey: 'original-fixture', revisionNumber: 1,
  sourceId: 'source-one', sourceContentHash: null, sourceLocator: 'fixture://source' }
const policy = { ...fixture.policy, policyHash: originalHash(fixture.policy) }
delete policy.contractVersion; delete policy.productPolicy
const make = (kind = 'UPLOADED_FILE') => {
  const row = { binding, inputKind: kind, byteHash: originalByteHash(Buffer.from('fixture')), byteLength: 7 }
  const parent = kind === 'EMAIL_ATTACHMENT' ? { sourceId: 'parent', originalId: `original_${'a'.repeat(64)}`, byteHash: row.byteHash } : null
  return { contractVersion: 'evidence-original-reference.v1', originalId: originalIdentity(row), ...row,
    acquiredAt: '2026-11-19T10:00:00.000Z', policy, parent }
}
test.each(fixture.inputs)('preserves exact supplied $kind bytes', item => {
  const bytes = item.text !== undefined ? Buffer.from(item.text.repeat(item.repeatCount ?? 1), 'utf8') : Buffer.from(item.contentBase64, 'base64')
  const input = item.kind === 'EMAIL_TEXT' ? { kind: item.kind, text: item.text } : { kind: item.kind, contentBase64: bytes.toString('base64'),
    ...(item.parentKey ? { parent: { sourceId: 'parent', originalId: `original_${'a'.repeat(64)}`, byteHash: originalByteHash(bytes) } } : {}) }
  const result = decodeOriginalInput(input)
  expect(result.bytes).toEqual(bytes); expect(result.byteHash).toBe(originalByteHash(bytes))
})
test('identity excludes request, first capture time and policy, but includes scope/source/kind/raw hash', () => {
  const ref = make()
  expect(originalIdentity({ ...ref, acquiredAt: '2026-12-01T00:00:00.000Z', policy: { ...policy, policyVersion: 'different' } })).toBe(ref.originalId)
  expect(originalIdentity({ ...ref, byteHash: originalByteHash(Buffer.from('changed')) })).not.toBe(ref.originalId)
  expect(originalIdentity({ ...ref, binding: { ...binding, sourceId: 'different' } })).not.toBe(ref.originalId)
})
test('strict reference binding is conditional and does not confuse native sourceHash with source contentHash', () => {
  const source = { sourceId: binding.sourceId, sourceRef: binding.sourceLocator, sourceHash: `sha256:${'f'.repeat(64)}` }
  expect(projectOriginalContentReference(source)).toEqual({})
  const ref = make()
  expect(assertOriginalContentReference(ref, { source, scope: binding })).toEqual(ref)
  expect(projectOriginalContentReference({ ...source, originalContentRef: ref })).toEqual({ originalContentRef: ref })
  expect(() => assertOriginalContentReference(ref, { source: { ...source, contentHash: `sha256:${'f'.repeat(64)}` } })).toThrow()
  expect(() => assertOriginalContentReference(ref, { scope: { tenantId: '444444444444444444444444' } })).toThrow()
})
test.each([null, { ...make(), injected: true }, { ...make(), acquiredAt: 'invented' }, { ...make(), originalId: `original_${'f'.repeat(64)}` },
  { ...make(), binding: { ...binding, sourceLocator: '' } }, { ...make(), policy: { ...policy, policyId: 'invented' } },
  { ...make(), policy: { ...policy, policyVersion: 'invented' } }])('refuses malformed reference %#', value => {
  expect(() => assertOriginalContentReference(value)).toThrow()
})
test.each([{ kind: 'EMAIL_TEXT', text: '\ud800' }, { kind: 'UPLOADED_FILE', contentBase64: 'YQ' },
  { kind: 'UPLOADED_FILE', contentBase64: 'YQ==', rights: true }, { kind: 'EMAIL_ATTACHMENT', contentBase64: 'YQ==' }])('refuses forged or nonexact input %#', value => {
  expect(() => decodeOriginalInput(value)).toThrow()
})
test('explicit trusted Dev/Test profile is required; a caller cannot activate customer or Production policy', () => {
  const request = { actorUserId: '555555555555555555555555', binding, inputKind: 'UPLOADED_FILE', byteHash: make().byteHash }
  const profile = { ...request, retain: true, read: true, rightsEvidence: 'SELF_AUTHORED_SYNTHETIC_QA_FIXTURE' }
  const values = { APP_ENV: 'development', NODE_ENV: 'test', FS006_ORIGINAL_FIXTURE_ENABLED: 'true',
    FS006_ORIGINAL_FIXTURE_POLICY: JSON.stringify({ ...fixture.policy, profiles: [profile] }) }
  expect(resolveOriginalFixturePolicy(request, values).profile.retain).toBe(true)
  for (const patch of [{ APP_ENV: 'production' }, { NODE_ENV: 'production' }, { FS006_ORIGINAL_FIXTURE_ENABLED: 'false' }, { FS006_ORIGINAL_FIXTURE_POLICY: '{}' }]) {
    expect(() => resolveOriginalFixturePolicy(request, { ...values, ...patch })).toThrow()
  }
})
test('chunk ceiling represents the existing forty-megabyte upload ceiling within 160 bounded chunks', () => {
  expect(Math.ceil(40000000 / ORIGINAL_CHUNK_BYTES)).toBeLessThanOrEqual(160)
})

const nativeReference = () => {
  const ref = make('PUBLIC_URL')
  ref.binding = { ...binding, sourceLocator: 'https://unit.example/', sourceContentHash: originalByteHash(Buffer.from('unit html')) }
  const capture = { contractVersion: 'source-capture.v1', sourceId: binding.sourceId,
    originalContentHash: ref.binding.sourceContentHash, captureTextHash: originalByteHash(Buffer.from('unit text')), textLength: 9,
    coordinateSystem: 'UTF16_CODE_UNIT', captureScope: 'NORMALIZED_EXTRACTED_TEXT_ONLY', adapter: 'website-html-fetch-v1',
    extractionMethod: 'DECODED_HTML_STRIPPED_TEXT', capturedAt: '2026-11-24T12:00:00.000Z',
    captureReceipt: { contractVersion: 'source-capture-receipt.v1', operation: 'WEBSITE_DECODED_TEXT_CAPTURE', status: 'SUCCEEDED',
      runId: '11111111-1111-4111-8111-111111111111', attemptId: '22222222-2222-4222-8222-222222222222', inputIndex: 0 } }
  const grant = { owner: 'PRODUCT_GOVERNANCE', scope: { customerId: binding.customerId, tenantId: binding.tenantId },
    url: ref.binding.sourceLocator, policyId: 'UNIT_ONLY', policyVersion: '1', reference: 'Unit test only',
    kind: 'PUBLISHER_TERMS', decision: 'ALLOWED', legalStatus: 'CONFIRMED', retentionAllowed: true,
    recordedAt: '2026-11-24T11:00:00.000Z', reviewBy: '2026-11-24T13:00:00.000Z',
    attribution: { publisher: 'Unit publisher', licenceUrl: 'https://unit.example/licence', statement: 'Unit attribution' } }
  ref.policy = nativeOriginalPolicyReference({ ...ref, grant, capture })
  ref.originalId = originalIdentity(ref)
  return ref
}
test('native reference binds full authority and capture without changing legacy absence', () => {
  const ref = nativeReference()
  expect(assertOriginalContentReference(ref)).toEqual(ref)
  expect(Buffer.byteLength(JSON.stringify(ref))).toBeLessThanOrEqual(8192)
  expect(assertOriginalContentReference(make()).policy).not.toHaveProperty('nativeResearch')
  const source = { sourceId: ref.binding.sourceId, contentHash: ref.binding.sourceContentHash,
    sourceRef: ref.binding.sourceLocator, sourceCapture: ref.policy.nativeResearch.capture }
  expect(assertOriginalContentReference(ref, { source })).toEqual(ref)
  expect(() => assertOriginalContentReference(ref, { source: { ...source, sourceCapture: { ...source.sourceCapture, textLength: 10 } } })).toThrow()
})
test.each([
  ref => { ref.policy.nativeResearch.grant.attribution.statement = 'Changed' },
  ref => { ref.policy.nativeResearch.grant.url = 'https://other.example/' },
  ref => { ref.policy.nativeResearch.grant.scope.tenantId = '4'.repeat(24) },
  ref => { ref.policy.nativeResearch.grant.retentionAllowed = false },
  ref => { ref.policy.nativeResearch.grant.reviewBy = ref.policy.nativeResearch.capture.capturedAt },
  ref => { ref.policy.nativeResearch.capture.captureReceipt.runId = null },
  ref => { ref.byteHash = originalByteHash(Buffer.from('changed')); ref.originalId = originalIdentity(ref) },
  ref => { ref.policy.nativeResearch.capture.extra = true },
])('rejects altered native certificate %#', mutate => {
  const ref = nativeReference(); mutate(ref)
  expect(() => assertOriginalContentReference(ref)).toThrow()
})
