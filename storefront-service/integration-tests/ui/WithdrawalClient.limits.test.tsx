import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'

vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: null }) }))

import WithdrawalClient from '@storefront/app/(marketing)/withdrawal/WithdrawalClient'

// The form stops where the route does: 100 characters for the name and the order, 1,000 for the items.

describe('WithdrawalClient: field lengths', () => {
  it('caps the name, the order and the items', () => {
    render(<WithdrawalClient />)
    expect(screen.getByLabelText('Your name')).toHaveAttribute('maxlength', '100')
    expect(screen.getByLabelText('Order number')).toHaveAttribute('maxlength', '100')
    expect(screen.getByLabelText('Items')).toHaveAttribute('maxlength', '1000')
  })
})
