'use client'

import type { ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { LookIcon, LookNote, NoSlot, useOwnCard, valueSize, valueStyle } from '@controller/components/controller/own-card'

// The console's own cards on its server pages (EcomUI re-exports the hero, plan mix, side card and box). In an area each draws the name,
// note, size, colour and tint chosen for it.

// Two tiles a row on a phone; four from sm (three when there are 3, 5 or 6).
const tileCols = (n: number) => (n <= 2 ? 'grid-cols-2' : n === 4 ? 'grid-cols-2 sm:grid-cols-4' : 'grid-cols-2 sm:grid-cols-3')

// Headline stat card: one highlighted value and a few tiles.
export function EcomHero({
  label,
  value,
  tiles,
  note,
  chart,
}: {
  label: string
  value: string
  /** A tile's hint is a small line under its label, e.g. the sales in other currencies beside a rupee total. */
  tiles: { value: string | number; label: string; hint?: string }[]
  /** Small muted line under the value (e.g. why a figure is unavailable). */
  note?: string
  /** Drawn between the headline and the tiles. */
  chart?: ReactNode
}) {
  const { look, attrs } = useOwnCard()
  return (
    <div {...attrs} className="bg-surface-elevated rounded-xl border border-accent-500/50 p-4 sm:p-5 flex flex-col justify-between lg:min-h-[14rem] min-w-0">
      <div className="min-w-0">
        <p className="text-xs text-foreground-muted uppercase tracking-wide font-medium">
          <LookIcon look={look} />
          {label}
          <LookNote look={look} />
        </p>
        <p className={`${valueSize(look, 'text-2xl sm:text-3xl', 'text-xl', 'text-3xl sm:text-4xl')} font-bold text-accent-500 tabular-nums mt-1 break-words`} style={valueStyle(look)}>{value}</p>
        {note && !look?.hideSub && <p className="text-xs text-foreground-muted mt-1">{note}</p>}
      </div>
      {chart && <div className="mt-4 min-w-0">{chart}</div>}
      <div className={`grid ${tileCols(tiles.length)} gap-2 sm:gap-3 mt-4`}>
        {tiles.map((t, i) => (
          <div key={i} className="rounded-lg bg-surface-secondary px-2.5 py-2 sm:px-3 sm:py-2.5 min-w-0">
            <p className="text-base sm:text-xl font-bold leading-tight tabular-nums text-foreground truncate" title={String(t.value)}>{t.value}</p>
            <p className="text-[11px] sm:text-xs text-foreground-muted mt-1 truncate" title={t.label}>{t.label}</p>
            {t.hint && <p className="text-[11px] text-foreground-muted mt-0.5 truncate" title={t.hint}>{t.hint}</p>}
          </div>
        ))}
      </div>
      {look?.after}
    </div>
  )
}

// Plan-mix horizontal bar (hand-rolled, no chart lib — matches house style).
export function PlanMixChart({ mix, title }: { mix: { plan: string; count: number }[]; title?: string }) {
  const t = useTranslations('controller.console')
  const { look, attrs } = useOwnCard()
  const total = mix.reduce((s, m) => s + m.count, 0) || 1
  const colors: Record<string, string> = {
    starter: 'bg-teal-500',
    basic: 'bg-sky-500',
    growth: 'bg-emerald-500',
    pro: 'bg-violet-500',
    enterprise: 'bg-amber-500',
  }
  return (
    <div {...attrs} className="bg-surface-elevated rounded-xl border border-border-default p-4 sm:p-5 lg:min-h-[14rem] flex flex-col min-w-0">
      <p className="text-sm font-semibold uppercase tracking-wide text-foreground mb-4">
        {title ?? t('tenants.planMix.title')}
        <LookNote look={look} />
      </p>
      <div className="flex-1 flex flex-col justify-center gap-3">
        {mix.length === 0 && <p className="text-sm text-foreground-muted">{t('tenants.planMix.empty')}</p>}
        {mix.map(m => (
          <div key={m.plan}>
            <div className="flex justify-between text-xs mb-1">
              <span className="min-w-0 break-words capitalize text-foreground-secondary">{m.plan}</span>
              <span className="text-foreground-muted">{m.count}</span>
            </div>
            <div className="h-2.5 rounded-full bg-surface-secondary overflow-hidden">
              <div
                className={`h-full rounded-full ${colors[m.plan] || 'bg-foreground-muted'}`}
                style={{ width: `${(m.count / total) * 100}%` }}
              />
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

/** Side card of label/value rows next to an EcomHero. */
export function EcomStatCard({
  title,
  rows,
  note,
}: {
  title: string
  rows: { label: string; value: string | number; tone?: string }[]
  note?: string
}) {
  const { look, attrs } = useOwnCard()
  return (
    <div {...attrs} className="bg-surface-elevated rounded-xl border border-border-default p-4 sm:p-5 lg:min-h-[14rem] flex flex-col min-w-0">
      <p className="text-sm font-semibold uppercase tracking-wide text-foreground mb-3">
        {title}
        <LookNote look={look} />
      </p>
      <div className="flex-1 flex flex-col justify-center divide-y divide-border-default/60">
        {rows.map(r => (
          <div key={r.label} className="flex items-center justify-between gap-3 py-2">
            <span className="text-sm text-foreground-muted min-w-0 truncate" title={r.label}>{r.label}</span>
            <span className={`text-sm font-semibold tabular-nums shrink-0 ${r.tone || 'text-foreground'}`}>{r.value}</span>
          </div>
        ))}
      </div>
      {note && <p className="text-xs text-foreground-muted mt-3">{note}</p>}
    </div>
  )
}

/** A text box beside a hero (what a figure means, why one is missing). */
export function EcomNoteCard({ title, children }: { title: string; children: ReactNode }) {
  const { look, attrs } = useOwnCard()
  return (
    <div {...attrs} className="bg-surface-elevated rounded-xl border border-border-default p-4 sm:p-5 lg:min-h-[14rem] flex flex-col justify-center min-w-0">
      <p className="text-sm font-semibold uppercase tracking-wide text-foreground mb-2">
        {title}
        <LookNote look={look} />
      </p>
      {children}
    </div>
  )
}

/** One figure of a store's detail header, two a row on a phone. */
export function DetailTile({ label, value, sub }: { label: string; value: ReactNode; sub?: ReactNode }) {
  const { look, attrs } = useOwnCard()
  return (
    <div {...attrs} className="rounded-xl border border-border-default bg-surface-elevated px-3 py-2.5 min-w-0">
      <p className="text-[11px] uppercase tracking-wide text-foreground-muted font-medium truncate" title={label}>
        <LookIcon look={look} />
        {label}
        <LookNote look={look} />
      </p>
      <div className={`mt-1 ${valueSize(look, 'text-base sm:text-lg', 'text-sm', 'text-xl sm:text-2xl')} font-bold text-foreground tabular-nums leading-tight break-words`} style={valueStyle(look)}>{value}</div>
      {sub && !look?.hideSub && <p className="text-[11px] text-foreground-muted mt-0.5 break-words">{sub}</p>}
      {look?.after}
    </div>
  )
}

/** A money figure on a store's billing page; `tone` colours the value. */
export function BillingTile({ label, value, tone = 'text-foreground' }: { label: string; value: string; tone?: string }) {
  const { look, attrs } = useOwnCard()
  return (
    <div {...attrs} className="rounded-xl border border-border-default bg-surface-elevated px-3 py-2.5 sm:p-4 min-w-0">
      <div className="text-[11px] sm:text-xs text-foreground-muted uppercase tracking-wide font-medium truncate" title={label}>
        <LookIcon look={look} />
        {label}
        <LookNote look={look} />
      </div>
      <div className={`${valueSize(look, 'text-base sm:text-xl', 'text-sm', 'text-xl sm:text-2xl')} font-bold tabular-nums break-words ${tone}`} style={valueStyle(look)}>{value}</div>
      {look?.after}
    </div>
  )
}

/** A money figure on a store's Commerce tab; `tone` marks the balance good or bad. */
export function MoneyStat({ label, value, tone }: { label: string; value: string; tone?: 'good' | 'bad' }) {
  const { look, attrs } = useOwnCard()
  return (
    <div {...attrs} className="rounded-lg border border-border-default bg-surface-secondary px-3 py-2.5 sm:px-4 sm:py-3 min-w-0">
      <div className="text-[11px] sm:text-xs uppercase tracking-wide text-foreground-muted truncate" title={label}>
        <LookIcon look={look} />
        {label}
        <LookNote look={look} />
      </div>
      <div
        className={`${valueSize(look, 'text-base sm:text-lg', 'text-sm', 'text-xl sm:text-2xl')} font-semibold mt-0.5 tabular-nums break-words ${
          tone === 'good' ? 'text-green-600 dark:text-green-400' : tone === 'bad' ? 'text-red-600 dark:text-red-400' : 'text-foreground'
        }`}
        style={valueStyle(look)}
      >
        {value}
      </div>
      {look?.after}
    </div>
  )
}

/** A titled box of a store's pages (EcomUI's Section). */
export function EcomSection({ title, action, children, className = '' }: { title: string; action?: ReactNode; children: ReactNode; className?: string }) {
  const { look, attrs } = useOwnCard()
  return (
    <section {...attrs} data-card="" className={`rounded-xl border border-border-default p-4 sm:p-5 bg-surface-elevated min-w-0 ${className}`}>
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 mb-4">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-foreground">
          <LookIcon look={look} />
          {title}
          <LookNote look={look} />
        </h2>
        {action}
      </div>
      <NoSlot>{children}</NoSlot>
      {look?.after}
    </section>
  )
}
