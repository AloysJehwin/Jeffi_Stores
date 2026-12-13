'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import AdminSelect from '@/components/admin/AdminSelect'
import DatePicker from '@/components/ui/DatePicker'
import { api, Badge, btnPrimary, Card, FormField, NumberInput, useActionToast, type Tone } from '@/components/admin/kit'
import { Sk } from '@/components/admin/kit/skeleton'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { ap } from '@/lib/shared/admin-path'
import type { PickupOrder, PickupRow } from '@/lib/warehouses/pickups'
import type { WarehouseRow } from '@/lib/warehouses/types'
import { btnDangerSm, btnSm } from './ui'

export const SLOTS = ['10:00', '12:00', '14:00', '16:00', '18:00']
const STATUS_TONE: Record<string, Tone> = { pending: 'amber', picked_up: 'green', failed: 'red', cancelled: 'muted', rescheduled: 'muted' }

const todayIST = () => new Date(Date.now() + 5.5 * 3_600_000).toISOString().slice(0, 10)

function PickupRowsSkeleton({ label }: { label: string }) {
  return (
    <ul className="divide-y divide-border-default" role="status" aria-busy="true" aria-label={label}>
      {[0, 1, 2].map(i => (
        <li key={i} className="flex flex-wrap items-center gap-3 py-3">
          <Sk className="h-4 w-4" />
          <Sk className="h-3.5 w-16" />
          <Sk className="h-3.5 w-28" />
          <Sk className="h-3.5 w-24" />
        </li>
      ))}
    </ul>
  )
}

