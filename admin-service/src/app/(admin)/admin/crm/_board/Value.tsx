'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { ExportButton } from '@/components/admin/export/ExportButton'
import type { TopCustomer } from '@/lib/crm/overview'
import type { Period } from '@/lib/overview/period'
import type { CrmInsights } from '@/lib/shared/crm-insights-shared'
import { AdminLink, Avatar, BoardCard, EmptyNote, Meter, SERIES, ScorePill, accent, sum, useBoardFormats } from './ui'
import type { CrmSnapshot } from './data'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'

const SHOWN = 6
// Where crm-insights-sql.ts cuts the lifetime value bands, in the store's own currency.
const BAND_EDGES = [1000, 5000, 25000, 100000]

/** The period's biggest spenders, each bar against the top one. */
export function TopCustomers({ rows, period, className = '' }: { rows: TopCustomer[]; period: Period; className?: string }) {
  const { inrShort, num } = useBoardFormats()
  const t = useTranslations('admin.customers')
  const [all, setAll] = useState(false)
  const max = Math.max(1, ...rows.map(r => r.revenue))
  const shown = all ? rows : rows.slice(0, SHOWN)
  const cols = 'grid grid-cols-[1.25rem_minmax(0,1fr)_auto] items-center gap-x-3 sm:grid-cols-[1.25rem_minmax(0,1.5fr)_minmax(0,1fr)_4rem_2.75rem]'
  return (
    <BoardCard title={t('crmBoard.top.title')} hint={t('crmBoard.top.hint')} action={<ExportButton exportKey="crm.top-customers" range={period} />} className={className}>
      {!rows.length ? (
        <EmptyNote>{t('crmBoard.top.empty')}</EmptyNote>
      ) : (
        <>
          <div className={`${cols} pb-1.5 text-[11px] text-foreground-muted`}>
            <span>#</span>
            <span>{t('crmBoard.top.customer')}</span>
            <span className="text-right sm:text-left">{t('crmBoard.top.spent')}</span>
            <span className="hidden text-right sm:block">{t('crmBoard.top.lifetime')}</span>
            <span className="hidden text-right sm:block">{t('crmBoard.top.health')}</span>
          </div>
          <ol>
            {shown.map((c, i) => (
              <li key={c.id}>
                <AdminLink href={`/admin/customers/${c.id}`} className={`${cols} -mx-2 rounded-lg px-2 py-2 transition-colors hover:bg-surface-secondary`}>
                  <span className="text-xs font-semibold tabular-nums text-foreground-muted">{i + 1}</span>
                  <span className="flex min-w-0 items-center gap-2.5">
                    <Avatar name={c.name} size={30} />
                    <span className="min-w-0">
                      <span title={c.name} className="block truncate text-[13px] font-medium text-foreground">{c.name}</span>
                      <span className="block truncate text-[11px] text-foreground-muted">{t('crmBoard.top.orders', { count: c.orders, n: num(c.orders) })}</span>
                    </span>
                  </span>
                  <span className="min-w-0 text-right sm:text-left">
                    <span className="block text-xs font-semibold tabular-nums text-foreground">{inrShort(c.revenue)}</span>
                    <Meter value={c.revenue / max} color={accent(500)} className="mt-1 hidden sm:block" />
                  </span>
                  <span className="hidden text-right text-xs tabular-nums text-foreground-secondary sm:block">{inrShort(c.ltv)}</span>
                  <span className="hidden justify-end sm:flex">
                    <ScorePill score={c.healthScore} />
                  </span>
                </AdminLink>
              </li>
            ))}
          </ol>
          {rows.length > SHOWN && (
            <button type="button" onClick={() => setAll(a => !a)} className="mt-1 self-start text-xs font-medium text-accent-600 hover:text-accent-500">
              {all ? t('crmBoard.attention.less') : t('crm.common.more', { n: rows.length - SHOWN })}
            </button>
          )}
        </>
      )}
    </BoardCard>
  )
}

const BANDS = ['b0_20', 'b20_40', 'b40_60', 'b60_80', 'b80_100'] as const
const BAND_COLOR = [SERIES.bad, SERIES.bad, SERIES.warn, SERIES.returning, SERIES.returning]
const FACTORS = ['recency', 'frequency', 'monetary', 'engagement', 'satisfaction'] as const

