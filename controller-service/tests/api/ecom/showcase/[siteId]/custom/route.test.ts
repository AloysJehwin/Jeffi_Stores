// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

// A Showcase's custom design: only the site's owner reads it or takes a step, each step goes to its flow function,
// a refusal comes back with its code and the design as it stands, the price with its currency as the flow gives it,
// and with the switch off only what the flow lets through (a design paid for).

const m = vi.hoisted(() => ({
  ownerApi: vi.fn(), getOwnedShowcase: vi.fn(), latestCustom: vi.fn(), customState: vi.fn(),
  startCustom: vi.fn(), saveCustomWishes: vi.fn(), confirmCustom: vi.fn(), chooseOpening: vi.fn(), askChanges: vi.fn(),
  takeNewDesign: vi.fn(), goBackToOld: vi.fn(), dropCustom: vi.fn(), priceFor: vi.fn(),
}))

vi.mock('@controller/lib/ecom/owner-api', () => ({ ownerApi: m.ownerApi }))
vi.mock('@/lib/showcase/store', () => ({ getOwnedShowcase: m.getOwnedShowcase }))
vi.mock('@/lib/i18n/api-text', () => ({ controllerApi: async (k: string) => k }))
vi.mock('@controller/lib/showcase-custom/store', () => ({ latestCustom: m.latestCustom }))
vi.mock('@controller/lib/showcase-custom/view', () => ({ customView: (d: { id: string; stage: string } | null) => (d ? { id: d.id, stage: d.stage } : null) }))
vi.mock('@controller/lib/showcase-custom/flow', () => ({
  customState: m.customState, startCustom: m.startCustom, saveCustomWishes: m.saveCustomWishes, confirmCustom: m.confirmCustom,
  chooseOpening: m.chooseOpening, askChanges: m.askChanges, takeNewDesign: m.takeNewDesign, goBackToOld: m.goBackToOld, dropCustom: m.dropCustom,
  priceFor: m.priceFor,
}))

import { GET, POST } from '@controller/app/api/(ecom)/ecom/showcase/[siteId]/custom/route'

const SITE_ID = '6f1e2d3c-4b5a-4968-8776-655443322110'
const OWNER = { id: 'o-1', email: 'owner@example.com', name: 'A' }
const SITE = { id: SITE_ID, tenantId: 't-1', ownerId: 'o-1', status: 'live' }
const DESIGN = { id: 'd-1', stage: 'wishes' }
const PRICE = { amount: 199, currency: 'INR' }
const params = (siteId = SITE_ID) => ({ params: Promise.resolve({ siteId }) })
const url = `https://ecom.jeffistores.in/api/ecom/showcase/${SITE_ID}/custom`
const get = (siteId?: string) => GET(new NextRequest(url), params(siteId))
const post = (body: unknown, siteId?: string) => POST(new NextRequest(url, { method: 'POST', body: JSON.stringify(body) }), params(siteId))
const done = (d = DESIGN) => ({ ok: true, design: d })

