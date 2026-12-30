'use client'

import { Children, Fragment, isValidElement, useId, useState, type ReactNode } from 'react'
import { useTranslations } from 'next-intl'

const chipsOf = (node: ReactNode): ReactNode[] =>
  Children.toArray(node).flatMap(c => (isValidElement<{ children?: ReactNode }>(c) && c.type === Fragment ? chipsOf(c.props.children) : [c]))

/** The top of a shopper's record page (an order, a quote), calm on phones as the admin `DetailHeader`: the title with
 *  its icons, then one status line with the chip that matters now (the first), "+n" and the main action. The facts
 *  under the title and the other chips wait behind "+n" (or "Details"). Wider screens keep everything in view.
 *  infra/docs/MOBILE_UI.md, "Page order". */
export default function RecordTop({
  back,
  title,
  facts,
  chips,
  icons,
  actions,
  children,
}: {
  back?: ReactNode
  title: ReactNode
  facts?: ReactNode
  chips?: ReactNode
  icons?: ReactNode
  actions?: ReactNode
  children?: ReactNode
}) {
  const t = useTranslations('ui.recordTop')
  const [open, setOpen] = useState(false)
  const panel = useId()
  const all = chipsOf(chips)
  const rest = all.slice(1)
  const hasFacts = chipsOf(facts).length > 0
  const hasIcons = chipsOf(icons).length > 0
  const hasActions = chipsOf(actions).length > 0
  const more = rest.length > 0 || hasFacts
  return (
    <div className="ui-card bg-surface-elevated rounded-lg shadow-sm border border-border-default p-4 sm:p-6">
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-1">
          {back}
          <div className="min-w-0">
            <h2 className="ui-heading text-xl font-bold text-foreground [overflow-wrap:anywhere]">{title}</h2>
            {hasFacts && <div className="max-md:hidden">{facts}</div>}
          </div>
        </div>
        {hasIcons && <div className="flex shrink-0 items-center gap-2">{icons}</div>}
      </div>
      {(all.length > 0 || hasActions || more) && (
        <div data-status-line="" className="mt-3 flex flex-wrap items-center gap-2">
          {all[0] && <span className="contents">{all[0]}</span>}
          {rest.map((c, i) => (
            <span key={i} className="contents max-md:hidden">
              {c}
            </span>
          ))}
          {more && (
            <button
              type="button"
              onClick={() => setOpen(v => !v)}
              aria-expanded={open}
              aria-controls={panel}
              aria-label={rest.length > 0 ? t('moreChipsLabel', { count: rest.length }) : undefined}
              title={rest.length > 0 ? t('moreChipsLabel', { count: rest.length }) : undefined}
              className="ui-badge relative hit-44 inline-flex shrink-0 items-center rounded-full bg-surface-secondary px-2.5 py-1 text-xs font-medium text-foreground-secondary hover:text-foreground md:hidden"
            >
              {rest.length > 0 ? t('moreChips', { count: rest.length }) : t('details')}
            </button>
          )}
          {hasActions && <div className="flex flex-wrap items-center gap-2 max-md:ms-auto md:mt-1 md:basis-full">{actions}</div>}
        </div>
      )}
      {more && open && (
        <div id={panel} className="mt-3 space-y-2 border-t border-border-default pt-3 md:hidden">
          {hasFacts && <div>{facts}</div>}
          {rest.length > 0 && <div className="flex flex-wrap items-center gap-2">{rest.map((c, i) => <Fragment key={i}>{c}</Fragment>)}</div>}
        </div>
      )}
      {children}
    </div>
  )
}
