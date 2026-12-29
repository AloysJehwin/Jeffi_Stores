import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import DocumentAddonPicker, { clearDocumentAddonCache } from '@/components/admin/line-items/DocumentAddonPicker'
import { newLineItem, type LineItem } from '@/components/admin/LineItemsSection'
import type { DocumentAddon } from '@/lib/documents/addons-shared'

let region: Record<string, unknown> | undefined
vi.mock('@/contexts/StoreConfigContext', async importOriginal => {
  const actual = await importOriginal<typeof import('@/contexts/StoreConfigContext')>()
  return { ...actual, useStoreConfig: () => ({ ...actual.useStoreConfig(), region }) }
})
const GERMANY = { country: 'DE', currency: 'EUR', timeZone: 'Europe/Berlin', taxRegime: 'none', fyStartMonth: 1, isIndia: false }
beforeEach(() => {
  region = undefined
})

const addon = (over: Partial<DocumentAddon>): DocumentAddon => ({
  id: 'a1',
  name: 'Packing',
  description: null,
  sac_code: '998540',
  gst_rate: 18,
  tax_mode: 'items',
  price: 100,
  price_includes_gst: true,
  unit: 'NOS',
  is_active: true,
  sort_order: 0,
  ...over,
})

const goods = (): LineItem => ({ ...newLineItem(true), id: 'L1', product_id: 'p1', product_name: 'Tyre', hsn_code: '4010', gst_rate: '5' })

const stub = (addons: DocumentAddon[]) => vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ addons }) })))
const open = () => fireEvent.click(screen.getByRole('button', { name: 'Add add-on' }))

beforeEach(() => clearDocumentAddonCache())

describe('DocumentAddonPicker', () => {
  it('lists add-ons with price and tax summary', async () => {
    stub([addon({}), addon({ id: 'a2', name: 'Installation', tax_mode: 'own', price: 500 })])
    render(<DocumentAddonPicker items={[]} gstEnabled onInsert={() => {}} />)
    open()
    expect(await screen.findByText('Packing')).toBeTruthy()
    expect(screen.getByText('GST of the goods')).toBeTruthy()
    expect(screen.getByText('SAC 998540 · 18% GST')).toBeTruthy()
    expect(screen.getByText('₹500.00')).toBeTruthy()
    expect(fetch).toHaveBeenCalledWith('/api/admin/invoices/addons?active=1', expect.anything())
  })

  it('an items add-on takes the highest goods rate and its HSN', async () => {
    stub([addon({})])
    const onInsert = vi.fn()
    render(<DocumentAddonPicker items={[goods()]} gstEnabled onInsert={onInsert} />)
    open()
    fireEvent.click(await screen.findByText('Packing'))
    expect(onInsert.mock.calls[0][0]).toMatchObject({ product_name: 'Packing', gst_rate: '5', hsn_code: '4010', quantity: 1, unit: 'NOS', unit_price: 100, is_custom: true, mrp: 0, discount_pct: 0 })
  })

  it('an own add-on keeps its SAC and rate, and an ex-GST price is grossed up', async () => {
    stub([addon({ tax_mode: 'own', sac_code: '995461', gst_rate: 12, price: 100, price_includes_gst: false })])
    const onInsert = vi.fn()
    render(<DocumentAddonPicker items={[goods()]} gstEnabled onInsert={onInsert} />)
    open()
    fireEvent.click(await screen.findByText('Packing'))
    expect(onInsert.mock.calls[0][0]).toMatchObject({ gst_rate: '12', hsn_code: '995461', unit_price: 112 })
  })

  it('shows the empty state', async () => {
    stub([])
    render(<DocumentAddonPicker items={[]} gstEnabled onInsert={() => {}} />)
    open()
    expect(await screen.findByText('No add-ons yet. Add them on the Add-ons tab.')).toBeTruthy()
  })

  it('abroad shows no tax line and adds a line without a rate or tax code', async () => {
    region = GERMANY
    stub([addon({ tax_mode: 'own', sac_code: '995461', gst_rate: 12, price: 100 })])
    const onInsert = vi.fn()
    render(<DocumentAddonPicker items={[goods()]} gstEnabled={false} onInsert={onInsert} />)
    open()
    fireEvent.click(await screen.findByText('Packing'))
    expect(onInsert.mock.calls[0][0]).toMatchObject({ product_name: 'Packing', gst_rate: '0', hsn_code: '', unit_price: 100 })
    open()
    expect(await screen.findByText('€100.00')).toBeTruthy()
    expect(screen.queryByText(/GST|SAC/)).toBeNull()
  })
})
