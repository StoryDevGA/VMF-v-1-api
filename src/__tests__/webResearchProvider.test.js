import { expect, jest, test } from '@jest/globals'
import { readWebResearchProvider, WEB_RESEARCH_LIMITS, WEB_RESEARCH_SELECTION_LIMITS } from '../config/webResearchProvider.js'
import { createOpenAiWebResearchProvider, parseWebResearchResponse } from '../services/openAiWebResearchProvider.js'
import { validateWebResearchInput } from '../services/webResearchProvider.js'
import { buildSourceCapture, sourceEvidenceHash } from '../services/sourceEvidenceContract.js'

// Invented content is confined to unit tests; application runs use real sources.
const input = { companyName: 'Test company', websiteUrl: 'https://example.org/', productService: 'Test service',
  marketRegion: 'United Kingdom', researchBrief: 'Research public product claims.', categories: ['WEBSITE', 'NEWS'] }
const config = { ready: true, model: 'test-model', apiKey: 'UNIT_TEST_KEY' }
const body = () => ({ id: 'resp_test', model: 'test-model', status: 'completed', output: [
  { type: 'web_search_call', status: 'completed', action: { sources: [{ url: 'https://example.org/uncited' }] } },
  { type: 'message', content: [{ type: 'output_text', text: 'Test company claim [1].', annotations: [
    { type: 'url_citation', url: 'https://example.org/', title: 'Test source', start_index: 19, end_index: 22 },
  ] }] },
] })
const reply = (value = body(), status = 200) => new Response(JSON.stringify(value), { status, headers: { 'x-request-id': 'req_test' } })
const refusal = reason => expect.objectContaining({ code: `WEB_RESEARCH_${reason}` })

test.each(['127.0.0.1', '127.1', '10.0.0.1', '169.254.169.254', 'foo.localhost', '192.168.1.1'])('rejects private website %s before provider submission', async host => {
  const send = jest.fn()
  await expect(createOpenAiWebResearchProvider({ config, send }).research({ ...input, websiteUrl: `https://${host}/` }))
    .rejects.toEqual(refusal('INPUT_INVALID'))
  expect(send).not.toHaveBeenCalled()
})

test('keeps private provider URLs out of usable discoveries', () => {
  const value = body()
  value.output[0].action.sources.push({ url: 'https://127.0.0.1/private' })
  const result = parseWebResearchResponse(value, {})
  expect(result.discoveries.every(source => !source.url.includes('127.0.0.1'))).toBe(true)
  expect(result.limitations).toContainEqual({ reason: 'UNSUPPORTED_DISCOVERY_URL', count: 1 })
})

