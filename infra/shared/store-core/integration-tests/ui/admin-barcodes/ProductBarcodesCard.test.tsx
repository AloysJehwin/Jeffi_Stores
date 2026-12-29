import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'

const showToast = vi.fn()
vi.mock('@/contexts/ToastContext', () => ({ useToastOptional: () => ({ showToast }), useToast: () => ({ showToast }) }))
let canWrite = true
vi.mock('@/contexts/AdminScopesContext', () => ({ useCanWrite: () => canWrite }))

import ProductBarcodesCard from '@/components/admin/barcodes/ProductBarcodesCard'

const unit = (o: any) => ({ key: o.sku, level: 'variant', unitId: o.sku, productId: 'p1', variantId: o.sku, subVariantId: null, sku: o.sku, productName: 'Spanner', label: o.label, brandId: 'b1', brand: 'Taparia', part: o.part ?? null, gtin: o.gtin ?? null, gtinSource: o.gtin ? 'amazon' : null, asin: null, candidates: o.candidates ?? [] })
const payload = {
  units: [
    unit({ sku: 'TAP-1', label: '10 mm', gtin: '4006381333931' }),
    unit({ sku: 'TAP-2', label: '12 mm', candidates: [{ id: 'c1', unitLevel: 'variant', unitId: 'TAP-2', asin: 'B0AAA', ean: '5901234123457', title: 'Taparia Spanner 12', imageUrl: null, brand: 'Taparia', part: '2', score: 80, reason: 'name_match' }] }),
  ],
  strays: [{ level: 'product', id: 'p1', gtin: '4006381333930', label: 'Spanner', children: 2 }],
}
const ok = (data: unknown) => ({ ok: true, json: async () => data })

describe('ProductBarcodesCard', () => {
  let fetchMock: ReturnType<typeof vi.fn<(...a: any[]) => any>>
  beforeEach(() => {
    canWrite = true
    showToast.mockReset()
    fetchMock = vi.fn<(...a: any[]) => any>().mockImplementation(async (_u: string, init?: any) => {
      if (init?.method === 'POST') return ok({ inline: true, counts: { safe: 2, review: 1, notFound: 0, errors: 0 } })
      if (init?.method === 'PATCH') return ok({ ok: true })
      return ok(payload)
    })
    vi.stubGlobal('fetch', fetchMock)
  })

  it('lists the units, the source and the stray note', async () => {
    render(<ProductBarcodesCard productId="p1" />)
    expect(await screen.findByText('4006381333931')).toBeInTheDocument()
    expect(screen.getByText('From Amazon')).toBeInTheDocument()
    expect(screen.getByText(/move it to the variant it belongs to/)).toBeInTheDocument()
    expect(screen.getByText('Taparia Spanner 12')).toBeInTheDocument()
  })

  it('finds on Amazon and toasts the counts', async () => {
    render(<ProductBarcodesCard productId="p1" />)
    fireEvent.click(await screen.findByRole('button', { name: 'Find on Amazon' }))
    await waitFor(() => expect(showToast).toHaveBeenCalledWith('2 matched, 1 to review, 0 not found, 0 errors.', 'success'))
  })

  it('confirms a candidate', async () => {
    render(<ProductBarcodesCard productId="p1" />)
    fireEvent.click(await screen.findByRole('button', { name: 'Confirm' }))
    await waitFor(() => expect(fetchMock.mock.calls.some(c => c[1]?.method === 'PATCH' && JSON.parse(c[1].body).action === 'confirm')).toBe(true))
  })

  it('shows the table only without products:write', async () => {
    canWrite = false
    render(<ProductBarcodesCard productId="p1" />)
    await screen.findByText('4006381333931')
    expect(screen.queryByRole('button', { name: 'Find on Amazon' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Confirm' })).not.toBeInTheDocument()
  })
})
