import { test, expect } from '@jest/globals'
import { assessPublicResearchSourceAccess, assertPublicResearchCaptureAccess,
  sourceAccessAssessmentSchema, captureAuthorizationSchema } from '../services/publicResearchSourceAccessContract.js'
import { publicResearchOperatingPolicySchema } from '../services/publicResearchContract.js'

const url = 'https://capture.example/'
const scope = { customerId: '1'.repeat(24), tenantId: '2'.repeat(24) }
const configuration = { configurationVersion: '11111111-1111-4111-8111-111111111111',
  configurationHash: `sha256:${'a'.repeat(64)}`, basisStateVersion: 'rsv2:22222222-2222-4222-8222-222222222222',
  settings: { startingUrls: [url], sources: ['SEARCH', 'WEBSITE'] } }
const grant = patch => ({ owner: 'PRODUCT_GOVERNANCE', scope, url, policyId: 'SELF_AUTHORED_TEST_ONLY',
  policyVersion: '1', reference: 'Self-authored fixture rights, not customer permission',
  kind: 'WRITTEN_CONSENT', decision: 'ALLOWED', legalStatus: 'CONFIRMED', retentionAllowed: true,
  recordedAt: '2020-01-01T00:00:00.000Z', reviewBy: '2099-01-01T00:00:00.000Z', ...patch })
const assess = patch => assessPublicResearchSourceAccess({ configuration, scope, providerConfigured: true,
  now: '2026-11-24T12:00:00.000Z', ...patch })
const status = value => value.sources[0].status

test('access modes 1: search-only is discovery, independent of malformed capture basis', () => {
  const value = assess({ configuration: { ...configuration, settings: { ...configuration.settings, sources: ['SEARCH'] } },
    policy: { captureAuthorizations: 'malformed capture basis' } })
  expect(value.search).toEqual({ status: 'AVAILABLE', originalEvidence: false })
  expect(status(value)).toBe('NOT_APPLICABLE')
  expect(publicResearchOperatingPolicySchema.shape.captureAuthorizations.safeParse('malformed').success).toBe(true)
})

test('access modes 2: only a current exact scoped confirmed basis permits capture', () => {
  const value = assess({ policy: { captureAuthorizations: [grant()] } })
  expect(status(value)).toBe('CAPTURE_ALLOWED')
  expect(() => assertPublicResearchCaptureAccess(value, [url])).not.toThrow()
  expect(value.retention).toMatchObject({ policyId: 'FS-006', policyVersion: '0.2', retentionDays: 30,
    environment: 'DEVELOPMENT_TEST', qualification: 'BASELINE_NOT_RETENTION_ACTIVATION' })
  const forged = structuredClone(value); forged.sources[0].basis = null
  expect(sourceAccessAssessmentSchema.safeParse(forged).success).toBe(false)
})

test('access modes 3: restriction wins without disabling search or inventing evidence', () => {
  const value = assess({ policy: { captureAuthorizations: [grant(), grant({ decision: 'RESTRICTED' })] } })
  expect(status(value)).toBe('CAPTURE_RESTRICTED')
  expect(value.search.status).toBe('AVAILABLE')
  expect(value.sources[0].nextActions).toContain('SUPPLY_MATERIAL')
  expect(() => assertPublicResearchCaptureAccess(value, [url])).toThrow(expect.objectContaining({
    details: { reason: 'PUBLIC_RESEARCH_CAPTURE_RESTRICTED' } }))
})

test('access modes 4: unknown expired malformed foreign and pending authorization fail closed', () => {
  for (const [records, expected] of [
    [[], 'AUTHORIZATION_REQUIRED'],
    [[grant({ reviewBy: '2025-01-01T00:00:00.000Z' })], 'POLICY_UNCLEAR'],
    [[{ invalid: true }], 'POLICY_UNCLEAR'],
    [[grant({ url: 'https://[' })], 'POLICY_UNCLEAR'],
    [[grant({ scope: { ...scope, tenantId: '3'.repeat(24) } })], 'AUTHORIZATION_REQUIRED'],
    [[grant({ kind: 'CUSTOMER_OWNED_STANDING', legalStatus: 'PENDING' })], 'AUTHORIZATION_REQUIRED'],
  ]) {
    const value = assess({ policy: { captureAuthorizations: records } })
    expect(status(value)).toBe(expected)
    expect(() => assertPublicResearchCaptureAccess(value, [url])).toThrow()
    expect(value.search.status).toBe('AVAILABLE')
  }
  expect(status(assess({ environment: 'PRODUCTION', policy: { captureAuthorizations: [grant()] } }))).toBe('POLICY_UNCLEAR')
})