test('configuration uses the existing project only in Development, without old release flags', () => {
  expect(readWebResearchProvider({ APP_ENV: 'production', OPENAI_API_KEY: 'test' }).ready).toBe(false)
  expect(readWebResearchProvider({ APP_ENV: 'development' }).reason).toBe('PROVIDER_NOT_CONFIGURED')
  expect(readWebResearchProvider({ APP_ENV: 'development', NODE_ENV: 'production', OPENAI_API_KEY: 'test' }))
    .toMatchObject({ ready: true, provider: 'OPENAI', model: 'gpt-6.2-astra' })
})
test.each([
  { ...input, extra: true }, { ...input, companyName: '' }, { ...input, websiteUrl: 'http://example.org' },
  { ...input, websiteUrl: 'https://user:secret@example.org' }, { ...input, categories: ['LINKEDIN'] },
  { ...input, categories: ['WEBSITE', 'WEBSITE'] },
])('rejects invalid or unsupported research input before transport: %j', async value => {
  const send = jest.fn()
  await expect(createOpenAiWebResearchProvider({ config, send }).research(value)).rejects.toEqual(refusal('INPUT_INVALID'))
  expect(send).not.toHaveBeenCalled()
})
test('canonicalizes category order without changing the brief', () => {
  expect(validateWebResearchInput(input)).toEqual({ ...input, categories: ['NEWS', 'WEBSITE'] })
})
test('sends one bounded live-search request, never sends a release and labels results discovery only', async () => {
  const send = jest.fn(async () => reply())
  const result = await createOpenAiWebResearchProvider({ config, send }).research(input)
  const [url, options] = send.mock.calls[0]
  expect(url).toBe('https://api.openai.com/v1/responses')
  expect(options).toMatchObject({ method: 'POST', redirect: 'error' })
  expect(JSON.parse(options.body)).toMatchObject({ store: false, model: config.model, tool_choice: 'required',
    tools: [{ type: 'web_search', external_web_access: true }], include: ['web_search_call.action.sources'],
    max_tool_calls: 6 })
  expect(send).toHaveBeenCalledTimes(1)
  expect(result).toMatchObject({ evidenceStatus: 'DISCOVERY_ONLY', requestId: 'req_test', responseId: 'resp_test' })
  expect(result.discoveries).toEqual([{ url: input.websiteUrl, title: 'Test source', cited: true },
    { url: 'https://example.org/uncited', title: '', cited: false }])
  expect(JSON.stringify(result)).not.toContain(config.apiKey)
  expect(result.requestHash).toMatch(/^[a-f0-9]{64}$/)
  expect(result.responseHash).toMatch(/^[a-f0-9]{64}$/)
})
test('preserves independent citation ranges across text blocks', () => {
  const value = body(); value.output.push({ type: 'message', content: structuredClone(value.output[1].content) })
  const result = parseWebResearchResponse(value, {})
  expect(result.passages.map(p => [p.messageIndex, p.contentIndex, p.citations[0].start])).toEqual([[1, 0, 19], [2, 0, 19]])
  expect(result.discoveries).toHaveLength(2)
})
test.each([
  ['RESPONSE_INCOMPLETE', value => { value.status = 'incomplete' }],
  ['SEARCH_NOT_COMPLETED', value => { value.output[0].status = 'failed' }],
  ['PROVIDER_REFUSED', value => { value.output[1].content = [{ type: 'refusal', refusal: 'Unit refusal' }] }],
  ['CITATION_INVALID', value => { value.output[1].content[0].annotations[0].end_index = 999 }],
  ['RESPONSE_INVALID', value => { value.output[1].content = null }],
])('reports %s without retry', async (reason, mutate) => {
  const value = body(); mutate(value)
  const send = jest.fn(async () => reply(value))
  await expect(createOpenAiWebResearchProvider({ config, send }).research(input)).rejects.toEqual(refusal(reason))
  expect(send).toHaveBeenCalledTimes(1)
})
test('retains failed-response hash but does not leak provider error text or retry billing rejection', async () => {
  const send = jest.fn(async () => reply({ error: { message: 'PRIVATE_ERROR_SENTINEL' } }, 429))
  let error
  try { await createOpenAiWebResearchProvider({ config, send }).research(input) } catch (caught) { error = caught }
  expect(error).toEqual(refusal('PROVIDER_REJECTED'))
  expect(error.details).toMatchObject({ httpStatus: 429, requestId: 'req_test', responseHash: expect.stringMatching(/^[a-f0-9]{64}$/) })
  expect(JSON.stringify(error)).not.toContain('PRIVATE_ERROR_SENTINEL')
  expect(send).toHaveBeenCalledTimes(1)
})
test('stops reading an oversized response and does not retry', async () => {
  const send = jest.fn(async () => new Response('x'.repeat(WEB_RESEARCH_LIMITS.responseBytes + 1)))
  await expect(createOpenAiWebResearchProvider({ config, send }).research(input)).rejects.toMatchObject({
    code: 'WEB_RESEARCH_RESPONSE_TOO_LARGE', details: { httpStatus: 200, requestHash: expect.stringMatching(/^[a-f0-9]{64}$/) },
  })
  expect(send).toHaveBeenCalledTimes(1)
})
test.each(['output', 'content', 'annotation', 'source'])('classifies malformed %s members as received invalid output', async kind => {
  const value = body()
  if (kind === 'output') value.output.push(null)
  if (kind === 'content') value.output[1].content.push(null)
  if (kind === 'annotation') value.output[1].content[0].annotations.push(null)
  if (kind === 'source') value.output[0].action.sources.push(null)
  const send = jest.fn(async () => reply(value))
  await expect(createOpenAiWebResearchProvider({ config, send }).research(input)).rejects.toMatchObject({
    code: 'WEB_RESEARCH_RESPONSE_INVALID', details: { httpStatus: 200, responseHash: expect.stringMatching(/^[a-f0-9]{64}$/) },
  })
  expect(send).toHaveBeenCalledTimes(1)
})
test('reports transport ambiguity instead of retrying', async () => {
  const send = jest.fn(async () => { throw new Error('secret transport error') })
  await expect(createOpenAiWebResearchProvider({ config, send }).research(input)).rejects.toEqual(refusal('SUBMISSION_UNCERTAIN'))
  expect(send).toHaveBeenCalledTimes(1)
})
test('does not dispatch a pre-cancelled request', async () => {
  const send = jest.fn(); const controller = new AbortController(); controller.abort()
  await expect(createOpenAiWebResearchProvider({ config, send }).research(input, { signal: controller.signal }))
    .rejects.toEqual(refusal('CANCELLED'))
  expect(send).not.toHaveBeenCalled()
})
test('records unavailable and bounded-out discovery URLs without upgrading them to evidence', () => {
  const value = body()
  value.output[0].action.sources = [{ url: 'http://unsafe.example.org' },
    ...Array.from({ length: 30 }, (_, i) => ({ url: `https://example.org/${i}` }))]
  const result = parseWebResearchResponse(value, {})
  expect(result.discoveries).toHaveLength(24)
  expect(result.limitations).toEqual([{ reason: 'UNSUPPORTED_DISCOVERY_URL', count: 1 }, { reason: 'DISCOVERY_LIMIT', count: 7 }])
})

