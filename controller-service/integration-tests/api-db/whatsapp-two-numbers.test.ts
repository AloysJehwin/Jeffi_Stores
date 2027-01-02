// @vitest-environment node
//
// DB-backed (jeffi_test): one person writes to both numbers of a store. What comes in on the admin's number is a Support
// chat, what comes in on the store's own linked number (Meta) a chat of the WhatsApp page, whichever was open first, and
// an answer on one never settles what the other asked.
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest'
import crypto from 'crypto'
import { API_DB_ENABLED, requireTestDb } from '../../../infra/shared/store-core/integration-tests/db/harness'
import { endPool } from '../../../infra/shared/store-core/integration-tests/db/helpers'

vi.mock('@/lib/support/translate', async orig => ({ ...(await orig<any>()), settleCustomerLang: vi.fn(async (s: any) => ({ session: s, lang: 'en' })) }))

describe.skipIf(!API_DB_ENABLED)('a store with two WhatsApp numbers (real DB)', () => {
  let db: typeof import('@/lib/shared/db')
  let inbound: typeof import('@controller/lib/support/inbound')
  let sessions: typeof import('@/lib/support/sessions')
  let context: typeof import('@/lib/replies/context')
  const ids: string[] = []
  const digits = () => `98${String(crypto.randomInt(1e8)).padStart(8, '0')}`
  const sid = (p: string) => `${p}${crypto.randomUUID()}`

  const write = async (provider: 'twilio' | 'meta', phone: string, text = 'hello') => {
    const r = await inbound.handleInboundWhatsApp({ provider, providerSid: sid(provider), from: `+91${phone}`, to: provider === 'meta' ? '+919800000001' : '+15550000001', text, media: [], audience: 'customer' })
    if (r && !ids.includes(r.session.id)) ids.push(r.session.id)
    return r!
  }

  beforeAll(async () => {
    requireTestDb()
    db = await import('@/lib/shared/db')
    inbound = await import('@controller/lib/support/inbound')
    sessions = await import('@/lib/support/sessions')
    context = await import('@/lib/replies/context')
  }, 120_000)

  afterAll(async () => {
    await db?.query(`DELETE FROM reply_contexts WHERE token LIKE 'two-%'`).catch(() => {})
    await db?.query(`DELETE FROM support_sessions WHERE id = ANY($1::uuid[])`, [ids]).catch(() => {})
    await endPool()
  })

  it.each([['meta', 'twilio'], ['twilio', 'meta']] as const)('the %s chat is open, the %s message still gets its own', async (first, second) => {
    const phone = digits()
    const a = await write(first, phone)
    const b = await write(second, phone)
    expect(b.session.id).not.toBe(a.session.id)
    const page = (r: typeof a) => r.session.wa_provider === 'meta'
    expect([page(a), page(b)]).toEqual([first === 'meta', second === 'meta'])
    // Each goes on in its own chat.
    expect((await write(first, phone)).session.id).toBe(a.session.id)
    expect((await write(second, phone)).session.id).toBe(b.session.id)
    const now = await db.queryMany<{ id: string; wa_provider: string | null }>(`SELECT id::text, wa_provider FROM support_sessions WHERE id = ANY($1::uuid[])`, [[a.session.id, b.session.id]])
    expect(now.find(x => x.id === (first === 'meta' ? a : b).session.id)?.wa_provider).toBe('meta')
    expect(now.find(x => x.id === (first === 'meta' ? b : a).session.id)?.wa_provider).not.toBe('meta')
    // What Support, mail and the website take for the person's open chat.
    expect((await sessions.openContactSession(phone))?.id).toBe((first === 'meta' ? b : a).session.id)
  })

  it('STOP on the linked number is a message to staff', async () => {
    const r = await write('meta', digits(), 'STOP')
    expect(r.session.wa_provider).toBe('meta')
  })

  it('a question is answered on the side it was asked', async () => {
    const phone = digits()
    const page = await write('meta', phone)
    const support = await write('twilio', phone)
    const ask = async (session: string | null) => {
      const row = (await db.queryOne<any>(
        `INSERT INTO reply_contexts (token, contact_phone, scenario, entity_type, entity_id, expires_at) VALUES ($1, $2, 'quotation', 'quotations', $3, now() + interval '1 day') RETURNING *`,
        [`two-${crypto.randomBytes(6).toString('hex')}`, phone, crypto.randomUUID()]
      ))!
      const provider = sid('ask')
      if (session) await db.query(`INSERT INTO support_messages (session_id, sender, message, provider_sid) VALUES ($1, 'admin', 'Your quotation', $2)`, [session, provider])
      await context.recordContextSend(row.id, { channel: 'whatsapp', providerSid: provider })
      return row
    }
    const onPage = await ask(page.session.id)
    const inSupport = await ask(support.session.id)
    const automatic = await ask(null)
    const all = [onPage, inSupport, automatic]
    const open = await context.openContextsFor({ phone })
    expect(open.map(c => c.id).sort()).toEqual(all.map(c => c.id).sort())
    expect((await context.askedOnSide(open, true)).map(c => c.id)).toEqual([onPage.id])
    expect((await context.askedOnSide(open, false)).map(c => c.id).sort()).toEqual([inSupport.id, automatic.id].sort())
  })
})
