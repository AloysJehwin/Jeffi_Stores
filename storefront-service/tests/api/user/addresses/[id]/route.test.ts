import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('@/lib/auth/jwt', () => ({
  authenticateAnyUser: vi.fn(),
}))
const client = vi.hoisted(() => ({ query: vi.fn() }))
vi.mock('@/lib/shared/db', () => ({
  query: vi.fn(),
  queryOne: vi.fn(),
  queryMany: vi.fn(),
  withTransaction: vi.fn(async (fn: any) => fn(client)),
}))
vi.mock('@/lib/shared/activity', () => ({
  logActivity: vi.fn().mockResolvedValue(undefined),
}))
vi.mock('@/lib/shared/validate', async importOriginal => ({
  ...(await importOriginal<typeof import('@/lib/shared/validate')>()),
  parseBody: vi.fn(),
}))

import { orderAddressSql } from '@jeffi/gst'
import { PATCH, DELETE } from '@storefront/app/api/(public)/user/addresses/[id]/route'
import * as jwt from '@/lib/auth/jwt'
import * as db from '@/lib/shared/db'
import * as validate from '@/lib/shared/validate'
import { invalidateStoreRegionCache } from '@/lib/region/store-region-server'

const AUTH_USER = { userId: 'user-1' }
const PARAMS = { params: Promise.resolve({ id: 'addr-42' }) }

const VALID_PATCH_BODY = {
  address_type: 'shipping',
  full_name: 'Test User',
  phone: '9876543210',
  address_line1: '123 Main St',
  city: 'Mumbai',
  state: 'Maharashtra',
  postal_code: '400001',
  country: 'India',
  is_default: false,
}

