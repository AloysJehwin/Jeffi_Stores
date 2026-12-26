import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, render } from '@testing-library/react'
import { CONSENT_COOKIE } from '@/lib/analytics/google-tag'

const path = vi.hoisted(() => ({ current: '/' }))
vi.mock('next/navigation', () => ({ usePathname: () => path.current }))
const zone = vi.hoisted(() => ({ current: 'Asia/Kolkata' }))
vi.mock('@controller/lib/ecom/visitor-zone', async importOriginal => ({
  ...(await importOriginal<object>()),
  browserZone: () => zone.current,
}))

import EcomVisitTracker from '@controller/app/(ecom)/ecom/EcomVisitTracker'
import { sendEcomFunnel } from '@controller/lib/client/ecom-visit'

const beacon = vi.fn((_url: string, _body: string) => true)
const sent = () => beacon.mock.calls.map(c => JSON.parse(c[1]))

beforeEach(() => {
  beacon.mockClear()
  sessionStorage.clear()
  Object.defineProperty(navigator, 'sendBeacon', { value: beacon, configurable: true })
  // The test DOM reports an automated browser, which the tracker skips.
  Object.defineProperty(navigator, 'webdriver', { value: false, configurable: true })
})
afterEach(cleanup)

describe('EcomVisitTracker', () => {
  it('beacons a page view for the tab, and the next route as another', () => {
    path.current = '/pricing'
    const { rerender } = render(<EcomVisitTracker />)
    const [view] = sent()
    expect(beacon.mock.calls[0][0]).toBe('/api/ecom/track')
    expect(view).toMatchObject({ t: 'pageview', p: '/pricing', q: '' })
    expect(view.s).toBe(sessionStorage.getItem('jeffi_ecom_sid'))
    path.current = '/apps'
    rerender(<EcomVisitTracker />)
    expect(sent()[1]).toMatchObject({ t: 'pageview', p: '/apps', s: view.s })
    expect(sent()[1].tz).toBeUndefined()
  })

  it('does not track the owner console', () => {
    path.current = '/dashboard/showcase'
    render(<EcomVisitTracker />)
    expect(beacon).not.toHaveBeenCalled()
  })

  it('pings the scroll depth and visible time when the page is hidden', () => {
    path.current = '/claim'
    render(<EcomVisitTracker />)
    beacon.mockClear()
    Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true })
    document.dispatchEvent(new Event('visibilitychange'))
    Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true })
    expect(sent()[0]).toMatchObject({ t: 'ping', p: '/' })
    expect(sent()[0].sc).toBeGreaterThanOrEqual(0)
  })
})

describe('sendEcomFunnel', () => {
  it('beacons a step for this tab only when it has a visit', () => {
    sendEcomFunnel('signup')
    expect(beacon).not.toHaveBeenCalled()
    sessionStorage.setItem('jeffi_ecom_sid', 'abc-12345678')
    sendEcomFunnel('purchase')
    expect(sent()[0]).toMatchObject({ s: 'abc-12345678', t: 'purchase' })
  })
})

describe('EcomVisitTracker for a visitor in a consent zone', () => {
  const DEVICE = ['tz', 'lang', 'sw', 'sh', 'vw', 'net']
  const clearChoice = () => (document.cookie = `${CONSENT_COOKIE}=; Max-Age=0; Path=/`)
  const hide = () => {
    Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true })
    document.dispatchEvent(new Event('visibilitychange'))
    Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true })
  }
  // A fresh module per test: the visit id lives in module memory for the page's life.
  async function load() {
    vi.resetModules()
    const [{ default: Tracker }, { sendEcomFunnel: funnel }, { saveConsent }] = await Promise.all([
      import('@controller/app/(ecom)/ecom/EcomVisitTracker'),
      import('@controller/lib/client/ecom-visit'),
      import('@/lib/client/consent'),
    ])
    return { Tracker, funnel, saveConsent }
  }

  beforeEach(() => {
    zone.current = 'Europe/Berlin'
    clearChoice()
  })
  afterEach(() => {
    zone.current = 'Asia/Kolkata'
    clearChoice()
  })

  it('without a choice: one visit id in memory, nothing in the tab, no facts read from the device', async () => {
    const { Tracker, funnel } = await load()
    path.current = '/pricing'
    const { rerender } = render(<Tracker />)
    path.current = '/apps'
    rerender(<Tracker />)
    hide()
    funnel('signup')
    const [view, next, ping, step] = sent()
    expect(view).toMatchObject({ t: 'pageview', p: '/pricing', r: '' })
    for (const k of DEVICE) expect(view).not.toHaveProperty(k)
    expect(next).toMatchObject({ t: 'pageview', p: '/apps' })
    expect(ping).toMatchObject({ t: 'ping' })
    expect(step).toMatchObject({ t: 'signup' })
    expect([next.s, ping.s, step.s]).toEqual([view.s, view.s, view.s])
    expect(sessionStorage.length).toBe(0)
  })

  it('"Accept all" later in the page: the same visit goes on, now kept for the tab', async () => {
    const { Tracker, saveConsent } = await load()
    path.current = '/claim'
    const { rerender } = render(<Tracker />)
    const id = sent()[0].s
    act(() => saveConsent({ analytics: true, ads: true }))
    path.current = '/pricing'
    rerender(<Tracker />)
    hide()
    expect(sent()[1].s).toBe(id)
    expect(sessionStorage.getItem('jeffi_ecom_sid')).toBe(id)
    expect(sessionStorage.getItem('jeffi_ecom_en')).not.toBeNull()
  })

  it('taking analytics back moves the visit out of the tab and into memory', async () => {
    const { Tracker, saveConsent } = await load()
    saveConsent({ analytics: true, ads: false })
    path.current = '/apps'
    const { rerender } = render(<Tracker />)
    hide()
    const id = sessionStorage.getItem('jeffi_ecom_sid')
    expect(id).toBe(sent()[0].s)
    expect(sent()[0]).toHaveProperty('tz')
    expect(sessionStorage.getItem('jeffi_ecom_en')).not.toBeNull()
    act(() => saveConsent({ analytics: false, ads: false }))
    expect(sessionStorage.length).toBe(0)
    path.current = '/claim'
    rerender(<Tracker />)
    expect(sent().at(-1)).toMatchObject({ t: 'pageview', s: id })
    expect(sessionStorage.length).toBe(0)
  })

  it('a visitor in India keeps the visit for the tab and sends the device facts, as today, whatever the cookie says', async () => {
    zone.current = 'Asia/Kolkata'
    const { Tracker, saveConsent } = await load()
    saveConsent({ analytics: false, ads: false })
    path.current = '/pricing'
    render(<Tracker />)
    const [view] = sent()
    expect(view).toHaveProperty('tz')
    expect(view).toHaveProperty('lang')
    expect(sessionStorage.getItem('jeffi_ecom_sid')).toBe(view.s)
  })
})
