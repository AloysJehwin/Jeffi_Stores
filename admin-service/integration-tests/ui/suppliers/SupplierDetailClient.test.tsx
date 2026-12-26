import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { asAdmin, asMember } from '../_support'

const replace = vi.fn()
let sp = new URLSearchParams()
vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace, push: vi.fn() }),
  usePathname: () => '/admin/suppliers/s1/view',
  useSearchParams: () => sp,
}))
vi.mock('next/link', () => ({ default: ({ href, children, ...r }: any) => <a href={href} {...r}>{children}</a> }))
vi.mock('@/components/admin/change-log', () => ({ ChangeLog: ({ kind }: any) => <div>changelog:{kind}</div> }))

const confirm = vi.fn()
vi.mock('@/contexts/ConfirmContext', () => ({ useConfirm: () => confirm }))
let region: Record<string, unknown> | undefined
vi.mock('@/contexts/StoreConfigContext', async importOriginal => {
  const actual = await importOriginal<typeof import('@/contexts/StoreConfigContext')>()
  return { ...actual, useStoreConfig: () => ({ ...actual.useStoreConfig(), region }) }
})
const GERMANY = { country: 'DE', currency: 'EUR', timeZone: 'Europe/Berlin', taxRegime: 'none', fyStartMonth: 1, isIndia: false }

import SupplierDetailClient from '@admin/app/(admin)/admin/suppliers/[id]/SupplierDetailClient'

const supplier = {
  name: 'Acme Supplies',
  is_active: false,
  gstin: '29ABCDE1234F1Z5',
  contact_name: 'Ravi',
  phone: '9876543210',
  email: 'ravi@acme.test',
  address: '12 Industrial Area',
  payment_terms: 30,
  bank_name: 'HDFC',
  account_number: '0001',
  ifsc: 'HDFC0001',
  upi_id: 'acme@upi',
  po_count: 4,
  po_total: '40000',
  expense_count: 2,
  expense_total: '5000',
  notes: 'Pays late',
}
const data = {
  supplier,
  pos: [{ id: 'po1', po_number: 'PO-1', order_date: '2026-01-01', expected_date: '2026-01-10', status: 'received', total_amount: '12000' }],
  expenses: [{ id: 'e1', expense_number: 'EXP-1', po_number: 'PO-1', expense_date: '2026-01-02', due_date: '2020-01-01', status: 'unpaid', total_amount: '3000' }],
  linkedProducts: [{ product_id: 'p1', product_name: 'Drill', variant_name: '18V', unit_cost: '900', is_preferred: true, moq: 5, lead_time_days: 7 }],
  purchasedProducts: [{ product_id: 'p1', product_name: 'Drill', total_qty: 20, last_unit_cost: '880', last_order_date: '2026-01-01', po_count: 2 }],
}
const fetchMock = vi.fn()

