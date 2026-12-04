import { describe, it, expect, vi, beforeEach } from 'vitest'

const { query, queryMany } = vi.hoisted(() => ({ query: vi.fn(), queryMany: vi.fn() }))
vi.mock('@/lib/shared/db', () => ({ query, queryMany }))

import { getInboxSettings, saveInboxSettings } from '@/lib/support/inbox-settings'
import { DEFAULT_INBOX_SETTINGS } from '@/lib/support/inbox-types'

const base = { aiEnabled: true, autoReply: false, autoReplyAfterMinutes: 10, threshold: 0.85, hours: null, followUpHours: 48 }
const saved = () => Object.fromEntries(query.mock.calls.map(c => [c[1][0], c[1][1]]))

beforeEach(() => {
  query.mockReset()
  queryMany.mockReset()
})

describe('greeting and away settings', () => {
  it('fall back to the defaults when nothing is stored', async () => {
    queryMany.mockResolvedValue([])
    const s = await getInboxSettings()
    expect(s.greeting).toEqual(DEFAULT_INBOX_SETTINGS.greeting)
    expect(s.away).toEqual(DEFAULT_INBOX_SETTINGS.away)
  })

  it('read stored values and clamp them', async () => {
    queryMany.mockResolvedValue([
      { key: 'wa_greeting_enabled', value: 'true' },
      { key: 'wa_greeting_text', value: 'Welcome back' },
      { key: 'wa_greeting_idle_days', value: '9999' },
      { key: 'wa_away_enabled', value: 'true' },
      { key: 'wa_away_text', value: 'x'.repeat(1500) },
      { key: 'wa_away_cooldown_hours', value: '0' },
    ])
    const s = await getInboxSettings()
    expect(s.greeting).toEqual({ enabled: true, text: 'Welcome back', idleDays: 365 })
    expect(s.away?.enabled).toBe(true)
    expect(s.away?.text).toHaveLength(1000)
    expect(s.away?.cooldownHours).toBe(1)
  })

  it('garbage numbers fall back to the default', async () => {
    queryMany.mockResolvedValue([
      { key: 'wa_greeting_idle_days', value: 'abc' },
      { key: 'wa_away_cooldown_hours', value: '' },
    ])
    const s = await getInboxSettings()
    expect(s.greeting?.idleDays).toBe(14)
    expect(s.away?.cooldownHours).toBe(12)
  })

  it('save writes the six keys, clamped and trimmed', async () => {
    queryMany.mockResolvedValue([])
    await saveInboxSettings({ ...base, greeting: { enabled: true, text: '  Hi again  ', idleDays: 0 }, away: { enabled: true, text: 'Back at 9', cooldownHours: 500 } })
    expect(saved()).toMatchObject({
      wa_greeting_enabled: 'true',
      wa_greeting_text: 'Hi again',
      wa_greeting_idle_days: '1',
      wa_away_enabled: 'true',
      wa_away_text: 'Back at 9',
      wa_away_cooldown_hours: '168',
    })
  })

  it('save with them omitted leaves the stored values untouched', async () => {
    queryMany.mockResolvedValue([])
    await saveInboxSettings(base)
    expect(Object.keys(saved()).filter(k => k.startsWith('wa_greeting') || k.startsWith('wa_away'))).toEqual([])
  })

  it('saving only one of the two leaves the other alone', async () => {
    queryMany.mockResolvedValue([])
    await saveInboxSettings({ ...base, away: { enabled: false, text: '', cooldownHours: 12 } })
    const keys = Object.keys(saved())
    expect(keys.some(k => k.startsWith('wa_away'))).toBe(true)
    expect(keys.some(k => k.startsWith('wa_greeting'))).toBe(false)
  })

  it('round-trips through the store', async () => {
    const store = new Map<string, string>()
    query.mockImplementation(async (_sql: string, [k, v]: [string, string]) => void store.set(k, v))
    queryMany.mockImplementation(async () => [...store].map(([key, value]) => ({ key, value })))
    const out = await saveInboxSettings({ ...base, greeting: { enabled: true, text: 'Hello', idleDays: 30 }, away: { enabled: true, text: 'Closed', cooldownHours: 6 } })
    expect(out.greeting).toEqual({ enabled: true, text: 'Hello', idleDays: 30 })
    expect(out.away).toEqual({ enabled: true, text: 'Closed', cooldownHours: 6 })
  })
})
