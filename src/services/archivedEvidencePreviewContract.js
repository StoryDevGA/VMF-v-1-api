import { createHash } from 'node:crypto'
import env from '../config/env.js'
import KnowledgePackVersion from '../models/KnowledgePackVersion.js'
import { generateChecksum } from './governanceAudit/checksumService.js'

const manifest = {
  "contractVersion": "1.0.2",
  "packageKey": "ss060-am02-customer-website-story",
  "packageVersion": "1.0.0",
  "customerId": "6a6c75f2cace7a21bd41ef98",
  "tenantId": "6a6c76e3cace7a21bd41eff9",
  "environment": "DEV_TEST",
  "visibility": "INTERNAL_ONLY",
  "isDefault": false,
  "workspaceId": null,
  "runtimeInstanceId": null,
  "owner": "Engineering",
  "handoff": {
    "key": "website_analysis_outcome_handoff_v1",
    "source": "Website Analysis",
    "payloadPath": "framework_state.website_analysis.report_brief.outcome_studio_request_payload",
    "destination": "Outcome Studio",
    "output": "Customer Website Story"
  },
  "packVersions": {
    "OT-025": {
      "versionId": "kpv-output-type-definition-customer-website-story-1-0-3-global",
      "version": "1.0.3",
      "contentHash": "sha256:82ee5f7335c618c8bda662429fa98d4b0b4fa75aba71c12fe982d35bff70da1c"
    },
    "OSC-026": {
      "versionId": "kpv-output-schema-customer-website-story-schema-1-0-3-global",
      "version": "1.0.3",
      "contentHash": "sha256:755a1191d4c96a315bde499c7eb7e0e3fc752f58288f7d0640cf6c478017255c"
    },
    "STY-005": {
      "versionId": "kpv-style-research-and-evidence-style-1-0-0-global",
      "version": "1.0.0",
      "contentHash": "sha256:16d9c7801fd3780f3717e99900ef1451d43135235a7ed4f60fd3945a89edd4ed"
    }
  },
  "archiveRequirements": {
    "review": {
      "receiptId": "725fabbb-e3b9-4f23-b4fd-d729a15d6701",
      "origin": "REVIEW",
      "currency": "STALE"
    },
    "freeze": {
      "receiptId": "e14d0c1e-0eb1-40d6-b29a-7ebc6ce771ca",
      "origin": "SS057_FREEZE",
      "membershipAssignment": "UNASSIGNED"
    },
    "handback": {
      "receiptId": "b6e738e8-43a8-454b-966c-06e7f436e17a",
      "origin": "SS057_HANDBACK",
      "route": "ESCALATE"
    }
  },
  "savePolicy": {
    "providerCallsAllowed": false,
    "unexecutedProviderStageStatus": "NOT_RUN",
    "stageReason": "PROVIDER_FREE_DETERMINISTIC_COMPOSITION",
    "draftStatus": "PENDING_HUMAN_REVIEW",
    "truthCertificationStatus": "NOT_CERTIFIED",
    "approvalAllowed": false,
    "finalisationAllowed": false,
    "publicationAllowed": false
  }
}

export const AM02_PACKAGE_KEY = manifest.packageKey
export const AM02_PREVIEW_RUNTIME_CONTRACT = 'am02-preview-runtime.v1'
const workspaceReservationPrefix = 'ss060-am02-'
const previewDatabaseHostHash = '2737439b57e4f8276959c1cee6fdc4ad09a3eea489a77d4115125f44f3329922'

export const matchesArchivedEvidencePreviewDatabase = (databaseName, uri = env.mongoUri) => {
  if (databaseName !== 'test') return false
  try {
    const host = new URL(uri).hostname
    return createHash('sha256').update(host).digest('hex') === previewDatabaseHostHash
  } catch {
    return false
  }
}

