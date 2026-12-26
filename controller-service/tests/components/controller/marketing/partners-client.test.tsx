import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'

const { canWrite, api } = vi.hoisted(() => ({ canWrite: vi.fn(() => true), api: vi.fn() }))
vi.mock('@/contexts/AdminScopesContext', () => ({ useCanWrite: canWrite }))
vi.mock('@/components/admin/kit/core', async importOriginal => ({ ...(await importOriginal<typeof import('@/components/admin/kit/core')>()), api }))

import PartnersClient from '@controller/app/(controller)/controller/marketing/partners/PartnersClient'

const view = {
  applications: [
    { id: 'a1', name: 'Asha Verma', email: 'asha@firm.in', phone: '+919876543210', firm: 'Verma and Co', partnerType: 'ca', city: 'Raipur', state: 'CG', clientCount: 40, website: 'verma.in', message: 'Hello', status: 'pending', reviewedBy: null, reviewedAt: null, createdAt: '2026-12-01T00:00:00Z' },
  ],
  partners: [
    { id: 'p1', email: 'ravi@agency.in', ownerId: 'o1', partnerType: 'agency', commissionPct: 10, commissionMonths: 12, status: 'active', createdAt: '2026-12-01T00:00:00Z', firm: 'Ravi Agency', name: 'Ravi', merchants: 3, accruedPaise: 900000, paidPaise: 400000, outstandingPaise: 500000 },
  ],
}

beforeEach(() => {
  api.mockReset()
  // The figures' area asks for saved layouts through the same api.
  api.mockResolvedValue({ ok: false, data: {} })
  canWrite.mockReturnValue(true)
})
afterEach(cleanup)

describe('PartnersClient', () => {
  it('shows full applicant details and the partners with their commission', () => {
    render(<PartnersClient initial={view} terms={{ pct: 10, months: 12 }} />)
    expect(screen.getByText('Asha Verma')).toBeTruthy()
    expect(screen.getByText('asha@firm.in · +919876543210')).toBeTruthy()
    expect(screen.getByText('Ravi Agency')).toBeTruthy()
    expect(screen.getAllByText('₹5,000.00').length).toBeGreaterThan(0)
  })

  it('approves an application and reloads', async () => {
    render(<PartnersClient initial={view} terms={{ pct: 10, months: 12 }} />)
    api.mockResolvedValueOnce({ ok: true, data: { emailed: true } }).mockResolvedValueOnce({ ok: true, data: { applications: [], partners: view.partners } })
    fireEvent.click(screen.getByRole('button', { name: 'Approve' }))
    await waitFor(() => expect(api).toHaveBeenCalledWith('/api/controller/marketing/partners/applications', { method: 'POST', json: { id: 'a1', action: 'approve' } }))
    await waitFor(() => expect(screen.queryByText('Asha Verma')).toBeNull())
  })

  it('records a payout for the chosen partner', async () => {
    api.mockResolvedValue({ ok: true, data: { settled: 2, applications: [], partners: [] } })
    render(<PartnersClient initial={view} terms={{ pct: 10, months: 12 }} />)
    fireEvent.click(screen.getByRole('button', { name: 'Record payout' }))
    fireEvent.change(screen.getByLabelText('Amount paid (₹)'), { target: { value: '2500' } })
    fireEvent.change(screen.getByLabelText('Payment reference'), { target: { value: 'UTR1' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save payout' }))
    await waitFor(() => expect(api).toHaveBeenCalledWith('/api/controller/marketing/partners/payouts', { method: 'POST', json: { partnerId: 'p1', amountInr: '2500', reference: 'UTR1', note: '' } }))
  })

  it('offers no actions without the write scope', () => {
    canWrite.mockReturnValue(false)
    render(<PartnersClient initial={view} terms={{ pct: 10, months: 12 }} />)
    expect(screen.queryByRole('button', { name: 'Approve' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Record payout' })).toBeNull()
  })
})
