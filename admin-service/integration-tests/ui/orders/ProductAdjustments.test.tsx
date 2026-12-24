import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'

vi.mock('@/contexts/AdminScopesContext', async importOriginal => ({
  ...(await importOriginal<object>()),
  useCanWrite: () => true,
  RequireWrite: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}))
const showToast = vi.fn<(...a: any[]) => any>()
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast }), useToastOptional: () => ({ showToast }) }))
vi.mock('@/lib/client/live-refresh', () => ({ useLiveRefresh: () => {}, useLiveHold: () => {} }))
let region: Record<string, unknown> | undefined
vi.mock('@/contexts/StoreConfigContext', async importOriginal => {
  const actual = await importOriginal<typeof import('@/contexts/StoreConfigContext')>()
  return { ...actual, useStoreConfig: () => ({ ...actual.useStoreConfig(), region }) }
})
const GERMANY = { country: 'DE', currency: 'EUR', timeZone: 'Europe/Berlin', taxRegime: 'none', fyStartMonth: 1, isIndia: false }

import ProductAdjustments from '@admin/app/(admin)/admin/orders/[id]/_components/ProductAdjustments'

const applied = { id: 'a1', status: 'applied', net_diff: '-12.50', created_at: '2026-12-24T09:30:00.000Z', refund_status: null, legacy: false, lines: [] }
const fetchMock = vi.fn()

describe('ProductAdjustments', () => {
  beforeEach(() => {
    region = undefined
    fetchMock.mockReset()
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ history: [applied] }) })
    vi.stubGlobal('fetch', fetchMock)
  })

  it("prices and dates an adjustment abroad in the store's currency and clock", async () => {
    region = GERMANY
    render(<ProductAdjustments orderId="o1" items={[]} />)
    expect(await screen.findByText(/refund €12\.50/)).toBeInTheDocument()
    expect(screen.getByText(/10:30/)).toBeInTheDocument()
  })

  it('keeps rupees in an Indian store', async () => {
    render(<ProductAdjustments orderId="o1" items={[]} />)
    expect(await screen.findByText(/refund ₹12\.50/)).toBeInTheDocument()
  })
})
