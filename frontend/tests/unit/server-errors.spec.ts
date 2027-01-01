import { expect, test } from '@playwright/test'
import { curriculumActionError, questionReviewError } from '@/features/academics/errors'
import { assistantErrorKey } from '@/features/assistant/api'
import { assistantErrorText } from '@/features/assistant/error-text'
import { digestErrorText } from '@/features/dashboard/digest-error'
import { goalChanged } from '@/features/governance/strategy'
import { offeringsFor, refusedSteps, templateFieldProblem, workflowProblem, type CourseChoice } from '@/features/governance/workflows'
import { moodleErrorText, runErrorText } from '@/features/moodle/error-text'
import { MOODLE_ERRORS } from '@/features/moodle/types'
import { ApiError, parseRetryAfter } from '@/lib/api/browser-client'
import { errorCode, invalidField, isOutOfScope, isTooLarge, retryAfterMinutes, retryAfterText } from '@/lib/api/server-errors'
import { dictionaries, interpolate } from '@/lib/i18n/dictionaries'
import { canLinkMoodle, ROLE_IDS } from '@/lib/permissions'

const { en, ar } = dictionaries
const limited = (seconds: number | null) => new ApiError(429, 'rate_limited', [], seconds)

test.describe('phase 11 QA: the API’s newer error codes', () => {
  test('Retry-After is read as seconds or as an HTTP date', () => {
    expect(parseRetryAfter('3600')).toBe(3600)
    expect(parseRetryAfter(' 90 ')).toBe(90)
    expect(parseRetryAfter(null)).toBeNull()
    expect(parseRetryAfter('soon')).toBeNull()
    const now = Date.parse('2026-01-01T10:00:00Z')
    expect(parseRetryAfter('Thu, 01 Jan 2026 10:15:00 GMT', now)).toBe(900)
    expect(parseRetryAfter('Thu, 01 Jan 2026 09:00:00 GMT', now)).toBe(0)
  })

  test('minutes to wait are rounded up, and only for a 429', () => {
    expect(retryAfterMinutes(limited(3600))).toBe(60)
    expect(retryAfterMinutes(limited(61))).toBe(2)
    expect(retryAfterMinutes(limited(900))).toBe(15)
    expect(retryAfterMinutes(limited(0))).toBe(1)
    expect(retryAfterMinutes(limited(null))).toBeNull()
    expect(retryAfterMinutes(new ApiError(503, 'unavailable', [], 60))).toBeNull()
    expect(retryAfterMinutes(new Error('boom'))).toBeNull()
  })

  test('"try again in N minutes" uses the language’s plural forms', () => {
    const say = (locale: 'en' | 'ar', seconds: number) =>
      retryAfterText(dictionaries[locale].common.serverErrors.tryAgainIn, locale, limited(seconds), interpolate)
    expect(say('en', 60)).toBe('Try again in 1 minute.')
    expect(say('en', 3600)).toBe('Try again in 60 minutes.')
    expect(say('ar', 60)).toBe('حاول مرة أخرى بعد دقيقة واحدة.')
    expect(say('ar', 120)).toBe('حاول مرة أخرى بعد دقيقتين.')
    expect(say('ar', 300)).toBe('حاول مرة أخرى بعد 5 دقائق.')
    expect(say('ar', 900)).toBe('حاول مرة أخرى بعد 15 دقيقة.')
    expect(retryAfterText(en.common.serverErrors.tryAgainIn, 'en', limited(null), interpolate)).toBe('')
  })

  test('the small classifiers', () => {
    expect(errorCode(new ApiError(409, 'goal_changed'))).toBe('goal_changed')
    expect(errorCode('nope')).toBeNull()
    expect(isTooLarge(new ApiError(422, 'request_too_large', ['text']))).toBe(true)
    expect(isTooLarge(new ApiError(422, 'validation_error'))).toBe(false)
    expect(isOutOfScope(new ApiError(404, 'not_found'))).toBe(true)
    expect(isOutOfScope(new ApiError(404, 'target_not_found'))).toBe(false)
    expect(goalChanged(new ApiError(409, 'goal_changed'))).toBe(true)
    expect(goalChanged(new ApiError(409, 'other'))).toBe(false)
  })

  test('assistant, drafting: too long, rate limited with and without Retry-After', () => {
    expect(assistantErrorKey(new ApiError(422, 'request_too_large', ['text']))).toBe('tooLarge')
    const tooLarge = new ApiError(422, 'request_too_large', ['text'])
    expect(assistantErrorText(tooLarge, en, 'en', interpolate)).toBe(en.shell.assistant.tooLarge)
    expect(assistantErrorText(tooLarge, en, 'en', interpolate, true)).toBe(en.shell.assistant.tooLargeDraft)
    expect(assistantErrorText(limited(3600), en, 'en', interpolate)).toBe(
      'You have asked many questions this hour. Try again in 60 minutes.',
    )
    expect(assistantErrorText(limited(null), en, 'en', interpolate)).toBe(en.shell.assistant.rateLimited)
    expect(assistantErrorText(new ApiError(409, 'no_marks'), en, 'en', interpolate, true)).toBe(en.shell.assistant.noMarks)
    expect(assistantErrorText(new ApiError(409, 'no_marks'), en, 'en', interpolate)).toBe(en.shell.assistant.failed)
    expect(assistantErrorText(new Error('boom'), ar, 'ar', interpolate)).toBe(ar.shell.assistant.failed)
  })

  test('the digest: too many signals, the hourly limit, anything else', () => {
    expect(digestErrorText(new ApiError(422, 'request_too_large'), en, 'en', interpolate)).toBe(en.dashboard.insights.digestTooLarge)
    expect(digestErrorText(limited(1800), en, 'en', interpolate)).toBe(`${en.dashboard.insights.digestRateLimited} Try again in 30 minutes.`)
    expect(digestErrorText(limited(null), ar, 'ar', interpolate)).toContain(ar.dashboard.insights.digestLater)
    expect(digestErrorText(new ApiError(502, 'assistant_failed'), en, 'en', interpolate)).toBe(en.dashboard.insights.digestFailed)
  })

  test('curriculum approve-step and question review', () => {
    expect(curriculumActionError(new ApiError(409, 'own_curriculum'))).toBe('own')
    expect(curriculumActionError(new ApiError(409, 'already_decided'))).toBe('changed')
    expect(curriculumActionError(new ApiError(409, 'curriculum_not_submitted'))).toBe('changed')
    expect(curriculumActionError(new ApiError(500, 'unexpected_error'))).toBeNull()
    expect(questionReviewError(new ApiError(409, 'question_not_draft'))).toBe('changed')
    expect(questionReviewError(new ApiError(409, 'question_not_reviewed'))).toBe('changed')
    expect(questionReviewError(new ApiError(409, 'own_question'))).toBe('own')
    expect(questionReviewError(new Error('boom'))).toBeNull()
  })

  test('workflow start and decide: 404 not_found is "not in your scope"', () => {
    expect(workflowProblem(new ApiError(404, 'not_found'))).toBe('outOfScope')
    expect(workflowProblem(new ApiError(409, 'already_decided'))).toBe('alreadyDecided')
    expect(workflowProblem(new ApiError(409, 'workflow_finished'))).toBe('finished')
    expect(workflowProblem(new ApiError(404, 'target_not_found'))).toBe('targetNotFound')
    expect(workflowProblem(new ApiError(500, 'unexpected_error'))).toBe('failed')
  })

  test('Moodle: new codes, failed runs and the Faculty link refusal', () => {
    for (const code of ['moodle_token_unreadable', 'moodle_course_already_linked', 'sync_in_progress', 'course_file_locked'] as const) {
      expect(MOODLE_ERRORS).toContain(code)
      expect(moodleErrorText(new ApiError(409, code), en)).toBe(en.moodle.errors[code])
    }
    expect(moodleErrorText(new ApiError(403, 'forbidden'), en, true)).toBe(en.moodle.course.linkForbidden)
    expect(moodleErrorText(new ApiError(403, 'forbidden'), en)).toBe(en.moodle.failed)
    expect(runErrorText('course_file_locked', ar)).toBe(ar.moodle.errors.course_file_locked)
    expect(runErrorText('something_new', en)).toBe(en.moodle.failed)
    expect(runErrorText(null, en)).toBe(en.moodle.failed)
    // A pull that met an unlink or a disconnect during its fetch (round 4, M-1): its own words in both languages.
    for (const dict of [en, ar]) {
      const text = runErrorText('moodle_course_not_linked', dict)
      expect(text).toBe(dict.moodle.runErrors.moodle_course_not_linked)
      expect(text).not.toBe(dict.moodle.errors.moodle_course_not_linked)
      expect(text).toBeTruthy()
    }
    expect(moodleErrorText(new ApiError(409, 'moodle_course_not_linked'), en)).toBe(en.moodle.errors.moodle_course_not_linked)
    expect(ROLE_IDS.filter(canLinkMoodle)).toEqual(['qaDirector', 'dean', 'programCoordinator'])
  })

  test('every new message exists in English and Arabic, with its placeholders', () => {
    for (const dict of [en, ar]) {
      for (const text of Object.values(dict.common.serverErrors.tryAgainIn)) expect(text).toBeTruthy()
      expect(dict.common.serverErrors.tryAgainIn.many).toContain('{minutes}')
      expect(dict.common.serverErrors.characters).toContain('{count}')
      expect(dict.common.serverErrors.outOfScope).toBeTruthy()
      expect(dict.governance.strategy.form.changedElsewhere).toContain('{code}')
      expect(dict.outcomes.mapping.locked).toContain('{course}')
      expect(dict.academics.curriculum.ownVersion).toBeTruthy()
      expect(dict.academics.questions.changedElsewhere).toBeTruthy()
      for (const key of ['rateLimitedNow', 'tooLarge', 'tooLargeDraft'] as const) expect(dict.shell.assistant[key]).toBeTruthy()
      for (const key of ['digestRateLimited', 'digestLater', 'digestTooLarge'] as const) expect(dict.dashboard.insights[key]).toBeTruthy()
      expect(dict.moodle.course.linkByReviewer).toBeTruthy()
    }
  })

  test('course chains: offerings of the typed code, and the API asking for one', () => {
    expect(workflowProblem(new ApiError(422, 'course_offering_required', ['courseId']))).toBe('offeringRequired')
    const list: CourseChoice[] = [
      { id: 'c-fall', code: 'CS101', term: 'Fall 2026', program: 'Computer Science' },
      { id: 'c-spring', code: 'cs101', term: 'Spring 2027', program: 'Computer Science' },
      { id: 'c-other', code: 'CS101', term: 'Fall 2026', program: 'Data Science' },
      { id: 'm-1', code: 'MATH1', term: 'Fall 2026', program: 'Computer Science' },
    ]
    const mine = (id: string) => id !== 'c-other'
    expect(offeringsFor(list, ' cs101 ', mine).map((o) => o.id)).toEqual(['c-fall', 'c-spring'])
    expect(offeringsFor(list, 'CS101', mine, true).map((o) => o.id)).toEqual(['c-fall', 'c-spring', 'c-other'])
    expect(offeringsFor(list, 'MATH1', mine)).toHaveLength(1)
    expect(offeringsFor(list, '', mine)).toEqual([])
    for (const dict of [en, ar]) {
      for (const key of ['offering', 'offeringHint', 'chooseOffering', 'offeringsLoading', 'offeringRequired'] as const) {
        expect(dict.governance.workflows.start[key], key).toBeTruthy()
      }
    }
    expect(en.governance.workflows.start.offeringRequired).toBe('This course has several offerings; choose one.')
  })

  test('blank names, titles and Return reasons: a 422 names the field it refused', () => {
    const blank = (...fields: string[]) => new ApiError(422, 'invalid_request', fields)
    expect(invalidField(blank('title'), 'title')).toBe(true)
    expect(invalidField(blank('steps.2.name'), 'steps')).toBe(true)
    expect(invalidField(blank('stepsCount'), 'steps')).toBe(false)
    expect(invalidField(blank('title'), 'name')).toBe(false)
    expect(invalidField(new ApiError(422, 'request_too_large', ['title']), 'title')).toBe(false)
    expect(invalidField(new ApiError(400, 'bad_request', ['title']), 'title')).toBe(false)
    expect(invalidField(new Error('boom'), 'title')).toBe(false)
    expect(workflowProblem(blank('note'))).toBe('needReason')
    expect(workflowProblem(new ApiError(422, 'note_required', ['note']))).toBe('needReason')
    expect(workflowProblem(blank('title'))).toBe('needTitle')
    expect(workflowProblem(blank('courseId'))).toBe('failed')
    expect(templateFieldProblem(blank('name'))).toBe('name')
    expect(templateFieldProblem(blank('steps.0.name'))).toBe('steps')
    expect(templateFieldProblem(blank('targetType'))).toBeNull()
    expect(templateFieldProblem(new ApiError(409, 'template_name_taken'))).toBeNull()
    expect(refusedSteps(blank('steps.2.name', 'steps.0.name', 'steps.2'), 3)).toEqual([0, 2])
    expect(refusedSteps(blank('steps'), 2)).toEqual([0, 1])
    expect(refusedSteps(blank('steps.9.name'), 2)).toEqual([0, 1])
    expect(refusedSteps(new Error('boom'), 1)).toEqual([0])
  })

  test('evidence outside the person’s scope on a chain start reads as "no record with this code"', () => {
    const failure = new ApiError(404, 'target_not_found')
    expect(isOutOfScope(failure)).toBe(false)
    expect(workflowProblem(failure)).toBe('targetNotFound')
    expect(en.governance.workflows.start.notFound).toBe('No record of that type has this code.')
  })

  test('the blank-field messages exist in English and Arabic', () => {
    for (const dict of [en, ar]) {
      expect(dict.governance.workflows.decide.needReason).toBeTruthy()
      expect(dict.governance.workflows.start.needTitle).toBeTruthy()
      expect(dict.governance.workflows.form.needName).toBeTruthy()
      expect(dict.governance.workflows.form.needSteps).toBeTruthy()
      expect(dict.audits.risks.form.needTitle).toBeTruthy()
    }
    expect(en.governance.workflows.decide.needReason).toBe('Give a reason for returning this step.')
    expect(ar.governance.workflows.decide.needReason).not.toBe(en.governance.workflows.decide.needReason)
  })
})
