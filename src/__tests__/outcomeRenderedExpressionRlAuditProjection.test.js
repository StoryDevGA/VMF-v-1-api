import { createHash } from 'node:crypto'
import { describe, expect, test } from '@jest/globals'
import { buildOutcomeRlAuditOmissionReceipt,
  projectOutcomeRlRenderAuditContext, RL_RENDER_AUDIT_RECIPE_PROJECTION_VERSION } from '../services/outcomeRenderedExpressionRlAuditProjection.js'

const sha = value => createHash('sha256').update(value, 'utf8').digest('hex')
const context = () => ({
  candidate: { title: 'Unit source-attributed briefing', sections: [{ body: 'Exact source text and qualification.' }] },
  methodDocument: { content: 'Preserve source meaning and qualification.' },
  selectedOutputDocuments: [{ content: 'Preserve the selected schema headings.' }],
  evidenceToMeaning: { mode: 'NATIVE_SOURCE_ASSERTIONS', projectionHash: 'a'.repeat(64),
    nativeSourceProposal: { assertions: [
      { evidenceReference: 'evidence-one', sourceReference: 'source-one', sourceUrl: 'https://example.org/source',
        exactExcerpt: 'Exact source text.', capture: { start: 0, end: 18 },
        review: { rationale: 'Unit operator note — retain privately.', status: 'ACCEPTED', actor: 'reviewer', at: '2026-12-03T10:00:00Z' },
        unknowns: ['Source assertion is not independently verified.'], restrictions: ['NO_STRONGER_CLAIM'] },
      { evidenceReference: 'evidence-two', sourceReference: 'source-one', exactExcerpt: 'Another exact source text.',
        review: { status: 'ACCEPTED', actor: 'reviewer', rationale: 'Second private operator rationale.', at: '2026-12-03T10:00:00Z' },
        unknowns: ['Currentness is unknown.'], restrictions: ['NO_INFERRED_EFFECTIVE_TIME'] },
    ] } },
})

