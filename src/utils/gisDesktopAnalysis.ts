import { getContractExpirationInfo, getProjectSlippageVariance } from './projectVariance'
import { getHighRiskSlippageEvidence } from './highRiskReasons'

type CoordinateValue = number | string | null | undefined

export type GisReviewProject = {
  id: string
  status?: string | null
  physical_accomplishment?: number | string | null
  latitude?: CoordinateValue
  longitude?: CoordinateValue
  last_inspection_date?: string | null
  contract_expiration_date?: string | null
  revised_contract_expiration_date?: string | null
  subay_source_slippage_raw?: string | null
  subay_source_risk_details_raw?: string | null
  slippage?: number | string | null
  updated_at?: string | null
  [key: string]: unknown
}
export type GisInspectionGps = {
  id?: string
  inspection_date?: string | null
  created_at?: string | null
  inspection_latitude?: CoordinateValue
  inspection_longitude?: CoordinateValue
}
export type GisReviewCode = 'missing' | 'invalid' | 'discrepancy' | 'registry-missing' | 'field-invalid' | 'ok'
export type GisGpsReview = {
  code: GisReviewCode
  label: string
  detail: string
  projectCoords: [number, number] | null
  inspectionCoords: [number, number] | null
  inspectionAt: string | null
  discrepancyKm: number | null
  needsReview: boolean
}
export type GisAlert = { key: 'expired' | 'slippage' | 'inspection'; label: string; detail: string }

function num(value: CoordinateValue): number | null {
  if (value == null || String(value).trim() === '') return null
  const n = Number(String(value).replace(/,/g, '').trim())
  return Number.isFinite(n) ? n : null
}

function checkPoint(latitude: CoordinateValue, longitude: CoordinateValue) {
  const lat = num(latitude)
  const lng = num(longitude)
  const present = lat !== null || lng !== null
  const valid = lat !== null && lng !== null && !(lat === 0 && lng === 0) &&
    lat >= 4 && lat <= 10.8 && lng >= 119 && lng <= 127.8
  return { present, point: valid ? [lat, lng] as [number, number] : null }
}

function haversineKm(a: [number, number], b: [number, number]) {
  const rad = Math.PI / 180
  const dLat = (b[0] - a[0]) * rad
  const dLng = (b[1] - a[1]) * rad
  const h = Math.sin(dLat / 2) ** 2 +
    Math.cos(a[0] * rad) * Math.cos(b[0] * rad) * Math.sin(dLng / 2) ** 2
  return 6371 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(Math.max(0, 1 - h)))
}

function time(value?: string | null) {
  if (!value) return 0
  const t = Date.parse(value)
  return Number.isFinite(t) ? t : 0
}

/**
 * Review-only analysis: never writes or replaces coordinates.
 * A distant project-vs-inspection pair requires checking, not an
 * assumption that either source is erroneous (linear roads may span km).
 */
export function reviewGisGps(
  project: GisReviewProject,
  inspections: GisInspectionGps[],
): GisGpsReview {
  const registry = checkPoint(project.latitude, project.longitude)
  const newest = [...inspections].sort((a, b) =>
    time(b.created_at || b.inspection_date) - time(a.created_at || a.inspection_date))[0]
  const latestCheck = newest
    ? checkPoint(newest.inspection_latitude, newest.inspection_longitude)
    : { present: false, point: null as [number, number] | null }
  const validInspection = [...inspections]
    .sort((a, b) => time(b.created_at || b.inspection_date) - time(a.created_at || a.inspection_date))
    .find(row => checkPoint(row.inspection_latitude, row.inspection_longitude).point !== null)
  const field = validInspection
    ? checkPoint(validInspection.inspection_latitude, validInspection.inspection_longitude).point
    : null

  const base = {
    projectCoords: registry.point,
    inspectionCoords: field,
    inspectionAt: validInspection?.inspection_date || validInspection?.created_at || null,
    discrepancyKm: registry.point && field ? haversineKm(registry.point, field) : null,
  }
  const result = (code: GisReviewCode, label: string, detail: string, needsReview: boolean): GisGpsReview =>
    ({ ...base, code, label, detail, needsReview })

  if (!registry.present && !latestCheck.present && !field)
    return result('missing', 'Missing coordinates', 'Neither a project location nor an inspection location is recorded.', true)
  if (registry.present && !registry.point)
    return result('invalid', 'Invalid registry GPS', 'The recorded project latitude/longitude is incomplete or outside the supported Mindanao range. No value has been replaced.', true)
  if (newest && latestCheck.present && !latestCheck.point)
    return result('field-invalid', 'Invalid recent inspection GPS', 'The latest recorded inspection GPS needs checking. Earlier valid field GPS is retained separately.', true)
  if (!registry.point && field)
    return result('registry-missing', 'Registry GPS missing', 'Valid inspection coordinates exist, but the registry does not have a project coordinate. Confirm location before any manual update.', true)
  if (base.discrepancyKm !== null && base.discrepancyKm >= 5)
    return result('discrepancy', 'GPS locations differ', `Registry and inspection GPS are ${base.discrepancyKm.toFixed(2)} km apart; verify against the project site or road alignment.`, true)
  return result('ok', 'Coordinates available', field
    ? 'Registry and inspection GPS are available; the two original records remain independent.'
    : 'Registry GPS is available; no usable field inspection GPS has been recorded.', false)
}

/** Source-aware, evidence-based monitoring flags. These do not alter risk classifications. */
export function getGisMonitoringAlerts(project: GisReviewProject, now = Date.now()): GisAlert[] {
  const status = String(project.status || '').toLowerCase()
  const finished = /completed|complete|terminated|cancelled|canceled|suspended/.test(status) ||
    Number(project.physical_accomplishment ?? 0) >= 100
  if (finished) return []
  const alerts: GisAlert[] = []
  const expiry = getContractExpirationInfo(project)
  if (expiry.isExpired && expiry.officialExpirationDate) alerts.push({
    key: 'expired',
    label: 'Expired contract',
    detail: `Prevailing contract expiry: ${expiry.officialExpirationDate}`,
  })

  const sourceValues = getHighRiskSlippageEvidence(project)
  const worst = sourceValues.length
    ? Math.min(...sourceValues.map(x => x.value))
    : getProjectSlippageVariance(project)
  if (Number.isFinite(worst) && worst <= -15) alerts.push({
    key: 'slippage',
    label: 'Negative slippage',
    detail: `${worst.toFixed(2)} percentage points${sourceValues.length ? ' (SubayBAYAN CL values)' : ''}`,
  })

  const recorded = project.last_inspection_date
  const recordedTime = time(recorded)
  if (!recordedTime) alerts.push({
    key: 'inspection',
    label: 'No field inspection date',
    detail: 'No field inspection date is recorded in the accessible project masterlist.',
  })
  else if (recordedTime < now - 30 * 86400000) alerts.push({
    key: 'inspection',
    label: 'Field inspection older than 30 days',
    detail: `Latest recorded inspection: ${String(recorded).slice(0, 10)}`,
  })
  return alerts
}

export function csvGisValue(value: unknown) {
  const text = String(value ?? '')
  // Defend against formula interpretation when opened by Excel.
  const clean = /^[=+@\-\t\r]/.test(text) ? `'${text}` : text
  return `"${clean.replaceAll('"', '""')}"`
}
