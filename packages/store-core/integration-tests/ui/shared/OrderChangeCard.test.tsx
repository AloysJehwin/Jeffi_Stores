import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { defaultsForCountry } from '@/lib/region/store-region'
import { readerLocale } from '../../../tests/helpers/next-intl'

const store = vi.hoisted(() => ({ region: undefined as any }))
vi.mock('@/contexts/StoreConfigContext', async importOriginal => ({
  ...(await importOriginal<object>()),
  useStoreConfig: () => ({ flags: {}, region: store.region }),
}))

import OrderChangeCard, { type PendingOrderChange } from '@/components/shared/OrderChangeCard'

const change = (over: Partial<PendingOrderChange> = {}): PendingOrderChange => ({
  id: 'adj1',
  status: 'pending_customer',
  settlement_type: 'refund',
  net_diff: '-500.00',
  old_total: '2124.00',
  new_total: '1624.00',
  lines: [
    { action: 'quantity', old: { name: 'Halo Speaker', quantity: 2, unit: null }, new: { productName: 'Halo Speaker', quantity: 1, unit: null, total: 1000 } },
    { action: 'remove', old: { name: 'Cable', quantity: 3, unit: 'm' }, new: null },
    { action: 'switch', old: { name: 'Black Strap', quantity: 1, unit: null }, new: { productName: 'Blue Strap', quantity: 1, unit: null, total: 120 } },
  ],
  ...over,
})
const text = (s: string) => (_: string, el: Element | null) => el?.tagName === 'P' && el.textContent === s
const mount = (c: PendingOrderChange, props: Partial<Parameters<typeof OrderChangeCard>[0]> = {}) => {
  const onConfirm = vi.fn()
  const onDecline = vi.fn()
  render(<OrderChangeCard change={c} busy={false} onConfirm={onConfirm} onDecline={onDecline} {...props} />)
  return { onConfirm, onDecline }
}

describe('OrderChangeCard', () => {
  beforeEach(() => {
    store.region = undefined
  })
  afterEach(() => readerLocale())

  it('shows each line before and after, the refund, and answers with the change', () => {
    const { onConfirm, onDecline } = mount(change())
    expect(screen.getByRole('heading', { name: 'Changes to your order need your approval' })).toBeInTheDocument()
    const lines = screen.getAllByRole('listitem').map(li => li.textContent)
    expect(lines).toEqual(['Halo Speaker: 2 → 1', 'Remove Cable (3 m)', 'Black Strap → Blue Strap (1)'])
    expect(screen.getByText('Cable')).toHaveClass('line-through')
    expect(screen.getByText(text("We'll refund ₹500.00 to your original payment."))).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Confirm changes' }))
    expect(onConfirm).toHaveBeenCalledWith('adj1')
    fireEvent.click(screen.getByRole('button', { name: 'Decline' }))
    expect(onDecline).toHaveBeenCalledWith('adj1')
  })

  it('reads the other way round on Arabic pages: the arrows turn, names and quantities keep their own way', () => {
    readerLocale('ar')
    mount(change())
    const arrows = screen.getAllByText('→')
    expect(arrows).toHaveLength(2)
    for (const arrow of arrows) expect(arrow).toHaveClass('inline-block', 'rtl:-scale-x-100')
    expect([...document.querySelectorAll('li bdi')].map(b => b.textContent)).toEqual(['Halo Speaker', '2', '1', 'Cable', 'Black Strap', 'Blue Strap', '1'])
    // Inside a sentence the quantity is only text: it carries the marks that keep "3 m" from reading "m 3".
    expect(screen.getAllByRole('listitem')[1].textContent).toBe('Remove Cable (\u20683 m\u2069)')
  })

  it("keeps the page's direction inside a designed section, where a text of the design takes its own", () => {
    readerLocale('ar')
    const css = readFileSync(join(__dirname, '../../../src/styles/globals.css'), 'utf8')
    const ownWay = css.match(/\n:where\((\[dir='rtl'\] \[data-code-section\] .*)\) \{\n\s*unicode-bidi: plaintext;/)![1]
    render(
      <div dir="rtl">
        <section data-code-section="s">
          <p>Everything you do with us.</p>
          <OrderChangeCard change={change()} busy={false} onConfirm={vi.fn()} onDecline={vi.fn()} />
        </section>
      </div>,
    )
    expect(screen.getByText('Everything you do with us.').matches(ownWay)).toBe(true)
    for (const line of screen.getAllByRole('listitem')) expect(line.matches(ownWay)).toBe(false)
  })

  it('names what an order not paid yet now costs, and an extra to pay with the way to pay it', () => {
    mount(change({ settlement_type: 'none', unpaid: true, net_diff: '-500.00' }), { payment: <div>pay picker</div> })
    expect(screen.getByText(text('You pay ₹1,624.00 instead of ₹2,124.00.'))).toBeInTheDocument()
    // The way to pay shows only when there is something to pay.
    expect(screen.queryByText('pay picker')).not.toBeInTheDocument()
  })

  it('asks the customer to pay an extra on confirm, abroad in the store’s money', () => {
    store.region = { country: 'DE', isIndia: false, ...defaultsForCountry('DE') }
    mount(change({ settlement_type: 'collect', net_diff: '150.50', status: 'awaiting_payment' }), { payment: <div>pay picker</div> })
    expect(screen.getByRole('heading', { name: 'Complete the payment to apply the changes' })).toBeInTheDocument()
    expect(screen.getByText(text("An extra €150.50 is payable — you'll pay it securely on confirm."))).toBeInTheDocument()
    expect(screen.getByText('pay picker')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Confirm & pay €150.50' })).toBeInTheDocument()
  })

  it('says the new cash-on-delivery total, or that nothing changes, and waits while busy', () => {
    mount(change({ settlement_type: 'cod_adjust' }))
    expect(screen.getByText(text('Your new total is ₹1,624.00, payable on delivery.'))).toBeInTheDocument()
    render(<OrderChangeCard change={change({ settlement_type: 'none', net_diff: '0', new_total: '2124.00' })} busy onConfirm={vi.fn()} onDecline={vi.fn()} />)
    expect(screen.getByText(text('No change to what you pay.'))).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Processing…' })).toBeDisabled()
    expect(screen.getAllByRole('button', { name: 'Decline' }).at(-1)).toBeDisabled()
  })
})
