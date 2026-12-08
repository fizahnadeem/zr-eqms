'use client'

import { Download, ExternalLink, Mail } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { EmptyState } from '@/components/shared/empty-state'
import { ErrorState } from '@/components/shared/error-state'
import { StatusBadge } from '@/components/shared/status-badge'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import type { MyRegulator, MyRegulators } from '@/features/regulator/types'
import { apiRequest } from '@/lib/api/browser-client'
import { formatDate } from '@/lib/format'
import { useI18n } from '@/lib/i18n/i18n-context'

/**
 * REG-1: the regulators zircomium allocated to the university, their rule documents (download) and framework
 * versions, read-only for every role. Changes are asked for by email; there is no request form (owner decision).
 */
export function RegulatorView() {
  const { dict } = useI18n()
  const copy = dict.regulator
  const [data, setData] = useState<MyRegulators | null>(null)
  const [failed, setFailed] = useState(false)

  const load = useCallback(async () => {
    try {
      setData(await apiRequest<MyRegulators>('/regulator'))
      setFailed(false)
    } catch {
      setFailed(true)
    }
  }, [])

  useEffect(() => {
    // Loading from the API is the effect's purpose; state updates happen after the awaited response.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load()
  }, [load])

  // The address is a link inside the translated sentence: "… email {email}." in both languages.
  const [contactBefore, contactAfter = ''] = copy.contact.split('{email}')

  if (failed) return <ErrorState onRetry={() => void load()} />
  if (!data) return <p aria-busy="true" className="text-sm text-muted-foreground">{dict.common.loading}</p>

  return (
    <div className="space-y-6" data-testid="regulator-view">
      {data.regulators.length === 0 ? (
        <EmptyState title={copy.none} />
      ) : (
        data.regulators.map((regulator) => <RegulatorCard key={regulator.code} regulator={regulator} />)
      )}
      <p className="flex items-center gap-2 text-sm text-muted-foreground">
        <Mail aria-hidden="true" className="size-4 shrink-0" />
        <span>
          {contactBefore}
          <a
            href={`mailto:${data.contactEmail}`}
            className="font-medium text-brand underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-ring"
          >
            {data.contactEmail}
          </a>
          {contactAfter}
        </span>
      </p>
    </div>
  )
}

function RegulatorCard({ regulator }: { regulator: MyRegulator }) {
  const { dict, format, locale } = useI18n()
  const copy = dict.regulator

  return (
    <Card>
      <CardHeader className="space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge tone={regulator.isPrimary ? 'success' : 'neutral'}>
            {regulator.isPrimary ? copy.primary : copy.extra}
          </StatusBadge>
          <span className="text-sm text-muted-foreground">{regulator.region}</span>
        </div>
        <CardTitle>
          <h2>{regulator.name}</h2>
        </CardTitle>
        <CardDescription className="flex flex-wrap items-center gap-x-4 gap-y-1">
          {regulator.scope && (
            <span>
              {copy.scope}: {regulator.scope}
            </span>
          )}
          {regulator.website && (
            <a
              href={regulator.website}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 font-medium text-brand underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-ring"
            >
              {copy.website}
              <ExternalLink aria-hidden="true" className="size-3.5" />
            </a>
          )}
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-6 md:grid-cols-2">
        <section aria-label={`${copy.documents}: ${regulator.name}`} className="space-y-2">
          <h3 className="text-sm font-semibold">{copy.documents}</h3>
          {regulator.documents.length === 0 ? (
            <p className="text-sm text-muted-foreground">{copy.noDocuments}</p>
          ) : (
            <ul className="divide-y divide-border rounded-md border border-border">
              {regulator.documents.map((document) => (
                <li key={document.id} className="flex items-start justify-between gap-3 p-3 text-sm">
                  <div className="min-w-0 space-y-0.5">
                    <p className="font-medium break-words">{document.title}</p>
                    <p className="text-xs text-muted-foreground">
                      {[
                        document.edition ? format(copy.edition, { edition: document.edition }) : null,
                        copy.languages[document.language],
                        formatDate(document.uploadedAt.slice(0, 10), locale),
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </p>
                    {document.superseded && <p className="text-xs text-muted-foreground">{copy.superseded}</p>}
                  </div>
                  <a
                    href={`/api/v1/regulator/documents/${document.id}/file`}
                    download={document.fileName}
                    aria-label={format(copy.downloadLabel, { title: document.title })}
                    className="inline-flex shrink-0 items-center gap-1 rounded-sm font-medium text-brand underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-ring"
                  >
                    <Download aria-hidden="true" className="size-4" />
                    {copy.download}
                  </a>
                </li>
              ))}
            </ul>
          )}
        </section>
        <section aria-label={`${copy.frameworks}: ${regulator.name}`} className="space-y-2">
          <h3 className="text-sm font-semibold">{copy.frameworks}</h3>
          {regulator.frameworks.length === 0 ? (
            <p className="text-sm text-muted-foreground">{copy.noFrameworks}</p>
          ) : (
            <ul className="divide-y divide-border rounded-md border border-border">
              {regulator.frameworks.map((framework) => (
                <li key={framework.id} className="flex items-center justify-between gap-3 p-3 text-sm">
                  <span className="font-medium">
                    {framework.name} <span className="font-normal text-muted-foreground">{framework.version}</span>
                  </span>
                  <span className="text-xs text-muted-foreground tabular-nums">
                    {format(copy.criteriaCount, { count: framework.criteriaCount })}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </CardContent>
    </Card>
  )
}
