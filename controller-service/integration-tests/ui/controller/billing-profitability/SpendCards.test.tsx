import { describe, it, expect } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import { AiFeaturesCard, AiProvidersCard, AiTrendCard, BasisBadge, SpendLinesCard } from '@controller/app/(controller)/controller/billing/_components/profitability/SpendCards'
import { spend, spendWithCredits } from './fixtures'

describe('BasisBadge', () => {
  it('says Billed, Recorded or Estimated', () => {
    const { rerender } = render(<BasisBadge basis="billed" />)
    expect(screen.getByText('Billed')).toBeInTheDocument()
    rerender(<BasisBadge basis="recorded" />)
    expect(screen.getByText('Recorded')).toBeInTheDocument()
    expect(screen.queryByText('Billed')).toBeNull()
    rerender(<BasisBadge basis="estimated" />)
    expect(screen.getByText('Estimated')).toBeInTheDocument()
    expect(screen.queryByText('Recorded')).toBeNull()
  })

  it('tones billed green and recorded blue', () => {
    const { rerender } = render(<BasisBadge basis="billed" />)
    expect(screen.getByText('Billed').className).toMatch(/green/)
    rerender(<BasisBadge basis="recorded" />)
    expect(screen.getByText('Recorded').className).toMatch(/blue/)
  })
})

describe('SpendLinesCard', () => {
  it('groups the expense lines under their group headers with a basis badge each', () => {
    render(<SpendLinesCard spend={spend} />)
    expect(screen.getByText('Every expense')).toBeInTheDocument()
    for (const g of ['AI providers', 'Cloud', 'Messaging', 'Domains', 'Payment fees']) expect(screen.getByText(g)).toBeInTheDocument()
    for (const l of ['Anthropic (Claude)', 'Store servers (AWS)', 'Store WhatsApp', 'Flagship messages', 'Domain registrations', 'Razorpay · Payment fees']) expect(screen.getByText(l)).toBeInTheDocument()
    expect(screen.getByText('server debits at the plan margin')).toBeInTheDocument()
    expect(screen.getAllByText('Billed')).toHaveLength(1)
    expect(screen.getAllByText('Recorded')).toHaveLength(3)
    expect(screen.getAllByText('Estimated')).toHaveLength(2)
    expect(screen.getAllByText('Rs 20,000').length).toBeGreaterThan(0)
    expect(screen.getAllByRole('status').length).toBeGreaterThan(0)
  })

  it('names the message margin in the note, and what a bill replaces', () => {
    render(<SpendLinesCard spend={spend} />)
    expect(screen.getByText(/less the 20% message margin/)).toBeInTheDocument()
    expect(screen.getByText(/the provider's own bill \(synced, or entered by hand\)/)).toBeInTheDocument()
  })

  it('shows the empty state, keeping the note, when there are no lines', () => {
    render(<SpendLinesCard spend={{ ...spend, lines: [] }} />)
    expect(screen.getByText('No spend recorded in this period.')).toBeInTheDocument()
    expect(screen.getByText(/message margin/)).toBeInTheDocument()
    expect(screen.queryByText('Basis')).toBeNull()
  })

  it('shows the credits applied and what was paid after them', () => {
    render(<SpendLinesCard spend={spendWithCredits} />)
    const box = within(screen.getByText('Credits applied').parentElement as HTMLElement)
    expect(box.getByText('Google Cloud · Startup credit')).toBeInTheDocument()
    expect(box.getByText('−Rs 1,000')).toBeInTheDocument()
    expect(box.getByText('Azure · Credit')).toBeInTheDocument()
    expect(box.getByText('−Rs 200')).toBeInTheDocument()
    expect(box.getByText('Paid after credits')).toBeInTheDocument()
    expect(box.getByText('Rs 40,800')).toBeInTheDocument()
  })

  it('has no credits box without credits', () => {
    render(<SpendLinesCard spend={spend} />)
    expect(screen.queryByText('Credits applied')).toBeNull()
    expect(screen.queryByText('Paid after credits')).toBeNull()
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

  it('shows the gateway price per call and the provider bill side by side', () => {
    render(<AiProvidersCard spend={spend} />)
    for (const h of ['Per call', 'Bill']) expect(screen.getByRole('columnheader', { name: h })).toBeInTheDocument()
    const row = within(screen.getByText('Anthropic (Claude)').closest('tr') as HTMLElement)
    expect(row.getByText('Rs 12,000')).toBeInTheDocument()
    expect(row.getByText('Rs 11,500')).toHaveClass('font-semibold')
    expect(row.getByText('Rs 12,000')).not.toHaveClass('font-semibold')
  })

  it('shows a dash in the Bill column for a provider with no bill, and bolds the per-call cost', () => {
    const { rerender } = render(<AiProvidersCard spend={spend} />)
    expect(within(screen.getByText('Ollama (self-hosted)').closest('tr') as HTMLElement).getByText('–')).toBeInTheDocument()
    const noBill = { ...spend, ai: { ...spend.ai, providers: [{ ...spend.ai.providers[0], billed: null }] } }
    rerender(<AiProvidersCard spend={noBill} />)
    expect(screen.queryByText('Rs 11,500')).toBeNull()
    expect(screen.getByText('Rs 12,000', { selector: 'td' })).toHaveClass('font-semibold')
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

  it('names a feature from the catalog, and keeps the sent label for one it does not know', () => {
    const features = [
      { feature: 'social_caption', label: 'sent label', calls: 3, cost: 90, providers: ['anthropic'] },
      { feature: 'brand_new_thing', label: 'Sent as is', calls: 1, cost: 10, providers: ['google'] },
    ]
    render(<AiFeaturesCard spend={{ ...spend, ai: { ...spend.ai, features } }} />)
    expect(screen.getByText('Social caption')).toBeInTheDocument()
    expect(screen.queryByText('sent label')).toBeNull()
    expect(screen.getByText('Sent as is')).toBeInTheDocument()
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
