import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({
  query: vi.fn(), inject: vi.fn(), carry: vi.fn(), after: vi.fn(), send: vi.fn(), draft: vi.fn(), site: vi.fn(), notify: vi.fn(), quota: vi.fn(), suppressed: vi.fn(), program: vi.fn(), advance: vi.fn(),
  contact: {} as Record<string, unknown>, lock: Promise.resolve() as Promise<unknown>,
}))
vi.mock('@controller/lib/outreach/db', () => ({ outreachPool: () => ({ query: h.query }) }))
vi.mock('@controller/lib/outreach/voice-client', () => ({ injectChange: h.inject, voiceServiceUrl: () => process.env.VOICE_SERVICE_URL ?? null, callSimulatorOn: () => false }))
// The contact's row lock: one at a time, as SELECT ... FOR UPDATE.
vi.mock('@controller/lib/outreach/build/state', () => ({
  withContact: (_id: string, fn: (c: unknown, tx: unknown) => Promise<unknown>) => {
    const run = h.lock.then(() => fn(h.contact, { query: h.query }))
    h.lock = run.catch(() => {})
    return run
  },
}))
vi.mock('@controller/lib/outreach/suppress', () => ({ isSuppressed: h.suppressed }))
vi.mock('@controller/lib/outreach/program-state', () => ({ getProgramState: h.program }))
vi.mock('@controller/lib/outreach/agent/runtime', () => ({ settingsProgram: () => 'showcase-offer' }))
vi.mock('@controller/lib/outreach/agent/guards', async orig => ({ ...(await orig<typeof import('@controller/lib/outreach/agent/guards')>()), sendQuota: h.quota }))
vi.mock('@controller/lib/outreach/agent/tools/common', () => ({ advance: h.advance, liveUrlOf: (s: { slug: string } | null) => (s ? `https://site-${s.slug}.example.in` : null) }))
vi.mock('@controller/lib/outreach/build', () => ({ startDraft: h.draft }))
vi.mock('@controller/lib/outreach/build/publish-links', () => ({ sendTemplate: h.send }))
vi.mock('@/lib/showcase/store', () => ({ getShowcaseById: h.site }))
vi.mock('@/lib/shared/admin-notify', () => ({ createAdminNotification: h.notify }))

import { END_WAITS_MS, WAITS_MS, afterCall, carryChange, changeNews } from '@controller/lib/outreach/call-news'

const CALL = '11111111-1111-4111-8111-111111111111'
const asked = { change_id: 'w1', asked: 'make the name bigger' }
const noWait = async () => {}
// The live call, and whether the event can be seen yet: `seen` answers each check in turn.
function db({ call = CALL as string | null, seen = [true] as boolean[] } = {}) {
  let checks = 0
  h.query.mockImplementation(async (sql: string) => {
    if (sql.includes('FROM outreach_calls')) return { rows: call ? [{ id: call }] : [] }
    if (sql.includes('FROM outreach_events')) return { rows: seen[Math.min(checks++, seen.length - 1)] ? [{}] : [] }
    return { rows: [] }
  })
}

