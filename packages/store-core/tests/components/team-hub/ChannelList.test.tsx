import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react'
vi.mock('@/components/admin/kit/toast', async orig => ({ ...(await orig<any>()), useActionToast: () => (globalThis as any).__toast }))
import { toastStub, fakeEvents, stubFetch } from './_setup'
beforeEach(() => { (globalThis as any).__toast = toastStub; vi.clearAllMocks() })
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

import ChannelList from '@/components/team-hub/ChannelList'

const channels = [
  { id: 'c1', kind: 'dm', name: 'Asha', unread: 2, lastMessage: { body: 'hello', authorName: 'Asha', createdAt: 't' } },
  { id: 'c2', kind: 'group', name: 'Ops', unread: 0, lastMessage: null },
]
const people = { members: [{ adminId: 'me', name: 'Me' }, { adminId: 'a2', name: 'Asha' }, { adminId: 'a3', name: 'Dev' }], me: 'me' }

describe('ChannelList', () => {
  it('lists conversations with unread badges and selects one', async () => {
    stubFetch([['GET /api/t/channels', { channels }]])
    const onSelect = vi.fn()
    render(<ChannelList apiBase="/api/t" events={fakeEvents().events} activeId="c2" onSelect={onSelect} />)
    fireEvent.click(await screen.findByText('Asha'))
    expect(onSelect).toHaveBeenCalledWith('c1')
    expect(screen.getByLabelText('2 unread')).toBeTruthy()
    expect(screen.getByText('Ops').closest('button')!.getAttribute('aria-current')).toBe('true')
  })

  it('refetches on a message frame and on reconnect', async () => {
    const calls = stubFetch([['GET /api/t/channels', { channels: [] }]])
    const ev = fakeEvents()
    render(<ChannelList apiBase="/api/t" events={ev.events} activeId={null} onSelect={() => {}} />)
    await screen.findByText(/No conversations yet/)
    ev.emit({ type: 'message', channelId: 'c1' })
    ev.status('open')
    await waitFor(() => expect(calls.filter(c => c.url.endsWith('/channels')).length).toBe(3))
  })

  it('starts a DM from the inline picker with the keyboard', async () => {
    const calls = stubFetch([['GET /api/t/channels', { channels: [] }], ['GET /api/t/members', people], ['POST /api/t/channels', { channelId: 'new' }]])
    const onSelect = vi.fn()
    render(<ChannelList apiBase="/api/t" events={fakeEvents().events} activeId={null} onSelect={onSelect} />)
    fireEvent.click(screen.getByRole('button', { name: /New message/ }))
    const box = await screen.findByLabelText('Find a teammate')
    await screen.findByText('Dev')
    fireEvent.keyDown(box, { key: 'ArrowDown' })
    fireEvent.keyDown(box, { key: 'Enter' })
    await waitFor(() => expect(onSelect).toHaveBeenCalledWith('new'))
    expect(calls.find(c => c.method === 'POST')!.body).toEqual({ kind: 'dm', memberId: 'a3' })
  })

  it('creates a group from chosen teammates', async () => {
    const calls = stubFetch([['GET /api/t/channels', { channels: [] }], ['GET /api/t/members', people], ['POST /api/t/channels', { channelId: 'g1' }]])
    const onSelect = vi.fn()
    render(<ChannelList apiBase="/api/t" events={fakeEvents().events} activeId={null} onSelect={onSelect} />)
    fireEvent.click(screen.getByRole('button', { name: 'New group' }))
    fireEvent.change(await screen.findByLabelText('Group name'), { target: { value: 'Ops' } })
    fireEvent.click(await screen.findByText('Asha'))
    fireEvent.click(screen.getByRole('button', { name: 'Create group' }))
    await waitFor(() => expect(onSelect).toHaveBeenCalledWith('g1'))
    expect(calls.find(c => c.method === 'POST')!.body).toEqual({ kind: 'group', name: 'Ops', memberIds: ['a2'] })
  })
})
