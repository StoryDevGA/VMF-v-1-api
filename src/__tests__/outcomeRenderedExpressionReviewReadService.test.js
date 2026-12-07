import { expect, jest, test } from '@jest/globals'
import { readOutcomeRenderedExpressionReview } from '../services/outcomeRenderedExpressionReviewReadService.js'
import { RENDERED_EXPRESSION_RL_DIMENSIONS } from '../utils/outcomeRenderedExpressionRlOutput.js'

const setup = (pass = false) => {
  const scope = { tenantId: 'tenant', customerId: 'customer', runtimeInstanceId: 'runtime' }
  const executionId = 'grr_exec_11111111-1111-4111-8111-111111111111'
  const runtimeArtifactId = 'grr_art_22222222-2222-4222-8222-222222222222'
  const stage = { ...scope, stageKey: 'RENDERED_EXPRESSION_RL', status: pass ? 'SUCCEEDED' : 'FAILED',
    failure: { failureCode: 'RENDERED_EXPRESSION_RL_REQUIRED_CHANGE' }, executionIdentity: { grrExecutionId: executionId, grrRuntimeArtifactId: runtimeArtifactId } }
  const output = { outputType: 'RENDERED_EXPRESSION_RL', schemaVersion: 'fs-003-rendered-expression-rl.v0.2',
    overallStatus: pass ? 'PASS' : 'FAIL', findings: RENDERED_EXPRESSION_RL_DIMENSIONS.map((dimension, index) => ({
      dimension, status: pass || index ? 'PASS' : 'FAIL', finding: 'Saved assessment text.', requiredChange: !pass && !index,
    })) }
  const execution = { ...scope, executionId, status: 'COMPLETED', providerMode: 'LIVE_TEST', provider: { liveProvider: true } }
  const artifact = { ...scope, executionId, runtimeArtifactId, status: 'GENERATED', generatedOutput: output,
    safeJson: { output: structuredClone(output), metadata: { privateInternal: 'not exposed' } } }
  const query = value => ({ maxTimeMS: () => ({ lean: async () => value }) })
  const models = { GovernedReasoningExecution: { findOne: jest.fn(() => query(execution)) },
    GovernedRuntimeArtifact: { findOne: jest.fn(() => query(artifact)) } }
  return { scope, stage, models, artifact, execution, assertFindingPrivacy: jest.fn() }
}

test.each([false, true])('reads the exact scoped saved assessment, including all seven dimensions (pass=%s)', async pass => {
  const input = setup(pass), result = await readOutcomeRenderedExpressionReview(input)
  expect(result).toMatchObject({ status: 'AVAILABLE', overallStatus: pass ? 'PASS' : 'FAIL' })
  expect(result.findings.map(row => row.dimension)).toEqual(RENDERED_EXPRESSION_RL_DIMENSIONS)
  expect(Object.keys(result).sort()).toEqual(['findings', 'overallStatus', 'status'])
  expect(JSON.stringify(result)).not.toContain('privateInternal')
  expect(input.models.GovernedRuntimeArtifact.findOne.mock.calls[0][0]).toMatchObject(input.scope)
  expect(input.assertFindingPrivacy).toHaveBeenCalledTimes(7)
})

test.each(['tenantId', 'customerId', 'runtimeInstanceId'])('rejects a cross-scope %s assessment', async key => {
  const input = setup(); input.artifact[key] = 'other'
  expect(await readOutcomeRenderedExpressionReview(input)).toMatchObject({ status: 'UNAVAILABLE', overallStatus: null })
})

test.each(['missing-scope', 'wrong-execution', 'wrong-artifact', 'not-completed', 'not-live', 'missing-copy', 'copy-mismatch', 'duplicate-dimension', 'technical-failure', 'privacy-rejection'])('shows unavailable for %s, never an empty success', async kind => {
  const input = setup()
  if (kind === 'missing-scope') delete input.scope.runtimeInstanceId
  if (kind === 'wrong-execution') input.execution.executionId = 'other'
  if (kind === 'wrong-artifact') input.artifact.runtimeArtifactId = 'other'
  if (kind === 'not-completed') input.execution.status = 'RUNNING'
  if (kind === 'not-live') input.execution.provider.liveProvider = false
  if (kind === 'missing-copy') delete input.artifact.safeJson.output
  if (kind === 'copy-mismatch') input.artifact.safeJson.output.findings[0].finding = 'different'
  if (kind === 'duplicate-dimension') { input.artifact.generatedOutput.findings[1].dimension = input.artifact.generatedOutput.findings[0].dimension; input.artifact.safeJson.output = structuredClone(input.artifact.generatedOutput) }
  if (kind === 'technical-failure') input.stage.failure.failureCode = 'RENDERED_EXPRESSION_RL_PROVIDER_TIMEOUT'
  if (kind === 'privacy-rejection') input.assertFindingPrivacy.mockImplementation(() => { throw Error('private') })
  expect(await readOutcomeRenderedExpressionReview(input)).toEqual({ status: 'UNAVAILABLE', overallStatus: null, findings: [] })
})

test('a rejected read remains explicitly unavailable', async () => {
  const input = setup()
  input.models.GovernedRuntimeArtifact.findOne.mockImplementation(() => ({ maxTimeMS: () => ({ lean: async () => { throw Error('read failed') } }) }))
  expect(await readOutcomeRenderedExpressionReview(input)).toMatchObject({ status: 'UNAVAILABLE', overallStatus: null })
})
