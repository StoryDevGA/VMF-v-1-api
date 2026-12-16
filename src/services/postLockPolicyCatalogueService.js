import { matchesRegisteredPostLockRules } from './postLockRuleRegistry.js'
import { createHash } from 'node:crypto'
import KnowledgePackActivation, { buildKnowledgePackActivationScopeKey } from '../models/KnowledgePackActivation.js'
import KnowledgePackVersion from '../models/KnowledgePackVersion.js'
import { buildCanonicalJson } from './governanceAudit/checksumService.js'

const approvedVersionStatuses = ['VALIDATED', 'ACTIVE']

// Verifies the installed declaration. It does not grant permission or execute a rule.
export const readPostLockPolicyCatalogue = async (frameworkPackage, { session = null, readBudget,
  Activation = KnowledgePackActivation, Version = KnowledgePackVersion } = {}) => {
  const { cataloguePin, ...declaredPolicy } = frameworkPackage.discoveryPolicy
  if (!cataloguePin) return null

  const { frameworkKey, packageKey, version: packageVersion } = frameworkPackage
  const scopeType = 'PACKAGE'
  const scopeKey = buildKnowledgePackActivationScopeKey({ scopeType, frameworkKey, packageKey, packageVersion })
    .toUpperCase()
  const { effectiveScope } = declaredPolicy.postLockDiscoveryPolicy
  if (!effectiveScope.frameworkKeys.includes(frameworkKey) || !effectiveScope.packageKeys.includes(packageKey)
    || !effectiveScope.packageVersions.includes(packageVersion)) return null

  const activationFilter = {
    activationId: cataloguePin.activationId, versionId: cataloguePin.versionId, contentHash: cataloguePin.contentHash,
    status: 'ACTIVE', scopeType, scopeKey, frameworkKey, packageKey, packageVersion,
  }
  const activationQuery = Activation.findOne(activationFilter).session(session)
  if (readBudget) activationQuery.setOptions(readBudget())
  const activation = await activationQuery.lean()
  if (!activation?.packType || !activation.packKey) return null
  Object.assign(activationFilter, { packType: activation.packType, packKey: activation.packKey })

  const versionFilter = {
    versionId: cataloguePin.versionId, contentHash: cataloguePin.contentHash,
    scopeType, scopeKey, packType: activation.packType, packKey: activation.packKey,
    status: { $in: approvedVersionStatuses }, reviewStatus: 'APPROVED',
  }
  const versionQuery = Version.findOne(versionFilter).select('+content').session(session)
  if (readBudget) versionQuery.setOptions(readBudget())
  const installed = await versionQuery.lean()
  if (typeof installed?.content !== 'string') return null
  if (`sha256:${createHash('sha256').update(installed.content, 'utf8').digest('hex')}` !== cataloguePin.contentHash
    || installed.content !== buildCanonicalJson(declaredPolicy)
    || !matchesRegisteredPostLockRules(declaredPolicy.postLockDiscoveryPolicy.references)) return null

  return {
    pin: { ...cataloguePin, scopeKey, packType: activation.packType, packKey: activation.packKey },
    activationFilter,
    versionFilter: { ...versionFilter, content: installed.content },
  }
}

export const fencePostLockPolicyCatalogue = async (catalogue, { session,
  Activation = KnowledgePackActivation, Version = KnowledgePackVersion } = {}) => {
  for (const [model, filter] of [
    [Activation, catalogue.activationFilter], [Version, catalogue.versionFilter],
  ]) {
    const result = await model.updateOne(filter, { $inc: { __v: 1 } }, { session, timestamps: false })
    if (result.matchedCount !== 1) throw Object.assign(new Error('The installed post-lock catalogue changed during the transition.'), {
      code: 'DISCOVERY_POLICY_CAPTURED_BINDING_MISMATCH', status: 409,
    })
  }
}
