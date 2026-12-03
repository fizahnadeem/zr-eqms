'use client'

import { StatusBadge } from '@/components/shared/status-badge'
import type { BankQuestion } from '@/features/academics/types'
import {
  BLOOM_LEVELS,
  HIGHER_ORDER_TARGET,
  bloomCounts,
  higherOrderShare,
  questionStatusTone,
} from '@/features/academics/utils'
import { useI18n } from '@/lib/i18n/i18n-context'

export function QuestionBank({ questions }: { questions: BankQuestion[] }) {
  const { dict } = useI18n()
  const counts = bloomCounts(questions)
  const share = higherOrderShare(questions)
  const meetsTarget = share >= HIGHER_ORDER_TARGET

  return (
    <div className="space-y-6">
      <p className="text-sm text-muted-foreground">{dict.academics.questions.description}</p>

      <section aria-labelledby="bloom-levels" className="space-y-4 rounded-lg border border-border bg-card p-5">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="bloom-levels" className="font-semibold">
            {dict.academics.questions.bloomTitle}
          </h2>
          <p className="text-sm tabular-nums text-muted-foreground">
            {`${dict.academics.questions.higherOrderShare}: ${Math.round(share * 100)}%`}
          </p>
        </div>

        <ul className="space-y-2">
          {BLOOM_LEVELS.map((level) => {
            const count = counts[level]
            const percent = questions.length === 0 ? 0 : Math.round((count / questions.length) * 100)
            return (
              <li key={level} className="grid grid-cols-[7rem_minmax(0,1fr)_2rem] items-center gap-3 text-sm">
                <span>{dict.academics.questions.bloom[level]}</span>
                <span aria-hidden="true" className="h-2 overflow-hidden rounded-full bg-muted">
                  <span className="block h-full bg-brand" style={{ width: `${percent}%` }} />
                </span>
                <span className="text-end tabular-nums">{count}</span>
              </li>
            )
          })}
        </ul>

        <p
          role="status"
          className={
            meetsTarget
              ? 'rounded-md border border-border bg-muted/50 px-3 py-2 text-sm'
              : 'rounded-md border border-warning bg-muted/50 px-3 py-2 text-sm'
          }
        >
          {meetsTarget ? dict.academics.questions.healthy : dict.academics.questions.lowShare}
        </p>
      </section>

      <div className="overflow-x-auto rounded-lg border border-border bg-card">
        <table className="w-full min-w-[46rem] text-sm">
          <caption className="sr-only">{dict.academics.questions.count}</caption>
          <thead className="bg-muted/50">
            <tr>
              <th scope="col" className="p-3 text-start font-medium">{dict.academics.questions.course}</th>
              <th scope="col" className="p-3 text-start font-medium">{dict.academics.questions.question}</th>
              <th scope="col" className="p-3 text-start font-medium">{dict.academics.questions.level}</th>
              <th scope="col" className="p-3 text-start font-medium">{dict.academics.questions.status}</th>
              <th scope="col" className="p-3 text-start font-medium">{dict.academics.questions.author}</th>
            </tr>
          </thead>
          <tbody>
            {questions.map((question) => (
              <tr key={question.id} className="border-t border-border align-top">
                <td className="p-3 tabular-nums">{question.course}</td>
                <td className="p-3 text-balance">{question.text}</td>
                <td className="p-3">{dict.academics.questions.bloom[question.bloom]}</td>
                <td className="p-3">
                  <StatusBadge tone={questionStatusTone(question.status)}>
                    {dict.academics.questions.questionStatus[question.status]}
                  </StatusBadge>
                </td>
                <td className="p-3 text-muted-foreground">{question.author}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}
