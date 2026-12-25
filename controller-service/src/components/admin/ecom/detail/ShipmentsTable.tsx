'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { Pencil } from 'lucide-react'
import { DataTable, type DataCol } from '@/components/admin/kit'
import RowActions, { type RowAction } from '@/components/admin/RowActions'
import type { ShipmentRow } from '@controller/lib/orders/tenant-shipments-shared'
import ShipmentCorrection from '../tabs/ShipmentCorrection'
import Ltr from '@/components/ui/Ltr'

const num = (v: string | null) => (v == null ? null : Number(v))
const inr = (n: number | null) => (n == null ? '—' : `₹${n.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`)

function Extra({ v }: { v: number | null }) {
  if (v == null) return <span className="text-foreground-muted">—</span>
  const cls = v > 0 ? 'text-red-600 dark:text-red-400' : v < 0 ? 'text-green-600 dark:text-green-400' : 'text-foreground-muted'
  return <span className={cls}>{(v >= 0 ? '+' : '−') + inr(Math.abs(v))}</span>
}

/** Shipments with an AWB; on the platform Delhivery account each charge can be set or corrected. */
export default function ShipmentsTable({ tenantId, ownDelhivery, ownShiprocket = false, shipments }: { tenantId: string; ownDelhivery: boolean; ownShiprocket?: boolean; shipments: ShipmentRow[] }) {
  const [editing, setEditing] = useState<ShipmentRow | null>(null)
  const t = useTranslations('controller.console')
  const carrierOf = (s: ShipmentRow) => (s.shipping_provider === 'shiprocket' ? 'shiprocket' : 'delhivery')
  // Own-account shipments are billed by the carrier directly: no wallet correction.
  const ownRow = (s: ShipmentRow) => (carrierOf(s) === 'shiprocket' ? ownShiprocket : ownDelhivery)
  const mode = (s: ShipmentRow) => (s.payment_mode === 'cod' ? t('tenantDetail.shipments.cod') : t('tenantDetail.shipments.prepaid'))
  const cols: DataCol<ShipmentRow>[] = [
    { key: 'order', label: t('tenantDetail.shipments.order'), sort: s => s.order_number || '', render: s => <span className="font-medium text-foreground">{s.order_number || '—'}</span> },
    { key: 'awb', label: t('tenantDetail.shipments.awb'), sort: s => s.awb_number || '', render: s => <span className="font-mono text-xs text-foreground-secondary"><Ltr>{s.awb_number}</Ltr></span> },
    { key: 'carrier', label: t('tenantDetail.shipments.carrier'), hideBelow: 'lg', sort: s => carrierOf(s), render: s => <span className="text-foreground-secondary">{carrierOf(s) === 'shiprocket' ? 'Shiprocket' : 'Delhivery'}{ownRow(s) ? ` · ${t('tenantDetail.shipments.own')}` : ''}</span> },
    { key: 'mode', label: t('tenantDetail.shipments.mode'), hideBelow: 'lg', sort: s => s.payment_mode || '', render: mode },
    { key: 'quoted', label: t('tenantDetail.shipments.quoted'), num: true, sort: s => num(s.shipping_amount) ?? -1, render: s => inr(num(s.shipping_amount)) },
    { key: 'billed', label: t('tenantDetail.shipments.billed'), num: true, sort: s => num(s.delhivery_billed_amount) ?? -1, render: s => inr(num(s.delhivery_billed_amount)) },
    { key: 'extra', label: t('tenantDetail.shipments.extra'), num: true, sort: s => num(s.delhivery_extra_charge) ?? 0, render: s => <Extra v={num(s.delhivery_extra_charge)} /> },
    { key: 'status', label: t('tenantDetail.shipments.status'), hideBelow: 'lg', sort: s => s.shipment_status || '', render: s => <span className="text-foreground-muted">{s.shipment_status || '—'}</span> },
  ]
  const actions = (s: ShipmentRow): RowAction[] => [
    { key: 'correct', label: s.delhivery_billed_at ? t('tenantDetail.shipments.correct') : t('tenantDetail.shipments.set'), icon: Pencil, onSelect: () => setEditing(s), hidden: ownRow(s) || !s.awb_number },
  ]
  return (
    <>
      <DataTable
        sortNs="ship"
        rows={shipments}
        cols={cols}
        rowKey={s => s.id}
        rowActions={ownDelhivery && ownShiprocket ? undefined : actions}
        noun={t('tenantDetail.shipments.noun')}
        paged
        empty={t('tenantDetail.shipments.empty')}
        mobileCard={s => (
          <div data-list-card="" className="rounded-xl border border-border-default bg-surface-elevated p-3 space-y-1.5 min-w-0">
            <div className="flex items-start justify-between gap-2 min-w-0">
              <div className="min-w-0">
                <p className="text-sm font-medium text-foreground break-words">{s.order_number || '—'}</p>
                <p className="font-mono text-xs text-foreground-muted break-all"><Ltr>{s.awb_number}</Ltr></p>
              </div>
              {!ownRow(s) && <RowActions actions={actions(s)} />}
            </div>
            <div className="flex flex-wrap justify-between gap-x-3 gap-y-1 text-xs text-foreground-muted tabular-nums">
              <span>{mode(s)}{s.shipment_status ? ` · ${s.shipment_status}` : ''}</span>
              <span>
                {t.rich('tenantDetail.shipments.totals', { quoted: inr(num(s.shipping_amount)), billed: inr(num(s.delhivery_billed_amount)), extra: () => <Extra v={num(s.delhivery_extra_charge)} /> })}
              </span>
            </div>
          </div>
        )}
      />
      <ShipmentCorrection tenantId={tenantId} shipment={editing} onClose={() => setEditing(null)} />
    </>
  )
}
