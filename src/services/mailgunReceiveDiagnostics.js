import { AsyncLocalStorage } from 'node:async_hooks'

// Keys are chosen by receiver code. Never derive a log field from a delivery or a dependency error.
const checks = new Set([
  'signing_key_configuration', 'sponsor_configuration', 'database_connection',
  'signature_verification', 'message_normalization', 'spam_assessment', 'receiving_window',
  'address_lookup', 'sponsor_lookup', 'target_lookup', 'entitlement', 'receipt_lookup',
  'address_claim', 'receipt_write', 'audit_write', 'scanner_definitions', 'attachment_scan', 'attachment_unsafe',
  'attachment_extraction', 'governed_admission', 'transaction', 'graph_finalization',
])
const context = new AsyncLocalStorage()

export const runWithMailgunChecks = operation => context.run(new Map(), operation)
export const isMailgunReceiveRequest = () => context.getStore() !== undefined

export function mailgunCheckError(check, message) {
  const error = new Error(message)
  context.getStore()?.set(error, check)
  return error
}

export async function withMailgunCheck(check, operation) {
  const failures = context.getStore()
  if (!failures) return operation()
  try {
    return await operation()
  } catch (error) {
    // Retain the innermost failure and the original error, including MongoDB retry labels.
    if (!failures.has(error)) failures.set(error, check)
    throw error
  }
}

export function mailgunFailedCheck(check, error) {
  const failedCheck = context.getStore()?.get(error) ?? check
  return checks.has(failedCheck) ? failedCheck : 'receiver_processing'
}
