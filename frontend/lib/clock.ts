/** Today's date (UTC, YYYY-MM-DD). The only source of "today" in the app, so tests can reason about it. */
export function today(): string {
  return new Date().toISOString().slice(0, 10)
}

/** The current time, for audit entries made in the browser. */
export function nowIso(): string {
  return new Date().toISOString()
}

/** The last day of access (UTC) for an end instant, which is the next midnight after that day. */
export function lastDayBefore(isoDateTime: string): string {
  return new Date(new Date(isoDateTime).getTime() - 1).toISOString().slice(0, 10)
}

export function addDays(isoDate: string, days: number): string {
  const date = new Date(`${isoDate}T00:00:00Z`)
  date.setUTCDate(date.getUTCDate() + days)
  return date.toISOString().slice(0, 10)
}
