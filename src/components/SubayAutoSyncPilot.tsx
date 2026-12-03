import { useEffect, useRef, useState } from 'react'
import type { ChangeEvent } from 'react'
import { parseSubayMasterlistFile } from '../services/subayImportService'
import { isAutoSyncSpreadsheet, validateAutoSyncPair } from '../services/subayAutoSyncValidation'
import type { AutoSyncInput, AutoSyncValidation } from '../services/subayAutoSyncValidation'
import { chooseLatestExportPair, identifyExportName } from '../services/subaySmartImport'

type LocalFileEntry = { kind: 'file'; name: string; getFile: () => Promise<File> }
type LocalDirectory = { name: string; values: () => AsyncIterable<LocalFileEntry | { kind: 'directory'; name: string }> }
type FolderPicker = (options: { mode: 'read'; startIn: 'downloads' }) => Promise<LocalDirectory>
type Props = { disabled: boolean; onPrepare: (inputs: AutoSyncInput[]) => Promise<boolean>; onClear: () => void }
const SCAN_INTERVAL_MS = 10000

async function parsePair(files: File[]) {
  if (files.length !== 2 || !files.every(isAutoSyncSpreadsheet)) throw new Error('Choose exactly two nonempty XLS/XLSX files, no larger than 50 MB each.')
  const inputs: AutoSyncInput[] = []
  for (const file of files) inputs.push({ name: file.name, parsed: await parseSubayMasterlistFile(file) })
  return { inputs, validation: validateAutoSyncPair(inputs) }
}

