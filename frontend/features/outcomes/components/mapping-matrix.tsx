'use client'

import { useState } from 'react'
import { toast } from 'sonner'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { SectionIntro } from '@/features/outcomes/components/outcome-tables'
import type { CloOutcome, ContributionLevel, CourseOffering, PloOutcome } from '@/features/outcomes/types'
import { errorCode } from '@/lib/api/server-errors'
import { useI18n } from '@/lib/i18n/i18n-context'

const CONTRIBUTION_LEVELS: ContributionLevel[] = [0, 1, 2, 3]

interface MappingMatrixProps {
  courses: CourseOffering[]
  plos: PloOutcome[]
  disabled: boolean
  /** Phase 11: whether a course's mapping may be changed by the caller (role scoping). Default: every course. */
  editable?: (courseId: string) => boolean
  onChange: (cloId: string, ploId: string, level: ContributionLevel) => Promise<void>
}

/** OBE-1: each change is saved at once (PUT /v1/clos/{clo}/plos/{plo}), audited, and attainment recalculated. */
export function MappingMatrix({ courses, plos, disabled, editable = () => true, onChange }: MappingMatrixProps) {
  const { dict, format } = useI18n()
  const copy = dict.outcomes.mapping
  const [saving, setSaving] = useState<string | null>(null)
  const levelLabels: Record<ContributionLevel, string> = { 0: copy.none, 1: copy.low, 2: copy.medium, 3: copy.high }

  async function handleChange(course: CourseOffering, clo: CloOutcome, plo: PloOutcome, value: string) {
    const cell = `${clo.id}:${plo.id}`
    setSaving(cell)
    try {
      await onChange(clo.id, plo.id, Number(value) as ContributionLevel)
      toast.success(copy.saved)
    } catch (failure) {
      // 409 course_file_locked: the course file is approved, and its figures include this mapping.
      toast.error(errorCode(failure) === 'course_file_locked' ? format(copy.locked, { course: course.code }) : copy.failed)
    } finally {
      setSaving(null)
    }
  }

  return (
    <div className="space-y-4">
      <SectionIntro title={copy.title} description={copy.description} />
      <div className="overflow-x-auto rounded-lg border border-border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{dict.outcomes.clo.code}</TableHead>
              {plos.map((plo) => (
                <TableHead key={plo.code} title={plo.statement} className="text-center">
                  {plo.code}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {courses.flatMap((course) =>
              course.clos.map((clo) => (
                <TableRow key={clo.id}>
                  <TableCell className="whitespace-nowrap">
                    <span className="font-mono text-xs">{`${course.code} ${clo.code}`}</span>
                    <span className="block text-xs text-muted-foreground">{course.term}</span>
                  </TableCell>
                  {plos.map((plo) => {
                    const level: ContributionLevel = clo.contributions[plo.code] ?? 0
                    const label = format(copy.cellLabel, {
                      clo: `${course.code} ${clo.code}`,
                      plo: plo.code,
                      level: levelLabels[level].toLowerCase(),
                    })
                    return (
                      <TableCell key={plo.code} className="text-center">
                        <select
                          aria-label={label}
                          value={level}
                          disabled={disabled || !editable(course.id) || saving !== null}
                          aria-busy={saving === `${clo.id}:${plo.id}` || undefined}
                          onChange={(event) => void handleChange(course, clo, plo, event.target.value)}
                          className="h-8 rounded-md border border-input bg-background px-2 text-sm text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:opacity-60"
                        >
                          {CONTRIBUTION_LEVELS.map((option) => (
                            <option key={option} value={option}>
                              {levelLabels[option]}
                            </option>
                          ))}
                        </select>
                      </TableCell>
                    )
                  })}
                </TableRow>
              )),
            )}
          </TableBody>
        </Table>
      </div>
    </div>
  )
}
