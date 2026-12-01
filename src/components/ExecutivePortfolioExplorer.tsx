import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useNavigate } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import '../styles/executivePortfolioExplorer.css'

export type PortfolioAlertKey = 'expired' | 'slippage' | 'stale'

export type ExplorerProject = {
  id: string
  title: string
  code: string
  area: string
  lgu: string
  year: string
  status: string
  alerts: { key: PortfolioAlertKey; label: string; evidence: string }[]
}

export type ExplorerArea = {
  name: string
  projects: number
  completed: number
}

type ExplorerMode = 'status' | 'search' | 'areas' | 'alerts'

type Props = {
  source: 'official' | 'onsite'
  projects: ExplorerProject[]
  areas: ExplorerArea[]
  statusSelection: string | null
  onClearStatus: () => void
  onArea: (area: string) => void
}

const NUMBER = new Intl.NumberFormat('en-PH')
const MAX_PROJECT_ROWS = 24

function formatPhtTimestamp(value: string): string | null {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return null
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

function recentInspectionLabel(projects: ExplorerProject[]): string {
  // On-site update timing is based on inspection dates, not official import dates.
  const recent = projects.map((project) => project.alerts).length
  return recent ? '' : ''
}

const alertTitles: Record<PortfolioAlertKey, string> = {
  expired: 'Expired contract',
  slippage: 'Negative slippage',
  stale: 'No recent update',
}

export default function ExecutivePortfolioExplorer({
  source,
  projects,
  areas,
  statusSelection,
  onClearStatus,
  onArea,
}: Props) {
  const navigate = useNavigate()
  const [mode, setMode] = useState<ExplorerMode | null>(null)
  const [query, setQuery] = useState('')
  const [alertKey, setAlertKey] = useState<PortfolioAlertKey | 'all'>('all')
  const [visible, setVisible] = useState(MAX_PROJECT_ROWS)
  const [importTimestamp, setImportTimestamp] = useState<string | null>(null)
  const [importState, setImportState] = useState<'loading' | 'ready' | 'unavailable'>('loading')
  const [inspectionTimestamp, setInspectionTimestamp] = useState<string | null>(null)
  const searchRef = useRef<HTMLInputElement | null>(null)
  const closeRef = useRef<HTMLButtonElement | null>(null)

  useEffect(() => {
    if (source !== 'official') return
    let alive = true
    void (async () => {
      const { data, error } = await supabase
        .from('subay_import_batches')
        .select('created_at')
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle()
      if (!alive) return
      const timestamp = !error && data?.created_at ? formatPhtTimestamp(data.created_at) : null
      setImportTimestamp(timestamp)
      setImportState(timestamp ? 'ready' : 'unavailable')
    })().catch(() => {
      if (alive) setImportState('unavailable')
    })
    return () => { alive = false }
  }, [source])

  useEffect(() => {
    if (source !== 'onsite') return
    // The parent sends the latest inspection timestamp as an optional
    // data attribute for the on-site scope, never from an official batch.
    const timestamp = projects
      .map((project) => (project as ExplorerProject & { inspectionAt?: string }).inspectionAt || '')
      .filter(Boolean)
      .sort()
      .at(-1)
    setInspectionTimestamp(timestamp ? formatPhtTimestamp(timestamp) : null)
  }, [projects, source])

  useEffect(() => {
    if (statusSelection) setMode('status')
  }, [statusSelection])

  useEffect(() => {
    if (!mode) return
    setVisible(MAX_PROJECT_ROWS)
    closeRef.current?.focus()
    const onEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { setMode(null); onClearStatus() }
    }
    document.addEventListener('keydown', onEscape)
    return () => document.removeEventListener('keydown', onEscape)
  }, [mode, onClearStatus])

  useEffect(() => {
    if (mode === 'search') searchRef.current?.focus()
  }, [mode])

  const alerts = useMemo(() => {
    const seen = new Set<string>()
    const counts: Record<PortfolioAlertKey, number> = { expired: 0, slippage: 0, stale: 0 }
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
      if (mode === 'status' && statusSelection && project.status !== statusSelection) return false
      if (mode === 'alerts' && (alertKey === 'all' ? !project.alerts.length : !project.alerts.some((item) => item.key === alertKey))) return false
      if (text && ![project.title, project.code].some((value) => value.toLowerCase().includes(text))) return false
      return true
    })
  }, [projects, query, mode, statusSelection, alertKey])

  const close = () => {
    setMode(null)
    onClearStatus()
    setQuery('')
    setAlertKey('all')
  }

  const open = (nextMode: ExplorerMode) => {
    onClearStatus()
    setQuery('')
    setAlertKey('all')
    setVisible(MAX_PROJECT_ROWS)
    setMode(nextMode)
  }

  const modeTitle = mode === 'status' ? statusSelection || 'Project Status'
    : mode === 'search' ? 'Project Search'
      : mode === 'areas' ? 'Province & HUC Comparison'
        : 'Monitoring Alerts'

  return (
    <>
      <div className="exec-insights-inline" aria-label="Executive Dashboard tools">
        <span
          className="exec-insights-freshness"
          title={source === 'official'
            ? 'Latest recorded PMS10 SubayBAYAN import batch; this is not the reporting date of every project. Import history visibility depends on access permissions.'
            : 'Latest field inspection recorded in the accessible Actual On-Site projects; it is not an official SubayBAYAN import.'}
        >
          {source === 'official'
            ? importState === 'ready'
              ? `SubayBAYAN import: ${importTimestamp} PHT`
              : importState === 'loading'
                ? 'Checking import history…'
                : 'SubayBAYAN import: unavailable'
            : `Latest field inspection: ${inspectionTimestamp || 'unavailable'}`}
        </span>
        <nav className="exec-insights-links" aria-label="Dashboard analysis">
          <button type="button" onClick={() => open('search')}>Search Projects</button>
          <button type="button" onClick={() => open('areas')}>Compare Areas</button>
          <button type="button" onClick={() => open('alerts')}>
            Monitoring Alerts <span aria-label={NUMBER.format(alerts.unique) + ' projects with alerts'}>{NUMBER.format(alerts.unique)}</span>
          </button>
        </nav>
      </div>

      {mode && createPortal(
        <div className="exec-insights-overlay" role="presentation" onMouseDown={(event) => {
          if (event.target === event.currentTarget) close()
        }}>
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
                <input
                  id="exec-insights-search-input"
                  ref={searchRef}
                  type="search"
                  placeholder="Type a project title or project code"
                  value={query}
                  onChange={(event) => { setQuery(event.target.value); setVisible(MAX_PROJECT_ROWS) }}
                />
              </div>
            )}

            {mode === 'alerts' && (
              <nav className="exec-insights-subnav" aria-label="Alert types">
                {([{key:'all',label:'All concerns'}, {key:'expired',label:'Expired contracts'}, {key:'slippage',label:'Negative slippage'}, {key:'stale',label:'No recent update'}] as const)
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
                      {area.projects ? (area.completed / area.projects * 100).toFixed(1) : '—'}%
                    </td>
                    <td><button type="button" disabled={!area.projects} onClick={() => {onArea(area.name);close()}}>View →</button></td>
                  </tr>)}</tbody>
                </table>
                <p className="exec-insights-footnote">All five provinces and both HUCs are shown, including areas with no matching projects. Funding year, program and data source filters are preserved.</p>
              </div>
            ) : (
              <>
                <p className="exec-insights-results-count">
                  {NUMBER.format(scopeProjects.length)} {mode === 'alerts' ? 'projects with selected concerns' : 'matching projects'}
                  {mode === 'alerts' && <span> · Alerts may overlap. Date-based checks use the current date.</span>}
                </p>
                <div className="exec-insights-table-scroll">
                  <table className="exec-insights-table">
                    <thead>
                      <tr>
                        <th>Project</th>
                        <th>LGU / Area</th>
                        <th>FY</th>
                        <th>{mode === 'alerts' ? 'Monitoring concern' : 'Status'}</th>
                        <th/>
                      </tr>
                    </thead>
                    <tbody>
                      {scopeProjects.slice(0, visible).map((project, index) => (
                        <tr key={project.id || project.code || index}>
                          <td>
                            <strong>{project.title}</strong>
                            <small>{project.code || 'No project code'}</small>
                          </td>
                          <td>{project.lgu}<small>{project.area}</small></td>
                          <td>{project.year}</td>
                          <td>{mode === 'alerts'
                            ? project.alerts
                              .filter((a) => alertKey === 'all' || a.key === alertKey)
                              .map((alert) => <div key={alert.key} className="exec-insights-alert-detail">
                                <strong>{alertTitles[alert.key]}</strong>
                                <small>{alert.evidence}</small>
                              </div>)
                            : project.status}</td>
                          <td><button disabled={!project.id} type="button" onClick={() => {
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
                  Expired contracts exclude completed projects. Negative slippage requires a documented variance of at least −15 percentage points. “No recent update” means no PMS record modification within 30 days for Official or no inspection within 30 days for Actual On-Site; it does not prove a portal record is outdated.
                </p>}
              </>
            )}
          </aside>
        </div>, document.body
      )}
    </>
  )
}
