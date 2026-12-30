import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import PlanLockedState from '@/components/admin/plan-locked/PlanLockedState'

const base = {
  feature: 'Campaigns',
  description: 'Create and run marketing campaigns',
  benefits: ['Automate win-back journeys', 'See what each message drove'],
  planName: 'Growth',
}

describe('PlanLockedState', () => {
  it('shows the feature, its benefits, the plan and an Upgrade plan button for the owner', () => {
    render(<PlanLockedState {...base} upgradeUrl="https://ecom.example.in/dashboard/compute?tenant=acme" />)
    expect(screen.getByRole('heading', { name: 'Campaigns' })).toBeInTheDocument()
    expect(screen.getByText('Create and run marketing campaigns')).toBeInTheDocument()
    expect(screen.getByText('Automate win-back journeys')).toBeInTheDocument()
    expect(screen.getByText('Growth')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Upgrade plan' })).toHaveAttribute('href', 'https://ecom.example.in/dashboard/compute?tenant=acme')
    expect(screen.getByTestId('plan-locked-preview')).toHaveAttribute('aria-hidden', 'true')
  })

  it('asks anyone else to ask the owner, with no button', () => {
    render(<PlanLockedState {...base} upgradeUrl={null} />)
    expect(screen.getByText('Ask your store owner to upgrade.')).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Upgrade plan' })).toBeNull()
  })

  it('copes with no benefits and an unknown plan', () => {
    render(<PlanLockedState {...base} benefits={[]} planName={null} upgradeUrl={null} />)
    expect(screen.getByText('Available on a higher plan.')).toBeInTheDocument()
  })
})
