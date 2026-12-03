# <Feature name>

| | |
|---|---|
| Requirement IDs | e.g. EVD-1, EVD-2 |
| Phase | Frontend: phase N · Backend: phase N |
| Status | Frontend: built / not built · Backend: built / not built |
| Owner roles | Who uses it, who can edit, who can approve |

## Purpose
One paragraph: what problem this solves for which user.

## User flows
Numbered steps for each main flow, including the human review step for any AI output.

## Frontend
- Route(s):
- Components: `features/<name>/components/...`
- State: service functions in `lib/services/<name>.ts`, client writes in `lib/store/actions/<name>.ts`
- Permissions: which `lib/permissions.ts` checks gate which controls
- States covered: loading, empty, error, read-only
- i18n: dictionary file `lib/i18n/{en,ar}/<name>.ts`

## Backend
- Endpoints: method, path, request, response, errors (consistent `{ "error": "<code>" }` shape)
- Tables and migrations
- Worker jobs, if any
- Tenant isolation: how `university_id` is enforced
- Audit entries written

## AI behaviour (if any)
Model step, input, output schema, quote verification, what a person must approve.

## Data and privacy
Personal data held, retention, how "delete my data" (EVD-3) reaches it.

## Tests
- Unit: `frontend/tests/unit/...`
- End to end: `frontend/tests/e2e/...`
- Backend: `api/tests/...`

## Known limits and next steps
