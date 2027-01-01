import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { OptionList, Price, ProductCard, StateCell, Stock } from '@/components/admin/channels/ChannelProductParts'
import { res, routeFetch } from '../admin-marketplace/marketplace-kit'

const standing = { states: {}, reason: null, still: 0, kept: 0, listed: 1, options: 0, active: true }
const text = (ui: React.ReactElement) => render(ui).container.textContent

describe('where a product stands on a channel', () => {
  it('names each state, counted for a product with options, with the reason', () => {
    expect(text(<StateCell channel="amazon" of={{ ...standing, states: { live: 1 } }} />)).toBe('Live')
    expect(text(<StateCell channel="amazon" of={{ ...standing, options: 7, states: { live: 5, problem: 2 }, reason: 'The price is missing' }} />)).toBe('Live 5Problem 2The price is missing')
    expect(text(<StateCell channel="amazon" of={{ ...standing, states: { blocked: 1 }, active: false }} />)).toBe("Can't be sentThe product is inactive.")
    expect(text(<StateCell channel="amazon" of={{ ...standing, listed: 0 }} />)).toBe('Not listed')
  })

  it('tells what is off and still on sale there, and when that ends', () => {
    expect(text(<StateCell channel="flipkart" of={{ ...standing, listed: 0, still: 1 }} />)).toBe('Still on sale thereWith the next stock push the stock there goes to 0 and the listing is switched off.')
    expect(text(<StateCell channel="amazon" of={{ ...standing, listed: 0, still: 1, kept: 1 }} />)).toBe("Still on sale thereAmazon stores and ships it, so its stock there can't be set to 0 from here.")
    expect(text(<StateCell channel="amazon" of={{ ...standing, listed: 0, options: 4, still: 3, kept: 2 }} />)).toContain('The stock there goes to 0 with the next stock push.2 options are stored and shipped by Amazon.')
  })

  it('shows a span of prices, and nothing for what has none', () => {
    expect(text(<Price of={{ price: 100, price_to: 250 }} />)).toBe('₹100.00 – ₹250.00')
    expect(text(<Price of={{ price: null }} />)).toBe('-')
    expect(text(<Stock of={{ stock: 1240, stock_status: 'In Stock' }} />)).toBe('1,240')
    expect(text(<Stock of={{ stock: null, stock_status: null }} />)).toBe('-')
  })

  const p = { ...standing, id: 'p2', name: 'Box', sku: 'BX', brand: null, category: null, image: null, price: 1, price_to: null, stock: 1, listed_stock: 1, stock_status: null, options: 2, theirs: 0 }

  it('says on a phone, where no column does, which number is the stock', async () => {
    const unit = { variant_id: 'v1', sub_variant_id: null, option: 'Red', sub_option: null, sku: 'BX-R', price: 1, stock: 7, listed_stock: 7, stock_status: 'In Stock', listed: true, state: 'live' as const, reason: null, still: false, theirs: false }
    routeFetch([['/products/p2', res({ units: [unit] })]])
    render(
      <ProductCard channel="amazon" row={{ p, open: true, onOpen: vi.fn() }} picked={false} toggle={null}>
        <OptionList channel="amazon" p={p} version={0} canWrite onSwitch={vi.fn()} />
      </ProductCard>
    )
    expect(screen.getByText(/₹1\.00/).closest('p')).toHaveTextContent('₹1.00 · Stock 1')
    expect((await screen.findByText('Red')).closest('li')).toHaveTextContent('₹1.00 · Stock 7')
  })

  it('shows why the options could not be loaded', async () => {
    routeFetch([['/products/p2', res({ error: 'The product is gone.' }, false)]])
    render(<OptionList channel="amazon" p={p} version={0} canWrite onSwitch={vi.fn()} />)
    expect(await screen.findByText('The product is gone.')).toBeInTheDocument()
  })
})
