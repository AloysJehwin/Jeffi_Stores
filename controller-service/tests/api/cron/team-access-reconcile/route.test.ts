import { describe, it, expect, vi } from 'vitest'
import { NextRequest } from 'next/server'

vi.mock('@controller/lib/team-access/provisioning/reconcile', () => ({ reconcileAll: vi.fn(async () => ({ members: 3, granted: 2, revoked: 1, failed: 0, planned: 1 })) }))

import { POST } from '@controller/app/api/(internal)/cron/team-access-reconcile/route'
import { reconcileAll } from '@controller/lib/team-access/provisioning/reconcile'

const call = (secret?: string) => POST(new NextRequest('http://localhost/api/cron/team-access-reconcile', { method: 'POST', headers: secret ? { authorization: `Bearer ${secret}` } : {} }))

describe('team-access-reconcile cron', () => {
  it('needs the cron secret', async () => {
    expect((await call()).status).toBe(401)
    expect(reconcileAll).not.toHaveBeenCalled()
  })

  it('reconciles everyone as the cron', async () => {
    const res = await call(process.env.CRON_SECRET)
    expect(await res.json()).toEqual({ ok: true, members: 3, granted: 2, revoked: 1, failed: 0, planned: 1 })
    expect(reconcileAll).toHaveBeenCalledWith('cron')
  })
})
