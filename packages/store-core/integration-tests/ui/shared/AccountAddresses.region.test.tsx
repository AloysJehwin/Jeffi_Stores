import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'

// A saved address reads in its own country's order: India keeps "City, State PIN" and its country text, Germany reads "10115 Berlin".
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }))
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 'u1', firstName: 'Asha', lastName: 'Rao' }, isLoading: false }) }))
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast: vi.fn() }) }))
vi.mock('@/contexts/ConfirmContext', () => ({ useConfirm: () => vi.fn() }))
vi.mock('@/components/visitor/AccountMobileHeader', () => ({ default: () => null }))
vi.mock('@/components/business/AccountMobileHeader', () => ({ default: () => null }))
vi.mock('@/components/visitor/skeletons/account', () => ({ AddressesSkeleton: () => null }))
vi.mock('@/components/shared/AccountAddressForm', () => ({ default: () => null }))
vi.mock('@/components/visitor/FeaturedProducts', () => ({ default: () => null }))

import { AccountAddressesVisitor } from '@/components/shared/AccountAddresses'

const addr = (over: Record<string, any> = {}) => ({
  id: 'a1',
  address_type: 'shipping',
  full_name: 'Asha Rao',
  address_line1: '12 MG Road',
  city: 'Chennai',
  state: 'TN',
  postal_code: '600001',
  country: 'India',
  country_code: 'IN',
  phone: '',
  is_default: true,
  ...over,
})
let saved: any[] = []

// The PIN keeps its own direction (Ltr), so the line is more than one text node.
const line = (text: string) => (_: string, el: Element | null) => el?.tagName === 'P' && el.textContent === text

describe('saved addresses by country', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ addresses: saved }))))
  })

  it('an Indian address keeps "City, State PIN" and its country text', async () => {
    saved = [addr()]
    render(<AccountAddressesVisitor />)
    expect(await screen.findByText(line('Chennai, TN 600001'))).toBeInTheDocument()
    expect(screen.getByText('India')).toBeInTheDocument()
  })

  it('a German address reads postcode first, then its country', async () => {
    saved = [addr({ city: 'Berlin', state: '', postal_code: '10115', country: 'Germany', country_code: 'DE' })]
    render(<AccountAddressesVisitor />)
    expect(await screen.findByText('10115 Berlin')).toBeInTheDocument()
    expect(screen.getByText('Germany')).toBeInTheDocument()
  })
})
