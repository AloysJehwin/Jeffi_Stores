import type { ReactNode } from 'react'
import Crumbs, { type Crumb } from './Crumbs'
import { Slash } from '../../_ui'

export default function PageHeader({
  title,
  eyebrow,
  description,
  actions,
  crumbs,
  status,
  folded,
  briefOnPhone,
}: {
  title: string
  eyebrow?: string
  description?: string
  actions?: ReactNode
  /** Steps between Overview and this page, when it is deeper than one level. */
  crumbs?: Crumb[]
  /** The one line under the title saying where the thing stands now. */
  status?: ReactNode
  /** The actions fold behind "…" on a phone (ActionCorner): there they stay at the top end, beside the title. */
  folded?: boolean
  /** A phone leaves the description out, so the name and the main action share one row. */
  briefOnPhone?: boolean
}) {
  return (
    <div className="mb-9 max-md:mb-6">
      <div className={`flex flex-wrap items-end justify-between gap-4 lg:flex-nowrap ${folded ? 'max-md:flex-nowrap max-md:items-start' : ''}`}>
        <div className={`min-w-0 ${folded ? 'max-md:flex-1' : ''}`}>
          <Crumbs eyebrow={eyebrow} crumbs={crumbs} />
          <h1 className="font-display text-[1.75rem] sm:text-5xl font-black text-foreground leading-[1.05] break-words">
            <Slash />
            {title}
          </h1>
          {status && <div className="mt-1.5 flex min-w-0 items-center gap-2 text-sm font-medium text-foreground-secondary">{status}</div>}
          {description && <p className={`text-base max-md:text-sm text-foreground-secondary mt-3 max-w-2xl break-words ${briefOnPhone ? 'max-md:hidden' : ''}`}>{description}</p>}
        </div>
        {/* On a phone "…" stands on the title's line, below the one line of crumbs. */}
        {actions && <div className={`flex max-w-full flex-wrap items-center gap-2 flex-shrink-0 lg:max-w-[50%] lg:justify-end ${folded ? 'max-md:mt-5' : ''}`}>{actions}</div>}
      </div>
    </div>
  )
}
