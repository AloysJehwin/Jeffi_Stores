'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { moneyText } from '@/lib/orders/store-money'
import {
  InfiniteFooter,
  ListBusy,
  ListFilters,
  SortTh,
  TONE_CLS,
  fetchJson,
  useActionToast,
  useFilterQuery,
  useInfiniteList,
  useListSort,
  type SortCol,
} from '@/components/admin/kit'
import { MobileSort } from '@/components/admin/kit/list-sort'
import { ap } from '@/lib/shared/admin-path'
import { useCanWrite, useHasScope } from '@/contexts/AdminScopesContext'
import { PACKING_DEFAULT_DAYS, PACKING_FIELDS, PACKING_SEARCH } from '@/lib/filters/fields/packing-slips'
import PackingSlipsMobileList from './_components/PackingSlipsMobileList'
import { LoadingTable } from '@/components/admin/kit/skeleton'
import { useExportRows } from '@/components/admin/export/export-rows'
import {
  DOC_META,
  DOC_ORDER,
  DOWNLOAD_ICON,
  DocumentSetPicker,
  Icon,
  docAvailable,
  docMissing,
  downloadDocuments,
  useDocumentSet,
  type DocKey,
  type DocOrder,
  type SkippedDocs,
} from './_components/order-documents'

interface Order extends DocOrder {
  customer_name: string
  created_at: string
  status: string
  total_amount: number
  currency?: string | null
}

const STATUS_COLORS: Record<string, string> = {
  pending: TONE_CLS.amber,
  confirmed: TONE_CLS.blue,
  processing: TONE_CLS.blue,
  shipped: TONE_CLS.blue,
  delivered: TONE_CLS.green,
  granted: TONE_CLS.green,
  cancelled: TONE_CLS.red,
}

// Statuses with a `packingSlips.status.*` message; others show as title case.
const KNOWN_STATUSES = new Set([
  'pending', 'confirmed', 'processing', 'shipped', 'out_for_delivery', 'delivered', 'granted', 'cancelled',
  'cancel_requested', 'cancel_rejected', 'return_requested', 'return_approved', 'return_received', 'return_rejected',
  'returned', 'refunded',
])

function titleCase(s: string) {
  return s.replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase())
}

