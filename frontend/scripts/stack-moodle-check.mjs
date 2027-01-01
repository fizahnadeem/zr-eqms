// Stack check against a REAL Moodle (deploy/test/moodle, Moodle 5.0 in Docker; O-15). Run from frontend/ after
// deploy/test/moodle/seed.sh: node scripts/stack-moodle-check.mjs
// As the demo QA Director: a wrong token is refused; the connection is saved with the seeded token; CS101 is linked
// to CS101-F25; the preview reads the five grade items and skips the two that break the convention; the sync
// imports the marks next to CS101's CSV marks, which a Moodle pull never removes; the run counts what was stored
// and is recorded. Linking needs the Review right (Faculty get 403) and one EQMS course per Moodle course (409).
// With the course file approved, a sync answers 200 with a failed run (course_file_locked) and the marks stay. Then
// the course is unlinked and the connection removed. The token is read from the git-ignored runtime folder and never
// printed. The demo's CS101 keeps its CSV marks; its Moodle marks stay until the next CSV import (synthetic either
// way), and its course file status is put back as it was.
import './localhost-dns.mjs'
import { execSync } from 'node:child_process'
import { readFileSync } from 'node:fs'

process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0' // Caddy's local certificate for the EQMS itself
const API = `${process.env.STACK_URL ?? 'https://eqms.localhost:8443'}/api/v1`
const MOODLE = 'https://moodle.localhost'
const token = readFileSync(new URL('../../deploy/test/moodle/runtime/token', import.meta.url), 'utf8').trim()
const VM = new URL('../../deploy/vm/', import.meta.url)
const psql = (sql) => execSync(`docker compose exec -T db psql -U postgres -d eqms -Atqc "${sql}"`, { cwd: VM }).toString().trim()
const marksBy = (courseId, source) =>
  Number(psql(`SELECT count(*) FROM marks m JOIN mark_imports i ON i.id = m.import_id WHERE m.course_id = '${courseId}' AND i.source ${source}`))
const failures = []
const check = (ok, what, detail = '') => {
  if (ok) console.log(`ok - ${what}`)
  else {
    failures.push(what)
    console.log(`FAIL - ${what} ${detail}`)
  }
}

