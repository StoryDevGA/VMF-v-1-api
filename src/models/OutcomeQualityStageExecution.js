import { OUTCOME_COMMERCIAL_DECISION_LED_EXPRESSION_PROFILE_VERSION } from '../utils/outcomeDecisionLedCommercialExpressionProfile.js'
import { OUTCOME_RENDITION_QUALITY_STAGE_VERSION, OUTCOME_RENDITION_QUALITY_STAGE_KEY, MASTER_LINKED_REVIEW_STAGE_VERSION, MASTER_LINKED_REVIEW_STAGE_KEYS,
  CORRECTED_MASTER_LINKED_REVIEW_STAGE_VERSION, CORRECTED_MASTER_LINKED_REVIEW_STAGE_KEY, CORRECTED_MASTER_LINKED_GENUINE_STAGE_KEY,
  CATEGORY_MASTER_LINKED_REVIEW_STAGE_VERSION, CATEGORY_MASTER_LINKED_REVIEW_STAGE_KEY,
  CATEGORY_GENUINE_MASTER_LINKED_REVIEW_STAGE_VERSION, CATEGORY_GENUINE_MASTER_LINKED_REVIEW_STAGE_KEY,
  APPROVED_MASTER_LINKED_REVIEW_STAGE_VERSION, APPROVED_MASTER_LINKED_REVIEW_STAGE_KEY,
  APPROVED_QA_MASTER_LINKED_REVIEW_STAGE_VERSION, APPROVED_QA_MASTER_LINKED_REVIEW_STAGE_KEY,
  NARROW_MASTER_LINKED_REVIEW_STAGE_VERSION, NARROW_MASTER_LINKED_REVIEW_STAGE_KEY } from '../utils/outcomeQualityStageSubjects.js'
import { hasCompletedStageIdentity, assertCompletedReviewStage, completedStageFilter, carriesCompletedReviewValue } from '../services/masterLinkedCompletedReviewContract.js'
import { assertRenditionQualityStage, hasRenditionQualityStageIdentity, reservedRenditionStageFilter, isRenditionQualityStageTime } from '../services/outcomeRenditionQualityStageContract.js'
import { RENDITION_TRANSPORT } from '../services/outcomeRenditionReviewClaimContract.js'
import { assertAuthorisedArlReceipt } from '../services/outcomeArlTransportRecoveryService.js'
import { assertOutcomeArlTransportReceipt } from '../services/outcomeArlTransportRecoveryService.js'
import { createHash } from 'node:crypto'
import { assertRlTransportReviewReceipt } from '../services/outcomeRlTransportReviewContract.js'
import { NATIVE_EXPRESSION_PROFILE_VERSIONS } from '../utils/outcomeNativeExpressionProfile.js'
import mongoose from 'mongoose'
import { OUTCOME_READABLE_EXPRESSION_PROFILE_VERSION, OUTCOME_PRESENTATION_EXPRESSION_PROFILE_VERSION, OUTCOME_STRUCTURED_EXPRESSION_PROFILE_VERSION } from '../utils/outcomeRenderedExpressionRevision.js'
import { assertCommercialOutputContract, getCommercialDiagramApplicability, OUTCOME_COMMERCIAL_CANDIDATE_TYPE, OUTCOME_COMMERCIAL_EXPRESSION_PROFILE_VERSION } from '../utils/outcomeCommercialExpressionProfile.js'
import { OUTCOME_COMMERCIAL_READABLE_EXPRESSION_PROFILE_VERSION } from '../utils/outcomeReadableCommercialExpressionProfile.js'
import { OUTCOME_COMMERCIAL_GOVERNED_EXPRESSION_PROFILE_VERSION } from '../utils/outcomeGovernedCommercialExpressionProfile.js'
import { WORKING_DRAFT_COMPOSITION_VERSIONS, isWorkingDraftCompositionIdentity } from '../services/outcomeWorkingDraftCompositionService.js'
import { resolveOutcomeAudienceRequest } from '../services/outcomeAudienceRequestResolutionService.js'
import { resolveOutcomeCompositionRequest } from '../services/outcomeCompositionRequestResolutionService.js'
import { assertNativeWorkingDraftWitness, assertNativeStageWitness, isNativeSourceAuthoringProjection, assertReviewedPreviewAdoptionReceipt,
  assertNativeWorkingDraftBasis } from '../services/outcomeNativeSourceAssertionContract.js'

import {
  OUTCOME_ACCEPTED_TRUTH_IDENTITY_CONTRACT_VERSION,
  OUTCOME_ARL_MEANING_REVIEW_SCHEMA_VERSION,
  OUTCOME_FRAMEWORK_GUIDANCE_SCHEMA_VERSION,
  OUTCOME_GOVERNED_QUALITY_CONTRACT_VERSION,
  OUTCOME_NARRATIVE_PLAN_SCHEMA_VERSION,
  OUTCOME_QUALITY_STAGE_PROVIDER_CONFIG_VERSIONS,
  OUTCOME_QUALITY_STAGE_ERROR_CODES,
  OUTCOME_QUALITY_STAGE_OUTPUT_TYPES,
  OUTCOME_QUALITY_STAGE_SEQUENCE,
  OUTCOME_QUALITY_STAGE_STATUSES,
  OUTCOME_QUALITY_STAGES,
  OUTCOME_RENDERED_EXPRESSION_RL_SCHEMA_VERSION,
  OUTCOME_RENDERED_EXPRESSION_SCHEMA_VERSION,
  OUTCOME_WORKING_DRAFT_SCHEMA_VERSION,
  OUTCOME_WORKING_DRAFT_PROOF_DISPOSITIONS,
  OUTCOME_WORKING_DRAFT_VALIDATION_STATUSES,
} from '../constants/outcomeGovernedQuality.js'
import { findOutcomeFrameworkGuidanceStageClaim } from '../utils/outcomeFrameworkGuidanceStageClaims.js'
import { containsOutcomeWorkingDraftProhibitedStageClaim } from '../utils/outcomeWorkingDraftStageClaims.js'
import {
  OUTCOME_WORKING_DRAFT_MEANING_CLASSES,
  OUTCOME_WORKING_DRAFT_PRIORITY_BASES,
  OUTCOME_WORKING_DRAFT_PROOF_DEPENDENCIES,
} from '../services/outcomeWorkingDraftMeaningBoundaryService.js'

const sha256Pattern = /^[a-f0-9]{64}$/
const contentHashPattern = /^sha256:[a-f0-9]{64}$/
const stableKeyPattern = /^[a-z0-9](?:[a-z0-9._-]{0,138}[a-z0-9])?$/
const sectionRootPattern = /^framework_state\.sections\.([a-z0-9](?:[a-z0-9_-]{0,138}[a-z0-9])?)$/
const legacySectionPathPattern = /^framework_state\.sections\.([a-z0-9](?:[a-z0-9_-]{0,138}[a-z0-9])?)(\.accepted)?$/
const nestedOptions = { _id: false, strict: 'throw' }
const historicalArlProviderVersion = 'OUTCOME_ARL_MEANING_REVIEW_OPENAI_RESPONSES_V11_REASONING'
const historicalReadDocuments = new WeakSet()
const creationProviderVersions = Object.freeze(['', RENDITION_TRANSPORT.configurationVersion,
  ...new Set(Object.values(OUTCOME_QUALITY_STAGE_PROVIDER_CONFIG_VERSIONS).flat())])
const allowsHistoricalRead = (document, version) => Boolean(document && historicalReadDocuments.has(document)
  && document.stageKey === OUTCOME_QUALITY_STAGES.ARL_MEANING_REVIEW
  && document.status === OUTCOME_QUALITY_STAGE_STATUSES.SUCCEEDED && version === historicalArlProviderVersion)
const isHistoricalProviderVersion = value => typeof value === 'string' && value.trim() === historicalArlProviderVersion
const historicalProviderWrite = value => {
  if (!value || typeof value !== 'object') return false
  const legacyValue = candidate => isHistoricalProviderVersion(candidate)
    || isHistoricalProviderVersion(candidate?.$eq)
    || (Array.isArray(candidate?.$in) && candidate.$in.some(isHistoricalProviderVersion))
  if (legacyValue(value.executionIdentity?.providerConfigurationVersion)
    || legacyValue(value.executionIdentity?.$eq?.providerConfigurationVersion)
    || legacyValue(value['executionIdentity.providerConfigurationVersion'])) return true
  if (value.$rename && Object.values(value.$rename).some(target =>
    ['executionIdentity', 'executionIdentity.providerConfigurationVersion'].includes(target))) return true
  return ['$set', '$setOnInsert'].some(key => historicalProviderWrite(value[key]))
    || ['$and', '$or', '$nor'].some(key => Array.isArray(value[key]) && value[key].some(historicalProviderWrite))
}
const requiredText = (maxlength) => ({ type: String, required: true, trim: true, minlength: 1, maxlength })
const optionalText = (maxlength) => ({ type: String, trim: true, maxlength, default: '' })
const strictInteger = ({ min = 0, max = Number.MAX_SAFE_INTEGER }) => ({
  type: mongoose.Schema.Types.Mixed,
  required: true,
  validate: {
    validator: (value) => typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max,
    message: 'Integer value is outside the governed boundary.',
  },
})
const stringArray = ({ min = 0, max, itemMax }) => ({
  type: [{ type: String, trim: true, minlength: 1, maxlength: itemMax }],
  required: true,
  default: undefined,
  validate: {
    validator: (value) => Array.isArray(value) && value.length >= min && value.length <= max,
    message: 'Array length is outside the governed boundary.',
  },
})
const receiptString = {
  type: String, required: true,
  set(value) {
    if (typeof value !== 'string') throw new mongoose.Error.CastError('String', value, 'evidenceToMeaning')
    return value
  },
}

const acceptedSectionSchema = new mongoose.Schema({
  sectionKey: { ...requiredText(140), lowercase: true, match: stableKeyPattern },
  stateSectionKey: { type: String, trim: true, lowercase: true, maxlength: 140, match: stableKeyPattern },
  runtimePath: requiredText(500),
  truthHash: { type: String, required: true, lowercase: true, match: contentHashPattern },
}, nestedOptions)

const assignedPackSchema = new mongoose.Schema({
  activationId: requiredText(180),
  packId: requiredText(180),
  versionId: requiredText(180),
  contentHash: { type: String, required: true, lowercase: true, match: contentHashPattern },
  packType: requiredText(100),
  packKey: { ...requiredText(140), lowercase: true, match: stableKeyPattern },
  knowledgeLayer: requiredText(100),
  executionMode: requiredText(100),
  requirement: requiredText(40),
  stageRole: {
    type: String,
    required: true,
    enum: [
      OUTCOME_QUALITY_STAGES.FRAMEWORK_GUIDANCE,
      OUTCOME_QUALITY_STAGES.WORKING_DRAFT,
      OUTCOME_QUALITY_STAGES.ARL_MEANING_REVIEW,
      OUTCOME_QUALITY_STAGES.OUTCOME_NARRATIVE_PLAN,
      OUTCOME_QUALITY_STAGES.OUTPUT_SHAPING,
      OUTCOME_QUALITY_STAGES.RENDERED_EXPRESSION_RL,
    ],
  },
}, nestedOptions)

