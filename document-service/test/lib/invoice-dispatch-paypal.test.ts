import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('@jeffi/tenancy', () => ({ queryOne: vi.fn() }))

import { queryOne } from '@jeffi/tenancy'
import { invoiceDispatch } from '../../src/lib/invoice-dispatch.js'

const order = { id: 'o1', payment_status: 'paid', payment_mode: 'cash', courier_name: 'DHL Paket', awb_number: '0034' }

describe('an order paid on the store\'s own PayPal account', () => {
  beforeEach(() => {
    vi.resetAllMocks()
  })

  it('names PayPal as the method on the invoice abroad, after asking for Stripe', async () => {
    vi.mocked(queryOne).mockResolvedValueOnce(null as any).mockResolvedValueOnce({ payment_gateway: 'paypal' } as any)
    expect(await invoiceDispatch(order, { country: 'DE' })).toMatchObject({ payment_mode: 'PayPal' })
    expect(vi.mocked(queryOne).mock.calls.map(c => c[1])).toEqual([['o1', ['stripe']], ['o1', ['paypal']]])
  })

  it('asks nothing for an Indian invoice', async () => {
    await invoiceDispatch(order, { country: 'IN' })
    expect(queryOne).not.toHaveBeenCalled()
  })
})
