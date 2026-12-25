'use client'

import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { DeltaChip, Sparkline } from '@/components/admin/dashboard'
import { CARD_SHADOW } from '@/components/admin/dashboard/viz'
import { LookNote, iconOf, useOwnCard, valueSize, valueStyle } from '@controller/components/controller/own-card'
import { asPct } from './palette'

const SHELL = `min-w-0 rounded-2xl bg-surface-elevated p-4 sm:p-5 ${CARD_SHADOW} h-full`

/** The admin dashboard's KPI card: value, change against the previous period and a sparkline. `delta` is a
 *  fraction; leave it undefined for a point-in-time figure, which shows `sub` instead. In an area it draws the look
 *  chosen for it. */
export function KpiCard({
  label,
  value,
  delta,
  invert,
  spark,
  sub,
  href,
}: {
  label: string
  value: string
  delta?: number | null
  invert?: boolean
  spark?: number[]
  sub?: string
  href?: string
}) {
  const t = useTranslations('controller.console')
  const { look, attrs } = useOwnCard()
  const { style, ...name } = attrs
  if (look?.hideDelta) delta = undefined
  const line = look?.hideSub ? undefined : (sub ?? (delta !== undefined ? t('overview.vsPrevious') : undefined))
  const icon = iconOf(look)
  href = look?.href ?? href
  const body = (
    <div className="flex items-end justify-between gap-2">
      <div className="min-w-0">
        <p className="text-xs font-medium text-foreground-muted break-words">
          {icon && <span className="me-1 inline-flex align-middle [&_svg]:h-3.5 [&_svg]:w-3.5">{icon}</span>}
          {label}
          <LookNote look={look} />
        </p>
        <p className={`mt-1 font-semibold tracking-tight tabular-nums text-foreground [overflow-wrap:anywhere] ${valueSize(look, 'text-[22px] leading-8 sm:text-[28px]', 'text-lg leading-7', 'text-[28px] leading-9 sm:text-4xl sm:leading-10')}`} style={valueStyle(look)}>
          {value}
        </p>
        {(delta !== undefined || line) && (
          <p className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] text-foreground-muted">
            {delta !== undefined && <DeltaChip value={asPct(delta)} invert={invert} />}
            {line && <span>{line}</span>}
          </p>
        )}
        {look?.after}
      </div>
      {spark && spark.length > 1 && <Sparkline values={spark} width={96} height={32} ariaLabel={t('overview.trend', { label })} className="hidden shrink-0 sm:block" />}
    </div>
  )
  return href ? (
    <Link href={href} aria-label={label} {...name} className="block rounded-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500">
      <section className={`${SHELL} transition-transform duration-200 hover:-translate-y-0.5`} style={style}>{body}</section>
    </Link>
  ) : (
    <section {...name} className={SHELL} style={style}>{body}</section>
  )
}
