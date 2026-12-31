import { describe, it, expect, vi, beforeEach } from 'vitest'

const h = vi.hoisted(() => ({ query: vi.fn(), transition: vi.fn(), startDraft: vi.fn(), mergeBrief: vi.fn(), send: vi.fn(), getShowcaseById: vi.fn(), publishOrQueue: vi.fn(), requestChange: vi.fn() }))
vi.mock('@controller/lib/outreach/workflows/engine', () => ({
  emitWorkflowEvent: vi.fn(async () => ({ resumed: 0 })),
  emitSiteEvent: vi.fn(async () => ({ resumed: 0 })),
  findWaitingContactByPhone: vi.fn(async () => null),
  advanceRun: vi.fn(async () => null),
  runDueWorkflows: vi.fn(async () => ({ listStarted: 0, resumed: 0, timedOut: 0, failed: 0 })),
  startEventTriggeredRuns: vi.fn(async () => ({ workflows: 0, candidates: 0, started: 0, skipped: 0 })),
}))
vi.mock('@controller/lib/outreach/db', () => ({ outreachPool: () => ({ query: h.query }) }))
vi.mock('@controller/lib/outreach/session', () => ({ knownBrief: vi.fn(), readVoiceSettings: vi.fn() }))
vi.mock('@controller/lib/outreach/whatsapp', () => ({ sendOutreachTemplate: h.send, windowOpen: vi.fn() }))
vi.mock('@controller/lib/outreach/build', () => ({ OutreachBuildError: class extends Error {}, startDraft: h.startDraft, mergeBrief: h.mergeBrief, requestChange: h.requestChange, publish: vi.fn(), publishOrQueue: h.publishOrQueue }))
vi.mock('@controller/lib/outreach/state', async orig => ({ ...(await orig<typeof import('@controller/lib/outreach/state')>()), transition: h.transition }))
vi.mock('@/lib/showcase/store', () => ({ getShowcaseById: h.getShowcaseById }))

import { addDetails, getSiteStatus, previewSeed, publishSite, requestChange, startPreview } from '@controller/lib/outreach/agent/tools/showcase'
import { HARD_LIMITS } from '@controller/lib/outreach/agent/limits'
import { LINES } from '@controller/lib/outreach/prompt'

const NOW = new Date('2026-11-27T06:00:00Z')
let status = 'interested'
const ctx = (o: Record<string, unknown> = {}, contact: Record<string, unknown> = {}) =>
  ({
    channel: 'whatsapp', actor: 'outreach:agent',
    contact: { id: 'k1', business_name: 'Ravi Stores', status, consent_whatsapp_at: '2026-11-26T05:00:00Z', showcase_site_id: null, extra: {}, ...contact },
    call: null, run: { id: 'r1' }, language: 'en', now: NOW, limits: HARD_LIMITS, scriptVersion: 'x', ...o,
  }) as any

beforeEach(() => {
  vi.clearAllMocks()
  status = 'interested'
  h.query.mockImplementation(async (sql: string) => (sql.startsWith('SELECT status') ? { rows: [{ status }] } : { rows: [], rowCount: 1 }))
  h.transition.mockImplementation(async (_c: unknown, to: string) => {
    status = to
    return {}
  })
  h.getShowcaseById.mockResolvedValue(null)
})

