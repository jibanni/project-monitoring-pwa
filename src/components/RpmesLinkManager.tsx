import { useId, useMemo, useState } from 'react'
import type { FormEvent } from 'react'
import {
  prepareRpmesLinkSettings, resolveRpmesSheet, rpmesLinkSlots, rpmesSheetLink,
  RPMES_LINK_VARIANTS, RPMES_PROVINCES,
  type RpmesSourceKey, type RpmesSourceLinks,
} from '../utils/rpmesStatusComparison'

type Props = {
  open: boolean
  disabled: boolean
  yearOptions: readonly string[]
  initialYear: string
  links: RpmesSourceLinks
  onSave: (next: RpmesSourceLinks, changed: RpmesSourceKey[]) => Promise<boolean>
}

export default function RpmesLinkManager({ open, disabled, yearOptions, initialYear, links, onSave }: Props) {
  const id = useId()
  const [selectedYear, setSelectedYear] = useState<string | null>(null)
  const [drafts, setDrafts] = useState<Partial<Record<RpmesSourceKey, string>>>({})
  const [invalidKeys, setInvalidKeys] = useState<RpmesSourceKey[]>([])
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [saving, setSaving] = useState(false)
  const busy = disabled || saving
  const year = selectedYear !== null && (selectedYear === '' || yearOptions.includes(selectedYear)) ? selectedYear : initialYear
  const slotsByYear = useMemo(() => Object.fromEntries(yearOptions.map((item) => [item, rpmesLinkSlots(item)])), [yearOptions])
  const slots = slotsByYear[year] ?? []
  const draftCount = Object.keys(drafts).length

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    setError('')
    setNotice('')
    const result = prepareRpmesLinkSettings(links, Object.values(slotsByYear).flat(), drafts)
    setInvalidKeys(result.invalid.map(({ key }) => key))
    if (result.invalid.length) {
      const first = result.invalid[0]
      setSelectedYear(first.year)
      setError(`Enter a valid Google Sheets link for FY ${first.year} · ${first.label} · ${first.province}.`)
      return
    }
    setSaving(true)
    try {
      if (result.changed.length && !await onSave(result.next, result.changed)) {
        setError('Unable to save shared links. Check Admin Security and try again. Your edits are retained.')
        return
      }
    } catch {
      setError('Unable to save shared links. Your edits are retained.')
      return
    } finally { setSaving(false) }
    setDrafts({})
    const count = result.changed.length
    setNotice(count ? `Saved ${count} RPMES link ${count === 1 ? 'change' : 'changes'} for all authorized PMS10 accounts.` : 'No link changes to save.')
  }

  return <form id="rpmes-link-manager" className="rpmes-link-manager" aria-labelledby={`${id}-title`}
    onSubmit={save} hidden={!open} noValidate>
    <div className="rpmes-link-manager-heading">
      <div>
        <h2 id={`${id}-title`}>Manage RPMES Links</h2>
        <p>Paste or edit a Google Sheets link for each province, HUC, and program. HUCs can reuse their parent province's workbook if no separate link is set.</p>
      </div>
      <label className="rpmes-link-manager-year">Link reporting year
        <select aria-label="Link reporting year" value={year} disabled={busy} onChange={(event) => {
          setSelectedYear(event.target.value)
          setNotice('')
        }}>
          <option value="">Select year</option>
          {yearOptions.map((item) => <option value={item} key={item}>FY {item}</option>)}
        </select>
      </label>
    </div>
    {year ? <div className="rpmes-link-manager-table-wrap">
      <table className="rpmes-link-manager-table" aria-label={`RPMES links for FY ${year}`}>
        <thead><tr>
          <th scope="col">Province / HUC</th>
          {RPMES_LINK_VARIANTS.map(({ label }) => <th scope="col" key={label} data-preserve-case>{label}</th>)}
        </tr></thead>
        <tbody>{RPMES_PROVINCES.map((province) => <tr key={province}>
          <th scope="row">{province}</th>
          {slots.filter((slot) => slot.province === province).map((slot) => {
            const value = drafts[slot.key] ?? rpmesSheetLink(resolveRpmesSheet(links, slot.cohort, province))
            return <td key={slot.key}><input
              aria-label={`${province} ${slot.label} FY ${year} link`}
              aria-invalid={invalidKeys.includes(slot.key)}
              type="url" maxLength={2048} placeholder="Paste Google Sheets link"
              value={value} disabled={busy} onChange={(event) => {
                const newValue = event.target.value
                const savedValue = rpmesSheetLink(resolveRpmesSheet(links, slot.cohort, province))
                setDrafts((previous) => {
                  const next = { ...previous }
                  if (newValue === savedValue) delete next[slot.key]
                  else next[slot.key] = newValue
                  return next
                })
                setInvalidKeys((previous) => previous.filter((key) => key !== slot.key))
                setError('')
                setNotice('')
              }} /></td>
          })}
        </tr>)}</tbody>
      </table>
    </div> : <p>Select a reporting year to enter workbook links.</p>}
    {error && <p role="alert">{error}</p>}
    {notice && <p role="status">{notice}</p>}
    <div className="rpmes-comparison-controls rpmes-link-manager-footer">
      <p>Links are saved for all authorized PMS10 accounts. Clear a field to remove that link. Workbooks are checked when you compare.</p>
      <div className="rpmes-actions">
        {draftCount > 0 && <span aria-live="polite">{draftCount} unsaved</span>}
        <button type="button" disabled={busy || !draftCount} onClick={() => {
          setDrafts({})
          setInvalidKeys([])
          setError('')
          setNotice('')
        }}>Discard edits</button>
        <button type="submit" className="rpmes-primary" disabled={busy || !draftCount}>Save links</button>
      </div>
    </div>
  </form>
}
