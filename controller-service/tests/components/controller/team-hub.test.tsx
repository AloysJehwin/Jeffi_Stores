import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, render, screen } from '@testing-library/react'

const h = vi.hoisted(() => ({ search: new URLSearchParams(), replace: vi.fn(), props: null as any }))
vi.mock('next/navigation', () => ({
  useSearchParams: () => h.search,
  useRouter: () => ({ replace: h.replace }),
  usePathname: () => '/team-hub',
}))
vi.mock('@/components/team-hub/TeamHubApp', () => ({
  default: (p: any) => {
    h.props = p
    return <div>{`${p.view} ${p.apiBase} ${p.channelId ?? '-'}`}</div>
  },
}))

import TeamHubClient, { viewFor } from '@controller/app/(controller)/controller/team-hub/TeamHubClient'
import { controllerTeamEvents } from '@controller/app/(controller)/controller/team-hub/team-events'

beforeEach(() => {
  h.search = new URLSearchParams()
  h.replace.mockReset()
  h.props = null
})
afterEach(cleanup)

describe('TeamHubClient', () => {
  it('opens on chat with the controller API base and events', () => {
    render(<TeamHubClient />)
    expect(screen.getByText('chat /api/controller/team-hub -')).toBeTruthy()
    expect(h.props.events).toBe(controllerTeamEvents)
    expect(Object.values(h.props.features)).toEqual([false, false, false, false, false, false, false])
  })

  it('lets an administrator delete anyone\'s messages', () => {
    render(<TeamHubClient moderate />)
    expect(h.props.features).toMatchObject({ moderate: true, records: false })
  })

  it('reads ?tab= and ?channel=, and falls back to chat for junk', () => {
    h.search = new URLSearchParams('tab=chat&channel=c9')
    render(<TeamHubClient />)
    expect(screen.getByText('chat /api/controller/team-hub c9')).toBeTruthy()
    cleanup()
    h.search = new URLSearchParams('tab=meetings&channel=c9')
    render(<TeamHubClient />)
    expect(screen.getByText('meetings /api/controller/team-hub -')).toBeTruthy()
    expect(viewFor(new URLSearchParams('tab=nope'))).toBe('chat')
    expect(viewFor(new URLSearchParams('tab=overview'))).toBe('chat')
  })

  it('moves the URL when the app navigates', () => {
    h.search = new URLSearchParams('tab=members')
    render(<TeamHubClient />)
    act(() => h.props.onNavigate('chat', 'c9'))
    expect(h.replace).toHaveBeenCalledWith('/team-hub?tab=chat&channel=c9', { scroll: false })
    act(() => h.props.onNavigate('chat', null))
    expect(h.replace).toHaveBeenLastCalledWith('/team-hub?tab=chat', { scroll: false })
    act(() => h.props.onNavigate('meetings', 'c9'))
    expect(h.replace).toHaveBeenLastCalledWith('/team-hub?tab=meetings', { scroll: false })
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
