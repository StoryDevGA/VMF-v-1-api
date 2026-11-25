import { assessPublicResearchSourceAccess, assertPublicResearchCaptureAccess } from './publicResearchSourceAccessContract.js'
import { performance } from 'node:perf_hooks'
import { PUBLIC_RESEARCH_CATEGORY_FIXTURE } from '../constants/publicResearchFixtureBindings.js'
import { verifyCoverageFixtureScope, loadCoverageFixture, buildCoverageFixturePlan } from './publicResearchFixtureService.js'
import { acquirePublicResearchFixturePages, extractPublicResearchPageLinks } from './publicResearchTraversalService.js'
import { acquireWebsiteFixtureEvidence } from './discoveryIntelligenceService.js'
import { sourceEvidenceHash } from './sourceEvidenceContract.js'
import { buildPublicResearchPlan, publicResearchFailure, publicResearchHash, selectPublicResearchWebsites,
  isCoverageFixtureSelector, isCoverageFixturePlan, isCategoryFixturePlan, publicResearchPageCategory, WEBSITE_HASH_RECEIPT_VERSION, NEWS_HASH_RECEIPT_VERSION, GITHUB_HASH_RECEIPT_VERSION, INDUSTRY_HASH_RECEIPT_VERSION } from './publicResearchContract.js'
import { readPublicResearchOperatingPolicy, resolvePublicResearchCredential } from '../config/publicResearchProvider.js'
import { prepareTavilySearchRequest, prepareCompaniesHouseProfileRequest, validatePublicResearchSourceUrl,
  adaptTavilySearchTransportResponse, adaptCompaniesHouseProfileTransportResponse } from './publicResearchResponseContract.js'
import { executeTavilySearchTransport, executeCompaniesHouseProfileTransport } from './publicResearchTransportService.js'
import { acquireWebsiteDiscoveryEvidence } from './discoveryIntelligenceService.js'
import { assertPublicResearchFixtureExecution, buildPublicResearchFixturePolicy, buildResolvedControlledReplay,
  PUBLIC_RESEARCH_FIXTURE, loadPublicResearchFixture, verifyPublicResearchFixtureReadScope,
  assertControlledReplayCurrent, verifyControlledReplayCurrentAuthority } from './controlledReplayAcquisitionService.js'

const selectorFor = configuration => ({ configurationVersion: configuration.configurationVersion,
  configurationHash: configuration.configurationHash, basisStateVersion: configuration.basisStateVersion })
