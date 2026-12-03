import { getPmsProjectStatus } from './projectStatus'
import { getContractExpirationInfo, getProjectSlippageVariance } from './projectVariance'
import { getLatestSubayMonthlyUpdate, parseMonthlyPercentage } from './subayMonthlyUpdate'
export { parseNumberedSubaySource } from './subayMonthlyUpdate'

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

/** In Actual mode, never substitute the imported project's slippage for an inspection. */
export function getMonitoringSlippage(project: Record<string, any>): number | null {
  if (project.pms10_progress_source === 'onsite') {
    const physical = parseMonthlyPercentage(project.physical_accomplishment)
    const target = parseMonthlyPercentage(project.target_physical_accomplishment)
    return physical === null || target === null ? null : Math.round((physical - target) * 100) / 100
  }
  const latest = getLatestSubayMonthlyUpdate(project)
  return latest ? latest.slippage : getProjectSlippageVariance(project)
}

export function getHighRiskSlippageEvidence(project: Record<string, any>) {
  const latest = getLatestSubayMonthlyUpdate(project)
  if (!latest || !/\bhigh\s*risk\b/i.test(latest.risk)) return []
  if (latest.slippage === null || latest.slippage > -15) return []
  return [{ index: latest.index, value: latest.slippage }]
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
    const latestEntry = officialSlippage[0].index
    reasons.push({
      key: 'slippage',
      label: HIGH_RISK_CAUSE_META.slippage.label,
      detail: `Latest slippage: ${worst.toFixed(2)} pp · monthly entry ${latestEntry} (SubayBAYAN)`,
    })
  } else if (!getLatestSubayMonthlyUpdate(project)) {
    // Only fall back for records without monthly source history.
    const scalar = getMonitoringSlippage(project)
    if (scalar !== null && Number.isFinite(scalar) && scalar <= -15) {
      reasons.push({
        key: 'slippage',
        label: HIGH_RISK_CAUSE_META.slippage.label,
        detail: `Slippage: ${scalar.toFixed(2)} percentage points`,
      })
    }
  }

  if (reasons.length) return reasons

  const latest = getLatestSubayMonthlyUpdate(project)
  return [{
    key: 'other',
    label: HIGH_RISK_CAUSE_META.other.label,
    detail: project.pms10_progress_source === 'onsite'
      ? 'Actual On-Site reports High Risk; no supporting cause is available in the monitoring snapshot.'
      : latest?.remarks || 'SubayBAYAN reports High Risk; the latest imported report does not specify a verifiable contract expiry or qualifying slippage value.',
  }]
}
