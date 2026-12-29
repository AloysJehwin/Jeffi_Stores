import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

const access = vi.hoisted(() => ({ countryPricesGate: vi.fn() }))
vi.mock('@controller/lib/region/country-prices-access', () => access)
const lib = vi.hoisted(() => ({ confirmDraft: vi.fn() }))
vi.mock('@controller/lib/region/country-prices', () => lib)

import { POST } from '@controller/app/api/(admin)/admin/ecom/country-prices/[id]/confirm/route'

const ID = '11111111-1111-4111-8111-111111111111'
const post = (body: unknown, id = ID) =>
  POST(new NextRequest(`http://localhost/api/admin/ecom/country-prices/${id}/confirm`, { method: 'POST', body: JSON.stringify(body) }), { params: Promise.resolve({ id }) })
const actor = { id: 'u-1', email: 'ops@example.test' }
const SEEN = '2026-12-29T08:00:00.000Z'

beforeEach(() => {
  vi.clearAllMocks()
  access.countryPricesGate.mockResolvedValue({ actor })
  lib.confirmDraft.mockResolvedValue({ ok: true, set: { id: ID, country: 'US' } })
})

describe('POST /api/admin/ecom/country-prices/[id]/confirm', () => {
  it('confirms with the country typed again and the draft as shown, as the founder only', async () => {
    const res = await post({ confirm: 'us', updatedAt: SEEN })
    expect(res.status).toBe(200)
    expect(lib.confirmDraft).toHaveBeenCalledWith(ID, { confirm: 'us', updatedAt: SEEN }, actor, expect.anything())
    expect(access.countryPricesGate).toHaveBeenCalledWith(expect.anything(), 'write', { founder: true })
  })

  it('answers each refusal with its own status: a draft changed meanwhile 409s', async () => {
    const refusals = [['notFound', 404], ['notDraft', 409], ['changed', 409], ['confirmMismatch', 400], ['rateAsOf', 400], ['rateInverted', 400]] as const
    for (const [error, status] of refusals) {
      lib.confirmDraft.mockResolvedValueOnce({ ok: false, error })
      expect((await post({ confirm: 'US', updatedAt: SEEN })).status).toBe(status)
    }
    expect((await post({})).status).toBe(400)
    expect((await post({ confirm: 'US' })).status).toBe(400)
    expect((await post({ confirm: 'US', updatedAt: SEEN }, 'nope')).status).toBe(404)
    access.countryPricesGate.mockResolvedValueOnce(NextResponse.json({}, { status: 403 }))
    expect((await post({ confirm: 'US', updatedAt: SEEN })).status).toBe(403)
    expect(lib.confirmDraft).toHaveBeenCalledTimes(refusals.length)
  })
})
