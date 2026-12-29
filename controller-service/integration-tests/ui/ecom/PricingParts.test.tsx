import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'

const replace = vi.hoisted(() => vi.fn())
vi.mock('next/navigation', () => ({ useRouter: () => ({ replace, push: vi.fn(), refresh: vi.fn() }), usePathname: () => '/pricing' }))
// AdminSelect opens a portal; a plain select stands in for it.
vi.mock('@/components/admin/AdminSelect', () => ({
  default: ({ id, value, options, onChange }: { id?: string; value?: string; options: { value: string; label: string }[]; onChange?: (v: string) => void }) => (
    <select id={id} value={value} onChange={e => onChange?.(e.target.value)}>
      {options.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
  ),
}))

import CountryPicker from '@controller/app/(ecom)/ecom/pricing/CountryPicker'
import PriceSizes from '@controller/app/(ecom)/ecom/pricing/PriceSizes'
import UnitPrices from '@controller/app/(ecom)/ecom/pricing/UnitPrices'
import { bookMoney, splitTax, type PlanPriceBook } from '@controller/lib/region/plan-price-book'

afterEach(cleanup)

const GST = { name: 'GST', rate: 0.18, shown: true }
const m = (total: number) => splitTax(total, GST)
const india: PlanPriceBook = {
  country: 'IN', currency: 'INR', fx: null, tax: GST, yearlyMonths: 10, at: '2026-12-28T00:00:00.000Z', offer: null, addons: [],
  plans: [
    { slug: 'grow', name: 'Grow', tier: 2, defaultSize: 'small', sizes: [{ size: 'small', month: m(1180), year: m(11800), dedicatedDb: { month: m(2360), year: m(23600) } }] },
    { slug: 'scale', name: 'Scale', tier: 3, defaultSize: 'medium', sizes: [{ size: 'medium', month: m(2950), year: m(29500) }] },
  ],
  units: [
    { id: 'sms', amount: 0.3 },
    { id: 'invoice', amount: 1 },
    { id: 'site_design_ai', amount: 1000, list: 2000 },
    { id: 'studio_change', amount: 20, freePerWeek: 1 },
  ],
}
const abroad: PlanPriceBook = { ...india, country: 'DE', tax: { name: null, rate: 0, shown: false } }

describe('the pricing page’s parts', () => {
  it('list what each use costs from the wallet, with a lower price’s usual one and the free ones a week', async () => {
    render(await UnitPrices({ book: india }))
    expect(screen.getByText('Pay as you use')).toBeInTheDocument()
    expect(document.querySelector('[data-unit="sms"]')?.textContent).toContain(`SMS${bookMoney(india, 0.3)} each`)
    expect(document.querySelector('[data-unit="studio_change"]')?.textContent).toContain(`1 free a week, then ${bookMoney(india, 20)} each`)
    expect(document.querySelector('[data-unit="whatsapp"]')).toBeNull()
    expect(screen.getByText('GST is paid when you top up the wallet, not on each use.')).toBeInTheDocument()
    cleanup()
    render(await UnitPrices({ book: abroad }))
    expect(screen.getByText('No tax is added to these prices.')).toBeInTheDocument()
  })

  it('put the designs in a group of their own after the wallet’s sentence: paid once at sign-up, GST included', async () => {
    render(await UnitPrices({ book: india }))
    const design = document.querySelector('[data-group="design"]')!
    expect(design.textContent).toContain('Store design')
    expect(design.textContent).toContain('Paid once at sign-up, GST included')
    const row = design.querySelector('[data-unit="site_design_ai"]')?.textContent
    expect(row).toContain(`Was ${bookMoney(india, 2000)}`)
    expect(row).toContain(bookMoney(india, 1000))
    expect(row).not.toContain('each')
    expect(document.querySelector('[data-group="ai"] [data-unit="site_design_ai"]')).toBeNull()
    const wallet = screen.getByText('GST is paid when you top up the wallet, not on each use.')
    expect(wallet.compareDocumentPosition(design) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    cleanup()
    render(await UnitPrices({ book: abroad }))
    expect(document.querySelector('[data-group="design"]')?.textContent).toContain('Paid once at sign-up')
    expect(document.querySelector('[data-group="design"]')?.textContent).not.toContain('GST')
  })

  it('show nothing per use when the book has no unit prices', async () => {
    expect(await UnitPrices({ book: { ...india, units: [] } })).toBeNull()
  })

  it('show every size a year at a time, with its own database, and a dash where a plan has no such size', () => {
    render(<PriceSizes book={india} interval="yearly" />)
    const cell = document.querySelector('[data-size-price="grow:small"]')?.textContent
    expect(cell).toContain(`${bookMoney(india, 11800)}/yr`)
    expect(cell).toContain(`${bookMoney(india, 23600)} with its own database`)
    expect(screen.getAllByLabelText('Not on this plan').length).toBeGreaterThan(0)
    expect(screen.getByText('Prices by server size')).toBeInTheDocument()
  })

  it('say what each server size is', () => {
    const sizes = (['shared', 'basic', 'small', 'medium', 'large', 'xlarge'] as const).map(size => ({ size, month: m(1180), year: m(11800) }))
    render(<PriceSizes book={{ ...india, plans: [{ ...india.plans[0], sizes }] }} interval="monthly" />)
    expect(screen.getAllByText('Your own server with the database on it, backed up every night.').length).toBeGreaterThan(0)
    expect(document.body.textContent).not.toMatch(/compute\.preset/)
  })

  it('ask for another country’s prices in the address, without scrolling', () => {
    render(<CountryPicker value="IN" options={[{ value: 'IN', label: 'India' }, { value: 'DE', label: 'Germany' }]} />)
    fireEvent.change(screen.getByLabelText('Prices for'), { target: { value: 'DE' } })
    expect(replace).toHaveBeenCalledWith('/pricing?country=DE', { scroll: false })
  })
})
