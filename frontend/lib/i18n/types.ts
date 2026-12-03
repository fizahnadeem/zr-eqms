// Locale primitives shared by server and client code. Keep this file free of server or browser APIs.
export const LOCALES = ['en', 'ar'] as const

export type Locale = (typeof LOCALES)[number]

export const DEFAULT_LOCALE: Locale = 'en'

export const DIRECTION: Record<Locale, 'ltr' | 'rtl'> = {
  en: 'ltr',
  ar: 'rtl',
}

export const LOCALE_COOKIE = 'eqms-locale'

export function isLocale(value: string | undefined): value is Locale {
  return value === 'en' || value === 'ar'
}
