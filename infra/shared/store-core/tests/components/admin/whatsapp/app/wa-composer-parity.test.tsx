import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, cleanup, fireEvent, waitFor, act } from '@testing-library/react'

const scope = vi.hoisted(() => ({ canWrite: true }))
vi.mock('@/contexts/AdminScopesContext', () => ({ useCanWrite: () => scope.canWrite, useHasScope: () => false }))
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn(), result: vi.fn() }))
vi.mock('@/components/admin/kit/toast', () => ({ useActionToast: () => toast }))

import WaComposer from '@/components/admin/whatsapp/app/thread/WaComposer'
import { loadLocalReplies, matchReplies, shortcutFor, slashQuery, LOCAL_KEY } from '@/components/admin/whatsapp/app/thread/composer/quick-replies'
import { parseLocation, cleanPhone } from '@/components/admin/whatsapp/app/thread/composer/share-parse'
import { TYPING_EVERY_MS } from '@/components/admin/whatsapp/app/thread/composer/useTypingPing'
import type { SupportSession } from '@/lib/support/types'
import { json } from './fixtures'

const chat = { id: 's1', status: 'open', channel: 'whatsapp', customer: { id: null, name: 'Asha Verma', email: null, phone: '+91' } } as unknown as SupportSession
const REPLIES = [
  { id: 'q1', shortcut: 'thanks', body: 'Thank you {name}!', createdBy: null, updatedAt: '' },
  { id: 'q2', shortcut: 'hours', body: 'We open at 10.', createdBy: null, updatedAt: '' },
  { id: 'q3', shortcut: 'thread', body: 'Second thread.', createdBy: null, updatedAt: '' },
]
const fetchMock = vi.fn()
const base = { chat, windowOpen: true, replyTo: null, onCancelReply: vi.fn(), onSend: vi.fn() }
const calls = (frag: string, method = 'POST') => fetchMock.mock.calls.filter(([u, i]) => String(u).includes(frag) && (i?.method ?? 'GET') === method)
const box = () => screen.getByLabelText('Message') as HTMLTextAreaElement
const type = (v: string) => fireEvent.change(box(), { target: { value: v } })

let replies = REPLIES
beforeEach(() => {
  scope.canWrite = true
  replies = REPLIES
  localStorage.clear()
  fetchMock.mockImplementation((url: string, init?: RequestInit) => {
    // The client always sends an explicit method, GET included.
    if (url.endsWith('/quick-replies') && (init?.method ?? 'GET') === 'GET') return json({ replies })
    if (url.endsWith('/quick-replies')) return json({ reply: {} })
    if (url.endsWith('/share')) return json({ message: { id: 'm9' } })
    if (url.endsWith('/block')) return json({ chat: { ...chat, blocked: false } })
    return json({ ok: true })
  })
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  fetchMock.mockReset()
  vi.clearAllMocks()
})

describe('quick-reply helpers', () => {
  it('finds /shortcut at the start or after a space only', () => {
    expect(slashQuery('/th', 3)).toEqual({ start: 0, query: 'th' })
    expect(slashQuery('hi /Th', 6)).toEqual({ start: 3, query: 'th' })
    expect(slashQuery('http://x', 8)).toBeNull()
    expect(slashQuery('a/b', 3)).toBeNull()
  })
  it('ranks prefix matches before contains and makes unique shortcuts', () => {
    expect(matchReplies(REPLIES as any, 'th').map(r => r.shortcut)).toEqual(['thanks', 'thread'])
    expect(matchReplies(REPLIES as any, 'our').map(r => r.shortcut)).toEqual(['hours'])
    const taken = new Set<string>()
    expect(shortcutFor('Hello {name}! Thanks', taken)).toBe('hello-thanks')
    expect(shortcutFor('Hello {name}! Thanks', taken)).toBe('hello-thanks-2')
  })
})