function makePatch(body: object) {
  return new Request('http://localhost/api/user/addresses/addr-42', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
}
function makeDelete() {
  return new Request('http://localhost/api/user/addresses/addr-42', { method: 'DELETE' })
}

beforeEach(() => {
  vi.clearAllMocks()
  invalidateStoreRegionCache()
})

// The orders that have only the row take a copy of it: the statement, its place among the others and what it touches.
const kept = () => {
  const i = client.query.mock.calls.findIndex(c => /UPDATE orders o/.test(c[0]))
  return { sql: client.query.mock.calls[i][0] as string, params: client.query.mock.calls[i][1], order: client.query.mock.invocationCallOrder[i] }
}

// ── PATCH ─────────────────────────────────────────────────────────────────────

describe('PATCH /api/user/addresses/[id]', () => {
  it('returns 401 when unauthenticated', async () => {
    vi.mocked(jwt.authenticateAnyUser).mockResolvedValue(null)

    const res = await PATCH(makePatch(VALID_PATCH_BODY) as any, PARAMS)
    expect(res.status).toBe(401)
  })

  it('returns parse error response when validation fails', async () => {
    vi.mocked(jwt.authenticateAnyUser).mockResolvedValue(AUTH_USER as any)
    vi.mocked(validate.parseBody).mockReturnValue({
      ok: false,
      response: new Response(JSON.stringify({ error: 'Validation failed' }), { status: 422 }),
    } as any)

    const res = await PATCH(makePatch({}) as any, PARAMS)
    expect(res.status).toBe(422)
  })

  it('returns 400 when phone is missing', async () => {
    vi.mocked(jwt.authenticateAnyUser).mockResolvedValue(AUTH_USER as any)
    vi.mocked(validate.parseBody).mockReturnValue({
      ok: true,
      data: { ...VALID_PATCH_BODY, phone: null },
    } as any)

    const res = await PATCH(makePatch({ ...VALID_PATCH_BODY, phone: '' }) as any, PARAMS)
    expect(res.status).toBe(400)
    expect((await res.json()).error).toMatch(/phone/i)
  })

  it('returns 400 for invalid phone', async () => {
    vi.mocked(jwt.authenticateAnyUser).mockResolvedValue(AUTH_USER as any)
    vi.mocked(validate.parseBody).mockReturnValue({
      ok: true,
      data: { ...VALID_PATCH_BODY, phone: '123' },
    } as any)

    const res = await PATCH(makePatch({ ...VALID_PATCH_BODY, phone: '123' }) as any, PARAMS)
    expect(res.status).toBe(400)
    expect((await res.json()).error).toMatch(/10-digit/i)
  })

  it('updates address and returns it', async () => {
    vi.mocked(jwt.authenticateAnyUser).mockResolvedValue(AUTH_USER as any)
    vi.mocked(validate.parseBody).mockReturnValue({
      ok: true,
      data: VALID_PATCH_BODY,
    } as any)
    vi.mocked(db.query).mockResolvedValue({ rows: [] } as any)
    vi.mocked(db.queryOne).mockResolvedValue({ id: 'addr-42', city: 'Mumbai' } as any)

    const res = await PATCH(makePatch(VALID_PATCH_BODY) as any, PARAMS)
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.address.id).toBe('addr-42')
  })

  it('leaves the old address on the orders placed with it, before the row changes', async () => {
    vi.mocked(jwt.authenticateAnyUser).mockResolvedValue(AUTH_USER as any)
    vi.mocked(validate.parseBody).mockReturnValue({ ok: true, data: VALID_PATCH_BODY } as any)
    vi.mocked(db.queryOne).mockResolvedValue({ id: 'addr-42' } as any)

    await PATCH(makePatch(VALID_PATCH_BODY) as any, PARAMS)
    const k = kept()
    expect(k.params).toEqual(['addr-42', 'user-1'])
    expect(k.sql).toContain(`shipping_address_snapshot = ${orderAddressSql('o')}`)
    expect(k.sql).toContain(`billing_address_snapshot = ${orderAddressSql('o', 'billing')}`)
    // Only orders without a copy, and only this shopper's.
    expect(k.sql).toMatch(/WHERE o\.user_id = \$2[\s\S]+COALESCE\(o\.shipping_address_snapshot, '\{\}'\) = '\{\}'/)
    const write = vi.mocked(db.queryOne).mock.calls.findIndex(c => /UPDATE addresses SET/.test(c[0]))
    expect(k.order).toBeLessThan(vi.mocked(db.queryOne).mock.invocationCallOrder[write])
  })

  it('unsets other defaults when is_default is true', async () => {
    vi.mocked(jwt.authenticateAnyUser).mockResolvedValue(AUTH_USER as any)
    vi.mocked(validate.parseBody).mockReturnValue({
      ok: true,
      data: { ...VALID_PATCH_BODY, is_default: true },
    } as any)
    vi.mocked(db.query).mockResolvedValue({ rows: [] } as any)
    vi.mocked(db.queryOne).mockResolvedValue({ id: 'addr-42' } as any)

    await PATCH(makePatch({ ...VALID_PATCH_BODY, is_default: true }) as any, PARAMS)
    expect(db.query).toHaveBeenCalledWith(
      expect.stringContaining('is_default = false'),
      expect.arrayContaining(['user-1', 'addr-42'])
    )
  })

  it('normalises +91 prefixed 12-digit phone', async () => {
    vi.mocked(jwt.authenticateAnyUser).mockResolvedValue(AUTH_USER as any)
    vi.mocked(validate.parseBody).mockReturnValue({
      ok: true,
      data: { ...VALID_PATCH_BODY, phone: '919876543210' },
    } as any)
    vi.mocked(db.query).mockResolvedValue({ rows: [] } as any)
    vi.mocked(db.queryOne).mockResolvedValue({ id: 'addr-42' } as any)

    const res = await PATCH(makePatch({ ...VALID_PATCH_BODY, phone: '919876543210' }) as any, PARAMS)
    expect(res.status).toBe(200)
    expect(db.queryOne).toHaveBeenCalledWith(expect.any(String), expect.arrayContaining(['+919876543210']))
  })

  it('saves a German store\'s address with its country and an international number', async () => {
    const { parseBody } = await vi.importActual<typeof import('@/lib/shared/validate')>('@/lib/shared/validate')
    vi.mocked(jwt.authenticateAnyUser).mockResolvedValue(AUTH_USER as any)
    vi.mocked(validate.parseBody).mockImplementationOnce(parseBody as any)
    vi.mocked(db.queryMany).mockResolvedValueOnce([{ key: 'store_country', value: 'DE' }] as any)
    vi.mocked(db.queryOne).mockResolvedValue({ id: 'addr-42' } as any)

    const res = await PATCH(makePatch({ full_name: 'Erika Muster', phone: '030 1234567', address_line1: 'Teststraße 1', city: 'Berlin', postal_code: '10115', country_code: 'DE' }) as any, PARAMS)
    expect(res.status).toBe(200)
    expect(vi.mocked(db.queryOne).mock.calls[0][1]).toEqual(expect.arrayContaining(['10115', 'Germany', '+49301234567', 'DE']))
  })

  it('returns 404 when address not found', async () => {
    vi.mocked(jwt.authenticateAnyUser).mockResolvedValue(AUTH_USER as any)
    vi.mocked(validate.parseBody).mockReturnValue({
      ok: true,
      data: VALID_PATCH_BODY,
    } as any)
    vi.mocked(db.query).mockResolvedValue({ rows: [] } as any)
    vi.mocked(db.queryOne).mockResolvedValue(null as any)

    const res = await PATCH(makePatch(VALID_PATCH_BODY) as any, PARAMS)
    expect(res.status).toBe(404)
  })

  it('returns 500 when db throws', async () => {
    vi.mocked(jwt.authenticateAnyUser).mockResolvedValue(AUTH_USER as any)
    vi.mocked(validate.parseBody).mockReturnValue({
      ok: true,
      data: VALID_PATCH_BODY,
    } as any)
    vi.mocked(db.queryOne).mockRejectedValue(new Error('db fail'))

    const res = await PATCH(makePatch(VALID_PATCH_BODY) as any, PARAMS)
    expect(res.status).toBe(500)
  })
})

