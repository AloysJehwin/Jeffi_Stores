import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'

vi.mock('@/contexts/AdminScopesContext', () => ({ useCanWrite: () => true }))
vi.mock('@/contexts/ConfirmContext', () => ({ useConfirm: () => () => Promise.resolve(true) }))
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }))
vi.mock('@/components/admin/kit/toast', async orig => ({ ...(await orig<object>()), useActionToast: () => toast }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn<(...a: any[]) => any>() }) }))

import PayoutSetupButton from '@controller/components/admin/ecom/detail/PayoutSetupButton'
import ReconcileButton from '@controller/components/admin/ecom/detail/ReconcileButton'

describe('ReconcileButton (render + interaction)', () => {
  it('renders the reconcile button', () => {
    render(<ReconcileButton tenantId="t1" />)
    expect(screen.getByRole('button', { name: /Reconcile now/ })).toBeInTheDocument()
  })

  it('POSTs to the reconcile endpoint on click', async () => {
    const fetchMock = vi.fn<(...a: any[]) => any>().mockResolvedValue({ ok: true, json: async () => ({ settled: 2, scanned: 5 }) })
    vi.stubGlobal('fetch', fetchMock)
    render(<ReconcileButton tenantId="store9" />)
    fireEvent.click(screen.getByRole('button', { name: /Reconcile now/ }))
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1))
    expect(fetchMock.mock.calls[0][0]).toBe('/api/admin/ecom/store9/reconcile-settlements')
    expect(fetchMock.mock.calls[0][1]).toMatchObject({ method: 'POST' })
  })
})

describe('PayoutSetupButton', () => {
  it('sets the payout account up again and names the part that still fails', async () => {
    const fetchMock = vi.fn<(...a: any[]) => any>().mockResolvedValue({ ok: true, json: async () => ({ linkedAccountId: 'acc_1', problems: [{ part: 'bank', reason: 'invalid IFSC' }] }) })
    vi.stubGlobal('fetch', fetchMock)
    render(<PayoutSetupButton tenantId="store9" />)
    fireEvent.click(screen.getByRole('button', { name: /Set up again/ }))
    await vi.waitFor(() => expect(toast.error).toHaveBeenCalledWith('Bank: invalid IFSC'))
    expect(fetchMock.mock.calls[0]).toEqual(['/api/admin/ecom/store9/payout-account', { method: 'POST' }])
  })
})
