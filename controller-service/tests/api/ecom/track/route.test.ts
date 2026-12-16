// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

// The ecom tracker's beacon: what it records, and the visits it leaves out (other hosts, bots, prefetches, bad beacons).

const { recordBeacon } = vi.hoisted(() => ({ recordBeacon: vi.fn() }))

vi.mock('@controller/lib/marketing/ecom-traffic/track', async importOriginal => ({ ...(await importOriginal<typeof import('@controller/lib/marketing/ecom-traffic/track')>()), recordBeacon }))

import { POST } from '@controller/app/api/(ecom)/ecom/track/route'

const HOST = 'ecom.jeffistores.in'
const IP = '203.0.113.7'
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1'
const VIEW = { s: 'b6f1e1c2-0d6a-4a8e-9d3e-1f2a3b4c5d6e', t: 'pageview', p: '/pricing', q: '?utm_source=google', tz: 'Asia/Kolkata', lang: 'en-US', sw: 390, sh: 844 }

const beacon = (body: unknown, extra: Record<string, string> = {}, host = HOST) =>
  new NextRequest(`https://${host}/api/ecom/track`, {
    method: 'POST',
    headers: { host, origin: `https://${host}`, 'x-forwarded-for': IP, 'user-agent': IPHONE, 'content-type': 'text/plain;charset=UTF-8', ...extra },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  })

describe('POST /api/ecom/track', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    recordBeacon.mockResolvedValue(undefined)
  })

  it('records a page view with the parsed browser and country, keyed without the raw IP', async () => {
    expect((await POST(beacon(VIEW))).status).toBe(204)
    const [b, ctx] = recordBeacon.mock.calls[0]
    expect(b).toMatchObject(VIEW)
    expect(ctx).toMatchObject({ ua: { device: 'Mobile', browser: 'Safari', os: 'iOS' }, geo: { country: 'IN' } })
    expect(ctx.visitorKey).toMatch(/^[0-9a-f]{32}$/)
    expect(JSON.stringify(ctx)).not.toContain(IP)
  })

  it('takes the sign-up steps', async () => {
    await POST(beacon({ s: VIEW.s, t: 'purchase', p: '/onboard/success' }))
    expect(recordBeacon.mock.calls[0][0]).toMatchObject({ t: 'purchase' })
  })

  it('leaves out other hosts, bots and prefetches', async () => {
    expect((await POST(beacon(VIEW, {}, 'site-latte.jeffistores.in'))).status).toBe(404)
    expect((await POST(beacon(VIEW, { 'user-agent': 'Googlebot/2.1 (+http://www.google.com/bot.html)' }))).status).toBe(204)
    expect((await POST(beacon(VIEW, { 'user-agent': '' }))).status).toBe(204)
    expect((await POST(beacon(VIEW, { 'sec-purpose': 'prefetch' }))).status).toBe(204)
    expect(recordBeacon).not.toHaveBeenCalled()
  })

  it('refuses another origin, a malformed or oversized beacon, and still answers when the write fails', async () => {
    expect((await POST(beacon(VIEW, { origin: 'https://evil.example' }))).status).toBe(403)
    expect((await POST(beacon('not json'))).status).toBe(400)
    expect((await POST(beacon({ ...VIEW, t: 'click' }))).status).toBe(400)
    expect((await POST(beacon('x'.repeat(5000)))).status).toBe(413)
    vi.spyOn(console, 'error').mockImplementation(() => {})
    recordBeacon.mockRejectedValueOnce(new Error('db down'))
    expect((await POST(beacon(VIEW))).status).toBe(204)
  })
})
