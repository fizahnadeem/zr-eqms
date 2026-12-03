// AI verdict suggestions are sample data. In production they come from the worker's evaluate step (2-architecture.md 2.5).
import type { VerdictSuggestion } from './types'

export const VERDICT_SUGGESTIONS: VerdictSuggestion[] = [
  {
    criterionId: 'HEC-1.1',
    suggested: 'met',
    evidenceId: 'EV-001',
    page: 3,
    quote: 'The Board of Governors approved the vision, mission and strategic plan on 18 September 2025.',
    sourceText:
      'Section 1. Approval. The Board of Governors approved the vision, mission and strategic plan on 18 September 2025. The plan was published on the university portal and shared with all departments in October 2025.',
    rationale: 'The plan records formal approval and states how it was communicated.',
    confidence: 0.93,
  },
  {
    criterionId: 'HEC-1.2',
    suggested: 'partial',
    evidenceId: 'EV-002',
    page: 1,
    quote: 'Minutes for the second quarter will be circulated after approval.',
    sourceText:
      'Quality Enhancement Cell, agenda pack. Decisions from Q1 are listed in annex A. Minutes for the second quarter will be circulated after approval.',
    rationale: 'Q1 decisions are recorded but Q2 minutes are not yet available.',
    confidence: 0.78,
  },
  {
    criterionId: 'HEC-2.1',
    suggested: 'partial',
    evidenceId: 'EV-004',
    page: 2,
    quote: 'CS 210 and CS 340 mappings are awaiting sign-off by the curriculum committee.',
    sourceText:
      'All 38 core courses are mapped to PLO1 to PLO4. CS 210 and CS 340 mappings are awaiting sign-off by the curriculum committee.',
    rationale: 'Mapping exists for the curriculum but two courses are not signed off.',
    confidence: 0.88,
  },
  {
    criterionId: 'HEC-2.2',
    suggested: 'partial',
    evidenceId: 'EV-006',
    page: 5,
    quote: 'The Spring 2026 attainment summary is still being compiled.',
    sourceText:
      'CLO attainment for Fall 2026 is reported in tables 2 to 6. The Spring 2026 attainment summary is still being compiled.',
    rationale: 'Attainment is measured for one term only.',
    confidence: 0.86,
  },
  {
    criterionId: 'HEC-3.1',
    suggested: 'met',
    evidenceId: 'EV-007',
    page: 1,
    quote: 'Qualifications and teaching load are recorded for all 42 full-time faculty',
    sourceText:
      'Register reviewed March 2026. Qualifications and teaching load are recorded for all 42 full-time faculty, with workload capped at 12 credit hours.',
    rationale: 'The register covers qualifications and workload for every faculty member.',
    confidence: 0.94,
  },
  {
    criterionId: 'HEC-4.1',
    suggested: 'missing',
    evidenceId: null,
    page: null,
    quote: '',
    sourceText: '',
    rationale: 'No uploaded document describes an annual program review or action tracking.',
    confidence: 0.71,
  },
  {
    criterionId: 'NCAAA-1.1',
    suggested: 'met',
    evidenceId: 'EV-001',
    page: 2,
    quote: 'The program mission is derived from and aligned with the institutional mission',
    sourceText:
      'Mission alignment. The program mission is derived from and aligned with the institutional mission, as shown in the alignment table.',
    rationale: 'The document states the alignment explicitly.',
    confidence: 0.9,
  },
  {
    criterionId: 'NCAAA-2.1',
    suggested: 'partial',
    evidenceId: 'EV-002',
    page: 1,
    quote: 'Decisions from Q1 are listed in annex A.',
    sourceText:
      'Quality Enhancement Cell, agenda pack. Decisions from Q1 are listed in annex A. Minutes for the second quarter will be circulated after approval.',
    rationale: 'Only first-quarter decisions are recorded.',
    confidence: 0.75,
  },
  {
    criterionId: 'NCAAA-3.1',
    suggested: 'met',
    evidenceId: 'EV-004',
    page: 1,
    quote: 'Each PLO is stated with a measurable action verb and a 70 percent target.',
    sourceText:
      'Outcome statements. Each PLO is stated with a measurable action verb and a 70 percent target. Outcomes are published in the student handbook.',
    rationale: 'Outcomes are measurable and published.',
    confidence: 0.89,
  },
  {
    // Sample of a quote the model paraphrased: verification fails, so the verdict is shown as unclear.
    criterionId: 'NCAAA-5.1',
    suggested: 'met',
    evidenceId: 'EV-008',
    page: 4,
    quote: 'Every rubric is linked to its course learning outcomes.',
    sourceText:
      'Rubric set. Rubrics for CS 210, CS 301 and CS 340 are attached. Links to CLOs are complete for 11 of 15 outcomes.',
    rationale: 'The rubric set appears to cover the assessed outcomes.',
    confidence: 0.64,
  },
]

export function suggestionFor(criterionId: string): VerdictSuggestion | undefined {
  return VERDICT_SUGGESTIONS.find((item) => item.criterionId === criterionId)
}
