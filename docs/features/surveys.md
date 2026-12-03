# Surveys

| | |
|---|---|
| Requirement IDs | SUR-1 |
| Phase | Frontend: 1 · Backend: 8 |
| Status | Frontend: builder, distribution, responses and public form built · Backend: response endpoint validates but does not store |
| Owner roles | Build: editor roles. Respond: students, alumni, employers via public link. |

## User flows
1. **Staff** (`/surveys`):
   - a builder with a live preview
   - distribution statistics by channel
   - responses with themes
2. **Respondents** (`/respond/[token]`):
   - a mobile-first form in English, Arabic or Urdu, laid out right-to-left for Arabic and Urdu
   - required-answer checks
   - closed surveys refuse answers
3. **API**: `POST /api/surveys/{token}/responses` validates answers with zod. It returns 201, 404 for an unknown or closed survey, and 422 with the failing fields.

## Files
`features/surveys/*`, `app/respond/[token]/page.tsx`, `app/api/surveys/[token]/responses/route.ts`

## Backend (not built)
Store Response rows with no respondent identity. Add per-question analysis and theme extraction (AI, citing the responses it drew from). Rate-limit the public endpoint.

## Tests
End to end: `frontend/tests/e2e/surveys.spec.ts`
