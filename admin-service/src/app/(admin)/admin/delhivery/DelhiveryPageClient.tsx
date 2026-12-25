'use client'

import { Fragment, useCallback, useEffect, useMemo, useState } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { codeLabel } from '@/lib/i18n/code-label'
import { createFormatters } from '@jeffi/i18n'
import { pickupStatusWord } from './_components/delhivery-insights'
import { useActionToast } from '@/components/admin/kit/toast'
import { Pager, usePagedRows } from '@/components/admin/kit/pager'
import { LoadingTable, Sk } from '@/components/admin/kit/skeleton'
import { MobileSort, SortTh, useListSort, type SortCol } from '@/components/admin/kit/list-sort'
import { TONE_CLS } from '@/components/admin/kit/tones'
import Link from 'next/link'
import AdminSelect from '@/components/admin/AdminSelect'
import { ExportButton } from '@/components/admin/export/ExportButton'
import { ap } from '@/lib/shared/admin-path'
import DatePicker from '@/components/ui/DatePicker'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { useLiveRefresh } from '@/lib/client/live-refresh'
import EligibleOrdersMobileList from './_components/EligibleOrdersMobileList'
import PickupHistoryMobileList from './_components/PickupHistoryMobileList'
import Ltr from '@/components/ui/Ltr'

type DefaultWarehouse = {
  pickupLocation: string
  sellerName: string
  sellerAddress: string
  sellerPhone: string
  originPincode: string
}

type EligibleOrder = {
  id: string
  order_number: string
  awb_number: string
  status: string
  created_at: string
  customer_name: string
  city: string
  state: string
  postal_code: string
}

type PickupRequest = {
  id: string
  pickup_id: string | null
  pickup_date: string
  awb_count: number
  awbs: string[]
  raw_response: Record<string, unknown> | null
  pickup_status: 'pending' | 'picked_up' | 'failed'
  created_at: string
}

type Translate = (key: string) => string

const orderColumns = (t: Translate): SortCol[] => [
  { key: 'order', label: t('delhivery.col.order') },
  { key: 'awb', label: 'AWB' },
  { key: 'customer', label: t('delhivery.col.customer') },
  { key: 'destination', label: t('delhivery.col.destination') },
  { key: 'placed', label: t('delhivery.col.placed'), type: 'date' },
  { key: 'status', label: t('delhivery.col.status') },
]
const ORDER_SORT: Record<string, (o: EligibleOrder) => string | number> = {
  order: o => o.order_number || o.id,
  awb: o => o.awb_number || '',
  customer: o => (o.customer_name || '').toLowerCase(),
  destination: o => [o.city, o.state, o.postal_code].filter(Boolean).join(', ').toLowerCase(),
  placed: o => new Date(o.created_at).getTime(),
  status: o => o.status || '',
}
const pickupColumns = (t: (key: string, v?: Record<string, string>) => string, carrier: string): SortCol[] => [
  { key: 'pickup_date', label: t('delhivery.col.pickupDate'), type: 'date' },
  { key: 'pickup_id', label: t('delhivery.col.delhiveryId', { carrier }) },
  { key: 'awbs', label: 'AWBs', type: 'number' },
  { key: 'created_at', label: t('delhivery.col.requestedAt'), type: 'date' },
  { key: 'status', label: t('delhivery.col.status') },
]
const PICKUP_SORT: Record<string, (r: PickupRequest) => string | number> = {
  pickup_date: r => new Date(r.pickup_date).getTime(),
  pickup_id: r => r.pickup_id || '',
  awbs: r => r.awb_count,
  created_at: r => new Date(r.created_at).getTime(),
  status: r => r.pickup_status || 'pending',
}

/** In-memory sort of a fully loaded list by its header's key; no key keeps the API's order. */
function sortRows<T>(rows: T[], key: string | null, dir: 'asc' | 'desc', by: Record<string, (r: T) => string | number>): T[] {
  const f = key && Object.hasOwn(by, key) ? by[key] : null
  if (!f) return rows
  const out = [...rows].sort((a, b) => {
    const x = f(a)
    const y = f(b)
    return x < y ? -1 : x > y ? 1 : 0
  })
  return dir === 'desc' ? out.reverse() : out
}

function todayIST(): string {
  const now = new Date()
  const ist = new Date(now.getTime() + 5.5 * 60 * 60 * 1000)
  return ist.toISOString().slice(0, 10)
}

function OwnCarrierNote({ carrier }: { carrier: string }) {
  const t = useTranslations('admin.commerce')
  return (
    <div className="rounded-xl border border-border-default bg-surface-elevated p-4 sm:p-5">
      <h2 className="text-sm font-semibold uppercase tracking-wide text-foreground">{t('delhivery.accountTitle', { carrier })}</h2>
      <p className="text-sm text-foreground-secondary mt-1">
        {t('delhivery.ownNote', { carrier })}
      </p>
    </div>
  )
}