export const resolvePublicResearchExecution = async (args, dependencies = {}) => {
  const { payload, configuration, runtimeInstance, actorUserId, controlledContext, session } = args
  if (!configuration || publicResearchHash(payload.researchConfiguration) !== publicResearchHash(selectorFor(configuration))
    || payload.expectedUpdatedAt !== configuration.basisUpdatedAt
    || payload.acquisitionProfile !== undefined && payload.acquisitionProfile !== configuration.coverage)
    publicResearchFailure('RESEARCH_CONFIGURATION_STALE')
  const mode = payload.publicResearch.mode
  // Retired for new application dispatch; existing receipt validation and replay remain unchanged.
  if (mode === 'OFFLINE' && payload.publicResearch.fixture.fixtureId === PUBLIC_RESEARCH_CATEGORY_FIXTURE.fixtureId)
    publicResearchFailure('PUBLIC_RESEARCH_FIXTURE_RETIRED')
  if (isCoverageFixtureSelector(payload.publicResearch)) {
    const fixture = payload.publicResearch.fixture
    verifyCoverageFixtureScope({ runtimeInstance, actorUserId, fixture })
    const asset = await loadCoverageFixture(fixture)
    if (controlledContext || payload.predecessorRunId
      || JSON.stringify(configuration.settings.sources) !== JSON.stringify([...new Set(asset.pages.map(page => page.category))])
      || configuration.settings.startingUrls.length !== 1
      || configuration.settings.startingUrls[0] !== asset.pages[0].url
      || !Array.isArray(runtimeInstance.framework_state?.evidence_pack?.sourceRegistry)
      || runtimeInstance.framework_state.evidence_pack.sourceRegistry.length
      || !Array.isArray(runtimeInstance.framework_state.evidence_pack.evidenceObjects)
      || runtimeInstance.framework_state.evidence_pack.evidenceObjects.length)
      publicResearchFailure('PUBLIC_RESEARCH_FIXTURE_SETTINGS_UNSUPPORTED')
    const plan = buildCoverageFixturePlan({ asset, configuration, runtimeInstance, actorUserId, requestKey: payload.requestKey })
    if (publicResearchHash(plan.fixture) !== publicResearchHash(payload.publicResearch.fixture)) publicResearchFailure('PUBLIC_RESEARCH_FIXTURE_UNVERIFIED')
    return { plan, asset, configuration, assertCurrent: async runtime => {
      verifyCoverageFixtureScope({ runtimeInstance: runtime, actorUserId, fixture })
      await loadCoverageFixture(fixture)
      if (Date.parse(plan.expiresAt) <= Date.now() || runtime.stateVersion !== plan.binding.basisStateVersion
        || new Date(runtime.updatedAt).toISOString() !== plan.binding.basisUpdatedAt)
        publicResearchFailure('PUBLIC_RESEARCH_POLICY_BINDING_MISMATCH')
    } }
  }
  if (mode === 'LIVE' && configuration.settings.sources.some(key => ['WEBSITE', 'NEWS', 'GITHUB', 'INDUSTRY'].includes(key))
    && ['companyName', 'marketRegion', 'targetOffer'].some(key => !configuration.context?.[key]?.trim()))
    publicResearchFailure('RESEARCH_CONTEXT_INCOMPLETE')
  let policy, asset
  if (mode === 'OFFLINE') {
    const { controlledBindingId: _binding, ...identity } = PUBLIC_RESEARCH_FIXTURE
    if (publicResearchHash(payload.publicResearch.fixture) !== publicResearchHash(identity)) publicResearchFailure('PUBLIC_RESEARCH_FIXTURE_UNVERIFIED')
    asset = await assertPublicResearchFixtureExecution(args)
    policy = buildPublicResearchFixturePolicy({ asset, configuration, runtimeInstance, actorUserId, requestKey: payload.requestKey })
  } else {
    policy = (dependencies.readPolicy || readPublicResearchOperatingPolicy)()
    if (!policy || payload.publicResearch.releaseId !== payload.requestKey) publicResearchFailure('OPERATING_APPROVAL_NOT_RECORDED')
  }
  const plan = buildPublicResearchPlan({ policy, configuration, runtime: runtimeInstance, actorUserId,
    requestKey: payload.requestKey, mode, searchConfigured: Boolean(process.env.TAVILY_API_KEY?.trim()),
    ...(mode === 'OFFLINE' ? { fixture: payload.publicResearch.fixture } : {}) })
  for (const url of [...plan.startingUrls, ...plan.approvedDiscoveryUrls]) validatePublicResearchSourceUrl(url)
  if (mode === 'LIVE' && plan.selectedCategories.some(key => ['WEBSITE', 'NEWS', 'GITHUB', 'INDUSTRY'].includes(key)))
    assertPublicResearchCaptureAccess(plan.sourceAccess, [...plan.startingUrls, ...plan.approvedDiscoveryUrls])
  if (mode === 'LIVE') {
    const { assertNativeOriginalRetentionReady } = await import('./publicResearchOriginalRetentionService.js')
    await assertNativeOriginalRetentionReady(plan)
  }
  if (!plan.selectedCategories.includes('SEARCH') && !plan.selectedCategories.some(key => ['WEBSITE', 'NEWS', 'GITHUB', 'INDUSTRY'].includes(key)) && !plan.registry.applicable)
    publicResearchFailure('UK_REGISTRY_NOT_APPLICABLE')
  return { plan, asset, controlledContext, configuration,
    resolveCredential: dependencies.resolveCredential || resolvePublicResearchCredential,
    send: dependencies.send || ((url, options) => globalThis.fetch(url, options)),
    acquireWebsite: dependencies.acquireWebsite || acquireWebsiteDiscoveryEvidence,
    assertCurrent: async (runtime, currentSession) => {
      if (Date.parse(plan.expiresAt) <= Date.now()) publicResearchFailure('PUBLIC_RESEARCH_POLICY_EXPIRED')
      if (mode === 'OFFLINE') {
        await loadPublicResearchFixture()
        await verifyPublicResearchFixtureReadScope({ runtimeInstance: runtime, actorUserId, session: currentSession })
        assertControlledReplayCurrent(controlledContext, runtime, payload)
        await verifyControlledReplayCurrentAuthority(controlledContext, runtime, currentSession)
      } else {
        const current = (dependencies.readPolicy || readPublicResearchOperatingPolicy)()
        if (!current || publicResearchHash(current) !== plan.policyHash) publicResearchFailure('PUBLIC_RESEARCH_POLICY_CHANGED')
        if (plan.selectedCategories.some(key => ['WEBSITE', 'NEWS', 'GITHUB', 'INDUSTRY'].includes(key))) assertPublicResearchCaptureAccess(assessPublicResearchSourceAccess({
          configuration: { ...configuration, settings: { ...configuration.settings,
            startingUrls: [...new Set([...plan.startingUrls, ...plan.approvedDiscoveryUrls])] } },
          policy: current, scope: { customerId: plan.binding.customerId, tenantId: plan.binding.tenantId }, providerConfigured: true,
          searchConfigured: Boolean(process.env.TAVILY_API_KEY?.trim()), environment: current.environment,
        }), [...plan.startingUrls, ...plan.approvedDiscoveryUrls])
      }
    }, session }
}

