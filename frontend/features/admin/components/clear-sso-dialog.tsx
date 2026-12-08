'use client'

import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import type { AdminUser } from '@/features/admin/types'
import { useI18n } from '@/lib/i18n/i18n-context'

interface ClearSsoDialogProps {
  user: AdminUser
  onConfirm: (user: AdminUser) => Promise<void>
  onOpenChange: (open: boolean) => void
}

/** AUTH-3: forget the university sign-in account a person is linked to. Audited; the person is told by email. */
export function ClearSsoDialog({ user, onConfirm, onOpenChange }: ClearSsoDialogProps) {
  const { dict, format } = useI18n()
  const copy = dict.admin.clearSso
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  async function confirm() {
    setSaving(true)
    try {
      await onConfirm(user)
      onOpenChange(false)
    } catch {
      setError(copy.failed)
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{format(copy.title, { name: user.name })}</DialogTitle>
          <DialogDescription>{copy.description}</DialogDescription>
        </DialogHeader>
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            {copy.cancel}
          </Button>
          <Button type="button" disabled={saving} onClick={() => void confirm()}>
            {copy.confirm}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
