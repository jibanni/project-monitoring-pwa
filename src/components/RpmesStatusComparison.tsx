import { useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import type { FormEvent } from 'react'
import RpmesLinkManager from './RpmesLinkManager'
import { useAuth } from '../context/AuthContext'
import type { RpmesSheetData, RpmesViewSession } from '../lib/rpmesViewSession'
import { getCanonicalProjectLgu } from '../data/region10Directory'
import { canViewReportingProject, reportingScope, type ReportingScope } from '../utils/reportingAor'
import { supabase } from '../lib/supabase'
import { getPmsProjectStatus } from '../utils/projectStatus'
import {
  DEFAULT_RPMES_PROGRAM, readRpmesSourceLinks, resolveRpmesSheet,
  rpmesProvince, rpmesSourceKey, rpmesSpreadsheetId, RPMES_PROVINCES,
  rpmesOfficialCohort, rpmesYearOptions, SUMMARY_COLUMNS, summarizeByLgu, text,
  type RpmesCohort, type RpmesProvince, type RpmesSourceKey, type RpmesSourceLinks, type StatusEntry,
} from '../utils/rpmesStatusComparison'
import '../styles/rpmesStatusComparison.css'

type Project = Record<string, unknown>
type Props = { officialProjects: Project[]; projectSource: 'memory' | 'device' | 'network' | 'empty'; refreshProjects: () => Promise<void>; viewSession: RpmesViewSession }

const fundingOptions = ['SBDP', 'SBDP-UA'] as const

const toolbarIconPaths = {
  compare: 'M4 19h16M7 15v-4m5 4V5m5 10V8',
  refresh: 'M20 11a8 8 0 0 0-14-5L3 9m0 0V4m0 5h5m-4 4a8 8 0 0 0 14 5l3-3m0 0v5m0-5h-5',
  import: 'M12 16V4m-4 4 4-4 4 4M5 15v4a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-4',
  links: 'M10 13a4 4 0 0 0 6 0l3-3a4 4 0 1 0-6-6l-2 2m3 5a4 4 0 0 0-6 0l-3 3a4 4 0 1 0 6 6l2-2',
  export: 'M12 4v12m-4-4 4 4 4-4M5 16v3a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-3',
} as const

function RpmesToolbarIcon({ name }: { name: keyof typeof toolbarIconPaths }) {
  return <svg aria-hidden="true" focusable="false" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d={toolbarIconPaths[name]} /></svg>
}

const dateLabel = (date: Date) => new Intl.DateTimeFormat('en-PH', {
  dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Manila',
}).format(date)
const percent = new Intl.NumberFormat('en-PH', { style: 'percent', maximumFractionDigits: 2 })
const sourceNames = { subay: 'PMS SubayBAYAN', rpmes: 'RPMES' } as const
const sources = ['subay', 'rpmes'] as const
const statusSummaryRows = [
  { key: 'notStarted', label: 'Not yet started' },
  { key: 'ongoing', label: 'Ongoing implementation' },
  { key: 'completed', label: 'Completed' },
] as const
const metricLabels = {
  projects: 'Projects', barangays: 'Barangays', notStarted: 'Not yet started',
  ongoing: 'Ongoing', completed: 'Completed', completion: 'Completion rate',
} as const

function displayMetric(key: keyof typeof metricLabels, value: number | null) {
  if (value === null) return '—'
  return key === 'completion' ? percent.format(value) : String(value)
}

function readLinks(storageKey: string, legacyKey: string) {
  const saved = (key: string) => {
    try { return JSON.parse(localStorage.getItem(key) || '{}') as unknown } catch { return {} }
  }
  return readRpmesSourceLinks(saved(storageKey), saved(legacyKey))
}

type SourceMetadata = { key: RpmesSourceKey; version: string; inherited: boolean }
type SharedCatalog = { scope: ReportingScope; sources: SourceMetadata[] }
async function sharedRequest<T>(body: object): Promise<T> {
  const { data, error } = await supabase.functions.invoke('rpmes-shared', { body })
  if (error || !data || data.error) throw new Error(data?.error || error?.message || 'Shared RPMES service unavailable.')
  return data as T
}
async function loadRpmes(province: RpmesProvince, cohort: RpmesCohort): Promise<RpmesSheetData> {
  const data = await sharedRequest<{ rows: StatusEntry[]; checkedAt: string; sourceVersion: string }>({ action: 'read', area: province, cohort })
  // spreadsheetId is an opaque server version in this scoped session, not a raw workbook ID.
  return { rows: data.rows, checkedAt: new Date(data.checkedAt), spreadsheetId: data.sourceVersion }
}

async function readSharedAdminLinks() {
  const { data, error } = await supabase.from('pms10_rpmes_links').select('source_key,spreadsheet_id')
  if (error) throw new Error(error.message)
  return readRpmesSourceLinks(Object.fromEntries((data || []).map(row => [row.source_key, row.spreadsheet_id])), {})
}

export default function RpmesStatusComparison({ officialProjects, projectSource, refreshProjects, viewSession }: Props) {
  const auth = useAuth()
  const storageKey = `pms10:rpmes-links:v2:${auth.user?.id}`
  const legacyKey = `pms10:rpmes-links:v1:${auth.user?.id}`
  const view = useSyncExternalStore(viewSession.subscribe, viewSession.getSnapshot)
  const { reportingYear, isUa, selected: storedSelection, sheets, errors, loading, differencesOnly } = view
  const links = view.links ?? {}
  const localScope = useMemo(() => reportingScope(auth), [auth])
  const [catalog, setCatalog] = useState<SharedCatalog | null>(null)
  const [catalogLoading, setCatalogLoading] = useState(true)
  const [catalogError, setCatalogError] = useState('')
  const [migrationError, setMigrationError] = useState('')
  const allowed = RPMES_PROVINCES.filter(province => localScope.areas.includes(province) && (!catalog || catalog.scope.areas.includes(province)))
  const selected = allowed.includes(storedSelection as RpmesProvince) ? storedSelection : allowed.length === 1 ? allowed[0] : ''
  const requested = selected ? [selected] : allowed

  async function refreshCatalog() {
    const data = await sharedRequest<SharedCatalog>({ action: 'catalog' })
    setCatalog(data)
    setCatalogError('')
    return data
  }

  async function initializeLinks() {
    setCatalogLoading(true)
    setCatalogError('')
    setMigrationError('')
    try {
      if (auth.isAdmin) {
        try {
          const saved = await readSharedAdminLinks()
          const local = readLinks(storageKey, legacyKey)
          // Import older browser-only admin settings once, preserving central
          // records (including explicit nulls) and never replacing newer choices.
          const missing = Object.entries(local).filter(([key]) => /^20\d{2}(?:-UA)?:/.test(key) && !Object.hasOwn(saved, key))
          if (missing.length) {
            const { error } = await supabase.from('pms10_rpmes_links').upsert(
              missing.map(([source_key, spreadsheet_id]) => ({ source_key, spreadsheet_id })), { onConflict: 'source_key', ignoreDuplicates: true })
            if (error) throw new Error(error.message)
          }
          viewSession.update({ links: missing.length ? await readSharedAdminLinks() : saved })
        } catch (error) {
          setMigrationError('Could not synchronize saved admin links. Check Admin Security, then retry. Your browser links have not been erased.')
          // The shared comparison is still usable with the links already published.
          try { viewSession.update({ links: await readSharedAdminLinks() }) } catch { /* stay empty */ }
        }
      }
      await refreshCatalog()
    } catch {
      setCatalog(null)
      setCatalogError('Unable to load administrator-managed RPMES links. Try again when online.')
    } finally { setCatalogLoading(false) }
  }

  useEffect(() => {
    void initializeLinks()
    // Scoped sessions are keyed by account; re-entering refreshes shared links.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [auth.user?.id, auth.isAdmin])
  const [importOpen, setImportOpen] = useState(false)
  const [managerOpen, setManagerOpen] = useState(false)
  const [importProvince, setImportProvince] = useState<RpmesProvince | ''>('')
  const [importUrl, setImportUrl] = useState('')
  const [importError, setImportError] = useState('')
  const [notice, setNotice] = useState('')
  const [exportError, setExportError] = useState(false)
  const usingCachedProjects = projectSource !== 'network'

  const program = DEFAULT_RPMES_PROGRAM
  const cohort = reportingYear ? `${reportingYear}${isUa ? '-UA' : ''}` as RpmesCohort : null
  const yearOptions = useMemo(() => rpmesYearOptions(officialProjects, DEFAULT_RPMES_PROGRAM)
    .filter((value) => !value.endsWith('-UA')), [officialProjects])
  const comparisonLabel = `${isUa ? 'SBDP-UA' : 'SBDP'} ${reportingYear}`.trim()

  const official = useMemo(() => officialProjects.flatMap((project): StatusEntry[] => {
    const province = rpmesProvince(project.province, project.municipality)
    if (!cohort || !province || !canViewReportingProject(project, auth) || rpmesOfficialCohort(project, program) !== cohort) return []
    return [{ province, municipality: text(project.municipality), barangay: text(project.barangay), status: getPmsProjectStatus(project) }]
  }), [officialProjects, cohort, program, auth])
  const metadataByKey = new Map((catalog?.sources || []).map(source => [source.key, source]))
  const sourceFor = (province: RpmesProvince) => cohort ? metadataByKey.get(rpmesSourceKey(cohort, province, program)) : undefined
  const configured = requested.flatMap(province => {
    const source = sourceFor(province)
    return source ? [{ province, ...source }] : []
  })
  const missing = cohort && catalog ? requested.filter(province => !sourceFor(province)) : []
  const failed = configured.filter(({ key }) => errors.includes(key))
  const ready = projectSource === 'empty' ? [] : configured.filter(({ key, version }) => sheets[key]?.spreadsheetId === version && !errors.includes(key))
  const readyProvinces = new Set(ready.map(({ province }) => province))
  const rpmes = ready.flatMap(({ key }) => sheets[key]!.rows.filter(entry => canViewReportingProject(entry, auth)))
  const compared = summarizeByLgu(official.filter((entry) => readyProvinces.has(entry.province)), rpmes, getCanonicalProjectLgu)
  const differing = compared.filter((row) => SUMMARY_COLUMNS.some(({ key }) =>
    displayMetric(key, row.subay[key]) !== displayMetric(key, row.rpmes[key])))
  const visible = differencesOnly ? differing : compared
  const subayProjectCount = compared.reduce((total, row) => total + row.subay.projects, 0)
  const rpmesProjectCount = compared.reduce((total, row) => total + row.rpmes.projects, 0)
  const byProvince = new Map<RpmesProvince, typeof compared>()
  for (const row of visible) {
    const group = byProvince.get(row.province)
    if (group) group.push(row)
    else byProvince.set(row.province, [row])
  }
  const areaCount = new Set(compared.map((row) => row.province)).size

  function resetComparisonSelection() {
    setNotice('')
    setImportError('')
    setImportUrl('')
    setExportError(false)
  }

  async function saveManagedLinks(next: RpmesSourceLinks, changed: RpmesSourceKey[]) {
    if (!auth.isAdmin || !changed.length) return false
    const { error } = await supabase.from('pms10_rpmes_links').upsert(changed.map(source_key => ({
      source_key, spreadsheet_id: next[source_key] ?? null, updated_at: new Date().toISOString(),
    })), { onConflict: 'source_key' })
    if (error) {
      setNotice('Could not save shared links. Check Admin Security and your connection.')
      return false
    }
    viewSession.update(previous => {
      const retained = { ...previous.sheets }
      changed.forEach(key => delete retained[key])
      return { links: next, sheets: retained, errors: previous.errors.filter(key => !changed.includes(key)) }
    })
    setNotice('')
    setExportError(false)
    try { await refreshCatalog() } catch { setCatalog(null); setCatalogError('Links saved. Retry to load the updated shared catalog.') }
    return true
  }

  async function runComparison() {
    if (viewSession.getSnapshot().loading || !cohort || !requested.length) return
    viewSession.update({ loading: true })
    setNotice('')
    setExportError(false)
    try {
      // Re-read the shared catalog so changes from the administrator apply
      // without signing out or manually uploading a workbook.
      const currentCatalog = await refreshCatalog()
      const currentByKey = new Map(currentCatalog.sources.map(source => [source.key, source]))
      const current = requested.flatMap(province => {
        const source = currentByKey.get(rpmesSourceKey(cohort, province, program))
        return source && currentCatalog.scope.areas.includes(province) ? [{ province, ...source }] : []
      })
      if (!current.length) {
        setNotice('No shared workbook is linked for this selection.')
        return
      }
      const [results] = await Promise.all([
        Promise.allSettled(current.map(({ province }) => loadRpmes(province, cohort))),
        refreshProjects().catch(() => undefined),
      ])
      const failedKeys: RpmesSourceKey[] = []
      const next: Partial<Record<RpmesSourceKey, RpmesSheetData>> = {}
      results.forEach((result, index) => {
        if (result.status === 'fulfilled') next[current[index].key] = result.value
        else failedKeys.push(current[index].key)
      })
      viewSession.update(previous => ({
        sheets: { ...previous.sheets, ...next },
        errors: [...previous.errors.filter(key => !current.some(source => source.key === key)), ...failedKeys],
      }))
    } catch {
      setCatalog(null)
      setCatalogError('Unable to refresh shared RPMES links. Please retry.')
    } finally { viewSession.update({ loading: false }) }
  }

  async function importLink(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!auth.isAdmin || viewSession.getSnapshot().loading || !cohort || !importProvince) return
    const province = importProvince
    const spreadsheetId = rpmesSpreadsheetId(importUrl)
    setImportError('')
    setNotice('')
    if (!spreadsheetId) { setImportError('Paste a valid Google Sheets spreadsheet link.'); return }
    viewSession.update({ loading: true })
    try {
      const key = rpmesSourceKey(cohort, province, program)
      if (!await saveManagedLinks({ ...links, [key]: spreadsheetId }, [key])) {
        setImportError('Could not save the shared link. Check Admin Security and try again.')
        return
      }
      viewSession.update({ selected: province })
      setImportOpen(false)
      setImportUrl('')
      setNotice(`Shared RPMES link saved for ${province} · ${comparisonLabel}. Authorized accounts can now compare it.`)
    } finally { viewSession.update({ loading: false }) }
  }

  async function exportComparison() {
    if (!cohort || !compared.length) return
    setExportError(false)
    try {
      const xlsx = await import('xlsx')
      const workbook = xlsx.utils.book_new()
      const summary = xlsx.utils.aoa_to_sheet([
        ['Province / HUC', 'LGU', ...SUMMARY_COLUMNS.flatMap(({ label }) => sources.map((source) => `${label} — ${sourceNames[source]}`))],
        ...compared.map((row) => [row.province, row.lgu, ...SUMMARY_COLUMNS.flatMap(({ key }) => sources.map((source) => row[source][key]))]),
      ])
      summary['!cols'] = [24, 23, ...SUMMARY_COLUMNS.flatMap(() => [26, 24])].map((wch) => ({ wch }))
      if (summary['!ref']) summary['!autofilter'] = { ref: summary['!ref'] }
      for (let i = 1; i <= compared.length; i += 1) {
        for (const c of [12, 13]) {
          const cell = summary[xlsx.utils.encode_cell({ r: i, c })]
          if (cell) cell.z = '0.00%'
        }
      }
      const notes = xlsx.utils.aoa_to_sheet([
        [`${comparisonLabel} — PMS SubayBAYAN vs RPMES`],
        ['Exported (PHT)', dateLabel(new Date())],
        ['PMS SubayBAYAN', usingCachedProjects ? 'Cached official PMS10 records' : 'Official records from imported SubayBAYAN data'],
        ['Completion', 'Completed / total projects per LGU and source. Blank if a source has no projects.'],
        ['Status grouping', 'Preparation and procurement count as Not Yet Started. Other or blank statuses stay in total projects.'],
        ['Barangays', 'Distinct nonblank barangays per LGU and source.'],
        [],
        ['Province / HUC', 'RPMES sheet read (PHT)', 'Google Sheets source'],
        ...ready.map(({ province, key }) => [province, dateLabel(sheets[key]!.checkedAt),
          auth.isAdmin && cohort && resolveRpmesSheet(links, cohort, province) ? `https://docs.google.com/spreadsheets/d/${resolveRpmesSheet(links, cohort, province)}/edit` : 'Administrator-managed RPMES workbook']),
        ...requested.filter((province) => !readyProvinces.has(province)).map((province) => [province, sourceFor(province) ? 'Not loaded; not included' : 'No RPMES link; not included']),
      ])
      notes['!cols'] = [25, 100, 95].map((wch) => ({ wch }))
      xlsx.utils.book_append_sheet(workbook, summary, 'LGU Summary')
      xlsx.utils.book_append_sheet(workbook, notes, 'Sources')
      xlsx.writeFile(workbook, `PMS10_${program.replace(/[^a-z0-9-]+/gi, '_')}_${cohort}_RPMES_vs_SubayBAYAN.xlsx`)
    } catch {
      setExportError(true)
    }
  }

  return <section className="rpmes-comparison" aria-labelledby="pms10-rpmes-title">
    <header className="rpmes-page-heading">
      <div>
        <h1 id="pms10-rpmes-title">RPMES Comparison</h1>
        <p>SubayBAYAN Official vs. RPMES Form 2 · On-site updates excluded</p>
      </div>
      {cohort && <span className="rpmes-cohort-badge">{comparisonLabel}</span>}
    </header>
    <div className="rpmes-workspace">
      <div className="rpmes-comparison-controls rpmes-toolbar">
        <div className="rpmes-toolbar-filters" role="group" aria-label="Comparison filters">
          <label>Program <select className="rpmes-program-select" data-preserve-case aria-label="Program" value={isUa ? 'SBDP-UA' : 'SBDP'} disabled={loading}
            onChange={(event) => {
              viewSession.update({ isUa: event.target.value === 'SBDP-UA', differencesOnly: false })
              resetComparisonSelection()
            }}>
            {fundingOptions.map((value) => <option value={value} key={value}>{value}</option>)}
          </select></label>
          <label>Reporting year <select aria-label="Reporting year" value={reportingYear} disabled={loading}
            onChange={(event) => {
              viewSession.update({ reportingYear: event.target.value, differencesOnly: false })
              if (!event.target.value) setImportOpen(false)
              resetComparisonSelection()
            }}>
            <option value="">Select year</option>
            {yearOptions.map((value) => <option value={value} key={value}>FY {value}</option>)}
          </select></label>
          <label>Province / HUC <select aria-label="Province / HUC" value={selected} disabled={loading}
            onChange={(event) => {
              const province = event.target.value as RpmesProvince | ''
              viewSession.update({ selected: province })
              setImportProvince(province)
              setImportUrl('')
              setImportError('')
              setNotice('')
            }}>
            <option value="" disabled={allowed.length === 1}>{localScope.regional ? "All 5 provinces + 2 HUCs" : allowed.length ? "All assigned areas" : "No assigned AOR"}</option>
            {allowed.map((province) => <option key={province}>{province}</option>)}
          </select></label>
        </div>
        <button type="button" className="rpmes-primary rpmes-toolbar-button rpmes-compare-button"
          aria-label={ready.length ? 'Refresh comparison' : 'Compare statuses'}
          title={ready.length ? 'Refresh comparison' : 'Compare statuses'}
          onClick={() => void runComparison()} disabled={loading || catalogLoading || !cohort || !requested.length}>
          <RpmesToolbarIcon name={ready.length ? 'refresh' : 'compare'} />
          {ready.length ? 'Refresh' : 'Compare'}
        </button>
        <div className="rpmes-actions rpmes-workbook-actions" role="group" aria-label="Workbook tools">
          {auth.isAdmin && <button className="rpmes-secondary rpmes-toolbar-button" type="button" aria-label="Import RPMES Link" title="Import RPMES Link" aria-controls="rpmes-import-link" aria-expanded={importOpen} disabled={loading || catalogLoading || !cohort}
            onClick={() => {
              if (!importOpen) {
                setManagerOpen(false)
                setImportProvince(selected)
                setImportUrl('')
                setImportError('')
              }
              setImportOpen(!importOpen)
            }}><RpmesToolbarIcon name="import" /><span className="rpmes-action-label">Import</span></button>}
          {auth.isAdmin && <button className="rpmes-secondary rpmes-toolbar-button" type="button" aria-label="Manage RPMES Links" title="Manage RPMES Links" aria-controls="rpmes-link-manager" aria-expanded={managerOpen} disabled={loading || catalogLoading}
            onClick={() => {
              if (!managerOpen) setImportOpen(false)
              setManagerOpen(!managerOpen)
            }}><RpmesToolbarIcon name="links" /><span className="rpmes-action-label">Links</span></button>}
          <button className="rpmes-toolbar-button rpmes-excel-button" type="button" aria-label="Export Excel" title="Export Excel" disabled={loading || !compared.length}
            onClick={() => void exportComparison()}><RpmesToolbarIcon name="export" /><span className="rpmes-action-label">Excel</span></button>
        </div>
      </div>
      {!localScope.regional && <p className="rpmes-link-status">Assigned AOR: {localScope.label}{localScope.lguScoped && localScope.lgus.length > 1 ? ` · ${localScope.lgus.length} LGUs` : ''}. Only authorized rows are returned.</p>}
      {catalogLoading && <p role="status">Loading shared RPMES links…</p>}
      {(catalogError || migrationError) && <p role="alert">{catalogError || migrationError} <button type="button" disabled={catalogLoading || loading} onClick={() => void initializeLinks()}>Retry</button></p>}
      {cohort && catalog && <div className="rpmes-link-status">
        <strong>{configured.length} of {requested.length} reporting {requested.length === 1 ? 'area' : 'areas'} linked</strong>
        {missing.length > 0 && <span>No link yet for {missing.join(', ')}. Unlinked areas are excluded from totals.</span>}
        {configured.some(({ inherited }) => inherited) && <span>HUC sheets may use the linked provincial workbook; HUC projects are counted separately.</span>}
      </div>}
      {auth.isAdmin && <RpmesLinkManager open={managerOpen} disabled={loading || catalogLoading} yearOptions={yearOptions}
        initialYear={reportingYear} links={links} onSave={saveManagedLinks} />}
      {auth.isAdmin && importOpen && <form id="rpmes-import-link" className="rpmes-import" onSubmit={importLink}>
        <p><strong>Link a province or HUC workbook for {comparisonLabel}</strong></p>
        <p>Use the standard RPMES Form 2 tab for this program and year. The sheet may contain both regular and UA projects. Only the selected funding type is compared. Links are saved centrally for authorized PMS10 accounts and checked when compared.</p>
        <div className="rpmes-comparison-controls rpmes-import-fields">
          <label>RPMES reporting area <select aria-label="RPMES reporting area" value={importProvince} disabled={loading} required
            onChange={(event) => setImportProvince(event.target.value as RpmesProvince | '')}>
            <option value="">Select a province or HUC</option>
            {RPMES_PROVINCES.map((province) => <option key={province}>{province}</option>)}
          </select></label>
          <label className="rpmes-link-field">Google Sheets link <input aria-label="Google Sheets link" type="url" required maxLength={2048} value={importUrl}
            disabled={loading} placeholder="https://docs.google.com/spreadsheets/d/…"
            onChange={(event) => setImportUrl(event.target.value)} /></label>
          <button type="submit" className="rpmes-primary" disabled={loading || !importProvince}>Import link</button>
        </div>
        {importError && <p role="alert">{importError}</p>}
      </form>}
    </div>
    {notice && <p role="status">{notice}</p>}
    {loading && <p role="status">Reading RPMES Form 2…</p>}
    {failed.length > 0 && <p role="alert">
      Could not read RPMES for {failed.map(({ province }) => province).join(', ')}. Those provinces are not included in the table.
    </p>}
    {exportError && <p role="alert">Could not export the comparison. Please try again.</p>}
    {projectSource === 'empty' && <p role="status">Waiting for official PMS10 project records.</p>}
    {!cohort && <p>Select a reporting year to compare project statuses.</p>}
    {cohort && catalog && !configured.length && <div className="rpmes-empty">
      <strong>No RPMES workbook linked for this selection</strong>
      <p>{auth.isAdmin ? 'Use Manage RPMES Links or Import to add a workbook.' : 'Ask your administrator to link the workbook. You do not need to upload a link.'} A missing link does not mean there are zero projects.</p>
    </div>}
    {ready.length > 0 && <>
      {usingCachedProjects && <p role="status">PMS SubayBAYAN is showing cached records.</p>}
      <div className="rpmes-results-bar">
        <div className="rpmes-summary" role="group" aria-label="Comparison totals">
          <div><strong>{compared.length}</strong> {compared.length === 1 ? 'LGU' : 'LGUs'} <span>· {areaCount} {areaCount === 1 ? 'area' : 'areas'}</span></div>
          <div><strong>{subayProjectCount}</strong> PMS {subayProjectCount === 1 ? 'project' : 'projects'}</div>
          <div><strong>{rpmesProjectCount}</strong> RPMES {rpmesProjectCount === 1 ? 'project' : 'projects'}</div>
          <div><strong>{differing.length}</strong> {differing.length === 1 ? 'LGU differs' : 'LGUs differ'}</div>
        </div>
        {compared.length > 0 && <div className="rpmes-table-options">
          <label><input type="checkbox" checked={differencesOnly} onChange={(event) => viewSession.update({ differencesOnly: event.target.checked })} /> Differences only</label>
        </div>}
      </div>
      {visible.length > 0 && <p className="rpmes-table-guide">{differencesOnly && <>Showing {visible.length} of {compared.length} LGUs · </>}Highlighted cells show PMS SubayBAYAN and RPMES values separately.</p>}
      {visible.length > 0 && <div className="rpmes-comparison-table" tabIndex={0} role="region" aria-label="LGU status summary">
        <table>
          <caption className="rpmes-sr-only">Showing {visible.length} of {compared.length} LGUs</caption>
          <colgroup>
            <col className="rpmes-col-province" /><col className="rpmes-col-lgu" />
            <col className="rpmes-col-projects" /><col className="rpmes-col-barangays" />
            <col className="rpmes-col-not-started" /><col className="rpmes-col-ongoing" />
            <col className="rpmes-col-completed" /><col className="rpmes-col-rate" />
          </colgroup>
          <thead>
            <tr>
              <th scope="col">Province / HUC</th><th scope="col">LGU</th>
              {SUMMARY_COLUMNS.map(({ key }) => <th scope="col" key={key}>{metricLabels[key]}</th>)}
            </tr>
          </thead>
          {[...byProvince].map(([province, rows]) => <tbody key={province}>
            {rows.map((row, index) => <tr key={row.key}>
              {index === 0 && <th className="rpmes-province-cell" scope="rowgroup" rowSpan={rows.length}>{province}</th>}
              <th scope="row">{row.lgu}</th>
              {SUMMARY_COLUMNS.map(({ key }) => {
                const subay = displayMetric(key, row.subay[key])
                const rpmes = displayMetric(key, row.rpmes[key])
                const differs = subay !== rpmes
                return <td key={key} data-diff={differs}>
                  {differs ? <div className="rpmes-metric-difference">
                    <span><span aria-hidden="true">PMS</span><span className="rpmes-sr-only">PMS SubayBAYAN </span><strong>{subay}</strong></span>
                    <span><span>RPMES</span> <strong>{rpmes}</strong></span>
                  </div> : subay}
                </td>
              })}
            </tr>)}
          </tbody>)}
        </table>
      </div>}
      {!compared.length && <p>No projects were found in the selected scope.</p>}
      {differencesOnly && compared.length > 0 && !visible.length && <p role="status">No differences in the displayed metrics for the selected LGUs.</p>}
      {compared.length > 0 && <section className="rpmes-status-summary" aria-labelledby="rpmes-status-summary-title">
        <h2 id="rpmes-status-summary-title">Status totals{differencesOnly && <span>All {compared.length} LGUs in scope</span>}</h2>
        <table aria-labelledby="rpmes-status-summary-title">
          <thead><tr>
            <th scope="col">Project status</th>
            {sources.map((source) => <th key={source} scope="col">{sourceNames[source]}</th>)}
          </tr></thead>
          <tbody>{statusSummaryRows.map(({ key, label }) => {
            const subay = compared.reduce((total, row) => total + row.subay[key], 0)
            const rpmes = compared.reduce((total, row) => total + row.rpmes[key], 0)
            return <tr key={key}>
              <th scope="row">{label}</th>
              <td data-diff={subay !== rpmes}>{subay}</td>
              <td data-diff={subay !== rpmes}>{rpmes}</td>
            </tr>
          })}</tbody>
        </table>
      </section>}
    </>}
  </section>
}
