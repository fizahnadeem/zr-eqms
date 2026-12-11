'use client'

import { ThemeProvider } from 'next-themes'
import { Toaster } from '@/components/ui/sonner'
import { TooltipProvider } from '@/components/ui/tooltip'
import { I18nProvider } from '@/lib/i18n/i18n-context'
import type { Locale } from '@/lib/i18n/types'

interface AppProvidersProps {
  locale: Locale
  /** The Content-Security-Policy nonce for the theme script (proxy.ts). */
  nonce?: string
  children: React.ReactNode
}

export function AppProviders({ locale, nonce, children }: AppProvidersProps) {
  return (
    <ThemeProvider nonce={nonce} attribute="class" defaultTheme="system" enableSystem disableTransitionOnChange>
      <I18nProvider locale={locale}>
        <TooltipProvider>
          {children}
          <Toaster />
        </TooltipProvider>
      </I18nProvider>
    </ThemeProvider>
  )
}
