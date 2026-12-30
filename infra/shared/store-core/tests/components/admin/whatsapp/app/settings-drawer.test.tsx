import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react'
import { CONNECTED, Wa, json } from './fixtures'

let canWrite = true
vi.mock('@/contexts/AdminScopesContext', () => ({ useCanWrite: () => canWrite , RequireAi: ({ children }: any) => <>{children}</> }))
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn(), result: vi.fn() }))
vi.mock('@/components/admin/kit/toast', () => ({ useActionToast: () => toast }))

import SettingsDrawer from '@/components/admin/whatsapp/app/SettingsDrawer'
import BusinessHeader from '@/components/admin/whatsapp/app/BusinessHeader'
import { DEFAULT_INBOX_SETTINGS } from '@/lib/support/inbox-types'

const fetchMock = vi.fn()
beforeEach(() => {
  canWrite = true
  fetchMock.mockImplementation((_u: string, init?: RequestInit) => json(init?.method === 'PUT' ? { settings: DEFAULT_INBOX_SETTINGS } : { connection: CONNECTED }))
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  fetchMock.mockReset()
  vi.clearAllMocks()
})

describe('SettingsDrawer', () => {
  it('shows the link details and template counts', () => {
    render(<Wa><SettingsDrawer onClose={vi.fn()} /></Wa>)
    expect(screen.getByText('+919876543210')).toBeTruthy()
    expect(screen.getByText('Jeffi Shop')).toBeTruthy()
    expect(screen.getByText('5 approved')).toBeTruthy()
    expect(screen.getByText(/never answers a customer on its own unless a timer is set/)).toBeTruthy()
  })

  it('confirms Disconnect inline for the owner, then DELETEs and refreshes', async () => {
    const refresh = vi.fn(async () => {})
    render(<Wa value={{ refresh }}><SettingsDrawer onClose={vi.fn()} /></Wa>)
    fireEvent.click(screen.getByText('Disconnect'))
    expect(screen.getByText(/Disconnect \+919876543210\?/)).toBeTruthy()
    fireEvent.click(screen.getByText('Yes, disconnect'))
    await waitFor(() => expect(refresh).toHaveBeenCalled())
    const call = fetchMock.mock.calls.find(c => c[1]?.method === 'DELETE')!
    expect(call[0]).toBe('/api/admin/whatsapp/connect')
  })

  it('can back out of the disconnect confirmation', () => {
    render(<Wa><SettingsDrawer onClose={vi.fn()} /></Wa>)
    fireEvent.click(screen.getByText('Disconnect'))
    fireEvent.click(screen.getByText('Keep it'))
    expect(screen.queryByText('Yes, disconnect')).toBeNull()
    // Only the profile and catalog blocks' reads; nothing was disconnected.
    expect(fetchMock.mock.calls.filter(c => c[1]?.method !== 'GET')).toEqual([])
  })

  it('hides Disconnect and Resubmit and disables the AI form for non-owners', () => {
    render(<Wa value={{ me: { adminId: 'a-2', canWrite: true, isOwner: false } }}><SettingsDrawer onClose={vi.fn()} /></Wa>)
    expect(screen.queryByText('Disconnect')).toBeNull()
    expect(screen.queryByText('Resubmit templates')).toBeNull()
    expect((screen.getByText('Save AI settings') as HTMLButtonElement).disabled).toBe(true)
    expect((screen.getByLabelText(/AI suggestions/) as HTMLInputElement).disabled).toBe(true)
  })

  it('PUTs the AI settings with the store default timer', async () => {
    render(<Wa><SettingsDrawer onClose={vi.fn()} /></Wa>)
    fireEvent.click(screen.getByLabelText(/Let the AI answer when nobody replies/))
    fireEvent.change(screen.getByLabelText(/Wait this many minutes first/), { target: { value: '30' } })
    fireEvent.click(screen.getByText('Save AI settings'))
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('AI settings saved.'))
    const call = fetchMock.mock.calls.find(c => c[1]?.method === 'PUT')!
    expect(call[0]).toBe('/api/admin/whatsapp/settings')
    expect(JSON.parse(call[1].body)).toMatchObject({ aiEnabled: true, autoReply: true, autoReplyAfterMinutes: 30, threshold: 0.85, followUpHours: 48 })
  })

  it('resubmits templates (owner)', async () => {
    render(<Wa><SettingsDrawer onClose={vi.fn()} /></Wa>)
    fireEvent.click(screen.getByText('Resubmit templates'))
    await waitFor(() => expect(fetchMock.mock.calls.find(c => c[0] === '/api/admin/whatsapp/templates')![1].method).toBe('POST'))
  })
})

describe('BusinessHeader', () => {
  it('shows the verified name, number and opens settings', () => {
    const open = vi.fn()
    render(<Wa><BusinessHeader onOpenSettings={open} settingsOpen={false} /></Wa>)
    expect(screen.getByText('Jeffi Shop')).toBeTruthy()
    expect(screen.getByText('+919876543210')).toBeTruthy()
    fireEvent.click(screen.getByLabelText('WhatsApp settings'))
    expect(open).toHaveBeenCalled()
  })
})