const consumerIntentSchema = new mongoose.Schema({
  audienceResolution: { type: mongoose.Schema.Types.Mixed, default: undefined,
    validate: { validator(value) {
      try { return value && Array.isArray(value.mappings) && value.mappings.length <= 50
        && Buffer.byteLength(JSON.stringify(value)) <= 16384
        && hash(value) === hash(resolveOutcomeAudienceRequest(this.audience)) } catch { return false }
    }, message: 'Audience request resolution must match the canonical request.' } },
  compositionResolution: { type: mongoose.Schema.Types.Mixed, default: undefined,
    validate: { validator(value) {
      try { return value && Array.isArray(value.mappings) && value.mappings.length <= 50
        && Buffer.byteLength(JSON.stringify(value)) <= 16384
        && hash(value) === hash(resolveOutcomeCompositionRequest(value.mappings)) } catch { return false }
    }, message: 'Composition request resolution must match the canonical request.' } },
  originalRequest: optionalText(4000),
  outcome: requiredText(4000),
  decisionPurpose: requiredText(4000),
  consumer: requiredText(500),
  audience: stringArray({ min: 1, max: 50, itemMax: 500 }),
  requestedOutputTypeKey: { ...requiredText(140), lowercase: true, match: stableKeyPattern },
  format: requiredText(1000),
  channel: optionalText(1000),
  requirements: stringArray({ max: 50, itemMax: 2000 }),
  unresolvedGaps: stringArray({ max: 50, itemMax: 2000 }),
  outputTypeLabel: optionalText(500),
  evidenceSource: optionalText(4000),
  constraints: stringArray({ max: 50, itemMax: 2000 }),
  resolutionBasis: { type: mongoose.Schema.Types.Mixed, required: true },
  missingRequiredFields: stringArray({ max: 50, itemMax: 2000 }),
  clarificationQuestions: stringArray({ max: 50, itemMax: 2000 }),
  answeredClarificationQuestions: stringArray({ max: 50, itemMax: 2000 }),
}, { ...nestedOptions, minimize: false })

const nativeOutputWitnessSchema = new mongoose.Schema({
          contractVersion: { ...receiptString, enum: ['native-working-draft-output.v1', 'native-review-chain-output.v1', 'native-working-draft-output.v2', 'native-review-chain-output.v2', 'native-working-draft-output.v3', 'native-review-chain-output.v3', 'native-review-chain-output.v4'] },
          adoption: { type: mongoose.Schema.Types.Mixed, default: undefined },
          expression: { type: mongoose.Schema.Types.Mixed, default: undefined },
          projectionHash: { ...receiptString, match: sha256Pattern },
          outputHash: { ...receiptString, match: sha256Pattern },
          descriptor: { type: new mongoose.Schema({
            contractVersion: { ...receiptString, enum: ['native-source-assertion-draft-proposal.v1', 'native-source-assertion-draft-proposal.v2'] },
            contextHash: { ...receiptString, match: sha256Pattern }, proposalHash: { ...receiptString, match: sha256Pattern },
            sourceSnapshotHash: { ...receiptString, match: sha256Pattern }, targetReceiptFingerprint: { ...receiptString, match: sha256Pattern },
            requestHash: { ...receiptString, match: sha256Pattern }, reviewPopulationHash: { ...receiptString, match: sha256Pattern },
          }, nestedOptions), required: true },
          sections: { type: [new mongoose.Schema({
            sectionKey: { ...receiptString, match: stableKeyPattern },
            role: { ...receiptString, enum: ['SOURCE_ASSERTION_CONTEXT', 'REQUEST_CONTEXT', 'RECORDED_LIMITATIONS'] },
            claimKeys: { type: [{ ...receiptString, match: stableKeyPattern }], required: true, default: undefined },
            contentHash: { type: String, match: sha256Pattern, default: undefined },
          }, nestedOptions)], required: true, default: undefined },
        }, nestedOptions)

const inputSnapshotSchema = new mongoose.Schema({
  workingDraftReferenceLedger: {
    type: new mongoose.Schema({
      version: { ...receiptString, enum: ['working-draft-reference-ledger.v1', 'working-draft-reference-ledger.v2'] },
      retainedOnly: { type: mongoose.Schema.Types.Mixed, default: undefined },
      contractId: { ...receiptString, match: /^etm_[a-f0-9]{64}$/ },
      contractHash: { ...receiptString, match: sha256Pattern },
      projectionHash: { ...receiptString, match: sha256Pattern },
      fingerprint: { ...receiptString, match: sha256Pattern },
      targetSectionKeys: { type: [{ ...receiptString, match: stableKeyPattern }], required: true, default: undefined },
      claims: { type: [new mongoose.Schema({
        claimKey: { ...receiptString, match: stableKeyPattern },
        sourceSectionKeys: { type: [{ ...receiptString, match: stableKeyPattern }], required: true, default: undefined },
        targetSectionKeys: { type: [{ ...receiptString, match: stableKeyPattern }], required: true, default: undefined },
      }, nestedOptions)], required: true, default: undefined },
    }, nestedOptions),
    default: undefined,
    validate: { validator: (value) => value !== null, message: 'Working Draft reference ledger cannot be null.' },
  },
  evidenceToMeaning: {
    type: new mongoose.Schema({
      contractVersion: { ...receiptString, enum: ['evidence-to-meaning-provider.v1', 'evidence-to-draft-provider.v2'] },
      contractId: { ...receiptString, match: /^etm_[a-f0-9]{64}$/,
        validate: { validator(value) { return value === `etm_${this.contractHash}` }, message: 'Evidence contract identity must match its hash.' } },
      contractHash: { ...receiptString, match: sha256Pattern },
      projectionHash: { ...receiptString, match: sha256Pattern },
      nativeDraftAuthoring: { type: new mongoose.Schema({
        contractVersion: { ...receiptString, enum: ['native-source-authoring.v1'] },
      }, nestedOptions), default: undefined, validate: { validator: value => value !== null, message: 'Native authoring policy cannot be null.' } },
      nativeWorkingDraftBasis: { type: new mongoose.Schema({
        stageExecutionId: requiredText(200), outputFingerprint: { ...receiptString, match: sha256Pattern },
        witness: { type: nativeOutputWitnessSchema, required: true },
      }, nestedOptions), default: undefined, validate: { validator: value => value !== null, message: 'Native Working Draft basis cannot be null.' } },
      nativeSourceOutput: { type: nativeOutputWitnessSchema, default: undefined,
        validate: { validator: value => value !== null, message: 'Native output witness cannot be null.' } },
      nativeStageOutput: { type: nativeOutputWitnessSchema, default: undefined,
        validate: { validator: value => value !== null, message: 'Native stage witness cannot be null.' } },
    }, nestedOptions),
    default: undefined,
    validate: { validator: (value) => value !== null, message: 'Evidence lineage receipt cannot be null.' },
  },
  requestBindingFingerprint: { type: String, lowercase: true, match: sha256Pattern },
  plan: {
    type: new mongoose.Schema({
      recordId: requiredText(180),
      planId: requiredText(180),
      planVersion: strictInteger({ min: 1 }),
      planFingerprint: { type: String, required: true, lowercase: true, match: sha256Pattern },
      resolutionFingerprint: { type: String, required: true, lowercase: true, match: sha256Pattern },
      contextFingerprint: { type: String, required: true, lowercase: true, match: sha256Pattern },
    }, nestedOptions),
    required: true,
  },
  lockedTruth: {
    type: new mongoose.Schema({
      acceptedTruthIdentityContractVersion: {
        type: String,
        trim: true,
        enum: [OUTCOME_ACCEPTED_TRUTH_IDENTITY_CONTRACT_VERSION],
      },
      publishSnapshotId: requiredText(180),
      publishSnapshotHash: { type: String, required: true, lowercase: true, match: sha256Pattern },
      lockSnapshotId: requiredText(180),
      lockSnapshotHash: { type: String, required: true, lowercase: true, match: sha256Pattern },
      replayAnchorId: requiredText(180),
      replayAnchorHash: { type: String, required: true, lowercase: true, match: sha256Pattern },
      dependencySnapshotId: requiredText(180),
      dependencySnapshotHash: { type: String, required: true, lowercase: true, match: sha256Pattern },
      acceptedSectionCount: strictInteger({ min: 1, max: 100 }),
      acceptedSections: {
        type: [acceptedSectionSchema], required: true, default: undefined,
        validate: { validator: (value) => Array.isArray(value) && value.length >= 1 && value.length <= 100 },
      },
    }, nestedOptions),
    required: true,
  },
  consumerIntent: { type: consumerIntentSchema, required: true },
  consumerIntentFingerprint: { type: String, required: true, lowercase: true, match: sha256Pattern },
  stage: {
    type: new mongoose.Schema({
      stageKey: {
        type: String,
        required: true,
        enum: [
          OUTCOME_QUALITY_STAGES.FRAMEWORK_GUIDANCE,
          OUTCOME_QUALITY_STAGES.WORKING_DRAFT,
          OUTCOME_QUALITY_STAGES.ARL_MEANING_REVIEW,
          OUTCOME_QUALITY_STAGES.OUTCOME_NARRATIVE_PLAN,
          OUTCOME_QUALITY_STAGES.OUTPUT_SHAPING,
          OUTCOME_QUALITY_STAGES.RENDERED_EXPRESSION_RL,
        ],
      },
      stageOrder: strictInteger({ min: 1, max: 6 }),
      assignedActivationCount: strictInteger({ min: 0, max: 100 }),
      assignedPacks: {
        type: [assignedPackSchema], required: true, default: undefined,
        validate: { validator: (value) => Array.isArray(value) && value.length <= 100 },
      },
    }, nestedOptions),
    required: true,
  },
  sourceStage: {
    type: new mongoose.Schema({
      stageExecutionId: requiredText(180),
      stageKey: {
        type: String,
        required: true,
        enum: [
          OUTCOME_QUALITY_STAGES.FRAMEWORK_GUIDANCE,
          OUTCOME_QUALITY_STAGES.WORKING_DRAFT,
          OUTCOME_QUALITY_STAGES.ARL_MEANING_REVIEW,
          OUTCOME_QUALITY_STAGES.OUTCOME_NARRATIVE_PLAN,
          OUTCOME_QUALITY_STAGES.OUTPUT_SHAPING,
        ],
      },
      stageOrder: strictInteger({ min: 1, max: 5 }),
      attemptNumber: strictInteger({ min: 1 }),
      attemptFingerprint: { type: String, required: true, lowercase: true, match: sha256Pattern },
      outputFingerprint: { type: String, required: true, lowercase: true, match: sha256Pattern },
      outputType: {
        type: String,
        required: true,
        enum: [
          OUTCOME_QUALITY_STAGE_OUTPUT_TYPES.FRAMEWORK_GUIDANCE_ANALYSIS,
          OUTCOME_QUALITY_STAGE_OUTPUT_TYPES.WORKING_DRAFT,
          OUTCOME_QUALITY_STAGE_OUTPUT_TYPES.ARL_MEANING_REVIEW,
          OUTCOME_QUALITY_STAGE_OUTPUT_TYPES.OUTCOME_NARRATIVE_PLAN,
          OUTCOME_QUALITY_STAGE_OUTPUT_TYPES.RENDERED_EXPRESSION,
        ],
      },
      schemaVersion: {
        type: String,
        required: true,
        enum: [
          OUTCOME_FRAMEWORK_GUIDANCE_SCHEMA_VERSION,
          OUTCOME_WORKING_DRAFT_SCHEMA_VERSION,
          OUTCOME_ARL_MEANING_REVIEW_SCHEMA_VERSION,
          OUTCOME_NARRATIVE_PLAN_SCHEMA_VERSION,
          OUTCOME_RENDERED_EXPRESSION_SCHEMA_VERSION,
        ],
      },
      decisionLogicFingerprint: {
        type: String,
        required() {
          return this.stageKey === OUTCOME_QUALITY_STAGES.WORKING_DRAFT
        },
        lowercase: true,
        match: /^(?:[a-f0-9]{64})?$/,
      },
    }, nestedOptions),
  },
  visibleGaps: stringArray({ max: 50, itemMax: 2000 }),
}, nestedOptions)

