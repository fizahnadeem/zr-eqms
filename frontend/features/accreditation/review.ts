import type { Criterion, ReviewFinding } from './types'

type Severity = ReviewFinding['severity']

const SEVERITY_BY_STATUS: Partial<Record<Criterion['status'], Severity>> = {
  missing: 'major',
  partial: 'minor',
  unclear: 'observation',
}

// Mock reviewer: questions come from actual weaknesses in the criteria (ACC-4).
export function buildReviewFindings(criteria: Criterion[]): ReviewFinding[] {
  return criteria.flatMap((criterion) => {
    const severity = SEVERITY_BY_STATUS[criterion.status]
    if (!severity) return []
    return [
      {
        id: `${criterion.id}-finding`,
        criterionId: criterion.id,
        severity,
        text: criterion.gap ?? criterion.title,
      },
    ]
  })
}

export function countBySeverity(findings: ReviewFinding[]): Record<Severity, number> {
  return findings.reduce<Record<Severity, number>>(
    (counts, finding) => ({ ...counts, [finding.severity]: counts[finding.severity] + 1 }),
    { major: 0, minor: 0, observation: 0 },
  )
}
