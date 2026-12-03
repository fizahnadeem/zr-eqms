'use client'

import { useState, type FormEvent } from 'react'
import { toast } from 'sonner'
import { FormField } from '@/components/shared/form-field'
import { NativeSelect } from '@/components/shared/native-select'
import { ReadOnlyNotice } from '@/components/shared/read-only-notice'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { CRITERION_STATUSES, type CriterionStatus, type ReviewDecision } from '@/features/accreditation/types'
import { useI18n } from '@/lib/i18n/i18n-context'
import { usePermissions } from '@/lib/hooks/use-permissions'
import { reviewVerdict } from '@/lib/store/actions'

interface VerdictReviewFormProps {
  criterionId: string
  suggestedStatus: CriterionStatus
  currentStatus: CriterionStatus
  /** Live records: send the decision to the API. Returns an error message to show, or nothing on success. */
  onSubmit?: (decision: ReviewDecision, finalStatus: CriterionStatus, note: string) => Promise<string | void>
  /** Accept and reject need an AI verdict; without one only "changed" is offered. */
  decisions?: ReviewDecision[]
}

const DECISIONS: ReviewDecision[] = ['accepted', 'changed', 'rejected']

export function VerdictReviewForm({
  criterionId,
  suggestedStatus,
  currentStatus,
  onSubmit,
  decisions = DECISIONS,
}: VerdictReviewFormProps) {
  const { dict } = useI18n()
  const copy = dict.accreditation.verdict
  const { canReview } = usePermissions()
  const [decision, setDecision] = useState<ReviewDecision>(decisions[0])
  const [status, setStatus] = useState<CriterionStatus>(suggestedStatus)
  const [note, setNote] = useState('')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  if (!canReview) return <ReadOnlyNotice message={copy.readOnly} />

  const decisionLabels: Record<ReviewDecision, string> = {
    accepted: copy.accept,
    changed: copy.change,
    rejected: copy.reject,
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (decision !== 'accepted' && note.trim().length === 0) {
      setError(copy.noteRequired)
      return
    }
    const finalStatus = decision === 'accepted' ? suggestedStatus : decision === 'changed' ? status : currentStatus
    if (onSubmit) {
      setSaving(true)
      const failure = await onSubmit(decision, finalStatus, note.trim())
      setSaving(false)
      if (failure) return setError(failure)
    } else {
      reviewVerdict(criterionId, decision, finalStatus, note.trim())
    }
    setError('')
    toast.success(copy.saved)
  }

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-4">
      <fieldset className="space-y-2">
        <legend className="text-sm font-medium">{copy.decisionTitle}</legend>
        <div className="flex flex-wrap gap-2">
          {decisions.map((option) => (
            <label
              key={option}
              className="flex cursor-pointer items-center gap-2 rounded-md border border-border px-3 py-2 text-sm has-checked:border-brand has-checked:bg-brand-subtle"
            >
              <input
                type="radio"
                name="decision"
                value={option}
                checked={decision === option}
                onChange={() => setDecision(option)}
                className="accent-brand"
              />
              {decisionLabels[option]}
            </label>
          ))}
        </div>
      </fieldset>

      {decision === 'changed' && (
        <FormField id="verdict-status" label={copy.newStatus}>
          <NativeSelect id="verdict-status" value={status} onChange={(event) => setStatus(event.target.value as CriterionStatus)}>
            {CRITERION_STATUSES.map((option) => (
              <option key={option} value={option}>
                {dict.common.statuses[option]}
              </option>
            ))}
          </NativeSelect>
        </FormField>
      )}

      <FormField id="verdict-note" label={copy.note} error={error}>
        <Textarea
          id="verdict-note"
          rows={3}
          value={note}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? 'verdict-note-error' : undefined}
          onChange={(event) => setNote(event.target.value)}
        />
      </FormField>

      <Button type="submit" disabled={saving}>
        {copy.save}
      </Button>
    </form>
  )
}
