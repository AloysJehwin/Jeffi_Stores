'use client'

import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import AdminSelect from '@/components/admin/AdminSelect'
import Ltr from '@/components/ui/Ltr'
import { api } from '@/components/admin/kit/core'
import { Dialog } from '@/components/admin/kit/dialog'
import { FormButton } from '@/components/admin/kit/form'
import { useAp } from '@/contexts/AdminHostContext'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { orderStatusMap } from './status-maps'
import { collectsCash, nextTogether, splitForShipment, splitForStatus, statusBody, statusGroups, type GroupOrder } from './order-group'

type Option = { value: string; label: string }
type Result = { order: GroupOrder; error?: string }
type Kind = 'status' | 'shipment'

const LABEL = 'block space-y-1 text-xs font-medium text-foreground-secondary'

function OrderLines({ title, lines }: { title: string; lines: { order: GroupOrder; note: string }[] }) {
  const ap = useAp()
  if (!lines.length) return null
  return (
    <div>
      <p className="text-xs font-medium text-foreground-secondary">{title}</p>
      <ul className="mt-1 grid max-h-52 grid-cols-1 divide-y sm:grid-cols-[max-content_minmax(0,1fr)] divide-border-default overflow-y-auto rounded-lg border border-border-default text-sm">
        {lines.map(({ order, note }) => (
          <li key={order.id} className="grid items-baseline gap-x-3 gap-y-0.5 px-3 py-2 sm:col-span-2 sm:grid-cols-subgrid">
            <Link href={ap(`/admin/orders/${order.id}/view`)} target="_blank" className="font-mono font-medium text-accent-500 hover:text-accent-600 max-md:hit-44 max-md:relative">
              <Ltr>#{order.order_number || order.id.slice(0, 8)}</Ltr>
            </Link>
            <span className="min-w-0 flex-1 text-foreground-secondary [overflow-wrap:anywhere]">{note}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}

/** One step for all ticked orders: a new status, or a shipment each. The orders go one after the other through the
 *  routes of the order's page, so stock, mails and the courier's checks are the same. */
export default function OrderGroupDialog({ kind: first, rows, checksBatches, onClose }: { kind: Kind; rows: GroupOrder[]; checksBatches: boolean; onClose: (changed: boolean) => void }) {
  const t = useTranslations('admin.commerce')
  const tc = useTranslations('common')
  const canWrite = useCanWrite('orders:write')
  const names = orderStatusMap(t)
  const nameOf = (s: string) => names[s]?.label ?? s
  const [kind, setKind] = useState<Kind>(first)
  const [orders, setOrders] = useState(rows)
  const groups = statusGroups(orders)
  const [from, setFrom] = useState(groups[0]?.status ?? '')
  const steps = nextTogether(from)
  const [picked, setPicked] = useState('')
  const to = steps.includes(picked) ? picked : (steps[0] ?? '')
  const [carriers, setCarriers] = useState<Option[]>([])
  const [carrier, setCarrier] = useState('')
  const [places, setPlaces] = useState<Option[]>([])
  const [place, setPlace] = useState('')
  const [results, setResults] = useState<Result[] | null>(null)
  const [running, setRunning] = useState(false)
  const [changed, setChanged] = useState(false)
  const stop = useRef(false)

  const loadPlaces = async (id: string) => {
    const r = await api<{ locations?: { name: string }[] }>(`/api/admin/delhivery/pickup-locations${id ? `?provider=${id}` : ''}`)
    const list = (r.ok ? r.data.locations ?? [] : []).map(l => ({ value: l.name, label: l.name }))
    setPlaces(list)
    setPlace(list[0]?.value ?? '')
  }
  useEffect(() => {
    if (kind !== 'shipment') return
    void (async () => {
      const r = await api<{ providers?: { id: string; label: string; state: string }[]; defaultProvider?: string }>('/api/admin/delhivery/providers')
      const list = (r.ok ? r.data.providers ?? [] : []).filter(p => p.state !== 'not_connected').map(p => ({ value: p.id, label: p.label }))
      setCarriers(list)
      const id = (r.ok && r.data.defaultProvider) || list[0]?.value || ''
      setCarrier(id)
      await loadPlaces(id)
    })()
  }, [kind])

  const { take, left } = kind === 'status' ? splitForStatus(orders, from, to) : splitForShipment(orders)

  async function one(order: GroupOrder): Promise<string | undefined> {
    if (kind === 'shipment') {
      const r = await api<{ details?: string }>(`/api/admin/orders/${order.id}/create-shipment`, { method: 'POST', json: { ...(place ? { pickupLocation: place } : {}), ...(carrier ? { provider: carrier } : {}) } })
      return r.ok ? undefined : r.data.details || r.data.error || t('orders.shipment.createFailed')
    }
    if (to === 'processing' && checksBatches) {
      const r = await api<{ items?: unknown[]; serialized_items?: unknown[] }>(`/api/admin/inventory/batches/available?order_id=${order.id}`)
      if (!r.ok) return r.data.error || t('orders.update.batchLoadFailed')
      if (r.data.items?.length || r.data.serialized_items?.length) return t('orders.group.why.batch')
    }
    const r = await api(`/api/orders/${order.id}`, { method: 'PATCH', json: statusBody(order, to) })
    return r.ok ? undefined : r.data.error || t('orders.update.failed')
  }

  async function run() {
    stop.current = false
    setRunning(true)
    const out: Result[] = []
    setResults([])
    for (const order of take) {
      const error = stop.current ? t('orders.group.notReached') : await one(order).catch(() => t('orders.bulk.requestFailed'))
      out.push({ order, error })
      if (!error) setChanged(true)
      setResults([...out])
    }
    setRunning(false)
  }

  const done = results?.filter(r => !r.error) ?? []
  const failed = results?.filter(r => r.error) ?? []
  const canShipNow = kind === 'status' && to === 'processing' && done.length > 0
  const shipThese = () => {
    setOrders(done.map(r => ({ ...r.order, status: to })))
    setResults(null)
    setKind('shipment')
  }
  const title = kind === 'status' ? t('orders.group.statusTitle') : t('orders.group.shipTitle')

  if (results)
    return (
      <Dialog
        open
        onClose={() => !running && onClose(changed)}
        dismissible={!running}
        hideClose={running}
        title={title}
        footer={
          running ? (
            <FormButton type="button" variant="secondary" onClick={() => (stop.current = true)}>
              {t('orders.group.stop')}
            </FormButton>
          ) : (
            <>
              {canShipNow && (
                <FormButton type="button" variant="secondary" disabled={!canWrite} onClick={shipThese}>
                  {t('orders.group.shipThese')}
                </FormButton>
              )}
              <FormButton type="button" onClick={() => onClose(changed)}>
                {tc('actions.close')}
              </FormButton>
            </>
          )
        }
      >
        <div className="space-y-4">
          <div>
            <p role="status" className="text-sm text-foreground">
              {running
                ? t('orders.group.progress', { done: results.length, count: take.length })
                : kind === 'status'
                  ? t('orders.group.statusDone', { count: done.length, status: nameOf(to) })
                  : t('orders.group.shipDone', { count: done.length })}
            </p>
            {running && (
              <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-surface-secondary">
                <div className="h-full rounded-full bg-accent-500 transition-[width]" style={{ width: `${Math.round((results.length / Math.max(1, take.length)) * 100)}%` }} />
              </div>
            )}
          </div>
          <OrderLines title={t('orders.group.notDone')} lines={failed.map(r => ({ order: r.order, note: r.error! }))} />
        </div>
      </Dialog>
    )

  return (
    <Dialog
      open
      onClose={() => onClose(changed)}
      title={title}
      footer={
        <>
          <FormButton type="button" variant="secondary" onClick={() => onClose(changed)}>
            {tc('actions.cancel')}
          </FormButton>
          <FormButton type="button" disabled={!canWrite || !take.length} onClick={run} className={kind === 'status' && to === 'cancelled' ? '!bg-red-600 hover:!bg-red-700' : ''}>
            {kind === 'status' ? t('orders.group.changeCount', { count: take.length }) : t('orders.group.shipCount', { count: take.length })}
          </FormButton>
        </>
      }
    >
      <div className="space-y-4">
        {kind === 'status' ? (
          !groups.length ? (
            <p className="text-sm text-foreground-secondary">{t('orders.group.noNext')}</p>
          ) : (
            <>
              {groups.length > 1 && (
                <label className={LABEL}>
                  <span className="block">{t('orders.group.which')}</span>
                  <AdminSelect value={from} options={groups.map(g => ({ value: g.status, label: t('orders.group.option', { status: nameOf(g.status), count: g.count }) }))} onChange={setFrom} />
                </label>
              )}
              <label className={LABEL}>
                <span className="block">{t('orders.group.newStatus')}</span>
                <AdminSelect value={to} options={steps.map(s => ({ value: s, label: nameOf(s) }))} onChange={setPicked} />
              </label>
              <p className="text-sm text-foreground-muted">
                {to === 'cancelled' ? t('orders.group.cancelNote') : collectsCash(take, to) ? t('orders.group.codNote') : t('orders.group.mailNote')}
              </p>
            </>
          )
        ) : (
          <>
            {carriers.length > 1 && (
              <label className={LABEL}>
                <span className="block">{t('orders.shipment.carrier')}</span>
                <AdminSelect
                  value={carrier}
                  options={carriers}
                  onChange={id => {
                    setCarrier(id)
                    void loadPlaces(id)
                  }}
                />
              </label>
            )}
            {places.length > 1 && (
              <label className={LABEL}>
                <span className="block">{t('orders.shipment.pickupWarehouse')}</span>
                <AdminSelect value={place} options={places} onChange={setPlace} />
              </label>
            )}
            <p className="text-sm text-foreground-muted">{t('orders.group.shipNote')}</p>
          </>
        )}
        {/* i18n-keys: admin.commerce.orders.group.why.* */}
        {(kind === 'shipment' || groups.length > 0) && <OrderLines title={t('orders.group.leftOut')} lines={left.map(l => ({ order: l.order, note: t(`orders.group.why.${l.why}`) }))} />}
      </div>
    </Dialog>
  )
}