describe('/api/ecom/showcase/[siteId]/custom', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    m.ownerApi.mockResolvedValue({ owner: OWNER, tenant: { id: 't-1' }, tenants: [] })
    m.getOwnedShowcase.mockResolvedValue(SITE)
    m.customState.mockResolvedValue(done())
    m.latestCustom.mockResolvedValue({ id: 'd-1', stage: 'wishes' })
    m.priceFor.mockResolvedValue(PRICE)
  })

  it('answers off where the flow does (the switch off, nothing paid for), and a design paid for as it stands', async () => {
    m.customState.mockResolvedValueOnce({ ok: false, status: 404, code: 'off' })
    const res = await get()
    expect(res.status).toBe(404)
    expect(await res.json()).toMatchObject({ code: 'off' })
    expect(m.priceFor).not.toHaveBeenCalled()
    m.customState.mockResolvedValueOnce(done({ id: 'd-1', stage: 'choose' }))
    expect(await (await get()).json()).toEqual({ design: { id: 'd-1', stage: 'choose' }, price: PRICE })
  })

  it('answers the caller check as is, and 404s a site that is not the caller’s', async () => {
    m.ownerApi.mockResolvedValueOnce(NextResponse.json({ error: 'Not signed in' }, { status: 401 }))
    expect((await get()).status).toBe(401)
    m.getOwnedShowcase.mockResolvedValueOnce(null)
    expect((await post({ action: 'start' })).status).toBe(404)
    expect((await get('not-a-uuid')).status).toBe(404)
    expect(m.getOwnedShowcase).toHaveBeenLastCalledWith(SITE_ID, 'o-1')
    expect(m.startCustom).not.toHaveBeenCalled()
  })

  it('reads where the design stands, with the price in its currency, never converted', async () => {
    const res = await get()
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ design: DESIGN, price: PRICE })
    expect(m.customState).toHaveBeenCalledWith(SITE)
    expect(m.priceFor).toHaveBeenCalledWith(SITE, DESIGN)
    m.priceFor.mockResolvedValueOnce({ amount: 380, currency: 'JPY' })
    expect(await (await get()).json()).toMatchObject({ price: { amount: 380, currency: 'JPY' } })
    m.priceFor.mockRejectedValueOnce(new Error('no price book'))
    expect(await (await get()).json()).toEqual({ design: DESIGN, price: null })
  })

  it.each([
    [{ action: 'start' }, 'startCustom', [OWNER, SITE]],
    [{ action: 'wishes', wishes: { text: 'More bookings' } }, 'saveCustomWishes', [SITE, { text: 'More bookings' }]],
    [{ action: 'confirm', price: PRICE }, 'confirmCustom', [SITE, PRICE]],
    [{ action: 'choose', index: 1 }, 'chooseOpening', [SITE, 1]],
    [{ action: 'changes', wishes: ['Larger first photo'] }, 'askChanges', [SITE, ['Larger first photo']]],
    [{ action: 'use' }, 'takeNewDesign', [OWNER, SITE]],
    [{ action: 'back' }, 'goBackToOld', [OWNER, SITE]],
    [{ action: 'drop' }, 'dropCustom', [SITE]],
  ] as const)('%j goes to %s', async (body, fn, args) => {
    const step = m[fn as keyof typeof m] as ReturnType<typeof vi.fn>
    step.mockResolvedValue(done({ id: 'd-1', stage: 'ready' }))
    const res = await post(body)
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ design: { id: 'd-1', stage: 'ready' }, price: PRICE })
    expect(step).toHaveBeenCalledWith(...args)
  })

  it('passes a refusal on with its code, what it adds, and the design as it stands', async () => {
    const extra = { balance: { amount: 40, currency: 'INR' }, needed: { amount: 159, currency: 'INR' }, topUpUrl: '/dashboard/wallet' }
    m.confirmCustom.mockResolvedValue({ ok: false, status: 402, code: 'wallet_low', extra })
    const res = await post({ action: 'confirm', price: PRICE })
    expect(res.status).toBe(402)
    expect(await res.json()).toMatchObject({ code: 'wallet_low', ...extra, design: DESIGN, price: PRICE })
    expect(m.latestCustom).toHaveBeenCalledWith(SITE_ID)
  })

  it('a step refused because the switch went off answers as off', async () => {
    m.startCustom.mockResolvedValue({ ok: false, status: 404, code: 'off' })
    const res = await post({ action: 'start' })
    expect(res.status).toBe(404)
    expect(await res.json()).toMatchObject({ code: 'off' })
  })

  it('rejects an unknown step or a malformed one, and takes no step', async () => {
    expect((await post({ action: 'pay' })).status).toBe(400)
    expect((await post({ action: 'confirm', price: 'free' })).status).toBe(400)
    expect((await post({ action: 'confirm', price: { amount: 199, currency: 'RUPEES' } })).status).toBe(400)
    expect((await post({ action: 'confirm', priceInr: 199 })).status).toBe(400)
    expect((await post({ action: 'choose', index: 0.5 })).status).toBe(400)
    expect((await post({ action: 'changes', wishes: 'all of it' })).status).toBe(400)
    expect((await POST(new NextRequest(url, { method: 'POST', body: 'nope' }), params())).status).toBe(400)
    for (const f of [m.startCustom, m.confirmCustom, m.chooseOpening, m.askChanges]) expect(f).not.toHaveBeenCalled()
  })
})
