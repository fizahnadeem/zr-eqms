// Demo roles from 1-requirements.md section 1.3. The server enforces these again once the API exists.
export const ROLE_IDS = [
  'qaDirector',
  'dean',
  'programCoordinator',
  'faculty',
  'externalReviewer',
  'universityAdmin',
] as const

export type RoleId = (typeof ROLE_IDS)[number]

const EDITOR_ROLES: readonly RoleId[] = ['qaDirector', 'dean', 'programCoordinator', 'faculty']
const APPROVER_ROLES: readonly RoleId[] = ['qaDirector', 'dean']
const REVIEWER_ROLES: readonly RoleId[] = ['qaDirector', 'dean', 'programCoordinator']
const ADMIN_ROLES: readonly RoleId[] = ['qaDirector', 'universityAdmin']

/** Create, update and delete records such as evidence, mappings and course files. */
export function canEdit(role: RoleId): boolean {
  return EDITOR_ROLES.includes(role)
}

/** Final sign-off on self-study sections and course reports. */
export function canApprove(role: RoleId): boolean {
  return APPROVER_ROLES.includes(role)
}

/** Accept, change or reject AI verdict suggestions (AI-3). */
export function canReview(role: RoleId): boolean {
  return REVIEWER_ROLES.includes(role)
}

/**
 * Link a course to its Moodle course: it decides where the course's marks come from, so the Edit right is not
 * enough (security review). Every whole-university editor (QA Director) also has the Review right.
 */
export function canLinkMoodle(role: RoleId): boolean {
  return canEdit(role) && canReview(role)
}

/** Users, roles and settings for the university. */
export function canAdminister(role: RoleId): boolean {
  return ADMIN_ROLES.includes(role)
}
