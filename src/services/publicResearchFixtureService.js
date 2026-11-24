import { readFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { z } from 'zod'
import env from '../config/env.js'
import { PUBLIC_RESEARCH_COVERAGE_BINDINGS, PUBLIC_RESEARCH_COVERAGE_FIXTURE,
  PUBLIC_RESEARCH_CATEGORY_BINDINGS, PUBLIC_RESEARCH_CATEGORY_FIXTURE } from '../constants/publicResearchFixtureBindings.js'
import { publicResearchFailure, buildPublicResearchPlan, publicResearchHash, PUBLIC_RESEARCH_PLANNER_V2 } from './publicResearchContract.js'

const id = z.string().regex(/^[a-f0-9]{24}$/)
const registration = z.object({ scope: z.object({ customerId: id, tenantId: id, runtimeInstanceId: id }).strict(),
  revisionId: z.string().min(1).max(160), actorUserId: id,
  manifestHash: z.string().regex(/^[a-f0-9]{64}$/) }).strict()
const definitions = [
  { identity: PUBLIC_RESEARCH_COVERAGE_FIXTURE, bindings: PUBLIC_RESEARCH_COVERAGE_BINDINGS,
    file: new URL('../runtime-contracts/controlled-replay/public-research-coverage.v2.json', import.meta.url) },
  { identity: PUBLIC_RESEARCH_CATEGORY_FIXTURE, bindings: PUBLIC_RESEARCH_CATEGORY_BINDINGS,
    file: new URL('../runtime-contracts/controlled-replay/public-research-coverage.v3.json', import.meta.url) },
]
const definitionFor = identity => {
  const found = definitions.find(definition => identity && Object.keys(identity).length === 3
    && Object.entries(definition.identity).every(([key, value]) => identity[key] === value))
  if (!found) publicResearchFailure('PUBLIC_RESEARCH_FIXTURE_UNVERIFIED')
  return found
}

export const verifyCoverageFixtureScope = ({ runtimeInstance: runtime, actorUserId, fixture = PUBLIC_RESEARCH_COVERAGE_FIXTURE }) => {
  if (env.nodeEnv === 'production' || !['development', 'test'].includes(env.appEnv))
    publicResearchFailure('PUBLIC_RESEARCH_FIXTURE_SCOPE_UNVERIFIED')
  const definition = definitionFor(fixture)
  const matches = definition.bindings.filter(value => {
    const parsed = registration.safeParse(value)
    return parsed.success && value.manifestHash === definition.identity.fixtureFileSha256 && value.actorUserId === String(actorUserId)
      && value.revisionId === runtime?.runtimeInstanceKey
      && Object.entries(value.scope).every(([key, id]) => id === String(key === 'runtimeInstanceId' ? runtime?._id || runtime?.id : runtime?.[key]))
  })
  if (matches.length !== 1) publicResearchFailure('PUBLIC_RESEARCH_FIXTURE_SCOPE_UNVERIFIED')
}

export const loadCoverageFixture = async (identity = PUBLIC_RESEARCH_COVERAGE_FIXTURE) => {
  const definition = definitionFor(identity)
  try {
    const bytes = await readFile(definition.file)
    if (createHash('sha256').update(bytes).digest('hex') !== definition.identity.fixtureFileSha256) throw new Error()
    return JSON.parse(bytes.toString('utf8'))
  } catch { publicResearchFailure('PUBLIC_RESEARCH_FIXTURE_UNVERIFIED') }
}

export const buildCoverageFixturePlan = ({ asset, configuration, runtimeInstance: runtime, actorUserId, requestKey }) => {
  if (asset.fixtureVersion === 3) publicResearchFailure('PUBLIC_RESEARCH_FIXTURE_RETIRED')
  const definition = definitions.find(definition => definition.identity.fixtureId === asset.fixtureId && definition.identity.fixtureVersion === asset.fixtureVersion)
  if (!definition) publicResearchFailure('PUBLIC_RESEARCH_FIXTURE_UNVERIFIED')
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
    references: [{ url: asset.pages[0].url, version: 'SELF_AUTHORED_FIXTURE', sha256: `sha256:${definition.identity.fixtureFileSha256}` }],
    approvedStartingUrls: [asset.pages[0].url], approvedDiscoveryUrls: [asset.pages[1].url], approvedTerms: [],
    partialSave: 'PRESERVE_PENDING', limits: { maxSearchRequests: 0, maxRegistryRequests: 0, maxPages: asset.limits.maxPages,
      maxPageBytes: asset.limits.maxPageBytes, maxJsonBytes: 16384, maxTotalBytes: asset.limits.maxTotalBytes,
      maxElapsedMs: asset.limits.maxElapsedMs, maxRequestMs: asset.limits.maxRequestMs,
      maxCostMicros: 0, searchRequestCostMicros: 0, registryRequestCostMicros: 0,
      concurrency: 1, retries: 0, redirects: 0, modelTokens: 0 } }
  const legacy = buildPublicResearchPlan({ policy, configuration, runtime, actorUserId, requestKey, mode: 'OFFLINE' })
  const { planHash: _oldHash, ...body } = legacy
  const plan = { ...body, contractVersion: PUBLIC_RESEARCH_PLANNER_V2, fixture: { ...PUBLIC_RESEARCH_COVERAGE_FIXTURE } }
  return { ...plan, planHash: publicResearchHash(plan) }
}
