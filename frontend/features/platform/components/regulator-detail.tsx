'use client'

import { ArrowLeft, Download, ExternalLink, FileUp, Pencil, Upload } from 'lucide-react'
import Link from 'next/link'
import { useState } from 'react'
import { ErrorState } from '@/components/shared/error-state'
import { PageHeader } from '@/components/shared/page-header'
import { StatusBadge } from '@/components/shared/status-badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { ImportFrameworkDialog } from '@/features/platform/components/import-framework-dialog'
import { RegulatorFormDialog } from '@/features/platform/components/regulator-form-dialog'
import { UploadDocumentDialog } from '@/features/platform/components/upload-document-dialog'
import type { Regulator } from '@/features/platform/types'
import { usePlatformData } from '@/features/platform/use-platform-data'
import { formatDate } from '@/lib/format'
import { useI18n } from '@/lib/i18n/i18n-context'

type Open = 'edit' | 'upload' | 'import' | null

/** REG-1: one regulator's details, rule documents and framework versions. */
export function RegulatorDetail({ id }: { id: string }) {
  const { dict, format, locale } = useI18n()
  const copy = dict.platform.regulator
  const regulator = usePlatformData<Regulator>(`/regulators/${id}`)
  const [open, setOpen] = useState<Open>(null)
  const close = (value: boolean) => !value && setOpen(null)
  const reload = () => void regulator.reload()

  if (regulator.failed) return <ErrorState onRetry={reload} />
  if (!regulator.data) return <p aria-busy="true" className="text-sm text-muted-foreground">{dict.common.loading}</p>
  const data = regulator.data

  return (
    <>
      <Link
        href="/platform/regulators"
        className="mb-4 inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
      >
        <ArrowLeft aria-hidden="true" className="size-4 rtl:rotate-180" />
        {copy.back}
      </Link>
      <PageHeader
        title={data.name}
        description={data.notes || undefined}
        actions={
          <Button variant="outline" onClick={() => setOpen('edit')}>
            <Pencil aria-hidden="true" className="size-4" />
            {copy.edit}
          </Button>
        }
      />
      <dl className="mb-6 grid gap-4 rounded-lg border border-border p-4 text-sm sm:grid-cols-4">
        <div>
          <dt className="text-muted-foreground">{copy.region}</dt>
          <dd className="font-medium">{data.region}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">{copy.scope}</dt>
          <dd className="font-medium">{data.scope || '—'}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">{copy.website}</dt>
          <dd>
            {data.website ? (
              <a
                href={data.website}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 font-medium text-brand underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-ring"
                dir="ltr"
              >
                {data.website.replace(/^https:\/\//, '')}
                <ExternalLink aria-hidden="true" className="size-3.5" />
              </a>
            ) : (
              '—'
            )}
          </dd>
        </div>
        <div>
          <dt className="text-muted-foreground">{copy.universities}</dt>
          <dd className="font-medium tabular-nums">{data.universities}</dd>
        </div>
      </dl>
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>
              <h2>{copy.documentsTitle}</h2>
            </CardTitle>
            <CardDescription>{copy.documentsDescription}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <Button variant="outline" size="sm" onClick={() => setOpen('upload')}>
              <Upload aria-hidden="true" className="size-4" />
              {copy.upload}
            </Button>
            {data.documents.length === 0 ? (
              <p className="text-sm text-muted-foreground">{copy.noDocuments}</p>
            ) : (
              <ul className="divide-y divide-border rounded-md border border-border">
                {data.documents.map((document) => (
                  <li key={document.id} className="flex items-start justify-between gap-3 p-3 text-sm">
                    <div className="min-w-0 space-y-1">
                      <p className="font-medium break-words">{document.title}</p>
                      <p className="text-xs text-muted-foreground">
                        {[document.edition, dict.platform.uploadDocument.languages[document.language], formatDate(document.uploadedAt.slice(0, 10), locale)]
                          .filter(Boolean)
                          .join(' · ')}
                      </p>
                      <StatusBadge tone={document.superseded ? 'neutral' : 'success'}>
                        {document.superseded ? copy.superseded : copy.current}
                      </StatusBadge>
                    </div>
                    <a
                      href={`/api/v1/platform/documents/${document.id}/file`}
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
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>
              <h2>{copy.frameworksTitle}</h2>
            </CardTitle>
            <CardDescription>{copy.frameworksDescription}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <Button variant="outline" size="sm" onClick={() => setOpen('import')}>
              <FileUp aria-hidden="true" className="size-4" />
              {copy.import}
            </Button>
            {data.frameworks.length === 0 ? (
              <p className="text-sm text-muted-foreground">{copy.noFrameworks}</p>
            ) : (
              <ul className="divide-y divide-border rounded-md border border-border">
                {data.frameworks.map((framework) => (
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
          </CardContent>
        </Card>
      </div>
      {open === 'edit' && <RegulatorFormDialog regulator={data} onOpenChange={close} onSaved={regulator.replace} />}
      {open === 'upload' && <UploadDocumentDialog regulator={data} onOpenChange={close} onUploaded={reload} />}
      {open === 'import' && <ImportFrameworkDialog regulatorId={data.id} onOpenChange={close} onImported={reload} />}
    </>
  )
}
