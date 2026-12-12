import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/controller-auth/gate', () => ({ requireController: vi.fn() }))
vi.mock('@controller/lib/team-hub', () => ({ createMeeting: vi.fn(), listMeetings: vi.fn(), googleUpcoming: vi.fn(), googleStatus: vi.fn() }))
vi.mock('@/lib/google/oauth', () => ({ googleConfigured: vi.fn(() => true) }))

import { GET, POST } from '@controller/app/api/(controller)/controller/team-hub/meetings/route'
import { requireController } from '@/lib/controller-auth/gate'
import { createMeeting, listMeetings, googleUpcoming } from '@controller/lib/team-hub'
import { googleStatus } from '@controller/lib/team-hub'

const req = (url: string, init?: { method?: string; body?: unknown }) =>
  new NextRequest(`http://localhost/api/controller/team-hub/${url}`, { method: init?.method ?? 'GET', ...(init?.body !== undefined ? { body: JSON.stringify(init.body), headers: { 'content-type': 'application/json' } } : {}) })
const ctx = { params: Promise.resolve({ id: 'c1' }) }
const U = '11111111-1111-4111-8111-111111111111'

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(requireController).mockResolvedValue({ userId: 'a1', role: 'manager' } as any)
})
const BODY = { title: 'Sync', startsAt: '2026-12-20T10:00:00.000Z', endsAt: '2026-12-20T10:30:00.000Z' }

describe('team-hub/meetings', () => {
  it('GET is gated on collab:read', async () => {
    vi.mocked(requireController).mockResolvedValue(NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 }))
    const res = await GET(req('meetings'))
    expect(res.status).toBe(403)
    expect(requireController).toHaveBeenCalledWith(expect.anything(), 'collab:read')
    expect(listMeetings).not.toHaveBeenCalled()
  })

  it('POST is gated on collab:write', async () => {
    vi.mocked(requireController).mockResolvedValue(NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 }))
    const res = await POST(req('meetings', { method: 'POST', body: BODY }))
    expect(res.status).toBe(403)
    expect(requireController).toHaveBeenCalledWith(expect.anything(), 'collab:write')
    expect(createMeeting).not.toHaveBeenCalled()
  })

  it('lists meetings and, when Calendar is connected, the Google upcoming events', async () => {
    vi.mocked(listMeetings).mockResolvedValue([{ id: 'm1' }] as any)
    vi.mocked(googleStatus).mockResolvedValue({ connected: true, calendar: true } as any)
    vi.mocked(googleUpcoming).mockResolvedValue([{ id: 'e1' }] as any)
    const j = await (await GET(req('meetings'))).json()
    expect(j).toMatchObject({ meetings: [{ id: 'm1' }], calendar: [{ id: 'e1' }], googleConfigured: true })
  })

  it('skips Google Calendar for past meetings or when not connected', async () => {
    vi.mocked(listMeetings).mockResolvedValue([])
    vi.mocked(googleStatus).mockResolvedValue({ connected: false, calendar: false } as any)
    await GET(req('meetings?past=1'))
    expect(googleUpcoming).not.toHaveBeenCalled()
    expect(listMeetings).toHaveBeenCalledWith('a1', { past: true })
  })

  it('creates a meeting (201)', async () => {
    vi.mocked(createMeeting).mockResolvedValue({ id: 'm1' } as any)
    const res = await POST(req('meetings', { method: 'POST', body: BODY }))
    expect(res.status).toBe(201)
    expect(createMeeting).toHaveBeenCalledWith('a1', BODY)
  })

  it('400s without a title or a real timestamp', async () => {
    expect((await POST(req('meetings', { method: 'POST', body: { ...BODY, title: '' } }))).status).toBe(400)
    expect((await POST(req('meetings', { method: 'POST', body: { ...BODY, startsAt: 'tomorrow' } }))).status).toBe(400)
  })
})
