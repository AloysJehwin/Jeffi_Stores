import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import { FlowTrendCard, ProfitKpis, SpendMixCard, basisNote } from '@controller/app/(controller)/controller/billing/_components/profitability/ProfitCards'
import { income, spend, spendWithCredits } from './fixtures'

const UNAVAILABLE = 'Unavailable right now'

describe('ProfitKpis', () => {
  it('shows income, spend, profit, margin, the spend groups and the wallet top-ups', () => {
    render(<ProfitKpis income={income} spend={spend} />)
    for (const [label, value] of [
      ['Income', 'Rs 1,25,000'],
      ['Spend', 'Rs 42,000'],
      ['Profit', 'Rs 83,000'],
      ['AI providers', 'Rs 12,000'],
      ['Cloud', 'Rs 20,000'],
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

  it('notes how each spend group is known', () => {
    render(<ProfitKpis income={income} spend={spend} />)
    expect(screen.getByText('per-call cost')).toBeInTheDocument()
    expect(screen.getByText('estimated: AWS servers')).toBeInTheDocument()
    expect(screen.getByText('estimated')).toBeInTheDocument()
  })

  it('says a group is from bills when a bill backs it', () => {
    const line = (key: string, group: 'ai' | 'cloud' | 'messaging', basis: 'billed' | 'estimated') => ({ key, label: key, group, basis, cur: 100, prev: 0, delta: null })
    const lines = [line('bill:ai', 'ai', 'billed'), line('bill:cloud', 'cloud', 'billed'), line('servers', 'cloud', 'estimated'), line('m', 'messaging', 'estimated')]
    render(<ProfitKpis income={income} spend={{ ...spend, lines }} />)
    expect(screen.getByText('from bills')).toBeInTheDocument()
    expect(screen.getByText('partly from bills')).toBeInTheDocument()
    expect(screen.getByText('estimated')).toBeInTheDocument()
  })

  it('shows the credits and what was paid under Spend when credits were applied', () => {
    render(<ProfitKpis income={income} spend={spendWithCredits} />)
    expect(screen.getByText('Rs 1,200 credits · Rs 40,800 paid')).toBeInTheDocument()
    expect(screen.getByText('Rs 42,000')).toBeInTheDocument()
  })

  it('has no credits note without credits', () => {
    render(<ProfitKpis income={income} spend={spend} />)
    expect(screen.queryByText(/credits ·/)).toBeNull()
  })

  it('shows profit after overhead when overhead is set, else what profit was', () => {
    const { rerender } = render(<ProfitKpis income={income} spend={spend} overhead={5000} />)
    expect(screen.getByText('Rs 78,000 after Rs 5,000 overhead')).toBeInTheDocument()
    expect(screen.queryByText('was Rs 63,600')).toBeNull()
    rerender(<ProfitKpis income={income} spend={spend} overhead={0} />)
    expect(screen.getByText('was Rs 63,600')).toBeInTheDocument()
    rerender(<ProfitKpis income={income} spend={spend} overhead={null} />)
    expect(screen.getByText('was Rs 63,600')).toBeInTheDocument()
    expect(screen.queryByText(/overhead/)).toBeNull()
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
    for (const g of ['Payment fees', 'Other']) expect(screen.getAllByText(g).length).toBeGreaterThan(0)
    expect(screen.getByText('Rs 1,200 billed · Rs 14,000 recorded · Rs 28,000 estimated')).toBeInTheDocument()
  })

  it('shows the empty state when nothing was spent in either period', () => {
    const zero = { cur: 0, prev: 0, delta: null }
    render(<SpendMixCard spend={{ ...spend, total: zero, groups: { ai: zero, cloud: zero, messaging: zero, domains: zero, fees: zero, other: zero } }} />)
    expect(screen.getByText('No spend recorded in this period.')).toBeInTheDocument()
    expect(screen.queryByText(/recorded ·/)).toBeNull()
  })

  it('still lists the groups when only the previous period had spend', () => {
    const none = { cur: 0, prev: 0, delta: null }
    render(<SpendMixCard spend={{ ...spend, total: { cur: 0, prev: 500, delta: -1 }, groups: { ai: none, cloud: none, messaging: none, domains: none, fees: none, other: none } }} />)
    expect(screen.queryByText('No spend recorded in this period.')).toBeNull()
    expect(screen.getByText('Cloud')).toBeInTheDocument()
  })
})

describe('basisNote', () => {
  const line = (group: 'ai' | 'cloud' | 'messaging', basis: 'billed' | 'recorded' | 'estimated', cur = 100) => ({ key: `${group}:${basis}:${cur}`, label: 'x', group, basis, cur, prev: 0, delta: null })
  const withLines = (...lines: ReturnType<typeof line>[]) => ({ ...spend, lines })

  it('says from bills when every line of the group is billed', () => {
    expect(basisNote(withLines(line('cloud', 'billed'), line('cloud', 'billed', 50)), 'cloud', 'est')).toBe('from bills')
  })

  it('says partly from bills when only some lines are billed', () => {
    expect(basisNote(withLines(line('cloud', 'billed'), line('cloud', 'estimated')), 'cloud', 'est')).toBe('partly from bills')
  })

  it('falls back when nothing in the group is billed, or the group has no spend', () => {
    expect(basisNote(withLines(line('ai', 'recorded')), 'ai', 'per-call cost')).toBe('per-call cost')
    expect(basisNote(withLines(line('ai', 'billed')), 'cloud', 'est')).toBe('est')
    expect(basisNote(withLines(line('cloud', 'billed', 0), line('cloud', 'estimated')), 'cloud', 'est')).toBe('est')
    expect(basisNote(withLines(), 'cloud', 'est')).toBe('est')
  })
})
