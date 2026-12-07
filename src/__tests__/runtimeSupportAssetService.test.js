import { afterEach, expect, jest, test } from '@jest/globals'
import { createHash } from 'node:crypto'
import RuntimeAgent from '../models/RuntimeAgent.js'
import WorkflowPolicy from '../models/WorkflowPolicy.js'
import { buildRuntimeSupportAssetCopies, readSharedRuntimeSupportAssetOwners,
  runtimeSupportAssetOwnerAllowed } from '../services/runtimeSupportAssetService.js'

// Unit-only content/query doubles, not database/transaction/concurrency proof.
const actor = '111111111111111111111111'
const source = () => ({ frameworkKey: 'VMF', packageKey: 'source', version: '1.0.0', dependencyLock: { references: [
  { collectionKey: 'RuntimeSkill', key: 'own-skill', id: 'skill-own', componentVersion: 1 },
  { collectionKey: 'RuntimeAgent', key: 'agent-own', id: 'agent-id', componentVersion: 1, lineageId: 'agent-id' },
  { collectionKey: 'WorkflowPolicy', key: 'policy-own', id: 'policy-id', componentVersion: 1, lineageId: 'policy-id' },
] } })
const asset = (extra = {}) => ({ stableId: 'source@1.0.0:own-guidance', frameworkKey: 'VMF', packageKey: 'source',
  packageVersion: '1.0.0', assetKey: 'own-guidance', ownerType: 'RuntimeSkill', ownerKey: 'own-skill',
  assetType: 'GUIDANCE', mimeType: 'text/markdown', status: 'ACTIVE', runtimeAccessible: true,
  storageKey: 'guidance.md', content: 'Unit guidance.', byteLength: 14,
  contentHash: createHash('sha256').update('Unit guidance.').digest('hex'), createdBy: actor, ...extra })
const owner = (type = 'RuntimeAgent') => ({ stableId: type === 'RuntimeAgent' ? 'agent-id' : 'policy-id',
  key: type === 'RuntimeAgent' ? 'agent-own' : 'policy-own', componentVersion: 1, isLocked: true,
  lineageId: type === 'RuntimeAgent' ? 'agent-id' : 'policy-id', status: 'ACTIVE', versionStatus: 'ACTIVE',
  [type === 'RuntimeAgent' ? 'supportedFrameworkKeys' : 'frameworkKeys']: ['VMF'] })
const query = rows => ({ session: jest.fn().mockReturnThis(), lean: jest.fn().mockResolvedValue(rows) })
const destination = { frameworkKey: 'VMF', packageKey: 'target', version: '2.0.0' }
afterEach(() => jest.restoreAllMocks())