const failureSchema = new mongoose.Schema({
  failureCode: { ...requiredText(140), uppercase: true, match: /^[A-Z0-9](?:[A-Z0-9._-]{0,138}[A-Z0-9])?$/ },
  safeReason: requiredText(500),
  retryable: {
    type: mongoose.Schema.Types.Mixed,
    required: true,
    validate: { validator: (value) => typeof value === 'boolean', message: 'Retryable must be a boolean.' },
  },
}, nestedOptions)

const executionIdentitySchema = new mongoose.Schema({
  rlTransportReview: { type: mongoose.Schema.Types.Mixed, default: undefined },
  reviewedPreviewAdoption: { type: mongoose.Schema.Types.Mixed, default: undefined },
  transportReceipt: { type: mongoose.Schema.Types.Mixed, default: undefined },
  authorisedReview: { type: mongoose.Schema.Types.Mixed, default: undefined },
  executionMode: requiredText(80),
  providerKey: { ...optionalText(140), lowercase: true, match: /^(?:[a-z0-9](?:[a-z0-9._-]{0,138}[a-z0-9])?)?$/ },
  providerConfigurationVersion: {
    ...optionalText(160),
    validate: {
      validator(value) {
        return value == null || creationProviderVersions.includes(value)
          || (this.ownerDocument?.()?.contractVersion === MASTER_LINKED_REVIEW_STAGE_VERSION
            && Object.values(MASTER_LINKED_REVIEW_STAGE_KEYS).includes(this.ownerDocument?.()?.stageKey) && value === 'MASTER_LINKED_DOCX_PREPARATION_V2')
          || (this.ownerDocument?.()?.contractVersion === CORRECTED_MASTER_LINKED_REVIEW_STAGE_VERSION
            && [CORRECTED_MASTER_LINKED_REVIEW_STAGE_KEY, CORRECTED_MASTER_LINKED_GENUINE_STAGE_KEY].includes(this.ownerDocument?.()?.stageKey)
            && value === 'MASTER_LINKED_DOCX_CORRECTION_PREPARATION_V1')
          || (this.ownerDocument?.()?.contractVersion === CATEGORY_MASTER_LINKED_REVIEW_STAGE_VERSION
            && this.ownerDocument?.()?.stageKey === CATEGORY_MASTER_LINKED_REVIEW_STAGE_KEY && value === 'MASTER_LINKED_DOCX_CATEGORY_QA_V1')
          || (this.ownerDocument?.()?.contractVersion === CATEGORY_GENUINE_MASTER_LINKED_REVIEW_STAGE_VERSION
            && this.ownerDocument?.()?.stageKey === CATEGORY_GENUINE_MASTER_LINKED_REVIEW_STAGE_KEY && value === 'MASTER_LINKED_DOCX_CATEGORY_GENUINE_V1')
          || (this.ownerDocument?.()?.contractVersion === APPROVED_MASTER_LINKED_REVIEW_STAGE_VERSION
            && this.ownerDocument?.()?.stageKey === APPROVED_MASTER_LINKED_REVIEW_STAGE_KEY && value === 'MASTER_LINKED_DOCX_APPROVED_GENUINE_V1')
          || (this.ownerDocument?.()?.contractVersion === APPROVED_QA_MASTER_LINKED_REVIEW_STAGE_VERSION
            && this.ownerDocument?.()?.stageKey === APPROVED_QA_MASTER_LINKED_REVIEW_STAGE_KEY && value === 'MASTER_LINKED_DOCX_APPROVED_QA_V1')
          || (this.ownerDocument?.()?.contractVersion === NARROW_MASTER_LINKED_REVIEW_STAGE_VERSION
            && this.ownerDocument?.()?.stageKey === NARROW_MASTER_LINKED_REVIEW_STAGE_KEY && value === 'MASTER_LINKED_DOCX_NARROW_GENUINE_V1')
          || allowsHistoricalRead(this.ownerDocument?.(), value)
      },
      message: mongoose.Error.messages.String.enum,
      type: 'enum',
      enumValues: creationProviderVersions,
    },
  },
  model: optionalText(160),
  grrExecutionId: optionalText(180),
  grrRuntimeArtifactId: optionalText(180),
  runtimeVersion: requiredText(80),
}, nestedOptions)

const schema = new mongoose.Schema({
  stageExecutionId: { type: String, required: true, immutable: true, trim: true, maxlength: 180 },
  qualityRunId: { type: String, required: true, immutable: true, trim: true, maxlength: 180 },
  contractVersion: { type: String, required: true, immutable: true, enum: [OUTCOME_GOVERNED_QUALITY_CONTRACT_VERSION, OUTCOME_RENDITION_QUALITY_STAGE_VERSION, MASTER_LINKED_REVIEW_STAGE_VERSION, CORRECTED_MASTER_LINKED_REVIEW_STAGE_VERSION, CATEGORY_MASTER_LINKED_REVIEW_STAGE_VERSION, CATEGORY_GENUINE_MASTER_LINKED_REVIEW_STAGE_VERSION, APPROVED_MASTER_LINKED_REVIEW_STAGE_VERSION, APPROVED_QA_MASTER_LINKED_REVIEW_STAGE_VERSION, NARROW_MASTER_LINKED_REVIEW_STAGE_VERSION], default: OUTCOME_GOVERNED_QUALITY_CONTRACT_VERSION },
  tenantId: { type: mongoose.Schema.Types.ObjectId, ref: 'Tenant', required: true, immutable: true },
  customerId: { type: mongoose.Schema.Types.ObjectId, ref: 'Customer', required: true, immutable: true },
  runtimeInstanceId: { type: mongoose.Schema.Types.ObjectId, ref: 'RuntimeInstance', required: true, immutable: true },
  runtimeInstanceKey: { type: String, required: true, immutable: true, trim: true, lowercase: true, maxlength: 160 },
  knowledgeCompositionPlanRecordId: { type: mongoose.Schema.Types.ObjectId, ref: 'OutcomeKnowledgeCompositionPlan', required: true, immutable: true },
  planId: { type: String, required: true, immutable: true, trim: true, maxlength: 180 },
  requestId: { type: String, immutable: true, trim: true, maxlength: 180 },
  draftId: { type: String, immutable: true, trim: true, maxlength: 180 },
  draftIterationId: { type: String, immutable: true, trim: true, maxlength: 180 },
  planVersion: { ...strictInteger({ min: 1 }), immutable: true },
  planFingerprint: { type: String, required: true, immutable: true, match: sha256Pattern },
  resolutionFingerprint: { type: String, required: true, immutable: true, match: sha256Pattern },
  contextFingerprint: { type: String, required: true, immutable: true, match: sha256Pattern },
  stageKey: {
    type: String,
    required: true,
    immutable: true,
    enum: [
      OUTCOME_RENDITION_QUALITY_STAGE_KEY,
      ...Object.values(MASTER_LINKED_REVIEW_STAGE_KEYS),
      CORRECTED_MASTER_LINKED_REVIEW_STAGE_KEY,
      CORRECTED_MASTER_LINKED_GENUINE_STAGE_KEY,
      CATEGORY_MASTER_LINKED_REVIEW_STAGE_KEY,
      CATEGORY_GENUINE_MASTER_LINKED_REVIEW_STAGE_KEY,
      APPROVED_MASTER_LINKED_REVIEW_STAGE_KEY,
      APPROVED_QA_MASTER_LINKED_REVIEW_STAGE_KEY,
      NARROW_MASTER_LINKED_REVIEW_STAGE_KEY,
      OUTCOME_QUALITY_STAGES.FRAMEWORK_GUIDANCE,
      OUTCOME_QUALITY_STAGES.WORKING_DRAFT,
      OUTCOME_QUALITY_STAGES.ARL_MEANING_REVIEW,
      OUTCOME_QUALITY_STAGES.OUTCOME_NARRATIVE_PLAN,
      OUTCOME_QUALITY_STAGES.OUTPUT_SHAPING,
      OUTCOME_QUALITY_STAGES.RENDERED_EXPRESSION_RL,
    ],
  },
  stageOrder: { ...strictInteger({ min: 0, max: 6 }), immutable: true },
  attemptNumber: { ...strictInteger({ min: 1 }), immutable: true },
  predecessorStageExecutionId: { type: String, immutable: true, trim: true, maxlength: 180, default: '' },
  predecessorAttemptFingerprint: { type: String, immutable: true, match: /^(?:[a-f0-9]{64})?$/, default: '' },
  status: { type: String, required: true, immutable: true, enum: Object.values(OUTCOME_QUALITY_STAGE_STATUSES) },
  inputFingerprint: { type: String, required: true, immutable: true, match: sha256Pattern },
  outputFingerprint: { type: String, immutable: true, match: /^(?:[a-f0-9]{64})?$/, default: '' },
  attemptFingerprint: { type: String, required: true, immutable: true, match: sha256Pattern },
  inputSnapshot: { type: inputSnapshotSchema, required() { return ![OUTCOME_RENDITION_QUALITY_STAGE_VERSION, MASTER_LINKED_REVIEW_STAGE_VERSION, CORRECTED_MASTER_LINKED_REVIEW_STAGE_VERSION, CATEGORY_MASTER_LINKED_REVIEW_STAGE_VERSION, CATEGORY_GENUINE_MASTER_LINKED_REVIEW_STAGE_VERSION, APPROVED_MASTER_LINKED_REVIEW_STAGE_VERSION, APPROVED_QA_MASTER_LINKED_REVIEW_STAGE_VERSION, NARROW_MASTER_LINKED_REVIEW_STAGE_VERSION].includes(this.contractVersion) }, immutable: true },
  renditionInputSnapshot: { type: mongoose.Schema.Types.Mixed, default: undefined, immutable: true },
  outputSnapshot: { type: mongoose.Schema.Types.Mixed, immutable: true, default: undefined },
  failure: { type: failureSchema, immutable: true, default: undefined },
  executionIdentity: { type: executionIdentitySchema, required: true, immutable: true },
  assignedActivationCount: { ...strictInteger({ min: 0, max: 100 }), immutable: true },
  contributingActivationCount: { ...strictInteger({ max: 100 }), immutable: true },
  truthReferenceCount: { ...strictInteger({ max: 100 }), immutable: true },
  startedAt: { type: Date, required: true, immutable: true },
  completedAt: { type: Date, required: true, immutable: true },
  durationMs: { ...strictInteger({ max: 86_400_000 }), immutable: true },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, immutable: true },
}, {
  collection: 'outcome_quality_stage_executions',
  strict: 'throw',
  timestamps: { createdAt: true, updatedAt: false },
  toJSON: {
    transform(_doc, ret) {
      ret.id = String(ret._id)
      delete ret._id
      delete ret.__v
      return ret
    },
  },
})

