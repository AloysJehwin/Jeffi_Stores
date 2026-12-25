'use client'

import { useState } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { DashCard, DeltaChip } from '@/components/admin/dashboard'
import { TIP_CLASS, useIndexNav } from '@/components/admin/dashboard/viz'
import { formatBucket } from '@/components/admin/kit/charts'
import { sizeOf, useOwnCard } from '@/components/admin/kit/own-card'
import type { CrmOverviewData, TrendRow } from '@/lib/crm/overview'
import { NowTag, SERIES, STAGES, STAGE_COLOR, deltaPct, sum, type Stage, useBoardFormats } from './ui'
import { buyersOf, lifecycle } from './data'

/** The page's focal card: who bought this period, and where the whole base sits in its lifecycle. */
export default function Hero({ data }: { data: CrmOverviewData }) {
  const { inrShort, num } = useBoardFormats()
  const t = useTranslations('admin.customers')
  const k = data.current
  const p = data.prior
  const stages = lifecycle(data.rfm, data.leads)
  const total = sum(STAGES.map(s => stages[s]))
  // The DashCard takes the slot; the rest of the look is drawn here. No link: the card has controls of its own.
  const { look, valueStyle, note } = useOwnCard()
  return (
    <DashCard className="overflow-hidden">
      <div className="grid gap-8 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        <div className="flex min-w-0 flex-col">
          <p className="text-xs font-medium text-foreground-muted">
            {t('crmBoard.hero.active')}
            {note}
          </p>
          <div className="mt-1.5 flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <span className={`${sizeOf(look, ['text-[30px]', 'text-[38px]', 'text-[46px]'])} font-semibold leading-none tracking-[-0.03em] tabular-nums text-foreground ${sizeOf(look, ['sm:text-[38px]', 'sm:text-[46px]', 'sm:text-[54px]'])}`} style={valueStyle}>{num(k.activeCustomers)}</span>
            {!look?.hideDelta && (
              <>
                <DeltaChip value={deltaPct(k.activeCustomers, p.activeCustomers)} />
                <span className="text-[11px] text-foreground-muted">{t('crmBoard.hero.before', { n: num(p.activeCustomers) })}</span>
              </>
            )}
          </div>
          {look?.after}
          {!look?.hideSub && (
            <p className="mt-2.5 text-xs text-foreground-secondary">
              {t('crmBoard.hero.summary', { orders: num(k.orders), revenue: inrShort(k.revenue), first: num(k.firstTimeBuyers) })}
            </p>
          )}
          <Lifecycle stages={stages} total={total} />
        </div>
        <BuyerBars rows={data.trend} bucket={data.bucket} />
      </div>
    </DashCard>
  )
}

