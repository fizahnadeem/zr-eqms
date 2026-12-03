'use client'

import type { ContributionLevel } from '@/features/outcomes/types'
import { nowIso } from '@/lib/clock'
import { updateAudited } from '../eqms-store'

export function setContribution(cloId: string, ploCode: string, level: ContributionLevel) {
  updateAudited('mappingChanged', `${cloId} → ${ploCode}: ${level}`, (current) => ({
    ...current,
    clos: current.clos.map((clo) =>
      clo.id === cloId ? { ...clo, contributions: { ...clo.contributions, [ploCode]: level } } : clo,
    ),
  }))
}

export function recordMarksImport(rowCount: number) {
  updateAudited('marksImported', `${rowCount} rows`, (current) => ({
    ...current,
    marksImports: [{ id: `import-${current.marksImports.length + 1}-${rowCount}`, rowCount, importedAt: nowIso() }, ...current.marksImports],
  }))
}
