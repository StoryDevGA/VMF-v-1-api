import { expect, test } from '@jest/globals'
import { encodeLiteralSourceQuote, decodeLiteralSourceQuote } from '../services/outcomeLiteralSourceQuoteContract.js'

test.each(['', '“Exact  source.\r\n\r\n      indentation\tand Unicode 😀.”',
  '<script>alert("source")</script> **literal** [link](https://example.org) `code`',
  '&amp; &#32; &lt; \\* # | >', '   leading spaces\n\t\tleading tabs\n \t\r\n'])('round-trips literal source bytes once: %s', payload => {
  const encoded = encodeLiteralSourceQuote(payload)
  expect(encoded.split('\n').every(line => line.startsWith('> '))).toBe(true)
  expect(decodeLiteralSourceQuote(encoded)).toBe(payload)
  expect(encodeLiteralSourceQuote(decodeLiteralSourceQuote(encoded))).toBe(encoded)
  expect(encoded).not.toContain('<script>')
})
test('escapes every selected ASCII punctuation character and only leading indentation as fixed entities', () => {
  const payload = '\t  ' + Array.from({ length: 94 }, (_, index) => String.fromCharCode(index + 33)).join('')
  const encoded = encodeLiteralSourceQuote(payload)
  expect(encoded.startsWith('> &#9;&#32;&#32;')).toBe(true)
  expect(decodeLiteralSourceQuote(encoded)).toBe(payload)
})
test.each(['plain', '> <script>', '> &copy;', '> \\a', '>  leading raw space', '> A&#32;', '> &#10;', '> **raw**'])('rejects noncanonical source encoding: %s', encoded => {
  expect(() => decodeLiteralSourceQuote(encoded)).toThrow()
})
