import { Sparkles } from 'lucide-react'
import { cn } from '@/lib/utils'

interface AiSuggestionFrameProps {
  label: string
  className?: string
  children: React.ReactNode
}

/** AI output looks different from approved content until a person approves it (5-design.md 5.1). */
export function AiSuggestionFrame({ label, className, children }: AiSuggestionFrameProps) {
  return (
    <div className={cn('space-y-3 rounded-lg border border-dashed border-brand/50 bg-brand-subtle/40 p-4', className)}>
      <p className="flex items-center gap-1.5 text-xs font-medium tracking-wide text-brand uppercase">
        <Sparkles className="size-3.5" aria-hidden="true" />
        {label}
      </p>
      {children}
    </div>
  )
}
