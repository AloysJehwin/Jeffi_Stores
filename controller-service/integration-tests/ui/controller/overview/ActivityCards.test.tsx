import { describe, it, expect } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import { ActivityCard, AttentionCard, TopStoresCard } from '@controller/app/(controller)/controller/_components/overview/ActivityCards'
import { SectionLink } from '@controller/app/(controller)/controller/_components/overview/SectionLink'
import { activity, attention, top } from './fixtures'

describe('AttentionCard', () => {
  it('counts items and hints the severity mix', () => {
    render(<AttentionCard items={attention} />)
    expect(screen.getByText('Needs attention (3)')).toBeInTheDocument()
    expect(screen.getByText('1 critical · 1 warning · 1 notice')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Approvals' })).toHaveAttribute('href', '/approvals')
  })

  it('links rows that have an href and leaves the rest plain', () => {
    render(<AttentionCard items={attention} />)
    expect(screen.getByRole('link', { name: /Two workspaces halted/ })).toHaveAttribute('href', '/billing?tab=list')
    expect(screen.getByText('payment failed')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /A notice/ })).toHaveAttribute('href', '/approvals')
    expect(screen.getByText('One SMS sender waiting').closest('a')).toBeNull()
    expect(screen.getByLabelText('critical')).toBeInTheDocument()
    expect(screen.getByLabelText('warning')).toBeInTheDocument()
    expect(screen.getByLabelText('info')).toBeInTheDocument()
  })

  it('pluralises the hint', () => {
    const items = [attention[0], { ...attention[0], key: 'a2' }, attention[1], { ...attention[1], key: 'b2' }, attention[2], { ...attention[2], key: 'c2' }]
    render(<AttentionCard items={items} />)
    expect(screen.getByText('2 critical · 2 warnings · 2 notices')).toBeInTheDocument()
  })

  it('says all clear when empty', () => {
    render(<AttentionCard items={[]} />)
    expect(screen.getByText('Needs attention')).toBeInTheDocument()
    expect(screen.getByText('All clear. Nothing on the platform needs you right now.')).toBeInTheDocument()
  })
})

describe('ActivityCard', () => {
  it('links each row to the right page and words each kind', () => {
    render(<ActivityCard rows={activity} />)
    const row = (n: RegExp) => screen.getByRole('link', { name: n })
    expect(row(/Acme signed up on acme\.test/)).toHaveAttribute('href', '/tenants/t1')
    expect(row(/Bolt signed up/)).toHaveAttribute('href', '/tenants/t2')
    expect(row(/Cove finished provisioning/)).toHaveAttribute('href', '/tenants/t3?tab=provisioning')
    expect(row(/Dune paid a subscription charge of Rs 1,999/)).toHaveAttribute('href', '/billing/t4')
    expect(row(/Echo topped up the wallet by Rs 500/)).toHaveAttribute('href', '/billing/t5')
    expect(screen.getByRole('link', { name: 'All stores' })).toHaveAttribute('href', '/tenants?tab=list')
  })

  it('renders each timestamp in IST in a time element', () => {
    const { container } = render(<ActivityCard rows={activity.slice(0, 1)} />)
    const t = container.querySelector('time')!
    expect(t).toHaveAttribute('datetime', '2026-11-07T06:30:00.000Z')
    expect(t.textContent).toMatch(/7 Nov/)
    expect(t.textContent).toMatch(/12:00/)
  })

  it('shows the empty copy', () => {
    render(<ActivityCard rows={[]} />)
    expect(screen.getByText('Nothing has happened yet.')).toBeInTheDocument()
  })

  it('treats a missing amount as zero', () => {
    render(<ActivityCard rows={[{ ...activity[3], amount: null }]} />)
    expect(screen.getByRole('link', { name: /paid a subscription charge of Rs 0/ })).toBeInTheDocument()
  })
})

describe('TopStoresCard', () => {
  it('ranks by revenue and by usage with links', () => {
    render(<TopStoresCard top={top} />)
    expect(screen.getByText('By revenue')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Alpha' })).toHaveAttribute('href', '/billing/r1')
    expect(screen.getByText('Rs 9,000')).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('↑ 50.0%')
    expect(screen.getByText('By usage')).toBeInTheDocument()
    const beta = screen.getByRole('link', { name: 'Beta' })
    expect(beta).toHaveAttribute('href', '/tenants/u1')
    const cells = within(beta.closest('tr')!).getAllByRole('cell')
    expect(cells[1]).toHaveTextContent('1,500')
    expect(cells[2]).toHaveTextContent('20')
    expect(screen.getAllByRole('link', { name: 'All stores' })[0]).toHaveAttribute('href', '/billing?tab=list')
  })

  it('shows empty copy for both lists', () => {
    render(<TopStoresCard top={{ by_revenue: [], by_usage: [] }} />)
    expect(screen.getByText('Nothing billed in this period.')).toBeInTheDocument()
    expect(screen.getByText('No billed messages or AI calls in this period.')).toBeInTheDocument()
  })
})

describe('SectionLink', () => {
  it('renders a label link', () => {
    render(<SectionLink href="/x" label="Go" />)
    expect(screen.getByRole('link', { name: 'Go' })).toHaveAttribute('href', '/x')
  })
})
