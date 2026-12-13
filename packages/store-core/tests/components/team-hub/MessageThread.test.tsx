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
const mount = (ev = fakeEvents()) => ({ ev, ...render(<MessageThread apiBase="/api/t" events={ev.events} channelId="c1" me="me" members={[]} title="Asha" />) })

describe('MessageThread', () => {
  it('loads messages, marks the channel read and offers earlier ones', async () => {
    const calls = base()
    mount()
    expect(await screen.findByText('body 1')).toBeTruthy()
    expect(calls.some(c => c.url.endsWith('/read') && c.method === 'POST')).toBe(true)
    expect(screen.getByRole('button', { name: 'Load earlier messages' })).toBeTruthy()
  })

  it('pages back with the oldest id as the before cursor', async () => {
    const calls = base()
    mount()
    fireEvent.click(await screen.findByRole('button', { name: 'Load earlier messages' }))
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

  it('opens a thread and loads its replies', async () => {
    const calls = base([['GET /api/t/channels/c1/messages?thread=1', { messages: [msg('1'), msg('5', { threadRootId: '1', body: 'a reply' })] }]])
    mount()
    await screen.findByText('body 1')
    fireEvent.click(screen.getAllByLabelText('Reply in thread')[0])
    expect(await screen.findByText('a reply')).toBeTruthy()
    expect(calls.some(c => c.url.includes('thread=1'))).toBe(true)
    fireEvent.click(screen.getByText('Close thread'))
    expect(screen.queryByText('a reply')).toBeNull()
  })

  it('opens the email form', async () => {
    base()
    mount()
    await screen.findByText('body 1')
    fireEvent.click(screen.getByRole('button', { name: /Email this/ }))
    expect(screen.getByLabelText('To')).toBeTruthy()
  })
})