export default function SubayAutoSyncPilot({ disabled, onPrepare, onClear }: Props) {
  const fileRef = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<AutoSyncValidation | null>(null)
  const [inputs, setInputs] = useState<AutoSyncInput[]>([])
  const [error, setError] = useState('')
  const [folder, setFolder] = useState<LocalDirectory | null>(null)
  const [monitorStatus, setMonitorStatus] = useState('')
  const [staged, setStaged] = useState(false)
  const picker = typeof window !== 'undefined' ? (window as Window & { showDirectoryPicker?: FolderPicker }).showDirectoryPicker : undefined

  useEffect(() => {
    if (!folder) return
    let cancelled = false
    let timer: ReturnType<typeof setTimeout> | undefined
    let previousKey = ''
    let validatedKey = ''
    async function scan() {
      if (cancelled || !folder) return
      try {
        // Only inspect recognized export filenames in the selected directory, never recurse.
        const files: File[] = []
        for await (const entry of folder.values()) {
          if (cancelled) return
          if (entry.kind === 'file' && identifyExportName(entry.name)) files.push(await entry.getFile())
        }
        if (cancelled) return
        const pair = chooseLatestExportPair(files)
        if (!pair) {
          setMonitorStatus('Waiting for both exports from the same reporting session (within 45 minutes).')
          if (previousKey) { setResult(null); setInputs([]); setError(''); previousKey = ''; validatedKey = '' }
        } else if (pair.key !== previousKey) {
          previousKey = pair.key
          validatedKey = ''
          setResult(null); setInputs([]); setError(''); setStaged(false)
          setMonitorStatus('New pair detected — checking that both downloads are complete…')
        } else if (pair.key !== validatedKey) {
          validatedKey = pair.key
          setBusy(true)
          setMonitorStatus('Validating the latest pair…')
          try {
            const parsed = await parsePair(pair.files)
            if (cancelled) return
            setResult(parsed.validation)
            setInputs(parsed.inputs)
            setMonitorStatus(parsed.validation.errors.length ? 'Pair needs review.' : 'Latest pair ready for review.')
          } catch {
            if (!cancelled) { setError('Unable to read the latest pair. Check the exports or choose the files manually.'); setMonitorStatus('Validation stopped for this pair.') }
          } finally { if (!cancelled) setBusy(false) }
        }
      } catch {
        if (!cancelled) { setError('Folder access stopped. Grant read access again or select the two files manually.'); setFolder(null); setBusy(false); setInputs([]); setResult(null) }
        return
      }
      if (!cancelled) timer = setTimeout(() => { void scan() }, SCAN_INTERVAL_MS)
    }
    void scan()
    return () => { cancelled = true; if (timer) clearTimeout(timer) }
  }, [folder])

  async function chooseFolder() {
    if (!picker || busy || disabled) return
    setBusy(true)
    try {
      const selected = await picker.call(window, { mode: 'read', startIn: 'downloads' })
      onClear()
      setResult(null); setInputs([]); setError(''); setStaged(false)
      setMonitorStatus('Checking for SubayBAYAN downloads…')
      setFolder(selected)
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return
      setError('Unable to access this folder. Try a dedicated SubayBAYAN exports folder or choose the two files manually.')
    } finally { setBusy(false) }
  }

  async function handleFiles(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.currentTarget.files ?? [])
    event.currentTarget.value = ''
    if (!files.length || disabled || busy) return
    onClear()
    setFolder(null); setInputs([]); setResult(null); setError(''); setStaged(false); setMonitorStatus('')
    setBusy(true)
    try {
      const parsed = await parsePair(files)
      setInputs(parsed.inputs)
      setResult(parsed.validation)
    } catch (err) { setError(err instanceof Error ? err.message : 'Unable to validate the selected workbooks.') }
    finally { setBusy(false) }
  }

  async function prepare() {
    if (busy || disabled || staged || inputs.length !== 2 || !result || result.errors.length) return
    setFolder(null); setMonitorStatus(''); setBusy(true); setError('')
    try { setStaged(await onPrepare(inputs)) }
    catch { setError('Could not prepare the PMS10 review. No records were changed.') }
    finally { setBusy(false) }
  }

  function clear() {
    onClear()
    setFolder(null); setInputs([]); setResult(null); setError(''); setStaged(false); setMonitorStatus('')
  }

  return (
    <section className="subay-import-card subay-autosync-pilot" aria-labelledby="subay-autosync-title">
      <div className="subay-autosync-heading">
        <div>
          <div className="subay-autosync-kicker">Desktop · Administrator</div>
          <h2 id="subay-autosync-title">PMS10 Smart Import</h2>
          <p>Detect and validate both downloaded SubayBAYAN extracts, then prepare one combined review. Nothing is written until you confirm the import.</p>
        </div>
        <div className="subay-autosync-actions">
          <span className="subay-autosync-status">{folder ? 'Monitoring selected folder' : 'Local files only'}</span>
          {picker && <button type="button" className="subay-import-primary-btn" disabled={busy || disabled} onClick={folder ? () => { setFolder(null); setMonitorStatus('Monitor stopped.') } : chooseFolder}>{folder ? 'Stop folder monitor' : 'Watch export folder'}</button>}
          <input ref={fileRef} type="file" accept=".xls,.xlsx" multiple hidden onChange={handleFiles} disabled={busy || disabled} />
          <button className="subay-import-secondary-btn" type="button" disabled={busy || disabled || Boolean(folder)} onClick={() => fileRef.current?.click()}>{busy ? 'Working…' : 'Choose both extracts manually'}</button>
        </div>
      </div>
      <p className="subay-autosync-notice">Download both reports manually into a dedicated folder. Choose that folder once per page session. PMS10 checks it every 10 seconds while this page is open. No portal login or automatic SubayBAYAN retrieval. {picker ? '' : 'Folder monitoring is unavailable in this browser; use the manual pair selection.'}</p>
      {monitorStatus && <p role="status"><strong>{folder ? `${folder.name}: ` : ''}{monitorStatus}</strong></p>}
      <div aria-live="polite">
        {error && <p role="alert" className="subay-autosync-error">{error}</p>}
        {result && (
          <div className="subay-autosync-results">
            <div className="subay-autosync-result-head">
              <strong>{result.errors.length ? 'Validation blocked — review required' : 'Extract pair checks passed'}</strong>
              <button type="button" className="subay-import-secondary-btn" disabled={busy || disabled} onClick={clear}>Clear results</button>
            </div>
            <div className="subay-autosync-file-grid">
              {result.files.map((file, index) => (
                <article key={`${file.name}-${index}`} className="subay-autosync-file">
                  <span>{file.format === 'fy2024_below' ? 'FY 2024 and below' : file.format === 'fy2025_above' ? 'FY 2025 and above' : 'Unrecognized format'}</span>
                  <strong className="subay-autosync-filename">{file.name}</strong>
                  <dl>
                    <div><dt>Source rows</dt><dd>{file.sourceRows.toLocaleString()}</dd></div>
                    <div><dt>Eligible project rows</dt><dd>{file.eligibleRows.toLocaleString()}</dd></div>
                    <div><dt>Parser notices</dt><dd>{file.warnings.toLocaleString()}</dd></div>
                  </dl>
                </article>
              ))}
            </div>
            {result.errors.length > 0 && <ul className="subay-autosync-errors">{result.errors.map((message, i) => <li key={i}>{message}</li>)}</ul>}
            <p>{result.totalSourceRows.toLocaleString()} source rows · {result.totalEligibleRows.toLocaleString()} eligible rows · {result.totalWarnings.toLocaleString()} parser notices.</p>
            <p>Confirm the counts and all batches against the original reports. The next step compares official fields with PMS10; it does not write to the database.</p>
            {!result.errors.length && <button className="subay-import-primary-btn" type="button" disabled={busy || disabled || staged} onClick={prepare}>{staged ? 'Review prepared below' : 'Prepare combined import review'}</button>}
          </div>
        )}
      </div>
    </section>
  )
}
