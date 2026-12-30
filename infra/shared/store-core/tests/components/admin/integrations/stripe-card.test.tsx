import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react'

vi.mock('@/contexts/AdminScopesContext', () => ({ useCanWrite: () => true, useHasScope: () => true }))
const confirm = vi.hoisted(() => vi.fn(async (_o: unknown) => false))
vi.mock('@/contexts/ConfirmContext', () => ({ useConfirm: () => confirm }))

import StripeCard from '@/components/admin/integrations/StripeCard'

const status = {
  mode: 'test',
  connected: false,
  keyHint: null,
  keyUsable: false,
  webhookSecretSet: false,
  webhookUrl: 'https://berlin.example.com/api/webhooks/stripe/berlin',
  events: ['checkout.session.completed', 'refund.created'],
  permissions: [{ resource: 'Checkout Sessions', access: 'Write' }],
}

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('StripeCard', () => {
  it('shows nothing when the route answers 404', async () => {
    const fetchMock = vi.fn(async () => ({ ok: false, status: 404, json: async () => ({}) }))
    vi.stubGlobal('fetch', fetchMock)
    const { container } = render(<StripeCard />)
    await waitFor(() => expect(fetchMock).toHaveBeenCalled())
    expect(container.innerHTML).toBe('')
  })

  it('lists the permissions, the webhook address and events, and saves the key', async () => {
    const fetchMock = vi.fn(async (_u: string, init?: RequestInit) =>
      init?.method === 'PUT' ? { ok: true, status: 200, json: async () => ({ ok: true }) } : { ok: true, status: 200, json: async () => status }
    )
    vi.stubGlobal('fetch', fetchMock)
    render(<StripeCard />)
    expect(await screen.findByText(status.webhookUrl)).toBeTruthy()
    expect(screen.getByText('checkout.session.completed')).toBeTruthy()
    expect(screen.getByText('Checkout Sessions')).toBeTruthy()
    fireEvent.change(screen.getByLabelText(/restricted key/i), { target: { value: 'rk_test_abc' } })
    fireEvent.click(screen.getByRole('button', { name: /save/i }))
    await waitFor(() => expect(fetchMock.mock.calls.some(c => (c[1] as RequestInit | undefined)?.method === 'PUT')).toBe(true))
  })

  it('disconnects only on a yes in our own box', async () => {
    const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => ({ ok: true, status: 200, json: async () => ({ ...status, connected: true }) }))
    vi.stubGlobal('fetch', fetchMock)
    const sent = () => fetchMock.mock.calls.filter(c => c[1]?.method === 'DELETE').length
    render(<StripeCard />)
    fireEvent.click(await screen.findByRole('button', { name: 'Disconnect' }))
    await waitFor(() => expect(confirm).toHaveBeenCalledWith(expect.objectContaining({ title: 'Disconnect', variant: 'danger' })))
    expect(sent()).toBe(0)
    confirm.mockResolvedValueOnce(true)
    fireEvent.click(screen.getByRole('button', { name: 'Disconnect' }))
    await waitFor(() => expect(sent()).toBe(1))
  })
})
