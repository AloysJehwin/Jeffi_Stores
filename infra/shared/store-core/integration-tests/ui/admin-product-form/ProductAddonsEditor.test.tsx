import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { ProductAddonsEditor, ProductAddonsHiddenInput, useProductAddons } from '@/components/admin/product-form/ProductAddonsEditor'
import { defaultsForCountry } from '@/lib/region/store-region'

// The store's region; unset reads as India.
const store = vi.hoisted(() => ({ region: undefined as any }))
vi.mock('@/contexts/StoreConfigContext', async importOriginal => {
  const orig = await importOriginal<any>()
  return { ...orig, useStoreConfig: () => ({ ...orig.useStoreConfig(), region: store.region }) }
})

const LEAVES = [
  { variant_id: 'v1', variant_name: '1/2 inch', variant_sku: 'V-1', sub_variant_id: null, sub_variant_name: null, sku: null, price: 400 },
  { variant_id: 'v2', variant_name: '1 inch', variant_sku: 'V-2', sub_variant_id: null, sub_variant_name: null, sku: null, price: 700 },
]

function Harness({ kind }: { kind: 'service' | 'warranty' }) {
  const state = useProductAddons('p1', null, () => {})
  return (
    <form data-testid="form">
      <ProductAddonsEditor kind={kind} state={state} productGst={5} productHsn="4010" />
      <ProductAddonsHiddenInput state={state} />
    </form>
  )
}

const posted = () => {
  const input = screen.getByTestId('form').querySelector('input[name="_addons"]') as HTMLInputElement | null
  return input ? JSON.parse(input.value) : null
}

beforeEach(() => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => ({ ok: true, json: async () => ({ addons: [], leaves: LEAVES, base_price: 400, staged: false }) }))
  )
})

describe('ProductAddonsEditor', () => {
  it('posts nothing until edited, then the whole list with a new service', async () => {
    render(<Harness kind="service" />)
    await screen.findByText(/No services yet/i)
    expect(fetch).toHaveBeenCalledWith('/api/admin/products/p1/addons', expect.anything())
    expect(posted()).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: /Add service/i }))
    fireEvent.change(screen.getAllByRole('textbox')[0], { target: { value: 'Fitting' } })
    await waitFor(() =>
      expect(posted()?.[0]).toMatchObject({ kind: 'service', name: 'Fitting', applies_to_all: true, gst_rate: 18, hsn_code: '9987', gst_from_product: false })
    )
  })

  it('suggests SAC codes by the service name and picking one sets the code and rate', async () => {
    render(<Harness kind="service" />)
    fireEvent.click(await screen.findByRole('button', { name: /Add service/i }))
    fireEvent.change(screen.getAllByRole('textbox')[0], { target: { value: 'Pump fitting' } })
    fireEvent.focus(screen.getByLabelText('SAC code'))
    const options = screen.getAllByRole('option')
    expect(options[0].textContent).toContain('998732')
    fireEvent.click(options[0].querySelector('button')!)
    await waitFor(() => expect(posted()?.[0]).toMatchObject({ hsn_code: '998732', gst_rate: 18 }))
  })

  it('bills a warranty at the product GST by default and can switch to its own SAC', async () => {
    render(<Harness kind="warranty" />)
    fireEvent.click(await screen.findByRole('button', { name: /Add warranty plan/i }))
    expect(screen.getByText(/product's 5% GST under HSN 4010/)).toBeTruthy()
    expect(screen.queryByLabelText('SAC code')).toBeNull()
    fireEvent.change(screen.getAllByRole('textbox')[0], { target: { value: 'Extended warranty' } })
    await waitFor(() => expect(posted()?.[0]).toMatchObject({ kind: 'warranty', gst_from_product: true }))
    fireEvent.click(screen.getByRole('button', { name: 'Own SAC and rate' }))
    expect(screen.getByLabelText('SAC code')).toBeTruthy()
    await waitFor(() => expect(posted()?.[0]).toMatchObject({ gst_from_product: false }))
  })

  it('switches one variant off as a target row and gives another its own price', async () => {
    render(<Harness kind="warranty" />)
    fireEvent.click(await screen.findByRole('button', { name: /Add warranty plan/i }))
    expect(screen.getByText('Shown as 1 year')).toBeTruthy()
    fireEvent.click(screen.getByRole('switch', { name: '1/2 inch' }))
    const prices = screen.getAllByPlaceholderText('0')
    fireEvent.change(prices[prices.length - 1], { target: { value: '250' } })
    await waitFor(() =>
      expect(posted()?.[0].targets).toEqual([
        { variant_id: 'v1', sub_variant_id: null, enabled: false, price: null },
        { variant_id: 'v2', sub_variant_id: null, enabled: true, price: 250 },
      ])
    )
  })

  it('shows the load error', async () => {
    vi.mocked(fetch).mockResolvedValueOnce({ ok: false, status: 500, json: async () => ({ error: 'boom' }) } as never)
    render(<Harness kind="service" />)
    expect(await screen.findByText(/boom/)).toBeTruthy()
  })
})

describe('ProductAddonsEditor outside India', () => {
  afterEach(() => {
    store.region = undefined
  })

  it('asks for no GST rate or SAC code and shows no ex-GST amount', async () => {
    store.region = { country: 'DE', isIndia: false, ...defaultsForCountry('DE') }
    render(<Harness kind="service" />)
    fireEvent.click(await screen.findByRole('button', { name: /Add service/i }))
    expect(screen.queryByLabelText('SAC code')).toBeNull()
    expect(screen.queryByText('GST')).toBeNull()
    expect(screen.queryByText(/excluding GST/)).toBeNull()
  })
})