describe('startPreview off a call', () => {
  it('sends the preview link, moves to preview_sent and returns data (the line becomes the note in invokeTool)', async () => {
    h.startDraft.mockResolvedValue({ siteId: 's1', previewUrl: 'https://site-x/preview?t=abc' })
    h.send.mockResolvedValue({ ok: true, mode: 'captured', messageId: 'm1', providerMessageId: null })
    const r = await startPreview.run(ctx(), { business_name: 'Ravi Stores' })
    expect(h.send).toHaveBeenCalledWith('k1', { template: 'preview_ready', url: 'https://site-x/preview?t=abc', language: 'en', actor: 'outreach:agent', callId: null })
    expect(r).toMatchObject({ ok: true, say: LINES.en.previewSent, data: { sent: true, kind: 'preview', mode: 'captured' } })
    expect(JSON.stringify(r.data)).not.toContain('t=abc')
    expect(h.transition.mock.calls.map(c => c[1])).toEqual(['preview_sent'])
  })

  it('needs consent, and says the preview is ready but the link not sent when WhatsApp refuses or fails', async () => {
    expect(await startPreview.run(ctx({}, { consent_whatsapp_at: null }), { business_name: 'R' })).toMatchObject({ ok: false, error: 'no_whatsapp_consent' })
    expect(h.startDraft).not.toHaveBeenCalled()
    h.startDraft.mockResolvedValue({ siteId: 's1', previewUrl: 'u' })
    h.send.mockResolvedValueOnce({ ok: false, reason: 'template_not_approved' }).mockRejectedValueOnce(new Error('network'))
    for (const reason of ['template_not_approved', 'failed']) {
      const r = await startPreview.run(ctx({ channel: 'voice' }), { business_name: 'Ravi' })
      expect(r).toMatchObject({ ok: true, say: LINES.en.previewLater, data: { linkSent: false }, detail: { siteId: 's1', whatsapp: reason } })
      // On a call the agent is told what to say, never what went wrong on our side.
      expect(Object.keys(r.data!).sort()).toEqual(['linkSent', 'note'])
    }
    // Why it failed reaches the run detail in full, and an agent off a call.
    h.send.mockResolvedValueOnce({ ok: false, reason: 'failed', error: 'WhatsApp template outreach/preview_ready was not sent: it is not approved on the sending WhatsApp number yet' })
    const why = await startPreview.run(ctx({ channel: 'whatsapp' }), { business_name: 'Ravi' })
    expect(why).toMatchObject({ data: { reason: 'failed', error: expect.stringContaining('not approved') }, detail: { whatsapp: 'failed', error: expect.stringContaining('not approved') } })
    h.send.mockRejectedValueOnce(new Error('network'))
    expect((await startPreview.run(ctx({ channel: 'voice' }), { business_name: 'Ravi' })).detail).toMatchObject({ whatsapp: 'failed', error: 'network' })
    expect(h.transition).not.toHaveBeenCalled()
  })
})

describe('requestChange', () => {
  it('says "done" only for a change they can see; one only noted, still being made, or with something to ask, the agent words itself', async () => {
    const ask = (instruction: string) => requestChange.run(ctx({ channel: 'voice' }), { instruction })
    h.requestChange.mockResolvedValueOnce({ ok: true, changed: true, summary: 'Done.' })
    expect(await ask('Make the headline bigger')).toMatchObject({ ok: true, say: LINES.en.changeDone })
    const making = "I'm changing the hours section now. It will show on your preview in a few seconds."
    h.requestChange.mockResolvedValueOnce({ ok: true, summary: making })
    expect(await ask('Put the hours in bold')).toEqual({ ok: true, data: { changed: false, note: making }, detail: { summary: making } })
    h.requestChange.mockResolvedValueOnce({ ok: true, tell: true, summary: 'Noted for the full design.' })
    expect(await ask('Show the hours at the top')).toEqual({ ok: true, data: { changed: false, note: 'Noted for the full design.' }, detail: { summary: 'Noted for the full design.' } })
    h.requestChange.mockResolvedValueOnce({ ok: true, tell: true, changed: true, summary: 'The address is off. The rest is noted.' })
    expect(await ask('Remove the address and make the photos bigger')).toMatchObject({ ok: true, data: { changed: true, note: 'The address is off. The rest is noted.' } })
    h.requestChange.mockResolvedValueOnce({ ok: false, tell: true, summary: 'Ask for the hours.' })
    expect(await ask('Show the hours again')).toEqual({ ok: false, error: 'Ask for the hours.', detail: { summary: 'Ask for the hours.' } })
  })

  it('passes only the order to the site; a remark about the call is kept for the team and never becomes a wish', async () => {
    h.requestChange.mockReset()
    h.query.mockResolvedValue({ rows: [], rowCount: 1 })
    h.requestChange.mockResolvedValueOnce({ ok: true, changed: true, summary: 'Done.' })
    await requestChange.run(ctx({ channel: 'voice' }), { instruction: 'The owner approved the preview and asked for more photos of the sweets to be added.' })
    expect(h.requestChange).toHaveBeenCalledWith(expect.any(String), 'asked for more photos of the sweets to be added.', expect.anything())
    const noted = h.query.mock.calls.find(c => JSON.stringify(c).includes('agent_note'))
    expect(JSON.stringify(noted)).toContain('The owner approved the preview')
    h.requestChange.mockClear()
    const only = await requestChange.run(ctx({ channel: 'whatsapp' }), { instruction: 'They are happy with the preview.', note: 'Wants to go live tomorrow' })
    expect(only).toMatchObject({ ok: true, data: { changed: false } })
    expect(h.requestChange).not.toHaveBeenCalled()
  })
})

