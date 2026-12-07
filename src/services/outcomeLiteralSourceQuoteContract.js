export const LITERAL_SOURCE_QUOTE_FORMAT = 'COMMONMARK_LITERAL_V1'
const escapedCodes = new Set([33, 34, 35, 36, 37, 39, 40, 41, 42, 43, 44, 45, 46, 47, 58, 59, 61, 63, 64, 91, 92, 93, 94, 95, 96, 123, 124, 125, 126])
const entities = [['&amp;', '&'], ['&lt;', '<'], ['&gt;', '>'], ['&#32;', ' '], ['&#9;', '\t']]
const fail = () => { throw new TypeError('Literal source quotation is not canonical.') }

export const encodeLiteralSourceQuote = payload => {
  if (typeof payload !== 'string') return fail()
  return payload.split('\n').map(line => {
    let leading = true, encoded = ''
    for (const character of line) {
      if (leading && (character === ' ' || character === '\t')) { encoded += character === ' ' ? '&#32;' : '&#9;'; continue }
      leading = false
      if (character === '&') encoded += '&amp;'
      else if (character === '<') encoded += '&lt;'
      else if (character === '>') encoded += '&gt;'
      else encoded += escapedCodes.has(character.charCodeAt(0)) ? `\\${character}` : character
    }
    return `> ${encoded}`
  }).join('\n')
}

export const decodeLiteralSourceQuote = block => {
  if (typeof block !== 'string') return fail()
  const payload = block.split('\n').map(line => {
    if (!line.startsWith('> ')) return fail()
    const encoded = line.slice(2)
    let decoded = ''
    for (let index = 0; index < encoded.length;) {
      const entity = entities.find(([token]) => encoded.startsWith(token, index))
      if (entity) { decoded += entity[1]; index += entity[0].length }
      else if (encoded[index] === '\\' && escapedCodes.has(encoded.charCodeAt(index + 1))) { decoded += encoded[index + 1]; index += 2 }
      else { decoded += encoded[index]; index += 1 }
    }
    return decoded
  }).join('\n')
  if (encodeLiteralSourceQuote(payload) !== block) return fail()
  return payload
}
