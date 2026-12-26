'use client'

import { useState } from 'react'
import { usePathname, useSearchParams } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { returnRefund } from '@jeffi/api-contracts/src/return-refund'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import { CheckCircle2 } from 'lucide-react'
import { useActionToast } from '@/components/admin/kit/toast'
import { useExportRows } from '@/components/admin/export/export-rows'
import {
  Dialog,
  EmptyState,
  ErrorState,
  InfiniteFooter,
  ListBusy,
  ListFilters,
  TextArea,
  badgeCls,
  fetchJson,
  useFilterQuery,
  useInfiniteList,
  useListNav,
  type Tone,
} from '@/components/admin/kit'
import Link from 'next/link'
import { ap } from '@/lib/shared/admin-path'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { fmtQty } from '@/lib/shared/number-display'
import { RETURN_FIELDS, REQUEST_SEARCH } from '@/lib/filters/fields/returns'
import RequestCardsLoading from './_components/RequestCardsLoading'
import Ltr from '@/components/ui/Ltr'

interface ReturnRow {
  id: string
  order_id: string
  order_number: string
  type: 'refund' | 'replacement'
  status: string
  reason: string
  description?: string | null
  admin_notes?: string | null
  return_tracking_number?: string | null
  rvp_awb_number?: string | null
  rvp_created_at?: string | null
  received_at?: string | null
  image_urls?: string[] | null
  valuation_status?: string | null
  valuation_condition?: string | null
  valuation_notes?: string | null
  valuated_at?: string | null
  created_at: string
  customer_name?: string | null
  customer_email?: string | null
  first_name?: string | null
  last_name?: string | null
  user_email?: string | null
  total_amount?: number | null
  currency?: string | null
  /** A withdrawal from the whole order (wholeWithdrawal): what goes back, and the delivery costs in it. */
  withdrawal?: { amount: number; delivery: number }
  /** What the store keeps of the refund (returnChargeFor). */
  return_charge?: number
  items: Array<{
    id: string
    order_item_id: string
    product_id?: string | null
    variant_id?: string | null
    quantity: number
    unit_price: number
    refund_amount: number
    product_name?: string | null
    variant_name?: string | null
  }>
}

const STATUS_KEYS: Record<string, string> = {
  pending_approval: 'pendingApproval',
  approved: 'approved',
  received: 'received',
  completed: 'completed',
  rejected: 'rejected',
}

const STATUS_TONE: Record<string, Tone> = { pending_approval: 'amber', approved: 'blue', received: 'blue' }

const REASON_KEYS: Record<string, string> = {
  defective: 'defective',
  wrong_item: 'wrongItem',
  not_as_described: 'notAsDescribed',
  damaged: 'damaged',
  other: 'other',
  withdrawal: 'withdrawal',
}

const CONDITION_OPTIONS = [
  { value: 'good', color: 'green' },
  { value: 'defective', color: 'red' },
  { value: 'damaged', color: 'red' },
]

const DMY = { day: 'numeric', month: 'numeric', year: 'numeric' } as const

function customerName(row: ReturnRow, unknown: string) {
  const full = `${row.first_name || ''} ${row.last_name || ''}`.trim()
  return full || row.customer_name || unknown
}