async function session(email) {
  const signed = await fetch(`${API}/auth/dev-sign-in`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email }) })
  if (signed.status !== 200) throw new Error(`quick sign-in refused for ${email}: ${signed.status}`)
  return { cookie: signed.headers.getSetCookie().map((c) => c.split(';')[0]).join('; '), csrf: (await signed.json()).csrfToken }
}
const qa = await session('qa@demo.example.edu')
const call = async (path, method = 'GET', body, as = qa) => {
  const res = await fetch(`${API}${path}`, { method, headers: { cookie: as.cookie, 'x-csrf-token': as.csrf, ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined })
  const text = await res.text()
  let data = text
  try {
    data = JSON.parse(text)
  } catch {}
  return { status: res.status, data }
}

// 1. Connection
const wrong = await call('/integrations/moodle', 'PUT', { baseUrl: MOODLE, token: 'not-a-real-token-000000', studentField: 'idnumber' })
check(wrong.status === 422 && wrong.data?.error === 'moodle_token_invalid', 'a wrong token is refused by the real Moodle', JSON.stringify(wrong.data))
const saved = await call('/integrations/moodle', 'PUT', { baseUrl: MOODLE, token, studentField: 'idnumber' })
check(saved.status === 200 && saved.data.connected, 'connected to the real Moodle', JSON.stringify(saved.data).slice(0, 200))
check(saved.data.siteName === 'Test Moodle', `site name read: ${saved.data.siteName}`)
check(Array.isArray(saved.data.missingFunctions) && saved.data.missingFunctions.length === 0, `every function allowed (missing: ${JSON.stringify(saved.data.missingFunctions)})`)
console.log(`   Moodle release: ${saved.data.release}`)
check(!JSON.stringify(saved.data).includes(token), 'the token is never returned')

// 2. Link CS101
const programs = await call('/programs')
const list = Array.isArray(programs.data) ? programs.data : programs.data.items ?? []
let course
let sibling
for (const p of list) {
  const detail = await call(`/programs/${p.id}`)
  course = detail.data.courses?.find((c) => c.code === 'CS101')
  sibling = detail.data.courses?.find((c) => c.code !== 'CS101')
  if (course) break
}
check(Boolean(course), 'found CS101 in the demo university')
const path = `/courses/${course.id}/moodle`
const missing = await call(path, 'PUT', { shortName: 'NO-SUCH-COURSE' })
check(missing.status === 404 && missing.data?.error === 'moodle_course_not_found', 'an unknown Moodle short name is refused')
// Linking decides where a course's marks come from: the Review right or a whole-university role (QA review).
const faculty = await session('faculty@demo.example.edu')
const byFaculty = await call(path, 'PUT', { shortName: 'CS101-F25' }, faculty)
check(byFaculty.status === 403 && byFaculty.data?.error === 'forbidden', 'Faculty cannot link their course to Moodle (403)', JSON.stringify(byFaculty.data))
const linked = await call(path, 'PUT', { shortName: 'CS101-F25' })
check(linked.status === 200 && linked.data.linked, `linked to Moodle course id ${linked.data.moodleCourseId}`)
if (sibling) {
  const twice = await call(`/courses/${sibling.id}/moodle`, 'PUT', { shortName: 'CS101-F25' })
  check(twice.status === 409 && twice.data?.error === 'moodle_course_already_linked', `a second course (${sibling.code}) cannot link the same Moodle course (409)`, JSON.stringify(twice.data))
}

// 3. Preview (reads only)
const preview = await call(`${path}/preview`, 'POST')
check(preview.status === 200, 'preview answered', JSON.stringify(preview.data).slice(0, 200))
console.log('   preview:', JSON.stringify(preview.data).slice(0, 400))
const skipped = preview.data.skipped ?? []
check(skipped.some((s) => s.reason === 'not_convention'), 'the item without a CLO in its ID number is skipped (not_convention)')
check(skipped.some((s) => s.reason === 'no_idnumber'), 'the item without an ID number is skipped (no_idnumber)')
check(preview.data.students === 3 || preview.data.students?.length === 3, 'three students read')

// 4. Sync: CSV marks survive it, and the run counts what was stored
const csvBefore = marksBy(course.id, "= 'csv'")
const run = await call(`${path}/sync`, 'POST')
check(run.status === 200 && run.data.status === 'ok', 'sync succeeded', JSON.stringify(run.data).slice(0, 200))
check(run.data.students === 3, `students imported: ${run.data.students}`)
check(run.data.withoutNumber === 0, 'every student had a number')
check(marksBy(course.id, "= 'csv'") === csvBefore, `CS101's ${csvBefore} CSV marks survive the Moodle sync`)
const fromMoodle = marksBy(course.id, "LIKE 'moodle-%'")
check(run.data.rows === fromMoodle, `the run counts the ${fromMoodle} Moodle marks stored (rows ${run.data.rows})`)
const status = await call(path)
check(status.data.runs?.[0]?.status === 'ok' && status.data.runs[0].source === 'api', 'the run is recorded with its source')

// 4b. An approved course file takes no Moodle marks: 200 with a failed run, and the marks stay
const fileStatus = psql(`SELECT report_status FROM course_files WHERE course_id = '${course.id}'`)
const marksBefore = marksBy(course.id, 'IS NOT NULL')
check(Boolean(fileStatus), `CS101 has a course file (${fileStatus})`)
if (fileStatus) psql(`UPDATE course_files SET report_status = 'approved' WHERE course_id = '${course.id}'`)
if (fileStatus) try {
  const locked = await call(`${path}/sync`, 'POST')
  check(locked.status === 200 && locked.data.status === 'failed' && locked.data.errorCode === 'course_file_locked', 'a sync on an approved file answers 200 with a failed run (course_file_locked)', JSON.stringify(locked.data).slice(0, 200))
  check(marksBy(course.id, 'IS NOT NULL') === marksBefore, 'the marks of the approved file stay as they were')
} finally {
  psql(`UPDATE course_files SET report_status = '${fileStatus}' WHERE course_id = '${course.id}'`)
}

// 5. Clean up
const unlinked = await call(path, 'DELETE')
check(unlinked.status === 204, 'course unlinked')
const removed = await call('/integrations/moodle', 'DELETE')
check(removed.status === 204, 'connection removed (token deleted)')

if (failures.length) {
  console.log(`${failures.length} problem(s)`)
  process.exit(1)
}
console.log('stack moodle check passed')
