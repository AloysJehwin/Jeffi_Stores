import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react'
import { TabActionsHost, Tabs } from '@/components/admin/kit/core'
import { presetRange } from '@/lib/overview/period'
import TeamActivityClient from '@controller/app/(controller)/controller/team/TeamActivityClient'

const members = [
  { id: 'u1', email: 'dev@x.test', name: 'Dev Dana' },
  { id: 'u2', email: 'ops@x.test', name: null },
]
const row = (o: any) => ({ id: 'e1', user_id: 'u1', user_email: 'dev@x.test', user_name: 'Dev Dana', system: 'github', occurred_at: '2026-11-20T10:30:00.000Z', actor: 'octo', action: 'PushEvent', target: 'Jeffi-ERP/app', summary: 'Pushed 2 commits to main', source_ip: null, ...o })
const sources = [{ system: 'github', source: 'Jeffi-ERP/app', last_event_at: null, last_run_at: '2026-11-20T10:40:00.000Z', last_error: null }, { system: 'aws', source: 'us-east-1:dev', last_event_at: null, last_run_at: null, last_error: 'CloudTrail denied' }]

let fetchMock: ReturnType<typeof vi.fn>
let observed: (() => void) | null
const ok = (d: any) => ({ ok: true, json: async () => d })

beforeEach(() => {
  observed = null
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      constructor(cb: (e: any[]) => void) {
        observed = () => cb([{ isIntersecting: true }])
      }
      observe() {}
      disconnect() {}
    }
  )
  fetchMock = vi.fn(async (url: string) => {
    if (url.includes('cursor=c1')) return ok({ events: [row({ id: 'e3', summary: 'Second page event', occurred_at: '2026-11-19T09:00:00.000Z' })], nextCursor: null, sources })
    return ok({ events: [row({}), row({ id: 'e2', system: 'aws', summary: 'ConsoleLogin (signin)', target: null, source_ip: '9.9.9.9', occurred_at: '2026-11-20T08:00:00.000Z' })], nextCursor: 'c1', sources })
  })
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => vi.unstubAllGlobals())

describe('TeamActivityClient', () => {
  it('renders rows with member, summary, target and source IP, and the source strip', async () => {
    render(<TeamActivityClient members={members} initialMember={null} />)
    expect(await screen.findByText('Pushed 2 commits to main')).toBeInTheDocument()
    expect(screen.getByText('ConsoleLogin (signin)')).toBeInTheDocument()
    expect(screen.getByText(/9\.9\.9\.9/)).toBeInTheDocument()
    expect(screen.getByText('Jeffi-ERP/app')).toBeInTheDocument()
    expect(screen.getAllByText('Dev Dana').length).toBeGreaterThan(0)
    expect(screen.getByText(/CloudTrail denied/)).toBeInTheDocument()
    const first = fetchMock.mock.calls[0][0] as string
    expect(first).toContain('/api/controller/team/activity?')
    expect(first).toContain('from=')
    expect(first).not.toContain('page=')
  })

  it('changes the request when the system filter changes', async () => {
    render(<TeamActivityClient members={members} initialMember={null} />)
    await screen.findByText('Pushed 2 commits to main')
    fireEvent.click(screen.getByRole('button', { name: 'AWS' }))
    await waitFor(() => expect(fetchMock.mock.calls.some(c => (c[0] as string).includes('system=aws'))).toBe(true))
  })

  it('has its period on the tab line, and asks for the whole days in India', async () => {
    render(
      <TabActionsHost>
        <Tabs tabs={[{ id: 'activity', label: 'Activity' }]} value="activity" onChange={() => {}} />
        <TeamActivityClient members={members} initialMember={null} />
      </TabActionsHost>
    )
    await screen.findByText('Pushed 2 commits to main')
    const week = screen.getByRole('button', { name: '7 days' })
    expect(week.closest('[data-tab-tools]')).not.toBeNull()
    fireEvent.click(week)
    const { from } = presetRange('7d')
    await waitFor(() => expect(new URL(fetchMock.mock.lastCall![0], 'http://x').searchParams.get('from')).toBe(new Date(`${from}T00:00:00+05:30`).toISOString()))
  })

  it('preselects the initial member', async () => {
    render(<TeamActivityClient members={members} initialMember="u2" />)
    await waitFor(() => expect(fetchMock).toHaveBeenCalled())
    expect(fetchMock.mock.calls[0][0]).toContain('userId=u2')
  })

  it('loads the next page when the sentinel scrolls into view', async () => {
    render(<TeamActivityClient members={members} initialMember={null} />)
    await screen.findByText('Pushed 2 commits to main')
    await waitFor(() => expect(observed).not.toBeNull())
    await act(async () => observed!())
    expect(await screen.findByText('Second page event')).toBeInTheDocument()
    expect(fetchMock.mock.calls.some(c => (c[0] as string).includes('cursor=c1'))).toBe(true)
    expect(screen.getByText('Pushed 2 commits to main')).toBeInTheDocument()
  })

  it('shows the empty state', async () => {
    fetchMock.mockImplementation(async () => ok({ events: [], nextCursor: null, sources: [] }))
    render(<TeamActivityClient members={members} initialMember={null} />)
    expect(await screen.findByText('No activity')).toBeInTheDocument()
    expect(screen.getByText(/every 30 minutes/)).toBeInTheDocument()
  })

  it('shows an error with Retry', async () => {
    fetchMock.mockImplementation(async () => ({ ok: false, json: async () => ({ error: 'Nope' }) }))
    render(<TeamActivityClient members={members} initialMember={null} />)
    expect(await screen.findByText('Nope')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument()
  })
})
