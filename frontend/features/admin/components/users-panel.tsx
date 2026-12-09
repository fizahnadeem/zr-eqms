'use client'

import { NativeSelect } from '@/components/shared/native-select'
import { StatusBadge } from '@/components/shared/status-badge'
import { Button } from '@/components/ui/button'
import { SCOPED_ROLES } from '@/features/admin/components/scope-dialog'
import type { AdminUser } from '@/features/admin/types'
import { formatAdminDateTime, userStatusTone } from '@/features/admin/utils'
import { formatDate } from '@/lib/format'
import { useI18n } from '@/lib/i18n/i18n-context'
import { ROLE_IDS, type RoleId } from '@/lib/permissions'

interface UsersPanelProps {
  users: AdminUser[]
  /** The signed-in administrator, who cannot change their own role or suspend themselves. */
  currentUserId: string | null
  busy?: boolean
  onRoleChange: (user: AdminUser, role: RoleId) => void
  onStatusChange: (user: AdminUser, status: 'active' | 'suspended') => void
  /** Live only: opens the access end dialog (phase 9). Without it the end date is shown, not editable. */
  onEditAccess?: (user: AdminUser) => void
  /** Live only (AUTH-3): asks to clear a person's university sign-in link. */
  onClearSso?: (user: AdminUser) => void
  /** Live only (phase 11): opens the scope dialog for a Dean or a Programme Coordinator. */
  onEditScope?: (user: AdminUser) => void
}

export function UsersPanel({
  users,
  currentUserId,
  busy = false,
  onRoleChange,
  onStatusChange,
  onEditAccess,
  onClearSso,
  onEditScope,
}: UsersPanelProps) {
  const { dict, locale, format } = useI18n()
  const copy = dict.admin.users
  const columns = copy.columns

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">{copy.description}</p>
      <div className="overflow-x-auto rounded-lg border border-border bg-card" aria-busy={busy || undefined}>
        <table className="w-full min-w-[1080px] text-sm">
          <caption className="sr-only">{dict.admin.tabs.users}</caption>
          <thead className="bg-muted/50 text-muted-foreground">
            <tr>
              <th scope="col" className="p-3 text-start font-medium">{columns.name}</th>
              <th scope="col" className="p-3 text-start font-medium">{columns.email}</th>
              <th scope="col" className="p-3 text-start font-medium">{columns.role}</th>
              <th scope="col" className="p-3 text-start font-medium">{columns.program}</th>
              <th scope="col" className="p-3 text-start font-medium">{columns.status}</th>
              <th scope="col" className="p-3 text-start font-medium">{columns.lastActive}</th>
              <th scope="col" className="p-3 text-start font-medium">{columns.accessEnds}</th>
              <th scope="col" className="p-3 text-end font-medium">{copy.access}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {users.map((user) => {
              const self = user.id === currentUserId
              const suspended = user.status === 'suspended'
              return (
                <tr key={user.id}>
                  <th scope="row" className="p-3 text-start font-medium">
                    {user.name}
                    {self && <span className="ms-2 text-xs font-normal text-muted-foreground">({copy.you})</span>}
                  </th>
                  <td className="p-3 text-muted-foreground">{user.email}</td>
                  <td className="p-3">
                    <NativeSelect
                      aria-label={`${columns.role}: ${user.name}`}
                      className="h-8 w-auto"
                      value={user.role}
                      disabled={self || busy}
                      onChange={(event) => onRoleChange(user, event.target.value as RoleId)}
                    >
                      {ROLE_IDS.map((id) => (
                        <option key={id} value={id}>
                          {dict.shell.roles[id]}
                        </option>
                      ))}
                    </NativeSelect>
                  </td>
                  <td className="p-3">{user.program}</td>
                  <td className="p-3">
                    <StatusBadge tone={userStatusTone(user.status)}>{copy.status[user.status]}</StatusBadge>
                  </td>
                  <td className="p-3">
                    <time dateTime={user.lastActive} className="tabular-nums">
                      {formatAdminDateTime(user.lastActive, locale)}
                    </time>
                  </td>
                  <td className="p-3">
                    <div className="flex flex-wrap items-center gap-2">
                      {user.accessExpired ? (
                        <StatusBadge tone="danger">{copy.accessEnded}</StatusBadge>
                      ) : (
                        <span className="tabular-nums">{user.accessExpiresOn ? formatDate(user.accessExpiresOn, locale) : copy.noEnd}</span>
                      )}
                      {onEditAccess && !self && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          disabled={busy}
                          aria-label={format(copy.changeAccessLabel, { name: user.name })}
                          onClick={() => onEditAccess(user)}
                        >
                          {copy.changeAccess}
                        </Button>
                      )}
                    </div>
                  </td>
                  <td className="space-x-2 p-3 text-end whitespace-nowrap rtl:space-x-reverse">
                    {onEditScope && SCOPED_ROLES.has(user.role) && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        disabled={busy}
                        aria-label={format(copy.scopeLabel, { name: user.name })}
                        onClick={() => onEditScope(user)}
                      >
                        {copy.scope}
                      </Button>
                    )}
                    {onClearSso && user.ssoLinked && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        disabled={busy}
                        aria-label={format(copy.clearSsoLabel, { name: user.name })}
                        onClick={() => onClearSso(user)}
                      >
                        {copy.clearSso}
                      </Button>
                    )}
                    {!self && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={busy}
                        aria-label={format(suspended ? copy.reactivateLabel : copy.suspendLabel, { name: user.name })}
                        onClick={() => onStatusChange(user, suspended ? 'active' : 'suspended')}
                      >
                        {suspended ? copy.reactivate : copy.suspend}
                      </Button>
                    )}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </div>
  )
}
