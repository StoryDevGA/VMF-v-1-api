import { createHash } from 'node:crypto'
import { afterEach, describe, expect, jest, test } from '@jest/globals'
import RuntimeSupportAsset from '../models/RuntimeSupportAsset.js'
import RuntimeAgent from '../models/RuntimeAgent.js'
import { resolveRuntimeSupportAssets } from '../services/sectionExecutionContractService.js'

const content = 'Synthetic support guidance.'
const asset = (assetKey, text = content) => ({ assetKey, content: text, contentHash: createHash('sha256').update(text).digest('hex'),
  byteLength: Buffer.byteLength(text), assetType: 'GUIDANCE', mimeType: 'text/markdown', storageKey: 'renamed.md',
  ownerType: 'RuntimeSkill', ownerKey: 'skill-context' })
const args = (reference) => ({
  frameworkPackage: { frameworkKey: 'VMF', packageKey: 'package-vmf', version: '3.1.5',
    sections: [{ sectionKey: 'customer-context', runtimePath: 'framework_state.sections.customer_context' }] },
  runtimeSkill: { key: 'skill-context', referenceAssets: [{ status: 'ACTIVE', isRuntimeAccessible: true, ...reference }] },
  sectionKey: 'customer-context', runtimePath: 'framework_state.sections.customer_context',
})
const mockRows = (rows) => {
  const lean = jest.fn().mockResolvedValue(rows)
  const select = jest.fn().mockReturnValue({ lean })
  const find = jest.spyOn(RuntimeSupportAsset, 'find').mockReturnValue({ select })
  return { find, select }
}
afterEach(() => jest.restoreAllMocks())

test('explicit shared guidance requires its actual active locked owner and is never inferred from a filename', async () => {
  const options = args({ assetId: 'asset-shared-guide' })
  options.frameworkPackage.dependencyLock = { references: [{ collectionKey: 'RuntimeAgent', id: 'agent-id',
    key: 'shared-agent', componentVersion: 1, lineageId: 'agent-id' }] }
  mockRows([{ ...asset('shared-guide'), ownerType: 'RuntimeAgent', ownerKey: 'shared-agent' }])
  const rows = [{ stableId: 'agent-id', key: 'shared-agent', componentVersion: 1, lineageId: 'agent-id',
    status: 'ACTIVE', versionStatus: 'ACTIVE', isLocked: true, supportedFrameworkKeys: ['VMF'] }]
  jest.spyOn(RuntimeAgent, 'find').mockReturnValue({ lean: async () => rows })
  expect((await resolveRuntimeSupportAssets(options)).map(row => row.assetKey)).toEqual(['shared-guide'])
  rows[0].componentVersion = 2
  await expect(resolveRuntimeSupportAssets(options)).rejects.toMatchObject({ details: { assetResolution: 'MISSING', eligibleStoredAssetCount: 0 } })
})

test('undeclared shared guidance is not read or selected and is excluded from integrity diagnostic counts', async () => {
  const wrongHash = { ...asset('own-guide'), contentHash: 'a'.repeat(64) }
  mockRows([wrongHash, { ...asset('shared-guide'), ownerType: 'RuntimeAgent', ownerKey: 'shared-agent' }])
  const find = jest.spyOn(RuntimeAgent, 'find')
  await expect(resolveRuntimeSupportAssets(args({ assetId: 'asset-own-guide' }))).rejects.toMatchObject({
    details: { assetResolution: 'HASH_MISMATCH', eligibleStoredAssetCount: 1 },
  })
  expect(find).not.toHaveBeenCalled()
})

