import { inboundAttachmentByteLimit } from './inboundAttachmentScanner.js'

const endpoint = 'https://eu.developer.attachmentav.com/v1/scan/sync/binary'
const scanTimeoutMs = 5000
const maxReplyBytes = 4096
const unavailable = () => new Error('Inbound attachment screening unavailable.')
let scansInFlight = 0

export async function scanAttachmentInEu(bytes, apiKey) {
  if (!Buffer.isBuffer(bytes) || !bytes.length || bytes.length > inboundAttachmentByteLimit
    || typeof apiKey !== 'string' || !apiKey.trim() || scansInFlight >= 2) throw unavailable()

  scansInFlight += 1
  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(scanTimeoutMs),
      headers: { 'content-type': 'application/octet-stream', 'x-api-key': apiKey },
      body: bytes,
    })
    if (response.status !== 200 || !response.body) {
      await response.body?.cancel()
      throw unavailable()
    }

    const reader = response.body.getReader()
    const chunks = []
    let length = 0
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      length += value.byteLength
      if (length > maxReplyBytes) {
        await reader.cancel()
        throw unavailable()
      }
      chunks.push(value)
    }

    const result = JSON.parse(Buffer.concat(chunks).toString('utf8'))
    if (result?.size !== undefined && result.size !== bytes.length) throw unavailable()
    if (result?.status === 'clean') return 'clean'
    if (result?.status === 'infected') return 'unsafe'
    throw unavailable()
  } catch {
    throw unavailable()
  } finally {
    scansInFlight -= 1
  }
}
