import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, cleanup, act } from '@testing-library/react'
import { CONSENT_COOKIE } from '@/lib/analytics/google-tag'
import { ATTRIBUTION_COOKIE } from '@/lib/shared/attribution'

let pathname = '/'
let country = 'DE'
vi.mock('next/navigation', () => ({ usePathname: () => pathname }))
vi.mock('@/contexts/StoreConfigContext', async importOriginal => ({
  ...(await importOriginal<object>()),
  useStoreConfig: () => ({ region: { country } }),
}))

const beacon = vi.fn()
const sent = () => beacon.mock.calls.map(c => JSON.parse(c[1]))
// With a value: happy-dom keeps a cookie set with Max-Age=0, empty, until the next millisecond.
const attrCookie = () => new RegExp(`${ATTRIBUTION_COOKIE}=[^;]`).test(document.cookie)

// A fresh module per test: the visit id and the landing URL live in module memory for the page's life.
async function load() {
  vi.resetModules()
  const [{ default: PageTracker }, { saveConsent }] = await Promise.all([
    import('@/components/visitor/PageTracker'),
    import('@/lib/client/consent'),
  ])
  return { PageTracker, saveConsent }
}

beforeEach(() => {
  beacon.mockReset()
  sessionStorage.clear()
  document.cookie = `${CONSENT_COOKIE}=; Max-Age=0; Path=/`
  document.cookie = `${ATTRIBUTION_COOKIE}=; Max-Age=0; Path=/`
  window.history.replaceState({}, '', '/products/bolt?gclid=G1&utm_source=google')
  pathname = '/products/bolt'
  country = 'DE'
  Object.defineProperty(navigator, 'sendBeacon', { configurable: true, value: beacon })
})
afterEach(cleanup)

describe('PageTracker in a European shop', () => {
  it('without a choice: sends the page view with the landing tags, keeps the visit id in memory, stores nothing', async () => {
    const { PageTracker } = await load()
    const { rerender } = render(<PageTracker />)
    window.history.replaceState({}, '', '/cart')
    pathname = '/cart'
    rerender(<PageTracker />)
    const [a, b] = sent()
    expect(a.attribution).toMatchObject({ gclid: 'G1', utm_source: 'google' })
    expect(b.attribution).toBeUndefined()
    expect(b.sessionId).toBe(a.sessionId)
    expect(sessionStorage.getItem('jeffi_sid')).toBeNull()
    expect(attrCookie()).toBe(false)
  })

  it('"Accept all" later in the page writes the cookie from the landing URL and keeps the same visit id', async () => {
    const { PageTracker, saveConsent } = await load()
    const { rerender } = render(<PageTracker />)
    window.history.replaceState({}, '', '/cart')
    act(() => saveConsent({ analytics: true, ads: true }))
    expect(decodeURIComponent(document.cookie)).toContain('"gclid":"G1"')
    pathname = '/cart'
    rerender(<PageTracker />)
    const [a, b] = sent()
    expect(b.sessionId).toBe(a.sessionId)
    expect(sessionStorage.getItem('jeffi_sid')).toBe(a.sessionId)
  })

  it('taking a choice back deletes jeffi_attr and jeffi_sid', async () => {
    const { PageTracker, saveConsent } = await load()
    saveConsent({ analytics: true, ads: true })
    render(<PageTracker />)
    expect(attrCookie()).toBe(true)
    expect(sessionStorage.getItem('jeffi_sid')).toBeTruthy()
    act(() => saveConsent({ analytics: false, ads: false }))
    expect(attrCookie()).toBe(false)
    expect(sessionStorage.getItem('jeffi_sid')).toBeNull()
  })
})

describe('PageTracker in an Indian shop', () => {
  it('keeps the cookie and the tab session id without asking, as today', async () => {
    country = 'IN'
    const { PageTracker } = await load()
    render(<PageTracker />)
    expect(decodeURIComponent(document.cookie)).toContain('"gclid":"G1"')
    expect(sessionStorage.getItem('jeffi_sid')).toBe(sent()[0].sessionId)
  })
})
