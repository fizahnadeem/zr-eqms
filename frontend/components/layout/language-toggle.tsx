'use client'

import { Languages } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useI18n } from '@/lib/i18n/i18n-context'

export function LanguageToggle() {
  const { locale, setLocale, dict } = useI18n()
  const nextLocale = locale === 'en' ? 'ar' : 'en'
  const targetLabel = locale === 'en' ? dict.shell.topbar.switchToArabic : dict.shell.topbar.switchToEnglish

  return (
    <Button
      variant="ghost"
      size="sm"
      onClick={() => setLocale(nextLocale)}
      aria-label={`${dict.shell.topbar.language}: ${targetLabel}`}
      lang={nextLocale}
    >
      <Languages className="size-4" aria-hidden="true" />
      <span className="hidden sm:inline">{targetLabel}</span>
    </Button>
  )
}
