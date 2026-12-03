import { getProjectSlippageVariance } from './projectVariance'
import { getLatestSubayMonthlyUpdate, parseMonthlyPercentage } from './subayMonthlyUpdate'

export type RiskSlippageEvidence = {
  value: number
  source: 'monthly' | 'calculated' | 'legacy'
  index?: number
  actual?: number
  target?: number
}

export const HIGH_RISK_SLIPPAGE_THRESHOLD = -15

/** Calculate only from a complete pair of current-source progress values. */
function currentProgressGap(project: Record<string, unknown>): RiskSlippageEvidence | null {
  const actual = parseMonthlyPercentage(project.physical_accomplishment)
  const target = parseMonthlyPercentage(project.target_physical_accomplishment)
  if (actual === null || target === null || actual < 0 || actual > 100 || target < 0 || target > 100) return null
  return { value: Math.round((actual - target) * 100) / 100, source: 'calculated', actual, target }
}

/**
 * Current report only. An explicit qualifying latest slippage is evidence;
 * a qualifying gap between current actual and target is also evidence when
 * the extract's slippage is blank or contradictory. Never reuse an earlier
 * numbered month, or the official snapshot's values in the Actual view.
 */
export function getCurrentRiskSlippageEvidence(project: Record<string, any>): RiskSlippageEvidence | null {
  const calculated = currentProgressGap(project)
  if (project.pms10_progress_source === 'onsite') return calculated
  if (!String(project.subaybayan_project_code ?? '').trim()) {
    const scalar = getProjectSlippageVariance(project)
    return Number.isFinite(scalar) ? { value: scalar, source: 'legacy' } : null
  }

  const latest = getLatestSubayMonthlyUpdate(project)
  if (latest) {
    const reported: RiskSlippageEvidence | null = latest.slippage === null
      ? null : { value: latest.slippage, source: 'monthly', index: latest.index }
    if (reported && reported.value <= HIGH_RISK_SLIPPAGE_THRESHOLD) return reported
    if (calculated && calculated.value <= HIGH_RISK_SLIPPAGE_THRESHOLD) return { ...calculated, index: latest.index }
    return reported ?? calculated
  }

  // Pre-2025 records have no numbered history; use the current pair when
  // available. Preserve legacy scalar evidence only for records lacking it.
  const raw = parseMonthlyPercentage(project.subay_source_slippage_raw)
  if (raw !== null && raw <= HIGH_RISK_SLIPPAGE_THRESHOLD) return { value: raw, source: 'legacy' }
  if (calculated && calculated.value <= HIGH_RISK_SLIPPAGE_THRESHOLD) return calculated
  if (raw !== null) return { value: raw, source: 'legacy' }
  if (calculated) return calculated
  const scalar = getProjectSlippageVariance(project)
  return Number.isFinite(scalar) ? { value: scalar, source: 'legacy' } : null
}

export function formatRiskSlippageEvidence(evidence: RiskSlippageEvidence): string {
  const label = `${evidence.value.toFixed(2)} percentage points`
  if (evidence.source === 'calculated') {
    const entry = evidence.index === undefined ? '' : ` · monthly entry ${evidence.index} (SubayBAYAN)`
    return `${label} · actual ${evidence.actual}% − target ${evidence.target}%${entry}`
  }
  return evidence.source === 'monthly'
    ? `${label} · latest monthly entry ${evidence.index} (SubayBAYAN)`
    : label
}
