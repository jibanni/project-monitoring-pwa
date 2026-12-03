import { useRef, useState } from 'react'
import type { ChangeEvent } from 'react'
import { parseSubayMasterlistFile } from '../services/subayImportService'
import { isAutoSyncSpreadsheet, validateAutoSyncPair } from '../services/subayAutoSyncValidation'
import type { AutoSyncInput, AutoSyncValidation } from '../services/subayAutoSyncValidation'

export default function SubayAutoSyncPilot() {
  const fileRef = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<AutoSyncValidation | null>(null)
  const [error, setError] = useState('')

  async function handleFiles(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.currentTarget.files ?? [])
    event.currentTarget.value = ''
    if (!files.length) return
    setResult(null)
    setError('')
    if (files.length !== 2 || !files.every(isAutoSyncSpreadsheet)) {
      setError('Choose exactly two nonempty XLS/XLSX files, no larger than 50 MB each.')
      return
    }
    setBusy(true)
    try {
      // Parse sequentially to avoid unnecessarily doubling memory usage for large Excel files.
      const inputs: AutoSyncInput[] = []
      for (const file of files) inputs.push({ name: file.name, parsed: await parseSubayMasterlistFile(file) })
      setResult(validateAutoSyncPair(inputs))
    } catch {
      setError('Unable to validate the selected workbooks. Check that both files are valid SubayBAYAN extracts.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="subay-import-card subay-autosync-pilot" aria-labelledby="subay-autosync-title">
      <div className="subay-autosync-heading">
        <div>
          <div className="subay-autosync-kicker">Experimental · Read-only</div>
          <h2 id="subay-autosync-title">PMS10 AutoSync Pilot</h2>
          <p>Validate the two SubayBAYAN extracts together using the existing PMS10 parser. No records are uploaded, archived, or changed.</p>
        </div>
        <div className="subay-autosync-actions">
          <span className="subay-autosync-status">Connection not configured</span>
          <input ref={fileRef} type="file" accept=".xls,.xlsx" multiple hidden onChange={handleFiles} disabled={busy} />
          <button className="subay-import-primary-btn" type="button" disabled={busy} onClick={() => fileRef.current?.click()}>
            {busy ? 'Validating…' : 'Validate both extracts'}
          </button>
        </div>
      </div>
      <p className="subay-autosync-notice">Automatic portal retrieval and database updates are disabled. Select the approved FY 2024-and-below and FY 2025-and-above exports when available. The existing manual importer remains unchanged.</p>
      <div aria-live="polite" aria-atomic="true">
        {error && <p role="alert" className="subay-autosync-error">{error}</p>}
        {result && (
          <div className="subay-autosync-results">
            <div className="subay-autosync-result-head">
              <strong>{result.errors.length ? 'Validation blocked — review required' : 'Extract pair checks passed'}</strong>
              <button type="button" className="subay-import-secondary-btn" onClick={() => setResult(null)}>Clear results</button>
            </div>
            <div className="subay-autosync-file-grid">
              {result.files.map((file, index) => (
                <article key={`${file.name}-${index}`} className="subay-autosync-file">
                  <span>{file.format === 'fy2024_below' ? 'FY 2024 and below' : file.format === 'fy2025_above' ? 'FY 2025 and above' : 'Unrecognized format'}</span>
                  <strong className="subay-autosync-filename">{file.name}</strong>
                  <dl>
                    <div><dt>Source rows</dt><dd>{file.sourceRows.toLocaleString()}</dd></div>
                    <div><dt>Eligible FY 2017+ rows</dt><dd>{file.eligibleRows.toLocaleString()}</dd></div>
                    <div><dt>Parser notices</dt><dd>{file.warnings.toLocaleString()}</dd></div>
                  </dl>
                </article>
              ))}
            </div>
            {result.errors.length > 0 && <ul className="subay-autosync-errors">{result.errors.map((message, i) => <li key={i}>{message}</li>)}</ul>}
            <p>{result.totalSourceRows.toLocaleString()} source rows · {result.totalEligibleRows.toLocaleString()} eligible rows · {result.totalWarnings.toLocaleString()} parser notices.</p>
            <p>These are preliminary checks only. Compare source totals and review parser notices against the authorized reports before importing. No database changes were made.</p>
          </div>
        )}
      </div>
    </section>
  )
}
