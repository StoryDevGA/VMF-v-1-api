import { test, expect } from '@jest/globals'
import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import mongoose from 'mongoose'
import { assembleEvidencePackage, evidencePackageOutput, packageHash } from '../services/evidencePackageContract.js'
import { buildPublishedEvidenceMembershipManifest } from '../services/runtimeEvidenceSnapshotContract.js'
import { neutralMaterial, neutralHash } from '../services/evidenceNeutralQualificationContract.js'
import { originalIdentity, originalByteHash } from '../services/evidenceOriginalContentContract.js'

const golden = JSON.parse(readFileSync(new URL('./fixtures/evidencePackageFixture.json', import.meta.url)))
const fixture = ({ neutral = true, mapped = false } = {}) => {
  const runtime = { _id: new mongoose.Types.ObjectId(), customerId: new mongoose.Types.ObjectId(), tenantId: new mongoose.Types.ObjectId(),
    runtimeInstanceKey: 'generic-package-example', revision: { revisionNumber: 1 }, stateVersion: `rsv2:${randomUUID()}`,
    packageId: new mongoose.Types.ObjectId(), packageKey: 'existing-fixture', packageVersion: '1.0.0',
    dependencyLockId: 'fixture-lock', activationId: 'fixture-activation', deploymentId: 'fixture-deployment' }
  const native = { customerId: runtime.customerId, tenantId: runtime.tenantId, runtimeInstanceId: runtime._id, current: true,
    runtimeInstanceKey: runtime.runtimeInstanceKey, stateVersion: runtime.stateVersion, sourceStateVersion: runtime.stateVersion,
    sourceHash: `sha256:${'b'.repeat(64)}` }
  const sources = [{ ...JSON.parse(JSON.stringify(golden.source)), ...native, _id: new mongoose.Types.ObjectId() }]
  const evidence = golden.evidence.map(row => ({ ...JSON.parse(JSON.stringify(row)), ...native, _id: new mongoose.Types.ObjectId(), reviewStatus: 'ACCEPTED' }))
  const facts = { scope: 'Authored example only.', currentness: 'Historical; present applicability unknown.', time: null,
    historicalContext: 'Retained source statement.', attribution: null, permittedStatement: null,
    permittedInterpretation: 'Quote with attribution only.', prohibitedInterpretation: 'No customer-truth inference.', limitations: 'No independent verification.' }
  const neutralQualifications = {}
  if (neutral) {
    const row = evidence[0], qualification = { contractVersion: 'evidence-neutral-qualification.v1', receiptId: randomUUID(),
      authoredBy: String(new mongoose.Types.ObjectId()), authoredAt: '2026-11-20T12:00:00.000Z',
      binding: { evidenceObjectId: row.evidenceObjectId, sourceId: row.sourceId, ...neutralMaterial(row, sources[0]) }, facts }
    row.neutralQualification = qualification
    const body = { scope: { customerId: String(runtime.customerId), tenantId: String(runtime.tenantId), runtimeInstanceId: String(runtime._id),
      runtimeInstanceKey: runtime.runtimeInstanceKey, revisionNumber: 1, evidenceObjectId: row.evidenceObjectId, sourceId: row.sourceId },
    qualification, qualificationHash: neutralHash(qualification), rationale: 'Recorded note preserved exactly.' }
    // Pure assembly fixture only. Real receipt signing is checked by the isolated service cases.
    neutralQualifications[row.evidenceObjectId] = { qualification, bindingCurrency: 'MATCHES_CURRENT_MATERIAL',
      receipt: { receiptId: qualification.receiptId, auditVerified: true, body, bodyHash: neutralHash(body) } }
  }
  const sections = mapped ? [{ ...native, _id: new mongoose.Types.ObjectId(), sectionKey: 'generic_recorded_section',
    sectionDetail: { accepted: { evidenceRefs: [evidence[0].evidenceObjectId] } } }] : []
  const input = { evidence, sources, neutralQualifications }
  const bind = () => { input.membership = buildPublishedEvidenceMembershipManifest({ runtime, sources, evidence, sections }) }
  bind(); return { input, runtime, facts, bind }
}

