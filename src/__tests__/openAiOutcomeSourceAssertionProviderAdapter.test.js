import { afterEach, describe, expect, jest, test } from '@jest/globals'
import { createHash } from 'node:crypto'
import { createOpenAiOutcomeSourceAssertionProviderAdapter } from '../services/openAiOutcomeSourceAssertionProviderAdapter.js'

const context = () => ({ contextHash: 'a'.repeat(64), assertions: [
  { evidenceReference: 'evidence_one', exactExcerpt: 'The source describes its public service.' },
  { evidenceReference: 'evidence_two', exactExcerpt: 'The source identifies an operating remit.' },
], sections: [{ targetSectionKey: 'purpose' }, { targetSectionKey: 'findings' }, { targetSectionKey: 'limits' }] })
const selection = () => ({ assignments: [
  { targetSectionKey: 'purpose', representation: 'REQUEST_CONTEXT', assertionIds: [] },
  { targetSectionKey: 'findings', representation: 'SOURCE_ASSERTIONS', assertionIds: ['evidence_one'] },
  { targetSectionKey: 'limits', representation: 'RECORDED_LIMITATIONS', assertionIds: [] },
], omissions: [{ assertionId: 'evidence_two', reason: 'NOT_SELECTED_FOR_REQUEST' }] })
const body = (value = selection()) => ({ id: 'resp_unit_only', model: 'gpt-5.2-2025-12-11', status: 'completed',
  output: [{ type: 'message', content: [{ type: 'output_text', text: JSON.stringify(value) }] }] })
const response = (value = body(), options) => new Response(JSON.stringify(value), {
  status: 200, headers: { 'x-request-id': 'req_unit_only' }, ...options,
})
const adapter = (fetchImpl, extra = {}) => createOpenAiOutcomeSourceAssertionProviderAdapter({ apiKey: 'unit-secret-not-real',
  model: 'gpt-5.2', timeoutMs: 100, fetchImpl, ...extra })
afterEach(() => jest.useRealTimers())

