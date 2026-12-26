import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'

const confirmMock = vi.hoisted(() => vi.fn(async (_o: unknown) => true))
vi.mock('@/contexts/ConfirmContext', () => ({ useConfirm: () => confirmMock }))
vi.mock('@/components/admin/kit/toast', () => ({ useActionToast: () => ({ success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn(), result: vi.fn() }) }))

import { presetRange } from '@/lib/overview/period'
import EcomMetaAdsClient from '@controller/app/(controller)/controller/marketing/meta-ads/EcomMetaAdsClient'
import type { EcomMetaAdsStatus } from '@controller/lib/marketing/meta-ads/account'

const status = (over: Partial<EcomMetaAdsStatus> = {}): EcomMetaAdsStatus => ({
  env: { ready: true, invalidAppId: false },
  connected: false,
  needsAccount: false,
  adAccountId: null,
  adAccountName: null,
  currency: null,
  tokenExpiresAt: null,
  granted: null,
  page: { id: '1', name: 'Jeffi', instagram: true },
  writeMode: 'validate',
  redirectUri: 'https://app.example/api/admin/integrations/meta-ads/callback',
  ...over,
})
const live = status({ connected: true, adAccountId: 'act_9', adAccountName: 'Ecom Ads', currency: 'INR' })
const m = { spend: 0, impressions: 0, reach: 0, clicks: 0, linkClicks: 0, engagements: 0, ctr: 0, cpc: null, cpm: null }
const overview = { kpis: m, previousKpis: m, trend: [] }
const campaign = () => ({
  ...m,
  campaignId: '42',
  name: 'Ecom promo',
  status: 'PAUSED',
  effectiveStatus: 'PAUSED',
  objective: 'OUTCOME_TRAFFIC',
  dailyBudget: 500,
  lifetimeBudget: null,
  stopTime: new Date(Date.now() + 4.5 * 86_400_000).toISOString(),
  sourcePost: { postId: 'p1', platform: 'fb', permalink: 'https://facebook.example/p/1', caption: 'Big news' },
})

const fetchMock = vi.fn()
const reply = (body: unknown, ok = true) => Promise.resolve({ ok, json: () => Promise.resolve(body) })

beforeEach(() => {
  confirmMock.mockClear()
  fetchMock.mockReset()
  fetchMock.mockImplementation((url: string) => {
    if (url.includes('tab=overview')) return reply({ data: overview })
    if (url.includes('tab=campaigns')) return reply({ data: [campaign()] })
    if (url.includes('tab=ads')) return reply({ data: [] })
    if (url.endsWith('/meta-ads/connection')) return reply({ ...status({ needsAccount: true }), accounts: [{ id: 'act_9', name: 'Ecom Ads', currency: 'INR' }] })
    return reply({ ok: true, validated: true })
  })
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  window.history.replaceState(null, '', '/')
})

