'use client'

import { useEffect, useState } from 'react'
import { Section, Table, api, count, when } from '@/components/admin/channels/ui'
import { TableSectionLoading } from '@/components/admin/channels/skeletons'
import { ErrorState } from '@/components/admin/kit/states'

const TITLE = 'FBA inventory'
const COLUMNS = ['SKU', 'Product', 'ASIN', 'Fulfillable', 'Inbound: working', 'Shipped', 'Receiving', 'Reserved', 'Unfulfillable', 'Total']

/** Orders & stock: what Amazon holds. Fetches on its own so a failure leaves the rest of the tab working. */
export default function AmazonFbaInventory({ reloadKey = 0 }: { reloadKey?: number }) {
  const [rows, setRows] = useState<any[] | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    api('/api/admin/amazon/console?tab=orders').then(r => {
      setError(r.ok ? null : r.data.error || 'Could not load FBA inventory')
      if (r.ok) setRows(r.data.data?.fba ?? [])
    })
  }, [reloadKey])

  if (error) return <ErrorState body={error} />
  if (!rows) return <TableSectionLoading title={TITLE} columns={COLUMNS} />

  const num = (key: string, label: string, field: string) => ({ key, label, num: true, render: (r: any) => count(Number(r[field] ?? 0)), sort: (r: any) => Number(r[field] ?? 0) })
  return (
    <Section title={TITLE}>
      <p className="text-xs text-foreground-muted mb-3">
        Units in Amazon&apos;s warehouses, for information only: they never change your stock. Updated {when(rows[0]?.updated_at)}.
      </p>
      <Table
        rows={rows}
        rowKey={(r: any) => `${r.sku}|${r.fnsku}`}
        empty="No FBA stock found. This is read every 6 hours, or when you collect reports (top right)."
        cols={[
          { key: 'sku', label: 'SKU', render: (r: any) => <span className="font-mono text-xs">{r.sku}</span>, sort: (r: any) => r.sku },
          { key: 'name', label: 'Product', render: (r: any) => r.name ?? '-' },
          { key: 'asin', label: 'ASIN', render: (r: any) => <span className="font-mono text-xs">{r.asin ?? '-'}</span> },
          num('fulfillable', 'Fulfillable', 'fulfillable'),
          num('working', 'Inbound: working', 'inbound_working'),
          num('shipped', 'Shipped', 'inbound_shipped'),
          num('receiving', 'Receiving', 'inbound_receiving'),
          num('reserved', 'Reserved', 'reserved'),
          num('unfulfillable', 'Unfulfillable', 'unfulfillable'),
          num('total', 'Total', 'total'),
        ]}
      />
    </Section>
  )
}
