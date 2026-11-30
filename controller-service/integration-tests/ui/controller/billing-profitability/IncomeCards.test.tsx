import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import { IncomeStreamsCard, WalletCashCard } from '@controller/app/(controller)/controller/billing/_components/profitability/IncomeCards'
import { income } from './fixtures'

describe('IncomeStreamsCard', () => {
  it('lists each stream with its group and amount', () => {
    render(<IncomeStreamsCard income={income} />)
    expect(screen.getByText('Income by stream')).toBeInTheDocument()
    for (const s of ['Store plans', 'Messaging', 'Order commission']) expect(screen.getAllByText(s).length).toBeGreaterThan(0)
    for (const v of ['Rs 80,000', 'Rs 30,000', 'Rs 15,000']) expect(screen.getAllByText(v).length).toBeGreaterThan(0)
    for (const g of ['Subscriptions', 'Usage', 'Commission']) expect(screen.getAllByText(g).length).toBeGreaterThan(0)
  })

  it('shows the empty state when nothing was billed', () => {
    render(<IncomeStreamsCard income={{ ...income, streams: [] }} />)
    expect(screen.getByText('Nothing billed in this period.')).toBeInTheDocument()
  })

  it('skips the donut but keeps the list when no stream billed this period', () => {
    render(<IncomeStreamsCard income={{ ...income, streams: [{ ...income.streams[0], cur: 0 }] }} />)
    expect(screen.queryByText('Nothing billed in this period.')).toBeNull()
    expect(screen.getByText('Store plans')).toBeInTheDocument()
  })
})

describe('WalletCashCard', () => {
  it('shows top-ups with their change, the balance held and the income groups', () => {
    render(<WalletCashCard income={income} />)
    expect(screen.getByText('Cash and income groups')).toBeInTheDocument()
    expect(screen.getByText('Wallet top-ups')).toBeInTheDocument()
    expect(screen.getByText('Rs 50,000')).toBeInTheDocument()
    expect(screen.getAllByRole('status')[0]).toHaveTextContent('↑ 25.0%')
    expect(screen.getByText('7 top-ups')).toBeInTheDocument()
    expect(screen.getByText('Held in wallets now')).toBeInTheDocument()
    expect(screen.getByText('Rs 1,50,000')).toBeInTheDocument()
    for (const g of ['Subscriptions', 'Usage', 'Commission']) expect(screen.getByText(g)).toBeInTheDocument()
    for (const v of ['Rs 80,000', 'Rs 30,000', 'Rs 15,000']) expect(screen.getByText(v)).toBeInTheDocument()
  })

  it('writes a single top-up in the singular', () => {
    render(<WalletCashCard income={{ ...income, topup_count: 1 }} />)
    expect(screen.getByText('1 top-up')).toBeInTheDocument()
  })
})
