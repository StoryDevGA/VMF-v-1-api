import { jest } from '@jest/globals'
import express from 'express'
import request from 'supertest'

const operation = jest.fn()
jest.unstable_mockModule('../services/outcomeStudioRequestPlanService.js', () => ({
  planOutcomeStudioRequest: operation,
  confirmOutcomeStudioRequestPlan: operation,
  retrieveOutcomeStudioRequestPlan: operation,
}))
const { planRuntimeOutcomeRequest } = await import('../controllers/runtimeInstance.controller.js')
const app = express()
app.use(express.json())
// Controller projection only: mounted production authentication is a separate test surface.
app.post('/planning/:runtimeInstanceId', planRuntimeOutcomeRequest)

describe('planning public error projection', () => {
  it.each([
    { reason: 'NARRATIVE_BUDGET', field: 'narrative', observedBytes: 601, maxBytes: 600 },
    { reason: 'NARRATIVE_BUDGET', field: 'narrativeTotal', observedBytes: 1250, maxBytes: 1200 },
    { reason: 'DESCRIPTOR_BUDGET', field: 'proposal', observedBytes: 4100, maxBytes: 4000 },
    { reason: 'OUTPUT_INVALID', field: 'assignments' },
    { reason: 'TIMEOUT' },
  ])('retains only the approved source-proposal diagnostic $reason/$field', async diagnostic => {
    operation.mockRejectedValueOnce(Object.assign(new Error('secret provider text'), {
      status: 503, code: 'OUTCOME_SOURCE_ASSERTION_PROPOSAL_UNAVAILABLE',
      details: { ...diagnostic, responseId: 'secret identity', raw: 'secret provider body' },
    }))
    const response = await request(app).post('/planning/runtime').send({})
    expect(response.status).toBe(503)
    expect(response.body.error.code).toBe('OUTCOME_PLANNING_UNAVAILABLE')
    expect(response.body.error.details.sourceProposal).toEqual(diagnostic)
    expect(JSON.stringify(response.body)).not.toContain('secret')
  })
  it.each([
    { reason: 'PRIVATE_REASON', field: 'narrative' },
    { reason: 'NARRATIVE_BUDGET', field: 'private.provider.output' },
    { reason: 'TIMEOUT', field: 'narrative' },
  ])('keeps unapproved reason/field pairs generic', async diagnostic => {
    operation.mockRejectedValueOnce(Object.assign(new Error('secret'), { status: 503,
      code: 'OUTCOME_SOURCE_ASSERTION_PROPOSAL_UNAVAILABLE', details: diagnostic }))
    const response = await request(app).post('/planning/runtime').send({})
    expect(response.status).toBe(503)
    expect(response.body.error.details.sourceProposal).toBeUndefined()
    expect(JSON.stringify(response.body)).not.toContain(diagnostic.field)
  })
  it.each([NaN, Infinity, -1, 1.5, 1000001, 'secret'])('does not project untrusted byte counters %s', async observedBytes => {
    operation.mockRejectedValueOnce(Object.assign(new Error('secret'), { status: 503,
      code: 'OUTCOME_SOURCE_ASSERTION_PROPOSAL_UNAVAILABLE', details: {
        reason: 'NARRATIVE_BUDGET', field: 'narrative', observedBytes, maxBytes: 600,
      } }))
    const response = await request(app).post('/planning/runtime').send({})
    expect(response.body.error.details.sourceProposal).toEqual({ reason: 'NARRATIVE_BUDGET', field: 'narrative' })
  })
  it.each(['RAW_TENANT_SECRET_123', 'MongoServerError', 'OUTCOME_PLANNING_INVENTED', 8000])(
    'does not expose an unapproved dependency code %s', async (code) => {
      operation.mockRejectedValueOnce(Object.assign(new Error('secret diagnostic'), {
        code, status: 409, details: { tenantId: 'secret identity', continuation: 'secret receipt' },
      }))
      const response = await request(app).post('/planning/runtime').send({ prompt: 'brief' })
      expect(response.status).toBe(409)
      expect(response.body.error.code).toBe('OUTCOME_PLANNING_UNAVAILABLE')
      expect(response.body.error.details).toEqual({ reason: 'OUTCOME_PLANNING_UNAVAILABLE',
        execution: { status: 'BLOCKED', canExecute: false } })
      expect(JSON.stringify(response.body)).not.toContain('secret')
    },
  )
  it('retains only an explicitly approved public code, never dependency diagnostics', async () => {
    operation.mockRejectedValueOnce(Object.assign(new Error('secret diagnostic'), {
      code: 'OUTCOME_PLANNING_RECEIPT_INVALID', status: 403, details: { actor: 'secret actor' },
    }))
    const response = await request(app).post('/planning/runtime').send({})
    expect(response.status).toBe(403)
    expect(response.body.error.code).toBe('OUTCOME_PLANNING_RECEIPT_INVALID')
    expect(JSON.stringify(response.body)).not.toContain('secret')
  })

  it('delegates unknown failures to the shared 500 boundary', async () => {
    operation.mockRejectedValueOnce(Object.assign(new Error('secret programmer diagnostic'), {
      code: 'UNEXPECTED_DRIVER_FAILURE', status: 500,
    }))
    const response = await request(app).post('/planning/runtime').send({ prompt: 'brief' })
    expect(response.status).toBe(500)
    expect(response.body.error).toMatchObject({ code: 'OUTCOME_PLANNING_UNAVAILABLE' })
    expect(JSON.stringify(response.body)).not.toContain('secret')
  })
})
