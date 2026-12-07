# App shell and internationalisation

| | |
|---|---|
| Requirement IDs | NFR 1.5 (English and Arabic with RTL, WCAG AA, 360px) |
| Phase | Frontend: 0–1 · Backend: n/a |
| Status | Frontend: built |

## What it includes
- **Layout**:
  - sidebar: 256px, collapsing to 64px
  - 56px top bar, which holds the university, campus and cycle switchers (persisted)
  - mobile navigation sheet
  - skip link
- **Command palette**: Ctrl+K or ⌘K opens it. It can navigate, toggle theme and language, and open the assistant.
- **Notifications**: the bell lists expiring and expired evidence and pending AI tags, each linking to its record. They are computed from the client store, so they appear in demo mode only; signed in, the bell is empty until a notifications endpoint exists (Known limits).
- **Theme**: light, dark or system (`next-themes`). Tokens from `5-design.md` live in `app/globals.css`.
- **Language**: a cookie `eqms-locale` is read on the server, so `<html lang dir>` is right on first paint. Layout uses logical CSS throughout. Sheets open on the correct side in RTL, and directional icons are mirrored.
- **States**:
  - `app/(app)/loading.tsx` (skeletons)
  - `app/(app)/error.tsx` (retry)
  - `app/not-found.tsx`
  - no sample records ship: a module without a data source shows `EmptyState` with "not connected to a data source yet"
- **AI content**: `AiSuggestionFrame` marks unapproved AI output (design 5.1). `EvidenceLink` keeps evidence one click away.

## Files
`components/layout/*`, `components/shared/*`, `lib/i18n/*`, `lib/store/*` (demo mode only: the role switcher, notifications and the modules without a backend)

## Tests
- `frontend/tests/e2e/routes.spec.ts`: every route renders in English and light, and in Arabic, dark and RTL, with no browser errors
- `frontend/tests/e2e/shell.spec.ts`
- `frontend/tests/e2e/mobile.spec.ts`: 360px, no horizontal overflow
- `frontend/tests/e2e/accessibility.spec.ts`: axe WCAG 2.1 AA in both themes and languages
- `frontend/tests/unit/i18n.spec.ts`: Arabic keys and placeholders match English

## Known limits
- Signed-in notifications: the bell reads only the demo store. A server endpoint for expiring evidence, pending tags and overdue actions is not built yet.
