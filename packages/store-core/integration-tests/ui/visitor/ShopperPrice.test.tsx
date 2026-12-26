import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'

// The store's currency comes from its region; with none, India's.
const store = vi.hoisted(() => ({ region: undefined as undefined | { currency: string; timeZone: string } }))
vi.mock('@/contexts/StoreConfigContext', () => ({ useStoreConfig: () => ({ region: store.region }) }))

import ShopperPrice, { WithShopperPrice } from '@/components/visitor/ShopperPrice'

beforeEach(() => {
  store.region = undefined
})

describe('ShopperPrice', () => {
  it('prints rupees as before', () => {
    render(<p data-testid="p"><ShopperPrice amount={1234} plain /> / <ShopperPrice amount={1234} /></p>)
    expect(screen.getByTestId('p').textContent).toBe('\u20B91,234 / \u20B91,234.00')
  })

  it('prints the store currency with its own digits', () => {
    store.region = { currency: 'USD', timeZone: 'America/New_York' }
    render(<p data-testid="p"><ShopperPrice amount={1234} plain /></p>)
    expect(screen.getByTestId('p').textContent).toBe('$1,234.00')
  })

  it('fills {amount} in a label', () => {
    store.region = { currency: 'EUR', timeZone: 'Europe/Berlin' }
    render(<p data-testid="p"><WithShopperPrice text="Free delivery above {amount}" amount={50} /></p>)
    expect(screen.getByTestId('p').textContent).toBe('Free delivery above €50.00')
  })
})