export const readAM02PreviewPackInputs = async ({ manifest: persisted, runtime, archive, resolve, audienceKey }) => {
  if (runtime?.status !== 'DRAFT' || runtime.executionStatus !== 'BLOCKED' || !runtime.runtimeId
    || !['review', 'freeze', 'handback'].every(origin =>
      archive?.[origin]?.status === 'VERIFIED_ARCHIVED_PROVENANCE')) return { status: 'BLOCKED' }

  try {
    const resolvePacks = resolve ?? (await import('./outcomeKnowledgePackRegistryService.js')).resolveOutcomeStudioKnowledgePacks
    const result = await resolvePacks({
      frameworkKey: 'VMF', packageKey: persisted.packageKey, packageVersion: persisted.packageVersion,
      customerId: persisted.customerId, tenantId: persisted.tenantId, runtimeInstanceId: runtime.runtimeId,
      workspaceType: 'OUTCOME', requestedOutputTypeKey: 'customer-website-story',
      requestedStyleKey: 'research-and-evidence-style',
      ...(audienceKey ? { audienceKeys: [audienceKey] } : {}),
    })
    const packageScope = `PACKAGE:VMF:${persisted.packageKey.toUpperCase()}:${persisted.packageVersion}`
    const expected = [
      ['OT-025', 'OUTPUT_TYPE', packageScope],
      ['OSC-026', 'OUTPUT_SCHEMA', packageScope],
      ['STY-005', 'STYLE', 'GLOBAL'],
    ]
    const selected = expected.map(([asset, layer, scopeKey]) => {
      const rows = result.selectedByLayer?.[layer]
      const pin = persisted.packVersions?.[asset]
      const row = rows?.[0]
      if (rows?.length !== 1 || !pin || row.knowledgeAssetId !== asset || row.versionId !== pin.versionId
        || row.contentHash !== pin.contentHash || row.semanticVersion !== pin.version
        || row.scopeKey !== scopeKey || row.status !== 'ACTIVE' || !row.activationId) return null
      return { asset, ...pin, scopeKey, activationId: row.activationId }
    })
    const [ambiguity] = result.ambiguousCandidates ?? []
    const arlOnly = result.status === 'AMBIGUOUS' && result.ambiguousCandidates?.length === 1
      && ambiguity.requiredBy === 'MANDATORY_SAFEGUARD_POLICY' && ambiguity.selector?.packType === 'ARL'
      && ambiguity.candidates?.length > 1
      && ambiguity.candidates.every(pack => pack.packType === 'ARL' && pack.status === 'ACTIVE')
    // The registry lists deliberately non-runtime system assets among its blocked rows.
    const runtimeBlockers = result.blockedPacks?.filter(pack => pack.blockedReason !== 'SYSTEM_ONLY_PACK')
    const audience = result.selectedByLayer?.AUDIENCE
    if (selected.includes(null) || !arlOnly || result.missingDependencies?.length !== 0
      || (audienceKey && (audience?.length !== 1 || audience[0].capabilityKey !== audienceKey
        || audience[0].status !== 'ACTIVE' || !audience[0].activationId))
      || result.relationshipFailures?.length !== 0 || runtimeBlockers?.length !== 0
      || result.dependencyGraph?.cycles?.length !== 0 || result.dependencyGraph?.depthOverflows?.length !== 0) {
      return {
        status: 'BLOCKED', ordinaryResolutionStatus: result.status,
        blockedPackKeys: runtimeBlockers?.map(pack => pack.packKey) ?? [],
      }
    }
    return {
      status: 'PREVIEW_PACK_INPUTS_VERIFIED', ordinaryResolutionStatus: result.status, selected,
      ...(audienceKey ? { audience: audience[0] } : {}),
      arl: { status: persisted.savePolicy.unexecutedProviderStageStatus, reason: persisted.savePolicy.stageReason },
    }
  } catch {
    return { status: 'UNVERIFIABLE' }
  }
}

export const isAM02WorkspaceReservation = value =>
  typeof value === 'string'
  && value.startsWith(workspaceReservationPrefix)
  && /^[a-f0-9]{24}$/.test(value.slice(workspaceReservationPrefix.length))

export const hashAM02PreviewRuntime = runtime =>
  'sha256:' + generateChecksum({
    contractVersion: AM02_PREVIEW_RUNTIME_CONTRACT,
    runtimeId: String(runtime._id),
    runtimeKey: runtime.runtimeInstanceKey,
    packageId: String(runtime.packageId),
    packageKey: runtime.packageKey,
    packageVersion: runtime.packageVersion,
    customerId: String(runtime.customerId),
    tenantId: String(runtime.tenantId),
    workspaceId: runtime.workspaceId,
    stateVersion: runtime.stateVersion,
    revision: runtime.revision?.revisionNumber,
    manifestHash: runtime.am02PreviewBinding?.manifestHash,
  })

export const matchesAM02PreviewRuntimeScope = runtime =>
  runtime.packageKey === AM02_PACKAGE_KEY
  && runtime.packageVersion === manifest.packageVersion
  && runtime.frameworkKey === 'VMF'
  && String(runtime.customerId) === manifest.customerId
  && String(runtime.tenantId) === manifest.tenantId
  && isAM02WorkspaceReservation(runtime.workspaceId)
  && runtime.workspaceId === `${workspaceReservationPrefix}${runtime.packageId}`

export const isAM02RegistrationAllowed = (payload) =>
  ['development', 'test'].includes(process.env.APP_ENV?.trim().toLowerCase())
  && ['development', 'test'].includes(env.appEnv)
  && !env.isAppProduction
  && payload.frameworkKey === 'VMF'
  && payload.version === manifest.packageVersion
  && payload.status === 'DRAFT'
  && payload.visibility === manifest.visibility
  && payload.assignedCustomerIds.length === 0

export const buildAM02Registration = async (session, packageId) => {
  const id = String(packageId ?? '')
  if (!/^[a-f0-9]{24}$/.test(id)) {
    throw new TypeError('AM02 registration requires the allocated package ObjectId.')
  }
  const pins = Object.entries(manifest.packVersions)
  const rows = await KnowledgePackVersion.find({
    versionId: { $in: pins.map(([, pin]) => pin.versionId) },
  }).session(session).lean()

  for (const [assetId, pin] of pins) {
    const row = rows.find(({ versionId }) => versionId === pin.versionId)
    if (row?.knowledgeAssetId !== assetId || row.semanticVersion !== pin.version
      || row.contentHash !== pin.contentHash || row.scopeKey !== 'GLOBAL'
      || row.status !== (assetId === 'STY-005' ? 'ACTIVE' : 'VALIDATED')) {
      throw Object.assign(new Error('An AM02 Knowledge Pack pin failed registry verification.'), {
        status: 422,
        code: 'VALIDATION_FAILED',
        details: { knowledgeAssetId: assetId, versionId: pin.versionId },
      })
    }
  }
  const registrationManifest = {
    ...structuredClone(manifest),
    workspaceReservationKey: `${workspaceReservationPrefix}${id}`,
  }
  return { manifest: registrationManifest, manifestHash: 'sha256:' + generateChecksum(registrationManifest) }
}