const responseReceipt = (response, elapsedMs, bodyReceiptVersion = null) => ({
  ...(bodyReceiptVersion ? { contractVersion: bodyReceiptVersion } : {}), httpStatus: response.observedHttpStatus ?? response.httpStatus ?? null,
  responseText: bodyReceiptVersion ? null : response.responseText ?? null,
  responseTextHash: response.responseText === null || response.responseText === undefined ? null
    : bodyReceiptVersion ? sourceEvidenceHash(response.responseText) : response.responseTextHash || sourceEvidenceHash(response.responseText),
  bytesRead: response.bytesRead || 0, elapsedMs,
  transportOutcome: response.transportOutcome || 'COMPLETE',
  bodyComplete: response.bodyComplete ?? response.transportOutcome === 'COMPLETE' })
const safeReasons = new Set(['PUBLIC_RESEARCH_TRANSPORT_INVALID', 'PUBLIC_RESEARCH_CREDENTIAL_ECHO', 'PUBLIC_RESEARCH_RESPONSE_TOO_LARGE',
  'PUBLIC_RESEARCH_LIMIT_EXCEEDED', 'PUBLIC_RESEARCH_CREDENTIAL_UNAVAILABLE', 'PUBLIC_RESEARCH_AUTHORIZATION_REQUIRED'])
const safeReason = value => safeReasons.has(value) ? value : 'PUBLIC_RESEARCH_OPERATION_FAILED'

