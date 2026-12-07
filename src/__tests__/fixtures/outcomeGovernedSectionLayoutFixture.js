// Invented material for pure unit tests only. No network or persistence.
export const makeGovernedSectionLayoutFixture = () => {
  const quote = label => `Quoted source text:\n\n\`\`\`\`\n“${label}”\n\`\`\`\`\n\nInterpretation: ${label} is attributed only.`
  const suffixes = ['', '(as stated on captured GOV.UK page text)', '(as stated on captured GOV.UK page text)',
    '(describe as instructions/links, not verified service availability)',
    '(retain as a source-stated future change, not a verified plan)', '(current sponsorship remains unverified)']
  const topics = suffixes.map((suffix, index) => `### ${index + 1}) Unit topic ${index + 1}${suffix ? ` ${suffix}` : ''}\n${quote(`Unit source ${index + 1}.`)}\n\n`).join('')
  const buying = '### Buying roles, budgets, and measured outcomes (explicitly not established here)\nBuying authority and outcomes are unknown.\n\n' + quote('Unit outcome claim remains unverified.') + '\n\n'
  const footer = 'This list covers the briefing citations. Passage 6 is retained for traceability and omitted here. Its overlap with cited passage 4 does not establish corroboration.\n\n### Sources cited in this briefing (source assertions, not independent verification):\n\n- Source passage 4: Unit source — https://example.org/page (UTF16_CODE_UNIT: 1–3)'
  const headings = ['Response purpose or question addressed.', 'Direct answer or current conclusion.', 'Supporting evidence and source lineage.',
    'Assumptions, limitations and uncertainty.', 'Implications, decisions required or recommended next actions.']
  const bodies = ['Unit purpose.', 'Introductory attribution.\n\nThe numbering is not priority.\n\n' + topics + buying + footer,
    'Existing support introduction.\n\nCross-page evidence pointer text (captured as page content, not evaluated):\n- From Unit page (captured pointer text list):\n  - Excerpt from Unit page: ' + quote('Unit navigation pointers.'),
    'Existing uncertainty remains.', 'Existing follow-up questions.']
  return { title: 'EXAMPLE.ORG - source-attributed briefing', expressionProfileVersion: 'native-readable-expression.v9',
    sections: headings.map((heading, index) => ({ sectionKey: `section-${index}`, heading, body: bodies[index],
      qualification: '**Qualification:**\n\nUnit source-attributed qualification', truthReferences: ['original-section'] })), visibleGaps: [] }
}

export const makePortableSectionLayoutFixture = () => {
  const output = makeGovernedSectionLayoutFixture()
  output.expressionProfileVersion = 'native-readable-expression.v10'
  output.sections[1].body = output.sections[1].body.replace('The numbering is not priority.',
    'The numbering organizes the briefing for reference. It does not indicate importance or decision priority.')
    .replace('Buying authority and outcomes are unknown.\n\nQuoted source text:',
      'Buying authority and outcomes are unknown.\n\n- While one passage asserts intended economic effects, it is still only a source-presented statement and not outcome evidence:\n  - From Unit About page: Quoted source text:')
  return output
}

export const makeAnswerSummaryLayoutFixture = () => {
  const output = makePortableSectionLayoutFixture()
  output.expressionProfileVersion = 'native-readable-expression.v13'
  output.sections[1].body = output.sections[1].body.replace('Interpretation: Unit source 6. is attributed only.',
    'Passage 4 is quoted from the main page; item 1 quotes the About page responsibilities. Current sponsorship is unverified.\n\nFor an internal briefing, attribute each quotation to its page. Passage 6 remains retained only.')
  output.sections[1].body = output.sections[1].body.replace(/- Source passage 4: Unit source — https:\/\/example.org\/page \(UTF16_CODE_UNIT: 1–3\)/,
    [8, 3, 15, 5, 10, 2, 7, 4, 9].map(n => '- Source passage ' + n + ': Unit source — https://example.org/page' + n + ' (UTF16_CODE_UNIT: ' + n + '–' + (n + 1) + ')').join('\n'))
  return output
}

export const makeEvidenceLocationLayoutFixture = () => {
  const output = makeAnswerSummaryLayoutFixture()
  output.expressionProfileVersion = 'native-readable-expression.v17'
  output.sections[1].body = output.sections[1].body.replace('Introductory attribution.', "This briefing attributes the statements below to their captured GOV.UK pages. The quotations do not independently verify effective dates, measured outcomes, budgets, or buying authority. For every item, safe reuse means attributed page wording only; the excerpts do not substantiate stronger operational or commercial claims.")
  return output
}
