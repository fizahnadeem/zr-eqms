import { MOCK_TODAY } from './constants'

/** Today's date in the demo. Use this instead of new Date() so server and client agree. */
export function today(): string {
  return MOCK_TODAY
}

/** A timestamp on the demo date with the current time of day, for audit entries made in the browser. */
export function nowIso(): string {
  return `${MOCK_TODAY}T${new Date().toISOString().slice(11)}`
}

export function addDays(isoDate: string, days: number): string {
  const date = new Date(`${isoDate}T00:00:00Z`)
  date.setUTCDate(date.getUTCDate() + days)
  return date.toISOString().slice(0, 10)
}
