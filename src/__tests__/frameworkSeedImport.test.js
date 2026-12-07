import fs from 'fs'
import os from 'os'
import path from 'path'
import { execFile } from 'child_process'
import { fileURLToPath } from 'url'
import { promisify } from 'util'
import { createHash } from 'node:crypto'
import { gunzipSync } from 'node:zlib'
import { afterAll, afterEach, beforeAll, describe, expect, jest, test } from '@jest/globals'
import mongoose from 'mongoose'
import RuntimeSupportAsset from '../models/RuntimeSupportAsset.js'
import {
  buildImportUpdatePayload,
  importRecord,
  importFrameworkSeed,
  loadSeedBundle,
  parseArgs,
  readConformanceAudit,
  resolveSeedPack,
  validateCrossReferences,
  validateDealModeExclusionGuard,
  validateReasoningArtefactMatrix,
  validateReasoningArtefactMatrixFile,
  validateWithMongoose,
} from '../scripts/importFrameworkSeed.js'

const execFileAsync = promisify(execFile)
const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)
const apiRoot = path.resolve(__dirname, '../..')
const workspaceRoot = path.resolve(apiRoot, '..')
const seedDir = path.resolve(workspaceRoot, 'docs/seed-data')
const importScript = path.resolve(apiRoot, 'src/scripts/importFrameworkSeed.js')
const r3SeedDir = path.resolve(seedDir, 'vmf-v3-1-1-rkm-r3-action-alignment')
let historicalSeedRoot, v312SeedDir, v312AmendedSeedDir, v316SeedDir
const executionStatusPathKey = 'framework_state.runtime.execution_status'
const sectionSkillBindingMatrix = Object.freeze({
  'framework_state.sections.customer_context': 'skill-customer-context-interpreter',
  'framework_state.sections.strategic_objectives': 'skill-strategic-objective-modeller',
  'framework_state.sections.current_state_assessment': 'skill-current-state-diagnoser',
  'framework_state.sections.stakeholder_register': 'skill-stakeholder-register-builder',
  'framework_state.sections.evidence_register': 'skill-evidence-register-curator',
  'framework_state.sections.output_requirements': 'skill-output-requirements-capturer',
})

jest.setTimeout(30_000)

const tempRoots = new Set()

const removeHistoricalSeedRoot = () => {
  if (!historicalSeedRoot) return
  const root = historicalSeedRoot
  historicalSeedRoot = undefined
  fs.rmSync(root, { recursive: true, force: true })
}

beforeAll(() => {
  const compressed = fs.readFileSync(path.join(__dirname, 'fixtures/framework-seed-compatibility/historical-seeds.json.gz'))
  const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex')
  if (sha256(compressed) !== '0c91f57e256b05746805daa6e1425e042546668aff739ddde34f0bd15c05e709') {
    throw new Error('Historical seed fixture archive changed.')
  }
  const fixture = JSON.parse(gunzipSync(compressed).toString('utf8'))
  const packs = new Set(['v312', 'v312Amended', 'v316']), paths = new Set()
  if (fixture.format !== 'exact-historical-seed-fixtures.v1' || fixture.files.length !== 888) {
    throw new Error('Historical seed fixture inventory changed.')
  }
  const files = fixture.files.map((entry) => {
    const key = `${entry.pack}/${entry.path}`
    if (!packs.has(entry.pack) || typeof entry.path !== 'string' || /[\\:]/.test(entry.path)
      || entry.path.split('/').some((part) => !part || part === '.' || part === '..') || paths.has(key)) {
      throw new Error('Historical seed fixture path is invalid.')
    }
    paths.add(key)
    const bytes = Buffer.from(entry.base64, 'base64')
    if (bytes.length !== entry.bytes || sha256(bytes) !== entry.sha256) throw new Error('Historical seed fixture bytes changed.')
    return { key, bytes }
  })
  historicalSeedRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'framework-seed-history-'))
  try {
    for (const { key, bytes } of files) {
      const target = path.resolve(historicalSeedRoot, key)
      if (!target.startsWith(`${historicalSeedRoot}${path.sep}`)) throw new Error('Historical fixture escaped its test root.')
      fs.mkdirSync(path.dirname(target), { recursive: true })
      fs.writeFileSync(target, bytes, { flag: 'wx' })
    }
    v312SeedDir = path.join(historicalSeedRoot, 'v312')
    v312AmendedSeedDir = path.join(historicalSeedRoot, 'v312Amended')
    v316SeedDir = path.join(historicalSeedRoot, 'v316')
  } catch (error) {
    removeHistoricalSeedRoot()
    throw error
  }
})

afterAll(removeHistoricalSeedRoot)

const createTempRoot = (prefix) => {
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), prefix))
  tempRoots.add(tempRoot)
  return tempRoot
}

afterEach(() => {
  try {
    for (const tempRoot of tempRoots) {
      fs.rmSync(tempRoot, { recursive: true, force: true })
    }
  } finally {
    tempRoots.clear()
  }
})

const runSeedGuard = (args = []) =>
  execFileAsync(process.execPath, [importScript, '--json', '--no-report', ...args], {
    cwd: apiRoot,
    env: {
      ...process.env,
      NODE_ENV: 'test',
    },
    maxBuffer: 1024 * 1024 * 5,
  })

const loadR3Bundle = () => loadSeedBundle(r3SeedDir, '3.1.1')

describe('Discovery Policy importer boundary', () => {
  const policy = () => ({ contractVersion: 'framework-package-discovery-policy-v1', policyKey: 'synthetic-policy', policyVersion: '1.0.0', evidencePolicy: { ownerMappings: [{ mappingKey: 'synthetic-evidence', vmfCapabilityRef: 'unverified-capability', ownerRuntime: 'unverified-owner', resultType: 'unverified-result' }] } })
  test.each(['VMF', 'WEBSITE_ANALYSIS'])('preserves a %s draft with explicit unresolved diagnostics', (frameworkKey) => {
    const { frameworkPackages, notes } = validateR3CrossReferences(({ frameworkPackages: packages }) => {
      Object.assign(packages[0], { frameworkKey, status: 'DRAFT', discoveryPolicy: policy() })
    })
    expect(JSON.parse(JSON.stringify(frameworkPackages[0])).discoveryPolicy).toEqual(policy())
    expect(notes.filter((note) => note.message.includes('discoveryPolicy'))).toEqual([expect.objectContaining({ level: 'warning', message: expect.stringContaining('synthetic-evidence') })])
  })
  test.each(['VALIDATED', 'ACTIVE', 'DEPRECATED'])('rejects unresolved governed %s import', (status) => {
    const { notes } = validateR3CrossReferences(({ frameworkPackages }) => Object.assign(frameworkPackages[0], { status, discoveryPolicy: policy() }))
    expect(notes.filter((note) => note.message.includes('discoveryPolicy'))).toEqual([expect.objectContaining({ level: 'error' })])
  })
  test('rejects unknown policy fields and leaves legacy packages absent', () => {
    const legacy = validateR3CrossReferences()
    expect(legacy.frameworkPackages[0]).not.toHaveProperty('discoveryPolicy')
    expect(legacy.notes.filter((note) => note.message.includes('discoveryPolicy'))).toEqual([])
    const { notes } = validateR3CrossReferences(({ frameworkPackages }) => { frameworkPackages[0].discoveryPolicy = { ...policy(), verified: true } })
    expect(notes.some((note) => note.level === 'error' && note.message.includes('discoveryPolicy'))).toBe(true)
  })
})

const findBundleRecords = (bundle, fileName) =>
  bundle.find((step) => String(step.fileName || '').endsWith(fileName))?.records || []

test('runtime support assets preserve real declared skill, agent and policy owners without test-only content', () => {
  const bundle = loadSeedBundle(path.resolve(seedDir, 'vmf-v3-1-8-rkm'), '3.1.8')
  const records = bundle.find(entry => entry.label === 'Runtime Support Assets').records
  expect(new Set(records.map(row => row.ownerType))).toEqual(new Set(['RuntimeSkill', 'RuntimeAgent', 'WorkflowPolicy']))
  expect(records.find(row => row.assetKey === 'advisor-agent-policy-guidance')).toMatchObject({ ownerType: 'RuntimeAgent', ownerKey: 'advisor-agent' })
  expect(records.find(row => row.assetKey === 'truth-generation-policy-policy-guidance')).toMatchObject({ ownerType: 'WorkflowPolicy', ownerKey: 'truth-generation-policy' })
  expect(records.every(row => row.assetType !== 'TEST_ASSET' && row.content && row.contentHash && row.runtimeAccessible)).toBe(true)
})

test('runtime support assets exclude an owner absent from the package declaration', () => {
  const fixture = createV320Fixture(), pkg = JSON.parse(fs.readFileSync(fixture.packageFile, 'utf8'))
  pkg.dependencyLock.references = pkg.dependencyLock.references.filter(ref => !(ref.collectionKey === 'RuntimeAgent' && ref.key === 'advisor-agent'))
  fs.writeFileSync(fixture.packageFile, JSON.stringify(pkg))
  const records = loadSeedBundle(fixture.root, '3.2.0').find(entry => entry.label === 'Runtime Support Assets').records
  expect(records.some(row => row.ownerType === 'RuntimeAgent' && row.ownerKey === 'advisor-agent')).toBe(false)
})

const validateR3CrossReferences = (mutate) => {
  const bundle = loadR3Bundle()
  const runtimePaths = findBundleRecords(bundle, 'runtime_path_registry.json')
  const workflowPolicies = findBundleRecords(bundle, 'workflow_policies.json')
  const frameworkPackages = findBundleRecords(bundle, 'framework_package.json')
  mutate?.({ frameworkPackages, runtimePaths, workflowPolicies })
  const notes = []
  validateCrossReferences(bundle, notes)
  return { bundle, frameworkPackages, notes, runtimePaths, workflowPolicies }
}

const validateV312AmendedCrossReferences = (mutate) => {
  const bundle = loadSeedBundle(v312AmendedSeedDir, '3.1.2')
  const runtimePaths = findBundleRecords(bundle, 'runtime_path_registry.json')
  const workflowPolicies = findBundleRecords(bundle, 'workflow_policies.json')
  const frameworkPackages = findBundleRecords(bundle, 'framework_package.json')
  mutate?.({ frameworkPackages, runtimePaths, workflowPolicies })
  const notes = []
  validateCrossReferences(bundle, notes)
  return { bundle, frameworkPackages, notes, runtimePaths, workflowPolicies }
}

// Synthetic compatibility fixture, never an authoritative replacement seed pack.
const createV320Fixture = () => {
  const root = createTempRoot('framework-seed-v320-')
  const source = path.resolve(seedDir, 'vmf-v3-1-8-rkm')
  fs.cpSync(source, root, { recursive: true })
  const packageFile = path.join(root, '02_seed_data/framework_package.json')
  const uiFile = path.join(root, '02_seed_data/ui_contract.json')
  const pkg = JSON.parse(fs.readFileSync(packageFile, 'utf8'))
  const ui = JSON.parse(fs.readFileSync(uiFile, 'utf8'))
  pkg.frameworkKey = 'VMF'
  pkg.version = '3.2.0'
  pkg.packageKey = 'synthetic-vmf-v320-compatibility'
  pkg.uiContractKey = 'synthetic-vmf-v320-ui'
  pkg.uiContractBinding = { ...pkg.uiContractBinding, key: pkg.uiContractKey, version: '3.2.0' }
  ui.uiContractKey = pkg.uiContractKey
  ui.sourcePackageKey = pkg.packageKey
  ui.sourcePackageVersion = '3.2.0'
  fs.writeFileSync(packageFile, JSON.stringify(pkg))
  fs.writeFileSync(uiFile, JSON.stringify(ui))
  return { root, packageFile, uiFile }
}

