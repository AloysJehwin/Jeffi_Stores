import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import { asAdmin } from '../_support'

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }))
let region: Record<string, unknown> | undefined
vi.mock('@/contexts/StoreConfigContext', async importOriginal => {
  const actual = await importOriginal<typeof import('@/contexts/StoreConfigContext')>()
  return { ...actual, useStoreConfig: () => ({ ...actual.useStoreConfig(), region }) }
})

import PurchaseOrdersMobileList from '@admin/app/(admin)/admin/purchase-orders/_components/PurchaseOrdersMobileList'

const GERMANY = { country: 'DE', currency: 'EUR', timeZone: 'Europe/Berlin', taxRegime: 'none', fyStartMonth: 1, isIndia: false }
const po = { id: 'p1', po_number: 'PO-1', supplier_id: 's1', supplier_name: 'Acme', supplier_email: null, status: 'draft', order_date: '2026-12-25', expected_date: null, item_count: 1, total_amount: '1234.50' }
const list = () => {
  const none = vi.fn()
  return render(asAdmin(<PurchaseOrdersMobileList pos={[po]} statusBadge={{}} sendingEmailId={null} onView={none} onSend={none} onReceive={none} onSendEmail={none} onCancel={none} />))
}

describe('PurchaseOrdersMobileList', () => {
  beforeEach(() => {
    region = undefined
  })

  it("shows an order's total in whole rupees in India", () => {
    list()
    expect(screen.getByText('₹1,235')).toBeInTheDocument()
  })

  it('keeps the cents in a store abroad', () => {
    region = GERMANY
    list()
    expect(screen.getByText('€1,234.50')).toBeInTheDocument()
  })
})
