import * as XLSX from 'xlsx'
import {
  REGION10_PROVINCE_NAMES,
  canonicalizeRegion10ProvinceOrHuc,
  isRegion10Huc,
} from '../data/region10Directory'
import { toProjectTitleCase } from '../utils/projectTitleCase'
import { normalizeFundingProgramName } from '../utils/program'
import { getLatestNumberedIndex, getMonthlyValue, parseMonthlyPercentage } from '../utils/subayMonthlyUpdate'

/*
  PMS10 SubayBAYAN guided parser.

  This parser intentionally supports three guided masterlist formats:
  - SubayBAYAN FY 2024 and below extract
  - SubayBAYAN FY 2025 and above extract
  - SGLGIF Portal projects extraction

  It avoids relying on column guessing for critical fields. Format detection is
  based on header signatures, then each format is parsed through a fixed profile.
*/

export const SUBAY_MIN_FUNDING_YEAR = 2017

export type SubayFormatId = 'fy2024_below' | 'fy2025_above' | 'sglgif_portal' | 'unknown'

export type SubayDetectedFormat = {
  id: SubayFormatId
  label: string
  confidence: number
  headerRowNumber: number
  dataStartRowNumber: number
}

export type SubayImportRecord = {
  rowNumber: number
  sheetName: string
  projectCode: string
  projectTitle: string
  region: string
  province: string
  municipality: string
  barangay: string
  description: string
  fundingYear: number | null
  fundingSource: string
  projectType: string
  status: string
  physicalAccomplishment: number | null
  targetPhysicalAccomplishment: number | null
  financialAccomplishment: number | null
  disbursementAmount: number | null
  revertedFunds: number | null
  riskLevel: string
  implementingOffice: string
  contractor: string
  budget: number
  contractAmount: number
  startDate: string | null
  targetCompletionDate: string | null
  contractExpirationDate: string | null
  revisedContractExpirationDate: string | null
  nadaiDate: string | null
  sourceData: {
    formatId: SubayFormatId
    formatLabel: string
    sheetName: string
    sourceRowNumber: number
    headerRows: string[][]
    values: string[]
  }
  sourceSummary: string
  subayFormat: SubayFormatId
  subayFormatLabel: string
  validationWarnings: string[]
}

export type SubaySourceRow = {
  projectCode: string | null
  sourceFormat: SubayFormatId
  sourceFormatLabel: string
  sheetName: string
  rowNumber: number
  sourceData: SubayImportRecord['sourceData']
}

export type SubayImportIssue = {
  rowNumber: number
  sheetName: string
  message: string
}

export type SubayParseResult = {
  records: SubayImportRecord[]
  sourceRows: SubaySourceRow[]
  issues: SubayImportIssue[]
  detectedSheets: string[]
  detectedFormat: SubayDetectedFormat | null
}

type HeaderKey =
  | 'projectOwner'
  | 'projectCode'
  | 'projectTitle'
  | 'region'
  | 'province'
  | 'municipality'
  | 'barangay'
  | 'exactLocation'
  | 'description'
  | 'fundingYear'
  | 'fundingSource'
  | 'projectType'
  | 'subProjectType'
  | 'procurementType'
  | 'beneficiaries'
  | 'status'
  | 'physicalStatus'
  | 'physicalAccomplishment'
  | 'targetPhysicalAccomplishment'
  | 'actualPhysicalAccomplishment'
  | 'slippage'
  | 'financialAccomplishment'
  | 'disbursementAmount'
  | 'riskLevel'
  | 'remarks'
  | 'implementingOffice'
  | 'contractor'
  | 'budget'
  | 'contractAmount'
  | 'startDate'
  | 'ntpDate'
  | 'targetCompletionDate'
  | 'contractExpirationDate'
  | 'revisedContractExpirationDate'
  | 'nadaiDate'

type SubayFormatProfile = {
  id: SubayFormatId
  label: string
  expectedHeaderRowNumber: number
  dataStartOffset: number
  requiredSignature: string[]
  strongSignature: string[]
  columns: Partial<Record<HeaderKey, number>>
}

const FY_2024_BELOW_PROFILE: SubayFormatProfile = {
  id: 'fy2024_below',
  label: 'SubayBAYAN FY 2024 and Below Format',
  expectedHeaderRowNumber: 2,
  dataStartOffset: 1,
  requiredSignature: ['PROGRAM', 'PROJECT CODE', 'PROJECT TITLE', 'REGION', 'PROVINCE', 'CITY MUNICIPALITY', 'FUNDING YEAR'],
  strongSignature: ['EXACT LOCATION', 'PROJECT DESCRIPTION', 'TOTAL PROJECT COST', 'CONTRACT DETAILS'],
  columns: {
    fundingSource: 0, // A PROGRAM
    projectCode: 1, // B PROJECT CODE
    projectTitle: 2, // C PROJECT TITLE
    region: 3, // D REGION
    province: 4, // E PROVINCE
    municipality: 5, // F CITY/MUNICIPALITY
    barangay: 6, // G BARANGAY
    exactLocation: 7, // H EXACT LOCATION
    description: 9, // J PROJECT DESCRIPTION
    fundingYear: 11, // L FUNDING YEAR
    projectType: 12, // M TYPE OF PROJECT
    subProjectType: 13, // N SUB-TYPE OF PROJECT
    procurementType: 14, // O PROCUREMENT TYPE
    beneficiaries: 16, // Q BENEFICIARIES
    status: 17, // R STATUS
    remarks: 18, // S REMARKS
    budget: 28, // AC TOTAL PROJECT COST
    implementingOffice: 29, // AD IMPLEMENTING UNIT
    contractor: 36, // AK NAME OF CONTRACTOR
    contractAmount: 37, // AL CONTRACT PRICE
    targetCompletionDate: 41, // AP INTENDED COMPLETION DATE under Contract Details
    ntpDate: 42, // AQ DATE OF RECEIPT OF NTP
    contractExpirationDate: 43, // AR DATE OF EXPIRATION OF CONTRACT
    physicalAccomplishment: 60, // BI TOTAL ACCOMPLISHMENT
    revisedContractExpirationDate: 61, // BJ DATE, used as accomplishment date only when completed
    disbursementAmount: 63, // BL DISBURSEMENTS - AMOUNT
    nadaiDate: 67, // BP Date of NADAI
  },
}

