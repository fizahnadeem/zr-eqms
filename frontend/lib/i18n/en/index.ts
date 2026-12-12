import { enAccreditation } from './accreditation'
import { enAcademics } from './academics'
import { enAudits } from './audits'
import { enCommon } from './common'
import { enCourseFiles } from './course-files'
import { enDashboard } from './dashboard'
import { enEvidence } from './evidence'
import { enAdmin } from './admin'
import { enAuth } from './auth'
import { enGovernance } from './governance'
import { enVendors } from './vendors'
import { enTransparency } from './transparency'
import { enKpis } from './kpis'
import { enOutcomes } from './outcomes'
import { enPlatform } from './platform'
import { enPlan } from './plan'
import { enRegulator } from './regulator'
import { enMoodle } from './moodle'
import { enReports } from './reports'
import { enSettings } from './settings'
import { enShell } from './shell'
import { enSurveys } from './surveys'

// English is the source dictionary. Every other locale must match its shape.
export const en = {
  common: enCommon,
  shell: enShell,
  auth: enAuth,
  dashboard: enDashboard,
  accreditation: enAccreditation,
  plan: enPlan,
  regulator: enRegulator,
  evidence: enEvidence,
  outcomes: enOutcomes,
  courseFiles: enCourseFiles,
  surveys: enSurveys,
  kpis: enKpis,
  audits: enAudits,
  academics: enAcademics,
  governance: enGovernance,
  reports: enReports,
  moodle: enMoodle,
  admin: enAdmin,
  vendors: enVendors,
  transparency: enTransparency,
  settings: enSettings,
  platform: enPlatform,
}

export type Dictionary = typeof en
