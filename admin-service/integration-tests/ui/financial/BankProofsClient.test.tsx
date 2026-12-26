import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { asAdmin, asMember } from '../_support'

vi.mock('next/link', () => ({ default: ({ href, children, ...r }: any) => <a href={href} {...r}>{children}</a> }))
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => '/admin/financial/upi',
  useSearchParams: () => new URLSearchParams(),
}))
const showToast = vi.fn<(...a: any[]) => any>()
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast }), useToastOptional: () => ({ showToast }) }))
const confirm = vi.fn<(...a: any[]) => any>()
vi.mock('@/contexts/ConfirmContext', () => ({ useConfirm: () => confirm }))
const cfg = vi.hoisted(() => ({ region: undefined as undefined | Record<string, unknown> }))
vi.mock('@/contexts/StoreConfigContext', async importOriginal => {
  const actual = await importOriginal<typeof import('@/contexts/StoreConfigContext')>()
  return { ...actual, useStoreConfig: () => ({ ...actual.useStoreConfig(), region: cfg.region }) }
})
vi.mock('@/components/admin/AdminSelect', () => ({
  default: ({ value, onChange, options }: any) => (
    <select aria-label="status" value={value} onChange={e => onChange(e.target.value)}>
      {options.map((o: any) => <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
  ),
}))

import BankProofsClient from '@admin/app/(admin)/admin/financial/upi/BankProofsClient'
import { defaultsForCountry } from '@/lib/region/store-region'

const proof = {
  id: 'p1',
  order_id: 'o1',
  order_number: 'ORD-55',
  status: 'pending',
  utr: 'UTR123456789',
  amount: '1234.50',
  paid_on: '2026-12-01',
  total_amount: '1234.50',
  customer_name: 'Asha Rao',
  customer_email: 'asha@x.test',
  files: [{ name: 'receipt.pdf', mime: 'application/pdf', size: 100, url: 'https://files.test/receipt.pdf' }],
  ocr_status: 'done',
  ocr_fields: { utr: 'UTR123456789', amount: 1000, date: '2026-12-01', account: null },
  checks: { utr: 'match', amount: 'mismatch', date: 'match', payee: 'not_found', typedAmount: 'match' },
  reject_reason: null,
  created_at: '2026-12-01T10:00:00Z',
  utr_also_on: null,
}
const json = (ok: boolean, body: unknown = {}) => ({ ok, json: async () => body })
const list = { items: [proof], total: 1, bank: { holder: 'Jeffi Traders', accountNumber: '50100123456789', ifsc: 'HDFC0000123' } }
const fetchMock = vi.fn()
const decisions = () => fetchMock.mock.calls.filter(c => String(c[0]).includes('/decide'))

describe('BankProofsClient', () => {
  beforeEach(() => {
    showToast.mockReset()
    confirm.mockResolvedValue(true)
    cfg.region = undefined
    fetchMock.mockReset()
    fetchMock.mockImplementation(async (url: string) => (String(url).includes('/decide') ? json(true) : json(true, list)))
    vi.stubGlobal('fetch', fetchMock)
  })

  it('lists a proof with its files and what the receipt matched', async () => {
    render(asAdmin(<BankProofsClient />))
    expect(await screen.findByRole('link', { name: '#ORD-55' })).toHaveAttribute('href', expect.stringContaining('/admin/orders/o1'))
    expect(screen.getByRole('link', { name: 'receipt.pdf' })).toHaveAttribute('href', 'https://files.test/receipt.pdf')
    expect(screen.getByText('50100123456789')).toBeInTheDocument()
    expect(String(fetchMock.mock.calls[0][0])).toContain('status=pending')
  })

  it('outside India lists what to check without the receipt reading, which knows Indian receipts only', async () => {
    cfg.region = { country: 'DE', isIndia: false, ...defaultsForCountry('DE') }
    render(asAdmin(<BankProofsClient />))
    expect(await screen.findByRole('link', { name: '#ORD-55' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'receipt.pdf' })).toBeInTheDocument()
    expect(screen.getByText('UTR123456789')).toBeInTheDocument()
    expect(screen.queryByText('On the receipt')).not.toBeInTheDocument()
    expect(screen.queryByText('Differs')).not.toBeInTheDocument()
  })

  it('says when the order costs something else since the proof was sent; a decided one keeps what was checked then', async () => {
    const show = (over: object) => {
      fetchMock.mockResolvedValueOnce(json(true, { ...list, items: [{ ...proof, ...over }] }))
      return render(asAdmin(<BankProofsClient />))
    }
    const said = 'Customer entered ₹1,234.50, but the order total is ₹1,300.00.'
    const waiting = show({ total_amount: '1300.00' })
    expect(await screen.findByText(said)).toBeInTheDocument()
    waiting.unmount()
    show({ total_amount: '1300.00', status: 'rejected' })
    expect(await screen.findByRole('link', { name: '#ORD-55' })).toBeInTheDocument()
    expect(screen.queryByText(said)).not.toBeInTheDocument()
  })

  it('approves after a confirmation', async () => {
    render(asAdmin(<BankProofsClient />))
    fireEvent.click(await screen.findByRole('button', { name: 'Approve' }))
    await waitFor(() => expect(decisions()).toHaveLength(1))
    expect(decisions()[0][0]).toBe('/api/admin/payments/bank-transfer/p1/decide')
    expect(JSON.parse(decisions()[0][1].body)).toEqual({ action: 'approve' })
  })

  it('rejects only with a reason', async () => {
    render(asAdmin(<BankProofsClient />))
    fireEvent.click(await screen.findByRole('button', { name: 'Reject' }))
    fireEvent.change(await screen.findByLabelText('Reason, sent to the customer', { exact: false }), { target: { value: 'Amount is short' } })
    const buttons = screen.getAllByRole('button', { name: 'Reject' })
    fireEvent.click(buttons[buttons.length - 1])
    await waitFor(() => expect(decisions()).toHaveLength(1))
    expect(JSON.parse(decisions()[0][1].body)).toEqual({ action: 'reject', reason: 'Amount is short' })
  })

  it('disables the decisions without the write scope', async () => {
    render(asMember(<BankProofsClient />, ['financial:read']))
    expect(await screen.findByRole('button', { name: 'Approve' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Reject' })).toBeDisabled()
  })
})
