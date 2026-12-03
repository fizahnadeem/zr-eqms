# Settings and data deletion

| | |
|---|---|
| Requirement IDs | EVD-3 |
| Phase | Frontend: 1 · Backend: 6 |
| Status | Frontend: built · Backend: not built |

## User flows
1. Profile, institution defaults, notification preferences, and a roles matrix showing all six roles and four rights.
2. **Privacy and data** (EVD-3):
   1. "Request deletion" asks for confirmation.
   2. Once confirmed, it shows the request date and the due date, 7 days later. The request is audited.
3. **Reset demo data** restores the sample records in this browser.

## Backend (not built)
`POST /api/me/deletion` queues deletion of the user's files, extracted text, embeddings and personal records. Backups expire within 3 days, so the 7-day promise holds. Required test: deletion (rule 3.6).

## Tests
`frontend/tests/e2e/auth-settings-admin.spec.ts`
