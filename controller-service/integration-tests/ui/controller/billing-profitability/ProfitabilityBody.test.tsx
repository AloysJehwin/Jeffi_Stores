import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'

const { names } = vi.hoisted(() => ({
  names: ['StorePickerSection', 'StoreScopeSection', 'KpisSection', 'FlowSection', 'SpendMixSection', 'IncomeStreamsSection', 'WalletCashSection', 'SpendLinesSection', 'AiProvidersSection', 'AiTrendSection', 'AiFeaturesSection', 'StoreProfitSection'],
}))
vi.mock('@controller/app/(controller)/controller/billing/_components/profitability/sections', () => Object.fromEntries(names.map(n => [n, (p: any) => <div data-testid={n}>{`${p.period ? `${p.period.from}..${p.period.to}` : 'no-period'}|${p.tenant ?? 'no-tenant'}`}</div>])))
vi.mock('@controller/app/(controller)/controller/_components/overview/OverviewPeriodBar', () => ({ default: () => <div data-testid="periodbar" /> }))

import { ProfitabilityBody, ProfitabilityStorePicker } from '@controller/app/(controller)/controller/billing/_components/profitability/ProfitabilityBody'
import { GROUPS } from '@controller/app/(controller)/controller/billing/_components/profitability/groups'
import { NOT_RECORDED } from '@controller/lib/overviews/profitability'
import { STORE_A, period } from './fixtures'

const P = '2026-11-01..2026-11-07'

describe('ProfitabilityBody (all stores)', () => {
  it('lays out the period bar and every section, without the picker or the store line', () => {
    render(<ProfitabilityBody period={period} tenant="" />)
    expect(screen.getByTestId('periodbar')).toBeInTheDocument()
    for (const n of names.filter(x => x !== 'StorePickerSection' && x !== 'StoreScopeSection')) expect(screen.getByTestId(n)).toBeInTheDocument()
    expect(screen.queryByTestId('StorePickerSection')).toBeNull()
    expect(screen.queryByTestId('StoreScopeSection')).toBeNull()
  })

  it('labels the three groups', () => {
    render(<ProfitabilityBody period={period} tenant="" />)
    for (const g of Object.values(GROUPS)) {
      expect(screen.getByText(g.title)).toBeInTheDocument()
      expect(screen.getByText(g.hint)).toBeInTheDocument()
    }
  })

  it('ends with the not-recorded card for the whole platform', () => {
    render(<ProfitabilityBody period={period} tenant="" />)
    expect(screen.getByText('Not recorded yet')).toBeInTheDocument()
    expect(screen.getByText('real bills the platform does not store')).toBeInTheDocument()
    for (const n of NOT_RECORDED) expect(screen.getByText(n.title)).toBeInTheDocument()
  })

  it('passes an empty tenant and the period to the sections', () => {
    render(<ProfitabilityBody period={period} tenant="" />)
    for (const n of names.filter(x => !['StorePickerSection', 'StoreScopeSection', 'StoreProfitSection'].includes(x))) expect(screen.getByTestId(n)).toHaveTextContent(`${P}|`)
    expect(screen.getByTestId('StoreProfitSection')).toHaveTextContent(`${P}|no-tenant`)
  })
})

describe('ProfitabilityBody (one store)', () => {
  it('drops the per-store section and the Stores group label', () => {
    render(<ProfitabilityBody period={period} tenant={STORE_A} />)
    expect(screen.queryByTestId('StoreProfitSection')).toBeNull()
    expect(screen.queryByText(GROUPS.stores.title)).toBeNull()
    expect(screen.queryByText(GROUPS.stores.hint)).toBeNull()
    expect(screen.getByText(GROUPS.income.title)).toBeInTheDocument()
    expect(screen.getByText(GROUPS.spend.title)).toBeInTheDocument()
  })

  it('switches the not-recorded hint', () => {
    render(<ProfitabilityBody period={period} tenant={STORE_A} />)
    expect(screen.getByText('shared costs are not split per store')).toBeInTheDocument()
    expect(screen.queryByText('real bills the platform does not store')).toBeNull()
  })

  it('passes the tenant and the period to the sections', () => {
    render(<ProfitabilityBody period={period} tenant={STORE_A} />)
    for (const n of names.filter(x => !['StorePickerSection', 'StoreProfitSection'].includes(x))) expect(screen.getByTestId(n)).toHaveTextContent(`${P}|${STORE_A}`)
    expect(screen.queryByTestId('StorePickerSection')).toBeNull()
  })
})

describe('ProfitabilityStorePicker', () => {
  it('renders the picker section with the tenant, for the tab line', () => {
    render(<ProfitabilityStorePicker tenant={STORE_A} />)
    expect(screen.getByTestId('StorePickerSection')).toHaveTextContent(`no-period|${STORE_A}`)
  })
})