function CentralCarrierNote({ carrier }: { carrier: string }) {
  const t = useTranslations('admin.commerce')
  return (
    <div className="rounded-xl border border-border-default bg-surface-elevated p-4 sm:p-5">
      <h2 className="text-sm font-semibold uppercase tracking-wide text-foreground">{t('delhivery.accountTitle', { carrier })}</h2>
      <p className="text-sm text-foreground-secondary mt-1">{t('delhivery.centralNote')}</p>
    </div>
  )
}

type Warehouse = {
  warehouseId?: string
  name: string
  pin: string
  phone: string
  address: string
  active: boolean
}

const STATUS_STYLES: Record<PickupRequest['pickup_status'], string> = {
  pending: TONE_CLS.amber,
  picked_up: TONE_CLS.green,
  failed: TONE_CLS.red,
}

export type DeliveryMode = 'central' | 'own' | 'platform'

/** One carrier's pickups: its eligible orders, pickup history and requests. */
export default function DelhiveryPageClient({
  carrier,
  carrierLabel,
  deliveryMode,
  defaultWarehouse,
}: {
  carrier: 'delhivery' | 'shiprocket'
  carrierLabel: string
  deliveryMode: DeliveryMode
  defaultWarehouse: DefaultWarehouse
}) {
  const t = useTranslations('admin.commerce')
  const tc = useTranslations('common')
  const tw = useTranslations('admin.warehouses')
  const formatters = createFormatters(useLocale())
  const dayTime = (v: string) => formatters.date(v, { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })
  const ORDER_COLS = orderColumns(t)
  const PICKUP_COLS = pickupColumns(t, carrierLabel)
  const STATUS_OPTIONS: { value: PickupRequest['pickup_status']; label: string }[] = [
    { value: 'pending', label: tc('status.pending') },
    { value: 'picked_up', label: t('delhivery.pickedUpOption') },
    { value: 'failed', label: tc('status.failed') },
  ]
  const canWrite = useCanWrite('delhivery:write')
  const [orders, setOrders] = useState<EligibleOrder[]>([])
  const [pickupHistory, setPickupHistory] = useState<PickupRequest[]>([])
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [pickupDate, setPickupDate] = useState(todayIST())
  const [pickupLocations, setPickupLocations] = useState<Warehouse[]>([])
  const [pickupLocation, setPickupLocation] = useState<string>((carrier === 'delhivery' && defaultWarehouse.pickupLocation) || '')
  const [loading, setLoading] = useState(true)
  const [submitting, setSubmitting] = useState(false)
  const [updatingId, setUpdatingId] = useState<string | null>(null)
  const toast = useActionToast()
  const setResult = useCallback(
    (r: { success: boolean; message: string; details?: string } | null) =>
      r && toast.result({ ok: r.success, text: r.details ? `${r.message} ${r.details}` : r.message }),
    [toast]
  )
  const [slot, setSlot] = useState('14:00')
  const [packageCount, setPackageCount] = useState('')
  const [resched, setResched] = useState<{ id: string; date: string; slot: string } | null>(null)
  const [addAwbFor, setAddAwbFor] = useState<string | null>(null)
  const [addAwbOrderId, setAddAwbOrderId] = useState<string>('')
  const [addAwbLoading, setAddAwbLoading] = useState(false)
  const [refreshingId, setRefreshingId] = useState<string | null>(null)
  const [downloadingId, setDownloadingId] = useState<string | null>(null)

  // The endpoint already caps these (100 eligible orders, 20 pickups); the pickup request spans the
  // whole eligible set, so they arrive in one payload and are shown 10 at a time.
  const orderSort = useListSort('eligible')
  const pickupSort = useListSort('pickups')
  const sortedOrders = useMemo(() => sortRows(orders, orderSort.sort, orderSort.dir, ORDER_SORT), [orders, orderSort.sort, orderSort.dir])
  const sortedHistory = useMemo(() => sortRows(pickupHistory, pickupSort.sort, pickupSort.dir, PICKUP_SORT), [pickupHistory, pickupSort.sort, pickupSort.dir])
  const { shown: pagedOrders, pager: ordersPager } = usePagedRows(sortedOrders, 10, `${orderSort.sort}|${orderSort.dir}`)
  const { shown: pagedHistory, pager: historyPager } = usePagedRows(sortedHistory, 10, `${pickupSort.sort}|${pickupSort.dir}`)

  // Quiet: no skeleton and an error keeps the rows; keepSelection (live refresh) keeps the ticks on rows still listed.
  const loadData = (quiet = false, keepSelection = false) => {
    if (!quiet) setLoading(true)
    fetch(`/api/admin/delhivery/pickup-request?provider=${carrier}`)
      .then(r => (quiet && !r.ok ? Promise.reject(new Error(String(r.status))) : r.json()))
      .then(d => {
        const list: EligibleOrder[] = d.orders || []
        setOrders(list)
        setPickupHistory(d.pickupHistory || [])
        setSelected(prev => new Set(list.filter(o => !keepSelection || prev.has(o.id)).map(o => o.id)))
      })
      .catch(() => {
        if (!quiet) setOrders([])
      })
      .finally(() => {
        if (!quiet) setLoading(false)
      })
  }

  useEffect(() => {
    loadData()
  }, [])
  useLiveRefresh(() => loadData(true, true))

  useEffect(() => {
    const seed: Warehouse[] = defaultWarehouse.pickupLocation && carrier === 'delhivery'
      ? [
          {
            name: defaultWarehouse.pickupLocation,
            pin: defaultWarehouse.originPincode || '',
            phone: '',
            address: defaultWarehouse.sellerAddress || '',
            active: true,
          },
        ]
      : []
    fetch('/api/admin/warehouses?active=1')
      .then(r => r.json())
      .then(d => {
        type Prov = { provider: string; status: string; remote_name: string | null }
        type Wh = { id: string; pincode: string | null; phone: string | null; address: string | null; providers?: Prov[] }
        const synced: Warehouse[] = ((d.warehouses ?? []) as Wh[]).flatMap(w => {
          const p = w.providers?.find(x => x.provider === carrier && x.status === 'synced' && x.remote_name)
          // Only Delhivery pickups go through the warehouse flow (slot, package count); other carriers book per shipment.
          return p ? [{ warehouseId: carrier === 'delhivery' ? w.id : undefined, name: p.remote_name!, pin: w.pincode ?? '', phone: w.phone ?? '', address: w.address ?? '', active: true }] : []
        })
        const locs: Warehouse[] = synced.length ? synced : seed
        setPickupLocations(locs)
        if (locs.length && !locs.some(l => l.name === pickupLocation)) {
          setPickupLocation((carrier === 'delhivery' && defaultWarehouse.pickupLocation) || locs[0].name)
        }
      })
      .catch(() => {
        setPickupLocations(seed)
      })
  }, [])

  const toggleAll = () => {
    if (selected.size === orders.length) setSelected(new Set())
    else setSelected(new Set(orders.map(o => o.id)))
  }

  const toggle = (id: string) => {
    const next = new Set(selected)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    setSelected(next)
  }

  const handleSubmit = async () => {
    if (selected.size === 0) return
    setSubmitting(true)
    setResult(null)
    try {
      // A pickup address that is a warehouse goes through the warehouses route (time slot, package count).
      const wh = pickupLocations.find(l => l.name === pickupLocation)?.warehouseId
      const res = await fetch(wh ? '/api/admin/warehouses/pickups' : '/api/admin/delhivery/pickup-request', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(
          wh
            ? { warehouseId: wh, orderIds: Array.from(selected), pickupDate, slot, packageCount: packageCount ? Number(packageCount) : null }
            : { orderIds: Array.from(selected), pickupDate, pickupLocation, provider: carrier }
        ),
      })
      const data = await res.json()
      if (!res.ok) {
        setResult({ success: false, message: data.error || t('delhivery.msg.failed'), details: data.details })
      } else {
        setResult({
          success: true,
          message: t('delhivery.msg.sent', { count: data.orderCount, date: data.pickupDate ?? pickupDate }),
        })
        loadData(true)
      }
    } catch (err: any) {
      setResult({ success: false, message: err.message || t('delhivery.msg.requestFailed') })
    } finally {
      setSubmitting(false)
    }
  }

  const handleStatusChange = async (req: PickupRequest, newStatus: PickupRequest['pickup_status']) => {
    setUpdatingId(req.id)
    try {
      const res = await fetch('/api/admin/delhivery/pickup-request', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: req.id, pickup_status: newStatus }),
      })
      if (res.ok) {
        setPickupHistory(prev => prev.map(r => (r.id === req.id ? { ...r, pickup_status: newStatus } : r)))
        if (newStatus === 'failed') loadData(true)
      }
    } finally {
      setUpdatingId(null)
    }
  }

  const handleAddAwb = async (pickupId: string) => {
    if (!addAwbOrderId) return
    setAddAwbLoading(true)
    try {
      const res = await fetch('/api/admin/delhivery/pickup-request', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: pickupId, add_awb_order_id: addAwbOrderId }),
      })
      const data = await res.json()
      if (!res.ok) {
        setResult({ success: false, message: data.error || t('delhivery.msg.addAwbFailed') })
      } else {
        setPickupHistory(prev =>
          prev.map(r => {
            if (r.id !== pickupId) return r
            return { ...r, awbs: [...r.awbs, data.awb], awb_count: r.awb_count + 1 }
          })
        )
        setOrders(prev => prev.filter(o => o.id !== addAwbOrderId))
        setSelected(prev => {
          const n = new Set(prev)
          n.delete(addAwbOrderId)
          return n
        })
        setResult({ success: true, message: t('delhivery.msg.awbAdded', { awb: data.awb }) })
        setAddAwbFor(null)
        setAddAwbOrderId('')
      }
    } catch (err: any) {
      setResult({ success: false, message: err.message || t('delhivery.msg.requestFailed') })
    } finally {
      setAddAwbLoading(false)
    }
  }

  const handleReschedule = async () => {
    if (!resched) return
    const res = await fetch(`/api/admin/warehouses/pickups/${resched.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ date: resched.date, slot: resched.slot }),
    })
    const data = await res.json().catch(() => ({}))
    if (!res.ok) return setResult({ success: false, message: data.error || tw('pickups.rescheduleFailed'), details: data.details })
    setResched(null)
    setResult({ success: true, message: tw('pickups.rescheduled') })
    loadData(true)
  }

  const handleCancel = async (id: string) => {
    const res = await fetch(`/api/admin/warehouses/pickups/${id}`, { method: 'DELETE' })
    const data = await res.json().catch(() => ({}))
    if (!res.ok) return setResult({ success: false, message: data.error || tw('pickups.cancelFailed') })
    setResult({ success: true, message: tw('pickups.cancelled') })
    loadData(true)
  }

  const handlePollAll = async () => {
    const res = await fetch('/api/admin/warehouses/pickups/poll', { method: 'POST' })
    const data = await res.json().catch(() => ({}))
    if (!res.ok) return setResult({ success: false, message: data.error || tw('pickups.pollFailed') })
    setResult({ success: true, message: tw('pickups.polled', { checked: data.checked ?? 0, updated: data.updated ?? 0 }) })
    loadData(true)
  }

  const handleRefresh = async (req: PickupRequest) => {
    setRefreshingId(req.id)
    try {
      const res = await fetch(`/api/admin/delhivery/pickup-request?poll=${req.id}`)
      const data = await res.json()
      if (!res.ok) {
        setResult({ success: false, message: data.error || t('delhivery.msg.refreshFailed') })
      } else if (data.updated) {
        setPickupHistory(prev => prev.map(r => (r.id === req.id ? { ...r, pickup_status: data.pickup_status } : r)))
        setResult({
          success: true,
          message: t('delhivery.msg.statusUpdated', { id: req.pickup_id ?? req.id.slice(0, 8), status: pickupStatusWord(t, data.pickup_status) }),
        })
        if (data.pickup_status === 'picked_up') loadData(true)
      } else {
        setResult({ success: true, message: t('delhivery.msg.noChange', { status: pickupStatusWord(t, data.pickup_status) }) })
      }
    } catch (err: any) {
      setResult({ success: false, message: err.message || t('delhivery.msg.refreshFailed') })
    } finally {
      setRefreshingId(null)
    }
  }

  const handleDownloadLabels = async (req: PickupRequest) => {
    setDownloadingId(req.id)
    try {
      const res = await fetch(`/api/admin/delhivery/pickup-request/${req.id}/labels`, { credentials: 'include' })
      if (!res.ok) {
        const data = await res.json().catch(() => ({}))
        setResult({ success: false, message: data.error || t('delhivery.msg.labelsFailed') })
        return
      }
      const blob = await res.blob()
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `pickup-labels-${(req.pickup_id || req.id.slice(0, 8)).replace(/[^a-zA-Z0-9-]/g, '-')}.pdf`
      a.click()
      URL.revokeObjectURL(url)
    } catch (err: any) {
      setResult({ success: false, message: err.message || t('delhivery.msg.labelsFailed') })
    } finally {
      setDownloadingId(null)
    }
  }

  return (
    <div className="space-y-5 max-md:space-y-4">
      {/* An own-account tenant is billed by Delhivery and manages its token in the ecom portal.
          Platform-Delhivery tenants are billed by wallet per AWB — the wallet lives on the common
          Wallet page + top-nav badge now, so it is not duplicated here. */}
      {deliveryMode === 'own' && <OwnCarrierNote carrier={carrierLabel} />}
      {deliveryMode === 'central' && <CentralCarrierNote carrier={carrierLabel} />}

      <p className="text-sm text-foreground-secondary">
        <Link href={ap('/admin/warehouses?view=warehouses')} className="text-accent-500 hover:underline">
          {tw('delhivery.manage')}
        </Link>
      </p>

      <div data-card="" className="rounded-xl border border-border-default bg-surface-elevated" data-tour="delhivery.eligible">
        <div className="px-4 py-4 sm:px-5 border-b border-border-default flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <h2 className="text-sm font-semibold uppercase tracking-wide text-foreground">{t('delhivery.eligible.title')}</h2>
            {loading ? <Sk className="h-3.5 w-16" /> : <span className="text-sm text-foreground-secondary">{t('delhivery.eligible.found', { count: orders.length })}</span>}
          </div>
          <div className="flex flex-wrap items-center gap-4 w-full lg:w-auto">
            {pickupLocations.length > 0 && (
              <div className="flex items-center gap-2">
                <label className="text-sm text-foreground-secondary">{t('delhivery.eligible.pickupAddress')}</label>
                <AdminSelect
                  sm
                  value={pickupLocation}
                  onChange={setPickupLocation}
                  options={pickupLocations.map(l => ({ value: l.name, label: l.name }))}
                  className="min-w-[9rem] sm:min-w-48"
                />
              </div>
            )}
            <div className="flex items-center gap-2">
              <label className="text-sm text-foreground-secondary">{t('delhivery.col.pickupDateShort')}</label>
              <DatePicker value={pickupDate} min={todayIST()} onChange={setPickupDate} />
            </div>
            {pickupLocations.find(l => l.name === pickupLocation)?.warehouseId && (
              <>
                <div className="flex items-center gap-2">
                  <label className="text-sm text-foreground-secondary">{tw('pickups.slot')}</label>
                  <AdminSelect sm value={slot} onChange={setSlot} options={['10:00', '12:00', '14:00', '16:00', '18:00'].map(v => ({ value: v, label: v }))} className="w-24" />
                </div>
                <div className="flex items-center gap-2">
                  <label className="text-sm text-foreground-secondary" htmlFor="pickup-packages">{tw('pickups.packages')}</label>
                  <input
                    id="pickup-packages"
                    type="number"
                    min={1}
                    value={packageCount}
                    placeholder={String(selected.size)}
                    onChange={e => setPackageCount(e.target.value)}
                    className="h-control w-20 rounded-lg border border-border-default bg-surface px-2 text-sm tabular-nums"
                  />
                </div>
              </>
            )}
            <ExportButton exportKey="delhivery.eligible-orders" />
          </div>
        </div>

        {loading ? (
          <LoadingTable bare rows={6} columns={ORDER_COLS.map(c => c.label)} />
        ) : orders.length === 0 ? (
          <div className="p-8 text-center text-foreground-muted">
            <svg className="w-12 h-12 mx-auto mb-3 opacity-40" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={1.5}
                d="M20 7l-8-4-8 4m16 0l-8 4m8-4v10l-8 4m0-10L4 7m8 4v10M4 7v10l8 4"
              />
            </svg>
            <p>{t('delhivery.eligible.empty')}</p>
          </div>
        ) : (
          <>
            <div className="md:hidden p-4 space-y-3">
              <MobileSort cols={ORDER_COLS} ns="eligible" />
              <EligibleOrdersMobileList orders={pagedOrders} selected={selected} onToggle={toggle} />
            </div>
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-border-default bg-surface-secondary">
                    <th className="px-4 py-3 text-start">
                      <input
                        type="checkbox"
                        checked={selected.size === orders.length}
                        onChange={toggleAll}
                        className="w-4 h-4 rounded border-border-default accent-accent-500"
                      />
                    </th>
                    {ORDER_COLS.map(c => (
                      <SortTh key={c.key} ns="eligible" col={c} className={`px-4 py-3 font-medium text-foreground-secondary ${c.key === 'placed' ? 'hidden lg:table-cell' : ''}`} />
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {pagedOrders.map(order => (
                    <tr
                      key={order.id}
                      className="border-b border-border-default last:border-0 hover:bg-surface-secondary/50"
                    >
                      <td className="px-4 py-3">
                        <input
                          type="checkbox"
                          checked={selected.has(order.id)}
                          onChange={() => toggle(order.id)}
                          className="w-4 h-4 rounded border-border-default accent-accent-500"
                        />
                      </td>
                      <td className="px-4 py-3">
                        <Link
                          href={ap(`/admin/orders/${order.id}/view`)}
                          className="font-mono text-accent-500 hover:underline"
                        >
                          #{order.order_number || order.id.slice(0, 8)}
                        </Link>
                      </td>
                      <td className="px-4 py-3 font-mono text-foreground"><Ltr>{order.awb_number}</Ltr></td>
                      <td className="px-4 py-3 text-foreground">{order.customer_name}</td>
                      <td className="px-4 py-3 text-foreground-secondary">
                        {[order.city, order.state, order.postal_code].filter(Boolean).join(', ')}
                      </td>
                      <td className="hidden px-4 py-3 text-foreground-secondary lg:table-cell">
                        {dayTime(order.created_at)}
                      </td>
                      <td className="px-4 py-3">
                        <span className="inline-block rounded bg-blue-500/10 px-1.5 py-0.5 text-[11px] font-medium capitalize text-blue-700 dark:text-blue-400">
                          {codeLabel(t, 'orders.status', order.status)}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <Pager control={ordersPager} noun={t('delhivery.eligible.ordersNoun')} className="px-4 pb-3 sm:px-5" />

            <div className="px-4 py-4 sm:px-5 border-t border-border-default flex flex-wrap items-center justify-between gap-3">
              <p className="text-sm text-foreground-secondary">
                {t('delhivery.eligible.selected', { selected: selected.size, total: orders.length })}
              </p>
              {canWrite && (
                <button
                  onClick={handleSubmit}
                  data-tour="delhivery.request"
                  disabled={submitting || selected.size === 0}
                  className="px-5 h-control whitespace-nowrap text-sm font-semibold rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white transition-colors flex items-center gap-2"
                >
                  {submitting ? (
                    <>
                      <svg className="animate-spin w-4 h-4" fill="none" viewBox="0 0 24 24">
                        <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                        <path
                          className="opacity-75"
                          fill="currentColor"
                          d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"
                        />
                      </svg>
                      {t('delhivery.eligible.sending')}
                    </>
                  ) : (
                    <>
                      <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          strokeWidth={2}
                          d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z"
                        />
                      </svg>
                      {t('delhivery.eligible.request', { count: selected.size })}
                    </>
                  )}
                </button>
              )}
            </div>
          </>
        )}
      </div>

      {pickupHistory.length > 0 && (
        <div data-card="" className="rounded-xl border border-border-default bg-surface-elevated">
          <div className="px-4 py-4 sm:px-5 border-b border-border-default flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <h2 className="text-sm font-semibold uppercase tracking-wide text-foreground">{t('delhivery.history.title')}</h2>
              <p className="text-sm text-foreground-secondary mt-0.5">
                {t('delhivery.history.hint')}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {canWrite && (
                <button type="button" onClick={handlePollAll} className="h-control px-3 rounded-lg border border-border-default text-sm text-foreground-secondary hover:text-foreground whitespace-nowrap">
                  {tw('pickups.poll')}
                </button>
              )}
              <ExportButton exportKey="delhivery.pickups" />
            </div>
          </div>
          <div className="md:hidden px-4 py-4 space-y-3">
            <MobileSort cols={PICKUP_COLS} ns="pickups" />
            <PickupHistoryMobileList
              requests={pagedHistory}
              canWrite={canWrite}
              statusStyles={STATUS_STYLES}
              statusOptions={STATUS_OPTIONS}
              downloadingId={downloadingId}
              refreshingId={refreshingId}
              updatingId={updatingId}
              onDownloadLabels={handleDownloadLabels}
              onRefresh={handleRefresh}
              onStatusChange={handleStatusChange}
            />
            {canWrite &&
              pagedHistory
                .filter(r => r.pickup_status === 'pending')
                .map(r => (
                  <div key={`${r.id}-m`} className="flex flex-wrap items-center gap-2 text-sm">
                    <span className="font-mono text-foreground-secondary">{r.pickup_id ?? r.id.slice(0, 8)}</span>
                    <button type="button" onClick={() => setResched(resched?.id === r.id ? null : { id: r.id, date: r.pickup_date.slice(0, 10), slot: '14:00' })} className="h-control px-3 rounded-lg border border-border-default text-foreground-secondary">{tw('pickups.reschedule')}</button>
                    <button type="button" onClick={() => handleCancel(r.id)} className="h-control px-3 rounded-lg border border-red-500/40 text-red-600">{tw('pickups.cancel')}</button>
                  </div>
                ))}
          </div>
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border-default bg-surface-secondary">
                  {PICKUP_COLS.map(c => (
                    <SortTh key={c.key} ns="pickups" col={c} className={`px-4 py-3 font-medium text-foreground-secondary ${c.key === 'created_at' ? 'hidden lg:table-cell' : ''}`} />
                  ))}
                  <th className="px-4 py-3 text-end font-medium text-foreground-secondary">{t('delhivery.history.actions')}</th>
                </tr>
              </thead>
              <tbody>
                {pagedHistory.map(req => {
                  const awbs = req.awbs ?? []
                  const status = req.pickup_status || 'pending'
                  return (
                    <Fragment key={req.id}>
                      <tr className="border-b border-border-default last:border-0 hover:bg-surface-secondary/50">
                        <td className="px-4 py-3 text-foreground font-medium whitespace-nowrap">
                          {formatters.date(req.pickup_date, { day: '2-digit', month: 'short', year: 'numeric' })}
                        </td>
                        <td className="px-4 py-3 font-mono text-foreground-secondary">
                          {req.pickup_id ?? <span className="italic text-foreground-muted">—</span>}
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex flex-wrap gap-1">
                            {awbs.map(awb => (
                              <span
                                key={awb}
                                className="px-1.5 py-0.5 rounded bg-surface-secondary font-mono text-xs text-foreground"
                              >
                                {awb}
                              </span>
                            ))}
                            <span className="text-xs text-foreground-secondary self-center">({req.awb_count})</span>
                          </div>
                        </td>
                        <td className="hidden px-4 py-3 text-foreground-secondary whitespace-nowrap lg:table-cell">
                          {dayTime(req.created_at)}
                        </td>
                        <td className="px-4 py-3">
                          <span
                            className={`inline-block whitespace-nowrap rounded px-1.5 py-0.5 text-[11px] font-medium capitalize ${STATUS_STYLES[status] ?? STATUS_STYLES.pending}`}
                          >
                            {pickupStatusWord(t, status)}
                          </span>
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex flex-wrap items-center justify-end gap-2 lg:flex-nowrap">
                            {awbs.length > 0 && (
                              <button
                                onClick={() => handleDownloadLabels(req)}
                                disabled={downloadingId === req.id}
                                title={t('delhivery.history.labelsTitle')}
                                className="h-control px-3 flex items-center gap-1.5 rounded-lg border border-border-default text-foreground-secondary hover:text-foreground hover:border-accent-500 disabled:opacity-50 transition-colors whitespace-nowrap"
                              >
                                {downloadingId === req.id ? (
                                  <svg className="animate-spin w-3.5 h-3.5" fill="none" viewBox="0 0 24 24">
                                    <circle
                                      className="opacity-25"
                                      cx="12"
                                      cy="12"
                                      r="10"
                                      stroke="currentColor"
                                      strokeWidth="4"
                                    />
                                    <path
                                      className="opacity-75"
                                      fill="currentColor"
                                      d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"
                                    />
                                  </svg>
                                ) : (
                                  <svg
                                    className="w-3.5 h-3.5"
                                    fill="none"
                                    viewBox="0 0 24 24"
                                    stroke="currentColor"
                                    strokeWidth={2}
                                  >
                                    <path
                                      strokeLinecap="round"
                                      strokeLinejoin="round"
                                      d="M12 10v6m0 0l-3-3m3 3l3-3m2 8H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z"
                                    />
                                  </svg>
                                )}
                                <span className="text-sm font-medium">{t('delhivery.history.labels')}</span>
                              </button>
                            )}
                            {req.pickup_status === 'pending' && (
                              <button
                                onClick={() => handleRefresh(req)}
                                disabled={refreshingId === req.id}
                                title={t('delhivery.history.pollTitle')}
                                aria-label={t('delhivery.history.pollTitle')}
                                className="h-control w-8 shrink-0 flex items-center justify-center rounded-lg border border-border-default text-foreground-secondary hover:text-foreground hover:border-accent-500 disabled:opacity-50 transition-colors"
                              >
                                <svg
                                  className={`w-3.5 h-3.5 ${refreshingId === req.id ? 'animate-spin' : ''}`}
                                  fill="none"
                                  viewBox="0 0 24 24"
                                  stroke="currentColor"
                                  strokeWidth={2}
                                >
                                  <path
                                    strokeLinecap="round"
                                    strokeLinejoin="round"
                                    d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"
                                  />
                                </svg>
                              </button>
                            )}
                            {req.pickup_status === 'pending' && canWrite && (
                              <>
                                <button
                                  onClick={() => setResched(resched?.id === req.id ? null : { id: req.id, date: req.pickup_date.slice(0, 10), slot: '14:00' })}
                                  className="h-control px-3 rounded-lg border border-border-default text-sm text-foreground-secondary hover:text-foreground hover:border-accent-500 transition-colors whitespace-nowrap"
                                >
                                  {tw('pickups.reschedule')}
                                </button>
                                <button
                                  onClick={() => handleCancel(req.id)}
                                  title={tw('pickups.cancelNote')}
                                  className="h-control px-3 rounded-lg border border-red-500/40 text-sm text-red-600 hover:bg-red-500/10 transition-colors whitespace-nowrap dark:text-red-400"
                                >
                                  {tw('pickups.cancel')}
                                </button>
                              </>
                            )}
                            {req.pickup_status === 'pending' && orders.length > 0 && canWrite && (
                              <button
                                onClick={() => {
                                  setAddAwbFor(addAwbFor === req.id ? null : req.id)
                                  setAddAwbOrderId('')
                                }}
                                className="hidden lg:inline-flex items-center justify-center h-control px-3 rounded-lg text-sm font-medium bg-surface border border-border-default text-foreground-secondary hover:text-foreground hover:border-accent-500 transition-colors whitespace-nowrap"
                              >
                                {t('delhivery.history.addAwb')}
                              </button>
                            )}
                            {req.pickup_status !== 'picked_up' && canWrite && (
                              <AdminSelect
                                sm
                                value={req.pickup_status}
                                disabled={updatingId === req.id}
                                options={STATUS_OPTIONS}
                                onChange={val => handleStatusChange(req, val as PickupRequest['pickup_status'])}
                              />
                            )}
                            {updatingId === req.id && (
                              <svg
                                className="animate-spin w-3.5 h-3.5 text-foreground-secondary"
                                fill="none"
                                viewBox="0 0 24 24"
                              >
                                <circle
                                  className="opacity-25"
                                  cx="12"
                                  cy="12"
                                  r="10"
                                  stroke="currentColor"
                                  strokeWidth="4"
                                />
                                <path
                                  className="opacity-75"
                                  fill="currentColor"
                                  d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"
                                />
                              </svg>
                            )}
                          </div>
                        </td>
                      </tr>
                      {resched?.id === req.id && (
                        <tr key={`${req.id}-resched`} className="bg-surface-secondary border-b border-border-default">
                          <td colSpan={6} className="px-4 py-3">
                            <div className="flex flex-wrap items-center gap-3">
                              <DatePicker value={resched.date} min={todayIST()} onChange={d => setResched(r => r && { ...r, date: d })} />
                              <AdminSelect sm value={resched.slot} onChange={v => setResched(r => r && { ...r, slot: v })} options={['10:00', '12:00', '14:00', '16:00', '18:00'].map(v => ({ value: v, label: v }))} className="w-24" />
                              <button onClick={handleReschedule} className="h-control px-3 text-xs font-semibold rounded-lg bg-accent-500 hover:bg-accent-600 text-white whitespace-nowrap">
                                {tw('pickups.confirmReschedule')}
                              </button>
                              <button onClick={() => setResched(null)} className="h-control px-3 text-xs font-medium rounded-lg border border-border-default text-foreground-secondary hover:text-foreground">
                                {tc('actions.cancel')}
                              </button>
                            </div>
                          </td>
                        </tr>
                      )}
                      {addAwbFor === req.id && (
                        <tr key={`${req.id}-add`} className="bg-surface-secondary border-b border-border-default">
                          <td colSpan={6} className="px-4 py-3">
                            <div className="flex flex-wrap items-center gap-3">
                              <label className="text-xs font-medium text-foreground-secondary whitespace-nowrap w-full sm:w-auto">
                                {t('delhivery.history.addOrderTo')}
                              </label>
                              <AdminSelect
                                sm
                                value={addAwbOrderId}
                                placeholder={t('delhivery.history.selectOrder')}
                                options={orders.map(o => ({
                                  value: o.id,
                                  label: `#${o.order_number || o.id.slice(0, 8)} · ${o.awb_number} · ${o.customer_name}`,
                                }))}
                                onChange={val => setAddAwbOrderId(val)}
                                className="flex-1"
                              />
                              <button
                                onClick={() => handleAddAwb(req.id)}
                                disabled={!addAwbOrderId || addAwbLoading}
                                className="h-control px-3 text-xs font-semibold rounded-lg bg-accent-500 hover:bg-accent-600 text-white disabled:opacity-50 transition-colors whitespace-nowrap"
                              >
                                {addAwbLoading ? t('delhivery.adding') : tc('actions.confirm')}
                              </button>
                              <button
                                onClick={() => {
                                  setAddAwbFor(null)
                                  setAddAwbOrderId('')
                                }}
                                className="h-control px-3 text-xs font-medium rounded-lg border border-border-default text-foreground-secondary hover:text-foreground transition-colors"
                              >
                                {tc('actions.cancel')}
                              </button>
                            </div>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  )
                })}
              </tbody>
            </table>
          </div>
          <Pager control={historyPager} noun={t('delhivery.history.pickupsNoun')} className="px-4 pb-3 sm:px-5" />
        </div>
      )}
    </div>
  )
}
