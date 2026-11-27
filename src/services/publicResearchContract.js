import { githubCaptureSchema, githubCaptureRequestUrl } from './publicResearchGithubContract.js'
import { industryCaptureSchema } from './publicResearchIndustryContract.js'
import { z } from 'zod'
import { assessPublicResearchSourceAccess, sourceAccessAssessmentSchema } from './publicResearchSourceAccessContract.js'
import { generateChecksum } from './governanceAudit/checksumService.js'
import { sourceEvidenceHash } from './sourceEvidenceContract.js'
import coverageFixture from '../runtime-contracts/controlled-replay/public-research-coverage.v2.json' with { type: 'json' }
import categoryFixture from '../runtime-contracts/controlled-replay/public-research-coverage.v3.json' with { type: 'json' }
import { PUBLIC_RESEARCH_COVERAGE_FIXTURE, PUBLIC_RESEARCH_CATEGORY_FIXTURE } from '../constants/publicResearchFixtureBindings.js'
import { validatePublicResearchSource } from './publicResearchSourceContract.js'

export const NEWS_CAPTURE_VERSION = 'public-research-news-capture.v1'
export const COMBINED_NEWS_CAPTURE_VERSION = 'public-research-news-capture.v2'
export const NEWS_HASH_RECEIPT_VERSION = 'public-research-news-receipt.v1'
export const GITHUB_HASH_RECEIPT_VERSION = 'public-research-github-receipt.v1'
export const INDUSTRY_HASH_RECEIPT_VERSION = 'public-research-industry-receipt.v1'
export const WEBSITE_TRAVERSAL_VERSION = 'public-research-website-traversal.v1'
export const WEBSITE_HASH_RECEIPT_VERSION = 'public-research-website-receipt.v1'
export const PUBLIC_RESEARCH_RUN_VERSION = 'public-research-run.v1'
export const PUBLIC_RESEARCH_PLANNER_VERSION = 'public-research-planner.v1'
export const PUBLIC_RESEARCH_FIXTURE_ID = 'controlled-public-research.v1'
export const PUBLIC_RESEARCH_RUN_V2 = 'public-research-run.v2'
export const PUBLIC_RESEARCH_PLANNER_V2 = 'public-research-planner.v2'
export const PUBLIC_RESEARCH_RUN_V3 = 'public-research-run.v3'
export const PUBLIC_RESEARCH_PLANNER_V3 = 'public-research-planner.v3'
export const isPublicResearchRunVersion = version => [PUBLIC_RESEARCH_RUN_VERSION, PUBLIC_RESEARCH_RUN_V2, PUBLIC_RESEARCH_RUN_V3].includes(version)
export const isCoverageFixtureRunVersion = version => [PUBLIC_RESEARCH_RUN_V2, PUBLIC_RESEARCH_RUN_V3].includes(version)
export const isCategoryFixturePlan = plan => plan?.contractVersion === PUBLIC_RESEARCH_PLANNER_V3
export const isCoverageFixturePlan = plan => [PUBLIC_RESEARCH_PLANNER_V2, PUBLIC_RESEARCH_PLANNER_V3].includes(plan?.contractVersion)
export const publicResearchRunVersionFor = plan => isCategoryFixturePlan(plan) ? PUBLIC_RESEARCH_RUN_V3 : isCoverageFixturePlan(plan) ? PUBLIC_RESEARCH_RUN_V2 : PUBLIC_RESEARCH_RUN_VERSION
export const coverageFixtureIdentityForRun = version => version === PUBLIC_RESEARCH_RUN_V3 ? PUBLIC_RESEARCH_CATEGORY_FIXTURE : PUBLIC_RESEARCH_COVERAGE_FIXTURE
export const isCoverageFixtureSelector = selector => selector?.mode === 'OFFLINE'
  && [PUBLIC_RESEARCH_COVERAGE_FIXTURE.fixtureId, PUBLIC_RESEARCH_CATEGORY_FIXTURE.fixtureId].includes(selector.fixture?.fixtureId)
export const publicResearchSelectorRunVersion = selector => isCoverageFixtureSelector(selector)
  ? selector.fixture.fixtureId === PUBLIC_RESEARCH_CATEGORY_FIXTURE.fixtureId ? PUBLIC_RESEARCH_RUN_V3 : PUBLIC_RESEARCH_RUN_V2 : PUBLIC_RESEARCH_RUN_VERSION
const fixtureForPlan = plan => isCategoryFixturePlan(plan) ? categoryFixture : coverageFixture
const uuid = z.string().regex(/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/)
const id = z.string().regex(/^[a-f0-9]{24}$/)
const text = z.string().trim().min(1).max(180)
const hash = z.string().regex(/^sha256:[a-f0-9]{64}$/)
const fixtureIdentitySchema = z.object({ fixtureId: z.literal(PUBLIC_RESEARCH_FIXTURE_ID), fixtureVersion: z.literal(1),
  fixtureFileSha256: z.string().regex(/^[a-f0-9]{64}$/) }).strict()
const coverageIdentitySchema = z.object({ fixtureId: z.literal(PUBLIC_RESEARCH_COVERAGE_FIXTURE.fixtureId), fixtureVersion: z.literal(2),
  fixtureFileSha256: z.literal(PUBLIC_RESEARCH_COVERAGE_FIXTURE.fixtureFileSha256) }).strict()
const categoryIdentitySchema = z.object({ fixtureId: z.literal(PUBLIC_RESEARCH_CATEGORY_FIXTURE.fixtureId), fixtureVersion: z.literal(3),
  fixtureFileSha256: z.literal(PUBLIC_RESEARCH_CATEGORY_FIXTURE.fixtureFileSha256) }).strict()
const date = z.string().datetime()
const stateVersion = z.string().refine(value => value.startsWith('rsv2:') && uuid.safeParse(value.slice(5)).success)
const url = z.string().max(500).url().refine(value => {
  try {
    const parsed = new URL(value)
    return parsed.protocol === 'https:' && !parsed.username && !parsed.password && !parsed.hash && (!parsed.port || parsed.port === '443')
  } catch { return false }
})
const urls = max => z.array(url).max(max).refine(items => new Set(items).size === items.length)
const terms = z.array(z.string().min(1).max(80).regex(/^[\p{L}\p{N}]+(?:[ -][\p{L}\p{N}]+)*$/u)).max(4)
const reference = z.object({ url, version: text, sha256: hash }).strict()
const binding = z.object({ customerId: id, tenantId: id, runtimeInstanceId: id, runtimeInstanceKey: text,
  actorUserId: id, configurationVersion: uuid, configurationHash: hash,
  basisStateVersion: stateVersion, basisUpdatedAt: date }).strict()
export const publicResearchLimitsSchema = z.object({ maxSearchRequests: z.number().int().min(0).max(1),
  maxRegistryRequests: z.number().int().min(0).max(1), maxPages: z.number().int().min(0).max(3),
  maxPageBytes: z.number().int().min(1).max(320000), maxJsonBytes: z.number().int().min(1).max(16384),
  maxTotalBytes: z.number().int().min(1).max(1048576), maxElapsedMs: z.number().int().min(1).max(600000),
  maxRequestMs: z.number().int().min(1).max(60000), maxCostMicros: z.number().int().min(0).max(50000),
  searchRequestCostMicros: z.number().int().min(0).max(50000), registryRequestCostMicros: z.number().int().min(0).max(50000),
  concurrency: z.literal(1), retries: z.literal(0), redirects: z.literal(0), modelTokens: z.literal(0) }).strict()
const categoryLimitsSchema = publicResearchLimitsSchema.extend({ maxPages: z.literal(4) })
const newsCaptureSchema = z.union([
  z.object({ contractVersion: z.literal(NEWS_CAPTURE_VERSION) }).strict(),
  z.object({ contractVersion: z.literal(COMBINED_NEWS_CAPTURE_VERSION), articleUrl: url }).strict(),
])
export const isCombinedPublicResearchPlan = plan => plan?.newsCapture?.contractVersion === COMBINED_NEWS_CAPTURE_VERSION
export const publicResearchPageCategory = (plan, target) => {
  if (plan.industryCapture) {
    if (target !== plan.industryCapture.reportUrl) publicResearchFailure('PUBLIC_RESEARCH_TARGET_UNAPPROVED')
    return 'INDUSTRY'
  }
  if (plan.githubCapture) {
    if (target !== githubCaptureRequestUrl(plan.githubCapture)) publicResearchFailure('PUBLIC_RESEARCH_TARGET_UNAPPROVED')
    return 'GITHUB'
  }
  if (!isCombinedPublicResearchPlan(plan)) return plan.newsCapture ? 'NEWS' : 'WEBSITE'
  if (!plan.startingUrls.includes(target)) publicResearchFailure('PUBLIC_RESEARCH_TARGET_UNAPPROVED')
  return target === plan.newsCapture.articleUrl ? 'NEWS' : 'WEBSITE'
}
const websiteTraversalSchema = z.object({ contractVersion: z.literal(WEBSITE_TRAVERSAL_VERSION),
  maxDepth: z.literal(1), maxLinks: z.literal(100) }).strict()
