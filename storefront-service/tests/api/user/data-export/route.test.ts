import { describe, it, expect, vi, beforeEach } from 'vitest'

const { redisMock } = vi.hoisted(() => ({ redisMock: { incr: vi.fn(), ttl: vi.fn(), set: vi.fn() } }))
vi.mock('@/lib/auth/jwt', () => ({ authenticateAnyUser: vi.fn() }))
vi.mock('@/lib/shared/db', () => ({ queryMany: vi.fn(), queryOne: vi.fn() }))
vi.mock('@/lib/shared/redis', () => ({ default: redisMock }))

import { GET } from '@storefront/app/api/(public)/user/data-export/route'
import * as jwt from '@/lib/auth/jwt'
import * as db from '@/lib/shared/db'

const PROFILE = { email: 'asha@example.com', first_name: 'Asha', date_of_birth: '1990-04-02' }
const ADDRESSES = [{ full_name: 'Asha', city: 'Munich', postal_code: '80802', is_default: true }]
const ORDERS = [
  {
    order_number: 'ORD-1',
    currency: 'EUR',
    total_amount: '49.90',
    // A snapshot with keys beyond the address, and a joined address row with its ids.
    shipping_address: { full_name: 'Asha', city: 'Munich', postal_code: '80802', id: 'addr-9', user_id: 'user-1' },
    billing_address: null,
    items: [{ product_name: 'Mug', quantity: 2, total_price: '49.90' }],
  },
]

const request = () => new Request('http://localhost/api/user/data-export')

function signIn(userId = 'user-1') {
  vi.mocked(jwt.authenticateAnyUser).mockResolvedValue({ userId } as any)
}

// Answers by table, so the order of the route's reads doesn't matter.
function seed(profile: unknown = PROFILE) {
  vi.mocked(db.queryOne).mockImplementation((async () => profile) as any)
  vi.mocked(db.queryMany).mockImplementation((async (sql: string) => (/FROM orders o/.test(sql) ? ORDERS : ADDRESSES)) as any)
}

beforeEach(() => {
  vi.clearAllMocks()
  redisMock.incr.mockResolvedValue(1)
  redisMock.ttl.mockResolvedValue(-1)
  redisMock.set.mockResolvedValue('OK')
})

describe('GET /api/user/data-export', () => {
  it('returns 401 when signed out and reads nothing', async () => {
    vi.mocked(jwt.authenticateAnyUser).mockResolvedValue(null)
    const res = await GET(request() as any)
    expect(res.status).toBe(401)
    expect(db.queryOne).not.toHaveBeenCalled()
    expect(db.queryMany).not.toHaveBeenCalled()
  })

  it('downloads the shopper’s profile, addresses and orders as an uncached JSON file', async () => {
    signIn()
    seed()
    const res = await GET(request() as any)
    expect(res.status).toBe(200)
    expect(res.headers.get('Content-Disposition')).toBe('attachment; filename="my-data.json"')
    expect(res.headers.get('Cache-Control')).toBe('private, no-store')
    const body = JSON.parse(await res.text())
    expect(body.profile).toEqual(PROFILE)
    expect(body.addresses).toEqual(ADDRESSES)
    expect(body.orders[0]).toMatchObject({ order_number: 'ORD-1', currency: 'EUR', items: [{ product_name: 'Mug', quantity: 2 }] })
    expect(body.orders[0].shipping_address).toEqual({ full_name: 'Asha', city: 'Munich', postal_code: '80802' })
    expect(body.orders[0].billing_address).toBeNull()
    expect(typeof body.exported_at).toBe('string')
  })

  it('keys every read on the signed-in user alone and selects no internal columns', async () => {
    signIn('user-7')
    seed()
    await GET(request() as any)
    const calls = [...vi.mocked(db.queryOne).mock.calls, ...vi.mocked(db.queryMany).mock.calls] as unknown as [string, unknown[]][]
    expect(calls).toHaveLength(3)
    for (const [sql, params] of calls) {
      expect(params).toEqual(['user-7'])
      expect(sql).not.toMatch(/admin_notes|razorpay|payment_link|view_token|gclid|utm_|meta_click|password_hash|unsubscribe_token|google_id|product_sku|is_flagged|flag_reason/)
    }
    const ordersSql = calls.find(([sql]) => /FROM orders o/.test(sql))![0]
    expect(ordersSql).toMatch(/WHERE o\.user_id = \$1 AND o\.status <> 'draft'/)
    expect(ordersSql).toContain('(SELECT public.store_currency())')
  })

  it('limits downloads per user and says when to retry', async () => {
    signIn()
    seed()
    redisMock.incr.mockResolvedValue(6)
    redisMock.ttl.mockResolvedValue(1200)
    const res = await GET(request() as any)
    expect(res.status).toBe(429)
    expect(res.headers.get('Retry-After')).toBe('1200')
    expect(redisMock.incr).toHaveBeenCalledWith('data-export:user-1')
    expect(db.queryMany).not.toHaveBeenCalled()
  })

  it('starts the hour on the first download and lets it through when Redis fails', async () => {
    signIn()
    seed()
    expect((await GET(request() as any)).status).toBe(200)
    expect(redisMock.set).toHaveBeenCalledWith('data-export:user-1', '1', 'EX', 3600)

    redisMock.incr.mockRejectedValue(new Error('down'))
    expect((await GET(request() as any)).status).toBe(200)
  })

  it('returns 401 for an account that no longer exists', async () => {
    signIn()
    seed(null)
    expect((await GET(request() as any)).status).toBe(401)
  })
})
