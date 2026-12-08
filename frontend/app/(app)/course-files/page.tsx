import { PlanGate } from '@/components/shared/plan-gate'
import { PageHeader } from '@/components/shared/page-header'
import { CourseFilesView } from '@/features/course-files/components/course-files-view'
import { getServerDictionary } from '@/lib/i18n/server'

export default async function CourseFilesPage() {
  const { dict } = await getServerDictionary()

  return (
    <div className="space-y-6">
      <PageHeader title={dict.courseFiles.title} description={dict.courseFiles.description} />
      <PlanGate feature="outcomes">
        <CourseFilesView />
      </PlanGate>
    </div>
  )
}
