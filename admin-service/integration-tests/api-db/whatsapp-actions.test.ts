// @vitest-environment node
//
// DB-backed API tests (jeffi_test tier) — the WhatsApp page's in-chat actions on real SQL: dues, rewards, the
// documents list, selling previews, back-in-stock sign-ups and sweep, and the paid hook. Nothing reaches Meta (no
// sender row in the test DB).
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest'
import crypto from 'crypto'
import { API_DB_ENABLED, requireTestDb, FIXTURES } from '../../../infra/shared/store-core/integration-tests/db/harness'
import { makeAdminSession, apiRequest, endPool } from '../../../infra/shared/store-core/integration-tests/db/helpers'

describe.skipIf(!API_DB_ENABLED)('WhatsApp in-chat actions (real DB)', () => {
  let db: typeof import('@/lib/shared/db')
  let statement: any, rewards: any, documents: any, sell: any, alerts: any
  let sid = ''

  const sfx = crypto.randomBytes(4).toString('hex')
  const phone = `+9198${parseInt(sfx, 16).toString().padStart(8, '0').slice(-8)}`
  const sessionId = crypto.randomUUID()
  const base = 'http://localhost/api/admin/whatsapp/chats'
  const ctx = () => ({ params: Promise.resolve({ sessionId }) })

  beforeAll(async () => {
    requireTestDb()
    db = await import('@/lib/shared/db')
    const auth = await import('@/lib/auth/auth-sessions')
    statement = await import('@admin/app/api/(admin)/admin/whatsapp/chats/[sessionId]/statement/route')
    rewards = await import('@admin/app/api/(admin)/admin/whatsapp/chats/[sessionId]/rewards/route')
    documents = await import('@admin/app/api/(admin)/admin/whatsapp/chats/[sessionId]/documents/route')
    sell = await import('@admin/app/api/(admin)/admin/whatsapp/chats/[sessionId]/sell/route')
    alerts = await import('@admin/app/api/(admin)/admin/whatsapp/chats/[sessionId]/stock-alerts/route')
    ;({ sid } = await makeAdminSession(auth, FIXTURES.adminId, ['*'], 'administrator'))
    await db.query(
      `INSERT INTO support_sessions (id, channel, handler, user_id, contact_phone, contact_name, wa_provider, wa_audience, last_message_at, wa_window_expires_at, ticket_number)
       VALUES ($1, 'whatsapp', 'human', $2, $3, $4, 'meta', 'customer', now(), now() + interval '20 hours', $5)`,
      [sessionId, FIXTURES.customerId, phone, `Ravi ${sfx}`, `WA-${sfx}`]
    )
  })

  afterAll(async () => {
    if (db) {
      await db.query(`DELETE FROM back_in_stock_notify WHERE session_id = $1`, [sessionId]).catch(() => {})
      await db.query(`DELETE FROM support_sessions WHERE id = $1`, [sessionId]).catch(() => {})
    }
    await endPool()
  })

  it('shows the customer\'s dues and credit', async () => {
    const res = await statement.GET(await apiRequest('GET', `${base}/${sessionId}/statement`, { sid }), ctx())
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(Array.isArray(body.orders)).toBe(true)
    expect(typeof body.totalDue).toBe('number')
  })

  it('reads the rewards programmes', async () => {
    const res = await rewards.GET(await apiRequest('GET', `${base}/${sessionId}/rewards`, { sid }), ctx())
    expect(res.status).toBe(200)
  })

  it('lists the documents this chat can send', async () => {
    const res = await documents.GET(await apiRequest('GET', `${base}/${sessionId}/documents`, { sid }), ctx())
    expect(res.status).toBe(200)
  })

  it('prices a cart at catalog prices and previews the last order', async () => {
    const res = await sell.POST(await apiRequest('POST', `${base}/${sessionId}/sell`, { sid, body: { action: 'preview', items: [{ productId: FIXTURES.product1, qty: 2 }] } }), ctx())
    expect(res.status).toBe(200)
    const cart = await res.json()
    expect(cart.lines.length + cart.skipped.length).toBe(1)
    const last = await sell.POST(await apiRequest('POST', `${base}/${sessionId}/sell`, { sid, body: { action: 'reorder_preview' } }), ctx())
    expect([200, 404]).toContain(last.status)
  })

  it('registers back-in-stock only for out-of-stock items, and the sweep runs', async () => {
    const list = await alerts.GET(await apiRequest('GET', `${base}/${sessionId}/stock-alerts`, { sid }), ctx())
    expect(list.status).toBe(200)
    const inStock = (await db.queryOne<{ s: string }>(`SELECT stock_status AS s FROM products WHERE id = $1`, [FIXTURES.product1]))?.s !== 'Out of Stock'
    const post = await alerts.POST(await apiRequest('POST', `${base}/${sessionId}/stock-alerts`, { sid, body: { items: [{ productId: FIXTURES.product1 }] } }), ctx())
    expect(post.status).toBe(inStock ? 409 : 200)
    const { sweepBackInStock } = await import('@/lib/whatsapp/stock-alerts')
    const out = await sweepBackInStock()
    expect(out.claimed).toBeGreaterThanOrEqual(0)
  })

  it('the paid hook finds no chat for an unlinked order and stays quiet', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {})
    const { afterOrderPaid } = await import('@/lib/whatsapp/paid')
    await afterOrderPaid(crypto.randomUUID())
    expect(errors.mock.calls.filter(c => String(c[0]).includes('[whatsapp] paid'))).toEqual([])
    errors.mockRestore()
  })
})
