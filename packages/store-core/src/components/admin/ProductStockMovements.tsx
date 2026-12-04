'use client'

import { useState } from 'react'
import { fetchJson } from '@/components/admin/kit/infinite'
import { EMBEDDED_PAGE_SIZE, Pager, usePagedList } from '@/components/admin/kit/pager'
import { LoadingTable } from '@/components/admin/kit/skeleton'
import Link from 'next/link'
import { ap } from '@/lib/shared/admin-path'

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

const TYPE_LABELS: Record<string, string> = {
  purchase: 'Purchase',
  sale: 'Sale',
  return: 'Return',
  adjustment: 'Adjustment',
}

const TYPE_COLORS: Record<string, string> = {
  purchase: 'text-green-700 dark:text-green-400 bg-green-50 dark:bg-green-900/20',
  sale: 'text-red-700 dark:text-red-400 bg-red-50 dark:bg-red-900/20',
  return: 'text-blue-700 dark:text-blue-400 bg-blue-50 dark:bg-blue-900/20',
  adjustment: 'text-orange-700 dark:text-orange-400 bg-orange-50 dark:bg-orange-900/20',
}

export default function ProductStockMovements({ productId }: { productId: string }) {
  const [open, setOpen] = useState(false)
  const list = usePagedList<Transaction>({
    key: open ? productId : null,
    fetchPage: async (page, signal) => {
      const params = new URLSearchParams({ view: 'ledger', product_id: productId, page: String(page), limit: String(EMBEDDED_PAGE_SIZE) })
      const d = await fetchJson(`/api/admin/inventory/stock?${params}`, signal)
      return { rows: d.transactions || [], total: d.total || 0 }
    },
  })
  const { rows, loading } = list

  return (
    <div className="mt-6 border border-border-default rounded-xl overflow-hidden">
      <button
        type="button"
        onClick={() => setOpen(v => !v)}
        className="w-full flex items-center justify-between px-4 py-3 bg-surface hover:bg-surface-secondary transition-colors text-sm font-semibold text-foreground"
      >
        <span>Stock Movements</span>
        <span className="text-foreground-muted">{open ? '▲' : '▼'}</span>
      </button>

      {open && (
        <div className="overflow-x-auto">
          {loading ? (
            <LoadingTable bare rows={5} columns={['Date', 'Type', 'Variant', 'Qty Change', 'Stock After', 'Reference', 'Batch / Serial', 'Notes']} numeric={['Qty Change', 'Stock After']} />
          ) : rows.length === 0 && list.error ? (
            <div className="flex items-center justify-center gap-2 px-4 py-6 text-sm text-red-600 dark:text-red-400" role="alert">
              {list.error}
              <button type="button" onClick={list.reload} className="control-xs border border-red-500/40 hover:bg-red-500/10">
                Retry
              </button>
            </div>
          ) : rows.length === 0 ? (
            <div className="px-4 py-6 text-center text-sm text-foreground-muted">No stock movements recorded.</div>
          ) : (
            <>
              <table className="table-stack min-w-full text-sm">
                <thead className="bg-surface-secondary border-b border-border-default">
                  <tr>
                    <th className="px-4 py-2 text-left text-xs font-medium text-foreground-secondary">Date</th>
                    <th className="px-4 py-2 text-left text-xs font-medium text-foreground-secondary">Type</th>
                    <th className="px-4 py-2 text-left text-xs font-medium text-foreground-secondary">Variant</th>
                    <th className="px-4 py-2 text-right text-xs font-medium text-foreground-secondary">Qty Change</th>
                    <th className="px-4 py-2 text-right text-xs font-medium text-foreground-secondary">Stock After</th>
                    <th className="px-4 py-2 text-left text-xs font-medium text-foreground-secondary">Reference</th>
                    <th className="px-4 py-2 text-left text-xs font-medium text-foreground-secondary">
                      Batch / Serial
                    </th>
                    <th className="px-4 py-2 text-left text-xs font-medium text-foreground-secondary">Notes</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border-default">
                  {rows.map(tx => (
                    <tr key={tx.id} className="hover:bg-surface-secondary/50 transition-colors">
                      <td className="px-4 py-2 whitespace-nowrap text-foreground-secondary">
                        <div>
                          {new Date(tx.created_at).toLocaleDateString('en-IN', {
                            day: '2-digit',
                            month: 'short',
                            year: 'numeric',
                          })}
                        </div>
                        <div className="text-[11px] text-foreground-muted">
                          {new Date(tx.created_at).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}
                        </div>
                      </td>
                      <td data-label="Type" className="px-4 py-2 whitespace-nowrap">
                        <span
                          className={`inline-block rounded px-1.5 py-0.5 text-[11px] font-medium ${TYPE_COLORS[tx.transaction_type] || 'bg-surface-secondary text-foreground-secondary'}`}
                        >
                          {TYPE_LABELS[tx.transaction_type] || tx.transaction_type}
                        </span>
                      </td>
                      <td data-label="Variant" className="px-4 py-2 text-foreground-secondary">{tx.variant_name || '—'}</td>
                      <td
                        data-label="Qty Change"
                        className={`px-4 py-2 text-right font-mono font-medium ${tx.quantity_change > 0 ? 'text-green-600 dark:text-green-400' : 'text-red-600 dark:text-red-400'}`}
                      >
                        {tx.quantity_change > 0 ? '+' : ''}
                        {tx.quantity_change}
                      </td>
                      <td data-label="Stock After" className="px-4 py-2 text-right font-mono text-foreground-secondary">
                        {tx.quantity_after ?? '—'}
                      </td>
                      <td data-label="Reference" className="px-4 py-2 whitespace-nowrap">
                        {(tx.reference_type === 'order' || tx.reference_type === 'order_line') && tx.reference_id ? (
                          <Link
                            href={ap(`/admin/orders/${tx.reference_id}/view`)}
                            className="text-accent-500 hover:text-accent-600 hover:underline underline-offset-2 font-medium"
                          >
                            {tx.reference_label || 'Order'}
                          </Link>
                        ) : tx.reference_type === 'cash_sale' && tx.reference_id ? (
                          <span className="text-foreground-secondary font-medium">
                            {tx.reference_label || 'Cash Sale'}
                          </span>
                        ) : tx.reference_type === 'grn' ? (
                          <span className="text-foreground-secondary font-medium">{tx.reference_label || 'GRN'}</span>
                        ) : tx.reference_type ? (
                          <span className="text-foreground-secondary capitalize">
                            {tx.reference_type.replace(/_/g, ' ')}
                          </span>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td data-label="Batch / Serial" className="px-4 py-2 text-foreground-secondary">
                        {tx.serial_number ? (
                          <span className="font-mono text-xs">{tx.serial_number}</span>
                        ) : tx.lot_number ? (
                          <div>
                            <span className="font-mono text-xs">{tx.lot_number}</span>
                            {tx.expiry_date && (
                              <div className="text-[11px] text-foreground-muted">
                                Exp:{' '}
                                {new Date(tx.expiry_date).toLocaleDateString('en-IN', {
                                  day: '2-digit',
                                  month: 'short',
                                  year: 'numeric',
                                })}
                              </div>
                            )}
                          </div>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td data-label="Notes" className="px-4 py-2 text-foreground-secondary max-w-[200px] truncate" title={tx.notes || undefined}>{tx.notes || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>

              {(list.pager.page > 1 || list.pager.hasNext) && (
                <div className="px-4 pb-3 border-t border-border-default bg-surface">
                  <Pager control={list.pager} noun="movements" />
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  )
}