const FY_2025_ABOVE_PROFILE: SubayFormatProfile = {
  id: 'fy2025_above',
  label: 'SubayBAYAN FY 2025 and Above Format',
  expectedHeaderRowNumber: 9,
  dataStartOffset: 2,
  requiredSignature: ['PROJECT OWNER', 'REGION', 'PROVINCE', 'CITY MUNICIPALITY', 'PROJECT CODE', 'PROJECT TITLE', 'PROGRAM', 'FUNDING YEAR'],
  strongSignature: ['COMPONENT DETAILS', 'TOTAL PROGRAM PROJECT COST', 'TARGET OWPA TO DATE', 'LATEST OWPA TO DATE', 'RISK LEVEL'],
  columns: {
    projectOwner: 0, // A PROJECT OWNER
    region: 1, // B REGION
    province: 2, // C PROVINCE
    municipality: 3, // D CITY/MUNICIPALITY
    barangay: 4, // E BARANGAY
    projectCode: 5, // F PROJECT CODE
    projectTitle: 6, // G PROJECT TITLE
    description: 7, // H COMPONENT DETAILS
    fundingSource: 8, // I PROGRAM
    projectType: 9, // J PROJECT TYPE
    fundingYear: 10, // K FUNDING YEAR
    status: 18, // S APPROVAL STATUS
    physicalStatus: 19, // T PHYSICAL STATUS
    nadaiDate: 20, // U HAS NADAI? e.g. "Yes - July 17, 2025 at 09:33 AM"
    budget: 42, // AQ TOTAL PROGRAM / PROJECT COST
    targetPhysicalAccomplishment: 86, // CI TARGET OWPA TO DATE (%)
    actualPhysicalAccomplishment: 87, // CJ ACTUAL OWPA TO DATE (%)
    physicalAccomplishment: 88, // CK LATEST OWPA TO DATE (%)
    slippage: 89, // CL SLIPPAGE
    riskLevel: 90, // CM RISK LEVEL
    remarks: 93, // CP REMARKS
    implementingOffice: 117, // DN IMPLEMENTING UNIT
    targetCompletionDate: 120, // DQ INTENDED COMPLETION DATE
    startDate: 121, // DR ACTUAL START DATE
    contractor: 122, // DS CONTRACTOR
    contractAmount: 126, // DW CONTRACT AMOUNT
    ntpDate: 129, // DZ NTP
    contractExpirationDate: 130, // EA EXPIRATION DATE
    disbursementAmount: 85, // CH DISBURSEMENT - TOTAL
  },
}

const SGLGIF_PORTAL_PROFILE: SubayFormatProfile = {
  id: 'sglgif_portal',
  label: 'SGLGIF Portal Projects Extraction',
  expectedHeaderRowNumber: 2,
  dataStartOffset: 1,
  requiredSignature: [
    'YEAR',
    'REGION',
    'PROVINCE',
    'LGU',
    'TITLE',
    'AMOUNT',
    'TYPE',
    'CATEGORY',
    'STATUS',
  ],
  strongSignature: ['LGU REFERENCE CODE'],
  columns: {
    projectCode: 0, // A LGU Reference Code, used to build a stable import key
    fundingYear: 2, // C Year
    region: 3, // D Region
    province: 4, // E Province
    municipality: 5, // F LGU
    projectTitle: 8, // I Title
    budget: 9, // J Amount
    projectType: 10, // K Type
    description: 11, // L Category
    status: 12, // M Status
  },
}

const FORMAT_PROFILES = [
  FY_2024_BELOW_PROFILE,
  FY_2025_ABOVE_PROFILE,
  SGLGIF_PORTAL_PROFILE,
]

function textValue(value: unknown) {
  if (value === null || value === undefined) return ''
  return String(value).replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim()
}

