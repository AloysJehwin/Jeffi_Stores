import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render } from '@testing-library/react'

const path = vi.hoisted(() => ({ current: '/' }))
vi.mock('next/navigation', () => ({ usePathname: () => path.current }))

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
