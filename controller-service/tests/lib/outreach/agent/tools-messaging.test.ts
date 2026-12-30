import { describe, it, expect, vi, beforeEach } from 'vitest'

const h = vi.hoisted(() => ({
  query: vi.fn(), notify: vi.fn(), transition: vi.fn(), startDraft: vi.fn(), send: vi.fn(), sendText: vi.fn(), createClaimToken: vi.fn(), getShowcaseById: vi.fn(), sendQuota: vi.fn(),
}))
vi.mock('@controller/lib/outreach/db', () => ({ outreachPool: () => ({ query: h.query }) }))
vi.mock('@controller/lib/outreach/session', () => ({ knownBrief: vi.fn(), readVoiceSettings: vi.fn() }))
vi.mock('@controller/lib/outreach/whatsapp', () => ({ sendOutreachTemplate: h.send, sendOutreachText: h.sendText, windowOpen: vi.fn() }))
vi.mock('@controller/lib/outreach/build', () => ({ OutreachBuildError: class extends Error {}, startDraft: h.startDraft }))
vi.mock('@controller/lib/outreach/claim', () => ({ createClaimToken: h.createClaimToken }))
vi.mock('@controller/lib/ecom/sign-in-link', () => ({ ownerSignInPage: async (o: { next?: string }) => `https://ecom.example/signin?k=${o.next}` }))
vi.mock('@controller/lib/outreach/state', async orig => ({ ...(await orig<typeof import('@controller/lib/outreach/state')>()), transition: h.transition }))
vi.mock('@controller/lib/outreach/suppress', () => ({ isSuppressed: vi.fn() }))
vi.mock('@controller/lib/outreach/agent/guards', async orig => ({ ...(await orig<typeof import('@controller/lib/outreach/agent/guards')>()), sendQuota: h.sendQuota }))
vi.mock('@/lib/showcase/store', () => ({ getShowcaseById: h.getShowcaseById }))
vi.mock('@/lib/shared/admin-notify', () => ({ createAdminNotification: h.notify }))
vi.mock('@controller/lib/outreach/contacts', () => ({ getContact: async () => ({ business_name: 'Ravi Stores' }) }))

import { readMessages, sendLink, sendWhatsAppTemplate, sendWhatsAppText } from '@controller/lib/outreach/agent/tools/messaging'
import { HARD_LIMITS } from '@controller/lib/outreach/agent/limits'

const NOW = new Date('2026-11-27T06:00:00Z')
let status = 'preview_sent'
const ctx = (contact: Record<string, unknown> = {}, o: Record<string, unknown> = {}) =>
  ({
    channel: 'whatsapp', actor: 'outreach:agent',
    contact: { id: 'k1', business_name: 'Ravi Stores', status, language: 'en', consent_whatsapp_at: '2026-11-26T05:00:00Z', showcase_site_id: 's1', extra: {}, ...contact },
    call: null, run: { id: 'r1' }, language: 'en', now: NOW, limits: HARD_LIMITS, scriptVersion: 'x', ...o,
  }) as any

beforeEach(() => {
  vi.clearAllMocks()
  status = 'preview_sent'
  h.query.mockImplementation(async (sql: string) => (sql.startsWith('SELECT status') ? { rows: [{ status }] } : { rows: [], rowCount: 1 }))
  h.transition.mockImplementation(async (_c: unknown, to: string) => {
    status = to
    return {}
  })
  h.sendQuota.mockResolvedValue(null)
  h.send.mockResolvedValue({ ok: true, mode: 'captured', messageId: 'm1', providerMessageId: null })
  h.sendText.mockResolvedValue({ ok: true, mode: 'captured', messageId: 'm2', providerMessageId: null })
  h.startDraft.mockResolvedValue({ siteId: 's1', previewUrl: 'https://site-x/preview?t=fresh' })
  h.getShowcaseById.mockResolvedValue({ slug: 'ravi-stores', status: 'draft', trialEndsAt: '2026-12-04T00:00:00Z' })
})

