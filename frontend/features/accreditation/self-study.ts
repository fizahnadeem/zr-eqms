// Self-study narratives are sample content for demonstration only.
import type { Framework, SelfStudySection } from './types'

interface SampleNarrative {
  content: string
  status: SelfStudySection['status']
  updatedAt: string
}

const SAMPLE_NARRATIVES: Record<string, SampleNarrative> = {
  'HEC-1.1': {
    content:
      'The vision, mission and strategic plan were approved by Academic Council and published on the program website. The approved plan is held as EV-001.',
    status: 'approved',
    updatedAt: '2026-10-02',
  },
  'HEC-2.1': {
    content:
      'Program learning outcomes are mapped to each course in the curriculum matrix. Mapping for CS 210 and CS 340 is pending sign-off, see EV-004 and EV-005.',
    status: 'draft',
    updatedAt: '2026-11-14',
  },
  'HEC-2.2': {
    content:
      'Course outcome attainment is measured through assessment marks at the end of each term. The Spring term attainment report is still being compiled from EV-006.',
    status: 'draft',
    updatedAt: '2026-11-20',
  },
  'HEC-3.1': {
    content: 'Faculty qualifications and workload are recorded each cycle, see EV-007.',
    status: 'approved',
    updatedAt: '2026-09-28',
  },
  'NCAAA-1.1': {
    content: 'The program mission is aligned with the institutional mission, referenced in EV-001.',
    status: 'draft',
    updatedAt: '2026-11-05',
  },
  'NCAAA-2.1': {
    content: 'Council decisions are recorded in minutes. Q2 minutes are pending, see EV-002.',
    status: 'draft',
    updatedAt: '2026-11-18',
  },
  'NCAAA-3.1': {
    content: 'Learning outcomes are published and measurable, see EV-004 and EV-006.',
    status: 'approved',
    updatedAt: '2026-10-15',
  },
}

const DEFAULT_UPDATED_AT = '2026-11-01'
const EVIDENCE_CODE_PATTERN = /EV-\d{3}/g

export function buildSelfStudySections(framework: Framework): SelfStudySection[] {
  return framework.criteria.map((criterion) => {
    const narrative = SAMPLE_NARRATIVES[criterion.id]
    return {
      key: criterion.id,
      content: narrative?.content ?? '',
      status: narrative?.status ?? 'draft',
      updatedAt: narrative?.updatedAt ?? DEFAULT_UPDATED_AT,
    }
  })
}

export function citationCodes(content: string): string[] {
  return Array.from(new Set(content.match(EVIDENCE_CODE_PATTERN) ?? []))
}

export function countWords(content: string): number {
  return content.trim().split(/\s+/).filter(Boolean).length
}