// ── DELETE ────────────────────────────────────────────────────────────────────

describe('DELETE /api/user/addresses/[id]', () => {
  it('returns 401 when unauthenticated', async () => {
    vi.mocked(jwt.authenticateAnyUser).mockResolvedValue(null)

    const res = await DELETE(makeDelete() as any, PARAMS)
    expect(res.status).toBe(401)
  })

  it('returns 404 when address not found', async () => {
    vi.mocked(jwt.authenticateAnyUser).mockResolvedValue(AUTH_USER as any)
    vi.mocked(db.queryOne).mockResolvedValue(null as any)

    const res = await DELETE(makeDelete() as any, PARAMS)
    expect(res.status).toBe(404)
  })

  it('returns 400 when trying to delete default address', async () => {
    vi.mocked(jwt.authenticateAnyUser).mockResolvedValue(AUTH_USER as any)
    vi.mocked(db.queryOne).mockResolvedValue({ is_default: true } as any)

    const res = await DELETE(makeDelete() as any, PARAMS)
    expect(res.status).toBe(400)
    const body = await res.json()
    expect(body.error).toMatch(/default address cannot be deleted/i)
  })

  it('deletes non-default address and returns success', async () => {
    vi.mocked(jwt.authenticateAnyUser).mockResolvedValue(AUTH_USER as any)
    vi.mocked(db.queryOne).mockResolvedValue({ is_default: false } as any)
    vi.mocked(db.query).mockResolvedValue({ rows: [] } as any)

    const res = await DELETE(makeDelete() as any, PARAMS)
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.message).toMatch(/deleted successfully/i)
    // null out FK references first (2 UPDATE calls), then DELETE
    expect(db.query).toHaveBeenCalledTimes(3)
    expect(db.query).toHaveBeenCalledWith(expect.stringContaining('shipping_address_id = NULL'), ['addr-42'])
    expect(db.query).toHaveBeenCalledWith(expect.stringContaining('billing_address_id = NULL'), ['addr-42'])
    expect(db.query).toHaveBeenCalledWith(
      expect.stringContaining('DELETE FROM addresses'),
      expect.arrayContaining(['addr-42', 'user-1'])
    )
    // The orders keep the address before they lose the link to it.
    expect(kept().params).toEqual(['addr-42', 'user-1'])
    expect(kept().order).toBeLessThan(vi.mocked(db.query).mock.invocationCallOrder[0])
  })

  it('returns 500 when db throws', async () => {
    vi.mocked(jwt.authenticateAnyUser).mockResolvedValue(AUTH_USER as any)
    vi.mocked(db.queryOne).mockRejectedValue(new Error('db fail'))

    const res = await DELETE(makeDelete() as any, PARAMS)
    expect(res.status).toBe(500)
  })
})
