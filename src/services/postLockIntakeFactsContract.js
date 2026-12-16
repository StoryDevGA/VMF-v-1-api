import { z } from 'zod'
import { generateChecksum } from './governanceAudit/checksumService.js'
import { postLockBindingSchema } from './postLockEvidenceIntakeContract.js'

import { POST_LOCK_INTAKE_FACTS_VERSION, postLockIntakeFactReferencesSchema } from './postLockIntakeFactReferencesContract.js'

export { POST_LOCK_INTAKE_FACTS_VERSION, postLockIntakeFactReferencesSchema }
const object = shape => z.object(shape).strict()
const token = z.string().min(1).max(240).refine(value => value.trim() === value)
const digest = z.string().regex(/^[a-f0-9]{64}$/)
const licenceRef = z.string().min(1).max(2000)
const receiptRef = object({ recordId: token, recordVersion: token, recordHash: digest })
const itemSchema = object({
  evidenceId: token, contentHash: z.string().regex(/^sha256:[a-f0-9]{64}$/), binding: postLockBindingSchema,
})
const fields = ['evidenceTypeKey', 'acquisitionModeKey', 'regionKey', 'disclosureKey', 'governedLicenceKey']
const purposes = {
  evidenceTypeKey: 'EVIDENCE_PRODUCTION', acquisitionModeKey: 'ACQUISITION_EVENT',
  regionKey: 'GOVERNED_REGION', disclosureKey: 'DISCLOSURE_CLASSIFICATION', governedLicenceKey: 'LICENCE_PROVENANCE',
}
const policyFields = {
  evidenceTypeKey: 'allowedEvidenceTypes', acquisitionModeKey: 'allowedAcquisitionModes',
}

const receiptSchema = object({
  reference: receiptRef, item: itemSchema, purpose: z.enum(Object.values(purposes)),
  value: z.union([token, object({ regionKey: token, regionBasis: token }), object({ issuerKey: token, licenceRef }),
    object({ evidenceTypeKey: token, asOfAt: z.string().datetime().refine(value => new Date(value).toISOString() === value) })]),
})
const licenceMappingSchema = object({
  version: token, hash: digest, reference: receiptRef,
  entries: z.array(object({ issuerKey: token, licenceRef, governedLicenceKey: token, retentionPermitted: z.boolean().optional() })).max(1000),
})
const itemHash = item => generateChecksum(item)
const same = (left, right) => generateChecksum(left) === generateChecksum(right)

const expectedRule = (policy, field) => {
  if (policyFields[field]) return policy[policyFields[field]]
  if (field === 'regionKey') return policy.restrictions?.allowedRegions
  if (field === 'disclosureKey') {
    const rule = policy.restrictions?.disclosure
    return typeof rule === 'string' ? [rule] : rule
  }
  return policy.restrictions?.allowedLicences
}

const bindLicence = async (record, readVerifiedLicenceMapping) => {
  if (typeof record.value !== 'object' || !Object.hasOwn(record.value, 'licenceRef')) return { reason: 'FACT_SOURCE_MISMATCH' }
  const { issuerKey, licenceRef: originalLicenceRef } = record.value
  const mapping = licenceMappingSchema.safeParse(await readVerifiedLicenceMapping({ issuerKey, licenceRef: originalLicenceRef }))
  if (!mapping.success) return { reason: 'LICENCE_MAPPING_UNVERIFIED' }
  const { version, hash, entries } = mapping.data
  if (generateChecksum({ version, entries }) !== hash) return { reason: 'LICENCE_MAPPING_UNVERIFIED' }
  const matching = entries.filter(entry => entry.issuerKey === issuerKey && entry.licenceRef === originalLicenceRef)
  if (matching.length !== 1) return { reason: matching.length ? 'LICENCE_MAPPING_AMBIGUOUS' : 'LICENCE_MAPPING_NOT_RECORDED' }
  return { value: matching[0].governedLicenceKey, issuerKey, licenceRef: originalLicenceRef, mappingVersion: version, mappingHash: hash,
    mappingReference: mapping.data.reference,
    ...(matching[0].retentionPermitted === undefined ? {} : { retentionPermitted: matching[0].retentionPermitted }) }
}

// The two readers belong to the server and must verify governing records before returning them.
// This function verifies bindings and policy agreement. It neither authenticates arbitrary receipt bytes
// nor treats a client-supplied reference as evidence of provenance.
export const resolvePostLockIntakeFacts = async ({ references, item, policy, regionBasis,
  readVerifiedReceipt, readVerifiedLicenceMapping }) => {
  const input = postLockIntakeFactReferencesSchema.parse(references)
  const checkedItem = itemSchema.parse(item)
  const facts = {}, blockers = []
  const block = (field, reason) => {
    facts[field] = { status: 'UNRESOLVED' }
    blockers.push({ field, reason })
  }

  for (const field of fields) {
    // Only a server-verified declaration of inapplicability can bypass a restriction.
    const allowed = expectedRule(policy, field)
    if (!policyFields[field] && allowed?.applicability === 'NOT_APPLICABLE'
      && Object.keys(allowed).length === 1) {
      facts[field] = { status: 'NOT_APPLICABLE' }
      continue
    }
    const ref = input[field]
    if (!ref) { block(field, 'FACT_NOT_RECORDED'); continue }
    const records = await readVerifiedReceipt(ref)
    if (!Array.isArray(records)) throw new Error('The verified receipt reader returned an invalid result.')
    if (records.length !== 1) { block(field, records.length ? 'FACT_SOURCE_AMBIGUOUS' : 'FACT_NOT_RECORDED'); continue }
    const parsed = receiptSchema.safeParse(records[0])
    if (!parsed.success || parsed.data.purpose !== purposes[field] || !same(parsed.data.reference, ref)
      || itemHash(parsed.data.item) !== itemHash(checkedItem)) { block(field, 'FACT_SOURCE_MISMATCH'); continue }

    const record = parsed.data
    let resolved = { value: record.value }
    if (field === 'evidenceTypeKey' && typeof record.value === 'object' && Object.hasOwn(record.value, 'asOfAt')) {
      resolved = { value: record.value.evidenceTypeKey, asOfAt: record.value.asOfAt }
    } else if (field === 'regionKey') {
      if (typeof record.value !== 'object' || !regionBasis || record.value.regionBasis !== regionBasis) {
        block(field, 'FACT_REGION_BASIS_UNVERIFIED'); continue
      }
      resolved = { value: record.value.regionKey, regionBasis }
    } else if (field === 'governedLicenceKey') {
      resolved = await bindLicence(record, readVerifiedLicenceMapping)
      if (resolved.reason) { block(field, resolved.reason); continue }
    }
    if (typeof resolved.value !== 'string') { block(field, 'FACT_SOURCE_MISMATCH'); continue }
    if (!Array.isArray(allowed) || !allowed.includes(resolved.value)) {
      block(field, 'FACT_NOT_PERMITTED'); continue
    }
    facts[field] = { status: 'VERIFIED', reference: record.reference, ...resolved }
  }

  const material = { contractVersion: POST_LOCK_INTAKE_FACTS_VERSION, item: checkedItem, facts }
  return { ...material, status: blockers.length ? 'BLOCKED' : 'VERIFIED',
    blockers, factsHash: blockers.length ? null : generateChecksum(material) }
}