schema.index({ stageExecutionId: 1 }, { unique: true, name: 'uniq_outcome_quality_stage_execution_id' })
schema.index(
  { runtimeInstanceId: 1, planId: 1, stageKey: 1, attemptNumber: 1 },
  { unique: true, name: 'uniq_outcome_quality_stage_attempt' },
)

const immutableError = () => {
  const error = new Error('Outcome quality stage executions are immutable.')
  error.code = OUTCOME_QUALITY_STAGE_ERROR_CODES.IMMUTABLE
  error.status = 409
  return error
}

// Preserve legacy Date casting, but remember the original input type so a new
// rendition branch cannot admit numeric/noncanonical times after ODM casting.
for (const field of ['startedAt', 'completedAt']) schema.path(field).set(function rememberRenditionTime(value) {
  this.$locals.renditionTimeInputs ||= {}
  this.$locals.renditionTimeInputs[field] = isRenditionQualityStageTime(value)
  return value
})

const shapeError = (message) => {
  const error = new mongoose.Error.ValidationError()
  error.addError('governedShape', new mongoose.Error.ValidatorError({ message }))
  return error
}

const plain = (value) => value?.toObject ? value.toObject({ depopulate: true }) : value
const canonicalize = (value) => {
  if (value instanceof Date) return value.toISOString()
  if (value instanceof mongoose.Types.ObjectId) return value.toString().toLowerCase()
  if (Array.isArray(value)) return value.map(canonicalize)
  if (value && typeof value === 'object') return Object.keys(value).sort().reduce((result, key) => {
    if (key !== '_id' && key !== '__v' && value[key] !== undefined) result[key] = canonicalize(value[key])
    return result
  }, {})
  return value
}
const hash = (value) => createHash('sha256').update(JSON.stringify(canonicalize(value))).digest('hex')
const sameSet = (left, right) => JSON.stringify([...new Set(left)].sort()) === JSON.stringify([...new Set(right)].sort())
const exactKeys = (value, keys) => Boolean(
  value
  && typeof value === 'object'
  && !Array.isArray(value)
  && Object.keys(value).length === keys.length
  && keys.every((key) => Object.prototype.hasOwnProperty.call(value, key)),
)
const stageOrders = Object.freeze({
  [OUTCOME_QUALITY_STAGES.FRAMEWORK_GUIDANCE]: 1,
  [OUTCOME_QUALITY_STAGES.WORKING_DRAFT]: 2,
  [OUTCOME_QUALITY_STAGES.ARL_MEANING_REVIEW]: 3,
  [OUTCOME_QUALITY_STAGES.OUTCOME_NARRATIVE_PLAN]: 4,
  [OUTCOME_QUALITY_STAGES.OUTPUT_SHAPING]: 5,
  [OUTCOME_QUALITY_STAGES.RENDERED_EXPRESSION_RL]: 6,
})
const arlRequiredDimensions = Object.freeze([
  'ANALYTICAL_STRENGTH', 'COHERENCE', 'PRIORITISATION', 'EVIDENCE_USE', 'DECISION_USEFULNESS',
])
const rlRequiredDimensions = Object.freeze([
  'STATEMENTS', 'HEADINGS', 'DIAGRAMS', 'HIERARCHY', 'QUALIFICATION', 'ACCESSIBILITY', 'BRAND_EXPRESSION',
])
const nonEmptyString = (value) => typeof value === 'string' && value.length >= 1
const stringArrayValid = (value, { min = 0 } = {}) => Array.isArray(value)
  && value.length >= min
  && value.every(nonEmptyString)
