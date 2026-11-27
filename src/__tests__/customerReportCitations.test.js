import { expect, test } from '@jest/globals'
import { createHash } from 'node:crypto'
import { readCustomerReportCitations } from '../services/discoveryIntelligenceService.js'
import { createRetainedDocxFixture, createRetainedPdfFixture, createRetainedPptxFixture } from './fixtures/retainedDocumentFormats.js'

// Self-authored files stay exclusively in unit tests; no app or network call.
const citation='https://unit.example/citation?one=1&two=2'
const hash=buffer=>'sha256:'+createHash('sha256').update(buffer).digest('hex')
test('TXT links retain literal tokens, exact input hash and explicit partial/unknown qualification',async()=>{
  const buffer=Buffer.from('Unit citation https://unit.example/source\nDo not fetch https://unit.example/other\nhttps://user:password@unit.example/private')
  const result=await readCustomerReportCitations({buffer,fileName:'unit.txt'})
  expect(result).toMatchObject({originalByteHash:hash(buffer),status:'PARTIAL',method:'TXT_TEXT',locationsInspected:1})
  expect(result.entries.map(row=>row.url)).toEqual(['https://unit.example/source','https://unit.example/other'])
  expect(result.limitations.join(' ')).toContain('not retrieved')
})
test('DOCX resolves only referenced external hyperlink targets without flattening visible labels into fabricated URLs',async()=>{
  const buffer=createRetainedDocxFixture({citationUrl:citation,duplicateLink:true})
  const result=await readCustomerReportCitations({buffer,fileName:'unit.docx'})
  expect(result).toMatchObject({originalByteHash:hash(buffer),status:'PARTIAL',method:'DOCX_MAIN_DOCUMENT'})
  expect(result.entries).toEqual([{url:citation,location:'Main document',origin:'HYPERLINK'}])
})
test('PPTX preserves actual referenced slide hyperlink targets',async()=>{
  const buffer=await createRetainedPptxFixture({citationUrl:citation})
  const result=await readCustomerReportCitations({buffer,fileName:'unit.pptx'})
  expect(result.status).toBe('PARTIAL');expect(result.method).toBe('PPTX_SLIDES_AND_NOTES')
  expect(result.entries).toContainEqual({url:citation,location:'ppt/slides/slide1.xml',origin:'HYPERLINK'})
})
test('PDF reads link annotations separately from visible text',async()=>{
  const buffer=await createRetainedPdfFixture({citationUrl:citation})
  const result=await readCustomerReportCitations({buffer,fileName:'unit.pdf'})
  expect(result.status).toBe('PARTIAL');expect(result.method).toBe('PDF_TEXT_AND_LINKS')
  expect(result.entries).toContainEqual({url:citation,location:'Page 1',origin:'HYPERLINK'})
})
test.each(['javascript:alert(1)','https://user:password@unit.example/private','../relative'])('does not expose unsupported DOCX target %s',async target=>{
  const result=await readCustomerReportCitations({buffer:createRetainedDocxFixture({citationUrl:target}),fileName:'unit.docx'})
  expect(result.status).toBe('PARTIAL');expect(result.entries).toEqual([])
})
test('missing links is partial inspection, not a claim of an empty bibliography',async()=>{
  const result=await readCustomerReportCitations({buffer:Buffer.from('Unit text with no visible URL.'),fileName:'unit.txt'})
  expect(result.status).toBe('PARTIAL');expect(result.entries).toEqual([]);expect(result.limitations.length).toBeGreaterThan(0)
})
test('malformed format preserves hash with citation-only UNAVAILABLE',async()=>{
  const buffer=Buffer.from('Not a DOCX archive')
  const result=await readCustomerReportCitations({buffer,fileName:'unit.docx'})
  expect(result).toMatchObject({originalByteHash:hash(buffer),status:'UNAVAILABLE',method:'UNAVAILABLE',entries:[]})
})
test('ZIP declared inflate size is bounded before citation decompression',async()=>{
  const buffer=createRetainedDocxFixture(),directory=buffer.indexOf(Buffer.from([0x50,0x4b,0x01,0x02]))
  buffer.writeUInt32LE(2000001,directory+24)
  const result=await readCustomerReportCitations({buffer,fileName:'unit.docx'})
  expect(result.status).toBe('UNAVAILABLE');expect(result.entries).toEqual([]);expect(result.originalByteHash).toBe(hash(buffer))
})
test('bounds returned links and text scanning without claiming complete capture',async()=>{
  const buffer=Buffer.from(Array.from({length:25},(_,i)=>'https://unit.example/source/'+i).join('\n'))
  const result=await readCustomerReportCitations({buffer,fileName:'unit.txt'})
  expect(result.entries).toHaveLength(20);expect(result.limitReached).toBe(true);expect(result.status).toBe('PARTIAL')
})
