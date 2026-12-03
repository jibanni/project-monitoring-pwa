import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useNavigate } from 'react-router-dom'
import '../styles/executivePortfolioExplorer.css'

import type { PortfolioAlert, PortfolioAlertKey } from '../utils/executiveMonitoringAlerts'

export type ExplorerProject = {
  id: string
  title: string
  code: string
  area: string
  lgu: string
  year: string
  status: string
  alerts: PortfolioAlert[]
  hasNadaiDate: boolean
  inspectionAt?: string
}

export type ExplorerArea = {
  name: string
  projects: number
  completed: number
}

type ExplorerMode = 'status' | 'search' | 'areas' | 'alerts' | 'missingNadai'
export type ExplorerSelection = { mode: 'status'; status: string } | { mode: 'missingNadai' }

type Props = {
  source: 'official' | 'onsite'
  officialBatchAt: string | null
  officialBatchChecked: boolean
  latestScopedRecordAt: string | null
  projects: ExplorerProject[]
  highRiskCount: number
  areas: ExplorerArea[]
  selection: ExplorerSelection | null
  onClearSelection: () => void
  showMissingNadaiLink: boolean
  onArea: (area: string) => void
}

const NUMBER = new Intl.NumberFormat('en-PH')
const MAX_PROJECT_ROWS = 24

function formatPhtTimestamp(value: string): string | null {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return null
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return new Intl.DateTimeFormat('en-PH', { timeZone: 'UTC', month: 'short', day: 'numeric', year: 'numeric' }).format(new Date(value + 'T12:00:00Z'))
  }
  return new Intl.DateTimeFormat('en-PH', {
    timeZone: 'Asia/Manila',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  }).format(date)
}

const alertTitles: Record<PortfolioAlertKey, string> = {
  expired: 'Expired contract',
  slippage: 'Negative slippage',
  stale: 'No recent update',
  criticalStatus: 'Critical status',
  other: 'Other High Risk',
}

function projectStatusTone(status: string) {
  if (status === 'Completed') return 'completed'
  if (status === 'Ongoing') return 'ongoing'
  if (status === 'Under Procurement') return 'procurement'
  if (status === 'Not Yet Started') return 'not-started'
  if (['Suspended', 'Cancelled', 'Suspended / Cancelled', 'Terminated'].includes(status)) return 'critical'
  return 'other'
}