test('qualified package preserves all neutral facts and rationale, exact source observations, empty analytics and unmapped status', () => {
  const { input, facts } = fixture(), before = JSON.stringify(input), result = assembleEvidencePackage(input), row = result.qualificationLedger[0]
  expect(row.recordedNeutralQualification.facts).toEqual(facts)
  expect(row.neutralQualificationReceipt.body.rationale).toBe('Recorded note preserved exactly.')
  expect(row).toMatchObject({ currentness: facts.currentness, certainty: null, permittedInterpretation: facts.permittedInterpretation,
    mappingStatus: 'UNASSIGNED / MAPPING_NOT_ESTABLISHED', sectionKeys: [] })
  expect(row.unknowns).toContainEqual({ field: 'sectionMapping', reason: 'MAPPING_NOT_ESTABLISHED' })
  expect(result.analysis.patterns).toEqual([]); expect(result.analysis.hypotheses).toEqual([])
  expect(result.baseline.statements[0].statement).toBe(row.exactExcerpt)
  expect(result.baseline.statements[0].qualificationReceiptId).toBe(row.recordedNeutralQualification.receiptId)
  expect(result.membershipReference.membershipHash).toBe(packageHash(input.membership))
  expect(result.outputHash).toBe(packageHash(evidencePackageOutput(result)))
  expect(JSON.stringify(input)).toBe(before)
})

test('absent qualification and recorded extraction confidence never establish certainty', () => {
  const { input, bind } = fixture({ neutral: false }); input.evidence[0].confidence = { level: 'SOURCE_BACKED', score: 72 }; bind()
  const row = assembleEvidencePackage(input).qualificationLedger[0]
  expect(row.recordedNeutralQualification).toBeNull(); expect(row.certainty).toBeNull()
  expect(row.recordedConfidence).toEqual(input.evidence[0].confidence)
  expect(row.currentness).toBeNull(); expect(row.unknowns).toContainEqual({ field: 'certainty', reason: 'NOT_RECORDED' })
})

test('stale material retains authored historical record but does not apply its current projection', () => {
  const { input, bind } = fixture(), row = input.evidence[0]
  row.extractedFact += ' Material changed.'; input.neutralQualifications[row.evidenceObjectId].bindingCurrency = 'STALE_MATERIAL'; bind()
  const output = assembleEvidencePackage(input).qualificationLedger[0]
  expect(output.recordedNeutralQualification).toEqual(row.neutralQualification)
  expect(output).toMatchObject({ bindingCurrency: 'STALE_MATERIAL', currentness: null, scope: null, permittedInterpretation: null })
})

test.each(['null', 'malformed', 'wrong-evidence', 'missing-receipt', 'wrong-tenant', 'bad-receipt-hash'])('refuses unsupported neutral qualification: %s', kind => {
  const { input, bind } = fixture(), row = input.evidence[0], proof = input.neutralQualifications[row.evidenceObjectId]
  if (kind === 'null') row.neutralQualification = null
  if (kind === 'malformed') row.neutralQualification.facts.extra = true
  if (kind === 'wrong-evidence') row.neutralQualification.binding.evidenceObjectId = 'foreign'
  if (kind === 'missing-receipt') delete input.neutralQualifications[row.evidenceObjectId]
  if (kind === 'wrong-tenant') { proof.receipt.body.scope.tenantId = String(new mongoose.Types.ObjectId()); proof.receipt.bodyHash = neutralHash(proof.receipt.body) }
  if (kind === 'bad-receipt-hash') proof.receipt.bodyHash = `sha256:${'a'.repeat(64)}`
  bind(); expect(() => assembleEvidencePackage(input)).toThrow()
})

test.each(['changed-material', 'duplicate', 'pending', 'wrong-source', 'changed-source'])('refuses changed or unsupported membership: %s', kind => {
  const { input } = fixture({ neutral: false })
  if (kind === 'changed-material') input.evidence[0].extractedFact += ' changed'
  if (kind === 'duplicate') input.evidence[1] = input.evidence[0]
  if (kind === 'pending') input.evidence[0].reviewStatus = 'PENDING'
  if (kind === 'wrong-source') input.evidence[0].sourceId = 'foreign'
  if (kind === 'changed-source') input.sources[0].sourceRef = 'https://changed.invalid/'
  expect(() => assembleEvidencePackage(input)).toThrow()
})

