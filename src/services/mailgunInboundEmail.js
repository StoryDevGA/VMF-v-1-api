import { createHmac, timingSafeEqual } from 'node:crypto'
import { z } from 'zod'
import { mailgunCheckError } from './mailgunReceiveDiagnostics.js'
import { decodeInboundAttachmentBytes, emailDigest, inboundEmailDevDomain, rejectEmail } from './inboundEmailService.js'
export const mailgunEnvelopeLimit = 64 * 1024

const text = (value, max) => typeof value === 'string' && value.trim().length > 0 && value.length <= max
const singleLine = (value, max) => text(value, max)
  && Array.from(value).every(character => character >= ' ' && character !== '\u007f')
const textBytes = bytes => {
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes) } catch { throw rejectEmail() }
}

// Mailgun Routes JSON mode signs the timestamp followed by the exact HTTP body.
// A delivery may retry over eight hours. A timestamp more than one minute ahead is invalid.
export function verifyMailgunJson(raw, timestamp, signature, key, now = Date.now()) {
  if (!Buffer.isBuffer(raw) || raw.length > mailgunEnvelopeLimit || !/^\d{10}$/.test(timestamp)
    || typeof signature !== 'string' || !/^[a-f\d]{64}$/i.test(signature)) throw rejectEmail()
  const age = Math.floor(now / 1000) - Number(timestamp)
  if (age < -60 || age > 8 * 60 * 60) throw rejectEmail()
  const expected = createHmac('sha256', key).update(timestamp).update(raw).digest()
  if (!timingSafeEqual(expected, Buffer.from(signature, 'hex'))) throw rejectEmail()
  let form
  try { form = JSON.parse(textBytes(raw)) } catch { throw rejectEmail() }
  if (!form || Array.isArray(form) || typeof form !== 'object') throw rejectEmail()
  return form
}

function messageHeaders(form, fixture = false) {
  const headers = form['message-headers']
  if (!Array.isArray(headers) || headers.length > 100 || !headers.every(pair => Array.isArray(pair)
    && pair.length === 2 && singleLine(pair[0], 96)
    && (fixture ? singleLine(pair[1], 2048) : typeof pair[1] === 'string' && pair[1].length <= 8192))) throw rejectEmail()
  return headers
}

function headerValue(headers, name) {
  const matching = headers.filter(([key]) => key.toLowerCase() === name)
  if (!matching.length) return undefined
  if (matching.length !== 1 || !singleLine(matching[0][1], 2048)) throw rejectEmail()
  return matching[0][1]
}

function messageFromForm(form, headers, native = false) {
  const messageId = headerValue(headers, 'message-id')
  const date = new Date(headerValue(headers, 'date'))
  const body = form['body-plain']
  if (!singleLine(messageId, 255) || !/^<[^<>\s]+@[^<>\s]+>$/.test(messageId) || !Number.isFinite(date.getTime())
    || !singleLine(form.subject, 240) || !text(body, 4000)
    || !Array.isArray(form.attachments) || form.attachments.length !== 1) throw rejectEmail()
  const file = form.attachments[0]
  const type = file?.['content-type']
  const plainText = native ? typeof type === 'string' && type.length <= 100
    && /^[ \t]*text\/plain(?:[ \t]*;[ \t]*charset[ \t]*=[ \t]*(?:utf-8|"utf-8"))?[ \t]*$/i.test(type)
    && !/[\r\n]/.test(type) : type === 'text/plain'
  if (!file || !singleLine(file.filename, 100) || !/^[a-z0-9][\w .-]*\.txt$/i.test(file.filename)
    || !plainText) throw rejectEmail()
  const bytes = decodeInboundAttachmentBytes(file.content)
  const attachmentText = textBytes(bytes)
  if (!attachmentText.trim() || attachmentText.includes('\0')) throw rejectEmail()
  return { recipient: form.recipient, sender: form.sender, messageId, sentAt: date.toISOString(),
    subject: form.subject, body, attachment: { fileName: file.filename, mimeType: 'text/plain',
      contentBase64: file.content, sizeBytes: bytes.length, sha256: emailDigest(bytes) } }
}

const recipientDomain = (value, test = false) => singleLine(value, 254)
  && (test ? /^test-p-[a-f0-9]{32}@([a-z0-9.-]+)$/ : /^dev-p-[a-f0-9]{32}@([a-z0-9.-]+)$/).exec(value)?.[1]

export function normalizeInboundFixture(form, policy) {
  const domain = recipientDomain(form.recipient)
  if (!policy || !(domain === 'evidence.invalid' || domain === inboundEmailDevDomain && domain === policy.recipientDomain)
    || !singleLine(form.sender, 254) || !/^[\w.+-]+@[a-z0-9.-]+\.invalid$/i.test(form.sender)) throw rejectEmail()
  const message = messageFromForm(form, messageHeaders(form, true))
  if (emailDigest(message.body) !== policy.bodySha256 || message.attachment.sha256 !== policy.attachmentSha256) throw rejectEmail()
  return message
}

const smtpSender = z.email().max(254)

export function normalizeMailgunDelivery(form, expectedDomain = inboundEmailDevDomain) {
  if (recipientDomain(form.recipient, expectedDomain !== inboundEmailDevDomain) !== expectedDomain || !smtpSender.safeParse(form.sender).success) throw rejectEmail()
  const headers = messageHeaders(form)
  const flag = headerValue(headers, 'x-mailgun-sflag')?.trim().toLowerCase()
  if (flag !== undefined && flag !== 'no') throw rejectEmail()
  const score = headerValue(headers, 'x-mailgun-sscore')?.trim()
  if (score === undefined) throw mailgunCheckError('spam_assessment', 'Mailgun spam assessment unavailable.')
  if (!/^[+-]?(?:\d+(?:\.\d+)?|\.\d+)$/.test(score) || !Number.isFinite(Number(score))) throw rejectEmail()
  const spf = headerValue(headers, 'x-mailgun-spf')?.trim().toLowerCase()
  const dkim = headerValue(headers, 'x-mailgun-dkim-check-result')?.trim().toLowerCase()
  if (spf !== undefined && !['pass', 'neutral', 'fail', 'softfail'].includes(spf)
    || dkim !== undefined && !['pass', 'fail'].includes(dkim)) throw rejectEmail()
  return { message: messageFromForm(form, headers, true),
    mailgun: { spamScore: Number(score), ...(spf ? { spf } : {}), ...(dkim ? { dkim } : {}) } }
}
