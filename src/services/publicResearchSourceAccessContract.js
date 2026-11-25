import { z } from 'zod'

const id = z.string().regex(/^[a-f0-9]{24}$/)
const text = max => z.string().trim().min(1).max(max)
const date = z.string().datetime()
const scope = z.object({ customerId: id, tenantId: id }).strict()
const publicUrl = text(500).url().refine(value => {
  try {
    const parsed = new URL(value)
    return parsed.protocol === 'https:' && !parsed.username && !parsed.password && !parsed.hash
  } catch { return false }
})

// Read only from privileged server policy, never from a research request or checkbox.
// A reference records Product/Governance's decision; it is not a legal classifier.
export const captureAuthorizationSchema = z.object({
  owner: z.literal('PRODUCT_GOVERNANCE'), scope, url: publicUrl,
  policyId: text(80), policyVersion: text(40), reference: text(500),
  kind: z.enum(['WRITTEN_CONSENT', 'PUBLISHER_TERMS', 'CUSTOMER_OWNED_STANDING']),
  decision: z.enum(['ALLOWED', 'RESTRICTED', 'UNCLEAR']),
  legalStatus: z.enum(['PENDING', 'CONFIRMED']), retentionAllowed: z.boolean(),
  recordedAt: date, reviewBy: date,
  attribution: z.object({ publisher: text(160), licenceUrl: publicUrl, statement: text(1000) }).strict().optional(),
}).strict().refine(value => Date.parse(value.recordedAt) < Date.parse(value.reviewBy))

const authorizations = z.array(captureAuthorizationSchema).max(16)
export const sourceAccessAssessmentSchema = z.object({
  contractVersion: z.literal('public-research-source-access.v1'),
  owner: z.literal('PRODUCT_GOVERNANCE'), assessedAt: date,
  scope, configurationVersion: z.string().uuid(), configurationHash: z.string().regex(/^sha256:[a-f0-9]{64}$/),
  basisStateVersion: text(100), environment: z.enum(['DEVELOPMENT_TEST', 'PRODUCTION', 'UNVERIFIED']),
  providerReadiness: z.literal('CONFIGURATION_ONLY_NOT_HEALTH_PROOF'),
  search: z.object({ status: z.enum(['AVAILABLE', 'PROVIDER_UNAVAILABLE', 'NOT_APPLICABLE']),
    originalEvidence: z.literal(false) }).strict(),
  sources: z.array(z.object({ url: text(500), status: z.enum(['CAPTURE_ALLOWED', 'AUTHORIZATION_REQUIRED',
    'CAPTURE_RESTRICTED', 'POLICY_UNCLEAR', 'PROVIDER_UNAVAILABLE', 'NOT_APPLICABLE']),
    explanation: text(500), basis: captureAuthorizationSchema.nullable(),
    nextActions: z.array(z.enum(['CAPTURE', 'SEARCH_ONLY', 'SUPPLY_MATERIAL', 'RECORD_AUTHORIZATION', 'INSPECT_SAVED_RUN'])).max(3),
  }).strict()).max(10),
  customerSupplied: z.object({ nextAction: z.literal('SUPPLY_MATERIAL'),
    qualification: z.literal('EXISTING_INGESTION_AND_RETENTION_POLICY_REQUIRED') }).strict(),
  retention: z.object({ policyId: z.literal('FS-006'), policyVersion: z.literal('0.2'),
    environment: z.literal('DEVELOPMENT_TEST'), retentionDays: z.literal(30),
    qualification: z.literal('BASELINE_NOT_RETENTION_ACTIVATION') }).strict(),
}).strict().refine(value => new Set(value.sources.map(source => source.url)).size === value.sources.length
  && value.sources.every(source => !source.basis || source.basis.url === source.url
    && source.basis.scope.customerId === value.scope.customerId && source.basis.scope.tenantId === value.scope.tenantId)
  && value.sources.every(source => source.status !== 'CAPTURE_ALLOWED' || source.basis?.decision === 'ALLOWED'
    && source.basis.legalStatus === 'CONFIRMED' && source.basis.retentionAllowed
    && Date.parse(source.basis.recordedAt) <= Date.parse(value.assessedAt)
    && Date.parse(source.basis.reviewBy) > Date.parse(value.assessedAt)))

