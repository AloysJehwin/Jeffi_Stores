// @vitest-environment node
//
// DB-backed (jeffi_test): "Text on WhatsApp" finds the person, number and total of each kind of record on real SQL, and
// takes their open Support chat, never the one on the store's own linked number (the WhatsApp page).
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest'
import crypto from 'crypto'
import { API_DB_ENABLED, requireTestDb } from '../../../infra/shared/store-core/integration-tests/db/harness'
import { endPool } from '../../../infra/shared/store-core/integration-tests/db/helpers'

vi.mock('@/lib/shared/messaging', async orig => ({ ...(await orig<any>()), getWhatsAppProvider: vi.fn(async () => ({ name: 'twilio', configured: true })) }))
vi.mock('@/lib/catalog/site-controls', async orig => ({ ...(await orig<any>()), getFeatureFlags: vi.fn(async () => ({ whatsappEnabled: true })) }))
vi.mock('@/lib/support/inbox/templates', async orig => ({
  ...(await orig<any>()),
  listInboxTemplates: vi.fn(async () => ({ provider: 'twilio', templates: [{ slug: 'chat/quotation', approved: false, body: 'q' }, { slug: 'chat/start', approved: true, body: 's' }] })),
}))

describe.skipIf(!API_DB_ENABLED)('text on WhatsApp, per record (real DB)', () => {
  let db: typeof import('@/lib/shared/db')
  let lib: typeof import('@/lib/support/text/record-chat')
  const tag = crypto.randomBytes(3).toString('hex')
  const phone = `98${String(crypto.randomInt(1e8)).padStart(8, '0')}`
  const id = { user: crypto.randomUUID(), order: crypto.randomUUID(), quotation: crypto.randomUUID(), supplier: crypto.randomUUID(), po: crypto.randomUUID(), rfq: crypto.randomUUID(), page: crypto.randomUUID(), support: crypto.randomUUID() }

  beforeAll(async () => {
    requireTestDb()
    db = await import('@/lib/shared/db')
    lib = await import('@/lib/support/text/record-chat')
    await db.query(`INSERT INTO users (id, email, phone, first_name, last_name) VALUES ($1, $2, $3, 'Asha', 'Verma')`, [id.user, `text-${tag}@example.com`, phone])
    await db.query(
      `INSERT INTO orders (id, order_number, user_id, customer_name, customer_phone, customer_email, total_amount, subtotal, status, source, invoice_number)
       VALUES ($1, $2, $3, 'Asha Verma', $4, $5, 1299, 1299, 'confirmed', 'online', $6)`,
      [id.order, `TX-${tag}`, id.user, phone, `text-${tag}@example.com`, `INV-${tag}`]
    )
    await db.query(`INSERT INTO quotations (id, quote_number, consignee_name, buyer_phone, total_amount, status) VALUES ($1, $2, 'Asha Verma', $3, 250, 'sent')`, [id.quotation, `QT-${tag}`, phone])
    await db.query(`INSERT INTO suppliers (id, name, contact_name, phone) VALUES ($1, $2, 'Ravi', '9800000077')`, [id.supplier, `Ravi Traders ${tag}`])
    await db.query(`INSERT INTO purchase_orders (id, po_number, supplier_id, total_amount, status) VALUES ($1, $2, $3, 990, 'sent')`, [id.po, `PO-${tag}`, id.supplier])
    await db.query(`INSERT INTO business_rfqs (id, rfq_number, user_id) VALUES ($1, $2, $3)`, [id.rfq, `RFQ-${tag}`, id.user])
    // The same person has an open chat on each number.
    await db.query(
      `INSERT INTO support_sessions (id, channel, handler, user_id, contact_phone, wa_provider, wa_audience, last_message_at, wa_window_expires_at, ticket_number)
       VALUES ($1, 'whatsapp', 'human', $3, $4, 'meta', 'customer', now(), now() + interval '20 hours', $5), ($2, 'whatsapp', 'human', $3, $4, NULL, 'customer', now(), NULL, $6)`,
      [id.page, id.support, id.user, `+91${phone}`, `WA-${tag}`, `SU-${tag}`]
    )
  }, 120_000)

  afterAll(async () => {
    for (const [table, v] of [['support_sessions', [id.page, id.support]], ['business_rfqs', [id.rfq]], ['purchase_orders', [id.po]], ['suppliers', [id.supplier]], ['quotations', [id.quotation]], ['orders', [id.order]], ['users', [id.user]]] as const)
      await db?.query(`DELETE FROM ${table} WHERE id = ANY($1::uuid[])`, [v]).catch(() => {})
    await endPool()
  })

  it.each([
    ['order', () => id.order, 'Asha Verma', `TX-${tag}`, 1299],
    ['invoice', () => id.order, 'Asha Verma', `INV-${tag}`, 1299],
    ['quotation', () => id.quotation, 'Asha Verma', `QT-${tag}`, 250],
    ['purchase_order', () => id.po, 'Ravi', `PO-${tag}`, 990],
    ['rfq', () => id.rfq, 'Asha Verma', `RFQ-${tag}`, null],
    ['customer', () => id.user, 'Asha Verma', null, null],
    ['supplier', () => id.supplier, 'Ravi', null, null],
  ] as const)('%s', async (kind, of, name, number, total) => {
    const info = await lib.recordChatInfo(kind, of())
    expect(info).toMatchObject({ state: 'ready', kind, customer: { name }, record: { number, total } })
    const supplier = kind === 'supplier' || kind === 'purchase_order'
    expect(info.chat?.id ?? null).toBe(supplier ? null : id.support)
    if (!supplier) expect(info.chat).toMatchObject({ href: `/admin/support?s=${id.support}`, windowOpen: false })
    // The record's own template first, the general one while it waits for approval.
    expect(info.template?.slug).toBe('chat/start')
  })

  it('an unknown record is not found, and a template of another record is refused', async () => {
    await expect(lib.recordChatInfo('supplier', crypto.randomUUID())).rejects.toMatchObject({ status: 404 })
    await expect(lib.textRecord({ adminId: id.user, name: 'A', lang: 'en' } as any, 'quotation', id.quotation, { template: { slug: 'chat/invoice', variables: {} } } as any)).rejects.toMatchObject({ status: 422 })
  })
})
