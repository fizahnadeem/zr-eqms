export type SurveyLocale = 'en' | 'ar' | 'ur'

export interface LocalizedText {
  en: string
  ar?: string
  ur?: string
}

export type SurveyAudience = 'students' | 'alumni' | 'employers' | 'faculty'
export type SurveyStatus = 'draft' | 'open' | 'closed'
export type QuestionType = 'rating' | 'single' | 'text'
export type DistributionChannel = 'email' | 'whatsapp' | 'link'
export type Sentiment = 'positive' | 'neutral' | 'negative'

export interface SurveyOption {
  value: string
  label: LocalizedText
}

export interface SurveyQuestion {
  id: string
  type: QuestionType
  prompt: LocalizedText
  options: SurveyOption[]
  required: boolean
}

export interface Survey {
  id: string
  token: string
  title: LocalizedText
  audience: SurveyAudience
  status: SurveyStatus
  closesOn: string
  questions: SurveyQuestion[]
}

export type SurveyAnswerValue = number | string

export interface SurveyResponse {
  id: string
  surveyId: string
  submittedAt: string
  answers: Record<string, SurveyAnswerValue>
}

export interface ThemeInsight {
  surveyId: string
  theme: string
  mentions: number
  sentiment: Sentiment
  quote: string
}

export interface DistributionStat {
  surveyId: string
  channel: DistributionChannel
  sent: number
  opened: number
  completed: number
}
