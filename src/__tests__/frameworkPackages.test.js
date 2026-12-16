import { fillPostLockPolicyReadinessBudget, makePostLockDiscoveryPolicyV2Fixture } from './fixtures/postLockDiscoveryPolicyV2.js'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import mongoose from 'mongoose'
import { createHash } from 'node:crypto'
import RuntimeSupportAsset from '../models/RuntimeSupportAsset.js'
import { describe, test, expect, beforeAll, beforeEach, afterAll, jest } from '@jest/globals'
import { generateChecksum } from '../services/governanceAudit/checksumService.js'
import { buildRuntimeReleaseCertificationBinding } from '../services/runtimeReleaseCertificationService.js'

beforeAll(() => {
  process.env.NODE_ENV = 'test'
  process.env.JWT_SECRET =
    'test-jwt-secret-for-unit-tests-should-be-long-and-complex-in-production'
  process.env.JWT_REFRESH_SECRET =
    'test-jwt-refresh-secret-for-unit-tests-should-be-long-and-complex-in-production'
  process.env.MONGODB_URI = 'mongodb://localhost:27017/vmf_test'
  process.env.REDIS_URL = 'redis://localhost:6379'
})

const SUPER_ADMIN_ID = '507f1f77bcf86cd799439011'
const NON_ADMIN_ID = '507f1f77bcf86cd799439012'
const FRAMEWORK_PACKAGE_ID = '607f1f77bcf86cd799439022'
const ACTIVE_FRAMEWORK_PACKAGE_ID = '607f1f77bcf86cd799439023'

test.each([
  ['other', 'mongodb://127.0.0.1/test'],
  ['test', 'mongodb://127.0.0.1/test'],
  ['test', 'not a MongoDB URI'],
  ['test', ''],
])('the archived preview database guard refuses an unverified database or host (%s, %s)', async (name, uri) => {
  const { matchesArchivedEvidencePreviewDatabase } = await import('../services/archivedEvidencePreviewContract.js')
  expect(matchesArchivedEvidencePreviewDatabase(name, uri)).toBe(false)
})

test('AM02 registration hashes its archive requirements and pending preview restrictions', async () => {
  const { buildAM02Registration } = await import('../services/archivedEvidencePreviewContract.js')
  const { default: KnowledgePackVersion } = await import('../models/KnowledgePackVersion.js')
  // The query only selects these exact immutable revisions.
  const rows = [
    { knowledgeAssetId: 'OT-025', versionId: 'kpv-output-type-definition-customer-website-story-1-0-3-global', semanticVersion: '1.0.3', contentHash: 'sha256:82ee5f7335c618c8bda662429fa98d4b0b4fa75aba71c12fe982d35bff70da1c', status: 'VALIDATED' },
    { knowledgeAssetId: 'OSC-026', versionId: 'kpv-output-schema-customer-website-story-schema-1-0-3-global', semanticVersion: '1.0.3', contentHash: 'sha256:755a1191d4c96a315bde499c7eb7e0e3fc752f58288f7d0640cf6c478017255c', status: 'VALIDATED' },
    { knowledgeAssetId: 'STY-005', versionId: 'kpv-style-research-and-evidence-style-1-0-0-global', semanticVersion: '1.0.0', contentHash: 'sha256:16d9c7801fd3780f3717e99900ef1451d43135235a7ed4f60fd3945a89edd4ed', status: 'ACTIVE' },
  ].map(row => ({ ...row, scopeKey: 'GLOBAL' }))
  const session = {}
  const inSession = jest.fn(() => ({ lean: async () => rows }))
  const find = jest.spyOn(KnowledgePackVersion, 'find').mockReturnValue({ session: inSession })

  try {
    const { manifest, manifestHash } = await buildAM02Registration(session, FRAMEWORK_PACKAGE_ID)
    expect(inSession).toHaveBeenCalledWith(session)
    expect(manifest.workspaceReservationKey).toBe(`ss060-am02-${FRAMEWORK_PACKAGE_ID}`)
    expect(manifest.workspaceId).toBeNull()
    expect(manifest.runtimeInstanceId).toBeNull()
    expect(manifest.archiveRequirements).toEqual({
      review: { receiptId: '725fabbb-e3b9-4f23-b4fd-d729a15d6701', origin: 'REVIEW', currency: 'STALE' },
      freeze: { receiptId: 'e14d0c1e-0eb1-40d6-b29a-7ebc6ce771ca', origin: 'SS057_FREEZE', membershipAssignment: 'UNASSIGNED' },
      handback: { receiptId: 'b6e738e8-43a8-454b-966c-06e7f436e17a', origin: 'SS057_HANDBACK', route: 'ESCALATE' },
    })
    expect(manifest.savePolicy).toEqual({
      providerCallsAllowed: false,
      unexecutedProviderStageStatus: 'NOT_RUN',
      stageReason: 'PROVIDER_FREE_DETERMINISTIC_COMPOSITION',
      draftStatus: 'PENDING_HUMAN_REVIEW',
      truthCertificationStatus: 'NOT_CERTIFIED',
      approvalAllowed: false,
      finalisationAllowed: false,
      publicationAllowed: false,
    })
    expect(manifestHash).toBe('sha256:' + generateChecksum(manifest))
    await expect(buildAM02Registration(session, FRAMEWORK_PACKAGE_ID))
      .resolves.toEqual({ manifest, manifestHash })
    const other = await buildAM02Registration(session, ACTIVE_FRAMEWORK_PACKAGE_ID)
    expect(other.manifest.workspaceReservationKey).not.toBe(manifest.workspaceReservationKey)
    expect(other.manifestHash).not.toBe(manifestHash)
    await expect(buildAM02Registration(session, 'invalid')).rejects.toThrow('ObjectId')
    rows[0].status = 'DRAFT'
    await expect(buildAM02Registration(session, FRAMEWORK_PACKAGE_ID))
      .rejects.toMatchObject({ code: 'VALIDATION_FAILED' })
  } finally {
    find.mockRestore()
  }
})

const testDirname = path.dirname(fileURLToPath(import.meta.url))
const runtimeControlParityContracts = JSON.parse(
  fs.readFileSync(
    path.resolve(testDirname, '../../../docs/references/runtime-control/mock-api-parity-contracts.json'),
    'utf8',
  ),
)
const {
  frameworkPackageClone: frameworkPackageCloneParity,
  frameworkPackageCheckpoint: frameworkPackageCheckpointParity,
  runtimeActivation: runtimeActivationParity,
} = runtimeControlParityContracts

const expectFrameworkPackageCloneReleaseFieldsCleared = (frameworkPackage) => {
  const { clearedReleaseFields = [], clearedReleaseFieldValues = {} } = frameworkPackageCloneParity.cloneResult
  expect(Object.keys(clearedReleaseFieldValues)).toEqual(clearedReleaseFields)

  for (const field of clearedReleaseFields) {
    expect(frameworkPackage[field]).toEqual(clearedReleaseFieldValues[field])
  }
}

const buildSession = () => ({
  inTransaction: () => true,
  withTransaction: jest.fn(async (callback) => callback()),
  endSession: jest.fn(async () => {}),
})

const snapshotFrameworkPackageState = (frameworkPackage) => ({
  status: frameworkPackage.status,
  isDefault: frameworkPackage.isDefault,
  versionStatus: frameworkPackage.versionStatus,
  isLocked: frameworkPackage.isLocked,
  lockedAt: frameworkPackage.lockedAt,
  lockedBy: frameworkPackage.lockedBy,
  lockedReason: frameworkPackage.lockedReason,
  dependencyLock: frameworkPackage.dependencyLock,
  uiContractBinding: frameworkPackage.uiContractBinding,
  packageName: frameworkPackage.packageName,
  description: frameworkPackage.description,
  visibility: frameworkPackage.visibility,
  customerAccessMode: frameworkPackage.customerAccessMode,
  assignedCustomerIds: frameworkPackage.assignedCustomerIds,
  updatedBy: frameworkPackage.updatedBy,
  activatedAt: frameworkPackage.activatedAt,
  activatedBy: frameworkPackage.activatedBy,
  lastCheckpointStatus: frameworkPackage.lastCheckpointStatus,
  lastCheckpointAt: frameworkPackage.lastCheckpointAt,
  lastCheckpointResult: frameworkPackage.lastCheckpointResult,
})

const restoreFrameworkPackageState = (frameworkPackage, snapshot) => {
  Object.entries(snapshot).forEach(([field, value]) => {
    frameworkPackage[field] = value
  })
}

const buildRollbackSession = (frameworkPackages = []) => ({
  inTransaction: () => true,
  withTransaction: jest.fn(async (callback) => {
    const snapshots = frameworkPackages.map((frameworkPackage) => ({
      frameworkPackage,
      snapshot: snapshotFrameworkPackageState(frameworkPackage),
    }))
    try {
      return await callback()
    } catch (err) {
      snapshots.forEach(({ frameworkPackage, snapshot }) =>
        restoreFrameworkPackageState(frameworkPackage, snapshot))
      throw err
    }
  }),
  endSession: jest.fn(async () => {}),
})

const makeFakeUser = (overrides = {}) => ({
  _id: SUPER_ADMIN_ID,
  id: SUPER_ADMIN_ID,
  email: 'admin@storylineos.com',
  name: 'Super Administrator',
  isActive: true,
  identityPlus: { trustStatus: 'TRUSTED' },
  memberships: [{ customerId: null, roles: ['SUPER_ADMIN'] }],
  tenantMemberships: [],
  vmfGrants: [],
  save: jest.fn(async function save() {
    return this
  }),
  toJSON: function toJSON() {
    return {
      id: this._id,
      email: this.email,
      name: this.name,
      isActive: this.isActive,
      memberships: this.memberships,
    }
  },
  ...overrides,
})

const buildFrameworkPackageQueryChain = (rows) => {
  const chain = {
    sort: jest.fn().mockReturnThis(),
    skip: jest.fn().mockReturnThis(),
    limit: jest.fn().mockReturnThis(),
    populate: jest.fn().mockReturnThis(),
    select: jest.fn().mockReturnThis(),
    session: jest.fn().mockReturnThis(),
    lean: jest.fn().mockResolvedValue(rows),
  }
  return chain
}

const buildRoleQueryChain = (rows) => {
  const chain = {
    select: jest.fn().mockReturnThis(),
    lean: jest.fn().mockResolvedValue(rows),
  }
  return chain
}

const buildFrameworkRegistryLookupChain = (rows) => ({
  select: jest.fn().mockReturnValue({
    session: jest.fn().mockReturnThis(),
    lean: jest.fn().mockResolvedValue(rows),
  }),
})

const buildUserQueryChain = (value, { reject = false } = {}) => {
  const promise = reject ? Promise.reject(value) : Promise.resolve(value)
  return {
    select: jest.fn().mockReturnThis(),
    lean: jest.fn().mockImplementation(() => promise),
    then: promise.then.bind(promise),
    catch: promise.catch.bind(promise),
    finally: promise.finally.bind(promise),
  }
}

const buildSessionQueryChain = (value) => {
  const promise = Promise.resolve(value)
  return {
    session: jest.fn().mockReturnThis(),
    select: jest.fn().mockReturnThis(),
    lean: jest.fn().mockResolvedValue(value),
    then: promise.then.bind(promise),
    catch: promise.catch.bind(promise),
    finally: promise.finally.bind(promise),
  }
}

const buildCertificationPackageQuery = (doc) => {
  const promise = Promise.resolve(doc)
  return {
    select: jest.fn().mockReturnThis(),
    session: jest.fn().mockReturnThis(),
    lean: jest.fn().mockResolvedValue(doc?.toObject ? doc.toObject({ minimize: false }) : doc),
    then: promise.then.bind(promise),
    catch: promise.catch.bind(promise),
    finally: promise.finally.bind(promise),
  }
}

const buildCertifiedUIContractQuery = (frameworkPackage = makeFrameworkPackageDoc({ certificationFixture: true })) => {
  const row = buildCertificationDependencies(frameworkPackage.toObject({ minimize: false })).UIContract[0]
  return { session: jest.fn().mockReturnThis(), select: jest.fn().mockReturnThis(), lean: jest.fn().mockResolvedValue(row) }
}

const installCertifiedPackageLookups = (frameworkPackage, { packageKey = false } = {}) => {
  const raw = frameworkPackage.toObject({ minimize: false })
  const query = buildCertificationPackageQuery(frameworkPackage)
  if (packageKey) FrameworkPackage.findOne.mockReturnValue(query)
  else FrameworkPackage.findById.mockReturnValue(query)
  FrameworkPackage.findOne.mockReturnValue(buildCertificationPackageQuery(frameworkPackage))
  FrameworkPackage.hydrate = jest.fn().mockReturnValue(frameworkPackage)
  if (!mongoose.isValidObjectId(raw.runtimeVerdict?.auditId)) return
  RuntimeValidationAudit.findById.mockReturnValue(buildSessionQueryChain({
    _id: new mongoose.Types.ObjectId(raw.runtimeVerdict.auditId),
    packageId: String(raw._id), frameworkKey: raw.frameworkKey,
    status: raw.runtimeVerdict.status, result: raw.runtimeVerdict.result,
    mode: raw.runtimeVerdict.mode, createdAt: raw.runtimeVerdict.lastValidatedAt,
    packageResolved: true, isPackageLevelValidation: true, dependencyLockState: 'LOCKED',
    certificationBinding: raw.runtimeVerdict.certificationBinding,
    certificationDependencySnapshot: raw.dependencyLock,
    certificationDependencyLockObservation: {
      snapshotId: raw.dependencyLock.snapshotId,
      snapshotHash: raw.dependencyLock.snapshotHash,
      resolvedAt: new Date(raw.dependencyLock.resolvedAt).toISOString(),
    },
  }))
}

const buildDefaultRoleRows = () => ([
  {
    key: 'SUPER_ADMIN',
    scope: 'PLATFORM',
    permissions: [
      'PLATFORM_MANAGE',
      'SYSTEM_HEALTH_VIEW',
      'CUSTOMER_CREATE',
      'CUSTOMER_UPDATE',
      'CUSTOMER_VIEW',
      'ROLE_MANAGE',
      'AUDIT_VIEW_ALL',
    ],
    isActive: true,
  },
  {
    key: 'USER',
    scope: 'VMF',
    permissions: ['VMF_VIEW', 'DEAL_VIEW'],
    isActive: true,
  },
])

const buildDefaultSectionRuntimePathRows = () => ([
  {
    stableId: 'path-customer-problem',
    pathKey: 'framework_state.sections.customer_problem',
    status: 'ACTIVE',
    frameworkKeys: ['VMF'],
    scope: 'FRAMEWORK_STATE',
    category: 'SECTION',
    allowedOperations: ['READ', 'BIND'],
  },
])

let app
let request
let tokenService
let User
let Role
let FrameworkRegistry
let FrameworkPackage
let RuntimeAgent
let RuntimeSkill
let SkillRoleRegistry
let ValidationRegistry
let WorkflowPolicy
let UIContract
let RuntimePathRegistry
let RuntimeActivationSnapshot
let RuntimeDeployment
let RuntimeValidationAudit
let AuditLog
let mockRedisClient
let frameworkPackageController
let originalFrameworkPackageSave
let originalFrameworkPackagePopulate
let startSessionSpy
let supportAssetFindSpy, supportAssetInsertSpy

const mockFindOneSelect = (value) => {
  const select = jest.fn().mockResolvedValue(value)
  FrameworkPackage.findOne.mockReturnValue({ select })
  return select
}

const makeCheckpointResult = (overrides = {}) => ({
  schemaVersion: '1',
  id: FRAMEWORK_PACKAGE_ID,
  frameworkKey: 'VMF',
  packageKey: 'vmf-2-3-1',
  packageVersion: '2.3.1',
  mode: 'FULL',
  status: 'PASS',
  errors: [],
  warnings: [],
  issues: [],
  passedChecks: [],
  dependencyGraph: null,
  dependencyLockPreview: null,
  summary: { totalChecks: 1, passed: 1, warnings: 0, failed: 0, resolvedReferences: 0 },
  timestamp: '2026-05-07T13:42:00.000Z',
  runBy: SUPER_ADMIN_ID,
  ...overrides,
})

const certificationKeys = { RuntimePathRegistry: 'pathKey', ValidationRegistry: 'key', WorkflowPolicy: 'key',
  RuntimeAgent: 'key', RuntimeSkill: 'key', SkillRoleRegistry: 'roleKey', UIContract: 'uiContractKey' }
const buildCertificationDependencies = (pkg) => {
  const dependencies = Object.fromEntries(Object.entries(certificationKeys).map(([type, key], index) => [type, [{
    _id: (index + 10).toString(16).padStart(24, '0'), stableId: `cert-${type}`, [key]: `cert-${type}`,
    componentVersion: 1, status: 'ACTIVE', versionStatus: 'ACTIVE', isLocked: true,
  }]]))
  Object.assign(dependencies.RuntimePathRegistry[0], { pathKey: pkg.sections[0].runtimePath,
    frameworkKeys: ['VMF'], scope: 'FRAMEWORK_STATE', category: 'SECTION_CONTENT', allowedOperations: ['BIND'] })
  Object.assign(dependencies.UIContract[0], { uiContractKey: pkg.uiContractKey,
    sourcePackageVersion: pkg.version, compatibilityMode: 'STRICT', frameworkKeys: ['VMF'],
    sections: pkg.sections.map(({ sectionKey, runtimePath }) => ({ sectionKey, runtimePath })), actions: [], lifecycleStages: [] })
  return dependencies
}

const getAccessTokenForUser = async (user) => {
  const tokens = await tokenService.generateTokens(user)
  return tokens.accessToken
}

const makeFrameworkPackageDoc = (overrides = {}) => {
  const frameworkPackage = new FrameworkPackage({
    _id: FRAMEWORK_PACKAGE_ID,
    frameworkKey: 'VMF',
    frameworkName: 'Value Management Framework',
    version: '2.3.1',
    packageKey: 'vmf-2-3-1',
    packageName: 'VMF 2.3.1',
    packageScope: 'SYSTEM',
    packageType: 'STANDARD',
    description: 'Current VMF package',
    status: 'VALIDATED',
    isDefault: false,
    visibility: 'INTERNAL_ONLY',
    customerAccessMode: 'ALL_CUSTOMERS',
    assignedCustomerIds: [],
    sections: [
      {
        sectionKey: 'customer_problem',
        runtimePath: 'framework_state.sections.customer_problem',
        required: true,
        validationKeys: [],
        notes: '',
      },
    ],
    runtimeSettings: {
      enablePreviewMode: true,
      enableRuntimeValidation: true,
      requireValidationBeforePublish: true,
      allowManualValidationRun: true,
      allowPolicyRetry: true,
      retryPolicy: 'RETRY_ONCE',
      defaultTimeoutMs: 30000,
      maxPolicyExecutionsPerRun: 10,
    },
    validationConfig: undefined,
    workflowPolicyConfig: undefined,
    validationBindings: [],
    workflowBindings: [],
    uiContractKey: 'vmf-ui-contract-v1',
    stateModelKey: null,
    stateModelVersion: null,
    stateModelMode: 'INTERNAL',
    availableOutputKeys: ['board-summary'],
    defaultOutputStyles: ['executive-concise'],
    allowCustomerOutputDefinitions: false,
    artifactRetentionDays: 365,
    allowOutputRevisionHistory: true,
    compatibleWorkflowKeys: undefined,
    defaultAgentIds: undefined,
    requiredSkillIds: undefined,
    capabilities: {
      supportsPreviewMode: true,
      supportsFullReport: true,
      requiresValidationBeforePublish: true,
    },
    validationRules: undefined,
    createdBy: SUPER_ADMIN_ID,
    updatedBy: SUPER_ADMIN_ID,
    activatedAt: null,
    activatedBy: null,
    dependencyLock: {
      status: 'PASS',
      snapshotId: 'dep-lock-vmf-2-3-1',
      snapshotHash: 'sha256-dep-lock-vmf-2-3-1',
      resolvedAt: new Date('2026-05-07T13:42:00.000Z'),
      resolvedBy: SUPER_ADMIN_ID,
      packageKey: 'vmf-2-3-1',
      packageVersion: '2.3.1',
      references: [
        {
          collectionKey: 'RuntimePathRegistry',
          itemKey: 'framework_state.sections.customer_problem',
          itemId: 'runtime-path-customer-problem',
          status: 'ACTIVE',
        },
      ],
    },
    runtimeVerdict: {
      validationId: 'rvl-vmf-2-3-1',
      auditId: 'rvl-vmf-2-3-1',
      status: 'PASS',
      result: 'ALLOW',
      mode: 'STRICT',
      lastValidatedAt: new Date('2026-05-07T13:45:00.000Z'),
      auditPersisted: true,
      dependencyLockState: 'LOCKED',
      blockingIssues: 0,
      warnings: 0,
    },
    ...overrides,
  })

  frameworkPackage.save = jest.fn(async function save() {
    return this
  })
  frameworkPackage.populate = jest.fn(async function populate() {
    return this
  })

  if (overrides.certificationFixture === true && !Object.hasOwn(overrides, 'runtimeVerdict')
    && frameworkPackage.uiContractKey && frameworkPackage.dependencyLock && frameworkPackage.sections.length > 0) {
    const packageRaw = frameworkPackage.toObject({ minimize: false })
    packageRaw.uiContractBinding = { key: packageRaw.uiContractKey, version: packageRaw.version,
      status: 'ACTIVE', compatibilityMode: 'STRICT', resolvedAt: new Date('2026-05-07T13:42:00.000Z') }
    const dependencies = buildCertificationDependencies(packageRaw)
    packageRaw.dependencyLock.references = Object.entries(dependencies).flatMap(([collectionKey, rows]) => rows.map((row) => ({
      collectionKey, id: row.stableId, key: row[certificationKeys[collectionKey]], componentVersion: 1,
      status: 'ACTIVE', versionStatus: 'ACTIVE',
    })))
    packageRaw.dependencyLock.uiContractSnapshot = { uiContractKey: packageRaw.uiContractKey,
      stableId: dependencies.UIContract[0].stableId, componentVersion: 1, actionCount: 0,
      lifecycleStageCount: 0, sectionMapping: { mapped: ['customer_problem'] } }
    frameworkPackage.dependencyLock = packageRaw.dependencyLock
    frameworkPackage.uiContractBinding = packageRaw.uiContractBinding
    const castPackage = frameworkPackage.toObject({ minimize: false })
    const { snapshotId, snapshotHash, ...snapshotPayload } = castPackage.dependencyLock
    frameworkPackage.dependencyLock.snapshotHash = generateChecksum(JSON.parse(JSON.stringify(snapshotPayload)))
    const finalPackage = frameworkPackage.toObject({ minimize: false })
    const certificationBinding = buildRuntimeReleaseCertificationBinding({ frameworkPackage: finalPackage, dependencies })
    frameworkPackage.runtimeVerdict = { validationId: '000000000000000000000050', auditId: '000000000000000000000050',
      status: 'PASS', result: 'ALLOW', mode: 'STRICT', lastValidatedAt: new Date('2026-05-07T13:45:00.000Z'),
      auditPersisted: true, dependencyLockState: 'LOCKED', blockingIssues: 0, warnings: 0, certificationBinding }
  }

  return frameworkPackage
}

beforeAll(async () => {
  mockRedisClient = {
    set: jest.fn(),
    setex: jest.fn(),
    get: jest.fn(),
    del: jest.fn(),
  }

  await jest.unstable_mockModule('../config/redis.js', () => ({
    connectRedis: jest.fn(),
    getRedis: jest.fn(() => mockRedisClient),
    isRedisConnected: jest.fn(() => true),
    disconnectRedis: jest.fn(),
  }))

  const supertest = (await import('supertest')).default
  app = (await import('../app.js')).default
  tokenService = (await import('../services/tokenService.js')).default
  request = supertest(app)

  const models = await import('../models/index.js')
  User = models.User
  Role = models.Role
  FrameworkRegistry = models.FrameworkRegistry
  FrameworkPackage = models.FrameworkPackage
  RuntimeAgent = models.RuntimeAgent
  RuntimeSkill = models.RuntimeSkill
  SkillRoleRegistry = models.SkillRoleRegistry
  ValidationRegistry = models.ValidationRegistry
  WorkflowPolicy = models.WorkflowPolicy
  UIContract = models.UIContract
  RuntimePathRegistry = models.RuntimePathRegistry
  RuntimeActivationSnapshot = models.RuntimeActivationSnapshot
  RuntimeDeployment = models.RuntimeDeployment
  RuntimeValidationAudit = models.RuntimeValidationAudit
  AuditLog = models.AuditLog
  frameworkPackageController = await import('../controllers/frameworkPackage.controller.js')

  startSessionSpy = jest.spyOn(mongoose, 'startSession')
  supportAssetFindSpy = jest.spyOn(RuntimeSupportAsset, 'find')
  supportAssetInsertSpy = jest.spyOn(RuntimeSupportAsset, 'insertMany')
  originalFrameworkPackageSave = FrameworkPackage.prototype.save
  originalFrameworkPackagePopulate = FrameworkPackage.prototype.populate
})

afterAll(() => {
  FrameworkPackage.prototype.save = originalFrameworkPackageSave
  FrameworkPackage.prototype.populate = originalFrameworkPackagePopulate
  startSessionSpy?.mockRestore()
  supportAssetFindSpy?.mockRestore(); supportAssetInsertSpy?.mockRestore()
})

