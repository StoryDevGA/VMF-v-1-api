import { createHash } from 'node:crypto'
import { buildGovernedDraftCustomerContent, buildGovernedDraftNavigationMoveReceipt, buildGovernedDraftSectionLayoutReceipt } from './outcomeGovernedDraftContentService.js'
import { projectOutcomeRlRenderAuditContext } from './outcomeRenderedExpressionRlAuditProjection.js'
import { LITERAL_SOURCE_QUOTE_FORMAT } from './outcomeLiteralSourceQuoteContract.js'
import { NATIVE_EXPRESSION_SURFACE_PROFILE_VERSION, NATIVE_EXPRESSION_SCOPED_SURFACE_PROFILE_VERSION, NATIVE_EXPRESSION_NAVIGATION_PROFILE_VERSION, NATIVE_EXPRESSION_ACCESSIBLE_PROFILE_VERSION, NATIVE_EXPRESSION_DOCUMENT_PROFILE_VERSION, NATIVE_EXPRESSION_SECTION_ALIGNED_PROFILE_VERSION, NATIVE_EXPRESSION_PORTABLE_PROFILE_VERSION, NATIVE_EXPRESSION_VISIBLE_QUOTE_PROFILE_VERSION, NATIVE_EXPRESSION_QUOTE_SPACING_PROFILE_VERSION, NATIVE_EXPRESSION_ANSWER_SUMMARY_PROFILE_VERSION, NATIVE_EXPRESSION_LABELLED_QUOTE_PROFILE_VERSION, NATIVE_EXPRESSION_QUOTE_LEAD_IN_PROFILE_VERSION, NATIVE_EXPRESSION_CONTEXTUAL_CITATION_PROFILE_VERSION, NATIVE_EXPRESSION_EVIDENCE_LOCATION_PROFILE_VERSION } from '../utils/outcomeNativeExpressionProfile.js'

