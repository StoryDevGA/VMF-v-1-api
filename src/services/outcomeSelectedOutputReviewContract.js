import { createHash } from 'node:crypto'
import { assertOutcomeSelectedDocumentPrivacy } from './outcomeStudioProviderSafeContextService.js'

export const SELECTED_OUTPUT_RL_CONTEXT_VERSION = 'fs-003-rendered-expression-rl-provider-safe-context.v0.4'
export const SELECTED_OUTPUT_REVIEW_CONTRACT_VERSION = 'selected-output-review-contract.v1'
const roles = ['OUTPUT_TYPE_DEFINITION', 'OUTPUT_SCHEMA', 'AUDIENCE']
const contentDescriptorKeys = ['packType', 'packId', 'packKey', 'versionId', 'semanticVersion', 'contentHash']
const descriptorKeys = [...contentDescriptorKeys, 'activationId', 'stageAssignments']
const ownedStages = { OUTPUT_TYPE_DEFINITION: 'OUTPUT_SHAPING', OUTPUT_SCHEMA: 'OUTPUT_SHAPING', AUDIENCE: 'FRAMEWORK_GUIDANCE' }
const exact = (value, keys) => value && typeof value === 'object' && !Array.isArray(value)
  && Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key))
const validText = value => typeof value === 'string' && value.trim() === value && value.length > 0 && value.length <= 255
const reject = () => { throw new TypeError('Selected native output review requirements are unavailable or mismatched.') }

export const assertOutcomeSelectedOutputReviewContract = contract => {
  if (!exact(contract, ['contractVersion', 'outputTypeKey', 'outputSchemaKey', 'packs', 'sections'])
    || contract.contractVersion !== SELECTED_OUTPUT_REVIEW_CONTRACT_VERSION
    || !Array.isArray(contract.packs) || contract.packs.length !== roles.length
    || !Array.isArray(contract.sections) || !contract.sections.length || contract.sections.length > 20) reject()
  contract.packs.forEach((pack, index) => {
    if (!exact(pack, descriptorKeys) || pack.packType !== roles[index]
      || !contentDescriptorKeys.every(key => validText(pack[key])) || !validText(pack.activationId)
      || !Array.isArray(pack.stageAssignments) || !pack.stageAssignments.length
      || !pack.stageAssignments.every(validText) || new Set(pack.stageAssignments).size !== pack.stageAssignments.length
      || !pack.stageAssignments.includes(ownedStages[pack.packType])
      || !/^sha256:[a-f0-9]{64}$/.test(pack.contentHash)) reject()
  })
  if (contract.outputTypeKey !== contract.packs[0].packKey || contract.outputSchemaKey !== contract.packs[1].packKey
    || new Set(contract.packs.map(pack => pack.packId)).size !== roles.length
    || new Set(contract.packs.map(pack => pack.versionId)).size !== roles.length
    || new Set(contract.sections.map(section => section.sectionKey)).size !== contract.sections.length
    || contract.sections.some(section => !exact(section, ['sectionKey', 'heading'])
      || !validText(section.sectionKey) || !validText(section.heading))) reject()
  return contract
}

export const buildOutcomeSelectedOutputReviewContract = ({ plan, projection }) => {
  const selected = plan?.payload?.resolution?.selectedPacks
  if (!Array.isArray(selected) || projection?.mode !== 'NATIVE_SOURCE_ASSERTIONS'
    || !Array.isArray(projection.sectionLedger)
    || selected.some(pack => ['STYLE', 'BRAND', 'VISUAL_SYSTEM', 'LANGUAGE', 'CHANNEL'].includes(pack.packType))) reject()
  const packs = roles.map(role => {
    const matches = selected.filter(pack => pack.packType === role)
    if (matches.length !== 1) reject()
    const pack = matches[0]
    const assigned = plan.payload.stagePlan?.find(stage => stage.stageKey === ownedStages[role])
    if (!Array.isArray(pack.stageAssignments) || !pack.stageAssignments.includes(ownedStages[role])
      || !assigned?.assignedActivationIds?.includes(pack.activationId)
      || pack.stageAssignments.some(stageKey => !plan.payload.stagePlan.some(stage => stage.stageKey === stageKey
        && stage.assignedActivationIds?.includes(pack.activationId)))) reject()
    return Object.fromEntries(descriptorKeys.map(key => [key, key === 'stageAssignments' ? [...pack[key]] : pack[key]]))
  })
  return assertOutcomeSelectedOutputReviewContract({ contractVersion: SELECTED_OUTPUT_REVIEW_CONTRACT_VERSION,
    outputTypeKey: packs[0].packKey, outputSchemaKey: packs[1].packKey, packs,
    sections: projection.sectionLedger.map(section => ({ sectionKey: section.targetSectionKey, heading: section.heading })) })
}

export const assertOutcomeSelectedOutputReviewDocuments = (documents, contract) => {
  assertOutcomeSelectedOutputReviewContract(contract)
  if (!Array.isArray(documents) || documents.length !== contract.packs.length) reject()
  documents.forEach((document, index) => {
    if (!exact(document, ['source', 'content']) || !exact(document.source, [...descriptorKeys, 'contentFormat'])
      || descriptorKeys.some(key => JSON.stringify(document.source[key]) !== JSON.stringify(contract.packs[index][key]))
      || !['MARKDOWN', 'JSON', 'YAML', 'YML'].includes(document.source.contentFormat)
      || typeof document.content !== 'string' || !document.content.length || Buffer.byteLength(document.content, 'utf8') > 200000
      || `sha256:${createHash('sha256').update(document.content, 'utf8').digest('hex')}` !== document.source.contentHash) reject()
    assertOutcomeSelectedDocumentPrivacy(document.content)
  })
  return documents
}

export const loadOutcomeSelectedOutputReviewDocuments = async ({ contract, loadPackContent }) => {
  assertOutcomeSelectedOutputReviewContract(contract)
  if (typeof loadPackContent !== 'function') reject()
  const documents = await Promise.all(contract.packs.map(async pack => {
    const loaded = await loadPackContent({ packId: pack.packId, versionId: pack.versionId })
    if (!loaded?.available || loaded.status !== 'ACTIVE'
      || contentDescriptorKeys.filter(key => key !== 'packType').some(key => loaded[key] !== pack[key])) reject()
    return { source: { ...pack, contentFormat: loaded.contentFormat }, content: loaded.content }
  }))
  return assertOutcomeSelectedOutputReviewDocuments(documents, contract)
}

export const selectedOutputReviewDocumentReceipts = (documents, contract) => {
  assertOutcomeSelectedOutputReviewDocuments(documents, contract)
  return documents.map(({ source, content }) => ({ ...source,
    characterCount: content.length, byteCount: Buffer.byteLength(content, 'utf8') }))
}
