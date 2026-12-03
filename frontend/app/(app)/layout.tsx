import { redirect } from 'next/navigation'
import { AppShell } from '@/components/layout/app-shell'
import { SessionProvider } from '@/features/auth/session-context'
import { getSession, isAuthRequired } from '@/lib/services/session'

// Rule 3.4: with AUTH_REQUIRED every app page needs a session; the API re-checks it on every call.
export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const session = await getSession()
  if (!session && isAuthRequired()) redirect('/sign-in')

  return (
    <SessionProvider session={session}>
      <AppShell>{children}</AppShell>
    </SessionProvider>
  )
}
