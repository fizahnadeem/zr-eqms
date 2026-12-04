// Fixed reference date for mock data so server and client render identical dates.
export const MOCK_TODAY = '2026-12-03'

/** Evidence counts as "expiring" this many days before its expiry date. */
export const EXPIRY_WINDOW_DAYS = 30

/** Promised deletion window for "delete my data" requests (EVD-3). */
export const DELETION_WINDOW_DAYS = 7
// Backups are kept this many days (deploy/vm/backup), so erased data leaves them inside the 7-day window.
export const BACKUP_RETENTION_DAYS = 3

/** Upload limits (rule 3.4). */
export const MAX_UPLOAD_MB = 20
export const ACCEPTED_UPLOAD_EXTENSIONS = ['pdf', 'docx', 'xlsx', 'jpg', 'jpeg', 'png', 'tif', 'tiff'] as const

/** Shared mock store is persisted under this localStorage key. Bump the version when the state shape changes. */
export const STORE_STORAGE_KEY = 'eqms.store.v2'