export const publicResearchOperatingPolicySchema = z.object({ contractVersion: z.literal('public-research-operating-policy.v1'),
  environment: z.literal('DEVELOPMENT_TEST'), releaseId: uuid, expiresAt: date, binding,
  approvalRef: text, licensingRef: text, retentionRef: text, disclosureRef: text, processingRegion: text,
  credentialOwner: text, spendOwner: text, references: z.array(reference).min(1).max(8),
  approvedStartingUrls: urls(3), approvedDiscoveryUrls: urls(3), approvedTerms: terms,
  company: z.object({ companyNumber: z.string().regex(/^[A-Za-z0-9]{1,160}$/), legalName: z.string().min(1).max(255),
    jurisdiction: z.literal('GB') }).strict().optional(),
  partialSave: z.enum(['NONE', 'PRESERVE_PENDING']), limits: publicResearchLimitsSchema,
  searchResultScope: z.literal('EXCLUDE_OUT_OF_SCOPE_V1').optional(), captureAuthorizations: z.unknown().optional(), websiteTraversal: websiteTraversalSchema.optional(), newsCapture: newsCaptureSchema.optional(), githubCapture: githubCaptureSchema.optional(), industryCapture: industryCaptureSchema.optional() }).strict()
export const publicResearchHash = value => `sha256:${generateChecksum(value)}`
const policyFields = publicResearchOperatingPolicySchema.shape
const planSchema = z.object({ contractVersion: z.literal(PUBLIC_RESEARCH_PLANNER_VERSION), mode: z.enum(['OFFLINE', 'LIVE']),
  binding, releaseId: uuid, expiresAt: date, policyHash: hash, approvalRef: policyFields.approvalRef,
  licensingRef: policyFields.licensingRef, retentionRef: policyFields.retentionRef, disclosureRef: policyFields.disclosureRef,
  processingRegion: policyFields.processingRegion, credentialOwner: policyFields.credentialOwner, spendOwner: policyFields.spendOwner,
  references: policyFields.references, selectedCategories: z.array(z.enum(['SEARCH', 'REGISTRY', 'WEBSITE', 'NEWS', 'GITHUB', 'INDUSTRY'])).min(1).max(4)
    .refine(items => new Set(items).size === items.length), startingUrls: urls(3).min(1), approvedDiscoveryUrls: urls(3),
  approvedTerms: terms, hostname: z.string().min(1).max(253), registry: z.object({ selected: z.boolean(), applicable: z.boolean(),
    reason: z.union([z.literal('UK_REGISTRY_NOT_APPLICABLE'), z.null()]), company: policyFields.company }).strict(),
  partialSave: policyFields.partialSave, limits: publicResearchLimitsSchema, sourceAccess: sourceAccessAssessmentSchema.optional(), websiteTraversal: websiteTraversalSchema.optional(),
  searchResultScope: policyFields.searchResultScope, newsCapture: newsCaptureSchema.optional(), githubCapture: githubCaptureSchema.optional(), industryCapture: industryCaptureSchema.optional(), fixture: fixtureIdentitySchema.optional(), planHash: hash }).strict()
const coveragePlanSchema = planSchema.extend({ contractVersion: z.literal(PUBLIC_RESEARCH_PLANNER_V2),
  mode: z.literal('OFFLINE'), fixture: coverageIdentitySchema }).refine(plan =>
  JSON.stringify(plan.selectedCategories) === JSON.stringify(['WEBSITE'])
  && JSON.stringify(plan.startingUrls) === JSON.stringify([coverageFixture.pages[0].url])
  && JSON.stringify(plan.approvedDiscoveryUrls) === JSON.stringify([coverageFixture.pages[1].url])
  && plan.approvedTerms.length === 0 && !plan.registry.selected && !plan.registry.applicable
  && !plan.registry.company && plan.registry.reason === null && plan.limits.maxPages === 2
  && plan.limits.maxSearchRequests === 0 && plan.limits.maxRegistryRequests === 0
  && plan.limits.maxPageBytes === coverageFixture.limits.maxPageBytes && plan.limits.maxTotalBytes === coverageFixture.limits.maxTotalBytes
  && plan.limits.maxRequestMs === coverageFixture.limits.maxRequestMs && plan.limits.maxElapsedMs === coverageFixture.limits.maxElapsedMs
  && plan.limits.maxCostMicros === 0 && plan.limits.searchRequestCostMicros === 0 && plan.limits.registryRequestCostMicros === 0)
const categoryPlanSchema = planSchema.extend({ contractVersion: z.literal(PUBLIC_RESEARCH_PLANNER_V3), mode: z.literal('OFFLINE'),
  fixture: categoryIdentitySchema, selectedCategories: z.tuple([z.literal('WEBSITE'), z.literal('GITHUB'), z.literal('NEWS')]),
  limits: categoryLimitsSchema, partialSave: z.literal('PRESERVE_PENDING'),
}).refine(plan => JSON.stringify(plan.startingUrls) === JSON.stringify([categoryFixture.pages[0].url])
  && JSON.stringify(plan.approvedDiscoveryUrls) === JSON.stringify([categoryFixture.pages[1].url])
  && plan.approvedTerms.length === 0 && !plan.registry.selected && !plan.registry.applicable && !plan.registry.company && plan.registry.reason === null
  && plan.limits.maxSearchRequests === 0 && plan.limits.maxRegistryRequests === 0
  && plan.limits.maxPageBytes === categoryFixture.limits.maxPageBytes && plan.limits.maxTotalBytes === categoryFixture.limits.maxTotalBytes
  && plan.limits.maxRequestMs === categoryFixture.limits.maxRequestMs && plan.limits.maxElapsedMs === categoryFixture.limits.maxElapsedMs
  && plan.limits.maxCostMicros === 0 && plan.limits.searchRequestCostMicros === 0 && plan.limits.registryRequestCostMicros === 0)
const researchPlanSchema = z.union([planSchema, coveragePlanSchema, categoryPlanSchema])
export const publicResearchFailure = reason => { throw Object.assign(new Error('Public research is unavailable for this request.'), {
  status: 409, code: 'CONFLICT', details: { reason },
}) }
const same = (left, right) => publicResearchHash(left) === publicResearchHash(right)
export const publicResearchSelectorSchema = z.discriminatedUnion('mode', [
  z.object({ mode: z.literal('OFFLINE'), fixture: z.union([fixtureIdentitySchema, coverageIdentitySchema, categoryIdentitySchema]) }).strict(),
  z.object({ mode: z.literal('LIVE'), releaseId: uuid }).strict(),
])

