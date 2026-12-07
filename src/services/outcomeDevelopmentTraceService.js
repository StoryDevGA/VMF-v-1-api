import { AsyncLocalStorage } from 'node:async_hooks'
import { randomUUID } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import env from '../config/env.js'
import { assertOutcomeSelectedDocumentPrivacy } from './outcomeStudioProviderSafeContextService.js'

const ROOT = fileURLToPath(new URL('../', import.meta.url))
const STUDIO = 'src/services/outcomeStudioService.js'
const ARL = 'src/services/outcomeArlMeaningReviewService.js'
const GRR = 'src/services/governedReasoningRuntimeService.js'
const CHECKPOINTS = Object.freeze(Object.fromEntries([
  ...['PIPELINE', 'PLAN_VALIDATION', 'FRAMEWORK_GUIDANCE', 'WORKING_DRAFT', 'ARL_MEANING_REVIEW',
    'NARRATIVE_PLAN', 'OUTPUT_SHAPING', 'EXPRESSION_REVISION', 'RENDERED_EXPRESSION_RL', 'STUDIO_DRAFT_PERSIST']
    .map(key => [key, { module: STUDIO, function: key === 'PIPELINE' ? 'generateRuntimeOutcomeResponse' : 'executeRequestScopedQualityCheckpoint', stage: key === 'EXPRESSION_REVISION' ? 'OUTPUT_SHAPING' : key }]),
  ...['ARL_METHOD_ADMISSION', 'ARL_METHOD_LOAD', 'ARL_HISTORY_REUSE', 'ARL_GRR_EXECUTE',
    'ARL_REVIEW_PARSE', 'ARL_RESULT', 'ARL_CANDIDATE_BUILD', 'ARL_STAGE_PERSIST']
    .map(key => [key, { module: ARL, function: 'executeRequestArl', stage: 'ARL_MEANING_REVIEW' }]),
  ...['GRR_SAFE_REQUEST_BUILD', 'GRR_SAFE_REQUEST_ASSERT', 'GRR_SAFE_REQUEST_SELECTOR',
    'GRR_GENERATION_CONSUMPTION', 'GRR_SAFE_CONTEXT_BUILD', 'GRR_SAFE_CONTEXT_ASSERT', 'GRR_SAFE_CONTEXT_BINDING']
    .map(key => [key, { module: GRR, stage: null }]),
]))
const RESULTS = new Set(['PASS', 'FAIL', 'SUCCEEDED', 'FAILED', 'REUSED', 'RETURNED'])
const SAFE_CODES = new Set(['CONFLICT', 'OUTCOME_ARL_MEANING_REVIEW_INVALID',
  'ARL_MEANING_REVIEW_REQUIRED_CHANGE', 'OUTCOME_RESPONSE_GENERATION_BLOCKED',
  'FRAMEWORK_GUIDANCE_PROVIDER_TIMEOUT', 'WORKING_DRAFT_PROVIDER_TIMEOUT',
  'ARL_MEANING_REVIEW_PROVIDER_TIMEOUT', 'UNCLASSIFIED_ERROR'])
const SCOPE_KEYS = ['tenantId', 'customerId', 'runtimeInstanceId', 'sessionId', 'requestId', 'planId', 'planFingerprint']
const REFERENCE = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,159}$/
const UNAVAILABLE_LOCATION = Object.freeze({ availability: 'LOCATION_UNAVAILABLE', module: null, function: null, line: null, column: null })
const byteSize = value => Buffer.byteLength(JSON.stringify(value), 'utf8')
const copy = value => JSON.parse(JSON.stringify(value))
const read = (value, key) => { try { return value?.[key] } catch { return undefined } }

export const outcomeDevelopmentErrorSource = (stack, expectedModule) => {
  if (typeof stack !== 'string' || stack.length > 64000) return { ...UNAVAILABLE_LOCATION }
  for (const line of stack.split('\n').slice(1, 40)) {
    const match = line.match(/^\s*at (?:(.*?) \()?((?:file:\/\/\/)?(?:[A-Za-z]:[\\/]|\/)[^()]+):(\d+):(\d+)\)?$/)
    if (!match) continue
    try {
      const filename = match[2].startsWith('file:') ? fileURLToPath(match[2]) : match[2]
      const relative = path.relative(ROOT, filename).replaceAll('\\', '/')
      if (relative.startsWith('../') || path.isAbsolute(relative) || !/^[A-Za-z0-9_./-]+\.js$/.test(relative)) continue
      const module = `src/${relative}`
      if (expectedModule && module !== expectedModule) continue
      const functionName = (match[1] || '').replace(/^async /, '')
      const location = { availability: 'AVAILABLE', module,
        function: /^[A-Za-z_$][A-Za-z0-9_.$]{0,119}$/.test(functionName) ? functionName : null,
        line: Number(match[3]), column: Number(match[4]) }
      if (Number.isSafeInteger(location.line) && location.line > 0
        && Number.isSafeInteger(location.column) && location.column > 0) return location
    } catch { /* An unparseable location is not a business failure. */ }
  }
  return { ...UNAVAILABLE_LOCATION }
}

