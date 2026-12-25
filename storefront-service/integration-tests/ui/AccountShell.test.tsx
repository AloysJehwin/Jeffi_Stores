import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'

const replace = vi.fn()
vi.mock('next/navigation', () => ({ useRouter: () => ({ replace }), usePathname: () => '/account/orders' }))
let auth: any
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => auth }))
vi.mock('@/contexts/AccountSearchContext', () => ({
  AccountSearchProvider: ({ children }: any) => <>{children}</>,
  useAccountSearch: () => ({ clear: vi.fn() }),
}))
vi.mock('@/components/visitor/AccountSidebar', () => ({ AccountNavBar: () => <nav aria-label="account" /> }))
vi.mock('@/lib/shared/business-path', () => ({ bp: (path: string) => path }))
vi.mock('@/lib/tenancy/forms-host', () => ({ businessHostForHost: () => 'business.test' }))

import AccountShell from '@storefront/app/(storefront)/account/AccountShell'

const shell = () => render(<AccountShell><p>page</p></AccountShell>)

describe('AccountShell', () => {
  beforeEach(() => replace.mockClear())

  it('draws the account bar around the page for a shopper', () => {
    auth = { user: { id: 'u1' }, isLoading: false }
    shell()
    expect(screen.getByRole('navigation', { name: 'account' })).toBeInTheDocument()
    expect(screen.getByText('page')).toBeInTheDocument()
  })

  it('shows nothing while the session loads', () => {
    auth = { user: null, isLoading: true }
    shell()
    expect(screen.queryByText('page')).not.toBeInTheDocument()
    expect(replace).not.toHaveBeenCalled()
  })

  it('lets the page show its own skeleton while nobody can say who is signed in', () => {
    auth = { user: null, isLoading: true, unsure: true }
    shell()
    expect(screen.getByRole('navigation', { name: 'account' })).toBeInTheDocument()
    expect(screen.getByText('page')).toBeInTheDocument()
    expect(replace).not.toHaveBeenCalled()
  })

  it('sends a business buyer to the same page on the portal', () => {
    auth = { user: { id: 'b1', isBusiness: true }, isLoading: false }
    shell()
    expect(screen.queryByText('page')).not.toBeInTheDocument()
    expect(replace.mock.calls[0][0]).toBe('/business/account/orders')
  })
})
