import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'

const router = { replace: vi.fn() }
let pathname = '/business/catalog'
let auth: any
vi.mock('next/navigation', () => ({ useRouter: () => router, usePathname: () => pathname }))
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => auth }))
vi.mock('@/contexts/CartContext', () => ({ CartProvider: ({ children }: any) => <>{children}</> }))
vi.mock('@/components/business/Header', () => ({ default: () => <header>portal header</header> }))

import BusinessLayout from '@business/app/(business)/business/layout'

const portal = () => render(<BusinessLayout><p>trade prices</p></BusinessLayout>)

describe('the business portal layout', () => {
  beforeEach(() => {
    pathname = '/business/catalog'
  })

  it('shows the portal to an approved buyer', () => {
    auth = { user: { isBusiness: true, approvalStatus: 'approved' }, isLoading: false }
    portal()
    expect(screen.getByText('portal header')).toBeInTheDocument()
    expect(screen.getByText('trade prices')).toBeInTheDocument()
    expect(router.replace).not.toHaveBeenCalled()
  })

  it('shows a skeleton and nothing of the page while nobody can say who is signed in', () => {
    auth = { user: null, isLoading: true, unsure: true }
    portal()
    expect(screen.getByRole('status', { name: 'Loading...' })).toBeInTheDocument()
    expect(screen.queryByText('trade prices')).not.toBeInTheDocument()
    expect(router.replace).not.toHaveBeenCalled()
  })

  it.each([
    ['a signed-out visitor to sign in', null, '/business/signin?callbackUrl=%2Fbusiness%2Fcatalog'],
    ['a buyer who waits for approval to that page', { isBusiness: true, approvalStatus: 'pending' }, '/business/pending'],
    ['a refused buyer to sign in', { isBusiness: true, approvalStatus: 'rejected' }, '/business/signin?rejected=1'],
  ])('sends %s', (_who, user, to) => {
    auth = { user, isLoading: false }
    portal()
    expect(screen.queryByText('trade prices')).not.toBeInTheDocument()
    expect(router.replace).toHaveBeenCalledWith(to)
  })

  it.each(['/business', '/business/signin'])('leaves %s open, whoever it is', path => {
    pathname = path
    auth = { user: null, isLoading: true, unsure: true }
    portal()
    expect(screen.getByText('trade prices')).toBeInTheDocument()
    expect(router.replace).not.toHaveBeenCalled()
  })
})
