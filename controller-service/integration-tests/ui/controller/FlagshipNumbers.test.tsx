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
  it("shows only the ecom portal's numbers, with its buy panel", () => {
    render(<FlagshipNumbers senders={[]} storeName="Jeffi" />)
    expect(screen.getByText('Ecom portal')).toBeInTheDocument()
    expect(screen.queryByText('Customer-facing')).toBeNull()
    expect(screen.queryByText('Admin-facing')).toBeNull()
    expect(screen.getByTestId('buy-ecom')).toHaveTextContent('Jeffi')
    expect(screen.queryByTestId('buy-admin')).toBeNull()
    expect(screen.getByTestId('card-ecom-whatsapp')).toHaveTextContent('Uses customer number')
    expect(screen.getByTestId('card-ecom-sms')).toBeInTheDocument()
    expect(screen.queryByTestId('card-customer-sms')).toBeNull()
  })

  it('badges configured and pending senders, ignoring other audiences', () => {
    const senders: any[] = [
      { channel: 'whatsapp', audience: 'ecom', status: 'pending', updatedAt: '1' },
      { channel: 'sms', audience: 'ecom', status: 'active', updatedAt: '2' },
      { channel: 'whatsapp', audience: 'customer', status: 'active', updatedAt: '3' },
    ]
    render(<FlagshipNumbers senders={senders} storeName="Jeffi" />)
    expect(screen.getByTestId('card-ecom-whatsapp')).toHaveTextContent('Waiting for WhatsApp')
    expect(screen.getByTestId('card-ecom-sms')).toHaveTextContent('Own number')
    expect(screen.queryByTestId('card-customer-whatsapp')).toBeNull()
  })
})
