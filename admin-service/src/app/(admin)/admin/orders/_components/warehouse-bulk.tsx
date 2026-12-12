'use client'

import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { Warehouse, Wand2 } from 'lucide-react'
import { api } from '@/components/admin/kit/core'
import type { BulkAction } from '@/components/admin/kit/data-table'
import { useActionToast } from '@/components/admin/kit/toast'
import { useHasScope } from '@/contexts/AdminScopesContext'
import { useWarehouseList } from './use-warehouses'

type Row = { id: string }

/** Bulk "Assign to <code>" per active warehouse and "Assign suggested" on the orders list; empty without warehouses:write. */
export function useWarehouseBulk(): BulkAction<Row>[] {
  const t = useTranslations('admin.warehouses')
  const router = useRouter()
  const toast = useActionToast()
  const canWrite = useHasScope('warehouses:write')
  const list = useWarehouseList()

  async function run(rows: Row[], body: { warehouseId?: string; suggested?: boolean }) {
    const r = await api<{ assigned: number; skipped: number }>('/api/admin/warehouses/assign', { method: 'POST', json: { orderIds: rows.map(o => o.id), ...body } })
    if (!r.ok) toast.error(r.data.error || t('orders.bulkFailed'))
    else if (r.data.skipped) toast.warning(t('orders.bulkPartial', { assigned: r.data.assigned, skipped: r.data.skipped }))
    else toast.success(t('orders.bulkDone', { count: r.data.assigned }))
    router.refresh()
  }

  if (!canWrite) return []
  const icon = (I: typeof Warehouse) => <I className="h-3.5 w-3.5" />
  return [
    { key: 'wh-suggested', label: t('orders.assignSuggested'), icon: icon(Wand2), scope: 'warehouses:write', onRun: rows => run(rows, { suggested: true }) },
    ...list
      .filter(w => w.is_active)
      .map(w => ({ key: `wh-${w.id}`, label: t('orders.assignTo', { code: w.code }), icon: icon(Warehouse), scope: 'warehouses:write', onRun: (rows: Row[]) => run(rows, { warehouseId: w.id }) })),
  ]
}
