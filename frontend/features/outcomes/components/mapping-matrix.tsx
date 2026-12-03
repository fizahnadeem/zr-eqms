'use client'

import { useState } from 'react'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { SectionIntro } from '@/features/outcomes/components/outcome-tables'
import type { CloOutcome, ContributionLevel, PloOutcome } from '@/features/outcomes/types'
import { useI18n } from '@/lib/i18n/i18n-context'

const CONTRIBUTION_LEVELS: ContributionLevel[] = [0, 1, 2, 3]

interface MappingMatrixProps {
  clos: CloOutcome[]
  plos: PloOutcome[]
  disabled: boolean
  onChange: (cloId: string, ploCode: string, level: ContributionLevel) => void
}

export function MappingMatrix({ clos, plos, disabled, onChange }: MappingMatrixProps) {
  const { dict } = useI18n()
  const copy = dict.outcomes.mapping
  const [saved, setSaved] = useState(false)
  const levelLabels: Record<ContributionLevel, string> = {
    0: copy.none,
    1: copy.low,
    2: copy.medium,
    3: copy.high,
  }

  function handleChange(clo: CloOutcome, ploCode: string, value: string) {
    onChange(clo.id, ploCode, Number(value) as ContributionLevel)
    setSaved(true)
  }

  return (
    <div className="space-y-4">
      <SectionIntro title={copy.title} description={copy.description} />
      <p className="text-sm text-muted-foreground">{copy.legend}</p>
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
            {clos.map((clo) => (
              <TableRow key={clo.id}>
                <TableCell className="font-mono text-xs">{`${clo.courseCode} ${clo.code}`}</TableCell>
                {plos.map((plo) => {
                  const level: ContributionLevel = clo.contributions[plo.code] ?? 0
                  const label = copy.cellLabel
                    .replace('{clo}', `${clo.courseCode} ${clo.code}`)
                    .replace('{plo}', plo.code)
                    .replace('{level}', levelLabels[level].toLowerCase())
                  return (
                    <TableCell key={plo.code} className="text-center">
                      <select
                        aria-label={label}
                        value={level}
                        disabled={disabled}
                        onChange={(event) => handleChange(clo, plo.code, event.target.value)}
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
            ))}
          </TableBody>
        </Table>
      </div>
      {saved && (
        <p role="status" className="text-sm text-muted-foreground">
          {copy.saved}
        </p>
      )}
    </div>
  )
}
