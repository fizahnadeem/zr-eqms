import { ar } from './ar'
import { en, type Dictionary } from './en'
import type { Locale } from './types'

export const dictionaries: Record<Locale, Dictionary> = { en, ar }

export function getDictionaryFor(locale: Locale): Dictionary {
  return dictionaries[locale]
}

// Replaces {name} placeholders in a translated string.
export function interpolate(template: string, values: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (match, key: string) =>
    key in values ? String(values[key]) : match,
  )
}
