import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react'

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
      <option value="" />
      {options.map((o: any) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  ),
}))

const region = vi.hoisted(() => ({ value: {} as Record<string, unknown> }))
vi.mock('@/lib/region/store-region-server', () => ({ getStoreRegion: async () => region.value }))
vi.mock('@/lib/shipping/zones-load', () => ({ loadShippingZones: async () => [] }))
vi.mock('@/components/admin/integrations/Ship24Card', () => ({ default: () => <div data-testid="ship24-card" /> }))
vi.mock('next/navigation', () => ({ notFound: () => { throw new Error('not found') } }))

import ShippingZonesClient from '@admin/app/(admin)/admin/settings/shipping/ShippingZonesClient'
import ShippingZonesPage from '@admin/app/(admin)/admin/settings/shipping/page'
import type { ShippingZone } from '@/lib/shipping/zones'

const zone = (over: Partial<ShippingZone>): ShippingZone => ({
  id: 'z1',
  name: 'Germany',
  countries: ['DE'],
  postcodes: [],
  sortOrder: 0,
  baseRate: 4.9,
  weightBands: [],
  freeThreshold: 50,
  transitDaysMin: 1,
  transitDaysMax: 3,
  isActive: true,
  ...over,
})
const fetchMock = vi.fn()
const sent = () => JSON.parse(fetchMock.mock.calls.at(-1)![1].body).zones

