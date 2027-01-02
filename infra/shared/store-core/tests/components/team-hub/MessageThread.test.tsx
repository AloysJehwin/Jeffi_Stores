import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react'
vi.mock('@/components/admin/kit/toast', async orig => ({ ...(await orig<any>()), useActionToast: () => (globalThis as any).__toast }))
import { toastStub, fakeEvents, stubFetch } from './_setup'
beforeEach(() => { (globalThis as any).__toast = toastStub; vi.clearAllMocks() })
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

import MessageThread from '@/components/team-hub/MessageThread'

Element.prototype.scrollIntoView = vi.fn()
const msg = (id: string, over: any = {}) => ({ id, channelId: 'c1', authorId: 'a2', authorName: 'Asha', body: 'body ' + id, threadRootId: null, attachments: [], reactions: {}, editedAt: null, deletedAt: null, createdAt: '2026-12-12T10:0' + id + ':00Z', replyCount: 0, ...over })
const base = (extra: [string, unknown, number?][] = []) =>
  stubFetch([...extra, ['GET /api/t/channels/c1/messages', { messages: [msg('1'), msg('2', { authorId: 'me' })], hasMore: true }], ['POST /api/t/channels/c1/read', { ok: true }]])
const dm = { id: 'c1', kind: 'dm' as const, name: 'Asha', unread: 0, lastMessage: null, members: [{ adminId: 'me', name: 'Me' }, { adminId: 'a2', name: 'Asha' }] }
const mount = (ev = fakeEvents(), over: any = {}) => {
  const props = { onOpenThread: vi.fn(), onPanel: vi.fn(), onToggleInfo: vi.fn(), onBack: vi.fn(), onSent: vi.fn(), ...over }
  return { ev, props, ...render(<MessageThread apiBase="/api/t" events={ev.events} channelId="c1" channel={dm} me="me" members={[{ adminId: 'a2', name: 'Asha', online: true }]} {...props} />) }
}