test('access modes 5: customer supply is a separate next action, never a rights or retention grant', () => {
  const value = assess()
  expect(value.customerSupplied).toEqual({ nextAction: 'SUPPLY_MATERIAL', qualification: 'EXISTING_INGESTION_AND_RETENTION_POLICY_REQUIRED' })
  expect(value.sources[0].basis).toBeNull()
  expect(value.sources[0].nextActions).toEqual(['SEARCH_ONLY', 'SUPPLY_MATERIAL', 'RECORD_AUTHORIZATION'])
})

test('access modes 6: changed configuration produces a separate assessment without rewriting the earlier snapshot', () => {
  const first = assess(), original = JSON.stringify(first)
  const next = assess({ configuration: { ...configuration, configurationVersion: '33333333-3333-4333-8333-333333333333',
    configurationHash: `sha256:${'b'.repeat(64)}` } })
  expect(next.configurationVersion).not.toBe(first.configurationVersion)
  expect(next.configurationHash).not.toBe(first.configurationHash)
  expect(JSON.stringify(first)).toBe(original)
})

test('access modes 7: provider readiness is distinct from rights and never claims service health', () => {
  const noKey = assess({ searchConfigured: false, policy: { captureAuthorizations: [grant()] } })
  expect(noKey.search.status).toBe('PROVIDER_UNAVAILABLE')
  expect(status(noKey)).toBe('CAPTURE_ALLOWED')
  const value = assess({ providerConfigured: false, policy: { captureAuthorizations: [grant()] } })
  expect(status(value)).toBe('PROVIDER_UNAVAILABLE')
  expect(value.search.status).toBe('PROVIDER_UNAVAILABLE')
  expect(value.providerReadiness).toBe('CONFIGURATION_ONLY_NOT_HEALTH_PROOF')
  expect(() => assertPublicResearchCaptureAccess(value, [url])).toThrow()
})

// Sample material below is confined to unit tests.
test('publisher attribution is optional for historical grants and strict when recorded', () => {
  expect(captureAuthorizationSchema.parse(grant())).not.toHaveProperty('attribution')
  const attribution = { publisher: 'Unit publisher', licenceUrl: 'https://unit.example/licence', statement: 'Unit test licence statement' }
  expect(captureAuthorizationSchema.parse(grant({ attribution })).attribution).toEqual(attribution)
  for (const patch of [{ licenceUrl: 'javascript:alert(1)' }, { licenceUrl: 'https://user:pass@unit.example/' },
    { licenceUrl: 'https://unit.example/#fragment' }, { statement: '' }, { injected: true }])
    expect(captureAuthorizationSchema.safeParse(grant({ attribution: { ...attribution, ...patch } })).success).toBe(false)
})


test('News capture uses the same exact scoped source authorization, never checkbox permission', () => {
  const newsConfiguration = { ...configuration, settings: { ...configuration.settings, sources: ['NEWS'] } }
  expect(status(assess({ configuration: newsConfiguration }))).toBe('AUTHORIZATION_REQUIRED')
  const allowed = assess({ configuration: newsConfiguration, policy: { captureAuthorizations: [grant()] } })
  expect(status(allowed)).toBe('CAPTURE_ALLOWED')
  expect(() => assertPublicResearchCaptureAccess(allowed, [url])).not.toThrow()
  expect(status(assess({ configuration: newsConfiguration, policy: { captureAuthorizations: [grant({ decision: 'RESTRICTED' })] } }))).toBe('CAPTURE_RESTRICTED')
})


test('GitHub capture uses the same exact current scoped source permission fence', () => {
  const githubConfiguration = { ...configuration, settings: { ...configuration.settings, sources: ['GITHUB'] } }
  expect(status(assess({ configuration: githubConfiguration, policy: { captureAuthorizations: [] } }))).toBe('AUTHORIZATION_REQUIRED')
  const allowed = assess({ configuration: githubConfiguration, policy: { captureAuthorizations: [grant()] } })
  expect(status(allowed)).toBe('CAPTURE_ALLOWED')
  expect(() => assertPublicResearchCaptureAccess(allowed, [url])).not.toThrow()
})

test('Industry selection still requires current exact source permission and retention', () => {
  const selected = { ...configuration, settings: { ...configuration.settings, sources: ['INDUSTRY'] } }
  expect(status(assess({ configuration: selected }))).toBe('AUTHORIZATION_REQUIRED')
  const allowed = assess({ configuration: selected, policy: { captureAuthorizations: [grant()] } })
  expect(status(allowed)).toBe('CAPTURE_ALLOWED')
  expect(() => assertPublicResearchCaptureAccess(allowed, [url])).not.toThrow()
  for (const patch of [{ decision: 'RESTRICTED' }, { retentionAllowed: false }, { reviewBy: '2025-01-01T00:00:00.000Z' }]) {
    const blocked = assess({ configuration: selected, policy: { captureAuthorizations: [grant(patch)] } })
    expect(() => assertPublicResearchCaptureAccess(blocked, [url])).toThrow()
  }
})
