import { createServer } from 'node:net'

const command = Buffer.from('zINSTREAM\0')
const versionCommand = Buffer.from('zVERSION\0')

export function clamdVersion(date = new Date()) {
  const [weekday, day, month, year, time] = date.toUTCString().split(' ')
  return `ClamAV 1.4.3/27844/${weekday.slice(0, 3)} ${month} ${day} ${time} ${year}\0`
}

// Decode the command and each big-endian chunk before returning a verdict.
// TCP fragmentation is independent of the application's INSTREAM chunk sizes.
function readSubmission(frame) {
  if (frame.length < command.length) return
  if (!frame.subarray(0, command.length).equals(command)) throw new Error('Unexpected scanner command')
  const chunks = []
  let offset = command.length
  while (offset + 4 <= frame.length) {
    const length = frame.readUInt32BE(offset)
    offset += 4
    if (!length) {
      if (offset !== frame.length) throw new Error('Unexpected bytes after scan')
      return Buffer.concat(chunks)
    }
    if (offset + length > frame.length) return
    chunks.push(frame.subarray(offset, offset + length))
    offset += length
  }
}

export async function startLoopbackClamd(respond = (socket, state) => socket.end(state.reply)) {
  const scanner = { connections: 0, submissions: [], reply: 'stream: OK\0', versionQueries: 0, versionReply: '' }
  const active = new Set()
  const server = createServer(socket => {
    scanner.connections++
    active.add(socket)
    socket.once('close', () => active.delete(socket))
    socket.on('error', () => socket.destroy())
    let frame = Buffer.alloc(0)
    socket.on('data', chunk => {
      frame = Buffer.concat([frame, chunk])
      if (frame.length > 64 * 1024) return socket.destroy()
      try {
        if (frame.equals(versionCommand)) {
          scanner.versionQueries++
          return socket.end(scanner.versionReply)
        }
        const bytes = readSubmission(frame)
        if (bytes) {
          scanner.submissions.push(bytes)
          respond(socket, scanner)
        }
      } catch { socket.destroy() }
    })
  })
  await new Promise((resolve, reject) => server.once('error', reject).listen(0, '127.0.0.1', resolve))
  scanner.port = server.address().port
  scanner.close = () => new Promise((resolve, reject) => {
    server.close(error => error ? reject(error) : resolve())
    for (const socket of active) socket.destroy()
  })
  return scanner
}