const safeError = error => {
  const result = { name: null, code: null, reason: null, message: null, unavailableFields: [] }
  for (const [field, limit] of [['name', 80], ['code', 140], ['reason', 140], ['message', 500]]) {
    let value
    try { value = field === 'reason' ? error?.reason ?? error?.details?.reason : error?.[field] }
    catch { result.unavailableFields.push(field); continue }
    if (value === undefined || value === null) continue
    try {
      if (typeof value !== 'string' || !value.trim() || Buffer.byteLength(value, 'utf8') > limit
        || (['name', 'code'].includes(field) && !/^[A-Za-z0-9][A-Za-z0-9_.:-]*$/.test(value))
        || /(?:https?:\/\/|file:\/\/|[A-Za-z]:[\\/]|(?:^|[\s("'=:])\/[A-Za-z0-9_.-]|\\\\[A-Za-z0-9]|\b(?:resp_|req_|grr_exec_|grr_art_)[A-Za-z0-9_-]+|authorization\s*[:=]|\b(?:headers|providerContext|customerPrompt|inputSnapshot)\s*[:=]|[{}[\]])/i.test(value)) throw new Error('Unavailable')
      assertOutcomeSelectedDocumentPrivacy(value)
      result[field] = value
    } catch { result.unavailableFields.push(field) }
  }
  return result
}

const resultOf = value => {
  if (RESULTS.has(value)) return value
  const status = read(read(value, 'stage'), 'status') ?? read(read(value, 'execution'), 'status') ?? read(value, 'overallStatus')
  return RESULTS.has(status) ? status : read(value, 'idempotent') === true ? 'REUSED' : 'RETURNED'
}
const scopeKey = scope => {
  if (!SCOPE_KEYS.every(key => typeof scope?.[key] === 'string' && REFERENCE.test(scope[key]))) return null
  if (!/^[a-f0-9]{64}$/.test(scope.planFingerprint)) return null
  return JSON.stringify(SCOPE_KEYS.map(key => scope[key]))
}
const reference = value => typeof value === 'string' && REFERENCE.test(value) ? value : ''
const base = (scope, enabled, status) => ({ enabled, status,
  sessionId: reference(read(scope, 'sessionId')), requestId: reference(read(scope, 'requestId')), planId: reference(read(scope, 'planId')),
  traceId: null, correlationId: null, startedAt: null, updatedAt: null, expiresAt: null, truncated: false, events: [] })

export const createOutcomeDevelopmentTrace = ({ enabled = () => env.nodeEnv === 'development' && env.appEnv === 'development',
  now = Date.now, limits = {}, captureStack = () => new Error().stack } = {}) => {
  const context = new AsyncLocalStorage()
  const traces = new Map()
  const caps = { events: 100, traces: 20, retentionMs: 1800000, traceBytes: 32768, totalBytes: 262144, ...limits }
  const isEnabled = () => { try { return enabled() === true } catch { return false } }
  const evict = key => {
    const entry = traces.get(key)
    if (entry) entry.dto.events.length = 0
    traces.delete(key)
  }
  const lookup = store => {
    const entry = traces.get(store.key)
    return entry?.dto.traceId === store.traceId ? entry : null
  }
  const prune = () => {
    for (const [key, entry] of traces) {
      while (entry.dto.events.length && byteSize(entry.dto) > caps.traceBytes) { entry.dto.truncated = true; entry.dto.events.pop() }
      if (entry.expires <= now() || byteSize(entry.dto) > caps.traceBytes) evict(key)
    }
    while (traces.size > caps.traces || [...traces.values()].reduce((sum, entry) => sum + byteSize(entry.dto), 0) > caps.totalBytes) {
      const key = traces.keys().next().value
      evict(key)
    }
  }
  const record = (store, checkpointKey, phase, spanId, parentSpanId, source, value, error) => {
    try {
      const entry = lookup(store)
      if (!entry) return
      const timestamp = now()
      entry.dto.updatedAt = new Date(timestamp).toISOString()
      if (entry.dto.events.length >= caps.events) { entry.dto.truncated = true; return }
      const item = { sequence: entry.dto.events.length + 1, spanId, parentSpanId, checkpointKey, phase,
        elapsedMs: Math.max(0, timestamp - entry.started), stage: CHECKPOINTS[checkpointKey].stage,
        result: phase === 'COMPLETION' ? checkpointKey === 'ARL_HISTORY_REUSE' ? 'REUSED' : resultOf(value) : null,
        safeCode: null, source, safeError: null, errorSource: null }
      if (phase === 'ERROR') {
        const code = read(read(error, 'details'), 'blockerReason') ?? read(error, 'code')
        item.safeCode = SAFE_CODES.has(code) ? code : 'UNCLASSIFIED_ERROR'
        item.safeError = safeError(error)
        item.errorSource = outcomeDevelopmentErrorSource(read(error, 'stack'))
      }
      if (byteSize({ ...entry.dto, events: [...entry.dto.events, item] }) > caps.traceBytes) entry.dto.truncated = true
      else entry.dto.events.push(item)
      prune()
    } catch { /* Diagnostic collection must never change the command result. */ }
  }
  const span = (checkpointKey, task) => {
    const store = context.getStore()
    const entry = store && lookup(store)
    if (!entry || !CHECKPOINTS[checkpointKey]) return task()
    let source = { ...UNAVAILABLE_LOCATION }
    try {
      source = outcomeDevelopmentErrorSource(captureStack(), CHECKPOINTS[checkpointKey].module)
    } catch { /* Location is optional. */ }
    const spanId = ++entry.nextSpan
    const parentSpanId = store.spanId
    record(store, checkpointKey, 'ENTRY', spanId, parentSpanId, source)
    const finish = (phase, value, error) => record(store, checkpointKey, phase, spanId, parentSpanId, source, value, error)
    return context.run({ ...store, spanId }, () => {
      try {
        const result = task()
        if (typeof read(result, 'then') === 'function') return Promise.resolve(result).then(value => {
          finish('COMPLETION', value); return value
        }, error => { finish('ERROR', undefined, error); throw error })
        finish('COMPLETION', result)
        return result
      } catch (error) { finish('ERROR', undefined, error); throw error }
    })
  }
  const run = (scope, correlationId, task) => {
    let key, traceId
    if (!isEnabled()) return context.run(null, task)
    try {
      key = scopeKey(scope)
      if (!key) throw new Error('Trace scope unavailable')
      prune()
      const timestamp = now()
      const dto = { ...base(scope, true, 'ACTIVE'), traceId: randomUUID(),
        correlationId: typeof correlationId === 'string' && /^[a-f0-9-]{36}$/i.test(correlationId) ? correlationId : null,
        startedAt: new Date(timestamp).toISOString(), updatedAt: new Date(timestamp).toISOString(),
        expiresAt: new Date(timestamp + caps.retentionMs).toISOString() }
      const entry = { dto, started: timestamp, expires: timestamp + caps.retentionMs, nextSpan: 0 }
      traceId = dto.traceId
      if (traces.has(key)) evict(key)
      traces.set(key, entry)
      prune()
    } catch { return context.run(null, task) }
    return context.run({ key, traceId, spanId: null }, () => {
      const complete = status => { try {
        const entry = lookup({ key, traceId })
        if (entry) { entry.dto.status = status; entry.dto.updatedAt = new Date(now()).toISOString(); prune() }
      } catch { /* Observer only. */ } }
      try {
        const result = span('PIPELINE', task)
        if (typeof read(result, 'then') === 'function') return Promise.resolve(result).then(value => {
          complete('COMPLETED'); return value
        }, error => { complete('FAILED'); throw error })
        complete('COMPLETED'); return result
      } catch (error) { complete('FAILED'); throw error }
    })
  }
  return { run, span, read: scope => {
    const enabledHere = isEnabled()
    try {
      if (!enabledHere) return base(scope, false, 'DISABLED')
      prune()
      const entry = traces.get(scopeKey(scope))
      return entry ? copy(entry.dto) : base(scope, true, 'NO_TRACE')
    } catch { return base(scope, enabledHere, 'UNAVAILABLE') }
  } }
}

const developmentTrace = createOutcomeDevelopmentTrace()
export const runOutcomeDevelopmentTrace = developmentTrace.run
export const observeOutcomeDevelopmentCheckpoint = developmentTrace.span
export const readOutcomeDevelopmentTrace = developmentTrace.read
