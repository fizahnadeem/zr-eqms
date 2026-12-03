'use client'

import { NativeSelect } from '@/components/shared/native-select'
import { useI18n } from '@/lib/i18n/i18n-context'
import { ROLE_IDS, type RoleId } from '@/lib/permissions'
import { setRole } from '@/lib/store/actions'
import { useEqmsStore } from '@/lib/store/eqms-store'

export function RoleSelect() {
  const { dict } = useI18n()
  const role = useEqmsStore((state) => state.role)

  return (
    <NativeSelect
      aria-label={dict.shell.topbar.roleLabel}
      className="h-8 w-auto"
      value={role}
      onChange={(event) => setRole(event.target.value as RoleId)}
    >
      {ROLE_IDS.map((id) => (
        <option key={id} value={id}>
          {dict.shell.roles[id]}
        </option>
      ))}
    </NativeSelect>
  )
}
