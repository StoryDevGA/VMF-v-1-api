import { isIP } from 'node:net'

export const normalizeWebsiteHostForNetworkCheck = (hostname) =>
  String(hostname || '').trim().toLowerCase().replace(/^\[(.*)\]$/, '$1')

const isBlockedIpv4 = (hostname) => {
  const parts = String(hostname || '').split('.').map((part) => Number(part))
  if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) return false

  const [a, b, c] = parts
  return a === 0
    || a === 10
    || (a === 100 && b >= 64 && b <= 127)
    || a === 127
    || (a === 169 && b === 254)
    || (a === 172 && b >= 16 && b <= 31)
    || (a === 192 && (b === 0 || b === 168))
    || (a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100)))
    || (a === 203 && b === 0 && c === 113)
    || a >= 224
}

const isBlockedIpv6 = (hostname) => {
  const normalizedHostname = normalizeWebsiteHostForNetworkCheck(hostname)
  return normalizedHostname === '::'
    || normalizedHostname === '::1'
    || normalizedHostname.startsWith('::ffff:')
    || normalizedHostname.startsWith('64:ff9b:')
    || normalizedHostname.startsWith('100:')
    || normalizedHostname.startsWith('2001:db8:')
    || normalizedHostname.startsWith('2002:')
    || normalizedHostname.startsWith('fc')
    || normalizedHostname.startsWith('fd')
    || /^fe[89ab]/i.test(normalizedHostname)
    || normalizedHostname.startsWith('ff')
}

export const isBlockedWebsiteHost = (hostname) => {
  const normalizedHostname = normalizeWebsiteHostForNetworkCheck(hostname)
  if (!normalizedHostname) return true
  if (normalizedHostname === 'localhost' || normalizedHostname.endsWith('.localhost')) return true

  const ipType = isIP(normalizedHostname)
  if (ipType === 4) return isBlockedIpv4(normalizedHostname)
  if (ipType === 6) return isBlockedIpv6(normalizedHostname)

  return false
}

export const normalizeDiscoveryWebsiteUrl = (
  value,
  { fieldLabel = 'Company website', requireHttps = false } = {},
) => {
  const rawUrl = String(value ?? '').trim()
  if (!rawUrl) {
    throw new Error(`${fieldLabel} is required for acquisition.`)
  }

  if (requireHttps && !/^https:\/\//i.test(rawUrl)) {
    throw new Error('Enter the full URL including https://')
  }

  let parsedUrl
  try {
    parsedUrl = new URL(rawUrl)
  } catch {
    throw new Error(`${fieldLabel} must be a valid ${requireHttps ? 'https' : 'http or https'} URL.`)
  }

  if (requireHttps && parsedUrl.protocol !== 'https:') {
    throw new Error('Enter the full URL including https://')
  }

  if (!requireHttps && !['http:', 'https:'].includes(parsedUrl.protocol)) {
    throw new Error(`${fieldLabel} must use http or https.`)
  }

  if (parsedUrl.username || parsedUrl.password) {
    throw new Error(`${fieldLabel} must not include credentials.`)
  }

  if (isBlockedWebsiteHost(parsedUrl.hostname)) {
    throw new Error(`${fieldLabel} must be a publicly accessible domain.`)
  }

  parsedUrl.hash = ''
  return parsedUrl.toString()
}

