'use client'

import { useTranslations } from 'next-intl'
import { Badge, Kpi, Section, money, when } from '@/components/admin/channels/ui'
import { CardTable as Table } from '@/components/admin/kit/card-table'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'

const day = (v: unknown) => (v ? when(String(v)) : '-')
const amount = (v: unknown) => (v == null ? '-' : money(Number(v), 2))

/** Sales & payouts: payout groups and fees per order, from Amazon's Finances API. */
export default function AmazonFinanceSections({ d }: { d: any }) {
  const t = useTranslations('admin.marketing')
  const groups: any[] = d?.groups ?? []
  const open = groups.filter(g => g.processing_status === 'Open')
  const last = groups.filter(g => g.fund_transfer_date).sort((a, b) => Date.parse(b.fund_transfer_date) - Date.parse(a.fund_transfer_date))[0]
  return (
    <>
      <Section title={t('amazon.finance.title')}>
        <div className="space-y-4">
          <WidgetArea area="amazon.finance.kpis">
            <Kpi
              label={t('amazon.finance.openBalance')}
              value={open.length ? money(open.reduce((s, g) => s + Number(g.original_total ?? 0), 0), 2) : '-'}
              sub={open.length ? t('amazon.finance.openPeriods', { count: open.length }) : t('amazon.finance.noOpenPeriod')}
              highlight
            />
            <Kpi label={t('amazon.finance.lastTransfer')} value={amount(last?.original_total)} sub={last ? `${day(last.fund_transfer_date)}, ${last.fund_transfer_status ?? t('amazon.finance.statusUnknown')}` : t('amazon.finance.noneYet')} />
          </WidgetArea>
          <Table
            rows={groups}
            rowKey={(r: any) => r.group_id}
            empty={t('amazon.finance.noPeriods')}
            cols={[
              { key: 'start', label: t('amazon.cols.started'), render: (r: any) => day(r.group_start) },
              { key: 'end', label: t('amazon.cols.closed'), render: (r: any) => day(r.group_end) },
              { key: 'state', label: t('amazon.cols.state'), render: (r: any) => <Badge tone={r.processing_status === 'Open' ? 'amber' : 'muted'}>{r.processing_status ?? '-'}</Badge> },
              { key: 'transfer', label: t('amazon.cols.transfer'), render: (r: any) => r.fund_transfer_status ?? '-' },
              { key: 'at', label: t('amazon.cols.sent'), render: (r: any) => day(r.fund_transfer_date) },
              { key: 'opening', label: t('amazon.cols.broughtForward'), num: true, render: (r: any) => amount(r.beginning_balance) },
              { key: 'total', label: t('amazon.cols.amount'), num: true, render: (r: any) => <strong>{amount(r.original_total)}</strong> },
            ]}
          />
        </div>
      </Section>
      <Section title={t('amazon.finance.feesTitle')}>
        <p className="text-xs text-foreground-muted mb-3">{t('amazon.finance.feesNote')}</p>
        <Table
          rows={d?.orders ?? []}
          rowKey={(r: any) => r.amazon_order_id}
          empty={t('amazon.finance.noTransactions')}
          cols={[
            { key: 'id', label: t('amazon.cols.amazonOrder'), render: (r: any) => <span className="font-mono text-xs">{r.amazon_order_id}</span> },
            { key: 'posted', label: t('amazon.cols.posted'), render: (r: any) => day(r.posted_at), sort: (r: any) => String(r.posted_at ?? '') },
            { key: 'sales', label: t('amazon.cols.sales'), num: true, render: (r: any) => amount(r.sales), sort: (r: any) => Number(r.sales) },
            { key: 'fees', label: t('amazon.cols.fees'), num: true, render: (r: any) => amount(r.fees), sort: (r: any) => Number(r.fees) },
            { key: 'tax', label: t('amazon.cols.tcsTds'), num: true, render: (r: any) => amount(r.tax_withheld) },
            { key: 'other', label: t('amazon.cols.other'), num: true, render: (r: any) => amount(r.other) },
            { key: 'net', label: t('amazon.cols.net'), num: true, render: (r: any) => <strong>{amount(r.net)}</strong>, sort: (r: any) => Number(r.net) },
            {
              key: 'status',
              label: t('amazon.cols.status'),
              render: (r: any) => {
                const held = Number(r.deferred_count ?? 0)
                if (!held) return <Badge tone="green">{t('amazon.finance.released')}</Badge>
                return <Badge tone="amber">{held < Number(r.transaction_count) ? t('amazon.finance.partlyDeferred') : t('amazon.finance.deferred')}</Badge>
              },
            },
          ]}
        />
      </Section>
    </>
  )
}
