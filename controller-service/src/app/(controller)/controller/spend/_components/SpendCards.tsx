import { useTranslations } from 'next-intl'
import { DashCard, DeltaChip, MetricList } from '@/components/admin/dashboard'
import { DonutSplit, RankedBars, TrendChart, type SeriesDef } from '@/components/admin/kit/charts'
import { numStr, rsCompact } from '@/components/admin/kit/format'
import { codeLabel } from '@/lib/i18n/code-label'
import { SPEND_CATEGORIES, SPEND_GAP_CATEGORIES, type SpendCategory, type SpendItem } from '@controller/lib/overviews/tenant-spend-types'
import type { TenantSpend } from '@controller/lib/overviews/tenant-spend'
import type { TenantSpendView, spendTotals } from '@controller/lib/overviews/tenant-spend-view'
import { EcomHero } from '@controller/components/admin/ecom/EcomUI'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'
import { KpiCard } from '../../_components/overview/KpiCard'
import { SERIES_COLORS, asPct } from '../../_components/overview/palette'
import { BasisBadge } from '../../billing/_components/profitability/SpendCards'
import { inr, pctOf } from '../../billing/_components/profitability/palette'
import { capabilityText, itemHint, itemText, seriesText, serviceText } from './labels'
import { CATEGORY_COLOR, categoryText } from './palette'

type Totals = ReturnType<typeof spendTotals>

const th = 'pb-2 text-start text-[11px] font-medium uppercase tracking-wide text-foreground-muted'
const td = 'py-2 text-sm tabular-nums text-foreground'
const muted = (s: string) => <p className="py-8 text-center text-xs text-foreground-muted">{s}</p>

// ── List page ────────────────────────────────────────────────────────────────

/** The period's spend for every store, what no store explains, and how each amount is known. */
export function SpendHero({ totals }: { totals: Totals }) {
  const t = useTranslations('controller.console')
  const series: SeriesDef[] = [
    { key: 'total', label: t('spend.kpi.total'), color: SERIES_COLORS[0], kind: 'area', axis: 'money', on: true },
    { key: 'stores', label: t('spend.hero.stores'), color: SERIES_COLORS[1], kind: 'line', axis: 'money', on: true },
    { key: 'shared', label: t('spend.hero.shared'), color: SERIES_COLORS[2], kind: 'line', axis: 'money', on: true },
  ]
  return (
    <EcomHero
      label={t('spend.hero.label')}
      value={inr(totals.total.cur)}
      note={t('spend.hero.note', { prev: inr(totals.total.prev) })}
      chart={
        totals.total.cur === 0 ? (
          muted(t('spend.noSpendPeriod'))
        ) : (
          <TrendChart height={200} bucket={totals.bucket} series={series} ariaLabel={t('spend.trendAria')} points={totals.series.map(({ bucket, ...rest }) => ({ label: bucket, ...rest }))} />
        )
      }
      tiles={[
        { value: inr(totals.stores.cur), label: t('spend.hero.stores') },
        { value: totals.withSpend, label: t('spend.hero.withSpend') },
        { value: inr(totals.shared.cur), label: t('spend.hero.shared') },
        { value: inr(totals.basis.billed), label: t('profitability.expenses.billed') },
        { value: inr(totals.basis.recorded), label: t('profitability.expenses.recorded') },
        { value: inr(totals.basis.estimated), label: t('profitability.expenses.estimated') },
      ]}
    />
  )
}

/** Stores' spend by category: a donut and each category's change. */
export function SpendMixCard({ totals }: { totals: Totals }) {
  const t = useTranslations('controller.console')
  const live = totals.byCategory.filter(c => c.cur > 0)
  return (
    <DashCard className="h-full" title={t('spend.cards.mix')} hint={t('spend.cards.mixHint')}>
      {totals.stores.cur === 0 && totals.stores.prev === 0 ? (
        muted(t('spend.noSpend'))
      ) : (
        <>
          {live.length > 0 && (
            <DonutSplit size={120} centerValue={rsCompact(totals.stores.cur)} centerLabel={t('spend.hero.stores')} segments={live.map(c => ({ label: categoryText(t, c.key as SpendCategory), value: c.cur, color: CATEGORY_COLOR[c.key as SpendCategory] }))} />
          )}
          <MetricList
            className="mt-3"
            metrics={totals.byCategory.filter(c => c.cur > 0 || c.prev > 0).map(c => ({ label: categoryText(t, c.key as SpendCategory), value: inr(c.cur), delta: asPct(c.delta), invertDelta: true }))}
          />
        </>
      )}
    </DashCard>
  )
}

