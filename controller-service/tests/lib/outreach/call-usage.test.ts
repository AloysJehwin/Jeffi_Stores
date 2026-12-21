// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest'

const h = vi.hoisted(() => ({ query: vi.fn(), cost: vi.fn() }))
vi.mock('@controller/lib/outreach/db', () => ({ outreachPool: () => ({ query: h.query }) }))
vi.mock('@/lib/ai/billing', () => ({ costOfUnits: h.cost }))

import { readUsage, recordCallUsage, usageParts } from '@controller/lib/outreach/call-usage'

const LIVE = {
  provider: 'google',
  model: 'gemini-live-1',
  units: [
    { capability: 'text', type: 'token_1k_in', qty: 1.2 },
    { capability: 'text', type: 'token_1k_out', qty: 0.3 },
    { capability: 'audio', type: 'audio_minute', qty: 2 },
    { capability: 'audio', type: 'audio_minute', qty: 1.5, model: 'gemini-live-1:output' },
  ],
  costInr: 4.1,
}

beforeEach(() => {
  vi.clearAllMocks()
  h.query.mockResolvedValue({ rows: [] })
})

describe('readUsage with a Gemini Live part', () => {
  it('keeps the live units, each with its own model when it has one', () => {
    expect(readUsage({ live: LIVE })).toEqual({ live: LIVE })
  })

  it('drops units the price list cannot price and a live part with none left', () => {
    const u = readUsage({
      live: { provider: 'google', model: 'gemini-live-1', units: [{ capability: 'video', type: 'video_second', qty: 1 }, { capability: 'audio', type: 'token_1k_in', qty: 1 }, { capability: 'text', type: 'token_1k_in', qty: 0 }, null, 'x', { capability: 'text', type: 'token_1k_out', qty: 0.5 }] },
    })
    expect(u).toEqual({ live: { provider: 'google', model: 'gemini-live-1', units: [{ capability: 'text', type: 'token_1k_out', qty: 0.5 }], costInr: 0 } })
    expect(readUsage({ live: { provider: 'google', units: [{ capability: 'text', type: 'token_1k_in', qty: -1 }] } })).toBeNull()
    expect(readUsage({ live: { units: 'nope' } })).toBeNull()
  })

  it('defaults the provider to google', () => {
    expect(readUsage({ live: { units: [{ capability: 'audio', type: 'audio_minute', qty: 1 }] } })?.live).toMatchObject({ provider: 'google', model: '*' })
  })
})

describe('usageParts with a Gemini Live part', () => {
  it('gives one part per capability, keeping a unit’s own model', () => {
    expect(usageParts(readUsage({ live: LIVE })!)).toEqual([
      { capability: 'text', provider: 'google', model: 'gemini-live-1', units: [{ type: 'token_1k_in', qty: 1.2 }, { type: 'token_1k_out', qty: 0.3 }] },
      { capability: 'audio', provider: 'google', model: 'gemini-live-1', units: [{ type: 'audio_minute', qty: 2 }, { type: 'audio_minute', qty: 1.5, model: 'gemini-live-1:output' }] },
    ])
  })

  it('leaves the pipeline parts as they were', () => {
    const parts = usageParts(readUsage({ llm: { provider: 'anthropic', model: 'claude-haiku-5-5', input: 1000, output: 200 }, stt: { seconds: 90 }, tts: { chars: 500 } })!)
    expect(parts.map(p => [p.capability, p.provider, p.units.map(u => u.type)])).toEqual([
      ['text', 'anthropic', ['token_1k_in', 'token_1k_out']],
      ['audio', 'sarvam', ['audio_minute']],
      ['audio', 'sarvam', ['tts_1k_chars']],
    ])
  })
})

describe('recordCallUsage with a Gemini Live part', () => {
  it('prices each part from the price list and logs it to ai_usage', async () => {
    h.cost.mockImplementation(async (capability: string) => (capability === 'text' ? 0.2 : 3.3))
    const paise = await recordCallUsage({ id: 'call1', contact_id: 'k1' }, { live: LIVE }, 4)
    expect(paise).toBe(350)
    expect(h.cost).toHaveBeenCalledWith('audio', 'google', 'gemini-live-1', [{ type: 'audio_minute', qty: 2 }, { type: 'audio_minute', qty: 1.5, model: 'gemini-live-1:output' }])
    const update = h.query.mock.calls.find(c => String(c[0]).includes('UPDATE outreach_calls'))!
    expect(JSON.parse(update[1][1])).toEqual({ live: LIVE })
    const logged = h.query.mock.calls.filter(c => String(c[0]).includes('INSERT INTO ai_usage'))
    expect(logged.map(c => [c[1][0], c[1][1], c[1][2]])).toEqual([['text', 'google', 'gemini-live-1'], ['audio', 'google', 'gemini-live-1']])
    expect(JSON.parse(logged[1][1][3])).toContainEqual({ type: 'audio_minute', qty: 1.5, model: 'gemini-live-1:output' })
  })
})
