'use client'

import { useCallback, useEffect, useState } from 'react'
import { platformRequest } from './api'

/** Loads one console resource; `reload` fetches it again, `replace` takes a write's response as the new value. */
export function usePlatformData<T>(path: string) {
  const [data, setData] = useState<T | null>(null)
  const [failed, setFailed] = useState(false)

  const reload = useCallback(async () => {
    try {
      setData(await platformRequest<T>(path))
      setFailed(false)
    } catch {
      setFailed(true)
    }
  }, [path])

  useEffect(() => {
    // Loading from the API is the effect's purpose; state updates happen after the awaited response.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void reload()
  }, [reload])

  return { data, failed, reload, replace: setData }
}