test('copies immutable content with new destination identities and records source-owner exclusions', () => {
  const assets = [asset(), asset({ assetKey: 'unbound', ownerKey: 'unbound' })], before = structuredClone(assets)
  const result = buildRuntimeSupportAssetCopies({ sourcePackage: source(), destinationPackage: destination, assets, actorUserId: actor })
  expect(result.records).toHaveLength(1)
  expect(result.records[0]).toMatchObject({ stableId: 'target@2.0.0:own-guidance', packageKey: 'target', packageVersion: '2.0.0',
    content: assets[0].content, contentHash: assets[0].contentHash, byteLength: assets[0].byteLength, ownerKey: 'own-skill' })
  expect(result.records[0]).not.toHaveProperty('_id')
  expect(result.excluded).toEqual([{ assetKey: 'unbound', ownerType: 'RuntimeSkill', ownerKey: 'unbound' }])
  expect(result.manifestHash).toMatch(/^[a-f0-9]{64}$/)
  expect(assets).toEqual(before)
})
test.each(['hash', 'bytes', 'source identity', 'empty', 'duplicate'])('rejects corrupt source %s rather than inventing a copy', kind => {
  const row = asset()
  if (kind === 'hash') row.contentHash = 'a'.repeat(64)
  if (kind === 'bytes') row.byteLength += 1
  if (kind === 'source identity') row.packageVersion = '0.0.0'
  if (kind === 'empty') row.content = ''
  expect(() => buildRuntimeSupportAssetCopies({ sourcePackage: source(), destinationPackage: destination,
    assets: kind === 'duplicate' ? [row, row] : [row], actorUserId: actor })).toThrow('Source package support asset')
})
test('zero-asset legacy source needs no invented authority; nonempty assets require an owner declaration', () => {
  expect(buildRuntimeSupportAssetCopies({ sourcePackage: {}, destinationPackage: destination, assets: [], actorUserId: actor }).records).toEqual([])
  expect(() => buildRuntimeSupportAssetCopies({ sourcePackage: {}, destinationPackage: destination, assets: [asset()], actorUserId: actor }))
    .toThrow('no declared owner authority')
})
test.each(['RuntimeAgent', 'WorkflowPolicy'])('resolves actual locked shared %s without changing its real owner', async type => {
  const row = asset({ ownerType: type, ownerKey: type === 'RuntimeAgent' ? 'agent-own' : 'policy-own' })
  const q = query([owner(type)]), Model = type === 'RuntimeAgent' ? RuntimeAgent : WorkflowPolicy
  jest.spyOn(Model, 'find').mockReturnValue(q)
  const session = {}, valid = await readSharedRuntimeSupportAssetOwners({ frameworkPackage: source(), assets: [row], session })
  expect(q.session).toHaveBeenCalledWith(session)
  expect(runtimeSupportAssetOwnerAllowed(row, { key: 'another-skill' }, valid)).toBe(true)
  expect(runtimeSupportAssetOwnerAllowed(asset(), { key: 'another-skill' }, valid)).toBe(false)
  expect(buildRuntimeSupportAssetCopies({ sourcePackage: source(), destinationPackage: destination,
    assets: [row], actorUserId: actor }).records[0].ownerType).toBe(type)
})
test.each(['missing row', 'duplicate row', 'version', 'status', 'versionStatus', 'lock', 'lineage', 'framework', 'key',
  'missing stable ID', 'missing version', 'zero version', 'duplicate reference'])('rejects shared owner %s', async kind => {
  const pkg = source(), row = owner(), ref = pkg.dependencyLock.references[1]
  let rows = [row]
  if (kind === 'missing row') rows = []
  if (kind === 'duplicate row') rows.push({ ...row })
  if (kind === 'version') row.componentVersion = 2
  if (kind === 'status') row.status = 'DRAFT'
  if (kind === 'versionStatus') row.versionStatus = 'DRAFT'
  if (kind === 'lock') row.isLocked = false
  if (kind === 'lineage') row.lineageId = 'other'
  if (kind === 'framework') row.supportedFrameworkKeys = ['OTHER']
  if (kind === 'key') row.key = 'other'
  if (kind === 'missing stable ID') { delete ref.id; delete row.stableId }
  if (kind === 'missing version') { delete ref.componentVersion; delete row.componentVersion }
  if (kind === 'zero version') { ref.componentVersion = 0; row.componentVersion = 0 }
  if (kind === 'duplicate reference') pkg.dependencyLock.references.push({ ...ref })
  jest.spyOn(RuntimeAgent, 'find').mockReturnValue(query(rows))
  const valid = await readSharedRuntimeSupportAssetOwners({ frameworkPackage: pkg,
    assets: [asset({ ownerType: 'RuntimeAgent', ownerKey: 'agent-own' })] })
  expect(valid.size).toBe(0)
})
test('does not replace a rejected shared-owner dependency with an empty success', async () => {
  jest.spyOn(RuntimeAgent, 'find').mockReturnValue({ lean: jest.fn().mockRejectedValue(new Error('dependency rejected')) })
  await expect(readSharedRuntimeSupportAssetOwners({ frameworkPackage: source(),
    assets: [asset({ ownerType: 'RuntimeAgent', ownerKey: 'agent-own' })] })).rejects.toThrow('dependency rejected')
})
