import express from 'express'
import mongoose from 'mongoose'
import env from '../config/env.js'
import logger from '../config/logger.js'
import { readMailgunTestConfig } from '../config/mailgunTestConfig.js'
import { hasRenderEnvironment, isHostedMailgunWindowOpen } from '../config/mailgunDevWindow.js'
import { mailgunEnvelopeLimit, normalizeInboundFixture, normalizeMailgunDelivery, verifyMailgunJson } from '../services/mailgunInboundEmail.js'
import { emailDigest, receiveInboundEmail, receiveMailgunDevEmail, receiveMailgunTestEmail } from '../services/inboundEmailService.js'
import { mailgunFailedCheck, runWithMailgunChecks, withMailgunCheck } from '../services/mailgunReceiveDiagnostics.js'

const router = express.Router()
const parse = express.raw({ limit: mailgunEnvelopeLimit, type: 'application/json', inflate: false })

function mailgunUnavailable(req, res, check, error) {
  logger.warn({ event: 'mailgun_receive_unavailable', check: mailgunFailedCheck(check, error),
    requestId: req.requestId }, 'Mailgun receiver returned 503')
  return res.status(503).end()
}

function readRawEnvelope(req, res, next) {
  if (!req.is('application/json') || req.headers['content-encoding'] && req.headers['content-encoding'] !== 'identity') {
    return res.status(406).end()
  }
  parse(req, res, error => error ? res.status(406).end() : next())
}

// Mailgun selects raw-body-signed JSON forwarding when the destination ends in "json".
router.post('/mailgun/json', (req, res, next) => {
  res.set('Cache-Control', 'no-store')
  if (process.env.MAILGUN_TEST_RECEIVING_ENABLED === 'true') {
    const testConfig = readMailgunTestConfig()
    if (!testConfig) return res.status(404).end()
    if (mongoose.connection.readyState !== 1) return mailgunUnavailable(req, res, 'database_connection')
    if (Object.keys(req.query).length) return res.status(406).end()
    res.locals.inboundEmailTest = testConfig
    return next()
  }
  if (!env.mailgunDevReceivingEnabled || process.env.APP_ENV !== 'development' || env.appEnv !== 'development') return res.status(404).end()
  const allowed = hasRenderEnvironment() ? isHostedMailgunWindowOpen() : ['development', 'test'].includes(env.nodeEnv)
  if (!allowed) return res.status(404).end()
  let check
  if (typeof env.mailgunDevWebhookSigningKey !== 'string' || env.mailgunDevWebhookSigningKey.trim().length < 32) check = 'signing_key_configuration'
  else if (!/^[a-f0-9]{24}$/i.test(env.mailgunDevIngestionActorId || '')) check = 'sponsor_configuration'
  else if (mongoose.connection.readyState !== 1) check = 'database_connection'
  if (check) return mailgunUnavailable(req, res, check)
  if (Object.keys(req.query).length) return res.status(406).end()
  return next()
}, readRawEnvelope, (req, res) => runWithMailgunChecks(async () => {
  try {
    const testConfig = res.locals.inboundEmailTest
    const signature = req.get('x-mailgun-signature')
    const form = await withMailgunCheck('signature_verification', () =>
      verifyMailgunJson(req.body, req.get('x-mailgun-timestamp'), signature, testConfig?.signingKey ?? env.mailgunDevWebhookSigningKey))
    const { message, mailgun } = await withMailgunCheck('message_normalization', () => normalizeMailgunDelivery(form, testConfig?.domain))
    const receive = testConfig ? receiveMailgunTestEmail : receiveMailgunDevEmail
    await receive({ message, mailgun, testConfig, operator: env.mailgunDevIngestionActorId,
      deliveryHash: emailDigest(signature), receivedAt: new Date() })
    return res.status(200).end()
  } catch (error) {
    if (error?.inboundRejection) {
      if (mailgunFailedCheck('receiver_processing', error) === 'attachment_unsafe') {
        logger.warn({ event: 'mailgun_attachment_rejected', requestId: req.requestId }, 'Mailgun attachment rejected by scanner')
      }
      return res.status(406).end()
    }
    return mailgunUnavailable(req, res, 'receiver_processing', error)
  }
}))

// This checkpoint only admits operator-pinned, synthetic input in an explicitly
// configured local app instance. A normal server has no fixture policy.
router.post('/json', (req, res, next) => {
  const policy = req.app.locals.inboundEmailFixture
  if (!policy || !['development', 'test'].includes(env.nodeEnv) || env.appEnv !== 'development'
    || !['127.0.0.1', '::ffff:127.0.0.1', '::1'].includes(req.socket.remoteAddress)
    || mongoose.connection.readyState !== 1 || mongoose.connection.name !== 'test'
    || ![policy.actorUserId, policy.runtimeInstanceId].every(id => typeof id === 'string' && /^[a-f0-9]{24}$/.test(id))
    || typeof policy.signingKey !== 'string' || policy.signingKey.length < 32
    || ![policy.bodySha256, policy.attachmentSha256].every(hash => /^[a-f0-9]{64}$/.test(hash))) {
    return res.status(404).end()
  }
  return next()
}, readRawEnvelope, async (req, res) => {
  try {
    const policy = req.app.locals.inboundEmailFixture
    const timestamp = req.get('x-mailgun-timestamp'), signature = req.get('x-mailgun-signature')
    const form = verifyMailgunJson(req.body, timestamp, signature, policy.signingKey)
    const message = normalizeInboundFixture(form, policy)
    await receiveInboundEmail({ message, operator: policy.actorUserId, runtimeId: policy.runtimeInstanceId,
      deliveryHash: emailDigest(signature), receivedAt: new Date() })
    return res.status(200).end()
  } catch (error) {
    // Mailgun treats 406 as permanent and any other non-200 response as retryable.
    return res.status(error.inboundRejection ? 406 : 503).end()
  }
})

export default router
