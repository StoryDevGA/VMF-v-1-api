import { createHash } from 'node:crypto'
import { NATIVE_EXPRESSION_PRESENTATION_PROFILE_VERSION, NATIVE_EXPRESSION_SURFACE_PROFILE_VERSION, NATIVE_EXPRESSION_SCOPED_SURFACE_PROFILE_VERSION, NATIVE_EXPRESSION_NAVIGATION_PROFILE_VERSION, NATIVE_EXPRESSION_ACCESSIBLE_PROFILE_VERSION, NATIVE_EXPRESSION_DOCUMENT_PROFILE_VERSION, NATIVE_EXPRESSION_SECTION_ALIGNED_PROFILE_VERSION, NATIVE_EXPRESSION_PORTABLE_PROFILE_VERSION, NATIVE_EXPRESSION_VISIBLE_QUOTE_PROFILE_VERSION, NATIVE_EXPRESSION_QUOTE_SPACING_PROFILE_VERSION, NATIVE_EXPRESSION_ANSWER_SUMMARY_PROFILE_VERSION, NATIVE_EXPRESSION_LABELLED_QUOTE_PROFILE_VERSION, NATIVE_EXPRESSION_QUOTE_LEAD_IN_PROFILE_VERSION, NATIVE_EXPRESSION_CONTEXTUAL_CITATION_PROFILE_VERSION, NATIVE_EXPRESSION_EVIDENCE_LOCATION_PROFILE_VERSION } from '../utils/outcomeNativeExpressionProfile.js'

export const RL_RENDER_AUDIT_PROJECTION_VERSION = 'rl-render-audit-projection.v1'
export const RL_RENDER_AUDIT_RECIPE_PROJECTION_VERSION = 'rl-render-audit-projection.v2'
const recipeProfiles = [NATIVE_EXPRESSION_PRESENTATION_PROFILE_VERSION, NATIVE_EXPRESSION_SURFACE_PROFILE_VERSION, NATIVE_EXPRESSION_SCOPED_SURFACE_PROFILE_VERSION, NATIVE_EXPRESSION_NAVIGATION_PROFILE_VERSION, NATIVE_EXPRESSION_ACCESSIBLE_PROFILE_VERSION, NATIVE_EXPRESSION_DOCUMENT_PROFILE_VERSION, NATIVE_EXPRESSION_SECTION_ALIGNED_PROFILE_VERSION, NATIVE_EXPRESSION_PORTABLE_PROFILE_VERSION, NATIVE_EXPRESSION_VISIBLE_QUOTE_PROFILE_VERSION, NATIVE_EXPRESSION_QUOTE_SPACING_PROFILE_VERSION, NATIVE_EXPRESSION_ANSWER_SUMMARY_PROFILE_VERSION, NATIVE_EXPRESSION_LABELLED_QUOTE_PROFILE_VERSION, NATIVE_EXPRESSION_QUOTE_LEAD_IN_PROFILE_VERSION, NATIVE_EXPRESSION_CONTEXTUAL_CITATION_PROFILE_VERSION, NATIVE_EXPRESSION_EVIDENCE_LOCATION_PROFILE_VERSION]
const sha = value => createHash('sha256').update(value, 'utf8').digest('hex')
const fail = () => { throw new TypeError('Rendered-expression audit projection is invalid.') }
const assertionsOf = projection => {
  const assertions = projection?.nativeSourceProposal?.assertions
  if (projection?.mode !== 'NATIVE_SOURCE_ASSERTIONS' || !Array.isArray(assertions) || !assertions.length) return fail()
  return assertions
}

export const buildOutcomeRlAuditOmissionReceipt = (projection, { version = RL_RENDER_AUDIT_PROJECTION_VERSION, nativeExpression } = {}) => {
  if (![RL_RENDER_AUDIT_PROJECTION_VERSION, RL_RENDER_AUDIT_RECIPE_PROJECTION_VERSION].includes(version)) return fail()
  if (version === RL_RENDER_AUDIT_RECIPE_PROJECTION_VERSION
    && !recipeProfiles.includes(nativeExpression?.profileVersion)) return fail()
  const assertions = assertionsOf(projection)
  const omissions = assertions.map((assertion, index) => {
    if (typeof assertion?.evidenceReference !== 'string' || !assertion.evidenceReference
      || !assertion.review || typeof assertion.review !== 'object' || Array.isArray(assertion.review)
      || !Object.hasOwn(assertion.review, 'rationale') || typeof assertion.review.rationale !== 'string') return fail()
    return { path: `evidenceToMeaning.nativeSourceProposal.assertions.${index}.review.rationale`,
      evidenceReference: assertion.evidenceReference, valueHash: sha(assertion.review.rationale),
      byteCount: Buffer.byteLength(assertion.review.rationale, 'utf8') }
  })
  if (new Set(omissions.map(row => row.evidenceReference)).size !== omissions.length) return fail()
  if (version === RL_RENDER_AUDIT_RECIPE_PROJECTION_VERSION) {
    const serialized = JSON.stringify(nativeExpression)
    omissions.push({ path: 'nativeExpression', valueHash: sha(serialized), byteCount: Buffer.byteLength(serialized, 'utf8') })
  }
  return { contractVersion: version, omissions }
}

// The caller validates the complete original provider context first. This is
// only a transport view; its evidence projection hash still names the retained
// original. No omitted audit text is returned or copied into the wire receipt.
export const projectOutcomeRlRenderAuditContext = (fullValidatedContext, { version } = {}) => {
  const expectedVersion = recipeProfiles.includes(fullValidatedContext?.nativeExpression?.profileVersion)
    ? RL_RENDER_AUDIT_RECIPE_PROJECTION_VERSION : RL_RENDER_AUDIT_PROJECTION_VERSION
  if (version !== undefined && version !== expectedVersion) return fail()
  version = expectedVersion
  const original = JSON.stringify(fullValidatedContext)
  const omissionReceipt = buildOutcomeRlAuditOmissionReceipt(fullValidatedContext?.evidenceToMeaning, {
    version, nativeExpression: fullValidatedContext.nativeExpression,
  })
  const reviewContext = structuredClone(fullValidatedContext)
  const originals = assertionsOf(fullValidatedContext.evidenceToMeaning)
  const projected = assertionsOf(reviewContext.evidenceToMeaning)
  for (const assertion of projected) delete assertion.review.rationale
  if (version === RL_RENDER_AUDIT_RECIPE_PROJECTION_VERSION) delete reviewContext.nativeExpression

  const restored = structuredClone(reviewContext)
  const restoredAssertions = assertionsOf(restored.evidenceToMeaning)
  originals.forEach((assertion, index) => {
    const review = restoredAssertions[index].review
    restoredAssertions[index].review = Object.fromEntries(Object.keys(assertion.review)
      .map(key => [key, key === 'rationale' ? assertion.review.rationale : review[key]]))
  })
  const restoredRoot = version === RL_RENDER_AUDIT_RECIPE_PROJECTION_VERSION
    ? Object.fromEntries(Object.keys(fullValidatedContext).map(key => [key,
      key === 'nativeExpression' ? fullValidatedContext.nativeExpression : restored[key]])) : restored
  if (JSON.stringify(restoredRoot) !== original) return fail()
  return { reviewContext, projectionReceipt: { ...omissionReceipt,
    originalContextHash: sha(original), reviewContextHash: sha(JSON.stringify(reviewContext)) } }
}
