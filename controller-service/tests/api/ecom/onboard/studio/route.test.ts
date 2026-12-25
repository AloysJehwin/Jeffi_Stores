import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

const m = vi.hoisted(() => ({ owner: vi.fn(), session: vi.fn(), aiUp: vi.fn(), context: vi.fn(), sync: vi.fn(), showcaseState: vi.fn(), installed: vi.fn(), quote: vi.fn(), promise: vi.fn(), reconcile: vi.fn() }))

vi.mock('@controller/lib/site-studio/http', async () => (await import('./http-mock')).httpMock(m))
vi.mock('next/headers', () => ({ cookies: async () => ({ get: () => ({ value: 'sid' }) }) }))
vi.mock('@/lib/auth/owner-session', () => ({ OWNER_COOKIE: 'owner_sid', resolveOwnerSession: m.owner }))
vi.mock('@/lib/auth/session-signals-request', () => ({ extractSessionSignals: () => ({}) }))
vi.mock('@/lib/site/ai-status', () => ({ AI_UNAVAILABLE_CODE: 'ai_unavailable', AI_UNAVAILABLE_MESSAGE: 'AI is down.', siteAiAvailable: m.aiUp }))
vi.mock('@controller/lib/site-studio/sessions', () => ({ getStudioSession: m.session, promiseFreeDesign: m.promise }))
vi.mock('@controller/lib/site-studio/allowance', () => ({ allowanceOf: (s: { unpaid?: boolean } | null) => ({ free: 'available', ...(s?.unpaid ? { payFirst: true } : {}) }) }))
vi.mock('@controller/lib/site-studio/design-payment', () => ({ designQuote: m.quote, reconcileDesignOrders: m.reconcile }))
vi.mock('@controller/lib/site-studio/context', () => ({ studioStoreContext: m.context, syncStudioStore: m.sync }))
vi.mock('@controller/lib/site-studio/setup', () => ({ installedBySetup: m.installed }))
vi.mock('@controller/lib/showcase-builder/studio', () => ({ showcaseStudioState: m.showcaseState }))

import { GET } from '@controller/app/api/(ecom)/ecom/onboard/studio/route'

const get = (qs = '') => GET(new NextRequest(`http://ecom.localhost/api/ecom/onboard/studio${qs}`))
const SESSION = { id: 'sess-1', product: 'store', owner_id: 'o-1', pages: {}, catalog: null }
const line = { listInr: 2000, priceInr: 1000, creditInr: 0, gstInr: 152.54, totalInr: 1000 }

beforeEach(() => {
  vi.clearAllMocks()
  m.owner.mockResolvedValue({ id: 'o-1' })
  m.session.mockResolvedValue(SESSION)
  m.aiUp.mockResolvedValue(true)
  m.context.mockResolvedValue({ name: 'Lens' })
  m.sync.mockImplementation(async (s: unknown) => s)
  m.quote.mockResolvedValue({ pay: 'india', ai: line, theme: line })
  m.promise.mockImplementation(async (id: string) => ({ ...SESSION, id, free_promised_at: 'now' }))
})

describe('GET /api/ecom/onboard/studio', () => {
  it('401s without an owner session', async () => {
    m.owner.mockResolvedValue(null)
    expect((await get()).status).toBe(401)
  })

  it('returns the synced store session with the store details and AI availability', async () => {
    const res = await get()
    const body = await res.json()
    expect(body).toMatchObject({ session: { id: 'sess-1', hasCatalog: false }, store: { name: 'Lens' }, ai: { available: true } })
    expect(m.sync).toHaveBeenCalledWith(SESSION, { name: 'Lens' })
    expect(m.aiUp).toHaveBeenCalledWith('platform', { fresh: false })
  })

  it('checks AI again with ?fresh=1 and falls back to the session when the sync fails', async () => {
    m.sync.mockRejectedValue(new Error('boom'))
    const res = await get('?fresh=1')
    expect((await res.json()).session.id).toBe('sess-1')
    expect(m.aiUp).toHaveBeenCalledWith('platform', { fresh: true })
  })

  it('has no session before the studio is started', async () => {
    m.session.mockResolvedValue(null)
    expect((await (await get()).json()).session).toBeNull()
    expect(m.sync).not.toHaveBeenCalled()
  })

  it('hides a site the store’s setup won’t install, only while it is set up (?setup=1)', async () => {
    m.installed.mockResolvedValue(false)
    expect((await (await get('?setup=1')).json()).session).toBeNull()
    expect((await (await get()).json()).session.id).toBe('sess-1')
    m.installed.mockResolvedValue(true)
    expect((await (await get('?setup=1')).json()).session.id).toBe('sess-1')
  })

  it('says what the site design costs, and from abroad without online payment promises it free instead', async () => {
    expect((await (await get()).json()).quote).toMatchObject({ pay: 'india', ai: { totalInr: 1000 } })
    expect(m.promise).not.toHaveBeenCalled()
    m.session.mockResolvedValue({ ...SESSION, unpaid: true })
    m.quote.mockResolvedValue({ pay: 'ask', ai: line, theme: line })
    const body = await (await get()).json()
    expect(m.promise).toHaveBeenCalledWith('sess-1')
    expect(body.session).toMatchObject({ free_promised_at: 'now' })
    m.promise.mockClear()
    await get('?setup=1')
    expect(m.promise).not.toHaveBeenCalled()
  })

  it('settles a design order paid with the tab closed, and looks only when one is open', async () => {
    await get()
    expect(m.reconcile).not.toHaveBeenCalled()
    const open = { ...SESSION, design_payments: [{ order: 'order_1', kind: 'ai', inr: 1000, gst: 152.54, at: 'now' }] }
    m.session.mockResolvedValue(open)
    m.reconcile.mockResolvedValue({ ...SESSION, design_paid_at: 'now', status: 'building' })
    const body = await (await get()).json()
    expect(m.reconcile).toHaveBeenCalledWith(open)
    expect(body.session).toMatchObject({ status: 'building' })
    m.reconcile.mockRejectedValue(new Error('razorpay down'))
    expect((await (await get()).json()).session.id).toBe('sess-1')
  })

  it('hands a Showcase studio to its own state', async () => {
    m.showcaseState.mockResolvedValue({ session: { id: 'sc-1' } })
    const res = await get('?product=showcase&fresh=1')
    expect(await res.json()).toEqual({ session: { id: 'sc-1' } })
    expect(m.showcaseState).toHaveBeenCalledWith('o-1', null, { fresh: true })
    expect(m.context).not.toHaveBeenCalled()
  })
})
