import type { ReactNode } from 'react'
import Crumbs, { type Crumb } from './Crumbs'

export default function PageHeader({
  title,
  eyebrow,
  description,
  actions,
  crumbs,
  status,
}: {
  title: string
  eyebrow?: string
  description?: string
  actions?: ReactNode
  /** Steps between Overview and this page, when it is deeper than one level. */
  crumbs?: Crumb[]
  /** The one line under the title saying where the thing stands now. */
  status?: ReactNode
}) {
  return (
    <div className="mb-8 max-md:mb-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <Crumbs eyebrow={eyebrow} crumbs={crumbs} />
          <h1 className="font-display text-2xl sm:text-3xl font-black text-foreground leading-tight break-words">{title}</h1>
          {status && <div className="mt-1.5 flex min-w-0 items-center gap-2 text-sm font-medium text-foreground-secondary">{status}</div>}
          {description && <p className="text-sm text-foreground-secondary mt-2 max-w-2xl break-words">{description}</p>}
        </div>
        {actions && <div className="flex max-w-full flex-wrap items-center gap-2 flex-shrink-0">{actions}</div>}
      </div>
      <span aria-hidden className="ecom-zari mt-4 block w-28" />
    </div>
  )
}
