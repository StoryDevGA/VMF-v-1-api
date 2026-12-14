import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, jest, test } from '@jest/globals'
import { createHash, createHmac, randomBytes, randomUUID } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import { gzipSync } from 'node:zlib'
import mongoose from 'mongoose'
import { MongoMemoryReplSet } from 'mongodb-memory-server'
import supertest from 'supertest'
import { clamdVersion, startLoopbackClamd } from './fixtures/loopbackClamd.js'

const digest = content => createHash('sha256').update(content).digest('hex')
const effectiveRules = rules => ({ validator: rules.validator || {}, validationLevel: rules.validationLevel || 'strict',
  validationAction: rules.validationAction || 'error' })
const objectId = () => new mongoose.Types.ObjectId().toHexString()
const action = 'INBOUND_EMAIL_ADDRESS_DISABLED'
const rotationAction = 'INBOUND_EMAIL_ADDRESS_ROTATED'
const devDomain = 'inbound-dev.storylineos.com'
const signedBody = 'The purchasing team needs a clear approval deadline.'
const signedAttachment = Buffer.from('The review team needs a record of how long the current purchasing process takes.')
const requestKey = () => randomBytes(32).toString('hex')
const customerId = objectId(), tenantId = objectId(), packageId = new mongoose.Types.ObjectId()
const operator = objectId(), member = objectId(), reviewer = objectId()
const stepTokens = new Map()
const redis = {
  get: jest.fn(async key => stepTokens.get(key) ?? null),
  del: async key => Number(stepTokens.delete(key)),
  set: async () => 'OK', setex: async () => 'OK', eval: async () => [1, 60000],
}
const beforeEnvironment = { ...process.env }
let replica, request, app, env, Address, Receipt, Audit, User, tokenService
let addressId, recipient, tokens, scope, ownedConnection = false
let scanner, originalScannerPort, extractDocument

beforeAll(async () => {
  if (mongoose.connection.readyState !== 0) throw new Error('This suite requires a disconnected process.')
  Object.assign(process.env, { APP_ENV: 'development',
    JWT_SECRET: 'inbound-disable-integration-access-secret',
    JWT_REFRESH_SECRET: 'inbound-disable-integration-refresh-secret',
    AUDIT_SIGNATURE_SECRET: 'inbound-disable-integration-audit-secret' })
  const binary = { version: '7.0.14' }
  if (process.env.MONGOMS_SYSTEM_BINARY) binary.systemBinary = process.env.MONGOMS_SYSTEM_BINARY
  replica = await MongoMemoryReplSet.create({ binary, replSet: { count: 1, ip: '127.0.0.1', storageEngine: 'wiredTiger' } })
  // The existing signed fixture route requires this DB name. Only the newly
  // created loopback replica's URI is ever used.
  const uri = replica.getUri('test')
  if (!uri.startsWith('mongodb://127.0.0.1:')) throw new Error('Owned loopback URI required.')
  process.env.MONGODB_URI = uri
  mongoose.set('autoCreate', false)
  mongoose.set('autoIndex', false)
  await mongoose.connect(uri, { autoCreate: false, autoIndex: false })
  ownedConnection = true
  if (mongoose.connection.host !== '127.0.0.1' || mongoose.connection.name !== 'test'
    || (await mongoose.connection.db.listCollections().toArray()).length) throw new Error('Empty owned database required.')
  jest.unstable_mockModule('../config/redis.js', () => ({ getRedis: () => redis, isRedisConnected: () => true }))
  const discovery = await import('../services/discoveryIntelligenceService.js')
  extractDocument = jest.fn(discovery.ingestUploadedDocumentDiscoveryEvidence)
  jest.unstable_mockModule('../services/discoveryIntelligenceService.js', () => ({ ...discovery,
    ingestUploadedDocumentDiscoveryEvidence: extractDocument }))
  ;({ default: app } = await import('../app.js'))
  ;({ default: env } = await import('../config/env.js'))
  originalScannerPort = env.inboundEmailClamdPort
  scanner = await startLoopbackClamd()
  ;({ default: Address } = await import('../models/InboundEmailAddress.js'))
  ;({ default: Receipt } = await import('../models/InboundEmailReceipt.js'))
  const models = await import('../models/index.js')
  const { default: AcquisitionRun } = await import('../models/RuntimeAcquisitionRun.js')
  ;({ AuditLog: Audit, User } = models)
  ;({ default: tokenService } = await import('../services/tokenService.js'))
  for (const model of [Address, Receipt, Audit, User, AcquisitionRun, models.RuntimeInstance, models.RuntimePathRegistry,
    models.RuntimeStateMigrationReceipt, models.RuntimeStateSection, models.RuntimeGraphElement, models.RuntimeGraphSnapshot,
    models.RuntimeEvidenceSource, models.RuntimeEvidenceObject, models.RuntimeEvidenceSnapshot]) await model.createCollection()
  await models.RuntimeEvidenceSnapshot.createIndexes()
  await AcquisitionRun.createIndexes()
  await models.Customer.collection.insertOne({ _id: new mongoose.Types.ObjectId(customerId), status: 'ACTIVE', entitlements: ['VMF'] })
  await models.Tenant.collection.insertOne({ _id: new mongoose.Types.ObjectId(tenantId), customerId: new mongoose.Types.ObjectId(customerId) })
  await models.FrameworkPackage.collection.insertOne({ _id: packageId, frameworkKey: 'VMF', packageKey: 'synthetic-package',
    version: '1.0.0', sections: [] })
  await models.RuntimePathRegistry.collection.insertOne({ pathKey: 'framework_state.evidence_pack', status: 'ACTIVE',
    dataType: 'OBJECT', frameworkKeys: ['VMF'], allowedOperations: ['WRITE'] })
  await models.Role.create({ key: 'INBOUND_EVIDENCE_READER', name: 'Synthetic evidence reader', scope: 'TENANT', permissions: ['VMF_VIEW'] })
  await models.Role.create({ key: 'INBOUND_EVIDENCE_REVIEWER', name: 'Synthetic tenant reviewer', scope: 'TENANT', permissions: ['VMF_VIEW', 'VMF_UPDATE'] })
  await User.create([
    { _id: operator, email: 'operator@fixture.invalid', name: 'Operator',
      memberships: [{ customerId: null, roles: ['SUPER_ADMIN'] }] },
    { _id: member, email: 'member@fixture.invalid', name: 'Shared customer user',
      memberships: [customerId, objectId()].map(id => ({ customerId: id, roles: ['CUSTOMER_ADMIN'] })),
      tenantMemberships: [{ customerId, tenantId, roles: ['INBOUND_EVIDENCE_READER'] }] },
    { _id: reviewer, email: 'reviewer@fixture.invalid', name: 'Evidence reviewer',
      tenantMemberships: [{ customerId, tenantId, roles: ['INBOUND_EVIDENCE_REVIEWER'] }] },
  ])
  tokens = new Map()
  for (const id of [operator, member, reviewer]) tokens.set(id, (await tokenService.generateTokens({ _id: id })).accessToken)
  request = supertest(app)
}, 60000)

beforeEach(async () => {
  scanner.reply = 'stream: OK\0'
  scanner.versionQueries = 0
  scanner.versionReply = ''
  scanner.connections = 0
  scanner.submissions.length = 0
  env.inboundEmailClamdPort = scanner.port
  extractDocument.mockClear()
  const runtimeInstanceId = objectId()
  scope = { customerId, tenantId, projectId: runtimeInstanceId, runtimeInstanceId,
    runtimeInstanceKey: 'inbound-synthetic-' + randomUUID() }
  recipient = `dev-p-${randomUUID().replaceAll('-', '')}@evidence.invalid`
  addressId = digest(`development\n${recipient}`)
  await Address.create({ ...scope, _id: addressId, environment: 'development', enabled: true, admissions: 4 })
})

afterEach(() => {
  jest.restoreAllMocks()
  stepTokens.clear()
  if (app) delete app.locals.inboundEmailFixture
  if (env) { env.nodeEnv = 'test'; env.appEnv = 'development'; env.inboundEmailClamdPort = originalScannerPort }
  process.env.APP_ENV = 'development'
})

afterAll(async () => {
  try {
    if (ownedConnection) await mongoose.disconnect()
  } finally {
    await scanner?.close()
    await replica?.stop()
    for (const key of ['APP_ENV', 'MONGODB_URI', 'JWT_SECRET', 'JWT_REFRESH_SECRET', 'AUDIT_SIGNATURE_SECRET']) {
      if (beforeEnvironment[key] === undefined) delete process.env[key]
      else process.env[key] = beforeEnvironment[key]
    }
  }
})

function manageAddress(operation, { id = addressId, body = scope, userId = operator, withStepUp = true, query = {}, key } = {}) {
  const call = request.post(`/api/v1/super-admin/inbound-email/addresses/${id}/${operation}`).query(query)
  if (userId) call.set('Authorization', 'Bearer ' + tokens.get(userId))
  if (key !== undefined) call.set('x-email-rotation-key', key)
  if (withStepUp && userId) {
    const token = randomUUID()
    stepTokens.set(`stepup:${userId}:${digest(token)}`, '1')
    call.set('x-step-up-token', token)
  }
  return call.send(body)
}

const disable = options => manageAddress('disable', options)
const rotate = (key, options = {}) => manageAddress('rotate', { ...options, key })

const audits = () => Audit.find({ action, 'diff.addressId': addressId })
const state = () => Address.findById(addressId).lean()
async function expectEnabled() {
  expect(await state()).toMatchObject({ enabled: true, admissions: 4 })
  expect(await audits()).toHaveLength(0)
}

test('disables one address and persists one signed change attributed to the authenticated administrator', async () => {
  const other = await Address.create({ ...scope, _id: digest(randomUUID()), environment: 'development', enabled: true })
  const before = await state()
  await disable().expect(204)
  await disable().expect(204)
  expect(await state()).toEqual({ ...before, enabled: false })
  expect((await Address.findById(other._id)).enabled).toBe(true)
  const entries = await audits()
  expect(entries).toHaveLength(1)
  const [entry] = entries
  expect(entry.verifySignature()).toBe(true)
  expect(entry.actorUserId.toString()).toBe(operator)
  expect(entry.resourceType).toBe('RuntimeInstance')
  expect(entry.resourceId.toString()).toBe(scope.runtimeInstanceId)
  expect(entry.scope.customerId.toString()).toBe(scope.customerId)
  expect(entry.scope.tenantId.toString()).toBe(scope.tenantId)
  expect(entry.diff).toMatchObject({ environment: 'development', addressId, projectId: scope.projectId,
    runtimeInstanceKey: scope.runtimeInstanceKey, before: { enabled: true }, after: { enabled: false } })
  expect(JSON.stringify(entry)).not.toContain(recipient)
})

test('concurrent authenticated disables both complete and commit one signed change', async () => {
  await Promise.all([disable().expect(204), disable().expect(204)])
  expect(await state()).toMatchObject({ enabled: false, admissions: 4 })
  const entries = await audits()
  expect(entries).toHaveLength(1)
  expect(entries[0].verifySignature()).toBe(true)
})

test('rolls back the address change when the required audit fails, and a retry succeeds', async () => {
  const createLog = jest.spyOn(Audit, 'createLog').mockRejectedValueOnce(new Error('synthetic audit failure'))
  await disable().expect(500)
  expect(createLog).toHaveBeenCalledTimes(1)
  await expectEnabled()
  await disable().expect(204)
  expect(await audits()).toHaveLength(1)
})

test('rejects missing credentials, non-platform roles and missing step-up', async () => {
  await disable({ userId: null }).expect(401)
  await disable({ userId: member }).expect(403)
  const response = await disable({ withStepUp: false }).expect(403)
  expect(response.body.error.code).toBe('STEP_UP_REQUIRED')
  await expectEnabled()
})

test('a failed authentication dependency never reaches the operation', async () => {
  jest.spyOn(tokenService, 'isTokenBlacklisted').mockRejectedValueOnce(new Error('synthetic store failure'))
  await disable().expect(500)
  await expectEnabled()
})

test('requires explicit Dev configuration and keeps the route closed in a production process', async () => {
  delete process.env.APP_ENV
  await disable().expect(404)
  process.env.APP_ENV = 'development'
  env.appEnv = 'test'
  await disable().expect(404)
  env.appEnv = 'development'
  env.nodeEnv = 'production'
  await disable().expect(404)
  await expectEnabled()
})

test('rejects invalid identity or scope fields before any state change', async () => {
  const { runtimeInstanceKey: _omitted, ...partial } = scope
  for (const options of [{ id: addressId.toUpperCase() }, { body: partial }, { body: { ...scope, tenantId: 'invalid' } },
    { body: { ...scope, environment: 'development' } }, { body: { ...scope, actorUserId: member } },
    { query: { address: 'extra' } }]) {
    await disable(options).expect(422)
  }
  await expectEnabled()
})

test.each([true, false])('missing and mismatched mappings are indistinguishable when enabled=%s', async enabled => {
  if (!enabled) await disable().expect(204)
  const missing = await disable({ id: digest('absent') }).expect(404)
  for (const field of Object.keys(scope)) {
    const other = field === 'runtimeInstanceKey' ? 'another-runtime' : objectId()
    const result = await disable({ body: { ...scope, [field]: other } }).expect(404)
    expect(result.text).toBe(missing.text)
  }
  const crossEnvironment = await Address.create({ ...scope, _id: digest(randomUUID()), environment: 'live', enabled })
  const wrongEnvironment = await disable({ id: crossEnvironment._id }).expect(404)
  expect(wrongEnvironment.text).toBe(missing.text)
  expect((await Address.findById(crossEnvironment._id)).enabled).toBe(enabled)
  expect(await state()).toMatchObject({ enabled, admissions: 4 })
  expect(await audits()).toHaveLength(enabled ? 0 : 1)
})

function signedEnvelope(envelopeRecipient, messageId, pinnedDomain, {
  pinnedAttachment = signedAttachment, attachment = pinnedAttachment, subject = 'Synthetic message', body = signedBody,
} = {}) {
  const key = 'synthetic-inbound-disable-fixture-signing-key'
  const policy = { actorUserId: operator, runtimeInstanceId: scope.runtimeInstanceId,
    signingKey: key, bodySha256: digest(body), attachmentSha256: digest(pinnedAttachment), recipientDomain: pinnedDomain }
  const raw = JSON.stringify({ recipient: envelopeRecipient, sender: 'sender@fixture.invalid', subject, 'body-plain': body,
    'message-headers': [['Date', 'Fri, 11 Dec 2026 10:00:00 GMT'], ['Message-ID', messageId]],
    attachments: [{ filename: 'synthetic.txt', 'content-type': 'text/plain', content: attachment.toString('base64') }] })
  const timestamp = String(Math.floor(Date.now() / 1000))
  const signature = createHmac('sha256', key).update(timestamp).update(raw).digest('hex')
  return Object.freeze({ policy: Object.freeze(policy), raw, timestamp, signature })
}

function postEnvelope(client, envelope, path = '/api/v1/inbound-email/json') {
  return client.post(path).type('application/json')
    .set('x-mailgun-timestamp', envelope.timestamp).set('x-mailgun-signature', envelope.signature).send(envelope.raw)
}

function signedDelivery(envelopeRecipient, messageId, pinnedDomain, options) {
  const envelope = signedEnvelope(envelopeRecipient, messageId, pinnedDomain, options)
  app.locals.inboundEmailFixture = envelope.policy
  return postEnvelope(request, envelope)
}

test('a signed delivery in flight at its address lookup is refused after disable commits', async () => {
  const findOne = Address.findOne.bind(Address)
  const lookupStarted = Promise.withResolvers(), releaseLookup = Promise.withResolvers()
  jest.spyOn(Address, 'findOne').mockImplementation(function (filter, ...args) {
    const query = findOne(filter, ...args)
    if (filter?._id === addressId && filter.enabled === true && !filter.customerId) {
      query.pre(async () => { lookupStarted.resolve(); await releaseLookup.promise })
    }
    return query
  })
  const runtimeLookup = jest.spyOn(mongoose.model('RuntimeInstance'), 'findOne')
  const delivery = signedDelivery(recipient, '<disable-race@fixture.invalid>').then(result => result)
  try {
    await Promise.race([lookupStarted.promise, delivery.then(() => { throw new Error('Delivery ended before address lookup.') })])
    await disable().expect(204)
  } finally { releaseLookup.resolve() }
  const result = await delivery
  expect(result.status).toBe(406)
  expect(result.text).toBe('')
  expect(runtimeLookup).not.toHaveBeenCalled()
  expect(await state()).toMatchObject({ enabled: false, admissions: 4 })
  expect(await Receipt.countDocuments({ addressId })).toBe(0)
  expect(await audits()).toHaveLength(1)
})

