import { createHash } from 'node:crypto'

export const RL_REQUIREMENT_APPLICABILITY_VERSION = 'rl-requirement-applicability.v1'
export const RL_REQUIREMENT_APPLICABILITY_INSTRUCTIONS = Object.freeze([
  "Applicability clarification: businessRequest describes the reviewer response task. Its seven required review dimensions are not seven required sections, visuals or declarations in the customer document. The selected Output Type and Output Schema govern that document; all seven RL dimensions must still be assessed and returned. A mandatory DIAGRAMS review does not itself require a diagram or a statement declaring that no diagrams are used. Assess whether any diagram is used, required by the supplied requirements, or needed to prevent a concrete rendering or understanding defect. Likewise, absence of a Brand or Style pack does not exempt the document from the supplied audience expectations for professional tone, readability and accessibility, but do not invent a pack or unsupported mandatory wording.",
  "For a required change, identify the actual candidate passage or rendered feature, the relevant selected requirement or canonical-method principle, and its concrete expression consequence. A requirement may be an applicable professional, audience, accessibility or readability expectation; it need not be a literal mandatory sentence. Distinguish an evidenced defect from an optional improvement or a hypothetical condition whose applicability has not been established. Still fail any genuine accessibility, navigation, source-association, qualification, professional-expression or other rendering defect. Do not waive a dimension, preassign a result, reinterpret approved meaning or treat upstream approval as an RL pass. Keep the existing strict seven-dimension response schema unchanged."
])
export const RL_REQUIREMENT_APPLICABILITY_TITLE_VERSION = 'rl-requirement-applicability.v2'
const TITLE_SCOPE_INSTRUCTION = 'A single document title is distinct from the required schema sections; its presence alone does not add an extra schema section. Check the actual required section labels, order and visible hierarchy against the selected requirements. A misleading title or genuine heading/section mismatch or ambiguity may still require changes.'
const TITLE_SCOPE_INSTRUCTIONS = Object.freeze([...RL_REQUIREMENT_APPLICABILITY_INSTRUCTIONS, TITLE_SCOPE_INSTRUCTION])
export const RL_REQUIREMENT_APPLICABILITY_RENDERING_CUE_VERSION = 'rl-requirement-applicability.v3'
const RENDERING_CUE_INSTRUCTIONS = Object.freeze([...TITLE_SCOPE_INSTRUCTIONS, "Distinguish an output type's semantic purpose and required structure from a descriptive document title. A title need not repeat the Output Type name unless an applicable supplied requirement requires that wording; assess whether the actual title misrepresents the artefact's intent, evidence status or audience use. Assess quotation boundaries from the complete supplied visible lead-in, semantic blockquote rendering and attribution together. An equivalent clear quotation cue does not require a particular synonym such as 'Quotation:' unless a supplied requirement demands it. Still require changes for any concrete misleading identity, unclear source/generated-text boundary, unreadable density or assistive-technology/navigation defect; identify the affected text or rendered feature and its consequence. These distinctions do not waive any of the seven dimensions or prescribe a verdict."])
export const outcomeRlRequirementApplicabilityInstructionsForVersion = (version = RL_REQUIREMENT_APPLICABILITY_VERSION) => {
  if (version === RL_REQUIREMENT_APPLICABILITY_VERSION) return RL_REQUIREMENT_APPLICABILITY_INSTRUCTIONS
  if (version === RL_REQUIREMENT_APPLICABILITY_TITLE_VERSION) return TITLE_SCOPE_INSTRUCTIONS
  if (version === RL_REQUIREMENT_APPLICABILITY_RENDERING_CUE_VERSION) return RENDERING_CUE_INSTRUCTIONS
  throw new TypeError('Requirement applicability policy version is unsupported.')
}
export const projectOutcomeRlRequirementApplicabilityPolicy = (approvedMeaningBaselineReceiptHash, { version = RL_REQUIREMENT_APPLICABILITY_VERSION } = {}) => {
  if (typeof approvedMeaningBaselineReceiptHash !== 'string' || !/^[a-f0-9]{64}$/.test(approvedMeaningBaselineReceiptHash)) throw new TypeError('Requirement applicability policy needs its complete baseline receipt hash.')
  const instructions = outcomeRlRequirementApplicabilityInstructionsForVersion(version)
  return { contractVersion: version, approvedMeaningBaselineReceiptHash,
    instructionsHash: createHash('sha256').update(instructions.join(' '), 'utf8').digest('hex') }
}
