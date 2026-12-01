import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react'

vi.mock('@/contexts/AdminScopesContext', () => ({ useCanWrite: () => true }))
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn(), result: vi.fn() }))
vi.mock('@/components/admin/kit/toast', () => ({ useActionToast: () => toast }))

import WhatsAppSettingsPanel from '@/components/admin/whatsapp/WhatsAppSettingsPanel'
import { DEFAULT_INBOX_SETTINGS, type WhatsAppConnection } from '@/lib/support/inbox-types'

const base: WhatsAppConnection = { configured: true, missing: [], appId: 'app', configId: 'cfg', graphVersion: 'v21.0', connected: null, otherProvider: null, canManage: true }
const connected: WhatsAppConnection = {
  ...base,
  connected: { number: '+919876543210', verifiedName: 'Jeffi Shop', phoneNumberId: 'pn', wabaId: 'wa', mode: 'cloud', quality: 'GREEN', status: 'CONNECTED', connectedAt: '2026-01-01T00:00:00Z', templates: { approved: 5, pending: 1, rejected: 0 }, sync: { contacts: null, history: null } },
}

const fetchMock = vi.fn()
const json = (body: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(body), { status }))
const serve = (connection: WhatsAppConnection) => fetchMock.mockImplementation((_u: string, init?: RequestInit) => (init?.method === 'DELETE' ? json({ connection: { ...base } }) : json({ connection, settings: DEFAULT_INBOX_SETTINGS })))

beforeEach(() => vi.stubGlobal('fetch', fetchMock))
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  fetchMock.mockReset()
  vi.clearAllMocks()
})

describe('WhatsAppSettingsPanel', () => {
  it('shows the not set up state with the missing keys', async () => {
    serve({ ...base, configured: false, missing: ['META_APP_ID'] })
    render(<WhatsAppSettingsPanel />)
    expect(await screen.findByText(/isn't set up on this platform yet/)).toBeTruthy()
    expect(screen.getByText('META_APP_ID')).toBeTruthy()
    expect(screen.queryByText('Connect WhatsApp')).toBeNull()
  })

  it('offers Connect when configured but not connected', async () => {
    serve(base)
    render(<WhatsAppSettingsPanel />)
    expect(await screen.findByText('Connect WhatsApp')).toBeTruthy()
  })

  it('shows the connected number and confirms Disconnect inline', async () => {
    serve(connected)
    render(<WhatsAppSettingsPanel />)
    expect(await screen.findByText('+919876543210')).toBeTruthy()
    expect(screen.getByText('Jeffi Shop')).toBeTruthy()
    expect(screen.getByText('5 approved')).toBeTruthy()
    fireEvent.click(screen.getByText('Disconnect'))
    expect(screen.getByText(/Disconnect \+919876543210\?/)).toBeTruthy()
    fireEvent.click(screen.getByText('Yes, disconnect'))
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('WhatsApp number disconnected.'))
    expect(fetchMock.mock.calls.find(c => c[1]?.method === 'DELETE')![0]).toBe('/api/admin/settings/whatsapp/connect')
    expect(await screen.findByText('Connect WhatsApp')).toBeTruthy()
  })

  it('can back out of the disconnect confirmation', async () => {
    serve(connected)
    render(<WhatsAppSettingsPanel />)
    fireEvent.click(await screen.findByText('Disconnect'))
    fireEvent.click(screen.getByText('Keep it'))
    expect(screen.queryByText('Yes, disconnect')).toBeNull()
  })

  it('shows a load error', async () => {
    fetchMock.mockImplementation(() => json({ error: 'No access' }, 403))
    render(<WhatsAppSettingsPanel />)
    expect(await screen.findByText('No access')).toBeTruthy()
  })
})
