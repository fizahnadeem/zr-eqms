'use client'

import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { ApiError, apiRequest } from '@/lib/api/browser-client'

export interface DeletionResult {
  requestedAt: string
  completedAt: string
  backupsClearBy: string
  documentsDeleted: number
  filesDeleted: number
}

export type DeletionError = 'lastAdministrator' | 'failed'

/**
 * EVD-3 with a session: POST /v1/me/deletion erases the account and its data at once, and ends the session.
 * Afterwards the browser goes to the sign-in page, which confirms the deletion and the backup expiry date.
 */
export function useDeleteMyData() {
  const router = useRouter()
  const [deleting, setDeleting] = useState(false)
  const [error, setError] = useState<DeletionError | null>(null)

  async function deleteMyData(): Promise<boolean> {
    setDeleting(true)
    setError(null)
    try {
      const result = await apiRequest<DeletionResult>('/me/deletion', { method: 'POST' })
      router.replace(`/sign-in?deleted=${encodeURIComponent(result.backupsClearBy.slice(0, 10))}`)
      // Drops every cached screen of the erased account.
      router.refresh()
      return true
    } catch (failure) {
      setError(failure instanceof ApiError && failure.code === 'last_administrator' ? 'lastAdministrator' : 'failed')
      setDeleting(false)
      return false
    }
  }

  return { deleteMyData, deleting, error }
}
