import { Router } from 'express'
import { z } from 'zod'
import env from '../config/env.js'
import { asyncMiddleware } from '../middleware/asyncMiddleware.js'
import authJwt from '../middleware/authJwt.js'
import { requirePlatformRole } from '../middleware/authorize.js'
import loadScopes from '../middleware/loadScopes.js'
import requireStepUp from '../middleware/requireStepUp.js'
import { disableInboundEmailAddress, rotateInboundEmailAddress } from '../services/inboundEmailService.js'

const router = Router()
const objectId = z.string().regex(/^[a-f0-9]{24}$/i)
const addressScope = z.strictObject({
  customerId: objectId,
  tenantId: objectId,
  projectId: objectId,
  runtimeInstanceId: objectId,
  runtimeInstanceKey: z.string().regex(/^[a-z][a-z0-9-]{2,159}$/),
})

function requireDevelopment(_req, res, next) {
  // The general app environment defaults to development when it is not set.
  if (process.env.APP_ENV !== 'development' || env.appEnv !== 'development'
    || !['development', 'test'].includes(env.nodeEnv)) return res.status(404).end()
  return next()
}

function validateTarget(req, res, next) {
  const scope = addressScope.safeParse(req.body)
  if (!/^[a-f0-9]{64}$/.test(req.params.addressId) || !scope.success || Object.keys(req.query).length) {
    return res.status(422).json({ error: {
      code: 'VALIDATION_FAILED', message: 'A valid address ID and exact project scope are required.', requestId: req.requestId,
    } })
  }
  res.locals.inboundEmailTarget = { addressId: req.params.addressId, scope: scope.data, actorUserId: req.userId }
  return next()
}

const operatorGuards = [requireDevelopment, authJwt, loadScopes, requirePlatformRole('SUPER_ADMIN'), requireStepUp, validateTarget]

router.post('/:addressId/disable', ...operatorGuards, asyncMiddleware(async (_req, res) => {
  const matched = await disableInboundEmailAddress(res.locals.inboundEmailTarget)
  return res.status(matched ? 204 : 404).end()
}))

router.post('/:addressId/rotate', ...operatorGuards, asyncMiddleware(async (req, res) => {
  res.set('Cache-Control', 'no-store')
  const rotationKey = req.get('x-email-rotation-key')
  if (typeof rotationKey !== 'string' || !/^[a-f0-9]{64}$/.test(rotationKey)) {
    return res.status(422).json({ error: {
      code: 'VALIDATION_FAILED', message: 'A 32-byte hexadecimal rotation key is required.', requestId: req.requestId,
    } })
  }
  const { status, body } = await rotateInboundEmailAddress({ ...res.locals.inboundEmailTarget, rotationKey })
  return body ? res.status(status).json(body) : res.status(status).end()
}))

export default router
