# Plans and invoices

| | |
|---|---|
| Requirement IDs | COM-1 (pricing, plans, invoices; the Super Admin part is in [regulators.md](regulators.md)) |
| Phase | Frontend: 10 · Backend: 10 |
| Status | Frontend: built · Backend: built. No online payment. |
| Owner roles | zircomium Super Admin sets plans and writes invoices; QA Director and University Admin see their plan and sent invoices; every role meets the plan gates |

## Purpose
EQMS is sold by subscription. A university's plan decides which modules it can use and how many users and how much evidence storage it has. The Super Admin changes plans and bills by invoice from the console. Payment happens outside the app (bank transfer against the invoice). Prices are quoted per university, so no price is published.

## Plans

| | Basic | Pro | Enterprise |
|---|---|---|---|
| Accreditation, criterion review and self-study, evidence library, Regulator page, administration and audit log | yes | yes | yes |
| AI evaluation and evidence tagging (`ai`) | no | yes | yes |
| Outcomes, course files and academics (`outcomes`) | no | yes | yes |
| Surveys, KPIs, audits and actions, governance and vendors (`quality`; governance through `GOVERNANCE_FEATURE`) | no | yes | yes |
| Regulators beside the primary one (`extraRegulators`) | no | yes | yes |
| Single sign-on (`sso`, AUTH-3) | no | no | yes |
| Users (suspended accounts do not count) | 25 | 150 | no limit |
| Evidence storage | 10 GB | 100 GB | 1 TB |

The table lives in `api/app/core/plans.py` (`PLANS`) and is repeated for display in `frontend/lib/constants.ts` (`PLAN_LIMITS`). The worker names the plans with AI in `worker/worker/jobs/process_document.py` (`AI_PLANS`); `api/tests/test_billing.py` checks that the two agree.

A new university starts on Basic unless the Super Admin picks another plan when creating it. Universities that existed before migration 0011 were moved to Enterprise, so nothing they used disappeared.

## User flows
1. **Super Admin changes a plan** (console, university page, "Plan" card): pick the plan, optionally a renewal date, then **Save plan**. Moving to Basic while extra regulators are allocated is refused ("Remove the extra regulators first"). The change is audited as `planChanged` and shows in the university's audit log.
2. **Super Admin bills** ("Invoices" card):
   1. **New invoice**: period, amount (more than 0, at most 2 decimals), currency (USD, PKR, SAR, AED, GBP, QAR, OMR, EUR), optional due date and notes. It is saved as a draft with the next number (`INV-000001`) and the university's current plan. The university does not see drafts.
   2. **Send**: the invoice gets today's issue date and is emailed (English and Arabic) to every University Admin and QA Director of the university who is not suspended. With nobody to send to, it is refused ("no billing contact").
   3. **Mark paid** with the date the money arrived, or **Void** a draft or sent invoice. Paid and void invoices are closed.
3. **University administrators** (QA Director, University Admin) open Administration → **Plan and billing**: plan, what it includes, renewal date, users and storage used against the limits, and sent invoices read-only. Changes and questions go to info@zircomium.com. The invoice email links to `/admin?tab=plan`. Each invoice has **Print** (phase 11): `/admin/invoices/{id}/print` lays it out for paper (issuer, billed university, number, dates, plan and period, amount, notes, a Paid or Cancelled mark), and the browser's print dialog saves it as PDF. No PDF library.
4. **Plan gates**: a page outside the plan (Outcomes, Course files, Academics, Surveys, KPIs, Audits, Governance, Vendors) shows "Not in your plan", which plans include it, the contact address and a link to `/pricing`. Dashboard quality cards are hidden. Without AI, the evaluate buttons are replaced by a note. The API refuses the same calls with `402`, so hiding a button is never the only guard.
5. **Limits**: inviting or reactivating a user beyond the plan's users, or uploading evidence beyond its storage, is refused with a message that says what to do.
6. **Public pricing** (`/pricing`, no sign-in): the three plans, what each includes, and "Ask for a quote" (an email to info@zircomium.com).

