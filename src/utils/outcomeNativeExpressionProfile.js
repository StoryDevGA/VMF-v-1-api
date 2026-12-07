import { generateChecksum as hash } from '../services/governanceAudit/checksumService.js'

export const NATIVE_EXPRESSION_PROFILE_VERSION = 'native-readable-expression.v1'
export const NATIVE_EXPRESSION_REFINEMENT_PROFILE_VERSION = 'native-readable-expression.v2'
export const NATIVE_EXPRESSION_PRESENTATION_PROFILE_VERSION = 'native-readable-expression.v3'
export const NATIVE_EXPRESSION_SURFACE_PROFILE_VERSION = 'native-readable-expression.v4'
export const NATIVE_EXPRESSION_SCOPED_SURFACE_PROFILE_VERSION = 'native-readable-expression.v5'
export const NATIVE_EXPRESSION_NAVIGATION_PROFILE_VERSION = 'native-readable-expression.v6'
export const NATIVE_EXPRESSION_ACCESSIBLE_PROFILE_VERSION = 'native-readable-expression.v7'
export const NATIVE_EXPRESSION_DOCUMENT_PROFILE_VERSION = 'native-readable-expression.v8'
export const NATIVE_EXPRESSION_SECTION_ALIGNED_PROFILE_VERSION = 'native-readable-expression.v9'
export const NATIVE_EXPRESSION_PORTABLE_PROFILE_VERSION = 'native-readable-expression.v10'
export const NATIVE_EXPRESSION_VISIBLE_QUOTE_PROFILE_VERSION = 'native-readable-expression.v11'
export const NATIVE_EXPRESSION_QUOTE_SPACING_PROFILE_VERSION = 'native-readable-expression.v12'
export const NATIVE_EXPRESSION_ANSWER_SUMMARY_PROFILE_VERSION = 'native-readable-expression.v13'
export const NATIVE_EXPRESSION_LABELLED_QUOTE_PROFILE_VERSION = 'native-readable-expression.v14'
export const NATIVE_EXPRESSION_QUOTE_LEAD_IN_PROFILE_VERSION = 'native-readable-expression.v15'
export const NATIVE_EXPRESSION_CONTEXTUAL_CITATION_PROFILE_VERSION = 'native-readable-expression.v16'
export const NATIVE_EXPRESSION_EVIDENCE_LOCATION_PROFILE_VERSION = 'native-readable-expression.v17'
export const NATIVE_EXPRESSION_PROFILE_VERSIONS = Object.freeze([
  NATIVE_EXPRESSION_PROFILE_VERSION, NATIVE_EXPRESSION_REFINEMENT_PROFILE_VERSION, NATIVE_EXPRESSION_PRESENTATION_PROFILE_VERSION, NATIVE_EXPRESSION_SURFACE_PROFILE_VERSION, NATIVE_EXPRESSION_SCOPED_SURFACE_PROFILE_VERSION, NATIVE_EXPRESSION_NAVIGATION_PROFILE_VERSION, NATIVE_EXPRESSION_ACCESSIBLE_PROFILE_VERSION, NATIVE_EXPRESSION_DOCUMENT_PROFILE_VERSION, NATIVE_EXPRESSION_SECTION_ALIGNED_PROFILE_VERSION, NATIVE_EXPRESSION_PORTABLE_PROFILE_VERSION, NATIVE_EXPRESSION_VISIBLE_QUOTE_PROFILE_VERSION, NATIVE_EXPRESSION_QUOTE_SPACING_PROFILE_VERSION, NATIVE_EXPRESSION_ANSWER_SUMMARY_PROFILE_VERSION, NATIVE_EXPRESSION_LABELLED_QUOTE_PROFILE_VERSION, NATIVE_EXPRESSION_QUOTE_LEAD_IN_PROFILE_VERSION, NATIVE_EXPRESSION_CONTEXTUAL_CITATION_PROFILE_VERSION, NATIVE_EXPRESSION_EVIDENCE_LOCATION_PROFILE_VERSION,
])
const prefixes = [
  'Source-grounded interpretation (not independently verified):\n\n',
  'Evidence limitations (not established business facts):\n\n',
  'Request context (not verified business evidence):\n\n',
]
const exact = (a, b) => hash(a) === hash(b)
const exactKeys = (value, keys) => value && typeof value === 'object' && !Array.isArray(value)
  && Object.keys(value).sort().join(',') === [...keys].sort().join(',')