const lead = { id: 'k1', phone: '+919876543210', business_name: 'Example Tailors', owner_name: null, status: 'preview_sent', language: 'en', opted_out_at: null, showcase_site_id: 's1', extra: {} }
const done = { change_id: 'w1', asked: 'make the name bigger', took: 70 }
const failed = { change_id: 'w2', asked: 'add a photo of the shop front', reason: 'the design engine is down.' }
type Ends = { live: boolean; why: string | null }[]
// The call the change was asked on (on or over), how it ends while watched, and the events recorded meanwhile.
function world({ onCall = true, live = false, ends = [{ live: true, why: null }] as Ends } = {}) {
  const events: { kind: string; callId: string | null; data: Record<string, unknown> }[] = []
  let polls = 0
  h.query.mockImplementation(async (sql: string, p: unknown[] = []) => {
    if (sql.startsWith('INSERT INTO outreach_events')) return (events.push({ kind: String(p[2]), callId: (p[1] as string | null) ?? null, data: JSON.parse(String(p[3])) }), { rows: [] })
    if (sql.includes("kind = 'change_requested'")) return { rows: onCall ? [{ id: CALL, language: 'ta', live }] : [] }
    if (sql.includes("kind = 'call_ended'")) return { rows: [ends[Math.min(polls++, ends.length - 1)]] }
    // Its end landed, and whether it went on after the call already.
    if (sql.includes('ANY($2)')) return { rows: [{ kind: (p[1] as string[])[0] }, ...events.filter(e => e.kind === 'change_after_call' && e.data.change_id === p[2]).map(e => ({ kind: e.kind }))] }
    return { rows: [] }
  })
  return events
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.stubEnv('VOICE_SERVICE_URL', 'http://voice:8080')
  h.inject.mockResolvedValue(true)
  h.contact = { ...lead }
  h.suppressed.mockResolvedValue(false)
  h.program.mockResolvedValue({ enabled: true, test_numbers: [] })
  h.quota.mockResolvedValue(null)
  h.site.mockResolvedValue({ slug: 'example-tailors', status: 'draft' })
  h.draft.mockResolvedValue({ siteId: 's1', previewUrl: 'https://site-x/preview?t=fresh' })
  h.send.mockResolvedValue({ ok: true, mode: 'captured', messageId: 'm1', providerMessageId: null })
  h.notify.mockResolvedValue(true)
  h.advance.mockResolvedValue('preview_sent')
})
afterEach(() => vi.unstubAllEnvs())

describe('changeNews', () => {
  it('carries what the call needs of each change, in voice-service\'s words', () => {
    expect(changeNews('change_requested', asked)).toEqual({ event: 'change_requested', changeId: 'w1', asked: 'make the name bigger' })
    expect(changeNews('change_started', { ...asked, what: 'look', label: ' the colours ', seconds: 3.4 })).toEqual({ event: 'change_started', changeId: 'w1', asked: 'make the name bigger', what: 'look', label: 'the colours', seconds: 3 })
    expect(changeNews('change_applied', { change_id: 'w1', took: 12, partly: true })).toEqual({ event: 'change_applied', changeId: 'w1', took: 12, partly: true })
    expect(changeNews('change_failed', { change_id: 'w1', reason: 'the site AI is down', took: -1, partly: 'yes' })).toEqual({ event: 'change_failed', changeId: 'w1', reason: 'the site AI is down' })
  })

  it('carries nothing else, and no change without its id', () => {
    expect(changeNews('details_left_out', asked)).toBeNull()
    expect(changeNews('change_applied', { asked: 'x' })).toBeNull()
    expect(changeNews('change_applied', null)).toBeNull()
  })
})

describe('carryChange', () => {
  it('tells the call they are on once the event can be seen', async () => {
    db()
    expect(await carryChange('k1', 'change_started', { ...asked, what: 'look', label: 'the colours', seconds: 3 }, noWait)).toBe(true)
    expect(h.inject).toHaveBeenCalledWith(CALL, { event: 'change_started', changeId: 'w1', asked: 'make the name bigger', what: 'look', label: 'the colours', seconds: 3 })
  })

  it('waits for a build\'s transaction to commit, and says nothing of a change that never did', async () => {
    const waits: number[] = []
    db({ seen: [false, false, true] })
    expect(await carryChange('k1', 'change_applied', asked, async ms => waits.push(ms))).toBe(true)
    expect(waits).toEqual(WAITS_MS.slice(1, 3))
    h.inject.mockClear()
    db({ seen: [false] })
    expect(await carryChange('k1', 'change_applied', asked, noWait)).toBe(false)
    expect(h.inject).not.toHaveBeenCalled()
  })

  it('tells nothing without a live call, a voice-service or a change, and never throws', async () => {
    db({ call: null })
    expect(await carryChange('k1', 'change_applied', asked, noWait)).toBe(false)
    vi.stubEnv('VOICE_SERVICE_URL', '')
    db()
    expect(await carryChange('k1', 'change_applied', asked, noWait)).toBe(false)
    vi.stubEnv('VOICE_SERVICE_URL', 'http://voice:8080')
    expect(await carryChange('k1', 'published', asked, noWait)).toBe(false)
    h.query.mockRejectedValue(new Error('db down'))
    expect(await carryChange('k1', 'change_applied', asked, noWait)).toBe(false)
    expect(h.inject).not.toHaveBeenCalled()
  })

  it('tells one contact\'s changes in the order they happened, even when the first waits', async () => {
    let release!: () => void
    const slow = new Promise<void>(r => (release = r))
    db({ seen: [false, true] })
    const started = carryChange('k1', 'change_started', asked, () => slow)
    const applied = carryChange('k1', 'change_applied', asked, noWait)
    await Promise.resolve()
    expect(h.inject).not.toHaveBeenCalled()
    release()
    await Promise.all([started, applied])
    expect(h.inject.mock.calls.map(c => c[1].event)).toEqual(['change_started', 'change_applied'])
  })
})

