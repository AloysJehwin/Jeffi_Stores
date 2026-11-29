import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'

const { names } = vi.hoisted(() => ({ names: ['KpisSection', 'RevenueTrendSection', 'AttentionSection', 'StoresSection', 'RevenueStreamsSection', 'WalletSection', 'MessagingSection', 'AiSection', 'InfraSection', 'ActivitySection', 'TopStoresSection'] }))
vi.mock('@controller/app/(controller)/controller/_components/overview/sections', () => Object.fromEntries(names.map(n => [n, (p: any) => <div data-testid={n}>{p.period ? `${p.period.from}..${p.period.to}` : 'no-period'}</div>])))
vi.mock('@controller/app/(controller)/controller/_components/overview/OverviewPeriodBar', () => ({ default: () => <div data-testid="periodbar" /> }))
vi.mock('@/components/admin/setup/guide-parts', () => ({ PlatformApps: () => <div data-testid="platform-apps" /> }))

import { OverviewBody } from '@controller/app/(controller)/controller/_components/overview/OverviewBody'
import { GROUPS } from '@controller/app/(controller)/controller/_components/overview/header'
import { period } from './fixtures'

describe('OverviewBody', () => {
  it('lays out quick links, period bar, every section and the setup guide', () => {
    render(<OverviewBody period={period} />)
    expect(screen.getByRole('navigation', { name: 'Quick links' })).toBeInTheDocument()
    expect(screen.getByTestId('periodbar')).toBeInTheDocument()
    for (const n of names) expect(screen.getByTestId(n)).toBeInTheDocument()
    expect(screen.getByText('Platform setup guide')).toBeInTheDocument()
    expect(screen.getByTestId('platform-apps')).toBeInTheDocument()
  })

  it('labels the three groups', () => {
    render(<OverviewBody period={period} />)
    for (const g of Object.values(GROUPS)) {
      expect(screen.getByText(g.title)).toBeInTheDocument()
      expect(screen.getByText(g.hint)).toBeInTheDocument()
    }
  })

  it('passes the period to the period-bound sections only', () => {
    render(<OverviewBody period={period} />)
    for (const n of ['KpisSection', 'RevenueTrendSection', 'StoresSection', 'RevenueStreamsSection', 'WalletSection', 'MessagingSection', 'AiSection', 'TopStoresSection']) {
      expect(screen.getByTestId(n)).toHaveTextContent('2026-11-01..2026-11-07')
    }
    for (const n of ['AttentionSection', 'InfraSection', 'ActivitySection']) expect(screen.getByTestId(n)).toHaveTextContent('no-period')
  })
})