const fail = () => { throw new TypeError('Native expression transformation is invalid.') }
const bodyOf = section => {
  if (typeof section.body === 'string') return section.body
  if (section.keyMessages?.length === 1 && typeof section.keyMessages[0] === 'string') return section.keyMessages[0]
  return fail()
}
const sourceQuotes = projection => [...new Set((projection.nativeSourceProposal?.assertions || []).map(row => row.exactExcerpt))]
  .filter(value => typeof value === 'string' && value.length)

export const nativeExpressionTitleHost = projection => {
  const hosts = [...new Set((projection.nativeSourceProposal?.assertions || []).map(row => {
    try { return new URL(row.sourceUrl).hostname.replace(/^www\./, '') } catch { return fail() }
  }))]
  if (hosts.length !== 1 || !hosts[0]) return fail()
  return hosts[0]
}

const titleForHost = (host, profileVersion) => profileVersion !== NATIVE_EXPRESSION_PROFILE_VERSION
  ? `${host.toUpperCase()} - source-attributed briefing` : `${host} — source-attributed briefing`

export const buildNativeExpressionTitle = (projection, { profileVersion = NATIVE_EXPRESSION_PROFILE_VERSION } = {}) => {
  if (!NATIVE_EXPRESSION_PROFILE_VERSIONS.includes(profileVersion)) return fail()
  return titleForHost(nativeExpressionTitleHost(projection), profileVersion)
}

