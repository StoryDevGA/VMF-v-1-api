import { expect, test } from '@jest/globals'
import { compileAllowancePolicy, sectionAllowancePolicy as policy } from '../config/sectionAllowancePolicy.js'

test('preserves the reviewed rate, rounding and full-context reservation', () => {
  expect(policy.rate).toBe('gpt-5.2/default/1.75/14')
  expect(policy.cost(1, 1)).toBe(16)
  expect(policy.ceiling).toBe(798000)
  expect(Object.isFrozen(policy)).toBe(true)
})

test('rejects incomplete, inconsistent and unsafe settings', () => {
  const { cost, ceiling, rate, ...settings } = policy
  expect(compileAllowancePolicy(settings)).toMatchObject({ ceiling, rate, cost: expect.any(Function) })
  for (const patch of [{ inputCentsPerMillion: undefined }, { outputCentsPerMillion: 0 },
    { maxOutputTokens: -1 }, { maxInputTokens: Number.MAX_SAFE_INTEGER }, { snapshot: 'other' }]) {
    expect(() => compileAllowancePolicy({ ...settings, ...patch })).toThrow()
  }
  expect(cost(4, 1)).toBe(21)
})
