import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import '../styles/executiveDashboardGuidedDesktop.css'

type StatusRow = { name: string; value: number; color: string }
type AttentionRow = { key: string; label: string; value: number; color: string }
type FundYearRow = { key: string; label: string; count: number; physical: number; financial: number }

type Props = {
  area: string
  areaOptions: string[]
  program: string
  programOptions: { value: string; label: string }[]
  yearOptions: string[]
  selectedYears: string[]
  dataSource: 'official' | 'onsite'
  projects: number
  costLabel: string
  completionRate: string
  completed: number
  financialRate: string
  highRisk: number
  statusRows: StatusRow[]
  attentionRows: AttentionRow[]
  fundRows: FundYearRow[]
  nadaiCount: number
  onArea: (value: string) => void
  onProgram: (value: string) => void
  onYear: (value: string) => void
  onReset: () => void
  onExport: () => void
  onDetailed: () => void
  onAttention: () => void
  onFundDetail: (key: string, metric: 'physical' | 'financial') => void
  isExporting: boolean
  exportError: string
}

const count = (value: number) => value.toLocaleString('en-PH')
const percent = (value: number) => Math.min(100, Math.max(0, value)).toFixed(1) + '%'

export default function ExecutiveDashboardGuidedDesktop(props: Props) {
  const navigate = useNavigate()
  const [showHelp, setShowHelp] = useState(false)
  const yearLabel = props.selectedYears.length === 0
    ? 'All funding years'
    : props.selectedYears.length === 1
      ? 'FY ' + props.selectedYears[0]
      : props.selectedYears.length + ' funding years'
  const scopeLabel = props.programOptions.find((item) => item.value === props.program)?.label ?? props.program

  return (
    <main className="pms-exec-guide" aria-labelledby="pms-exec-guide-title">
      <header className="pms-exec-guide-header">
        <div className="pms-exec-guide-ident">
          <img src="/dilg-logo.png" alt="DILG seal" />
          <div>
            <span className="pms-exec-guide-kicker">DILG REGION X · PDMU</span>
            <h1 id="pms-exec-guide-title">Executive Dashboard</h1>
            <p>Portfolio overview for project monitoring and management</p>
          </div>
        </div>
        <div className="pms-exec-guide-actions">
          <span className="pms-exec-guide-source">
            <span className="pms-exec-guide-source-dot" aria-hidden="true" />
            {props.dataSource === 'official' ? 'SubayBAYAN Official' : 'Actual On-Site'}
          </span>
          <button type="button" className="pms-exec-guide-button subtle" aria-expanded={showHelp} onClick={() => setShowHelp((v) => !v)}>
            {showHelp ? 'Hide guide' : 'How to use'}
          </button>
          <button type="button" className="pms-exec-guide-button outline" disabled={props.isExporting} onClick={props.onExport}>
            {props.isExporting ? 'Preparing PDF…' : 'Export PDF'}
          </button>
        </div>
      </header>

      <section className="pms-exec-guide-welcome" aria-label="How to read this dashboard">
        <div>
          <span className="pms-exec-guide-step">START HERE</span>
          <strong>Choose what to monitor, then review the results.</strong>
          <p>Filter by reporting area, program, and funding year. Counts and charts will update together.</p>
        </div>
        <button type="button" className="pms-exec-guide-welcome-button" onClick={() => navigate('/projects')}>
          Open Project Registry <span aria-hidden="true">→</span>
        </button>
      </section>

      {showHelp && <section className="pms-exec-guide-help" aria-label="Dashboard guidance">
        <div><strong>1 · Select the scope</strong><span>Choose a province or city, a program, and the funding year(s).</span></div>
        <div><strong>2 · Understand the results</strong><span>Read the headline indicators and compare the project status bars.</span></div>
        <div><strong>3 · Take action</strong><span>Review high-risk reasons or open the Project Registry for individual records.</span></div>
        <p><strong>About data:</strong> The source indicator shows which PMS10 dataset you are viewing. The current date is not proof that the underlying records were updated today.</p>
      </section>}

      <section className="pms-exec-guide-filters" aria-label="Portfolio filters">
        <div className="pms-exec-guide-filter-head">
          <div>
            <span className="pms-exec-guide-kicker">REPORTING SCOPE</span>
            <h2>View projects by area, program and year</h2>
          </div>
          <button type="button" className="pms-exec-guide-reset" onClick={props.onReset}>Reset filters</button>
        </div>
        <div className="pms-exec-guide-filter-grid">
          <label className="pms-exec-guide-field">
            <span>Reporting area</span>
            <select value={props.area} onChange={(e) => props.onArea(e.target.value)} aria-label="Select reporting area">
              {props.areaOptions.map((value) => <option key={value} value={value}>{value}</option>)}
            </select>
          </label>
          <label className="pms-exec-guide-field">
            <span>Funding program</span>
            <select value={props.program} onChange={(e) => props.onProgram(e.target.value)} aria-label="Select funding program">
              {props.programOptions.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
            </select>
          </label>
          <div className="pms-exec-guide-field">
            <span>Funding year</span>
            <details className="pms-exec-guide-years">
              <summary aria-label="Select one or more funding years">{yearLabel}<span className="pms-exec-guide-chevron" aria-hidden="true">⌄</span></summary>
              <div className="pms-exec-guide-year-options">
                <button type="button" onClick={() => props.onYear('All FY')}>All funding years</button>
                {props.yearOptions.map((year) => <label key={year}>
                  <input type="checkbox" checked={props.selectedYears.includes(year)} onChange={() => props.onYear(year)} />
                  FY {year}
                </label>)}
              </div>
            </details>
          </div>
        </div>
        <p className="pms-exec-guide-current-scope">
          Showing <strong>{count(props.projects)}</strong> projects · {props.area} · {scopeLabel} · {yearLabel}
        </p>
      </section>

      <section className="pms-exec-guide-kpis" aria-label="Portfolio key figures">
        <article className="pms-exec-guide-kpi navy">
          <span>Projects monitored</span>
          <strong>{count(props.projects)}</strong>
          <small>{props.costLabel} total project cost</small>
        </article>
        <article className="pms-exec-guide-kpi green">
          <span>Projects completed</span>
          <strong>{props.completionRate}</strong>
          <small>{count(props.completed)} of {count(props.projects)} projects</small>
        </article>
        <article className="pms-exec-guide-kpi blue">
          <span>Financial accomplishment</span>
          <strong>{props.financialRate}</strong>
          <small>Weighted project financial progress</small>
        </article>
        <button type="button" className="pms-exec-guide-kpi red pms-exec-guide-kpi-action" onClick={props.onAttention}>
          <span>High-risk projects</span>
          <strong>{count(props.highRisk)}</strong>
          <small>Review monitoring concerns <span aria-hidden="true">→</span></small>
        </button>
      </section>

      <section className="pms-exec-guide-analysis" aria-label="Implementation and management priorities">
        <article className="pms-exec-guide-panel">
          <div className="pms-exec-guide-panel-heading">
            <div>
              <span className="pms-exec-guide-kicker">IMPLEMENTATION STATUS</span>
              <h2>Where projects stand</h2>
              <p>Number and share of projects in each reported status.</p>
            </div>
            <span className="pms-exec-guide-panel-total">{count(props.projects)} total</span>
          </div>
          <div className="pms-exec-guide-status-list">
            {props.statusRows.length ? props.statusRows.map((row) => {
              const share = props.projects ? row.value / props.projects * 100 : 0
              return <div className="pms-exec-guide-status-row" key={row.name}>
                <div className="pms-exec-guide-status-head">
                  <span><i style={{ backgroundColor: row.color }} aria-hidden="true" />{row.name}</span>
                  <strong>{count(row.value)} <small>{percent(share)}</small></strong>
                </div>
                <div className="pms-exec-guide-status-track" role="img" aria-label={row.name + ': ' + count(row.value) + ' projects, ' + percent(share)}>
                  <span style={{ backgroundColor: row.color, width: String(share) + '%' }} />
                </div>
              </div>
            }) : <p>No projects in this reporting scope.</p>}
          </div>
        </article>
        <article className="pms-exec-guide-panel pms-exec-guide-attention">
          <div className="pms-exec-guide-panel-heading">
            <div>
              <span className="pms-exec-guide-kicker">MANAGEMENT PRIORITIES</span>
              <h2>Projects needing attention</h2>
              <p>Start here when reviewing implementation issues.</p>
            </div>
          </div>
          <div className="pms-exec-guide-alert-number">
            <strong>{count(props.highRisk)}</strong>
            <span>high-risk projects identified in this scope</span>
          </div>
          {props.attentionRows.length ? <div className="pms-exec-guide-attention-list">
            {props.attentionRows.map((row) => <div key={row.key}>
              <span>{row.label}</span><strong>{count(row.value)}</strong>
            </div>)}
          </div> : <p className="pms-exec-guide-no-attention">No monitored high-risk reasons in this selection.</p>}
          <p className="pms-exec-guide-attention-note">A project can have multiple concerns. The risk review provides the recorded classification reasons.</p>
          <button type="button" className="pms-exec-guide-button primary" onClick={props.onAttention}>Review high-risk reasons →</button>
          <button type="button" className="pms-exec-guide-button inline" onClick={props.onDetailed}>Open Detailed Dashboard →</button>
        </article>
      </section>

      {props.selectedYears.length > 0 && <section className="pms-exec-guide-panel pms-exec-guide-funds" aria-label="NADAI year performance">
        <div className="pms-exec-guide-panel-heading">
          <div>
            <span className="pms-exec-guide-kicker">FUND DOWNLOAD PROGRESS</span>
            <h2>Progress by NADAI year</h2>
            <p>{count(props.nadaiCount)} of {count(props.projects)} projects have an NADAI date. Select a metric to view records.</p>
          </div>
        </div>
        {props.fundRows.length ? <div className="pms-exec-guide-fund-grid">
          {props.fundRows.map((row) => <div key={row.key} className="pms-exec-guide-fund-row">
            <div><strong>{row.label}</strong><small>{count(row.count)} projects</small></div>
            <button type="button" onClick={() => props.onFundDetail(row.key, 'physical')}><span>Physical</span><strong>{percent(row.physical)}</strong></button>
            <button type="button" onClick={() => props.onFundDetail(row.key, 'financial')}><span>Financial</span><strong>{percent(row.financial)}</strong></button>
          </div>)}
        </div> : <p>No fund download dates recorded in this scope.</p>}
      </section>}

      <footer className="pms-exec-guide-footer">
        <span>Source: {props.dataSource === 'official' ? 'PMS10 SubayBAYAN Official records' : 'PMS10 Actual On-Site records'}.</span>
        <span>Dashboard viewing date is not the date of the latest source update.</span>
      </footer>
      {props.exportError && <p role="alert" className="pms-exec-guide-export-error">{props.exportError}</p>}
    </main>
  )
}
