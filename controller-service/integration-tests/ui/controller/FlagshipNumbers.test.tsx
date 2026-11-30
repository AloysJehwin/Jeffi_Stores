import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'

vi.mock('@/components/admin/messaging/SenderCard', () => ({
  AUDIENCE_LABEL: { customer: 'Customer-facing', admin: 'Admin-facing', ecom: 'Ecom portal' },
  CHANNEL_LABEL: { sms: 'SMS', whatsapp: 'WhatsApp' },
  default: (p: any) => (
    <div data-testid={`card-${p.audience}-${p.channel}`}>
      {p.initial ? p.badge(p.initial).label : p.badge(null).label}|{p.empty}
    </div>
  ),
}))
vi.mock('@/components/admin/messaging/NumberBuyPanel', () => ({ default: (p: any) => <div data-testid={`buy-${p.audience}`}>{p.storeName}</div> }))

import FlagshipNumbers from '@controller/components/controller/FlagshipNumbers'

describe('FlagshipNumbers', () => {
  it('shows a group per audience; buy panel only for admin and ecom', () => {
    render(<FlagshipNumbers senders={[]} storeName="Jeffi" />)
    expect(screen.getByText('Customer-facing')).toBeInTheDocument()
    expect(screen.getByText('Admin-facing')).toBeInTheDocument()
    expect(screen.getByText('Ecom portal')).toBeInTheDocument()
    expect(screen.queryByTestId('buy-customer')).toBeNull()
    expect(screen.getByTestId('buy-admin')).toHaveTextContent('Jeffi')
    expect(screen.getByTestId('buy-ecom')).toBeInTheDocument()
    expect(screen.getByTestId('card-customer-sms')).toHaveTextContent('Platform default')
    expect(screen.getByTestId('card-ecom-whatsapp')).toHaveTextContent('Uses customer number')
  })

  it('badges configured and pending senders', () => {
    const senders: any[] = [
      { channel: 'whatsapp', audience: 'customer', status: 'pending', updatedAt: '1' },
      { channel: 'sms', audience: 'customer', status: 'active', updatedAt: '2' },
    ]
    render(<FlagshipNumbers senders={senders} storeName="Jeffi" />)
    expect(screen.getByTestId('card-customer-whatsapp')).toHaveTextContent('Waiting for WhatsApp')
    expect(screen.getByTestId('card-customer-sms')).toHaveTextContent('Own number')
  })
})