export const renderNativeExpressionSection = (planned, projection, { profileVersion = NATIVE_EXPRESSION_PROFILE_VERSION } = {}) => {
  if (!NATIVE_EXPRESSION_PROFILE_VERSIONS.includes(profileVersion)) return fail()
  const refined = profileVersion === NATIVE_EXPRESSION_REFINEMENT_PROFILE_VERSION
  const surface = [NATIVE_EXPRESSION_SURFACE_PROFILE_VERSION, NATIVE_EXPRESSION_SCOPED_SURFACE_PROFILE_VERSION, NATIVE_EXPRESSION_NAVIGATION_PROFILE_VERSION, NATIVE_EXPRESSION_ACCESSIBLE_PROFILE_VERSION, NATIVE_EXPRESSION_DOCUMENT_PROFILE_VERSION, NATIVE_EXPRESSION_SECTION_ALIGNED_PROFILE_VERSION, NATIVE_EXPRESSION_PORTABLE_PROFILE_VERSION, NATIVE_EXPRESSION_VISIBLE_QUOTE_PROFILE_VERSION, NATIVE_EXPRESSION_QUOTE_SPACING_PROFILE_VERSION, NATIVE_EXPRESSION_ANSWER_SUMMARY_PROFILE_VERSION, NATIVE_EXPRESSION_LABELLED_QUOTE_PROFILE_VERSION, NATIVE_EXPRESSION_QUOTE_LEAD_IN_PROFILE_VERSION, NATIVE_EXPRESSION_CONTEXTUAL_CITATION_PROFILE_VERSION, NATIVE_EXPRESSION_EVIDENCE_LOCATION_PROFILE_VERSION].includes(profileVersion)
  const presented = surface || profileVersion === NATIVE_EXPRESSION_PRESENTATION_PROFILE_VERSION
  const sourceBody = bodyOf(planned), sourceHeading = planned.heading, sourceQualification = planned.qualification || ''
  if (typeof sourceHeading !== 'string' || typeof sourceQualification !== 'string') return fail()
  let body = sourceBody
  let qualification = sourceQualification
  const edits = []
  const apply = (index, before, after, kind) => {
    if (body.slice(index, index + before.length) !== before) return fail()
    edits.push({ index, before, after, kind })
    body = body.slice(0, index) + after + body.slice(index + before.length)
  }
  const prefix = prefixes.find(value => body.startsWith(value))
  if (prefix) {
    apply(0, prefix, '', 'ROLE_PREFIX')
    qualification += `${qualification ? '\n\n' : ''}${prefix.trimEnd()}`
  }
  const quotes = sourceQuotes(projection).map(value => `“${value}”`)
  const quoteRanges = () => quotes.flatMap(value => {
    const ranges = []
    let start = body.indexOf(value)
    while (start >= 0) { ranges.push({ start, end: start + value.length }); start = body.indexOf(value, start + value.length) }
    return ranges
  })
  const label = 'Interpretation (use-now vs needs-proof):'
  if (qualification.includes('not independently verified') || body.includes('not independently verified')) {
    let offset = body.indexOf(label)
    while (offset >= 0) {
      const protectedQuote = quoteRanges().some(range => offset >= range.start && offset < range.end)
      if (!protectedQuote) apply(offset, label, 'Interpretation:', 'INTERPRETATION_LABEL')
      offset = body.indexOf(label, offset + (protectedQuote ? label.length : 'Interpretation:'.length))
    }
  }
  const ranges = quoteRanges()
  const headings = [...body.matchAll(/^(?:\d+\) [^\n]+|Buying roles[^\n]*|Sources cited in this briefing[^\n]*)$/gm)]
    .filter(match => !ranges.some(range => match.index >= range.start && match.index < range.end))
  for (const match of headings.reverse()) {
    if (refined) {
      apply(match.index + match[0].length, '', '**', 'TOPIC_BOLD_CLOSE')
      apply(match.index, '', '**', 'TOPIC_BOLD_OPEN')
    } else apply(match.index, '', '### ', 'TOPIC_HEADING')
  }
  if (refined) {
    const caveats = ['Current sponsorship is unverified.', 'Current sponsorship remains unverified.']
    const anchors = caveats.flatMap(sentence => {
      const matches = []
      let index = body.indexOf(sentence)
      while (index >= 0) {
        if (!quoteRanges().some(range => index >= range.start && index < range.end)) matches.push({ index, sentence })
        index = body.indexOf(sentence, index + sentence.length)
      }
      return matches
    }).sort((a, b) => b.index - a.index)
    for (const anchor of anchors) {
      apply(anchor.index + anchor.sentence.length, '', '\n\n', 'INLINE_QUALIFICATION_END')
      apply(anchor.index, '', '\n\n**Qualification:**\n\n', 'INLINE_QUALIFICATION')
    }
  }
  const quotations = quoteRanges().sort((a, b) => b.start - a.start)
  let previousStart = body.length + 1
  for (const range of quotations) {
    if (range.end > previousStart) return fail()
    const longestBackticks = Math.max(0, ...(body.slice(range.start, range.end).match(/`+/g) || []).map(run => run.length))
    const fence = '`'.repeat(Math.max(4, longestBackticks + 1))
    apply(range.end, '', presented ? `\n${fence}\n\n` : refined ? '\n\n' : '</blockquote>', 'QUOTE_CLOSE')
    apply(range.start, '', presented ? `Quoted source text:\n\n${fence}\n` : refined ? 'Quoted source text:\n\n' : '<blockquote>', 'QUOTE_OPEN')
    previousStart = range.start
  }
  if (presented) {
    const protectedRanges = quoteRanges()
    const locators = [...body.matchAll(/\(Source passage [1-9]\d*, UTF16_CODE_UNIT: \d+[–-]\d+\)/g)]
      .filter(match => !protectedRanges.some(range => match.index >= range.start && match.index < range.end))
    for (const match of locators.reverse()) {
      apply(match.index + match[0].length, '', '\n\n', 'CITATION_END')
      apply(match.index, '', '\n\n**Citation:**\n\n', 'CITATION_START')
    }
    const footerRanges = quoteRanges()
    const entries = [...body.matchAll(/^- Source passage [1-9]\d*: [^\n]+$/gm)]
      .filter(match => !footerRanges.some(range => match.index >= range.start && match.index < range.end))
    for (const match of entries.reverse()) {
      if (match.index > 0 && !body.slice(0, match.index).endsWith('\n\n')) apply(match.index, '', '\n', 'FOOTER_SEPARATOR')
    }
  }
  const heading = surface ? sourceHeading : sourceHeading.replace(/\.$/, '')
  if (surface) qualification = qualification.replace(/:$/, '')
  if ((refined || presented) && qualification) qualification = `**Qualification:**\n\n${qualification}`
  const diagram = planned.diagram || { present: false, description: '', accessibleText: '' }
  if (diagram.present || diagram.description || diagram.accessibleText) return fail()
  return { heading, body, qualification, diagram: { ...diagram }, manifest: {
    sectionKey: planned.sectionKey, sourceBodyHash: hash(sourceBody), bodyHash: hash(body), sourceHeading,
    heading, sourceQualification, qualification, edits,
  } }
}

export const buildNativeExpressionSection = (planned, { projection, profileVersion = NATIVE_EXPRESSION_PROFILE_VERSION } = {}) => {
  const { manifest: _manifest, ...rendered } = renderNativeExpressionSection(planned, projection, { profileVersion })
  return rendered
}

export const reverseNativeExpressionSection = (section, manifest, { profileVersion = NATIVE_EXPRESSION_PROFILE_VERSION } = {}) => {
  if (!NATIVE_EXPRESSION_PROFILE_VERSIONS.includes(profileVersion)) return fail()
  const refined = profileVersion === NATIVE_EXPRESSION_REFINEMENT_PROFILE_VERSION
  const surface = [NATIVE_EXPRESSION_SURFACE_PROFILE_VERSION, NATIVE_EXPRESSION_SCOPED_SURFACE_PROFILE_VERSION, NATIVE_EXPRESSION_NAVIGATION_PROFILE_VERSION, NATIVE_EXPRESSION_ACCESSIBLE_PROFILE_VERSION, NATIVE_EXPRESSION_DOCUMENT_PROFILE_VERSION, NATIVE_EXPRESSION_SECTION_ALIGNED_PROFILE_VERSION, NATIVE_EXPRESSION_PORTABLE_PROFILE_VERSION, NATIVE_EXPRESSION_VISIBLE_QUOTE_PROFILE_VERSION, NATIVE_EXPRESSION_QUOTE_SPACING_PROFILE_VERSION, NATIVE_EXPRESSION_ANSWER_SUMMARY_PROFILE_VERSION, NATIVE_EXPRESSION_LABELLED_QUOTE_PROFILE_VERSION, NATIVE_EXPRESSION_QUOTE_LEAD_IN_PROFILE_VERSION, NATIVE_EXPRESSION_CONTEXTUAL_CITATION_PROFILE_VERSION, NATIVE_EXPRESSION_EVIDENCE_LOCATION_PROFILE_VERSION].includes(profileVersion)
  const presented = surface || profileVersion === NATIVE_EXPRESSION_PRESENTATION_PROFILE_VERSION
  if (!exactKeys(manifest, ['sectionKey', 'sourceBodyHash', 'bodyHash', 'sourceHeading', 'heading',
    'sourceQualification', 'qualification', 'edits'])
    || section.heading !== manifest.heading || section.qualification !== manifest.qualification
    || hash(section.body) !== manifest.bodyHash || !Array.isArray(manifest.edits) || manifest.edits.length > 300) return fail()
  if (manifest.edits.filter(edit => edit.kind === 'QUOTE_OPEN').length !== manifest.edits.filter(edit => edit.kind === 'QUOTE_CLOSE').length) return fail()
  if (manifest.edits.filter(edit => edit.kind === 'TOPIC_BOLD_OPEN').length !== manifest.edits.filter(edit => edit.kind === 'TOPIC_BOLD_CLOSE').length
    || manifest.edits.filter(edit => edit.kind === 'INLINE_QUALIFICATION').length !== manifest.edits.filter(edit => edit.kind === 'INLINE_QUALIFICATION_END').length
    || manifest.edits.filter(edit => edit.kind === 'CITATION_START').length !== manifest.edits.filter(edit => edit.kind === 'CITATION_END').length) return fail()
  let body = section.body
  for (const edit of manifest.edits.toReversed()) {
    if (!exactKeys(edit, ['index', 'before', 'after', 'kind']) || !Number.isSafeInteger(edit.index)
      || edit.index < 0 || typeof edit.before !== 'string' || typeof edit.after !== 'string'
      || body.slice(edit.index, edit.index + edit.after.length) !== edit.after) return fail()
    const allowed = edit.kind === 'ROLE_PREFIX' ? edit.index === 0 && prefixes.includes(edit.before) && edit.after === ''
      : edit.kind === 'INTERPRETATION_LABEL' ? edit.before === 'Interpretation (use-now vs needs-proof):' && edit.after === 'Interpretation:'
      : edit.kind === 'TOPIC_HEADING' ? !refined && edit.before === '' && edit.after === '### '
      : ['TOPIC_BOLD_OPEN', 'TOPIC_BOLD_CLOSE'].includes(edit.kind) ? refined && edit.before === '' && edit.after === '**'
      : edit.kind === 'INLINE_QUALIFICATION' ? refined && edit.before === '' && edit.after === '\n\n**Qualification:**\n\n'
      : edit.kind === 'INLINE_QUALIFICATION_END' ? refined && edit.before === '' && edit.after === '\n\n'
      : edit.kind === 'CITATION_START' ? presented && edit.before === '' && edit.after === '\n\n**Citation:**\n\n'
      : edit.kind === 'CITATION_END' ? presented && edit.before === '' && edit.after === '\n\n'
      : edit.kind === 'FOOTER_SEPARATOR' ? presented && edit.before === '' && edit.after === '\n'
      : edit.kind === 'QUOTE_OPEN' ? edit.before === '' && (presented ? /^Quoted source text:\n\n`{4,}\n$/.test(edit.after) : edit.after === (refined ? 'Quoted source text:\n\n' : '<blockquote>'))
      : edit.kind === 'QUOTE_CLOSE' && edit.before === '' && (presented ? /^\n`{4,}\n\n$/.test(edit.after) : edit.after === (refined ? '\n\n' : '</blockquote>'))
    if (!allowed) return fail()
    if (edit.kind === 'TOPIC_HEADING' && ((edit.index > 0 && body[edit.index - 1] !== '\n')
      || !/^(?:\d+\) |Buying roles|Sources cited in this briefing)/.test(body.slice(edit.index + edit.after.length)))) return fail()
    if (edit.kind === 'QUOTE_OPEN' && body[edit.index + edit.after.length] !== '“') return fail()
    if (edit.kind === 'QUOTE_CLOSE' && body[edit.index - 1] !== '”') return fail()
    if (edit.kind === 'TOPIC_BOLD_OPEN' && ((edit.index > 0 && body[edit.index - 1] !== '\n')
      || !/^(?:\d+\) |Buying roles|Sources cited in this briefing)/.test(body.slice(edit.index + edit.after.length)))) return fail()
    if (edit.kind === 'TOPIC_BOLD_CLOSE' && body[edit.index + edit.after.length] !== '\n' && edit.index + edit.after.length !== body.length) return fail()
    if (edit.kind === 'INLINE_QUALIFICATION' && !/^(?:Current sponsorship is unverified\.|Current sponsorship remains unverified\.)/.test(body.slice(edit.index + edit.after.length))) return fail()
    if (edit.kind === 'INLINE_QUALIFICATION_END' && !['Current sponsorship is unverified.', 'Current sponsorship remains unverified.'].some(value => body.slice(0, edit.index).endsWith(value))) return fail()
    if (edit.kind === 'CITATION_START' && !/^\(Source passage [1-9]\d*, UTF16_CODE_UNIT: \d+[–-]\d+\)/.test(body.slice(edit.index + edit.after.length))) return fail()
    if (edit.kind === 'CITATION_END' && !/\(Source passage [1-9]\d*, UTF16_CODE_UNIT: \d+[–-]\d+\)$/.test(body.slice(0, edit.index))) return fail()
    if (edit.kind === 'FOOTER_SEPARATOR' && !/^- Source passage [1-9]\d*: /.test(body.slice(edit.index + edit.after.length))) return fail()
    if (edit.kind === 'INTERPRETATION_LABEL' && !manifest.qualification.includes('not independently verified')
      && !body.includes('not independently verified')) return fail()
    body = body.slice(0, edit.index) + edit.before + body.slice(edit.index + edit.after.length)
  }
  if (hash(body) !== manifest.sourceBodyHash || manifest.heading !== (surface ? manifest.sourceHeading : manifest.sourceHeading.replace(/\.$/, ''))) return fail()
  const prefix = manifest.edits.find(edit => edit.kind === 'ROLE_PREFIX')?.before
  let restoredQualification = manifest.sourceQualification + (prefix ? `${manifest.sourceQualification ? '\n\n' : ''}${prefix.trimEnd()}` : '')
  if (surface) restoredQualification = restoredQualification.replace(/:$/, '')
  if (manifest.edits.filter(edit => edit.kind === 'ROLE_PREFIX').length > 1
    || manifest.qualification !== ((refined || presented) && restoredQualification ? `**Qualification:**\n\n${restoredQualification}` : restoredQualification)) return fail()
  return { sectionKey: manifest.sectionKey, heading: manifest.sourceHeading, body, qualification: manifest.sourceQualification }
}

