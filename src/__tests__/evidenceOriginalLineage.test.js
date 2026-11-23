import { describe, expect, test } from '@jest/globals'
import { createHash } from 'node:crypto'
import RuntimeEvidenceSource from '../models/RuntimeEvidenceSource.js'
import { originalIdentity, originalByteHash, assertOriginalContentReference } from '../services/evidenceOriginalContentContract.js'
import { sourceMaterialFingerprint } from '../services/sourceVerificationContext.js'
import { buildDiscoverySourceRegistry } from '../services/discoveryIntelligenceService.js'
import { createRuntimeStateLegacySourceRowSet } from '../services/runtimeStateLegacyMapper.js'
import { buildPublishedEvidenceMembershipManifest, evidenceMaterialHash } from '../services/runtimeEvidenceSnapshotContract.js'
import { assembleEvidencePackage } from '../services/evidencePackageContract.js'
import { buildSourceCapture, buildEvidenceSupport, sourceEvidenceHash } from '../services/sourceEvidenceContract.js'

// Metadata-only integration witnesses. These do not capture/store originals,
// exercise an adapter or establish permission, persistence or policy compliance.
const kinds = ['PUBLIC_URL', 'UPLOADED_FILE', 'EMAIL_TEXT', 'EMAIL_ATTACHMENT']
const scope = { customerId: '1'.repeat(24), tenantId: '2'.repeat(24), runtimeInstanceId: '3'.repeat(24), runtimeInstanceKey: 'original-lineage-unit' }
const stateVersion = 'rsv2:123e4567-e89b-42d3-a456-426614174000'
const at = '2026-11-19T10:00:00.000Z'
const content = 'A synthetic source statement remains unverified.'
const sourceFixture = (kind = 'PUBLIC_URL') => ({ sourceId: 'synthetic-source',
  sourceType: { PUBLIC_URL: 'WEBSITE', UPLOADED_FILE: 'UPLOADED_DOCUMENT', EMAIL_TEXT: 'EMAIL_TEXT', EMAIL_ATTACHMENT: 'EMAIL_ATTACHMENT' }[kind], title: 'Synthetic source',
  sourceRef: 'https://example.invalid/source', contentHash: sourceEvidenceHash(content), lineageRef: 'lineage:synthetic-source' })
const reference = (source, inputKind = 'PUBLIC_URL') => {
  const bytes = Buffer.from(`Synthetic ${inputKind} original bytes.`, 'utf8')
  const ref = { contractVersion: 'evidence-original-reference.v1', binding: { ...scope, revisionNumber: 1,
    sourceId: source.sourceId, sourceContentHash: source.contentHash, sourceLocator: source.sourceRef },
  inputKind, byteHash: originalByteHash(bytes), byteLength: bytes.length,
  acquiredAt: at, policy: { policyId: 'FS-006', policyVersion: '0.2', effectiveEnvironment: 'DEVELOPMENT_TEST',
    effectiveDate: '2026-11-19', policyHash: `sha256:${'b'.repeat(64)}`, retentionDays: 30 },
  parent: inputKind === 'EMAIL_ATTACHMENT' ? { sourceId: 'synthetic-email-parent', originalId: `original_${'c'.repeat(64)}`,
    byteHash: `sha256:${'d'.repeat(64)}` } : null }
  ref.originalId = originalIdentity(ref)
  return assertOriginalContentReference(ref, { source, scope })
}
const map = source => createRuntimeStateLegacySourceRowSet({
  legacyInput: { rawBsonBytes: 4096, sections: {}, evidencePack: { sourceRegistry: [source], evidenceObjects: [] },
    intelligenceGraph: { graphVersion: 'synthetic-unit', nodes: [], edges: [] } },
  scope, stateVersion, migrationReceiptId: '4'.repeat(24), migrationTimestamp: at,
})
const nativeSource = source => ({ ...scope, stateVersion, sourceStateVersion: stateVersion,
  sourceHash: `sha256:${'e'.repeat(64)}`, migrationReceiptId: '4'.repeat(24), current: true, ...source })
const runtime = { _id: scope.runtimeInstanceId, customerId: scope.customerId, tenantId: scope.tenantId,
  runtimeInstanceKey: scope.runtimeInstanceKey, stateVersion, revision: { revisionNumber: 1 }, packageId: '9'.repeat(24),
  packageKey: 'synthetic', packageVersion: '1', dependencyLockId: 'synthetic-lock', activationId: 'synthetic-activation', deploymentId: 'synthetic-deployment' }

