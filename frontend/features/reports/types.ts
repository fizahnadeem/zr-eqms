// Report builder (GOV-1, phase 11, slice 9): api/app/schemas/reports.py.
export type Dataset = 'evidence' | 'criteria' | 'findings' | 'actions' | 'risks' | 'kpis'
export type ColumnType = 'text' | 'enum' | 'date' | 'number' | 'bool'
export type FilterOp = 'eq' | 'ne' | 'contains' | 'before' | 'after' | 'min' | 'max' | 'is'
export type Cell = string | number | boolean | null

export interface ColumnInfo {
  key: string
  type: ColumnType
  options: string[]
}

export interface DatasetInfo {
  key: Dataset
  columns: ColumnInfo[]
  available: boolean
}

export interface ReportFilter {
  column: string
  op: FilterOp
  value: string
}

export interface ReportDefinition {
  dataset: Dataset
  columns: string[]
  filters: ReportFilter[]
  groupBy: string | null
  sortBy: string | null
  sortDesc: boolean
}

export interface ReportResult {
  dataset: Dataset
  columns: string[]
  rows: Cell[][]
  total: number
  truncated: boolean
  groups: { value: Cell; count: number }[] | null
}

export interface SavedReport {
  id: string
  name: string
  definition: ReportDefinition
  createdBy: string
  createdById: string | null
  createdAt: string
  updatedAt: string
  canChange: boolean
}

/** The operators each column type allows, the first being the default. Matches services/reports.py OPS. */
export const OPS: Record<ColumnType, FilterOp[]> = {
  text: ['contains', 'eq'],
  enum: ['eq', 'ne'],
  date: ['before', 'after'],
  number: ['min', 'max'],
  bool: ['is'],
}

/** A new report on a dataset: its first three columns, nothing filtered. */
export function startDefinition(info: DatasetInfo): ReportDefinition {
  return { dataset: info.key, columns: info.columns.slice(0, 3).map((c) => c.key), filters: [], groupBy: null, sortBy: null, sortDesc: false }
}

/** A filter for a column with its type's default operator and value. */
export function newFilter(column: ColumnInfo): ReportFilter {
  return { column: column.key, op: OPS[column.type][0], value: column.type === 'enum' ? (column.options[0] ?? '') : column.type === 'bool' ? 'true' : '' }
}

/** Filters still being typed (no value) are left out of the request. */
export function readyDefinition(definition: ReportDefinition): ReportDefinition {
  return { ...definition, filters: definition.filters.filter((f) => f.value.trim() !== '') }
}
