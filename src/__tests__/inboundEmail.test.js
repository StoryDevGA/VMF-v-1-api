import { createHmac, randomUUID } from 'node:crypto'
import { afterEach, jest } from '@jest/globals'
import request from 'supertest'
import app from '../app.js'
import FrameworkPackage from '../models/FrameworkPackage.js'
import { retainedInboundEmailMaterial } from '../services/inboundEmailMaterial.js'
import { readCustomerResearchDeclaration } from '../services/customerSuppliedResearchContract.js'
import { sanitizeRequestHeaders } from '../middleware/requestLogger.js'
import { buildInboundEmailContribution, emailDigest } from '../services/inboundEmailService.js'
import { buildDiscoveryEvidencePack } from '../services/runtimeStateMutationService.js'
import { verifyMailgunJson, normalizeInboundFixture, normalizeMailgunDelivery } from '../services/mailgunInboundEmail.js'
import { normalizeDiscoveryEvidenceObjects } from '../services/discoveryIntelligenceService.js'

const timestamp = '1800000000'
const key = 'synthetic-signed-fixture-key-1234567890'
const attachment = Buffer.from('The review team needs a record of how long the current purchasing process takes.')
const body = 'The team requires a clear procurement timeline.'
const policy = { signingKey: key, bodySha256: emailDigest(body), attachmentSha256: emailDigest(attachment) }
const envelope = {
  recipient: 'dev-p-0123456789abcdef0123456789abcdef@evidence.invalid', sender: 'submitter@fixture.invalid',
  subject: 'Procurement evidence', 'body-plain': body,
  'message-headers': [['Message-ID', '<receipt@fixture.invalid>'], ['Date', 'Thu, 10 Dec 2026 10:00:00 GMT']],
  attachments: [{ filename: 'notes.txt', 'content-type': 'text/plain', content: attachment.toString('base64') }],
}
const raw = Buffer.from(JSON.stringify(envelope, null, 2))
const signature = createHmac('sha256', key).update(timestamp).update(raw).digest('hex')
const verify = (bytes = raw, time = timestamp, signed = signature, offsetSeconds = 0) =>
  verifyMailgunJson(bytes, time, signed, key, (Number(timestamp) + offsetSeconds) * 1000)

describe('Mailgun Dev JSON forwarding contract', () => {
  const native = { ...envelope, sender: 'buyer@example.com',
    recipient: 'dev-p-0123456789abcdef0123456789abcdef@inbound-dev.storylineos.com',
    'message-headers': [...envelope['message-headers'], ['X-Mailgun-Sscore', '-0.25'],
      ['Received', 'by upstream.example.com\r\n with SMTP']] }
  const file = native.attachments[0]
  const appendedHeader = (name, value) => ({ ...native, 'message-headers': [...native['message-headers'], [name, value]] })

  it('accepts bounded native content without fixture pins and preserves only reported assessment fields', () => {
    const normalized = normalizeMailgunDelivery(native)
    expect(normalized.mailgun).toEqual({ spamScore: -0.25 })
    expect(normalized.message).toMatchObject({ sender: native.sender, recipient: native.recipient, body,
      attachment: { fileName: file.filename, sha256: emailDigest(attachment), sizeBytes: attachment.length } })
    const assessed = normalizeMailgunDelivery({ ...native, 'message-headers': [...native['message-headers'],
      ['X-Mailgun-Spf', 'SoftFail'], ['X-Mailgun-Dkim-Check-Result', 'Fail']] })
    expect(assessed.mailgun).toEqual({ spamScore: -0.25, spf: 'softfail', dkim: 'fail' })
  })

  it.each([
    ['missing envelope recipient', { ...native, recipient: '', To: native.recipient }],
    ['display name as SMTP sender', { ...native, sender: 'Buyer <buyer@example.com>' }],
    ['ambiguous Message-ID', appendedHeader('message-id', '<second@example.com>')],
    ['ambiguous score', appendedHeader('x-mailgun-sscore', '0')],
    ['non-numeric score', { ...native, 'message-headers': [...envelope['message-headers'], ['X-Mailgun-Sscore', 'Infinity']] }],
    ['invalid SPF result', appendedHeader('X-Mailgun-Spf', 'unknown value')],
    ['invalid DKIM result', appendedHeader('X-Mailgun-Dkim-Check-Result', 'unknown value')],
    ['ambiguous SPF result', { ...native, 'message-headers': [...native['message-headers'],
      ['X-Mailgun-Spf', 'Pass'], ['x-mailgun-spf', 'Fail']] }],
    ['spam flag', appendedHeader('X-Mailgun-Sflag', 'Yes')],
    ['body without attachment', { ...native, attachments: [] }],
    ['multiple attachments', { ...native, attachments: [file, file] }],
    ['unsupported file', { ...native, attachments: [{ ...file, filename: 'notes.pdf' }] }],
    ['malformed Base64', { ...native, attachments: [{ ...file, content: file.content + '!' }] }],
    ['invalid UTF-8', { ...native, attachments: [{ ...file, content: '/w==' }] }],
    ['binary text', { ...native, attachments: [{ ...file, content: 'AA==' }] }],
    ['oversized attachment', { ...native, attachments: [{ ...file, content: Buffer.alloc(16385, 65).toString('base64') }] }],
  ])('permanently rejects %s', (_name, form) => {
    expect(() => normalizeMailgunDelivery(form)).toThrow(expect.objectContaining({ inboundRejection: true }))
  })
  it('treats a missing spam assessment as a retryable service failure', () => {
    expect(() => normalizeMailgunDelivery({ ...native, 'message-headers': envelope['message-headers'] }))
      .toThrow('Mailgun spam assessment unavailable.')
  })

  it('canonicalizes equivalent native UTF-8 TXT media types while preserving fixture pins', () => {
    const expected = normalizeMailgunDelivery(native)
    for (const type of ['Text/Plain', 'text/plain; charset=UTF-8', 'TEXT/plain ; Charset = "utf-8"']) {
      const attachments = [{ ...file, 'content-type': type }]
      expect(normalizeMailgunDelivery({ ...native, attachments })).toEqual(expected)
      expect(() => normalizeInboundFixture({ ...envelope, attachments }, policy)).toThrow()
    }
    for (const type of ['text/plain; charset=latin1', 'text/plain; boundary=x', 'text/plain; charset="utf-8',
      'text/plain; charset=utf-8; charset=utf-8', 'text/plain\r\n']) {
      expect(() => normalizeMailgunDelivery({ ...native, attachments: [{ ...file, 'content-type': type }] })).toThrow()
    }
  })
})

