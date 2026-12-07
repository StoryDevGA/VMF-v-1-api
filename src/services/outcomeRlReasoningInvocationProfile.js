import { generateChecksum } from './governanceAudit/checksumService.js'

export const RL_LOW_REASONING_INVOCATION_VERSION = 'rl-low-reasoning-invocation.v1'
const statuses = new Set(['queued', 'in_progress', 'completed', 'failed', 'incomplete', 'cancelled'])
const usageKeys = ['inputTokens', 'outputTokens', 'totalTokens', 'reasoningTokens']
const count = value => Number.isSafeInteger(value) && value >= 0
const record = value => value !== null && typeof value === 'object' && !Array.isArray(value)
const exactKeys = (value, keys) => record(value) && Object.keys(value).length === keys.length
  && Object.keys(value).every(key => keys.includes(key))
const invalid = () => { throw new TypeError('RL reasoning invocation receipt is invalid.') }

export const projectOutcomeRlReasoningInvocationProfile = () => Object.freeze({
  contractVersion: RL_LOW_REASONING_INVOCATION_VERSION,
  reasoning: Object.freeze({ effort: 'low' }),
})

export const hashOutcomeRlReasoningInvocationProfile = profile => {
  if (!exactKeys(profile, ['contractVersion', 'reasoning'])
    || profile.contractVersion !== RL_LOW_REASONING_INVOCATION_VERSION
    || !exactKeys(profile.reasoning, ['effort']) || profile.reasoning.effort !== 'low') return invalid()
  return generateChecksum(profile)
}

// Provider counts are observations, not estimates. Missing or malformed values
// stay absent, including when an incomplete response supplies no usage.
export const projectOutcomeRlReasoningTokenUsage = usage => {
  const values = { inputTokens: usage?.input_tokens, outputTokens: usage?.output_tokens,
    totalTokens: usage?.total_tokens, reasoningTokens: usage?.output_tokens_details?.reasoning_tokens }
  const result = Object.fromEntries(Object.entries(values).filter(([, value]) => count(value)))
  return Object.keys(result).length ? result : undefined
}

export const projectOutcomeRlReasoningProviderReceipt = value => {
  const keys = ['requestIdentity', 'responseId', 'status']
  if (!record(value) || Object.keys(value).some(key => ![...keys, 'tokenUsage'].includes(key))
    || keys.some(key => !Object.hasOwn(value, key)) || typeof value.requestIdentity !== 'string'
    || typeof value.responseId !== 'string' || !/^[a-f0-9]{64}$/.test(value.requestIdentity)
    || !/^resp_[A-Za-z0-9_-]{1,195}$/.test(value.responseId) || !statuses.has(value.status)) return invalid()
  if (value.tokenUsage !== undefined && (!record(value.tokenUsage)
    || Object.entries(value.tokenUsage).some(([key, number]) => !usageKeys.includes(key) || !count(number)))) return invalid()
  return { requestIdentity: value.requestIdentity, responseId: value.responseId, status: value.status,
    ...(value.tokenUsage && Object.keys(value.tokenUsage).length ? { tokenUsage: { ...value.tokenUsage } } : {}) }
}
