import { EventEmitter } from 'node:events'
import { jest } from '@jest/globals'

const spawn = jest.fn()
const mkdtemp = jest.fn()
const open = jest.fn()
const rm = jest.fn()
const writeFile = jest.fn()
jest.unstable_mockModule('node:child_process', () => ({ spawn }))
jest.unstable_mockModule('node:fs/promises', () => ({ mkdtemp, open, rm, writeFile }))
const { runHostedMailgunScanner } = await import('../services/hostedMailgunScanner.js')

const tick = () => new Promise(resolve => setImmediate(resolve))
const children = new Map()
const platform = Object.getOwnPropertyDescriptor(process, 'platform')
let settings
let shutdown
let definitionDate
let limit
let kill

beforeEach(() => {
  jest.clearAllMocks()
  jest.useFakeTimers({ doNotFake: ['setImmediate', 'nextTick', 'performance'] })
  Object.defineProperty(process, 'platform', { ...platform, value: 'linux' })
  limit = jest.spyOn(process, 'constrainedMemory').mockReturnValue(4 * 1024 ** 3)
  children.clear()
  kill = jest.spyOn(process, 'kill').mockImplementation((group, signal) => {
    if (signal === 'SIGTERM') setImmediate(() => children.get(-group).emit('close', null))
    return true
  })
  spawn.mockImplementation(() => {
    const child = new EventEmitter()
    child.pid = 101 + children.size
    children.set(child.pid, child)
    return child
  })
  definitionDate = Date.now() - 3600_000
  open.mockResolvedValue({
    read: async buffer => {
      buffer.fill(' ')
      buffer.write(`ClamAV-VDB:date:1:1:1:checksum:signature:builder:${Math.floor(definitionDate / 1000)}`)
      return { bytesRead: buffer.length }
    },
    close: async () => {},
  })
  mkdtemp.mockResolvedValue('/tmp/vmf-clamav-test')
  writeFile.mockResolvedValue()
  rm.mockResolvedValue()
  shutdown = new AbortController()
  settings = {
    RENDER: 'true', RENDER_SERVICE_TYPE: 'web', RENDER_SERVICE_ID: 'srv-d55v00ur433s73ds2gb0',
    IS_PULL_REQUEST: 'false', APP_ENV: 'development', NODE_ENV: 'production',
    MAILGUN_DEV_RECEIVING_ENABLED: 'true', MAILGUN_DEV_ADDRESS_ID: 'a'.repeat(64),
    MAILGUN_DEV_INGESTION_ACTOR_ID: 'b'.repeat(24), MAILGUN_DEV_WEBHOOK_SIGNING_KEY: 'c'.repeat(32),
    INBOUND_EMAIL_CLAMD_PORT: '3310', MAILGUN_DEV_RECEIVING_UNTIL: new Date(Date.now() + 60_000).toISOString(),
  }
})

afterEach(() => {
  Object.defineProperty(process, 'platform', platform)
  jest.useRealTimers()
  jest.restoreAllMocks()
})

test.each([0, 512 * 1024 ** 2, 3_999_999_999, 4 * 1024 ** 3 + 1])(
  'does no filesystem, updater or engine work under a %d byte limit', async bytes => {
    limit.mockReturnValue(bytes)
    await runHostedMailgunScanner(settings, shutdown.signal)
    expect(mkdtemp).not.toHaveBeenCalled()
    expect(spawn).not.toHaveBeenCalled()
  },
)

test('stays off on a different service with sufficient capacity', async () => {
  settings.RENDER_SERVICE_ID = 'another-service'
  await runHostedMailgunScanner(settings, shutdown.signal)
  expect(mkdtemp).not.toHaveBeenCalled()
  expect(spawn).not.toHaveBeenCalled()
})

test('stops at updater failure before opening any existing signature or starting clamd', async () => {
  const done = runHostedMailgunScanner(settings, shutdown.signal)
  await tick()
  children.get(101).emit('close', 1)
  await expect(done).rejects.toThrow('unavailable')
  expect(open).not.toHaveBeenCalled()
  expect(spawn).toHaveBeenCalledTimes(1)
  expect(rm).toHaveBeenCalledWith('/tmp/vmf-clamav-test', { recursive: true, force: true })
})

test.each([-49 * 3600_000, 3600_000])('rejects an outdated or future daily build (%d ms)', async offset => {
  definitionDate = Date.now() + offset
  const done = runHostedMailgunScanner(settings, shutdown.signal)
  await tick()
  children.get(101).emit('close', 0)
  await expect(done).rejects.toThrow('definitions unavailable')
  expect(spawn).toHaveBeenCalledTimes(1)
})

test('checks the memory limit again after the update', async () => {
  const done = runHostedMailgunScanner(settings, shutdown.signal)
  await tick()
  limit.mockReturnValue(512 * 1024 ** 2)
  children.get(101).emit('close', 0)
  await done
  expect(spawn).toHaveBeenCalledTimes(1)
})

test('expiry during signature download terminates the updater before clamd starts', async () => {
  const done = runHostedMailgunScanner(settings, shutdown.signal)
  await tick()
  jest.advanceTimersByTime(60_000)
  await done
  expect(kill).toHaveBeenCalledWith(-101, 'SIGTERM')
  expect(spawn).toHaveBeenCalledTimes(1)
  expect(open).not.toHaveBeenCalled()
})

test.each(['shutdown', 'window expiry', 'signature expiry'])('stops only the active scanner at %s', async reason => {
  if (reason === 'signature expiry') definitionDate = Date.now() - 48 * 3600_000 + 5000
  const done = runHostedMailgunScanner(settings, shutdown.signal)
  await tick()
  children.get(101).emit('close', 0)
  await tick()
  expect(spawn.mock.calls.map(call => call[0])).toEqual(['/usr/bin/freshclam', '/usr/sbin/clamd'])
  for (const [, , options] of spawn.mock.calls) {
    expect(options.env).toEqual({ TZ: 'UTC', LANG: 'C', PATH: '/usr/bin:/bin' })
    expect(options.detached).toBe(true)
  }
  const config = writeFile.mock.calls[1][1]
  expect(config).toContain('TCPAddr 127.0.0.1\nTCPSocket 3310\n')
  expect(config).toContain('OfficialDatabaseOnly yes\n')
  if (reason === 'shutdown') shutdown.abort()
  else jest.advanceTimersByTime(reason === 'window expiry' ? 60_000 : 5000)
  await done
  expect(kill).toHaveBeenCalledWith(-102, 'SIGTERM')
  expect(kill).not.toHaveBeenCalledWith(-101, expect.anything())
})
