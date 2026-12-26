import { describe, it, expect, vi, beforeEach } from 'vitest'

// An Optional store's closing day (lib/billing/closing.ts). SQL is answered by fragment and recorded.

const st = vi.hoisted(() => ({ store: null as { closes_at: Date | null } | null, lines: [] as any[], calls: [] as { sql: string; params: any[] }[] }))
const query = vi.hoisted(() =>
  vi.fn(async (sql: string, params: any[] = []) => {
    st.calls.push({ sql, params })
    if (sql.includes('SELECT closes_at')) return { rows: st.store ? [st.store] : [] }
    if (sql.includes('FROM owner_tenants')) return { rows: [{ email: 'o@x.in', name: 'Owner', slug: 'acme', store: 'Acme <Tools>' }] }
    if (sql.includes('SET closes_at = NULL')) return { rows: [], rowCount: st.store?.closes_at ? 1 : 0 }
    return { rows: [], rowCount: 0 }
  })
)
vi.mock('@/lib/tenant-registry', () => ({ controlPlanePool: () => ({ query }) }))
vi.mock('@/lib/billing/ad-free', () => ({ AD_FREE_PRICE_INR: 500 }))
vi.mock('@/lib/billing/messaging-addon', () => ({ getMessagingAddonPricing: vi.fn() }))
vi.mock('@controller/lib/billing/lines', async () => ({ ...(await vi.importActual<any>('@controller/lib/billing/lines')), listLines: vi.fn(async () => st.lines) }))
const closeStoreLines = vi.hoisted(() => vi.fn())
vi.mock('@controller/lib/billing/subscription', () => ({ closeStoreLines }))
const sendBillingEmail = vi.hoisted(() => vi.fn())
vi.mock('@/lib/shared/ecom-emails', () => ({ sendBillingEmail }))

import { CLOSING_DAYS, keepStore, scheduleClosing } from '@controller/lib/billing/closing'
import { DAY, T, iso, line } from './fixtures'

const PAYER = { email: 'o@x.in', name: 'Owner' }
const NOW = Date.parse('2026-12-25T06:00:00Z')
const saved = () => st.calls.find(c => c.sql.includes('SET closes_at = $2'))?.params[1]

beforeEach(() => {
  vi.clearAllMocks()
  vi.useFakeTimers({ now: NOW, toFake: ['Date'] })
  st.store = { closes_at: null }
  st.lines = []
  st.calls = []
})

describe('scheduleClosing', () => {
  it('sets the day a week ahead and writes to the owner', async () => {
    const closesAt = iso(NOW + CLOSING_DAYS * DAY)
    expect(await scheduleClosing(T, PAYER)).toEqual({ closesAt, checkoutUrl: null })
    expect(saved()).toBe(closesAt)
    expect(closeStoreLines).not.toHaveBeenCalled()
    const [to, mail] = sendBillingEmail.mock.calls[0]
    expect(to).toEqual(PAYER)
    expect(mail.subject).toBe('Your store closes on 1 January 2027')
    expect(mail.lines[0]).toContain('<strong>Acme &lt;Tools&gt;</strong>')
    expect(mail.lines[1]).toContain('Keep my store')
    expect(mail.cta.href).toContain('/dashboard/billing?tenant=acme')
  })

  it('never closes it while its add-ons are paid for', async () => {
    st.lines = [line({ kind: 'ad_free', status: 'active' }), line({ kind: 'showcase_site', ref: 's1', status: 'active' })]
    closeStoreLines.mockImplementation(async () => {
      st.lines = [line({ kind: 'ad_free', status: 'ending', endsAt: iso(NOW + 20 * DAY) }), st.lines[1]]
      return { status: 'scheduled', checkoutUrl: 'https://rzp.io/x', effectiveAt: iso(NOW + 20 * DAY) }
    })
    expect(await scheduleClosing(T, PAYER)).toEqual({ closesAt: iso(NOW + 20 * DAY), checkoutUrl: 'https://rzp.io/x' })
    expect(closeStoreLines).toHaveBeenCalledWith(T, PAYER)
  })

  it('keeps the first day when asked again, and refuses a store that is no open Optional one', async () => {
    st.store = { closes_at: new Date(NOW + DAY) }
    expect(await scheduleClosing(T, PAYER)).toEqual({ closesAt: iso(NOW + DAY), checkoutUrl: null })
    st.store = null
    expect(await scheduleClosing(T, PAYER)).toBeNull()
    expect(saved()).toBeUndefined()
    expect(sendBillingEmail).not.toHaveBeenCalled()
    expect(st.calls[0].sql).toContain("kind = 'store' AND NOT payment_required")
  })

  it('sets nothing when the payment provider refuses to end the add-ons', async () => {
    st.lines = [line({ kind: 'ad_free', status: 'active' })]
    closeStoreLines.mockRejectedValue(new Error('rzp down'))
    await expect(scheduleClosing(T, PAYER)).rejects.toThrow('rzp down')
    expect(saved()).toBeUndefined()
  })
})

describe('keepStore', () => {
  it('takes the day off, once', async () => {
    st.store = { closes_at: new Date(NOW + DAY) }
    expect(await keepStore(T)).toBe(true)
    expect(st.calls[0].sql).toContain("status <> 'terminated'")
    st.store = { closes_at: null }
    expect(await keepStore(T)).toBe(false)
  })
})
