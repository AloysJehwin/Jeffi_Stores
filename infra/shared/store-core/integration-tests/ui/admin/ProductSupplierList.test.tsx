import { useState } from 'react'
import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'

vi.mock('@/components/admin/AdminSelect', () => ({
  default: ({ value, onChange, options }: any) => (
    <select aria-label="supplier" value={value} onChange={e => onChange(e.target.value)}>
      {options.map((o: any) => <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
  ),
}))

import ProductSupplierList, { emptySupplierRow } from '@/components/admin/ProductSupplierList'
import MadeByUsSwitch from '@/components/admin/MadeByUsSwitch'
import SupplierPriceFields from '@/components/admin/purchasing/SupplierPriceFields'
import { StorePreviewConfig } from '@/contexts/StoreConfigContext'

const suppliers = [{ id: 's1', name: 'Acme' }, { id: 's2', name: 'Bolt Co' }]
const row = (o: Record<string, any> = {}) => ({ ...emptySupplierRow(), ...o })

describe('ProductSupplierList', () => {
  it('shows the empty hint and adds a blank row', () => {
    const onChange = vi.fn<(...a: any[]) => any>()
    render(<ProductSupplierList suppliers={suppliers} value={[]} onChange={onChange} />)
    expect(screen.getByText(/No suppliers linked yet/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /Add supplier/ }))
    expect(onChange).toHaveBeenCalledWith([emptySupplierRow()])
  })

  it('renders a custom note instead of the default', () => {
    render(<ProductSupplierList suppliers={suppliers} value={[]} onChange={() => {}} note="Variant-level" />)
    expect(screen.getByText('Variant-level')).toBeInTheDocument()
  })

  it('highlights the cheapest valid price as Best price', () => {
    render(
      <ProductSupplierList
        suppliers={suppliers}
        value={[row({ supplier_id: 's1', unit_cost: '120' }), row({ supplier_id: 's2', unit_cost: '90' })]}
        onChange={() => {}}
      />
    )
    expect(screen.getAllByText('Best price')).toHaveLength(1)
    const costs = screen.getAllByLabelText('Buying price (without GST)')
    expect(costs[1].closest('.rounded-lg')?.className).toMatch(/border-accent-400/)
    expect(costs[0].closest('.rounded-lg')?.className).not.toMatch(/border-accent-400/)
  })

  it('marks suppliers already chosen in other rows', () => {
    render(<ProductSupplierList suppliers={suppliers} value={[row({ supplier_id: 's1' }), row()]} onChange={() => {}} />)
    const selects = screen.getAllByLabelText('supplier')
    expect(Array.from(selects[1].querySelectorAll('option')).map(o => o.textContent)).toContain('Acme (added)')
    expect(Array.from(selects[0].querySelectorAll('option')).map(o => o.textContent)).toContain('Acme')
  })

  it('emits edits for supplier, price, MOQ, lead time and notes', () => {
    const onChange = vi.fn<(...a: any[]) => any>()
    render(<ProductSupplierList suppliers={suppliers} value={[row()]} onChange={onChange} />)
    fireEvent.change(screen.getByLabelText('supplier'), { target: { value: 's2' } })
    expect(onChange).toHaveBeenLastCalledWith([expect.objectContaining({ supplier_id: 's2' })])
    fireEvent.change(screen.getByLabelText('Buying price (without GST)'), { target: { value: '55' } })
    expect(onChange).toHaveBeenLastCalledWith([expect.objectContaining({ unit_cost: '55' })])
    fireEvent.change(screen.getByLabelText('Smallest order (MOQ)'), { target: { value: '10' } })
    expect(onChange).toHaveBeenLastCalledWith([expect.objectContaining({ moq: '10' })])
    fireEvent.change(screen.getByLabelText('Lead days'), { target: { value: '4' } })
    expect(onChange).toHaveBeenLastCalledWith([expect.objectContaining({ lead_time_days: '4' })])
    fireEvent.change(screen.getByLabelText('Notes'), { target: { value: 'net 30' } })
    expect(onChange).toHaveBeenLastCalledWith([expect.objectContaining({ notes: 'net 30' })])
  })

  it('works the buying price out from the list price and the discount, with GST and the profit beside it', () => {
    const Form = () => {
      const [rows, setRows] = useState([row({ supplier_id: 's1' })])
      return <ProductSupplierList suppliers={suppliers} value={rows} onChange={setRows} gstRate={18} sellingPrice="80" />
    }
    render(<Form />)
    fireEvent.change(screen.getByLabelText('List price (without GST)'), { target: { value: '100' } })
    const buy = screen.getByLabelText<HTMLInputElement>('Buying price (without GST)')
    expect(buy).toHaveValue(100)
    fireEvent.change(screen.getByLabelText('Discount (%)'), { target: { value: '40' } })
    expect(buy).toHaveValue(60)
    expect(buy).toHaveAttribute('readonly')
    expect(screen.getByText('With 18% GST').closest('div')).toHaveTextContent('₹70.80')
    expect(screen.getByText('Profit at your selling price').closest('div')).toHaveTextContent('₹20.00 (25%)')
    // Without a list price the last buying price stays and can be typed over.
    fireEvent.change(screen.getByLabelText('List price (without GST)'), { target: { value: '' } })
    expect(buy).toHaveValue(60)
    expect(buy).not.toHaveAttribute('readonly')
    fireEvent.change(buy, { target: { value: '90' } })
    expect(screen.getByText('Profit at your selling price').closest('div')).toHaveTextContent('-₹10.00')
  })

  it('has no tax in it for a store abroad', () => {
    render(
      <StorePreviewConfig region={{ country: 'DE', isIndia: false, currency: 'EUR' } as never}>
        <SupplierPriceFields value={{ unit_cost: '60', list_price: '100', discount_pct: '40' }} onChange={() => {}} gstRate={null} sellingPrice={80} />
      </StorePreviewConfig>
    )
    expect(screen.getByLabelText('List price')).toHaveValue(100)
    expect(screen.getByLabelText('Buying price')).toHaveValue(60)
    expect(screen.getByText('Profit at your selling price').closest('div')).toHaveTextContent('€20.00 (25%)')
    expect(document.body).not.toHaveTextContent('GST')
  })

  it('compares a price with GST in it without its tax', () => {
    render(
      <ProductSupplierList
        suppliers={suppliers}
        value={[row({ supplier_id: 's1', unit_cost: '110' }), row({ supplier_id: 's2', unit_cost: '118', gst_inclusive: true })]}
        onChange={() => {}}
        gstRate={18}
      />
    )
    expect(screen.getByLabelText('Buying price (with GST)').closest('.rounded-lg')).toHaveTextContent('Best price')
    expect(screen.getByText('Without GST').closest('div')).toHaveTextContent('₹100.00')
  })

  it('sets exactly one preferred supplier', () => {
    const onChange = vi.fn<(...a: any[]) => any>()
    render(<ProductSupplierList suppliers={suppliers} value={[row({ supplier_id: 's1', is_preferred: true }), row({ supplier_id: 's2' })]} onChange={onChange} />)
    fireEvent.click(screen.getAllByTitle('Set as preferred')[0])
    expect(onChange).toHaveBeenCalledWith([expect.objectContaining({ is_preferred: false }), expect.objectContaining({ is_preferred: true })])
    expect(screen.getByTitle('Preferred supplier')).toBeInTheDocument()
  })

  it('removes a row', () => {
    const onChange = vi.fn<(...a: any[]) => any>()
    render(<ProductSupplierList suppliers={suppliers} value={[row({ supplier_id: 's1' }), row({ supplier_id: 's2' })]} onChange={onChange} />)
    fireEvent.click(screen.getAllByTitle('Remove supplier')[0])
    expect(onChange).toHaveBeenCalledWith([expect.objectContaining({ supplier_id: 's2' })])
  })
})

describe('MadeByUsSwitch', () => {
  it('marks goods the store makes itself, and is settled where the level above is marked', () => {
    const onChange = vi.fn()
    const { rerender } = render(<MadeByUsSwitch checked={false} onChange={onChange} />)
    fireEvent.click(screen.getByRole('switch', { name: 'Made by us' }))
    expect(onChange).toHaveBeenCalledWith(true)
    expect(screen.getByText(/the whole selling price, less tax, counts as profit/)).toBeInTheDocument()

    rerender(<MadeByUsSwitch checked={false} onChange={onChange} from="product" />)
    expect(screen.getByRole('switch', { name: 'Made by us' })).toBeDisabled()
    expect(screen.getByRole('switch', { name: 'Made by us' })).toBeChecked()
    expect(screen.getByText('Already marked on the product.')).toBeInTheDocument()
  })
})