const validateV320Fixture = (mutate) => {
  const fixture = createV320Fixture()
  const bundle = loadSeedBundle(fixture.root, '3.2.0')
  const pkg = findBundleRecords(bundle, 'framework_package.json')[0]
  const ui = findBundleRecords(bundle, 'ui_contract.json')[0]
  const policies = findBundleRecords(bundle, 'workflow_policies.json')
  const skills = findBundleRecords(bundle, 'runtime_skills.json')
  mutate?.({ pkg, ui, policies, skills })
  const notes = []
  validateCrossReferences(bundle, notes)
  return { ...fixture, bundle, pkg, ui, notes }
}

describe('VMF 3.2.0 importer compatibility', () => {
  test('registers the existing import structure and mandatory guard files', () => {
    const pack = resolveSeedPack('3.2.0')
    expect(pack.version).toBe('3.2.0')
    expect(pack.importSteps.map((step) => step.fileName))
      .toEqual(resolveSeedPack('3.1.8').importSteps.map((step) => step.fileName))
    expect(pack).toMatchObject({
      auditFileName: '04_audits/validation_report.md',
      exclusionGuardFileName: '04_audits/deal_mode_exclusion_guard.json',
      reasoningArtefactMatrixFileName: '04_audits/internal_reasoning_artefact_matrix.json',
    })
    expect(() => resolveSeedPack('3.2.99')).toThrow()
  })

  test('preserves generated package and nested UI identities without changing source bytes', () => {
    const fixture = createV320Fixture()
    const before = [fixture.packageFile, fixture.uiFile].map((file) => fs.readFileSync(file))
    const bundle = loadSeedBundle(fixture.root, '3.2.0')
    const pkg = findBundleRecords(bundle, 'framework_package.json')[0]
    const ui = findBundleRecords(bundle, 'ui_contract.json')[0]
    const notes = []
    validateCrossReferences(bundle, notes)
    expect(notes.filter((note) => note.level === 'error')).toEqual([])
    expect(pkg.packageKey).toBe('synthetic-vmf-v320-compatibility')
    expect(pkg.uiContractKey).toBe('synthetic-vmf-v320-ui')
    expect(pkg.uiContractBinding).toMatchObject({ key: ui.uiContractKey, version: '3.2.0' })
    expect(ui.stableId).toBe('ui-contract-synthetic-vmf-v320-ui')
    expect([fixture.packageFile, fixture.uiFile].map((file) => fs.readFileSync(file))).toEqual(before)
  })

  test.each([
    ['missing binding', ({ pkg }) => { delete pkg.uiContractBinding }],
    ['stale nested key', ({ pkg }) => { pkg.uiContractBinding.key = 'legacy-ui' }],
    ['stale nested version', ({ pkg }) => { pkg.uiContractBinding.version = '3.1.8' }],
    ['stale UI source version', ({ ui }) => { ui.sourcePackageVersion = '3.1.8' }],
    ['missing top-level key', ({ pkg }) => { delete pkg.uiContractKey }],
  ])('rejects %s', (_name, mutate) => {
    expect(validateV320Fixture(mutate).notes).toEqual(expect.arrayContaining([
      expect.objectContaining({ level: 'error', message: expect.stringContaining('matching generated uiContractKey') }),
    ]))
  })

  test.each([['version', '3.1.8'], ['frameworkKey', 'OTHER']])(
    'rejects mismatched selected seed %s', (field, value) => {
      const fixture = createV320Fixture()
      const pkg = JSON.parse(fs.readFileSync(fixture.packageFile, 'utf8'))
      pkg[field] = value
      fs.writeFileSync(fixture.packageFile, JSON.stringify(pkg))
      const notes = loadSeedBundle(fixture.root, '3.2.0').find((entry) => entry.notes).notes
      expect(notes).toEqual(expect.arrayContaining([
        expect.objectContaining({ level: 'error', message: expect.stringContaining('requires frameworkKey VMF') }),
      ]))
    },
  )

  test.each([undefined, []])('rejects absent or empty reasoning declarations (%s)', (value) => {
    const { notes } = validateV320Fixture(({ pkg }) => { pkg.reasoningArtefacts = value })
    expect(notes.some((note) => note.level === 'error' && /non-empty package-declared/.test(note.message))).toBe(true)
  })

  test('rejects a package without a generation policy even with a different generated key', () => {
    const { notes } = validateV320Fixture(({ pkg }) => {
      pkg.packageKey = 'another-valid-generated-key'
      pkg.workflowBindings = []
    })
    expect(notes.some((note) => note.level === 'error' && /bound GENERATE_SECTION/.test(note.message))).toBe(true)
  })

  test.each(['missing', 'duplicate', 'inactive', 'write-path'])(
    'rejects %s exact section-skill binding', (failure) => {
      const { notes } = validateV320Fixture(({ policies, skills }) => {
        const policy = policies.find((item) => item.governedAction === 'GENERATE_SECTION')
        const step = policy.steps.find((item) => item.targetPath === 'framework_state.sections.customer_context')
        const skill = skills.find((item) => [item.stableId, item.key].includes(step.skillId))
        if (failure === 'missing') policy.steps = policy.steps.filter((item) => item !== step)
        if (failure === 'duplicate') policy.steps.push({ ...step, skillId: 'different-skill' })
        if (failure === 'inactive') skill.status = 'DRAFT'
        if (failure === 'write-path') skill.allowedWritePaths = []
      })
      expect(notes.some((note) => note.level === 'error' && /exact-path|must be ACTIVE|cannot write/.test(note.message))).toBe(true)
    },
  )

  test('requires reasoning and exclusion certificates for 3.2.0', () => {
    const { root, bundle } = validateV320Fixture()
    const options = { seedDir: root, seedVersion: '3.2.0' }
    for (const file of ['internal_reasoning_artefact_matrix.json', 'deal_mode_exclusion_guard.json']) {
      fs.unlinkSync(path.join(root, '04_audits', file))
    }
    const notes = []
    validateReasoningArtefactMatrixFile(bundle, options, notes)
    validateDealModeExclusionGuard(options, notes)
    expect(notes.filter((note) => note.level === 'error')).toHaveLength(2)
  })

  test('rejects failed exclusion and invalid reasoning certificates', () => {
    const { root, bundle } = validateV320Fixture()
    const options = { seedDir: root, seedVersion: '3.2.0' }
    fs.writeFileSync(path.join(root, '04_audits/deal_mode_exclusion_guard.json'), JSON.stringify({ status: 'FAIL' }))
    fs.writeFileSync(path.join(root, '04_audits/internal_reasoning_artefact_matrix.json'), JSON.stringify({ matrix: [] }))
    const notes = []
    validateReasoningArtefactMatrixFile(bundle, options, notes)
    validateDealModeExclusionGuard(options, notes)
    expect(notes.filter((note) => note.level === 'error').length).toBeGreaterThanOrEqual(2)
  })

  test('retains model rejection of digit-leading generated package keys', async () => {
    const { bundle } = validateV320Fixture(({ pkg, ui }) => {
      pkg.packageKey = '3-2-0-invalid-synthetic-key'
      ui.sourcePackageKey = pkg.packageKey
    })
    const notes = []
    await validateWithMongoose(bundle, notes)
    expect(notes).toEqual(expect.arrayContaining([
      expect.objectContaining({ level: 'error', source: 'Framework Packages', message: expect.stringContaining('packageKey') }),
      expect.objectContaining({ level: 'error', source: 'UI Contracts', message: expect.stringContaining('sourcePackageKey') }),
    ]))
  })

  test('blocks apply before connecting when generated UI binding is invalid', async () => {
    const fixture = createV320Fixture()
    const pkg = JSON.parse(fs.readFileSync(fixture.packageFile, 'utf8'))
    pkg.uiContractBinding.version = '3.1.8'
    fs.writeFileSync(fixture.packageFile, JSON.stringify(pkg))
    const connect = jest.spyOn(mongoose, 'connect').mockRejectedValue(new Error('Unexpected database connection'))
    try {
      const result = await importFrameworkSeed({ seedDir: fixture.root, seedVersion: '3.2.0', apply: true, noReport: true })
      expect(result.hasErrors).toBe(true)
      expect(result.payload.summary.mode).toBe('apply-blocked')
      expect(result.payload.summary.collections.every((row) => row.created === 0 && row.updated === 0)).toBe(true)
      expect(connect).not.toHaveBeenCalled()
    } finally {
      connect.mockRestore()
    }
  })
})

