import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, within } from '@testing-library/react'

vi.mock('next/link', () => ({ default: ({ href, children, ...r }: any) => <a href={href} {...r}>{children}</a> }))
let region: Record<string, unknown> | undefined
vi.mock('@/contexts/StoreConfigContext', async importOriginal => {
  const actual = await importOriginal<typeof import('@/contexts/StoreConfigContext')>()
  return { ...actual, useStoreConfig: () => ({ ...actual.useStoreConfig(), region }) }
})
const GERMANY = { country: 'DE', currency: 'EUR', timeZone: 'Europe/Berlin', taxRegime: 'none', fyStartMonth: 1, isIndia: false }
const USA = { country: 'US', currency: 'USD', timeZone: 'America/New_York', taxRegime: 'none', fyStartMonth: 1, isIndia: false }

import GrowthInsights from '@admin/app/(admin)/admin/dashboard/_components/GrowthInsights'
import OrdersOverviewSkeleton from '@admin/app/(admin)/admin/orders/_components/OrdersOverviewSkeleton'
import CustomersOverviewSkeleton from '@admin/app/(admin)/admin/customers/_components/CustomersOverviewSkeleton'
import { GeographyCard } from '@admin/app/(admin)/admin/crm/_board/Acquisition'
import AudienceTab from '@admin/app/(admin)/admin/traffic/_components/AudienceTab'
import TrafficTabLoading from '@admin/app/(admin)/admin/traffic/_components/TrafficLoading'

const zeros = (keys: string) => Object.fromEntries(keys.split(' ').map(k => [k, 0]))
const growth = (): any => ({
  customerSplit: { newCustomers: 2, returningCustomers: 1 },
  insights: {
    conversion: { ...zeros('sessions sessionsPrev productViews productViewsPrev paidOrders paidOrdersPrev'), rate: null, ratePrev: null, ratePct: null },
    engagement: { ...zeros('signups signupsPrev'), signupsPct: null },
    promotions: { ...zeros('discountTotal discountedOrders couponUses couponDiscount'), discountPctOfRevenue: null, topCoupons: [] },
    carts: zeros('activeCarts cartValue abandonedCarts abandonedValue savedForLater'),
    health: { ...zeros('healthy rising high'), avgScore: null },
    cash: zeros('gstCollected shippingCharged shippingCost shippedViaDelhivery codFees cashSales cashSalesValue expenses overdueBillsAmount openQuotes openQuotesValue openPos openPosValue'),
    attention: zeros('overdueBills pendingRfqs'),
    byHour: Array(24).fill(0),
    trafficByHour: Array(24).fill(0),
    bySource: [{ source: 'online', orders: 3, revenue: 120 }],
    topStates: [{ state: 'Maharashtra', orders: 2, revenue: 90 }],
    topCities: [{ city: 'Berlin', orders: 2, revenue: 90 }, { city: 'München', orders: 1, revenue: 30 }],
  },
})
const geo = (name: string) => ({ name, customers: 2, revenue: 90 }) as any
const share = [{ key: 'Desktop', sessions: 3, share: 1, convertedSessions: 1, bounces: 0 }]
const audience: any = {
  period: { from: '2026-12-01', to: '2026-12-24', bucket: 'day' },
  devices: share, browsers: share, os: share, newReturning: [], loggedIn: [],
  states: [{ key: 'Bayern', orders: 1, revenue: 30 }],
  cities: [{ key: 'Berlin', orders: 2, revenue: 90 }],
}
const text = () => document.body.textContent ?? ''

describe('top places by the store country', () => {
  beforeEach(() => {
    region = undefined
  })

  it('the dashboard ranks shipping states in India and towns in Germany', () => {
    const a = render(<GrowthInsights data={growth()} host="" />)
    expect(screen.getByText('Top shipping states')).toBeInTheDocument()
    expect(text()).toContain('Maharashtra')
    a.unmount()
    region = GERMANY
    render(<GrowthInsights data={growth()} host="" />)
    expect(screen.queryByText('Top shipping states')).not.toBeInTheDocument()
    expect(screen.getByText('Top cities')).toBeInTheDocument()
    expect(text()).toContain('München')
    expect(text()).not.toContain('Maharashtra')
  })

  it('the overview skeletons name towns where addresses name no state', () => {
    const a = render(<OrdersOverviewSkeleton />)
    expect(screen.getByText('Top states')).toBeInTheDocument()
    expect(screen.getByText('State')).toBeInTheDocument()
    a.unmount()
    const b = render(<OrdersOverviewSkeleton india={false} byTown />)
    expect(screen.getByText('Top cities')).toBeInTheDocument()
    expect(screen.getByText('City')).toBeInTheDocument()
    expect(screen.queryByText('Top states')).not.toBeInTheDocument()
    b.unmount()
    const c = render(<CustomersOverviewSkeleton />)
    expect(screen.getByText('Top states')).toBeInTheDocument()
    c.unmount()
    render(<CustomersOverviewSkeleton byTown />)
    expect(screen.getByText('Top cities')).toBeInTheDocument()
  })

  it("the CRM geography card offers states and cities, and only towns where addresses name no state", () => {
    const a = render(<GeographyCard states={[geo('Maharashtra')]} cities={[geo('Pune')]} />)
    expect(screen.getByRole('radio', { name: 'States' })).toBeInTheDocument()
    expect(text()).toContain('Maharashtra')
    a.unmount()
    region = GERMANY
    render(<GeographyCard states={[geo('Bayern')]} cities={[geo('Berlin')]} />)
    expect(screen.queryByRole('radio', { name: 'States' })).not.toBeInTheDocument()
    expect(text()).toContain('Berlin')
    expect(text()).not.toContain('Bayern')
  })

  it('the traffic audience keeps a states card where addresses name one', () => {
    region = USA
    const a = render(<AudienceTab data={audience} />)
    expect(screen.getByText('Top states (from orders)')).toBeInTheDocument()
    a.unmount()
    region = GERMANY
    const b = render(<AudienceTab data={audience} />)
    expect(screen.queryByText('Top states (from orders)')).not.toBeInTheDocument()
    expect(within(document.body).getByText('Top cities (from orders)')).toBeInTheDocument()
    b.unmount()
    render(<TrafficTabLoading tab="audience" />)
    expect(text()).not.toContain('Top states')
    expect(text()).toContain('Top cities (from orders)')
  })
})