/** Bills that name no store and that no store's usage explains. */
export function SharedSpendCard({ items, margins, className = '' }: { items: SpendItem[]; margins: TenantSpend['margins']; className?: string }) {
  const t = useTranslations('controller.console')
  return (
    <DashCard className={`h-full ${className}`} title={t('spend.cards.shared')} hint={t('spend.shared.hint')}>
      {items.length === 0 ? muted(t('spend.shared.none')) : <ItemsTable items={items} margins={margins} />}
    </DashCard>
  )
}

/** What has no record per store yet, so the figures above leave it out. */
// i18n-keys: controller.console.spend.gaps.*
export function GapsCard({ only, className = '' }: { only?: SpendCategory; className?: string }) {
  const t = useTranslations('controller.console')
  const cats = only ? [only] : SPEND_GAP_CATEGORIES
  return (
    <DashCard className={`h-full ${className}`} title={t('spend.cards.gaps')} hint={t('spend.gaps.hint')}>
      <ul className="divide-y divide-border-default">
        {cats.map(c => (
          <li key={c} className="py-2.5">
            <p className="text-sm font-medium text-foreground">{categoryText(t, c)}</p>
            <p className="mt-0.5 text-xs text-foreground-muted">{t(`spend.gaps.${c}`)}</p>
          </li>
        ))}
        {!only && (
          <li className="py-2.5">
            <p className="text-sm font-medium text-foreground">{t('spend.gaps.billsTitle')}</p>
            <p className="mt-0.5 text-xs text-foreground-muted">{t('spend.gaps.bills')}</p>
          </li>
        )}
      </ul>
    </DashCard>
  )
}

// ── A store's page ───────────────────────────────────────────────────────────

/** The store's spend (or one category's), how it is known, and its share or size. */
export function StoreKpis({ v }: { v: TenantSpendView }) {
  const t = useTranslations('controller.console')
  const spark = v.series.map(p => Number(p.total))
  const top = v.byService[0]
  return (
    <WidgetArea area="console.spend.store.kpis" className="grid grid-cols-2 gap-3 xl:grid-cols-4">
      <KpiCard key="total" label={v.category ? categoryText(t, v.category) : t('spend.kpi.total')} value={inr(v.total.cur)} delta={v.total.delta} invert spark={spark} />
      {v.category && <KpiCard key="share" label={t('spend.kpi.share')} value={pctOf(v.all.cur ? v.total.cur / v.all.cur : null)} sub={t('spend.kpi.ofStore', { total: inr(v.all.cur) })} />}
      {v.category && <KpiCard key="units" label={t('spend.kpi.units')} value={numStr(v.total.units)} sub={t('spend.kpi.unitsSub')} />}
      {v.category && <KpiCard key="top" label={t('spend.kpi.top')} value={top && top.cur > 0 ? serviceText(t, top.key, v.items) : '–'} sub={top && top.cur > 0 ? inr(top.cur) : t('spend.kpi.none')} />}
      {!v.category && <KpiCard key="billed" label={t('profitability.expenses.billed')} value={inr(v.basis.billed)} sub={t('spend.kpi.billedSub')} />}
      {!v.category && <KpiCard key="recorded" label={t('profitability.expenses.recorded')} value={inr(v.basis.recorded)} sub={t('spend.kpi.recordedSub')} />}
      {!v.category && <KpiCard key="estimated" label={t('profitability.expenses.estimated')} value={inr(v.basis.estimated)} sub={t('spend.kpi.estimatedSub')} />}
    </WidgetArea>
  )
}

/** Spend per bucket: the total, and each category (overview) or service (a category). */
// i18n-keys: controller.console.profitability.profit.by.*
export function SpendTrendCard({ v, className = '' }: { v: TenantSpendView; className?: string }) {
  const t = useTranslations('controller.console')
  const series: SeriesDef[] = [
    { key: 'total', label: t('spend.kpi.total'), color: SERIES_COLORS[0], kind: 'area', axis: 'money', on: true },
    ...v.seriesKeys.map<SeriesDef>((k, i) => ({
      key: k,
      label: seriesText(t, k, v.items),
      color: v.category ? SERIES_COLORS[(i + 1) % SERIES_COLORS.length] : CATEGORY_COLOR[k as SpendCategory],
      kind: 'line',
      axis: 'money',
      on: i < 3,
    })),
  ]
  return (
    <DashCard className={`h-full ${className}`} title={t('spend.cards.trend')} hint={t(`profitability.profit.by.${v.bucket}`)}>
      {v.total.cur === 0 ? muted(t('spend.noSpendPeriod')) : <TrendChart height={240} bucket={v.bucket} series={series} ariaLabel={t('spend.trendAria')} points={v.series.map(({ bucket, ...rest }) => ({ label: bucket, ...rest }))} />}
    </DashCard>
  )
}

