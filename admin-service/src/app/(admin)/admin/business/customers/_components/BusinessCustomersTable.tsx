'use client'

import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'
import { DataTable, StatusBadge, type DataCol, type LoadPage } from '@/components/admin/kit'
import { approvalStatus, fmtDay } from '../../_status'
import BusinessCustomersMobileList from './BusinessCustomersMobileList'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import Ltr from '@/components/ui/Ltr'

export interface BusinessCustomerRow {
  user_id: string
  email: string
  first_name: string
  last_name: string | null
  company_name: string
  gst_number: string
  industry: string
  approval_status: string
  created_at: string
  href: string
}

// Page links fall back to the current URL with ?page set, which carries tab/status/search as before.
export default function BusinessCustomersTable({ customers, total, page, pageSize, loadPage }: { customers: BusinessCustomerRow[]; total: number; page: number; pageSize: number; loadPage?: LoadPage<BusinessCustomerRow> }) {
  const t = useTranslations('admin.customers')
  const india = useStoreIsIndia()
  const sf = useStoreFormatters()
  const cols: DataCol<BusinessCustomerRow>[] = [
    {
      key: 'company',
      label: t('business.col.company'),
      sortParam: 'company',
      render: c => (
        <Link href={c.href} className="block max-w-[240px] truncate font-medium text-foreground hover:text-accent-500 transition-colors" title={c.company_name}>
          {c.company_name}
        </Link>
      ),
    },
    {
      key: 'contact',
      label: t('business.col.contact'),
      sortParam: 'contact',
      render: c => (
        <div className="min-w-0 max-w-[220px]">
          <p className="truncate text-foreground" title={`${c.first_name} ${c.last_name || ''}`}>
            {c.first_name} {c.last_name || ''}
          </p>
          <p className="truncate text-xs text-foreground-muted" title={c.email}><Ltr>{c.email}</Ltr></p>
        </div>
      ),
    },
    { key: 'gst', exportKey: 'gstin', label: india ? t('business.col.gst') : t('business.abroad.taxId'), sortParam: 'gst', hideBelow: 'lg', render: c => <span className="font-mono text-xs text-foreground-secondary"><Ltr>{c.gst_number}</Ltr></span> },
    { key: 'industry', label: t('business.col.industry'), sortParam: 'industry', hideBelow: 'lg', render: c => <span className="text-foreground-secondary">{c.industry}</span> },
    { key: 'status', exportKey: 'approval', label: t('business.col.status'), sortParam: 'status', render: c => <StatusBadge status={c.approval_status} map={approvalStatus(t)} /> },
    { key: 'joined', exportKey: 'applied_at', label: t('business.col.joined'), sortParam: 'created_at', sortType: 'date', render: c => <span className="text-xs text-foreground-secondary">{fmtDay(c.created_at, sf)}</span> },
  ]

  return (
    <DataTable<BusinessCustomerRow>
      mode="server"
      loadPage={loadPage}
      rows={customers}
      cols={cols}
      rowKey={c => c.user_id}
      exportKey="business_customers"
      ownColumns={{ list: 'business_customers' }}
      cardHead={{ title: 'company', status: 'status' }}
      total={total}
      page={page}
      pageSize={pageSize}
      mobile={rows => <BusinessCustomersMobileList customers={rows} />}
      empty={{ title: t('business.customers.empty') }}
      rowActions={c => [{ key: 'view', kind: 'view', label: t('business.customers.view'), href: c.href }]}
    />
  )
}
