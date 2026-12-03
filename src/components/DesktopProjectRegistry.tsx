import { useEffect, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import { readPageView, writePageView } from '../lib/pageViewMemory'
import {
  getRegistryPage,
  normalizeRegistryPageSize,
  normalizeRegistrySort,
  REGISTRY_PAGE_SIZES,
  REGISTRY_SORT_OPTIONS,
  sortRegistryRows,
} from '../utils/projectRegistryDesktop'
import type { RegistrySortable, RegistrySort, RegistryPageSize, RegistryView } from '../utils/projectRegistryDesktop'
import '../styles/projectRegistryWorkspace.css'
import AnimatedFilterBody from './AnimatedFilterBody'

export type DesktopRegistryRow = RegistrySortable & {
  funding: string
  code: string
  location: string
  status: string
  statusTone: string
  risk: string
  riskTone: string
  riskLabel?: string | null
  riskDetail?: string | null
  variance: string | null
  varianceTone: string
  canUpdate: boolean
}

type FilterChip = { key: string; label: string; onRemove: () => void }

type Props = {
  rows: DesktopRegistryRow[]
  total: number
  search: string
  onSearch: (value: string) => void
  filtersOpen: boolean
  onToggleFilters: () => void
  onClearFilters: () => void
  filterChips: FilterChip[]
  filterSignature: string
  filterFields: ReactNode
  loading: boolean
  refreshing: boolean
  errorMessage?: string | null
  onRefresh: () => void
  onImport?: () => void
  onAdd?: () => void
  onView: (id: string) => void
  onUpdate: (id: string) => void
}

type IconName = 'chevron' | 'search' | 'filter' | 'list' | 'table' | 'eye' | 'update' | 'refresh' | 'add' | 'import' | 'close' | 'previous' | 'next'

function RegistryIcon({ name }: { name: IconName }) {
  const paths: Record<IconName, ReactNode> = {
    chevron: <path d="m6 9 6 6 6-6"/>,
    search: <><circle cx="10.5" cy="10.5" r="6.25"/><path d="m15 15 4.5 4.5"/></>,
    filter: <><path d="M4 6h16M7 12h10M10 18h4"/></>,
    list: <><path d="M9 5h11M9 12h11M9 19h11"/><circle cx="4" cy="5" r=".8"/><circle cx="4" cy="12" r=".8"/><circle cx="4" cy="19" r=".8"/></>,
    table: <><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9h18M3 14h18M10 9v11M16 9v11"/></>,
    eye: <><path d="M2.5 12s3.5-6 9.5-6 9.5 6 9.5 6-3.5 6-9.5 6-9.5-6-9.5-6Z"/><circle cx="12" cy="12" r="2.4"/></>,
    update: <><path d="m15 5 4 4M5 19l1-5L16 4l4 4-10 10-5 1ZM14 19h6"/></>,
    refresh: <><path d="M20 10a8 8 0 0 0-14-4L3.5 9M3.5 4.5V9H8M4 14a8 8 0 0 0 14 4l2.5-3M16 15h4.5v4.5"/></>,
    add: <path d="M12 5v14M5 12h14"/>,
    import: <><path d="M12 3v12m-4-4 4 4 4-4M4 15v5h16v-5"/></>,
    close: <path d="m6 6 12 12M18 6 6 18"/>,
    previous: <path d="m15 5-7 7 7 7"/>,
    next: <path d="m9 5 7 7-7 7"/>,
  }
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">{paths[name]}</svg>
}

function ProjectStatus({ row }: { row: DesktopRegistryRow }) {
  return (
    <div className="registry-status-stack">
      <span className={`registry-status-text tone-${row.statusTone}`}><i aria-hidden="true"/>{row.status}</span>
      {row.riskTone !== 'none'
        ? <span className={`registry-risk-text tone-${row.riskTone}`}>{row.risk} risk</span>
        : row.riskLabel && <span className={`registry-risk-text ${row.riskLabel === 'Risk not recorded' ? '' : 'tone-current-good'}`} title="Latest SubayBAYAN reporting entry">{row.riskLabel}</span>}
      {row.riskDetail && <span className="registry-risk-detail" title={row.riskDetail}>{row.riskDetail}</span>}
    </div>
  )
}

function ProjectProgress({ row }: { row: DesktopRegistryRow }) {
  return (
    <div className="registry-progress">
      <div className="registry-progress-line">
        {row.physical === null
          ? <span className="registry-progress-unrecorded">Not recorded</span>
          : <>
              <progress max={100} value={row.physical} aria-label="Physical accomplishment"/>
              <span className="registry-progress-value">{Math.round(row.physical)}%</span>
            </>}
      </div>
      {row.physical !== null && (row.variance !== null
        ? <span className={`registry-variance tone-${row.varianceTone}`} title="Physical accomplishment minus target physical accomplishment">Variance {row.variance}</span>
        : <span className="registry-variance">Target not recorded</span>)}
    </div>
  )
}

function RowActions({ row, onView, onUpdate }: { row: DesktopRegistryRow; onView: Props['onView']; onUpdate: Props['onUpdate'] }) {
  return (
    <div className="registry-row-actions">
      <button className="registry-icon-action view" type="button" aria-label={`View ${row.title}`} title="View project" onClick={() => onView(row.id)}><RegistryIcon name="eye"/><span>View</span></button>
      {row.canUpdate && <button className="registry-icon-action update" type="button" aria-label={`Update ${row.title}`} title="Update project" onClick={() => onUpdate(row.id)}><RegistryIcon name="update"/><span>Update</span></button>}
    </div>
  )
}

function ProjectTitle({ row, onView }: { row: DesktopRegistryRow; onView: Props['onView'] }) {
  return <button className="registry-title-button" type="button" onClick={() => onView(row.id)} title={row.title}>{row.title}</button>
}

export default function DesktopProjectRegistry({
  rows, total, search, onSearch, filtersOpen, onToggleFilters, onClearFilters, filterChips, filterSignature, filterFields,
  loading, refreshing, errorMessage, onRefresh, onImport, onAdd, onView, onUpdate,
}: Props) {
  const [initialPreference] = useState(() => readPageView('projects-desktop', { view: 'list', sort: 'default', pageSize: 50, pageKey: '', pageIndex: 0 }))
  const [view, setView] = useState<RegistryView>(initialPreference?.view === 'table' ? 'table' : 'list')
  const [sort, setSort] = useState<RegistrySort>(normalizeRegistrySort(initialPreference?.sort))
  const [pageSize, setPageSize] = useState<RegistryPageSize>(normalizeRegistryPageSize(initialPreference?.pageSize))
  const [pageRequest, setPageRequest] = useState<{ key: string; index: number }>(() => ({
    key: typeof initialPreference?.pageKey === 'string' ? initialPreference.pageKey : '',
    index: Number.isInteger(initialPreference?.pageIndex) ? initialPreference.pageIndex : 0,
  }))
  const hasActiveFilters = filterChips.length > 0 || Boolean(search.trim())
  const sortedRows = useMemo(() => sortRegistryRows(rows, sort), [rows, sort])
  const pageKey = JSON.stringify([filterSignature, sort, pageSize])
  const page = getRegistryPage(sortedRows, pageRequest.key === pageKey ? pageRequest.index : 0, pageSize)

  useEffect(() => {
    // Preserve the effective page when returning from Project Details.
    // Do not replace a remembered page while the project cache is loading.
    if (!loading) writePageView('projects-desktop', { view, sort, pageSize, pageKey, pageIndex: page.index })
  }, [view, sort, pageSize, pageKey, page.index, loading])

  function navigatePage(index: number) {
    setPageRequest({ key: pageKey, index })
    window.scrollTo({ top: 0, behavior: 'auto' })
  }

  const pagination = (position: string) => (
    <div className="registry-pagination" aria-label={`${position} project pagination`}>
      <span className="registry-page-count">Page {page.index + 1} of {page.pageCount}</span>
      <button type="button" className="registry-page-arrow" aria-label="Previous page" disabled={page.index === 0} onClick={() => navigatePage(page.index - 1)}><RegistryIcon name="previous"/></button>
      <button type="button" className="registry-page-arrow" aria-label="Next page" disabled={page.index >= page.pageCount - 1} onClick={() => navigatePage(page.index + 1)}><RegistryIcon name="next"/></button>
    </div>
  )

  return (
    <div className="registry-desktop-workspace">
      <section className="registry-toolbar" aria-label="Project Registry controls">
        <div className="registry-toolbar-searchline">
          <label className="registry-search-box">
            <RegistryIcon name="search"/>
            <input type="search" aria-label="Search projects" placeholder="Search project name, code, LGU or program…" value={search} onChange={event => onSearch(event.target.value)}/>
          </label>
          <button type="button" className={`registry-tool-button registry-filter-toggle ${filtersOpen ? 'is-active' : ''}`} aria-expanded={filtersOpen} aria-controls="registry-desktop-filter-fields" onClick={onToggleFilters}><RegistryIcon name="filter"/> Filters {filterChips.length > 0 && <span className="registry-filter-number">{filterChips.length}</span>}<span className="registry-filter-chevron" aria-hidden="true"><RegistryIcon name="chevron"/></span></button>
          <label className="registry-sort"><span>Sort</span><select aria-label="Sort projects" value={sort} onChange={event => setSort(normalizeRegistrySort(event.target.value))}>{REGISTRY_SORT_OPTIONS.map(([value, label]) => <option value={value} key={value}>{label}</option>)}</select></label>
          <div className="registry-view-switch" role="group" aria-label="Registry view">
            <button type="button" aria-pressed={view === 'list'} onClick={() => setView('list')} title="List view"><RegistryIcon name="list"/><span>List</span></button>
            <button type="button" aria-pressed={view === 'table'} onClick={() => setView('table')} title="Table view"><RegistryIcon name="table"/><span>Table</span></button>
          </div>
        </div>
        <div className="registry-toolbar-detail">
          <div className="registry-filter-chips" aria-label="Active project filters">
            <span className="registry-filter-summary">
              <strong>{rows.length.toLocaleString()}</strong> {rows.length === total ? 'projects' : `of ${total.toLocaleString()} projects`}
              {!hasActiveFilters && <span className="registry-summary-suffix"> · No filters applied</span>}
            </span>
            {filterChips.length > 0 && <span className="registry-chip-separator" aria-hidden="true"/>}
            {filterChips.map(chip => <button type="button" className="registry-filter-chip" key={chip.key} onClick={chip.onRemove} aria-label={`Remove filter ${chip.label}`}>{chip.label}<RegistryIcon name="close"/></button>)}
            {hasActiveFilters && !filtersOpen && <button type="button" className="registry-clear-filters" onClick={onClearFilters}>Clear all</button>}
          </div>
          <div className="registry-toolbar-actions">
            <button type="button" className="registry-tool-button" title="Refresh projects" onClick={onRefresh} disabled={refreshing}><RegistryIcon name="refresh"/><span>{refreshing ? 'Refreshing…' : 'Refresh'}</span></button>
            {onImport && <button type="button" className="registry-tool-button" onClick={onImport}><RegistryIcon name="import"/><span>Import</span></button>}
            {onAdd && <button type="button" className="registry-tool-button registry-primary" onClick={onAdd}><RegistryIcon name="add"/><span>Add project</span></button>}
          </div>
        </div>
        <AnimatedFilterBody id="registry-desktop-filter-fields" className="registry-filter-fields" open={filtersOpen} variant="registry">
          <div className="registry-filter-panel-heading">
            <div className="registry-filter-panel-title"><RegistryIcon name="filter"/><h3>Refine projects</h3><span>Filters apply instantly</span></div>
            <button type="button" className="registry-filter-reset" onClick={onClearFilters} disabled={!hasActiveFilters}><RegistryIcon name="refresh"/> Clear all</button>
          </div>
          {filterFields}
        </AnimatedFilterBody>
      </section>

      {errorMessage && total === 0 && !loading && <div className="registry-error" role="alert"><strong>Projects unavailable</strong><p>{errorMessage}</p><button type="button" className="registry-tool-button" onClick={onRefresh}>Retry</button></div>}
      {refreshing && total > 0 && <span className="registry-refresh-note" role="status">Updating projects…</span>}
      <section className="registry-records" aria-label="Project records">
        <div className="registry-records-heading">
          <div><h2>Projects</h2><p aria-live="polite">{rows.length ? `${page.start.toLocaleString()}–${page.end.toLocaleString()} of ${rows.length.toLocaleString()}` : '0'} {rows.length === total ? 'projects' : `matching projects · ${total.toLocaleString()} total`}</p></div>
          <div className="registry-page-controls">
            <label className="registry-page-size"><span>Per page</span><select aria-label="Projects per page" value={pageSize} onChange={event => setPageSize(normalizeRegistryPageSize(Number(event.target.value)))}>{REGISTRY_PAGE_SIZES.map(size => <option value={size} key={size}>{size}</option>)}</select></label>
            {pagination('Top')}
          </div>
        </div>
        {!rows.length ? (
          <div className="registry-empty"><h3>{loading ? 'Preparing projects…' : 'No projects found'}</h3><p>{loading ? 'Cached project records will appear when available.' : 'Try a different search or remove one or more filters.'}</p>{!loading && (filterChips.length > 0 || search) && <button className="registry-tool-button" onClick={onClearFilters} type="button">Clear filters</button>}</div>
        ) : view === 'table' ? (
          <div className="registry-table-scroll" tabIndex={0} role="region" aria-label="Project registry table, scroll horizontally for all columns">
            <table className="registry-table">
              <thead><tr><th scope="col">Project</th><th scope="col">Location</th><th scope="col">Program / FY</th><th scope="col">Status</th><th scope="col">Physical accomplishment</th><th scope="col">Actions</th></tr></thead>
              <tbody>
                {page.rows.map(row => <tr key={row.id}>
                  <td><ProjectTitle row={row} onView={onView}/>{row.code && <span className="registry-code" title={row.code}>{row.code}</span>}</td>
                  <td><span className="registry-table-location" title={row.location}>{row.location}</span></td>
                  <td><span className="registry-program" title={row.funding}>{row.funding}</span></td>
                  <td><ProjectStatus row={row}/></td><td><ProjectProgress row={row}/></td><td><RowActions row={row} onView={onView} onUpdate={onUpdate}/></td>
                </tr>)}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="registry-list" role="list">
            <div className="registry-list-heading" aria-hidden="true"><span>Project</span><span>Status / Risk</span><span>Physical accomplishment</span><span>Actions</span></div>
            {page.rows.map(row => (
              <article key={row.id} className={`registry-list-row risk-${row.riskTone}`} role="listitem">
                <div className="registry-project-info">
                  <span className="registry-program" title={row.funding}>{row.funding}</span>
                  <ProjectTitle row={row} onView={onView}/>
                  <span className="registry-project-location" title={row.location}>{row.location}</span>
                </div>
                <ProjectStatus row={row}/>
                <ProjectProgress row={row}/>
                <RowActions row={row} onView={onView} onUpdate={onUpdate}/>
              </article>
            ))}
          </div>
        )}
        {rows.length > 0 && <footer className="registry-records-footer">{pagination('Bottom')}</footer>}
      </section>
    </div>
  )
}
