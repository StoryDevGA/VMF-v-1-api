const emailPart = /^email_(?:attachment_)?[a-f0-9]{64}(?:_1)?$/
const producer = row => ['INBOUND_EMAIL', 'INBOUND_EMAIL_ATTACHMENT'].includes(row?.acquisitionMethod)
export const isInboundEmailSourceId = sourceId => emailPart.test(sourceId)
export const isInboundEmailEvidence = row => producer(row) && isInboundEmailSourceId(row.sourceId)
const fail = () => { throw Object.assign(new Error('Stored inbound email lineage could not be verified.'),
  { status: 409, code: 'CONFLICT', details: { reason: 'ACQUISITION_CONTINUITY_BLOCKED' } }) }

// Source types are also used by older manual records. Only the inbound producer's
// namespaced identities and provenance constitute an email acquisition family.
export function retainedInboundEmailMaterial(pack = {}) {
  const rows = value => Array.isArray(value) ? value : []
  const sources = rows(pack?.lineage?.sources).filter(row => emailPart.test(row?.sourceId))
  const registry = rows(pack?.sourceRegistry).filter(row => emailPart.test(row?.sourceId))
  const evidence = rows(pack?.evidenceObjects).filter(row => emailPart.test(row?.sourceId) || producer(row))
  const sourceById = new Map(sources.map(row => [row.sourceId, row]))
  const registryById = new Map(registry.map(row => [row.sourceId, row]))
  const evidenceById = new Map(evidence.map(row => [row.evidenceObjectId, row]))
  const countBySource = new Map()
  for (const row of evidence) countBySource.set(row.sourceId, (countBySource.get(row.sourceId) || 0) + 1)
  if (sourceById.size !== sources.length || registryById.size !== registry.length
    || sources.length !== registry.length || evidence.length !== evidenceById.size) fail()
  for (const source of sources) {
    const peer = registryById.get(source.sourceId)
    if (!peer || !['sourceType', 'sourceRef', 'lineageRef', 'contentHash', 'evidenceProduced'].every(field => peer[field] === source[field])
      || source.evidenceProduced !== countBySource.get(source.sourceId) || !Number.isSafeInteger(source.evidenceProduced)) fail()
    const body = source.sourceType === 'EMAIL'
    const receipt = body ? source.lineageRef : source.lineageRef?.slice('email_'.length)
    if (!/^[a-f0-9]{64}$/.test(receipt)) fail()
    const parentId = 'email_' + receipt, attachmentId = 'email_attachment_' + receipt + '_1'
    if (!registryById.has(parentId) || !registryById.has(attachmentId)
      || source.sourceId !== (body ? parentId : attachmentId)
      || !body && (source.sourceType !== 'EMAIL_ATTACHMENT' || source.lineageRef !== parentId)
      || !evidenceById.has(body ? 'evidence_' + parentId : 'evidence_' + attachmentId + '_1')) fail()
  }
  for (const row of evidence) {
    const source = sourceById.get(row.sourceId)
    const location = row.sourceLocation
    if (!source || !location || !producer(row) || row.sourceType !== source.sourceType) fail()
    const parentId = 'email_' + location.receiptId
    if (source.sourceType === 'EMAIL') {
      if (row.acquisitionMethod !== 'INBOUND_EMAIL' || location.part !== 'BODY'
        || row.sourceId !== parentId || row.evidenceObjectId !== 'evidence_' + parentId
        || row.lineageRef !== location.receiptId || source.sourceRef !== location.messageId) fail()
    } else {
      const index = new RegExp('^evidence_' + source.sourceId + '_([1-9][0-9]*)$').exec(row.evidenceObjectId)
      if (row.acquisitionMethod !== 'INBOUND_EMAIL_ATTACHMENT' || location.part !== 'ATTACHMENT'
        || location.attachmentIndex !== 1 || row.lineageRef !== parentId || location.parentSourceId !== parentId
        || source.lineageRef !== parentId || location.messageId !== sourceById.get(parentId)?.sourceRef
        || !index || Number(index[1]) > source.evidenceProduced) fail()
    }
  }
  return { sources, registry, evidence, evidenceById }
}
