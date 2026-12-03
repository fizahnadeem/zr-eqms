import { cookies } from 'next/headers'
import { getDictionaryFor } from './dictionaries'
import { DEFAULT_LOCALE, LOCALE_COOKIE, isLocale, type Locale } from './types'

// Reads the locale cookie so server components and the root layout render the right language and direction.
export async function getServerLocale(): Promise<Locale> {
  const cookieStore = await cookies()
  const value = cookieStore.get(LOCALE_COOKIE)?.value
  return isLocale(value) ? value : DEFAULT_LOCALE
}

export async function getServerDictionary() {
  const locale = await getServerLocale()
  return { locale, dict: getDictionaryFor(locale) }
}