// The preview links already sent to them, as the messages table has them.
const linksSent = (n: number) =>
  h.query.mockImplementation(async (sql: string) => (sql.startsWith('SELECT status') ? { rows: [{ status }] } : { rows: sql.includes('outreach_messages') ? Array(n).fill({}) : [], rowCount: 1 }))
const linksAskedSince = () => h.query.mock.calls.find(c => String(c[0]).includes('outreach_messages'))![1]
/** The site was published since the time asked about. */
const publishedSince = () =>
  h.query.mockImplementation(async (sql: string) => (sql.startsWith('SELECT status') ? { rows: [{ status }] } : { rows: /outreach_events[\s\S]*'published'/.test(sql) ? [{}] : [], rowCount: 1 }))
const LIVE = { status: 'live', publishedAt: '2026-11-27T04:00:00.000Z', createdAt: '2026-11-27T03:00:00.000Z' }
/** A workflow's test number whose run began at `at`. */
const testRun = (at: string) => ({ unlimited: true, job: { id: 'j1', created_at: at, context: { testSince: at } } })

describe('startPreview twice', () => {
  // The step after a call asks again, for a workflow's contact that still has the status it came with.
  it('answers ok without a second build or link once the link went, whatever the contact\'s status', async () => {
    linksSent(1)
    for (const [o, st] of [[{}, 'preview_sent'], [{ channel: 'follow_up' }, 'new'], [{ channel: 'follow_up' }, 'queued']] as const) {
      const r = await startPreview.run(ctx(o, { status: st, showcase_site_id: 's1' }), { business_name: 'Ravi Stores' })
      expect(r).toMatchObject({ ok: true, say: LINES.en.previewSent, data: { sent: false, alreadySent: true, kind: 'preview' } })
    }
    expect(h.startDraft).not.toHaveBeenCalled()
    expect(h.send).not.toHaveBeenCalled()
  })

  it('puts a name they correct on the site behind the link that went, and sends no second one', async () => {
    linksSent(1)
    const voice = { channel: 'voice', call: { id: 'c1', started_at: '2026-11-27T05:58:00Z', created_at: '2026-11-27T05:58:00Z' } }
    const again = (business_name: string, extra = {}) => startPreview.run(ctx(voice, { status: 'new', showcase_site_id: 's1', extra }), { business_name })
    expect((await again('Ravi Stores')).detail).toMatchObject({ alreadySent: true })
    expect(h.mergeBrief).not.toHaveBeenCalled()
    expect((await again('Kaveri Stores')).detail).toMatchObject({ alreadySent: true })
    expect(h.mergeBrief).toHaveBeenLastCalledWith('k1', { businessName: 'Kaveri Stores' }, undefined, { hold: true, source: 'call' })
    // A design made with the old name is made again.
    await again('Kaveri Stores', { build: { state: 'done', builds: 1, builtAt: '2026-11-27T05:59:00Z' } })
    expect(h.mergeBrief).toHaveBeenLastCalledWith('k1', { businessName: 'Kaveri Stores' }, undefined, { hold: false, source: 'call' })
    expect(h.send).not.toHaveBeenCalled()
  })

  it('sends it when the status says sent and no message did', async () => {
    h.startDraft.mockResolvedValue({ siteId: 's1', previewUrl: 'u' })
    h.send.mockResolvedValue({ ok: true, mode: 'captured', messageId: 'm1', providerMessageId: null })
    expect(await startPreview.run(ctx({}, { status: 'preview_sent', showcase_site_id: 's1' }), { business_name: 'Ravi Stores' })).toMatchObject({ ok: true, detail: { messageId: 'm1' } })
  })

  it('says a live site is live, and speaks of no link it did not send', async () => {
    const r = { ok: true, data: { sent: false, linkSent: false, alreadyLive: true }, detail: { alreadySent: true, alreadyLive: true, siteId: 's1' } }
    for (const st of ['published', 'claimed']) expect(await startPreview.run(ctx({}, { status: st, showcase_site_id: 's1' }), { business_name: 'Ravi Stores' })).toEqual(r)
    h.getShowcaseById.mockResolvedValue(LIVE)
    expect(await startPreview.run(ctx({}, { status: 'new', showcase_site_id: 's1' }), { business_name: 'Ravi Stores' })).toEqual(r)
    expect(h.startDraft).not.toHaveBeenCalled()
    expect(h.send).not.toHaveBeenCalled()
  })

  it('goes through it all again for each test run of a test number', async () => {
    h.startDraft.mockResolvedValue({ siteId: 's1', previewUrl: 'u' })
    h.send.mockResolvedValue({ ok: true, mode: 'captured', messageId: 'm1', providerMessageId: null })
    h.getShowcaseById.mockResolvedValue(LIVE)
    const run = (st: string) => startPreview.run(ctx({ channel: 'follow_up', ...testRun('2026-11-27T05:30:00.000Z') }, { status: st, showcase_site_id: 's1' }), { business_name: 'Ravi Stores' })
    // An earlier test put it live, and may have left the contact published.
    for (const st of ['new', 'published']) expect(await run(st)).toMatchObject({ ok: true, detail: { messageId: 'm1' } })
    expect(linksAskedSince()).toEqual(['k1', '2026-11-27T05:30:00.000Z'])
    // Published again on this run: the site keeps its first date, so the event tells.
    publishedSince()
    for (const st of ['new', 'published']) expect((await run(st)).detail).toMatchObject({ alreadyLive: true })
    expect(h.query.mock.calls.findLast(c => String(c[0]).includes('outreach_events'))![1]).toEqual(['k1', '2026-11-27T05:30:00.000Z'])
    expect(h.send).toHaveBeenCalledTimes(2)
  })

  it('answers ok to a second call while the first is still making the draft', async () => {
    let release!: (v: unknown) => void
    h.startDraft.mockImplementation(() => new Promise(res => (release = res)))
    h.send.mockResolvedValue({ ok: true, mode: 'captured', messageId: 'm1', providerMessageId: null })
    const first = startPreview.run(ctx(), { business_name: 'Ravi Stores' })
    await new Promise(r => setTimeout(r, 0))
    const second = await startPreview.run(ctx(), { business_name: 'Ravi Stores' })
    expect(second).toMatchObject({ ok: true, data: { alreadySent: true } })
    expect(h.mergeBrief).not.toHaveBeenCalled()
    // "No, it is Kaveri Stores", said while it is being made.
    expect(await startPreview.run(ctx(), { business_name: 'Kaveri Stores' })).toMatchObject({ ok: true, data: { alreadySent: true } })
    expect(h.mergeBrief).toHaveBeenCalledWith('k1', { businessName: 'Kaveri Stores' }, undefined, { hold: true, source: 'chat' })
    release({ siteId: 's1', previewUrl: 'https://site-x/preview?t=abc' })
    await first
    expect(h.startDraft).toHaveBeenCalledTimes(1)
    expect(h.send).toHaveBeenCalledTimes(1)
  })

  it('hands the build the job’s listing numbers, city and category', async () => {
    h.startDraft.mockResolvedValue({ siteId: 's1', previewUrl: 'u' })
    h.send.mockResolvedValue({ ok: true, mode: 'captured', messageId: 'm1', providerMessageId: null })
    const job = { inputs: { google_rating: '4.6', review_count: 312, years_running: '12', city: 'Madurai', category: 'Bakery', business_name: 'Ravi Stores' } }
    await startPreview.run(ctx({ job }), { business_name: 'Ravi Stores' })
    expect(h.startDraft).toHaveBeenCalledWith('k1', { businessName: 'Ravi Stores', language: 'en' }, { rating: 4.6, reviewCount: 312, yearsRunning: 12, city: 'Madurai', whatTheyDo: 'Bakery' })
    expect(previewSeed(null)).toBeUndefined()
    expect(previewSeed({ inputs: { phone: '1' } } as any)).toBeUndefined()
  })

  it('hands it the address, hours and map link a workflow call was given, unless they are another business\'s', () => {
    const facts = { business_name: 'Ravi Stores', address: '12 Anna Salai', hours: '9-9', google_maps_url: 'https://maps.google.com/?cid=1' }
    expect(previewSeed({ context: { facts } }, { business_name: 'Ravi Stores' })).toEqual({ address: '12 Anna Salai', hours: '9-9', mapsUrl: 'https://maps.google.com/?cid=1' })
    expect(previewSeed({ context: { facts } }, { business_name: 'Sri Ganesh Sweets' })).toBeUndefined()
  })

  it('hands it what customers like as highlights, one per line and at most six, unless they are another business\'s', () => {
    const customers_like = ' fresh ghee sweets \n\nquick service\n' + ['a', 'b', 'c', 'd', 'e'].join('\n')
    const inputs = { business_name: 'Ravi Stores', customers_like, rating_source: 'Justdial' }
    expect(previewSeed({ inputs }, { business_name: 'Ravi Stores' })?.highlights).toEqual(['fresh ghee sweets', 'quick service', 'a', 'b', 'c', 'd'])
    expect(previewSeed({ inputs }, { business_name: 'Sri Ganesh Sweets' })).toBeUndefined()
  })

  it('hands it the services the start form names, one per line and each once, unless they are another business\'s', () => {
    const inputs = { business_name: 'Ravi Stores', services: ' Sweet boxes \n\nWedding orders\n- sweet boxes\nFestival hampers' }
    expect(previewSeed({ inputs }, { business_name: 'Ravi Stores' })?.services).toEqual(['Sweet boxes', 'Wedding orders', 'Festival hampers'])
    expect(previewSeed({ inputs }, { business_name: 'Sri Ganesh Sweets' })).toBeUndefined()
  })

  it('hands it the reviews pasted on the start form as text, at most 20,000 characters, unless they are another business\'s', () => {
    const reviews = ' Fresh sweets every day. ★★★★★\n\nQuick service and fair prices. ★★★★ '
    const inputs = { business_name: 'Ravi Stores', reviews }
    expect(previewSeed({ inputs }, { business_name: 'Ravi Stores' })).toEqual({ reviews: reviews.trim() })
    expect(previewSeed({ inputs: { ...inputs, reviews: 'x'.repeat(20500) } }, { business_name: 'Ravi Stores' })?.reviews).toHaveLength(20000)
    expect(previewSeed({ inputs }, { business_name: 'Sri Ganesh Sweets' })).toBeUndefined()
  })
})

