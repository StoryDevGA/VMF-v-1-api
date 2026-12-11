// The short hosted check belongs to this Dev service. Render preview services use
// other IDs. HTTP request fields never participate in selecting the environment.
const devServiceId = 'srv-d55v00ur433s73ds2gb0'
const twoHours = 2 * 60 * 60 * 1000
const processStartedAt = Math.floor(Date.now() - process.uptime() * 1000)

export function hasRenderEnvironment(settings = process.env) {
  return [settings.RENDER, settings.RENDER_SERVICE_ID, settings.RENDER_SERVICE_TYPE,
    settings.RENDER_INSTANCE_ID, settings.RENDER_EXTERNAL_HOSTNAME, settings.IS_PULL_REQUEST].some(value => value !== undefined)
}

export function isHostedMailgunWindowOpen(settings = process.env, now = Date.now()) {
  if (settings.NODE_ENV !== 'production' || settings.APP_ENV !== 'development'
    || settings.RENDER !== 'true' || settings.RENDER_SERVICE_TYPE !== 'web'
    || settings.RENDER_SERVICE_ID !== devServiceId || settings.IS_PULL_REQUEST !== 'false'
    || settings.MAILGUN_DEV_RECEIVING_ENABLED !== 'true'
    || !/^[a-f0-9]{64}$/.test(settings.MAILGUN_DEV_ADDRESS_ID || '')
    || !/^[a-f0-9]{24}$/i.test(settings.MAILGUN_DEV_INGESTION_ACTOR_ID || '')
    || (settings.MAILGUN_DEV_WEBHOOK_SIGNING_KEY || '').trim().length < 32
    || !/^[1-9]\d{0,4}$/.test(settings.INBOUND_EMAIL_CLAMD_PORT || '')
    || Number(settings.INBOUND_EMAIL_CLAMD_PORT) > 65535) return false

  const until = settings.MAILGUN_DEV_RECEIVING_UNTIL
  if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?Z$/.test(until || '')) return false
  const end = Date.parse(until)
  const canonical = until.length === 20 ? until.slice(0, -1) + '.000Z' : until
  return Number.isFinite(end) && new Date(end).toISOString() === canonical
    && now >= processStartedAt && now < end && end <= processStartedAt + twoHours
}
