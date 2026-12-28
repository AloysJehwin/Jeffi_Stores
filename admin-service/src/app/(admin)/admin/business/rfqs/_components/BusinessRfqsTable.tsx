'use client'

import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { DataTable, StatusBadge, type DataCol, type LoadPage } from '@/components/admin/kit'
import { rfqStatus, fmtDay } from '../../_status'
import BusinessRfqsMobileList from './BusinessRfqsMobileList'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import Ltr from '@/components/ui/Ltr'

export interface RfqListRow {
  id: string
  rfq_number: string
  status: string
  item_count: string
  created_at: string
  company_name: string | null
  first_name: string
  last_name: string | null
  email: string
  href: string
}

// Page links fall back to the current URL with ?page set, which carries tab/status/search as before.
export default function BusinessRfqsTable({ rfqs, total, page, pageSize, loadPage }: { rfqs: RfqListRow[]; total: number; page: number; pageSize: number; loadPage?: LoadPage<RfqListRow> }) {
  const t = useTranslations('admin.customers')
  const sf = useStoreFormatters()
  const statuses = rfqStatus(t)
  const cols: DataCol<RfqListRow>[] = [
    {
      key: 'rfq', exportKey: 'rfq_number',
      label: t('business.col.rfqNumber'),
      sortParam: 'rfq',
      render: r => (
        <Link href={r.href} className="font-mono text-xs font-semibold text-foreground hover:text-accent-500 hover:underline">
          {r.rfq_number}
        </Link>
      ),
    },
    { key: 'company', label: t('business.col.company'), sortParam: 'company', render: r => <span className="block max-w-[220px] truncate font-medium text-foreground" title={r.company_name || undefined}>{r.company_name || '-'}</span> },
    {
      key: 'contact',
      label: t('business.col.contact'),
      sortParam: 'contact',
      hideBelow: 'lg',
      render: r => (
        <div className="min-w-0 max-w-[220px]">
          <p className="truncate text-foreground" title={`${r.first_name} ${r.last_name || ''}`}>
            {r.first_name} {r.last_name || ''}
          </p>
          <p className="truncate text-xs text-foreground-muted" title={r.email}><Ltr>{r.email}</Ltr></p>
        </div>
      ),
    },
    { key: 'items', label: t('business.col.items'), num: true, sortParam: 'items', render: r => <span className="text-foreground-secondary">{r.item_count}</span> },
    { key: 'status', label: t('business.col.status'), sortParam: 'status', render: r => <StatusBadge status={r.status} map={statuses} /> },
    { key: 'submitted', exportKey: 'created_at', label: t('business.col.submitted'), sortParam: 'created_at', sortType: 'date', render: r => <span className="text-xs text-foreground-secondary">{fmtDay(r.created_at, sf)}</span> },
  ]

  return (
    <DataTable<RfqListRow>
      mode="server"
      loadPage={loadPage}
      rows={rfqs}
      cols={cols}
      rowKey={r => r.id}
      exportKey="business_rfqs"
      ownColumns={{ list: 'business_rfqs' }}
      cardHead={{ title: 'rfq', status: 'status' }}
      total={total}
      page={page}
      pageSize={pageSize}
      mobile={rows => <BusinessRfqsMobileList rfqs={rows} />}
      empty={{ title: t('business.rfqs.empty') }}
      rowActions={r => [{ key: 'view', kind: 'view', label: t('business.rfqs.view'), href: r.href }]}
    />
  )
}
