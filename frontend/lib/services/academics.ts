// Service functions return sample data. Replace their bodies with API calls when the backend exists.
import { BANK_QUESTIONS, CURRICULUM_VERSIONS, EARLY_WARNINGS, FACULTY_PROFILES, RUBRICS } from '@/features/academics/data'
import type {
  BankQuestion,
  CurriculumVersion,
  EarlyWarning,
  FacultyProfile,
  Rubric,
} from '@/features/academics/types'

export async function getCurriculumVersions(): Promise<CurriculumVersion[]> {
  return CURRICULUM_VERSIONS
}

export async function getBankQuestions(): Promise<BankQuestion[]> {
  return BANK_QUESTIONS
}

export async function getRubrics(): Promise<Rubric[]> {
  return RUBRICS
}

export async function getFacultyProfiles(): Promise<FacultyProfile[]> {
  return FACULTY_PROFILES
}

export async function getEarlyWarnings(): Promise<EarlyWarning[]> {
  return EARLY_WARNINGS
}
