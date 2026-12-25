'use client'

import { useTranslations } from 'next-intl'
import { Badge } from '@/components/admin/kit'
import type { DataCol } from '@/components/admin/kit'
import { useHasScope } from '@/contexts/AdminScopesContext'
import { useWarehouseList } from './use-warehouses'

type Row = { warehouse_id?: string | null; suggested_warehouse_id?: string | null; suggested_warehouse_lines?: number | null; routable_lines?: number | null }

/** The orders list's Warehouse column: the assigned code, and the suggestion as "3/5" when it differs or nothing is assigned. */
export function useWarehouseColumn(): DataCol<any>[] {
  const t = useTranslations('admin.warehouses')
  const list = useWarehouseList()
  const allowed = useHasScope('warehouses:read')
  if (!allowed) return []
  const code = (id?: string | null) => list.find(w => w.id === id)?.code ?? null
  return [
    {
      key: 'warehouse',
      label: t('orders.column'),
      hideBelow: 'lg',
      render: (o: Row) => {
        const assigned = code(o.warehouse_id)
        const suggested = code(o.suggested_warehouse_id)
        const differs = !!o.suggested_warehouse_id && o.suggested_warehouse_id !== o.warehouse_id
        if (!assigned && !suggested) return <span className="text-foreground-muted">-</span>
        return (
          <div className="flex flex-wrap items-center gap-1.5">
            {assigned ? <Badge tone="blue">{assigned}</Badge> : <Badge tone="amber">{t('orders.unassigned')}</Badge>}
            {suggested && (differs || !assigned) && (
              <span className="text-xs text-foreground-muted" title={t('orders.suggestedTitle', { code: suggested })}>
                {suggested} {o.suggested_warehouse_lines ?? 0}/{o.routable_lines ?? 0}
                {differs && assigned ? <span className="ms-1 text-amber-600" aria-label={t('orders.differs')}>*</span> : null}
              </span>
            )}
          </div>
        )
      },
    },
  ]
}
