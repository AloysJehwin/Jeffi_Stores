import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { asAdmin } from '../_support'

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }), usePathname: () => '/admin/orders', useSearchParams: () => new URLSearchParams() }))
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast: vi.fn() }), useToastOptional: () => ({ showToast: vi.fn() }) }))

import OrdersMobileList from '@admin/app/(admin)/admin/orders/_components/OrdersMobileList'
import OrderDetailModal from '@admin/app/(admin)/admin/orders/_components/OrderDetailModal'

// As the queries hand it over: without an account `users` is there, its fields empty.
const typed = {
  id: 'o1', order_number: 'OFF-1', status: 'delivered', payment_status: 'paid', source: 'offline', total_amount: 1180, currency: 'INR', created_at: '2026-12-26T05:00:00Z',
  users: { id: null, email: null, first_name: null, last_name: null, phone: null }, customer_name: 'Ravi Sample', customer_email: 'ravi@example.com', customer_phone: '9000000001',
}

describe('the customer of an order without an account', () => {
  it('has the mail address typed on the invoice, in the list on a phone', () => {
    render(asAdmin(<OrdersMobileList orders={[typed]} backUrl="/admin/orders" />))
    fireEvent.click(screen.getByRole('button', { name: /OFF-1/ }))
    expect(screen.getByText('ravi@example.com')).toBeInTheDocument()
  })

  it('has it in the quick view too, with the phone', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ order: typed, items: [] }) })))
    render(asAdmin(<OrderDetailModal order={typed} onClose={() => {}} />))
    expect(await screen.findByText('ravi@example.com')).toBeInTheDocument()
    expect(screen.getByText('9000000001')).toBeInTheDocument()
    vi.unstubAllGlobals()
  })
})
