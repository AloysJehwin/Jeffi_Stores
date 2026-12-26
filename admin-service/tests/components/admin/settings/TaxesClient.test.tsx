import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import { render, screen, cleanup, fireEvent, waitFor, within } from '@testing-library/react'

const h = vi.hoisted(() => ({ write: true, showToast: vi.fn() }))
vi.mock('@/contexts/AdminScopesContext', () => ({ useCanWrite: () => h.write }))
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast: h.showToast }) }))
vi.mock('@/components/admin/kit/layout', () => ({
  PageHeader: ({ title, actions }: any) => (
    <header>
      <h1>{title}</h1>
      {actions}
    </header>
  ),
  Card: ({ title, hint, action, children }: any) => (
    <section aria-label={title}>
      {action}
      {hint && <p>{hint}</p>}
      {children}
    </section>
  ),
}))
vi.mock('@/components/admin/kit/actions', () => ({
  ActionButton: ({ action }: any) => (
    <button type="button" onClick={() => action.onClick?.()} disabled={action.busy || (!!action.scope && !h.write)}>
      {action.label}
    </button>
  ),
}))
vi.mock('@/components/admin/AdminSelect', () => ({
  default: ({ ariaLabel, value, options, onChange, disabled }: any) => (
    <select aria-label={ariaLabel} value={value} disabled={disabled} onChange={e => onChange?.(e.target.value)}>
      {options.map((o: any) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  ),
}))

import TaxesClient from '@admin/app/(admin)/admin/settings/taxes/TaxesClient'
import type { StoredTaxRate } from '@/lib/tax/rates'

const rate = (over: Partial<StoredTaxRate>): StoredTaxRate => ({ id: 'r1', name: 'VAT', country: 'DE', region: null, regionName: null, taxClass: 'standard', rate: 19, onTop: false, onShipping: true, ...over })
const fetchMock = vi.fn()
const sent = () => JSON.parse(fetchMock.mock.calls.at(-1)![1].body)
const save = () => fireEvent.click(screen.getByRole('button', { name: 'Save taxes' }))

describe('TaxesClient', () => {
  beforeEach(() => {
    h.write = true
    h.showToast.mockReset()
    fetchMock.mockReset()
    vi.stubGlobal('fetch', fetchMock)
  })
  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
  })

  it("starts from the usual rates of the store's country and saves the switch with them", async () => {
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ rates: [rate({}), rate({ id: 'r2', taxClass: 'reduced', rate: 7 })] }) })
    const { container } = render(<TaxesClient initialRates={[]} charge={false} storeCountry="DE" taxId="" />)
    expect((container.firstChild as HTMLElement).className).toContain('p-4 sm:p-6')
    expect(screen.getByText('No tax rates yet')).toBeTruthy()
    expect(screen.getByText('None saved')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Add the usual rates for Germany' }))
    expect((screen.getAllByLabelText('Rate (%)') as HTMLInputElement[]).map(i => i.value)).toEqual(['19', '7'])
    expect(screen.getByRole('region', { name: 'Rates' }).textContent).toContain('EU countries without a rate of their own take the rate for Germany.')
    fireEvent.click(screen.getByRole('switch', { name: 'Charge tax' }))
    save()
    await waitFor(() => expect(h.showToast).toHaveBeenCalledWith('Taxes saved', 'success'))
    expect(fetchMock.mock.calls[0][0]).toBe('/api/admin/taxes')
    expect(sent()).toMatchObject({
      charge: true,
      pricesIncludeTax: true,
      loadedIds: [],
      rates: [
        { id: null, name: 'VAT', country: 'DE', region: null, taxClass: 'standard', rate: 19, onTop: false, onShipping: true },
        { id: null, taxClass: 'reduced', rate: 7 },
      ],
    })
  })

  it('takes a rate for one state, which can come on top, and drops both with the country', async () => {
    fetchMock.mockResolvedValue({ ok: false, json: async () => ({ error: 'Enter a rate from 0 to 99.999.', rate: 1 }) })
    render(<TaxesClient initialRates={[rate({ name: 'GST', country: 'CA', rate: 5 })]} charge pricesIncludeTax={false} storeCountry="CA" taxId="123456789 RT0001" />)
    expect(screen.getByText('123456789 RT0001')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Add rate' }))
    const second = within(screen.getByRole('listitem', { name: 'Rate 2' }))
    expect(second.queryByRole('switch', { name: "Charged besides the country's rate" })).toBeNull()
    fireEvent.change(second.getByLabelText('State or province'), { target: { value: 'QC' } })
    fireEvent.click(second.getByRole('switch', { name: "Charged besides the country's rate" }))
    fireEvent.click(second.getByRole('switch', { name: 'Also on delivery' }))
    save()
    await waitFor(() => expect(screen.getByRole('alert').textContent).toBe('Rate 2: Enter a rate from 0 to 99.999.'))
    expect(sent()).toMatchObject({ charge: true, pricesIncludeTax: false, loadedIds: ['r1'] })
    expect(sent().rates[1]).toMatchObject({ name: 'GST', country: 'CA', region: 'QC', rate: null, onTop: true, onShipping: false })

    fireEvent.change(second.getByLabelText('Country'), { target: { value: 'FR' } })
    expect(second.queryByLabelText('State or province')).toBeNull()
    save()
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2))
    expect(sent().rates[1]).toMatchObject({ country: 'FR', region: null, onTop: false })
  })

  it('leaves the tax out of the prices by default where shops do, and shows nothing to change without the right', () => {
    h.write = false
    render(<TaxesClient initialRates={[rate({ name: 'Sales tax', country: 'US', region: 'CA', regionName: 'California', rate: 7.25 })]} charge={false} storeCountry="US" taxId="" />)
    expect(screen.getByText('Checkout adds the tax to the price.')).toBeTruthy()
    expect((screen.getByLabelText('State or province') as HTMLSelectElement).value).toBe('CA')
    for (const control of [screen.getByLabelText('Rate (%)'), screen.getByRole('button', { name: 'Remove rate' }), screen.getByRole('button', { name: 'Save taxes' })]) {
      expect((control as HTMLButtonElement).disabled).toBe(true)
    }
  })
})
