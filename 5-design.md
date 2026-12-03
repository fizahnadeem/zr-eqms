# 5. Design

## 5.1 Principles
Calm, precise, premium. Evidence is always one click from a claim. AI suggestions look different from approved content.

## 5.2 Brand
Lowercase "zircomium" wordmark with a small "EQMS" label. Use the official logo; do not invent a symbol.

## 5.3 Color tokens (base is official; others proposed)
| Token | Light | Dark |
|---|---|---|
| background | #FAFAF9 | #101113 |
| surface | #FFFFFF | #17191C |
| border | #E4E4E2 | #26282B |
| text | #101113 | #F4F4F3 |
| muted text | #5F6368 | #A1A5AB |
| accent | #0F766E | #2DD4BF |
| success | #15803D | #4ADE80 |
| warning | #B45309 | #FBBF24 |
| danger | #B91C1C | #F87171 |

## 5.4 Type
Geist, IBM Plex Sans Arabic, Geist Mono. Sizes 12, 14, 16, 20, 24, 32. Weights 400, 500, 600.

## 5.5 Layout
4px grid, 8px radius, 1px borders, minimal shadow. Sidebar 256px (64px collapsed), top bar 56px, AI drawer 400px. Breakpoints 360, 768, 1024, 1440.

## 5.6 Key screens
| Screen | Content |
|---|---|
| Dashboard | Readiness, attention list, trends, deadlines |
| Criterion review | Criterion, verdict, highlighted quote in source, accept/change/reject |
| Evidence library | Table, upload, processing status, expiry |
| Standards | Tree with status per criterion |
| Outcomes | Mapping matrix, attainment heatmap |
| Actions | Board and closing-the-loop timeline |

## 5.7 Verdict states
Met (success), Partly met (warning), Missing (danger), Unclear (neutral). Always icon plus label.

## 5.8 Interaction
150-200ms motion with reduced-motion support; skeleton loading; helpful empty states; confirm destructive actions; keyboard shortcuts; command palette.

## 5.9 Writing
Plain, direct, no hype. Label sample data. Say "AI suggestion" until a person approves.

## 5.10 Accessibility
WCAG AA contrast, visible focus, labeled controls, full RTL mirroring.
