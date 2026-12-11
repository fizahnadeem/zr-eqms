'use client'

import { BrandMark } from '@/components/shared/brand-mark'
import { Building2, History, LogOut, Scale } from 'lucide-react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useState } from 'react'
import { LanguageToggle } from '@/components/layout/language-toggle'
import { ThemeToggle } from '@/components/layout/theme-toggle'
import { Button } from '@/components/ui/button'
import { platformRequest } from '@/features/platform/api'
import { useI18n } from '@/lib/i18n/i18n-context'
import { cn } from '@/lib/utils'

const NAV = [
  { key: 'universities', href: '/platform/universities', icon: Building2 },
  { key: 'regulators', href: '/platform/regulators', icon: Scale },
  { key: 'activity', href: '/platform/activity', icon: History },
] as const

/** REG-1: the Super Admin console's header. It is a separate area from any university's workspace. */
export function ConsoleHeader({ adminName }: { adminName: string }) {
  const { dict, format } = useI18n()
  const copy = dict.platform
  const pathname = usePathname()
  const [signingOut, setSigningOut] = useState(false)

  async function signOut() {
    setSigningOut(true)
    try {
      await platformRequest('/auth/logout', { method: 'POST' })
    } finally {
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination
      window.location.assign('/platform/sign-in')
    }
  }

  return (
    <header className="border-b border-border bg-card">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3">
        <p className="flex items-center gap-2 font-semibold lowercase tracking-tight">
          <BrandMark className="size-6" />
          {copy.name}
        </p>
        <nav aria-label={copy.navLabel} className="order-last w-full sm:order-none sm:w-auto">
          <ul className="flex flex-wrap gap-1">
            {NAV.map((item) => {
              const active = pathname === item.href || pathname.startsWith(`${item.href}/`)
              const Icon = item.icon
              return (
                <li key={item.key}>
                  <Link
                    href={item.href}
                    aria-current={active ? 'page' : undefined}
                    className={cn(
                      'flex items-center gap-2 rounded-md px-2.5 py-1.5 text-sm transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
                      active ? 'bg-accent font-medium text-foreground' : 'text-muted-foreground hover:bg-accent/60 hover:text-foreground',
                    )}
                  >
                    <Icon aria-hidden="true" className="size-4" />
                    {copy.nav[item.key]}
                  </Link>
                </li>
              )
            })}
          </ul>
        </nav>
        <div className="ms-auto flex items-center gap-1">
          <span className="hidden text-sm text-muted-foreground md:inline">{format(copy.signedInAs, { name: adminName })}</span>
          <LanguageToggle />
          <ThemeToggle />
          <Button variant="ghost" size="sm" onClick={() => void signOut()} disabled={signingOut}>
            <LogOut aria-hidden="true" className="size-4" />
            <span className="hidden sm:inline">{copy.signOut}</span>
            <span className="sr-only sm:hidden">{copy.signOut}</span>
          </Button>
        </div>
      </div>
    </header>
  )
}