/** Health scores in five bands, and the average of each factor behind them. */
export function HealthCard({ health, factors, className = '' }: { health: CrmSnapshot['health']; factors: CrmInsights['health'] | null; className?: string }) {
  const { num } = useBoardFormats()
  const t = useTranslations('admin.customers')
  const d = health.distribution
  const counts = BANDS.map(b => d[b])
  const max = Math.max(1, ...counts)
  const scored = sum(counts)
  // i18n-keys: admin.customers.crmBoard.health.factor.*
  const factor = (f: (typeof FACTORS)[number]) => t(`crmBoard.health.factor.${f}`)
  return (
    <BoardCard title={t('crmBoard.health.title')} hint={t('crmBoard.health.hint', { n: num(scored) })} now className={className}>
      {!scored ? (
        <EmptyNote>{t('crmBoard.health.empty')}</EmptyNote>
      ) : (
        <div className="flex h-28 items-end gap-2">
          {counts.map((n, i) => (
            <div key={BANDS[i]} className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1">
              <span className="text-[11px] font-semibold tabular-nums text-foreground">{num(n)}</span>
              <div className="w-full rounded-t-md" style={{ height: `${(n / max) * 70}%`, minHeight: n ? 3 : 1, background: n ? BAND_COLOR[i] : 'var(--color-border)' }} />
              <span className="text-[10px] tabular-nums text-foreground-muted">{i * 20}–{i * 20 + 20}</span>
            </div>
          ))}
        </div>
      )}
      {d.unscored > 0 && <p className="mt-2 text-[11px] text-foreground-muted">{t('crmBoard.health.unscored', { n: num(d.unscored) })}</p>}
      {factors && factors.scored > 0 && (
        <div className="mt-4 space-y-2 border-t border-border-default pt-4">
          <p className="text-[11px] font-medium text-foreground-secondary">{t('crmBoard.health.drivers')}</p>
          {FACTORS.map(f => {
            const v = factors[f]
            return (
              <div key={f} className="grid grid-cols-[6.5rem_minmax(0,1fr)_2rem] items-center gap-2 text-[11px]">
                <span className="truncate text-foreground-muted">{factor(f)}</span>
                <Meter value={(v ?? 0) / 100} color={v == null ? SERIES.muted : v < 40 ? SERIES.bad : v < 60 ? SERIES.warn : SERIES.returning} />
                <span className="text-right font-semibold tabular-nums text-foreground">{v == null ? '-' : Math.round(v)}</span>
              </div>
            )
          })}
        </div>
      )}
    </BoardCard>
  )
}

/** How lifetime value is spread across customers. */
export function ValueSpread({ economics, className = '' }: { economics: CrmInsights['economics'] | null; className?: string }) {
  const { inrShort, num } = useBoardFormats()
  const t = useTranslations('admin.customers')
  // India's band names are its own texts; abroad they are built from the edges in the store's currency.
  const india = useStoreIsIndia()
  const band = (i: number) =>
    i === 0
      ? t('crmBoard.abroad.bandUnder', { amount: inrShort(BAND_EDGES[0]) })
      : i >= BAND_EDGES.length
        ? t('crmBoard.abroad.bandOver', { amount: inrShort(BAND_EDGES[BAND_EDGES.length - 1]) })
        : t('crmBoard.abroad.bandBetween', { from: inrShort(BAND_EDGES[i - 1]), to: inrShort(BAND_EDGES[i]) })
  const buckets = economics?.buckets ?? []
  const max = Math.max(1, ...buckets.map(b => b.count))
  const total = sum(buckets.map(b => b.count))
  return (
    <BoardCard title={t('crmBoard.spread.title')} hint={t('crmBoard.spread.hint')} now className={className}>
      {!total ? (
        <EmptyNote>{t('crmBoard.spread.empty')}</EmptyNote>
      ) : (
        <div className="space-y-2.5">
          {buckets.map((b, i) => (
            <div key={i} className="grid grid-cols-[5.5rem_minmax(0,1fr)_2.5rem] items-center gap-2 text-[11px]">
              {/* i18n-keys: admin.customers.crmBoard.spread.band.* */}
              <span className="truncate text-foreground-muted">{india ? t(`crmBoard.spread.band.${i}`) : band(i)}</span>
              <div className="h-3 overflow-hidden rounded-r-md">
                <div className="h-full rounded-r-md" style={{ width: `${Math.max(b.count ? 3 : 0, (b.count / max) * 100)}%`, background: accent(400 + i * 100 > 800 ? 800 : 400 + i * 100) }} />
              </div>
              <span className="text-right font-semibold tabular-nums text-foreground">{num(b.count)}</span>
            </div>
          ))}
        </div>
      )}
      {economics && economics.totalValue > 0 && (
        <p className="mt-auto pt-4 text-[11px] text-foreground-muted">
          {t('crmBoard.spread.summary', { share: Math.round((economics.topDecileValue / economics.totalValue) * 100), total: inrShort(economics.totalValue) })}
        </p>
      )}
    </BoardCard>
  )
}
