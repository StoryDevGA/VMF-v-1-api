import PDFDocument from 'pdfkit'
import { createRequire } from 'node:module'
import { crc32, deflateSync } from 'node:zlib'

const require = createRequire(import.meta.url)
const PptxGenJS = require('pptxgenjs')

// Self-authored containers for adapter tests, never reconstructed customer files.
export const retainedDocumentText = 'The synthetic business supplies workflow monitoring services to test customers in the United Kingdom.'
const pngChunk = (name, data) => {
  const body = Buffer.concat([Buffer.from(name), data]), length = Buffer.alloc(4), checksum = Buffer.alloc(4)
  length.writeUInt32BE(data.length); checksum.writeUInt32BE(crc32(body))
  return Buffer.concat([length, body, checksum])
}
const header = Buffer.alloc(13)
header.writeUInt32BE(1, 0); header.writeUInt32BE(1, 4); header[8] = 8; header[9] = 6
const pixel = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), pngChunk('IHDR', header),
  pngChunk('IDAT', deflateSync(Buffer.from([0, 0, 0, 0, 255]))), pngChunk('IEND', Buffer.alloc(0))])

export const createRetainedPdfFixture = ({ imageOnly = false, encrypted = false } = {}) => new Promise((resolve, reject) => {
  const doc = new PDFDocument({ size: [2000, 2000], margin: 40, compress: false,
    info: { Title: 'Self-authored evidence fixture', CreationDate: new Date('2026-11-20T00:00:00.000Z') },
    ...(encrypted ? { userPassword: 'synthetic-test-password', ownerPassword: 'synthetic-owner-password' } : {}) })
  const chunks = []
  doc.on('data', chunk => chunks.push(chunk))
  doc.on('error', reject)
  doc.on('end', () => resolve(Buffer.concat(chunks)))
  if (imageOnly) doc.image(pixel, { width: 40, height: 40 })
  else doc.font('Helvetica').fontSize(12).text(retainedDocumentText)
  doc.end()
})

export const createRetainedPptxFixture = async ({ empty = false } = {}) => {
  const deck = new PptxGenJS()
  deck.author = 'Synthetic adapter fixture'
  deck.subject = 'Self-authored supplied evidence'
  const slide = deck.addSlide()
  if (!empty) slide.addText(retainedDocumentText, { x: 0.5, y: 0.5, w: 9, h: 1, fontSize: 12 })
  return Buffer.from(await deck.write({ outputType: 'nodebuffer', compression: true }))
}
