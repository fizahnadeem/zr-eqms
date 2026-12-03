// Service functions return sample data. Replace their bodies with API calls when the backend exists.
import { DISTRIBUTION_STATS, SURVEY_RESPONSES, SURVEYS, THEME_INSIGHTS } from '@/features/surveys/data'
import type { DistributionStat, Survey, SurveyResponse, ThemeInsight } from '@/features/surveys/types'

export async function getSurveys(): Promise<Survey[]> {
  return SURVEYS
}

export async function getSurveyByToken(token: string): Promise<Survey | undefined> {
  return SURVEYS.find((survey) => survey.token === token)
}

export async function getSurveyResponses(surveyId: string): Promise<SurveyResponse[]> {
  return SURVEY_RESPONSES.filter((response) => response.surveyId === surveyId)
}

export async function getThemeInsights(surveyId: string): Promise<ThemeInsight[]> {
  return THEME_INSIGHTS.filter((insight) => insight.surveyId === surveyId)
}

export async function getDistributionStats(surveyId: string): Promise<DistributionStat[]> {
  return DISTRIBUTION_STATS.filter((stat) => stat.surveyId === surveyId)
}
