/** AI-4 (phase 11): what POST /v1/assistant/ask and /v1/assistant/draft return. Never stored. */
export interface AssistantSource {
  code: string
  label: string
  quote: string
}

export type AssistantStatus = 'answered' | 'drafted' | 'no_evidence' | 'unsupported' | 'rejected'

export interface AssistantReply {
  status: AssistantStatus
  text: string
  sources: AssistantSource[]
  dropped: number
  model: string
  suggestion: true
}

export type DraftRequest =
  | { kind: 'selfStudy'; criterionId: string; locale: 'en' | 'ar' }
  | { kind: 'courseReport'; courseId: string; locale: 'en' | 'ar' }