function ReturnCard({ row, onValuated }: { row: ReturnRow; onValuated: () => void }) {
  const t = useTranslations('admin.commerce')
  const tc = useTranslations('common')
  const f = useStoreFormatters()
  const money = (n: number) => f.money(n, row.currency ? { currency: row.currency } : undefined)
  const canWrite = useCanWrite('returns:write')
  const [condition, setCondition] = useState<string>('')
  const [notes, setNotes] = useState('')
  const toast = useActionToast()
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null)

  async function handleValuate() {
    if (!condition) {
      setError(t('returns.card.selectCondition'))
      return
    }
    setIsSubmitting(true)
    setError(null)
    try {
      const res = await fetch(`/api/admin/returns/${row.id}/valuate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ condition, notes: notes.trim() || undefined, restock: condition === 'good' }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || t('returns.card.failed'))
      toast.success(t('returns.card.saved'))
      onValuated()
    } catch (err: any) {
      toast.error(err.message)
    } finally {
      setIsSubmitting(false)
    }
  }

  const isReceived = row.status === 'received'
  const alreadyValuated = row.valuation_status === 'approved'
  const refund = returnRefund((row.items ?? []).map(i => parseFloat(String(i.refund_amount))), row.return_charge, Number(row.total_amount ?? Infinity))

  return (
    <div className="bg-surface-elevated border border-border-default rounded-xl overflow-hidden">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 border-b border-border-default bg-surface-secondary">
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href={ap(`/admin/orders/${row.order_id}/view`)}
            className="text-sm font-semibold text-accent-500 hover:text-accent-600 underline"
          >
            #{row.order_number}
          </Link>
          <span
            className={badgeCls(STATUS_TONE[row.status] ?? 'muted')}
          >
            {/* i18n-keys: admin.commerce.returns.status.* */}
            {STATUS_KEYS[row.status] ? t(`returns.status.${STATUS_KEYS[row.status]}`) : row.status}
          </span>
          <span className={`${badgeCls()} capitalize`}>
            {/* i18n-keys: admin.commerce.returns.type.* */}
            {row.type === 'refund' || row.type === 'replacement' ? t(`returns.type.${row.type}`) : row.type}
          </span>
        </div>
        <span className="text-xs text-foreground-muted shrink-0">{f.date(row.created_at, DMY)}</span>
      </div>

      <div className="p-4 space-y-4">
        {/* Customer + reason */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-sm [&>*]:min-w-0">
          <div>
            <p className="text-foreground-secondary text-xs mb-0.5">{t('returns.cols.customer')}</p>
            <p className="font-medium text-foreground">{customerName(row, t('returns.card.unknown'))}</p>
            <p className="text-foreground-muted text-xs break-words">{row.user_email || row.customer_email || ''}</p>
          </div>
          <div>
            <p className="text-foreground-secondary text-xs mb-0.5">{t('returns.cols.reason')}</p>
            {/* i18n-keys: admin.commerce.returns.reason.* */}
            <p className="font-medium text-foreground">{REASON_KEYS[row.reason] ? t(`returns.reason.${REASON_KEYS[row.reason]}`) : row.reason}</p>
          </div>
          {row.rvp_awb_number && (
            <div>
              <p className="text-foreground-secondary text-xs mb-0.5">RVP AWB</p>{/* i18n-ignore */}
              <p className="font-mono text-sm text-foreground break-all"><Ltr>{row.rvp_awb_number}</Ltr></p>
              {row.rvp_created_at && (
                <p className="text-xs text-foreground-muted">
                  {f.date(row.rvp_created_at, DMY)}
                </p>
              )}
            </div>
          )}
          {row.return_tracking_number && (
            <div>
              <p className="text-foreground-secondary text-xs mb-0.5">{t('returns.card.returnTracking')}</p>
              <p className="font-mono text-sm text-foreground break-words"><Ltr>{row.return_tracking_number}</Ltr></p>
            </div>
          )}
          {row.received_at && (
            <div>
              <p className="text-foreground-secondary text-xs mb-0.5">{t('returns.card.receivedAt')}</p>
              <p className="font-medium text-foreground">{f.date(row.received_at, DMY)}</p>
            </div>
          )}
        </div>

        {/* Returned items */}
        {row.items && row.items.length > 0 && (
          <div>
            <p className="text-xs text-foreground-secondary mb-2">
              {refund.charge > 0 && !row.withdrawal ? (
                <>
                  {t('orders.returnReview.itemsReturned')} ({row.items.length}) ·{' '}
                  <span className="font-medium text-foreground">
                    {t('orders.returnReview.refundLessCharge', { gross: money(refund.gross), charge: money(refund.charge), net: money(refund.net) })}
                  </span>
                </>
              ) : (
                t.rich('returns.card.itemsReturned', {
                  count: row.items.length,
                  amount: money(row.withdrawal ? row.withdrawal.amount : refund.gross),
                  total: chunks => <span className="font-medium text-foreground">{chunks}</span>,
                })
              )}
            </p>
            {row.withdrawal && row.withdrawal.delivery > 0 && (
              <p className="text-xs text-foreground-muted mb-2">{t('orders.returnReview.wholeWithdrawal', { delivery: money(row.withdrawal.delivery) })}</p>
            )}
            <div className="divide-y divide-border-default border border-border-default rounded-lg overflow-hidden">
              {row.items.map(item => (
                <div key={item.id} className="flex items-center justify-between px-3 py-2 bg-surface text-sm">
                  <div className="min-w-0 flex-1">
                    <p className="font-medium text-foreground truncate" title={item.product_name ?? undefined}>{item.product_name}</p>
                    {item.variant_name && <p className="text-xs text-foreground-secondary">{item.variant_name}</p>}
                  </div>
                  <div className="text-end tabular-nums flex-shrink-0 ms-4 max-w-[45%]">
                    <p className="text-foreground-secondary text-xs">
                      {t('returns.card.qtyLine', { qty: String(fmtQty(item.quantity)), price: money(parseFloat(String(item.unit_price))) })}
                    </p>
                    <p className="font-medium text-foreground">{money(parseFloat(String(item.refund_amount)))}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Customer description */}
        {row.description && (
          <div>
            <p className="text-xs text-foreground-secondary mb-1">{t('returns.card.description')}</p>
            <p className="text-sm text-foreground bg-surface-secondary rounded-lg border border-border-default px-3 py-2 break-words">
              {row.description}
            </p>
          </div>
        )}

        {/* Customer images */}
        {row.image_urls && row.image_urls.length > 0 && (
          <div>
            <p className="text-xs text-foreground-secondary mb-2">{t('returns.card.photos', { count: row.image_urls.length })}</p>
            <div className="flex gap-2 flex-wrap">
              {row.image_urls.map((url, i) => (
                <button
                  key={i}
                  type="button"
                  onClick={() => setLightboxUrl(url)}
                  className="w-20 h-20 rounded-lg overflow-hidden border border-border-default hover:border-accent-500 transition-colors focus:outline-none focus:ring-2 focus:ring-accent-500"
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={url} alt={t('returns.card.photoN', { n: i + 1 })} className="w-full h-full object-cover" />
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Valuation section — only for received items */}
        {isReceived && (
          <div className="pt-3 border-t border-border-default">
            {alreadyValuated ? (
              <div className="flex items-center gap-2 rounded-lg border border-green-500/40 bg-green-500/5 px-3 py-2 text-sm">
                <CheckCircle2 className="h-4 w-4 flex-shrink-0 text-green-600" />
                <span className="text-foreground">
                  {t.rich(row.valuation_condition === 'good' ? 'returns.card.completeRestock' : 'returns.card.completeNoRestock', {
                    // i18n-keys: admin.commerce.returns.condition.*
                    condition: CONDITION_OPTIONS.some(o => o.value === row.valuation_condition) ? t(`returns.condition.${row.valuation_condition}`) : (row.valuation_condition ?? ''),
                    b: chunks => <strong className="capitalize">{chunks}</strong>,
                  })}
                  {row.valuated_at && (
                    <span className="ms-1 text-foreground-muted">
                      · {f.date(row.valuated_at, DMY)}
                    </span>
                  )}
                </span>
              </div>
            ) : canWrite ? (
              <div className="space-y-3">
                <p className="text-sm font-medium text-foreground">{t('returns.card.itemValuation')}</p>

                {error && <p className="[overflow-wrap:anywhere] text-xs text-red-600 dark:text-red-400">{error}</p>}

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                  {CONDITION_OPTIONS.map(opt => (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => setCondition(opt.value)}
                      className={`px-3 py-2.5 max-md:min-h-control rounded-lg text-sm font-medium border text-start transition-colors ${
                        condition === opt.value
                          ? opt.color === 'green'
                            ? 'border-green-600 bg-green-600 text-white'
                            : 'border-red-600 bg-red-600 text-white'
                          : 'border-border-secondary bg-surface text-foreground-secondary hover:border-accent-500'
                      }`}
                    >
                      {/* i18n-keys: admin.commerce.returns.options.* */}
                      <span className="block">{t(`returns.options.${opt.value}.label`)}</span>
                      <span className="block text-xs mt-0.5 opacity-75">{t(`returns.options.${opt.value}.description`)}</span>
                    </button>
                  ))}
                </div>

                <div>
                  <label className="block text-xs font-medium text-foreground-secondary mb-1">
                    {t('returns.card.notes')}
                  </label>
                  <TextArea
                    value={notes}
                    onChange={e => setNotes(e.target.value)}
                    rows={2}
                    placeholder={t('returns.card.notesPlaceholder')}
                    className="resize-none"
                    />
                </div>

                <button
                  type="button"
                  onClick={handleValuate}
                  disabled={isSubmitting || !condition}
                  className="control-md w-full justify-center bg-accent-500 font-semibold text-white hover:bg-accent-600 disabled:opacity-50"
                >
                  {isSubmitting ? tc('status.saving') : t('returns.card.complete')}
                </button>
              </div>
            ) : null}
          </div>
        )}
      </div>

      {/* Lightbox */}
      <Dialog open={!!lightboxUrl} onClose={() => setLightboxUrl(null)} title={t('returns.card.photo')} size="xl">
        {lightboxUrl && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={lightboxUrl} alt={t('returns.card.photo')} className="mx-auto max-h-[70vh] rounded-lg object-contain" />
        )}
      </Dialog>
    </div>
  )
}

const STATUS_TABS = [
  { key: 'all', labelKey: 'allActive' },
  { key: 'pending_approval', labelKey: 'pendingApproval' },
  { key: 'history', labelKey: 'history' },
]

const OUTCOMES = ['all', 'approved', 'rejected']
const PAGE_SIZE = 20

export default function AdminReturnsClient() {
  const t = useTranslations('admin.commerce')
  const sp = useSearchParams()
  const router = useListNav()
  const pathname = usePathname()
  // The bucket and history outcome live in the URL beside the list filters.
  const activeTab = STATUS_TABS.some(s => s.key === sp.get('bucket')) ? (sp.get('bucket') as string) : 'all'
  const historyFilter = OUTCOMES.includes(sp.get('outcome') || '') ? (sp.get('outcome') as string) : 'all'
  const filters = useFilterQuery(RETURN_FIELDS)
  const setView = (patch: Record<string, string | null>) => {
    const q = new URLSearchParams(sp.toString())
    for (const [k, v] of Object.entries(patch)) {
      if (v) q.set(k, v)
      else q.delete(k)
    }
    router.replace(`${pathname}?${q}`, { scroll: false })
  }

  const list = useInfiniteList<ReturnRow>({
    key: `${activeTab}|${historyFilter}|${filters}`,
    pageSize: PAGE_SIZE,
    getKey: r => r.id,
    fetchPage: async (page, signal) => {
      const q = new URLSearchParams(filters)
      q.set('bucket', activeTab)
      if (activeTab === 'history') q.set('filter', historyFilter)
      q.set('page', String(page))
      q.set('limit', String(PAGE_SIZE))
      const data = await fetchJson(`/api/admin/returns?${q}`, signal)
      return { rows: data.returns || [], total: data.total ?? null, hasMore: data.hasMore }
    },
  })
  const returns = list.rows
  useExportRows('returns', returns.map(r => String(r.id)))

  return (
    <div className="space-y-4">
      {/* Tabs */}
      <div className="flex items-center gap-3 flex-wrap">
        <div className="flex w-fit h-control max-w-full items-stretch gap-1 overflow-x-auto rounded-lg border border-border-default bg-surface-secondary p-0.5 sm:overflow-visible" data-tour="returns.buckets">
          {STATUS_TABS.map(tab => (
            <button
              key={tab.key}
              type="button"
              onClick={() => setView({ bucket: tab.key === 'all' ? null : tab.key, outcome: null })}
              className={`shrink-0 rounded-md px-3 text-sm font-medium transition-colors ${
                activeTab === tab.key
                  ? 'bg-surface-elevated text-foreground shadow-sm'
                  : 'text-foreground-secondary hover:text-foreground'
              }`}
            >
              {/* i18n-keys: admin.commerce.returns.bucket.* */}
              {t(`returns.bucket.${tab.labelKey}`)}
            </button>
          ))}
        </div>

        {activeTab === 'history' && (
          <div className="flex w-fit h-control max-w-full items-stretch gap-1 overflow-x-auto rounded-lg border border-border-default bg-surface-secondary p-0.5 sm:overflow-visible">
            {[
              { key: 'all', label: t('returns.outcome.all') },
              { key: 'approved', label: t('returns.outcome.approved') },
              { key: 'rejected', label: t('returns.outcome.rejected') },
            ].map(f => (
              <button
                key={f.key}
                type="button"
                onClick={() => setView({ outcome: f.key === 'all' ? null : f.key })}
                className={`shrink-0 rounded-md px-3 text-sm font-medium transition-colors ${
                  historyFilter === f.key
                    ? 'bg-surface-elevated text-foreground shadow-sm'
                    : 'text-foreground-secondary hover:text-foreground'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
        )}
      </div>

      <div data-tour="returns.filters"><ListFilters entity="returns" cards="returns.list.kpis" fields={RETURN_FIELDS} search={REQUEST_SEARCH} noun={t('returns.title')} tab="list" exportable /></div>

      <ListBusy busy={list.loading} dim={!list.loading}>
      {list.loading ? (
        <RequestCardsLoading />
      ) : list.error && !returns.length ? (
        <ErrorState body={list.error} />
      ) : returns.length === 0 ? (
        <EmptyState
          title={filters
            ? t('returns.empty.filtered')
            : activeTab === 'history'
              ? historyFilter === 'approved'
                ? t('returns.empty.approved')
                : historyFilter === 'rejected'
                  ? t('returns.empty.rejected')
                  : t('returns.empty.history')
              : t('returns.empty.active')}
        />
      ) : (
        <div className="space-y-3" data-tour="returns.list">
          {returns.map(row => (
            <ReturnCard key={row.id} row={row} onValuated={list.reload} />
          ))}
        </div>
      )}
      </ListBusy>
      <InfiniteFooter shown={returns.length} control={list} noun={t('returns.requestsNoun')} />
    </div>
  )
}