// A policy is privileged server configuration, not a client assertion or proof
// that the referenced human decisions occurred. No configured default enables it.
export const buildPublicResearchPlan = ({ policy: value, configuration, runtime, actorUserId, requestKey, mode, fixture,
  searchConfigured = false, now = Date.now() }) => {
  const parsed = publicResearchOperatingPolicySchema.safeParse(value)
  if (!parsed.success || !['OFFLINE', 'LIVE'].includes(mode)) publicResearchFailure('PUBLIC_RESEARCH_POLICY_UNAVAILABLE')
  const policy = parsed.data, bound = policy.binding
  if (Date.parse(policy.expiresAt) <= now || requestKey !== policy.releaseId
    || !configuration || String(actorUserId) !== bound.actorUserId
    || ['customerId', 'tenantId', 'runtimeInstanceKey'].some(key => String(runtime[key]) !== bound[key])
    || String(runtime._id || runtime.id) !== bound.runtimeInstanceId
    || configuration.configurationVersion !== bound.configurationVersion || configuration.configurationHash !== bound.configurationHash
    || configuration.basisStateVersion !== bound.basisStateVersion || configuration.basisUpdatedAt !== bound.basisUpdatedAt
    || runtime.stateVersion !== bound.basisStateVersion || new Date(runtime.updatedAt).toISOString() !== bound.basisUpdatedAt)
    publicResearchFailure('PUBLIC_RESEARCH_POLICY_BINDING_MISMATCH')
  const settings = configuration.settings
  if (!Array.isArray(settings?.sources) || settings.sources.some(key => !['WEBSITE', 'SEARCH', 'REGISTRY', 'NEWS', 'GITHUB', 'INDUSTRY'].includes(key))
    || !settings.sources.length || !Array.isArray(settings.startingUrls) || !settings.startingUrls.length
    || !same(settings.startingUrls, policy.approvedStartingUrls)) publicResearchFailure('PUBLIC_RESEARCH_TARGET_UNAPPROVED')
  const requested = new Set(settings.sources), limits = policy.limits
  if ((requested.has('WEBSITE') || requested.has('NEWS') || requested.has('GITHUB') || requested.has('INDUSTRY')) && settings.startingUrls.length > limits.maxPages
    || requested.has('SEARCH') && (limits.maxSearchRequests !== 1 || limits.searchRequestCostMicros > limits.maxCostMicros))
    publicResearchFailure('PUBLIC_RESEARCH_LIMIT_EXCEEDED')
  const host = new URL(settings.startingUrls[0]).hostname
  if (policy.approvedDiscoveryUrls.some(value => new URL(value).hostname !== host)) publicResearchFailure('PUBLIC_RESEARCH_TARGET_UNAPPROVED')
  const registryApplicable = requested.has('REGISTRY') && (settings.countryCode === 'GB' || settings.ukSubsidiary)
  if (registryApplicable && (!settings.entityConfirmed || !settings.legalEntity || !policy.company
    || settings.entityIdentifier !== policy.company.companyNumber || settings.legalEntity !== policy.company.legalName))
    publicResearchFailure('PUBLIC_RESEARCH_ENTITY_UNCONFIRMED')
  if (requested.has('REGISTRY') && !registryApplicable && !settings.countryCode) publicResearchFailure('PUBLIC_RESEARCH_ENTITY_UNCONFIRMED')
  if (registryApplicable && limits.maxRegistryRequests !== 1) publicResearchFailure('PUBLIC_RESEARCH_LIMIT_EXCEEDED')
  const reservedCostMicros = (requested.has('SEARCH') ? limits.searchRequestCostMicros : 0)
    + (registryApplicable ? limits.registryRequestCostMicros : 0)
  if (reservedCostMicros > limits.maxCostMicros) publicResearchFailure('PUBLIC_RESEARCH_LIMIT_EXCEEDED')
  const plan = { contractVersion: PUBLIC_RESEARCH_PLANNER_VERSION, mode, binding: bound, releaseId: policy.releaseId,
    expiresAt: policy.expiresAt, policyHash: publicResearchHash(policy), approvalRef: policy.approvalRef,
    licensingRef: policy.licensingRef, retentionRef: policy.retentionRef, disclosureRef: policy.disclosureRef,
    processingRegion: policy.processingRegion, credentialOwner: policy.credentialOwner, spendOwner: policy.spendOwner,
    references: policy.references, selectedCategories: [...settings.sources], startingUrls: [...settings.startingUrls],
    approvedDiscoveryUrls: policy.approvedDiscoveryUrls, approvedTerms: policy.approvedTerms, hostname: host,
    registry: { selected: requested.has('REGISTRY'), applicable: registryApplicable,
      reason: requested.has('REGISTRY') && !registryApplicable ? 'UK_REGISTRY_NOT_APPLICABLE' : null,
      ...(registryApplicable ? { company: policy.company } : {}) }, partialSave: policy.partialSave, limits }
  if (mode === 'LIVE') plan.sourceAccess = assessPublicResearchSourceAccess({
    configuration: { ...configuration, settings: { ...settings,
      startingUrls: [...new Set([...plan.startingUrls, ...plan.approvedDiscoveryUrls])] } },
    policy, scope: { customerId: bound.customerId, tenantId: bound.tenantId }, providerConfigured: true, searchConfigured,
    environment: policy.environment,
  })
  if (fixture !== undefined) {
    if (mode !== 'OFFLINE' || !fixtureIdentitySchema.safeParse(fixture).success) publicResearchFailure('PUBLIC_RESEARCH_TARGET_UNAPPROVED')
    plan.fixture = fixture
  }
  if (requested.has('INDUSTRY') && !policy.industryCapture) publicResearchFailure('PUBLIC_RESEARCH_TARGET_UNAPPROVED')
  if (policy.industryCapture) plan.industryCapture = policy.industryCapture
  if (requested.has('GITHUB') && !policy.githubCapture) publicResearchFailure('PUBLIC_RESEARCH_TARGET_UNAPPROVED')
  if (policy.githubCapture) plan.githubCapture = policy.githubCapture
  if (requested.has('NEWS') && !policy.newsCapture) publicResearchFailure('PUBLIC_RESEARCH_TARGET_UNAPPROVED')
  if (policy.newsCapture) plan.newsCapture = policy.newsCapture
  if (policy.websiteTraversal) plan.websiteTraversal = policy.websiteTraversal
  if (policy.searchResultScope) plan.searchResultScope = policy.searchResultScope
  const sealed = { ...plan, planHash: publicResearchHash(plan) }
  return policy.websiteTraversal || policy.newsCapture || policy.githubCapture || policy.industryCapture || policy.searchResultScope ? validatePublicResearchPlan(sealed) : sealed
}

export const selectPublicResearchWebsites = (plan, discoveryItems = []) => {
  if (!plan.selectedCategories.includes('WEBSITE') && !plan.newsCapture && !plan.githubCapture && !plan.industryCapture) return { urls: [], excludedDiscoveryCount: discoveryItems.length, limitReached: false }
  const allowed = new Set(plan.approvedDiscoveryUrls), selected = [...plan.startingUrls]
  let limitReached = false
  for (const item of discoveryItems) {
    if (!allowed.has(item.url) || new URL(item.url).hostname !== plan.hostname || selected.includes(item.url)) continue
    if (selected.length >= plan.limits.maxPages) { limitReached = true; continue }
    selected.push(item.url)
  }
  return { urls: selected, excludedDiscoveryCount: discoveryItems.filter(item => !selected.includes(item.url)).length, limitReached }
}

