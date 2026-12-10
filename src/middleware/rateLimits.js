/**
 * Rate Limiting Middleware
 *
 * Provides tiered rate limiting for different endpoint categories:
 *   - authRateLimit:           5 attempts/minute per IP
 *   - authHourlyRateLimit:     10 attempts/hour per user (email or IP)
 *   - userManagementRateLimit: 100 requests/minute per admin
 *   - tenantManagementRateLimit: 50 requests/minute per admin
 *   - vmfManagementRateLimit: 50 requests/minute per admin
 *   - bulkOperationsRateLimit: 10 requests/minute per admin
 *   - auditRateLimit:          30 requests/minute per admin
 *   - generalApiRateLimit:     1000 requests/hour per authenticated user
 *
 * All limiters:
 *   - Include `requestId` in 429 responses
 *   - Use `RateLimit-*` headers (draft-7 standard)
 *   - Use composite IP+userId keys where appropriate
 *
 * @module middleware/rateLimits
 */

import rateLimit from 'express-rate-limit'
import env from '../config/env.js'
import { documentUploadPolicy } from '../config/documentUploadPolicy.js'
import { createRateLimitStore } from '../services/rateLimitStore.js'

/* ------------------------------------------------------------------ */
/*  Shared handler                                                    */
/* ------------------------------------------------------------------ */

/**
 * Standard 429 response handler — always includes the error code,
 * a human-readable message, the correlation requestId, and the
 * number of seconds until the client can retry.
 */
const standardHandler = (req, res) => {
  const remainingMs = Number(req.rateLimit?.resetTime) - Date.now()
  res.status(429).json({
    error: {
      code: 'RATE_LIMIT_EXCEEDED',
      message: 'Too many requests, please try again later',
      requestId: req.requestId,
      retryAfter: Number.isFinite(remainingMs) ? Math.max(0, Math.ceil(remainingMs / 1000)) : 0,
    },
  })
}

/* ------------------------------------------------------------------ */
/*  Auth — per-IP, per-minute                                         */
/* ------------------------------------------------------------------ */

/**
 * Authentication rate limit — 5 attempts per minute per IP.
 * Applied to login, super-admin login, and token refresh endpoints.
 */
export const authRateLimit = rateLimit({
  store: createRateLimitStore('authRateLimit'),
  windowMs: 60 * 1000, // 1 minute (spec: 5 attempts/minute per IP)
  limit: env.authRateLimit, // default 5
  message: {
    error: {
      code: 'AUTH_RATE_LIMIT_EXCEEDED',
      message: 'Too many authentication attempts, please try again later',
    },
  },
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  handler: standardHandler,
  skip: () => env.nodeEnv === 'test',
})

/* ------------------------------------------------------------------ */
/*  Auth — per-user, per-hour                                         */
/* ------------------------------------------------------------------ */

/**
 * Hourly auth rate limit — 10 attempts per hour per user identity.
 * Uses the provided email (from the request body) combined with IP
 * to prevent brute-force across many IPs for a single account.
 */
export const authHourlyRateLimit = rateLimit({
  store: createRateLimitStore('authHourlyRateLimit'),
  windowMs: 60 * 60 * 1000, // 1 hour (spec: 10 attempts/hour per user)
  limit: env.authHourlyRateLimit, // default 10
  message: {
    error: {
      code: 'AUTH_HOURLY_RATE_LIMIT_EXCEEDED',
      message: 'Too many login attempts for this account, please try again later',
    },
  },
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  handler: standardHandler,
  keyGenerator: (req) => {
    const userId = req.context?.userId || req.userId
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : 'unknown'
    return `auth-hourly:${userId ? `user:${userId}` : `email:${email}`}:${req.ip}`
  },
  skip: () => env.nodeEnv === 'test',
})

/* ------------------------------------------------------------------ */
/*  Document commands and transfers — per user and IP, per minute     */
/* ------------------------------------------------------------------ */

const documentCommandsPerMinute = 10
const documentLimiter = (storeName, limit) => rateLimit({
  store: createRateLimitStore(storeName),
  windowMs: 60 * 1000,
  limit,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  handler: standardHandler,
  keyGenerator: (req) => `document-ingestion:${req.context?.userId || req.userId}:${req.ip}`,
  skip: () => env.nodeEnv === 'test',
})
export const documentIngestionRateLimit = documentLimiter('documentIngestionRateLimit', documentCommandsPerMinute)
export const documentUploadRateLimit = documentLimiter('documentUploadRateLimit', documentCommandsPerMinute * documentUploadPolicy.maxFiles)

export const knowledgePackImportRateLimit = rateLimit({
  store: createRateLimitStore('knowledgePackImportRateLimit'),
  windowMs: 60 * 1000,
  limit: 10,
  message: {
    error: {
      code: 'KNOWLEDGE_PACK_IMPORT_RATE_LIMIT_EXCEEDED',
      message: 'Too many Knowledge Pack import requests',
    },
  },
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  handler: standardHandler,
  keyGenerator: (req) => `kp-import:${req.ip}:${req.context?.userId || req.userId || 'anonymous'}`,
  skip: () => env.nodeEnv === 'test',
})