describe('ShippingZonesClient', () => {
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

  it('starts a store with no zones from its own country and saves what was typed', async () => {
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ zones: [zone({ id: 'new' })] }) })
    render(<ShippingZonesClient initialZones={[]} storeCountry="DE" currency="EUR" />)
    expect(screen.getByText('No shipping zones yet')).toBeTruthy()
    fireEvent.click(screen.getAllByRole('button', { name: 'Add zone' })[0])
    expect(screen.queryByText('No shipping zones yet')).toBeNull()
    expect(screen.getByRole('button', { name: 'Remove Germany' })).toBeTruthy()
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Home' } })
    fireEvent.change(screen.getByLabelText('Price (EUR)'), { target: { value: '4.90' } })
    fireEvent.change(screen.getByLabelText('Free from (EUR)'), { target: { value: '50' } })
    fireEvent.change(screen.getByLabelText('Postcodes'), { target: { value: '10115\nBT*, 20000...29999' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add EU countries' }))
    fireEvent.click(screen.getByRole('button', { name: 'Save zones' }))
    await waitFor(() => expect(h.showToast).toHaveBeenCalledWith('Shipping zones saved', 'success'))
    expect(fetchMock.mock.calls[0][0]).toBe('/api/admin/shipping-zones')
    expect(fetchMock.mock.calls[0][1].method).toBe('PUT')
    const [saved] = sent()
    expect(saved).toMatchObject({ id: null, name: 'Home', postcodes: ['10115', 'BT*', '20000...29999'], baseRate: 4.9, weightBands: [], freeThreshold: 50, transitDaysMin: null, transitDaysMax: null, isActive: true })
    expect(saved.countries[0]).toBe('DE')
    expect(saved.countries).toContain('FR')
    expect(saved.countries).toHaveLength(27)
  })

  it('prices by weight bands, keeps the order and shows which zone the server refused', async () => {
    fetchMock.mockResolvedValue({ ok: false, json: async () => ({ error: 'Add at least one country.', zone: 0 }) })
    render(<ShippingZonesClient initialZones={[zone({}), zone({ id: 'z2', name: 'EU', countries: ['FR'], baseRate: 0, weightBands: [{ upToKg: 0.5, price: 9.9 }] })]} storeCountry="DE" currency="EUR" />)
    expect((screen.getByLabelText('Up to kg') as HTMLInputElement).value).toBe('0.5')
    fireEvent.click(screen.getAllByRole('button', { name: 'Move down' })[0])
    fireEvent.click(screen.getAllByRole('button', { name: 'Weight' })[1])
    fireEvent.click(screen.getAllByRole('button', { name: 'Add band' })[1])
    const kgs = screen.getAllByLabelText('Up to kg')
    fireEvent.change(kgs[kgs.length - 1], { target: { value: '2' } })
    const prices = screen.getAllByLabelText('Price (EUR)')
    fireEvent.change(prices[prices.length - 1], { target: { value: '7' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save zones' }))
    await waitFor(() => expect(screen.getByRole('alert').textContent).toBe('Zone 1: Add at least one country.'))
    expect(h.showToast).toHaveBeenCalledWith('Add at least one country.', 'error')
    const [first, second] = sent()
    expect([first.id, second.id]).toEqual(['z2', 'z1'])
    expect(first.weightBands).toEqual([{ upToKg: 0.5, price: 9.9 }])
    expect(second.weightBands).toEqual([{ upToKg: 2, price: 7 }])
  })

  it('sends an empty price as null and a half-filled band as it is, never the hidden flat price', async () => {
    fetchMock.mockResolvedValue({ ok: false, json: async () => ({ error: 'Enter a price of 0 or more.', zone: 0 }) })
    // Each refused save ends with its toast, after the button is free again.
    const save = async (n: number) => {
      fireEvent.click(screen.getByRole('button', { name: 'Save zones' }))
      await waitFor(() => expect(h.showToast).toHaveBeenCalledTimes(n))
      return sent()[0]
    }
    render(<ShippingZonesClient initialZones={[]} storeCountry="DE" currency="EUR" />)
    fireEvent.click(screen.getAllByRole('button', { name: 'Add zone' })[0])
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Home' } })
    expect(await save(1)).toMatchObject({ baseRate: null, weightBands: [] })

    fireEvent.change(screen.getByLabelText('Price (EUR)'), { target: { value: '0' } })
    expect((await save(2)).baseRate).toBe(0)

    fireEvent.click(screen.getByRole('button', { name: 'Weight' }))
    expect(await save(3)).toMatchObject({ baseRate: null, weightBands: [] })

    fireEvent.change(screen.getByLabelText('Up to kg'), { target: { value: '2' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add band' }))
    expect(await save(4)).toMatchObject({ baseRate: null, weightBands: [{ upToKg: 2, price: null }] })
  })

  it('sends the ids it loaded, and after a save the saved ones', async () => {
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ zones: [zone({ id: 'z9' })] }) })
    render(<ShippingZonesClient initialZones={[zone({}), zone({ id: 'z2', name: 'EU', countries: ['FR'] })]} storeCountry="DE" currency="EUR" />)
    fireEvent.click(screen.getByRole('button', { name: 'Save zones' }))
    await waitFor(() => expect(h.showToast).toHaveBeenCalledTimes(1))
    expect(JSON.parse(fetchMock.mock.calls[0][1].body).loadedIds).toEqual(['z1', 'z2'])
    fireEvent.click(screen.getByRole('button', { name: 'Save zones' }))
    await waitFor(() => expect(h.showToast).toHaveBeenCalledTimes(2))
    expect(JSON.parse(fetchMock.mock.calls[1][1].body).loadedIds).toEqual(['z9'])
  })

  it('offers nothing to change without settings:write', () => {
    h.write = false
    render(<ShippingZonesClient initialZones={[zone({})]} storeCountry="DE" currency="EUR" />)
    expect((screen.getByLabelText('Name') as HTMLInputElement).disabled).toBe(true)
    expect((screen.getByRole('button', { name: 'Save zones' }) as HTMLButtonElement).disabled).toBe(true)
    expect((screen.getByRole('button', { name: 'Delete zone' }) as HTMLButtonElement).disabled).toBe(true)
    expect((screen.getByRole('switch', { name: 'Active' }) as HTMLButtonElement).disabled).toBe(true)
  })
})

describe('the shipping page', () => {
  it('offers automatic tracking below the zones of a store abroad, and does not exist in India', async () => {
    region.value = { country: 'DE', currency: 'EUR', isIndia: false }
    const { container } = render(await ShippingZonesPage())
    expect(screen.getByTestId('ship24-card')).toBeTruthy()
    expect((container.firstChild as HTMLElement).className).toContain('p-4 sm:p-6')
    region.value = { country: 'IN', currency: 'INR', isIndia: true }
    await expect(ShippingZonesPage()).rejects.toThrow('not found')
  })
})
