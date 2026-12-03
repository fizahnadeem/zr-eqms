'use client'

import { LogOut, UserRound } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import type { SessionUser } from '@/features/auth/types'
import { apiRequest } from '@/lib/api/browser-client'
import { useI18n } from '@/lib/i18n/i18n-context'

/** Signed-in account: who you are, your role, and sign out (AUTH-1). Replaces the demo role switcher. */
export function UserMenu({ session }: { session: SessionUser }) {
  const { dict, format } = useI18n()
  const copy = dict.shell.topbar
  const [signingOut, setSigningOut] = useState(false)

  async function signOut() {
    setSigningOut(true)
    try {
      await apiRequest('/auth/logout', { method: 'POST' })
      // A full page load on purpose: it drops every in-memory trace of the previous session (store, CSRF token).
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination
      window.location.assign('/sign-in')
    } catch {
      setSigningOut(false)
      toast.error(copy.signOutFailed)
    }
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={<Button variant="ghost" size="sm" aria-label={format(copy.account, { name: session.name })} />}
      >
        <UserRound className="size-4" aria-hidden="true" />
        <span className="hidden max-w-32 truncate md:inline">{session.name}</span>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-56">
        <DropdownMenuGroup>
          <DropdownMenuLabel>
            <span className="block font-medium text-foreground">{session.name}</span>
            <span className="block text-xs">{format(copy.signedInAs, { email: session.email })}</span>
            <span className="block text-xs">
              {dict.shell.roles[session.role]} · {session.universityName}
            </span>
          </DropdownMenuLabel>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem disabled={signingOut} onClick={() => void signOut()}>
          <LogOut className="size-4" aria-hidden="true" />
          {copy.signOut}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
