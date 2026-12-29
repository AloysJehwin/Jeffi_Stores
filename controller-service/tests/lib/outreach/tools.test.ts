import { describe, it, expect, vi, beforeEach } from 'vitest'

const h = vi.hoisted(() => ({
  query: vi.fn(),
  transition: vi.fn(),
  voiceAgentContext: vi.fn(),
  startDraft: vi.fn(),
  mergeBrief: vi.fn(),
  requestChange: vi.fn(),
  publish: vi.fn(),
  send: vi.fn(),
  custom: vi.fn(),
  notify: vi.fn(),
}))
vi.mock('@controller/lib/outreach/db', () => ({ outreachPool: () => ({ query: h.query }) }))
vi.mock('@controller/lib/outreach/session', () => ({ readVoiceSettings: vi.fn(), knownBrief: vi.fn(async () => ({})) }))
vi.mock('@controller/lib/outreach/agent/runtime', () => ({ voiceAgentContext: h.voiceAgentContext }))
vi.mock('@controller/lib/outreach/agent/custom-tools', () => ({ runCustomTool: h.custom }))
vi.mock('@/lib/shared/admin-notify', () => ({ createAdminNotification: h.notify }))
vi.mock('@controller/lib/outreach/suppress', () => ({ isSuppressed: async () => false }))
vi.mock('@controller/lib/outreach/claim', () => ({ createClaimToken: vi.fn() }))
vi.mock('@/lib/showcase/store', () => ({ getShowcaseById: vi.fn(async () => null) }))
vi.mock('@controller/lib/outreach/build', () => {
  class OutreachBuildError extends Error {
    constructor(readonly code: string, message: string) {
      super(message)
    }
  }
  return { startDraft: h.startDraft, mergeBrief: h.mergeBrief, requestChange: h.requestChange, publish: h.publish, publishOrQueue: async (id: string) => ({ queued: false, ...(await h.publish(id)) }), OutreachBuildError }
})
vi.mock('@controller/lib/outreach/whatsapp', () => ({ sendOutreachTemplate: h.send, sendOutreachText: vi.fn(), windowOpen: () => false }))
vi.mock('@controller/lib/outreach/state', async orig => ({ ...(await orig<typeof import('@controller/lib/outreach/state')>()), transition: h.transition }))

import { runTool, callbackTime } from '@controller/lib/outreach/tools'
import { OutreachBuildError } from '@controller/lib/outreach/build'
import { InvalidTransitionError } from '@controller/lib/outreach/state'
import { LINES, SCRIPT_VERSION, asLanguage } from '@controller/lib/outreach/prompt'
import { HARD_LIMITS } from '@controller/lib/outreach/agent/limits'
import { CLAIM_AFTER_MS } from '@controller/lib/outreach/build/publish-links'

const CALL = '11111111-1111-4111-8111-111111111111'
// 11:30 IST
const NOW = new Date('2026-11-25T06:00:00Z')
let status = 'calling'

const LEGACY = ['recordConsent', 'startPreview', 'addDetails', 'requestChange', 'publishSite', 'scheduleCallback', 'markOutcome', 'optOut', 'switchLanguage']

const setup = (contact: Record<string, unknown> = {}, call: Record<string, unknown> = {}) => {
  status = (contact.status as string) ?? 'calling'
  const c = { id: CALL, contact_id: 'k1', language: 'en', ended_at: null, transcript: [{ role: 'caller', text: 'yes please' }], ...call } as Record<string, any>
  const k = { id: 'k1', phone: '+919876543210', status, attempts: 1, consent_whatsapp_at: null, language: 'en', program: 'showcase-offer', ...contact } as Record<string, any>
  h.voiceAgentContext.mockResolvedValue({
    call: c,
    contact: k,
    run: null,
    skill: { ref: SCRIPT_VERSION, skill: { meta: { tools: { voice: LEGACY, whatsapp: [], follow_up: [] } } } },
    limits: HARD_LIMITS,
    language: asLanguage(c.language ?? k.language),
  })
}
const run = (tool: string, args: unknown = {}) => runTool(CALL, tool, args, NOW)
const events = () =>
  h.query.mock.calls.filter(c => String(c[0]).startsWith('INSERT INTO outreach_events')).map(c => ({ kind: c[1][2], data: JSON.parse(c[1][3]) }))