export const validatePublicResearchPlan = plan => {
  if (!researchPlanSchema.safeParse(plan).success)
    publicResearchFailure('PUBLIC_RESEARCH_PLAN_UNVERIFIED')
  if (plan.sourceAccess && (plan.mode !== 'LIVE'
    || plan.sourceAccess.scope.customerId !== plan.binding.customerId || plan.sourceAccess.scope.tenantId !== plan.binding.tenantId
    || plan.sourceAccess.configurationVersion !== plan.binding.configurationVersion
    || plan.sourceAccess.configurationHash !== plan.binding.configurationHash
    || plan.sourceAccess.basisStateVersion !== plan.binding.basisStateVersion
    || JSON.stringify(plan.sourceAccess.sources.map(source => source.url))
      !== JSON.stringify([...new Set([...plan.startingUrls, ...plan.approvedDiscoveryUrls])])
    || Date.parse(plan.sourceAccess.assessedAt) >= Date.parse(plan.expiresAt)))
    publicResearchFailure('PUBLIC_RESEARCH_PLAN_UNVERIFIED')
  if (plan.searchResultScope && (plan.mode !== 'LIVE' || plan.contractVersion !== PUBLIC_RESEARCH_PLANNER_VERSION
    || !plan.selectedCategories.includes('SEARCH') || plan.approvedDiscoveryUrls.length || plan.websiteTraversal || plan.fixture))
    publicResearchFailure('PUBLIC_RESEARCH_PLAN_UNVERIFIED')
  if ((plan.githubCapture || !isCategoryFixturePlan(plan) && plan.selectedCategories.includes('GITHUB'))
    && (!plan.githubCapture || plan.mode !== 'LIVE' || plan.contractVersion !== PUBLIC_RESEARCH_PLANNER_VERSION
      || !same(plan.selectedCategories, ['GITHUB']) || plan.startingUrls.length !== 1
      || plan.startingUrls[0] !== githubCaptureRequestUrl(plan.githubCapture)
      || plan.approvedDiscoveryUrls.length || plan.approvedTerms.length || plan.newsCapture || plan.industryCapture || plan.websiteTraversal || plan.fixture
      || plan.registry.selected || plan.registry.applicable || plan.registry.company || plan.registry.reason !== null
      || plan.limits.maxPages !== 1 || plan.limits.maxSearchRequests !== 0 || plan.limits.maxRegistryRequests !== 0
      || plan.limits.maxCostMicros !== 0 || plan.limits.searchRequestCostMicros !== 0 || plan.limits.registryRequestCostMicros !== 0))
    publicResearchFailure('PUBLIC_RESEARCH_PLAN_UNVERIFIED')
  if ((plan.industryCapture || !isCategoryFixturePlan(plan) && plan.selectedCategories.includes('INDUSTRY'))
    && (!plan.industryCapture || plan.mode !== 'LIVE' || plan.contractVersion !== PUBLIC_RESEARCH_PLANNER_VERSION
      || !same(plan.selectedCategories, ['INDUSTRY']) || plan.startingUrls.length !== 1
      || plan.startingUrls[0] !== plan.industryCapture.reportUrl
      || plan.approvedDiscoveryUrls.length || plan.approvedTerms.length || plan.newsCapture || plan.githubCapture || plan.websiteTraversal || plan.fixture
      || plan.registry.selected || plan.registry.applicable || plan.registry.company || plan.registry.reason !== null
      || plan.limits.maxPages !== 1 || plan.limits.maxSearchRequests !== 0 || plan.limits.maxRegistryRequests !== 0
      || plan.limits.maxCostMicros !== 0 || plan.limits.searchRequestCostMicros !== 0 || plan.limits.registryRequestCostMicros !== 0))
    publicResearchFailure('PUBLIC_RESEARCH_PLAN_UNVERIFIED')
  if (plan.newsCapture && isCoverageFixturePlan(plan)) publicResearchFailure('PUBLIC_RESEARCH_PLAN_UNVERIFIED')
  if (isCombinedPublicResearchPlan(plan)) {
    if (plan.mode !== 'LIVE' || plan.contractVersion !== PUBLIC_RESEARCH_PLANNER_VERSION
      || plan.selectedCategories.length !== 3 || !['WEBSITE', 'SEARCH', 'NEWS'].every(key => plan.selectedCategories.includes(key))
      || plan.startingUrls.length < 2 || plan.startingUrls[0] === plan.newsCapture.articleUrl
      || !plan.startingUrls.includes(plan.newsCapture.articleUrl)
      || plan.startingUrls.some(target => new URL(target).search)
      || plan.approvedDiscoveryUrls.length || plan.limits.maxPages !== plan.startingUrls.length
      || plan.limits.maxSearchRequests !== 1 || plan.limits.maxRegistryRequests !== 0 || plan.limits.registryRequestCostMicros !== 0
      || plan.registry.selected || plan.registry.applicable || plan.registry.company || plan.websiteTraversal || plan.fixture)
      publicResearchFailure('PUBLIC_RESEARCH_PLAN_UNVERIFIED')
  } else if (!isCategoryFixturePlan(plan) && (plan.selectedCategories.includes('NEWS') || plan.newsCapture) && (!plan.newsCapture
    || plan.mode !== 'LIVE' || plan.contractVersion !== PUBLIC_RESEARCH_PLANNER_VERSION
    || !same(plan.selectedCategories, ['NEWS']) || plan.startingUrls.length !== 1
    || new URL(plan.startingUrls[0]).search || plan.approvedDiscoveryUrls.length || plan.approvedTerms.length
    || plan.limits.maxPages !== 1 || plan.limits.maxSearchRequests !== 0 || plan.limits.maxRegistryRequests !== 0
    || plan.limits.maxCostMicros !== 0 || plan.limits.searchRequestCostMicros !== 0 || plan.limits.registryRequestCostMicros !== 0
    || plan.registry.selected || plan.registry.applicable || plan.registry.company || plan.websiteTraversal || plan.fixture))
    publicResearchFailure('PUBLIC_RESEARCH_PLAN_UNVERIFIED')
  if (plan.websiteTraversal && (plan.mode !== 'LIVE' || plan.contractVersion !== PUBLIC_RESEARCH_PLANNER_VERSION
    || JSON.stringify(plan.selectedCategories) !== JSON.stringify(['WEBSITE']) || plan.startingUrls.length !== 1
    || !plan.approvedDiscoveryUrls.length || plan.limits.maxPages < 2
    || plan.approvedDiscoveryUrls.length > 2 || plan.limits.maxSearchRequests !== 0 || plan.limits.maxRegistryRequests !== 0
    || plan.limits.maxCostMicros !== 0 || plan.approvedTerms.length
    || [...plan.startingUrls, ...plan.approvedDiscoveryUrls].some(value => {
      const target = new URL(value)
      return target.origin !== new URL(plan.startingUrls[0]).origin || target.search || target.hash
    }) || plan.approvedDiscoveryUrls.includes(plan.startingUrls[0])))
    publicResearchFailure('PUBLIC_RESEARCH_PLAN_UNVERIFIED')
  const { planHash, ...body } = plan
  if (!hash.safeParse(planHash).success || planHash !== publicResearchHash(body)
    || !binding.safeParse(plan.binding).success || !(isCategoryFixturePlan(plan) ? categoryLimitsSchema : publicResearchLimitsSchema).safeParse(plan.limits).success
    || !uuid.safeParse(plan.releaseId).success || !date.safeParse(plan.expiresAt).success
    || !urls(3).safeParse(plan.startingUrls).success || !urls(3).safeParse(plan.approvedDiscoveryUrls).success
    || !terms.safeParse(plan.approvedTerms).success) publicResearchFailure('PUBLIC_RESEARCH_PLAN_UNVERIFIED')
  return plan
}

const descriptor = z.object({ method: z.enum(['GET', 'POST']), url,
  body: z.record(z.string(), z.unknown()).optional() }).strict()
const receipt = z.object({ httpStatus: z.number().int().min(100).max(599).nullable(),
  responseText: z.string().max(320000).nullable(), responseTextHash: hash.nullable(), bytesRead: z.number().int().nonnegative().safe(),
  elapsedMs: z.number().int().nonnegative().safe(), transportOutcome: z.enum(['COMPLETE', 'TIMEOUT', 'FAILED', 'LIMIT_EXCEEDED']),
  bodyComplete: z.boolean() }).strict()
const linkScanSchema = z.object({ observedAnchorCount: z.number().int().min(0).max(100), truncated: z.boolean(),
  baseUnsupported: z.boolean(), pageLimitReached: z.boolean(), approvedLinkCount: z.number().int().min(0).max(2) }).strict()
const linkDiscoverySchema = z.object({ method: z.literal('HTML_ANCHOR'), parentOrdinal: z.literal(0),
  parentContentHash: hash, depth: z.literal(1) }).strict()
const websiteHashReceipt = receipt.extend({ contractVersion: z.literal(WEBSITE_HASH_RECEIPT_VERSION),
  responseText: z.null(), linkScan: linkScanSchema.optional() })
const operationSchema = z.object({ ordinal: z.number().int().min(0).max(4), operationId: hash,
  category: z.enum(['SEARCH', 'WEBSITE', 'REGISTRY', 'NEWS', 'GITHUB', 'INDUSTRY']), inputIndex: z.number().int().min(0).max(2),
  requestDescriptor: descriptor, requestHash: hash, reservedCostMicros: z.number().int().nonnegative().max(50000),
  phase: z.enum(['DISPATCHING', 'RECORDED']), startedAt: date, completedAt: date.optional(),
  outcome: z.enum(['SUCCEEDED', 'EMPTY', 'FAILED', 'PARTIAL', 'UNKNOWN']).optional(),
  failureReason: z.string().regex(/^[A-Z0-9_]{1,80}$/).optional(), receipt: z.union([receipt, websiteHashReceipt, receipt.extend({ contractVersion: z.enum([NEWS_HASH_RECEIPT_VERSION, GITHUB_HASH_RECEIPT_VERSION, INDUSTRY_HASH_RECEIPT_VERSION]), responseText: z.null() }).strict()]).nullable(),
  mapping: z.unknown().optional(), discovery: linkDiscoverySchema.optional(), capture: z.object({ sourceId: z.string().regex(/^[A-Za-z0-9_-]{1,160}$/),
    contentHash: hash, evidenceObjectCount: z.number().int().positive().max(100), provenanceHash: hash.optional() }).strict().optional(),
}).strict()
const stateSchema = z.object({ plan: researchPlanSchema, operations: z.array(operationSchema).max(5),
  ledgerSequence: z.number().int().min(0).max(10), previousLedgerHash: hash.nullable(), ledgerHash: hash,
  ledgerAuditId: id.nullable(), ledgerAuditSignatureVersion: z.number().int().min(1).max(3).nullable() }).strict()
const categoryStateSchema = stateSchema.extend({ plan: categoryPlanSchema,
  operations: z.array(operationSchema.extend({ category: z.enum(['WEBSITE', 'GITHUB', 'NEWS']),
    ordinal: z.number().int().min(0).max(3), inputIndex: z.number().int().min(0).max(3) })).max(4),
  ledgerSequence: z.number().int().min(0).max(8) })