describe('sendLink', () => {
  it('preview: a fresh link from startDraft in the preview_ready template, data without the URL', async () => {
    const r = await sendLink.run(ctx({ status: 'building' }), { kind: 'preview' })
    expect(h.sendQuota).toHaveBeenCalledWith('k1', 'template', HARD_LIMITS, NOW)
    expect(h.startDraft).toHaveBeenCalledWith('k1', { businessName: 'Ravi Stores', language: 'en' })
    expect(h.send).toHaveBeenCalledWith('k1', { template: 'preview_ready', url: 'https://site-x/preview?t=fresh', language: 'en', actor: 'outreach:agent', callId: null }, NOW)
    expect(r.data).toEqual({ sent: true, kind: 'preview', mode: 'captured' })
    expect(JSON.stringify(r)).not.toContain('t=fresh')
  })

  it('preview: already sent for this site is a no-op success, unless a resend is asked for', async () => {
    h.getShowcaseById.mockResolvedValue({ slug: 'ravi-stores', status: 'draft', createdAt: '2026-11-27T01:00:00Z' })
    h.query.mockImplementation(async (sql: string) => (sql.includes('outreach_messages') ? { rows: [{ '?column?': 1 }] } : { rows: [], rowCount: 1 }))
    const r = await sendLink.run(ctx({ status: 'preview_sent' }), { kind: 'preview' })
    expect(r).toMatchObject({ ok: true, data: { sent: false, alreadySent: true, kind: 'preview' } })
    expect(h.send).not.toHaveBeenCalled()
    expect(h.startDraft).not.toHaveBeenCalled()
    const q = h.query.mock.calls.find(c => String(c[0]).includes('outreach_messages'))!
    expect(q[0]).toContain("template_slug = 'outreach/preview_ready'")
    expect(q[0]).toContain("<> 'failed'")
    expect(q[1]).toEqual(['k1', '2026-11-27T01:00:00Z'])
    const again = await sendLink.run(ctx({ status: 'preview_sent' }), { kind: 'preview', resend: true })
    expect(again.data).toEqual({ sent: true, kind: 'preview', mode: 'captured' })
    expect(h.send).toHaveBeenCalledTimes(1)
  })

  it('preview: for a test number only a link its own run sent counts', async () => {
    h.getShowcaseById.mockResolvedValue({ slug: 'ravi-stores', status: 'draft', createdAt: '2026-11-27T01:00:00Z' })
    const at = '2026-11-27T05:00:00.000Z'
    // The run began before this call's own job was made.
    await sendLink.run(ctx({}, { unlimited: true, job: { id: 'j1', created_at: '2026-11-27T05:20:00.000Z', context: { testSince: at } } }), { kind: 'preview' })
    expect(h.query.mock.calls.find(c => String(c[0]).includes('outreach_messages'))![1]).toEqual(['k1', at])
  })

  it('refuses without a draft, and a preview once published', async () => {
    expect(await sendLink.run(ctx({ showcase_site_id: null }), { kind: 'preview' })).toMatchObject({ ok: false, error: 'no_draft' })
    expect(await sendLink.run(ctx({ status: 'published' }), { kind: 'preview' })).toMatchObject({ ok: false, error: 'already_published' })
    expect(h.send).not.toHaveBeenCalled()
  })

  it('preview: a test number published by an earlier test gets it again', async () => {
    const run = { unlimited: true, job: { id: 'j1', created_at: '2026-11-27T05:20:00.000Z', context: { testSince: '2026-11-27T05:20:00.000Z' } } }
    expect(await sendLink.run(ctx({ status: 'published' }, run), { kind: 'preview' })).toMatchObject({ ok: true, data: { sent: true, kind: 'preview' } })
  })

  it('live: needs a published site and sends the live address', async () => {
    expect(await sendLink.run(ctx(), { kind: 'live' })).toMatchObject({ ok: false, error: 'not_published' })
    const r = await sendLink.run(ctx({ status: 'published' }), { kind: 'live' })
    expect(r.ok).toBe(true)
    expect(h.send.mock.calls[0][1]).toMatchObject({ template: 'site_live' })
    expect(h.send.mock.calls[0][1].url).toContain('ravi-stores')
  })

  it('live: sent once per publish; a workflow step after a publish whose link went sends nothing, a resend does', async () => {
    h.query.mockImplementation(async (sql: string) => (sql.includes("template_slug = $2") ? { rows: [{ '?column?': 1 }] } : { rows: [], rowCount: 1 }))
    const r = await sendLink.run(ctx({ status: 'published' }), { kind: 'live' })
    expect(r).toMatchObject({ ok: true, data: { sent: false, alreadySent: true, kind: 'live' } })
    expect(h.send).not.toHaveBeenCalled()
    const q = h.query.mock.calls.find(c => String(c[0]).includes('template_slug = $2'))!
    expect(q[1]).toEqual(['k1', 'outreach/site_live', null])
    expect(String(q[0])).toContain("kind = 'published'")
    expect(await sendLink.run(ctx({ status: 'published' }), { kind: 'live', resend: true })).toMatchObject({ ok: true, data: { sent: true, kind: 'live' } })
  })

  it('live: when the publish\'s link failed, the step sends it and the held claim link follows a minute later', async () => {
    vi.useFakeTimers()
    try {
      h.createClaimToken.mockResolvedValue({ token: 'TOK', expiresAt: 'x', url: 'https://ecom.example/claim/TOK' })
      const r = await sendLink.run(ctx({ status: 'published' }), { kind: 'live' })
      expect(r).toMatchObject({ ok: true, data: { sent: true, kind: 'live' }, detail: { claimFollows: true } })
      expect(JSON.stringify(r)).not.toContain('TOK')
      await vi.advanceTimersByTimeAsync(60_000)
      expect(h.send.mock.calls.map(c => c[1].template)).toEqual(['site_live', 'claim'])
    } finally {
      vi.useRealTimers()
    }
  })

  it('live: a failed send is refused with its reason and rings the team\'s bell', async () => {
    h.send.mockResolvedValueOnce({ ok: false, reason: 'failed', error: 'Invalid request' })
    const r = await sendLink.run(ctx({ status: 'claimed' }), { kind: 'live' })
    expect(r).toMatchObject({ ok: false, error: 'failed' })
    expect(h.notify).toHaveBeenCalledTimes(1)
    expect(h.notify.mock.calls[0][0]).toMatchObject({ type: 'outreach_links_failed', title: 'Live link not sent: Ravi Stores', link: '/workflows/contacts/k1', entityId: 'k1' })
    expect(h.notify.mock.calls[0][0].message).toContain('site_live: Invalid request')
  })

  it('claim: the token URL goes only into the template, never into the reply', async () => {
    h.createClaimToken.mockResolvedValue({ token: 'TOK', expiresAt: 'x', url: 'https://ecom.example/claim/TOK' })
    const r = await sendLink.run(ctx({ status: 'published' }), { kind: 'claim' })
    expect(h.send.mock.calls[0][1]).toMatchObject({ template: 'claim', url: 'https://ecom.example/signin?k=/claim/TOK' })
    expect(JSON.stringify(r)).not.toContain('TOK')
    expect(r.data).toEqual({ sent: true, kind: 'claim', mode: 'captured' })
    expect(await sendLink.run(ctx({ status: 'claimed' }), { kind: 'claim' })).toMatchObject({ ok: false, error: 'already_claimed' })
  })

  it('live and claim: a workflow\'s contact keeps the status it came with, so the live site decides', async () => {
    h.getShowcaseById.mockResolvedValue({ slug: 'ravi-stores', status: 'live' })
    h.createClaimToken.mockResolvedValue({ token: 'TOK', expiresAt: 'x', url: 'https://ecom.example/claim/TOK' })
    for (const kind of ['live', 'claim'] as const) expect(await sendLink.run(ctx({ status: 'new' }), { kind })).toMatchObject({ ok: true, data: { sent: true, kind } })
    expect(h.send.mock.calls.map(c => c[1].template)).toEqual(['site_live', 'claim'])
  })

  it('a quota refusal sends nothing; a failed send reports the reason', async () => {
    h.sendQuota.mockResolvedValueOnce('template_limit')
    expect(await sendLink.run(ctx(), { kind: 'preview' })).toMatchObject({ ok: false, error: 'template_limit' })
    expect(h.send).not.toHaveBeenCalled()
    h.send.mockResolvedValueOnce({ ok: false, reason: 'no_consent' })
    expect(await sendLink.run(ctx(), { kind: 'preview' })).toMatchObject({ ok: false, error: 'no_consent' })
  })
})

