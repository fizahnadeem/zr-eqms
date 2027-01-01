import type { AssistantReply, DraftRequest } from '@/features/assistant/types'
import { ApiError, apiRequest } from '@/lib/api/browser-client'

export function askAssistant(question: string, locale: 'en' | 'ar') {
  return apiRequest<AssistantReply>('/assistant/ask', { method: 'POST', body: { question, locale } })
}

export function draftWithAi(request: DraftRequest) {
  return apiRequest<AssistantReply>('/assistant/draft', { method: 'POST', body: request })
}

type ErrorKey = 'rateLimited' | 'timeout' | 'planRequired' | 'noMarks' | 'tooLarge' | 'failed'

/** Which message explains a failed call. */
export function assistantErrorKey(failure: unknown): ErrorKey {
  if (!(failure instanceof ApiError)) return 'failed'
  if (failure.status === 429) return 'rateLimited'
  if (failure.status === 504) return 'timeout'
  if (failure.status === 402) return 'planRequired'
  if (failure.code === 'no_marks') return 'noMarks'
  if (failure.code === 'request_too_large') return 'tooLarge'
  return 'failed'
}
