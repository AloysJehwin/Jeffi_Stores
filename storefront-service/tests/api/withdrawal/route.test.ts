import { describe, it, expect, vi, beforeEach } from 'vitest'
import { INDIA_REGION, defaultsForCountry } from '@/lib/region/store-region'

const m = vi.hoisted(() => ({
  region: undefined as any,
  queryOne: vi.fn(),
  redis: { incr: vi.fn(), ttl: vi.fn(), set: vi.fn() },
  confirm: vi.fn(),
  notify: vi.fn(),
  task: vi.fn(),
  activity: vi.fn(),
  auth: vi.fn(),
}))
vi.mock('@/lib/region/store-region-server', () => ({ getStoreRegion: async () => m.region }))
vi.mock('@/lib/shared/db', () => ({ queryOne: m.queryOne, queryMany: vi.fn(async () => []), query: vi.fn() }))
vi.mock('@/lib/shared/redis', () => ({ default: m.redis }))
vi.mock('@/lib/email/withdrawal', () => ({ sendWithdrawalConfirmation: m.confirm, sendWithdrawalStaffMail: vi.fn() }))
vi.mock('@/lib/shared/admin-notify', () => ({ createAdminNotification: m.notify }))
vi.mock('@/lib/shared/auto-tasks', () => ({ createAutoTask: m.task }))
vi.mock('@/lib/shared/activity', () => ({ logActivity: m.activity }))
vi.mock('@/lib/auth/jwt', () => ({ authenticateAnyUser: m.auth }))

import { POST } from '@storefront/app/api/(public)/withdrawal/route'

// A store in Europe records every declaration and confirms it by email; the visitor can't tell whether an order matched.

const abroad = (country: string) => ({ country, isIndia: false, ...defaultsForCountry(country) })
const ORDER = { id: 'order-1', order_number: '1042', user_id: 'user-9' }
const RECEIVED_AT = new Date('2026-12-24T20:30:00Z')
const DECLARATION = { name: 'Asha Rao', order: '#1042', email: 'asha@example.com', locale: 'en' }

const post = (body: unknown) =>
  POST(new Request('http://localhost/api/withdrawal', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }) as any)
// The order lookup answers `match`; the insert returns the new row.
const seed = (match: typeof ORDER | null) =>
  m.queryOne.mockImplementation(async (sql: string) => (/INSERT INTO withdrawal_requests/.test(sql) ? { id: 'w-1', received_at: RECEIVED_AT } : match))
const insert = () => m.queryOne.mock.calls.find(([sql]) => /INSERT INTO withdrawal_requests/.test(sql))!

beforeEach(() => {
  vi.clearAllMocks()
  m.region = abroad('DE')
  m.auth.mockRejectedValue(new Error('signed out'))
  m.redis.incr.mockResolvedValue(1)
  m.redis.ttl.mockResolvedValue(-1)
  m.redis.set.mockResolvedValue('OK')
  m.confirm.mockResolvedValue(undefined)
  m.notify.mockResolvedValue(undefined)
  m.task.mockResolvedValue('task-1')
  m.activity.mockResolvedValue(undefined)
})

describe('POST /api/withdrawal in a German store', () => {
  it('records a declaration that matches an order, confirms it and alerts staff', async () => {
    seed(ORDER)
    const res = await post({ ...DECLARATION, items: 'The blue mug' })
    expect(res.status).toBe(200)
    expect(res.headers.get('Cache-Control')).toBe('private, no-store')
    const body = await res.json()
    expect(body).toEqual({ ok: true, receivedAt: '2026-12-24T20:30:00.000Z', received: expect.stringContaining('2026') })
    // Berlin time, an hour ahead of UTC in December.
    expect(body.received).toMatch(/21:30|9:30/)

    const [sql, params] = insert()
    expect(sql).not.toMatch(/reason/i)
    expect(params).toEqual(['order-1', 'user-9', 'Asha Rao', '#1042', 'The blue mug', 'asha@example.com', 'en'])
    expect(m.confirm).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'w-1', to: 'asha@example.com', name: 'Asha Rao', order: '#1042', items: 'The blue mug', received: body.received })
    )
    expect(m.notify).toHaveBeenCalledWith(expect.objectContaining({ type: 'withdrawal_received', link: '/admin/orders/order-1', entityId: 'w-1' }))
    expect(m.task).toHaveBeenCalledWith(expect.objectContaining({ sourceKind: 'review_withdrawal', sourceRefId: 'w-1', orderId: 'order-1', userId: 'user-9' }))
    expect(m.activity).toHaveBeenCalledWith(expect.objectContaining({ kind: 'withdrawal_received', referenceId: 'order-1', userId: 'user-9' }))
  })

  it('records and confirms one that matches no order, and answers exactly the same', async () => {
    seed(ORDER)
    const matched = await (await post(DECLARATION)).json()
    vi.clearAllMocks()
    seed(null)
    const res = await post(DECLARATION)
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual(matched)

    const [, params] = insert()
    expect(params).toEqual([null, null, 'Asha Rao', '#1042', null, 'asha@example.com', 'en'])
    expect(m.confirm).toHaveBeenCalledWith(expect.objectContaining({ to: 'asha@example.com', items: null }))
    expect(m.task).toHaveBeenCalledWith(expect.objectContaining({ orderId: null, userId: null }))
    expect(m.notify).toHaveBeenCalledWith(expect.objectContaining({ link: '/admin/returns?tab=withdrawals' }))
    expect(m.activity).not.toHaveBeenCalled()
  })

  it('looks the order up by number and email, without the leading #', async () => {
    seed(null)
    await post(DECLARATION)
    const lookup = m.queryOne.mock.calls.find(([sql]) => /FROM orders o/.test(sql))!
    expect(lookup[1]).toEqual(['1042', 'asha@example.com'])
  })

  it('links a signed-in shopper even without a matching order', async () => {
    m.auth.mockResolvedValue({ userId: 'user-3' })
    seed(null)
    await post(DECLARATION)
    expect(insert()[1][1]).toBe('user-3')
  })

  it('still records but sends no more than five confirmations a day to one address', async () => {
    m.redis.incr.mockResolvedValue(6)
    m.redis.ttl.mockResolvedValue(3000)
    seed(null)
    const res = await post(DECLARATION)
    expect(res.status).toBe(200)
    expect(insert()).toBeDefined()
    expect(m.confirm).not.toHaveBeenCalled()
  })

  it('rejects a declaration without a name, an order or a valid email, and records nothing', async () => {
    for (const bad of [{ ...DECLARATION, name: ' ' }, { ...DECLARATION, order: '' }, { ...DECLARATION, email: 'not-an-email' }]) {
      const res = await post(bad)
      expect(res.status).toBe(400)
    }
    expect(m.queryOne).not.toHaveBeenCalled()
    expect(m.confirm).not.toHaveBeenCalled()
  })
})

describe('POST /api/withdrawal outside Europe', () => {
  it.each([
    ['India', INDIA_REGION],
    ['the US', abroad('US')],
  ])('a store in %s answers 404 and records nothing', async (_name, region) => {
    m.region = region
    seed(ORDER)
    const res = await post(DECLARATION)
    expect(res.status).toBe(404)
    expect(m.queryOne).not.toHaveBeenCalled()
    expect(m.confirm).not.toHaveBeenCalled()
  })
})
