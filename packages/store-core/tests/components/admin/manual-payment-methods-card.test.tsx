import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react'

const showToast = vi.fn()
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast }) }))
vi.mock('@/components/admin/site-controls/controls', () => ({
  SectionCard: ({ title, children }: { title: string; children: React.ReactNode }) => <section aria-label={title}>{children}</section>,
  ToggleControl: ({ label }: { label: string }) => <div>{label}</div>,
}))
// The store's region: India (no region yet) unless a test sets one.
const store = vi.hoisted(() => ({ region: undefined as { country: string; isIndia: boolean } | undefined }))
vi.mock('@/contexts/StoreConfigContext', async importOriginal => {
  const actual = await importOriginal<typeof import('@/contexts/StoreConfigContext')>()
  return { ...actual, useStoreConfig: () => ({ ...actual.useStoreConfig(), region: store.region as never }) }
})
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
    store.region = undefined
  })
  afterEach(cleanup)

  const typeOptions = () => {
    fireEvent.click(screen.getByRole('combobox'))
    return screen.getAllByRole('option').map(o => o.textContent?.trim())
  }
  const CLASSIC = ['PayPal', 'Wise', 'International bank transfer', 'Zelle', 'Venmo', 'Cash App', 'Interac e-Transfer', 'PIX', 'M-Pesa', 'Other']

  it('offers an Indian store the ten types it always had, in the same order', () => {
    renderCard(owner)
    fireEvent.click(screen.getByRole('button', { name: 'Add method' }))
    expect(typeOptions()).toEqual(CLASSIC)
  })

  it("offers a store abroad its own country's types first and the rest after", () => {
    store.region = { country: 'DE', isIndia: false }
    renderCard(owner)
    fireEvent.click(screen.getByRole('button', { name: 'Add method' }))
    const list = typeOptions()
    expect(list[0]).toBe('SEPA bank transfer')
    expect(list).toHaveLength(20)
    expect(list.at(-1)).toBe('Other')
  })

  it("marks a newer type's wrong value on its field and does not save it while it is on", () => {
    renderCard(owner, [{ ...saved, id: 'se1', type: 'sepa', name: 'SEPA', payee: { holder: 'Shop GmbH', account: 'DE89370400440532013001' } }])
    fireEvent.click(screen.getByRole('button', { name: /^SEPA/ }))
    expect(screen.getByText('This is not a valid IBAN of a SEPA country. Check the country code, the length and the digits.')).toBeTruthy()
    fireEvent.change(screen.getByLabelText('Name shown to customers'), { target: { value: 'SEPA (EUR)' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save methods' }))
    expect(showToast).toHaveBeenCalledWith('Correct the details marked in each method that is on.', 'error')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('only hints at a doubtful value in a classic method, and only abroad', () => {
    const bank = { ...saved, id: 'ib1', type: 'intl_bank' as const, name: 'Bank', payee: { holder: 'Shop LLC', account: '12345678', routing: '021000022' } }
    const hint = 'This routing number does not add up. A US routing number has 9 digits, the last one a check digit.'
    renderCard(owner, [bank])
    fireEvent.click(screen.getByRole('button', { name: /^Bank/ }))
    expect(screen.queryByText(hint)).toBeNull()
    cleanup()
    store.region = { country: 'US', isIndia: false }
    renderCard(owner, [bank])
    fireEvent.click(screen.getByRole('button', { name: /^Bank/ }))
    expect(screen.getByText(hint)).toBeTruthy()
  })

  it('tells an owner abroad what customers read about paying by PayPal', () => {
    const note = 'The pay page asks customers to pay in PayPal for goods and services, never with Friends and Family.'
    renderCard(owner, [saved])
    fireEvent.click(screen.getByRole('button', { name: /^PayPal \(USD\)/ }))
    expect(screen.queryByText(note)).toBeNull()
    cleanup()
    store.region = { country: 'US', isIndia: false }
    renderCard(owner, [saved])
    fireEvent.click(screen.getByRole('button', { name: /^PayPal \(USD\)/ }))
    expect(screen.getByText(note)).toBeTruthy()
  })

  it("keeps a saved method's type in an Indian store's list", () => {
    renderCard(owner, [{ ...saved, id: 'se1', type: 'sepa', name: 'SEPA', payee: { holder: 'Shop GmbH', account: 'DE89370400440532013000' } }])
    fireEvent.click(screen.getByRole('button', { name: /^SEPA/ }))
    expect(typeOptions()).toEqual([...CLASSIC, 'SEPA bank transfer'])
    expect((screen.getByLabelText('IBAN') as HTMLInputElement).value).toBe('DE89370400440532013000')
  })

  it('gives each method the first line on phones, its tags below a long name, the switch and buttons after them', () => {
    renderCard(owner, [{ ...saved, type: 'intl_bank', name: 'Bank transfer (SEPA)' }])
    const row = screen.getByRole('button', { name: /^Bank transfer \(SEPA\)/ })
    expect(row.className).toContain('max-md:basis-full')
    const type = screen.getByText('International bank transfer')
    expect(type.className).toContain('max-md:shrink')
    expect(type.parentElement!.className).toMatch(/flex-wrap.* md:contents/)
    expect(screen.getByRole('button', { name: 'Move Bank transfer (SEPA) up' }).parentElement!.className).toContain('max-md:ms-auto')
  })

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

  it('says why the manual PayPal is hidden while the store\'s PayPal account is connected', () => {
    render(
      <AdminScopesProvider role="super_admin" scopes={owner}>
        <ManualPaymentMethodsCard initial={[saved]} switchOn hiddenTypes={['paypal']} />
      </AdminScopesProvider>
    )
    expect(screen.getByTestId('manual-hidden-by-paypal').textContent).toBe('Hidden at checkout while your PayPal account is connected')
  })
})
