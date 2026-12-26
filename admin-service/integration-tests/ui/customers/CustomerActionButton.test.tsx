import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'

const showToast = vi.fn()
const refresh = vi.fn()
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast }), useToastOptional: () => ({ showToast }) }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh }), usePathname: () => '/admin/customers/u1/view', useSearchParams: () => new URLSearchParams() }))

import CustomerActionButton from '@admin/app/(admin)/admin/customers/[id]/_components/CustomerActionButton'
import { asAdmin } from '../_support'

const fetchMock = vi.fn()
const show = (state: { isActive: boolean; isFlagged: boolean }) =>
  render(asAdmin(<CustomerActionButton customerId="u1" customerName="Asha" {...state} />))
const offered = () => screen.getAllByRole('button').map(b => b.textContent)

describe('CustomerActionButton', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ success: true }) })
    vi.stubGlobal('fetch', fetchMock)
  })

  it('offers what the account is not already', () => {
    const { unmount } = show({ isActive: true, isFlagged: false })
    expect(offered()).toEqual(['Deactivate', 'Flag as Suspicious'])
    unmount()
    const off = show({ isActive: false, isFlagged: false })
    expect(offered()).toEqual(['Reactivate', 'Flag as Suspicious'])
    off.unmount()
    show({ isActive: false, isFlagged: true })
    expect(offered()).toEqual(['Reactivate'])
  })

  it('takes a deactivated customer back after a second click', async () => {
    show({ isActive: false, isFlagged: false })
    fireEvent.click(screen.getByRole('button', { name: 'Reactivate' }))
    expect(fetchMock).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Confirm Reactivate' }))
    await waitFor(() => expect(refresh).toHaveBeenCalled())
    expect(fetchMock.mock.calls[0]![0]).toBe('/api/customers/u1')
    expect(JSON.parse(fetchMock.mock.calls[0]![1].body)).toEqual({ action: 'activate' })
    expect(showToast).toHaveBeenCalledWith('"Asha" has been reactivated.', 'success')
  })
})