describe('startPreview on a later call', () => {
  const sent = { status: 'preview_sent', showcase_site_id: 's1' }
  const call = (started_at: string) => ({ channel: 'voice', call: { id: 'c2', started_at, created_at: started_at } })

  it('sends the link again when they ask for it: only one sent on this call counts', async () => {
    h.startDraft.mockResolvedValue({ siteId: 's1', previewUrl: 'u' })
    h.send.mockResolvedValue({ ok: true, mode: 'captured', messageId: 'm1', providerMessageId: null })
    linksSent(0)
    expect(await startPreview.run(ctx(call('2026-11-27T05:40:00Z'), sent), { business_name: 'Ravi Stores' })).toMatchObject({ ok: true, say: LINES.en.previewSent, detail: { messageId: 'm1' } })
    expect(linksAskedSince()).toEqual(['k1', '2026-11-27T05:40:00.000Z'])
    expect(h.send).toHaveBeenCalledTimes(1)
  })

  it('sends none twice on one call, nor when the line dropped and we rang straight back', async () => {
    linksSent(1)
    for (const st of ['preview_sent', 'new', 'queued']) expect(await startPreview.run(ctx(call('2026-11-27T05:58:00Z'), { ...sent, status: st }), { business_name: 'Ravi Stores' })).toMatchObject({ ok: true, detail: { alreadySent: true } })
    expect(linksAskedSince()).toEqual(['k1', '2026-11-27T05:50:00.000Z'])
    expect(h.send).not.toHaveBeenCalled()
  })
})

