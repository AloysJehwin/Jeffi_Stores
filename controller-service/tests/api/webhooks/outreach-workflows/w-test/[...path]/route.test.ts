// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

const h = vi.hoisted(() => ({ handle: vi.fn() }))
vi.mock('@controller/lib/outreach/workflows/items/webhook-http', async importOriginal => {
  const real = await importOriginal<typeof import('@controller/lib/outreach/workflows/items/webhook-http')>()
  return { ...real, handleWebhookPath: (...a: unknown[]) => h.handle(...a) }
})

import { DELETE, GET, OPTIONS, PATCH, POST, PUT } from '@controller/app/api/(public)/webhooks/outreach-workflows/w-test/[...path]/route'

const ctx = { params: Promise.resolve({ path: ['orders', 'new'] }) }

beforeEach(() => {
  vi.clearAllMocks()
  h.handle.mockResolvedValue(NextResponse.json({ message: 'Workflow was started' }))
})

describe('/api/webhooks/outreach-workflows/w-test/[...path]', () => {
  it('hands every method to the webhook handler under the w-test prefix', async () => {
    for (const fn of [GET, POST, PUT, PATCH, DELETE]) expect((await fn(new NextRequest('http://localhost/x', { method: 'POST', body: '{}' }), ctx)).status).toBe(200)
    expect(h.handle).toHaveBeenCalledTimes(5)
    expect(h.handle).toHaveBeenLastCalledWith(expect.any(NextRequest), ['w-test', 'orders', 'new'])
  })

  it('answers a CORS preflight itself', async () => {
    const res = OPTIONS(new NextRequest('http://localhost/x', { method: 'OPTIONS', headers: { origin: 'https://shop.example', 'access-control-request-headers': 'x-key' } }))
    expect(res.status).toBe(204)
    expect(res.headers.get('access-control-allow-origin')).toBe('https://shop.example')
    expect(res.headers.get('access-control-allow-headers')).toBe('x-key')
    expect(h.handle).not.toHaveBeenCalled()
  })
})
