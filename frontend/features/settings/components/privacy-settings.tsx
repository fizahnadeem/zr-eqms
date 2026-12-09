'use client'

import { useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { useSession } from '@/features/auth/session-context'
import { useDeleteMyData } from '@/features/settings/use-delete-my-data'
import { apiRequest } from '@/lib/api/browser-client'
import { BACKUP_RETENTION_DAYS } from '@/lib/constants'
import { formatDate } from '@/lib/format'
import { useI18n } from '@/lib/i18n/i18n-context'
import { requestDataDeletion } from '@/lib/store/actions'
import { resetState, useEqmsStore } from '@/lib/store/eqms-store'

/**
 * EVD-3. Signed in: the account and its data are erased at once through the API, then the person is signed out.
 * Demo mode: the request is recorded in the browser store, and the sample data can be reset.
 */
export function PrivacySettings() {
  const { dict, format, locale } = useI18n()
  const copy = dict.settings.privacy
  const live = useSession() !== null
  const request = useEqmsStore((state) => state.deletionRequest)
  const { deleteMyData, deleting, error } = useDeleteMyData()
  const [confirming, setConfirming] = useState(false)
  const [exporting, setExporting] = useState(false)

  /** Phase 11: POST /v1/me/export, saved as a JSON file in the browser. Nothing is stored on the server. */
  async function downloadMyData() {
    setExporting(true)
    try {
      const data = await apiRequest<unknown>('/me/export', { method: 'POST' })
      const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }))
      const link = document.createElement('a')
      link.href = url
      link.download = `my-eqms-data-${new Date().toISOString().slice(0, 10)}.json`
      link.click()
      URL.revokeObjectURL(url)
      toast.success(copy.export.done)
    } catch {
      toast.error(copy.export.failed)
    } finally {
      setExporting(false)
    }
  }

  async function confirmDeletion() {
    if (!live) {
      requestDataDeletion()
      setConfirming(false)
      return
    }
    if (!(await deleteMyData())) setConfirming(false)
  }

  const description = live ? format(copy.live.description, { days: String(BACKUP_RETENTION_DAYS) }) : copy.description

  return (
    <div className="max-w-xl space-y-8">
      {live && (
        <section aria-labelledby="privacy-export-heading" className="space-y-3">
          <h3 id="privacy-export-heading" className="font-medium">
            {copy.export.title}
          </h3>
          <p className="text-sm leading-relaxed text-muted-foreground">{copy.export.description}</p>
          <Button variant="outline" disabled={exporting} onClick={() => void downloadMyData()}>
            {exporting ? copy.export.working : copy.export.button}
          </Button>
        </section>
      )}
      <section aria-labelledby="privacy-delete-heading" className="space-y-3">
        <h3 id="privacy-delete-heading" className="font-medium">
          {copy.title}
        </h3>
        <p className="text-sm leading-relaxed text-muted-foreground">{description}</p>
        {error ? (
          <p role="alert" className="rounded-md border border-destructive/40 px-3 py-2 text-sm text-destructive">
            {copy.live[error]}
          </p>
        ) : null}
        {!live && request ? (
          <p role="status" className="rounded-md border border-border bg-muted px-3 py-2 text-sm">
            {format(copy.requested, { date: formatDate(request.requestedOn, locale), due: formatDate(request.dueBy, locale) })}
          </p>
        ) : (
          <Button variant="destructive" onClick={() => setConfirming(true)}>
            {copy.request}
          </Button>
        )}
      </section>

      {live ? null : (
        <section aria-labelledby="privacy-reset-heading" className="space-y-3 border-t border-border pt-6">
          <h3 id="privacy-reset-heading" className="font-medium">
            {copy.resetTitle}
          </h3>
          <p className="text-sm leading-relaxed text-muted-foreground">{copy.resetDescription}</p>
          <Button
            variant="outline"
            onClick={() => {
              resetState()
              toast.success(copy.resetDone)
            }}
          >
            {copy.reset}
          </Button>
        </section>
      )}

      <Dialog open={confirming} onOpenChange={(open) => !deleting && setConfirming(open)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{copy.confirmTitle}</DialogTitle>
            <DialogDescription>{live ? copy.live.confirmBody : copy.confirmBody}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" disabled={deleting} onClick={() => setConfirming(false)}>
              {dict.common.cancel}
            </Button>
            <Button variant="destructive" disabled={deleting} onClick={confirmDeletion}>
              {deleting ? copy.live.deleting : live ? copy.live.confirm : copy.confirm}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
