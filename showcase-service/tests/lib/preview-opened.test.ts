import { describe, it, expect, vi, beforeEach } from 'vitest'
import { COUNTRIES } from '@jeffi/i18n'

const h = vi.hoisted(() => ({ query: vi.fn(async () => ({ rows: [], rowCount: 1 })) }))
vi.mock('@/lib/tenant-registry', () => ({ controlPlanePool: () => ({ query: h.query }) }))

import { isFetcher, recordPreviewOpened } from '@showcase/lib/preview-opened'

const PHONE = 'Mozilla/5.0 (Linux; Android 14; SM-A146B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36'
const SITE = '6f0f1c52-1b7e-4a39-9a4f-0d6c0b7c2d11'

describe('an opened preview link', () => {
  beforeEach(() => h.query.mockClear())

  it('is no one opening it when a program fetches it for a preview card', () => {
    for (const ua of ['WhatsApp/2.24.25.78 A', 'facebookexternalhit/1.1', 'TelegramBot (like TwitterBot)', 'Slackbot-LinkExpanding 1.0', '', null]) expect(isFetcher(ua), String(ua)).toBe(true)
    expect(isFetcher(PHONE)).toBe(false)
    expect(isFetcher('Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1')).toBe(false)
  })

  it('counts once a day for the lead whose site it is, by the outreach program’s clock', async () => {
    await recordPreviewOpened(SITE, PHONE)
    expect(h.query).toHaveBeenCalledTimes(1)
    const [sql, params] = h.query.mock.calls[0] as unknown as [string, unknown[]]
    expect(sql).toMatch(/INSERT INTO outreach_events \(contact_id, kind, data, actor\)/)
    expect(sql).toMatch(/WHERE c\.showcase_site_id = \$1/)
    expect(sql).toMatch(/NOT EXISTS .*kind = 'preview_opened'/s)
    expect(params).toEqual([SITE, COUNTRIES.IN.timeZones[0]])
  })

  it('writes nothing for WhatsApp’s own fetch of the link', async () => {
    await recordPreviewOpened(SITE, 'WhatsApp/2.24.25.78 i')
    expect(h.query).not.toHaveBeenCalled()
  })
})
