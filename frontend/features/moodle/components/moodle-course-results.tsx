'use client'

import { StatusBadge } from '@/components/shared/status-badge'
import { runErrorText } from '@/features/moodle/error-text'
import type { MoodlePreview, SkippedItem, SyncRun } from '@/features/moodle/types'
import { formatDateTime } from '@/lib/format'
import { useI18n } from '@/lib/i18n/i18n-context'

/** What a Moodle preview found, and the course's sync and import runs (failed runs say why in words). */
function SkippedList({ skipped }: { skipped: SkippedItem[] }) {
  const { dict } = useI18n()
  const copy = dict.moodle.course
  if (skipped.length === 0) return null
  return (
    <div className="space-y-1 text-sm">
      <p className="font-medium">{copy.skippedTitle}</p>
      <ul className="list-disc ps-5 text-muted-foreground">
        {skipped.map((item) => (
          <li key={item.item}>
            <bdi dir="auto">{item.item}</bdi>: {copy.reasons[item.reason]}
          </li>
        ))}
      </ul>
    </div>
  )
}

export function PreviewView({ preview }: { preview: MoodlePreview }) {
  const { dict, format } = useI18n()
  const copy = dict.moodle.course
  return (
    <section aria-label={copy.previewTitle} className="space-y-3 rounded-lg border border-border p-4">
      <h3 className="font-medium">{copy.previewTitle}</h3>
      <p className="text-sm tabular-nums">{format(copy.previewSummary, { rows: preview.rows, students: preview.students })}</p>
      {preview.withoutNumber > 0 && <p className="text-sm text-muted-foreground">{format(copy.withoutNumber, { count: preview.withoutNumber })}</p>}
      {preview.assessments.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-start text-muted-foreground">
              <tr>
                <th scope="col" className="p-2 text-start font-medium">{copy.assessment}</th>
                <th scope="col" className="p-2 text-start font-medium">{copy.clo}</th>
                <th scope="col" className="p-2 text-start font-medium">{copy.students}</th>
              </tr>
            </thead>
            <tbody>
              {preview.assessments.map((row) => (
                <tr key={`${row.assessment}-${row.clo}`} className="border-t border-border">
                  <td className="p-2" dir="ltr">{row.assessment}</td>
                  <td className="p-2" dir="ltr">{row.clo}</td>
                  <td className="p-2 tabular-nums">{row.students}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <SkippedList skipped={preview.skipped} />
    </section>
  )
}

export function Runs({ runs }: { runs: SyncRun[] }) {
  const { dict, format, locale } = useI18n()
  const copy = dict.moodle.course
  return (
    <section aria-label={copy.runsTitle} className="space-y-2">
      <h3 className="font-medium">{copy.runsTitle}</h3>
      {runs.length === 0 ? (
        <p className="text-sm text-muted-foreground">{copy.noRuns}</p>
      ) : (
        <ul className="divide-y divide-border rounded-lg border border-border text-sm">
          {runs.map((run) => {
            return (
              <li key={run.id} className="space-y-1 px-3 py-2" data-testid="moodle-run">
                <p className="flex flex-wrap items-center gap-2">
                  <StatusBadge tone={run.status === 'ok' ? 'success' : 'danger'}>{run.status === 'ok' ? copy.sources[run.source] : copy.runFailed}</StatusBadge>
                  <span className="tabular-nums">{run.status === 'ok' ? format(copy.runOk, { rows: run.rows, students: run.students }) : runErrorText(run.errorCode, dict)}</span>
                </p>
                <p className="text-xs text-muted-foreground">
                  {copy.sources[run.source]} · {run.requestedBy} · {formatDateTime(run.startedAt, locale)}
                </p>
                {run.withoutNumber > 0 && <p className="text-xs text-muted-foreground">{format(copy.withoutNumber, { count: run.withoutNumber })}</p>}
                <SkippedList skipped={run.skipped} />
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}