describe('EcomMetaAdsClient', () => {
  it('opens New campaign in a popup with its buttons in the footer', async () => {
    const bootstrap = {
      currency: 'INR', adAccountId: 'act_9', pixelId: null, page: { id: '1', name: 'Jeffi', instagram: true }, catalog: null,
      productSets: [], productSetsError: null, storeUrl: 'https://ecom.example', defaultLocation: { key: 'IN', name: 'India', type: 'country', countryCode: 'IN' },
    }
    fetchMock.mockImplementation((url: string) => {
      if (url.endsWith('/meta-ads/campaigns')) return reply({ origin: 'https://ecom.example', brand: 'Jeffi Commerce', bootstrap })
      if (url.includes('tab=')) return reply({ data: url.includes('tab=overview') ? overview : [] })
      return reply({ ok: true })
    })
    render(<EcomMetaAdsClient initialStatus={live} canWrite />)
    fireEvent.click(screen.getByRole('button', { name: 'New campaign' }))
    const dialog = await screen.findByRole('dialog', { name: 'New campaign for ecom' })
    expect(within(dialog).getByRole('button', { name: 'Create (paused)' })).toBeTruthy()
    fireEvent.click(within(dialog).getAllByRole('button', { name: 'Close' })[0])
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })

  it('offers the Facebook sign-in when ecom is not connected', () => {
    render(<EcomMetaAdsClient initialStatus={status()} canWrite />)
    expect(screen.getByRole('link', { name: /Continue with Facebook/ }).getAttribute('href')).toBe('/api/controller/marketing/meta-ads/connect')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('says when the platform Meta app is not configured', () => {
    render(<EcomMetaAdsClient initialStatus={status({ env: { ready: false, invalidAppId: false } })} canWrite />)
    expect(screen.getByText('The platform Meta app is not configured.')).toBeTruthy()
  })

  it('shows the callback error from the return address', async () => {
    window.history.replaceState(null, '', '/marketing/meta-ads?connected=0&error=access_denied')
    render(<EcomMetaAdsClient initialStatus={status()} canWrite />)
    expect(await screen.findByText('Meta sign-in was cancelled.')).toBeTruthy()
    expect(window.location.search).toBe('')
  })

  it('picks the ad account after sign-in', async () => {
    window.history.replaceState(null, '', '/marketing/meta-ads?connected=1&pick=1')
    render(<EcomMetaAdsClient initialStatus={status({ needsAccount: true })} canWrite />)
    fireEvent.click(await screen.findByRole('button', { name: 'Use' }))
    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith('/api/controller/marketing/meta-ads/connection', expect.objectContaining({ method: 'POST', body: JSON.stringify({ adAccountId: 'act_9' }) }))
    )
  })

  it('shows the live report and that writes are validated only', async () => {
    render(<EcomMetaAdsClient initialStatus={live} canWrite />)
    expect(screen.getByText('Validate only')).toBeTruthy()
    expect(await screen.findByText('Post engagements')).toBeTruthy()
    expect(fetchMock.mock.calls[0][0]).toContain('/api/controller/marketing/meta-ads/report?tab=overview')
  })

  it('links a campaign to the post it promotes', async () => {
    render(<EcomMetaAdsClient initialStatus={live} canWrite />)
    fireEvent.click(screen.getByRole('tab', { name: 'Campaigns' }))
    const link = await screen.findByRole('link', { name: /Big news/ })
    expect(link.getAttribute('href')).toBe('https://facebook.example/p/1')
  })

  it('launches a paused campaign only after confirming its daily budget and days', async () => {
    render(<EcomMetaAdsClient initialStatus={live} canWrite />)
    fireEvent.click(screen.getByRole('tab', { name: 'Campaigns' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Launch' }))
    await waitFor(() => expect(confirmMock).toHaveBeenCalledWith(expect.objectContaining({ message: expect.stringMatching(/500 a day for 5 days/) })))
    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith('/api/controller/marketing/meta-ads/campaigns/42', expect.objectContaining({ method: 'PATCH', body: JSON.stringify({ action: 'launch', confirmBudget: 500 }) }))
    )
  })

  it('does not launch when the confirmation is declined', async () => {
    confirmMock.mockResolvedValueOnce(false)
    render(<EcomMetaAdsClient initialStatus={live} canWrite />)
    fireEvent.click(screen.getByRole('tab', { name: 'Campaigns' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Launch' }))
    await waitFor(() => expect(confirmMock).toHaveBeenCalled())
    expect(fetchMock.mock.calls.some(c => String(c[0]).includes('/campaigns/42'))).toBe(false)
  })

  it('has the period on the tab line and reads the report for it; the change log has none', async () => {
    render(<EcomMetaAdsClient initialStatus={live} canWrite />)
    await screen.findByText('Post engagements')
    const week = screen.getByRole('button', { name: '7 days' })
    expect(week.closest('[data-tab-tools]')).toBeTruthy()
    fireEvent.click(week)
    const { from, to } = presetRange('7d')
    await waitFor(() => expect(fetchMock.mock.lastCall![0]).toContain(`tab=overview&from=${from}&to=${to}`))
    fireEvent.click(screen.getByRole('tab', { name: 'Changes' }))
    await waitFor(() => expect(screen.queryByRole('button', { name: '7 days' })).toBeNull())
  })

  it('hides write controls from a read-only member', async () => {
    render(<EcomMetaAdsClient initialStatus={live} canWrite={false} />)
    expect(screen.queryByRole('button', { name: 'New campaign' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Disconnect' })).toBeNull()
    fireEvent.click(screen.getByRole('tab', { name: 'Campaigns' }))
    await screen.findByText('Ecom promo')
    expect(screen.queryByRole('button', { name: 'Launch' })).toBeNull()
  })
})
