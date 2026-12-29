import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'

let canWrite = true
const showToast = vi.fn<(...a: any[]) => any>()
vi.mock('@/contexts/AdminScopesContext', () => ({ useCanWrite: () => canWrite }))
vi.mock('@/contexts/ToastContext', () => ({ useToastOptional: () => ({ showToast }) }))
const confirmMock = vi.fn<(...a: any[]) => any>()
vi.mock('@/contexts/ConfirmContext', () => ({ useConfirm: () => (...a: any[]) => confirmMock(...a) }))
vi.mock('@/components/ui/CopySku', () => ({ default: ({ sku }: any) => <button aria-label={`copy ${sku}`} /> }))
vi.mock('@/components/admin/AdminSelect', () => ({
  default: ({ value, onChange, options }: any) => (
    <select aria-label="destination" value={value} onChange={e => onChange(e.target.value)}>
      {options.map((o: any) => <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
  ),
}))
let typeaheadItem: any = null
vi.mock('@/components/admin/AdminTypeahead', () => ({
  default: ({ value, onChange, onSelect, placeholder }: any) => (
    <div>
      <input aria-label="product search" placeholder={placeholder} value={value} onChange={e => onChange(e.target.value)} />
      <button type="button" onClick={() => onSelect(typeaheadItem)}>pick product</button>
    </div>
  ),
}))

import { WarehouseForm, LocationForm, StockRow, AssignStockForm } from '@/components/admin/ShelvingParts'

const fetchMock = vi.fn<(...a: any[]) => any>()
const res = (ok: boolean, data: any = {}) => ({ ok, json: async () => data })

beforeEach(() => {
  canWrite = true
  fetchMock.mockReset()
  confirmMock.mockReset()
  vi.stubGlobal('fetch', fetchMock)
})

describe('WarehouseForm', () => {
  it('requires name and code', async () => {
    const onSave = vi.fn<(...a: any[]) => any>()
    render(<WarehouseForm onSave={onSave} onCancel={() => {}} />)
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(await screen.findByText('Name and code required')).toBeInTheDocument()
    expect(onSave).not.toHaveBeenCalled()
  })

  it('uppercases the code and saves trimmed values', async () => {
    const onSave = vi.fn<(...a: any[]) => any>().mockResolvedValue(undefined)
    render(<WarehouseForm onSave={onSave} onCancel={() => {}} />)
    fireEvent.change(screen.getByPlaceholderText('Main Store'), { target: { value: '  North  ' } })
    fireEvent.change(screen.getByPlaceholderText('WH1'), { target: { value: 'wh2' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(onSave).toHaveBeenCalledWith({ name: 'North', code: 'WH2', address: '' }))
  })

  it('disables the code once shelf labels use it', () => {
    render(<WarehouseForm onSave={async () => {}} onCancel={() => {}} initial={{ name: 'A', code: 'A1', code_locked: true }} />)
    expect(screen.getByPlaceholderText('WH1')).toBeDisabled()
    expect(screen.getByText('Locked: shelf labels already use this code.')).toBeInTheDocument()
  })

  it('toasts the error when saving throws, and cancels', async () => {
    const onCancel = vi.fn<(...a: any[]) => any>()
    render(<WarehouseForm onSave={async () => { throw new Error('Duplicate code') }} onCancel={onCancel} initial={{ name: 'A', code: 'A1' }} />)
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(showToast).toHaveBeenCalledWith('Duplicate code', 'error'))
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(onCancel).toHaveBeenCalled()
  })
})

describe('LocationForm', () => {
  it('requires aisle, rack and shelf', async () => {
    const onSave = vi.fn<(...a: any[]) => any>()
    render(<LocationForm warehouseId="w1" onSave={onSave} onCancel={() => {}} />)
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(await screen.findByText('Aisle, rack and shelf required')).toBeInTheDocument()
    expect(onSave).not.toHaveBeenCalled()
  })

  it('uppercases aisle/shelf and saves with an optional bin', async () => {
    const onSave = vi.fn<(...a: any[]) => any>().mockResolvedValue(undefined)
    render(<LocationForm warehouseId="w1" onSave={onSave} onCancel={() => {}} />)
    fireEvent.change(screen.getByPlaceholderText('A'), { target: { value: 'b' } })
    fireEvent.change(screen.getByPlaceholderText('01'), { target: { value: '07' } })
    fireEvent.change(screen.getByPlaceholderText('C'), { target: { value: 'd' } })
    fireEvent.change(screen.getByPlaceholderText('02'), { target: { value: '9' } })
    fireEvent.change(screen.getByPlaceholderText('e.g. Fragile items only'), { target: { value: 'top' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(onSave).toHaveBeenCalledWith({ aisle_code: 'B', rack_code: '07', shelf_code: 'D', bin_code: '9', notes: 'top' }))
  })

  it('shows locked levels as read-only text', () => {
    render(<LocationForm warehouseId="w1" onSave={async () => {}} onCancel={() => {}} initial={{ aisle_code: 'A', rack_code: '01' }} lockedLevels={['aisle', 'rack']} />)
    expect(screen.queryByPlaceholderText('A')).not.toBeInTheDocument()
    expect(screen.queryByPlaceholderText('01')).not.toBeInTheDocument()
    expect(screen.getByPlaceholderText('C')).toBeInTheDocument()
  })
})

const row = (o: Record<string, any> = {}) => ({
  id: 'ss1', location_id: 'l1', product_id: 'p1', variant_id: null, sub_variant_id: null, quantity: 10, updated_at: '',
  product_name: 'Hammer', variant_name: 'Steel', sku: 'HAM-1', unit_label: 'pc', unit_factor: 1, unit_dimension: 'count', ...o,
})
const siblings = [
  { id: 'l1', display_code: 'A-01-C' },
  { id: 'l2', display_code: 'A-01-D' },
] as any

describe('StockRow', () => {
  it('shows product, variant, sku and the quantity with unit', () => {
    render(<StockRow row={row() as any} locationId="l1" siblingLocations={siblings} onRefresh={() => {}} />)
    expect(screen.getByText('Hammer')).toBeInTheDocument()
    expect(screen.getByText('Steel')).toBeInTheDocument()
    expect(screen.getByText('HAM-1')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '10 pieces' })).toBeInTheDocument()
  })

  it('shows packs as the product page does, and adjusts in pieces', async () => {
    fetchMock.mockResolvedValue(res(true))
    const onRefresh = vi.fn<(...a: any[]) => any>()
    const box = row({ unit_name: 'box', unit_label: 'Box of 10', unit_factor: 10, quantity: 25 })
    render(<StockRow row={box as any} locationId="l1" siblingLocations={siblings} onRefresh={onRefresh} />)
    // A shelf of 25 pieces is not "2 boxes" nor "0 boxes": the pieces count, the packs stand beside them.
    fireEvent.click(screen.getByRole('button', { name: '25 pieces = 2 boxes and 5 pieces' }))
    expect(screen.getByText('pieces')).toBeInTheDocument()
    fireEvent.change(screen.getByRole('spinbutton'), { target: { value: '29' } })
    expect(screen.getByText('= 2 boxes and 9 pieces')).toBeInTheDocument()
    fireEvent.click(screen.getByLabelText('Save'))
    await waitFor(() => expect(onRefresh).toHaveBeenCalled())
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toMatchObject({ location_id: 'l1', product_id: 'p1', quantity_change: 4, reason: 'adjustment' })
  })

  it('gives the amount and Move a line of their own on a phone, the amount big enough for a thumb', () => {
    render(<StockRow row={row({ unit_name: 'box', unit_label: 'Box of 10', unit_factor: 10, quantity: 240 }) as any} locationId="l1" siblingLocations={siblings} onRefresh={() => {}} />)
    const amount = screen.getByRole('button', { name: '240 pieces = 24 boxes' })
    expect(amount.className).toContain('max-md:hit-44')
    const line = amount.parentElement!
    expect(line.className).toContain('max-md:basis-full')
    expect(line.parentElement!.className).toContain('max-md:flex-wrap')
    expect(within(line).getByRole('button', { name: 'Move' })).toBeInTheDocument()
  })

  it('brings up the number pad that fits the unit', () => {
    const { unmount } = render(<StockRow row={row() as any} locationId="l1" siblingLocations={siblings} onRefresh={() => {}} />)
    fireEvent.click(screen.getByRole('button', { name: '10 pieces' }))
    expect(screen.getByRole('spinbutton').getAttribute('inputmode')).toBe('numeric')
    unmount()
    render(<StockRow row={row({ unit_name: 'kg', unit_label: 'kg', unit_dimension: 'weight', quantity: 2.5 }) as any} locationId="l1" siblingLocations={siblings} onRefresh={() => {}} />)
    fireEvent.click(screen.getByRole('button', { name: /2\.5\s*kg/ }))
    expect(screen.getByRole('spinbutton').getAttribute('inputmode')).toBe('decimal')
  })

  it('says less than one pack instead of a zero', () => {
    render(<StockRow row={row({ unit_name: 'box', unit_label: 'Box of 10', unit_factor: 10, quantity: 5 }) as any} locationId="l1" siblingLocations={siblings} onRefresh={() => {}} />)
    expect(screen.getByRole('button', { name: '5 pieces (less than 1 box)' })).toBeInTheDocument()
  })

  it('refuses part of a piece', async () => {
    render(<StockRow row={row() as any} locationId="l1" siblingLocations={siblings} onRefresh={() => {}} />)
    fireEvent.click(screen.getByRole('button', { name: '10 pieces' }))
    fireEvent.change(screen.getByRole('spinbutton'), { target: { value: '2.5' } })
    fireEvent.click(screen.getByLabelText('Save'))
    expect(await screen.findByText('Enter valid quantity')).toBeInTheDocument()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('types a measured stock in its own unit, with decimals', async () => {
    fetchMock.mockResolvedValue(res(true))
    const onRefresh = vi.fn<(...a: any[]) => any>()
    const kg = row({ unit_name: 'kg', unit_label: 'kg', unit_dimension: 'weight', unit_factor: 1, quantity: 2.5 })
    render(<StockRow row={kg as any} locationId="l1" siblingLocations={siblings} onRefresh={onRefresh} />)
    fireEvent.click(screen.getByRole('button', { name: /2\.5\s*kg/ }))
    fireEvent.change(screen.getByRole('spinbutton'), { target: { value: '1.25' } })
    fireEvent.click(screen.getByLabelText('Save'))
    await waitFor(() => expect(onRefresh).toHaveBeenCalled())
    expect(JSON.parse(fetchMock.mock.calls[0][1].body).quantity_change).toBe(-1.25)
  })

  it('shows what all shelves hold of the stock and what is not placed yet', () => {
    render(<StockRow row={row({ stock: 40, shelved: 30 }) as any} locationId="l1" siblingLocations={siblings} onRefresh={() => {}} />)
    expect(screen.getByText('On all shelves: 30 pieces of 40 pieces · 10 pieces not placed yet')).toBeInTheDocument()
  })

  it('warns when the shelves hold more than the stock', () => {
    render(<StockRow row={row({ stock: 8, shelved: 10 }) as any} locationId="l1" siblingLocations={siblings} onRefresh={() => {}} />)
    expect(screen.getByText('Shelves hold 2 pieces more than the stock')).toBeInTheDocument()
  })

  it('offers an empty row for deletion right where it is shown', async () => {
    confirmMock.mockResolvedValue(true)
    fetchMock.mockResolvedValue(res(true))
    const onRefresh = vi.fn<(...a: any[]) => any>()
    render(<StockRow row={row({ quantity: 0, variant_id: 'v1' }) as any} locationId="l1" siblingLocations={siblings} onRefresh={onRefresh} />)
    expect(screen.getByText('Empty')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Move' })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Remove empty entry' }))
    await waitFor(() => expect(onRefresh).toHaveBeenCalled())
    expect(confirmMock.mock.calls[0][0]).toMatchObject({ title: 'Remove this empty entry?', variant: 'danger' })
    expect(fetchMock).toHaveBeenCalledWith('/api/admin/shelving/stock?location_id=l1&product_id=p1&variant_id=v1', { method: 'DELETE' })
  })

  it('keeps an empty row when the delete is not confirmed, and toasts a refusal', async () => {
    confirmMock.mockResolvedValueOnce(false).mockResolvedValueOnce(true)
    fetchMock.mockResolvedValue(res(false, { error: 'This shelf still holds stock of it' }))
    render(<StockRow row={row({ quantity: 0 }) as any} locationId="l1" siblingLocations={siblings} onRefresh={() => {}} />)
    fireEvent.click(screen.getByRole('button', { name: 'Remove empty entry' }))
    await waitFor(() => expect(confirmMock).toHaveBeenCalledTimes(1))
    expect(fetchMock).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Remove empty entry' }))
    await waitFor(() => expect(showToast).toHaveBeenCalledWith('This shelf still holds stock of it', 'error'))
  })

  it('shows no delete button on an empty row without write access', () => {
    canWrite = false
    render(<StockRow row={row({ quantity: 0 }) as any} locationId="l1" siblingLocations={siblings} onRefresh={() => {}} />)
    expect(screen.getByText('Empty')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Remove empty entry' })).not.toBeInTheDocument()
  })

  it('shows a batch product\'s stock that has no batch here, and offers neither delete, edit nor move', () => {
    render(<StockRow row={row({ perishable: true, quantity: '10.000', batch_missing: true }) as any} locationId="l1" siblingLocations={siblings} onRefresh={() => {}} />)
    expect(screen.getByText('10 pieces')).toBeInTheDocument()
    expect(screen.getByText('Batch missing')).toBeInTheDocument()
    for (const name of ['Remove empty entry', 'Move', '10 pieces']) expect(screen.queryByRole('button', { name })).not.toBeInTheDocument()
  })

  it('closes the editor without a request when the quantity is unchanged', () => {
    render(<StockRow row={row() as any} locationId="l1" siblingLocations={siblings} onRefresh={() => {}} />)
    fireEvent.click(screen.getByRole('button', { name: '10 pieces' }))
    fireEvent.click(screen.getByLabelText('Save'))
    expect(fetchMock).not.toHaveBeenCalled()
    expect(screen.queryByRole('spinbutton')).not.toBeInTheDocument()
  })

  it('toasts an adjustment error', async () => {
    fetchMock.mockResolvedValue(res(false, { error: 'Not enough stock' }))
    render(<StockRow row={row() as any} locationId="l1" siblingLocations={siblings} onRefresh={() => {}} />)
    fireEvent.click(screen.getByRole('button', { name: '10 pieces' }))
    fireEvent.change(screen.getByRole('spinbutton'), { target: { value: '3' } })
    fireEvent.click(screen.getByLabelText('Save'))
    await waitFor(() => expect(showToast).toHaveBeenCalledWith('Not enough stock', 'error'))
  })

  it('moves stock to another location, validating the destination first', async () => {
    fetchMock.mockResolvedValue(res(true))
    const onRefresh = vi.fn<(...a: any[]) => any>()
    render(<StockRow row={row() as any} locationId="l1" siblingLocations={siblings} onRefresh={onRefresh} />)
    fireEvent.click(screen.getByRole('button', { name: 'Move' }))
    expect(screen.getByRole('option', { name: 'A-01-D' })).toBeInTheDocument()
    expect(screen.queryByRole('option', { name: 'A-01-C' })).not.toBeInTheDocument()
    // On a phone the two buttons share the width, Move last; the number pad has no decimals for pieces.
    const go = screen.getAllByRole('button', { name: 'Move' })[1]
    expect(go.parentElement).toHaveClass('button-row')
    expect(go).toHaveClass('max-md:order-last')
    expect(screen.getByRole('spinbutton')).toHaveAttribute('inputmode', 'numeric')
    fireEvent.click(go)
    expect(await screen.findByText('Select destination')).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('destination'), { target: { value: 'l2' } })
    fireEvent.change(screen.getByRole('spinbutton'), { target: { value: '4' } })
    fireEvent.click(screen.getAllByRole('button', { name: 'Move' })[1])
    await waitFor(() => expect(onRefresh).toHaveBeenCalled())
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toMatchObject({ action: 'move', from_location_id: 'l1', to_location_id: 'l2', quantity: 4 })
  })

  it('moves stock to a location in another warehouse', async () => {
    const warehouses = [
      { id: 'w1', name: 'Main', code: 'MN', is_active: true },
      { id: 'w2', name: 'North', code: 'NR', is_active: true },
      { id: 'w3', name: 'Closed', code: 'CL', is_active: false },
    ] as any
    fetchMock
      .mockResolvedValueOnce(res(true, { locations: [
        { id: 'x1', display_code: 'NR-01-A', is_active: true },
        { id: 'x2', display_code: 'NR-OPEN', is_active: true },
        { id: 'x3', display_code: 'NR-02-Z', is_active: false },
      ] }))
      .mockResolvedValueOnce(res(true))
    const onRefresh = vi.fn<(...a: any[]) => any>()
    render(<StockRow row={row() as any} locationId="l1" siblingLocations={siblings} warehouses={warehouses} warehouseId="w1" onRefresh={onRefresh} />)
    fireEvent.click(screen.getByRole('button', { name: 'Move' }))
    expect(screen.getByRole('option', { name: 'Main (this warehouse)' })).toBeInTheDocument()
    expect(screen.queryByRole('option', { name: 'Closed (CL)' })).not.toBeInTheDocument()
    const [whSelect] = screen.getAllByLabelText('destination')
    fireEvent.change(whSelect, { target: { value: 'w2' } })
    expect(fetchMock.mock.calls[0][0]).toBe('/api/admin/shelving/locations?warehouse_id=w2')
    expect(await screen.findByRole('option', { name: 'NR-01-A' })).toBeInTheDocument()
    expect(screen.getByRole('option', { name: 'NR-OPEN' })).toBeInTheDocument()
    expect(screen.queryByRole('option', { name: 'NR-02-Z' })).not.toBeInTheDocument()
    expect(screen.queryByRole('option', { name: 'A-01-D' })).not.toBeInTheDocument()
    fireEvent.change(screen.getAllByLabelText('destination')[1], { target: { value: 'x1' } })
    fireEvent.change(screen.getByRole('spinbutton'), { target: { value: '2' } })
    fireEvent.click(screen.getAllByRole('button', { name: 'Move' })[1])
    await waitFor(() => expect(onRefresh).toHaveBeenCalled())
    expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toMatchObject({ action: 'move', from_location_id: 'l1', to_location_id: 'x1', quantity: 2 })
  })

  it('says when there is no other warehouse to move to', () => {
    const warehouses = [{ id: 'w1', name: 'Main', code: 'MN', is_active: true }] as any
    render(<StockRow row={row() as any} locationId="l1" siblingLocations={siblings} warehouses={warehouses} warehouseId="w1" onRefresh={() => {}} />)
    fireEvent.click(screen.getByRole('button', { name: 'Move' }))
    expect(screen.getAllByLabelText('destination')).toHaveLength(1)
    expect(screen.getByText(/Only one warehouse/)).toBeInTheDocument()
  })

  it('rejects an invalid move quantity', async () => {
    render(<StockRow row={row() as any} locationId="l1" siblingLocations={siblings} onRefresh={() => {}} />)
    fireEvent.click(screen.getByRole('button', { name: 'Move' }))
    fireEvent.change(screen.getByLabelText('destination'), { target: { value: 'l2' } })
    fireEvent.change(screen.getByRole('spinbutton'), { target: { value: '0' } })
    fireEvent.click(screen.getAllByRole('button', { name: 'Move' })[1])
    expect(await screen.findByText('Enter valid quantity')).toBeInTheDocument()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('is read-only without shelving write access', () => {
    canWrite = false
    render(<StockRow row={row() as any} locationId="l1" siblingLocations={siblings} onRefresh={() => {}} />)
    expect(screen.getByRole('button', { name: '10 pieces' })).toBeDisabled()
    expect(screen.queryByRole('button', { name: 'Move' })).not.toBeInTheDocument()
  })

  it('expands perishable batches with FIFO tag, and moves chosen batches', async () => {
    fetchMock.mockResolvedValue(res(true))
    const batches = [
      { id: 'b1', lot_number: 'LOT-1', manufacture_date: '2026-01-01', expiry_date: '2020-01-01', quantity_remaining: 6 },
      { id: 'b2', lot_number: 'LOT-2', manufacture_date: null, expiry_date: null, quantity_remaining: 4 },
    ]
    const onRefresh = vi.fn<(...a: any[]) => any>()
    render(<StockRow row={row({ perishable: true, batches }) as any} locationId="l1" siblingLocations={siblings} onRefresh={onRefresh} />)
    fireEvent.click(screen.getByRole('button', { name: '10 pieces' }))
    expect(screen.getByText('LOT-1')).toBeInTheDocument()
    expect(screen.getByText('FIFO')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Move' }))
    // all batches are pre-selected, total shown
    expect(screen.getByText(/Total to move/)).toHaveTextContent('10 pieces')
    fireEvent.change(screen.getByLabelText('destination'), { target: { value: 'l2' } })
    const boxes = screen.getAllByRole('checkbox')
    fireEvent.click(boxes[1])
    expect(screen.getByText(/Total to move/)).toHaveTextContent('6 pieces')
    fireEvent.click(screen.getAllByRole('button', { name: 'Move' })[1])
    await waitFor(() => expect(onRefresh).toHaveBeenCalled())
    expect(JSON.parse(fetchMock.mock.calls[0][1].body).quantity).toBe(6)
  })

  it('lists serial numbers for serialized stock', () => {
    const batches = [{ id: 'b1', lot_number: null, manufacture_date: null, expiry_date: null, quantity_remaining: 2, serials: ['SN-1', 'SN-2'] }]
    render(<StockRow row={row({ serialized: true, quantity: 2, batches }) as any} locationId="l1" siblingLocations={siblings} onRefresh={() => {}} />)
    fireEvent.click(screen.getByRole('button', { name: '2 pieces' }))
    expect(screen.getByText('SN-1')).toBeInTheDocument()
    expect(screen.getByText('SN-2')).toBeInTheDocument()
  })

  it('refuses to move more than the row holds', async () => {
    render(<StockRow row={row() as any} locationId="l1" siblingLocations={siblings} onRefresh={() => {}} />)
    fireEvent.click(screen.getByRole('button', { name: 'Move' }))
    fireEvent.change(screen.getByLabelText('destination'), { target: { value: 'l2' } })
    fireEvent.change(screen.getByRole('spinbutton'), { target: { value: '11' } })
    fireEvent.click(screen.getAllByRole('button', { name: 'Move' })[1])
    expect(await screen.findByText('Enter valid quantity')).toBeInTheDocument()
    expect(fetchMock).not.toHaveBeenCalled()
  })
})

const location = { id: 'l1', display_code: 'A-01-C' } as any
const itemId = (o: { inv?: number; productId?: string } = {}) => {
  const parts = Array(15).fill('')
  parts[0] = 'product:p1'
  parts[11] = String(o.inv ?? 10)
  parts[12] = 'p1'
  return parts.join('\x1f')
}

describe('AssignStockForm', () => {
  it('requires picking a product first', async () => {
    render(<AssignStockForm location={location} onSave={() => {}} onCancel={() => {}} />)
    expect(screen.getByText('A-01-C')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Assign' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Assign' })).toHaveClass('max-md:order-last')
    expect(screen.getByRole('button', { name: 'Assign' }).parentElement).toHaveClass('button-row')
  })

  it('shows inventory, shelf allocation and availability after selecting a product', async () => {
    typeaheadItem = { id: itemId(), label: 'Hammer (HAM-1)' }
    fetchMock.mockImplementation(async (url: string) => (String(url).includes('/shelving/stock')
      ? res(true, { locations: [{ quantity: 4 }] })
      : res(true, { units: [{ id: 'u1', unit: 'pc', display_label: null, factor: 1, dimension: 'count', is_base: true }] })))
    render(<AssignStockForm location={location} onSave={() => {}} onCancel={() => {}} />)
    fireEvent.click(screen.getByText('pick product'))
    expect(await screen.findByText('6 available')).toBeInTheDocument()
    expect(screen.getByText('Total inventory')).toBeInTheDocument()
    expect(screen.getByText(/On shelves/)).toHaveTextContent('4 pieces')
    expect(screen.getByRole('button', { name: 'All (6)' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'All (6)' }))
    expect(screen.getByRole('spinbutton')).toHaveValue(6)
    expect(screen.getByRole('spinbutton')).toHaveAttribute('inputmode', 'numeric')
  })

  it('assigns the quantity and calls onSave', async () => {
    typeaheadItem = { id: itemId(), label: 'Hammer' }
    const onSave = vi.fn<(...a: any[]) => any>()
    fetchMock.mockImplementation(async (url: string, init?: any) => {
      if (init?.method === 'POST') return res(true)
      return String(url).includes('/shelving/stock') ? res(true, { locations: [] }) : res(true, { units: [] })
    })
    render(<AssignStockForm location={location} onSave={onSave} onCancel={() => {}} />)
    fireEvent.click(screen.getByText('pick product'))
    await screen.findByText('10 available')
    fireEvent.change(screen.getByRole('spinbutton'), { target: { value: '3' } })
    fireEvent.click(screen.getByRole('button', { name: 'Assign' }))
    await waitFor(() => expect(onSave).toHaveBeenCalled())
    const post = fetchMock.mock.calls.find(c => c[1]?.method === 'POST')!
    expect(JSON.parse(post[1].body)).toMatchObject({ location_id: 'l1', product_id: 'p1', quantity_change: 3, reason: 'assign' })
  })

  it('rejects more than the unallocated quantity', async () => {
    typeaheadItem = { id: itemId({ inv: 5 }), label: 'Hammer' }
    fetchMock.mockImplementation(async (url: string) => (String(url).includes('/shelving/stock') ? res(true, { locations: [] }) : res(true, { units: [] })))
    render(<AssignStockForm location={location} onSave={() => {}} onCancel={() => {}} />)
    fireEvent.click(screen.getByText('pick product'))
    await screen.findByText('5 available')
    fireEvent.change(screen.getByRole('spinbutton'), { target: { value: '9' } })
    fireEvent.submit(screen.getByRole('button', { name: 'Assign' }).closest('form')!)
    expect(await screen.findByText('Only 5 pieces not placed yet')).toBeInTheDocument()
  })

  it('takes a box product in pieces, with the packs beside', async () => {
    typeaheadItem = { id: itemId({ inv: 30 }), label: 'Screws' }
    const onSave = vi.fn<(...a: any[]) => any>()
    fetchMock.mockImplementation(async (url: string, init?: any) => {
      if (init?.method === 'POST') return res(true)
      return String(url).includes('/shelving/stock')
        ? res(true, { locations: [] })
        : res(true, { units: [{ id: 'u1', unit: 'box', display_label: 'Box of 10', factor: 10, dimension: 'count', is_base: false }] })
    })
    render(<AssignStockForm location={location} onSave={onSave} onCancel={() => {}} />)
    fireEvent.click(screen.getByText('pick product'))
    expect(await screen.findByText('30 pieces = 3 boxes')).toBeInTheDocument()
    expect(screen.getByText('Quantity to assign (pieces)')).toBeInTheDocument()
    fireEvent.change(screen.getByRole('spinbutton'), { target: { value: '25' } })
    expect(screen.getByText('= 2 boxes and 5 pieces')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Assign' }))
    await waitFor(() => expect(onSave).toHaveBeenCalled())
    const post = fetchMock.mock.calls.find(c => c[1]?.method === 'POST')!
    expect(JSON.parse(post[1].body)).toMatchObject({ quantity_change: 25, reason: 'assign' })
  })

  it('disables Assign when everything is already on shelves', async () => {
    typeaheadItem = { id: itemId({ inv: 4 }), label: 'Hammer' }
    fetchMock.mockImplementation(async (url: string) => (String(url).includes('/shelving/stock') ? res(true, { locations: [{ quantity: 4 }] }) : res(true, { units: [] })))
    render(<AssignStockForm location={location} onSave={() => {}} onCancel={() => {}} />)
    fireEvent.click(screen.getByText('pick product'))
    expect(await screen.findByText('All allocated')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Assign' })).toBeDisabled()
  })

  it('adds up what the shelves hold when it comes as text', async () => {
    typeaheadItem = { id: itemId(), label: 'Hammer' }
    fetchMock.mockImplementation(async (url: string) => (String(url).includes('/shelving/stock')
      ? res(true, { locations: [{ quantity: '5.000' }, { quantity: '3.000' }] })
      : res(true, { units: [{ id: 'u1', unit: 'pc', display_label: null, factor: 1, dimension: 'count', is_base: true }] })))
    render(<AssignStockForm location={location} onSave={() => {}} onCancel={() => {}} />)
    fireEvent.click(screen.getByText('pick product'))
    expect(await screen.findByText('2 available')).toBeInTheDocument()
  })

  it('clears the selection when the search is emptied, and cancels', async () => {
    typeaheadItem = { id: itemId(), label: 'Hammer' }
    const onCancel = vi.fn<(...a: any[]) => any>()
    fetchMock.mockImplementation(async (url: string) => (String(url).includes('/shelving/stock') ? res(true, { locations: [] }) : res(true, { units: [] })))
    render(<AssignStockForm location={location} onSave={() => {}} onCancel={onCancel} />)
    fireEvent.click(screen.getByText('pick product'))
    await screen.findByText('10 available')
    fireEvent.change(screen.getByLabelText('product search'), { target: { value: '' } })
    expect(screen.queryByText('Total inventory')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(onCancel).toHaveBeenCalled()
  })
})