describe('"/" dropdown', () => {
  it('filters by the shortcut, moves with arrows and inserts on Enter', async () => {
    render(<WaComposer {...base} />)
    type('/')
    expect(await screen.findByRole('listbox', { name: 'Quick replies' })).toBeTruthy()
    expect(screen.getAllByRole('option')).toHaveLength(3)
    type('/th')
    expect(screen.getAllByRole('option').map(o => o.textContent)).toEqual([expect.stringContaining('/thanks'), expect.stringContaining('/thread')])
    fireEvent.keyDown(box(), { key: 'ArrowDown' })
    expect(screen.getAllByRole('option')[1].getAttribute('aria-selected')).toBe('true')
    fireEvent.keyDown(box(), { key: 'Enter' })
    expect(box().value).toBe('Second thread.')
    expect(screen.queryByRole('listbox')).toBeNull()
    expect(base.onSend).not.toHaveBeenCalled()
  })

  it('Tab inserts after existing text, with the customer name', async () => {
    render(<WaComposer {...base} />)
    type('Hi /thanks')
    await screen.findByRole('listbox')
    fireEvent.keyDown(box(), { key: 'Tab' })
    expect(box().value).toBe('Hi Thank you Asha!')
  })

  it('Escape closes it and a click inserts', async () => {
    render(<WaComposer {...base} />)
    type('/h')
    await screen.findByRole('listbox')
    fireEvent.keyDown(box(), { key: 'Escape' })
    expect(screen.queryByRole('listbox')).toBeNull()
    type('/ho')
    fireEvent.click(await screen.findByText('We open at 10.'))
    expect(box().value).toBe('We open at 10.')
  })

  it('does not open in note mode', () => {
    render(<WaComposer {...base} />)
    fireEvent.click(screen.getByRole('tab', { name: 'Note' }))
    fireEvent.change(screen.getByLabelText('Note'), { target: { value: '/' } })
    expect(screen.queryByRole('listbox')).toBeNull()
  })
})

describe('local replies import', () => {
  it('offers to add the saved replies when the team list is empty and POSTs each', async () => {
    replies = []
    localStorage.setItem(LOCAL_KEY(), JSON.stringify(['Hello {name}, welcome', 'Bye']))
    expect(loadLocalReplies()).toHaveLength(2)
    render(<WaComposer {...base} />)
    fireEvent.click(screen.getByLabelText('Quick replies'))
    fireEvent.click(await screen.findByText('Add my 2 saved replies to the team list'))
    await waitFor(() => expect(calls('quick-replies')).toHaveLength(2))
    expect(JSON.parse(calls('quick-replies')[0][1].body)).toEqual({ shortcut: 'hello-welcome', body: 'Hello {name}, welcome' })
    expect(JSON.parse(calls('quick-replies')[1][1].body)).toEqual({ shortcut: 'bye', body: 'Bye' })
    await waitFor(() => expect(localStorage.getItem(LOCAL_KEY())).toBeNull())
  })

  it('does not offer it when the team already has replies', async () => {
    localStorage.setItem(LOCAL_KEY(), JSON.stringify(['Bye']))
    render(<WaComposer {...base} />)
    fireEvent.click(screen.getByLabelText('Quick replies'))
    await screen.findByText('/thanks')
    expect(screen.queryByText(/saved repl/)).toBeNull()
  })
})

describe('typing indicator', () => {
  it('pings on the first keystroke, then at most once per 20 s', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-01-01T10:00:00Z'))
    render(<WaComposer {...base} />)
    type('h')
    type('he')
    expect(calls('/typing')).toHaveLength(1)
    expect(calls('/typing')[0][0]).toBe('/api/admin/whatsapp/chats/s1/typing')
    act(() => void vi.advanceTimersByTime(TYPING_EVERY_MS - 1))
    type('hel')
    expect(calls('/typing')).toHaveLength(1)
    act(() => void vi.advanceTimersByTime(2))
    type('hell')
    expect(calls('/typing')).toHaveLength(2)
  })

  it('never in note mode, without write access, or when the window is closed', () => {
    render(<WaComposer {...base} />)
    fireEvent.click(screen.getByRole('tab', { name: 'Note' }))
    fireEvent.change(screen.getByLabelText('Note'), { target: { value: 'private' } })
    expect(calls('/typing')).toHaveLength(0)
    cleanup()
    scope.canWrite = false
    render(<WaComposer {...base} />)
    type('hi')
    expect(calls('/typing')).toHaveLength(0)
    cleanup()
    scope.canWrite = true
    render(<WaComposer {...base} windowOpen={false} />)
    expect(screen.queryByLabelText('Message')).toBeNull()
    expect(calls('/typing')).toHaveLength(0)
  })
})

