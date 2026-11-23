import { readFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { z } from 'zod'
import env from '../config/env.js'
import { PUBLIC_RESEARCH_COVERAGE_BINDINGS, PUBLIC_RESEARCH_COVERAGE_FIXTURE } from '../constants/publicResearchFixtureBindings.js'
import { publicResearchFailure, buildPublicResearchPlan, publicResearchHash, PUBLIC_RESEARCH_PLANNER_V2 } from './publicResearchContract.js'

const id = z.string().regex(/^[a-f0-9]{24}$/)
const registration = z.object({ scope: z.object({ customerId: id, tenantId: id, runtimeInstanceId: id }).strict(),
  revisionId: z.string().min(1).max(160), actorUserId: id,
  manifestHash: z.literal(PUBLIC_RESEARCH_COVERAGE_FIXTURE.fixtureFileSha256) }).strict()

export const verifyCoverageFixtureScope = ({ runtimeInstance: runtime, actorUserId }) => {
  if (env.nodeEnv === 'production' || !['development', 'test'].includes(env.appEnv))
    publicResearchFailure('PUBLIC_RESEARCH_FIXTURE_SCOPE_UNVERIFIED')
  const matches = PUBLIC_RESEARCH_COVERAGE_BINDINGS.filter(value => {
    const parsed = registration.safeParse(value)
    return parsed.success && value.actorUserId === String(actorUserId)
      && value.revisionId === runtime?.runtimeInstanceKey
      && Object.entries(value.scope).every(([key, id]) => id === String(key === 'runtimeInstanceId' ? runtime?._id || runtime?.id : runtime?.[key]))
  })
  if (matches.length !== 1) publicResearchFailure('PUBLIC_RESEARCH_FIXTURE_SCOPE_UNVERIFIED')
}

export const loadCoverageFixture = async () => {
  try {
    const bytes = await readFile(new URL('../runtime-contracts/controlled-replay/public-research-coverage.v2.json', import.meta.url))
    if (createHash('sha256').update(bytes).digest('hex') !== PUBLIC_RESEARCH_COVERAGE_FIXTURE.fixtureFileSha256) throw new Error()
    return JSON.parse(bytes.toString('utf8'))
  } catch { publicResearchFailure('PUBLIC_RESEARCH_FIXTURE_UNVERIFIED') }
}

export const buildCoverageFixturePlan = ({ asset, configuration, runtimeInstance: runtime, actorUserId, requestKey }) => {
  const bound = { customerId: String(runtime.customerId), tenantId: String(runtime.tenantId),
    runtimeInstanceId: String(runtime._id || runtime.id), runtimeInstanceKey: runtime.runtimeInstanceKey,
    actorUserId: String(actorUserId), configurationVersion: configuration.configurationVersion,
    configurationHash: configuration.configurationHash, basisStateVersion: configuration.basisStateVersion,
    basisUpdatedAt: configuration.basisUpdatedAt }
  const policy = { contractVersion: 'public-research-operating-policy.v1', environment: 'DEVELOPMENT_TEST',
    releaseId: requestKey, expiresAt: new Date(Date.now() + asset.limits.maxElapsedMs).toISOString(), binding: bound,
    approvalRef: 'ISOLATED_SELF_AUTHORED_FIXTURE_NOT_PRODUCT_APPROVAL', licensingRef: 'SELF_AUTHORED_FIXTURE',
    retentionRef: 'SEPARATE_EXPLICIT_ORIGINAL_RETENTION_REQUIRED', disclosureRef: 'NO_EXTERNAL_DISCLOSURE',
    processingRegion: 'LOCAL_ONLY', credentialOwner: 'NONE_OFFLINE', spendOwner: 'NONE_OFFLINE',
    references: [{ url: asset.pages[0].url, version: 'SELF_AUTHORED_FIXTURE', sha256: `sha256:${PUBLIC_RESEARCH_COVERAGE_FIXTURE.fixtureFileSha256}` }],
    approvedStartingUrls: [asset.pages[0].url], approvedDiscoveryUrls: [asset.pages[1].url], approvedTerms: [],
    partialSave: 'PRESERVE_PENDING', limits: { maxSearchRequests: 0, maxRegistryRequests: 0, maxPages: 2,
      maxPageBytes: asset.limits.maxPageBytes, maxJsonBytes: 16384, maxTotalBytes: asset.limits.maxTotalBytes,
      maxElapsedMs: asset.limits.maxElapsedMs, maxRequestMs: asset.limits.maxRequestMs,
      maxCostMicros: 0, searchRequestCostMicros: 0, registryRequestCostMicros: 0,
      concurrency: 1, retries: 0, redirects: 0, modelTokens: 0 } }
  const legacy = buildPublicResearchPlan({ policy, configuration, runtime, actorUserId, requestKey, mode: 'OFFLINE' })
  const { planHash: _oldHash, ...body } = legacy
  const plan = { ...body, contractVersion: PUBLIC_RESEARCH_PLANNER_V2, fixture: { ...PUBLIC_RESEARCH_COVERAGE_FIXTURE } }
  return { ...plan, planHash: publicResearchHash(plan) }
}
