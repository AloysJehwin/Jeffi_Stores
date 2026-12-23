import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'

import PayoutsStep from '@controller/app/(ecom)/ecom/onboard/PayoutsStep'

describe('PayoutsStep', () => {
  it('explains the manual payment methods instead of asking for a payout account', () => {
    render(<PayoutsStep />)
    expect(screen.getByText('How you’ll get paid')).toBeInTheDocument()
    expect(screen.getByText('International bank transfer')).toBeInTheDocument()
    expect(screen.getByText('PayPal')).toBeInTheDocument()
    expect(screen.getByText('Wise')).toBeInTheDocument()
    expect(screen.queryByText(/IFSC/)).toBeNull()
  })
})
