// @vitest-environment node
//
// DB-backed (jeffi_test tier): an enquiry of IndiaMART, TradeIndia or JustDial is one row however often and by whatever way
// it comes, finds the buyer's account and the product, and tells the staff once.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { API_DB_ENABLED, requireTestDb, uniqueSuffix } from '../db/harness'
import { endPool } from '../db/helpers'

const h = vi.hoisted(() => ({ mails: [] as any[] }))
vi.mock('@/lib/shared/mail-audit', () => ({ sendAuditedMail: async (m: any) => (h.mails.push(m), { messageId: 'test' }) }))

describe.skipIf(!API_DB_ENABLED)('stored enquiries (real DB)', () => {
  let db: typeof import('@/lib/shared/db')
  let store: typeof import('@/lib/enquiries/store')
  let parse: typeof import('@/lib/enquiries/parse')
  const sfx = uniqueSuffix()
  const buyer = crypto.randomUUID()
  const quieter = crypto.randomUUID()
  const grinder = crypto.randomUUID()
  const drill = crypto.randomUUID()
  const drillVariant = crypto.randomUUID()
  const connectedAt = new Date('2026-12-20T00:00:00Z')

  const lead = (id: string, over: Record<string, unknown> = {}) =>
    parse.parseIndiamart({ UNIQUE_QUERY_ID: `${sfx}-${id}`, QUERY_TYPE: 'W', QUERY_TIME: '2026-12-26 10:00:00', SENDER_NAME: 'Test Buyer', SENDER_MOBILE: '+91-9000000001', SENDER_COUNTRY_ISO: 'IN', ...over })
  const row = (id: string) => db.queryOne<any>(`SELECT * FROM channel_enquiries WHERE source = 'indiamart' AND external_id = $1`, [`${sfx}-${id}`])
  const bells = () => db.queryMany<any>(`SELECT title, message, link, scope, entity_id FROM admin_notifications WHERE type = 'channel_enquiry' ORDER BY created_at`)

  beforeAll(async () => {
    requireTestDb()
    db = await import('@/lib/shared/db')
    parse = await import('@/lib/enquiries/parse')
    store = await import('@/lib/enquiries/store')
    await db.query(`INSERT INTO users (id, email, phone, first_name, user_type) VALUES ($1, $2, '+91 90000 00001', 'Buyer', 'customer'), ($3, $4, '9000000001', 'Other', 'business')`, [
      buyer,
      `buyer-${sfx}@jeffi.test`,
      quieter,
      `other-${sfx}@jeffi.test`,
    ])
    await db.query(`INSERT INTO products (id, sku, name, slug, base_price) VALUES ($1, $2, $3, $2, 100), ($4, $5, $6, $5, 200)`, [
      grinder,
      `ENQ-G-${sfx}`,
      `Zorvex Angle Grinder ${sfx}`,
      drill,
      `ENQ-D-${sfx}`,
      `Zorvex Hammer Drill ${sfx}`,
    ])
    await db.query(`INSERT INTO product_variants (id, product_id, sku, variant_name) VALUES ($1, $2, $3, '26 mm')`, [drillVariant, drill, `ENQ-D26-${sfx}`])
  })
  beforeEach(async () => {
    h.mails.length = 0
    await db.query(`DELETE FROM channel_enquiries`)
    await db.query(`DELETE FROM admin_notifications WHERE type = 'channel_enquiry'`)
    await db.query(`DELETE FROM site_settings WHERE key LIKE 'enquiries_%'`)
    await db.query(`INSERT INTO channel_enquiry_sources (source, connected_at) VALUES ('indiamart', $1) ON CONFLICT (source) DO UPDATE SET connected_at = EXCLUDED.connected_at`, [connectedAt])
  })
  afterAll(async () => {
    await db.query(`DELETE FROM channel_enquiries`)
    await db.query(`DELETE FROM channel_enquiry_sources`)
    await db.query(`DELETE FROM admin_notifications WHERE type = 'channel_enquiry'`)
    await db.query(`DELETE FROM site_settings WHERE key LIKE 'enquiries_%'`)
    await db.query(`DELETE FROM products WHERE id = ANY($1::uuid[])`, [[grinder, drill]])
    await db.query(`DELETE FROM users WHERE id = ANY($1::uuid[])`, [[buyer, quieter]])
    await endPool()
  })

  it('is one row by push and by pull, and what the staff did to it stays', async () => {
    const first = await store.storeEnquiries('indiamart', [lead('1', { SUBJECT: 'By push' })], 'push')
    expect(first).toHaveLength(1)
    await db.query(`UPDATE channel_enquiries SET status = 'in_work', note = 'called' WHERE id = $1`, [first[0]])
    // The same one twice in one answer, too.
    expect(await store.storeEnquiries('indiamart', [lead('1'), lead('1'), lead('2')], 'pull')).toHaveLength(1)
    expect(await row('1')).toMatchObject({ via: 'push', subject: 'By push', status: 'in_work', note: 'called' })
    // Another source may use the same number.
    expect(await store.storeEnquiries('tradeindia', [{ ...lead('1') }], 'pull')).toHaveLength(1)
  })

  it('keeps the whole answer, even text Postgres refuses', async () => {
    const id = await store.storeEnquiries('indiamart', [lead('odd', { SENDER_NAME: 'Cut \ud83d', 'NEW\u0000FIELD': 'a\u0000b', QUERY_MESSAGE: 'ok \ud83d\ude00' })], 'push')
    expect(id).toHaveLength(1)
    const r = await row('odd')
    expect(r.raw).toMatchObject({ NEWFIELD: 'ab', QUERY_MESSAGE: 'ok \ud83d\ude00' })
    expect(r.buyer_name).toBe('Cut')
    expect(r.phone_key).toBe('9000000001')
  })

  it('finds the account by mail before phone, and creates none', async () => {
    const before = await db.queryCount(`SELECT count(*) FROM users`)
    const ids = await store.storeEnquiries(
      'indiamart',
      [lead('mail', { SENDER_EMAIL: `OTHER-${sfx}@jeffi.test` }), lead('phone'), lead('nobody', { SENDER_MOBILE: '+91-9111111111', SENDER_EMAIL: `new-${sfx}@jeffi.test` })],
      'pull'
    )
    await store.processEnquiries(ids)
    expect((await row('mail')).user_id).toBe(quieter)
    expect([buyer, quieter]).toContain((await row('phone')).user_id)
    expect((await row('nobody')).user_id).toBeNull()
    expect(await db.queryCount(`SELECT count(*) FROM users`)).toBe(before)
  })

  it('finds the product by SKU, by name, by the search when one stands out, else none', async () => {
    const asked = { sku: `enq-d26-${sfx}`, name: `zorvex angle grinder ${sfx}`, search: `Hammer Drills Zorvex ${sfx} 800W`, vague: 'Zorvex', both: `Zorvex ${sfx}` }
    const ids = await store.storeEnquiries('indiamart', Object.entries(asked).map(([k, v]) => lead(k, { QUERY_PRODUCT_NAME: v })), 'pull')
    await store.processEnquiries(ids)
    expect(await row('sku')).toMatchObject({ product_id: drill, variant_id: drillVariant })
    expect(await row('name')).toMatchObject({ product_id: grinder, variant_id: null })
    expect((await row('search')).product_id).toBe(drill)
    expect((await row('vague')).product_id).toBeNull()
    expect((await row('both')).product_id).toBeNull()
  })

  it('rings once and mails who may read enquiries, without the buyer', async () => {
    const ids = await store.storeEnquiries('indiamart', [lead('new', { QUERY_PRODUCT_NAME: 'Angle Grinder', SENDER_CITY: 'Noida' })], 'push')
    await store.processEnquiries(ids)
    await store.processEnquiries(ids)
    expect(await bells()).toEqual([
      { title: 'New IndiaMART enquiry: Angle Grinder', message: 'Noida', link: `/admin/enquiries/${ids[0]}/view`, scope: 'enquiries:read', entity_id: ids[0] },
    ])
    expect(h.mails).toHaveLength(1)
    expect(h.mails[0]).toMatchObject({ to: 'apitest-admin@jeffi.test', subject: 'New enquiry from IndiaMART: Angle Grinder', entityId: ids[0] })
    expect(h.mails[0].html + h.mails[0].text).not.toMatch(/Test Buyer|9000000001/)
    expect(h.mails[0].html).toContain(`/enquiries/${ids[0]}/view`)
  })

  it('sums several up, and stays quiet about those from before the connection', async () => {
    const old = lead('old', { QUERY_TIME: '2026-12-01 10:00:00' })
    const ids = await store.storeEnquiries('indiamart', [lead('a'), lead('b'), old], 'pull')
    await store.processEnquiries(ids)
    expect((await bells()).map(b => [b.title, b.link])).toEqual([['2 new enquiries from IndiaMART', '/admin/enquiries?source=indiamart&status=new']])
    expect(h.mails.map(m => m.subject)).toEqual(['2 new enquiries from IndiaMART'])
    expect(await row('old')).toMatchObject({ quiet: true, status: 'new' })
  })

  it('follows its own two switches', async () => {
    await db.query(`INSERT INTO site_settings (key, value) VALUES ('enquiries_bell', 'false')`)
    await store.processEnquiries(await store.storeEnquiries('indiamart', [lead('x')], 'push'))
    expect([await bells(), h.mails.length]).toEqual([[], 1])
    await db.query(`UPDATE site_settings SET value = 'true' WHERE key = 'enquiries_bell'`)
    await db.query(`INSERT INTO site_settings (key, value) VALUES ('enquiries_mail', 'false')`)
    await store.processEnquiries(await store.storeEnquiries('indiamart', [lead('y')], 'push'))
    expect([(await bells()).length, h.mails.length]).toEqual([1, 1])
  })

  it('rings those who can enter a new key when a site stops taking it', async () => {
    const { tellOfProblem } = await import('@/lib/enquiries/notify')
    await db.query(`DELETE FROM admin_notifications WHERE type = 'enquiry_source_problem'`)
    await tellOfProblem('tradeindia')
    const rung = await db.queryMany<any>(`DELETE FROM admin_notifications WHERE type = 'enquiry_source_problem' RETURNING title, link, severity, scope`)
    expect(rung).toEqual([{ title: 'TradeIndia no longer hands out your enquiries', link: '/admin/enquiries/sources?source=tradeindia', severity: 'warning', scope: 'enquiries:write' }])
  })

  it('finishes what a stopped process left behind, not what another one is still at', async () => {
    const [left, busy] = await store.storeEnquiries('indiamart', [lead('left'), lead('busy')], 'push')
    await db.query(`UPDATE channel_enquiries SET created_at = now() - interval '5 minutes' WHERE id = $1`, [left])
    expect(await store.processEnquiries(null)).toBe(1)
    const open = await db.queryMany<{ id: string }>(`SELECT id::text AS id FROM channel_enquiries WHERE processed_at IS NULL`)
    expect(open.map(o => o.id)).toEqual([busy])
  })
})
