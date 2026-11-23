import { membershipHash, membershipJson, evidenceMaterialHash, assertPublishedEvidenceMembershipManifest } from './runtimeEvidenceSnapshotContract.js'
import { validateEvidenceSupport, validateSourceCapture } from './sourceEvidenceContract.js'
import { assertEvidenceDraftQualification } from './evidenceDraftQualification.js'
import { projectOriginalContentReference } from './evidenceOriginalContentContract.js'
import { assertNeutralQualification, neutralBindingCurrency, neutralMaterial, neutralHash } from './evidenceNeutralQualificationContract.js'

export const EVIDENCE_PACKAGE_VERSION = 'intelligence-evidence-package.v1'
export const QUALIFIED_PACKAGE_CONTENT_VERSION = 'qualified-evidence-package-content.v2'
export const EVIDENCE_PACKAGE_MAX_BYTES = 512 * 1024
export const packageError = (reason, message = 'The evidence package could not be verified.', status = 409) =>
  Object.assign(new Error(message), { code: `EVIDENCE_PACKAGE_${reason}`, status, details: { reason } })
export const requirePackage = (value, reason, status) => { if (!value) throw packageError(reason, undefined, status) }
export const packageHash = value => membershipHash(value)
export const boundedPackageJson = value => {
  const result = membershipJson(value)
  requirePackage(Buffer.byteLength(JSON.stringify(result)) <= EVIDENCE_PACKAGE_MAX_BYTES, 'BOUND')
  return result
}
const optional = value => typeof value === 'string' && value.trim() ? value.trim() : null
const strings = value => Array.isArray(value) ? value.filter(item => typeof item === 'string' && item.trim()).map(item => item.trim()) : []

// Historical receipts retain their original hash inputs, with no read-time upgrade.
export const evidencePackageOutput = body => {
  requirePackage(body.contentVersion === undefined || body.contentVersion === QUALIFIED_PACKAGE_CONTENT_VERSION, 'CONTENT_VERSION', 503)
  const { qualificationLedger, evidenceRegister, baseline, analysis, warnings } = body
  return { ...(body.contentVersion ? { contentVersion: body.contentVersion, membershipReference: body.membershipReference } : {}),
    qualificationLedger, evidenceRegister, baseline, analysis, warnings }
}

