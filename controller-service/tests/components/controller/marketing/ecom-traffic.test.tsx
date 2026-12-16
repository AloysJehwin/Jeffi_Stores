import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen, waitFor } from '@testing-library/react'

const nav = vi.hoisted(() => ({ search: '' }))
vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(nav.search),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => '/marketing/traffic',
}))

import TrafficClient from '@controller/app/(controller)/controller/marketing/traffic/TrafficClient'
import OverviewTab from '@controller/app/(controller)/controller/marketing/traffic/_components/OverviewTab'
import AcquisitionTab from '@controller/app/(controller)/controller/marketing/traffic/_components/AcquisitionTab'
import BehaviourTab from '@controller/app/(controller)/controller/marketing/traffic/_components/BehaviourTab'
import FunnelTab from '@controller/app/(controller)/controller/marketing/traffic/_components/FunnelTab'
import AudienceTab from '@controller/app/(controller)/controller/marketing/traffic/_components/AudienceTab'
import RealtimeTab from '@controller/app/(controller)/controller/marketing/traffic/_components/RealtimeTab'
import TrafficTabLoading from '@controller/app/(controller)/controller/marketing/traffic/_components/TrafficLoading'
import { ECOM_TRAFFIC_TABS } from '@controller/lib/marketing/ecom-traffic/types'

const period = { from: '2026-11-01', to: '2026-11-07', prevFrom: '2026-10-25', prevTo: '2026-10-31', bucket: 'day' as const }
const totals = { visitors: 8, sessions: 10, newVisitors: 6, pageviews: 25, engagedSessions: 5, engagedMs: 100_000, scrollSum: 500, signups: 2, applied: 1, checkouts: 1, subscribers: 1 }
const zero = { ...Object.fromEntries(Object.keys(totals).map(k => [k, 0])) } as typeof totals
const channel = { channel: 'paid_search', label: 'Paid search', paid: true, sessions: 10, newVisitors: 6, signups: 2, subscribers: 1 }
const share = [{ key: 'Mobile', sessions: 10, signups: 2 }]

const fetchMock = vi.fn()
beforeEach(() => {
  nav.search = ''
  fetchMock.mockReset()
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('TrafficClient', () => {
  it('loads the tab for the period and shows it', async () => {
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ tab: 'overview', period, current: zero, previous: zero, trend: [], topSources: [], topReferrers: [], topPages: [], attention: [] }) })
    render(<TrafficClient />)
    expect(String(fetchMock.mock.calls[0][0])).toMatch(/^\/api\/controller\/marketing\/traffic\?tab=overview&from=\d{4}-\d{2}-\d{2}&to=/)
    expect(await screen.findByText(/No visits yet/)).toBeTruthy()
  })

  it('reads real-time without a period, and says when a tab failed', async () => {
    nav.search = 'tab=realtime'
    fetchMock.mockResolvedValue({ ok: false, json: async () => ({ error: 'Failed to load analytics' }) })
    render(<TrafficClient />)
    expect(String(fetchMock.mock.calls[0][0])).toBe('/api/controller/marketing/traffic?tab=realtime')
    await waitFor(() => expect(screen.getByText('Failed to load analytics')).toBeTruthy())
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy()
  })
})

describe('tabs', () => {
  it('overview words the needs-attention items from their key', () => {
    render(
      <OverviewTab
        data={{
          period,
          current: totals,
          previous: totals,
          trend: [{ bucket: '2026-11-01', sessions: 10, pageviews: 25, signups: 2 }],
          topSources: [channel],
          topReferrers: [{ key: 'news.example', sessions: 4, signups: 1, subscribers: 0 }],
          topPages: [{ path: '/pricing', views: 9, sessions: 7 }],
          attention: [{ key: 'paid-no-signups-paid_search', severity: 'warning', title: 'fallback', params: { channel: 'Paid search', sessions: 25 } }],
        }}
      />
    )
    expect(screen.getByText('Paid search brought 25 visits and no sign-ups')).toBeTruthy()
    expect(screen.getByText('/pricing')).toBeTruthy()
  })

  it('acquisition lists channels and drills', () => {
    render(
      <AcquisitionTab
        data={{
          period,
          channels: [channel],
          previousChannels: [],
          sourceMedium: [{ key: 'google / cpc', sessions: 10, signups: 2, subscribers: 1 }],
          campaigns: [],
          terms: [],
          contents: [],
          referrers: [],
          paidTrend: [{ bucket: '2026-11-01', paid: 10, organic: 0 }],
          totals: { sessions: 10, signups: 2, subscribers: 1, taggedSessions: 10 },
        }}
      />
    )
    expect(screen.getAllByText('Paid search').length).toBeGreaterThan(0)
    expect(screen.getByText('google / cpc')).toBeTruthy()
  })

  it('behaviour shows landing pages', () => {
    render(
      <BehaviourTab
        data={{ period, scroll: [{ bucket: '0-24', sessions: 3 }], engagement: [{ bucket: '<10s', sessions: 3 }], landing: [{ path: '/signup', sessions: 3, engaged: 1, signups: 1 }], pages: [{ path: '/signup', views: 4, sessions: 3 }], heatmap: [] }}
      />
    )
    expect(screen.getAllByText('/signup').length).toBeGreaterThan(0)
  })

  it('funnel shows the five steps', () => {
    const steps = ['sessions', 'signup', 'applied', 'checkout', 'paid'].map((key, i) => ({ key, label: key, count: 10 - i * 2, prevCount: 5, stepRate: i ? 0.8 : null, prevStepRate: i ? 0.5 : null, overallRate: (10 - i * 2) / 10, dropOff: i ? 2 : 0 }))
    render(<FunnelTab data={{ period, steps, byDevice: [{ key: 'Mobile', sessions: 10, signup: 2, applied: 1, checkout: 1, paid: 1 }], byChannel: [], abandoned: 0 }} />)
    expect(screen.getAllByText('Applied for a store').length).toBeGreaterThan(0)
    expect(screen.getAllByText('Paid').length).toBeGreaterThan(0)
  })

  it('audience shows shares by device', () => {
    const none: never[] = []
    render(<AudienceTab data={{ period, devices: share, browsers: share, os: share, newReturning: none, countries: [{ key: 'IN', sessions: 10, signups: 2 }], regions: none, cities: none, timezones: none, languages: none, screens: none, networks: none }} />)
    expect(screen.getAllByText('India').length).toBeGreaterThan(0)
  })

  it('real-time shows visitors now', () => {
    const at = '2026-11-01T10:00:00.000Z'
    render(
      <RealtimeTab
        data={{
          at,
          activeSessions: 1,
          pageviews: 2,
          perMinute: [{ minute: '15:30', views: 2 }],
          sessions: [{ sessionId: 's1', path: '/signup', source: 'Direct', channel: 'Direct', device: 'Mobile', country: 'IN', pageviews: 2, scroll: 40, signedUp: true, subscribed: false, lastSeen: at, startedAt: at }],
          sources: [{ key: 'Direct', sessions: 1 }],
          events: [{ type: 'signup', path: '/signup', at }],
        }}
      />
    )
    expect(screen.getByText('Visitors now')).toBeTruthy()
    expect(screen.getAllByText('Signed up').length).toBeGreaterThan(0)
  })

  it('has a loading shape for every tab', () => {
    for (const tab of ECOM_TRAFFIC_TABS) {
      const { container, unmount } = render(<TrafficTabLoading tab={tab} />)
      expect(container.firstChild).toBeTruthy()
      unmount()
    }
  })
})
