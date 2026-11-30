import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'

const { names } = vi.hoisted(() => ({
  names: ['StorePickerSection', 'StoreScopeSection', 'KpisSection', 'FlowSection', 'SpendMixSection', 'IncomeStreamsSection', 'WalletCashSection', 'SpendLinesSection', 'AiProvidersSection', 'AiTrendSection', 'AiFeaturesSection', 'StoreProfitSection', 'BillsSection'],
}))
vi.mock('@controller/app/(controller)/controller/billing/_components/profitability/sections', () => Object.fromEntries(names.map(n => [n, (p: any) => <div data-testid={n}>{`${p.period ? `${p.period.from}..${p.period.to}` : 'no-period'}|${p.tenant ?? 'no-tenant'}`}</div>])))
vi.mock('@controller/app/(controller)/controller/_components/overview/OverviewPeriodBar', () => ({ default: () => <div data-testid="periodbar" /> }))

import { ProfitabilityBody, ProfitabilityStorePicker } from '@controller/app/(controller)/controller/billing/_components/profitability/ProfitabilityBody'
import { GROUPS } from '@controller/app/(controller)/controller/billing/_components/profitability/groups'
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

  it('ends with the bills section, after the per-store one', () => {
    render(<ProfitabilityBody period={period} tenant="" />)
    const ids = screen.getAllByTestId(/Section$/).map(e => e.getAttribute('data-testid'))
    expect(ids[ids.length - 1]).toBe('BillsSection')
    expect(ids.indexOf('StoreProfitSection')).toBeLessThan(ids.indexOf('BillsSection'))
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

  it('still ends with the bills section for one store', () => {
    render(<ProfitabilityBody period={period} tenant={STORE_A} />)
    const ids = screen.getAllByTestId(/Section$/).map(e => e.getAttribute('data-testid'))
    expect(ids[ids.length - 1]).toBe('BillsSection')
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