test('uses only explicit section mappings and preserves maintained contradiction meaning', () => {
  const { input } = fixture({ mapped: true }), ids = input.evidence.slice(0, 2).map(row => row.evidenceObjectId)
  input.contradictions = [{ id: 'recorded-contradiction', status: 'CONFIRMED', rationale: 'Recorded disposition only.', evidenceIds: ids }]
  const result = assembleEvidencePackage(input)
  expect(result.qualificationLedger[0].sectionKeys).toEqual(['generic_recorded_section'])
  expect(result.analysis.contradictions).toEqual(input.contradictions)
  input.contradictions[0].evidenceIds[1] = 'outside-membership'
  expect(() => assembleEvidencePackage(input)).toThrow()
})

test('legacy hash input remains exact and unknown content versions fail closed', () => {
  const legacy = { qualificationLedger: [], evidenceRegister: [], baseline: { statements: [] }, analysis: {}, warnings: [] }
  expect(evidencePackageOutput(legacy)).toEqual(legacy)
  expect(() => evidencePackageOutput({ ...legacy, contentVersion: 'unsupported' })).toThrow()
})

test('neutral unknowns never borrow specialised draft facts; both authored records remain visible', () => {
  const { input, bind } = fixture(), row = input.evidence[0], neutral = row.neutralQualification
  for (const key of Object.keys(neutral.facts)) neutral.facts[key] = null
  row.draftQualification = { contractVersion: 'evidence-draft-qualification.v1', authoredBy: neutral.authoredBy, authoredAt: neutral.authoredAt,
    binding: { ...neutral.binding, sourceSectionKeys: ['recorded_original_context'], targetSectionKeys: ['recorded_target'],
      targetReceiptFingerprint: 'a'.repeat(64) },
    facts: { claimStatus: 'SOURCE_PRESENTED', classification: 'CUSTOMER_EVIDENCE', currentness: 'CURRENT', sourceLocation: 'Recorded source location',
      scope: 'Draft-specific scope', time: 'Recorded draft period', attribution: 'Recorded source', permittedStatement: row.extractedFact,
      permittedInterpretation: 'EXACT_STATEMENT_ONLY', confidenceWarnings: [], blockedStrongerClaim: ['No stronger claim'], proofDependency: [],
      proofOrderDisposition: 'NOT_ESTABLISHED', proofOrder: [], proofRequirementCodes: [], evidenceRequiredToSubstantiate: ['Independent evidence needed'] } }
  const proof = input.neutralQualifications[row.evidenceObjectId]
  proof.receipt.body.qualificationHash = neutralHash(neutral); proof.receipt.bodyHash = neutralHash(proof.receipt.body); bind()
  const output = assembleEvidencePackage(input).qualificationLedger[0]
  expect(output.currentness).toBeNull(); expect(output.scope).toBeNull()
  expect(output.recordedQualification).toEqual(row.draftQualification)
  expect(output.recordedNeutralQualification).toEqual(neutral)
})

test.each(['PUBLIC_URL', 'UPLOADED_FILE'])('preserves existing %s original-content metadata and capture Run/Attempt links', inputKind => {
  const { input, runtime, bind } = fixture({ neutral: false }), source = input.sources[0]
  if (inputKind === 'UPLOADED_FILE') source.sourceType = 'UPLOADED_DOCUMENT'
  const reference = { contractVersion: 'evidence-original-reference.v1', binding: { customerId: String(runtime.customerId),
    tenantId: String(runtime.tenantId), runtimeInstanceId: String(runtime._id), runtimeInstanceKey: runtime.runtimeInstanceKey,
    revisionNumber: 1, sourceId: source.sourceId, sourceContentHash: source.contentHash, sourceLocator: source.sourceRef },
    inputKind, byteHash: originalByteHash(Buffer.from('Metadata fixture only; no acquisition or original storage claim.')), byteLength: Buffer.byteLength('Metadata fixture only; no acquisition or original storage claim.'),
    acquiredAt: '2026-11-19T12:00:00.000Z', policy: { policyId: 'FS-006', policyVersion: '0.2', effectiveEnvironment: 'DEVELOPMENT_TEST',
      effectiveDate: '2026-11-19', policyHash: `sha256:${'b'.repeat(64)}`, retentionDays: 30 }, parent: null }
  reference.originalId = originalIdentity(reference); source.originalContentRef = reference; bind()
  const result = assembleEvidencePackage(input)
  expect(result.qualificationLedger[0].originalContentRef).toEqual(reference)
  expect(result.evidenceRegister[0].originalContentRef).toEqual(reference)
  expect(result.qualificationLedger[0].captureReceipt).toEqual(source.sourceCapture.captureReceipt)
})
