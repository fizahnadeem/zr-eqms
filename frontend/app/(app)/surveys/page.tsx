import { PageHeader } from '@/components/shared/page-header'
import { SampleNotice } from '@/components/shared/sample-notice'
import { SurveysView } from '@/features/surveys/components/surveys-view'
import { getServerDictionary } from '@/lib/i18n/server'
import { getDistributionStats, getSurveyResponses, getSurveys, getThemeInsights } from '@/lib/services/surveys'

export default async function SurveysPage() {
  const [{ dict }, surveys] = await Promise.all([getServerDictionary(), getSurveys()])

  const perSurvey = await Promise.all(
    surveys.map(async (survey) => ({
      responses: await getSurveyResponses(survey.id),
      themes: await getThemeInsights(survey.id),
      distributions: await getDistributionStats(survey.id),
    })),
  )

  return (
    <div className="space-y-6">
      <PageHeader title={dict.surveys.title} description={dict.surveys.description} />
      <SampleNotice>{dict.surveys.sampleNotice}</SampleNotice>
      <SurveysView
        surveys={surveys}
        responses={perSurvey.flatMap((item) => item.responses)}
        themes={perSurvey.flatMap((item) => item.themes)}
        distributions={perSurvey.flatMap((item) => item.distributions)}
      />
    </div>
  )
}
