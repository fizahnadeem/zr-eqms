'use client'

import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { ReadOnlyNotice } from '@/components/shared/read-only-notice'
import { Button } from '@/components/ui/button'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { AccessEndDialog } from '@/features/admin/components/access-end-dialog'
import { AuditLogPanel } from '@/features/admin/components/audit-log-panel'
import { ClearSsoDialog } from '@/features/admin/components/clear-sso-dialog'
import { CollegesPanel } from '@/features/admin/components/colleges-panel'
import { DataExportsPanel } from '@/features/admin/components/data-exports-panel'
import { InviteUserDialog } from '@/features/admin/components/invite-user-dialog'
import { PilotPanel } from '@/features/admin/components/pilot-panel'
import { PlanPanel } from '@/features/admin/components/plan-panel'
import { ScopeDialog } from '@/features/admin/components/scope-dialog'
import { SsoPanel } from '@/features/admin/components/sso-panel'
import { UsersPanel } from '@/features/admin/components/users-panel'
import type { AdminUser } from '@/features/admin/types'
import { useAdminData } from '@/features/admin/use-admin-data'
import { usePlan } from '@/features/auth/use-plan'
import { MoodleAdminPanel } from '@/features/moodle/components/moodle-admin-panel'
import { usePermissions } from '@/lib/hooks/use-permissions'
import { useI18n } from '@/lib/i18n/i18n-context'
import type { RoleId } from '@/lib/permissions'

export function AdminView() {
  const { dict, format } = useI18n()
  const copy = dict.admin
  const { canAdminister, signedIn } = usePermissions()
  const data = useAdminData()
  const hasOutcomes = usePlan().has('outcomes')
  const [inviting, setInviting] = useState(false)
  const [editingAccess, setEditingAccess] = useState<AdminUser | null>(null)
  const [clearingSso, setClearingSso] = useState<AdminUser | null>(null)
  const [editingScope, setEditingScope] = useState<AdminUser | null>(null)
  const [tab, setTab] = useState('users')

  useEffect(() => {
    // The invoice email links to ?tab=plan; the address is only readable in the browser.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (data.live && new URLSearchParams(window.location.search).get('tab') === 'plan') setTab('plan')
  }, [data.live])

  if (!canAdminister) {
    return (
      <p role="status" className="rounded-lg border border-border bg-card p-5 text-sm text-muted-foreground">
        {signedIn ? copy.restrictedSignedIn : copy.restricted}
      </p>
    )
  }

  if (data.state === 'error') {
    return (
      <div role="alert" className="space-y-3 rounded-lg border border-border bg-card p-5 text-sm">
        <p>{copy.loadFailed}</p>
        <Button variant="outline" size="sm" onClick={() => void data.reload()}>
          {copy.retry}
        </Button>
      </div>
    )
  }

  async function run(action: () => Promise<void> | void, success: string) {
    try {
      await action()
      toast.success(success)
    } catch {
      toast.error(copy.users.changeFailed)
    }
  }

  const changeRole = (user: AdminUser, role: RoleId) =>
    run(() => data.changeRole(user, role), format(copy.users.roleChanged, { name: user.name, role: dict.shell.roles[role] }))
  const changeStatus = (user: AdminUser, status: 'active' | 'suspended') =>
    run(
      () => data.changeStatus(user, status),
      format(status === 'suspended' ? copy.users.suspended : copy.users.reactivated, { name: user.name }),
    )

  return (
    <div className="space-y-4">
      {data.live && <ReadOnlyNotice message={copy.liveNotice} />}
      <Tabs value={tab} onValueChange={(value) => setTab(String(value))}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <TabsList variant="line" className="flex-wrap">
            <TabsTrigger value="users">{copy.tabs.users}</TabsTrigger>
            <TabsTrigger value="auditLog">{copy.tabs.auditLog}</TabsTrigger>
            <TabsTrigger value="exports">{copy.tabs.exports}</TabsTrigger>
            {data.live && <TabsTrigger value="pilot">{copy.tabs.pilot}</TabsTrigger>}
            {data.live && <TabsTrigger value="plan">{dict.plan.admin.tab}</TabsTrigger>}
            {data.live && <TabsTrigger value="colleges">{copy.tabs.colleges}</TabsTrigger>}
            {data.live && <TabsTrigger value="sso">{copy.tabs.sso}</TabsTrigger>}
            {data.live && hasOutcomes && <TabsTrigger value="moodle">{dict.moodle.tab}</TabsTrigger>}
          </TabsList>
          <Button onClick={() => setInviting(true)}>{copy.invite.button}</Button>
        </div>
        <TabsContent value="users" className="pt-4">
          <UsersPanel
            users={data.users}
            currentUserId={data.currentUserId}
            busy={data.state === 'loading'}
            onRoleChange={changeRole}
            onStatusChange={changeStatus}
            onEditAccess={data.live ? setEditingAccess : undefined}
            onClearSso={data.live ? setClearingSso : undefined}
            onEditScope={data.live ? setEditingScope : undefined}
          />
        </TabsContent>
        <TabsContent value="auditLog" className="pt-4">
          <AuditLogPanel entries={data.entries} live={data.live} />
        </TabsContent>
        <TabsContent value="exports" className="pt-4">
          <DataExportsPanel users={data.users} entries={data.entries} live={data.live} />
        </TabsContent>
        {data.live && (
          <TabsContent value="pilot" className="pt-4">
            <PilotPanel />
          </TabsContent>
        )}
        {data.live && (
          <TabsContent value="plan" className="pt-4">
            <PlanPanel />
          </TabsContent>
        )}
        {data.live && (
          <TabsContent value="colleges" className="pt-4">
            <CollegesPanel />
          </TabsContent>
        )}
        {data.live && (
          <TabsContent value="sso" className="pt-4">
            <SsoPanel />
          </TabsContent>
        )}
        {data.live && hasOutcomes && (
          <TabsContent value="moodle" className="pt-4">
            <MoodleAdminPanel />
          </TabsContent>
        )}
      </Tabs>
      {inviting && <InviteUserDialog onInvite={data.invite} onOpenChange={setInviting} />}
      {clearingSso && (
        <ClearSsoDialog
          user={clearingSso}
          onOpenChange={(open) => !open && setClearingSso(null)}
          onConfirm={async (user) => {
            await data.clearSsoLink(user)
            toast.success(format(copy.clearSso.cleared, { name: user.name }))
          }}
        />
      )}
      {editingScope && (
        <ScopeDialog
          user={editingScope}
          onOpenChange={(open) => !open && setEditingScope(null)}
          onSave={async (user, scope) => {
            await data.setScope(user, scope)
            toast.success(format(copy.scope.saved, { name: user.name }))
          }}
        />
      )}
      {editingAccess && (
        <AccessEndDialog
          user={editingAccess}
          onOpenChange={(open) => !open && setEditingAccess(null)}
          onSave={async (user, day) => {
            await data.setAccessEnd(user, day)
            toast.success(format(day ? copy.accessEnd.saved : copy.accessEnd.removed, { name: user.name }))
          }}
        />
      )}
    </div>
  )
}
