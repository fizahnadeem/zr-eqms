'use client'

import { FormField } from '@/components/shared/form-field'
import { NativeSelect } from '@/components/shared/native-select'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  DEFAULT_EVIDENCE_QUERY,
  hasActiveFilters,
  type EvidenceQuery,
  type ExpiryFilter,
} from '@/features/evidence/filter'
import { EVIDENCE_TYPES, type EvidenceType } from '@/features/evidence/types'
import { useI18n } from '@/lib/i18n/i18n-context'

const EXPIRY_FILTERS: ExpiryFilter[] = ['all', 'expiring', 'expired', 'none']

interface EvidenceFilterBarProps {
  query: EvidenceQuery
  programs: string[]
  onChange: (next: EvidenceQuery) => void
}

export function EvidenceFilterBar({ query, programs, onChange }: EvidenceFilterBarProps) {
  const { dict } = useI18n()
  const copy = dict.evidence.filters
  const expiryLabels: Record<ExpiryFilter, string> = {
    all: copy.expiryAll,
    expiring: copy.expiringSoon,
    expired: copy.expired,
    none: copy.noExpiry,
  }

  return (
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-[minmax(0,2fr)_repeat(4,minmax(0,1fr))_auto] xl:items-end">
      <FormField id="evidence-search" label={copy.search}>
        <Input
          id="evidence-search"
          type="search"
          value={query.search}
          onChange={(event) => onChange({ ...query, search: event.target.value })}
        />
      </FormField>

      <FormField id="evidence-filter-type" label={copy.type}>
        <NativeSelect
          id="evidence-filter-type"
          value={query.type}
          onChange={(event) => onChange({ ...query, type: event.target.value as EvidenceType | 'all' })}
        >
          <option value="all">{copy.all}</option>
          {EVIDENCE_TYPES.map((type) => (
            <option key={type} value={type}>
              {dict.evidence.types[type]}
            </option>
          ))}
        </NativeSelect>
      </FormField>

      <FormField id="evidence-filter-program" label={copy.program}>
        <NativeSelect
          id="evidence-filter-program"
          value={query.program}
          onChange={(event) => onChange({ ...query, program: event.target.value })}
        >
          <option value="all">{copy.all}</option>
          {programs.map((program) => (
            <option key={program} value={program}>
              {program}
            </option>
          ))}
        </NativeSelect>
      </FormField>

      <FormField id="evidence-filter-expiry" label={copy.expiry}>
        <NativeSelect
          id="evidence-filter-expiry"
          value={query.expiry}
          onChange={(event) => onChange({ ...query, expiry: event.target.value as ExpiryFilter })}
        >
          {EXPIRY_FILTERS.map((option) => (
            <option key={option} value={option}>
              {expiryLabels[option]}
            </option>
          ))}
        </NativeSelect>
      </FormField>

      <FormField id="evidence-filter-tags" label={copy.tagStatus}>
        <NativeSelect
          id="evidence-filter-tags"
          value={query.pendingOnly ? 'pending' : 'all'}
          onChange={(event) => onChange({ ...query, pendingOnly: event.target.value === 'pending' })}
        >
          <option value="all">{copy.all}</option>
          <option value="pending">{copy.tagsPending}</option>
        </NativeSelect>
      </FormField>

      <Button variant="ghost" onClick={() => onChange(DEFAULT_EVIDENCE_QUERY)} disabled={!hasActiveFilters(query)}>
        {copy.clear}
      </Button>
    </div>
  )
}
