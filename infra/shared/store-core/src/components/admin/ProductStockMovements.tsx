'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import { fetchJson } from '@/components/admin/kit/infinite'
import { EMBEDDED_PAGE_SIZE, Pager, usePagedList } from '@/components/admin/kit/pager'
import { LoadingTable } from '@/components/admin/kit/skeleton'
import Link from 'next/link'
import { ap } from '@/lib/shared/admin-path'
import Ltr from '@/components/ui/Ltr'
import { CORRECTION } from '@/lib/orders/stock-note'

interface Transaction {
  id: string
  created_at: string
  transaction_type: 'purchase' | 'sale' | 'return' | 'adjustment'
  quantity_change: number
  quantity_after: number | null
  reference_type: string | null
  reference_id: string | null
  reference_label: string | null
  notes: string | null
  variant_name: string | null
  serial_number: string | null
  lot_number: string | null
  expiry_date: string | null
}

const TYPE_COLORS: Record<string, string> = {
  purchase: 'text-green-700 dark:text-green-400 bg-green-50 dark:bg-green-900/20',
  sale: 'text-red-700 dark:text-red-400 bg-red-50 dark:bg-red-900/20',
  return: 'text-blue-700 dark:text-blue-400 bg-blue-50 dark:bg-blue-900/20',
  adjustment: 'text-orange-700 dark:text-orange-400 bg-orange-50 dark:bg-orange-900/20',
}

// A stacked row on a phone leaves out its empty cells instead of a line of "—".
const BLANK_ON_PHONE = ' max-md:!hidden'

