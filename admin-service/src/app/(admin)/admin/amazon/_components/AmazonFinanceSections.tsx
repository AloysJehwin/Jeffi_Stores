'use client'

import { Badge, Kpi, KpiGrid, Section, Table, money, when } from '@/components/admin/channels/ui'

const day = (v: unknown) => (v ? when(String(v)) : '-')
const amount = (v: unknown) => (v == null ? '-' : money(Number(v), 2))

/** Sales & payouts: payout groups and fees per order, from Amazon's Finances API. */
export default function AmazonFinanceSections({ d }: { d: any }) {
  const groups: any[] = d?.groups ?? []
  const open = groups.filter(g => g.processing_status === 'Open')
  const last = groups.filter(g => g.fund_transfer_date).sort((a, b) => Date.parse(b.fund_transfer_date) - Date.parse(a.fund_transfer_date))[0]
  return (
    <>
      <Section title="Open balance and transfers">
        <div className="space-y-4">
          <KpiGrid>
            <Kpi
              label="Open balance"
              value={open.length ? money(open.reduce((s, g) => s + Number(g.original_total ?? 0), 0), 2) : '-'}
              sub={open.length ? `${open.length} open payout period${open.length > 1 ? 's' : ''}` : 'no open payout period'}
              highlight
            />
            <Kpi label="Last transfer" value={amount(last?.original_total)} sub={last ? `${day(last.fund_transfer_date)}, ${last.fund_transfer_status ?? 'status unknown'}` : 'none yet'} />
          </KpiGrid>
          <Table
            rows={groups}
            rowKey={(r: any) => r.group_id}
            empty="No payout periods yet. Collect reports (top right)."
            cols={[
              { key: 'start', label: 'Started', render: (r: any) => day(r.group_start) },
              { key: 'end', label: 'Closed', render: (r: any) => day(r.group_end) },
              { key: 'state', label: 'State', render: (r: any) => <Badge tone={r.processing_status === 'Open' ? 'amber' : 'muted'}>{r.processing_status ?? '-'}</Badge> },
              { key: 'transfer', label: 'Transfer', render: (r: any) => r.fund_transfer_status ?? '-' },
              { key: 'at', label: 'Sent', render: (r: any) => day(r.fund_transfer_date) },
              { key: 'opening', label: 'Brought forward', num: true, render: (r: any) => amount(r.beginning_balance) },
              { key: 'total', label: 'Amount', num: true, render: (r: any) => <strong>{amount(r.original_total)}</strong> },
            ]}
          />
        </div>
      </Section>
      <Section title="Fees per order">
        <p className="text-xs text-foreground-muted mb-3">
          What Amazon has posted for recent orders; it can take 48 hours to appear. Charges are negative. Deferred amounts are not yet released to you.
        </p>
        <Table
          rows={d?.orders ?? []}
          rowKey={(r: any) => r.amazon_order_id}
          empty="No transactions yet. Collect reports (top right)."
          cols={[
            { key: 'id', label: 'Amazon order', render: (r: any) => <span className="font-mono text-xs">{r.amazon_order_id}</span> },
            { key: 'posted', label: 'Posted', render: (r: any) => day(r.posted_at), sort: (r: any) => String(r.posted_at ?? '') },
            { key: 'sales', label: 'Sales', num: true, render: (r: any) => amount(r.sales), sort: (r: any) => Number(r.sales) },
            { key: 'fees', label: 'Fees', num: true, render: (r: any) => amount(r.fees), sort: (r: any) => Number(r.fees) },
            { key: 'tax', label: 'TCS / TDS', num: true, render: (r: any) => amount(r.tax_withheld) },
            { key: 'other', label: 'Other', num: true, render: (r: any) => amount(r.other) },
            { key: 'net', label: 'Net', num: true, render: (r: any) => <strong>{amount(r.net)}</strong>, sort: (r: any) => Number(r.net) },
            {
              key: 'status',
              label: 'Status',
              render: (r: any) => {
                const held = Number(r.deferred_count ?? 0)
                if (!held) return <Badge tone="green">Released</Badge>
                return <Badge tone="amber">{held < Number(r.transaction_count) ? 'Partly deferred' : 'Deferred'}</Badge>
              },
            },
          ]}
        />
      </Section>
    </>
  )
}