const outputShapeValid = ({ stageKey, output, input }) => {
  if (!output || JSON.stringify(output.visibleGaps) !== JSON.stringify(input.visibleGaps)) return false
  let nativeStageWitness
  if (Object.hasOwn(input.evidenceToMeaning || {}, 'nativeStageOutput')) {
    try { nativeStageWitness = assertNativeStageWitness(input.evidenceToMeaning, output) } catch { return false }
  }
  const nativeContext = index => Boolean(nativeStageWitness
    && ['REQUEST_CONTEXT', 'RECORDED_LIMITATIONS'].includes(nativeStageWitness.sections[index]?.role))
  if (stageKey === OUTCOME_QUALITY_STAGES.FRAMEWORK_GUIDANCE) {
    return output.outputType === OUTCOME_QUALITY_STAGE_OUTPUT_TYPES.FRAMEWORK_GUIDANCE_ANALYSIS
      && output.schemaVersion === OUTCOME_FRAMEWORK_GUIDANCE_SCHEMA_VERSION
      && Array.isArray(output.sections)
      && output.sections.length >= 1
      && exactKeys(output, [
        'outputType', 'schemaVersion', 'title', 'sections', 'decisionUsefulness', 'assumptions', 'visibleGaps',
      ])
  }
  if (stageKey === OUTCOME_QUALITY_STAGES.WORKING_DRAFT) {
    let nativeWitness
    if (Object.hasOwn(input.evidenceToMeaning || {}, 'nativeSourceOutput')) {
      try { nativeWitness = assertNativeWorkingDraftWitness(input.evidenceToMeaning, output) } catch { return false }
    }
    const sectionsValid = Array.isArray(output.sections)
      && output.sections.length >= 1
      && output.sections.every((section, sectionIndex) => exactKeys(section, [
        'order', 'sectionKey', 'title', 'content', 'claims', 'truthReferences',
        'contributingActivationIds', 'assumptions', 'gaps',
      ])
        && section.order === sectionIndex + 1
        && nonEmptyString(section.sectionKey)
        && nonEmptyString(section.title)
        && nonEmptyString(section.content)
        && stringArrayValid(section.truthReferences, { min: nativeWitness && ['REQUEST_CONTEXT', 'RECORDED_LIMITATIONS'].includes(nativeWitness.sections[sectionIndex]?.role) ? 0 : 1 })
        && stringArrayValid(section.contributingActivationIds, { min: 1 })
        && stringArrayValid(section.assumptions)
        && stringArrayValid(section.gaps)
        && Array.isArray(section.claims)
        && section.claims.length >= (nativeWitness && ['REQUEST_CONTEXT', 'RECORDED_LIMITATIONS'].includes(nativeWitness.sections[sectionIndex]?.role) ? 0 : 1)
        && section.claims.every((claim) => exactKeys(claim, [
          'claimKey', 'statement', 'truthReferences', 'evidence', 'meaningClass', 'proofDependencies',
          'validationStatus', 'proofDisposition', 'whatCanBeSaidNow', 'blockedStrongerClaim', 'evidenceRequiredToSubstantiate',
        ])
          && nonEmptyString(claim.claimKey)
          && nonEmptyString(claim.statement)
          && stringArrayValid(claim.truthReferences, { min: 1 })
          && stringArrayValid(claim.evidence, { min: 1 })
          && OUTCOME_WORKING_DRAFT_MEANING_CLASSES.includes(claim.meaningClass)
          && stringArrayValid(claim.proofDependencies)
          && claim.proofDependencies.every((dependency) => OUTCOME_WORKING_DRAFT_PROOF_DEPENDENCIES.includes(dependency))
          && OUTCOME_WORKING_DRAFT_VALIDATION_STATUSES.includes(claim.validationStatus)
          && OUTCOME_WORKING_DRAFT_PROOF_DISPOSITIONS.includes(claim.proofDisposition)
          && nonEmptyString(claim.whatCanBeSaidNow)
          && nonEmptyString(claim.blockedStrongerClaim)
          && stringArrayValid(claim.evidenceRequiredToSubstantiate, { min: 1 })
          && claim.evidenceRequiredToSubstantiate.length <= 10))
    const decisionsValid = Array.isArray(output.decisionLogic)
      && output.decisionLogic.length >= 1
      && output.decisionLogic.every((decision) => exactKeys(decision, [
        'decisionKey', 'rationale', 'priority', 'priorityBasis', 'closureState', 'actionAuthorization', 'truthReferences',
      ])
        && nonEmptyString(decision.decisionKey)
        && nonEmptyString(decision.rationale)
        && nonEmptyString(decision.priority)
        && OUTCOME_WORKING_DRAFT_PRIORITY_BASES.includes(decision.priorityBasis)
        && decision.closureState === 'INCOMPLETE'
        && decision.actionAuthorization === 'NONE'
        && stringArrayValid(decision.truthReferences, { min: 1 }))
    const provenanceValid = exactKeys(output.compositionProvenance, [
      'frameworkGuidanceStageExecutionId', 'frameworkGuidanceOutputFingerprint', 'planFingerprint',
    ])
      && output.compositionProvenance.frameworkGuidanceStageExecutionId === input.sourceStage?.stageExecutionId
      && output.compositionProvenance.frameworkGuidanceOutputFingerprint === input.sourceStage?.outputFingerprint
      && output.compositionProvenance.planFingerprint === input.plan?.planFingerprint
    const revisionsValid = Array.isArray(output.revisionHistory)
      && output.revisionHistory.length === output.draftVersion
      && output.revisionHistory.every((revision, index) => exactKeys(revision, [
        'version', 'summary', 'sourceStageExecutionId', 'sourceOutputFingerprint',
      ])
        && revision.version === index + 1
        && nonEmptyString(revision.summary)
        && revision.sourceStageExecutionId === input.sourceStage?.stageExecutionId
        && revision.sourceOutputFingerprint === input.sourceStage?.outputFingerprint)
    return output.outputType === OUTCOME_QUALITY_STAGE_OUTPUT_TYPES.WORKING_DRAFT
      && output.schemaVersion === OUTCOME_WORKING_DRAFT_SCHEMA_VERSION
      && Number.isInteger(output.draftVersion)
      && output.draftVersion >= 1
      && sectionsValid
      && decisionsValid
      && provenanceValid
      && revisionsValid
      && stringArrayValid(output.assumptions)
      && !Object.prototype.hasOwnProperty.call(output, 'approvedMeaning')
      && !containsOutcomeWorkingDraftProhibitedStageClaim(output)
      && exactKeys(output, [
        'outputType', 'schemaVersion', 'draftVersion', 'title', 'sections', 'decisionLogic',
        'compositionProvenance', 'revisionHistory', 'assumptions', 'visibleGaps',
        ...(Object.hasOwn(output, 'compositionVersion') ? ['compositionVersion'] : []),
        ...(Object.hasOwn(output, 'compositionRevision') ? ['compositionRevision'] : []),
      ])
      && (!Object.hasOwn(output, 'compositionVersion') || (WORKING_DRAFT_COMPOSITION_VERSIONS.includes(output.compositionVersion)
        && input.evidenceToMeaning?.contractVersion === 'evidence-to-draft-provider.v2'))
      && (!Object.hasOwn(output, 'compositionRevision') || (WORKING_DRAFT_COMPOSITION_VERSIONS.includes(output.compositionVersion)
        && exactKeys(output.compositionRevision, ['draftStageExecutionId', 'draftOutputFingerprint', 'arlStageExecutionId', 'arlAttemptFingerprint'])
        && ['draftStageExecutionId', 'arlStageExecutionId'].every(key => /^outcome_quality_stage_[a-f0-9-]{36}$/.test(output.compositionRevision[key]))
        && ['draftOutputFingerprint', 'arlAttemptFingerprint'].every(key => sha256Pattern.test(output.compositionRevision[key]))))
  }
  if (stageKey === OUTCOME_QUALITY_STAGES.OUTCOME_NARRATIVE_PLAN) {
    return output.outputType === OUTCOME_QUALITY_STAGE_OUTPUT_TYPES.OUTCOME_NARRATIVE_PLAN
      && output.schemaVersion === OUTCOME_NARRATIVE_PLAN_SCHEMA_VERSION
      && output.arlStageExecutionId === input.sourceStage?.stageExecutionId
      && /^[a-f0-9]{64}$/.test(output.approvedMeaningFingerprint || '')
      && Array.isArray(output.sections)
      && output.sections.length >= 1
      && output.sections.every((section, index) => exactKeys(section, [
        'order', 'sectionKey', 'heading', 'purpose', 'keyMessages', 'truthReferences', 'qualification', 'diagramIntent',
      ]) && section.order === index + 1 && nonEmptyString(section.sectionKey)
        && nonEmptyString(section.heading) && nonEmptyString(section.purpose)
        && stringArrayValid(section.keyMessages, { min: 1 }) && stringArrayValid(section.truthReferences, { min: nativeContext(index) ? 0 : 1 }))
      && stringArrayValid(output.truthReferences, { min: 1 })
      && stringArrayValid(output.contributingActivationIds, { min: 1 })
      && exactKeys(output, [
        'outputType', 'schemaVersion', 'arlStageExecutionId', 'approvedMeaningFingerprint',
        'sections', 'truthReferences', 'contributingActivationIds', 'visibleGaps',
      ])
  }
  if (stageKey === OUTCOME_QUALITY_STAGES.OUTPUT_SHAPING) {
    const baseKeys = [
      'outputType', 'schemaVersion', 'narrativePlanStageExecutionId', 'narrativePlanOutputFingerprint',
      'candidateType', 'title', 'sections', 'truthReferences', 'contributingActivationIds', 'visibleGaps',
    ]
    const revisionKeys = [
      ...baseKeys,
      'candidateVersion', 'revisionScope', 'revisionOfStageExecutionId', 'revisionOfOutputFingerprint',
      'remediationSourceStageExecutionId', 'remediationSourceAttemptFingerprint',
      'remediationFailureCode', 'rlFindingFingerprint',
    ]
    let commercial = false
    const governedStyle = [OUTCOME_COMMERCIAL_GOVERNED_EXPRESSION_PROFILE_VERSION, OUTCOME_COMMERCIAL_DECISION_LED_EXPRESSION_PROFILE_VERSION].includes(output.expressionProfileVersion)
    if (exactKeys(output, [...revisionKeys, 'expressionProfileVersion', 'outputContract', 'diagramApplicability', ...(governedStyle ? ['styleValidationReceipt'] : [])])
      && [OUTCOME_COMMERCIAL_EXPRESSION_PROFILE_VERSION, OUTCOME_COMMERCIAL_READABLE_EXPRESSION_PROFILE_VERSION, OUTCOME_COMMERCIAL_GOVERNED_EXPRESSION_PROFILE_VERSION, OUTCOME_COMMERCIAL_DECISION_LED_EXPRESSION_PROFILE_VERSION].includes(output.expressionProfileVersion)) {
      try {
        assertCommercialOutputContract(output.outputContract)
        commercial = JSON.stringify(output.sections.map((section) => section.sectionKey)) === JSON.stringify(output.outputContract.sections)
          && output.diagramApplicability === getCommercialDiagramApplicability(output.sections)
        if (governedStyle) {
          const receipt = output.styleValidationReceipt
          const descriptorKeys = ['packType', 'packId', 'packKey', 'versionId', 'semanticVersion', 'contentHash']
          const constraints = receipt?.constraints
          commercial = commercial && exactKeys(receipt, ['policyVersion', 'status', 'outputType', 'schema', 'style', 'outputAssetId',
            'constraints', 'constraintsHash', 'audienceKeys', 'renderer', 'contentValidated', 'rlApproved',
            'contractVersion', 'selectedPacks', 'paperFingerprint', 'validation'])
            && receipt.policyVersion === 'style-overlay.default-compatible.v1'
            && receipt.contractVersion === 'commercial-style-validation.v1'
            && receipt.status === 'ELIGIBLE_PENDING_CONTENT_AND_RL_VALIDATION'
            && receipt.contentValidated === false && receipt.rlApproved === false
            && /^[A-Z][A-Z0-9-]+$/.test(receipt.outputAssetId)
            && hash(receipt.selectedPacks) === hash(output.outputContract.packs)
            && ['outputType', 'schema', 'style'].every((key, index) => exactKeys(receipt[key], descriptorKeys)
              && hash(receipt[key]) === hash(output.outputContract.packs[index]))
            && exactKeys(constraints, ['contractVersion', 'incompatibleOutputTypes', 'incompatibleAudienceKeys', 'requiredRendererCapabilities'])
            && constraints.contractVersion === 'style-overlay.constraints.v1'
            && ['incompatibleOutputTypes', 'incompatibleAudienceKeys', 'requiredRendererCapabilities'].every(key => stringArrayValid(constraints[key]))
            && sha256Pattern.test(receipt.constraintsHash || '')
            && sha256Pattern.test(receipt.paperFingerprint || '')
            && receipt.paperFingerprint === createHash('sha256').update(JSON.stringify({ title: output.title, sections: output.sections })).digest('hex')
            && stringArrayValid(receipt.audienceKeys)
            && exactKeys(receipt.renderer, ['format', 'adapterKey', 'templateKey', 'supportedComponents'])
            && receipt.renderer.format === 'MARKDOWN'
            && receipt.renderer.adapterKey === 'outcome-studio-governed-markdown-adapter'
            && receipt.renderer.templateKey === 'outcome-studio-markdown.v1'
            && stringArrayValid(receipt.renderer.supportedComponents, { min: 1 })
            && exactKeys(receipt.validation, ['sectionOrder', 'meaningAttributionAndQualifications', 'audience', 'renderer', 'accessibilityAndVisualQuality'])
            && receipt.validation.sectionOrder === 'PRESERVED'
            && receipt.validation.meaningAttributionAndQualifications === 'EXACT_SAVED_NARRATIVE_RECIPE'
            && receipt.validation.audience === 'EXPLICIT_EXCLUSIONS_CHECKED'
            && receipt.validation.renderer === 'REGISTERED_CAPABILITIES_CHECKED'
            && receipt.validation.accessibilityAndVisualQuality === 'REQUIRES_RL'
        }
      } catch { commercial = false }
    }
    const readableRevision = exactKeys(output, [...revisionKeys, 'expressionProfileVersion'])
      && [OUTCOME_READABLE_EXPRESSION_PROFILE_VERSION, OUTCOME_PRESENTATION_EXPRESSION_PROFILE_VERSION, OUTCOME_STRUCTURED_EXPRESSION_PROFILE_VERSION, ...NATIVE_EXPRESSION_PROFILE_VERSIONS].includes(output.expressionProfileVersion)
    const revision = commercial || readableRevision || exactKeys(output, revisionKeys)
    return output.outputType === OUTCOME_QUALITY_STAGE_OUTPUT_TYPES.RENDERED_EXPRESSION
      && output.schemaVersion === OUTCOME_RENDERED_EXPRESSION_SCHEMA_VERSION
      && output.narrativePlanStageExecutionId === input.sourceStage?.stageExecutionId
      && output.narrativePlanOutputFingerprint === input.sourceStage?.outputFingerprint
      && output.candidateType === (commercial ? OUTCOME_COMMERCIAL_CANDIDATE_TYPE : 'EXECUTIVE_BRIEF')
      && nonEmptyString(output.title)
      && Array.isArray(output.sections)
      && output.sections.length >= 1
      && output.sections.every((section, index) => exactKeys(section, [
        'order', 'elementId', 'sectionKey', 'heading', 'body', 'qualification', 'diagram', 'truthReferences',
      ]) && section.order === index + 1 && nonEmptyString(section.elementId)
        && nonEmptyString(section.sectionKey) && nonEmptyString(section.heading)
        && nonEmptyString(section.body) && stringArrayValid(section.truthReferences, { min: nativeContext(index) ? 0 : 1 })
        && exactKeys(section.diagram, ['present', 'description', 'accessibleText'])
        && typeof section.diagram.present === 'boolean')
      && stringArrayValid(output.truthReferences, { min: 1 })
      && stringArrayValid(output.contributingActivationIds, { min: 1 })
      && (exactKeys(output, baseKeys) || revision)
      && (!revision || (Number.isInteger(output.candidateVersion)
        && output.candidateVersion >= 2
        && output.revisionScope === 'EXPRESSION_ONLY'
        && nonEmptyString(output.revisionOfStageExecutionId)
        && sha256Pattern.test(output.revisionOfOutputFingerprint || '')
        && nonEmptyString(output.remediationSourceStageExecutionId)
        && sha256Pattern.test(output.remediationSourceAttemptFingerprint || '')
        && output.remediationFailureCode === 'RENDERED_EXPRESSION_RL_REQUIRED_CHANGE'
        && sha256Pattern.test(output.rlFindingFingerprint || '')))
  }
  if (stageKey === OUTCOME_QUALITY_STAGES.RENDERED_EXPRESSION_RL) {
    return output.outputType === OUTCOME_QUALITY_STAGE_OUTPUT_TYPES.RENDERED_EXPRESSION_RL
      && output.schemaVersion === OUTCOME_RENDERED_EXPRESSION_RL_SCHEMA_VERSION
      && output.candidateStageExecutionId === input.sourceStage?.stageExecutionId
      && output.candidateOutputFingerprint === input.sourceStage?.outputFingerprint
      && output.overallStatus === 'PASS'
      && Array.isArray(output.findings)
      && output.findings.length === rlRequiredDimensions.length
      && sameSet(output.findings.map((finding) => finding.dimension), rlRequiredDimensions)
      && output.findings.every((finding) => exactKeys(finding, ['dimension', 'status', 'finding', 'requiredChange'])
        && finding.status === 'PASS' && nonEmptyString(finding.finding) && finding.requiredChange === false)
      && stringArrayValid(output.truthReferences, { min: 1 })
      && stringArrayValid(output.contributingActivationIds, { min: 1 })
      && exactKeys(output, [
        'outputType', 'schemaVersion', 'candidateStageExecutionId', 'candidateOutputFingerprint',
        'overallStatus', 'findings', 'truthReferences', 'contributingActivationIds', 'visibleGaps',
      ])
  }
  const findingsValid = Array.isArray(output.findings)
    && output.findings.length >= 1
    && output.findings.every((finding) => exactKeys(finding, [
      'findingKey', 'dimension', 'severity', 'finding', 'requiredChange', 'disposition', 'changeApplied',
    ])
      && nonEmptyString(finding.findingKey)
      && arlRequiredDimensions.includes(finding.dimension)
      && nonEmptyString(finding.severity)
      && nonEmptyString(finding.finding)
      && typeof finding.requiredChange === 'boolean'
      && nonEmptyString(finding.disposition)
      && typeof finding.changeApplied === 'boolean'
      && !(finding.severity === 'BLOCKING' && !finding.requiredChange)
      && (!finding.requiredChange || (finding.disposition === 'APPLIED' && finding.changeApplied === true)))
  const approvedDecisionLogicValid = Array.isArray(output.approvedMeaning?.decisionLogic)
    && output.approvedMeaning.decisionLogic.length >= 1
    && output.approvedMeaning.decisionLogic.every((decision) => exactKeys(decision, [
      'decisionKey', 'rationale', 'priority', 'priorityBasis', 'closureState', 'actionAuthorization', 'truthReferences',
    ])
      && nonEmptyString(decision.decisionKey)
      && nonEmptyString(decision.rationale)
      && nonEmptyString(decision.priority)
      && OUTCOME_WORKING_DRAFT_PRIORITY_BASES.includes(decision.priorityBasis)
      && decision.closureState === 'INCOMPLETE'
      && decision.actionAuthorization === 'NONE'
      && stringArrayValid(decision.truthReferences, { min: 1 }))
  const decisionLogicFingerprint = hash(output.approvedMeaning?.decisionLogic)
  const expectedMeaningFingerprint = hash({
    workingDraftStageExecutionId: input.sourceStage?.stageExecutionId,
    workingDraftOutputFingerprint: input.sourceStage?.outputFingerprint,
    decisionLogicFingerprint,
  })
  return output.outputType === OUTCOME_QUALITY_STAGE_OUTPUT_TYPES.ARL_MEANING_REVIEW
    && output.schemaVersion === OUTCOME_ARL_MEANING_REVIEW_SCHEMA_VERSION
    && output.workingDraftStageExecutionId === input.sourceStage?.stageExecutionId
    && output.workingDraftOutputFingerprint === input.sourceStage?.outputFingerprint
    && findingsValid
    && sameSet(output.findings.map((finding) => finding.dimension), arlRequiredDimensions)
    && exactKeys(output.approvedMeaning, [
      'state', 'version', 'workingDraftStageExecutionId', 'workingDraftOutputFingerprint',
      'meaningSummary', 'decisionLogic', 'meaningFingerprint', 'decisionLogicFingerprint',
    ])
    && output.approvedMeaning?.state === 'APPROVED'
    && Number.isInteger(output.approvedMeaning?.version)
    && output.approvedMeaning.version >= 1
    && output.approvedMeaning.workingDraftStageExecutionId === input.sourceStage?.stageExecutionId
    && output.approvedMeaning.workingDraftOutputFingerprint === input.sourceStage?.outputFingerprint
    && nonEmptyString(output.approvedMeaning.meaningSummary)
    && approvedDecisionLogicValid
    && input.sourceStage?.decisionLogicFingerprint === decisionLogicFingerprint
    && output.approvedMeaning.meaningFingerprint === expectedMeaningFingerprint
    && output.approvedMeaning.decisionLogicFingerprint === decisionLogicFingerprint
    && stringArrayValid(output.truthReferences, { min: 1 })
    && stringArrayValid(output.contributingActivationIds, { min: 1 })
    && exactKeys(output, [
      'outputType', 'schemaVersion', 'workingDraftStageExecutionId', 'workingDraftOutputFingerprint',
      'findings', 'approvedMeaning', 'truthReferences', 'contributingActivationIds', 'visibleGaps',
    ])
}

