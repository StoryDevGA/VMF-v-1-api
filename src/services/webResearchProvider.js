import { createHash } from 'node:crypto'
import { z } from 'zod'
import { normalizeDiscoveryWebsiteUrl } from './publicWebsiteUrl.js'

export const WEB_RESEARCH_VERSION = 'web-research.v1'
export const WEB_RESEARCH_CATEGORIES = ['WEBSITE', 'SEARCH', 'NEWS', 'GITHUB', 'INDUSTRY']
export const webResearchError = (reason, metadata = {}, status = 502) => Object.assign(
  new Error('Public Research could not complete this request.'),
  { code: `WEB_RESEARCH_${reason}`, status, details: { reason, ...metadata } },
)
export const researchHash = value => createHash('sha256').update(value).digest('hex')
export const publicResearchUrl = value => {
  if (typeof value !== 'string' || value.length > 2000) return null
  try {
    const url = new URL(normalizeDiscoveryWebsiteUrl(value, { requireHttps: true }))
    if (url.protocol !== 'https:' || url.username || url.password || url.port || !url.hostname.includes('.')) return null
    url.hash = ''
    return url.href
  } catch { return null }
}
const text = max => z.string().trim().min(1).max(max)
export const webResearchInputSchema = z.object({
  companyName: text(200), websiteUrl: text(2000).refine(value => Boolean(publicResearchUrl(value))),
  productService: text(500), marketRegion: text(500), researchBrief: text(12000),
  categories: z.array(z.enum(WEB_RESEARCH_CATEGORIES)).min(1).max(WEB_RESEARCH_CATEGORIES.length)
    .refine(values => new Set(values).size === values.length),
}).strict()

/** WebResearchProvider: research(input, { signal }) -> discovery-only result.
 * Original retrieval, evidence publication and review belong to their existing owners.
 */
export const validateWebResearchInput = input => {
  const parsed = webResearchInputSchema.safeParse(input)
  if (!parsed.success) throw webResearchError('INPUT_INVALID', {}, 422)
  return { ...parsed.data, websiteUrl: publicResearchUrl(parsed.data.websiteUrl), categories: [...parsed.data.categories].sort() }
}

export const webResearchBinding = runtime => Object.fromEntries([
  'runtimeInstanceKey', 'runtimeType', 'frameworkKey', 'packageId', 'packageKey', 'packageVersion',
  'workspaceId', 'dependencyLockId', 'activationId', 'deploymentId', 'uiContractDisplayKey',
].map(key => [key, runtime[key] == null ? null : String(runtime[key])]).concat([
  ['runtimeInstanceId', String(runtime.id || runtime._id)], ['customerId', String(runtime.customerId)],
  ['tenantId', String(runtime.tenantId)], ['revision', JSON.parse(JSON.stringify(runtime.revision || {}))],
]))