describe('publishSite twice', () => {
  // No fixed line: the one for going live says the trial starts today.
  it('answers ok when the site is already live, whatever the contact\'s status', async () => {
    const r = { ok: true, data: { published: true, alreadyPublished: true }, detail: { alreadyPublished: true } }
    expect(await publishSite.run(ctx({}, { status: 'published' }), {})).toEqual(r)
    h.getShowcaseById.mockResolvedValue(LIVE)
    expect(await publishSite.run(ctx({ channel: 'voice' }, { status: 'new', showcase_site_id: 's1' }), {})).toEqual(r)
    expect(h.publishOrQueue).not.toHaveBeenCalled()
  })

  it('publishes again for a test number whose site an earlier test left live', async () => {
    h.getShowcaseById.mockResolvedValue(LIVE)
    h.publishOrQueue.mockResolvedValue({ queued: true, started: false })
    const run = (st: string) => publishSite.run(ctx(testRun('2026-11-27T05:30:00.000Z'), { status: st, showcase_site_id: 's1' }), {})
    for (const st of ['new', 'published']) await run(st)
    expect(h.publishOrQueue).toHaveBeenCalledTimes(2)
    publishedSince()
    expect(await run('new')).toMatchObject({ data: { alreadyPublished: true } })
    expect(h.publishOrQueue).toHaveBeenCalledTimes(2)
  })

  it('answers ok when the publish is already queued for the end of the design', async () => {
    const r = await publishSite.run(ctx({}, { extra: { build: { state: 'running', builds: 1, publishWhenReady: true } } }), {})
    expect(r).toMatchObject({ ok: true, data: { publishQueued: true, alreadyQueued: true } })
    expect(h.publishOrQueue).not.toHaveBeenCalled()
  })

  it('answers ok to a second call while the first is publishing', async () => {
    let release!: (v: unknown) => void
    h.publishOrQueue.mockImplementation(() => new Promise(res => (release = res)))
    const first = publishSite.run(ctx(), {})
    await new Promise(r => setTimeout(r, 0))
    expect(await publishSite.run(ctx(), {})).toMatchObject({ ok: true, data: { alreadyQueued: true } })
    release({ queued: true, started: false })
    await first
    expect(h.publishOrQueue).toHaveBeenCalledTimes(1)
  })
})

