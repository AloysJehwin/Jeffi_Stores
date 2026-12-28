'use client'

import { useTranslations } from 'next-intl'
import { DashCard, DeltaChip, Sparkline } from '@/components/admin/dashboard'
import type { CrmOverviewData } from '@/lib/crm/overview'
import type { Period } from '@/lib/overview/period'
import { AdminLink, deltaPct, pctOf, sum, useBoardFormats } from './ui'
import { buyersOf, revenueOf } from './data'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'
import { LabelRow, sizeOf, useOwnCard } from '@/components/admin/kit/own-card'

interface Tile {
  key: string
  label: string
  value: string
  delta: number | null
  invert?: boolean
  spark?: number[]
  sub?: string
  href?: string
}

/** Eight secondary figures, each against the previous period, with its shape over the period. */
export default function KpiBand({ data, period }: { data: CrmOverviewData; period?: Period | null }) {
  const { inr, num } = useBoardFormats()
  const t = useTranslations('admin.customers')
  const k = data.current
  const p = data.prior
  const tr = data.trend
  const ratio = (a: number, b: number) => (b ? a / b : 0)
  // Registered customers at the end of each bucket: today's total less those who joined later.
  const later = tr.map((_, i) => sum(tr.slice(i + 1).map(r => r.signups)))
  const tiles: Tile[] = [
    {
      key: 'customers',
      label: t('crmBoard.kpi.customers'),
      value: num(k.totalCustomers),
      delta: deltaPct(k.totalCustomers, p.totalCustomers),
      spark: later.map(n => k.totalCustomers - n),
      sub: t('crmBoard.kpi.customersSub', { n: num(data.leads) }),
      href: '/admin/customers',
    },
    {
      key: 'signups',
      label: t('crmBoard.kpi.signups'),
      value: num(k.newCustomers),
      delta: deltaPct(k.newCustomers, p.newCustomers),
      spark: tr.map(r => r.signups),
      href: '/admin/customers?segment=new',
    },
    {
      key: 'firstBuyers',
      label: t('crmBoard.kpi.firstBuyers'),
      value: num(k.firstTimeBuyers),
      delta: deltaPct(k.firstTimeBuyers, p.firstTimeBuyers),
      spark: tr.map(r => r.newBuyers),
    },
    {
      key: 'repeat',
      label: t('crmBoard.kpi.repeatRate'),
      value: pctOf(k.repeatRate),
      delta: deltaPct(k.repeatRate, p.repeatRate),
      spark: tr.map(r => ratio(r.returningBuyers, buyersOf(r))),
      sub: t('crmBoard.kpi.repeatSub', { n: num(k.repeatCustomers) }),
      href: '/admin/customers?segment=repeat',
    },
    {
      key: 'perCustomer',
      label: t('crmBoard.kpi.perCustomer'),
      value: inr(k.revenuePerCustomer),
      delta: deltaPct(k.revenuePerCustomer, p.revenuePerCustomer),
      spark: tr.map(r => ratio(revenueOf(r), buyersOf(r))),
    },
    {
      key: 'aov',
      label: t('crmBoard.kpi.aov'),
      value: inr(k.aov),
      delta: deltaPct(k.aov, p.aov),
      spark: tr.map(r => ratio(revenueOf(r), r.orders)),
    },
    {
      key: 'clv',
      label: t('crmBoard.kpi.clv'),
      value: inr(k.avgClv),
      delta: deltaPct(k.avgClv, p.avgClv),
      sub: t('crmBoard.kpi.clvSub', { n: num(k.buyersToDate) }),
    },
    {
      key: 'risk',
      label: t('crmBoard.kpi.risk'),
      value: num(k.atRisk + k.churned),
      delta: deltaPct(k.atRisk + k.churned, p.atRisk + p.churned),
      invert: true,
      sub: t('crmBoard.kpi.riskSub', { atRisk: num(k.atRisk), lapsed: num(k.churned) }),
      href: '/admin/customers?segment=at_risk',
    },
  ]
  return (
    <WidgetArea area="crm.kpis" period={period} className="grid grid-cols-2 gap-3 md:grid-cols-4">
      {tiles.map(tile => (
        <KpiTile key={tile.key} tile={tile} />
      ))}
    </WidgetArea>
  )
}

function KpiTile({ tile }: { tile: Tile }) {
  const t = useTranslations('admin.customers')
  // The DashCard takes the slot; the rest of the look is drawn here.
  const { look, valueStyle, note, icon } = useOwnCard()
  const href = look?.href ?? tile.href
  const sub = look?.hideSub ? undefined : tile.sub
  const body = (
    <>
      {/* Two lines kept for every tile at md–xl, where four tiles share a row, so the figures stay level. */}
      <LabelRow icon={icon}>
        <p className="line-clamp-2 text-xs font-medium leading-4 text-foreground-muted md:max-xl:min-h-8" title={tile.label}>
          {tile.label}
          {note}
        </p>
      </LabelRow>
      <p className={`mt-1 ${sizeOf(look, ['text-lg', 'text-[22px]', 'text-[28px]'])} font-semibold leading-8 tracking-tight tabular-nums text-foreground ${sizeOf(look, ['sm:text-[22px]', 'sm:text-[26px]', 'sm:text-[32px]'])} [overflow-wrap:anywhere]`} style={valueStyle}>{tile.value}</p>
      <div className="mt-1.5 flex items-center justify-between gap-2">
        {!look?.hideDelta && <DeltaChip value={tile.delta} invert={tile.invert} />}
        {tile.spark && tile.spark.length > 1 && <Sparkline values={tile.spark} width={64} height={24} ariaLabel={t('crmBoard.kpi.trend', { label: tile.label })} className={`hidden shrink-0 sm:block${look?.hideDelta ? ' ms-auto' : ''}`} />}
      </div>
      {sub && <p className="mt-1 line-clamp-2 text-[11px] text-foreground-muted" title={sub}>{sub}</p>}
      {look?.after}
    </>
  )
  return href ? (
    <AdminLink href={href} aria-label={tile.label} className="block rounded-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500">
      <DashCard className="h-full transition-transform duration-200 hover:-translate-y-0.5">{body}</DashCard>
    </AdminLink>
  ) : (
    <DashCard className="h-full">{body}</DashCard>
  )
}
