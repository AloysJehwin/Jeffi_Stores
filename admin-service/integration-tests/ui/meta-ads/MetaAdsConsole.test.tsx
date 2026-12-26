import { describe, it, expect, beforeEach, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { asAdmin, asMember } from '../_support'

// Only the console's tabs here; the panels have tests of their own.
let params = ''
const push = vi.fn()
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push, replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/admin/meta-ads',
  useSearchParams: () => new URLSearchParams(params),
}))
vi.mock('@/components/admin/channels/ChannelProducts', () => ({ default: ({ channel, tab }: any) => <div>products:{channel}:{tab}</div> }))
vi.mock('@/components/admin/channels/BrandApprovalsPanel', () => ({ default: () => <div>brands panel</div> }))
vi.mock('@/components/admin/channels/ChannelPanels', () => ({ ChangeHistory: () => <div>changes panel</div>, ChannelAlerts: () => null, JobRuns: () => null }))
vi.mock('@/components/admin/drafts/PageDrafts', () => ({ default: () => null, DraftsTabLabel: ({ label }: any) => <>{label}</> }))
vi.mock('@admin/app/(admin)/admin/meta-ads/_components/CampaignWizard', () => ({ NewCampaignButton: () => null }))

import MetaAdsConsole from '@admin/app/(admin)/admin/meta-ads/_components/MetaAdsConsole'
import { META_ADS_TABS, MetaAdsTabLoading } from '@admin/app/(admin)/admin/meta-ads/_components/skeletons'

const answer = (ok: boolean, body: object) => ({ ok, status: ok ? 200 : 500, json: async () => body, headers: new Headers() })
const account = (connected: boolean) =>
  vi.stubGlobal('fetch', vi.fn(async (url: string) => (url.endsWith('/connection') ? answer(true, { connected, adAccountName: 'Acme', adAccountId: 'act_1' }) : answer(false, { error: 'No report' }))))

beforeEach(() => {
  params = 'tab=changes'
  push.mockReset()
  account(true)
})

describe('MetaAdsConsole', () => {
  it('has the catalogue’s products beside its brands, and leaves their filters with them', async () => {
    const { unmount } = render(asAdmin(<MetaAdsConsole />))
    const tabs = (await screen.findAllByRole('tab')).map(x => x.textContent)
    expect(tabs.slice(5, 8)).toEqual(['Conversions API', 'Catalogue products', 'Catalogue brands'])
    fireEvent.click(screen.getByRole('tab', { name: 'Catalogue products' }))
    expect(await screen.findByText('products:meta_ads:products')).toBeInTheDocument()
    expect(push).toHaveBeenLastCalledWith(expect.stringMatching(/\/meta-ads\?tab=products$/), { scroll: false })
    unmount()

    params = 'tab=products&brand_id=b1&listed=false'
    render(asAdmin(<MetaAdsConsole />))
    fireEvent.click(await screen.findByRole('tab', { name: 'Catalogue brands' }))
    expect(push).toHaveBeenLastCalledWith(expect.stringMatching(/\/meta-ads\?tab=brands$/), { scroll: false })
  })

  it('lets the store choose them before the ad account is connected: the feed needs none', async () => {
    account(false)
    render(asAdmin(<MetaAdsConsole />))
    expect(await screen.findByText('products:meta_ads:products')).toBeInTheDocument()
    expect(screen.queryByRole('tab')).toBeNull()
  })

  it('offers none to who may not see products', async () => {
    params = 'tab=products'
    render(asMember(<MetaAdsConsole />, ['meta_ads:read']))
    expect(await screen.findByRole('tab', { name: 'Overview' })).toHaveAttribute('aria-selected', 'true')
    expect(screen.queryByRole('tab', { name: 'Catalogue products' })).toBeNull()
  })

  it('has a loading view of the products', () => {
    expect(META_ADS_TABS).toContain('products')
    render(asAdmin(<MetaAdsTabLoading tab="products" />))
    expect(screen.getByText('On Meta')).toBeInTheDocument()
  })
})