describe('source assertion layout provider', () => {
  test('accepts a valid proposal in a bounded response envelope above16KiB without retaining metadata', async () => {
    const metadata = 'unit provider metadata '.repeat(900)
    const value = { ...body(), metadata: { padding: metadata } }, raw = JSON.stringify(value)
    expect(Buffer.byteLength(raw)).toBeGreaterThan(16000)
    expect(Buffer.byteLength(raw)).toBeLessThan(65536)
    const fetchImpl = jest.fn(async () => response(value))
    const result = await adapter(fetchImpl)({ proposalContext: context() })
    expect(result.assignments).toEqual(selection().assignments)
    expect(result.providerReceipt.responseHash).toBe(createHash('sha256').update(raw).digest('hex'))
    expect(JSON.stringify(result)).not.toContain(metadata)
    expect(fetchImpl).toHaveBeenCalledTimes(1)
  })
  test('rejects a declared response above64KiB without a retry', async () => {
    const fetchImpl = jest.fn(async () => response(body(), { headers: { 'content-length': '65537' } }))
    await expect(adapter(fetchImpl)({ proposalContext: context() })).rejects.toMatchObject({
      status: 503, details: { reason: 'RESPONSE_TOO_LARGE' } })
    expect(fetchImpl).toHaveBeenCalledTimes(1)
  })
  test('V2 plans short source-use notes while the existing Working Draft authors the report', async () => {
    const input = { ...context(), contractVersion: 'native-source-assertion-draft-proposal.v2' }
    const selected = selection()
    selected.assignments = selected.assignments.map(row => ({ ...row,
      narrative: row.representation === 'SOURCE_ASSERTIONS' ? 'Attributed public-service descriptions supply source context; their scope, effective time and independent verification remain unestablished.' : '',
      requestUse: row.representation === 'REQUEST_CONTEXT' ? 'PURPOSE' : null }))
    const fetchImpl = jest.fn(async () => response(body(selected)))
    const result = await adapter(fetchImpl)({ proposalContext: input })
    expect(result.assignments).toEqual(selected.assignments)
    expect(fetchImpl).toHaveBeenCalledTimes(1)
    const request = JSON.parse(fetchImpl.mock.calls[0][1].body)
    expect(request.instructions).toContain('proposed interpretation, not evidence')
    expect(request.instructions).toContain('1200 total')
    expect(request.instructions).toContain('600 UTF8 bytes total across the chosen SOURCE_ASSERTIONS rows')
    expect(request.text.format.schema.properties.assignments.items.properties.narrative).toEqual({ type: 'string' })
    expect(request.instructions).toContain('one complete short sentence of at most 25 words')
    expect(request.instructions).toContain('at most 180 UTF8 bytes each')
    expect(request.instructions).toContain('existing Working Draft stage separately authors the final briefing')
    expect(request.instructions).toContain('These short notes are planning guidance, not the final briefing')
    expect(request.instructions).toContain('selected assertion IDs can serve the section')
    expect(request.instructions).not.toMatch(/approximately 50 words|450 UTF8 bytes|900 UTF8 bytes|give a useful synthesis/)
    expect(result.assignments[1].narrative.split(/\s+/).length).toBeLessThanOrEqual(25)
    expect(Buffer.byteLength(result.assignments[1].narrative)).toBeLessThanOrEqual(180)
    expect(request.instructions).toContain('Stop after a complete sentence')
    expect(request.instructions).toContain('actual topics, purpose and questions in context.request')
    expect(request.instructions).toContain('requested unsupported matters as unknowns')
    expect(request.instructions).toContain('complete plain-English sentences without unexplained abbreviations')
    expect(request.instructions).toContain('declarative attributed interpretation')
    expect(request.instructions).toContain('REQUEST_CONTEXT with FOLLOW_UP')
    expect(request.instructions).toContain('explicitly omit such assertions as SOURCE_METADATA_ONLY')
    expect(request.text.format.schema.properties.assignments.items.required).toContain('narrative')
    selected.assignments[1].narrative = 'x'.repeat(608)
    await expect(adapter(jest.fn(async () => response(body(selected))))({ proposalContext: input })).rejects.toMatchObject({
      code: 'OUTCOME_SOURCE_ASSERTION_PROPOSAL_UNAVAILABLE', status: 503,
      details: { reason: 'NARRATIVE_BUDGET', field: 'narrative', observedBytes: 608, maxBytes: 600 } })
    selected.assignments[1].narrative = 'x'.repeat(722)
    const actualBoundaryFetch = jest.fn(async () => response(body(selected)))
    await expect(adapter(actualBoundaryFetch)({ proposalContext: input })).rejects.toMatchObject({
      status: 503, details: { reason: 'NARRATIVE_BUDGET', field: 'narrative', observedBytes: 722, maxBytes: 600 } })
    expect(actualBoundaryFetch).toHaveBeenCalledTimes(1)
    expect(selected.assignments[1].narrative).toHaveLength(722)
    selected.assignments = selected.assignments.map(row => ({ ...row, representation: 'SOURCE_ASSERTIONS',
      assertionIds: ['evidence_one'], narrative: 'x'.repeat(500), requestUse: null }))
    const overBudgetFetch = jest.fn(async () => response(body(selected)))
    await expect(adapter(overBudgetFetch)({ proposalContext: input })).rejects.toMatchObject({
      details: { reason: 'NARRATIVE_BUDGET', field: 'narrativeTotal', observedBytes: 1500, maxBytes: 1200 } })
    expect(overBudgetFetch).toHaveBeenCalledTimes(1)
    selected.assignments[1].narrative = 'short interpretation'
    selected.assignments[1].requestUse = 'PROVIDER_SECRET'
    await expect(adapter(jest.fn(async () => response(body(selected))))({ proposalContext: input })).rejects.toMatchObject({
      details: { reason: 'OUTPUT_INVALID', field: 'requestUse' } })
  })
  test('shares requested narrative headroom across selected source rows while retaining the1200byte hard aggregate guard', async () => {
    const input = { ...context(), contractVersion: 'native-source-assertion-draft-proposal.v2',
      sections: Array.from({ length: 5 }, (_, index) => ({ targetSectionKey: `section_${index}` })) }
    const selected = { assignments: input.sections.map(row => ({ targetSectionKey: row.targetSectionKey,
      representation: 'SOURCE_ASSERTIONS', assertionIds: ['evidence_one'],
      narrative: 'The source presents a bounded public service.', requestUse: null })),
    omissions: [{ assertionId: 'evidence_two', reason: 'NOT_SELECTED_FOR_REQUEST' }] }
    const fetchImpl = jest.fn(async () => response(body(selected)))
    await adapter(fetchImpl)({ proposalContext: input })
    const request = JSON.parse(fetchImpl.mock.calls[0][1].body)
    expect(request.text.format.schema.properties.assignments.items.properties.narrative).not.toHaveProperty('maxLength')
    expect(request.instructions).toContain('REQUEST_CONTEXT and RECORDED_LIMITATIONS need no narrative allocation')
    expect(request.instructions).toContain('600 UTF8 bytes total')
    expect(fetchImpl).toHaveBeenCalledTimes(1)
    selected.assignments.forEach((row, index) => { row.narrative = 'x'.repeat(index === 0 ? 246 : 245) })
    const tooLongFetch = jest.fn(async () => response(body(selected)))
    await expect(adapter(tooLongFetch)({ proposalContext: input })).rejects.toMatchObject({
      status: 503, details: { reason: 'NARRATIVE_BUDGET', field: 'narrativeTotal', observedBytes: 1226, maxBytes: 1200 } })
    expect(tooLongFetch).toHaveBeenCalledTimes(1)
  })
  test('retains explicit metadata omissions and the saved request without fabricating a factual answer', async () => {
    const input = { ...context(), contractVersion: 'native-source-assertion-draft-proposal.v2',
      request: { originalRequest: 'Summarise the recorded public service and identify whether a delivery measure is established.' } }
    input.assertions[1].exactExcerpt = 'Public service - official website'
    const selected = selection()
    selected.omissions[0].reason = 'SOURCE_METADATA_ONLY'
    selected.assignments = selected.assignments.map(row => ({ ...row,
      narrative: row.representation === 'SOURCE_ASSERTIONS' ? 'The captured source describes a public information service, but that attributed description alone does not establish whether delivery performance, coverage, purchasing authority, or funding has been independently assessed. The limited passage supports an account of what the source presents and leaves those unrecorded matters open rather than providing a verified operational conclusion or authorising a purchasing decision.' : '',
      requestUse: row.representation === 'REQUEST_CONTEXT' ? 'PURPOSE' : null }))
    const fetchImpl = jest.fn(async () => response(body(selected)))
    const result = await adapter(fetchImpl)({ proposalContext: input })
    expect(result.assignments).toEqual(selected.assignments)
    expect(result.omissions).toEqual([{ assertionId: 'evidence_two', reason: 'SOURCE_METADATA_ONLY' }])
    expect(selected.assignments[1].narrative.length).toBeGreaterThan(400)
    expect(Buffer.byteLength(selected.assignments[1].narrative)).toBeLessThanOrEqual(600)
    const request = JSON.parse(fetchImpl.mock.calls[0][1].body)
    expect(JSON.parse(request.input).request).toEqual(input.request)
    expect(request.instructions).not.toMatch(/Companies House|buying roles|budgets|measured outcomes/)
    expect(fetchImpl).toHaveBeenCalledTimes(1)
  })
  test('makes one bounded, strict IDs-only request and returns an actual safe receipt', async () => {
    const raw = JSON.stringify(body()), fetchImpl = jest.fn(async () => response())
    const result = await adapter(fetchImpl)({ proposalContext: context() })
    expect(fetchImpl).toHaveBeenCalledTimes(1)
    const [endpoint, request] = fetchImpl.mock.calls[0], payload = JSON.parse(request.body)
    expect(endpoint).toBe('https://api.openai.com/v1/responses')
    expect(request).toMatchObject({ method: 'POST', redirect: 'error' })
    expect(payload).toMatchObject({ model: 'gpt-5.2', store: false, max_output_tokens: 3000,
      text: { format: { type: 'json_schema', strict: true } } })
    expect(payload.tools).toBeUndefined()
    expect(payload.tool_choice).toBeUndefined()
    expect(JSON.parse(payload.input)).toEqual(context())
    expect(result.assignments).toEqual(selection().assignments)
    expect(result.providerReceipt).toEqual({ requestedModel: 'gpt-5.2', returnedModel: 'gpt-5.2-2025-12-11',
      responseId: 'resp_unit_only', requestId: 'req_unit_only', requestedAt: expect.any(String), receivedAt: expect.any(String),
      requestHash: createHash('sha256').update(request.body).digest('hex'),
      responseHash: createHash('sha256').update(raw).digest('hex') })
    expect(JSON.stringify(result)).not.toContain('unit-secret')
  })
  test.each([
    ['unknown evidence', value => { value.assignments[1].assertionIds = ['not_in_snapshot'] }],
    ['duplicate evidence', value => { value.assignments[1].assertionIds.push('evidence_one') }],
    ['unknown section', value => { value.assignments[0].targetSectionKey = 'other' }],
    ['reordered sections', value => { value.assignments.reverse() }],
    ['unassigned assertion', value => { value.omissions = [] }],
    ['selected and omitted', value => { value.omissions[0].assertionId = 'evidence_one' }],
    ['duplicate omission', value => { value.omissions.push({ ...value.omissions[0] }) }],
    ['provider prose', value => { value.statement = 'An invented business claim.' }],
    ['request as fact', value => { value.assignments[0].assertionIds = ['evidence_two']; value.omissions = [] }],
    ['empty source section', value => { value.assignments[1].assertionIds = [] }],
    ['no source selection', value => { value.assignments[1] = { targetSectionKey: 'findings', representation: 'REQUEST_CONTEXT', assertionIds: [] }; value.omissions.push({ assertionId: 'evidence_one', reason: 'SOURCE_METADATA_ONLY' }) }],
  ])('rejects %s without retry', async (_label, change) => {
    const value = selection(); change(value)
    const fetchImpl = jest.fn(async () => response(body(value)))
    await expect(adapter(fetchImpl)({ proposalContext: context() })).rejects.toMatchObject({ details: { reason: 'OUTPUT_INVALID' } })
    expect(fetchImpl).toHaveBeenCalledTimes(1)
  })
  test('allows the same source assertion in two headings without creating a new assertion', async () => {
    const value = selection()
    value.assignments[0] = { targetSectionKey: 'purpose', representation: 'SOURCE_ASSERTIONS', assertionIds: ['evidence_one'] }
    const result = await adapter(jest.fn(async () => response(body(value))))({ proposalContext: context() })
    expect(result.assignments[0].assertionIds).toEqual(result.assignments[1].assertionIds)
  })
  test.each([
    ['incomplete response', () => ({ ...body(), status: 'incomplete' })],
    ['refusal', () => ({ ...body(), output: [{ type: 'message', content: [{ type: 'refusal', refusal: 'No' }] }] })],
    ['tool result', () => ({ ...body(), output: [...body().output, { type: 'web_search_call' }] })],
    ['two messages', () => ({ ...body(), output: [...body().output, ...body().output] })],
    ['invalid JSON', () => ({ ...body(), output: [{ type: 'message', content: [{ type: 'output_text', text: '{' }] }] })],
  ])('fails closed for %s', async (_label, value) => {
    const fetchImpl = jest.fn(async () => response(value()))
    await expect(adapter(fetchImpl)({ proposalContext: context() })).rejects.toMatchObject({ code: 'OUTCOME_SOURCE_ASSERTION_PROPOSAL_UNAVAILABLE' })
    expect(fetchImpl).toHaveBeenCalledTimes(1)
  })
  test('rejects oversized context before dispatch and response bytes without truncating', async () => {
    const fetchImpl = jest.fn(async () => response())
    await expect(adapter(fetchImpl)({ proposalContext: { ...context(), excess: 'x'.repeat(120000) } }))
      .rejects.toMatchObject({ details: { reason: 'CONTEXT_INVALID' } })
    expect(fetchImpl).not.toHaveBeenCalled()
    fetchImpl.mockResolvedValue(new Response(' '.repeat(65537)))
    await expect(adapter(fetchImpl)({ proposalContext: context() })).rejects.toMatchObject({ details: { reason: 'RESPONSE_TOO_LARGE' } })
  })
  test('does not retry HTTP rejection', async () => {
    const fetchImpl = jest.fn(async () => response({}, { status: 429 }))
    await expect(adapter(fetchImpl)({ proposalContext: context() })).rejects.toMatchObject({ details: { reason: 'PROVIDER_REJECTED' } })
    expect(fetchImpl).toHaveBeenCalledTimes(1)
  })
  test.each(['fetch', 'body'])('the one deadline bounds stalled %s even if the dependency ignores abort', async phase => {
    jest.useFakeTimers()
    const never = () => new Promise(() => {})
    const fetchImpl = phase === 'fetch' ? jest.fn(never) : jest.fn(async () => ({ ok: true, headers: new Headers(),
      body: { getReader: () => ({ read: never, cancel: async () => {}, releaseLock: () => {} }) } }))
    const pending = adapter(fetchImpl)({ proposalContext: context() })
    const rejected = expect(pending).rejects.toMatchObject({ details: { reason: 'TIMEOUT' } })
    await jest.advanceTimersByTimeAsync(150)
    await rejected
    expect(fetchImpl).toHaveBeenCalledTimes(1)
  })
})
