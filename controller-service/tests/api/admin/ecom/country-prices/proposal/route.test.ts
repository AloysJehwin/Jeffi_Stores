import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

const access = vi.hoisted(() => ({ countryPricesGate: vi.fn() }))
vi.mock('@controller/lib/region/country-prices-access', () => access)
const lib = vi.hoisted(() => ({ draftProposal: vi.fn() }))
vi.mock('@controller/lib/region/country-prices', () => lib)

import { POST } from '@controller/app/api/(admin)/admin/ecom/country-prices/proposal/route'

const post = () => POST(new NextRequest('http://localhost/api/admin/ecom/country-prices/proposal', { method: 'POST' }))
const actor = { id: 'u-1', email: 'ops@example.test' }

beforeEach(() => {
  vi.clearAllMocks()
  access.countryPricesGate.mockResolvedValue({ actor })
  lib.draftProposal.mockResolvedValue(12)
})

describe('POST /api/admin/ecom/country-prices/proposal', () => {
  it('drafts the proposal with billing write', async () => {
    const res = await post()
    expect(await res.json()).toEqual({ made: 12 })
    expect(lib.draftProposal).toHaveBeenCalledWith(actor)
    expect(access.countryPricesGate).toHaveBeenCalledWith(expect.anything(), 'write')
  })

  it('does nothing for a caller refused', async () => {
    access.countryPricesGate.mockResolvedValueOnce(NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 }))
    expect((await post()).status).toBe(403)
    expect(lib.draftProposal).not.toHaveBeenCalled()
  })
})
