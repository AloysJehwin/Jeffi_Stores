import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

vi.mock('@/lib/google-ads/ecom-presets', () => ({ ecomOrigin: () => 'https://ecom.example' }))
vi.mock('@controller/lib/ecom-campaigns/tracking', () => ({
  recordOpen: vi.fn(), recordClick: vi.fn(), verifyClick: vi.fn(), unsubscribe: vi.fn(), unsubscribeTarget: vi.fn(),
  maskDestination: (d: string) => `masked(${d})`,
}))

import { GET, POST } from '@controller/app/api/(ecom)/ecom/m/[action]/[token]/route'
import { recordClick, recordOpen, unsubscribe, unsubscribeTarget, verifyClick } from '@controller/lib/ecom-campaigns/tracking'

const call = (fn: typeof GET, action: string, query = '', method = 'GET') =>
  fn(new NextRequest(`http://localhost/api/ecom/m/${action}/tok${query}`, { method }), { params: Promise.resolve({ action, token: 'tok' }) })

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(recordOpen).mockResolvedValue(undefined as any)
  vi.mocked(recordClick).mockResolvedValue(undefined as any)
})

describe('ecom/m (public tracking links)', () => {
  it('o serves a gif and records the open, even if recording fails', async () => {
    const res = await call(GET, 'o')
    expect(res.headers.get('content-type')).toBe('image/gif')
    expect(recordOpen).toHaveBeenCalledWith('tok')
    vi.mocked(recordOpen).mockRejectedValue(new Error('db'))
    expect((await call(GET, 'o')).status).toBe(200)
  })

  it('c redirects to the signed url and records the click', async () => {
    vi.mocked(verifyClick).mockReturnValue(true)
    const res = await call(GET, 'c', `?u=${encodeURIComponent('https://shop.example/p')}&s=sig`)
    expect(res.status).toBe(302)
    expect(res.headers.get('location')).toBe('https://shop.example/p')
    expect(verifyClick).toHaveBeenCalledWith('tok', 'https://shop.example/p', 'sig')
    expect(recordClick).toHaveBeenCalledWith('tok')
  })

  it('c with a bad signature redirects home without recording', async () => {
    vi.mocked(verifyClick).mockReturnValue(false)
    const res = await call(GET, 'c', '?u=https%3A%2F%2Fevil.example&s=bad')
    expect(res.headers.get('location')).toBe('https://ecom.example/')
    expect(recordClick).not.toHaveBeenCalled()
  })

  it('u shows a confirm page with a form', async () => {
    vi.mocked(unsubscribeTarget).mockResolvedValue({ destination: 'a@b.c', unsubscribed: false } as any)
    const res = await call(GET, 'u')
    const html = await res.text()
    expect(res.headers.get('content-type')).toContain('text/html')
    expect(html).toContain('<form method="post">')
    expect(html).toContain('masked(a@b.c)')
  })

  it('u tells a business we wrote to first that calls end too, and speaks of no account', async () => {
    vi.mocked(unsubscribeTarget).mockResolvedValue({ destination: 'a@b.c', unsubscribed: false, everything: true } as any)
    const html = await (await call(GET, 'u')).text()
    expect(html).toContain('Stop all messages and calls')
    expect(html).not.toContain('account')
    vi.mocked(unsubscribe).mockResolvedValue({ destination: 'a@b.c', test: false, everything: true } as any)
    expect(await (await call(POST, 'u', '', 'POST')).text()).toContain('gets no more messages or calls')
  })

  it('u says so when already unsubscribed, and 404s for an unknown token', async () => {
    vi.mocked(unsubscribeTarget).mockResolvedValueOnce({ destination: 'a@b.c', unsubscribed: true } as any).mockResolvedValueOnce(null)
    const done = await call(GET, 'u')
    expect(await done.text()).not.toContain('<form')
    expect((await call(GET, 'u')).status).toBe(404)
  })

  it('POST u unsubscribes', async () => {
    vi.mocked(unsubscribe).mockResolvedValue({ destination: 'a@b.c', test: false } as any)
    const res = await call(POST, 'u', '', 'POST')
    expect(res.status).toBe(200)
    expect(await res.text()).toContain('You are unsubscribed')
    expect(unsubscribe).toHaveBeenCalledWith('tok')
  })

  it('POST u on a test send changes nothing; an unknown token 404s', async () => {
    vi.mocked(unsubscribe).mockResolvedValueOnce({ destination: 'a@b.c', test: true } as any).mockResolvedValueOnce(null)
    expect(await (await call(POST, 'u', '', 'POST')).text()).toContain('nothing changed')
    expect((await call(POST, 'u', '', 'POST')).status).toBe(404)
  })

  it('an unknown action 404s on GET and POST', async () => {
    expect((await call(GET, 'z')).status).toBe(404)
    expect((await call(POST, 'o', '', 'POST')).status).toBe(404)
    expect(unsubscribe).not.toHaveBeenCalled()
  })
})
