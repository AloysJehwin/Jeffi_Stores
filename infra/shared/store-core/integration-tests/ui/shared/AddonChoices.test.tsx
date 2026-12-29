import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import AddonChoices from '@/components/shared/AddonChoices'
import CartLineAddons, { AddonLineList } from '@/components/shared/CartLineAddons'
import type { PricedOffer } from '@/lib/catalog/product-addons-shared'

const offer = (over: Partial<PricedOffer>): PricedOffer => ({
  id: 'a1',
  kind: 'service',
  name: 'Fitting',
  description: null,
  duration_months: null,
  cover_type: null,
  per_unit: true,
  price: 500,
  gst_rate: 18,
  hsn_code: '9987',
  charged_price: 500,
  ...over,
})

const FIT = offer({})
const CARE = offer({ id: 'w1', kind: 'warranty', name: 'Care plan', duration_months: 24, cover_type: 'warranty', per_unit: false, price: 1000, charged_price: 1000 })

describe('AddonChoices', () => {
  it('groups services and warranty, ticks through onToggle and totals the picked ones by quantity', () => {
    const onToggle = vi.fn()
    render(<AddonChoices offers={[FIT, CARE]} selected={['a1', 'w1']} onToggle={onToggle} quantity={3} />)
    expect(screen.getByText('Add a service')).toBeTruthy()
    expect(screen.getByText('Protect it')).toBeTruthy()
    expect(screen.getByText('· 2 years warranty')).toBeTruthy()
    fireEvent.click(screen.getAllByRole('checkbox')[0])
    expect(onToggle).toHaveBeenCalledWith('a1')
    // 3 × 500 per unit + 1000 once.
    expect(screen.getByText('Services and cover added: ₹2,500.00')).toBeTruthy()
  })

  it('charges a per-unit service once on a measured line', () => {
    render(<AddonChoices offers={[FIT]} selected={['a1']} onToggle={() => {}} quantity={2.5} measured />)
    expect(screen.getByText('Services and cover added: ₹500.00')).toBeTruthy()
    expect(screen.getByText('once')).toBeTruthy()
  })

  it("keeps a service's own name and description in their own direction, so an English sentence ends with its mark in an Arabic shop", () => {
    render(<AddonChoices offers={[offer({ description: 'We set the stand up at your desk.' })]} selected={[]} onToggle={() => {}} quantity={1} />)
    expect(screen.getByText('Fitting').tagName).toBe('BDI')
    expect(screen.getByText('We set the stand up at your desk.').tagName).toBe('BDI')
  })

  it('shows one kind as chips and nothing when none is offered', () => {
    const { container, rerender } = render(<AddonChoices offers={[FIT, CARE]} selected={['w1']} onToggle={() => {}} quantity={1} layout="chips" show="warranty" total={false} />)
    const chip = screen.getByRole('button', { name: /Care plan/ })
    expect(chip.getAttribute('aria-pressed')).toBe('true')
    expect(screen.queryByText('Fitting')).toBeNull()
    expect(screen.queryByText(/Services and cover added/)).toBeNull()
    rerender(<AddonChoices offers={[FIT]} selected={[]} onToggle={() => {}} quantity={1} show="warranty" />)
    expect(container.innerHTML).toBe('')
  })
})

describe('CartLineAddons', () => {
  it('sends the next set of ids when a box is ticked or cleared', async () => {
    const onChange = vi.fn(async () => {})
    const item = { id: 'c1', addons: [{ addon_id: 'w1', total: 1000 } as any], available_addons: [FIT, CARE] }
    render(<CartLineAddons item={item} onChange={onChange} />)
    expect(screen.getByText('Services & cover on this item: ₹1,000.00')).toBeTruthy()
    fireEvent.click(screen.getAllByRole('checkbox')[0])
    await waitFor(() => expect(onChange).toHaveBeenCalledWith(['w1', 'a1']))
    fireEvent.click(screen.getAllByRole('checkbox')[1])
    await waitFor(() => expect(onChange).toHaveBeenLastCalledWith([]))
  })

  it('renders nothing for a line with no offers', () => {
    const { container } = render(<CartLineAddons item={{ id: 'c1' }} onChange={() => {}} />)
    expect(container.innerHTML).toBe('')
  })

  it('lists picked add-ons read-only with their cover and quantity', () => {
    render(<AddonLineList addons={[{ name: 'Care plan', kind: 'warranty', duration_months: 6, quantity: 1, total: 1000 }, { name: 'Fitting', kind: 'service', quantity: 2, total: 1000 }]} />)
    expect(screen.getByText(/\+ Care plan \(6 months\)/)).toBeTruthy()
    expect(screen.getByText(/\+ Fitting × 2/)).toBeTruthy()
  })
})