describe('share location and contact', () => {
  it('parses coordinates and Google Maps links', () => {
    expect(parseLocation('12.9716, 77.5946')).toEqual({ lat: 12.9716, lng: 77.5946 })
    expect(parseLocation('https://www.google.com/maps/place/Shop/@12.9716,77.5946,17z/data=x')).toEqual({ lat: 12.9716, lng: 77.5946 })
    expect(parseLocation('https://www.google.com/maps?q=12.5,77.5')).toEqual({ lat: 12.5, lng: 77.5 })
    expect(parseLocation('https://maps.google.com/x/data=!3d10.5!4d76.2')).toEqual({ lat: 10.5, lng: 76.2 })
    expect(parseLocation('https://maps.app.goo.gl/abc')).toBeNull()
    expect(parseLocation('95, 10')).toBeNull()
    expect(parseLocation('nowhere')).toBeNull()
    expect(cleanPhone('+91 98765-43210')).toBe('+919876543210')
    expect(cleanPhone('12')).toBeNull()
  })

  it('sends a location with name and address', async () => {
    const onSent = vi.fn()
    render(<WaComposer {...base} onSent={onSent} />)
    fireEvent.click(screen.getByLabelText('Attach'))
    fireEvent.click(screen.getByRole('menuitem', { name: /Location/ }))
    const send = screen.getByRole('button', { name: 'Send location' }) as HTMLButtonElement
    expect(send.disabled).toBe(true)
    fireEvent.change(screen.getByLabelText('Google Maps link or coordinates'), { target: { value: 'nope' } })
    expect(screen.getByRole('alert').textContent).toMatch(/Could not read a location/)
    fireEvent.change(screen.getByLabelText('Google Maps link or coordinates'), { target: { value: '12.9716, 77.5946' } })
    fireEvent.change(screen.getByLabelText('Place name'), { target: { value: 'Shop' } })
    fireEvent.change(screen.getByLabelText('Address'), { target: { value: 'MG Road' } })
    fireEvent.click(send)
    await waitFor(() => expect(calls('/share')).toHaveLength(1))
    expect(calls('/share')[0][0]).toBe('/api/admin/whatsapp/chats/s1/share')
    expect(JSON.parse(calls('/share')[0][1].body)).toEqual({ type: 'location', lat: 12.9716, lng: 77.5946, name: 'Shop', address: 'MG Road' })
    await waitFor(() => expect(onSent).toHaveBeenCalledWith([{ id: 'm9' }]))
  })

  it('fills "Use my location" from the browser', async () => {
    vi.stubGlobal('navigator', { ...navigator, geolocation: { getCurrentPosition: (ok: (p: any) => void) => ok({ coords: { latitude: 1.5, longitude: 2.25 } }) } })
    render(<WaComposer {...base} />)
    fireEvent.click(screen.getByLabelText('Attach'))
    fireEvent.click(screen.getByRole('menuitem', { name: /Location/ }))
    fireEvent.click(screen.getByText('Use my location'))
    expect((screen.getByLabelText('Google Maps link or coordinates') as HTMLInputElement).value).toBe('1.500000, 2.250000')
  })

  it('sends a contact with several numbers', async () => {
    render(<WaComposer {...base} />)
    fireEvent.click(screen.getByLabelText('Attach'))
    fireEvent.click(screen.getByRole('menuitem', { name: /Contact/ }))
    fireEvent.change(screen.getByLabelText('Contact name'), { target: { value: 'Ravi' } })
    fireEvent.change(screen.getByLabelText('Phone number 1'), { target: { value: '+91 98765 43210' } })
    fireEvent.click(screen.getByText('Add another number'))
    fireEvent.change(screen.getByLabelText('Phone number 2'), { target: { value: '080 2345 6789' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send contact' }))
    await waitFor(() => expect(calls('/share')).toHaveLength(1))
    expect(JSON.parse(calls('/share')[0][1].body)).toEqual({ type: 'contacts', contacts: [{ name: 'Ravi', phones: ['+919876543210', '08023456789'] }] })
  })

  it('offers neither without write access', () => {
    scope.canWrite = false
    render(<WaComposer {...base} />)
    fireEvent.click(screen.getByLabelText('Attach'))
    expect(screen.queryByRole('menuitem', { name: /Location/ })).toBeNull()
    expect(screen.queryByRole('menuitem', { name: /Contact/ })).toBeNull()
  })
})

describe('blocked and closed chats', () => {
  it('a blocked contact replaces the composer, and Unblock POSTs and brings it back', async () => {
    const onChatChange = vi.fn()
    render(<WaComposer {...base} chat={{ ...chat, blocked: true } as SupportSession} onChatChange={onChatChange} />)
    expect(screen.getByText('You blocked this contact.')).toBeTruthy()
    expect(screen.queryByLabelText('Message')).toBeNull()
    fireEvent.click(screen.getByText('Unblock'))
    await waitFor(() => expect(calls('/block')).toHaveLength(1))
    expect(JSON.parse(calls('/block')[0][1].body)).toEqual({ blocked: false })
    expect(await screen.findByLabelText('Message')).toBeTruthy()
    expect(onChatChange).toHaveBeenCalledWith(expect.objectContaining({ blocked: false }))
  })

  it('a closed chat can still send', () => {
    const onSend = vi.fn()
    render(<WaComposer {...base} onSend={onSend} chat={{ ...chat, status: 'closed' } as SupportSession} />)
    type('Back again')
    fireEvent.keyDown(box(), { key: 'Enter' })
    expect(onSend).toHaveBeenCalledWith({ text: 'Back again', attachments: [], replyTo: null, customerText: null })
  })
})
