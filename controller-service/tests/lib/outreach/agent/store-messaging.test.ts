import { beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({ query: vi.fn(), consent: vi.fn() }))
vi.mock('@controller/lib/outreach/db', () => ({ outreachPool: () => ({ query: (...a: unknown[]) => h.query(...a) }) }))
vi.mock('@controller/lib/outreach/events', () => ({ recordEvent: vi.fn() }))
vi.mock('@controller/lib/outreach/whatsapp', () => ({ captureMode: () => false, windowOpen: () => true }))
vi.mock('@controller/lib/outreach/agent/store/consent', () => ({ shopperConsent: (...a: unknown[]) => h.consent(...a) }))
vi.mock('@controller/lib/outreach/agent/store/context', () => ({ withFlagshipStore: (fn: () => unknown) => fn() }))
vi.mock('@/lib/shared/send-by-template', () => ({ sendByTemplate: vi.fn() }))
vi.mock('@/lib/shared/whatsapp', () => ({ sendWhatsAppDirect: vi.fn() }))
vi.mock('@jeffi/i18n', () => ({ resolveRecipientLocale: () => 'en' }))

import { sendGate } from '@controller/lib/outreach/agent/store/messaging'

const SHOPPER = { id: 'c1', phone: '+919876543210', kind: 'shopper', dnd_status: 'clear', consent_whatsapp_at: null }
const JOB = { skill_id: 'sk1', skill_version_id: null }
// A promotional job; another contact of the number carries the DND mark when `dnd`.
const db = (dnd: boolean) => h.query.mockImplementation(async (sql: string) => ({ rows: sql.includes("dnd_status = 'dnd'") ? (dnd ? [{}] : []) : [{ purpose: 'promotional' }] }))

beforeEach(() => {
  h.query.mockReset()
  h.consent.mockResolvedValue({ userId: null, marketingOptOut: false, whatsappOptIn: false })
})

describe('sendGate', () => {
  it('a promotional SMS stops when any contact of the number carries the DND mark, as calls do', async () => {
    db(true)
    expect(await sendGate(SHOPPER as never, JOB as never, 'sms')).toBe('dnd')
    expect(h.query.mock.calls.find(([sql]) => String(sql).includes("dnd_status = 'dnd'"))?.[1]).toEqual(['+919876543210'])
    db(false)
    expect(await sendGate(SHOPPER as never, JOB as never, 'sms')).toBeNull()
    // An order update (no job) is not held back by DND.
    db(true)
    expect(await sendGate(SHOPPER as never, null, 'sms')).toBeNull()
  })
})
