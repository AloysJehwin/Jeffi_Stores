import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'
import { presetsFor, legacyInvoiceFormat, NUMBER_SETTINGS_KEY } from '@jeffi/api-contracts'

vi.mock('@/lib/auth/jwt', () => ({ authenticateAdmin: vi.fn() }))
vi.mock('@/lib/shared/admin-audit', () => ({ logAdminAudit: vi.fn(async () => {}) }))
vi.mock('@/lib/region/store-region-server', () => ({
  getStoreRegion: vi.fn(async () => ({ country: 'IN', isIndia: true, timeZone: 'Asia/Kolkata', fyStartMonth: 4 })),
}))
const store = new Map<string, string>()
vi.mock('@/lib/shared/db', () => {
  const run = async (sql: string, p: any[] = []) => {
    if (sql.includes('INSERT INTO site_settings')) {
      store.set(sql.includes("'invoice_prefix'") ? 'invoice_prefix' : p[0], sql.includes("'invoice_prefix'") ? p[0] : p[1])
      return { rows: [] }
    }
    if (sql.startsWith('DELETE FROM site_settings')) return store.delete(p[0]), { rows: [] }
    if (sql.includes('FROM site_settings WHERE key = $1')) return { rows: store.has(p[0]) ? [{ value: store.get(p[0]) }] : [] }
    if (sql.includes("key = 'invoice_prefix' OR")) return { rows: [...store].filter(([k]) => k === 'invoice_prefix' || k.startsWith('number_widened_')).map(([key, value]) => ({ key, value })) }
    if (sql.includes('FROM orders WHERE order_number')) return { rows: p[0] === 'ORD-261230-K7Q2M' ? [{ id: 'o1' }] : [] }
    return { rows: [] }
  }
  return {
    query: vi.fn(run),
    queryMany: vi.fn(async (sql: string, p?: any[]) => (await run(sql, p)).rows),
    queryOne: vi.fn(async (sql: string, p?: any[]) => (await run(sql, p)).rows[0] ?? null),
  }
})

import { GET, PUT } from '@admin/app/api/(admin)/admin/settings/numbering/route'
import { GET as EXPLAIN } from '@admin/app/api/(admin)/admin/numbering/explain/route'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { logAdminAudit } from '@/lib/shared/admin-audit'

const as = (scopes: string[]) => vi.mocked(authenticateAdmin).mockResolvedValue({ adminId: 'a1', role: 'admin', scopes } as any)
const put = (body: unknown) => PUT(new NextRequest('http://localhost/api/admin/settings/numbering', { method: 'PUT', body: JSON.stringify(body) }))
const get = () => GET(new NextRequest('http://localhost/api/admin/settings/numbering'))
const explain = (n: string) => EXPLAIN(new NextRequest(`http://localhost/api/admin/numbering/explain?n=${encodeURIComponent(n)}`))

beforeEach(() => {
  vi.clearAllMocks()
  store.clear()
})

describe('/api/admin/settings/numbering', () => {
  it('needs a session, settings:read to look and settings:write to change', async () => {
    vi.mocked(authenticateAdmin).mockResolvedValue(null)
    expect((await get()).status).toBe(401)
    as(['orders:read'])
    expect((await get()).status).toBe(403)
    as(['settings:read'])
    expect((await get()).status).toBe(200)
    expect((await put({ kind: 'order', format: null })).status).toBe(403)
  })

  it('saves a format, logs the change and keeps the replaced one readable', async () => {
    as(['settings:write'])
    const a = presetsFor('order')[0].format
    expect((await put({ kind: 'order', format: a })).status).toBe(200)
    expect((await put({ kind: 'order', format: presetsFor('order')[2].format })).status).toBe(200)
    const saved = JSON.parse(store.get(NUMBER_SETTINGS_KEY)!)
    expect(saved.kinds.order.past[0].format).toEqual(a)
    expect(logAdminAudit).toHaveBeenCalledWith(expect.objectContaining({ adminId: 'a1', entityType: 'settings', diff: { 'number_formats.order': { from: a, to: presetsFor('order')[2].format } } }))
  })

  it('refuses a format that could repeat itself, with the reason', async () => {
    as(['settings:write'])
    const res = await put({ kind: 'order', format: { blocks: [{ type: 'text', value: 'ORD' }], separator: '-', random: { length: 4, chars: 'mixed' } } })
    expect(res.status).toBe(400)
    expect((await res.json()).problems).toEqual([{ code: 'randomNeedsDate' }])
    expect(store.has(NUMBER_SETTINGS_KEY)).toBe(false)
  })

  it('keeps the invoice prefix in step with the invoice format', async () => {
    as(['settings:read', 'settings:write'])
    expect((await put({ kind: 'invoice', format: legacyInvoiceFormat('ACME') })).status).toBe(200)
    expect(store.get('invoice_prefix')).toBe('ACME')
    store.set('number_widened_order', '2026-12-30T10:00:00.000Z')
    const body = await (await get()).json()
    expect(body).toMatchObject({ invoicePrefix: 'ACME', isIndia: true, widened: { order: '2026-12-30T10:00:00.000Z' } })
  })
})

describe('/api/admin/numbering/explain', () => {
  it('explains a number to any admin and links the entry only for those who may read it', async () => {
    store.set(NUMBER_SETTINGS_KEY, JSON.stringify({ v: 1, kinds: { order: { format: presetsFor('order')[2].format, since: '2026-12-01T00:00:00.000Z' } } }))
    as([])
    let body = await (await explain('ord-261230-k7q2m')).json()
    expect(body.found).toEqual([])
    as(['orders:read'])
    body = await (await explain(' #ORD-261230-K7Q2M ')).json()
    expect(body.found).toEqual([{ kind: 'order', href: '/admin/orders/o1/view' }])
    vi.mocked(authenticateAdmin).mockResolvedValue(null)
    expect((await explain('x')).status).toBe(401)
  })
})
