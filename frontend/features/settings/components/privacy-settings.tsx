'use client'

import { useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { formatDate } from '@/lib/format'
import { useI18n } from '@/lib/i18n/i18n-context'
import { requestDataDeletion } from '@/lib/store/actions'
import { resetState, useEqmsStore } from '@/lib/store/eqms-store'

export function PrivacySettings() {
  const { dict, format, locale } = useI18n()
  const copy = dict.settings.privacy
  const request = useEqmsStore((state) => state.deletionRequest)
  const [confirming, setConfirming] = useState(false)

  function confirmDeletion() {
    requestDataDeletion()
    setConfirming(false)
  }

  return (
    <div className="max-w-xl space-y-8">
      <section aria-labelledby="privacy-delete-heading" className="space-y-3">
        <h3 id="privacy-delete-heading" className="font-medium">
          {copy.title}
        </h3>
        <p className="text-sm leading-relaxed text-muted-foreground">{copy.description}</p>
        {request ? (
          <p role="status" className="rounded-md border border-border bg-muted px-3 py-2 text-sm">
            {format(copy.requested, { date: formatDate(request.requestedOn, locale), due: formatDate(request.dueBy, locale) })}
          </p>
        ) : (
          <Button variant="destructive" onClick={() => setConfirming(true)}>
            {copy.request}
          </Button>
        )}
      </section>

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

      <Dialog open={confirming} onOpenChange={setConfirming}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{copy.confirmTitle}</DialogTitle>
            <DialogDescription>{copy.confirmBody}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirming(false)}>
              {dict.common.cancel}
            </Button>
            <Button variant="destructive" onClick={confirmDeletion}>
              {copy.confirm}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
