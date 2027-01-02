import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, cleanup } from '@testing-library/react'
vi.mock('@/components/ui/DatePicker', () => ({ default: () => <input aria-label="Due date" /> }))
vi.mock('@/components/admin/kit/toast', async orig => ({ ...(await orig<any>()), useActionToast: () => (globalThis as any).__toast }))
import { toastStub, fakeEvents, stubFetch } from './_setup'
beforeEach(() => { (globalThis as any).__toast = toastStub; vi.clearAllMocks(); stubFetch([['GET /api/t/members', { members: [], me: 'me' }]]) })
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

import TeamInfoPane, { type TeamInfoPaneProps } from '@/components/team-hub/TeamInfoPane'

const members = [
  { adminId: 'me', name: 'Me Myself', email: 'me@x.co', role: 'admin', online: true, lastSeenAt: null },
  { adminId: 'a2', name: 'Asha Rao', email: 'asha@x.co', role: 'admin', online: false, lastSeenAt: null },
]
const dm = { id: 'c1', kind: 'dm' as const, name: 'Asha Rao', unread: 0, lastMessage: null, members: [{ adminId: 'me', name: 'Me Myself' }, { adminId: 'a2', name: 'Asha Rao' }] }
const later = (h: number) => new Date(Date.now() + h * 3600_000).toISOString()
const mount = (over: Partial<TeamInfoPaneProps> = {}) => {
  const props: TeamInfoPaneProps = { apiBase: '/api/t', events: fakeEvents().events, channelId: 'c1', channel: dm, me: 'me', members, mode: 'details', threadRoot: null, meetings: [], googleCalendar: false, onMode: vi.fn(), onClose: vi.fn(), onMeetingCreated: vi.fn(), onOpenMeeting: vi.fn(), ...over }
  return { props, ...render(<TeamInfoPane {...props} />) }
}

describe('TeamInfoPane', () => {
  it('shows a contact with email, presence and actions', () => {
    const { props } = mount()
    expect(screen.getByRole('heading', { name: 'Contact info' })).toBeTruthy()
    expect(screen.getByText('asha@x.co · Offline')).toBeTruthy()
    expect(screen.getByText('Nothing scheduled with this conversation.')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /^Email/ }))
    expect(props.onMode).toHaveBeenCalledWith('email')
    fireEvent.click(screen.getByRole('button', { name: 'Schedule' }))
    expect(props.onMode).toHaveBeenCalledWith('meeting')
    fireEvent.click(screen.getByLabelText('Close'))
    expect(props.onClose).toHaveBeenCalled()
  })

  it('lists a group\'s members and this conversation\'s meetings', () => {
    const meetings = [{ id: 'm1', channelId: 'c1', title: 'Ops sync', startsAt: later(1), endsAt: later(2), createdBy: 'me', organiserName: 'Me', meetUrl: 'https://meet.x/a', htmlLink: null, synced: true, attendees: [] }]
    const { props } = mount({ channel: { ...dm, kind: 'group', name: 'Ops', topic: 'Daily dispatch' }, meetings })
    expect(screen.getByRole('heading', { name: 'Group info' })).toBeTruthy()
    expect(screen.getByText('Group · 2 members · 1 online')).toBeTruthy()
    expect(screen.getByText('Daily dispatch')).toBeTruthy()
    expect(screen.getByText('Me Myself (you)')).toBeTruthy()
    fireEvent.click(screen.getByText('Ops sync'))
    expect(props.onOpenMeeting).toHaveBeenCalledWith('m1')
    expect(screen.getByRole('link', { name: /Join/ }).getAttribute('href')).toBe('https://meet.x/a')
  })

  it('is busy until the conversation loads', () => {
    const { container } = mount({ channel: null })
    expect(container.querySelector('[aria-busy="true"]')).toBeTruthy()
    expect(screen.queryByText('Contact info')).toBeNull()
  })

  it('switches to the email and meeting forms, with a way back', () => {
    const { props, unmount } = mount({ mode: 'email' })
    expect(screen.getByRole('heading', { name: 'Email this conversation' })).toBeTruthy()
    expect(screen.getByLabelText('To')).toBeTruthy()
    fireEvent.click(screen.getByLabelText('Back'))
    expect(props.onMode).toHaveBeenCalledWith('details')
    unmount()
    mount({ mode: 'meeting' })
    expect(screen.getByRole('heading', { name: 'Schedule a meeting' })).toBeTruthy()
    expect(screen.getByText('With Asha Rao')).toBeTruthy()
    expect(screen.getByText(/Everyone in this conversation is invited/)).toBeTruthy()
  })

  const message = { id: 'm1', channelId: 'c1', authorId: 'a2', authorName: 'Asha Rao', body: 'Count the bolts', threadRootId: null, attachments: [], reactions: {}, editedAt: null, deletedAt: null, createdAt: '2026-12-12T10:00:00Z', records: [] }

  it('shows the shared-media tabs in details and a Search action', () => {
    const { props } = mount()
    expect(screen.getByRole('button', { name: 'Media' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Tasks' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Search' }))
    expect(props.onMode).toHaveBeenCalledWith('search')
  })

  it('opens the forward, task and search panes', () => {
    const { unmount } = mount({ mode: 'forward', message, channels: [dm] })
    expect(screen.getByRole('heading', { name: 'Forward message' })).toBeTruthy()
    unmount()
    const t = mount({ mode: 'task', message })
    expect(screen.getByRole('heading', { name: 'Make a task' })).toBeTruthy()
    t.unmount()
    mount({ mode: 'search' })
    expect(screen.getByRole('heading', { name: 'Search' })).toBeTruthy()
  })

  it('deletes my messages of a chat, and offers everything only to those who may', async () => {
    const calls = stubFetch([['DELETE /api/t/channels/c1/messages', { ok: true }]])
    const { unmount } = mount()
    fireEvent.click(screen.getByRole('button', { name: /Delete chat content/ }))
    expect(screen.queryByRole('radio', { name: /Everything/ })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }))
    await vi.waitFor(() => expect(calls).toContainEqual({ url: '/api/t/channels/c1/messages', method: 'DELETE', body: { what: 'mine' } }))
    unmount()

    mount({ channel: { ...dm, kind: 'group', name: 'Ops', role: 'owner' } })
    fireEvent.click(screen.getByRole('button', { name: /Delete chat content/ }))
    fireEvent.click(screen.getByRole('radio', { name: /Everything/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }))
    await vi.waitFor(() => expect(calls.at(-1)?.body).toEqual({ what: 'all' }))
  })
})
