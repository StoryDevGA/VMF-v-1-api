import { fork } from 'node:child_process'
import { once } from 'node:events'
import { mkdtemp, rmdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// Run the mounted API in fresh Node memory. The parent owns the fixture
// database and scanner, which remain running between receiver lifetimes.
async function serve() {
  const disconnected = once(process, 'disconnect')
  const [config] = await Promise.race([once(process, 'message'), disconnected])
  if (!config) return
  const { mongoUri, policy, scannerPort, jwtSecret, jwtRefreshSecret, auditSecret } = config
  if (process.env.NODE_ENV !== 'test' || !/^mongodb:\/\/127\.0\.0\.1:\d+\/test\?replicaSet=[\w-]+$/.test(mongoUri)) {
    throw new Error('An isolated loopback test replica is required.')
  }
  Object.assign(process.env, { MONGODB_URI: mongoUri, JWT_SECRET: jwtSecret, JWT_REFRESH_SECRET: jwtRefreshSecret,
    AUDIT_SIGNATURE_SECRET: auditSecret, INBOUND_EMAIL_CLAMD_PORT: String(scannerPort) })
  const { default: mongoose } = await import('mongoose')
  mongoose.set('autoCreate', false)
  mongoose.set('autoIndex', false)
  let server
  try {
    await mongoose.connect(mongoUri, { serverSelectionTimeoutMS: 5000 })
    const { default: app } = await import('../../app.js')
    app.locals.inboundEmailFixture = policy
    server = app.listen(0, '127.0.0.1')
    await once(server, 'listening')
    if (process.connected) process.send({ pid: process.pid, port: server.address().port })
    await disconnected
  } finally {
    if (server?.listening) {
      const closed = once(server, 'close')
      server.close()
      server.closeAllConnections()
      await closed
    }
    await mongoose.disconnect()
  }
}

export async function startInboundEmailBackend(config) {
  // env.js looks up .env.test relative to cwd. Keep workstation configuration
  // and parent process flags out of both API instances.
  const cwd = await mkdtemp(join(tmpdir(), 'inbound-email-api-'))
  const env = { NODE_ENV: 'test', APP_ENV: 'development', REDIS_REQUIRED: 'false', LOG_LEVEL: 'silent' }
  for (const key of ['SystemRoot', 'TEMP', 'TMP', 'TMPDIR']) {
    if (process.env[key]) env[key] = process.env[key]
  }
  let child
  try {
    child = fork(new URL(import.meta.url), ['--receive-test-email'], {
      cwd, env, execArgv: [], stdio: ['ignore', 'ignore', 'ignore', 'ipc'], windowsHide: true,
    })
  } catch (error) {
    await rmdir(cwd)
    throw error
  }
  // On Windows an explicit IPC disconnect can deliver 'exit' without 'close'
  // when stdout and stderr are ignored. Wait for the process itself.
  const exited = new Promise(resolve => {
    child.once('exit', (code, signal) => resolve({ code, signal }))
    child.once('error', () => { if (!child.pid) resolve({ code: null, signal: 'spawn error' }) })
  })
  let stopping
  const stop = () => {
    stopping ??= (async () => {
      const deadline = setTimeout(() => child.kill('SIGKILL'), 5000)
      try {
        if (child.connected) child.disconnect()
        return (await exited).code
      } finally {
        clearTimeout(deadline)
        await rmdir(cwd)
      }
    })()
    return stopping
  }
  try {
    const ready = once(child, 'message', { signal: AbortSignal.timeout(20000) })
    child.send(config)
    const [message] = await Promise.race([ready, exited.then(({ code, signal }) => {
      throw new Error(`Test backend exited before listening (${signal || code}).`)
    })])
    if (message.pid !== child.pid || !Number.isInteger(message.port) || message.port < 1 || message.port > 65535) {
      throw new Error('Test backend did not announce a loopback listener.')
    }
    return { origin: `http://127.0.0.1:${message.port}`, pid: child.pid, stop }
  } catch (error) {
    await stop()
    throw error
  }
}

if (process.send && process.argv[2] === '--receive-test-email') {
  // Imported application modules can own timers. Exit only after the server
  // and database connection have finished closing.
  serve().then(() => process.exit(0), () => process.exit(1))
}
