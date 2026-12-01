import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import type { GisAlert, GisGpsReview } from '../utils/gisDesktopAnalysis'

export type GisDeskLayer = 'street' | 'satellite' | 'terrain'
export type GisDeskGpsFilter = 'all' | 'mapped' | 'missing' | 'review' | 'inspection' | 'registry'

export type GisDesktopRow = {
  id: string
  title: string
  code: string
  area: string
  lgu: string
  barangay: string
  year: string
  program: string
  status: string
  risk: string
  cost: string
  latitude: number | null
  longitude: number | null
  locationSource: string
  canUpdate: boolean
  gps: GisGpsReview
  alerts: GisAlert[]
}

export function GisDesktopToolbar({
  mapLayer,
  onLayer,
  gpsFilter,
  onGpsFilter,
  showInspectionMarkers,
  onInspectionMarkers,
  showClusters,
  onClusters,
  onPrint,
  displayed,
  reviewed,
  alerted,
}: {
  mapLayer: GisDeskLayer
  onLayer: (value: GisDeskLayer) => void
  gpsFilter: GisDeskGpsFilter
  onGpsFilter: (value: GisDeskGpsFilter) => void
  showInspectionMarkers: boolean
  onInspectionMarkers: (value: boolean) => void
  showClusters: boolean
  onClusters: (value: boolean) => void
  onPrint: () => void
  displayed: number
  reviewed: number
  alerted: number
}) {
  return <div className="pm-gis-desktop-tools" aria-label="GIS map controls">
    <div className="pm-gis-tools-start">
      <span className="pm-gis-tools-title">MAP DISPLAY</span>
      <label className="pm-gis-tools-field">
        <span>Basemap</span>
        <select aria-label="GIS basemap" value={mapLayer} onChange={event => onLayer(event.target.value as GisDeskLayer)}>
          <option value="satellite">Satellite</option>
          <option value="street">Street</option>
          <option value="terrain">Topographic</option>
        </select>
      </label>
      <label className="pm-gis-tools-field pm-gis-tools-gps-field">
        <span>GPS records</span>
        <select aria-label="Filter GIS by GPS availability" value={gpsFilter} onChange={event => onGpsFilter(event.target.value as GisDeskGpsFilter)}>
          <option value="all">All GPS records</option>
          <option value="mapped">Mapped projects</option>
          <option value="missing">Missing / invalid</option>
          <option value="review">Needs GPS review</option>
          <option value="inspection">Inspection GPS available</option>
          <option value="registry">Registry GPS available</option>
        </select>
      </label>
      <div className="pm-gis-tools-switches">
        <label className="pm-gis-tools-check" title="Display field inspection GPS independently of project registry coordinates">
          <input type="checkbox" checked={showInspectionMarkers} onChange={e => onInspectionMarkers(e.target.checked)}/>
          Field GPS
        </label>
        <label className="pm-gis-tools-check" title="Group nearby project markers at lower zoom levels">
          <input type="checkbox" checked={showClusters} onChange={e => onClusters(e.target.checked)}/>
          Cluster
        </label>
      </div>
    </div>
    <div className="pm-gis-tools-end">
      <div className="pm-gis-tools-counts" aria-label="GIS totals in selected filters">
        <span><strong>{displayed.toLocaleString('en-PH')}</strong> mapped</span>
        <span><strong>{reviewed.toLocaleString('en-PH')}</strong> GPS review</span>
        <span><strong>{alerted.toLocaleString('en-PH')}</strong> alerts</span>
      </div>
      <button type="button" className="pm-gis-print-action" onClick={onPrint} title="Print the GIS monitoring report or save as PDF">
        Print / PDF
      </button>
    </div>
  </div>
}

function formatCoords(coords: [number, number] | null) {
  return coords ? coords.map(x => x.toFixed(6)).join(', ') : 'Not recorded'
}

