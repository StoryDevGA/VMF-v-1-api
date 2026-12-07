---
knowledgeAssetId: OSC-023
capabilityKey: governed-response-schema
name: Governed Response Schema
version: "0.2"
status: DRAFT
familyId: KPF-002
family: Output Schemas
packType: OUTPUT_SCHEMA
purposeCategory: OUTPUT
knowledgeLayer: OUTPUT_SCHEMA
executionMode: PROVIDER_CONTEXT
visibility: PLATFORM
owner: StorylineOS
classification: Internal Controlled
targetVersion: Shared
workspaceModule: Knowledge Library
sprintRelease: Unscheduled
workspaceCompatibility:
  - OUTCOME
runtimeConsumers:
  - Outcome Studio
runtimeRole: OUTPUT_SCHEMA
relationshipContractVersion: SS002_RELATIONSHIP_V1
compatibleOutputTypes:
  - OT-021
relationships:
  - relationshipType: COMPATIBLE_WITH
    targetPackType: OUTPUT_TYPE_DEFINITION
    targetPackId: OT-021
    requiredAt: RUNTIME
    cardinality: ONE_OR_MORE
dependencyReferences:
  - relationshipType: COMPATIBLE_WITH
    targetKnowledgeAssetId: OT-021
    requiredAt: NONE
    cardinality: ZERO_OR_MORE
  - relationshipType: COMPATIBLE_WITH
    targetKnowledgeAssetId: CHN-001
    requiredAt: NONE
    cardinality: ZERO_OR_MORE
sourceFormat: MARKDOWN
sourceReferences:
  - KPS-001
  - OST-001
  - KPF-002
repositoryReference: https://drive.google.com/file/d/1TdcMLO5qx4smWPaV-_wkp_Zowr03Vqjt/view
clickupReference: https://app.clickup.com/t/86cbgzphe
importDescription: >-
  Defines the governed response structure for evidence-bounded, transparent
  answers that distinguish known facts, uncertainty, assumptions and required
  next actions while preserving runtime truth and lineage.
created: "2026-09-11"
updated: "2026-10-10"
verified: "2026-09-11"
tags:
  - output-schema
  - governed-response
---

# Governed Response Schema

## Purpose

This schema defines the structure for a governed response generated from
accepted runtime truth. It supports clear, useful answers without allowing the
response to exceed the evidence or authority available to Outcome Studio.

## Scope

The schema owns section structure, ordering, conditional presentation and
validation rules. It does not own the response intent, source facts, audience,
style, language, brand or delivery channel.

## Required Structure

1. Response purpose or question addressed.
2. Direct answer or current conclusion.
3. Supporting evidence and source lineage.
4. Assumptions, limitations and uncertainty.
5. Implications, decisions required or recommended next actions.

## Conditional Logic

Include an explicit limitation or uncertainty section whenever evidence is
partial, conflicting, stale or insufficient. Include decisions required and
next actions when the response requests or implies a decision. Omit sections
that have no governed content rather than manufacturing filler.

## Validation Rules

- Every material factual statement must be traceable to accepted truth.
- Facts, interpretations, recommendations and open questions must remain
  distinguishable.
- Missing evidence must be stated plainly.
- The response must not imply certainty, authority or completion beyond the
  runtime context.
- Required schema sections must be present when their conditional criteria are
  met.

## Runtime Behaviour

LinkedIn compatibility: OSC-023 may compose with CHN-001
(`linkedin-post-channel`) for an explicitly requested LinkedIn rendition of
OT-021. All five existing structural elements and their conditional rules remain
applicable. Channel formatting may change presentation, but must not remove
substantive evidence, lineage, limitations, uncertainty or required next
actions. If these cannot fit the supported rendition, block composition; do not
silently drop content or manufacture filler.

The schema is resolved at runtime as a compatible schema for `OT-021 — Governed
Response`. It may activate independently after its own governance checks. A
missing or incompatible active schema blocks generation at runtime and is not
an activation dependency. Markdown prose is descriptive and never creates
executable dependencies.

## Governance and Constraints

Reject duplicate or ambiguous schema identities, unsupported relationship
classes and outputs that cannot demonstrate evidence lineage. Do not invent
facts, conceal material uncertainty, or use this schema as a substitute for the
Output Type's semantic intent.

## Source Lineage and Acceptance

This schema is a new governed companion to `OT-021 — Governed Response`, created
under the Output Schemas family contract. Acceptance requires complete canonical
metadata, a valid runtime compatibility relationship, evidence-bounded body
rules and successful validation against the family README.