async function createDraftRuntime(binding = scope) {
  const { RuntimeInstance } = await import('../models/index.js')
  const { stageRuntimeStateNativeInitialization } = await import('../services/runtimeStateNativeInitializationService.js')
  const oid = id => new mongoose.Types.ObjectId(id)
  const runtime = { _id: oid(binding.runtimeInstanceId), customerId: oid(binding.customerId), tenantId: oid(binding.tenantId),
    runtimeInstanceKey: binding.runtimeInstanceKey, runtimeType: 'VALUE_NARRATIVE', status: 'ACTIVE', executionStatus: 'IDLE',
    frameworkKey: 'VMF', packageId, packageKey: 'synthetic-package', packageVersion: '1.0.0', stateVersion: 'rsv2:' + randomUUID(),
    revision: { rootRuntimeId: oid(binding.projectId), revisionNumber: 1 }, framework_state: {}, updatedAt: new Date() }
  await mongoose.connection.transaction(async session => {
    await RuntimeInstance.collection.insertOne(runtime, { session })
    await stageRuntimeStateNativeInitialization({ actorUserId: operator, runtimeInstance: runtime, session })
  })
  return runtime
}

async function screeningState(binding = scope) {
  const id = new mongoose.Types.ObjectId(binding.runtimeInstanceId)
  const runtimeFilter = { runtimeInstanceId: id }
  const read = (name, filter = runtimeFilter) => mongoose.model(name).collection.find(filter).sort({ _id: 1 }).toArray()
  const [runtime, addresses, receipts, audits, sources, objects, sections, migrations, elements, snapshots, memberships] = await Promise.all([
    read('RuntimeInstance', { _id: id }), read('InboundEmailAddress'), read('InboundEmailReceipt'),
    read('AuditLog', { resourceId: id }), read('RuntimeEvidenceSource'), read('RuntimeEvidenceObject'),
    read('RuntimeStateSection'), read('RuntimeStateMigrationReceipt'), read('RuntimeGraphElement'), read('RuntimeGraphSnapshot'),
    read('RuntimeEvidenceSnapshot'),
  ])
  return { runtime, addresses, receipts, audits, sources, objects, sections, migrations, elements, snapshots, memberships }
}

async function seedScreenedDelivery() {
  await createDraftRuntime()
  await signedDelivery(recipient, '<previously-admitted@fixture.invalid>').expect(200)
  expect(scanner.connections).toBe(1)
  expect(scanner.submissions).toEqual([signedAttachment])
  expect(extractDocument).toHaveBeenCalledTimes(1)
  const before = await screeningState()
  expect(before.runtime).toHaveLength(1)
  expect(before.receipts).toHaveLength(1)
  expect(before.sources.filter(row => row.current)).toHaveLength(2)
  expect(before.objects.some(row => row.current && row.reviewStatus === 'PENDING')).toBe(true)
  return before
}

