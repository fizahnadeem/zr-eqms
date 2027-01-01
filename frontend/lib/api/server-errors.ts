// Phase 11 QA: error codes the API added, read in one place so each screen words them the same way.
import { ApiError } from '@/lib/api/browser-client'

/** Plural forms the "try again in N minutes" copy has (Arabic uses all of them, English one and other). */
export type MinutePlural = 'one' | 'two' | 'few' | 'many' | 'other'

/** Minutes to wait before trying again, rounded up; null when the failure is not a 429 with Retry-After. */
export function retryAfterMinutes(failure: unknown): number | null {
  if (!(failure instanceof ApiError) || failure.status !== 429 || failure.retryAfter === null) return null
  return Math.max(1, Math.ceil(failure.retryAfter / 60))
}

/** "Try again in N minutes" in the person's language, or '' when the API said nothing about when. */
export function retryAfterText(
  copy: Record<MinutePlural, string>,
  locale: string,
  failure: unknown,
  format: (template: string, values: Record<string, string | number>) => string,
): string {
  const minutes = retryAfterMinutes(failure)
  if (minutes === null) return ''
  const form = new Intl.PluralRules(locale === 'ar' ? 'ar' : 'en').select(minutes) as MinutePlural | 'zero'
  return format(copy[form === 'zero' ? 'other' : form], { minutes })
}

/** The API's error code, when the failure came from it. */
export function errorCode(failure: unknown): string | null {
  return failure instanceof ApiError ? failure.code : null
}

/** 422 request_too_large: the text sent to the assistant was longer than the API accepts. */
export function isTooLarge(failure: unknown): boolean {
  return errorCode(failure) === 'request_too_large'
}

/** 404 not_found on an action: the record is outside the person's scope, or no longer exists. */
export function isOutOfScope(failure: unknown): boolean {
  return failure instanceof ApiError && failure.status === 404 && failure.code === 'not_found'
}

/**
 * 422 that names `field`: the API refused its value (a blank or whitespace-only name, title or note). A nested field
 * such as `steps.0.name` counts for `steps`. Text that is too long is a different refusal (request_too_large).
 */
export function invalidField(failure: unknown, field: string): boolean {
  if (!(failure instanceof ApiError) || failure.status !== 422 || failure.code === 'request_too_large') return false
  return failure.fields.some((name) => name === field || name.startsWith(`${field}.`))
}
