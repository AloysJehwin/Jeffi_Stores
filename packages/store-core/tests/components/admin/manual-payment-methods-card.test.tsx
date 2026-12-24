import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react'

const showToast = vi.fn()
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast }) }))
vi.mock('@/components/admin/site-controls/controls', () => ({
  SectionCard: ({ title, children }: { title: string; children: React.ReactNode }) => <section aria-label={title}>{children}</section>,
  ToggleControl: ({ label }: { label: string }) => <div>{label}</div>,
}))
vi.mock('@/components/admin/ImageUrlInput', () => ({
  default: ({ value, onChange }: { value: string; onChange: (v: string) => void }) => <input aria-label="QR image" value={value} onChange={e => onChange(e.target.value)} />,
}))

import ManualPaymentMethodsCard from '@/components/admin/site-controls/ManualPaymentMethodsCard'
import { AdminScopesProvider } from '@/contexts/AdminScopesContext'
import type { ManualMethod } from '@/lib/payments/manual-methods/catalog'

const saved: ManualMethod = {
  id: 'pp1',
  type: 'paypal',
  name: 'PayPal (USD)',
  payee: { account: 'pay@shop.example' },
  link: '',
  qrUrl: '',
  instructions: '',
  requireReference: true,
  requireScreenshot: false,
  enabled: true,
}
const fetchMock = vi.fn()
const owner = ['settings:write', 'credentials:write']

// Store roles: super_admin is the owner, admin a manager (credentials:write is owner-only, settings:write manager and up).
function renderCard(scopes: string[], initial: ManualMethod[] = [], role = 'super_admin') {
  return render(
    <AdminScopesProvider role={role} scopes={scopes}>
      <ManualPaymentMethodsCard initial={initial} switchOn />
    </AdminScopesProvider>
  )
}

describe('ManualPaymentMethodsCard', () => {
  beforeEach(() => {
    showToast.mockReset()
    fetchMock.mockReset()
    vi.stubGlobal('fetch', fetchMock)
  })
  afterEach(cleanup)

  it('lets the owner add a method and saves the list', async () => {
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ success: true }) })
    renderCard(owner)
    expect(screen.getByText('No payment methods yet.')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Add method' }))
    fireEvent.change(screen.getByLabelText('Name shown to customers'), { target: { value: 'PayPal (USD)' } })
    fireEvent.change(screen.getByLabelText('PayPal email or link'), { target: { value: 'pay@shop.example' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save methods' }))

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1))
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe('/api/admin/settings')
    expect(init.method).toBe('PATCH')
    const body = JSON.parse(init.body)
    expect(body.key).toBe('manual_payment_methods')
    expect(JSON.parse(body.value)).toEqual([expect.objectContaining({ type: 'paypal', name: 'PayPal (USD)', payee: { account: 'pay@shop.example' }, enabled: true })])
    await waitFor(() => expect(showToast).toHaveBeenCalledWith('Payment methods saved', 'success'))
  })

  it('does not save a method that is on but has nowhere to pay', async () => {
    renderCard(owner)
    fireEvent.click(screen.getByRole('button', { name: 'Add method' }))
    fireEvent.change(screen.getByLabelText('Name shown to customers'), { target: { value: 'PayPal' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save methods' }))
    expect(showToast).toHaveBeenCalledWith('Add where to pay (the account, a payment link or a QR code) for each method that is on.', 'error')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('keeps where the money goes locked for a manager', () => {
    renderCard(['settings:write'], [saved], 'admin')
    expect(screen.getByText('Only the store owner can add a method or change where the money goes.')).toBeTruthy()
    expect((screen.getByRole('button', { name: 'Add method' }) as HTMLButtonElement).disabled).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: /^PayPal \(USD\)/ }))
    expect((screen.getByLabelText('PayPal email or link') as HTMLInputElement).disabled).toBe(true)
    expect((screen.getByLabelText('Name shown to customers') as HTMLInputElement).disabled).toBe(false)
    expect(screen.queryByLabelText('QR image')).toBeNull()
  })
})
