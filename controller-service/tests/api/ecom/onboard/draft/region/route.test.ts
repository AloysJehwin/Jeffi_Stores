import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

vi.mock('next/headers', () => ({ cookies: async () => ({ get: () => ({ value: 'sid' }) }) }))
const session = vi.hoisted(() => ({ OWNER_COOKIE: 'owner', resolveOwnerSession: vi.fn() }))
vi.mock('@/lib/auth/owner-session', () => session)
vi.mock('@/lib/auth/session-signals-request', () => ({ extractSessionSignals: () => ({}) }))
const gate = vi.hoisted(() => ({ intlSignupsEnabled: vi.fn() }))
vi.mock('@controller/lib/region/intl-signups', () => gate)

import { GET } from '@controller/app/api/(ecom)/ecom/onboard/draft/region/route'

const get = (query = '', headers: Record<string, string> = {}) =>
  GET(new NextRequest(`http://localhost/api/ecom/onboard/draft/region${query}`, { headers }))

describe('GET /api/ecom/onboard/draft/region', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    session.resolveOwnerSession.mockResolvedValue({ id: 'o-1', email: 'o@acme.test' })
    gate.intlSignupsEnabled.mockResolvedValue(false)
  })

  it('needs a signed-in owner', async () => {
    session.resolveOwnerSession.mockResolvedValue(null)
    expect((await get()).status).toBe(401)
  })

  it("takes the edge's country first, then the browser's zone", async () => {
    expect(await (await get('?tz=Asia/Kolkata', { 'cf-ipcountry': 'DE' })).json()).toEqual({ country: 'DE', intlOpen: false })
    expect(await (await get('?tz=Asia/Kolkata')).json()).toEqual({ country: 'IN', intlOpen: false })
  })

  it('says when sign-ups outside India are open, and gives no country when nothing tells', async () => {
    gate.intlSignupsEnabled.mockResolvedValue(true)
    expect(await (await get()).json()).toEqual({ country: null, intlOpen: true })
  })
})
