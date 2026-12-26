'use client'

import { useCallback, useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import AdminSelect from '@/components/admin/AdminSelect'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { useLiveRefresh } from '@/lib/client/live-refresh'
import { api, Badge, Card, useActionToast } from '@/components/admin/kit'
import { LoadingLines, Sk } from '@/components/admin/kit/skeleton'
import type { OrderRouting } from '@/lib/warehouses/order-routing'
import type { WarehouseLite } from '../../_components/use-warehouses'
import Ltr from '@/components/ui/Ltr'

const btn =
  'inline-flex h-control items-center justify-center gap-1.5 rounded-lg border border-border-default px-3 text-sm text-foreground hover:bg-surface-secondary disabled:opacity-50 whitespace-nowrap'

type Payload = { routing: OrderRouting; allowSplit: boolean; canWrite: boolean }

/** Where the order ships from: assigned and suggested warehouse, per-line holders and split shipment. */
export default function OrderWarehouseCard({ orderId }: { orderId: string }) {
  const t = useTranslations('admin.warehouses')
  const toast = useActionToast()
  const [data, setData] = useState<Payload | null>(null)
  const [warehouses, setWarehouses] = useState<WarehouseLite[]>([])
  const [busy, setBusy] = useState(false)
  const [loaded, setLoaded] = useState(false)
  const mayWrite = useCanWrite('warehouses:write')

  const load = useCallback(async () => {
    try {
      const r = await api<Payload>(`/api/admin/warehouses/orders/${orderId}`)
      if (r.ok) setData(r.data)
    } finally {
      setLoaded(true)
    }
  }, [orderId])
  useEffect(() => {
    load()
    api<{ warehouses: WarehouseLite[] }>('/api/admin/warehouses?active=1').then(r => r.ok && setWarehouses(r.data.warehouses))
  }, [load])
  useLiveRefresh(() => void load().catch(() => {}))

  if (!loaded)
    return (
      <Card title={t('card.title')}>
        <div className="space-y-4" role="status" aria-busy="true" aria-label={t('card.title')}>
          <Sk className="h-4 w-2/3" />
          <LoadingLines lines={3} />
        </div>
      </Card>
    )
  if (!data || data.routing.items.length === 0) return null
  const { routing: r, allowSplit, canWrite } = data
  const editable = canWrite && mayWrite && !r.awb

  const run = async (call: () => Promise<{ ok: boolean; data: { routing: OrderRouting; error?: string } }>, ok: string) => {
    setBusy(true)
    const res = await call()
    setBusy(false)
    toast.result(res, { success: ok })
    if (res.ok) setData(d => d && { ...d, routing: res.data.routing })
  }
  const assign = (body: object) => run(() => api<{ routing: OrderRouting }>(`/api/admin/warehouses/orders/${orderId}`, { method: 'PATCH', json: body }), t('card.assigned'))

  return (
    <Card title={t('card.title')} hint={r.awb ? t('card.shipped') : undefined}>
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="text-foreground-secondary">{t('card.assigned')}</span>
          {r.assigned ? (
            <>
              <Badge tone="blue">{r.assigned.code}</Badge>
              <span className="text-foreground">{r.assigned.name}</span>
              {r.assigned.by && <Badge tone={r.assigned.by === 'auto' ? 'green' : 'muted'}>{t(`card.by.${r.assigned.by}`)}</Badge>}
            </>
          ) : (
            <Badge tone="amber">{t('card.none')}</Badge>
          )}
        </div>
        {r.suggested && (
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span className="text-foreground-secondary">{t('card.suggested')}</span>
            <Badge tone="blue">{r.suggested.code}</Badge>
            <span className="text-foreground-muted">{t('card.items', { count: r.suggested.lines, total: r.suggested.total })}</span>
            {editable && r.suggested.id !== r.assigned?.id && (
              <button type="button" className={btn} disabled={busy} onClick={() => assign({ suggested: true })}>{t('card.useSuggested')}</button>
            )}
          </div>
        )}
        {editable && (
          <div className="max-w-xs">
            <AdminSelect
              label={t('card.reassign')}
              value={r.assigned?.id ?? ''}
              placeholder={t('card.choose')}
              disabled={busy}
              onChange={id => id && id !== r.assigned?.id && assign({ warehouseId: id })}
              options={warehouses.map(w => ({ value: w.id, label: `${w.code} - ${w.name}` }))}
            />
          </div>
        )}
        <div className="overflow-x-auto">
          <table className="table-stack w-full text-sm">
            <thead>
              <tr className="border-b border-border-default text-start text-foreground-secondary">
                <th className="py-2 pe-3 font-medium">{t('card.col.item')}</th>
                <th className="whitespace-nowrap py-2 pe-3 font-medium">{t('card.col.qty')}</th>
                <th className="whitespace-nowrap py-2 pe-3 font-medium">{t('card.col.holders')}</th>
                <th className="whitespace-nowrap py-2 font-medium">{t('card.col.shipsFrom')}</th>
              </tr>
            </thead>
            <tbody>
              {r.items.map(i => (
                <tr key={i.id} className="border-b border-border-default last:border-0">
                  <td className="py-2 pe-3">
                    <div className="text-foreground [overflow-wrap:anywhere]">{i.name}</div>
                    {i.sku && <div className="text-xs text-foreground-muted [overflow-wrap:anywhere]"><Ltr>{i.sku}</Ltr></div>}
                  </td>
                  <td data-label={t('card.col.qty')} className="py-2 pe-3 tabular-nums">{i.quantity}</td>
                  <td data-label={t('card.col.holders')} className="py-2 pe-3">
                    {i.holders.length ? <span className="flex flex-wrap gap-1 max-md:justify-end">{i.holders.map(h => <Badge key={h.id} tone="muted">{h.code}</Badge>)}</span> : <span className="text-foreground-muted">-</span>}
                  </td>
                  <td data-label={t('card.col.shipsFrom')} className="py-2">{i.shipsFrom ? <Badge tone={r.assigned && i.shipsFrom.id !== r.assigned.id ? 'amber' : 'blue'}>{i.shipsFrom.code}</Badge> : '-'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {editable && r.assigned && (
          <div className="flex flex-wrap gap-2">
            {r.split ? (
              <button type="button" className={btn} disabled={busy} onClick={() => run(() => api<{ routing: OrderRouting }>(`/api/admin/warehouses/orders/${orderId}/split`, { method: 'DELETE' }), t('card.unsplit'))}>{t('card.undoSplit')}</button>
            ) : (
              allowSplit && <button type="button" className={btn} disabled={busy} onClick={() => run(() => api<{ routing: OrderRouting }>(`/api/admin/warehouses/orders/${orderId}/split`, { method: 'POST', json: {} }), t('card.splitDone'))}>{t('card.split')}</button>
            )}
          </div>
        )}
      </div>
    </Card>
  )
}
