// @vitest-environment node
//
// DB-backed (jeffi_test): the mails to businesses on real tables. Made up: the mail server and the workflow engine.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import crypto from 'crypto'
import { API_DB_ENABLED, requireTestDb } from '../../../packages/store-core/integration-tests/db/harness'
import { endPool } from '../../../packages/store-core/integration-tests/db/helpers'

const h = vi.hoisted(() => ({ send: vi.fn(), event: vi.fn() }))
vi.mock('@/lib/shared/mail-audit', () => ({ sendAuditedMail: h.send }))
vi.mock('@controller/lib/outreach/workflows/engine', () => ({ emitWorkflowEvent: h.event }))

describe.skipIf(!API_DB_ENABLED)('mails to businesses (real DB)', () => {
  let cp: any
  let lib: typeof import('@controller/lib/outreach/mail/send') & typeof import('@controller/lib/outreach/mail/threads') & typeof import('@controller/lib/outreach/mail/settings') &
    typeof import('@controller/lib/outreach/mail/no-contact') & typeof import('@controller/lib/outreach/mail/returns') & typeof import('@controller/lib/outreach/mail/inbound') &
    typeof import('@controller/lib/outreach/mail/erase')
  let links: typeof import('@controller/lib/ecom-campaigns/tracking')
  let shops: typeof import('@controller/lib/outreach/shops/store')
  let eraseContact: typeof import('@controller/lib/outreach/erase').eraseContact
  const tag = crypto.randomBytes(3).toString('hex')
  const ACTOR = `apitest-${tag}`
  const ADMIN = { id: crypto.randomUUID(), label: ACTOR }
  const mail = (n: number | string) => `shop${n}@s-${tag}.example`
  const phone = `+9197${String(parseInt(tag, 16) % 1e8).padStart(8, '0')}`
  // Tuesday 5 January 2027, 10:00 in New York.
  const T0 = new Date('2027-01-05T15:00:00Z')
  const later = (o: { min?: number; h?: number; d?: number }) => new Date(T0.getTime() + ((o.min ?? 0) + (o.h ?? 0) * 60 + (o.d ?? 0) * 1440) * 60_000)
  const q = async (sql: string, params: unknown[] = []) => (await cp.query(sql, params)).rows
  const thread = async (id: string) => (await q(`SELECT * FROM outreach_mail_threads WHERE id = $1`, [id]))[0]
  const steps = (id: string) => q(`SELECT * FROM outreach_mails WHERE thread_id = $1 ORDER BY step`, [id])
  const settings = (o: Record<string, unknown> = {}) =>
    lib.saveMailSettings({ mode: 'live', fromName: 'Asha', fromAddress: `asha@m-${tag}.example`, postalAddress: '12 Test Road, Chennai', testAddresses: [mail('me')], dailyLimit: 5, gapMinutes: 10, ...o } as any, ADMIN)

  const flow = { id: crypto.randomUUID(), version: crypto.randomUUID() }
  const run = async (status = 'waiting') => {
    const id = crypto.randomUUID()
    await q(`INSERT INTO workflow_runs (id, workflow_id, version_id, subject_type, status, source_ref) VALUES ($1, $2, $3, 'none', $4, $5)`, [id, flow.id, flow.version, status, `${ACTOR}:${id}`])
    return id
  }
  const shop = async (n: number, o: { phone?: string } = {}) =>
    (await q(`INSERT INTO outreach_shops (source_ref, name, trade, country, region, language, phone, email, way, found_by) VALUES ($1, $2, 'clothes', 'US', 'US-NY', 'en', $3, $4, 'mail', $5) RETURNING id`, [
      `node/${tag}${n}`, `Shop ${n}`, o.phone ?? null, mail(n), ACTOR,
    ]))[0].id as string
  const make = async (n: number | string, o: Partial<Parameters<typeof lib.createThread>[0]> = {}) => {
    const t = await lib.createThread({
      address: mail(n), name: `Shop ${n}`, country: 'US', zone: 'America/New_York', shopId: null, foundOn: 'openstreetmap.org', seenOn: null, check: null, previewUrl: null, test: false, waitDays: 10,
      run: { id: await run(), key: 'mail:1', workflowId: flow.id },
      mails: [{ subject: 'A store', body: 'First', afterDays: 0 }, { subject: 'A store', body: 'Second', afterDays: 4 }, { subject: 'A store', body: 'Third', afterDays: 7 }], ...o,
    })
    return t!
  }
  const ready = async (n: number | string, o: Parameters<typeof make>[1] = {}) => {
    const t = await make(n, o)
    await lib.releaseThreads([t.id], ACTOR, T0)
    return t
  }
  const sentTo = () => h.send.mock.calls.map(c => [c[0].to, /First|Second|Third/.exec(c[0].text)?.[0]])
  const smtp = (o: Record<string, unknown>) => Object.assign(new Error(`${o.responseCode ?? o.code} refused`), o)
  const listed = async (v: string) => (await q(`SELECT reason FROM ecom_marketing_suppressions WHERE value = $1 UNION ALL SELECT reason FROM outreach_suppressions WHERE phone = $1`, [v])).map((r: any) => r.reason)

  beforeAll(async () => {
    requireTestDb()
    cp = (await import('@/lib/tenant-registry')).controlPlanePool()
    lib = Object.assign({}, ...(await Promise.all([
      import('@controller/lib/outreach/mail/send'), import('@controller/lib/outreach/mail/threads'), import('@controller/lib/outreach/mail/settings'), import('@controller/lib/outreach/mail/no-contact'),
      import('@controller/lib/outreach/mail/returns'), import('@controller/lib/outreach/mail/inbound'), import('@controller/lib/outreach/mail/erase'),
    ])))
    links = await import('@controller/lib/ecom-campaigns/tracking')
    shops = await import('@controller/lib/outreach/shops/store')
    ;({ eraseContact } = await import('@controller/lib/outreach/erase'))
    await q(`INSERT INTO workflows (id, slug, name) VALUES ($1, $2, 'Apitest')`, [flow.id, ACTOR])
    await q(`INSERT INTO workflow_versions (id, workflow_id, version, graph) VALUES ($1, $2, 1, '{"nodes": [], "edges": []}')`, [flow.version, flow.id])
  })
  const clear = async () => {
    await q(`DELETE FROM outreach_mail_threads WHERE address LIKE $1`, [`%@s-${tag}.example`])
    await q(`DELETE FROM outreach_mail_settings WHERE updated_by = $1`, [ADMIN.id])
    await q(`DELETE FROM outreach_shops WHERE found_by = $1`, [ACTOR])
    await q(`DELETE FROM outreach_contacts WHERE source = $1`, [ACTOR])
    await q(`DELETE FROM workflow_runs WHERE source_ref LIKE $1`, [`${ACTOR}:%`])
    await q(`DELETE FROM ecom_marketing_suppressions WHERE value LIKE $1 OR value = $2`, [`%${tag}.example`, phone])
    await q(`DELETE FROM outreach_suppressions WHERE phone = $1`, [phone])
    await q(`DELETE FROM owner_support_conversations WHERE contact_email LIKE $1`, [`%${tag}.example`])
    await q(`DELETE FROM store_previews WHERE created_by = $1`, [ACTOR])
    await q(`DELETE FROM outreach_events WHERE actor = $1`, [ACTOR])
  }
  beforeEach(async () => {
    await clear()
    vi.stubEnv('OUTREACH_SMTP_URL', 'smtps://user:pass@mail.example')
    let n = 0
    h.send.mockReset().mockImplementation(async () => ({ messageId: `<m${++n}-${tag}@mail.example>` }))
    h.event.mockReset().mockResolvedValue({ resumed: 1 })
  })
  afterAll(async () => {
    vi.unstubAllEnvs()
    await clear()
    await q(`DELETE FROM workflows WHERE id = $1`, [flow.id])
    await endPool()
  })

  it('nothing goes out before somebody switches it on, and live asks for a mailbox, a name and an address first', async () => {
    const t = await make(1)
    await expect(lib.releaseThreads([t.id], ACTOR)).rejects.toMatchObject({ code: 'off', status: 409 })
    await q(`UPDATE outreach_mail_threads SET state = 'queued' WHERE id = $1`, [t.id])
    await q(`UPDATE outreach_mails SET due_at = $2 WHERE thread_id = $1`, [t.id, T0])
    expect(await lib.sendDue(T0)).toEqual({ sent: 0, ended: 0 })

    await expect(settings({ postalAddress: '', fromName: ' ' })).rejects.toMatchObject({ code: 'not_ready', needs: ['fromName', 'postalAddress'] })
    vi.stubEnv('OUTREACH_SMTP_URL', '')
    await expect(settings()).rejects.toMatchObject({ code: 'not_ready', needs: ['mailbox'] })
    await expect(settings({ mode: 'test', testAddresses: ['nobody'] })).rejects.toMatchObject({ code: 'test_addresses' })
    expect(await settings({ mode: 'test', testAddresses: [` ${mail('me').toUpperCase()}`, mail('me')] })).toMatchObject({ mode: 'test', needs: ['mailbox'], testAddresses: [mail('me')], sentToday: 0, stopped: null })
    await lib.sendDue(T0)
    expect(h.send).not.toHaveBeenCalled()
  })

  it('a test goes to the test addresses only, at once, with a day in a minute and by the usual sender', async () => {
    vi.stubEnv('OUTREACH_SMTP_URL', '')
    await settings({ mode: 'test' })
    const real = await make(1)
    await expect(lib.releaseThreads([real.id], ACTOR)).rejects.toMatchObject({ code: 'not_live' })
    const t = await ready('me', { test: true })
    const stranger = await ready(2, { test: true })
    const night = later({ h: 12 })
    await lib.sendDue(night)
    expect(sentTo()).toEqual([[mail('me'), 'First']])
    expect(h.send.mock.calls[0][0]).toMatchObject({ headers: { 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' }, replyHint: false, kind: 'outreach_mail', entityId: t.id })
    expect(h.send.mock.calls[0][0]).not.toHaveProperty('mailbox')
    expect(h.send.mock.calls[0][0].from).toBeUndefined()
    const at = (min: number) => new Date(night.getTime() + min * 60_000)
    await lib.sendDue(at(3))
    expect(h.send).toHaveBeenCalledTimes(1)
    await lib.sendDue(at(4))
    await lib.sendDue(at(11))
    expect(sentTo()).toEqual([[mail('me'), 'First'], [mail('me'), 'Second'], [mail('me'), 'Third']])
    await lib.sendDue(at(21))
    expect(await thread(t.id)).toMatchObject({ state: 'no_answer', reason: null })
    expect((await thread(stranger.id)).state).toBe('queued')
    expect((await lib.mailSettingsView()).sentToday).toBe(0)
  })

  it('live: one after another with a pause, in the working hours there, up to the daily limit, follow-ups first', async () => {
    await settings({ dailyLimit: 2 })
    const a = await ready(1)
    await ready(2)
    await ready(3)
    const west = await ready(4, { zone: 'America/Los_Angeles' })
    // 7:00 in New York.
    expect(await lib.sendDue(later({ h: -3 }))).toMatchObject({ sent: 0 })
    expect(await lib.sendDue(T0)).toMatchObject({ sent: 1 })
    expect(h.send.mock.calls[0][0]).toMatchObject({ to: mail(1), mailbox: 'outreach', from: `"Asha" <asha@m-${tag}.example>`, replyTo: `hello+${a.token}@reply.jeffistores.in` })
    expect(await lib.sendDue(later({ min: 9 }))).toMatchObject({ sent: 0 })
    expect(await lib.sendDue(later({ min: 10 }))).toMatchObject({ sent: 1 })
    expect(await lib.sendDue(later({ min: 30 }))).toMatchObject({ sent: 0 })
    expect(sentTo()).toEqual([[mail(1), 'First'], [mail(2), 'First']])
    expect((await lib.mailSettings()).dailyLimit).toBe(2)

    // Next day the third one; on the fourth day a follow-up goes before the one from the west.
    await lib.sendDue(later({ d: 1 }))
    await lib.sendDue(later({ d: 6, h: 3 }))
    expect(sentTo().slice(2)).toEqual([[mail(3), 'First'], [mail(1), 'Second']])
    expect(h.send.mock.calls[3][0]).toMatchObject({ inReplyTo: `m1-${tag}@mail.example` })
    expect((await thread(west.id)).state).toBe('queued')
  })

  it('never sends one mail twice', async () => {
    await settings({ gapMinutes: 1 })
    const t = await ready(1)
    let go!: () => void
    h.send.mockImplementationOnce(() => new Promise(done => { go = () => done({ messageId: 'x@mail.example' }) }))
    const first = lib.sendDue(T0)
    await vi.waitFor(() => expect(h.send).toHaveBeenCalled())
    expect(await lib.sendDue(later({ min: 5 }))).toMatchObject({ sent: 0 })
    go()
    expect(await first).toMatchObject({ sent: 1 })
    expect(h.send).toHaveBeenCalledTimes(1)

    // The server went down while sending: it may have gone, so it counts as sent.
    const lost = await ready(2)
    await q(`UPDATE outreach_mails SET claimed_at = $2 WHERE thread_id = $1 AND step = 0`, [lost.id, T0])
    await lib.sendDue(later({ min: 16 }))
    expect(h.send).toHaveBeenCalledTimes(1)
    expect((await steps(lost.id)).map((m: any) => [m.error, !!m.sent_at, !!m.due_at])).toEqual([['unconfirmed', true, true], [null, false, true], [null, false, false]])
    expect((await thread(t.id)).state).toBe('sent')
  })

  it('one business gets one first mail; a step that runs again finds its own', async () => {
    const shopId = await shop(1)
    const key = { id: await run(), key: 'mail:1', workflowId: flow.id }
    const t = await make(1, { shopId, run: key })
    expect((await make(1, { shopId, run: key })).id).toBe(t.id)
    expect(await make(1)).toBeNull()
    expect(await make(2, { shopId })).toBeNull()
    expect(await make(1, { test: true })).toMatchObject({ test: true })
    // Given up before anything was sent: it may be written to after all.
    await lib.endThreads({ ids: [t.id] }, 'stopped', 'staff')
    expect((await make(1, { shopId })).id).not.toBe(t.id)
  })

  it('a no that came another way is heard before the next mail, and everywhere', async () => {
    await settings()
    const shopId = await shop(1, { phone })
    const t = await ready(1, { shopId })
    await q(`INSERT INTO outreach_suppressions (phone, reason, source) VALUES ($1, 'said no on a call', $2)`, [phone, ACTOR])
    expect(await lib.sendDue(T0)).toMatchObject({ sent: 0 })
    expect(h.send).not.toHaveBeenCalled()
    expect(await thread(t.id)).toMatchObject({ state: 'stopped', reason: 'other_way' })

    // Without a mail to send, the sweep does the same.
    await lib.spreadNoes(50)
    expect((await q(`SELECT status FROM outreach_shops WHERE id = $1`, [shopId]))[0].status).toBe('dropped')
    expect(await listed(mail(1))).toEqual(['manual'])
    expect(h.event).toHaveBeenCalledWith(expect.objectContaining({ kind: 'custom', subjectType: 'none', data: { name: 'mail.outreach', key: t.token }, dedupeKey: `mail.outreach:${t.token}` }))
  })

  it('a no to a campaign by phone reaches the callers', async () => {
    await q(`INSERT INTO ecom_marketing_suppressions (channel, value, reason, source) VALUES ('phone', $1, 'unsubscribed', 'link')`, [phone])
    await lib.spreadNoes(50)
    expect(await q(`SELECT source FROM outreach_suppressions WHERE phone = $1`, [phone])).toEqual([{ source: 'marketing' }])
  })

  it('the stop link: a no for good, on every way, and a test of it changes nothing', async () => {
    await settings()
    const shopId = await shop(1)
    const t = await ready(1, { shopId })
    expect(await links.unsubscribeTarget(t.token)).toMatchObject({ destination: mail(1), test: false, unsubscribed: false, everything: true })
    expect(await links.unsubscribe(t.token)).toMatchObject({ unsubscribed: true })
    expect(await links.unsubscribeTarget(t.token)).toMatchObject({ unsubscribed: true })
    expect(await listed(mail(1))).toEqual(['unsubscribed'])
    expect(await thread(t.id)).toMatchObject({ state: 'stopped', reason: 'link' })
    expect((await q(`SELECT status FROM outreach_shops WHERE id = $1`, [shopId]))[0].status).toBe('dropped')

    const test = await make('me', { test: true })
    expect(await links.unsubscribe(test.token)).toMatchObject({ test: true, unsubscribed: false })
    expect(await listed(mail('me'))).toEqual([])
    expect(await thread(test.id)).toMatchObject({ state: 'stopped', reason: 'link' })
    expect(await links.unsubscribeTarget('0'.repeat(32))).toBeNull()
  })

  it('an address the server refuses is left alone, a refused login holds everything, a short trouble is tried again', async () => {
    await settings({ gapMinutes: 1 })
    const shopId = await shop(1)
    const gone = await ready(1, { shopId })
    h.send.mockRejectedValueOnce(smtp({ code: 'EENVELOPE', command: 'RCPT TO', responseCode: 550 }))
    await lib.sendDue(T0)
    expect(await thread(gone.id)).toMatchObject({ state: 'failed', reason: 'bounced' })
    expect((await steps(gone.id))[0].error).toContain('550')
    expect(await listed(mail(1))).toEqual(['bounced'])
    expect((await q(`SELECT status FROM outreach_shops WHERE id = $1`, [shopId]))[0].status).toBe('dropped')

    const t = await ready(2)
    const busy = smtp({ code: 'EENVELOPE', command: 'RCPT TO', responseCode: 451 })
    h.send.mockRejectedValueOnce(busy)
    await lib.sendDue(later({ min: 5 }))
    expect((await steps(t.id))[0]).toMatchObject({ claimed_at: null, tries: 1 })
    await lib.sendDue(later({ min: 10 }))
    expect(h.send).toHaveBeenCalledTimes(2)
    h.send.mockRejectedValueOnce(smtp({ code: 'EAUTH', responseCode: 535 }))
    await lib.sendDue(later({ min: 35 }))
    expect((await lib.mailSettings()).stopped).toMatchObject({ reason: 'mailbox' })
    await lib.sendDue(later({ min: 40 }))
    expect(h.send).toHaveBeenCalledTimes(3)
    expect((await thread(t.id)).state).toBe('queued')

    await settings({ goOn: true })
    h.send.mockRejectedValueOnce(busy)
    await lib.sendDue(later({ min: 45 }))
    expect(await thread(t.id)).toMatchObject({ state: 'failed', reason: 'not_sent' })
  })

  it('a break in the middle may have sent it: it counts as sent', async () => {
    await settings()
    const t = await ready(1)
    h.send.mockRejectedValueOnce(smtp({ code: 'ETIMEDOUT', timeoutType: 'SOCKET_TIMEOUT' }))
    expect(await lib.sendDue(T0)).toMatchObject({ sent: 1 })
    expect((await steps(t.id))[0]).toMatchObject({ error: 'unconfirmed', message_id: null })
    expect((await thread(t.id)).state).toBe('sent')
  })

  it('two complaints, or too many that come back, hold all sending until a person lets it go on', async () => {
    await settings()
    const all = await Promise.all(Array.from({ length: 21 }, (_, i) => make(i)))
    await q(`UPDATE outreach_mail_threads SET state = 'sent' WHERE id = ANY($1::uuid[])`, [all.map(t => t.id)])
    await q(`UPDATE outreach_mails SET claimed_at = now(), sent_at = now() WHERE thread_id = ANY($1::uuid[]) AND step = 0`, [all.map(t => t.id)])
    await lib.bounced(all[0].id, '550')
    await lib.bounced(all[0].id, '550')
    expect((await lib.mailSettings()).stopped).toBeNull()
    await lib.bounced(all[1].id, '550')
    expect((await lib.mailSettings()).stopped).toMatchObject({ reason: 'bounces' })

    expect((await settings({ goOn: true })).stopped).toBeNull()
    await lib.complained(all[2].id)
    expect((await lib.mailSettings()).stopped).toBeNull()
    expect(await listed(mail(2))).toEqual(['complaint'])
    await lib.complained(all[3].id)
    expect((await lib.mailSettings()).stopped).toMatchObject({ reason: 'complaints' })
  })

  it('ends what nobody waits for any more, a preview that became a store and one that was removed', async () => {
    await settings()
    const preview = async (set = '') => {
      const token = crypto.randomBytes(16).toString('base64url')
      await q(`INSERT INTO store_previews (token, name, trade, country, language, look, catalog, created_by, expires_at) VALUES ($1, 'P', 'clothes', 'US', 'en', '{}', '{}', $2, now() + interval '1 day')`, [token, ACTOR])
      if (set) await q(`UPDATE store_previews SET ${set} WHERE token = $1`, [token])
      return `https://ecom.example/store-preview/${token}`
    }
    const over = await ready(1, { run: { id: await run('cancelled'), key: 'k', workflowId: flow.id } })
    const store = await ready(2, { previewUrl: await preview(`taken_at = now()`) })
    const removed = await ready(3, { previewUrl: await preview(`removed_at = now()`) })
    const old = await make(4)
    await q(`UPDATE outreach_mail_threads SET created_at = $2::timestamptz - interval '31 days' WHERE id = $1`, [old.id, T0])
    const url = await preview()
    const good = await ready(5, { previewUrl: url })
    expect(await lib.sendDue(T0)).toEqual({ sent: 1, ended: 4 })
    const ends = await Promise.all([over, store, removed, old, good].map(t => thread(t.id)))
    expect(ends.map(t => [t.state, t.reason])).toEqual([['stopped', 'run_ended'], ['replied', 'signed_up'], ['stopped', 'preview'], ['stopped', 'not_released'], ['sent', null]])
    expect(await listed(mail(3))).toEqual(['manual'])
    // The days of a preview begin when its shop hears of it.
    expect((await q(`SELECT expires_at > now() + interval '29 days' AS fresh FROM store_previews WHERE token = $1`, [url.split('/').pop()]))[0].fresh).toBe(true)
  })

  describe('what comes back', () => {
    const got = (o: Partial<Parameters<typeof lib.handleBusinessMail>[0]> = {}) =>
      lib.handleBusinessMail({
        sesId: `ses-${crypto.randomUUID()}`, messageId: null, from: mail(1), fromName: 'Ravi', subject: 'Re: A store', text: 'Yes, tell me more', token: null, raw: 'From: x\r\n\r\nhello', refs: [], automatic: false,
        verified: true, attachments: [], ...o,
      })
    const inbox = (email: string) =>
      q(`SELECT m.sender, m.kind, m.body FROM owner_support_messages m JOIN owner_support_conversations c ON c.id = m.conversation_id WHERE c.contact_email = $1 ORDER BY m.created_at, m.sender`, [email])
    const written = async (n: number, o: Parameters<typeof make>[1] = {}) => {
      const t = await ready(n, o)
      await lib.sendDue(T0)
      return t
    }

    it('an answer reaches Support, ends the follow-ups and wakes the workflow', async () => {
      await settings()
      const t = await written(1, { previewUrl: `https://ecom.example/store-preview/${'y'.repeat(22)}` })
      expect(await got({ token: t.token, from: `ravi@home-${tag}.example` })).toBe('answer')
      const r = await thread(t.id)
      expect(r).toMatchObject({ state: 'replied', reason: null, answer: 'Yes, tell me more' })
      expect(r.conversation_id).not.toBeNull()
      const all = await inbox(`ravi@home-${tag}.example`)
      expect(all.map((m: any) => m.body)).toEqual(expect.arrayContaining(['Yes, tell me more', expect.stringContaining('Answers our email to Shop 1. Their store preview: https://ecom.example/')]))
      expect(h.event).toHaveBeenCalledTimes(1)
      await lib.sendDue(later({ d: 6 }))
      expect(h.send).toHaveBeenCalledTimes(1)
    })

    it('a no is one on every channel, for the address they wrote from too, and Support still sees it', async () => {
      await settings()
      const shopId = await shop(1, { phone })
      const t = await written(1, { shopId })
      expect(await got({ refs: [`<m1-${tag}@mail.example>`], from: `ravi@home-${tag}.example`, text: 'Please remove us from your list.' })).toBe('no')
      expect(await thread(t.id)).toMatchObject({ state: 'stopped', reason: 'said_no' })
      expect(await listed(mail(1))).toEqual(['unsubscribed'])
      expect(await listed(`ravi@home-${tag}.example`)).toEqual(['unsubscribed'])
      expect(await listed(phone)).toEqual(['Answered an email with a no'])
      expect((await inbox(`ravi@home-${tag}.example`)).some((m: any) => /They said no/.test(m.body))).toBe(true)
    })

    it('the mail program’s own unsubscribe, a machine, a stranger and a late answer', async () => {
      await settings()
      const t = await written(1)
      expect(await got({ token: t.token, text: 'I am away until Monday', automatic: true })).toBe('automatic')
      expect((await thread(t.id)).state).toBe('sent')
      expect(await got({ from: `someone@else-${tag}.example`, text: 'Hello?' })).toBe('unknown')
      expect((await inbox(`someone@else-${tag}.example`)).length).toBe(2)

      await lib.endThreads({ ids: [t.id] }, 'no_answer', null)
      expect(await got({ text: 'Sorry, I was away. What does it cost?' })).toBe('answer')
      expect(await thread(t.id)).toMatchObject({ state: 'replied', answer: 'Sorry, I was away. What does it cost?' })
      expect(await got({ token: t.token, subject: 'unsubscribe', text: '', automatic: true })).toBe('no')
      expect(await listed(mail(1))).toEqual(['unsubscribed'])
    })

    it('a notice that it could not be delivered, by our message id or the address in it', async () => {
      await settings()
      const t = await written(1)
      const notice = (address: string, id = '') =>
        `From: mailer-daemon@mx.example\r\nContent-Type: multipart/report; report-type=delivery-status\r\n\r\nFinal-Recipient: rfc822; ${address}\r\nAction: failed\r\nStatus: 5.1.1\r\n\r\n${id && `Message-ID: <${id}>\r\n`}`
      expect(await got({ from: 'mailer-daemon@mx.example', raw: notice('other@elsewhere.example') })).toBe('unknown')
      expect(await got({ from: 'mailer-daemon@mx.example', raw: notice('moved@elsewhere.example', `m1-${tag}@mail.example`) })).toBe('bounce')
      expect(await thread(t.id)).toMatchObject({ state: 'failed', reason: 'bounced' })
      expect((await steps(t.id))[0].error).toBe('Came back (5.1.1)')
      expect(await listed(mail(1))).toEqual(['bounced'])
    })

    it('a test never touches a list', async () => {
      await settings()
      const t = await ready('me', { test: true })
      await lib.sendDue(T0)
      expect(await got({ token: t.token, from: mail('me'), text: 'No thanks' })).toBe('no')
      expect(await thread(t.id)).toMatchObject({ state: 'stopped', reason: 'said_no' })
      expect(await listed(mail('me'))).toEqual([])
      expect((await inbox(mail('me'))).some((m: any) => /\(a test\)/.test(m.body))).toBe(true)
    })
  })

  it('erasing a business leaves the map’s reference and its no', async () => {
    const shopId = await shop(1, { phone })
    await q(`INSERT INTO store_previews (token, name, trade, country, language, look, catalog, source, source_ref, created_by, expires_at) VALUES ($1, 'P', 'clothes', 'US', 'en', '{}', '{}', 'shop_list', $2, $3, now() + interval '1 day')`, [
      crypto.randomBytes(16).toString('base64url'), shopId, ACTOR,
    ])
    const t = await make(1, { shopId })
    await q(`INSERT INTO email_logs (email, kind, entity_type, entity_id) VALUES ($1, 'outreach_mail', 'outreach_mail', $2)`, [mail(1), t.id])
    const execution = (await q(`INSERT INTO workflow_executions (workflow_id, mode, inputs, total, created_by) VALUES ($1, 'test', $2::jsonb, 2, $3) RETURNING id`, [flow.id, JSON.stringify([{ email: mail(1).toUpperCase() }, { email: mail(2) }]), ACTOR]))[0].id
    // A run that ended before a mail was written has no thread; its start says whom it was about.
    const [refused, other] = [await run('completed'), await run('completed')]
    for (const [id, n] of [[refused, 1], [other, 2]] as const) await q(`UPDATE workflow_runs SET context = $2::jsonb WHERE id = $1`, [id, JSON.stringify({ trigger: { kind: 'manual', data: { email: mail(n) } }, vars: {}, nodes: {} })])
    await lib.saysNo({ emails: [mail(1)] }, { as: 'unsubscribed', why: 'said_no', source: 'outreach_mail', actor: ACTOR })
    expect(await lib.eraseThread(t.id, ACTOR)).toBe(true)
    expect((await q(`SELECT id FROM workflow_runs WHERE id = ANY($1::uuid[])`, [[refused, other]])).map((r: any) => r.id)).toEqual([other])
    expect(await lib.eraseThread(t.id, ACTOR)).toBe(false)
    expect((await q(`SELECT source_ref, status, name, phone, email FROM outreach_shops WHERE id = $1`, [shopId]))[0]).toEqual({ source_ref: `node/${tag}1`, status: 'dropped', name: '', phone: null, email: null })
    for (const [table, where] of [['store_previews', `source_ref = '${shopId}'`], ['email_logs', `entity_id = '${t.id}'`], ['outreach_mails', `thread_id = '${t.id}'`]]) expect(await q(`SELECT 1 FROM ${table} WHERE ${where}`)).toEqual([])
    expect((await q(`SELECT inputs FROM workflow_executions WHERE id = $1`, [execution]))[0].inputs).toEqual([{}, { email: mail(2) }])
    expect(await listed(mail(1))).toEqual(['unsubscribed'])
    await q(`DELETE FROM workflow_executions WHERE id = $1`, [execution])
  })

  it('deleting a contact also deletes its shop entry, its previews and the mails to it', async () => {
    const contact = (await q(`INSERT INTO outreach_contacts (program, phone, business_name, source, extra) VALUES ('showcase-offer', $1, 'Shop 1', $2, $3::jsonb) RETURNING id`, [phone, ACTOR, JSON.stringify({ email: mail(1) })]))[0].id
    const shopId = await shop(2, { phone })
    for (const [source, ref] of [['contact', contact], ['shop_list', shopId], ['contact', crypto.randomUUID()]])
      await q(`INSERT INTO store_previews (token, name, trade, country, language, look, catalog, source, source_ref, created_by, expires_at) VALUES ($1, 'P', 'clothes', 'US', 'en', '{}', '{}', $2, $3, $4, now() + interval '1 day')`, [
        crypto.randomBytes(16).toString('base64url'), source, ref, ACTOR,
      ])
    const t = await make(1)
    expect(await eraseContact(contact, ACTOR)).toMatchObject({ siteDeleted: false })
    expect(await thread(t.id)).toBeUndefined()
    expect(await q(`SELECT 1 FROM store_previews WHERE created_by = $1`, [ACTOR])).toHaveLength(1)
    expect((await q(`SELECT status, name, phone, email FROM outreach_shops WHERE id = $1`, [shopId]))[0]).toEqual({ status: 'dropped', name: '', phone: null, email: null })
  })

  it('old words go, that we wrote stays', async () => {
    const t = await make(1, { seenOn: 'Their page lists it' })
    await lib.endThreads({ ids: [t.id] }, 'no_answer', null)
    await q(`UPDATE outreach_mail_threads SET ended_at = now() - interval '181 days', answer = 'x' WHERE id = $1`, [t.id])
    await lib.sweepMails()
    expect((await steps(t.id)).map((m: any) => m.body)).toEqual(['', '', ''])
    expect(await thread(t.id)).toMatchObject({ answer: null, seen_on: null, address: mail(1) })
    expect(await make(1)).toBeNull()
  })

  it('a shop written to is not found as a new one, and Australia’s note is kept with it', async () => {
    const id = await shop(1)
    expect(await shops.noteSeen(id, 'x', ACTOR)).toBe(false)
    await q(`UPDATE outreach_shops SET way = 'mail_check', country = 'AU' WHERE id = $1`, [id])
    expect(await shops.noteSeen(id, 'Contact page: "write to us about anything"', ACTOR)).toBe(true)
    await make(1, { shopId: id })
    expect((await shops.listShops({ q: mail(1) })).rows[0]).toMatchObject({ mail: 'draft', seen: { note: 'Contact page: "write to us about anything"', by: ACTOR } })
  })
})
