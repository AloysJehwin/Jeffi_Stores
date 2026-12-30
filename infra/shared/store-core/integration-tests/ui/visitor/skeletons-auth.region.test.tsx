import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import { INDIA_REGION, defaultsForCountry } from '@/lib/region/store-region'

// The loading screens follow their pages: no "10-digit number" or GST wording for a store abroad.
const store = vi.hoisted(() => ({ region: undefined as any, locale: 'en' }))
vi.mock('@/contexts/StoreConfigContext', () => ({ useStoreConfig: () => ({ flags: {}, region: store.region }) }))
vi.mock('next-intl', async () => ({ ...(await import('../../../tests/helpers/next-intl')).client, useLocale: () => store.locale }))

import { StoreAuthSkeleton, BusinessAuthSkeleton } from '@/components/visitor/skeletons/auth'

describe('auth loading screens by store region', () => {
  beforeEach(() => {
    store.region = INDIA_REGION
  })

  it('an Indian store keeps the 10-digit hint and the GST lines', () => {
    const shop = render(<StoreAuthSkeleton kind="login" />)
    expect(screen.getByText('your@email.com or 10-digit number')).toBeInTheDocument()
    shop.unmount()
    render(<BusinessAuthSkeleton kind="signup" />)
    expect(screen.getByText("Apply once for trade pricing, bulk quotes and GST invoicing in your company's name.")).toBeInTheDocument()
    expect(screen.getAllByText('Full order history and GST invoices').length).toBeGreaterThan(0)
  })

  it('a German store shows the neutral hint and no GST', () => {
    store.region = { country: 'DE', isIndia: false, ...defaultsForCountry('DE') }
    const shop = render(<StoreAuthSkeleton kind="login" />)
    expect(screen.getByText('your@email.com or phone number')).toBeInTheDocument()
    expect(shop.container).not.toHaveTextContent('10-digit')
    shop.unmount()
    const business = render(<BusinessAuthSkeleton kind="signup" />)
    expect(screen.getByText("Apply once for trade pricing, bulk quotes and invoicing in your company's name.")).toBeInTheDocument()
    expect(screen.getAllByText('Full order history and invoices').length).toBeGreaterThan(0)
    expect(business.container).not.toHaveTextContent('GST')
  })

  it("the birth date's format is the reader's", () => {
    const { rerender } = render(<StoreAuthSkeleton kind="signup" />)
    expect(screen.getByText('dd/mm/yyyy')).toBeInTheDocument()
    store.locale = 'de'
    rerender(<StoreAuthSkeleton kind="signup" key="de" />)
    expect(screen.getByText('TT.MM.JJJJ')).toBeInTheDocument()
    store.locale = 'en'
  })
})
