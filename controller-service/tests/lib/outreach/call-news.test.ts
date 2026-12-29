import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({ query: vi.fn(), inject: vi.fn(), carry: vi.fn() }))
vi.mock('@controller/lib/outreach/db', () => ({ outreachPool: () => ({ query: h.query }) }))
vi.mock('@controller/lib/outreach/voice-client', () => ({ injectChange: h.inject, voiceServiceUrl: () => process.env.VOICE_SERVICE_URL ?? null, callSimulatorOn: () => false }))

import { WAITS_MS, carryChange, changeNews } from '@controller/lib/outreach/call-news'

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

beforeEach(() => {
  vi.clearAllMocks()
  vi.stubEnv('VOICE_SERVICE_URL', 'http://voice:8080')
  h.inject.mockResolvedValue(true)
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

describe('recordEvent', () => {
  it('passes a change to their site on to the call, and nothing else', async () => {
    vi.resetModules()
    vi.doMock('@controller/lib/outreach/call-news', () => ({ carryChange: h.carry }))
    h.query.mockResolvedValue({ rows: [] })
    const { recordEvent } = await import('@controller/lib/outreach/events')
    await recordEvent('k1', 'change_applied', { data: asked, actor: 'build' })
    await recordEvent('k1', 'published', { data: {} })
    await recordEvent(null, 'change_applied', { data: asked })
    await vi.waitFor(() => expect(h.carry).toHaveBeenCalledTimes(1))
    expect(h.carry).toHaveBeenCalledWith('k1', 'change_applied', asked)
    vi.stubEnv('VOICE_SERVICE_URL', '')
    await recordEvent('k1', 'change_applied', { data: asked })
    await new Promise(r => setTimeout(r, 20))
    expect(h.carry).toHaveBeenCalledTimes(1)
    vi.doUnmock('@controller/lib/outreach/call-news')
  })
})
