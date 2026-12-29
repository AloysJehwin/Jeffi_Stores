import { describe, it, expect, beforeEach, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { asAdmin, asMember } from '../_support'

// The Google console's own part: which tabs there are, and what works before an account is connected. The bodies of the
// tabs have tests of their own.
let params = ''
const push = vi.fn()
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push, replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/admin/merchant',
  useSearchParams: () => new URLSearchParams(params),
}))
vi.mock('@/components/admin/channels/ChannelProducts', () => ({ default: ({ channel, tab }: any) => <div>products:{channel}:{tab}</div> }))
vi.mock('@/components/admin/channels/ChannelPanels', () => ({ ChangeHistory: () => <div>changes panel</div>, ChannelAlerts: () => null, JobRuns: () => null }))
vi.mock('@admin/app/(admin)/admin/merchant/_components/GoogleMerchantPanel', () => ({ default: () => <div>listings panel</div> }))

import MerchantConsole from '@admin/app/(admin)/admin/merchant/_components/MerchantConsole'
import { MerchantTabLoading } from '@admin/app/(admin)/admin/merchant/_components/skeletons'

const answers = (ok: boolean, body: object) => vi.stubGlobal('fetch', vi.fn(async () => ({ ok, status: ok ? 200 : 500, json: async () => body, headers: new Headers() })))

beforeEach(() => {
  params = 'tab=changes'
  push.mockReset()
  answers(true, { data: {} })
})

describe('MerchantConsole', () => {
  it('has the products right after the overview, and what Google has of them beside it', async () => {
    render(asAdmin(<MerchantConsole connected />))
    expect(screen.getAllByRole('tab').slice(0, 4).map(x => x.textContent)).toEqual(['Overview', 'Products', 'Listings & push', 'Issues'])
    fireEvent.click(screen.getByRole('tab', { name: 'Products' }))
    expect(await screen.findByText('products:gmc:choice')).toBeInTheDocument()
    expect(push).toHaveBeenCalledWith('/admin/merchant?tab=choice', { scroll: false })
    fireEvent.click(screen.getByRole('tab', { name: 'Listings & push' }))
    expect(await screen.findByText('listings panel')).toBeInTheDocument()
  })

  it('leaves the filters of the products with them', () => {
    params = 'tab=choice&brand_id=b1&state=live'
    render(asAdmin(<MerchantConsole connected />))
    fireEvent.click(screen.getByRole('tab', { name: 'Change history' }))
    expect(push).toHaveBeenCalledWith('/admin/merchant?tab=changes', { scroll: false })
  })

  it('shows them after a tab that could not be loaded', async () => {
    params = ''
    answers(false, { error: 'Google is down' })
    render(asAdmin(<MerchantConsole connected />))
    expect(await screen.findByText('Google is down')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('tab', { name: 'Products' }))
    expect(await screen.findByText('products:gmc:choice')).toBeInTheDocument()
  })

  it('lets the store choose its products before the account is connected', () => {
    render(asAdmin(<MerchantConsole connected={false} />))
    expect(screen.getByRole('note')).toHaveTextContent(/Google Merchant Center is not connected/)
    expect(screen.getByText('products:gmc:choice')).toBeInTheDocument()
    expect(screen.queryByRole('tab')).toBeNull()
  })

  it('offers no products to who may not see them', () => {
    params = 'tab=choice'
    render(asMember(<MerchantConsole connected />, ['merchant_sync:read']))
    expect(screen.queryByRole('tab', { name: 'Products' })).toBeNull()
    expect(screen.getByRole('tab', { name: 'Overview' })).toHaveAttribute('aria-selected', 'true')
  })

  it('has a loading view of the products', () => {
    render(<MerchantTabLoading tab="choice" />)
    expect(screen.getAllByText('On Google').length).toBeGreaterThan(0)
  })
})
