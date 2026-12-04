import type { CloOutcome, MarkProblem, MarkRow } from './types'

const CLO_CODE_PATTERN = /^CLO\d+$/i
const CSV_HEADER_PREFIX = 'student_id'

export function linkedPloCodes(clo: CloOutcome): string[] {
  return Object.entries(clo.contributions).flatMap(([ploCode, level]) => (level && level > 0 ? [ploCode] : []))
}

export function parseMarksCsv(input: string): { rows: MarkRow[]; invalidCount: number } {
  const lines = input
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
  const body = lines[0]?.toLowerCase().startsWith(CSV_HEADER_PREFIX) ? lines.slice(1) : lines

  const rows: MarkRow[] = []
  let invalidCount = 0
  for (const line of body) {
    const row = parseMarkLine(line)
    if (row) {
      rows.push(row)
    } else {
      invalidCount += 1
    }
  }
  return { rows, invalidCount }
}

function parseMarkLine(line: string): MarkRow | null {
  const [studentId = '', courseCode = '', assessment = '', cloCode = '', markText = ''] = line
    .split(',')
    .map((cell) => cell.trim())
  const markPercent = Number(markText)

  const isValid =
    studentId.length > 0 &&
    courseCode.length > 0 &&
    assessment.length > 0 &&
    CLO_CODE_PATTERN.test(cloCode) &&
    markText.length > 0 &&
    Number.isFinite(markPercent) &&
    markPercent >= 0 &&
    markPercent <= 100

  return isValid ? { studentId, courseCode, assessment, cloCode: cloCode.toUpperCase(), markPercent } : null
}

/** A student achieves a CLO when their average mark is at or above this percentage (the programme can change it). */
export const ATTAINMENT_THRESHOLD_PERCENT = 50

export interface CloAttainmentResult {
  courseCode: string
  cloCode: string
  students: number
  attained: number
  /** Percent of students at or above the threshold, rounded to a whole number. */
  percent: number
}

/**
 * OBE-2 preview while a CSV is pasted: CLO attainment = share of students whose average mark across that CLO's
 * assessments meets the threshold. Rules R1-R3 of docs/evaluation/attainment-worked-example.md; the saved figures
 * come from the server (api/app/services/attainment.py), which rounds to one decimal instead of whole numbers.
 */
export function computeCloAttainment(rows: MarkRow[], threshold = ATTAINMENT_THRESHOLD_PERCENT): CloAttainmentResult[] {
  const byClo = new Map<string, Map<string, number[]>>()
  for (const row of rows) {
    const key = `${row.courseCode}|${row.cloCode}`
    const students = byClo.get(key) ?? new Map<string, number[]>()
    students.set(row.studentId, [...(students.get(row.studentId) ?? []), row.markPercent])
    byClo.set(key, students)
  }
  return [...byClo.entries()]
    .map(([key, students]) => {
      const [courseCode, cloCode] = key.split('|')
      const averages = [...students.values()].map((marks) => marks.reduce((sum, mark) => sum + mark, 0) / marks.length)
      const attained = averages.filter((average) => average >= threshold).length
      return { courseCode, cloCode, students: averages.length, attained, percent: Math.round((attained / averages.length) * 100) }
    })
    .sort((a, b) => `${a.courseCode}${a.cloCode}`.localeCompare(`${b.courseCode}${b.cloCode}`))
}

const ROW_ERROR = /^row:(\d+):([a-z_]+)$/

/** The server's refused rows ("row:4:clo_unknown") as line numbers and reasons, in file order. */
export function parseRowErrors(fields: string[]): { line: number; problem: MarkProblem }[] {
  return fields.flatMap((field) => {
    const match = ROW_ERROR.exec(field)
    return match ? [{ line: Number(match[1]), problem: match[2] as MarkProblem }] : []
  })
}
