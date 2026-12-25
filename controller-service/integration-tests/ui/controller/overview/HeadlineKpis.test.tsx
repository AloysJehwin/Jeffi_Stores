import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import { HeadlineKpis } from '@controller/app/(controller)/controller/_components/overview/HeadlineKpis'
import { KpiCard } from '@controller/app/(controller)/controller/_components/overview/KpiCard'
import { revenue, stores, usage } from './fixtures'

describe('KpiCard', () => {
  it('shows value, delta chip and the default sub line', () => {
    render(<KpiCard label="Thing" value="Rs 10" delta={0.25} />)
    expect(screen.getByText('Thing')).toBeInTheDocument()
    expect(screen.getByText('Rs 10')).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('↑ 25.0%')
    expect(screen.getByText('vs previous period')).toBeInTheDocument()
  })

  it('omits the chip without a delta and prefers sub', () => {
    render(<KpiCard label="Thing" value="1" sub="as of today" />)
    expect(screen.queryByRole('status')).toBeNull()
    expect(screen.getByText('as of today')).toBeInTheDocument()
  })

  it('links the whole card when href is set', () => {
    render(<KpiCard label="Linked" value="1" href="/billing" />)
    expect(screen.getByRole('link', { name: 'Linked' })).toHaveAttribute('href', '/billing')
  })

  it('renders a null delta as a neutral dash', () => {
    render(<KpiCard label="Thing" value="1" delta={null} />)
    expect(screen.getByRole('status')).toHaveTextContent('–')
  })
})

describe('HeadlineKpis', () => {
  it('formats every figure and links to its page', () => {
    render(<HeadlineKpis stores={stores} revenue={revenue} usage={usage} />)
    expect(screen.getByText('Rs 1,25,000')).toBeInTheDocument()
    expect(screen.getByText('Rs 4,56,000')).toBeInTheDocument()
    expect(screen.getByText('recurring, as of today')).toBeInTheDocument()
    expect(screen.getByText('Rs 50,000')).toBeInTheDocument()
    expect(screen.getByText('Rs 20,000')).toBeInTheDocument()
    expect(screen.getByText('1,250')).toBeInTheDocument()
    expect(screen.getByText('50% of new stores went live')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Platform revenue' })).toHaveAttribute('href', '/billing')
    expect(screen.getByRole('link', { name: 'MRR' })).toHaveAttribute('href', '/billing?tab=list')
    expect(screen.getByRole('link', { name: 'New signups' })).toHaveAttribute('href', '/tenants?tab=list')
    expect(screen.getByRole('link', { name: 'Live stores' })).toHaveAttribute('href', '/tenants?tab=list&status=active')
    expect(screen.getByRole('link', { name: 'Messages sent' })).toHaveAttribute('href', '/pricing?tab=message-pricing')
    expect(screen.getByRole('link', { name: 'AI calls' })).toHaveAttribute('href', '/pricing?tab=ai')
    expect(screen.queryByText('Unavailable right now')).toBeNull()
  })

  it('shows a dash and Unavailable for a null section', () => {
    render(<HeadlineKpis stores={null} revenue={null} usage={null} />)
    expect(screen.getAllByText('–')).toHaveLength(8)
    expect(screen.getAllByText('Unavailable right now')).toHaveLength(8)
    expect(screen.queryAllByRole('link')).toHaveLength(0)
  })

  it('degrades one section at a time', () => {
    render(<HeadlineKpis stores={stores} revenue={null} usage={usage} />)
    expect(screen.getAllByText('Unavailable right now')).toHaveLength(4)
    expect(screen.getByText('1,250')).toBeInTheDocument()
  })

  it('says so when there were no new stores', () => {
    render(<HeadlineKpis stores={{ ...stores, conversion: { cur: null, prev: null, delta: null } }} revenue={revenue} usage={usage} />)
    expect(screen.getByText('no new stores this period')).toBeInTheDocument()
  })
})
