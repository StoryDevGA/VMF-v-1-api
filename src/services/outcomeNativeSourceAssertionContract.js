import { generateChecksum } from './governanceAudit/checksumService.js'
import { validateEvidenceSupport, validateSourceCapture } from './sourceEvidenceContract.js'
import { projectOriginalContentReference } from './evidenceOriginalContentContract.js'
import { assertNeutralQualification, neutralBindingCurrency } from './evidenceNeutralQualificationContract.js'
import { assertOutcomeNativeReviewMembership } from '../utils/outcomeEvidenceSnapshot.js'
import { NATIVE_EXPRESSION_PROFILE_VERSIONS, buildNativeExpressionManifest,
  assertNativeExpressionManifest } from '../utils/outcomeNativeExpressionProfile.js'

export const NATIVE_SOURCE_PROPOSAL_VERSION = 'native-source-assertion-draft-proposal.v1'
export const NATIVE_SOURCE_BRIEF_PROPOSAL_VERSION = 'native-source-assertion-draft-proposal.v2'
const proposalVersions = [NATIVE_SOURCE_PROPOSAL_VERSION, NATIVE_SOURCE_BRIEF_PROPOSAL_VERSION]
export const NATIVE_SOURCE_MODE = 'NATIVE_SOURCE_ASSERTIONS'
export const NATIVE_SOURCE_AUTHORING_VERSION = 'native-source-authoring.v1'
export const NATIVE_SOURCE_AUTHORED_COMPOSITION_VERSION = 'native-source-authored-composition.v1'
const hash = generateChecksum
const clone = value => JSON.parse(JSON.stringify(value))
const exact = (value, keys) => value && typeof value === 'object' && !Array.isArray(value)
  && Object.keys(value).sort().join(',') === [...keys].sort().join(',')
const text = value => typeof value === 'string' && value.trim() && value === value.trim()
const digest = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value)
const fail = field => { throw Object.assign(new Error('The source-assertion draft proposal could not be verified.'), {
  code: 'NATIVE_SOURCE_ASSERTION_PROPOSAL_INVALID', status: 409, details: { field },
}) }
const need = (condition, field) => { if (!condition) fail(field) }
const same = (left, right) => hash(left) === hash(right)
const unique = values => Array.isArray(values) && new Set(values).size === values.length
const UNKNOWN = Object.freeze([
  'Business scope is not established by a captured quotation.',
  'The effective time of the business statement is not established by its capture timestamp.',
  'Independent verification of the source assertion is not recorded.',
  'Claim-specific proof requirements, dependencies and proof order are not recorded.',
  'Recorded materiality and confidence are not independent evidence of business outcomes.',
])
const RESTRICTIONS = Object.freeze([
  'SOURCE_ASSERTION_NOT_INDEPENDENTLY_VERIFIED', 'EXACT_STATEMENT_ONLY',
  'NO_STRONGER_CLAIM', 'NO_INFERRED_EFFECTIVE_TIME', 'NO_CUSTOMER_OUTCOME_OR_ECONOMIC_PROOF',
])
const relationshipLimit = 'This decision concerns only the recorded source pair; it does not supply independent verification, missing business dimensions or resolve other discrepancies.'
const known = value => value != null && value !== '' && !['UNKNOWN', 'UNRESOLVED'].includes(value)

export const isNativeSourceAuthoringProjection = projection => {
  if (!Object.hasOwn(projection || {}, 'nativeDraftAuthoring')) return false
  need(projection.mode === NATIVE_SOURCE_MODE
    && exact(projection.nativeDraftAuthoring, ['contractVersion'])
    && projection.nativeDraftAuthoring.contractVersion === NATIVE_SOURCE_AUTHORING_VERSION, 'native.authoringPolicy')
  return true
}

