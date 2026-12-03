// Mock assistant answers. Every answer cites the evidence records it was drawn from.
export interface AssistantCitation {
  code: string
  label: string
}

export interface AssistantExchange {
  id: string
  question: string
  answer: string
  citations: AssistantCitation[]
}

export const ASSISTANT_EXCHANGES: AssistantExchange[] = [
  {
    id: 'at-risk',
    question: 'Which HEC criteria are at risk this cycle?',
    answer:
      'HEC-2.1 is partial because the mapping matrix is not signed off for two courses. HEC-4.1 is missing because there is no evidence of tracked action follow-up, so the next mock review will flag it as a major finding.',
    citations: [
      { code: 'EV-004', label: 'CLO to PLO mapping matrix' },
      { code: 'EV-006', label: 'Attainment report, Fall 2026' },
    ],
  },
  {
    id: 'expiring',
    question: 'Which evidence expires soon?',
    answer:
      'The faculty qualifications register (EV-007) expires on 20 December 2026. The laboratory safety certificate (EV-003) expired on 30 November and the admission and advising records (EV-009) expired on 30 October.',
    citations: [
      { code: 'EV-007', label: 'Faculty qualifications register' },
      { code: 'EV-003', label: 'Laboratory safety certificate' },
      { code: 'EV-009', label: 'Admission and advising records' },
    ],
  },
  {
    id: 'plo3',
    question: 'Summarise PLO3 attainment for the self-study',
    answer:
      'PLO3 attainment in CS 301 averaged 63% this term, below the 70% target. The shortfall is concentrated in the design-project assessment, which does not yet have a linked rubric.',
    citations: [
      { code: 'EV-006', label: 'Attainment report, Fall 2026' },
      { code: 'EV-008', label: 'Rubric set for CS courses' },
    ],
  },
]