const sqls = () => h.query.mock.calls.map(c => String(c[0]))
const moves = () => h.transition.mock.calls.map(c => c[1])

beforeEach(() => {
  vi.clearAllMocks()
  h.query.mockImplementation(async (sql: string) => {
    if (sql.startsWith('SELECT status FROM outreach_contacts')) return { rows: [{ status }] }
    return { rows: [], rowCount: 1 }
  })
  h.transition.mockImplementation(async (_c: unknown, to: string) => {
    status = to
    return {}
  })
  setup()
})

describe('runTool guards', () => {
  it('404s an unknown tool or call, 409s an ended call, 400s bad args', async () => {
    expect((await run('nope')).status).toBe(404)
    h.voiceAgentContext.mockResolvedValueOnce(null)
    expect((await run('optOut')).status).toBe(404)
    setup({}, { ended_at: '2026-11-25T05:00:00Z' })
    expect((await run('optOut')).status).toBe(409)
    setup()
    const bad = await run('startPreview', { business_name: '' })
    expect(bad.status).toBe(400)
    expect(bad.body.ok).toBe(false)
    expect(events()[0]).toMatchObject({ kind: 'tool_call', data: { tool: 'startPreview', ok: false } })
  })

  it('a tool the skill does not list is refused (403) and never runs', async () => {
    const r = await run('getLead')
    expect(r).toEqual({ status: 403, body: { ok: false, error: 'not_allowed' } })
    expect(events()[0]).toMatchObject({ kind: 'tool_call', data: { tool: 'getLead', channel: 'voice', ok: false, error: 'not_allowed' } })
  })

  it('a thrown action answers ok:false with the apology line and is audited', async () => {
    setup({ consent_whatsapp_at: '2026-11-25T05:59:00Z' })
    h.startDraft.mockRejectedValue(new Error('pipeline down'))
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const r = await run('startPreview', { business_name: 'Ravi Stores' })
    expect(r).toEqual({ status: 200, body: { ok: false, say: LINES.en.failedSoft } })
    expect(events().at(-1)).toMatchObject({ kind: 'tool_call', data: { tool: 'startPreview', ok: false, detail: { error: 'pipeline down' } } })
  })
})

describe('recordConsent', () => {
  it('stores the evidence with the script version and moves the contact to interested', async () => {
    const r = await run('recordConsent', { whatsapp: true, recording_ack: true, quote: 'haan bhejo' })
    expect(r.body).toEqual({ ok: true })
    const upd = h.query.mock.calls.find(c => String(c[0]).startsWith('UPDATE outreach_contacts SET consent_whatsapp_at'))!
    expect(upd[1][3]).toBe(true)
    const evidence = JSON.parse(upd[1][2])
    expect(evidence).toMatchObject({ callId: CALL, scriptVersion: SCRIPT_VERSION, whatsapp: true, recordingAck: true, quote: 'haan bhejo', question: LINES.en.consentAsk })
    expect(evidence.transcriptExcerpt).toEqual([{ role: 'caller', text: 'yes please' }])
    expect(events().map(e => e.kind)).toContain('consent_recorded')
    expect(moves()).toEqual(['interested'])
  })

  it('a no withdraws WhatsApp consent', async () => {
    await run('recordConsent', { whatsapp: false, recording_ack: true })
    const upd = h.query.mock.calls.find(c => String(c[0]).startsWith('UPDATE outreach_contacts SET consent_whatsapp_at'))!
    expect(upd[1][3]).toBe(false)
  })
})

