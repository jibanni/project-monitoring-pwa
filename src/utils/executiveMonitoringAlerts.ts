import { getPmsHighRiskCauses, getMonitoringSlippage, type HighRiskCauseKey } from './highRiskReasons'
import { getPmsProjectStatus, isPmsHighRisk } from './projectStatus'
import { getLatestSubayMonthlyUpdate } from './subayMonthlyUpdate'

export type PortfolioAlertKey = HighRiskCauseKey | 'stale'

export type PortfolioAlert = {
  key: PortfolioAlertKey
  label: string
  evidence: string
}

/** Every High Risk project is also an alert; other follow-up concerns may overlap. */
export function getExecutiveMonitoringAlerts(
  project: Record<string, any>,
  source: 'official' | 'onsite',
  now = Date.now(),
): PortfolioAlert[] {
  const status = getPmsProjectStatus(project)
  if (status === 'Completed') return []

  const alerts: PortfolioAlert[] = isPmsHighRisk(project)
    ? getPmsHighRiskCauses(project).map(cause => ({
      key: cause.key,
      label: cause.label,
      evidence: cause.detail,
    }))
    : []

  const active = !['Terminated', 'Suspended', 'Cancelled'].includes(status)
  if (!active) return alerts

  const slippage = getMonitoringSlippage(project)
  if (slippage !== null && slippage <= -15 && !alerts.some(alert => alert.key === 'slippage')) {
    alerts.push({
      key: 'slippage',
      label: 'Negative slippage',
      evidence: `${slippage.toFixed(2)} percentage points${getLatestSubayMonthlyUpdate(project) ? ' · Latest SubayBAYAN report' : ''}`,
    })
  }

  const sourceDate = String((source === 'official' ? project.updated_at : project.last_inspection_date) ?? '').trim()
  const sourceTime = sourceDate ? new Date(sourceDate).getTime() : NaN
  if (!Number.isFinite(sourceTime) || now - sourceTime > 30 * 24 * 60 * 60 * 1000) {
    alerts.push({
      key: 'stale',
      label: 'No recent update',
      evidence: source === 'official'
        ? sourceDate ? `Last PMS record modification: ${sourceDate.slice(0, 10)}` : 'PMS modification date unavailable'
        : sourceDate ? `Last field inspection: ${sourceDate.slice(0, 10)}` : 'No field inspection date recorded',
    })
  }
  return alerts
}
