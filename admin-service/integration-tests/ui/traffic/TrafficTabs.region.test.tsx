import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'

let region: Record<string, unknown> | undefined
vi.mock('@/contexts/StoreConfigContext', async importOriginal => {
  const actual = await importOriginal<typeof import('@/contexts/StoreConfigContext')>()
  return { ...actual, useStoreConfig: () => ({ ...actual.useStoreConfig(), region }) }
})
const GERMANY = { country: 'DE', currency: 'EUR', timeZone: 'Europe/Berlin', taxRegime: 'none', fyStartMonth: 1, isIndia: false }

import AudienceTab from '@admin/app/(admin)/admin/traffic/_components/AudienceTab'
import BehaviourTab from '@admin/app/(admin)/admin/traffic/_components/BehaviourTab'
import RealtimeTab from '@admin/app/(admin)/admin/traffic/_components/RealtimeTab'
import TrafficTabLoading from '@admin/app/(admin)/admin/traffic/_components/TrafficLoading'

const period = { from: '2026-12-01', to: '2026-12-24', bucket: 'day' }
const share = [{ key: 'Desktop', sessions: 3, share: 1, convertedSessions: 1, bounces: 0 }]
const audience = (states: unknown[]) =>
  ({ period, devices: share, browsers: share, os: share, newReturning: [], loggedIn: [], states, cities: [{ key: 'Pune', orders: 2, revenue: 1250 }] }) as any
const behaviour = { period, pages: [{ path: '/', views: 4, sessions: 4, entries: 4, exits: 1 }], landing: [{ path: '/', sessions: 4, bounces: 1, convertedSessions: 1, revenue: 1250 }], pageTypes: [], depth: [], heatmap: [{ dow: 1, hour: 9, views: 4 }] } as any
const realtime = {
  at: '2026-12-24T18:05:00Z', activeSessions: 0, pageviews: 0, perMinute: [], pages: [], sources: [], sessions: [],
  orders: [{ id: 'o1', orderNumber: 'ORD-1', total: 1250, status: 'confirmed', source: 'online', createdAt: '2026-12-24T17:45:00Z' }],
} as any
const text = () => document.body.textContent ?? ''

describe('traffic tabs by the store region', () => {
  beforeEach(() => {
    region = undefined
  })

  it('an Indian store reads rupees, Indian time and the states card', () => {
    const a = render(<AudienceTab data={audience([])} />)
    expect(screen.getByText('Top states (from orders)')).toBeInTheDocument()
    expect(text()).toContain('₹1,250')
    a.unmount()
    const b = render(<BehaviourTab data={behaviour} />)
    expect(screen.getByText('Page views by weekday and hour (IST)')).toBeInTheDocument()
    b.unmount()
    render(<RealtimeTab data={realtime} />)
    expect(text()).toMatch(/11:15/)
  })

  it('a German store reads euros and Berlin time, without "IST" or an empty states card', () => {
    region = GERMANY
    const a = render(<AudienceTab data={audience([])} />)
    expect(screen.queryByText('Top states (from orders)')).not.toBeInTheDocument()
    expect(text()).toContain('€1,250')
    a.unmount()
    const b = render(<BehaviourTab data={behaviour} />)
    expect(screen.getByText('Page views by weekday and hour')).toBeInTheDocument()
    expect(text()).toContain('€1,250')
    b.unmount()
    const c = render(<RealtimeTab data={realtime} />)
    expect(text()).toMatch(/18:45/)
    expect(text()).not.toContain('₹')
    c.unmount()
    render(<TrafficTabLoading tab="behaviour" />)
    expect(text()).not.toContain('IST')
  })
})
