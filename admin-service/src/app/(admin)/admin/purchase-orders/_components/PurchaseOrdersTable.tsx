'use client'

import Link from 'next/link'
import { useTranslations } from 'next-intl'
import type { InfiniteList } from '@/components/admin/kit/infinite'
import { DataTable, type DataCol } from '@/components/admin/kit/data-table'
import { DraftLockBadge } from '@/components/admin/kit/draft-lock'
import { StatusBadge, type StatusMap } from '@/components/admin/kit/status'
import { badgeCls } from '@/components/admin/kit/tones'
import { STATUS_BADGE } from '@/components/admin/purchasing/shared'
import type { RowAction } from '@/components/admin/RowActions'
import { poDaysLate } from '@/lib/purchasing/po-status'
import { ap } from '@/lib/shared/admin-path'
import type { PO } from './PurchaseOrdersTab'
import PurchaseOrdersMobileList from './PurchaseOrdersMobileList'

// The Purchase orders tab's list, ordered by the API (?sort&dir). Rows open from the PO number; the row itself doesn't.

interface Props {
  list: InfiniteList<PO>
  /** The list is filtered: its empty state says so. */
  filtered: boolean
  statusMap: StatusMap
  /** Money, a date and the store's day as the tab writes them. */
  money: (n: number) => string
  date: (s: string) => string
  storeDay: string
  rowActions: (po: PO) => RowAction[]
  sendingEmailId: string | null
  onView: (id: string) => void
  onSend: (id: string) => void
  onReceive: (id: string) => void
  onSendEmail: (po: PO) => void
  onCancel: (id: string) => void
}

export default function PurchaseOrdersTable({ list, filtered, statusMap, money, date, storeDay, rowActions, sendingEmailId, onView, onSend, onReceive, onSendEmail, onCancel }: Props) {
  const t = useTranslations('admin.commerce')

  const cols: DataCol<PO>[] = [
    {
      key: 'po_number',
      label: t('purchaseOrders.list.cols.poNumber'),
      sortParam: 'po_number',
      className: 'font-mono text-xs font-medium',
      render: po => (
        <button type="button" onClick={() => onView(po.id)} className="cursor-pointer font-mono text-accent-500 hover:underline">
          {po.po_number}
        </button>
      ),
    },
    {
      key: 'supplier',
      label: t('purchaseOrders.orderForm.supplier'),
      sortParam: 'supplier',
      wrap: true,
      className: 'font-medium text-foreground',
      render: po => (
        <Link href={ap(`/admin/suppliers/${po.supplier_id}/view`)} className="hover:text-accent-500 hover:underline">
          {po.supplier_name}
        </Link>
      ),
    },
    { key: 'order_date', label: t('purchaseOrders.list.cols.date'), sortParam: 'date', sortType: 'date', hideBelow: 'sm', className: 'text-foreground-secondary', render: po => date(po.order_date) },
    {
      key: 'expected_date',
      label: t('purchaseOrders.mobile.expected'),
      sortParam: 'expected',
      sortType: 'date',
      hideBelow: 'md',
      className: 'text-foreground-secondary',
      render: po => {
        const late = poDaysLate(po, storeDay)
        return (
          <>
            {po.expected_date ? date(po.expected_date) : '—'}
            {late > 0 && <span className={`ms-1.5 ${badgeCls('red')}`}>{t('purchaseOrders.mobile.daysLate', { days: late })}</span>}
          </>
        )
      },
    },
    { key: 'items', label: t('purchaseOrders.mobile.items'), sortParam: 'items', num: true, hideBelow: 'lg', className: 'text-foreground-secondary', render: po => po.item_count },
    { key: 'total', label: t('purchaseOrders.mobile.total'), sortParam: 'total', num: true, className: 'font-semibold text-foreground', render: po => money(parseFloat(po.total_amount)) },
    {
      key: 'status',
      label: t('purchaseOrders.mobile.status'),
      sortParam: 'status',
      render: po => (
        <>
          <StatusBadge status={po.status} map={statusMap} />
          {po.lock && <span className="ms-1.5"><DraftLockBadge lock={po.lock} mine={po.lock.mine} /></span>}
        </>
      ),
    },
  ]

  return (
    <DataTable
      rows={list.rows}
      cols={cols}
      rowKey={po => String(po.id)}
      infinite={list}
      rowActions={rowActions}
      mobile={rows => (
        <PurchaseOrdersMobileList pos={rows} statusBadge={STATUS_BADGE} sendingEmailId={sendingEmailId} onView={onView} onSend={onSend} onReceive={onReceive} onSendEmail={onSendEmail} onCancel={onCancel} />
      )}
      exportKey="purchase-orders"
      ownColumns={{ list: 'purchase-orders' }}
      cardHead={{ title: 'po_number', status: 'status', amount: 'total' }}
      tour="purchaseOrders.table"
      loadingHeads
      actionsLabel={t('purchaseOrders.mobile.actions')}
      empty={filtered ? t('purchaseOrders.list.emptyFiltered') : t('purchaseOrders.list.empty')}
      noun={t('purchaseOrders.insights.noun')}
    />
  )
}
