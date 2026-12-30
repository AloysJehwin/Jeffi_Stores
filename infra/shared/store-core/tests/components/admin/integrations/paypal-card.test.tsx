import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react'

vi.mock('@/contexts/AdminScopesContext', async importOriginal => ({ ...(await importOriginal<any>()), useCanWrite: () => true, useHasScope: () => true }))
const confirm = vi.hoisted(() => vi.fn(async (_o: unknown) => false))
vi.mock('@/contexts/ConfirmContext', () => ({ useConfirm: () => confirm }))

import PaypalCard from '@/components/admin/integrations/PaypalCard'

const status = {
  mode: 'sandbox',
  connected: false,
  clientIdHint: null,
  keysUsable: false,
  webhookSet: false,
  webhookUrl: 'https://berlin.example.com/api/webhooks/paypal/berlin',
  events: ['CHECKOUT.ORDER.APPROVED'],
  currency: 'EUR',
  currencySupported: true,
}

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('PaypalCard', () => {
  it('shows nothing when the route answers 404', async () => {
    const fetchMock = vi.fn(async () => ({ ok: false, status: 404, json: async () => ({}) }))
    vi.stubGlobal('fetch', fetchMock)
    const { container } = render(<PaypalCard />)
    await waitFor(() => expect(fetchMock).toHaveBeenCalled())
    expect(container.innerHTML).toBe('')
  })

  it('shows the webhook address and saves the client ID and secret', async () => {
    const fetchMock = vi.fn(async (_u: string, init?: RequestInit) =>
      init?.method === 'PUT' ? { ok: true, status: 200, json: async () => ({ ok: true }) } : { ok: true, status: 200, json: async () => status }
    )
    vi.stubGlobal('fetch', fetchMock)
    render(<PaypalCard />)
    expect(await screen.findByText(status.webhookUrl)).toBeTruthy()
    fireEvent.change(screen.getByLabelText(/client id/i), { target: { value: 'AbCdEf-client' } })
    fireEvent.change(screen.getByLabelText(/^secret/i), { target: { value: 'the-secret' } })
    fireEvent.click(screen.getByRole('button', { name: /save/i }))
    await waitFor(() => expect(fetchMock.mock.calls.some(c => (c[1] as RequestInit | undefined)?.method === 'PUT')).toBe(true))
    const put = fetchMock.mock.calls.find(c => (c[1] as RequestInit | undefined)?.method === 'PUT')!
    expect(JSON.parse(String((put[1] as RequestInit).body))).toEqual({ client_id: 'AbCdEf-client', secret: 'the-secret' })
  })

  it('says why PayPal is not offered in a currency it does not take', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ ...status, currency: 'AED', currencySupported: false }) })))
    render(<PaypalCard />)
    expect(await screen.findByRole('alert')).toBeTruthy()
  })

  it('disconnects only on a yes in our own box', async () => {
    const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => ({ ok: true, status: 200, json: async () => ({ ...status, connected: true }) }))
    vi.stubGlobal('fetch', fetchMock)
    const sent = () => fetchMock.mock.calls.filter(c => c[1]?.method === 'DELETE').length
    render(<PaypalCard />)
    fireEvent.click(await screen.findByRole('button', { name: 'Disconnect' }))
    await waitFor(() => expect(confirm).toHaveBeenCalledWith(expect.objectContaining({ title: 'Disconnect', variant: 'danger' })))
    expect(sent()).toBe(0)
    confirm.mockResolvedValueOnce(true)
    fireEvent.click(screen.getByRole('button', { name: 'Disconnect' }))
    await waitFor(() => expect(sent()).toBe(1))
  })
})
