import { readFileSync } from 'node:fs'
import path from 'node:path'
import { expect, test } from '@playwright/test'
import { checklistPercent } from '@/features/course-files/utils'
import { computeCloAttainment, parseMarksCsv, parseRowErrors } from '@/features/outcomes/utils'

// Tests run from frontend/ (pnpm test).
const ROOT = path.resolve(process.cwd(), '..')
const read = (file: string) => readFileSync(path.join(ROOT, file), 'utf8')

// Hand-checked sample (OBE-2 acceptance: "matches a hand-checked sample").
const SAMPLE = `student_id,course_code,assessment,clo_code,mark_percent
S01,CS 210,Quiz 1,CLO1,80
S01,CS 210,Midterm,CLO1,40
S02,CS 210,Quiz 1,CLO1,45
S03,CS 210,Quiz 1,CLO1,50
S04,CS 210,Quiz 1,CLO1,49.9
S01,CS 210,Final,CLO2,90
S02,CS 210,Final,clo2,30
bad,row
S05,CS 210,Quiz 1,CLO3,101`

test.describe('marks import and attainment (OBE-2)', () => {
  test('parses valid rows, normalises CLO codes and counts invalid rows', () => {
    const { rows, invalidCount } = parseMarksCsv(SAMPLE)
    expect(rows).toHaveLength(7)
    expect(invalidCount).toBe(2)
    expect(rows.find((row) => row.studentId === 'S02' && row.assessment === 'Final')?.cloCode).toBe('CLO2')
  })

  test('matches the hand-checked attainment', () => {
    const results = computeCloAttainment(parseMarksCsv(SAMPLE).rows)
    // CLO1: S01 avg 60 (yes), S02 45 (no), S03 50 (yes, boundary), S04 49.9 (no) -> 2 of 4 = 50%
    // CLO2: S01 90 (yes), S02 30 (no) -> 1 of 2 = 50%
    expect(results).toEqual([
      { courseCode: 'CS 210', cloCode: 'CLO1', students: 4, attained: 2, percent: 50 },
      { courseCode: 'CS 210', cloCode: 'CLO2', students: 2, attained: 1, percent: 50 },
    ])
  })

  test('the preview agrees with the phase 7 worked example (docs/evaluation/attainment-worked-example.md)', () => {
    const rows = [...parseMarksCsv(read('samples/outcomes/marks-cs101.csv')).rows, ...parseMarksCsv(read('samples/outcomes/marks-cs201.csv')).rows]
    // Same counts as the server; the preview rounds to whole numbers (66.7 shows as 67).
    expect(computeCloAttainment(rows, 50).map((r) => [r.courseCode, r.cloCode, r.attained, r.students, r.percent])).toEqual([
      ['CS101', 'CLO1', 3, 5, 60],
      ['CS101', 'CLO2', 4, 5, 80],
      ['CS201', 'CLO1', 2, 4, 50],
      ['CS201', 'CLO2', 2, 3, 67],
    ])
  })

  test('the sample files match the copies the API seeds and tests with', () => {
    expect(read('samples/outcomes/program.json')).toBe(read('api/app/seed/sample-program.json'))
    for (const name of ['marks-cs101.csv', 'marks-cs201.csv']) {
      expect(read(`samples/outcomes/${name}`)).toBe(read(`api/tests/data/${name}`))
    }
  })

  test('respects a custom threshold and rounds percentages', () => {
    const rows = parseMarksCsv('A,C,X,CLO1,70\nB,C,X,CLO1,69\nD,C,X,CLO1,90').rows
    expect(computeCloAttainment(rows, 70)[0]).toMatchObject({ attained: 2, students: 3, percent: 67 })
  })

  test('reads the server’s refused rows', () => {
    expect(parseRowErrors(['row:3:course_mismatch', 'row:12:duplicate', 'file'])).toEqual([
      { line: 3, problem: 'course_mismatch' },
      { line: 12, problem: 'duplicate' },
    ])
  })
})

test('course file checklist percent', () => {
  expect(checklistPercent({ itemsDone: 0, itemsTotal: 0 })).toBe(0)
  expect(checklistPercent({ itemsDone: 3, itemsTotal: 10 })).toBe(30)
})
