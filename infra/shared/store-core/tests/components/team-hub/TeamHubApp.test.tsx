import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react'
vi.mock('@/components/admin/kit/toast', async orig => ({ ...(await orig<any>()), useActionToast: () => (globalThis as any).__toast }))
import { toastStub, fakeEvents, stubFetch } from './_setup'
beforeEach(() => { (globalThis as any).__toast = toastStub; vi.clearAllMocks() })
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

import TeamHubApp from '@/components/team-hub/TeamHubApp'
import type { TeamView } from '@/components/team-hub/shared'

Element.prototype.scrollIntoView = vi.fn()
const later = (h: number) => new Date(Date.now() + h * 3600_000).toISOString()
const members = [
  { adminId: 'me', name: 'Me Myself', email: 'me@x.co', role: 'admin', online: true, lastSeenAt: null },
  { adminId: 'a2', name: 'Asha Rao', email: 'asha@x.co', role: 'admin', online: true, lastSeenAt: null },
  { adminId: 'a3', name: 'Dev Kumar', email: 'dev@x.co', role: 'admin', online: false, lastSeenAt: null },
]
const channels = [
  { id: 'c1', kind: 'dm', name: 'Asha Rao', unread: 2, members: [{ adminId: 'me', name: 'Me Myself' }, { adminId: 'a2', name: 'Asha Rao' }], lastMessage: { body: 'hello', authorName: 'Asha Rao', createdAt: later(-1) } },
  { id: 'c2', kind: 'group', name: 'Ops', unread: 0, members: [], lastMessage: null },
]
const meeting = { id: 'm1', channelId: 'c2', title: 'Stock count', description: null, startsAt: later(1), endsAt: later(2), createdBy: 'me', organiserName: 'Me', meetUrl: null, htmlLink: null, synced: false, attendees: [] }
const google = { connected: false, email: null, calendar: false, gmail: false, connectedAt: null, lastError: null }
const routes = (extra: [string, unknown, number?][] = []) =>
  stubFetch([
    ...extra,
    ['GET /api/t/channels/c1/messages', { messages: [], hasMore: false }],
    ['POST /api/t/channels/c1/read', { ok: true }],
    ['GET /api/t/channels', { channels }],
    ['GET /api/t/members', { members, me: 'me' }],
    ['GET /api/t/meetings', { meetings: [meeting], calendar: [], google, googleConfigured: true }],
  ])
const mount = (view: TeamView, channelId: string | null = null) => {
  const onNavigate = vi.fn()
  const r = render(<TeamHubApp apiBase="/api/t" events={fakeEvents().events} view={view} channelId={channelId} onNavigate={onNavigate} />)
  return { onNavigate, ...r }
}

describe('TeamHubApp', () => {
  it('lists chats with presence and unread counts, and opens one', async () => {
    routes()
    const { onNavigate } = mount('chat')
    expect(screen.getByText('Pick a conversation, or start a new one.')).toBeTruthy()
    fireEvent.click(await screen.findByText('Ops'))
    expect(onNavigate).toHaveBeenCalledWith('chat', 'c2')
    expect(await screen.findByText('1 teammate online')).toBeTruthy()
    expect(screen.getByLabelText('1 unread conversations')).toBeTruthy()
  })

  it('opens a conversation with its thread and info pane', async () => {
    const calls = routes()
    mount('chat', 'c1')
    expect(await screen.findByText('No messages yet. Say hello.')).toBeTruthy()
    expect(screen.getByRole('heading', { name: 'Contact info' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Email this' }))
    expect(await screen.findByRole('heading', { name: 'Email this conversation' })).toBeTruthy()
    expect(calls.some(c => c.url === '/api/t/channels/c1/read')).toBe(true)
  })

  it('fetches a deep-linked conversation missing from the list', async () => {
    const calls = routes([['GET /api/t/channels/c9/messages', { messages: [], hasMore: false }], ['POST /api/t/channels/c9/read', { ok: true }], ['GET /api/t/channels/c9', { channel: { id: 'c9', kind: 'group', name: 'Warehouse', unread: 0, lastMessage: null, members: [] } }]])
    mount('chat', 'c9')
    expect(await screen.findByRole('heading', { name: 'Group info' })).toBeTruthy()
    expect(calls.some(c => c.url === '/api/t/channels/c9')).toBe(true)
  })

  it('opens the compose panel and moves between tabs', async () => {
    routes()
    const { onNavigate } = mount('chat', 'c1')
    fireEvent.click(screen.getByRole('button', { name: 'New message' }))
    expect(await screen.findByLabelText('Find a teammate')).toBeTruthy()
    fireEvent.click(screen.getByRole('tab', { name: /Meetings/ }))
    expect(onNavigate).toHaveBeenCalledWith('meetings', null)
    fireEvent.click(screen.getByRole('tab', { name: /People/ }))
    expect(onNavigate).toHaveBeenCalledWith('members', null)
  })

  it('shows meetings, one meeting, and the new-meeting form', async () => {
    routes()
    const { onNavigate } = mount('meetings')
    fireEvent.click(await screen.findByText('Stock count'))
    expect(await screen.findByRole('heading', { name: 'Stock count', level: 1 })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /^Ops$|Ops/ }))
    expect(onNavigate).toHaveBeenCalledWith('chat', 'c2')
    fireEvent.click(screen.getByRole('button', { name: 'New meeting' }))
    expect(await screen.findByRole('heading', { name: 'New meeting' })).toBeTruthy()
    expect(screen.getByLabelText('Title')).toBeTruthy()
  })

  it('shows a teammate and messages them', async () => {
    const calls = routes([['POST /api/t/channels', { channelId: 'new' }]])
    const { onNavigate } = mount('members')
    fireEvent.click(await screen.findByText('Dev Kumar'))
    expect(await screen.findByRole('heading', { name: 'Dev Kumar' })).toBeTruthy()
    fireEvent.click(screen.getByLabelText('Message Dev Kumar'))
    await waitFor(() => expect(onNavigate).toHaveBeenCalledWith('chat', 'new'))
    expect(calls.find(c => c.method === 'POST')!.body).toEqual({ kind: 'dm', memberId: 'a3' })
  })

  it('schedules with a teammate from their profile', async () => {
    routes()
    const { onNavigate, rerender } = mount('members')
    fireEvent.click(await screen.findByText('Asha Rao'))
    fireEvent.click(await screen.findByRole('button', { name: /Meeting/ }))
    expect(onNavigate).toHaveBeenCalledWith('meetings')
    rerender(<TeamHubApp apiBase="/api/t" events={fakeEvents().events} view="meetings" channelId={null} onNavigate={onNavigate} />)
    expect(await screen.findByRole('heading', { name: 'New meeting' })).toBeTruthy()
    expect(screen.getByLabelText('Remove Asha Rao')).toBeTruthy()
  })
})