/** The store's spend by category (overview) or by service (a category). */
export function SplitCard({ v }: { v: TenantSpendView }) {
  const t = useTranslations('controller.console')
  const rows = v.category ? v.byService : v.byCategory
  const color = (k: string, i: number) => (v.category ? SERIES_COLORS[(i + 1) % SERIES_COLORS.length] : CATEGORY_COLOR[k as SpendCategory])
  const live = rows.filter(r => r.cur > 0)
  return (
    <DashCard className="h-full" title={v.category ? t('spend.cards.byService') : t('spend.cards.byCategory')} hint={t('spend.cards.splitHint')}>
      {rows.every(r => r.cur === 0 && r.prev === 0) ? (
        muted(t('spend.noSpendPeriod'))
      ) : (
        <>
          {live.length > 0 && <DonutSplit size={120} centerValue={rsCompact(v.total.cur)} centerLabel={t('spend.kpi.total')} segments={live.map(r => ({ label: seriesText(t, r.key, v.items), value: r.cur, color: color(r.key, rows.indexOf(r)) }))} />}
          <MetricList className="mt-3" metrics={rows.filter(r => r.cur > 0 || r.prev > 0).map(r => ({ label: seriesText(t, r.key, v.items), value: inr(r.cur), delta: asPct(r.delta), invertDelta: true }))} />
        </>
      )}
    </DashCard>
  )
}

/** Who is paid, largest first. */
export function ServiceBarsCard({ v }: { v: TenantSpendView }) {
  const t = useTranslations('controller.console')
  const items = v.byService.filter(s => s.cur > 0).map(s => ({ name: serviceText(t, s.key, v.items), value: s.cur, sub: inr(s.cur) }))
  return (
    <DashCard className="h-full" title={t('spend.cards.services')} hint={t('spend.cards.servicesHint')}>
      {items.length ? <RankedBars items={items} /> : muted(t('spend.noSpendPeriod'))}
    </DashCard>
  )
}

/** Every line behind the charts: basis, units, this period, the last and the change. */
export function ItemsCard({ v, margins, className = '' }: { v: TenantSpendView; margins: TenantSpend['margins']; className?: string }) {
  const t = useTranslations('controller.console')
  return (
    <DashCard className={`h-full ${className}`} title={t('spend.cards.items')} hint={t('profitability.expenses.hint')}>
      {v.items.length === 0 ? muted(t('spend.noSpendPeriod')) : <ItemsTable items={v.items} margins={margins} grouped={!v.category} />}
      <p className="mt-3 text-[11px] text-foreground-muted">{t('spend.footnote', { messaging: margins.messaging, shipping: margins.shipping })}</p>
    </DashCard>
  )
}

function ItemsTable({ items, margins, grouped = false }: { items: SpendItem[]; margins: TenantSpend['margins']; grouped?: boolean }) {
  const t = useTranslations('controller.console')
  const groups: { key: string; title: string | null; rows: SpendItem[] }[] = grouped
    ? SPEND_CATEGORIES.map(c => ({ key: c, title: categoryText(t, c), rows: items.filter(i => i.category === c) })).filter(g => g.rows.length)
    : [{ key: 'all', title: null, rows: items }]
  return (
    <div className="-mx-1 overflow-x-auto px-1">
      <table className="w-full min-w-[600px]">
        <thead>
          <tr>
            <th className={th}>{t('profitability.expenses.expense')}</th>
            <th className={`${th} w-24`}>{t('profitability.expenses.basis')}</th>
            <th className={`${th} w-20 text-end`}>{t('spend.table.units')}</th>
            <th className={`${th} w-28 text-end`}>{t('profitability.expenses.thisPeriod')}</th>
            <th className={`${th} w-28 text-end`}>{t('profitability.expenses.previous')}</th>
            <th className={`${th} w-20 text-end`}>{t('profitability.expenses.change')}</th>
          </tr>
        </thead>
        {groups.map(g => (
          <tbody key={g.key} className="divide-y divide-border-default">
            {g.title && (
              <tr>
                <th colSpan={6} scope="rowgroup" className="pt-3 pb-1 text-start text-xs font-semibold text-foreground">
                  {g.title}
                </th>
              </tr>
            )}
            {g.rows.map(i => {
              const hint = itemHint(t, i, margins)
              return (
                <tr key={`${i.tenant_id ?? ''}|${i.key}`}>
                  <td className={`${td} pe-2`}>
                    <span className="block">{itemText(t, i)}</span>
                    {hint && <span className="block text-[11px] text-foreground-muted">{hint}</span>}
                  </td>
                  <td className={td}>
                    <BasisBadge basis={i.basis} />
                  </td>
                  <td className={`${td} text-end text-foreground-muted`}>{i.units ? numStr(i.units) : '–'}</td>
                  <td className={`${td} text-end font-semibold`}>{inr(i.cur)}</td>
                  <td className={`${td} text-end text-foreground-muted`}>{inr(i.prev)}</td>
                  <td className={`${td} text-end`}>
                    <DeltaChip value={asPct(i.delta)} invert />
                  </td>
                </tr>
              )
            })}
          </tbody>
        ))}
      </table>
    </div>
  )
}