export const buildSourceAssertionProposalContext = (input, options = {}) => {
  const snapshot = input?.sourceSnapshot, receipt = snapshot?.inventoryReceipt
  if (!snapshot?.nativeReviewMembership || !receipt?.frozenMembership) return null
  const proposalVersion = input.composition.sourceAssertionProposal?.contractVersion || options.version || NATIVE_SOURCE_PROPOSAL_VERSION
  need(proposalVersions.includes(proposalVersion), 'native.proposalVersion')
  const proof = assertOutcomeNativeReviewMembership(snapshot)
  const target = input.selectedTarget
  need(target?.receipt && digest(target.receiptFingerprint) && digest(receipt.overallHash), 'native.sourceOrTarget')
  need(receipt.completeness === 'COMPLETE' && receipt.sectionReadiness === 'REFERENCES_RESOLVED', 'native.inventory')
  const rows = snapshot.evidenceObjects || []
  if (!rows.length || rows.some(row => row.reviewStatus !== 'ACCEPTED' || !row.evidenceSupport || row.draftQualification)) return null
  need(rows.length <= 50, 'native.assertionBound')
  const sourceById = new Map(snapshot.sourceRegistry.map(source => [source.sourceId, source]))
  const assertions = rows.map(row => {
    const source = sourceById.get(row.sourceId)
    need(source, 'native.source')
    const capture = validateSourceCapture(source.sourceCapture, { sourceId: row.sourceId, contentHash: source.contentHash })
    const support = validateEvidenceSupport(row.evidenceSupport, { sourceId: row.sourceId, sourceCapture: capture })
    const original = projectOriginalContentReference(source, { ...receipt.scope,
      revisionNumber: receipt.frozenMembership.body.scope.revisionNumber }).originalContentRef
    need(original && original.byteHash === support.originalContentHash, 'native.original')
    need(text(row.lineageRef) && text(row.acceptedBy) && Number.isFinite(Date.parse(row.acceptanceTimestamp))
      && text(row.reviewRationale), 'native.acceptedDecision')
    const sourceUrl = source.sourceRef || source.url || original.binding.sourceLocator
    let parsed
    try { parsed = new URL(sourceUrl) } catch { fail('native.sourceUrl') }
    need(['https:', 'http:'].includes(parsed.protocol) && !parsed.username && !parsed.password, 'native.sourceUrl')
    const neutral = assertNeutralQualification(row)
    const neutralCurrent = neutral && neutralBindingCurrency(neutral, row, source) === 'MATCHES_CURRENT_MATERIAL'
    const recordedQualifications = neutralCurrent ? Object.entries(neutral.facts)
      .filter(([, value]) => value !== null).map(([key, value]) => `Recorded ${key}: ${value}`) : []
    return { evidenceReference: row.evidenceObjectId, sourceReference: row.sourceId,
      sourceLabel: source.label || source.filename || source.title || sourceUrl, sourceUrl,
      exactExcerpt: support.exactExcerpt,
      capture: { capturedAt: capture.capturedAt, start: support.start, end: support.end,
        coordinateSystem: support.coordinateSystem, originalContentHash: support.originalContentHash,
        captureTextHash: support.captureTextHash, excerptHash: support.excerptHash },
      review: { status: 'ACCEPTED', actor: row.acceptedBy, at: row.acceptanceTimestamp, rationale: row.reviewRationale },
      recordedMateriality: { value: row.materiality ?? null, score: row.materialityScore ?? null },
      unknowns: [...UNKNOWN], restrictions: [...support.restrictions, ...RESTRICTIONS, ...recordedQualifications],
    }
  }).sort((a, b) => a.evidenceReference.localeCompare(b.evidenceReference))
  const sourceRelationshipReviews = (snapshot.discoveryHealth?.contradictionCandidates || []).map(candidate => {
    const member = proof.manifest.contradictions.find(item => item.id === candidate.contradictionId)
    const review = snapshot.contradictionReviews?.find(item => item.reviewId === member?.reviewId)
    const fields = ['reviewId', 'reviewEpoch', 'evidencePairHash', 'disposition', 'reviewedBy', 'reviewedAt', 'rationale']
    need(member?.status === 'NOT_CONTRADICTORY' && review?.disposition === 'NOT_CONTRADICTORY'
      && review.reviewEpoch === snapshot.contradictionReviewEpoch && review.evidencePairHash === member.evidencePairHash
      && hash(Object.fromEntries(fields.map(key => [key, review[key] ?? null]))) === member.decisionHash, 'native.pairDecision')
    const pair = candidate.evidenceObjectIds.map(id => rows.find(row => row.evidenceObjectId === id))
    need(pair.length === 2 && pair.every(Boolean), 'native.pairEvidence')
    return { contradictionId: candidate.contradictionId, evidenceReferences: [...candidate.evidenceObjectIds],
      reviewStatus: 'NOT_CONTRADICTORY', reviewId: review.reviewId, reviewedBy: review.reviewedBy,
      reviewedAt: review.reviewedAt, evidencePairHash: member.evidencePairHash,
      nativeReviewReceiptId: proof.receipt.receiptId,
      businessDimensions: { provenance: 'KNOWN', scope: pair.every(row => known(row.scope)) ? 'KNOWN' : 'UNRESOLVED',
        time: pair.every(row => known(row.time)) ? 'KNOWN' : 'UNRESOLVED',
        materiality: pair.every(row => known(row.materiality)) ? 'KNOWN' : 'UNRESOLVED' }, limitation: relationshipLimit }
  })
  const sections = [...target.receipt.targetSections.required.map(section => ({ ...section, required: true })),
    ...target.receipt.targetSections.optional.map(section => ({ ...section, required: false }))]
  const context = { contractVersion: proposalVersion, sourceSnapshotHash: hash(snapshot),
    targetReceiptFingerprint: target.receiptFingerprint, requestHash: hash(input.composition.requestBinding),
    request: clone(input.composition.requestBinding), reviewPopulationHash: proof.receipt.populationHash,
    assertions, sections, sourceRelationshipReviews, limitations: [...UNKNOWN] }
  return { ...context, contextHash: hash(context) }
}

