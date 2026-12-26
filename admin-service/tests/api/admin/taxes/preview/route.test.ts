import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ authenticateAdmin: vi.fn() }))
vi.mock('@/lib/shared/db', () => ({ queryOne: vi.fn(async () => ({ value: 'Texas' })) }))
vi.mock('@/lib/tax/order-tax', () => ({ taxPreview: vi.fn(async () => ({ lines: [], added: 7.25, included: false })) }))

import { POST } from '@admin/app/api/(admin)/admin/taxes/preview/route'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { taxPreview } from '@/lib/tax/order-tax'

const post = (body: unknown) => POST(new NextRequest('http://localhost/api/admin/taxes/preview', { method: 'POST', body: JSON.stringify(body) }))
const as = (scopes: string[]) => vi.mocked(authenticateAdmin).mockResolvedValue({ adminId: 'a1', role: 'moderator', scopes } as never)
const lines = [{ productId: null, amount: 100 }]

describe('POST /api/admin/taxes/preview', () => {
  beforeEach(() => as(['quotations:write']))

  it('is for staff who write invoices or quotations', async () => {
    expect((await post({ lines })).status).toBe(200)
    as(['invoices:write'])
    expect((await post({ lines })).status).toBe(200)
    as(['invoices:read', 'quotations:read'])
    expect((await post({ lines })).status).toBe(403)
    vi.mocked(authenticateAdmin).mockResolvedValue(null)
    expect((await post({ lines })).status).toBe(401)
  })

  it("works out the tax for the typed state, and for the store's own when there is none", async () => {
    expect(await (await post({ lines, state: 'CA' })).json()).toEqual({ tax: { lines: [], added: 7.25, included: false } })
    expect(taxPreview).toHaveBeenLastCalledWith({ lines, state: 'CA' })
    await post({ lines, state: '' })
    expect(taxPreview).toHaveBeenLastCalledWith({ lines, state: '' })
    await post({ lines })
    expect(taxPreview).toHaveBeenLastCalledWith({ lines, state: 'Texas' })
    // An order corrected here taxes its discount and delivery too.
    await post({ lines, state: 'CA', discount: 10, shipping: 5 })
    expect(taxPreview).toHaveBeenLastCalledWith({ lines, state: 'CA', discount: 10, shipping: 5 })
    expect((await post({ lines: [] })).status).toBe(400)
  })
})
