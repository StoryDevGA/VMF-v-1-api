import { describe, expect, test } from '@jest/globals'
import { createOutcomeDevelopmentTrace, outcomeDevelopmentErrorSource } from '../services/outcomeDevelopmentTraceService.js'
import env from '../config/env.js'

const scope = suffix => ({ tenantId: 'tenant-a', customerId: 'customer-a', runtimeInstanceId: 'runtime-a',
  sessionId: `session-${suffix}`, requestId: `request-${suffix}`, planId: `plan-${suffix}`, planFingerprint: 'a'.repeat(64) })
const make = options => createOutcomeDevelopmentTrace({ enabled: () => true, ...options })
const deferred = () => { let resolve; const promise = new Promise(done => { resolve = done }); return { promise, resolve } }
const location = new URL('../services/outcomeStudioService.js', import.meta.url).href

describe('Outcome Studio local trace', () => {
  test('records expression revision completion and failure without changing the task result', async () => {
    const trace = make({ captureStack: () => `Error\n    at executeRequestScopedQualityCheckpoint (${location}:42:3)` })
    const value = { status: 'SUCCEEDED' }
    await expect(trace.run(scope('expression-success'), null,
      () => trace.span('EXPRESSION_REVISION', async () => value))).resolves.toBe(value)
    const completed = trace.read(scope('expression-success')).events.filter(event => event.checkpointKey === 'EXPRESSION_REVISION')
    expect(completed.map(event => event.phase)).toEqual(['ENTRY', 'COMPLETION'])
    expect(completed.every(event => event.stage === 'OUTPUT_SHAPING')).toBe(true)
    expect(completed[1].source).toMatchObject({ module: 'src/services/outcomeStudioService.js', line: 42 })
    const original = new Error('Expression revision failed')
    await expect(trace.run(scope('expression-failure'), null,
      () => trace.span('EXPRESSION_REVISION', async () => { throw original }))).rejects.toBe(original)
    expect(trace.read(scope('expression-failure')).events.filter(event => event.checkpointKey === 'EXPRESSION_REVISION')
      .map(event => event.phase)).toEqual(['ENTRY', 'ERROR'])
    const disabled = createOutcomeDevelopmentTrace({ enabled: () => false })
    expect(disabled.run(scope('expression-disabled'), null, () => disabled.span('EXPRESSION_REVISION', () => value))).toBe(value)
    expect(disabled.read(scope('expression-disabled')).events).toEqual([])
  })

  test('preserves return identity and records nested executed spans only', async () => {
    const trace = make({ captureStack: () => `Error\n    at executeRequestScopedQualityCheckpoint (${location}:42:3)` })
    const value = { marker: 'same object' }
    await expect(trace.run(scope('one'), null, () => trace.span('WORKING_DRAFT', async () => value))).resolves.toBe(value)
    const dto = trace.read(scope('one'))
    expect(dto.status).toBe('COMPLETED')
    expect(dto.events.map(event => [event.checkpointKey, event.phase])).toEqual([
      ['PIPELINE', 'ENTRY'], ['WORKING_DRAFT', 'ENTRY'], ['WORKING_DRAFT', 'COMPLETION'], ['PIPELINE', 'COMPLETION'],
    ])
    expect(dto.events[1].parentSpanId).toBe(dto.events[0].spanId)
    expect(dto.events[1].source).toMatchObject({ availability: 'AVAILABLE', module: 'src/services/outcomeStudioService.js', line: 42 })
    expect(JSON.stringify(dto)).not.toContain('same object')
  })

  test('separates concurrent sessions and does not let an older completion replace the latest start', async () => {
    const trace = make()
    const oldGate = deferred(), otherGate = deferred()
    const first = trace.run(scope('one'), null, async () => { await oldGate.promise; return trace.span('WORKING_DRAFT', () => 1) })
    const other = trace.run(scope('two'), null, async () => { await otherGate.promise; return trace.span('ARL_REVIEW_PARSE', () => ({ overallStatus: 'FAIL' })) })
    const oldId = trace.read(scope('one')).traceId
    trace.run(scope('one'), null, () => 2)
    const latest = trace.read(scope('one'))
    expect(latest.traceId).not.toBe(oldId)
    oldGate.resolve(); otherGate.resolve()
    await Promise.all([first, other])
    expect(trace.read(scope('one'))).toEqual(latest)
    expect(trace.read(scope('two')).events.some(event => event.checkpointKey === 'WORKING_DRAFT')).toBe(false)
  })

  test('invalid and disabled nested scopes execute once outside the parent context and preserve the original error', () => {
    let enabled = true
    const trace = make({ enabled: () => enabled })
    const original = new TypeError("Cannot read properties of undefined (reading 'headers')")
    let calls = 0
    trace.run(scope('outer'), null, () => {
      for (const invalid of [true, false]) {
        enabled = invalid
        expect(() => trace.run(invalid ? {} : scope('disabled'), null, () => {
          calls++; return trace.span('ARL_REVIEW_PARSE', () => { throw original })
        })).toThrow(original)
      }
      enabled = true
    })
    expect(calls).toBe(2)
    expect(trace.read(scope('outer')).events.map(event => event.checkpointKey)).toEqual(['PIPELINE', 'PIPELINE'])
  })

  test('allocation and recorder failures do not retry work or replace its thrown object', async () => {
    const original = new Error('original')
    let calls = 0
    const trace = make({ now: () => { throw new Error('observer failure') } })
    let actual
    try { trace.run(scope('one'), null, () => { calls++; throw original }) } catch (error) { actual = error }
    expect(calls).toBe(1); expect(actual).toBe(original)
    let failing = false
    const recording = make({ now: () => { if (failing) throw new Error('clock'); return 1000 } })
    await expect(recording.run(scope('one'), null, async () => { failing = true; throw original })).rejects.toBe(original)
  })

  test('retains actual safe TypeError text/code/reason and distinguishes error origin from checkpoint source', () => {
    const trace = make({ captureStack: () => `Error\n    at executeRequestArl (${new URL('../services/outcomeArlMeaningReviewService.js', import.meta.url).href}:386:5)` })
    const error = Object.assign(new TypeError("Cannot read properties of undefined (reading 'headers')"), { code: 'TYPE_SHAPE_INVALID', details: { reason: 'MISSING_FIELD', secret: 'never exported' } })
    error.stack = `TypeError: hidden\n    at buildCandidate (${new URL('../services/outcomeQualityStageExecutionService.js', import.meta.url).href}:100:7)`
    expect(() => trace.run(scope('one'), null, () => trace.span('ARL_REVIEW_PARSE', () => { throw error }))).toThrow(error)
    const event = trace.read(scope('one')).events.find(item => item.checkpointKey === 'ARL_REVIEW_PARSE' && item.phase === 'ERROR')
    expect(event.safeError).toEqual({ name: 'TypeError', code: 'TYPE_SHAPE_INVALID', reason: 'MISSING_FIELD', message: error.message, unavailableFields: [] })
    expect(event.errorSource).toMatchObject({ module: 'src/services/outcomeQualityStageExecutionService.js', function: 'buildCandidate', line: 100, column: 7 })
    expect(event.source.module).toBe('src/services/outcomeArlMeaningReviewService.js')
    expect(JSON.stringify(event)).not.toContain('never exported')
    expect(JSON.stringify(event)).not.toContain('file:///')
  })

  test.each(['failed reading /etc/service/private.conf', 'failed reading /opt/service/private.conf',
    'Authorization: Bearer credential', 'provider response resp_private123', 'https://example.test/private',
    'providerContext: { private: true }', 'x'.repeat(501)])('marks unsafe/oversized original message unavailable without truncation: %s', message => {
    const trace = make()
    const error = new Error(message)
    expect(() => trace.run(scope('one'), null, () => { throw error })).toThrow(error)
    const event = trace.read(scope('one')).events.at(-1)
    expect(event.safeError.message).toBeNull()
    expect(event.safeError.unavailableFields).toContain('message')
    expect(JSON.stringify(event)).not.toContain(message)
  })

  test('hostile error getters and format failures remain observer-only', () => {
    const error = Object.create(null)
    Object.defineProperty(error, 'message', { get() { throw new Error('getter') } })
    const trace = make()
    let actual
    try { trace.run(scope('one'), null, () => { throw error }) } catch (cause) { actual = cause }
    expect(actual).toBe(error)
    expect(trace.read(scope('one')).events.at(-1).safeError.unavailableFields).toContain('message')
  })

  test('enforces exact key isolation, disabled environments, expiration and cloned reads', () => {
    let time = 1000
    const trace = make({ now: () => time, limits: { retentionMs: 10 } })
    trace.run(scope('one'), null, () => 1)
    for (const key of Object.keys(scope('one'))) expect(trace.read({ ...scope('one'), [key]: 'foreign' }).status).toBe('NO_TRACE')
    const dto = trace.read(scope('one')); dto.events.length = 0
    expect(trace.read(scope('one')).events).toHaveLength(2)
    time = 1011
    expect(trace.read(scope('one')).status).toBe('NO_TRACE')
    const disabled = createOutcomeDevelopmentTrace({ enabled: () => false })
    expect(disabled.run(scope('one'), null, () => 7)).toBe(7)
    expect(disabled.read(scope('one'))).toMatchObject({ enabled: false, status: 'DISABLED', events: [] })
  })

  test('caps concurrent traces/events and actual DTO bytes including terminal state', async () => {
    const trace = make({ limits: { traces: 2, events: 3 } })
    const gates = [deferred(), deferred(), deferred()]
    const runs = gates.map((gate, index) => trace.run(scope(index), null, async () => {
      await gate.promise; for (let n = 0; n < 8; n++) trace.span('WORKING_DRAFT', () => 1)
    }))
    gates.forEach(gate => gate.resolve()); await Promise.all(runs)
    expect(trace.read(scope(0)).status).toBe('NO_TRACE')
    expect(trace.read(scope(2)).events.length).toBeLessThanOrEqual(3)
    expect(trace.read(scope(2)).truncated).toBe(true)
    const probe = make({ now: () => 1000 })
    probe.run(scope('size'), null, () => probe.span('WORKING_DRAFT', () => 1))
    const maximum = Buffer.byteLength(JSON.stringify(probe.read(scope('size')))) - 1
    const bounded = make({ now: () => 1000, limits: { traceBytes: maximum, totalBytes: maximum } })
    bounded.run(scope('size'), null, () => bounded.span('WORKING_DRAFT', () => 1))
    expect(Buffer.byteLength(JSON.stringify(bounded.read(scope('size'))))).toBeLessThanOrEqual(maximum)
    expect(bounded.read(scope('size')).truncated).toBe(true)
  })

  test('does not expose external stack frames or guess a missing actual source location', () => {
    expect(outcomeDevelopmentErrorSource('Error\n at remote (/opt/private/file.js:1:2)').availability).toBe('LOCATION_UNAVAILABLE')
    expect(outcomeDevelopmentErrorSource(undefined).availability).toBe('LOCATION_UNAVAILABLE')
  })

  test('uses the actual captured PIPELINE function and enables only both Development settings', () => {
    const trace = make({ captureStack: () => `Error\n at generateRuntimeOutcomeResponse (${location}:8339:12)` })
    trace.run(scope('location'), null, () => 1)
    expect(trace.read(scope('location')).events[0].source.function).toBe('generateRuntimeOutcomeResponse')
    const previous = { nodeEnv: env.nodeEnv, appEnv: env.appEnv }
    try {
      for (const [nodeEnv, appEnv, enabled] of [['development', 'development', true], ['development', 'production', false], ['production', 'development', false], ['test', 'development', false]]) {
        Object.assign(env, { nodeEnv, appEnv })
        expect(createOutcomeDevelopmentTrace().read(scope('gate')).enabled).toBe(enabled)
      }
    } finally { Object.assign(env, previous) }
  })

  test('observes fixed GRR projection checkpoints at the actual internal helper frame', () => {
    const grr = new URL('../services/governedReasoningRuntimeService.js', import.meta.url).href
    const trace = make({ captureStack: () => `Error\n at assertProviderContextResult (${grr}:867:20)` })
    const keys = ['GRR_SAFE_REQUEST_BUILD', 'GRR_SAFE_REQUEST_ASSERT', 'GRR_SAFE_REQUEST_SELECTOR', 'GRR_GENERATION_CONSUMPTION',
      'GRR_SAFE_CONTEXT_BUILD', 'GRR_SAFE_CONTEXT_ASSERT', 'GRR_SAFE_CONTEXT_BINDING']
    trace.run(scope('grr'), null, () => keys.forEach(key => trace.span(key, () => 1)))
    const events = trace.read(scope('grr')).events.filter(event => event.checkpointKey.startsWith('GRR_'))
    expect(events).toHaveLength(keys.length * 2)
    expect(events.every(event => event.stage === null && event.source.module === 'src/services/governedReasoningRuntimeService.js')).toBe(true)
    expect(events[0].source.function).toBe('assertProviderContextResult')
  })
})
