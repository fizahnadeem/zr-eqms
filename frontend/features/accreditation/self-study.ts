// Helpers for the self-study editor (ACC-3, phase 8). Narratives are the university's own text; none ship.
const EVIDENCE_CODE_PATTERN = /EV-\d{3}/g

export function citationCodes(content: string): string[] {
  return Array.from(new Set(content.match(EVIDENCE_CODE_PATTERN) ?? []))
}

export function countWords(content: string): number {
  return content.trim().split(/\s+/).filter(Boolean).length
}
