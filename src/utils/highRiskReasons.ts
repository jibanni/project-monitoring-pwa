import { getPmsProjectStatus } from './projectStatus'
import { getContractExpirationInfo } from './projectVariance'
import { getLatestSubayMonthlyUpdate } from './subayMonthlyUpdate'
import { getCurrentRiskSlippageEvidence, formatRiskSlippageEvidence, HIGH_RISK_SLIPPAGE_THRESHOLD } from './projectRiskSlippage'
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

// Compatibility helper for consumers of the numbered current-month evidence.
export function getHighRiskSlippageEvidence(project: Record<string, any>) {
  const evidence = getCurrentRiskSlippageEvidence(project)
  if (!evidence || evidence.index === undefined || evidence.value > HIGH_RISK_SLIPPAGE_THRESHOLD) return []
  return [{ index: evidence.index, value: evidence.value }]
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

  const slippage = getCurrentRiskSlippageEvidence(project)
  if (slippage && slippage.value <= HIGH_RISK_SLIPPAGE_THRESHOLD) {
    reasons.push({
      key: 'slippage',
      label: HIGH_RISK_CAUSE_META.slippage.label,
      detail: formatRiskSlippageEvidence(slippage),
    })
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
