import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'

const h = vi.hoisted(() => ({ search: new URLSearchParams(), replace: vi.fn(), api: vi.fn() }))
vi.mock('next/navigation', () => ({
  useSearchParams: () => h.search,
  useRouter: () => ({ replace: h.replace }),
  usePathname: () => '/team-hub',
}))
vi.mock('@/components/admin/kit', () => ({
  TabActionsHost: ({ children }: any) => <div>{children}</div>,
  Tabs: ({ tabs, value, onChange }: any) => (
    <div>
      {tabs.map((t: any) => (
        <button key={t.id} aria-pressed={t.id === value} onClick={() => onChange(t.id)}>
          {t.label}
        </button>
      ))}
    </div>
  ),
  api: (...a: unknown[]) => h.api(...a),
}))
vi.mock('@/components/team-hub/TeamHubOverview', () => ({ default: (p: any) => <div>overview {p.apiBase}</div> }))
vi.mock('@/components/team-hub/TeamHubChat', () => ({ default: (p: any) => <div>chat {p.initialChannelId}</div> }))
vi.mock('@/components/team-hub/MeetingsPanel', () => ({ default: (p: any) => <div>meetings as {p.me}</div> }))
vi.mock('@/components/team-hub/MembersDirectory', () => ({ default: (p: any) => <button onClick={() => p.onOpenChat('c9')}>members</button> }))

import TeamHubClient, { viewFor } from '@controller/app/(controller)/controller/team-hub/TeamHubClient'
import { controllerTeamEvents } from '@controller/app/(controller)/controller/team-hub/team-events'

beforeEach(() => {
  h.search = new URLSearchParams()
  h.replace.mockReset()
  h.api.mockReset().mockResolvedValue({ ok: true, data: { me: 'u1' } })
})
afterEach(cleanup)

describe('TeamHubClient', () => {
  it('opens on the overview with the controller API base and reads who the caller is', async () => {
    render(<TeamHubClient />)
    expect(screen.getByText('overview /api/controller/team-hub')).toBeTruthy()
    await waitFor(() => expect(h.api).toHaveBeenCalledWith('/api/controller/team-hub/members'))
  })

  it('shows the tab named in ?tab= and falls back to the overview for junk', async () => {
    h.search = new URLSearchParams('tab=meetings')
    render(<TeamHubClient />)
    await waitFor(() => expect(screen.getByText('meetings as u1')).toBeTruthy())
    expect(viewFor(new URLSearchParams('tab=nope'))).toBe('overview')
  })

  it('switches tabs through the URL and opens a chat from the directory', () => {
    h.search = new URLSearchParams('tab=members')
    render(<TeamHubClient />)
    fireEvent.click(screen.getByText('members'))
    expect(h.replace).toHaveBeenCalledWith('/team-hub?tab=chat&channel=c9', { scroll: false })
    fireEvent.click(screen.getByText('Chat'))
    expect(h.replace).toHaveBeenLastCalledWith('/team-hub?tab=chat', { scroll: false })
  })
})

describe('controllerTeamEvents', () => {
  class FakeES {
    static OPEN = 1
    static CLOSED = 2
    static last: FakeES
    readyState = 0
    onopen: (() => void) | null = null
    onerror: (() => void) | null = null
    onmessage: ((e: { data: string }) => void) | null = null
    close = vi.fn(() => {
      this.readyState = 2
    })
    constructor(public url: string) {
      FakeES.last = this
    }
  }

  it('shares one stream, passes only team frames and closes with the last subscriber', () => {
    vi.stubGlobal('EventSource', FakeES)
    const a = vi.fn()
    const b = vi.fn()
    const status = vi.fn()
    const offA = controllerTeamEvents(a, status)
    const offB = controllerTeamEvents(b)
    const es = FakeES.last
    expect(es.url).toBe('/api/controller/team-hub/events')
    es.onopen?.()
    expect(status).toHaveBeenCalledWith('open')
    es.onmessage?.({ data: JSON.stringify({ kind: 'team', type: 'channel', channelId: 'c1' }) })
    es.onmessage?.({ data: JSON.stringify({ kind: 'session', type: 'hello' }) })
    es.onmessage?.({ data: 'not json' })
    expect(a).toHaveBeenCalledTimes(1)
    expect(b).toHaveBeenCalledWith({ kind: 'team', type: 'channel', channelId: 'c1' })
    offA()
    expect(es.close).not.toHaveBeenCalled()
    offB()
    expect(es.close).toHaveBeenCalled()
    vi.unstubAllGlobals()
  })
})
