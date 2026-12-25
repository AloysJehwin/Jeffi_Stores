import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react'

const store = vi.hoisted(() => ({ region: undefined as any, canWrite: true }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }))
vi.mock('next-intl', () => ({
  useTranslations: () => Object.assign((key: string) => key, { rich: (key: string) => key }),
}))
vi.mock('@/contexts/AdminScopesContext', () => ({ useCanWrite: () => store.canWrite, useHasScope: () => true }))
vi.mock('@/contexts/ConfirmContext', () => ({ useConfirm: () => async () => true }))
vi.mock('@/contexts/StoreConfigContext', () => ({ useStoreConfig: () => ({ region: store.region }) }))

import Ship24Card from '@/components/admin/integrations/Ship24Card'
import AdminIntegrationsPopup from '@/components/admin/AdminIntegrationsPopup'

const GERMANY = { country: 'DE', currency: 'EUR', timeZone: 'Europe/Berlin', taxRegime: 'none', fyStartMonth: 1, isIndia: false }
const info = { connected: false, webhookSecretSet: false, updatedAt: null, webhookUrl: 'https://hooks.test/api/webhooks/ship24/berlin', editable: true }
const fetchMock = vi.fn()

beforeEach(() => {
  fetchMock.mockReset()
  fetchMock.mockImplementation(async (_url: string, init?: RequestInit) => ({ ok: true, json: async () => (init?.method ? { ok: true } : info) }))
  vi.stubGlobal('fetch', fetchMock)
  store.region = undefined
  store.canWrite = true
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('Ship24Card', () => {
  it('shows the webhook address and connects with the key and secret', async () => {
    render(<Ship24Card />)
    expect(await screen.findByText(info.webhookUrl)).toBeTruthy()
    fireEvent.change(screen.getByLabelText(/ship24.card.apiKey/), { target: { value: 'apikey-123' } })
    fireEvent.change(screen.getByLabelText(/ship24.card.webhookSecret/), { target: { value: 'sec' } })
    fireEvent.click(screen.getByText('ship24.card.connect'))
    await waitFor(() => expect(fetchMock.mock.calls.some(c => c[1]?.method === 'POST')).toBe(true))
    const post = fetchMock.mock.calls.find(c => c[1]?.method === 'POST')!
    expect(JSON.parse(post[1].body)).toEqual({ action: 'save', api_key: 'apikey-123', webhook_secret: 'sec' })
    expect(await screen.findByText('ship24.card.saved')).toBeTruthy()
  })

  it('offers no form to someone who is not the owner', async () => {
    store.canWrite = false
    render(<Ship24Card />)
    expect(await screen.findByText('ship24.card.ownerOnly')).toBeTruthy()
    expect(screen.queryByLabelText(/ship24.card.apiKey/)).toBeNull()
  })
})

describe('AdminIntegrationsPopup with Ship24', () => {
  const open = () => {
    render(<AdminIntegrationsPopup scope="merchant" integrations={[]} socialAccounts={[]} oauth={{}} />)
    fireEvent.click(screen.getByText('integrations.popup.configure'))
  }

  it('shows the Ship24 card only in a store abroad', async () => {
    store.region = GERMANY
    open()
    expect(await screen.findByTestId('ship24-card')).toBeTruthy()
    cleanup()
    store.region = { ...GERMANY, country: 'IN', isIndia: true }
    open()
    expect(screen.queryByTestId('ship24-card')).toBeNull()
  })
})
