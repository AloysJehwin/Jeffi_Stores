'use client'

import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { Check, ClipboardList, Package, Tag, Truck } from 'lucide-react'
import { api } from '@/components/admin/kit/core'
import type { BulkAction } from '@/components/admin/kit/data-table'
import { useActionToast } from '@/components/admin/kit/toast'
import { isMarketplaceSource } from '@/lib/marketplace/sources'
import { fileNameFrom } from '@jeffi/api-contracts'

// The queue's bulk actions on All orders: they act on the selected marketplace orders (the rest are skipped).
// Steps that need tracking, a packet size or a pickup slot (Amazon pack/ready, shipping) stay on the order page.

const BASE = '/api/admin/orders/marketplace'
const MANIFEST_MAX = 250
const LABELS_MAX = 10

type Row = { id: string; source: string; marketplace_order_id?: string | null; marketplace_status?: string | null; order_number?: string }
type Action = 'accept' | 'pack' | 'ready_to_dispatch'

const mp = (r: Row) => !!r.marketplace_order_id && isMarketplaceSource(r.source)
const canAct = (r: Row, a: Action) => {
  if (!mp(r)) return false
  if (a === 'accept') return r.marketplace_status === 'created'
  if (r.source === 'amazon') return false
  if (a === 'pack') return r.marketplace_status === 'accepted' && r.source !== 'myntra'
  return r.marketplace_status === 'packed' || (r.marketplace_status === 'accepted' && r.source === 'myntra')
}
const RESULT_KEY: Record<Action, string> = { accept: 'accept', pack: 'pack', ready_to_dispatch: 'readyToDispatch' }

export function useMarketplaceBulk(): BulkAction<Row>[] {
  const t = useTranslations('admin.commerce')
  const router = useRouter()
  const toast = useActionToast()

  async function act(action: Action, rows: Row[]) {
    const list = rows.filter(r => canAct(r, action))
    if (!list.length) return toast.warning(t('orders.bulk.noneEligible'))
    const r = await api<{ done?: number; results?: { id: string; ok: boolean; error?: string }[] }>(`${BASE}/orders/action`, { method: 'POST', json: { action, ids: list.map(o => o.marketplace_order_id) } })
    const failed = r.data.results?.filter(x => !x.ok) ?? []
    const done = r.data.done ?? list.length - failed.length
    if (!r.ok) toast.error(r.data.error || t('orders.bulk.requestFailed'))
    else if (failed.length) toast.warning(t(`orders.bulk.${RESULT_KEY[action]}.partial`, { done, failed: failed.length, error: failed[0].error ?? t('orders.bulk.unknownError') }))
    else toast.success(t(`orders.bulk.${RESULT_KEY[action]}.done`, { count: done }))
    router.refresh()
  }

  async function manifest(rows: Row[]) {
    const list = rows.filter(r => mp(r) && r.marketplace_status === 'ready_to_dispatch' && r.source !== 'myntra' && r.source !== 'amazon')
    if (!list.length) return toast.warning(t('orders.bulk.selectForManifest'))
    if (list.length > MANIFEST_MAX) return toast.error(t('orders.bulk.manifestLimit', { max: MANIFEST_MAX, count: list.length }))
    const r = await api<{ manifestId?: string; packets?: number }>(`${BASE}/manifest`, { method: 'POST', json: { ids: list.map(o => o.marketplace_order_id) } })
    if (r.ok) toast.success(t('orders.bulk.manifestCreated', { id: String(r.data.manifestId), count: r.data.packets ?? 0 }))
    else toast.error(r.data.error || t('orders.bulk.manifestFailed'))
    router.refresh()
  }

  async function labels(rows: Row[]) {
    const list = rows.filter(r => mp(r) && r.marketplace_status !== 'created' && r.marketplace_status !== 'rejected')
    if (!list.length) return toast.warning(t('orders.bulk.noLabels'))
    if (list.length > LABELS_MAX) return toast.error(t('orders.bulk.labelLimit', { max: LABELS_MAX, count: list.length }))
    let failed = 0
    for (const r of list) {
      const res = await fetch(`${BASE}/orders/${r.marketplace_order_id}/document?kind=label`, { credentials: 'include', headers: { 'x-requested-with': 'fetch' } })
      if (!res.ok) {
        failed++
        continue
      }
      const url = URL.createObjectURL(await res.blob())
      const a = document.createElement('a')
      a.href = url
      a.download = fileNameFrom(res, 'label.pdf')
      a.click()
      setTimeout(() => URL.revokeObjectURL(url), 10_000)
    }
    if (failed) toast.warning(t('orders.bulk.labelsPartial', { count: list.length - failed, failed }))
  }

  const when = (rows: Row[]) => rows.some(mp)
  const icon = (I: typeof Check) => <I className="h-3.5 w-3.5" />
  return [
    { key: 'mp-accept', label: t('orders.bulk.accept.label'), icon: icon(Check), when, scope: 'orders:write', onRun: rows => act('accept', rows) },
    { key: 'mp-pack', label: t('orders.bulk.pack.label'), icon: icon(Package), when, scope: 'orders:write', onRun: rows => act('pack', rows) },
    { key: 'mp-rtd', label: t('orders.bulk.readyToDispatch.label'), icon: icon(Truck), when, scope: 'orders:write', onRun: rows => act('ready_to_dispatch', rows) },
    { key: 'mp-labels', label: t('orders.bulk.labels'), icon: icon(Tag), when, onRun: rows => labels(rows) },
    { key: 'mp-manifest', label: t('orders.bulk.createManifest'), icon: icon(ClipboardList), when, scope: 'orders:write', onRun: rows => manifest(rows) },
  ]
}