## Frontend
- Routes: `app/pricing/page.tsx` (public); the Administration tab in `app/(app)/admin`; the console page `app/platform/(console)/universities/[id]`
- Components:
  - `components/shared/plan-gate.tsx`
  - `features/auth/use-plan.ts` (`usePlan()`: the session's plan and `has(feature)`; with no session every feature is allowed, so the demo is unchanged)
  - `features/admin/components/plan-panel.tsx`
  - `features/platform/components/plan-card.tsx`, `invoices-card.tsx` (new invoice and mark paid dialogs), the plan select in `create-university-dialog.tsx` and the plan column in `universities-view.tsx`
- Gated pages: `app/(app)/{outcomes,course-files,academics,surveys,kpis,audits,governance,vendors}/page.tsx`; `features/dashboard/components/quality-cards.tsx`; evaluate buttons in `live-framework-detail.tsx` and `live-criterion-review.tsx`
- Errors shown: `plan_user_limit` in the invite dialog, `plan_storage_limit` in the upload dialog, `plan_extras_allocated`, `plan_required` and `no_billing_contact` in the console
- i18n: `lib/i18n/{en,ar}/plan.ts`, console text in `lib/i18n/{en,ar}/platform.ts`

## Backend
- Endpoints (details in `docs/API_CONTRACT.md`):
  - `GET /v1/plan` (Administer): plan, features, limits, usage, sent invoices, contact address
  - `PUT /v1/platform/universities/{id}/plan`
  - `POST /v1/platform/universities/{id}/invoices`
  - `POST /v1/platform/invoices/{id}/send`, `/paid`, `/void`
  - `GET /v1/auth/me` carries `plan` and `features`
- Gates: `require_feature(Feature.X)` in `api/app/routers/deps.py` answers `402 {"error":"plan_required"}`. Outcomes, course files and academics are gated per router, quality routes one by one (self-study stays open), `/evaluate` on frameworks and criteria needs `ai`. A public survey link of a university without `quality` answers `404`, like an unknown link. Governance and vendors (GOV-1) are gated by `require_governance`, which reads `GOVERNANCE_FEATURE` (quality today, owner decision phase 10); the public transparency page of a university without it answers `404`. To move governance to Basic, set `GOVERNANCE_FEATURE = None` in `api/app/core/plans.py` and `null` in `frontend/lib/constants.ts`: no route or screen changes. The worker does not queue AI analysis for Basic (`analysis_status` stays empty).
- Limits: `services/billing.py` `check_seat` (in invite and reactivation) and `check_storage` (in upload and new version) answer `402 plan_user_limit` / `402 plan_storage_limit`.
- Tables (migration 0011): `universities.plan`, `universities.plan_renews_on`; `invoices`; sequence `invoice_number_seq`.
- Who can change what: the plan changes only through `set_university_plan(university, plan, renews_on)`, a `SECURITY DEFINER` function that refuses unless `app.platform = 'on'` (a Super Admin session). The operator command `seed-demo` sets plans as the owner role. Invoices: Super Admin sessions do everything (`platform_all`); university sessions read only invoices that are not drafts (`tenant_reads`).
- Audit entries: `planChanged`, `invoiceCreated`, `invoiceSent`, `invoicePaid`, `invoiceVoided`, by "{name} (zircomium)", in the university's audit log.

## Data and privacy
Invoices hold amounts, dates, the plan and free-text notes written by zircomium; no personal data. The invoice email goes to the university's administrators' work addresses. Invoices are deleted with the university (`delete-university`, cascade). "Delete my data" does not touch them.

## Tests
- Backend: `api/tests/test_billing.py`: plans grow and AI matches the worker; Basic gets 402 on outcomes, course files and quality, keeps frameworks and evidence, and its public survey link answers 404; user and storage limits; the Super Admin's plan change (refused with extras), invoice draft hidden from the university, sent by email to administrators, paid, closed; other universities and faculty see nothing; a university session cannot call `set_university_plan`. `worker/tests/test_process_document.py`: AI analysis is queued only for Pro and Enterprise.
- End to end: `frontend/tests/e2e/pricing.spec.ts` (three plans, quote by email, no prices); `/pricing` is also in the route and accessibility runs.
- Stack: `frontend/scripts/stack-regulators-check.mjs`: a university created on Basic is gated (402 and the page), extras are refused until the Super Admin moves it to Pro, then an invoice goes from hidden draft to emailed, shown in Administration and paid; the audit log records all four actions.

## Known limits and next steps
- No online payment, tax lines, PDF invoice or credit notes. The email and the Administration tab are the invoice.
- A renewal date is a note; nothing happens automatically when it passes.
- Downgrading keeps data above the new limits (users, storage, Pro modules' records). The university cannot add more until it is under the limit; nothing is deleted.
- SSO is listed for Enterprise as available (AUTH-3, owner decision 2026-12-12). It is built and tested against a local stand-in provider ([sso.md](sso.md)). The pricing page still names no identity provider, and each customer's real provider is tested once, supervised, before that customer goes live.
- Plan gate: modes other than Off need `sso`. Without it (after a downgrade) discovery returns nothing, sign-in falls back to the emailed link, and the console's mode buttons are disabled with a note.
