import type { LocalizedText, SurveyLocale } from './types'

// Falls back to English when a translation is missing.
export function pickLocalized(text: LocalizedText, locale: SurveyLocale): string {
  return text[locale] ?? text.en
}