beforeEach(() => {
  User.findById = jest.fn().mockImplementation((userId) => {
    if (userId === SUPER_ADMIN_ID) {
      return buildUserQueryChain(makeFakeUser())
    }

    if (userId === NON_ADMIN_ID) {
      return buildUserQueryChain(makeFakeUser({
        _id: NON_ADMIN_ID,
        id: NON_ADMIN_ID,
        email: 'user@storylineos.com',
        memberships: [{ customerId: '607f1f77bcf86cd799439099', roles: ['USER'] }],
      }))
    }

    return buildUserQueryChain(null)
  })
  User.find = jest.fn().mockReturnValue(buildFrameworkRegistryLookupChain([makeFakeUser()]))

  FrameworkPackage.find = jest.fn()
  FrameworkPackage.countDocuments = jest.fn()
  FrameworkPackage.findOne = jest.fn()
  FrameworkPackage.findById = jest.fn()
  FrameworkPackage.updateOne = jest.fn().mockResolvedValue({ matchedCount: 1, modifiedCount: 1 })
  FrameworkRegistry.find = jest.fn()
  RuntimeAgent.find = jest.fn()
  RuntimeSkill.find = jest.fn()
  SkillRoleRegistry.find = jest.fn()
  ValidationRegistry.find = jest.fn()
  WorkflowPolicy.find = jest.fn()
  UIContract.findOne = jest.fn()
  RuntimePathRegistry.find = jest.fn()
  RuntimeActivationSnapshot.find = jest.fn()
  RuntimeActivationSnapshot.findOne = jest.fn()
  RuntimeActivationSnapshot.create = jest.fn()
  RuntimeActivationSnapshot.updateOne = jest.fn().mockResolvedValue({ matchedCount: 0, modifiedCount: 0 })
  RuntimeDeployment.find = jest.fn()
  RuntimeDeployment.findOne = jest.fn()
  RuntimeDeployment.create = jest.fn()
  RuntimeDeployment.updateOne = jest.fn().mockResolvedValue({ matchedCount: 0, modifiedCount: 0 })
  RuntimeAgent.updateMany = jest.fn().mockResolvedValue({ matchedCount: 0, modifiedCount: 0 })
  RuntimeSkill.updateMany = jest.fn().mockResolvedValue({ matchedCount: 0, modifiedCount: 0 })
  SkillRoleRegistry.updateMany = jest.fn().mockResolvedValue({ matchedCount: 0, modifiedCount: 0 })
  ValidationRegistry.updateMany = jest.fn().mockResolvedValue({ matchedCount: 0, modifiedCount: 0 })
  WorkflowPolicy.updateMany = jest.fn().mockResolvedValue({ matchedCount: 0, modifiedCount: 0 })
  UIContract.updateMany = jest.fn().mockResolvedValue({ matchedCount: 0, modifiedCount: 0 })
  RuntimePathRegistry.updateMany = jest.fn().mockResolvedValue({ matchedCount: 0, modifiedCount: 0 })
  RuntimeActivationSnapshot.find.mockReturnValue(buildFrameworkPackageQueryChain([]))
  RuntimeActivationSnapshot.findOne.mockReturnValue({
    lean: jest.fn().mockResolvedValue(null),
  })
  RuntimeActivationSnapshot.create.mockImplementation(async (rows) =>
    rows.map((row, index) => ({
      _id: `707f1f77bcf86cd7994390${index}1`,
      ...row,
    })))
  RuntimeDeployment.find.mockReturnValue(buildFrameworkPackageQueryChain([]))
  RuntimeDeployment.findOne.mockReturnValue(buildSessionQueryChain(null))
  RuntimeDeployment.create.mockImplementation(async (rows) =>
    rows.map((row, index) => ({
      _id: `707f1f77bcf86cd7994391${index}1`,
      ...row,
    })))
  Role.find = jest.fn().mockReturnValue(buildRoleQueryChain(buildDefaultRoleRows()))
  FrameworkPackage.prototype.save = jest.fn(async function save() {
    return this
  })
  FrameworkPackage.prototype.populate = jest.fn(async function populate() {
    return this
  })
  FrameworkPackage.countDocuments.mockResolvedValue(0)
  FrameworkPackage.find.mockReturnValue(buildFrameworkPackageQueryChain([]))
  FrameworkPackage.findOne.mockReturnValue({
    select: jest.fn().mockResolvedValue(null),
  })
  FrameworkRegistry.find.mockReturnValue(buildFrameworkRegistryLookupChain([
    {
      frameworkKey: 'VMF',
      name: 'Value Management Framework',
      supportedWorkflowKeys: ['vmf-baseline', 'vmf-publish'],
      status: 'ACTIVE',
    },
    {
      frameworkKey: 'RLD',
      name: 'Revenue Lifecycle Design',
      supportedWorkflowKeys: ['rld-baseline', 'rld-publish'],
      status: 'ACTIVE',
    },
  ]))
  ValidationRegistry.find.mockReturnValue(buildFrameworkRegistryLookupChain([]))
  WorkflowPolicy.find.mockReturnValue(buildFrameworkRegistryLookupChain([]))
  RuntimePathRegistry.find.mockReturnValue(buildFrameworkRegistryLookupChain(buildDefaultSectionRuntimePathRows()))
  RuntimeAgent.find.mockReturnValue(buildFrameworkRegistryLookupChain([]))
  RuntimeSkill.find.mockReturnValue(buildFrameworkRegistryLookupChain([]))
  SkillRoleRegistry.find.mockReturnValue(buildFrameworkRegistryLookupChain([]))
  UIContract.findOne.mockReturnValue({
    select: jest.fn().mockReturnValue({
      lean: jest.fn().mockResolvedValue(null),
    }),
  })
  const certificationPackage = makeFrameworkPackageDoc({ certificationFixture: true })
  const certificationDependencies = buildCertificationDependencies(certificationPackage.toObject({ minimize: false }))
  const certificationModels = { RuntimePathRegistry, ValidationRegistry, WorkflowPolicy,
    RuntimeAgent, RuntimeSkill, SkillRoleRegistry, UIContract }
  for (const [type, rows] of Object.entries(certificationDependencies)) {
    certificationModels[type].findOne = jest.fn().mockReturnValue(buildSessionQueryChain(rows[0]))
  }
  RuntimeValidationAudit.findById = jest.fn().mockReturnValue(buildSessionQueryChain({
    _id: new mongoose.Types.ObjectId('000000000000000000000050'),
    packageId: FRAMEWORK_PACKAGE_ID, frameworkKey: 'VMF', status: 'PASS', result: 'ALLOW', mode: 'STRICT',
    createdAt: new Date('2026-05-07T13:45:00.000Z'), packageResolved: true,
    isPackageLevelValidation: true, dependencyLockState: 'LOCKED',
    certificationBinding: certificationPackage.runtimeVerdict.certificationBinding.toObject(),
    certificationDependencySnapshot: certificationPackage.dependencyLock.toObject(),
    certificationDependencyLockObservation: {
      snapshotId: certificationPackage.dependencyLock.snapshotId,
      snapshotHash: certificationPackage.dependencyLock.snapshotHash,
      resolvedAt: certificationPackage.dependencyLock.resolvedAt.toISOString(),
    },
  }))

  AuditLog.createLog = jest.fn(async entry => entry.action === 'FRAMEWORK_PACKAGE_CLONED'
    ? { _id: new mongoose.Types.ObjectId() } : {})
  AuditLog.find = jest.fn().mockReturnValue(buildFrameworkPackageQueryChain([]))
  AuditLog.countDocuments = jest.fn().mockResolvedValue(0)
  startSessionSpy.mockResolvedValue(buildSession())
  supportAssetFindSpy.mockReturnValue(buildSessionQueryChain([]))
  supportAssetInsertSpy.mockResolvedValue([])
  mockRedisClient.set.mockResolvedValue('OK')
  mockRedisClient.setex.mockResolvedValue('OK')
  mockRedisClient.get.mockResolvedValue('1')
  mockRedisClient.del.mockResolvedValue(1)
})

