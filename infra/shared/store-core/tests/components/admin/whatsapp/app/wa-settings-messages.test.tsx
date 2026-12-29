import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react'
import { CONNECTED, Wa, json } from './fixtures'

const scope = vi.hoisted(() => ({ canWrite: true }))
vi.mock('@/contexts/AdminScopesContext', () => ({ useCanWrite: () => scope.canWrite , RequireAi: ({ children }: any) => <>{children}</> }))
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn(), result: vi.fn() }))
vi.mock('@/components/admin/kit/toast', () => ({ useActionToast: () => toast }))

import AutoMessagesSettings, { autoMessagesError } from '@/components/admin/whatsapp/app/AutoMessagesSettings'
import QuickRepliesManager from '@/components/admin/whatsapp/app/QuickRepliesManager'
import SettingsDrawer from '@/components/admin/whatsapp/app/SettingsDrawer'
import { DEFAULT_INBOX_SETTINGS } from '@/lib/support/inbox-types'

const fetchMock = vi.fn()
const puts = () => fetchMock.mock.calls.filter(c => c[1]?.method === 'PUT')
beforeEach(() => {
  scope.canWrite = true
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  fetchMock.mockReset()
  vi.clearAllMocks()
})

describe('autoMessagesError', () => {
  const g = { enabled: false, text: '', idleDays: 14 }
  const a = { enabled: false, text: '', cooldownHours: 12 }
  it('requires text when enabled and checks the ranges', () => {
    expect(autoMessagesError(g, a)).toBeNull()
    expect(autoMessagesError({ ...g, enabled: true }, a)).toMatch(/greeting/)
    expect(autoMessagesError({ ...g, idleDays: 0 }, a)).toMatch(/1 to 365/)
    expect(autoMessagesError({ ...g, idleDays: 366 }, a)).toMatch(/1 to 365/)
    expect(autoMessagesError(g, { ...a, enabled: true, text: ' ' })).toMatch(/away/)
    expect(autoMessagesError(g, { ...a, cooldownHours: 169 })).toMatch(/1 to 168/)
    expect(autoMessagesError({ ...g, text: 'x'.repeat(1001) }, a)).toMatch(/1000/)
  })
})

describe('AutoMessagesSettings', () => {
  it('blocks saving an enabled greeting with no text, then PUTs the full settings with greeting and away', async () => {
    fetchMock.mockImplementation(() => json({ settings: DEFAULT_INBOX_SETTINGS }))
    const onSaved = vi.fn(async () => {})
    render(<AutoMessagesSettings settings={DEFAULT_INBOX_SETTINGS} owner onSaved={onSaved} />)
    const save = screen.getByText('Save messages') as HTMLButtonElement
    fireEvent.click(screen.getAllByRole('checkbox')[0])
    expect(save.disabled).toBe(true)
    expect(screen.getByRole('alert').textContent).toMatch(/greeting/)
    fireEvent.change(screen.getByLabelText('Greeting message text'), { target: { value: '  Welcome!  ' } })
    fireEvent.change(screen.getByLabelText(/Send again after this many days/), { target: { value: '30' } })
    fireEvent.click(screen.getAllByRole('checkbox')[1])
    fireEvent.change(screen.getByLabelText('Away message text'), { target: { value: 'Back at 10' } })
    fireEvent.change(screen.getByLabelText(/At most once every/), { target: { value: '6' } })
    expect(save.disabled).toBe(false)
    fireEvent.click(save)
    await waitFor(() => expect(onSaved).toHaveBeenCalled())
    expect(puts()[0][0]).toBe('/api/admin/whatsapp/settings')
    expect(JSON.parse(puts()[0][1].body)).toEqual({ ...DEFAULT_INBOX_SETTINGS, greeting: { enabled: true, text: 'Welcome!', idleDays: 30 }, away: { enabled: true, text: 'Back at 10', cooldownHours: 6 } })
  })

  it('rejects out-of-range days and hours and is read-only for non-owners', () => {
    const { rerender } = render(<AutoMessagesSettings settings={DEFAULT_INBOX_SETTINGS} owner onSaved={vi.fn()} />)
    fireEvent.change(screen.getByLabelText(/At most once every/), { target: { value: '0' } })
    expect((screen.getByText('Save messages') as HTMLButtonElement).disabled).toBe(true)
    rerender(<AutoMessagesSettings settings={DEFAULT_INBOX_SETTINGS} owner={false} onSaved={vi.fn()} />)
    expect((screen.getByLabelText('Greeting message text') as HTMLTextAreaElement).disabled).toBe(true)
    expect(screen.getByText(/Only the store owner/)).toBeTruthy()
  })

  it('sits in the settings drawer next to the quick replies manager', async () => {
    fetchMock.mockImplementation(() => json({ replies: [], connection: CONNECTED }))
    render(<Wa><SettingsDrawer onClose={vi.fn()} /></Wa>)
    expect(screen.getByText('Greeting and away messages')).toBeTruthy()
    expect(await screen.findByText('No quick replies yet.')).toBeTruthy()
  })
})

