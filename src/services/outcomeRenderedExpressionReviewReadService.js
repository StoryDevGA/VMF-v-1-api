import { generateChecksum } from './governanceAudit/checksumService.js'
import { normalizeRenderedExpressionRlOutput } from '../utils/outcomeRenderedExpressionRlOutput.js'

const unavailable = () => ({ status: 'UNAVAILABLE', overallStatus: null, findings: [] })
const id = value => String(value ?? '')

// Existing diagnostic reads only: a saved provider assessment is not stage acceptance.
export const readOutcomeRenderedExpressionReview = async ({ stage, scope, models, assertFindingPrivacy } = {}) => {
  if (stage?.stageKey !== 'RENDERED_EXPRESSION_RL'
    || !['FAILED', 'SUCCEEDED'].includes(stage.status)
    || !scope || ['tenantId', 'customerId', 'runtimeInstanceId'].some(key => !id(scope[key]))
    || Object.entries(scope).some(([key, value]) => !id(value) || id(stage[key]) !== id(value))) return unavailable()
  const executionId = stage.executionIdentity?.grrExecutionId
  const runtimeArtifactId = stage.executionIdentity?.grrRuntimeArtifactId
  if (!/^grr_exec_[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(executionId || '')
    || !/^grr_art_[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(runtimeArtifactId || '')) return unavailable()
  try {
    const [execution, artifact] = await Promise.all([
      models.GovernedReasoningExecution.findOne({ ...scope, executionId, status: 'COMPLETED', providerMode: 'LIVE_TEST' },
        { tenantId: 1, customerId: 1, runtimeInstanceId: 1, executionId: 1, status: 1, providerMode: 1, 'provider.liveProvider': 1 }).maxTimeMS(5000).lean(),
      models.GovernedRuntimeArtifact.findOne({ ...scope, executionId, runtimeArtifactId, status: 'GENERATED' },
        { tenantId: 1, customerId: 1, runtimeInstanceId: 1, executionId: 1, runtimeArtifactId: 1, status: 1, generatedOutput: 1, 'safeJson.output': 1 }).maxTimeMS(5000).lean(),
    ])
    if (!execution || !artifact || execution.status !== 'COMPLETED' || execution.providerMode !== 'LIVE_TEST'
      || execution.provider?.liveProvider !== true || execution.executionId !== executionId
      || artifact.executionId !== executionId || artifact.runtimeArtifactId !== runtimeArtifactId || artifact.status !== 'GENERATED'
      || Object.entries(scope).some(([key, value]) => id(execution[key]) !== id(value) || id(artifact[key]) !== id(value))
      || !artifact.generatedOutput || !artifact.safeJson?.output
      || Buffer.byteLength(JSON.stringify(artifact.generatedOutput)) > 100000
      || generateChecksum(artifact.generatedOutput) !== generateChecksum(artifact.safeJson.output)) return unavailable()
    const review = normalizeRenderedExpressionRlOutput(artifact.generatedOutput)
    if ((stage.status === 'SUCCEEDED') !== (review.overallStatus === 'PASS')
      || (stage.status === 'FAILED' && stage.failure?.failureCode !== 'RENDERED_EXPRESSION_RL_REQUIRED_CHANGE')) return unavailable()
    for (const item of review.findings) {
      assertFindingPrivacy(item.finding)
      if (/\b(?:grr_exec_|grr_art_|resp_)[A-Za-z0-9_-]+/.test(item.finding)) return unavailable()
    }
    return { status: 'AVAILABLE', overallStatus: review.overallStatus,
      findings: review.findings.map(({ dimension, status, finding, requiredChange }) => ({ dimension, status, finding, requiredChange })) }
  } catch { return unavailable() }
}
