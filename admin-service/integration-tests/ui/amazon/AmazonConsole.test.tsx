import { describe, it, expect, beforeEach, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { AdminScopesProvider } from '@/contexts/AdminScopesContext'

// The Amazon console's own part: which tabs there are, and what works before an account is connected. The bodies of the
// tabs have tests of their own.
let params = ''
const push = vi.fn()
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push, replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/admin/amazon',
  useSearchParams: () => new URLSearchParams(params),
}))
vi.mock('@/components/admin/channels/ChannelProducts', () => ({ default: ({ channel, tab }: any) => <div>products:{channel}:{tab}</div> }))
vi.mock('@/components/admin/channels/ChannelPanels', () => ({ ChangeHistory: () => <div>changes panel</div>, ChannelAlerts: () => null, JobRuns: () => null }))

import AmazonConsole from '@admin/app/(admin)/admin/amazon/_components/AmazonConsole'

const show = (connected: boolean, role = 'administrator', scopes: string[] = []) =>
  render(
    <AdminScopesProvider role={role} scopes={scopes}>
      <AmazonConsole connected={connected} />
    </AdminScopesProvider>
  )

beforeEach(() => {
  params = 'tab=changes'
  push.mockReset()
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ data: {} }), headers: new Headers() })))
})

describe('AmazonConsole', () => {
  it('has the products right after the overview', async () => {
    show(true)
    expect(screen.getAllByRole('tab').slice(0, 3).map(x => x.textContent)).toEqual(['Overview', 'Products', 'Sales & payouts'])
    fireEvent.click(screen.getByRole('tab', { name: 'Products' }))
    expect(await screen.findByText('products:amazon:products')).toBeInTheDocument()
    expect(push).toHaveBeenCalledWith('/admin/amazon?tab=products', { scroll: false })
  })

  it('shows them after a tab that could not be loaded', async () => {
    params = ''
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 500, json: async () => ({ error: 'Amazon is down' }), headers: new Headers() })))
    show(true)
    expect(await screen.findByText('Amazon is down')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('tab', { name: 'Products' }))
    expect(await screen.findByText('products:amazon:products')).toBeInTheDocument()
  })

  it('leaves the filters of the products with them', async () => {
    params = 'tab=products&brand_id=b1&state=live'
    show(true)
    fireEvent.click(screen.getByRole('tab', { name: 'Change history' }))
    expect(push).toHaveBeenCalledWith('/admin/amazon?tab=changes', { scroll: false })
    expect(await screen.findByText('changes panel')).toBeInTheDocument()
  })

  it('lets the store choose its products before the account is connected', () => {
    show(false)
    expect(screen.getByText(/isn't connected|not connected/i)).toBeInTheDocument()
    expect(screen.getByText('products:amazon:products')).toBeInTheDocument()
    expect(screen.queryByRole('tab')).toBeNull()
  })

  it('offers no products to who may not see them', () => {
    params = 'tab=products'
    show(true, 'staff', ['amazon:read'])
    expect(screen.queryByRole('tab', { name: 'Products' })).toBeNull()
    expect(screen.getByRole('tab', { name: 'Overview' })).toHaveAttribute('aria-selected', 'true')
  })
})
