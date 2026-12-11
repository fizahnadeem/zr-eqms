'use client'

import { BrandMark } from '@/components/shared/brand-mark'
import Link from 'next/link'
import { EmptyState } from '@/components/shared/empty-state'
import { ErrorState } from '@/components/shared/error-state'
import { Button, buttonVariants } from '@/components/ui/button'
import { useSession } from '@/features/auth/session-context'
import { CourseOutcomesTable } from '@/features/course-files/components/course-outcomes-table'
import { useCourseFile } from '@/features/course-files/use-course-files'
import { today } from '@/lib/clock'
import { formatDate } from '@/lib/format'
import { useI18n } from '@/lib/i18n/i18n-context'

export function CourseFilePrint({ courseId }: { courseId: string }) {
  const { dict } = useI18n()
  const session = useSession()
  if (!session) return <EmptyState title={dict.courseFiles.signedOut.title} description={dict.courseFiles.signedOut.description} />
  return <PrintableFile courseId={courseId} />
}

function PrintableFile({ courseId }: { courseId: string }) {
  const { dict, format, locale } = useI18n()
  const copy = dict.courseFiles
  const { file, state, reload } = useCourseFile(courseId)

  if (state === 'notFound') return <EmptyState title={copy.notFound} />
  if (state === 'error') return <ErrorState onRetry={() => void reload()} />
  if (!file) {
    return (
      <p aria-busy="true" className="text-sm text-muted-foreground">
        {dict.common.loading}
      </p>
    )
  }

  return (
    <article className="mx-auto max-w-3xl space-y-6">
      <div className="flex flex-wrap gap-2 print:hidden">
        <Button onClick={() => window.print()}>{copy.detail.print}</Button>
        <Link href={`/course-files?id=${file.id}`} className={buttonVariants({ variant: 'outline' })}>
          {copy.detail.back}
        </Link>
      </div>
      <header className="space-y-1">
        <BrandMark className="mb-2 size-7" />
        <p className="text-sm text-muted-foreground">{`${copy.printTitle} · ${file.program} · ${file.term}`}</p>
        <h1 className="text-2xl font-semibold text-balance">{`${file.code} ${file.title}`}</h1>
        <p className="text-sm">{file.instructor}</p>
        <p className="text-sm">
          {file.approvedBy && file.approvedAt
            ? format(copy.detail.approvedBy, { name: file.approvedBy, date: formatDate(file.approvedAt.slice(0, 10), locale) })
            : copy.status[file.reportStatus]}
        </p>
      </header>
      <section className="space-y-2">
        <h2 className="font-medium">{copy.detail.checklist}</h2>
        <ul className="space-y-1 text-sm">
          {file.items.map((item) => (
            <li key={item.key}>
              {`${item.done ? '☑' : '☐'} ${copy.items[item.key]} (${item.required ? copy.detail.required : copy.detail.optional})`}
            </li>
          ))}
        </ul>
      </section>
      <CourseOutcomesTable outcomes={file.outcomes} />
      <section className="space-y-2">
        <h2 className="font-medium">{copy.detail.report}</h2>
        <p className="text-sm leading-relaxed whitespace-pre-wrap">{file.narrative || copy.status.empty}</p>
      </section>
      <footer className="text-xs text-muted-foreground">{format(copy.printGenerated, { date: formatDate(today(), locale) })}</footer>
    </article>
  )
}
