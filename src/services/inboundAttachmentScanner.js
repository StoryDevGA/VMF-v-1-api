import { createConnection } from 'node:net'
import { mailgunCheckError, withMailgunCheck } from './mailgunReceiveDiagnostics.js'

export const inboundAttachmentByteLimit = 16 * 1024
const unavailableMessage = 'Inbound attachment screening unavailable.'
const unavailable = () => new Error(unavailableMessage)

// A non-session clamd command returns one NUL-terminated record and closes
// the socket. Apply one time budget to both the VERSION and INSTREAM requests.
async function readClamdReply(frame, port, end) {
  const remaining = end - performance.now()
  if (remaining <= 0) throw unavailable()
  const socket = createConnection({ host: '127.0.0.1', port: Number(port) })
  const deadline = setTimeout(() => socket.destroy(unavailable()), remaining)
  try {
    let submitted = false
    socket.write(frame, error => { submitted = !error })
    const chunks = []
    let length = 0
    for await (const chunk of socket) {
      length += chunk.length
      if (!submitted || length > 1024) throw unavailable()
      chunks.push(chunk)
    }
    return Buffer.concat(chunks).toString('latin1')
  } catch {
    throw unavailable()
  } finally {
    clearTimeout(deadline)
    socket.destroy()
  }
}

// VERSION identifies the loaded daily database. The hosted daemon runs in UTC.
function hasCurrentDefinitions(reply) {
  const match = /^ClamAV [0-9]+\.[0-9]+\.[0-9]+\/[1-9]\d*\/((?:Sun|Mon|Tue|Wed|Thu|Fri|Sat) (?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) [ \d]\d \d\d:\d\d:\d\d \d{4})\0$/.exec(reply)
  if (!match) return false
  const [weekday, month, day, time, year] = match[1].trim().split(/\s+/)
  const printedDate = weekday + ', ' + day.padStart(2, '0') + ' ' + month + ' ' + year + ' ' + time + ' GMT'
  const built = new Date(printedDate)
  const age = Date.now() - built.getTime()
  return built.toUTCString() === printedDate && age >= 0 && age <= 48 * 60 * 60 * 1000
}

export async function scanInboundAttachment(bytes, port, { requireCurrentDefinitions = false } = {}) {
  if (!Buffer.isBuffer(bytes) || bytes.length === 0 || bytes.length > inboundAttachmentByteLimit
    || !/^[1-9]\d{0,4}$/.test(String(port)) || Number(port) > 65535) throw unavailable()
  const end = performance.now() + 3000
  if (requireCurrentDefinitions) {
    const version = await withMailgunCheck('scanner_definitions', () => readClamdReply(Buffer.from('zVERSION\0'), port, end))
    if (!hasCurrentDefinitions(version)) throw mailgunCheckError('scanner_definitions', unavailableMessage)
  }
  const size = Buffer.alloc(4)
  size.writeUInt32BE(bytes.length)
  const frame = Buffer.concat([Buffer.from('zINSTREAM\0'), size, bytes, Buffer.alloc(4)])
  const reply = await readClamdReply(frame, port, end)
  if (reply === 'stream: OK\0') return 'clean'
  if (/^stream: [!-~][ -~]* FOUND\0$/.test(reply)) return 'unsafe'
  throw unavailable()
}
