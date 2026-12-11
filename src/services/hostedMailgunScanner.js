import { spawn } from 'node:child_process'
import { mkdtemp, open, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { isHostedMailgunWindowOpen } from '../config/mailgunDevWindow.js'

const databaseDirectory = '/var/lib/vmf-clamav'
const maxDefinitionAge = 48 * 60 * 60 * 1000

function canStart(settings, signal) {
  const limit = process.constrainedMemory()
  return !signal.aborted && isHostedMailgunWindowOpen(settings)
    && process.platform === 'linux' && limit >= 4_000_000_000 && limit <= 4 * 1024 ** 3
}

async function dailyDefinitionExpiry() {
  // FreshClam downloads signed CVD snapshots. Use the vendor's build timestamp,
  // since the local file's modification date can change during a restart.
  const file = await open(join(databaseDirectory, 'daily.cvd'), 'r')
  try {
    const header = Buffer.alloc(512)
    const { bytesRead } = await file.read(header, 0, header.length, 0)
    const fields = header.toString('ascii').trim().split(':')
    if (bytesRead !== 512 || fields[0] !== 'ClamAV-VDB' || !/^\d{10}$/.test(fields[8])) return 0
    const builtAt = Number(fields[8]) * 1000
    return builtAt <= Date.now() ? builtAt + maxDefinitionAge : 0
  } finally {
    await file.close()
  }
}

function runForeground(program, config, signal) {
  signal.throwIfAborted()
  return new Promise((resolve, reject) => {
    // FreshClam can fork a signature validator. Give each command its own
    // process group so expiry and API shutdown stop that validator as well.
    const child = spawn(program, [`--config-file=${config}`], {
      detached: true,
      env: { TZ: 'UTC', LANG: 'C', PATH: '/usr/bin:/bin' },
      stdio: 'ignore',
    })
    function terminate(signalName) {
      if (!child.pid) return
      try {
        process.kill(-child.pid, signalName)
      } catch (error) {
        if (error.code !== 'ESRCH') throw error
      }
    }
    const kill = () => terminate('SIGKILL')
    let escalation
    const stop = () => {
      terminate('SIGTERM')
      escalation = setTimeout(kill, 1500).unref()
    }
    process.once('exit', kill)
    signal.addEventListener('abort', stop, { once: true })
    child.once('error', reject)
    child.once('close', (code) => {
      // If the group leader obeyed SIGTERM first, reap any remaining worker.
      if (signal.aborted) kill()
      clearTimeout(escalation)
      signal.removeEventListener('abort', stop)
      process.removeListener('exit', kill)
      if (code === 0 || signal.aborted) resolve()
      else reject(new Error('Hosted scanner process unavailable.'))
    })
  })
}

export async function runHostedMailgunScanner(settings, shutdown) {
  if (!canStart(settings, shutdown)) return
  const lease = new AbortController()
  const signal = AbortSignal.any([shutdown, lease.signal])
  const expire = deadline => setTimeout(() => lease.abort(), Math.max(0, deadline - Date.now())).unref()
  const windowEnd = Date.parse(settings.MAILGUN_DEV_RECEIVING_UNTIL)
  const leaseTimer = expire(windowEnd)
  let definitionTimer
  let directory
  try {
    directory = await mkdtemp('/tmp/vmf-clamav-')
    const updaterConfig = join(directory, 'freshclam.conf')
    const scannerConfig = join(directory, 'clamd.conf')
    await writeFile(updaterConfig, [
      `DatabaseDirectory ${databaseDirectory}`, 'DatabaseOwner node', 'DatabaseMirror database.clamav.net',
      'ScriptedUpdates no', 'TestDatabases yes', 'MaxAttempts 1', '',
    ].join('\n'), { mode: 0o600 })
    await writeFile(scannerConfig, [
      `DatabaseDirectory ${databaseDirectory}`, `TemporaryDirectory ${directory}`, 'Foreground yes',
      'TCPAddr 127.0.0.1', `TCPSocket ${settings.INBOUND_EMAIL_CLAMD_PORT}`, 'OfficialDatabaseOnly yes',
      'StreamMaxLength 16K', 'MaxThreads 1', 'MaxQueue 4', 'MaxConnectionQueueLength 4',
      'CommandReadTimeout 3', 'ReadTimeout 3', 'ConcurrentDatabaseReload no', 'ExitOnOOM yes', '',
    ].join('\n'), { mode: 0o600 })
    if (!canStart(settings, signal)) return
    await runForeground('/usr/bin/freshclam', updaterConfig, signal)
    if (!canStart(settings, signal)) return
    const definitionEnd = await dailyDefinitionExpiry()
    if (definitionEnd <= Date.now()) throw new Error('Fresh official scanner definitions unavailable.')
    if (!canStart(settings, signal)) return
    definitionTimer = expire(definitionEnd)
    await runForeground('/usr/sbin/clamd', scannerConfig, signal)
    if (!signal.aborted) throw new Error('Hosted scanner stopped during the receiving window.')
  } finally {
    clearTimeout(leaseTimer)
    clearTimeout(definitionTimer)
    if (directory) await rm(directory, { recursive: true, force: true })
  }
}
