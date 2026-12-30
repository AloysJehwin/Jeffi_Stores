// @vitest-environment node
//
// DB-backed API tests (jeffi_test tier) — the WhatsApp page's chat routes on real SQL: the list (filters, search,
// pin order, labels), a chat's GET/PATCH, the thread pages (reply-to quotes, before cursor), notes, the info pane
// context, the AI timer and reminders. Sends to Meta are not exercised (no sender row in the test DB).
import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import crypto from 'crypto'
import { API_DB_ENABLED, requireTestDb, FIXTURES } from '../../../infra/shared/store-core/integration-tests/db/harness'
import { makeAdminSession, apiRequest, endPool } from '../../../infra/shared/store-core/integration-tests/db/helpers'

describe.skipIf(!API_DB_ENABLED)('WhatsApp page API (real DB)', () => {
  let db: typeof import('@/lib/shared/db')
  let chats: any, chat: any, messages: any, notes: any, context: any, timer: any, reminder: any
  let fullSid = ''
  let readSid = ''

  const sfx = crypto.randomBytes(4).toString('hex')
  const phone = `+9199${parseInt(sfx, 16).toString().padStart(8, '0').slice(-8)}`
  const sessionId = crypto.randomUUID()
  const otherId = crypto.randomUUID()
  const m1 = crypto.randomUUID()
  const m2 = crypto.randomUUID()
  const m3 = crypto.randomUUID()
  const base = 'http://localhost/api/admin/whatsapp'
  const ctx = (extra: Record<string, string> = {}) => ({ params: Promise.resolve({ sessionId, ...extra }) })

  beforeAll(async () => {
    requireTestDb()
    db = await import('@/lib/shared/db')
    const auth = await import('@/lib/auth/auth-sessions')
    chats = await import('@admin/app/api/(admin)/admin/whatsapp/chats/route')
    chat = await import('@admin/app/api/(admin)/admin/whatsapp/chats/[sessionId]/route')
    messages = await import('@admin/app/api/(admin)/admin/whatsapp/chats/[sessionId]/messages/route')
    notes = await import('@admin/app/api/(admin)/admin/whatsapp/chats/[sessionId]/notes/route')
    context = await import('@admin/app/api/(admin)/admin/whatsapp/chats/[sessionId]/context/route')
    timer = await import('@admin/app/api/(admin)/admin/whatsapp/chats/[sessionId]/ai-timer/route')
    reminder = await import('@admin/app/api/(admin)/admin/whatsapp/chats/[sessionId]/reminder/route')
    ;({ sid: fullSid } = await makeAdminSession(auth, FIXTURES.adminId, ['*'], 'administrator'))
    ;({ sid: readSid } = await makeAdminSession(auth, FIXTURES.adminId, ['whatsapp:read'], 'admin'))

    // A chat on the store's own number with three messages (the last quotes the first), and a web chat that must
    // never show on the WhatsApp page.
    await db.query(
      `INSERT INTO support_sessions (id, channel, handler, contact_phone, contact_name, wa_provider, wa_audience, last_message_at, wa_window_expires_at, ticket_number)
       VALUES ($1, 'whatsapp', 'human', $2, $3, 'meta', 'customer', now(), now() + interval '20 hours', $4)`,
      [sessionId, phone, `Asha ${sfx}`, `WA-${sfx}`]
    )
    await db.query(
      `INSERT INTO support_sessions (id, channel, handler, contact_name, last_message_at, ticket_number) VALUES ($1, 'web', 'ai', $2, now(), $3)`,
      [otherId, `Web ${sfx}`, `WEB-${sfx}`]
    )
    await db.query(
      `INSERT INTO support_messages (id, session_id, sender, message, channel, status, created_at) VALUES
         ($1, $4, 'customer', 'Need 2 kg nails', 'whatsapp', 'delivered', now() - interval '3 minutes'),
         ($2, $4, 'admin', 'Which size?', 'whatsapp', 'sent', now() - interval '2 minutes'),
         ($3, $4, 'customer', '3 inch please', 'whatsapp', 'delivered', now() - interval '1 minute')`,
      [m1, m2, m3, sessionId]
    )
    await db.query(`UPDATE support_messages SET reply_to_id = $1 WHERE id = $2`, [m1, m3])
    await db.query(`INSERT INTO wa_contacts (phone, name, source) VALUES ($1, $2, 'app_sync') ON CONFLICT (phone) DO NOTHING`, [phone, `Asha Book ${sfx}`])
  })

  afterAll(async () => {
    if (db) {
      await db.query(`DELETE FROM support_sessions WHERE id = ANY($1::uuid[])`, [[sessionId, otherId]]).catch(() => {})
      await db.query(`DELETE FROM wa_contacts WHERE phone = $1`, [phone]).catch(() => {})
    }
    await endPool()
  })

  it('lists the chat (not the web one), searches it and counts it unread', async () => {
    const res = await chats.GET(await apiRequest('GET', `${base}/chats?filter=all&q=${sfx}`, { sid: fullSid }))
    expect(res.status).toBe(200)
    const body = await res.json()
    const ids = body.chats.map((c: any) => c.id)
    expect(ids).toContain(sessionId)
    expect(ids).not.toContain(otherId)
    expect(body.counts.unread).toBeGreaterThanOrEqual(1)
    const unread = await (await chats.GET(await apiRequest('GET', `${base}/chats?filter=unread`, { sid: fullSid }))).json()
    expect(unread.chats.map((c: any) => c.id)).toContain(sessionId)
  })

  it('pins and labels the chat, then finds it by label and keeps it out of archived', async () => {
    const res = await chat.PATCH(await apiRequest('PATCH', `${base}/chats/${sessionId}`, { sid: fullSid, body: { pinned: true, labels: ['vip', 'b2b'] } }), ctx())
    expect(res.status).toBe(200)
    const { chat: c } = await res.json()
    expect(c.pinnedAt).toBeTruthy()
    expect(c.labels).toEqual(['vip', 'b2b'])
    const byLabel = await (await chats.GET(await apiRequest('GET', `${base}/chats?label=vip`, { sid: fullSid }))).json()
    expect(byLabel.chats[0].id).toBe(sessionId)
    expect(byLabel.labels).toEqual(expect.arrayContaining(['vip', 'b2b']))
    const archived = await (await chats.GET(await apiRequest('GET', `${base}/chats?filter=archived`, { sid: fullSid }))).json()
    expect(archived.chats.map((x: any) => x.id)).not.toContain(sessionId)
  })

  it('a read-only member reads the chat but cannot change it', async () => {
    expect((await chat.GET(await apiRequest('GET', `${base}/chats/${sessionId}`, { sid: readSid }), ctx())).status).toBe(200)
    expect((await chat.PATCH(await apiRequest('PATCH', `${base}/chats/${sessionId}`, { sid: readSid, body: { pinned: false } }), ctx())).status).toBe(403)
  })

  it('a WhatsApp gate never opens a web chat', async () => {
    const res = await chat.GET(await apiRequest('GET', `${base}/chats/${otherId}`, { sid: fullSid }), { params: Promise.resolve({ sessionId: otherId }) })
    expect(res.status).toBe(404)
  })

  it('pages the thread with quotes, newest last, and an older page by cursor', async () => {
    const res = await messages.GET(await apiRequest('GET', `${base}/chats/${sessionId}/messages?limit=2`, { sid: fullSid }), ctx())
    expect(res.status).toBe(200)
    const page = await res.json()
    expect(page.messages.map((m: any) => m.id)).toEqual([m2, m3])
    expect(page.hasMore).toBe(true)
    expect(page.messages[1].replyTo).toMatchObject({ id: m1, sender: 'customer', text: 'Need 2 kg nails' })
    const older = await (await messages.GET(await apiRequest('GET', `${base}/chats/${sessionId}/messages?limit=2&before=${m2}`, { sid: fullSid }), ctx())).json()
    expect(older.messages.map((m: any) => m.id)).toEqual([m1])
    expect(older.hasMore).toBe(false)
  })

  it('keeps internal notes', async () => {
    const post = await notes.POST(await apiRequest('POST', `${base}/chats/${sessionId}/notes`, { sid: fullSid, body: { body: 'Wants GST invoice' } }), ctx())
    expect(post.status).toBe(200)
    const list = await (await notes.GET(await apiRequest('GET', `${base}/chats/${sessionId}/notes`, { sid: fullSid }), ctx())).json()
    expect(list.notes.map((n: any) => n.body)).toContain('Wants GST invoice')
  })

  it('builds the info pane context for a chat with no account yet', async () => {
    const res = await context.GET(await apiRequest('GET', `${base}/chats/${sessionId}/context`, { sid: fullSid }), ctx())
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.window.open).toBe(true)
    expect(Array.isArray(body.orders)).toBe(true)
  })

  it('sets and cancels the AI timer and a reminder', async () => {
    const set = await timer.PUT(await apiRequest('PUT', `${base}/chats/${sessionId}/ai-timer`, { sid: fullSid, body: { minutes: 30 } }), ctx())
    expect(set.status).toBe(200)
    expect((await set.json()).chat.aiTimer).toMatchObject({ minutes: 30 })
    const off = await timer.PUT(await apiRequest('PUT', `${base}/chats/${sessionId}/ai-timer`, { sid: fullSid, body: { minutes: null } }), ctx())
    expect((await off.json()).chat.aiTimer ?? null).toBeNull()
    const at = new Date(Date.now() + 3600_000).toISOString()
    const rem = await reminder.PUT(await apiRequest('PUT', `${base}/chats/${sessionId}/reminder`, { sid: fullSid, body: { at, note: 'Call back' } }), ctx())
    expect(rem.status).toBe(200)
    expect((await rem.json()).chat.reminder).toMatchObject({ note: 'Call back' })
  })
})
