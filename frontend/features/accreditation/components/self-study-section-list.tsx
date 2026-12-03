'use client'

import type { Criterion, SelfStudySection } from '@/features/accreditation/types'
import { useI18n } from '@/lib/i18n/i18n-context'
import { cn } from '@/lib/utils'

interface SelfStudySectionListProps {
  criteria: Criterion[]
  sections: Record<string, SelfStudySection>
  selectedKey: string
  onSelect: (key: string) => void
}

export function SelfStudySectionList({ criteria, sections, selectedKey, onSelect }: SelfStudySectionListProps) {
  const { dict } = useI18n()
  const copy = dict.accreditation.selfStudy

  return (
    <div className="space-y-3">
      <h3 className="font-medium">{copy.sections}</h3>
      <ul className="space-y-1">
        {criteria.map((criterion) => {
          const isSelected = criterion.id === selectedKey
          const approved = sections[criterion.id]?.status === 'approved'
          return (
            <li key={criterion.id}>
              <button
                type="button"
                aria-pressed={isSelected}
                onClick={() => onSelect(criterion.id)}
                className={cn(
                  'w-full rounded-md px-3 py-2 text-start text-sm transition-colors focus-visible:outline-2 focus-visible:outline-ring',
                  isSelected ? 'bg-muted font-medium text-foreground' : 'text-muted-foreground hover:bg-muted/60',
                )}
              >
                <span className="block font-mono text-xs">{criterion.id}</span>
                <span className="block truncate">{criterion.title}</span>
                <span className={cn('block text-xs', approved && 'text-success')}>
                  {approved ? copy.statusApproved : copy.statusDraft}
                </span>
              </button>
            </li>
          )
        })}
      </ul>
    </div>
  )
}
