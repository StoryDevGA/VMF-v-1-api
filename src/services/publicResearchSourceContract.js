import { z } from 'zod'

export const PUBLIC_RESEARCH_SOURCE_VERSION = 'public-research-source.v1'
const text = max => z.string().trim().min(1).max(max)
const hash = z.string().regex(/^sha256:[a-f0-9]{64}$/)
const date = z.string().datetime({ precision: 3 })
const url = z.string().max(2000).url().refine(value => {
  try {
    const parsed = new URL(value)
    return parsed.protocol === 'https:' && !parsed.username && !parsed.password && !parsed.hash
      && (!parsed.port || parsed.port === '443')
  } catch { return false }
})
export const researchSourceInputSchema = z.object({
  mode: z.literal('PROVIDER_FREE_FIXTURE'),
  provider: z.literal('SELF_AUTHORED_FIXTURE'),
  fixtureId: text(160),
  category: z.enum(['WEBSITE', 'GITHUB', 'NEWS']),
  publisher: text(255),
  publishedAt: date.nullable(),
  permittedInterpretation: text(2000),
  prohibitedInterpretation: text(2000),
  limitations: text(2000),
}).strict()
const schema = researchSourceInputSchema.extend({
  contractVersion: z.literal(PUBLIC_RESEARCH_SOURCE_VERSION),
  sourceId: text(240), originalContentHash: hash,
  requestedUrl: url, finalUrl: url, retrievedAt: date,
  currentness: z.literal('SYNTHETIC_FIXTURE_NOT_LIVE_CURRENTNESS'),
}).strict()
const fail = () => { throw Object.assign(new Error('Recorded public-source provenance is invalid.'), {
  code: 'PUBLIC_RESEARCH_SOURCE_INVALID', status: 409,
}) }
export const validatePublicResearchSource = (value, source) => {
  const parsed = schema.safeParse(value)
  if (!parsed.success) fail()
  const result = parsed.data, capture = source?.sourceCapture
  const locator = source?.sourceRef ?? source?.url
  if (!source || result.sourceId !== source.sourceId || source.sourceType !== 'WEBSITE'
    || result.originalContentHash !== source.contentHash
    || result.originalContentHash !== capture?.originalContentHash
    || result.retrievedAt !== capture?.capturedAt || result.requestedUrl !== locator
    || result.finalUrl !== result.requestedUrl
    || source.finalUrl !== undefined && result.finalUrl !== source.finalUrl) fail()
  return result
}
export const projectPublicResearchSource = source => Object.hasOwn(source, 'publicResearchProvenance')
  ? { publicResearchProvenance: validatePublicResearchSource(source.publicResearchProvenance, source) } : {}
export const buildPublicResearchSource = (source, input) => {
  const parsed = researchSourceInputSchema.safeParse(input)
  if (!parsed.success) fail()
  return validatePublicResearchSource({ ...parsed.data, contractVersion: PUBLIC_RESEARCH_SOURCE_VERSION,
    sourceId: source.sourceId, originalContentHash: source.contentHash,
    requestedUrl: source.sourceRef ?? source.url, finalUrl: source.finalUrl ?? source.sourceRef ?? source.url,
    retrievedAt: source.sourceCapture?.capturedAt, currentness: 'SYNTHETIC_FIXTURE_NOT_LIVE_CURRENTNESS',
  }, source)
}

export const assertPublicResearchSourcePairs = (sources, registry) => {
  for (const [left, right] of [[sources, registry], [registry, sources]]) {
    for (const source of left) {
      if (!Object.hasOwn(source, 'publicResearchProvenance')) continue
      const value = projectPublicResearchSource(source)
      const matches = right.filter(row => row.sourceId === source.sourceId)
      if (matches.length !== 1
        || JSON.stringify(value) !== JSON.stringify(projectPublicResearchSource(matches[0]))) fail()
    }
  }
}

