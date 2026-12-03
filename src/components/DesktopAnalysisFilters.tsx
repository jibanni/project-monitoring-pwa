import { useId, type ReactNode } from 'react'
import '../styles/desktopAnalysisFilters.css'
import AnimatedFilterBody from './AnimatedFilterBody'

export type AnalysisFilterChip = {
  key: string
  label: string
  onRemove: () => void
}

type Props = {
  title: string
  matched: number
  total: number
  open: boolean
  onToggle: () => void
  chips: AnalysisFilterChip[]
  onClear: () => void
  search?: ReactNode
  children: ReactNode
}

export default function DesktopAnalysisFilters({
  title, matched, total, open, onToggle, chips, onClear, search, children,
}: Props) {
  const fieldsId = useId()
  return (
    <section className="analysis-filter-panel" aria-label={title}>
      <div className="analysis-filter-header">
        <div className="analysis-filter-heading">
          <h2>{title}</h2>
          <span className="analysis-filter-count" role="status">
            <strong>{matched.toLocaleString('en-PH')}</strong> of {total.toLocaleString('en-PH')} projects
          </span>
        </div>
        {search && <div className="analysis-filter-search">{search}</div>}
        <button type="button" className="analysis-filter-toggle" aria-expanded={open}
          aria-controls={fieldsId} onClick={onToggle}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true">
            <path d="M4 6h16M7 12h10M10 18h4" />
          </svg>
          Filters
          {chips.length > 0 && <span className="analysis-filter-number">{chips.length}</span>}
          <svg className="analysis-filter-chevron" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden="true">
            <path d="m4 6 4 4 4-4" />
          </svg>
        </button>
      </div>
      {chips.length > 0 && <div className="analysis-filter-chips" aria-label="Active filters">
        {chips.map(chip => <button type="button" key={chip.key} className="analysis-filter-chip"
          onClick={chip.onRemove} aria-label={`Remove filter ${chip.label}`}>
          <span>{chip.label}</span>
          <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden="true">
            <path d="m5 5 6 6m0-6-6 6"/>
          </svg>
        </button>)}
        <button type="button" className="analysis-filter-clear" onClick={onClear}>Clear all</button>
      </div>}
      <AnimatedFilterBody id={fieldsId} className="analysis-filter-fields" open={open} variant="analysis">
        <div className="analysis-filter-field-heading">
          <span>Refine projects</span>
          <span>{chips.length ? `${chips.length} active ${chips.length === 1 ? 'filter' : 'filters'}` : 'No filters applied'}</span>
        </div>
        <div className="analysis-filter-grid">{children}</div>
      </AnimatedFilterBody>
    </section>
  )
}