// header: the page title and tab bar, from the tabs wrapper.
export default function PackingSlipsClient({ header }: { header?: React.ReactNode }) {
  const t = useTranslations('admin.commerce')
  const f = useStoreFormatters()
  const storeCurrency = useStoreConfig().region?.currency
  const india = useStoreIsIndia()
  const sortCols: SortCol[] = [
    { key: 'order', label: t('packingSlips.cols.order') },
    { key: 'customer', label: t('packingSlips.cols.customer') },
    { key: 'created_at', label: t('packingSlips.cols.date'), type: 'date' },
    { key: 'status', label: t('packingSlips.cols.status') },
    { key: 'total', label: t('packingSlips.cols.total'), type: 'number' },
  ]
  const col = (k: string) => sortCols.find(c => c.key === k)!
  // i18n-keys: admin.commerce.packingSlips.status.*
  const statusLabel = (s: string) => (KNOWN_STATUSES.has(s) ? t(`packingSlips.status.${s}`) : titleCase(s))
  // "no invoice for #1043, #1051 · …"
  const skippedText = (left: SkippedDocs | string) =>
    typeof left === 'string'
      ? left
      : DOC_ORDER.filter(d => left[d]?.length)
          .map(d => {
            const nums = left[d]!
            const numbers = nums.slice(0, 3).map(n => `#${n}`).join(', ')
            // i18n-keys: admin.commerce.packingSlips.skipped.*
            if (nums.length <= 3) return t(`packingSlips.skipped.${d}`, { numbers })
            // i18n-keys: admin.commerce.packingSlips.skippedMore.*
            return t(`packingSlips.skippedMore.${d}`, { numbers, count: nums.length - 3 })
          })
          .join(' · ')
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())
  const [downloading, setDownloading] = useState(false)
  // `${orderId}:${doc|'set'}` while that row's download is being built.
  const [busy, setBusy] = useState<string | null>(null)
  const toast = useActionToast()
  const canOrders = useHasScope('orders:read')
  const canBulk = useCanWrite('packing_slips')
  const [docSet, setDocSet] = useDocumentSet(canOrders)
  // The list filters live in the URL; from / to are the order date (without them, the last 30 days).
  const filters = useFilterQuery(PACKING_FIELDS)

  const { sort, dir } = useListSort()
  const PAGE_SIZE = 25
  const list = useInfiniteList<Order>({
    key: `${filters}|${sort ?? ''}|${dir}`,
    pageSize: PAGE_SIZE,
    getKey: o => o.id,
    fetchPage: async (page, signal) => {
      const params = new URLSearchParams(filters)
      params.set('page', String(page))
      params.set('pageSize', String(PAGE_SIZE))
      if (sort) {
        params.set('sort', sort)
        params.set('dir', dir)
      }
      const data = await fetchJson(`/api/admin/packing-slips/list?${params}`, signal)
      return { rows: data.orders || [], total: data.total ?? null }
    },
  })
  const orders = list.rows
  useExportRows('packing_slips', orders.map(r => String(r.id)))
  // A search looks at every order, not only at the last days.
  const searching = /(^|&)search=/.test(filters)
  const windowed = !searching && !/(^|&)(from|to)=/.test(filters)
  const error = orders.length ? '' : list.error || ''

  // Select-all covers the loaded rows only.
  const allSelected = orders.length > 0 && orders.every(o => selectedIds.has(o.id))

  function toggleAll() {
    setSelectedIds(prev => {
      const next = new Set(prev)
      orders.forEach(o => (allSelected ? next.delete(o.id) : next.add(o.id)))
      return next
    })
  }

  function toggleOne(id: string) {
    setSelectedIds(prev => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  async function downloadBulk() {
    if (selectedIds.size === 0) return
    // Per-order grouping follows the list order; selections no longer loaded go last.
    const loaded = orders.filter(o => selectedIds.has(o.id)).map(o => o.id)
    const ids = [...loaded, ...[...selectedIds].filter(id => !loaded.includes(id))]
    setDownloading(true)
    try {
      const skipped = await downloadDocuments({ orderIds: ids }, docSet)
      if (skipped) toast.warning(t('packingSlips.downloadedSkipped', { count: ids.length, skipped: skippedText(skipped) }))
    } catch (e: any) {
      toast.error(e.message || t('packingSlips.downloadFailed'))
    } finally {
      setDownloading(false)
    }
  }

  async function downloadRow(order: Order, docs: DocKey[] | 'set') {
    const key = `${order.id}:${docs === 'set' ? 'set' : docs.join(',')}`
    setBusy(key)
    try {
      const skipped = await downloadDocuments({ orderId: order.id }, docs === 'set' ? docSet : { ...docSet, docs })
      if (skipped) toast.warning(t('packingSlips.downloadedRowSkipped', { number: order.order_number, skipped: skippedText(skipped) }))
    } catch (e: any) {
      toast.error(e.message || t('packingSlips.downloadFailed'))
    } finally {
      setBusy(null)
    }
  }

  const rowDocs = DOC_ORDER.filter(d => d === 'packing_slip' || (canOrders && (india || d !== 'label')))
  // i18n-keys: admin.commerce.packingSlips.docNames.*
  const setLabel = docSet.docs.map(d => t(`packingSlips.docNames.${d}`)).join(' + ')

  return (
    <div className="p-4 sm:p-6">
      {header}

      <div className="mb-5 space-y-2" data-tour="packingSlips.filters">
        <ListFilters entity="packing_slips" cards="packing_slips.list.kpis" fields={PACKING_FIELDS} search={PACKING_SEARCH} windowDays={searching ? undefined : PACKING_DEFAULT_DAYS} noun={t('packingSlips.ordersNoun')} tab="slips" exportable />
        {windowed && (
          <p className="text-xs text-foreground-muted">
            {t('packingSlips.window', { days: PACKING_DEFAULT_DAYS })}
          </p>
        )}
      </div>

      {error && (
        <div className="[overflow-wrap:anywhere] mb-4 bg-red-500/5 border border-red-500/40 text-red-600 dark:text-red-400 px-4 py-3 rounded-lg text-sm">
          {error}
        </div>
      )}

      <div data-card="" className="bg-surface-elevated rounded-xl border border-border-default" data-tour="packingSlips.orders">
        <div className="px-4 py-4 sm:px-5 border-b border-border-default flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-foreground">
            {t('packingSlips.ordersHeading')}
            <span className="ms-2 font-normal tabular-nums text-foreground-muted">
              {list.total != null && list.total > orders.length ? t('packingSlips.countOfTotal', { shown: orders.length, total: list.total }) : orders.length}
            </span>
          </h2>
          <div className="flex flex-wrap items-center gap-2" data-tour="packingSlips.documents">
            <DocumentSetPicker value={docSet} onChange={setDocSet} canOrders={canOrders} />
            {canBulk && selectedIds.size > 0 && (
              <button
                onClick={downloadBulk}
                disabled={downloading}
                title={t('packingSlips.bulkTitle', { docs: setLabel })}
                className="inline-flex items-center gap-2 px-4 h-control-sm whitespace-nowrap bg-secondary-500 hover:bg-secondary-600 text-white text-sm font-medium rounded-lg transition-colors disabled:opacity-60"
              >
                <Icon d={DOWNLOAD_ICON} />
                {downloading ? t('packingSlips.generating') : t('packingSlips.downloadSelected', { count: selectedIds.size })}
              </button>
            )}
          </div>
        </div>

        <ListBusy busy={list.loading} dim={orders.length > 0}>
        {orders.length === 0 && list.loading ? (
          <LoadingTable bare columns={[...sortCols.map(c => c.label), t('packingSlips.documents')]} numeric={[t('packingSlips.cols.total')]} />
        ) : orders.length === 0 ? (
          <div className="px-4 py-12 text-center text-foreground-muted text-sm sm:px-5">
            {filters ? t('packingSlips.noMatch') : t('packingSlips.noneInRange')}
          </div>
        ) : (
          <>
            <div className="lg:hidden p-4 space-y-3">
              <MobileSort cols={sortCols} />
              <PackingSlipsMobileList
                orders={orders}
                statusColors={STATUS_COLORS}
                statusLabel={statusLabel}
                selectedIds={selectedIds}
                onToggleOne={toggleOne}
                docs={rowDocs}
                setLabel={docSet.docs.length > 1 ? setLabel : null}
                setReady={o => docSet.docs.some(d => docAvailable(o, d))}
                onDownload={downloadRow}
              />
            </div>
            <div className="hidden lg:block overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-border-default bg-surface">
                    <th className="px-4 py-3 text-start w-10">
                      <input
                        type="checkbox"
                        checked={allSelected}
                        onChange={toggleAll}
                        aria-label={t('packingSlips.selectAll')}
                        title={t('packingSlips.selectAll')}
                        className="rounded border-border-default"
                      />
                    </th>
                    <SortTh col={col('order')} className="px-4 py-3 font-semibold text-foreground-secondary" />
                    <SortTh col={col('customer')} className="px-4 py-3 font-semibold text-foreground-secondary" />
                    <SortTh col={col('created_at')} className="px-4 py-3 font-semibold text-foreground-secondary" />
                    <SortTh col={col('status')} className="px-4 py-3 font-semibold text-foreground-secondary" />
                    <SortTh col={col('total')} align="right" className="px-4 py-3 font-semibold text-foreground-secondary" />
                    <th className="px-4 py-3 text-end font-semibold text-foreground-secondary">{t('packingSlips.documents')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border-default">
                  {orders.map(order => (
                    <tr key={order.id} className="hover:bg-surface transition-colors">
                      <td className="px-4 py-3">
                        <input
                          type="checkbox"
                          checked={selectedIds.has(order.id)}
                          onChange={() => toggleOne(order.id)}
                          className="rounded border-border-default"
                        />
                      </td>
                      <td className="px-4 py-3 font-mono">
                        <a
                          href={ap(`/admin/orders/${order.id}/view`)}
                          className="text-foreground font-medium hover:text-accent-500 hover:underline transition-colors"
                        >
                          #{order.order_number}
                        </a>
                      </td>
                      <td className="px-4 py-3 text-foreground">{order.customer_name || '—'}</td>
                      <td className="px-4 py-3 text-foreground-secondary">
                        {f.date(order.created_at, { day: '2-digit', month: 'short', year: 'numeric' })}
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`inline-block whitespace-nowrap rounded px-1.5 py-0.5 text-[11px] font-medium ${STATUS_COLORS[order.status] || TONE_CLS.muted}`}
                        >
                          {statusLabel(order.status)}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-end tabular-nums whitespace-nowrap text-foreground font-medium">
                        {moneyText(Number(order.total_amount), order.currency || storeCurrency, f.number(Number(order.total_amount), { minimumFractionDigits: 2, maximumFractionDigits: 2 }))}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center justify-end gap-1.5">
                          {rowDocs.map(doc => {
                            const ok = docAvailable(order, doc)
                            return (
                              <button
                                key={doc}
                                type="button"
                                onClick={() => downloadRow(order, [doc])}
                                disabled={!ok || busy === `${order.id}:${doc}`}
                                // i18n-keys: admin.commerce.packingSlips.download.*
                                title={ok ? t(`packingSlips.download.${doc}`) : docMissing(order, doc, t)}
                                // i18n-keys: admin.commerce.packingSlips.docFor.*
                                aria-label={t(`packingSlips.docFor.${doc}`, { number: order.order_number })}
                                className="inline-flex items-center justify-center w-control h-control rounded-lg border border-border-default text-foreground-secondary hover:bg-surface-secondary hover:text-foreground transition-colors disabled:opacity-35 disabled:hover:bg-transparent disabled:cursor-not-allowed"
                              >
                                <Icon d={DOC_META[doc].icon} />
                              </button>
                            )
                          })}
                          <button
                            type="button"
                            onClick={() => downloadRow(order, 'set')}
                            disabled={!docSet.docs.some(d => docAvailable(order, d)) || busy === `${order.id}:set`}
                            title={t('packingSlips.setTitle', { docs: setLabel })}
                            aria-label={t('packingSlips.chosenFor', { number: order.order_number })}
                            className="inline-flex items-center justify-center w-control h-control rounded-lg bg-secondary-500 hover:bg-secondary-600 text-white transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                          >
                            <Icon d={DOWNLOAD_ICON} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
        </ListBusy>

        <div className="px-4 pb-4">
          <InfiniteFooter shown={orders.length} control={list} noun={t('packingSlips.footerNoun')} />
        </div>
      </div>
    </div>
  )
}
