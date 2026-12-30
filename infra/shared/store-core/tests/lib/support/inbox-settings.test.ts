import { describe, it, expect, vi, beforeEach } from 'vitest'

const { query, queryMany } = vi.hoisted(() => ({ query: vi.fn(), queryMany: vi.fn() }))
vi.mock('@/lib/shared/db', () => ({ query, queryMany }))

import { getInboxSettings, saveInboxSettings, withinHours } from '@/lib/support/inbox-settings'
import { DEFAULT_INBOX_SETTINGS } from '@/lib/support/inbox-types'

// 2026-12-01 is a Tuesday; IST = UTC + 5:30.
const ist = (hhmm: string, day = '2026-12-01') => new Date(`${day}T${hhmm}:00+05:30`)

describe('inbox settings', () => {
  beforeEach(() => {
    query.mockReset()
    queryMany.mockReset()
  })

  it('defaults to auto-reply off when nothing is saved', async () => {
    queryMany.mockResolvedValue([])
    expect(await getInboxSettings()).toEqual(DEFAULT_INBOX_SETTINGS)
  })

  it('reads and clamps saved values', async () => {
    queryMany.mockResolvedValue([
      { key: 'wa_ai_enabled', value: 'false' },
      { key: 'wa_ai_auto_reply', value: 'true' },
      { key: 'wa_ai_auto_reply_after_minutes', value: '5000' },
      { key: 'wa_ai_auto_reply_threshold', value: '1.5' },
      { key: 'wa_ai_business_hours', value: 'null' },
      { key: 'wa_ai_followup_hours', value: '0' },
    ])
    expect(await getInboxSettings()).toMatchObject({ aiEnabled: false, autoReply: true, autoReplyAfterMinutes: 1440, threshold: 0.99, hours: null, followUpHours: 0 })
  })

  it('saves every key', async () => {
    queryMany.mockResolvedValue([])
    await saveInboxSettings({ aiEnabled: true, autoReply: true, autoReplyAfterMinutes: 30, threshold: 0.9, hours: { days: [1], start: '10:00', end: '18:00' }, followUpHours: 24 })
    const saved = Object.fromEntries(query.mock.calls.map(c => c[1]))
    expect(Object.keys(saved).some(k => k.startsWith('wa_greeting') || k.startsWith('wa_away'))).toBe(false)
    expect(saved).toEqual({
      wa_ai_enabled: 'true',
      wa_ai_auto_reply: 'true',
      wa_ai_auto_reply_after_minutes: '30',
      wa_ai_auto_reply_threshold: '0.9',
      wa_ai_business_hours: JSON.stringify({ days: [1], start: '10:00', end: '18:00' }),
      wa_ai_followup_hours: '24',
    })
  })

  it('checks business hours in IST', () => {
    const hours = { days: [1, 2, 3, 4, 5, 6], start: '09:00', end: '20:00' }
    expect(withinHours(hours, ist('09:00'))).toBe(true)
    expect(withinHours(hours, ist('19:59'))).toBe(true)
    expect(withinHours(hours, ist('20:00'))).toBe(false)
    expect(withinHours(hours, ist('08:59'))).toBe(false)
    expect(withinHours(hours, ist('12:00', '2026-11-29'))).toBe(false) // Sunday
    expect(withinHours({ days: [2], start: '22:00', end: '06:00' }, ist('23:30'))).toBe(true)
    expect(withinHours(null, ist('03:00'))).toBe(true)
  })
})