describe('afterCall', () => {
  it('lands after the call: the site link goes out again on WhatsApp, once, though it went out on the call and the event comes again', async () => {
    const events = world()
    const both = await Promise.all([afterCall('k1', 'change_applied', done, noWait), afterCall('k1', 'change_applied', done, noWait)])
    expect(both.filter(Boolean)).toEqual(['link'])
    expect(await afterCall('k1', 'change_applied', done, noWait)).toBeNull()
    expect(h.draft).toHaveBeenCalledWith('k1', { businessName: 'Example Tailors', language: 'ta' })
    expect(h.send).toHaveBeenCalledTimes(1)
    expect(h.send).toHaveBeenCalledWith('k1', { template: 'preview_ready', url: 'https://site-x/preview?t=fresh', language: 'ta', actor: 'build', callId: CALL })
    expect(h.advance).toHaveBeenCalledWith('k1', 'preview_sent', CALL, undefined, 'build')
    expect(events).toEqual([{ kind: 'change_after_call', callId: CALL, data: { change_id: 'w1', outcome: 'change_applied', asked: 'make the name bigger' } }])
    // A live site: its own address, in the live template.
    h.site.mockResolvedValue({ slug: 'example-tailors', status: 'live' })
    expect(await afterCall('k1', 'change_applied', { ...done, change_id: 'w3' }, noWait)).toBe('link')
    expect(h.send).toHaveBeenLastCalledWith('k1', { template: 'site_live', url: 'https://site-example-tailors.example.in', language: 'ta', actor: 'build', callId: CALL })
    expect(h.draft).toHaveBeenCalledTimes(1)
  })

  it('lands while they are still on the call: told there and nothing more, unless the call ends behind the "needs longer" line', async () => {
    const waits: number[] = []
    const on = world({ live: true })
    expect(await afterCall('k1', 'change_applied', done, async ms => waits.push(ms))).toBeNull()
    expect(waits).toEqual(END_WAITS_MS)
    const hungUp = world({ live: true, ends: [{ live: true, why: null }, { live: false, why: 'caller_hangup' }] })
    expect(await afterCall('k1', 'change_failed', failed, noWait)).toBeNull()
    expect(h.send).not.toHaveBeenCalled()
    expect(h.notify).not.toHaveBeenCalled()
    expect([...on, ...hungUp]).toEqual([])
    // That line promised the WhatsApp, and an end that lands while it is said is never told.
    world({ live: true, ends: [{ live: true, why: null }, { live: false, why: null }, { live: false, why: 'work_slow' }] })
    expect(await afterCall('k1', 'change_applied', done, noWait)).toBe('link')
    expect(h.send).toHaveBeenCalledTimes(1)
  })

  it('fails after the call: the team is told, with the business and the wish, once', async () => {
    const events = world()
    expect(await afterCall('k1', 'change_failed', failed, noWait)).toBe('team')
    expect(await afterCall('k1', 'change_failed', failed, noWait)).toBeNull()
    expect(h.notify).toHaveBeenCalledTimes(1)
    expect(h.notify).toHaveBeenCalledWith({
      type: 'outreach_change_failed',
      category: 'support',
      title: 'Change failed after a call: Example Tailors',
      message: 'They asked for "add a photo of the shop front" on the call, and it could not be made: the design engine is down. They are waiting for the finished page.',
      link: `/outreach/calls/${CALL}`,
      entityType: 'outreach_change',
      entityId: 'w2',
      severity: 'warning',
    })
    expect(h.send).not.toHaveBeenCalled()
    expect(events.map(e => e.kind)).toEqual(['change_after_call'])
  })

  it('an opted-out or suppressed contact gets nothing, nor does a change asked on WhatsApp', async () => {
    const events = world()
    for (const c of [{ opted_out_at: '2026-12-29T09:00:00Z' }, { status: 'opted_out' }, { status: 'suppressed' }]) {
      h.contact = { ...lead, ...c }
      expect(await afterCall('k1', 'change_applied', done, noWait)).toBeNull()
      expect(await afterCall('k1', 'change_failed', failed, noWait)).toBeNull()
    }
    h.contact = { ...lead }
    h.suppressed.mockResolvedValue(true)
    expect(await afterCall('k1', 'change_applied', done, noWait)).toBeNull()
    expect(h.suppressed).toHaveBeenCalledWith('+919876543210')
    h.suppressed.mockResolvedValue(false)
    const none = world({ onCall: false })
    expect(await afterCall('k1', 'change_applied', done, noWait)).toBeNull()
    expect(await afterCall('k1', 'change_started', done, noWait)).toBeNull()
    expect(h.send).not.toHaveBeenCalled()
    expect(h.notify).not.toHaveBeenCalled()
    expect(h.draft).not.toHaveBeenCalled()
    expect([...events, ...none]).toEqual([])
  })

  it('somebody who said no after asking for a change gets no link, and the team no bell', async () => {
    const events = world()
    h.contact = { ...lead, status: 'not_interested' }
    expect(await afterCall('k1', 'change_applied', done, noWait)).toBeNull()
    expect(await afterCall('k1', 'change_failed', failed, noWait)).toBeNull()
    expect(h.send).not.toHaveBeenCalled()
    expect(h.notify).not.toHaveBeenCalled()
    expect(h.draft).not.toHaveBeenCalled()
    expect(events).toEqual([])
  })

  it('keeps a link that may not go on the timeline: the program off, the templates spent, WhatsApp refused; a test number goes', async () => {
    const events = world()
    h.program.mockResolvedValue({ enabled: false, test_numbers: [] })
    expect(await afterCall('k1', 'change_applied', done, noWait)).toBeNull()
    h.program.mockResolvedValue({ enabled: true, test_numbers: [] })
    h.quota.mockResolvedValue('template_limit')
    expect(await afterCall('k1', 'change_applied', { ...done, change_id: 'w4' }, noWait)).toBeNull()
    h.quota.mockResolvedValue(null)
    h.send.mockResolvedValueOnce({ ok: false, reason: 'no_consent' })
    expect(await afterCall('k1', 'change_applied', { ...done, change_id: 'w5' }, noWait)).toBeNull()
    expect(events.filter(e => e.kind === 'change_link_held').map(e => e.data)).toEqual([
      { change_id: 'w1', reason: 'program_disabled' },
      { change_id: 'w4', reason: 'template_limit' },
      { change_id: 'w5', reason: 'no_consent' },
    ])
    h.program.mockResolvedValue({ enabled: false, test_numbers: ['+919876543210'] })
    h.quota.mockResolvedValue('template_limit')
    expect(await afterCall('k1', 'change_applied', { ...done, change_id: 'w6' }, noWait)).toBe('link')
    expect(h.send).toHaveBeenCalledTimes(2)
  })
})

