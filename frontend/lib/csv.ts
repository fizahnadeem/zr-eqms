// Builds and downloads RFC 4180 CSV files for table exports.
export interface CsvColumn<T> {
  header: string
  value: (row: T) => string | number | null
}

/** Cells starting like a formula open as text in spreadsheets (formula injection), as the API's exports do. */
function escapeCell(value: string | number | null): string {
  if (value === null) return ''
  const raw = String(value)
  const text = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw
  // RFC 4180: a comma, quote or line break (\n or a lone \r, which spreadsheets also split on) needs quoting.
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}

export function toCsv<T>(rows: T[], columns: CsvColumn<T>[]): string {
  const header = columns.map((column) => escapeCell(column.header)).join(',')
  const body = rows.map((row) => columns.map((column) => escapeCell(column.value(row))).join(','))
  return [header, ...body].join('\n')
}

export function downloadCsv(filename: string, csv: string) {
  const body = csv.startsWith('\uFEFF') ? csv : `\uFEFF${csv}`
  const blob = new Blob([body], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  link.click()
  URL.revokeObjectURL(url)
}
