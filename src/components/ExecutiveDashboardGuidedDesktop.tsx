import { useNavigate } from 'react-router-dom'
import '../styles/executiveDashboardGuidedDesktop.css'

type StatusRow = { name: string; value: number; color: string }
type AttentionRow = { key: string; label: string; value: number; color: string }
type FundYearRow = { key: string; label: string; count: number; physical: number; financial: number }
type AreaRow = { name: string; projects: number; completed: number }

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
  areaRows: AreaRow[]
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
  const yearLabel = !props.selectedYears.length
    ? 'All funding years'
    : props.selectedYears.length === 1
      ? 'FY ' + props.selectedYears[0]
      : props.selectedYears.length + ' selected FYs'
  const statusTotal = props.statusRows.reduce((sum, row) => sum + row.value, 0)

  return (
    <main className="pms-exec-guide pms-pure" aria-labelledby="pms-pure-title">
      <header className="pms-pure-header">
        <div className="pms-pure-identity">
          <img src="/dilg-logo.png" alt="DILG seal" />
          <div>
            <span>PMS10 <i aria-hidden="true">·</i> DILG REGION X</span>
            <h1 id="pms-pure-title">Executive Dashboard</h1>
          </div>
        </div>
        <div className="pms-pure-toolbar">
          <span className="pms-pure-source"><i aria-hidden="true" />{props.dataSource === 'official' ? 'SubayBAYAN Official' : 'Actual On-Site'}</span>
          <button type="button" onClick={() => navigate('/projects')}>Projects</button>
          <button type="button" onClick={props.onDetailed}>Detailed View</button>
          <button type="button" className="is-primary" disabled={props.isExporting} onClick={props.onExport}>
            {props.isExporting ? 'Exporting…' : 'Export PDF'}
          </button>
        </div>
      </header>

      <section className="pms-pure-filter-bar" aria-label="Dashboard filters">
        <label>
          <span>Area</span>
          <select value={props.area} onChange={(event) => props.onArea(event.target.value)} aria-label="Reporting area">
            {props.areaOptions.map((value) => <option key={value} value={value}>{value}</option>)}
          </select>
        </label>
        <label>
          <span>Program</span>
          <select value={props.program} onChange={(event) => props.onProgram(event.target.value)} aria-label="Funding program">
            {props.programOptions.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
          </select>
        </label>
        <div className="pms-pure-year-select">
          <span>Funding year</span>
          <details>
            <summary aria-label="Select funding year">{yearLabel}<span aria-hidden="true">⌄</span></summary>
            <div className="pms-pure-year-menu">
              <button type="button" onClick={() => props.onYear('All FY')}>All funding years</button>
              {props.yearOptions.map((year) => <label key={year}>
                <input type="checkbox" checked={props.selectedYears.includes(year)} onChange={() => props.onYear(year)} />
                FY {year}
              </label>)}
            </div>
          </details>
        </div>
        <button type="button" className="pms-pure-reset" onClick={props.onReset} title="Reset all dashboard filters">Reset</button>
      </section>

      <section className="pms-pure-kpis" aria-label="Key performance indicators">
        <article className="pms-pure-kpi kpi-projects">
          <div className="pms-pure-kpi-label"><span>PROJECTS</span><i aria-hidden="true">▦</i></div>
          <strong>{count(props.projects)}</strong>
          <small>{props.costLabel} total cost</small>
        </article>
        <article className="pms-pure-kpi kpi-completion">
          <div className="pms-pure-kpi-label"><span>COMPLETION</span><i aria-hidden="true">✓</i></div>
          <strong>{props.completionRate}</strong>
          <small>{count(props.completed)} completed</small>
        </article>
        <article className="pms-pure-kpi kpi-finance">
          <div className="pms-pure-kpi-label"><span>FINANCIAL</span><i aria-hidden="true">₱</i></div>
          <strong>{props.financialRate}</strong>
          <small>Accomplishment</small>
        </article>
        <button type="button" className="pms-pure-kpi kpi-risk" onClick={props.onAttention} aria-label={count(props.highRisk) + ' high risk projects. Review risk reasons.'}>
          <div className="pms-pure-kpi-label"><span>HIGH RISK</span><i aria-hidden="true">!</i></div>
          <strong>{count(props.highRisk)}</strong>
          <small>View risk reasons <span aria-hidden="true">→</span></small>
        </button>
      </section>

      <section className="pms-pure-charts" aria-label="Portfolio charts">
        <article className="pms-pure-chart pms-pure-status">
          <div className="pms-pure-chart-title">
            <h2>Project Status</h2>
            <span>{count(statusTotal)} projects</span>
          </div>
          {statusTotal > 0 ? (
            <>
              <div className="pms-pure-stacked" role="img" aria-label="Project status share of all monitored projects">
                {props.statusRows.map((row) => (
                  <span
                    key={row.name}
                    style={{ width: (row.value / statusTotal * 100) + '%', backgroundColor: row.color }}
                    title={row.name + ': ' + count(row.value)}
                  />
                ))}
              </div>
              <div className="pms-pure-status-rows">
                {props.statusRows.map((row) => <div className="pms-pure-status-item" key={row.name}>
                  <span className="pms-pure-status-name"><i style={{ backgroundColor: row.color }} aria-hidden="true" />{row.name}</span>
                  <div className="pms-pure-status-track" aria-hidden="true"><span style={{ backgroundColor: row.color, width: (row.value / statusTotal * 100) + '%' }} /></div>
                  <strong>{count(row.value)}</strong>
                  <small>{percent(row.value / statusTotal * 100)}</small>
                </div>)}
              </div>
            </>
          ) : <div className="pms-pure-empty">No project status data</div>}
        </article>

        <article className="pms-pure-chart pms-pure-areas">
          <div className="pms-pure-chart-title">
            <h2>{props.area === 'Region X' ? 'Projects by Area' : 'Projects by LGU'}</h2>
            <span><i className="pms-pure-green-dot" /> Completed</span>
          </div>
          <div className="pms-pure-areas-list">
            {props.areaRows.length ? props.areaRows.map((item) => {
              const share = item.projects ? item.completed / item.projects * 100 : 0
              return <div key={item.name} className="pms-pure-area-item">
                <div className="pms-pure-area-head">
                  <span title={item.name}>{item.name}</span>
                  <strong>{count(item.completed)} <small>/ {count(item.projects)}</small></strong>
                </div>
                <div className="pms-pure-area-track" role="img" aria-label={item.name + ': ' + item.completed + ' of ' + item.projects + ' projects completed'}>
                  <span style={{ width: percent(share) }} />
                </div>
              </div>
            }) : <div className="pms-pure-empty">No geographic records</div>}
          </div>
        </article>
      </section>

      {props.selectedYears.length > 0 && <section className="pms-pure-nadai" aria-label="NADAI progress">
        <div className="pms-pure-nadai-title">
          <h2>NADAI Progress</h2>
          <span>{count(props.nadaiCount)} / {count(props.projects)} with NADAI</span>
        </div>
        <div className="pms-pure-nadai-items">
          {props.fundRows.map((row) => <div key={row.key} className="pms-pure-nadai-item">
            <strong>{row.label}</strong>
            <small>{count(row.count)} projects</small>
            <button type="button" onClick={() => props.onFundDetail(row.key, 'physical')}>Physical <b>{percent(row.physical)}</b></button>
            <button type="button" onClick={() => props.onFundDetail(row.key, 'financial')}>Financial <b>{percent(row.financial)}</b></button>
          </div>)}
          {!props.fundRows.length && <div className="pms-pure-empty">No NADAI dates recorded</div>}
        </div>
      </section>}

      {props.exportError && <p role="alert" className="pms-pure-error">{props.exportError}</p>}
    </main>
  )
}
