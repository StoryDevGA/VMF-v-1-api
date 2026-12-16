import { buildCanonicalJson } from './governanceAudit/checksumService.js'

export const POST_LOCK_SUBMISSION_VERSION = 'post-lock-evidence-submission.v1'

// This is an application recording contract, not a VMF semantic method or an
// installation/activation assertion. Unrelated discovery semantics stay unresolved.
export const POST_LOCK_RECORDING_REFERENCE = Object.freeze({
  mappingKey: 'post-lock-pending-evidence', ownerRuntime: 'Outcome Studio', resultType: POST_LOCK_SUBMISSION_VERSION,
  resultContractVersion: '1', sourceRef: 'https://drive.google.com/file/d/1GWIBV6O7VOoze2SMydet74ipxhNfegMv/view',
  sourceVersion: 'Draft1.0', implementationRef: 'post-lock-evidence-intake', implementationVersion: '1',
})
export const POST_LOCK_HUMAN_IMPACT_REFERENCE = Object.freeze({
  mappingKey: 'post-lock-human-impact', ownerRuntime: 'Outcome Studio', resultType: 'post-lock-impact-decision.v1',
  resultContractVersion: '1', sourceRef: POST_LOCK_RECORDING_REFERENCE.sourceRef, sourceVersion: 'Draft1.0',
  implementationRef: 'post-lock-impact-decision', implementationVersion: '1',
})
export const POST_LOCK_ADMISSION_REFERENCE = Object.freeze({
  mappingKey: 'post-lock-successor-admission', ownerRuntime: 'Outcome Studio', resultType: 'post-lock-successor-admission.v1',
  resultContractVersion: '1', sourceRef: POST_LOCK_RECORDING_REFERENCE.sourceRef, sourceVersion: 'Draft1.0',
  implementationRef: 'post-lock-successor-admission', implementationVersion: '1',
})

const registeredRules = [POST_LOCK_RECORDING_REFERENCE, POST_LOCK_HUMAN_IMPACT_REFERENCE, POST_LOCK_ADMISSION_REFERENCE]
  .map(buildCanonicalJson)

export const matchesRegisteredPostLockRules = references =>
  Array.isArray(references) && references.length === registeredRules.length
  && registeredRules.every(rule => references.some(reference => buildCanonicalJson(reference) === rule))