export const buildNativeExpressionManifest = ({ projection, basis, output, sourceStageExecution }) => {
  const profileVersion = output.expressionProfileVersion
  if (!NATIVE_EXPRESSION_PROFILE_VERSIONS.includes(profileVersion) || !sourceStageExecution
    || sourceStageExecution.stageKey !== 'OUTCOME_NARRATIVE_PLAN' || sourceStageExecution.status !== 'SUCCEEDED'
    || hash(sourceStageExecution.outputSnapshot) !== sourceStageExecution.outputFingerprint
    || output.narrativePlanStageExecutionId !== sourceStageExecution.stageExecutionId
    || output.narrativePlanOutputFingerprint !== sourceStageExecution.outputFingerprint
    || output.title !== buildNativeExpressionTitle(projection, { profileVersion })) return fail()
  const planned = sourceStageExecution.outputSnapshot.sections
  if (planned.length !== output.sections.length || planned.length !== basis.witness.sections.length) return fail()
  const sections = planned.map((section, index) => {
    const rendered = renderNativeExpressionSection(section, projection, { profileVersion })
    const actual = output.sections[index]
    if (hash(bodyOf(section)) !== basis.witness.sections[index].contentHash || section.sectionKey !== actual.sectionKey
      || !exact(buildNativeExpressionSection(section, { projection, profileVersion }), {
        heading: actual.heading, body: actual.body, qualification: actual.qualification, diagram: actual.diagram,
      })) return fail()
    return rendered.manifest
  })
  return { profileVersion,
    sourceNarrative: { stageExecutionId: sourceStageExecution.stageExecutionId, outputFingerprint: sourceStageExecution.outputFingerprint },
    failedRl: { stageExecutionId: output.remediationSourceStageExecutionId, attemptFingerprint: output.remediationSourceAttemptFingerprint },
    priorShaping: { stageExecutionId: output.revisionOfStageExecutionId, outputFingerprint: output.revisionOfOutputFingerprint },
    titleHost: nativeExpressionTitleHost(projection), sections }
}