export const validateSourceAssertionProposal = (input, proposal) => {
  const context = buildSourceAssertionProposalContext(input, { version: proposal?.contractVersion })
  need(context, 'native.contextRequired')
  need(exact(proposal, ['contractVersion', 'contextHash', 'sourceSnapshotHash', 'targetReceiptFingerprint', 'requestHash',
    'assignments', 'omissions', 'providerReceipt']) && proposal.contractVersion === context.contractVersion
    && ['contextHash', 'sourceSnapshotHash', 'targetReceiptFingerprint', 'requestHash'].every(key => proposal[key] === context[key])
    && Buffer.byteLength(JSON.stringify(proposal)) <= 4000, 'native.proposalBinding')
  const available = new Set(context.assertions.map(row => row.evidenceReference)), selected = new Set()
  need(Array.isArray(proposal.assignments) && proposal.assignments.length === context.sections.length, 'native.assignments')
  const roles = ['SOURCE_ASSERTIONS', 'REQUEST_CONTEXT', 'RECORDED_LIMITATIONS']
  const brief = proposal.contractVersion === NATIVE_SOURCE_BRIEF_PROPOSAL_VERSION
  let narrativeBytes = 0
  proposal.assignments.forEach((row, index) => {
    need(exact(row, ['targetSectionKey', 'representation', 'assertionIds', ...(brief ? ['narrative', 'requestUse'] : [])]) && row.targetSectionKey === context.sections[index].targetSectionKey
      && roles.includes(row.representation) && unique(row.assertionIds)
      && row.assertionIds.every(id => available.has(id))
      && (row.representation === 'SOURCE_ASSERTIONS' ? row.assertionIds.length > 0 : row.assertionIds.length === 0), 'native.assignment')
    if (brief) {
      need(typeof row.narrative === 'string' && row.narrative === row.narrative.trim()
        && !/[\u0000-\u001F\u007F]/.test(row.narrative), 'native.narrative') // eslint-disable-line no-control-regex
      narrativeBytes += Buffer.byteLength(row.narrative, 'utf8')
      need(row.representation === 'SOURCE_ASSERTIONS'
        ? text(row.narrative) && Buffer.byteLength(row.narrative, 'utf8') <= 600 && row.requestUse === null
        : row.narrative === '' && (row.representation === 'REQUEST_CONTEXT'
          ? ['PURPOSE', 'FOLLOW_UP'].includes(row.requestUse) : row.requestUse === null), 'native.narrativeRole')
    }
    row.assertionIds.forEach(id => selected.add(id))
  })
  need(narrativeBytes <= 1200, 'native.narrativeBudget')
  need(selected.size > 0 && Array.isArray(proposal.omissions) && unique(proposal.omissions.map(row => row.assertionId)), 'native.coverage')
  for (const row of proposal.omissions) need(exact(row, ['assertionId', 'reason']) && available.has(row.assertionId)
    && !selected.has(row.assertionId) && ['NOT_SELECTED_FOR_REQUEST', 'SOURCE_METADATA_ONLY'].includes(row.reason), 'native.omission')
  need(selected.size + proposal.omissions.length === available.size, 'native.coverage')
  const provider = proposal.providerReceipt
  need(exact(provider, ['requestedModel', 'returnedModel', 'responseId', 'requestId', 'requestHash', 'responseHash', 'requestedAt', 'receivedAt'])
    && ['requestedModel', 'returnedModel', 'responseId'].every(key => text(provider[key]) && provider[key].length <= 200)
    && provider.requestedModel === 'gpt-5.2' && /^gpt-5\.2(?:-\d{4}-\d{2}-\d{2})?$/.test(provider.returnedModel)
    && (provider.requestId === null || text(provider.requestId) && provider.requestId.length <= 200)
    && digest(provider.requestHash) && digest(provider.responseHash)
    && Number.isFinite(Date.parse(provider.requestedAt)) && Number.isFinite(Date.parse(provider.receivedAt)), 'native.providerReceipt')
  return clone(proposal)
}

