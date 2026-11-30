import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import ComingSoon from '@controller/components/controller/ComingSoon'

describe('ComingSoon', () => {
  it('renders the page title, description and the coming-soon body', () => {
    render(<ComingSoon title="Billing" description="Wallet and invoices" body="Arrives next release." />)
    expect(screen.getByText('Billing')).toBeInTheDocument()
    expect(screen.getByText('Wallet and invoices')).toBeInTheDocument()
    expect(screen.getByText('Coming soon')).toBeInTheDocument()
    expect(screen.getByText('Arrives next release.')).toBeInTheDocument()
  })
})