describe('QuickRepliesManager', () => {
  const R = [{ id: 'q1', shortcut: 'thanks', body: 'Thank you!', createdBy: null, updatedAt: '' }]

  it('lists, adds with a cleaned shortcut, and shows the server 409 message', async () => {
    let conflict = true
    fetchMock.mockImplementation((_u: string, init?: RequestInit) => (init?.method === 'POST' ? (conflict ? json({ error: 'That shortcut is already used' }, 409) : json({ reply: R[0] })) : json({ replies: R })))
    render(<QuickRepliesManager />)
    expect(await screen.findByText('/thanks')).toBeTruthy()
    fireEvent.change(screen.getByLabelText('Shortcut'), { target: { value: '/Hello World!' } })
    expect((screen.getByLabelText('Shortcut') as HTMLInputElement).value).toBe('helloworld')
    fireEvent.change(screen.getByLabelText('Reply text'), { target: { value: ' Hi {name} ' } })
    fireEvent.click(screen.getByText('Add quick reply'))
    expect((await screen.findByRole('alert')).textContent).toBe('That shortcut is already used')
    conflict = false
    fireEvent.click(screen.getByText('Add quick reply'))
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Quick reply added'))
    const post = fetchMock.mock.calls.filter(c => c[1]?.method === 'POST').pop()!
    expect(post[0]).toBe('/api/admin/whatsapp/quick-replies')
    expect(JSON.parse(post[1].body)).toEqual({ shortcut: 'helloworld', body: 'Hi {name}' })
  })

  it('edits inline with PATCH', async () => {
    fetchMock.mockImplementation((_u: string, init?: RequestInit) => json(init?.method === 'PATCH' ? { reply: R[0] } : { replies: R }))
    render(<QuickRepliesManager />)
    fireEvent.click(await screen.findByLabelText('Edit /thanks'))
    fireEvent.change(screen.getAllByLabelText('Reply text')[0], { target: { value: 'Thanks a lot' } })
    fireEvent.click(screen.getByText('Save'))
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Quick reply saved'))
    const patch = fetchMock.mock.calls.find(c => c[1]?.method === 'PATCH')!
    expect(patch[0]).toBe('/api/admin/whatsapp/quick-replies/q1')
    expect(JSON.parse(patch[1].body)).toEqual({ shortcut: 'thanks', body: 'Thanks a lot' })
  })

  it('confirms a delete inline, then DELETEs', async () => {
    fetchMock.mockImplementation((_u: string, init?: RequestInit) => json(init?.method === 'DELETE' ? { ok: true } : { replies: R }))
    render(<QuickRepliesManager />)
    fireEvent.click(await screen.findByLabelText('Delete /thanks'))
    fireEvent.click(screen.getByText('Keep it'))
    expect(fetchMock.mock.calls.some(c => c[1]?.method === 'DELETE')).toBe(false)
    fireEvent.click(screen.getByLabelText('Delete /thanks'))
    fireEvent.click(screen.getByText('Yes, delete'))
    await waitFor(() => expect(fetchMock.mock.calls.find(c => c[1]?.method === 'DELETE')![0]).toBe('/api/admin/whatsapp/quick-replies/q1'))
  })

  it('is read-only without write access', async () => {
    scope.canWrite = false
    fetchMock.mockImplementation(() => json({ replies: R }))
    render(<QuickRepliesManager />)
    expect(await screen.findByText('/thanks')).toBeTruthy()
    expect(screen.queryByLabelText('Edit /thanks')).toBeNull()
    expect(screen.queryByText('Add quick reply')).toBeNull()
  })
})
