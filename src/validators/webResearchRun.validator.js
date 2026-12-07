import { z } from 'zod'
import { createQueryValidator, createBodyValidator } from './shared.js'
import { webResearchStartSchema } from '../services/webResearchRunService.js'

export const validateWebResearchQuery = createQueryValidator(z.object({
  customerId: z.string().regex(/^[a-f0-9]{24}$/i), tenantId: z.string().regex(/^[a-f0-9]{24}$/i),
  requestKey: z.string().uuid().optional(),
}).strict())
export const validateWebResearchStart = createBodyValidator(webResearchStartSchema)