/** Closed until its button opens it. `bare`: the ledger alone, open at once, for a page that draws the row around it. */
export default function ProductStockMovements({ productId, bare = false }: { productId: string; bare?: boolean }) {
  const t = useTranslations('admin.commerce')
  const fmt = useStoreFormatters()
  const [open, setOpen] = useState(bare)
  const list = usePagedList<Transaction>({
    key: open ? productId : null,
    fetchPage: async (page, signal) => {
      const params = new URLSearchParams({ view: 'ledger', product_id: productId, page: String(page), limit: String(EMBEDDED_PAGE_SIZE) })
      const d = await fetchJson(`/api/admin/inventory/stock?${params}`, signal)
      return { rows: d.transactions || [], total: d.total || 0 }
    },
  })
  const { rows, loading } = list

  const typeLabels: Record<string, string> = {
    purchase: t('stockMovements.types.purchase'),
    sale: t('stockMovements.types.sale'),
    return: t('stockMovements.types.return'),
    adjustment: t('stockMovements.types.adjustment'),
  }
  const referenceLabels: Record<string, string> = {
    manual: t('stockMovements.referenceTypes.manual'),
    order: t('stockMovements.referenceTypes.order'),
    order_line: t('stockMovements.referenceTypes.order_line'),
    cash_sale: t('stockMovements.referenceTypes.cash_sale'),
  }
  const note = (n: string | null) => (n === CORRECTION ? t('stockMovements.correction') : n)
  const cols = {
    date: t('stockMovements.cols.date'),
    type: t('stockMovements.cols.type'),
    variant: t('stockMovements.cols.variant'),
    qtyChange: t('stockMovements.cols.qtyChange'),
    stockAfter: t('stockMovements.cols.stockAfter'),
    reference: t('stockMovements.cols.reference'),
    batchSerial: t('stockMovements.cols.batchSerial'),
    notes: t('stockMovements.cols.notes'),
  }

  return (
    <div className={bare ? undefined : 'mt-6 border border-border-default rounded-xl overflow-hidden'}>
      {!bare && <button
        type="button"
        onClick={() => setOpen(v => !v)}
        className="w-full flex items-center justify-between px-4 py-3 max-md:h-control max-md:py-0 bg-surface hover:bg-surface-secondary transition-colors text-sm font-semibold text-foreground"
      >
        <span>{t('stockMovements.title')}</span>
        <span className="text-foreground-muted">{open ? '▲' : '▼'}</span>
      </button>}

      {open && (
        <div className="overflow-x-auto">
          {loading ? (
            <LoadingTable bare rows={5} columns={Object.values(cols)} numeric={[cols.qtyChange, cols.stockAfter]} />
          ) : rows.length === 0 && list.error ? (
            <div className="flex items-center justify-center gap-2 px-4 py-6 text-sm text-red-600 dark:text-red-400" role="alert">
              <span className="min-w-0 [overflow-wrap:anywhere]">{list.error}</span>
              <button type="button" onClick={list.reload} className="control-xs shrink-0 border border-red-500/40 hover:bg-red-500/10">
                {t('stockMovements.retry')}
              </button>
            </div>
          ) : rows.length === 0 ? (
            <div className="px-4 py-6 text-center text-sm text-foreground-muted">{t('stockMovements.empty')}</div>
          ) : (
            <>
              <table className="table-stack min-w-full text-sm">
                <thead className="bg-surface-secondary border-b border-border-default">
                  <tr>
                    <th className="px-4 py-2 text-start text-xs font-medium text-foreground-secondary">{cols.date}</th>
                    <th className="px-4 py-2 text-start text-xs font-medium text-foreground-secondary">{cols.type}</th>
                    <th className="px-4 py-2 text-start text-xs font-medium text-foreground-secondary">{cols.variant}</th>
                    <th className="px-4 py-2 text-end text-xs font-medium text-foreground-secondary">{cols.qtyChange}</th>
                    <th className="px-4 py-2 text-end text-xs font-medium text-foreground-secondary">{cols.stockAfter}</th>
                    <th className="px-4 py-2 text-start text-xs font-medium text-foreground-secondary">{cols.reference}</th>
                    <th className="px-4 py-2 text-start text-xs font-medium text-foreground-secondary">
                      {cols.batchSerial}
                    </th>
                    <th className="px-4 py-2 text-start text-xs font-medium text-foreground-secondary">{cols.notes}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border-default">
                  {rows.map(tx => (
                    <tr key={tx.id} className="hover:bg-surface-secondary/50 transition-colors">
                      <td className="px-4 py-2 whitespace-nowrap text-foreground-secondary">
                        <div>{fmt.date(tx.created_at)}</div>
                        <div className="text-[11px] text-foreground-muted">
                          {fmt.date(tx.created_at, { hour: '2-digit', minute: '2-digit' })}
                        </div>
                      </td>
                      <td data-label={cols.type} className="px-4 py-2 whitespace-nowrap">
                        <span
                          className={`inline-block rounded px-1.5 py-0.5 text-[11px] font-medium ${TYPE_COLORS[tx.transaction_type] || 'bg-surface-secondary text-foreground-secondary'}`}
                        >
                          {typeLabels[tx.transaction_type] || tx.transaction_type}
                        </span>
                      </td>
                      <td data-label={cols.variant} className={`px-4 py-2 text-foreground-secondary${tx.variant_name ? '' : BLANK_ON_PHONE}`}>{tx.variant_name || '—'}</td>
                      <td
                        data-label={cols.qtyChange}
                        className={`px-4 py-2 text-end font-mono font-medium ${tx.quantity_change > 0 ? 'text-green-600 dark:text-green-400' : 'text-red-600 dark:text-red-400'}`}
                      >
                        <Ltr>
                          {tx.quantity_change > 0 ? '+' : ''}
                          {tx.quantity_change}
                        </Ltr>
                      </td>
                      <td data-label={cols.stockAfter} className={`px-4 py-2 text-end font-mono text-foreground-secondary${tx.quantity_after == null ? BLANK_ON_PHONE : ''}`}>
                        {tx.quantity_after ?? '—'}
                      </td>
                      <td data-label={cols.reference} className={`px-4 py-2 whitespace-nowrap${tx.reference_type ? '' : BLANK_ON_PHONE}`}>
                        {(tx.reference_type === 'order' || tx.reference_type === 'order_line') && tx.reference_id ? (
                          <Link
                            href={ap(`/admin/orders/${tx.reference_id}/view`)}
                            className="text-accent-500 hover:text-accent-600 hover:underline underline-offset-2 font-medium"
                          >
                            {tx.reference_label || t('stockMovements.order')}
                          </Link>
                        ) : tx.reference_type === 'cash_sale' && tx.reference_id ? (
                          <span className="text-foreground-secondary font-medium">
                            {tx.reference_label || t('stockMovements.cashSale')}
                          </span>
                        ) : tx.reference_type === 'grn' ? (
                          <span className="text-foreground-secondary font-medium">{tx.reference_label || 'GRN'}</span>
                        ) : tx.reference_type ? (
                          <span className="text-foreground-secondary capitalize">
                            {referenceLabels[tx.reference_type] || tx.reference_type.replace(/_/g, ' ')}
                          </span>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td data-label={cols.batchSerial} className={`px-4 py-2 text-foreground-secondary${tx.serial_number || tx.lot_number ? '' : BLANK_ON_PHONE}`}>
                        {tx.serial_number ? (
                          <span className="font-mono text-xs max-md:[overflow-wrap:anywhere]">{tx.serial_number}</span>
                        ) : tx.lot_number ? (
                          <div>
                            <span className="font-mono text-xs max-md:[overflow-wrap:anywhere]">{tx.lot_number}</span>
                            {tx.expiry_date && (
                              <div className="text-[11px] text-foreground-muted">
                                {t('stockMovements.expiry', { date: fmt.date(tx.expiry_date) })}
                              </div>
                            )}
                          </div>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td data-label={cols.notes} className={`px-4 py-2 text-foreground-secondary max-w-[200px] truncate${note(tx.notes) ? '' : BLANK_ON_PHONE}`} title={note(tx.notes) || undefined}>{note(tx.notes) || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>

              {(list.pager.page > 1 || list.pager.hasNext) && (
                <div className="px-4 pb-3 border-t border-border-default bg-surface">
                  <Pager control={list.pager} noun={t('stockMovements.noun')} />
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  )
}
