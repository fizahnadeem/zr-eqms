'use client'

import { useState } from 'react'
import { StatusBadge } from '@/components/shared/status-badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Textarea } from '@/components/ui/textarea'
import type { MarkRow, MarksImportRecord } from '@/features/outcomes/types'
import { ATTAINMENT_THRESHOLD_PERCENT, computeCloAttainment, parseMarksCsv } from '@/features/outcomes/utils'
import { useI18n } from '@/lib/i18n/i18n-context'

interface MarksImportProps {
  imports: MarksImportRecord[]
  disabled: boolean
  onImport: (rows: MarkRow[]) => void
}

export function MarksImport({ imports, disabled, onImport }: MarksImportProps) {
  const { dict, format } = useI18n()
  const copy = dict.outcomes.marks
  const [csv, setCsv] = useState('')
  const [submitted, setSubmitted] = useState(false)
  const [importedCount, setImportedCount] = useState<number | null>(null)
  const parsed = parseMarksCsv(csv)
  const hasValidRows = parsed.rows.length > 0
  const attainment = computeCloAttainment(parsed.rows)

  function handleImport() {
    if (!hasValidRows) {
      setSubmitted(true)
      return
    }
    onImport(parsed.rows)
    setImportedCount(parsed.rows.length)
    setCsv('')
    setSubmitted(false)
  }

  return (
    <div className="grid gap-6 lg:grid-cols-3">
      <Card className="lg:col-span-2">
        <CardHeader>
          <CardTitle>{copy.dialogTitle}</CardTitle>
          <CardDescription>{copy.dialogDescription}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <label htmlFor="marks-csv" className="sr-only">
            {copy.title}
          </label>
          <Textarea
            id="marks-csv"
            value={csv}
            rows={10}
            readOnly={disabled}
            placeholder={copy.placeholder}
            onChange={(event) => {
              setCsv(event.target.value)
              setImportedCount(null)
              setSubmitted(false)
            }}
            className="font-mono text-xs"
          />
          <p className="text-sm leading-relaxed text-muted-foreground">{copy.description}</p>
          <div aria-live="polite" className="space-y-2 text-sm">
            {hasValidRows && <p>{copy.preview.replace('{rows}', String(parsed.rows.length))}</p>}
            {attainment.length > 0 && (
              <div className="space-y-1">
                <p className="font-medium">{copy.attainmentTitle}</p>
                <ul className="space-y-0.5 text-muted-foreground" data-testid="attainment-preview">
                  {attainment.map((result) => (
                    <li key={`${result.courseCode}-${result.cloCode}`} className="tabular-nums">
                      {format(copy.attainmentRow, {
                        course: result.courseCode,
                        clo: result.cloCode,
                        percent: result.percent,
                        attained: result.attained,
                        students: result.students,
                        threshold: ATTAINMENT_THRESHOLD_PERCENT,
                      })}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {parsed.invalidCount > 0 && (
              <StatusBadge tone="danger">{copy.invalidRows.replace('{count}', String(parsed.invalidCount))}</StatusBadge>
            )}
            {submitted && !hasValidRows && <p className="text-muted-foreground">{copy.csvRequired}</p>}
            {importedCount !== null && (
              <p role="status" className="text-muted-foreground">
                {copy.imported.replace('{count}', String(importedCount))}
              </p>
            )}
          </div>
          <Button onClick={handleImport} disabled={disabled}>{copy.importButton}</Button>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{copy.recent}</CardTitle>
        </CardHeader>
        <CardContent>
          {imports.length === 0 ? (
            <p className="text-sm text-muted-foreground">{copy.none}</p>
          ) : (
            <ul className="space-y-3">
              {imports.map((record) => (
                <li key={record.id} className="space-y-1 rounded-md border border-border p-3 text-sm">
                  <p className="tabular-nums">{`${record.rowCount} ${copy.title.toLowerCase()}`}</p>
                  <p className="text-muted-foreground">
                    {copy.lastImport.replace('{date}', formatImportDate(record.importedAt))}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  )
}

function formatImportDate(isoDate: string): string {
  return `${isoDate.slice(0, 16).replace('T', ' ')} UTC`
}
