import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'

let region: any
let store: { deliveryExtra?: boolean; storefrontOrigin?: string } = {}
vi.mock('next/link', () => ({ default: ({ href, children, prefetch: _prefetch, ...rest }: any) => <a href={href} {...rest}>{children}</a> }))
vi.mock('@/contexts/StoreConfigContext', () => ({ useStoreConfig: () => ({ region, ...store }) }))

import { TaxNote, TaxRows, useCheckoutTax, type TaxedOrder } from '@/components/shared/CheckoutTax'
import { INDIA_REGION, defaultsForCountry } from '@/lib/region/store-region'

const abroad = (country: string, over: object = {}) => ({ country, isIndia: false, ...defaultsForCountry(country), ...over })
const order = (amount: number): TaxedOrder => ({ lines: [{ productId: 'p1', amount }], country: 'US' })

function Total({ order, options }: { order: TaxedOrder | null; options?: Parameters<typeof useCheckoutTax>[1] }) {
  const tax = useCheckoutTax(order, options)
  return (
    <div>
      <TaxRows tax={tax} place="above" />
      <output>{tax.pending ? 'open' : String(tax.added)}</output>
    </div>
  )
}
const shown = () => screen.getByRole('status').textContent

describe('useCheckoutTax', () => {
  const fetchMock = vi.fn()
  beforeEach(() => {
    fetchMock.mockReset()
    vi.stubGlobal('fetch', fetchMock)
    // The next try waits three seconds; not here.
    const later = globalThis.setTimeout
    vi.stubGlobal('setTimeout', (f: () => void, ms?: number) => later(f, ms === 3000 ? 10 : ms))
  })
  afterEach(() => {
    vi.unstubAllGlobals()
  })
  const tax = (added: number) => ({ ok: true, json: async () => ({ tax: { lines: [{ name: 'Sales tax', rate: 7.25, taxable: 100, amount: added }], added, included: false } }) })

  it('asks nothing in an Indian store, or in one that charges no tax of its own', () => {
    for (const r of [INDIA_REGION, abroad('DE'), undefined]) {
      region = r
      const { unmount } = render(<Total order={order(100)} />)
      expect(shown()).toBe('0')
      unmount()
    }
    region = abroad('US', { taxRegime: 'simple', pricesIncludeTax: false })
    render(<Total order={null} />)
    expect(shown()).toBe('0')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('leaves the total open until the answer is in, tries again after a failure and asks anew for another order', async () => {
    region = abroad('US', { taxRegime: 'simple', pricesIncludeTax: false })
    fetchMock.mockResolvedValueOnce({ ok: false, status: 500 }).mockResolvedValueOnce(tax(7.25)).mockResolvedValueOnce(tax(14.5))
    const { rerender } = render(<Total order={order(100)} />)
    expect(shown()).toBe('open')
    expect(screen.getByText('Working out the tax…')).toBeInTheDocument()
    await waitFor(() => expect(shown()).toBe('7.25'))
    expect(fetchMock).toHaveBeenCalledTimes(2)
    // The same order again asks nothing; another one opens the total until it is answered.
    rerender(<Total order={order(100)} />)
    expect(fetchMock).toHaveBeenCalledTimes(2)
    rerender(<Total order={order(200)} />)
    expect(shown()).toBe('open')
    await waitFor(() => expect(shown()).toBe('14.5'))
  })

  it('waits while a form is typed into: one question for the last amount, at the address it is given', async () => {
    region = abroad('US', { taxRegime: 'simple', pricesIncludeTax: false })
    fetchMock.mockResolvedValue(tax(9))
    const options = { url: '/api/admin/taxes/preview', wait: 40 }
    const { rerender } = render(<Total order={order(1)} options={options} />)
    rerender(<Total order={order(12)} options={options} />)
    rerender(<Total order={order(124)} options={options} />)
    await waitFor(() => expect(shown()).toBe('9'))
    expect(fetchMock.mock.calls.map(c => [c[0], JSON.parse(c[1].body).lines[0].amount])).toEqual([['/api/admin/taxes/preview', 124]])
  })
})

describe('TaxNote', () => {
  beforeEach(() => {
    store = {}
  })

  it('says how prices are meant where a store abroad charges tax, and nothing anywhere else', () => {
    const note = (r: unknown, onTop?: boolean) => {
      region = r
      const { container, unmount } = render(<TaxNote onTop={onTop} />)
      const text = container.textContent
      unmount()
      return text
    }
    expect(note(abroad('DE', { taxRegime: 'simple', pricesIncludeTax: true }))).toBe('Tax included')
    expect(note(abroad('US', { taxRegime: 'simple', pricesIncludeTax: false }))).toBe('')
    expect(note(abroad('US', { taxRegime: 'simple', pricesIncludeTax: false }), true)).toBe('Tax is added at checkout')
    expect(note(abroad('DE'), true) + note(INDIA_REGION, true) + note(undefined, true)).toBe('')
  })

  it('says in a store that charges for delivery that it comes on top, linked to the shipping policy', () => {
    region = abroad('DE', { taxRegime: 'simple', pricesIncludeTax: true })
    store = { deliveryExtra: true }
    const { container, rerender } = render(<TaxNote />)
    expect(container.textContent).toBe('Tax included, plus delivery')
    expect(screen.getByRole('link', { name: 'delivery' })).toHaveAttribute('href', '/legal/shipping-policy')
    rerender(<TaxNote plain />)
    expect(container.textContent).toBe('Tax included, plus delivery')
    expect(screen.queryByRole('link')).toBeNull()
    rerender(<TaxNote digital />)
    expect(container.textContent).toBe('Tax included')
    region = abroad('DE')
    rerender(<TaxNote />)
    expect(container.textContent).toBe('Plus delivery')
    rerender(<TaxNote digital />)
    expect(container).toBeEmptyDOMElement()
  })

  it('links from the business portal to the shop, where the policy stands', () => {
    region = abroad('DE')
    store = { deliveryExtra: true, storefrontOrigin: 'https://brezel.example' }
    render(<TaxNote onTop />)
    expect(screen.getByRole('link', { name: 'delivery' })).toHaveAttribute('href', 'https://brezel.example/legal/shipping-policy')
  })
})
