'use client'

import { useTranslations } from 'next-intl'
import type { InfiniteList } from '@/components/admin/kit/infinite'
import { DataTable, type DataCol } from '@/components/admin/kit/data-table'
import { badgeCls } from '@/components/admin/kit/tones'
import type { RowAction } from '@/components/admin/RowActions'
import HoverCard from '@/components/ui/HoverCard'
import Ltr from '@/components/ui/Ltr'
import { ap } from '@/lib/shared/admin-path'
import type { CashSale } from '../CashSaleClient'
import CashSaleMobileList from './CashSaleMobileList'

// The cash sale list, ordered by the API (?sort&dir). A row opens the sale's details; the receipt number links to its page.

interface Props {
  list: InfiniteList<CashSale>
  /** The list is filtered: its empty state says so. */
  filtered: boolean
  canWrite: boolean
  cancellingId: string | null
  /** India shows the taxable amount under the total. */
  india: boolean
  /** Money, a date and a payment status as the page writes them. */
  money: (n: number) => string
  date: (s: string) => string
  statusWord: (s: string) => string
  paymentColors: Record<string, string>
  onOpen: (sale: CashSale) => void
  onCancel: (id: string) => void
}

export default function CashSaleTable({ list, filtered, canWrite, cancellingId, india, money, date, statusWord, paymentColors, onOpen, onCancel }: Props) {
  const t = useTranslations('admin.commerce')
  const tc = useTranslations('common')

  const cols: DataCol<CashSale>[] = [
    {
      key: 'invoice_number',
      label: t('cashSale.columns.receiptNo'),
      sortParam: 'invoice_number',
      ownClick: true,
      render: sale => (
        <>
          <HoverCard
            trigger={
              sale.invoice_number ? (
                <a
                  href={ap(`/admin/cash-sale/${sale.id}/view`)}
                  className="font-mono font-semibold text-sm text-accent-500 hover:text-accent-600 underline decoration-dotted underline-offset-2"
                >
                  {sale.invoice_number}
                </a>
              ) : (
                <span className="font-mono text-xs text-foreground-muted underline decoration-dotted underline-offset-2 cursor-default">—</span>
              )
            }
            align="left"
            side="bottom"
            width="260px"
          >
            <div className="p-3 space-y-2">
              <p className="font-mono font-semibold text-foreground text-sm">{sale.invoice_number || sale.order_number}</p>
              <div className="grid grid-cols-2 gap-x-3 gap-y-1.5 text-xs">
                <span className="text-foreground-muted">{t('cashSale.columns.customer')}</span>
                <span className="text-foreground font-medium">{t('cashSale.walkInCustomer')}</span>
                <span className="text-foreground-muted">{t('cashSale.columns.date')}</span>
                <span className="text-foreground">{date(sale.invoice_date)}</span>
                <span className="text-foreground-muted">{t('cashSale.fields.total')}</span>
                <span className="text-foreground font-semibold">{money(parseFloat(sale.total_amount))}</span>
                <span className="text-foreground-muted">{t('cashSale.columns.payment')}</span>
                <span className={`font-medium ${sale.payment_status === 'paid' ? 'text-green-600 dark:text-green-400' : 'text-amber-600 dark:text-amber-400'}`}>
                  {statusWord(sale.payment_status)}
                </span>
              </div>
            </div>
          </HoverCard>
          <div className="text-xs text-foreground-muted mt-0.5 font-mono">
            <Ltr>{sale.order_number}</Ltr>
          </div>
        </>
      ),
    },
    { key: 'invoice_date', label: t('cashSale.columns.date'), sortParam: 'invoice_date', sortType: 'date', className: 'text-sm text-foreground-secondary', render: sale => date(sale.invoice_date) },
    // As before, the list names every buyer a walk-in customer.
    { key: 'customer_name', label: t('cashSale.columns.customer'), sortParam: 'customer_name', exportKey: 'customer', hideBelow: 'xl', className: 'text-sm text-foreground', render: () => t('cashSale.walkInCustomer') },
    {
      key: 'total_amount',
      label: t('cashSale.columns.amount'),
      sortParam: 'total_amount',
      exportKey: 'total',
      num: true,
      render: sale => (
        <>
          <div className="font-semibold text-foreground text-sm">{money(parseFloat(sale.total_amount))}</div>
          {india && parseFloat(sale.taxable_amount) > 0 && (
            <div className="text-xs text-foreground-muted mt-0.5">{t('cashSale.list.taxableAmount', { amount: money(parseFloat(sale.taxable_amount)) })}</div>
          )}
        </>
      ),
    },
    {
      key: 'payment_status',
      label: t('cashSale.columns.payment'),
      sortParam: 'payment_status',
      render: sale => (
        <>
          <span className={paymentColors[sale.payment_status] || badgeCls('muted')}>{statusWord(sale.payment_status)}</span>
          {sale.status === 'cancelled' && <span className={`ms-1 ${badgeCls('red')}`}>{tc('status.cancelled')}</span>}
        </>
      ),
    },
  ]

  const actions = (sale: CashSale): RowAction[] => [
    { key: 'receipt', kind: 'download', label: t('cashSale.list.downloadPdf'), href: `/api/admin/cash-sale/${sale.id}/receipt`, target: '_blank' },
    { key: 'view', kind: 'view', label: t('cashSale.list.viewDetail'), href: ap(`/admin/cash-sale/${sale.id}/view`) },
    {
      key: 'cancel',
      kind: 'revoke',
      label: t('cashSale.cancel.confirm'),
      variant: 'danger',
      danger: false,
      hidden: sale.status === 'cancelled' || !canWrite,
      busy: cancellingId === sale.id,
      disabled: cancellingId === sale.id,
      onSelect: () => onCancel(sale.id),
    },
  ]

  return (
    <DataTable
      rows={list.rows}
      cols={cols}
      rowKey={sale => sale.id}
      infinite={list}
      onRowClick={onOpen}
      rowActions={actions}
      mobile={rows => <CashSaleMobileList sales={rows} canWrite={canWrite} cancellingId={cancellingId} paymentColors={paymentColors} onCancel={onCancel} />}
      exportKey="cash_sale"
      ownColumns={{ list: 'cash_sale' }}
      cardHead={{ title: 'invoice_number', status: 'payment_status', amount: 'total_amount' }}
      tour="cashSale.table"
      loadingHeads
      actionsLabel={t('cashSale.columns.actions')}
      empty={{ title: filtered ? t('cashSale.list.noMatch') : t('cashSale.list.empty') }}
      noun={t('cashSale.list.footerNoun')}
    />
  )
}