/** Request, reschedule and cancel pickups for one warehouse; poll the provider for pick-ups. */
export default function PickupsClient() {
  const t = useTranslations('admin.warehouses')
  const toast = useActionToast()
  const canWrite = useCanWrite('warehouses:write')
  const [warehouses, setWarehouses] = useState<WarehouseRow[]>([])
  const [warehouseId, setWarehouseId] = useState('')
  const [orders, setOrders] = useState<PickupOrder[]>([])
  const [pickups, setPickups] = useState<PickupRow[]>([])
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [date, setDate] = useState(todayIST())
  const [slot, setSlot] = useState('14:00')
  const [count, setCount] = useState('')
  const [busy, setBusy] = useState(false)
  const [loaded, setLoaded] = useState(false)
  const [resched, setResched] = useState<{ id: string; date: string; slot: string } | null>(null)

  useEffect(() => {
    api<{ warehouses: WarehouseRow[] }>('/api/admin/warehouses?active=1').then(r => {
      if (!r.ok) return setLoaded(true)
      setWarehouses(r.data.warehouses)
      const first = (r.data.warehouses.find(x => x.is_default) ?? r.data.warehouses[0])?.id || ''
      setWarehouseId(w => w || first)
      if (!first) setLoaded(true)
    })
  }, [])

  const load = useCallback(async () => {
    if (!warehouseId) return
    try {
      const r = await api<{ pickups: PickupRow[]; orders: PickupOrder[] }>(`/api/admin/warehouses/pickups?warehouseId=${warehouseId}`)
      if (r.ok) { setPickups(r.data.pickups); setOrders(r.data.orders); setSelected(new Set(r.data.orders.map(o => o.id))) }
      else toast.error(r.data.error ?? t('loadFailed'))
    } finally {
      setLoaded(true)
    }
  }, [warehouseId, toast, t])
  useEffect(() => {
    setLoaded(false)
    load()
  }, [load])

  const toggle = (id: string) => setSelected(s => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n })

  const request = async () => {
    setBusy(true)
    const r = await api<{ orderCount: number }>('/api/admin/warehouses/pickups', {
      method: 'POST',
      json: { warehouseId, orderIds: [...selected], pickupDate: date, slot, packageCount: count ? Number(count) : null },
    })
    setBusy(false)
    toast.result(r.ok ? r : { ...r, data: { ...r.data, error: [r.data.error, (r.data as { details?: string }).details].filter(Boolean).join(': ') } }, { success: t('pickups.requested', { count: r.data.orderCount ?? 0 }) })
    if (r.ok) load()
  }
  const reschedule = async () => {
    if (!resched) return
    const r = await api(`/api/admin/warehouses/pickups/${resched.id}`, { method: 'PATCH', json: { date: resched.date, slot: resched.slot } })
    toast.result(r, { success: t('pickups.rescheduled') })
    if (r.ok) { setResched(null); load() }
  }
  const cancel = async (id: string) => {
    const r = await api(`/api/admin/warehouses/pickups/${id}`, { method: 'DELETE' })
    toast.result(r, { success: t('pickups.cancelled') })
    if (r.ok) load()
  }
  const poll = async () => {
    setBusy(true)
    const r = await api<{ checked: number; updated: number }>('/api/admin/warehouses/pickups/poll', { method: 'POST', json: {} })
    setBusy(false)
    toast.result(r, { success: t('pickups.polled', { checked: r.data.checked ?? 0, updated: r.data.updated ?? 0 }) })
    if (r.ok) load()
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <div className="w-full sm:w-72">
          <AdminSelect
            label={t('pickups.warehouse')}
            value={warehouseId}
            onChange={setWarehouseId}
            options={warehouses.map(w => ({ value: w.id, label: `${w.code} - ${w.name}` }))}
          />
        </div>
        {canWrite && <button type="button" className={btnSm} onClick={poll} disabled={busy}>{t('pickups.poll')}</button>}
      </div>

      <Card title={t('pickups.eligibleTitle')} hint={t('pickups.eligibleHint')}>
        {!loaded ? (
          <PickupRowsSkeleton label={t('pickups.eligibleTitle')} />
        ) : orders.length === 0 ? (
          <p className="text-sm text-foreground-muted">{t('pickups.noOrders')}</p>
        ) : (
          <ul className="divide-y divide-border-default">
            {orders.map(o => (
              <li key={o.id} className="flex flex-wrap items-center gap-3 py-2.5 text-sm">
                {canWrite && <input type="checkbox" aria-label={t('pickups.select', { order: o.order_number })} checked={selected.has(o.id)} onChange={() => toggle(o.id)} className="h-4 w-4 accent-accent-500" />}
                <Link href={ap(`/admin/orders/${o.id}/view`)} className="font-mono text-accent-500 hover:underline">#{o.order_number}</Link>
                <span className="font-mono text-foreground">{o.awb_number}</span>
                <span className="text-foreground-secondary">{[o.city, o.postal_code].filter(Boolean).join(' ')}</span>
              </li>
            ))}
          </ul>
        )}
        {canWrite && orders.length > 0 && (
          <div className="mt-4 flex flex-wrap items-end gap-3 border-t border-border-default pt-4">
            <FormField label={t('pickups.date')}><DatePicker value={date} min={todayIST()} onChange={setDate} /></FormField>
            <div className="w-36">
              <AdminSelect label={t('pickups.slot')} value={slot} onChange={setSlot} options={SLOTS.map(s => ({ value: s, label: s }))} />
            </div>
            <div className="w-32">
              <FormField label={t('pickups.packages')} htmlFor="pickup-packages">
                <NumberInput id="pickup-packages" min={1} value={count} placeholder={String(selected.size)} onChange={e => setCount(e.target.value)} />
              </FormField>
            </div>
            <button type="button" className={btnPrimary} disabled={busy || !selected.size} onClick={request}>{t('pickups.request', { count: selected.size })}</button>
          </div>
        )}
      </Card>

      <Card title={t('pickups.historyTitle')} hint={t('pickups.cancelNote')}>
        {!loaded ? (
          <PickupRowsSkeleton label={t('pickups.historyTitle')} />
        ) : pickups.length === 0 ? (
          <p className="text-sm text-foreground-muted">{t('pickups.noHistory')}</p>
        ) : (
          <ul className="divide-y divide-border-default">
            {pickups.map(p => (
              <li key={p.id} className="space-y-2 py-3 text-sm">
                <div className="flex flex-wrap items-center gap-3">
                  <span className="font-medium text-foreground">{p.pickup_date}{p.pickup_slot ? ` ${p.pickup_slot}` : ''}</span>
                  <span className="font-mono text-foreground-secondary">{p.pickup_id ?? '-'}</span>
                  <span className="text-foreground-muted">{t('pickups.counts', { awbs: p.awb_count, packages: p.package_count ?? p.awb_count })}</span>
                  <Badge tone={STATUS_TONE[p.pickup_status] ?? 'muted'}>{t(`pickups.status.${p.pickup_status}`)}</Badge>
                  {canWrite && p.pickup_status === 'pending' && !p.cancelled_at && (
                    <span className="ml-auto flex gap-2">
                      <button type="button" className={btnSm} onClick={() => setResched(resched?.id === p.id ? null : { id: p.id, date: p.pickup_date, slot: p.pickup_slot ?? '14:00' })}>{t('pickups.reschedule')}</button>
                      <button type="button" className={btnDangerSm} onClick={() => cancel(p.id)}>{t('pickups.cancel')}</button>
                    </span>
                  )}
                </div>
                {resched?.id === p.id && (
                  <div className="flex flex-wrap items-end gap-3 rounded-lg bg-surface-secondary/50 p-3">
                    <FormField label={t('pickups.date')}><DatePicker value={resched.date} min={todayIST()} onChange={d => setResched(r => r && { ...r, date: d })} /></FormField>
                    <div className="w-36"><AdminSelect label={t('pickups.slot')} value={resched.slot} onChange={s => setResched(r => r && { ...r, slot: s })} options={SLOTS.map(s => ({ value: s, label: s }))} /></div>
                    <button type="button" className={btnPrimary} onClick={reschedule}>{t('pickups.confirmReschedule')}</button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  )
}
