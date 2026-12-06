'use client'

import { useState } from 'react'
import { toast } from 'sonner'
import { FormField } from '@/components/shared/form-field'
import { NativeSelect } from '@/components/shared/native-select'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { platformRequest } from '@/features/platform/api'
import { PLAN_CODES, type PlanCode, type PlatformUniversity } from '@/features/platform/types'
import { ApiError } from '@/lib/api/browser-client'
import { PLAN_LIMITS } from '@/lib/constants'
import { formatGb } from '@/lib/format'
import { useI18n } from '@/lib/i18n/i18n-context'

/** COM-1: the university's plan and renewal date, and what it uses of the plan's limits. */
export function PlanCard({ university, onSaved }: { university: PlatformUniversity; onSaved: (u: PlatformUniversity) => void }) {
  const { dict, format, locale } = useI18n()
  const copy = dict.platform.university
  const [plan, setPlan] = useState<PlanCode>(university.plan)
  const [renewsOn, setRenewsOn] = useState(university.planRenewsOn ?? '')
  const [saving, setSaving] = useState(false)
  const limits = PLAN_LIMITS[university.plan]

  async function save() {
    setSaving(true)
    try {
      const saved = await platformRequest<PlatformUniversity>(`/universities/${university.id}/plan`, {
        method: 'PUT',
        body: { plan, renewsOn: renewsOn || null },
      })
      toast.success(copy.planSaved)
      onSaved(saved)
    } catch (failure) {
      toast.error(failure instanceof ApiError && failure.code === 'plan_extras_allocated' ? copy.removeExtrasFirst : copy.planFailed)
    } finally {
      setSaving(false)
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>{copy.planTitle}</h2>
        </CardTitle>
        <CardDescription>{copy.planDescription}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField id="university-plan-select" label={copy.plan}>
            <NativeSelect id="university-plan-select" value={plan} onChange={(event) => setPlan(event.target.value as PlanCode)}>
              {PLAN_CODES.map((code) => (
                <option key={code} value={code}>
                  {dict.plan.names[code]}
                </option>
              ))}
            </NativeSelect>
          </FormField>
          <FormField id="university-renews" label={copy.renewsOn}>
            <Input id="university-renews" type="date" value={renewsOn} onChange={(event) => setRenewsOn(event.target.value)} />
          </FormField>
        </div>
        <Button onClick={() => void save()} disabled={saving}>
          {copy.savePlan}
        </Button>
        {university.usage && (
          <ul className="space-y-1 text-sm text-muted-foreground tabular-nums">
            <li>
              {limits.maxUsers === null
                ? format(copy.usageUsersUnlimited, { used: university.usage.users })
                : format(copy.usageUsers, { used: university.usage.users, max: limits.maxUsers })}
            </li>
            <li>{format(copy.usageStorage, { used: formatGb(university.usage.storageBytes, locale), max: limits.storageGb })}</li>
          </ul>
        )}
      </CardContent>
    </Card>
  )
}