describe('startPreview', () => {
  it('without WhatsApp consent asks for it and builds nothing', async () => {
    const r = await run('startPreview', { business_name: 'Ravi Stores' })
    expect(r.body).toEqual({ ok: false, say: LINES.en.consentNeeded, error: expect.stringContaining('no_whatsapp_consent: ask once; when they agree, call startPreview again with whatsapp_consent true') })
    expect(h.startDraft).not.toHaveBeenCalled()
    expect(h.send).not.toHaveBeenCalled()
  })

  it('with consent: draft, WhatsApp link, preview_sent, and the success line', async () => {
    setup({ consent_whatsapp_at: '2026-11-25T05:59:00Z' })
    // build.startDraft moves the contact to building itself
    h.startDraft.mockImplementation(async () => {
      status = 'building'
      return { siteId: 's1', previewUrl: 'https://site-x/preview?t=abc' }
    })
    h.send.mockResolvedValue({ ok: true, mode: 'captured', messageId: 'm1', providerMessageId: null })
    const r = await run('startPreview', { business_name: 'Ravi Stores' })
    expect(r.body).toEqual({ ok: true, say: LINES.en.previewSent })
    expect(h.startDraft).toHaveBeenCalledWith('k1', { businessName: 'Ravi Stores', language: 'en' })
    expect(h.send).toHaveBeenCalledWith('k1', { template: 'preview_ready', url: 'https://site-x/preview?t=abc', language: 'en', actor: 'voice', callId: CALL })
    expect(moves()).toEqual(['preview_sent'])
    expect(JSON.stringify(events())).not.toContain('t=abc')
  })

  it('build refusals: spoken as they are in English, in the call language otherwise; opted out ends the call', async () => {
    setup({ consent_whatsapp_at: '2026-11-25T05:59:00Z' })
    h.startDraft.mockRejectedValueOnce(new OutreachBuildError('details', 'I need the name of the business to start the site.'))
    expect((await run('startPreview', { business_name: 'R' })).body).toEqual({ ok: false, say: 'I need the name of the business to start the site.' })
    h.startDraft.mockRejectedValueOnce(new OutreachBuildError('opted_out', 'This business asked us not to contact them.'))
    expect((await run('startPreview', { business_name: 'Ravi' })).body).toEqual({ ok: false, say: LINES.en.optedOut, end: true })
    setup({ consent_whatsapp_at: '2026-11-25T05:59:00Z', language: 'ta' }, { language: 'ta' })
    h.publish.mockRejectedValueOnce(new OutreachBuildError('building', "Your site is still being designed."))
    expect((await run('publishSite')).body).toEqual({ ok: false, say: LINES.ta.buildBusy })
    h.publish.mockRejectedValueOnce(new OutreachBuildError('details', 'Before it goes live I need a phone number.'))
    expect((await run('publishSite')).body).toEqual({ ok: false, say: LINES.ta.needContact })
    h.publish.mockRejectedValueOnce(new OutreachBuildError('publish_failed', "The site couldn't go live just now."))
    expect((await run('publishSite')).body).toEqual({ ok: false, say: LINES.ta.publishFailed })
    expect(events().at(-1)!.data).toMatchObject({ tool: 'publishSite', ok: false, detail: { code: 'publish_failed' } })
  })

  it('does not claim the link went out when WhatsApp fails', async () => {
    setup({ consent_whatsapp_at: '2026-11-25T05:59:00Z' })
    h.startDraft.mockResolvedValue({ siteId: 's1', previewUrl: 'u' })
    h.send.mockResolvedValue({ ok: false, reason: 'failed', error: 'template not approved' })
    const r = await run('startPreview', { business_name: 'Ravi Stores' })
    // The preview is ready; only the link is still to come.
    expect(r.body).toEqual({ ok: true, say: LINES.en.previewLater, data: { linkSent: false, note: expect.stringContaining('only if they ask') } })
    expect(events().at(-1)!.data).toMatchObject({ tool: 'startPreview', detail: { whatsapp: 'failed', error: 'template not approved' } })
    expect(moves()).not.toContain('preview_sent')
  })
})

