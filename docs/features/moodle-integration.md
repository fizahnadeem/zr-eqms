# Moodle connector and LMS signals

| | |
|---|---|
| Requirement IDs | OBE-2 (marks by CLO from the LMS), ACD-1 (early warnings from attendance and LMS signals); requirements 1.7 changed: the EQMS connects to Moodle, it is still not an LMS |
| Phase | Frontend and backend: phase 11, slice 10 (2026-12-12) |
| Status | Frontend: built · Backend: built. Tested against a fake Moodle in the API tests and against a real Moodle 5.0.2 site on the local stack (2026-12-13); a customer's Moodle has not been connected yet |
| Owner roles | University Admin or QA Director (Administer right) connects the site. Course editors (Edit right, course in scope) link a course, preview, sync and import Moodle's XML export or attendance. Early warnings stay with the Review right |

## Purpose
Brings course marks, by CLO, and students' last access in from the university's Moodle without anyone retyping a marks CSV, and adds attendance and inactivity to early warnings. Owner decision (2026-12-12): the EQMS pulls from Moodle's web service API; Moodle's XML grade export is the way in before a token exists; the CLO problem is solved by a naming convention on grade items.

## The CLO convention
Each graded item in Moodle gets an **ID number** `ASSESSMENT-CLO`, for example `MIDTERM-CLO2` or `QUIZ-1-CLO1` (split at the last hyphen). An assessment that covers two CLOs is two grade items. Items are left out, and listed by name with the reason, when they have no ID number, the ID number is not in the convention, the CLO is not one of the course's, or the item has no grade range. Course and category totals are ignored. A percentage is `(grade − min) / (max − min) × 100`, rounded to two places and kept within 0–100; an item not graded yet gives no mark (not zero).

## User flows
1. **Set-up in Moodle, once** (shown on the admin tab): turn on web services and REST; create an external service "EQMS" with `core_webservice_get_site_info`, `core_course_get_courses_by_field`, `core_enrol_get_enrolled_users`, `gradereport_user_get_grade_items`; create a token for a dedicated account that may view grades in the linked courses.
2. **Admin › Moodle** (outcomes plan): the Moodle address (https only), the token and which Moodle field holds the student number (ID number by default, or username). **Check and save** calls Moodle first and saves nothing if it fails; the result names the site, its release and any function the token cannot use. **Check again** and **Disconnect** (removes the token and every course link; imported marks stay).
3. **Outcomes › Moodle**: choose a course you may change; link it by its Moodle short name; **Preview** shows the marks and students a sync would import, each assessment and CLO with its student count, people without a student number and the grade items left out; **Sync now** replaces the course's marks (only when some were found) and refreshes last access. Recent syncs (manual, nightly, XML) are listed with their counts, the person or "Nightly Moodle sync", and any error.
4. Without a connection, the same tab imports **Moodle's XML grade export** (Grades › Export › XML file, display type Percentage) and an **attendance CSV** (`student_id,sessions,attended`, all or nothing, replacing the course's attendance).
5. **Nightly**: `python -m app.cli moodle-sync` (in `deploy/vm/scripts/reminders.sh`) syncs every linked course of every connected university; one failing course does not stop the others and is recorded as a failed run.
6. **Academics › Early warnings** adds two flags: **Attendance below 75% in a course** and **No Moodle activity for more than 14 days** (or never opened), and shows attendance and last activity per course. A student with attendance or activity but no marks yet now appears.

## Frontend
- `features/moodle/types.ts` (types, error codes), `components/moodle-admin-panel.tsx` (Admin › Moodle), `components/moodle-course-panel.tsx` (Outcomes › Moodle: link, preview, sync, runs, XML and attendance uploads).
- `features/academics/components/early-warnings-panel.tsx`: attendance, last active and the two new flags.
- Copy in `lib/i18n/{en,ar}/moodle.ts` and `academics.ts`. Loading, error and empty states; codes and ID numbers in `dir="ltr"`.
- Phase 11 QA (2027-01-01): the course panel is split into `moodle-course-panel.tsx` (link, preview, sync), `moodle-course-results.tsx` (preview and runs) and `moodle-upload-card.tsx`. Linking needs the Review right or a whole-university role (`canLinkMoodle` in `lib/permissions.ts`); Faculty see "A Program Coordinator, Dean or QA Director links a course to Moodle" instead of the form, and a 403 on link is worded the same way. New codes worded in both languages: `moodle_course_already_linked`, `moodle_token_unreadable` (the University Admin pastes the token again), `sync_in_progress`. A sync on an approved course file returns 200 with a failed run whose `errorCode` is `course_file_locked`; the message and the run list show it in words (`features/moodle/error-text.ts`, `runErrorText`), and an unknown run code shows the generic failure, never the raw code.

