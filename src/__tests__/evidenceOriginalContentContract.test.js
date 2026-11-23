import { expect, test } from '@jest/globals'
import fs from 'node:fs'
import { assertOriginalContentReference, projectOriginalContentReference, decodeOriginalInput, originalByteHash,
  originalHash, originalIdentity, ORIGINAL_CHUNK_BYTES } from '../services/evidenceOriginalContentContract.js'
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