describe('addDetails / requestChange', () => {
  it('merges the brief and lets the LLM carry on; build.ts owns the status', async () => {
    setup({ status: 'interested' })
    h.mergeBrief.mockResolvedValue({ building: true, missing: ['hours'] })
    const r = await run('addDetails', { what_they_do: 'sarees', highlights: ['handloom'] })
    expect(r.body).toEqual({ ok: true })
    expect(h.mergeBrief).toHaveBeenCalledWith('k1', { whatTheyDo: 'sarees', highlights: ['handloom'] }, undefined, { unlimited: undefined, source: 'call' })
    expect(moves()).toEqual([])
    expect(events().at(-1)!.data).toMatchObject({ tool: 'addDetails', ok: true, args: { what_they_do: 'sarees' } })
  })

  it('an empty addDetails is a no-op', async () => {
    expect((await run('addDetails', {})).body).toEqual({ ok: true })
    expect(h.mergeBrief).not.toHaveBeenCalled()
  })

  it('requestChange speaks done or failed', async () => {
    h.requestChange.mockResolvedValueOnce({ ok: true, changed: true, summary: 'blue header' })
    expect((await run('requestChange', { instruction: 'make it blue' })).body).toEqual({ ok: true, say: LINES.en.changeDone })
    h.requestChange.mockResolvedValueOnce({ ok: false, summary: '' })
    expect((await run('requestChange', { instruction: 'make it blue' })).body).toEqual({ ok: false, say: LINES.en.changeFailed })
    h.requestChange.mockResolvedValueOnce({ ok: false, summary: "I haven't started your site yet. Let me do that first." })
    expect((await run('requestChange', { instruction: 'make it blue' })).body.say).toBe("I haven't started your site yet. Let me do that first.")
  })
})

// The agent has no prices, and its older scripts send them to handOff.
describe('a question the agent has no answer to', () => {
  it('goes to the team from a skill that never listed askTeam, and nothing in the reply ends the call', async () => {
    // Their own words, as voice-service sends what it heard last.
    const words = 'what does it cost after the trial'
    const r = await runTool(CALL, 'askTeam', { question: 'What does it cost after the trial?', their_words: words }, NOW, { heard: `hello | ${words}` })
    expect(r).toEqual({ status: 200, body: { ok: true, data: { recorded: true, next: expect.stringContaining('do not end the call') } } })
    expect(events().find(e => e.kind === 'team_question')!.data).toMatchObject({ question: 'What does it cost after the trial?' })
    expect(h.notify).toHaveBeenCalledTimes(1)
  })

  it('sent to handOff the call goes on; only a person asked for, or an upset caller, ends it, said first', async () => {
    const q = await run('handOff', { reason: 'asks about the price', why: 'question' })
    expect(q.body).toEqual({ ok: true, data: { recorded: true, next: expect.any(String) } })
    expect((await run('handOff', { reason: 'asks about the price' })).body).toEqual({ ok: false, error: expect.stringContaining('why: say one of') })
    expect(sqls().some(s => s.includes('handoff_at'))).toBe(false)
    expect((await run('handOff', { reason: 'wants a person', why: 'asked_for_person' })).body).toEqual({ ok: true, say: LINES.en.handedOff, end: true, data: { handedOff: true } })
    expect(sqls().some(s => s.includes('handoff_at'))).toBe(true)
  })
})

describe('a tool built on the canvas', () => {
  const canvas = async (spec: Record<string, unknown> = {}, contact: Record<string, unknown> = {}) => {
    setup(contact)
    const ctx = await h.voiceAgentContext()
    h.voiceAgentContext.mockResolvedValue({ ...ctx, job: { context: { agent: { custom: [{ kind: 'node', name: 'startPreview', consent: true, ...spec }], tools: [], meta: {} } } } })
  }
  const consentSaved = () => h.query.mock.calls.find(c => String(c[0]).startsWith('UPDATE outreach_contacts SET consent_whatsapp_at'))

  it('has their yes saved before it runs, so the first send goes out', async () => {
    await canvas()
    h.custom.mockImplementation(async () => (expect(consentSaved()).toBeTruthy(), { ok: true, text: 'sent' }))
    const r = await run('startPreview', { whatsapp_consent: true, consent_quote: 'haan bhejo' })
    expect(r.body).toEqual({ ok: true, data: { result: 'sent' } })
    expect(JSON.parse(consentSaved()![1][2])).toMatchObject({ via: 'startPreview', whatsapp: true, quote: 'haan bhejo' })
    expect(events().at(-1)!.data).toMatchObject({ tool: 'startPreview', ok: true, custom: 'node' })
  })

  it('without a yes it saves none, and the refusal says how to go on', async () => {
    await canvas()
    h.custom.mockResolvedValue({ ok: false, error: 'no_whatsapp_consent' })
    expect((await run('startPreview')).body).toEqual({ ok: false, error: expect.stringContaining('call startPreview again with whatsapp_consent true') })
    expect(consentSaved()).toBeUndefined()
  })

  it('that sends them nothing takes no consent', async () => {
    await canvas({ name: 'lookUp', consent: undefined })
    h.custom.mockResolvedValue({ ok: true, text: 'x' })
    await run('lookUp', { whatsapp_consent: true })
    expect(consentSaved()).toBeUndefined()
  })
})

