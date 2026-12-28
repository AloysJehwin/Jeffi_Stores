// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

// POST /api/ecom/store-preview/<token>: a visit counts, or the shop has its preview removed. The link is the key.

const h = vi.hoisted(() => ({ noteOpened: vi.fn(), removeForShop: vi.fn() }))
vi.mock('@/lib/i18n/api-text', () => ({ controllerApi: async (key: string) => key }))
vi.mock('@controller/lib/store-preview/store', () => h)

import { POST } from '@controller/app/api/(ecom)/ecom/store-preview/[token]/route'

const TOKEN = 'AAAAAAAAAAAAAAAAAAAAAA'
const post = (body: unknown, headers: Record<string, string> = {}) =>
  POST(
    new NextRequest(`https://ecom.example/api/ecom/store-preview/${TOKEN}`, {
      method: 'POST',
      headers: { host: 'ecom.example', origin: 'https://ecom.example', 'content-type': 'application/json', ...headers },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    }),
    { params: Promise.resolve({ token: TOKEN }) }
  )

beforeEach(() => {
  vi.resetAllMocks()
  h.noteOpened.mockResolvedValue(true)
  h.removeForShop.mockResolvedValue(true)
})

describe('POST /api/ecom/store-preview/[token]', () => {
  it('counts a visit, and removes a preview', async () => {
    expect((await post({ action: 'open' })).status).toBe(200)
    expect(h.noteOpened).toHaveBeenCalledWith(TOKEN)
    expect(h.removeForShop).not.toHaveBeenCalled()
    expect(await (await post({ action: 'remove' })).json()).toEqual({ ok: true })
    expect(h.removeForShop).toHaveBeenCalledWith(TOKEN)
  })

  it("403s another site's page", async () => {
    for (const origin of ['https://evil.example', 'nonsense']) expect((await post({ action: 'remove' }, { origin })).status).toBe(403)
    expect(h.removeForShop).not.toHaveBeenCalled()
    // Behind the proxy the visitor's host is the forwarded one.
    expect((await post({ action: 'remove' }, { host: '10.0.0.4:3000', 'x-forwarded-host': 'ecom.example' })).status).toBe(200)
  })

  it('400s an unknown action and 404s an unknown link', async () => {
    for (const body of [{}, { action: 'delete' }, 'not json']) expect((await post(body)).status).toBe(400)
    h.noteOpened.mockResolvedValue(false)
    expect((await post({ action: 'open' })).status).toBe(404)
  })

  it('answers a failure without naming the link in the log', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    h.removeForShop.mockRejectedValue(new Error('db down'))
    const res = await post({ action: 'remove' })
    expect([res.status, (await res.json()).error]).toEqual([500, 'That did not work. Please try again.'])
    expect(JSON.stringify(log.mock.calls)).not.toContain(TOKEN)
    log.mockRestore()
  })
})
