import { describe, it, expect } from 'vitest'
import { leftLabel, waStatus, windowInfo } from '@/components/admin/support/window'

const NOW = Date.parse('2026-12-01T10:00:00Z')
const at = (ms: number) => new Date(NOW + ms).toISOString()
const H = 3_600_000

describe('windowInfo', () => {
  it('open with hours left', () => {
    expect(windowInfo(at(5 * H + 20 * 60_000), NOW)).toMatchObject({ open: true, label: 'Window open · 5h left' })
  })
  it('shows minutes under an hour and hours+minutes under three', () => {
    expect(windowInfo(at(40 * 60_000), NOW).label).toBe('Window open · 40m left')
    expect(leftLabel(2 * H + 15 * 60_000)).toBe('2h 15m')
  })
  it('closed when expired or never opened', () => {
    expect(windowInfo(at(-1000), NOW)).toMatchObject({ open: false, label: 'Window closed · templates only' })
    expect(windowInfo(null, NOW).open).toBe(false)
  })
})

describe('waStatus', () => {
  it('says tomorrow when the window ends after midnight on the store clock', () => {
    // 04:00 in India and 23:30 in Berlin; the window ends an hour later.
    const now = Date.parse('2026-12-13T22:30:00Z')
    const ends = new Date(now + H).toISOString()
    expect(waStatus(ends, now).window).not.toMatch(/tomorrow$/)
    expect(waStatus(ends, now, undefined, 'Europe/Berlin').window).toMatch(/^Reply window open until 12:30.*tomorrow$/)
    // As the store's country writes a time.
    expect(waStatus(ends, now, undefined, 'Europe/Berlin', 'DE').window).toBe('Reply window open until 00:30 tomorrow')
  })
})