describe('Mailgun Dev receiver', () => {
  const path = '/api/v1/inbound-email/mailgun/json'
  const sender = 'purchasing@example.com'
  let signingKey, savedConfig, previousHostedEnv

  beforeEach(() => {
    signingKey = randomBytes(32).toString('hex')
    const config = { mailgunDevReceivingEnabled: true, mailgunDevWebhookSigningKey: signingKey, mailgunDevIngestionActorId: operator }
    savedConfig = Object.fromEntries(Object.keys(config).map(key => [key, env[key]]))
    Object.assign(env, config)
    expect(app.locals.inboundEmailFixture).toBeUndefined()
  })
  afterEach(() => {
    Object.assign(env, savedConfig)
    for (const [key, value] of Object.entries(previousHostedEnv ?? {})) {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
    previousHostedEnv = undefined
  })

  function enableHostedWindow(target, port = scanner.port) {
    const settings = { NODE_ENV: 'production', APP_ENV: 'development', RENDER: 'true', IS_PULL_REQUEST: 'false',
      RENDER_SERVICE_ID: 'srv-d55v00ur433s73ds2gb0', RENDER_SERVICE_TYPE: 'web', MAILGUN_DEV_RECEIVING_ENABLED: 'true',
      MAILGUN_DEV_WEBHOOK_SIGNING_KEY: signingKey, MAILGUN_DEV_INGESTION_ACTOR_ID: operator, INBOUND_EMAIL_CLAMD_PORT: String(port),
      MAILGUN_DEV_ADDRESS_ID: target.id, MAILGUN_DEV_RECEIVING_UNTIL: new Date(Date.now() + 3600_000).toISOString() }
    previousHostedEnv = Object.fromEntries(Object.keys(settings).map(key => [key, process.env[key]]))
    Object.assign(process.env, settings)
    env.nodeEnv = 'production'
    env.inboundEmailClamdPort = port
    scanner.versionReply = clamdVersion()
  }

  async function enableTarget(binding = scope) {
    await createDraftRuntime(binding)
    const mailbox = `dev-p-${randomBytes(16).toString('hex')}@${devDomain}`
    const id = digest('development\n' + mailbox)
    await Address.create({ ...binding, _id: id, environment: 'development', enabled: true })
    return { binding, mailbox, id }
  }

  function formFor(target, messageId, { to = target.mailbox, subject = 'Purchasing evidence', body = signedBody,
    attachment = signedAttachment, fields = {} } = {}) {
    return { sender, recipient: target.mailbox, subject, 'body-plain': body, To: to,
      'message-headers': [['Date', new Date().toUTCString()], ['Message-ID', messageId], ['To', to],
        ['X-Mailgun-Sscore', '1.25'], ['X-Mailgun-Spf', 'Pass'], ['X-Mailgun-Dkim-Check-Result', 'Pass']],
      attachments: [{ filename: 'purchasing.txt', 'content-type': 'text/plain', content: attachment.toString('base64') }], ...fields }
  }

  function sign(form, timestamp = String(Math.floor(Date.now() / 1000))) {
    const raw = JSON.stringify(form)
    return { raw, timestamp, signature: createHmac('sha256', signingKey).update(timestamp).update(raw).digest('hex') }
  }
  const send = envelope => postEnvelope(request, envelope, path)

  test('standing Test intake is project-scoped, fails closed and replays without scanning again', async () => {
    await createDraftRuntime()
    const domain = 'inbound-test.storylineos.com'
    const mailbox = 'test-p-' + randomBytes(16).toString('hex') + '@' + domain
    const id = digest('test\n' + mailbox)
    await Address.create({ ...scope, _id: id, environment: 'test', enabled: true })
    const settings = { NODE_ENV: 'production', APP_ENV: 'development', RENDER: 'true', IS_PULL_REQUEST: 'false',
      RENDER_SERVICE_ID: 'srv-d55v00ur433s73ds2gb0', RENDER_SERVICE_TYPE: 'web', MAILGUN_DEV_RECEIVING_ENABLED: 'false',
      MAILGUN_TEST_RECEIVING_ENABLED: 'true', MAILGUN_TEST_WEBHOOK_SIGNING_KEY: signingKey,
      MAILGUN_TEST_INGESTION_ACTOR_ID: operator, MAILGUN_TEST_ADDRESS_ID: id, MAILGUN_TEST_PROJECT_ID: scope.projectId,
      MAILGUN_TEST_RECIPIENT_DOMAIN: domain, ATTACHMENTAV_TEST_API_KEY: 'synthetic-key' }
    previousHostedEnv = Object.fromEntries(Object.keys(settings).map(key => [key, process.env[key]]))
    Object.assign(process.env, settings)
    const scan = jest.spyOn(globalThis, 'fetch')
    const payload = sign(formFor({ mailbox }, '<standing-test@fixture.invalid>'))

    process.env.MAILGUN_DEV_RECEIVING_ENABLED = 'true'
    await send(payload).expect(404)
    process.env.MAILGUN_DEV_RECEIVING_ENABLED = 'false'
    process.env.MAILGUN_TEST_PROJECT_ID = objectId()
    await send(payload).expect(406)
    process.env.MAILGUN_TEST_PROJECT_ID = scope.projectId
    await send(sign(formFor({ mailbox: 'other@' + domain }, '<other@fixture.invalid>'))).expect(406)
    expect(scan).not.toHaveBeenCalled()

    const { readMailgunTestConfig } = await import('../config/mailgunTestConfig.js')
    const { receiveMailgunTestEmail } = await import('../services/inboundEmailService.js')
    const { normalizeMailgunDelivery } = await import('../services/mailgunInboundEmail.js')
    const verifiedConfig = readMailgunTestConfig()
    process.env.MAILGUN_TEST_WEBHOOK_SIGNING_KEY = randomBytes(32).toString('hex')
    await expect(receiveMailgunTestEmail({ ...normalizeMailgunDelivery(JSON.parse(payload.raw), domain),
      testConfig: verifiedConfig, deliveryHash: digest(payload.signature), receivedAt: new Date() }))
      .rejects.toThrow('Test receiving is unavailable.')
    expect(scan).not.toHaveBeenCalled()
    process.env.MAILGUN_TEST_WEBHOOK_SIGNING_KEY = signingKey

    const before = await screeningState()
    scan.mockResolvedValueOnce(new Response('{"status":"infected"}'))
    await send(payload).expect(406)
    scan.mockRejectedValueOnce(new DOMException('deadline', 'TimeoutError'))
    await send(payload).expect(503)
    expect(isDeepStrictEqual(await screeningState(), before)).toBe(true)

    scan.mockImplementationOnce(async () => {
      process.env.MAILGUN_TEST_RECEIVING_ENABLED = 'false'
      return new Response('{"status":"clean"}')
    })
    await send(payload).expect(503)
    expect(isDeepStrictEqual(await screeningState(), before)).toBe(true)
    await send(payload).expect(404)
    process.env.MAILGUN_TEST_RECEIVING_ENABLED = 'true'

    scan.mockResolvedValueOnce(new Response('{"status":"clean"}'))
    await send(payload).expect(200)
    const after = await screeningState()
    expect(after.receipts).toHaveLength(1)
    expect(after.receipts[0]).toMatchObject({ environment: 'test', addressId: id })
    expect(String(after.receipts[0].projectId)).toBe(scope.projectId)
    expect(after.receipts[0].evidenceObjectIds).toHaveLength(2)
    expect(after.objects.filter(row => row.current).map(row => row.reviewStatus)).toEqual(['PENDING', 'PENDING'])
    await send(payload).expect(200)
    expect(scan).toHaveBeenCalledTimes(4)
    expect(isDeepStrictEqual(await screeningState(), after)).toBe(true)
  })

  async function checkReceiverLogs(privateValues, run) {
    const { default: root } = await import('../config/logger.js')
    const { default: http } = await import('../middleware/requestLogger.js')
    const { default: pino } = await import('pino')
    const levels = [root.level, http.logger.level], lines = [], responses = []
    const sink = jest.spyOn(root[pino.symbols.streamSym], 'write').mockImplementation(line => {
      lines.push(String(line))
      return true
    })
    try {
      root.level = 'trace'
      http.logger.level = 'trace'
      await run(async (pending, status, check, invalidId) => {
        const supplied = invalidId ?? randomUUID()
        const response = await pending.set('x-request-id', supplied).expect(status, '')
        const requestId = response.headers['x-request-id']
        if (invalidId) expect(/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(requestId) && requestId !== invalidId).toBe(true)
        else expect(requestId).toBe(supplied)
        responses.push({ requestId, status, check })
      })
    } finally {
      root.level = levels[0]
      http.logger.level = levels[1]
      sink.mockRestore()
    }
    // Keep sentinels, signatures and captured rows out of assertion error messages.
    const emitted = lines.join('').toLowerCase()
    expect(privateValues.some(value => emitted.includes(value.toLowerCase()))).toBe(false)
    const rows = lines.map(line => JSON.parse(line))
    const warnings = rows.filter(row => row.event === 'mailgun_receive_unavailable' || row.msg === 'Mailgun receiver returned 503')
    const scannerRejections = rows.filter(row => row.event === 'mailgun_attachment_rejected')
    expect(scannerRejections.map(row => row.requestId)).toEqual(
      responses.filter(row => row.check === 'attachment_unsafe').map(row => row.requestId))
    for (const row of scannerRejections) {
      expect(Object.keys(row).sort().join(',')).toBe('event,level,msg,requestId,service,time')
    }
    expect(warnings.length).toBe(responses.filter(row => row.check && row.check !== 'attachment_unsafe').length)
    for (const { requestId, status, check } of responses) {
      const matching = warnings.filter(row => row.requestId === requestId)
      expect(matching.length).toBe(check && check !== 'attachment_unsafe' ? 1 : 0)
      if (check && check !== 'attachment_unsafe') {
        const warning = matching[0]
        expect(Object.keys(warning).sort().join(',') === 'check,event,level,msg,requestId,service,time').toBe(true)
        expect(warning.level).toBe(40)
        expect(warning.msg).toBe('Mailgun receiver returned 503')
        expect(warning.event).toBe('mailgun_receive_unavailable')
        expect(warning.check).toBe(check)
      }
      const completions = rows.filter(row => row.req?.id === requestId && row.res?.statusCode === status)
      expect(completions.length).toBe(1)
      expect(isDeepStrictEqual(completions[0].req, { id: requestId, method: 'POST', url: path })).toBe(true)
      expect(isDeepStrictEqual(completions[0].res, { statusCode: status })).toBe(true)
    }
  }

  async function readRegistry(target, token, route, status = 200) {
    const { customerId, tenantId, runtimeInstanceKey } = target.binding
    return request.get(`/api/v1/runtime-instances/${runtimeInstanceKey}/state/${route}`).query({ customerId, tenantId })
      .set('Authorization', 'Bearer ' + token).expect(status)
  }

  async function expectRegistered(target, token, messageId, body, attachment) {
    const state = await screeningState(target.binding)
    expect(state.receipts.length).toBe(1)
    const [receipt] = state.receipts
    expect(receipt).toMatchObject({ _id: digest(target.id + '\n' + messageId), addressId: target.id, messageId, sender,
      disposition: 'EVIDENCE_REGISTERED', mailgun: { spamScore: 1.25, spf: 'pass', dkim: 'pass' } })
    for (const [key, value] of Object.entries(target.binding)) expect(String(receipt[key])).toBe(value)
    expect(state.addresses.find(row => row._id === target.id).admissions).toBe(1)
    const audits = await Audit.find({ resourceId: target.binding.runtimeInstanceId, action: 'RUNTIME_STATE_MUTATED' })
    expect(audits.length).toBe(2)
    const admission = audits.find(row => row._id.equals(receipt.auditId))
    const promotion = audits.find(row => row.diff.operation === 'V2_GRAPH_REBUILD_PROMOTED')
    expect(admission?.diff.runtimePath).toBe('framework_state.evidence_pack')
    expect(admission.diff.nextValue.receiptId).toBe(receipt._id)
    expect(promotion).toBeDefined()
    expect(promotion._id.equals(admission._id)).toBe(false)
    for (const audit of [admission, promotion]) {
      expect(audit.actorType).toBe('SERVICE')
      expect(audit.systemActor).toBe('mailgun-inbound-dev')
      expect(String(audit.actorUserId)).toBe(operator)
      expect(audit.verifySignature()).toBe(true)
      const auditJson = JSON.stringify(audit)
      expect([sender, body, attachment.toString('base64'), target.mailbox, signingKey].some(value => auditJson.includes(value))).toBe(false)
    }
    const [bodyId, attachmentId] = receipt.sourceIds
    const registry = (await readRegistry(target, token, 'sources')).body.data
    expect(registry.sourceRegistry.map(row => row.sourceId).sort()).toEqual([bodyId, attachmentId].sort())
    expect(registry.sourceRegistry.find(row => row.sourceId === bodyId)).toMatchObject({ sourceType: 'EMAIL', lineageRef: receipt._id })
    expect(registry.sourceRegistry.find(row => row.sourceId === attachmentId)).toMatchObject({ sourceType: 'EMAIL_ATTACHMENT', lineageRef: bodyId })
    const items = (await readRegistry(target, token, 'evidence')).body.data.evidenceObjects
    expect(items.map(row => row.evidenceObjectId).sort()).toEqual([...receipt.evidenceObjectIds].sort())
    expect(items.length).toBe(2)
    expect(items.every(row => row.reviewStatus === 'PENDING' && row.sourceLocation.messageId === messageId)).toBe(true)
    expect(items.find(row => row.sourceId === bodyId).extractedFact === body).toBe(true)
    expect(items.find(row => row.sourceId === attachmentId).extractedFact.endsWith(attachment.toString('utf8'))).toBe(true)
    return state
  }

  // Operators can run this check against an actual loopback clamd with vendor definitions.
  const testWithRealScanner = process.env.TEST_WITH_REAL_CLAMD === 'true' ? test : test.skip
  testWithRealScanner('a real ClamAV scan admits a clean TXT and rejects the harmless EICAR test attachment', async () => {
    const port = process.env.TEST_REAL_CLAMD_PORT
    expect(port).toMatch(/^[1-9]\d{0,4}$/)
    expect(Number(port)).toBeLessThanOrEqual(65535)
    const target = await enableTarget()
    enableHostedWindow(target, port)
    const { scanInboundAttachment } = await import('../services/inboundAttachmentScanner.js')
    const eicar = Buffer.from([
      'X5O!P%@AP[4\\PZX54(P^)7CC)7}',
      '$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*',
    ].join(''), 'ascii')
    expect(eicar.length).toBe(68)
    await expect(scanInboundAttachment(signedAttachment, port, { requireCurrentDefinitions: true })).resolves.toBe('clean')
    await expect(scanInboundAttachment(eicar, port, { requireCurrentDefinitions: true })).resolves.toBe('unsafe')

    const cleanId = '<clean-scanner-check@example.com>'
    await send(sign(formFor(target, cleanId))).expect(200, '')
    const admitted = await expectRegistered(target, tokens.get(member), cleanId, signedBody, signedAttachment)
    await send(sign(formFor(target, '<unsafe-scanner-check@example.com>', { attachment: eicar }))).expect(406, '')
    expect(isDeepStrictEqual(await screeningState(target.binding), admitted)).toBe(true)
    expect(extractDocument).toHaveBeenCalledTimes(1)
    expect(scanner.connections).toBe(0)
  })

  test('hosted Dev admits only its signed test address and current scanner definitions', async () => {
    const target = await enableTarget(), cleanId = '<hosted-clean@example.com>'
    const otherMailbox = `dev-p-${randomBytes(16).toString('hex')}@${devDomain}`
    await Address.create({ ...target.binding, _id: digest('development\n' + otherMailbox), environment: 'development', enabled: true })
    enableHostedWindow(target)
    const form = formFor(target, cleanId), envelope = sign(form), before = await screeningState()
    await send(sign({ ...form, recipient: otherMailbox })).expect(406, '')
    await send({ ...envelope, signature: '0'.repeat(64) }).expect(406, '')
    await postEnvelope(request, envelope).expect(404, '')
    expect(scanner.connections).toBe(0)
    for (const version of [clamdVersion(new Date(Date.now() - 49 * 3600_000)), 'ClamAV 1.4.3\0', clamdVersion(new Date(Date.now() + 60_000))]) {
      scanner.versionReply = version
      await checkReceiverLogs([target.mailbox, target.id, signingKey, envelope.signature, signedBody, cleanId],
        observe => observe(send(envelope), 503, 'scanner_definitions'))
      expect(isDeepStrictEqual(await screeningState(), before)).toBe(true)
    }
    expect(scanner.versionQueries).toBe(3)
    expect(scanner.submissions).toEqual([])
    expect(extractDocument).not.toHaveBeenCalled()
    scanner.versionReply = clamdVersion()
    await send(envelope).expect(200, '')
    const admitted = await expectRegistered(target, tokens.get(member), cleanId, signedBody, signedAttachment)
    scanner.reply = 'stream: Local.Test.UNOFFICIAL FOUND\0'
    const unsafeId = '<hosted-unsafe@example.com>'
    const unsafeEnvelope = sign(formFor(target, unsafeId))
    await checkReceiverLogs([target.mailbox, target.id, signingKey, unsafeEnvelope.signature, signedBody, unsafeId], async observe => {
      await observe(send({ ...unsafeEnvelope, signature: '0'.repeat(64) }), 406)
      await observe(send(unsafeEnvelope), 406, 'attachment_unsafe')
    })
    expect(isDeepStrictEqual(await screeningState(), admitted)).toBe(true)
    expect(scanner.versionQueries).toBe(5)
    expect(scanner.submissions).toEqual([signedAttachment, signedAttachment])
    expect(extractDocument).toHaveBeenCalledTimes(1)
  })

  test('hosted Dev requires every deployment marker, an explicit bounded window, and the address digest', async () => {
    const target = await enableTarget(), envelope = sign(formFor(target, '<hosted-gate@example.com>')), before = await screeningState()
    enableHostedWindow(target)
    for (const [key, invalid] of [
      ['RENDER', undefined], ['RENDER', 'false'], ['RENDER_SERVICE_ID', undefined], ['RENDER_SERVICE_ID', 'srv-other'],
      ['RENDER_SERVICE_TYPE', undefined], ['RENDER_SERVICE_TYPE', 'worker'], ['IS_PULL_REQUEST', undefined], ['IS_PULL_REQUEST', 'true'],
      ['MAILGUN_DEV_RECEIVING_ENABLED', 'false'], ['MAILGUN_DEV_RECEIVING_UNTIL', undefined], ['MAILGUN_DEV_RECEIVING_UNTIL', 'tomorrow'],
      ['MAILGUN_DEV_RECEIVING_UNTIL', new Date(Date.now() - 1000).toISOString()],
      ['MAILGUN_DEV_RECEIVING_UNTIL', new Date(Date.now() + 3 * 3600_000).toISOString()],
      ['MAILGUN_DEV_RECEIVING_UNTIL', new Date(Date.now() + 3600_000).toISOString().replace('Z', '+00:00')],
      ['MAILGUN_DEV_ADDRESS_ID', undefined], ['MAILGUN_DEV_ADDRESS_ID', 'A'.repeat(64)], ['MAILGUN_DEV_ADDRESS_ID', '0'.repeat(63)],
      ['MAILGUN_DEV_WEBHOOK_SIGNING_KEY', undefined], ['MAILGUN_DEV_INGESTION_ACTOR_ID', undefined], ['INBOUND_EMAIL_CLAMD_PORT', undefined],
      ['NODE_ENV', 'development'], ['APP_ENV', 'production'],
    ]) {
      const original = process.env[key]
      if (invalid === undefined) delete process.env[key]
      else process.env[key] = invalid
      if (key === 'NODE_ENV') env.nodeEnv = invalid
      if (key === 'APP_ENV') env.appEnv = invalid
      const response = await send(envelope)
      expect({ key, status: response.status, body: response.text }).toEqual({ key, status: 404, body: '' })
      process.env[key] = original
      env.nodeEnv = 'production'
      env.appEnv = 'development'
    }
    expect(scanner.connections).toBe(0)
    expect(extractDocument).not.toHaveBeenCalled()
    expect(isDeepStrictEqual(await screeningState(), before)).toBe(true)
  })

  test('a hosted window expiring during TXT extraction cannot commit a receipt or runtime evidence', async () => {
    const target = await enableTarget(), envelope = sign(formFor(target, '<hosted-expiry@example.com>')), before = await screeningState()
    enableHostedWindow(target)
    const { response } = await deliverAcrossConcurrentChange(send(envelope), () => {
      process.env.MAILGUN_DEV_RECEIVING_UNTIL = new Date(Date.now() - 1000).toISOString()
    })
    expect(response.status).toBe(503)
    expect(response.text).toBe('')
    expect(isDeepStrictEqual(await screeningState(), before)).toBe(true)
    expect(scanner.versionQueries).toBe(1)
    expect(scanner.submissions).toEqual([signedAttachment])
    expect(extractDocument).toHaveBeenCalledTimes(1)
  })

  test('receiver logs only fixed failure checks and correlates simultaneous scans, spam and extraction failures', async () => {
    const target = await enableTarget(), marker = 'mail-private-' + randomUUID()
    const messageId = `<${marker}@example.com>`
    const form = formFor(target, messageId, { subject: marker + ' subject', body: signedBody + ' ' + marker,
      attachment: Buffer.from(signedAttachment.toString() + ' ' + marker), fields: { sender: marker + '@example.com' } })
    form.attachments[0].filename = marker + '.txt'
    const noScore = { ...form, 'message-headers': form['message-headers'].filter(([name]) => name !== 'X-Mailgun-Sscore') }
    const valid = sign(form), missingSpam = sign(noScore), privateHeader = 'x-' + marker
    const signedRequest = (envelope, receiverPath = path) => postEnvelope(request, envelope, receiverPath).set({
      [privateHeader]: marker + '-custom', 'X-Mailgun-Parent-Signature': marker + '-parent',
      Authorization: 'Bearer ' + marker, Cookie: 'session=' + marker, Origin: 'https://' + marker + '.example.com',
    })
    const before = await screeningState()
    const privateValues = [marker, signingKey, valid.signature, missingSpam.signature, target.mailbox,
      target.id, scope.runtimeInstanceId, operator, form.attachments[0].content]
    await checkReceiverLogs(privateValues, async observe => {
      env.mailgunDevReceivingEnabled = false
      await observe(signedRequest(valid), 404)
      env.mailgunDevReceivingEnabled = true
      await observe(signedRequest(valid).query({ [marker + '-query']: marker + '-value' }), 406)
      // The TCP destination is Supertest's in-process server; only the HTTP request target uses absolute form.
      const absoluteRequest = signedRequest(valid).on('request', client => {
        client.req.path = `http://${marker}.example.com${path}?${marker}-key=${marker}-value`
      })
      await observe(absoluteRequest, 406, undefined, marker + '-invalid-id')
      const doubled = path.replace('/mailgun/', '//mailgun/')
      await observe(signedRequest(valid, doubled), 406)
      await signedRequest({ ...valid, raw: '{"' + marker + '":' }, doubled).expect(400, '')
      await observe(signedRequest({ ...valid, signature: '0'.repeat(64) }), 406)
      env.mailgunDevWebhookSigningKey = ''
      await observe(signedRequest(valid), 503, 'signing_key_configuration')
      env.mailgunDevWebhookSigningKey = signingKey
      env.mailgunDevIngestionActorId = ''
      await observe(signedRequest(valid), 503, 'sponsor_configuration')
      env.mailgunDevIngestionActorId = operator
      await mongoose.disconnect()
      try { await observe(signedRequest(valid), 503, 'database_connection') } finally {
        await mongoose.connect(replica.getUri('test'), { autoCreate: false, autoIndex: false })
      }

      const entered = Promise.withResolvers(), release = Promise.withResolvers()
      const realExtract = extractDocument.getMockImplementation()
      extractDocument.mockImplementationOnce(async (...args) => {
        await realExtract(...args)
        entered.resolve()
        await release.promise
        throw new Error(marker + ' private extractor diagnostic')
      })
      const delayed = observe(signedRequest(valid), 503, 'attachment_extraction')
      try {
        await Promise.race([entered.promise, delayed.then(() => { throw new Error('Expected request to reach extraction.') })])
        scanner.reply = 'stream: ' + marker + ' ERROR\0'
        await Promise.all([observe(signedRequest(missingSpam), 503, 'spam_assessment'), observe(signedRequest(valid), 503, 'attachment_scan')])
      } finally { release.resolve(); await delayed }
      scanner.reply = 'stream: OK\0'
      let staged = false
      const audit = jest.spyOn(Audit, 'createLog').mockImplementationOnce(async (_payload, { session }) => {
        staged = session.inTransaction()
        throw new Error(marker + ' private audit diagnostic')
      })
      try { await observe(signedRequest(valid), 503, 'audit_write') } finally { audit.mockRestore() }
      expect(staged).toBe(true)
      expect(isDeepStrictEqual(await screeningState(), before)).toBe(true)
      const createReceipt = Receipt.create.bind(Receipt), transactions = []
      const transient = jest.spyOn(Receipt, 'create').mockImplementation(async (rows, options) => {
        transactions.push(options.session.serverSession.txnNumber)
        if (transactions.length === 1) {
          const error = new mongoose.mongo.MongoServerError({ errmsg: marker + ' retryable receipt write' })
          error.addErrorLabel('TransientTransactionError')
          throw error
        }
        return createReceipt(rows, options)
      })
      try { await observe(signedRequest(valid), 200) } finally { transient.mockRestore() }
      expect(transactions.length).toBe(2)
      expect(new Set(transactions).size).toBe(2)
      const admitted = await screeningState()
      expect(admitted.receipts.length).toBe(1)
      expect(admitted.addresses.find(row => row._id === target.id).admissions).toBe(1)
      expect(admitted.audits.filter(row => row.diff?.runtimePath === 'framework_state.evidence_pack').length).toBe(1)
      scanner.reply = 'stream: ' + marker + ' ERROR\0'
      await observe(signedRequest(valid), 200)
      expect(isDeepStrictEqual(await screeningState(), admitted)).toBe(true)
    })
  })

  test('a human can rebuild the graph after only its postcommit promotion audit failed', async () => {
    const target = await enableTarget(), messageId = '<graph-audit-recovery@example.com>'
    enableHostedWindow(target)
    const envelope = sign(formFor(target, messageId))
    const db = mongoose.connection.db, collection = Audit.collection
    const restore = effectiveRules(await db.collection(collection.name).options())
    const promotion = { action: 'RUNTIME_STATE_MUTATED', resourceId: new mongoose.Types.ObjectId(scope.runtimeInstanceId),
      systemActor: 'mailgun-inbound-dev', 'diff.operation': 'V2_GRAPH_REBUILD_PROMOTED' }
    const insert = collection.insertOne.bind(collection)
    const rejections = []
    const observer = jest.spyOn(collection, 'insertOne').mockImplementation(async (doc, options) => {
      try { return await insert(doc, options) } catch (error) {
        rejections.push({ operation: doc.diff.operation, actor: doc.systemActor, code: error.code })
        throw error
      }
    })
    let admitted
    try {
      await db.command({ collMod: collection.name, validator: { $and: [restore.validator, { $nor: [promotion] }] },
        validationLevel: 'strict', validationAction: 'error' })
      await checkReceiverLogs([target.mailbox, target.id, scope.runtimeInstanceId, operator, signingKey, envelope.signature, messageId,
        signedBody, signedAttachment.toString('base64')], observe => observe(send(envelope), 503, 'graph_finalization'))
      expect(rejections).toEqual([{ operation: promotion['diff.operation'], actor: promotion.systemActor, code: 121 }])
      admitted = await screeningState()
      expect(admitted.addresses.find(row => row._id === target.id).admissions).toBe(1)
      expect(admitted.receipts.length).toBe(1)
      const [receipt] = admitted.receipts
      expect(receipt).toMatchObject({ _id: digest(target.id + '\n' + messageId), disposition: 'EVIDENCE_REGISTERED',
        stateVersion: admitted.runtime[0].stateVersion, firstDeliveryHash: digest(envelope.signature) })
      expect(admitted.audits.length).toBe(1)
      const audit = await Audit.findById(receipt.auditId)
      expect(audit).toMatchObject({ action: 'RUNTIME_STATE_MUTATED', actorType: 'SERVICE', systemActor: 'mailgun-inbound-dev',
        diff: { runtimePath: 'framework_state.evidence_pack', nextValue: { receiptId: receipt._id } } })
      expect(audit.verifySignature()).toBe(true)
      expect(admitted.snapshots.some(row => row.current && row.stateVersion === receipt.stateVersion)).toBe(false)
      expect(admitted.sources.filter(row => row.current).map(row => row.sourceId).sort()).toEqual([...receipt.sourceIds].sort())
      const facts = admitted.objects.filter(row => row.current)
      expect(facts.length).toBe(2)
      expect(facts.every(row => row.reviewStatus === 'PENDING')).toBe(true)
      expect(facts.find(row => row.sourceId === receipt.sourceIds[0]).extractedFact === signedBody).toBe(true)
      expect(facts.find(row => row.sourceId === receipt.sourceIds[1]).extractedFact.endsWith(signedAttachment.toString())).toBe(true)
      await send(envelope).expect(200, '')
      expect(isDeepStrictEqual(await screeningState(), admitted)).toBe(true)
      expect(scanner.submissions).toEqual([signedAttachment])
      expect(extractDocument).toHaveBeenCalledTimes(1)
    } finally {
      observer.mockRestore()
      await db.command({ collMod: collection.name, ...restore })
      expect(effectiveRules(await db.collection(collection.name).options())).toEqual(restore)
    }
    const graphPath = `${runtimeApi()}/intelligence-graph`
    const rebuilt = await request.post(graphPath + '/rebuild').set('Authorization', bearer(reviewer))
      .send({ expectedUpdatedAt: admitted.runtime[0].updatedAt.toISOString() })
    expect({ status: rebuilt.status, code: rebuilt.body.error?.code, reason: rebuilt.body.error?.reason })
      .toEqual({ status: 200, code: undefined, reason: undefined })
    const after = await screeningState()
    const active = after.snapshots.filter(row => row.current)
    expect(active.length).toBe(1)
    expect(active[0].stateVersion).toBe(after.runtime[0].stateVersion)
    const coverage = (await request.get(graphPath + '/coverage').set('Authorization', bearer(member)).expect(200)).body.data
    expect(coverage.available).toBe(true)
    expect(coverage.graphHash).toBe(active[0].graphHash)
    expect(coverage.coverage.domains.every(domain => domain.acceptedEvidenceCount === 0)).toBe(true)
    const promotionAudits = await Audit.find({ resourceId: scope.runtimeInstanceId, 'diff.operation': promotion['diff.operation'] })
    expect(promotionAudits.length).toBe(1)
    expect(promotionAudits[0].actorType).toBe('USER')
    expect(String(promotionAudits[0].actorUserId)).toBe(reviewer)
    expect(promotionAudits[0].diff.newSnapshotId).toBe(active[0].snapshotId)
    expect(promotionAudits[0].verifySignature()).toBe(true)
    expect(isDeepStrictEqual(after.receipts, admitted.receipts) && isDeepStrictEqual(after.addresses, admitted.addresses)).toBe(true)
    expect(isDeepStrictEqual(after.runtime[0].framework_state.evidence_pack, admitted.runtime[0].framework_state.evidence_pack)).toBe(true)
    const shown = (await readRegistry(target, tokens.get(member), 'evidence')).body.data.evidenceObjects
    expect(shown.length).toBe(2)
    for (const row of shown) {
      const original = admitted.objects.find(item => item.current && item.evidenceObjectId === row.evidenceObjectId)
      expect(row.reviewStatus).toBe('PENDING')
      expect(row.sourceId === original.sourceId && row.extractedFact === original.extractedFact).toBe(true)
    }
  })

  test('one signing key routes identical Message-IDs to distinct customers by envelope recipient', async () => {
    const a = await enableTarget()
    const otherCustomer = new mongoose.Types.ObjectId(), otherTenant = new mongoose.Types.ObjectId(), runtimeId = objectId()
    const { Customer, Tenant } = await import('../models/index.js')
    await Customer.collection.insertOne({ _id: otherCustomer, status: 'ACTIVE', entitlements: ['VMF'] })
    await Tenant.collection.insertOne({ _id: otherTenant, customerId: otherCustomer })
    const b = await enableTarget({ customerId: String(otherCustomer), tenantId: String(otherTenant), projectId: runtimeId,
      runtimeInstanceId: runtimeId, runtimeInstanceKey: 'mailgun-second-' + randomUUID() })
    const reader = await User.create({ email: `${randomUUID()}@fixture.invalid`, name: 'Other tenant reader',
      tenantMemberships: [{ customerId: otherCustomer, tenantId: otherTenant, roles: ['INBOUND_EVIDENCE_READER'] }] })
    const otherToken = (await tokenService.generateTokens({ _id: reader._id })).accessToken
    const beforeB = await screeningState(b.binding), messageId = `<${randomUUID()}@example.com>`
    const formA = formFor(a, messageId, { to: b.mailbox, fields: { ...b.binding, actorUserId: String(reader._id) } })
    const envelopeA = sign(formA)
    await send(envelopeA).expect(200, '')
    const admittedA = await expectRegistered(a, tokens.get(member), messageId, signedBody, signedAttachment)
    expect(isDeepStrictEqual(await screeningState(b.binding), beforeB)).toBe(true)
    const secondBody = 'The service team needs a different purchasing deadline.'
    const secondTxt = Buffer.from('The service team requires a signed record of its purchasing approval dates.')
    await send(sign(formFor(b, messageId, { to: a.mailbox, body: secondBody, attachment: secondTxt }))).expect(200, '')
    const admittedB = await expectRegistered(b, otherToken, messageId, secondBody, secondTxt)
    expect(await Receipt.countDocuments({ messageId })).toBe(2)
    expect(isDeepStrictEqual(await screeningState(a.binding), admittedA)).toBe(true)
    await readRegistry(b, tokens.get(member), 'sources', 403)
    await readRegistry(a, otherToken, 'evidence', 403)
    scanner.reply = 'stream: scanner unavailable ERROR\0'
    await send(envelopeA).expect(200, '')
    expect(isDeepStrictEqual(await screeningState(a.binding), admittedA)).toBe(true)
    const resigned = sign(formA, String(Number(envelopeA.timestamp) - 1))
    expect(resigned.raw === envelopeA.raw && resigned.signature !== envelopeA.signature).toBe(true)
    expect(admittedA.receipts[0].firstDeliveryHash === digest(envelopeA.signature)).toBe(true)
    await send(resigned).expect(200, '')
    expect(isDeepStrictEqual(await screeningState(a.binding), admittedA)).toBe(true)
    const equivalentMime = sign({ ...formA, attachments: formA.attachments.map(file => ({
      ...file, 'content-type': 'Text/Plain; charset="UTF-8"',
    })) })
    expect(equivalentMime.signature !== envelopeA.signature).toBe(true)
    await send(equivalentMime).expect(200, '')
    expect(isDeepStrictEqual(await screeningState(a.binding), admittedA)).toBe(true)
    await send(sign({ ...formA, subject: 'Changed purchasing evidence' })).expect(406, '')
    const conflictState = await screeningState(a.binding)
    const conflict = conflictState.audits.find(row => row.action === 'INBOUND_EMAIL_IDENTITY_CONFLICT')
    expect(conflict.systemActor).toBe('mailgun-inbound-dev')
    expect(String(conflict.actorUserId)).toBe(operator)
    expect(conflict.diff.receiptId).toBe(admittedA.receipts[0]._id)
    expect((await Audit.findById(conflict._id)).verifySignature()).toBe(true)
    const withoutConflict = { ...conflictState, audits: conflictState.audits.filter(row => !row._id.equals(conflict._id)) }
    expect(isDeepStrictEqual(withoutConflict, admittedA)).toBe(true)
    expect(isDeepStrictEqual(await screeningState(b.binding), admittedB)).toBe(true)
    expect(scanner.submissions).toEqual([signedAttachment, secondTxt])
    expect(extractDocument).toHaveBeenCalledTimes(2)
  })

  test('reads a zero spam score from the signed message headers regardless of case', async () => {
    const target = await enableTarget()
    const before = await screeningState()
    const messageId = '<score-location@example.com>'
    const form = formFor(target, messageId)
    const otherHeaders = form['message-headers'].filter(([name]) => name !== 'X-Mailgun-Sscore')
    const missingScore = { ...form, 'message-headers': otherHeaders }

    await checkReceiverLogs([target.mailbox, messageId, signingKey], async observe => {
      await observe(send(sign(missingScore)).set('X-Mailgun-Sscore', '0'), 503, 'spam_assessment')
      await observe(send(sign({ ...missingScore, 'X-Mailgun-Sscore': '0' })), 503, 'spam_assessment')
    })
    expect(scanner.connections).toBe(0)
    expect(extractDocument).not.toHaveBeenCalled()
    expect(isDeepStrictEqual(await screeningState(), before)).toBe(true)

    await send(sign({ ...form, 'message-headers': [...otherHeaders, ['x-MAiLgUn-SsCoRe', '0']] })).expect(200, '')
    expect(scanner.submissions).toEqual([signedAttachment])
    expect(extractDocument).toHaveBeenCalledTimes(1)
    const { receipts } = await screeningState()
    expect(receipts).toHaveLength(1)
    expect(receipts[0]).toMatchObject({ messageId, disposition: 'EVIDENCE_REGISTERED', mailgun: { spamScore: 0 } })
  })

  test('Dev opt-in, signer, spam signals, address and attachment screening all fail closed', async () => {
    const target = await enableTarget(), before = await screeningState()
    const form = formFor(target, '<native-boundaries@example.com>'), valid = sign(form)
    await postEnvelope(request, valid).expect(404, '')
    env.mailgunDevReceivingEnabled = false
    await send(valid).expect(404, '')
    env.mailgunDevReceivingEnabled = true
    delete process.env.APP_ENV
    await send(valid).expect(404, '')
    process.env.APP_ENV = 'development'
    env.nodeEnv = 'production'
    await send(valid).expect(404, '')
    env.nodeEnv = 'test'
    env.mailgunDevWebhookSigningKey = ''
    await send(valid).expect(503, '')
    env.mailgunDevWebhookSigningKey = signingKey
    await send(valid).unset('x-mailgun-signature').expect(406, '')
    await send({ ...valid, signature: '0'.repeat(64) }).expect(406, '')
    await send({ ...valid, raw: JSON.stringify({ ...form, subject: 'Subject changed after signing' }) }).expect(406, '')
    await send(sign({ ...form, padding: 'x'.repeat(64 * 1024) })).expect(406, '')
    await send(valid).type('text/plain').expect(406, '')
    await send({ ...valid, raw: gzipSync(valid.raw) }).set('Content-Encoding', 'gzip').serialize(bytes => bytes).expect(406, '')
    await send(sign(form, String(Math.floor(Date.now() / 1000) - 9 * 3600))).expect(406, '')
    await send(valid).query({ runtimeInstanceId: scope.runtimeInstanceId }).expect(406, '')
    await send(sign({ ...form, recipient })).expect(406, '')
    await send(sign({ ...form, recipient: `dev-p-${randomBytes(16).toString('hex')}@${devDomain}` })).expect(406, '')
    const otherHeaders = form['message-headers'].filter(([key]) => key !== 'X-Mailgun-Sscore')
    await send(sign({ ...form, 'message-headers': otherHeaders })).expect(503, '')
    await send(sign({ ...form, 'message-headers': [...otherHeaders, ['X-Mailgun-Sscore', 'invalid']] })).expect(406, '')
    await send(sign({ ...form, 'message-headers': [...form['message-headers'], ['X-Mailgun-Sflag', 'Yes']] })).expect(406, '')
    expect(scanner.connections).toBe(0)
    expect(isDeepStrictEqual(await screeningState(), before)).toBe(true)
    for (const [reply, status] of [['stream: SyntheticFixture FOUND\0', 406], ['stream: unavailable ERROR\0', 503]]) {
      scanner.reply = reply
      await send(valid).expect(status, '')
      expect(isDeepStrictEqual(await screeningState(), before)).toBe(true)
    }
    await disable({ id: target.id }).expect(204)
    const disabled = await screeningState()
    await send(valid).expect(406, '')
    expect(isDeepStrictEqual(await screeningState(), disabled)).toBe(true)
    expect(scanner.submissions).toEqual([signedAttachment, signedAttachment])
    expect(extractDocument).not.toHaveBeenCalled()
  })

  test('deactivating the configured sponsor blocks even replay and conflict acknowledgment', async () => {
    const target = await enableTarget(), form = formFor(target, '<native-sponsor@example.com>'), original = sign(form)
    await send(original).expect(200, '')
    const admitted = await screeningState()
    await User.updateOne({ _id: operator }, { $set: { isActive: false } })
    try {
      await send(original).expect(503, '')
      await send(sign({ ...form, subject: 'Changed after deactivation' })).expect(503, '')
      expect(isDeepStrictEqual(await screeningState(), admitted)).toBe(true)
    } finally { await User.updateOne({ _id: operator }, { $set: { isActive: true } }) }
    expect(scanner.connections).toBe(1)
    expect(extractDocument).toHaveBeenCalledTimes(1)
  })

  test('deactivation during native TXT extraction blocks the write until the sponsor is active again', async () => {
    const target = await enableTarget(), messageId = '<native-sponsor-in-flight@example.com>'
    const envelope = sign(formFor(target, messageId)), before = await screeningState()
    try {
      const { response } = await deliverAcrossConcurrentChange(send(envelope), async () => {
        const change = await User.updateOne({ _id: operator, isActive: true }, { $set: { isActive: false } })
        expect(change.modifiedCount).toBe(1)
      })
      expect(response.status).toBe(503)
      expect(response.text).toBe('')
      expect(isDeepStrictEqual(await screeningState(), before)).toBe(true)
      expect(scanner.submissions).toEqual([signedAttachment])
      expect(extractDocument).toHaveBeenCalledTimes(1)
      const restored = await User.updateOne({ _id: operator, isActive: false }, { $set: { isActive: true } })
      expect(restored.modifiedCount).toBe(1)
      await send(envelope).expect(200, '')
      await expectRegistered(target, tokens.get(member), messageId, signedBody, signedAttachment)
      expect(scanner.submissions).toEqual([signedAttachment, signedAttachment])
      expect(extractDocument).toHaveBeenCalledTimes(2)
    } finally { await User.updateOne({ _id: operator }, { $set: { isActive: true } }) }
  })

  test('a native delivery to a locked revision keeps one private receipt outside verified membership', async () => {
    const target = await enableTarget()
    await send(sign(formFor(target, '<native-before-lock@example.com>'))).expect(200, '')
    const { before, verified } = await lockCurrentRevision()
    const messageId = '<native-after-lock@example.com>', envelope = sign(formFor(target, messageId))
    await send(envelope).expect(200, '')
    const after = await screeningState(), held = after.receipts.find(row => row.messageId === messageId)
    expect(held).toMatchObject({ disposition: 'HELD_IMMUTABLE_REVISION', addressId: target.id, sourceIds: [], evidenceObjectIds: [],
      mailgun: { spamScore: 1.25, spf: 'pass', dkim: 'pass' } })
    expect(held.heldMessage.body === signedBody && held.heldMessage.attachment.contentBase64 === signedAttachment.toString('base64')).toBe(true)
    expect(await Receipt.findById(held._id).lean()).not.toHaveProperty('heldMessage')
    const audit = await Audit.findById(held.auditId)
    expect(audit).toMatchObject({ actorType: 'SERVICE', systemActor: 'mailgun-inbound-dev', action: 'INBOUND_EMAIL_HELD' })
    expect(audit.verifySignature()).toBe(true)
    expect(after.addresses).toEqual(before.addresses.map(row => row._id === target.id ? { ...row, admissions: row.admissions + 1 } : row))
    expect(isDeepStrictEqual({ ...after, addresses: before.addresses, receipts: after.receipts.filter(row => row._id !== held._id),
      audits: after.audits.filter(row => !row._id.equals(held.auditId)) }, before)).toBe(true)
    expect(await frozenMembership(after)).toEqual(verified)
    await send(envelope).expect(200, '')
    expect(isDeepStrictEqual(await screeningState(), after)).toBe(true)
    expect(scanner.connections).toBe(2)
    expect(extractDocument).toHaveBeenCalledTimes(1)
  })
})

async function expectOneEditableAdmission(before, messageId, envelope) {
  const after = await screeningState()
  const receiptId = digest(addressId + '\n' + messageId)
  const receipt = after.receipts.find(row => row._id === receiptId)
  const version = after.runtime[0].stateVersion
  expect(version).not.toBe(before.runtime[0].stateVersion)
  expect(after.receipts).toHaveLength(before.receipts.length + 1)
  expect(after.receipts).toEqual(expect.arrayContaining(before.receipts))
  expect(after.addresses[0].admissions).toBe(before.addresses[0].admissions + 1)
  expect(receipt).toMatchObject({ messageId, stateVersion: version, disposition: 'EVIDENCE_REGISTERED',
    firstDeliveryHash: digest(envelope.signature), sourceIds: ['email_' + receiptId, 'email_attachment_' + receiptId + '_1'] })
  const [bodySource, attachmentSource] = receipt.sourceIds
  expect(receipt.evidenceObjectIds).toEqual(['evidence_' + bodySource, 'evidence_' + attachmentSource + '_1'])
  for (const [group, key, addedIds] of [['sources', 'sourceId', receipt.sourceIds], ['objects', 'evidenceObjectId', receipt.evidenceObjectIds]]) {
    const original = before[group].filter(row => row.current).map(row => row[key])
    const current = after[group].filter(row => row.current)
    expect(current.map(row => row[key]).sort()).toEqual([...original, ...addedIds].sort())
    expect(current.every(row => row.stateVersion === version)).toBe(true)
    const knownVersions = new Set(before[group].map(row => row.stateVersion))
    expect(new Set(after[group].map(row => row.stateVersion).filter(item => !knownVersions.has(item)))).toEqual(new Set([version]))
  }
  expect(after.runtime[0].framework_state.evidence_pack.evidenceObjects.filter(row => !receipt.evidenceObjectIds.includes(row.evidenceObjectId)))
    .toEqual(before.runtime[0].framework_state.evidence_pack.evidenceObjects)

  const priorAuditIds = before.audits.map(row => row._id)
  const audits = await Audit.find({ resourceId: scope.runtimeInstanceId, _id: { $nin: priorAuditIds } })
  expect(audits).toHaveLength(2)
  expect(audits.every(entry => entry.verifySignature())).toBe(true)
  const admission = audits.find(entry => entry._id.equals(receipt.auditId))
  expect(admission).toMatchObject({ action: 'RUNTIME_STATE_MUTATED', actorType: 'SERVICE', systemActor: 'inbound-email-fixture',
    diff: { nextValue: { receiptId } } })
  expect(audits.filter(entry => entry.diff.operation === 'V2_GRAPH_REBUILD_PROMOTED')).toHaveLength(1)
  expect(after.snapshots.filter(row => row.current).map(row => row.stateVersion)).toEqual([version])
  const read = route => request.get(`${runtimeApi()}/state/${route}`).query({ customerId, tenantId })
    .set('Authorization', bearer(member)).expect(200)
  const sources = (await read('sources')).body.data
  const facts = (await read('evidence')).body.data
  expect(sources.stateVersion).toBe(version)
  expect(facts.stateVersion).toBe(version)
  expect(sources.sourceRegistry.filter(row => receipt.sourceIds.includes(row.sourceId))).toHaveLength(2)
  const pending = facts.evidenceObjects.filter(row => receipt.evidenceObjectIds.includes(row.evidenceObjectId))
  expect(pending).toHaveLength(2)
  expect(pending.find(row => row.sourceId === bodySource)).toMatchObject({ reviewStatus: 'PENDING',
    sourceType: 'EMAIL', extractedFact: signedBody, sourceLocation: { receiptId, part: 'BODY' } })
  expect(pending.find(row => row.sourceId === attachmentSource)).toMatchObject({ reviewStatus: 'PENDING',
    sourceType: 'EMAIL_ATTACHMENT', lineageRef: bodySource, sourceLocation: { receiptId, part: 'ATTACHMENT', attachmentIndex: 1 } })

  const scans = scanner.connections
  scanner.reply = 'stream: unavailable ERROR\0'
  await postEnvelope(request, envelope).expect(200, '')
  expect(scanner.connections).toBe(scans)
  expect(isDeepStrictEqual(await screeningState(), after)).toBe(true)
}

test('two concurrent copies of one signed email commit one editable admission', async () => {
  const before = await seedScreenedDelivery()
  const id = '<editable-concurrent@fixture.invalid>'
  const envelope = signedEnvelope(recipient, id)
  app.locals.inboundEmailFixture = envelope.policy
  const gate = Promise.withResolvers()
  const sessions = new Set()
  let expired = false
  const timeout = setTimeout(() => { expired = true; gate.resolve() }, 6000)
  const original = Address.updateOne.bind(Address)
  jest.spyOn(Address, 'updateOne').mockImplementation((filter, update, options) => {
    const query = original(filter, update, options)
    if (filter._id === addressId && update.$inc?.admissions === 1) query.pre(async () => {
      // Both snapshots have passed the receipt lookup. The driver owns the actual contention and retry.
      const session = options.session
      expect(session.inTransaction()).toBe(true)
      expect(await Receipt.findById(digest(addressId + '\n' + id)).session(session).lean()).toBeNull()
      sessions.add(session.id.id.toString('hex'))
      if (sessions.size === 2) {
        clearTimeout(timeout)
        gate.resolve()
      }
      await gate.promise
    })
    return query
  })
  try {
    const deliver = () => postEnvelope(request, envelope).timeout({ deadline: 16000 }).expect(200, '')
    const outcomes = await Promise.allSettled([deliver(), deliver()])
    for (const outcome of outcomes) if (outcome.status === 'rejected') throw outcome.reason
    expect(expired).toBe(false)
    expect(sessions.size).toBe(2)
  } finally {
    clearTimeout(timeout)
    gate.resolve()
  }
  await expectOneEditableAdmission(before, id, envelope)
}, 25000)

test.each(['receipt', 'audit'])('a database-rejected editable %s rolls back staged evidence and permits exact retry', async target => {
  const before = await seedScreenedDelivery()
  const messageId = '<editable-rollback@fixture.invalid>'
  const envelope = signedEnvelope(recipient, messageId)
  app.locals.inboundEmailFixture = envelope.policy
  const receiptId = digest(addressId + '\n' + messageId)
  const runtimeId = before.runtime[0]._id
  const collection = (target === 'receipt' ? Receipt : Audit).collection
  const match = target === 'receipt' ? { _id: receiptId } : { action: 'RUNTIME_STATE_MUTATED',
    resourceId: runtimeId, systemActor: 'inbound-email-fixture', 'diff.nextValue.receiptId': receiptId }
  const db = mongoose.connection.db
  const originalRules = await db.collection(collection.name).options()
  const restore = effectiveRules(originalRules)
  const insertOne = collection.insertOne.bind(collection)
  const witnesses = []
  const insert = jest.spyOn(collection, 'insertOne').mockImplementation(async (doc, options) => {
    const session = options.session
    // Sequential reads see the new data in the real uncommitted transaction.
    const address = await Address.findById(addressId).session(session).lean()
    const runtime = await mongoose.model('RuntimeInstance').collection.findOne({ _id: runtimeId }, { session })
    const current = { runtimeInstanceId: runtimeId, stateVersion: runtime.stateVersion, current: true }
    const ids = ['email_' + receiptId, 'email_attachment_' + receiptId + '_1']
    const sources = await mongoose.model('RuntimeEvidenceSource').countDocuments({ ...current, sourceId: { $in: ids } }).session(session)
    const facts = await mongoose.model('RuntimeEvidenceObject').countDocuments({ ...current, sourceId: { $in: ids }, reviewStatus: 'PENDING' }).session(session)
    const audit = target === 'receipt' ? await Audit.findById(doc.auditId).session(session) : null
    const witness = { activeTransaction: session.inTransaction(), admissions: address.admissions, version: runtime.stateVersion,
      sources, facts, receiptId: target === 'receipt' ? doc._id : doc.diff.nextValue.receiptId,
      stagedSignedAudit: audit ? audit.diff.nextValue.receiptId === receiptId && audit.verifySignature() : false }
    witnesses.push(witness)
    try { return await insertOne(doc, options) }
    catch (error) { witness.databaseCode = error.code; throw error }
  })
  try {
    await db.command({ collMod: collection.name, validator: { $and: [restore.validator, { $nor: [match] }] },
      validationLevel: 'strict', validationAction: 'error' })
    await postEnvelope(request, envelope).expect(503, '')
    expect(witnesses).toHaveLength(1)
    expect(witnesses[0]).toMatchObject({ activeTransaction: true, admissions: before.addresses[0].admissions + 1,
      sources: 2, facts: 2, receiptId, stagedSignedAudit: target === 'receipt', databaseCode: 121 })
    expect(witnesses[0].version).not.toBe(before.runtime[0].stateVersion)
    expect(isDeepStrictEqual(await screeningState(), before)).toBe(true)
  } finally {
    insert.mockRestore()
    await db.command({ collMod: collection.name, ...restore })
    expect(effectiveRules(await db.collection(collection.name).options())).toEqual(restore)
  }
  await postEnvelope(request, envelope).expect(200, '')
  await expectOneEditableAdmission(before, messageId, envelope)
}, 25000)

const reviewerInputs = { companyWebsite: 'https://account.example.invalid', companyName: 'Fixture Account',
  marketRegion: 'Northern Europe', targetOffer: 'Purchasing review' }
const runtimeApi = () => `/api/v1/runtime-instances/${scope.runtimeInstanceKey}`
const bearer = id => 'Bearer ' + tokens.get(id)

async function decideEvidence(evidenceId, reviewStatus, actor = reviewer, status = 200) {
  const current = await mongoose.model('RuntimeInstance').findById(scope.runtimeInstanceId).select('updatedAt').lean()
  return request.patch(`${runtimeApi()}/discovery-evidence/${evidenceId}/review`).set('Authorization', bearer(actor))
    .send({ expectedUpdatedAt: current.updatedAt.toISOString(), reviewStatus,
      ...(reviewStatus === 'REJECTED' ? { rationale: 'The reviewer could not verify this statement.' } : {}) }).expect(status)
}

async function refreshReviewInputs(updatedAt) {
  // Standard with no explicit website sources records these manual inputs locally.
  const saved = await request.patch(`${runtimeApi()}/discovery-inputs`).set('Authorization', bearer(reviewer))
    .send({ expectedUpdatedAt: updatedAt.toISOString(), acquisitionProfile: 'STANDARD', inputs: reviewerInputs })
  expect({ status: saved.status, error: saved.body.error?.code, reason: saved.body.error?.details?.reason,
    message: saved.body.error?.message }).toEqual({ status: 200 })
  return saved.body.data.discovery
}

async function reviewReadyDraft() {
  const draft = await createDraftRuntime()
  await refreshReviewInputs(draft.updatedAt)
  const current = await mongoose.model('RuntimeInstance').collection.findOne({ _id: draft._id })
  const pack = current.framework_state.evidence_pack
  expect(pack.evidenceReady).toBe(true)
  expect(pack.needsRefresh).toBe(false)
  for (const area of ['Company', 'Markets', 'Products']) {
    const item = pack.evidenceObjects.find(row => row.coverageArea === area)
    await decideEvidence(item.evidenceObjectId, 'ACCEPTED')
  }
  const refreshed = await mongoose.model('RuntimeInstance').collection.findOne({ _id: draft._id })
  const health = refreshed.framework_state.evidence_pack.discoveryHealth
  expect(health.coveragePercent).toBe(30)
  expect(health.acceptedEvidenceCount).toBe(3)
  expect(health.readiness.blockerReasons).toContain('COVERAGE_BELOW_READINESS_THRESHOLD')
  return health
}

test('a blank draft reports the same review blocker in the evidence API and storage until an ordinary refresh', async () => {
  const admitted = await seedScreenedDelivery()
  const [receipt] = admitted.receipts
  expect(receipt.evidenceObjectIds.length).toBe(2)
  async function expectReadiness(state, ready) {
    const view = await request.get(`${runtimeApi()}/evidence`).set('Authorization', bearer(reviewer)).expect(200)
    const shown = view.body.data.discovery
    const stored = state.runtime[0].framework_state.evidence_pack
    const blocker = 'DISCOVERY_EVIDENCE_NOT_READY'
    expect(shown.evidenceReady).toBe(ready)
    expect(shown.discoveryHealth.readiness.blockerReasons.includes(blocker)).toBe(!ready)
    expect(stored.discoveryHealth.readiness.blockerReasons.includes(blocker)).toBe(!ready)
    for (const id of receipt.evidenceObjectIds) {
      expect(shown.evidenceObjects.find(row => row.evidenceObjectId === id)?.reviewStatus).toBe('PENDING')
      expect(state.objects.find(row => row.current && row.evidenceObjectId === id)?.reviewStatus).toBe('PENDING')
    }
  }
  await expectReadiness(admitted, false)
  const refused = await decideEvidence(receipt.evidenceObjectIds[0], 'ACCEPTED', reviewer, 409)
  expect(refused.body.error.details.reason).toBe('RUNTIME_ACTION_NOT_AVAILABLE')
  expect(isDeepStrictEqual(await screeningState(), admitted)).toBe(true)
  await refreshReviewInputs(admitted.runtime[0].updatedAt)
  const refreshed = await screeningState()
  expect(refreshed.receipts).toEqual(admitted.receipts)
  await expectReadiness(refreshed, true)
})

test('pack lifecycle requires a decision per inbound item after an accepted pack reopens', async () => {
  await reviewReadyDraft()
  const packOf = state => state.runtime[0].framework_state.evidence_pack
  async function acceptPack(status) {
    const current = await screeningState()
    const call = request.patch(`${runtimeApi()}/discovery-acceptance`)
    const result = await call.set('Authorization', bearer(reviewer))
      .send({ expectedUpdatedAt: current.runtime[0].updatedAt.toISOString() })
    expect({ status: result.status, message: result.body.error?.message }).toEqual({
      status, message: status === 409 ? 'Review each inbound email and attachment before accepting the evidence pack.' : undefined,
    })
    if (status === 409) expect(isDeepStrictEqual(await screeningState(), current)).toBe(true)
  }
  await acceptPack(200)
  const original = packOf(await screeningState())
  expect(original.accepted).toBe(true)
  const deliver = () => signedDelivery(recipient, '<after-acceptance@fixture.invalid>').expect(200)
  await deliver()
  const admitted = await screeningState()
  expect(admitted.receipts).toHaveLength(1)
  const ids = admitted.receipts[0].evidenceObjectIds
  expect(ids).toHaveLength(2)
  const pack = packOf(admitted)
  expect(pack).toMatchObject({ accepted: false, state: { accepted: false, status: 'EVIDENCE_READY' } })
  expect(pack.acceptedBy).toBeUndefined()
  expect(pack.acceptedAt).toBeUndefined()
  expect(pack.discoveryHealth.coveragePercent).toBe(original.discoveryHealth.coveragePercent)
  async function checkItems(expected) {
    const state = await screeningState()
    const view = await request.get(`${runtimeApi()}/evidence`).set('Authorization', bearer(reviewer)).expect(200)
    expect(packOf(state).evidenceObjects).toEqual(expect.arrayContaining(original.evidenceObjects))
    for (const rows of [packOf(state).evidenceObjects, state.objects.filter(row => row.current), view.body.data.discovery.evidenceObjects]) {
      expect(ids.map(id => rows.find(row => row.evidenceObjectId === id)?.reviewStatus)).toEqual(expected)
    }
  }
  await checkItems(['PENDING', 'PENDING'])
  await acceptPack(409)
  await decideEvidence(ids[0], 'ACCEPTED')
  await checkItems(['ACCEPTED', 'PENDING'])
  await acceptPack(409)
  await decideEvidence(ids[1], 'REJECTED')
  await acceptPack(200)
  await checkItems(['ACCEPTED', 'REJECTED'])
  const final = await screeningState()
  expect(packOf(final).accepted).toBe(true)
  await deliver()
  expect(isDeepStrictEqual(await screeningState(), final)).toBe(true)
})

test.each(['BODY', 'ATTACHMENT'])('tenant review of the %s changes only its own eligibility and preserves the signed email material', async first => {
  const baseline = await reviewReadyDraft()
  const readGraph = async () => (await request.get(`${runtimeApi()}/intelligence-graph/coverage`)
    .set('Authorization', bearer(member)).expect(200)).body.data
  const graphBaseline = await readGraph()
  expect(graphBaseline.available).toBe(true)
  const rawBody = ' The purchasing team  needs a decision.\r\n\r\nKeep the original wording.\r\n'
  const attachment = Buffer.from('The case study records how long the purchasing review took at the test site.')
  const message = signedEnvelope(recipient, '<human-review@fixture.invalid>', undefined, { body: rawBody, pinnedAttachment: attachment })
  app.locals.inboundEmailFixture = message.policy
  await postEnvelope(request, message).expect(200, '')
  const admitted = await screeningState()
  const [receipt] = admitted.receipts
  const parts = Object.fromEntries(admitted.objects.filter(row => row.current && receipt.evidenceObjectIds.includes(row.evidenceObjectId))
    .map(row => [row.sourceLocation.part, row]))
  expect(Object.keys(parts).sort()).toEqual(['ATTACHMENT', 'BODY'])
  expect(parts.BODY.extractedFact === rawBody).toBe(true)
  expect(admitted.sources.find(row => row.current && row.sourceId === parts.BODY.sourceId).contentHash)
    .toBe('sha256:' + digest(rawBody))
  expect(parts.ATTACHMENT.extractedFact.endsWith(attachment.toString('utf8'))).toBe(true)
  const readState = path => request.get(`${runtimeApi()}/state/${path}`).query({ customerId, tenantId }).set('Authorization', bearer(member)).expect(200)

  async function checkReview(bodyStatus, attachmentStatus) {
    const expected = { BODY: bodyStatus, ATTACHMENT: attachmentStatus }
    const stored = await screeningState()
    const pack = stored.runtime[0].framework_state.evidence_pack
    const health = pack.discoveryHealth
    const accepted = Object.values(expected).filter(status => status === 'ACCEPTED').length
    const pending = Object.values(expected).filter(status => status === 'PENDING').length
    const attachmentCounts = attachmentStatus === 'ACCEPTED'
    expect(stored.receipts).toEqual(admitted.receipts)
    expect(stored.addresses).toEqual(admitted.addresses)
    expect(health.sourceCount).toBe(baseline.sourceCount + 2)
    expect(health.acceptedEvidenceCount).toBe(baseline.acceptedEvidenceCount + accepted)
    expect(health.pendingReviewCount).toBe(baseline.pendingReviewCount + pending)
    expect(health.rejectedEvidenceCount).toBe(baseline.rejectedEvidenceCount + 2 - accepted - pending)
    expect(health.readiness.sourceCount).toBe(baseline.readiness.sourceCount + accepted)
    expect(health.coveragePercent).toBe(attachmentCounts ? 40 : 30)
    const decisionCounts = { acceptedEvidenceCount: health.acceptedEvidenceCount, pendingReviewCount: health.pendingReviewCount,
      rejectedEvidenceCount: health.rejectedEvidenceCount }
    for (const coverage of [pack.evidence.coverage, pack.acquisition.coverage]) {
      expect(coverage).toMatchObject({ ...decisionCounts, score: 100 })
    }
    expect(health.readiness.coveragePercent).toBe(health.coveragePercent)
    expect(pack.acquisition.discoveryHealth.coveragePercent).toBe(health.coveragePercent)
    for (const effectiveness of [pack.acquisitionEffectiveness, pack.acquisition.effectiveness]) {
      expect(effectiveness.metrics).toMatchObject({ ...decisionCounts, coveragePercent: health.coveragePercent })
    }
    expect(health.coverageAreas.find(row => row.area === 'Proof')).toMatchObject({ state: attachmentCounts ? 'ADEQUATE' : 'MISSING',
      acceptedEvidenceCount: Number(attachmentCounts), pendingReviewCount: Number(attachmentStatus === 'PENDING') })
    const graph = (await readGraph()).coverage
    expect(graph.unclassifiedEvidenceCount).toBe(graphBaseline.coverage.unclassifiedEvidenceCount + Number(bodyStatus === 'ACCEPTED'))
    expect(graph.coveredDomainCount).toBe(graph.domains.filter(row => row.connectedEvidenceCount > 0).length)
    const proof = graph.domains.find(row => row.domain === 'Proof')
    expect(proof.acceptedEvidenceCount).toBe(Number(attachmentCounts))
    expect(proof.connectedEvidenceCount).toBe(Number(attachmentCounts))
    expect(proof.sourceFacts.resolvedSourceCount).toBe(Number(attachmentCounts))
    expect(proof.sourceFacts.sourceTypeCounts).toEqual(attachmentCounts ? [{ sourceType: 'EMAIL_ATTACHMENT', count: 1 }] : [])
    expect(graph.coveredDomainCount).toBe(graphBaseline.coverage.coveredDomainCount + Number(attachmentCounts))
    expect(graph.coveragePercent).toBe(Math.round(100 * graph.coveredDomainCount / graph.totalDomainCount))
    const published = (await readState('discovery-health')).body.data.discoveryHealth
    expect(published.available).toBe(true)
    expect(published.assessment.state).toBe(health.readiness.state)
    expect(published.assessment.blockerReasons.includes('COVERAGE_BELOW_READINESS_THRESHOLD')).toBe(!attachmentCounts)
    const listing = (await readState('evidence')).body.data.evidenceObjects
    const registry = (await readState('sources')).body.data.sourceRegistry
    for (const [part, original] of Object.entries(parts)) {
      const status = expected[part]
      const shown = listing.find(row => row.evidenceObjectId === original.evidenceObjectId)
      const source = registry.find(row => row.sourceId === original.sourceId)
      const originalSource = admitted.sources.find(row => row.current && row.sourceId === original.sourceId)
      expect(source).toMatchObject({ sourceType: originalSource.sourceType, lineageRef: originalSource.lineageRef })
      const currentSource = stored.sources.find(row => row.current && row.sourceId === original.sourceId)
      expect(currentSource.contentHash).toBe(originalSource.contentHash)
      expect(shown).toMatchObject({ sourceId: original.sourceId, lineageRef: original.lineageRef,
        sourceType: original.sourceType, sourceLocation: original.sourceLocation, reviewStatus: status })
      expect(shown.extractedFact === original.extractedFact).toBe(true)
      const native = stored.objects.find(row => row.current && row.evidenceObjectId === original.evidenceObjectId)
      expect(native.reviewStatus).toBe(status)
      if (status !== 'PENDING') {
        const approve = status === 'ACCEPTED'
        expect(native[approve ? 'acceptedBy' : 'rejectedBy']).toBe(reviewer)
        expect(Date.parse(native[approve ? 'acceptanceTimestamp' : 'rejectionTimestamp'])).toBeGreaterThan(0)
        if (!approve) expect(native.reviewRationale).toBe('The reviewer could not verify this statement.')
      }
    }
    return stored
  }

  await checkReview('PENDING', 'PENDING')
  await decideEvidence(parts[first].evidenceObjectId, 'ACCEPTED', member, 403)
  expect(isDeepStrictEqual(await screeningState(), admitted)).toBe(true)
  const sibling = first === 'BODY' ? 'ATTACHMENT' : 'BODY'
  const decisions = { BODY: 'PENDING', ATTACHMENT: 'PENDING' }
  for (const [part, status] of [[first, 'ACCEPTED'], [sibling, 'REJECTED'], [first, 'REJECTED']]) {
    const id = parts[part].evidenceObjectId
    const result = await decideEvidence(id, status)
    decisions[part] = status
    const recorded = await checkReview(decisions.BODY, decisions.ATTACHMENT)
    expect(result.body.data.discovery.discoveryHealth.coveragePercent).toBe(recorded.runtime[0].framework_state.evidence_pack.discoveryHealth.coveragePercent)
    const audits = await Audit.find({ resourceId: scope.runtimeInstanceId, 'diff.evidenceDecision.evidenceObjectId': id, 'diff.evidenceDecision.reviewStatus': status })
    expect(audits.length).toBe(1)
    const [audit] = audits
    expect(String(audit.actorUserId)).toBe(reviewer)
    expect(audit.actorType).toBe('USER')
    expect(audit.diff.evidenceDecision).toMatchObject({ sourceId: parts[part].sourceId, reviewedBy: reviewer, reviewStatus: status })
    expect(audit.verifySignature()).toBe(true)
    const promotions = await Audit.find({ resourceId: scope.runtimeInstanceId, action: 'RUNTIME_STATE_MUTATED',
      'diff.operation': 'V2_GRAPH_REBUILD_PROMOTED', 'diff.sourceStateVersion': recorded.runtime[0].stateVersion })
    expect(promotions.length).toBe(1)
    expect(promotions[0].actorType).toBe('USER')
    expect(String(promotions[0].actorUserId)).toBe(reviewer)
    expect(promotions[0].verifySignature()).toBe(true)
    if (part === sibling) {
      await postEnvelope(request, message).expect(200, '')
      expect(isDeepStrictEqual(await screeningState(), recorded)).toBe(true)
      const refreshed = await refreshReviewInputs(recorded.runtime[0].updatedAt)
      expect(refreshed.acquisition.coverage.acceptedEvidenceCount).toBe(baseline.acceptedEvidenceCount + 1)
      expect(refreshed.acquisition.coverage.pendingReviewCount).toBe(baseline.pendingReviewCount)
      expect(refreshed.acquisition.coverage.rejectedEvidenceCount).toBe(baseline.rejectedEvidenceCount + 1)
      await checkReview(decisions.BODY, decisions.ATTACHMENT)
    }
  }
  const reviewed = await screeningState()
  await postEnvelope(request, message).expect(200, '')
  expect(isDeepStrictEqual(await screeningState(), reviewed)).toBe(true)
  expect(scanner.connections).toBe(1)
}, 30000)

test('an exact signed delivery replay after an API process restart uses the original receipt and reviewable evidence', async () => {
  const { startInboundEmailBackend } = await import('./fixtures/inboundEmailBackendProcess.js')
  const draft = await createDraftRuntime()
  const originalId = '<process-restart@fixture.invalid>'
  const original = signedEnvelope(recipient, originalId)
  const options = { mongoUri: replica.getUri('test'), policy: original.policy, scannerPort: scanner.port,
    jwtSecret: process.env.JWT_SECRET, jwtRefreshSecret: process.env.JWT_REFRESH_SECRET, auditSecret: process.env.AUDIT_SIGNATURE_SECRET }
  const httpTimeout = { response: 8000, deadline: 10000 }
  const send = (client, message) => postEnvelope(client, message).timeout(httpTimeout)
  let backend = await startInboundEmailBackend(options)
  try {
    const firstPid = backend.pid
    await send(supertest(backend.origin), original).expect(200, '')
    const admitted = await screeningState()
    expect(admitted.receipts.length).toBe(1)
    const [receipt] = admitted.receipts
    expect(receipt).toMatchObject({ _id: digest(addressId + '\n' + originalId), messageId: originalId,
      firstDeliveryHash: digest(original.signature), disposition: 'EVIDENCE_REGISTERED', stateVersion: admitted.runtime[0].stateVersion })
    expect(receipt.stateVersion).not.toBe(draft.stateVersion)
    expect(admitted.addresses[0].admissions).toBe(5)
    const auditsForRuntime = await Audit.find({ resourceId: scope.runtimeInstanceId })
    expect(auditsForRuntime.every(entry => entry.verifySignature())).toBe(true)
    const admissions = auditsForRuntime.filter(entry => entry.action === 'RUNTIME_STATE_MUTATED'
      && entry.diff?.runtimePath === 'framework_state.evidence_pack')
    expect(admissions.length).toBe(1)
    const [audit] = admissions
    expect(audit).toMatchObject({ action: 'RUNTIME_STATE_MUTATED', actorType: 'SERVICE', systemActor: 'inbound-email-fixture' })
    expect(audit._id.equals(receipt.auditId)).toBe(true)
    expect(audit.diff.runtimePath).toBe('framework_state.evidence_pack')
    expect(audit.diff.nextValue.receiptId).toBe(receipt._id)
    expect(receipt.sourceIds).toHaveLength(2)
    const [bodyId, attachmentId] = receipt.sourceIds
    const sources = admitted.sources.filter(row => row.current)
    expect(sources).toHaveLength(2)
    expect(sources.find(row => row.sourceId === bodyId)).toMatchObject({ sourceType: 'EMAIL', lineageRef: receipt._id })
    expect(sources.find(row => row.sourceId === attachmentId)).toMatchObject({ sourceType: 'EMAIL_ATTACHMENT', lineageRef: bodyId })
    const objects = admitted.objects.filter(row => row.current)
    expect(objects).toHaveLength(2)
    expect(objects.map(row => row.evidenceObjectId).sort()).toEqual([...receipt.evidenceObjectIds].sort())
    expect(new Set(objects.map(row => row.sourceId))).toEqual(new Set(receipt.sourceIds))
    expect(objects.every(row => row.reviewStatus === 'PENDING')).toBe(true)
    expect(scanner.submissions).toEqual([signedAttachment])
    expect(await backend.stop()).toBe(0)
    backend = null

    scanner.reply = 'stream: scanner unavailable ERROR\0'
    backend = await startInboundEmailBackend(options)
    expect(backend.pid).not.toBe(firstPid)
    const afterRestart = await screeningState()
    expect(isDeepStrictEqual(afterRestart, admitted)).toBe(true)
    const client = supertest(backend.origin)
    const read = (route, query = {}) => client.get(`/api/v1/runtime-instances/${scope.runtimeInstanceKey}/state/${route}`)
      .query({ customerId, tenantId, ...query }).set('Authorization', 'Bearer ' + tokens.get(member)).timeout(httpTimeout).expect(200)
    const listed = (await read('sources')).body.data
    expect(listed.stateVersion).toBe(receipt.stateVersion)
    expect(listed.sourceRegistry.map(row => row.sourceId).sort()).toEqual([...receipt.sourceIds].sort())
    expect(listed.sourceRegistry.find(row => row.sourceId === attachmentId)).toMatchObject({ sourceType: 'EMAIL_ATTACHMENT', lineageRef: bodyId })
    const pending = (await read('evidence', { reviewStatus: 'PENDING' })).body.data
    expect(pending.stateVersion).toBe(receipt.stateVersion)
    expect(pending.evidenceObjects.map(row => row.evidenceObjectId).sort()).toEqual([...receipt.evidenceObjectIds].sort())
    expect(pending.evidenceObjects.every(row => row.reviewStatus === 'PENDING')).toBe(true)
    const bodyFact = pending.evidenceObjects.find(row => row.sourceId === bodyId)
    const attachmentFact = pending.evidenceObjects.find(row => row.sourceId === attachmentId)
    expect(bodyFact.sourceType).toBe('EMAIL')
    expect(bodyFact.extractedFact === signedBody).toBe(true)
    expect(attachmentFact.sourceType).toBe('EMAIL_ATTACHMENT')
    const storedFact = objects.find(row => row.sourceId === attachmentId).extractedFact
    expect(attachmentFact.extractedFact === storedFact && storedFact.endsWith(signedAttachment.toString('utf8'))).toBe(true)
    await send(client, original).expect(200, '')
    expect(scanner.connections).toBe(1)
    expect(scanner.submissions).toEqual([signedAttachment])
    expect(isDeepStrictEqual(await screeningState(), admitted)).toBe(true)
    const fresh = signedEnvelope(recipient, '<fresh-after-restart@fixture.invalid>')
    await send(client, fresh).expect(503, '')
    expect(scanner.connections).toBe(2)
    expect(scanner.submissions).toEqual([signedAttachment, signedAttachment])
    const finalState = await screeningState()
    expect(isDeepStrictEqual(finalState, admitted)).toBe(true)
    console.info(JSON.stringify({ proof: 'INBOUND_EMAIL_RESTART', firstPid, secondPid: backend.pid,
      scopedStateBefore: digest(JSON.stringify(admitted)), scopedStateAfter: digest(JSON.stringify(finalState)),
      receipts: finalState.receipts.length, currentSources: sources.length, pendingObjects: objects.length, scopedAudits: finalState.audits.length }))
  } finally { if (backend) expect(await backend.stop()).toBe(0) }
}, 90000)

test.each([
  ['a synthetic detection', 'stream: SyntheticFixture FOUND\0', 406],
  ['an unrecognised verdict', 'stream: unexpected\0', 503],
  ['an unconfigured scanner', undefined, 503],
])('%s stops a fresh signed delivery before extraction and preserves all scoped state', async (_case, reply, status) => {
  const before = await seedScreenedDelivery()
  if (reply === undefined) env.inboundEmailClamdPort = undefined
  else scanner.reply = reply
  await signedDelivery(recipient, '<new-email@fixture.invalid>').expect(status, '')
  expect(scanner.connections).toBe(reply === undefined ? 1 : 2)
  expect(scanner.submissions).toEqual(reply === undefined ? [signedAttachment] : [signedAttachment, signedAttachment])
  expect(extractDocument).toHaveBeenCalledTimes(1)
  expect(await screeningState()).toEqual(before)
})

test('a refused scanner connection can retry the same signed message once, and its accepted duplicate bypasses an outage', async () => {
  const before = await seedScreenedDelivery()
  const retryId = '<scan-retry@fixture.invalid>'
  const stoppedScanner = await startLoopbackClamd()
  await stoppedScanner.close()
  env.inboundEmailClamdPort = stoppedScanner.port
  await signedDelivery(recipient, retryId).expect(503, '')
  expect(await screeningState()).toEqual(before)
  env.inboundEmailClamdPort = scanner.port
  await signedDelivery(recipient, retryId).expect(200, '')
  const after = await screeningState()
  expect(after.addresses[0].admissions).toBe(before.addresses[0].admissions + 1)
  expect(after.receipts).toHaveLength(2)
  const receipt = after.receipts.find(row => row.messageId === retryId)
  expect(receipt.sourceIds).toHaveLength(2)
  const sources = after.sources.filter(row => row.current && receipt.sourceIds.includes(row.sourceId))
  expect(sources.map(row => row.sourceType).sort()).toEqual(['EMAIL', 'EMAIL_ATTACHMENT'])
  const objects = after.objects.filter(row => row.current && receipt.evidenceObjectIds.includes(row.evidenceObjectId))
  expect(objects.map(row => row.evidenceObjectId).sort()).toEqual([...receipt.evidenceObjectIds].sort())
  expect(new Set(objects.map(row => row.sourceId))).toEqual(new Set(receipt.sourceIds))
  expect(objects.every(row => row.reviewStatus === 'PENDING')).toBe(true)
  expect(after.audits.some(row => row._id.equals(receipt.auditId))).toBe(true)
  env.inboundEmailClamdPort = undefined
  await signedDelivery(recipient, retryId).expect(200, '')
  expect(await screeningState()).toEqual(after)
  expect(scanner.connections).toBe(2)
  expect(scanner.submissions).toEqual([signedAttachment, signedAttachment])
  expect(extractDocument).toHaveBeenCalledTimes(2)
})

test('a signed conflicting subject during a scanner outage creates only the identity-conflict audit', async () => {
  const before = await seedScreenedDelivery()
  const [receipt] = before.receipts
  // Keep the listener observable; every attempted scan would return an error.
  scanner.reply = 'stream: scanner unavailable ERROR\0'
  await signedDelivery(recipient, receipt.messageId, undefined, { subject: 'Changed synthetic subject' }).expect(406, '')
  const after = await screeningState()
  const conflicts = after.audits.filter(row => row.action === 'INBOUND_EMAIL_IDENTITY_CONFLICT')
  expect(conflicts).toHaveLength(1)
  const [conflict] = conflicts
  expect(conflict.diff).toMatchObject({ receiptId: receipt._id, receivedContentHash: expect.stringMatching(/^[a-f0-9]{64}$/) })
  expect(conflict.diff.receivedContentHash).not.toBe(receipt.payloadHash)
  expect((await Audit.findById(conflict._id)).verifySignature()).toBe(true)
  expect({ ...after, audits: after.audits.filter(row => !row._id.equals(conflict._id)) }).toEqual(before)
  await signedDelivery(recipient, receipt.messageId).expect(200, '')
  expect(await screeningState()).toEqual(after)
  expect(scanner.connections).toBe(1)
  expect(scanner.submissions).toEqual([signedAttachment])
  expect(extractDocument).toHaveBeenCalledTimes(1)
})

test('invalid signatures, unpinned bytes and unmapped recipients never reach the scanner or the extractor', async () => {
  const before = await seedScreenedDelivery()
  const id = '<unauthorised@fixture.invalid>'
  await signedDelivery(recipient, id).set('x-mailgun-signature', '0'.repeat(64)).expect(406, '')
  await signedDelivery(recipient, id, undefined, { attachment: Buffer.from('A different harmless attachment.') }).expect(406, '')
  await signedDelivery(`dev-p-${randomBytes(16).toString('hex')}@evidence.invalid`, id).expect(406, '')
  expect(scanner.connections).toBe(1)
  expect(scanner.submissions).toEqual([signedAttachment])
  expect(extractDocument).toHaveBeenCalledTimes(1)
  expect(await screeningState()).toEqual(before)
})

async function frozenMembership(state) {
  const { readVerifiedRuntimeEvidenceSnapshot } = await import('../services/runtimeEvidenceSnapshotService.js')
  const [runtime] = state.runtime
  const verified = await readVerifiedRuntimeEvidenceSnapshot({ runtime, pointer: runtime.lockedEvidenceSnapshot })
  expect(verified).toMatchObject({ available: true, completeness: 'VERIFIED', verification: { auditLinkVerified: true } })
  expect(verified.counts.sources).toBeGreaterThan(0)
  expect(verified.counts.evidence).toBeGreaterThan(0)
  return verified
}

async function lockCurrentRevision() {
  const { lockInboundEmailRevision } = await import('./fixtures/lockedInboundEmailRevision.js')
  await lockInboundEmailRevision({ runtimeInstanceId: scope.runtimeInstanceId, actorUserId: operator })
  const before = await screeningState()
  return { before, verified: await frozenMembership(before) }
}

async function expectOnlyHeld(before, messageId) {
  const after = await screeningState()
  const id = digest(addressId + '\n' + messageId)
  const held = after.receipts.find(row => row._id === id)
  expect(held).toMatchObject({ disposition: 'HELD_IMMUTABLE_REVISION', addressId, messageId,
    stateVersion: before.runtime[0].stateVersion, sourceIds: [], evidenceObjectIds: [],
    heldMessage: { subject: 'Synthetic message', body: signedBody, attachment: { fileName: 'synthetic.txt',
      mimeType: 'text/plain', sizeBytes: signedAttachment.length, sha256: digest(signedAttachment),
      contentBase64: signedAttachment.toString('base64') } } })
  for (const [field, value] of Object.entries(scope)) expect(String(held[field])).toBe(value)
  expect(await Receipt.findById(id).lean()).not.toHaveProperty('heldMessage')
  expect((await Receipt.findById(id).select('+heldMessage').lean()).heldMessage).toEqual(held.heldMessage)
  const audit = await Audit.findById(held.auditId)
  expect(audit.action).toBe('INBOUND_EMAIL_HELD')
  expect(audit.verifySignature()).toBe(true)
  for (const privateValue of [signedBody, signedAttachment.toString('base64'), recipient]) {
    expect(JSON.stringify(audit)).not.toContain(privateValue)
  }
  expect(after.addresses).toEqual(before.addresses.map(row => ({ ...row, admissions: row.admissions + 1 })))
  expect({ ...after, addresses: before.addresses, receipts: after.receipts.filter(row => row._id !== id),
    audits: after.audits.filter(row => !row._id.equals(held.auditId)) }).toEqual(before)
  return after
}

test('concurrent signed mail to a locked revision commits one private receipt and preserves its verified membership', async () => {
  await seedScreenedDelivery()
  const { before, verified } = await lockCurrentRevision()
  const id = '<held-email@fixture.invalid>'
  await Promise.all([signedDelivery(recipient, id).expect(200, ''), signedDelivery(recipient, id).expect(200, '')])
  const after = await expectOnlyHeld(before, id)
  expect(await frozenMembership(after)).toEqual(verified)
  const scans = scanner.connections
  expect(scans).toBeGreaterThan(1)
  expect(scanner.submissions).toHaveLength(scans)
  expect(scanner.submissions.every(bytes => bytes.equals(signedAttachment))).toBe(true)
  scanner.reply = 'stream: scanner unavailable ERROR\0'
  await signedDelivery(recipient, id).expect(200, '')
  expect(await screeningState()).toEqual(after)
  await signedDelivery(recipient, id, undefined, { subject: 'Changed held subject' }).expect(406, '')
  const conflictState = await screeningState()
  const [conflict] = conflictState.audits.filter(row => row.action === 'INBOUND_EMAIL_IDENTITY_CONFLICT')
  expect(conflict.diff.receiptId).toBe(digest(addressId + '\n' + id))
  expect((await Audit.findById(conflict._id)).verifySignature()).toBe(true)
  expect({ ...conflictState, audits: conflictState.audits.filter(row => !row._id.equals(conflict._id)) }).toEqual(after)
  expect(await frozenMembership(conflictState)).toEqual(verified)
  expect(scanner.connections).toBe(scans)
  expect(extractDocument).toHaveBeenCalledTimes(1)
})

test.each(['audit', 'receipt'])('failing the required held %s rolls back the admission and permits an exact retry', async destination => {
  await seedScreenedDelivery()
  const { before, verified } = await lockCurrentRevision()
  const write = destination === 'audit' ? jest.spyOn(Audit, 'createLog') : jest.spyOn(Receipt, 'create')
  write.mockRejectedValueOnce(new Error('Injected held ' + destination + ' failure'))
  const id = '<held-rollback@fixture.invalid>'
  await signedDelivery(recipient, id).expect(503, '')
  expect(write).toHaveBeenCalledTimes(1)
  expect(await screeningState()).toEqual(before)
  await signedDelivery(recipient, id).expect(200, '')
  expect(await frozenMembership(await expectOnlyHeld(before, id))).toEqual(verified)
  expect(extractDocument).toHaveBeenCalledTimes(1)
})

test('a locked target retains no held content when screening flags the attachment or is unavailable', async () => {
  await seedScreenedDelivery()
  const { before, verified } = await lockCurrentRevision()
  for (const [reply, status] of [['stream: SyntheticFixture FOUND\0', 406], ['stream: unavailable ERROR\0', 503]]) {
    scanner.reply = reply
    await signedDelivery(recipient, '<held-scan@fixture.invalid>').expect(status, '')
    expect(await screeningState()).toEqual(before)
  }
  expect(scanner.submissions).toEqual([signedAttachment, signedAttachment, signedAttachment])
  expect(extractDocument).toHaveBeenCalledTimes(1)
  expect(await frozenMembership(await screeningState())).toEqual(verified)
})

test.each(['APPROVED', 'PUBLISHED'])('an ACTIVE revision with lifecycle stage %s holds signed email without extraction', async stage => {
  const runtime = await createDraftRuntime()
  await mongoose.model('RuntimeInstance').collection.updateOne({ _id: runtime._id }, { $set: { 'framework_state.lifecycle.stage': stage } })
  const before = await screeningState()
  const id = '<lifecycle-hold@fixture.invalid>'
  await signedDelivery(recipient, id).expect(200, '')
  await expectOnlyHeld(before, id)
  expect(scanner.submissions).toEqual([signedAttachment])
  expect(extractDocument).not.toHaveBeenCalled()
})

async function deliverAcrossConcurrentChange(pendingRequest, change) {
  const finishedExtraction = Promise.withResolvers(), resume = Promise.withResolvers()
  const realExtract = extractDocument.getMockImplementation()
  let pauseNext = true
  extractDocument.mockImplementation(async (...args) => {
    if (!pauseNext) return realExtract(...args)
    pauseNext = false
    const extracted = await realExtract(...args)
    finishedExtraction.resolve()
    await resume.promise
    return extracted
  })
  const delivery = pendingRequest.then(result => result)
  let concurrent, response
  try {
    await Promise.race([finishedExtraction.promise, delivery.then(() => { throw new Error('Delivery ended before extraction.') })])
    concurrent = await change()
  } finally {
    resume.resolve()
    try { response = await delivery } finally { extractDocument.mockImplementation(realExtract) }
  }
  return { response, concurrent }
}

test('a lock committed during an editable delivery causes its first request to hold the mail outside the frozen evidence', async () => {
  await seedScreenedDelivery()
  const id = '<newly-locked@fixture.invalid>'
  const { response, concurrent: locked } = await deliverAcrossConcurrentChange(signedDelivery(recipient, id), lockCurrentRevision)
  expect(response.status).toBe(200)
  expect(response.text).toBe('')
  expect(await frozenMembership(await expectOnlyHeld(locked.before, id))).toEqual(locked.verified)
  expect(scanner.submissions).toEqual([signedAttachment, signedAttachment])
  expect(extractDocument).toHaveBeenCalledTimes(2)
})

test('a competing editable delivery makes the stale request retry and register ordinary evidence', async () => {
  const before = await seedScreenedDelivery()
  const id = '<stale-editable@fixture.invalid>'
  const { response, concurrent } = await deliverAcrossConcurrentChange(signedDelivery(recipient, id), async () => {
    await signedDelivery(recipient, '<concurrent-editable@fixture.invalid>').expect(200, '')
    return screeningState()
  })
  expect(concurrent.runtime[0].status).toBe('ACTIVE')
  expect(concurrent.runtime[0].stateVersion).not.toBe(before.runtime[0].stateVersion)
  expect(concurrent.runtime[0].updatedAt.getTime()).toBeGreaterThan(before.runtime[0].updatedAt.getTime())
  expect(concurrent.addresses[0].admissions).toBe(before.addresses[0].admissions + 1)
  expect(response.status).toBe(503)
  expect(response.text).toBe('')
  expect(await screeningState()).toEqual(concurrent)
  await signedDelivery(recipient, id).expect(200, '')
  const recovered = await screeningState()
  const receipt = recovered.receipts.find(row => row.messageId === id)
  expect(receipt).toMatchObject({ disposition: 'EVIDENCE_REGISTERED', stateVersion: recovered.runtime[0].stateVersion })
  expect(receipt).not.toHaveProperty('heldMessage')
  expect(receipt.sourceIds).toHaveLength(2)
  expect(recovered.sources.filter(row => row.current && receipt.sourceIds.includes(row.sourceId))
    .map(row => row.sourceType).sort()).toEqual(['EMAIL', 'EMAIL_ATTACHMENT'])
  expect(recovered.objects.filter(row => row.current && receipt.evidenceObjectIds.includes(row.evidenceObjectId))
    .map(row => row.evidenceObjectId).sort()).toEqual([...receipt.evidenceObjectIds].sort())
  expect(receipt.evidenceObjectIds.length).toBeGreaterThan(0)
  expect((await Audit.findById(receipt.auditId)).verifySignature()).toBe(true)
  expect(recovered.receipts).toHaveLength(concurrent.receipts.length + 1)
  expect(recovered.addresses[0].admissions).toBe(concurrent.addresses[0].admissions + 1)
  expect(recovered.audits.some(row => row.action === 'INBOUND_EMAIL_HELD')).toBe(false)
})

test('an ordinary running revision cannot treat its editing restriction as permission to hold incoming mail', async () => {
  const runtime = await createDraftRuntime()
  await mongoose.model('RuntimeInstance').collection.updateOne({ _id: runtime._id }, { $set: { executionStatus: 'RUNNING' } })
  const before = await screeningState()
  await signedDelivery(recipient, '<running@fixture.invalid>').expect(503, '')
  expect(await screeningState()).toEqual(before)
})

test('the native controlled-replay marker excludes an immutable revision from incoming mail', async () => {
  const { validateControlledReplayIsolation } = await import('../services/controlledReplayIsolationService.js')
  const runtime = await createDraftRuntime()
  const marker = validateControlledReplayIsolation({ contractVersion: 'controlled-replay-runtime-isolation.v1',
    classification: 'CONTROLLED_SYNTHETIC_REPLAY', scope: { customerId, tenantId, runtimeInstanceId: scope.runtimeInstanceId },
    runtimeInstanceKey: scope.runtimeInstanceKey, bindingDigest: 'sha256:' + digest('synthetic isolated binding') }, runtime)
  await mongoose.model('RuntimeInstance').collection.updateOne({ _id: runtime._id }, { $set: {
    controlledReplayIsolation: marker, 'framework_state.lifecycle.stage': 'APPROVED',
  } })
  const before = await screeningState()
  await signedDelivery(recipient, '<isolated@fixture.invalid>').expect(406, '')
  expect(await screeningState()).toEqual(before)
  expect(scanner.connections).toBe(0)
  expect(extractDocument).not.toHaveBeenCalled()
})

test('a current native source marker alone blocks an accepted email replay before its receipt lookup', async () => {
  const admitted = await seedScreenedDelivery()
  const { CONTROLLED_REPLAY_BINDINGS } = await import('../constants/controlledReplayBindings.js')
  const { storedControlledReplayBindingDigest, validateStoredControlledReplayProvenance } = await import('../services/controlledReplayContract.js')
  const native = { customerId, tenantId, runtimeInstanceId: scope.runtimeInstanceId }
  const binding = { contractVersion: 'controlled-replay-binding.v1', bindingId: 'synthetic-email-isolation', bindingVersion: 1,
    classification: 'CONTROLLED_SYNTHETIC_REPLAY', environment: 'DEVELOPMENT_TEST', scope: native, revisionId: scope.runtimeInstanceKey,
    basisStateVersion: admitted.runtime[0].stateVersion, actorUserId: operator, authorityRef: 'synthetic:authority', isolationRef: 'synthetic:isolation',
    fixture: CONTROLLED_REPLAY_BINDINGS[0].binding.fixture }
  const marker = validateStoredControlledReplayProvenance({ binding, provenance: {
    contractVersion: 'controlled-replay-provenance.v1', classification: binding.classification, operation: 'CONTROLLED_HTML_REPLAY_CAPTURE',
    adapter: 'controlled-html-replay-v1', bindingId: binding.bindingId, bindingVersion: binding.bindingVersion,
    bindingDigest: storedControlledReplayBindingDigest(binding), ...binding.fixture,
  } }, { ...native, runtimeInstanceKey: scope.runtimeInstanceKey })
  const source = admitted.sources.find(row => row.current)
  const write = await mongoose.model('RuntimeEvidenceSource').collection.updateOne({ _id: source._id, current: true },
    { $set: { controlledReplayProvenance: marker } })
  expect(write.modifiedCount).toBe(1)
  const before = await screeningState()
  expect(before.runtime[0]).not.toHaveProperty('controlledReplayIsolation')
  const findReceipt = jest.spyOn(Receipt, 'findOne')
  await signedDelivery(recipient, admitted.receipts[0].messageId).expect(503, '')
  expect(findReceipt).not.toHaveBeenCalled()
  expect(scanner.connections).toBe(1)
  expect(extractDocument).toHaveBeenCalledTimes(1)
  expect(await screeningState()).toEqual(before)
})

test('a legacy receipt without disposition is acknowledged after locking without scanning or creating a hold', async () => {
  const admitted = await seedScreenedDelivery()
  const [original] = admitted.receipts
  await Receipt.collection.updateOne({ _id: original._id }, { $unset: { disposition: '' } })
  const { before, verified } = await lockCurrentRevision()
  expect(before.receipts[0]).not.toHaveProperty('disposition')
  scanner.reply = 'stream: scanner unavailable ERROR\0'
  await signedDelivery(recipient, original.messageId).expect(200, '')
  const after = await screeningState()
  expect(after).toEqual(before)
  expect(await frozenMembership(after)).toEqual(verified)
  expect(scanner.connections).toBe(1)
  expect(extractDocument).toHaveBeenCalledTimes(1)
})

test.each(['disable', 'rotate'])('a delivery that already saw an enabled address cannot claim it after %s commits', async operation => {
  const { RuntimeInstance } = await import('../models/index.js')
  const { receiveInboundEmail } = await import('../services/inboundEmailService.js')
  const runtime = await createDraftRuntime()
  const bytes = Buffer.from('The team needs clear purchasing evidence for its next review.')
  const message = { recipient, sender: 'sender@fixture.invalid', messageId: '<stale-delivery@fixture.invalid>',
    sentAt: new Date().toISOString(), subject: 'Synthetic delivery', body: 'The team needs an agreed purchasing deadline.',
    attachment: { fileName: 'evidence.txt', mimeType: 'text/plain', sizeBytes: bytes.length,
      contentBase64: bytes.toString('base64'), sha256: digest(bytes) } }

  const claimStarted = Promise.withResolvers(), releaseClaim = Promise.withResolvers()
  const updateOne = Address.updateOne.bind(Address)
  jest.spyOn(Address, 'updateOne').mockImplementation(function (filter, update, ...args) {
    const query = updateOne(filter, update, ...args)
    if (update.$inc?.admissions) query.pre(async () => { claimStarted.resolve(); await releaseClaim.promise })
    return query
  })
  const delivery = receiveInboundEmail({ message, operator, runtimeId: scope.runtimeInstanceId,
    deliveryHash: digest('synthetic delivery'), receivedAt: new Date() })
  try {
    await Promise.race([claimStarted.promise, delivery.then(() => { throw new Error('Delivery ended before admission.') })])
    if (operation === 'disable') await disable().expect(204)
    else await rotate(requestKey()).expect(201)
  } finally { releaseClaim.resolve() }
  await expect(delivery).rejects.toMatchObject({ inboundRejection: true })
  expect(scanner.submissions).toEqual([bytes])
  expect(await state()).toMatchObject({ enabled: false, admissions: 4 })
  expect(await Receipt.countDocuments({ addressId })).toBe(0)
  expect(await RuntimeInstance.collection.findOne({ _id: runtime._id })).toEqual(runtime)
  expect(await Audit.countDocuments({ resourceId: runtime._id, action: operation === 'disable' ? action : rotationAction })).toBe(1)
})

const rotationAudits = () => Audit.find({ action: rotationAction, resourceId: scope.runtimeInstanceId })
const mappings = () => Address.find(scope).select('+rotation').sort({ _id: 1 }).lean()

test.each(['same', 'different'])('concurrent rotations using %s keys commit only one successor and one signed audit', async keys => {
  const firstKey = requestKey(), secondKey = keys === 'same' ? firstKey : requestKey()
  const results = await Promise.all([rotate(firstKey), rotate(secondKey)])
  const [created, retried] = results.sort((a, b) => Number(b.status === 201) - Number(a.status === 201))
  expect(created.status).toBe(201)
  expect(created.headers['cache-control']).toMatch(/no-store/)
  expect(Object.keys(created.body).sort()).toEqual(['address', 'addressId'])
  const { address, addressId: newId } = created.body
  expect(address).toMatch(/^dev-p-[a-f0-9]{32}@inbound-dev\.storylineos\.com$/)
  expect(newId).toBe(digest('development\n' + address))
  expect(retried.status).toBe(keys === 'same' ? 200 : 409)
  expect(retried.body).toEqual(keys === 'same' ? created.body : { addressId: newId })
  expect(retried.headers['cache-control']).toMatch(/no-store/)
  const all = await mappings()
  expect(all).toHaveLength(2)
  expect(all.filter(row => row.enabled).map(row => row._id)).toEqual([newId])
  expect(all.find(row => row._id === newId)).toMatchObject({ environment: 'development', admissions: 0 })
  expect(all.find(row => row._id === addressId)).toMatchObject({ enabled: false, admissions: 4, rotation: { successorId: newId } })
  const entries = await rotationAudits()
  expect(entries).toHaveLength(1)
  expect(entries[0].verifySignature()).toBe(true)
  expect(entries[0].actorUserId.toString()).toBe(operator)
  expect(JSON.stringify(entries[0].diff)).toContain(newId)
  expect(JSON.stringify(entries[0].diff)).toContain(addressId)
  for (const secret of [address, recipient, firstKey, secondKey]) {
    expect(JSON.stringify([all, entries])).not.toContain(secret)
  }
})

test('an old rotation request only reveals the immediate management ID after its successor is rotated or disabled', async () => {
  const firstKey = requestKey(), secondKey = requestKey()
  const first = await rotate(firstKey).expect(201)
  const recover = await rotate(firstKey).expect(200)
  expect(recover.body).toEqual(first.body)
  const second = await rotate(secondKey, { id: first.body.addressId }).expect(201)
  const stale = await rotate(firstKey).expect(409)
  expect(stale.body).toEqual({ addressId: first.body.addressId })
  await disable({ id: second.body.addressId }).expect(204)
  const disabled = await rotate(secondKey, { id: first.body.addressId }).expect(409)
  expect(disabled.body).toEqual({ addressId: second.body.addressId })
  expect((await mappings()).filter(row => row.enabled)).toHaveLength(0)
  expect(await rotationAudits()).toHaveLength(2)
})

test('rotation cannot issue or disclose addresses outside the authenticated Dev project scope', async () => {
  const key = requestKey()
  await rotate(key, { userId: null }).expect(401)
  await rotate(key, { userId: member }).expect(403)
  await rotate(key, { withStepUp: false }).expect(403)
  for (const invalidKey of [undefined, '', key.toUpperCase(), 'too-short']) await rotate(invalidKey).expect(422)
  await rotate(key, { body: { ...scope, address: recipient } }).expect(422)
  const absent = await rotate(key, { id: digest('absent') }).expect(404)
  for (const field of Object.keys(scope)) {
    const other = field === 'runtimeInstanceKey' ? 'another-runtime' : objectId()
    const mismatch = await rotate(key, { body: { ...scope, [field]: other } }).expect(404)
    expect(mismatch.text).toBe(absent.text)
  }
  delete process.env.APP_ENV
  await rotate(key).expect(404)
  process.env.APP_ENV = 'development'
  expect(await mappings()).toHaveLength(1)
  expect(await state()).toMatchObject({ enabled: true })
  await disable().expect(204)
  const plainDisabled = await rotate(key).expect(404)
  expect(plainDisabled.text).toBe(absent.text)
  expect(await rotationAudits()).toHaveLength(0)
})

test('mounted rotation keeps private responses uncached across the extra mount separator', async () => {
  const id = '/' + addressId
  const key = requestKey()
  await request.post(`/api/v1/super-admin/inbound-email/addresses/${id}/rotate`)
    .type('application/json').send('{').expect(400).expect('Cache-Control', 'no-store')
  await rotate(key, { id, userId: null }).expect(401).expect('Cache-Control', 'no-store')
  const issued = await rotate(key, { id }).expect(201).expect('Cache-Control', 'no-store')
  const replay = await rotate(key, { id }).expect(200).expect('Cache-Control', 'no-store')
  expect(replay.body).toEqual(issued.body)
  expect(await rotationAudits()).toHaveLength(1)
})

test.each(['/', '//'])('rotation preflight limits the key header to approved origins and rotation at %s', async separator => {
  const path = `/api/v1/super-admin/inbound-email/addresses${separator}${addressId}`
  const required = ['authorization', 'content-type', 'x-step-up-token', 'x-email-rotation-key']
  const preflight = (operation, origin) => request.options(`${path}/${operation}`)
    .set('Origin', origin).set('Access-Control-Request-Method', 'POST')
    .set('Access-Control-Request-Headers', required.join(', '))
  const allowed = response => response.headers['access-control-allow-headers'].toLowerCase().split(/,\s*/)
  const origin = env.corsOrigins[0]
  const result = await preflight('rotate', origin).expect(204)
  expect(result.headers['access-control-allow-origin']).toBe(origin)
  expect(result.headers['access-control-allow-methods'].split(',')).toContain('POST')
  expect(result.headers['access-control-allow-credentials']).toBeUndefined()
  expect(allowed(result)).toEqual(expect.arrayContaining(required))
  const denied = await preflight('rotate', 'https://unapproved.invalid')
  expect(denied.headers['access-control-allow-origin']).toBeUndefined()
  expect(allowed(await preflight('disable', origin))).not.toContain('x-email-rotation-key')
  expect(await rotationAudits()).toHaveLength(0)
})

test('malformed rotation JSON is rejected without caching or creating a replacement', async () => {
  const result = await request.post(`/api/v1/super-admin/inbound-email/addresses/${addressId}/rotate`)
    .type('application/json').send('{"customerId":').expect(400)
  expect(result.headers['cache-control']).toMatch(/no-store/)
  expect(await mappings()).toHaveLength(1)
  expect(await rotationAudits()).toHaveLength(0)
})

test('a failed required rotation audit rolls back both mapping changes and the same key can be retried', async () => {
  const key = requestKey(), before = await mappings()
  jest.spyOn(Audit, 'createLog').mockRejectedValueOnce(new Error('synthetic rotation audit failure'))
  await rotate(key).expect(500)
  expect(await mappings()).toEqual(before)
  expect(await rotationAudits()).toHaveLength(0)
  await rotate(key).expect(201)
  expect(await mappings()).toHaveLength(2)
  expect(await rotationAudits()).toHaveLength(1)
})

test('a successor insert collision leaves the prior address available for retry', async () => {
  const key = requestKey(), before = await mappings()
  const create = Address.create.bind(Address)
  let code
  jest.spyOn(Address, 'create').mockImplementationOnce(async ([replacement], options) => {
    try { return await create([{ ...replacement, _id: addressId }], options) }
    catch (error) { code = error.code; throw error }
  })
  await rotate(key).expect(500)
  expect(code).toBe(11000)
  expect(await mappings()).toEqual(before)
  expect(await rotationAudits()).toHaveLength(0)
  await rotate(key).expect(201)
  expect(await rotationAudits()).toHaveLength(1)
})

test('a disable racing a rotation only applies to the address the operator targeted', async () => {
  const key = requestKey()
  const [disabled, rotated] = await Promise.all([disable(), rotate(key)])
  expect(disabled.status).toBe(204)
  expect((await state()).enabled).toBe(false)
  const active = (await mappings()).filter(row => row.enabled)
  if (rotated.status === 201) {
    expect(active.map(row => row._id)).toEqual([rotated.body.addressId])
    expect(await rotationAudits()).toHaveLength(1)
    expect(await audits()).toHaveLength(0)
    expect((await rotate(key).expect(200)).body).toEqual(rotated.body)
  } else {
    expect(rotated.status).toBe(404)
    expect(active).toHaveLength(0)
    expect(await rotationAudits()).toHaveLength(0)
    expect(await audits()).toHaveLength(1)
  }
})

test.each(['legacy', 'issued Dev'])('rotating a %s address transfers signed delivery to the replacement in the original project', async start => {
  const { RuntimeEvidenceSource, RuntimeEvidenceObject } = await import('../models/index.js')
  await createDraftRuntime()
  const original = start === 'legacy' ? { address: recipient, addressId } : (await rotate(requestKey()).expect(201)).body
  const priorAdmissions = (await Address.findById(original.addressId)).admissions
  const firstId = '<first-email@fixture.invalid>', nextId = '<second-email@fixture.invalid>'
  await signedDelivery(original.address, firstId, devDomain).expect(200)
  const firstReceipt = await Receipt.findOne({ ...scope, addressId: original.addressId, messageId: firstId }).lean()
  expect(firstReceipt.sourceIds).toHaveLength(2)
  const issued = (await rotate(requestKey(), { id: original.addressId }).expect(201)).body
  await signedDelivery(original.address, '<old-fresh@fixture.invalid>', devDomain).expect(406)
  await signedDelivery(issued.address, nextId).expect(406)
  await signedDelivery(issued.address, nextId, devDomain).expect(200)
  const receipt = await Receipt.findOne({ ...scope, addressId: issued.addressId, messageId: nextId }).lean()
  expect(receipt.sourceIds).toHaveLength(2)
  const nativeScope = { customerId, tenantId, runtimeInstanceId: scope.runtimeInstanceId,
    runtimeInstanceKey: scope.runtimeInstanceKey, current: true }
  const savedSources = () => RuntimeEvidenceSource.find(nativeScope).sort({ sourceId: 1 }).lean()
  const savedEvidence = () => RuntimeEvidenceObject.find(nativeScope).sort({ evidenceObjectId: 1 }).lean()
  const sources = await savedSources(), evidence = await savedEvidence()
  expect(sources.map(row => row.sourceId).sort()).toEqual([...firstReceipt.sourceIds, ...receipt.sourceIds].sort())
  for (const savedReceipt of [firstReceipt, receipt]) {
    const [parent, attachment] = savedReceipt.sourceIds
    expect(sources.find(row => row.sourceId === parent)).toMatchObject({ sourceType: 'EMAIL', lineageRef: savedReceipt._id })
    expect(sources.find(row => row.sourceId === attachment)).toMatchObject({ sourceType: 'EMAIL_ATTACHMENT', lineageRef: parent })
    const items = evidence.filter(row => savedReceipt.evidenceObjectIds.includes(row.evidenceObjectId))
    expect(items.length).toBe(savedReceipt.evidenceObjectIds.length)
    expect(new Set(items.map(row => row.sourceId))).toEqual(new Set([parent, attachment]))
    expect(items.every(row => row.reviewStatus === 'PENDING')).toBe(true)
    expect((await Audit.findById(savedReceipt.auditId)).verifySignature()).toBe(true)
  }
  await signedDelivery(issued.address, nextId, devDomain).expect(200)
  expect(await savedSources()).toEqual(sources)
  expect(await savedEvidence()).toEqual(evidence)
  expect(await Receipt.findById(firstReceipt._id).lean()).toEqual(firstReceipt)
  expect(await Receipt.findById(receipt._id).lean()).toEqual(receipt)
  expect(await Receipt.countDocuments(scope)).toBe(2)
  expect((await Address.findById(original.addressId)).admissions).toBe(priorAdmissions + 1)
  expect((await Address.findById(issued.addressId)).admissions).toBe(1)
})
