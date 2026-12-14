const objectId = /^[a-f0-9]{24}$/i
const addressId = /^[a-f0-9]{64}$/

export function readMailgunTestConfig(settings = process.env) {
  if (settings.MAILGUN_TEST_RECEIVING_ENABLED !== 'true'
    || ![undefined, 'false'].includes(settings.MAILGUN_DEV_RECEIVING_ENABLED)
    || settings.APP_ENV !== 'development' || settings.NODE_ENV !== 'production'
    || settings.RENDER !== 'true' || settings.RENDER_SERVICE_TYPE !== 'web'
    || settings.RENDER_SERVICE_ID !== 'srv-d55v00ur433s73ds2gb0' || settings.IS_PULL_REQUEST !== 'false'
    || settings.MAILGUN_TEST_RECIPIENT_DOMAIN !== 'inbound-test.storylineos.com'
    || !objectId.test(settings.MAILGUN_TEST_PROJECT_ID || '')
    || !objectId.test(settings.MAILGUN_TEST_INGESTION_ACTOR_ID || '')
    || !addressId.test(settings.MAILGUN_TEST_ADDRESS_ID || '')
    || (settings.MAILGUN_TEST_WEBHOOK_SIGNING_KEY || '').trim().length < 32
    || !settings.ATTACHMENTAV_TEST_API_KEY?.trim()) return null

  return {
    domain: settings.MAILGUN_TEST_RECIPIENT_DOMAIN,
    projectId: settings.MAILGUN_TEST_PROJECT_ID,
    addressId: settings.MAILGUN_TEST_ADDRESS_ID,
    actorId: settings.MAILGUN_TEST_INGESTION_ACTOR_ID,
    signingKey: settings.MAILGUN_TEST_WEBHOOK_SIGNING_KEY,
    scannerKey: settings.ATTACHMENTAV_TEST_API_KEY,
  }
}
