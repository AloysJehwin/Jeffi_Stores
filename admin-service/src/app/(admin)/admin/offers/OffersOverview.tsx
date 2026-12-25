'use client'

import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { ap } from '@/lib/shared/admin-path'
import { Badge, Kpi, Section, Table, count, money, pct, type Tone } from '@/components/admin/channels/ui'
import { delta, ratio } from '@/lib/overview/period'
import type { AttentionItem } from '@/components/admin/overview/kit'
import { ExportButton } from '@/components/admin/export/ExportButton'
import { OverviewTab } from '../products/_components/catalog-overview'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'
import { OffersOverviewLoading } from './OffersLoading'

type Status = 'live' | 'scheduled' | 'ended' | 'hidden'

interface OffersOverviewData {
  counts: { live: number; scheduled: number; ended: number; hidden: number; expiring: number; productsOnOffer: number }
  current: { sales: number; offerSales: number; offerOrders: number }
  previousStats: { sales: number; offerSales: number; offerOrders: number }
  offers: {
    id: string
    title: string
    status: Status
    endsAt: string | null
    products: number
    sales: number
    prevSales: number
    orders: number
  }[]
  attention: AttentionItem[]
}

const TONE: Record<Status, Tone> = { live: 'green', scheduled: 'blue', ended: 'muted', hidden: 'muted' }

export default function OffersOverview() {
  const t = useTranslations('admin.commerce')
  const f = useStoreFormatters()
  const cur = useStoreConfig().region?.currency
  const day = (v: string | null) => (v ? f.date(v, { day: 'numeric', month: 'short' }) : t('offers.overview.noEnd'))
  return (
    <OverviewTab<OffersOverviewData>
      endpoint="/api/admin/offers/overview"
      skeleton={<OffersOverviewLoading />}
      kpis={d => (
        <WidgetArea area="offers.overview.cards">
          <Kpi label={t('offers.overview.kpi.live')} value={count(d.counts.live, cur)} sub={t('offers.overview.scheduled', { count: d.counts.scheduled, shown: count(d.counts.scheduled, cur) })} />
          <Kpi label={t('offers.overview.kpi.endingSoon')} value={count(d.counts.expiring, cur)} />
          <Kpi label={t('offers.overview.kpi.onOffer')} value={count(d.counts.productsOnOffer, cur)} />
          <Kpi
            label={t('offers.overview.kpi.sales')}
            value={money(d.current.offerSales, 0, cur)}
            delta={delta(d.current.offerSales, d.previousStats.offerSales)}
            highlight
          />
          <Kpi
            label={t('offers.overview.kpi.orders')}
            value={count(d.current.offerOrders, cur)}
            delta={delta(d.current.offerOrders, d.previousStats.offerOrders)}
          />
          <Kpi label={t('offers.overview.kpi.share')} value={pct(ratio(d.current.offerSales, d.current.sales))} />
        </WidgetArea>
      )}
      extra={d => (
        <Section title={t('offers.overview.productOffers')} action={<ExportButton exportKey="offers.ranking" />}>
          <Table
            rows={d.offers}
            rowKey={r => r.id}
            empty={t('offers.overview.empty')}
            cols={[
              {
                key: 'title',
                label: t('offers.overview.cols.offer'),
                wrap: true,
                render: r => (
                  <Link href={ap(`/admin/offers/${r.id}`)} className="text-foreground hover:text-accent-500">
                    {r.title}
                  </Link>
                ),
              },
              // i18n-keys: admin.commerce.offers.overview.status.*
              { key: 'status', label: t('offers.overview.cols.status'), render: r => <Badge tone={TONE[r.status]}>{t(`offers.overview.status.${r.status}`)}</Badge> },
              { key: 'ends', label: t('offers.overview.cols.ends'), render: r => day(r.endsAt) },
              { key: 'products', label: t('offers.overview.cols.products'), num: true, hideUnder: 'lg', render: r => count(r.products, cur) },
              { key: 'sales', label: t('offers.overview.cols.sales'), num: true, render: r => money(r.sales, 0, cur), sort: r => r.sales },
              { key: 'chg', label: t('offers.overview.cols.vsPrev'), num: true, render: r => pct(delta(r.sales, r.prevSales), 0) },
            ]}
          />
        </Section>
      )}
    />
  )
}
