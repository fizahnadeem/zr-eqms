# App shell and internationalisation

| | |
|---|---|
| Requirement IDs | NFR 1.5 (English and Arabic with RTL, WCAG AA, 360px) |
| Phase | Frontend: 0–1 · Backend: notifications in phase 10 |
| Status | Frontend: built · Backend: notifications built |

## What it includes
- **Layout**:
  - sidebar: 256px, collapsing to 64px
  - 56px top bar, which holds the university, campus and cycle switchers (persisted)
  - mobile navigation sheet
  - skip link
- **Command palette**: Ctrl+K or ⌘K opens it. It can navigate, toggle theme and language, and open the assistant.
- **Notifications**: the bell lists what needs attention, each item linking to its record.
  - Signed in, the API computes them for the person (`GET /v1/notifications`, `api/app/services/notifications.py`): evidence expiring within 30 days or already expired (everyone); the number of AI tag suggestions waiting (the Edit right, which decides them); corrective actions not done and past due (plans with quality operations); with governance (`GOVERNANCE_FEATURE`), meeting actions not done and past due (External Reviewers only from approved minutes) and policies whose review is due within 60 days or overdue (the Edit right). At most 20 of each kind; nothing is stored.
  - The list loads with the page and again each time the bell opens. "Mark all as read" remembers the item ids in this browser, per person (`localStorage`). An id changes when what it is about changes (a new expiry date, a new due date, a different tag count), so the item shows again.
  - In demo mode the bell is computed from the client store, as before.
- **Theme**: light, dark or system (`next-themes`). Tokens from `5-design.md` live in `app/globals.css`.
- **Language**: a cookie `eqms-locale` is read on the server, so `<html lang dir>` is right on first paint. Layout uses logical CSS throughout. Sheets open on the correct side in RTL, and directional icons are mirrored.
- **States**:
  - `app/(app)/loading.tsx` (skeletons)
  - `app/(app)/error.tsx` (retry)
  - `app/not-found.tsx`
  - no sample records ship: a module without a data source shows `EmptyState` with "not connected to a data source yet"
- **AI content**: `AiSuggestionFrame` marks unapproved AI output (design 5.1). `EvidenceLink` keeps evidence one click away.

## Brand and page security (phase 11)
- **Logo**: `components/shared/brand-mark.tsx` draws the zircomium mark in the current text colour (near-black in light mode, white in dark). It sits next to the product name in the sidebar (alone when collapsed), the mobile menu, the sign-in and console sign-in pages, the console header, the pricing page and the invoice and course-file print headers. Favicons (`public/icon.svg`, the 32px light and dark PNGs) and `apple-icon.png` use the same shape.
- **Content-Security-Policy**: `proxy.ts` gives every page a fresh nonce; the root layout passes it to the theme script. Details in `docs/security/security-review-2026-12.md` (phase 11 hardening addendum).

## Files
`components/layout/*` (`notifications-menu.tsx`: live and demo sources), `components/shared/*`, `features/notifications/*`, `lib/i18n/*`, `lib/store/*` (demo mode only: the role switcher, demo notifications and the modules without a backend)

API: `api/app/routers/notifications.py`, `api/app/services/notifications.py`, `api/app/schemas/notifications.py`, `api/app/core/windows.py` (the 30-day window)

## Tests
- `frontend/tests/e2e/routes.spec.ts`: every route renders in English and light, and in Arabic, dark and RTL, with no browser errors
- `frontend/tests/e2e/shell.spec.ts`
- `frontend/tests/e2e/mobile.spec.ts`: 360px, no horizontal overflow
- `frontend/tests/e2e/accessibility.spec.ts`: axe WCAG 2.1 AA in both themes and languages
- `frontend/tests/unit/i18n.spec.ts`: Arabic keys and placeholders match English
- `frontend/tests/unit/notifications.spec.ts`: each kind becomes a sentence and a link; read ids hide items until they change
- `api/tests/test_notifications.py`: what shows for whom (Edit right, plan), another university sees nothing, signed out gets 401

## Known limits
- Read state lives in the browser: another browser or device shows the same items as unread.
- The bell does not refresh on its own while closed; opening it reloads.
