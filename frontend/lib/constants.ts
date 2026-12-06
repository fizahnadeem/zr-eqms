/** Programme learning outcome attainment target, in percent (dashboard and outcomes). */
export const PLO_TARGET = 70

/** Evidence counts as "expiring" this many days before its expiry date. */
export const EXPIRY_WINDOW_DAYS = 30

/** Promised deletion window for "delete my data" requests (EVD-3). */
export const DELETION_WINDOW_DAYS = 7
// Backups are kept this many days (deploy/vm/backup), so erased data leaves them inside the 7-day window.
export const BACKUP_RETENTION_DAYS = 3

/** Upload limits (rule 3.4). */
export const MAX_UPLOAD_MB = 20
/** Mirrors the API's REVIEWER_ACCESS_DEFAULT_DAYS and REVIEWER_ACCESS_MAX_DAYS (phase 9); the API decides. */
export const REVIEWER_ACCESS_DEFAULT_DAYS = 30
export const REVIEWER_ACCESS_MAX_DAYS = 90
/** The shell warns this many days before someone's access ends. */
export const ACCESS_WARNING_DAYS = 14
export const ACCEPTED_UPLOAD_EXTENSIONS = ['pdf', 'docx', 'xlsx', 'jpg', 'jpeg', 'png', 'tif', 'tiff'] as const

/** Shared mock store is persisted under this localStorage key. Bump the version when the state shape changes. */
export const STORE_STORAGE_KEY = 'eqms.store.v3'

/** Where universities ask for changes and about invoices (owner decision, phase 10). */
export const SUPPORT_EMAIL = 'info@zircomium.com'

/** Mirrors api/app/core/plans.py (COM-1); the API decides. */
export const PLAN_LIMITS = {
  basic: { maxUsers: 25, storageGb: 10, features: [] },
  pro: { maxUsers: 150, storageGb: 100, features: ['ai', 'outcomes', 'quality', 'extraRegulators'] },
  enterprise: { maxUsers: null, storageGb: 1000, features: ['ai', 'outcomes', 'quality', 'extraRegulators', 'sso'] },
} as const
