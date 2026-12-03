'use client'

import { Monitor, Moon, Sun } from 'lucide-react'
import { useTheme } from 'next-themes'
import { useSyncExternalStore } from 'react'
import { Button } from '@/components/ui/button'
import { useI18n } from '@/lib/i18n/i18n-context'

type ThemeChoice = 'light' | 'dark' | 'system'

const NEXT_THEME: Record<ThemeChoice, ThemeChoice> = { light: 'dark', dark: 'system', system: 'light' }
function subscribeNever() {
  return () => {}
}

const THEME_ICON = { light: Sun, dark: Moon, system: Monitor } as const

export function ThemeToggle() {
  const { dict } = useI18n()
  const { theme, setTheme } = useTheme()
  // The stored theme is unknown on the server, so the icon only reflects it after hydration.
  const mounted = useSyncExternalStore(subscribeNever, () => true, () => false)

  const current: ThemeChoice = mounted && (theme === 'light' || theme === 'dark') ? theme : 'system'
  const labels: Record<ThemeChoice, string> = {
    light: dict.shell.topbar.themeLight,
    dark: dict.shell.topbar.themeDark,
    system: dict.shell.topbar.themeSystem,
  }
  const Icon = THEME_ICON[current]

  return (
    <Button
      variant="ghost"
      size="icon"
      onClick={() => setTheme(NEXT_THEME[current])}
      aria-label={`${dict.shell.topbar.theme}: ${labels[current]}`}
      title={`${dict.shell.topbar.theme}: ${labels[current]}`}
    >
      <Icon className="size-4" aria-hidden="true" />
    </Button>
  )
}
