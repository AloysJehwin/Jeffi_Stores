import { describe, it, expect } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import { RevenueStreamsCard, RevenueTrendCard, WalletFlowCard } from '@controller/app/(controller)/controller/_components/overview/RevenueCards'
import RevenueCompare from '@controller/app/(controller)/controller/_components/overview/RevenueCompare'
import { revenue } from './fixtures'

describe('RevenueTrendCard', () => {
  it('shows the total, change, previous total and group split', () => {
    render(<RevenueTrendCard revenue={revenue} />)
    expect(screen.getByText('Platform revenue')).toBeInTheDocument()
    expect(screen.getByText('Rs 1,25,000')).toBeInTheDocument()
    expect(screen.getByText('vs Rs 1,00,000 the previous period')).toBeInTheDocument()
    expect(screen.getAllByRole('status')[0]).toHaveTextContent('↑ 25.0%')
    const groups = within(screen.getByRole('list', { name: 'Revenue by group' }))
    expect(groups.getByText('Subscriptions')).toBeInTheDocument()
    expect(groups.getByText('Rs 80,000')).toBeInTheDocument()
    expect(groups.getByText('Usage')).toBeInTheDocument()
    expect(groups.getByText('Rs 30,000')).toBeInTheDocument()
    expect(groups.getByText('Commission')).toBeInTheDocument()
    expect(groups.getByText('Rs 15,000')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /Billing/ })).toHaveAttribute('href', '/billing')
    expect(screen.getByRole('group', { name: /This period against Previous, 2 points/ })).toBeInTheDocument()
  })
})

describe('RevenueCompare', () => {
  it('shows the empty copy without data', () => {
    render(<RevenueCompare series={[]} bucket="day" />)
    expect(screen.getByText('No data in this range.')).toBeInTheDocument()
  })

  it('shows the empty copy when every point is zero', () => {
    render(<RevenueCompare series={[{ bucket: '2026-11-01', current: 0, previous: 0 }]} bucket="week" />)
    expect(screen.getByText('No data in this range.')).toBeInTheDocument()
  })

  it('renders the chart for real data in every bucket', () => {
    for (const bucket of ['day', 'week', 'month'] as const) {
      const { unmount } = render(<RevenueCompare series={revenue.series} bucket={bucket} />)
      expect(screen.getByRole('group', { name: /2 points/ })).toBeInTheDocument()
      unmount()
    }
  })
})

describe('RevenueStreamsCard', () => {
  it('lists each stream with its group hint and amount', () => {
    render(<RevenueStreamsCard revenue={revenue} />)
    expect(screen.getByText('Revenue by stream')).toBeInTheDocument()
    expect(screen.getAllByText('Store plans').length).toBeGreaterThan(0)
    expect(screen.getAllByText('Order commission').length).toBeGreaterThan(0)
    expect(screen.getAllByText('Rs 80,000').length).toBeGreaterThan(0)
    expect(screen.getByRole('link', { name: /Pricing/ })).toHaveAttribute('href', '/pricing')
  })

  it('shows the empty state when nothing was billed', () => {
    render(<RevenueStreamsCard revenue={{ ...revenue, streams: [] }} />)
    expect(screen.getByText('Nothing billed in this period.')).toBeInTheDocument()
  })

  it('skips the donut when no stream billed in the period', () => {
    render(<RevenueStreamsCard revenue={{ ...revenue, streams: [{ ...revenue.streams[0], cur: 0 }] }} />)
    expect(screen.queryByText('Nothing billed in this period.')).toBeNull()
    expect(screen.getByText('Store plans')).toBeInTheDocument()
  })
})

describe('WalletFlowCard', () => {
  it('shows top-ups, spend, balance and their changes', () => {
    render(<WalletFlowCard revenue={revenue} />)
    expect(screen.getByText('Wallet top-ups vs spend')).toBeInTheDocument()
    expect(screen.getByText('7 top-ups · Rs 1,50,000 held now')).toBeInTheDocument()
    expect(screen.getByText('Rs 50,000')).toBeInTheDocument()
    expect(screen.getByText('Rs 20,000')).toBeInTheDocument()
    const chips = screen.getAllByRole('status').map(c => c.textContent)
    expect(chips).toContain('↑ 25.0%')
    expect(chips).toContain('↓ 20.0%')
    expect(screen.getByRole('link', { name: /Billing/ })).toHaveAttribute('href', '/billing')
  })
})