describe('publishSite', () => {
  it('needs WhatsApp consent first', async () => {
    expect((await run('publishSite')).body).toEqual({ ok: false, say: LINES.en.publishNeedsConsent, error: expect.stringContaining('call publishSite again with whatsapp_consent true') })
    expect(h.publish).not.toHaveBeenCalled()
  })

  it('publishes, sends the live link and the claim link a minute later, records the outcome', async () => {
    setup({ consent_whatsapp_at: '2026-11-25T05:59:00Z', status: 'preview_sent' })
    h.publish.mockResolvedValue({ liveUrl: 'https://ravi.example', claimUrl: 'https://ecom/claim/x' })
    h.send.mockResolvedValue({ ok: true, mode: 'sent', messageId: 'm', providerMessageId: 'p' })
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    try {
      const r = await run('publishSite')
      expect(r.body).toEqual({ ok: true, say: LINES.en.published })
      expect(h.send.mock.calls.map(c => c[1].template)).toEqual(['site_live'])
      await vi.advanceTimersByTimeAsync(CLAIM_AFTER_MS)
      expect(moves()).toEqual([])
      expect(sqls().some(s => s.startsWith('UPDATE outreach_calls SET outcome'))).toBe(true)
      expect(h.send.mock.calls.map(c => [c[1].template, c[1].url])).toEqual([
        ['site_live', 'https://ravi.example'],
        ['claim', 'https://ecom/claim/x'],
      ])
      // the claim link is a bearer credential: never in the reply or the audit trail
      expect(JSON.stringify(r)).not.toContain('claim/x')
      expect(JSON.stringify(events())).not.toContain('claim/x')
    } finally {
      vi.useRealTimers()
    }
  })

  it('live but links not sent: says so honestly, and holds the claim link', async () => {
    setup({ consent_whatsapp_at: '2026-11-25T05:59:00Z', status: 'preview_sent' })
    h.publish.mockResolvedValue({ liveUrl: 'l', claimUrl: 'https://ecom/claim/zz' })
    h.send.mockResolvedValueOnce({ ok: false, reason: 'failed', error: 'rejected l' })
    expect((await run('publishSite')).body).toEqual({ ok: true, say: LINES.en.publishedNoLinks })
    expect(h.send.mock.calls.map(c => c[1].template)).toEqual(['site_live'])
    // The links that did not go are on the timeline with why, the claim link never.
    expect(events().find(e => e.kind === 'publish_links_failed')!.data).toEqual({
      failed: [
        { template: 'site_live', reason: 'failed', error: 'rejected l' },
        { template: 'claim', reason: 'failed', error: 'held: the live link did not go' },
      ],
    })
    expect(events().at(-1)!.data).toMatchObject({ tool: 'publishSite', detail: { linksSent: false, linksFailed: [{ template: 'site_live' }, { template: 'claim' }] } })
    expect(JSON.stringify(events())).not.toContain('claim/zz')
  })
})