export const nativeSourceDescriptor = (context, proposal) => ({ contractVersion: context.contractVersion,
  contextHash: context.contextHash, proposalHash: hash(proposal), sourceSnapshotHash: context.sourceSnapshotHash,
  targetReceiptFingerprint: context.targetReceiptFingerprint, requestHash: context.requestHash,
  reviewPopulationHash: context.reviewPopulationHash })

export const isExecutableDraftSection = (section, descriptor = null) => {
  if (section.status === 'SUPPORTED') return true
  return Boolean(proposalVersions.includes(descriptor?.contractVersion)
    && ['contextHash', 'proposalHash', 'sourceSnapshotHash', 'targetReceiptFingerprint', 'requestHash', 'reviewPopulationHash']
      .every(key => digest(descriptor[key]))
    && section.nativeSourceProposalHash === descriptor.proposalHash && section.nativeSourceContextHash === descriptor.contextHash
    && ['SOURCE_ASSERTION_CONTEXT', 'REQUEST_CONTEXT', 'RECORDED_LIMITATIONS'].includes(section.status))
}

// The stage receipt carries hashes and roles, never another copy of the source material.
export const nativeWorkingDraftRole = (projection, sectionKey) => {
  const section = projection?.sectionLedger?.find(row => row.targetSectionKey === sectionKey)
  return projection?.mode === NATIVE_SOURCE_MODE && section
    && isExecutableDraftSection(section, projection.nativeSourceDescriptor) ? section.status : null
}

export const nativeWorkingDraftOutputBody = output => ({
  compositionVersion: output.compositionVersion, outputType: output.outputType, schemaVersion: output.schemaVersion,
  draftVersion: output.draftVersion, title: output.title,
  sections: output.sections.map(({ contributingActivationIds: _activations, ...section }) => section),
  decisionLogic: output.decisionLogic, assumptions: output.assumptions, visibleGaps: output.visibleGaps,
})

export const REVIEWED_PREVIEW_ADOPTION_VERSION = 'reviewed-preview-adoption.v1'
const adoptionKeys = ['contractVersion', 'projectionHash', 'reviewedCandidateSha256', 'reviewExecutionId', 'reviewArtifactId',
  'payloadSha256', 'omittedClaimKey', 'omittedDecisionKey', 'sourceStageExecutionId', 'sourceOutputFingerprint',
  'methodContentHash', 'reviewHash', 'canonicalContextHash', 'requestPlanFingerprint']

export const assertReviewedPreviewAdoptionReceipt = (adoption, projectionHash) => {
  need(exact(adoption, adoptionKeys) && adoption.contractVersion === REVIEWED_PREVIEW_ADOPTION_VERSION
    && adoption.projectionHash === projectionHash
    && ['projectionHash', 'reviewedCandidateSha256', 'payloadSha256', 'sourceOutputFingerprint', 'methodContentHash',
      'reviewHash', 'canonicalContextHash', 'requestPlanFingerprint'].every(key => digest(adoption[key]))
    && /^grr_exec_[a-f0-9-]{36}$/.test(adoption.reviewExecutionId)
    && /^grr_art_[a-f0-9-]{36}$/.test(adoption.reviewArtifactId)
    && /^outcome_quality_stage_[a-f0-9-]{36}$/.test(adoption.sourceStageExecutionId)
    && /^claim_[a-f0-9]{32}$/.test(adoption.omittedClaimKey)
    && adoption.omittedDecisionKey === `decision_${adoption.omittedClaimKey}`, 'native.adoptionReceipt')
  return adoption
}

// The adoption owner resolves the saved PASS. This guard independently restricts
// its retained-only disposition to one contained excerpt from the same source.
export const assertReviewedPreviewAdoption = (projection, adoption) => {
  assertReviewedPreviewAdoptionReceipt(adoption, projection.projectionHash)
  need(isNativeSourceAuthoringProjection(projection), 'native.adoptionPolicy')
  const omitted = projection.claimProjections.filter(row => row.claimKey === adoption.omittedClaimKey)
  const decisions = projection.decisionProjections.filter(row => row.decisionKey === adoption.omittedDecisionKey)
  need(omitted.length === 1 && decisions.length === 1, 'native.adoptionOmission')
  const source = projection.customerClaims.find(row => row.claimKey === adoption.omittedClaimKey)
  const assertions = projection.nativeSourceProposal?.assertions || []
  const excerpt = assertions.find(row => row.evidenceReference === source?.evidenceReference)
  need(excerpt && assertions.some(row => row.evidenceReference !== excerpt.evidenceReference
    && row.sourceUrl === excerpt.sourceUrl && row.exactExcerpt.length > excerpt.exactExcerpt.length
    && row.exactExcerpt.includes(excerpt.exactExcerpt)), 'native.adoptionContainedExcerpt')
  return adoption
}

