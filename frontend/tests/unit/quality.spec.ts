import { expect, test } from '@playwright/test'
import { nextAuditStatus, EVIDENCE_CODE } from '@/features/audits/utils'
import type { Kpi } from '@/features/kpis/types'
import { formatKpiValue, gapToTarget, missedTargetStatement } from '@/features/kpis/utils'
import { draftProblems, emptyDraft, nextQuestionId, parseOptions, toDraft, toInput } from '@/features/surveys/draft'
import type { Survey } from '@/features/surveys/types'

test.describe('survey builder (SUR-1)', () => {
  test('options are "English | Arabic | Urdu", one per line, with unique values', () => {
    const options = parseOptions('Yes | نعم | ہاں\n\nNot sure\nYes')
    expect(options).toEqual([
      { value: 'yes', label: { en: 'Yes', ar: 'نعم', ur: 'ہاں' } },
      { value: 'not-sure', label: { en: 'Not sure', ar: '', ur: '' } },
      { value: 'yes-3', label: { en: 'Yes', ar: '', ur: '' } },
    ])
  })

  test('a draft survives the round trip to the API shape', () => {
    const survey: Survey = {
      id: 's1',
      token: 't',
      title: { en: 'Exit survey', ar: 'استبيان التخرج', ur: '' },
      audience: 'alumni',
      status: 'draft',
      closesOn: null,
      questions: [
        { id: 'q1', type: 'rating', prompt: { en: 'Overall?' }, options: [], required: true },
        {
          id: 'q2',
          type: 'single',
          prompt: { en: 'Recommend?', ar: 'توصي؟', ur: 'سفارش؟' },
          options: [
            { value: 'yes', label: { en: 'Yes', ar: 'نعم', ur: 'ہاں' } },
            { value: 'no', label: { en: 'No' } },
          ],
          required: false,
        },
      ],
      responses: 0,
      createdAt: '2026-12-01T00:00:00Z',
    }
    const draft = toDraft(survey)
    expect(draft.questions[1].optionsText).toBe('Yes | نعم | ہاں\nNo')
    const input = toInput(draft)
    expect(input.closesOn).toBeNull()
    expect(input.questions[0].options).toEqual([])
    expect(input.questions[1].options.map((option) => option.value)).toEqual(['yes', 'no'])
    expect(input.questions[1].prompt).toEqual({ en: 'Recommend?', ar: 'توصي؟', ur: 'سفارش؟' })
  })

  test('the builder names what the API would refuse', () => {
    const draft = emptyDraft()
    expect(draftProblems(draft)).toEqual({ title: true, questions: ['q1'] })
    draft.title.en = 'Survey'
    draft.questions[0].prompt.en = 'Choose'
    draft.questions[0].type = 'single'
    draft.questions[0].optionsText = 'Only one'
    expect(draftProblems(draft)).toEqual({ title: false, questions: ['q1'] })
    draft.questions[0].optionsText = 'One\nTwo'
    expect(draftProblems(draft)).toEqual({ title: false, questions: [] })
  })

  test('new question ids never collide after a removal', () => {
    const draft = emptyDraft()
    draft.questions.push({ ...draft.questions[0], id: 'q3' })
    expect(nextQuestionId(draft.questions)).toBe('q4')
  })
})

const KPI: Kpi = {
  id: 'k1',
  code: 'KPI-1',
  name: 'Retention',
  category: 'students',
  unit: 'percent',
  direction: 'higher',
  target: 85,
  frequency: 'annual',
  ownerRole: 'qaDirector',
  values: [{ period: '2025', value: 80.5, note: '', recordedBy: 'A', recordedAt: '2026-01-01T00:00:00Z' }],
  latest: 80.5,
  onTarget: false,
  openFindings: 0,
}

test.describe('KPIs and findings (KPI-1, AUD-1)', () => {
  test('gap to target is positive when better, in either direction', () => {
    expect(gapToTarget(KPI)).toBe(-4.5)
    expect(gapToTarget({ ...KPI, direction: 'lower', target: 20, latest: 18 })).toBe(2)
    expect(gapToTarget({ ...KPI, latest: null })).toBeNull()
  })

  test('values carry their unit', () => {
    expect(formatKpiValue(80.5, 'percent', 'en')).toBe('80.5%')
    expect(formatKpiValue(18, 'ratio', 'en')).toBe('18:1')
    expect(formatKpiValue(1200, 'number', 'en')).toBe('1,200')
  })

  test('a missed target becomes a finding statement', () => {
    const format = (template: string, values: Record<string, string | number>) =>
      template.replace(/\{(\w+)\}/g, (_, key: string) => String(values[key]))
    expect(missedTargetStatement(KPI, format, '{name} was {value} in {period}, against {target}.', 'en')).toBe(
      'Retention was 80.5% in 2025, against 85%.',
    )
    expect(missedTargetStatement({ ...KPI, values: [] }, format, '{name}', 'en')).toBe('')
  })

  test('audits move forward only, and evidence codes have one shape', () => {
    expect(nextAuditStatus('planned')).toBe('inProgress')
    expect(nextAuditStatus('inProgress')).toBe('completed')
    expect(nextAuditStatus('completed')).toBeNull()
    expect(EVIDENCE_CODE.test('EV-001')).toBe(true)
    expect(EVIDENCE_CODE.test('ev-001')).toBe(false)
    expect(EVIDENCE_CODE.test('EV-01')).toBe(false)
  })
})

test('self-study citations follow the API rule: EV- and 3 to 6 digits, whole words, each once (ACC-3)', async () => {
  const { citationCodes } = await import('@/features/accreditation/self-study')
  expect(citationCodes('See EV-001, EV-999998 and EV-001 again; not XEV-002 or EV-12 or EV-1234567.')).toEqual(['EV-001', 'EV-999998'])
})