// The existing Run owner supplies committed reserve/complete callbacks. This
// worker owns serial IO and limits; it never opens a database transaction.
export const executePublicResearchOperations = async ({ context, execution, reserve, complete, assertActive }) => {
  if (isCategoryFixturePlan(execution.plan)) publicResearchFailure('PUBLIC_RESEARCH_FIXTURE_RETIRED')
  if (isCoverageFixturePlan(execution.plan)) return executeCoverageFixtureOperations({ context, execution, reserve, complete, assertActive })
  const plan = execution.plan, started = performance.now(), captures = new Map()
  const request = { selector: selectorFor(execution.configuration), settings: execution.configuration.settings }
  let discovery = [], stopped = false
  const remaining = () => Math.floor(Math.min(plan.limits.maxElapsedMs - (performance.now() - started),
    Date.parse(plan.expiresAt) - Date.now()))
  context.assertPublicResearchDeadline = () => {
    if (remaining() <= 0) publicResearchFailure('PUBLIC_RESEARCH_LIMIT_EXCEEDED')
  }
  const recordedBytes = () => context.row.publicResearch.operations.reduce((sum, operation) => sum + (operation.receipt?.bytesRead || 0), 0)
  const perform = async ({ category, inputIndex = 0, descriptor, discovery: linkDiscovery, run }) => {
    if (stopped) return null
    await assertActive()
    const time = remaining(), bytes = plan.limits.maxTotalBytes - recordedBytes()
    if (time <= 0 || bytes <= 0) { stopped = true; publicResearchFailure('PUBLIC_RESEARCH_LIMIT_EXCEEDED') }
    const operationName = category === 'SEARCH' ? 'TAVILY_SEARCH' : 'COMPANIES_HOUSE_PROFILE'
    const options = { mode: plan.mode, send: execution.send }
    if (plan.mode === 'LIVE' && !['WEBSITE', 'NEWS', 'GITHUB', 'INDUSTRY'].includes(category)) Object.assign(options, {
      credential: execution.resolveCredential(operationName), authorization: { operation: operationName,
        approvalRef: plan.approvalRef, releaseRef: plan.releaseId, credentialOwner: plan.credentialOwner,
        spendOwner: plan.spendOwner, expiresAt: plan.expiresAt } })
    const operation = await reserve({ category, inputIndex, requestDescriptor: descriptor,
      ...(linkDiscovery ? { discovery: linkDiscovery } : {}) })
    if (plan.sourceAccess) {
      try { await assertActive() }
      catch (error) {
        await complete(operation.ordinal, { outcome: 'FAILED', failureReason: 'PUBLIC_RESEARCH_NOT_ATTEMPTED', receipt: null })
        throw error
      }
    }
    const dispatchTime = remaining(), dispatchBytes = plan.limits.maxTotalBytes - recordedBytes()
    if (dispatchTime <= 0 || dispatchBytes <= 0) {
      stopped = true
      const reason = Date.parse(plan.expiresAt) <= Date.now() ? 'PUBLIC_RESEARCH_POLICY_EXPIRED' : 'PUBLIC_RESEARCH_LIMIT_EXCEEDED'
      await complete(operation.ordinal, { outcome: 'FAILED', failureReason: reason, receipt: null })
      publicResearchFailure(reason)
    }
    options.limits = { maxResponseBytes: Math.min(plan.limits.maxJsonBytes, dispatchBytes),
      timeoutMs: Math.min(plan.mode === 'OFFLINE' ? 1000 : 60000, plan.limits.maxRequestMs, dispatchTime) }
    const begin = performance.now()
    const bodyReceiptVersion = plan.mode !== 'LIVE' ? null : category === 'INDUSTRY' ? INDUSTRY_HASH_RECEIPT_VERSION : category === 'GITHUB' ? GITHUB_HASH_RECEIPT_VERSION : category === 'NEWS' ? NEWS_HASH_RECEIPT_VERSION
      : category === 'WEBSITE' ? WEBSITE_HASH_RECEIPT_VERSION : null
    let result, receipt, mapping, capture, outcome, failureReason
    try {
      result = await run(options, { maxResponseBytes: Math.min(plan.limits.maxPageBytes, dispatchBytes),
        timeoutMs: Math.min(6000, plan.limits.maxRequestMs, dispatchTime) })
      const elapsed = Math.max(0, Math.ceil(performance.now() - begin))
      receipt = responseReceipt(result.transport || result, elapsed, bodyReceiptVersion)
      if (result.linkScan) receipt.linkScan = result.linkScan
      mapping = result.mapping
      capture = result.capture
      outcome = result.outcome
      failureReason = result.failureReason
      if (recordedBytes() + receipt.bytesRead > plan.limits.maxTotalBytes || remaining() <= 0) {
        outcome = 'PARTIAL'; failureReason = 'PUBLIC_RESEARCH_LIMIT_EXCEEDED'
      }
    } catch (error) {
      receipt = error?.transportReceipt ? responseReceipt(error.transportReceipt, Math.max(0, Math.ceil(performance.now() - begin)), bodyReceiptVersion) : null
      failureReason = safeReason(error?.details?.reason)
      outcome = receipt?.transportOutcome === 'LIMIT_EXCEEDED' ? 'FAILED' : 'UNKNOWN'
    }
    await complete(operation.ordinal, { outcome, ...(failureReason ? { failureReason } : {}), receipt,
      ...(mapping ? { mapping } : {}), ...(capture ? { capture } : {}) })
    if (!['SUCCEEDED', 'EMPTY'].includes(outcome)) stopped = true
    return result
  }
  if (plan.selectedCategories.includes('SEARCH')) {
    const searchRequest = { ...request, approvedHostname: plan.hostname, approvedTerms: plan.approvedTerms }
    const prepared = prepareTavilySearchRequest(searchRequest)
    await perform({ category: 'SEARCH', descriptor: { method: 'POST', url: prepared.descriptor.url, body: prepared.body }, run: async options => {
      const transport = await executeTavilySearchTransport(searchRequest, { ...options,
        ...(plan.mode === 'OFFLINE' ? { send: async () => new Response(JSON.stringify(execution.asset.search)) } : {}) })
      let mapping
      try { mapping = adaptTavilySearchTransportResponse({ request: searchRequest, transport, searchResultScope: plan.searchResultScope }) }
      catch { return { transport, outcome: 'FAILED', failureReason: 'PUBLIC_RESEARCH_RESPONSE_INVALID' } }
      discovery = mapping.items
      return { transport, mapping, outcome: mapping.status === 'SUCCESS' ? 'SUCCEEDED' : mapping.status === 'EMPTY' ? 'EMPTY'
        : transport.transportOutcome === 'TIMEOUT' ? 'UNKNOWN' : mapping.status === 'PARTIAL' ? 'PARTIAL' : 'FAILED',
      ...(!['SUCCESS', 'EMPTY'].includes(mapping.status) ? { failureReason: mapping.status === 'RATE_LIMITED' ? 'PUBLIC_RESEARCH_RATE_LIMITED' : 'PUBLIC_RESEARCH_SEARCH_UNAVAILABLE' } : {}) }
    } })
  }
  const selected = selectPublicResearchWebsites(plan, discovery)
  const pages = selected.urls.map(url => ({ url }))
  if (!stopped) for (let index = 0; index < pages.length; index++) {
    const { url, discovery: linkDiscovery } = pages[index]
    validatePublicResearchSourceUrl(url)
    if (plan.mode === 'LIVE') assertPublicResearchCaptureAccess(plan.sourceAccess, [url])
    const category = publicResearchPageCategory(plan, url)
    const pageResult = await perform({ category, inputIndex: index, descriptor: { method: 'GET', url }, discovery: linkDiscovery, run: async (_options, limits) => {
      const at = new Date().toISOString()
      let material, transport
      if (plan.mode === 'OFFLINE') {
        material = buildResolvedControlledReplay({ context: execution.controlledContext, acquisitionProfile: execution.configuration.coverage,
          runId: context.runId, attemptId: context.executionAttemptId, capturedAt: at })
        const html = execution.controlledContext.html
        transport = { httpStatus: null, transportOutcome: 'COMPLETE', bodyComplete: true, responseText: html,
          responseTextHash: sourceEvidenceHash(html), bytesRead: Buffer.byteLength(html) }
        if (transport.bytesRead > limits.maxResponseBytes) publicResearchFailure('PUBLIC_RESEARCH_LIMIT_EXCEEDED')
      } else {
        const acquired = await execution.acquireWebsite({ websiteUrl: url, acquiredAt: at, acquisitionProfile: execution.configuration.coverage,
          recordSourceCapture: true, retainOriginalBytes: true, researchTransport: limits,
          ...(category === 'NEWS' ? { nativeNewsCapture: true } : {}),
          ...(category === 'GITHUB' ? { nativeGithubCapture: plan.githubCapture } : {}),
          ...(category === 'INDUSTRY' ? { nativeIndustryCapture: plan.industryCapture } : {}),
          acquisitionIdentity: { runId: context.runId, attemptId: context.executionAttemptId, inputIndex: index } })
        transport = acquired.transportReceipt
        // Keep the acquired object identity used by the existing retained-byte owner.
        material = acquired
      }
      captures.set(url, material)
      let linkScan, linkedUrls
      if (plan.websiteTraversal && index === 0) {
        const scanned = extractPublicResearchPageLinks(transport.responseText, plan.websiteTraversal.maxLinks)
        const approved = new Set()
        if (!scanned.base) for (const href of scanned.hrefs) {
          try {
            const candidate = new URL(href, url)
            candidate.hash = ''
            if (candidate.origin === new URL(url).origin && plan.approvedDiscoveryUrls.includes(candidate.href)) approved.add(candidate.href)
          } catch { /* Malformed or unapproved anchors do not authorise another request. */ }
        }
        linkedUrls = [...approved].slice(0, plan.limits.maxPages - 1)
        linkScan = { observedAnchorCount: scanned.hrefs.length, truncated: scanned.truncated, baseUnsupported: scanned.base,
          approvedLinkCount: approved.size, pageLimitReached: approved.size > linkedUrls.length }
      }
      return { transport, ...(linkScan ? { linkScan, linkedUrls } : {}), outcome: selected.limitReached && index === selected.urls.length - 1 ? 'PARTIAL' : 'SUCCEEDED',
        ...(selected.limitReached && index === selected.urls.length - 1 ? { failureReason: 'PUBLIC_RESEARCH_PAGE_LIMIT_REACHED' } : {}),
        capture: { sourceId: material.source.sourceId, contentHash: material.source.sourceCapture.originalContentHash,
          evidenceObjectCount: material.evidenceObjects.length,
          ...(['NEWS', 'GITHUB', 'INDUSTRY'].includes(category) ? { provenanceHash: publicResearchHash(material.source.publicResearchProvenance) } : {}) } }
    } })
    if (stopped) break
    if (pageResult?.linkedUrls) for (const child of pageResult.linkedUrls) pages.push({ url: child, discovery: {
      method: 'HTML_ANCHOR', parentOrdinal: 0, parentContentHash: pageResult.capture.contentHash, depth: 1 } })
  }
  if (!stopped && plan.registry.applicable) {
    const { descriptor } = prepareCompaniesHouseProfileRequest(request)
    await perform({ category: 'REGISTRY', descriptor: { method: 'GET', url: descriptor.url }, run: async options => {
      const transport = await executeCompaniesHouseProfileTransport(request, { ...options,
        ...(plan.mode === 'OFFLINE' ? { send: async () => new Response(JSON.stringify(execution.asset.registry)) } : {}) })
      let mapping
      try { mapping = adaptCompaniesHouseProfileTransportResponse({ request, transport }) }
      catch { return { transport, outcome: 'FAILED', failureReason: 'PUBLIC_RESEARCH_RESPONSE_INVALID' } }
      return { transport, mapping, outcome: mapping.status === 'SUCCESS' ? 'SUCCEEDED' : mapping.status === 'EMPTY' ? 'EMPTY'
        : transport.transportOutcome === 'TIMEOUT' ? 'UNKNOWN' : mapping.status === 'PARTIAL' ? 'PARTIAL' : 'FAILED',
      ...(!['SUCCESS', 'EMPTY'].includes(mapping.status) ? { failureReason: 'PUBLIC_RESEARCH_REGISTRY_UNAVAILABLE' } : {}) }
    } })
  }
  await assertActive()
  if (remaining() <= 0) publicResearchFailure('PUBLIC_RESEARCH_LIMIT_EXCEEDED')
  context.publicResearchCaptures = captures
  context.publicResearchExecutionElapsedMs = Math.max(0, Math.ceil(performance.now() - started))
  context.publicResearchMaySave = captures.size > 0 && (!stopped || plan.partialSave === 'PRESERVE_PENDING')
  return { captures, stopped }
}