// Caller first verifies exact server-rendered output against the validated projection.
export const buildNativeWorkingDraftWitness = (projection, output, adoption) => {
  need(projection?.mode === NATIVE_SOURCE_MODE && digest(projection.projectionHash), 'native.outputProjection')
  const authored = isNativeSourceAuthoringProjection(projection)
  if (adoption) assertReviewedPreviewAdoption(projection, adoption)
  const sections = projection.sectionLedger.map((section, index) => ({ sectionKey: section.targetSectionKey,
    role: nativeWorkingDraftRole(projection, section.targetSectionKey),
    claimKeys: section.claimKeys.filter(key => key !== adoption?.omittedClaimKey),
    ...(authored ? { contentHash: hash(output.sections[index].content) } : {}) }))
  need(sections.length && sections.every(section => section.role), 'native.outputRoles')
  return { contractVersion: adoption ? 'native-working-draft-output.v3' : authored ? 'native-working-draft-output.v2' : 'native-working-draft-output.v1', projectionHash: projection.projectionHash,
    ...(adoption ? { adoption: clone(adoption) } : {}),
    descriptor: clone(projection.nativeSourceDescriptor), sections, outputHash: hash(nativeWorkingDraftOutputBody(output)) }
}

const assertWitnessShape = (receipt, witness, authored) => {
  need(receipt?.contractVersion === 'evidence-to-draft-provider.v2'
    && exact(witness, ['contractVersion', 'projectionHash', 'descriptor', 'sections', 'outputHash',
      ...(['native-working-draft-output.v3', 'native-review-chain-output.v3'].includes(witness.contractVersion) ? ['adoption'] : [])])
    && digest(witness.outputHash) && witness.projectionHash === receipt.projectionHash
    && receipt.contractId === `etm_${receipt.contractHash}` && digest(receipt.contractHash), 'native.outputWitness')
  if (witness.contractVersion === 'native-working-draft-output.v3') {
    assertReviewedPreviewAdoptionReceipt(witness.adoption, receipt.projectionHash)
  }
  const descriptor = witness.descriptor
  need(exact(descriptor, ['contractVersion', 'contextHash', 'proposalHash', 'sourceSnapshotHash',
    'targetReceiptFingerprint', 'requestHash', 'reviewPopulationHash'])
    && proposalVersions.includes(descriptor.contractVersion)
    && Object.entries(descriptor).every(([key, value]) => key === 'contractVersion' || digest(value)), 'native.outputDescriptor')
  need(Array.isArray(witness.sections) && witness.sections.length > 0 && witness.sections.length <= 20
    && unique(witness.sections.map(row => row.sectionKey)),
  'native.outputSections')
  witness.sections.forEach(section => {
    const context = ['REQUEST_CONTEXT', 'RECORDED_LIMITATIONS'].includes(section.role)
    need(exact(section, ['sectionKey', 'role', 'claimKeys', ...(authored ? ['contentHash'] : [])]) && text(section.sectionKey)
      && (context || section.role === 'SOURCE_ASSERTION_CONTEXT') && unique(section.claimKeys)
      && section.claimKeys.every(text) && (context ? section.claimKeys.length === 0 : section.claimKeys.length > 0)
      && (!authored || digest(section.contentHash)), 'native.outputSection')
  })
  need(isNativeSourceAuthoringProjection({ ...receipt, mode: NATIVE_SOURCE_MODE }) === authored, 'native.outputPolicy')
  return witness
}

