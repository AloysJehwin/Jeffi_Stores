'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'
import { ListFilters, TONE_CLS, fetchJson, useActionToast, useFilterQuery, useInfiniteList, useListSort } from '@/components/admin/kit'
import { useCanWrite, useHasScope } from '@/contexts/AdminScopesContext'
import { PACKING_DEFAULT_DAYS, PACKING_FIELDS, PACKING_SEARCH } from '@/lib/filters/fields/packing-slips'
import PackingSlipsTable from './_components/PackingSlipsTable'
import { useExportRows } from '@/components/admin/export/export-rows'
import {
  DOC_ORDER,
  DOWNLOAD_ICON,
  DocumentSetPicker,
  Icon,
  docAvailable,
  downloadDocuments,
  useDocumentSet,
  type DocKey,
  type DocOrder,
  type SkippedDocs,
} from './_components/order-documents'

export interface Order extends DocOrder {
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
  const india = useStoreIsIndia()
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

        {/* Cards below lg keep the padding they had; the table sits flush. */}
        <div className="p-4 lg:p-0 lg:pb-4">
          <PackingSlipsTable
            list={list}
            filtered={!!filters}
            selected={selectedIds}
            onSelect={setSelectedIds}
            onToggleOne={toggleOne}
            statusColors={STATUS_COLORS}
            statusLabel={statusLabel}
            docs={rowDocs}
            busy={busy}
            setLabel={setLabel}
            several={docSet.docs.length > 1}
            setReady={o => docSet.docs.some(d => docAvailable(o, d))}
            onDownload={downloadRow}
          />
        </div>
      </div>
    </div>
  )
}