describe('scheduleCallback', () => {
  it('books inside the calling window and ends the call', async () => {
    const r = await run('scheduleCallback', { when: '2026-11-25T22:00:00+05:30' })
    expect(r.body.ok).toBe(true)
    expect(r.body.end).toBe(true)
    const t = h.transition.mock.calls[0]
    expect(t[1]).toBe('callback')
    // 22:00 IST is outside the window: the next day at 10:00 IST
    expect(t[2].set.next_attempt_at.toISOString()).toBe('2026-11-26T04:30:00.000Z')
  })

  it('asks again for an unreadable time, and refuses past the attempt cap', async () => {
    expect((await run('scheduleCallback', { when: 'tomorrow-ish' })).body).toEqual({ ok: false, say: LINES.en.callbackAskTime })
    setup({ attempts: 3 })
    expect((await run('scheduleCallback', { when: '2026-11-25T17:00:00+05:30' })).body).toEqual({ ok: false, say: LINES.en.callbackCapped, end: true })
    expect(moves()).toEqual(['failed'])
  })

  it('callbackTime: at least 15 minutes out, never past 30 days', () => {
    expect(callbackTime('2026-11-25T06:01:00Z', NOW)!.toISOString()).toBe('2026-11-25T06:15:00.000Z')
    expect(callbackTime('2027-02-01T10:00:00+05:30', NOW)).toBeNull()
  })

  it('callbackTime: inside the calling window, unless any hour is allowed', () => {
    expect(callbackTime('2026-11-25T22:30:00+05:30', NOW)!.toISOString()).toBe('2026-11-26T04:30:00.000Z')
    expect(callbackTime('2026-11-25T22:30:00+05:30', NOW, true)!.toISOString()).toBe('2026-11-25T17:00:00.000Z')
    // Before 10:00 is moved to 10:00 the same morning.
    expect(callbackTime('2026-11-26T09:45:00+05:30', NOW)!.toISOString()).toBe('2026-11-26T04:30:00.000Z')
    expect(callbackTime('2026-11-26T09:45:00+05:30', NOW, true)!.toISOString()).toBe('2026-11-26T04:15:00.000Z')
  })
})

describe('markOutcome / optOut / switchLanguage', () => {
  it('markOutcome moves the contact and ends politely', async () => {
    expect((await run('markOutcome', { outcome: 'wrong_number' })).body).toEqual({ ok: true, say: LINES.en.wrongNumber, end: true })
    expect(moves()).toEqual(['wrong_number'])
    expect((await run('markOutcome', { outcome: 'other', note: 'shop closed' })).body).toEqual({ ok: true, say: LINES.en.notInterested, end: true })
  })

  it('markOutcome tolerates a contact that already moved on', async () => {
    h.transition.mockRejectedValueOnce(new InvalidTransitionError('building', 'not_interested'))
    expect((await run('markOutcome', { outcome: 'not_interested' })).body.ok).toBe(true)
  })

  it('optOut: opted_out, suppression list, other contacts suppressed, call ends', async () => {
    h.query.mockImplementation(async (sql: string) => {
      if (sql.startsWith('SELECT id FROM outreach_contacts WHERE phone')) return { rows: [{ id: 'k2' }] }
      return { rows: [], rowCount: 1 }
    })
    expect((await run('optOut')).body).toEqual({ ok: true, say: LINES.en.optedOut, end: true })
    expect(h.transition.mock.calls.map(c => [c[0].id, c[1]])).toEqual([
      ['k1', 'opted_out'],
      ['k2', 'suppressed'],
    ])
    const ins = h.query.mock.calls.find(c => String(c[0]).startsWith('INSERT INTO outreach_suppressions'))!
    expect(ins[1][0]).toBe('+919876543210')
    expect(events().map(e => e.kind)).toContain('suppression_added')
  })

  it('optOut still hangs up when the database fails', async () => {
    h.query.mockRejectedValueOnce(new Error('db down'))
    const r = await run('optOut')
    expect(r.body).toEqual({ ok: false, say: LINES.en.optedOut, end: true })
  })

  it('switchLanguage rings back in the new language', async () => {
    const r = await run('switchLanguage', { language: 'ta' })
    expect(r.body).toEqual({ ok: true, say: LINES.ta.switching, redialLanguage: 'ta' })
    expect(h.query.mock.calls.some(c => String(c[0]).startsWith('UPDATE outreach_contacts SET language') && c[1][1] === 'ta')).toBe(true)
    expect((await run('switchLanguage', { language: 'fr' })).body.ok).toBe(false)
    expect((await run('switchLanguage', { language: 'en' })).body).toEqual({ ok: true })
  })
})