schema.pre('validate', function validateShape(next) {
  if (!this.isNew) return next(immutableError())
  this.stageExecutionId = String(this.stageExecutionId || '').trim()
  this.qualityRunId = String(this.qualityRunId || '').trim()
  this.runtimeInstanceKey = String(this.runtimeInstanceKey || '').trim().toLowerCase()
  this.planId = String(this.planId || '').trim()
  if (this.get('requestId') !== undefined) this.requestId = String(this.get('requestId') || '').trim()
  if (this.get('draftId') !== undefined) this.draftId = String(this.get('draftId') || '').trim()
  if (this.get('draftIterationId') !== undefined) this.draftIterationId = String(this.get('draftIterationId') || '').trim()
  this.planFingerprint = String(this.planFingerprint || '').trim().toLowerCase()
  this.resolutionFingerprint = String(this.resolutionFingerprint || '').trim().toLowerCase()
  this.contextFingerprint = String(this.contextFingerprint || '').trim().toLowerCase()
  this.stageKey = String(this.stageKey || '').trim().toUpperCase()
  this.predecessorStageExecutionId = String(this.predecessorStageExecutionId || '').trim()
  this.predecessorAttemptFingerprint = String(this.predecessorAttemptFingerprint || '').trim().toLowerCase()
  this.status = String(this.status || '').trim().toUpperCase()
  this.inputFingerprint = String(this.inputFingerprint || '').trim().toLowerCase()
  this.outputFingerprint = String(this.outputFingerprint || '').trim().toLowerCase()
  this.attemptFingerprint = String(this.attemptFingerprint || '').trim().toLowerCase()

  if (hasCompletedStageIdentity(this)) {
    if (Object.values(this.$locals.renditionTimeInputs || {}).some(valid => !valid)) return next(shapeError('Rendition stage time input is invalid.'))
    try { assertCompletedReviewStage(this) } catch { return next(shapeError('Master-linked completed review stage is inconsistent.')) }
    return next()
  }
  if (hasRenditionQualityStageIdentity(this)) {
    if (Object.values(this.$locals.renditionTimeInputs || {}).some(valid => !valid)) return next(shapeError('Rendition stage time input is invalid.'))
    try { assertRenditionQualityStage(this) } catch { return next(shapeError('Rendition quality stage governed shape is inconsistent.')) }
    return next()
  }

  const input = plain(this.inputSnapshot)
  const output = plain(this.outputSnapshot)
  const failure = plain(this.failure)
  const receipt = input?.evidenceToMeaning
  if (NATIVE_EXPRESSION_PROFILE_VERSIONS.includes(output?.expressionProfileVersion)
    && (this.stageKey !== 'OUTPUT_SHAPING'
      || receipt?.nativeStageOutput?.contractVersion !== 'native-review-chain-output.v4'
      || receipt.nativeStageOutput.expression?.profileVersion !== output.expressionProfileVersion)) {
    return next(shapeError('Native expression profile requires its exact expression witness.'))
  }
  let authored
  try { authored = isNativeSourceAuthoringProjection({ ...receipt, mode: 'NATIVE_SOURCE_ASSERTIONS' }) }
  catch { return next(shapeError('Native authoring policy is invalid.')) }
  const basisStages = ['ARL_MEANING_REVIEW', 'OUTCOME_NARRATIVE_PLAN', 'OUTPUT_SHAPING', 'RENDERED_EXPRESSION_RL']
  if (Object.hasOwn(receipt || {}, 'nativeWorkingDraftBasis')) {
    if (!authored || !basisStages.includes(this.stageKey)) return next(shapeError('Native Working Draft basis is out of scope.'))
    try {
      const basis = assertNativeWorkingDraftBasis({ projection: { ...receipt, mode: 'NATIVE_SOURCE_ASSERTIONS',
        nativeSourceDescriptor: receipt.nativeWorkingDraftBasis?.witness?.descriptor }, basis: receipt.nativeWorkingDraftBasis })
      if (this.stageKey === 'ARL_MEANING_REVIEW' && (basis.stageExecutionId !== input.sourceStage?.stageExecutionId
        || basis.outputFingerprint !== input.sourceStage?.outputFingerprint)) throw new TypeError()
    } catch { return next(shapeError('Native Working Draft basis is invalid.')) }
  } else if (authored && basisStages.includes(this.stageKey)) return next(shapeError('Native Working Draft basis is required.'))
  if (authored && this.status === 'SUCCEEDED'
    && ((this.stageKey === 'WORKING_DRAFT' && !receipt.nativeSourceOutput)
      || (['OUTCOME_NARRATIVE_PLAN', 'OUTPUT_SHAPING'].includes(this.stageKey) && !receipt.nativeStageOutput))) {
    return next(shapeError('Native authored output witness is required.'))
  }
  if (Object.hasOwn(input?.evidenceToMeaning || {}, 'nativeSourceOutput')
    && (this.stageKey !== 'WORKING_DRAFT' || this.status !== 'SUCCEEDED')) {
    return next(shapeError('Native output witness requires a successful Working Draft.'))
  }
  if (Object.hasOwn(input?.evidenceToMeaning || {}, 'nativeStageOutput')
    && (!['OUTCOME_NARRATIVE_PLAN', 'OUTPUT_SHAPING'].includes(this.stageKey) || this.status !== 'SUCCEEDED')) {
    return next(shapeError('Native stage witness requires successful Narrative or Shaping.'))
  }
  const identity = plain(this.executionIdentity)
  if (identity?.rlTransportReview) {
    try {
      const review = assertRlTransportReviewReceipt(identity.rlTransportReview)
      if (this.stageKey !== 'RENDERED_EXPRESSION_RL'
        || this.attemptNumber !== (review.contractVersion === 'rl-reasoning-review.v1' ? 27 : review.contractVersion === 'rl-rendering-cue-review.v1' ? 26 : review.contractVersion === 'rl-schema-title-review.v1' ? 23 : review.contractVersion === 'rl-requirement-applicability-review.v1' ? 16 : review.contractVersion === 'rl-approved-meaning-review.v1' ? 13 : review.contractVersion === 'rl-rendered-outline-review.v1' ? 11 : review.contractVersion === 'rl-plain-rendered-review.v1' ? 10 : review.contractVersion === 'rl-render-audit-review.v1' ? 6
          : review.contractVersion === 'rl-selected-output-contract-review.v1' ? 5 : 2)
        || this.predecessorStageExecutionId !== review.failedStageExecutionId
        || this.predecessorAttemptFingerprint !== review.failedAttemptFingerprint
        || input.sourceStage?.outputFingerprint !== review.sourceOutputFingerprint) throw new TypeError()
    } catch { return next(shapeError('RL transport review identity is invalid.')) }
  }
  if (identity?.reviewedPreviewAdoption) {
    try {
      if (!['WORKING_DRAFT', 'ARL_MEANING_REVIEW'].includes(this.stageKey)
        || this.status !== 'SUCCEEDED' || identity.executionMode !== 'REVIEWED_PREVIEW_ADOPTION') throw new TypeError()
      const adoption = assertReviewedPreviewAdoptionReceipt(identity.reviewedPreviewAdoption, receipt.projectionHash)
      const witness = this.stageKey === 'WORKING_DRAFT' ? receipt.nativeSourceOutput : receipt.nativeWorkingDraftBasis?.witness
      if (witness?.contractVersion !== 'native-working-draft-output.v3'
        || hash(witness.adoption) !== hash(adoption)) throw new TypeError()
    } catch { return next(shapeError('Reviewed preview adoption identity is invalid.')) }
  }
  const providerConfigurationVersion = String(identity?.providerConfigurationVersion || '').trim()
  if (this.stageKey === 'WORKING_DRAFT' && output?.compositionVersion && !isWorkingDraftCompositionIdentity({ version: output.compositionVersion, configurationVersion: providerConfigurationVersion })) return next(shapeError('Working Draft composition identity is invalid.'))
  try {
    if (identity.authorisedReview !== undefined) {
      if (this.stageKey !== 'ARL_MEANING_REVIEW' || (this.status === 'SUCCEEDED' && identity.authorisedReview.responseState !== 'FRESH')) throw new TypeError()
      assertAuthorisedArlReceipt(identity.authorisedReview, { terminal: true })
    }
    if (identity.transportReceipt !== undefined) {
      if (this.stageKey !== 'ARL_MEANING_REVIEW' || !providerConfigurationVersion.endsWith('_V7_EXACT_TRANSPORT')) throw new TypeError()
      assertOutcomeArlTransportReceipt(identity.transportReceipt, { succeeded: this.status === 'SUCCEEDED' })
    } else if (this.stageKey === 'ARL_MEANING_REVIEW' && providerConfigurationVersion.endsWith('_V7_EXACT_TRANSPORT')) throw new TypeError()
  } catch { return next(shapeError('ARL transport receipt is invalid.')) }
  const allowedProviderConfigurationVersions = OUTCOME_QUALITY_STAGE_PROVIDER_CONFIG_VERSIONS[this.stageKey] || []
  const providerConfigurationIdentityInvalid = Boolean(identity?.providerKey)
    !== Boolean(providerConfigurationVersion)
    || (providerConfigurationVersion
      && !allowedProviderConfigurationVersions.includes(providerConfigurationVersion)
      && !allowsHistoricalRead(this, providerConfigurationVersion))
  const providerRequired = [
    OUTCOME_QUALITY_STAGES.FRAMEWORK_GUIDANCE,
    OUTCOME_QUALITY_STAGES.WORKING_DRAFT,
    OUTCOME_QUALITY_STAGES.RENDERED_EXPRESSION_RL,
  ].includes(this.stageKey)
  const succeeded = this.status === OUTCOME_QUALITY_STAGE_STATUSES.SUCCEEDED
  const duration = this.completedAt instanceof Date && this.startedAt instanceof Date
    ? this.completedAt.getTime() - this.startedAt.getTime()
    : Number.NaN
  const directReferenceStage = [
    OUTCOME_QUALITY_STAGES.ARL_MEANING_REVIEW,
    OUTCOME_QUALITY_STAGES.OUTCOME_NARRATIVE_PLAN,
    OUTCOME_QUALITY_STAGES.OUTPUT_SHAPING,
    OUTCOME_QUALITY_STAGES.RENDERED_EXPRESSION_RL,
  ].includes(this.stageKey)
  const truthRefs = directReferenceStage
    ? output?.truthReferences || []
    : output?.sections?.flatMap((section) => section.truthReferences || []) || []
  const activationRefs = directReferenceStage
    ? output?.contributingActivationIds || []
    : output?.sections?.flatMap((section) => section.contributingActivationIds || []) || []
  const acceptedSections = input?.lockedTruth?.acceptedSections || []
  const lockedSourceTruth = acceptedSections.map((section) => section.sectionKey)
  const referenceLedger = input?.workingDraftReferenceLedger
  const canonicalKeys = (keys) => Array.isArray(keys) && keys.length > 0
    && keys.every((key) => typeof key === 'string' && stableKeyPattern.test(key))
    && JSON.stringify(keys) === JSON.stringify([...new Set(keys)].sort())
  const ledgerSources = acceptedSections.map((section) => input?.lockedTruth?.acceptedTruthIdentityContractVersion
    === OUTCOME_ACCEPTED_TRUTH_IDENTITY_CONTRACT_VERSION ? section.stateSectionKey : section.sectionKey)
  const ledgerPayload = referenceLedger ? Object.fromEntries(Object.entries(referenceLedger).filter(([key]) => key !== 'fingerprint')) : null
  const retainedOnly = referenceLedger?.retainedOnly
  const adoption = receipt?.nativeSourceOutput?.adoption
  const retainedOnlyValid = Boolean(referenceLedger?.version === 'working-draft-reference-ledger.v2'
    && receipt?.nativeSourceOutput?.contractVersion === 'native-working-draft-output.v3'
    && retainedOnly && exactKeys(retainedOnly, ['claimKey', 'decisionKey', 'reviewExecutionId', 'reviewedCandidateSha256'])
    && retainedOnly.claimKey === adoption?.omittedClaimKey && retainedOnly.decisionKey === adoption?.omittedDecisionKey
    && retainedOnly.reviewExecutionId === adoption?.reviewExecutionId
    && retainedOnly.reviewedCandidateSha256 === adoption?.reviewedCandidateSha256)
  const referenceLedgerInvalid = referenceLedger !== undefined && (
    !referenceLedger || this.stageKey !== OUTCOME_QUALITY_STAGES.WORKING_DRAFT
    || input?.evidenceToMeaning?.contractVersion !== 'evidence-to-draft-provider.v2'
    || (!retainedOnlyValid && referenceLedger.version !== 'working-draft-reference-ledger.v1')
    || (referenceLedger.version === 'working-draft-reference-ledger.v1' && retainedOnly !== undefined)
    || ['contractId', 'contractHash', 'projectionHash'].some((key) => referenceLedger[key] !== input.evidenceToMeaning[key])
    || referenceLedger.fingerprint !== hash(ledgerPayload)
    || Buffer.byteLength(JSON.stringify(referenceLedger)) > 120000
    || !canonicalKeys(referenceLedger.targetSectionKeys)
    || !Array.isArray(referenceLedger.claims) || referenceLedger.claims.length < 1
    || !canonicalKeys(referenceLedger.claims.map((claim) => claim.claimKey))
    || referenceLedger.claims.some((claim) => !canonicalKeys(claim.sourceSectionKeys)
      || !canonicalKeys(claim.targetSectionKeys)
      || claim.sourceSectionKeys.some((key) => !ledgerSources.includes(key)))
    || !sameSet(referenceLedger.targetSectionKeys, referenceLedger.claims.flatMap((claim) => claim.targetSectionKeys))
    || (succeeded && (output?.sections?.some((section) => section.claims?.some((claim) => {
      const admitted = referenceLedger.claims.find((row) => row.claimKey === claim.claimKey)
      return !admitted || !admitted.targetSectionKeys.includes(section.sectionKey)
        || new Set(claim.truthReferences || []).size !== claim.truthReferences?.length
        || !sameSet(claim.truthReferences, admitted.targetSectionKeys)
    })) || referenceLedger.claims.some((claim) => !(retainedOnlyValid && claim.claimKey === retainedOnly.claimKey)
      && claim.targetSectionKeys.some((key) =>
      output?.sections?.filter((section) => section.sectionKey === key)
        .flatMap((section) => section.claims || []).filter((row) => row.claimKey === claim.claimKey).length !== 1))))
  )
  const expectedTruth = referenceLedger && !referenceLedgerInvalid ? referenceLedger.targetSectionKeys : lockedSourceTruth
  const acceptedTruthMarkerPresent = Boolean(input?.lockedTruth)
    && Object.prototype.hasOwnProperty.call(input.lockedTruth, 'acceptedTruthIdentityContractVersion')
  const markedAcceptedTruth = input?.lockedTruth?.acceptedTruthIdentityContractVersion
    === OUTCOME_ACCEPTED_TRUTH_IDENTITY_CONTRACT_VERSION
  const acceptedTruthIdentityInvalid = acceptedTruthMarkerPresent && !markedAcceptedTruth
    || (markedAcceptedTruth && (
      new Set(acceptedSections.map((section) => section.stateSectionKey)).size !== acceptedSections.length
      || acceptedSections.some((section) => {
        const match = String(section.runtimePath || '').match(sectionRootPattern)
        return !section.stateSectionKey || !match || match[1] !== section.stateSectionKey
      })
    ))
    || (!acceptedTruthMarkerPresent && acceptedSections.some((section) => {
      const match = String(section.runtimePath || '').match(legacySectionPathPattern)
      return Object.prototype.hasOwnProperty.call(section, 'stateSectionKey')
        || !match
        || match[1] !== section.sectionKey
    }))
  const expectedActivations = input?.stage?.assignedPacks?.map((pack) => pack.activationId) || []
  const outputSections = output?.sections || []
  const expectedStageOrder = stageOrders[this.stageKey]
  const sourceStage = input?.sourceStage
  const sourceExpected = expectedStageOrder > 1
  const sourceInvalid = sourceExpected
    ? (!sourceStage
      || sourceStage.stageOrder !== expectedStageOrder - 1
      || sourceStage.stageKey !== OUTCOME_QUALITY_STAGE_SEQUENCE[expectedStageOrder - 2]
      || sourceStage.outputType !== ({
        2: OUTCOME_QUALITY_STAGE_OUTPUT_TYPES.FRAMEWORK_GUIDANCE_ANALYSIS,
        3: OUTCOME_QUALITY_STAGE_OUTPUT_TYPES.WORKING_DRAFT,
        4: OUTCOME_QUALITY_STAGE_OUTPUT_TYPES.ARL_MEANING_REVIEW,
        5: OUTCOME_QUALITY_STAGE_OUTPUT_TYPES.OUTCOME_NARRATIVE_PLAN,
        6: OUTCOME_QUALITY_STAGE_OUTPUT_TYPES.RENDERED_EXPRESSION,
      })[expectedStageOrder]
      || sourceStage.schemaVersion !== ({
        2: OUTCOME_FRAMEWORK_GUIDANCE_SCHEMA_VERSION,
        3: OUTCOME_WORKING_DRAFT_SCHEMA_VERSION,
        4: OUTCOME_ARL_MEANING_REVIEW_SCHEMA_VERSION,
        5: OUTCOME_NARRATIVE_PLAN_SCHEMA_VERSION,
        6: OUTCOME_RENDERED_EXPRESSION_SCHEMA_VERSION,
      })[expectedStageOrder]
      || (expectedStageOrder === 3
        ? !sha256Pattern.test(sourceStage.decisionLogicFingerprint || '')
        : Boolean(sourceStage.decisionLogicFingerprint))
      || !sourceStage.stageExecutionId
      || !sha256Pattern.test(sourceStage.attemptFingerprint || '')
      || !sha256Pattern.test(sourceStage.outputFingerprint || ''))
    : Boolean(sourceStage)
  const firstAttemptPredecessorInvalid = this.attemptNumber === 1
    && (expectedStageOrder === 1
      ? Boolean(this.predecessorStageExecutionId || this.predecessorAttemptFingerprint)
      : (this.predecessorStageExecutionId !== sourceStage?.stageExecutionId
        || this.predecessorAttemptFingerprint !== sourceStage?.attemptFingerprint))
  const stageReferencesInvalid = [
    OUTCOME_QUALITY_STAGES.ARL_MEANING_REVIEW,
    OUTCOME_QUALITY_STAGES.OUTPUT_SHAPING,
    OUTCOME_QUALITY_STAGES.RENDERED_EXPRESSION_RL,
  ].includes(this.stageKey)
    ? (!sameSet(truthRefs, expectedTruth) || !sameSet(activationRefs, expectedActivations))
    : this.stageKey === OUTCOME_QUALITY_STAGES.OUTCOME_NARRATIVE_PLAN
      ? (!sameSet(truthRefs, expectedTruth) || activationRefs.length < 1)
    : this.stageKey === OUTCOME_QUALITY_STAGES.FRAMEWORK_GUIDANCE
      ? (!sameSet(truthRefs, expectedTruth) || !sameSet(activationRefs, expectedActivations))
      : (!sameSet(truthRefs, expectedTruth) || activationRefs.length < 1)
  const expectedQualityRunId = `quality_run_${hash({
    tenantId: this.tenantId,
    customerId: this.customerId,
    runtimeInstanceId: this.runtimeInstanceId,
    planId: this.planId,
    planVersion: this.planVersion,
    planFingerprint: this.planFingerprint,
  }).slice(0, 40)}`
  const requestFields = [this.get('requestId'), this.get('draftId'), this.get('draftIterationId')]
  const requestBound = requestFields.some(Boolean) || Boolean(input?.requestBindingFingerprint)
  const requestBinding = requestBound ? {
    requestId: this.get('requestId'),
    draftId: this.get('draftId'),
    draftIterationId: this.get('draftIterationId'),
  } : null
  const requestBindingInvalid = requestBound && (
    requestFields.some((value) => !value)
    || input?.requestBindingFingerprint !== hash(requestBinding)
  )
  const invalid = !input
    || referenceLedgerInvalid
    || !identity
    || providerConfigurationIdentityInvalid
    || input.plan?.recordId !== String(this.knowledgeCompositionPlanRecordId || '')
    || input.plan?.planId !== this.planId
    || input.plan?.planVersion !== this.planVersion
    || input.plan?.planFingerprint !== this.planFingerprint
    || input.plan?.resolutionFingerprint !== this.resolutionFingerprint
    || input.plan?.contextFingerprint !== this.contextFingerprint
    || input.stage?.stageKey !== this.stageKey
    || input.stage?.stageOrder !== this.stageOrder
    || this.stageOrder !== expectedStageOrder
    || input.stage?.assignedActivationCount !== this.assignedActivationCount
    || input.stage?.assignedPacks?.length !== this.assignedActivationCount
    || input.lockedTruth?.acceptedSectionCount !== input.lockedTruth?.acceptedSections?.length
    || acceptedTruthIdentityInvalid
    || new Set(expectedTruth).size !== expectedTruth.length
    || new Set(expectedActivations).size !== expectedActivations.length
    || !input.consumerIntent
    || input.consumerIntentFingerprint !== hash(input.consumerIntent)
    || this.inputFingerprint !== hash(input)
    || this.qualityRunId !== expectedQualityRunId
    || requestBindingInvalid
    || sourceInvalid
    || !Number.isFinite(duration)
    || duration < 0
    || duration > 86_400_000
    || duration !== this.durationMs
    || firstAttemptPredecessorInvalid
    || (this.attemptNumber > 1 && (!this.predecessorStageExecutionId || !sha256Pattern.test(this.predecessorAttemptFingerprint)))
    || (succeeded && (!output || failure || !sha256Pattern.test(this.outputFingerprint)))
    || (!succeeded && (output || !failure || this.outputFingerprint))
    || (succeeded && this.outputFingerprint !== hash(output))
    || (succeeded && !outputShapeValid({ stageKey: this.stageKey, output, input }))
    || (succeeded && [
      OUTCOME_QUALITY_STAGES.FRAMEWORK_GUIDANCE,
      OUTCOME_QUALITY_STAGES.WORKING_DRAFT,
    ].includes(this.stageKey)
      && (new Set(outputSections.map((section) => section.sectionKey)).size !== outputSections.length
      || outputSections.some((section, index) => section.order !== index + 1
        || new Set(section.truthReferences).size !== section.truthReferences.length
        || new Set(section.contributingActivationIds).size !== section.contributingActivationIds.length
        || section.truthReferences.some((reference) => !expectedTruth.includes(reference))
        || (this.stageKey === OUTCOME_QUALITY_STAGES.FRAMEWORK_GUIDANCE
          && section.contributingActivationIds.some((activationId) => !expectedActivations.includes(activationId))))))
    || (succeeded && stageReferencesInvalid)
    || (succeeded && (new Set(truthRefs).size !== this.truthReferenceCount || new Set(activationRefs).size !== this.contributingActivationCount))
    || (!succeeded && (this.truthReferenceCount !== 0 || this.contributingActivationCount !== 0))
    || (succeeded && providerRequired && (!identity.providerKey
      || !providerConfigurationVersion
      || !identity.model
      || !identity.grrExecutionId
      || !identity.grrRuntimeArtifactId))
    || (succeeded && this.stageKey === OUTCOME_QUALITY_STAGES.FRAMEWORK_GUIDANCE
      && Boolean(findOutcomeFrameworkGuidanceStageClaim(output)))
  if (invalid) return next(shapeError('Outcome quality stage governed shape is inconsistent.'))

  const expectedAttemptFingerprint = hash({
    ...(requestBound ? { requestBinding } : {}),
    qualityRunId: this.qualityRunId,
    planId: this.planId,
    planVersion: this.planVersion,
    planFingerprint: this.planFingerprint,
    stageKey: this.stageKey,
    stageOrder: this.stageOrder,
    attemptNumber: this.attemptNumber,
    predecessorStageExecutionId: this.predecessorStageExecutionId,
    predecessorAttemptFingerprint: this.predecessorAttemptFingerprint,
    status: this.status,
    inputFingerprint: this.inputFingerprint,
    outputFingerprint: this.outputFingerprint,
    output: succeeded ? output : undefined,
    failure: succeeded ? undefined : failure,
    executionIdentity: identity,
  })
  if (expectedAttemptFingerprint !== this.attemptFingerprint) {
    return next(shapeError('Outcome quality stage attempt fingerprint is inconsistent.'))
  }
  next()
})

