import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, renderHook, screen, fireEvent } from '@testing-library/react'

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), back: vi.fn() }), usePathname: () => '/admin/orders/o1' }))
vi.mock('@/contexts/AdminScopesContext', async importOriginal => ({
  ...(await importOriginal<object>()),
  useCanWrite: () => true,
  RequireWrite: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}))
const showToast = vi.fn<(...a: any[]) => any>()
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast }), useToastOptional: () => ({ showToast }) }))
let region: Record<string, unknown> | undefined
vi.mock('@/contexts/StoreConfigContext', async importOriginal => {
  const actual = await importOriginal<typeof import('@/contexts/StoreConfigContext')>()
  return { ...actual, useStoreConfig: () => ({ ...actual.useStoreConfig(), region }) }
})
const GERMANY = { country: 'DE', currency: 'EUR', timeZone: 'Europe/Berlin', taxRegime: 'none', fyStartMonth: 1, isIndia: false }

import { useOrderMoney } from '@admin/app/(admin)/admin/orders/_components/order-money'
import InitiateRefundButton from '@admin/app/(admin)/admin/orders/[id]/_components/InitiateRefundButton'
import ExternalRefundForm from '@admin/app/(admin)/admin/orders/[id]/_components/ExternalRefundForm'

describe('order amounts', () => {
  beforeEach(() => {
    region = undefined
  })

  it("read in the order's currency abroad", () => {
    region = GERMANY
    const { result } = renderHook(() => useOrderMoney())
    expect(result.current(1180, 'EUR')).toBe('€1,180.00')
    expect(result.current('24.9', null)).toBe('€24.90')
  })

  it('keep their Rs. figures in an Indian store', () => {
    const { result } = renderHook(() => useOrderMoney())
    expect(result.current(1180, 'INR')).toBe('Rs. 1,180.00')
  })

  it('a refund abroad names its amount in the store currency', () => {
    region = GERMANY
    render(<InitiateRefundButton orderId="o1" orderNumber="ORD-1" amount={1180} />)
    expect(screen.getAllByText(/€1,180\.00/).length).toBeGreaterThan(0)
    expect(screen.queryByText(/₹/)).not.toBeInTheDocument()
  })

  it('a refund in India keeps the rupee figure', () => {
    render(<InitiateRefundButton orderId="o1" orderNumber="ORD-1" amount={1180} />)
    expect(screen.getAllByText(/₹1,180\.00/).length).toBeGreaterThan(0)
  })

  it('a refund made outside the app offers UPI in India only', () => {
    const ways = () => {
      fireEvent.click(screen.getByRole('combobox'))
      return screen.getAllByRole('option').map(o => o.textContent).join(' | ')
    }
    const { unmount } = render(<ExternalRefundForm endpoint="/x" amount={100} razorpayPaid={false} onCancel={() => {}} />)
    expect(ways()).toMatch(/UPI/)
    unmount()
    region = GERMANY
    const { container } = render(<ExternalRefundForm endpoint="/x" amount={100} razorpayPaid={false} onCancel={() => {}} />)
    const abroad = ways()
    expect(abroad).toMatch(/Bank transfer/)
    expect(abroad).not.toMatch(/UPI/)
    expect(container.innerHTML).not.toMatch(/UTR|₹/)
  })
})
