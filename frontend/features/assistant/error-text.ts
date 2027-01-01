// What the assistant, drafting and the digest say when the API refuses: one wording for every place it is asked.
import { assistantErrorKey } from '@/features/assistant/api'
import { retryAfterText } from '@/lib/api/server-errors'
import type { Dictionary } from '@/lib/i18n/en'

type Format = (template: string, values: Record<string, string | number>) => string

/**
 * The message for a failed ask or draft. `draft` is for drafting (self-study, course report): there the text
 * the assistant reads is built from the record, so "too long" asks the person to write that part themselves.
 * A 429 with Retry-After says how many minutes to wait, rounded up.
 */
export function assistantErrorText(failure: unknown, dict: Dictionary, locale: string, format: Format, draft = false): string {
  const copy = dict.shell.assistant
  const key = assistantErrorKey(failure)
  if (key === 'rateLimited') {
    const wait = retryAfterText(dict.common.serverErrors.tryAgainIn, locale, failure, format)
    return wait ? `${copy.rateLimitedNow} ${wait}` : copy.rateLimited
  }
  if (key === 'tooLarge') return draft ? copy.tooLargeDraft : copy.tooLarge
  if (key === 'timeout') return copy.timeout
  if (key === 'planRequired') return copy.planRequired
  if (key === 'noMarks') return draft ? copy.noMarks : copy.failed
  return copy.failed
}
