import { describe, it, expect, vi, beforeEach } from 'vitest'

const h = vi.hoisted(() => ({ query: vi.fn() }))
vi.mock('@controller/lib/outreach/db', () => ({ outreachPool: () => ({ query: h.query }) }))

import { hadAnsweredCall, loadCallContext, readVoiceSettings, recordAgentRef } from '@controller/lib/outreach/session'

// The session itself (buildVoiceSession) is tested with the runtime: tests/lib/outreach/agent/runtime.test.ts.

let settings: { key: string; value: unknown }[]

beforeEach(() => {
  vi.clearAllMocks()
  settings = []
  h.query.mockImplementation(async (sql: string) => {
    if (sql.startsWith('SELECT key, value FROM platform_provider_settings')) return { rows: settings }
    if (sql.startsWith('SELECT * FROM outreach_calls')) return { rows: [{ id: 'c1', contact_id: 'k1' }] }
    if (sql.startsWith('SELECT * FROM outreach_contacts')) return { rows: [{ id: 'k1' }] }
    if (sql.startsWith('SELECT 1 FROM outreach_calls')) return { rows: [{}] }
    return { rows: [] }
  })
})

describe('loadCallContext', () => {
  it('returns the call with its contact, null when either is missing', async () => {
    expect(await loadCallContext('c1')).toEqual({ call: { id: 'c1', contact_id: 'k1' }, contact: { id: 'k1' } })
    h.query.mockResolvedValue({ rows: [] })
    expect(await loadCallContext('c1')).toBeNull()
  })
})

describe('readVoiceSettings / hadAnsweredCall', () => {
  it('reads the provider, defaulting to exotel', async () => {
    settings = [{ key: 'voice_provider', value: 'twilio_test' }]
    expect((await readVoiceSettings()).provider).toBe('twilio_test')
    settings = [{ key: 'voice_provider', value: 'bogus' }]
    expect((await readVoiceSettings()).provider).toBe('exotel')
  })

  it('knows whether an earlier call was answered, optionally leaving one call out', async () => {
    expect(await hadAnsweredCall('k1')).toBe(true)
    expect(h.query.mock.calls.at(-1)![1]).toEqual(['k1', null])
    h.query.mockResolvedValue({ rows: [] })
    expect(await hadAnsweredCall('k1', 'c1')).toBe(false)
    expect(h.query.mock.calls.at(-1)![1]).toEqual(['k1', 'c1'])
  })
})

describe('recordAgentRef', () => {
  it('keeps the skill ref on the call, skips an empty one and never throws', async () => {
    await recordAgentRef('c1', 'showcase-offer/2026-12-09.1')
    expect(h.query).toHaveBeenCalledWith(expect.stringContaining('UPDATE outreach_calls SET agent_ref = $2'), ['c1', 'showcase-offer/2026-12-09.1'])
    h.query.mockClear()
    await recordAgentRef('c1', '')
    expect(h.query).not.toHaveBeenCalled()
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    h.query.mockRejectedValueOnce(new Error('db down'))
    await expect(recordAgentRef('c1', 'x')).resolves.toBeUndefined()
  })
})
