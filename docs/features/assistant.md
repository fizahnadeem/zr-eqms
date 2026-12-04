# AI assistant

| | |
|---|---|
| Requirement IDs | AI-4 |
| Phase | Frontend: 1 · Backend: 8 |
| Status | Frontend: drawer that says the assistant is not available yet (the canned sample answers were removed) · Backend: not built |

## Behaviour
- The drawer is 400px wide and opens on the end side: the right in English, the left in Arabic.
- Until the backend exists it shows one line: not available yet, and it will answer from the university's own evidence with sources.
- The footer states that AI output is a draft for human review.

## Files
`components/assistant/assistant-drawer.tsx`

## Backend (not built)
Retrieval from the same university only (pgvector), with answers that must cite chunks. Document contents are untrusted, so instructions inside them are ignored (rule 3.5).