schema.pre('save', function rejectExistingSave(next) {
  if (!this.isNew || historicalReadDocuments.has(this) || historicalProviderWrite(this)) return next(immutableError())
  if (hasCompletedStageIdentity(this)) {
    if (Object.values(this.$locals.renditionTimeInputs || {}).some(valid => !valid)) return next(immutableError())
    try { assertCompletedReviewStage(this) } catch (error) { return next(error) }
  }
  next()
})

for (const operation of [
  'updateOne',
  'updateMany',
  'findOneAndUpdate',
  'replaceOne',
  'findOneAndReplace',
  'deleteOne',
  'deleteMany',
  'findOneAndDelete',
  'findOneAndRemove',
]) {
  schema.pre(operation, function rejectMutation(next) { next(immutableError()) })
}

schema.pre('deleteOne', { document: true, query: false }, function rejectDocumentDelete(next) {
  next(immutableError())
})

schema.pre('insertMany', async function validateRenditionInsertMany(next, records) {
  try {
    for (let index = 0; index < records.length; index++) {
      if (hasCompletedStageIdentity(records[index])) throw immutableError()
      if (historicalProviderWrite(records[index])) throw immutableError()
      if (!hasRenditionQualityStageIdentity(records[index])) continue
      const document = new this(records[index])
      await document.validate()
      // lean insertMany skips Mongoose casting. Use the validated typed shape
      // even on that path, rather than persisting unchecked string identifiers.
      records[index] = document.toObject({ depopulate: true })
    }
    next()
  } catch (error) { next(error) }
})