export const RL_RENDERED_SURFACE_PROJECTION_VERSION = 'rl-rendered-customer-surface.v1'
export const RL_SCOPED_RENDERED_SURFACE_PROJECTION_VERSION = 'rl-rendered-customer-surface.v2'
export const RL_NAVIGATION_RENDERED_SURFACE_PROJECTION_VERSION = 'rl-rendered-customer-surface.v3'
export const RL_ACCESSIBLE_RENDERED_SURFACE_PROJECTION_VERSION = 'rl-rendered-customer-surface.v4'
export const RL_DOCUMENT_RENDERED_SURFACE_PROJECTION_VERSION = 'rl-rendered-customer-surface.v5'
export const RL_SECTION_ALIGNED_RENDERED_SURFACE_PROJECTION_VERSION = 'rl-rendered-customer-surface.v6'
export const RL_PORTABLE_RENDERED_SURFACE_PROJECTION_VERSION = 'rl-rendered-customer-surface.v7'
export const RL_VISIBLE_QUOTATION_RENDERED_SURFACE_PROJECTION_VERSION = 'rl-rendered-customer-surface.v8'
export const RL_ANSWER_SUMMARY_RENDERED_SURFACE_PROJECTION_VERSION = 'rl-rendered-customer-surface.v9'
export const RL_LABELLED_QUOTE_RENDERED_SURFACE_PROJECTION_VERSION = 'rl-rendered-customer-surface.v10'
export const RL_QUOTE_LEAD_IN_RENDERED_SURFACE_PROJECTION_VERSION = 'rl-rendered-customer-surface.v11'
export const RL_CONTEXTUAL_CITATION_RENDERED_SURFACE_PROJECTION_VERSION = 'rl-rendered-customer-surface.v12'
export const RL_EVIDENCE_LOCATION_RENDERED_SURFACE_PROJECTION_VERSION = 'rl-rendered-customer-surface.v13'
export const RL_CUSTOMER_MARKDOWN_RENDERER = Object.freeze({
  headingLevels: { '#': 'h4', '##': 'h5', '###': 'h6' },
  bold: 'strong', fencedCode: 'escaped-pre-code', rawHtml: false,
})
export const outcomeRlCustomerMarkdownRendererForProfile = profileVersion => [NATIVE_EXPRESSION_PORTABLE_PROFILE_VERSION, NATIVE_EXPRESSION_VISIBLE_QUOTE_PROFILE_VERSION, NATIVE_EXPRESSION_QUOTE_SPACING_PROFILE_VERSION, NATIVE_EXPRESSION_ANSWER_SUMMARY_PROFILE_VERSION, NATIVE_EXPRESSION_LABELLED_QUOTE_PROFILE_VERSION, NATIVE_EXPRESSION_QUOTE_LEAD_IN_PROFILE_VERSION, NATIVE_EXPRESSION_CONTEXTUAL_CITATION_PROFILE_VERSION, NATIVE_EXPRESSION_EVIDENCE_LOCATION_PROFILE_VERSION].includes(profileVersion)
  ? { ...structuredClone(RL_CUSTOMER_MARKDOWN_RENDERER), headingLevels: { '#': 'h1', '##': 'h2', '###': 'h3' }, headingOffset: 0,
    sourceQuoteFormat: LITERAL_SOURCE_QUOTE_FORMAT, sourceQuoteElement: 'blockquote', sourceQuoteWhitespace: 'pre-wrap', httpsLinks: 'validated-anchor' }
  : [NATIVE_EXPRESSION_DOCUMENT_PROFILE_VERSION, NATIVE_EXPRESSION_SECTION_ALIGNED_PROFILE_VERSION].includes(profileVersion)
  ? { ...structuredClone(RL_CUSTOMER_MARKDOWN_RENDERER), headingLevels: { '#': 'h1', '##': 'h2', '###': 'h3' }, headingOffset: 0,
    sourceQuoteFence: 'source-quote', sourceQuoteElement: 'blockquote', sourceQuoteWhitespace: 'pre-wrap', httpsLinks: 'validated-anchor' }
  : profileVersion === NATIVE_EXPRESSION_ACCESSIBLE_PROFILE_VERSION
  ? { ...structuredClone(RL_CUSTOMER_MARKDOWN_RENDERER), sourceQuoteFence: 'source-quote', sourceQuoteElement: 'blockquote',
    sourceQuoteWhitespace: 'pre-wrap', httpsLinks: 'validated-anchor' }
  : structuredClone(RL_CUSTOMER_MARKDOWN_RENDERER)
const sha = value => createHash('sha256').update(value, 'utf8').digest('hex')

export const buildOutcomeRlRenderedSurfaceCandidate = (sourceCandidate, { profileVersion } = {}) => {
  const { customerContent, limitations } = buildGovernedDraftCustomerContent({ outputSnapshot: sourceCandidate }, { profileVersion })
  return { format: 'MARKDOWN', content: customerContent.markdown, limitations,
    ...(customerContent.markdownHeadingOffset === 0 ? { markdownHeadingOffset: 0 } : {}),
    ...(customerContent.sourceQuoteFormat ? { sourceQuoteFormat: customerContent.sourceQuoteFormat } : {}) }
}