const selectionText = 'Unit services:\nResearch for customers.\nReporting for customer teams.'
const selectionInput = () => ({ input, sourceId: 'unit-source', capturedText: selectionText,
  sourceCapture: buildSourceCapture({ sourceId: 'unit-source', originalContentHash: sourceEvidenceHash('<html>unit</html>'),
    captureText: selectionText, adapter: 'website-html-fetch-v1', extractionMethod: 'DECODED_HTML_STRIPPED_TEXT',
    capturedAt: '2026-11-27T18:00:00.000Z', inputIndex: 0, operation: 'WEBSITE_DECODED_TEXT_CAPTURE' }),
  report: 'A discovery hypothesis is not original evidence.' })
const selectionBody = (passages = [{ quote: selectionText, category: 'Services' }]) => ({
  id: 'resp_selection', model: 'unit-selection-model', status: 'completed', output: [
    { type: 'message', content: [{ type: 'output_text', text: JSON.stringify({ passages }) }] },
  ],
})

test('uses the same bounded provider for exact passage selection without web tools or original text in its receipt', async () => {
  const send = jest.fn(async () => reply(selectionBody()))
  const provider = createOpenAiWebResearchProvider({ config, send })
  const result = await provider.selectEvidence(selectionInput())
  const [url, options] = send.mock.calls[0], request = JSON.parse(options.body)
  expect(url).toBe('https://api.openai.com/v1/responses')
  expect(request).toMatchObject({ model: config.model, store: false,
    max_output_tokens: WEB_RESEARCH_SELECTION_LIMITS.outputTokens,
    text: { format: { type: 'json_schema', name: 'source_passage_selection', strict: true,
      schema: { additionalProperties: false, required: ['passages'] } } } })
  for (const key of ['tools', 'tool_choice', 'include', 'max_tool_calls']) expect(request).not.toHaveProperty(key)
  expect(JSON.parse(request.input)).toMatchObject({ capturedText: selectionText, report: selectionInput().report })
  expect(request.instructions).toContain('Do not summarize')
  expect(result.passages).toEqual([{ quote: selectionText, category: 'Services' }])
  expect(result.metadata).toMatchObject({ provider: 'OPENAI', model: 'unit-selection-model', requestedModel: config.model,
    responseId: 'resp_selection', requestId: 'req_test', httpStatus: 200,
    requestHash: expect.stringMatching(/^[a-f0-9]{64}$/), responseHash: expect.stringMatching(/^[a-f0-9]{64}$/) })
  expect(JSON.stringify(result.metadata)).not.toContain(selectionText)
  expect(JSON.stringify(result.metadata)).not.toContain(config.apiKey)
  expect(send).toHaveBeenCalledTimes(1)
})

test.each(['capture hash', 'capture length', 'report bound', 'report unicode'])('rejects selection %s before transport', async kind => {
  const value = selectionInput(), send = jest.fn()
  if (kind === 'capture hash') value.capturedText = value.capturedText.replace('Unit', 'Fake')
  if (kind === 'capture length') value.capturedText += ' '
  if (kind === 'report bound') value.report = 'x'.repeat(WEB_RESEARCH_SELECTION_LIMITS.reportCharacters + 1)
  if (kind === 'report unicode') value.report = '\ud800'
  await expect(createOpenAiWebResearchProvider({ config, send }).selectEvidence(value)).rejects.toEqual(refusal('SELECTION_INPUT_INVALID'))
  expect(send).not.toHaveBeenCalled()
})