const carriesReservedStageValue = value => {
  if (carriesCompletedReviewValue(value)) return true
  if (typeof value === 'string') return value.trim() === OUTCOME_RENDITION_QUALITY_STAGE_VERSION
    || value.trim().toUpperCase() === OUTCOME_RENDITION_QUALITY_STAGE_KEY
  if (!value || typeof value !== 'object') return false
  return Object.entries(value).some(([field, child]) => field.split('.').includes('renditionInputSnapshot')
    || carriesReservedStageValue(child))
}
schema.pre('bulkWrite', function protectRenditionBulk(next, operations) {
  try {
    for (const operation of operations) {
      if (operation.insertOne) {
        if (hasCompletedStageIdentity(operation.insertOne.document) || hasRenditionQualityStageIdentity(operation.insertOne.document)
          || historicalProviderWrite(operation.insertOne.document)) throw immutableError()
        continue
      }
      const name = Object.keys(operation)[0], entry = operation[name]
      if (!['updateOne', 'updateMany', 'replaceOne', 'deleteOne', 'deleteMany'].includes(name) || !entry) throw immutableError()
      const update = entry.update || entry.replacement
      if (Array.isArray(update) || carriesReservedStageValue(update) || historicalProviderWrite(update)
        || (entry.upsert && historicalProviderWrite(entry.filter))
        || (entry.upsert && carriesReservedStageValue(entry.filter))) throw immutableError()
      if (update?.$rename && Object.entries(update.$rename).some(([from, to]) => [from, to]
        .some(field => ['contractVersion', 'stageKey', 'renditionInputSnapshot'].includes(String(field).split('.')[0])))) throw immutableError()
      entry.filter = { $and: [entry.filter || {}, { $nor: [...reservedRenditionStageFilter().$or, ...completedStageFilter.$or] }] }
    }
    next()
  } catch (error) { next(error) }
})

const OutcomeQualityStageExecution = mongoose.model('OutcomeQualityStageExecution', schema)

// Read validation is deliberately unavailable through document flags/options.
// The internal document never escapes, and its allowance ends before return.
export const validateHistoricalArlMeaningStageForRead = async raw => {
  if (!raw || Object.getPrototypeOf(raw) !== Object.prototype
    || raw.stageKey !== OUTCOME_QUALITY_STAGES.ARL_MEANING_REVIEW
    || raw.status !== OUTCOME_QUALITY_STAGE_STATUSES.SUCCEEDED
    || raw.executionIdentity?.providerConfigurationVersion !== historicalArlProviderVersion
    || raw.executionIdentity.providerKey !== 'openai' || raw.executionIdentity.executionMode !== 'LIVE_TEST'
    || !raw.executionIdentity.grrExecutionId || !raw.executionIdentity.grrRuntimeArtifactId) {
    throw Object.assign(new Error('Historical meaning-stage read validation is unavailable.'), {
      code: 'HISTORICAL_ARL_READ_BLOCKED', status: 409,
    })
  }
  const bytes = mongoose.mongo.BSON.serialize(raw)
  const document = new OutcomeQualityStageExecution(mongoose.mongo.BSON.deserialize(bytes))
  historicalReadDocuments.add(document)
  try {
    await document.validate()
    return Object.freeze({ contractVersion: 'historical-arl-read.v1', status: 'VALIDATED_FOR_READ_ONLY',
      stageExecutionId: document.stageExecutionId, inputFingerprint: document.inputFingerprint,
      outputFingerprint: document.outputFingerprint, attemptFingerprint: document.attemptFingerprint,
      recordFingerprint: createHash('sha256').update(bytes).digest('hex'),
      providerConfigurationVersion: historicalArlProviderVersion,
      provesProvenance: false, authorisesCreation: false, authorisesAdmission: false, authorisesApproval: false })
  } finally { historicalReadDocuments.delete(document) }
}

export default OutcomeQualityStageExecution