export const assertNativeWorkingDraftWitness = (receipt, output) => {
  const witness = receipt?.nativeSourceOutput, authored = ['native-working-draft-output.v2', 'native-working-draft-output.v3'].includes(witness?.contractVersion)
  need(authored || witness?.contractVersion === 'native-working-draft-output.v1', 'native.outputVersion')
  assertWitnessShape(receipt, witness, authored)
  need((output.compositionVersion === NATIVE_SOURCE_AUTHORED_COMPOSITION_VERSION) === authored
    && witness.sections.length === output.sections?.length, 'native.outputComposition')
  witness.sections.forEach((section, index) => {
    const actual = output.sections[index], context = ['REQUEST_CONTEXT', 'RECORDED_LIMITATIONS'].includes(section.role)
    need(actual.sectionKey === section.sectionKey && same(actual.claims?.map(claim => claim.claimKey), section.claimKeys)
      && (!context || actual.truthReferences?.length === 0)
      && (!authored || hash(actual.content) === section.contentHash), 'native.outputSection')
  })
  need(hash(nativeWorkingDraftOutputBody(output)) === witness.outputHash, 'native.outputHash')
  return witness
}

export const assertNativeWorkingDraftBasis = ({ projection, basis }) => {
  need(isNativeSourceAuthoringProjection(projection) && exact(basis, ['stageExecutionId', 'outputFingerprint', 'witness'])
    && text(basis.stageExecutionId) && basis.stageExecutionId.length <= 200 && digest(basis.outputFingerprint)
    && ['native-working-draft-output.v2', 'native-working-draft-output.v3'].includes(basis.witness?.contractVersion), 'native.workingDraftBasis')
  assertWitnessShape(projection, basis.witness, true)
  need(same(basis.witness.descriptor, projection.nativeSourceDescriptor || basis.witness.descriptor), 'native.basisDescriptor')
  return basis
}

export const buildNativeWorkingDraftBasis = ({ projection, sourceStageExecution }) => {
  const source = sourceStageExecution?.toObject ? sourceStageExecution.toObject() : sourceStageExecution
  need(source?.stageKey === 'WORKING_DRAFT' && source.status === 'SUCCEEDED'
    && hash(source.outputSnapshot) === source.outputFingerprint, 'native.workingDraftSource')
  const receipt = source.inputSnapshot?.evidenceToMeaning
  need(receipt?.contractId === projection.contractId && receipt.contractHash === projection.contractHash
    && receipt.projectionHash === projection.projectionHash, 'native.workingDraftReceipt')
  const witness = assertNativeWorkingDraftWitness(receipt, source.outputSnapshot)
  return clone(assertNativeWorkingDraftBasis({ projection, basis: {
    stageExecutionId: source.stageExecutionId, outputFingerprint: source.outputFingerprint, witness,
  } }))
}

export const assertNativeSourceBodyHashes = ({ projection, basis, sections }) => {
  assertNativeWorkingDraftBasis({ projection, basis })
  need(Array.isArray(sections) && sections.length === basis.witness.sections.length, 'native.bodySections')
  sections.forEach((section, index) => need(section.sectionKey === basis.witness.sections[index].sectionKey
    && typeof section.content === 'string' && hash(section.content) === basis.witness.sections[index].contentHash, 'native.bodyHash'))
  return basis
}

export const buildNativeStageWitness = (projection, output, basis, sourceStageExecution) => isNativeSourceAuthoringProjection(projection)
  ? { ...clone(assertNativeWorkingDraftBasis({ projection, basis }).witness),
    ...(NATIVE_EXPRESSION_PROFILE_VERSIONS.includes(output.expressionProfileVersion) ? {
      expression: buildNativeExpressionManifest({ projection, basis, output, sourceStageExecution }),
    } : {}),
    contractVersion: NATIVE_EXPRESSION_PROFILE_VERSIONS.includes(output.expressionProfileVersion) ? 'native-review-chain-output.v4'
      : basis.witness.contractVersion === 'native-working-draft-output.v3' ? 'native-review-chain-output.v3' : 'native-review-chain-output.v2', outputHash: hash(output) }
  : { ...buildNativeWorkingDraftWitness(projection, output), contractVersion: 'native-review-chain-output.v1', outputHash: hash(output) }