const executeCoverageFixtureOperations = async ({ context, execution, reserve, complete, assertActive }) => {
  const { asset, plan } = execution, started = performance.now()
  let operationStarted = started
  const remaining = () => Math.floor(Math.min(plan.limits.maxElapsedMs - (performance.now() - started), Date.parse(plan.expiresAt) - Date.now()))
  context.assertPublicResearchDeadline = () => { if (remaining() <= 0) publicResearchFailure('PUBLIC_RESEARCH_LIMIT_EXCEEDED') }
  // Preserve the earlier v2 website worker; v3 execution is retired above.
  const lifecycle = {
      reserve: async page => {
        operationStarted = performance.now()
        await assertActive()
        context.assertPublicResearchDeadline()
        const expected = asset.pages[page.ordinal]
        if (!expected || expected.url !== page.url) publicResearchFailure('PUBLIC_RESEARCH_TARGET_UNAPPROVED')
        await reserve({ category: expected.category, inputIndex: page.ordinal, requestDescriptor: { method: 'GET', url: page.url } })
        try { await assertActive(); context.assertPublicResearchDeadline() }
        catch (error) {
          await complete(page.ordinal, { outcome: 'FAILED', failureReason: 'PUBLIC_RESEARCH_NOT_ATTEMPTED', receipt: null })
          throw error
        }
      },
      capture: async options => {
        context.assertPublicResearchDeadline()
        const page = asset.pages.find(page => page.url === options.websiteUrl)
        if (!page) publicResearchFailure('PUBLIC_RESEARCH_TARGET_UNAPPROVED')
        const material = await acquireWebsiteFixtureEvidence({ ...options, html: page.html, researchSource: page.researchSource })
        return material
      },
      complete: async (page, material, transport) => {
        await complete(page.ordinal, { outcome: material ? 'SUCCEEDED' : 'FAILED',
          ...(!material ? { failureReason: page.reason === 'NOT_ATTEMPTED' ? 'PUBLIC_RESEARCH_NOT_ATTEMPTED' : 'PUBLIC_RESEARCH_OPERATION_FAILED' } : {}),
          receipt: material || transport ? responseReceipt(material?.transportReceipt || transport, Math.max(0, Math.ceil(performance.now() - operationStarted))) : null,
          ...(material ? { capture: { sourceId: material.source.sourceId, contentHash: material.source.contentHash,
            evidenceObjectCount: material.evidenceObjects.length } } : {}) })
      },
  }
  const websitePages = asset.pages.filter(page => page.category === 'WEBSITE')
  const traversal = await acquirePublicResearchFixturePages({ mode: 'PROVIDER_FREE_FIXTURE', startingUrl: websitePages[0].url,
    approvedUrls: websitePages.map(page => page.url), researchSource: websitePages[0].researchSource,
    acquisitionProfile: execution.configuration.coverage,
    acquisitionIdentity: { runId: context.runId, attemptId: context.executionAttemptId, inputIndex: 0 },
    limits: { ...asset.limits, maxPages: websitePages.length, maxElapsedMs: Math.min(asset.limits.maxElapsedMs, Math.max(1, remaining())) }, lifecycle })
  const materials = [...traversal.materials]
  const stopped = traversal.outcome !== 'COMPLETE'
  await assertActive()
  context.publicResearchCaptures = new Map(materials.map(material => [material.source.url, material]))
  context.publicResearchExecutionElapsedMs = Math.max(0, Math.ceil(performance.now() - started))
  context.publicResearchMaySave = materials.length > 0 && (!stopped || plan.partialSave === 'PRESERVE_PENDING')
  return { captures: context.publicResearchCaptures, stopped }
}
