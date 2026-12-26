import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import { asAdmin } from '../_support'

const nav = vi.hoisted(() => ({ tab: 'gstr1' }))
vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  usePathname: () => '/admin/gst',
  useSearchParams: () => new URLSearchParams(`tab=${nav.tab}`),
}))
vi.mock('next/link', () => ({ default: ({ href, children, ...r }: any) => <a href={href} {...r}>{children}</a> }))
vi.mock('@admin/app/(admin)/admin/gst/_components/TaxCredentialsGear', () => ({ default: () => null }))

import GSTPage from '@admin/app/(admin)/admin/gst/page'

const line = (po: string, gstin: string | null, claimable: boolean, taxable: string, tax: string) => ({
  po_id: po, po_number: po, grn_number: `GRN-${po}`, received_date: '2026-12-26', supplier_id: po, supplier_name: `Supplier of ${po}`, supplier_gstin: gstin, claimable,
  product_name: 'Pencil', sku: 'P', quantity: '4.000', unit_cost: '10.00', tax_rate: '18.00', taxable_amount: taxable, tax_amount: tax, po_status: 'partial',
})
const sup = (po: string, gstin: string | null, claimable: boolean, taxable: number, tax: number) => ({ supplierName: `Supplier of ${po}`, gstin, claimable, poCount: 1, taxable, tax })
const ITC = {
  summary: { lineCount: 3, totalTaxable: 580, totalTax: 90, noGstinTaxable: 80, noGstinTax: 14.4 },
  supplierSummary: [sup('PO-1', null, false, 40, 7.2), sup('PO-2', '33AABCU9603R1ZX', true, 500, 90), sup('PO-3', '33AABCU9603', false, 40, 7.2)],
  rows: [line('PO-1', null, false, '40.00', '7.20'), line('PO-2', '33AABCU9603R1ZX', true, '500.00', '90.00'), line('PO-3', '33AABCU9603', false, '40.00', '7.20')],
}

const fetchMock = vi.fn()
const answer = (body: unknown) => Promise.resolve({ ok: true, json: async () => body })
/** The value of a figure card, by its label. */
const figure = (label: string) => screen.getByText(label).closest('.kpi-card') as HTMLElement

describe('the GST page', () => {
  beforeEach(() => {
    nav.tab = 'gstr1'
    fetchMock.mockReset()
    fetchMock.mockImplementation((url: string) => answer(url.includes('/gst/itc') ? ITC : {}))
    vi.stubGlobal('fetch', fetchMock)
  })

  it('sums what can be claimed, and beside it the tax of suppliers without a GSTIN, whose rows it marks', async () => {
    nav.tab = 'itc'
    render(asAdmin(<GSTPage />))
    await waitFor(() => expect(figure('Total ITC Claimable')).toHaveTextContent('₹90.00'))
    expect(figure('Without GSTIN, not claimable')).toHaveTextContent('₹14.40')
    expect(figure('Without GSTIN, not claimable')).toHaveTextContent('Taxable ₹80.00')
    const row = (text: string) => screen.getAllByRole('row').find(r => r.textContent!.includes(text))
    expect(row('GRN-PO-1')).toHaveTextContent('26 Dec 2026')
    expect(row('GRN-PO-1')).toHaveTextContent('₹7.20Not claimable')
    expect(row('GRN-PO-2')).not.toHaveTextContent('Not claimable')
    expect(row('No GSTIN')).toHaveTextContent('Supplier of PO-1')
    expect(row('Not a valid GSTIN')).toHaveTextContent('Supplier of PO-333AABCU9603')
  })
})
