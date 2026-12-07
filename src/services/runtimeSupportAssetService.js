import { createHash } from 'node:crypto'
import RuntimeAgent from '../models/RuntimeAgent.js'
import WorkflowPolicy from '../models/WorkflowPolicy.js'
import RuntimeSupportAsset from '../models/RuntimeSupportAsset.js'

const ownerTypes = ['RuntimeSkill', 'RuntimeAgent', 'WorkflowPolicy']
const text = value => String(value || '').trim()
const ownerId = value => `${value.ownerType}:${text(value.ownerKey).toLowerCase()}`
const collection = value => text(value).toLowerCase().replace(/[^a-z0-9]/g, '')
const referencesFor = (pkg, type) => (pkg.dependencyLock?.references || [])
  .filter(ref => collection(ref.collectionKey || ref.componentType) === collection(type))
export const runtimeSupportAssetOwnerKeys = pkg => new Set(ownerTypes.flatMap(type =>
  referencesFor(pkg, type).map(ref => `${type}:${text(ref.key).toLowerCase()}`)))

// A snapshot key alone never authorizes shared guidance. Resolve its actual
// locked component; ordinary RuntimeSkill ownership remains the caller's own skill.
export const readSharedRuntimeSupportAssetOwners = async ({ frameworkPackage, assets, session = null, read }) => {
  const valid = new Set()
  for (const [type, Model, frameworks] of [
    ['RuntimeAgent', RuntimeAgent, 'supportedFrameworkKeys'], ['WorkflowPolicy', WorkflowPolicy, 'frameworkKeys'],
  ]) {
    const keys = new Set(assets.filter(asset => asset.ownerType === type).map(asset => text(asset.ownerKey).toLowerCase()))
    if (!keys.size) continue
    const refs = referencesFor(frameworkPackage, type).filter(ref => keys.has(text(ref.key).toLowerCase()))
    const ids = refs.filter(ref => text(ref.id || ref.stableId) && Number.isInteger(ref.componentVersion) && ref.componentVersion > 0)
      .map(ref => ref.id || ref.stableId)
    if (!ids.length) continue
    const query = Model.find({ stableId: { $in: ids } }, { stableId: 1, key: 1, componentVersion: 1,
      status: 1, versionStatus: 1, isLocked: 1, lineageId: 1, frameworkKeys: 1, supportedFrameworkKeys: 1 })
    const rows = await (read ? read(query) : (session ? query.session(session) : query).lean())
    for (const key of keys) {
      const matches = refs.filter(ref => text(ref.key).toLowerCase() === key)
      if (matches.length !== 1) continue
      const ref = matches[0], actual = rows.filter(row => text(row.stableId) === text(ref.id || ref.stableId))
      if (!text(ref.id || ref.stableId) || !Number.isInteger(ref.componentVersion) || ref.componentVersion < 1 || actual.length !== 1) continue
      const row = actual[0]
      if (text(row.key).toLowerCase() === key && row.componentVersion === ref.componentVersion
        && row.status === 'ACTIVE' && row.versionStatus === 'ACTIVE' && row.isLocked === true
        && (!ref.lineageId || row.lineageId === ref.lineageId)
        && Array.isArray(row[frameworks]) && row[frameworks].includes(frameworkPackage.frameworkKey)) valid.add(`${type}:${key}`)
    }
  }
  return valid
}

export const runtimeSupportAssetOwnerAllowed = (asset, skill, sharedOwners) => asset.ownerType === 'RuntimeSkill'
  ? text(asset.ownerKey).toLowerCase() === text(skill.key).toLowerCase()
  : ['RuntimeAgent', 'WorkflowPolicy'].includes(asset.ownerType) && sharedOwners.has(ownerId(asset))

const invalid = (message, details = {}) => { throw Object.assign(new Error(message), { status: 409, code: 'CONFLICT',
  details: { reason: 'FRAMEWORK_PACKAGE_SUPPORT_ASSET_INVALID', ...details } }) }

// Used by package clone and the reviewed one-off installer. Source records and
// content remain immutable; only the destination package identity/actor are new.
export const buildRuntimeSupportAssetCopies = ({ sourcePackage, destinationPackage, assets, actorUserId }) => {
  const owners = runtimeSupportAssetOwnerKeys(sourcePackage)
  if (assets.length && !owners.size) invalid('Source package support assets have no declared owner authority.')
  const records = [], excluded = [], seen = new Set()
  for (const asset of assets) {
    if (!owners.has(ownerId(asset))) {
      excluded.push({ assetKey: asset.assetKey, ownerType: asset.ownerType, ownerKey: asset.ownerKey })
      continue
    }
    if (asset.packageKey !== sourcePackage.packageKey || asset.packageVersion !== sourcePackage.version
      || asset.frameworkKey !== sourcePackage.frameworkKey || destinationPackage.frameworkKey !== sourcePackage.frameworkKey
      || asset.stableId !== `${sourcePackage.packageKey}@${sourcePackage.version}:${asset.assetKey}`
      || typeof asset.content !== 'string' || !asset.content
      || Buffer.byteLength(asset.content, 'utf8') !== asset.byteLength
      || createHash('sha256').update(asset.content, 'utf8').digest('hex') !== asset.contentHash
      || seen.has(asset.assetKey)) invalid('Source package support asset identity or content is invalid.', { assetKey: asset.assetKey })
    seen.add(asset.assetKey)
    const record = Object.fromEntries(['frameworkKey', 'assetKey', 'ownerType', 'ownerKey', 'assetType', 'mimeType',
      'status', 'runtimeAccessible', 'storageKey', 'byteLength', 'contentHash', 'content'].map(key => [key, asset[key]]))
    Object.assign(record, { stableId: `${destinationPackage.packageKey}@${destinationPackage.version}:${asset.assetKey}`,
      packageKey: destinationPackage.packageKey, packageVersion: destinationPackage.version, createdBy: actorUserId })
    const validation = new RuntimeSupportAsset(record).validateSync()
    if (validation) invalid('Source package support asset metadata is invalid.', { assetKey: asset.assetKey })
    records.push(record)
  }
  records.sort((a, b) => a.assetKey.localeCompare(b.assetKey))
  const manifest = records.map(record => Object.fromEntries(Object.entries(record).filter(([key]) => key !== 'content')))
  return { records, excluded, manifestHash: createHash('sha256').update(JSON.stringify(manifest)).digest('hex') }
}
