import { expect, test } from '@jest/globals'
import matrix from '../runtime-contracts/public-research-capability-matrix.v1.json' with { type: 'json' }
import { researchAvailability } from '../services/researchConfigurationContract.js'

const basis = { stateVersion: 'fixture-state', updatedAt: '2026-11-23T00:00:00.000Z' }
const stages = { WEBSITE: 'NATIVE_GATED', SEARCH: 'NATIVE_GATED', REGISTRY: 'SEPARATE_SPRINT',
  GITHUB: 'NATIVE_GATED', LINKEDIN: 'UNAVAILABLE', SOCIAL: 'UNAVAILABLE',
  NEWS: 'NATIVE_GATED', REVIEWS: 'UNAVAILABLE', INDUSTRY: 'NATIVE_GATED' }
const configuration = { configurationVersion: 'fixture-version', configurationHash: 'fixture-hash', saveAuditId: 'fixture-audit',
  scope: {}, context: {}, settings: { sources: ['WEBSITE', 'SEARCH', 'GITHUB', 'NEWS'], countryCode: '' } }

test('every category has a versioned truthful implementation/method boundary without any execution permit', () => {
  expect(matrix.contractVersion).toBe('public-research-capability-matrix.v1')
  expect(matrix.categories.map(row => row.key)).toEqual(Object.keys(stages))
  expect(new Set(matrix.categories.map(row => row.key)).size).toBe(9)
  for (const row of matrix.categories) {
    expect(Object.keys(row).sort()).toEqual(['implementation', 'key', 'limitation', 'method'])
    expect(row.implementation).toBe(stages[row.key])
    expect(row.method.trim().length).toBeGreaterThan(0); expect(row.method.length).toBeLessThanOrEqual(120)
    expect(row.limitation.trim().length).toBeGreaterThan(0); expect(row.limitation.length).toBeLessThanOrEqual(400)
  }
  expect(matrix.categories.find(row => row.key === 'SEARCH').limitation).toContain('not captured originals')
  expect(matrix.categories.find(row => row.key === 'WEBSITE').limitation).toContain('one level of approved same-site links')
})

test.each([
  [null, true, 'NOT_RECORDED', 'CONFIGURATION_NOT_RECORDED'],
  [configuration, false, 'CURRENT_BASIS', 'REVISION_NOT_EDITABLE'],
  [configuration, true, 'STALE_BASIS', 'CONFIGURATION_STALE'],
  [configuration, true, 'CURRENT_BASIS', 'OPERATING_APPROVAL_NOT_RECORDED'],
])('catalogue metadata cannot grant execution or erase the existing request hold %s/%s/%s', (record, editable, currency, reason) => {
  const view = researchAvailability({ configuration: record, basis, editable, currency })
  expect(view.capabilityMatrix).toEqual(matrix)
  expect(view).toMatchObject({ canStart: false, executionEnabled: false, reason })
  expect(view.categories.find(row => row.key === 'GITHUB')).toMatchObject(record
    ? { selected: true, status: 'GATED', reason: 'OPERATING_APPROVAL_NOT_RECORDED' }
    : { selected: false, status: 'NOT_SELECTED', reason: 'SOURCE_NOT_SELECTED' })
})

test('availability responses cannot mutate the server-owned capability catalogue or later requests', () => {
  const args = { configuration: null, basis, editable: true, currency: 'NOT_RECORDED' }
  const first = researchAvailability(args)
  first.capabilityMatrix.categories[0].implementation = 'FORGED_READY'
  first.capabilityMatrix.categories.pop()
  expect(researchAvailability(args).capabilityMatrix).toEqual(matrix)
  expect(matrix.categories[0].implementation).toBe('NATIVE_GATED')
})


test.each(['LINKEDIN', 'SOCIAL', 'REVIEWS'])('%s stays unavailable when explicitly selected; catalogue copy cannot grant execution', key => {
  const selected = { ...configuration, settings: { ...configuration.settings, sources: [key] } }
  const view = researchAvailability({ configuration: selected, basis, editable: true, currency: 'CURRENT_BASIS' })
  expect(view.categories.find(row => row.key === key)).toEqual({ key, selected: true, status: 'UNAVAILABLE', reason: 'SOURCE_UNSUPPORTED' })
  expect(view).toMatchObject({ canStart: false, executionEnabled: false })
})

test('Industry implementation metadata stays gated and cannot grant a native request', () => {
  const selected = { ...configuration, settings: { ...configuration.settings, sources: ['INDUSTRY'] } }
  const view = researchAvailability({ configuration: selected, basis, editable: true, currency: 'CURRENT_BASIS' })
  expect(view.categories.find(c => c.key === 'INDUSTRY')).toEqual({ key: 'INDUSTRY', selected: true, status: 'GATED', reason: 'OPERATING_APPROVAL_NOT_RECORDED' })
  expect(view).toMatchObject({ canStart: false, executionEnabled: false })
})
