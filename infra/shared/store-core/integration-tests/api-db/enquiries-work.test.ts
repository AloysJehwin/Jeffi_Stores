// @vitest-environment node
//
// DB-backed (jeffi_test tier): what the staff do with an enquiry. It becomes a quotation in the document service's own
// code, is quoted when that is published and won when it becomes an order; it is given to somebody, answered, filtered,
// counted, kept in mind by a task and thrown away for good.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { API_DB_ENABLED, FIXTURES, requireTestDb, uniqueSuffix } from '../db/harness'
import { endPool } from '../db/helpers'

const h = vi.hoisted(() => ({ mails: [] as any[], stock: { inventoryValidationEnabled: false } }))
vi.mock('@/lib/shared/mail-audit', () => ({ sendAuditedMail: async (m: any) => (h.mails.push(m), { messageId: 'test' }) }))
// The owner follows the plan, which this database has none of.
vi.mock('@/lib/auth/stored-scopes', () => ({ storedAdminScopes: async (role: string, scopes: string[]) => (role === 'super_admin' ? ['enquiries:read'] : scopes) }))
// The document service's queries, on the test database without a tenant in scope.
vi.mock('@jeffi/tenancy', async orig => {
  const db = () => import('@/lib/shared/db')
  return {
    ...(await orig<typeof import('@jeffi/tenancy')>()),
    query: async (...a: any[]) => ((await db()).query as any)(...a),
    queryOne: async (...a: any[]) => ((await db()).queryOne as any)(...a),
    queryMany: async (...a: any[]) => ((await db()).queryMany as any)(...a),
    withTransaction: async (fn: any) => (await db()).withTransaction(fn),
  }
})
vi.mock('../../../../../document-service/src/lib/site-controls', async orig => {
  const real = await orig<typeof import('../../../../../document-service/src/lib/site-controls')>()
  return { ...real, getFeatureFlags: async () => ({ ...(await real.getFeatureFlags()), gstEnabled: true, ...h.stock }) }
})
vi.mock('../../../../../document-service/src/lib/mail', () => ({ sendQuotationFinalizedEmail: vi.fn(async () => {}), sendInvoiceFinalizedEmail: vi.fn(async () => {}) }))
vi.mock('../../../../../document-service/src/lib/customer-links', () => ({ documentUrl: async () => 'https://store.test/doc', orderUrlById: async () => 'https://store.test/order', invoiceUrlForOrder: async () => 'https://store.test/invoice' }))
// The admin's call to the document service, answered by its own handler.
vi.mock('@/lib/documents/proxy', () => ({
  docServiceFetch: async (path: string, claims: any, init: any) => {
    if (path !== '/admin/quotations' || init?.method !== 'POST') throw new Error(`not expected: ${path}`)
    const { POST } = await import('../../../../../document-service/src/admin/quotations/list')
    return POST(await doc(init.body, claims))
  },
}))

