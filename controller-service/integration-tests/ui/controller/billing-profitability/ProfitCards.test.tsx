import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import { FlowTrendCard, ProfitKpis, SpendMixCard } from '@controller/app/(controller)/controller/billing/_components/profitability/ProfitCards'
import { income, spend } from './fixtures'

const UNAVAILABLE = 'Unavailable right now'

describe('ProfitKpis', () => {
  it('shows income, spend, profit, margin, the spend groups and the wallet top-ups', () => {
    render(<ProfitKpis income={income} spend={spend} />)
    for (const [label, value] of [
      ['Income', 'Rs 1,25,000'],
      ['Spend', 'Rs 42,000'],
      ['Profit', 'Rs 83,000'],
      ['AI providers', 'Rs 12,000'],
      ['Cloud (AWS servers)', 'Rs 20,000'],
      ['Messaging', 'Rs 8,500'],
      ['Wallet top-ups', 'Rs 50,000'],
    ]) {
      expect(screen.getByText(label)).toBeInTheDocument()
      expect(screen.getByText(value)).toBeInTheDocument()
    }
    expect(screen.getByText('Margin')).toBeInTheDocument()
    expect(screen.getByText('was Rs 63,600')).toBeInTheDocument()
    expect(screen.getByText('7 top-ups · Rs 1,50,000 held')).toBeInTheDocument()
    expect(screen.queryByText(UNAVAILABLE)).toBeNull()
  })

  it('writes a single top-up in the singular', () => {
    render(<ProfitKpis income={{ ...income, topup_count: 1 }} spend={spend} />)
    expect(screen.getByText('1 top-up · Rs 1,50,000 held')).toBeInTheDocument()
  })

  it('suffixes the income and spend labels with the store name', () => {
    render(<ProfitKpis income={income} spend={spend} storeName="Halo Audio" />)
    expect(screen.getByText('Income · Halo Audio')).toBeInTheDocument()
    expect(screen.getByText('Spend · Halo Audio')).toBeInTheDocument()
    expect(screen.getByText('Profit')).toBeInTheDocument()
  })

  it('marks every card unavailable when both loaders failed', () => {
    render(<ProfitKpis income={null} spend={null} />)
    expect(screen.getAllByText(UNAVAILABLE)).toHaveLength(8)
  })

  it('marks income, profit, margin and top-ups unavailable without income', () => {
    render(<ProfitKpis income={null} spend={spend} />)
    expect(screen.getAllByText(UNAVAILABLE)).toHaveLength(4)
    expect(screen.getByText('Rs 42,000')).toBeInTheDocument()
  })

  it('marks spend, profit, margin and the spend groups unavailable without spend', () => {
    render(<ProfitKpis income={income} spend={null} />)
    expect(screen.getAllByText(UNAVAILABLE)).toHaveLength(6)
    expect(screen.getByText('Rs 1,25,000')).toBeInTheDocument()
  })
})

describe('FlowTrendCard', () => {
  it('shows the income, spend and profit totals by bucket', () => {
    render(<FlowTrendCard income={income} spend={spend} />)
    expect(screen.getByText('Income vs spend')).toBeInTheDocument()
    expect(screen.getByText('by day')).toBeInTheDocument()
    expect(screen.getAllByText('Rs 1,25,000').length).toBeGreaterThan(0)
    expect(screen.getAllByText('Rs 42,000').length).toBeGreaterThan(0)
    expect(screen.getAllByText('Rs 83,000').length).toBeGreaterThan(0)
  })
})

describe('SpendMixCard', () => {
  it('lists every group with its spend and the recorded against estimated split', () => {
    render(<SpendMixCard spend={spend} />)
    expect(screen.getByText('Where the money goes')).toBeInTheDocument()
    for (const g of ['AI providers', 'Cloud', 'Messaging', 'Domains']) expect(screen.getAllByText(g).length).toBeGreaterThan(0)
    for (const v of ['Rs 12,000', 'Rs 20,000', 'Rs 8,500', 'Rs 1,500']) expect(screen.getAllByText(v).length).toBeGreaterThan(0)
    expect(screen.getByText('Rs 14,000 recorded · Rs 28,000 estimated')).toBeInTheDocument()
  })

  it('shows the empty state when nothing was spent in either period', () => {
    const zero = { cur: 0, prev: 0, delta: null }
    render(<SpendMixCard spend={{ ...spend, total: zero, groups: { ai: zero, cloud: zero, messaging: zero, domains: zero } }} />)
    expect(screen.getByText('No spend recorded in this period.')).toBeInTheDocument()
    expect(screen.queryByText(/recorded ·/)).toBeNull()
  })

  it('still lists the groups when only the previous period had spend', () => {
    const none = { cur: 0, prev: 0, delta: null }
    render(<SpendMixCard spend={{ ...spend, total: { cur: 0, prev: 500, delta: -1 }, groups: { ai: none, cloud: none, messaging: none, domains: none } }} />)
    expect(screen.queryByText('No spend recorded in this period.')).toBeNull()
    expect(screen.getByText('Cloud')).toBeInTheDocument()
  })
})
