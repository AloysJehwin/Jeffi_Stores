import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react'
vi.mock('@/components/admin/kit/toast', async orig => ({ ...(await orig<any>()), useActionToast: () => (globalThis as any).__toast }))
import { toastStub, fakeEvents, stubFetch } from './_setup'
beforeEach(() => { (globalThis as any).__toast = toastStub; vi.clearAllMocks() })
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

import ThreadPanel from '@/components/team-hub/ThreadPanel'

const msg = (id: string, over: any = {}) => ({ id, channelId: 'c1', authorId: 'a2', authorName: 'Asha', body: 'body ' + id, threadRootId: null, attachments: [], reactions: {}, editedAt: null, deletedAt: null, createdAt: '2026-12-12T10:0' + id + ':00Z', ...over })

describe('ThreadPanel', () => {
  it('loads the replies, follows live ones and closes', async () => {
    const calls = stubFetch([['GET /api/t/channels/c1/messages?thread=1', { messages: [msg('1'), msg('5', { threadRootId: '1', body: 'a reply' })] }]])
    const ev = fakeEvents()
    const onClose = vi.fn()
    render(<ThreadPanel apiBase="/api/t" events={ev.events} channelId="c1" root={msg('1')} me="me" members={[]} onClose={onClose} />)
    expect(await screen.findByText('a reply')).toBeTruthy()
    expect(screen.getByText('1 reply')).toBeTruthy()
    expect(calls[0].url).toContain('thread=1')
    ev.emit({ type: 'message', channelId: 'c1', message: msg('6', { threadRootId: '1', body: 'live reply' }) })
    expect(await screen.findByText('live reply')).toBeTruthy()
    ev.emit({ type: 'message', channelId: 'c1', message: msg('7', { body: 'not in thread' }) })
    expect(screen.queryByText('not in thread')).toBeNull()
    ev.emit({ type: 'message_edited', channelId: 'c1', message: msg('1', { body: 'root edited' }) })
    expect(await screen.findByText('root edited')).toBeTruthy()
    fireEvent.click(screen.getByLabelText('Close thread'))
    expect(onClose).toHaveBeenCalled()
  })

  it('replies into the thread', async () => {
    const calls = stubFetch([['GET /api/t/channels/c1/messages?thread=1', { messages: [msg('1')] }], ['POST /api/t/channels/c1/messages', { message: msg('8', { threadRootId: '1', authorId: 'me', body: 'my reply' }) }]])
    render(<ThreadPanel apiBase="/api/t" events={fakeEvents().events} channelId="c1" root={msg('1')} me="me" members={[]} onClose={() => {}} />)
    expect(await screen.findByText('No replies yet')).toBeTruthy()
    fireEvent.change(screen.getByLabelText('Message'), { target: { value: 'my reply' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    expect(await screen.findByText('my reply')).toBeTruthy()
    await waitFor(() => expect(calls.find(c => c.method === 'POST')!.body).toEqual({ body: 'my reply', threadRootId: '1', attachments: [], records: [] }))
  })
})
