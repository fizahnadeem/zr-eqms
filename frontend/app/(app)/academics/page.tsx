import { PageHeader } from '@/components/shared/page-header'
import { SampleNotice } from '@/components/shared/sample-notice'
import { AcademicsView } from '@/features/academics/components/academics-view'
import { getServerDictionary } from '@/lib/i18n/server'
import {
  getBankQuestions,
  getCurriculumVersions,
  getEarlyWarnings,
  getFacultyProfiles,
  getRubrics,
} from '@/lib/services/academics'

export default async function AcademicsPage() {
  const [{ dict }, curriculum, questions, rubrics, faculty, warnings] = await Promise.all([
    getServerDictionary(),
    getCurriculumVersions(),
    getBankQuestions(),
    getRubrics(),
    getFacultyProfiles(),
    getEarlyWarnings(),
  ])

  return (
    <div className="space-y-6">
      <PageHeader title={dict.academics.title} description={dict.academics.description} />
      <SampleNotice>{dict.academics.sampleNotice}</SampleNotice>
      <AcademicsView
        curriculum={curriculum}
        questions={questions}
        rubrics={rubrics}
        faculty={faculty}
        warnings={warnings}
      />
    </div>
  )
}
