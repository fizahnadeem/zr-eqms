// Helpers for the self-study editor (ACC-3, phase 8). Narratives are the university's own text; none ship.
// Same rule as the API (services/self_study.py CITATION): EV- and 3 to 6 digits, as a whole word.
const EVIDENCE_CODE_PATTERN = /\bEV-\d{3,6}\b/g

export function citationCodes(content: string): string[] {
  return Array.from(new Set(content.match(EVIDENCE_CODE_PATTERN) ?? []))
}

export function countWords(content: string): number {
  return content.trim().split(/\s+/).filter(Boolean).length
}
