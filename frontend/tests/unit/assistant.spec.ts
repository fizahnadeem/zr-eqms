import { expect, test } from '@playwright/test'
import { assistantErrorKey } from '@/features/assistant/api'
import { ApiError } from '@/lib/api/browser-client'
import { dictionaries } from '@/lib/i18n/dictionaries'

test.describe('AI assistant and drafting (phase 11, AI-4)', () => {
  test('each failure has its own message', () => {
    expect(assistantErrorKey(new ApiError(429, 'rate_limited'))).toBe('rateLimited')
    expect(assistantErrorKey(new ApiError(504, 'assistant_timeout'))).toBe('timeout')
    expect(assistantErrorKey(new ApiError(402, 'plan_required'))).toBe('planRequired')
    expect(assistantErrorKey(new ApiError(409, 'no_marks'))).toBe('noMarks')
    expect(assistantErrorKey(new ApiError(502, 'assistant_failed'))).toBe('failed')
    expect(assistantErrorKey(new Error('boom'))).toBe('failed')
  })

  test('the assistant and its suggestions are worded in every language', () => {
    for (const dict of Object.values(dictionaries)) {
      const copy = dict.shell.assistant
      for (const key of ['ask', 'empty', 'signedOut', 'planRequired', 'noEvidence', 'unsupported', 'suggestion', 'useText', 'appendText', 'discard', 'suggestionNote', 'rejectedDraft', 'noMarks'] as const) {
        expect(copy[key], key).toBeTruthy()
      }
      expect(copy.dropped).toContain('{count}')
    }
  })
})
