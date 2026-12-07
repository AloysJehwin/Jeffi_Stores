import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'

vi.mock('next/navigation', () => ({ usePathname: () => '/billing', useSearchParams: () => new URLSearchParams() }))

import EcomTabs, { ecomTab } from '@controller/app/(controller)/controller/_components/EcomTabs'
import { EcomListLoading } from '@controller/app/(controller)/controller/_components/skeletons'

const PROFIT = { id: 'profitability', label: 'Profitability', href: '/billing/profitability' }

describe('EcomTabs', () => {
  it('shows Overview and the list tab, linked under the base', () => {
    render(<EcomTabs base="/billing" active="overview" listLabel="All stores" />)
    const tabs = screen.getAllByRole('tab')
    expect(tabs.map(t => t.textContent)).toEqual(['Overview', 'All stores'])
    expect(tabs.map(t => t.getAttribute('href'))).toEqual(['/billing', '/billing?tab=list'])
    expect(screen.getByRole('tab', { name: 'Overview' })).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByRole('tab', { name: 'All stores' })).toHaveAttribute('aria-selected', 'false')
  })

  it('appends the extra tabs after the list', () => {
    render(<EcomTabs base="/billing" active="overview" listLabel="All stores" extra={[PROFIT]} />)
    expect(screen.getAllByRole('tab').map(t => t.textContent)).toEqual(['Overview', 'All stores', 'Profitability'])
    expect(screen.getByRole('tab', { name: 'Profitability' })).toHaveAttribute('href', '/billing/profitability')
  })

  it('selects an extra tab by its id', () => {
    render(<EcomTabs base="/billing" active="profitability" listLabel="All stores" extra={[PROFIT]} />)
    expect(screen.getByRole('tab', { name: 'Profitability' })).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByRole('tab', { name: 'Overview' })).toHaveAttribute('aria-selected', 'false')
    expect(screen.getByRole('tab', { name: 'All stores' })).toHaveAttribute('aria-selected', 'false')
  })

  it('renders the actions beside the tabs', () => {
    render(<EcomTabs base="/billing" active="list" listLabel="All stores" actions={<button>Export</button>} />)
    expect(screen.getByRole('button', { name: 'Export' })).toBeInTheDocument()
    expect(screen.getByRole('tab', { name: 'All stores' })).toHaveAttribute('aria-selected', 'true')
  })
})

describe('ecomTab', () => {
  it('defaults to the overview', () => {
    expect(ecomTab({})).toBe('overview')
    expect(ecomTab({ tab: 'overview', q: 'x' })).toBe('overview')
  })

  it('opens the list for ?tab=list or any list filter', () => {
    expect(ecomTab({ tab: 'list' })).toBe('list')
    for (const k of ['status', 'plan', 'q']) expect(ecomTab({ [k]: 'x' })).toBe('list')
  })
})

describe('EcomListLoading', () => {
  it('shows Overview and the list tab with the children', () => {
    render(
      <EcomListLoading title="Billing" description="desc" listLabel="All stores">
        <div>body</div>
      </EcomListLoading>
    )
    expect(screen.getByText('Overview')).toBeInTheDocument()
    expect(screen.getByText('All stores')).toBeInTheDocument()
    expect(screen.queryByText('Profitability')).toBeNull()
    expect(screen.getByText('body')).toBeInTheDocument()
    expect(screen.getByText('Overview').className).toContain('border-accent-500')
  })

  it('adds the extra tabs after the list, with Overview still active', () => {
    render(
      <EcomListLoading title="Billing" description="desc" listLabel="All stores" extraTabs={['Profitability']}>
        <div>body</div>
      </EcomListLoading>
    )
    expect(screen.getByText('Profitability')).toBeInTheDocument()
    expect(screen.getByText('Profitability').className).not.toContain('border-accent-500')
    expect(screen.getByText('Overview').className).toContain('border-accent-500')
  })
})
