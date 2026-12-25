import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'

vi.mock('@/components/admin/kit', () => ({ useActionToast: () => ({ result: vi.fn() }) }))
vi.mock('@/components/admin/social/loading-parts', () => ({ InsightsLoading: () => <div>loading</div> }))
const apiMock = vi.fn()
vi.mock('@/components/admin/channels/ui', () => ({
  api: (...a: any[]) => apiMock(...a),
  btnGhost: '',
  count: (n: number) => String(n),
  money: (n: number) => `Rs${n}`,
  when: (v: string) => v,
  Kpi: ({ label, value }: any) => <div>{label}:{value}</div>,
  KpiGrid: ({ children }: any) => <div>{children}</div>,
  Section: ({ title, children }: any) => (
    <section>
      <h3>{title}</h3>
      {children}
    </section>
  ),
  Table: ({ cols }: any) => <div>{cols.map((c: any) => <span key={c.key}>col:{c.label}</span>)}</div>,
}))

import Insights from '@/components/admin/social/Insights'
import { SocialSurfaceProvider } from '@/components/admin/social/surface-context'

const totals = { posts: 3, impressions: 100, reach: 80, engagement: 9, clicks: 4, orders: 2, revenue: 500 }

beforeEach(() => {
  apiMock.mockResolvedValue({ ok: true, data: { totals, byNetwork: [], top: [] } })
})

describe('Insights', () => {
  it('store: shows the revenue KPI and the orders and revenue columns', async () => {
    render(<Insights onSynced={vi.fn()} />)
    expect(await screen.findByText('Revenue:Rs500')).toBeInTheDocument()
    expect(screen.getByText('col:Orders')).toBeInTheDocument()
    expect(apiMock).toHaveBeenCalledWith('/api/admin/social/insights?days=30')
  })

  it('ecom: hides revenue and orders', async () => {
    render(
      <SocialSurfaceProvider surface={{ kind: 'ecom', services: [] }}>
        <Insights onSynced={vi.fn()} />
      </SocialSurfaceProvider>
    )
    expect(await screen.findByText('Impressions:100')).toBeInTheDocument()
    expect(screen.queryByText(/^Revenue:/)).not.toBeInTheDocument()
    expect(screen.queryByText('col:Orders')).not.toBeInTheDocument()
    expect(screen.queryByText('col:Revenue')).not.toBeInTheDocument()
    // The console keeps no arrangement of the tiles.
    expect(screen.queryByRole('button', { name: 'Customise' })).not.toBeInTheDocument()
  })
})
