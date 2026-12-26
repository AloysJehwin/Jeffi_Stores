import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ authenticateAnyUser: vi.fn() }))
vi.mock('@/lib/tax/order-tax', () => ({ taxPreview: vi.fn() }))

import { POST } from '@storefront/app/api/(public)/checkout/tax/route'
import { authenticateAnyUser } from '@/lib/auth/jwt'
import { taxPreview } from '@/lib/tax/order-tax'

const ID = '7b0c5d1e-1d2a-4c55-9a7a-0d5e6f7a8b9c'
const ask = (body: unknown) => POST(new NextRequest('http://localhost/api/checkout/tax', { method: 'POST', body: JSON.stringify(body) }))
const VAT = { lines: [{ name: 'VAT', rate: 19, taxable: 100, amount: 19 }], added: 0, included: true }

describe('POST /api/checkout/tax', () => {
  beforeEach(() => {
    vi.mocked(taxPreview).mockResolvedValue(VAT)
    vi.mocked(authenticateAnyUser).mockResolvedValue({ userId: 'u1' } as never)
  })

  it("answers the tax of the lines at the address's country", async () => {
    const res = await ask({ lines: [{ productId: ID, amount: 119 }, { amount: 10 }], discount: 5, shipping: 4.9, country: 'Germany', state: 'Bayern' })
    expect(await res.json()).toEqual({ tax: VAT })
    expect(taxPreview).toHaveBeenCalledWith({
      lines: [{ productId: ID, amount: 119 }, { amount: 10 }],
      discount: 5,
      business: null,
      shipping: 4.9,
      country: 'DE',
      state: 'Bayern',
    })
    expect(authenticateAnyUser).not.toHaveBeenCalled()
  })

  it("reads whose business discount it is, and answers null for a store that charges none", async () => {
    vi.mocked(taxPreview).mockResolvedValue(null)
    const res = await ask({ lines: [{ productId: ID, amount: 100 }], business: 10 })
    expect(await res.json()).toEqual({ tax: null })
    expect(taxPreview).toHaveBeenLastCalledWith(expect.objectContaining({ business: { userId: 'u1', amount: 10 }, discount: 0, country: null }))
    vi.mocked(authenticateAnyUser).mockResolvedValue(null)
    await ask({ lines: [{ productId: ID, amount: 100 }], business: 10, discount: 1 })
    expect(taxPreview).toHaveBeenLastCalledWith(expect.objectContaining({ business: null, discount: 11 }))
  })

  it('refuses anything that is no list of lines', async () => {
    for (const body of [null, {}, { lines: [] }, { lines: [{ amount: -1 }] }, { lines: [{ productId: 'x', amount: 1 }] }]) {
      expect((await ask(body)).status).toBe(400)
    }
    expect(taxPreview).not.toHaveBeenCalled()
  })
})
