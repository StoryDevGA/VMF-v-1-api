// Version-controlled single-use policy. Changes require cost and contract review.
// This is a reservation bound, never evidence of live pricing or permission to spend.
import { z } from 'zod'

const positive = z.number().int().positive().safe()
const identifier = z.string().regex(/^[a-z0-9][a-z0-9.-]*$/)
const policySchema = z.object({
  model: identifier, snapshot: identifier, tier: identifier,
  inputCentsPerMillion: positive, outputCentsPerMillion: positive,
  maxInputTokens: positive, maxOutputTokens: positive,
}).strict()

export function compileAllowancePolicy(settings) {
  const policy = policySchema.parse(settings)
  const { model, snapshot, tier, inputCentsPerMillion, outputCentsPerMillion,
    maxInputTokens, maxOutputTokens } = policy
  if (!snapshot.startsWith(model + '-')) throw new Error('Allowance snapshot must match its model')
  const rate = [model, tier, inputCentsPerMillion / 100, outputCentsPerMillion / 100].join('/')
  // Round each component up to whole millionths of a dollar. Count uncached input.
  const cost = (input, output) => Math.ceil(input * inputCentsPerMillion / 100)
    + Math.ceil(output * outputCentsPerMillion / 100)
  const ceiling = cost(maxInputTokens, maxOutputTokens)
  if (![maxInputTokens * inputCentsPerMillion, maxOutputTokens * outputCentsPerMillion,
    ceiling * 100].every(Number.isSafeInteger)) throw new Error('Unsafe allowance arithmetic')
  return Object.freeze({ ...policy, rate, cost, ceiling })
}

export const sectionAllowancePolicy = compileAllowancePolicy({
  model: 'gpt-5.2',
  snapshot: 'gpt-5.2-2025-12-11',
  tier: 'default',
  inputCentsPerMillion: 175,
  outputCentsPerMillion: 1400,
  maxInputTokens: 400000,
  maxOutputTokens: 7000,
})
