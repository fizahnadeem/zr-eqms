'use client'

import { useRouter } from 'next/navigation'
import { useState, type FormEvent } from 'react'
import { toast } from 'sonner'
import { FormField } from '@/components/shared/form-field'
import { NativeSelect } from '@/components/shared/native-select'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Textarea } from '@/components/ui/textarea'
import type { FindingDetail, FindingSeverity, FindingSource } from '@/features/audits/types'
import { apiRequest } from '@/lib/api/browser-client'
import { useI18n } from '@/lib/i18n/i18n-context'

const SEVERITIES: FindingSeverity[] = ['major', 'minor', 'observation']

interface RaiseFindingDialogProps {
  source: FindingSource
  sourceId: string
  sourceLabel: string
  /** Suggested wording, such as the KPI's value against its target. */
  suggestion?: string
  onOpenChange: (open: boolean) => void
  /** Called after the finding is saved; by default the finding opens in Audits and actions. */
  onRaised?: (finding: FindingDetail) => void
}

/** AUD-1 step 1: raise a finding from an audit, a KPI that missed its target, or a survey result. */
export function RaiseFindingDialog({ source, sourceId, sourceLabel, suggestion = '', onOpenChange, onRaised }: RaiseFindingDialogProps) {
  const { dict, format } = useI18n()
  const copy = dict.audits.raise
  const router = useRouter()
  const [severity, setSeverity] = useState<FindingSeverity>('minor')
  const [statement, setStatement] = useState(suggestion)
  const [error, setError] = useState<string | undefined>()
  const [busy, setBusy] = useState(false)

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!statement.trim()) return setError(copy.statementRequired)
    setBusy(true)
    try {
      const finding = await apiRequest<FindingDetail>('/findings', { method: 'POST', body: { source, sourceId, severity, statement } })
      toast.success(format(copy.raised, { code: finding.code }))
      onOpenChange(false)
      if (onRaised) onRaised(finding)
      else router.push(`/audits?finding=${finding.id}`)
    } catch {
      setError(copy.failed)
      setBusy(false)
    }
  }

  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent>
        <form onSubmit={handleSubmit} noValidate className="space-y-4">
          <DialogHeader>
            <DialogTitle>{copy.title}</DialogTitle>
            <DialogDescription>{format(copy.description, { source: dict.audits.source[source], label: sourceLabel })}</DialogDescription>
          </DialogHeader>
          <FormField id="finding-severity" label={copy.severity}>
            <NativeSelect id="finding-severity" value={severity} onChange={(event) => setSeverity(event.target.value as FindingSeverity)}>
              {SEVERITIES.map((option) => (
                <option key={option} value={option}>
                  {dict.audits.severity[option]}
                </option>
              ))}
            </NativeSelect>
          </FormField>
          <FormField id="finding-statement" label={copy.statement} error={error}>
            <Textarea
              id="finding-statement"
              rows={4}
              value={statement}
              aria-invalid={error ? true : undefined}
              onChange={(event) => {
                setStatement(event.target.value)
                setError(undefined)
              }}
            />
          </FormField>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              {copy.cancel}
            </Button>
            <Button type="submit" disabled={busy}>
              {busy ? copy.raising : copy.submit}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
