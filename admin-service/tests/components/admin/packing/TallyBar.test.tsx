import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, cleanup, fireEvent } from '@testing-library/react'
let region: Record<string, unknown> | undefined
vi.mock('@/contexts/StoreConfigContext', async importOriginal => {
  const actual = await importOriginal<typeof import('@/contexts/StoreConfigContext')>()
  return { ...actual, useStoreConfig: () => ({ ...actual.useStoreConfig(), region }) }
})
const GERMANY = { country: 'DE', currency: 'EUR', timeZone: 'Europe/Berlin', taxRegime: 'none', fyStartMonth: 1, isIndia: false }

import TallyBar from '@admin/app/(admin)/admin/orders/packing/TallyBar'

const bench = (status = 'packing', extra: Record<string, unknown> = {}) =>
  ({
    session: { id: 's1', status, holdReason: 'short' },
    order: { awbNumber: null },
    boxes: [{ id: 'b1', name: 'Medium' }],
    packages: [{ boxId: 'b1', weightGrams: 1500, awbNumber: null }],
    tally: { packed: 2, total: 3, short: 1, damaged: 0, complete: false, lines: [] },
    ...extra,
  }) as any

function mount(b = bench(), nextNumber: string | null = 'ORD-1044') {
  const f = { onHold: vi.fn(), onRelease: vi.fn(), onSeal: vi.fn(), onNext: vi.fn(), onBook: vi.fn() }
  render(<TallyBar bench={b} busy={false} nextNumber={nextNumber} {...f} />)
  return f
}

describe('TallyBar', () => {
  afterEach(() => {
    cleanup()
    region = undefined
  })

  it('shows packed of total, the box and the weight', () => {
    mount()
    expect(screen.getByText('2 of 3')).toBeTruthy()
    expect(screen.getByText('Medium')).toBeTruthy()
    expect(screen.getByText('1.50 kg')).toBeTruthy()
  })

  it('seals and moves on with the next order number', () => {
    const f = mount()
    fireEvent.click(screen.getByRole('button', { name: /Seal & next ORD-1044/ }))
    expect(f.onSeal).toHaveBeenCalled()
  })

  it('holds with a reason chip and a note, inline', () => {
    const f = mount()
    fireEvent.click(screen.getByRole('button', { name: 'Hold' }))
    const confirm = screen.getByRole('button', { name: 'Put on hold' }) as HTMLButtonElement
    expect(confirm.disabled).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: 'Short stock' }))
    fireEvent.change(screen.getByPlaceholderText('Note for the team (optional)'), { target: { value: 'bin empty' } })
    fireEvent.click(confirm)
    expect(f.onHold).toHaveBeenCalledWith('short', 'bin empty')
  })

  it('offers release on a held session', () => {
    const f = mount(bench('on_hold'))
    fireEvent.click(screen.getByRole('button', { name: 'Release to bench' }))
    expect(f.onRelease).toHaveBeenCalled()
    expect(screen.queryByRole('button', { name: /Seal/ })).toBeNull()
  })

  it('offers booking on a sealed session without an AWB, and the next parcel', () => {
    const f = mount(bench('packed'))
    fireEvent.click(screen.getByRole('button', { name: 'Book' }))
    fireEvent.click(screen.getByRole('button', { name: /Next parcel ORD-1044/ }))
    expect(f.onBook).toHaveBeenCalled()
    expect(f.onNext).toHaveBeenCalled()
  })

  it('offers Add tracking instead of booking abroad, and nothing without the handler', () => {
    region = GERMANY
    const f = mount(bench('packed'))
    expect(screen.queryByRole('button', { name: 'Book' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Add tracking' }))
    expect(f.onBook).toHaveBeenCalled()
    cleanup()
    render(<TallyBar bench={bench('packed')} busy={false} nextNumber={null} onHold={vi.fn()} onRelease={vi.fn()} onSeal={vi.fn()} onNext={vi.fn()} />)
    expect(screen.queryByRole('button', { name: 'Add tracking' })).toBeNull()
  })
})
