import { z } from 'zod'

export const INDUSTRY_CAPTURE_VERSION = 'public-research-industry-capture.v1'
export const isIndustryReportUrl = value => {
  try {
    const parsed = new URL(value)
    return parsed.href === value && parsed.origin === 'https://www.gov.uk' && !parsed.username && !parsed.password && !parsed.search && !parsed.hash
      && /^\/government\/statistics\/[a-z0-9]+(?:-[a-z0-9]+)*\/[a-z0-9]+(?:-[a-z0-9]+)*$/.test(parsed.pathname)
  } catch { return false }
}
const quote = z.string().trim().min(1).max(300).refine(value => !/\p{Cc}/u.test(value))
export const industryCaptureSchema = z.object({
  contractVersion: z.literal(INDUSTRY_CAPTURE_VERSION),
  reportUrl: z.string().max(500).refine(isIndustryReportUrl),
  reportingPeriodQuote: quote,
  reportCaveatQuote: quote,
}).strict()
