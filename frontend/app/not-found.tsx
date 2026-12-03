import Link from 'next/link'
import { buttonVariants } from '@/components/ui/button'
import { getServerDictionary } from '@/lib/i18n/server'

export default async function NotFound() {
  const { dict } = await getServerDictionary()
  return (
    <main className="flex min-h-dvh items-center justify-center px-4">
      <div className="max-w-md space-y-4 text-center">
        <h1 className="text-2xl font-semibold tracking-tight">{dict.common.notFound.title}</h1>
        <p className="text-sm text-muted-foreground">{dict.common.notFound.body}</p>
        <Link href="/dashboard" className={buttonVariants({ variant: 'outline' })}>
          {dict.common.placeholder.backToDashboard}
        </Link>
      </div>
    </main>
  )
}
