// @vitest-environment node
//
// DB-backed API tests (jeffi_test tier) — admin orders READ routes. Every route goes through the real
// authenticateAdmin → resolveSession → hasScope chain against seeded admin sessions, then reads real rows.
// Covered: by-number, [id] GET, revenue-trend, overview, [id]/mail-logs, [id]/adjustments GET, [id]/entitlements GET.
import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { API_DB_ENABLED, requireTestDb, FIXTURES, uniqueSuffix } from '../../../infra/shared/store-core/integration-tests/db/harness'
import { makeAdminSession, apiRequest, endPool } from '../../../infra/shared/store-core/integration-tests/db/helpers'

describe.skipIf(!API_DB_ENABLED)('admin orders read API (real DB)', () => {
  let db: typeof import('@/lib/shared/db')
  let byNumberGET: (req: any) => Promise<Response>
  let orderGET: (req: any, ctx: any) => Promise<Response>
  let trendGET: (req: any) => Promise<Response>
  let overviewGET: (req: any) => Promise<Response>
  let mailLogsGET: (req: any, ctx: any) => Promise<Response>
  let adjustmentsGET: (req: any, ctx: any) => Promise<Response>
  let entitlementsGET: (req: any, ctx: any) => Promise<Response>

  let fullSid = ''
  let narrowSid = ''

  // Seeded rows (crypto-random ids, cleaned up in afterAll).
  const sfx = uniqueSuffix()
  const orderId = `00000000-0000-4000-d000-${sfx.padEnd(12, '0').slice(0, 12)}`
  const orderNumber = `APIT-${sfx}`
  const itemId = `00000000-0000-4000-e000-${sfx.padEnd(12, '0').slice(0, 12)}`
  const adjId = `00000000-0000-4000-f000-${sfx.padEnd(12, '0').slice(0, 12)}`
  let mailLogId = ''

  const ctx = (id: string) => ({ params: Promise.resolve({ id }) })

  beforeAll(async () => {
    requireTestDb()
    db = await import('@/lib/shared/db')
    const auth = await import('@/lib/auth/auth-sessions')
    byNumberGET = (await import('@admin/app/api/(admin)/admin/orders/by-number/route')).GET as any
    orderGET = (await import('@admin/app/api/(admin)/admin/orders/[id]/route')).GET as any
    trendGET = (await import('@admin/app/api/(admin)/admin/orders/revenue-trend/route')).GET as any
    overviewGET = (await import('@admin/app/api/(admin)/admin/orders/overview/route')).GET as any
    mailLogsGET = (await import('@admin/app/api/(admin)/admin/orders/[id]/mail-logs/route')).GET as any
    adjustmentsGET = (await import('@admin/app/api/(admin)/admin/orders/[id]/adjustments/route')).GET as any
    entitlementsGET = (await import('@admin/app/api/(admin)/admin/orders/[id]/entitlements/route')).GET as any

    ;({ sid: fullSid } = await makeAdminSession(auth, FIXTURES.adminId, ['*'], 'administrator'))
    // Narrow non-platform admin whose scopes lack orders:read → 403.
    ;({ sid: narrowSid } = await makeAdminSession(auth, FIXTURES.adminId, ['dashboard:read'], 'manager'))

    // An order with one (digital) item, plus one adjustment and one mail-log referencing it.
    await db.query(
      `INSERT INTO orders (id, order_number, user_id, status, payment_status, subtotal, total_amount, source, payment_mode)
       VALUES ($1,$2,$3,'confirmed','unpaid',100.00,100.00,'online','cash')`,
      [orderId, orderNumber, FIXTURES.customerId]
    )
    await db.query(
      `INSERT INTO order_items (id, order_id, product_id, product_name, quantity, unit_price, total_price, is_digital)
       VALUES ($1,$2,$3,'API Test Bolt',1,100.00,100.00,TRUE)`,
      [itemId, orderId, FIXTURES.product1]
    )
    await db.query(
      `INSERT INTO order_adjustments (id, order_id, status, settlement_type, net_diff, old_subtotal, new_subtotal, old_total, new_total)
       VALUES ($1,$2,'applied','refund',-10.00,100.00,90.00,100.00,90.00)`,
      [adjId, orderId]
    )
    const log = await db.queryOne<{ id: string }>(
      `INSERT INTO email_logs (email, subject, template_name, kind, status, entity_type, entity_id)
       VALUES ('apitest-customer@jeffi.test','Order mail','order_confirmation','order','sent','orders',$1) RETURNING id`,
      [orderId]
    )
    mailLogId = log!.id
  })

  afterAll(async () => {
    await db.query(`DELETE FROM email_logs WHERE id = $1`, [mailLogId]).catch(() => {})
    await db.query(`DELETE FROM order_adjustments WHERE id = $1`, [adjId]).catch(() => {})
    await db.query(`DELETE FROM order_items WHERE id = $1`, [itemId]).catch(() => {})
    await db.query(`DELETE FROM orders WHERE id = $1`, [orderId]).catch(() => {})
    await db.query(`DELETE FROM auth_sessions WHERE principal_id = $1 AND principal_type='admin'`, [FIXTURES.adminId]).catch(() => {})
    await endPool()
  })

  // ---- by-number (GET, orders:read) ----
  describe('GET /orders/by-number', () => {
    const url = (q: string) => `http://localhost/api/admin/orders/by-number?q=${encodeURIComponent(q)}`

    it('401 without a session', async () => {
      const res = await byNumberGET(await apiRequest('GET', url(orderNumber)) as any)
      expect(res.status).toBe(401)
    })
    it('403 for an admin lacking orders:read', async () => {
      const res = await byNumberGET(await apiRequest('GET', url(orderNumber), { sid: narrowSid }) as any)
      expect(res.status).toBe(403)
    })
    it('400 when q is missing', async () => {
      const res = await byNumberGET(await apiRequest('GET', 'http://localhost/api/admin/orders/by-number', { sid: fullSid }) as any)
      expect(res.status).toBe(400)
    })
    it('404 when no order matches', async () => {
      const res = await byNumberGET(await apiRequest('GET', url('NO-SUCH-ORDER'), { sid: fullSid }) as any)
      expect(res.status).toBe(404)
    })
    it('200 returns the seeded order by number', async () => {
      const res = await byNumberGET(await apiRequest('GET', url(orderNumber), { sid: fullSid }) as any)
      expect(res.status).toBe(200)
      const body = await res.json()
      expect(body.order.id).toBe(orderId)
      expect(body.order.order_number).toBe(orderNumber)
      expect(body.order.payment_status).toBe('unpaid')
    })
  })

  // ---- [id] GET (orders:read) ----
  describe('GET /orders/[id]', () => {
    it('401 without a session', async () => {
      const res = await orderGET(await apiRequest('GET', `http://localhost/api/admin/orders/${orderId}`) as any, ctx(orderId))
      expect(res.status).toBe(401)
    })
    it('403 for an admin lacking orders:read', async () => {
      const res = await orderGET(await apiRequest('GET', `http://localhost/api/admin/orders/${orderId}`, { sid: narrowSid }) as any, ctx(orderId))
      expect(res.status).toBe(403)
    })
    it('404 for an unknown order id', async () => {
      const unknown = '00000000-0000-4000-d000-0000deadbeef'
      const res = await orderGET(await apiRequest('GET', `http://localhost/api/admin/orders/${unknown}`, { sid: fullSid }) as any, ctx(unknown))
      expect(res.status).toBe(404)
    })
    it('200 returns the order with its items', async () => {
      const res = await orderGET(await apiRequest('GET', `http://localhost/api/admin/orders/${orderId}`, { sid: fullSid }) as any, ctx(orderId))
      expect(res.status).toBe(200)
      const body = await res.json()
      expect(body.order.id).toBe(orderId)
      expect(Array.isArray(body.items)).toBe(true)
      expect(body.items.map((i: any) => i.id)).toContain(itemId)
    })
    it('keeps the lines in the order the buyer had them, after a change to one of them too', async () => {
      const names = ['Mouse', 'Stand', 'Charger', 'Cable', 'Bag']
      const { rows } = await db.query(`INSERT INTO orders (order_number, status, payment_status, subtotal, total_amount) VALUES ($1, 'confirmed', 'paid', 50, 50) RETURNING id`, [`${orderNumber}-L`])
      const id = rows[0].id as string
      try {
        // One statement, as a checkout writes them.
        await db.query(
          `INSERT INTO order_items (order_id, product_id, product_name, quantity, unit_price, total_price)
           SELECT $1, $2, n, 1, 10, 10 FROM unnest($3::text[]) WITH ORDINALITY AS x(n, i) ORDER BY i`,
          [id, FIXTURES.product1, names]
        )
        await db.query(`UPDATE order_items SET warehouse_id = NULL, sold_unit = 'pc' WHERE order_id = $1 AND product_name = 'Mouse'`, [id])
        const { getOrder } = await import('@/lib/queries')
        expect((await getOrder(id)).order_items.map((i: any) => i.product_name)).toEqual(names)
        const res = await orderGET((await apiRequest('GET', `http://localhost/api/admin/orders/${id}`, { sid: fullSid })) as any, ctx(id))
        expect((await res.json()).items.map((i: any) => i.product_name)).toEqual(names)
      } finally {
        await db.query(`DELETE FROM orders WHERE id = $1`, [id])
      }
    })
  })

  describe('GET /orders/[id] stock an invoice holds', () => {
    it('gives each line the pieces the invoice, or the invoice a correction draft amends, still holds', async () => {
      const make = async (number: string, status: string, draftOf: string | null) =>
        (
          await db.query(
            `INSERT INTO orders (order_number, status, payment_status, subtotal, total_amount, source, draft_of_id)
             VALUES ($1, $2, 'paid', 30, 30, 'offline', $3) RETURNING id`,
            [number, status, draftOf]
          )
        ).rows[0].id as string
      const id = await make(`${orderNumber}-H`, 'processing', null)
      const draft = await make(`AMD-${orderNumber}-H`, 'draft', id)
      try {
        for (const o of [id, draft])
          await db.query(
            `INSERT INTO order_items (order_id, product_id, product_name, quantity, unit_price, total_price) VALUES ($1, $2, 'Bolt', 3, 10, 30)`,
            [o, FIXTURES.product1]
          )
        await db.query(
          `INSERT INTO inventory_transactions (product_id, transaction_type, quantity_change, quantity_after, reference_type, reference_id)
           VALUES ($1, 'sale', -3, 0, 'order', $2), ($1, 'return', 1, 1, 'order', $2), ($1, 'sale', -5, 0, 'manual', $2)`,
          [FIXTURES.product1, id]
        )
        const held = async (o: string) => {
          const res = await orderGET((await apiRequest('GET', `http://localhost/api/admin/orders/${o}?names=stored`, { sid: fullSid })) as any, ctx(o))
          return (await res.json()).items.map((i: any) => Number(i.held_quantity))
        }
        expect(await held(id)).toEqual([2])
        expect(await held(draft)).toEqual([2])
        expect((await (await orderGET((await apiRequest('GET', `http://localhost/api/admin/orders/${orderId}`, { sid: fullSid })) as any, ctx(orderId))).json()).items[0].held_quantity).toBe('0')
      } finally {
        await db.query(`DELETE FROM inventory_transactions WHERE reference_id = $1`, [id])
        await db.query(`DELETE FROM orders WHERE id = ANY($1::uuid[])`, [[draft, id]])
      }
    })
  })

  // ---- revenue-trend (GET, orders:read) ----
  describe('GET /orders/revenue-trend', () => {
    const url = 'http://localhost/api/admin/orders/revenue-trend?period=12m'
    it('401 without a session', async () => {
      const res = await trendGET(await apiRequest('GET', url) as any)
      expect(res.status).toBe(401)
    })
    it('403 for an admin lacking orders:read', async () => {
      const res = await trendGET(await apiRequest('GET', url, { sid: narrowSid }) as any)
      expect(res.status).toBe(403)
    })
    it('200 returns a trend series (invalid period falls back to 12m)', async () => {
      const res = await trendGET(await apiRequest('GET', 'http://localhost/api/admin/orders/revenue-trend?period=bogus', { sid: fullSid }) as any)
      expect(res.status).toBe(200)
      const body = await res.json()
      expect(body.period).toBe('12m')
      // RevenueTrend is { months, series } over a continuous month axis.
      expect(Array.isArray(body.trend.months)).toBe(true)
      expect(Array.isArray(body.trend.series)).toBe(true)
    })
  })

  // ---- overview (GET, orders:read via requireAdminScope) ----
  describe('GET /orders/overview', () => {
    const url = 'http://localhost/api/admin/orders/overview'
    it('401 without a session', async () => {
      const res = await overviewGET(await apiRequest('GET', url) as any)
      expect(res.status).toBe(401)
    })
    it('403 for an admin lacking orders:read', async () => {
      const res = await overviewGET(await apiRequest('GET', url, { sid: narrowSid }) as any)
      expect(res.status).toBe(403)
    })
    it('200 returns the overview shape against real orders', async () => {
      const res = await overviewGET(await apiRequest('GET', url, { sid: fullSid }) as any)
      expect(res.status).toBe(200)
      const body = await res.json()
      expect(body).toHaveProperty('kpis')
      expect(body).toHaveProperty('pipeline')
      expect(body).toHaveProperty('snapshot')
      expect(Array.isArray(body.pipeline)).toBe(true)
    })
  })

  // ---- [id]/mail-logs (GET, orders:read) ----
  describe('GET /orders/[id]/mail-logs', () => {
    const url = `http://localhost/api/admin/orders/${orderId}/mail-logs`
    it('401 without a session', async () => {
      const res = await mailLogsGET(await apiRequest('GET', url) as any, ctx(orderId))
      expect(res.status).toBe(401)
    })
    it('403 for an admin lacking orders:read', async () => {
      const res = await mailLogsGET(await apiRequest('GET', url, { sid: narrowSid }) as any, ctx(orderId))
      expect(res.status).toBe(403)
    })
    it('200 returns the seeded mail log for the order', async () => {
      const res = await mailLogsGET(await apiRequest('GET', url, { sid: fullSid }) as any, ctx(orderId))
      expect(res.status).toBe(200)
      const body = await res.json()
      expect(body.logs.map((l: any) => l.id)).toContain(mailLogId)
      expect(body.logs[0].template_name).toBe('order_confirmation')
    })
  })

  // ---- [id]/adjustments (GET, orders:read) ----
  describe('GET /orders/[id]/adjustments', () => {
    const url = `http://localhost/api/admin/orders/${orderId}/adjustments`
    it('401 without a session', async () => {
      const res = await adjustmentsGET(await apiRequest('GET', url) as any, ctx(orderId))
      expect(res.status).toBe(401)
    })
    it('403 for an admin lacking orders:read', async () => {
      const res = await adjustmentsGET(await apiRequest('GET', url, { sid: narrowSid }) as any, ctx(orderId))
      expect(res.status).toBe(403)
    })
    it('200 returns the seeded adjustment in history', async () => {
      const res = await adjustmentsGET(await apiRequest('GET', url, { sid: fullSid }) as any, ctx(orderId))
      expect(res.status).toBe(200)
      const body = await res.json()
      expect(Array.isArray(body.history)).toBe(true)
      expect(body.history.map((h: any) => h.id)).toContain(adjId)
    })
    it('marks a change on an order not paid yet, so the list says what the customer pays instead of a refund', async () => {
      const waived = await db.queryOne<{ id: string }>(
        `INSERT INTO order_adjustments (order_id, status, settlement_type, net_diff, old_subtotal, new_subtotal, old_total, new_total)
         VALUES ($1,'cancelled','none',-40.00,100.00,60.00,100.00,60.00) RETURNING id`,
        [orderId]
      )
      try {
        const body = await (await adjustmentsGET(await apiRequest('GET', url, { sid: fullSid }) as any, ctx(orderId))).json()
        const row = (id: string) => body.history.find((h: any) => h.id === id)
        expect(row(waived!.id)).toMatchObject({ unpaid: true, old_total: '100.00', new_total: '60.00' })
        expect(row(adjId)).toMatchObject({ unpaid: false, settlement_type: 'refund' })
      } finally {
        await db.query(`DELETE FROM order_adjustments WHERE id = $1`, [waived!.id])
      }
    })
  })

  // ---- [id]/entitlements (GET, orders:read) ----
  describe('GET /orders/[id]/entitlements', () => {
    const url = `http://localhost/api/admin/orders/${orderId}/entitlements`
    it('401 without a session', async () => {
      const res = await entitlementsGET(await apiRequest('GET', url) as any, ctx(orderId))
      expect(res.status).toBe(401)
    })
    it('403 for an admin lacking orders:read', async () => {
      const res = await entitlementsGET(await apiRequest('GET', url, { sid: narrowSid }) as any, ctx(orderId))
      expect(res.status).toBe(403)
    })
    it('200 lists the digital line entitlements', async () => {
      const res = await entitlementsGET(await apiRequest('GET', url, { sid: fullSid }) as any, ctx(orderId))
      expect(res.status).toBe(200)
      const body = await res.json()
      expect(Array.isArray(body.entitlements)).toBe(true)
      // The seeded digital order_item surfaces as an entitlement row.
      expect(body.entitlements.map((e: any) => e.order_item_id)).toContain(itemId)
    })
  })
})