describe('SupplierDetailClient', () => {
  beforeEach(() => {
    sp = new URLSearchParams()
    region = undefined
    fetchMock.mockReset()
    fetchMock.mockResolvedValue({ json: async () => data })
    vi.stubGlobal('fetch', fetchMock)
  })

  it('shows contact, GST & payment, summary and the PO tab', async () => {
    render(asAdmin(<SupplierDetailClient id="s1" />, ['financial:read']))
    expect(await screen.findByText('Acme Supplies')).toBeInTheDocument()
    expect(fetchMock).toHaveBeenCalledWith('/api/admin/suppliers/s1')
    expect(screen.getByText('Inactive')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: '+91 9876543210' })).toHaveAttribute('href', 'tel:+919876543210')
    expect(screen.getByRole('link', { name: 'ravi@acme.test' })).toHaveAttribute('href', 'mailto:ravi@acme.test')
    expect(screen.getByText('30 days')).toBeInTheDocument()
    expect(screen.getByText('₹40,000')).toBeInTheDocument()
    // Until the table knows the width, the table and the phone card both render a row.
    for (const a of screen.getAllByRole('link', { name: 'PO-1' })) expect(a).toHaveAttribute('href', expect.stringContaining('po=PO-1'))
    expect(screen.getAllByText('Received').length).toBeGreaterThan(0)
    expect(screen.getByText('Pays late')).toBeInTheDocument()
    expect(screen.getByRole('tab', { name: 'Purchase Orders (1)' })).toBeInTheDocument()
  })

  it("shows a German supplier's tax ID and BIC without UPI, and its money in euros", async () => {
    region = GERMANY
    render(asAdmin(<SupplierDetailClient id="s1" />, ['financial:read']))
    expect(await screen.findByText('Acme Supplies')).toBeInTheDocument()
    expect(screen.getByText('Tax & Payment')).toBeInTheDocument()
    expect(screen.queryByText('GST & Payment')).not.toBeInTheDocument()
    expect(screen.queryByText('GSTIN')).not.toBeInTheDocument()
    expect(screen.getAllByText('Tax ID').length).toBeGreaterThan(0)
    expect(screen.getByText('BIC / SWIFT')).toBeInTheDocument()
    expect(screen.queryByText('IFSC')).not.toBeInTheDocument()
    expect(screen.queryByText('UPI')).not.toBeInTheDocument()
    expect(screen.queryByText('acme@upi')).not.toBeInTheDocument()
    expect(screen.getByText('€40,000')).toBeInTheDocument()
    // An order's own amount keeps its cents.
    expect(screen.getAllByText('€12,000.00').length).toBeGreaterThan(0)
    expect(screen.queryAllByText(/₹/)).toHaveLength(0)
  })

  it('switches tabs and syncs the URL', async () => {
    render(asAdmin(<SupplierDetailClient id="s1" />, ['financial:read']))
    await screen.findByText('Acme Supplies')
    fireEvent.click(screen.getByRole('tab', { name: 'Bills / Expenses (1)' }))
    expect(replace).toHaveBeenCalledWith(expect.stringContaining('/admin/suppliers/s1/view?tab=expenses'), { scroll: false })
    for (const a of screen.getAllByRole('link', { name: 'EXP-1' })) expect(a).toHaveAttribute('href', expect.stringContaining('/admin/financial/payables/e1/view'))
    expect(screen.getAllByText('Unpaid').length).toBeGreaterThan(0)
  })

  it('does not link bills without the financial scope', async () => {
    sp = new URLSearchParams('tab=expenses')
    render(asMember(<SupplierDetailClient id="s1" />, ['inventory:read']))
    expect((await screen.findAllByText('EXP-1')).length).toBeGreaterThan(0)
    expect(screen.queryByRole('link', { name: 'EXP-1' })).not.toBeInTheDocument()
  })

  it('shows linked and purchased products', async () => {
    sp = new URLSearchParams('tab=products')
    render(asAdmin(<SupplierDetailClient id="s1" />))
    expect(await screen.findByText('Linked (buy-price list)')).toBeInTheDocument()
    expect(screen.getByText('Purchased (from POs)')).toBeInTheDocument()
    expect(screen.getAllByRole('link', { name: 'Drill' }).length).toBeGreaterThanOrEqual(2)
    expect(screen.getAllByText('18V').length).toBeGreaterThan(0)
    expect(screen.getAllByText('★').length).toBeGreaterThan(0)
  })

  it('shows the change log tab', async () => {
    sp = new URLSearchParams('tab=changes')
    render(asAdmin(<SupplierDetailClient id="s1" />))
    expect(await screen.findByText('changelog:supplier')).toBeInTheDocument()
  })

  it('offers Edit with write access and the draft state labels', async () => {
    const action = vi.fn()
    const { unmount } = render(asAdmin(<SupplierDetailClient id="s1" draftCount={2} startDraftAction={action} />, ['inventory:write']))
    expect(await screen.findByRole('button', { name: 'Edit' })).toBeInTheDocument()
    expect(screen.getByText('2 drafts')).toBeInTheDocument()
    unmount()
    render(asAdmin(<SupplierDetailClient id="s1" myDraft draftCount={1} startDraftAction={action} />, ['inventory:write']))
    expect(await screen.findByRole('button', { name: 'Edit my draft' })).toBeInTheDocument()
    expect(screen.getByText('Draft pending')).toBeInTheDocument()
  })

  it('has no Edit without inventory write', async () => {
    render(asMember(<SupplierDetailClient id="s1" startDraftAction={vi.fn()} />, ['inventory:read']))
    await screen.findByText('Acme Supplies')
    expect(screen.queryByRole('button', { name: 'Edit' })).not.toBeInTheDocument()
  })

  it('starts a purchase order for the supplier while it is active', async () => {
    const ui = asAdmin(<SupplierDetailClient id="s1" />, ['inventory:write'])
    const { unmount } = render(ui)
    await screen.findByText('Acme Supplies')
    expect(screen.queryByRole('link', { name: 'New purchase order' })).not.toBeInTheDocument()
    unmount()
    fetchMock.mockResolvedValue({ json: async () => ({ ...data, supplier: { ...supplier, is_active: true } }) })
    render(ui)
    expect(await screen.findByRole('link', { name: 'New purchase order' })).toHaveAttribute('href', '/admin/purchase-orders/new?supplier=s1')
  })

  it('shows not found with the API error and a way back', async () => {
    fetchMock.mockResolvedValue({ json: async () => ({ error: 'no such supplier' }) })
    render(asAdmin(<SupplierDetailClient id="x" />))
    expect(await screen.findByText('Supplier not found.')).toBeInTheDocument()
    expect(screen.getByText('no such supplier')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Back to Suppliers' })).toBeInTheDocument()
  })

  it('falls back to not found when the request rejects', async () => {
    fetchMock.mockRejectedValue(new Error('net'))
    render(asAdmin(<SupplierDetailClient id="x" />))
    await waitFor(() => expect(screen.getByText('Supplier not found.')).toBeInTheDocument())
  })
})
