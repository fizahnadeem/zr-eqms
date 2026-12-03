import { PageHeader } from '@/components/shared/page-header'
import { SampleNotice } from '@/components/shared/sample-notice'
import { CourseFilesView } from '@/features/course-files/components/course-files-view'
import { getServerDictionary } from '@/lib/i18n/server'

export default async function CourseFilesPage() {
  const { dict } = await getServerDictionary()

  return (
    <div className="space-y-6">
      <PageHeader title={dict.courseFiles.title} description={dict.courseFiles.description} />
      <SampleNotice>{dict.courseFiles.sampleNotice}</SampleNotice>
      <CourseFilesView />
    </div>
  )
}