const researchStateSchema = z.union([
  stateSchema.extend({ plan: z.union([planSchema, coveragePlanSchema]) }), categoryStateSchema,
])
export const publicResearchLedgerHash = state => publicResearchHash({ sequence: state.ledgerSequence,
  previousHash: state.previousLedgerHash, operations: state.operations })
export const initialPublicResearchState = plan => {
  validatePublicResearchPlan(plan)
  const state = { plan, operations: [], ledgerSequence: 0, previousLedgerHash: null,
    ledgerAuditId: null, ledgerAuditSignatureVersion: null }
  return { ...state, ledgerHash: publicResearchLedgerHash(state) }
}
export const publicResearchOperationId = ({ runId, executionAttemptId }, operation) => publicResearchHash({
  runId, executionAttemptId, ordinal: operation.ordinal, category: operation.category,
  inputIndex: operation.inputIndex, requestHash: operation.requestHash })
export const publicResearchInputDescriptors = (plan, controlledDescriptor) => {
  if (isCoverageFixturePlan(plan)) return fixtureForPlan(plan).pages.map((page, inputIndex) => ({ kind: 'WEBSITE', inputIndex,
    contentHash: publicResearchHash({ planHash: plan.planHash, inputIndex, target: page.url }).slice(7) }))
  const inputs = []
  if (plan.selectedCategories.includes('SEARCH')) inputs.push({ kind: 'SEARCH', inputIndex: 0,
    contentHash: publicResearchHash({ hostname: plan.hostname, terms: plan.approvedTerms }).slice(7) })
  if (plan.selectedCategories.includes('WEBSITE') || plan.newsCapture || plan.githubCapture || plan.industryCapture) {
    if (plan.mode === 'OFFLINE') inputs.push({ kind: 'CONTROLLED', inputIndex: 0,
      contentHash: controlledDescriptor?.binding?.fixture?.htmlSha256 })
    else for (let inputIndex = 0; inputIndex < plan.limits.maxPages; inputIndex++) inputs.push({ kind: 'WEBSITE', inputIndex,
      contentHash: publicResearchHash({ planHash: plan.planHash, inputIndex, target: plan.startingUrls[inputIndex] || 'APPROVED_DISCOVERY_SLOT' }).slice(7) })
  }
  if (plan.registry.applicable) inputs.push({ kind: 'REGISTRY', inputIndex: 0,
    contentHash: publicResearchHash(plan.registry.company).slice(7) })
  return inputs
}
export const validatePublicResearchState = (value, row) => {
  if (!researchStateSchema.safeParse(value).success) publicResearchFailure('PUBLIC_RESEARCH_RECEIPT_UNVERIFIED')
  const state = value, plan = validatePublicResearchPlan(state.plan), operations = state.operations
  if (state.ledgerHash !== publicResearchLedgerHash(state)
    || state.ledgerSequence !== operations.reduce((count, operation) => count + (operation.phase === 'RECORDED' ? 2 : 1), 0)
    || (state.ledgerSequence === 0) !== (state.previousLedgerHash === null && state.ledgerAuditId === null && state.ledgerAuditSignatureVersion === null)
    || state.ledgerSequence > 0 && (!state.previousLedgerHash || !state.ledgerAuditId || !state.ledgerAuditSignatureVersion)
    || operations.some((operation, index) => operation.ordinal !== index
      || operation.requestHash !== publicResearchHash(operation.requestDescriptor)
      || operation.phase === 'DISPATCHING' && (index !== operations.length - 1 || operation.completedAt || operation.outcome || operation.receipt !== null || operation.capture)
      || operation.phase === 'RECORDED' && (!operation.completedAt || !operation.outcome)
      || operation.receipt && ((!operation.receipt.contractVersion && (operation.receipt.responseText === null ? operation.receipt.responseTextHash !== null
        : sourceEvidenceHash(operation.receipt.responseText) !== operation.receipt.responseTextHash))
        || operation.receipt.bodyComplete && operation.receipt.transportOutcome !== 'COMPLETE')
      || index < operations.length - 1 && operation.outcome && !['SUCCEEDED', 'EMPTY'].includes(operation.outcome)))
    publicResearchFailure('PUBLIC_RESEARCH_RECEIPT_UNVERIFIED')
  const count = category => operations.filter(operation => operation.category === category).length
  if (count('SEARCH') > plan.limits.maxSearchRequests || count('REGISTRY') > plan.limits.maxRegistryRequests
    || count('WEBSITE') + count('NEWS') + count('GITHUB') + count('INDUSTRY') > plan.limits.maxPages
    || operations.reduce((sum, operation) => sum + operation.reservedCostMicros, 0) > plan.limits.maxCostMicros)
    publicResearchFailure('PUBLIC_RESEARCH_RECEIPT_UNVERIFIED')
  const combined = isCombinedPublicResearchPlan(plan)
  const pageOperations = operations.filter(operation => ['WEBSITE', 'NEWS'].includes(operation.category))
  if (combined && new Set(pageOperations.map(operation => operation.inputIndex)).size !== pageOperations.length)
    publicResearchFailure('PUBLIC_RESEARCH_RECEIPT_UNVERIFIED')
  if (plan.websiteTraversal) {
    const root = operations[0], children = operations.slice(1), scan = root?.receipt?.linkScan
    if (new Set(operations.map(operation => operation.requestDescriptor.url)).size !== operations.length
      || children.length > Math.min(scan?.approvedLinkCount || 0, plan.limits.maxPages - 1)
      || scan?.baseUnsupported && children.length) publicResearchFailure('PUBLIC_RESEARCH_RECEIPT_UNVERIFIED')
  }
  for (const operation of operations) {
    const request = operation.requestDescriptor
    if (combined && ['WEBSITE', 'NEWS'].includes(operation.category)
      && (plan.startingUrls[operation.inputIndex] !== request.url
        || operation.category !== publicResearchPageCategory(plan, request.url)
        || request.method !== 'GET' || request.body !== undefined || operation.reservedCostMicros !== 0
        || operation.mapping !== undefined || operation.outcome === 'EMPTY'))
      publicResearchFailure('PUBLIC_RESEARCH_RECEIPT_UNVERIFIED')
    if (operation.category === 'GITHUB' && !isCategoryFixturePlan(plan) && (!plan.githubCapture
      || operation.inputIndex !== 0 || operation.ordinal !== 0 || request.method !== 'GET' || request.body !== undefined
      || request.url !== githubCaptureRequestUrl(plan.githubCapture) || operation.reservedCostMicros !== 0
      || operation.mapping !== undefined || operation.discovery || operation.receipt?.linkScan || operation.outcome === 'EMPTY'
      || operation.capture && !operation.capture.provenanceHash
      || operation.receipt && operation.receipt.contractVersion !== GITHUB_HASH_RECEIPT_VERSION))
      publicResearchFailure('PUBLIC_RESEARCH_RECEIPT_UNVERIFIED')
    if (operation.category === 'INDUSTRY' && !isCategoryFixturePlan(plan) && (!plan.industryCapture
      || operation.inputIndex !== 0 || operation.ordinal !== 0 || request.method !== 'GET' || request.body !== undefined
      || request.url !== plan.industryCapture.reportUrl || operation.reservedCostMicros !== 0
      || operation.mapping !== undefined || operation.discovery || operation.receipt?.linkScan || operation.outcome === 'EMPTY'
      || operation.capture && !operation.capture.provenanceHash
      || operation.receipt && operation.receipt.contractVersion !== INDUSTRY_HASH_RECEIPT_VERSION))
      publicResearchFailure('PUBLIC_RESEARCH_RECEIPT_UNVERIFIED')
    if (operation.category === 'NEWS' && !isCategoryFixturePlan(plan) && (!plan.newsCapture || !combined && operation.inputIndex !== 0
      || operation.mapping !== undefined || operation.discovery || operation.receipt?.linkScan
      || operation.capture && !operation.capture.provenanceHash)
      || operation.capture?.provenanceHash !== undefined && !(plan.newsCapture && operation.category === 'NEWS')
        && !(plan.githubCapture && operation.category === 'GITHUB')
        && !(plan.industryCapture && operation.category === 'INDUSTRY'))
      publicResearchFailure('PUBLIC_RESEARCH_RECEIPT_UNVERIFIED')
    if ([WEBSITE_HASH_RECEIPT_VERSION, NEWS_HASH_RECEIPT_VERSION, GITHUB_HASH_RECEIPT_VERSION, INDUSTRY_HASH_RECEIPT_VERSION].includes(operation.receipt?.contractVersion)) {
      const access = plan.sourceAccess?.sources.find(source => source.url === request.url)
      if (plan.mode !== 'LIVE' || operation.category !== (operation.receipt.contractVersion === NEWS_HASH_RECEIPT_VERSION ? 'NEWS'
          : operation.receipt.contractVersion === GITHUB_HASH_RECEIPT_VERSION ? 'GITHUB'
          : operation.receipt.contractVersion === INDUSTRY_HASH_RECEIPT_VERSION ? 'INDUSTRY' : 'WEBSITE')
        || operation.category === 'NEWS' && !plan.newsCapture || operation.category === 'GITHUB' && !plan.githubCapture
        || operation.category === 'INDUSTRY' && !plan.industryCapture || isCoverageFixturePlan(plan)
        || access?.status !== 'CAPTURE_ALLOWED' || access.basis?.kind !== 'PUBLISHER_TERMS' || !access.basis.attribution
        || operation.capture && (operation.capture.contentHash !== operation.receipt.responseTextHash
          || operation.receipt.httpStatus !== 200 || !operation.receipt.bodyComplete || operation.receipt.transportOutcome !== 'COMPLETE')
        || operation.outcome === 'SUCCEEDED' && !operation.capture)
        publicResearchFailure('PUBLIC_RESEARCH_RECEIPT_UNVERIFIED')
    }
    if (operation.category === 'NEWS' && !isCategoryFixturePlan(plan)
      && operation.receipt && operation.receipt.contractVersion !== NEWS_HASH_RECEIPT_VERSION)
      publicResearchFailure('PUBLIC_RESEARCH_RECEIPT_UNVERIFIED')
    const scan = operation.receipt?.linkScan, discovery = operation.discovery
    if (!plan.websiteTraversal && (scan || discovery)) publicResearchFailure('PUBLIC_RESEARCH_RECEIPT_UNVERIFIED')
    if (plan.websiteTraversal) {
      const root = operations[0]
      if (operation.inputIndex !== operation.ordinal || operation.category !== 'WEBSITE'
        || operation.receipt && operation.receipt.contractVersion !== WEBSITE_HASH_RECEIPT_VERSION
        || operation.ordinal === 0 && (request.url !== plan.startingUrls[0] || discovery
          || Boolean(operation.capture) !== Boolean(scan))
        || scan && (!operation.receipt.bodyComplete || operation.receipt.httpStatus !== 200
          || scan.approvedLinkCount > scan.observedAnchorCount || scan.baseUnsupported && scan.approvedLinkCount !== 0
          || scan.truncated && scan.observedAnchorCount !== plan.websiteTraversal.maxLinks
          || scan.pageLimitReached !== (scan.approvedLinkCount > plan.limits.maxPages - 1))
        || operation.ordinal > 0 && (!discovery || scan || !plan.approvedDiscoveryUrls.includes(request.url)
          || root.phase !== 'RECORDED' || root.outcome !== 'SUCCEEDED' || !root.capture || !root.receipt?.bodyComplete
          || root.receipt.httpStatus !== 200 || discovery.parentContentHash !== root.capture.contentHash
          || discovery.parentContentHash !== root.receipt.responseTextHash))
        publicResearchFailure('PUBLIC_RESEARCH_RECEIPT_UNVERIFIED')
    }
    const expectedPage = isCoverageFixturePlan(plan) && fixtureForPlan(plan).pages[operation.inputIndex]
    if (isCoverageFixturePlan(plan) && (operation.ordinal !== operation.inputIndex
      || operation.category !== expectedPage?.category || request.url !== expectedPage?.url
      || operation.outcome === 'EMPTY' || operation.capture && operation.outcome !== 'SUCCEEDED'
      || operation.outcome === 'SUCCEEDED' && (!operation.capture || !operation.receipt?.bodyComplete
        || operation.receipt.responseText !== expectedPage.html
        || operation.receipt.bytesRead !== Buffer.byteLength(expectedPage.html)
        || operation.capture.contentHash !== sourceEvidenceHash(operation.receipt.responseText))))
      publicResearchFailure('PUBLIC_RESEARCH_RECEIPT_UNVERIFIED')
    if (isCategoryFixturePlan(plan) && (request.method !== 'GET' || request.body !== undefined || operation.reservedCostMicros !== 0
      || operation.mapping !== undefined || operation.outcome === 'SUCCEEDED' && (operation.failureReason !== undefined || operation.receipt.httpStatus !== 200)))
      publicResearchFailure('PUBLIC_RESEARCH_RECEIPT_UNVERIFIED')
    if (!plan.selectedCategories.includes(operation.category)
      || operation.category === 'SEARCH' && (operation.inputIndex !== 0 || request.url !== 'https://api.tavily.com/search' || request.method !== 'POST'
        || operation.reservedCostMicros !== plan.limits.searchRequestCostMicros)
      || operation.category === 'REGISTRY' && (!plan.registry.applicable || operation.inputIndex !== 0 || request.method !== 'GET'
        || request.url !== 'https://api.company-information.service.gov.uk/company/' + plan.registry.company.companyNumber
        || operation.reservedCostMicros !== plan.limits.registryRequestCostMicros)
      || (operation.category === 'WEBSITE' || operation.category === 'NEWS' && !isCategoryFixturePlan(plan)) && (request.method !== 'GET' || request.body !== undefined || operation.reservedCostMicros !== 0
        || ![...plan.startingUrls, ...plan.approvedDiscoveryUrls].includes(request.url))
      || row && operation.operationId !== publicResearchOperationId(row, operation)) publicResearchFailure('PUBLIC_RESEARCH_RECEIPT_UNVERIFIED')
  }
  if (row) {
    if (row.contractVersion !== publicResearchRunVersionFor(plan) || row.plannerVersion !== plan.contractVersion
      || row.requestKey !== plan.releaseId || row.actorUserId.toString() !== plan.binding.actorUserId
      || ['customerId', 'tenantId', 'runtimeInstanceKey'].some(key => String(row[key]) !== plan.binding[key])
      || String(row.runtimeInstanceId) !== plan.binding.runtimeInstanceId || row.basisStateVersion !== plan.binding.basisStateVersion
      || new Date(row.basisUpdatedAt).toISOString() !== plan.binding.basisUpdatedAt
      || row.researchConfiguration?.configurationVersion !== plan.binding.configurationVersion
      || row.researchConfiguration?.configurationHash !== plan.binding.configurationHash
      || !same(row.inputs, publicResearchInputDescriptors(plan, row.controlledReplayProvenance))
      || isCoverageFixturePlan(plan) && row.controlledReplayProvenance !== undefined
      || plan.mode === 'OFFLINE' && (!plan.fixture || !isCoverageFixturePlan(plan) && !row.controlledReplayProvenance)
      || plan.mode === 'LIVE' && (row.controlledReplayProvenance !== undefined || plan.fixture !== undefined))
      publicResearchFailure('PUBLIC_RESEARCH_RECEIPT_UNVERIFIED')
  }
  return state
}

