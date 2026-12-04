// Outcomes (OBE-1, OBE-2, phase 7) have no backend yet: no educational objectives, programme outcomes or
// attainment until they do.
import type { AttainmentTrendPoint, CourseAttainment, PeoStatement, PloOutcome } from '@/features/outcomes/types'

export interface OutcomesData {
  peos: PeoStatement[]
  plos: PloOutcome[]
  courseAttainment: CourseAttainment[]
  trend: AttainmentTrendPoint[]
}

export async function getOutcomesData(): Promise<OutcomesData> {
  return { peos: [], plos: [], courseAttainment: [], trend: [] }
}
