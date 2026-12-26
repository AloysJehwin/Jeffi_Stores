'use client'

import Link from 'next/link'
import type { ReactNode } from 'react'
import AnchorLink from '@/components/admin/anchors/AnchorLink'
import { LookIcon, LookNote, NoSlot, useOwnCard, valueSize, valueStyle } from '@controller/components/controller/own-card'
import { StaggerItem } from '../../_ui/motion'

/** The console's card. `title` is its eyebrow heading; `action` sits on the heading's right (a link or button).
 *  `lift` rises under the pointer (not for cards that open dialogs); `zari` draws the gold thread along the top. */
export function Card({ title, action, children, className = '', lift = false, zari = false }: { title?: string; action?: ReactNode; children: ReactNode; className?: string; lift?: boolean; zari?: boolean }) {
  const { look, attrs } = useOwnCard()
  return (
    <section {...attrs} data-card="" data-anchor={title ? 'section' : undefined} className={`rounded-2xl border border-border-default bg-surface-elevated p-6 max-md:p-4 ${zari ? 'relative' : ''} ${lift ? 'ecom-lift' : ''} ${className}`}>
      {zari && <span aria-hidden className="ecom-zari absolute inset-x-6 -top-px block" />}
      {(title || action) && (
        <div className="group/anchor mb-4 flex flex-wrap items-center justify-between gap-2">
          {title && (
            <h2 className="min-w-0 break-words text-xs font-semibold text-foreground-muted uppercase tracking-widest">
              {title}
              <LookNote look={look} />
              <AnchorLink label={title} />
            </h2>
          )}
          {action}
        </div>
      )}
      <NoSlot>{children}</NoSlot>
    </section>
  )
}

export function Row({ label, value, mono = false }: { label: string; value: ReactNode; mono?: boolean }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 text-sm">
      <span className="min-w-0 break-words text-foreground-secondary">{label}</span>
      <span className={`ms-auto min-w-0 max-w-full break-words text-foreground text-end ${mono ? 'font-mono text-xs' : 'font-medium'}`}>{value}</span>
    </div>
  )
}

/** The console's one KPI tile (Overview, Ledger, Wallet): a label over a figure. The accent one carries the gold thread. */
export function StatTile({ label, value, accent = false, sub, className = '' }: { label: string; value: ReactNode; accent?: boolean; sub?: ReactNode; className?: string }) {
  const { look, attrs } = useOwnCard()
  const cls = `min-w-0 rounded-2xl border border-border-default bg-surface-elevated p-4 sm:p-5 ${accent ? 'relative' : ''} ${className}`
  const inner = (
    <>
      {accent && <span aria-hidden className="ecom-zari absolute inset-x-4 -top-px block" />}
      <div className="text-xs text-foreground-muted uppercase tracking-widest mb-2 break-words">
        <LookIcon look={look} />
        {label}
        <LookNote look={look} />
      </div>
      <div className={`font-display ${valueSize(look, 'text-base min-[400px]:text-lg sm:text-2xl 2xl:text-3xl', 'text-sm min-[400px]:text-base sm:text-xl', 'text-lg min-[400px]:text-xl sm:text-3xl 2xl:text-4xl')} font-black tabular-nums [overflow-wrap:anywhere] ${accent ? 'ecom-accent-text' : 'text-foreground'}`} style={valueStyle(look)}>
        {value}
      </div>
      {sub && !look?.hideSub && <div className="mt-1 break-words text-xs text-foreground-muted">{sub}</div>}
      {look?.after}
    </>
  )
  return look?.href ? (
    <Link href={look.href} {...attrs} className={`block ${cls}`}>
      {inner}
    </Link>
  ) : (
    <div {...attrs} className={cls}>
      {inner}
    </div>
  )
}

/** A StatTile as one item of a staggered row: the area child that carries the tile's name. */
export function StaggerStat({ label, value, accent, sub }: { label: string; value: ReactNode; accent?: boolean; sub?: ReactNode }) {
  return (
    <StaggerItem className="min-w-0">
      <StatTile className="h-full" label={label} value={value} accent={accent} sub={sub} />
    </StaggerItem>
  )
}