export const assertNativeStageWitness = (receipt, output) => {
  const witness = receipt?.nativeStageOutput
  const authored = ['native-review-chain-output.v2', 'native-review-chain-output.v3', 'native-review-chain-output.v4'].includes(witness?.contractVersion)
  need(receipt?.contractVersion === 'evidence-to-draft-provider.v2'
    && receipt.contractId === `etm_${receipt.contractHash}` && digest(receipt.contractHash)
    && exact(witness, ['contractVersion', 'projectionHash', 'descriptor', 'sections', 'outputHash',
      ...(['native-working-draft-output.v3', 'native-review-chain-output.v3', 'native-review-chain-output.v4'].includes(witness.contractVersion) ? ['adoption'] : []),
      ...(witness.contractVersion === 'native-review-chain-output.v4' ? ['expression'] : [])])
    && (authored || witness.contractVersion === 'native-review-chain-output.v1')
    && witness.projectionHash === receipt.projectionHash && digest(witness.projectionHash)
    && digest(witness.outputHash) && hash(output) === witness.outputHash
    && Array.isArray(witness.sections) && witness.sections.length === output.sections?.length
    && witness.sections.length > 0 && witness.sections.length <= 20 && unique(witness.sections.map(row => row.sectionKey)), 'native.stageWitness')
  if (['native-review-chain-output.v3', 'native-review-chain-output.v4'].includes(witness.contractVersion)) {
    assertReviewedPreviewAdoptionReceipt(witness.adoption, receipt.projectionHash)
  }
  witness.sections.forEach((section, index) => {
    const context = ['REQUEST_CONTEXT', 'RECORDED_LIMITATIONS'].includes(section.role)
    need(exact(section, ['sectionKey', 'role', 'claimKeys', ...(authored ? ['contentHash'] : [])]) && text(section.sectionKey)
      && unique(section.claimKeys) && section.claimKeys.every(text)
      && (context ? section.claimKeys.length === 0 : section.claimKeys.length > 0)
      && isExecutableDraftSection({ status: section.role, nativeSourceProposalHash: witness.descriptor?.proposalHash,
        nativeSourceContextHash: witness.descriptor?.contextHash }, witness.descriptor)
      && output.sections[index].sectionKey === section.sectionKey
      && (!context || output.sections[index].truthReferences?.length === 0), 'native.stageRoles')
  })
  need(isNativeSourceAuthoringProjection({ ...receipt, mode: NATIVE_SOURCE_MODE }) === authored, 'native.stagePolicy')
  if (authored) {
    const projection = { ...receipt, mode: NATIVE_SOURCE_MODE, nativeSourceDescriptor: witness.descriptor }
    const basis = assertNativeWorkingDraftBasis({ projection, basis: receipt.nativeWorkingDraftBasis })
    need(same(witness.adoption || null, basis.witness.adoption || null), 'native.stageAdoption')
    need(same(witness.sections, basis.witness.sections), 'native.stageContentHashes')
    need(['OUTCOME_NARRATIVE_PLAN', 'RENDERED_EXPRESSION'].includes(output.outputType), 'native.stageType')
    if (witness.contractVersion === 'native-review-chain-output.v4') {
      need(output.outputType === 'RENDERED_EXPRESSION', 'native.expressionStage')
      assertNativeExpressionManifest({ projection, basis, output, expression: witness.expression })
    } else {
      assertNativeSourceBodyHashes({ projection, basis, sections: output.sections.map(section => ({ sectionKey: section.sectionKey,
        content: output.outputType === 'OUTCOME_NARRATIVE_PLAN' ? section.keyMessages?.length === 1 ? section.keyMessages[0] : null : section.body })) })
    }
  }
  return witness
}

export const projectNativeSourceProposal = (input, { confirmed = false } = {}) => {
  const context = buildSourceAssertionProposalContext(input)
  if (!context || !input.composition.sourceAssertionProposal) return null
  const proposal = validateSourceAssertionProposal(input, input.composition.sourceAssertionProposal)
  return { contractVersion: proposal.contractVersion, proposalHash: hash(proposal),
    sourceSnapshotHash: context.sourceSnapshotHash, targetReceiptFingerprint: context.targetReceiptFingerprint,
    requestHash: context.requestHash, status: confirmed ? 'CONFIRMED' : 'PROPOSED',
    draftingUse: 'SOURCE_ASSERTIONS_ONLY_NOT_SOURCE_VERIFICATION', assertions: context.assertions,
    sections: proposal.assignments.map((row, index) => ({ targetSectionKey: row.targetSectionKey, heading: context.sections[index].heading,
      representation: row.representation, evidenceReferences: [...row.assertionIds],
      ...(proposal.contractVersion === NATIVE_SOURCE_BRIEF_PROPOSAL_VERSION ? { narrative: row.narrative, requestUse: row.requestUse } : {}) })),
    omissions: proposal.omissions.map(row => ({ evidenceReference: row.assertionId, reason: row.reason })),
    sourceRelationshipReviews: context.sourceRelationshipReviews, providerReceipt: proposal.providerReceipt }
}

