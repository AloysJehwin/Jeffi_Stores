'use client'

import { useId, type ReactNode } from 'react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { motion, useReducedMotion } from 'motion/react'
import { ChevronRight, MoreHorizontal } from 'lucide-react'
import { useColumnCard, useOwnColumnLines } from '@/components/admin/kit/own-columns'

interface MobileListCardProps {
  children: ReactNode
  accent?: boolean
  /** With `href` it moves to a More button, which a card without it doesn't have. */
  onTap?: () => void
  /** The record's page: the card becomes a real link to it, and `onTap` moves to a More button. */
  href?: string
  /** The record's name, for the More button's label. */
  name?: string
  ariaLabel?: string
  className?: string
  /** The row's id: inside a table with own columns, the card adds a line per extra column, and once the person chose
   *  the columns it shows them instead of `children` (title, status and amount first). */
  ownId?: string
  /** Before the body and above the card's link or tap layer, also once the person chose the columns (a tick box). */
  lead?: ReactNode
}

export default function MobileListCard({ children, accent, onTap, href, name, ariaLabel, className = '', ownId, lead }: MobileListCardProps) {
  const t = useTranslations('admin.kit')
  const extra = useOwnColumnLines(ownId)
  const own = useColumnCard(ownId)
  const labelId = useId()
  const prefersReduced = useReducedMotion()
  const base = `bg-surface-elevated rounded-xl shadow-sm border p-4 w-full text-start ${accent ? 'border-yellow-400 dark:border-yellow-600' : 'border-border-default'}`
  const press = prefersReduced ? undefined : { scale: 0.98 }
  const body = own ?? (
    <>
      {children}
      {extra}
    </>
  )
  const front = lead && (
    <div className="relative z-10 flex-shrink-0" onClick={e => e.stopPropagation()}>
      {lead}
    </div>
  )

  if (href)
    return (
      <motion.div whileTap={press} transition={{ duration: 0.12 }} data-list-card="" className={`relative ${base} ${className}`}>
        <div className="flex items-start gap-2">
          {front}
          <div className="min-w-0 flex-1">{body}</div>
          {onTap && <span className="w-7 flex-shrink-0" aria-hidden="true" />}
        </div>
        {/* Stretched over the card; the More button sits above it, so nothing interactive is nested. */}
        <Link href={href} aria-label={ariaLabel} className="absolute inset-0 rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500" />
        {onTap && (
          <button
            type="button"
            onClick={onTap}
            aria-haspopup="dialog"
            data-list-more=""
            aria-label={name ? t('actions.moreFor', { name }) : t('actions.more')}
            className="absolute end-1 top-1 z-10 flex h-11 w-11 items-center justify-center rounded-lg text-foreground-muted hover:bg-surface-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500"
          >
            <MoreHorizontal className="h-5 w-5" aria-hidden="true" />
          </button>
        )}
      </motion.div>
    )

  // The person's columns ("more") or a lead bring a button of their own: a tap layer under it instead of one big button.
  if (own || lead)
    return (
      <motion.div whileTap={press} transition={{ duration: 0.12 }} data-list-card="" onClick={onTap} className={`relative ${base} ${className}`}>
        <div className="flex items-start gap-2">
          {front}
          <div id={labelId} className="min-w-0 flex-1">
            {body}
          </div>
          {onTap && <ChevronRight className="flex-shrink-0 w-5 h-5 text-foreground-muted mt-0.5" aria-hidden="true" />}
        </div>
        {onTap && (
          <button
            type="button"
            aria-label={ariaLabel}
            aria-labelledby={ariaLabel ? undefined : labelId}
            aria-haspopup="dialog"
            className="absolute inset-0 rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500"
          />
        )}
      </motion.div>
    )

  return (
    <motion.button
      type="button"
      onClick={onTap}
      aria-label={ariaLabel}
      aria-haspopup="dialog"
      whileTap={press}
      transition={{ duration: 0.12 }}
      data-list-card=""
      className={`${base} ${className}`}
    >
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          {children}
          {extra}
        </div>
        <ChevronRight className="flex-shrink-0 w-5 h-5 text-foreground-muted mt-0.5" aria-hidden="true" />
      </div>
    </motion.button>
  )
}
