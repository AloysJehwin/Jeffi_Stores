import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'

const refresh = vi.hoisted(() => vi.fn())
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn(), result: vi.fn() }))
const confirm = vi.hoisted(() => vi.fn())
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh }) }))
vi.mock('@/components/admin/kit/toast', () => ({ useActionToast: () => toast }))
vi.mock('@/contexts/ConfirmContext', () => ({ useConfirm: () => confirm }))
vi.mock('@/contexts/AdminScopesContext', () => ({ useCanWrite: () => true }))

import UnlimitedWalletToggle from '@controller/components/admin/ecom/detail/UnlimitedWalletToggle'

const stubFetch = (res: { ok: boolean; body?: unknown } | 'throw') => {
  const fn = vi.fn(async () => {
    if (res === 'throw') throw new Error('offline')
    return { ok: res.ok, json: async () => res.body ?? {} }
  })
  vi.stubGlobal('fetch', fn)
  return fn
}

beforeEach(() => {
  vi.clearAllMocks()
  confirm.mockResolvedValue(true)
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('UnlimitedWalletToggle', () => {
  it('shows the off state and offers to turn it on', () => {
    render(<UnlimitedWalletToggle tenantId="t1" initial={false} locked={false} />)
    expect(screen.getByText(/Off: charges stop at the wallet floor/)).toBeTruthy()
    expect((screen.getByRole('button', { name: 'Turn on' }) as HTMLButtonElement).disabled).toBe(false)
  })

  it('is disabled and explains itself when locked', () => {
    render(<UnlimitedWalletToggle tenantId="t1" initial locked />)
    expect(screen.getByText(/Always on for Jeffi Stores/)).toBeTruthy()
    expect((screen.getByRole('button', { name: 'Turn off' }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('PUTs unlimited:true to the tenant wallet, then toasts, flips and refreshes', async () => {
    const fetchFn = stubFetch({ ok: true })
    render(<UnlimitedWalletToggle tenantId="t1" initial={false} locked={false} />)
    fireEvent.click(screen.getByRole('button', { name: 'Turn on' }))
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Wallet is now unlimited'))
    const [url, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe('/api/admin/ecom/t1/wallet')
    expect(init.method).toBe('PUT')
    expect(JSON.parse(init.body as string)).toEqual({ unlimited: true })
    expect(refresh).toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'Turn off' })).toBeTruthy()
  })

  it('does nothing when the confirmation is declined', async () => {
    const fetchFn = stubFetch({ ok: true })
    confirm.mockResolvedValue(false)
    render(<UnlimitedWalletToggle tenantId="t1" initial={false} locked={false} />)
    fireEvent.click(screen.getByRole('button', { name: 'Turn on' }))
    await waitFor(() => expect(confirm).toHaveBeenCalled())
    expect(fetchFn).not.toHaveBeenCalled()
  })

  it('toasts the server error and keeps the state on failure', async () => {
    stubFetch({ ok: false, body: { error: 'Not allowed' } })
    render(<UnlimitedWalletToggle tenantId="t1" initial={false} locked={false} />)
    fireEvent.click(screen.getByRole('button', { name: 'Turn on' }))
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Not allowed'))
    expect(refresh).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'Turn on' })).toBeTruthy()
  })

  it('falls back to a generic error when the request throws', async () => {
    stubFetch('throw')
    render(<UnlimitedWalletToggle tenantId="t1" initial locked={false} />)
    fireEvent.click(screen.getByRole('button', { name: 'Turn off' }))
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Failed to update the wallet'))
  })
})