export const buildNativeSourceDraft = input => {
  const context = buildSourceAssertionProposalContext(input)
  if (Object.hasOwn(input?.composition || {}, 'nativeDraftAuthoring')) {
    need(context && isNativeSourceAuthoringProjection({ mode: NATIVE_SOURCE_MODE,
      nativeDraftAuthoring: input.composition.nativeDraftAuthoring }), 'native.authoringInput')
  }
  if (!context) return null
  const raw = input.composition.sourceAssertionProposal
  if (!raw) return { context, descriptor: null, claims: [], sections: context.sections.map(section => ({ ...section,
    status: 'SOURCE_PROPOSAL_REQUIRED', claimKeys: [], evidenceReferences: [], reasons: ['NATIVE_SOURCE_PROPOSAL_REQUIRED'],
    omissions: [], omissionPermitted: false, clarificationQuestions: [] })) }
  const proposal = validateSourceAssertionProposal(input, raw), descriptor = nativeSourceDescriptor(context, proposal)
  const selected = new Set(proposal.assignments.flatMap(row => row.assertionIds))
  const claims = context.assertions.filter(row => selected.has(row.evidenceReference)).map(assertion => {
    const stored = input.sourceSnapshot.evidenceObjects.find(row => row.evidenceObjectId === assertion.evidenceReference)
    const source = input.sourceSnapshot.sourceRegistry.find(row => row.sourceId === assertion.sourceReference)
    return { claimKey: `claim_${hash({ evidenceId: assertion.evidenceReference, sourceId: assertion.sourceReference,
      statement: assertion.exactExcerpt, evidenceHash: hash(stored), sourceHash: hash(source) }).slice(0, 32)}`,
      statement: assertion.exactExcerpt, evidenceReference: assertion.evidenceReference, sourceReference: assertion.sourceReference,
      evidenceHash: hash(stored), sourceHash: hash(source), classification: 'SOURCE_ASSERTION', evidenceClass: 'SOURCE_ASSERTION',
      validationStatus: stored.validationStatus || 'UNKNOWN', reviewStatus: 'ACCEPTED', claimStatus: 'SOURCE_PRESENTED',
      attribution: { stored: assertion.sourceUrl, sourceType: source.sourceType || source.type || '', sourceLabel: assertion.sourceLabel,
        storedSourceHash: source.contentHash || '' }, currentness: 'CAPTURE_SNAPSHOT_VERIFIED',
      lineageRef: stored.lineageRef, sourceLocation: clone(assertion.capture), scope: 'NOT_RECORDED', time: 'NOT_RECORDED',
      materiality: stored.materiality ?? null, permittedInterpretation: 'EXACT_STATEMENT_ONLY',
      permittedStatement: assertion.exactExcerpt, qualification: [...assertion.unknowns], blockedStrongerClaim: [...RESTRICTIONS],
      proofDependency: 'NOT_RECORDED', proofOrderDisposition: 'NOT_RECORDED', proofOrder: 'NOT_RECORDED',
      proofRequirementCodes: 'NOT_RECORDED', evidenceRequiredToSubstantiate: 'NOT_RECORDED',
      sectionKeys: proposal.assignments.filter(row => row.assertionIds.includes(assertion.evidenceReference)).map(row => row.targetSectionKey).sort(),
      sourceSectionKeys: input.sourceSnapshot.inventoryReceipt.sectionCoverage.filter(row => row.evidenceIds.includes(assertion.evidenceReference)).map(row => row.sectionKey).sort(),
      restriction: 'EXACT_STATEMENT_ONLY', admission: 'SOURCE_PRESENTED_UNVERIFIED',
      nativeSourceAssertion: { ...descriptor, evidenceReference: assertion.evidenceReference,
        capture: clone(assertion.capture), sourceUrl: assertion.sourceUrl, acceptedDecision: clone(assertion.review) } }
  })
  const sections = context.sections.map((section, index) => {
    const assignment = proposal.assignments[index]
    return { ...section, status: assignment.representation === 'SOURCE_ASSERTIONS' ? 'SOURCE_ASSERTION_CONTEXT' : assignment.representation,
      representation: assignment.representation, nativeSourceProposalHash: descriptor.proposalHash,
      nativeSourceContextHash: descriptor.contextHash,
      claimKeys: assignment.assertionIds.map(id => claims.find(row => row.evidenceReference === id).claimKey),
      evidenceReferences: [...assignment.assertionIds], sourceBindings: [...assignment.assertionIds],
      sourceSectionKeys: [...new Set(claims.filter(row => assignment.assertionIds.includes(row.evidenceReference)).flatMap(row => row.sourceSectionKeys))].sort(),
      reasons: [], omissions: proposal.omissions.map(row => ({ reference: row.assertionId, reason: row.reason })),
      omissionPermitted: !section.required, clarificationQuestions: [] }
  })
  return { context, descriptor, claims, sections }
}
