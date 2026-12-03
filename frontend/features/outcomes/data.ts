// Outcome statements, attainment values and imports are sample data for demonstration only.
import type { AttainmentTrendPoint, CloOutcome, CourseAttainment, MarksImportRecord, PeoStatement, PloOutcome } from './types'

export const PEO_STATEMENTS: PeoStatement[] = [
  {
    code: 'PEO1',
    statement: 'Apply computing principles to solve engineering and business problems.',
  },
  {
    code: 'PEO2',
    statement: 'Communicate technical and professional work effectively with diverse teams.',
  },
  {
    code: 'PEO3',
    statement: 'Continue professional and academic development in a changing field.',
  },
]

export const PLO_OUTCOMES: PloOutcome[] = [
  {
    code: 'PLO1',
    statement: 'Apply knowledge of mathematics, science and computing to solve problems.',
    target: 70,
    attainment: 74,
    bloom: 'Apply',
  },
  {
    code: 'PLO2',
    statement: 'Design and evaluate solutions against technical and ethical criteria.',
    target: 70,
    attainment: 66,
    bloom: 'Evaluate',
  },
  {
    code: 'PLO3',
    statement: 'Communicate clearly in writing and in presentations.',
    target: 70,
    attainment: 79,
    bloom: 'Apply',
  },
  {
    code: 'PLO4',
    statement: 'Work effectively in teams toward shared goals.',
    target: 70,
    attainment: 72,
    bloom: 'Apply',
  },
]

export const CLO_OUTCOMES_SEED: CloOutcome[] = [
  {
    id: 'CS210-CLO1',
    courseCode: 'CS 210',
    code: 'CLO1',
    statement: 'Implement core data structures.',
    contributions: { PLO1: 3 },
  },
  {
    id: 'CS210-CLO2',
    courseCode: 'CS 210',
    code: 'CLO2',
    statement: 'Analyse algorithm complexity.',
    contributions: { PLO1: 2, PLO2: 3 },
  },
  {
    id: 'CS210-CLO3',
    courseCode: 'CS 210',
    code: 'CLO3',
    statement: 'Apply trees and graphs.',
    contributions: { PLO1: 2 },
  },
  {
    id: 'EE305-CLO1',
    courseCode: 'EE 305',
    code: 'CLO1',
    statement: 'Model power networks.',
    contributions: { PLO1: 3, PLO2: 2 },
  },
  {
    id: 'EE305-CLO2',
    courseCode: 'EE 305',
    code: 'CLO2',
    statement: 'Analyse fault currents.',
    contributions: { PLO2: 3 },
  },
  {
    id: 'BA201-CLO1',
    courseCode: 'BA 201',
    code: 'CLO1',
    statement: 'Explain the marketing mix.',
    contributions: { PLO3: 2, PLO4: 3 },
  },
  {
    id: 'BA201-CLO2',
    courseCode: 'BA 201',
    code: 'CLO2',
    statement: 'Evaluate campaign performance.',
    contributions: { PLO3: 3 },
  },
]

export const COURSE_ATTAINMENT: CourseAttainment[] = [
  { courseCode: 'CS 210', values: { PLO1: 78, PLO2: 64 } },
  { courseCode: 'EE 305', values: { PLO1: 72, PLO2: 69 } },
  { courseCode: 'BA 201', values: { PLO3: 88, PLO4: 75 } },
]

export const ATTAINMENT_TREND: AttainmentTrendPoint[] = [
  { term: '2025 Fall', attainment: 68 },
  { term: '2026 Spring', attainment: 70 },
  { term: '2026 Summer', attainment: 71 },
  { term: '2026 Fall', attainment: 73 },
]

export const MARKS_IMPORTS_SEED: MarksImportRecord[] = [
  { id: 'import-1', rowCount: 184, importedAt: '2026-11-18T09:20:00.000Z' },
  { id: 'import-2', rowCount: 96, importedAt: '2026-11-25T14:05:00.000Z' },
]
