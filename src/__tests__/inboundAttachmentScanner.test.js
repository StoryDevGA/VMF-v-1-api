import { inboundAttachmentByteLimit, scanInboundAttachment } from '../services/inboundAttachmentScanner.js'
import { clamdVersion, startLoopbackClamd } from './fixtures/loopbackClamd.js'

const sample = Buffer.from('Quarterly review notes — café.')
const unavailable = 'Inbound attachment screening unavailable.'

async function withPeer(bytes, respond, run) {
  const peer = await startLoopbackClamd(respond)
  try {
    await run(scanInboundAttachment(bytes, peer.port))
    expect(peer.submissions).toEqual([bytes])
    expect(peer.versionQueries).toBe(0)
  } finally {
    await peer.close()
  }
}

test('streams the maximum permitted file and accepts a fragmented clean reply', async () => {
  const bytes = Buffer.alloc(inboundAttachmentByteLimit, 'a')
  await withPeer(bytes, socket => {
    socket.write('stream: O')
    setImmediate(() => socket.end('K\0'))
  }, result => expect(result).resolves.toBe('clean'))
})

test('recognizes a single complete detection for the exact UTF-8 bytes', async () => {
  await withPeer(sample, socket => socket.end('stream: Local.Test.UNOFFICIAL FOUND\0'),
    result => expect(result).resolves.toBe('unsafe'))
})

test('hosted screening checks definition freshness separately before every INSTREAM request', async () => {
  const peer = await startLoopbackClamd()
  try {
    peer.versionReply = clamdVersion(new Date(Date.now() - 47 * 3600_000))
    const scan = () => scanInboundAttachment(sample, peer.port, { requireCurrentDefinitions: true })
    await expect(scan()).resolves.toBe('clean')
    peer.reply = 'stream: Local.Test.UNOFFICIAL FOUND\0'
    await expect(scan()).resolves.toBe('unsafe')
    expect(peer.versionQueries).toBe(2)
    expect(peer.connections).toBe(4)
    expect(peer.submissions).toEqual([sample, sample])
  } finally { await peer.close() }
})

test('hosted screening refuses old, future, malformed or unavailable definitions before sending any bytes', async () => {
  const peer = await startLoopbackClamd()
  try {
    const now = Date.now()
    const replies = [clamdVersion(new Date(now - 49 * 3600_000)), clamdVersion(new Date(now + 60_000)), '',
      'ClamAV 1.4.3\0', 'ClamAV 1.4.3/27844/unknown\0', clamdVersion().slice(0, -1), clamdVersion() + clamdVersion()]
    for (const reply of replies) {
      peer.versionReply = reply
      await expect(scanInboundAttachment(sample, peer.port, { requireCurrentDefinitions: true })).rejects.toThrow(unavailable)
    }
    expect(peer.versionQueries).toBe(replies.length)
    expect(peer.connections).toBe(replies.length)
    expect(peer.submissions).toEqual([])
  } finally { await peer.close() }
})

test.each([
  ['EOF without a verdict', ''],
  ['unterminated clean', 'stream: OK'],
  ['engine error', 'stream: read failure ERROR\0'],
  ['an unknown verdict', 'stream: UNKNOWN\0'],
  ['an empty detection name', 'stream:  FOUND\0'],
  ['malformed high bytes', Buffer.from([0xff, 0x00])],
  ['an overlong response', 'x'.repeat(1024) + '\0'],
])('fails closed on %s', async (_reason, reply) => {
  await withPeer(sample, socket => socket.end(reply), result => expect(result).rejects.toThrow(unavailable))
})

test('rejects a clean record followed by another record in a later packet', async () => {
  await withPeer(sample, socket => {
    socket.write('stream: OK\0')
    setTimeout(() => socket.end('stream: Local.Test FOUND\0'), 15)
  }, result => expect(result).rejects.toThrow(unavailable))
})

test('an active connection cannot extend the overall deadline by sending partial replies', async () => {
  await withPeer(sample, socket => {
    const heartbeat = setInterval(() => socket.write('x'), 100)
    socket.once('close', () => clearInterval(heartbeat))
  }, result => expect(result).rejects.toThrow(unavailable))
}, 6000)

test('rejects missing, ambiguous and out-of-range configuration and out-of-bounds byte inputs', async () => {
  for (const port of [undefined, '', '127.0.0.1:3310', '3310abc', '65536', 0, -1]) {
    await expect(scanInboundAttachment(sample, port)).rejects.toThrow(unavailable)
  }
  for (const bytes of [Buffer.alloc(0), Buffer.alloc(inboundAttachmentByteLimit + 1), 'text']) {
    await expect(scanInboundAttachment(bytes, 1)).rejects.toThrow(unavailable)
  }
})
