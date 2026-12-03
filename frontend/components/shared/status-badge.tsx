import type { LucideIcon } from 'lucide-react'
import { cn } from '@/lib/utils'

const TONE_CLASSES = {
  success: 'bg-success-subtle text-success',
  warning: 'bg-warning-subtle text-warning',
  danger: 'bg-destructive-subtle text-destructive',
  brand: 'bg-brand-subtle text-brand',
  neutral: 'bg-muted text-muted-foreground',
} as const

export type StatusTone = keyof typeof TONE_CLASSES

interface StatusBadgeProps {
  tone: StatusTone
  icon?: LucideIcon
  children: React.ReactNode
}

export function StatusBadge({ tone, icon: Icon, children }: StatusBadgeProps) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-sm px-2 py-0.5 text-xs font-medium whitespace-nowrap',
        TONE_CLASSES[tone],
      )}
    >
      {Icon && <Icon className="size-3.5 shrink-0" aria-hidden="true" />}
      {children}
    </span>
  )
}
