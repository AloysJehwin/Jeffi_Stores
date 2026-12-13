import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, fireEvent, cleanup } from '@testing-library/react'
afterEach(cleanup)

import PeopleList from '@/components/team-hub/PeopleList'
import MemberProfile from '@/components/team-hub/MemberProfile'

const members = [
  { adminId: 'a3', name: 'Zara Khan', email: 'zara@x.co', role: 'moderator', online: true, lastSeenAt: null },
  { adminId: 'a2', name: 'Asha Rao', email: 'asha@x.co', role: 'admin', online: false, lastSeenAt: null },
  { adminId: 'me', name: 'Me Myself', email: 'me@x.co', role: 'super_admin', online: true, lastSeenAt: null },
]
const later = (h: number) => new Date(Date.now() + h * 3600_000).toISOString()

describe('PeopleList', () => {
  const mount = (over: any = {}) => {
    const props = { members, me: 'me', loaded: true, activeId: null, onSelect: vi.fn(), onMessage: vi.fn(), ...over }
    return { props, ...render(<PeopleList {...props} />) }
  }

  it('puts you first, then online, then by name', () => {
    mount()
    const names = screen.getAllByRole('button').map(b => b.textContent ?? '').filter(t => /Me Myself|Zara|Asha/.test(t) && !t.startsWith('Message'))
    expect(names.map(t => t.match(/Me Myself|Zara Khan|Asha Rao/)![0])).toEqual(['Me Myself', 'Zara Khan', 'Asha Rao'])
    expect(screen.getByText('(you)')).toBeTruthy()
    expect(screen.queryByLabelText('Message Me Myself')).toBeNull()
  })

  it('filters online and by search, and selects or messages', () => {
    const { props } = mount()
    fireEvent.click(screen.getByRole('button', { name: /^Online/ }))
    expect(screen.queryByText('Asha Rao')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: /^Everyone/ }))
    fireEvent.change(screen.getByLabelText('Search members'), { target: { value: 'asha@' } })
    expect(screen.queryByText('Zara Khan')).toBeNull()
    fireEvent.click(screen.getByText('Asha Rao'))
    expect(props.onSelect).toHaveBeenCalledWith('a2')
    fireEvent.click(screen.getByLabelText('Message Asha Rao'))
    expect(props.onMessage).toHaveBeenCalledWith('a2')
    fireEvent.change(screen.getByLabelText('Search members'), { target: { value: 'nobody' } })
    expect(screen.getByText('No members match.')).toBeTruthy()
    fireEvent.click(screen.getByLabelText('Clear search'))
    expect(screen.getByText('Zara Khan')).toBeTruthy()
  })
})

describe('MemberProfile', () => {
  const meetings = [
    { id: 'x1', title: 'With Asha', startsAt: later(1), endsAt: later(2), createdBy: 'me', organiserName: 'Me', meetUrl: null, htmlLink: null, synced: false, attendees: [{ email: 'ASHA@x.co', response: 'needsAction' }] },
    { id: 'x2', title: 'Without Asha', startsAt: later(1), endsAt: later(2), createdBy: 'me', organiserName: 'Me', meetUrl: null, htmlLink: null, synced: false, attendees: [] },
  ]

  it('shows a teammate with ways to reach them and shared meetings', () => {
    const p = { member: members[1], me: 'me', meetings, onBack: vi.fn(), onMessage: vi.fn(), onSchedule: vi.fn(), onOpenMeeting: vi.fn() }
    render(<MemberProfile {...p} />)
    expect(screen.getByRole('heading', { name: 'Asha Rao' })).toBeTruthy()
    expect(screen.getByText('Admin')).toBeTruthy()
    expect(screen.getByText('Upcoming meetings together')).toBeTruthy()
    expect(screen.queryByText('Without Asha')).toBeNull()
    fireEvent.click(screen.getByText('With Asha'))
    expect(p.onOpenMeeting).toHaveBeenCalledWith('x1')
    fireEvent.click(screen.getByRole('button', { name: /Message/ }))
    expect(p.onMessage).toHaveBeenCalledWith('a2')
    fireEvent.click(screen.getByRole('button', { name: /Meeting/ }))
    expect(p.onSchedule).toHaveBeenCalledWith(members[1])
    expect(screen.getByRole('link', { name: /Email/ }).getAttribute('href')).toBe('mailto:asha@x.co')
  })

  it('shows your own profile without actions', () => {
    render(<MemberProfile member={members[2]} me="me" meetings={[]} onBack={() => {}} onMessage={() => {}} onSchedule={() => {}} onOpenMeeting={() => {}} />)
    expect(screen.getByText('Super admin')).toBeTruthy()
    expect(screen.getByText('Your upcoming meetings')).toBeTruthy()
    expect(screen.getByText('Nothing scheduled.')).toBeTruthy()
    expect(screen.queryByRole('button', { name: /Message/ })).toBeNull()
  })
})
