import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import { InfraCard, StoresCard } from '@controller/app/(controller)/controller/_components/overview/StoresCards'
import { infra, stores } from './fixtures'

describe('StoresCard', () => {
  it('shows the total, legend counts and filtered links', () => {
    render(<StoresCard stores={stores} />)
    expect(screen.getByText('120 in all')).toBeInTheDocument()
    expect(screen.getByRole('img')).toHaveAttribute('aria-label', 'Live 80, Setting up 10, Suspended 5, Churned 20, Rejected 0')
    expect(screen.getByRole('link', { name: /^Live/ })).toHaveAttribute('href', '/tenants?tab=list&status=active')
    expect(screen.getByRole('link', { name: /^Setting up/ })).toHaveAttribute('href', '/tenants?tab=list&status=provisioning')
    expect(screen.getByRole('link', { name: /^Suspended/ })).toHaveAttribute('href', '/tenants?tab=list&status=suspended')
    expect(screen.getByRole('link', { name: /^Churned/ })).toHaveAttribute('href', '/tenants?tab=list&status=terminated')
    expect(screen.getByRole('link', { name: /^Live/ })).toHaveTextContent('80')
    expect(screen.getByRole('link', { name: 'All stores' })).toHaveAttribute('href', '/tenants?tab=list')
  })

  it('hides Rejected at zero and shows it otherwise', () => {
    const { rerender } = render(<StoresCard stores={stores} />)
    expect(screen.queryByRole('link', { name: /^Rejected/ })).toBeNull()
    rerender(<StoresCard stores={{ ...stores, status: { ...stores.status, rejected: 2 } }} />)
    expect(screen.getByRole('link', { name: /^Rejected/ })).toHaveAttribute('href', '/tenants?tab=list&status=rejected')
  })

  it('links review and provisioning stats', () => {
    render(<StoresCard stores={stores} />)
    expect(screen.getByRole('link', { name: /Waiting for a review/ })).toHaveAttribute('href', '/approvals')
    expect(screen.getByRole('link', { name: /Waiting for a review/ })).toHaveTextContent('3')
    expect(screen.getByRole('link', { name: /Provisioning now/ })).toHaveTextContent('4')
  })

  it('shows signup-to-live conversion with its change', () => {
    render(<StoresCard stores={stores} />)
    expect(screen.getByText('Signup to live, this period')).toBeInTheDocument()
    expect(screen.getByText('50%')).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('↑ 25.0%')
    expect(screen.getByText('10 of 20 new stores are live · 8 finished provisioning')).toBeInTheDocument()
  })

  it('renders with no stores and an unknown conversion', () => {
    const empty = { ...stores, status: { total: 0, live: 0, setting_up: 0, provisioning: 0, in_review: 0, suspended: 0, churned: 0, rejected: 0 }, conversion: { cur: null, prev: null, delta: null } }
    render(<StoresCard stores={empty} />)
    expect(screen.getByText('0 in all')).toBeInTheDocument()
    expect(screen.getByText('n/a')).toBeInTheDocument()
  })
})

describe('InfraCard', () => {
  it('shows regions and queue health', () => {
    render(<InfraCard infra={infra} />)
    expect(screen.getByText('Infrastructure')).toBeInTheDocument()
    expect(screen.getByText('ap-south-1')).toBeInTheDocument()
    expect(screen.getByText('10 · 8 live')).toBeInTheDocument()
    expect(screen.getByText('Not provisioned')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /Pooled \/ dedicated servers/ })).toHaveTextContent('10 / 2')
    expect(screen.getByRole('link', { name: /Provisioning queue/ })).toHaveTextContent('2 waiting · 1 running')
    expect(screen.getByRole('link', { name: /Stuck over 30 minutes/ })).toHaveTextContent('1')
    expect(screen.getByText('45 min')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Clouds & nodes' })).toHaveAttribute('href', '/infrastructure')
  })

  it('formats the oldest job in minutes, hours, days or a dash', () => {
    const at = (m: number | null) => ({ ...infra, queue: { ...infra.queue, oldest_minutes: m } })
    const { rerender } = render(<InfraCard infra={at(150)} />)
    expect(screen.getByText('3 h')).toBeInTheDocument()
    rerender(<InfraCard infra={at(4320)} />)
    expect(screen.getByText('3 d')).toBeInTheDocument()
    rerender(<InfraCard infra={at(null)} />)
    expect(screen.getByText('–')).toBeInTheDocument()
  })

  it('shows the empty copy without regions', () => {
    render(<InfraCard infra={{ ...infra, regions: [] }} />)
    expect(screen.getByText('No stores are provisioned yet.')).toBeInTheDocument()
  })
})
