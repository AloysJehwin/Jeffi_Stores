// @vitest-environment node
//
// DB-backed (jeffi_test): the store's own number formats under many entries at once, and an order in a format
// unlike the old one is placed, scanned and explained like any other.
import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { API_DB_ENABLED, requireTestDb, FIXTURES, uniqueSuffix } from '../../../infra/shared/store-core/integration-tests/db/harness'
import { makeAdminSession, apiRequest, endPool } from '../../../infra/shared/store-core/integration-tests/db/helpers'
import type { NumberFormat } from '@jeffi/api-contracts'

describe.skipIf(!API_DB_ENABLED)('number formats (real DB)', () => {
  let db: typeof import('@/lib/shared/db')
  let numbers: typeof import('@/lib/numbering/entry-number')
  let byNumber: typeof import('@admin/app/api/(admin)/admin/orders/by-number/route')
  let explain: typeof import('@admin/app/api/(admin)/admin/numbering/explain/route')
  let sid = ''
  let before: string | null = null
  const tag = uniqueSuffix().slice(0, 4).toUpperCase().replace(/[^A-Z]/g, 'Q')
  const orderIds: string[] = []

  const save = async (kind: string, format: NumberFormat) => {
    const row = await db.queryOne<{ value: string }>(`SELECT value FROM site_settings WHERE key = 'number_formats'`)
    const all = row ? JSON.parse(row.value) : { v: 1, kinds: {} }
    all.kinds[kind] = { format, since: new Date().toISOString() }
    await db.query(
      `INSERT INTO site_settings (key, value) VALUES ('number_formats', $1) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
      [JSON.stringify(all)]
    )
  }
  const placeOrder = async (number: string) => {
    const r = await db.queryOne<{ id: string }>(
      `INSERT INTO orders (order_number, status, payment_status, subtotal, total_amount) VALUES ($1, 'confirmed', 'paid', 50, 50) RETURNING id`,
      [number]
    )
    orderIds.push(r!.id)
    return r!.id
  }

  beforeAll(async () => {
    requireTestDb()
    db = await import('@/lib/shared/db')
    numbers = await import('@/lib/numbering/entry-number')
    byNumber = await import('@admin/app/api/(admin)/admin/orders/by-number/route')
    explain = await import('@admin/app/api/(admin)/admin/numbering/explain/route')
    const auth = await import('@/lib/auth/auth-sessions')
    ;({ sid } = await makeAdminSession(auth, FIXTURES.adminId, ['orders:read'], 'manager'))
    before = (await db.queryOne<{ value: string }>(`SELECT value FROM site_settings WHERE key = 'number_formats'`))?.value ?? null
  })

  afterAll(async () => {
    await db.query(`DELETE FROM orders WHERE id = ANY($1::uuid[])`, [orderIds]).catch(() => {})
    await db.query(`DELETE FROM entry_number_claims WHERE number LIKE $1`, [`${tag}%`]).catch(() => {})
    await db.query(`DELETE FROM entry_counters WHERE kind IN ('order', 'expense')`).catch(() => {})
    if (before == null) await db.query(`DELETE FROM site_settings WHERE key = 'number_formats'`).catch(() => {})
    else await db.query(`UPDATE site_settings SET value = $1 WHERE key = 'number_formats'`, [before]).catch(() => {})
    await db.query(`DELETE FROM auth_sessions WHERE principal_id = $1 AND principal_type = 'admin'`, [FIXTURES.adminId]).catch(() => {})
    await endPool()
  })

  it('300 orders at once with a 4-character ending and the date: every number differs, each claimed once', async () => {
    await save('order', { blocks: [{ type: 'text', value: tag }, { type: 'date', style: 'yymmdd' }], separator: '-', random: { length: 4, chars: 'mixed' } })
    const made = await Promise.all(Array.from({ length: 300 }, () => numbers.ownEntryNumber('order', { channel: 'online', payment: 'prepaid' })))
    expect(made.every(n => n && new RegExp(`^${tag}-\\d{6}-[0-9A-HJKMNP-TV-Z]{4,6}$`).test(n))).toBe(true)
    expect(new Set(made).size).toBe(300)
    const claims = await db.queryOne<{ n: string }>(`SELECT COUNT(*) AS n FROM entry_number_claims WHERE kind = 'order' AND number = ANY($1)`, [made])
    expect(Number(claims!.n)).toBe(300)
    // The orders table's own UNIQUE rule takes them all.
    await Promise.all(made.map(n => placeOrder(n!)))
  })

  it('200 running numbers at once are handed out once each, with no gap', async () => {
    await save('expense', { blocks: [{ type: 'text', value: tag }, { type: 'counter', length: 5, start: 1, restart: 'never' }], separator: '-', random: { length: 0, chars: 'mixed' } })
    const made = await Promise.all(Array.from({ length: 200 }, () => numbers.ownEntryNumber('expense')))
    const values = made.map(n => Number(n!.split('-')[1])).sort((a, b) => a - b)
    expect(values).toEqual(Array.from({ length: 200 }, (_, i) => i + 1))
  })

  it('an order in the new format is found when scanned, typed in lower case, and explained with a link', async () => {
    const number = (await numbers.ownEntryNumber('order', { channel: 'counter', payment: 'cod' }))!
    const id = await placeOrder(number)
    const scan = await byNumber.GET(await apiRequest('GET', `http://localhost/api/admin/orders/by-number?q=${number.toLowerCase()}`, { sid }))
    expect(scan.status).toBe(200)
    expect((await scan.json()).order.id).toBe(id)
    const said = await explain.GET(await apiRequest('GET', `http://localhost/api/admin/numbering/explain?n=${number}`, { sid }))
    const body = await said.json()
    expect(body.explanations[0]).toMatchObject({ kind: 'order', source: 'current' })
    expect(body.found).toContainEqual({ kind: 'order', href: `/admin/orders/${id}/view` })
  })

  it('a store that never set a format keeps its old numbers', async () => {
    await db.query(`DELETE FROM site_settings WHERE key = 'number_formats'`)
    expect(await numbers.ownEntryNumber('order')).toBeNull()
    expect(await numbers.entryNumber('order', undefined, () => 'ORD-OLD-1')).toBe('ORD-OLD-1')
  })
})
