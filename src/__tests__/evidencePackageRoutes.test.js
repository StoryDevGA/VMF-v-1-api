import { beforeEach, expect, jest, test } from '@jest/globals'
import express from 'express'
import request from 'supertest'
import jwt from 'jsonwebtoken'
import { randomUUID } from 'node:crypto'

const service = await import('../services/evidencePackageService.js')
const inspect = jest.fn(), batch = jest.fn(), freeze = jest.fn(), save = jest.fn(), read = jest.fn()
await jest.unstable_mockModule('../services/evidencePackageService.js', () => ({ ...service,
  inspectEvidencePackage: inspect, batchReviewEvidence: batch, freezeEvidencePackage: freeze,
  saveEvidencePackage: save, readSavedEvidencePackage: read,
}))
const { isTokenAuthenticationError } = await import('../services/tokenService.js')
await jest.unstable_mockModule('../services/tokenService.js', () => ({ isTokenAuthenticationError,
  default: { isTokenBlacklisted: async () => false, verifyAccessToken: token => {
    if (token !== 'valid') throw new jwt.JsonWebTokenError('Invalid fixture token')
    return { userId: '507f1f77bcf86cd799439011' }
  } } }))
const scopes = { customer: { _id: '507f1f77bcf86cd799439012' },
  tenant: { _id: '507f1f77bcf86cd799439013', customerId: '507f1f77bcf86cd799439012' } }
await jest.unstable_mockModule('../middleware/loadScopes.js', () => ({
  default: (req, _res, next) => { req.scopes = scopes; next() },
}))
const { default: router } = await import('../routes/runtimeInstances.routes.js')
const app = express()
app.use(express.json())
app.use((req, _res, next) => { req.context = {}; req.requestId = 'package-route-fixture'; next() })
app.use('/runtime', router)
app.use((error, _req, res, _next) => res.status(500).json({ error: { code: 'INTERNAL_ERROR' } }))
const query = { customerId: scopes.customer._id, tenantId: scopes.tenant._id }
const expected = { expectedUpdatedAt: '2026-11-18T12:00:00.000Z', expectedStateVersion: `rsv2:${randomUUID()}` }
const cases = [
  ['get', '/test-runtime/evidence-package', null, inspect],
  ['post', '/test-runtime/discovery-evidence/batch-review', { requestKey: randomUUID(), confirm: true, ...expected, expectedPopulationHash: 'a'.repeat(64) }, batch],
  ['post', '/test-runtime/evidence-package/freeze', { requestKey: randomUUID(), confirm: true, ...expected,
    completionReceiptId: randomUUID(), expectedBasisHash: 'a'.repeat(64) }, freeze],
  ['post', '/test-runtime/evidence-package', { requestKey: randomUUID(), confirm: true,
    freezeReceiptId: randomUUID(), expectedMembershipHash: 'a'.repeat(64) }, save],
  ['get', `/test-runtime/evidence-package/${randomUUID()}`, null, read],
]
beforeEach(() => { jest.clearAllMocks(); for (const handler of [inspect, batch, freeze, save, read]) handler.mockResolvedValue({ bounded: true }) })

test.each(cases)('mounted %s %s requires authentication', async (method, path, body, handler) => {
  const call = request(app)[method](`/runtime${path}`).query(query)
  if (body) call.send(body)
  expect((await call).status).toBe(401)
  expect(handler).not.toHaveBeenCalled()
})
test.each(cases)('mounted %s %s forwards authenticated exact scope and safe failures', async (method, path, body, handler) => {
  handler.mockRejectedValueOnce(Object.assign(new Error('Unavailable in selected scope'), {
    status: 403, code: 'FORBIDDEN', details: { reason: 'CUSTOMER_SCOPE_DENIED' },
  }))
  const call = request(app)[method](`/runtime${path}`).query(query).set('Authorization', 'Bearer valid')
  if (body) call.send(body)
  const result = await call
  expect(result.status).toBe(403)
  expect(result.body.error).toMatchObject({ code: 'FORBIDDEN', details: { reason: 'CUSTOMER_SCOPE_DENIED' } })
  expect(handler).toHaveBeenCalledWith(expect.objectContaining({ actorUserId: '507f1f77bcf86cd799439011', scopes }))
})
test.each(cases)('mounted %s %s never turns an unexpected rejected dependency promise into empty success', async (method, path, body, handler) => {
  handler.mockRejectedValueOnce(new Error('Synthetic dependency failure'))
  const call = request(app)[method](`/runtime${path}`).query(query).set('Authorization', 'Bearer valid')
  if (body) call.send(body)
  const result = await call
  expect(result.status).toBe(500)
  expect(result.body).not.toHaveProperty('data')
})
test('same authenticated user forwards a different explicitly selected customer without reusing previous scope', async () => {
  const second = { customerId: '507f1f77bcf86cd799439020', tenantId: '507f1f77bcf86cd799439021' }
  await request(app).get('/runtime/test-runtime/evidence-package').query(query).set('Authorization', 'Bearer valid')
  await request(app).get('/runtime/other-runtime/evidence-package').query(second).set('Authorization', 'Bearer valid')
  expect(inspect.mock.calls[1][0].scopes).toMatchObject({ customer: { _id: second.customerId },
    tenant: { _id: second.tenantId, customerId: second.customerId } })
})
test('batch confirmation cannot be omitted or carry an unknown field', async () => {
  const payload = cases[1][2]
  const result = await request(app).post('/runtime/test-runtime/discovery-evidence/batch-review')
    .query(query).set('Authorization', 'Bearer valid').send({ ...payload, confirm: false, injected: true })
  expect(result.status).toBe(422)
  expect(batch).not.toHaveBeenCalled()
})

test('mounted individual evidence rejection requires rationale before invoking the mutation', async () => {
  const result = await request(app).patch('/runtime/test-runtime/discovery-evidence/evidence-one/review')
    .set('Authorization', 'Bearer valid').send({ expectedUpdatedAt: expected.expectedUpdatedAt, reviewStatus: 'REJECTED' })
  expect(result.status).toBe(422)
  expect(result.body.error.details).toHaveProperty('rationale')
})