describe('sendWhatsAppTemplate', () => {
  it('details_needed defaults the missing list from the brief and links the preview', async () => {
    const extra = { brief: { whatTheyDo: 'sarees', audience: 'women', highlights: ['silk'], contact: { phone: '1' }, hours: '9-9', address: 'x' } }
    await sendWhatsAppTemplate.run(ctx({ extra }), { template: 'details_needed' })
    expect(h.send.mock.calls[0][1]).toMatchObject({ template: 'details_needed', missing: ['style'], url: 'https://site-x/preview?t=fresh' })
    await sendWhatsAppTemplate.run(ctx({ extra }), { template: 'details_needed', missing: ['hours'] })
    expect(h.send.mock.calls[1][1].missing).toEqual(['hours'])
  })

  it('links the live site once published', async () => {
    await sendWhatsAppTemplate.run(ctx({ status: 'published' }), { template: 'details_needed' })
    h.getShowcaseById.mockResolvedValue({ slug: 'ravi-stores', status: 'live' })
    await sendWhatsAppTemplate.run(ctx({ status: 'new' }), { template: 'details_needed' })
    expect(h.startDraft).not.toHaveBeenCalled()
    for (const [, m] of h.send.mock.calls) expect(m.url).toContain('ravi-stores')
  })

  it('callback uses the next pending call task, else refuses', async () => {
    expect(await sendWhatsAppTemplate.run(ctx(), { template: 'callback' })).toMatchObject({ ok: false, error: 'no_callback' })
    h.query.mockImplementation(async (sql: string) => (sql.includes('outreach_agent_tasks') ? { rows: [{ due_at: '2026-11-28T05:00:00Z' }] } : { rows: [] }))
    await sendWhatsAppTemplate.run(ctx(), { template: 'callback' })
    expect(h.send.mock.calls[0][1].callbackAt).toEqual(new Date('2026-11-28T05:00:00Z'))
  })

  it('trial_ending needs a known trial end', async () => {
    await sendWhatsAppTemplate.run(ctx({ status: 'published' }), { template: 'trial_ending' })
    expect(h.send.mock.calls[0][1].trialEndsAt).toEqual(new Date('2026-12-04T00:00:00Z'))
    h.getShowcaseById.mockResolvedValue({ slug: 'r', trialEndsAt: null })
    expect(await sendWhatsAppTemplate.run(ctx({ status: 'published' }), { template: 'trial_ending' })).toMatchObject({ ok: false, error: 'no_trial' })
  })

  it('starts no draft named after a phone number', async () => {
    const stranger = { showcase_site_id: null, phone: '+919876543210', business_name: '+919876543210' }
    expect(await sendWhatsAppTemplate.run(ctx(stranger), { template: 'details_needed' })).toMatchObject({ ok: false, error: 'no_site' })
    expect(h.startDraft).not.toHaveBeenCalled()
  })

  it('refuses over the template quota; details_needed starts a missing draft, and is no_site when it cannot', async () => {
    h.sendQuota.mockResolvedValueOnce('template_limit')
    expect(await sendWhatsAppTemplate.run(ctx(), { template: 'details_needed' })).toMatchObject({ error: 'template_limit' })
    expect(await sendWhatsAppTemplate.run(ctx({ showcase_site_id: null }), { template: 'details_needed' })).toMatchObject({ ok: true })
    expect(h.startDraft).toHaveBeenCalledWith('k1', { businessName: 'Ravi Stores', language: 'en' })
    h.startDraft.mockRejectedValueOnce(new Error('no build'))
    expect(await sendWhatsAppTemplate.run(ctx({ showcase_site_id: null }), { template: 'details_needed' })).toMatchObject({ error: 'no_site' })
  })
})

