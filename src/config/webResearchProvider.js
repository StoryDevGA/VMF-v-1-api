// Technical request bounds, not a per-run Product release or spend allowance.
export const WEB_RESEARCH_LIMITS = Object.freeze({
  timeoutMs: 180000, responseBytes: 2 * 1024 * 1024, outputTokens: 6000,
  toolCalls: 6, sources: 24,
})

export const WEB_RESEARCH_SELECTION_LIMITS = Object.freeze({
  timeoutMs: 90000, responseBytes: 256 * 1024, outputTokens: 8000,
  passages: 6, excerptBytes: 4096, reportCharacters: 12000,
})

export const readWebResearchProvider = (values = process.env) => {
  if (values.APP_ENV !== 'development') return { ready: false, reason: 'ENVIRONMENT_UNAVAILABLE' }
  const apiKey = values.OPENAI_API_KEY?.trim()
  if (!apiKey) return { ready: false, reason: 'PROVIDER_NOT_CONFIGURED' }
  return { ready: true, provider: 'OPENAI', model: values.WEB_RESEARCH_MODEL?.trim() || 'gpt-6.2-astra', apiKey }
}
