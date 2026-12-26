import { vi, describe, it, expect, beforeEach } from 'vitest'

vi.mock('@/lib/shared/db', () => ({
  query: vi.fn().mockResolvedValue({ rowCount: 0 }),
  queryOne: vi.fn(),
  queryMany: vi.fn(),
  withTransaction: vi.fn(),
}))
vi.mock('@/lib/shared/auto-tasks', () => ({ createAutoTask: vi.fn() }))
vi.mock('@/lib/region/store-region-server', () => ({ getStoreRegion: vi.fn() }))

import { GET } from '@admin/app/api/(internal)/cron/sweep-auto-tasks/route'
import { queryMany } from '@/lib/shared/db'
import { createAutoTask } from '@/lib/shared/auto-tasks'
import { getStoreRegion } from '@/lib/region/store-region-server'
import { INDIA_REGION, defaultsForCountry } from '@/lib/region/store-region'

const mockQueryMany = vi.mocked(queryMany)
const mockCreateAutoTask = vi.mocked(createAutoTask)

function makeRequest(auth?: string) {
  return new Request('http://localhost/api/cron/sweep-auto-tasks', {
    headers: auth ? { authorization: auth } : {},
  })
}

describe('GET /api/cron/sweep-auto-tasks', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    process.env.CRON_SECRET = 'test-cron-secret'
    vi.mocked(getStoreRegion).mockResolvedValue(INDIA_REGION)
  })

  it('returns 401 without auth', async () => {
    const res = await GET(makeRequest() as any)
    expect(res.status).toBe(401)
  })

  it('returns 401 with wrong secret', async () => {
    const res = await GET(makeRequest('Bearer bad') as any)
    expect(res.status).toBe(401)
  })

  it('returns success with zero rows for every rule', async () => {
    // Called once per RULES entry (13 rules)
    mockQueryMany.mockResolvedValue([])
    mockCreateAutoTask.mockResolvedValue(null)

    const res = await GET(makeRequest('Bearer test-cron-secret') as any)
    expect(res.status).toBe(200)
    const json = await res.json()
    expect(json.success).toBe(true)
    expect(json.totalCreated).toBe(0)
  })

  it('no fulfilment-reminder rule ever selects a granted (digital) order', async () => {
    mockQueryMany.mockResolvedValue([])
    await GET(makeRequest('Bearer test-cron-secret') as any)
    for (const [sql] of mockQueryMany.mock.calls) expect(String(sql)).not.toContain("'granted'")
  })

  it('creates tasks for matched rows', async () => {
    mockQueryMany.mockResolvedValueOnce([{ user_id: 'u1', ref_id: 'r1', title: 'Task 1' }]).mockResolvedValue([])
    mockCreateAutoTask.mockResolvedValueOnce('task-id').mockResolvedValue(null)

    const res = await GET(makeRequest('Bearer test-cron-secret') as any)
    const json = await res.json()
    expect(json.totalCreated).toBe(1)
    expect(mockCreateAutoTask).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'u1',
        sourceRefId: 'r1',
        title: 'Task 1',
      })
    )
  })

  it('collects errors per rule and returns them', async () => {
    mockQueryMany.mockRejectedValueOnce(new Error('db error')).mockResolvedValue([])

    const res = await GET(makeRequest('Bearer test-cron-secret') as any)
    const json = await res.json()
    expect(json.errors).toBeDefined()
    expect(json.errors[0]).toContain('db error')
  })

  it('does not include errors key when no errors occurred', async () => {
    mockQueryMany.mockResolvedValue([])
    const res = await GET(makeRequest('Bearer test-cron-secret') as any)
    const json = await res.json()
    expect(json.errors).toBeUndefined()
  })
})

describe('VIP check-in wording', () => {
  const vipOnly = async (sql: string) =>
    (String(sql).includes('Check in with VIP customer') ? [{ user_id: 'u1', ref_id: 'u1', title: 'Check in with VIP customer' }] : []) as any

  beforeEach(() => {
    vi.clearAllMocks()
    process.env.CRON_SECRET = 'test-cron-secret'
    mockQueryMany.mockImplementation(vipOnly as any)
    mockCreateAutoTask.mockResolvedValue('t1' as any)
  })

  it('keeps the rupee wording for an Indian store', async () => {
    vi.mocked(getStoreRegion).mockResolvedValue(INDIA_REGION)
    await GET(makeRequest('Bearer test-cron-secret') as any)
    expect(mockCreateAutoTask).toHaveBeenCalledWith(expect.objectContaining({ sourceKind: 'vip_check_in', description: "VIP customer (>₹50k LTV) hasn't ordered in 60+ days." }))
  })

  it('words the threshold in the currency of a store abroad', async () => {
    vi.mocked(getStoreRegion).mockResolvedValue({ ...defaultsForCountry('DE'), country: 'DE', isIndia: false })
    await GET(makeRequest('Bearer test-cron-secret') as any)
    expect(mockCreateAutoTask).toHaveBeenCalledWith(expect.objectContaining({ sourceKind: 'vip_check_in', description: expect.stringContaining('€50,000') }))
    mockQueryMany.mockReset()
  })
})

describe('courier and tax wording', () => {
  const tasks = async () => {
    vi.clearAllMocks()
    process.env.CRON_SECRET = 'test-cron-secret'
    mockQueryMany.mockResolvedValue([{ user_id: 'u1', ref_id: 'r1', title: 'From the query' }])
    mockCreateAutoTask.mockResolvedValue('t1')
    await GET(makeRequest('Bearer test-cron-secret') as any)
    mockQueryMany.mockReset()
    return Object.fromEntries(mockCreateAutoTask.mock.calls.map(([task]) => [task.sourceKind, task]))
  }

  it('keeps the Indian words for an Indian store', async () => {
    vi.mocked(getStoreRegion).mockResolvedValue(INDIA_REGION)
    const { stuck_shipment, ndr_check, collect_gst } = await tasks()
    expect(stuck_shipment.description).toBe('Order has been "dispatched/shipped" for >7 days with no fresh Delhivery update.')
    expect(ndr_check.description).toBe('Order has been "out for delivery" for over 2 days — likely NDR.')
    expect(collect_gst).toMatchObject({ title: 'From the query', description: 'B2B customer registered without GST number.' })
  })

  it('names no Indian courier or tax in a store abroad', async () => {
    vi.mocked(getStoreRegion).mockResolvedValue({ ...defaultsForCountry('DE'), country: 'DE', isIndia: false })
    const all = await tasks()
    expect(all.stuck_shipment.description).toBe('Order has been "dispatched/shipped" for >7 days with no fresh courier update.')
    // A business buyer's tax ID is optional there.
    expect(all.collect_gst).toBeUndefined()
    expect(JSON.stringify(all)).not.toMatch(/Delhivery|NDR|GST number|₹/)
  })
})
