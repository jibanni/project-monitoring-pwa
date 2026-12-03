export const REGISTRY_SORT_OPTIONS = [
  ['default', 'Original order'],
  ['recent', 'Recently modified'],
  ['name', 'Project name (A–Z)'],
  ['year', 'Funding year (newest)'],
  ['progress-low', 'Physical accomplishment (lowest)'],
  ['progress-high', 'Physical accomplishment (highest)'],
] as const

export type RegistrySort = typeof REGISTRY_SORT_OPTIONS[number][0]
export type RegistryView = 'list' | 'table'
export const REGISTRY_PAGE_SIZES = [25, 50, 100] as const
export type RegistryPageSize = typeof REGISTRY_PAGE_SIZES[number]

export type RegistrySortable = {
  id: string
  title: string
  updatedAt: string | null
  fundingYear: number | string | null | undefined
  physical: number | null
}

export function normalizeRegistrySort(value: unknown): RegistrySort {
  return REGISTRY_SORT_OPTIONS.some(([key]) => key === value) ? value as RegistrySort : 'default'
}

export function normalizeRegistryPageSize(value: unknown): RegistryPageSize {
  return REGISTRY_PAGE_SIZES.includes(value as RegistryPageSize) ? value as RegistryPageSize : 50
}

export function getRegistryPhysical(value: unknown): number | null {
  if (value == null || (typeof value !== 'number' && typeof value !== 'string') || String(value).trim() === '') return null
  const number = Number(String(value).replace(/,/g, '').trim())
  return Number.isFinite(number) ? Math.min(100, Math.max(0, number)) : null
}

function dateValue(value: string | null) {
  if (!value) return null
  const time = Date.parse(value)
  return Number.isFinite(time) ? time : null
}

function fundingYearValue(value: RegistrySortable['fundingYear']) {
  const match = String(value ?? '').trim().match(/^(?:FY\s*)?(\d{4})$/i)
  return match ? Number(match[1]) : null
}

function compareNumbers(a: number | null, b: number | null, descending: boolean) {
  // Missing data sorts after recorded values in either direction.
  if (a == null) return b == null ? 0 : 1
  if (b == null) return -1
  return descending ? b - a : a - b
}

const titleCollator = new Intl.Collator('en-PH', { numeric: true, sensitivity: 'base' })

export function sortRegistryRows<T extends RegistrySortable>(rows: readonly T[], sort: RegistrySort): T[] {
  if (sort === 'default') return [...rows]
  return [...rows].sort((a, b) => {
    let primary = 0
    switch (sort) {
      case 'recent': primary = compareNumbers(dateValue(a.updatedAt), dateValue(b.updatedAt), true); break
      case 'name': primary = titleCollator.compare(a.title, b.title); break
      case 'year': primary = compareNumbers(fundingYearValue(a.fundingYear), fundingYearValue(b.fundingYear), true); break
      case 'progress-low': primary = compareNumbers(a.physical, b.physical, false); break
      case 'progress-high': primary = compareNumbers(a.physical, b.physical, true); break
    }
    return primary || titleCollator.compare(a.title, b.title) || a.id.localeCompare(b.id)
  })
}

export function getRegistryPage<T>(rows: readonly T[], requestedIndex: number, size: RegistryPageSize) {
  const pageCount = Math.max(1, Math.ceil(rows.length / size))
  const index = Math.max(0, Math.min(pageCount - 1, Number.isFinite(requestedIndex) ? Math.floor(requestedIndex) : 0))
  const offset = index * size
  return {
    index,
    pageCount,
    start: rows.length ? offset + 1 : 0,
    end: Math.min(offset + size, rows.length),
    rows: rows.slice(offset, offset + size),
  }
}
