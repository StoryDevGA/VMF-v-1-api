// Self-authored synthetic originals only. No public source or access approval is represented.
export const coverageFixtureId = 'public-research-coverage.fixture.v1'
export const coverageSources = [
  { category: 'WEBSITE', url: 'https://coverage.example/', publisher: 'Synthetic company',
    html: '<html><p>The self-authored company fixture describes workflow monitoring services for a controlled research check.</p><a href="/about">About this fixture</a></html>' },
  { category: 'WEBSITE', url: 'https://coverage.example/about', publisher: 'Synthetic company',
    html: '<html><p>This second self-authored page describes the synthetic team and its example support process. It is not a real company claim.</p></html>' },
  { category: 'GITHUB', url: 'https://code.example/organisation/project', publisher: 'Synthetic repository author',
    html: '<html><p>This self-authored repository fixture describes an example monitoring library. It proves no adoption, customer outcome or real GitHub access.</p></html>' },
  { category: 'NEWS', url: 'https://news.example/reports/project', publisher: 'Synthetic news author',
    html: '<html><p>This self-authored news fixture attributes an example announcement to a fictional company. It is not independent verification of any commercial outcome.</p></html>' },
]
export const researchSourceFor = row => ({
  mode: 'PROVIDER_FREE_FIXTURE', provider: 'SELF_AUTHORED_FIXTURE', fixtureId: coverageFixtureId,
  category: row.category, publisher: row.publisher, publishedAt: null,
  permittedInterpretation: 'This is the recorded wording of a self-authored synthetic source.',
  prohibitedInterpretation: 'Do not infer live access, authenticity, adoption or customer outcomes.',
  limitations: 'Synthetic fixture only. Publication time and current public accuracy are unknown.',
})