// The live case (contact 67c26ef7, infra/docs/plans/SHOWCASE_INPUT_PARITY.md §1): a workflow call opened "Is this Apple Store?"
// on a lead row for Sri Ganesh Sweets; the owner gave details, the link never went, and the row kept the other name.
describe('a call about another business than the lead row', () => {
  const job = { id: 'j1', context: { facts: { business_name: 'Apple Store', google_rating: 4.6 } } }
  const sweets = { business_name: 'Sri Ganesh Sweets', category: 'Sweet shop' }
  const opts = { unlimited: undefined, source: 'call' }

  it('details given on it confirm the name the call opened on; a name they give wins', async () => {
    h.mergeBrief.mockResolvedValue({ building: false, missing: [], design: 'designing' })
    await addDetails.run(ctx({ channel: 'voice', job }, sweets), { what_they_do: 'We sell refurbished phones' })
    expect(h.mergeBrief).toHaveBeenLastCalledWith('k1', { businessName: 'Apple Store', whatTheyDo: 'We sell refurbished phones' }, undefined, opts)
    await addDetails.run(ctx({ channel: 'voice', job }, sweets), { business_name: 'Refone', what_they_do: 'Phones' })
    expect(h.mergeBrief).toHaveBeenLastCalledWith('k1', { businessName: 'Refone', whatTheyDo: 'Phones' }, undefined, opts)
    // The same business as the lead row's: its listing goes with the build.
    await addDetails.run(ctx({ channel: 'voice', job }, { business_name: 'Apple Store' }), { hours: '9-9' })
    expect(h.mergeBrief).toHaveBeenLastCalledWith('k1', { hours: '9-9' }, { rating: 4.6 }, opts)
  })

  it('their years in business are saved as said, a spoken number too, and win over what we had', async () => {
    h.mergeBrief.mockResolvedValue({ building: false, missing: [], design: 'designing' })
    const a = addDetails.args.parse({ years_running: '14' })
    await addDetails.run(ctx({ channel: 'voice' }), a)
    expect(h.mergeBrief).toHaveBeenLastCalledWith('k1', { yearsRunning: 14 }, undefined, opts)
    for (const v of [0, 151, 2.5, 'many']) expect(addDetails.args.safeParse({ years_running: v }).success, String(v)).toBe(false)
    expect(addDetails.inputSchema.properties).toHaveProperty('years_running')
  })

  it('startPreview saves the confirmed name even when the link cannot go', async () => {
    const r = await startPreview.run(ctx({ channel: 'voice', job }, { ...sweets, consent_whatsapp_at: null }), { business_name: 'Apple Store' })
    expect(r).toMatchObject({ ok: false, error: 'no_whatsapp_consent' })
    expect(h.query.mock.calls.some(([sql, p]) => /UPDATE outreach_contacts SET[\s\S]*business_name =/.test(sql) && (p as unknown[]).includes('Apple Store'))).toBe(true)
  })

  it('on a site its owner claimed, nothing is redesigned from the call: what they said is saved, the ready-made designs are free on their dashboard', async () => {
    h.mergeBrief.mockResolvedValue({ building: false, missing: [], design: 'ready', owned: true })
    const r = await addDetails.run(ctx({ channel: 'voice' }), { what_they_do: 'Sweets across Karnataka' })
    const note = (r.data as { designNote: string }).designNote
    expect(note).toMatch(/does not change from this call.*saved for the team.*switch to any ready-made design and colours, free/)
    expect(note).toMatch(/Do not promise a redesign from the call\.$/)
    expect(note).not.toMatch(/is being made|costs/)
    expect(r.detail).not.toHaveProperty('revision')
  })

  it('names the price of a design made just for them only while the custom design is on', async () => {
    h.mergeBrief.mockResolvedValue({ building: false, missing: [], design: 'ready', owned: true })
    process.env.SHOWCASE_CUSTOM_DESIGN = 'on'
    try {
      const note = ((await addDetails.run(ctx({ channel: 'voice' }), { style: 'bright' })).data as { designNote: string }).designNote
      expect(note).toMatch(/A design made just for them costs ₹[\d,]+\. Do not promise a redesign from the call\.$/)
    } finally {
      delete process.env.SHOWCASE_CUSTOM_DESIGN
    }
  })
})