describe('rendered-expression audit projection', () => {
  test('omits only operator rationale fields while preserving complete source and rendered content', () => {
    const original = context(), before = JSON.stringify(original)
    const { reviewContext, projectionReceipt } = projectOutcomeRlRenderAuditContext(original)
    const expected = structuredClone(original)
    expected.evidenceToMeaning.nativeSourceProposal.assertions.forEach(assertion => { delete assertion.review.rationale })
    expect(reviewContext).toEqual(expected)
    expect(reviewContext.candidate).toEqual(original.candidate)
    expect(reviewContext.methodDocument).toEqual(original.methodDocument)
    expect(reviewContext.selectedOutputDocuments).toEqual(original.selectedOutputDocuments)
    expect(reviewContext.evidenceToMeaning.projectionHash).toBe(original.evidenceToMeaning.projectionHash)
    expect(reviewContext.evidenceToMeaning.nativeSourceProposal.assertions[0].review).toEqual({
      status: 'ACCEPTED', actor: 'reviewer', at: '2026-12-03T10:00:00Z',
    })
    expect(projectionReceipt.originalContextHash).toBe(sha(before))
    expect(projectionReceipt.reviewContextHash).toBe(sha(JSON.stringify(reviewContext)))
    const omissionReceipt = buildOutcomeRlAuditOmissionReceipt(original.evidenceToMeaning)
    expect(projectionReceipt).toEqual({ ...omissionReceipt,
      originalContextHash: sha(before), reviewContextHash: sha(JSON.stringify(reviewContext)) })
    expect(omissionReceipt.omissions[0]).toEqual({ path: 'evidenceToMeaning.nativeSourceProposal.assertions.0.review.rationale',
      evidenceReference: 'evidence-one', valueHash: sha(original.evidenceToMeaning.nativeSourceProposal.assertions[0].review.rationale),
      byteCount: Buffer.byteLength(original.evidenceToMeaning.nativeSourceProposal.assertions[0].review.rationale, 'utf8') })
    expect(JSON.stringify(projectionReceipt)).not.toContain('retain privately')
    expect(JSON.stringify(reviewContext)).not.toContain('Second private operator rationale')
    expect(JSON.stringify(original)).toBe(before)
    expect(projectOutcomeRlRenderAuditContext(original)).toEqual({ reviewContext, projectionReceipt })
  })

  test('does not remove identical text from the candidate, quotations, source restrictions or selected documents', () => {
    const original = context(), note = original.evidenceToMeaning.nativeSourceProposal.assertions[0].review.rationale
    original.candidate.sections[0].body = note
    original.evidenceToMeaning.nativeSourceProposal.assertions[0].exactExcerpt = note
    original.evidenceToMeaning.nativeSourceProposal.assertions[0].restrictions = [note]
    original.selectedOutputDocuments[0].content = note
    const { reviewContext } = projectOutcomeRlRenderAuditContext(original)
    expect(reviewContext.candidate.sections[0].body).toBe(note)
    expect(reviewContext.evidenceToMeaning.nativeSourceProposal.assertions[0].exactExcerpt).toBe(note)
    expect(reviewContext.evidenceToMeaning.nativeSourceProposal.assertions[0].restrictions).toEqual([note])
    expect(reviewContext.selectedOutputDocuments[0].content).toBe(note)
    expect(reviewContext.evidenceToMeaning.nativeSourceProposal.assertions[0].review).not.toHaveProperty('rationale')
  })

  test('records and reverses an existing empty string without adding a nonempty-rationale gate', () => {
    const original = context()
    original.evidenceToMeaning.nativeSourceProposal.assertions[0].review.rationale = ''
    const before = JSON.stringify(original)
    const { reviewContext, projectionReceipt } = projectOutcomeRlRenderAuditContext(original)
    expect(projectionReceipt.omissions[0]).toMatchObject({ valueHash: sha(''), byteCount: 0 })
    expect(projectionReceipt.originalContextHash).toBe(sha(before))
    expect(reviewContext.evidenceToMeaning.nativeSourceProposal.assertions[0].review).not.toHaveProperty('rationale')
    expect(JSON.stringify(original)).toBe(before)
  })

  test('v2 omits the v3 rendering recipe as non-rendered metadata and restores original root key order privately', () => {
    const nativeExpression = { profileVersion: 'native-readable-expression.v3', sections: [{
      sourceQualification: '', qualification: 'Exact visible qualifier.',
      edits: [{ kind: 'ROLE_PREFIX', before: 'Private recipe-only original label.', after: '' }],
    }] }
    const original = { nativeExpression, ...context() }, before = JSON.stringify(original)
    const result = projectOutcomeRlRenderAuditContext(original)
    const omissionReceipt = buildOutcomeRlAuditOmissionReceipt(original.evidenceToMeaning, {
      version: RL_RENDER_AUDIT_RECIPE_PROJECTION_VERSION, nativeExpression,
    })
    expect(result.projectionReceipt.contractVersion).toBe('rl-render-audit-projection.v2')
    expect(result.reviewContext).not.toHaveProperty('nativeExpression')
    const recipeOmission = result.projectionReceipt.omissions.at(-1)
    expect(recipeOmission).toEqual({ path: 'nativeExpression', valueHash: sha(JSON.stringify(nativeExpression)),
      byteCount: Buffer.byteLength(JSON.stringify(nativeExpression), 'utf8') })
    expect(recipeOmission).not.toHaveProperty('evidenceReference')
    expect(result.projectionReceipt).toEqual({ ...omissionReceipt, originalContextHash: sha(before),
      reviewContextHash: sha(JSON.stringify(result.reviewContext)) })
    expect(result.reviewContext.candidate).toEqual(original.candidate)
    expect(result.reviewContext.selectedOutputDocuments).toEqual(original.selectedOutputDocuments)
    expect(JSON.stringify(result)).not.toContain('Private recipe-only original label.')
    expect(JSON.stringify(original)).toBe(before)
    expect(() => projectOutcomeRlRenderAuditContext(original, { version: 'rl-render-audit-projection.v1' })).toThrow()
  })

  test.each(['native-readable-expression.v1', 'native-readable-expression.v2'])(
    'retains the complete historical %s rendering recipe under audit v1', profileVersion => {
      const original = { nativeExpression: { profileVersion, sections: [] }, ...context() }
      const result = projectOutcomeRlRenderAuditContext(original)
      expect(result.projectionReceipt.contractVersion).toBe('rl-render-audit-projection.v1')
      expect(result.reviewContext.nativeExpression).toEqual(original.nativeExpression)
      expect(result.projectionReceipt.omissions.some(row => row.path === 'nativeExpression')).toBe(false)
      expect(() => projectOutcomeRlRenderAuditContext(original, { version: RL_RENDER_AUDIT_RECIPE_PROJECTION_VERSION })).toThrow()
    })

  test.each(['non-native', 'empty assertions', 'missing rationale', 'non-string rationale', 'duplicate reference', 'missing review'])(
    'rejects %s instead of silently broadening audit omission', kind => {
      const original = context(), projection = original.evidenceToMeaning, assertions = projection.nativeSourceProposal.assertions
      if (kind === 'non-native') projection.mode = 'OTHER'
      if (kind === 'empty assertions') projection.nativeSourceProposal.assertions = []
      if (kind === 'missing rationale') delete assertions[0].review.rationale
      if (kind === 'non-string rationale') assertions[0].review.rationale = { text: 'not a string' }
      if (kind === 'duplicate reference') assertions[1].evidenceReference = assertions[0].evidenceReference
      if (kind === 'missing review') delete assertions[0].review
      expect(() => buildOutcomeRlAuditOmissionReceipt(projection)).toThrow()
      expect(() => projectOutcomeRlRenderAuditContext(original)).toThrow()
    })
})