export function GisDesktopSidebar({
  rows,
  selectedId,
  onSelect,
  gpsOnly,
}: {
  rows: GisDesktopRow[]
  selectedId: string
  onSelect: (id: string) => void
  gpsOnly: boolean
}) {
  const [tab, setTab] = useState<'projects' | 'gps' | 'alerts'>('projects')
  const [reviewExpanded, setReviewExpanded] = useState('')
  const [reviewCategory, setReviewCategory] = useState<'all' | 'invalid' | 'discrepancy' | 'registry-missing' | 'missing'>('all')
  const [reviewSearch, setReviewSearch] = useState('')
  const [visibleCount, setVisibleCount] = useState(60)
  const selectedRef = useRef<HTMLDivElement | null>(null)
  const reviewPriority = (code: GisGpsReview['code']) => {
    if (code === 'invalid' || code === 'field-invalid') return 0
    if (code === 'discrepancy') return 1
    if (code === 'registry-missing') return 2
    return 3
  }
  const review = rows
    .filter(row => row.gps.needsReview)
    .sort((a, b) => reviewPriority(a.gps.code) - reviewPriority(b.gps.code) || a.area.localeCompare(b.area) || a.title.localeCompare(b.title))
  const reviewCounts = {
    invalid: review.filter(row => row.gps.code === 'invalid' || row.gps.code === 'field-invalid').length,
    discrepancy: review.filter(row => row.gps.code === 'discrepancy').length,
    registryMissing: review.filter(row => row.gps.code === 'registry-missing').length,
    missing: review.filter(row => row.gps.code === 'missing').length,
  }
  const alerts = rows.filter(row => row.alerts.length)
  const reviewByCategory = review.filter(row => reviewCategory === 'all' ||
    (reviewCategory === 'invalid' ? row.gps.code === 'invalid' || row.gps.code === 'field-invalid'
      : row.gps.code === reviewCategory))
  const textQuery = reviewSearch.trim().toLowerCase()
  const matchedRecords = tab === 'gps'
    ? reviewByCategory.filter(row => !textQuery || [row.title, row.code, row.lgu, row.area, row.barangay].some(value => value.toLowerCase().includes(textQuery)))
    : tab === 'alerts' ? alerts : rows.filter(row => row.latitude !== null && row.longitude !== null)
  const records = matchedRecords.slice(0, visibleCount)

  useEffect(() => {
    setVisibleCount(60)
  }, [tab, reviewCategory, reviewSearch])

  useEffect(() => {
    if (tab === 'projects' && selectedId) selectedRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }, [selectedId, tab])

  return <div className="pm-gis-extended-side">
    <nav className="pm-gis-side-tabs" aria-label="GIS records">
      {([{key:'projects',label:'Displayed'}, {key:'gps',label:'GPS Review'}, {key:'alerts',label:'Alerts'}] as const).map(item =>
        <button
          type="button"
          key={item.key}
          className={tab === item.key ? 'active' : ''}
          aria-current={tab === item.key ? 'page' : undefined}
          onClick={() => setTab(item.key)}
        >{item.label}<span>{item.key === 'projects' ? rows.filter(x=>x.latitude !== null && x.longitude !== null).length : item.key === 'gps' ? review.length : alerts.length}</span></button>)}
    </nav>
    <div className="pm-gis-side-guide">
      {tab === 'gps'
        ? 'Review registry and field inspection GPS separately. This page does not change saved coordinates.'
        : tab === 'alerts'
          ? 'Monitoring concerns are evidence-based and do not change project risk levels.'
          : 'Select a project to locate it on the map.'}
    </div>
    {tab === 'gps' && <div className="pm-gis-review-controls">
      <div className="pm-gis-review-summary" aria-label="GPS review breakdown">
        <strong>{reviewCounts.invalid + reviewCounts.discrepancy}</strong> invalid / conflicting
        <span>·</span>
        <strong>{reviewCounts.registryMissing + reviewCounts.missing}</strong> missing registry / GPS
      </div>
      <div className="pm-gis-review-inputs">
        <label className="pm-gis-review-category-label">
          <span>Issue type</span>
          <select value={reviewCategory} onChange={e => setReviewCategory(e.target.value as typeof reviewCategory)}>
            <option value="all">All GPS issues ({review.length})</option>
            <option value="invalid">Invalid coordinates ({reviewCounts.invalid})</option>
            <option value="discrepancy">Conflicting positions ({reviewCounts.discrepancy})</option>
            <option value="registry-missing">Registry missing ({reviewCounts.registryMissing})</option>
            <option value="missing">No valid GPS ({reviewCounts.missing})</option>
          </select>
        </label>
        <label className="pm-gis-review-search-label">
          <span>Find project</span>
          <input type="search" value={reviewSearch} onChange={e => setReviewSearch(e.target.value)} placeholder="Title, code, LGU…" />
        </label>
      </div>
    </div>}
    <div className="pm-gis-side-scroll" role="list" aria-label={tab === 'projects' ? 'Mapped projects' : tab === 'gps' ? 'GPS issues' : 'Projects needing attention'}>
      {records.length === 0 && <div className="pm-gis-side-empty">No projects in this view.</div>}
      {records.map(row => <div key={row.id} ref={row.id === selectedId ? selectedRef : undefined} className={`pm-gis-side-row ${row.id === selectedId ? 'selected' : ''}`} role="listitem">
        <button className="pm-gis-side-project" type="button" onClick={() => { onSelect(row.id); if (tab === 'gps') setReviewExpanded(row.id === reviewExpanded ? '' : row.id) }}>
          <span className="pm-gis-side-project-area">{row.area} · FY {row.year}{row.program ? ` · ${row.program}` : ''}</span>
          <strong>{row.title}</strong>
          <small>{row.lgu}{row.barangay ? ` · ${row.barangay}` : ''}</small>
        </button>
        {tab === 'projects' && <div className="pm-gis-side-meta">
          <span>{row.status || 'Status unavailable'}</span>
          <span className="pm-gis-side-risk">{row.risk}</span>
          <span>{row.locationSource}</span>
        </div>}
        {tab === 'gps' && <>
          <div className="pm-gis-side-reason">{row.gps.label}</div>
          <p className="pm-gis-side-detail">{row.gps.detail}</p>
          {reviewExpanded === row.id && <dl className="pm-gis-gps-comparison">
            <div><dt>Registry GPS</dt><dd>{formatCoords(row.gps.projectCoords)}</dd></div>
            <div><dt>Inspection GPS</dt><dd>{formatCoords(row.gps.inspectionCoords)}</dd></div>
            <div><dt>Inspection date</dt><dd>{row.gps.inspectionAt?.slice(0, 10) || 'Not recorded'}</dd></div>
            <div><dt>Separation</dt><dd>{row.gps.discrepancyKm === null ? 'Not comparable' : row.gps.discrepancyKm.toFixed(2)+' km'}</dd></div>
          </dl>}
        </>}
        {tab === 'alerts' && <div className="pm-gis-alert-reasons">
          {row.alerts.map(alert => <p key={alert.key}><strong>{alert.label}:</strong> {alert.detail}</p>)}
        </div>}
        <div className="pm-gis-side-row-actions">
          {row.latitude !== null && row.longitude !== null && <button type="button" onClick={() => onSelect(row.id)}>Locate on map</button>}
          <Link to={`/projects/${encodeURIComponent(row.id)}`}>View details</Link>
          {tab === 'gps' && row.canUpdate && <Link to={`/projects/${encodeURIComponent(row.id)}/updates`}>Field update</Link>}
        </div>
      </div>)}
    </div>
    {matchedRecords.length > visibleCount && <button className="pm-gis-review-more" type="button" onClick={() => setVisibleCount(count => count + 60)}>
      Show more ({(matchedRecords.length - visibleCount).toLocaleString('en-PH')} remaining)
    </button>}
    <div className="pm-gis-side-footer">
      {gpsOnly ? 'GPS availability filter applied · ' : ''}
      {Math.min(matchedRecords.length, visibleCount).toLocaleString('en-PH')} of {matchedRecords.length.toLocaleString('en-PH')} records
    </div>
  </div>
}

