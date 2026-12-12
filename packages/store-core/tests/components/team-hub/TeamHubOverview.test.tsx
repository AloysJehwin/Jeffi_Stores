import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react'
vi.mock('@/components/admin/kit/toast', async orig => ({ ...(await orig<any>()), useActionToast: () => (globalThis as any).__toast }))
import { toastStub, fakeEvents, stubFetch } from './_setup'
beforeEach(() => { (globalThis as any).__toast = toastStub; vi.clearAllMocks() })
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

import TeamHubOverview from '@/components/team-hub/TeamHubOverview'

const data = { online: 2, members: 5, unread: 7, channels: 3, upcomingMeetings: 1, busiest: [{ name: 'Asha', messages: 12 }], nextMeetings: [{ id: 'm1', title: 'Standup', startsAt: '2026-12-20T10:00:00Z', meetUrl: null }] }

describe('TeamHubOverview', () => {
  it('shows the KPIs, next meetings and the busiest members', async () => {
    stubFetch([['GET /api/t/overview', data]])
    render(<TeamHubOverview apiBase="/api/t" events={fakeEvents().events} />)
    expect(await screen.findByText('2 / 5')).toBeTruthy()
    expect(screen.getByText('Standup')).toBeTruthy()
    expect(screen.getByText('Asha')).toBeTruthy()
  })

  it('refetches on a message frame and shows an error when it fails', async () => {
    const calls = stubFetch([['GET /api/t/overview', data]])
    const ev = fakeEvents()
    render(<TeamHubOverview apiBase="/api/t" events={ev.events} />)
    await screen.findByText('2 / 5')
    ev.emit({ type: 'message', channelId: 'c1' })
    await waitFor(() => expect(calls.length).toBe(2))
    cleanup()
    stubFetch([['GET', { error: 'Something went wrong' }, 500]])
    render(<TeamHubOverview apiBase="/api/t" events={fakeEvents().events} />)
    expect((await screen.findByRole('alert')).textContent).toBe('Something went wrong')
  })
})
