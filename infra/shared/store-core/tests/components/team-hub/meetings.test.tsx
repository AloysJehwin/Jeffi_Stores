import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react'
vi.mock('@/components/admin/kit/toast', async orig => ({ ...(await orig<any>()), useActionToast: () => (globalThis as any).__toast }))
import { toastStub, stubFetch } from './_setup'
beforeEach(() => { (globalThis as any).__toast = toastStub; vi.clearAllMocks() })
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

import MeetingsList, { isLive } from '@/components/team-hub/MeetingsList'
import MeetingDetail from '@/components/team-hub/MeetingDetail'

const H = 3600_000
const iso = (ms: number) => new Date(Date.now() + ms).toISOString()
const meeting = (over: any = {}) => ({ id: 'm1', channelId: null, title: 'Stock count', description: null, startsAt: iso(2 * H), endsAt: iso(3 * H), createdBy: 'me', organiserName: 'Me', meetUrl: 'https://meet.x/abc', htmlLink: null, synced: false, attendees: [], ...over })
const google = { connected: false, email: null, calendar: false, gmail: false, connectedAt: null, lastError: null }
const members = [
  { adminId: 'me', name: 'Me Myself', email: 'me@x.co', role: 'admin', online: true, lastSeenAt: null },
  { adminId: 'a2', name: 'Asha Rao', email: 'asha@x.co', role: 'admin', online: false, lastSeenAt: null },
]

describe('MeetingsList', () => {
  const list = (over: any = {}) => {
    const props = { apiBase: '/api/t', meetings: [], calendar: [], google, configured: true, loaded: true, activeId: null, onSelect: vi.fn(), onReload: vi.fn(), ...over }
    return { props, ...render(<MeetingsList {...props} />) }
  }

  it('lists upcoming before past, marks a live one and selects', () => {
    const { props } = list({
      meetings: [
        meeting({ id: 'old', title: 'Old review', startsAt: iso(-3 * H), endsAt: iso(-2 * H) }),
        meeting({ id: 'now', title: 'Live sync', startsAt: iso(-H / 2), endsAt: iso(H / 2), attendees: [{ email: 'asha@x.co', response: 'needsAction' }] }),
        meeting(),
      ],
    })
    const titles = screen.getAllByRole('button').map(b => b.textContent).filter(t => /review|sync|count/.test(t ?? ''))
    expect(titles.map(t => t!.match(/Old review|Live sync|Stock count/)![0])).toEqual(['Live sync', 'Stock count', 'Old review'])
    expect(screen.getByText('Now')).toBeTruthy()
    expect(screen.getByText(/1 invited/)).toBeTruthy()
    fireEvent.click(screen.getByText('Stock count'))
    expect(props.onSelect).toHaveBeenCalledWith('m1')
  })

  it('shows the empty state, the Google block and the member calendar', () => {
    list({ calendar: [{ id: 'e1', title: 'Dentist', start: iso(H), meetUrl: 'https://meet.x/d' }] })
    expect(screen.getByText('Nothing scheduled.')).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Connect Google' })).toBeTruthy()
    expect(screen.getByText('On your Google Calendar')).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Join' }).getAttribute('href')).toBe('https://meet.x/d')
  })

  it('shows skeletons until loaded', () => {
    list({ loaded: false })
    expect(screen.queryByRole('link', { name: 'Connect Google' })).toBeNull()
    expect(screen.queryByText('Nothing scheduled.')).toBeNull()
  })

  it('isLive is true only between start and end', () => {
    expect(isLive({ startsAt: iso(-H), endsAt: iso(H) })).toBe(true)
    expect(isLive({ startsAt: iso(H), endsAt: iso(2 * H) })).toBe(false)
  })
})

describe('MeetingDetail', () => {
  const detail = (m: any, over: any = {}) => {
    const props = { apiBase: '/api/t', meeting: m, me: 'me', members, channel: null, onBack: vi.fn(), onCancelled: vi.fn(), onOpenChat: vi.fn(), ...over }
    return { props, ...render(<MeetingDetail {...props} />) }
  }

  it('shows who is invited and how they answered', () => {
    detail(meeting({ attendees: [{ adminId: 'a2', email: 'asha@x.co', response: 'accepted' }, { email: 'guest@y.co', response: 'needsAction' }], description: 'Agenda here' }))
    expect(screen.getByText('Invited · 2')).toBeTruthy()
    expect(screen.getByText('Asha Rao')).toBeTruthy()
    expect(screen.getByText('Going')).toBeTruthy()
    expect(screen.getByText('guest@y.co')).toBeTruthy()
    expect(screen.getByText('Awaiting reply')).toBeTruthy()
    expect(screen.getByText('Agenda here')).toBeTruthy()
    expect(screen.getByText('Organised by you')).toBeTruthy()
    expect(screen.getByText('Saved here')).toBeTruthy()
    expect(screen.getByRole('link', { name: /Join/ }).getAttribute('href')).toBe('https://meet.x/abc')
  })

  it('lets the organiser cancel', async () => {
    const calls = stubFetch([['DELETE /api/t/meetings/m1', { ok: true }]])
    const { props } = detail(meeting())
    fireEvent.click(screen.getByRole('button', { name: 'Cancel Stock count' }))
    await waitFor(() => expect(props.onCancelled).toHaveBeenCalled())
    expect(calls[0].method).toBe('DELETE')
    expect(toastStub.success).toHaveBeenCalledWith('Meeting cancelled')
  })

  it('hides cancel from others and for ended meetings, and opens the conversation', () => {
    const { props, unmount } = detail(meeting({ createdBy: 'a2', organiserName: 'Asha Rao', channelId: 'c1', synced: true, htmlLink: 'https://cal.x/e' }), { channel: { id: 'c1', kind: 'group', name: 'Ops', unread: 0, lastMessage: null } })
    expect(screen.queryByRole('button', { name: /^Cancel / })).toBeNull()
    expect(screen.getByText('Organised by Asha Rao')).toBeTruthy()
    expect(screen.getByText('On Google Calendar')).toBeTruthy()
    expect(screen.getByRole('link', { name: /Open in Calendar/ })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /Ops/ }))
    expect(props.onOpenChat).toHaveBeenCalledWith('c1')
    unmount()
    detail(meeting({ startsAt: iso(-2 * H), endsAt: iso(-H) }))
    expect(screen.getByText('Ended')).toBeTruthy()
    expect(screen.queryByRole('button', { name: /^Cancel / })).toBeNull()
    expect(screen.queryByRole('link', { name: /Join/ })).toBeNull()
  })
})
