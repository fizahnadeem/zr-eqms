import { apiRequest } from '@/lib/api/browser-client'
import { downloadCsv } from '@/lib/csv'
import { today } from '@/lib/clock'

/** Phase 11: the server builds the CSV (formula-safe, audited as dataExported); the browser saves it. */
export async function downloadServerCsv(dataset: 'users' | 'audit-log', query = '') {
  const csv = await apiRequest<string>(`/exports/${dataset}${query}`, { method: 'POST', text: true })
  downloadCsv(`${dataset}-${today()}.csv`, csv)
}
