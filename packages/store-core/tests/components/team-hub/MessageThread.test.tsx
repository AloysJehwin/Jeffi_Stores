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

  it('pages back with the oldest id as the before cursor', async () => {
    const calls = base()
    mount()
    fireEvent.click(await screen.findByRole('button', { name: /Load earlier messages/ }))
    await waitFor(() => expect(calls.some(c => c.url.includes('before=1'))).toBe(true))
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
    expect(screen.getAllByLabelText('Edit message')).toHaveLength(1)
    fireEvent.click(screen.getByLabelText('Edit message'))
    fireEvent.change(screen.getByLabelText('Edit message', { selector: 'input' }), { target: { value: 'fixed' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(calls.find(c => c.method === 'PATCH')!.body).toEqual({ body: 'fixed' }))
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
    expect(calls.find(c => c.method === 'POST' && c.url.endsWith('/messages'))!.body).toEqual({ body: 'sent now', threadRootId: null, attachments: [] })
  })

  it('names the authors in a group', async () => {
    base()
    const ev = fakeEvents()
    render(<MessageThread apiBase="/api/t" events={ev.events} channelId="c1" channel={{ ...dm, kind: 'group', name: 'Ops' }} me="me" members={[]} />)
    await screen.findByText('body 1')
    expect(screen.getAllByText('Asha').length).toBeGreaterThan(0)
    expect(screen.getByText('Asha, You')).toBeTruthy()
  })
})
