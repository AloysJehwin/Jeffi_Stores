'use client'

import { useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import { Section, api, count, when } from '@/components/admin/channels/ui'
import { CardTable as Table } from '@/components/admin/kit/card-table'
import { TableSectionLoading } from '@/components/admin/channels/skeletons'
import { ErrorState } from '@/components/admin/kit/states'
import Ltr from '@/components/ui/Ltr'

const COLUMNS = ['sku', 'product', 'asin', 'fulfillable', 'inboundWorking', 'shipped', 'receiving', 'reserved', 'unfulfillable', 'total']

/** Orders & stock: what Amazon holds. Fetches on its own so a failure leaves the rest of the tab working. */
export default function AmazonFbaInventory({ reloadKey = 0 }: { reloadKey?: number }) {
  const t = useTranslations('admin.marketing')
  const [rows, setRows] = useState<any[] | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    api('/api/admin/amazon/console?tab=orders').then(r => {
      setError(r.ok ? null : r.data.error || t('amazon.fba.loadFailed'))
      if (r.ok) setRows(r.data.data?.fba ?? [])
    })
  }, [reloadKey, t])

  if (error) return <ErrorState body={error} />
  // i18n-keys: admin.marketing.amazon.cols.*
  const col = (key: string) => t(`amazon.cols.${key}`)
  if (!rows) return <TableSectionLoading title={t('amazon.fba.title')} columns={COLUMNS.map(col)} />

  const num = (key: string, label: string, field: string) => ({ key, label: col(label), num: true, render: (r: any) => count(Number(r[field] ?? 0)), sort: (r: any) => Number(r[field] ?? 0) })
  return (
    <Section title={t('amazon.fba.title')}>
      <p className="text-xs text-foreground-muted mb-3">{t('amazon.fba.note', { time: when(rows[0]?.updated_at) })}</p>
      <Table
        rows={rows}
        rowKey={(r: any) => `${r.sku}|${r.fnsku}`}
        empty={t('amazon.fba.empty')}
        cols={[
          { key: 'sku', label: col('sku'), render: (r: any) => <span className="font-mono text-xs"><Ltr>{r.sku}</Ltr></span>, sort: (r: any) => r.sku },
          { key: 'name', wrap: true, label: col('product'), render: (r: any) => r.name ?? '-' },
          { key: 'asin', label: col('asin'), render: (r: any) => <span className="font-mono text-xs">{r.asin ?? '-'}</span> },
          num('fulfillable', 'fulfillable', 'fulfillable'),
          num('working', 'inboundWorking', 'inbound_working'),
          num('shipped', 'shipped', 'inbound_shipped'),
          num('receiving', 'receiving', 'inbound_receiving'),
          num('reserved', 'reserved', 'reserved'),
          num('unfulfillable', 'unfulfillable', 'unfulfillable'),
          num('total', 'total', 'total'),
        ]}
      />
    </Section>
  )
}
