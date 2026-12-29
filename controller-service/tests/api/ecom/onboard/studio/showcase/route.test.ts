import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

// The portal's design step for a Showcase: the owner's own site only, the state on GET, an action on POST answered
// with the new state, an unknown action refused, and the engine's refusals (the budget's 402) passed on as they are.

const m = vi.hoisted(() => ({ owner: vi.fn(), owned: vi.fn(), state: vi.fn(), run: vi.fn() }))

vi.mock('@controller/lib/site-studio/http', async () => (await import('../http-mock')).httpMock(m))
vi.mock('@controller/lib/showcase-builder/site', () => ({ ownedShowcase: m.owned }))
vi.mock('@controller/lib/showcase-builder/design-actions', () => ({ designStateOf: m.state, runDesignAction: m.run }))

import { GET, POST } from '@controller/app/api/(ecom)/ecom/onboard/studio/showcase/route'
import { ownDesignId } from '@controller/lib/showcase-custom/recipe'

const SITE = '0b9d3c1e-6f2a-4c55-9a1e-2f4b8c7d6e5a'
const url = `http://ecom.localhost/api/ecom/onboard/studio/showcase?product=showcase&site=${SITE}`
const post = (body: unknown) => POST(new NextRequest(url, { method: 'POST', body: JSON.stringify(body) }))
const STATE = { design: { id: 'glass-local', colours: 'mint' }, sections: [], ai: true }

beforeEach(() => {
  vi.clearAllMocks()
  m.owner.mockResolvedValue({ id: 'o-1' })
  m.owned.mockResolvedValue({ id: SITE, ownerId: 'o-1' })
  m.state.mockResolvedValue(STATE)
  m.run.mockResolvedValue({ ok: true, state: STATE })
})

describe('/api/ecom/onboard/studio/showcase', () => {
  it('401s without an owner, and finds no site of another owner', async () => {
    m.owner.mockResolvedValue(null)
    expect((await GET(new NextRequest(url))).status).toBe(401)
    m.owner.mockResolvedValue({ id: 'o-2' })
    m.owned.mockResolvedValue(null)
    expect((await GET(new NextRequest(url))).status).toBe(409)
    expect(m.owned).toHaveBeenCalledWith('o-2', SITE)
  })

  it('answers the design state', async () => {
    const res = await GET(new NextRequest(url))
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual(STATE)
  })

  it('runs a known action and answers the new state; an unknown one is a 400', async () => {
    const res = await post({ action: 'section', kind: 'services', version: 'next' })
    expect(res.status).toBe(200)
    expect(m.run).toHaveBeenCalledWith({ id: SITE, ownerId: 'o-1' }, { action: 'section', kind: 'services', version: 'next' })
    expect((await post({ action: 'paint' })).status).toBe(400)
    expect((await post({ action: 'hide', kind: 'nothing' })).status).toBe(400)
  })

  it('takes the site\'s own paid design by its id, and no other id of that kind', async () => {
    const design = ownDesignId({ id: '11111111-1111-4111-8111-111111111111' })
    expect((await post({ action: 'design', design })).status).toBe(200)
    expect(m.run).toHaveBeenCalledWith({ id: SITE, ownerId: 'o-1' }, { action: 'design', design })
    expect((await post({ action: 'design', design: 'custom:not-a-revision' })).status).toBe(400)
  })

  it('passes the budget refusal on with its code', async () => {
    m.run.mockResolvedValue({ ok: false, status: 402, error: 'The AI for this site is used up.', code: 'budget' })
    const res = await post({ action: 'write' })
    expect(res.status).toBe(402)
    expect(await res.json()).toEqual({ error: 'The AI for this site is used up.', code: 'budget' })
  })
})