describe('sendWhatsAppText', () => {
  it('checks the text quota and sends through sendOutreachText', async () => {
    const r = await sendWhatsAppText.run(ctx(), { text: 'Your site is ready to look at.' })
    expect(h.sendQuota).toHaveBeenCalledWith('k1', 'text', HARD_LIMITS, NOW)
    expect(h.sendText).toHaveBeenCalledWith('k1', 'Your site is ready to look at.', { actor: 'outreach:agent' }, NOW)
    expect(r).toMatchObject({ ok: true, data: { sent: true, mode: 'captured' } })
  })

  it('reports the window / consent refusal code, and the text quota', async () => {
    h.sendText.mockResolvedValueOnce({ ok: false, reason: 'window_closed' })
    expect(await sendWhatsAppText.run(ctx(), { text: 'hi' })).toMatchObject({ ok: false, error: 'window_closed' })
    h.sendQuota.mockResolvedValueOnce('text_limit')
    expect(await sendWhatsAppText.run(ctx(), { text: 'hi' })).toMatchObject({ ok: false, error: 'text_limit' })
  })

  it('never sends a message that claims to be human', async () => {
    const r = await sendWhatsAppText.run(ctx(), { text: "I'm a real person, not a bot" })
    expect(r).toMatchObject({ ok: false, error: 'denies_ai' })
    expect(h.sendText).not.toHaveBeenCalled()
  })
})

