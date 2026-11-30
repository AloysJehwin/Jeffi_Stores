import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import { NOT_RECORDED } from '@controller/lib/overviews/profitability'
import { AiFeaturesCard, AiProvidersCard, AiTrendCard, BasisBadge, NotRecordedCard, SpendLinesCard } from '@controller/app/(controller)/controller/billing/_components/profitability/SpendCards'
import { spend } from './fixtures'

describe('BasisBadge', () => {
  it('says Recorded or Estimated', () => {
    const { rerender } = render(<BasisBadge basis="recorded" />)
    expect(screen.getByText('Recorded')).toBeInTheDocument()
    rerender(<BasisBadge basis="estimated" />)
    expect(screen.getByText('Estimated')).toBeInTheDocument()
    expect(screen.queryByText('Recorded')).toBeNull()
  })
})

describe('SpendLinesCard', () => {
  it('groups the expense lines under their group headers with a basis badge each', () => {
    render(<SpendLinesCard spend={spend} />)
    expect(screen.getByText('Every expense')).toBeInTheDocument()
    for (const g of ['AI providers', 'Cloud', 'Messaging', 'Domains']) expect(screen.getByText(g)).toBeInTheDocument()
    for (const l of ['Anthropic (Claude)', 'Store servers (AWS)', 'Store WhatsApp', 'Flagship messages', 'Domain registrations']) expect(screen.getByText(l)).toBeInTheDocument()
    expect(screen.getByText('server debits at the plan margin')).toBeInTheDocument()
    expect(screen.getAllByText('Recorded')).toHaveLength(3)
    expect(screen.getAllByText('Estimated')).toHaveLength(2)
    expect(screen.getAllByText('Rs 20,000').length).toBeGreaterThan(0)
    expect(screen.getAllByRole('status').length).toBeGreaterThan(0)
  })

  it('names the message margin in the note', () => {
    render(<SpendLinesCard spend={spend} />)
    expect(screen.getByText(/less the 20% message margin/)).toBeInTheDocument()
  })

  it('shows the empty state, keeping the note, when there are no lines', () => {
    render(<SpendLinesCard spend={{ ...spend, lines: [] }} />)
    expect(screen.getByText('No spend recorded in this period.')).toBeInTheDocument()
    expect(screen.getByText(/message margin/)).toBeInTheDocument()
    expect(screen.queryByText('Basis')).toBeNull()
  })

  it('skips a group with no lines', () => {
    render(<SpendLinesCard spend={{ ...spend, lines: spend.lines.filter(l => l.group !== 'domains') }} />)
    expect(screen.queryByText('Domains')).toBeNull()
    expect(screen.getByText('Cloud')).toBeInTheDocument()
  })
})

describe('AiProvidersCard', () => {
  it('lists the providers with calls and cost, and the paid and store totals in the hint', () => {
    render(<AiProvidersCard spend={spend} />)
    expect(screen.getByText('AI providers')).toBeInTheDocument()
    expect(screen.getByText('Rs 12,000 paid · Rs 9,000 on store calls')).toBeInTheDocument()
    expect(screen.getByText('Anthropic (Claude)')).toBeInTheDocument()
    expect(screen.getByText('300')).toBeInTheDocument()
    expect(screen.getByText('Rs 9,000')).toBeInTheDocument()
  })

  it('notes that a self-hosted provider is not in spend', () => {
    render(<AiProvidersCard spend={spend} />)
    expect(screen.getByText('Ollama (self-hosted)')).toBeInTheDocument()
    expect(screen.getAllByText('price-list cost, no provider bill: not in spend')).toHaveLength(1)
    expect(screen.getByText('1,200')).toBeInTheDocument()
  })

  it('reports the store databases read, shared and failed', () => {
    render(<AiProvidersCard spend={spend} />)
    expect(screen.getByText(/Store databases read: 3, 1 shared with the flagship\./)).toBeInTheDocument()
    expect(screen.getByText(/Could not read: old-store \(timeout\)\./)).toBeInTheDocument()
  })

  it('leaves out the shared and failed notes when there are none', () => {
    render(<AiProvidersCard spend={{ ...spend, ai: { ...spend.ai, store_dbs: { read: 2, shared: 0, failed: [] } } }} />)
    expect(screen.getByText(/Store databases read: 2\./)).toBeInTheDocument()
    expect(screen.queryByText(/shared with the flagship/)).toBeNull()
    expect(screen.queryByText(/Could not read/)).toBeNull()
  })

  it('leaves out the databases note when none were read', () => {
    render(<AiProvidersCard spend={{ ...spend, ai: { ...spend.ai, store_dbs: { read: 0, shared: 0, failed: [] } } }} />)
    expect(screen.queryByText(/Store databases read/)).toBeNull()
  })

  it('shows the empty state without providers', () => {
    render(<AiProvidersCard spend={{ ...spend, ai: { ...spend.ai, providers: [] } }} />)
    expect(screen.getByText('No AI calls in this period.')).toBeInTheDocument()
  })
})

describe('AiTrendCard', () => {
  it('draws the chart when there are paid series', () => {
    render(<AiTrendCard spend={spend} />)
    expect(screen.getByText('AI spend by provider')).toBeInTheDocument()
    expect(screen.getByText('by day')).toBeInTheDocument()
    expect(screen.queryByText('No paid AI calls in this period.')).toBeNull()
  })

  it('shows the empty state without paid series', () => {
    render(<AiTrendCard spend={{ ...spend, ai: { ...spend.ai, series_keys: [], series: [] } }} />)
    expect(screen.getByText('No paid AI calls in this period.')).toBeInTheDocument()
  })
})

describe('AiFeaturesCard', () => {
  it('lists each feature with its providers, calls and cost', () => {
    render(<AiFeaturesCard spend={spend} />)
    expect(screen.getByText('AI spend by feature')).toBeInTheDocument()
    expect(screen.getByText('Image generation')).toBeInTheDocument()
    expect(screen.getByText('anthropic, google')).toBeInTheDocument()
    expect(screen.getByText('Rs 7,000')).toBeInTheDocument()
    expect(screen.getByText('240')).toBeInTheDocument()
  })

  it('stops at the limit', () => {
    render(<AiFeaturesCard spend={spend} limit={1} />)
    expect(screen.getByText('Image generation')).toBeInTheDocument()
    expect(screen.queryByText('Chat')).toBeNull()
  })

  it('shows the empty state without features', () => {
    render(<AiFeaturesCard spend={{ ...spend, ai: { ...spend.ai, features: [] } }} />)
    expect(screen.getByText('No paid AI calls in this period.')).toBeInTheDocument()
  })
})

describe('NotRecordedCard', () => {
  it('lists every bill the platform does not store, with what pulling it takes', () => {
    render(<NotRecordedCard />)
    expect(screen.getByText('Not recorded yet')).toBeInTheDocument()
    expect(NOT_RECORDED.length).toBeGreaterThan(0)
    for (const n of NOT_RECORDED) expect(screen.getByText(n.title)).toBeInTheDocument()
    expect(screen.getAllByText('To pull it:')).toHaveLength(NOT_RECORDED.length)
  })

  it('hints at real bills for the whole platform', () => {
    render(<NotRecordedCard />)
    expect(screen.getByText('real bills the platform does not store')).toBeInTheDocument()
  })

  it('hints that shared costs are not split when a store is selected', () => {
    render(<NotRecordedCard store />)
    expect(screen.getByText('shared costs are not split per store')).toBeInTheDocument()
  })
})
