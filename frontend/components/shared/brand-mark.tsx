import { cn } from '@/lib/utils'

/**
 * The zircomium mark. It draws in the current text colour, so it is near-black (#111) on light surfaces and white on
 * dark ones, matching the two supplied files (zircomium-mark-black.svg, zircomium-mark-white.svg). Decorative: the
 * product name next to it is the accessible label.
 */
export function BrandMark({ className }: { className?: string }) {
  return (
    <svg viewBox="20 20 60 60" aria-hidden="true" focusable="false" className={cn('size-5 shrink-0 text-foreground', className)}>
      <polygon points="20,20 72,20 80,28 80,36 44,64 80,64 80,80 28,80 20,72 20,64 56,36 20,36" fill="currentColor" />
    </svg>
  )
}
