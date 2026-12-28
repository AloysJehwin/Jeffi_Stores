'use client'

import type { ReactNode } from 'react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { motion, useReducedMotion } from 'motion/react'
import { ChevronRight, MoreHorizontal } from 'lucide-react'
import { useOwnColumnLines } from '@/components/admin/kit/own-columns'

interface MobileListCardProps {
  children: ReactNode
  accent?: boolean
  onTap: () => void
  /** The record's page: the card becomes a real link to it, and `onTap` moves to a More button. */
  href?: string
  /** The record's name, for the More button's label. */
  name?: string
  ariaLabel?: string
  className?: string
  /** The row's id: inside a table with own columns, the card adds a line per extra column. */
  ownId?: string
}

export default function MobileListCard({ children, accent, onTap, href, name, ariaLabel, className = '', ownId }: MobileListCardProps) {
  const t = useTranslations('admin.kit')
  const extra = useOwnColumnLines(ownId)
  const prefersReduced = useReducedMotion()
  const base = `bg-surface-elevated rounded-xl shadow-sm border p-4 w-full text-start ${accent ? 'border-yellow-400 dark:border-yellow-600' : 'border-border-default'}`
  const press = prefersReduced ? undefined : { scale: 0.98 }

  if (href)
    return (
      <motion.div whileTap={press} transition={{ duration: 0.12 }} data-list-card="" className={`relative ${base} ${className}`}>
        <div className="flex items-start gap-2">
          <div className="min-w-0 flex-1">
            {children}
            {extra}
          </div>
          <span className="w-7 flex-shrink-0" aria-hidden="true" />
        </div>
        {/* Stretched over the card; the More button sits above it, so nothing interactive is nested. */}
        <Link href={href} aria-label={ariaLabel} className="absolute inset-0 rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500" />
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
