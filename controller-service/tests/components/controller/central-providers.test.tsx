import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'

const confirm = vi.hoisted(() => vi.fn())
vi.mock('@/contexts/ConfirmContext', () => ({ useConfirm: () => confirm }))
vi.mock('@/contexts/AdminScopesContext', () => ({ useCanWrite: () => true }))

import CentralProviders from '@controller/components/controller/CentralProviders'

const payload = (o: Record<string, unknown> = {}) => ({
  razorpay: { source: 'saved', hint: 'rzp_live_…ABCD', mode: 'live', secretSet: true, webhookSecretSet: true, webhookUrl: 'https://x.test/api/webhooks/razorpay' },
  delhivery: { source: 'none', hint: null },
  ...o,
})

type Call = { url: string; init?: RequestInit }
let calls: Call[]
const stub = (handler: (url: string, init?: RequestInit) => { ok: boolean; body: unknown }) => {
  calls = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url, init })
      const r = handler(url, init)
      return { ok: r.ok, json: async () => r.body }
    }),
  )
}

beforeEach(() => {
  vi.clearAllMocks()
  confirm.mockResolvedValue(true)
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('CentralProviders', () => {
  it('loads the status and renders both cards with masked hints', async () => {
    stub(() => ({ ok: true, body: payload() }))
    render(<CentralProviders canWrite />)
    expect(await screen.findByText('Saved in the controller')).toBeTruthy()
    expect(screen.getByText('rzp_live_…ABCD')).toBeTruthy()
    expect(screen.getByText('live')).toBeTruthy()
    expect(screen.getByText('Not set')).toBeTruthy()
    expect(calls[0].url).toBe('/api/controller/providers/central')
  })

  it('shows the load error instead of the cards', async () => {
    stub(() => ({ ok: false, body: { error: 'Forbidden' } }))
    render(<CentralProviders canWrite />)
    expect(await screen.findByText('Forbidden')).toBeTruthy()
  })

  it('hides the forms for a read-only member', async () => {
    stub(() => ({ ok: true, body: payload() }))
    render(<CentralProviders canWrite={false} />)
    await screen.findByText('Saved in the controller')
    expect(screen.queryByRole('button', { name: 'Test' })).toBeNull()
  })

  it('saves a Delhivery token with PUT and shows the server message', async () => {
    stub((_u, init) =>
      init?.method === 'PUT'
        ? { ok: true, body: { ok: true, message: 'Delhivery accepted the token.', status: { source: 'saved', hint: '…1234' } } }
        : { ok: true, body: payload() },
    )
    render(<CentralProviders canWrite />)
    await screen.findByText('Not set')
    const save = screen.getAllByRole('button', { name: 'Save' })[0] as HTMLButtonElement
    expect(save.disabled).toBe(true)
    fireEvent.change(screen.getByLabelText('API token'), { target: { value: 'tok-1234' } })
    expect(save.disabled).toBe(false)
    fireEvent.click(save)
    expect(await screen.findByText('Delhivery accepted the token.')).toBeTruthy()
    const put = calls.find(c => c.init?.method === 'PUT')!
    expect(JSON.parse(put.init!.body as string)).toEqual({ provider: 'delhivery', token: 'tok-1234' })
    expect(await screen.findByText('…1234')).toBeTruthy()
  })

  it('shows the provider error when a save is refused', async () => {
    stub((_u, init) => (init?.method === 'PUT' ? { ok: false, body: { error: 'Delhivery rejected this token.' } } : { ok: true, body: payload() }))
    render(<CentralProviders canWrite />)
    await screen.findByText('Not set')
    fireEvent.change(screen.getByLabelText('API token'), { target: { value: 'bad' } })
    fireEvent.click(screen.getAllByRole('button', { name: 'Save' })[0])
    expect(await screen.findByText('Delhivery rejected this token.')).toBeTruthy()
  })

  it('clears the saved Razorpay account with DELETE after confirming', async () => {
    stub((_u, init) =>
      init?.method === 'DELETE'
        ? { ok: true, body: { ok: true, status: { source: 'none', hint: null, secretSet: false, webhookSecretSet: false } } }
        : { ok: true, body: payload() },
    )
    render(<CentralProviders canWrite />)
    await screen.findByText('Saved in the controller')
    fireEvent.click(screen.getByRole('button', { name: 'Clear' }))
    expect(await screen.findByText('Saved account cleared.')).toBeTruthy()
    expect(confirm).toHaveBeenCalledTimes(1)
    const del = calls.find(c => c.init?.method === 'DELETE')!
    expect(del.url).toBe('/api/controller/providers/central?provider=razorpay')
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Clear' })).toBeNull())
  })
})
