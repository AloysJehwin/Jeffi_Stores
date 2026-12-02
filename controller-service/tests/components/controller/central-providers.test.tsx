import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'

const confirm = vi.hoisted(() => vi.fn())
vi.mock('@/contexts/ConfirmContext', () => ({ useConfirm: () => confirm }))
vi.mock('@/contexts/AdminScopesContext', () => ({ useCanWrite: () => true }))

import CentralProviders from '@controller/components/controller/CentralProviders'

const payload = (o: Record<string, unknown> = {}) => ({
  razorpay: {
    source: 'saved', hint: 'rzp_live_…ABCD', mode: 'live', secretSet: true, webhookSecretSet: true, webhookUrl: 'https://x.test/api/webhooks/razorpay',
    savedAt: '2026-11-30T10:00:00.000Z', savedBy: 'ops@x.test', lastWebhookAt: null, usage: { storesOnRoute: 4, storesOwn: 2 },
  },
  delhivery: { source: 'none', hint: null, savedAt: null, savedBy: null, usage: { storesOnPlatform: 7, storesOwn: 1 } },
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
  it('shows a status tile per provider and the saved account details', async () => {
    stub(() => ({ ok: true, body: payload() }))
    render(<CentralProviders canWrite />)
    expect(await screen.findByText(/Saved in the controller on .* by ops@x.test/)).toBeTruthy()
    expect(screen.getAllByText('rzp_live_…ABCD').length).toBeGreaterThan(0)
    expect(screen.getAllByText('Live')).toHaveLength(2)
    expect(screen.getAllByText('Not set').length).toBeGreaterThan(0)
    expect(screen.getByText('Used by Jeffi Stores + 4 stores on Route')).toBeTruthy()
    expect(screen.getByText('Key secret set')).toBeTruthy()
    expect(screen.getByText('Webhook secret set')).toBeTruthy()
    expect(screen.getByText('Last webhook received none yet')).toBeTruthy()
    expect(screen.getByText('https://x.test/api/webhooks/razorpay')).toBeTruthy()
    expect(calls[0].url).toBe('/api/controller/providers/central')
  })

  it('lists what runs on each account with the store counts', async () => {
    stub(() => ({
      ok: true,
      body: payload({ delhivery: { source: 'saved', hint: '…1234', savedAt: null, savedBy: null, usage: { storesOnPlatform: 7, storesOwn: 1 } } }),
    }))
    render(<CentralProviders canWrite />)
    expect(await screen.findByText('Route payouts')).toBeTruthy()
    expect(screen.getByText('4 stores')).toBeTruthy()
    expect(screen.getByText('Stores on the platform account, billed to their wallets')).toBeTruthy()
    expect(screen.getByText('7')).toBeTruthy()
  })

  it('shows the add call and what breaks when an account is not set', async () => {
    stub(() => ({ ok: true, body: payload() }))
    render(<CentralProviders canWrite />)
    expect(await screen.findByText('Add the Delhivery account')).toBeTruthy()
    expect(screen.getByText(/Without it Jeffi Stores cannot ship/)).toBeTruthy()
    expect(screen.getByLabelText('API token')).toBeTruthy()
  })

  it('shows the load error instead of the cards', async () => {
    stub(() => ({ ok: false, body: { error: 'Forbidden' } }))
    render(<CentralProviders canWrite />)
    expect(await screen.findByText('Forbidden')).toBeTruthy()
  })

  it('hides the forms and actions for a read-only member', async () => {
    stub(() => ({ ok: true, body: payload() }))
    render(<CentralProviders canWrite={false} />)
    await screen.findByText(/Saved in the controller/)
    expect(screen.queryByRole('button', { name: /Test connection/ })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Update credentials' })).toBeNull()
    expect(screen.queryByLabelText('API token')).toBeNull()
  })

  it('reveals the update form inline, keeps Replace disabled until filled, and PUTs', async () => {
    stub((_u, init) =>
      init?.method === 'PUT'
        ? { ok: true, body: { ok: true, message: 'Keys accepted', status: payload().razorpay } }
        : { ok: true, body: payload() },
    )
    render(<CentralProviders canWrite />)
    await screen.findByText(/Saved in the controller/)
    expect(screen.queryByLabelText('Key secret')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Update credentials' }))
    const replace = screen.getByRole('button', { name: 'Replace' }) as HTMLButtonElement
    expect(replace.disabled).toBe(true)
    fireEvent.change(screen.getByLabelText('Key id'), { target: { value: 'rzp_live_NEW' } })
    fireEvent.change(screen.getByLabelText('Key secret'), { target: { value: 'sec' } })
    expect(replace.disabled).toBe(false)
    fireEvent.click(replace)
    expect(await screen.findByText('Keys accepted')).toBeTruthy()
    const put = calls.find(c => c.init?.method === 'PUT')!
    expect(JSON.parse(put.init!.body as string)).toEqual({ provider: 'razorpay', key_id: 'rzp_live_NEW', key_secret: 'sec', webhook_secret: '' })
    await waitFor(() => expect(screen.queryByLabelText('Key secret')).toBeNull())
  })

  it('saves a Delhivery token with PUT and shows the server message', async () => {
    stub((_u, init) =>
      init?.method === 'PUT'
        ? { ok: true, body: { ok: true, message: 'Delhivery accepted the token.', status: { source: 'saved', hint: '…1234', savedAt: null, savedBy: null, usage: { storesOnPlatform: 7, storesOwn: 1 } } } }
        : { ok: true, body: payload() },
    )
    render(<CentralProviders canWrite />)
    await screen.findByText('Add the Delhivery account')
    const save = screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement
    expect(save.disabled).toBe(true)
    fireEvent.change(screen.getByLabelText('API token'), { target: { value: 'tok-1234' } })
    expect(save.disabled).toBe(false)
    fireEvent.click(save)
    expect(await screen.findByText('Delhivery accepted the token.')).toBeTruthy()
    const put = calls.find(c => c.init?.method === 'PUT')!
    expect(JSON.parse(put.init!.body as string)).toEqual({ provider: 'delhivery', token: 'tok-1234' })
    expect((await screen.findAllByText('…1234')).length).toBeGreaterThan(0)
  })

  it('shows the provider error when a save is refused', async () => {
    stub((_u, init) => (init?.method === 'PUT' ? { ok: false, body: { error: 'Delhivery rejected this token.' } } : { ok: true, body: payload() }))
    render(<CentralProviders canWrite />)
    await screen.findByText('Add the Delhivery account')
    fireEvent.change(screen.getByLabelText('API token'), { target: { value: 'bad' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(await screen.findByText('Delhivery rejected this token.')).toBeTruthy()
  })

  it('tests the connection and shows the result inline', async () => {
    stub((_u, init) => (init?.method === 'POST' ? { ok: true, body: { ok: false, message: 'Razorpay said no' } } : { ok: true, body: payload() }))
    render(<CentralProviders canWrite />)
    await screen.findByText(/Saved in the controller/)
    fireEvent.click(screen.getByRole('button', { name: /Test connection/ }))
    expect(await screen.findByText(/Razorpay said no/)).toBeTruthy()
    expect(JSON.parse(calls.find(c => c.init?.method === 'POST')!.init!.body as string)).toEqual({ provider: 'razorpay' })
  })

  it('disables Clear with a hint when the account comes from the env', async () => {
    stub(() => ({ ok: true, body: payload({ razorpay: { ...payload().razorpay, source: 'env', savedAt: null, savedBy: null } }) }))
    render(<CentralProviders canWrite />)
    await screen.findAllByText('Using env fallback')
    expect((screen.getByRole('button', { name: 'Clear' }) as HTMLButtonElement).disabled).toBe(true)
    expect(screen.getByText(/env is the fallback|server env is the fallback/)).toBeTruthy()
  })

  it('clears the saved Razorpay account with DELETE after confirming', async () => {
    stub((_u, init) =>
      init?.method === 'DELETE'
        ? { ok: true, body: { ok: true, status: { source: 'none', hint: null, secretSet: false, webhookSecretSet: false, savedAt: null, savedBy: null, usage: { storesOnRoute: 4, storesOwn: 2 } } } }
        : { ok: true, body: payload() },
    )
    render(<CentralProviders canWrite />)
    await screen.findByText(/Saved in the controller/)
    fireEvent.click(screen.getByRole('button', { name: 'Clear' }))
    expect(await screen.findByText(/Saved account cleared\./)).toBeTruthy()
    expect(confirm).toHaveBeenCalledTimes(1)
    const del = calls.find(c => c.init?.method === 'DELETE')!
    expect(del.url).toBe('/api/controller/providers/central?provider=razorpay')
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Clear' })).toBeNull())
  })
})
