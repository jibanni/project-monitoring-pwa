import { useMemo, useState } from 'react'
import type { GisDesktopRow } from './GisDesktopInspector'

export type GisSummaryDimension = 'province' | 'lgu' | 'program'
export type GisSummaryFocus = { dimension: GisSummaryDimension; id: string; label: string }
type SortBy = 'pending' | 'critical' | 'rate' | 'name'

export function getGisSummaryKey(row: GisDesktopRow, dimension: GisSummaryDimension): string {
  const province = (row.area || 'Unassigned').trim() || 'Unassigned'
  const lgu = (row.lgu || 'Unspecified LGU').trim() || 'Unspecified LGU'
  const program = (row.program || 'Unspecified Program').trim() || 'Unspecified Program'
  switch (dimension) {
    case 'province': return province
    // Province is included to avoid merging LGUs with identical names.
    case 'lgu': return province + '\u0001' + lgu
    case 'program': return program
  }
}

function groupLabel(row: GisDesktopRow, dimension: GisSummaryDimension) {
  if (dimension === 'province') return row.area || 'Unassigned'
  if (dimension === 'lgu') return (row.lgu || 'Unspecified LGU') + ' · ' + (row.area || 'Unassigned')
  return row.program || 'Unspecified Program'
}

type GroupRecord = {
  key: string
  label: string
  total: number
  pending: number
  invalid: number
  conflicting: number
  missingRegistry: number
  missingBoth: number
}

export default function GisValidationManagementSummary({
  rows,
  focus,
  onFocus,
}: {
  rows: GisDesktopRow[]
  focus: GisSummaryFocus | null
  onFocus: (value: GisSummaryFocus | null) => void
}) {
  const [dimension, setDimension] = useState<GisSummaryDimension>('province')
  const [sortBy, setSortBy] = useState<SortBy>('pending')
  const [expanded, setExpanded] = useState(true)
  const [allGroups, setAllGroups] = useState(false)

  const groups = useMemo(() => {
    const map = new Map<string, GroupRecord>()
    for (const row of rows) {
      const key = getGisSummaryKey(row, dimension)
      let group = map.get(key)
      if (!group) {
        group = {
          key, label: groupLabel(row, dimension), total: 0, pending: 0,
          invalid: 0, conflicting: 0, missingRegistry: 0, missingBoth: 0,
        }
        map.set(key, group)
      }
      group.total += 1
      if (!row.gps.needsReview) continue
      group.pending += 1
      switch (row.gps.code) {
        case 'invalid':
        case 'field-invalid':
          group.invalid += 1
          break
        case 'discrepancy':
          group.conflicting += 1
          break
        case 'registry-missing':
          group.missingRegistry += 1
          break
        case 'missing':
          group.missingBoth += 1
          break
      }
    }
    const priority = (entry: GroupRecord) => entry.invalid + entry.conflicting
    const rate = (entry: GroupRecord) => entry.total ? entry.pending / entry.total : 0
    return [...map.values()].filter(group => group.pending > 0).sort((a, b) => {
      if (sortBy === 'name') return a.label.localeCompare(b.label)
      if (sortBy === 'rate') return rate(b) - rate(a) || b.pending - a.pending || a.label.localeCompare(b.label)
      if (sortBy === 'critical') return priority(b) - priority(a) || b.pending - a.pending || a.label.localeCompare(b.label)
      return b.pending - a.pending || priority(b) - priority(a) || a.label.localeCompare(b.label)
    })
  }, [rows, dimension, sortBy])

  const pending = rows.filter(row => row.gps.needsReview).length
  const visible = allGroups ? groups : groups.slice(0, 6)

  const chooseDimension = (value: GisSummaryDimension) => {
    setDimension(value)
    setAllGroups(false)
    onFocus(null)
  }

  return <section className="pm-gis-management" aria-label="GPS validation management summary">
    <header className="pm-gis-management-header">
      <button
        type="button"
        className="pm-gis-management-toggle"
        aria-expanded={expanded}
        onClick={() => setExpanded(value => !value)}
      >
        <span>{expanded ? '▾' : '▸'}</span> GPS VALIDATION SUMMARY
      </button>
      <span>{pending.toLocaleString('en-PH')} to review</span>
    </header>
    {expanded && <>
      <p className="pm-gis-management-context">
        Ranked by outstanding GPS issues in the current map filter scope. Counts are diagnostic, not verification approvals.
      </p>
      <div className="pm-gis-management-controls">
        <label>
          <span>Group by</span>
          <select aria-label="Group outstanding GPS issues by" value={dimension} onChange={event => chooseDimension(event.target.value as GisSummaryDimension)}>
            <option value="province">Province / HUC</option>
            <option value="lgu">LGU</option>
            <option value="program">Program</option>
          </select>
        </label>
        <label>
          <span>Sort</span>
          <select aria-label="Sort GPS issue groups" value={sortBy} onChange={event => setSortBy(event.target.value as SortBy)}>
            <option value="pending">Most outstanding</option>
            <option value="critical">Most invalid / conflicting</option>
            <option value="rate">Highest review rate</option>
            <option value="name">A–Z</option>
          </select>
        </label>
      </div>
      <div className="pm-gis-management-columns" aria-hidden="true">
        <span>Reporting group</span><span>To review</span>
      </div>
      <div className="pm-gis-management-groups" role="list" aria-label="Ranked GPS review groups">
        {visible.length === 0 && <p className="pm-gis-management-empty">No outstanding GPS issues in this scope.</p>}
        {visible.map((group, index) => {
          const selected = Boolean(focus?.dimension === dimension && focus.id === group.key)
          const critical = group.invalid + group.conflicting
          const missing = group.missingRegistry + group.missingBoth
          return <div role="listitem" key={group.key}>
            <button
              type="button"
              className={`pm-gis-management-group ${selected ? 'is-active' : ''}`}
              aria-pressed={selected}
              onClick={() => onFocus(selected ? null : { dimension, id: group.key, label: group.label })}
              title="Show projects requiring GPS review in this group"
            >
              <span className="pm-gis-management-group-name">
                <strong><span className="pm-gis-management-rank">{index + 1}.</span> {group.label}</strong>
                <small>{critical} invalid/conflicting · {missing} missing</small>
              </span>
              <span className="pm-gis-management-group-count">
                <strong>{group.pending.toLocaleString('en-PH')}</strong>
                <small>of {group.total.toLocaleString('en-PH')} · {Math.round(group.pending / group.total * 100)}%</small>
              </span>
            </button>
          </div>
        })}
      </div>
      {groups.length > 6 && <button
        type="button"
        className="pm-gis-management-more"
        onClick={() => setAllGroups(value => !value)}
      >{allGroups ? 'Show top 6' : `View all ${groups.length} groups`}</button>}
      {focus && <div className="pm-gis-management-focus">
        <span>Selected: <strong>{focus.label}</strong></span>
        <button type="button" onClick={() => onFocus(null)}>Clear</button>
      </div>}
    </>}
  </section>
}
