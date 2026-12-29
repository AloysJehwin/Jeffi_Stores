'use client'

import { isValidElement, type ReactNode } from 'react'
import AnchorLink from '@/components/admin/anchors/AnchorLink'
import IconButton from '@/components/ui/IconButton'
import { InnerCards, useOwnCard } from './own-card'

/** A card with an uppercase title and an optional hint. A client component, so an area on a server page can name and tint it.
 * Inside another card it drops its own frame on phones (no card in a card, globals.css). */
export function Card({ title, hint, action, children, flush }: { title?: ReactNode; hint?: ReactNode; action?: ReactNode; children: ReactNode; flush?: boolean }) {
  const { attrs, note, titleIcon } = useOwnCard()
  // One icon stays on the title's line at every width; a row of controls wraps below it.
  const icon = isValidElement(action) && action.type === IconButton
  return (
    <section data-anchor={title ? 'section' : undefined} data-card="" {...attrs} className="min-w-0 rounded-xl border border-border-default bg-surface-elevated">
      {(title || action) && (
        <div data-card-pad="" className={`group/anchor flex justify-between gap-3 ${icon ? 'items-start' : 'flex-wrap items-center'} ${flush ? 'px-4 pt-4 pb-3 md:px-5' : 'px-4 pt-4 pb-3 md:px-5 md:pt-5'}`}>
          <div className="min-w-0">
            {title && (
              <h2 className="break-words text-sm font-semibold uppercase tracking-wide text-foreground">
                {titleIcon}
                {title}
                {note}
                <AnchorLink label={typeof title === 'string' ? title : undefined} />
              </h2>
            )}
            {hint && <p className="mt-0.5 break-words text-xs text-foreground-muted">{hint}</p>}
          </div>
          {icon ? <div className="-my-1.5 shrink-0">{action}</div> : action}
        </div>
      )}
      <div data-card-pad="" data-flush={flush ? '' : undefined} className={flush ? '' : `px-4 pb-4 md:px-5 md:pb-5 ${title || action ? '' : 'pt-4 md:pt-5'}`}>
        <InnerCards>{children}</InnerCards>
      </div>
    </section>
  )
}
