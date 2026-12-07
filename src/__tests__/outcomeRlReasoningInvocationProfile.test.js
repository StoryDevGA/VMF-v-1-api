import { describe, expect, it } from '@jest/globals'
import { generateChecksum } from '../services/governanceAudit/checksumService.js'
import { projectOutcomeRlReasoningInvocationProfile, hashOutcomeRlReasoningInvocationProfile,
  projectOutcomeRlReasoningTokenUsage, projectOutcomeRlReasoningProviderReceipt } from '../services/outcomeRlReasoningInvocationProfile.js'

describe('bounded RL reasoning invocation receipts', () => {
  it('binds only the explicit low setting and rejects profile widening', () => {
    const profile = projectOutcomeRlReasoningInvocationProfile()
    expect(profile).toEqual({ contractVersion: 'rl-low-reasoning-invocation.v1', reasoning: { effort: 'low' } })
    expect(hashOutcomeRlReasoningInvocationProfile(profile)).toBe(generateChecksum(profile))
    expect(Object.isFrozen(profile.reasoning)).toBe(true)
    for (const changed of [{ ...profile, model: 'other' }, { ...profile, reasoning: { effort: 'high' } },
      { ...profile, reasoning: { effort: 'low', summary: 'detailed' } }]) {
      expect(() => hashOutcomeRlReasoningInvocationProfile(changed)).toThrow()
    }
  })
  it('retains actual zero counts while leaving missing and malformed observations unknown', () => {
    expect(projectOutcomeRlReasoningTokenUsage()).toBeUndefined()
    expect(projectOutcomeRlReasoningTokenUsage({ input_tokens: null, output_tokens: '12', total_tokens: -1,
      output_tokens_details: { reasoning_tokens: 1.5 } })).toBeUndefined()
    expect(projectOutcomeRlReasoningTokenUsage({ input_tokens: 0, output_tokens: 42, total_tokens: 42,
      output_tokens_details: { reasoning_tokens: 20, summary: 'never copied' } })).toEqual({
      inputTokens: 0, outputTokens: 42, totalTokens: 42, reasoningTokens: 20,
    })
  })
  it.each(['queued', 'in_progress', 'completed', 'failed', 'incomplete', 'cancelled'])('allows the bounded %s acknowledgement only', status => {
    const receipt = { requestIdentity: 'a'.repeat(64), responseId: 'resp_unit_reasoning', status }
    expect(projectOutcomeRlReasoningProviderReceipt(receipt)).toEqual(receipt)
    expect(projectOutcomeRlReasoningProviderReceipt({ ...receipt, tokenUsage: { reasoningTokens: 0 } }))
      .toEqual({ ...receipt, tokenUsage: { reasoningTokens: 0 } })
    for (const changed of [{ ...receipt, output: 'not retained' }, { ...receipt, status: 'unknown' },
      { ...receipt, responseId: 'invalid' }, { ...receipt, requestIdentity: 'invalid' },
      { ...receipt, tokenUsage: { reasoningTokens: '0' } }, { ...receipt, tokenUsage: { summary: 'not retained' } }]) {
      expect(() => projectOutcomeRlReasoningProviderReceipt(changed)).toThrow()
    }
  })
})
