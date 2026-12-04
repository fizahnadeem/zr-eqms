'use client'

import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { EmptyState } from '@/components/shared/empty-state'
import { ErrorState } from '@/components/shared/error-state'
import { useSession } from '@/features/auth/session-context'
import { CourseDetail } from '@/features/course-files/components/course-detail'
import { CourseList } from '@/features/course-files/components/course-list'
import { useCourseFiles } from '@/features/course-files/use-course-files'
import { useI18n } from '@/lib/i18n/i18n-context'

/** Course files are live-only (phase 7). The open file is in the address (?id=), so it can be linked and printed. */
export function CourseFilesView() {
  const { dict } = useI18n()
  const session = useSession()
  if (!session) {
    return <EmptyState title={dict.courseFiles.signedOut.title} description={dict.courseFiles.signedOut.description} />
  }
  return <LiveCourseFiles />
}

function LiveCourseFiles() {
  const { dict } = useI18n()
  const router = useRouter()
  const pathname = usePathname()
  const selectedId = useSearchParams().get('id')
  const { files, state, reload } = useCourseFiles()
  const open = (id: string | null) => router.push(id ? `${pathname}?id=${encodeURIComponent(id)}` : pathname)

  if (selectedId) {
    return (
      <CourseDetail
        key={selectedId}
        courseId={selectedId}
        onBack={() => {
          open(null)
          void reload()
        }}
      />
    )
  }
  if (state === 'error') return <ErrorState onRetry={() => void reload()} />
  if (state === 'loading') {
    return (
      <p aria-busy="true" className="text-sm text-muted-foreground">
        {dict.common.loading}
      </p>
    )
  }
  if (files.length === 0) return <EmptyState title={dict.common.emptyTitle} description={dict.courseFiles.emptyCourses} />
  return <CourseList files={files} onOpen={open} />
}
