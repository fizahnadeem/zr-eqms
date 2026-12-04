import type { StatusTone } from '@/components/shared/status-badge'
import type { SurveyStatus } from './types'

export const SURVEY_STATUS_TONE: Record<SurveyStatus, StatusTone> = {
  draft: 'neutral',
  open: 'success',
  closed: 'warning',
}

/** Share of answers, as a whole percentage, for the result bars. */
export function sharePercent(count: number, total: number): number {
  return total > 0 ? Math.round((count / total) * 100) : 0
}
