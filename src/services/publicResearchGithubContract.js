import { z } from 'zod'

export const GITHUB_CAPTURE_VERSION = 'public-research-github-capture.v1'
export const GITHUB_API_VERSION = '2026-03-10'
export const githubCaptureSchema = z.object({
  contractVersion: z.literal(GITHUB_CAPTURE_VERSION),
  owner: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9-]{0,38}$/),
  repository: z.string().regex(/^[A-Za-z0-9_.-]{1,100}$/).refine(value => !['.', '..'].includes(value)),
  path: z.literal('README.md'),
  commit: z.string().regex(/^[a-f0-9]{40}$/),
}).strict()

export const githubCaptureRequestUrl = value => {
  const capture = githubCaptureSchema.parse(value)
  return `https://api.github.com/repos/${capture.owner}/${capture.repository}/contents/${capture.path}?ref=${capture.commit}`
}
export const githubCaptureCanonicalUrl = value => {
  const capture = githubCaptureSchema.parse(value)
  return `https://github.com/${capture.owner}/${capture.repository}/blob/${capture.commit}/${capture.path}`
}
export const githubCaptureHeaders = Object.freeze({
  accept: 'application/vnd.github.html+json',
  'x-github-api-version': GITHUB_API_VERSION,
})
