import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'

vi.mock('@/contexts/ConfirmContext', () => ({ useConfirm: () => vi.fn(async () => true) }))
vi.mock('@/components/admin/kit/toast', () => ({ useActionToast: () => ({ success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn(), result: vi.fn() }) }))

import { presetRange } from '@/lib/overview/period'
import EcomGoogleAdsClient from '@controller/app/(controller)/controller/marketing/google-ads/EcomGoogleAdsClient'
import type { EcomAdsStatus } from '@controller/lib/marketing/google-ads/account'
import { buildEcomAdsPresets } from '@controller/lib/marketing/google-ads/presets'

const status = (over: Partial<EcomAdsStatus> = {}): EcomAdsStatus =>
  ({
    env: { developerToken: true, oauthClient: true, manager: true, ready: true, missing: [] },
    connected: false,
    needsAccount: false,
    connectedVia: null,
    customerId: null,
    accountName: null,
    currency: null,
    timeZone: null,
    testAccount: false,
    dataManager: null,
    writeMode: 'validate',
    managerId: '587-534-7299',
    redirectUri: 'https://controller.example/api/controller/marketing/google-ads/callback',
    ...over,
  }) as EcomAdsStatus
const live = status({ connected: true, connectedVia: 'oauth', customerId: '1234567890', accountName: 'Ecom Ads' })
const kpis = { cost: 0, clicks: 0, impressions: 0, conversions: 0, conversionsValue: 0, ctr: 0, avgCpc: 0 }
const overview = { kpis, previousKpis: kpis, trend: [], byAction: [], previousByAction: [], signups: 4, paid: 1, previousSignups: 2, costPerSignup: null, previousCostPerSignup: null }
const campaign = { campaignId: '42', name: 'Ecom plans', status: 'PAUSED', channelType: 'SEARCH', budget: 500, cost: 0, clicks: 0, conversions: 0, signups: 0, costPerSignup: null }

const fetchMock = vi.fn()
const reply = (body: unknown, ok = true) => Promise.resolve({ ok, json: () => Promise.resolve(body) })

beforeEach(() => {
  fetchMock.mockReset()
  fetchMock.mockImplementation((url: string) => {
    if (url.includes('tab=overview')) return reply({ data: overview })
    if (url.includes('tab=campaigns')) return reply({ data: [campaign] })
    if (url.endsWith('/google-ads/connection')) return reply(live)
    return reply({ ok: true })
  })
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  window.history.replaceState(null, '', '/')
})

describe('EcomGoogleAdsClient', () => {
  it('opens New campaign in a popup with its buttons in the footer', async () => {
    fetchMock.mockImplementation((url: string) => {
      if (url.endsWith('/google-ads/campaigns')) return reply({ presets: buildEcomAdsPresets('https://ecom.example', 'Jeffi Commerce') })
      if (url.includes('tab=')) return reply({ data: url.includes('tab=overview') ? overview : [campaign] })
      return reply({ ok: true })
    })
    render(<EcomGoogleAdsClient initialStatus={live} canWrite />)
    fireEvent.click(screen.getByRole('button', { name: 'New campaign' }))
    const dialog = await screen.findByRole('dialog', { name: 'New campaign for ecom' })
    expect(within(dialog).getByRole('button', { name: 'Create paused' })).toBeTruthy()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })

  it('offers the Google sign-in when ecom is not connected', () => {
    render(<EcomGoogleAdsClient initialStatus={status()} canWrite />)
    expect(screen.getByRole('link', { name: /Sign in with Google/ }).getAttribute('href')).toBe('/api/controller/marketing/google-ads/connect')
    expect(screen.getByText(/controller\.example\/api\/controller\/marketing\/google-ads\/callback/)).toBeTruthy()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('says what is missing when Google Ads is not configured', () => {
    render(<EcomGoogleAdsClient initialStatus={status({ env: { developerToken: false, oauthClient: true, manager: false, ready: false, missing: ['GOOGLE_ADS_DEVELOPER_TOKEN'] } } as any)} canWrite />)
    expect(screen.getByText('Google Ads is not configured on this platform.')).toBeTruthy()
    expect(screen.getByText(/GOOGLE_ADS_DEVELOPER_TOKEN/)).toBeTruthy()
  })

  it('finishes a Google sign-in handed back in the fragment', async () => {
    window.history.replaceState(null, '', '/marketing/google-ads#ads_code=abc&ads_state=st')
    render(<EcomGoogleAdsClient initialStatus={status()} canWrite />)
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith('/api/controller/marketing/google-ads/callback', expect.objectContaining({ method: 'POST', body: JSON.stringify({ code: 'abc', state: 'st' }) })))
    expect(window.location.hash).toBe('')
    expect(await screen.findByText('Validate only')).toBeTruthy()
  })

  it('shows the live report and that writes are validated only', async () => {
    render(<EcomGoogleAdsClient initialStatus={live} canWrite />)
    expect(screen.getByText('Validate only')).toBeTruthy()
    expect(await screen.findByText('Cost per sign-up')).toBeTruthy()
    expect(fetchMock.mock.calls[0][0]).toContain('/api/controller/marketing/google-ads/report?tab=overview')
  })

  it('enables a paused campaign only after confirming its daily budget', async () => {
    render(<EcomGoogleAdsClient initialStatus={live} canWrite />)
    fireEvent.click(screen.getByRole('tab', { name: 'Campaigns' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Enable' }))
    const confirm = screen.getByRole('button', { name: /Enable and spend .*500 a day/ })
    fireEvent.click(confirm)
    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith('/api/controller/marketing/google-ads/campaigns/42', expect.objectContaining({ method: 'POST', body: JSON.stringify({ action: 'enable', confirmBudget: 500 }) }))
    )
  })

  it('has the period on the tab line and reads the report for it; the change log has none', async () => {
    render(<EcomGoogleAdsClient initialStatus={live} canWrite />)
    await screen.findByText('Cost per sign-up')
    const week = screen.getByRole('button', { name: '7 days' })
    expect(week.closest('[data-tab-tools]')).toBeTruthy()
    fireEvent.click(week)
    const { from, to } = presetRange('7d')
    await waitFor(() => expect(fetchMock.mock.lastCall![0]).toContain(`tab=overview&from=${from}&to=${to}`))
    fireEvent.click(screen.getByRole('tab', { name: 'Changes' }))
    await waitFor(() => expect(screen.queryByRole('button', { name: '7 days' })).toBeNull())
  })

  it('hides write controls from a read-only member', async () => {
    render(<EcomGoogleAdsClient initialStatus={live} canWrite={false} />)
    expect(screen.queryByRole('button', { name: 'New campaign' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Disconnect' })).toBeNull()
    fireEvent.click(screen.getByRole('tab', { name: 'Campaigns' }))
    await screen.findByText('Ecom plans')
    expect(screen.queryByRole('button', { name: 'Enable' })).toBeNull()
  })
})
