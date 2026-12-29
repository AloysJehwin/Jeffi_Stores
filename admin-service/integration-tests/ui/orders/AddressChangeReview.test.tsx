import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import { readerLocale } from '../../../../infra/shared/store-core/tests/helpers/next-intl'

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), back: vi.fn() }), usePathname: () => '/admin/orders/o1' }))
vi.mock('@/contexts/AdminScopesContext', async importOriginal => ({ ...(await importOriginal<object>()), useCanWrite: () => true }))
const showToast = vi.fn<(...a: any[]) => any>()
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast }), useToastOptional: () => ({ showToast }) }))
let region: Record<string, unknown> | undefined
vi.mock('@/contexts/StoreConfigContext', async importOriginal => {
  const actual = await importOriginal<typeof import('@/contexts/StoreConfigContext')>()
  return { ...actual, useStoreConfig: () => ({ ...actual.useStoreConfig(), region }) }
})
const GERMANY = { country: 'DE', currency: 'EUR', timeZone: 'Europe/Berlin', taxRegime: 'none', fyStartMonth: 1, isIndia: false }

import AddressChangeReview from '@admin/app/(admin)/admin/orders/[id]/_components/AddressChangeReview'

const berlin = {
  full_name: 'Asha Rao',
  phone: '+4930123456',
  address_line1: 'Unter den Linden 1',
  address_line2: null,
  landmark: null,
  city: 'Berlin',
  state: 'BE',
  postal_code: '10117',
  country: 'Germany',
}
const pending = {
  id: 'r1',
  status: 'pending' as const,
  oldAddress: berlin,
  newAddress: { ...berlin, city: 'Zürich', state: 'ZH', postal_code: '8001', country: 'Switzerland' },
  adminNotes: null,
  createdAt: '2026-12-24T09:30:00.000Z',
  reviewedAt: null,
}

afterEach(() => readerLocale())

describe('AddressChangeReview', () => {
  beforeEach(() => {
    region = undefined
  })

  it('shows staff abroad what the order paid for delivery and what the new zone would charge', () => {
    region = GERMANY
    render(<AddressChangeReview orderId="o1" requests={[pending]} canWrite blockReason={null} delivery={{ paid: 4.9, charge: 24.9, currency: 'EUR' }} />)
    expect(screen.getByText('Delivery paid on this order: €4.90')).toBeInTheDocument()
    expect(screen.getByText('Delivery to the requested address would cost €24.90.')).toBeInTheDocument()
    expect(screen.getByText('Switzerland')).toBeInTheDocument()
    expect(screen.getByText(/^10117 Berlin/)).toBeInTheDocument()
    expect(screen.getByText(/^8001 Zürich/)).toBeInTheDocument()
    // No pincode or GST split note, and the request's time on the store's clock.
    expect(screen.queryByText(/Pincode changes/)).toBeNull()
    expect(screen.queryByText(/CGST/)).toBeNull()
    expect(screen.getByText(/10:30/)).toBeInTheDocument()
  })

  it("names both countries in the language of who reads it", () => {
    region = GERMANY
    readerLocale('hi')
    render(<AddressChangeReview orderId="o1" requests={[pending]} canWrite blockReason={null} delivery={{ paid: 4.9, charge: 24.9, currency: 'EUR' }} />)
    expect(screen.getByText('जर्मनी')).toBeInTheDocument()
    expect(screen.queryByText('Switzerland')).toBeNull()
  })

  it('says so when no zone takes the new address', () => {
    region = GERMANY
    render(<AddressChangeReview orderId="o1" requests={[pending]} canWrite blockReason={null} delivery={{ paid: 4.9, charge: null, currency: 'EUR' }} />)
    expect(screen.getByText('None of your shipping zones delivers this parcel to the requested address.')).toBeInTheDocument()
  })

  it('keeps the pincode and GST notes in an Indian store', () => {
    render(<AddressChangeReview orderId="o1" requests={[pending]} canWrite blockReason={null} />)
    expect(screen.getByText(/Pincode changes from 10117 to 8001/)).toBeInTheDocument()
    expect(screen.getByText(/CGST\/SGST and IGST split/)).toBeInTheDocument()
    expect(screen.queryByText('Switzerland')).toBeNull()
    expect(screen.queryByText(/Delivery paid on this order/)).toBeNull()
  })
})