describe('optional original reference through canonical source lineage', () => {
  test('keeps the prior absent-reference fingerprint bytes and registry/native shapes unchanged', () => {
    const source = sourceFixture()
    const oldMaterial = { contentHash: source.contentHash, lineageRef: source.lineageRef, sourceId: source.sourceId,
      sourceRef: source.sourceRef, sourceType: source.sourceType, title: source.title }
    const oldFingerprint = `sha256:${createHash('sha256').update(JSON.stringify(oldMaterial)).digest('hex')}`
    expect(sourceMaterialFingerprint(source)).toBe(oldFingerprint)
    expect(buildDiscoverySourceRegistry({ sourceRegistry: [source] })[0]).not.toHaveProperty('originalContentRef')
    expect(buildDiscoverySourceRegistry({ sources: [source] })[0]).not.toHaveProperty('originalContentRef')
    expect(map(source).rows.evidenceSources[0]).not.toHaveProperty('originalContentRef')
    expect(new RuntimeEvidenceSource(nativeSource(source)).toObject()).not.toHaveProperty('originalContentRef')
  })

  test.each(kinds)('preserves %s metadata through both registry paths, native mapping and model without adding evidence', kind => {
    const source = sourceFixture(kind), ref = reference(source, kind)
    source.originalContentRef = ref
    const before = JSON.stringify(source)
    expect(buildDiscoverySourceRegistry({ sourceRegistry: [source] })[0].originalContentRef).toEqual(ref)
    expect(buildDiscoverySourceRegistry({ sources: [source] })[0].originalContentRef).toEqual(ref)
    const mapped = map(source)
    expect(mapped.rows.evidenceSources[0].originalContentRef).toEqual(ref)
    expect(mapped.rows.evidenceObjects).toEqual([])
    expect(mapped.rows.sections).toEqual([])
    const document = new RuntimeEvidenceSource(nativeSource(source))
    expect(document.validateSync()).toBeUndefined()
    expect(document.toObject().originalContentRef).toEqual(ref)
    expect(JSON.stringify(source)).toBe(before)
  })

  test.each(['null', 'extra', 'source mismatch'])('rejects a present %s reference instead of dropping it', mode => {
    const source = sourceFixture(), ref = reference(source)
    if (mode === 'source mismatch') {
      ref.binding.sourceId = 'foreign-source'; ref.originalId = originalIdentity(ref)
    }
    source.originalContentRef = mode === 'null' ? null : mode === 'extra' ? { ...ref, deleted: true } : ref
    for (const operation of [() => sourceMaterialFingerprint(source),
      () => buildDiscoverySourceRegistry({ sourceRegistry: [source] }),
      () => buildDiscoverySourceRegistry({ sources: [source] }), () => map(source)]) {
      expect(operation).toThrow(expect.objectContaining({ status: 409 }))
    }
    expect(new RuntimeEvidenceSource(nativeSource(source)).validateSync().errors).toHaveProperty('originalContentRef')
  })

  test('rejects a foreign tenant at the native mapping/model boundary without adding scope semantics to unscoped normalization', () => {
    const source = sourceFixture(), ref = reference(source)
    ref.binding.tenantId = 'f'.repeat(24); ref.originalId = originalIdentity(ref)
    source.originalContentRef = ref
    expect(() => map(source)).toThrow(expect.objectContaining({ status: 409, code: 'EVIDENCE_ORIGINAL_SCOPE_INVALID' }))
    expect(new RuntimeEvidenceSource(nativeSource(source)).validateSync().errors).toHaveProperty('originalContentRef')
  })

  test.each(kinds)('binds %s original metadata to source material and package ledger/register without granting section support', kind => {
    const source = sourceFixture(kind)
    source.sourceCapture = buildSourceCapture({ sourceId: source.sourceId, originalContentHash: source.contentHash,
      captureText: content, adapter: 'synthetic-unit-metadata', extractionMethod: 'SYNTHETIC_TEXT', capturedAt: at, inputIndex: 0 })
    const evidence = { ...nativeSource({}), _id: '6'.repeat(24), evidenceObjectId: 'synthetic-evidence', sourceId: source.sourceId,
      reviewStatus: 'ACCEPTED', extractedFact: content, lineageRef: source.lineageRef, validationStatus: 'UNVALIDATED',
      evidenceSupport: buildEvidenceSupport({ captureText: content, exactSegment: content, sourceCapture: source.sourceCapture }) }
    const legacy = { ...nativeSource(source), _id: '5'.repeat(24) }
    const owner = { ...legacy, originalContentRef: reference(source, kind) }
    expect(evidenceMaterialHash(owner)).not.toBe(evidenceMaterialHash(legacy))
    expect(sourceMaterialFingerprint(owner)).not.toBe(sourceMaterialFingerprint(legacy))
    const membership = buildPublishedEvidenceMembershipManifest({ runtime, sources: [owner], evidence: [evidence], sections: [] })
    expect(membership.sources[0].materialHash).toBe(evidenceMaterialHash(owner))
    expect(membership.sections).toEqual([])
    const output = assembleEvidencePackage({ membership, evidence: [evidence], sources: [owner] })
    expect(output.qualificationLedger[0].originalContentRef).toEqual(owner.originalContentRef)
    expect(output.evidenceRegister[0].originalContentRef).toEqual(owner.originalContentRef)
    expect(output.qualificationLedger[0].certainty).toBeNull()
    expect(output.baseline.classification).toBe('QUALIFIED_SOURCE_ASSERTIONS_NOT_CUSTOMER_CONFIRMED_TRUTH')
    expect(evidence).not.toHaveProperty('originalContentRef')
    const legacyMembership = buildPublishedEvidenceMembershipManifest({ runtime, sources: [legacy], evidence: [evidence], sections: [] })
    const oldOutput = assembleEvidencePackage({ membership: legacyMembership, evidence: [evidence], sources: [legacy] })
    expect(oldOutput.qualificationLedger[0]).not.toHaveProperty('originalContentRef')
    expect(oldOutput.evidenceRegister[0]).not.toHaveProperty('originalContentRef')
  })
})