## Backend
- `app/services/moodle.py`: the web service client (POST to `/webservice/rest/server.php`, token in the form body, never the URL), Moodle error codes mapped to `moodle_token_invalid`, `moodle_access_denied`, `moodle_error`; grade mapping (`split_idnumber`, `map_grades`), XML parsing, attendance parsing, sync, preview, nightly.
- `app/core/outbound.py`: Moodle calls go through the same guard as single sign-on (https, port 443, only the saved host, global addresses only, no redirects; an address that resolves inside the network is refused with `422`, checked live by `stack-security-check.mjs` with metadata, loopback, private, decimal and hex addresses), with `fetch_any_json` for list answers and up to 8 MB.
- `app/services/marks.py`: `editable_course` and `replace_marks` are shared by the CSV import and Moodle; the nightly sync runs without a person (`imported_by` null).
- `app/services/academics.py`: `LOW_ATTENDANCE_PERCENT = 75`, `INACTIVE_DAYS = 14`.
- `app/routers/moodle.py`; migration `0022_moodle.py`.

## Data and privacy
- Tables `moodle_connections` (one per university; the token AES-GCM encrypted with purpose `moodle`, bound to the university, listed in `services/secrets.py` for check and rotation), `moodle_course_links`, `moodle_sync_runs`, `lms_activity`, `attendance_records`; row-level security on all.
- Student numbers never reach the database or the logs: marks, activity and attendance use the same keyed reference as a marks CSV. Sync records keep counts and grade item names only, never names, numbers or marks. The token is never returned or logged.
- Delete my data replaces the person's name on the connection, course links and sync runs.
- Audit actions: `moodleConnected`, `moodleDisconnected`, `moodleCourseLinked`, `moodleCourseUnlinked`, `attendanceImported`; marks keep `marksImported` with `details.source` (`moodle-api`, `moodle-nightly`, `moodle-xml`).
- The XML import refuses DOCTYPE and entity declarations before the standard library parser sees the text (no new dependency).

## Tests
- `api/tests/test_moodle.py`: ID number splitting; XML refusal of entities and percentage parsing; against a fake Moodle: bad token and http refused, token stored encrypted and kept when omitted, course link, preview with each skip reason, sync replacing marks with the right percentages, last access, attendance all or nothing, `lowAttendance` and `inactive` flags, a failed run kept while marks stay, the nightly run, XML import, audit actions, scope refusal, disconnect.
- `frontend/tests/unit/moodle.spec.ts`: error codes and copy in both languages. `frontend/tests/unit/server-errors.spec.ts`: the new codes, run errors, the 403 link refusal and which roles may link.
- `frontend/tests/e2e/qa-error-codes.spec.ts` (stand-in API): Faculty see no link form; `moodle_course_already_linked` on link; a `course_file_locked` run in words.
- `frontend/scripts/stack-moodle-check.mjs`: against a real Moodle 5.0.2 (test stand-in in `deploy/test/moodle`, synthetic course CS101-F25, three students, five grade items): wrong token refused, connect with every function allowed, token never returned, unknown short name refused, link, preview skipping `not_convention` and `no_idnumber`, sync of 3 students over 9 rows recorded with source api, unlink and disconnect. The sync replaces the demo CS101 marks with the Moodle ones.
- `frontend/scripts/stack-academics-check.mjs` step 3b: the admin tab refuses http, attendance refused then imported in the browser, S01 flagged for attendance.

## Known limits and next steps
- **A real Moodle is tested locally, a customer's is not.** `deploy/test/moodle` runs Moodle 5.0.2 beside the stack; the outbound guard lets the API reach it only while `PUBLIC_URL` is `*.localhost` and mail goes to the outbox. It is never part of the VM (`check-test-services.sh`). The connector accepts only https on port 443, so the stand-in listens there. Connect the first customer's site with a read-only token, supervised, before relying on it: their web service settings and student ID numbers may differ.
- Moodle's attendance plugin is not read; attendance comes from the CSV.
- Moodle only returns `idnumber` to a token whose user may see it; otherwise choose username as the student number field.
- Grades are pulled for one course at a time; a very large course (thousands of students) may need the XML export.
