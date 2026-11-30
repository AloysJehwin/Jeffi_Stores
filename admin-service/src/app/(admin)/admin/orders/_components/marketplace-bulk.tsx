'use client'

import { useRouter } from 'next/navigation'
import { Check, ClipboardList, Package, Tag, Truck } from 'lucide-react'
import { api } from '@/components/admin/kit/core'
import type { BulkAction } from '@/components/admin/kit/data-table'
import { useActionToast } from '@/components/admin/kit/toast'
import { isMarketplaceSource } from '@/lib/marketplace/sources'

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
const VERB: Record<Action, string> = { accept: 'Accepted', pack: 'Packed', ready_to_dispatch: 'Marked ready to dispatch' }

export function useMarketplaceBulk(): BulkAction<Row>[] {
  const router = useRouter()
  const toast = useActionToast()

  async function act(action: Action, rows: Row[]) {
    const list = rows.filter(r => canAct(r, action))
    if (!list.length) return toast.warning('None of the selected orders can take this step here.')
    const r = await api<{ done?: number; results?: { id: string; ok: boolean; error?: string }[] }>(`${BASE}/orders/action`, { method: 'POST', json: { action, ids: list.map(o => o.marketplace_order_id) } })
    const failed = r.data.results?.filter(x => !x.ok) ?? []
    const done = r.data.done ?? list.length - failed.length
    if (!r.ok) toast.error(r.data.error || 'Request failed')
    else if (failed.length) toast.warning(`${VERB[action]} ${done}; ${failed.length} failed: ${failed[0].error ?? 'unknown error'}`)
    else toast.success(`${VERB[action]} ${done} order${done === 1 ? '' : 's'}.`)
    router.refresh()
  }

  async function manifest(rows: Row[]) {
    const list = rows.filter(r => mp(r) && r.marketplace_status === 'ready_to_dispatch' && r.source !== 'myntra' && r.source !== 'amazon')
    if (!list.length) return toast.warning('Select ready-to-dispatch AJIO or Flipkart orders.')
    if (list.length > MANIFEST_MAX) return toast.error(`A manifest takes at most ${MANIFEST_MAX} packets; ${list.length} are selected.`)
    const r = await api<{ manifestId?: string; packets?: number }>(`${BASE}/manifest`, { method: 'POST', json: { ids: list.map(o => o.marketplace_order_id) } })
    if (r.ok) toast.success(`Manifest ${r.data.manifestId} created for ${r.data.packets} packet${r.data.packets === 1 ? '' : 's'}.`)
    else toast.error(r.data.error || 'Could not create the manifest')
    router.refresh()
  }

  async function labels(rows: Row[]) {
    const list = rows.filter(r => mp(r) && r.marketplace_status !== 'created' && r.marketplace_status !== 'rejected')
    if (!list.length) return toast.warning('None of the selected orders has a label yet.')
    if (list.length > LABELS_MAX) return toast.error(`Download at most ${LABELS_MAX} labels at a time; ${list.length} are selected.`)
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
      a.download = `${r.source}-label-${r.order_number ?? r.id}.pdf`
      a.click()
      setTimeout(() => URL.revokeObjectURL(url), 10_000)
    }
    if (failed) toast.warning(`${list.length - failed} label${list.length - failed === 1 ? '' : 's'} downloaded; ${failed} could not be fetched.`)
  }

  const icon = (I: typeof Check) => <I className="h-3.5 w-3.5" />
  return [
    { key: 'mp-accept', label: 'Accept', icon: icon(Check), scope: 'orders:write', onRun: rows => act('accept', rows) },
    { key: 'mp-pack', label: 'Mark packed', icon: icon(Package), scope: 'orders:write', onRun: rows => act('pack', rows) },
    { key: 'mp-rtd', label: 'Ready to dispatch', icon: icon(Truck), scope: 'orders:write', onRun: rows => act('ready_to_dispatch', rows) },
    { key: 'mp-labels', label: 'Labels', icon: icon(Tag), onRun: rows => labels(rows) },
    { key: 'mp-manifest', label: 'Create manifest', icon: icon(ClipboardList), scope: 'orders:write', onRun: rows => manifest(rows) },
  ]
}
