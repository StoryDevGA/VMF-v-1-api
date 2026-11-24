import { expect, test } from '@jest/globals'
import auditService from '../services/auditService.js'

// Pure presentation only. No log/model operation, network or persistence.
test.each([['EVIDENCE_ORIGINAL_CAPTURED', 'recorded'], ['EVIDENCE_ORIGINAL_READ', 'accessed']])(
  'generated %s wording does not infer synthetic or native material', (action, verb) => {
    const view = auditService.buildAuditPresentation({ action, resourceType: 'RuntimeInstance', resourceId: '1'.repeat(24) })
    expect(view.summary).toContain(verb + ' a retained evidence original for ')
    expect(view.summary).not.toContain('synthetic')
  })

test('explicit audit summaries remain intact even for an original-content action', () => {
  const summary = 'Operator supplied a specific historical summary.'
  expect(auditService.buildAuditPresentation({ action: 'EVIDENCE_ORIGINAL_READ', summary }).summary).toBe(summary)
})

test('unrelated audit actions retain their own description', () => {
  const view = auditService.buildAuditPresentation({ action: 'RUNTIME_ACTION_EXECUTED', resourceType: 'RuntimeInstance', resourceId: '1'.repeat(24) })
  expect(view.summary).toContain('executed runtime action')
  expect(view.summary).not.toContain('evidence original')
})
