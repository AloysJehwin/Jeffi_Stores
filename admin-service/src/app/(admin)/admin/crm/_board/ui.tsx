'use client'

import Link from 'next/link'
import { useMemo, type ComponentProps, type ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { DEFAULT_CURRENCY } from '@jeffi/i18n'
import { DashCard } from '@/components/admin/dashboard'
import { count, money } from '@/components/admin/kit/core'
import { ap } from '@/lib/shared/admin-path'
import { useAdminHost } from '@/contexts/AdminHostContext'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'

// Shared pieces of the CRM board: card shell, section headings, colours and number formats.

export type BoardT = ReturnType<typeof useTranslations<'admin.customers'>>

// Explicit rgb: Tailwind bg/text tokens drop an /opacity modifier, and these also feed SVG fills.
export const STAGE_COLOR = {
  lead: 'rgb(148 163 184)',
  first: 'rgb(14 165 233)',
  returning: 'rgb(16 185 129)',
  loyal: 'rgb(139 92 246)',
  atRisk: 'rgb(245 158 11)',
  lapsed: 'rgb(244 63 94)',
} as const
export type Stage = keyof typeof STAGE_COLOR
export const STAGES: Stage[] = ['lead', 'first', 'returning', 'loyal', 'atRisk', 'lapsed']

export const SERIES = {
  newer: 'rgb(14 165 233)',
  returning: 'rgb(16 185 129)',
  warn: 'rgb(245 158 11)',
  bad: 'rgb(244 63 94)',
  muted: 'rgb(148 163 184)',
} as const

/** Tenant accent as a CSS colour, optionally translucent. */
export const accent = (shade = 600, alpha?: number) => (alpha == null ? `rgb(var(--c-accent-${shade}))` : `rgb(var(--c-accent-${shade}) / ${alpha})`)

/** Health score 0..100 to a red-amber-green colour. */
export const healthColor = (score: number) => (score < 40 ? SERIES.bad : score < 60 ? SERIES.warn : SERIES.returning)

export const inr = (v: number | null | undefined) => money(v)
const compactInr = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', notation: 'compact', minimumFractionDigits: 0, maximumFractionDigits: 1 })
export const inrShort = (v: number | null | undefined) => (v == null || !Number.isFinite(v) ? '-' : Math.abs(v) < 1000 ? money(v) : compactInr.format(v))
export const num = (v: number | null | undefined) => count(v)

type Fmt = (v: number | null | undefined) => string
/** The board's amounts and counts: India's helpers above as they are; abroad, the store's currency and grouping. */
export function useBoardFormats(): { inr: Fmt; inrShort: Fmt; num: Fmt } {
  const india = useStoreIsIndia()
  const f = useStoreFormatters()
  const currency = useStoreConfig().region?.currency || DEFAULT_CURRENCY
  return useMemo(() => {
    if (india) return { inr, inrShort, num }
    const ok = (v: number | null | undefined): v is number => v != null && Number.isFinite(v)
    const whole = (v: number) => f.money(v, { fractionDigits: 0 })
    return {
      inr: v => (ok(v) ? whole(v) : '-'),
      inrShort: v => (!ok(v) ? '-' : Math.abs(v) < 1000 ? whole(v) : f.number(v, { style: 'currency', currency, notation: 'compact', minimumFractionDigits: 0, maximumFractionDigits: 1 })),
      num: v => (ok(v) ? f.number(Math.round(v)) : '-'),
    }
  }, [india, f, currency])
}
/** 0..1 ratio as a whole percent. */
export const pctOf = (v: number | null | undefined) => (v == null || !Number.isFinite(v) ? '-' : `${Math.round(v * 100)}%`)
/** Percent change for DeltaChip; null when there is nothing to compare with. */
export const deltaPct = (cur: number | null | undefined, prev: number | null | undefined) =>
  cur == null || prev == null || !prev ? null : ((cur - prev) / Math.abs(prev)) * 100
export const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0)

/** A labelled block of cards. `now` marks a snapshot that ignores the period. */
export function BoardSection({ title, hint, now, action, children }: { title: string; hint?: string; now?: boolean; action?: ReactNode; children: ReactNode }) {
  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <h2 className="text-[15px] font-semibold tracking-[-0.01em] text-foreground">
          {title}
          {hint && <span className="ms-2 text-[11px] font-normal text-foreground-muted">{hint}</span>}
          {now && <NowTag />}
        </h2>
        {action}
      </div>
      {children}
    </section>
  )
}

export function NowTag() {
  const t = useTranslations('admin.customers')
  return <span className="ms-1.5 rounded-full border border-border-default px-1.5 py-px align-middle text-[10px] font-normal text-foreground-muted">{t('crmBoard.now')}</span>
}

/** The board's card: the dashboard's elevated shell with a title, hint and action. */
export function BoardCard({ title, hint, now, action, className = '', children }: { title?: ReactNode; hint?: ReactNode; now?: boolean; action?: ReactNode; className?: string; children: ReactNode }) {
  return (
    <DashCard
      title={title ? <>{title}{now && <NowTag />}</> : undefined}
      hint={hint}
      action={action}
      className={`flex flex-col ${className}`}
    >
      {children}
    </DashCard>
  )
}

/** next/link for an /admin path, rewritten for the host the shell was rendered on so server and client agree. */
export function AdminLink({ href, ...rest }: Omit<ComponentProps<typeof Link>, 'href'> & { href: string }) {
  const host = useAdminHost()
  return <Link href={ap(href, host || undefined)} {...rest} />
}

/** Small "see all" link for a card's corner. */
export function CardLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <AdminLink href={href} className="inline-flex items-center whitespace-nowrap rounded-md px-1.5 py-0.5 text-[11px] font-medium text-accent-600 hover:bg-surface-secondary hover:text-accent-500 transition-colors">
      {children}
    </AdminLink>
  )
}

