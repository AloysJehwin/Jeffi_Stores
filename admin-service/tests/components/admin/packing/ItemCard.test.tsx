import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, cleanup, fireEvent } from '@testing-library/react'

import ItemCard from '@admin/app/(admin)/admin/orders/packing/ItemCard'

const item = { id: 'i1', productId: 'p1', variantId: null, name: 'Travel pouch', sku: 'FL-TP-SND', variantName: 'Sand', imageUrl: null, qty: 3, serialized: false, batchTracked: false, bins: ['A-01'], lengthCm: null, breadthCm: null, heightCm: null, weightGrams: null }
const line = (over = {}) => ({ itemId: 'i1', qty: 3, packed: 1, short: 0, damaged: 0, remaining: 2, done: false, ...over })

function mount(props: Partial<React.ComponentProps<typeof ItemCard>> = {}) {
  const fns = { onPack: vi.fn(), onUnpack: vi.fn(), onShort: vi.fn(), onDamaged: vi.fn() }
  render(<ItemCard item={item} line={line()} events={[]} locked={false} highlight={false} scanEachUnit={false} {...fns} {...props} />)
  return fns
}

describe('ItemCard', () => {
  afterEach(cleanup)

  it('shows the name, SKU, bin and the packed counter', () => {
    mount()
    expect(screen.getByText('Travel pouch')).toBeTruthy()
    expect(screen.getByText('FL-TP-SND')).toBeTruthy()
    expect(screen.getByText('A-01')).toBeTruthy()
    expect(screen.getByText((_, el) => el?.tagName === 'P' && el.textContent === '1 / 3')).toBeTruthy()
  })

  it('packs everything still open in one press, or one unit with scan-each-unit', () => {
    const a = mount()
    fireEvent.click(screen.getByRole('button', { name: 'Packed' }))
    expect(a.onPack).toHaveBeenCalledWith(2)
    cleanup()
    const b = mount({ scanEachUnit: true })
    fireEvent.click(screen.getByRole('button', { name: 'Packed' }))
    expect(b.onPack).toHaveBeenCalledWith(1)
  })

  it('marks short, damaged and takes one out', () => {
    const f = mount()
    fireEvent.click(screen.getByRole('button', { name: 'Short' }))
    fireEvent.click(screen.getByRole('button', { name: 'Damaged' }))
    fireEvent.click(screen.getByRole('button', { name: 'Take one out' }))
    expect(f.onShort).toHaveBeenCalled()
    expect(f.onDamaged).toHaveBeenCalled()
    expect(f.onUnpack).toHaveBeenCalled()
  })

  it('asks for the serial of a serialized line and sends it with the unit', () => {
    const f = mount({ item: { ...item, serialized: true } })
    fireEvent.click(screen.getByRole('button', { name: 'Packed' }))
    fireEvent.change(screen.getByPlaceholderText('Scan or type the serial'), { target: { value: ' SN-9 ' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add' }))
    expect(f.onPack).toHaveBeenCalledWith(1, { serial: 'SN-9' })
  })

  it('shows captured serials and disables the buttons when locked or done', () => {
    mount({ locked: true, line: line({ done: true, packed: 3, remaining: 0 }), events: [{ id: 'e', kind: 'pack', orderItemId: 'i1', code: null, quantity: 1, payload: { serial: 'SN-1' }, adminId: null, undoneAt: null, createdAt: '' }] as any })
    expect(screen.getByText('SN-1')).toBeTruthy()
    expect((screen.getByRole('button', { name: 'Packed' }) as HTMLButtonElement).disabled).toBe(true)
  })
})
