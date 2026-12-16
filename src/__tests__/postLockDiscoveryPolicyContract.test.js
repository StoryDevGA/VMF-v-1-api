import { fillPostLockPolicyReadinessBudget, makePostLockDiscoveryPolicyV2Fixture } from './fixtures/postLockDiscoveryPolicyV2.js'
import { describe, expect, test } from '@jest/globals'
import { inspectPostLockDiscoveryPolicy, postLockPolicyReadinessMaxBytes } from '../services/postLockDiscoveryPolicyContract.js'

// Test-only authoring specimens. No installed package, reviewer grant or provider is represented.
const fixture = makePostLockDiscoveryPolicyV2Fixture()

describe('post-lock Discovery Policy v2 authoring', () => {
  test('reproduces the exact SS-056 contract-only hash', () => {
    const result = inspectPostLockDiscoveryPolicy(fixture)
    expect(result.issues).toEqual([])
    expect(result.policy).toEqual(fixture)
    expect(result.policyHash).toBe('5dac2c8782b8d4d7d40491546a14cd97d80b7831d6c849d39dd64babb5af49ba')
  })

  test.each(['VMF', 'TEST_NON_VMF'])('accepts explicit test-only scope for %s', framework => {
    const policy = structuredClone(fixture)
    policy.postLockDiscoveryPolicy.effectiveScope.frameworkKeys = [framework]
    expect(inspectPostLockDiscoveryPolicy(policy).policy).toEqual(policy)
  })

  test.each([
    ['missing scope', rules => { delete rules.effectiveScope }],
    ['unknown grant', rules => { rules.grantTenantAuthority = true }],
    ['locked mutation', rules => { rules.mutateLockedRevision = true }],
    ['automatic admission', rules => { rules.successor.automaticAcceptance = true }],
    ['missing audit field', rules => { rules.audit.requiredFields = ['receiptId'] }],
  ])('fails closed for %s', (_, change) => {
    const policy = structuredClone(fixture)
    change(policy.postLockDiscoveryPolicy)
    expect(inspectPostLockDiscoveryPolicy(policy)).toMatchObject({
      policy: null, policyHash: null, issues: expect.arrayContaining([expect.any(Object)]),
    })
  })

  test('identifies duplicate declarations and incompatible dispositions', () => {
    const policy = structuredClone(fixture)
    const rules = policy.postLockDiscoveryPolicy
    rules.references.push(rules.references[0])
    rules.allowedDispositions = ['CORROBORATIVE']
    const result = inspectPostLockDiscoveryPolicy(policy)
    expect(result.policyHash).toBeNull()
    expect(result.issues.map(issue => issue.params?.reason)).toEqual([
      'POST_LOCK_POLICY_DUPLICATE', 'POST_LOCK_POLICY_INCOMPATIBLE', 'POST_LOCK_POLICY_INCOMPATIBLE',
    ])
  })
})

test.each([[-1, true], [0, true], [1, false]])('v2 accepts or rejects %i bytes relative to its envelope budget', (delta, accepted) => {
  const policy = fillPostLockPolicyReadinessBudget(makePostLockDiscoveryPolicyV2Fixture(), delta)
  expect(postLockPolicyReadinessMaxBytes(policy)).toBe(16 * 1024 + delta)
  const result = inspectPostLockDiscoveryPolicy(policy)
  if (accepted) expect(result.policy).toEqual(policy)
  else expect(result.issues).toEqual([expect.objectContaining({
    path: ['postLockDiscoveryPolicy'],
    params: { reason: 'POST_LOCK_POLICY_CAPACITY_EXCEEDED' },
    message: expect.stringContaining('16 KiB'),
  })])
})