describe('MessageThread', () => {
  it('loads messages, marks the channel read and offers earlier ones', async () => {
    const calls = base()
    mount()
    expect(await screen.findByText('body 1')).toBeTruthy()
    expect(calls.some(c => c.url.endsWith('/read') && c.method === 'POST')).toBe(true)
    expect(screen.getByRole('button', { name: /Load earlier messages/ })).toBeTruthy()
    expect(screen.getByText('Online')).toBeTruthy()
  })

  it('opens on the newest page and pages back with the oldest id as the before cursor', async () => {
    const calls = base()
    mount()
    fireEvent.click(await screen.findByRole('button', { name: /Load earlier messages/ }))
    expect(calls.some(c => c.url === '/api/t/channels/c1/messages?limit=50')).toBe(true)
    await waitFor(() => expect(calls.some(c => c.url.endsWith('messages?limit=50&before=1'))).toBe(true))
  })

  it('appends a live message, and bumps the reply count for a thread reply', async () => {
    base()
    const { ev } = mount()
    await screen.findByText('body 1')
    ev.emit({ type: 'message', channelId: 'c1', message: msg('3') })
    expect(await screen.findByText('body 3')).toBeTruthy()
    ev.emit({ type: 'message', channelId: 'c1', message: msg('4', { threadRootId: '1' }) })
    expect(await screen.findByText('1 reply')).toBeTruthy()
    expect(screen.queryByText('body 4')).toBeNull()
  })

  it('ignores another channel\'s frames, and applies edit, delete and reaction frames', async () => {
    base()
    const { ev } = mount()
    await screen.findByText('body 1')
    ev.emit({ type: 'message', channelId: 'other', message: msg('9') })
    expect(screen.queryByText('body 9')).toBeNull()
    ev.emit({ type: 'message_edited', channelId: 'c1', message: msg('1', { body: 'changed' }) })
    expect(await screen.findByText('changed')).toBeTruthy()
    ev.emit({ type: 'reaction', channelId: 'c1', messageId: '1', reactions: { ok: ['me'] } })
    expect(await screen.findByLabelText('ok 1')).toBeTruthy()
    ev.emit({ type: 'message_deleted', channelId: 'c1', messageId: '1' })
    expect(await screen.findByText('This message was deleted')).toBeTruthy()
    ev.emit({ type: 'cleared', channelId: 'c1', authorId: null })
    await vi.waitFor(() => expect(screen.queryByText('This message was deleted')).toBeNull())
  })

  it('fetches with an after cursor on reconnect', async () => {
    const calls = base()
    const { ev } = mount()
    await screen.findByText('body 1')
    ev.status('open')
    await waitFor(() => expect(calls.some(c => c.url.includes('after=2'))).toBe(true))
  })

  it('edits and deletes only the caller\'s own messages', async () => {
    const calls = base([['PATCH /api/t/messages/2', { message: msg('2') }], ['DELETE /api/t/messages/2', { ok: true }]])
    mount()
    await screen.findByText('body 2')
    expect(screen.queryByLabelText('Edit message')).toBeNull()
    const more = screen.getAllByLabelText('More')
    fireEvent.click(more[0])
    expect(screen.queryByLabelText('Edit message')).toBeNull()
    fireEvent.click(more[1])
    expect(screen.getAllByLabelText('Edit message')).toHaveLength(1)
    fireEvent.click(screen.getByLabelText('Edit message'))
    fireEvent.change(screen.getByLabelText('Edit message', { selector: 'input' }), { target: { value: 'fixed' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(calls.find(c => c.method === 'PATCH')!.body).toEqual({ body: 'fixed' }))
    fireEvent.click(screen.getAllByLabelText('More')[1])
    fireEvent.click(screen.getByLabelText('Delete message'))
    await waitFor(() => expect(calls.some(c => c.method === 'DELETE')).toBe(true))
  })

  it('toggles a quick reaction', async () => {
    const calls = base([['POST /api/t/messages/1/reactions', { reactions: {} }]])
    mount()
    await screen.findByText('body 1')
    fireEvent.click(screen.getAllByLabelText(/^React /)[0])
    await waitFor(() => expect(calls.some(c => c.url.endsWith('/messages/1/reactions'))).toBe(true))
  })

  it('hands threads, Email this, scheduling, info and back to the host', async () => {
    base()
    const { props } = mount()
    await screen.findByText('body 1')
    fireEvent.click(screen.getAllByLabelText('Reply in thread')[0])
    expect(props.onOpenThread).toHaveBeenCalledWith(expect.objectContaining({ id: '1' }))
    fireEvent.click(screen.getByRole('button', { name: 'Email this' }))
    expect(props.onPanel).toHaveBeenCalledWith('email')
    fireEvent.click(screen.getByRole('button', { name: 'Schedule a meeting' }))
    expect(props.onPanel).toHaveBeenCalledWith('meeting')
    fireEvent.click(screen.getByRole('button', { name: 'Show info' }))
    expect(props.onToggleInfo).toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Back to conversations' }))
    expect(props.onBack).toHaveBeenCalled()
  })

  it('posts from the composer, shows the new message and tells the host', async () => {
    const calls = base([['POST /api/t/channels/c1/messages', { message: msg('7', { authorId: 'me', body: 'sent now' }) }]])
    const { props } = mount()
    await screen.findByText('body 1')
    fireEvent.change(screen.getByLabelText('Message'), { target: { value: 'sent now' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    expect(await screen.findByText('sent now')).toBeTruthy()
    expect(props.onSent).toHaveBeenCalled()
    expect(calls.find(c => c.method === 'POST' && c.url.endsWith('/messages'))!.body).toEqual({ body: 'sent now', threadRootId: null, attachments: [], records: [] })
  })

  it('names the authors in a group', async () => {
    base()
    const ev = fakeEvents()
    render(<MessageThread apiBase="/api/t" events={ev.events} channelId="c1" channel={{ ...dm, kind: 'group', name: 'Ops' }} me="me" members={[]} />)
    await screen.findByText('body 1')
    expect(screen.getAllByText('Asha').length).toBeGreaterThan(0)
    expect(screen.getByText('Asha, You')).toBeTruthy()
  })

  it('opens on a found message: loads the window around it, rings it, and offers Jump to latest', async () => {
    const around = [msg('1'), msg('2', { body: 'the one' }), msg('3')]
    const calls = base([['GET /api/t/channels/c1/messages?around=2', { messages: around, hasMore: true, hasNewer: true }]])
    const onFocused = vi.fn()
    const { container } = mount(fakeEvents(), { focusId: '2', onFocused })
    expect(await screen.findByText('the one')).toBeTruthy()
    expect(calls.some(c => c.url.includes('?around=2'))).toBe(true)
    await waitFor(() => expect(container.querySelector('[data-message-id="2"] .ring-2')).toBeTruthy())
    expect(onFocused).toHaveBeenCalled()
    expect(screen.getByRole('button', { name: /Jump to latest/ })).toBeTruthy()
  })

  it('does not append live messages to a stale window; it counts them, and Jump to latest reloads', async () => {
    const calls = base([['GET /api/t/channels/c1/messages?around=2', { messages: [msg('1'), msg('2')], hasMore: false, hasNewer: true }]])
    const { ev } = mount(fakeEvents(), { focusId: '2' })
    await screen.findByText('body 2')
    ev.emit({ type: 'message', channelId: 'c1', message: msg('9', { body: 'live one' }) })
    expect(await screen.findByRole('button', { name: '1 new message' })).toBeTruthy()
    expect(screen.queryByText('live one')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '1 new message' }))
    await waitFor(() => expect(screen.queryByRole('button', { name: /new message|Jump to latest/ })).toBeNull())
    expect(calls.filter(c => c.url.endsWith('/channels/c1/messages?limit=50')).length).toBeGreaterThan(0)
  })

  it('moves to a message it already holds without reloading', async () => {
    const calls = base()
    const ev = fakeEvents()
    const { rerender } = render(<MessageThread apiBase="/api/t" events={ev.events} channelId="c1" channel={dm} me="me" members={[]} />)
    await screen.findByText('body 2')
    const n = calls.length
    rerender(<MessageThread apiBase="/api/t" events={ev.events} channelId="c1" channel={dm} me="me" members={[]} focusId="1" />)
    await waitFor(() => expect(document.querySelector('[data-message-id="1"] .ring-2')).toBeTruthy())
    expect(calls.some(c => c.url.includes('around='))).toBe(false)
    expect(calls.length).toBe(n)
  })

  it('applies a pin frame and pins from the More menu', async () => {
    const calls = base([['POST /api/t/messages/1/pin', { ok: true }]])
    const { ev } = mount()
    await screen.findByText('body 1')
    ev.emit({ type: 'pin', channelId: 'c1', messageId: '2', pinnedAt: '2026-12-12T12:00:00Z', pinnedBy: 'a2' })
    expect(await screen.findByLabelText('Pinned')).toBeTruthy()
    fireEvent.click(screen.getAllByLabelText('More')[0])
    fireEvent.click(screen.getByRole('menuitem', { name: 'Pin message' }))
    await waitFor(() => expect(calls.some(c => c.method === 'POST' && c.url.endsWith('/messages/1/pin'))).toBe(true))
  })

  it('hands forward and task requests to the host, and opens search', async () => {
    base()
    const { props } = mount(fakeEvents(), { onForward: vi.fn(), onTask: vi.fn() })
    await screen.findByText('body 1')
    fireEvent.click(screen.getAllByLabelText('More')[0])
    fireEvent.click(screen.getByRole('menuitem', { name: 'Forward message' }))
    expect(props.onForward).toHaveBeenCalledWith(expect.objectContaining({ id: '1' }))
    fireEvent.click(screen.getAllByLabelText('More')[0])
    fireEvent.click(screen.getByRole('menuitem', { name: 'Make task' }))
    expect(props.onTask).toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Search this chat' }))
    expect(props.onPanel).toHaveBeenCalledWith('search')
  })
})