export const userManagementRateLimit = rateLimit({
  store: createRateLimitStore('userManagementRateLimit'),
  windowMs: 60 * 1000, // 1 minute
  limit: env.userMgmtRateLimit, // default 100
  message: {
    error: {
      code: 'USER_MGMT_RATE_LIMIT_EXCEEDED',
      message: 'Too many user management requests',
    },
  },
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  handler: standardHandler,
  keyGenerator: (req) => `user-mgmt:${req.ip}:${req.userId || 'anonymous'}`,
})

/* ------------------------------------------------------------------ */
/*  Tenant management — per-admin, per-minute                         */
/* ------------------------------------------------------------------ */

export const tenantManagementRateLimit = rateLimit({
  store: createRateLimitStore('tenantManagementRateLimit'),
  windowMs: 60 * 1000, // 1 minute
  limit: env.tenantRateLimit, // default 50
  message: {
    error: {
      code: 'TENANT_MGMT_RATE_LIMIT_EXCEEDED',
      message: 'Too many tenant management requests',
    },
  },
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  handler: standardHandler,
  keyGenerator: (req) => `tenant-mgmt:${req.ip}:${req.userId || 'anonymous'}`,
})

/* ------------------------------------------------------------------ */
/*  VMF management — per-admin, per-minute                            */
/* ------------------------------------------------------------------ */

export const vmfManagementRateLimit = rateLimit({
  store: createRateLimitStore('vmfManagementRateLimit'),
  windowMs: 60 * 1000, // 1 minute
  limit: env.tenantRateLimit, // default 50; dedicated bucket for VMF flows
  message: {
    error: {
      code: 'VMF_MGMT_RATE_LIMIT_EXCEEDED',
      message: 'Too many VMF management requests',
    },
  },
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  handler: standardHandler,
  keyGenerator: (req) => `vmf-mgmt:${req.ip}:${req.userId || 'anonymous'}`,
})

/* ------------------------------------------------------------------ */
/*  Bulk operations — per-admin, per-minute                           */
/* ------------------------------------------------------------------ */

export const bulkOperationsRateLimit = rateLimit({
  store: createRateLimitStore('bulkOperationsRateLimit'),
  windowMs: 60 * 1000, // 1 minute
  limit: env.bulkRateLimit, // default 10
  message: {
    error: {
      code: 'BULK_OPERATIONS_RATE_LIMIT_EXCEEDED',
      message: 'Too many bulk operations, please slow down',
    },
  },
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  handler: standardHandler,
  keyGenerator: (req) => `bulk:${req.ip}:${req.userId || 'anonymous'}`,
  skip: () => env.nodeEnv === 'test',
})

/* ------------------------------------------------------------------ */
/*  Audit endpoints — per-admin, per-minute                           */
/* ------------------------------------------------------------------ */

export const auditRateLimit = rateLimit({
  store: createRateLimitStore('auditRateLimit'),
  windowMs: 60 * 1000, // 1 minute
  limit: env.auditRateLimit, // default 30
  message: {
    error: {
      code: 'AUDIT_RATE_LIMIT_EXCEEDED',
      message: 'Too many audit log requests',
    },
  },
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  handler: standardHandler,
  keyGenerator: (req) => `audit:${req.ip}:${req.userId || 'anonymous'}`,
  skip: () => env.nodeEnv === 'test',
})

/* ------------------------------------------------------------------ */
/*  General API — per-user, per-hour                                  */
/* ------------------------------------------------------------------ */

export const superAdminInvitationRateLimit = rateLimit({
  store: createRateLimitStore('superAdminInvitationRateLimit'),
  windowMs: 60 * 1000, // 1 minute
  limit: env.superAdminInvRateLimit, // default 10
  message: {
    error: {
      code: 'SUPER_ADMIN_INVITATION_RATE_LIMIT_EXCEEDED',
      message: 'Too many invitation management requests',
    },
  },
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  handler: standardHandler,
  keyGenerator: (req) => `super-admin-inv:${req.ip}:${req.userId || 'anonymous'}`,
  skip: () => env.nodeEnv === 'test',
})

export const superAdminInvitationAuthRateLimit = rateLimit({
  store: createRateLimitStore('superAdminInvitationAuthRateLimit'),
  windowMs: 60 * 1000, // 1 minute
  limit: env.superAdminInvRateLimit, // default 10
  message: {
    error: {
      code: 'SUPER_ADMIN_INVITATION_AUTH_RATE_LIMIT_EXCEEDED',
      message: 'Too many invitation auth link requests',
    },
  },
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  handler: standardHandler,
  keyGenerator: (req) => `super-admin-inv-auth:${req.ip}`,
  skip: () => env.nodeEnv === 'test',
})

export const generalApiRateLimit = rateLimit({
  store: createRateLimitStore('generalApiRateLimit'),
  windowMs: 60 * 60 * 1000, // 1 hour
  limit: 1000, // 1000 requests per hour per authenticated user
  message: {
    error: {
      code: 'API_RATE_LIMIT_EXCEEDED',
      message: 'Too many API requests',
    },
  },
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  handler: standardHandler,
  keyGenerator: (req) => `api:${req.ip}:${req.userId || 'anonymous'}`,
  skip: () => env.nodeEnv === 'test',
})

// Applied only after authJwt has established a verified, server-owned identity.
export const authenticatedApiRateLimit = rateLimit({
  store: createRateLimitStore('authenticatedApiRateLimit'),
  windowMs: 60 * 60 * 1000,
  limit: 1000,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  handler: standardHandler,
  keyGenerator: (req) => `user:${req.context.userId}`,
  skip: () => env.nodeEnv === 'test',
})
