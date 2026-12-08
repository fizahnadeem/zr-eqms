'use client'

import { ArrowLeft } from 'lucide-react'
import Link from 'next/link'
import { useState } from 'react'
import { toast } from 'sonner'
import { ErrorState } from '@/components/shared/error-state'
import { FormField } from '@/components/shared/form-field'
import { NativeSelect } from '@/components/shared/native-select'
import { PageHeader } from '@/components/shared/page-header'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { platformRequest } from '@/features/platform/api'
import { InvoicesCard } from '@/features/platform/components/invoices-card'
import { PlanCard } from '@/features/platform/components/plan-card'
import { SsoCard } from '@/features/platform/components/sso-card'
import type { PlatformUniversity, Regulator, UniversityFramework } from '@/features/platform/types'
import { usePlatformData } from '@/features/platform/use-platform-data'
import { ApiError } from '@/lib/api/browser-client'
import { useI18n } from '@/lib/i18n/i18n-context'

/** REG-1: which regulators one university follows, and which of their framework versions it uses. */
export function UniversityDetail({ id }: { id: string }) {
  const { dict } = useI18n()
  const copy = dict.platform.university
  const university = usePlatformData<PlatformUniversity>(`/universities/${id}`)
  const regulators = usePlatformData<Regulator[]>('/regulators')

  if (university.failed || regulators.failed) {
    return (
      <ErrorState
        onRetry={() => {
          void university.reload()
          void regulators.reload()
        }}
      />
    )
  }
  if (!university.data || !regulators.data) {
    return <p aria-busy="true" className="text-sm text-muted-foreground">{dict.common.loading}</p>
  }

  return (
    <>
      <Link
        href="/platform/universities"
        className="mb-4 inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
      >
        <ArrowLeft aria-hidden="true" className="size-4 rtl:rotate-180" />
        {copy.back}
      </Link>
      <PageHeader title={university.data.name} description={university.data.slug} />
      <div className="grid gap-6 lg:grid-cols-2">
        <AllocationCard
          // A new key after each save re-reads the saved allocation into the form.
          key={university.data.regulators.map((r) => `${r.regulatorId}${r.isPrimary ? '*' : ''}`).join()}
          university={university.data}
          regulators={regulators.data}
          onSaved={university.replace}
        />
        <FrameworksCard university={university.data} onSaved={university.replace} />
        <PlanCard
          key={`${university.data.plan}${university.data.planRenewsOn ?? ''}`}
          university={university.data}
          onSaved={university.replace}
        />
        <InvoicesCard university={university.data} onSaved={university.replace} />
        <SsoCard university={university.data} />
      </div>
    </>
  )
}

interface CardProps {
  university: PlatformUniversity
  onSaved: (university: PlatformUniversity) => void
}

function AllocationCard({ university, regulators, onSaved }: CardProps & { regulators: Regulator[] }) {
  const { dict } = useI18n()
  const copy = dict.platform.university
  const [primary, setPrimary] = useState(university.regulators.find((r) => r.isPrimary)?.regulatorId ?? '')
  const [extras, setExtras] = useState(
    () => new Set(university.regulators.filter((r) => !r.isPrimary).map((r) => r.regulatorId)),
  )
  const [saving, setSaving] = useState(false)

  function toggle(regulatorId: string, checked: boolean) {
    setExtras((current) => {
      const next = new Set(current)
      if (checked) next.add(regulatorId)
      else next.delete(regulatorId)
      return next
    })
  }

  async function save() {
    if (!primary) return
    setSaving(true)
    try {
      const saved = await platformRequest<PlatformUniversity>(`/universities/${university.id}/regulators`, {
        method: 'PUT',
        body: { primaryRegulatorId: primary, extraRegulatorIds: [...extras].filter((id) => id !== primary) },
      })
      toast.success(copy.saved)
      onSaved(saved)
    } catch (failure) {
      toast.error(failure instanceof ApiError && failure.code === 'plan_required' ? copy.extrasNeedPlan : copy.saveFailed)
    } finally {
      setSaving(false)
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>{copy.regulatorsTitle}</h2>
        </CardTitle>
        <CardDescription>{copy.regulatorsDescription}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        <FormField id="allocation-primary" label={copy.primary}>
          <NativeSelect id="allocation-primary" value={primary} onChange={(event) => setPrimary(event.target.value)}>
            {regulators.map((regulator) => (
              <option key={regulator.id} value={regulator.id}>
                {`${regulator.name} (${regulator.region})`}
              </option>
            ))}
          </NativeSelect>
        </FormField>
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium">{copy.extras}</legend>
          <p className="text-xs text-muted-foreground">{copy.extrasHint}</p>
          <ul className="max-h-72 space-y-2 overflow-y-auto rounded-md border border-border p-3">
            {regulators
              .filter((regulator) => regulator.id !== primary)
              .map((regulator) => (
                <li key={regulator.id} className="flex items-start gap-2">
                  <Checkbox
                    id={`extra-${regulator.id}`}
                    checked={extras.has(regulator.id)}
                    onCheckedChange={(checked) => toggle(regulator.id, checked === true)}
                  />
                  <Label htmlFor={`extra-${regulator.id}`} className="font-normal leading-snug">
                    {regulator.name}
                    <span className="text-muted-foreground"> · {regulator.region}</span>
                  </Label>
                </li>
              ))}
          </ul>
        </fieldset>
        <Button onClick={() => void save()} disabled={saving || !primary}>
          {copy.save}
        </Button>
      </CardContent>
    </Card>
  )
}

function FrameworksCard({ university, onSaved }: CardProps) {
  const { dict, format } = useI18n()
  const copy = dict.platform.university
  const [busy, setBusy] = useState<string | null>(null)

  async function setActive(framework: UniversityFramework, active: boolean) {
    setBusy(framework.templateId)
    try {
      const saved = await platformRequest<PlatformUniversity>(
        `/universities/${university.id}/frameworks/${framework.templateId}`,
        { method: 'PUT', body: { active } },
      )
      toast.success(format(active ? copy.activated : copy.deactivated, { name: framework.name, version: framework.version }))
      onSaved(saved)
    } catch {
      toast.error(copy.toggleFailed)
    } finally {
      setBusy(null)
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>{copy.frameworksTitle}</h2>
        </CardTitle>
        <CardDescription>{copy.frameworksDescription}</CardDescription>
      </CardHeader>
      <CardContent>
        {university.frameworks.length === 0 ? (
          <p className="text-sm text-muted-foreground">{copy.noFrameworks}</p>
        ) : (
          <ul className="divide-y divide-border rounded-md border border-border">
            {university.frameworks.map((framework) => {
              const label = format(copy.toggleLabel, { name: framework.name, version: framework.version })
              return (
                <li key={framework.templateId} className="flex items-center justify-between gap-4 p-3 text-sm">
                  <div className="min-w-0">
                    <p className="font-medium">
                      {framework.name} <span className="font-normal text-muted-foreground">{framework.version}</span>
                    </p>
                    <p className="font-mono text-xs text-muted-foreground" dir="ltr">
                      {framework.regulatorCode}
                    </p>
                  </div>
                  <Switch
                    aria-label={label}
                    checked={framework.active}
                    disabled={busy !== null}
                    onCheckedChange={(checked) => void setActive(framework, checked)}
                  />
                </li>
              )
            })}
          </ul>
        )}
      </CardContent>
    </Card>
  )
}