async function doc(body: unknown, claims: Record<string, unknown> = { adminId: FIXTURES.adminId, role: 'super_admin', scopes: ['quotations:write', 'invoices:write', 'inventory:read'] }) {
  const { NextRequest } = await import('../../../../../document-service/src/next')
  const req = new NextRequest('http://documents.test/x', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
  req.claims = { service: 'platform', internal: true, tenantId: 't', ...claims } as any
  return req
}

describe.skipIf(!API_DB_ENABLED)('working on enquiries (real DB)', () => {
  let db: typeof import('@/lib/shared/db')
  let store: typeof import('@/lib/enquiries/store')
  let parse: typeof import('@/lib/enquiries/parse')
  let quote: typeof import('@/lib/enquiries/quote')
  let change: typeof import('@/lib/enquiries/change')
  let detail: typeof import('@/lib/enquiries/detail')
  let list: typeof import('@/lib/enquiries/list')
  const sfx = uniqueSuffix()
  const [buyer, product, colleagueUser, colleague] = [crypto.randomUUID(), crypto.randomUUID(), crypto.randomUUID(), crypto.randomUUID()]
  const scopes = ['enquiries:write', 'quotations:write', 'invoices:write', 'orders:read', 'customers:read', 'inventory:read', 'tasks:write']
  const boss = { adminId: FIXTURES.adminId, id: FIXTURES.adminId, role: 'super_admin', scopes }

  const lead = (id: string, over: Record<string, unknown> = {}) =>
    parse.parseIndiamart({
      UNIQUE_QUERY_ID: `${sfx}-${id}`,
      QUERY_TYPE: 'W',
      QUERY_TIME: '2026-12-26 10:00:00',
      SENDER_NAME: 'Test Buyer',
      SENDER_COMPANY: 'Buyer Tools',
      SENDER_MOBILE: '+91-9000000021',
      SENDER_EMAIL: `buyer-${sfx}@jeffi.test`,
      SENDER_CITY: 'Coimbatore',
      SENDER_STATE: 'Tamil Nadu',
      SENDER_PINCODE: '641001',
      SENDER_COUNTRY_ISO: 'IN',
      QUERY_PRODUCT_NAME: `Zorvex Grinder ${sfx}`,
      QUERY_MESSAGE: 'Please send your best price',
      ...over,
    })
  const add = async (id: string, over: Record<string, unknown> = {}) => {
    const ids = await store.storeEnquiries('indiamart', [lead(id, over)], 'push')
    await store.processEnquiries(ids)
    return ids[0]
  }
  const row = (id: string) => db.queryOne<any>(`SELECT * FROM channel_enquiries WHERE id = $1`, [id])
  const bells = (type: string) => db.queryMany<any>(`SELECT title, link, recipient_admin_id, entity_id FROM admin_notifications WHERE type = $1 ORDER BY created_at`, [type])

  const publish = async (quotationId: string) => {
    const { PATCH } = await import('../../../../../document-service/src/admin/quotations/item')
    return PATCH(await doc({ status: 'final' }), { params: Promise.resolve({ id: quotationId }) })
  }
  const convert = async (quotationId: string, body: Record<string, unknown> = {}) => {
    const { POST } = await import('../../../../../document-service/src/admin/quotations/convert-to-invoice')
    return POST(await doc({ paymentMode: 'credit', ...body }), { params: Promise.resolve({ id: quotationId }) })
  }

  beforeAll(async () => {
    requireTestDb()
    db = await import('@/lib/shared/db')
    store = await import('@/lib/enquiries/store')
    parse = await import('@/lib/enquiries/parse')
    quote = await import('@/lib/enquiries/quote')
    change = await import('@/lib/enquiries/change')
    detail = await import('@/lib/enquiries/detail')
    list = await import('@/lib/enquiries/list')
    await db.query(`INSERT INTO users (id, email, phone, first_name, last_name, user_type) VALUES ($1, $2, '9000000021', 'Test', 'Buyer', 'customer'), ($3, $4, NULL, 'Second', 'Colleague', 'admin')`, [
      buyer,
      `buyer-${sfx}@jeffi.test`,
      colleagueUser,
      `colleague-${sfx}@jeffi.test`,
    ])
    await db.query(`INSERT INTO admins (id, user_id, role, scopes, is_active) VALUES ($1, $2, 'moderator', '["enquiries:read"]'::jsonb, true)`, [colleague, colleagueUser])
    await db.query(`INSERT INTO products (id, sku, name, slug, base_price, gst_percentage, inventory_quantity, is_active) VALUES ($1, $2, $3, $2, 1180, 18, 0, true)`, [product, `ENQ-W-${sfx}`, `Zorvex Grinder ${sfx}`])
  })
  beforeEach(async () => {
    h.mails.length = 0
    h.stock.inventoryValidationEnabled = false
    await db.query(`DELETE FROM channel_enquiries`)
    await db.query(`DELETE FROM channel_enquiries_deleted`)
    await db.query(`DELETE FROM admin_notifications WHERE type IN ('channel_enquiry', 'enquiry_assigned')`)
    await db.query(`INSERT INTO channel_enquiry_sources (source, connected_at) VALUES ('indiamart', '2026-12-20T00:00:00Z') ON CONFLICT (source) DO UPDATE SET connected_at = EXCLUDED.connected_at`)
  })
  afterAll(async () => {
    await db.query(`DELETE FROM channel_enquiries`)
    await db.query(`DELETE FROM channel_enquiries_deleted`)
    await db.query(`DELETE FROM channel_enquiry_sources`)
    await db.query(`DELETE FROM admin_notifications WHERE type IN ('channel_enquiry', 'enquiry_assigned')`)
    await db.query(`DELETE FROM tasks WHERE title LIKE '%' || $1 || '%'`, [sfx])
    await db.query(`UPDATE quotations SET converted_order_id = NULL WHERE consignee_email = $1`, [`buyer-${sfx}@jeffi.test`])
    await db.query(`DELETE FROM orders WHERE customer_email = $1 OR user_id = $2`, [`buyer-${sfx}@jeffi.test`, buyer])
    await db.query(`DELETE FROM quotations WHERE consignee_email = $1`, [`buyer-${sfx}@jeffi.test`])
    await db.query(`DELETE FROM products WHERE id = $1`, [product])
    await db.query(`DELETE FROM admins WHERE id = $1`, [colleague])
    await db.query(`DELETE FROM users WHERE id = ANY($1::uuid[])`, [[buyer, colleagueUser]])
    await endPool()
  })

  it("writes the country's name on the quotation for a buyer abroad", async () => {
    const id = await add('abroad', { SENDER_CITY: 'Dubai', SENDER_STATE: 'Dubai', SENDER_PINCODE: '', SENDER_COUNTRY_ISO: 'AE' })
    const { quotationId } = (await quote.quoteEnquiry(id, boss))!
    expect(await db.queryOne(`SELECT consignee_city, consignee_addr2 FROM quotations WHERE id = $1`, [quotationId])).toEqual({ consignee_city: 'Dubai', consignee_addr2: 'Dubai, United Arab Emirates' })
  })

  it('goes from enquiry to quotation, to order, to won', async () => {
    const id = await add('way', { QUERY_MESSAGE: 'Need 25 pieces' })
    await db.query(`UPDATE channel_enquiries SET quantity = '25 Piece' WHERE id = $1`, [id])
    expect(await row(id)).toMatchObject({ status: 'new', product_id: product, user_id: buyer, quotation_id: null })

    const made = (await quote.quoteEnquiry(id, boss))!
    expect(made.created).toBe(true)
    const q = await db.queryOne<any>(`SELECT * FROM quotations WHERE id = $1`, [made.quotationId])
    expect(q).toMatchObject({
      quote_number: made.number,
      status: 'draft',
      consignee_name: 'Buyer Tools',
      consignee_city: 'Coimbatore',
      consignee_state: 'Tamil Nadu',
      consignee_pincode: '641001',
      consignee_email: `buyer-${sfx}@jeffi.test`,
      notes: 'Your enquiry on IndiaMART, 26 Dec 2026',
    })
    const items = await db.queryMany<any>(`SELECT product_id, description, quantity::float AS quantity, rate::float AS rate, gst_rate::float AS gst_rate FROM quotation_items WHERE quotation_id = $1`, [made.quotationId])
    // 1180 with 18% GST is 1000 without.
    expect(items).toEqual([{ product_id: product, description: `Zorvex Grinder ${sfx}`, quantity: 25, rate: 1000, gst_rate: 18 }])
    expect(await row(id)).toMatchObject({ status: 'in_work', quotation_id: made.quotationId })

    // A second press opens the same one.
    expect(await quote.quoteEnquiry(id, boss)).toEqual({ quotationId: made.quotationId, number: made.number, created: false })

    expect((await publish(made.quotationId)).status).toBe(200)
    expect((await row(id)).status).toBe('quoted')

    const res = await convert(made.quotationId)
    expect(res.status, JSON.stringify(await res.clone().json())).toBeLessThan(300)
    expect((await row(id)).status).toBe('won')
    const seen = (await detail.enquiryDetail(id, boss))!
    expect(seen.quotation).toEqual({ id: made.quotationId, number: made.number, status: 'final' })
    expect(seen.order).toMatchObject({ number: expect.any(String) })
    // The way it went stands in the change log.
    const log = await db.queryMany<any>(`SELECT summary, diff->'status'->>'to' AS status FROM admin_audit_log WHERE entity_type = 'channel_enquiries' AND entity_id = $1 ORDER BY created_at`, [id])
    expect(log.map(l => l.status).filter(Boolean)).toEqual(['in_work', 'quoted', 'won'])
    expect(JSON.stringify(log)).not.toContain('Buyer')
    const { getChangeLog } = await import('@/lib/admin/change-log')
    expect((await getChangeLog('enquiry', id)).items.flatMap(i => i.parts.flatMap(p => p.changes.map(c => c.field)))).toContain('status')
  })

  it('is won with a draft invoice only once that is issued', async () => {
    const id = await add('draft')
    const made = (await quote.quoteEnquiry(id, boss))!
    await publish(made.quotationId)
    // Nothing on the shelf: the invoice waits as a draft.
    h.stock.inventoryValidationEnabled = true
    expect((await convert(made.quotationId)).status).toBeLessThan(300)
    expect((await row(id)).status).toBe('quoted')
    h.stock.inventoryValidationEnabled = false
    const { POST } = await import('../../../../../document-service/src/admin/invoices/finalize')
    const order = (await db.queryOne<any>(`SELECT converted_order_id AS id FROM quotations WHERE id = $1`, [made.quotationId])).id
    const res = await POST(await doc({}), { params: Promise.resolve({ id: order }) })
    expect(res.status, JSON.stringify(await res.clone().json())).toBe(200)
    expect((await row(id)).status).toBe('won')
  })

  it('takes the words of the buyer when nothing in the shop matches, and starts again after the draft is deleted', async () => {
    const id = await add('words', { QUERY_PRODUCT_NAME: 'Diamond core bit 112 mm', SENDER_COMPANY: '', SENDER_STATE: 'Orissa', SENDER_PINCODE: '' })
    expect((await row(id)).product_id).toBeNull()
    const made = (await quote.quoteEnquiry(id, boss))!
    expect(await db.queryOne<any>(`SELECT consignee_name, consignee_state FROM quotations WHERE id = $1`, [made.quotationId])).toEqual({ consignee_name: 'Test Buyer', consignee_state: 'Odisha' })
    expect(await db.queryOne<any>(`SELECT product_id, description, rate::float AS rate FROM quotation_items WHERE quotation_id = $1`, [made.quotationId])).toEqual({ product_id: null, description: 'Diamond core bit 112 mm', rate: 0 })
    await db.query(`DELETE FROM quotations WHERE id = $1`, [made.quotationId])
    expect(await row(id)).toMatchObject({ status: 'in_work', quotation_id: null })
    expect((await quote.quoteEnquiry(id, boss))!.created).toBe(true)
    expect(await quote.quoteEnquiry(crypto.randomUUID(), boss)).toBeNull()
  })

  it('tells a colleague once when it is given to him, and never the buyer by name', async () => {
    const id = await add('assign')
    expect((await change.enquiryPeople()).map(p => p.id)).toEqual(expect.arrayContaining([colleague, FIXTURES.adminId]))
    expect(await change.changeEnquiry(id, { assignedTo: colleague }, FIXTURES.adminId)).toBe('done')
    expect(await row(id)).toMatchObject({ status: 'in_work', assigned_to: colleague })
    // The same person again, a note, and oneself: no further bell.
    await change.changeEnquiry(id, { assignedTo: colleague, note: ' called, no answer ' }, FIXTURES.adminId)
    await change.changeEnquiry(id, { assignedTo: FIXTURES.adminId }, FIXTURES.adminId)
    const rung = await bells('enquiry_assigned')
    expect(rung).toEqual([{ title: `IndiaMART enquiry assigned to you: Zorvex Grinder ${sfx}`, link: `/admin/enquiries/${id}/view`, recipient_admin_id: colleague, entity_id: id }])
    expect(JSON.stringify(rung)).not.toContain('Buyer')
    expect((await row(id)).note).toBe('called, no answer')
  })

  it('refuses what does not exist, and leaves the enquiry as it was', async () => {
    const id = await add('refuse')
    const nobody = crypto.randomUUID()
    expect(await change.changeEnquiry(id, { assignedTo: nobody }, FIXTURES.adminId)).toBe('person')
    expect(await change.changeEnquiry(id, { product: { productId: nobody, variantId: null } }, FIXTURES.adminId)).toBe('product')
    expect(await change.changeEnquiry(id, { customerId: nobody }, FIXTURES.adminId)).toBe('customer')
    expect(await change.changeEnquiry(nobody, { status: 'lost' }, FIXTURES.adminId)).toBe('missing')
    expect((await row(id)).status).toBe('new')
    expect(await change.changeEnquiry(id, { status: 'spam', product: null, customerId: null }, FIXTURES.adminId)).toBe('done')
    expect(await row(id)).toMatchObject({ status: 'spam', product_id: null, user_id: null })
  })

  it('stays away once it is deleted, also when the source brings it again', async () => {
    const id = await add('gone')
    expect(await change.deleteEnquiry(id)).toBe('indiamart')
    expect(await change.deleteEnquiry(id)).toBeNull()
    expect(await store.storeEnquiries('indiamart', [lead('gone'), lead('fresh')], 'pull')).toHaveLength(1)
    expect((await db.queryMany(`SELECT 1 FROM channel_enquiries`)).length).toBe(1)
  })

  it('shows what stands around it, as far as the viewer may see it', async () => {
    const id = await add('see')
    const other = await add('see-2', { SENDER_NAME: 'Same phone', SENDER_EMAIL: '', SENDER_MOBILE: '9000000021' })
    await add('see-3', { SENDER_EMAIL: 'other@jeffi.test', SENDER_MOBILE: '9000000099' })
    await db.query(`INSERT INTO orders (order_number, status, payment_status, subtotal, total_amount, user_id) VALUES ($1, 'delivered', 'paid', 100, 118, $2)`, [`EW-${sfx}`, buyer])
    const all = (await detail.enquiryDetail(id, boss))!
    expect(all.others.map(o => o.id)).toEqual([other])
    expect(all.product).toMatchObject({ id: product, sku: `ENQ-W-${sfx}`, active: true })
    expect(all.customer).toEqual({ id: buyer, name: 'Test Buyer', email: `buyer-${sfx}@jeffi.test`, orders: 1 })
    expect(all.orders).toMatchObject([{ order_number: `EW-${sfx}`, total: 118 }])
    const made = (await quote.quoteEnquiry(id, boss))!
    const little = (await detail.enquiryDetail(id, { role: 'moderator', scopes: ['enquiries:read'] }))!
    expect(little.customer).toEqual({ id: buyer, name: null, email: null, orders: null })
    expect(little.orders).toBeNull()
    expect(little.quotation).toEqual({ id: made.quotationId, number: null, status: null })
    // The columns of the matching stay inside.
    expect(little).not.toHaveProperty('phone_key')
    expect(await detail.enquiryDetail(crypto.randomUUID(), boss)).toBeNull()
  })

  it('lists, filters, finds and counts', async () => {
    const id = await add('list')
    const second = await add('list-2', { SENDER_NAME: 'Asha', SENDER_COMPANY: 'Asha Hardware', SENDER_MOBILE: '+91-98400 12345', SENDER_STATE: 'Kerala', QUERY_TYPE: 'B', QUERY_PRODUCT_NAME: 'Wood screws' })
    await add('list-3', { QUERY_TIME: '2026-12-01 10:00:00', SENDER_NAME: 'Old one' })
    await db.query(`UPDATE channel_enquiries SET received_at = now() - interval '2 days' WHERE id = $1`, [id])
    await db.query(`UPDATE channel_enquiries SET received_at = now() - interval '2 hours' WHERE id = $1`, [second])

    const all = await list.listEnquiries({}, 1, 25)
    expect(all.total).toBe(3)
    expect(all.rows.map(r => r.waiting)).toEqual([false, true, false])
    // The one from before the account was connected waits for nobody.
    expect(await list.enquiryCounts({})).toEqual({ fresh: 3, waiting: 1, quoted: 0, won: 0 })
    const { getDashboardInsights } = await import('@/lib/shared/dashboard-insights')
    const week = { startExpr: `now() - interval '7 days'`, prevStartExpr: `now() - interval '14 days'`, prevEndExpr: `now() - interval '7 days'` }
    expect((await getDashboardInsights(week, { revenue: 0, revenuePrev: 0 })).attention.waitingEnquiries).toBe(1)

    const found = async (q: Record<string, string>) => (await list.listEnquiries(q, 1, 25)).rows.map(r => r.id)
    expect(await found({ waiting: 'true' })).toEqual([id])
    expect(await found({ search: 'asha hard' })).toEqual([second])
    expect(await found({ search: '9840012345' })).toEqual([second])
    expect(await found({ search: `ENQ-W-${sfx}` })).toContain(id)
    expect(await found({ state: 'Kerala' })).toEqual([second])
    expect(await found({ kind: 'buy_lead' })).toEqual([second])
    expect(await found({ source: 'justdial' })).toEqual([])
    await change.changeEnquiry(second, { assignedTo: colleague }, FIXTURES.adminId)
    expect(await found({ whose: 'nobody' })).not.toContain(second)
    expect(await found({ assigned: 'Second Colleague' })).toEqual([second])
    expect(await list.enquiryCounts({ state: 'Kerala' })).toEqual({ fresh: 0, waiting: 0, quoted: 0, won: 0 })
    await change.changeEnquiry(second, { status: 'won' }, FIXTURES.adminId)
    expect((await list.enquiryCounts({})).won).toBe(1)
    // What the card "won this month" opens.
    const { istToday } = await import('@/lib/overview/period')
    const wonThisMonth = { status: 'won', changed_from: `${istToday().slice(0, 8)}01` }
    expect(await found(wonThisMonth)).toEqual([second])
    await db.query(`UPDATE channel_enquiries SET status_at = now() - interval '40 days' WHERE id = $1`, [second])
    expect((await list.enquiryCounts({})).won).toBe(0)
    expect(await found(wonThisMonth)).toEqual([])
    const { suggestEnquiries } = await import('@/lib/admin/suggest-queries')
    expect(await suggestEnquiries('98400 12345')).toEqual([{ id: second, label: 'Wood screws', sublabel: 'Asha Hardware · IndiaMART' }])
    const byBuyer = await list.listEnquiries({}, 1, 25, new URLSearchParams('sort=buyer&dir=asc'))
    expect(byBuyer.rows[0].id).toBe(second)
  })

  it('is kept in mind by a task of one’s own, moved instead of made twice', async () => {
    const { remindOfEnquiry } = await import('@/lib/enquiries/follow-up')
    const id = await add('remind')
    const at = (h: number) => new Date(Date.now() + h * 3_600_000).toISOString()
    const title = async (source: string, what: string | null) => `Follow up ${source}: ${what}`
    const first = (await remindOfEnquiry(id, boss, { remindAt: at(24), note: 'Ask for the drawing' }, title))!
    const again = (await remindOfEnquiry(id, boss, { remindAt: at(48) }, title))!
    expect(again.key).toBe(first.key)
    const tasks = await db.queryMany<any>(`SELECT t.id, t.title, t.assigned_to, t.due_at FROM tasks t JOIN task_records r ON r.task_id = t.id WHERE r.kind = 'enquiry' AND r.record_id = $1`, [id])
    expect(tasks).toMatchObject([{ title: `Follow up IndiaMART: Zorvex Grinder ${sfx}`, assigned_to: FIXTURES.adminId }])
    expect(new Date(tasks[0].due_at).toISOString()).toBe(again.remindAt)
    expect((await db.queryMany(`SELECT 1 FROM task_reminders WHERE task_id = $1 AND sent_at IS NULL`, [tasks[0].id])).length).toBe(2)
    expect((await row(id)).status).toBe('in_work')
    expect(await remindOfEnquiry(crypto.randomUUID(), boss, { remindAt: at(1) }, title)).toBeNull()
  })

  it('is answered by mail, and marked as answered only when the mail went', async () => {
    const { mailBuyer } = await import('@/lib/enquiries/reply')
    const id = await add('mail')
    expect(await mailBuyer(id, { subject: 'Your enquiry', body: 'Hello\nIt is in stock.' })).toBe('sent')
    // The staff's own mails about new enquiries went before.
    expect(h.mails.filter(m => m.to === `buyer-${sfx}@jeffi.test`)).toHaveLength(1)
    expect(await row(id)).toMatchObject({ status: 'in_work', replied_at: expect.any(Date) })
    const none = await add('mail-2', { SENDER_EMAIL: '' })
    expect(await mailBuyer(none, { subject: 'a', body: 'b' })).toBe('no_mail')
    expect(await row(none)).toMatchObject({ status: 'new', replied_at: null })
  })
})
