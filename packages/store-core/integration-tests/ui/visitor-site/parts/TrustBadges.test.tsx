import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import TrustBadges, { TRUST_ICONS, badgeColumns } from '@/components/visitor/site/code/parts/checkout/TrustBadges'
import { storeAbroad } from '../../../../tests/helpers/next-intl'

let region: Record<string, unknown> | undefined
vi.mock('@/contexts/StoreConfigContext', async importOriginal => {
  const actual = await importOriginal<typeof import('@/contexts/StoreConfigContext')>()
  return { ...actual, useStoreConfig: () => ({ ...actual.useStoreConfig(), region }) }
})

beforeEach(() => {
  region = undefined
})

describe('TrustBadges', () => {
  it('shows the four built-in reassurance badges by default', () => {
    render(<TrustBadges />)
    for (const words of [
      'Secure Checkout', '256-bit SSL encryption', 'Easy Returns', '7-day return policy',
      'Genuine Products', '100% authentic items', '24×7 Support', 'Always here to help',
    ]) {
      expect(screen.getByText(words)).toBeInTheDocument()
    }
  })

  it('promises 14 days to return in a European store', () => {
    region = { country: 'DE', isIndia: false }
    render(<TrustBadges />)
    expect(screen.getByText('14-day return policy')).toBeInTheDocument()
    expect(screen.queryByText('7-day return policy')).toBeNull()
  })

  it('offers help without naming hours in a store abroad', () => {
    storeAbroad()
    try {
      render(<TrustBadges />)
    } finally {
      storeAbroad(false)
    }
    expect(screen.getByText('Support')).toBeInTheDocument()
    expect(screen.getByText('We are happy to help')).toBeInTheDocument()
    expect(screen.queryByText('24×7 Support')).toBeNull()
  })

  it('shows the design\'s own badges, with the text optional', () => {
    const { container } = render(<TrustBadges items={[{ icon: 'truck', title: 'Free delivery', text: 'Over ₹999' }, { icon: 'gift', title: 'Gift wrap' }]} className="wrap" />)
    expect(screen.getByText('Free delivery')).toBeInTheDocument()
    expect(screen.getByText('Over ₹999')).toBeInTheDocument()
    expect(screen.getByText('Gift wrap')).toBeInTheDocument()
    expect(container.firstChild).toHaveClass('wrap')
    expect(container.querySelector(`path[d="${TRUST_ICONS.truck}"]`)).toBeInTheDocument()
  })

  it('falls back to the shield icon for an unknown icon name', () => {
    const { container } = render(<TrustBadges items={[{ icon: 'nope' as any, title: 'Odd' }]} />)
    expect(container.querySelector(`path[d="${TRUST_ICONS.shield}"]`)).toBeInTheDocument()
  })

  it('renders nothing without badges', () => {
    const { container } = render(<TrustBadges items={[]} />)
    expect(container).toBeEmptyDOMElement()
  })

  it('badgeColumns clamps the column count to 1 to 4', () => {
    expect(badgeColumns(9).gridTemplateColumns).toContain('3 * 0.75rem')
    expect(badgeColumns(0).gridTemplateColumns).toContain('1 * 0.75rem')
    expect(badgeColumns(NaN).gridTemplateColumns).toContain('1 * 0.75rem')
    expect(badgeColumns(3).gridTemplateColumns).toContain('2 * 0.75rem')
  })
})
