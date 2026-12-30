import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('@/lib/shared/db', () => ({ query: vi.fn(), queryOne: vi.fn(), withTransaction: vi.fn() }))
vi.mock('@/lib/shared/auto-tasks', () => ({ createAutoTask: vi.fn(), completeAutoTask: vi.fn() }))
vi.mock('@/lib/packing/events', () => ({ logMilestone: vi.fn() }))
vi.mock('@/lib/packing/session-core', async importOriginal => ({ ...(await importOriginal<object>()), getSession: vi.fn(), orderRef: vi.fn() }))
vi.mock('@/lib/packing/queue', () => ({ defaultWarehouseId: vi.fn().mockResolvedValue('w1') }))
vi.mock('@/lib/region/store-region-server', () => ({ getStoreRegion: vi.fn() }))

import { query, queryOne, withTransaction } from '@/lib/shared/db'
import { completeAutoTask, createAutoTask } from '@/lib/shared/auto-tasks'
import { logMilestone } from '@/lib/packing/events'
import { getSession, orderRef } from '@/lib/packing/session-core'
import { cancelSession, holdSession, reassignSession, releaseSession, stageSession } from '@/lib/packing/flow'
import { getStoreRegion } from '@/lib/region/store-region-server'
import { INDIA_REGION } from '@/lib/region/store-region'

const sess = (status: string, extra = {}) => ({ id: 's1', orderId: 'o1', warehouseId: 'w1', status, ...extra }) as any

describe('packing flow', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(getSession).mockResolvedValue(sess('packing'))
    vi.mocked(orderRef).mockResolvedValue({ orderNumber: 'ORD-1', userId: 'u1' })
    vi.mocked(getStoreRegion).mockResolvedValue(INDIA_REGION)
  })

  it('holds with a high-priority task for a customer order', async () => {
    vi.mocked(createAutoTask).mockResolvedValue('t1')
    await holdSession('s1', 'a1', 'short', ' one missing ')
    expect(createAutoTask).toHaveBeenCalledWith(expect.objectContaining({ userId: 'u1', sourceKind: 'pack_exception', sourceRefId: 's1', title: 'Packing on hold: #ORD-1 (short)', priority: 'high', dueInDays: 0 }))
    expect(vi.mocked(query).mock.calls[0][1]).toEqual(['s1', 'short', 'one missing', 't1'])
    expect(logMilestone).toHaveBeenCalledWith('s1', 'o1', 'a1', 'hold', { reason: 'short', note: 'one missing' })
  })

  it('skips the task for a guest order and refuses an unknown reason or a sealed box', async () => {
    vi.mocked(orderRef).mockResolvedValue({ orderNumber: 'ORD-1', userId: null })
    await holdSession('s1', 'a1', 'other')
    expect(createAutoTask).not.toHaveBeenCalled()
    await expect(holdSession('s1', 'a1', 'bogus' as any)).rejects.toMatchObject({ status: 400 })
    vi.mocked(getSession).mockResolvedValue(sess('packed'))
    await expect(holdSession('s1', 'a1', 'short')).rejects.toMatchObject({ status: 409 })
  })

  it('releases only a held session and completes the task', async () => {
    await expect(releaseSession('s1', 'a1')).rejects.toMatchObject({ status: 409 })
    vi.mocked(getSession).mockResolvedValue(sess('on_hold'))
    await releaseSession('s1', 'a1')
    expect(completeAutoTask).toHaveBeenCalledWith('pack_exception', 's1', { actorAdminId: 'a1' })
  })

  it('cancels a session unless it was handed over', async () => {
    await cancelSession('s1', 'a1')
    expect(vi.mocked(query).mock.calls[0][0]).toContain("status = 'cancelled'")
    vi.mocked(getSession).mockResolvedValue(sess('handed_over'))
    await expect(cancelSession('s1', 'a1')).rejects.toMatchObject({ status: 409 })
  })

  it('reassigns inside a transaction, then drops the session', async () => {
    vi.mocked(queryOne).mockResolvedValue({ id: 'w2' })
    const c = { query: vi.fn() }
    vi.mocked(withTransaction).mockImplementation(async (fn: any) => fn(c))
    await reassignSession('s1', 'a1', 'w2')
    expect(c.query.mock.calls[0][0]).toContain('UPDATE order_items')
    expect(c.query.mock.calls[1][0]).toContain("warehouse_assigned_by = 'manual'")
    expect(vi.mocked(query).mock.calls[0][0]).toContain("status = 'cancelled'")
    await expect(reassignSession('s1', 'a1', 'w1')).rejects.toMatchObject({ message: 'Already in this warehouse' })
    vi.mocked(queryOne).mockResolvedValue(null)
    await expect(reassignSession('s1', 'a1', 'w3')).rejects.toMatchObject({ status: 404 })
  })

  it('needs an AWB to mark labelled or handed over, but not awaiting pickup', async () => {
    vi.mocked(getSession).mockResolvedValue(sess('packed'))
    vi.mocked(queryOne).mockResolvedValue({ ok: false })
    await expect(stageSession('s1', 'a1', 'labelled')).rejects.toMatchObject({ status: 422 })
    await expect(stageSession('s1', 'a1', 'handed_over')).rejects.toMatchObject({ status: 422 })
    await stageSession('s1', 'a1', 'awaiting_pickup')
    expect(logMilestone).toHaveBeenCalledWith('s1', 'o1', 'a1', 'pickup')
  })

  it('asks for the tracking number abroad, where nothing is booked', async () => {
    vi.mocked(getSession).mockResolvedValue(sess('packed'))
    vi.mocked(queryOne).mockResolvedValue({ ok: false })
    await expect(stageSession('s1', 'a1', 'handed_over')).rejects.toThrow('Book the shipment first: there is no AWB yet')
    vi.mocked(getStoreRegion).mockResolvedValue({ ...INDIA_REGION, country: 'DE', isIndia: false })
    await expect(stageSession('s1', 'a1', 'handed_over')).rejects.toThrow('Add the tracking number first')
  })

  it('stamps labels and handovers once the shipment is booked', async () => {
    vi.mocked(getSession).mockResolvedValue(sess('packed'))
    vi.mocked(queryOne).mockResolvedValue({ ok: true })
    await stageSession('s1', 'a1', 'labelled')
    expect(vi.mocked(query).mock.calls.map(c => c[0]).join(' ')).toContain('label_printed_at')
    await stageSession('s1', 'a1', 'handed_over')
    expect(logMilestone).toHaveBeenLastCalledWith('s1', 'o1', 'a1', 'handover')
  })

  it('refuses a stage from the wrong status', async () => {
    vi.mocked(getSession).mockResolvedValue(sess('packing'))
    await expect(stageSession('s1', 'a1', 'handed_over')).rejects.toMatchObject({ status: 409 })
    await expect(stageSession('s1', 'a1', 'packed' as any)).rejects.toMatchObject({ status: 400 })
  })
})
