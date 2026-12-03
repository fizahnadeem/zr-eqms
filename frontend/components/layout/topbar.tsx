'use client'

import { Search, Sparkles } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { NativeSelect } from '@/components/shared/native-select'
import { useSession } from '@/features/auth/session-context'
import { useI18n } from '@/lib/i18n/i18n-context'
import { CAMPUSES, CYCLES, UNIVERSITIES } from '@/lib/org'
import { setOrg } from '@/lib/store/actions'
import { useEqmsStore } from '@/lib/store/eqms-store'
import { LanguageToggle } from './language-toggle'
import { MobileNav } from './mobile-nav'
import { NotificationsMenu } from './notifications-menu'
import { RoleSelect } from './role-select'
import { ThemeToggle } from './theme-toggle'
import { UserMenu } from './user-menu'

interface TopbarProps {
  onOpenPalette: () => void
  onOpenAssistant: () => void
}

export function Topbar({ onOpenPalette, onOpenAssistant }: TopbarProps) {
  const { dict } = useI18n()
  const { university, campus, cycle } = useEqmsStore((state) => state.org)
  const session = useSession()

  return (
    <header className="sticky top-0 z-30 flex h-14 items-center gap-2 border-b border-border bg-background px-4 sm:px-6">
      <MobileNav />
      <div className="hidden min-w-0 items-center gap-2 lg:flex">
        <NativeSelect
          aria-label={dict.shell.topbar.university}
          className="h-8 w-auto max-w-52"
          value={university}
          onChange={(event) => setOrg({ university: event.target.value })}
        >
          {UNIVERSITIES.map((name) => (
            <option key={name} value={name}>
              {name}
            </option>
          ))}
        </NativeSelect>
        <NativeSelect
          aria-label={dict.shell.topbar.campus}
          className="h-8 w-auto max-w-40"
          value={campus}
          onChange={(event) => setOrg({ campus: event.target.value })}
        >
          {CAMPUSES.map((name) => (
            <option key={name} value={name}>
              {name}
            </option>
          ))}
        </NativeSelect>
        <NativeSelect
          aria-label={dict.shell.topbar.cycle}
          className="h-8 w-auto"
          value={cycle}
          onChange={(event) => setOrg({ cycle: event.target.value })}
        >
          {CYCLES.map((name) => (
            <option key={name} value={name}>
              {name}
            </option>
          ))}
        </NativeSelect>
      </div>

      <div className="ms-auto flex items-center gap-1 sm:gap-2">
        <Button variant="outline" size="sm" onClick={onOpenPalette}>
          <Search className="size-4" aria-hidden="true" />
          <span className="sr-only sm:not-sr-only">{dict.shell.topbar.paletteShortcut}</span>
          <kbd aria-hidden="true" className="ms-2 hidden rounded-sm border border-border px-1 font-mono text-[10px] text-muted-foreground xl:inline">
            Ctrl K
          </kbd>
        </Button>
        <Button variant="ghost" size="sm" onClick={onOpenAssistant}>
          <Sparkles className="size-4" aria-hidden="true" />
          <span className="sr-only md:not-sr-only">{dict.shell.topbar.assistant}</span>
        </Button>
        <NotificationsMenu />
        <LanguageToggle />
        <ThemeToggle />
        {session ? (
          <UserMenu session={session} />
        ) : (
          <div className="hidden md:block">
            <RoleSelect />
          </div>
        )}
      </div>
    </header>
  )
}
