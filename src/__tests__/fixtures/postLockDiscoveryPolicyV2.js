import { POST_LOCK_CAPABILITY_RESPONSE_BYTES, postLockPolicyReadinessMaxBytes } from '../../services/postLockDiscoveryPolicyContract.js'

// Exact synthetic SS-056 contract specimen. It conveys no installed authority.
export const makePostLockDiscoveryPolicyV2Fixture = () => ({
  "contractVersion": "framework-package-discovery-policy-v2",
  "policyKey": "ss050-ss056-contract-fixture",
  "policyVersion": "1.0.0",
  "postLockDiscoveryPolicy": {
    "enabled": true,
    "mutateLockedRevision": false,
    "effectiveScope": {
      "frameworkKeys": [
        "SS050_CONTRACT_FIXTURE"
      ],
      "packageKeys": [
        "ss050-contract-fixture-package"
      ],
      "packageVersions": [
        "0.0.1"
      ],
      "runtimeTypes": [
        "VALUE_NARRATIVE"
      ],
      "revisionStates": [
        "LOCKED"
      ]
    },
    "allowedSourceTypes": [
      "FIXTURE_SOURCE"
    ],
    "allowedEvidenceTypes": [
      "FIXTURE_EVIDENCE"
    ],
    "allowedAcquisitionModes": [
      "SUPPLIED_CANDIDATE"
    ],
    "authorisedReviewerRoles": [
      "FIXTURE_REVIEWER"
    ],
    "requiredReviewerPermissions": [
      "VMF_UPDATE"
    ],
    "allowedDispositions": [
      "NO_REVISION_IMPACT",
      "CORROBORATIVE",
      "SUCCESSOR_REVISION_REQUIRED",
      "CURRENTNESS_REVIEW_REQUIRED"
    ],
    "rationale": {
      "submissionRequired": true,
      "impactRequired": true,
      "admissionRequired": true
    },
    "audit": {
      "required": true,
      "signed": true,
      "transactional": true,
      "requiredFields": [
        "actorUserId",
        "operation",
        "rationale",
        "runtimeInstanceId",
        "revisionNumber",
        "policyVersion",
        "policyHash",
        "timestamp",
        "receiptId"
      ]
    },
    "currentness": {
      "mode": "AS_OF_REQUIRED",
      "maxAgeDays": 30,
      "unknownDisposition": "CURRENTNESS_REVIEW_REQUIRED"
    },
    "contradiction": {
      "unresolvedBlocksAdmission": true
    },
    "materiality": {
      "reviewRequired": true,
      "automaticDisposition": false
    },
    "successor": {
      "requiredDisposition": "SUCCESSOR_REVISION_REQUIRED",
      "explicitConfirmationRequired": true,
      "rationaleRequired": true,
      "newBasisRequired": true,
      "automaticCreation": false,
      "automaticAcceptance": false
    },
    "restrictions": {
      "retentionPermittedRequired": true,
      "allowedRegions": [
        "GB"
      ],
      "allowedLicences": [
        "FIXTURE_INTERNAL"
      ],
      "disclosure": "INTERNAL_TEST_ONLY",
      "expiredRetentionBlocksAdmission": true
    },
    "references": [
      {
        "mappingKey": "post-lock-pending-evidence",
        "ownerRuntime": "Outcome Studio",
        "resultType": "post-lock-evidence-submission.v1",
        "resultContractVersion": "1",
        "sourceRef": "https://drive.google.com/file/d/1GWIBV6O7VOoze2SMydet74ipxhNfegMv/view",
        "sourceVersion": "Draft1.0",
        "implementationRef": "post-lock-evidence-intake",
        "implementationVersion": "1"
      },
      {
        "mappingKey": "post-lock-human-impact",
        "ownerRuntime": "Outcome Studio",
        "resultType": "post-lock-impact-decision.v1",
        "resultContractVersion": "1",
        "sourceRef": "https://drive.google.com/file/d/1GWIBV6O7VOoze2SMydet74ipxhNfegMv/view",
        "sourceVersion": "Draft1.0",
        "implementationRef": "post-lock-impact-decision",
        "implementationVersion": "1"
      },
      {
        "mappingKey": "post-lock-successor-admission",
        "ownerRuntime": "Outcome Studio",
        "resultType": "post-lock-successor-admission.v1",
        "resultContractVersion": "1",
        "sourceRef": "https://drive.google.com/file/d/1GWIBV6O7VOoze2SMydet74ipxhNfegMv/view",
        "sourceVersion": "Draft1.0",
        "implementationRef": "post-lock-successor-admission",
        "implementationVersion": "1"
      }
    ]
  }
})

export const fillPostLockPolicyReadinessBudget = (policy, extraBytes = 0) => {
  const types = policy.postLockDiscoveryPolicy.allowedEvidenceTypes
  const target = POST_LOCK_CAPABILITY_RESPONSE_BYTES + extraBytes
  let remaining = target - postLockPolicyReadinessMaxBytes(policy)
  while (remaining > 243) {
    // The literal uses multibyte JSON and escaped control characters.
    const value = 'é'.repeat(90) + '\u0000'.repeat(8) + String(types.length).padStart(12, '0')
    types.push(value)
    remaining -= 243
  }
  if (remaining > 3) types.push('x'.repeat(remaining - 3))
  else if (remaining > 0) types[types.length - 1] += 'x'.repeat(remaining)
  return policy
}
