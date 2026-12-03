import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'

import CentralProviders from '@controller/components/controller/CentralProviders'

const payload = (o: Record<string, unknown> = {}) => ({
  razorpay: {
    configured: true, hint: 'rzp_live_…ABCD', mode: 'live', secretSet: true, webhookSecretSet: true, webhookUrl: 'https://x.test/api/webhooks/razorpay',
    lastWebhookAt: null, usage: { storesOnRoute: 4, storesOwn: 2 },
  },
  delhivery: { configured: false, hint: null, usage: { storesOnPlatform: 7, storesOwn: 1 } },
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

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('CentralProviders', () => {
  it('shows a status tile per provider and the account details', async () => {
    stub(() => ({ ok: true, body: payload() }))
    render(<CentralProviders canWrite />)
    expect(await screen.findByText('RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET, RAZORPAY_WEBHOOK_SECRET')).toBeTruthy()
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
    stub(() => ({ ok: true, body: payload({ delhivery: { configured: true, hint: '…1234', usage: { storesOnPlatform: 7, storesOwn: 1 } } }) }))
    render(<CentralProviders canWrite />)
    expect(await screen.findByText('Route payouts')).toBeTruthy()
    expect(screen.getByText('4 stores')).toBeTruthy()
    expect(screen.getByText('Stores on the platform account, billed to their wallets')).toBeTruthy()
    expect(screen.getByText('7')).toBeTruthy()
  })

  it('names the secret to add and what breaks when an account is not set, with no inputs', async () => {
    stub(() => ({ ok: true, body: payload() }))
    const { container } = render(<CentralProviders canWrite />)
    expect(await screen.findByText('The Delhivery account is not set')).toBeTruthy()
    expect(screen.getByText(/Without it Jeffi Stores cannot ship/)).toBeTruthy()
    expect(screen.getByText('DELHIVERY_API_KEY')).toBeTruthy()
    expect(container.querySelectorAll('input')).toHaveLength(0)
    expect(screen.getAllByRole('button', { name: /Test connection/ })).toHaveLength(1)
  })

  it('shows the load error instead of the cards', async () => {
    stub(() => ({ ok: false, body: { error: 'Forbidden' } }))
    render(<CentralProviders canWrite />)
    expect(await screen.findByText('Forbidden')).toBeTruthy()
  })

  it('hides the test for a read-only member', async () => {
    stub(() => ({ ok: true, body: payload() }))
    render(<CentralProviders canWrite={false} />)
    await screen.findByText('Key secret set')
    expect(screen.queryByRole('button', { name: /Test connection/ })).toBeNull()
  })

  it('tests the connection and shows the result inline', async () => {
    stub((_u, init) => (init?.method === 'POST' ? { ok: true, body: { ok: false, message: 'Razorpay said no' } } : { ok: true, body: payload() }))
    render(<CentralProviders canWrite />)
    await screen.findByText('Key secret set')
    fireEvent.click(screen.getByRole('button', { name: /Test connection/ }))
    expect(await screen.findByText(/Razorpay said no/)).toBeTruthy()
    expect(JSON.parse(calls.find(c => c.init?.method === 'POST')!.init!.body as string)).toEqual({ provider: 'razorpay' })
  })
})
