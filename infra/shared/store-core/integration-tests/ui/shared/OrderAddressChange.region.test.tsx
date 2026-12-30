import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'

// The requested address reads in its own country's order: India keeps "City, State PIN", Germany reads "10115 Berlin".
vi.mock('@/components/visitor/AddressFormModal', () => ({ default: () => null }))

import OrderAddressChange from '@/components/shared/OrderAddressChange'

const addr = (over: Record<string, any> = {}) => ({
  full_name: 'Asha Rao',
  address_line1: '12 MG Road',
  address_line2: null,
  landmark: null,
  city: 'Chennai',
  state: 'TN',
  postal_code: '600001',
  phone: '9876543210',
  country: 'India',
  ...over,
})
const pending = (newAddress: any) => ({ id: 'r1', status: 'pending' as const, newAddress, adminNotes: null, createdAt: '', reviewedAt: null })
const props = { orderId: 'o1', canChange: false, currentAddress: null, onChanged: vi.fn() }

// The PIN keeps its own direction (Ltr), so the line is more than one text node.
const line = (text: string) => (_: string, el: Element | null) => el?.tagName === 'P' && el.textContent === text

describe('OrderAddressChange address lines by country', () => {
  it('an Indian address keeps its "City, State PIN" line and adds no country line', () => {
    render(<OrderAddressChange {...props} request={pending(addr())} />)
    expect(screen.getByText(line('Chennai, TN 600001'))).toBeInTheDocument()
    expect(screen.queryByText('India')).not.toBeInTheDocument()
  })

  it('a German address reads postcode first and names its country', () => {
    render(<OrderAddressChange {...props} request={pending(addr({ city: 'Berlin', state: '', postal_code: '10115', country: 'Germany' }))} />)
    expect(screen.getByText('10115 Berlin')).toBeInTheDocument()
    expect(screen.getByText('Germany')).toBeInTheDocument()
  })
})
