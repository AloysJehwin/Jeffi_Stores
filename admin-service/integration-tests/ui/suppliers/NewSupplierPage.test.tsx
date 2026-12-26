import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { asAdmin } from '../_support'

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => '/admin/suppliers/new',
  useSearchParams: () => new URLSearchParams(),
}))
vi.mock('next/link', () => ({ default: ({ href, children, ...r }: any) => <a href={href} {...r}>{children}</a> }))
vi.mock('@/components/admin/MobileEditBlock', () => ({ default: ({ children }: any) => <>{children}</> }))
let region: Record<string, unknown> | undefined
vi.mock('@/contexts/StoreConfigContext', async importOriginal => {
  const actual = await importOriginal<typeof import('@/contexts/StoreConfigContext')>()
  return { ...actual, useStoreConfig: () => ({ ...actual.useStoreConfig(), region }) }
})
const GERMANY = { country: 'DE', currency: 'EUR', timeZone: 'Europe/Berlin', taxRegime: 'none', fyStartMonth: 1, isIndia: false }

import NewSupplierPage from '@admin/app/(admin)/admin/suppliers/new/page'

const fetchMock = vi.fn()

describe('NewSupplierPage', () => {
  beforeEach(() => {
    region = undefined
    fetchMock.mockReset()
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({}) })
    vi.stubGlobal('fetch', fetchMock)
  })

  it('asks an Indian store for a GSTIN, an IFSC code and a UPI ID', () => {
    render(asAdmin(<NewSupplierPage />))
    expect(screen.getByLabelText('GSTIN')).toHaveAttribute('maxlength', '15')
    expect(screen.getByLabelText('IFSC Code')).toBeInTheDocument()
    expect(screen.getByLabelText('UPI ID')).toBeInTheDocument()
    expect(screen.queryByLabelText('Tax ID')).not.toBeInTheDocument()
  })

  it('asks a German store for a tax ID in any form and a BIC, with no UPI and no IFSC lookup', () => {
    region = GERMANY
    render(asAdmin(<NewSupplierPage />))
    const tax = screen.getByLabelText('Tax ID')
    expect(tax).toHaveAttribute('maxlength', '20')
    expect(tax).not.toHaveAttribute('placeholder')
    expect(screen.queryByLabelText('GSTIN')).not.toBeInTheDocument()
    const bic = screen.getByLabelText('BIC / SWIFT')
    fireEvent.change(bic, { target: { value: 'COBADEFFXXX' } })
    fireEvent.blur(bic)
    expect(fetchMock.mock.calls.some(c => new URL(String(c[0]), 'http://localhost').hostname === 'ifsc.razorpay.com')).toBe(false)
    expect(screen.queryByLabelText('IFSC Code')).not.toBeInTheDocument()
    expect(screen.queryByLabelText('UPI ID')).not.toBeInTheDocument()
  })

  it('takes a German phone with its country code and sends it whole', async () => {
    region = GERMANY
    const { container } = render(asAdmin(<NewSupplierPage />))
    expect(screen.queryByText('+91')).not.toBeInTheDocument()
    fireEvent.change(container.querySelector('#sup-name')!, { target: { value: 'Schrauben GmbH' } })
    fireEvent.change(container.querySelector('#sup-phone')!, { target: { value: '015123456789' } })
    fireEvent.submit(container.querySelector('form')!)
    await waitFor(() => expect(fetchMock.mock.calls.some(c => c[0] === '/api/admin/inventory/suppliers')).toBe(true))
    const sent = fetchMock.mock.calls.find(c => c[0] === '/api/admin/inventory/suppliers')!
    expect(JSON.parse(sent[1].body).phone).toBe('+4915123456789')
  })
})
