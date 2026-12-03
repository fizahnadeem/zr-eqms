'use client'

import { createContext, useCallback, useContext, useMemo } from 'react'
import { useRouter } from 'next/navigation'
import { getDictionaryFor, interpolate } from './dictionaries'
import { DIRECTION, LOCALE_COOKIE, type Locale } from './types'
import type { Dictionary } from './en'

interface I18nContextValue {
  locale: Locale
  dir: 'ltr' | 'rtl'
  dict: Dictionary
  format: (template: string, values: Record<string, string | number>) => string
  setLocale: (next: Locale) => void
}

const I18nContext = createContext<I18nContextValue | null>(null)

export function I18nProvider({ locale, children }: { locale: Locale; children: React.ReactNode }) {
  const router = useRouter()

  const setLocale = useCallback(
    (next: Locale) => {
      document.cookie = `${LOCALE_COOKIE}=${next}; path=/; max-age=31536000; samesite=lax`
      router.refresh()
    },
    [router],
  )

  const value = useMemo<I18nContextValue>(
    () => ({
      locale,
      dir: DIRECTION[locale],
      dict: getDictionaryFor(locale),
      format: interpolate,
      setLocale,
    }),
    [locale, setLocale],
  )

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>
}

export function useI18n(): I18nContextValue {
  const context = useContext(I18nContext)
  if (!context) {
    throw new Error('useI18n must be used inside I18nProvider')
  }
  return context
}
