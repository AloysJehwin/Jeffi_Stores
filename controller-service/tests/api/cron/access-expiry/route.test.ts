import { describe, it, expect, vi } from 'vitest'
import { NextRequest } from 'next/server'

vi.mock('@controller/lib/team-access/grants', () => ({ expireDueGrants: vi.fn(async () => ({ revoked: 2, failed: 1 })) }))
vi.mock('@controller/lib/team-access/members', () => ({ expireDueMembers: vi.fn(async () => 1) }))

import { POST } from '@controller/app/api/(internal)/cron/access-expiry/route'

const call = (secret?: string) => POST(new NextRequest('http://localhost/api/cron/access-expiry', { method: 'POST', headers: secret ? { authorization: `Bearer ${secret}` } : {} }))

describe('access-expiry cron', () => {
  it('needs the cron secret', async () => {
    expect((await call()).status).toBe(401)
  })

  it('expires members, then grants', async () => {
    const res = await call(process.env.CRON_SECRET)
    expect(await res.json()).toEqual({ ok: true, members: 1, revoked: 2, failed: 1 })
  })
})
