'use client'

import { StatusBadge } from '@/components/shared/status-badge'
import type { FacultyProfile } from '@/features/academics/types'
import { formatPercent, workloadRatio, workloadState, workloadTone } from '@/features/academics/utils'
import { useI18n } from '@/lib/i18n/i18n-context'

export function FacultyProfiles({ profiles }: { profiles: FacultyProfile[] }) {
  const { dict, locale } = useI18n()

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">{dict.academics.faculty.description}</p>
      <div className="overflow-x-auto rounded-lg border border-border bg-card">
        <table className="w-full min-w-[52rem] text-sm">
          <caption className="sr-only">{dict.academics.faculty.workload}</caption>
          <thead className="bg-muted/50">
            <tr>
              <th scope="col" className="p-3 text-start font-medium">{dict.academics.faculty.name}</th>
              <th scope="col" className="p-3 text-start font-medium">{dict.academics.faculty.rank}</th>
              <th scope="col" className="p-3 text-end font-medium">{dict.academics.faculty.research}</th>
              <th scope="col" className="p-3 text-end font-medium">{dict.academics.faculty.advisees}</th>
              <th scope="col" className="p-3 text-start font-medium">{dict.academics.faculty.workload}</th>
            </tr>
          </thead>
          <tbody>
            {profiles.map((profile) => {
              const ratio = workloadRatio(profile)
              const state = workloadState(ratio)
              const percent = Math.min(Math.round(ratio * 100), 100)
              return (
                <tr key={profile.id} className="border-t border-border align-middle">
                  <th scope="row" className="p-3 text-start font-medium">{profile.name}</th>
                  <td className="p-3 text-muted-foreground">{profile.rank}</td>
                  <td className="p-3 text-end tabular-nums">{profile.researchOutputs}</td>
                  <td className="p-3 text-end tabular-nums">{profile.advisees}</td>
                  <td className="min-w-[14rem] p-3">
                    <div className="flex items-center gap-3">
                      <div
                        role="progressbar"
                        aria-label={`${profile.name}: ${dict.academics.faculty.workloadState[state]}`}
                        aria-valuemin={0}
                        aria-valuemax={100}
                        aria-valuenow={percent}
                        className="h-2 min-w-20 flex-1 overflow-hidden rounded-full bg-muted"
                      >
                        <div className="h-full bg-brand" style={{ width: `${percent}%` }} />
                      </div>
                      <span className="w-16 text-end text-xs tabular-nums text-muted-foreground">
                        {formatPercent(ratio * 100, locale)}
                      </span>
                    </div>
                    <div className="mt-2">
                      <StatusBadge tone={workloadTone(state)}>{dict.academics.faculty.workloadState[state]}</StatusBadge>
                    </div>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </div>
  )
}
