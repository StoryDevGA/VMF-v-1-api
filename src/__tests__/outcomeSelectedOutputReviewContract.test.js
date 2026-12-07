import { readFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { describe, expect, jest, test } from '@jest/globals'
import { buildOutcomeSelectedOutputReviewContract, assertOutcomeSelectedOutputReviewContract,
  assertOutcomeSelectedOutputReviewDocuments, loadOutcomeSelectedOutputReviewDocuments,
  selectedOutputReviewDocumentReceipts } from '../services/outcomeSelectedOutputReviewContract.js'

const hash = content => `sha256:${createHash('sha256').update(content, 'utf8').digest('hex')}`
const fixture = async () => {
  const [type, schema] = await Promise.all([
    readFile(new URL('./fixtures/governed-response-type-v0.3-captured.md', import.meta.url), 'utf8'),
    readFile(new URL('./fixtures/governed-response-schema-v0.2-captured.md', import.meta.url), 'utf8'),
  ])
  const contents = [type, schema, '# Unit audience\nKeep source qualifications explicit for the intended reader.\n']
  const roles = ['OUTPUT_TYPE_DEFINITION', 'OUTPUT_SCHEMA', 'AUDIENCE']
  const packs = roles.map((packType, index) => ({ packType, packId: `selected-pack-${index}`,
    packKey: ['governed-response', 'governed-response-schema', 'unit-audience'][index], versionId: `selected-version-${index}`,
    semanticVersion: '1.0.0', contentHash: hash(contents[index]), activationId: `selected-activation-${index}`,
    stageAssignments: [index === 2 ? 'FRAMEWORK_GUIDANCE' : 'OUTPUT_SHAPING'] }))
  const plan = { payload: { resolution: { selectedPacks: packs }, stagePlan: [
    { stageKey: 'FRAMEWORK_GUIDANCE', assignedActivationIds: [packs[2].activationId] },
    { stageKey: 'OUTPUT_SHAPING', assignedActivationIds: packs.slice(0, 2).map(pack => pack.activationId) },
    { stageKey: 'RENDERED_EXPRESSION_RL', assignedActivationIds: ['unit-rl-only'] },
  ] } }
  const projection = { mode: 'NATIVE_SOURCE_ASSERTIONS', sectionLedger: [
    { targetSectionKey: 'response-purpose-or-question-addressed', heading: 'Response purpose or question addressed.' },
    { targetSectionKey: 'direct-answer-or-current-conclusion', heading: 'Direct answer or current conclusion.' },
  ] }
  const contract = buildOutcomeSelectedOutputReviewContract({ plan, projection })
  const documents = contract.packs.map((pack, index) => ({ source: { ...pack, contentFormat: 'MARKDOWN' }, content: contents[index] }))
  return { plan, projection, contract, documents, contents }
}

describe('selected native output review requirements', () => {
  test('carries complete selected source bytes and their real owning-stage assignments without an RL execution assignment', async () => {
    const f = await fixture(), before = JSON.stringify({ plan: f.plan, projection: f.projection })
    const loadPackContent = jest.fn(async ({ packId }) => {
      const index = f.contract.packs.findIndex(pack => pack.packId === packId)
      return { ...f.contract.packs[index], available: true, status: 'ACTIVE', contentFormat: 'MARKDOWN', content: f.contents[index] }
    })
    const documents = await loadOutcomeSelectedOutputReviewDocuments({ contract: f.contract, loadPackContent })
    expect(documents).toEqual(f.documents)
    expect(documents[1].content).toContain('1. Response purpose or question addressed.')
    expect(documents[1].content).toContain('2. Direct answer or current conclusion.')
    expect(documents[2].source.stageAssignments).toEqual(['FRAMEWORK_GUIDANCE'])
    expect(documents.every(document => !document.source.stageAssignments.includes('RENDERED_EXPRESSION_RL'))).toBe(true)
    expect(f.contract.packs.map(pack => pack.packType)).toEqual(['OUTPUT_TYPE_DEFINITION', 'OUTPUT_SCHEMA', 'AUDIENCE'])
    expect(selectedOutputReviewDocumentReceipts(documents, f.contract)).toEqual(documents.map(({ source, content }) => ({
      ...source, characterCount: content.length, byteCount: Buffer.byteLength(content, 'utf8'),
    })))
    expect(JSON.stringify({ plan: f.plan, projection: f.projection })).toBe(before)
  })

  test.each(['missing audience', 'duplicate schema', 'wrong activation', 'missing owning stage', 'invented assignment'])(
    'refuses %s instead of inventing selected requirements', async kind => {
      const f = await fixture()
      if (kind === 'missing audience') f.plan.payload.resolution.selectedPacks.pop()
      if (kind === 'duplicate schema') f.plan.payload.resolution.selectedPacks.push(f.plan.payload.resolution.selectedPacks[1])
      if (kind === 'wrong activation') f.plan.payload.resolution.selectedPacks[0].activationId = 'other-activation'
      if (kind === 'missing owning stage') f.plan.payload.stagePlan = f.plan.payload.stagePlan.filter(stage => stage.stageKey !== 'FRAMEWORK_GUIDANCE')
      if (kind === 'invented assignment') f.plan.payload.resolution.selectedPacks[2].stageAssignments.push('RENDERED_EXPRESSION_RL')
      expect(() => buildOutcomeSelectedOutputReviewContract(f)).toThrow()
    })

  test.each(['content', 'version', 'role', 'assignment', 'order', 'extra field'])('rejects changed document %s', async kind => {
    const f = await fixture(), documents = structuredClone(f.documents)
    if (kind === 'content') documents[1].content += '\nChanged requirements.'
    if (kind === 'version') documents[1].source.versionId = 'other-version'
    if (kind === 'role') documents[1].source.packType = 'STYLE'
    if (kind === 'assignment') documents[2].source.stageAssignments = ['RENDERED_EXPRESSION_RL']
    if (kind === 'order') documents.reverse()
    if (kind === 'extra field') documents[1].summary = 'Source replacement'
    expect(() => assertOutcomeSelectedOutputReviewDocuments(documents, f.contract)).toThrow()
  })

  test.each(['unavailable', 'inactive', 'wrong hash', 'wrong version'])('rejects %s loaded pack', async kind => {
    const f = await fixture()
    const loadPackContent = async ({ packId }) => {
      const index = f.contract.packs.findIndex(pack => pack.packId === packId)
      return { ...f.contract.packs[index], available: kind !== 'unavailable', status: kind === 'inactive' ? 'DRAFT' : 'ACTIVE',
        contentFormat: 'MARKDOWN', content: f.contents[index],
        ...(kind === 'wrong hash' ? { contentHash: hash('changed') } : {}),
        ...(kind === 'wrong version' ? { versionId: 'other-version' } : {}),
      }
    }
    await expect(loadOutcomeSelectedOutputReviewDocuments({ contract: f.contract, loadPackContent })).rejects.toThrow()
  })

  test('rejects private source text even when its supplied content hash matches', async () => {
    const f = await fixture(), privateText = 'api_key=not-a-real-provider-secret'
    f.contract.packs[2].contentHash = hash(privateText)
    f.documents[2] = { source: { ...f.contract.packs[2], contentFormat: 'MARKDOWN' }, content: privateText }
    expect(() => assertOutcomeSelectedOutputReviewDocuments(f.documents, f.contract)).toThrow()
  })

  test('rejects ambiguous section and descriptor shapes', async () => {
    const f = await fixture()
    expect(() => assertOutcomeSelectedOutputReviewContract({ ...f.contract, sections: [...f.contract.sections, f.contract.sections[0]] })).toThrow()
    expect(() => assertOutcomeSelectedOutputReviewContract({ ...f.contract, optionalDefaults: [] })).toThrow()
  })

  test.each(['STYLE', 'BRAND', 'VISUAL_SYSTEM', 'LANGUAGE', 'CHANNEL'])('does not silently discard a selected %s contract', async packType => {
    const f = await fixture()
    f.plan.payload.resolution.selectedPacks.push({ ...f.plan.payload.resolution.selectedPacks[0], packType })
    expect(() => buildOutcomeSelectedOutputReviewContract(f)).toThrow()
  })
})
