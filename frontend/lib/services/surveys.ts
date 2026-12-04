// Surveys (SUR-1, phase 8) have no backend yet: no surveys, so every response link is not found. The lists below
// stay empty until the API replaces them.
import type { DistributionStat, Survey, SurveyResponse, ThemeInsight } from '@/features/surveys/types'

const SURVEYS: Survey[] = []
const RESPONSES: SurveyResponse[] = []
const THEMES: ThemeInsight[] = []
const DISTRIBUTION: DistributionStat[] = []

export async function getSurveys(): Promise<Survey[]> {
  return SURVEYS
}

export async function getSurveyByToken(token: string): Promise<Survey | undefined> {
  return SURVEYS.find((survey) => survey.token === token)
}

export async function getSurveyResponses(surveyId: string): Promise<SurveyResponse[]> {
  return RESPONSES.filter((response) => response.surveyId === surveyId)
}

export async function getThemeInsights(surveyId: string): Promise<ThemeInsight[]> {
  return THEMES.filter((insight) => insight.surveyId === surveyId)
}

export async function getDistributionStats(surveyId: string): Promise<DistributionStat[]> {
  return DISTRIBUTION.filter((stat) => stat.surveyId === surveyId)
}
