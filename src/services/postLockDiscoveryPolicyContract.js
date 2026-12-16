import { z } from 'zod'
import { generateChecksum } from './governanceAudit/checksumService.js'

export const POST_LOCK_DISCOVERY_POLICY_VERSION = 'framework-package-discovery-policy-v2'

export const POST_LOCK_CAPABILITY_RESPONSE_BYTES = 16 * 1024
export const POST_LOCK_CAPABILITY_POLICY_BYTES = 512 * 1024

// The v2 recording binding is null. The readiness scope and binding each repeat
// the runtime key, and the scope, binding and policy ref repeat the dependency ID.
const runtimeMetadataBytes = 6 * (2 * 160 + 4 * 240)
// Covers fixed envelope fields, status strings, JSON keys, timestamps, IDs and hashes.
const envelopeMetadataBytes = 2560

export const projectPostLockPolicyRules = ({ references, ...rules }) => ({
  ...rules, references: references.map(({ sourceRef, sourceVersion, ...reference }) => reference),
})

const jsonBytes = value => Buffer.byteLength(JSON.stringify(value), 'utf8')
const largestTokenBytes = tokens => tokens.reduce((largest, token) => Math.max(largest, jsonBytes(token)), 0)

export const postLockPolicyReadinessMaxBytes = ({ policyKey, policyVersion, postLockDiscoveryPolicy }) => {
  const { frameworkKeys, packageKeys, packageVersions } = postLockDiscoveryPolicy.effectiveScope
  return envelopeMetadataBytes + runtimeMetadataBytes
    + jsonBytes(projectPostLockPolicyRules(postLockDiscoveryPolicy))
    + jsonBytes(policyKey) + jsonBytes(policyVersion)
    + 2 * largestTokenBytes(frameworkKeys) + 2 * largestTokenBytes(packageKeys) + 3 * largestTokenBytes(packageVersions)
}

const object = shape => z.object(shape).strict()
const token = z.string().min(1).max(240).refine(value => value === value.trim())
const required = z.literal(true)
const prohibited = z.literal(false)
const unique = (schema, key = value => value) => z.array(schema).min(1).superRefine((entries, ctx) => {
  const seen = new Set()
  entries.forEach((entry, index) => {
    const identity = key(entry)
    if (seen.has(identity)) {
      ctx.addIssue({ code: 'custom', path: [index], message: 'Duplicate policy declaration.',
        params: { reason: 'POST_LOCK_POLICY_DUPLICATE' } })
    }
    seen.add(identity)
  })
})

const disposition = z.enum(['NO_REVISION_IMPACT', 'CORROBORATIVE',
  'SUCCESSOR_REVISION_REQUIRED', 'CURRENTNESS_REVIEW_REQUIRED'])
const actionAuthority = object({ roleKeys: unique(token), permission: z.literal('VMF_UPDATE') })
const dispositionAuthority = actionAuthority.extend({ allowedDispositions: unique(disposition) })
const ruleReference = object({
  mappingKey: token, ownerRuntime: token, resultType: token, resultContractVersion: token,
  sourceRef: z.string().min(1).max(2000), sourceVersion: token,
  implementationRef: token, implementationVersion: token,
})
const auditFields = ['actorUserId', 'operation', 'rationale', 'runtimeInstanceId',
  'revisionNumber', 'policyVersion', 'policyHash', 'timestamp', 'receiptId']

const rules = object({
  enabled: z.boolean(),
  mutateLockedRevision: prohibited,
  effectiveScope: object({
    frameworkKeys: unique(token), packageKeys: unique(token), packageVersions: unique(token),
    runtimeTypes: unique(token), revisionStates: unique(z.literal('LOCKED')),
  }),
  allowedSourceTypes: unique(token),
  allowedEvidenceTypes: unique(token),
  allowedAcquisitionModes: unique(token),
  authorisedReviewerRoles: unique(token),
  requiredReviewerPermissions: unique(token),
  actionAuthorities: object({
    submission: actionAuthority, impact: dispositionAuthority, admission: dispositionAuthority,
  }).optional(),
  allowedDispositions: unique(disposition),
  rationale: object({ submissionRequired: required, impactRequired: required, admissionRequired: required }),
  audit: object({
    required, signed: required, transactional: required,
    requiredFields: unique(token).refine(fields => auditFields.every(field => fields.includes(field))),
  }),
  currentness: object({
    mode: z.literal('AS_OF_REQUIRED'), maxAgeDays: z.number().int().positive(),
    unknownDisposition: z.literal('CURRENTNESS_REVIEW_REQUIRED'),
  }),
  contradiction: object({ unresolvedBlocksAdmission: required }),
  materiality: object({ reviewRequired: required, automaticDisposition: prohibited }),
  successor: object({
    requiredDisposition: z.literal('SUCCESSOR_REVISION_REQUIRED'), explicitConfirmationRequired: required,
    rationaleRequired: required, newBasisRequired: required, automaticCreation: prohibited, automaticAcceptance: prohibited,
  }),
  restrictions: object({
    retentionPermittedRequired: required, allowedRegions: unique(token), allowedLicences: unique(token),
    disclosure: token, expiredRetentionBlocksAdmission: required,
  }),
  references: unique(ruleReference, reference => reference.mappingKey),
}).superRefine((value, ctx) => {
  for (const [action, authority] of Object.entries(value.actionAuthorities || {})) {
    if (authority.roleKeys.some(role => !value.authorisedReviewerRoles.includes(role))
      || authority.allowedDispositions?.some(item => !value.allowedDispositions.includes(item))) {
      ctx.addIssue({ code: 'custom', path: ['actionAuthorities', action],
        message: 'Action roles and dispositions must be explicitly allowed by the policy.',
        params: { reason: 'POST_LOCK_POLICY_INCOMPATIBLE' } })
    }
  }
  for (const [group, requiredDisposition] of [
    ['currentness', value.currentness.unknownDisposition], ['successor', value.successor.requiredDisposition],
  ]) {
    if (!value.allowedDispositions.includes(requiredDisposition)) {
      ctx.addIssue({ code: 'custom', path: [group], message: 'The required disposition is missing from allowedDispositions.',
        params: { reason: 'POST_LOCK_POLICY_INCOMPATIBLE' } })
    }
  }
})

// Authoring validation establishes shape and checksum only. Installed references and authority require separate checks.
export const postLockDiscoveryPolicySchema = object({
  contractVersion: z.literal(POST_LOCK_DISCOVERY_POLICY_VERSION),
  policyKey: token,
  policyVersion: token,
  cataloguePin: object({
    activationId: token, versionId: token, contentHash: z.string().regex(/^sha256:[a-f0-9]{64}$/),
  }).optional(),
  postLockDiscoveryPolicy: rules,
}).superRefine((policy, ctx) => {
  if (postLockPolicyReadinessMaxBytes(policy) > POST_LOCK_CAPABILITY_RESPONSE_BYTES) ctx.addIssue({
    code: 'custom', path: ['postLockDiscoveryPolicy'], params: { reason: 'POST_LOCK_POLICY_CAPACITY_EXCEEDED' },
    message: 'The post-lock policy cannot fit the 16 KiB v2 readiness response. Reduce the projected rules or scope in the package declaration.',
  })
})

export const inspectPostLockDiscoveryPolicy = value => {
  const parsed = postLockDiscoveryPolicySchema.safeParse(value)
  if (!parsed.success) return { policy: null, policyHash: null, issues: parsed.error.issues }
  return { policy: parsed.data, policyHash: generateChecksum(parsed.data), issues: [] }
}
