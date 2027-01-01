import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { SupplierDetailsCard } from '@admin/app/(admin)/admin/products/[id]/view/_components/SupplierDetailsCard'

const open = async (data: object) => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({ primarySupplier: null, suppliers: [], purchaseHistory: [], ...data }) }))
  render(<SupplierDetailsCard productId="p1" />)
  fireEvent.click(screen.getByRole('button', { expanded: false }))
  await screen.findAllByText('Purchase history', { exact: false })
}

describe('SupplierDetailsCard: made by us', () => {
  afterEach(() => vi.unstubAllGlobals())
  const supplier = { supplier_id: 's1', supplier_name: 'Bolt House', unit_cost: '60', variant_id: null, sub_variant_id: null }

  it('a product the store makes itself names no supplier', async () => {
    await open({ primarySupplier: { id: 's1', name: 'Bolt House' }, made: [{ level: 'product', id: 'p1', name: 'Candle' }] })
    expect(screen.getByText('Made by us')).toBeInTheDocument()
    expect(screen.queryByText('Bolt House')).not.toBeInTheDocument()
  })

  it('only some of its options: names them, and keeps the suppliers of the rest', async () => {
    await open({ suppliers: [supplier], made: [{ level: 'variant', id: 'v1', name: 'Large' }] })
    expect(screen.getByText('Large')).toBeInTheDocument()
    expect(screen.getByText('Bolt House')).toBeInTheDocument()
  })

  it('an option made here and nobody to buy the rest from: no hint to add a supplier', async () => {
    await open({ made: [{ level: 'variant', id: 'v1', name: 'Large' }] })
    expect(screen.queryByText(/No suppliers linked/)).not.toBeInTheDocument()
  })

  it('bought goods say nothing of it', async () => {
    await open({ suppliers: [supplier], made: [] })
    expect(screen.queryByText('Made by us')).not.toBeInTheDocument()
  })
})
