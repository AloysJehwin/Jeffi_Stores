import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react'

const scope = vi.hoisted(() => ({ canWrite: true }))
vi.mock('@/contexts/AdminScopesContext', () => ({ useCanWrite: () => scope.canWrite, useHasScope: () => false }))
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn(), result: vi.fn() }))
vi.mock('@/components/admin/kit/toast', () => ({ useActionToast: () => toast }))

import SlashMenu from '@/components/admin/whatsapp/app/thread/composer/SlashMenu'
import BlockedBar from '@/components/admin/whatsapp/app/thread/composer/BlockedBar'
import QuickRepliesPanel from '@/components/admin/whatsapp/app/thread/composer/QuickRepliesPanel'
import { LocationForm } from '@/components/admin/whatsapp/app/thread/composer/ShareForms'
import ThreadSearch from '@/components/admin/whatsapp/app/thread/ThreadSearch'
import Highlight from '@/components/admin/whatsapp/app/Highlight'
import { json } from './fixtures'

const anchor = { current: typeof document === 'undefined' ? null : document.body }

const REPLIES = [
  { id: 'q1', shortcut: 'thanks', body: 'Thank you {name}!', createdBy: null, updatedAt: '' },
  { id: 'q2', shortcut: 'hours', body: 'We open at 10.', createdBy: null, updatedAt: '' },
]
const fetchMock = vi.fn()
const sent = (frag: string) => fetchMock.mock.calls.find(([u, i]) => String(u).includes(frag) && i?.method === 'POST')

beforeEach(() => {
  scope.canWrite = true
  fetchMock.mockImplementation((url: string) => {
    if (url.includes('/block')) return json({ chat: { id: 's1', blocked: false } })
    if (url.includes('/share')) return json({ message: { id: 'm9' } })
    if (url.includes('/search')) return json({ hits: [{ messageId: 'm3', sessionId: 's1', sender: 'customer', snippet: 'the red bolts', at: '2026-12-01T09:00:00Z' }] })
    return json({ ok: true })
  })
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  fetchMock.mockReset()
  vi.clearAllMocks()
})

describe('SlashMenu', () => {
  it('lists the shortcuts and picks one', () => {
    const onPick = vi.fn()
    render(<SlashMenu anchor={anchor} items={REPLIES} active={1} onPick={onPick} onHover={vi.fn()} />)
    expect(screen.getAllByRole('option')[1].getAttribute('aria-selected')).toBe('true')
    fireEvent.click(screen.getByText('/thanks'))
    expect(onPick).toHaveBeenCalledWith(REPLIES[0])
  })
})

describe('BlockedBar', () => {
  it('unblocks and hands the chat up', async () => {
    const onUnblocked = vi.fn()
    render(<BlockedBar chatId="s1" onUnblocked={onUnblocked} />)
    fireEvent.click(screen.getByRole('button', { name: 'Unblock' }))
    await waitFor(() => expect(onUnblocked).toHaveBeenCalledWith({ id: 's1', blocked: false }))
    expect(JSON.parse(sent('/chats/s1/block')![1].body)).toEqual({ blocked: false })
  })

  it('a read-only member sees no Unblock', () => {
    scope.canWrite = false
    render(<BlockedBar chatId="s1" onUnblocked={vi.fn()} />)
    expect(screen.getByText('You blocked this contact.')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Unblock' })).toBeNull()
  })
})

describe('QuickRepliesPanel', () => {
  it('fills the picked reply with the customer name', () => {
    const onPick = vi.fn()
    render(<QuickRepliesPanel anchor={anchor} onDismiss={vi.fn()} name="Asha" replies={REPLIES} loaded onPick={onPick} onImport={async () => 0} />)
    fireEvent.click(screen.getByText('/thanks'))
    expect(onPick).toHaveBeenCalledWith('Thank you Asha!')
  })

  it('says when the team has none', () => {
    render(<QuickRepliesPanel anchor={anchor} onDismiss={vi.fn()} name="Asha" replies={[]} loaded onPick={vi.fn()} onImport={async () => 0} />)
    expect(screen.getByText('No quick replies yet.')).toBeTruthy()
  })
})

describe('LocationForm', () => {
  it('sends the parsed point with its name', async () => {
    const onSent = vi.fn()
    render(<LocationForm chatId="s1" windowOpen onSent={onSent} onClose={vi.fn()} />)
    fireEvent.change(screen.getByLabelText('Google Maps link or coordinates'), { target: { value: '12.9716, 77.5946' } })
    fireEvent.change(screen.getByLabelText('Place name'), { target: { value: 'Shop' } })
    fireEvent.click(screen.getByRole('button', { name: /Send location/ }))
    await waitFor(() => expect(onSent).toHaveBeenCalledWith({ id: 'm9' }))
    expect(JSON.parse(sent('/chats/s1/share')![1].body)).toEqual({ type: 'location', lat: 12.9716, lng: 77.5946, name: 'Shop' })
  })

  it('stays disabled while the window is closed', () => {
    render(<LocationForm chatId="s1" windowOpen={false} onSent={vi.fn()} onClose={vi.fn()} />)
    fireEvent.change(screen.getByLabelText('Google Maps link or coordinates'), { target: { value: '12.9716, 77.5946' } })
    expect((screen.getByRole('button', { name: /Send location/ }) as HTMLButtonElement).disabled).toBe(true)
  })
})

describe('ThreadSearch', () => {
  it('searches after 2 characters and hands the hit up', async () => {
    const onPick = vi.fn()
    render(<ThreadSearch chatId="s1" onPick={onPick} onClose={vi.fn()} />)
    fireEvent.change(screen.getByLabelText('Search in this chat'), { target: { value: 'red' } })
    const hit = await screen.findByText('red', {}, { timeout: 2000 })
    expect(String(fetchMock.mock.calls[0][0])).toContain('/chats/s1/search?q=red')
    fireEvent.click(hit.closest('button')!)
    expect(onPick).toHaveBeenCalledWith('m3')
  })
})

describe('Highlight', () => {
  it('marks the first match, any case', () => {
    const { container } = render(<Highlight text="Red bolts and red nuts" q="RED" />)
    expect(container.querySelectorAll('mark')).toHaveLength(1)
    expect(container.querySelector('mark')!.textContent).toBe('Red')
    expect(container.textContent).toBe('Red bolts and red nuts')
  })
})