export const buildPublicResearchOutcomes = (row, canonicalSaved = false) => row.inputs.map(input => {
  const category = isCategoryFixturePlan(row.publicResearch.plan) ? categoryFixture.pages[input.inputIndex]?.category
    : input.kind === 'WEBSITE' ? publicResearchPageCategory(row.publicResearch.plan, row.publicResearch.plan.startingUrls[input.inputIndex])
      : input.kind === 'CONTROLLED' ? 'WEBSITE' : input.kind
  const operation = row.publicResearch.operations.find(value => value.category === category && value.inputIndex === input.inputIndex)
  const savedCapture = canonicalSaved && operation?.capture
  const status = operation?.phase === 'RECORDED' && ['SUCCEEDED', 'EMPTY', 'PARTIAL'].includes(operation.outcome) ? 'SUCCEEDED'
    : operation ? 'FAILED' : 'UNATTEMPTED'
  return { kind: input.kind, inputIndex: input.inputIndex, status, evidenceObjectCount: savedCapture ? operation.capture.evidenceObjectCount : 0,
    ...(savedCapture ? { sourceId: operation.capture.sourceId, contentHash: operation.capture.contentHash.slice(7) } : {}),
    ...(status !== 'SUCCEEDED' ? { reason: operation?.failureReason || (operation ? 'PUBLIC_RESEARCH_OPERATION_UNCONFIRMED' : 'PUBLIC_RESEARCH_NOT_ATTEMPTED') } : {}) }
})
const hasWebsiteTraversalLimits = state => state.operations.some(operation => {
  const scan = operation.receipt?.linkScan
  return scan?.truncated || scan?.baseUnsupported || scan?.pageLimitReached
})
export const publicResearchTerminalStatus = state => {
  if ((state.plan.githubCapture || state.plan.industryCapture) && state.operations.length !== 1) return 'FAILED'
  if (isCombinedPublicResearchPlan(state.plan) && state.operations.length !== state.plan.startingUrls.length + 1)
    return state.operations.some(operation => ['SUCCEEDED', 'EMPTY'].includes(operation.outcome)) ? 'PARTIALLY_SUCCEEDED' : 'FAILED'
  if (state.plan.websiteTraversal && (hasWebsiteTraversalLimits(state) || state.operations.some(operation => operation.outcome === 'PARTIAL')))
    return state.operations.some(operation => operation.capture) ? 'PARTIALLY_SUCCEEDED' : 'FAILED'
  if (isCoverageFixturePlan(state.plan) && state.operations.length !== fixtureForPlan(state.plan).pages.length)
    return state.operations.some(operation => operation.outcome === 'SUCCEEDED') ? 'PARTIALLY_SUCCEEDED' : 'FAILED'
  if (state.operations.some(operation => operation.phase !== 'RECORDED' || !['SUCCEEDED', 'EMPTY'].includes(operation.outcome)))
    return state.operations.some(operation => ['SUCCEEDED', 'EMPTY'].includes(operation.outcome)) ? 'PARTIALLY_SUCCEEDED' : 'FAILED'
  return state.operations.length ? 'SUCCEEDED' : 'FAILED'
}
export const validatePublicResearchRun = row => {
  const state = validatePublicResearchState(row.publicResearch, row), terminal = ['SUCCEEDED', 'PARTIALLY_SUCCEEDED', 'FAILED', 'CANCELLED'].includes(row.status)
  const invalid = () => publicResearchFailure('PUBLIC_RESEARCH_RECEIPT_UNVERIFIED')
  if (row.actionKey !== 'BUILD_EVIDENCE_PACK' || !['QUEUED', 'RUNNING', 'SUCCEEDED', 'PARTIALLY_SUCCEEDED', 'FAILED', 'CANCELLED'].includes(row.status)
    || typeof row.active !== 'boolean' || row.active === terminal || terminal !== Boolean(row.completedAt)
    || row.providerFreeSearch !== undefined || row.receiptRecorded !== undefined
    || Buffer.byteLength(JSON.stringify(row)) > 8 * 1024 * 1024
    || row.status === 'QUEUED' && (row.startedAt || state.operations.length)
    || row.status !== 'QUEUED' && !(row.status === 'CANCELLED' && !row.startedAt)
      && (!row.startedAt || !row.startAuditId || !row.startAuditSignatureVersion)) invalid()
  if (terminal) {
    if ((isCoverageFixturePlan(state.plan) || state.plan.websiteTraversal || state.plan.githubCapture || state.plan.industryCapture || isCombinedPublicResearchPlan(state.plan))
      && row.status === 'SUCCEEDED' && publicResearchTerminalStatus(state) !== 'SUCCEEDED') invalid()
    if (!row.terminalAuditId || !row.terminalAuditSignatureVersion || typeof row.canonicalSaved !== 'boolean'
      || row.canonicalSaved && (!row.outputStateVersion || !row.saveAuditId || !row.saveAuditSignature || !row.saveAuditSignatureVersion)
      || !row.canonicalSaved && (row.outputStateVersion || row.saveAuditId || row.saveAuditSignature || row.saveAuditSignatureVersion)) invalid()
    if (row.status === 'CANCELLED' || row.reason === 'STOPPED_WORKER_RECOVERY') {
      const cancelled = row.status === 'CANCELLED', reason = cancelled ? 'CANCELLED_BEFORE_SAVE' : 'ORIGINAL_EXTRACTION_OUTCOME_UNCONFIRMED'
      if (row.canonicalSaved || cancelled && row.reason !== reason || !same(row.outcomes,
        row.inputs.map(input => ({ kind: input.kind, inputIndex: input.inputIndex, status: cancelled ? 'CANCELLED' : 'FAILED',
          evidenceObjectCount: 0, reason })))) invalid()
    } else if (!same(row.outcomes, buildPublicResearchOutcomes(row, row.canonicalSaved))) invalid()
    if (row.canonicalSaved && !row.outcomes.some(outcome => outcome.evidenceObjectCount > 0)
      || row.status === 'SUCCEEDED' && (state.operations.some(operation => !['SUCCEEDED', 'EMPTY'].includes(operation.outcome))
        || (state.plan.selectedCategories.includes('WEBSITE') || state.plan.newsCapture || state.plan.githubCapture || state.plan.industryCapture) && !row.canonicalSaved)) invalid()
  } else if (row.canonicalSaved !== undefined || row.outcomes?.length || row.outputStateVersion || row.saveAuditId || row.terminalAuditId) invalid()
  return state
}
const recordedProviderMessage = operation => {
  const receipt = operation.receipt
  if (operation.category !== 'SEARCH' || operation.phase !== 'RECORDED' || operation.outcome !== 'FAILED'
    || !(receipt?.httpStatus >= 400) || !receipt?.bodyComplete || receipt.transportOutcome !== 'COMPLETE') return
  try {
    const body = JSON.parse(receipt.responseText)
    if (!body || typeof body !== 'object' || Array.isArray(body)) return
    const value = [body.detail?.error, body.detail?.message, body.detail, body.error?.message, body.error, body.message]
      .find(value => typeof value === 'string')
    if (!value || /tvly-|bearer\s|https?:\/\/|www\.|[<>]|(?:api[-_ ]?key|token|password|secret)\s*[:=]/i.test(value)) return
    const message = value.replace(/\p{Cc}/gu, ' ').replace(/\s+/g, ' ').trim()
    if (message && message.length <= 300) return message
  } catch { /* A missing or unsupported error body does not invalidate its receipt. */ }
}
export const publicPublicResearchSummary = row => {
  const state = validatePublicResearchState(row.publicResearch, row), plan = state.plan, saved = row.canonicalSaved === true
  const combined = isCombinedPublicResearchPlan(plan)
  const categories = (isCategoryFixturePlan(plan) ? ['WEBSITE', 'GITHUB', 'NEWS'] : isCoverageFixturePlan(plan) ? ['WEBSITE'] : plan.industryCapture ? ['SEARCH', 'WEBSITE', 'REGISTRY', 'INDUSTRY'] : plan.githubCapture ? ['SEARCH', 'WEBSITE', 'REGISTRY', 'GITHUB'] : plan.newsCapture ? ['SEARCH', 'WEBSITE', 'REGISTRY', 'NEWS'] : ['SEARCH', 'WEBSITE', 'REGISTRY']).map(key => {
    const items = state.operations.filter(operation => operation.category === key), selected = plan.selectedCategories.includes(key)
    const counts = { completedCount: items.filter(operation => operation.phase === 'RECORDED').length,
      failedCount: items.filter(operation => operation.outcome === 'FAILED').length,
      unknownCount: items.filter(operation => operation.outcome === 'UNKNOWN' || operation.phase === 'DISPATCHING').length,
      evidenceObjectCount: saved ? items.reduce((sum, operation) => sum + (operation.capture?.evidenceObjectCount || 0), 0) : 0 }
    const unfinishedCategory = selected && !items.length && ['SUCCEEDED', 'PARTIALLY_SUCCEEDED', 'FAILED'].includes(row.status)
      && !(key === 'REGISTRY' && !plan.registry.applicable)
    if (unfinishedCategory && !isCategoryFixturePlan(plan) && !combined) counts.unknownCount = 1
    const targetCount = combined ? key === 'SEARCH' || key === 'NEWS' ? 1 : key === 'WEBSITE' ? plan.startingUrls.length - 1 : 0 : 0
    const notAttemptedCount = combined ? targetCount - items.length
      : isCategoryFixturePlan(plan) ? categoryFixture.pages.filter(page => page.category === key).length - items.length : 0
    let status = !selected ? 'NOT_SELECTED' : key === 'REGISTRY' && !plan.registry.applicable ? 'NOT_APPLICABLE'
      : row.status === 'CANCELLED' ? 'CANCELLED' : items.some(operation => operation.phase === 'DISPATCHING') ? 'RUNNING'
        : combined && unfinishedCategory ? 'NOT_ATTEMPTED'
        : counts.unknownCount ? 'UNKNOWN' : items.some(operation => operation.outcome === 'PARTIAL') ? 'PARTIAL'
          : counts.failedCount ? 'FAILED' : !items.length ? 'PENDING'
            : items.every(operation => operation.outcome === 'EMPTY') ? 'EMPTY' : 'SUCCEEDED'
    if (key === 'WEBSITE' && plan.websiteTraversal && !counts.unknownCount && !counts.failedCount && hasWebsiteTraversalLimits(state)) status = 'PARTIAL'
    if (isCategoryFixturePlan(plan) && ['SUCCEEDED', 'PARTIALLY_SUCCEEDED', 'FAILED'].includes(row.status) && notAttemptedCount > 0)
      status = items.length ? 'PARTIAL' : 'NOT_ATTEMPTED'
    if (combined && ['SUCCEEDED', 'PARTIALLY_SUCCEEDED', 'FAILED'].includes(row.status) && notAttemptedCount > 0 && status === 'SUCCEEDED') status = 'PARTIAL'
    return { key, status, ...counts, ...(isCategoryFixturePlan(plan) || combined ? { notAttemptedCount } : {}) }
  })
  return { mode: plan.mode, classification: plan.mode === 'OFFLINE' ? 'CONTROLLED_PROVIDER_FREE_RESEARCH' : 'NATIVE_PUBLIC_RESEARCH',
    liveExecutionEnabled: plan.mode === 'LIVE', planHash: plan.planHash, policyHash: plan.policyHash, receiptHash: state.ledgerHash,
    releaseId: plan.releaseId, operationCount: state.operations.length,
    completedOperationCount: state.operations.filter(operation => operation.phase === 'RECORDED').length,
    bytesRead: state.operations.reduce((sum, operation) => sum + (operation.receipt?.bytesRead || 0), 0),
    reservedCostMicros: state.operations.reduce((sum, operation) => sum + operation.reservedCostMicros, 0),
    elapsedMsRecorded: state.operations.reduce((sum, operation) => sum + (operation.receipt?.elapsedMs || 0), 0), modelTokens: 0,
    limits: plan.limits, ...(plan.industryCapture ? { industryCapture: plan.industryCapture } : {}), ...(plan.githubCapture ? { githubCapture: plan.githubCapture } : {}), ...(plan.newsCapture ? { newsCapture: { ...plan.newsCapture,
      ...(combined ? { inputIndex: plan.startingUrls.indexOf(plan.newsCapture.articleUrl) } : {}) } } : {}), ...(plan.websiteTraversal ? { websiteTraversal: plan.websiteTraversal } : {}), categories, receipts: state.operations.map(operation => {
      const providerMessage = recordedProviderMessage(operation)
      return { ordinal: operation.ordinal, category: operation.category,
      phase: operation.phase, inputIndex: operation.inputIndex, requestHash: operation.requestHash,
      responseTextHash: operation.receipt?.responseTextHash || null, httpStatus: operation.receipt?.httpStatus ?? null,
      bytesRead: operation.receipt?.bytesRead || 0, elapsedMs: operation.receipt?.elapsedMs || 0,
      providerRequestId: operation.mapping?.providerRequestId || null, sourceId: saved ? operation.capture?.sourceId || null : null,
      evidenceObjectCount: saved ? operation.capture?.evidenceObjectCount || 0 : 0,
      ...(operation.receipt ? { transportOutcome: operation.receipt.transportOutcome, bodyComplete: operation.receipt.bodyComplete } : {}),
      ...(providerMessage ? { providerMessage } : {}),
      ...(operation.receipt?.linkScan ? { linkScan: operation.receipt.linkScan } : {}),
      ...(operation.discovery ? { discovery: operation.discovery } : {}),
      ...([WEBSITE_HASH_RECEIPT_VERSION, NEWS_HASH_RECEIPT_VERSION, GITHUB_HASH_RECEIPT_VERSION, INDUSTRY_HASH_RECEIPT_VERSION].includes(operation.receipt?.contractVersion) ? { bodyDisposition: 'NOT_RETAINED_IN_RUN' } : {}),
      ...(operation.capture?.provenanceHash ? { provenanceHash: operation.capture.provenanceHash } : {}) }
    }),
    qualifications: [...(plan.mode === 'OFFLINE' ? ['OFFLINE_FIXTURE_NOT_NATIVE_RESEARCH'] : []),
      'SEARCH_METADATA_NOT_ORIGINAL_EVIDENCE', 'REGISTRY_IDENTITY_NOT_CANDIDATE_EVIDENCE', 'PENDING_HUMAN_REVIEW',
      'COVERAGE_NOT_ESTABLISHED', 'RESERVED_COST_NOT_INVOICE', 'NO_PROVIDER_ABORT_PROOF',
      ...(state.operations.some(operation => operation.mapping?.scopeDisposition?.excluded.length) ? ['SEARCH_OUT_OF_SCOPE_RESULTS_EXCLUDED'] : []),
      ...(state.operations.some(operation => operation.receipt && !operation.receipt.bodyComplete) ? ['RESPONSE_PREFIX_OR_WITHHELD_BODY'] : []),
      ...(plan.newsCapture ? ['NEWS_PUBLISHER_ASSERTIONS_NOT_INDEPENDENTLY_VERIFIED'] : []),
      ...(plan.githubCapture ? ['GITHUB_PINNED_API_RENDERING_NOT_RAW_FILE_OR_IDENTITY_PROOF'] : []),
      ...(plan.industryCapture ? ['INDUSTRY_CONTEXT_AND_NOMINATED_SCOPE_NOT_COMPANY_FACTS'] : []),
      ...(hasWebsiteTraversalLimits(state) ? ['WEBSITE_LINK_SCAN_LIMIT_REACHED'] : [])] }
}