describe('readMessages', () => {
  it('returns the last messages oldest first with claim links masked', async () => {
    h.query.mockResolvedValueOnce({
      rows: [
        { direction: 'out', template_slug: 'outreach/claim', body: '[outreach/claim] → https://ecom.example/signin?k=abcdefghij_klmnopqrstu', created_at: '2026-11-27T05:59:30Z' },
        { direction: 'out', template_slug: 'outreach/claim', body: '[outreach/claim] → https://ecom.example/claim/abc.def_123', created_at: '2026-11-27T05:59:00Z' },
        { direction: 'in', template_slug: null, body: 'thanks', created_at: '2026-11-27T05:58:00Z' },
      ],
    })
    const r = await readMessages.run(ctx(), { limit: 5 })
    expect(h.query.mock.calls[0][1]).toEqual(['k1', 5])
    const m = (r.data as { messages: { direction: string; body: string; template: string | null }[] }).messages
    expect(m.map(x => x.direction)).toEqual(['in', 'out', 'out'])
    expect(m.slice(1).map(x => x.body)).toEqual(['[outreach/claim] → [claim link]', '[outreach/claim] → [claim link]'])
    expect(JSON.stringify(r)).not.toMatch(/abc\.def|signin/)
  })

  it('defaults to 10 messages', async () => {
    await readMessages.run(ctx(), {})
    expect(h.query.mock.calls[0][1]).toEqual(['k1', 10])
  })
})

describe('for a store owner', () => {
  const owner = { kind: 'owner', program: 'owners', owner_id: 'o1', tenant_id: 't1', showcase_site_id: null }

  it('the Showcase and outreach-template sends refuse: an owner gets links through sendOwnerLink', async () => {
    expect(await sendLink.run(ctx(owner), { kind: 'live' })).toMatchObject({ ok: false, error: 'not_for_this_contact' })
    expect(await sendWhatsAppTemplate.run(ctx(owner), { template: 'trial_ending' })).toMatchObject({ ok: false, error: 'not_for_this_contact' })
    expect(h.send).not.toHaveBeenCalled()
    expect(h.sendQuota).not.toHaveBeenCalled()
  })
})
