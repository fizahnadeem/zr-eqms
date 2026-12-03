'use client'

import { useState } from 'react'
import { NativeSelect } from '@/components/shared/native-select'
import { Button } from '@/components/ui/button'
import { useImportedFrameworks } from '@/features/accreditation/use-imported-frameworks'
import { useI18n } from '@/lib/i18n/i18n-context'

interface EvidenceLinkPickerProps {
  linkedCodes: string[]
  onLink: (criterionId: string, code: string) => Promise<void> | void
}

/** Live records: link the document to a criterion of an imported framework (EVD-2: one file, many criteria). */
export function EvidenceLinkPicker({ linkedCodes, onLink }: EvidenceLinkPickerProps) {
  const { dict } = useI18n()
  const copy = dict.evidence.tags
  const { frameworks, state } = useImportedFrameworks()
  const [criterionId, setCriterionId] = useState('')
  const [busy, setBusy] = useState(false)

  if (state === 'loading') return null
  if (frameworks.length === 0) return <p className="text-sm text-muted-foreground">{copy.noFrameworks}</p>

  const criteria = frameworks.flatMap((framework) =>
    framework.criteria.map((criterion) => ({ ...criterion, label: `${framework.name} ${framework.version}` })),
  )
  const chosen = criteria.find((criterion) => criterion.id === criterionId)

  return (
    <div className="space-y-2 rounded-md border border-dashed border-border p-3">
      <label htmlFor="evidence-link-criterion" className="text-sm font-medium">
        {copy.linkTitle}
      </label>
      <div className="flex flex-wrap gap-2">
        <NativeSelect
          id="evidence-link-criterion"
          className="min-w-0 flex-1"
          value={criterionId}
          onChange={(event) => setCriterionId(event.target.value)}
        >
          <option value="">{copy.linkLabel}</option>
          {frameworks.map((framework) => (
            <optgroup key={framework.id} label={`${framework.name} ${framework.version}`}>
              {framework.criteria.map((criterion) => (
                <option key={criterion.id} value={criterion.id} disabled={linkedCodes.includes(criterion.code)}>
                  {criterion.code}: {criterion.title}
                </option>
              ))}
            </optgroup>
          ))}
        </NativeSelect>
        <Button
          size="sm"
          disabled={!chosen || busy}
          onClick={async () => {
            if (!chosen) return
            setBusy(true)
            await onLink(chosen.id, chosen.code)
            setBusy(false)
            setCriterionId('')
          }}
        >
          {copy.linkButton}
        </Button>
      </div>
    </div>
  )
}
