import { createHash } from 'node:crypto'

// Native evidence rows do not store acquisitionMethod. The body always has
// these receipt-derived identities, including its original SMTP Message-ID.
export function hasInboundEmailBodyIdentity(row) {
  const location = row?.sourceLocation
  return row?.sourceType === 'EMAIL' && location?.part === 'BODY'
    && (row.acquisitionMethod === undefined || row.acquisitionMethod === 'INBOUND_EMAIL')
    && typeof location.receiptId === 'string' && /^[a-f0-9]{64}$/.test(location.receiptId)
    && row.lineageRef === location.receiptId && row.sourceId === 'email_' + location.receiptId
    && row.evidenceObjectId === 'evidence_' + row.sourceId
    && typeof location.messageId === 'string' && location.messageId.length <= 255
    && /^<[^<>\s]+@[^<>\s]+>$/.test(location.messageId)
}

export function matchesInboundEmailBodySource(row, source) {
  return hasInboundEmailBodyIdentity(row) && source?.sourceType === 'EMAIL'
    && source.sourceId === row.sourceId && source.lineageRef === row.lineageRef
    && source.sourceRef === row.sourceLocation.messageId
    && typeof row.extractedFact === 'string' && row.extractedFact.length <= 4000 && row.extractedFact.trim().length > 0
    && source.contentHash === 'sha256:' + createHash('sha256').update(row.extractedFact, 'utf8').digest('hex')
}
