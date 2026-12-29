import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

const access = vi.hoisted(() => ({ countryPricesGate: vi.fn() }))
vi.mock('@controller/lib/region/country-prices-access', () => access)
const lib = vi.hoisted(() => ({ discardDraft: vi.fn() }))
vi.mock('@controller/lib/region/country-prices', () => lib)

import { DELETE } from '@controller/app/api/(admin)/admin/ecom/country-prices/[id]/route'

const ID = '11111111-1111-4111-8111-111111111111'
const del = (id = ID) => DELETE(new NextRequest(`http://localhost/api/admin/ecom/country-prices/${id}`, { method: 'DELETE' }), { params: Promise.resolve({ id }) })
const actor = { id: 'u-1', email: 'ops@example.test' }

beforeEach(() => {
  vi.clearAllMocks()
  access.countryPricesGate.mockResolvedValue({ actor })
  lib.discardDraft.mockResolvedValue(true)
})

describe('DELETE /api/admin/ecom/country-prices/[id]', () => {
  it('throws a draft away with billing write', async () => {
    expect(await (await del()).json()).toEqual({ ok: true })
    expect(lib.discardDraft).toHaveBeenCalledWith(ID, actor, expect.anything())
    expect(access.countryPricesGate).toHaveBeenCalledWith(expect.anything(), 'write')
  })

  it('409s a confirmed version, 404s a bad id, and stops a caller refused', async () => {
    lib.discardDraft.mockResolvedValueOnce(false)
    expect((await del()).status).toBe(409)
    expect((await del('nope')).status).toBe(404)
    access.countryPricesGate.mockResolvedValueOnce(NextResponse.json({}, { status: 401 }))
    expect((await del()).status).toBe(401)
    expect(lib.discardDraft).toHaveBeenCalledTimes(1)
  })
})
