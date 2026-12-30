import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import LineAddonOffers, { clearLineAddonCache } from '@/components/admin/line-items/LineAddonOffers'
import { newLineItem, type LineItem } from '@/components/admin/LineItemsSection'

let region: Record<string, unknown> | undefined
vi.mock('@/contexts/StoreConfigContext', async importOriginal => {
  const actual = await importOriginal<typeof import('@/contexts/StoreConfigContext')>()
  return { ...actual, useStoreConfig: () => ({ ...actual.useStoreConfig(), region }) }
})

const addon = (over: Record<string, unknown>) => ({
  id: 'a1',
  kind: 'service',
  name: 'Fitting',
  description: null,
  price: 500,
  gst_rate: 18,
  hsn_code: '9987',
  gst_from_product: false,
  duration_months: null,
  cover_type: null,
  per_unit: true,
  applies_to_all: true,
  is_active: true,
  targets: [],
  ...over,
})

const ADDONS = [
  addon({}),
  addon({ id: 'w1', kind: 'warranty', name: 'Care plan', price: 1000, duration_months: 24, cover_type: 'warranty', per_unit: false }),
  addon({ id: 'a3', name: 'Polish', targets: [{ variant_id: 'v1', sub_variant_id: null, enabled: false, price: null }] }),
]

const line = (): LineItem => ({
  ...newLineItem(true),
  id: 'L1',
  product_id: 'p1',
  product_name: 'Pump',
  variant_id: 'v1',
  variant_name: '1 inch',
  quantity: 3,
})

beforeEach(() => {
  clearLineAddonCache()
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ addons: ADDONS }) })))
})

describe('LineAddonOffers', () => {
  it('lists offers for the line variant, hiding one switched off for it', async () => {
    render(<LineAddonOffers line={line()} items={[]} onInsert={() => {}} />)
    expect(await screen.findByRole('button', { name: 'Add Fitting' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Add Care plan' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Add Polish' })).toBeNull()
    expect(fetch).toHaveBeenCalledWith('/api/admin/products/p1/addons', expect.anything())
  })

  it('inserts it at its price abroad, with no GST rate', async () => {
    region = { country: 'DE', currency: 'EUR', timeZone: 'Europe/Berlin', taxRegime: 'simple', fyStartMonth: 1, isIndia: false }
    const onInsert = vi.fn()
    render(<LineAddonOffers line={line()} items={[]} onInsert={onInsert} />)
    fireEvent.click(await screen.findByRole('button', { name: 'Add Fitting' }))
    region = undefined
    expect(onInsert.mock.calls[0][0]).toMatchObject({ gst_rate: '0', unit_price: 500 })
  })

  it('inserts a custom line carrying the add-on price, tax and quantity', async () => {
    const onInsert = vi.fn()
    render(<LineAddonOffers line={line()} items={[]} onInsert={onInsert} />)
    fireEvent.click(await screen.findByRole('button', { name: 'Add Fitting' }))
    expect(onInsert).toHaveBeenCalledTimes(1)
    expect(onInsert.mock.calls[0][0]).toMatchObject({
      product_name: 'Fitting - Pump / 1 inch',
      hsn_code: '9987',
      gst_rate: '18',
      quantity: 3,
      unit: 'NOS',
      unit_price: 500,
      mrp: 0,
      discount_pct: 0,
      is_custom: true,
      product_id: null,
      addon_of: 'L1',
      addon_id: 'a1',
      addon_per_unit: true,
    })
    fireEvent.click(screen.getByRole('button', { name: 'Add Care plan' }))
    expect(onInsert.mock.calls[1][0]).toMatchObject({ product_name: expect.stringContaining('Care plan (2 years)'), quantity: 1, unit_price: 1000, addon_per_unit: false })
  })

  it('disables an offer already added for this line', async () => {
    const added: LineItem = { ...newLineItem(true), id: 'X', addon_of: 'L1', addon_id: 'a1' }
    render(<LineAddonOffers line={line()} items={[line(), added]} onInsert={() => {}} />)
    const btn = (await screen.findByRole('button', { name: 'Fitting added' })) as HTMLButtonElement
    expect(btn.disabled).toBe(true)
    expect((screen.getByRole('button', { name: 'Add Care plan' }) as HTMLButtonElement).disabled).toBe(false)
  })

  it('renders nothing when the request fails', async () => {
    vi.mocked(fetch).mockResolvedValueOnce({ ok: false, status: 403, json: async () => ({}) } as never)
    const { container } = render(<LineAddonOffers line={line()} items={[]} onInsert={() => {}} />)
    await waitFor(() => expect(fetch).toHaveBeenCalled())
    expect(container.textContent).toBe('')
  })
})