export function GisPrintableReport({
  rows,
  displayed,
  gpsReview,
  alertCount,
  scope,
  source,
  layer,
}: {
  rows: GisDesktopRow[]
  displayed: number
  gpsReview: number
  alertCount: number
  scope: string
  source: string
  layer: GisDeskLayer
}) {
  return <div className="pm-gis-print-report">
    <header>
      <h1>PMS10 · GIS Monitoring Report</h1>
      <p>DILG Region X · PDMU · {new Date().toLocaleString('en-PH', {timeZone:'Asia/Manila'})} PHT</p>
      <p><strong>Scope:</strong> {scope}</p>
      <p><strong>Data source:</strong> {source} · <strong>Basemap:</strong> {layer}</p>
      <p><strong>Projects in scope:</strong> {rows.length} · <strong>Mapped:</strong> {displayed} · <strong>GPS review:</strong> {gpsReview} · <strong>Projects with monitoring alerts:</strong> {alertCount}</p>
      <p><strong>Risk legend:</strong> <span style={{color:'#16a34a'}}>●</span> No Risk · <span style={{color:'#facc15'}}>●</span> Low · <span style={{color:'#f97316'}}>●</span> Moderate · <span style={{color:'#dc2626'}}>●</span> High</p>
    </header>
    <p className="pm-gis-print-map-heading">Geographic overview (current visible map)</p>
    <p className="pm-gis-print-map-note">The map below uses the current GIS viewport and visible basemap tiles. Map imagery is subject to the provider's attribution and print availability.</p>
    <div className="pm-gis-print-list">
      <h2>Project monitoring register (first {Math.min(rows.length, 60)} of {rows.length})</h2>
      <table>
        <thead><tr><th>Project</th><th>Area</th><th>Status / Risk</th><th>GPS / Concerns</th></tr></thead>
        <tbody>{rows.slice(0,60).map(row=><tr key={row.id}>
          <td>{row.title}<br/>{row.code}</td>
          <td>{row.area}<br/>{row.lgu}</td>
          <td>{row.status}<br/>{row.risk}</td>
          <td>{row.gps.label}{row.alerts.length ? ' · '+row.alerts.map(a=>a.label).join(', ') : ''}</td>
        </tr>)}</tbody>
      </table>
      {rows.length > 60 && <p>For a focused report, narrow the GIS filters and print again. Only the first 60 records are included in a printout.</p>}
    </div>
  </div>
}