export function EmptyNote({ children }: { children: ReactNode }) {
  return <p className="py-8 text-center text-xs text-foreground-muted">{children}</p>
}

const AVATAR_TINTS = [SERIES.newer, SERIES.returning, STAGE_COLOR.loyal, SERIES.warn, SERIES.bad, 'rgb(20 184 166)']

/** Initials on a soft tint picked from the name, so the same customer keeps a colour. */
export function Avatar({ name, size = 32 }: { name: string; size?: number }) {
  const parts = name.trim().split(/[\s@._-]+/).filter(Boolean)
  const initials = ((parts[0]?.[0] ?? '?') + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase()
  let h = 0
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) >>> 0
  const tint = AVATAR_TINTS[h % AVATAR_TINTS.length]
  return (
    <span
      aria-hidden="true"
      className="inline-flex shrink-0 items-center justify-center rounded-full font-semibold"
      style={{ width: size, height: size, fontSize: Math.round(size * 0.36), color: tint, background: tint.replace(')', ' / 0.14)') }}
    >
      {initials}
    </span>
  )
}

/** A thin horizontal meter (0..1) in a given colour. */
export function Meter({ value, color, thick, className = '' }: { value: number; color: string; thick?: boolean; className?: string }) {
  return (
    <div className={`overflow-hidden rounded-full bg-surface-secondary ${thick ? 'h-2' : 'h-1.5'} ${className}`}>
      <div className="h-full rounded-full" style={{ width: `${Math.max(value > 0 ? 3 : 0, Math.min(100, value * 100))}%`, background: color }} />
    </div>
  )
}

/** "3d ago" from an ISO time, in the reader's language. */
export function useAgo() {
  const t = useTranslations('admin.customers')
  return (iso: string | null | undefined) => {
    if (!iso) return '-'
    const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000)
    if (s < 60) return t('crm.ago.seconds', { n: Math.floor(s) })
    if (s < 3600) return t('crm.ago.minutes', { n: Math.floor(s / 60) })
    if (s < 86400) return t('crm.ago.hours', { n: Math.floor(s / 3600) })
    return t('crm.ago.days', { n: Math.floor(s / 86400) })
  }
}

export const SEVERITY_COLOR = { high: SERIES.bad, medium: SERIES.warn, low: SERIES.muted } as const

/** A customer line: avatar, name and a detail, with a value on the right. */
export function PersonRow({ id, name, detail, right }: { id: string; name: string; detail?: ReactNode; right?: ReactNode }) {
  return (
    <AdminLink href={`/admin/customers/${id}`} className="-mx-2 flex items-center gap-3 rounded-lg px-2 py-2 transition-colors hover:bg-surface-secondary">
      <Avatar name={name} />
      <span className="min-w-0 flex-1">
        <span title={name} className="block truncate text-[13px] font-medium text-foreground">{name}</span>
        {detail && <span className="block truncate text-[11px] text-foreground-muted">{detail}</span>}
      </span>
      {right && <span className="shrink-0 text-end text-xs tabular-nums">{right}</span>}
    </AdminLink>
  )
}

/** Health score pill in its band colour. */
export function ScorePill({ score }: { score: number | null | undefined }) {
  if (score == null) return <span className="text-[11px] text-foreground-muted">-</span>
  const c = healthColor(score)
  return (
    <span className="inline-flex min-w-[2rem] justify-center rounded-full px-1.5 py-0.5 text-[11px] font-semibold tabular-nums" style={{ color: c, background: c.replace(')', ' / 0.12)') }}>
      {score}
    </span>
  )
}

/** A quiet figure: label over a value with an optional note. */
export function Figure({ label, value, note, tone }: { label: string; value: string; note?: string; tone?: string }) {
  return (
    <div className="min-w-0">
      <p className="truncate text-[11px] text-foreground-muted" title={label}>{label}</p>
      <p className="mt-0.5 text-lg font-semibold leading-6 tabular-nums text-foreground" style={tone ? { color: tone } : undefined}>{value}</p>
      {note && <p className="truncate text-[11px] text-foreground-muted" title={note}>{note}</p>}
    </div>
  )
}

/** One bar split into coloured parts by value. */
export function SplitBar({ parts, className = 'h-2' }: { parts: { value: number; color: string; label?: string }[]; className?: string }) {
  const total = sum(parts.map(p => p.value))
  return (
    <div className={`flex gap-[2px] overflow-hidden rounded-full bg-surface-secondary ${className}`}>
      {total > 0 &&
        parts.filter(p => p.value > 0).map((p, i) => <div key={i} title={p.label} className="h-full first:rounded-s-full last:rounded-e-full" style={{ flex: `${p.value} 1 0px`, background: p.color }} />)}
    </div>
  )
}

/** Coloured dot + label + value, one legend row. */
export function LegendRow({ color, label, value, sub, onClick }: { color: string; label: string; value: string; sub?: string; onClick?: () => void }) {
  const inner = (
    <>
      <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: color }} />
      <span title={label} className="min-w-0 flex-1 truncate text-start text-foreground-secondary">{label}</span>
      <span className="font-semibold tabular-nums text-foreground">{value}</span>
      {sub && <span className="w-10 text-end tabular-nums text-foreground-muted">{sub}</span>}
    </>
  )
  // phone-controls: keep (also on the div; the button adds max-md:min-h-control)
  const cls = 'flex w-full items-center gap-2 rounded-md px-1.5 py-1 text-xs'
  return onClick ? (
    <button type="button" onClick={onClick} className={`${cls} hover:bg-surface-secondary transition-colors max-md:min-h-control`}>
      {inner}
    </button>
  ) : (
    <div className={cls}>{inner}</div>
  )
}
