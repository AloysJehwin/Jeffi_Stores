import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { mockReducedMotion } from '../../../../infra/shared/store-core/integration-tests/ui/admin-dashboard/fixtures'

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => '/x',
  useSearchParams: () => new URLSearchParams(),
}))
vi.mock('@/components/admin/overview/kit', async importOriginal => ({
  ...(await importOriginal<typeof import('@/components/admin/overview/kit')>()),
  usePeriod: () => [{ from: '2026-11-01', to: '2026-11-30' }, vi.fn()],
  useOverviewData: () => ({ data: null, error: null, loading: true, reload: vi.fn() }),
}))

import AnalyticsClient from '@controller/app/(ecom)/ecom/dashboard/showcase/[siteId]/analytics/AnalyticsClient'

describe('Showcase AnalyticsClient insights', () => {
  beforeEach(() => {
    mockReducedMotion(true)
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, json: async () => ({}) })))
  })

  it('opens the Site views and enquiries pop-over from the period bar', () => {
    render(<AnalyticsClient siteId="s1" name="Acme" host="acme.jeffi.site" status="live" tenantSlug="acme" />)
    const button = screen.getByRole('button', { name: 'Insights' })
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    fireEvent.click(button)
    expect(screen.getByRole('dialog', { name: 'Site views and enquiries' })).toBeInTheDocument()
  })
})
