import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { INDIA_REGION, defaultsForCountry, type StoreRegion } from '@/lib/region/store-region'

vi.mock('next/link', () => ({
  default: ({ href, children, ...r }: any) => (
    <a href={href} {...r}>
      {children}
    </a>
  ),
}))
vi.mock('next/navigation', () => ({ usePathname: () => '/account' }))
const auth = { user: { requiresPolicyAcceptance: true, policyVersion: 3, policiesAcceptedVersion: null, isBusiness: false }, refreshUser: vi.fn() }
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => auth }))
let region: StoreRegion | undefined
vi.mock('@/contexts/StoreConfigContext', async importOriginal => {
  const actual = await importOriginal<typeof import('@/contexts/StoreConfigContext')>()
  return { ...actual, useStoreConfig: () => ({ ...actual.useStoreConfig(), region }) }
})

import PolicyConsentGate from '@/components/PolicyConsentGate'

// Why the data is used: India's text files GST, a store abroad keeps the records its tax law requires.
describe('PolicyConsentGate by region', () => {
  it('names GST in India and leaves it out abroad', () => {
    region = INDIA_REGION
    const { unmount } = render(<PolicyConsentGate />)
    expect(screen.getByText(/fulfil orders, file GST, and keep/)).toBeInTheDocument()
    unmount()

    region = { country: 'DE', isIndia: false, ...defaultsForCountry('DE') }
    render(<PolicyConsentGate />)
    expect(screen.queryByText(/GST/)).not.toBeInTheDocument()
    expect(screen.getByText(/keep the records tax and accounting law requires/)).toBeInTheDocument()
  })
})