/** AI spend by what the calls did: text, images, video, speech. */
export function AiCapabilityCard({ v }: { v: TenantSpendView }) {
  const t = useTranslations('controller.console')
  const items = v.byCapability.filter(c => c.cur > 0).map(c => ({ name: capabilityText(t, c.key), value: c.cur, sub: t('spend.ai.capabilitySub', { cost: inr(c.cur), calls: numStr(c.units) }) }))
  return (
    <DashCard className="h-full" title={t('spend.cards.capability')} hint={t('spend.ai.capabilityHint')}>
      {items.length ? <RankedBars items={items} barClass="bg-primary-500" /> : muted(t('spend.ai.noCalls'))}
    </DashCard>
  )
}

/** AI spend by feature: what the calls were for. */
// i18n-keys: controller.console.aiFeatures.*
export function AiFeaturesCard({ v, limit = 12 }: { v: TenantSpendView; limit?: number }) {
  const t = useTranslations('controller.console')
  const rows = v.features.slice(0, limit)
  return (
    <DashCard className="h-full" title={t('spend.cards.features')} hint={t('profitability.ai.featureHint')}>
      {rows.length === 0 ? (
        muted(t('spend.ai.noCalls'))
      ) : (
        <table className="w-full table-fixed">
          <thead>
            <tr>
              <th className={th}>{t('profitability.ai.feature')}</th>
              <th className={`${th} w-16 text-end`}>{t('profitability.ai.calls')}</th>
              <th className={`${th} w-24 text-end`}>{t('profitability.ai.cost')}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border-default">
            {rows.map(f => (
              <tr key={f.feature}>
                <td className={`${td} truncate pe-2`}>
                  <span className="block truncate" title={codeLabel(t, 'aiFeatures', f.feature, f.label)}>{codeLabel(t, 'aiFeatures', f.feature, f.label)}</span>
                  <span className="block truncate text-[11px] text-foreground-muted" title={f.providers.join(', ')}>{f.providers.join(', ')}</span>
                </td>
                <td className={`${td} text-end`}>{numStr(f.calls)}</td>
                <td className={`${td} text-end font-semibold`}>{inr(f.cost)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </DashCard>
  )
}

/** Self-hosted AI: a price-list cost but no bill, so not in the totals. */
export function SelfHostedCard({ v }: { v: TenantSpendView }) {
  const t = useTranslations('controller.console')
  if (!v.selfHosted.length) return null
  return (
    <DashCard className="h-full" title={t('spend.cards.selfHosted')} hint={t('spend.ai.selfHostedHint')}>
      <ul className="divide-y divide-border-default">
        {v.selfHosted.map(s => (
          <li key={s.provider} className="flex items-center justify-between gap-3 py-2 text-sm">
            <span className="min-w-0 truncate text-foreground-secondary" title={s.label}>{s.label}</span>
            <span className="shrink-0 tabular-nums text-foreground-muted">{t('spend.ai.selfHostedRow', { calls: numStr(s.calls), cost: inr(s.cost) })}</span>
          </li>
        ))}
      </ul>
    </DashCard>
  )
}

/** Which own-database stores were read for AI calls, and which could not be. */
export function StoreDbsNote({ dbs }: { dbs: TenantSpend['store_dbs'] }) {
  const t = useTranslations('controller.console')
  if (!dbs.read && !dbs.failed.length) return null
  return (
    <p className="text-[11px] text-foreground-muted">
      {dbs.read > 0 && t('spend.storeDbs', { read: dbs.read })}
      {dbs.failed.length > 0 && ` ${t('spend.storeDbsFailed', { list: dbs.failed.map(f => f.slug).join(', ') })}`}
    </p>
  )
}
