import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react'
vi.mock('@/components/admin/kit/toast', async orig => ({ ...(await orig<any>()), useActionToast: () => (globalThis as any).__toast }))
import { toastStub, stubFetch } from './_setup'
beforeEach(() => { (globalThis as any).__toast = toastStub; vi.clearAllMocks() })
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

import ChannelList, { type ChannelListProps } from '@/components/team-hub/ChannelList'

const at = '2026-12-12T10:00:00Z'
const rows: ChannelListProps['rows'] = [
  { id: 'c1', kind: 'dm', name: 'Asha', unread: 2, members: [{ adminId: 'me', name: 'Me Myself' }, { adminId: 'a2', name: 'Asha' }], lastMessage: { body: 'hello', authorName: 'Asha', createdAt: at } },
  { id: 'c2', kind: 'group', name: 'Ops', unread: 0, members: [], lastMessage: { body: 'shipped', authorName: 'Me Myself', createdAt: at } },
  { id: 'c3', kind: 'group', name: 'Warehouse', unread: 0, members: [], lastMessage: { body: 'count done', authorName: 'Dev Kumar', createdAt: at } },
]
const people = [
  { adminId: 'me', name: 'Me Myself', email: 'me@x.co', role: 'admin', online: true, lastSeenAt: null },
  { adminId: 'a2', name: 'Asha', email: 'asha@x.co', role: 'admin', online: true, lastSeenAt: null },
  { adminId: 'a3', name: 'Dev Kumar', email: 'dev@x.co', role: 'admin', online: false, lastSeenAt: null },
]
const mount = (over: Partial<ChannelListProps> = {}) => {
  const props: ChannelListProps = { apiBase: '/api/t', rows, loaded: true, activeId: 'c2', me: 'me', people, compose: 'closed', onCompose: vi.fn(), onSelect: vi.fn(), onCreated: vi.fn(), ...over }
  return { props, ...render(<ChannelList {...props} />) }
}

describe('ChannelList', () => {
  it('lists conversations with previews and unread badges, and selects one', () => {
    const { props } = mount()
    fireEvent.click(screen.getByText('Asha'))
    expect(props.onSelect).toHaveBeenCalledWith('c1')
    expect(screen.getByLabelText('2 unread')).toBeTruthy()
    expect(screen.getByText('Ops').closest('button')!.getAttribute('aria-current')).toBe('true')
    expect(screen.getByText('You: shipped')).toBeTruthy()
    expect(screen.getByText('Dev: count done')).toBeTruthy()
  })

  it('filters by chip and by search', () => {
    mount({ activeId: null })
    fireEvent.click(screen.getByRole('button', { name: /^Unread/ }))
    expect(screen.queryByText('Ops')).toBeNull()
    expect(screen.getByText('Asha')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Groups' }))
    expect(screen.queryByText('Asha')).toBeNull()
    fireEvent.change(screen.getByLabelText('Search conversations'), { target: { value: 'count' } })
    expect(screen.getByText('Warehouse')).toBeTruthy()
    expect(screen.queryByText('Ops')).toBeNull()
    fireEvent.change(screen.getByLabelText('Search conversations'), { target: { value: 'zzz' } })
    expect(screen.getByText('No conversations match.')).toBeTruthy()
  })

  it('shows the empty and loading states', () => {
    const { rerender, props } = mount({ rows: [] })
    expect(screen.getByText(/No conversations yet/)).toBeTruthy()
    rerender(<ChannelList {...props} rows={[]} loaded={false} />)
    expect(screen.queryByText(/No conversations yet/)).toBeNull()
  })

  it('starts a DM from the inline picker with the keyboard', async () => {
    const calls = stubFetch([['POST /api/t/channels', { channelId: 'new' }]])
    const { props } = mount({ compose: 'dm' })
    const box = screen.getByLabelText('Find a teammate')
    expect(screen.queryByRole('option', { name: /Me Myself/ })).toBeNull()
    fireEvent.keyDown(box, { key: 'ArrowDown' })
    fireEvent.keyDown(box, { key: 'Enter' })
    await waitFor(() => expect(props.onCreated).toHaveBeenCalledWith('new'))
    expect(calls[0].body).toEqual({ kind: 'dm', memberId: 'a3' })
  })

  it('creates a group from chosen teammates', async () => {
    const calls = stubFetch([['POST /api/t/channels', { channelId: 'g1' }]])
    const { props } = mount({ compose: 'group' })
    expect((screen.getByRole('button', { name: /Create group/ }) as HTMLButtonElement).disabled).toBe(true)
    fireEvent.change(screen.getByLabelText('Group name'), { target: { value: 'Ops' } })
    fireEvent.click(screen.getByRole('option', { name: /Asha/ }).querySelector('button')!)
    expect(screen.getByLabelText('Remove Asha')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /Create group/ }))
    await waitFor(() => expect(props.onCreated).toHaveBeenCalledWith('g1'))
    expect(calls[0].body).toEqual({ kind: 'group', name: 'Ops', memberIds: ['a2'] })
  })

  it('switches between DM and group, and closes on Escape', () => {
    const { props } = mount({ compose: 'dm' })
    fireEvent.click(screen.getByRole('tab', { name: 'Group' }))
    expect(props.onCompose).toHaveBeenCalledWith('group')
    fireEvent.keyDown(screen.getByLabelText('Find a teammate'), { key: 'Escape' })
    expect(props.onCompose).toHaveBeenCalledWith('closed')
  })

  it('adds a Messages section from two letters, and opens the chat at that message', async () => {
    const calls = stubFetch([['GET /api/t/search', { results: [{ message: { id: 'm7', authorName: 'Dev Kumar', body: 'the shipment arrived', createdAt: at }, channelId: 'c3', channelName: 'Warehouse' }] }]])
    const onOpenMessage = vi.fn()
    mount({ onOpenMessage })
    const box = screen.getByLabelText('Search conversations')
    fireEvent.change(box, { target: { value: 's' } })
    await new Promise(r => setTimeout(r, 400))
    expect(calls).toHaveLength(0)
    fireEvent.change(box, { target: { value: 'ship' } })
    fireEvent.click(await screen.findByRole('button', { name: /the\s*ship\s*ment arrived/ }))
    expect(calls.at(-1)!.url).toBe('/api/t/search?q=ship')
    expect(screen.getByRole('heading', { name: 'Messages' })).toBeTruthy()
    expect(onOpenMessage).toHaveBeenCalledWith('c3', 'm7')
  })
})