describe('recordEvent', () => {
  it('passes a change to their site on to the call, and its end to what follows the call; nothing else', async () => {
    vi.resetModules()
    vi.doMock('@controller/lib/outreach/call-news', () => ({ carryChange: h.carry, afterCall: h.after }))
    h.query.mockResolvedValue({ rows: [] })
    const { recordEvent } = await import('@controller/lib/outreach/events')
    await recordEvent('k1', 'change_applied', { data: asked, actor: 'build' })
    await recordEvent('k1', 'published', { data: {} })
    await recordEvent(null, 'change_applied', { data: asked })
    await vi.waitFor(() => expect(h.carry).toHaveBeenCalledTimes(1))
    expect(h.carry).toHaveBeenCalledWith('k1', 'change_applied', asked)
    expect(h.after).toHaveBeenCalledTimes(1)
    expect(h.after).toHaveBeenCalledWith('k1', 'change_applied', asked)
    vi.stubEnv('VOICE_SERVICE_URL', '')
    await recordEvent('k1', 'change_applied', { data: asked })
    await new Promise(r => setTimeout(r, 20))
    expect(h.carry).toHaveBeenCalledTimes(1)
    expect(h.after).toHaveBeenCalledTimes(1)
    vi.doUnmock('@controller/lib/outreach/call-news')
  })
})
