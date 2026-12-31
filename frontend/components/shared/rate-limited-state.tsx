import { buttonVariants } from '@/components/ui/button'
import type { Dictionary } from '@/lib/i18n/en'

interface RateLimitedStateProps {
  dict: Dictionary
  /** The page to load again: the same public link the visitor opened. */
  retryHref: string
}

/**
 * Public pages when the API answers 429 (its per-address limit): "try again later", not "not found", so a busy
 * network never looks like a missing page. Server component; direction comes from the root layout's dir.
 */
export function RateLimitedState({ dict, retryHref }: RateLimitedStateProps) {
  const copy = dict.common.rateLimited
  return (
    <main className="flex min-h-dvh items-center justify-center bg-background px-4 text-foreground">
      <div role="alert" className="max-w-md space-y-4 text-center">
        <h1 className="text-2xl font-semibold tracking-tight">{copy.title}</h1>
        <p className="text-sm text-pretty text-muted-foreground">{copy.body}</p>
        {/* A full reload (not client navigation), so the server asks the API again. */}
        <a href={retryHref} className={buttonVariants({ variant: 'outline' })}>
          {copy.retry}
        </a>
      </div>
    </main>
  )
}
