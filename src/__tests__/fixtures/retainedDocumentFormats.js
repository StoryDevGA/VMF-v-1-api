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

export const createRetainedPdfFixture = ({ imageOnly = false, encrypted = false, citationUrl } = {}) => new Promise((resolve, reject) => {
  const doc = new PDFDocument({ size: [2000, 2000], margin: 40, compress: false,
    info: { Title: 'Self-authored evidence fixture', CreationDate: new Date('2026-11-20T00:00:00.000Z') },
    ...(encrypted ? { userPassword: 'synthetic-test-password', ownerPassword: 'synthetic-owner-password' } : {}) })
  const chunks = []
  doc.on('data', chunk => chunks.push(chunk))
  doc.on('error', reject)
  doc.on('end', () => resolve(Buffer.concat(chunks)))
  if (imageOnly) doc.image(pixel, { width: 40, height: 40 })
  else doc.font('Helvetica').fontSize(12).text(retainedDocumentText)
  if (citationUrl) doc.text('Unit cited source', { link: citationUrl })
  doc.end()
})

export const createRetainedPptxFixture = async ({ empty = false, citationUrl } = {}) => {
  const deck = new PptxGenJS()
  deck.author = 'Synthetic adapter fixture'
  deck.subject = 'Self-authored supplied evidence'
  const slide = deck.addSlide()
  if (!empty) slide.addText(retainedDocumentText, { x: 0.5, y: 0.5, w: 9, h: 1, fontSize: 12 })
  if (citationUrl) slide.addText('Unit cited source', { x:0.5, y:2, w:8, h:1, hyperlink:{url:citationUrl} })
  return Buffer.from(await deck.write({ outputType: 'nodebuffer', compression: true }))
}

export const createRetainedDocxFixture = ({ citationUrl = 'https://unit.example/citation', duplicateLink = false } = {}) => {
  const escaped = citationUrl.replaceAll('&', '&amp;').replaceAll('"', '&quot;')
  const files = {
    'word/document.xml': `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><w:body><w:p><w:r><w:t>${retainedDocumentText}</w:t></w:r><w:hyperlink r:id="rId1"><w:r><w:t>Unit linked source</w:t></w:r></w:hyperlink>${duplicateLink ? '<w:hyperlink r:id="rId1"/>' : ''}</w:p></w:body></w:document>`,
    'word/_rels/document.xml.rels': `<Relationships><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="${escaped}" TargetMode="External"/><Relationship Id="unused" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="https://unit.example/unused" TargetMode="External"/></Relationships>`,
  }
  const local = [], central = []; let offset = 0
  for (const [name, text] of Object.entries(files)) {
    const filename = Buffer.from(name), data = Buffer.from(text), header = Buffer.alloc(30), entry = Buffer.alloc(46)
    header.writeUInt32LE(0x04034b50); header.writeUInt16LE(20,4);header.writeUInt32LE(crc32(data),14)
    header.writeUInt32LE(data.length,18);header.writeUInt32LE(data.length,22);header.writeUInt16LE(filename.length,26)
    entry.writeUInt32LE(0x02014b50);entry.writeUInt16LE(20,4);entry.writeUInt16LE(20,6);entry.writeUInt32LE(crc32(data),16)
    entry.writeUInt32LE(data.length,20);entry.writeUInt32LE(data.length,24);entry.writeUInt16LE(filename.length,28);entry.writeUInt32LE(offset,42)
    local.push(header,filename,data);central.push(entry,filename);offset+=header.length+filename.length+data.length
  }
  const directory=Buffer.concat(central), end=Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50);end.writeUInt16LE(central.length/2,8);end.writeUInt16LE(central.length/2,10)
  end.writeUInt32LE(directory.length,12);end.writeUInt32LE(offset,16)
  return Buffer.concat([...local,directory,end])
}
