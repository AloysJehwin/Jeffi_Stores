import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import { renderHook, waitFor, cleanup } from '@testing-library/react'

let canWrite = true
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }))
vi.mock('@/contexts/AdminScopesContext', () => ({ useHasScope: () => canWrite, useCanWrite: () => canWrite }))

import { useWarehouseBulk } from '@admin/app/(admin)/admin/orders/_components/warehouse-bulk'
import { resetWarehouseListCache } from '@admin/app/(admin)/admin/orders/_components/use-warehouses'
import { stubFetch, warehouse } from './_fetch'

describe('useWarehouseBulk', () => {
  beforeEach(() => {
    canWrite = true
    resetWarehouseListCache()
  })
  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
  })

  it('offers assign-suggested and one action per active warehouse', async () => {
    stubFetch({ 'GET /api/admin/warehouses': { warehouses: [warehouse(), warehouse({ id: 'w2', code: 'BLR', is_default: false }), warehouse({ id: 'w3', code: 'OLD', is_active: false })] } })
    const { result } = renderHook(() => useWarehouseBulk())
    await waitFor(() => expect(result.current.length).toBe(3))
    expect(result.current.map(a => a.label)).toEqual(['Assign suggested warehouse', 'Assign to MAIN', 'Assign to BLR'])
  })

  it('posts the selected order ids to the assign route', async () => {
    const calls = stubFetch({ 'GET /api/admin/warehouses': { warehouses: [warehouse()] }, 'POST /api/admin/warehouses/assign': { assigned: 2, skipped: 0 } })
    const { result } = renderHook(() => useWarehouseBulk())
    await waitFor(() => expect(result.current.length).toBe(2))
    await result.current[1].onRun([{ id: 'o1' }, { id: 'o2' }])
    expect(calls.find(c => c.url.endsWith('/assign'))?.body).toEqual({ orderIds: ['o1', 'o2'], warehouseId: 'w1' })
  })

  it('is empty without warehouses:write', async () => {
    canWrite = false
    stubFetch({ 'GET /api/admin/warehouses': { warehouses: [warehouse()] } })
    const { result } = renderHook(() => useWarehouseBulk())
    expect(result.current).toEqual([])
  })
})
