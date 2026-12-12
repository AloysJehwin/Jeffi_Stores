'use client'

import { useEffect, useState } from 'react'
import { useHasScope } from '@/contexts/AdminScopesContext'

export type WarehouseLite = { id: string; code: string; name: string; is_active: boolean }

let cache: Promise<WarehouseLite[]> | null = null

/** The warehouses for the orders list's column and bulk actions: one fetch shared by the page, none without read access. */
export function useWarehouseList(): WarehouseLite[] {
  const allowed = useHasScope('warehouses:read')
  const [list, setList] = useState<WarehouseLite[]>([])
  useEffect(() => {
    if (!allowed) return
    cache ??= fetch('/api/admin/warehouses', { credentials: 'include' })
      .then(r => (r.ok ? r.json() : { warehouses: [] }))
      .then(d => (d.warehouses ?? []) as WarehouseLite[])
      .catch(() => [])
    let live = true
    cache.then(l => live && setList(l))
    return () => {
      live = false
    }
  }, [allowed])
  return list
}

/** Test hook: forget the shared fetch. */
export function resetWarehouseListCache() {
  cache = null
}
