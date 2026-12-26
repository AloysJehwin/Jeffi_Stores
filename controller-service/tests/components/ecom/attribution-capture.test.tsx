import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import { render, cleanup, waitFor, act } from '@testing-library/react'
import { CONSENT_COOKIE } from '@/lib/analytics/google-tag'
import { saveConsent } from '@/lib/client/consent'

const zone = vi.hoisted(() => ({ current: 'Asia/Kolkata' }))
vi.mock('@controller/lib/ecom/visitor-zone', async importOriginal => ({
  ...(await importOriginal<object>()),
  browserZone: () => zone.current,
}))

import AttributionCapture from '@controller/app/(ecom)/ecom/AttributionCapture'

const fetchMock = vi.fn()

beforeEach(() => {
  fetchMock.mockReset().mockResolvedValue(new Response('{}'))
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  window.history.replaceState({}, '', '/')
})

describe('AttributionCapture', () => {
  it('posts the click id and UTM tags of an ad landing, and nothing else from the URL', async () => {
    window.history.replaceState({}, '', '/pricing?gclid=g1&utm_source=google&utm_medium=cpc&utm_campaign=ecom_showcase&page=2')
    const { container } = render(<AttributionCapture />)
    expect(container.innerHTML).toBe('')
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1))
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe('/api/ecom/attribution')
    expect(init.method).toBe('POST')
    expect(JSON.parse(init.body)).toEqual({
      params: { gclid: 'g1', utm_source: 'google', utm_medium: 'cpc', utm_campaign: 'ecom_showcase' },
      landingPath: '/pricing',
    })
  })

  it('does nothing on a visit without them', () => {
    window.history.replaceState({}, '', '/pricing?page=2')
    render(<AttributionCapture />)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('ignores a failed request', async () => {
    fetchMock.mockRejectedValue(new Error('offline'))
    window.history.replaceState({}, '', '/?gclid=g1')
    render(<AttributionCapture />)
    await waitFor(() => expect(fetchMock).toHaveBeenCalled())
  })
})

describe('AttributionCapture for a visitor in a consent zone', () => {
  const clearChoice = () => (document.cookie = `${CONSENT_COOKIE}=; Max-Age=0; Path=/`)
  beforeEach(() => {
    zone.current = 'Europe/Berlin'
    clearChoice()
  })
  afterEach(() => {
    zone.current = 'Asia/Kolkata'
    clearChoice()
  })

  it('posts nothing before the choice, after Reject, or with analytics alone', async () => {
    window.history.replaceState({}, '', '/pricing?gclid=g1&utm_source=google')
    render(<AttributionCapture />)
    await act(async () => {})
    act(() => saveConsent({ analytics: false, ads: false }))
    act(() => saveConsent({ analytics: true, ads: false }))
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('posts the landing’s tags once advertising is allowed later in the page, and only once', () => {
    window.history.replaceState({}, '', '/pricing?gclid=g1&utm_source=google')
    render(<AttributionCapture />)
    window.history.replaceState({}, '', '/apps')
    act(() => saveConsent({ analytics: true, ads: true }))
    act(() => saveConsent({ analytics: false, ads: false }))
    act(() => saveConsent({ analytics: false, ads: true }))
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ params: { gclid: 'g1', utm_source: 'google' }, landingPath: '/pricing' })
  })

  it('posts at once when advertising was allowed on an earlier page', async () => {
    saveConsent({ analytics: false, ads: true })
    window.history.replaceState({}, '', '/?gclid=g2')
    render(<AttributionCapture />)
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1))
  })

  it('a visitor in India posts at once, as today, whatever the cookie says', async () => {
    zone.current = 'Asia/Kolkata'
    saveConsent({ analytics: false, ads: false })
    window.history.replaceState({}, '', '/?gclid=g3')
    render(<AttributionCapture />)
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1))
  })
})