export const assertPublicResearchCaptureSource = (plan, operation, source) => {
  if (plan.industryCapture) {
    let provenance
    try { provenance = validatePublicResearchSource(source.publicResearchProvenance, source) }
    catch { publicResearchFailure('PUBLIC_RESEARCH_SOURCE_UNVERIFIED') }
    if (operation.category !== 'INDUSTRY' || provenance.contractVersion !== 'public-research-source.v4'
      || ['reportingPeriodQuote', 'reportCaveatQuote'].some(key => provenance[key] !== plan.industryCapture[key])
      || provenance.requestedUrl !== plan.industryCapture.reportUrl || provenance.requestedUrl !== operation.requestDescriptor.url
      || publicResearchHash(provenance) !== operation.capture?.provenanceHash) publicResearchFailure('PUBLIC_RESEARCH_SOURCE_UNVERIFIED')
  }
  if (plan.githubCapture) {
    let provenance
    try { provenance = validatePublicResearchSource(source.publicResearchProvenance, source) }
    catch { publicResearchFailure('PUBLIC_RESEARCH_SOURCE_UNVERIFIED') }
    if (operation.category !== 'GITHUB' || provenance.contractVersion !== 'public-research-source.v3'
      || ['owner', 'repository', 'path', 'commit'].some(key => provenance[key] !== plan.githubCapture[key])
      || provenance.requestedUrl !== operation.requestDescriptor.url
      || publicResearchHash(provenance) !== operation.capture?.provenanceHash) publicResearchFailure('PUBLIC_RESEARCH_SOURCE_UNVERIFIED')
    return
  }

  if (isCombinedPublicResearchPlan(plan) && operation.category !== publicResearchPageCategory(plan, operation.requestDescriptor.url))
    publicResearchFailure('PUBLIC_RESEARCH_SOURCE_UNVERIFIED')
  if (isCombinedPublicResearchPlan(plan) && operation.category === 'WEBSITE' && source.publicResearchProvenance !== undefined)
    publicResearchFailure('PUBLIC_RESEARCH_SOURCE_UNVERIFIED')
  if (plan.newsCapture && (!isCombinedPublicResearchPlan(plan) || operation.category === 'NEWS')) {
    let provenance
    try { provenance = validatePublicResearchSource(source.publicResearchProvenance, source) }
    catch { publicResearchFailure('PUBLIC_RESEARCH_SOURCE_UNVERIFIED') }
    if (operation.category !== 'NEWS' || provenance.contractVersion !== 'public-research-source.v2'
      || provenance.requestedUrl !== operation.requestDescriptor.url
      || publicResearchHash(provenance) !== operation.capture?.provenanceHash)
      publicResearchFailure('PUBLIC_RESEARCH_SOURCE_UNVERIFIED')
    return
  }
  if (!isCategoryFixturePlan(plan)) return
  const page = categoryFixture.pages[operation.inputIndex]
  let provenance
  try { provenance = validatePublicResearchSource(source.publicResearchProvenance, source) }
  catch { publicResearchFailure('PUBLIC_RESEARCH_SOURCE_UNVERIFIED') }
  if (!page || operation.category !== page.category || provenance.requestedUrl !== page.url || provenance.finalUrl !== page.url
    || Object.entries(page.researchSource).some(([key, value]) => provenance[key] !== value))
    publicResearchFailure('PUBLIC_RESEARCH_SOURCE_UNVERIFIED')
}