describe('local inbound email checkpoint', () => {
  afterEach(() => jest.restoreAllMocks())
  it('keeps the normal mounted route closed without operator fixture configuration', async () => {
    await request(app).post('/api/v1/inbound-email/json').type('application/json').send(raw.toString()).expect(404)
  })
  it('verifies the original JSON bytes and extracts a parent message and its one permitted TXT file', () => {
    const actual = normalizeInboundFixture(verify(), policy)
    expect(actual).toMatchObject({ recipient: envelope.recipient, messageId: '<receipt@fixture.invalid>', body,
      sender: envelope.sender, attachment: { fileName: 'notes.txt', sha256: emailDigest(attachment) } })
  })
  it('rejects a reserialized message, stale or future timestamp, and invalid signing header', () => {
    expect(() => verify(Buffer.from(JSON.stringify(envelope)))).toThrow()
    expect(() => verify(raw, timestamp, signature, 28801)).toThrow()
    expect(() => verify(raw, timestamp, signature, -61)).toThrow()
    expect(() => verify(raw, timestamp, 'not a signature')).toThrow()
  })
  it('requires a unique message identifier, the envelope recipient, and exact permitted body and attachment', () => {
    for (const changed of [
      { ...envelope, 'message-headers': [...envelope['message-headers'], ['Message-ID', '<other@fixture.invalid>']] },
      { ...envelope, recipient: undefined, To: envelope.recipient },
      { ...envelope, 'body-plain': 'other content' },
      { ...envelope, attachments: [{ ...envelope.attachments[0], content: Buffer.from('other').toString('base64') }] },
      { ...envelope, attachments: [] },
      { ...envelope, attachments: [{ ...envelope.attachments[0], filename: 'notes.pdf' }] },
    ]) expect(() => normalizeInboundFixture(changed, policy)).toThrow()
  })
  it('preserves the attachment parent location when preparing an ordinary human review', () => {
    const sourceLocation = { receiptId: 'fixture', parentSourceId: 'original-email', attachmentIndex: 1 }
    const [row] = normalizeDiscoveryEvidenceObjects({ evidenceObjects: [{ sourceId: 'attachment',
      evidenceObjectId: 'item', acquisitionMethod: 'INBOUND_EMAIL_ATTACHMENT', extractedFact: 'A pending customer claim.',
      sourceType: 'EMAIL_ATTACHMENT', sourceLocation, reviewStatus: 'PENDING' }] })
    expect(row).toMatchObject({ sourceLocation, reviewStatus: 'PENDING' })
  })
  it('retains registered email, its TXT extraction, and pending decisions through ordinary Context rebuild', async () => {
    jest.spyOn(FrameworkPackage, 'findById').mockResolvedValue(null)
    const message = normalizeInboundFixture(verify(), policy)
    const contribution = await buildInboundEmailContribution(message, emailDigest('fixture receipt'), new Date(0), 'STANDARD')
    expect(contribution.evidenceObjects.length).toBeGreaterThan(1)
    const pack = { lineage: { sources: contribution.sources }, sourceRegistry: contribution.sources,
      evidenceObjects: contribution.evidenceObjects }
    const request = { acquisitionProfile: 'STANDARD', inputs: {}, previousEvidencePack: pack }
    const next = await buildDiscoveryEvidencePack(request)
    expect(next.evidenceObjects).toEqual(expect.arrayContaining(contribution.evidenceObjects))
    for (const source of contribution.sources) {
      expect(next.lineage.sources).toContainEqual(source)
      expect(next.sourceRegistry).toContainEqual(expect.objectContaining({ sourceId: source.sourceId, lineageRef: source.lineageRef }))
    }
    await expect(buildDiscoveryEvidencePack({ ...request, previousEvidencePack: { ...pack,
      sourceRegistry: [contribution.sources[0]] } })).rejects.toMatchObject({ details: { reason: 'ACQUISITION_CONTINUITY_BLOCKED' } })
    const report = await buildDiscoveryEvidencePack({ ...request, previousEvidencePack: next, actorUserId: '1'.repeat(24),
      customerSuppliedResearch: readCustomerResearchDeclaration({ contractVersion: 'customer-supplied-research-input.v1', rightsConfirmed: true,
        rightsReference: 'Synthetic unit report author declaration' }), documentSources: [{
        fileName: 'unit-report.txt', mimeType: 'text/plain', contentBase64: envelope.attachments[0].content }],
      originalAcquisitions: [], acquisitionExecution: { runId: randomUUID(), executionAttemptId: randomUUID() } })
    expect(report.sourceRegistry.filter(source => source.customerSuppliedResearch)).toHaveLength(1)
    for (const source of contribution.sources) {
      expect(report.sourceRegistry.filter(row => row.sourceId === source.sourceId)).toHaveLength(1)
      expect(report.lineage.sources.filter(row => row.sourceId === source.sourceId)).toEqual([source])
    }
    for (const evidence of contribution.evidenceObjects) {
      expect(report.evidenceObjects.filter(row => row.evidenceObjectId === evidence.evidenceObjectId)).toEqual([evidence])
    }
  })
  it('ignores incidental legacy and manual email records outside the inbound producer family', () => {
    expect(retainedInboundEmailMaterial({ sourceRegistry: 'untyped', evidenceObjects: [null, {}],
      lineage: { sources: [null, { sourceType: 'EMAIL', sourceId: 'manual-email' }] } }).sources).toEqual([])
  })

  it('retains all segments of each email attachment under its original receipt', async () => {
    const input = normalizeInboundFixture(verify(), policy)
    const data = Buffer.from([
      'The buyer requires approval from a senior manager before an order can be placed.',
      'The supplier must send an itemized quote for every item requested by the buyer.',
      'The delivery team should allow seven working days to complete its final inspection.',
    ].join('\n\n'))
    const attachment = { ...input.attachment, contentBase64: data.toString('base64'), sizeBytes: data.length, sha256: emailDigest(data) }
    const families = await Promise.all(['first', 'second'].map(id => buildInboundEmailContribution(
      { ...input, attachment, messageId: '<' + id + '@fixture.invalid>' }, emailDigest(id), new Date(0), 'STANDARD')))
    const sources = families.flatMap(family => family.sources)
    const pack = { lineage: { sources }, sourceRegistry: sources, evidenceObjects: families.flatMap(family => family.evidenceObjects) }
    const segments = families[0].evidenceObjects.filter(row => row.sourceType === 'EMAIL_ATTACHMENT')
    expect(segments.length).toBeGreaterThanOrEqual(2)
    expect(retainedInboundEmailMaterial(pack).evidence).toHaveLength(pack.evidenceObjects.length)
    const other = families[1].evidenceObjects.find(row => row.sourceType === 'EMAIL_ATTACHMENT')
    const first = segments[0]
    const crosswired = { ...first, lineageRef: other.lineageRef, sourceLocation: other.sourceLocation }
    for (const damaged of [pack.evidenceObjects.map(row => row === first ? crosswired : row),
      pack.evidenceObjects.filter(row => row !== segments[1]), pack.evidenceObjects.filter(row => row !== segments.at(-1))]) {
      expect(() => retainedInboundEmailMaterial({ ...pack, evidenceObjects: damaged })).toThrow('lineage could not be verified')
    }
  })
  it('redacts both Mailgun signatures from ordinary request logs', () => {
    expect(sanitizeRequestHeaders({ 'x-mailgun-signature': 'secret', 'x-mailgun-parent-signature': 'secret' }))
      .toEqual({ 'x-mailgun-signature': '[REDACTED]', 'x-mailgun-parent-signature': '[REDACTED]' })
  })
})
