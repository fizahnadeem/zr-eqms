'use client'

import { FormField } from '@/components/shared/form-field'
import { NativeSelect } from '@/components/shared/native-select'
import { Input } from '@/components/ui/input'
import type { Person } from '@/features/governance/types'
import { useI18n } from '@/lib/i18n/i18n-context'

export interface OwnerValue {
  ownerId: string
  ownerName: string
}

/**
 * An owner is either a linked account (who may then mark actions done, and whose name is replaced if they delete
 * their data) or a typed name, such as an office. Used by actions, policies and vendors.
 */
export function OwnerField({
  id,
  people,
  value,
  onChange,
  label,
}: {
  id: string
  people: Person[]
  value: OwnerValue
  onChange: (value: OwnerValue) => void
  label?: string
}) {
  const { dict } = useI18n()
  const copy = dict.governance
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <FormField id={`${id}-account`} label={label ?? copy.ownerAccount} hint={copy.ownerAccountHint}>
        <NativeSelect
          id={`${id}-account`}
          value={value.ownerId}
          onChange={(event) => onChange({ ...value, ownerId: event.target.value })}
        >
          <option value="">{copy.ownerNone}</option>
          {people.map((person) => (
            <option key={person.id} value={person.id}>
              {person.name}
            </option>
          ))}
        </NativeSelect>
      </FormField>
      {!value.ownerId && (
        <FormField id={`${id}-name`} label={copy.ownerName}>
          <Input
            id={`${id}-name`}
            maxLength={200}
            value={value.ownerName}
            onChange={(event) => onChange({ ...value, ownerName: event.target.value })}
          />
        </FormField>
      )}
    </div>
  )
}

/** What the API takes: the account when one is picked, otherwise the typed name. */
export function ownerBody(value: OwnerValue): { ownerId: string | null; ownerName: string } {
  return value.ownerId ? { ownerId: value.ownerId, ownerName: '' } : { ownerId: null, ownerName: value.ownerName.trim() }
}

export function hasOwner(value: OwnerValue): boolean {
  return Boolean(value.ownerId || value.ownerName.trim())
}