// Only called after validation of the complete original native RL context.
// The shared customer builder, rather than a second renderer, owns the surface.
export const projectOutcomeRlRenderedSurfaceContext = fullValidatedContext => {
  if ((fullValidatedContext?.nativeExpression !== undefined
      && ![NATIVE_EXPRESSION_SURFACE_PROFILE_VERSION, NATIVE_EXPRESSION_SCOPED_SURFACE_PROFILE_VERSION, NATIVE_EXPRESSION_NAVIGATION_PROFILE_VERSION, NATIVE_EXPRESSION_ACCESSIBLE_PROFILE_VERSION, NATIVE_EXPRESSION_DOCUMENT_PROFILE_VERSION, NATIVE_EXPRESSION_SECTION_ALIGNED_PROFILE_VERSION, NATIVE_EXPRESSION_PORTABLE_PROFILE_VERSION, NATIVE_EXPRESSION_VISIBLE_QUOTE_PROFILE_VERSION, NATIVE_EXPRESSION_QUOTE_SPACING_PROFILE_VERSION, NATIVE_EXPRESSION_ANSWER_SUMMARY_PROFILE_VERSION, NATIVE_EXPRESSION_LABELLED_QUOTE_PROFILE_VERSION, NATIVE_EXPRESSION_QUOTE_LEAD_IN_PROFILE_VERSION, NATIVE_EXPRESSION_CONTEXTUAL_CITATION_PROFILE_VERSION, NATIVE_EXPRESSION_EVIDENCE_LOCATION_PROFILE_VERSION].includes(fullValidatedContext.nativeExpression?.profileVersion))
    || fullValidatedContext?.evidenceToMeaning?.mode !== 'NATIVE_SOURCE_ASSERTIONS'
    || !fullValidatedContext.selectedOutputContract || !Array.isArray(fullValidatedContext.selectedOutputDocuments)
    || !fullValidatedContext.candidate || typeof fullValidatedContext.candidate !== 'object') {
    throw new TypeError('Rendered customer surface projection is invalid.')
  }
  const original = JSON.stringify(fullValidatedContext)
  const { reviewContext, projectionReceipt: auditProjectionReceipt } = projectOutcomeRlRenderAuditContext(fullValidatedContext)
  const auditView = JSON.stringify(reviewContext)
  const sourceCandidate = reviewContext.candidate
  const profileVersion = fullValidatedContext.nativeExpression?.profileVersion
  const candidate = buildOutcomeRlRenderedSurfaceCandidate(sourceCandidate, { profileVersion })
  reviewContext.candidate = candidate
  const restored = structuredClone(reviewContext)
  restored.candidate = sourceCandidate
  if (JSON.stringify(restored) !== auditView || JSON.stringify(fullValidatedContext) !== original) {
    throw new TypeError('Rendered customer surface projection is invalid.')
  }
  return { context: reviewContext, auditProjectionReceipt, projectionReceipt: {
    contractVersion: profileVersion === NATIVE_EXPRESSION_EVIDENCE_LOCATION_PROFILE_VERSION ? RL_EVIDENCE_LOCATION_RENDERED_SURFACE_PROJECTION_VERSION : profileVersion === NATIVE_EXPRESSION_CONTEXTUAL_CITATION_PROFILE_VERSION ? RL_CONTEXTUAL_CITATION_RENDERED_SURFACE_PROJECTION_VERSION : profileVersion === NATIVE_EXPRESSION_QUOTE_LEAD_IN_PROFILE_VERSION ? RL_QUOTE_LEAD_IN_RENDERED_SURFACE_PROJECTION_VERSION : profileVersion === NATIVE_EXPRESSION_LABELLED_QUOTE_PROFILE_VERSION ? RL_LABELLED_QUOTE_RENDERED_SURFACE_PROJECTION_VERSION : profileVersion === NATIVE_EXPRESSION_ANSWER_SUMMARY_PROFILE_VERSION ? RL_ANSWER_SUMMARY_RENDERED_SURFACE_PROJECTION_VERSION : [NATIVE_EXPRESSION_VISIBLE_QUOTE_PROFILE_VERSION, NATIVE_EXPRESSION_QUOTE_SPACING_PROFILE_VERSION, NATIVE_EXPRESSION_ANSWER_SUMMARY_PROFILE_VERSION, NATIVE_EXPRESSION_LABELLED_QUOTE_PROFILE_VERSION, NATIVE_EXPRESSION_QUOTE_LEAD_IN_PROFILE_VERSION, NATIVE_EXPRESSION_CONTEXTUAL_CITATION_PROFILE_VERSION, NATIVE_EXPRESSION_EVIDENCE_LOCATION_PROFILE_VERSION].includes(profileVersion) ? RL_VISIBLE_QUOTATION_RENDERED_SURFACE_PROJECTION_VERSION
      : profileVersion === NATIVE_EXPRESSION_PORTABLE_PROFILE_VERSION ? RL_PORTABLE_RENDERED_SURFACE_PROJECTION_VERSION
      : profileVersion === NATIVE_EXPRESSION_SECTION_ALIGNED_PROFILE_VERSION ? RL_SECTION_ALIGNED_RENDERED_SURFACE_PROJECTION_VERSION
      : profileVersion === NATIVE_EXPRESSION_DOCUMENT_PROFILE_VERSION ? RL_DOCUMENT_RENDERED_SURFACE_PROJECTION_VERSION
      : profileVersion === NATIVE_EXPRESSION_ACCESSIBLE_PROFILE_VERSION ? RL_ACCESSIBLE_RENDERED_SURFACE_PROJECTION_VERSION
      : profileVersion === NATIVE_EXPRESSION_NAVIGATION_PROFILE_VERSION ? RL_NAVIGATION_RENDERED_SURFACE_PROJECTION_VERSION
      : profileVersion === NATIVE_EXPRESSION_SCOPED_SURFACE_PROFILE_VERSION
      ? RL_SCOPED_RENDERED_SURFACE_PROJECTION_VERSION : RL_RENDERED_SURFACE_PROJECTION_VERSION,
    sourceCandidateHash: sha(JSON.stringify(sourceCandidate)),
    renderedSurfaceHash: sha(JSON.stringify(candidate)),
    originalContextHash: sha(original), reviewContextHash: sha(JSON.stringify(reviewContext)),
    renderer: outcomeRlCustomerMarkdownRendererForProfile(profileVersion),
    ...([NATIVE_EXPRESSION_SECTION_ALIGNED_PROFILE_VERSION, NATIVE_EXPRESSION_PORTABLE_PROFILE_VERSION, NATIVE_EXPRESSION_VISIBLE_QUOTE_PROFILE_VERSION, NATIVE_EXPRESSION_QUOTE_SPACING_PROFILE_VERSION, NATIVE_EXPRESSION_ANSWER_SUMMARY_PROFILE_VERSION, NATIVE_EXPRESSION_LABELLED_QUOTE_PROFILE_VERSION, NATIVE_EXPRESSION_QUOTE_LEAD_IN_PROFILE_VERSION, NATIVE_EXPRESSION_CONTEXTUAL_CITATION_PROFILE_VERSION, NATIVE_EXPRESSION_EVIDENCE_LOCATION_PROFILE_VERSION].includes(profileVersion)
      ? { sectionLayout: buildGovernedDraftSectionLayoutReceipt(sourceCandidate, { profileVersion }) } : {}),
    ...([NATIVE_EXPRESSION_NAVIGATION_PROFILE_VERSION, NATIVE_EXPRESSION_ACCESSIBLE_PROFILE_VERSION, NATIVE_EXPRESSION_DOCUMENT_PROFILE_VERSION, NATIVE_EXPRESSION_SECTION_ALIGNED_PROFILE_VERSION, NATIVE_EXPRESSION_PORTABLE_PROFILE_VERSION, NATIVE_EXPRESSION_VISIBLE_QUOTE_PROFILE_VERSION, NATIVE_EXPRESSION_QUOTE_SPACING_PROFILE_VERSION, NATIVE_EXPRESSION_ANSWER_SUMMARY_PROFILE_VERSION, NATIVE_EXPRESSION_LABELLED_QUOTE_PROFILE_VERSION, NATIVE_EXPRESSION_QUOTE_LEAD_IN_PROFILE_VERSION, NATIVE_EXPRESSION_CONTEXTUAL_CITATION_PROFILE_VERSION, NATIVE_EXPRESSION_EVIDENCE_LOCATION_PROFILE_VERSION].includes(profileVersion)
      ? { navigationMove: buildGovernedDraftNavigationMoveReceipt(sourceCandidate) } : {}),
  } }
}
