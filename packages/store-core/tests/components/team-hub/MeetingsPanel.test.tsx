import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react'
vi.mock('@/components/admin/kit/toast', async orig => ({ ...(await orig<any>()), useActionToast: () => (globalThis as any).__toast }))
import { toastStub, fakeEvents, stubFetch } from './_setup'
beforeEach(() => { (globalThis as any).__toast = toastStub; vi.clearAllMocks() })
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

import MeetingsPanel from '@/components/team-hub/MeetingsPanel'

const google = { connected: true, email: 'me@x.co', calendar: true, gmail: true, connectedAt: 't', lastError: null }
const meeting = (id: string, over: any = {}) => ({ id, title: 'Sync ' + id, startsAt: '2026-12-20T10:00:00Z', endsAt: '2026-12-20T10:30:00Z', createdBy: 'me', organiserName: 'Me', meetUrl: 'https://meet.google.com/x', htmlLink: null, synced: true, attendees: [{ email: 'a@b.co', response: 'needsAction' }], ...over })

describe('MeetingsPanel', () => {
  it('lists meetings with Join links, Google state and the member\'s own calendar', async () => {
    stubFetch([['GET /api/t/meetings', { meetings: [meeting('1'), meeting('2', { createdBy: 'other', synced: false, meetUrl: null })], calendar: [{ id: 'e', title: 'Dentist', start: '2026-12-21T09:00:00Z', meetUrl: null }], google, googleConfigured: true }]])
    render(<MeetingsPanel apiBase="/api/t" events={fakeEvents().events} me="me" />)
    expect(await screen.findByText('Sync 1')).toBeTruthy()
    expect(screen.getByText('On Google Calendar')).toBeTruthy()
    expect(screen.getByText('Saved here')).toBeTruthy()
    expect(screen.getByText('Dentist')).toBeTruthy()
    expect(screen.getAllByRole('link', { name: 'Join' })).toHaveLength(1)
    expect(screen.getAllByRole('button', { name: /^Cancel / })).toHaveLength(1)
  })

  it('cancels a meeting the caller organises and reloads', async () => {
    const calls = stubFetch([['DELETE /api/t/meetings/1', { ok: true }], ['GET /api/t/meetings', { meetings: [meeting('1')], calendar: [], google, googleConfigured: true }]])
    render(<MeetingsPanel apiBase="/api/t" events={fakeEvents().events} me="me" />)
    fireEvent.click(await screen.findByRole('button', { name: 'Cancel Sync 1' }))
    await waitFor(() => expect(toastStub.success).toHaveBeenCalledWith('Meeting cancelled'))
    expect(calls.filter(c => c.method === 'GET').length).toBe(2)
  })

  it('opens the inline form and reloads on a meeting frame', async () => {
    const calls = stubFetch([['GET /api/t/meetings', { meetings: [], calendar: [], google, googleConfigured: true }], ['GET /api/t/members', { members: [], me: 'me' }]])
    const ev = fakeEvents()
    render(<MeetingsPanel apiBase="/api/t" events={ev.events} me="me" />)
    await screen.findByText('Nothing scheduled.')
    fireEvent.click(screen.getByRole('button', { name: 'New meeting' }))
    expect(screen.getByLabelText('Title')).toBeTruthy()
    ev.emit({ type: 'meeting', meetingId: 'm' })
    await waitFor(() => expect(calls.filter(c => c.url.endsWith('/meetings')).length).toBe(2))
  })
})
