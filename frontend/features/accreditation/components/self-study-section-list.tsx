'use client'

import type { LiveCriterion } from '@/features/accreditation/live-types'
import type { SelfStudySummary } from '@/features/accreditation/use-self-study'
import { useI18n } from '@/lib/i18n/i18n-context'
import { cn } from '@/lib/utils'

interface SelfStudySectionListProps {
  criteria: LiveCriterion[]
  summaries: SelfStudySummary[]
  selectedId: string
  onSelect: (id: string) => void
}

export function SelfStudySectionList({ criteria, summaries, selectedId, onSelect }: SelfStudySectionListProps) {
  const { dict } = useI18n()
  const copy = dict.accreditation.selfStudy

  return (
    <nav aria-label={copy.sections} className="space-y-3">
      <h3 className="font-medium">{copy.sections}</h3>
      <ul className="max-h-[32rem] space-y-1 overflow-y-auto">
        {criteria.map((criterion) => {
          const status = summaries.find((summary) => summary.criterionId === criterion.id)?.status
          return (
            <li key={criterion.id}>
              <button
                type="button"
                aria-pressed={criterion.id === selectedId}
                onClick={() => onSelect(criterion.id)}
                className={cn(
                  'w-full rounded-md px-3 py-2 text-start text-sm transition-colors focus-visible:outline-2 focus-visible:outline-ring',
                  criterion.id === selectedId ? 'bg-muted font-medium text-foreground' : 'text-muted-foreground hover:bg-muted/60',
                )}
              >
                <span className="block font-mono text-xs">{criterion.code}</span>
                <span className="block truncate">{criterion.title}</span>
                <span className={cn('block text-xs', status === 'approved' && 'text-success')}>
                  {status === 'approved' ? copy.statusApproved : status === 'draft' ? copy.statusDraft : copy.statusEmpty}
                </span>
              </button>
            </li>
          )
        })}
      </ul>
    </nav>
  )
}
