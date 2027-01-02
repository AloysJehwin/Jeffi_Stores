'use client'

import { useState, type ReactNode } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { ListChecks, Truck } from 'lucide-react'
import type { BulkAction } from '@/components/admin/kit/data-table'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'
import OrderGroupDialog from './OrderGroupDialog'
import { isMarketOrder, type GroupOrder } from './order-group'

type Open = { kind: 'status' | 'shipment'; rows: GroupOrder[]; end: (keep: boolean) => void }

/** "Change status" and "Create shipments" for the ticked orders of our own, and the dialog they open. */
export function useOrderBulk(checksBatches: boolean): { actions: BulkAction<GroupOrder>[]; dialog: ReactNode } {
  const t = useTranslations('admin.commerce')
  const router = useRouter()
  const india = useStoreIsIndia()
  const [open, setOpen] = useState<Open | null>(null)

  // The ticks stay when nothing was changed.
  const ask = (kind: Open['kind']) => (rows: GroupOrder[]) => new Promise<boolean>(end => setOpen({ kind, rows, end }))
  const when = (rows: GroupOrder[]) => rows.some(o => !isMarketOrder(o))
  const close = (changed: boolean) => {
    open?.end(changed)
    setOpen(null)
    if (changed) router.refresh()
  }

  const actions: BulkAction<GroupOrder>[] = [
    { key: 'own-status', label: t('orders.group.changeStatus'), icon: <ListChecks className="h-3.5 w-3.5" />, scope: 'orders:write', when, onRun: ask('status') },
    // The couriers we book are Indian ones, as on the order's page.
    ...(india ? [{ key: 'own-ship', label: t('orders.group.createShipments'), icon: <Truck className="h-3.5 w-3.5" />, scope: 'orders:write', when, onRun: ask('shipment') }] : []),
  ]
  return { actions, dialog: open && <OrderGroupDialog kind={open.kind} rows={open.rows} checksBatches={checksBatches} onClose={close} /> }
}
