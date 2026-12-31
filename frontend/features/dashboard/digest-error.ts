// Why an AI digest could not be written, in the person's language (phase 11 QA).
import { ApiError } from '@/lib/api/browser-client'
import { isTooLarge, retryAfterText } from '@/lib/api/server-errors'
import type { Dictionary } from '@/lib/i18n/en'

type Format = (template: string, values: Record<string, string | number>) => string

/** 429: the hourly limit, with minutes to wait when the API sent Retry-After. 422 request_too_large: too many signals. */
export function digestErrorText(failure: unknown, dict: Dictionary, locale: string, format: Format): string {
  const copy = dict.dashboard.insights
  if (failure instanceof ApiError && failure.status === 429) {
    const wait = retryAfterText(dict.common.serverErrors.tryAgainIn, locale, failure, format)
    return wait ? `${copy.digestRateLimited} ${wait}` : `${copy.digestRateLimited} ${copy.digestLater}`
  }
  if (isTooLarge(failure)) return copy.digestTooLarge
  return copy.digestFailed
}
