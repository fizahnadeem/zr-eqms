// Turns the builder's editable fields into the API's survey shape and back (SUR-1). Options are written one per
// line as "English | Arabic | Urdu"; Arabic and Urdu are optional and fall back to English for respondents.
import type { LocalizedText, QuestionType, Survey, SurveyAudience, SurveyInput, SurveyOption, SurveyQuestion } from './types'

export interface DraftQuestion {
  id: string
  type: QuestionType
  prompt: Required<LocalizedText>
  optionsText: string
  required: boolean
}

export interface SurveyDraft {
  title: Required<LocalizedText>
  audience: SurveyAudience
  closesOn: string
  questions: DraftQuestion[]
}

const EMPTY_TEXT: Required<LocalizedText> = { en: '', ar: '', ur: '' }

function full(text: LocalizedText): Required<LocalizedText> {
  return { en: text.en, ar: text.ar ?? '', ur: text.ur ?? '' }
}

export function newQuestion(index: number): DraftQuestion {
  return { id: `q${index}`, type: 'rating', prompt: { ...EMPTY_TEXT }, optionsText: '', required: true }
}

export function emptyDraft(): SurveyDraft {
  return { title: { ...EMPTY_TEXT }, audience: 'students', closesOn: '', questions: [newQuestion(1)] }
}

export function nextQuestionId(questions: DraftQuestion[]): string {
  const used = new Set(questions.map((question) => question.id))
  let index = questions.length + 1
  while (used.has(`q${index}`)) index += 1
  return `q${index}`
}

export function toDraft(survey: Survey): SurveyDraft {
  return {
    title: full(survey.title),
    audience: survey.audience,
    closesOn: survey.closesOn ?? '',
    questions: survey.questions.map((question) => ({
      id: question.id,
      type: question.type,
      prompt: full(question.prompt),
      optionsText: question.options
        .map((option) => [option.label.en, option.label.ar ?? '', option.label.ur ?? ''].join(' | ').replace(/( \| )+$/, ''))
        .join('\n'),
      required: question.required,
    })),
  }
}

function slug(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 30)
}

export function parseOptions(text: string): SurveyOption[] {
  const used = new Set<string>()
  return text
    .split('\n')
    .map((line) => line.split('|').map((part) => part.trim()))
    .filter(([en]) => Boolean(en))
    .map(([en, ar = '', ur = ''], index) => {
      let value = slug(en) || `option-${index + 1}`
      while (used.has(value)) value = `${value}-${index + 1}`
      used.add(value)
      return { value, label: { en, ar, ur } }
    })
}

function trimmed(text: Required<LocalizedText>): LocalizedText {
  return { en: text.en.trim(), ar: text.ar.trim(), ur: text.ur.trim() }
}

export function toInput(draft: SurveyDraft): SurveyInput {
  const questions: SurveyQuestion[] = draft.questions.map((question) => ({
    id: question.id,
    type: question.type,
    prompt: trimmed(question.prompt),
    options: question.type === 'single' ? parseOptions(question.optionsText) : [],
    required: question.required,
  }))
  return { title: trimmed(draft.title), audience: draft.audience, closesOn: draft.closesOn || null, questions }
}

/** Problems the API would refuse, so the builder can say which question to fix before saving. */
export function draftProblems(draft: SurveyDraft): { title: boolean; questions: string[] } {
  const questions = draft.questions
    .filter((question) => !question.prompt.en.trim() || (question.type === 'single' && parseOptions(question.optionsText).length < 2))
    .map((question) => question.id)
  return { title: !draft.title.en.trim(), questions }
}
