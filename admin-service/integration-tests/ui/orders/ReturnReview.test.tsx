import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), back: vi.fn() }), usePathname: () => '/admin/orders/o1' }))
vi.mock('next/link', () => ({ default: ({ href, children, ...r }: any) => <a href={href} {...r}>{children}</a> }))
vi.mock('@/contexts/AdminScopesContext', async importOriginal => ({ ...(await importOriginal<object>()), useCanWrite: () => true }))
let region: Record<string, unknown> | undefined
vi.mock('@/contexts/StoreConfigContext', async importOriginal => {
  const actual = await importOriginal<typeof import('@/contexts/StoreConfigContext')>()
  return { ...actual, useStoreConfig: () => ({ ...actual.useStoreConfig(), region }) }
})
const GERMANY = { country: 'DE', currency: 'EUR', timeZone: 'Europe/Berlin', taxRegime: 'none', fyStartMonth: 1, isIndia: false }

import ReturnReview from '@admin/app/(admin)/admin/orders/[id]/_components/ReturnReview'

const approved = {
  id: 'rr1',
  type: 'refund' as const,
  status: 'approved',
  reason: 'defective',
  created_at: '2026-12-01T10:00:00Z',
  items: [{ id: 'i1', product_name: 'Drill', quantity: 1, unit_price: 19, refund_amount: 19 }],
}
const fetchMock = vi.fn()

describe('ReturnReview', () => {
  beforeEach(() => {
    region = undefined
    fetchMock.mockReset()
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ locations: [{ name: 'Main' }] }) })
    vi.stubGlobal('fetch', fetchMock)
  })

  it('offers a Delhivery return pickup in an Indian store', () => {
    render(<ReturnReview orderId="o1" returnRequest={approved} />)
    expect(screen.getByRole('button', { name: 'Create RVP Pickup (Delhivery QC)' })).toBeInTheDocument()
    expect(fetchMock).toHaveBeenCalledWith('/api/admin/delhivery/pickup-locations')
    expect(screen.getByText('₹19')).toBeInTheDocument()
  })

  it('has no Delhivery pickup in a German store, keeps the manual path and shows euros', () => {
    region = GERMANY
    render(<ReturnReview orderId="o1" returnRequest={approved} />)
    expect(screen.queryByRole('button', { name: 'Create RVP Pickup (Delhivery QC)' })).not.toBeInTheDocument()
    expect(fetchMock).not.toHaveBeenCalledWith('/api/admin/delhivery/pickup-locations')
    expect(screen.getByText('Return tracking number (optional)')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Mark Item as Received' })).toBeInTheDocument()
    expect(screen.getByText('€19.00')).toBeInTheDocument()
    expect(screen.queryAllByText(/₹/)).toHaveLength(0)
  })
})
