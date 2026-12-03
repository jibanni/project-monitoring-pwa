import type { HTMLAttributes, ReactNode } from 'react'
import { FilterCollapseContext } from './filterCollapseContext'

type Props = Omit<HTMLAttributes<HTMLDivElement>, 'children' | 'hidden'> & {
  open: boolean
  variant: 'analysis' | 'registry' | 'map' | 'drilldown'
  desktop?: boolean
  mobileUnmount?: boolean
  children: ReactNode
}

/** A zero-to-natural-height reveal, with no fixed height or layout limit. */
export default function AnimatedFilterBody({
  open, variant, desktop = true, mobileUnmount = false, children, ...attributes
}: Props) {
  if (!desktop) {
    if (mobileUnmount && !open) return null
    return <div {...attributes} hidden={mobileUnmount ? undefined : !open}>{children}</div>
  }

  return (
    <div className={`pms-filter-collapse pms-filter-collapse--${variant}`}
      data-open={open} inert={!open} aria-hidden={!open}>
      <div className="pms-filter-collapse-clip">
        <FilterCollapseContext.Provider value={open}>
          <div {...attributes}>{children}</div>
        </FilterCollapseContext.Provider>
      </div>
    </div>
  )
}
