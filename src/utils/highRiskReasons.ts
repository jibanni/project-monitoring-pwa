import { getPmsProjectStatus } from './projectStatus'
import { getContractExpirationInfo, getProjectSlippageVariance } from './projectVariance'

export type HighRiskCauseKey = 'expired' | 'criticalStatus' | 'slippage' | 'other'

export type HighRiskCause = {
  key: HighRiskCauseKey
  label: string
  detail: string
}

export const HIGH_RISK_CAUSE_META: Record<HighRiskCauseKey, { label: string; color: string }> = {
  expired: { label: 'Expired Contract', color: '#dc2626' },
  criticalStatus: { label: 'Suspended / Cancelled / Terminated', color: '#991b1b' },
  slippage: { label: 'Negative Slippage (≥ 15 pp)', color: '#e87912' },
  other: { label: 'Other / Unspecified', color: '#64748b' },
}

type NumberedSourceEntry = { index: number; value: string }

/**
 * SubayBAYAN FY 2025+ stores CL slippage and risk classifications as
 * separately numbered strings such as "1). -20.00 2). 0.00".
 * Match the numbered CL components; do not read a negative value from
 * a different component and label it as the recorded High Risk cause.
 */
export function parseNumberedSubaySource(value: unknown): NumberedSourceEntry[] {
  const source = typeof value === 'string' ? value : ''
  if (!source.trim()) return []

  // Do not consume the space before the next index; consecutive blank
  // components ("1). 2).") must remain distinguishable.
  const positions = Array.from(source.matchAll(/(\d+)\)\.\s*/g))
  return positions.map((match, position) => ({
    index: Number(match[1]),
    value: source
      .slice(match.index! + match[0].length, positions[position + 1]?.index)
      .trim(),
  }))
}

function parseSourcePercentage(value: string): number | null {
  const trimmed = value.trim()
  if (!/^[+-]?\d+(?:\.\d+)?\s*%?$/.test(trimmed)) return null
  const parsed = Number(trimmed.replace('%', '').trim())
  return Number.isFinite(parsed) ? parsed : null
}

export function getHighRiskSlippageEvidence(project: Record<string, any>) {
  // A field/inspection snapshot is never analyzed with the official extract
  // component strings inherited from the corresponding masterlist record.
  if (project.pms10_progress_source === 'onsite') return []

  const slippageRows = parseNumberedSubaySource(project.subay_source_slippage_raw)
  const riskRows = parseNumberedSubaySource(project.subay_source_risk_details_raw)
  const highRiskIndices = new Set(
    riskRows
      .filter((row) => /\bhigh\s*risk\b/i.test(row.value))
      .map((row) => row.index),
  )

  const values = slippageRows
    .filter((row) => riskRows.length === 0 || highRiskIndices.has(row.index))
    .map((row) => ({ index: row.index, value: parseSourcePercentage(row.value) }))
    .filter((row): row is { index: number; value: number } => row.value !== null && row.value <= -15)

  return values
}

function displayDate(date: string) {
  const parsed = new Date(date.includes('T') ? date : `${date}T00:00:00`)
  if (Number.isNaN(parsed.getTime())) return date
  return parsed.toLocaleDateString('en-PH', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  })
}

/**
 * Provide evidence behind an existing High Risk classification.
 * This function does NOT change the stored or computed risk level.
 *
 * The first reason is the primary chart category. Other simultaneous
 * reasons are retained for display on the individual project row.
 */
export function getPmsHighRiskCauses(project: Record<string, any>): HighRiskCause[] {
  const reasons: HighRiskCause[] = []
  const expiration = getContractExpirationInfo(project)

  if (expiration.isExpired) {
    reasons.push({
      key: 'expired',
      label: HIGH_RISK_CAUSE_META.expired.label,
      detail: `${expiration.sourceLabel}: ${displayDate(expiration.officialExpirationDate || expiration.originalExpirationDate || '')}`,
    })
  }

  const status = getPmsProjectStatus(project)
  if (status === 'Suspended' || status === 'Cancelled' || status === 'Terminated') {
    reasons.push({
      key: 'criticalStatus',
      label: status,
      detail: `Recorded implementation status: ${status}`,
    })
  }

  const officialSlippage = getHighRiskSlippageEvidence(project)
  if (officialSlippage.length) {
    const worst = Math.min(...officialSlippage.map((item) => item.value))
    const components = officialSlippage.map((item) => `CL ${item.index}`).join(', ')
    reasons.push({
      key: 'slippage',
      label: HIGH_RISK_CAUSE_META.slippage.label,
      detail: `Worst slippage: ${worst.toFixed(2)} pp · ${components} (SubayBAYAN extract)`,
    })
  } else {
    // For imported FY 2025+ records the scalar slippage field may be zero
    // even when component-level figures are negative. The source entries
    // above take precedence; this is only a fallback when genuinely present.
    const scalar = getProjectSlippageVariance(project)
    if (Number.isFinite(scalar) && scalar <= -15) {
      reasons.push({
        key: 'slippage',
        label: HIGH_RISK_CAUSE_META.slippage.label,
        detail: `Slippage: ${scalar.toFixed(2)} percentage points`,
      })
    }
  }

  if (reasons.length) return reasons

  return [{
    key: 'other',
    label: HIGH_RISK_CAUSE_META.other.label,
    detail: project.pms10_progress_source === 'onsite'
      ? 'Actual On-Site reports High Risk; no supporting cause is available in the monitoring snapshot.'
      : 'SubayBAYAN reports High Risk; the imported records do not specify a verifiable contract expiry or qualifying slippage value.',
  }]
}