describe('addDetails data', () => {
  it('gives the LLM what is still missing and the design state off voice, nothing extra on voice', async () => {
    h.mergeBrief.mockResolvedValue({ building: false, missing: ['hours', 'address'] })
    expect((await addDetails.run(ctx(), { hours: '9-9' })).data).toEqual({ building: false, missing: ['hours', 'address'] })
    expect((await addDetails.run(ctx({ channel: 'voice' }), { hours: '9-9' })).data).toBeUndefined()
    h.mergeBrief.mockResolvedValue({ building: true, missing: [], design: 'designing', aiDown: false })
    expect((await addDetails.run(ctx({ channel: 'voice' }), { hours: '9-9' })).data).toBeUndefined()
    expect((await addDetails.run(ctx(), { hours: '9-9' })).data).toMatchObject({ design: 'designing' })
  })

  it('tells the agent on voice too when the texts and pictures cannot be filled in and the sketch is what they see', async () => {
    h.mergeBrief.mockResolvedValue({ building: false, missing: [], design: 'sketch', aiDown: true })
    const r = await addDetails.run(ctx({ channel: 'voice' }), { highlights: ['cheap'] })
    expect(r.data).toMatchObject({ design: 'sketch', designNote: expect.stringContaining('cannot be filled in right now: do not promise them') })
  })

  it('every design note keeps the design on the preview and never speaks of another one on its way', async () => {
    const note = async (r: Record<string, unknown>, channel = 'whatsapp') => {
      h.mergeBrief.mockResolvedValue({ building: false, missing: [], ...r })
      return ((await addDetails.run(ctx({ channel }), { hours: '9-9' })).data as { designNote: string }).designNote
    }
    const notes = [
      await note({ design: 'designing', building: true }),
      await note({ design: 'ready' }),
      await note({ design: 'sketch', aiDown: true }, 'voice'),
      await note({ design: 'sketch', missing: ['whatTheyDo'] }, 'voice'),
      await note({ design: 'sketch' }, 'voice'),
    ]
    for (const n of notes) {
      expect(n).toMatch(/^The design is the one on the preview/)
      expect(n).toMatch(/Never promise that a different or better design is coming\.$/)
      expect(n).not.toMatch(/full design|being made|AI design|unavailable/i)
    }
    expect(notes[0]).toContain('only its texts and pictures are still being filled in')
    expect(notes[3]).toContain('filled in once you know what their business does')
  })

  it('asks for the business name when the site waits for it, and speaks of no preview', async () => {
    h.mergeBrief.mockResolvedValue({ building: false, missing: ['hours'], design: 'sketch', aiDown: false, owned: false, needsName: true })
    const note = expect.stringMatching(/not started: it needs the name of their business/)
    expect((await addDetails.run(ctx({ channel: 'voice' }), { what_they_do: 'Tailoring' })).data).toEqual({ designNote: note })
    expect((await addDetails.run(ctx(), { what_they_do: 'Tailoring' })).data).toEqual({ building: false, missing: ['hours'], designNote: note })
  })

  it('takes the number being called for "this number" and use_called_number', async () => {
    h.mergeBrief.mockResolvedValue({ building: false, missing: [], design: 'designing' })
    const called = { phone: '+919840012345' }
    const opts = { unlimited: undefined, source: 'chat' }
    await addDetails.run(ctx({}, called), { contact: { phone: 'this number, the one called (WhatsApp number on this call)' } })
    expect(h.mergeBrief).toHaveBeenLastCalledWith('k1', { contact: { phone: '+91 9840012345' } }, undefined, opts)
    for (const args of [{ contact: { use_called_number: true } }, { use_called_number: true }]) {
      h.mergeBrief.mockClear()
      await addDetails.run(ctx({}, called), addDetails.args.parse(args))
      expect(h.mergeBrief).toHaveBeenLastCalledWith('k1', { contact: { phone: '+91 9840012345' } }, undefined, opts)
    }
    await addDetails.run(ctx({}, called), { contact: { whatsapp: 'same number', email: 'a@b.in' } })
    expect(h.mergeBrief).toHaveBeenLastCalledWith('k1', { contact: { whatsapp: '+91 9840012345', email: 'a@b.in' } }, undefined, opts)
  })

  it('passes what the caller corrects about the business, as said on the call', async () => {
    h.mergeBrief.mockResolvedValue({ building: false, missing: [], design: 'designing' })
    await addDetails.run(ctx({ channel: 'voice' }), { business_name: 'Refone', owner_name: 'Asha', city: 'Whitefield, Bangalore', what_they_do: 'We sell refurbished phones' })
    expect(h.mergeBrief).toHaveBeenLastCalledWith('k1', { businessName: 'Refone', ownerName: 'Asha', city: 'Whitefield, Bangalore', whatTheyDo: 'We sell refurbished phones' }, undefined, { unlimited: undefined, source: 'call' })
  })

  it('never lets a dropped number look saved: it asks again', async () => {
    const r = await addDetails.run(ctx({}, { phone: null }), { contact: { phone: 'this number' } })
    expect(h.mergeBrief).not.toHaveBeenCalled()
    expect(r).toMatchObject({ ok: false, error: 'number_not_saved', say: LINES.en.numberAgain, detail: { dropped: ['phone'] } })
    h.mergeBrief.mockResolvedValue({ building: false, missing: [], design: 'designing' })
    expect(await addDetails.run(ctx({ channel: 'voice' }), { hours: '9-9', contact: { phone: 'abc' } })).toMatchObject({ ok: true, say: LINES.en.numberAgain })
  })
})

