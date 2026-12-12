import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, cleanup, waitFor } from '@testing-library/react'

import PackingProofCard from '@admin/app/(admin)/admin/orders/[id]/_components/PackingProofCard'

const session = {
  id: 's1', status: 'packed', warehouseName: 'Main', packerName: 'Pat', packedAt: '2026-12-12T05:00:00Z',
  packages: [{ id: 'p1', packageNo: 1, lengthCm: 30, breadthCm: 20, heightCm: 10, weightGrams: 1250, awbNumber: '111222333444' }],
  photos: [{ id: 'ph1', kind: 'sealed', url: 'https://s3.example/signed' }],
  events: [{ id: 'e1', kind: 'seal', code: null, createdAt: '2026-12-12T05:00:00Z' }, { id: 'e2', kind: 'pack', code: 'SKU-1', createdAt: '2026-12-12T04:50:00Z' }],
}
const fetchWith = (body: unknown, ok = true) => vi.stubGlobal('fetch', vi.fn(async () => ({ ok, json: async () => body })))

describe('PackingProofCard', () => {
  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
  })

  it('renders nothing when the order never reached the bench', async () => {
    fetchWith({ sessions: [] })
    const { container } = render(<PackingProofCard orderId="o1" />)
    await waitFor(() => expect(fetch).toHaveBeenCalledWith('/api/admin/packing/orders/o1'))
    expect(container.textContent).toBe('')
  })

  it('renders nothing when the request fails', async () => {
    fetchWith({}, false)
    const { container } = render(<PackingProofCard orderId="o1" />)
    await waitFor(() => expect(fetch).toHaveBeenCalled())
    expect(container.textContent).toBe('')
  })

  it('shows the packer, boxes, AWB, photos and the timeline', async () => {
    fetchWith({ sessions: [session] })
    render(<PackingProofCard orderId="o1" />)
    expect(await screen.findByText('Sealed')).toBeTruthy()
    expect(screen.getByText(/packed by Pat/)).toBeTruthy()
    expect(screen.getByText(/30 x 20 x 10 cm/)).toBeTruthy()
    expect(screen.getByText(/1.25 kg · 111222333444/)).toBeTruthy()
    const link = screen.getByRole('link') as HTMLAnchorElement
    expect(link.href).toBe('https://s3.example/signed')
    expect(link.target).toBe('_blank')
    expect(screen.getByText(/Packed · SKU-1/)).toBeTruthy()
  })
})