function normalizeHeader(value: unknown) {
  return textValue(value)
    .toUpperCase()
    .replace(/&/g, ' AND ')
    .replace(/[^A-Z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function normalizeComparable(value: unknown) {
  return textValue(value)
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function normalizeProjectCode(value: unknown) {
  return textValue(value).toUpperCase()
}

function buildSglgifProjectCode(
  row: unknown[],
  profile: SubayFormatProfile,
  fundingYear: number | null,
) {
  const rawReferenceCode = textValue(getProfileCell(row, profile, 'projectCode'))
    .replace(/\.0+$/, '')
  const referenceCode = rawReferenceCode.replace(/\D/g, '')

  if (!fundingYear || referenceCode.length !== 10) return ''

  return `SGLGIF-${fundingYear}-${referenceCode}`
}

function getCell(row: unknown[], columnIndex: number | undefined) {
  if (columnIndex === undefined || columnIndex < 0) return ''
  return row[columnIndex]
}

function getProfileCell(row: unknown[], profile: SubayFormatProfile, key: HeaderKey) {
  return getCell(row, profile.columns[key])
}

function parseNumber(value: unknown) {
  const rawValue = textValue(value)

  if (!rawValue) return 0

  // Some 2025+ columns contain numbered monthly reports like:
  // 1). 20.00
  // 2). 10.00
  // For project-level fields, use the last numeric value, which normally
  // represents the latest/project-level value in SubayBAYAN exports.
  const numericMatches = rawValue
    .replace(/[₱,%]/g, '')
    .match(/-?\d+(?:,\d{3})*(?:\.\d+)?|-?\d+(?:\.\d+)?/g)

  if (!numericMatches?.length) return 0

  const lastValue = numericMatches[numericMatches.length - 1].replace(/,/g, '')
  const parsed = Number(lastValue)

  return Number.isFinite(parsed) ? parsed : 0
}

function parseCurrencyTotal(...values: unknown[]) {
  return values.reduce<number>((total, value) => total + parseNumber(value), 0)
}

function parsePercent(value: unknown) {
  const parsed = parseNumber(value)

  if (parsed < 0) return 0
  if (parsed > 100) return 100

  return parsed
}

function parseNullableNumber(value: unknown) {
  const rawValue = textValue(value)

  if (!rawValue) return null

  const parsed = parseNumber(value)

  return Number.isFinite(parsed) ? parsed : null
}

function calculateFinancialAccomplishment(
  disbursementAmount: number | null,
  projectCost: number,
  revertedFunds: number | null,
) {
  if ((disbursementAmount === null && revertedFunds === null) || projectCost <= 0) return null

  // Fund-accounted-for metric requested for PMS10:
  // disbursement + the amount formally returned to the National Treasury.
  // Reverted funds are NOT disbursements and must be retained separately.
  // The denominator remains the imported total project cost.
  const percentage = ((disbursementAmount ?? 0) + (revertedFunds ?? 0)) / projectCost * 100

  if (!Number.isFinite(percentage)) return null
  if (percentage < 0) return 0
  if (percentage > 100) return 100

  return percentage
}

/**
 * Reverted funds are not at a stable offset across SubayBAYAN export layouts.
 * Read only a header explicitly mentioning "revert", never infer from a
 * nearby "remaining", "balance", or "allocation" column.
 */
function findRevertedFundsColumn(headerRows: string[][]): number | null {
  if (!headerRows.length) return null
  const maxColumns = Math.max(...headerRows.map((header) => header.length))
  for (let col = 0; col < maxColumns; col += 1) {
    const labels = headerRows.map((headers) => normalizeHeader(headers[col] || ''))
    const directlyLabeled = labels.some((label) =>
      (label.includes('REVERT') || label.includes('REVERSION')) &&
      !['DATE', 'REASON', 'STATUS', 'PROOF', 'ATTACHMENT', 'REMARKS', 'PERCENT', 'RATE'].some((word) =>
        label.split(' ').includes(word),
      ),
    )
    if (directlyLabeled) return col
  }
  return null
}

function readRevertedFunds(row: unknown[], headerRows: string[][]): number | null {
  const col = findRevertedFundsColumn(headerRows)
  if (col === null || textValue(row[col]) === '') return null
  const parsed = parseNullableNumber(row[col])
  return parsed !== null && parsed >= 0 ? parsed : null
}

function parseFundingYear(value: unknown) {
  const rawValue = textValue(value)
  const match = rawValue.match(/\b(20\d{2}|19\d{2})\b/)

  if (!match?.[1]) return null

  const year = Number(match[1])
  return Number.isFinite(year) ? year : null
}

function excelSerialDateToIso(value: number) {
  const parsed = XLSX.SSF.parse_date_code(value)

  if (!parsed) return null

  const date = new Date(Date.UTC(parsed.y, parsed.m - 1, parsed.d))

  if (Number.isNaN(date.getTime())) return null

  return date.toISOString().slice(0, 10)
}

function normalizeDate(value: unknown) {
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return value.toISOString().slice(0, 10)
  }

  if (typeof value === 'number' && Number.isFinite(value)) {
    return excelSerialDateToIso(value)
  }

  const rawValue = textValue(value)

  if (!rawValue) return null

  if (/^\d{4}-\d{2}-\d{2}/.test(rawValue)) {
    return rawValue.slice(0, 10)
  }

  const numericValue = Number(rawValue)

  if (Number.isFinite(numericValue) && numericValue > 20000 && numericValue < 90000) {
    return excelSerialDateToIso(numericValue)
  }

  const parsed = new Date(rawValue)

  if (Number.isNaN(parsed.getTime())) return null

  return parsed.toISOString().slice(0, 10)
}

function firstNonEmpty(...values: unknown[]) {
  for (const value of values) {
    const text = textValue(value)
    if (text) return text
  }

  return ''
}

function firstDate(...values: unknown[]) {
  for (const value of values) {
    const parsed = normalizeDate(value)
    if (parsed) return parsed
  }

  return null
}

function toLocalIsoDate(date: Date) {
  if (Number.isNaN(date.getTime())) return null

  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')

  return `${year}-${month}-${day}`
}

function parseNadaiDate(value: unknown) {
  const raw = textValue(value).trim()
  if (!raw) return null

  // Explicit negative HAS NADAI? values must never become a date.
  if (/^no\b/i.test(raw)) return null

  /*
    FY2025+ SubayBAYAN normally stores NADAI as:
      "Yes - July 17, 2025 at 09:33 AM"

    Be deliberately tolerant because exported workbooks can contain:
    - different dash characters
    - extra spaces
    - line breaks converted to spaces
    - optional punctuation after YES
    - different time text
    - the same date without the time suffix
  */
  const normalized = raw
    .replace(/[‐‑‒–—−]/g, '-')
    .replace(/\s+/g, ' ')
    .trim()

  if (/^yes\b/i.test(normalized)) {
    const afterYes = normalized
      .replace(/^yes\b\s*[-:]?\s*/i, '')
      .replace(/\s+at\s+.+$/i, '')
      .trim()

    const dateCandidates = [
      // July 17, 2025
      afterYes.match(/\b([A-Za-z]{3,9}\s+\d{1,2},\s*\d{4})\b/i)?.[1],
      // 17 July 2025
      afterYes.match(/\b(\d{1,2}\s+[A-Za-z]{3,9}\s+\d{4})\b/i)?.[1],
      // 2025-07-17
      afterYes.match(/\b(\d{4}-\d{1,2}-\d{1,2})\b/)?.[1],
      // 07/17/2025 or 7/17/2025
      afterYes.match(/\b(\d{1,2}\/\d{1,2}\/\d{4})\b/)?.[1],
      afterYes,
    ].filter((candidate): candidate is string => Boolean(candidate))

    for (const candidate of dateCandidates) {
      const parsed = new Date(candidate)
      const iso = toLocalIsoDate(parsed)
      if (iso) return iso
    }

    return null
  }

  // Keep supporting true date cells / Excel serial dates used by older exports.
  return normalizeDate(value)
}

function findNadaiDateInRow(row: unknown[], profile: SubayFormatProfile) {
  // Only the profile's officially designated NADAI column is authoritative.
  // Scanning unrelated cells for 'Yes - date' produced false NADAI matches.
  return parseNadaiDate(getProfileCell(row, profile, 'nadaiDate'))
}

function rowText(row: unknown[]) {
  return row.map(normalizeHeader).join(' | ')
}

function containsAll(row: unknown[], signatures: string[]) {
  const combined = rowText(row)

  return signatures.every((signature) => combined.includes(normalizeHeader(signature)))
}

function scoreProfileForRow(row: unknown[], profile: SubayFormatProfile) {
  const combined = rowText(row)
  let score = 0

  profile.requiredSignature.forEach((signature) => {
    if (combined.includes(normalizeHeader(signature))) score += 12
  })

  profile.strongSignature.forEach((signature) => {
    if (combined.includes(normalizeHeader(signature))) score += 8
  })

  if (containsAll(row, profile.requiredSignature)) score += 25

  return score
}

function detectSheetFormat(rows: unknown[][]): SubayDetectedFormat | null {
  const maxRowsToScan = Math.min(rows.length, 80)
  let bestMatch:
    | {
        profile: SubayFormatProfile
        headerIndex: number
        score: number
      }
    | null = null

  for (let rowIndex = 0; rowIndex < maxRowsToScan; rowIndex += 1) {
    const row = rows[rowIndex] || []

    for (const profile of FORMAT_PROFILES) {
      const score = scoreProfileForRow(row, profile)

      if (!bestMatch || score > bestMatch.score) {
        bestMatch = {
          profile,
          headerIndex: rowIndex,
          score,
        }
      }
    }
  }

  if (!bestMatch || bestMatch.score < 70) {
    return null
  }

  const confidence = Math.min(100, Math.round(bestMatch.score))
  const dataStartIndex = bestMatch.headerIndex + bestMatch.profile.dataStartOffset

  return {
    id: bestMatch.profile.id,
    label: bestMatch.profile.label,
    confidence,
    headerRowNumber: bestMatch.headerIndex + 1,
    dataStartRowNumber: dataStartIndex + 1,
  }
}

function profileById(id: SubayFormatId) {
  return FORMAT_PROFILES.find((profile) => profile.id === id) || null
}

function isHeaderLikeProjectValue(value: unknown) {
  const normalized = normalizeHeader(value)

  return [
    'PROJECT CODE',
    'PROJECT TITLE',
    'LGU REFERENCE CODE',
    'PROJECT OWNER',
    'FUNDING YEAR',
    'PROGRAM',
  ].includes(normalized)
}

function isTrueProjectSourceRow(
  row: unknown[],
  profile: SubayFormatProfile,
) {
  const fundingYear = parseFundingYear(getProfileCell(row, profile, 'fundingYear'))
  const rawTitle = textValue(getProfileCell(row, profile, 'projectTitle'))

  if (!fundingYear || !rawTitle || isHeaderLikeProjectValue(rawTitle)) {
    return false
  }

  if (profile.id === 'sglgif_portal') {
    const projectCode = buildSglgifProjectCode(row, profile, fundingYear)
    return Boolean(projectCode)
  }

  const rawProjectCode = normalizeProjectCode(
    getProfileCell(row, profile, 'projectCode'),
  )

  if (!rawProjectCode || isHeaderLikeProjectValue(rawProjectCode)) {
    return false
  }

  // Real SubayBAYAN project codes contain numeric project identifiers.
  // This prevents repeated table headings, report captions, logos and
  // decorative text from being counted as projects.
  return /\d/.test(rawProjectCode)
}

function normalizeStatus(statusValue: unknown, physicalStatusValue: unknown, physicalAccomplishmentValue: unknown) {
  const physical = parsePercent(physicalAccomplishmentValue)
  const rawStatus = textValue(physicalStatusValue) || textValue(statusValue)
  const normalized = rawStatus.toLowerCase()

  if (physical >= 100 || normalized.includes('complete')) return 'Completed'
  if (normalized.includes('terminat')) return 'Terminated'
  if (normalized.includes('cancel')) return 'Cancelled'
  if (normalized.includes('suspend')) return 'Suspended'
  if (normalized.includes('ongoing') || normalized.includes('on-going')) return 'Ongoing'
  if (normalized.includes('not') || normalized.includes('no implementation')) return 'Not Yet Started'
  if (normalized.includes('procurement')) return 'Under Procurement'
  if (normalized.includes('review')) return 'Under Review'
  if (normalized.includes('vetted')) return physical > 0 ? 'Ongoing' : 'Under Procurement'

  return rawStatus || (physical > 0 ? 'Ongoing' : 'Not Yet Started')
}

function isSubayCompletedRecord(status: unknown, physicalAccomplishment: unknown) {
  const normalizedStatus = textValue(status).toLowerCase()
  const physical = parseNumber(physicalAccomplishment)

  return physical >= 100 || normalizedStatus.includes('complete')
}

function normalizeRiskLevel(value: unknown, physicalAccomplishment: unknown, status: unknown) {
  if (isSubayCompletedRecord(status, physicalAccomplishment)) return 'None'

  const normalized = textValue(value).toLowerCase()

  if (!normalized || normalized === 'none' || normalized.includes('no risk')) return 'None'
  if (normalized.includes('high')) return 'High'
  if (normalized.includes('medium') || normalized.includes('moderate')) return 'Moderate'
  if (normalized.includes('low')) return 'Low'
  if (normalized.includes('ahead') || normalized.includes('schedule')) return 'None'

  return textValue(value) || 'None'
}

function getProjectFingerprint(
  record: Pick<SubayImportRecord, 'fundingYear' | 'fundingSource' | 'province' | 'municipality' | 'projectTitle' | 'projectCode'>,
) {
  return [
    record.fundingYear || '',
    normalizeFundingProgramName(record.fundingSource, record.projectCode),
    record.province,
    record.municipality,
    record.projectTitle,
  ]
    .map(normalizeComparable)
    .join('|')
}

export function createProjectFingerprint(input: {
  funding_year?: unknown
  funding_source?: unknown
  subaybayan_project_code?: unknown
  province?: unknown
  municipality?: unknown
  project_name?: unknown
}) {
  return [
    input.funding_year || '',
    normalizeFundingProgramName(input.funding_source, input.subaybayan_project_code),
    input.province,
    input.municipality,
    input.project_name,
  ]
    .map(normalizeComparable)
    .join('|')
}

export function getSubayProjectFingerprint(record: SubayImportRecord) {
  return getProjectFingerprint(record)
}

function hasImportContractEvidence(record: SubayImportRecord) {
  return (
    textValue(record.contractor).length > 0 ||
    parseNumber(record.contractAmount) > 0 ||
    textValue(record.startDate).length > 0 ||
    textValue(record.contractExpirationDate).length > 0 ||
    textValue(record.revisedContractExpirationDate).length > 0
  )
}

export function getSimplifiedImportStatus(record: SubayImportRecord) {
  const rawStatus = textValue(record.status).toLowerCase()
  const physical = parseNumber(record.physicalAccomplishment)

  if (physical >= 100 || rawStatus.includes('complete')) return 'Completed'
  if (rawStatus.includes('terminat')) return 'Terminated'
  if (rawStatus.includes('cancel')) return 'Cancelled'
  if (rawStatus.includes('suspend')) return 'Suspended'
  if (rawStatus.includes('not yet started') || rawStatus.includes('not started')) return 'Not Yet Started'
  if (rawStatus.includes('procurement')) return 'Under Procurement'
  if (rawStatus.includes('ongoing') || rawStatus.includes('on-going') || rawStatus.includes('on going')) return 'Ongoing'

  if (record.subayFormat === 'sglgif_portal') {
    if (
      rawStatus.includes('ongoing') ||
      rawStatus.includes('on-going') ||
      rawStatus.includes('implementation')
    ) {
      return 'Ongoing'
    }

    if (rawStatus.includes('review')) return 'Under Review'

    if (
      rawStatus.includes('not yet') ||
      rawStatus.includes('not started') ||
      rawStatus.includes('no implementation')
    ) {
      return 'Not Yet Started'
    }

    if (
      rawStatus.includes('procurement') ||
      rawStatus.includes('approved') ||
      rawStatus.includes('pending')
    ) {
      return 'Under Procurement'
    }
  }

  if (physical > 0) return 'Ongoing'
  if (hasImportContractEvidence(record)) return 'Not Yet Started'

  return 'Under Procurement'
}

function getFy2021ImportStatusMatch(record: SubayImportRecord) {
  const normalized = textValue(record.status)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()

  const allowed =
    normalized.includes('ongoing') ||
    normalized.includes('on going') ||
    normalized.includes('bid evaluation') ||
    normalized.includes('bid opening') ||
    normalized.includes('ded preparation') ||
    normalized.includes('not yet started') ||
    normalized.includes('not started') ||
    normalized.includes('no implementation')

  return {
    allowed,
    normalized,
  }
}

export function getSubayEnrollmentEligibility(record: SubayImportRecord) {
  const year = record.fundingYear

  if (record.subayFormat === 'sglgif_portal') {
    return {
      eligible: Boolean(year && year >= SUBAY_MIN_FUNDING_YEAR),
      reason:
        year && year >= SUBAY_MIN_FUNDING_YEAR
          ? `FY ${year} SGLGIF project included`
          : year
            ? `FY ${year} is below FY ${SUBAY_MIN_FUNDING_YEAR}`
            : 'Missing funding year excluded by import rule',
    }
  }

  /*
    Historical SubayBAYAN enrollment rule requested for PMS10:

    FY 2021:
      Include only projects whose implementation/status falls under:
      - Ongoing
      - Bid Evaluation / Bid Opening
      - DED Preparation
      - Not Yet Started

    FY 2022:
      Include all projects.

    FY 2023:
      Include all projects.

    FY 2024:
      Include all projects.

    FY 2025-2026:
      Preserve the current PMS10 behavior: include all projects.
  */
  if (year === 2021) {
    const statusMatch = getFy2021ImportStatusMatch(record)

    if (statusMatch.allowed) {
      return {
        eligible: true,
        reason: `FY 2021 project included based on status: ${record.status || 'Ongoing'}`,
      }
    }

    return {
      eligible: false,
      reason: `FY 2021 project excluded because status is outside the allowed historical categories: ${record.status || 'blank status'}`,
    }
  }

  if (year && year >= 2022 && year <= 2026) {
    return {
      eligible: true,
      reason: `FY ${year} all-project import rule`,
    }
  }

  return {
    eligible: false,
    reason: year
      ? `FY ${year} excluded by import rule`
      : 'Missing funding year excluded by import rule',
  }
}


export function projectPayloadFromSubayRecord(
  record: SubayImportRecord,
  options: {
    isCreate?: boolean
    existingBudget?: unknown
    existingDisbursementAmount?: unknown
    existingFinancialAccomplishment?: unknown
    existingRevisedProjectCost?: unknown
    existingHasContractModification?: unknown
  } = {},
) {
  // The latest imported SubayBAYAN extract is authoritative for official
  // metrics. Field/engineer values belong in project_updates instead.
  const projectCost = record.budget || record.contractAmount || 0
  const sourceFinancialAccomplishment =
    record.subayFormat !== 'sglgif_portal'
      ? calculateFinancialAccomplishment(
          record.disbursementAmount,
          projectCost,
          record.revertedFunds,
        )
      : record.financialAccomplishment

  const payload: Record<string, unknown> = {
    subaybayan_project_code: record.projectCode,
    project_name: toProjectTitleCase(record.projectTitle),
    description: record.description || null,
    status: getSimplifiedImportStatus(record),
    project_type: record.projectType || null,
    funding_source: normalizeFundingProgramName(record.fundingSource, record.projectCode) || null,
    funding_year: record.fundingYear,
    implementing_office: record.implementingOffice || null,
    contractor: record.contractor || null,
    barangay: record.barangay || null,
    municipality: record.municipality || null,
    province: record.province || null,
    physical_accomplishment: record.physicalAccomplishment,
    risk_level: isSubayCompletedRecord(record.status, record.physicalAccomplishment)
      ? 'None'
      : record.riskLevel || 'None',
    updated_at: new Date().toISOString(),
  }

  if (record.subayFormat !== 'sglgif_portal') {
    // A missing source value remains null (unknown), NOT an engineer's
    // previously entered amount. Zero is kept as a legitimate source value.
    Object.assign(payload, {
      // Preserve original official monthly CL / CM / CP histories.
      // CL SLIPPAGE can contain several numbered months, so do not
      // collapse it to the old project.slippage numeric field or mix it
      // with risk/remarks entered by engineers in project_updates.
      subay_source_slippage_raw: record.subayFormat === 'fy2025_above'
        ? textValue(record.sourceData.values[89]) || null
        : null,
      subay_source_risk_details_raw: record.subayFormat === 'fy2025_above'
        ? textValue(record.sourceData.values[90]) || null
        : null,
      subay_source_remarks_raw: textValue(
        record.sourceData.values[record.subayFormat === 'fy2025_above' ? 93 : 18],
      ) || null,
      budget: projectCost,
      disbursement_amount: record.disbursementAmount,
      reverted_funds: record.revertedFunds,
      financial_accomplishment: sourceFinancialAccomplishment,
      nadai_date: record.nadaiDate,
      start_date: record.startDate,
      target_completion_date: record.targetCompletionDate,
      contract_expiration_date: record.contractExpirationDate,
      target_physical_accomplishment: record.targetPhysicalAccomplishment,
      target_physical_as_of: null,
      target_physical_source: 'import',
    })
    // Existing field-observed contract variations are retained until
    // the dedicated on-site dataset is migrated. Official calculations
    // must use imported original cost and contract date.
  } else {
    // The SGLGIF portal has no source disbursement field. Preserve its
    // existing project-cost fallback until an official amount is provided.
    const existingBudget = parseNumber(options.existingBudget)
    if (projectCost > 0) {
      payload.budget = projectCost
    } else if (options.isCreate || existingBudget <= 0) {
      payload.budget = null
    }
    if (sourceFinancialAccomplishment !== null) {
      payload.financial_accomplishment = sourceFinancialAccomplishment
    }
  }

  return payload
}

function getCompositeProjectType(row: unknown[], profile: SubayFormatProfile) {
  const mainType = textValue(getProfileCell(row, profile, 'projectType'))
  const subType = textValue(getProfileCell(row, profile, 'subProjectType'))

  if (mainType && subType && normalizeComparable(mainType) !== normalizeComparable(subType)) {
    return `${mainType} - ${subType}`
  }

  return mainType || subType
}

function getBudget(row: unknown[], profile: SubayFormatProfile) {
  const directBudget = parseNumber(getProfileCell(row, profile, 'budget'))

  if (directBudget > 0) return directBudget

  if (profile.id === 'fy2025_above') {
    // Q and R Original Allocation: National Subsidy + LGU Counterpart
    return parseCurrencyTotal(row[16], row[17])
  }

  if (profile.id === 'fy2024_below') {
    // U and V Original Allocation: National Subsidy + LGU Counterpart
    return parseCurrencyTotal(row[20], row[21])
  }

  return 0
}

function resolveImportedMunicipality(
  provinceValue: unknown,
  municipalityValue: unknown,
) {
  const municipality = textValue(municipalityValue).trim()
  if (municipality) return municipality

  const province = canonicalizeRegion10ProvinceOrHuc(provinceValue)
  if (!province) return ''

  // A blank city/municipality on a provincial project means the implementing
  // LGU is the Provincial LGU. Use the exact PMS10 Region 10 directory label.
  const isProvince = REGION10_PROVINCE_NAMES.some(
    (item) => item.toLowerCase() === province.toLowerCase(),
  )

  if (isProvince) return `PLGU ${province}`

  // HUC records do not have a PLGU. If the extraction identifies the HUC in
  // the province/location field but leaves city/municipality blank, retain the
  // HUC itself as the LGU.
  if (isRegion10Huc(province)) return province

  return ''
}

function getRecordWarnings(record: Omit<SubayImportRecord, 'validationWarnings'>) {
  const warnings: string[] = []

  if (!record.projectCode) warnings.push('Missing project code')
  if (!record.projectTitle) warnings.push('Missing project title')
  if (!record.fundingYear) warnings.push('Missing funding year')
  if (!record.fundingSource) warnings.push('Missing program/funding source')
  if (!record.province) {
    warnings.push('Missing province — record will still be enrolled for Admin completion')
  }
  if (!record.municipality) {
    warnings.push('Missing city/municipality — record will still be enrolled for Admin completion')
  }

  const normalizedTitle = textValue(record.projectTitle)
    .toLowerCase()
    .replace(/[<>[\\]{}()]/g, ' ')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()

  if (normalizedTitle.includes('please insert project title')) {
    warnings.push(
      'Placeholder project title — record will be enrolled but excluded from aggregate performance computations until updated',
    )
  }

  if (
    record.subayFormat !== 'sglgif_portal' &&
    !record.budget &&
    !record.contractAmount
  ) {
    warnings.push(
      'Missing project cost/contract amount — record will be enrolled but excluded from aggregate performance computations until updated',
    )
  }
  if (
    record.physicalAccomplishment !== null &&
    (record.physicalAccomplishment < 0 || record.physicalAccomplishment > 100)
  ) {
    warnings.push('Physical accomplishment outside 0-100 range')
  }

  if (
    record.disbursementAmount !== null &&
    record.disbursementAmount < 0
  ) {
    warnings.push('Negative disbursement amount')
  }

  return warnings
}

function createSourceDataSnapshot(
  row: unknown[],
  rowNumber: number,
  sheetName: string,
  profile: SubayFormatProfile,
  headerRows: unknown[][],
): SubayImportRecord['sourceData'] {
  const sourceColumnCount = Math.max(row.length, ...headerRows.map((header) => header.length))
  const sourceValues = Array.from({ length: sourceColumnCount }, (_, index) => {
    const value = row[index]
    if (value === null || value === undefined) return ''
    if (value instanceof Date) return value.toISOString()
    return String(value)
  })

  return {
    formatId: profile.id,
    formatLabel: profile.label,
    sheetName,
    sourceRowNumber: rowNumber,
    headerRows: headerRows.map((header) =>
      Array.from({ length: sourceColumnCount }, (_, index) => textValue(header[index])),
    ),
    values: sourceValues,
  }
}

function parseRecordFromRow(
  row: unknown[],
  rowNumber: number,
  sheetName: string,
  profile: SubayFormatProfile,
  sourceData: SubayImportRecord['sourceData'],
): SubayImportRecord | null {
  const rawTitle = textValue(getProfileCell(row, profile, 'projectTitle'))

  if (!rawTitle && !textValue(getProfileCell(row, profile, 'projectCode'))) return null

  const fundingYear = parseFundingYear(getProfileCell(row, profile, 'fundingYear'))
  const projectCode =
    profile.id === 'sglgif_portal'
      ? buildSglgifProjectCode(row, profile, fundingYear)
      : normalizeProjectCode(getProfileCell(row, profile, 'projectCode'))

  const physicalValue = getProfileCell(row, profile, 'physicalAccomplishment')
  const rawPortalStatus = textValue(getProfileCell(row, profile, 'status')).toLowerCase()
  const isSglgifCompleted =
    profile.id === 'sglgif_portal' && rawPortalStatus.includes('complete')
  const physicalAccomplishment =
    profile.id === 'sglgif_portal'
      ? isSglgifCompleted
        ? 100
        : null
      : textValue(physicalValue) ? parsePercent(physicalValue) : null
  // Match all current Form 2 values to the latest reporting entry.
  // Column 74 contains the chronologically numbered reporting months.
  const monthlyIndex = profile.id === 'fy2025_above'
    ? getLatestNumberedIndex(
        row[74],
        getProfileCell(row, profile, 'riskLevel'),
        getProfileCell(row, profile, 'targetPhysicalAccomplishment'),
        getProfileCell(row, profile, 'slippage'),
      )
    : null
  const latestTarget = profile.id === 'fy2025_above'
    ? parseMonthlyPercentage(getMonthlyValue(getProfileCell(row, profile, 'targetPhysicalAccomplishment'), monthlyIndex))
    : null
  const targetPhysicalAccomplishment =
    profile.id === 'sglgif_portal'
      ? null
      : profile.id === 'fy2025_above'
        ? latestTarget === null ? null : Math.min(100, Math.max(0, latestTarget))
        : textValue(getProfileCell(row, profile, 'targetPhysicalAccomplishment'))
          ? parsePercent(getProfileCell(row, profile, 'targetPhysicalAccomplishment'))
          : null
  const disbursementAmount =
    profile.id === 'sglgif_portal'
      ? null
      : parseNullableNumber(getProfileCell(row, profile, 'disbursementAmount'))
  const sourceProjectCost =
    getBudget(row, profile) || parseNumber(getProfileCell(row, profile, 'contractAmount'))
  const revertedFunds =
    profile.id === 'sglgif_portal'
      ? null
      : readRevertedFunds(row, sourceData.headerRows)
  const financialAccomplishment =
    profile.id === 'sglgif_portal'
      ? isSglgifCompleted
        ? 100
        : null
      : calculateFinancialAccomplishment(disbursementAmount, sourceProjectCost, revertedFunds)
  const status = normalizeStatus(
    getProfileCell(row, profile, 'status'),
    getProfileCell(row, profile, 'physicalStatus'),
    physicalAccomplishment,
  )

  const fundingSource =
    profile.id === 'sglgif_portal'
      ? 'SGLGIF'
      : normalizeFundingProgramName(
          firstNonEmpty(
            getProfileCell(row, profile, 'fundingSource'),
            profile.id === 'fy2025_above'
              ? getProfileCell(row, profile, 'projectType')
              : '',
            'SubayBAYAN',
          ),
          projectCode,
        )

  const projectTitle = toProjectTitleCase(rawTitle)
  const targetCompletionDate = firstDate(
    getProfileCell(row, profile, 'targetCompletionDate'),
  )
  const contractExpirationDate = firstDate(
    getProfileCell(row, profile, 'contractExpirationDate'),
  )
  const ntpDate = firstDate(getProfileCell(row, profile, 'ntpDate'))
  const nadaiDate = findNadaiDateInRow(row, profile)
  const importedProvince = textValue(getProfileCell(row, profile, 'province'))
  const province = canonicalizeRegion10ProvinceOrHuc(importedProvince)
  const municipality = resolveImportedMunicipality(
    province,
    getProfileCell(row, profile, 'municipality'),
  )

  const baseRecord = {
    rowNumber,
    sheetName,
    projectCode,
    projectTitle,
    region: textValue(getProfileCell(row, profile, 'region')),
    province,
    municipality,
    barangay: textValue(getProfileCell(row, profile, 'barangay')),
    description: firstNonEmpty(
      getProfileCell(row, profile, 'description'),
      getProfileCell(row, profile, 'exactLocation'),
    ),
    fundingYear,
    fundingSource,
    projectType: getCompositeProjectType(row, profile),
    status,
    physicalAccomplishment,
    targetPhysicalAccomplishment,
    financialAccomplishment,
    disbursementAmount,
    revertedFunds,
    riskLevel:
      profile.id === 'sglgif_portal'
        ? 'None'
        : normalizeRiskLevel(
            profile.id === 'fy2025_above'
              ? getMonthlyValue(getProfileCell(row, profile, 'riskLevel'), monthlyIndex)
              : getProfileCell(row, profile, 'riskLevel'),
            physicalAccomplishment,
            status,
          ),
    implementingOffice: firstNonEmpty(
      getProfileCell(row, profile, 'implementingOffice'),
      getProfileCell(row, profile, 'projectOwner'),
    ),
    contractor: textValue(getProfileCell(row, profile, 'contractor')),
    budget: getBudget(row, profile),
    contractAmount: parseNumber(getProfileCell(row, profile, 'contractAmount')),
    startDate: firstDate(getProfileCell(row, profile, 'startDate'), ntpDate),
    targetCompletionDate,
    contractExpirationDate,
    revisedContractExpirationDate:
      profile.id === 'fy2024_below' && status === 'Completed'
        ? firstDate(getProfileCell(row, profile, 'revisedContractExpirationDate'))
        : null,
    nadaiDate,
    sourceData,
    sourceSummary: `${profile.label} · ${sheetName} row ${rowNumber}`,
    subayFormat: profile.id,
    subayFormatLabel: profile.label,
  }

  return {
    ...baseRecord,
    validationWarnings: getRecordWarnings(baseRecord),
  }
}

export async function parseSubayMasterlistFile(file: File): Promise<SubayParseResult> {
  const buffer = await file.arrayBuffer()
  const workbook = XLSX.read(buffer, {
    type: 'array',
    cellDates: true,
  })

  const records: SubayImportRecord[] = []
  const sourceRows: SubaySourceRow[] = []
  const issues: SubayImportIssue[] = []
  const detectedSheets: string[] = []
  const seenCodes = new Set<string>()
  let primaryDetectedFormat: SubayDetectedFormat | null = null

  workbook.SheetNames.forEach((sheetName) => {
    const sheet = workbook.Sheets[sheetName]
    const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
      header: 1,
      raw: false,
      defval: '',
      blankrows: false,
    })

    if (!rows.length) return

    const detectedFormat = detectSheetFormat(rows)

    if (!detectedFormat) {
      issues.push({
        sheetName,
        rowNumber: 0,
        message:
          'Skipped sheet because PMS10 could not confidently detect SubayBAYAN FY 2024-below, SubayBAYAN FY 2025-above, or SGLGIF Portal format.',
      })
      return
    }

    const profile = profileById(detectedFormat.id)

    if (!profile) {
      issues.push({
        sheetName,
        rowNumber: detectedFormat.headerRowNumber,
        message: 'Skipped sheet because the detected masterlist format has no parser profile.',
      })
      return
    }

    if (!primaryDetectedFormat) primaryDetectedFormat = detectedFormat

    detectedSheets.push(
      `${sheetName} — ${detectedFormat.label} (${detectedFormat.confidence}% confidence)`,
    )

    const headerIndex = detectedFormat.headerRowNumber - 1
    const dataStartIndex = headerIndex + profile.dataStartOffset
    const sourceHeaderRows = rows.slice(Math.max(0, headerIndex - 1), headerIndex + 1)
    if (profile.id !== 'sglgif_portal' && findRevertedFundsColumn(
      sourceHeaderRows.map((header) => header.map((value) => textValue(value))),
    ) === null) {
      issues.push({
        sheetName,
        rowNumber: detectedFormat.headerRowNumber,
        message: 'No explicitly labeled reverted-funds AMOUNT column was detected. PMS10 will keep reverted funds as unknown for this sheet; verify the extract headers before accepting the computed financial percentage.',
      })
    }

    rows.slice(dataStartIndex).forEach((row, rowOffset) => {
      const rowNumber = dataStartIndex + rowOffset + 1
      if (row.every((value) => !textValue(value))) return

      // Do not count/report/archive visual headers, merged report captions,
      // logos, spacer text, or repeated table headings as projects.
      if (!isTrueProjectSourceRow(row, profile)) return

      const sourceData = createSourceDataSnapshot(
        row,
        rowNumber,
        sheetName,
        profile,
        sourceHeaderRows,
      )

      const record = parseRecordFromRow(row, rowNumber, sheetName, profile, sourceData)
      if (!record) return

      if (!record.projectCode || !record.projectTitle) {
        issues.push({
          sheetName,
          rowNumber,
          message: 'Skipped project row because PROJECT CODE or PROJECT TITLE is missing.',
        })
        return
      }

      if (!record.fundingYear) {
        issues.push({
          sheetName,
          rowNumber,
          message: 'Skipped project row because FUNDING YEAR is missing.',
        })
        return
      }

      // Preserve the complete original cells only for genuine project rows.
      // This keeps unused project fields available for future PMS10 features
      // without polluting the archive with headers/logo/decorative rows.
      sourceRows.push({
        projectCode: record.projectCode || null,
        sourceFormat: profile.id,
        sourceFormatLabel: profile.label,
        sheetName,
        rowNumber,
        sourceData,
      })

      if (record.fundingYear < SUBAY_MIN_FUNDING_YEAR) {
        issues.push({
          sheetName,
          rowNumber,
          message: `Skipped project row because funding year ${record.fundingYear} is below FY ${SUBAY_MIN_FUNDING_YEAR}.`,
        })
        return
      }

      const enrollmentEligibility = getSubayEnrollmentEligibility(record)

      if (!enrollmentEligibility.eligible) {
        issues.push({
          sheetName,
          rowNumber,
          message: `${record.projectCode}: ${enrollmentEligibility.reason}.`,
        })
        return
      }

      if (seenCodes.has(record.projectCode)) {
        issues.push({
          sheetName,
          rowNumber,
          message: `Duplicate PROJECT CODE in uploaded file: ${record.projectCode}. Only the first occurrence will be imported.`,
        })
        return
      }

      seenCodes.add(record.projectCode)

      record.validationWarnings.forEach((warning) => {
        issues.push({
          sheetName,
          rowNumber,
          message: `${record.projectCode}: ${warning}.`,
        })
      })

      records.push(record)
    })
  })

  if (!detectedSheets.length) {
    issues.push({
      sheetName: file.name,
      rowNumber: 0,
      message:
        'No supported masterlist format was detected. Upload SubayBAYAN FY 2024-below, SubayBAYAN FY 2025-above, or an SGLGIF Portal projects extraction.',
    })
  }

  return {
    records,
    sourceRows,
    issues,
    detectedSheets,
    detectedFormat: primaryDetectedFormat,
  }
}
