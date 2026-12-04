'use client'

import { Search, Sparkles } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useSession } from '@/features/auth/session-context'
import { useI18n } from '@/lib/i18n/i18n-context'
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
  const session = useSession()

  return (
    <header className="sticky top-0 z-30 flex h-14 items-center gap-2 border-b border-border bg-background px-4 sm:px-6">
      <MobileNav />
      {/* Signed in: the person's university. Demo mode has no university. */}
      {session && (
        <p className="hidden min-w-0 truncate text-sm font-medium lg:block" title={dict.shell.topbar.university}>
          {session.universityName}
        </p>
      )}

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
