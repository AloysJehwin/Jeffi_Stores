import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const auth = vi.hoisted(() => ({ authenticateAdmin: vi.fn() }))
vi.mock('@/lib/auth/jwt', () => auth)
const scopes = vi.hoisted(() => ({ hasScope: vi.fn(), isPlatformAdmin: vi.fn() }))
vi.mock('@/lib/auth/scopes', () => scopes)
const gate = vi.hoisted(() => ({ controllerHostRefusal: vi.fn(), controllerSessionOf: vi.fn() }))
vi.mock('@/lib/controller-auth/gate', () => gate)
vi.mock('@/lib/controller-auth/users', () => ({ isOwnerEmail: (e: string | null) => e === 'founder@example.test' }))
const settings = vi.hoisted(() => ({ saveBilledCurrencies: vi.fn(), saveExportLut: vi.fn() }))
vi.mock('@controller/lib/region/billing-settings', () => settings)

import { PUT } from '@controller/app/api/(admin)/admin/ecom/country-prices/billing/route'

const put = (body: unknown) => PUT(new NextRequest('http://localhost/api/admin/ecom/country-prices/billing', { method: 'PUT', body: JSON.stringify(body) }))
const founder = { id: 'u-0', email: 'founder@example.test' }

beforeEach(() => {
  vi.clearAllMocks()
  gate.controllerHostRefusal.mockResolvedValue(null)
  gate.controllerSessionOf.mockResolvedValue({ userId: 'u-0', email: 'founder@example.test' })
  auth.authenticateAdmin.mockResolvedValue({ adminId: 'a-1', email: 'admin@example.test', role: 'controller', scopes: [] })
  scopes.hasScope.mockReturnValue(true)
  scopes.isPlatformAdmin.mockReturnValue(true)
  settings.saveBilledCurrencies.mockResolvedValue(['INR', 'USD'])
  settings.saveExportLut.mockResolvedValue({ number: 'AD330426000123X', year: '2026-27' })
})

describe('PUT /api/admin/ecom/country-prices/billing', () => {
  it('saves the currencies charged and the LUT, as the founder, with billing write', async () => {
    const res = await put({ currencies: ['USD', 'EUR'] })
    expect(await res.json()).toEqual({ ok: true, billed: ['INR', 'USD'] })
    expect(settings.saveBilledCurrencies).toHaveBeenCalledWith(['USD', 'EUR'], founder, expect.anything())
    const lut = await put({ lut: { number: 'AD330426000123X', year: '2026-27' } })
    expect(await lut.json()).toEqual({ ok: true, lut: { number: 'AD330426000123X', year: '2026-27' } })
    expect(scopes.hasScope).toHaveBeenCalledWith('controller', [], 'ecom_billing:write')
  })

  it('refuses everyone but the founder, and anything malformed', async () => {
    gate.controllerSessionOf.mockResolvedValueOnce({ userId: 'u-1', email: 'ops@example.test' })
    const res = await put({ currencies: ['USD'] })
    expect(res.status).toBe(403)
    expect(await res.json()).toEqual({ error: 'founderOnly' })
    expect((await put({})).status).toBe(400)
    expect((await put({ currencies: ['DOLLAR'] })).status).toBe(400)
    expect((await put({ lut: { number: 'AD 33', year: '2026-27' } })).status).toBe(400)
    expect((await put({ lut: { number: 'AD33', year: '2026' } })).status).toBe(400)
    scopes.hasScope.mockReturnValueOnce(false)
    expect((await put({ currencies: ['USD'] })).status).toBe(403)
    expect(settings.saveBilledCurrencies).not.toHaveBeenCalled()
    expect(settings.saveExportLut).not.toHaveBeenCalled()
  })
})
