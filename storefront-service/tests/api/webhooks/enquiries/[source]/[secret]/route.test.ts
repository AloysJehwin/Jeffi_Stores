import { describe, it, expect, vi } from 'vitest'
import { NextRequest } from 'next/server'

const m = vi.hoisted(() => ({ receive: vi.fn(async (..._: unknown[]) => new Response('RECEIVED')), actor: vi.fn(async (_: string, run: () => unknown) => run()) }))
vi.mock('@/lib/enquiries/receive', () => ({ receiveEnquiry: m.receive }))
vi.mock('@/lib/auth/audit-context', () => ({ runWithAuditActor: m.actor }))

import { GET, POST } from '@storefront/app/api/(public)/webhooks/enquiries/[source]/[secret]/route'

describe('/api/webhooks/enquiries/[source]/[secret]', () => {
  it('hands both ways of calling to the receiver, under a name of its own in the change log', async () => {
    const ctx = { params: Promise.resolve({ source: 'justdial', secret: 's' }) }
    const get = new NextRequest('https://a.jeffistores.in/api/webhooks/enquiries/justdial/s?leadid=1')
    expect(await (await GET(get, ctx)).text()).toBe('RECEIVED')
    expect(m.receive).toHaveBeenLastCalledWith('justdial', 's', get)
    const post = new NextRequest(get.url, { method: 'POST', body: '{}' })
    await POST(post, ctx)
    expect(m.receive).toHaveBeenLastCalledWith('justdial', 's', post)
    expect(m.actor).toHaveBeenCalledWith('enquiries', expect.any(Function))
  })
})
