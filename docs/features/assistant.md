# AI assistant

| | |
|---|---|
| Requirement IDs | AI-4 |
| Phase | Frontend: 1 (canned answers) · Backend: 5 onwards |
| Status | Frontend: drawer with suggested questions and sourced answers · Backend: not built |

## Behaviour
- The drawer is 400px wide and opens on the end side: the right in English, the left in Arabic.
- Each answer sits in an "AI suggestion" frame and lists its sources as evidence links.
- The footer states that AI output is a draft for human review.

## Files
`components/assistant/*`, `features/assistant/data.ts`

## Backend (not built)
Retrieval from the same university only (pgvector), with answers that must cite chunks. Document contents are untrusted, so instructions inside them are ignored (rule 3.5).