export const assembleEvidencePackage = ({ membership, evidence, sources, contradictions = [], neutralQualifications = {} }) => {
  const manifest = assertPublishedEvidenceMembershipManifest(membership)
  requirePackage(evidence.length === manifest.evidence.length
    && new Set(evidence.map(row => row.evidenceObjectId)).size === evidence.length
    && new Set(sources.map(row => row.sourceId)).size === sources.length, 'MEMBER_INVALID')
  const ledger = manifest.evidence.map(member => {
    const row = evidence.find(item => item.evidenceObjectId === member.evidenceObjectId)
    const source = sources.find(item => item.sourceId === member.sourceId)
    const sourceMember = manifest.sources.find(item => item.sourceId === member.sourceId)
    requirePackage(row?.reviewStatus === 'ACCEPTED' && row.sourceId === member.sourceId && source && sourceMember
      && evidenceMaterialHash(row) === member.materialHash && evidenceMaterialHash(source) === sourceMember.materialHash,
    'MEMBER_INVALID')
    const support = validateEvidenceSupport(row.evidenceSupport, { sourceId: row.sourceId })
    const capture = validateSourceCapture(source.sourceCapture, { sourceId: source.sourceId, contentHash: source.contentHash })
    requirePackage(support.originalContentHash === capture.originalContentHash && support.captureTextHash === capture.captureTextHash
      && support.end <= capture.textLength, 'SUPPORT_INVALID')
    const qualification = assertEvidenceDraftQualification({ evidence: row, source })
    const neutral = assertNeutralQualification(row), proof = neutralQualifications[row.evidenceObjectId]
    requirePackage(!neutral || proof && proof.receipt?.auditVerified === true
      && neutralHash(proof.qualification) === neutralHash(neutral)
      && neutralHash(proof.receipt.body?.qualification) === neutralHash(neutral)
      && proof.receipt.receiptId === neutral.receiptId
      && ['customerId', 'tenantId', 'runtimeInstanceId', 'runtimeInstanceKey', 'revisionNumber']
        .every(key => proof.receipt.body.scope?.[key] === manifest.scope[key])
      && proof.receipt.body.scope.evidenceObjectId === row.evidenceObjectId && proof.receipt.body.scope.sourceId === source.sourceId
      && proof.receipt.body.qualificationHash === neutralHash(neutral)
      && proof.receipt.bodyHash === neutralHash(proof.receipt.body)
      && proof.bindingCurrency === neutralBindingCurrency(neutral, row, source), 'QUALIFICATION_INVALID')
    const bindingCurrency = neutralBindingCurrency(neutral, row, source)
    const facts = neutral ? bindingCurrency === 'MATCHES_CURRENT_MATERIAL' ? neutral.facts : {} : qualification?.facts || {}
    const prohibited = neutral ? strings([facts.prohibitedInterpretation]) : strings(facts.blockedStrongerClaim)
    const sectionKeys = manifest.sections.filter(section => section.resolvedEvidenceIds.includes(row.evidenceObjectId)).map(section => section.sectionKey)
    const mappingStatus = sectionKeys.length ? 'MAPPING_RECORDED' : 'UNASSIGNED / MAPPING_NOT_ESTABLISHED'
    const missing = ['publisher', 'currentness', 'certainty', 'scope', 'time', 'historicalContext', 'attribution',
      'permittedStatement', 'permittedInterpretation', 'prohibitedInterpretations', 'limitations'].filter(field => {
      if (field === 'publisher') return !optional(source.publisher)
      if (field === 'certainty') return true
      if (field === 'prohibitedInterpretations') return prohibited.length === 0
      return !optional(facts[field])
    })
    return {
      evidenceObjectId: row.evidenceObjectId, sourceId: source.sourceId, sourceType: source.sourceType,
      publisher: optional(source.publisher), locator: optional(source.sourceRef), retrievedAt: capture.capturedAt,
      ...projectOriginalContentReference(source, manifest.scope),
      currentness: optional(facts.currentness), certainty: null, recordedConfidence: row.confidence ?? null, scope: optional(facts.scope),
      exactExcerpt: support.exactExcerpt, start: support.start, end: support.end, coordinateSystem: support.coordinateSystem,
      excerptHash: support.excerptHash, contentHash: row.contentHash ?? null, sourceHash: source.contentHash,
      captureTextHash: capture.captureTextHash, statementOrigin: support.statementOrigin, epistemicType: support.epistemicType,
      supportStatus: support.supportStatus, qualifications: [...strings(support.restrictions), ...strings(qualification?.facts.confidenceWarnings)],
      permittedInterpretation: optional(facts.permittedInterpretation), prohibitedInterpretations: prohibited,
      time: optional(facts.time), historicalContext: optional(facts.historicalContext), attribution: optional(facts.attribution),
      permittedStatement: optional(facts.permittedStatement), limitations: optional(facts.limitations),
      unknowns: [...missing.map(field => ({ field, reason: bindingCurrency === 'STALE_MATERIAL'
        && neutral.facts[field === 'prohibitedInterpretations' ? 'prohibitedInterpretation' : field] != null
        ? 'RECORDED_QUALIFICATION_STALE_MATERIAL' : 'NOT_RECORDED' })),
        ...(!sectionKeys.length ? [{ field: 'sectionMapping', reason: 'MAPPING_NOT_ESTABLISHED' }] : [])],
      recordedQualification: qualification,
      recordedNeutralQualification: neutral, neutralQualificationReceipt: neutral ? proof.receipt : null, bindingCurrency,
      materialFingerprints: neutralMaterial(row, source),
      qualificationProjection: neutral ? 'NEUTRAL_RECORDED_FACTS_NO_DRAFT_FALLBACK.v1' : qualification ? 'AUTHORED_DRAFT_FACTS.v1' : 'NOT_RECORDED',
      memberMaterialHash: member.materialHash, sourceMaterialHash: sourceMember.materialHash, sectionKeys, mappingStatus,
      captureReceipt: capture.captureReceipt, lineageRef: optional(row.lineageRef),
      derivation: { kind: 'EXACT_SOURCE_STATEMENT', inputEvidenceIds: [row.evidenceObjectId], ruleVersion: EVIDENCE_PACKAGE_VERSION },
    }
  })
  const statements = ledger.map(row => ({ evidenceObjectId: row.evidenceObjectId, sourceId: row.sourceId,
    statement: row.exactExcerpt, attribution: row.locator, retrievedAt: row.retrievedAt,
    classification: 'SOURCE_PRESENTED', qualifications: row.qualifications, unknowns: row.unknowns,
    permittedInterpretation: row.permittedInterpretation, prohibitedInterpretations: row.prohibitedInterpretations,
    qualificationEvidenceId: row.evidenceObjectId, qualificationReceiptId: row.recordedNeutralQualification?.receiptId ?? null,
    mappingStatus: row.mappingStatus, sectionKeys: row.sectionKeys,
    evidenceIds: [row.evidenceObjectId] }))
  requirePackage(Array.isArray(contradictions) && contradictions.every(item => Array.isArray(item.evidenceIds)
    && item.evidenceIds.length === 2 && new Set(item.evidenceIds).size === 2
    && item.evidenceIds.every(id => ledger.some(row => row.evidenceObjectId === id))), 'ANALYTICAL_LINK_INVALID')
  const result = {
    contentVersion: QUALIFIED_PACKAGE_CONTENT_VERSION,
    membershipReference: { membershipHash: packageHash(manifest), basisStateVersion: manifest.basisStateVersion, scope: manifest.scope },
    qualificationLedger: ledger,
    evidenceRegister: ledger.map(row => ({ evidenceObjectId: row.evidenceObjectId, sourceId: row.sourceId,
      ...(Object.hasOwn(row, 'originalContentRef') ? { originalContentRef: row.originalContentRef } : {}),
      locator: row.locator, excerptHash: row.excerptHash, qualificationEvidenceId: row.evidenceObjectId,
      qualificationReceiptId: row.recordedNeutralQualification?.receiptId ?? null, sectionKeys: row.sectionKeys, mappingStatus: row.mappingStatus })),
    baseline: { classification: 'QUALIFIED_SOURCE_ASSERTIONS_NOT_CUSTOMER_CONFIRMED_TRUTH', statements },
    analysis: { observations: statements, patterns: [], hypotheses: [], contradictions,
      unknowns: ledger.flatMap(row => row.unknowns.map(item => ({ ...item, evidenceIds: [row.evidenceObjectId] }))) },
    warnings: ['Acceptance records a review decision, not independent verification or customer truth.',
      'Empty analytical categories contain no generated semantic inference.'],
  }
  const ledgerHash = packageHash(ledger)
  return boundedPackageJson({ ...result, ledgerHash, outputHash: packageHash(result) })
}
