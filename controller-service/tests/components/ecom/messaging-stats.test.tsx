import { describe, it, expect } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { MessagingStats } from '@controller/app/(ecom)/ecom/dashboard/messaging/DeliveryOverview'

const text = (html: string) => html.split(/<[^>]*>/).join(' ')
const rows = [{ status: 'delivered', charged_inr: 0.5 }, { status: 'failed', charged_inr: 0 }]

describe('MessagingStats', () => {
  it('shows the wallet as the Wallet page does, in its own currency', () => {
    const own = text(renderToStaticMarkup(<MessagingStats rows={rows} balance={998.4} wallet={{ balance: 10, currency: 'EUR' }} />))
    expect(own).toContain('€10.00')
    expect(own).not.toContain('998')
  })

  it('shows a wallet without a currency of its own in rupees', () => {
    expect(text(renderToStaticMarkup(<MessagingStats rows={rows} balance={998.4} />))).toContain('₹998.40')
  })
})
