import type { Locale } from './i18n/types'

// Latin digits keep mock metrics comparable across languages.
function intlLocale(locale: Locale): string {
  return locale === 'ar' ? 'ar-u-nu-latn' : 'en-US'
}

export function formatNumber(value: number, locale: Locale, options?: Intl.NumberFormatOptions): string {
  return new Intl.NumberFormat(intlLocale(locale), options).format(value)
}

export function formatPercent(value: number, locale: Locale): string {
  return formatNumber(value / 100, locale, { style: 'percent', maximumFractionDigits: 0 })
}

export function formatDate(isoDate: string, locale: Locale): string {
  return new Intl.DateTimeFormat(intlLocale(locale), {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(`${isoDate}T00:00:00Z`))
}

export function formatDateTime(isoDateTime: string, locale: Locale): string {
  return new Intl.DateTimeFormat(intlLocale(locale), {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'UTC',
  }).format(new Date(isoDateTime))
}

// Whole days from `from` to `to` (both YYYY-MM-DD). Negative when `to` is earlier.
export function daysBetween(from: string, to: string): number {
  const msPerDay = 86_400_000
  return Math.round(
    (new Date(`${to}T00:00:00Z`).getTime() - new Date(`${from}T00:00:00Z`).getTime()) / msPerDay,
  )
}

/** An invoice amount (the API sends it as a decimal string, e.g. "1250.50") in its currency. */
export function formatMoney(amount: string, currency: string, locale: Locale): string {
  return formatNumber(Number(amount), locale, { style: 'currency', currency, minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

/** Bytes as gigabytes with one decimal, for plan usage. */
export function formatGb(bytes: number, locale: Locale): string {
  return formatNumber(bytes / 1024 ** 3, locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 })
}
