// @vitest-environment node
//
// DB-backed (jeffi_test): the owner inbox's real SQL. Owner matching by KYC mobile and email, conversation reuse and
// reopening, webhook dedupe, the inbox list (views, counts, search, cursor), team replies settling sent/failed with
// delivery mocked (messaging-service never runs here), canned replies, trial extension, the owner Help chat route, and
// which owner an incident report names.
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest'
import crypto from 'crypto'
import { API_DB_ENABLED, requireTestDb } from '../../../infra/shared/store-core/integration-tests/db/harness'
import { makeOwnerSession, apiRequest, endPool } from '../../../infra/shared/store-core/integration-tests/db/helpers'

const deliver = vi.hoisted(() => ({ deliverReply: vi.fn<(...a: any[]) => any>() }))
vi.mock('@controller/lib/owner-support/deliver', () => deliver)
vi.mock('@/lib/shared/message-log', () => ({ logMessage: vi.fn() }))

let ownerSidCookie: string | undefined
vi.mock('next/headers', () => ({
  cookies: vi.fn().mockResolvedValue({ get: (n: string) => (n === 'owner_sid' && ownerSidCookie ? { value: ownerSidCookie } : undefined) }),
  headers: vi.fn().mockResolvedValue(new Headers()),
}))

describe.skipIf(!API_DB_ENABLED)('owner support (real DB)', () => {
  let cp: any
  let db: typeof import('@/lib/shared/db')
  let store: typeof import('@controller/lib/owner-support/store')
  let inbound: typeof import('@controller/lib/owner-support/inbound')
  let service: typeof import('@controller/lib/owner-support/service')
  let actions: typeof import('@controller/lib/owner-support/actions')
  let route: typeof import('@controller/app/api/(ecom)/ecom/support/route')
  let sid = ''
  let ownerId = ''
  const tag = crypto.randomBytes(3).toString('hex')
  const tenantId = crypto.randomUUID()
  const slug = `apitest-sup-${tag}`
  const email = `apitest-sup-${tag}@jeffi.test`
  const phone = `+9198${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`
  const lineId = crypto.randomUUID()
  // A real controller member: assignees and authors reference controller_users.
  const agentId = crypto.randomUUID()
  const convIds: string[] = []

  beforeAll(async () => {
    requireTestDb()
    db = await import('@/lib/shared/db')
    cp = (await import('@/lib/tenant-registry')).controlPlanePool()
    store = await import('@controller/lib/owner-support/store')
    inbound = await import('@controller/lib/owner-support/inbound')
    service = await import('@controller/lib/owner-support/service')
    actions = await import('@controller/lib/owner-support/actions')
    route = await import('@controller/app/api/(ecom)/ecom/support/route')
    ;({ sid, owner: { id: ownerId } } = await makeOwnerSession(await import('@/lib/auth/owner-session'), email, 'Support Owner'))
    await cp.query(`INSERT INTO tenants (id, slug, display_name, status, service_types) VALUES ($1, $2, 'Support Test Store', 'active', '{store}'::text[])`, [tenantId, slug])
    await cp.query(`INSERT INTO owner_tenants (owner_id, tenant_id) VALUES ($1, $2)`, [ownerId, tenantId])
    await cp.query(`INSERT INTO tenant_kyc (tenant_id, owner_id, mobile, status) VALUES ($1, $2, $3, 'approved')`, [tenantId, ownerId, phone])
    await cp.query(
      `INSERT INTO billing_lines (id, tenant_id, kind, ref, amount_paise, status, trial_ends_at) VALUES ($1, $2, 'messaging_addon', '', 50000, 'trial', now() + interval '2 days')`,
      [lineId, tenantId]
    )
    await cp.query(`INSERT INTO controller_users (id, email, role, status) VALUES ($1, $2, 'support', 'active')`, [agentId, `apitest-sup-agent-${tag}@jeffi.test`])
  })

  afterAll(async () => {
    await cp.query(`DELETE FROM owner_support_conversations WHERE owner_id = $1 OR tenant_id = $2 OR id = ANY($3::uuid[])`, [ownerId, tenantId, convIds]).catch(() => {})
    await cp.query(`DELETE FROM owner_support_canned_replies WHERE title LIKE $1`, [`apitest-${tag}%`]).catch(() => {})
    await cp.query(`DELETE FROM billing_lines WHERE tenant_id = $1`, [tenantId]).catch(() => {})
    await cp.query(`DELETE FROM tenant_kyc WHERE tenant_id = $1`, [tenantId]).catch(() => {})
    await cp.query(`DELETE FROM owner_tenants WHERE owner_id = $1`, [ownerId]).catch(() => {})
    await cp.query(`DELETE FROM tenants WHERE id = $1`, [tenantId]).catch(() => {})
    await cp.query(`DELETE FROM controller_users WHERE id = $1`, [agentId]).catch(() => {})
    await db.query(`DELETE FROM auth_sessions WHERE principal_id = $1 AND principal_type = 'owner'`, [ownerId]).catch(() => {})
    await cp.query(`DELETE FROM owners WHERE id = $1`, [ownerId]).catch(() => {})
    await endPool()
  })

  it('matches an owner by KYC mobile and by email (single store)', async () => {
    expect(await store.findOwnerByPhone(`whatsapp:${phone}`)).toMatchObject({ ownerId, tenantId })
    expect(await store.findOwnerByPhone('+91 12')).toBeNull()
    expect(await store.findOwnerByEmail(email.toUpperCase())).toMatchObject({ ownerId, tenantId })
    expect(await store.findOwnerByEmail(`nobody-${tag}@jeffi.test`)).toBeNull()
  })

  it('a WhatsApp to the ecom number lands in the owner inbox once, keyed to the owner and store', async () => {
    const input = { provider: 'aws' as const, providerSid: `wamid-${tag}`, from: `whatsapp:${phone}`, to: '+18722704479', text: 'My store is down', media: [] }
    const first = await inbound.handleOwnerWhatsApp(input)
    expect(first).not.toBeNull()
    convIds.push(first!.conversationId)
    expect(await inbound.handleOwnerWhatsApp(input)).toBeNull()
    const conv = await store.getConversation(first!.conversationId)
    expect(conv).toMatchObject({ ownerId, tenantId, tenantSlug: slug, channel: 'whatsapp', status: 'open', unread: 1, waWindowOpen: true })
    expect(conv!.lastMessage).toMatchObject({ sender: 'owner', text: 'My store is down' })
  })

  it('the Help chat continues the same open conversation and moves its channel', async () => {
    const r = await inbound.handleOwnerChat({ id: ownerId, email, name: 'Support Owner' }, tenantId, 'Any update?')
    expect(r.conversationId).toBe(convIds[0])
    expect((await store.getConversation(r.conversationId))!).toMatchObject({ channel: 'chat', unread: 2 })
  })

  it('lists by view with counts, search and a cursor', async () => {
    const all = await store.listConversations({ view: 'unassigned', me: null, q: slug })
    expect(all.conversations.map(c => c.id)).toEqual([convIds[0]])
    expect(all.counts.unassigned).toBe(1)
    const none = await store.listConversations({ view: 'resolved', me: null, q: slug })
    expect(none.conversations).toEqual([])
    const byBody = await store.listConversations({ view: 'all', me: null, q: 'store is down', tenantId })
    expect(byBody.conversations).toHaveLength(1)
    const me = agentId
    await store.updateConversation(convIds[0], { assigneeId: me })
    const mine = await store.listConversations({ view: 'mine', me, tenantId })
    expect(mine.conversations).toHaveLength(1)
    expect(mine.counts).toMatchObject({ mine: 1, unassigned: 0, open: 1 })
    const page = await store.listConversations({ view: 'all', me: null, limit: 1 })
    if (page.nextCursor) expect(store.decodeCursor(page.nextCursor)).not.toBeNull()
  })

  it('a reply that sends moves it to pending; a failed one stays and can be retried', async () => {
    deliver.deliverReply.mockResolvedValueOnce({ ok: true, error: null, provider: 'chat', providerMessageId: null })
    const ok = await service.postTeamMessage({ conversationId: convIds[0], kind: 'message', body: 'Looking into it', authorId: null, authorName: 'Asha' })
    expect(ok!.message).toMatchObject({ status: 'sent', sender: 'admin', aiDrafted: false })
    expect(ok!.conversation.status).toBe('pending')
    expect(deliver.deliverReply.mock.calls[0][0]).toMatchObject({ id: convIds[0], channel: 'chat', ownerEmail: email })

    deliver.deliverReply.mockResolvedValueOnce({ ok: false, error: 'messaging-service unreachable', provider: null, providerMessageId: null })
    const bad = await service.postTeamMessage({ conversationId: convIds[0], kind: 'message', body: 'Second', authorId: null, authorName: 'Asha', aiDrafted: true })
    expect(bad!.message).toMatchObject({ status: 'failed', error: 'messaging-service unreachable', aiDrafted: true })

    const note = await service.postTeamMessage({ conversationId: convIds[0], kind: 'note', body: 'Owner is on the Pro plan', authorId: null, authorName: 'Asha' })
    expect(note!.message.status).toBe('internal')
    expect(deliver.deliverReply).toHaveBeenCalledTimes(2)

    expect(await service.retryTeamMessage(convIds[0], note!.message.id, 'Asha')).toMatchObject({ ok: false, status: 409 })
    deliver.deliverReply.mockResolvedValueOnce({ ok: true, error: null, provider: 'chat', providerMessageId: null })
    const again = await service.retryTeamMessage(convIds[0], bad!.message.id, 'Asha')
    expect(again).toMatchObject({ ok: true, message: { status: 'sent', error: null } })
    expect(await service.postTeamMessage({ conversationId: crypto.randomUUID(), kind: 'note', body: 'x', authorId: null, authorName: 'A' })).toBeNull()
  })

  it("the owner's Help chat shows replies but never notes or failed sends", async () => {
    ownerSidCookie = undefined
    expect((await route.GET((await apiRequest('GET', `http://localhost/api/ecom/support?tenant=${slug}`)) as any)).status).toBe(401)
    ownerSidCookie = sid
    const res = await route.GET((await apiRequest('GET', `http://localhost/api/ecom/support?tenant=${slug}`)) as any)
    const body = await res.json()
    expect(body.conversationId).toBe(convIds[0])
    expect(body.messages.map((m: any) => m.body)).toEqual(['My store is down', 'Any update?', 'Looking into it', 'Second'])
    expect(body.messages.every((m: any) => m.from === 'owner' || m.from === 'team')).toBe(true)
    const posted = await route.POST((await apiRequest('POST', `http://localhost/api/ecom/support?tenant=${slug}`, { body: { text: 'Thanks' } })) as any)
    expect(posted.status).toBe(201)
    expect((await posted.json()).messages.at(-1)).toMatchObject({ from: 'owner', body: 'Thanks', channel: 'chat' })
    expect((await store.getConversation(convIds[0]))!.status).toBe('open')
  })

  it('resolving and writing again within a week reopens the same conversation', async () => {
    await store.updateConversation(convIds[0], { status: 'resolved' })
    const r = await inbound.handleOwnerChat({ id: ownerId, email, name: null }, tenantId, 'One more thing')
    expect(r.conversationId).toBe(convIds[0])
    expect((await store.getConversation(convIds[0]))!.status).toBe('open')
  })

  it('an unverified email is stored without an owner and a help+token reply continues its conversation', async () => {
    const stranger = `stranger-${tag}@x.test`
    const r = await inbound.handleOwnerEmail({ sesId: `ses-${tag}`, messageId: 'm1@x', from: stranger, fromName: 'S', subject: 'Pricing', text: 'How much?', token: null, verified: false, attachments: [] })
    convIds.push(r!.conversationId)
    const conv = await store.getConversationRow(r!.conversationId)
    expect(conv).toMatchObject({ owner_id: null, contact_email: stranger, subject: 'Pricing', last_email_message_id: 'm1@x' })
    const msgs = await store.listMessages(r!.conversationId)
    expect(msgs.map(m => m.sender)).toEqual(['system', 'owner'])
    const again = await inbound.handleOwnerEmail({ sesId: `ses2-${tag}`, messageId: 'm2@x', from: stranger, fromName: 'S', subject: 'Re: Pricing', text: 'Hello?', token: conv!.reply_token, verified: false, attachments: [] })
    expect(again!.conversationId).toBe(r!.conversationId)
    // Someone else can't continue it with the token.
    const other = await inbound.handleOwnerEmail({ sesId: `ses3-${tag}`, messageId: null, from: `other-${tag}@x.test`, fromName: null, subject: '', text: 'hi', token: conv!.reply_token, verified: false, attachments: [] })
    convIds.push(other!.conversationId)
    expect(other!.conversationId).not.toBe(r!.conversationId)
  })

  it('canned replies round-trip', async () => {
    const c = await store.createCanned(`apitest-${tag} Store down`, 'We are on it.', null)
    expect((await store.listCanned()).some(x => x.id === c.id)).toBe(true)
    expect(await store.updateCanned(c.id, { body: 'Fixed now.' })).toMatchObject({ body: 'Fixed now.', title: c.title })
    expect(await store.deleteCanned(c.id)).toBe(true)
    expect(await store.deleteCanned(c.id)).toBe(false)
  })

  it('stores search by slug and owner email', async () => {
    expect((await store.searchTenants(slug)).map(t => t.id)).toContain(tenantId)
    expect((await store.searchTenants(email))[0]).toMatchObject({ id: tenantId, ownerEmail: email })
    expect(await store.tenantExists(tenantId)).toBe(true)
    expect(await store.tenantExists('nope')).toBe(false)
  })

  it('extends a trial not on autopay, and refuses bad input', async () => {
    const before = (await cp.query(`SELECT trial_ends_at FROM billing_lines WHERE id = $1`, [lineId])).rows[0].trial_ends_at
    await cp.query(`UPDATE billing_lines SET last_notice = 'trial_ending' WHERE id = $1`, [lineId])
    const r = await actions.extendTrial(tenantId, lineId, 5)
    expect(r.ok).toBe(true)
    const after = (await cp.query(`SELECT trial_ends_at, last_notice FROM billing_lines WHERE id = $1`, [lineId])).rows[0]
    expect(new Date(after.trial_ends_at).getTime() - new Date(before).getTime()).toBeGreaterThan(4.9 * 86_400_000)
    expect(after.last_notice).toBeNull()
    expect((await actions.extendTrial(tenantId, lineId, 31)).ok).toBe(false)
    expect((await actions.extendTrial(crypto.randomUUID(), lineId, 3)).ok).toBe(false)
  })

  it('welcome and verification emails are offered only when they apply', async () => {
    const opts = await actions.emailOptions(tenantId)
    expect(opts).toEqual([
      { kind: 'welcome', available: true, reason: null },
      { kind: 'verification', available: true, reason: null },
    ])
  })

  it('an incident report names an owner only from their Help chat, a verified mail or their verified phone', async () => {
    const incidents = await import('@controller/lib/owner-support/incidents/store')
    const portal = await import('@controller/lib/owner-support/incidents/owner-store')
    const notify = await import('@controller/lib/owner-support/incidents/notify')
    const actor = { id: agentId, name: 'Test Member' }
    const other = `+9197${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`
    // Their store details list another number, which the inbox matches to them.
    await cp.query(`UPDATE tenant_kyc SET store_profile = jsonb_build_object('whatsapp', $2::text) WHERE tenant_id = $1`, [tenantId, other])
    expect(await store.findOwnerByPhone(other)).toMatchObject({ ownerId })
    const conv = async (channel: string, contactPhone: string | null) => {
      const r = await cp.query(
        `INSERT INTO owner_support_conversations (owner_id, tenant_id, channel, contact_phone, reply_token) VALUES ($1, $2, $3, $4, $5) RETURNING id`,
        [ownerId, tenantId, channel, contactPhone, crypto.randomBytes(12).toString('hex')]
      )
      convIds.push(String(r.rows[0].id))
      return String(r.rows[0].id)
    }
    const fromNumber = await conv('whatsapp', other)
    const chat = await conv('chat', null)
    const open = (title: string) => incidents.createIncident({ title: `apitest-${tag} ${title}`, area: 'checkout', detail: null, severity: 'major', ownerId: null }, actor)
    const rep = (conversationId: string, channel: 'whatsapp' | 'chat') => ({ source: 'owner' as const, conversationId, tenantId, channel, excerpt: 'Checkout fails', media: [], reportedAt: null })
    const [a, b, c] = [await open('a'), await open('b'), await open('c')]
    try {
      expect((await incidents.addReport(a.id, rep(fromNumber, 'whatsapp'), actor))?.ownerId).toBeNull()
      expect((await incidents.addReport(b.id, rep(fromNumber, 'whatsapp'), actor))?.ownerId).toBeNull()
      expect((await incidents.addReport(b.id, rep(chat, 'chat'), actor))?.ownerId).toBe(ownerId)
      // A report stored naming them anyway is checked again when they read.
      await cp.query(`UPDATE support_incident_reports SET owner_id = $1 WHERE incident_id = $2`, [ownerId, a.id])
      expect((await portal.ownerIncidents(ownerId)).map(i => i.id)).toEqual([b.id])
      expect(await portal.ownerReported(ownerId, a.id)).toBeNull()
      expect(await portal.ownerReported(ownerId, b.id)).toMatchObject({ number: b.number, tenantId })
      // The number and the owner are two people for the fix notice.
      const reports = await incidents.listReports(b.id)
      expect(reports.map(r => r.reporter).sort()).toEqual([`o:${ownerId}`, `p:${other.slice(1)}`])
      expect((await notify.planNotice(b.id)).map(t => t.reports)).toEqual([1, 1])
      // Once they verify that number, a report from it is theirs.
      await cp.query(`UPDATE owners SET phone = $2, phone_verified_at = now() WHERE id = $1`, [ownerId, other])
      expect((await incidents.addReport(c.id, rep(fromNumber, 'whatsapp'), actor))?.ownerId).toBe(ownerId)
    } finally {
      const ids = [a.id, b.id, c.id]
      await cp.query(`DELETE FROM support_incident_reports WHERE incident_id = ANY($1::uuid[])`, [ids])
      await cp.query(`DELETE FROM support_incident_events WHERE incident_id = ANY($1::uuid[])`, [ids])
      await cp.query(`DELETE FROM support_incidents WHERE id = ANY($1::uuid[])`, [ids])
      await cp.query(`UPDATE owners SET phone = NULL, phone_verified_at = NULL WHERE id = $1`, [ownerId])
    }
  })

  it('a reopened incident fixed again tells every reporter again, and the timeline keeps the first notice', async () => {
    const incidents = await import('@controller/lib/owner-support/incidents/store')
    const notify = await import('@controller/lib/owner-support/incidents/notify')
    const actor = { id: agentId, name: 'Test Member' }
    const people: string[] = []
    const convs: string[] = []
    const inc = await incidents.createIncident({ title: `apitest-${tag} again`, area: 'checkout', detail: null, severity: 'major', ownerId: null }, actor)
    try {
      for (let i = 0; i < 2; i++) {
        const o = crypto.randomUUID()
        await cp.query(`INSERT INTO owners (id, email, name) VALUES ($1, $2, $3)`, [o, `apitest-sup-${tag}-a${i}@jeffi.test`, `Reporter ${i}`])
        people.push(o)
        const c = await cp.query(
          `INSERT INTO owner_support_conversations (owner_id, tenant_id, channel, reply_token) VALUES ($1, $2, 'chat', $3) RETURNING id`,
          [o, tenantId, crypto.randomBytes(12).toString('hex')]
        )
        convs.push(String(c.rows[0].id))
        await incidents.addReport(inc.id, { source: 'owner', conversationId: convs[i], tenantId, channel: 'chat', excerpt: 'Checkout fails', media: [], reportedAt: null }, actor)
      }
      deliver.deliverReply.mockReset()
      deliver.deliverReply.mockResolvedValue({ ok: true, error: null, provider: 'chat', providerMessageId: null })
      await incidents.updateIncident(inc.id, { status: 'fixed' }, actor)
      expect(await notify.sendNotice(inc.id, 'It is fixed', actor)).toEqual({ sent: 2, failed: 0, refused: 0 })
      expect(await incidents.getIncident(inc.id)).toMatchObject({ untold: 0 })

      // The fault comes back: nobody has heard of the next fix yet.
      await incidents.updateIncident(inc.id, { status: 'investigating' }, actor)
      expect(await incidents.getIncident(inc.id)).toMatchObject({ untold: 2, notifiedAt: null, fixedAt: null })
      expect((await incidents.listReports(inc.id)).map(r => r.notify)).toEqual([null, null])
      await incidents.updateIncident(inc.id, { status: 'fixed' }, actor)
      expect(await notify.sendNotice(inc.id, 'Fixed again', actor)).toEqual({ sent: 2, failed: 0, refused: 0 })
      expect(deliver.deliverReply).toHaveBeenCalledTimes(4)
      expect((await incidents.listEvents(inc.id)).filter(e => e.kind === 'notify').map(e => e.body)).toEqual(['It is fixed', 'Fixed again'])
    } finally {
      deliver.deliverReply.mockReset()
      await cp.query(`DELETE FROM support_incident_reports WHERE incident_id = $1`, [inc.id])
      await cp.query(`DELETE FROM support_incident_events WHERE incident_id = $1`, [inc.id])
      await cp.query(`DELETE FROM support_incidents WHERE id = $1`, [inc.id])
      await cp.query(`DELETE FROM owner_support_messages WHERE conversation_id = ANY($1::uuid[])`, [convs]).catch(() => {})
      await cp.query(`DELETE FROM owner_support_conversations WHERE id = ANY($1::uuid[])`, [convs]).catch(() => {})
      await cp.query(`DELETE FROM owners WHERE id = ANY($1::uuid[])`, [people]).catch(() => {})
    }
  })

  it('somebody told of the fix is told with a conversation of theirs added later, and gets no second message', async () => {
    const incidents = await import('@controller/lib/owner-support/incidents/store')
    const notify = await import('@controller/lib/owner-support/incidents/notify')
    const actor = { id: agentId, name: 'Test Member' }
    const o = crypto.randomUUID()
    const mail = `apitest-sup-${tag}-told@jeffi.test`
    const convs: string[] = []
    const inc = await incidents.createIncident({ title: `apitest-${tag} told`, area: 'checkout', detail: null, severity: 'major', ownerId: null }, actor)
    try {
      await cp.query(`INSERT INTO owners (id, email, name) VALUES ($1, $2, 'Told Reporter')`, [o, mail])
      for (const [channel, contact] of [['chat', null], ['email', mail]]) {
        const c = await cp.query(
          `INSERT INTO owner_support_conversations (owner_id, tenant_id, channel, contact_email, reply_token) VALUES ($1, $2, $3, $4, $5) RETURNING id`,
          [o, tenantId, channel, contact, crypto.randomBytes(12).toString('hex')]
        )
        convs.push(String(c.rows[0].id))
      }
      const rep = (i: number) => ({ source: 'owner' as const, conversationId: convs[i], tenantId, channel: (i ? 'email' : 'chat') as 'email' | 'chat', excerpt: 'Checkout fails', media: [], reportedAt: null })
      deliver.deliverReply.mockReset()
      deliver.deliverReply.mockResolvedValue({ ok: true, error: null, provider: 'chat', providerMessageId: null })
      await incidents.addReport(inc.id, rep(0), actor)
      await incidents.updateIncident(inc.id, { status: 'fixed' }, actor)
      expect(await notify.sendNotice(inc.id, 'It is fixed', actor)).toEqual({ sent: 1, failed: 0, refused: 0 })

      const later = await incidents.addReport(inc.id, rep(1), actor)
      expect(later?.notify?.state).toBe('sent')
      expect(await incidents.getIncident(inc.id)).toMatchObject({ reports: 2, untold: 0 })
      expect((await notify.planNotice(inc.id)).map(t => [t.reports, t.told])).toEqual([[2, true]])
      expect(await notify.sendNotice(inc.id, 'It is fixed', actor)).toEqual({ sent: 0, failed: 0, refused: 0 })
      expect(deliver.deliverReply).toHaveBeenCalledTimes(1)
    } finally {
      deliver.deliverReply.mockReset()
      await cp.query(`DELETE FROM support_incident_reports WHERE incident_id = $1`, [inc.id])
      await cp.query(`DELETE FROM support_incident_events WHERE incident_id = $1`, [inc.id])
      await cp.query(`DELETE FROM support_incidents WHERE id = $1`, [inc.id])
      await cp.query(`DELETE FROM owner_support_messages WHERE conversation_id = ANY($1::uuid[])`, [convs]).catch(() => {})
      await cp.query(`DELETE FROM owner_support_conversations WHERE id = ANY($1::uuid[])`, [convs]).catch(() => {})
      await cp.query(`DELETE FROM owners WHERE id = $1`, [o]).catch(() => {})
    }
  })

  it('taking a report out puts the first report back to the earliest one left, or to when the incident was opened', async () => {
    const incidents = await import('@controller/lib/owner-support/incidents/store')
    const actor = { id: agentId, name: 'Test Member' }
    const convs: string[] = []
    const inc = await incidents.createIncident({ title: `apitest-${tag} first`, area: 'checkout', detail: null, severity: 'major', ownerId: null }, actor)
    const ago = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString()
    try {
      const reps = []
      for (const days of [20, 2]) {
        const c = await cp.query(
          `INSERT INTO owner_support_conversations (owner_id, tenant_id, channel, reply_token) VALUES ($1, $2, 'chat', $3) RETURNING id`,
          [ownerId, tenantId, crypto.randomBytes(12).toString('hex')]
        )
        convs.push(String(c.rows[0].id))
        reps.push(await incidents.addReport(inc.id, { source: 'owner', conversationId: convs.at(-1)!, tenantId, channel: 'chat', excerpt: 'Checkout fails', media: [], reportedAt: ago(days) }, actor))
      }
      const first = async () => Date.parse((await incidents.getIncident(inc.id))!.firstReportedAt)
      expect(await first()).toBe(Date.parse(reps[0]!.reportedAt))
      // The 20-day-old one was added by mistake.
      await incidents.removeReport(inc.id, reps[0]!.id)
      expect(await first()).toBe(Date.parse(reps[1]!.reportedAt))
      await incidents.removeReport(inc.id, reps[1]!.id)
      expect(await first()).toBe(Date.parse(inc.createdAt))
    } finally {
      await cp.query(`DELETE FROM support_incident_reports WHERE incident_id = $1`, [inc.id])
      await cp.query(`DELETE FROM support_incident_events WHERE incident_id = $1`, [inc.id])
      await cp.query(`DELETE FROM support_incidents WHERE id = $1`, [inc.id])
      await cp.query(`DELETE FROM owner_support_conversations WHERE id = ANY($1::uuid[])`, [convs]).catch(() => {})
    }
  })

  it('two notices sent at once tell every reporter once, and a send cut off ten minutes ago is free again', async () => {
    const incidents = await import('@controller/lib/owner-support/incidents/store')
    const notify = await import('@controller/lib/owner-support/incidents/notify')
    const actor = { id: agentId, name: 'Test Member' }
    const people: string[] = []
    const convs: string[] = []
    const inc = await incidents.createIncident({ title: `apitest-${tag} twice`, area: 'checkout', detail: null, severity: 'major', ownerId: null }, actor)
    try {
      for (let i = 0; i < 4; i++) {
        const o = crypto.randomUUID()
        await cp.query(`INSERT INTO owners (id, email, name) VALUES ($1, $2, $3)`, [o, `apitest-sup-${tag}-r${i}@jeffi.test`, `Reporter ${i}`])
        people.push(o)
        const c = await cp.query(
          `INSERT INTO owner_support_conversations (owner_id, tenant_id, channel, reply_token) VALUES ($1, $2, 'chat', $3) RETURNING id`,
          [o, tenantId, crypto.randomBytes(12).toString('hex')]
        )
        convs.push(String(c.rows[0].id))
        await incidents.addReport(inc.id, { source: 'owner', conversationId: convs[i], tenantId, channel: 'chat', excerpt: 'Checkout fails', media: [], reportedAt: null }, actor)
      }
      deliver.deliverReply.mockReset()
      deliver.deliverReply.mockImplementation(async () => {
        await new Promise(r => setTimeout(r, 20))
        return { ok: true, error: null, provider: 'chat', providerMessageId: null }
      })
      const to = () => deliver.deliverReply.mock.calls.map(c => String(c[0].id)).sort()
      const both = (again: boolean) => Promise.all([notify.sendNotice(inc.id, 'It is fixed', actor, again), notify.sendNotice(inc.id, 'It is fixed', actor, again)])

      const [one, two] = await both(false)
      expect(one.sent + two.sent).toBe(4)
      expect(to()).toEqual([...convs].sort())
      expect((await incidents.listReports(inc.id)).map(r => r.notify?.state)).toEqual(['sent', 'sent', 'sent', 'sent'])

      // Everyone again, from two places at once: still once each.
      deliver.deliverReply.mockClear()
      const [a, b] = await both(true)
      expect(a.sent + b.sent).toBe(4)
      expect(to()).toEqual([...convs].sort())

      // A send that was cut off: after ten minutes it may go again, a fresh one not.
      const [r0, r1] = await incidents.listReports(inc.id)
      await cp.query(`UPDATE support_incident_reports SET notify_state = 'sending', notified_at = now() - interval '11 minutes' WHERE id = $1`, [r0.id])
      await cp.query(`UPDATE support_incident_reports SET notify_state = 'sending', notified_at = now() - interval '1 minute' WHERE id = $1`, [r1.id])
      deliver.deliverReply.mockClear()
      expect(await notify.sendNotice(inc.id, 'It is fixed', actor)).toEqual({ sent: 1, failed: 0, refused: 0 })
      expect(to()).toEqual([r0.conversationId])
    } finally {
      deliver.deliverReply.mockReset()
      await cp.query(`DELETE FROM support_incident_reports WHERE incident_id = $1`, [inc.id])
      await cp.query(`DELETE FROM support_incident_events WHERE incident_id = $1`, [inc.id])
      await cp.query(`DELETE FROM support_incidents WHERE id = $1`, [inc.id])
      await cp.query(`DELETE FROM owner_support_messages WHERE conversation_id = ANY($1::uuid[])`, [convs]).catch(() => {})
      await cp.query(`DELETE FROM owner_support_conversations WHERE id = ANY($1::uuid[])`, [convs]).catch(() => {})
      await cp.query(`DELETE FROM owners WHERE id = ANY($1::uuid[])`, [people]).catch(() => {})
    }
  })
})