export const assertNativeExpressionManifest = ({ projection, basis, output, expression, sourceStageExecution }) => {
  if (!exactKeys(expression, ['profileVersion', 'sourceNarrative', 'failedRl', 'priorShaping', 'titleHost', 'sections'])
    || !exactKeys(expression.sourceNarrative, ['stageExecutionId', 'outputFingerprint'])
    || !exactKeys(expression.failedRl, ['stageExecutionId', 'attemptFingerprint'])
    || !exactKeys(expression.priorShaping, ['stageExecutionId', 'outputFingerprint'])
    || !NATIVE_EXPRESSION_PROFILE_VERSIONS.includes(expression.profileVersion) || output.expressionProfileVersion !== expression.profileVersion
    || !Array.isArray(expression.sections) || expression.sections.length !== output.sections.length
    || expression.sections.length !== basis.witness.sections.length
    || output.title !== titleForHost(expression.titleHost, expression.profileVersion)
    || output.narrativePlanStageExecutionId !== expression.sourceNarrative?.stageExecutionId
    || output.narrativePlanOutputFingerprint !== expression.sourceNarrative?.outputFingerprint
    || output.remediationSourceStageExecutionId !== expression.failedRl?.stageExecutionId
    || output.remediationSourceAttemptFingerprint !== expression.failedRl?.attemptFingerprint
    || output.revisionOfStageExecutionId !== expression.priorShaping?.stageExecutionId
    || output.revisionOfOutputFingerprint !== expression.priorShaping?.outputFingerprint) return fail()
  expression.sections.forEach((manifest, index) => {
    const section = output.sections[index], restored = reverseNativeExpressionSection(section, manifest, { profileVersion: expression.profileVersion })
    if (section.sectionKey !== manifest.sectionKey || restored.sectionKey !== basis.witness.sections[index].sectionKey
      || manifest.sourceBodyHash !== basis.witness.sections[index].contentHash) return fail()
    if (projection?.nativeSourceProposal) {
      if (expression.titleHost !== nativeExpressionTitleHost(projection)) return fail()
      const replay = renderNativeExpressionSection(restored, projection, { profileVersion: expression.profileVersion })
      if (!exact(replay.manifest, manifest)) return fail()
    }
  })
  if (sourceStageExecution && !exact(buildNativeExpressionManifest({ projection, basis, output, sourceStageExecution }), expression)) return fail()
  return expression
}

export const assertNativeExpressionCandidate = ({ candidate, projection, basis, expression }) => {
  if (!candidate || candidate.sections?.length !== projection.sectionLedger?.length) return fail()
  return assertNativeExpressionManifest({ projection, basis, expression, output: {
    expressionProfileVersion: expression.profileVersion, title: candidate.title,
    narrativePlanStageExecutionId: expression.sourceNarrative?.stageExecutionId,
    narrativePlanOutputFingerprint: expression.sourceNarrative?.outputFingerprint,
    remediationSourceStageExecutionId: expression.failedRl?.stageExecutionId,
    remediationSourceAttemptFingerprint: expression.failedRl?.attemptFingerprint,
    revisionOfStageExecutionId: expression.priorShaping?.stageExecutionId,
    revisionOfOutputFingerprint: expression.priorShaping?.outputFingerprint,
    sections: candidate.sections.map((section, index) => ({ ...section, sectionKey: projection.sectionLedger[index].targetSectionKey })),
  } })
}