function Lifecycle({ stages, total }: { stages: Record<Stage, number>; total: number }) {
  const { num } = useBoardFormats()
  const t = useTranslations('admin.customers')
  const [hot, setHot] = useState<Stage | null>(null)
  // i18n-keys: admin.customers.crmBoard.stage.*
  const name = (s: Stage) => t(`crmBoard.stage.${s}`)
  // i18n-keys: admin.customers.crmBoard.stageHint.*
  const hint = (s: Stage) => t(`crmBoard.stageHint.${s}`)
  const share = (n: number) => (total ? `${Math.round((n / total) * 100)}%` : '0%')
  return (
    <div className="mt-auto pt-7">
      <div className="mb-2.5 flex items-baseline justify-between gap-2">
        <p className="text-xs font-medium text-foreground">
          {t('crmBoard.hero.base')}
          <NowTag />
        </p>
        <p className="text-[11px] tabular-nums text-foreground-muted">{t('crmBoard.hero.baseTotal', { n: num(total) })}</p>
      </div>
      <div role="img" aria-label={STAGES.map(s => `${name(s)} ${num(stages[s])}`).join(', ')} className="flex h-4 gap-[3px] overflow-hidden rounded-full bg-surface-secondary">
        {total > 0 &&
          STAGES.filter(s => stages[s] > 0).map(s => (
            <div
              key={s}
              title={`${name(s)}: ${num(stages[s])}`}
              onPointerEnter={() => setHot(s)}
              onPointerLeave={() => setHot(null)}
              className="h-full transition-opacity duration-150 first:rounded-s-full last:rounded-e-full"
              style={{ flex: `${stages[s]} 1 0px`, minWidth: 6, background: STAGE_COLOR[s], opacity: hot && hot !== s ? 0.35 : 1 }}
            />
          ))}
      </div>
      <ul className="mt-3 grid grid-cols-1 gap-x-5 gap-y-0.5 sm:grid-cols-3 lg:grid-cols-1 xl:grid-cols-2">
        {STAGES.map(s => (
          <li
            key={s}
            title={hint(s)}
            onPointerEnter={() => setHot(s)}
            onPointerLeave={() => setHot(null)}
            className={`flex items-center gap-2 rounded-md px-1.5 py-1 text-xs transition-opacity -mx-1.5 ${hot && hot !== s ? 'opacity-50' : ''}`}
          >
            <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: STAGE_COLOR[s] }} />
            <span className="min-w-0 flex-1 truncate text-foreground-secondary">{name(s)}</span>
            <span className="font-semibold tabular-nums text-foreground">{num(stages[s])}</span>
            <span className="w-8 text-end text-[11px] tabular-nums text-foreground-muted">{share(stages[s])}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}

function BuyerBars({ rows, bucket }: { rows: TrendRow[]; bucket: CrmOverviewData['bucket'] }) {
  const { num } = useBoardFormats()
  const t = useTranslations('admin.customers')
  const tk = useTranslations('admin.kit')
  const locale = useLocale()
  const { idx, setIdx, onKeyDown } = useIndexNav(rows.length)
  const words = { locale, weekOf: (day: string) => tk('charts.weekOf', { day }) }
  const max = Math.max(1, ...rows.map(buyersOf))
  const newTotal = sum(rows.map(r => r.newBuyers))
  const backTotal = sum(rows.map(r => r.returningBuyers))
  const hot = idx != null ? rows[idx] : null
  const left = idx != null ? ((idx + 0.5) / rows.length) * 100 : 0
  const shift = left < 18 ? 'translate-x-0' : left > 82 ? '-translate-x-full' : '-translate-x-1/2'
  return (
    <div className="flex min-w-0 flex-col">
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
        <div>
          <p className="text-xs font-medium text-foreground">{t('crmBoard.hero.buyers')}</p>
          {/* i18n-keys: admin.customers.crmBoard.hero.per.* */}
          <p className="text-[11px] text-foreground-muted">{t(`crmBoard.hero.per.${bucket}`)}</p>
        </div>
        <div className="flex gap-4 text-[11px] text-foreground-muted">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full" style={{ background: SERIES.newer }} />
            {t('crmBoard.hero.firstTime')} <b className="font-semibold tabular-nums text-foreground">{num(newTotal)}</b>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full" style={{ background: SERIES.returning }} />
            {t('crmBoard.hero.returning')} <b className="font-semibold tabular-nums text-foreground">{num(backTotal)}</b>
          </span>
        </div>
      </div>
      {rows.length === 0 || newTotal + backTotal === 0 ? (
        <p className="flex flex-1 items-center justify-center py-12 text-xs text-foreground-muted">{t('crmBoard.hero.noBuyers')}</p>
      ) : (
        <div
          dir="ltr"
          className="relative mt-5 flex-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500 rounded-lg"
          tabIndex={0}
          role="group"
          aria-label={t('crmBoard.hero.buyersLabel', { n: rows.length })}
          onKeyDown={onKeyDown}
          onBlur={() => setIdx(null)}
          onPointerLeave={() => setIdx(null)}
        >
          <div className="relative flex h-44 items-end gap-[2px] border-b border-border-default sm:gap-1">
            <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 border-t border-dashed border-border-default" />
            <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-1/2 border-t border-dashed border-border-default" />
            <span aria-hidden="true" className="absolute end-0 top-0 -translate-y-full pb-0.5 text-[10px] tabular-nums text-foreground-muted">{num(max)}</span>
            {rows.map((r, i) => {
              const n = buyersOf(r)
              return (
                <div key={r.label} className="relative flex h-full min-w-0 flex-1 flex-col justify-end" onPointerEnter={() => setIdx(i)}>
                  <div
                    className="flex flex-col overflow-hidden rounded-t-[4px] transition-opacity duration-150"
                    style={{ height: `${(n / max) * 100}%`, minHeight: n ? 3 : 0, opacity: idx != null && idx !== i ? 0.4 : 1 }}
                  >
                    <div style={{ flex: `${r.returningBuyers} 1 0px`, background: SERIES.returning }} />
                    <div style={{ flex: `${r.newBuyers} 1 0px`, background: SERIES.newer }} />
                  </div>
                </div>
              )
            })}
          </div>
          <div className="mt-1.5 flex justify-between text-[10px] tabular-nums text-foreground-muted">
            <span>{formatBucket(rows[0].label, bucket, false, words)}</span>
            {rows.length > 2 && <span>{formatBucket(rows[Math.floor(rows.length / 2)].label, bucket, false, words)}</span>}
            <span>{formatBucket(rows[rows.length - 1].label, bucket, false, words)}</span>
          </div>
          {hot && (
            <div className={`${TIP_CLASS} top-2 ${shift}`} style={{ left: `${left}%` }}>
              <p className="mb-1 font-semibold">{formatBucket(hot.label, bucket, true, words)}</p>
              <TipRow color={SERIES.newer} label={t('crmBoard.hero.firstTime')} value={num(hot.newBuyers)} />
              <TipRow color={SERIES.returning} label={t('crmBoard.hero.returning')} value={num(hot.returningBuyers)} />
              <TipRow label={t('crmBoard.hero.orders')} value={num(hot.orders)} />
              <TipRow label={t('crmBoard.hero.signups')} value={num(hot.signups)} />
            </div>
          )}
        </div>
      )}
    </div>
  )
}

function TipRow({ color, label, value }: { color?: string; label: string; value: string }) {
  return (
    <p className="flex items-center gap-1.5">
      {color ? <span className="h-1.5 w-1.5 rounded-full" style={{ background: color }} /> : <span className="w-1.5" />}
      <span className="flex-1 opacity-75">{label}</span>
      <span className="font-semibold tabular-nums">{value}</span>
    </p>
  )
}
