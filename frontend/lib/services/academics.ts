// Academics (ACD-1, phase 10) has no backend yet: every list is empty until it does. Replace these bodies with API
// calls then; the screens already handle empty lists.
import type { BankQuestion, CurriculumVersion, EarlyWarning, FacultyProfile, Rubric } from '@/features/academics/types'

export async function getCurriculumVersions(): Promise<CurriculumVersion[]> {
  return []
}

export async function getBankQuestions(): Promise<BankQuestion[]> {
  return []
}

export async function getRubrics(): Promise<Rubric[]> {
  return []
}

export async function getFacultyProfiles(): Promise<FacultyProfile[]> {
  return []
}

export async function getEarlyWarnings(): Promise<EarlyWarning[]> {
  return []
}