export default function ExecutivePortfolioExplorer({
  source,
  officialBatchAt,
  officialBatchChecked,
  latestScopedRecordAt,
  projects,
  highRiskCount,
  areas,
  selection,
  onClearSelection,
  showMissingNadaiLink,
  onArea,
}: Props) {
  const navigate = useNavigate()
  const [mode, setMode] = useState<ExplorerMode | null>(null)
  const statusSelection = selection?.mode === 'status' ? selection.status : null
  const [isClosing, setIsClosing] = useState(false)
  const [query, setQuery] = useState('')
  const [alertKey, setAlertKey] = useState<PortfolioAlertKey | 'all'>('all')
  const [visible, setVisible] = useState(MAX_PROJECT_ROWS)
  const [inspectionTimestamp, setInspectionTimestamp] = useState<string | null>(null)
  const searchRef = useRef<HTMLInputElement | null>(null)
  const closeRef = useRef<HTMLButtonElement | null>(null)
  const pendingAreaRef = useRef<string | null>(null)
  const onAreaLatestRef = useRef(onArea)
  onAreaLatestRef.current = onArea

  useEffect(() => {
    if (source !== 'onsite') return
    // The parent sends the latest inspection timestamp as an optional
    // data attribute for the on-site scope, never from an official batch.
    const timestamp = projects
      .map((project) => project.inspectionAt || '')
      .filter(Boolean)
      .sort()
      .slice(-1)[0]
    setInspectionTimestamp(timestamp ? formatPhtTimestamp(timestamp) : null)
  }, [projects, source])

  useEffect(() => {
    if (selection) {
      setIsClosing(false)
      setQuery('')
      setVisible(MAX_PROJECT_ROWS)
      setMode(selection.mode)
    }
  }, [selection])

  useEffect(() => {
    if (!mode) return
    setVisible(MAX_PROJECT_ROWS)
    closeRef.current?.focus()
    const onEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        setIsClosing(true)
      }
    }
    document.addEventListener('keydown', onEscape)
    return () => document.removeEventListener('keydown', onEscape)
  }, [mode, onClearSelection])

  useEffect(() => {
    if (mode === 'search') searchRef.current?.focus()
  }, [mode])

  // Keep the drawer mounted during its close animation. Clearing it
  // immediately prevents the macOS-style exit transition from showing.
  useEffect(() => {
    if (!isClosing) return
    const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const timer = window.setTimeout(() => {
      setMode(null)
      onClearSelection()
      setQuery('')
      setAlertKey('all')
      setIsClosing(false)
      const nextArea = pendingAreaRef.current
      pendingAreaRef.current = null
      if (nextArea) onAreaLatestRef.current(nextArea)
    }, prefersReducedMotion ? 0 : 340)

    return () => window.clearTimeout(timer)
  }, [isClosing, onClearSelection])

  const alerts = useMemo(() => {
    const seen = new Set<string>()
    const counts: Record<PortfolioAlertKey, number> = { expired: 0, slippage: 0, stale: 0, criticalStatus: 0, other: 0 }
    for (const project of projects) {
      if (project.alerts.length) seen.add(project.id)
      const keys = new Set(project.alerts.map((item) => item.key))
      for (const key of keys) counts[key] += 1
    }
    return { counts, unique: seen.size }
  }, [projects])

  const scopeProjects = useMemo(() => {
    const text = query.trim().toLowerCase()
    return projects.filter((project) => {
      if (mode === 'missingNadai' && project.hasNadaiDate) return false
      if (mode === 'status' && statusSelection && project.status !== statusSelection) return false
      if (mode === 'alerts' && (alertKey === 'all' ? !project.alerts.length : !project.alerts.some((item) => item.key === alertKey))) return false
      if (text && ![project.title, project.code].some((value) => value.toLowerCase().includes(text))) return false
      return true
    })
  }, [projects, query, mode, statusSelection, alertKey])

  const close = () => {
    if (isClosing) return
    setIsClosing(true)
  }

  const open = (nextMode: ExplorerMode) => {
    pendingAreaRef.current = null
    setIsClosing(false)
    onClearSelection()
    setQuery('')
    setAlertKey('all')
    setVisible(MAX_PROJECT_ROWS)
    setMode(nextMode)
  }

  const missingNadaiCount = projects.filter((project) => !project.hasNadaiDate).length
  const modeTitle = mode === 'missingNadai' ? 'Projects without recorded NADAI'
    : mode === 'status' ? statusSelection || 'Project Status'
    : mode === 'search' ? 'Project Search'
      : mode === 'areas' ? 'Province & HUC Comparison'
        : 'Monitoring Alerts'

  return (
    <>
      <div className="exec-insights-inline" aria-label="Executive Dashboard tools">
        <span
          className="exec-insights-freshness"
          title={source === 'official'
            ? 'Latest recorded PMS10 SubayBAYAN import batch; this is not the reporting date of every project. When import history is restricted, the latest accessible PMS record modification date is shown instead, clearly labeled.'
            : 'Latest field inspection recorded in the accessible Actual On-Site projects; it is not an official SubayBAYAN import.'}
        >
          {source === 'official'
            ? officialBatchAt
              ? `SubayBAYAN import: ${formatPhtTimestamp(officialBatchAt)} PHT`
              : officialBatchChecked
                ? latestScopedRecordAt
                  ? `PMS record modified: ${formatPhtTimestamp(latestScopedRecordAt.slice(0, 10))} · import history restricted`
                  : 'SubayBAYAN import: unavailable'
                : 'Checking import history…'
            : `Latest field inspection: ${inspectionTimestamp || 'unavailable'}`}
        </span>
        <nav className="exec-insights-links" aria-label="Dashboard analysis">
          <button type="button" onClick={() => open('search')}>Search Projects</button>
          {areas.length > 1 && <button type="button" onClick={() => open('areas')}>Compare Areas</button>}
          {showMissingNadaiLink && missingNadaiCount > 0 && (
            <button type="button" title="Review projects with no recorded NADAI date" onClick={() => open('missingNadai')}>
              Missing NADAI <span>{NUMBER.format(missingNadaiCount)}</span>
            </button>
          )}
          <button type="button" title="High Risk projects plus additional monitoring concerns" onClick={() => open('alerts')}>
            Monitoring Alerts <span aria-label={NUMBER.format(alerts.unique) + ' projects with alerts'}>{NUMBER.format(alerts.unique)}</span>
          </button>
        </nav>
      </div>

      {mode && createPortal(
        <div
          className={`exec-insights-overlay ${isClosing ? 'is-closing' : 'is-opening'}`}
          role="presentation"
          onPointerDown={(event) => {
            // Portal events bubble in the React tree, not just the DOM.
            // Keep text selection separate from dashboard area gestures.
            event.stopPropagation()
          }}
          onPointerUp={(event) => event.stopPropagation()}
          onPointerCancel={(event) => event.stopPropagation()}
          onWheel={(event) => event.stopPropagation()}
          onClick={(event) => event.stopPropagation()}
          onKeyDown={(event) => {
            event.stopPropagation()
            if (event.key === 'Escape') {
              event.preventDefault()
              close()
            }
          }}
          onMouseDown={(event) => {
            event.stopPropagation()
            if (event.target === event.currentTarget) close()
          }}
        >
          <div className="exec-insights-drawer-shell">
            <aside className="exec-insights-drawer" role="dialog" aria-modal="true" aria-label={modeTitle}>
            <header className="exec-insights-drawer-head">
              <div>
                <small>{source === 'official' ? 'SUBAYBAYAN OFFICIAL' : 'ACTUAL ON-SITE'}</small>
                <h2>{modeTitle}</h2>
              </div>
              <button ref={closeRef} type="button" aria-label="Close dashboard analysis" onClick={close}>✕</button>
            </header>

            {mode !== 'areas' && (
              <div className="exec-insights-search">
                <label htmlFor="exec-insights-search-input">Search project title or code</label>
                <div className="exec-insights-search-field">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
                    <circle cx="10.5" cy="10.5" r="6.5" />
                    <path d="M15.5 15.5 21 21" strokeLinecap="round" />
                  </svg>
                  <input
                    id="exec-insights-search-input"
                    ref={searchRef}
                    type="search"
                    placeholder="Type a project title or project code"
                    value={query}
                    onChange={(event) => { setQuery(event.target.value); setVisible(MAX_PROJECT_ROWS) }}
                  />
                </div>
              </div>
            )}

            {mode === 'alerts' && (
              <nav className="exec-insights-subnav" aria-label="Alert types">
                {([{key:'all',label:'All concerns'}, {key:'expired',label:'Expired contracts'}, {key:'slippage',label:'Negative slippage'}, {key:'criticalStatus',label:'Critical status'}, {key:'other',label:'Other High Risk'}, {key:'stale',label:'No recent update'}] as const)
                  .map((item) => <button
                    key={item.key}
                    type="button"
                    className={alertKey === item.key ? 'selected' : ''}
                    aria-pressed={alertKey === item.key}
                    onClick={() => { setAlertKey(item.key); setVisible(MAX_PROJECT_ROWS) }}
                  >
                    {item.label}
                    {item.key !== 'all' && <span>{NUMBER.format(alerts.counts[item.key])}</span>}
                  </button>)}
              </nav>
            )}

            {mode === 'areas' ? (
              <div className="exec-insights-table-scroll">
                <table className="exec-insights-table">
                  <thead><tr><th>Province / HUC</th><th>Projects</th><th>Completed</th><th>Completion</th><th/></tr></thead>
                  <tbody>{areas.map((area) => <tr key={area.name}>
                    <td>{area.name}</td>
                    <td>{NUMBER.format(area.projects)}</td>
                    <td>{NUMBER.format(area.completed)}</td>
                    <td className="exec-insights-area-progress">
                      <div className="exec-insights-area-progress-line">
                        <span style={{width: area.projects ? (area.completed / area.projects * 100) + '%' : '0%'}} />
                      </div>
                      {area.projects ? (area.completed / area.projects * 100).toFixed(1) + '%' : '—'}
                    </td>
                    <td><button type="button" disabled={!area.projects} onClick={() => { pendingAreaRef.current = area.name; close() }}>View →</button></td>
                  </tr>)}</tbody>
                </table>
                <p className="exec-insights-footnote">All five provinces and both HUCs are shown, including areas with no matching projects. Funding year, program and data source filters are preserved.</p>
              </div>
            ) : (
              <>
                <p className="exec-insights-results-count" aria-live="polite">
                  <strong>{NUMBER.format(scopeProjects.length)}</strong> {mode === 'alerts' ? 'projects with selected concerns' : mode === 'missingNadai' ? 'projects with no recorded NADAI date' : 'matching projects'}
                  {mode === 'alerts' && <span> · {alertKey === 'all' && !query.trim() ? `Includes ${NUMBER.format(highRiskCount)} High Risk projects. ` : ''}Counts are unique projects; reasons may overlap.</span>}
                </p>
                {mode === 'missingNadai' && <p className="exec-insights-nadai-note">
                  These projects are excluded from the fund-download-year breakdown because no usable NADAI date is recorded. A missing date does not prove that funds have not been downloaded. Verify against the original SubayBAYAN record before changing project information.
                </p>}
                <div className="exec-insights-table-scroll">
                  <table className="exec-insights-table exec-insights-project-table">
                    <thead>
                      <tr>
                        <th>Project</th>
                        <th>LGU / Area</th>
                        <th>FY</th>
                        <th>{mode === 'alerts' ? 'Monitoring concern' : 'Status'}</th>
                        {mode === 'missingNadai' && <th>NADAI date</th>}
                        <th/>
                      </tr>
                    </thead>
                    <tbody>
                      {scopeProjects.slice(0, visible).map((project, index) => (
                        <tr key={project.id || project.code || index}>
                          <td className="exec-insights-project-identity">
                            <strong className="exec-insights-project-title">{project.title}</strong>
                            <small className={project.code ? 'exec-insights-project-code' : 'exec-insights-project-code is-missing'}>{project.code || 'No project code'}</small>
                          </td>
                          <td><span className="exec-insights-project-lgu">{project.lgu}</span><small>{project.area}</small></td>
                          <td className="exec-insights-project-year">{project.year}</td>
                          <td>{mode === 'alerts'
                            ? project.alerts
                              .filter((a) => alertKey === 'all' || a.key === alertKey)
                              .map((alert) => <div key={alert.key} className="exec-insights-alert-detail">
                                <strong>{alertTitles[alert.key]}</strong>
                                <small>{alert.evidence}</small>
                              </div>)
                            : <span className={`exec-insights-project-status tone-${projectStatusTone(project.status)}`}>
                              <i aria-hidden="true" />{project.status}
                            </span>}</td>
                          {mode === 'missingNadai' && <td className="exec-insights-nadai-empty-date">Not recorded</td>}
                          <td className="exec-insights-project-action"><button className="exec-insights-view-project" disabled={!project.id} type="button" aria-label={`View ${project.title}`} onClick={() => {
                            if (!project.id) return
                            close()
                            navigate(`/projects/${encodeURIComponent(project.id)}`)
                          }}>View →</button></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {!scopeProjects.length && <p className="exec-insights-empty">No projects match this selection.</p>}
                </div>
                {scopeProjects.length > visible && <button className="exec-insights-more" type="button" onClick={() => setVisible((n) => n + MAX_PROJECT_ROWS)}>
                  Show more projects ({NUMBER.format(scopeProjects.length - visible)} remaining)
                </button>}
                {mode === 'alerts' && <p className="exec-insights-footnote">
                  Every expired prevailing contract on a non-completed project is High Risk. Negative slippage is 15% or more behind target (target minus accomplishment). “No recent update” means no PMS record modification within 30 days for Official or no inspection within 30 days for Actual On-Site; it does not prove a portal record is outdated.
                </p>}
              </>
            )}
            </aside>
          </div>
        </div>, document.body
      )}
    </>
  )
}
