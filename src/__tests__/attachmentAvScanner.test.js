import { afterEach, expect, jest, test } from '@jest/globals'
import { scanAttachmentInEu } from '../services/attachmentAvScanner.js'

const bytes = Buffer.from('synthetic attachment')
const apiKey = 'synthetic-test-key'
const failure = 'Inbound attachment screening unavailable.'

afterEach(() => jest.restoreAllMocks())

test.each([['clean', 'clean'], ['infected', 'unsafe']])('maps %s from the fixed EU endpoint', async (status, verdict) => {
  const fetchMock = jest.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({ status, size: bytes.length })))
  await expect(scanAttachmentInEu(bytes, apiKey)).resolves.toBe(verdict)
  expect(fetchMock).toHaveBeenCalledWith('https://eu.developer.attachmentav.com/v1/scan/sync/binary',
    expect.objectContaining({
      method: 'POST', redirect: 'error', signal: expect.any(AbortSignal), body: bytes,
      headers: { 'content-type': 'application/octet-stream', 'x-api-key': apiKey },
    }))
})

test.each([
  [200, '{"status":"no"}'],
  [200, '{"status":"clean","size":1}'],
  [200, '{"status":"other"}'],
  [200, '{'],
  [200, ' '.repeat(4097)],
  [302, ''],
  [429, ''],
  [503, ''],
])('fails closed for status %s and invalid verdict or response', async (status, body) => {
  jest.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(body, { status }))
  await expect(scanAttachmentInEu(bytes, apiKey)).rejects.toThrow(failure)
})

test('suppresses upstream errors and rejects oversized files before sending', async () => {
  const fetchMock = jest.spyOn(globalThis, 'fetch').mockRejectedValue(new Error(apiKey))
  await expect(scanAttachmentInEu(Buffer.alloc(16385), apiKey)).rejects.toThrow(failure)
  expect(fetchMock).not.toHaveBeenCalled()
  await expect(scanAttachmentInEu(bytes, apiKey)).rejects.toThrow(new Error(failure))
})

test('fails closed on a deadline and releases the scan slot', async () => {
  const fetchMock = jest.spyOn(globalThis, 'fetch').mockRejectedValueOnce(new DOMException('deadline', 'TimeoutError'))
    .mockResolvedValueOnce(new Response('{"status":"clean"}'))
  await expect(scanAttachmentInEu(bytes, apiKey)).rejects.toThrow(failure)
  await expect(scanAttachmentInEu(bytes, apiKey)).resolves.toBe('clean')
  expect(fetchMock).toHaveBeenCalledTimes(2)
})

test('bounds concurrent scans and releases slots when responses arrive', async () => {
  const resolveScans = []
  const fetchMock = jest.spyOn(globalThis, 'fetch').mockImplementation(() => new Promise(resolve => resolveScans.push(resolve)))
  const first = scanAttachmentInEu(bytes, apiKey)
  const second = scanAttachmentInEu(bytes, apiKey)
  try {
    await expect(scanAttachmentInEu(bytes, apiKey)).rejects.toThrow(failure)
    expect(fetchMock).toHaveBeenCalledTimes(2)
  } finally {
    for (const resolve of resolveScans) resolve(new Response('{"status":"clean"}'))
    await Promise.all([first, second])
  }
})
