import type { Dictionary } from '../en'
import { arAccreditation } from './accreditation'
import { arAcademics } from './academics'
import { arAudits } from './audits'
import { arCommon } from './common'
import { arCourseFiles } from './course-files'
import { arDashboard } from './dashboard'
import { arEvidence } from './evidence'
import { arAdmin } from './admin'
import { arAuth } from './auth'
import { arGovernance } from './governance'
import { arVendors } from './vendors'
import { arTransparency } from './transparency'
import { arKpis } from './kpis'
import { arOutcomes } from './outcomes'
import { arPlatform } from './platform'
import { arPlan } from './plan'
import { arRegulator } from './regulator'
import { arMoodle } from './moodle'
import { arReports } from './reports'
import { arSettings } from './settings'
import { arShell } from './shell'
import { arSurveys } from './surveys'

export const ar: Dictionary = {
  common: arCommon,
  shell: arShell,
  auth: arAuth,
  dashboard: arDashboard,
  accreditation: arAccreditation,
  plan: arPlan,
  regulator: arRegulator,
  evidence: arEvidence,
  outcomes: arOutcomes,
  courseFiles: arCourseFiles,
  surveys: arSurveys,
  kpis: arKpis,
  audits: arAudits,
  academics: arAcademics,
  governance: arGovernance,
  reports: arReports,
  moodle: arMoodle,
  admin: arAdmin,
  vendors: arVendors,
  transparency: arTransparency,
  settings: arSettings,
  platform: arPlatform,
}