describe('section execution support asset identities', () => {
  test('declared ID wins over mismatched filename and retains exact package/owner scope', async () => {
    const { find, select } = mockRows([asset('guidance'), asset('wrong-file')])
    const result = await resolveRuntimeSupportAssets(args({ assetId: 'asset-guidance', storageKey: 'wrong-file.md' }))
    expect(result.map(row => row.assetKey)).toEqual(['guidance'])
    expect(find).toHaveBeenCalledWith({ packageKey: 'package-vmf', packageVersion: '3.1.5',
      $or: [{ ownerKey: 'skill-context', ownerType: 'RuntimeSkill' }, { ownerType: { $in: ['RuntimeAgent', 'WorkflowPolicy'] } }],
      status: 'ACTIVE', runtimeAccessible: true })
    expect(select).toHaveBeenCalledWith('+content')
  })

  test('missing declared ID fails closed even when the filename resolves', async () => {
    mockRows([asset('fallback')])
    await expect(resolveRuntimeSupportAssets(args({ assetId: 'asset-missing', storageKey: 'fallback.md' })))
      .rejects.toMatchObject({ status: 409, code: 'CONFLICT',
        message: 'Package "package-vmf" v3.1.5, skill "skill-context" has no active, runtime-accessible match for support asset ID "asset-missing" (0 matches; 1 eligible asset for this skill). Verify or install the matching active, runtime-accessible asset for this exact package and skill, then validate the package before retrying.',
        details: expect.objectContaining({ reason: 'DEPENDENCY_LOCK_EVIDENCE_MISMATCH',
          contractIssue: 'RUNTIME_SUPPORT_ASSETS_MISSING', packageKey: 'package-vmf', packageVersion: '3.1.5',
          skillKey: 'skill-context', assetId: 'asset-missing', matchCount: 0,
          assetResolution: 'MISSING', eligibleStoredAssetCount: 1, eligibleDeclaredIdentityCount: 1 }) })
  })

  test.each([undefined, ''])('legacy absent ID %s resolves by filename', async (assetId) => {
    mockRows([asset('legacy')])
    const result = await resolveRuntimeSupportAssets(args({ assetId, storageKey: 'folder/legacy.md' }))
    expect(result.map(row => row.assetKey)).toEqual(['legacy'])
  })

  test.each(['guide.part', 'guide_part', 'guide--part'])('preserves valid assetKey punctuation: %s', async (key) => {
    mockRows([asset(key)])
    const result = await resolveRuntimeSupportAssets(args({ assetId: 'asset-guide-part', storageKey: 'unrelated.md' }))
    expect(result[0].assetKey).toBe(key)
  })

  test('rejects lossy ID ambiguity instead of choosing one asset', async () => {
    mockRows([asset('guide.part'), asset('guide_part')])
    await expect(resolveRuntimeSupportAssets(args({ assetId: 'asset-guide-part' })))
      .rejects.toMatchObject({ message: expect.stringContaining('has an ambiguous support asset ID "asset-guide-part" (2 matches; 2 eligible assets for this skill). Resolve the ambiguous asset mapping'),
        details: expect.objectContaining({ contractIssue: 'RUNTIME_SUPPORT_ASSETS_MISSING',
          packageKey: 'package-vmf', packageVersion: '3.1.5', skillKey: 'skill-context',
          assetId: 'asset-guide-part', matchCount: 2, assetResolution: 'AMBIGUOUS', eligibleStoredAssetCount: 2 }) })
  })

  test('missing legacy asset fails closed', async () => {
    mockRows([])
    await expect(resolveRuntimeSupportAssets(args({ storageKey: 'missing.md' })))
      .rejects.toMatchObject({ message: expect.stringContaining('support asset key "missing" (0 matches; 0 eligible assets for this skill)'),
        details: expect.objectContaining({ assetKey: 'missing', matchCount: 0, assetResolution: 'MISSING' }) })
  })

  test('missing declared ID names the exact package/skill and zero eligible count without claiming all references are absent', async () => {
    mockRows([])
    await expect(resolveRuntimeSupportAssets(args({ assetId: 'asset-missing' }))).rejects.toMatchObject({
      message: 'Package "package-vmf" v3.1.5, skill "skill-context" has no active, runtime-accessible match for support asset ID "asset-missing" (0 matches; 0 eligible assets for this skill). Verify or install the matching active, runtime-accessible asset for this exact package and skill, then validate the package before retrying.',
      details: expect.objectContaining({ matchCount: 0, eligibleStoredAssetCount: 0, eligibleDeclaredIdentityCount: 1 }),
    })
  })

  test.each([{ assetId: 'asset-guidance', isAdminOnly: true }, {}])('no eligible declared identity %j does not infer a stored asset count', async reference => {
    const { find } = mockRows([asset('guidance')])
    const failure = await resolveRuntimeSupportAssets(args(reference)).catch(error => error)
    expect(failure).toMatchObject({ status: 409, code: 'CONFLICT',
      message: expect.stringContaining('has no eligible declared runtime support asset identities. Verify its active, runtime-accessible support references'),
      details: expect.objectContaining({ reason: 'DEPENDENCY_LOCK_EVIDENCE_MISMATCH', contractIssue: 'RUNTIME_SUPPORT_ASSETS_MISSING',
        packageKey: 'package-vmf', packageVersion: '3.1.5', skillKey: 'skill-context',
        assetResolution: 'NO_ELIGIBLE_DECLARED_IDENTITIES', declaredReferenceCount: 1, eligibleDeclaredIdentityCount: 0 }) })
    expect(failure.details).not.toHaveProperty('eligibleStoredAssetCount')
    expect(find).not.toHaveBeenCalled()
  })

  test('integrity guidance names the scoped asset without exposing content or storage URLs', async () => {
    const row = { ...asset('guidance', 'PRIVATE_GUIDANCE_SENTINEL'), contentHash: '0'.repeat(64),
      storageKey: 'https://private.example/internal-guidance.md' }
    mockRows([row])
    const failure = await resolveRuntimeSupportAssets(args({ assetId: 'asset-guidance' })).catch(error => error)
    expect(failure).toMatchObject({ status: 409, code: 'CONFLICT',
      message: expect.stringContaining('skill "skill-context" support asset key "guidance" failed content integrity checks. Verify the asset content, recorded hash and byte length'),
      details: expect.objectContaining({ contractIssue: 'RUNTIME_SUPPORT_ASSET_HASH_MISMATCH',
        assetKey: 'guidance', assetResolution: 'HASH_MISMATCH', eligibleStoredAssetCount: 1 }) })
    expect(`${failure.message} ${JSON.stringify(failure.details)}`).not.toMatch(/PRIVATE_GUIDANCE_SENTINEL|private\.example|internal-guidance\.md/)
    expect(failure.details).not.toHaveProperty('content')
    expect(failure.details).not.toHaveProperty('storageKey')
  })

  test.each(['EMPTY', 'OVERSIZED'])('%s assets keep the existing bound/rejection and explain the scoped correction', async resolution => {
    const options = args({ assetId: 'asset-guidance' })
    const rows = resolution === 'EMPTY' ? [asset('guidance', '')] : [asset('guidance', 'x'.repeat(60000)), asset('second', 'y'.repeat(60000))]
    if (resolution === 'OVERSIZED') options.runtimeSkill.referenceAssets.push({ assetId: 'asset-second', status: 'ACTIVE', isRuntimeAccessible: true })
    mockRows(rows)
    const failure = await resolveRuntimeSupportAssets(options).catch(error => error)
    expect(failure).toMatchObject({ status: 409, code: 'CONFLICT',
      details: expect.objectContaining({ reason: 'DEPENDENCY_LOCK_EVIDENCE_MISMATCH',
        contractIssue: 'RUNTIME_SUPPORT_ASSETS_OVERSIZED', packageKey: 'package-vmf', packageVersion: '3.1.5',
        skillKey: 'skill-context', assetResolution: resolution, maxTotalBytes: 98304,
        totalBytes: resolution === 'EMPTY' ? 0 : 120000, eligibleStoredAssetCount: rows.length }) })
    expect(failure.message).toContain(resolution === 'EMPTY' ? 'empty runtime support assets (0 bytes)' : '120000 bytes, exceeding the 98304-byte execution limit')
    expect(failure.details.correctionHint).toContain('then validate the package before retrying')
  })
})
