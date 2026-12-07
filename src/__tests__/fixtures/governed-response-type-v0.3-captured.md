---
knowledgeAssetId: OT-021
capabilityKey: governed-response
name: Governed Response
version: "0.3"
status: DRAFT
familyId: KPF-001
family: Output Types
packType: OUTPUT_TYPE_DEFINITION
purposeCategory: OUTPUT
knowledgeLayer: OUTPUT_TYPE
executionMode: PROVIDER_CONTEXT
boundary: OUTPUT_TYPE_SEMANTIC_INTENT
visibility: PLATFORM
owner: StorylineOS
classification: Internal Controlled
targetVersion: Shared
workspaceModule: Knowledge Library
workspaceCompatibility:
  - OUTCOME
runtimeConsumers:
  - Outcome Studio
runtimeRole: OUTPUT_INTENT
relationshipContractVersion: SS002_RELATIONSHIP_V1
relationships:
  - relationshipType: REQUIRES_COMPATIBLE_PACK
    targetPackType: OUTPUT_SCHEMA
    requiredAt: RUNTIME
    cardinality: ONE_OR_MORE
  - relationshipType: COMPOSES_WITH
    targetPackType: AUDIENCE
    requiredAt: RUNTIME
    cardinality: ZERO_OR_MORE
  - relationshipType: COMPOSES_WITH
    targetPackType: STYLE
    requiredAt: RUNTIME
    cardinality: ZERO_OR_MORE
  - relationshipType: COMPOSES_WITH
    targetPackType: LANGUAGE
    requiredAt: RUNTIME
    cardinality: ZERO_OR_MORE
  - relationshipType: COMPOSES_WITH
    targetPackType: BRAND
    requiredAt: RUNTIME
    cardinality: ZERO_OR_MORE
  - relationshipType: COMPOSES_WITH
    targetPackType: CHANNEL
    requiredAt: RUNTIME
    cardinality: ZERO_OR_MORE
dependencyReferences:
  - relationshipType: REQUIRES_COMPATIBLE_PACK
    targetPackType: OUTPUT_SCHEMA
    requiredAt: RUNTIME
    cardinality: ONE_OR_MORE
  - relationshipType: COMPATIBLE_WITH
    targetKnowledgeAssetId: CHN-001
    requiredAt: NONE
    cardinality: ZERO_OR_MORE
sourceFormat: MARKDOWN
sourceReferences:
  - KPS-001
  - OST-001
  - KPF-001
lineage: governed_successor_to_legacy_placeholder
legacySourceFileId: 1AqzU-PCtdH_QftoyzPNSF_6rDmmC-Xom
clickupReference: https://app.clickup.com/t/86cbgz8th
importDescription: Governed Response defines a governed output intent for clear, evidence-bounded responses. It guides Outcome Studio to answer within scope, distinguish fact from interpretation, preserve uncertainty and identify authorised decisions or next steps while resolving schema and composition requirements at runtime.
created: "2026-09-11"
updated: "2026-10-10"
verified: "2026-09-11"
tags:
  - output-type
  - governed-response
  - evidence-bounded
---

# Governed Response

## Purpose

Governed Response defines the governed output intent for a clear, evidence-bounded response to a customer, stakeholder or operational request where the response must remain traceable to authorised context and explicit decision boundaries.

## Description

This Output Type governs the semantic purpose and quality obligations of a Governed Response. It does not prescribe a fixed schema, audience, brand voice, style, language, visual treatment or delivery channel; those responsibilities resolve through compatible governed packs and runtime context.

## Scope

In scope are responses to requests for clarification, status, decisions, findings, options, actions or next steps when the response is generated from governed workspace evidence. The output may include a concise answer, supporting rationale, evidence references, assumptions, limitations, decisions required and authorised follow-up actions.

Out of scope are invented facts, unsupported commitments, unapproved policy interpretations, legal or regulatory advice, hidden instructions, fabricated certainty, changes to source truth and actions that exceed the authority of the requesting workflow.

## Runtime Behaviour

LinkedIn compatibility: OT-021 may compose with CHN-001
(`linkedin-post-channel`) only when explicitly requested. The rendition must
preserve the response purpose, evidence-supported conclusions, material
uncertainty, authority boundaries and required next actions. If the channel
constraints cannot preserve these obligations, block the rendition rather than
truncate or omit them. This compatibility does not authorise publication.

Outcome Studio selects this Output Type when the requested artefact is a Governed Response and OT-021 is active. Runtime generation requires resolution of one or more compatible active Output Schemas. Audience, Style, Language and, where required, Brand, Channel or Visual System packs are composed through structured runtime relationships.

This pack may be governed and activated independently. Compatible packs resolve through relationship metadata and runtime context; prose does not create executable activation dependencies. If no compatible active schema resolves, generation is blocked with the precise runtime relationship explanation.

## Semantic Obligations

- Answer the stated request directly and within the resolved scope.
- Ground claims in available governed evidence and identify material uncertainty.
- Distinguish facts, interpretations, assumptions, decisions and recommendations.
- Preserve source qualifications and avoid silent reclassification of truth.
- Make ownership, authority, dependencies and next steps explicit where relevant.
- Use language appropriate to the resolved audience and communication context.
- Avoid inventing actions, permissions, commitments or outcomes.

## Success Conditions

A Governed Response is successful when it is direct, traceable, appropriately qualified, useful to its intended audience, aligned with the resolved composition packs and clear about what is known, what is decided and what requires further action.

## Governance and Validation

The pack remains Draft until its own governance checks, metadata completeness and owner certification are complete. Activation does not require a particular schema identifier. At runtime, generation fails closed when a compatible active schema or another explicitly required composition pack cannot be resolved.

## Source Lineage

This governed successor replaces the ungoverned `Governed_Response.md` placeholder, which is retained as recoverable legacy evidence in the Knowledge Library archive. The KPF-001 family contract, KPS-001 and OST-001 provide the governing structure and runtime semantics.