import type { SubayParseResult } from './subayImportService'

export const AUTOSYNC_MAX_FILE_BYTES = 50 * 1024 * 1024

type AutoSyncFormat = 'fy2024_below' | 'fy2025_above'
export type AutoSyncInput = { name: string; parsed: SubayParseResult }
export type AutoSyncFileSummary = {
  name: string
  format: AutoSyncFormat | null
  sourceRows: number
  eligibleRows: number
  warnings: number
  duplicateCodes: number
  outsideRegion: number
  wrongFundingYear: number
}
export type AutoSyncValidation = {
  files: AutoSyncFileSummary[]
  errors: string[]
  totalSourceRows: number
  totalEligibleRows: number
  totalWarnings: number
}

export function isAutoSyncSpreadsheet(file: Pick<File, 'name' | 'size'>) {
  return /\.xlsx?$/i.test(file.name) && file.size > 0 && file.size <= AUTOSYNC_MAX_FILE_BYTES
}

function expectedFormat(id: unknown): AutoSyncFormat | null {
  return id === 'fy2024_below' || id === 'fy2025_above' ? id : null
}

function isRegionX(raw: unknown) {
  const value = String(raw ?? '').trim().toUpperCase().replace(/[^A-Z0-9]+/g, ' ').trim()
  return /^(?:REGION )?(?:X|10)(?: NORTHERN MINDANAO)?$/.test(value) || value === 'NORTHERN MINDANAO'
}

/** Read-only checks. Never accesses Supabase, browser credentials, or the network. */
export function validateAutoSyncPair(inputs: AutoSyncInput[]): AutoSyncValidation {
  const errors: string[] = []
  const formats = new Set<AutoSyncFormat>()
  const seenCodes = new Set<string>()
  if (inputs.length !== 2) errors.push('Select exactly two files: one legacy extract and one RBME extract.')

  const files = inputs.map(({ name, parsed }): AutoSyncFileSummary => {
    const format = expectedFormat(parsed.detectedFormat?.id)
    const summary: AutoSyncFileSummary = {
      name,
      format,
      sourceRows: parsed.sourceRows.length,
      eligibleRows: parsed.records.length,
      warnings: parsed.issues.length,
      duplicateCodes: 0,
      outsideRegion: 0,
      wrongFundingYear: 0,
    }
    if (!format) {
      errors.push(`${name}: the file is not a supported SubayBAYAN legacy or RBME extract.`)
      return summary
    }
    if (formats.has(format)) errors.push(`${name}: both files must be from different SubayBAYAN modules.`)
    formats.add(format)
    if (parsed.sourceRows.length === 0 || parsed.records.length === 0) {
      errors.push(`${name}: no genuine or eligible project records detected.`)
    }
    if (parsed.issues.some((issue) => /skipped sheet|no supported masterlist format/i.test(issue.message))) {
      errors.push(`${name}: one or more nonempty sheets were not recognized. Review the source workbook.`)
    }
    if (parsed.sourceRows.some((row) => row.sourceFormat !== format || row.sourceData.formatId !== format) ||
        parsed.records.some((record) => record.subayFormat !== format)) {
      errors.push(`${name}: mixed template formats detected in a single workbook.`)
    }
    const regionIndex = format === 'fy2024_below' ? 3 : 1
    const yearIndex = format === 'fy2024_below' ? 11 : 10
    // Validate archived genuine source rows too, including pre-2017 records and
    // duplicate codes filtered out by the normal importer.
    for (const row of parsed.sourceRows) {
      const code = (row.projectCode || '').trim().toUpperCase()
      if (!code || seenCodes.has(code)) summary.duplicateCodes += 1
      if (code) seenCodes.add(code)
      if (!isRegionX(row.sourceData.values[regionIndex])) summary.outsideRegion += 1
      const rawYear = String(row.sourceData.values[yearIndex] ?? '').trim()
      const match = rawYear.match(/\b(20\d{2}|19\d{2})\b/)
      const year = match ? Number(match[1]) : 0
      if (!year || (format === 'fy2024_below' ? year > 2024 : year < 2025)) summary.wrongFundingYear += 1
    }
    if (summary.duplicateCodes) errors.push(`${name}: ${summary.duplicateCodes} duplicate or missing project code(s) in the selected pair.`)
    if (summary.outsideRegion) errors.push(`${name}: ${summary.outsideRegion} record(s) do not have a verified Region X identifier.`)
    if (summary.wrongFundingYear) errors.push(`${name}: ${summary.wrongFundingYear} record(s) are outside the expected funding-year cohort.`)
    return summary
  })

  if (!formats.has('fy2024_below') || !formats.has('fy2025_above')) {
    errors.push('Both required extract formats must be present: FY 2024 and below, and FY 2025 and above.')
  }
  return {
    files,
    errors,
    totalSourceRows: files.reduce((sum, file) => sum + file.sourceRows, 0),
    totalEligibleRows: files.reduce((sum, file) => sum + file.eligibleRows, 0),
    totalWarnings: files.reduce((sum, file) => sum + file.warnings, 0),
  }
}