describe('framework seed import guard', () => {
  test('suggests help for unknown script arguments', () => {
    expect(() => parseArgs(['--no-edditor-contract'])).toThrow(/--help/i)
  })

  test.each(['--seed-dir', '--seed-version', '--audit-file', '--report-dir'])(
    'rejects %s when the value is omitted or another flag',
    (flagName) => {
      expect(() => parseArgs([flagName])).toThrow(`${flagName} requires a value`)
      expect(() => parseArgs([flagName, '--apply'])).toThrow(`${flagName} requires a value`)
    },
  )

  test.each([
    ['3.1', seedDir, 'vmf_v3_1_seed_pack_audit.json'],
    ['3.1.1', path.resolve(seedDir, 'vmf-v3-1-1-rkm'), 'seed_pack_audit.json'],
    ['3.1.2', path.resolve(workspaceRoot, '.tmp/ss-013-source'), 'validation_report.md'],
    ['3.1.5', path.resolve(workspaceRoot, '.tmp/ss-013-source'), 'validation_report.md'],
    ['3.1.6', path.resolve(workspaceRoot, '.tmp/ss-020-v3-1-6-drive-source-2026-09-07'), 'validation_report.md'],
    ['3.1.7', path.resolve(workspaceRoot, '.tmp/ss-020-v3-1-6-drive-source-2026-09-07'), 'validation_report.md'],
    ['3.1.8', path.resolve(workspaceRoot, 'docs/seed-data/vmf-v3-1-8-rkm'), 'validation_report.md'],
  ])('uses the selected %s seed version to resolve the default audit file', (
    seedVersion,
    selectedSeedDir,
    expectedAuditFile,
  ) => {
    const parsed = parseArgs(['--seed-dir', selectedSeedDir, '--seed-version', seedVersion])

    expect(parsed.seedVersion).toBe(seedVersion)
    expect(path.basename(parsed.auditFile)).toBe(expectedAuditFile)
  })

  test('reads the v3.1.2 Markdown validation report as a compatibility audit', () => {
    const tempRoot = createTempRoot('framework-seed-markdown-audit-')
    const auditFile = path.join(tempRoot, 'validation_report.md')
    fs.writeFileSync(auditFile, [
      '# VMF Schema-Faithful Seed Pack Validation Report',
      'Result: PASS',
      'Framework version: 3.1.2',
      'Package key: `standard-package-value-mapping-framework-3-1-2-runtime-knowledge-model`',
      '',
    ].join('\n'), 'utf8')

    expect(readConformanceAudit(auditFile)).toEqual(expect.objectContaining({
      documentType: 'markdown_validation_report',
      schemaSet: 'VMF Schema-Faithful Seed Pack',
      status: 'PASS',
      frameworkVersion: '3.1.2',
      packageKey: 'standard-package-value-mapping-framework-3-1-2-runtime-knowledge-model',
    }))
  })

  test('normalizes the v3.1.2 source compatibility gaps without editing source files', () => {
    const runtimePathFile = path.join(v312SeedDir, '02_seed_data/runtime_path_registry.json')
    const packageFile = path.join(v312SeedDir, '02_seed_data/framework_package.json')
    const uiContractFile = path.join(v312SeedDir, '02_seed_data/ui_contract.json')
    const sourceSnapshots = [runtimePathFile, packageFile, uiContractFile]
      .map((filePath) => [filePath, fs.readFileSync(filePath)])

    const bundle = loadSeedBundle(v312SeedDir, '3.1.2')
    const runtimePaths = findBundleRecords(bundle, 'runtime_path_registry.json')
    const frameworkPackage = findBundleRecords(bundle, 'framework_package.json')[0]
    const uiContract = findBundleRecords(bundle, 'ui_contract.json')[0]

    expect(runtimePaths).toHaveLength(295)
    expect(runtimePaths.find((record) => record.pathKey === executionStatusPathKey)).toEqual(
      expect.objectContaining({
        scope: 'FRAMEWORK_STATE',
        dataType: 'STRING',
        uiControl: 'TEXT',
        exampleValue: 'truth-generation-policy:COMPLETED',
      }),
    )
    expect(runtimePaths.map((record) => record.pathKey)).toEqual(expect.arrayContaining([
      'framework_state.sections.contradiction_register',
      'framework_state.sections.economic_model',
      'framework_state.sections.commercial_clarity_model',
      'framework_state.sections.decision_framework',
      'framework_state.sections.outcome_map',
      'framework_state.sections.target_state_assessment',
      'framework_state.runtime.truth_acceptance.status',
      'framework_state.runtime.truth_projection.status',
    ]))
    expect(frameworkPackage).toEqual(expect.objectContaining({
      uiContractKey: 'standard-ui-contract-vmf-3-1-1-rkm-canonical',
      uiContractBinding: expect.objectContaining({
        key: 'standard-ui-contract-vmf-3-1-1-rkm-canonical',
      }),
    }))
    expect(uiContract).toEqual(expect.objectContaining({
      uiContractKey: 'standard-ui-contract-vmf-3-1-1-rkm-canonical',
      stableId: 'ui-contract-standard-ui-contract-vmf-3-1-1-rkm-canonical',
    }))

    sourceSnapshots.forEach(([filePath, contents]) => {
      expect(fs.readFileSync(filePath)).toEqual(contents)
    })
  })

  test('supports the v3.1.5 legacy pack mapping and section bindings without editing source files', () => {
    const tempRoot = createTempRoot('framework-seed-v315-')
    const tempSeedDir = path.join(tempRoot, 'seed-data')
    fs.cpSync(v312AmendedSeedDir, tempSeedDir, { recursive: true })

    const packageFile = path.join(tempSeedDir, '02_seed_data/framework_package.json')
    const packageRecord = JSON.parse(fs.readFileSync(packageFile, 'utf8'))
    packageRecord.version = '3.1.5'
    packageRecord.packageKey = 'standard-package-value-mapping-framework-3-1-5-runtime-knowledge-model'
    packageRecord.packageName = 'Value Mapping Framework v3.1.5 Runtime Knowledge Model Seed Pack'
    packageRecord.uiContractKey = 'standard-ui-contract-vmf-3-1-rkm'
    packageRecord.uiContractBinding.key = 'standard-ui-contract-vmf-3-1-rkm'
    fs.writeFileSync(packageFile, `${JSON.stringify(packageRecord, null, 2)}\n`, 'utf8')

    const uiContractFile = path.join(tempSeedDir, '02_seed_data/ui_contract.json')
    const uiContract = JSON.parse(fs.readFileSync(uiContractFile, 'utf8'))
    uiContract.stableId = 'ui-contract-standard-ui-contract-vmf-3-1-rkm'
    fs.writeFileSync(uiContractFile, `${JSON.stringify(uiContract, null, 2)}\n`, 'utf8')

    const workflowPoliciesFile = path.join(tempSeedDir, '02_seed_data/workflow_policies.json')
    const seededWorkflowPolicies = JSON.parse(fs.readFileSync(workflowPoliciesFile, 'utf8'))
    seededWorkflowPolicies.workflowPolicies.forEach((policy) => {
      policy.steps?.forEach((step) => {
        if (!step.targetPath) return
        step.runtimePath = step.targetPath
        delete step.targetPath
      })
    })
    fs.writeFileSync(workflowPoliciesFile, `${JSON.stringify(seededWorkflowPolicies, null, 2)}\n`, 'utf8')

    const sourceSnapshots = [packageFile, uiContractFile, workflowPoliciesFile]
      .map((filePath) => [filePath, fs.readFileSync(filePath)])
    const bundle = loadSeedBundle(tempSeedDir, '3.1.5')
    const notes = bundle.find((entry) => entry.notes)?.notes || []
    validateCrossReferences(bundle, notes)

    const runtimePaths = findBundleRecords(bundle, 'runtime_path_registry.json')
    const skillRoles = findBundleRecords(bundle, 'skill_role_registry.json')
    const runtimeSkills = findBundleRecords(bundle, 'runtime_skills.json')
    const validations = findBundleRecords(bundle, 'validation_registry.json')
    const agents = findBundleRecords(bundle, 'runtime_agents.json')
    const workflowPolicies = findBundleRecords(bundle, 'workflow_policies.json')
    const frameworkPackage = findBundleRecords(bundle, 'framework_package.json')[0]
    const normalizedUiContract = findBundleRecords(bundle, 'ui_contract.json')[0]
    const supportAssets = bundle.find((entry) => entry.label === 'Support Assets')?.assetRecords || []
    const integrityValidator = runtimeSkills.find((skill) => skill.key === 'framework-package-integrity-validator')

    expect(runtimePaths).toHaveLength(295)
    expect(skillRoles).toHaveLength(20)
    expect(runtimeSkills).toHaveLength(36)
    expect(integrityValidator.allowedWritePaths).not.toContain(
      'framework_state.sections.target_state_assessment',
    )
    expect(validations).toHaveLength(26)
    expect(agents).toHaveLength(14)
    expect(workflowPolicies).toHaveLength(28)
    expect(supportAssets).toHaveLength(265)
    expect(frameworkPackage).toEqual(expect.objectContaining({
      version: '3.1.5',
      packageKey: 'standard-package-value-mapping-framework-3-1-5-runtime-knowledge-model',
      uiContractKey: 'standard-ui-contract-vmf-3-1-1-rkm-canonical',
      uiContractBinding: expect.objectContaining({
        key: 'standard-ui-contract-vmf-3-1-1-rkm-canonical',
      }),
    }))
    expect(normalizedUiContract).toEqual(expect.objectContaining({
      uiContractKey: 'standard-ui-contract-vmf-3-1-1-rkm-canonical',
      stableId: 'ui-contract-standard-ui-contract-vmf-3-1-1-rkm-canonical',
    }))
    const sectionPolicies = workflowPolicies.filter((policy) =>
      ['generate-section-gate-v3-1-2', 'regenerate-section-gate-v3-1-2'].includes(policy.key))
    expect(sectionPolicies).toHaveLength(2)
    for (const policy of sectionPolicies) {
      for (const section of frameworkPackage.sections) {
        const bindings = (policy.steps || []).filter((step) =>
          step.type === 'SKILL_EXECUTION'
          && step.targetPath === section.runtimePath)

        expect(bindings).toHaveLength(1)
        expect(bindings[0].skillId).toBe(sectionSkillBindingMatrix[section.runtimePath])
      }
    }
    expect(notes.filter((note) => note.level === 'error')).toEqual([])
    sourceSnapshots.forEach(([filePath, contents]) => {
      expect(fs.readFileSync(filePath)).toEqual(contents)
    })
  })

  test('normalizes the v3.1.6 legacy UI contract identity during bundle load', () => {
    const bundle = loadSeedBundle(v316SeedDir, '3.1.6')
    const frameworkPackage = findBundleRecords(bundle, 'framework_package.json')[0]
    const uiContract = findBundleRecords(bundle, 'ui_contract.json')[0]

    expect(frameworkPackage).toEqual(expect.objectContaining({
      uiContractKey: 'standard-ui-contract-vmf-3-1-1-rkm-canonical',
      uiContractBinding: expect.objectContaining({
        key: 'standard-ui-contract-vmf-3-1-1-rkm-canonical',
      }),
    }))
    expect(uiContract).toEqual(expect.objectContaining({
      uiContractKey: 'standard-ui-contract-vmf-3-1-1-rkm-canonical',
      stableId: 'ui-contract-standard-ui-contract-vmf-3-1-1-rkm-canonical',
    }))
  })

  test('blocks malformed package-declared reasoning artefacts during seed preflight', () => {
    const { notes } = validateR3CrossReferences(({ frameworkPackages }) => {
      frameworkPackages[0].reasoningArtefacts = [{
        artefactKey: 'riskNarrative',
        label: 'Risk narrative',
        purpose: 'Fixture reasoning output.',
        required: true,
        lifecycleStage: 'GENERATED',
        sectionKeys: ['customer-context'],
        workflowActionKeys: ['GENERATE_SECTION'],
        sourcePath: 'sectionIntelligence.riskNarrative',
        writePath: 'framework_state.runtime.riskNarrative',
        schema: { type: 'object' },
        handoff: { eligible: false },
      }]
    })

    expect(notes).toEqual(expect.arrayContaining([
      expect.objectContaining({
        level: 'error',
        message: expect.stringContaining('DECLARATION_WRITE_PATH_INVALID'),
      }),
    ]))
  })

  test('blocks the v3.1.6 package when declarations are absent', () => {
    const { notes } = validateR3CrossReferences(({ frameworkPackages }) => {
      frameworkPackages[0].packageKey = 'standard-package-value-mapping-framework-3-1-6-runtime-knowledge-model'
      delete frameworkPackages[0].reasoningArtefacts
    })

    expect(notes).toEqual(expect.arrayContaining([
      expect.objectContaining({
        level: 'error',
        message: expect.stringContaining('requires a non-empty package-declared reasoningArtefacts array'),
      }),
    ]))
  })

  test('blocks the v3.1.7 package when declarations are absent', () => {
    const { notes } = validateR3CrossReferences(({ frameworkPackages }) => {
      frameworkPackages[0].version = '3.1.7'
      frameworkPackages[0].packageKey = 'standard-package-value-mapping-framework-3-1-7-runtime-knowledge-model'
      delete frameworkPackages[0].reasoningArtefacts
    })

    expect(notes).toEqual(expect.arrayContaining([
      expect.objectContaining({
        level: 'error',
        message: expect.stringContaining('VMF v3.1.7 requires a non-empty package-declared reasoningArtefacts array'),
      }),
    ]))
  })

  test('v3.1.7 uses legacy section-truth policies for exact section skill binding validation', () => {
    const { notes } = validateV312AmendedCrossReferences(({ frameworkPackages, workflowPolicies }) => {
      const frameworkPackage = frameworkPackages[0]
      frameworkPackage.version = '3.1.7'
      frameworkPackage.packageKey = 'standard-package-value-mapping-framework-3-1-7-runtime-knowledge-model'
      frameworkPackage.dependencyLock.packageKey = frameworkPackage.packageKey
      frameworkPackage.dependencyLock.packageVersion = frameworkPackage.version

      const policy = workflowPolicies.find((row) => row.key === 'generate-section-gate-v3-1-2')
      policy.steps = policy.steps.filter((step) =>
        step.targetPath !== 'framework_state.sections.customer_context')
    })

    expect(notes).toEqual(expect.arrayContaining([
      expect.objectContaining({
        level: 'error',
        source: expect.stringContaining('customer-context'),
        message: expect.stringMatching(/requires one unique exact-path.*found 0/i),
      }),
    ]))
  })

  test('requires each v3.1.6 reasoning artefact matrix owner to be active and runtime-accessible', () => {
    const frameworkPackage = {
      packageKey: 'standard-package-value-mapping-framework-3-1-6-runtime-knowledge-model',
      frameworkKey: 'VMF',
      reasoningArtefacts: [{
        artefactKey: 'customer-context-reasoning',
        sectionKeys: ['customer-context'],
        writePath: 'framework_state.sections.customer_context.generated.reasoningArtefacts.customer-context-reasoning',
      }],
    }
    const matrix = {
      requiredInternalReasoningArtefacts: ['Customer Context Reasoning'],
      matrix: [{
        artefactKey: 'customer-context-reasoning',
        label: 'Customer Context Reasoning',
        sectionKey: 'customer-context',
        writePath: frameworkPackage.reasoningArtefacts[0].writePath,
        owningRuntimeSkill: 'customer-context-interpreter',
        visibility: 'HIDDEN_RUNTIME_MANAGED',
        definitionExists: true,
        status: 'PASS',
      }],
    }
    const activeSkill = {
      status: 'ACTIVE',
      versionStatus: 'ACTIVE',
      supportedFrameworkKeys: ['VMF'],
      referenceAssets: [{
        status: 'ACTIVE',
        isRuntimeAccessible: true,
        isAdminOnly: false,
        isTestOnly: false,
      }],
    }
    const indexes = { skillsByKey: new Map([['customer-context-interpreter', activeSkill]]) }
    const notes = []

    expect(validateReasoningArtefactMatrix({ frameworkPackage, matrix, indexes, notes })).toEqual(
      expect.objectContaining({ status: 'pass', artefactCount: 1, matrixRowCount: 1 }),
    )
    expect(notes).toEqual([])

    activeSkill.status = 'INACTIVE'
    const failedNotes = []
    expect(validateReasoningArtefactMatrix({ frameworkPackage, matrix, indexes, notes: failedNotes })).toEqual(
      expect.objectContaining({ status: 'fail' }),
    )
    expect(failedNotes).toEqual(expect.arrayContaining([
      expect.objectContaining({
        level: 'error',
        message: expect.stringContaining('must be ACTIVE'),
      }),
    ]))
  })

  test('normalizes the v3.1.2 section-generation parent paths without editing amended source files', () => {
    const runtimePathFile = path.join(v312AmendedSeedDir, '02_seed_data/runtime_path_registry.json')
    const sourceSnapshots = [
      runtimePathFile,
      path.join(v312AmendedSeedDir, '02_seed_data/ui_contract.json'),
      path.join(v312AmendedSeedDir, '02_seed_data/framework_package.json'),
      path.join(v312AmendedSeedDir, '02_seed_data/workflow_policies.json'),
    ]
      .map((filePath) => [filePath, fs.readFileSync(filePath)])
    const bundle = loadSeedBundle(v312AmendedSeedDir, '3.1.2')
    const runtimePaths = findBundleRecords(bundle, 'runtime_path_registry.json')
    const byPath = new Map(runtimePaths.map((record) => [record.pathKey, record]))
    const uiContract = findBundleRecords(bundle, 'ui_contract.json')[0]
    const frameworkPackage = findBundleRecords(bundle, 'framework_package.json')[0]
    const workflowPolicies = findBundleRecords(bundle, 'workflow_policies.json')

    expect(runtimePaths).toHaveLength(296)
    expect(uiContract.actions.filter((action) => action.actionKey === 'GENERATE_SECTION' && action.isVisible)).toHaveLength(1)
    expect(uiContract.actions.filter((action) => action.actionKey === 'REGENERATE_SECTION' && action.isVisible)).toHaveLength(1)
    expect(frameworkPackage.workflowBindings.map((binding) => binding.policyKey)).toEqual(expect.arrayContaining([
      'runtime-instance-save-policy-v3-1-2',
      'generate-section-gate-v3-1-2',
      'regenerate-section-gate-v3-1-2',
      'run-validation-policy',
      'mark-ready-policy',
      'truth-acceptance-policy',
      'lock-record-policy',
    ]))
    expect(workflowPolicies.map((policy) => policy.key)).toEqual(expect.arrayContaining([
      'generate-section-gate-v3-1-2',
      'regenerate-section-gate-v3-1-2',
      'run-validation-policy',
      'mark-ready-policy',
      'truth-acceptance-policy',
      'lock-record-policy',
    ]))
    expect(byPath.get('framework_state.evidence_pack')).toEqual(expect.objectContaining({
      scope: 'FRAMEWORK_STATE',
      sourceType: 'RUNTIME_STATE',
      category: 'STATE',
      dataType: 'OBJECT',
    }))

    for (const pathKey of [
      'framework_state.sections.commercial_clarity_model',
      'framework_state.sections.contradiction_register',
      'framework_state.sections.decision_framework',
      'framework_state.sections.economic_model',
      'framework_state.sections.outcome_map',
    ]) {
      expect(byPath.get(pathKey)).toEqual(expect.objectContaining({
        scope: 'FRAMEWORK_STATE',
        sourceType: 'RUNTIME_STATE',
        category: 'SECTION',
        dataType: 'OBJECT',
      }))
    }

    for (const pathKey of [
      'framework_state.runtime.truth_acceptance.status',
      'framework_state.runtime.truth_projection.status',
    ]) {
      expect(byPath.get(pathKey)).toEqual(expect.objectContaining({
        scope: 'FRAMEWORK_STATE',
        sourceType: 'RUNTIME_STATE',
        category: 'RUNTIME',
        dataType: 'STRING',
      }))
    }

    sourceSnapshots.forEach(([filePath, contents]) => {
      expect(fs.readFileSync(filePath)).toEqual(contents)
    })
  })

  test('does not report uiContractBinding normalization when the binding is absent', () => {
    const tempRoot = createTempRoot('framework-seed-ui-binding-')
    const tempSeedDir = path.join(tempRoot, 'seed-data')
    fs.cpSync(v312SeedDir, tempSeedDir, { recursive: true })

    const packageFile = path.join(tempSeedDir, '02_seed_data/framework_package.json')
    const frameworkPackage = JSON.parse(fs.readFileSync(packageFile, 'utf8'))
    delete frameworkPackage.uiContractBinding
    fs.writeFileSync(packageFile, `${JSON.stringify(frameworkPackage, null, 2)}\n`, 'utf8')

    const bundle = loadSeedBundle(tempSeedDir, '3.1.2')
    const packageRecord = findBundleRecords(bundle, 'framework_package.json')[0]
    const notes = bundle.find((entry) => entry.notes)?.notes || []

    expect(packageRecord.uiContractBinding).toBeUndefined()
    expect(notes).not.toEqual(expect.arrayContaining([
      expect.objectContaining({
        message: expect.stringContaining('uiContractBinding.key'),
      }),
    ]))
  })

  test('passes when seeded Framework Package dropdown values are exposed by the editor contract', async () => {
    const { stdout } = await runSeedGuard()
    const payload = JSON.parse(stdout)

    expect(payload.editorOptionContract.status).toBe('pass')
    expect(payload.editorOptionContract.failures).toBe(0)
    expect(payload.auditRegistryContract.status).toBe('pass')
    expect(payload.auditRegistryContract.failures).toBe(0)
    expect(payload.editorOptionContract.checks).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          field: 'validationBindings.trigger',
          seededValues: expect.arrayContaining(['ON_VALIDATE']),
          missingFromClient: [],
          missingFromBackend: [],
        }),
        expect.objectContaining({
          field: 'workflowBindings.executionContext',
          seededValues: expect.arrayContaining(['ON_QUERY', 'ON_RENDER', 'ON_SPD_COMPILE']),
          missingFromClient: [],
          missingFromBackend: [],
        }),
        expect.objectContaining({
          field: 'availableOutputKeys',
          seededValues: expect.arrayContaining(['full-report', 'validation-audit']),
          missingFromClient: [],
        }),
      ]),
    )
  })

  test('reports the framework version from the seed package instead of a hardcoded importer value', async () => {
    const tempRoot = createTempRoot('framework-seed-version-contract-')
    const tempSeedDir = path.join(tempRoot, 'seed-data')
    fs.cpSync(seedDir, tempSeedDir, { recursive: true })

    const packageFile = path.join(tempSeedDir, 'v2_3_1_framework_package.json')
    const frameworkPackage = JSON.parse(fs.readFileSync(packageFile, 'utf8'))
    frameworkPackage.version = '2.3.530847'
    fs.writeFileSync(packageFile, `${JSON.stringify(frameworkPackage, null, 2)}\n`, 'utf8')

    const { stdout } = await runSeedGuard(['--seed-dir', tempSeedDir])
    const payload = JSON.parse(stdout)

    expect(payload.version).toBe('2.3.530847')
  })

  test('normalizes workflow step binding keys before Mongoose validation and persistence', () => {
    const tempRoot = createTempRoot('framework-seed-binding-keys-')
    const tempSeedDir = path.join(tempRoot, 'seed-data')
    fs.cpSync(seedDir, tempSeedDir, { recursive: true })

    const policyFile = path.join(tempSeedDir, 'v2_3_1_policies.json')
    const policies = JSON.parse(fs.readFileSync(policyFile, 'utf8'))
    policies.workflowPolicies[0].key = 'qa-binding-key-policy'
    policies.workflowPolicies[0].stableId = 'workflow-policy-qa-binding-key-policy'
    policies.workflowPolicies[0].steps = [{
      stepKey: 'validate_required.truth',
      type: 'VALIDATION',
      order: 1,
      validationKeys: ['required.truth_key', 'REQUIRED_TRUTH_KEY'],
      requiredValidationKeys: ['required-truth-key'],
    }]
    fs.writeFileSync(policyFile, `${JSON.stringify(policies, null, 2)}\n`, 'utf8')

    const bundle = loadSeedBundle(tempSeedDir, '2.3.1')
    const workflowPolicyStep = bundle
      .find((entry) => entry.label === 'Workflow Policies')
      .records[0]
      .steps[0]
    const workflowPolicyRecord = bundle
      .find((entry) => entry.label === 'Workflow Policies')
      .records[0]

    expect(workflowPolicyRecord.stableId).toBe('policy-qa-binding-key-policy')
    expect(workflowPolicyStep.stepKey).toBe('validate-required-truth')
    expect(workflowPolicyStep.bindingKeys).toEqual(['required-truth-key'])
  })

  test('passes the VMF v3.1 seed pack when selected', async () => {
    const { stdout } = await runSeedGuard(['--seed-version', '3.1', '--seed-dir', seedDir])
    const payload = JSON.parse(stdout)

    expect(payload.version).toBe('3.1')
    expect(payload.summary.mode).toBe('dry-run')
    expect(payload.audit.actual).toEqual(
      expect.objectContaining({
        runtimePathCount: 223,
        skillRoleCount: 18,
        skillCount: 25,
        validationCount: 44,
        agentCount: 11,
        policyCount: 19,
        skillReferenceAssetCount: 150,
        uiSectionCount: 19,
        supportAssetCount: 176,
        packageDependencyReferenceCount: 532,
        vmfStateNamespaceReferences: 0,
      }),
    )
    expect(payload.editorOptionContract.status).toBe('pass')
    expect(payload.auditRegistryContract.status).toBe('pass')
  })

  test('hydrates RuntimeSkill reference assets from the staged v3.1 RKM support asset manifest', async () => {
    const rkmSeedDir = path.resolve(seedDir, 'vmf-v3-1-rkm')
    const bundle = loadSeedBundle(rkmSeedDir, '3.1')
    const runtimeSupportAssets = bundle.find((entry) => entry.label === 'Runtime Support Assets')
    const { stdout } = await runSeedGuard([
      '--seed-version',
      '3.1',
      '--seed-dir',
      rkmSeedDir,
    ])
    const payload = JSON.parse(stdout)

    expect(payload.version).toBe('3.1')
    expect(payload.summary.mode).toBe('dry-run')
    expect(payload.audit.actual).toEqual(
      expect.objectContaining({
        runtimePathCount: 283,
        skillCount: 36,
        skillReferenceAssetCount: 216,
        supportAssetCount: 265,
        packageDependencyReferenceCount: 401,
      }),
    )
    expect(payload.notes).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          level: 'info',
          source: 'Support Asset Manifest',
          message: expect.stringContaining('Hydrated 216 RuntimeSkill referenceAssets'),
        }),
      ]),
    )
    expect(payload.notes.filter((note) => note.level === 'error')).toEqual([])
    expect(runtimeSupportAssets.records.length).toBeGreaterThan(0)
    expect(runtimeSupportAssets.records).not.toEqual(expect.arrayContaining([
      expect.objectContaining({ assetType: 'TEST_ASSET' }),
    ]))
    expect(runtimeSupportAssets.records[0]).toEqual(expect.objectContaining({
      stableId: expect.stringContaining('@3.1.0:'),
      contentHash: expect.stringMatching(/^[a-f0-9]{64}$/),
      content: expect.any(String),
    }))
  })

  test('excludes non-runtime and administrative assets and rejects unsupported or oversized runtime files', () => {
    const sourceDir = path.resolve(seedDir, 'vmf-v3-1-rkm')
    const tempRoot = createTempRoot('framework-runtime-assets-')
    const tempSeedDir = path.join(tempRoot, 'seed-data')
    fs.cpSync(sourceDir, tempSeedDir, { recursive: true })
    const manifestPath = path.join(tempSeedDir, 'vmf_v3_1_support_asset_manifest.json')
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'))
    const candidates = manifest.assets
      .filter((asset) => asset.targetType === 'RuntimeSkill' && asset.assetType !== 'TEST_ASSET')
      .slice(0, 4)

    candidates[0].runtimeAccessible = false
    candidates[0].skillAccessible = true
    candidates[1].isAdminOnly = true
    candidates[2].fileName = '03_support_assets/skills/unsupported-runtime-asset.pdf'
    fs.writeFileSync(path.join(tempSeedDir, candidates[2].fileName), 'not a supported text asset', 'utf8')
    fs.writeFileSync(path.join(tempSeedDir, candidates[3].fileName), 'x'.repeat((64 * 1024) + 1), 'utf8')
    fs.writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8')

    const bundle = loadSeedBundle(tempSeedDir, '3.1')
    const runtimeSupportAssets = bundle.find((entry) => entry.label === 'Runtime Support Assets')
    const notes = bundle.find((entry) => entry.notes).notes
    const importedKeys = runtimeSupportAssets.records.map((asset) => asset.assetKey)

    candidates.forEach((asset) => expect(importedKeys).not.toContain(asset.assetKey))
    expect(notes).toEqual(expect.arrayContaining([
      expect.objectContaining({
        level: 'error',
        message: expect.stringContaining('unsupported runtime asset type'),
      }),
      expect.objectContaining({
        level: 'error',
        message: expect.stringContaining('runtime asset size must be between'),
      }),
    ]))
  })

  test('staged v3.1 RKM seed includes the governed Discovery evidence pack write path', () => {
    const rkmSeedDir = path.resolve(seedDir, 'vmf-v3-1-rkm')
    const runtimePaths = JSON.parse(
      fs.readFileSync(path.join(rkmSeedDir, 'vmf_v3_1_runtime_paths.json'), 'utf8'),
    )
    const frameworkPackage = JSON.parse(
      fs.readFileSync(path.join(rkmSeedDir, 'vmf_v3_1_framework_package.json'), 'utf8'),
    )

    const evidencePackPath = runtimePaths.runtimePathRegistries.find(
      (entry) => entry.pathKey === 'framework_state.evidence_pack',
    )
    expect(evidencePackPath).toEqual(expect.objectContaining({
      status: 'ACTIVE',
      frameworkKeys: ['VMF'],
      scope: 'FRAMEWORK_STATE',
      dataType: 'OBJECT',
      category: 'STATE',
      sourceType: 'RUNTIME_STATE',
      isProtected: false,
      isSystem: true,
    }))
    expect(evidencePackPath.allowedOperations).toEqual(['READ', 'WRITE'])

    expect(frameworkPackage.dependencyLock.references).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          collectionKey: 'RuntimePathRegistry',
          key: 'framework_state.evidence_pack',
          status: 'ACTIVE',
          issues: [],
        }),
      ]),
    )
  })

  test('passes the staged VMF v3.1.1 RKM seed pack when selected', async () => {
    const rkmSeedDir = path.resolve(seedDir, 'vmf-v3-1-1-rkm')
    const { stdout } = await runSeedGuard([
      '--seed-version',
      '3.1.1',
      '--seed-dir',
      rkmSeedDir,
    ])
    const payload = JSON.parse(stdout)

    expect(payload.version).toBe('3.1.1')
    expect(payload.summary.mode).toBe('dry-run')
    expect(payload.audit.actual).toEqual(
      expect.objectContaining({
        runtimePathCount: 283,
        skillRoleCount: 20,
        skillCount: 36,
        validationCount: 26,
        agentCount: 14,
        policyCount: 21,
        skillReferenceAssetCount: 278,
        uiSectionCount: 6,
        supportAssetCount: 278,
        packageDependencyReferenceCount: 401,
      }),
    )
    expect(payload.editorOptionContract.status).toBe('pass')
    expect(payload.auditRegistryContract.status).toBe('pass')
    expect(payload.notes).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          level: 'info',
          source: 'Support Asset Manifest',
          message: expect.stringContaining('Hydrated 278 RuntimeSkill referenceAssets'),
        }),
        expect.objectContaining({
          level: 'info',
          source: 'Conformance Audit',
          message: expect.stringContaining('compatibility audit has PASS status'),
        }),
      ]),
    )
    expect(payload.notes.filter((note) => note.level === 'error')).toEqual([])
  })

  test('staged v3.1.1 RKM seed includes the governed Discovery evidence pack write path', () => {
    const rkmSeedDir = path.resolve(seedDir, 'vmf-v3-1-1-rkm')
    const runtimePaths = JSON.parse(
      fs.readFileSync(path.join(rkmSeedDir, '02_seed_data/runtime_path_registry.json'), 'utf8'),
    )
    const frameworkPackage = JSON.parse(
      fs.readFileSync(path.join(rkmSeedDir, '02_seed_data/framework_package.json'), 'utf8'),
    )

    const evidencePackPath = runtimePaths.runtimePathRegistries.find(
      (entry) => entry.pathKey === 'framework_state.evidence_pack',
    )
    expect(evidencePackPath).toEqual(expect.objectContaining({
      status: 'ACTIVE',
      frameworkKeys: ['VMF'],
      scope: 'FRAMEWORK_STATE',
      dataType: 'OBJECT',
      category: 'STATE',
      sourceType: 'RUNTIME_STATE',
      introducedInVersion: '3.1.1',
      isProtected: false,
      isSystem: true,
    }))
    expect(evidencePackPath.allowedOperations).toEqual(['READ', 'WRITE'])

    expect(frameworkPackage.dependencyLock.references).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          collectionKey: 'RuntimePathRegistry',
          key: 'framework_state.evidence_pack',
          status: 'ACTIVE',
          issues: [],
        }),
      ]),
    )
  })

  test('staged v3.1.1 R3 action alignment preserves executable workspace action bridge', () => {
    const r3SeedDataDir = path.resolve(seedDir, 'vmf-v3-1-1-rkm-r3-action-alignment/02_seed_data')
    const uiContract = JSON.parse(fs.readFileSync(path.join(r3SeedDataDir, 'ui_contract.json'), 'utf8'))
    const workflowPolicies = JSON.parse(fs.readFileSync(path.join(r3SeedDataDir, 'workflow_policies.json'), 'utf8'))
    const frameworkPackage = JSON.parse(fs.readFileSync(path.join(r3SeedDataDir, 'framework_package.json'), 'utf8'))

    expect(uiContract.actions).toEqual(expect.arrayContaining([
      expect.objectContaining({
        actionKey: 'GENERATE_TRUTH',
        governedAction: 'GENERATE_TRUTH',
        presentationKey: 'primary-action',
      }),
      expect.objectContaining({
        actionKey: 'GENERATE_SECTION',
        governedAction: 'GENERATE_SECTION',
        presentationKey: 'section-action',
      }),
      expect.objectContaining({
        actionKey: 'REGENERATE_SECTION',
        governedAction: 'REGENERATE_SECTION',
        presentationKey: 'section-action',
      }),
      expect.objectContaining({
        actionKey: 'MARK_READY',
        governedAction: 'MARK_READY',
        presentationKey: 'primary-action',
      }),
      expect.objectContaining({
        actionKey: 'APPROVE',
        governedAction: 'APPROVE',
        presentationKey: 'primary-action',
      }),
      expect.objectContaining({
        actionKey: 'LOCK_RECORD',
        governedAction: 'LOCK_RECORD',
        presentationKey: 'primary-action',
      }),
    ]))

    expect(workflowPolicies.workflowPolicies).toEqual(expect.arrayContaining([
      expect.objectContaining({
        key: 'truth-generation-policy',
        governedAction: 'GENERATE_TRUTH',
      }),
      expect.objectContaining({
        key: 'generate-section-gate',
        governedAction: 'GENERATE_SECTION',
        decisionMode: 'ALLOW',
      }),
      expect.objectContaining({
        key: 'regenerate-section-gate',
        governedAction: 'REGENERATE_SECTION',
        decisionMode: 'ALLOW',
      }),
      expect.objectContaining({
        key: 'mark-ready-policy',
        governedAction: 'MARK_READY',
        decisionMode: 'ALLOW',
      }),
      expect.objectContaining({
        key: 'lifecycle-approval-policy',
        governedAction: 'APPROVE',
        decisionMode: 'REQUIRE_AGENT_AND_SKILL_EXECUTION',
        executionType: 'ORDERED_WORKFLOW',
      }),
      expect.objectContaining({
        key: 'lock-record-policy',
        governedAction: 'LOCK_RECORD',
        decisionMode: 'ALLOW',
      }),
    ]))

    expect(frameworkPackage.workflowBindings).toEqual(expect.arrayContaining([
      expect.objectContaining({
        policyKey: 'truth-generation-policy',
        executionContext: 'ON_GENERATE_TRUTH',
      }),
      expect.objectContaining({
        policyKey: 'generate-section-gate',
        executionContext: 'ON_SECTION_GENERATE',
      }),
      expect.objectContaining({
        policyKey: 'regenerate-section-gate',
        executionContext: 'ON_SECTION_REGENERATE',
      }),
      expect.objectContaining({
        policyKey: 'mark-ready-policy',
        executionContext: 'ON_MARK_READY',
      }),
      expect.objectContaining({
        policyKey: 'lifecycle-approval-policy',
        executionContext: 'ON_APPROVE',
      }),
      expect.objectContaining({
        policyKey: 'lock-record-policy',
        executionContext: 'ON_LOCK',
      }),
    ]))
  })

  test('staged v3.1.1 R3 binds every package section to one exact Runtime Skill', () => {
    const bundle = loadR3Bundle()
    const frameworkPackage = findBundleRecords(bundle, 'framework_package.json')[0]
    const workflowPolicies = findBundleRecords(bundle, 'workflow_policies.json')
    const runtimeSkills = findBundleRecords(bundle, 'runtime_skills.json')
    const boundPolicyKeys = new Set(
      frameworkPackage.workflowBindings.map((binding) => binding.policyKey),
    )
    const boundPolicies = workflowPolicies.filter((policy) =>
      boundPolicyKeys.has(policy.key))
    const generateSectionPolicy = boundPolicies.find((policy) =>
      policy.key === 'generate-section-gate')

    expect(generateSectionPolicy).toBeDefined()
    expect(generateSectionPolicy.requiredSkillIds.sort()).toEqual(
      Object.values(sectionSkillBindingMatrix).sort(),
    )

    for (const section of frameworkPackage.sections) {
      const expectedSkillId = sectionSkillBindingMatrix[section.runtimePath]
      const skillIds = [
        ...new Set(boundPolicies
          .flatMap((policy) => policy.steps || [])
          .filter((step) =>
            step.type === 'SKILL_EXECUTION'
            && step.targetPath === section.runtimePath)
          .map((step) => step.skillId)),
      ]
      const runtimeSkill = runtimeSkills.find((skill) =>
        skill.stableId === expectedSkillId)

      expect(expectedSkillId).toBeDefined()
      expect(skillIds).toEqual([expectedSkillId])
      expect(runtimeSkill).toEqual(expect.objectContaining({
        status: 'ACTIVE',
        versionStatus: 'ACTIVE',
        supportedFrameworkKeys: expect.arrayContaining(['VMF']),
        allowedWritePaths: expect.arrayContaining([section.runtimePath]),
      }))
    }
  })

  test('staged v3.1.2 amended package binds all six sections exactly for Generate and Regenerate', () => {
    const { frameworkPackages, notes, workflowPolicies } = validateV312AmendedCrossReferences()
    const frameworkPackage = frameworkPackages[0]
    const boundPolicyKeys = new Set(
      frameworkPackage.workflowBindings.map((binding) => binding.policyKey),
    )
    const sectionPolicies = workflowPolicies.filter((policy) =>
      boundPolicyKeys.has(policy.key)
      && ['GENERATE_SECTION', 'REGENERATE_SECTION'].includes(policy.governedAction),
    )

    expect(notes.filter((note) => note.level === 'error')).toEqual([])
    expect(frameworkPackage.sections).toHaveLength(6)
    expect(sectionPolicies).toHaveLength(2)

    for (const policy of sectionPolicies) {
      for (const section of frameworkPackage.sections) {
        const bindings = (policy.steps || []).filter((step) =>
          step.type === 'SKILL_EXECUTION'
          && step.targetPath === section.runtimePath,
        )

        expect(bindings).toHaveLength(1)
        expect(bindings[0].skillId).toBe(sectionSkillBindingMatrix[section.runtimePath])
      }
    }
  })

  test('v3.1.2 guard rejects a writePaths-only section binding', () => {
    const { notes } = validateV312AmendedCrossReferences(({ workflowPolicies }) => {
      const policy = workflowPolicies.find((row) => row.key === 'generate-section-gate-v3-1-2')
      const step = policy.steps.find((row) => row.skillId === 'skill-customer-context-interpreter')
      step.targetPath = ''
    })

    expect(notes).toEqual(expect.arrayContaining([
      expect.objectContaining({
        level: 'error',
        source: expect.stringContaining('customer-context'),
        message: expect.stringMatching(/requires one unique exact-path.*found 0/i),
      }),
    ]))
  })

  test('v3.1.2 guard rejects a missing exact section binding', () => {
    const { notes } = validateV312AmendedCrossReferences(({ workflowPolicies }) => {
      const policy = workflowPolicies.find((row) => row.key === 'regenerate-section-gate-v3-1-2')
      policy.steps = policy.steps.filter((step) => step.skillId !== 'skill-customer-context-interpreter')
    })

    expect(notes).toEqual(expect.arrayContaining([
      expect.objectContaining({
        level: 'error',
        source: expect.stringContaining('customer-context'),
        message: expect.stringMatching(/requires one unique exact-path.*found 0/i),
      }),
    ]))
  })

  test('v3.1.2 guard rejects multiple distinct exact section skill bindings', () => {
    const { notes } = validateV312AmendedCrossReferences(({ workflowPolicies }) => {
      const policy = workflowPolicies.find((row) => row.key === 'generate-section-gate-v3-1-2')
      policy.steps.push({
        stepKey: 'qa-ambiguous-customer-context',
        type: 'SKILL_EXECUTION',
        order: 90,
        targetPath: 'framework_state.sections.customer_context',
        skillId: 'skill-strategic-objective-modeller',
        required: true,
      })
    })

    expect(notes).toEqual(expect.arrayContaining([
      expect.objectContaining({
        level: 'error',
        source: expect.stringContaining('customer-context'),
        message: expect.stringMatching(/requires one unique exact-path.*found 2/i),
      }),
    ]))
  })

  test('workflow step normalization does not promote generic writePaths to exact bindings', () => {
    const bundle = loadR3Bundle()
    const workflowPolicies = findBundleRecords(bundle, 'workflow_policies.json')
    const runtimeSavePolicy = workflowPolicies.find((policy) =>
      policy.key === 'runtime-instance-save-policy')
    const genericWriteStep = runtimeSavePolicy.steps.find((step) =>
      step.skillId === 'skill-evidence-register-curator')

    expect(genericWriteStep.writePaths).toEqual([
      'framework_state.sections.evidence_register',
    ])
    expect(genericWriteStep.targetPath).toBe('')
  })

  test('seed guard ignores exact-path steps on policies not bound to the package', () => {
    const { notes } = validateR3CrossReferences(({ workflowPolicies }) => {
      const template = workflowPolicies.find((policy) =>
        policy.key === 'generate-section-gate')
      workflowPolicies.push({
        ...template,
        key: 'qa-unbound-section-policy',
        stableId: 'policy-qa-unbound-section-policy',
        lineageId: 'policy-qa-unbound-section-policy',
        steps: [{
          stepKey: 'qa-unbound-output-requirements',
          type: 'SKILL_EXECUTION',
          order: 1,
          targetPath: 'framework_state.sections.output_requirements',
          skillId: 'skill-evidence-register-curator',
          required: true,
        }],
      })
    })

    expect(notes.filter((note) =>
      note.source.includes('output-requirements')
      && note.message.includes('unique exact-path'),
    )).toEqual([])
  })

  test('seed guard rejects a missing exact section skill binding', () => {
    const { notes } = validateR3CrossReferences(({ workflowPolicies }) => {
      const policy = workflowPolicies.find((row) =>
        row.key === 'generate-section-gate')
      policy.steps = policy.steps.filter((step) =>
        step.targetPath !== 'framework_state.sections.output_requirements')
    })

    expect(notes).toEqual(expect.arrayContaining([
      expect.objectContaining({
        level: 'error',
        source: expect.stringContaining('output-requirements'),
        message: expect.stringMatching(/requires one unique exact-path.*found 0/i),
      }),
    ]))
  })

  test('seed guard rejects multiple distinct exact section skill bindings', () => {
    const { notes } = validateR3CrossReferences(({ workflowPolicies }) => {
      const policy = workflowPolicies.find((row) =>
        row.key === 'generate-section-gate')
      policy.steps.push({
        stepKey: 'qa-ambiguous-output-requirements',
        type: 'SKILL_EXECUTION',
        order: 70,
        targetPath: 'framework_state.sections.output_requirements',
        skillId: 'skill-evidence-register-curator',
        required: true,
      })
    })

    expect(notes).toEqual(expect.arrayContaining([
      expect.objectContaining({
        level: 'error',
        source: expect.stringContaining('output-requirements'),
        message: expect.stringMatching(/requires one unique exact-path.*found 2/i),
      }),
    ]))
  })

  test('seed guard rejects a missing binding after replacement maps the package key', () => {
    const { notes } = validateR3CrossReferences(({
      frameworkPackages,
      workflowPolicies,
    }) => {
      frameworkPackages[0].packageKey = 'standard-package-vmf-3-1-1-rkm'
      const policy = workflowPolicies.find((row) =>
        row.key === 'generate-section-gate')
      policy.steps = policy.steps.filter((step) =>
        step.targetPath !== 'framework_state.sections.output_requirements')
    })

    expect(notes).toEqual(expect.arrayContaining([
      expect.objectContaining({
        level: 'error',
        source: expect.stringContaining('output-requirements'),
        message: expect.stringMatching(/requires one unique exact-path.*found 0/i),
      }),
    ]))
  })

  test('staged v3.1.1 R3 execution status metadata matches all 48 scalar policy writes', () => {
    const { notes, runtimePaths, workflowPolicies } = validateR3CrossReferences()
    const executionStatusPath = runtimePaths.find((row) => row.pathKey === executionStatusPathKey)
    const stateUpdateWrites = workflowPolicies.flatMap((policy) =>
      (policy.steps || []).filter((step) =>
        step.type === 'STATE_UPDATE' && step.targetPath === executionStatusPathKey,
      ),
    )
    const onPassWrites = workflowPolicies.flatMap((policy) =>
      (policy.onPassEffects || []).filter((effect) =>
        effect.type === 'SET_VALUE' && effect.targetPath === executionStatusPathKey,
      ),
    )

    expect(workflowPolicies).toHaveLength(28)
    expect(stateUpdateWrites).toHaveLength(24)
    expect(onPassWrites).toHaveLength(24)
    expect([...stateUpdateWrites, ...onPassWrites]).toHaveLength(48)
    expect([...stateUpdateWrites, ...onPassWrites].every((write) => typeof write.value === 'string')).toBe(true)
    expect(executionStatusPath).toEqual(expect.objectContaining({
      dataType: 'STRING',
      uiControl: 'TEXT',
      exampleValue: 'truth-generation-policy:COMPLETED',
    }))
    expect(notes.filter((note) => note.level === 'error')).toEqual([])
  })

  test.each([
    ['onPassEffects', 'truth-generation-policy', undefined],
    ['onPassEffects', 'truth-generation-policy', '   '],
    ['onFailEffects', 'truth-generation-policy', []],
  ])('seed cross-reference guard rejects missing required %s values', (
    effectGroup,
    policyKey,
    value,
  ) => {
    const { notes } = validateR3CrossReferences(({ workflowPolicies }) => {
      const policy = workflowPolicies.find((row) => row.key === policyKey)
      const effect = policy[effectGroup].find((row) => row.type === 'SET_VALUE')
      if (value === undefined) delete effect.value
      else effect.value = value
    })

    expect(notes).toEqual(expect.arrayContaining([
      expect.objectContaining({
        level: 'error',
        source: expect.stringContaining(effectGroup),
        message: 'Effect "SET_VALUE" requires a value.',
      }),
    ]))
  })

  test.each([
    ['omitted', undefined],
    ['null', null],
    ['blank', '   '],
    ['empty array', []],
  ])('seed cross-reference guard rejects %s STATE_UPDATE values', (_label, value) => {
    const { notes } = validateR3CrossReferences(({ workflowPolicies }) => {
      const policy = workflowPolicies.find((row) => row.key === 'truth-generation-policy')
      const step = policy.steps.find((row) => row.targetPath === executionStatusPathKey)
      if (value === undefined) delete step.value
      else step.value = value
    })

    expect(notes).toEqual(expect.arrayContaining([
      expect.objectContaining({
        level: 'error',
        source: expect.stringContaining('steps['),
        message: expect.stringMatching(/STATE_UPDATE step ".*" requires a value/),
      }),
    ]))
  })

  test.each([
    ['value-bearing effect', ({ workflowPolicies, targetPath }) => {
      const policy = workflowPolicies.find((row) => row.key === 'truth-generation-policy')
      const effect = policy.onPassEffects.find((row) => row.type === 'SET_VALUE')
      effect.targetPath = targetPath
      delete effect.value
    }, 'Effect "SET_VALUE" requires a value.'],
    ['STATE_UPDATE step', ({ workflowPolicies, targetPath }) => {
      const policy = workflowPolicies.find((row) => row.key === 'truth-generation-policy')
      const step = policy.steps.find((row) => row.targetPath === executionStatusPathKey)
      step.targetPath = targetPath
      delete step.value
    }, expect.stringMatching(/STATE_UPDATE step ".*" requires a value/)],
  ])('seed cross-reference guard reports a missing %s value before path lookup', (
    _label,
    mutateRecord,
    expectedMessage,
  ) => {
    const targetPath = 'framework_state.runtime.review_missing_value_path'
    const { notes } = validateR3CrossReferences(({ workflowPolicies }) => {
      mutateRecord({ workflowPolicies, targetPath })
    })

    expect(notes).toEqual(expect.arrayContaining([
      expect.objectContaining({
        level: 'error',
        message: expectedMessage,
      }),
    ]))
    expect(notes).not.toEqual(expect.arrayContaining([
      expect.objectContaining({
        message: `Runtime path "${targetPath}" is not present in the seed registry.`,
      }),
    ]))
  })

  test.each([
    ['BOOLEAN', false],
    ['NUMBER', 0],
  ])('seed cross-reference guard preserves present %s falsey values', (dataType, value) => {
    const { notes } = validateR3CrossReferences(({ runtimePaths, workflowPolicies }) => {
      const runtimePathTemplate = runtimePaths.find((row) => row.pathKey === executionStatusPathKey)
      const falseyPathKey = `framework_state.runtime.review_falsey_${dataType.toLowerCase()}`
      runtimePaths.push({
        ...runtimePathTemplate,
        pathKey: falseyPathKey,
        stableId: `runtime-path-review-falsey-${dataType.toLowerCase()}`,
        dataType,
        uiControl: 'TEXT',
      })
      const policy = workflowPolicies.find((row) => row.key === 'truth-generation-policy')
      const effect = policy.onPassEffects.find((row) => row.targetPath === executionStatusPathKey)
      effect.targetPath = falseyPathKey
      effect.value = value
      const step = policy.steps.find((row) => row.targetPath === executionStatusPathKey)
      step.targetPath = falseyPathKey
      step.value = value
    })

    expect(notes.filter((note) =>
      note.level === 'error' && note.message.includes(`review_falsey_${dataType.toLowerCase()}`),
    )).toEqual([])
  })

  test('seed cross-reference guard does not require values for CLEAR_FIELD effects', () => {
    const { notes } = validateR3CrossReferences(({ workflowPolicies }) => {
      const policy = workflowPolicies.find((row) => row.key === 'truth-generation-policy')
      policy.onPassEffects.push({
        type: 'CLEAR_FIELD',
        targetPath: executionStatusPathKey,
      })
    })

    expect(notes.filter((note) =>
      note.level === 'error' && note.source.includes('onPassEffects'),
    )).toEqual([])
  })

  test('seed cross-reference guard rejects incompatible onPass effect literals', () => {
    const { notes } = validateR3CrossReferences(({ runtimePaths }) => {
      const runtimePath = runtimePaths.find((row) => row.pathKey === executionStatusPathKey)
      runtimePath.dataType = 'ARRAY'
      runtimePath.uiControl = 'JSON'
    })

    expect(notes).toEqual(expect.arrayContaining([
      expect.objectContaining({
        level: 'error',
        source: expect.stringContaining('onPassEffects'),
        message: expect.stringMatching(/execution_status.*declares ARRAY.*effect value is invalid.*Expected valid JSON/i),
      }),
    ]))
  })

  test('seed cross-reference guard rejects incompatible onFail effect literals', () => {
    const { notes } = validateR3CrossReferences(({ workflowPolicies }) => {
      const policy = workflowPolicies.find((row) => row.key === 'truth-generation-policy')
      policy.onFailEffects[0].value = { status: 'FAIL' }
    })

    expect(notes).toEqual(expect.arrayContaining([
      expect.objectContaining({
        level: 'error',
        source: expect.stringContaining('onFailEffects'),
        message: expect.stringMatching(/declares STRING.*effect value is invalid.*Expected a string value/i),
      }),
    ]))
  })

  test('seed cross-reference guard rejects list values for scalar effect paths', () => {
    const { notes } = validateR3CrossReferences(({ workflowPolicies }) => {
      const policy = workflowPolicies.find((row) => row.key === 'truth-generation-policy')
      const effect = policy.onPassEffects.find((row) => row.targetPath === executionStatusPathKey)
      effect.value = ['truth-generation-policy:COMPLETED']
    })

    expect(notes).toEqual(expect.arrayContaining([
      expect.objectContaining({
        level: 'error',
        source: expect.stringContaining('onPassEffects'),
        message: expect.stringMatching(/declares STRING.*effect value is invalid.*Expected a string value/i),
      }),
    ]))
  })

  test.each([
    ['NUMBER', [42], /declares NUMBER.*Expected a numeric value/i],
    ['BOOLEAN', [true], /declares BOOLEAN.*Expected a boolean value/i],
  ])('seed cross-reference guard rejects list values for scalar %s effect paths', (
    dataType,
    value,
    expectedMessage,
  ) => {
    const { notes } = validateR3CrossReferences(({ runtimePaths, workflowPolicies }) => {
      const runtimePath = runtimePaths.find((row) => row.pathKey === executionStatusPathKey)
      runtimePath.dataType = dataType
      runtimePath.uiControl = 'TEXT'
      const policy = workflowPolicies.find((row) => row.key === 'truth-generation-policy')
      const effect = policy.onPassEffects.find((row) => row.targetPath === executionStatusPathKey)
      effect.value = value
    })

    expect(notes).toEqual(expect.arrayContaining([
      expect.objectContaining({
        level: 'error',
        source: expect.stringContaining('onPassEffects'),
        message: expect.stringMatching(expectedMessage),
      }),
    ]))
  })

  test('seed cross-reference guard rejects incompatible STATE_UPDATE literals', () => {
    const { notes } = validateR3CrossReferences(({ runtimePaths }) => {
      const runtimePath = runtimePaths.find((row) => row.pathKey === executionStatusPathKey)
      runtimePath.dataType = 'ARRAY'
      runtimePath.uiControl = 'JSON'
    })

    expect(notes).toEqual(expect.arrayContaining([
      expect.objectContaining({
        level: 'error',
        source: expect.stringContaining('steps['),
        message: expect.stringMatching(/execution_status.*declares ARRAY.*STATE_UPDATE value is invalid.*Expected valid JSON/i),
      }),
    ]))
  })

  test('seed cross-reference guard retains missing and non-writable path failures', () => {
    const missing = validateR3CrossReferences(({ workflowPolicies }) => {
      const policy = workflowPolicies.find((row) => row.key === 'truth-generation-policy')
      policy.onPassEffects[0].targetPath = 'framework_state.missing.seed_guard_path'
    })
    expect(missing.notes).toEqual(expect.arrayContaining([
      expect.objectContaining({
        level: 'error',
        message: expect.stringContaining('is not present in the seed registry'),
      }),
    ]))

    const nonWritable = validateR3CrossReferences(({ runtimePaths, workflowPolicies }) => {
      const readOnlyPath = runtimePaths.find((row) => row.pathKey === executionStatusPathKey)
      readOnlyPath.allowedOperations = ['READ']
      const policy = workflowPolicies.find((row) => row.key === 'truth-generation-policy')
      policy.onPassEffects[0].targetPath = readOnlyPath.pathKey
    })
    expect(nonWritable.notes).toEqual(expect.arrayContaining([
      expect.objectContaining({
        level: 'error',
        message: expect.stringContaining('does not allow WRITE'),
      }),
    ]))
  })

  test('type-only seed guard defers the separate truth-status allowedValues mismatch', () => {
    const { notes, runtimePaths, workflowPolicies } = validateR3CrossReferences()
    const truthStatusPath = runtimePaths.find(
      (row) => row.pathKey === 'framework_state.governance.truth_status',
    )
    const truthAcceptancePolicy = workflowPolicies.find((row) => row.key === 'truth-acceptance-policy')
    const truthStatusStep = truthAcceptancePolicy.steps.find(
      (step) => step.targetPath === truthStatusPath.pathKey,
    )

    expect(truthStatusPath.allowedValues).not.toContain('ACCEPTED')
    expect(truthStatusStep.value).toBe('ACCEPTED')
    expect(notes.filter((note) =>
      note.level === 'error' && note.message.includes('framework_state.governance.truth_status'),
    )).toEqual([])
  })

  test('passes RKM compatibility values used by the v3.1 runtime knowledge model seed', async () => {
    const tempRoot = createTempRoot('framework-seed-rkm-contract-')
    const tempSeedDir = path.join(tempRoot, 'seed-data')
    fs.cpSync(seedDir, tempSeedDir, { recursive: true })

    const readSeed = (fileName) =>
      JSON.parse(fs.readFileSync(path.join(tempSeedDir, fileName), 'utf8'))
    const writeSeed = (fileName, payload) => {
      fs.writeFileSync(path.join(tempSeedDir, fileName), `${JSON.stringify(payload, null, 2)}\n`, 'utf8')
    }

    const runtimePaths = readSeed('vmf_v3_1_runtime_paths.json')
    const pathCategoriesToTest = ['ADVISOR', 'GOVERNANCE', 'KNOWLEDGE_PACK', 'OWNERSHIP']
    pathCategoriesToTest.forEach((category, index) => {
      if (index < runtimePaths.runtimePathRegistries.length) {
        runtimePaths.runtimePathRegistries[index].category = category
      }
    })
    writeSeed('vmf_v3_1_runtime_paths.json', runtimePaths)

    const skills = readSeed('vmf_v3_1_runtime_skills.json')
    const skillCategoriesToTest = ['TRUTH', 'EVIDENCE', 'RECOMMENDATION', 'OUTCOME', 'KNOWLEDGE_PACK', 'ADVISOR', 'CONSUMPTION']
    skillCategoriesToTest.forEach((category, index) => {
      if (index < skills.runtimeSkills.length) {
        skills.runtimeSkills[index].category = category
      }
    })
    writeSeed('vmf_v3_1_runtime_skills.json', skills)

    const policies = readSeed('vmf_v3_1_workflow_policies.json')
    const policyTemplate = policies.workflowPolicies[0]
    const rkmPolicies = [
      'SAVE_DISCOVERY',
      'GENERATE_TRUTH',
      'ESCALATE_CONTRADICTION',
      'SAVE_ECONOMIC_MODEL',
      'SAVE_COMMERCIAL_MODEL',
      'REVIEW_DECISION',
      'REVIEW_RECOMMENDATION',
      'PREPARE_OUTPUT',
      'PREPARE_ADVISOR',
      'PREPARE_OUTCOME',
      'HANDOFF_DOWNSTREAM',
      'VALIDATE_BOUNDARY',
      'CLASSIFY_APPENDICES',
      'BUILD_KNOWLEDGE_PACKS',
      'VALIDATE_MUTATION',
      'NOTIFY',
      'PREPARE_CONSUMPTION',
    ]
    const rkmPolicyMap = new Map()
    policies.workflowPolicies.push(
      ...rkmPolicies.map((governedAction, index) => {
        const policyKey = `rkm-compat-policy-${index + 1}`
        const policy = {
          ...policyTemplate,
          _id: { $oid: `000000000000000000${String(index + 1000).padStart(6, '0')}` },
          key: policyKey,
          stableId: `policy-${policyKey}`,
          lineageId: `policy-${policyKey}`,
          name: `RKM Compat Policy ${index + 1}`,
          policyType: 'RUNTIME_KNOWLEDGE_POLICY',
          governedAction,
          decisionMode: 'ALLOW',
          severity: 'INFO',
          requiredValidationKeys: [],
          onPassEffects: [],
          onFailEffects: [],
          requiredAgentIds: [],
          gatingRules: [],
        }
        rkmPolicyMap.set(governedAction, policyKey)
        return policy
      }),
    )
    writeSeed('vmf_v3_1_workflow_policies.json', policies)

    const frameworkPackage = readSeed('vmf_v3_1_framework_package.json')
    const rkmBindings = [
      { executionContext: 'ON_DISCOVERY_SAVE', governedAction: 'SAVE_DISCOVERY' },
      { executionContext: 'ON_GENERATE_TRUTH', governedAction: 'GENERATE_TRUTH' },
      { executionContext: 'ON_CONTRADICTION_FOUND', governedAction: 'ESCALATE_CONTRADICTION' },
      { executionContext: 'ON_ECONOMIC_MODEL_SAVE', governedAction: 'SAVE_ECONOMIC_MODEL' },
      { executionContext: 'ON_COMMERCIAL_MODEL_SAVE', governedAction: 'SAVE_COMMERCIAL_MODEL' },
      { executionContext: 'ON_DECISION_REVIEW', governedAction: 'REVIEW_DECISION' },
      { executionContext: 'ON_RECOMMENDATION_GENERATED', governedAction: 'REVIEW_RECOMMENDATION' },
      { executionContext: 'ON_OUTPUT_REQUEST', governedAction: 'PREPARE_OUTPUT' },
      { executionContext: 'ON_ADVISOR_REQUEST', governedAction: 'PREPARE_ADVISOR' },
      { executionContext: 'ON_OUTCOME_REQUEST', governedAction: 'PREPARE_OUTCOME' },
      { executionContext: 'ON_HANDOFF', governedAction: 'HANDOFF_DOWNSTREAM' },
      { executionContext: 'ON_PACKAGE_BUILD', governedAction: 'BUILD_KNOWLEDGE_PACKS' },
      { executionContext: 'ON_MUTATION', governedAction: 'VALIDATE_MUTATION' },
      { executionContext: 'ON_CONSUMPTION_REQUEST', governedAction: 'PREPARE_CONSUMPTION' },
    ]
    frameworkPackage.executionModel = {
      ...(frameworkPackage.executionModel || {}),
      stateModel: 'RUNTIME_KNOWLEDGE_MODEL',
    }
    frameworkPackage.workflowBindings = [
      ...(frameworkPackage.workflowBindings || []),
      ...rkmBindings.map((binding, index) => ({
        policyKey: rkmPolicyMap.get(binding.governedAction),
        executionContext: binding.executionContext,
        governedAction: binding.governedAction,
        priority: 700 + index,
      })),
    ]
    frameworkPackage.availableOutputKeys = [
      ...(frameworkPackage.availableOutputKeys || []),
      'executive-value-brief',
      'discovery-truth-summary',
      'economic-rationale',
      'decision-readiness-brief',
      'outcome-studio-brief',
      'commercial-clarity-brief',
    ]
    frameworkPackage.defaultOutputStyles = ['executive-runtime-brief']
    writeSeed('vmf_v3_1_framework_package.json', frameworkPackage)

    const agents = readSeed('vmf_v3_1_runtime_agents.json')
    const supportAssets = readSeed('vmf_v3_1_support_asset_manifest.json')
    fs.writeFileSync(path.join(tempSeedDir, 'support_assets/rkm-agent-asset.md'), 'agent asset\n', 'utf8')
    fs.writeFileSync(path.join(tempSeedDir, 'support_assets/rkm-policy-asset.md'), 'policy asset\n', 'utf8')
    if (agents.runtimeAgents && agents.runtimeAgents.length > 0) {
      supportAssets.assets.push({
        assetKey: 'rkm-agent-asset',
        fileName: 'support_assets/rkm-agent-asset.md',
        assetType: 'POLICY_GUIDANCE',
        targetType: 'RuntimeAgent',
        targetKey: agents.runtimeAgents[0].key,
        visible: false,
        editable: false,
        publishable: false,
        navigable: false,
        searchable: true,
        advisorAccessible: true,
        skillAccessible: true,
        runtimeAccessible: true,
        status: 'ACTIVE',
      })
    }
    const firstRkmPolicyKey = rkmPolicyMap.values().next().value
    if (firstRkmPolicyKey) {
      supportAssets.assets.push({
        assetKey: 'rkm-policy-asset',
        fileName: 'support_assets/rkm-policy-asset.md',
        assetType: 'POLICY_GUIDANCE',
        targetType: 'WorkflowPolicy',
        targetKey: firstRkmPolicyKey,
        visible: false,
        editable: false,
        publishable: false,
        navigable: false,
        searchable: true,
        advisorAccessible: true,
        skillAccessible: true,
        runtimeAccessible: true,
        status: 'ACTIVE',
      })
    }
    writeSeed('vmf_v3_1_support_asset_manifest.json', supportAssets)

    const { stdout } = await runSeedGuard([
      '--seed-version',
      '3.1',
      '--seed-dir',
      tempSeedDir,
      '--no-audit',
    ])
    const payload = JSON.parse(stdout)

    expect(payload.summary.mode).toBe('dry-run')
    expect(payload.editorOptionContract.status).toBe('pass')
    expect(payload.auditRegistryContract.status).toBe('pass')
    expect(payload.notes.filter((note) => note.level === 'error')).toEqual([])
    const checksByField = new Map(
      payload.editorOptionContract.checks.map((check) => [check.field, check]),
    )
    expect(checksByField.get('executionModel.stateModel')).toEqual(expect.objectContaining({
      seededValues: expect.arrayContaining(['RUNTIME_KNOWLEDGE_MODEL']),
      missingFromClient: [],
      missingFromBackend: [],
    }))
    expect(checksByField.get('workflowBindings.executionContext')).toEqual(expect.objectContaining({
      seededValues: expect.arrayContaining(['ON_DISCOVERY_SAVE', 'ON_ADVISOR_REQUEST', 'ON_OUTCOME_REQUEST']),
      missingFromClient: [],
      missingFromBackend: [],
    }))
    expect(checksByField.get('availableOutputKeys')).toEqual(expect.objectContaining({
      seededValues: expect.arrayContaining(['executive-value-brief', 'commercial-clarity-brief']),
      missingFromClient: [],
    }))
    expect(checksByField.get('defaultOutputStyles')).toEqual(expect.objectContaining({
      seededValues: expect.arrayContaining(['executive-runtime-brief']),
      missingFromClient: [],
    }))
  })

  test('blocks audit-shaped seed data that references an unregistered audit action', async () => {
    const tempRoot = createTempRoot('framework-seed-audit-contract-')
    const tempSeedDir = path.join(tempRoot, 'seed-data')
    fs.cpSync(seedDir, tempSeedDir, { recursive: true })

    fs.writeFileSync(
      path.join(tempSeedDir, 'audit_seed_test.json'),
      `${JSON.stringify({
        actorUserId: '507f1f77bcf86cd799439011',
        action: 'FUTURE_AUDIT_EVENT',
        resourceType: 'FrameworkPackage',
        resourceId: '807f1f77bcf86cd799439044',
        requestId: 'req-seed-audit-contract',
      }, null, 2)}\n`,
      'utf8',
    )

    await expect(runSeedGuard(['--seed-dir', tempSeedDir, '--no-audit'])).rejects.toMatchObject({
      stdout: expect.stringContaining('FUTURE_AUDIT_EVENT'),
    })
  })

  test('blocks generated seed data that contains an output key missing from the editor options', async () => {
    const tempRoot = createTempRoot('framework-seed-contract-')
    const tempSeedDir = path.join(tempRoot, 'seed-data')
    fs.cpSync(seedDir, tempSeedDir, { recursive: true })

    const packageFile = path.join(tempSeedDir, 'v2_3_1_framework_package.json')
    const frameworkPackage = JSON.parse(fs.readFileSync(packageFile, 'utf8'))
    frameworkPackage.availableOutputKeys = [
      ...(Array.isArray(frameworkPackage.availableOutputKeys) ? frameworkPackage.availableOutputKeys : []),
      'future-output-pack',
    ]
    fs.writeFileSync(packageFile, `${JSON.stringify(frameworkPackage, null, 2)}\n`, 'utf8')

    await expect(runSeedGuard(['--seed-dir', tempSeedDir, '--no-audit'])).rejects.toMatchObject({
      stdout: expect.stringContaining('future-output-pack'),
    })
  })

  test('preserves managed fields when updating existing records', async () => {
    const updatePayload = buildImportUpdatePayload({
      key: 'standard-package-2-3-1',
      name: 'Standard Package',
      isLocked: false,
      lockedAt: null,
      lockedBy: null,
      lockedReason: null,
      dependencyLock: null,
      lastCheckpointResult: null,
      status: 'DRAFT',
      assignedCustomerIds: [],
      updatedBy: '000000000000000000000001',
    })

    expect(updatePayload).toEqual({
      key: 'standard-package-2-3-1',
      name: 'Standard Package',
    })
  })

  test('updates existing seed rows through the safe payload only', async () => {
    const existing = {
      $locals: {},
      set: jest.fn(function set(payload) {
        this.payload = payload
      }),
      isModified: jest.fn(() => true),
      save: jest.fn(),
    }
    class FakeModel {
      static findOne = jest.fn(() => ({
        exec: jest.fn().mockResolvedValue(existing),
      }))
      constructor(record) {
        this.record = record
      }
    }

    const status = await importRecord(
      {
        label: 'Framework Packages',
        model: FakeModel,
        identityFields: ['key'],
      },
      {
        key: 'standard-package-2-3-1',
        name: 'Updated Package',
        status: 'DRAFT',
        lockedReason: null,
        lastCheckpointResult: null,
        updatedBy: '000000000000000000000001',
      },
    )

    expect(status).toBe('updated')
    expect(existing.set).toHaveBeenCalledWith({
      key: 'standard-package-2-3-1',
      name: 'Updated Package',
    })
    expect(existing.save).toHaveBeenCalled()
  })

  test('skips locked existing Runtime Control rows during side-by-side seed import', async () => {
    const existing = {
      isLocked: true,
      set: jest.fn(),
      isModified: jest.fn(),
      save: jest.fn(),
    }
    class FakeModel {
      static findOne = jest.fn(() => ({
        exec: jest.fn().mockResolvedValue(existing),
      }))
      constructor(record) {
        this.record = record
      }
    }

    const status = await importRecord(
      {
        label: 'Runtime Paths',
        model: FakeModel,
        identityFields: ['pathKey'],
      },
      {
        pathKey: 'framework_state.sections.customer_context',
        category: 'CUSTOMER_KNOWLEDGE',
        sourceType: 'CUSTOMER_RUNTIME_STATE',
      },
    )

    expect(status).toBe('skipped')
    expect(existing.set).not.toHaveBeenCalled()
    expect(existing.isModified).not.toHaveBeenCalled()
    expect(existing.save).not.toHaveBeenCalled()
  })

  test('creates missing seed rows', async () => {
    const saved = jest.fn()
    class FakeModel {
      static findOne = jest.fn(() => ({
        exec: jest.fn().mockResolvedValue(null),
      }))
      constructor(record) {
        this.record = record
        this.save = saved
      }
    }

    const status = await importRecord(
      {
        label: 'Runtime Paths',
        model: FakeModel,
        identityFields: ['pathKey'],
      },
      {
        pathKey: 'framework_state.sections.executive_summary',
      },
    )

    expect(status).toBe('created')
    expect(saved).toHaveBeenCalled()
  })

  test('reuses an immutable runtime support asset only when its content hash matches', async () => {
    const record = {
      stableId: 'vmf@3.1.5:customer-context-guidance', frameworkKey: 'VMF', packageKey: 'vmf',
      packageVersion: '3.1.5', assetKey: 'customer-context-guidance', ownerType: 'RuntimeSkill',
      ownerKey: 'skill-context', assetType: 'GUIDANCE', mimeType: 'text/markdown', status: 'ACTIVE',
      runtimeAccessible: true, storageKey: 'context.md', byteLength: 7, content: 'fixture',
      contentHash: 'a'.repeat(64), createdBy: '64b000000000000000000001',
    }
    const existing = { ...record, set: jest.fn(), save: jest.fn() }
    const findOne = jest.spyOn(RuntimeSupportAsset, 'findOne').mockReturnValue({
      exec: jest.fn().mockResolvedValue(existing),
    })
    const step = {
      label: 'Runtime Support Assets',
      model: RuntimeSupportAsset,
      identityFields: ['stableId'],
    }
    await expect(importRecord(step, record)).resolves.toBe('unchanged')
    await expect(importRecord(step, { ...record, contentHash: 'b'.repeat(64) }))
      .rejects.toThrow('Immutable runtime support asset hash conflict')
    for (const [field, value] of Object.entries({ stableId: 'other', frameworkKey: 'OTHER', packageKey: 'other',
      packageVersion: '3.1.6', assetKey: 'other', ownerType: 'Other', ownerKey: 'other', assetType: 'OTHER',
      mimeType: 'text/plain', status: 'INACTIVE', runtimeAccessible: false, storageKey: 'other.md', byteLength: 8 })) {
      await expect(importRecord(step, { ...record, [field]: value }))
        .rejects.toThrow(`metadata conflict for ${field === 'assetKey' ? value : record.assetKey}: ${field}`)
    }
    await expect(importRecord(step, { ...record, frameworkKey: ' vmf ', packageKey: ' VMF ',
      ownerKey: ' SKILL-CONTEXT ', assetType: ' guidance ', mimeType: ' TEXT/MARKDOWN ', status: ' active ',
      storageKey: ' context.md ', byteLength: '7', runtimeAccessible: 'true',
      createdBy: '64b000000000000000000002', createdAt: new Date() })).resolves.toBe('unchanged')
    expect(existing.set).not.toHaveBeenCalled()
    expect(existing.save).not.toHaveBeenCalled()
    findOne.mockRestore()
  })
})
