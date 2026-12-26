import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

const m = vi.hoisted(() => ({ quote: vi.fn(), start: vi.fn() }))
vi.mock('@controller/lib/ecom/owner-api', () => ({ ownerApi: async () => ({ owner: { email: 'o@example.com', name: 'Lena' }, tenant: { id: 't-1' } }) }))
vi.mock('@controller/lib/billing/lines', () => ({ lineLabels: async () => () => 'Ad-free' }))
vi.mock('@controller/lib/billing/migrate', () => ({ migrationQuote: m.quote, startMigration: m.start }))
vi.mock('@controller/lib/region/intl-billing', () => ({ PaymentAbroadOff: class PaymentAbroadOff extends Error {} }))

import { POST } from '@controller/app/api/(ecom)/ecom/billing/subscribe/route'
import { PaymentAbroadOff } from '@controller/lib/region/intl-billing'

const post = () => POST(new NextRequest('https://ecom.jeffistores.in/api/ecom/billing/subscribe', { method: 'POST' }))

describe('POST /api/ecom/billing/subscribe', () => {
  beforeEach(() => m.quote.mockResolvedValue({ legacy: [{ id: 'l-1' }] }))

  it('tells a store abroad why it cannot pay online yet, not to try again', async () => {
    m.start.mockRejectedValue(new PaymentAbroadOff())
    const res = await post()
    expect(res.status).toBe(409)
    expect((await res.json()).error).not.toMatch(/try again/i)
  })

  it('asks to try again when the checkout failed', async () => {
    m.start.mockRejectedValue(new Error('boom'))
    const res = await post()
    expect(res.status).toBe(502)
    expect((await res.json()).error).toMatch(/try again/i)
  })
})
