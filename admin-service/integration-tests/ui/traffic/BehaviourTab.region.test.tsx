import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'

let region: Record<string, unknown> | undefined
vi.mock('@/contexts/StoreConfigContext', async importOriginal => {
  const actual = await importOriginal<typeof import('@/contexts/StoreConfigContext')>()
  return { ...actual, useStoreConfig: () => ({ ...actual.useStoreConfig(), region }) }
})
vi.mock('@/components/admin/widgets/WidgetArea', () => ({ WidgetArea: ({ children }: any) => <>{children}</> }))
vi.mock('@/components/admin/traffic/charts', async importOriginal => ({ ...(await importOriginal<any>()), Donut: () => null, HBars: () => null, Heatmap: () => null }))

import { money } from '@/components/admin/kit'
import BehaviourTab from '@admin/app/(admin)/admin/traffic/_components/BehaviourTab'

const GERMANY = { country: 'DE', currency: 'EUR', timeZone: 'Europe/Berlin', taxRegime: 'none', fyStartMonth: 1, isIndia: false }

const data = {
  pages: [{ path: '/p/drill', views: 1200, sessions: 900, entries: 400, exits: 300 }],
  landing: [{ path: '/p/drill', sessions: 400, bounces: 100, convertedSessions: 20, revenue: 123456 }],
  pageTypes: [],
  depth: [],
  heatmap: [],
} as any

describe('BehaviourTab by store region', () => {
  beforeEach(() => {
    region = undefined
  })

  it("keeps India's amounts and the IST heatmap title for an Indian store", () => {
    render(<BehaviourTab data={data} />)
    expect(screen.getAllByText(money(123456)).length).toBeGreaterThan(0)
    expect(screen.getByText('Page views by weekday and hour (IST)')).toBeInTheDocument()
  })

  it("shows a German store's euros and its own clock", () => {
    region = GERMANY
    render(<BehaviourTab data={data} />)
    expect(screen.getAllByText(/€\s?123,456/).length).toBeGreaterThan(0)
    expect(screen.getByText('Page views by weekday and hour (store time)')).toBeInTheDocument()
    expect(screen.queryByText(/\(IST\)/)).toBeNull()
  })
})