export const assessPublicResearchSourceAccess = ({ configuration, policy, scope: selectedScope,
  editable = true, current = true, providerConfigured = false, searchConfigured = providerConfigured,
  environment = 'DEVELOPMENT_TEST', now = new Date().toISOString() }) => {
  const selected = scope.parse(selectedScope)
  const settings = configuration.settings
  const parsed = authorizations.safeParse(policy?.captureAuthorizations ?? [])
  const searchReady = environment === 'DEVELOPMENT_TEST' && editable && current && providerConfigured && searchConfigured
  const sources = settings.startingUrls.map(url => {
    let status, explanation, basis = null
    if (!settings.sources.some(key => ['WEBSITE', 'NEWS', 'GITHUB', 'INDUSTRY'].includes(key))) {
      status = 'NOT_APPLICABLE'; explanation = 'Original website capture is not selected.'
    } else if (!editable) {
      status = 'CAPTURE_RESTRICTED'; explanation = 'This revision cannot receive new captured evidence.'
    } else if (environment !== 'DEVELOPMENT_TEST' || !current || !publicUrl.safeParse(url).success || !parsed.success) {
      status = 'POLICY_UNCLEAR'; explanation = 'The current source-access basis could not be verified.'
    } else {
      const matches = parsed.data.filter(record => record.url === url
        && record.scope.customerId === selected.customerId && record.scope.tenantId === selected.tenantId)
      const restricted = matches.find(record => record.decision === 'RESTRICTED' || !record.retentionAllowed)
      if (restricted) {
        status = 'CAPTURE_RESTRICTED'; explanation = 'The recorded source policy restricts original capture or retention.'; basis = restricted
      } else if (matches.length > 1) {
        status = 'POLICY_UNCLEAR'; explanation = 'The source has conflicting policy records.'
      } else if (!matches.length || matches[0].legalStatus === 'PENDING') {
        status = 'AUTHORIZATION_REQUIRED'; explanation = 'Record an applicable source authorization before original capture.'
      } else {
        basis = matches[0]
        if (basis.decision !== 'ALLOWED' || Date.parse(basis.recordedAt) > Date.parse(now)
          || Date.parse(basis.reviewBy) <= Date.parse(now)) {
          status = 'POLICY_UNCLEAR'; explanation = 'The source authorization is unclear, not yet effective or due for review.'
        } else if (!providerConfigured) {
          status = 'PROVIDER_UNAVAILABLE'; explanation = 'Original capture has no current operating configuration.'
        } else {
          status = 'CAPTURE_ALLOWED'; explanation = 'The recorded source basis permits capture; transport and retention checks still apply.'
        }
      }
    }
    const nextActions = status === 'CAPTURE_ALLOWED' ? ['CAPTURE'] : !editable ? ['INSPECT_SAVED_RUN']
      : [...(searchReady ? ['SEARCH_ONLY'] : []), 'SUPPLY_MATERIAL', ...(status === 'AUTHORIZATION_REQUIRED' ? ['RECORD_AUTHORIZATION'] : [])]
    return { url, status, explanation, basis, nextActions }
  })
  return sourceAccessAssessmentSchema.parse({
    contractVersion: 'public-research-source-access.v1', owner: 'PRODUCT_GOVERNANCE', assessedAt: now,
    scope: selected, configurationVersion: configuration.configurationVersion,
    configurationHash: configuration.configurationHash, basisStateVersion: configuration.basisStateVersion,
    environment, providerReadiness: 'CONFIGURATION_ONLY_NOT_HEALTH_PROOF',
    search: { status: !settings.sources.includes('SEARCH') ? 'NOT_APPLICABLE' : searchReady ? 'AVAILABLE' : 'PROVIDER_UNAVAILABLE', originalEvidence: false },
    sources, customerSupplied: { nextAction: 'SUPPLY_MATERIAL', qualification: 'EXISTING_INGESTION_AND_RETENTION_POLICY_REQUIRED' },
    retention: { policyId: 'FS-006', policyVersion: '0.2', environment: 'DEVELOPMENT_TEST', retentionDays: 30,
      qualification: 'BASELINE_NOT_RETENTION_ACTIVATION' },
  })
}

export const assertPublicResearchCaptureAccess = (assessment, urls) => {
  if (!sourceAccessAssessmentSchema.safeParse(assessment).success) throw Object.assign(new Error('Original capture authorization is unavailable.'), {
    status: 409, code: 'CONFLICT', details: { reason: 'PUBLIC_RESEARCH_POLICY_UNCLEAR' },
  })
  for (const url of urls) {
    const decision = assessment.sources.find(source => source.url === url)
    const expired = decision?.basis && Date.parse(decision.basis.reviewBy) <= Date.now()
    if (decision?.status !== 'CAPTURE_ALLOWED' || expired) throw Object.assign(new Error(decision?.explanation || 'Original capture authorization is unavailable.'), {
      status: 409, code: 'CONFLICT', details: { reason: `PUBLIC_RESEARCH_${expired ? 'POLICY_UNCLEAR' : decision?.status || 'POLICY_UNCLEAR'}` },
    })
  }
}
