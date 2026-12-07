import { makeSs040Fixture } from './ss040EvidenceToMeaningFixtures.js'
import { assembleOutcomeEvidenceInventory } from '../../utils/outcomeEvidenceSnapshot.js'
import { buildEvidenceMembershipBody, evidenceMaterialHash, membershipHash } from '../../services/runtimeEvidenceSnapshotContract.js'
import { buildSourceCapture, buildEvidenceSupport, sourceEvidenceHash } from '../../services/sourceEvidenceContract.js'
import { originalIdentity, webResearchOriginalPolicyReference } from '../../services/evidenceOriginalContentContract.js'
import { generateChecksum } from '../../services/governanceAudit/checksumService.js'
import { EVIDENCE_TO_DRAFT_INPUT_VERSION } from '../../services/outcomeEvidenceToDraftContractService.js'

// Invented material exclusively for pure unit tests. No network or persistence.
export const makeNativeSourceAssertionFixture = async ({ exactWhitespace = false, assertionCount = 2,
  quotePadding = 0, reviewPadding = 0, runtimeOverrides = {} } = {}) => {
  const oid = number => String(number).padStart(24, '0'), at = '2026-11-27T10:00:00.000Z'
  const runtime = { _id: oid(1), id: oid(1), customerId: oid(2), tenantId: oid(3), runtimeInstanceKey: 'native-source-unit',
    runtimeType: 'VALUE_NARRATIVE', status: 'LOCKED', revision: { revisionNumber: 1 }, packageId: oid(4),
    packageKey: 'unit-package', packageVersion: '1.0', dependencyLockId: 'unit-lock', activationId: 'unit-activation',
    deploymentId: 'unit-deployment', stateVersion: 'rsv2:00000000-0000-4000-8000-000000000001', ...runtimeOverrides }
  const scope = { customerId: runtime.customerId, tenantId: runtime.tenantId, runtimeInstanceId: runtime.id,
    runtimeInstanceKey: runtime.runtimeInstanceKey, stateVersion: runtime.stateVersion }
  const common = { ...scope, sourceStateVersion: runtime.stateVersion, current: true,
    sourceHash: `sha256:${'a'.repeat(64)}`, migrationReceiptId: oid(5) }
  const input = makeSs040Fixture({ required: ['Response purpose', 'Source statements', 'Limitations'] })
  input.composition.contractVersion = EVIDENCE_TO_DRAFT_INPUT_VERSION
  input.composition.runtimeBinding.runtimeInstanceId = runtime.id
  input.composition.requestBinding.originalRequest = 'Summarise only the captured source and retain the known limitations.'
  const runId = '00000000-0000-4000-8000-000000000021', attemptId = '00000000-0000-4000-8000-000000000022'
  const contentHash = sourceEvidenceHash('UNIT ORIGINAL BYTES')
  const quotes = (assertionCount === 2 ? [exactWhitespace ? '  Unit organisation publishes\npublic reference information.  '
    : 'Unit organisation publishes public reference information.', 'Its online service accepts reference documents.']
    : Array.from({ length: assertionCount }, (_, index) => `Unit source assertion ${index + 1} describes a separate public reference service.`))
    .map(value => quotePadding ? `${value} ${'Invented unit source text. '.repeat(100).slice(0, quotePadding)}` : value)
  const captureText = quotes.join('\n\n')
  const capture = buildSourceCapture({ sourceId: 'source-unit', originalContentHash: contentHash, captureText,
    adapter: 'website-html-fetch-v1', extractionMethod: 'DECODED_HTML_STRIPPED_TEXT', capturedAt: at,
    inputIndex: 0, runId, attemptId, operation: 'WEBSITE_DECODED_TEXT_CAPTURE' })
  const source = { ...common, _id: oid(6), sourceId: 'source-unit', sourceType: 'WEBSITE', label: 'Unit public source',
    sourceRef: 'https://example.org/unit', contentHash, sourceCapture: capture }
  const binding = { ...scope, revisionNumber: 1, sourceId: source.sourceId, sourceContentHash: contentHash,
    sourceLocator: source.sourceRef }; delete binding.stateVersion
  const original = { binding, inputKind: 'PUBLIC_URL', byteHash: contentHash }
  source.originalContentRef = { contractVersion: 'evidence-original-reference.v1', ...original,
    originalId: originalIdentity(original), byteLength: 19, acquiredAt: at,
    policy: webResearchOriginalPolicyReference({ ...original, webResearch: { runId, attemptId, captureAuditId: oid(20),
      capture, access: { observed: 'PUBLIC_ACCESS', licence: 'UNKNOWN', reference: null, attribution: null } } }), parent: null }
  const evidence = quotes.map((quote, index) => ({ ...common, _id: oid(7 + index),
    evidenceObjectId: `evidence-unit-${index}`, sourceId: source.sourceId, lineageRef: `lineage:source-unit:${index}`,
    extractedFact: quote.trim().replace(/\s+/g, ' '), reviewStatus: 'ACCEPTED', validationStatus: 'VALIDATED', materiality: 'HIGH', materialityScore: 0.75,
    acceptedBy: oid(9), acceptanceTimestamp: at, reviewRationale: 'Unit review accepts attributed source assertions only.'
      + (reviewPadding ? ` ${'Invented unit qualification; independent verification is not recorded. '.repeat(100).slice(0, reviewPadding)}` : ''),
    evidenceSupport: buildEvidenceSupport({ captureText, exactSegment: quote, sourceCapture: capture,
      statementOrigin: 'MODEL_SELECTED_EXACT_SOURCE_PASSAGE' }) }))
  const section = { ...common, _id: oid(10), sectionKey: 'customer_context', sectionDetail: {
    accepted: { supportingEvidenceRefs: evidence.map(row => row.evidenceObjectId) } } }
  const lockTruthRecord = { snapshotId: 'unit-truth-lock', snapshotHash: 'b'.repeat(64), snapshotAt: at,
    contractVersion: 'runtime-truth-snapshot-v1', actionKey: 'LOCK_RECORD' }
  const body = buildEvidenceMembershipBody({ runtime, lockTruthRecord, evidence, sources: [source], sections: [section] })
  const frozenMembership = { snapshotId: 'evidence_snapshot_00000000-0000-4000-8000-000000000023', membershipHash: membershipHash(body), body }
  const member = body.sections[0]
  const rows = { evidence, sources: [source] }
  const assembled = await assembleOutcomeEvidenceInventory({ scope, frozenMembership,
    sections: [{ sectionKey: section.sectionKey, references: section.sectionDetail.accepted.supportingEvidenceRefs,
      storedSectionHash: generateChecksum(section), storageId: section._id, materialHash: evidenceMaterialHash(section) }],
    readPage: async (kind, after, limit) => rows[kind].filter(row => !after || row._id > after).slice(0, limit),
    count: async kind => rows[kind].length, validateRows: () => {} })
  const manifest = { policy: 'revision-evidence-contradiction-decisions.v1', refreshNeeded: false,
    binding: { contractVersion: 'review-population-membership.v1', ...scope, rootRuntimeInstanceKey: runtime.runtimeInstanceKey, revisionNumber: 1 },
    evidence: evidence.map(row => { const { exactExcerpt: _excerpt, ...support } = row.evidenceSupport
      return { id: row.evidenceObjectId, sourceId: row.sourceId, status: row.reviewStatus, basisHash: 'c'.repeat(64),
        support, decision: { status: 'ACCEPTED', reviewerId: row.acceptedBy, reviewedAt: row.acceptanceTimestamp, rationale: row.reviewRationale } } }),
    sources: [{ id: source.sourceId, basisHash: 'd'.repeat(64), sourceRef: source.sourceRef, contentHash,
      capture, originalContentRef: source.originalContentRef }], contradictions: [] }
  delete manifest.binding.stateVersion
  const receipt = { receiptId: '00000000-0000-4000-8000-000000000024', completedAt: at, actorUserId: oid(9), authority: 'VMF_UPDATE',
    rationale: 'Unit explicit Review completion.', populationHash: generateChecksum(manifest), populationPolicy: manifest.policy,
    observedStateVersion: runtime.stateVersion, auditId: oid(12), auditSignatureVersion: 3, currency: 'CURRENT' }
  input.sourceSnapshot = { evidenceObjects: assembled.evidenceObjects, sourceRegistry: assembled.sourceRegistry,
    inventoryReceipt: assembled.receipt, discoveryHealth: { contradictionCandidates: [] },
    nativeReviewMembership: { contractVersion: 'native-outcome-review-membership.v1', scope, receipt, manifest } }
  input.composition.businessFactLedger = { facts: [], omitted: [], contradictions: [] }
  return { input, runtime, evidence, source, receipt, manifest, scope }
}
