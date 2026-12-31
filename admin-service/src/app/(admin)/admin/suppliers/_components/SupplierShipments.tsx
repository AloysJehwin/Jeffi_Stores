'use client'

import { useCallback, useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import Link from 'next/link'
import { fillTrackingUrl } from '@jeffi/api-contracts'
import { Card } from '@/components/admin/kit/layout'
import { badgeCls } from '@/components/admin/kit/tones'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import { useLiveRefresh } from '@/lib/client/live-refresh'
import { ap } from '@/lib/shared/admin-path'
import Ltr from '@/components/ui/Ltr'

// What suppliers have on the way (purchase order shipments not yet received or called off). With supplierId: that
// supplier's shipments, late ones first in line; without: one row per supplier with on-the-way and late counts.
// Draws nothing while nothing is on the way.

interface Open {
  id: string; seq: number; po_id: string; po_number: string; carrier_name: string | null; tracking_number: string | null
  tracking_url: string | null; expected_on: string | null; late: boolean; needs_attention: boolean
}
interface Data { shipments: Open[]; suppliers: Array<{ supplier_id: string; supplier_name: string; on_the_way: number; late: number }> }

export default function SupplierShipments({ supplierId }: { supplierId?: string }) {
  const t = useTranslations('admin.commerce')
  const fmt = useStoreFormatters()
  const [data, setData] = useState<Data | null>(null)
  const load = useCallback(async () => {
    const res = await fetch(`/api/admin/inventory/po/shipments${supplierId ? `?supplier_id=${supplierId}` : ''}`)
    if (res.ok) setData(await res.json())
  }, [supplierId])
  useEffect(() => void load(), [load])
  useLiveRefresh(tables => {
    if (!tables.length || tables.some(x => x.startsWith('po_shipment'))) void load()
  })
  if (!data || data.shipments.length === 0) return null
  const poHref = (id: string) => ap(`/admin/purchase-orders?tab=orders&po=${id}`)

  if (!supplierId) {
    return (
      <Card title={t('suppliers.shipments.title')}>
        <ul className="divide-y divide-border-default">
          {data.suppliers.map(s => (
            <li key={s.supplier_id} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 py-2 text-sm first:pt-0 last:pb-0">
              <Link href={ap(`/admin/suppliers/${s.supplier_id}/view`)} className="min-w-0 break-words font-medium text-foreground hover:underline">{s.supplier_name}</Link>
              {/* The count ends every line, so the counts stand under each other with or without a late one. */}
              <span className="ms-auto flex items-center justify-end gap-2">
                {s.late > 0 && <span className={badgeCls('red')}>{t('suppliers.shipments.late', { count: s.late })}</span>}
                <span className="tabular-nums text-foreground-secondary">{t('suppliers.shipments.onTheWay', { count: s.on_the_way })}</span>
              </span>
            </li>
          ))}
        </ul>
      </Card>
    )
  }

  return (
    <Card title={t('suppliers.shipments.title')}>
      <ul className="divide-y divide-border-default">
        {data.shipments.map(s => {
          const link = fillTrackingUrl(s.tracking_url, s.tracking_number)
          return (
            <li key={s.id} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 py-2 text-sm first:pt-0 last:pb-0">
              <div className="min-w-0">
                <Link href={poHref(s.po_id)} className="font-mono font-medium text-foreground hover:underline"><Ltr>{s.po_number}</Ltr></Link>
                <span className="ms-2 text-foreground-secondary">{t('purchaseOrders.shipments.seq', { seq: s.seq })}</span>
                {(s.carrier_name || s.tracking_number) && (
                  <p className="break-words text-xs text-foreground-muted">
                    {s.carrier_name}
                    {s.carrier_name && s.tracking_number && ' · '}
                    {s.tracking_number && (link
                      ? <a href={link} target="_blank" rel="noopener noreferrer nofollow" className="text-accent-500 underline"><Ltr>{s.tracking_number}</Ltr></a>
                      : <Ltr>{s.tracking_number}</Ltr>)}
                  </p>
                )}
              </div>
              <span className="ms-auto flex flex-wrap items-center justify-end gap-2">
                {s.late && <span className={badgeCls('red')}>{t('purchaseOrders.shipments.state.late')}</span>}
                {s.needs_attention && <span className={badgeCls('amber')}>{t('purchaseOrders.shipments.state.attention')}</span>}
                {s.expected_on && <span className="tabular-nums text-foreground-secondary">{t('suppliers.shipments.expected', { date: fmt.date(s.expected_on) })}</span>}
              </span>
            </li>
          )
        })}
      </ul>
    </Card>
  )
}
