import { z } from 'zod'
import type { Survey, SurveyQuestion } from './types'

const MAX_TEXT_LENGTH = 2000

function questionValueSchema(question: SurveyQuestion): z.ZodType<number | string> {
  if (question.type === 'rating') {
    return z.number().int().min(1).max(5)
  }
  if (question.type === 'single') {
    const allowed = new Set(question.options.map((option) => option.value))
    return z.string().refine((value) => allowed.has(value), { message: 'Choose one of the listed options.' })
  }
  const text = z.string().trim().max(MAX_TEXT_LENGTH)
  return question.required ? text.min(1, { message: 'This answer is required.' }) : text
}

// Validates a submitted answers object against the survey's own questions.
export function buildAnswersSchema(survey: Survey) {
  const shape = Object.fromEntries(
    survey.questions.map((question) => {
      const valueSchema = questionValueSchema(question)
      return [question.id, question.required ? valueSchema : valueSchema.optional()]
    }),
  )
  return z.object(shape)
}