test.each([
  ['extra root', value => { value.extra = true }],
  ['extra passage', value => { value.passages[0].fact = 'Model paraphrase' }],
  ['unknown category', value => { value.passages[0].category = 'Invented category' }],
  ['too many', value => { value.passages = Array.from({ length: 7 }, () => value.passages[0]) }],
  ['blank', value => { value.passages[0].quote = ' ' }],
  ['ill formed', value => { value.passages[0].quote = '\ud800' }],
])('rejects malformed selection %s without a retry', async (_name, mutate) => {
  const value = { passages: [{ quote: selectionText, category: 'Services' }] }; mutate(value)
  const response = selectionBody(); response.output[0].content[0].text = JSON.stringify(value)
  const send = jest.fn(async () => reply(response))
  await expect(createOpenAiWebResearchProvider({ config, send }).selectEvidence(selectionInput())).rejects.toEqual(refusal('SELECTION_RESPONSE_INVALID'))
  expect(send).toHaveBeenCalledTimes(1)
})

test.each([
  ['RESPONSE_INCOMPLETE', value => { value.status = 'incomplete' }],
  ['PROVIDER_REFUSED', value => { value.output[0].content = [{ type: 'refusal' }] }],
  ['SELECTION_RESPONSE_INVALID', value => { value.output.push({ type: 'web_search_call', status: 'completed' }) }],
  ['SELECTION_RESPONSE_INVALID', value => { value.output[0].content[0].text = 'not JSON' }],
])('reports selection %s with received response identity', async (reason, mutate) => {
  const value = selectionBody(); mutate(value)
  const send = jest.fn(async () => reply(value))
  await expect(createOpenAiWebResearchProvider({ config, send }).selectEvidence(selectionInput())).rejects.toMatchObject({
    code: `WEB_RESEARCH_${reason}`, details: { requestId: 'req_test', responseHash: expect.stringMatching(/^[a-f0-9]{64}$/) },
  })
  expect(send).toHaveBeenCalledTimes(1)
})

test('allows an explicit empty selection without inventing fallback passages', async () => {
  const send = jest.fn(async () => reply(selectionBody([])))
  const result = await createOpenAiWebResearchProvider({ config, send }).selectEvidence(selectionInput())
  expect(result.passages).toEqual([])
})

test('retains safe selection failure metadata without provider error text or another submission', async () => {
  const send = jest.fn(async () => reply({ error: { message: 'PRIVATE_SELECTION_ERROR' } }, 429))
  let failure
  try { await createOpenAiWebResearchProvider({ config, send }).selectEvidence(selectionInput()) } catch (error) { failure = error }
  expect(failure).toMatchObject({ code: 'WEB_RESEARCH_PROVIDER_REJECTED', details: {
    httpStatus: 429, requestId: 'req_test', responseHash: expect.stringMatching(/^[a-f0-9]{64}$/),
  } })
  expect(JSON.stringify(failure)).not.toContain('PRIVATE_SELECTION_ERROR')
  expect(send).toHaveBeenCalledTimes(1)
})

test('bounds selection timeout and caller cancellation without retrying', async () => {
  const timer = new AbortController(), spy = jest.spyOn(AbortSignal, 'timeout').mockReturnValue(timer.signal)
  try {
    const send = jest.fn(async (_url, { signal }) => new Promise((_resolve, reject) => signal.addEventListener('abort',
      () => reject(signal.reason), { once: true })))
    const pending = createOpenAiWebResearchProvider({ config, send }).selectEvidence(selectionInput())
    timer.abort(new DOMException('unit timeout', 'TimeoutError'))
    await expect(pending).rejects.toEqual(refusal('TIMEOUT'))
    expect(spy).toHaveBeenCalledWith(90000)
    expect(send).toHaveBeenCalledTimes(1)
    const caller = new AbortController(); caller.abort()
    send.mockClear()
    await expect(createOpenAiWebResearchProvider({ config, send }).selectEvidence(selectionInput(), { signal: caller.signal }))
      .rejects.toEqual(refusal('CANCELLED'))
    expect(send).not.toHaveBeenCalled()
  } finally { spy.mockRestore() }
})

test('bounds selection response bytes and never retries uncertain submission', async () => {
  const send = jest.fn(async () => new Response('x'.repeat(WEB_RESEARCH_SELECTION_LIMITS.responseBytes + 1)))
  await expect(createOpenAiWebResearchProvider({ config, send }).selectEvidence(selectionInput())).rejects.toEqual(refusal('RESPONSE_TOO_LARGE'))
  expect(send).toHaveBeenCalledTimes(1)
  send.mockImplementation(async () => { throw new Error('private socket message') })
  await expect(createOpenAiWebResearchProvider({ config, send }).selectEvidence(selectionInput())).rejects.toEqual(refusal('SUBMISSION_UNCERTAIN'))
  expect(send).toHaveBeenCalledTimes(2)
})
