import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'

vi.mock('@/components/admin/AdminSelect', () => ({
  default: ({ value, onChange, options, ariaLabel, placeholder }: any) => (
    <select aria-label={ariaLabel ?? placeholder} value={value} onChange={e => onChange(e.target.value)}>
      <option value="">--</option>
      {options.map((o: any) => <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
  ),
}))

import BulkOpFields, { bulkReady, bulkValue } from '@admin/app/(admin)/admin/controls/_components/BulkOpFields'
import LogValue from '@admin/app/(admin)/admin/controls/_components/LogValue'
import { OPERATIONS } from '@admin/app/(admin)/admin/controls/_components/operations'

const draw = (opKey: string, fields: Record<string, string> = {}) => {
  const onChange = vi.fn()
  render(<BulkOpFields opKey={opKey} fields={fields} onChange={onChange} inheritToVariants={false} onInherit={vi.fn()} />)
  return onChange
}

describe('BulkOpFields', () => {
  it('computes every level from units when stock sync is switched on, and leaves them when off', () => {
    expect(bulkValue('set_stock_sync', { enabled: 'true' })).toEqual({ enabled: true, products: 'computed', variants: 'computed', subs: 'computed' })
    expect(bulkValue('set_stock_sync', { enabled: 'false', subs: 'Out of Stock' })).toEqual({ enabled: false, products: 'keep', variants: 'keep', subs: 'Out of Stock' })
    expect(bulkReady('set_stock_sync', {})).toBe(false)
    expect(bulkReady('set_stock_status', { products: 'keep' })).toBe(false)
  })

  it('asks on or off and a status per level', () => {
    const onChange = draw('set_stock_sync')
    expect(screen.getAllByRole('combobox')).toHaveLength(4)
    fireEvent.change(screen.getAllByRole('combobox')[0]!, { target: { value: 'true' } })
    expect(onChange).toHaveBeenCalledWith({ enabled: 'true' })
  })

  it('sends only the filled declaration fields', () => {
    draw('set_declarations')
    expect(screen.getAllByRole('textbox')).toHaveLength(7)
    expect(bulkValue('set_declarations', { packer_name: ' Acme ', importer_name: '' })).toEqual({ packer_name: 'Acme' })
  })
})

describe('LogValue', () => {
  it('names where a forced stock sync came from', () => {
    render(<LogValue value={{ source: 'site_controls' }} />)
    expect(screen.getByText(/forced by Site Controls stock validation/)).toBeInTheDocument()
  })

  it('says cleared for a blanked field', () => {
    render(<LogValue def={OPERATIONS.find(o => o.clearable)} value={null} />)
    expect(screen.getByText(/cleared/)).toBeInTheDocument()
  })
})