describe('getSiteStatus', () => {
  it('reports build state, missing details and what is available', async () => {
    h.getShowcaseById.mockResolvedValue({ status: 'draft' })
    const extra = { build: { state: 'done', builds: 1, builtAt: '2026-11-27T05:00:00Z' }, brief: { whatTheyDo: 'sarees', audience: 'women' } }
    const r = await getSiteStatus.run(ctx({}, { showcase_site_id: 's1', status: 'preview_sent', extra }), {})
    expect(r.data).toMatchObject({
      started: true, siteStatus: 'draft', published: false, claimed: false, previewAvailable: true,
      build: { state: 'done', builds: 1, designed: true },
    })
    expect((r.data!.missing as string[]).includes('whatTheyDo')).toBe(false)
    expect(r.data!.missing).toEqual(expect.arrayContaining(['highlights', 'hours']))
    // Hours the run came with are not missing.
    const given = await getSiteStatus.run(ctx({ job: { context: { facts: { hours: '9-9' } } } }, { showcase_site_id: 's1', extra }), {})
    expect(given.data!.missing).not.toContain('hours')
  })

  it('says a site is live by the site, not by the contact\'s status', async () => {
    h.getShowcaseById.mockResolvedValue(LIVE)
    const c = { showcase_site_id: 's1', status: 'new' }
    expect((await getSiteStatus.run(ctx({}, c), {})).data).toMatchObject({ siteStatus: 'live', published: true, claimed: false, previewAvailable: false })
    h.getShowcaseById.mockResolvedValue({ ...LIVE, status: 'paused' })
    expect((await getSiteStatus.run(ctx({}, c), {})).data).toMatchObject({ siteStatus: 'paused', published: false, previewAvailable: true })
  })

  it('a contact without a site', async () => {
    const r = await getSiteStatus.run(ctx(), {})
    expect(r.data).toMatchObject({ started: false, siteStatus: null, previewAvailable: false, build: { state: 'idle', designed: false } })
  })
})
