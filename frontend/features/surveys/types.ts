// Surveys (SUR-1, phase 8): shapes of the API in api/app/schemas/quality.py.
export type SurveyLocale = 'en' | 'ar' | 'ur'

export interface LocalizedText {
  en: string
  ar?: string
  ur?: string
}

export type SurveyAudience = 'students' | 'alumni' | 'employers' | 'faculty'
export type SurveyStatus = 'draft' | 'open' | 'closed'
export type QuestionType = 'rating' | 'single' | 'text'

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
  closesOn: string | null
  questions: SurveyQuestion[]
  responses: number
  createdAt: string
}

/** What a respondent receives from the public link: no id and no counts. `status` is open or closed. */
export interface PublicSurvey {
  token: string
  title: LocalizedText
  status: SurveyStatus
  closesOn: string | null
  questions: SurveyQuestion[]
}

export interface SurveyInput {
  title: LocalizedText
  audience: SurveyAudience
  closesOn: string | null
  questions: SurveyQuestion[]
}

export type SurveyAnswerValue = number | string

export interface QuestionResult {
  questionId: string
  type: QuestionType
  answered: number
  mean: number | null
  /** Rating 1-5, or option value, to count. */
  counts: Record<string, number>
  /** Newest first, at most 50. */
  texts: string[]
}

export interface SurveyResults {
  surveyId: string
  responses: number
  byLanguage: Partial<Record<SurveyLocale, number>>
  questions: QuestionResult[]
}
