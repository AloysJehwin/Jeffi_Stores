import type { ReactNode } from 'react'
import Crumbs, { type Crumb } from './Crumbs'
import { RISE, rise } from './rise'

export default function PageHeader({
  title,
  eyebrow,
  description,
  actions,
  crumbs,
}: {
  title: string
  eyebrow?: string
  description?: string
  actions?: ReactNode
  /** Steps between Overview and this page, when it is deeper than one level. */
  crumbs?: Crumb[]
}) {
  return (
    <div className="mb-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <Crumbs eyebrow={eyebrow} crumbs={crumbs} />
          <h1 className={`font-display text-3xl sm:text-4xl font-black text-foreground leading-tight break-words ${RISE}`} style={rise(60)}>{title}</h1>
          {description && <p className={`text-sm text-foreground-secondary mt-2 max-w-2xl break-words ${RISE}`} style={rise(120)}>{description}</p>}
        </div>
        {actions && <div className="flex max-w-full flex-wrap items-center gap-2 flex-shrink-0">{actions}</div>}
      </div>
      <span aria-hidden className="ecom-zari mt-4 block w-28" />
    </div>
  )
}