describe('Framework Package Routes', () => {
  const unresolvedPolicy = () => ({ contractVersion: 'framework-package-discovery-policy-v1', policyKey: 'policy-test', policyVersion: '1.0.0', sectionMapping: { mode: 'proposal', algorithm: 'proposal', requireMappingReceipt: true, rules: [] } })

  test('AM02 preview provisioning is mounted but disabled before package reads or audit writes', async () => {
    const token = await getAccessTokenForUser(makeFakeUser())
    const res = await request
      .post(`/api/v1/super-admin/runtime-control/framework-packages/${FRAMEWORK_PACKAGE_ID}/am02-preview-runtime`)
      .set('Authorization', `Bearer ${token}`)
      .send({})

    expect(res.status).toBe(409)
    expect(res.body.error.details.reason).toBe('AM02_PREVIEW_PROVISIONING_DISABLED')
    expect(FrameworkPackage.findById).not.toHaveBeenCalled()
    expect(AuditLog.createLog).not.toHaveBeenCalled()
  })

  test.each([
    { body: { workspaceId: 'replacement' } },
    { body: { runProvider: true, approved: true } },
    { body: [] },
    { body: 'unsupported plain text override' },
    { body: {}, query: { tenantId: 'replacement' } },
  ])('AM02 preview provisioning rejects overrides before reading the package: %j', async value => {
    const token = await getAccessTokenForUser(makeFakeUser())
    const res = await request.post(`/api/v1/super-admin/runtime-control/framework-packages/${FRAMEWORK_PACKAGE_ID}/am02-preview-runtime`)
      .query(value.query || {}).set('Authorization', `Bearer ${token}`).send(value.body)
    expect(res.status).toBe(422)
    expect(res.body.error.code).toBe('VALIDATION_FAILED')
    expect(FrameworkPackage.findById).not.toHaveBeenCalled()
    expect(FrameworkPackage.findOne).not.toHaveBeenCalled()
    expect(AuditLog.createLog).not.toHaveBeenCalled()
  })

  test('AM02 preview provisioning refuses unauthenticated and customer requests before package reads', async () => {
    const url = `/api/v1/super-admin/runtime-control/framework-packages/${FRAMEWORK_PACKAGE_ID}/am02-preview-runtime`
    expect((await request.post(url).send({})).status).toBe(401)
    const token = await getAccessTokenForUser(makeFakeUser({ _id: NON_ADMIN_ID, id: NON_ADMIN_ID, role: 'USER' }))
    expect((await request.post(url).set('Authorization', `Bearer ${token}`).send({})).status).toBe(403)
    expect(FrameworkPackage.findById).not.toHaveBeenCalled()
    expect(FrameworkPackage.findOne).not.toHaveBeenCalled()
    expect(AuditLog.createLog).not.toHaveBeenCalled()
  })

  test.each(['checkpoint', 'validate'])('%s exposes unresolved policy without promoting the draft', async (action) => {
    const token = await getAccessTokenForUser(makeFakeUser())
    const doc = makeFrameworkPackageDoc({ status: 'DRAFT', discoveryPolicy: unresolvedPolicy() })
    FrameworkPackage.findById.mockResolvedValue(doc)
    const res = await request.post(`/api/v1/super-admin/runtime-control/framework-packages/${FRAMEWORK_PACKAGE_ID}/${action}`)
      .set('Authorization', `Bearer ${token}`).send(action === 'checkpoint' ? { mode: 'FULL', persist: false } : {})
    expect(res.status).toBe(action === 'checkpoint' ? 200 : 422)
    const checkpoint = action === 'checkpoint' ? res.body.data : res.body.error.checkpoint
    expect(checkpoint.status).toBe('FAIL')
    expect(checkpoint.errors).toEqual(expect.arrayContaining([expect.objectContaining({ path: 'discoveryPolicy' })]))
    expect(doc.status).toBe('DRAFT')
    if (action === 'checkpoint') expect(doc.save).not.toHaveBeenCalled()
    expect(AuditLog.createLog).not.toHaveBeenCalledWith(expect.objectContaining({ action: 'FRAMEWORK_PACKAGE_VALIDATED' }))
  })

  test('activation rechecks unresolved policy despite previously certified evidence', async () => {
    const token = await getAccessTokenForUser(makeFakeUser())
    const doc = makeFrameworkPackageDoc({ certificationFixture: true, status: 'VALIDATED', discoveryPolicy: unresolvedPolicy() })
    const previousHydrate = FrameworkPackage.hydrate
    installCertifiedPackageLookups(doc)
    let res
    try {
      res = await request.post(`/api/v1/super-admin/runtime-control/framework-packages/${FRAMEWORK_PACKAGE_ID}/activate`)
        .set('Authorization', `Bearer ${token}`).send({})
    } finally {
      FrameworkPackage.hydrate = previousHydrate
    }
    expect(res.status).toBe(422)
    expect(res.body.error.checkpoint.status).toBe('FAIL')
    expect(res.body.error.checkpoint.errors).toEqual(expect.arrayContaining([expect.objectContaining({ path: 'discoveryPolicy' })]))
    expect(doc.status).toBe('VALIDATED')
    expect(AuditLog.createLog).not.toHaveBeenCalledWith(expect.objectContaining({ action: 'FRAMEWORK_PACKAGE_ACTIVATED' }))
  })

  test.each(['VALIDATED', 'ACTIVE', 'DEPRECATED'])('policy changes cannot bypass persisted %s lifecycle through status demotion', async (status) => {
    const token = await getAccessTokenForUser(makeFakeUser())
    const doc = makeFrameworkPackageDoc({ status })
    FrameworkPackage.findById.mockResolvedValue(doc)
    const res = await request.patch(`/api/v1/super-admin/runtime-control/framework-packages/${FRAMEWORK_PACKAGE_ID}`)
      .set('Authorization', `Bearer ${token}`).send({ status: 'DRAFT', discoveryPolicy: unresolvedPolicy() })
    expect(res.status).toBe(409)
    expect(res.body.error.details.reason).toBe('DISCOVERY_POLICY_STRUCTURE_LOCKED')
    expect(doc.save).not.toHaveBeenCalled()
  })

  test('safe metadata rejects Discovery Policy before mutation', async () => {
    const token = await getAccessTokenForUser(makeFakeUser())
    const doc = makeFrameworkPackageDoc({ status: 'ACTIVE' })
    FrameworkPackage.findById.mockResolvedValue(doc)
    const res = await request.patch(`/api/v1/super-admin/runtime-control/framework-packages/${FRAMEWORK_PACKAGE_ID}/safe-metadata`)
      .set('Authorization', `Bearer ${token}`).send({ discoveryPolicy: unresolvedPolicy() })
    expect(res.status).toBe(422)
    expect(doc.save).not.toHaveBeenCalled()
  })

  test('draft create stores unresolved policy without authored governance proof', async () => {
    const token = await getAccessTokenForUser(makeFakeUser())
    mockFindOneSelect(null)
    const res = await request.post('/api/v1/super-admin/runtime-control/framework-packages')
      .set('Authorization', `Bearer ${token}`).send({ frameworkKey: 'VMF', frameworkName: 'VMF', version: '2.4.1', packageKey: 'vmf-2-4-1', discoveryPolicy: unresolvedPolicy() })
    expect(res.status).toBe(201)
    expect(res.body.data.discoveryPolicy).toEqual(unresolvedPolicy())
    expect(res.body.data.discoveryPolicySummary.status).toBe('UNRESOLVED')
    const createdAudit = AuditLog.createLog.mock.calls.map(([entry]) => entry).find((entry) => entry.action === 'FRAMEWORK_PACKAGE_CREATED')
    expect(createdAudit.diff.discoveryPolicy).toEqual(unresolvedPolicy())
    expect(createdAudit.diff).not.toHaveProperty('discoveryPolicySummary')
  })


  test('accepts a v2 draft and prevents validation before its installed catalogue is verified', async () => {
    const token = await getAccessTokenForUser(makeFakeUser())
    const policy = makePostLockDiscoveryPolicyV2Fixture()
    const version = '2.4.1'
    const packageKey = 'vmf-2-4-1'
    policy.postLockDiscoveryPolicy.effectiveScope.frameworkKeys = ['VMF']
    policy.postLockDiscoveryPolicy.effectiveScope.packageKeys = [packageKey]
    policy.postLockDiscoveryPolicy.effectiveScope.packageVersions = [version]
    mockFindOneSelect(null)
    const created = await request.post('/api/v1/super-admin/runtime-control/framework-packages')
      .set('Authorization', `Bearer ${token}`).send({ frameworkKey: 'VMF', frameworkName: 'VMF', version, packageKey, discoveryPolicy: policy })
    expect(created.status).toBe(201)
    expect(created.body.data.discoveryPolicy).toEqual(policy)
    expect(created.body.data.discoveryPolicySummary.status).toBe('UNRESOLVED')

    const doc = makeFrameworkPackageDoc({ status: 'DRAFT', discoveryPolicy: policy })
    FrameworkPackage.findById.mockResolvedValue(doc)
    const refused = await request.patch(`/api/v1/super-admin/runtime-control/framework-packages/${FRAMEWORK_PACKAGE_ID}`)
      .set('Authorization', `Bearer ${token}`).send({ status: 'VALIDATED' })
    expect(refused.status).toBe(422)
    expect(refused.body.error.details['discoveryPolicy.postLockDiscoveryPolicy.references.0'])
      .toMatch(/installed governing catalogue/)
    expect(doc.save).not.toHaveBeenCalled()
  })

  test('authoring rejects a v2 policy one byte over its readiness budget', async () => {
    const token = await getAccessTokenForUser(makeFakeUser())
    const discoveryPolicy = fillPostLockPolicyReadinessBudget(makePostLockDiscoveryPolicyV2Fixture(), 1)
    const result = await request.post('/api/v1/super-admin/runtime-control/framework-packages')
      .set('Authorization', 'Bearer ' + token)
      .send({ frameworkKey: 'VMF', frameworkName: 'VMF', version: '2.4.1', packageKey: 'vmf-2-4-1', discoveryPolicy })

    expect(result.status).toBe(422)
    expect(result.body.error.details['discoveryPolicy.postLockDiscoveryPolicy']).toMatch(/16 KiB/)
  })

  test.each(['response', 'package read'])('activation rejects an oversized %s without a successful activation or audit', async limit => {
    const token = await getAccessTokenForUser(makeFakeUser())
    const { default: Activation } = await import('../models/KnowledgePackActivation.js')
    const { default: Version } = await import('../models/KnowledgePackVersion.js')
    const { buildCanonicalJson } = await import('../services/governanceAudit/checksumService.js')
    const { inspectPostLockDiscoveryPolicy } = await import('../services/postLockDiscoveryPolicyContract.js')
    const discoveryPolicy = makePostLockDiscoveryPolicyV2Fixture()
    const frameworkPackage = makeFrameworkPackageDoc({
      certificationFixture: true, _id: FRAMEWORK_PACKAGE_ID, status: 'VALIDATED',
    })
    const { frameworkKey, packageKey, version } = frameworkPackage
    const rules = discoveryPolicy.postLockDiscoveryPolicy
    Object.assign(rules.effectiveScope, { frameworkKeys: [frameworkKey], packageKeys: [packageKey], packageVersions: [version] })
    if (limit === 'response') fillPostLockPolicyReadinessBudget(discoveryPolicy, 1)
    else {
      rules.references.push(...Array.from({ length: 25 }, (_, index) => ({
        mappingKey: String(index), ownerRuntime: 'r', resultType: 'r', resultContractVersion: '1',
        sourceRef: '\u0000'.repeat(2000), sourceVersion: '1', implementationRef: 'r', implementationVersion: '1',
      })))
      expect(inspectPostLockDiscoveryPolicy(discoveryPolicy).issues).toEqual([])
    }
    const content = buildCanonicalJson(discoveryPolicy)
    discoveryPolicy.cataloguePin = {
      activationId: 'test-activation', versionId: 'test-version',
      contentHash: 'sha256:' + createHash('sha256').update(content).digest('hex'),
    }
    frameworkPackage.discoveryPolicy = discoveryPolicy
    const activationLookup = jest.spyOn(Activation, 'findOne')
      .mockImplementation(() => buildSessionQueryChain({ packType: 'VALIDATION_EVIDENCE', packKey: 'test-only' }))
    const versionLookup = jest.spyOn(Version, 'findOne').mockImplementation(() => buildSessionQueryChain({ content }))
    const previousHydrate = FrameworkPackage.hydrate
    try {
      installCertifiedPackageLookups(frameworkPackage)
      FrameworkPackage.find.mockReturnValue({ session: jest.fn().mockResolvedValue([]) })
      UIContract.findOne.mockReturnValue(buildCertifiedUIContractQuery(frameworkPackage))

      const result = await request.post('/api/v1/super-admin/runtime-control/framework-packages/' + FRAMEWORK_PACKAGE_ID + '/activate')
        .set('Authorization', 'Bearer ' + token)
      expect(result.status).toBe(422)
      expect(JSON.stringify(result.body.error.checkpoint)).toContain(limit === 'response' ? '16 KiB' : '512 KiB')
      expect(activationLookup).not.toHaveBeenCalled()
      expect(versionLookup).not.toHaveBeenCalled()
      expect(frameworkPackage.status).toBe('VALIDATED')
      expect(frameworkPackage.save).not.toHaveBeenCalled()
      expect(RuntimeActivationSnapshot.create).not.toHaveBeenCalled()
      expect(AuditLog.createLog.mock.calls.map(([entry]) => entry.action)).not.toContain('FRAMEWORK_PACKAGE_ACTIVATED')
    } finally {
      activationLookup.mockRestore()
      versionLookup.mockRestore()
      FrameworkPackage.hydrate = previousHydrate
    }
  })

  test('status validation checks persisted policy omitted from PATCH', async () => {
    const token = await getAccessTokenForUser(makeFakeUser())
    const doc = makeFrameworkPackageDoc({ status: 'DRAFT', discoveryPolicy: unresolvedPolicy() })
    FrameworkPackage.findById.mockResolvedValue(doc)
    const res = await request.patch(`/api/v1/super-admin/runtime-control/framework-packages/${FRAMEWORK_PACKAGE_ID}`)
      .set('Authorization', `Bearer ${token}`).send({ status: 'VALIDATED' })
    expect(res.status).toBe(422)
    expect(res.body.error.details).toHaveProperty(['discoveryPolicy.sectionMapping'])
    expect(doc.save).not.toHaveBeenCalled()
  })

  test('integrity reports missing mapping with its exact group', async () => {
    const token = await getAccessTokenForUser(makeFakeUser())
    FrameworkPackage.findById.mockResolvedValue(makeFrameworkPackageDoc({ status: 'DRAFT', discoveryPolicy: unresolvedPolicy() }))
    const res = await request.get(`/api/v1/super-admin/runtime-control/framework-packages/${FRAMEWORK_PACKAGE_ID}/integrity`)
      .set('Authorization', `Bearer ${token}`)
    expect(res.status).toBe(200)
    expect(res.body.data.checks.find((row) => row.key === 'discoveryPolicy.contract')).toMatchObject({ severity: 'FAIL', field: 'discoveryPolicy' })
  })
  test.each(['get', 'post'])('display binding %s requires authentication', async (method) => {
    const res = await request[method]('/api/v1/super-admin/runtime-control/framework-packages/website/ui-contract-display-binding')
    expect(res.status).toBe(401)
    expect(FrameworkPackage.findOne).not.toHaveBeenCalled()
  })
  test.each(['get', 'post'])('display binding %s requires SUPER_ADMIN', async (method) => {
    const token = await getAccessTokenForUser(makeFakeUser({ _id: NON_ADMIN_ID, id: NON_ADMIN_ID,
      memberships: [{ customerId: '607f1f77bcf86cd799439099', roles: ['USER'] }] }))
    const res = await request[method]('/api/v1/super-admin/runtime-control/framework-packages/website/ui-contract-display-binding')
      .set('Authorization', `Bearer ${token}`)
    expect(res.status).toBe(403)
    expect(FrameworkPackage.findOne).not.toHaveBeenCalled()
  })
  test.each([{}, { uiContractKey: 'new' }, { uiContractKey: 'new', expectedUiContractKey: 'old', checkpointHash: 'bad' },
    { uiContractKey: 'new', expectedUiContractKey: 'old', checkpointHash: 'a'.repeat(64), persist: true }])('display binding rejects invalid payload before persistence %j', async (body) => {
    const token = await getAccessTokenForUser(makeFakeUser())
    const res = await request.post('/api/v1/super-admin/runtime-control/framework-packages/website/ui-contract-display-binding')
      .set('Authorization', `Bearer ${token}`).send(body)
    expect(res.status).toBe(422)
    expect(FrameworkPackage.findOne).not.toHaveBeenCalled()
    expect(FrameworkPackage.prototype.save).not.toHaveBeenCalled()
    expect(AuditLog.createLog).not.toHaveBeenCalled()
  })
  test('display checkpoint requires authentication', async () => {
    const res = await request.post('/api/v1/super-admin/runtime-control/framework-packages/website/ui-contract-display-checkpoint').send({ uiContractKey: 'new' })
    expect(res.status).toBe(401)
    expect(FrameworkPackage.findOne).not.toHaveBeenCalled()
  })
  test('display checkpoint requires SUPER_ADMIN', async () => {
    const token = await getAccessTokenForUser(makeFakeUser({ _id: NON_ADMIN_ID, id: NON_ADMIN_ID,
      memberships: [{ customerId: '607f1f77bcf86cd799439099', roles: ['USER'] }] }))
    const res = await request.post('/api/v1/super-admin/runtime-control/framework-packages/website/ui-contract-display-checkpoint')
      .set('Authorization', `Bearer ${token}`).send({ uiContractKey: 'new' })
    expect(res.status).toBe(403)
    expect(FrameworkPackage.findOne).not.toHaveBeenCalled()
  })
  test.each([{}, { uiContractKey: '' }, { uiContractKey: 'bad/key' }, { uiContractKey: 'new', persist: true },
    { uiContractKey: 'new', mode: 'FULL' }, { uiContractKey: 'new', sections: [] }])('display checkpoint rejects strict invalid body %j', async (body) => {
    const token = await getAccessTokenForUser(makeFakeUser())
    const res = await request.post('/api/v1/super-admin/runtime-control/framework-packages/website/ui-contract-display-checkpoint')
      .set('Authorization', `Bearer ${token}`).send(body)
    expect(res.status).toBe(422)
    expect(FrameworkPackage.findOne).not.toHaveBeenCalled()
    expect(FrameworkPackage.prototype.save).not.toHaveBeenCalled()
    expect(AuditLog.createLog).not.toHaveBeenCalled()
  })
  test('display checkpoint returns read-only failure result for missing contracts', async () => {
    const token = await getAccessTokenForUser(makeFakeUser())
    FrameworkPackage.findOne.mockReturnValue({ lean: async () => ({ packageKey: 'website', status: 'ACTIVE', isLocked: true, uiContractKey: 'old' }) })
    UIContract.findOne.mockReturnValue({ lean: async () => null })
    const res = await request.post('/api/v1/super-admin/runtime-control/framework-packages/website/ui-contract-display-checkpoint')
      .set('Authorization', `Bearer ${token}`).send({ uiContractKey: 'new' })
    expect(res.status).toBe(200)
    expect(res.body).toMatchObject({ compatible: false, persisted: false, status: 'FAIL' })
    expect(FrameworkPackage.prototype.save).not.toHaveBeenCalled()
    expect(FrameworkPackage.updateOne).not.toHaveBeenCalled()
    expect(UIContract.updateMany).not.toHaveBeenCalled()
    expect(AuditLog.createLog).not.toHaveBeenCalled()
  })
  test('GET /api/v1/super-admin/runtime-control/framework-packages returns 401 without auth token', async () => {
    const res = await request.get('/api/v1/super-admin/runtime-control/framework-packages')
    expect(res.status).toBe(401)
    expect(res.body.error.code).toBe('UNAUTHENTICATED')
  })

  test('GET /api/v1/super-admin/runtime-control/framework-packages returns 403 for non-SUPER_ADMIN', async () => {
    const token = await getAccessTokenForUser(
      makeFakeUser({
        _id: NON_ADMIN_ID,
        id: NON_ADMIN_ID,
        email: 'user@storylineos.com',
        memberships: [{ customerId: '607f1f77bcf86cd799439099', roles: ['USER'] }],
      }),
    )

    const res = await request
      .get('/api/v1/super-admin/runtime-control/framework-packages')
      .set('Authorization', `Bearer ${token}`)

    expect(res.status).toBe(403)
    expect(res.body.error.code).toBe('FORBIDDEN')
  })

test('POST /api/v1/super-admin/runtime-control/framework-packages returns 422 for invalid payload', async () => {
    const token = await getAccessTokenForUser(makeFakeUser())

    const res = await request
      .post('/api/v1/super-admin/runtime-control/framework-packages')
      .set('Authorization', `Bearer ${token}`)
      .send({
        frameworkKey: 'vmf',
        frameworkName: '',
        version: '2.3',
      })

    expect(res.status).toBe(422)
    expect(res.body.error.code).toBe('VALIDATION_FAILED')
    expect(res.body.error.details).toHaveProperty('frameworkName')
    expect(res.body.error.details).toHaveProperty('version')
  })

  test('POST /api/v1/super-admin/runtime-control/framework-packages rejects unknown framework keys', async () => {
    const token = await getAccessTokenForUser(makeFakeUser())

    const res = await request
      .post('/api/v1/super-admin/runtime-control/framework-packages')
      .set('Authorization', `Bearer ${token}`)
      .send({
        frameworkKey: 'QMF',
        frameworkName: 'Quality Messaging Framework',
        version: '2.3.1',
      })

    expect(res.status).toBe(422)
    expect(res.body.error.code).toBe('VALIDATION_FAILED')
    expect(res.body.error.details.frameworkKey).toBe('Unknown framework key "QMF".')
  })

  test('POST /api/v1/super-admin/runtime-control/framework-packages creates a framework package', async () => {
    const token = await getAccessTokenForUser(makeFakeUser())
    mockFindOneSelect(null)
    UIContract.findOne.mockReturnValue({
      select: jest.fn().mockReturnValue({
        lean: jest.fn().mockResolvedValue({
          uiContractKey: 'vmf-ui-contract-v1',
          status: 'ACTIVE',
          versionStatus: 'ACTIVE',
          frameworkKeys: ['VMF'],
          sections: [{ sectionKey: 'customer_problem', runtimePath: 'framework_state.sections.customer_problem' }],
        }),
      }),
    })

    const res = await request
      .post('/api/v1/super-admin/runtime-control/framework-packages')
      .set('Authorization', `Bearer ${token}`)
      .send({
        frameworkKey: 'VMF',
        frameworkName: 'Value Management Framework',
        version: '2.3.1',
        packageKey: 'vmf-2-3-1',
        packageName: 'VMF 2.3.1',
        packageScope: 'SYSTEM',
        packageType: 'STANDARD',
        derivedFromPackageId: 'pkg-source-230',
        description: 'Current VMF package',
        status: 'VALIDATED',
        visibility: 'CUSTOMER_VISIBLE',
        customerAccessMode: 'ALL_CUSTOMERS',
        assignedCustomerIds: [],
        uiContractKey: 'vmf-ui-contract-v1',
        sections: [
          {
            sectionKey: 'customer_problem',
            runtimePath: 'framework_state.sections.customer_problem',
            required: true,
            validationKeys: [],
            notes: '',
          },
        ],
        runtimeSettings: {
          enablePreviewMode: true,
          enableRuntimeValidation: true,
          requireValidationBeforePublish: true,
          allowManualValidationRun: true,
          allowPolicyRetry: true,
          retryPolicy: 'RETRY_ONCE',
          defaultTimeoutMs: 30000,
          maxPolicyExecutionsPerRun: 10,
        },
        availableOutputKeys: ['board-summary'],
        defaultOutputStyles: ['executive-concise'],
        allowCustomerOutputDefinitions: false,
        artifactRetentionDays: 365,
        allowOutputRevisionHistory: true,
        capabilities: {
          supportsPreviewMode: true,
          supportsFullReport: true,
          requiresValidationBeforePublish: true,
        },
      })

    expect(res.status).toBe(201)
    expect(res.body.data.frameworkKey).toBe('VMF')
    expect(res.body.data.version).toBe('2.3.1')
    expect(res.body.data.packageKey).toBe('vmf-2-3-1')
    expect(res.body.data.derivedFromPackageId).toBe('pkg-source-230')
    expect(res.body.data.sections[0].sectionKey).toBe('customer_problem')
    expect(res.body.data.sections[0].runtimePath).toBe('framework_state.sections.customer_problem')
    expect(res.body.data.stateModelKey).toBeNull()
    expect(res.body.data.stateModelVersion).toBeNull()
    expect(res.body.data.stateModelMode).toBe('INTERNAL')
    expect(res.body.data.uiContractKey).toBe('vmf-ui-contract-v1')
    expect(res.body.data.isLocked).toBe(true)
    expect(res.body.data.versionStatus).toBe('ACTIVE')
    expect(res.body.data.dependencyLock).toEqual(expect.objectContaining({
      status: 'PASS',
      packageKey: 'vmf-2-3-1',
      packageVersion: '2.3.1',
      references: expect.arrayContaining([
        expect.objectContaining({
          collectionKey: 'RuntimePathRegistry',
          key: 'framework_state.sections.customer_problem',
        }),
        expect.objectContaining({
          collectionKey: 'UIContract',
          key: 'vmf-ui-contract-v1',
        }),
      ]),
    }))
    expect(res.body.data.validationConfig).toBeUndefined()
    expect(res.body.data.workflowPolicyConfig).toBeUndefined()
    expect(res.body.data.compatibleWorkflowKeys).toBeUndefined()
    expect(res.body.data.defaultAgentIds).toBeUndefined()
    expect(res.body.data.requiredSkillIds).toBeUndefined()
    expect(res.body.data.validationRules).toBeUndefined()
    expect(res.body.data.availableOutputKeys).toContain('board-summary')
    expect(res.body.data.updatedBy.id).toBe(SUPER_ADMIN_ID)
    expect(FrameworkPackage.prototype.save).toHaveBeenCalled()
    expect(AuditLog.createLog).toHaveBeenCalledWith(expect.objectContaining({
      action: 'FRAMEWORK_PACKAGE_CREATED',
      resourceType: 'FrameworkPackage',
      scope: { frameworkKey: 'VMF' },
      summary: 'Super Admin created framework package VMF 2.3.1',
      diff: expect.objectContaining({
        derivedFromPackageId: 'pkg-source-230',
      }),
    }))
    const createdAudit = AuditLog.createLog.mock.calls.map(([entry]) => entry).find((entry) => entry.action === 'FRAMEWORK_PACKAGE_CREATED')
    expect(createdAudit.diff).not.toHaveProperty('discoveryPolicy')
    expect(AuditLog.createLog).toHaveBeenCalledWith(expect.objectContaining({
      action: 'FRAMEWORK_PACKAGE_VALIDATED',
      resourceType: 'FrameworkPackage',
      scope: { frameworkKey: 'VMF' },
      summary: 'Super Admin validated framework package VMF 2.3.1',
      diff: expect.objectContaining({
        status: {
          from: null,
          to: 'VALIDATED',
        },
      }),
    }))
    expect(RuntimePathRegistry.updateMany).toHaveBeenCalledWith(
      { stableId: { $in: ['path-customer-problem'] } },
      {
        $addToSet: { lockedByPackageKeys: 'vmf-2-3-1' },
      },
      expect.any(Object),
    )
    expect(RuntimePathRegistry.updateMany).toHaveBeenCalledWith(
      {
        stableId: { $in: ['path-customer-problem'] },
        $or: [
          { isLocked: { $exists: false } },
          { isLocked: { $ne: true } },
        ],
      },
      expect.objectContaining({
        $set: expect.objectContaining({
          isLocked: true,
          versionStatus: 'ACTIVE',
        }),
      }),
      expect.any(Object),
    )
  })

  test('POST /api/v1/super-admin/runtime-control/framework-packages validates selected customer access', async () => {
    const token = await getAccessTokenForUser(makeFakeUser())

    const res = await request
      .post('/api/v1/super-admin/runtime-control/framework-packages')
      .set('Authorization', `Bearer ${token}`)
      .send({
        frameworkKey: 'VMF',
        frameworkName: 'Value Management Framework',
        version: '2.4.1',
        visibility: 'CUSTOMER_VISIBLE',
        customerAccessMode: 'SELECTED_CUSTOMERS',
        assignedCustomerIds: [],
      })

    expect(res.status).toBe(422)
    expect(res.body.error.details).toHaveProperty('assignedCustomerIds')
  })

  test('POST /api/v1/super-admin/runtime-control/framework-packages rejects internal-only selected customer access mode', async () => {
    const token = await getAccessTokenForUser(makeFakeUser())

    const res = await request
      .post('/api/v1/super-admin/runtime-control/framework-packages')
      .set('Authorization', `Bearer ${token}`)
      .send({
        frameworkKey: 'VMF',
        frameworkName: 'Value Management Framework',
        version: '2.4.3',
        visibility: 'INTERNAL_ONLY',
        customerAccessMode: 'SELECTED_CUSTOMERS',
      })

    expect(res.status).toBe(422)
    expect(res.body.error.details.customerAccessMode).toBe(
      'Internal-only packages must use all-customers access mode.',
    )
  })

  test('POST /api/v1/super-admin/runtime-control/framework-packages rejects deprecated legacy runtime contract fields', async () => {
    const token = await getAccessTokenForUser(makeFakeUser())

    const res = await request
      .post('/api/v1/super-admin/runtime-control/framework-packages')
      .set('Authorization', `Bearer ${token}`)
      .send({
        frameworkKey: 'VMF',
        frameworkName: 'Value Management Framework',
        version: '2.4.4',
        validationConfig: [{ validationKey: 'required-sections-check' }],
        workflowPolicyConfig: [{ policyKey: 'vmf-publish' }],
        compatibleWorkflowKeys: ['vmf-baseline'],
        defaultAgentIds: ['agent-validator'],
        requiredSkillIds: ['skill-snapshot'],
        validationRules: {
          requiredSections: ['customer_problem'],
          publishChecks: ['validation-pass'],
        },
      })

    expect(res.status).toBe(422)
    expect(res.body.error.details.validationConfig).toContain('validationBindings')
    expect(res.body.error.details.workflowPolicyConfig).toContain('workflowBindings')
    expect(res.body.error.details.compatibleWorkflowKeys).toContain('workflowBindings')
    expect(res.body.error.details.defaultAgentIds).toContain('workflow policies')
    expect(res.body.error.details.requiredSkillIds).toContain('workflow policies')
    expect(res.body.error.details.validationRules).toContain('validationBindings')
  })

  test('POST /api/v1/super-admin/runtime-control/framework-packages rejects empty deprecated legacy fields at validation boundary', async () => {
    const token = await getAccessTokenForUser(makeFakeUser())

    const res = await request
      .post('/api/v1/super-admin/runtime-control/framework-packages')
      .set('Authorization', `Bearer ${token}`)
      .send({
        frameworkKey: 'VMF',
        frameworkName: 'Value Management Framework',
        version: '2.4.45',
        validationConfig: [],
        workflowPolicyConfig: [],
        compatibleWorkflowKeys: [],
        defaultAgentIds: [],
        requiredSkillIds: [],
        validationRules: {
          requiredSections: [],
          publishChecks: [],
        },
      })

    expect(res.status).toBe(422)
    expect(res.body.error.details.validationConfig).toContain('validationBindings')
    expect(res.body.error.details.workflowPolicyConfig).toContain('workflowBindings')
    expect(res.body.error.details.compatibleWorkflowKeys).toContain('workflowBindings')
    expect(res.body.error.details.defaultAgentIds).toContain('workflow policies')
    expect(res.body.error.details.requiredSkillIds).toContain('workflow policies')
    expect(res.body.error.details.validationRules).toContain('validationBindings')
  })

  test('controller deprecated-field guard rejects deprecated fields if route validation is bypassed', () => {
    const details = frameworkPackageController.validateDeprecatedFrameworkPackageFields({
      validationConfig: [],
      workflowPolicyConfig: [],
      compatibleWorkflowKeys: [],
    })

    expect(details.validationConfig).toContain('validationBindings')
    expect(details.workflowPolicyConfig).toContain('workflowBindings')
    expect(details.compatibleWorkflowKeys).toContain('workflowBindings')
  })

  test('POST /api/v1/super-admin/runtime-control/framework-packages requires package key before validation', async () => {
    const token = await getAccessTokenForUser(makeFakeUser())

    const res = await request
      .post('/api/v1/super-admin/runtime-control/framework-packages')
      .set('Authorization', `Bearer ${token}`)
      .send({
        frameworkKey: 'VMF',
        frameworkName: 'Value Management Framework',
        version: '2.4.5',
        status: 'VALIDATED',
      })

    expect(res.status).toBe(422)
    expect(res.body.error.details.packageKey).toBe('Package key is required before validation.')
  })

  test('POST /api/v1/super-admin/runtime-control/framework-packages requires UI Contract before validating packages with sections', async () => {
    const token = await getAccessTokenForUser(makeFakeUser())

    const res = await request
      .post('/api/v1/super-admin/runtime-control/framework-packages')
      .set('Authorization', `Bearer ${token}`)
      .send({
        frameworkKey: 'VMF',
        frameworkName: 'Value Management Framework',
        version: '2.4.6',
        packageKey: 'vmf-2-4-6',
        status: 'VALIDATED',
        sections: [
          {
            sectionKey: 'customer_problem',
            runtimePath: 'framework_state.sections.customer_problem',
            required: true,
          },
        ],
      })

    expect(res.status).toBe(422)
    expect(res.body.error.details.uiContractKey).toBe(
      'UI Contract is required before validation when sections are configured.',
    )
  })

  test('POST /api/v1/super-admin/runtime-control/framework-packages validates governed registry links', async () => {
    const token = await getAccessTokenForUser(makeFakeUser())
    mockFindOneSelect(null)
    ValidationRegistry.find.mockReturnValue(buildFrameworkRegistryLookupChain([
      {
        key: 'required-sections-check',
        status: 'ACTIVE',
        packageUsable: true,
        supportedFrameworkKeys: ['VMF'],
      },
    ]))
    WorkflowPolicy.find.mockReturnValue(buildFrameworkRegistryLookupChain([
      {
        key: 'vmf-publish',
        status: 'ACTIVE',
        frameworkKeys: ['VMF'],
      },
    ]))

    const res = await request
      .post('/api/v1/super-admin/runtime-control/framework-packages')
      .set('Authorization', `Bearer ${token}`)
      .send({
        frameworkKey: 'VMF',
        frameworkName: 'Value Management Framework',
        version: '2.4.2',
        validationBindings: [
          {
            bindingKey: 'required-sections-on-submit',
            validationKey: 'required-sections-check',
            trigger: 'ON_SUBMIT',
            blocking: true,
            priority: 100,
            enabled: true,
          },
        ],
        workflowBindings: [
          {
            policyKey: 'vmf-publish',
            executionContext: 'ON_SUBMIT',
            priority: 100,
            enabled: true,
          },
        ],
      })

    expect(res.status).toBe(201)
    expect(res.body.data.validationBindings[0].validationKey).toBe('required-sections-check')
    expect(res.body.data.workflowBindings[0].policyKey).toBe('vmf-publish')
    expect(res.body.data.validationConfig).toBeUndefined()
    expect(res.body.data.workflowPolicyConfig).toBeUndefined()
  })

  test('POST /api/v1/super-admin/runtime-control/framework-packages creates Sprint 2 package bindings', async () => {
    const token = await getAccessTokenForUser(makeFakeUser())
    mockFindOneSelect(null)
    ValidationRegistry.find.mockReturnValue(buildFrameworkRegistryLookupChain([
      {
        key: 'required-sections-check',
        status: 'ACTIVE',
        packageUsable: true,
        supportedFrameworkKeys: ['VMF'],
      },
    ]))
    WorkflowPolicy.find.mockReturnValue(buildFrameworkRegistryLookupChain([
      {
        key: 'vmf-submit-gate',
        status: 'ACTIVE',
        frameworkKeys: ['VMF'],
      },
    ]))
    UIContract.findOne.mockReturnValue({
      select: jest.fn().mockReturnValue({
        lean: jest.fn().mockResolvedValue({
          uiContractKey: 'vmf-ui-contract-v1',
          status: 'ACTIVE',
          versionStatus: 'ACTIVE',
          frameworkKeys: ['VMF'],
          sections: [{ sectionKey: 'customer_problem', runtimePath: 'framework_state.sections.customer_problem' }],
        }),
      }),
    })

    const res = await request
      .post('/api/v1/super-admin/runtime-control/framework-packages')
      .set('Authorization', `Bearer ${token}`)
      .send({
        frameworkKey: 'VMF',
        frameworkName: 'Value Management Framework',
        version: '2.5.0',
        sections: [
          {
            sectionKey: 'customer_problem',
            runtimePath: 'framework_state.sections.customer_problem',
            required: true,
            validationKeys: ['required-sections-check'],
            notes: '',
          },
        ],
        executionModel: {
          mode: 'EVENT_DRIVEN',
          stateModel: 'LIFECYCLE_BASED',
          evaluationMode: 'POLICY_DRIVEN',
        },
        validationBindings: [
          {
            bindingKey: 'required-sections-on-submit',
            validationKey: 'required-sections-check',
            trigger: 'ON_SUBMIT',
            blocking: true,
            priority: 100,
            enabled: true,
          },
        ],
        workflowBindings: [
          {
            policyKey: 'vmf-submit-gate',
            executionContext: 'ON_SUBMIT',
            priority: 100,
            enabled: true,
          },
        ],
        uiContractKey: 'vmf-ui-contract-v1',
        stateModelKey: 'vmf-state-model-v2-5-0',
        stateModelVersion: '2.5.0',
        stateModelMode: 'EXTERNAL',
      })

    expect(res.status).toBe(201)
    expect(res.body.data.executionModel.mode).toBe('EVENT_DRIVEN')
    expect(res.body.data.sections[0].runtimePath).toBe('framework_state.sections.customer_problem')
    expect(res.body.data.sections[0].validationKeys).toContain('required-sections-check')
    expect(res.body.data.validationBindings[0].trigger).toBe('ON_SUBMIT')
    expect(res.body.data.workflowBindings[0].executionContext).toBe('ON_SUBMIT')
    expect(res.body.data.uiContractKey).toBe('vmf-ui-contract-v1')
    expect(res.body.data.stateModelKey).toBe('vmf-state-model-v2-5-0')
    expect(res.body.data.stateModelVersion).toBe('2.5.0')
    expect(res.body.data.stateModelMode).toBe('EXTERNAL')
  })

  test('POST /api/v1/super-admin/runtime-control/framework-packages rejects invalid section runtime paths', async () => {
    const token = await getAccessTokenForUser(makeFakeUser())
    mockFindOneSelect(null)
    RuntimePathRegistry.find.mockReturnValue(buildFrameworkRegistryLookupChain([
      {
        pathKey: 'framework_state.sections.customer_problem',
        status: 'ACTIVE',
        frameworkKeys: ['VMF'],
        scope: 'FRAMEWORK_STATE',
        category: 'STATE',
      },
    ]))

    const res = await request
      .post('/api/v1/super-admin/runtime-control/framework-packages')
      .set('Authorization', `Bearer ${token}`)
      .send({
        frameworkKey: 'VMF',
        frameworkName: 'Value Management Framework',
        version: '2.5.3',
        sections: [
          {
            sectionKey: 'customer_problem',
            runtimePath: 'framework_state.sections.customer_problem',
            required: true,
          },
        ],
      })

    expect(res.status).toBe(422)
    expect(res.body.error.details.sections).toContain('FRAMEWORK_STATE section-compatible')
  })

  test('POST /api/v1/super-admin/runtime-control/framework-packages accepts domain-classified section runtime paths', async () => {
    const token = await getAccessTokenForUser(makeFakeUser())
    mockFindOneSelect(null)
    RuntimePathRegistry.find.mockReturnValue(buildFrameworkRegistryLookupChain([
      {
        pathKey: 'framework_state.sections.customer_context',
        status: 'ACTIVE',
        frameworkKeys: ['VMF'],
        scope: 'FRAMEWORK_STATE',
        category: 'CUSTOMER_KNOWLEDGE',
        allowedOperations: ['READ', 'WRITE', 'BIND'],
      },
    ]))

    const res = await request
      .post('/api/v1/super-admin/runtime-control/framework-packages')
      .set('Authorization', `Bearer ${token}`)
      .send({
        frameworkKey: 'VMF',
        frameworkName: 'Value Management Framework',
        version: '3.1.1',
        sections: [
          {
            sectionKey: 'customer_context',
            runtimePath: 'framework_state.sections.customer_context',
            required: true,
          },
        ],
      })

    expect(res.status).toBe(201)
    expect(res.body.data.sections[0].runtimePath).toBe('framework_state.sections.customer_context')
  })

  test.each([
    ['READ only', ['READ']],
    ['empty operations', []],
    ['missing operations', undefined],
  ])('POST /api/v1/super-admin/runtime-control/framework-packages rejects section runtime paths without BIND: %s', async (_label, allowedOperations) => {
    const token = await getAccessTokenForUser(makeFakeUser())
    mockFindOneSelect(null)
    const runtimePathRow = {
      pathKey: 'framework_state.sections.customer_problem',
      status: 'ACTIVE',
      frameworkKeys: ['VMF'],
      scope: 'FRAMEWORK_STATE',
      category: 'SECTION',
    }
    if (allowedOperations !== undefined) {
      runtimePathRow.allowedOperations = allowedOperations
    }
    RuntimePathRegistry.find.mockReturnValue(buildFrameworkRegistryLookupChain([
      runtimePathRow,
    ]))

    const res = await request
      .post('/api/v1/super-admin/runtime-control/framework-packages')
      .set('Authorization', `Bearer ${token}`)
      .send({
        frameworkKey: 'VMF',
        frameworkName: 'Value Management Framework',
        version: '2.5.3',
        sections: [
          {
            sectionKey: 'customer_problem',
            runtimePath: 'framework_state.sections.customer_problem',
            required: true,
          },
        ],
      })

    expect(res.status).toBe(422)
    expect(res.body.error.details.sections).toContain('allow BIND')
  })

  test('POST /api/v1/super-admin/runtime-control/framework-packages accepts legacy lowercase BIND operation values', async () => {
    const token = await getAccessTokenForUser(makeFakeUser())
    mockFindOneSelect(null)
    RuntimePathRegistry.find.mockReturnValue(buildFrameworkRegistryLookupChain([
      {
        pathKey: 'framework_state.sections.customer_problem',
        status: 'ACTIVE',
        frameworkKeys: ['VMF'],
        scope: 'FRAMEWORK_STATE',
        category: 'SECTION',
        allowedOperations: ['read', 'bind'],
      },
    ]))

    const res = await request
      .post('/api/v1/super-admin/runtime-control/framework-packages')
      .set('Authorization', `Bearer ${token}`)
      .send({
        frameworkKey: 'VMF',
        frameworkName: 'Value Management Framework',
        version: '2.5.3',
        sections: [
          {
            sectionKey: 'customer_problem',
            runtimePath: 'framework_state.sections.customer_problem',
            required: true,
          },
        ],
      })

    expect(res.status).toBe(201)
    expect(res.body.data.sections[0].runtimePath).toBe('framework_state.sections.customer_problem')
  })

  test('POST /api/v1/super-admin/runtime-control/framework-packages rejects package sections missing from selected UI Contract', async () => {
    const token = await getAccessTokenForUser(makeFakeUser())
    mockFindOneSelect(null)
    UIContract.findOne.mockReturnValue({
      select: jest.fn().mockReturnValue({
        lean: jest.fn().mockResolvedValue({
          uiContractKey: 'vmf-ui-contract-v1',
          status: 'ACTIVE',
          versionStatus: 'ACTIVE',
          frameworkKeys: ['VMF'],
          sections: [],
        }),
      }),
    })

    const res = await request
      .post('/api/v1/super-admin/runtime-control/framework-packages')
      .set('Authorization', `Bearer ${token}`)
      .send({
        frameworkKey: 'VMF',
        frameworkName: 'Value Management Framework',
        version: '2.5.4',
        uiContractKey: 'vmf-ui-contract-v1',
        sections: [
          {
            sectionKey: 'customer_problem',
            runtimePath: 'framework_state.sections.customer_problem',
            required: true,
          },
        ],
      })

    expect(res.status).toBe(422)
    expect(res.body.error.details.sections).toContain('missing presentation mappings')
  })

  test('POST /api/v1/super-admin/runtime-control/framework-packages rejects missing UI Contract references', async () => {
    const token = await getAccessTokenForUser(makeFakeUser())
    mockFindOneSelect(null)
    UIContract.findOne.mockReturnValue({
      select: jest.fn().mockReturnValue({
        lean: jest.fn().mockResolvedValue(null),
      }),
    })

    const res = await request
      .post('/api/v1/super-admin/runtime-control/framework-packages')
      .set('Authorization', `Bearer ${token}`)
      .send({
        frameworkKey: 'VMF',
        frameworkName: 'Value Management Framework',
        version: '2.5.2',
        uiContractKey: 'missing-ui-contract',
      })

    expect(res.status).toBe(422)
    expect(res.body.error.details.uiContractKey).toBe(
      'UI Contract "missing-ui-contract" was not found.',
    )
  })

  test('POST /api/v1/super-admin/runtime-control/framework-packages rejects duplicate Sprint 2 bindings', async () => {
    const token = await getAccessTokenForUser(makeFakeUser())

    const res = await request
      .post('/api/v1/super-admin/runtime-control/framework-packages')
      .set('Authorization', `Bearer ${token}`)
      .send({
        frameworkKey: 'VMF',
        frameworkName: 'Value Management Framework',
        version: '2.5.1',
        validationBindings: [
          { bindingKey: 'required-sections-submit', validationKey: 'required-sections-check', trigger: 'ON_SUBMIT', priority: 100 },
          { bindingKey: 'required-sections-submit', validationKey: 'required-sections-check', trigger: 'ON_SUBMIT', priority: 200 },
        ],
      })

    expect(res.status).toBe(422)
    expect(res.body.error.details['validationBindings.1.bindingKey']).toBe(
      'Validation binding id must be unique within a package.',
    )
  })

  test('POST /api/v1/super-admin/runtime-control/framework-packages rejects oversized or deeply nested binding parameters', async () => {
    const token = await getAccessTokenForUser(makeFakeUser())
    const basePayload = {
      frameworkKey: 'VMF',
      frameworkName: 'Value Management Framework',
      version: '2.5.4',
    }
    const baseBinding = {
      bindingKey: 'required-sections-on-submit',
      validationKey: 'required-sections-check',
      trigger: 'ON_SUBMIT',
      priority: 100,
    }

    const oversizedRes = await request
      .post('/api/v1/super-admin/runtime-control/framework-packages')
      .set('Authorization', `Bearer ${token}`)
      .send({
        ...basePayload,
        validationBindings: [
          {
            ...baseBinding,
            parameters: { value: 'x'.repeat(4096) },
          },
        ],
      })

    expect(oversizedRes.status).toBe(422)
    expect(oversizedRes.body.error.details['validationBindings.0.parameters']).toBe(
      'Validation binding parameters must be 4096 characters or fewer.',
    )

    const deeplyNestedRes = await request
      .post('/api/v1/super-admin/runtime-control/framework-packages')
      .set('Authorization', `Bearer ${token}`)
      .send({
        ...basePayload,
        validationBindings: [
          {
            ...baseBinding,
            bindingKey: 'required-sections-on-save',
            parameters: {
              one: {
                two: {
                  three: {
                    four: {
                      five: {
                        six: true,
                      },
                    },
                  },
                },
              },
            },
          },
        ],
      })

    expect(deeplyNestedRes.status).toBe(422)
    expect(deeplyNestedRes.body.error.details['validationBindings.0.parameters']).toBe(
      'Validation binding parameters cannot be nested more than 5 levels.',
    )
  })

  test('POST /api/v1/super-admin/runtime-control/framework-packages validates binding parameters against the registry schema', async () => {
    const token = await getAccessTokenForUser(makeFakeUser())
    ValidationRegistry.find.mockReturnValue(buildFrameworkRegistryLookupChain([
      {
        key: 'required-sections-check',
        status: 'ACTIVE',
        supportedFrameworkKeys: ['VMF'],
        packageUsable: true,
        parameterSchema: {
          type: 'object',
          required: ['sectionKeys'],
          additionalProperties: false,
          properties: {
            sectionKeys: { type: 'array' },
          },
        },
      },
    ]))

    const res = await request
      .post('/api/v1/super-admin/runtime-control/framework-packages')
      .set('Authorization', `Bearer ${token}`)
      .send({
        frameworkKey: 'VMF',
        frameworkName: 'Value Management Framework',
        version: '2.5.5',
        validationBindings: [
          {
            bindingKey: 'required-sections-on-submit',
            validationKey: 'required-sections-check',
            trigger: 'ON_SUBMIT',
            priority: 100,
            parameters: {
              sectionKeys: 'executive_summary',
              unexpected: true,
            },
          },
        ],
      })

    expect(res.status).toBe(422)
    expect(res.body.error.details['validationBindings.parameters']).toContain(
      'required-sections-on-submit: parameter "sectionKeys" must be array; received string.',
    )
    expect(res.body.error.details['validationBindings.parameters']).toContain(
      'required-sections-on-submit: unknown parameter unexpected.',
    )
  })

  test('POST /api/v1/super-admin/runtime-control/framework-packages rejects workflow validation steps missing package binding keys', async () => {
    const token = await getAccessTokenForUser(makeFakeUser())
    ValidationRegistry.find.mockReturnValue(buildFrameworkRegistryLookupChain([
      {
        key: 'required-sections-check',
        status: 'ACTIVE',
        supportedFrameworkKeys: ['VMF'],
        packageUsable: true,
      },
    ]))
    WorkflowPolicy.find.mockReturnValue(buildFrameworkRegistryLookupChain([
      {
        key: 'vmf-submit-gate',
        status: 'ACTIVE',
        frameworkKeys: ['VMF'],
        steps: [
          {
            stepKey: 'validate-submit',
            type: 'VALIDATION',
            order: 100,
            bindingKeys: ['submit-readiness-check'],
          },
        ],
      },
    ]))

    const res = await request
      .post('/api/v1/super-admin/runtime-control/framework-packages')
      .set('Authorization', `Bearer ${token}`)
      .send({
        frameworkKey: 'VMF',
        frameworkName: 'Value Management Framework',
        version: '2.5.6',
        validationBindings: [
          {
            bindingKey: 'required-sections-on-submit',
            validationKey: 'required-sections-check',
            trigger: 'ON_SUBMIT',
            priority: 100,
          },
        ],
        workflowBindings: [
          {
            policyKey: 'vmf-submit-gate',
            executionContext: 'ON_SUBMIT',
            priority: 100,
            enabled: true,
          },
        ],
      })

    expect(res.status).toBe(422)
    expect(res.body.error.details.workflowBindings).toContain(
      'Workflow validation steps must reference package validation bindingKeys: vmf-submit-gate: submit-readiness-check.',
    )
  })

  test('POST /api/v1/super-admin/runtime-control/framework-packages returns 409 for duplicate framework/version', async () => {
    const token = await getAccessTokenForUser(makeFakeUser())
    mockFindOneSelect({ _id: '607f1f77bcf86cd799439099' })

    const res = await request
      .post('/api/v1/super-admin/runtime-control/framework-packages')
      .set('Authorization', `Bearer ${token}`)
      .send({
        frameworkKey: 'VMF',
        frameworkName: 'Value Management Framework',
        version: '2.3.1',
      })

    expect(res.status).toBe(409)
    expect(res.body.error.code).toBe('CONFLICT')
    expect(res.body.error.details.reason).toBe('FRAMEWORK_PACKAGE_VERSION_CONFLICT')
  })

  test('POST /api/v1/super-admin/runtime-control/framework-packages returns 409 when package key unique index rejects concurrent create', async () => {
    const token = await getAccessTokenForUser(makeFakeUser())
    const duplicateKeyError = new Error('Duplicate package key')
    duplicateKeyError.code = 11000
    duplicateKeyError.keyPattern = { packageKey: 1 }
    mockFindOneSelect(null)
    FrameworkPackage.prototype.save = jest.fn().mockRejectedValue(duplicateKeyError)

    const res = await request
      .post('/api/v1/super-admin/runtime-control/framework-packages')
      .set('Authorization', `Bearer ${token}`)
      .send({
        frameworkKey: 'VMF',
        frameworkName: 'Value Management Framework',
        version: '2.4.1',
        packageKey: 'race-key',
        packageName: 'Race Key',
      })

    expect(res.status).toBe(409)
    expect(res.body.error.code).toBe('CONFLICT')
    expect(res.body.error.details).toEqual(expect.objectContaining({
      field: 'packageKey',
      reason: 'FRAMEWORK_PACKAGE_KEY_CONFLICT',
    }))
  })

  test('POST /api/v1/super-admin/runtime-control/framework-packages/:packageId/clone creates a draft clone without release evidence', async () => {
    const token = await getAccessTokenForUser(makeFakeUser())
    const sourcePackage = makeFrameworkPackageDoc({
      _id: ACTIVE_FRAMEWORK_PACKAGE_ID,
      version: '2.3.1',
      packageKey: 'vmf-2-3-1',
      packageName: 'VMF 2.3.1',
      discoveryPolicy: unresolvedPolicy(),
      status: 'ACTIVE',
      versionStatus: 'ACTIVE',
      isDefault: true,
      isLocked: true,
      lockedAt: new Date('2026-05-08T12:00:00.000Z'),
      lockedBy: SUPER_ADMIN_ID,
      lockedReason: 'Activation',
      dependencyLock: {
        status: 'PASS',
        packageKey: 'vmf-2-3-1',
        packageVersion: '2.3.1',
        references: [
          { collectionKey: 'RuntimePathRegistry', key: 'framework_state.sections.customer_problem' },
        ],
      },
      lastCheckpointStatus: 'PASS',
      lastCheckpointAt: new Date('2026-05-08T12:00:00.000Z'),
      lastCheckpointResult: makeCheckpointResult({ id: ACTIVE_FRAMEWORK_PACKAGE_ID }),
      uiContractBinding: {
        key: 'vmf-ui-contract-v1',
        version: '2.3.1',
        status: 'ACTIVE',
        resolvedAt: '2026-05-08T12:00:00.000Z',
      },
      activatedAt: new Date('2026-05-08T12:05:00.000Z'),
      activatedBy: SUPER_ADMIN_ID,
      validationBindings: [
        {
          bindingKey: 'required-sections-on-submit',
          validationKey: 'required-sections-check',
          trigger: 'ON_SUBMIT',
          blocking: true,
          priority: 100,
          enabled: true,
        },
      ],
      workflowBindings: [
        {
          policyKey: 'vmf-submit-gate',
          executionContext: 'ON_SUBMIT',
          priority: 100,
          enabled: true,
        },
      ],
      derivedFromPackageId: 'pkg-source-220',
    })
    sourcePackage.dependencyLock.references.push({ collectionKey: 'RuntimeSkill', id: 'skill-context', key: 'context', componentVersion: 1 })
    const sourceAsset = { stableId: 'vmf-2-3-1@2.3.1:context-guidance', frameworkKey: 'VMF', packageKey: 'vmf-2-3-1',
      packageVersion: '2.3.1', assetKey: 'context-guidance', ownerType: 'RuntimeSkill', ownerKey: 'context',
      assetType: 'GUIDANCE', mimeType: 'text/markdown', status: 'ACTIVE', runtimeAccessible: true,
      storageKey: 'context.md', content: 'Unit guidance.', byteLength: 14,
      contentHash: createHash('sha256').update('Unit guidance.').digest('hex'), createdBy: SUPER_ADMIN_ID }
    supportAssetFindSpy.mockReturnValue(buildSessionQueryChain([sourceAsset]))
    const originalAsset = structuredClone(sourceAsset)
    FrameworkPackage.findById.mockResolvedValue(sourcePackage)
    FrameworkPackage.findOne.mockReturnValue({
      select: jest.fn().mockResolvedValue(null),
    })
    ValidationRegistry.find.mockReturnValue(buildFrameworkRegistryLookupChain([
      {
        key: 'required-sections-check',
        status: 'ACTIVE',
        packageUsable: true,
        supportedFrameworkKeys: ['VMF'],
      },
    ]))
    WorkflowPolicy.find.mockReturnValue(buildFrameworkRegistryLookupChain([
      {
        key: 'vmf-submit-gate',
        status: 'ACTIVE',
        frameworkKeys: ['VMF'],
      },
    ]))
    UIContract.findOne.mockReturnValue({
      select: jest.fn().mockReturnValue({
        lean: jest.fn().mockResolvedValue({
          uiContractKey: 'vmf-ui-contract-v1',
          status: 'ACTIVE',
          versionStatus: 'ACTIVE',
          frameworkKeys: ['VMF'],
          sections: [{ sectionKey: 'customer_problem', runtimePath: 'framework_state.sections.customer_problem' }],
        }),
      }),
    })

    const res = await request
      .post(`/api/v1/super-admin/runtime-control/framework-packages/${ACTIVE_FRAMEWORK_PACKAGE_ID}/clone`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        version: '2.4.1',
        packageKey: 'vmf-2-4-1',
        description: 'Editable draft clone.',
      })

    expect(res.status).toBe(201)
    expect(res.body.data).toEqual(expect.objectContaining({
      frameworkKey: 'VMF',
      frameworkName: 'Value Management Framework',
      version: '2.4.1',
      packageKey: 'vmf-2-4-1',
      packageName: 'VMF 2.3.1 Clone',
      description: 'Editable draft clone.',
      status: 'DRAFT',
      versionStatus: 'DRAFT',
      derivedFromPackageId: ACTIVE_FRAMEWORK_PACKAGE_ID,
      isDefault: false,
      isLocked: false,
      uiContractKey: 'vmf-ui-contract-v1',
    }))
    expectFrameworkPackageCloneReleaseFieldsCleared(res.body.data)
    expect(res.body.data.discoveryPolicy).toEqual(unresolvedPolicy())
    expect(sourcePackage.discoveryPolicy).toEqual(unresolvedPolicy())
    const clonedAudit = AuditLog.createLog.mock.calls.map(([entry]) => entry).find((entry) => entry.action === 'FRAMEWORK_PACKAGE_CLONED')
    expect(clonedAudit.diff.discoveryPolicy).toEqual(unresolvedPolicy())
    expect(clonedAudit.diff).not.toHaveProperty('discoveryPolicySummary')
    expect(supportAssetInsertSpy).toHaveBeenCalledWith([expect.objectContaining({
      stableId: 'vmf-2-4-1@2.4.1:context-guidance', packageKey: 'vmf-2-4-1', packageVersion: '2.4.1',
      content: sourceAsset.content, contentHash: sourceAsset.contentHash, byteLength: 14,
    })], expect.objectContaining({ session: expect.any(Object), ordered: true }))
    expect(sourceAsset).toEqual(originalAsset)
    expect(clonedAudit.diff.supportAssets).toMatchObject({ copiedCount: 1, manifestHash: expect.stringMatching(/^[a-f0-9]{64}$/), excluded: [] })
    expect(res.body.data.sections).toEqual(expect.arrayContaining([
      expect.objectContaining({
        sectionKey: 'customer_problem',
        runtimePath: 'framework_state.sections.customer_problem',
      }),
    ]))
    expect(res.body.data.validationBindings).toEqual(expect.arrayContaining([
      expect.objectContaining({ validationKey: 'required-sections-check' }),
    ]))
    expect(res.body.data.workflowBindings).toEqual(expect.arrayContaining([
      expect.objectContaining({ policyKey: 'vmf-submit-gate' }),
    ]))
    expect(sourcePackage.status).toBe('ACTIVE')
    expect(sourcePackage.isLocked).toBe(true)
    expect(FrameworkPackage.prototype.save).toHaveBeenCalled()
    expect(AuditLog.createLog).toHaveBeenCalledWith(expect.objectContaining({
      action: 'FRAMEWORK_PACKAGE_CLONED',
      resourceType: 'FrameworkPackage',
      scope: { frameworkKey: 'VMF' },
      diff: expect.objectContaining({
        sourcePackageId: ACTIVE_FRAMEWORK_PACKAGE_ID,
        sourcePackageKey: 'vmf-2-3-1',
        sourceVersion: '2.3.1',
        sourceDerivedFromPackageId: 'pkg-source-220',
        packageKey: 'vmf-2-4-1',
        packageName: 'VMF 2.3.1 Clone',
        description: 'Editable draft clone.',
        version: '2.4.1',
        status: 'DRAFT',
        derivedFromPackageId: ACTIVE_FRAMEWORK_PACKAGE_ID,
      }),
    }), expect.objectContaining({ session: expect.any(Object) }))
  })

  test('POST /api/v1/super-admin/runtime-control/framework-packages/:packageId/clone allows validated sources', async () => {
    const token = await getAccessTokenForUser(makeFakeUser())
    expect(frameworkPackageCloneParity.eligibleSourceStatuses).toContain('VALIDATED')
    FrameworkPackage.findById.mockResolvedValue(makeFrameworkPackageDoc({
      _id: ACTIVE_FRAMEWORK_PACKAGE_ID,
      status: 'VALIDATED',
      sections: [],
      uiContractKey: '',
    }))
    FrameworkPackage.findOne.mockReturnValue({
      select: jest.fn().mockResolvedValue(null),
    })

    const res = await request
      .post(`/api/v1/super-admin/runtime-control/framework-packages/${ACTIVE_FRAMEWORK_PACKAGE_ID}/clone`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        version: '2.4.1',
        packageKey: 'vmf-2-4-1',
      })

    expect(res.status).toBe(201)
    expect(res.body.data).toEqual(expect.objectContaining({
      status: frameworkPackageCloneParity.cloneResult.status,
      versionStatus: frameworkPackageCloneParity.cloneResult.versionStatus,
      derivedFromPackageId: ACTIVE_FRAMEWORK_PACKAGE_ID,
    }))
    const clonedAudit = AuditLog.createLog.mock.calls.map(([entry]) => entry).find((entry) => entry.action === 'FRAMEWORK_PACKAGE_CLONED')
    expect(clonedAudit.diff).not.toHaveProperty('discoveryPolicy')
  })

  test.each(['corrupt asset', 'asset insertion', 'audit failure', 'missing audit receipt'])(
    'POST package clone rejects %s without success and ends its transaction session', async kind => {
      const token = await getAccessTokenForUser(makeFakeUser())
      const source = makeFrameworkPackageDoc({ _id: ACTIVE_FRAMEWORK_PACKAGE_ID, status: 'VALIDATED', sections: [], uiContractKey: '',
        packageKey: 'source-package', version: '2.3.1', dependencyLock: { references: [
          { collectionKey: 'RuntimeSkill', key: 'context', id: 'skill-context', componentVersion: 1 },
        ] } })
      const asset = { stableId: 'source-package@2.3.1:context-guide', frameworkKey: 'VMF', packageKey: 'source-package',
        packageVersion: '2.3.1', assetKey: 'context-guide', ownerType: 'RuntimeSkill', ownerKey: 'context', assetType: 'GUIDANCE',
        mimeType: 'text/markdown', status: 'ACTIVE', runtimeAccessible: true, storageKey: 'context.md', content: 'Unit guidance.',
        byteLength: 14, contentHash: createHash('sha256').update('Unit guidance.').digest('hex'), createdBy: SUPER_ADMIN_ID }
      if (kind === 'corrupt asset') asset.contentHash = 'a'.repeat(64)
      if (kind === 'asset insertion') supportAssetInsertSpy.mockRejectedValueOnce(new Error('unit asset insertion failure'))
      if (kind === 'audit failure') AuditLog.createLog.mockRejectedValueOnce(new Error('unit audit failure'))
      if (kind === 'missing audit receipt') AuditLog.createLog.mockResolvedValueOnce({})
      supportAssetFindSpy.mockReturnValue(buildSessionQueryChain([asset]))
      FrameworkPackage.findById.mockResolvedValue(source)
      FrameworkPackage.findOne.mockReturnValue({ select: jest.fn().mockResolvedValue(null) })
      const session = buildSession(); startSessionSpy.mockResolvedValueOnce(session)
      const response = await request.post(`/api/v1/super-admin/runtime-control/framework-packages/${ACTIVE_FRAMEWORK_PACKAGE_ID}/clone`)
        .set('Authorization', `Bearer ${token}`).send({ version: '2.4.1', packageKey: 'new-target' })
      expect(response.status).not.toBe(201)
      expect(response.status).toBeGreaterThanOrEqual(400)
      expect(response.body.data).toBeUndefined()
      expect(session.withTransaction).toHaveBeenCalledTimes(1)
      expect(session.endSession).toHaveBeenCalledTimes(1)
      if (kind === 'corrupt asset') expect(FrameworkPackage.prototype.save).not.toHaveBeenCalled()
      if (kind === 'asset insertion') expect(AuditLog.createLog.mock.calls.some(([entry]) => entry.action === 'FRAMEWORK_PACKAGE_CLONED')).toBe(false)
    },
  )

  test.each(frameworkPackageCloneParity.ineligibleSourceStatuses)(
    'POST /api/v1/super-admin/runtime-control/framework-packages/:packageId/clone rejects %s sources',
    async (status) => {
      const token = await getAccessTokenForUser(makeFakeUser())
      FrameworkPackage.findById.mockResolvedValue(makeFrameworkPackageDoc({
        _id: ACTIVE_FRAMEWORK_PACKAGE_ID,
        status,
        sections: [],
        uiContractKey: '',
      }))

      const res = await request
        .post(`/api/v1/super-admin/runtime-control/framework-packages/${ACTIVE_FRAMEWORK_PACKAGE_ID}/clone`)
        .set('Authorization', `Bearer ${token}`)
        .send({
          version: '2.4.1',
          packageKey: 'vmf-2-4-1',
        })

      expect(res.status).toBe(frameworkPackageCloneParity.sourceStatusConflict.httpStatus)
      expect(res.body.error.code).toBe(frameworkPackageCloneParity.sourceStatusConflict.errorCode)
      expect(res.body.error.details).toEqual(expect.objectContaining({
        field: frameworkPackageCloneParity.sourceStatusConflict.field,
        reason: frameworkPackageCloneParity.sourceStatusConflict.reason,
      }))
      expect(FrameworkPackage.findOne).not.toHaveBeenCalled()
    },
  )

  test('POST /api/v1/super-admin/runtime-control/framework-packages/:packageId/clone returns 409 when framework version already exists', async () => {
    const token = await getAccessTokenForUser(makeFakeUser())
    FrameworkPackage.findById.mockResolvedValue(makeFrameworkPackageDoc({
      _id: ACTIVE_FRAMEWORK_PACKAGE_ID,
      status: 'ACTIVE',
      sections: [],
      uiContractKey: '',
    }))
    FrameworkPackage.findOne
      .mockReturnValueOnce({ select: jest.fn().mockResolvedValue({ _id: '607f1f77bcf86cd799439099' }) })

    const res = await request
      .post(`/api/v1/super-admin/runtime-control/framework-packages/${ACTIVE_FRAMEWORK_PACKAGE_ID}/clone`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        version: '2.4.1',
        packageKey: 'vmf-2-4-1',
      })

    expect(res.status).toBe(409)
    expect(res.body.error.code).toBe('CONFLICT')
    expect(res.body.error.details).toEqual(expect.objectContaining({
      field: 'version',
      reason: 'FRAMEWORK_PACKAGE_VERSION_CONFLICT',
    }))
    expect(FrameworkPackage.findOne).toHaveBeenCalledTimes(1)
  })

  test('POST /api/v1/super-admin/runtime-control/framework-packages/:packageId/clone returns 409 when package key already exists', async () => {
    const token = await getAccessTokenForUser(makeFakeUser())
    FrameworkPackage.findById.mockResolvedValue(makeFrameworkPackageDoc({
      _id: ACTIVE_FRAMEWORK_PACKAGE_ID,
      status: 'ACTIVE',
      sections: [],
      uiContractKey: '',
    }))
    FrameworkPackage.findOne
      .mockReturnValueOnce({ select: jest.fn().mockResolvedValue(null) })
      .mockReturnValueOnce({ select: jest.fn().mockResolvedValue({ _id: '607f1f77bcf86cd799439099' }) })

    const res = await request
      .post(`/api/v1/super-admin/runtime-control/framework-packages/${ACTIVE_FRAMEWORK_PACKAGE_ID}/clone`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        version: '2.4.1',
        packageKey: 'existing-key',
      })

    expect(res.status).toBe(409)
    expect(res.body.error.code).toBe('CONFLICT')
    expect(res.body.error.details.reason).toBe('FRAMEWORK_PACKAGE_KEY_CONFLICT')
  })

  test('POST /api/v1/super-admin/runtime-control/framework-packages/:packageId/clone returns 409 when package key unique index rejects concurrent clone', async () => {
    const token = await getAccessTokenForUser(makeFakeUser())
    const duplicateKeyError = new Error('Duplicate package key')
    duplicateKeyError.code = 11000
    duplicateKeyError.keyPattern = { packageKey: 1 }

    FrameworkPackage.findById.mockResolvedValue(makeFrameworkPackageDoc({
      _id: ACTIVE_FRAMEWORK_PACKAGE_ID,
      status: 'ACTIVE',
      sections: [],
      uiContractKey: '',
    }))
    FrameworkPackage.findOne
      .mockReturnValueOnce({ select: jest.fn().mockResolvedValue(null) })
      .mockReturnValueOnce({ select: jest.fn().mockResolvedValue(null) })
    FrameworkPackage.prototype.save = jest.fn().mockRejectedValue(duplicateKeyError)

    const res = await request
      .post(`/api/v1/super-admin/runtime-control/framework-packages/${ACTIVE_FRAMEWORK_PACKAGE_ID}/clone`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        version: '2.4.1',
        packageKey: 'race-key',
      })

    expect(res.status).toBe(409)
    expect(res.body.error.code).toBe('CONFLICT')
    expect(res.body.error.details).toEqual(expect.objectContaining({
      field: 'packageKey',
      reason: 'FRAMEWORK_PACKAGE_KEY_CONFLICT',
    }))
  })

  test('POST /api/v1/super-admin/runtime-control/framework-packages/:packageId/clone returns 404 when source package does not exist', async () => {
    const token = await getAccessTokenForUser(makeFakeUser())
    FrameworkPackage.findById.mockResolvedValue(null)

    const res = await request
      .post(`/api/v1/super-admin/runtime-control/framework-packages/${ACTIVE_FRAMEWORK_PACKAGE_ID}/clone`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        version: '2.4.1',
        packageKey: 'vmf-2-4-1',
      })

    expect(res.status).toBe(404)
    expect(res.body.error.code).toBe('NOT_FOUND')
  })

  test('POST /api/v1/super-admin/runtime-control/framework-packages/:packageId/clone only accepts clone override fields', async () => {
    const token = await getAccessTokenForUser(makeFakeUser())

    const res = await request
      .post(`/api/v1/super-admin/runtime-control/framework-packages/${ACTIVE_FRAMEWORK_PACKAGE_ID}/clone`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        version: '2.4.1',
        packageKey: 'vmf-2-4-1',
        status: 'ACTIVE',
      })

    expect(res.status).toBe(422)
    expect(FrameworkPackage.findById).not.toHaveBeenCalled()
  })

  test('GET /api/v1/super-admin/runtime-control/framework-packages returns paginated framework packages', async () => {
    const token = await getAccessTokenForUser(makeFakeUser())
    const legacyRunById = '507f1f77bcf86cd799439099'
    const rows = [
      {
        _id: FRAMEWORK_PACKAGE_ID,
        frameworkKey: 'VMF',
        frameworkName: 'Value Management Framework',
        version: '2.3.1',
        packageKey: 'vmf-2-3-1',
        description: 'Current VMF package',
        status: 'ACTIVE',
        isDefault: true,
        compatibleWorkflowKeys: ['vmf-baseline'],
        defaultAgentIds: ['agent-validator'],
        requiredSkillIds: ['skill-snapshot'],
        capabilities: {
          supportsPreviewMode: true,
          supportsFullReport: true,
          requiresValidationBeforePublish: true,
        },
        validationRules: {
          requiredSections: ['overview'],
          publishChecks: ['validation-pass'],
        },
        lastCheckpointStatus: 'PASS',
        lastCheckpointAt: '2026-05-07T13:42:00.000Z',
        lastCheckpointResult: makeCheckpointResult({ runBy: legacyRunById }),
        updatedAt: '2026-04-08T09:15:00.000Z',
        updatedBy: { _id: SUPER_ADMIN_ID, name: 'Super Administrator' },
      },
    ]

    FrameworkPackage.countDocuments.mockResolvedValue(1)
    FrameworkPackage.find.mockReturnValue(buildFrameworkPackageQueryChain(rows))
    User.find.mockReturnValue(buildFrameworkRegistryLookupChain([{
      _id: legacyRunById,
      name: 'Checkpoint Runner',
      email: 'runner@storylineos.com',
    }]))

    const res = await request
      .get('/api/v1/super-admin/runtime-control/framework-packages?page=1&pageSize=20')
      .set('Authorization', `Bearer ${token}`)

    expect(res.status).toBe(200)
    expect(res.body.data).toHaveLength(1)
    expect(res.body.meta.total).toBe(1)
    expect(res.body.data[0].id).toBe('vmf-2-3-1')
    expect(res.body.data[0].updatedBy.name).toBe('Super Administrator')
    expect(res.body.data[0].lastCheckpointResult.runBy).toEqual({
      id: legacyRunById,
      name: 'Checkpoint Runner',
      email: 'runner@storylineos.com',
    })
    expect(res.body.data[0].compatibleWorkflowKeys).toBeUndefined()
    expect(res.body.data[0].defaultAgentIds).toBeUndefined()
    expect(res.body.data[0].requiredSkillIds).toBeUndefined()
    expect(res.body.data[0].validationRules).toBeUndefined()
  })

  test('GET /api/v1/super-admin/runtime-control/framework-packages searches validation binding keys', async () => {
    const token = await getAccessTokenForUser(makeFakeUser())
    const rows = [
      {
        _id: FRAMEWORK_PACKAGE_ID,
        frameworkKey: 'VMF',
        frameworkName: 'Value Management Framework',
        version: '0.5.33',
        packageKey: 'qa-validation-binding-0503-1333',
        packageName: 'QA Validation Binding',
        description: 'QA package with duplicate validation definitions',
        status: 'DRAFT',
        isDefault: false,
        validationBindings: [
          {
            bindingKey: 'required-sections-check-on-submit-2',
            validationKey: 'required-sections-check',
            trigger: 'ON_SUBMIT',
            priority: 225,
            blocking: true,
            enabled: true,
          },
        ],
        updatedAt: '2026-05-03T13:33:00.000Z',
        updatedBy: { _id: SUPER_ADMIN_ID, name: 'Super Administrator' },
      },
    ]

    FrameworkPackage.countDocuments.mockResolvedValue(1)
    FrameworkPackage.find.mockReturnValue(buildFrameworkPackageQueryChain(rows))

    const res = await request
      .get('/api/v1/super-admin/runtime-control/framework-packages?q=required-sections-check-on-submit-2')
      .set('Authorization', `Bearer ${token}`)

    expect(res.status).toBe(200)
    expect(FrameworkPackage.find).toHaveBeenCalledWith(
      expect.objectContaining({
        $or: expect.arrayContaining([
          { 'validationBindings.bindingKey': expect.any(RegExp) },
          { 'validationBindings.validationKey': expect.any(RegExp) },
        ]),
      }),
    )
    expect(res.body.data[0].validationBindings[0].bindingKey).toBe('required-sections-check-on-submit-2')
  })

  test('GET /api/v1/super-admin/runtime-control/framework-packages/:packageId returns 404 when not found', async () => {
    const token = await getAccessTokenForUser(makeFakeUser())
    FrameworkPackage.findById.mockResolvedValue(null)

    const res = await request
      .get(`/api/v1/super-admin/runtime-control/framework-packages/${FRAMEWORK_PACKAGE_ID}`)
      .set('Authorization', `Bearer ${token}`)

    expect(res.status).toBe(404)
    expect(res.body.error.code).toBe('NOT_FOUND')
  })

  test('GET /api/v1/super-admin/runtime-control/framework-packages/:packageId accepts package keys as stable identifiers', async () => {
    const token = await getAccessTokenForUser(makeFakeUser())
    const frameworkPackage = makeFrameworkPackageDoc({ packageKey: 'vmf-2-3-1' })
    FrameworkPackage.findOne.mockResolvedValueOnce(frameworkPackage)

    const res = await request
      .get('/api/v1/super-admin/runtime-control/framework-packages/vmf-2-3-1')
      .set('Authorization', `Bearer ${token}`)

    expect(res.status).toBe(200)
    expect(FrameworkPackage.findById).not.toHaveBeenCalled()
    expect(FrameworkPackage.findOne).toHaveBeenCalledWith({ packageKey: 'vmf-2-3-1' })
    expect(res.body.data.id).toBe('vmf-2-3-1')
    expect(res.body.data.packageKey).toBe('vmf-2-3-1')
  })

  test('PATCH /api/v1/super-admin/runtime-control/framework-packages/:packageId rejects direct activation through update', async () => {
    const token = await getAccessTokenForUser(makeFakeUser())
    FrameworkPackage.findById.mockResolvedValue(makeFrameworkPackageDoc({
      status: 'VALIDATED',
      lastCheckpointStatus: 'PASS',
    }))
    mockFindOneSelect(null)

    const res = await request
      .patch(`/api/v1/super-admin/runtime-control/framework-packages/${FRAMEWORK_PACKAGE_ID}`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        status: 'ACTIVE',
      })

    expect(res.status).toBe(409)
    expect(res.body.error.details.reason).toBe('FRAMEWORK_PACKAGE_USE_ACTIVATE_ENDPOINT')
  })

  test('PATCH /api/v1/super-admin/runtime-control/framework-packages/:packageId rejects merged access conflicts', async () => {
    const token = await getAccessTokenForUser(makeFakeUser())
    FrameworkPackage.findById.mockResolvedValue(makeFrameworkPackageDoc({
      visibility: 'INTERNAL_ONLY',
      customerAccessMode: 'ALL_CUSTOMERS',
      assignedCustomerIds: [],
    }))

    const res = await request
      .patch(`/api/v1/super-admin/runtime-control/framework-packages/${FRAMEWORK_PACKAGE_ID}`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        customerAccessMode: 'SELECTED_CUSTOMERS',
      })

    expect(res.status).toBe(422)
    expect(res.body.error.details.customerAccessMode).toBe(
      'Internal-only packages must use all-customers access mode.',
    )
  })

  test('PATCH /api/v1/super-admin/runtime-control/framework-packages/:packageId rejects empty deprecated legacy fields before update diffing', async () => {
    const token = await getAccessTokenForUser(makeFakeUser())

    const res = await request
      .patch(`/api/v1/super-admin/runtime-control/framework-packages/${FRAMEWORK_PACKAGE_ID}`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        validationConfig: [],
      })

    expect(res.status).toBe(422)
    expect(res.body.error.details.validationConfig).toContain('validationBindings')
    expect(FrameworkPackage.findById).not.toHaveBeenCalled()
    expect(AuditLog.createLog).not.toHaveBeenCalled()
  })

  test('PATCH /api/v1/super-admin/runtime-control/framework-packages/:packageId updates a framework package', async () => {
    const token = await getAccessTokenForUser(makeFakeUser())
    const frameworkPackage = makeFrameworkPackageDoc({ status: 'DRAFT' })
    FrameworkPackage.findById.mockResolvedValue(frameworkPackage)
    mockFindOneSelect(null)
    UIContract.findOne.mockReturnValue({
      select: jest.fn().mockReturnValue({
        lean: jest.fn().mockResolvedValue({
          uiContractKey: 'vmf-ui-contract-v1',
          status: 'ACTIVE',
          versionStatus: 'ACTIVE',
          frameworkKeys: ['VMF'],
          sections: [{ sectionKey: 'customer_problem', runtimePath: 'framework_state.sections.customer_problem' }],
        }),
      }),
    })

    const res = await request
      .patch(`/api/v1/super-admin/runtime-control/framework-packages/${FRAMEWORK_PACKAGE_ID}`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        description: 'Updated framework package description',
        derivedFromPackageId: 'pkg-source-230',
        uiContractKey: 'vmf-ui-contract-v1',
        stateModelKey: 'vmf-state-model-v2-3-1',
        stateModelVersion: '2.3.1',
        stateModelMode: 'EXTERNAL',
      })

    expect(res.status).toBe(200)
    expect(frameworkPackage.save).toHaveBeenCalled()
    expect(res.body.data.description).toBe('Updated framework package description')
    expect(res.body.data.derivedFromPackageId).toBe('pkg-source-230')
    expect(res.body.data.stateModelKey).toBe('vmf-state-model-v2-3-1')
    expect(res.body.data.stateModelVersion).toBe('2.3.1')
    expect(res.body.data.stateModelMode).toBe('EXTERNAL')
    expect(AuditLog.createLog).toHaveBeenCalledWith(expect.objectContaining({
      action: 'FRAMEWORK_PACKAGE_UPDATED',
      resourceType: 'FrameworkPackage',
      scope: { frameworkKey: 'VMF' },
      summary: 'Super Admin updated framework package VMF 2.3.1',
      diff: expect.objectContaining({
        derivedFromPackageId: {
          from: '',
          to: 'pkg-source-230',
        },
      }),
    }))
  })

  test('PATCH /api/v1/super-admin/runtime-control/framework-packages/:packageId returns 409 when package key unique index rejects concurrent update', async () => {
    const token = await getAccessTokenForUser(makeFakeUser())
    const duplicateKeyError = new Error('Duplicate package key')
    duplicateKeyError.code = 11000
    duplicateKeyError.keyPattern = { packageKey: 1 }
    const frameworkPackage = makeFrameworkPackageDoc({
      status: 'DRAFT',
      sections: [],
      uiContractKey: '',
    })
    frameworkPackage.save = jest.fn().mockRejectedValue(duplicateKeyError)
    FrameworkPackage.findById.mockResolvedValue(frameworkPackage)
    mockFindOneSelect(null)

    const res = await request
      .patch(`/api/v1/super-admin/runtime-control/framework-packages/${FRAMEWORK_PACKAGE_ID}`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        packageKey: 'race-key',
      })

    expect(res.status).toBe(409)
    expect(res.body.error.code).toBe('CONFLICT')
    expect(res.body.error.details).toEqual(expect.objectContaining({
      field: 'packageKey',
      reason: 'FRAMEWORK_PACKAGE_KEY_CONFLICT',
    }))
  })

  test('POST /api/v1/super-admin/runtime-control/framework-packages requires external state model key and version', async () => {
    const token = await getAccessTokenForUser(makeFakeUser())

    const res = await request
      .post('/api/v1/super-admin/runtime-control/framework-packages')
      .set('Authorization', `Bearer ${token}`)
      .send({
        frameworkKey: 'VMF',
        frameworkName: 'Value Management Framework',
        version: '2.6.0',
        stateModelMode: 'EXTERNAL',
      })

    expect(res.status).toBe(422)
    expect(res.body.error.details.stateModelKey).toBe(
      'State Model key is required when State Model Mode is EXTERNAL.',
    )
    expect(res.body.error.details.stateModelVersion).toBe(
      'State Model version is required when State Model Mode is EXTERNAL.',
    )
  })

  test('PATCH /api/v1/super-admin/runtime-control/framework-packages/:packageId blocks structural edits after validation', async () => {
    const token = await getAccessTokenForUser(makeFakeUser())
    FrameworkPackage.findById.mockResolvedValue(makeFrameworkPackageDoc({ status: 'VALIDATED' }))

    const res = await request
      .patch(`/api/v1/super-admin/runtime-control/framework-packages/${FRAMEWORK_PACKAGE_ID}`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        sections: [
          {
            sectionKey: 'customer_problem',
            runtimePath: 'framework_state.sections.customer_problem',
            required: false,
            validationKeys: [],
            notes: '',
          },
        ],
      })

    expect(res.status).toBe(409)
    expect(res.body.error.details.reason).toBe('FRAMEWORK_PACKAGE_VALIDATED_STRUCTURAL_LOCKED')
    expect(res.body.error.details.fields.sections).toContain('lock structural runtime fields')
  })

  test('PATCH /api/v1/super-admin/runtime-control/framework-packages/:packageId blocks direct active package edits', async () => {
    const token = await getAccessTokenForUser(makeFakeUser())
    FrameworkPackage.findById.mockResolvedValue(makeFrameworkPackageDoc({ status: 'ACTIVE', isDefault: true }))

    const res = await request
      .patch(`/api/v1/super-admin/runtime-control/framework-packages/${FRAMEWORK_PACKAGE_ID}`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        description: 'Should require clone',
      })

    expect(res.status).toBe(409)
    expect(res.body.error.details.reason).toBe('FRAMEWORK_PACKAGE_ACTIVE_EDIT_LOCKED')
  })

  test('PATCH /api/v1/super-admin/runtime-control/framework-packages/:packageId/safe-metadata updates active display and access metadata only', async () => {
    const token = await getAccessTokenForUser(makeFakeUser())
    const frameworkPackage = makeFrameworkPackageDoc({
      status: 'ACTIVE',
      isLocked: true,
      packageName: 'VMF 2.3.1',
      description: 'Current VMF package',
      visibility: 'INTERNAL_ONLY',
      customerAccessMode: 'ALL_CUSTOMERS',
      assignedCustomerIds: [],
      lastCheckpointStatus: 'PASS',
    })
    const initialDependencyLock = frameworkPackage.dependencyLock
    const initialRuntimeVerdict = frameworkPackage.runtimeVerdict
    const initialCheckpointStatus = frameworkPackage.lastCheckpointStatus
    const rollbackSession = buildRollbackSession([frameworkPackage])
    FrameworkPackage.findById.mockResolvedValue(frameworkPackage)
    startSessionSpy.mockResolvedValueOnce(rollbackSession)

    const res = await request
      .patch(`/api/v1/super-admin/runtime-control/framework-packages/${FRAMEWORK_PACKAGE_ID}/safe-metadata`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        packageName: 'Enterprise VMF Package',
        description: 'Customer-facing VMF package',
        visibility: 'CUSTOMER_VISIBLE',
        customerAccessMode: 'SELECTED_CUSTOMERS',
        assignedCustomerIds: ['customer-123'],
      })

    expect(res.status).toBe(200)
    expect(rollbackSession.withTransaction).toHaveBeenCalled()
    expect(frameworkPackage.save).toHaveBeenCalledWith(expect.objectContaining({
      session: expect.any(Object),
    }))
    expect(res.body.data.packageName).toBe('Enterprise VMF Package')
    expect(res.body.data.description).toBe('Customer-facing VMF package')
    expect(res.body.data.visibility).toBe('CUSTOMER_VISIBLE')
    expect(res.body.data.customerAccessMode).toBe('SELECTED_CUSTOMERS')
    expect(res.body.data.assignedCustomerIds).toEqual(['customer-123'])
    expect(frameworkPackage.dependencyLock).toBe(initialDependencyLock)
    expect(frameworkPackage.runtimeVerdict).toBe(initialRuntimeVerdict)
    expect(frameworkPackage.lastCheckpointStatus).toBe(initialCheckpointStatus)
    expect(AuditLog.createLog).toHaveBeenCalledWith(expect.objectContaining({
      action: 'PACKAGE_METADATA_UPDATED',
      resourceType: 'FrameworkPackage',
      scope: { frameworkKey: 'VMF' },
      diff: {
        packageName: {
          from: 'VMF 2.3.1',
          to: 'Enterprise VMF Package',
        },
        description: {
          from: 'Current VMF package',
          to: 'Customer-facing VMF package',
        },
      },
    }), expect.objectContaining({ session: expect.any(Object) }))
    expect(AuditLog.createLog).toHaveBeenCalledWith(expect.objectContaining({
      action: 'PACKAGE_ACCESS_UPDATED',
      resourceType: 'FrameworkPackage',
      scope: { frameworkKey: 'VMF' },
      diff: {
        visibility: {
          from: 'INTERNAL_ONLY',
          to: 'CUSTOMER_VISIBLE',
        },
        customerAccessMode: {
          from: 'ALL_CUSTOMERS',
          to: 'SELECTED_CUSTOMERS',
        },
        assignedCustomerIds: {
          from: [],
          to: ['customer-123'],
          added: ['customer-123'],
          removed: [],
        },
      },
    }), expect.objectContaining({ session: expect.any(Object) }))
  })

  test('PATCH /api/v1/super-admin/runtime-control/framework-packages/:packageId/safe-metadata rolls back metadata changes when audit fails', async () => {
    const token = await getAccessTokenForUser(makeFakeUser())
    const frameworkPackage = makeFrameworkPackageDoc({
      status: 'ACTIVE',
      isLocked: true,
      packageName: 'VMF 2.3.1',
      description: 'Current VMF package',
      visibility: 'INTERNAL_ONLY',
      customerAccessMode: 'ALL_CUSTOMERS',
      assignedCustomerIds: [],
    })
    const rollbackSession = buildRollbackSession([frameworkPackage])
    FrameworkPackage.findById.mockResolvedValue(frameworkPackage)
    startSessionSpy.mockResolvedValueOnce(rollbackSession)
    AuditLog.createLog.mockImplementation(async (payload) => {
      if (payload.action === 'PACKAGE_METADATA_UPDATED') {
        throw new Error('metadata audit unavailable')
      }
      return {}
    })

    const res = await request
      .patch(`/api/v1/super-admin/runtime-control/framework-packages/${FRAMEWORK_PACKAGE_ID}/safe-metadata`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        packageName: 'Enterprise VMF Package',
        description: 'Customer-facing VMF package',
      })

    expect(res.status).toBe(500)
    expect(rollbackSession.withTransaction).toHaveBeenCalled()
    expect(frameworkPackage.save).toHaveBeenCalledWith(expect.objectContaining({
      session: expect.any(Object),
    }))
    expect(AuditLog.createLog).toHaveBeenCalledWith(expect.objectContaining({
      action: 'PACKAGE_METADATA_UPDATED',
      diff: {
        packageName: {
          from: 'VMF 2.3.1',
          to: 'Enterprise VMF Package',
        },
        description: {
          from: 'Current VMF package',
          to: 'Customer-facing VMF package',
        },
      },
    }), expect.objectContaining({ session: expect.any(Object) }))
    expect(frameworkPackage.packageName).toBe('VMF 2.3.1')
    expect(frameworkPackage.description).toBe('Current VMF package')
    expect(frameworkPackage.visibility).toBe('INTERNAL_ONLY')
    expect(frameworkPackage.customerAccessMode).toBe('ALL_CUSTOMERS')
    expect(frameworkPackage.assignedCustomerIds).toEqual([])
  })

  test('PATCH /api/v1/super-admin/runtime-control/framework-packages/:packageId/safe-metadata rolls back access changes when audit fails', async () => {
    const token = await getAccessTokenForUser(makeFakeUser())
    const frameworkPackage = makeFrameworkPackageDoc({
      status: 'ACTIVE',
      isLocked: true,
      packageName: 'VMF 2.3.1',
      description: 'Current VMF package',
      visibility: 'INTERNAL_ONLY',
      customerAccessMode: 'ALL_CUSTOMERS',
      assignedCustomerIds: [],
    })
    const rollbackSession = buildRollbackSession([frameworkPackage])
    FrameworkPackage.findById.mockResolvedValue(frameworkPackage)
    startSessionSpy.mockResolvedValueOnce(rollbackSession)
    AuditLog.createLog.mockImplementation(async (payload) => {
      if (payload.action === 'PACKAGE_ACCESS_UPDATED') {
        throw new Error('access audit unavailable')
      }
      return {}
    })

    const res = await request
      .patch(`/api/v1/super-admin/runtime-control/framework-packages/${FRAMEWORK_PACKAGE_ID}/safe-metadata`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        visibility: 'CUSTOMER_VISIBLE',
        customerAccessMode: 'SELECTED_CUSTOMERS',
        assignedCustomerIds: ['customer-123'],
      })

    expect(res.status).toBe(500)
    expect(rollbackSession.withTransaction).toHaveBeenCalled()
    expect(frameworkPackage.save).toHaveBeenCalledWith(expect.objectContaining({
      session: expect.any(Object),
    }))
    expect(AuditLog.createLog).toHaveBeenCalledWith(expect.objectContaining({
      action: 'PACKAGE_ACCESS_UPDATED',
      diff: {
        visibility: {
          from: 'INTERNAL_ONLY',
          to: 'CUSTOMER_VISIBLE',
        },
        customerAccessMode: {
          from: 'ALL_CUSTOMERS',
          to: 'SELECTED_CUSTOMERS',
        },
        assignedCustomerIds: {
          from: [],
          to: ['customer-123'],
          added: ['customer-123'],
          removed: [],
        },
      },
    }), expect.objectContaining({ session: expect.any(Object) }))
    expect(frameworkPackage.packageName).toBe('VMF 2.3.1')
    expect(frameworkPackage.description).toBe('Current VMF package')
    expect(frameworkPackage.visibility).toBe('INTERNAL_ONLY')
    expect(frameworkPackage.customerAccessMode).toBe('ALL_CUSTOMERS')
    expect(frameworkPackage.assignedCustomerIds).toEqual([])
  })

  test('PATCH /api/v1/super-admin/runtime-control/framework-packages/:packageId/safe-metadata rejects active runtime fields', async () => {
    const token = await getAccessTokenForUser(makeFakeUser())
    const frameworkPackage = makeFrameworkPackageDoc({ status: 'ACTIVE', isLocked: true })
    FrameworkPackage.findById.mockResolvedValue(frameworkPackage)

    const res = await request
      .patch(`/api/v1/super-admin/runtime-control/framework-packages/${FRAMEWORK_PACKAGE_ID}/safe-metadata`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        sections: [],
        packageName: 'Allowed field beside rejected runtime field',
      })

    expect(res.status).toBe(422)
    expect(res.body.error.code).toBe('FIELD_LOCKED_ON_ACTIVE_PACKAGE')
    expect(res.body.error.details).toEqual(expect.objectContaining({
      reason: 'FIELD_LOCKED_ON_ACTIVE_PACKAGE',
      blockedFields: ['sections'],
    }))
    expect(frameworkPackage.save).not.toHaveBeenCalled()
    expect(AuditLog.createLog).not.toHaveBeenCalled()
  })

  test('PATCH /api/v1/super-admin/runtime-control/framework-packages/:packageId/safe-metadata requires active status', async () => {
    const token = await getAccessTokenForUser(makeFakeUser())
    const frameworkPackage = makeFrameworkPackageDoc({ status: 'VALIDATED' })
    FrameworkPackage.findById.mockResolvedValue(frameworkPackage)

    const res = await request
      .patch(`/api/v1/super-admin/runtime-control/framework-packages/${FRAMEWORK_PACKAGE_ID}/safe-metadata`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        packageName: 'Validated package metadata',
      })

    expect(res.status).toBe(409)
    expect(res.body.error.details.reason).toBe('FRAMEWORK_PACKAGE_SAFE_METADATA_REQUIRES_ACTIVE')
    expect(frameworkPackage.save).not.toHaveBeenCalled()
    expect(AuditLog.createLog).not.toHaveBeenCalled()
  })

  test('GET /api/v1/super-admin/runtime-control/framework-packages/:packageId/dependencies resolves package dependencies', async () => {
    const token = await getAccessTokenForUser(makeFakeUser())
    FrameworkPackage.findById.mockResolvedValue(makeFrameworkPackageDoc({
      validationBindings: [
        {
          bindingKey: 'required-sections-on-submit',
          validationKey: 'required-sections-check',
          trigger: 'ON_SUBMIT',
          blocking: true,
          priority: 100,
          enabled: true,
        },
      ],
      workflowBindings: [
        {
          policyKey: 'vmf-submit-gate',
          executionContext: 'ON_SUBMIT',
          priority: 100,
          enabled: true,
        },
      ],
    }))
    ValidationRegistry.find.mockReturnValue(buildFrameworkRegistryLookupChain([
      {
        stableId: 'validation-required-sections-check',
        key: 'required-sections-check',
        label: 'Required Sections',
        status: 'ACTIVE',
        supportedFrameworkKeys: ['VMF'],
        packageUsable: true,
        producerSkillId: 'skill-validator',
        defaultAgentIds: ['agent-reviewer'],
        outputPath: 'validation_results.required_sections',
      },
    ]))
    WorkflowPolicy.find.mockReturnValue(buildFrameworkRegistryLookupChain([
      {
        stableId: 'policy-vmf-submit-gate',
        key: 'vmf-submit-gate',
        name: 'VMF Submit Gate',
        status: 'ACTIVE',
        frameworkKeys: ['VMF'],
        primaryAgentId: 'agent-reviewer',
        requiredSkillIds: ['skill-validator'],
        conditions: [{ path: 'framework_state.sections.customer_problem' }],
      },
    ]))
    RuntimeAgent.find.mockReturnValue(buildFrameworkRegistryLookupChain([
      {
        stableId: 'agent-reviewer',
        key: 'reviewer',
        name: 'Reviewer Agent',
        status: 'ACTIVE',
        supportedFrameworkKeys: ['VMF'],
        defaultSkillIds: ['skill-validator'],
      },
    ]))
    RuntimeSkill.find.mockReturnValue(buildFrameworkRegistryLookupChain([
      {
        stableId: 'skill-validator',
        key: 'validator',
        name: 'Validator Skill',
        status: 'ACTIVE',
        supportedFrameworkKeys: ['VMF'],
        category: 'VALIDATION',
      },
    ]))
    RuntimePathRegistry.find.mockReturnValue(buildFrameworkRegistryLookupChain([
      {
        stableId: 'path-customer-problem',
        pathKey: 'framework_state.sections.customer_problem',
        label: 'Customer Problem',
        status: 'ACTIVE',
        frameworkKeys: ['VMF'],
        scope: 'FRAMEWORK_STATE',
        category: 'SECTION',
        allowedOperations: ['READ', 'BIND'],
      },
      {
        stableId: 'path-required-sections',
        pathKey: 'validation_results.required_sections',
        label: 'Required Sections Result',
        status: 'ACTIVE',
        frameworkKeys: ['VMF'],
        scope: 'VALIDATION_RESULT',
        category: 'VALIDATION',
      },
    ]))
    UIContract.findOne.mockReturnValue({
      select: jest.fn().mockReturnValue({
        lean: jest.fn().mockResolvedValue({
          stableId: 'ui-contract-vmf-ui-contract-v1',
          uiContractKey: 'vmf-ui-contract-v1',
          name: 'VMF UI Contract',
          status: 'ACTIVE',
          versionStatus: 'ACTIVE',
          frameworkKeys: ['VMF'],
          sourcePackageVersion: '2.3.1',
          compatibilityMode: 'INHERITED_MINOR',
        }),
      }),
    })

    const res = await request
      .get(`/api/v1/super-admin/runtime-control/framework-packages/${FRAMEWORK_PACKAGE_ID}/dependencies`)
      .set('Authorization', `Bearer ${token}`)

    expect(res.status).toBe(200)
    expect(res.body.data.summary.agents).toBe(1)
    expect(res.body.data.summary.skills).toBe(1)
    expect(res.body.data.summary.validations).toBe(1)
    expect(res.body.data.summary.workflowPolicies).toBe(1)
    expect(res.body.data.uiContract.key).toBe('vmf-ui-contract-v1')
    expect(res.body.data.agents[0].key).toBe('reviewer')
    expect(res.body.data.skills[0].key).toBe('validator')
  })

  test('GET /api/v1/super-admin/runtime-control/framework-packages/:packageId/integrity returns structured checks', async () => {
    const token = await getAccessTokenForUser(makeFakeUser())
    FrameworkPackage.findById.mockResolvedValue(makeFrameworkPackageDoc({
      status: 'VALIDATED',
      packageKey: '',
      compatibleWorkflowKeys: undefined,
      defaultAgentIds: undefined,
      requiredSkillIds: undefined,
      validationConfig: undefined,
      validationRules: undefined,
      workflowPolicyConfig: undefined,
    }))
    UIContract.findOne.mockReturnValue({
      select: jest.fn().mockReturnValue({
        lean: jest.fn().mockResolvedValue({
          uiContractKey: 'vmf-ui-contract-v1',
          status: 'ACTIVE',
          versionStatus: 'ACTIVE',
          frameworkKeys: ['VMF'],
          sections: [{ sectionKey: 'customer_problem', runtimePath: 'framework_state.sections.customer_problem' }],
        }),
      }),
    })

    const res = await request
      .get(`/api/v1/super-admin/runtime-control/framework-packages/${FRAMEWORK_PACKAGE_ID}/integrity`)
      .set('Authorization', `Bearer ${token}`)

    expect(res.status).toBe(200)
    expect(res.body.data.status).toBe('FAIL')
    expect(res.body.data.checks).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          key: 'deprecated.validationConfig',
          severity: 'PASS',
          message: 'validationConfig is deprecated and not configured.',
        }),
        expect.objectContaining({
          key: 'deprecated.workflowPolicyConfig',
          severity: 'PASS',
          message: 'workflowPolicyConfig is deprecated and not configured.',
        }),
        expect.objectContaining({
          key: 'deprecated.compatibleWorkflowKeys',
          severity: 'PASS',
          message: 'compatibleWorkflowKeys is deprecated and not configured.',
        }),
        expect.objectContaining({
          key: 'deprecated.defaultAgentIds',
          severity: 'PASS',
          message: 'defaultAgentIds is deprecated and not configured.',
        }),
        expect.objectContaining({
          key: 'deprecated.requiredSkillIds',
          severity: 'PASS',
          message: 'requiredSkillIds is deprecated and not configured.',
        }),
        expect.objectContaining({
          key: 'deprecated.validationRules',
          severity: 'PASS',
          message: 'validationRules is deprecated and not configured.',
        }),
      ]),
    )
    expect(res.body.data.checks).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          key: 'packageKey.required',
          severity: 'FAIL',
          field: 'packageKey',
        }),
      ]),
    )
  })

  test('GET /api/v1/super-admin/runtime-control/framework-packages/:packageId/integrity fails on unresolved dependencies', async () => {
    const token = await getAccessTokenForUser(makeFakeUser())
    FrameworkPackage.findById.mockResolvedValue(makeFrameworkPackageDoc({
      status: 'ACTIVE',
      isDefault: true,
      validationBindings: [
        {
          bindingKey: 'governance-completeness-on-submit',
          validationKey: 'governance-completeness',
          trigger: 'ON_SUBMIT',
          blocking: true,
          priority: 100,
          enabled: true,
        },
      ],
      compatibleWorkflowKeys: undefined,
      defaultAgentIds: undefined,
      requiredSkillIds: undefined,
      validationConfig: undefined,
      validationRules: undefined,
      workflowPolicyConfig: undefined,
    }))
    ValidationRegistry.find.mockReturnValue(buildFrameworkRegistryLookupChain([
      {
        stableId: 'validation-governance-completeness',
        key: 'governance-completeness',
        label: 'Governance Completeness',
        status: 'ACTIVE',
        supportedFrameworkKeys: ['VMF'],
        packageUsable: true,
        defaultAgentIds: ['agent-vmf-governance-validator-agent'],
        passFieldPath: 'framework_state.validation.governance_completeness.is_valid',
        detailsFieldPath: 'framework_state.validation.governance_completeness.message',
      },
    ]))
    RuntimeAgent.find.mockReturnValue(buildFrameworkRegistryLookupChain([]))
    RuntimePathRegistry.find.mockReturnValue(buildFrameworkRegistryLookupChain([
      {
        stableId: 'path-customer-problem',
        pathKey: 'framework_state.sections.customer_problem',
        label: 'Customer Problem',
        status: 'ACTIVE',
        frameworkKeys: ['VMF'],
        scope: 'FRAMEWORK_STATE',
        category: 'SECTION',
        allowedOperations: ['READ', 'BIND'],
      },
    ]))
    UIContract.findOne.mockReturnValue({
      select: jest.fn().mockReturnValue({
        lean: jest.fn().mockResolvedValue({
          uiContractKey: 'vmf-ui-contract-v1',
          status: 'ACTIVE',
          versionStatus: 'ACTIVE',
          frameworkKeys: ['VMF'],
          sections: [{ sectionKey: 'customer_problem', runtimePath: 'framework_state.sections.customer_problem' }],
        }),
      }),
    })

    const res = await request
      .get(`/api/v1/super-admin/runtime-control/framework-packages/${FRAMEWORK_PACKAGE_ID}/integrity`)
      .set('Authorization', `Bearer ${token}`)

    expect(res.status).toBe(200)
    expect(res.body.data.status).toBe('FAIL')
    expect(res.body.data.summary.fail).toBeGreaterThanOrEqual(2)
    expect(res.body.data.checks).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          key: 'dependencies.agents',
          severity: 'FAIL',
          message: expect.stringContaining('agent-vmf-governance-validator-agent'),
        }),
        expect.objectContaining({
          key: 'dependencies.runtimePaths',
          severity: 'FAIL',
          message: expect.stringContaining('framework_state.validation.governance_completeness.is_valid'),
        }),
      ]),
    )
  })

  test('POST /api/v1/super-admin/runtime-control/framework-packages/:packageId/checkpoint returns checkpoint issues without promoting the package', async () => {
    const token = await getAccessTokenForUser(makeFakeUser())
    const frameworkPackage = makeFrameworkPackageDoc({
      status: 'DRAFT',
      packageKey: '',
    })
    FrameworkPackage.findById.mockResolvedValue(frameworkPackage)
    UIContract.findOne.mockReturnValue({
      select: jest.fn().mockReturnValue({
        lean: jest.fn().mockResolvedValue({
          uiContractKey: 'vmf-ui-contract-v1',
          status: 'ACTIVE',
          versionStatus: 'ACTIVE',
          frameworkKeys: ['VMF'],
          sections: [{ sectionKey: 'customer_problem', runtimePath: 'framework_state.sections.customer_problem' }],
        }),
      }),
    })

    const res = await request
      .post(`/api/v1/super-admin/runtime-control/framework-packages/${FRAMEWORK_PACKAGE_ID}/checkpoint`)
      .set('Authorization', `Bearer ${token}`)
      .send({ mode: 'FULL' })

    expect(res.status).toBe(200)
    expect(res.body.data.status).toBe('FAIL')
    expect(res.body.data.runBy).toEqual({
      id: SUPER_ADMIN_ID,
      name: 'Super Administrator',
      email: 'admin@storylineos.com',
    })
    expect(res.body.data.errors).toEqual(expect.arrayContaining([
      expect.objectContaining({
        code: 'PACKAGE_KEY_REQUIRED',
        path: 'packageKey',
      }),
    ]))
    expect(frameworkPackage.status).toBe('DRAFT')
    expect(frameworkPackage.save).not.toHaveBeenCalled()
  })

  test('POST /api/v1/super-admin/runtime-control/framework-packages/:packageId/checkpoint rejects activation mode payloads', async () => {
    const token = await getAccessTokenForUser(makeFakeUser())
    const invalidModeContract = frameworkPackageCheckpointParity.invalidCheckpointMode

    const res = await request
      .post(`/api/v1/super-admin/runtime-control/framework-packages/${FRAMEWORK_PACKAGE_ID}/checkpoint`)
      .set('Authorization', `Bearer ${token}`)
      .send({ mode: invalidModeContract.requestMode, persist: invalidModeContract.persist })

    expect(res.status).toBe(invalidModeContract.httpStatus)
    expect(res.body.error.code).toBe(invalidModeContract.errorCode)
    expect(res.body.error.details[invalidModeContract.detailsField]).toBeTruthy()
    expect(FrameworkPackage.findById).not.toHaveBeenCalled()
  })

  test('GET /api/v1/super-admin/runtime-control/framework-packages/:packageId/checkpoint/latest resolves legacy runBy ids', async () => {
    const token = await getAccessTokenForUser(makeFakeUser())
    const frameworkPackage = makeFrameworkPackageDoc({
      lastCheckpointStatus: 'PASS',
      lastCheckpointAt: new Date('2026-05-07T13:42:00.000Z'),
      lastCheckpointResult: makeCheckpointResult({ runBy: SUPER_ADMIN_ID }),
    })
    FrameworkPackage.findById.mockResolvedValue(frameworkPackage)

    const res = await request
      .get(`/api/v1/super-admin/runtime-control/framework-packages/${FRAMEWORK_PACKAGE_ID}/checkpoint/latest`)
      .set('Authorization', `Bearer ${token}`)

    expect(res.status).toBe(200)
    expect(res.body.data.runBy).toEqual({
      id: SUPER_ADMIN_ID,
      name: 'Super Administrator',
      email: 'admin@storylineos.com',
    })
  })

  test('GET /api/v1/super-admin/runtime-control/framework-packages/:packageId/checkpoint/latest degrades when legacy runBy user is missing', async () => {
    const token = await getAccessTokenForUser(makeFakeUser())
    const legacyRunById = '507f1f77bcf86cd799439099'
    const frameworkPackage = makeFrameworkPackageDoc({
      lastCheckpointStatus: 'PASS',
      lastCheckpointAt: new Date('2026-05-07T13:42:00.000Z'),
      lastCheckpointResult: makeCheckpointResult({ runBy: legacyRunById }),
    })
    FrameworkPackage.findById.mockResolvedValue(frameworkPackage)

    const res = await request
      .get(`/api/v1/super-admin/runtime-control/framework-packages/${FRAMEWORK_PACKAGE_ID}/checkpoint/latest`)
      .set('Authorization', `Bearer ${token}`)

    expect(res.status).toBe(200)
    expect(res.body.data.runBy).toEqual({ id: legacyRunById })
  })

  test('GET /api/v1/super-admin/runtime-control/framework-packages/:packageId/checkpoint/latest degrades when legacy runBy lookup fails', async () => {
    const token = await getAccessTokenForUser(makeFakeUser())
    const legacyRunById = '507f1f77bcf86cd799439099'
    User.findById.mockImplementation((userId) => {
      if (userId === SUPER_ADMIN_ID) return buildUserQueryChain(makeFakeUser())
      if (userId === legacyRunById) return buildUserQueryChain(new Error('lookup failed'), { reject: true })
      return buildUserQueryChain(null)
    })
    const frameworkPackage = makeFrameworkPackageDoc({
      lastCheckpointStatus: 'PASS',
      lastCheckpointAt: new Date('2026-05-07T13:42:00.000Z'),
      lastCheckpointResult: makeCheckpointResult({ runBy: legacyRunById }),
    })
    FrameworkPackage.findById.mockResolvedValue(frameworkPackage)

    const res = await request
      .get(`/api/v1/super-admin/runtime-control/framework-packages/${FRAMEWORK_PACKAGE_ID}/checkpoint/latest`)
      .set('Authorization', `Bearer ${token}`)

    expect(res.status).toBe(200)
    expect(res.body.data.runBy).toEqual({ id: legacyRunById })
  })

  test('GET /api/v1/super-admin/runtime-control/framework-packages/:packageId/checkpoint/latest skips invalid legacy runBy ids', async () => {
    const token = await getAccessTokenForUser(makeFakeUser())
    const frameworkPackage = makeFrameworkPackageDoc({
      lastCheckpointStatus: 'PASS',
      lastCheckpointAt: new Date('2026-05-07T13:42:00.000Z'),
      lastCheckpointResult: makeCheckpointResult({ runBy: 'legacy-runner' }),
    })
    FrameworkPackage.findById.mockResolvedValue(frameworkPackage)

    const res = await request
      .get(`/api/v1/super-admin/runtime-control/framework-packages/${FRAMEWORK_PACKAGE_ID}/checkpoint/latest`)
      .set('Authorization', `Bearer ${token}`)

    expect(res.status).toBe(200)
    expect(res.body.data.runBy).toEqual({ id: 'legacy-runner' })
  })

  test('GET /api/v1/super-admin/runtime-control/framework-packages/:packageId/checkpoint/latest tolerates missing runBy on legacy records', async () => {
    const token = await getAccessTokenForUser(makeFakeUser())
    const frameworkPackage = makeFrameworkPackageDoc({
      lastCheckpointStatus: 'PASS',
      lastCheckpointAt: new Date('2026-05-07T13:42:00.000Z'),
      lastCheckpointResult: makeCheckpointResult({ runBy: null }),
      activatedBy: null,
      updatedBy: null,
    })
    FrameworkPackage.findById.mockResolvedValue(frameworkPackage)

    const res = await request
      .get(`/api/v1/super-admin/runtime-control/framework-packages/${FRAMEWORK_PACKAGE_ID}/checkpoint/latest`)
      .set('Authorization', `Bearer ${token}`)

    expect(res.status).toBe(200)
    expect(res.body.data.runBy).toBeNull()
  })

  test('GET /api/v1/super-admin/runtime-control/framework-packages/:packageId/checkpoint/latest treats imported locks without checkpoint results as not run', async () => {
    const token = await getAccessTokenForUser(makeFakeUser())
    const frameworkPackage = makeFrameworkPackageDoc({
      status: 'DRAFT',
      lastCheckpointStatus: 'PASS',
      lastCheckpointAt: new Date('2026-05-07T13:42:00.000Z'),
      lastCheckpointResult: null,
      dependencyLock: {
        status: 'PASS',
        packageKey: 'vmf-2-3-1',
        packageVersion: '2.3.1',
        references: [
          {
            collectionKey: 'RuntimePathRegistry',
            id: 'path-customer-problem',
            key: 'framework_state.sections.customer_problem',
            status: 'ACTIVE',
            issues: [],
          },
        ],
      },
    })
    FrameworkPackage.findById.mockResolvedValue(frameworkPackage)

    const res = await request
      .get(`/api/v1/super-admin/runtime-control/framework-packages/${FRAMEWORK_PACKAGE_ID}/checkpoint/latest`)
      .set('Authorization', `Bearer ${token}`)

    expect(res.status).toBe(200)
    expect(res.body.data.status).toBe('NOT_RUN')
    expect(res.body.data.timestamp).toBeNull()
    expect(res.body.data.runBy).toBeNull()
    expect(res.body.data.summary.resolvedReferences).toBe(1)
    expect(res.body.data.dependencyLockPreview.status).toBe('PASS')
  })

  test('FrameworkPackage model clears checkpoint fields on new imported documents without checkpoint results', async () => {
    const checkpointAt = new Date('2026-05-07T13:42:00.000Z')
    const frameworkPackage = new FrameworkPackage({
      frameworkKey: 'VMF',
      frameworkName: 'Value Management Framework',
      version: '2.3.1',
      packageKey: 'vmf-2-3-1',
      packageName: 'VMF 2.3.1',
      packageScope: 'SYSTEM',
      packageType: 'STANDARD',
      status: 'DRAFT',
      createdBy: SUPER_ADMIN_ID,
      updatedBy: SUPER_ADMIN_ID,
      lastCheckpointStatus: 'PASS',
      lastCheckpointAt: checkpointAt,
      lastCheckpointResult: null,
    })

    await expect(frameworkPackage.validate()).resolves.toBeUndefined()

    expect(frameworkPackage.lastCheckpointResult).toBeNull()
    expect(frameworkPackage.lastCheckpointStatus).toBeNull()
    expect(frameworkPackage.lastCheckpointAt).toBeNull()
  })

  test('FrameworkPackage model clears checkpoint fields when an existing checkpoint result is explicitly cleared', async () => {
    const checkpointAt = new Date('2026-05-07T13:42:00.000Z')
    const frameworkPackage = FrameworkPackage.hydrate({
      _id: FRAMEWORK_PACKAGE_ID,
      frameworkKey: 'VMF',
      frameworkName: 'Value Management Framework',
      version: '2.3.1',
      packageKey: 'vmf-2-3-1',
      packageName: 'VMF 2.3.1',
      packageScope: 'SYSTEM',
      packageType: 'STANDARD',
      status: 'DRAFT',
      createdBy: SUPER_ADMIN_ID,
      updatedBy: SUPER_ADMIN_ID,
      lastCheckpointStatus: 'PASS',
      lastCheckpointAt: checkpointAt,
      lastCheckpointResult: makeCheckpointResult(),
    })

    frameworkPackage.lastCheckpointResult = null
    await expect(frameworkPackage.validate()).resolves.toBeUndefined()

    expect(frameworkPackage.lastCheckpointResult).toBeNull()
    expect(frameworkPackage.lastCheckpointStatus).toBeNull()
    expect(frameworkPackage.lastCheckpointAt).toBeNull()
  })

  test('POST /api/v1/super-admin/runtime-control/framework-packages/:packageId/validate returns 422 for checkpoint failures without promoting the package', async () => {
    const token = await getAccessTokenForUser(makeFakeUser())
    const frameworkPackage = makeFrameworkPackageDoc({
      status: 'DRAFT',
      packageKey: '',
      updatedBy: NON_ADMIN_ID,
    })
    FrameworkPackage.findById.mockResolvedValue(frameworkPackage)
    UIContract.findOne.mockReturnValue({
      select: jest.fn().mockReturnValue({
        lean: jest.fn().mockResolvedValue({
          uiContractKey: 'vmf-ui-contract-v1',
          status: 'ACTIVE',
          versionStatus: 'ACTIVE',
          frameworkKeys: ['VMF'],
          sections: [{ sectionKey: 'customer_problem', runtimePath: 'framework_state.sections.customer_problem' }],
        }),
      }),
    })

    const res = await request
      .post(`/api/v1/super-admin/runtime-control/framework-packages/${FRAMEWORK_PACKAGE_ID}/validate`)
      .set('Authorization', `Bearer ${token}`)

    expect(res.status).toBe(422)
    expect(res.body.error.code).toBe('VALIDATION_FAILED')
    expect(res.body.error.checkpoint.status).toBe('FAIL')
    expect(res.body.error.checkpoint.dependencyGraph).toBeUndefined()
    expect(res.body.error.checkpoint.passedChecks).toBeUndefined()
    expect(frameworkPackage.status).toBe('DRAFT')
    expect(frameworkPackage.updatedBy.toString()).toBe(NON_ADMIN_ID)
    expect(frameworkPackage.lastCheckpointStatus).toBe('FAIL')
    expect(frameworkPackage.save).toHaveBeenCalled()
    expect(AuditLog.createLog).not.toHaveBeenCalledWith(expect.objectContaining({
      action: 'FRAMEWORK_PACKAGE_VALIDATED',
    }))
    expect(AuditLog.createLog).toHaveBeenCalledWith(expect.objectContaining({
      action: 'CHECKPOINT_FAILED',
      isSystemEvent: true,
      systemEventType: 'CHECKPOINT_FAILED',
      eventCategory: 'VALIDATION',
      eventSeverity: 'HIGH',
      checksum: expect.any(String),
    }))
    expect(AuditLog.createLog).toHaveBeenCalledWith(expect.objectContaining({
      action: 'VALIDATION_FAILED',
      isSystemEvent: true,
      systemEventType: 'VALIDATION_FAILED',
      eventCategory: 'VALIDATION',
      eventSeverity: 'HIGH',
      checksum: expect.any(String),
    }))
  })

  test('POST /api/v1/super-admin/runtime-control/framework-packages/:packageId/validate promotes a passing package and stores the checkpoint', async () => {
    const token = await getAccessTokenForUser(makeFakeUser())
    const frameworkPackage = makeFrameworkPackageDoc({
      status: 'DRAFT',
    })
    FrameworkPackage.findById.mockResolvedValue(frameworkPackage)
    UIContract.findOne.mockReturnValue({
      select: jest.fn().mockReturnValue({
        lean: jest.fn().mockResolvedValue({
          stableId: 'ui-contract-vmf-ui-contract-v1',
          uiContractKey: 'vmf-ui-contract-v1',
          name: 'VMF UI Contract',
          status: 'ACTIVE',
          versionStatus: 'ACTIVE',
          frameworkKeys: ['VMF'],
          sections: [{ sectionKey: 'customer_problem', runtimePath: 'framework_state.sections.customer_problem' }],
        }),
      }),
    })

    const res = await request
      .post(`/api/v1/super-admin/runtime-control/framework-packages/${FRAMEWORK_PACKAGE_ID}/validate`)
      .set('Authorization', `Bearer ${token}`)

    expect(res.status).toBe(200)
    expect(res.body.data.package.status).toBe('VALIDATED')
    expect(res.body.data.checkpoint.status).toBe('PASS')
    expect(res.body.data.checkpoint.runBy).toEqual({
      id: SUPER_ADMIN_ID,
      name: 'Super Administrator',
      email: 'admin@storylineos.com',
    })
    expect(frameworkPackage.status).toBe('VALIDATED')
    expect(frameworkPackage.lastCheckpointStatus).toBe('PASS')
    expect(frameworkPackage.lastCheckpointResult.status).toBe('PASS')
    expect(frameworkPackage.lastCheckpointResult.runBy).toEqual({
      id: SUPER_ADMIN_ID,
      name: 'Super Administrator',
      email: 'admin@storylineos.com',
    })
    expect(frameworkPackage.dependencyLock.references.length).toBeGreaterThan(0)
    expect(AuditLog.createLog).toHaveBeenCalledWith(expect.objectContaining({
      action: 'FRAMEWORK_PACKAGE_VALIDATED',
      resourceType: 'FrameworkPackage',
      auditSchemaVersion: 2,
      signatureVersion: 2,
      isSystemEvent: true,
      systemEventType: 'PACKAGE_VALIDATED',
      eventCategory: 'PACKAGE',
      eventSeverity: 'HIGH',
      frameworkKey: 'VMF',
      frameworkVersion: '2.3.1',
      packageKey: 'vmf-2-3-1',
      dependencyGraph: expect.objectContaining({
        status: 'PASS',
        referenceCount: expect.any(Number),
        references: expect.any(Array),
      }),
      snapshot: expect.objectContaining({
        package: expect.objectContaining({
          frameworkKey: 'VMF',
          frameworkVersion: '2.3.1',
          packageKey: 'vmf-2-3-1',
          status: 'VALIDATED',
        }),
        dependencyLock: expect.any(Object),
      }),
      checksum: expect.any(String),
      diff: expect.objectContaining({
        lastCheckpointStatus: expect.objectContaining({
          to: 'PASS',
        }),
        lastCheckpointResult: expect.objectContaining({
          to: expect.not.objectContaining({
            dependencyGraph: expect.anything(),
          }),
        }),
      }),
    }), expect.objectContaining({ session: expect.any(Object) }))
    expect(AuditLog.createLog).toHaveBeenCalledWith(expect.objectContaining({
      action: 'VALIDATION_STARTED',
      isSystemEvent: true,
      systemEventType: 'VALIDATION_STARTED',
      eventCategory: 'VALIDATION',
      eventSeverity: 'INFO',
      frameworkKey: 'VMF',
      frameworkVersion: '2.3.1',
      packageKey: 'vmf-2-3-1',
    }))
    expect(AuditLog.createLog).toHaveBeenCalledWith(expect.objectContaining({
      action: 'CHECKPOINT_PASSED',
      isSystemEvent: true,
      systemEventType: 'CHECKPOINT_PASSED',
      eventCategory: 'VALIDATION',
      eventSeverity: 'HIGH',
      dependencyGraph: expect.objectContaining({
        status: 'PASS',
      }),
      checksum: expect.any(String),
    }), expect.objectContaining({ session: expect.any(Object) }))
    expect(AuditLog.createLog).toHaveBeenCalledWith(expect.objectContaining({
      action: 'VALIDATION_PASSED',
      isSystemEvent: true,
      systemEventType: 'VALIDATION_PASSED',
      eventCategory: 'VALIDATION',
      eventSeverity: 'HIGH',
      dependencyGraph: expect.objectContaining({
        status: 'PASS',
      }),
      checksum: expect.any(String),
    }), expect.objectContaining({ session: expect.any(Object) }))
    expect(AuditLog.createLog.mock.calls.map(([payload]) => payload.action)).toEqual([
      'VALIDATION_STARTED',
      'CHECKPOINT_PASSED',
      'VALIDATION_PASSED',
      'FRAMEWORK_PACKAGE_VALIDATED',
    ])
  })

  test('POST /api/v1/super-admin/runtime-control/framework-packages/:packageId/validate fails closed when governance audit evidence cannot persist', async () => {
    const token = await getAccessTokenForUser(makeFakeUser())
    const frameworkPackage = makeFrameworkPackageDoc({
      status: 'DRAFT',
    })
    const initialStatus = frameworkPackage.status
    const initialCheckpointStatus = frameworkPackage.lastCheckpointStatus
    const rollbackSession = buildRollbackSession([frameworkPackage])
    FrameworkPackage.findById.mockResolvedValue(frameworkPackage)
    startSessionSpy.mockResolvedValueOnce(rollbackSession)
    UIContract.findOne.mockReturnValue({
      select: jest.fn().mockReturnValue({
        lean: jest.fn().mockResolvedValue({
          stableId: 'ui-contract-vmf-ui-contract-v1',
          uiContractKey: 'vmf-ui-contract-v1',
          name: 'VMF UI Contract',
          status: 'ACTIVE',
          versionStatus: 'ACTIVE',
          frameworkKeys: ['VMF'],
          sections: [{ sectionKey: 'customer_problem', runtimePath: 'framework_state.sections.customer_problem' }],
        }),
      }),
    })
    AuditLog.createLog.mockImplementation(async (payload) => {
      if (payload.action === 'FRAMEWORK_PACKAGE_VALIDATED') {
        throw new Error('governance audit unavailable')
      }
      return {}
    })

    const res = await request
      .post(`/api/v1/super-admin/runtime-control/framework-packages/${FRAMEWORK_PACKAGE_ID}/validate`)
      .set('Authorization', `Bearer ${token}`)

    expect(res.status).toBe(500)
    expect(rollbackSession.withTransaction).toHaveBeenCalled()
    expect(frameworkPackage.status).toBe(initialStatus)
    expect(frameworkPackage.lastCheckpointStatus).toBe(initialCheckpointStatus)
    expect(AuditLog.createLog).toHaveBeenCalledWith(expect.objectContaining({
      action: 'FRAMEWORK_PACKAGE_VALIDATED',
      isSystemEvent: true,
      systemEventType: 'PACKAGE_VALIDATED',
    }), expect.objectContaining({ session: expect.any(Object) }))
  })

  const runValidationWithFailingGovernanceAudit = async (failingAction) => {
    const token = await getAccessTokenForUser(makeFakeUser())
    const frameworkPackage = makeFrameworkPackageDoc({
      status: 'DRAFT',
    })
    const initialStatus = frameworkPackage.status
    const initialCheckpointStatus = frameworkPackage.lastCheckpointStatus
    const rollbackSession = buildRollbackSession([frameworkPackage])
    FrameworkPackage.findById.mockResolvedValue(frameworkPackage)
    startSessionSpy.mockResolvedValueOnce(rollbackSession)
    UIContract.findOne.mockReturnValue({
      select: jest.fn().mockReturnValue({
        lean: jest.fn().mockResolvedValue({
          stableId: 'ui-contract-vmf-ui-contract-v1',
          uiContractKey: 'vmf-ui-contract-v1',
          name: 'VMF UI Contract',
          status: 'ACTIVE',
          versionStatus: 'ACTIVE',
          frameworkKeys: ['VMF'],
          sections: [{ sectionKey: 'customer_problem', runtimePath: 'framework_state.sections.customer_problem' }],
        }),
      }),
    })
    AuditLog.createLog.mockImplementation(async (payload) => {
      if (payload.action === failingAction) {
        throw new Error(`${failingAction} audit unavailable`)
      }
      return {}
    })

    const res = await request
      .post(`/api/v1/super-admin/runtime-control/framework-packages/${FRAMEWORK_PACKAGE_ID}/validate`)
      .set('Authorization', `Bearer ${token}`)

    return {
      res,
      frameworkPackage,
      rollbackSession,
      initialStatus,
      initialCheckpointStatus,
      auditActions: AuditLog.createLog.mock.calls.map(([payload]) => payload.action),
    }
  }

  test('POST /api/v1/super-admin/runtime-control/framework-packages/:packageId/validate fails closed when CHECKPOINT_PASSED audit cannot persist', async () => {
    const {
      res,
      frameworkPackage,
      rollbackSession,
      initialStatus,
      initialCheckpointStatus,
      auditActions,
    } = await runValidationWithFailingGovernanceAudit('CHECKPOINT_PASSED')

    expect(res.status).toBe(500)
    expect(rollbackSession.withTransaction).toHaveBeenCalled()
    expect(auditActions).toEqual([
      'VALIDATION_STARTED',
      'CHECKPOINT_PASSED',
    ])
    expect(frameworkPackage.status).toBe(initialStatus)
    expect(frameworkPackage.lastCheckpointStatus).toBe(initialCheckpointStatus)
  })

  test('POST /api/v1/super-admin/runtime-control/framework-packages/:packageId/validate fails closed when VALIDATION_PASSED audit cannot persist', async () => {
    const {
      res,
      frameworkPackage,
      rollbackSession,
      initialStatus,
      initialCheckpointStatus,
      auditActions,
    } = await runValidationWithFailingGovernanceAudit('VALIDATION_PASSED')

    expect(res.status).toBe(500)
    expect(rollbackSession.withTransaction).toHaveBeenCalled()
    expect(auditActions).toEqual([
      'VALIDATION_STARTED',
      'CHECKPOINT_PASSED',
      'VALIDATION_PASSED',
    ])
    expect(frameworkPackage.status).toBe(initialStatus)
    expect(frameworkPackage.lastCheckpointStatus).toBe(initialCheckpointStatus)
  })

  test('GET /api/v1/super-admin/runtime-control/framework-packages/:packageId/audit returns scoped audit events', async () => {
    const token = await getAccessTokenForUser(makeFakeUser())
    FrameworkPackage.findById.mockResolvedValue(makeFrameworkPackageDoc())
    AuditLog.find.mockReturnValue(buildFrameworkPackageQueryChain([
      {
        _id: '707f1f77bcf86cd799439099',
        ts: '2026-05-01T10:00:00.000Z',
        actorUserId: { _id: SUPER_ADMIN_ID, name: 'Super Administrator' },
        action: 'FRAMEWORK_PACKAGE_UPDATED',
        resourceType: 'FrameworkPackage',
        resourceId: FRAMEWORK_PACKAGE_ID,
        diff: { description: { from: 'Old', to: 'New' } },
      },
    ]))
    AuditLog.countDocuments.mockResolvedValue(1)

    const res = await request
      .get(`/api/v1/super-admin/runtime-control/framework-packages/${FRAMEWORK_PACKAGE_ID}/audit`)
      .set('Authorization', `Bearer ${token}`)

    expect(res.status).toBe(200)
    expect(res.body.data[0].action).toBe('FRAMEWORK_PACKAGE_UPDATED')
    expect(res.body.meta.totalCount).toBe(1)
  })

  test('GET /api/v1/super-admin/runtime-control/framework-packages/:packageId/diff/:version returns honest scaffold', async () => {
    const token = await getAccessTokenForUser(makeFakeUser())
    FrameworkPackage.findById.mockResolvedValue(makeFrameworkPackageDoc())

    const res = await request
      .get(`/api/v1/super-admin/runtime-control/framework-packages/${FRAMEWORK_PACKAGE_ID}/diff/2.3.0`)
      .set('Authorization', `Bearer ${token}`)

    expect(res.status).toBe(501)
    expect(res.body.error.code).toBe('FRAMEWORK_PACKAGE_DIFF_NOT_AVAILABLE')
    expect(res.body.error.details.requestedVersion).toBe('2.3.0')
  })

  test('POST /api/v1/super-admin/runtime-control/framework-packages/:packageId/activate rejects non-validated packages', async () => {
    const token = await getAccessTokenForUser(makeFakeUser())
    FrameworkPackage.findById.mockReturnValue(buildCertificationPackageQuery(makeFrameworkPackageDoc({ certificationFixture: true,
      status: 'DRAFT',
    })))

    const res = await request
      .post(`/api/v1/super-admin/runtime-control/framework-packages/${FRAMEWORK_PACKAGE_ID}/activate`)
      .set('Authorization', `Bearer ${token}`)

    expect(res.status).toBe(409)
    expect(res.body.error.details.reason).toBe('FRAMEWORK_PACKAGE_ACTIVATION_REQUIRES_VALIDATED')
  })

  test.each([null, 'false', 0])('POST activation rejects ACTIVE packages with non-boolean false default state (%s)', async (isDefault) => {
    const token = await getAccessTokenForUser(makeFakeUser())
    FrameworkPackage.findById.mockReturnValue(buildCertificationPackageQuery({
      _id: FRAMEWORK_PACKAGE_ID,
      status: 'ACTIVE',
      isDefault,
    }))

    const res = await request
      .post(`/api/v1/super-admin/runtime-control/framework-packages/${FRAMEWORK_PACKAGE_ID}/activate`)
      .set('Authorization', `Bearer ${token}`)

    expect(res.status).toBe(409)
    expect(res.body.error.details.reason).toBe('FRAMEWORK_PACKAGE_ACTIVATION_REQUIRES_VALIDATED')
  })

  test('POST /api/v1/super-admin/runtime-control/framework-packages/:packageId/activate enforces runtime package readiness', async () => {
    const token = await getAccessTokenForUser(makeFakeUser())
    FrameworkPackage.findById.mockReturnValue(buildCertificationPackageQuery(makeFrameworkPackageDoc({ certificationFixture: true,
      status: 'VALIDATED',
      uiContractKey: '',
    })))

    const res = await request
      .post(`/api/v1/super-admin/runtime-control/framework-packages/${FRAMEWORK_PACKAGE_ID}/activate`)
      .set('Authorization', `Bearer ${token}`)

    expect(res.status).toBe(422)
    expect(res.body.error.details.uiContractKey).toBe(
      'UI Contract is required before validation when sections are configured.',
    )
  })

  test('GET /api/v1/super-admin/runtime-control/runtime-activation/packages/:packageId/readiness returns activation readiness', async () => {
    const token = await getAccessTokenForUser(makeFakeUser())
    FrameworkPackage.findById.mockReturnValue(buildCertificationPackageQuery(makeFrameworkPackageDoc({ certificationFixture: true,
      status: 'VALIDATED',
      lastCheckpointStatus: 'PASS',
    })))

    const res = await request
      .get(`/api/v1/super-admin/runtime-control/runtime-activation/packages/${FRAMEWORK_PACKAGE_ID}/readiness`)
      .set('Authorization', `Bearer ${token}`)

    expect(res.status).toBe(200)
    expect(res.body.data).toEqual(expect.objectContaining({
      ready: true,
      status: runtimeActivationParity.readinessReady.status,
      dependencyLockState: runtimeActivationParity.readinessReady.dependencyLockState,
    }))
    expect(res.body.data.runtimeVerdict).toEqual(expect.objectContaining({
      result: runtimeActivationParity.readinessReady.runtimeVerdictResult,
    }))
  })

  test('GET runtime activation readiness allows an active non-default package', async () => {
    const token = await getAccessTokenForUser(makeFakeUser())
    FrameworkPackage.findById.mockReturnValue(buildCertificationPackageQuery(makeFrameworkPackageDoc({ certificationFixture: true,
      status: 'ACTIVE',
      isDefault: false,
      lastCheckpointStatus: 'PASS',
    })))

    const res = await request
      .get(`/api/v1/super-admin/runtime-control/runtime-activation/packages/${FRAMEWORK_PACKAGE_ID}/readiness`)
      .set('Authorization', `Bearer ${token}`)

    expect(res.status).toBe(200)
    expect(res.body.data.ready).toBe(true)
    expect(res.body.data.requirements).toEqual(expect.arrayContaining([
      expect.objectContaining({
        key: 'packageStatus', status: 'PASS',
        reason: runtimeActivationParity.packageStatusEligibility.activeNonDefault.reason,
      }),
    ]))
  })

  test('GET runtime activation readiness blocks the current active default package', async () => {
    const token = await getAccessTokenForUser(makeFakeUser())
    FrameworkPackage.findById.mockReturnValue(buildCertificationPackageQuery(makeFrameworkPackageDoc({ certificationFixture: true,
      status: 'ACTIVE',
      isDefault: true,
      lastCheckpointStatus: 'PASS',
    })))

    const res = await request
      .get(`/api/v1/super-admin/runtime-control/runtime-activation/packages/${FRAMEWORK_PACKAGE_ID}/readiness`)
      .set('Authorization', `Bearer ${token}`)

    expect(res.status).toBe(200)
    expect(res.body.data.ready).toBe(false)
    expect(res.body.data.blockingReasons).toContain(
      runtimeActivationParity.packageStatusEligibility.activeDefault.reason,
    )
  })

  test('GET /api/v1/super-admin/runtime-control/runtime-activation/packages/:packageId/readiness accepts package keys', async () => {
    const token = await getAccessTokenForUser(makeFakeUser())
    FrameworkPackage.findOne.mockReturnValueOnce(buildCertificationPackageQuery(makeFrameworkPackageDoc({ certificationFixture: true,
      status: 'VALIDATED',
      lastCheckpointStatus: 'PASS',
      packageKey: 'vmf-2-3-1',
    })))

    const res = await request
      .get('/api/v1/super-admin/runtime-control/runtime-activation/packages/vmf-2-3-1/readiness')
      .set('Authorization', `Bearer ${token}`)

    expect(res.status).toBe(200)
    expect(FrameworkPackage.findById).not.toHaveBeenCalled()
    expect(FrameworkPackage.findOne).toHaveBeenCalledWith({ packageKey: 'vmf-2-3-1' })
    expect(res.body.data.ready).toBe(true)
  })

  test('GET /api/v1/super-admin/runtime-control/runtime-activation/packages/:packageId/readiness accepts PASS_WITH_WARNINGS checkpoint evidence', async () => {
    const token = await getAccessTokenForUser(makeFakeUser())
    FrameworkPackage.findById.mockReturnValue(buildCertificationPackageQuery(makeFrameworkPackageDoc({ certificationFixture: true,
      status: 'VALIDATED',
      lastCheckpointStatus: 'PASS_WITH_WARNINGS',
    })))

    const res = await request
      .get(`/api/v1/super-admin/runtime-control/runtime-activation/packages/${FRAMEWORK_PACKAGE_ID}/readiness`)
      .set('Authorization', `Bearer ${token}`)

    expect(res.status).toBe(200)
    expect(res.body.data.ready).toBe(true)
    expect(res.body.data.checkpointStatus).toBe('PASS_WITH_WARNINGS')
    expect(res.body.data.requirements).toEqual(expect.arrayContaining([
      expect.objectContaining({
        key: 'checkpoint',
        status: 'PASS',
        reason: 'RUNTIME_CHECKPOINT_READY',
      }),
    ]))
  })

  test('POST /api/v1/super-admin/runtime-control/framework-packages/:packageId/activate rejects missing runtime validation verdict', async () => {
    const token = await getAccessTokenForUser(makeFakeUser())
    FrameworkPackage.findById.mockReturnValue(buildCertificationPackageQuery(makeFrameworkPackageDoc({ certificationFixture: true,
      status: 'VALIDATED',
      runtimeVerdict: null,
    })))
    UIContract.findOne.mockReturnValue(buildCertifiedUIContractQuery())

    const res = await request
      .post(`/api/v1/super-admin/runtime-control/framework-packages/${FRAMEWORK_PACKAGE_ID}/activate`)
      .set('Authorization', `Bearer ${token}`)

    expect(res.status).toBe(runtimeActivationParity.readinessBlockedRuntimeVerdictMissing.httpStatus)
    expect(res.body.error.code).toBe(runtimeActivationParity.readinessBlockedRuntimeVerdictMissing.errorCode)
    expect(res.body.error.details.reason).toBe(
      runtimeActivationParity.readinessBlockedRuntimeVerdictMissing.reason,
    )
  })

  test('POST /api/v1/super-admin/runtime-control/framework-packages/:packageId/activate rejects blocked runtime validation verdict', async () => {
    const token = await getAccessTokenForUser(makeFakeUser())
    FrameworkPackage.findById.mockReturnValue(buildCertificationPackageQuery(makeFrameworkPackageDoc({ certificationFixture: true,
      status: 'VALIDATED',
      runtimeVerdict: {
        validationId: 'rvl-vmf-blocked',
        auditId: 'rvl-vmf-blocked',
        status: 'FAIL',
        result: 'BLOCK',
        mode: 'STRICT',
        lastValidatedAt: new Date('2026-05-07T13:45:00.000Z'),
        auditPersisted: true,
        dependencyLockState: 'LOCKED',
        blockingIssues: 1,
        warnings: 0,
      },
    })))
    UIContract.findOne.mockReturnValue(buildCertifiedUIContractQuery())

    const res = await request
      .post(`/api/v1/super-admin/runtime-control/framework-packages/${FRAMEWORK_PACKAGE_ID}/activate`)
      .set('Authorization', `Bearer ${token}`)

    expect(res.status).toBe(runtimeActivationParity.readinessBlockedRuntimeVerdictBlocked.httpStatus)
    expect(res.body.error.code).toBe(runtimeActivationParity.readinessBlockedRuntimeVerdictBlocked.errorCode)
    expect(res.body.error.details.reason).toBe(
      runtimeActivationParity.readinessBlockedRuntimeVerdictBlocked.reason,
    )
  })

  test('GET /api/v1/super-admin/runtime-control/runtime-activation/packages/:packageId/readiness blocks uncertified runtime validation verdicts', async () => {
    const token = await getAccessTokenForUser(makeFakeUser())
    const frameworkPackage = makeFrameworkPackageDoc({ certificationFixture: true,
      _id: FRAMEWORK_PACKAGE_ID,
      status: 'VALIDATED',
      runtimeVerdict: {
        validationId: 'rvl-vmf-2-3-1',
        auditId: 'rvl-vmf-2-3-1',
        status: 'PASS',
        result: 'ALLOW',
        mode: 'STRICT',
        lastValidatedAt: new Date('2026-05-07T13:45:00.000Z'),
        auditPersisted: false,
        dependencyLockState: 'LOCKED',
      },
    })

    installCertifiedPackageLookups(frameworkPackage)

    const res = await request
      .get(`/api/v1/super-admin/runtime-control/runtime-activation/packages/${FRAMEWORK_PACKAGE_ID}/readiness`)
      .set('Authorization', `Bearer ${token}`)

    expect(res.status).toBe(200)
    expect(res.body.data.ready).toBe(false)
    expect(res.body.data.blockingReasons).toContain(
      runtimeActivationParity.readinessBlockedRuntimeVerdictNotCertified.reason,
    )
  })

  test('GET /api/v1/super-admin/runtime-control/runtime-activation/packages/:packageId/readiness allows later operational timestamps when the certification binding is unchanged', async () => {
    const token = await getAccessTokenForUser(makeFakeUser())
    const frameworkPackage = makeFrameworkPackageDoc({ certificationFixture: true,
      _id: FRAMEWORK_PACKAGE_ID,
      status: 'VALIDATED',
      updatedAt: new Date('2026-05-07T14:00:00.000Z'),
      lastCheckpointStatus: 'PASS',
      lastCheckpointAt: new Date('2026-05-07T14:00:00.000Z'),
      lastCheckpointResult: { id: 'operational-checkpoint', status: 'PASS', timestamp: new Date('2026-05-07T14:00:00.000Z') },
    })

    installCertifiedPackageLookups(frameworkPackage)

    const res = await request
      .get(`/api/v1/super-admin/runtime-control/runtime-activation/packages/${FRAMEWORK_PACKAGE_ID}/readiness`)
      .set('Authorization', `Bearer ${token}`)

    expect(res.status).toBe(200)
    expect(res.body.data.ready).toBe(true)
    expect(res.body.data.runtimeVerdict.stale).toBe(false)
    expect(res.body.data.requirements).toEqual(expect.arrayContaining([
      expect.objectContaining({ key: 'runtimeVerdict', status: 'PASS' }),
      expect.objectContaining({ key: 'certificationBinding', status: 'PASS' }),
    ]))
  })

  test('POST /api/v1/super-admin/runtime-control/framework-packages/:packageId/activate rejects missing dependency lock evidence', async () => {
    const token = await getAccessTokenForUser(makeFakeUser())
    FrameworkPackage.findById.mockReturnValue(buildCertificationPackageQuery(makeFrameworkPackageDoc({ certificationFixture: true,
      status: 'VALIDATED',
      dependencyLock: null,
    })))
    UIContract.findOne.mockReturnValue(buildCertifiedUIContractQuery())

    const res = await request
      .post(`/api/v1/super-admin/runtime-control/framework-packages/${FRAMEWORK_PACKAGE_ID}/activate`)
      .set('Authorization', `Bearer ${token}`)

    expect(res.status).toBe(runtimeActivationParity.readinessBlockedDependencyLockMissing.httpStatus)
    expect(res.body.error.code).toBe(runtimeActivationParity.readinessBlockedDependencyLockMissing.errorCode)
    expect(res.body.error.details.reason).toBe(
      runtimeActivationParity.readinessBlockedDependencyLockMissing.reason,
    )
    expect(res.body.error.details.readiness.dependencyLockState).toBe(
      runtimeActivationParity.readinessBlockedDependencyLockMissing.dependencyLockState,
    )
  })

  const mockActiveUIContractLookup = (frameworkPackage) => {
    UIContract.findOne.mockReturnValue(buildCertifiedUIContractQuery(frameworkPackage))
  }

  const runActivationWithFailingGovernanceAudit = async (failingAction) => {
    const token = await getAccessTokenForUser(makeFakeUser())
    const frameworkPackage = makeFrameworkPackageDoc({ certificationFixture: true,
      _id: FRAMEWORK_PACKAGE_ID,
      status: 'VALIDATED',
    })
    const rollbackSession = buildRollbackSession([frameworkPackage])

    installCertifiedPackageLookups(frameworkPackage)
    FrameworkPackage.find.mockReturnValue({
      session: jest.fn().mockResolvedValue([]),
    })
    mockActiveUIContractLookup(frameworkPackage)
    startSessionSpy.mockResolvedValueOnce(rollbackSession)
    AuditLog.createLog.mockImplementation(async (payload) => {
      if (payload.action === failingAction) {
        throw new Error(`${failingAction} audit unavailable`)
      }
      return {}
    })

    const res = await request
      .post(`/api/v1/super-admin/runtime-control/framework-packages/${FRAMEWORK_PACKAGE_ID}/activate`)
      .set('Authorization', `Bearer ${token}`)

    return {
      res,
      frameworkPackage,
      rollbackSession,
      auditActions: AuditLog.createLog.mock.calls.map(([payload]) => payload.action),
    }
  }

  test.each(['approved', 'withdrawn', 'unregistered'])('mounted v2 activation checks %s catalogue', async scenario => {
    const approved = scenario !== 'withdrawn'
    const { default: Activation } = await import('../models/KnowledgePackActivation.js')
    const { default: Version } = await import('../models/KnowledgePackVersion.js')
    const { buildCanonicalJson } = await import('../services/governanceAudit/checksumService.js')
    const { captureInstalledDiscoveryPolicy, discoveryPolicySnapshot, inspectInstalledDiscoveryPolicy } =
      await import('../services/discoveryPolicyContract.js')
    const token = await getAccessTokenForUser(makeFakeUser())
    const base = makeFrameworkPackageDoc({ _id: FRAMEWORK_PACKAGE_ID, status: 'VALIDATED' })
    const policy = makePostLockDiscoveryPolicyV2Fixture()
    const { frameworkKey, packageKey, version } = base
    Object.assign(policy.postLockDiscoveryPolicy.effectiveScope, {
      frameworkKeys: [frameworkKey], packageKeys: [packageKey], packageVersions: [version],
    })
    if (scenario === 'unregistered') policy.postLockDiscoveryPolicy.references[0].resultContractVersion = 'unknown'
    const content = buildCanonicalJson(policy)
    policy.cataloguePin = {
      activationId: 'ss050-test-only-activation', versionId: 'ss050-test-only-version',
      contentHash: 'sha256:' + createHash('sha256').update(content).digest('hex'),
    }
    const catalogueRow = { packType: 'VALIDATION_EVIDENCE', packKey: 'ss050-test-only' }
    const activationLookup = jest.spyOn(Activation, 'findOne').mockImplementation(() => buildSessionQueryChain(catalogueRow))
    const versionLookup = jest.spyOn(Version, 'findOne').mockImplementation(() => buildSessionQueryChain({ content }))
    const activationFence = jest.spyOn(Activation, 'updateOne').mockResolvedValue({ matchedCount: 1 })
    const versionFence = jest.spyOn(Version, 'updateOne').mockResolvedValue({ matchedCount: 1 })
    const previousHydrate = FrameworkPackage.hydrate
    const path = '/api/v1/super-admin/runtime-control/framework-packages/' + FRAMEWORK_PACKAGE_ID
    try {
      base.discoveryPolicy = policy
      const report = await inspectInstalledDiscoveryPolicy(base)
      const capture = scenario === 'unregistered' ? {} : captureInstalledDiscoveryPolicy(base, report)
      const frameworkPackage = makeFrameworkPackageDoc({
        certificationFixture: true, _id: FRAMEWORK_PACKAGE_ID, status: 'VALIDATED', discoveryPolicy: policy,
        dependencyLock: { ...base.toObject().dependencyLock, ...discoveryPolicySnapshot(policy), ...capture },
      })
      installCertifiedPackageLookups(frameworkPackage)
      FrameworkPackage.find.mockReturnValue({ session: jest.fn().mockResolvedValue([]) })
      UIContract.findOne.mockReturnValue(buildCertifiedUIContractQuery(frameworkPackage))
      if (!approved) versionLookup.mockImplementation(() => buildSessionQueryChain(null))

      const result = await request.post(path + '/activate').set('Authorization', 'Bearer ' + token)
      expect(activationLookup).toHaveBeenCalledWith(expect.objectContaining({
        status: 'ACTIVE', scopeType: 'PACKAGE', frameworkKey, packageKey, packageVersion: version, ...policy.cataloguePin,
      }))
      expect(versionLookup).toHaveBeenCalledWith(expect.objectContaining({
        status: { $in: ['VALIDATED', 'ACTIVE'] }, reviewStatus: 'APPROVED', versionId: policy.cataloguePin.versionId,
      }))
      const auditActions = AuditLog.createLog.mock.calls.map(([entry]) => entry.action)
      if (scenario !== 'approved') {
        expect(result.status).toBe(422)
        expect(result.body.error.checkpoint).toMatchObject({ status: 'FAIL' })
        expect(frameworkPackage.status).toBe('VALIDATED')
        expect(frameworkPackage.save).not.toHaveBeenCalled()
        expect(RuntimeActivationSnapshot.create).not.toHaveBeenCalled()
        expect(activationFence).not.toHaveBeenCalled()
        expect(versionFence).not.toHaveBeenCalled()
        expect(auditActions).not.toContain('FRAMEWORK_PACKAGE_ACTIVATED')
        return
      }

      expect(result.status).toBe(200)
      expect(activationFence).toHaveBeenCalledWith(expect.objectContaining({ status: 'ACTIVE', ...policy.cataloguePin }),
        { $inc: { __v: 1 } }, expect.objectContaining({ session: expect.any(Object) }))
      expect(versionFence).toHaveBeenCalledWith(expect.objectContaining({ reviewStatus: 'APPROVED', content }),
        { $inc: { __v: 1 } }, expect.objectContaining({ session: expect.any(Object) }))
      expect(frameworkPackage.status).toBe('ACTIVE')
      expect(frameworkPackage.save).toHaveBeenCalledWith(expect.objectContaining({ session: expect.any(Object) }))
      expect(auditActions).toContain('FRAMEWORK_PACKAGE_ACTIVATED')
      FrameworkPackage.findById.mockResolvedValue(frameworkPackage)
      const lock = await request.get(path + '/dependency-lock').set('Authorization', 'Bearer ' + token)
      expect(lock.status).toBe(200)
      expect(lock.body.data).toMatchObject({ ...discoveryPolicySnapshot(policy), ...capture })
      expect(result.body.meta.runtimeActivation.activationSnapshot.dependencySnapshotHash).toBe(lock.body.data.snapshotHash)
    } finally {
      activationLookup.mockRestore()
      versionLookup.mockRestore()
      activationFence.mockRestore()
      versionFence.mockRestore()
      FrameworkPackage.hydrate = previousHydrate
    }
  })

  test('POST /api/v1/super-admin/runtime-control/framework-packages/:packageId/activate activates a validated package and clears the previous default pointer', async () => {
    const token = await getAccessTokenForUser(makeFakeUser())
    const frameworkPackage = makeFrameworkPackageDoc({ certificationFixture: true,
      _id: FRAMEWORK_PACKAGE_ID,
      status: 'VALIDATED',
    })
    const activePackage = makeFrameworkPackageDoc({
      _id: ACTIVE_FRAMEWORK_PACKAGE_ID,
      version: '2.3.0',
      packageKey: '',
      status: 'ACTIVE',
      isDefault: true,
    })

    installCertifiedPackageLookups(frameworkPackage)
    FrameworkPackage.find.mockReturnValue({
      session: jest.fn().mockResolvedValue([activePackage]),
    })
    UIContract.findOne.mockReturnValue(buildCertifiedUIContractQuery(frameworkPackage))

    const res = await request
      .post(`/api/v1/super-admin/runtime-control/framework-packages/${FRAMEWORK_PACKAGE_ID}/activate`)
      .set('Authorization', `Bearer ${token}`)

    expect(res.status).toBe(200)
    expect(frameworkPackage.save).toHaveBeenCalled()
    expect(activePackage.save).not.toHaveBeenCalled()
    expect(FrameworkPackage.updateOne).toHaveBeenCalledWith(
      { _id: activePackage._id },
      {
        $set: expect.objectContaining({
          isDefault: false,
          updatedBy: SUPER_ADMIN_ID,
        }),
      },
      expect.objectContaining({ runValidators: false }),
    )
    expect(FrameworkPackage.updateOne.mock.calls[0][1].$set).not.toHaveProperty('status')
    expect(frameworkPackage.status).toBe('ACTIVE')
    expect(frameworkPackage.isDefault).toBe(true)
    expect(RuntimeDeployment.findOne).toHaveBeenCalledWith(expect.objectContaining({
      frameworkKey: 'VMF',
      packageId: frameworkPackage._id,
      tenantScope: 'GLOBAL',
      deploymentMode: 'PRODUCTION',
      status: runtimeActivationParity.activationResult.deploymentStatus,
    }))
    expect(RuntimeActivationSnapshot.create).toHaveBeenCalledWith([
      expect.objectContaining({
        activationId: expect.any(String),
        deploymentId: expect.stringMatching(/^deployment-vmf-global-production-/),
        dependencySnapshotId: 'dep-lock-vmf-2-3-1',
        dependencySnapshotHash: frameworkPackage.dependencyLock.snapshotHash,
        certificationBinding: frameworkPackage.runtimeVerdict.certificationBinding.toObject(),
        packageStatusAtActivation: 'VALIDATED',
        activationStatus: runtimeActivationParity.activationResult.activationStatus,
        runtimeVerdictResult: runtimeActivationParity.readinessReady.runtimeVerdictResult,
        tenantScope: runtimeActivationParity.activationResult.tenantScope,
        deploymentMode: runtimeActivationParity.activationResult.deploymentMode,
      }),
    ], expect.objectContaining({ session: expect.any(Object) }))
    expect(RuntimeDeployment.create).toHaveBeenCalledWith([
      expect.objectContaining({
        status: runtimeActivationParity.activationResult.deploymentStatus,
        tenantScope: runtimeActivationParity.activationResult.tenantScope,
        deploymentMode: runtimeActivationParity.activationResult.deploymentMode,
      }),
    ], expect.objectContaining({ session: expect.any(Object) }))
    expect(res.body.meta.runtimeActivation.activationSnapshot).toEqual(expect.objectContaining({
      id: expect.any(String),
      activationId: expect.any(String),
      deploymentId: expect.stringMatching(/^deployment-vmf-global-production-/),
      dependencySnapshotId: 'dep-lock-vmf-2-3-1',
      dependencySnapshotHash: frameworkPackage.dependencyLock.snapshotHash,
      certificationBinding: frameworkPackage.runtimeVerdict.certificationBinding.toObject(),
      activationStatus: runtimeActivationParity.activationResult.activationStatus,
    }))
    expect(res.body.meta.runtimeActivation.deployment).toEqual(expect.objectContaining({
      id: expect.any(String),
      status: runtimeActivationParity.activationResult.deploymentStatus,
    }))
    expect(AuditLog.createLog).toHaveBeenCalledWith(expect.objectContaining({
      action: 'FRAMEWORK_PACKAGE_ACTIVATED',
      resourceType: 'FrameworkPackage',
      auditSchemaVersion: 2,
      signatureVersion: 2,
      isSystemEvent: true,
      systemEventType: 'PACKAGE_ACTIVATED',
      eventCategory: 'PACKAGE',
      eventSeverity: 'CRITICAL',
      frameworkKey: 'VMF',
      frameworkVersion: '2.3.1',
      packageKey: 'vmf-2-3-1',
      dependencyGraph: expect.objectContaining({
        status: 'PASS',
        referenceCount: expect.any(Number),
      }),
      snapshot: expect.objectContaining({
        package: expect.objectContaining({
          frameworkKey: 'VMF',
          frameworkVersion: '2.3.1',
          packageKey: 'vmf-2-3-1',
          status: 'ACTIVE',
        }),
        runtimeActivation: expect.objectContaining({
          activationId: expect.any(String),
          deploymentId: expect.any(String),
        }),
      }),
      checksum: expect.any(String),
      scope: { frameworkKey: 'VMF' },
      summary: 'Super Admin activated framework package VMF 2.3.1',
      diff: expect.objectContaining({
        previousActivePackageIds: [ACTIVE_FRAMEWORK_PACKAGE_ID],
        runtimeActivation: expect.objectContaining({
          runtimeVerdictResult: runtimeActivationParity.readinessReady.runtimeVerdictResult,
        }),
      }),
    }), expect.objectContaining({ session: expect.any(Object) }))
    expect(AuditLog.createLog).toHaveBeenCalledWith(expect.objectContaining({
      action: 'RUNTIME_ACTIVATION_COMPLETED',
      isSystemEvent: true,
      systemEventType: 'RUNTIME_ACTIVATION_COMPLETED',
      eventCategory: 'RUNTIME',
      eventSeverity: 'CRITICAL',
      checksum: expect.any(String),
    }), expect.objectContaining({ session: expect.any(Object) }))
    expect(AuditLog.createLog).toHaveBeenCalledWith(expect.objectContaining({
      action: 'RUNTIME_DEPLOYMENT_REGISTERED',
      isSystemEvent: true,
      systemEventType: 'RUNTIME_DEPLOYMENT_REGISTERED',
      eventCategory: 'RUNTIME',
      eventSeverity: 'HIGH',
      checksum: expect.any(String),
    }), expect.objectContaining({ session: expect.any(Object) }))

    const activationAuditPayloads = AuditLog.createLog.mock.calls
      .map(([payload]) => payload)
      .filter((payload) => [
        'FRAMEWORK_PACKAGE_ACTIVATED',
        'RUNTIME_ACTIVATION_COMPLETED',
        'RUNTIME_DEPLOYMENT_REGISTERED',
      ].includes(payload.action))
    const sharedChecksum = activationAuditPayloads[0]?.checksum

    expect(activationAuditPayloads).toHaveLength(3)
    expect(activationAuditPayloads.map((payload) => payload.checksum)).toEqual([
      sharedChecksum,
      sharedChecksum,
      sharedChecksum,
    ])
  })

  test('POST activation reactivates an active non-default package with truthful status provenance', async () => {
    const token = await getAccessTokenForUser(makeFakeUser())
    const frameworkPackage = makeFrameworkPackageDoc({ certificationFixture: true,
      _id: FRAMEWORK_PACKAGE_ID,
      status: 'ACTIVE',
      isDefault: false,
    })
    const currentDefault = makeFrameworkPackageDoc({
      _id: ACTIVE_FRAMEWORK_PACKAGE_ID,
      version: '2.3.2',
      packageKey: '',
      status: 'ACTIVE',
      isDefault: true,
    })
    installCertifiedPackageLookups(frameworkPackage)
    FrameworkPackage.find.mockReturnValue({ session: jest.fn().mockResolvedValue([currentDefault]) })
    UIContract.findOne.mockReturnValue(buildCertifiedUIContractQuery(frameworkPackage))

    const res = await request
      .post(`/api/v1/super-admin/runtime-control/framework-packages/${FRAMEWORK_PACKAGE_ID}/activate`)
      .set('Authorization', `Bearer ${token}`)

    expect(res.status).toBe(200)
    expect(frameworkPackage.isDefault).toBe(true)
    expect(RuntimeActivationSnapshot.create).toHaveBeenCalledWith([
      expect.objectContaining({
        packageId: frameworkPackage._id,
        packageStatusAtActivation: 'ACTIVE',
        activationStatus: 'ACTIVE',
      }),
    ], expect.objectContaining({ session: expect.any(Object) }))
  })

  test('GET /api/v1/super-admin/runtime-control/runtime-activation/packages/:packageId/history includes resolved deployment identifiers', async () => {
    const token = await getAccessTokenForUser(makeFakeUser())
    const activationId = 'activation-vmf-2-3-1-history'
    const deploymentId = 'deployment-vmf-global-production-history'
    const deploymentQuery = buildFrameworkPackageQueryChain([
      {
        _id: '707f1f77bcf86cd799439301',
        activationId,
        deploymentId,
        status: runtimeActivationParity.activationResult.deploymentStatus,
      },
    ])

    RuntimeActivationSnapshot.find.mockReturnValue(buildFrameworkPackageQueryChain([
      {
        _id: '707f1f77bcf86cd799439201',
        activationId,
        packageId: FRAMEWORK_PACKAGE_ID,
        packageKey: 'vmf-2-3-1',
        frameworkKey: 'VMF',
        frameworkVersion: '2.3.1',
        activationStatus: runtimeActivationParity.activationResult.activationStatus,
        dependencySnapshotId: 'dep-lock-vmf-2-3-1',
        dependencySnapshotHash: 'sha256-dep-lock-vmf-2-3-1',
      },
    ]))
    RuntimeDeployment.find.mockReturnValue(deploymentQuery)

    const res = await request
      .get(`/api/v1/super-admin/runtime-control/runtime-activation/packages/${FRAMEWORK_PACKAGE_ID}/history`)
      .set('Authorization', `Bearer ${token}`)

    expect(res.status).toBe(200)
    expect(RuntimeDeployment.find).toHaveBeenCalledWith({ activationId: { $in: [activationId] } })
    expect(deploymentQuery.sort).toHaveBeenCalledWith({ createdAt: -1 })
    expect(res.body.data).toEqual([
      expect.objectContaining({
        id: '707f1f77bcf86cd799439201',
        activationId,
        deploymentId,
        deploymentStatus: runtimeActivationParity.activationResult.deploymentStatus,
        dependencySnapshotId: 'dep-lock-vmf-2-3-1',
        dependencySnapshotHash: 'sha256-dep-lock-vmf-2-3-1',
      }),
    ])
  })

  test('GET /api/v1/super-admin/runtime-control/runtime-activation/packages/:packageId/history accepts package keys', async () => {
    const token = await getAccessTokenForUser(makeFakeUser())
    RuntimeActivationSnapshot.find.mockReturnValue(buildFrameworkPackageQueryChain([]))

    const res = await request
      .get('/api/v1/super-admin/runtime-control/runtime-activation/packages/vmf-2-3-1/history')
      .set('Authorization', `Bearer ${token}`)

    expect(res.status).toBe(200)
    expect(RuntimeActivationSnapshot.find).toHaveBeenCalledWith({ packageKey: 'vmf-2-3-1' })
    expect(RuntimeDeployment.find).not.toHaveBeenCalled()
    expect(res.body.data).toEqual([])
  })

  test('buildDependencyLockSnapshot rejects invalid lockedAt values instead of creating a wall-clock snapshot id', () => {
    expect(() => frameworkPackageController.buildDependencyLockSnapshot({
      frameworkPackage: {
        frameworkKey: 'VMF',
        packageKey: 'vmf-2-3-1',
        version: '2.3.1',
      },
      dependencies: {},
      actorUserId: SUPER_ADMIN_ID,
      lockedAt: 'not-a-valid-date',
      status: 'PASS',
    })).toThrow(/buildDependencyLockSnapshot: invalid lockedAt value: not-a-valid-date/)
  })

  test('POST /api/v1/super-admin/runtime-control/framework-packages/:packageId/activate fails closed when PACKAGE_ACTIVATED audit cannot persist', async () => {
    const { res, frameworkPackage, rollbackSession, auditActions } =
      await runActivationWithFailingGovernanceAudit('FRAMEWORK_PACKAGE_ACTIVATED')

    expect(res.status).toBe(500)
    expect(rollbackSession.withTransaction).toHaveBeenCalled()
    expect(auditActions).toEqual(['FRAMEWORK_PACKAGE_ACTIVATED'])
    expect(frameworkPackage.status).toBe('VALIDATED')
    expect(frameworkPackage.isDefault).toBe(false)
    expect(frameworkPackage.activatedAt).toBeNull()
    expect(frameworkPackage.activatedBy).toBeNull()
  })

  test('POST /api/v1/super-admin/runtime-control/framework-packages/:packageId/activate fails closed when RUNTIME_ACTIVATION_COMPLETED audit cannot persist', async () => {
    const { res, frameworkPackage, rollbackSession, auditActions } =
      await runActivationWithFailingGovernanceAudit('RUNTIME_ACTIVATION_COMPLETED')

    expect(res.status).toBe(500)
    expect(rollbackSession.withTransaction).toHaveBeenCalled()
    expect(auditActions).toEqual([
      'FRAMEWORK_PACKAGE_ACTIVATED',
      'RUNTIME_ACTIVATION_COMPLETED',
    ])
    expect(frameworkPackage.status).toBe('VALIDATED')
    expect(frameworkPackage.isDefault).toBe(false)
    expect(frameworkPackage.activatedAt).toBeNull()
    expect(frameworkPackage.activatedBy).toBeNull()
  })

  test('POST /api/v1/super-admin/runtime-control/framework-packages/:packageId/activate fails closed when RUNTIME_DEPLOYMENT_REGISTERED audit cannot persist', async () => {
    const { res, frameworkPackage, rollbackSession, auditActions } =
      await runActivationWithFailingGovernanceAudit('RUNTIME_DEPLOYMENT_REGISTERED')

    expect(res.status).toBe(500)
    expect(rollbackSession.withTransaction).toHaveBeenCalled()
    expect(auditActions).toEqual([
      'FRAMEWORK_PACKAGE_ACTIVATED',
      'RUNTIME_ACTIVATION_COMPLETED',
      'RUNTIME_DEPLOYMENT_REGISTERED',
    ])
    expect(frameworkPackage.status).toBe('VALIDATED')
    expect(frameworkPackage.isDefault).toBe(false)
    expect(frameworkPackage.activatedAt).toBeNull()
    expect(frameworkPackage.activatedBy).toBeNull()
  })

  test('POST /api/v1/super-admin/runtime-control/framework-packages/:packageId/activate leaves other package deployments active for version selection', async () => {
    const token = await getAccessTokenForUser(makeFakeUser())
    const frameworkPackage = makeFrameworkPackageDoc({ certificationFixture: true,
      _id: FRAMEWORK_PACKAGE_ID,
      status: 'VALIDATED',
    })
    const activePackage = makeFrameworkPackageDoc({
      _id: ACTIVE_FRAMEWORK_PACKAGE_ID,
      version: '2.3.0',
      packageKey: 'vmf-2-3-0',
      status: 'ACTIVE',
      isDefault: true,
    })

    installCertifiedPackageLookups(frameworkPackage)
    FrameworkPackage.find.mockReturnValue({
      session: jest.fn().mockResolvedValue([activePackage]),
    })
    RuntimeDeployment.findOne.mockReturnValue(buildSessionQueryChain(null))
    UIContract.findOne.mockReturnValue(buildCertifiedUIContractQuery(frameworkPackage))

    const res = await request
      .post(`/api/v1/super-admin/runtime-control/framework-packages/${FRAMEWORK_PACKAGE_ID}/activate`)
      .set('Authorization', `Bearer ${token}`)

    expect(res.status).toBe(200)
    expect(RuntimeDeployment.findOne).toHaveBeenCalledWith(expect.objectContaining({
      frameworkKey: 'VMF',
      packageId: frameworkPackage._id,
      tenantScope: 'GLOBAL',
      deploymentMode: 'PRODUCTION',
      status: runtimeActivationParity.activationResult.deploymentStatus,
    }))
    expect(res.body.meta.runtimeActivation.readiness.requirements).toEqual(expect.arrayContaining([
      expect.objectContaining({
        key: 'activeDeployment',
        status: 'PASS',
        reason: 'RUNTIME_DEPLOYMENT_NO_CONFLICT',
      }),
    ]))
    expect(res.body.meta.runtimeActivation.readiness.supersedesDeploymentId).toBeNull()
    expect(res.body.meta.runtimeActivation.supersededDeployment).toBeNull()
    expect(RuntimeDeployment.updateOne).not.toHaveBeenCalled()
    expect(RuntimeActivationSnapshot.updateOne).not.toHaveBeenCalled()
    expect(FrameworkPackage.updateOne).toHaveBeenCalledWith(
      { _id: activePackage._id },
      {
        $set: expect.objectContaining({
          isDefault: false,
          updatedBy: SUPER_ADMIN_ID,
        }),
      },
      expect.objectContaining({ runValidators: false }),
    )
    expect(FrameworkPackage.updateOne.mock.calls[0][1].$set).not.toHaveProperty('status')
  })

  test('POST /api/v1/super-admin/runtime-control/framework-packages/:packageId/activate supersedes the previous runtime deployment record for the same package', async () => {
    const token = await getAccessTokenForUser(makeFakeUser())
    const frameworkPackage = makeFrameworkPackageDoc({ certificationFixture: true,
      _id: FRAMEWORK_PACKAGE_ID,
      status: 'VALIDATED',
    })
    const previousDeployment = {
      _id: '707f1f77bcf86cd799439010',
      deploymentId: 'deployment-vmf-global-production-previous',
      activationId: 'activation-vmf-2-3-0-previous',
      packageId: FRAMEWORK_PACKAGE_ID,
      frameworkKey: 'VMF',
      status: 'ACTIVE',
      tenantScope: 'GLOBAL',
      deploymentMode: 'PRODUCTION',
    }

    installCertifiedPackageLookups(frameworkPackage)
    FrameworkPackage.find.mockReturnValue({
      session: jest.fn().mockResolvedValue([]),
    })
    RuntimeDeployment.findOne.mockReturnValue(buildSessionQueryChain(previousDeployment))
    UIContract.findOne.mockReturnValue(buildCertifiedUIContractQuery(frameworkPackage))

    const res = await request
      .post(`/api/v1/super-admin/runtime-control/framework-packages/${FRAMEWORK_PACKAGE_ID}/activate`)
      .set('Authorization', `Bearer ${token}`)

    expect(res.status).toBe(200)
    expect(RuntimeDeployment.findOne).toHaveBeenCalledWith(expect.objectContaining({
      frameworkKey: 'VMF',
      packageId: frameworkPackage._id,
      tenantScope: 'GLOBAL',
      deploymentMode: 'PRODUCTION',
      status: runtimeActivationParity.activationResult.deploymentStatus,
    }))
    expect(res.body.meta.runtimeActivation.readiness.requirements).toEqual(expect.arrayContaining([
      expect.objectContaining({
        key: 'activeDeployment',
        status: 'WARN',
        reason: runtimeActivationParity.supersession.readinessReason,
      }),
    ]))
    expect(res.body.meta.runtimeActivation.readiness.supersedesDeploymentId).toBe(previousDeployment.deploymentId)
    expect(res.body.meta.runtimeActivation.supersededDeployment).toEqual(expect.objectContaining({
      deploymentId: previousDeployment.deploymentId,
    }))
    expect(RuntimeDeployment.updateOne).toHaveBeenCalledWith(
      { _id: previousDeployment._id },
      {
        $set: expect.objectContaining({
          status: runtimeActivationParity.supersession.previousDeploymentStatus,
          supersededByDeploymentId: expect.stringMatching(/^deployment-vmf-global-production-/),
        }),
      },
      expect.objectContaining({ session: expect.any(Object) }),
    )
    expect(RuntimeActivationSnapshot.updateOne).toHaveBeenCalledWith(
      { activationId: previousDeployment.activationId },
      {
        $set: expect.objectContaining({
          activationStatus: runtimeActivationParity.supersession.previousActivationStatus,
          supersededByActivationId: expect.stringMatching(/^activation-vmf-2-3-1-/),
        }),
      },
      expect.objectContaining({ session: expect.any(Object) }),
    )
    expect(RuntimeDeployment.create).toHaveBeenCalledWith([
      expect.objectContaining({
        deploymentId: expect.not.stringMatching(/^deployment-vmf-global-production$/),
        status: runtimeActivationParity.activationResult.deploymentStatus,
      }),
    ], expect.objectContaining({ session: expect.any(Object) }))
  })

  test('POST /api/v1/super-admin/runtime-control/framework-packages/:packageId/activate reports concurrent runtime activation conflicts as 409', async () => {
    const token = await getAccessTokenForUser(makeFakeUser())
    const frameworkPackage = makeFrameworkPackageDoc({ certificationFixture: true,
      _id: FRAMEWORK_PACKAGE_ID,
      status: 'VALIDATED',
    })

    installCertifiedPackageLookups(frameworkPackage)
    FrameworkPackage.find.mockReturnValue({
      session: jest.fn().mockResolvedValue([]),
    })
    RuntimeDeployment.create.mockRejectedValueOnce({
      code: 11000,
      keyPattern: { deploymentId: 1 },
    })
    UIContract.findOne.mockReturnValue(buildCertifiedUIContractQuery(frameworkPackage))

    const res = await request
      .post(`/api/v1/super-admin/runtime-control/framework-packages/${FRAMEWORK_PACKAGE_ID}/activate`)
      .set('Authorization', `Bearer ${token}`)

    expect(res.status).toBe(runtimeActivationParity.concurrentConflict.httpStatus)
    expect(res.body.error.code).toBe(runtimeActivationParity.concurrentConflict.errorCode)
    expect(res.body.error.details.reason).toBe(runtimeActivationParity.concurrentConflict.reason)
  })

  test('POST /api/v1/super-admin/runtime-control/framework-packages/:packageId/activate records empty previous active ids for first activation', async () => {
    const token = await getAccessTokenForUser(makeFakeUser())
    const frameworkPackage = makeFrameworkPackageDoc({ certificationFixture: true,
      _id: FRAMEWORK_PACKAGE_ID,
      status: 'VALIDATED',
    })

    installCertifiedPackageLookups(frameworkPackage)
    FrameworkPackage.find.mockReturnValue({
      session: jest.fn().mockResolvedValue([]),
    })
    UIContract.findOne.mockReturnValue(buildCertifiedUIContractQuery(frameworkPackage))

    const res = await request
      .post(`/api/v1/super-admin/runtime-control/framework-packages/${FRAMEWORK_PACKAGE_ID}/activate`)
      .set('Authorization', `Bearer ${token}`)

    expect(res.status).toBe(200)
    expect(FrameworkPackage.updateOne).not.toHaveBeenCalled()
    expect(frameworkPackage.status).toBe('ACTIVE')
    expect(frameworkPackage.isDefault).toBe(true)
    expect(AuditLog.createLog).toHaveBeenCalledWith(expect.objectContaining({
      action: 'FRAMEWORK_PACKAGE_ACTIVATED',
      resourceType: 'FrameworkPackage',
      scope: { frameworkKey: 'VMF' },
      diff: expect.objectContaining({
        previousActivePackageIds: [],
      }),
    }), expect.objectContaining({ session: expect.any(Object) }))
  })
})
