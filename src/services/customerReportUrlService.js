import dns from 'node:dns/promises'
import https from 'node:https'
import { isIP } from 'node:net'
import { readPublicResearchOperatingPolicy } from '../config/publicResearchProvider.js'
import { captureAuthorizationSchema } from './publicResearchSourceAccessContract.js'
import { customerReportUrlSchema, customerReportDeliverySchema } from './customerSuppliedResearchContract.js'
import { normalizeDiscoveryWebsiteUrl } from './discoveryIntelligenceService.js'
import { generateChecksum } from './governanceAudit/checksumService.js'

const mimeTypes = Object.freeze({ txt: 'text/plain', pdf: 'application/pdf',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation' })
const fail = (reason, status = 422) => Object.assign(new Error(
  'The report URL could not be retrieved under its current access and file limits. Export the report and use the supported file upload instead.'),
{ status, code: 'CUSTOMER_REPORT_URL_UNAVAILABLE', details: { reason } })

// The source grant is independent of native research Run/spend authority. The
// surrounding policy supplies locality only; its releaseId is never dispatched.
export const resolveCustomerReportUrlAccess = ({ policy, runtime, actorUserId, url, now = Date.now() }) => {
  const binding = policy?.binding
  if (!binding || policy.environment !== 'DEVELOPMENT_TEST' || Date.parse(policy.expiresAt) <= now
    || binding.customerId !== String(runtime.customerId) || binding.tenantId !== String(runtime.tenantId)
    || binding.runtimeInstanceId !== String(runtime._id || runtime.id) || binding.runtimeInstanceKey !== runtime.runtimeInstanceKey
    || binding.actorUserId !== String(actorUserId) || binding.basisStateVersion !== runtime.stateVersion
    || new Date(binding.basisUpdatedAt).getTime() !== new Date(runtime.updatedAt).getTime()) throw fail('SOURCE_ACCESS_REQUIRED', 409)
  const records = captureAuthorizationSchema.array().max(16).safeParse(policy.captureAuthorizations)
  if (!records.success) throw fail('SOURCE_ACCESS_REQUIRED', 409)
  const matches = records.data.filter(row => row.url === url
    && row.scope.customerId === binding.customerId && row.scope.tenantId === binding.tenantId)
  const grant = matches[0]
  if (matches.length !== 1 || grant.decision !== 'ALLOWED' || grant.legalStatus !== 'CONFIRMED'
    || !grant.retentionAllowed || Date.parse(grant.recordedAt) > now || Date.parse(grant.reviewBy) <= now) throw fail('SOURCE_ACCESS_REQUIRED', 409)
  return grant
}

export const retrieveCustomerReportUrl = async ({ url, runtime, actorUserId, assertCurrent }) => {
  url = customerReportUrlSchema.parse(url)
  normalizeDiscoveryWebsiteUrl(url, { requireHttps: true })
  if (typeof assertCurrent !== 'function') throw fail('CURRENT_AUTHORITY_REQUIRED', 403)
  const assertBasis = async () => {
    const current = await assertCurrent()
    if (!current || String(current._id || current.id) !== String(runtime._id || runtime.id)
      || String(current.customerId) !== String(runtime.customerId) || String(current.tenantId) !== String(runtime.tenantId)
      || current.runtimeInstanceKey !== runtime.runtimeInstanceKey || current.stateVersion !== runtime.stateVersion
      || !Number.isFinite(new Date(current.updatedAt).getTime())
      || new Date(current.updatedAt).getTime() !== new Date(runtime.updatedAt).getTime()) throw fail('WORKSPACE_CHANGED', 409)
  }
  const readGrant = () => resolveCustomerReportUrlAccess({ policy: readPublicResearchOperatingPolicy(), runtime, actorUserId, url })
  const grant = readGrant(), authorizationHash = `sha256:${generateChecksum(grant)}`
  const parsed = new URL(url)
  let fileName
  try { fileName = decodeURIComponent(parsed.pathname.split('/').pop()) } catch { throw fail('FILE_NAME_INVALID') }
  // eslint-disable-next-line no-control-regex -- Reject unsafe filename metadata.
  if (!fileName || fileName.length > 255 || /[\\/\u0000-\u001f\u007f]/.test(fileName)) throw fail('FILE_NAME_INVALID')
  const extension = parsed.pathname.split('.').pop().toLowerCase(), contentType = mimeTypes[extension]
  const maximum = extension === 'pptx' ? 40000000 : 2500000
  const controller = new AbortController()
  let timer
  const deadline = new Promise((_, reject) => {
    timer = setTimeout(() => { reject(fail('TIMEOUT')); controller.abort() }, 15000)
  })
  // A timed-out read may finish later, but must not start the next retrieval phase.
  const beforeDeadline = work => {
    if (controller.signal.aborted) throw fail('TIMEOUT')
    return Promise.race([deadline, work()])
  }
  let request, response, receivedContentType
  try {
    await beforeDeadline(assertBasis)
    const records = await beforeDeadline(() => dns.lookup(parsed.hostname, { all: true, verbatim: true }))
    if (!Array.isArray(records) || !records.length) throw fail('PUBLIC_DNS_REQUIRED')
    for (const record of records) {
      if (![4, 6].includes(record.family) || isIP(record.address) !== record.family) throw fail('PUBLIC_DNS_REQUIRED')
      normalizeDiscoveryWebsiteUrl(`https://${record.family === 6 ? '[' + record.address + ']' : record.address}/`, { requireHttps: true })
    }
    await beforeDeadline(assertBasis)
    if (controller.signal.aborted || `sha256:${generateChecksum(readGrant())}` !== authorizationHash) throw fail('SOURCE_ACCESS_CHANGED', 409)
    const bytes = await beforeDeadline(() => new Promise((resolve, reject) => {
      request = https.request(url, { method: 'GET', agent: false, signal: controller.signal,
        headers: { Accept: contentType, 'Accept-Encoding': 'identity', 'User-Agent': 'StorylineOS-Customer-Report/1.0' },
        lookup: (hostname, options, callback) => {
          if (hostname !== parsed.hostname) { callback(fail('PUBLIC_DNS_REQUIRED')); return }
          if (options.all) callback(null, records)
          else callback(null, records[0].address, records[0].family)
        } }, incoming => {
        response = incoming
        if (controller.signal.aborted) { incoming.destroy(); reject(fail('TIMEOUT')); return }
        const type = String(incoming.headers['content-type'] || '').split(';')[0].trim().toLowerCase()
        receivedContentType = type
        const encoding = String(incoming.headers['content-encoding'] || 'identity').toLowerCase()
        const lengthHeader = incoming.headers['content-length']
        const expectedLength = lengthHeader === undefined ? null : Number(lengthHeader)
        if (incoming.statusCode !== 200 || incoming.headers['content-range'] !== undefined || encoding !== 'identity'
          || ![contentType, 'application/octet-stream'].includes(type)
          || expectedLength !== null && (!Number.isSafeInteger(expectedLength) || expectedLength < 1 || expectedLength > maximum)) {
          reject(fail('RESPONSE_NOT_SUPPORTED')); incoming.destroy(); return
        }
        const chunks = []; let length = 0
        incoming.on('data', chunk => {
          if (!Buffer.isBuffer(chunk) || (length += chunk.length) > maximum) {
            reject(fail('RESPONSE_LIMIT')); incoming.destroy(); return
          }
          chunks.push(chunk)
        })
        incoming.on('error', reject)
        incoming.on('aborted', () => reject(fail('RESPONSE_INCOMPLETE')))
        incoming.on('end', () => {
          if (!incoming.complete || !length || expectedLength !== null && expectedLength !== length) reject(fail('RESPONSE_INCOMPLETE'))
          else resolve(Buffer.concat(chunks))
        })
      })
      request.on('error', reject)
      request.end()
    }))
    await beforeDeadline(assertBasis)
    if (controller.signal.aborted || `sha256:${generateChecksum(readGrant())}` !== authorizationHash) throw fail('SOURCE_ACCESS_CHANGED', 409)
    const delivery = customerReportDeliverySchema.parse({ mode: 'PUBLIC_URL', url, fileName, contentType: receivedContentType,
      httpStatus: 200, retrievedAt: new Date().toISOString(), authorization: grant, authorizationHash })
    return { document: { fileName, mimeType: contentType, sizeBytes: bytes.length, contentBase64: bytes.toString('base64') }, delivery }
  } catch (error) {
    if (error.code === 'CUSTOMER_REPORT_URL_UNAVAILABLE') throw error
    throw fail(controller.signal.aborted ? 'TIMEOUT' : 'RETRIEVAL_UNAVAILABLE')
  } finally { clearTimeout(timer); controller.abort(); response?.destroy(); request?.destroy() }
}
