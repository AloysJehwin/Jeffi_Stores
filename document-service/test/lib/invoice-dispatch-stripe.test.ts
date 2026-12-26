import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('@jeffi/tenancy', () => ({ queryOne: vi.fn() }))

import { queryOne } from '@jeffi/tenancy'
import { gatewayMethodName, invoiceDispatch } from '../../src/lib/invoice-dispatch.js'

const order = { id: 'o1', payment_status: 'paid', payment_mode: 'cash', courier_name: 'DHL Paket', awb_number: '0034' }

describe('an order paid by card on the store\'s Stripe account', () => {
  beforeEach(() => {
    vi.resetAllMocks()
  })

  it('names Stripe as the method on the invoice abroad', async () => {
    vi.mocked(queryOne).mockResolvedValue({ payment_gateway: 'stripe' } as any)
    expect(await invoiceDispatch(order, { country: 'DE' })).toMatchObject({ payment_mode: 'Stripe', shipping_method: 'DHL Paket' })
    expect(vi.mocked(queryOne).mock.calls[0][1]).toEqual(['o1', ['stripe']])
  })

  it('asks nothing for an unpaid order, and an Indian invoice keeps its words', async () => {
    expect(await gatewayMethodName({ id: 'o1', payment_status: 'unpaid' })).toBeNull()
    expect(await invoiceDispatch(order, { country: 'IN' })).toMatchObject({ payment_mode: 'Online Payment' })
    expect(queryOne).not.toHaveBeenCalled()
  })

  it('leaves the method empty when no card gateway took the payment', async () => {
    vi.mocked(queryOne).mockResolvedValue(null as any)
    expect(await invoiceDispatch(order, { country: 'DE' })).toMatchObject({ payment_mode: '' })
  })
})
