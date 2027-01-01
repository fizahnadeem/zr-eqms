'use client'

import { useState, type FormEvent } from 'react'
import { toast } from 'sonner'
import { FormField } from '@/components/shared/form-field'
import { NativeSelect } from '@/components/shared/native-select'
import { StatusBadge } from '@/components/shared/status-badge'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import {
  LEVEL_TONE,
  RISK_CATEGORIES,
  RISK_STATUSES,
  SCALE,
  riskLevel,
  type Risk,
  type RiskCategory,
  type RiskInput,
  type RiskPatch,
  type RiskStatus,
} from '@/features/audits/risks'
import { useActionOwners } from '@/features/audits/use-audits'
import { invalidField } from '@/lib/api/server-errors'
import { useI18n } from '@/lib/i18n/i18n-context'

const OTHER = '__other__'

/** RSK-1: add a risk, or edit one (status included). The owner is an account when possible, as for actions. */
export function RiskFormDialog({
  risk,
  onAdd,
  onUpdate,
  onOpenChange,
}: {
  risk: Risk | null
  onAdd: (body: RiskInput) => Promise<Risk>
  onUpdate: (id: string, body: RiskPatch) => Promise<Risk>
  onOpenChange: (open: boolean) => void
}) {
  const { dict, format } = useI18n()
  const copy = dict.audits.risks
  const form = copy.form
  const { owners, failed } = useActionOwners()
  const [title, setTitle] = useState(risk?.title ?? '')
  const [description, setDescription] = useState(risk?.description ?? '')
  const [category, setCategory] = useState<RiskCategory>(risk?.category ?? 'academic')
  const [likelihood, setLikelihood] = useState(risk?.likelihood ?? 3)
  const [impact, setImpact] = useState(risk?.impact ?? 3)
  const [owner, setOwner] = useState(risk ? (risk.ownerId ?? OTHER) : '')
  const [ownerName, setOwnerName] = useState(risk && !risk.ownerId ? risk.ownerName : '')
  const [mitigation, setMitigation] = useState(risk?.mitigation ?? '')
  const [reviewOn, setReviewOn] = useState(risk?.reviewOn ?? '')
  const [status, setStatus] = useState<RiskStatus>(risk?.status ?? 'open')
  const [error, setError] = useState<string | undefined>()
  const [titleError, setTitleError] = useState<string | undefined>()
  const [busy, setBusy] = useState(false)
  const typed = failed || owner === OTHER
  const score = likelihood * impact
  const level = riskLevel(score)

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const who = typed ? { ownerName: ownerName.trim() } : { ownerId: owner }
    setError(undefined)
    setTitleError(undefined)
    // An empty title, or one of only spaces, is refused next to the field; the API refuses it too (422 on `title`).
    if (!title.trim()) return setTitleError(form.needTitle)
    if (!(who.ownerName || who.ownerId)) return setError(form.incomplete)
    const body: RiskInput = {
      title: title.trim(),
      description: description.trim(),
      category,
      likelihood,
      impact,
      mitigation: mitigation.trim(),
      ...who,
    }
    setBusy(true)
    try {
      if (risk) {
        await onUpdate(risk.id, { ...body, status, ...(reviewOn ? { reviewOn } : { clearReviewOn: true }) })
        toast.success(format(form.saved, { code: risk.code }))
      } else {
        const added = await onAdd({ ...body, reviewOn: reviewOn || null })
        toast.success(format(form.added, { code: added.code }))
      }
      onOpenChange(false)
    } catch (failure) {
      if (invalidField(failure, 'title')) setTitleError(form.needTitle)
      else setError(form.failed)
      setBusy(false)
    }
  }

  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
        <form onSubmit={handleSubmit} noValidate className="space-y-4">
          <DialogHeader>
            <DialogTitle>{risk ? format(form.editTitle, { code: risk.code }) : form.addTitle}</DialogTitle>
            <DialogDescription>{form.description}</DialogDescription>
          </DialogHeader>
          <div className="grid gap-3 sm:grid-cols-2">
            <FormField id="risk-title" label={form.title} className="sm:col-span-2" error={titleError}>
              <Input
                id="risk-title"
                value={title}
                maxLength={300}
                aria-invalid={titleError ? true : undefined}
                aria-describedby={titleError ? 'risk-title-error' : undefined}
                onChange={(event) => setTitle(event.target.value)}
              />
            </FormField>
            <FormField id="risk-description" label={form.details} className="sm:col-span-2">
              <Textarea id="risk-description" rows={2} value={description} maxLength={4000} onChange={(event) => setDescription(event.target.value)} />
            </FormField>
            <FormField id="risk-category" label={form.category}>
              <NativeSelect id="risk-category" value={category} onChange={(event) => setCategory(event.target.value as RiskCategory)}>
                {RISK_CATEGORIES.map((value) => (
                  <option key={value} value={value}>{copy.category[value]}</option>
                ))}
              </NativeSelect>
            </FormField>
            {risk && (
              <FormField id="risk-status" label={form.status}>
                <NativeSelect id="risk-status" value={status} onChange={(event) => setStatus(event.target.value as RiskStatus)}>
                  {RISK_STATUSES.map((value) => (
                    <option key={value} value={value}>{copy.status[value]}</option>
                  ))}
                </NativeSelect>
              </FormField>
            )}
            <FormField id="risk-likelihood" label={form.likelihood}>
              <NativeSelect id="risk-likelihood" value={likelihood} onChange={(event) => setLikelihood(Number(event.target.value))}>
                {SCALE.map((value) => (
                  <option key={value} value={value}>{copy.scale.likelihood[value]}</option>
                ))}
              </NativeSelect>
            </FormField>
            <FormField id="risk-impact" label={form.impact}>
              <NativeSelect id="risk-impact" value={impact} onChange={(event) => setImpact(Number(event.target.value))}>
                {SCALE.map((value) => (
                  <option key={value} value={value}>{copy.scale.impact[value]}</option>
                ))}
              </NativeSelect>
            </FormField>
            <p className="flex items-center gap-2 text-sm sm:col-span-2" aria-live="polite">
              <StatusBadge tone={LEVEL_TONE[level]}>{copy.level[level]}</StatusBadge>
              {format(form.preview, { score, level: copy.level[level] })}
            </p>
            {failed ? (
              <FormField id="risk-owner-name" label={form.owner}>
                <Input id="risk-owner-name" value={ownerName} maxLength={200} onChange={(event) => setOwnerName(event.target.value)} />
              </FormField>
            ) : (
              <FormField id="risk-owner" label={form.owner}>
                <NativeSelect id="risk-owner" value={owner} disabled={owners === null} onChange={(event) => setOwner(event.target.value)}>
                  <option value="">{owners === null ? dict.common.loading : form.choose}</option>
                  {(owners ?? []).map((option) => (
                    <option key={option.id} value={option.id}>{option.name}</option>
                  ))}
                  {risk?.ownerId && owners && !owners.some((option) => option.id === risk.ownerId) && (
                    <option value={risk.ownerId}>{risk.ownerName}</option>
                  )}
                  <option value={OTHER}>{form.other}</option>
                </NativeSelect>
              </FormField>
            )}
            <FormField id="risk-review" label={form.reviewOn}>
              <Input id="risk-review" type="date" value={reviewOn} onChange={(event) => setReviewOn(event.target.value)} />
            </FormField>
            {!failed && owner === OTHER && (
              <FormField id="risk-owner-name" label={form.otherName} className="sm:col-span-2">
                <Input id="risk-owner-name" value={ownerName} maxLength={200} onChange={(event) => setOwnerName(event.target.value)} />
              </FormField>
            )}
            <FormField id="risk-mitigation" label={form.mitigation} className="sm:col-span-2">
              <Textarea id="risk-mitigation" rows={3} value={mitigation} maxLength={4000} onChange={(event) => setMitigation(event.target.value)} />
            </FormField>
          </div>
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <DialogFooter>
            <Button type="submit" disabled={busy}>{busy ? form.saving : form.save}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
